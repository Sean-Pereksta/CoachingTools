/* Research-only Excel and CSV sources. Workbook cells stay in memory and
 * saved questions refer to the file, worksheet and header row by name. */
(function(root){
'use strict';
const books=new Map(),prefix='worksheet:',E=root.ResearchImpact;
let revision=0;
const sheet=src=>String(src||'').startsWith(prefix);
const key=(file,name)=>prefix+encodeURIComponent(file)+'/'+encodeURIComponent(name);
const label=src=>sheet(src)?src.slice(prefix.length).split('/').map(decodeURIComponent).join(' / '):labelSource(src);
const clean=v=>String(v??'').trim();
const titles={
  name:['representative','representative name','rep name','agent name','associate name','employee name','full name','name','agent','rep'],
  user:['username','user name','login','login id','user id','agent login','network id','userid','nt id','lan id','agent username','employee id'],
  coach:['coach','coach name','manager','team','job coach','supervisor','sheet'],
  date:['coaching date','activity date','date','week ending','week beginning','report date','week','interaction date','timestamp'],
  text:['coaching description','notes','comments','description','subject','text']
};
const normalized=s=>E.fold(s).replace(/[^a-z0-9]/g,'');
function exact(headers,candidates){
  const names=new Map(headers.map(h=>[normalized(h),h]));
  for(const name of candidates)if(names.has(normalized(name)))return names.get(normalized(name));
  return '';
}
function find(headers,kind){return exact(headers,titles[kind])}
const username=h=>titles.user.some(t=>normalized(t)===normalized(h))||/username|login/.test(normalized(h));
function columnLetter(n){return XLSX.utils.encode_col(n)}
function headerCells(tab,n){
  const cells=[],used=new Set();
  for(let col=tab.bounds.s.c;col<=tab.bounds.e.c;col++){
    const cell=tab.aoa?{v:cellAt(tab,n-1,col)}:tab.ws[XLSX.utils.encode_cell({r:n-1,c:col})];
    const base=clean(cell?.w??cell?.v)||'Column '+columnLetter(col);
    let h=base.startsWith('_')?'Column '+columnLetter(col)+' '+base:base;
    if(['__proto__','constructor','prototype'].includes(h))h+=' ('+columnLetter(col)+')';
    for(let i=2;used.has(E.fold(h));i++)h=base+' ('+i+')';
    used.add(E.fold(h));cells.push(h);
  }
  return cells;
}
function detectHeader(ws,bounds){
  let best=bounds.s.r,score=0;
  for(let r=best;r<=Math.min(bounds.e.r,bounds.s.r+19);r++){
    let count=0;
    for(let c=bounds.s.c;c<=Math.min(bounds.s.c+40,bounds.e.c);c++){
      const value=ws[XLSX.utils.encode_cell({r,c})]?.v;
      if(clean(value))count+=typeof value==='string'?1:.1;
    }
    if(count>score){best=r;score=count}
    if(count>=2)break;
  }
  return best+1;
}
async function attach(file){
  const buffer=await file.arrayBuffer();
  // Ask the existing worker for worksheet cells, not preformatted row arrays.
  const wb=/\.csv$/i.test(file.name)?XLSX.read(new TextDecoder().decode(buffer),{type:'string',raw:true}):
    await parseAllStarWorkbook(buffer,{allstarSharedFile:{name:file.name,csv:false}},null);
  const next=[];
  for(const name of wb.SheetNames){
    const ws=wb.Sheets[name];if(!ws?.['!ref'])continue;
    const bounds=XLSX.utils.decode_range(ws['!ref']);
    const id=key(file.name,name);
    next.push([id,{id,file:file.name,name,ws,bounds,first:detectHeader(ws,bounds),revision:++revision}]);
  }
  if(!next.length)throw Error(file.name+' has no worksheets with data.');
  for(const [id,tab] of books)if(tab.file===file.name)books.delete(id);
  for(const [id,tab] of next)books.set(id,tab);
  return next.map(([id])=>id);
}
function shareWorkbook(workbook){
  for(const tab of books.values())if(tab.file===workbook.name)books.delete(tab.id);
  for(const sheet of workbook.sheets){
    if(!sheet.rows.length)continue;
    const id=key(workbook.name,sheet.name),aoa=sheet.rows;
    const bounds={s:{r:0,c:0},e:{r:aoa.length-1,c:Math.max(0,sheet.columnCount-1)}};
    const ws=XLSX.utils.aoa_to_sheet(aoa.slice(0,20));
    books.set(id,{id,file:workbook.name,name:sheet.name,aoa,ws,bounds,first:detectHeader(ws,bounds),revision:++revision});
  }
}
function report(name,headers,rows,percentages=[]){
  const file='Report results',id=key(file,name);
  books.set(id,{id,file,name,headers,rows,percentages,fixed:true,bounds:{s:{c:0}},revision:++revision});
  return id;
}
function cellAt(tab,r,c){
  return tab.aoa?tab.aoa[r]?.[c]:tab.ws[XLSX.utils.encode_cell({r,c})]?.v;
}
function acrossFields(tab,n){
  // Names run across the selected row. The leftmost column labels each metric.
  const fields=['Representative'],indices=[];
  for(let r=n;r<=tab.bounds.e.r;r++){
    const name=clean(cellAt(tab,r,tab.bounds.s.c));
    if(!name)continue;
    fields.push(fields.includes(name)?name+' (row '+(r+1)+')':name);
    indices.push(r);
  }
  tab.indices=indices;
  return fields;
}
function info(src,q){
  const tab=books.get(src);
  if(!tab)return null;
  if(tab.fixed)return tab;
  const across=!!q?.across?.[src];
  const n=Number(q?.sheetRows?.[src]||tab.first);
  if(n!==tab.header||across!==tab.across){
    tab.across=across;
    tab.header=n;tab.rows=null;
    tab.headers=Number.isInteger(n)&&n>0&&n<=tab.bounds.e.r+1?(across?acrossFields(tab,n):headerCells(tab,n)):[];
  }
  return tab;
}
async function prepare(src,q,pause){
  const tab=info(src,q);
  if(!tab)throw Error('Attach '+label(src)+' again to use this saved worksheet.');
  if(!tab.headers.length)throw Error('Check the heading row for '+label(src)+'.');
  if(tab.rows)return;
  const rows=[],{bounds,ws,header,headers}=tab;
  if(tab.across){
    for(let c=bounds.s.c+1;c<=bounds.e.c;c++){
      const name=clean(cellAt(tab,header-1,c));if(!name)continue;
      const row=Object.create(null);row.Representative=name;row._riRow=header;
      tab.indices.forEach((r,j)=>{row[headers[j+1]]=cellAt(tab,r,c)});
      rows.push(row);
      if(c%200===0)await pause();
    }
    tab.rows=rows;return;
  }
  // Read only worksheets the question uses. Keep numeric cells numeric.
  for(let r=header;r<=bounds.e.r;r+=750){
    const range={s:{r,c:bounds.s.c},e:{r:Math.min(bounds.e.r,r+749),c:bounds.e.c}};
    const batch=tab.aoa?tab.aoa.slice(r,range.e.r+1):XLSX.utils.sheet_to_json(ws,{header:1,raw:true,range,blankrows:true});
    for(const [offset,values] of batch.entries()){
      if(!values?.some(v=>clean(v)))continue;
      const row=Object.create(null);row._riRow=r+offset+1;
      values.forEach((value,i)=>{
        if(value instanceof Date)value=E.date(Date.UTC(value.getFullYear(),value.getMonth(),value.getDate()));
        row[headers[i]]=value;
      });
      rows.push(row);
    }
    await pause();
  }
  if(tab.header!==header)throw Error('The heading row changed. Run the study again.');
  tab.rows=rows;
}
const rows=src=>sheet(src)?books.get(src)?.rows||[]:getRowsRaw(src);
function mapping(headers){
  return {rep:find(headers,'name')||find(headers,'user'),coach:find(headers,'coach'),date:find(headers,'date'),text:find(headers,'text')};
}
function infer(owner,headers,fields){
  const byName=headers.includes(fields.rep)?fields.rep:find(headers,'name');
  const user=find(headers,'user');
  owner.personMode??=(!byName&&user||username(byName))?'user':'name';
  const preferred=owner.personMode==='user'?user:byName;
  if(owner.personField==null&&preferred)owner.personField=preferred;
  if(owner.coachField==null&&headers.includes(fields.coach))owner.coachField=fields.coach;
}
function personKey(mode,value,resolve){
  const text=clean(value);
  if(!text)return {reason:'Missing person value'};
  if(mode==='user')return {id:'login:'+text.toLowerCase(),name:text};
  return resolve(text);
}
// A lookup table can connect logins to names and optionally restrict the
// population. Ambiguous crosswalks never merge two people's observations.
async function matching(q,pause){
  const visible=allStarGlobalScopeMatcher(),lookup=q.peopleSource,resolve=datedStatsIdentityResolver(q.stats[0]?.source||q.source);
  const directory=new Map(),ambiguous=new Set();
  const allowed=new Set(E.list(q.personFilter).map(E.fold));
  function register(id,person){
    if(!id)return;
    const prior=directory.get(id);
    if(prior&&(prior.id!==person.id||prior.user&&person.user&&prior.user!==person.user)){
      ambiguous.add(id);ambiguous.add(prior.id);ambiguous.add(person.id);
      return;
    }
    if(!prior||person.user)directory.set(id,person);
  }
  if(lookup){
    if(!q.peopleName&&!q.peopleUser)throw Error('Choose the username or representative column on the people sheet.');
    let i=0;
    for(const row of rows(lookup)){
      if(++i%1500===0)await pause();
      const name=clean(row[q.peopleName]),user=clean(row[q.peopleUser]).toLowerCase(),coach=clean(row[q.peopleCoach]);
      if(sheet(lookup)&&!visible({_rep:name,_team:coach}))continue;
      const entry=name?resolve(name):null;
      if(name&&!entry?.id||!name&&!user)continue;
      const person={id:entry?.id||'login:'+user,name:entry?.name||user,user,coach};
      register(entry?.id,person);
      if(user)register('login:'+user,person);
    }
    if(!directory.size)throw Error('No people were found on '+label(lookup)+' in this data view. Check the selected columns.');
  }
  const mixed=q.stats.some(s=>s.personMode!==q.personMode);
  if(mixed&&(!lookup||!q.peopleName||!q.peopleUser))throw Error('One source uses usernames and another uses names. Choose a people sheet with both columns.');
  const aliases=new Map();
  const fieldKey=owner=>JSON.stringify([owner.source,owner.personField]);
  function identify(owner,value,coach){
    const entry=personKey(owner.personMode,value,resolve);
    if(!entry.id)return sheet(owner.source)&&!visible({_rep:'',_team:coach})?{outside:true,reason:'Outside the current MyOne view'}:entry;
    const approved=aliases.size&&owner.personMode==='name'?aliases.get(fieldKey(owner))?.get(entry.id):null;
    const mapped=directory.get(entry.id)||approved;
    if(ambiguous.has(entry.id)||ambiguous.has(mapped?.id))return {reason:'More than one person matches this name or username'};
    if(lookup&&!mapped&&(q.peopleOnly!==false||mixed))return {reason:'Not on the selected people sheet',outside:true};
    const person=mapped||entry;
    if(allowed.size&&![value,person.name,person.user].some(v=>v&&allowed.has(E.fold(v))))return {reason:'Outside selected people',outside:true};
    if(sheet(owner.source)&&!visible({_rep:person.name,_team:coach||person.coach}))return {reason:'Outside the current MyOne view',outside:true};
    return person;
  }
  return {identify,resolve,directory,aliases,fieldKey,ambiguousIds:ambiguous,ambiguous:ambiguous.size,
    get restricted(){return !!lookup||!!allowed.size||aliases.size>0}};
}
root.ResearchInputs={books,sheet,label,info,attach,prepare,shareWorkbook,report,rows,mapping,find,exact,infer,matching,columnLetter};
})(window);
