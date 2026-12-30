/* Times are UTC day boundaries. All inputs have already passed the application scope. */
(function(root){
'use strict';
const DAY=86400000,WEEK=DAY*7,finite=Number.isFinite;
const fold=v=>String(v??'').trim().replace(/\s+/g,' ').toLowerCase();
const date=t=>finite(t)?new Date(t).toISOString().slice(0,10):'';
const list=s=>[...new Set(String(s||'').split(/\n|\|/).map(v=>v.trim()).filter(Boolean))];
const sum=a=>a.reduce((s,n)=>s+n,0),mean=a=>a.length?sum(a)/a.length:null;
function bucket(map,key){if(!map.has(key))map.set(key,[]);return map.get(key)}
function group(a,key){const m=new Map();for(const r of a)bucket(m,key(r)).push(r);return [...m.values()]}
function wordTest(term,rule){
  const literal=term.replace(/[.*+?^{}$()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+');
  return new RegExp(rule.whole?'(?<![\\p{L}\\p{N}_])'+literal+'(?![\\p{L}\\p{N}_])':literal,rule.sensitive?'gu':'giu');
}
// Compare the displayed unit, including percentages expressed as 0–100.
// Never turn an empty cell, dash, or a list of distinct values into zero.
function numericValue(v){
  if(finite(v))return v;
  const s=String(v??'').trim().replace(/\s*(%|pp)$/i,'').replace(/^\$/,'');
  if(!/^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s))return NaN;
  const n=Number(s.replaceAll(',',''));
  return finite(n)?n:NaN;
}
function numericTest(n,op,lo,hi){
  if(op==='blank')return !finite(n);
  if(op==='filled')return finite(n);
  if(!finite(n)||!finite(lo))return false;
  const eq=v=>Math.abs(n-v)<=Number.EPSILON*16*Math.max(1,Math.abs(n),Math.abs(v));
  switch(op){
    case 'eq':return eq(lo);
    case 'ne':return !eq(lo);
    case 'gt':return n>lo&&!eq(lo);
    case 'gte':return n>lo||eq(lo);
    case 'lt':return n<lo&&!eq(lo);
    case 'lte':return n<lo||eq(lo);
    case 'between':return finite(hi)&&(n>lo||eq(lo))&&(n<hi||eq(hi));
    default:return false;
  }
}
const readText=(row,fields)=>fields.map(k=>String(row[k]??'').trim());
function matcher(rule){
  const phrases=list(rule.terms), tests=phrases.map(p=>wordTest(p,rule)),except=list(rule.exclude).map(p=>wordTest(p,rule));
  const op=rule.op||'any',v=rule.terms?.trim()||'';
  if(!rule.fields?.length)throw Error('Choose the column(s) to search.');
  if(!['blank','filled'].includes(op)&&!phrases.length)throw Error('Enter a value or phrase to match.');
  const normal=x=>rule.sensitive?String(x??'').trim():fold(x);
  const [lo,hi]=phrases.map(numericValue);
  if(['eq','ne','gt','lt','gte','lte','between'].includes(op)&&(!finite(lo)||op==='between'&&(!finite(hi)||lo>hi)))throw Error('Enter numeric bounds, one per line, lowest first.');
  return (row,shared)=>{
    const values=Array.isArray(shared)?shared:readText(row,rule.fields);
    if(except.some(re=>values.some(s=>s.search(re)>=0)))return null;
    if(['any','all','none'].includes(op)){
      const hits=new Map();
      tests.forEach((re,i)=>{
        for(const s of values){const n=s.match(re)?.length;if(n)hits.set(phrases[i],(hits.get(phrases[i])||0)+n)}
      });
      return (op==='all'?hits.size===tests.length:op==='none'?!hits.size:hits.size)?hits:null;
    }
    return values.some(s=>{
      const x=normal(s);
      switch(op){
        case 'filled':return !!s;
        case 'blank':return !s;
        case 'equal':return x===normal(v);
        case 'starts':return x.startsWith(normal(v));
        case 'ends':return x.endsWith(normal(v));
        default:return numericTest(numericValue(s),op,lo,hi);
      }
    })?new Map():null;
  };
}
function phraseTitle(item){
  return String(item.name||'').trim()||list(item.terms)[0]||'';
}
function phraseRules(q){
  if(q.count!=='phrases')return q.types;
  return (q.phrases||[]).map(item=>({...item,name:phraseTitle(item),
    op:item.op==='all'?'all':'any',fields:item.fields?.length?item.fields:q.phraseFields||[]}));
}
function compile(q){
  const scoring=q.count==='phrases',items=phraseRules(q);
  if(scoring){
    if(!items.length)throw Error('Add a phrase to compare in step 2.');
    const labels=new Set();
    for(const [i,item] of items.entries()){
      if(!list(item.terms).length)throw Error('Enter a phrase for comparison '+(i+1)+' or remove it.');
      if(!item.fields.length)throw Error('Choose a column to search for “'+item.name+'” in step 2.');
      if(labels.has(fold(item.name)))throw Error('Two comparisons are named “'+item.name+'”. Give one a different title.');
      labels.add(fold(item.name));
    }
  }
  const prep=r=>({...r,test:matcher(r)}),rules=q.filters.map(prep),types=items.map(prep);
  return row=>{
    const labels=[],hits=new Map(),matches=scoring?[]:null;let ok;
    function merge(hit){if(hit)for(const [k,n] of hit)hits.set(k,Math.max(n,hits.get(k)||0))}
    for(const r of rules){
      const hit=r.test(row);merge(hit);
      ok=ok===undefined?!!hit:r.join==='or'?ok||!!hit:ok&&!!hit;
    }
    if(ok===false)return null;
    // A long comparison list usually searches the same columns. Read each
    // source cell once per row and still allow per-item field overrides.
    const shared=scoring&&q.phraseFields?.length?readText(row,q.phraseFields):null;
    for(const r of types){
      const hit=r.test(row,r.fields===q.phraseFields?shared:null);
      if(!hit)continue;
      labels.push(r.name);merge(hit);
      if(scoring)matches.push({name:r.name,hits:[...hit.keys()],occurrences:sum([...hit.values()])});
    }
    if(types.length&&!labels.length)return null;
    return {types:labels,hits:[...hits.keys()],occurrences:sum([...hits.values()]),...(scoring?{matches}:{})};
  };
}
function lower(a,t){let l=0,h=a.length;while(l<h){const m=(l+h)>>1;if(a[m].t<t)l=m+1;else h=m}return l}
function floor(t,origin,size){if(!finite(t))return NaN;return origin+Math.floor((t-origin)/size)*size}
function index(points,size,weekStart=0){
  const people=new Map();
  // Scheduled and ad hoc entries may share the same reporting week.
  // Preserve a consistent source weekday. When dates mix, use the selected
  // calendar for every record rather than rejecting the series.
  let first,normalized=false,skipped=0;
  for(const p of points){
    if(!finite(p?.t)){skipped++;continue}
    first??=p.t;
    if((p.t-first)%size!==0)normalized=true;
  }
  if(normalized&&size===WEEK)first=floor(first,(3+Number(weekStart||0))*DAY,WEEK);
  for(const p of points){
    if(!finite(p?.t))continue;
    const t=normalized?floor(p.t,first,size):p.t;
    bucket(people,p.id).push(t===p.t?p:{...p,t});
  }
  for(const history of people.values()){
    history.sort((a,b)=>a.t-b.t);
    for(let i=1;i<history.length;i++)if(history[i].t===history[i-1].t){
      history[i].reason=history[i-1].reason='Conflicting observations';history[i].value=history[i-1].value=null;
    }
  }
  return {people,size,first,normalized,skipped};
}
function rate(a){const d=sum(a.map(p=>p.d));return d>0&&a.every(p=>finite(p.n)&&p.d>0)?100*sum(a.map(p=>p.n))/d:null}
function windowFor(idx,e,q){
  const a=idx.people.get(e.id)||[];
  if(q.timing==='person'){
    const after=a.filter(p=>finite(p.value)),skipped=a.filter(p=>!finite(p.value));
    const y=q.within==='combined'?rate(after):mean(after.map(p=>p.value));
    return {before:[],after,at:after[0]||null,skipped,b:null,y,issue:finite(y)?'':a.length?'No valid values':'No matching performance history',
      gaps:0,partial:false,change:null};
  }
  const t=floor(e.t,idx.first,idx.size);
  const i=lower(a,t),at=a[i]?.t===t?a[i]:null;
  const before=[],after=[],skipped=[];
  const paired=q.timing==='around';
  if(paired){
    for(let j=i-1;j>=0&&before.length<q.before;j--){
      if(finite(a[j].value))before.unshift(a[j]);else skipped.push(a[j]);
    }
    for(let j=i+(at&&!q.include?1:0);j<a.length&&after.length<q.after;j++){
      if(finite(a[j].value))after.push(a[j]);else skipped.push(a[j]);
    }
  }else{
    const target=t+idx.size*Number(q.offset||0),p=a[lower(a,target)];
    if(p?.t===target)(finite(p.value)?after:skipped).push(p);
  }
  const avg=q.within==='combined'?rate:a=>mean(a.map(p=>p.value));
  const b=avg(before),y=avg(after);
  const issue=!a.length?'No matching performance history':paired&&!finite(b)?'No valid baseline':!finite(y)?(paired?'Awaiting valid follow-up':'Missing target period'):
    paired&&(before.length<q.min||after.length<q.min)?'Below minimum weeks':'';
  const gaps=paired?Math.round((t-(before[0]?.t??t)+((after.at(-1)?.t??t)-t))/idx.size)-before.length-after.length+(q.include&&at?1:0):0;
  return {before,after,at,skipped,start:t,b,y,issue,gaps:Math.max(0,gaps),partial:paired&&(before.length<q.before||after.length<q.after),change:issue||!paired?null:y-b};
}
function selectAnchors(events,mode,idx){
  if(mode==='byType'||mode==='phraseRows'){
    const first=new Map();
    for(const e of events)for(const [i,type] of e.match.types.entries()){
      const key=mode==='phraseRows'?first.size:type;
      if(!first.has(key)){
        const hit=e.match.matches?.[i];
        const match=hit?{types:[type],hits:hit.hits,occurrences:hit.occurrences}:{...e.match,types:[type]};
        first.set(key,{...e,match,frequency:0});
      }
      first.get(key).frequency++;
    }
    return [...first.values()];
  }
  if(mode==='all')return events;
  if(mode==='first')return events.slice(0,1);
  if(mode==='last')return events.slice(-1);
  const m=new Map();
  for(const e of events){
    const k=floor(e.t,idx.first,idx.size);
    if(!m.has(k))m.set(k,{...e,frequency:0});m.get(k).frequency++;
  }
  return [...m.values()];
}
async function analyze(q,events,series,pause=async()=>{},controlMember=null){
  const matched=events.filter(e=>e.match),excluded=[],anchors=[],controls=[];
  if(!series.length)return {events,anchors,controls,excluded};
  const primary=series[0];
  if(q.timing!=='person'&&series.some(s=>!finite(s.first)))throw Error('No dated observations for the selected statistic.');
  if(q.controls&&q.timing==='person')throw Error('Choose a date or week to compare with people without a match.');
  if(q.controls&&(!q.complete||!q.start||!q.end))throw Error('Choose exact activity dates and confirm complete activity records before treating anyone as uncoached.');
  const byId=new Map(),reference=[];
  for(const e of matched)bucket(byId,e.id).push(e);
  function add(e,control=false){
    const w=series.map(idx=>windowFor(idx,e,q));
    const a={...e,control,w};
    for(const [i,v] of w.entries())if(v.issue)excluded.push([e.rep,date(e.t),q.stats[i].name,v.issue,...(q.count==='phrases'?[e.match?.types?.[0]||'']:[])]);
    (control?controls:anchors).push(a);
    return a;
  }
  for(const rows of byId.values()){
    rows.sort((a,b)=>a.t-b.t);
    let previous;
    const mode=q.count==='phrases'?(q.grain==='rows'?'phraseRows':'byType'):
      q.grain==='rows'?'all':q.timing==='person'&&q.anchor!=='byType'?'first':q.anchor;
    for(const e of selectAnchors(rows,mode,primary)){
      const a=add(e);
      a.frequency??=rows.length;
      if(q.timing==='person'){if(anchors.length%500===0)await pause();continue}
      const end=a.w[0].after.at(-1)?.t;
      a.other=finite(end)?Math.max(0,lower(rows,end+primary.size)-lower(rows,e.t)-1):0;
      if(previous&&previous.w[0].after.at(-1)?.t>=a.w[0].before[0]?.t)previous.overlap=a.overlap=true;
      previous=a;
      if(!a.w[0].issue)reference.push(e.t);
      if(anchors.length%500===0)await pause();
    }
  }
  // One observed reference time per unexposed person. Require activity coverage
  // and an actual measurement during the reference period.
  if(q.controls&&reference.length){
    reference.sort((a,b)=>a-b);
    let cursor=0;
    for(const id of [...primary.people.keys()].sort()){
      if(byId.has(id))continue;
      const history=primary.people.get(id);
      const t=reference[cursor%reference.length],start=floor(t,primary.first,primary.size);
      const p=history[lower(history,start)];
      const member=controlMember?controlMember(p?.t===start?p:history[0]):p;
      if(controlMember&&!member)continue;
      cursor++;
      if(!p||p.t!==start||!finite(p.value)){excluded.push([history[0].rep,date(t),q.stats[0].name,'No eligible reference period']);continue}
      add({id,rep:p.rep,coach:member.coach,manager:member.manager,t,frequency:0,raw:{},match:{types:[],hits:[]}},true);
      if(cursor%500===0)await pause();
    }
  }
  return {events,anchors,controls,excluded};
}

function correlation(pairs){
  if(pairs.length<3)return null;
  const x=mean(pairs.map(p=>p[0])),y=mean(pairs.map(p=>p[1]));
  let xy=0,xx=0,yy=0;for(const [a,b] of pairs){xy+=(a-x)*(b-y);xx+=(a-x)**2;yy+=(b-y)**2}
  return xx&&yy?xy/Math.sqrt(xx*yy):null;
}
function median(a){if(!a.length)return null;const v=a.slice().sort((a,b)=>a-b);return (v[v.length>>1]+v[(v.length-1)>>1])/2}
function summarize(rows,i,q){
  const valid=rows.filter(e=>!e.w[i].issue),paired=q.timing==='around';
  const reps=group(valid,e=>e.id);
  const units=q.weight==='event'?valid.map(e=>[e]):reps;
  const measurements=units.map(a=>({coach:a[0].coach,x:mean(a.map(e=>e.frequency)),b:mean(a.map(e=>e.w[i].b)),y:mean(a.map(e=>e.w[i].y))}));
  const values=measurements.map(r=>paired?r.y-r.b:r.y);
  let b=mean(measurements.map(p=>p.b)),y=mean(measurements.map(p=>p.y)),value=mean(values);
  if(q.weight==='coach'){
    const coaches=group(measurements,p=>fold(p.coach));
    b=mean(coaches.map(a=>mean(a.map(p=>p.b))));y=mean(coaches.map(a=>mean(a.map(p=>p.y))));
    value=paired&&finite(y)?y-b:y;
  }
  if(q.weight==='combined'||q.weight==='volume'){
    const points=k=>[...new Map(valid.flatMap(e=>e.w[i][k].map(p=>[JSON.stringify([e.id,p.t]),p]))).values()];
    if(q.weight==='combined'){
      b=rate(points('before'));y=rate(points('after'));
    }else{
      const d=reps.map(a=>sum([...new Map(a.flatMap(e=>e.w[i].after.map(p=>[p.t,p.d]))).values()]));
      const weighted=k=>sum(d)>0?sum(measurements.map((m,i)=>m[k]*d[i]))/sum(d):null;
      b=weighted('b');y=weighted('y');
    }
    value=paired&&finite(y)&&finite(b)?y-b:paired?null:y;
  }
  if(q.weight==='median')value=median(values);
  const changes=reps.map(a=>mean(a.map(e=>e.w[i].change)));
  const benefit=q.stats[i].lower?-1:1;
  const pairs=measurements.map((m,j)=>[m.x,values[j]]);
  return {b:paired?b:null,y,value,n:reps.length,used:valid.length,partial:valid.filter(e=>e.w[i].partial).length,
    improved:changes.filter(x=>x*benefit>1e-8).length,declined:changes.filter(x=>x*benefit< -1e-8).length,
    median:median(values),r:correlation(pairs),pairs};
}
function dimensions(e,k){
  const field=k.slice(2);
  switch(k){
    case 'rep':return [e.rep];
    case 'entry':return [(e.rep||'Record')+' · row '+(e.rowNumber??'—')];
    case 'coach':return [e.coach];
    case 'manager':return [e.manager||e.w?.[0].at?.manager];
    case 'assigned':return [e.w?.[0].at?.coach];
    case 'type':return e.match?.types.length?e.match.types:['Other'];
    case 'frequency':return [String(e.frequency??0)];
    case 'week':return [date(e.w?.[0].start??floor(e.t,3*DAY,WEEK))];
    case 'date':return [date(e.t)];
    case 'month':return [date(e.t).slice(0,7)];
    case 'org':return e.org?.length?e.org:['Unassigned'];
    case 'group':return e.groups?.length?e.groups:['Unassigned'];
    case 'overall':return ['Overall'];
    default:return [k.startsWith('s:')?e.w?.[0].at?.raw?.[field]:e.raw[field]];
  }
}
function split(rows,key){
  const map=new Map();
  for(const e of rows)for(const value of new Set(dimensions(e,key).map(x=>String(x??'').trim()||'Unassigned'))){
    const k=fold(value);
    if(!map.has(k))map.set(k,{name:value,rows:[]});
    map.get(k).rows.push(e);
  }
  return [...map.values()];
}
function count(rows,q){
  const a=rows.filter(e=>e.match),ids=new Set(a.map(e=>e.id).filter(Boolean)),coaches=new Set(a.map(e=>fold(e.coach)).filter(Boolean));
  const distinct=fn=>new Set(a.map(fn).filter(Boolean)).size;
  let value=a.length;
  switch(q.count){
    case 'people':value=ids.size;break;
    case 'coaches':value=coaches.size;break;
    case 'distinct':value=distinct(e=>fold(e.raw[q.field]));break;
    case 'hits':value=sum(a.map(e=>e.match.occurrences));break;
    case 'days':value=distinct(e=>date(e.t));break;
    case 'weeks':value=distinct(e=>date(floor(e.t,3*DAY,WEEK)));break;
    case 'percent':value=rows.length?100*a.length/rows.length:null;break;
    case 'last':value=a.reduce((v,e)=>Math.max(v,e.t||0),0);value=value?Math.floor((Date.now()-value)/DAY):null;break;
    case 'sum':case 'average':case 'formula':{const nums=a.map(e=>e.numeric).filter(finite);value=q.count==='sum'&&nums.length?sum(nums):mean(nums);break}
    case 'ratio':{const valid=a.filter(e=>finite(e.n)&&e.d>0);value=valid.length?rate(valid):null;break}
  }
  const eligible=new Set(rows.map(e=>e.id).filter(Boolean)).size;
  return {value,eligible,coverage:eligible?100*ids.size/eligible:null,records:a.length,n:ids.size,coaches:coaches.size,per:ids.size?a.length/ids.size:null};
}
// Save only the per-entity numbers with a run. Changing the comparison or
// the table breakdown can then reuse the snapshot without reopening files.
function variableKey(f){
  return JSON.stringify([f.source,f.field,f.level,f.aggregate,f.personMode,f.personField,f.coachField,f.dateColumn,f.start,f.end]);
}
function variableAccumulator(f){
  const values=new Map(),counts=new Map();
  const start=f.start?Date.parse(f.start):-Infinity,end=f.end?Date.parse(f.end):Infinity;
  function add(row,value){
    if(!finite(value)||((f.start||f.end)&&(!finite(row.t)||row.t<start||row.t>end)))return;
    const key=f.level==='coach'?fold(row.coach):row.id;
    if(!key)return;
    const prev=values.get(key);
    if(f.aggregate==='min')values.set(key,Math.min(prev??Infinity,value));
    else if(f.aggregate==='max')values.set(key,Math.max(prev??-Infinity,value));
    else {
      values.set(key,(prev??0)+value);
      if(f.aggregate==='average')counts.set(key,(counts.get(key)||0)+1);
    }
  }
  function finish(){
    for(const [key,n] of counts)values.set(key,values.get(key)/n);
    return values;
  }
  return {add,finish};
}
function filterVariables(result,rules){
  const tests=rules.map(f=>{
    const values=result.variableValues?.get(variableKey(f));
    if(!values)throw Error('Run research again to calculate '+f.field+' for this filter.');
    return e=>{
      const key=f.level==='coach'?fold(e.coach):e.id;
      return !!key&&numericTest(values.get(key),f.op,f.lo,f.hi);
    };
  });
  const keep=e=>tests.every(test=>test(e));
  return {...result,events:result.events.filter(keep),anchors:result.anchors.filter(keep),controls:result.controls.filter(keep)};
}
// Filter entities, not individual records. Keep the full denominator for a
// qualifying person or coach and keep zero values and unchanged rates.
function visibleResults(result,q){
  if(q.variableFilters?.length)result=filterVariables(result,q.variableFilters);
  if(!q.hideEmptyReps&&!q.hideEmptyCoaches)return result;
  const comparison=q.stats.length>0;
  const person=e=>e.id||fold(e.rep)||e.rowNumber;
  function qualified(e){
    if(comparison)return e.w.some(w=>!w.issue&&finite(w.y)&&(q.timing!=='around'||finite(w.b)));
    if(!e.match||q.reportSource&&e.raw?.['Stats with values']===0)return false;
    switch(q.count){
      case 'average':case 'sum':case 'formula':return finite(e.numeric);
      case 'ratio':return finite(e.n)&&e.d>0;
      case 'distinct':return !!fold(e.raw[q.field]);
      case 'people':return !!e.id;
      case 'coaches':return !!fold(e.coach);
      case 'days':case 'weeks':case 'last':return finite(e.t);
      default:return true;
    }
  }
  function predicate(rows){
    const people=new Set(),coaches=new Set();
    for(const e of rows)if(qualified(e)){
      if(q.hideEmptyReps)people.add(person(e));
      if(q.hideEmptyCoaches)coaches.add(fold(e.coach));
    }
    return e=>(!q.hideEmptyReps||people.has(person(e)))&&(!q.hideEmptyCoaches||coaches.has(fold(e.coach)));
  }
  const keep=predicate(comparison?result.anchors:result.events);
  return {...result,events:result.events.filter(keep),anchors:result.anchors.filter(keep),
    controls:result.controls.filter(predicate(result.controls))};
}
// Test the final breakdown once, then rebuild totals and chart series from
// its underlying records. One activity can belong to several coaching types.
function filterGroups(result,q,accept){
  const paired=q.stats.length>0;
  const sessions=usePhraseVolume(q,q.keys)?new Set():null;
  function selectParts(control){
    const included=new Set(),labels=new Map();
    const multiple=q.keys.map((k,i)=>[k,i]).filter(([k])=>['type','org','group'].includes(k));
    for(const r of table(result,q,q.keys,control,q.showVolume)){
      if(r.depth!==q.keys.length-1||!accept(r))continue;
      if(sessions&&!control)for(const e of r.volumePart)sessions.add(e);
      for(const e of r.part){
        included.add(e);
        if(!multiple.length)continue;
        if(!labels.has(e))labels.set(e,{});
        const keep=labels.get(e);
        for(const [k,i] of multiple)(keep[k]??=new Set()).add(r.path[i]);
      }
    }
    const rows=paired?(control?result.controls:result.anchors):result.events;
    const kept=rows.filter(e=>included.has(e));
    if(!multiple.length)return kept;
    return kept.map(e=>{
      const mask=labels.get(e),copy={...e};
      if(mask.type&&e.match)copy.match={...e.match,types:e.match.types.filter(t=>mask.type.has(t))};
      if(mask.org)copy.org=[...mask.org];
      if(mask.group)copy.groups=[...mask.group];
      return copy;
    });
  }
  const kept=selectParts(false);
  if(!paired)return {...result,events:kept};
  if(sessions)return {...result,anchors:kept,events:result.events.filter(e=>sessions.has(e))};
  const ids=new Set(kept.map(e=>e.id));
  const includedRows=new Set(kept.map(e=>e.rowNumber));
  const allRows=q.grain==='rows'||q.anchor==='all';
  return {...result,anchors:kept,controls:result.controls.length?selectParts(true):[],
    events:result.events.filter(e=>ids.has(e.id)&&(!allRows||includedRows.has(e.rowNumber)))};
}
// Each input is an already scoped anchor. Summarize each phrase independently
// with the study's averaging method, even when a single session matches several.
function phraseScores(part,q,index,volumePart){
  const volumes=new Map();
  for(const e of volumePart||[])for(const type of e.match?.types||[])volumes.set(type,(volumes.get(type)||0)+1);
  const groups=new Map();
  for(const e of part){
    const name=e.match?.types?.[0];
    if(name)bucket(groups,name).push(e);
  }
  return q.phrases.map(item=>{
    const name=phraseTitle(item),rows=groups.get(name);
    const sessions=volumePart?(volumes.get(name)||0):sum((rows||[]).map(e=>e.frequency??1));
    if(!rows)return {value:null,b:null,y:null,sessions,n:0};
    return {...summarize(rows,index,q),sessions};
  });
}
// Scores use the first match per person and phrase. Count each session under
// the coach who actually recorded it, even when the rep later switched teams.
function usePhraseVolume(q,keys){
  return q.showVolume&&q.count==='phrases'&&q.stats.length&&
    keys.every(k=>['rep','coach','overall'].includes(k)||k.startsWith('f:'));
}
function table(result,q,keys,controls=false,withVolume=false){
  const rows=q.stats.length?(controls?result.controls:result.anchors):result.events;
  const out=[];
  const order=q.count==='phrases'&&keys.includes('type')?new Map(q.phrases.map((p,i)=>[phraseTitle(p),i])):null;
  function walk(data,level,path,sessions){
    if(!keys[level])return;
    const parts=split(data,keys[level]);
    let volumes;
    if(sessions){
      volumes=new Map(split(sessions,keys[level]).map(g=>[fold(g.name),g]));
      const scored=new Set(parts.map(g=>fold(g.name)));
      for(const [key,g] of volumes)if(!scored.has(key))parts.push({name:g.name,rows:[]});
    }
    if(order&&keys[level]==='type')parts.sort((a,b)=>order.get(a.name)-order.get(b.name));
    for(const {name,rows:part} of parts){
      const branch=[...path,name],stats=q.stats.map((_,i)=>summarize(part,i,q)),counts=count(part,q);
      const volumePart=volumes?(volumes.get(fold(name))?.rows||[]):undefined;
      out.push({name,part,volumePart,depth:level,path:branch,counts,stats,value:stats.length?stats[0].value:counts.value});
      walk(part,level+1,branch,volumePart);
    }
  }
  walk(rows,0,[],withVolume&&!controls&&usePhraseVolume(q,keys)?result.events:null);
  return out;
}
const api={DAY,WEEK,fold,date,list,matcher,phraseTitle,phraseRules,phraseScores,compile,index,analyze,variableKey,variableAccumulator,visibleResults,filterGroups,numericValue,numericTest,table,mean,rate,correlation,summarize,dimensions,split,count};
if(typeof module==='object')module.exports=api;else root.ResearchImpact=api;
})(globalThis);
