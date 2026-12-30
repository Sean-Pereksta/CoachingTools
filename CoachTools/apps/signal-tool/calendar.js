/* Calendar ingestion is isolated from rendering. One reader owns the raw cells
   until review finishes. Its public description contains no raw data arrays. */
(function(root){
'use strict';
function calendarEngine(XLSX){
 const DAY=86400000,finite=Number.isFinite,iso=t=>new Date(t*DAY).toISOString().slice(0,10);
 const text=v=>String(v??'').trim(),weekday=t=>((t+4)%7+7)%7;
 function parseDay(v){
  if(v instanceof Date)return finite(+v)?Date.UTC(v.getFullYear(),v.getMonth(),v.getDate())/DAY:null;
  if(finite(v))return v>15000&&v<90000?Math.floor(v)-25569:null;
  if(typeof v!=='string'||v.length<5||v.length>160)return null;
  const s=v.trim();
  const week=s.match(/^(\d{4})[- ]?W(\d{1,2})$/i);
  if(week){
   const th=Date.UTC(+week[1],0,4)/DAY,first=th-((weekday(th)+6)%7);
   const t=first+7*(+week[2]-1);
   return +week[2]>0&&iso(t+3).startsWith(week[1])?t:null;
  }
  const m=s.match(/(?:^|[^\d])(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/);
  const n=!m&&s.match(/(?:^|[^\d])(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/);
  if(!m&&!n){
   if(!/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.test(s)||!/\b\d{4}\b/.test(s)||!/\b\d{1,2}\b/.test(s))return null;
   const d=new Date(s.replace(/^week (?:of|starting|ending)\s+/i,''));
   return finite(+d)?parseDay(d):null;
  }
  let [y,mo,d]=m?[+m[1],+m[2],+m[3]]:[+n[3],+n[1],+n[2]];
  if(y<100)y+=y>=80?1900:2000;
  const z=new Date(Date.UTC(y,mo-1,d));
  return y>=1900&&y<=2150&&z.getUTCMonth()+1===mo&&z.getUTCDate()===d?+z/DAY:null;
 }
 function num(v){
  if(finite(v))return v;
  if(typeof v!=='string'||!v.trim())return null;
  const s=v.trim().replace(/^\((.*)\)$/,'-$1').replace(/[$,\s%]/g,'');
  return !s||!finite(+s)?null:+s/(v.includes('%')?100:1);
 }
 function detect(a){
  let best=-1,h=0,c=0,wide=false;
  for(let i=0;i<a.length-1;i++){
   const r=a[i]||[];
   let dated=0,firstLabel=-1;
   for(let j=0;j<r.length;j++){
    const value=r[j];if(value==null||value==='')continue;
    if(finite(parseDay(value))){dated++;continue}
    if(typeof value!=='string'||!value.trim())continue;
    if(firstLabel<0)firstLabel=j;
    const explicit=/week|date|period|start|ending|timestamp|^day$/i.test(value);
    if(!explicit&&best>=12)continue;
    let dates=0,other=0;
    for(let k=i+1;k<=i+8&&k<a.length;k++){
     const row=a[k]||[],v=row[j];
     if(!finite(parseDay(v)))continue;
     if(!explicit&&finite(v))continue;
     dates++;if(row.some((v,index)=>index!==j&&finite(num(v))))other++;
    }
    if(!dates)continue;
    const score=dates+(explicit?10:0)+(other?4:0)+(r.filter(x=>text(x)).length>1?1:0)+(finite(parseDay(a[i+1]?.[j]))?8:0);
    if(score>best){best=score;h=i;c=j;wide=false}
   }
   if(dated>=2&&firstLabel>=0&&dated>=r.filter(x=>text(x)).length*.5&&
      a.slice(i+1,i+6).some(row=>typeof row?.[firstLabel]==='string'&&row.some(x=>finite(num(x))))&&best<22){
    h=i;c=firstLabel;wide=true;best=32;
   }
   if(best>=26||i>=500&&best>0)break;
  }
  return {h,c,wide,enabled:best>=0};
 }
 const calendars=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
 const daysFor=t=>calendars[weekday(t)];
 const rows=[];
 function inspect(a,file,sheet,ws){
  const guess=detect(a);
  const p={a,file,sheet,ws,...guess,layout:guess.wide?'wide':'rows',mode:'auto',pivot:'',value:'',overrides:{},agg:{},reduce:'auto',weights:{},end:/ending|week end\b/i.test(text(a[guess.h]?.[guess.c]))};
  const i=rows.push(p)-1;
  return describe(i);
 }
 function describe(i,patch={}){
  const p=rows[i];
  Object.assign(p,patch);
  p.h=Math.max(0,Math.min(p.a.length-1,Math.trunc(+p.h)||0));
  const {a,h,c,ws}=p,header=(a[h]||[]).map(x=>x instanceof Date?iso(parseDay(x)):text(x)),meta=a.slice(0,Math.min(h,1000));
  const bounds=meta.flat().map(text).find(s=>(s.match(/\d+\/\d+\/\d{4}/g)||[]).length>=2);
  p.dates=bounds?.match(/\d+\/\d+\/\d{4}/g).map(parseDay)||[];
  p.filter=meta.map((r,i)=>/filters|conditions/i.test(r[0])?meta[i+1]?.join(' ').trim():'').filter(Boolean).join(' · ');
  let body=[],fields=[],layout=p.layout,dropped=0;
  const cache=new Map(),dayOf=v=>{
   if(!cache.has(v))cache.set(v,parseDay(v));
   return cache.get(v);
  };
  function field(j,label,raw,row,col,max=0){
   const style=ws&&XLSX?ws[row]?.[col]||ws[XLSX.utils.encode_cell({r:row,c:col})]:null;
   const format=(style?.z||'')+' '+(style?.w||'')+' '+label+' '+(typeof raw==='string'?raw:'');
   const unit=/%/.test(format)||(/rate|objection|percent|ratio|share/i.test(label)&&max<=1)?'%':/\$/.test(format)?'$':'';
   const sum=/(?:\bcount\b|\bcalls\b|\blogins?\b|\bvisits?\b|volume|coaching[s]?\b|opportunities|appointments|sessions|transactions|\bunits\b|\bsales\b|jobs)/i.test(label);
   return {j,name:label,u:p.overrides[j]??unit,sample:num(raw),sum};
  }
  const candidates=[];
  if(layout==='wide'){
   const columns=[];
   for(let k=0;k<header.length;k++){
    const t=dayOf(a[h][k]);
    if(k!==+c&&finite(t))columns.push({t,k});
   }
   for(let r=h+1;r<a.length;r++){
    const row=a[r]||[],label=text(row[c]);
    if(!label||/^(?:grand )?total$/i.test(label))continue;
    const first=columns.find(({k})=>finite(num(row[k])));
    if(!first)continue;
    let max=0;for(const {k} of columns)max=Math.max(max,Math.abs(num(row[k])||0));
    fields.push(field(r,label,row[first.k],r,first.k,max));
   }
   body=columns.map(({t,k})=>({t,k}));
  }else{
   for(let r=h+1;r<a.length;r++){
    const row=a[r]||[],t=dayOf(row[c]);
    if(finite(t))body.push({t,r});
    else if(row.some(v=>text(v))&&!/^(grand )?(?:total|average)$/i.test(text(row[c])))dropped++;
   }
   for(let j=0;j<header.length;j++){
    const label=header[j];
    if(j===+c||!label)continue;
    let first=null,max=0;
    for(const item of body){
     const x=num(a[item.r][j]);if(!finite(x))continue;
     if(!first)first=item;
     max=Math.max(max,Math.abs(x));
    }
    if(!first)continue;
    candidates.push(j);
    if(layout==='rows')fields.push(field(j,label,a[first.r][j],first.r,j,max));
   }
   if(layout==='rows'&&!Object.hasOwn(patch,'layout')&&!p.reviewed){
    const label=header.findIndex((v,j)=>j!==+c&&/^(metric|metric name|measure|measure name|kpi|indicator)$/i.test(v));
    const value=candidates.find(j=>/^(value|metric value|result|amount|count|score|rate)$/i.test(header[j]));
    if(label>=0&&value!=null)return describe(i,{layout:'long',pivot:String(label),value:String(value)});
   }
   if(layout==='long'){
    if(p.pivot===''||+p.pivot===+c)p.pivot=String(header.findIndex((x,j)=>j!==+c&&x&&!candidates.includes(j)));
    if(p.value===''||!candidates.includes(+p.value))p.value=String(candidates[0]??'');
    const byName=new Map();
    for(const b of body){
     const row=a[b.r],key=text(row[p.pivot]),raw=row[p.value],v=num(raw);
     if(!key||!finite(v))continue;
     if(!byName.has(key))byName.set(key,field(byName.size,key,raw,b.r,+p.value,Math.abs(v)));
     b.id=byName.get(key).j;
    }
    fields=[...byName.values()];
   }else if(!fields.length&&body.length){
    fields.push({j:-1,name:'Records',u:'',sample:1,sum:true});
   }
  }
  const unique=new Set(),days=new Set();
  let from=Infinity,to=-Infinity;
  for(const {t} of body){unique.add(t);days.add(weekday(t));from=Math.min(from,t);to=Math.max(to,t)}
  const daily=p.mode==='daily'||p.mode==='auto'&&days.size>1;
  const anchor=daily?Number(p.start??0):weekday(from-(p.end?6:0));
  const repeated=body.length>unique.size;
  let estimated=0;
  if(layout==='long'){
   const perDay=new Set();
   for(const {t,id} of body){if(id==null)continue;const key=t+'/'+id;if(perDay.has(key))estimated++;perDay.add(key)}
  }else estimated=body.length-unique.size;
  for(const f of fields){
   f.aggregation=p.agg[f.j]||((p.reduce&&p.reduce!=='auto')?p.reduce:
    f.j===-1?'sum':daily||estimated>0?(f.sum&&!f.u?'sum':'average'):'unique');
   f.weight=p.weights[f.j]??'';
  }
  Object.assign(p,{body,fields,from,to,anchor,daily,header,dropped,reviewed:true});
  return {i,file:p.file,sheet:p.sheet,h,c,header,total:a.length,count:body.length,from:body.length?iso(from):'',to:body.length?iso(to):'',
   enabled:p.enabled,daily,anchor,calendar:calendars[anchor],headerDate:daysFor(from),start:p.start??0,mode:p.mode,end:p.end,
   layout,pivot:p.pivot,value:p.value,unique:unique.size,repeated,estimated,candidates,dropped,fields,overrides:p.overrides,agg:p.agg,weights:p.weights,reduce:p.reduce};
 }


 function build(chosen,today=Math.floor(Date.now()/DAY)){
  const usable=(p,f)=>f.aggregation!=='skip'&&(f.aggregation!=='weighted'||f.weight!==''&&Number.isInteger(+f.weight)&&+f.weight!==f.j&&p.layout==='rows');
  const selected=chosen.map(i=>rows[i]).filter(p=>p?.fields.some(f=>usable(p,f))&&p.body.length);
  if(!selected.length)throw Error('Select at least one sheet with a date and a measure. Review the header and date field.');
  const calendar=new Map(),fields=[],notes=[],sources=[],names=new Set();
  const anchor=selected[0].anchor;
  for(const i of chosen)if(rows[i]&&!selected.includes(rows[i]))notes.push(rows[i].sheet+' skipped · no usable date and measure combination.');
  const nameCounts=new Map();
  for(const p of selected)for(const f of p.fields)if(f.aggregation!=='skip')nameCounts.set(f.name,1+(nameCounts.get(f.name)||0));
  for(const p of selected){
   const {a,daily,body,layout}=p;
   if(anchor!==p.anchor)notes.push(p.sheet+' starts on '+calendars[p.anchor]+'. Its dates were aligned to the reporting week starting '+calendars[anchor]+'.');
   const byField=new Map(),active=[];
   for(const f of p.fields){
    if(f.aggregation==='skip')continue;
    if(!usable(p,f)){notes.push(f.name+' skipped · choose a separate weight column for a weighted mean.');continue}
    const label=f.name+(nameCounts.get(f.name)>1?' · '+p.sheet:'');
    let name=label,n=1;while(names.has(name))name=label+' · '+(++n);
    names.add(name);
    const info={...f,index:fields.length};byField.set(f.j,info);active.push(info);
    fields.push({name,g:p.sheet,u:f.u==='pct'?'%':f.u,aggregation:f.aggregation});
   }
   let conflict=0,missingWeights=0,irregular=0,invalidCells=0;
   for(const item of body){
    const day=item.t;
    const stamped=day-(!daily&&p.end?6:0);
    if(!daily&&weekday(stamped)!==p.anchor)irregular++;
    const t=stamped-(weekday(stamped)-anchor+7)%7;
    if(!calendar.has(t))calendar.set(t,{t,label:iso(t),v:[],partial:false,stats:new Map()});
    const r=calendar.get(t);
    if(t<p.dates[0]||t+6>=p.dates[1]||t+6>today||daily&&(t<p.from||t+6>p.to))r.partial=true;
    const row=a[item.r];
    function collect(f,v){
     let x=num(v);
     if(!finite(x)){if(text(v))invalidCells++;return}
     if(f.u==='pct'&&!(typeof v==='string'&&v.includes('%')))x/=100;
     const {index,aggregation}=f;
     let q=r.stats.get(index);
     if(!q){q={sum:0,n:0,t:-Infinity};r.stats.set(index,q)}
     if(aggregation==='unique'){
      if(q.n&&r.v[index]!==x){if(r.v[index]!=null)conflict++;r.v[index]=null}
      else r.v[index]=x;
      q.n++;
     }else if(aggregation==='last'){
      if(day>=q.t){q.t=day;r.v[index]=x}
     }else{
      const weight=aggregation==='weighted'?num(row[f.weight]):1;
      if(!(weight>0)){missingWeights++;return}
      q.sum+=x*weight;q.n+=weight;
      r.v[index]=aggregation==='sum'?q.sum:q.sum/q.n;
     }
    }
    if(layout==='long'){
     const f=byField.get(item.id);if(f)collect(f,row[p.value]);
    }else for(const f of active)collect(f,layout==='wide'?a[f.j][item.k]:f.j===-1?1:row[f.j]);
   }
   if(irregular)notes.push(p.sheet+' · '+irregular+' dates grouped into the reporting week that contains them.');
   if(invalidCells)notes.push(p.sheet+' · '+invalidCells+' nonnumeric cells skipped.');
   if(conflict)notes.push(p.sheet+' · '+conflict+' conflicting weekly values excluded. Choose a total, mean or last value to combine them.');
   if(missingWeights)notes.push(p.sheet+' · '+missingWeights+' values excluded because weights were missing or nonpositive.');
   if(p.dropped)notes.push(p.sheet+' · '+p.dropped+' nonempty rows without a usable date skipped.');
   const method=active.map(f=>f.name+' · '+f.aggregation+(f.aggregation==='weighted'?' by '+p.header[f.weight]:'')).join(', ');
   sources.push(p.file+' · '+p.sheet+' · header '+(p.h+1)+' · '+body.length.toLocaleString('en-US')+' '+(daily?'dated rows':'weekly records')+' · '+calendars[anchor]+' start'+(p.filter?' · '+p.filter:'')+' · '+method);
  }
  const result=[...calendar.values()].sort((a,b)=>a.t-b.t);
  for(const r of result)delete r.stats;
  const gap=(result.at(-1).t-result[0].t)/7+1-result.length;
  if(gap)notes.push(gap+' calendar gap(s). Trends and lags skip missing neighbors.');
  const partial=result.filter(r=>r.partial);
  if(partial.length)notes.push('Incomplete weeks excluded by default · '+partial.map(r=>r.label).join(', '));
  if(selected.some(p=>p.daily))notes.push('Dated rows grouped by '+calendars[anchor]+'. Partial weeks use the first and last dates observed. Review the summary method for each field under Source sheets.');
  return {name:selected[0].file+(selected.length>1?' · '+selected.length+' sheets':''),id:'file',weekly:true,rows:result,fields,notes,sources};
 }
 function load(bytes,name){
  // Avoid auto-converting ISO text into a UTC instant. Doing so can move
  // a Sunday CSV record into Saturday in a western timezone.
  const wb=XLSX.read(bytes,{type:'array',raw:true,cellDates:false,cellNF:true,dense:true,cellHTML:false,cellText:false});
  const list=[],warnings=[];
  for(const key of wb.SheetNames){
   try{
   const ws=wb.Sheets[key];if(!ws?.['!ref'])continue;
   const a=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:null,blankrows:true,range:0});
   if(wb.Workbook?.WBProps?.date1904){
    for(let i=0;i<a.length;i++)for(let j=0;j<a[i].length;j++){
     const v=a[i][j],style=ws[i]?.[j]?.z;
     if(finite(v)&&style&&XLSX.SSF.is_date(style))a[i][j]+=1462;
    }
   }
   if(a.length)list.push(inspect(a,name,key,ws));
   }catch{warnings.push(name+' · '+key+' skipped because the sheet could not be read.')}
  }
  if(list.length&&warnings.length)list[0].warnings=warnings;
  return list;
 }
 function command(data){
  switch(data.type){
   case 'load':return load(data.bytes,data.name);
   case 'describe':return describe(data.i,data.patch);
   case 'build':return build(data.chosen,data.today);
   default:throw Error('Unknown calendar command');
  }
 }
 return {inspect,describe,load,parseDay,num,build,command};
}
function client({legacy=false}={}){
 let worker,local,seq=0,pending=new Map(),disposed=false;
 const fail=error=>{for(const req of pending.values())req.reject(error);pending.clear()};
 if(!legacy&&typeof Worker!=='undefined'&&typeof root.make_xlsx_lib==='function'){
  // Reuse the bundled SheetJS reader, including on an offline file: launch.
  // No workbook contents or formulas are interpolated into worker source.
  try{
   const src='/*! SheetJS, xlsx.js (C) 2013-present SheetJS, https://sheetjs.com */\nvar XLSX={};('+
    root.make_xlsx_lib.toString()+')(XLSX);const engine=('+calendarEngine.toString()+')(XLSX);'+
    'onmessage=e=>{const {id,data}=e.data;try{postMessage({id,value:engine.command(data)})}catch(e){postMessage({id,error:e.message})}}';
   const url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
   try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
   worker.onmessage=e=>{
    const {id,error,value}=e.data,req=pending.get(id);pending.delete(id);
    if(req)error?req.reject(new Error(error)):req.resolve(value);
   };
   worker.onerror=e=>{e.preventDefault();fail(new Error('The background reader could not open this file.'))};
  }catch{worker=null}
 }
 if(!worker)local=calendarEngine(root.XLSX);
 function run(data){
  if(disposed)return Promise.reject(new Error('Workbook closed.'));
  if(local)return Promise.resolve().then(()=>local.command(data));
  return new Promise((resolve,reject)=>{
   const id=++seq;pending.set(id,{resolve,reject});
   worker.postMessage({id,data},data.bytes?[data.bytes]:[]);
  });
 }
 function close(){
  disposed=true;worker?.terminate();fail(new Error('Workbook closed.'));local=null;
 }
 return {run,close,background:!!worker};
}
const api={calendarEngine,client};
if(typeof module==='object'&&module.exports)module.exports=api;else root.SignalCalendar=api;
})(globalThis);
