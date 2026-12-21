/* Permanent, exact coach identity edits. Work is staged and committed once. */
'use strict';
const COACH_IDENTITY_FIELDS=new Set(['team','coach','teamname','coachname','fullteamname','coachassigned','assignedcoach','qacoach','jobcoach','teamlead','leader','supervisor','employeeimmediatesupervisorname','qateam','sourcecoach','coachfullname','csrteamcoach','teamcoach']);
const COACH_IDENTITY_LIST_FIELDS=new Set(['coachNames','includeTeams','excludeTeams','selectedTeams']);
const coachNameManagerUi={root:null,preview:null,token:null,revision:'',catalog:null};
function exactCoachNameKey(value){return String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase();}
function coachIdentityField(key){return COACH_IDENTITY_FIELDS.has(String(key).replace(/[^a-z0-9]/gi,'').toLowerCase());}
function coachRenameRevision(){return [state.versions?.data||0,state.versions?.mappings||0,state.versions?.roster||0,state.versions?.teams||0].join(':');}
function coachRenameHeaders(source){
  const headers=new Set();
  for(const model of state.models||[]){const cfg=model.sourceSettings?.[source];for(const key of ['team','coach','qaTeam','coachField','teamField'])if(cfg?.columns?.[key])headers.add(cfg.columns[key]);}
  const custom=(state.customSources||[]).find(c=>c.sourceKey===source);
  for(const cfg of [custom?.columns,state.data?.[source]?.config])for(const key of ['team','coach','coachField','teamField'])if(cfg?.[key])headers.add(cfg[key]);
  return headers;
}
// One entry per imported file. Monthly projections are derived from their
// original exports, and weekly rows retain the file they were imported from.
function* coachCatalogSteps(token){
  const files=new Map(),all=new Map();
  let scanned=0;
  const file=(source,label,roots,extra={})=>{
    const id=JSON.stringify([source,roots[0].path,extra.week,extra.identity]);
    if(!files.has(id))files.set(id,{id,source,label,roots,names:new Map(),...extra});
    return files.get(id);
  };
  function* index(rows,entry,headers){
    const fields=new Map();
    for(const row of rows||[]){
      if(++scanned%256===0){coachRenameAbort(token);yield;}
      if(!row)continue;
      const target=typeof entry==='function'?entry(row):entry;
      for(const k in row){
        if(!fields.has(k))fields.set(k,coachIdentityField(k)||headers.has(k));
        if(!fields.get(k))continue;
        const name=row[k];
        if(typeof name!=='string'||!name.trim())continue;
        const key=exactCoachNameKey(name);
        if(!target.names.has(key))target.names.set(key,name.trim());
        if(!all.has(key))all.set(key,name.trim());
      }
    }
  }
  const book=source=>state.books?.[source]?[{path:['books',source],source,count:false}]:[];
  for(const [source,d] of Object.entries(state.data||{})){
    if(!d)continue;
    const root=(...parts)=>({path:['data',source,...parts],source,count:true});
    const headers=coachRenameHeaders(source);
    if(source!=='retail'&&source!=='referral'){
      if(!d.rows?.length)continue;
      const title=labelSource(source);
      if(['weeklyRetail','weeklyReferral'].includes(source)){
        const byName=new Map();
        yield* index(d.rows,row=>{
          const week=row._dsFile||'';
          if(!byName.has(week))byName.set(week,file(source,title+' / '+(week||'Unlabeled rows'),[root('rows')],{week}));
          return byName.get(week);
        },headers);
      }else yield* index(d.rows,file(source,[title,d.fileName].filter(Boolean).join(' / '),[root(),...book(source)],{identity:d.fileName}),headers);
      continue;
    }
    const area=source==='retail'?'Retail':'Referral';
    const bundles=[[['monthlyBundle'],d.monthlyBundle,''],...Object.entries(d.monthlyHistory||{}).map(([key,b])=>[['monthlyHistory',key],b,key])];
    for(const [base,bundle,period] of bundles){
      if(!bundle)continue;
      const exports=[['KPI',bundle.opportunity,['opportunity']],...(bundle.wipers||[]).map((w,i)=>['Wipers '+(i+1),w,['wipers',i]])];
      for(const [type,original,parts] of exports){
        if(!original?.rows?.length)continue;
        const label=[area+' '+type,period?'History '+period:'Current',original.name].filter(Boolean).join(' / ');
        const roots=[{...root(...base,...parts),period}];
        if(type==='KPI'||!bundle.opportunity){
          roots.push(root(...base,'allocations'),root(...base,'coachAreas'));
          if(!period)roots.push(root('monthlySelection'));
        }
        yield* index(original.rows,file(source,label,roots,{monthly:true,period,identity:original.id||original.name}),headers);
      }
    }
    const roster=!!(d.rosterFileName&&d.controlRoster?.length);
    if(roster)yield* index(d.controlRoster,file(source,area+' roster / '+d.rosterFileName,[root('controlRoster')],{identity:d.rosterFileName}),headers);
    if(d.monthlyBundle){
      if(d.itac?.length)yield* index(d.itac,file(source,area+' / '+(d.itacSheetName||'ITAC'),[root('itac'),root('itacAoa')]),coachRenameHeaders(source+'_itac'));
      continue;
    }
    const parts=['sv2','wiper','itac','sv2Aoa','wiperAoa','itacAoa','teamTotals',...(roster?[]:['controlRoster'])];
    const legacy=file(source,[area,d.fileName].filter(Boolean).join(' / '),[...parts.map(k=>root(k)),...book(source)],{identity:d.fileName});
    for(const k of ['sv2','wiper','itac','controlRoster']){
      if(k==='controlRoster'&&roster)continue;
      yield* index(d[k],legacy,coachRenameHeaders(source+'_'+k));
    }
    const totals=d.teamTotals;
    if(totals?.rows?.length){
      const mapped=coachRenameHeaders(source+'_team_totals');
      mapped.add(teamTotalsIdentityHeader(totals.headers||[]));
      yield* index(totals.rows,legacy,mapped);
    }
  }
  // A package can contain only the saved dated or non-dated sheet.
  // Derived categories from a regular import are not separate source files.
  for(const [source,part] of [['date','dated'],['nondate','nondated']]){
    const name=state.books?.[source]?.fileName;
    const rows=state.categorized?.[part]?.rows;
    if(!name||!rows?.length)continue;
    const roots=[{path:['categorized',part],source,count:true},...book(source)];
    yield* index(rows,file(source,labelSource(source)+' / '+name,roots,{identity:name}),coachRenameHeaders(source));
  }
  for(const [i,d] of (state.customSources||[]).entries()){
    const source=d.sourceKey,label=[d.displayName||d.name||'Custom',d.fileName].filter(Boolean).join(' / ');
    yield* index(d.rows,file(source,label,[{path:['customSources',i],source,count:true},...book(source)],{identity:d.fileName}),coachRenameHeaders(source));
  }
  const sorted=names=>[...names.values()].sort((a,b)=>a.localeCompare(b));
  for(const [id,f] of files){
    if(!f.names.size)files.delete(id);
    else f.coaches=sorted(f.names);
  }
  return {files,coaches:sorted(all),names:all};
}
// A timer break gives paints, clicks and other queued tasks a turn even on
// browsers that repeatedly prioritize scheduler.yield continuations.
async function runCoachBatches(steps){
  let start=performance.now();
  for(;;){
    const step=steps.next();
    if(step.done)return step.value;
    if(performance.now()-start>=7){await yieldToBrowser();start=performance.now();}
  }
}
async function coachRenameCatalog(token){
  const ui=coachNameManagerUi,revision=coachRenameRevision();
  coachRenameAbort(token);
  if(ui.catalog&&ui.revision===revision&&ui.source?.has(state.data))return ui.catalog;
  const catalog=await runCoachBatches(coachCatalogSteps(token));
  coachRenameAbort(token);
  if(revision!==coachRenameRevision())throw new Error('Reporting data changed. Reopen Rename Coach to refresh the file list.');
  ui.catalog=catalog;ui.revision=revision;ui.source=new WeakSet([state.data]);
  return catalog;
}
function coachRenamePeriod(row,fallback=''){
  for(const key of ['_monthlyPeriod','periodLabel','reportLabel','reportDate','Week','Week Start','Week Ending','Date','_week','_date','_interactionDate','_assignedDate']){
    const v=row?.[key];if(v instanceof Date&&!Number.isNaN(v.getTime()))return v.toISOString().slice(0,10);if(typeof v==='string'&&v.trim())return v.trim();
  }
  return fallback||'Undated';
}
function coachRenameRoots(sources){
  const scope=sources?.length&&!sources.some(s=>['packaged','package','json','all','custom'].includes(s))?new Set(sources):null,roots=[];
  const add=(path,source,count=true)=>{if(!scope||scope.has(source)||scope.has(path[1])||((path[1]==='retail'||path[1]==='referral')&&[...scope].some(s=>s.startsWith(path[1]+'_'))))roots.push({path,source,count});};
  for(const key of Object.keys(state.data||{}))add(['data',key],key);
  for(let i=0;i<(state.customSources||[]).length;i++)add(['customSources',i],state.customSources[i].sourceKey);
  if(!scope){add(['categorized'],'categorized',false);if(state.categorizedFragments)add(['categorizedFragments'],'categorized',false);}
  for(const key of Object.keys(state.books||{})){
    if(!scope||scope.has(key)||[...scope].some(s=>s.startsWith(key+'_'))||key==='packaged')roots.push({path:['books',key],source:key,count:false});
  }
  return roots;
}
function coachPathGet(root,path){return path.reduce((v,k)=>v?.[k],root);}
function coachPathReplace(root,path,value){if(!path.length)return value;const [key,...tail]=path,copy=Array.isArray(root)?root.slice():{...root};copy[key]=coachPathReplace(root?.[key],tail,value);return copy;}
function coachRenameAbort(token){if(token?.cancelled){const e=new Error('Coach name change cancelled. No reporting data was changed.');e.name='AbortError';throw e;}}
async function buildCoachRenamePlan(from,to,options={}){
  const oldName=String(from??'').trim(),newName=String(to??'').trim(),oldKey=exactCoachNameKey(oldName),newKey=exactCoachNameKey(newName);
  if(options.catalog)return coachRenameCatalog(options.token);
  if(!oldKey||!newKey)throw new Error('Choose an existing coach and enter a replacement name.');
  if(oldName===newName)throw new Error('Enter a different coach name.');
  const catalog=options.fileId?await coachRenameCatalog(options.token):null;
  const file=options.fileId?catalog.files.get(options.fileId):null;
  if(options.fileId&&!file)throw new Error('That file is no longer available. Choose a file again.');
  if(file&&!file.names.has(oldKey))throw new Error('That coach is no longer present in this file. Choose a coach from the dropdown.');
  const plan={from:oldName,to:newName,fileId:file?.id||'',label:file?.label||'All files',revision:coachRenameRevision(),records:0,periods:new Set(),coaches:new Set(),datasets:new Set(),replacements:[],processed:0};
  const names=new Map(),memo=new WeakMap();
  let lastYield=Date.now();
  const tick=()=>++plan.processed%1024===0||Date.now()-lastYield>=8;
  const pause=async()=>{
    coachRenameAbort(options.token);
    options.onProgress?.(plan.processed);
    await yieldToBrowser();
    coachRenameAbort(options.token);
    lastYield=Date.now();
  };
  const replacement=value=>exactCoachNameKey(value)===oldKey?newName:value;
  const list=values=>[...new Map(values.map(v=>{const name=replacement(v);return [exactCoachNameKey(name),name];})).values()];
  async function walk(value,ctx,key=''){
    if(!value||typeof value!=='object'||value instanceof Date||value instanceof Map||value instanceof Set)return value;
    if(memo.has(value))return memo.get(value);
    if(tick())await pause();
    if(key==='coachAreas'){
      const old=window.CoachToolsMonthly.key(oldName),target=window.CoachToolsMonthly.key(newName);
      if(!(old in value)||old===target)return value;
      const copy={...value};
      if(!(target in copy))copy[target]=copy[old];
      delete copy[old];
      return copy;
    }
    if(Array.isArray(value)){
      if(COACH_IDENTITY_LIST_FIELDS.has(key))return list(value);
      if(key==='monthlySelection')return value.map(pair=>Array.isArray(pair)?[pair[0],replacement(pair[1])]:pair);
      const isAoa=/aoa/i.test(key)||ctx.aoa;
      if(isAoa&&value.some(Array.isArray)){
        const mapping=key==='aoa'?ctx.mapping:null;
        let columns=Number.isInteger(mapping?.coach)?[mapping.coach]:[],next=value;
        for(let i=0;i<value.length;i++){
          const row=value[i];if(!Array.isArray(row))continue;
          if(tick())await pause();
          if(mapping&&i<mapping.headerRows)continue;
          if(!mapping&&!columns.length&&i<30){const found=row.flatMap((h,j)=>coachIdentityField(h)||ctx.headers.has(h)||(/(?:appt|kpi) summary|team totals/i.test(ctx.sheetName||'')&&/^(?:name|user)$/i.test(String(h).trim()))?[j]:[]);if(found.length){columns=found;continue;}}
          let changed;
          for(const col of columns){const v=row[col];if(typeof v==='string'&&exactCoachNameKey(v)===oldKey){changed=changed||row.slice();changed[col]=newName;}}
          if(changed){if(next===value)next=value.slice();next[i]=changed;}
        }
        memo.set(value,next);return next;
      }
      let next=value;memo.set(value,value);
      const rowContext={...ctx,row:true,count:ctx.count&&['rows','sv2','wiper','itac','controlRoster'].includes(key)};
      for(let i=0;i<value.length;i++){
        if(key==='rows'&&file?.week!==undefined&&(value[i]?._dsFile||'')!==file.week){if(tick())await pause();continue;}
        const v=await walk(value[i],Array.isArray(value[i])?ctx:rowContext,key);
        if(v!==value[i]){if(next===value)next=value.slice();next[i]=v;}
      }
      memo.set(value,next);return next;
    }
    let next=value,identityMatched=false;
    const write=(k,v)=>{if(v===value[k])return;if(next===value)next={...value};next[k]=v;};
    const originalIdentity=value._team||value.coach||value.Coach||value.team||value.Team||'';
    for(const field of Object.keys(value)){
      const v=value[field];
      if(!v||typeof v!=='string'&&typeof v!=='object')continue;
      // The monthly adapter rebuilds these from the original files below.
      if(value.monthlyBundle&&(['sv2','wiper','teamTotals','sv2Aoa','wiperAoa'].includes(field)||field==='controlRoster'&&!value.rosterFileName))continue;
      if(field.startsWith('_coachRename')||['rowsByTeamKey','rowsByCoachAliasKey','diagnostics','canonical'].includes(field))continue;
      if(!ctx.fields.has(field))ctx.fields.set(field,coachIdentityField(field)||ctx.headers.has(field));
      const identity=ctx.fields.get(field)||(ctx.teamTotals&&field===ctx.identityHeader);
      if(identity&&typeof v==='string'&&v.trim()){
        const identityKey=exactCoachNameKey(v);
        if(ctx.row)names.set(identityKey,v.trim());
        if(identityKey===oldKey&&v!==newName){identityMatched=true;write(field,newName);}
      }else if(field==='repId'&&typeof v==='string'&&(/^(op|wiper)\|/.test(v)||v.split('|').length===4)){
        const parts=v.split('|');if(parts[1]===(window.CoachToolsMonthly?.key(oldName)||oldKey)){parts[1]=window.CoachToolsMonthly?.key(newName)||newKey;write(field,parts.join('|'));}
      }else if(['_teamKey','teamKey','_qaTeamKey','_coachKey','coachKey'].includes(field)&&typeof v==='string'){
        const associated=field==='_qaTeamKey'?value._qaTeam:originalIdentity;
        if(exactCoachNameKey(associated)===oldKey&&(v===(typeof coachNameKey==='function'?coachNameKey(oldName):oldKey)||exactCoachNameKey(v)===oldKey))write(field,typeof coachNameKey==='function'?coachNameKey(newName):newKey);
      }else if(v&&typeof v==='object'){
        let child={...ctx,row:false};
        if(field==='aoa'&&value.mapping)child.mapping=value.mapping;
        if(field==='controlRoster'&&!file&&!value.rosterFileName)child.count=false;
        if(field==='monthlyHistory')child.history=true;
        if(ctx.history&&!ctx.period)child.period=field;
        if(field==='teamTotals'){child.teamTotals=true;child.identityHeader=typeof teamTotalsIdentityHeader==='function'?teamTotalsIdentityHeader(v.headers||[]):'';}
        if(field==='aoaBySheet')child.aoa=true;else if(ctx.aoa)child.sheetName=field;
        if(field==='rows'&&ctx.history)child.count=true;
        write(field,await walk(v,child,field));
      }
    }
    if(identityMatched&&ctx.row&&ctx.count){plan.records++;plan.periods.add(coachRenamePeriod(value,ctx.period));plan.datasets.add(ctx.source);}
    // Mark both existing populations, so later corrected uploads can be distinguished
    // from the independent contributions that were intentionally combined.
    if(value.coach&&value.row&&(value.segments||value.accepted)&&[oldKey,newKey].includes(exactCoachNameKey(value.coach)))write('_coachRenameIdentity',value._coachRenameIdentity||value.coach);
    if(identityMatched){
      // Keep original contribution identity when two coach populations are joined.
      // It is provenance, never a display alias; public coach columns are changed.

      if(ctx.teamTotals&&ctx.row)write('_coachRenameOrigin',value._coachRenameOrigin||originalIdentity);
      if(next._teamKey!==undefined)write('_teamKey',typeof coachNameKey==='function'?coachNameKey(newName):newKey);
    }
    memo.set(value,next);return next;
  }
  for(const root of file?.roots||coachRenameRoots(options.sources)){
    coachRenameAbort(options.token);
    if(root.path[0]==='books'&&!options.sources?.length&&typeof ensureSheetLoaded==='function')for(const sheet of state.books[root.path[1]]?.sheetNames||[]){coachRenameAbort(options.token);await ensureSheetLoaded(root.path[1],sheet);}
    const value=coachPathGet(state,root.path),headers=coachRenameHeaders(root.source);
    if(root.source==='retail'||root.source==='referral')for(const suffix of ['sv2','wiper','itac','team_totals'])for(const h of coachRenameHeaders(root.source+'_'+suffix))headers.add(h);
    const key=String(root.path.at(-1));
    const ctx={source:root.source,count:root.count,headers,fields:new Map(),row:false,period:root.period};
    if(key==='teamTotals'){ctx.teamTotals=true;ctx.identityHeader=teamTotalsIdentityHeader(value?.headers||[]);}
    const next=await walk(value,ctx,key);
    if(next!==value)plan.replacements.push({path:root.path,before:value,after:next});
  }
  plan.coaches=[...names.values()].sort((a,b)=>a.localeCompare(b));plan.targetExists=(catalog?.names||names).has(newKey)&&newKey!==oldKey;plan.periods=[...plan.periods].sort();plan.datasets=[...plan.datasets];
  plan.unavailableMergedRates=[];
  if(plan.targetExists&&typeof mergedCoachTeamTotalsRows==='function')for(const item of plan.replacements){if(item.path[0]!=='data'||!['retail','referral'].includes(item.path[1]))continue;const ds=item.path.at(-1)==='teamTotals'?item.after:item.after?.teamTotals;if(!ds?.rows)continue;for(const row of mergedCoachTeamTotalsRows(ds.rows,ds.headers||[]))for(const field of row._coachMergeUnavailable||[])plan.unavailableMergedRates.push(item.path[1]+': '+field);}
  if(!names.has(oldKey))throw new Error('That coach is no longer present. Refresh the coach list and try again.');
  plan.archiveOnly=!!file?.period;
  plan.cacheRevision=state.importCache?.revision;
  if(file&&!plan.records)throw new Error('No matching coach records in this file. Choose a different name.');
  await prepareCoachMonthlyChanges(plan,file,options.token);
  coachRenameAbort(options.token);
  return plan;
}
function coachRenameReferences(value,from,to){
  if(!value||typeof value!=='object')return value;
  if(Array.isArray(value))return value.map(v=>coachRenameReferences(v,from,to));
  let next=value;const replace=v=>exactCoachNameKey(v)===exactCoachNameKey(from)?to:v;
  for(const [key,v] of Object.entries(value)){
    if(key==='renderedResult')continue;
    let result=v;
    if(COACH_IDENTITY_LIST_FIELDS.has(key)&&Array.isArray(v))result=[...new Set(v.map(replace))];
    else if((coachIdentityField(key)||key==='activeTeam')&&typeof v==='string')result=replace(v);
    else if(key==='value'&&coachIdentityField(value.column||value.field)&&typeof v==='string'&&['equals','eq','is','not_equals','neq',''].includes(value.operator||value.op||''))result=replace(v);
    else if(v&&typeof v==='object')result=coachRenameReferences(v,from,to);
    if(result!==v){if(next===value)next={...value};next[key]=result;}
  }
  return next;
}
function coachRenameMarkDirty(plan){
  const changedSources=new Set();
  for(const {path} of plan.replacements){
    if(path[0]==='books')markBookCacheDirty(path[1],'Coach renamed');
    if(path[0]==='data'){
      if(plan.archiveOnly){markImportCacheDirty('source',path[1]+':metadata','Historical coach name changed');continue;}
      if(path[1]==='retail'||path[1]==='referral')for(const suffix of ['sv2','wiper','itac','team_totals'])changedSources.add(path[1]+'_'+suffix);else changedSources.add(path[1]);
      if(path[1]==='retail')markRetailPersistenceDirty('Coach renamed');else if(path[1]==='referral')markReferralPersistenceDirty('Coach renamed');else markImportCacheDirty('source',path[1],'Coach renamed');
    }
    if(path[0]==='customSources'){changedSources.add(state.customSources[path[1]].sourceKey);markImportCacheDirty('source',state.customSources[path[1]].sourceKey,'Coach renamed');markImportCacheDirty('misc','customSources','Coach renamed');}
    if(path[0]==='categorized'||path[0]==='categorizedFragments'){changedSources.add('nondate');changedSources.add('date');markImportCacheDirty('misc','categorized','Coach renamed');}
  }
  for(const source of changedSources){const previous=state.sourceMeta?.[source]||{};state.sourceMeta={...state.sourceMeta,[source]:{...previous,sourceVersion:Number(previous.sourceVersion||previous.version||0)+1,version:Number(previous.version||0)+1}};}
  if(changedSources.size)markImportCacheDirty('misc','sourceMeta','Coach name index revision');
  return [...changedSources];
}
// Rebuild the derived rows while the change is still a draft. A single-file
// correction must never rewrite its sibling exports or create a new history entry.
async function prepareCoachMonthlyChanges(plan,file,token){
  for(const area of ['retail','referral']){
    const current=state.data[area];
    if(!current?.monthlyBundle||file&&(!file.monthly||file.period))continue;
    const changes=plan.replacements.filter(r=>r.path[0]==='data'&&r.path[1]===area);
    if(!changes.length)continue;
    let next=current;
    for(const item of changes)next=coachPathReplace(next,item.path.slice(2),item.after);
    if(next.monthlyBundle===current.monthlyBundle)continue;
    const draft={[area]:next};
    await restoreMonthlyBundles(draft,()=>!token?.cancelled);
    if(next.rosterFileName)draft[area].controlRoster=next.controlRoster;
    plan.replacements=plan.replacements.filter(r=>!changes.includes(r));
    plan.replacements.push({path:['data',area],before:current,after:draft[area]});
    const book=state.books?.[area];
    if(book){
      const update=plan.replacements.find(r=>r.path[0]==='books'&&r.path[1]===area);
      const base=update?.after||book;
      const after={...base,aoaBySheet:{...base.aoaBySheet,'Monthly Opportunity':draft[area].sv2Aoa,'Monthly Wipers':draft[area].wiperAoa}};
      if(update)update.after=after;
      else plan.replacements.push({path:['books',area],before:book,after});
    }
  }
}
function validateCoachPreview(plan,from,to,options){
  if(plan.from!==from.trim()||plan.to!==to.trim()||plan.fileId!==(options.fileId||'')||
    plan.revision!==coachRenameRevision()||plan.replacements.some(r=>coachPathGet(state,r.path)!==r.before)){
    throw new Error('Reporting data or the selection changed. Preview the name change again.');
  }
}
function applyCoachRenamePlan(plan){
  for(const replacement of plan.replacements)state[replacement.path[0]]=coachPathReplace(state[replacement.path[0]],replacement.path.slice(1),replacement.after);
  return coachRenameMarkDirty(plan);
}
function normalizeRememberedCoachName(name){
  let result=String(name??''),seen=new Set();
  const map=new Map((state.coachNameCorrections||[]).map(r=>[exactCoachNameKey(r.from),r.to]));
  while(map.has(exactCoachNameKey(result))&&!seen.has(exactCoachNameKey(result))){seen.add(exactCoachNameKey(result));result=map.get(exactCoachNameKey(result));}
  return result;
}
async function applyRememberedCoachCorrections(options={}){
  if(!(state.coachNameCorrections||[]).length)return 0;
  let count=0;
  for(const rule of state.coachNameCorrections){const to=normalizeRememberedCoachName(rule.from);if(to===rule.from)continue;
    try{const plan=await buildCoachRenamePlan(rule.from,to,options);applyCoachRenamePlan(plan);count+=plan.records;}catch(error){if(!/no longer present/.test(error.message))throw error;}
  }
  return count;
}
async function renameCoachPermanently(from,to,options={}){
  if(state.activeImportJob||state.coachRenameActive||state.reportingDataClearing||state.centralSyncStageActive||state.importCacheLoading||state.startup?.running)throw new Error('Wait for the current data operation to finish.');
  const token=options.token||{};state.coachRenameActive=token;
  const controls=[...document.querySelectorAll('#importModal input, #importModal select, #importModal button')].filter(node=>!node.hasAttribute('data-coach-cancel')&&!node.dataset.close),disabled=controls.map(node=>[node,node.disabled]);controls.forEach(node=>node.disabled=true);
  let stage,extras,committed=false;
  try{
    if(options.preview){
      validateCoachPreview(options.preview,from,to,options);
      if(options.preview.cacheRevision!==state.importCache?.revision)throw new Error('Stored data changed. Preview the name change again.');
    }
    if(state.importCacheSavePromise)await state.importCacheSavePromise;
    if(state.importCacheSaveTimer){clearTimeout(state.importCacheSaveTimer);state.importCacheSaveTimer=null;}
    if(typeof importCacheHasDirty==='function'&&importCacheHasDirty()&&!await saveImportedDataToIndexedDB('Before coach rename',{silent:true,dirtyOnly:true,noCompaction:true,noRender:true,deferIndexes:true,noRetry:true,coachRename:true}))throw new Error('Existing changes could not be saved. Try again.');
    const plan=options.preview||await buildCoachRenamePlan(from,to,{token,fileId:options.fileId,onProgress:options.onProgress});
    validateCoachPreview(plan,from,to,options);
    if(plan.targetExists&&!options.confirmMerge)throw new Error('The target coach already exists. Confirm combining their reporting records.');
    coachRenameAbort(token);
    stage=beginAllStarCentralStage();extras={customSources:state.customSources,coachNameCorrections:state.coachNameCorrections,orgs:state.orgs,researchItems:state.researchItems,activeTeam:state.activeTeam,coachRenameReferences:state.coachRenameReferences,repAliases:state.repAliases,quarantinedRepAliases:state.quarantinedRepAliases};
    const sources=applyCoachRenamePlan(plan);
    if(!plan.fileId){
      state.orgs=coachRenameReferences(state.orgs,plan.from,plan.to);state.researchItems=coachRenameReferences(state.researchItems,plan.from,plan.to);state.models=coachRenameReferences(state.models,plan.from,plan.to);
      state.repAliases=new Map([...(state.repAliases||new Map())].map(([key,value])=>[key,coachRenameReferences(value,plan.from,plan.to)]));state.quarantinedRepAliases=coachRenameReferences(state.quarantinedRepAliases,plan.from,plan.to);markImportCacheDirty('misc','aliases','Coach renamed');
      state.selectedTeams=new Set([...state.selectedTeams||[]].map(n=>exactCoachNameKey(n)===exactCoachNameKey(plan.from)?plan.to:n));
      if(exactCoachNameKey(state.activeTeam)===exactCoachNameKey(plan.from))state.activeTeam=plan.to;
      state.coachNameCorrections=(state.coachNameCorrections||[]).filter(r=>exactCoachNameKey(r.from)!==exactCoachNameKey(plan.to)).map(r=>({...r,to:exactCoachNameKey(r.to)===exactCoachNameKey(plan.from)?plan.to:r.to}));
      if(options.remember){state.coachNameCorrections=state.coachNameCorrections.filter(r=>exactCoachNameKey(r.from)!==exactCoachNameKey(plan.from));state.coachNameCorrections.push({from:plan.from,to:plan.to});}
      markImportCacheDirty('misc','coachNameCorrections','Coach renamed');
      // The reference snapshot shares the reporting transaction, allowing recovery
      // even if localStorage settings cannot be updated after the commit.
      const runSettings={...coachRenameReferences(JSON.parse(localStorage.getItem(RUN_SETTINGS_KEY)||'{}'),plan.from,plan.to),selectedTeams:[...state.selectedTeams]};
      const runPresets=typeof loadRunPresets==='function'?coachRenameReferences(loadRunPresets(),plan.from,plan.to):[];
      state.coachRenameReferences={id:id(),runSettings,runPresets,models:state.models,orgs:state.orgs,researchItems:state.researchItems,selectedTeams:[...state.selectedTeams],activeTeam:state.activeTeam,pendingSavedReports:[...(state.coachRenameReferences?.pendingSavedReports||[]),{id:id(),from:plan.from,to:plan.to,merge:plan.targetExists}]};
      markImportCacheDirty('misc','coachRenameReferences','Coach renamed');
    }else if(sources.some(categorizationSourceAffects)){
      markCategorizationNeeded('Coach name changed in '+plan.label,sources);
    }
    markDataIndexDirty('Coach team name changed',{identityChanged:true});
    for(const area of ['retail','referral'])if(sources.includes(area+'_team_totals')&&state.data[area]?.teamTotals)markTeamTotalsRowsChanged(state.data[area].teamTotals={...state.data[area].teamTotals});
    coachRenameAbort(token);options.onSaving?.();
    const saved=await saveImportedDataToIndexedDB('Permanent coach rename',{importJob:{id:id(),coachRename:true,normalized:plan.records,categoryProgress:options.onBatch},silent:true,dirtyOnly:true,noCompaction:true,noRender:true,deferIndexes:true,noRetry:true,coachRename:true});
    if(!saved)throw new Error(state.importCache.lastError||'The name change could not be saved.');
    committed=true;
    if(!plan.fileId){
      const {runSettings,runPresets}=state.coachRenameReferences;
      try{localStorage.setItem(ORG_BUILDER_KEY,JSON.stringify(state.orgs));localStorage.setItem(MODEL_KEY,JSON.stringify(state.models));persistResearchItemsToLocalStorage();localStorage.setItem(RUN_SETTINGS_KEY,JSON.stringify(runSettings));if(typeof ALLSTAR_PRESET_KEY!=='undefined')localStorage.setItem(ALLSTAR_PRESET_KEY,JSON.stringify(runPresets));localStorage.setItem('allStarCoachRenameApplied.v1',state.coachRenameReferences.id);}catch(error){console.warn('Coach rename saved; settings will recover from the reporting transaction.',error);}
      if(typeof renameCoachSavedReports==='function'){
        try{
          const pending=[...(state.coachRenameReferences.pendingSavedReports||[])];
          for(const entry of pending){const changed=await renameCoachSavedReports(entry.from,entry.to,{merge:entry.merge});if(changed===false)throw new Error('Saved report updates are pending.');state.coachRenameReferences={...state.coachRenameReferences,pendingSavedReports:state.coachRenameReferences.pendingSavedReports.filter(r=>r.id!==entry.id)};}
          markImportCacheDirty('misc','coachRenameReferences','Coach saved reports updated');
          if(!await saveImportedDataToIndexedDB('Coach saved report journal',{silent:true,dirtyOnly:true,noCompaction:true,noRender:true,deferIndexes:true,noRetry:true,coachRename:true}))throw new Error('Saved report journal will be checked on reload.');
        }catch(error){plan.savedReportsPending=true;console.warn('Coach rename saved; historical report update will retry on reload.',error);}
      }
    }
    state.qualtricsCoreBuildToken=id();state.qualtricsCoreConnectedSignature='';state.qualtricsCorePendingSignature='';
    coachNameManagerUi.catalog=null;coachNameManagerUi.source=null;
    if(typeof invalidateAllStarRenderedData==='function')try{await invalidateAllStarRenderedData('Coach renamed');}catch(error){console.warn('Coach rename committed; derived report refresh needs retry.',error);}
    if(!plan.fileId)window.AllStarWorkspaceNavigation?.renameCoach?.(plan.from,plan.to);
    if(!plan.archiveOnly){
      try{
        const selected=state.selectedTeams;
        const rows=await runCoachBatches(rebuildTeamSteps({mutateRows:false}));
        if(selected?.size)state.selectedTeams=selected;
        state.teamIndexCache=await runCoachBatches(compactTeamSteps('Coach rename',{mutateRows:false},rows));
      }catch(error){console.warn('Coach name saved. Team list needs to be refreshed.',error);}
    }
    for(const refresh of [typeof renderTeamSelect==='function'&&renderTeamSelect,typeof renderCategorizedSummary==='function'&&renderCategorizedSummary,typeof setStatus==='function'&&setStatus])if(refresh)try{refresh();}catch(error){console.warn('Coach rename display refresh',error);}
    return plan;
  }catch(error){if(!committed){stage?.rollback();if(extras)Object.assign(state,extras);}throw error;}
  finally{state.coachRenameActive=null;disabled.forEach(([node,value])=>node.disabled=value);}
}
// Search is forgiving. Only an exact, normalized identity can be committed.
function coachSearchKey(text){
  return exactCoachNameKey(text).normalize('NFD').replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
function coachNamePicker(root,field,label,placeholder,onChange){
  const box=root.querySelector('[data-picker="'+field+'"]');
  const input=document.createElement('input'),list=document.createElement('div');
  const title=document.createElement('label'),toggle=document.createElement('button');
  title.textContent=label;title.htmlFor=input.id='coach-rename-'+field;
  list.id=input.id+'-list';list.className='coachOptions';list.hidden=true;
  list.setAttribute('role','listbox');list.setAttribute('aria-label',label);
  input.type='text';input.placeholder=placeholder;input.autocomplete='off';
  input.setAttribute('data-coach-'+field,'');input.setAttribute('role','combobox');
  input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls',list.id);
  input.setAttribute('aria-expanded','false');
  toggle.type='button';toggle.textContent='\u25be';toggle.tabIndex=-1;
  toggle.setAttribute('aria-label','Show choices for '+label);toggle.setAttribute('aria-controls',list.id);
  const line=document.createElement('div');line.className='coachInput';line.append(input,toggle,list);box.append(title,line);
  let entries=[],active=-1,choices=[];
  const close=()=>{
    list.hidden=true;active=-1;input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
  };
  const choose=i=>{
    if(!choices[i])return;
    input.value=choices[i].name;close();onChange();
  };
  const show=(all=false)=>{
    if(input.disabled)return;
    const words=all?[]:coachSearchKey(input.value).split(' ').filter(Boolean);
    choices=[];
    for(const entry of entries){
      if(words.every(part=>entry.search.includes(part)))choices.push(entry);
      if(choices.length>=40)break;
    }
    active=-1;input.removeAttribute('aria-activedescendant');
    const items=choices.map(({name},i)=>{
      const option=document.createElement('div');option.id=list.id+'-'+i;
      option.setAttribute('role','option');option.setAttribute('aria-selected','false');
      option.textContent=name;option.onclick=()=>choose(i);
      return option;
    });
    list.replaceChildren(...items);
    if(!choices.length)list.textContent=field==='from'?'No matches in this selection.':'New name. Type it as it should appear.';
    list.hidden=false;list.scrollTop=0;input.setAttribute('aria-expanded','true');
  };
  list.onmousedown=toggle.onmousedown=e=>e.preventDefault();
  toggle.onclick=()=>{if(list.hidden){input.focus();show(true);}else close();};
  input.onfocus=()=>show();
  input.onclick=()=>{if(list.hidden)show();};
  input.oninput=()=>{onChange();show();};
  input.onblur=close;
  input.onkeydown=e=>{
    if(e.key==='Escape'&&!list.hidden){e.preventDefault();e.stopPropagation();close();return;}
    if(e.key==='Enter'&&!list.hidden&&choices.length&&(active>=0||field==='from'&&choices.length===1)){
      e.preventDefault();choose(Math.max(active,0));return;
    }
    if(!['ArrowDown','ArrowUp'].includes(e.key))return;
    e.preventDefault();
    if(list.hidden)show();
    if(!choices.length)return;
    list.children[active]?.setAttribute('aria-selected','false');
    active=e.key==='ArrowDown'?(active+1)%choices.length:(active<=0?choices.length:active)-1;
    const option=list.children[active];
    option.setAttribute('aria-selected','true');input.setAttribute('aria-activedescendant',option.id);
    option.scrollIntoView?.({block:'nearest'});
  };
  return {input,close,setNames(names){
    close();entries=names.map(name=>({name,search:coachSearchKey(name)}));
    if(document.activeElement===input)show();
  },disable(value){input.disabled=toggle.disabled=value;if(value)close();}};
}
function renderCoachCorrectionRules(root,status){
  const rules=root.querySelector('[data-coach-rules]');rules.replaceChildren();
  for(const rule of state.coachNameCorrections||[]){
    const line=document.createElement('div'),remove=document.createElement('button');
    line.textContent=rule.from+' \u2192 '+rule.to+' ';
    remove.type='button';remove.className='smallBtn';remove.textContent='Forget correction';
    remove.onclick=async()=>{
      if(state.coachRenameActive||state.activeImportJob||state.reportingDataClearing){
        status.textContent='Wait for the current data operation to finish.';return;
      }
      const previous=state.coachNameCorrections;
      state.coachNameCorrections=previous.filter(r=>r!==rule);
      markImportCacheDirty('misc','coachNameCorrections','Forget coach correction');
      if(!await saveImportedDataToIndexedDB('Forget coach correction',{silent:true,dirtyOnly:true,noRender:true,deferIndexes:true,noRetry:true})){
        state.coachNameCorrections=previous;status.textContent='The correction could not be removed. Try again.';
      }else refreshCoachNameManager();
    };
    line.append(remove);rules.append(line);
  }
}
function refreshCoachNameManager(){
  coachNameManagerUi.catalog=null;coachNameManagerUi.source=null;
  return coachNameManagerUi.refresh?.();
}
function mountCoachNameManager(container){
  const root=typeof container==='string'?document.getElementById(container):container;
  if(!root||root.dataset.coachNamesMounted)return;
  const ui=coachNameManagerUi;
  root.dataset.coachNamesMounted='true';ui.root=root;
  root.innerHTML=`<details><summary><strong>Rename Coach</strong></summary>
    <p class="hint">Correct a coach name in Allstar. Original files on your computer stay unchanged.</p>
    <label class="field">Apply to<select data-coach-scope><option value="">All files</option></select></label>
    <p class="hint" data-coach-impact></p>
    <div class="grid2"><div class="field" data-picker="from"></div><div class="field" data-picker="to"></div></div>
    <label class="checkItem"><input type="checkbox" data-coach-remember>Remember this correction for future uploads</label>
    <div class="row"><button type="button" class="dark" data-coach-preview>Preview changes</button>
      <button type="button" class="green" data-coach-apply disabled>Apply name change</button>
      <button type="button" class="gray" data-coach-cancel hidden>Cancel</button></div>
    <p data-coach-status role="status" aria-live="polite">Expand to load coach names.</p>
    <div data-coach-rules></div></details>`;
  const get=name=>root.querySelector('[data-coach-'+name+']');
  const details=root.querySelector('details'),status=get('status'),scope=get('scope'),remember=get('remember');
  const preview=get('preview'),apply=get('apply'),cancel=get('cancel');
  const reset=()=>{ui.preview=null;apply.disabled=true;};
  const changed=()=>{
    reset();
    status.textContent='Preview the exact name change before applying it.';
  };
  const from=coachNamePicker(root,'from','Current coach','Search by first or last name',changed);
  const to=coachNamePicker(root,'to','Change name to','Type a new name or select a coach',changed);
  const busy=value=>{
    from.disable(value);to.disable(value);
    scope.disabled=remember.disabled=preview.disabled=value;
    cancel.hidden=!value;
    if(value)reset();
  };
  const selectFile=()=>{
    reset();
    const file=ui.catalog.files.get(scope.value);
    const names=file?.coaches||ui.catalog.coaches;
    from.setNames(names);
    if(file&&!file.names.has(exactCoachNameKey(from.input.value)))from.input.value='';
    remember.parentElement.hidden=get('rules').hidden=!!file;
    if(file)remember.checked=false;
    get('impact').textContent=file
      ?'Only this stored file will change. KPI determines team assignments. Saved reports and organization settings stay unchanged.'
      :'Includes current and historical files, saved reports, and organization settings.';
    status.textContent=names.length+' coaches available. '+(names.length?'Search or open the dropdown to choose a coach.':'Import a file with coach names to begin.');
  };
  scope.onchange=selectFile;
  ui.refresh=async(message='')=>{
    if(!details.open||ui.token)return;
    const token=ui.token={};
    busy(true);status.textContent='Loading coach names…';
    try{
      const catalog=await coachRenameCatalog(token);
      const previous=scope.value;
      const option=(value,text)=>{
        const item=document.createElement('option');item.value=value;item.textContent=text;return item;
      };
      const files=[...catalog.files.values()].sort((a,b)=>a.label.localeCompare(b.label));
      scope.replaceChildren(option('','All files'),...files.map(f=>option(f.id,f.label)));
      const missing=previous&&!catalog.files.has(previous);
      scope.value=missing?'':previous;
      if(missing)from.input.value=to.input.value='';
      to.setNames(catalog.coaches);selectFile();renderCoachCorrectionRules(root,status);
      if(missing)status.textContent='The previous file is no longer available. Choose a file and coach again.';
      if(message)status.textContent=message;
    }catch(error){status.textContent=message||error.message;}
    finally{busy(false);ui.token=null;}
  };
  root.addEventListener('focusin',()=>{
    if(details.open&&!ui.token&&(!ui.catalog||ui.revision!==coachRenameRevision()||!ui.source?.has(state.data)))ui.refresh();
  });
  details.ontoggle=()=>{
    if(details.open)ui.refresh();
    else{from.close();to.close();reset();if(ui.token&&!cancel.hidden)ui.token.cancelled=true;}
  };
  cancel.onclick=()=>{if(ui.token)ui.token.cancelled=true;};
  const merge=plan=>plan.targetExists?' The target coach already exists. Matching records will be grouped under '+plan.to+'. Original records are retained.':'';
  const rates=plan=>plan.unavailableMergedRates.length?' Rates without counts will be unavailable. '+plan.unavailableMergedRates.join(', ')+'.':'';
  preview.onclick=async()=>{
    const token=ui.token={};
    busy(true);status.textContent='Checking coach names…';
    try{
      const fileId=scope.value;
      const plan=await buildCoachRenamePlan(from.input.value,to.input.value,{token,fileId,onProgress:n=>{
        status.textContent='Checking records… '+n.toLocaleString()+' items reviewed.';
      }});
      validateCoachPreview(plan,from.input.value,to.input.value,{fileId});
      ui.preview=plan;
      const records=plan.records===1?'1 reporting record':plan.records.toLocaleString()+' reporting records';
      const periods=plan.periods.length>1?' across '+plan.periods.length+' reporting periods':'';
      status.textContent=plan.label+' — '+records+periods+' will change.'+merge(plan)+rates(plan);
      apply.disabled=false;
    }catch(error){status.textContent=error.message;}
    finally{busy(false);ui.token=null;}
  };
  apply.onclick=async()=>{
    const plan=ui.preview;
    if(!plan)return;
    const fileId=scope.value;
    try{validateCoachPreview(plan,from.input.value,to.input.value,{fileId});}
    catch(error){reset();status.textContent=error.message;return;}
    if(!confirm('Rename '+plan.from+' to '+plan.to+' in '+plan.label+' ('+plan.records.toLocaleString()+' records)?'+merge(plan)+rates(plan)))return;
    const token=ui.token={};
    busy(true);status.textContent='Preparing the name change…';
    let message='';
    try{
      const result=await renameCoachPermanently(plan.from,plan.to,{
        token,fileId,preview:plan,confirmMerge:plan.targetExists,remember:remember.checked,
        onSaving:()=>{cancel.hidden=true;status.textContent='Saving the name change…';},
        onBatch:(i,n,done,total)=>{status.textContent='Saving batch '+(i+1)+' of '+n+' · '+done.toLocaleString()+' / '+total.toLocaleString()+' rows';}
      });
      const count=result.records===1?'1 reporting record now uses ':result.records.toLocaleString()+' reporting records now use ';
      message='Saved: '+count+result.to+' ('+result.label+').';
      if(result.savedReportsPending)message+=' Historical reports will update on reload.';
      if(fileId&&!plan.archiveOnly&&state.categorizationPending)message+=' Run Categorize Data to refresh combined results.';
      status.textContent=message;
      from.input.value=result.to;to.input.value='';remember.checked=false;
    }catch(error){status.textContent=error.message;}
    finally{busy(false);ui.token=null;}
    if(message)await ui.refresh(message);
  };
}
