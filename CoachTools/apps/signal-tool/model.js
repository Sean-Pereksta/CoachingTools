/* The board and the study view use one matching and weighting model. Search,
   sorting and row selection operate on coach summaries, never on the source rows. */
(function(root){
'use strict';
const E=root.SignalEngine;
const read=(k,d)=>{try{return JSON.parse(localStorage.getItem('signal.research.'+k))??d}catch{return d}};
const write=(k,value)=>{try{localStorage.setItem('signal.research.'+k,JSON.stringify(value));return true}catch{return false}};
const base={include:'qualtrics',exclude:'',rule:'any',field:'',confirm:false,window:'all',from:'',to:'',retail:'auto'};
const initial=()=>({...base,...read('words',{})});
const model={source:E.parse(),config:initial(),aliases:read('aliases',{}),demo:false,links:new Map(),kpi:'Cash',revision:0,board:null};
const customKey=id=>model.source.lane==='referral'?'referral:'+id:id;
const validAliases=o=>Object.fromEntries(Object.entries(o||{}).filter(([k,v])=>k&&typeof v==='string'&&v));
model.aliases=validAliases(model.aliases);
function configure(cfg,persist=true){
 const o=model.config;
 for(const key of Object.keys(base))if(typeof cfg[key]===typeof base[key])o[key]=cfg[key];
 if(!model.demo&&persist)write('words',o);
}
function setOwner(id,v){
 if(v)model.aliases[customKey(id)]=v;else delete model.aliases[customKey(id)];
 return model.demo||write('aliases',model.aliases);
}
function backup(){return {ownerLinks:{...model.aliases},search:{...model.config}}}
function restore(data){
 if(data.ownerLinks)model.aliases=validAliases(data.ownerLinks);
 if(!model.demo)write('aliases',model.aliases);
 if(data.search)configure(data.search);
}
function ownerOverrides(){
 if(model.source.lane!=='referral')return model.aliases;
 return Object.fromEntries(Object.entries(model.aliases).filter(([k])=>k.startsWith('referral:')).map(([k,v])=>[k.slice(9),v]));
}
const inRange=(x,from,to)=>(!from||x>=from)&&(!to||x<=to);
function dates(p){return p?.start&&p.end?{from:p.start,to:p.end}:null}
function windowDates(c,p){
 if(c.window==='after')return dates(p)||{from:'9999-12-31',to:'0001-01-01'};
 if(c.window==='range')return {from:c.from,to:c.to};
 return {from:'',to:''};
}
function matcher(c){
 const matches=E.conditions(c.include,c.exclude,c.rule);
 return e=>(!c.field||c.field===e.type)&&matches(e);
}
function trackedSource(source,links){
 const aliases=new Map(),raw=new Set(source.owners||[]);
 for(const item of links.values())if(item.name&&item.how==='Manual'){
  const k=E.person(item.label).full;
  if(k)aliases.set(k,aliases.has(k)&&aliases.get(k)!==item.name?'':item.name)
 }
 if(!aliases.size)return source;
 const chosen=new Map(),events=source.events.map(e=>{
  if(raw.has(e.coach))return e;
  if(!chosen.has(e.raw))chosen.set(e.raw,aliases.get(E.person(e.raw).full));
  const coach=chosen.get(e.raw);
  return coach?{...e,coach,how:'Manual'}:e;
 });
 return {...source,events,coaches:[...new Set([...raw,...events.map(e=>e.coach)])].sort()};
}
// Each export may contain many periods. Slice one sorted history per owner
// instead of rescanning every coaching for every period on each keystroke.
function chronological(rows){
 for(const list of rows.values()){
  for(let i=1;i<list.length;i++)if(list[i].date<list[i-1].date){
   list.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);break;
  }
 }
 return rows;
}
function within(list,from,to){
 if(!list?.length)return [];
 if(!from&&!to)return list;
 const index=(t,inclusive)=>{
  let lo=0,hi=list.length;
  while(lo<hi){
   const mid=(lo+hi)>>>1,d=list[mid].date;
   if(d<t||inclusive&&d===t)lo=mid+1;else hi=mid;
  }
  return lo;
 };
 return list.slice(from?index(from,false):0,to?index(to,true):list.length);
}
// A changed search only needs new event totals and outcome pairs. The owner
// directory and weekly roster stay valid until the source or links change.
let indexCache;
function refresh(source,usage,kpi,demo){
 if(model.demo!==demo){
  model.demo=demo;model.config=demo?{...base}:initial();
  model.aliases=demo?{}:validAliases(read('aliases',{}));
 }
 model.source=source;model.kpi=kpi;
 const signature=JSON.stringify([model.config,kpi,model.aliases,usage.periods.map(p=>[p.id,p.start,p.end,p.users.length]),usage.afterId,usage.beforeId]);
 if(model.signature===signature&&model.origin===source&&model.boards?.every((p,i)=>p===usage.periods[i]))return model;
 model.signature=signature;model.origin=source;model.boards=usage.periods.slice();model.revision++;
 const c=model.config;
 const owners=source.owners||source.coaches;
 let index=source.index;
 if(!index)source.index=index=SignalOutcomes.index(source.stats);
 const real=usage.periods.length>0;
 const virtual={id:'myone',file:'MyOne',users:source.coaches.map(name=>({name,email:'owner:'+name})),details:[]};
 const periods=real?usage.periods:[virtual];
 const ownerKey=JSON.stringify([demo,model.aliases]);
 if(!indexCache||indexCache.source!==source||indexCache.key!==ownerKey||
    indexCache.accounts.length!==usage.periods.length||indexCache.accounts.some((a,i)=>a!==usage.periods[i].users)){
  const links=real?E.link(usage,source,ownerOverrides()):new Map(virtual.users.map(u=>[u.email,{id:u.email,name:u.name,label:u.name,how:'MyOne'}]));
  let docs;
  if(real)for(const link of links.values())if(!link.name&&link.how==='Unmatched'){
   docs??=E.directory(new Set(source.events.map(e=>e.coach)));
   const eventOwner=docs(link.label,link.id);
   if(eventOwner.name)link.eventsOnly=eventOwner.name;
  }
  const resolved=trackedSource(source,links);
  const byCoach=chronological(E.group(resolved.events,'coach')),checks=chronological(E.group(source.checklist||[],'coach'));
  const fields=new Set(),stats=new Map();
  for(const e of resolved.events)if(e.type)fields.add(e.type);
  for(const name of owners){
   const g=index.groups.get(name);
   stats.set(name,{name,count:g?.reps.size||0,from:g?.from||'',to:g?.to||'',...E.statsFor(g?[...g.weeks.values()]:[])});
  }
  indexCache={ranges:new Map(),source,key:ownerKey,accounts:usage.periods.map(p=>p.users),links,resolved,byCoach,checks,fields,stats};
 }
 const {links,resolved,byCoach,checks,fields,stats}=indexCache;
 Object.assign(model,{links,resolved});
 const after=periods.find(p=>p.id===usage.afterId)||periods.at(-1);
 const time=windowDates(c,after),test=matcher(c),cache=new Map(),maps=Object.create(null);
 const measured=new Set();
 const queryKey=JSON.stringify([c.include,c.exclude,c.rule,c.field]);
 if(indexCache.queryKey!==queryKey){
  indexCache.queryKey=queryKey;indexCache.matches=new Map();
 }
 function matched(coach){
  const matches=indexCache.matches;
  if(!matches.has(coach))matches.set(coach,(byCoach.get(coach)||[]).filter(test));
  return matches.get(coach);
 }
 function aggregate(coach,from,to){
  const id=JSON.stringify([coach,from,to]);
  if(cache.has(id))return cache.get(id);
  const events=within(byCoach.get(coach),from,to);
  const hits=within(matched(coach),from,to),known=events.length||c.confirm;
  const items=within(checks.get(coach),from,to);
  const v={events,matched:hits,hits:known?hits.length:null,sessions:known?events.length:null,items};
  cache.set(id,v);return v;
 }
 const active=new Map();
 for(const [id,link] of links){
  const name=link.name||link.eventsOnly;
  if(!name||active.has(name))continue;
  const box=aggregate(name,time.from,time.to);
  const result=index.analyze(name,box.matched,kpi,null,matched(name));
  active.set(name,{...box,result});
 }
 // History and correlations always use the dated counts. The visible
 // board can separately show each owner's full uploaded history.
 for(const p of periods){
  const map=maps[p.id]=Object.create(null),bounds=E.bounds(p);
  const all=!real;
  const key=all?'all':bounds?bounds.from+' '+bounds.to:'none';
  let summaries=indexCache.ranges.get(key);
  if(!summaries){
   if(indexCache.ranges.size>=Math.max(60,periods.length+2))indexCache.ranges.clear();
   indexCache.ranges.set(key,summaries=new Map());
  }
  for(const u of p.users){
   const link=links.get(real?E.fold(u.email||u.name):u.email);
   const coach=link?.name||link?.eventsOnly;
   if(!coach)continue;
   const g=index.groups.get(link.name);
   if(!summaries.has(link.name)){
    const weeks=g?[...g.weeks.values()].filter(s=>all||bounds&&inRange(s.week,bounds.from,bounds.to)):[];
    summaries.set(link.name,{kpis:E.statsFor(weeks),count:weeks.length});
   }
   const {kpis:v,count}=summaries.get(link.name);
   const box=dates(p)?aggregate(coach,p.start,p.end):!real?active.get(coach):{};
   const ref=active.get(coach);
   const row={coach,id:coach,num:kpi==='Cash'?v.a:v.w,den:kpi==='Cash'?v.o:v.j,
    ...v,hits:box.hits??null,sessions:box.sessions??null,checks:box.items?.length||0,
    session:ref,measured:count,aligned:!!bounds&&!all,
    reason:!link.name||!g?'No weekly stats':!all&&!bounds?'Set dates':!count?'No overlap':'No volume'};
   if(row.den>0){row.reason='';if(p===after)measured.add(coach)}
   map[u.email||E.fold(u.name)]=row;
  }
 }
 const hasHistory=[...stats.values()].some(x=>(kpi==='Cash'?x.o:x.j)>0);
 const fallback=real&&c.retail==='auto'&&!measured.size&&hasHistory&&
  Object.values(maps[after.id]||{}).some(row=>{
   const owner=stats.get(row.coach);return owner&&(kpi==='Cash'?owner.o:owner.j)>0;
  });
 const referenceAll=!real||c.retail==='all'||fallback;
 Object.assign(model,{maps,referenceAll,fallback,virtual:real?null:virtual,active,fields:[...fields].sort(),stats,measured,time,after,test});
 return model;
}
root.SignalModel=Object.assign(model,{refresh,configure,setOwner,restore,backup,ownerOverrides,matcher,windowDates});
})(globalThis);
