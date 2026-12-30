/* Single, read-only projection of the host's already authorized dock batch.
 * Dates are local calendar strings. Never shift a business date across DST.
 * Fractions stay unrounded until presentation; null always means unmeasured.
 */
(function (root) {
  'use strict';
  const LANES = ['retail','referral'], QA = 'callQuality';
  const day = d => d instanceof Date ? ymd(d) : ymd(parseDate(d));
  const add = (s,n) => {
    const t = Date.parse(s + 'T00:00:00Z') + n * 86400000;
    return Number.isFinite(t) ? new Date(t).toISOString().slice(0,10) : '';
  };
  const sun = s => add(s,-new Date(s+'T00:00:00Z').getUTCDay());
  const weekKey = s => root.CoachToolsGapsWeeks.weekKey(parseDate(s));
  function weeks(a,b) {
    const out=[];
    for(let w=sun(a); w && a<=b && w<=b; w=add(w,7)) out.push(w);
    return out;
  }
  const metrics = lane => lane==='retail' ? ['consumerRate','wiperRate',QA] : ['wiperRate',QA];
  const def = (l,m) => KPI_DEFS[l]?.find(d=>d.key===m);
  const label = (l,m) => m==='consumerRate' ? 'Cash Appointment Rate' : def(l,m)?.label || m;
  function goal(l,m) {
    const pct = kpiGoalOverrides.get(m);
    const value = Number.isFinite(pct) ? pct : def(l,m)?.defaultGoal;
    return Number.isFinite(value) ? value/100 : null;
  }
  const low = (m,d) => d>0 && d<(m===QA?3:10);
  const measure = (n=0,d=0) => ({n,d,rate:d>0?n/d:null});
  const delta = (a,b) => Number.isFinite(a)&&Number.isFinite(b) ? a-b : null;
  const get = (map,k,init) => {
    if(!map.has(k)) map.set(k,init());
    return map.get(k);
  };
  const push = (map,k,value) => get(map,k,()=>[]).push(value);
  const sorted = xs => Array.from(xs).sort((a,b)=>a.localeCompare(b));
  const key = (...parts) => JSON.stringify(parts);
  const inRange = (d,a,b) => (!a || d>=a) && (!b || d<=b);
  const compareName = s => String(s||'').trim().toLowerCase().replace(/\s+/g,' ');
  const ids = new Set(['personid','employeeid','associateid','repid','employeenumber','associatenumber','agentid','workerid']);
  function stableId(row) {
    for(const k of Object.keys(row)) {
      if(!/id|number/i.test(k) || !ids.has(normHdr(k))) continue;
      const id=compareName(row[k]);
      if(id && !['n/a','unknown','null','-','0'].includes(id)) return id;
    }
    return '';
  }

  // Resolve aliases before legacy indexing too. Do not attach name-only
  // evidence to either employee if the observed IDs conflict.
  function normalizePeople(src) {
    const names=new Map(), knownIds=new Set(), preferred=new Map(), labels=new Map(), collisions=new Map();
    const stats=[...src.retail,...src.referral];
    const rowIds=new WeakMap(), nameKeys=new Map();
    function nameKey(raw) {
      if(!nameKeys.has(raw)) nameKeys.set(raw,personKey(raw));
      return nameKeys.get(raw);
    }
    for(const r of stats) {
      const id=stableId(r);
      if(!id) continue;
      const k=nameKey(r.Name);
      if(id) { knownIds.add(id); get(names,k,()=>new Set()).add(id); }
      rowIds.set(r,id);
    }
    function identity(name,id) {
      if(id && knownIds.has(id)) return 'id:'+id;
      const k=nameKey(name), matches=names.get(k);
      if(matches?.size===1 && (!id || matches.has(id))) return 'id:'+matches.values().next().value;
      if(matches?.size) return id?'id:'+id:'ambiguous:'+k;
      return 'name:'+k;
    }
    for(const r of stats) {
      const id=identity(r.Name,rowIds.get(r));
      if(!preferred.has(id) || preferred.get(id)._d<r._d) preferred.set(id,r);
    }
    for(const [id,r] of preferred) push(collisions,personKey(r.Name),id);
    let ordinal=0;
    for(const group of collisions.values()) {
      for(const id of group.sort()) {
        const name=preferred.get(id).Name;
        labels.set(id,group.length===1?name:displayNameFromRaw(name)+' ('+(++ordinal)+')');
      }
    }
    for(const r of stats) r.Name=labels.get(identity(r.Name,rowIds.get(r)));
    for(const rows of [src.qa,src.coaching,src.checklist]) for(const r of rows) {
      const k=nameKey(r.rep), id=identity(r.rep,stableId(r));
      const name=labels.get(id);
      if(name) { r.rep=name; r.repKey=nameKey(name); }
      else if(names.has(k)) r.repKey='unresolved:'+k;
    }
  }

  // Union of Coaching Gaps and KPI Impact import headers. Keep every
  // original field for custom pairs, exports and identity reconciliation.
  function statRows(dock) {
    const out=[], schemas=new Map(), dates=new Map();
    for(const pack of extractRowArrays(dock,'')) for(const row of pack.rows){
      if(!row || typeof row!=='object') continue;
      const headers=Object.keys(row);
      const fields=get(schemas,headers.join('\0'),()=>new Map(headers.map(h=>[normHdr(h),h])));
      const value=(...names)=>{
        for(const name of names){
          const k=fields.get(name);
          if(k && row[k]!=null && String(row[k]).trim()!=='') return row[k];
        }
        return undefined;
      };
      const Name=String(value('name','associate','agentname','rep','employee','associatename')??'').trim();
      const Sheet=String(value('sheet','team','coach','jobcoach')??pack.sheetName??'').trim();
      const date=value('date','week','dt','day','createdon','created');
      if(!dates.has(date)) dates.set(date,parseDate(date)?.getTime());
      const ms=dates.get(date), _d=Number.isFinite(ms)?new Date(ms):null;
      if(!Name || isTotalName(Name) || !Sheet || !_d) continue;
      const item={...row,Name,Sheet,Date:date,_d};
      const asked=value('wipersasked','wiperasked','wipersoffered','wiperoffered');
      if(asked!==undefined) item['Wipers Asked']=asked;
      out.push(item);
    }
    return out;
  }

  let batch, src, index, confirmed;
  function invalidate(){ batch=src=index=confirmed=null; }
  function sources() {
    if(src && batch===sharedDockData) return src;
    const next={
      retail:canonicalizeStatRows(sharedDockData.weeklyRetail),
      referral:canonicalizeStatRows(sharedDockData.weeklyReferral),
      coaching:canonicalizeDocumentedCoachings(sharedDockData.documentedCoaching),
      checklist:canonicalizeChecklistRows(sharedDockData.checklist),
      qa:canonicalizeQA(sharedDockData.qa)
    };
    normalizePeople(next);
    if(batch?.documentedCoaching!==sharedDockData.documentedCoaching) confirmed=null;
    batch=sharedDockData;
    index=null;
    src=next;
    return src;
  }

  // Last observed session is not proof of export completeness. Accept an
  // explicitly covered range or the user's current-batch confirmation only.
  function coverage(){
    sources();
    if(confirmed) return {...confirmed};
    const meta=batch.documentedCoaching?.meta || {};
    const range=meta.coverage || meta.reportRange || meta;
    const start=day(range.startDate || range.start || range.coverageStart);
    const end=day(range.endDate || range.end || range.coverageEnd);
    return start && end && start<=end ? {start,end,confirmed:false} : {start:'',end:'',confirmed:false};
  }
  function confirmCoverage(a,b){
    sources();
    confirmed=batch.documentedCoaching && day(a) && day(b) && a<=b ? {start:day(a),end:day(b),confirmed:true} : null;
    index?.responses.clear();
  }

  // Keep lane denominators strict even when both sets of wiper columns
  // are present. A missing field cannot produce a measured zero.
  function pairs(l){
    return {
      consumerRate:['consumerApps','consumerOpps'],
      commercialRate:['commercialApps','commercialOpps'],
      insuranceRate:['insuranceApps','insuranceOpps'],
      wiperRate:l==='retail'?['wiperCount','wiperJobs']:['wipersAccept','wipersAsked']
    };
  }
  function counts(rows,l,fm){
    const total=computeTeamForRows(rows,l,fm);
    for(const [m,[n,d]] of Object.entries(pairs(l))) {
      const valid=rows.filter(r=>Number.isFinite(toNumRaw(r[fm[n]])) && toNumRaw(r[fm[d]])>=0);
      total[n]=valid.reduce((sum,r)=>sum+toNumRaw(r[fm[n]]),0);
      total[d]=valid.reduce((sum,r)=>sum+toNumRaw(r[fm[d]]),0);
      total[m]=total[d]>0 ? total[n]/total[d] : NaN;
    }
    return total;
  }
  const emptyEvidence=()=>({stats:[],qa:[],coaching:[],checklist:[]});
  const scope=()=>({weeks:new Map(),events:[],first:'',last:'',fields:new Set()});
  function group(s,w,rep){
    return get(get(s.weeks,w,()=>new Map()),rep,()=>({rows:[],evidence:emptyEvidence()}));
  }
  function record(s,w,rep,kind,row,date,values){
    const g=group(s,w,rep);
    g.evidence[kind].push(row);
    if(!values) return;
    if(!s.first || date<s.first) s.first=date;
    if(date>s.last) s.last=date;
    g.rows.push({date,values});
    for(const m of Object.keys(values)) s.fields.add(m);
  }
  // Insurance and commercial use the appointment coaching topic while keeping
  // their own KPI numerator, denominator and goal.
  function focusPreset(m){
    if(m==='insuranceRate'||m==='commercialRate') return PRESET_DEFS.cash;
    return Object.values(PRESET_DEFS).find(p=>p.kpi===m);
  }
  function relevant(e,m) {
    if(!m) return true;
    const preset=focusPreset(m);
    return !preset || coachingMatchesFocus(e,preset);
  }
  function build(){
    const scopes=new Map(), owners=new Map(), history=new Map(), allEvents=new Map();
    function groups(l,t){
      return [get(scopes,key(l,t),scope),get(scopes,key(l,''),scope)];
    }
    for(const l of LANES){
      const fm=buildFieldMap(src[l]), fields=Object.entries(pairs(l));
      for(const r of src[l]){
        const date=day(r._d), w=sun(date), rep=r.Name, t=r.Sheet;
        const assignments=get(owners,r.Name,()=>new Map());
        const byTeam=get(assignments,w,()=>new Map());
        byTeam.set(key(l,t),{l,t});
        const values={};
        for(const [m,[n,d]] of fields){
          if(!fm[n] || !fm[d]) continue;
          const a=toNumRaw(r[fm[n]]), b=toNumRaw(r[fm[d]]);
          if(Number.isFinite(a) && Number.isFinite(b) && b>=0) values[m]={n:a,d:b};
        }
        for(const s of groups(l,t)) record(s,w,rep,'stats',r,date,values);
      }
    }
    for(const [rep,map] of owners) history.set(rep,Array.from(map.keys()).sort().reverse());
    function owner(rep,w,hint){
      const dates=history.get(rep);
      if(!dates) return null;
      const date=dates.find(x=>x<=w) || dates[dates.length-1];
      const candidates=Array.from(owners.get(rep).get(date).values());
      if(candidates.length===1) return candidates[0];
      const exact=candidates.filter(x=>compareName(x.t)===compareName(hint));
      return exact.length===1?exact[0]:null;
    }
    let sequence=0;
    for(const kind of ['qa','coaching','checklist']) for(const r of src[kind]){
      if(r.repKey.startsWith('unresolved:')) continue;
      const date=day(kind==='qa'?r.startDate:r.date), w=sun(date), rep=r.rep;
      const o=owner(rep,w,r.team || r.coach);
      const values=kind==='qa'?{[QA]:{n:r.score,d:1}}:null;
      let event=null;
      if(kind==='coaching'){
        event={id:'session-'+(++sequence),date,week:w,rep,types:r.types,desc:r.desc,raw:r};
        push(allEvents,rep,event);
      }
      if(!o) continue;
      for(const s of groups(o.l,o.t)){
        record(s,w,rep,kind,r,date,values);
        if(event) s.events.push(event);
      }
    }
    return {scopes,allEvents,periods:new Map(),responses:new Map()};
  }
  function data(){ sources(); return index || (index=build()); }
  const empty=scope();
  const scoped=(l,t)=>data().scopes.get(key(l,t||'')) || empty;
  const teams=l=>sorted(Array.from(data().scopes.keys(),k=>JSON.parse(k)).filter(([lane,t])=>lane===l&&t).map(([,t])=>t));
  const lanes=()=>LANES.filter(l=>scoped(l,'').first);
  const earliest=(l,t)=>scoped(l,t).first;
  const latest=(l,t)=>scoped(l,t).last;
  function evidence(l,t,rep,w){
    return scoped(l,t).weeks.get(sun(w))?.get(rep)?.evidence || emptyEvidence();
  }
  function events(l,t,m,a,b,rep){
    // Individual follow-up follows the employee through transfers. Team
    // charts retain only the sessions owned in their original reporting week.
    const list=rep ? (data().allEvents.get(rep)||[]) : scoped(l,t).events;
    return list.filter(e=>inRange(e.date,a,b) && relevant(e,m));
  }
  function reps(l,t,a,b){
    const names=new Set();
    for(const [w,byRep] of scoped(l,t).weeks){
      if((b && w>b) || (a && w<sun(a))) continue;
      for(const [rep,g] of byRep) if(g.rows.some(r=>inRange(r.date,a,b))) names.add(rep);
    }
    return sorted(names);
  }

  // One pass computes every leave-one-out result in a scope. Filtering
  // the visible roster never changes the denominator of the selected team.
  function aggregate(l,t,m,a,b){
    const s=scoped(l,t), cache=data().periods, k=key(l,t,m,a,b);
    if(cache.has(k)) return cache.get(k);
    const sums=new Map(), total={n:0,d:0,weeks:0};
    const first=sun(a);
    for(const [w,byRep] of s.weeks){
      if((a && w<first) || (b && w>b)) continue;
      let measured=false;
      for(const [rep,g] of byRep){
        let n=0,d=0;
        for(const row of g.rows){
          const v=row.values[m];
          if(!v || !inRange(row.date,a,b)) continue;
          n+=v.n; d+=v.d;
        }
        if(!d) continue;
        const sum=get(sums,rep,()=>({n:0,d:0,weeks:0}));
        sum.n+=n; sum.d+=d; sum.weeks++;
        total.n+=n; total.d+=d; measured=true;
      }
      if(measured) total.weeks++;
    }
    const result={sums,total,team:measure(total.n,total.d)};
    if(cache.size>=512) cache.delete(cache.keys().next().value);
    cache.set(k,result);
    return result;
  }
  function period(l,t,m,a,b,rep){
    const {sums,total,team}=aggregate(l,t,m,a,b);
    const {n,d,weeks}=rep?(sums.get(rep)||{n:0,d:0,weeks:0}):total;
    const without=rep && d ? measure(total.n-n,total.d-d) : measure();
    return {...measure(n,d),weeks,low:low(m,d),team,without,impact:delta(team.rate,without.rate)};
  }

  // Symmetric rate / share decomposition. Center the mix effect on the
  // midpoint team rate, matching Weekly Changes. Entrants and exits have only mix.
  function drivers(l,t,m,week){
    const w=sun(week), priorStart=add(w,-7), end=add(w,6);
    return reps(l,t,priorStart,end).map(rep=>{
      const current=period(l,t,m,w,end,rep), prior=period(l,t,m,priorStart,add(w,-1),rep);
      const change=delta(current.rate,prior.rate);
      let performance=null,mix=null,contribution=null;
      if(current.team.d && prior.team.d && (current.d || prior.d)){
        const now=current.d/current.team.d, then=prior.d/prior.team.d;
        const midpoint=change===null ? (current.rate ?? prior.rate) : (current.rate+prior.rate)/2;
        performance=(change??0)*(now+then)/2;
        mix=(now-then)*(midpoint-(prior.team.rate+current.team.rate)/2);
        contribution=performance+mix;
      }
      return {rep,current,prior,change,performance,mix,contribution};
    }).filter(x=>x.current.d || x.prior.d);
  }

  function opportunities(l,t,m,asOf){
    if(!t) return teams(l).flatMap(team=>opportunities(l,team,m,asOf));
    const target=goal(l,m), rows=[], limit=add(asOf,-59), covered=coverage();
    if(!Number.isFinite(target) || !(metrics(l).includes(m)||(l==='retail'&&focusPreset(m)))) return rows;
    // Date of eligibility is the Saturday closing the measured week.
    for(const week of weeks(limit,asOf)){
      const end=add(week,6), due=add(week,13);
      if(end<limit || end>asOf) continue;
      const {sums}=aggregate(l,t,m,week,end);
      for(const [rep,sum] of sums){
        const {n,d,rate}=measure(sum.n,sum.d);
        if(rate===null || rate>=target) continue;
        // The original owner keeps the opportunity even if the employee
        // moves in the following week. Follow-up follows employee identity.
        const matches=(data().allEvents.get(rep)||[]).filter(e=>
          e.date>=week && e.date<=due && e.date<=asOf && relevant(e,m));
        const verified=covered.start && covered.start<=week && covered.end>=due;
        const status=matches.length?'met':due>asOf?'open':verified?'missed':'missing';
        rows.push({rep,team:t,week,due,n,d,rate,goal:target,gap:target-rate,
          low:low(m,d),matches,status});
      }
    }
    return rows.sort((a,b)=>b.week.localeCompare(a.week)||a.rep.localeCompare(b.rep));
  }
  function response(l,t,m,asOf){
    const cache=data().responses, range=coverage(), k=key(l,m,asOf,goal(l,m),range);
    function summarize(team,rows){
      const source=scoped(l,team).fields.has(m) && Boolean(batch.documentedCoaching) &&
        Boolean(src.coaching.length || range.end);
      const r={met:0,missed:0,open:0,missing:0,low:0,rows,source,through:range.end,rank:null,peers:0};
      for(const item of rows){ r[item.status]++; if(item.low) r.low++; }
      r.total=r.met+r.missed;
      r.rate=r.total?r.met/r.total:null;
      return r;
    }
    if(!cache.has(k)){
      const results=new Map();
      for(const team of teams(l)) results.set(team,summarize(team,opportunities(l,team,m,asOf)));
      const eligible=r=>r.source && r.total>=5 && !r.missing;
      const peers=Array.from(results.values()).filter(eligible);
      for(const r of results.values()){
        r.peers=peers.length;
        if(eligible(r) && peers.length>=2) r.rank=1+peers.filter(p=>p.rate>r.rate).length;
      }
      results.set('',{...summarize('',Array.from(results.values()).flatMap(r=>r.rows)),peers:peers.length});
      if(cache.size>=24) cache.delete(cache.keys().next().value);
      cache.set(k,results);
    }
    return cache.get(k).get(t||'') || summarize(t,[]);
  }

  function session(l,t,m,event,asOf){
    const w=event.week, a=add(w,-21), b=add(w,27), rep=event.rep;
    const cutoff=asOf || day(new Date());
    const lastComplete=add(sun(add(cutoff,1)),-1);
    const end=b<lastComplete?b:lastComplete;
    const beforeEnd=add(w,-1)<lastComplete?add(w,-1):lastComplete;
    const before=period(l,t,m,a,beforeEnd,rep);
    const after=period(l,t,m,add(w,7),end,rep);
    const points=weeks(a,b).map(week=>({
      week,...period(l,t,m,week,add(week,6)<=end?add(week,6):end,rep)
    }));
    const overlap=(data().allEvents.get(rep)||[]).some(e=>
      e.id!==event.id && e.date>=a && e.date<=b && e.date<=cutoff && relevant(e,m));
    // A measured zero is valid. An absent denominator on either side has no direction.
    const change=before.d>0&&after.d>0?delta(after.rate,before.rate):null;
    const rounded=change===null?null:Number((change*100).toFixed(2));
    const direction=change===null?'missing':rounded>0?'gain':rounded<0?'decline':'flat';
    return {before,after,points,change,direction,pending:b>cutoff,overlap,
      low:before.low || after.low || before.weeks<3 || after.weeks<3};
  }

  function turns(m,points){
    const out=[], pool=(x,y)=>measure(x.n+y.n,x.d+y.d);
    for(let i=2;i+1<points.length;i++){
      const block=points.slice(i-2,i+2);
      if(!block.every((p,j)=>p.d>0 && !low(m,p.d) && Number.isFinite(p.rate) &&
        p.week===add(block[0].week,j*7))) continue;
      const before=pool(block[0],block[1]), after=pool(block[2],block[3]);
      const change=after.rate-before.rate;
      if(Math.abs(change)+1e-12<0.05 ||
          !block.slice(2).every(p=>(p.rate-before.rate)*change>0)) continue;
      out.push({week:block[2].week,before,after,change});
    }
    return out;
  }
  root.CGData=Object.freeze({day,add,sun,weeks,weekKey,metrics,focusPreset,label,goal,lanes,teams,
    earliest,latest,reps,period,events,evidence,session,turns,drivers,opportunities,
    response,coverage,confirmCoverage,invalidate,sources,counts,statRows});
})(window);
