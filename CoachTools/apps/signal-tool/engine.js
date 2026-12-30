/* Pure joins and estimates. Every KPI is a ratio of pooled counts. */
(function(root){
'use strict';
const K=root.CoachToolsKpis;
const trim=v=>String(v??'').trim(), fold=s=>trim(s).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const text=s=>fold(s).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function person(input){
 const raw=fold(input);
 let s=raw.split('@')[0].replace(/\([^)]*\)|\[[^\]]*\]/g,' ').replace(/[’']/g,'').replace(raw.includes('@')?/[._\d]+/g:/[._]+/g,' ').trim();
 s=s.replace(/\s*,?\s+(jr|sr|ii|iii|iv)$/,'');
 let surname='';
 if(s.includes(',')){
  const [last,first]=s.split(',');surname=text(last.replace(/-/g,''));s=first+' '+last
 }
 const parts=text(s.replace(/-/g,'')).split(' ').filter(Boolean);
 if(parts.length>2&&/^(jr|sr|ii|iii|iv)$/.test(parts.at(-1)))parts.pop();
 const full=parts.join(' ');
 if(parts.length<2)return {key:full,full,short:''};
 let start=parts.length-1;
 while(start>1&&/^(van|de|del|der|da|la|den|von|di|du|dos|san)$/.test(parts[start-1]))start--;
 const family=surname||parts.slice(start).join(' ');
 return {key:parts[0]+' '+family,short:parts[0][0]+' '+family,full};
}
function similarity(a,b){
 if(a===b)return 100;
 if(/\d/.test(a+b)&&a.replace(/\D/g,'')!==b.replace(/\D/g,''))return 0;
 const len=Math.max(a.length,b.length);
 // Only candidates close enough to affect the threshold or three-point tie need a score.
 if(!a||!b||len>128||Math.abs(a.length-b.length)>.14*len)return 0;
 const row=Array.from({length:b.length+1},(_,j)=>j);
 for(let i=1;i<=a.length;i++){
  let diag=row[0];row[0]=i;
  for(let j=1;j<=b.length;j++){
   const before=row[j];
   row[j]=Math.min(row[j-1]+1,before+1,diag+Number(a[i-1]!==b[j-1]));
   diag=before;
  }
 }
 return 100*(1-row[b.length]/len);
}
function directory(names,emails){
 const full=new Map(),exact=new Map(),short=new Map(),index=[],cache=new Map();
 for(const name of new Set(names)){
  const k=person(name);index.push({name,...k});
  for(const [map,key] of [[exact,k.full],[full,k.key],[short,k.short]])if(key){if(!map.has(key))map.set(key,new Set());map.get(key).add(name)}
 }
 function find(raw,fallback){
  const ids=[raw,fallback].filter(Boolean);
  const forms=ids.map(person).filter(p=>p.key);
  const result=(hits,method)=>{
   const names=[...hits];return {name:names.length===1?names[0]:'',how:names.length===1?method:'Review',names}
  };
  if(emails){
   const hits=new Set(ids.flatMap(x=>[...(emails.get(fold(x))||[])]));
   if(hits.size)return result(hits,'Email');
  }
  for(const [map,key,method] of [[exact,'full','Exact'],[full,'key','Exact'],[short,'short','Initial + surname']]){
   const hits=new Set(forms.flatMap(k=>[...(map.get(k[key])||[])]));
   if(hits.size)return result(hits,method)
  }
  const scores=[];
  for(const k of index){
   if(!k.short)continue;
   let score=0;
   for(const q of forms)if(q.short)score=Math.max(score,similarity(q.key,k.key),similarity(q.full,k.full));
   if(score>=87)scores.push([k.name,score])
  }
  scores.sort((a,b)=>b[1]-a[1]);
  if(scores[0]?.[1]>=90){
   const [name,score]=scores[0],tie=scores.length>1&&score-scores[1][1]<=3;
   return {name:tie?'':name,score,how:tie?'Review':Math.round(score)+'% similarity',names:scores.map(s=>s[0])}
  }
  return {name:'',how:'Unmatched',names:scores.map(s=>s[0])}
 }
 return (raw,fallback='')=>{
  const key=raw+'\0'+fallback;
  if(!cache.has(key))cache.set(key,find(raw,fallback));
  return cache.get(key)
 };
}
const shift=(s,n)=>new Date(Date.parse(s+'T00:00:00Z')+86400000*n).toISOString().slice(0,10);
const sunday=s=>shift(s,-new Date(s+'T00:00:00Z').getUTCDay());
const div=(a,b)=>b>0&&Number.isFinite(a)?a/b:null;
const sum=(a,k)=>a.reduce((n,r)=>n+(Number.isFinite(r[k])?r[k]:0),0);
function date(x){
 if(x==null||x===''||typeof x==='boolean')return '';
 if(x instanceof Date)return Number.isFinite(+x)&&x.getFullYear()>=1950&&x.getFullYear()<2200?K.ymd(x):'';
 let s=trim(x).replace(/^(?:week (?:ending|of|beginning|starting)|w\/e|w\/c)\s*[:-]?\s*/i,'');
 if(/^(?:19|20|21)\d{6}$/.test(s))s=s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6);
 const iso=s.match(/^(\d{4})[/-](\d\d?)[/-](\d\d?)(?:[T,\s]|$)/),usa=s.match(/^(\d\d?)[/-](\d\d?)[/-](\d{4}|\d{2})(?:[,\s]|$)/);
 if(iso||usa){
  let [y,m,d]=iso?iso.slice(1).map(Number):[+usa[3],+usa[1],+usa[2]];
  if(y<100)y+=y>=80?1900:2000;
  const t=new Date(Date.UTC(y,m-1,d));
  return y>=1950&&y<2200&&t.getUTCMonth()===m-1&&t.getUTCDate()===d?t.toISOString().slice(0,10):'';
 }
 if(/^\d+(?:\.\d+)?$/.test(s)){if(+s<15000||+s>=90000&&+s<1e11)return ''}
 else if(!/[a-z]{3}/i.test(s)||!/\d{4}/.test(s))return '';
 const d=K.parseDate(s);
 return d&&d.getFullYear()>=1950&&d.getFullYear()<2200?K.ymd(d):'';
}
const genericSheet=/^(?:sheet|data|weekly(?: retail| stats)?|retail|retail stats|report|results|all people|all|unknown|n\/a|export|table|team)\s*\d*$/i;
const columns={
 when:'date|week|weekstart|weekstarting|weekending|weekof|weekstartdate|weekenddate|weekbeginning|weekend|periodend|reportdate|reportingdate|businessdate|day|periodstart|dt',
 rep:'representative|representativename|associatename|agentname|associate|rep|repname|employee|employeename|csrssrname|csrname|ssrname|name|agent|ssr|csr|title',
 owner:'jobcoach|jobcoachname|coachassigned|assignedcoach|coach|coachname|sheet|team|manager|supervisor|teamlead|leader|coachedby',
 email:'jobcoachemail|coachemail|coachusername|manageremail',
 a:'consumerappointments|consumerappointment|consumerapps|consumerappts|cashappointments|cashappts|cashapps|consumerappointmentcount',
 o:'consumeropportunities|consumeropportunity|consumeropps|cashopportunities|cashopps|consumeropportunitycount',
 accept:'wipersaccepted|wiperaccepted|wipersaccept|wiperaccept',asked:'wipersasked|wiperasked',
 incident:'incident|incidenttype|incidentcategory|type|checklistitem',incidentDay:'incidentdate|date|dt|day|createdon|createddate|datecreated|created',
 served:'dateserved|serveddate|servicecompleted|completeddate|datecompleted|completedon|resolveddate',
 w:'wipercount|wipers|wiperscount|wiperssold|wiperunits',j:'wiperjobs|jobs|wiperjobcount',
 event:'coachingdate|datecoached|documentedcoachingdate|documenteddate|date|createdon|created|createddate|startdate|interactionstarttime|modifiedon|modified|day|dt|starttime|reportdate',
 desc:'description|coachingdescription|documentedcoachingdescription|desc|notes|note|coachingnotes|details|comments|comment|summary|documentedcoachingcondition',
 id:'coachingid|sessionid|recordid|id',type:'coachingtype|coachingtypemulti|category|type|sessiontype|coachingtypes|coachingcategory|meetingtype'
};
function packs(obj){
 const w=obj?.workbook||obj;
 if(!w)return [];
 if(Array.isArray(w.signalPacks))return w.signalPacks;
 const sheet=(pack,sheetName)=>{
  const a=pack?.aoa||pack?.rows||pack?.data||pack;
  if(Array.isArray(a)&&a.length){
   if(!Array.isArray(a.find(row=>row&&typeof row==='object')))return [{rows:a,sheetName}];
   const i=a.slice(0,50).findIndex(row=>{
    if(!Array.isArray(row))return false;
    const fields=new Set(row.map(K.normHdr));
    const has=k=>columns[k].split('|').some(v=>fields.has(v));
    return (has('when')||has('event')||has('incidentDay'))&&(has('owner')||has('rep')||has('desc'))
   });
   const start=i>=0?i:a.findIndex(Array.isArray);
   return [{rows:a,keys:a[start]||[],start:start+1,sheetName}];
  }
  return K.extractRowArrays(pack,sheetName);
 };
 if(Array.isArray(w.sheets)&&w.data)return w.sheets.flatMap(s=>sheet(w.data[s],s));
 if(w.sheets&&typeof w.sheets==='object'&&!Array.isArray(w.sheets))return Object.entries(w.sheets).flatMap(([s,p])=>sheet(p,s));
 return sheet(w,'');
}
function fieldReaders(pack,preferred){
 const {rows,keys}=pack;
 const names=keys||[...new Set(rows.slice(0,40).flatMap(r=>Object.keys(r||{})))];
 const index=new Map(names.map((k,i)=>[K.normHdr(k),keys?i:k]));
 const reader={};
 const extra={a:/consumer.*appointment/,o:/consumer.*opportunit/,w:/wiper.*count/,j:/wiper.*jobs/};
 for(const [k,str] of Object.entries(columns)){
  const inputs=str.split('|');
  if(k==='owner'&&preferred)inputs.unshift(K.normHdr(preferred));
  if(extra[k])for(const v of index.keys())if(extra[k].test(v)&&!/rate|percent|%|ratio|goal|target|variance|change|prior|rank|average/.test(v))inputs.push(v);
  const props=[...new Set(inputs.map(x=>index.get(x)).filter(x=>x!=null))];
  reader[k]=r=>{for(const key of props){
   const value=r[key];if(value==null||value==='')continue;
   if(k==='owner'&&genericSheet.test(trim(value)))continue;
   if(typeof value!=='string'||value.trim())return value;
  }};
 }
 reader.ownerFields=names.filter(n=>columns.owner.split('|').includes(K.normHdr(n)));
 return reader;
}
function parse(retail,coaching,options={}){
 const stats=[],events=[],seen=options.seen||new Set(),names=options.names||new Map(),owners=new Set(),emails=new Map(),dates=new Map(),weeks=new Map();
 const info={retailRows:0,eventsRead:0,missingDate:0,missingOwner:0,missingRep:0,noVolume:0,fields:new Set(),from:'',to:''};
 function parseDay(v){
  if(!dates.has(v)){const d=date(v);dates.set(v,d);if(d&&!weeks.has(d))weeks.set(d,sunday(d))}
  return dates.get(v)
 }
 const count=v=>typeof v==='number'?v:typeof v==='string'&&/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(v.trim())?Number(v.replace(/,/g,'')):NaN;
 const ownerKey=new Map();
 for(const pack of packs(retail)){
  const get=fieldReaders(pack,options.ownerField),{rows,sheetName}=pack;
  for(const f of get.ownerFields)info.fields.add(f);
  for(let i=pack.start||0;i<rows.length;i++){
   const row=rows[i];if(!row)continue;
   info.retailRows++;
   const rep=trim(get.rep(row));
   if(!rep||K.isTotalName(rep)){info.missingRep++;continue}
   const d=parseDay(get.when(row));
   if(!d){info.missingDate++;continue}
   const raw=trim(get.owner(row)||(!genericSheet.test(sheetName)?sheetName:''));
   if(!raw||K.isTotalName(raw)){info.missingOwner++;continue}
   if(!ownerKey.has(raw)){
    const id=person(raw).full||fold(raw);
    if(!names.has(id))names.set(id,raw);
    ownerKey.set(raw,names.get(id));
   }
   const coach=ownerKey.get(raw);owners.add(coach);
   const email=fold(get.email(row));if(email){if(!emails.has(email))emails.set(email,new Set());emails.get(email).add(coach)}
   const a=count(get.a(row)),o=count(get.o(row));
   const asked=count(get.asked(row)),jobs=count(get.j(row));
   const referral=options.lane==='referral'?asked>0:!(jobs>0)&&asked>0;
   const w=count(referral?get.accept(row):get.w(row)),j=referral?asked:jobs;
   const cash=Number.isFinite(a)&&a>=0&&o>0&&Number.isFinite(o),wiper=Number.isFinite(w)&&w>=0&&j>0&&Number.isFinite(j);
   if(!cash&&!wiper){info.noVolume++;continue}
   const week=weeks.get(d);
   if(!info.from||week<info.from)info.from=week;
   if(week>info.to)info.to=week;
   stats.push({week,rep,coach,a:cash?a:0,o:cash?o:0,w:wiper?w:0,j:wiper?j:0,asked:wiper&&referral});
  }
 }
 info.fields=[...info.fields];
 const lookup=directory(owners,emails);
 for(const pack of packs(coaching)){
  const get=fieldReaders(pack),{rows}=pack;
  for(let i=pack.start||0;i<rows.length;i++){
   const r=rows[i];if(!r)continue;
   info.eventsRead++;
   const d=parseDay(get.event(r)),raw=trim(get.owner(r));
   if(!d||!raw||K.isTotalName(raw))continue;
   const key=trim(get.id(r));
   if(key&&!/^(?:0|null|n\/a|none|unknown|-)$/i.test(key)){if(seen.has(key))continue;seen.add(key)}
   const match=lookup(raw,trim(get.email(r))),desc=trim(get.desc(r));
   events.push({date:d,week:weeks.get(d),coach:match.name||raw,raw,email:trim(get.email(r)),rep:trim(get.rep(r)),desc,search:text(desc),type:trim(get.type(r)),how:match.how});
  }
 }
 const coaches=[...new Set([...owners,...events.map(e=>e.coach)])].sort();
 return {stats,events,coaches,owners:[...owners].sort(),emails,info};
}
function checklist(data){
 const out=[];
 for(const pack of packs(data)){
  const get=fieldReaders(pack);
  for(let i=pack.start||0;i<pack.rows.length;i++){
   const row=pack.rows[i];if(!row)continue;
   const d=date(get.incidentDay(row)),rep=trim(get.rep(row)),incident=trim(get.incident(row));
   if(d&&rep&&incident&&!K.isTotalName(rep))out.push({date:d,week:sunday(d),rep,incident,raw:trim(get.owner(row)),served:date(get.served(row)),desc:trim(get.desc(row))});
  }
 }
 return out;
}
function conditions(include,exclude,mode){
 const terms=s=>[...new Set(trim(s).split(/[,;\n]+/).map(text).filter(Boolean))];
 const a=terms(include),b=terms(exclude);
 return e=>{const t=' '+e.search+' ',hit=x=>t.includes(' '+x+' ');
  return !b.some(hit)&&(!a.length||(mode==='all'?a.every(hit):a.some(hit)))};
}
function statsFor(rows){
 let a=0,o=0,w=0,j=0;
 for(const row of rows){
  if(Number.isFinite(row.a))a+=row.a;if(Number.isFinite(row.o))o+=row.o;
  if(Number.isFinite(row.w))w+=row.w;if(Number.isFinite(row.j))j+=row.j;
 }
 return {a,o,w,j,Cash:div(a,o),Wipers:div(w,j)};
}
function bounds(p){
 if(!p?.start||!p.end||p.start>p.end)return null;
 const from=sunday(p.start)===p.start?p.start:shift(sunday(p.start),7);
 const to=shift(sunday(shift(p.end,1)),-1);
 return from<=to?{from,to}:null;
}
function link(usage,source,overrides={}){
 const pool=source.owners||source.coaches,lookup=directory(pool,source.emails),keys=new Map();
 for(const p of usage.periods)for(const u of p.users){
  const id=fold(u.email||u.name);
  if(!id)continue;
  const custom=Object.hasOwn(overrides,id)?overrides[id]:null,match=lookup(u.name,u.email);
  keys.set(id,{id,label:u.name||u.email,...match,...(custom?pool.includes(custom)?{name:custom,how:'Manual'}:{name:'',how:custom==='-'?'Ignored':'Saved owner unavailable'}:{})});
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
root.SignalEngine={parse,checklist,person,similarity,packs,directory,link,conditions,statsFor,measure,corr,group,bounds,div,fold,shift,sunday,trim};
})(globalThis);
