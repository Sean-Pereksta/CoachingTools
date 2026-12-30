/* Consume the same scoped stream as KPI Match. Keep only the projected columns.
   A new request, scope change or import cancels every reader from the previous run. */
(function(root){
'use strict';
const E=root.SignalEngine;
const labels={weeklyRetail:'Weekly Retail',weeklyReferral:'Weekly Referral',documentedCoaching:'Documented Coaching',checklist:'Checklist'};
const keys=Object.keys(labels);
const sliceMs=12;
const pause=()=>root.scheduler?.yield?root.scheduler.yield():new Promise(resolve=>setTimeout(resolve,0));
function fresh(key){
 const data=E.parse();
 return {...data,key,items:[],rows:0,status:'Waiting',chunks:0};
}
function reader(key,field){
 const result=fresh(key),options={ownerField:field,lane:key==='weeklyReferral'?'referral':'retail',names:new Map(),seen:new Set()};
 const fields=new Set(),owners=new Set();
 function push(pack){
  result.rows+=pack.rows.length-(pack.start||0);
  const input={signalPacks:[pack]};
  if(key==='checklist'){
   for(const e of E.checklist(input))result.items.push(e);
  }else if(key==='documentedCoaching'){
   for(const e of E.parse(null,input,options).events)result.events.push(e);
  }else{
   const batch=E.parse(input,null,options);
   for(const s of batch.stats)result.stats.push(s);
   for(const n of batch.owners)owners.add(n);
   for(const f of batch.info.fields)fields.add(f);
   for(const [k,ns] of batch.emails){
    if(!result.emails.has(k))result.emails.set(k,new Set());
    for(const n of ns)result.emails.get(k).add(n);
   }
   const x=result.info,y=batch.info;
   for(const k of ['retailRows','missingDate','missingOwner','missingRep','noVolume'])x[k]+=y[k];
   if(!x.from||y.from&&y.from<x.from)x.from=y.from;
   if(y.to>x.to)x.to=y.to;
  }
 }
 function finish(){
  result.owners=[...owners].sort();
  result.info.fields=[...fields];
  result.valid=result.stats.length+result.events.length+result.items.length;
  result.status=result.valid?'Ready':result.rows?'Review headers':'No rows';
  return result;
 }
 return {push,result,finish};
}
async function collect(key,{adapter,signal,payload,field,progress=()=>{}}){
 const r=reader(key,field);let last=performance.now();
 const chunk=async pack=>{
  const {rows,keys,sheetName}=pack;
  for(let i=pack.start||0;i<rows.length;i+=900){
   signal?.throwIfAborted();
   r.push({rows:rows.slice(i,i+900),keys,sheetName});
   if(performance.now()-last>sliceMs){progress(key,'Reading',r.result.rows);await pause();last=performance.now()}
  }
  r.result.chunks++;
 };
 progress(key,'Reading',0);
 if(payload||!adapter?.streamRows){
  const obj=payload||await adapter.get(key,{signal,progressUi:false,appId:'signal-tool'});
  for(const p of E.packs(obj))await chunk(p);
 }else{
  const headers=new Map();
  for await(const batch of adapter.streamRows(key,{signal,appId:'signal-tool',includeHeaders:true})){
   signal?.throwIfAborted();
   const {sheetName,rows}=batch;
   if(!Array.isArray(rows)||!rows.length)continue;
   let keys=batch.header?.length?batch.header:headers.get(sheetName);
   let start=0;
   if(Array.isArray(rows[0])){
    // Active scopes omit preambles. Locate a real header rather than skipping a guessed offset.
    if(!headers.has(sheetName)){
     if(keys?.length){
      const index=rows.slice(0,65).findIndex(row=>row?.length===keys.length&&keys.every((v,i)=>v===row[i]));
      if(index>=0)start=index+1;
     }else{
      const p=E.packs(rows)[0];keys=p?.keys;start=p?.start||0;
     }
     if(keys)headers.set(sheetName,keys);
    }
   }else keys=undefined;
   await chunk({rows,keys,sheetName,start});
  }
 }
 signal?.throwIfAborted();
 const result=r.finish();progress(key,result.status,result.valid);return result;
}
function assign(list,lookup,stats){
 const byWeek=new Map(),byRep=new Map(),identities=new Map();
 if(!list.length)return [];
 const name=x=>{if(!identities.has(x))identities.set(x,E.person(x).full+'|'+(x.match(/\d+/g)||[]).join('-'));return identities.get(x)};
 const need=new Set(list.filter(x=>!x.raw).map(x=>name(x.rep)));
 if(need.size)for(const row of stats){
  const id=name(row.rep);if(!need.has(id))continue;
  const key=id+'\0'+row.week;
  for(const [map,k] of [[byWeek,key],[byRep,id]]){
   if(!map.has(k))map.set(k,row.coach);
   else if(map.get(k)!==row.coach)map.set(k,'');
  }
 }
 return list.map(e=>{
  const rep=name(e.rep),key=rep+'\0'+e.week;
  const coach=e.raw?lookup(e.raw).name:byWeek.has(key)?byWeek.get(key):byRep.get(rep);
  return {...e,coach:coach||''};
 });
}
function prepareJoin(buckets,lane){
 const base=buckets[lane==='referral'?'weeklyReferral':'weeklyRetail']||fresh();
 const lookup=E.directory(base.owners,base.emails);
 const rows=buckets.documentedCoaching?.events||[],events=[],names=new Set(base.owners);
 function add(start,end){
  for(let i=start;i<end;i++){
   const e=rows[i],match=lookup(e.raw,e.email),coach=match.name||e.raw;
   names.add(coach);events.push({...e,coach,how:match.how});
  }
 }
 function finish(){
  const checklist=assign(buckets.checklist?.items||[],lookup,base.stats);
  return {...base,lane,coaches:[...names].sort(),events,checklist};
 }
 return {add,finish,size:rows.length};
}
function combine(buckets,lane){
 const join=prepareJoin(buckets,lane);join.add(0,join.size);return join.finish();
}
async function combineLarge(buckets,lane,signal){
 const join=prepareJoin(buckets,lane);
 let time=performance.now();
 for(let i=0;i<join.size;i+=2500){
  join.add(i,Math.min(join.size,i+2500));
  if(performance.now()-time>=sliceMs){await pause();signal.throwIfAborted();time=performance.now()}
 }
 return join.finish();
}
root.SignalSources={collect,combine,combineLarge,keys,labels,fresh,pause};
})(globalThis);
