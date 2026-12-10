(function () {
  'use strict';

  const finite = Number.isFinite;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  }[c]));
  const pct = v => finite(v) ? (v*100).toFixed(1)+'%' : '—';
  const num = v => finite(v) ? v.toLocaleString(undefined,{maximumFractionDigits:2}) : '—';
  const sign = v => v>0 ? '+' : '';
  const tone = v => v>0 ? 'd-up' : v<0 ? 'd-down' : '';
  const pp = v => finite(v) ? `<b class="${tone(v)}">${sign(v)}${(100*v).toFixed(2)} pp</b>` : '—';
  const date = d => d ? d.slice(5).replace('-','/') : '—';
  const laneLabel = l => l==='retail' ? 'Retail' : 'Referral';
  const count = p => p?.d>0 ? num(p.n)+' / '+num(p.d) : 'No volume';
  const result = p => pct(p?.rate)+'<small>'+count(p)+'</small>';
  const statuses = {open:'Still open',missed:'Missed',missing:'Unverified',met:'In time'};
  const ratio = (a,b) => b ? pct(a/b) : '—';
  const unit = (l,m) => m==='callQuality' ? 'QA score sum / evaluations'
    : m.endsWith('Rate') && m!=='wiperRate' ? 'Appointments / '+m.replace('Rate','')+' opportunities'
    : l==='retail' ? 'Wiper count / jobs' : 'Accepted / asked';
  const card = content => '<section class="d-card">'+content+'</section>';
  const grid = content => '<div class="d-grid">'+content+'</div>';
  const tag = text => '<span class="d-tag">'+esc(text)+'</span>';
  const empty = text => '<p>'+esc(text)+'</p>';
  const heroStat = (title,value,sub) => card(tag(title)+'<strong class="d-big">'+value+'</strong><small>'+sub+'</small>');
  const option = (v,t,x) => `<option value="${esc(v)}"${v===x?' selected':''}>${esc(t)}</option>`;
  const select = (field,label,items,x) => `<label>${label}<select data-field="${field}">${items.map(([v,t])=>option(v,t,x)).join('')}</select></label>`;
  const input = (f,t,v,type='date',extra='') => `<label>${t}<input type="${type}" data-field="${f}" value="${esc(v)}" ${extra}></label>`;
  const sorted = (rows,get,dir) => [...rows].sort((a,b)=>{
    const x=get(a), y=get(b), missing=z=>z==null || z==='' || Number.isNaN(z);
    if(missing(x)||missing(y)) return Number(missing(x))-Number(missing(y));
    return dir*(typeof x==='number' ? x-y : String(x).localeCompare(String(y),undefined,{numeric:true}));
  });

  function render(el,tab,p={}) {
    const D=window.CGData, CG=window.CG, commands=[];
    const today=D.day(new Date());
    const lanes=D.lanes();
    const teams=[...new Set(lanes.flatMap(l=>D.teams(l)))].sort((a,b)=>a.localeCompare(b));
    const s={...CG.scope,...p.dScope};
    if(!teams.includes(s.team)) s.team='';
    const active=lanes.filter(l=>!s.team||D.teams(l).includes(s.team));
    if(!active.length) {
      el.innerHTML='<div class="cgd">'+card('<h2>Bring in your weekly results</h2><p>Choose Retail or Referral weekly data in Timelines. Add documented coaching and QA for follow-up and quality results.</p>')+'</div>';
      return;
    }
    if(!active.includes(s.lane)) s.lane=active[0];
    const extra=['insuranceRate','commercialRate'];
    const available=l=>tab==='roster'&&l==='retail'
      ? [...D.metrics(l),...extra.filter(m=>m===s.metric||D.period(l,s.team,m,'','').d)]
      : D.metrics(l);
    if(!available(s.lane).includes(s.metric)) s.metric=D.metrics(s.lane)[0];
    if(!s.asOf || s.asOf>today) s.asOf=today;
    const {lane:L,team:T,metric:M,asOf:A}=s;
    const scope={team:T,lane:L,metric:M,asOf:A};
    delete p.dScope;
    Object.assign(CG.scope,scope);
    const add=D.add, endOf=w=>add(w,6), first=add(A,-59);
    const last=D.sun(add(A,-6)); // Latest Saturday on or before the as-of date.
    const candidate=p.week||s.week;
    const week=(candidate && candidate<=last)?D.sun(candidate):last;
    delete p.week;
    CG.scope.week=week;
    const prev=add(week,-7), end=endOf(week), goal=D.goal(L,M), metric=D.label(L,M);
    const period=(start,end,rep)=>D.period(L,T,M,start,end,rep);
    const rerender=()=>render(el,tab,p);
    const cmd=fn=>`data-command="${commands.push(fn)-1}"`;
    const button=(label,fn,css='',attrs='')=>`<button type="button" class="${css}" ${cmd(fn)} ${attrs}>${label}</button>`;
    const go=(dest,override={},params={})=>CG.go(dest,{...params,dScope:{...scope,...override}});
    const details=(rep,w,start=w,end=endOf(w),extra={})=>CG.details({...scope,rep,week:w,start,end,...extra});
    const repLink=(rep,w,start,finish,extra)=>button(esc(rep),()=>details(rep,w,start,finish,extra),'d-link');
    const eventLink=(e,override={})=>button(esc(e.date+' · '+(e.types?.join(', ')||'Coaching')),
      ()=>CG.effect({...scope,...override,rep:e.rep,start:e.week,end:endOf(e.week),week:e.week,eventId:e.id,window:'all',filter:'focus'}),'d-link');
    const eventText=e=>eventLink(e)+'<small>'+esc(String(e.desc||'').slice(0,120))+'</small>';
    const filterBar=()=>{
      const pair=active.flatMap(l=>available(l).map(m=>[l+'/'+m,laneLabel(l)+' · '+D.label(l,m)]));
      const start=tab==='overview'?active.map(l=>D.earliest(l,T)).filter(Boolean).sort()[0]:D.earliest(L,T);
      const weeks=start ? D.weeks(start,last).filter(w=>w<=last).reverse() : [];
      if(!weeks.includes(week)) weeks.unshift(week);
      return card('<div class="d-tools">'+
        select('team','Coach or team',[['','All teams'],...teams.map(t=>[t,t])],T)+
        (tab==='overview'?'':select('pair','Lane and KPI',pair,L+'/'+M))+input('asOf','Reporting as of',A,'date','max="'+today+'"')+
        (['overview','health'].includes(tab) ? select('week','Completed week',weeks.map(w=>[w,w+' → '+endOf(w)]),week) : '')+
        '</div>'+(tab==='overview'?'':'<small>'+esc(unit(L,M))+' · Goal '+pct(goal)+' · Weeks run Sunday through Saturday. Latest team data '+esc(D.latest(L,T)||'unavailable')+'.</small>'));
    };

    // A single table renderer gives every column an accessible sort action,
    // keeps unknowns last in either direction and limits large rosters to one page.
    function table(id,label,rows,cols,initial=0,direction=1) {
      if(!rows.length) return empty('No matching records for this scope.');
      const st=(p.tables??={})[id]??={key:initial,dir:direction,page:0};
      const order=sorted(rows,cols[st.key][1],st.dir);
      const size=40, pages=Math.ceil(rows.length/size);
      st.page=Math.min(st.page,pages-1);
      const headers=cols.map(([name],i)=>{
        const on=i===st.key;
        const label=esc(name)+(on ? st.dir===1?' ↑':' ↓':' ↕');
        return '<th scope="col"'+(on?' aria-sort="'+(st.dir===1?'ascending':'descending')+'"':'')+'>'+
          button(label,()=>{st.dir=on?-st.dir:1;st.key=i;st.page=0;rerender()},'','data-focus="'+id+i+'"')+'</th>';
      }).join('');
      const body=order.slice(st.page*size,(st.page+1)*size).map(row=>'<tr>'+cols.map(([,get,show])=>
        '<td>'+(show?show(row):esc(get(row)??'—'))+'</td>').join('')+'</tr>').join('');
      const pager=pages>1 ? '<div class="d-row">'+
        button('Previous',()=>{st.page--;rerender()},'',st.page?'':'disabled')+
        '<span>Page '+(st.page+1)+' of '+pages+' · '+num(rows.length)+' records</span>'+
        button('Next',()=>{st.page++;rerender()},'',st.page<pages-1?'':'disabled')+'</div>' : '';
      return `<div class="d-scroll" data-scroll="${id}" tabindex="0" role="region" aria-label="${esc(label)}"><table aria-label="${esc(label)}"><thead><tr>${headers}</tr></thead><tbody>${body}</tbody></table></div>${pager}`;
    }

    const rank=r=>r.rank ? '#'+r.rank+' of '+r.peers : 'Unranked';
    const status=r=>'<b class="'+({open:'d-open',met:'d-up',missed:'d-down'}[r.status]||'')+'">'+statuses[r.status]+'</b>';
    const source=r=>!r.source?'Missing KPI or coaching source':r.through?'Verified through '+esc(r.through):'Coverage unverified';
    function responseCard(l,m) {
      const r=D.response(l,T,m,A);
      return button(tag(laneLabel(l))+'<strong>'+esc(D.label(l,m))+' →</strong>'+
        '<span class="d-big">'+pct(r.rate)+'</span><span>'+r.met+' / '+r.total+' coached in time · '+rank(r)+'</span>'+
        '<span class="d-bar"><i style="width:'+Math.min(100,100*(r.rate||0))+'%"></i></span>'+
        '<span><b class="d-down">'+r.missed+' missed</b> · <b class="d-open">'+r.open+' open</b></span>'+
        '<small>'+r.missing+' unverified · '+r.low+' low sample<br>'+source(r)+'</small>',
        ()=>go('opportunities',{lane:l,metric:m}),'d-card');
    }
    function opportunities() {
      const r=D.response(L,T,M,A);
      const toggle='<div class="d-row">'+['Opportunities','Response rankings'].map((name,i)=>
        button(name,()=>{p.ranks=!!i;rerender()},'','aria-pressed="'+(!!p.ranks===!!i)+'" data-focus="rank'+i+'"')).join('')+'</div>';
      const help='<p>Weeks ending '+first+' through '+A+' qualify when the result falls below goal. A Quick Focus coaching match in that week or the next earns credit. Open and unverified weeks stay outside the response rate. Low sample flags can overlap any status and indicate fewer than '+(M==='callQuality'?'3 evaluations':'10 units of volume')+'.</p>';
      if(p.ranks) {
        const rows=D.teams(L).map(team=>({team,...D.response(L,team,M,A)}));
        return card(tag('60 days · '+laneLabel(L))+'<h2>'+esc(metric)+' response rankings</h2>'+toggle+help+
          '<small>Ranks compare coaches within this lane and KPI. At least five evaluable rep-weeks, available sources, no unverified weeks and two qualifying coaches are required. Overall Coach Rankings use the separate historical score.</small>'+
          table('ranks','Coach response rankings',rows,[
            ['Rank',r=>r.rank],['Coach',r=>r.team,r=>button(esc(r.team),()=>go('opportunities',{team:r.team}),'d-link')],
            ['Response',r=>r.rate,r=>pct(r.rate)],['In time',r=>r.met],['Evaluable',r=>r.total],
            ['Missed',r=>r.missed],['Open',r=>r.open],['Unverified',r=>r.missing],['Low sample',r=>r.low]
          ]));
      }
      const rows=r.rows.filter(x=>(!p.onlyWeek||x.week===p.onlyWeek)&&(!p.status||x.status===p.status)&&(!p.find||x.rep.toLowerCase().includes(p.find.toLowerCase())));
      const redWeeks=[...new Set([...r.rows.map(x=>x.week),...(p.onlyWeek?[p.onlyWeek]:[])])].sort().reverse();
      return card(tag('60 days · '+laneLabel(L))+'<h2>'+esc(metric)+' follow-up</h2>'+toggle+help+
        '<strong>'+pct(r.rate)+' · '+r.met+' / '+r.total+' in time · '+rank(r)+'</strong>'+
        '<small>'+source(r)+' · '+r.low+' low sample</small>'+
        '<div class="d-tools">'+select('status','Follow-up',[['','All ('+r.rows.length+')'],...Object.entries(statuses).map(([k,t])=>[k,t+' ('+r[k]+')'])],p.status||'')+
        select('onlyWeek','Week of',[['','All qualifying weeks'],...redWeeks.map(w=>[w,w])],p.onlyWeek||'')+
        input('find','Find representative',p.find,'search')+'</div>'+
        table('opps','Below-goal opportunities',rows,[
          ['Representative',x=>x.rep,x=>repLink(x.rep,x.week,undefined,undefined,{team:x.team||T})],
          ['Owner that week',x=>x.team||'Unknown'],
          ['Week of',x=>x.week,x=>button(esc(x.week),()=>details(x.rep,x.week,undefined,undefined,{team:x.team||T}),'d-link')],
          ['Result',x=>x.rate,x=>pct(x.rate)+'<small>Goal '+pct(x.goal)+'</small>'],
          ['Below goal',x=>x.gap,x=>num(x.gap*100)+' pp'],
          ['Volume',x=>x.d,x=>count(x)+(x.low?'<small>Low sample</small>':'')],
          ['Due',x=>x.due],['Status',x=>x.status,status],
          ['Matched coaching',x=>x.matches[0]?.date,x=>x.matches.map(e=>eventLink(e,{team:x.team||T})+'<small>'+esc(String(e.desc||'').slice(0,110))+'</small>').join('')||'—']
        ],6));
    }

    function weeklySummary(){
      const now=period(week,end), old=period(prev,endOf(prev));
      const change=finite(now.rate)&&finite(old.rate)?now.rate-old.rate:null;
      const gap=now.n-goal*now.d;
      const toGoal=finite(now.rate)&&finite(goal) ? (M==='callQuality'? pp(now.rate-goal)+' vs goal'
        : num(Math.abs(Math.floor(gap+1e-9)))+(gap< -1e-9?' short of goal':' above required count')) : 'Goal gap unavailable';
      return grid(heroStat(metric,pct(now.rate),week+' → '+end+' · '+count(now))+
        heroStat('Previous complete week',pct(old.rate),prev+' → '+endOf(prev)+' · '+count(old))+
        heroStat('Weekly change',pp(change),'Goal '+pct(goal)+' · '+toGoal));
    }
    function banner(){
      // Keep the original ranking calculation and its own filters intact.
      // Loading a second team's report must never change the timeline index.
      let score='Coach rankings →', note='Select a team for its historical grade.';
      const {sd,ed,weeks}=getSelectedWindow();
      if(T && L!==mode) note='Switch Coach Rankings to '+laneLabel(L)+' to view this grade.';
      else if(T && !weeks.length) note='Set a date range in Coach Rankings to see this grade.';
      else if(T) {
        const savedIndex=teamIndex;
        try {
          const min=(parseFloat(els.minCovInp.value)||0)/100;
          const reps=getTeamRepSummary(T,weeks,getGoalFracForKpi(els.kpiSel.value),
            els.oppSel.value||'',parseFloat(els.oppMin.value)||0,sd,ed)
            .filter(x=>x.withDataN>0 && x.withDataN/weeks.length>=min);
          const historical=computeCoachCard(reps);
          score=historical.seg2plus ? 'Grade '+gradeFromScore(historical.score)+' · '+pct(historical.coverage)+' →':'No qualifying streaks →';
          note=(getKpiDef()?.label||'KPI')+' · '+D.day(sd)+' through '+D.day(ed)+' · Coach Rankings filters';
        } finally { teamIndex=savedIndex; }
      }
      return '<header class="d-banner"><div>'+tag(active.map(laneLabel).join(' + ')+' · As of '+A)+
        '<h2>'+esc(T||'All teams')+'</h2></div><div>'+
        button(tag('Historical streak score')+'<strong>'+esc(score)+'</strong><small>'+esc(note)+'</small>',()=>CG.go('rankings'),'d-score')+'</div></header>';
    }
    function impactRoster(l,m,w){
      go('roster',{lane:l,metric:m},{span:'custom',start:w,finish:endOf(w),
        tables:{roster:{key:4,dir:-1,page:0}}});
    }
    function metricCard(l,m){
      const points=Array.from({length:8},(_,i)=>{
        const w=add(week,7*(i-7));
        return {w,...D.period(l,T,m,w,endOf(w))};
      });
      const now=points[7],old=points[6],target=D.goal(l,m);
      const measured=points.filter(v=>finite(v.rate));
      if(extra.includes(m)&&!measured.length)return '';
      const title=D.label(l,m),quality=m==='callQuality';
      const volume=v=>!v.d?'No measurement':quality?num(v.d)+' evaluations':count(v);
      const diff=finite(now.rate)&&finite(old.rate)?now.rate-old.rate:null;
      const gap=finite(now.rate)&&finite(target)?now.rate-target:null;
      const needed=gap===null?null:Math.ceil(target*now.d-1e-9)-now.n;
      const goalText=gap===null?'No comparison':quality?pp(gap)+' vs goal':
        needed===0?'Goal met':num(Math.abs(needed))+(m==='wiperRate'?' wiper sales':' appointments')+(needed>0?' short':' above target');
      const values=[target,...measured.map(v=>v.rate)].filter(finite);
      const lo=Math.max(0,Math.floor((Math.min(...values)-.025)*20)/20);
      const hi=Math.max(lo+.1,Math.ceil((Math.max(...values)+.025)*20)/20);
      const x=i=>20+40*i, y=r=>109-94*(r-lo)/(hi-lo);
      const id='trend-'+l+'-'+m;
      // Break the line across unmeasured weeks. Each interval has its own
      // fill so an isolated point cannot imply continuity with another week.
      const graph=points.map((v,i)=>{
        if(!finite(v.rate))return '';
        const b=points[i-1],X=x(i),Y=y(v.rate);
        return (finite(b?.rate)?
          `<path fill="url(#${id})" d="M${X-40},109 V${y(b.rate)} L${X},${Y} V109 Z"/>
           <path fill="none" stroke="currentColor" stroke-width="3" d="M${X-40},${y(b.rate)} L${X},${Y}"/>`:'')+
          `<circle cx="${X}" cy="${Y}" r="${i===7?6:4}" stroke="white" stroke-width="2" fill="currentColor"/>`;
      }).join('');
      const keys=points.map((v,i)=>{
        const label=v.w+' through '+endOf(v.w)+' · '+pct(v.rate)+' · '+volume(v);
        return button('<span>'+date(v.w)+'</span><strong>'+pct(v.rate)+'</strong>',
          ()=>impactRoster(l,m,v.w),'','data-focus="'+id+i+'" aria-label="'+esc(label+' · Open team impact')+'" title="'+esc(label)+'"');
      }).join('');
      return `<section class="d-card d-metric" data-metric="${m}" data-lane="${l}">
        <h3>${esc(title)}</h3>
        <div class="d-row d-split"><strong class="d-big">${pct(now.rate)}</strong>
          <span class="d-change">${diff===null?'No weekly comparison':pp(diff)+' this week'}</span></div>
        <small>${volume(now)} · Prior week ${pct(old.rate)} (${volume(old)})</small>
        <div class="d-mini">
          <svg viewBox="0 0 320 112" preserveAspectRatio="none" aria-hidden="true">
            <defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".28"/><stop offset="1" stop-color="currentColor" stop-opacity=".02"/></linearGradient></defs>
            <path stroke="#dce8e8" d="M0 15H320 M0 62H320 M0 109H320"/>
            ${finite(target)?'<path stroke="#935409" stroke-width="1.6" stroke-dasharray="5 4" d="M0 '+y(target)+'H320"/>':''}
            ${graph}
          </svg>
          <div class="d-week-links">${keys}</div>
        </div>
        <div class="d-row d-split"><span class="d-target">Goal ${pct(target)}</span><span>${goalText}</span></div>
        <div class="d-kpi-actions">
          ${button('Team impact →',()=>impactRoster(l,m,week),'','data-focus="'+id+'impact"')}
          ${extra.includes(m)?'':button('Team health →',()=>go('health',{lane:l,metric:m},{week}),'d-link','data-focus="'+id+'health"')}
        </div>
      </section>`;
    }
    function overview(){
      return active.map(l=>'<h2>'+laneLabel(l)+' performance</h2>'+
        '<small>Eight weeks ending '+end+'. Select any week to see each representative’s impact. Dashed lines show goals.</small>'+
        '<div class="d-grid d-kpis">'+[...D.metrics(l),...(l==='retail'?extra:[])].map(m=>metricCard(l,m)).join('')+'</div>').join('')+
        '<div class="d-row d-split"><h2>Where did we follow up?</h2>'+
        button('Compare response rankings',()=>go('opportunities',{},{ranks:true}))+'</div>'+
        '<p>'+first+' through '+A+' · Each card tracks below-goal rep-weeks. Open a card to see who still needs coaching and verify report coverage.</p>'+
        active.map(l=>grid(D.metrics(l).map(m=>responseCard(l,m)).join(''))).join('')+
        card('<h3>What to review next</h3><div class="d-row">'+
          button('Team trend and drivers →',()=>go('health',{},{week}))+
          button('Representative calendars →',()=>go('roster'))+
          button('Historical coach scores →',()=>CG.go('rankings'))+'</div>'+
          '<small>Historical scores use the original streak and coverage rules. Check the filters on Coach Rankings.</small>');
    }

    function roster(){
      const span=p.span||'4', custom=span==='custom';
      const start=custom?(p.start||add(last,-21)):add(last,-7*(Number(span)-1));
      const finish=custom?(p.finish||endOf(last)):endOf(last);
      const tools='<div class="d-tools">'+select('span','Roster period',
        [['1','Last complete week'],['4','Last 4 complete weeks'],['8','Last 8 complete weeks'],['13','Last 13 complete weeks'],['custom','Custom range']],span)+
        (custom?input('start','Start',start)+input('finish','End',finish,'date','max="'+A+'"'):'')+
        input('find','Find representative',p.find,'search')+'</div>';
      if(start>finish || finish>A) return card(tools+empty('Choose a start on or before the end, and an end on or before the reporting date.'));
      const days=Math.round((Date.parse(finish)-Date.parse(start))/86400000)+1;
      const priorStart=add(start,-days), priorEnd=add(start,-1);
      const weeks=D.weeks(start,finish), latest=weeks.at(-1);
      const byRep=new Map(), latestRed=new Map();
      for(const e of D.events(L,T,M,start,finish)) if(!byRep.has(e.rep)) byRep.set(e.rep,e);
      for(const x of D.opportunities(L,T,M,A)) if(!latestRed.has(x.rep)||latestRed.get(x.rep).week<x.week) latestRed.set(x.rep,x);
      const rows=D.reps(L,T,start,finish).filter(rep=>!p.find||rep.toLowerCase().includes(p.find.toLowerCase())).map(rep=>{
        const current=period(start,finish,rep), prior=period(priorStart,priorEnd,rep);
        const change=finite(prior.rate)&&finite(current.rate)?current.rate-prior.rate:null;
        return {rep,current,prior,change,event:byRep.get(rep),red:latestRed.get(rep)};
      });
      const calendar=x=>'<div class="d-cal" data-scroll="cal'+esc(x.rep)+'">'+weeks.map(w=>{
        const v=period(w<start?start:w,endOf(w)>finish?finish:endOf(w),x.rep);
        const measured=finite(v.rate)&&finite(goal);
        const state=measured?v.rate>=goal?'At goal':'Below goal':'';
        const title=esc(x.rep+' · '+w+' · '+pct(v.rate)+' · '+count(v)+' '+state);
        return button(date(w)+'<br>'+(measured?(v.rate>=goal?'✓ ':'↓ '):'')+pct(v.rate),
          ()=>details(x.rep,w,start,finish),measured?(v.rate>=goal?'d-up':'d-down'):'',
          'aria-label="'+title+'" title="'+title+'"');
      }).join('')+'</div>';
      return card(tag(laneLabel(L))+'<h2>'+esc(metric)+' roster</h2>'+tools+
        '<small>'+start+' → '+finish+' compared with '+priorStart+' → '+priorEnd+
        '. Impact is the team rate with this rep minus the rate without them. Follow-up shows the latest red week in the 60-day window through '+A+
        '. Select a date for evidence. Sort the calendar by the final week.</small>'+
        table('roster','Representative roster',rows,[
          ['Representative',x=>x.rep,x=>repLink(x.rep,latest,start,finish)],
          ['Result',x=>x.current.rate,x=>pct(x.current.rate)],
          ['Volume',x=>x.current.d,x=>count(x.current)],
          ['Change',x=>x.change,x=>pp(x.change)+'<small>Prior '+pct(x.prior.rate)+'</small>'],
          ['Impact on team rate',x=>x.current.impact,x=>button(pp(x.current.impact),()=>details(x.rep,latest,start,finish),'d-link','aria-label="'+esc('Explain '+x.rep+' impact on team rate')+'"')],
          [extra.includes(M)?'Latest coaching (all topics)':'Latest relevant coaching',x=>x.event?.date,x=>x.event?eventLink(x.event):'-'],
          ['Follow-up',x=>x.red?.status,x=>extra.includes(M)?'No preset':x.red?button(status(x.red)+'<small>'+esc(x.red.week)+'</small>',()=>details(x.rep,x.red.week),'d-link'):'-'],
          ['Weekly calendar',x=>period(latest>start?latest:start,finish,x.rep).rate,calendar]
        ]));
    }

    function movers(drivers){
      function list(up){
        const rows=sorted(drivers.filter(x=>finite(x.change)&&(up?x.change>0:x.change<0)),x=>x.change,up?-1:1).slice(0,5);
        return card('<h3>Top five '+(up?'risers':'fallers')+'</h3><small>'+prev+' → '+week+' · Rate and volume</small><div class="d-list">'+
          (rows.map(x=>button('<span>'+esc(x.rep)+'<small>'+pct(x.prior.rate)+' ('+count(x.prior)+') → '+
            pct(x.current.rate)+' ('+count(x.current)+')</small></span>'+pp(x.change),()=>details(x.rep,week,prev,end))).join('')||empty('No comparable movement.'))+'</div>');
      }
      return grid(list(true)+list(false))+
        card('<h2>Who drove the team change?</h2><p>Performance and changes in volume share together explain the team movement. Contributions add up before rounding. Select a rate to inspect that week.</p>'+
          table('drivers','Weekly contribution to team change',drivers,[
            ['Representative',x=>x.rep,x=>repLink(x.rep,week,prev,end)],
            ['Prior · '+prev,x=>x.prior.rate,x=>button(result(x.prior),()=>details(x.rep,prev,prev,end),'d-link')],
            ['Current · '+week,x=>x.current.rate,x=>button(result(x.current),()=>details(x.rep,week,prev,end),'d-link')],
            ['Rep change',x=>x.change,x=>pp(x.change)],
            ['Performance',x=>x.performance,x=>pp(x.performance)],
            ['Opportunity mix',x=>x.mix,x=>pp(x.mix)],
            ['Contribution to weekly team change',x=>x.contribution,x=>pp(x.contribution)]
          ],6,-1));
    }

    function chart(points,events){
      const turns=D.turns(M,points);
      const center=points.findIndex(x=>x.week===p.zoom);
      const zoomed=center>=0;
      const visible=zoomed?points.slice(Math.max(0,center-1),center+2):points;
      const values=[goal,...visible.map(x=>x.rate)].filter(finite);
      const lo=values.length?Math.min(...values)-.04:0;
      const hi=values.length?Math.max(...values)+.04:1;
      const y=v=>146-128*(v-lo)/(hi-lo);
      const width=100*visible.length;
      let marks=finite(goal)?`<path d="M0 ${y(goal)}H${width}" stroke="#986420" stroke-width="2" stroke-dasharray="6 4"/>`:'';
      let previous=null;
      const controls=visible.map((pt,i)=>{
        const x=50+100*i, measured=finite(pt.rate);
        const turn=turns.find(t=>t.week===pt.week);
        const n=events.filter(e=>e.week===pt.week).length;
        if(measured){
          if(previous) marks+=`<path d="M${previous.x} ${previous.y}L${x} ${y(pt.rate)}" stroke="#087668" stroke-width="3"/>`;
          marks+=`<circle cx="${x}" cy="${y(pt.rate)}" r="${turn?9:5}" fill="${turn?'#f9ca76':'white'}" stroke="#087668" stroke-width="3"/>`;
          previous={x,y:y(pt.rate)};
        }else previous=null;
        return button(date(pt.week)+'<strong>'+pct(pt.rate)+'</strong><small>'+count(pt)+'</small>'+
          (n?'<small class="d-up">◆ '+n+' session'+(n===1?'':'s')+'</small>':'')+
          (turn?'<small class="d-open">Turning point</small>':''),
          ()=>{p.zoom=pt.week;rerender()},'','data-focus="w'+pt.week+'" aria-pressed="'+(pt.week===p.zoom)+'" title="Focus '+pt.week+'"');
      }).join('');
      const from=visible[0].week,to=endOf(visible.at(-1).week);
      const records=events.filter(e=>e.date>=from&&e.date<=to);
      const selected=zoomed ? '<h3>Relevant coaching · '+from+' → '+to+'</h3>'+
        (records.length ? table('events','Coaching in focused weeks',records,[
          ['Representative',e=>e.rep,e=>repLink(e.rep,e.week)],['Session',e=>e.date,eventText]
        ],1,-1):empty('No matching sessions in these weeks.')):'';
      return card('<div class="d-row d-split"><h2>Weighted team trend</h2>'+
        button('Reset chart',()=>{delete p.zoom;rerender()},'',zoomed?'':'disabled')+'</div>'+
        '<small>Dashed line · Goal '+pct(goal)+'. Select a week for nearby coaching. Gold points mark sustained shifts across two weeks on each side.</small>'+
        '<div class="d-scroll" tabindex="0" role="region" aria-label="Weekly results"><div class="d-plot '+(zoomed?'d-zoom':'')+'" style="min-width:'+visible.length*91+'px">'+
        `<svg aria-hidden="true" viewBox="0 0 ${width} 164" preserveAspectRatio="none">${marks}</svg><div class="d-points" style="grid-template-columns:repeat(${visible.length},1fr)">${controls}</div></div></div>`+
        turns.filter(t=>t.week>=from&&t.week<=to).map(t=>'<small>'+t.week+' · '+pct(t.before.rate)+' ('+count(t.before)+') → '+pct(t.after.rate)+' ('+count(t.after)+') '+pp(t.change)+'</small>').join('')+selected);
    }

    function health(){
      const start=add(week,-77);
      const points=D.weeks(start,end).map(w=>({week:w,...period(w,endOf(w))}));
      const events=D.events(L,T,M,start,end), latest=new Map();
      for(const e of events) if(!latest.has(e.rep)) latest.set(e.rep,e);
      const measured=[],pending=[],insufficient=[];
      for(const e of latest.values()){
        const v=D.session(L,T,M,e,A), row={e,v};
        if(v.pending) pending.push(row);
        else if(!finite(v.change)||v.before.weeks<3||v.after.weeks<3) insufficient.push(row);
        else measured.push(row);
      }
      const drivers=D.drivers(L,T,M,week), comparable=drivers.filter(x=>finite(x.change));
      const up=comparable.filter(x=>x.change>0).length, improved=measured.filter(x=>x.v.change>0).length;
      const sessions=[...measured,...pending,...insufficient];
      return weeklySummary()+grid(
        heroStat('Comparable reps improving',ratio(up,comparable.length),up+' of '+comparable.length+' with results in both weeks · '+prev+' → '+week)+
        heroStat('Improving after coaching',ratio(improved,measured.length),improved+' of '+measured.length+' measured · '+pending.length+' pending · '+insufficient.length+' insufficient evidence'))+
        chart(points,events)+
        card('<h3>Observed change after coaching</h3><p>Each rep counts once, using their latest Quick Focus match from '+start+' through '+end+
          '. The comparison requires three measured, complete weeks on each side through '+A+'. The session week is excluded. Low samples and overlapping sessions can affect interpretation.</p>'+
          (sessions.length?'<details><summary>Review '+sessions.length+' representative sessions</summary>'+
            table('outcomes','Observed coaching outcomes',sessions,[
              ['Representative',x=>x.e.rep,x=>repLink(x.e.rep,x.e.week)],
              ['Coaching',x=>x.e.date,x=>eventText(x.e)],
              ['Before',x=>x.v.before.rate,x=>result(x.v.before)],
              ['After',x=>x.v.after.rate,x=>result(x.v.after)],
              ['Outcome',x=>x.v.change,x=>(x.v.pending?'Pending':x.v.before.weeks<3||x.v.after.weeks<3||!finite(x.v.change)?'Insufficient evidence':pp(x.v.change))+
                (x.v.low?'<small>Low sample</small>':'')+(x.v.overlap?'<small>Overlapping coaching</small>':'')]
            ])+'</details>':empty('No relevant coaching in the trend window.')))+movers(drivers);
    }

    function coverage(){
      const c=D.coverage();
      const from=p.coverStart??c.start??'', to=p.coverEnd??c.end??'';
      const valid=from&&to&&from<=to&&to<=today;
      return card('<h3>Documented coaching coverage</h3>'+
        '<p>'+ (c.start&&c.end?'Verified '+esc(c.start)+' through '+esc(c.end)+'.':'No complete interval verified.')+
        ' Confirm only dates covered in full by the loaded report for all coaches in both lanes. This confirmation lasts for this session and resets when sources reload. Without full coverage, unmatched closed weeks stay unverified.</p>'+
        '<div class="d-tools">'+input('coverStart','Complete from',from,'date','max="'+today+'"')+
        input('coverEnd','Complete through',to,'date','max="'+today+'"')+
        button('Confirm complete coverage',()=>{D.confirmCoverage(from,to);rerender()},'',valid?'':'disabled')+
        button('Clear confirmation',()=>{D.confirmCoverage('','');delete p.coverStart;delete p.coverEnd;rerender()})+'</div>');
    }

    const old=el.querySelector('.cgd');
    const activeField=old?.contains(document.activeElement)?document.activeElement:null;
    const cursor=activeField?.selectionStart;
    const focus=activeField?.dataset.focus||activeField?.dataset.field;
    const scrolled=new Map(Array.from(old?.querySelectorAll('[data-scroll]')||[],n=>[n.dataset.scroll,n.scrollLeft]));
    const body=tab==='opportunities'?coverage()+opportunities():tab==='roster'?roster():tab==='health'?health():overview();
    el.innerHTML='<div class="cgd">'+(tab==='overview'?banner():'')+filterBar()+body+'</div>';
    const root=el.firstElementChild;
    for(const n of root.querySelectorAll('[data-scroll]')) n.scrollLeft=scrolled.get(n.dataset.scroll)??p.scroll?.[n.dataset.scroll]??0;
    if(p.sessionsOpen&&root.querySelector('details')) root.querySelector('details').open=true;
    const restore=focus||p.focus;
    const target=Array.from(root.querySelectorAll('[data-focus],[data-field],[data-command]')).find(n=>
      (n.dataset.focus||n.dataset.field||'cmd'+n.dataset.command)===restore);
    if(target){
      target.focus({preventScroll:true});
      if(cursor!=null&&target.type==='search') target.setSelectionRange(cursor,cursor);
    }
    delete p.focus;
    function savePosition(){
      p.sessionsOpen=!!root.querySelector('details[open]');
      p.scroll=Object.fromEntries(Array.from(root.querySelectorAll('[data-scroll]'),n=>[n.dataset.scroll,n.scrollLeft]));
    }
    root.onclick=e=>{
      const b=e.target.closest('[data-command]');
      if(!b||b.disabled)return;
      savePosition();
      p.focus=b.dataset.focus||'cmd'+b.dataset.command;
      commands[Number(b.dataset.command)]();
    };
    const change=e=>{
      const field=e.target.dataset.field, value=e.target.value;
      if(!field || (e.type==='input')!==(field==='find')) return;
      savePosition();
      if(field==='pair') [CG.scope.lane,CG.scope.metric]=value.split('/');
      else if(field==='team'||field==='asOf') CG.scope[field]=value;
      else if(field==='week') CG.scope.week=value;
      else p[field]=value;
      if(field==='asOf')delete CG.scope.week;
      if(['pair','team','asOf','week'].includes(field)) delete p.zoom;
      Object.values(p.tables||{}).forEach(t=>t.page=0);
      rerender();
    };
    root.oninput=root.onchange=change;
  }
  window.CGDashboard={render};
})();

