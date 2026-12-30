/* An optional study builder. It consumes already scoped records and never
   expands the selection. Raw workbook records remain in the current session. */
(function(root){
'use strict';
const A=typeof module==='object'&&module.exports?require('./coaching-activity.js'):root.CoachingActivity;
const {DAY,fold,person,date,when}=A,finite=Number.isFinite;
const tidy=v=>String(v??'').trim(),unique=a=>[...new Set(a)],num=v=>{
 if(finite(v))return v;
 if(typeof v!=='string'||!v.trim())return null;
 const raw=v.trim().replace(/^\$\s*/,''),accounting=raw.startsWith('(')&&raw.endsWith(')');
 const s=(accounting?raw.slice(1,-1):raw).trim();
 if(!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)\s*%?$/.test(s))return null;
 const n=Number(s.replace(/[,%\s]/g,''))*(accounting?-1:1);
 return finite(n)?n/(s.endsWith('%')?100:1):null;
};


const numericKinds=['sum','mean','ratio','min','max','median','percent','points'];
const valueKinds=[...numericKinds,'unique'];
function week(t,start=0){
 return finite(t)?t-((new Date(t).getUTCDay()+7-Number(start))%7)*DAY:null;
}
function counts(raw,zero=false){
 const list=unique(String(raw??'').trim().split(/[,;|\s]+/).filter(Boolean).map(Number));
 if(!list.length||list.some(n=>!Number.isSafeInteger(n)||n<(zero?0:1)))throw Error('Enter whole counts separated by commas, such as 3, 4, 5.');
 return list.sort((a,b)=>a-b);
}
function fields(headers,kind,mapped={}){
 const d=A.fields(headers,kind==='checklist'?'corrective':'coaching',mapped);
 const find=(...choices)=>choices.find(c=>c&&headers.includes(c))||'';
 const best=(...choices)=>choices.map(s=>headers.find(h=>fold(h).replace(/\W/g,'')===fold(s).replace(/\W/g,''))).find(Boolean)||'';
 return {date:find(d.date,mapped.date,best('Week','Week Of','Week Ending','Week Start','Week Beginning','Report Date','Timestamp','Period Date','Business Date','Interaction Date')),
  coach:find(d.coach,mapped.coach),rep:find(d.rep,mapped.rep,d.staff,best('Username','User ID','Login','Account','ID')),
  staff:d.staff,id:kind==='documented_coaching'||kind==='checklist'?d.id:'',
  level:d.level,text:d.text||d.incident,filters:[],dedup:kind==='documented_coaching'||kind==='checklist'};
}
function filters(rules){
 const predicates=[];
 for(const {field,op,value} of rules||[]){
  if(!field)throw Error('Choose a column for each filter or remove the empty filter.');
  const values=String(value??'').split(/[,|\n]/).map(fold).filter(Boolean);
  if(!['empty','filled'].includes(op)&&!values.length)throw Error('Enter a filter value for '+field+'.');
  if(['gt','gte','lt','lte'].includes(op)&&!finite(num(value)))throw Error('Enter a number for '+field+'.');
  predicates.push(row=>{
   const x=fold(row[field]),v=num(row[field]),n=num(value);
   switch(op){
    case 'all':return values.every(v=>x.includes(v));
    case 'exclude':return !values.some(v=>x.includes(v));
    case 'is':return values.includes(x);
    case 'isnot':return !values.includes(x);
    case 'empty':return !x;
    case 'filled':return !!x;
    case 'gt':return finite(v)&&v>n;
    case 'gte':return finite(v)&&v>=n;
    case 'lt':return finite(v)&&v<n;
    case 'lte':return finite(v)&&v<=n;
    default:return values.some(v=>x.includes(v));
   }
  });
 }
 return row=>predicates.every(f=>f(row));
}
function bounds(spec){
 const from=when(spec.from),to=when(spec.to);
 if(from!=null&&to!=null&&from>to)throw Error('The start date must come before the end date.');
 return t=>(from==null||t>=from)&&(to==null||t<=to);
}
function validate(q,headers){
 const {a,b,lookup,mode,match}=q;
 if(!['nth','prior','same','profile'].includes(mode))throw Error('Choose how to connect the two sources.');
 if(mode!=='profile'&&(!a.date||!b.date))throw Error('Select dates in both sources for a timed study. Use “Match by person or key” to connect undated data.');
 if(match==='calendar'&&mode!=='same')throw Error('Match by calendar alone requires the same period on both sides.');
 if(!['calendar','coach'].includes(match)&&(!a.rep||!b.rep))throw Error('Choose a matching field on both sides, such as a name or ID.');
 if(['both','coach'].includes(match)&&(!a.coach||!b.coach))throw Error('Match by coach requires a coach column in both sources.');
 if(mode==='nth'&&!q.every||mode==='prior')counts(q.counts,mode==='prior');
 if(q.from&&q.to&&when(q.from)>when(q.to))throw Error('The start date must come before the end date.');
 if(mode==='profile'&&(q.from||q.to)&&!a.date&&!b.date)throw Error('Clear the date range to use two undated sources.');
 if(mode==='prior'&&!['warning','event','count'].includes(b.kind))throw Error('Count earlier activity for individual outcome events. Choose an event or warning outcome.');
 if(b.kind==='warning'&&!b.level)throw Error('Choose the column that contains corrective levels.');
 if(valueKinds.includes(b.kind)&&!b.value)throw Error('Pick the outcome field to measure.');
 if(b.kind==='ratio'&&(!b.den||b.den===b.value))throw Error('Choose a different denominator for the rate.');
 if(lookup?.enabled&&(!lookup.source||!lookup.rep||!lookup.value||!lookup.key))throw Error('Connect a field from the study with a key and group on your lookup sheet.');
 if(!headers)return;
 for(const [side,s] of [['a',a],['b',b],...(lookup?.enabled?[['lookup',lookup]]:[])]){
  const h=headers[side]||[];
  const required=[...(s.filters||[]).map(f=>f.field)];
  if(side==='lookup')required.push(s.rep,s.value);
  else {
   if(match!=='calendar'&&match!=='coach')required.push(s.rep);
   if(match==='coach'||match==='both')required.push(s.coach);
   required.push(s.date,s.id);
   if(side==='b'){
    if(s.kind==='warning')required.push(s.level);
    if(valueKinds.includes(s.kind))required.push(s.value);
    if(s.kind==='ratio')required.push(s.den);
   }
   if(side===(mode==='prior'?'b':'a')){
    if(q.group==='column')required.push(q.groupField);
    if(lookup?.enabled)required.push(lookup.key);
   }
  }
  if(!h.length)throw Error('Choose and load a source for '+(side==='a'?'activity':side==='b'?'outcomes':'the lookup')+'.');
  const absent=required.find(k=>k&&!h.includes(k));
  if(absent)throw Error('“'+absent+'” is missing. Review the field mappings for '+(side==='a'?'activity':side==='b'?'outcomes':'the lookup')+'.');
 }
 if(q.group==='column'&&!q.groupField)throw Error('Choose the field to group results by.');
}
function reader(spec,side,q){
 const rows=[],cache=new Map(),names=new Map(),seen=new Set(),match=filters(spec.filters),inRange=bounds(q);
 const tally={input:0,eligible:0,undated:0,duplicate:0,unkeyed:0,filtered:0,unusable:0,lo:null,hi:null};
 const anchor=side===(q.mode==='prior'?'b':'a');
 const key=(v,raw=false)=>{
  if(raw)return fold(v);
  if(!names.has(v))names.set(v,person(v));return names.get(v);
 };
 // The anchor date controls the study range. A weekly outcome can be
 // stamped on another day of that week, including outside the date filter.
 const includeDate=spec.date&&(anchor||q.mode==='profile');
 const owner=spec.coach,who=spec.rep;
 function add(row){
  const index=++tally.input;
  if(!row||typeof row!=='object'){tally.unusable++;return}
  let t=null;
  if(spec.date){
   const x=row[spec.date];
   if(!cache.has(x))cache.set(x,when(x));
   t=cache.get(x);
   if(!finite(t)){tally.undated++;return}
   if(tally.lo==null||t<tally.lo)tally.lo=t;
   if(tally.hi==null||t>tally.hi)tally.hi=t;
   if(includeDate&&!inRange(t))return;
  }
  const coach=tidy(row[owner]),rep=tidy(row[who]),
   c=key(coach),id=key(rep,q.match==='exact');
  if(q.match!=='calendar'&&(
   (q.match!=='coach'&&(!id||/^(?:unknown|null|n\/a|n a|unassigned)$/i.test(id)))||
   (['both','coach'].includes(q.match)&&(!c||/^(?:unknown|null|n\/a|n a|unassigned)$/i.test(c))))){tally.unkeyed++;return}
  let k=q.match==='calendar'?'all':q.match==='coach'?c:q.match==='both'?c+'\0'+id:id;
  if(spec.extra){const extra=fold(row[spec.extra]);if(!extra){tally.unkeyed++;return}k+='\0'+extra}
  tally.eligible++;
  if(!match(row)){tally.filtered++;return}
  if(side==='b'&&spec.kind==='warning'){
   const level=A.severity(row[spec.level]);
   if(!level||spec.warning&&spec.warning!==level){tally.filtered++;return}
  }
  let v=1,w=1;
  if(side==='b'){
   if(spec.kind==='unique')v=fold(row[spec.value])||null;
   else if(numericKinds.includes(spec.kind)){
    const raw=row[spec.value];v=num(raw);
    if(finite(v)&&spec.kind==='points'&&!String(raw).includes('%'))v/=100;
   }
   if(spec.kind==='ratio')w=num(row[spec.den]);
   if(v==null||!(w>0)){tally.unusable++;return}
  }
  // A malformed copy of a result must never consume its ID and hide
  // the first usable measurement for that event.
  if(spec.id||spec.dedup){
   const record=tidy(row[spec.id]);
   const stamp=record&&!/^(?:0|null|none|n\/a|-)$/i.test(record)?'id:'+record:
     spec.dedup?JSON.stringify([k,t,coach,rep,row[spec.level],row[spec.text],...Object.keys(row).filter(x=>x[0]!=='_').sort().map(h=>row[h])]):null;
   if(stamp&&seen.has(stamp)){tally.duplicate++;return}
   if(stamp)seen.add(stamp);
  }
  rows.push({t,k,coach,rep,index:row._riRow||index,v,w,row});
 }
 return {tally,rows,add};
}
function lower(list,t,after=false){
 let lo=0,hi=list.length;
 while(lo<hi){
  const m=(lo+hi)>>>1;
  if(list[m].t<t||(after&&list[m].t===t))lo=m+1;else hi=m;
 }
 return lo;
}
function append(map,k,r){
 let list=map.get(k);if(!list)map.set(k,list=[]);list.push(r);
}
function periodKey(t,grain,start){
 if(!finite(t))return '';
 if(grain==='month')return date(t).slice(0,7);
 if(grain==='year')return date(t).slice(0,4);
 return date(grain==='day'?t:week(t,start));
}
function groupName(q,record){
 const {group,groupField,start}=q;
 if(group==='all')return 'Overall';
 if(group==='column')return tidy(record.row[groupField])||'Unassigned';
 if(group==='person')return record.rep||'Unassigned';
 if(['day','week','month','year'].includes(group))return periodKey(record.t,group,start)||'Undated';
 return record.coach||'Unassigned';
}
function measure(list,kind){
 const n=list.length;
 if(kind==='event'||kind==='warning')return {n,x:+!!n};
 if(kind==='count')return {n,x:n};
 if(kind==='unique')return {n,x:new Set(list.map(r=>r.v)).size};
 if(!n)return {n:0,x:null};
 if(kind==='min'||kind==='max'){
  const compare=kind==='min'?Math.min:Math.max;
  return {n,x:list.reduce((x,r)=>compare(x,r.v),list[0].v)};
 }
 if(kind==='median'){
  const sorted=list.map(r=>r.v).sort((a,b)=>a-b);
  return {n,x:(sorted[(n-1)>>1]+sorted[n>>1])/2};
 }
 const sum=list.reduce((a,r)=>a+r.v,0),weight=list.reduce((a,r)=>a+r.w,0);
 return {n,x:['mean','percent','points'].includes(kind)?sum/n:kind==='ratio'?sum/weight:sum,sum,weight};
}

function summarize(list,q){
 const rate=q.mode==='prior'||['event','warning'].includes(q.b.kind);
 const volume=q.b.kind==='ratio'&&q.weight==='volume';
 const total=q.mode!=='nth'&&q.mode!=='prior'&&q.total&&!rate&&['sum','count'].includes(q.b.kind);
 let n=0,matched=0,paired=0,activity=0,outcomes=0;
 const people=new Set(),all=[0,0],preValues=[0,0],postValues=[0,0];
 const add=(values,m)=>{
  values[0]+=volume?m.sum:m.x;values[1]+=volume?m.weight:1;
 };
 const value=values=>values[1]?values[0]/(total?1:values[1]):null;
 for(const r of list){
  activity+=r.activity;
  if(r.reason)continue;
  n++;people.add(r.key);outcomes+=r.post.n;
  if(r.post.x>0)matched++;
  add(all,r.post);
  if(r.pair){paired++;add(preValues,r.pre);add(postValues,r.post)}
 }
 const x=value(all),pre=value(preValues),post=value(postValues);
 return {total:list.length,n,rate,matched,paired,x,pre,post,
   change:finite(pre)&&finite(post)?post-pre:null,activity,outcomes,people:people.size};
}
function table(entries,levels,q){
 const cols=levels.map(()=>[]),groups=new Map(),at=new Map(levels.map((x,i)=>[x,i]));
 for(const r of entries){
  const i=at.get(r.level);cols[i].push(r);
  if(!groups.has(r.group))groups.set(r.group,levels.map(()=>[]));groups.get(r.group)[i].push(r);
 }
 const total=cols.map(list=>summarize(list,q));
 const byGroup=Array.from(groups,([label,lists])=>({label,values:lists.map(l=>summarize(l,q))}));
 byGroup.sort((a,b)=>['day','month','week','year'].includes(q.group)?a.label.localeCompare(b.label):b.values[0].n-a.values[0].n||a.label.localeCompare(b.label));
 return {total,byGroup};
}
async function analyze(input,q,pause=async()=>{}){
 validate(q);
 const {a,b,lookup,mode}=q,kind=b.kind,prior=mode==='prior',nth=mode==='nth';
 const every=nth&&q.every;
 const levels=prior||nth&&!every?counts(q.counts,prior):[1];
 const filterGroup=lookup?.enabled?filters(lookup.filters):null;
 const stats={unmatched:0,ambiguous:0,filtered:0,noKey:0,other:0,conflicting:0};
 const extras=new Map();
 const lookupKey=v=>lookup.raw?fold(v):person(v);
 if(lookup?.enabled){
  let idx=0;
  for(const row of input.lookup||[]){
   if(++idx%4000===0)await pause('Preparing groups',idx);
   if(!row||typeof row!=='object'||!filterGroup(row))continue;
   const id=lookupKey(row[lookup.rep]),value=tidy(row[lookup.value]);
   if(!id||!value)continue;
   if(!extras.has(id))extras.set(id,value);
   else if(extras.get(id)!==value)extras.set(id,null);
  }
 }
 const study={};
 for(const [key,spec] of [['a',a],['b',b]]){
  const p=reader(spec,key,q);
  for(const row of input[key]||[]){
   p.add(row);if(p.tally.input%3500===0)await pause(key==='a'?'Matching activities':'Matching outcomes',p.tally.input);
  }
  study[key]=p;
 }
 const evidence=[],first=prior?study.b:study.a,other=prior?study.a:study.b;
 const coverage=other.tally,trigger=new Map(),values=new Map();
 const periodGroups=['month','week','day','year'].includes(q.group);
 const unit=mode==='same'?q.period:periodGroups?q.group:'';
 const timeline=mode==='profile'&&periodGroups&&(a.date||b.date);
 const invert=timeline&&!a.date;
 // When only the outcome has a date, its periods form the timeline. A
 // static roster can describe those periods but never supplies a date.
 const anchors=invert?other:first,linked=invert?first:other;
 // Many people share the same weekly stamps. Build the anchor keys first,
 // then index only the results that can participate in the chosen study.
 const periods=new Map();
 function tag(t){
  if(!periods.has(t))periods.set(t,periodKey(t,unit,q.start));
  return periods.get(t);
 }
 const keyFor=(r,includeTime)=>includeTime?r.k+'\u001f'+tag(r.t):r.k;
 const shift=(Number(q.shift)||0)*DAY;
 const grouped=mode==='same'||timeline;
 let processed=0;
 for(const r of anchors.rows){
  append(trigger,keyFor(r,grouped),r);
  if(++processed%3000===0)await pause('Grouping activity',processed);
 }
 processed=0;
 for(const r of linked.rows){
  if(mode==='same'&&shift)r.t+=shift;
  const id=keyFor(r,mode==='same');
  if(timeline||trigger.has(id))append(values,id,r);
  if(++processed%3000===0)await pause('Indexing matching results',processed);
 }
 await pause('Comparing records',0);
 const time=(x,y)=>x.t-y.t||x.index-y.index;
 const byWeek=prior&&q.priorUnit==='weeks';
 const window=Math.max(1,Math.trunc(+q.lookback||30))*(byWeek?7:1)*DAY;
 const size=q.unit==='weeks'?7*DAY:DAY;
 const left=size*Math.max(1,Math.trunc(+q.before||1)),right=size*Math.max(1,Math.trunc(+q.after||1));
 const observed=(lo,hi)=>{
  if(!finite(coverage.lo)||!coverage.eligible)return false;
  if(q.confirm)return true;
  if(q.unit==='weeks'&&nth&&q.weekly)return week(coverage.lo,q.start)<=lo&&week(coverage.hi,q.start)>=hi-(size-DAY);
  return coverage.lo<=lo&&coverage.hi>=hi;
 };
 const isEvent=['warning','event','count','unique'].includes(kind);
 let batch=0;
 function push(anchor,list,linked,level,activity,extra={}){
  let label=groupName(q,anchor);
  if(lookup?.enabled){
   const source=list.length?list:[anchor];
   const keys=unique(source.map(r=>lookupKey(r.row[lookup.key])).filter(Boolean));
   const value=keys.length===1?extras.get(keys[0]):keys.length>1?null:undefined;
   if(value===null)stats.ambiguous++;
   if(value===undefined)stats.unmatched++;
   if(!value&&lookup.only){stats.filtered++;return}
   if(q.group==='lookup')label=value??(value===null?'Ambiguous group':'Unmatched group');
  }
  if(extra.mixed&&q.group!=='lookup')label='Multiple groups';
  const {post,pre}=extra;
  const reason=extra.reason||(!finite(post?.x)?'Missing outcome':'');
  const pair=!!(!reason&&finite(pre?.x)&&!extra.preReason);
  evidence.push({level,activity,group:label,key:anchor.k,rep:anchor.rep,coach:anchor.coach,
   day:anchor.t,row:anchor.index,firstRelated:linked[0]?.t??null,relatedRow:linked[0]?.index??null,
   ...extra,reason,pair});
 }
 for(const [id,set] of trigger){
  if((batch+=set.length)>=2500){await pause('Comparing records',evidence.length);batch=0}
  const related=values.get(grouped&&mode!=='same'?set[0].k:id)||[];
  if(!related.length)stats.noKey+=set.length;
  if(nth||prior){related.sort(time);set.sort(time)}
  if(nth){
   if(!every&&q.common&&set.length<levels.at(-1)){stats.other++;continue}
   let lastStart=null;
   const candidates=every?set.length:levels.length;
   for(let cursor=0;cursor<candidates;cursor++){
    if(cursor&&cursor%2000===0)await pause('Comparing observations',evidence.length);
    const level=every?1:levels[cursor];
    const r=set[every?cursor:level-1];if(!r)continue;
    const start=q.unit==='weeks'?week(r.t,q.start):r.t;
    if(every&&q.collapse!==false&&start===lastStart){stats.collapsed=(stats.collapsed||0)+1;continue}
    lastStart=start;
    const lo=start-left,hi=start+size+right-DAY;
    const before=related.slice(lower(related,lo),lower(related,start));
    const after=related.slice(lower(related,start+size),lower(related,hi,true));
    const pre=measure(before,kind),post=measure(after,kind);
    const valid=(items,metric,x,y)=>{
     if(isEvent&&!observed(x,y))return 'Incomplete dates';
     if(!finite(metric.x))return 'No measured values';
     if(!isEvent&&q.full){
      const dates=new Set(items.map(r=>q.unit==='weeks'?week(r.t,q.start):r.t));
      if(dates.size<Math.round((y-x+DAY)/size))return 'Missing periods';
     }
     return '';
    };
    push(r,[r],after,level,every?1:level,{beforeFrom:lo,beforeTo:start-DAY,afterFrom:start+size,afterTo:hi,pre,post,
     preReason:valid(before,pre,lo,start-DAY),reason:valid(after,post,start+size,hi)});
   }
  }else if(prior){
   let cursor=0;
   for(const r of set){
    if(++cursor%2000===0)await pause('Counting earlier events',cursor);
    const until=byWeek?week(r.t,q.start):r.t,lo=until-window;
    const from=lower(related,lo),to=lower(related,until),n=to-from;
    const reason=observed(lo,until-DAY)?'':'Incomplete lookback';
    for(const level of levels){
     const met=q.exact?n===level:n>=level;
     push(r,[r],n?[related[from]]:[],level,n,{beforeFrom:lo,beforeTo:until-DAY,post:{n:+met,x:+met},reason});
    }
   }
  }else{
   const primary=invert?related:set,secondary=invert?set:related;
   if(invert&&!primary.length)continue;
   const r=primary[0],key=grouped?tag(set[0].t):'';
   const mixed=!periodGroups&&primary.some(x=>groupName(q,x)!==groupName(q,r));
   if(mixed)stats.conflicting++;
   const post=measure(secondary,kind);
   let reason='';
   if(!secondary.length){
    if(!other.tally.eligible||!other.rows.length&&!q.confirm&&!isEvent)reason='No measured outcome records';
    else if(mode==='same'&&!q.confirm&&(!finite(coverage.lo)||key<tag(coverage.lo+shift)||key>tag(coverage.hi+shift)))reason='Outside outcome dates';
    else if(!isEvent)reason='No measured values';
   }
   const anchor=invert?{...r,t:set[0].t}:r;
   push(anchor,primary,secondary,1,primary.length,{post,reason,mixed,period:key});
  }
 }
 if(q.common&&nth&&!every){
  const seen=new Map();
  for(const e of evidence)if(!e.reason)seen.set(e.key,(seen.get(e.key)||0)+1);
  const eligible=evidence.filter(r=>seen.get(r.key)===levels.length);
  stats.excluded=evidence.length-eligible.length;
  evidence.length=0;for(const r of eligible)evidence.push(r);
 }
 await pause('Summarizing matched records',evidence.length);
 return {levels,evidence,stats,a:study.a.tally,b:study.b.tally,activity:study.a.rows.length,outcome:study.b.rows.length,
  ...table(evidence,levels,q)};
}
const api={numericKinds,valueKinds,week,periodKey,counts,fields,filters,measure,validate,analyze,table,summarize};
if(typeof module==='object'&&module.exports)module.exports=api;else root.AllStarStudy=api;
})(typeof window==='undefined'?globalThis:window);
