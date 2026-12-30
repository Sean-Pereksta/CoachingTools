/* Loose input, strict measures. A missing page sheet cannot invalidate calls.
   A missing count stays unmeasured even when another metric is available. */
(function(root){
'use strict';
const clean=v=>String(v??'').trim().replace(/\s+/g,' ');
const norm=v=>clean(v).toLowerCase();
const text=v=>norm(v).replace(/[^a-z0-9]/g,'');
const person=v=>typeof v==='string'?v.trim():typeof v?.email==='string'&&v.email.trim()?v.email.trim():
 typeof v?.name==='string'?v.name.trim():'';
const title=email=>email.includes('@')?email.split('@')[0].split(/[._]+/).filter(Boolean).map(w=>w[0].toUpperCase()+w.slice(1)).join(' '):email;
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,9);
const finite=Number.isFinite,DAY=86400000;
function count(x){
 if(typeof x==='number')return finite(x)&&x>=0?x:null;
 if(typeof x!=='string'||!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(x.trim()))return null;
 const v=Number(x.replace(/,/g,''));
 return finite(v)?v:null;
}
function date(v){
 const s=clean(v),m=s.match(/^(\d{4})-(\d\d?)-(\d\d?)$/),n=s.match(/^(\d\d?)\/(\d\d?)\/(\d{4})$/);
 if(!m&&!n)return '';
 const [y,mo,d]=m?m.slice(1).map(Number):[+n[3],+n[1],+n[2]];
 const t=new Date(Date.UTC(y,mo-1,d));
 return y>=1950&&y<2200&&t.getUTCMonth()===mo-1&&t.getUTCDate()===d?t.toISOString().slice(0,10):'';
}
function teams(input,notes=[]){
 const data=Array.isArray(input)?input:Array.isArray(input?.teams)?input.teams:
  input?.name&&input.members?[input]:input?.teams&&typeof input.teams==='object'?
   Object.keys(input.teams).map(name=>({name,members:input.teams[name]})):[];
 const byId=new Map();
 let bad=0,invalid=0,merged=0;
 for(const t of data){
  const name=typeof t?.name==='string'?clean(t.name):typeof t?.teamName==='string'?clean(t.teamName):'';
  const people=t?.members||t?.coaches||t?.emails;
  if(!name||!Array.isArray(people)){bad++;continue}
  const id=clean(t.id)||norm(name);
  if(!byId.has(id))byId.set(id,{id,name,people:new Map()});
  else merged++;
  const entry=byId.get(id);
  for(const m of people){
   const item=person(m);
   if(!item){invalid++;continue}
   entry.people.set(norm(item),item);
  }
 }
 if(bad)notes.push(bad+' unreadable team entries skipped.');
 if(invalid)notes.push(invalid+' blank or unreadable members skipped.');
 if(merged)notes.push(merged+' repeated team IDs merged.');
 return Array.from(byId.values(),t=>({id:t.id,name:t.name,members:[...t.people.values()]}));
}
function aliases(raw,notes=[]){
 const pairs=Array.isArray(raw)?raw:raw&&typeof raw==='object'?Object.entries(raw):[];
 const links=new Map();
 for(const p of pairs){
  if(!Array.isArray(p)||p.length!==2||p.some(v=>typeof v!=='string'||!v.trim()))continue;
  links.set(norm(p[0]),norm(p[1]));
 }
 if(links.size<pairs.length)notes.push('Incomplete or repeated roster links skipped.');
 return links;
}
function prepare(p){
 if(!Array.isArray(p?.users))throw Error('No usage rows in this period.');
 const notes=Array.isArray(p.notes)?p.notes.filter(n=>typeof n==='string'):[];
 const users=new Map(),details=[];
 let bad=0,repeated=0,values=0;
 for(const u of p.users){
  const raw=person(u),id=norm(raw);
  if(!id){bad++;continue}
  if(users.has(id)){repeated++;continue}
  const entry={email:id,name:clean(u?.name)||title(raw)};
  for(const k of ['logins','pages','calls']){
   entry[k]=count(u[k]);
   if(entry[k]==null&&u[k]!=null&&u[k]!=='')values++;
  }
  entry.activity=entry.logins>0&&finite(entry.calls)&&finite(entry.pages)?(entry.calls+entry.pages)/entry.logins:null;
  users.set(id,entry);
 }
 for(const d of Array.isArray(p.details)?p.details:[]){
  const email=norm(d?.email),page=typeof d?.page==='string'?clean(d.page):'',n=count(d?.count);
  if(!email||!page||n==null){bad++;continue}
  details.push({email,page,count:n});
  if(!users.has(email))users.set(email,{email,name:title(email),logins:null,calls:null,pages:null,activity:null});
 }
 if(!users.size||!details.length&&![...users.values()].some(u=>[u.pages,u.logins,u.calls].some(finite)))throw Error('No measured usage or named pages in this period.');
 if(bad||repeated||values)notes.push((bad+repeated+values)+' incomplete or repeated entries skipped.');
 let start=date(p.start),end=date(p.end);
 if((p.start&&!start)||(p.end&&!end)||start&&end&&start>end){
  notes.push('Unusable period dates. Set dates to match weekly results.');start=end='';
 }
 const days=start&&end?(Date.parse(end)-Date.parse(start))/DAY+1:count(p.days)||null;
 return {file:clean(p.file)||'Usage',id:clean(p.id)||uid(),start,end,days,users:[...users.values()],details,notes:[...new Set(notes)]};
}
const metricName={logins:'Logins',calls:'Calls listened',pages:'Page visits',details:'Named pages'};
const column={
 user:/^(?:user(?:name|email|emailaddress)?|email(?:address)?|account|coach(?:name)?|name|loginid)$/,
 volume:/^(?:volume|count|visits|total|number|frequency|value)$/,
 page:/^(?:object|page(?:name|title)?|pagename|url|screen|objectname)$/,
 logins:/^(?:(?:numberof|total|user)?logins?|logincount)$/,
 calls:/^(?:(?:numberof|of|total)?calls?listened(?:to)?|calls?|listens?)$/,
 pages:/^(?:(?:numberof|total)?page(?:visit(?:s)?|views?)|pagesvisited)$/,
 details:/^(?:specificdetails?|namedpages?|pagestats|pagedetails?|mostvisitedpages)$/
};
const numeric=['logins','pages','calls'];
function layout(rows,sheet){
 const key=text(sheet);
 const kind=[...numeric,'details'].find(k=>column[k].test(key));
 for(let i=0;i<rows.length;i++){
  const row=rows[i];if(!Array.isArray(row)||row.length<2)continue;
  const keys=row.map(text),pos=k=>keys.findIndex(x=>column[k].test(x));
  const user=pos('user');if(user<0)continue;
  const volume=pos('volume'),page=pos('page'),fields={};
  for(const k of numeric)if(pos(k)>=0)fields[k]=pos(k);
  if(page>=0&&(volume>=0||fields.pages!=null))return {i,user,page,fields:{details:volume>=0?volume:fields.pages}};
  if(kind&&kind!=='details'&&fields[kind]==null&&volume>=0)fields[kind]=volume;
  if(Object.keys(fields).length)return {i,user,page:-1,fields};
 }
 return null;
}
function parse(wb,file,{readSheet,named,metadata}){
 const users=new Map(),details=[],notes=[],measured=new Set();
 let period={},bad=0;
 const seen=new Set();
 for(const sheet of wb?.SheetNames||[]){
  try{
   const rows=readSheet(wb.Sheets[sheet]);
   if(!Array.isArray(rows)||!rows.length)continue;
   const map=layout(rows,sheet);
   if(!map){notes.push('Skipped '+sheet+' (headers).');continue}
   const {i,user,page,fields}=map;
   const meta=metadata(rows.slice(0,i).filter(Array.isArray));
   if(meta.start&&meta.end&&period.start&&period.end&&(meta.start!==period.start||meta.end!==period.end)){
    notes.push('Skipped '+sheet+' (different dates).');continue;
   }
   if(!period.start&&(meta.start||meta.days&&!period.days))period=meta;
   const metrics=Object.keys(fields).filter(k=>!seen.has(k));
   if(!metrics.length){notes.push('Skipped '+sheet+' (duplicate measure).');continue}
   for(let offset=i+1;offset<rows.length;offset++){
    const row=rows[offset];
    if(!Array.isArray(row))continue;
    const raw=clean(row[user]),email=norm(raw);
    if(!email||/^(?:totals?|sum|grand totals?|other|user|unknown|n\/a|none|null)$/i.test(email))continue;
    if(!email.includes('@')&&!/\p{L}[\p{L}.’'-]*(?:,?\s+)[\p{L}\p{N}]/u.test(email)){bad++;continue}
    for(const k of metrics){
     const n=count(row[fields[k]]);
     if(n==null){if(row[fields[k]]!==''&&row[fields[k]]!=null)bad++;continue}
     if(k==='details'){
      const label=clean(row[page]);
      if(!named(label))continue;
      details.push({email,page:label,count:n});
     }else{
      if(!users.has(email))users.set(email,{email,name:title(raw),logins:null,calls:null,pages:null});
      const u=users.get(email);u[k]=(u[k]??0)+n;
     }
     measured.add(k);
    }
   }
   for(const k of metrics)if(measured.has(k))seen.add(k);
  }catch{notes.push('Skipped '+sheet+' (unreadable).')}
 }
 const missing=Object.keys(metricName).filter(k=>!measured.has(k));
 if(missing.length)notes.push('Unavailable · '+missing.map(k=>metricName[k]).join(', ')+'.');
 if(bad)notes.push(bad+' malformed entries skipped.');
 if(!users.size&&!details.length)throw Error('No usable User and count columns. '+notes.slice(0,3).join(' '));
 return prepare({file,...period,users:[...users.values()],details,notes});
}
const api={parse,prepare,aliases,teams,count,date,layout};
if(typeof module==='object'&&module.exports)module.exports=api;else root.SignalUsageInput=api;
})(typeof window==='undefined'?globalThis:window);
