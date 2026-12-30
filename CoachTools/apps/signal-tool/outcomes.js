/* Per-owner outcomes for both the coach table and detailed research.
   Counts and ratios are kept separate. The coaching week never contributes volume. */
(function(root){
'use strict';
const E=root.SignalEngine, fields=['records','unmatched','anchors','pending','incomplete','measured','improved','volume','pre','post','paired','pairVolume','peerTotal','pairedChange'];
function blank(){
 const x=Object.fromEntries(fields.map(k=>[k,0]));
 x.examples=[];return x;
}
function finish(x){
 const before=E.div(x.pre,x.volume),after=E.div(x.post,x.volume);
 return Object.assign(x,{before,after,change:x.volume?(x.post-x.pre)/x.volume:null,success:E.div(x.improved,x.measured),
  peer:E.div(x.peerTotal,x.pairVolume),matched:E.div(x.pairedChange,x.pairVolume),
  difference:E.div(x.pairedChange-x.peerTotal,x.pairVolume)});
}
function pool(items){
 const out=blank();
 for(const x of items)if(x){
  for(const k of fields)out[k]+=x[k];
  if(out.examples.length<300)out.examples.push(...x.examples.slice(0,300-out.examples.length));
 }
 return finish(out);
}
// Keep numeric suffixes. Labels such as "Associate 1" and "Associate 2" are different people.
const repKey=v=>{
 const name=E.fold(v).replace(/^\s*([^,]+),\s*(.+)$/, '$2 $1').replace(/[.'’\-]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 return name;
};
const integerDay=s=>Date.parse(s+'T00:00:00Z')/86400000;
function index(stats){
 const groups=new Map(),repIds=new Map(),dateKeys=new Map();
 const identity=v=>{
  if(!repIds.has(v))repIds.set(v,repKey(v));
  return repIds.get(v);
 };
 const day=s=>{
  if(!dateKeys.has(s))dateKeys.set(s,integerDay(s));
  return dateKeys.get(s);
 };
 const info=name=>{
  if(!groups.has(name))groups.set(name,{name,reps:new Map(),weeks:new Map(),from:'',to:''});
  return groups.get(name);
 };
 function add(rows){for(const s of rows){
  const group=info(s.coach),key=identity(s.rep);
  if(!key)continue;
  if(!group.from||s.week<group.from)group.from=s.week;
  if(s.week>group.to)group.to=s.week;
  if(!group.reps.has(key))group.reps.set(key,{rep:s.rep,key,weeks:new Map()});
  const rep=group.reps.get(key),t=day(s.week);
  let point=rep.weeks.get(t),total=group.weeks.get(s.week);
  if(!point){point={a:0,o:0,w:0,j:0};rep.weeks.set(t,point)}
  if(!total){total={a:0,o:0,w:0,j:0,week:s.week};group.weeks.set(s.week,total)}
  for(const k of ['a','o','w','j'])if(Number.isFinite(s[k])){point[k]+=s[k];total[k]+=s[k]}
 }}
 add(stats);
 // Index every authorized owner separately so a transfer cannot supply a missing week.
 function analyze(coach,events,kpi,test,history=events){
  const group=groups.get(coach),anchors=new Map(),byRep=new Map(),x=blank();
  const num=kpi==='Wipers'?'w':'a',den=kpi==='Wipers'?'j':'o';
  const seen=new Map();
  function rep(v){
   if(!group)return;
   if(!seen.has(v)){
    const key=identity(v);
    let person=group.reps.get(key);
    if(!person&&key&&!/\d/.test(key)){
     if(!group.simple){
      group.simple=new Map();
      for(const item of group.reps.values()){
       const k=E.person(item.rep).key;
       group.simple.set(k,group.simple.has(k)?null:item)
      }
     }
     person=group.simple.get(E.person(v).key)
    }
    seen.set(v,person);
   }
   return seen.get(v);
  }
  const matched=test?events.filter(test):events;x.records=matched.length;
  if(!matched.length)return finish(x);
  if(!group){x.unmatched=x.records;return finish(x)}
  for(const e of matched){
   const r=rep(e.rep),week=e.week||(e.date&&E.sunday(e.date)),t=day(week);
   if(!r||!Number.isFinite(t)){x.unmatched++;continue}
   if(!anchors.has(week))anchors.set(week,new Map());
   const m=anchors.get(week);m.set(r,(m.get(r)||0)+1);
  }
  if(!anchors.size)return finish(x);
  for(const e of history)if(!test||test(e)){
   const r=rep(e.rep);if(!r)continue;
   if(!byRep.has(r))byRep.set(r,new Set());
   byRep.get(r).add(day(e.week||(e.date&&E.sunday(e.date))));
  }
  function pair(r,t){
   let a=0,b=0,o=0,p=0,an=0,bn=0;
   for(let j=7;j<=21;j+=7){
    const pre=r.weeks.get(t-j),post=r.weeks.get(t+j);
    if(pre?.[den]>0){a+=pre[num];o+=pre[den];an++}
    if(post?.[den]>0){b+=post[num];p+=post[den];bn++}
   }
   if(!o||!p)return null;
   return {before:a/o,after:b/p,change:b/p-a/o,weight:Math.min(o,p),o,p,an,bn}
  }
  for(const week of [...anchors.keys()].sort().reverse()){
   const t=day(week),m=anchors.get(week);
   let peer=0,weight=0,peerCount=0;
   for(const r of group.reps.values()){
    const weeks=byRep.get(r);
    if(weeks){
     let coached=false;
     for(let j=-21;j<=21;j+=7)if(weeks.has(t+j)){coached=true;break}
     if(coached)continue;
    }
    const v=pair(r,t);if(!v)continue;
    peer+=v.weight*v.change;weight+=v.weight;peerCount++;
   }
   const peerRate=E.div(peer,weight);
   for(const [r,count] of m){
    x.anchors++;
    const v=pair(r,t);
    if(!v){x.pending++;continue}
    x.measured++;
    if(v.an<3||v.bn<3)x.incomplete++;
    if(v.change>0)x.improved++;
    x.volume+=v.weight;x.pre+=v.before*v.weight;x.post+=v.after*v.weight;
    if(weight){x.paired++;x.pairVolume+=v.weight;x.pairedChange+=v.weight*v.change;x.peerTotal+=v.weight*peerRate}
    if(x.examples.length<300)x.examples.push({coach,rep:r.rep,week,count,...v,peer:peerRate,peerCount});
   }
  }
  return finish(x);
 }
 return {groups,analyze,add};
}
root.SignalOutcomes={index,pool};
})(globalThis);
