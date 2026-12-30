/* Coach activity operates on scoped source rows only. A ratio of volumes
   describes two counts. It does not link a warning to a coaching session. */
(function(root){
'use strict';
const DAY=86400000, finite=Number.isFinite;
const tidy=v=>String(v??'').trim().replace(/\s+/g,' ');
const fold=v=>tidy(v).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'');
function person(v){
 let s=fold(v).replace(/[.’']/g,'').replace(/\s*\([^)]*\)\s*$/,'');
 if(s.includes(',')){const [family,...given]=s.split(',');s=given.join(' ')+' '+family}
 return tidy(s.replace(/[-_]/g,' '));
}
function when(v){
 if(v==null||v==='')return null;
 if(v instanceof Date)return Number.isFinite(+v)?Date.UTC(v.getFullYear(),v.getMonth(),v.getDate()):null;
 const value=tidy(v).replace(/^(?:week (?:ending|of|beginning|starting)|w\/e|w\/c)\s*[:-]?\s*/i,'');
 if(/^\d{8}$/.test(value)&&/^(?:19|20|21)/.test(value))return when(value.slice(0,4)+'-'+value.slice(4,6)+'-'+value.slice(6));
 if(/^\d{5}(?:\.\d+)?$/.test(value)&&+value>=15000&&+value<90000)return (Math.floor(+value)-25569)*DAY;
 const matches=value.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:T|\s|$)/);
 const local=value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})(?:\s|$)/);
 if(!matches&&!local){
   if(!/[a-z]{3}/i.test(value)||!/\d{4}/.test(value))return null;
   const t=new Date(value);
   return finite(+t)&&t.getFullYear()>=1950&&t.getFullYear()<2200?Date.UTC(t.getFullYear(),t.getMonth(),t.getDate()):null;
 }
 let [y,m,d]=matches?matches.slice(1,4).map(Number):[+local[3],+local[1],+local[2]];
 if(y<100)y+=y>=80?1900:2000;
 const t=Date.UTC(y,m-1,d),date=new Date(t);
 return y>=1950&&y<2200&&date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===d?t:null;
}
function date(t){return finite(t)?new Date(t).toISOString().slice(0,10):''}
function severity(value){
 const s=fold(value);
 if(!s||/^(?:no|not|void|cancelled|canceled|rescinded)(?:\s|$)/.test(s))return '';
 if(/\b(?:final|fww)\b/.test(s))return 'Final';
 if(/\b(?:written|ww)\b/.test(s))return 'Written';
 if(/\b(?:verbal|vw)\b/.test(s))return 'Verbal';
 return '';
}
function fields(headers,kind,mapped={}){
 const check=kind==='corrective',normalized=s=>fold(s).replace(/[^a-z0-9]/g,'');
 const keys=new Map(headers.map(key=>[normalized(key),key]));
 const pick=(...names)=>names.filter(Boolean).map(n=>keys.get(normalized(n))).find(Boolean)||'';
 return {
  coach:pick(check?'Coach Assigned':'Job Coach',mapped.coach,'Job Coach','Coach Assigned','Coach Name','Coach','Supervisor','Team Lead','Sheet','Team'),
  rep:pick(mapped.rep,'Associate Name','Employee Name','Representative Name','Representative','Agent Name','Rep','Name','Employee','Title'),
  staff:pick('Employee ID','Associate ID','Agent ID','Rep ID','Employee Number','Representative ID'),
  date:check?pick('Incident Date',mapped.date,'Date','Created On','Created Date','Created','Date Served'):
    pick(mapped.date,'Coaching Date','Date','Date Coached','Documented Date','Created On','Created'),
  id:check?pick('Checklist ID','Incident ID','Item ID','Record ID','ID'):pick('Coaching ID','Session ID','Event ID','Record ID','ID'),
  level:check?pick('Corrective','Corrective Action','Corrective Type','Warning Level','Disciplinary Action','Discipline','Action Taken','Warning'):pick('Coaching Type Multi','Coaching Type','Type Multi','Type','Topic'),
  text:pick(mapped.text,'Description','Coaching Description','Documented Coaching Condition','Notes','Coaching Notes','Details','Summary','Comments'),
  incident:check?pick('Incident','Incident Type','Incident Category','Type'):''
 };
}
function reader(kind,map){
 const check=kind==='corrective',seen=new Set(),days=new Map(),keys=new Map(),rows=[];
 const info={kind,map,rows,input:0,invalid:0,duplicates:0,unassigned:0,notWarnings:0,lo:null,hi:null};
 const key=v=>{if(!keys.has(v))keys.set(v,person(v));return keys.get(v)};
 function add(raw){
   info.input++;
   if(!raw||typeof raw!=='object'){info.invalid++;return}
   const sourceDate=raw[map.date];
   if(!days.has(sourceDate))days.set(sourceDate,when(sourceDate));
   const t=days.get(sourceDate);
   if(!finite(t)){info.invalid++;return}
   info.lo=info.lo==null?t:Math.min(info.lo,t);info.hi=info.hi==null?t:Math.max(info.hi,t);
   const value=tidy(raw[map.level]), level=check?severity(value):value;
   if(check&&!level){info.notWarnings++;return}
   const owner=tidy(raw[map.coach]),coach=key(owner), rep=tidy(raw[map.rep]),who=key(rep);
   const token=tidy(raw[map.id]),employee=fold(raw[map.staff]);
   const valid=s=>s&&!/^(?:-|0|n\/?a|unknown|null|none)$/i.test(s)?s:'';
   const id=valid(token),staff=valid(employee);
   const text=tidy(raw[map.text]),incident=tidy(raw[map.incident]);
   const stamp=id?'id:'+id:JSON.stringify([coach,staff,who,t,fold(value),fold(incident),fold(text)]);
   if(seen.has(stamp)){info.duplicates++;return}
   seen.add(stamp);
   if(!coach)info.unassigned++;
   rows.push({t,coach,owner,who,rep,staff,level,value,incident,text,row:info.input,kind});
 }
 return {info,add};
}
function build(sources,columns){
 const make=kind=>{const engine=reader(kind,columns[kind]);for(const row of sources[kind]||[])engine.add(row);return engine.info};
 return {coaching:make('coaching'),corrective:make('corrective')};
}
async function prepare(sources,columns,pause){
 const output={};
 for(const kind of ['coaching','corrective']){
  const engine=reader(kind,columns[kind]);
  let i=0;
  for(const row of sources[kind]||[]){engine.add(row);if(++i%3000===0)await pause(kind,i)}
  output[kind]=engine.info;
 }
 return output;
}
function overview(coaching,correctives){
 const all=new Map(),initials=new Map(),links=new Map(),aliases=new Map();
 const code=key=>{const p=key.split(' ');return p.length>1?p[0][0]+' '+p.at(-1):''};
 for(const r of coaching.rows){
  if(!r.coach||all.has(r.coach))continue;
  all.set(r.coach,r.owner);
  const short=code(r.coach);
  if(short)initials.set(short,initials.has(short)?null:r.coach);
 }
 for(const r of correctives.rows){
  if(!r.coach||links.has(r.coach))continue;
  const guess=initials.get(code(r.coach));
  // Never guess between two different full first names in an activity report.
  const short=guess&&(r.coach.split(' ')[0].length===1||guess.split(' ')[0].length===1);
  const target=all.has(r.coach)?r.coach:short?guess:r.coach;
  links.set(r.coach,target);aliases.set(r.coach,r.owner);
 }
 return {all,links,aliases};
}
function period(dataset,weeks=4,split){
 const last=dataset.coaching.hi??dataset.corrective.hi;
 if(!finite(last))return null;
 const n=Math.min(104,Math.max(1,Math.floor(+weeks||4)));
 const middle=when(split)??(last+DAY-7*n*DAY);
 return {weeks:n,from:middle-7*n*DAY,split:middle,to:middle+7*n*DAY-DAY};
}
const terms=v=>String(v||'').split(/[,\n|]/).map(fold).filter(Boolean);
function measurable(info){
 return info.lo!=null&&!!info.map?.coach&&!!info.map.date&&(info.kind!=='corrective'||!!info.map.level);
}
function available(info,a,b){
 return measurable(info)&&info.lo<=b&&info.hi>=a;
}
function range(info,a,b){
 return !available(info,a,b)?'missing':info.lo>a||info.hi<b?'partial':'observed';
}
function rate(a,b){return finite(a)&&finite(b)&&b>0?100*a/b:null}
function delta(a,b){return finite(a)&&finite(b)?b-a:null}
function fresh(){
 return {sessions:0,correctives:0,linked:0,eligible:0,followedSessions:0,people:new Set(),Verbal:0,Written:0,Final:0};
}
function score(output,r){
 if(r.kind==='coaching'){
  output.sessions++;
  if(r.associate)output.people.add(r.associate);
  if(r.eligible){output.eligible++;if(r.nextCount)output.followedSessions++}
 }
 else{output.correctives++;output[r.level]++;if(r.followed)output.linked++}
}
function finish(o,base,checks){
 const sessions=base?o.sessions:null,correctives=checks?o.correctives:null;
 return {...o,sessions,correctives,people:base?o.people.size:null,linked:checks&&base?o.linked:null,rate:rate(correctives,sessions),followup:rate(o.followedSessions,o.eligible)};
}
function series(list,span,dataset,coverage){
 const buckets=Array.from({length:2*span.weeks},(_,i)=>({t:span.from+i*7*DAY,...fresh()}));
 for(const row of list)score(buckets[Math.floor((row.t-span.from)/(7*DAY))],row);
 return buckets.map(b=>finish(b,(coverage&&measurable(dataset.coaching))||available(dataset.coaching,b.t,b.t+6*DAY),available(dataset.corrective,b.t,b.t+6*DAY)||(coverage&&measurable(dataset.corrective))));
}
function compare(rows,span,observed){
 const a=fresh(),b=fresh();
 for(const r of rows)score(r.t<span.split?a:b,r);
 const before=finish(a,observed[0],observed[1]),after=finish(b,observed[2],observed[3]);
 const change=Object.fromEntries(['sessions','correctives','rate','people','linked','followup'].map(k=>[k,delta(before[k],after[k])]));
 return {before,after,change};
}
// Locate a date boundary in a sorted list without searching every session
// for each warning, including long histories of the same associate.
function boundary(list,time,after=false){
 let lo=0,hi=list.length;
 while(lo<hi){
  const mid=(lo+hi)>>>1,t=list[mid].t;
  if(t<time||(after&&t===time))lo=mid+1;else hi=mid;
 }
 return lo;
}
function analyze(dataset,opts={}){
 const {coaching,corrective}=dataset,span=period(dataset,opts.weeks,opts.split);
 if(!span)return null;
 const around=Math.max(1,Math.min(180,Math.floor(+opts.days||30)));
 const names=overview(coaching,corrective),all=new Map(names.all);
 const active=terms(opts.terms),incident=terms(opts.incident);
 const words=(list,text)=>!list.length||list.some(key=>fold(text).includes(key));
 const groups=new Map(),events=[],recent=new Map(),warnings=new Map(),staff=new Map(),pairs=[];
 const join=(name)=>Object.hasOwn(opts.links||{},name)?opts.links[name]:names.links.get(name)||name;
 const remember=r=>{
   if(r.who&&r.staff){
     if(!staff.has(r.who))staff.set(r.who,r.staff);
     else if(staff.get(r.who)!==r.staff)staff.set(r.who,null);
   }
 };
 for(const r of coaching.rows)remember(r);
 for(const r of corrective.rows)remember(r);
 const repId=r=>r.staff?'id:'+r.staff:!r.who||staff.get(r.who)===null?'':staff.has(r.who)?'id:'+staff.get(r.who):'name:'+r.who;
 const save=r=>{
   if(!groups.has(r.coach))groups.set(r.coach,[]);
   groups.get(r.coach).push(r);
 };
 const allowTiming=measurable(corrective)&&measurable(coaching)&&
   !!(corrective.map.staff||corrective.map.rep)&&!!(coaching.map.staff||coaching.map.rep);
 const add=(map,coach,id,row)=>{
   if(!id)return;
   const k=JSON.stringify([coach,id]);
   if(!map.has(k))map.set(k,[]);
   map.get(k).push(row);
 };
 const window=around*DAY;
 const candidates=[];
 for(const raw of corrective.rows){
   if(!raw.coach||raw.t<span.from||raw.t>span.to+window||opts.level&&raw.level!==opts.level||!words(incident,raw.incident+' '+raw.text))continue;
   const coach=join(raw.coach),associate=repId(raw);
   add(warnings,coach,associate,raw);
   if(raw.t<=span.to)candidates.push({raw,associate,coach});
 }
 for(const list of warnings.values())list.sort((a,b)=>a.t-b.t);
 for(const raw of coaching.rows){
   if(!raw.coach||raw.t<span.from-window||raw.t>span.to+window||!words(active,raw.text))continue;
   const associate=repId(raw);
   add(recent,raw.coach,associate,raw);
   if(raw.t<span.from||raw.t>span.to)continue;
   // A session is counted once if at least one later warning occurs. Do
   // not assume an export continues past its most recent dated record.
   const eligible=!!(allowTiming&&associate&&corrective.lo<=raw.t+DAY&&corrective.hi>=raw.t+window);
   const group=associate&&warnings.get(JSON.stringify([raw.coach,associate]))||[];
   const start=boundary(group,raw.t,true);
   const nextCount=boundary(group,raw.t+window,true)-start;
   save({...raw,associate,eligible,nextCount,nextDate:nextCount?group[start].t:null});
 }
 for(const g of recent.values())g.sort((a,b)=>a.t-b.t);
 let noRep=0;
 for(const {raw,associate,coach} of candidates){
   if(!all.has(coach))all.set(coach,raw.owner);
   const group=associate&&recent.get(JSON.stringify([coach,associate]))||[];
   const end=boundary(group,raw.t);
   const before=end-boundary(group,raw.t-window);
   const after=boundary(group,raw.t+window,true)-boundary(group,raw.t,true);
   const r={...raw,associate,coach,followed:before>0,nearest:before?group[end-1].t:null,prior:before,later:after,
     windowOK:coaching.lo!=null&&raw.t-window>=coaching.lo&&raw.t+window<=coaching.hi};
   if(opts.linked&&!r.followed)continue;
   save(r);
 }
 const quality=[range(coaching,span.from,span.split-DAY),range(corrective,span.from,span.split-DAY),range(coaching,span.split,span.to),range(corrective,span.split,span.to)];
 const observed=quality.map((s,i)=>s!=='missing'||!!(opts.confirm&&measurable(i%2?corrective:coaching)));
 const byCoach=[];
 for(const [coach,list] of groups){
  const label=all.get(coach)||coach;
  if(opts.coach&&opts.coach!==coach||opts.query&&!fold(label).includes(fold(opts.query)))continue;
  byCoach.push({coach,label,...compare(list,span,observed)});
  for(const r of list){events.push(r);if(r.kind==='corrective'){pairs.push(r);if(!r.associate)noRep++}}
 }
 byCoach.sort((a,b)=>(b.after.sessions||0)-(a.after.sessions||0)||a.label.localeCompare(b.label));
 return {span,names,quality,observed,around,noRep,byCoach,events,pairs,allowTiming,weekly:series(events,span,dataset,opts.confirm&&coaching.lo!=null),...compare(events,span,observed)};
}
function selectCoach(result,coach,dataset,confirmed){
 const row=result.byCoach.find(r=>r.coach===coach);
 if(!row)return result;
 const events=result.events.filter(r=>r.coach===coach),pairs=events.filter(r=>r.kind==='corrective');
 return {...result,...row,byCoach:[row],events,pairs,noRep:pairs.filter(r=>!r.associate).length,
  weekly:series(events,result.span,dataset,confirmed&&dataset.coaching.lo!=null)};
}
const api={selectCoach,fields,reader,prepare,build,overview,when,date,person,fold,severity,period,analyze,range,rate,DAY};
if(typeof module==='object'&&module.exports)module.exports=api;else root.CoachingActivity=api;
})(typeof window==='undefined'?globalThis:window);
