/* Pure joins and estimates. Every KPI is a ratio of pooled counts. */
(function(root){
'use strict';
const K=root.CoachToolsKpis;
const trim=v=>String(v??'').trim(), fold=s=>trim(s).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const text=s=>fold(s).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function person(input){
 let s=fold(input).split('@')[0].replace(/\([^)]*\)/g,' ').replace(/[’'-]/g,'').replace(/[._\d]+/g,' ').trim();
 if(s.includes(',')){const [last,first]=s.split(',');s=first+' '+last}
 const p=text(s).split(' ').filter(Boolean);
 if(p.length>2&&/^(jr|sr|ii|iii|iv)$/.test(p.at(-1)))p.pop();
 const last=p.at(-1)||'',initial=p.length>1?p[0][0]:'';
 return {key:p.length>1?p[0]+' '+last:last,short:initial?initial+' '+last:''};
}
function directory(names){
 const full=new Map(),short=new Map();
 for(const name of new Set(names)){
  const k=person(name);
  for(const [map,key] of [[full,k.key],[short,k.short]])if(key){if(!map.has(key))map.set(key,new Set());map.get(key).add(name)}
 }
 return (raw,fallback='')=>{
  const a=person(raw),b=person(fallback);
  const hit=full.get(a.key)||full.get(b.key), candidates=hit||short.get(a.short)||short.get(b.short);
  const names=[...(candidates||[])];
  return {name:names.length===1?names[0]:'',how:!names.length?'Unmatched':names.length>1?'Review':hit?'Exact':'Initial + surname',names};
 };
}
const shift=(s,n)=>new Date(Date.parse(s+'T00:00:00Z')+86400000*n).toISOString().slice(0,10);
const sunday=s=>shift(s,-new Date(s+'T00:00:00Z').getUTCDay());
const div=(a,b)=>b>0&&Number.isFinite(a)?a/b:null;
const sum=(a,k)=>a.reduce((n,r)=>n+(Number.isFinite(r[k])?r[k]:0),0);
const date=x=>{const d=K.parseDate(x);return d?K.ymd(d):''};
function extract(obj){
 // MyOne dock exports can contain several sheets with the same number of rows.
 const w=obj?.workbook||obj;
 return Array.isArray(w?.sheets)&&w.data?w.sheets.flatMap(s=>K.extractRowArrays(w.data[s],s)):K.extractRowArrays(obj,'');
}
function fields(r){
 const index=new Map(Object.keys(r).map(k=>[K.normHdr(k),k]));
 return list=>list.split('|').map(k=>r[index.get(k)]).find(v=>v!=null&&trim(v)!=='');
}
function parse(retail,coaching){
 const stats=[],events=[],seen=new Set(),names=new Map();
 for(const {rows,sheetName} of extract(retail)){
  const m=K.buildFieldMap(rows.slice(0,30));
  for(const row of rows){
   const get=fields(row),d=date(get('date|week|weekstart|weekending|weekof')),rep=trim(get('name|associate|agentname|associatename|representative|rep|employee'));
   const raw=trim(get('sheet|jobcoach|team|coach|coachname|manager')||sheetName);
   if(!d||!raw||!rep||K.isTotalName(rep)||K.isTotalName(raw))continue;
   const num=(k,aliases)=>K.toNumRaw((/rate|percent|%|ratio|goal/i.test(m[k])?null:row[m[k]])??get(aliases));
   const a=num('consumerApps','consumerapps|cashappointments|consumerappts'),o=num('consumerOpps','consumeropps|cashopportunities'),w=num('wiperCount','wipercount|wipers'),j=num('wiperJobs','wiperjobs|jobs');
   const cash=Number.isFinite(a)&&a>=0&&o>0,wiper=Number.isFinite(w)&&w>=0&&j>0;
   if(!cash&&!wiper)continue;
   const id=person(raw).key;
   if(!names.has(id))names.set(id,raw);
   stats.push({week:sunday(d),rep,coach:names.get(id),a:cash?a:0,o:cash?o:0,w:wiper?w:0,j:wiper?j:0});
  }
 }
 const lookup=directory(names.values());
 for(const {rows} of extract(coaching))for(const r of rows){
  const get=fields(r),d=date(get('coachingdate|datecoached|documentedcoachingdate|documenteddate|date|createdon|created|createddate|startdate|interactionstarttime|modifiedon|modified|day|dt|starttime'));
  const raw=trim(get('jobcoach|coach|coachname|jobcoachname|manager|supervisor|teamlead|leader|team|sheet|coachedby'));
  const rep=trim(get('associatename|associate|representative|representativename|rep|repname|agent|agentname|employee|employeename|name|title|ssr|csr'));
  const desc=trim(get('description|coachingdescription|documentedcoachingdescription|desc|notes|note|coachingnotes|details|comments|comment|summary|documentedcoachingcondition'));
  if(!d||!raw||K.isTotalName(raw))continue;
  const key=get('coachingid|sessionid|recordid|id');
  if(key&&seen.has(String(key)))continue;if(key)seen.add(String(key));
  const match=lookup(raw);
  events.push({date:d,week:sunday(d),coach:match.name||raw,raw,rep,desc,search:text(desc),type:trim(get('coachingtype|coachingtypemulti|category|type|sessiontype|coachingtypes|coachingcategory|meetingtype')),how:match.how});
 }
 const coaches=[...new Set([...names.values(),...events.map(e=>e.coach)])].sort();
 return {stats,events,coaches};
}
function conditions(include,exclude,mode){
 const terms=s=>[...new Set(s.split(/[,;\n]+/).map(text).filter(Boolean))];
 const a=terms(include),b=terms(exclude);
 return e=>{const t=' '+e.search+' ',hit=x=>t.includes(' '+x+' ');
  return !b.some(hit)&&(!a.length||(mode==='all'?a.every(hit):a.some(hit)))};
}
function statsFor(rows){
 const a=sum(rows,'a'),o=sum(rows,'o'),w=sum(rows,'w'),j=sum(rows,'j');
 return {a,o,w,j,Cash:div(a,o),Wipers:div(w,j)};
}
function bounds(p){
 if(!p?.start||!p.end||p.start>p.end)return null;
 const from=sunday(p.start)===p.start?p.start:shift(sunday(p.start),7);
 const to=shift(sunday(shift(p.end,1)),-1);
 return from<=to?{from,to}:null;
}
function link(usage,source,overrides={}){
 const lookup=directory(source.coaches),keys=new Map();
 for(const p of usage.periods)for(const u of p.users){
  const id=fold(u.email||u.name);
  if(!id)continue;
  const custom=overrides[id],match=lookup(u.name,u.email);
  keys.set(id,{id,label:u.name||u.email,...match,...(custom&&source.coaches.includes(custom)?{name:custom,how:'Manual'}:custom==='-'?{name:'',how:'Ignored'}:{})});
 }
 // Do not count a single coach's team twice when different accounts resolve to it.
 for(const p of usage.periods){
  const used=new Map();
  for(const u of p.users){
   const r=keys.get(fold(u.email||u.name));
   if(!r?.name)continue;
   if(used.has(r.name)){
    const old=used.get(r.name);
    if(r.how!=='Manual'){r.name='';r.how='Review'}
    if(old.how!=='Manual'){old.name='';old.how='Review'}
   }else used.set(r.name,r);
  }
 }
 return keys;
}
function group(rows,key){
 const m=new Map();
 for(const r of rows){const k=r[key];if(!m.has(k))m.set(k,[]);m.get(k).push(r)}
 return m;
}
function measure(users,stats,events,matcher,coverage,factor=1){
 const total=k=>users.some(u=>Number.isFinite(u[k]))?sum(users,k)*factor:null;
 const complete=users.filter(u=>[u.logins,u.pages,u.calls].every(Number.isFinite));
 const filtered=events.filter(matcher),count=coverage||events.length?filtered.length:null;
 return {...statsFor(stats),'Calls listened':total('calls'),Logins:total('logins'),'Page visits':total('pages'),'Activity / login':div(sum(complete,'calls')+sum(complete,'pages'),sum(complete,'logins')),
 'Matching sessions':count,'Session share':div(count,events.length),'All sessions':coverage||events.length?events.length:null,people:users.length,teamSize:new Set(stats.map(s=>s.rep)).size};
}
function corr(rows,x,y){
 const v=rows.filter(r=>Number.isFinite(r[x])&&Number.isFinite(r[y])),n=v.length;
 if(n<3)return {n,r:null};
 const mx=sum(v,x)/n,my=sum(v,y)/n;
 let xx=0,yy=0,xy=0;
 for(const row of v){const a=row[x]-mx,b=row[y]-my;xx+=a*a;yy+=b*b;xy+=a*b}
 return {n,r:xx>0&&yy>0?Math.max(-1,Math.min(1,xy/Math.sqrt(xx*yy))):null,slope:xx>0?xy/xx:null};
}
root.SignalEngine={parse,person,directory,link,conditions,statsFor,measure,corr,group,bounds,div,fold,shift,sunday,trim};
})(globalThis);
