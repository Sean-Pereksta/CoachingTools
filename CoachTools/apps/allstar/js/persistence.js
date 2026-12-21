/* Imported-data cache, IndexedDB lifecycle, and persistence restoration.
 * Behavior-preserving extraction from the definitive All-Star application.
 */
'use strict';

function defaultImportedDataState(){
  return {
    retail: { fileName:'', rosterFileName:'', rosterUpdatedAt:'', sv2:[], wiper:[], sv2Aoa:[], wiperAoa:[], controlRoster:[], teamTotals:emptyTeamTotalsDataset('retail'), headers:{sv2:[],wiper:[]} },
    referral: { fileName:'', rosterFileName:'', rosterUpdatedAt:'', sv2:[], wiper:[], itac:[], sv2Aoa:[], wiperAoa:[], itacAoa:[], controlRoster:[], teamTotals:emptyTeamTotalsDataset('referral'), headers:{sv2:[],wiper:[],itac:[]}, itacSheetName:'' },
    qa: { fileName:'', rows:[], headers:[], aoa:[] },
    qa_direct: { fileName:'', rows:[], headers:[], aoa:[], sheetName:'' },
    checklist: { fileName:'', rows:[], headers:[], aoa:[] },
    documented_coaching: { fileName:'', rows:[], headers:[], aoa:[] },
    comp_calls: { fileName:'', rows:[], headers:[], aoa:[] },
    weeklyRetail: { fileName:'', rows:[], headers:[], config:null, audit:[] },
    weeklyReferral: { fileName:'', rows:[], headers:[], config:null, audit:[] }
  };
}
function defaultImportedBooksState(){
  return {
    nondate:{fileName:'',sheetNames:[],aoaBySheet:{},selectedSheets:{}},
    date:{fileName:'',sheetNames:[],aoaBySheet:{},selectedSheets:{}},
    retail:{fileName:'',sheetNames:[],aoaBySheet:{},selectedSheets:{}},
    referral:{fileName:'',sheetNames:[],aoaBySheet:{},selectedSheets:{}},
    qa:{fileName:'',sheetNames:[],aoaBySheet:{},selectedSheets:{}},
    checklist:{fileName:'',sheetNames:[],aoaBySheet:{},selectedSheets:{}},
    documented_coaching:{fileName:'',sheetNames:[],aoaBySheet:{},selectedSheets:{}},
    comp_calls:{fileName:'',sheetNames:[],aoaBySheet:{},selectedSheets:{}},
    packaged:{fileName:'',sheetNames:[],aoaBySheet:{},selectedSheets:{}}
  };
}
function importCacheClone(obj){ try{ if(typeof structuredClone==='function') return structuredClone(obj); }catch(_){} return clonePlain(obj); }

function createImportCacheDirty(){ return {metadata:false,sources:new Set(),books:new Set(),sheets:new Set(),misc:new Set(),deletedSources:new Set(),deletedBooks:new Set(),deletedSheets:new Set()}; }
function ensureImportCacheDirty(){ return state.importCacheDirty || (state.importCacheDirty=createImportCacheDirty()); }
function importCacheHasDirty(d=ensureImportCacheDirty()){ return !!(d.metadata||d.sources.size||d.books.size||d.sheets.size||d.misc.size||d.deletedSources.size||d.deletedBooks.size||d.deletedSheets.size); }
function clearImportCacheDirty(){ state.importCacheDirty=createImportCacheDirty(); }
function markImportCacheDirty(kind, key='', reason='data changed'){
  // Dirty tracking keeps automatic persistence record-sized: callers mark the changed
  // source, workbook metadata, worksheet, or misc record instead of rewriting stores.
  const d=ensureImportCacheDirty(); d.metadata=true;
  if(kind==='source'&&key) d.sources.add(key);
  else if(kind==='book'&&key) d.books.add(key);
  else if(kind==='sheet'&&key) d.sheets.add(key);
  else if(kind==='misc'&&key) d.misc.add(key);
  else if(kind==='deletedSource'&&key) d.deletedSources.add(key);
  else if(kind==='deletedBook'&&key) d.deletedBooks.add(key);
  else if(kind==='deletedSheet'&&key) d.deletedSheets.add(key);
  if(reason) state.importCacheSaveReasons=[...(state.importCacheSaveReasons||[]),reason].slice(-8);
}
function markSourceCacheDirty(source, reason='source changed'){
  invalidateRunSourceIndex(source,reason);
  markImportCacheDirty('source',source,reason);
  const rows=getRowsUnscoped(source)||[], headers=getHeaders(source)||[];
  state.sourceMeta[source]={...(state.sourceMeta[source]||{}),version:(state.versions?.data||0),rowCount:rows.length,headerCount:headers.length,fileName:sourceFileName(source),selectedSheet:bookForSource(source)?.selectedSheets?.[source]||''};
}
function markBookCacheDirty(bookKey, reason='workbook changed'){
  markImportCacheDirty('book',bookKey,reason);
  const book=state.books?.[bookKey]; Object.keys(book?.aoaBySheet||{}).forEach(sn=>markImportCacheDirty('sheet',`${bookKey}:${sn}`,reason));
}
function scheduleImportedDataSave(reason='automatic save', opts={}){
  // Save scheduling debounces connected edits, merges dirty sets, and queues exactly
  // one follow-up save if another edit arrives while IndexedDB is committing.
  if(state.lifecycle?.closing || state.reportingDataClearing || state.coachRenameActive) return false;
  if(state.activeImportJob) return false;
  if(state.importCacheLoading){ state.importCachePostLoadSave=true; if(reason) state.importCacheSaveReasons=[...(state.importCacheSaveReasons||[]),reason].slice(-8); return true; }
  if(reason) state.importCacheSaveReasons=[...(state.importCacheSaveReasons||[]),reason].slice(-8);
  const delay=opts.priority==='manual'||opts.flush ? 0 : Number(opts.delay??500);
  if(state.importCacheSaving){ state.importCacheSaveQueued=true; return true; }
  if(state.importCacheSaveTimer) clearTimeout(state.importCacheSaveTimer);
  state.importCacheSaveTimer=setTimeout(()=>{ state.importCacheSaveTimer=null; saveImportedDataToIndexedDB((state.importCacheSaveReasons||[reason]).join('; ')||reason,{silent:opts.silent!==false,dirtyOnly:!!opts.dirtyOnly,noRender:!!opts.noRender,noCompaction:!!opts.noCompaction,lifecycleSave:!!opts.lifecycleSave}); },delay);
  return true;
}
function sourceCacheRecordId(source){
  const legacy={retail_sv2:'retail:sv2',retail_wiper:'retail:wiper',retail_team_totals:'retail:teamTotals',referral_sv2:'referral:sv2',referral_wiper:'referral:wiper',referral_team_totals:'referral:teamTotals'};
  return legacy[source] || source;
}
function sourceCacheValue(source, clone=true){
  const copy=value=>clone?importCacheClone(value):value;
  const key=sourceCacheRecordId(source);
  const retail=state.data.retail||{}, referral=state.data.referral||{};
  if(key==='retail:metadata') return copy({monthlyBundle:retail.monthlyBundle||null,monthlySelection:retail.monthlySelection||null,monthlyHistory:retail.monthlyHistory||{},fileName:retail.fileName||'',rosterFileName:retail.rosterFileName||'',rosterUpdatedAt:retail.rosterUpdatedAt||'',headers:retail.headers||{sv2:[],wiper:[]}});
  if(key==='retail:sv2') return copy({headers:retail.headers?.sv2||[],rows:retail.sv2||[],aoa:retail.sv2Aoa||[]});
  if(key==='retail:wiper') return copy({headers:retail.headers?.wiper||[],rows:retail.wiper||[],aoa:retail.wiperAoa||[]});
  if(key==='retail:controlRoster') return copy({rows:retail.controlRoster||[]});
  if(key==='retail:teamTotals'){ const ds=normalizeTeamTotalsDataset(retail.teamTotals||emptyTeamTotalsDataset('retail'),'retail_team_totals',{force:true}); return copy({...ds,rowsByTeamKey:Object.create(null),rowsByCoachAliasKey:Object.create(null),indexVersion:-1,indexSignature:''}); }
  if(key==='referral:metadata') return copy({independentSourceStatus:referral.independentSourceStatus||{},monthlyBundle:referral.monthlyBundle||null,monthlySelection:referral.monthlySelection||null,monthlyHistory:referral.monthlyHistory||{},fileName:referral.fileName||'',rosterFileName:referral.rosterFileName||'',rosterUpdatedAt:referral.rosterUpdatedAt||'',headers:referral.headers||{sv2:[],wiper:[],itac:[]},itacSheetName:referral.itacSheetName||''});
  if(key==='referral:sv2') return copy({headers:referral.headers?.sv2||[],rows:referral.sv2||[],aoa:referral.sv2Aoa||[]});
  if(key==='referral:wiper') return copy({headers:referral.headers?.wiper||[],rows:referral.wiper||[],aoa:referral.wiperAoa||[]});
  if(key==='referral:itac') return copy({headers:referral.headers?.itac||[],rows:referral.itac||[],aoa:referral.itacAoa||[],sheetName:referral.itacSheetName||''});
  if(key==='referral:controlRoster') return copy({rows:referral.controlRoster||[]});
  if(key==='referral:teamTotals'){ const ds=normalizeTeamTotalsDataset(referral.teamTotals||emptyTeamTotalsDataset('referral'),'referral_team_totals',{force:true}); return copy({...ds,rowsByTeamKey:Object.create(null),rowsByCoachAliasKey:Object.create(null),indexVersion:-1,indexSignature:''}); }
  if(isCustomSource(key)){ const c=customSource(key)||{}; return copy({sourceKey:c.sourceKey,id:c.id,name:c.name,fileName:c.fileName,headers:c.headers||[],rows:c.rows||[],framework:c.framework||'generic_table',sheetName:c.sheetName||'',headerRow:c.headerRow||1,startCol:c.startCol||1,manualHeaders:c.manualHeaders||[],columns:c.columns||{},aggregation:c.aggregation||{},sourceType:c.sourceType||'custom'}); }
  return copy(state.data[key]||{});
}
function hydrateSourceCacheRecord(nextData, rec, customData){
  const id=sourceCacheRecordId(rec?.id||''), v=rec?.value||{};
  if(['retail_sv2','retail_wiper','retail_team_totals'].includes(rec?.id)){ // v2 aggregate migration, field-wise and not key-order authoritative
    nextData.retail={...nextData.retail,...v}; return;
  }
  if(['referral_sv2','referral_wiper','referral_team_totals'].includes(rec?.id)){ nextData.referral={...nextData.referral,...v}; return; }
  if(id==='retail:metadata'){ nextData.retail.monthlyBundle=v.monthlyBundle||null; nextData.retail.monthlySelection=v.monthlySelection||null; nextData.retail.monthlyHistory=v.monthlyHistory||{}; nextData.retail.fileName=v.fileName||''; nextData.retail.rosterFileName=v.rosterFileName||''; nextData.retail.rosterUpdatedAt=v.rosterUpdatedAt||''; nextData.retail.headers={...(nextData.retail.headers||{}),...(v.headers||{})}; return; }
  if(id==='retail:sv2'){ nextData.retail.sv2=v.rows||[]; nextData.retail.sv2Aoa=v.aoa||[]; nextData.retail.headers.sv2=v.headers||[]; return; }
  if(id==='retail:wiper'){ nextData.retail.wiper=v.rows||[]; nextData.retail.wiperAoa=v.aoa||[]; nextData.retail.headers.wiper=v.headers||[]; return; }
  if(id==='retail:controlRoster'){ nextData.retail.controlRoster=v.rows||[]; return; }
  if(id==='retail:teamTotals'){ nextData.retail.teamTotals=normalizeTeamTotalsDataset(v||emptyTeamTotalsDataset('retail'),'retail_team_totals',{force:true}); return; }
  if(id==='referral:metadata'){ nextData.referral.independentSourceStatus=v.independentSourceStatus||{}; nextData.referral.monthlyBundle=v.monthlyBundle||null; nextData.referral.monthlySelection=v.monthlySelection||null; nextData.referral.monthlyHistory=v.monthlyHistory||{}; nextData.referral.fileName=v.fileName||''; nextData.referral.rosterFileName=v.rosterFileName||''; nextData.referral.rosterUpdatedAt=v.rosterUpdatedAt||''; nextData.referral.headers={...(nextData.referral.headers||{}),...(v.headers||{})}; nextData.referral.itacSheetName=v.itacSheetName||''; return; }
  if(id==='referral:sv2'){ nextData.referral.sv2=v.rows||[]; nextData.referral.sv2Aoa=v.aoa||[]; nextData.referral.headers.sv2=v.headers||[]; return; }
  if(id==='referral:wiper'){ nextData.referral.wiper=v.rows||[]; nextData.referral.wiperAoa=v.aoa||[]; nextData.referral.headers.wiper=v.headers||[]; return; }
  if(id==='referral:itac'){ nextData.referral.itac=v.rows||[]; nextData.referral.itacAoa=v.aoa||[]; nextData.referral.headers.itac=v.headers||[]; nextData.referral.itacSheetName=v.sheetName||v.itacSheetName||''; return; }
  if(id==='referral:controlRoster'){ nextData.referral.controlRoster=v.rows||[]; return; }
  if(id==='referral:teamTotals'){ nextData.referral.teamTotals=normalizeTeamTotalsDataset(v||emptyTeamTotalsDataset('referral'),'referral_team_totals',{force:true}); return; }
  if(isCustomSource(id)){ customData[id]=v; return; }
  if(nextData[id]) nextData[id]={...nextData[id],...v};
}
function hydrateSourceCacheRecords(nextData, sourceRecords, customData){
  const records=Array.isArray(sourceRecords)?sourceRecords:[], legacy=records.filter(r=>LEGACY_AGGREGATE_SOURCE_RECORD_IDS.has(r?.id));
  // Old aggregate records must hydrate first. Current split records then win
  // deterministically, regardless of IndexedDB key ordering.
  legacy.forEach(r=>hydrateSourceCacheRecord(nextData,r,customData));
  records.filter(r=>!LEGACY_AGGREGATE_SOURCE_RECORD_IDS.has(r?.id)).forEach(r=>hydrateSourceCacheRecord(nextData,r,customData));
  return legacy.map(r=>r.id);
}
function markRetailPersistenceDirty(reason='retail changed'){
  ['retail:metadata','retail:sv2','retail:wiper','retail:controlRoster','retail:teamTotals'].forEach(k=>markImportCacheDirty('source',k,reason));
  markBookCacheDirty('retail',reason); markImportCacheDirty('misc','sourceMeta',reason); markImportCacheDirty('misc','sourceSettings',reason);
}
function markReferralPersistenceDirty(reason='referral changed'){
  ['referral:metadata','referral:sv2','referral:wiper','referral:itac','referral:controlRoster','referral:teamTotals'].forEach(k=>markImportCacheDirty('source',k,reason));
  markBookCacheDirty('referral',reason); markImportCacheDirty('misc','sourceMeta',reason); markImportCacheDirty('misc','sourceSettings',reason);
}
function normalizedCustomSourceDefinitions(){
  return (state.customSources||[]).map(c=>({id:c.id,sourceKey:c.sourceKey,name:c.name,displayName:c.displayName||c.name,fileName:c.fileName||'',framework:c.framework||'generic_table',sheetName:c.sheetName||'',selectedWorksheet:c.sheetName||'',sheetNames:c.sheetNames||[],headerRow:c.headerRow||1,startCol:c.startCol||1,manualHeaders:c.manualHeaders||[],columns:c.columns||{},aggregation:c.aggregation||{},sourceType:c.sourceType||'custom'}));
}
function recordPersistenceMutation({reason='data changed',sources=[],books=[],sheets=[],misc=[],deletions={},critical=false}={}){
  sources.forEach(s=>markImportCacheDirty('source',sourceCacheRecordId(s),reason)); books.forEach(b=>markBookCacheDirty(b,reason)); sheets.forEach(s=>markImportCacheDirty('sheet',s,reason)); misc.forEach(m=>markImportCacheDirty('misc',m,reason));
  (deletions.sources||[]).forEach(s=>markImportCacheDirty('deletedSource',sourceCacheRecordId(s),reason)); (deletions.books||[]).forEach(b=>markImportCacheDirty('deletedBook',b,reason)); (deletions.sheets||[]).forEach(s=>markImportCacheDirty('deletedSheet',s,reason));
  return critical ? flushImportCacheSave(reason) : (scheduleImportedDataSave(reason), Promise.resolve(true));
}
async function persistCriticalMutation(args={}){ recordPersistenceMutation({...args,critical:false}); return flushImportCacheSave(args.reason||'critical save'); }
async function flushImportCacheSave(reason='flush import cache', opts={}){
  if(state.importCacheSaveTimer){ clearTimeout(state.importCacheSaveTimer); state.importCacheSaveTimer=null; }
  // Lifecycle callers never poll an existing transaction. IndexedDB may finish it
  // safely after the iframe starts closing; starting a second flush is worse.
  if(state.importCacheSaving){ if(opts.lifecycleSave) return false; if(state.importCacheSavePromise) await state.importCacheSavePromise; if(state.importCacheSaving) return false; }
  if(!importCacheHasDirty() && state.importCache?.status==='saved') return true;
  return saveImportedDataToIndexedDB(reason,{silent:true,force:true,...opts});
}
function workbookMetadataRecord(bookKey){
  const b=state.books?.[bookKey]||{}; return {fileName:b.fileName||'',sheetNames:[...new Set(b.sheetNames||[])],selectedSheets:b.selectedSheets||{},sheetVersions:b.sheetVersions||{},packageLayoutVersion:b.packageLayoutVersion||0,updatedAt:new Date().toISOString()};
}
function sheetRecordId(bookKey,sheetName){ return `sheet:${bookKey}:${sheetName}`; }
function bookRecordId(bookKey){ return `book:${bookKey}`; }
function splitSheetDirtyKey(key){ const i=String(key).indexOf(':'); return i<0?[key,'']:[key.slice(0,i),key.slice(i+1)]; }
function replaceWorkbookCache(bookKey,nextBook,reason='workbook replaced'){
  const previous=state.books?.[bookKey]||{};
  const keep=new Set([...(nextBook?.sheetNames||[]),...Object.keys(nextBook?.aoaBySheet||{})]);
  [...new Set([...(previous.sheetNames||[]),...Object.keys(previous.aoaBySheet||{})])].forEach(sn=>{ if(sn&&!keep.has(sn)) markImportCacheDirty('deletedSheet',`${bookKey}:${sn}`,reason); });
  state.books[bookKey]={fileName:nextBook?.fileName||'',sheetNames:[...keep],aoaBySheet:nextBook?.aoaBySheet||{},selectedSheets:nextBook?.selectedSheets||{},sheetVersions:nextBook?.sheetVersions||{},packageLayoutVersion:nextBook?.packageLayoutVersion||0};
  markImportCacheDirty('book',bookKey,reason);
  Object.keys(state.books[bookKey].aoaBySheet||{}).forEach(sn=>markImportCacheDirty('sheet',`${bookKey}:${sn}`,reason));
  return state.books[bookKey];
}
function compactPackagedWorkbookViews({markDirty=true}={}){
  const packaged=state.books?.packaged;
  if(!packaged?.fileName) return false;
  const metaSheet=(packaged.sheetNames||[]).find(sn=>norm(sn)===norm('All Star Metadata'))||'';
  let changed=false;
  Object.entries(state.books||{}).forEach(([bookKey,book])=>{
    if(bookKey==='packaged'||!book||book.fileName!==packaged.fileName) return;
    const selected=[...new Set(Object.values(book.selectedSheets||{}).filter(Boolean))];
    const looksLikeMirror=!!metaSheet && (book.sheetNames||[]).includes(metaSheet) && (book.sheetNames||[]).length>selected.length;
    if(!looksLikeMirror) return;
    const nextAoa={}; selected.forEach(sn=>{ if(book.aoaBySheet?.[sn]) nextAoa[sn]=book.aoaBySheet[sn]; });
    if(markDirty) replaceWorkbookCache(bookKey,{...book,sheetNames:selected,aoaBySheet:nextAoa,packageLayoutVersion:2},'compact duplicated packaged workbook cache');
    else state.books[bookKey]={...book,sheetNames:selected,aoaBySheet:nextAoa,packageLayoutVersion:2};
    changed=true;
  });
  const keepMeta=metaSheet?[metaSheet]:[];
  const packageNeedsCompaction=(packaged.sheetNames||[]).some(sn=>!keepMeta.includes(sn)) || Object.keys(packaged.aoaBySheet||{}).some(sn=>!keepMeta.includes(sn));
  if(packageNeedsCompaction){
    const nextAoa={}; if(metaSheet&&packaged.aoaBySheet?.[metaSheet]) nextAoa[metaSheet]=packaged.aoaBySheet[metaSheet];
    if(markDirty) replaceWorkbookCache('packaged',{...packaged,sheetNames:keepMeta,aoaBySheet:nextAoa,selectedSheets:{},packageLayoutVersion:2},'compact packaged workbook owner');
    else state.books.packaged={...packaged,sheetNames:keepMeta,aoaBySheet:nextAoa,selectedSheets:{},packageLayoutVersion:2};
    changed=true;
  }
  return changed;
}
function expectedImportCacheBookIds(){
  const ids=new Set();
  Object.entries(state.books||{}).forEach(([bookKey,b])=>{
    ids.add(bookRecordId(bookKey));
    [...new Set([...(b?.sheetNames||[]),...Object.keys(b?.aoaBySheet||{})])].filter(Boolean).forEach(sn=>ids.add(sheetRecordId(bookKey,sn)));
  });
  return ids;
}
async function importCacheBookStoreKeys(db){
  const tx=db.transaction(IMPORT_CACHE_BOOK_STORE,'readonly');
  const keys=await idbReq(tx.objectStore(IMPORT_CACHE_BOOK_STORE).getAllKeys());
  return keys||[];
}
function describeImportCacheError(err,estimate){
  const name=String(err?.name||''); const raw=String(err?.message||err||'Unknown IndexedDB error');
  if(name==='QuotaExceededError'||/quota|disk|storage.*full/i.test(raw)){
    const used=estimate?` Browser storage is using ${bytesToNice(estimate.usage)} of ${bytesToNice(estimate.quota)}.`:'';
    return `Browser storage quota was exceeded. The cache previously duplicated packaged workbook sheets under several source books; this build compacts those duplicates before retrying.${used}`;
  }
  if(name==='DataCloneError'||/clone/i.test(raw)) return `IndexedDB rejected a non-cloneable value (${raw}). The save now isolates workbook sheets and plain source records to prevent that failure.`;
  if(name==='TransactionInactiveError'||name==='AbortError') return `The IndexedDB transaction was interrupted (${raw}). The dirty records remain queued and will retry.`;
  return `${name?name+': ':''}${raw}`;
}
function releaseInactiveWorkbookSheets(bookKey){
  // Memory release keeps selected/control/troubleshoot AOA expanded and lets IDB hold
  // every other worksheet for later Troubleshoot selection.
  const b=state.books?.[bookKey]; if(!b?.aoaBySheet) return;
  const keep=new Set(Object.values(b.selectedSheets||{}).filter(Boolean));
  ['Control','Appt Summary','KPI Summary',state.troubleshoot?.sheetName].filter(Boolean).forEach(sn=>{ if((b.sheetNames||[]).includes(sn)) keep.add(sn); });
  Object.keys(b.aoaBySheet).forEach(sn=>{ if(!keep.has(sn)) delete b.aoaBySheet[sn]; });
}
async function ensureSheetLoaded(bookKey, sheetName){
  const b=state.books?.[bookKey]; if(!b||!sheetName) return [];
  if(b.aoaBySheet?.[sheetName]) return b.aoaBySheet[sheetName];
  let db; try{ db=await importCacheOpenDb(); const rec=await idbReq(db.transaction(IMPORT_CACHE_BOOK_STORE,'readonly').objectStore(IMPORT_CACHE_BOOK_STORE).get(sheetRecordId(bookKey,sheetName))); const aoa=rec?.value?.aoa||rec?.aoa||[]; b.aoaBySheet=b.aoaBySheet||{}; b.aoaBySheet[sheetName]=aoa; return aoa; } finally{ if(db) db.close(); }
}
function getBookSheetAoa(bookKey, sheetName){ return state.books?.[bookKey]?.aoaBySheet?.[sheetName] || []; }

function bytesToNice(n){
  n=Number(n)||0;
  if(n>=1024*1024*1024) return (n/1024/1024/1024).toFixed(2)+' GB';
  if(n>=1024*1024) return (n/1024/1024).toFixed(1)+' MB';
  if(n>=1024) return (n/1024).toFixed(1)+' KB';
  return n.toLocaleString()+' B';
}
function importCacheSourceRowCount(){ return allSourceKeys().filter(source=>!['monthly_opportunity','monthly_wiper'].includes(source)).reduce((sum,source)=>sum+(importedSourceRowCount(source)||0),0); }
function importCacheSheetCount(){ return Object.values(state.books||{}).reduce((sum,b)=>sum+(b?.sheetNames||[]).length,0); }
async function importCacheStorageEstimate(){
  if(!navigator.storage?.estimate) return null;
  try{ return await navigator.storage.estimate(); }catch(_){ return null; }
}
function importCacheSummaryText(meta){
  if(!meta) return 'No local import cache saved yet.';
  const rows=Number(meta.totalRows||0).toLocaleString();
  const sheets=Number(meta.sheetCount||0).toLocaleString();
  const saved=meta.savedAt ? new Date(meta.savedAt).toLocaleString() : 'unknown time';
  const files=Object.values(meta.fileNames||{}).filter(Boolean).slice(0,5).join(', ');
  return `Local cache saved ${saved}: ${rows} rows, ${sheets} sheets${files?' · '+files:''}.`;
}
async function renderImportCacheStatus(extra=''){
  if(state.lifecycle?.closing || !els.importCacheStatus) return;
  const meta=state.importCache?.meta || await importCacheReadMeta().catch(()=>null);
  if(meta && !state.importCache.meta) state.importCache.meta=meta;
  const est=await importCacheStorageEstimate();
  const storage=est ? ` Browser storage used ${bytesToNice(est.usage)} of ${bytesToNice(est.quota)}.` : '';
  const current=` Current session: ${importCacheSourceRowCount().toLocaleString()} rows across ${importCacheSheetCount().toLocaleString()} workbook sheets.`;
  els.importCacheStatus.textContent=[extra, importCacheSummaryText(meta), current, storage].filter(Boolean).join(' ');
}
function importCacheOpenDb(){
  if(!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB is not available in this browser.'));
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(IMPORT_CACHE_DB,IMPORT_CACHE_SCHEMA_VERSION);
    let settled=false; const timer=setTimeout(()=>{if(settled)return;settled=true;reject(new Error(`Opening the All-Star IndexedDB cache did not finish within ${ALLSTAR_IDB_STALL_MS/1000} seconds.`));},ALLSTAR_IDB_STALL_MS);
    const finish=(fn,value)=>{if(settled){try{value?.close?.();}catch(_){}return;}settled=true;clearTimeout(timer);fn(value);};
    req.onupgradeneeded=()=>{
      const db=req.result;
      if(!db.objectStoreNames.contains(IMPORT_CACHE_META_STORE)) db.createObjectStore(IMPORT_CACHE_META_STORE,{keyPath:'id'});
      if(!db.objectStoreNames.contains(IMPORT_CACHE_SOURCE_STORE)) db.createObjectStore(IMPORT_CACHE_SOURCE_STORE,{keyPath:'id'});
      if(!db.objectStoreNames.contains(IMPORT_CACHE_BOOK_STORE)) db.createObjectStore(IMPORT_CACHE_BOOK_STORE,{keyPath:'id'});
      if(!db.objectStoreNames.contains(IMPORT_CACHE_MISC_STORE)) db.createObjectStore(IMPORT_CACHE_MISC_STORE,{keyPath:'id'});
      if(!db.objectStoreNames.contains('coachtoolsDatasets')){ const store=db.createObjectStore('coachtoolsDatasets',{keyPath:'id'}); store.createIndex('datasetType','datasetType',{unique:false}); store.createIndex('periodKey',['datasetType','periodKey'],{unique:false}); store.createIndex('fingerprint',['datasetType','fingerprint'],{unique:false}); }
      if(!db.objectStoreNames.contains('coachtoolsDatasetChunks')){ const store=db.createObjectStore('coachtoolsDatasetChunks',{keyPath:'id'}); store.createIndex('datasetId','datasetId',{unique:false}); store.createIndex('datasetOrder',['datasetId','index'],{unique:true}); }
      if(!db.objectStoreNames.contains('coachtoolsCurrent')) db.createObjectStore('coachtoolsCurrent',{keyPath:'datasetType'});
      if(!db.objectStoreNames.contains('coachtoolsImports')){ const store=db.createObjectStore('coachtoolsImports',{keyPath:'id'}); store.createIndex('datasetType','datasetType',{unique:false}); store.createIndex('importedAt','importedAt',{unique:false}); }
      if(!db.objectStoreNames.contains('coachtoolsPeople')){ const store=db.createObjectStore('coachtoolsPeople',{keyPath:'personId'}); store.createIndex('normalizedName','normalizedName',{unique:false}); store.createIndex('role','role',{unique:false}); store.createIndex('department','department',{unique:false}); store.createIndex('currentCoachId','currentCoachId',{unique:false}); }
      if(!db.objectStoreNames.contains('coachtoolsIdentityReviews')){ const store=db.createObjectStore('coachtoolsIdentityReviews',{keyPath:'id'}); store.createIndex('status','status',{unique:false}); store.createIndex('createdAt','createdAt',{unique:false}); }
    };
    req.onsuccess=()=>finish(resolve,req.result);
    req.onerror=()=>finish(reject,req.error||new Error('Could not open import cache database.'));
  });
}
const ALLSTAR_IDB_STALL_MS=30000;
function idbReq(req,label='IndexedDB request'){ return new Promise((resolve,reject)=>{ let settled=false; const timer=setTimeout(()=>{ if(settled)return; settled=true; try{req.transaction?.abort?.();}catch(_){} reject(new Error(`${label} did not finish within ${ALLSTAR_IDB_STALL_MS/1000} seconds.`)); },ALLSTAR_IDB_STALL_MS); const finish=(fn,value)=>{if(settled)return;settled=true;clearTimeout(timer);fn(value);}; req.onsuccess=()=>finish(resolve,req.result); req.onerror=()=>finish(reject,req.error||new Error(`${label} failed.`)); }); }
function idbTxDone(tx,label='IndexedDB transaction'){ return new Promise((resolve,reject)=>{ let settled=false; const timer=setTimeout(()=>{if(settled)return;settled=true;try{tx.abort();}catch(_){}reject(new Error(`${label} did not finish within ${ALLSTAR_IDB_STALL_MS/1000} seconds.`));},ALLSTAR_IDB_STALL_MS); const finish=(fn,value)=>{if(settled)return;settled=true;clearTimeout(timer);fn(value);}; tx.oncomplete=()=>finish(resolve); tx.onerror=()=>finish(reject,tx.error||new Error(`${label} failed.`)); tx.onabort=()=>finish(reject,tx.error||new Error(`${label} was aborted.`)); }); }
async function importCacheReadMeta(){
  const db=await importCacheOpenDb();
  try{ return await idbReq(db.transaction(IMPORT_CACHE_META_STORE,'readonly').objectStore(IMPORT_CACHE_META_STORE).get('current')); }
  finally{ db.close(); }
}
function importedFileNameMap(){
  return {
    retail: state.data.retail.fileName || state.books.retail.fileName || '',
    referral: state.data.referral.fileName || state.books.referral.fileName || '',
    qa: state.data.qa.fileName || state.books.qa.fileName || '',
    qa_direct: state.data.qa_direct?.fileName || '',
    checklist: state.data.checklist.fileName || state.books.checklist.fileName || '',
    documented_coaching: state.data.documented_coaching.fileName || state.books.documented_coaching.fileName || '',
    comp_calls: state.data.comp_calls.fileName || state.books.comp_calls.fileName || '',
    packaged: state.books.packaged.fileName || '',
    custom: (state.customSources||[]).map(c=>c.fileName).filter(Boolean).join(', ')
  };
}
function importCacheMetadata(reason='manual save'){
  // Metadata is built from maintained sourceMeta counts when possible so saving does
  // not scan every imported row just to update the status line.
  const rowCounts={};
  allSourceKeys().filter(source=>!['monthly_opportunity','monthly_wiper'].includes(source)).forEach(src=>{ rowCounts[src]=importedSourceRowCount(src)||0; });
  return {id:'current',version:IMPORT_CACHE_SCHEMA_VERSION,controlRosterSchemaVersion:CONTROL_ROSTER_SCHEMA_VERSION,savedAt:new Date().toISOString(),allstarModelSchemaVersion,allstarDataSchemaVersion,allstarSourceMappingVersion,reason,rowCounts,totalRows:Object.values(rowCounts).reduce((a,b)=>a+Number(b||0),0),sheetCount:importCacheSheetCount(),fileNames:importedFileNameMap(),customSourceCount:(state.customSources||[]).length,categorizedBuiltAt:state.categorized?.nondated?.builtAt || state.categorized?.dated?.builtAt || '',sourceMeta:importCacheClone(state.sourceMeta||{}),reportingDataCleared:!!state.reportingDataCleared,reportingDataClearedAt:state.reportingDataClearedAt||'',reportingDataGeneration:state.reportingDataGeneration||'',reportingDataCleanupPending:!!state.reportingDataCleanupPending};
}

function mergeImportCacheDirtySnapshot(snapshot){
  if(!snapshot) return; const d=ensureImportCacheDirty(); d.metadata=true;
  ['sources','books','sheets','misc','deletedSources','deletedBooks','deletedSheets'].forEach(k=>{ (snapshot[k]||new Set()).forEach(v=>d[k].add(v)); });
}
function scheduleImportCacheRetry(reason='retry import cache save'){
  if(state.lifecycle?.closing || state.reportingDataClearing) return false;
  const delays=[500,1500,4000]; state.importCache.retryCount=Number(state.importCache.retryCount||0);
  if(state.importCache.retryCount>=delays.length){ state.importCache.status='manual_action_required'; return false; }
  const delay=delays[state.importCache.retryCount++]; state.importCache.status='retrying';
  const generation=state.reportingDataGeneration;
  setTimeout(()=>{ if(!state.lifecycle?.closing && !state.reportingDataClearing && generation===state.reportingDataGeneration && importCacheHasDirty()) saveImportedDataToIndexedDB(reason+' retry '+state.importCache.retryCount,{silent:true}); },delay);
  return true;
}
function lightweightImportCacheManifest(meta={}, snapshot={}){
  const previous=state.importCache?.meta?.manifest||{};
  return {...previous,schemaVersion:IMPORT_CACHE_SCHEMA_VERSION,generationId:state.importCache?.generationId||(state.importCache.generationId=id()),revision:Number(state.importCache?.revision||0)+1,savedAt:meta.savedAt,reason:meta.reason,dirtyOnly:true,changed:{sources:[...(snapshot.sources||[])].sort(),books:[...(snapshot.books||[])].sort(),sheets:[...(snapshot.sheets||[])].sort(),misc:[...(snapshot.misc||[])].sort()}};
}
function importCacheManifest(meta={}, snapshot={}){
  const sourceIds=[...new Set([...(snapshot.sources||[]),...Object.keys(state.sourceMeta||{}).map(sourceCacheRecordId)])].sort();
  const bookIds=Object.keys(state.books||{}).map(bookRecordId).sort();
  const sheetIds=[]; Object.entries(state.books||{}).forEach(([bookKey,b])=>(b.sheetNames||[]).forEach(sn=>sheetIds.push(sheetRecordId(bookKey,sn))));
  const headerCounts={}; sourceIds.forEach(src=>{ const h=getHeaders(src)||[]; headerCounts[src]=h.length; });
  return {schemaVersion:IMPORT_CACHE_SCHEMA_VERSION,generationId:state.importCache?.generationId||(state.importCache.generationId=id()),revision:Number(state.importCache?.revision||0)+1,savedAt:meta.savedAt,reason:meta.reason,sourceIds,bookIds,sheetIds:sheetIds.sort(),miscIds:[...(snapshot.misc||[])].sort(),rowCounts:meta.rowCounts||{},headerCounts,workbookWorksheetCounts:Object.fromEntries(Object.entries(state.books||{}).map(([k,b])=>[k,(b.sheetNames||[]).length])),selectedSheets:Object.fromEntries(Object.entries(state.books||{}).map(([k,b])=>[k,b.selectedSheets||{}])),customSourceKeys:customSourceKeys(),controlRosterCounts:{retail:(state.data.retail.controlRoster||[]).length,referral:(state.data.referral.controlRoster||[]).length},teamTotalsCounts:{retail:(state.data.retail.teamTotals?.rows||[]).length,referral:(state.data.referral.teamTotals?.rows||[]).length},categorizedRowCounts:{nondated:(state.categorized?.nondated?.rows||[]).length,dated:(state.categorized?.dated?.rows||[]).length,warnings:(state.categorized?.warnings||[]).length},aliasCounts:{active:(state.repAliases||new Map()).size,quarantined:(state.quarantinedRepAliases||[]).length},sourceSettingModelCount:(state.models||[]).filter(m=>m.sourceSettings).length};
}
function mergeSourceSettingsFromImportCache(records){
  if(!Array.isArray(records)) return; const byId=new Map((state.models||[]).map(m=>[m.id,m]));
  records.forEach(r=>{ const m=byId.get(r.id); if(m&&r.sourceSettings) m.sourceSettings=normalizeSourceSettings({...r.sourceSettings,...(m.sourceSettings||{})}); });
}
function restoreAliasesFromImportCache(value){
  const active=Array.isArray(value)?value:(value?.active||[]); state.repAliases=new Map(); active.forEach(a=>{ const key=a?.alias||a?.aliasKey||a?.aliasName; if(key) state.repAliases.set(key,a); }); state.quarantinedRepAliases=Array.isArray(value?.quarantined)?value.quarantined:(state.quarantinedRepAliases||[]); if(value?.sourceArea) state.aliasSourceArea=value.sourceArea;
}
async function saveImportedDataToIndexedDB(reason='manual save', opts={}){
  if(state.reportingDataClearing || (state.coachRenameActive && !opts.coachRename)) return false;
  if(state.importCacheSavePromise){ state.importCacheSaveQueued=true; return false; }
  // The public promise covers preparation, transaction completion, and cleanup.
  // Imports/clear must never start while an earlier save is still opening its DB.
  const operation=commitImportedDataToIndexedDB(reason,opts);
  state.importCacheSavePromise=operation;
  try{ return await operation; }
  finally{ if(state.importCacheSavePromise===operation) state.importCacheSavePromise=null; }
}
// The worker stages acknowledged row batches in memory. Its final transaction
// writes the existing record shapes so older releases can read the result.
function allStarStorageWorker(){
  const arrays=[];
  let db,transaction,cancelled=false;
  const fail=error=>self.postMessage({error:String(error?.message||error)});
  self.onmessage=({data})=>{
    try{
      if(data.open){
        const request=indexedDB.open(data.open);
        request.onupgradeneeded=()=>request.transaction.abort();
        request.onerror=()=>fail(request.error);
        request.onsuccess=()=>{db=request.result;self.postMessage({ready:true});};
      }else if(data.cancel){
        cancelled=true;if(transaction)try{transaction.abort();}catch(_){}
      }else if(data.batch){
        const {index,offset,rows}=data.batch,target=arrays[index]||(arrays[index]=[]);
        if(offset!==target.length)throw new Error('Unexpected storage batch order.');
        for(const row of rows)target.push(row);
        self.postMessage({received:target.length});
      }else if(data.commit){
        if(cancelled)throw new Error('Save canceled.');
        const {stores,writes,references,checks,jobId,revision}=data.commit;
        for(const [writeIndex,field,arrayIndex,length] of references){
          if(arrays[arrayIndex]?.length!==length)throw new Error('Incomplete storage batch.');
          const path=Array.isArray(field)?field:[field];
          let parent=writes[writeIndex].record.value;
          for(const part of path.slice(0,-1)){
            if(!Object.prototype.hasOwnProperty.call(parent,part))throw new Error('Invalid storage batch path.');
            parent=parent[part];
          }
          parent[path.at(-1)]=arrays[arrayIndex];
        }
        transaction=db.transaction(stores,'readwrite');
        transaction.oncomplete=()=>{db.close();self.postMessage({committed:true});};
        transaction.onabort=()=>fail(transaction.error||'The saved data could not be verified. The previous data was kept.');
        for(const write of writes){
          const store=transaction.objectStore(write.store);
          if(write.remove)store.delete(write.key);else store.put(write.record);
        }
        for(const check of checks){
          const request=transaction.objectStore(stores[1]).get(check.id);
          request.onsuccess=()=>{
            const record=request.result;
            if(record?.value?.rows?.length!==check.rows||record.revision!==revision)transaction.abort();
          };
        }
        const request=transaction.objectStore(stores[3]).get('sourceMeta');
        request.onsuccess=()=>{if(checks.some(check=>request.result?.value?.[check.source]?.importJobId!==jobId))transaction.abort();};
      }
    }catch(error){if(transaction)try{transaction.abort();}catch(_){}fail(error);}
  };
}
async function prepareAllstarStorageWriter(job,db){
  if(!job||typeof Worker==='undefined'||typeof Blob==='undefined')return null;
  const preference=localStorage.getItem('allStarWorkerStorage.v1');
  const batched=job.monthlyUpload||job.categoryBuild||job.coachRename;
  if(batched){
    if((job.normalized<1000&&importCacheSourceRowCount()<1000)||preference==='off')return null;
  }else if(job.normalized<10000||!['qa','qa_direct','checklist','documented_coaching','comp_calls'].includes(job.source)||preference!=='on')return null;
  const writes=[],arrays=[],references=[],indices=new Map();
  let worker,url,respond,reject,timer,committing=false,closed=false;
  const close=()=>{closed=true;clearTimeout(timer);worker?.terminate();if(url)URL.revokeObjectURL(url);};
  const request=message=>new Promise((resolve,fail)=>{
    respond=resolve;reject=fail;worker.postMessage(message);
    timer=setTimeout(()=>{close();fail(new Error('The storage worker timed out.'));},60000);
  });
  try{
    url=URL.createObjectURL(new Blob(['('+allStarStorageWorker.toString()+')();'],{type:'application/javascript'}));
    worker=new Worker(url);
    worker.onmessage=({data})=>{clearTimeout(timer);if(data.error)reject(new Error(data.error));else respond(data);};
    worker.onerror=event=>{clearTimeout(timer);reject(new Error(event.message||'Storage worker failed.'));};
    await request({open:IMPORT_CACHE_DB});
  }catch(error){close();return null;} // Some file origins cannot share IndexedDB with a worker.
  const abort=()=>{
    if(closed)return;
    if(committing){worker.postMessage({cancel:true});return;}
    close();reject(new Error('Save canceled.'));
  };
  const objectStore=store=>({
    delete:key=>writes.push({store,remove:true,key}),
    put:record=>{
      const writeIndex=writes.length;
      const categorized=batched&&store===IMPORT_CACHE_MISC_STORE&&record.id==='categorized';
      if((categorized||[IMPORT_CACHE_SOURCE_STORE,IMPORT_CACHE_BOOK_STORE].includes(store))&&record.value){
        const value={...record.value};
        const separate=(object,path=[])=>{
          for(const [field,array] of Object.entries(object)){
            if(!Array.isArray(array)||array.length<(batched?64:500))continue;
            if(!indices.has(array)){indices.set(array,arrays.length);arrays.push(array);}
            references.push([writeIndex,[...path,field],indices.get(array),array.length]);
            delete object[field];
          }
        };
        // A monthly metadata record also contains each original export and
        // historical snapshots. Keep those row arrays out of the final message.
        const detachBundle=(bundle,path)=>{
          const source=(file,parts)=>{
            if(!file)return file;
            const copy={...file};
            separate(copy,[...path,...parts]);
            return copy;
          };
          return {...bundle,opportunity:source(bundle.opportunity,['opportunity']),
            wipers:bundle.wipers.map((f,i)=>source(f,['wipers',i]))};
        };
        // Pass the large nested result arrays in batches. Only copy the
        // containers we detach from. The live views must stay intact.
        if(categorized){
          const detach=(object,path)=>{
            const copy={...object};
            separate(copy,path);
            return copy;
          };
          for(const field of ['dated','nondated'])if(value[field])value[field]=detach(value[field],[field]);
          if(value.fragments)value.fragments=Object.fromEntries(Object.entries(value.fragments).map(
            ([source,fragment])=>[source,detach(fragment,['fragments',source])]));
          if(value.stats?.sources)value.stats={...value.stats,sources:Object.fromEntries(Object.entries(value.stats.sources).map(
            ([source,result])=>[source,detach(result,['stats','sources',source])]))};
        }
        separate(value);
        if((job.monthlyUpload||job.coachRename)&&value.monthlyBundle){
          value.monthlyBundle=detachBundle(value.monthlyBundle,['monthlyBundle']);
          value.monthlyHistory=Object.fromEntries(Object.entries(value.monthlyHistory||{}).map(
            ([key,bundle])=>[key,detachBundle(bundle,['monthlyHistory',key])]));
        }
        record={...record,value};
      }
      writes.push({store,record});
    }
  });
  const commit=async(checks,revision)=>{
    try{
      for(let index=0;index<arrays.length;index++){
        const array=arrays[index];
        for(let offset=0;offset<array.length;){
          assertAllStarImportActive();
          const start=offset,since=performance.now();let bytes=0;
          do{
            // Account for wide text fields. A single large row travels alone.
            const row=array[offset++];
            for(const value of Object.values(row||{}))bytes+=typeof value==='string'?32+value.length*2:32;
          }while(offset<array.length&&offset-start<(batched?96:768)&&bytes<524288&&performance.now()-since<8);
          await request({batch:{index,offset:start,rows:array.slice(start,offset)}});
          job.lastProgressAt=Date.now();
          job.categoryProgress?.(index,arrays.length,offset,array.length);
          job.monthlyProgress?.('Saving batch '+(index+1)+' of '+arrays.length+' · '+offset+' / '+array.length+' rows');
        }
      }
      assertAllStarImportActive();
      job.monthlyProgress?.('Verifying saved monthly data…');
      if(job.categoryBuild)updateProgress('Committing categorized data.',99,{force:true});
      else if(!job.coachRename){importJobStage(job,'Verifying');updateProgress('Verifying saved Allstar sources…',94,{force:true});}
      assertAllStarImportActive();
      committing=true;
      const stores=[IMPORT_CACHE_META_STORE,IMPORT_CACHE_SOURCE_STORE,IMPORT_CACHE_BOOK_STORE,IMPORT_CACHE_MISC_STORE];
      try{await request({commit:{stores,writes,references,checks,jobId:job.id,revision}});}
      catch(error){
        // A worker may stop after IndexedDB commits but before it acknowledges.
        // Its atomic marker distinguishes that case from an aborted replacement.
        close();
        if(job.categoryBuild||job.coachRename){
          const marker=await idbReq(db.transaction(IMPORT_CACHE_META_STORE).objectStore(IMPORT_CACHE_META_STORE).get('current'));
          if(marker?.[job.coachRename?'coachRenameId':'categorizationId']!==job.id||marker?.revision!==revision)throw error;
          return;
        }
        const record=await idbReq(db.transaction(IMPORT_CACHE_MISC_STORE).objectStore(IMPORT_CACHE_MISC_STORE).get('sourceMeta'),'Checking the last committed import');
        if(!checks.length||checks.some(check=>record?.value?.[check.source]?.importJobId!==job.id))throw error;
      }
    }finally{close();}
  };
  return {objectStore,abort,commit,close};
}


async function commitImportedDataToIndexedDB(reason='manual save', opts={}){
  if(state.activeImportJob && !opts.importJob && state.activeImportJob.stage!=='Waiting for previous save') return false;
  if(state.lifecycle?.closing && !opts.lifecycleSave) return false;
  if(state.importCacheLoading && !opts.force) return false;
  if(state.importCacheSaving){ state.importCacheSaveQueued=true; return false; }
  if(state.importCacheSaveTimer){ clearTimeout(state.importCacheSaveTimer); state.importCacheSaveTimer=null; }
  if(!opts.noCompaction) compactPackagedWorkbookViews({markDirty:true});
  const dirty=ensureImportCacheDirty();
  if(opts.full || (!state.importCache.meta && !opts.dirtyOnly)){
    allSourceKeys().forEach(src=>markSourceCacheDirty(src,reason));
    ['retail:metadata','retail:controlRoster','referral:metadata','referral:itac','referral:controlRoster'].forEach(k=>markImportCacheDirty('source',k,reason));
    Object.keys(state.books||{}).forEach(k=>markBookCacheDirty(k,reason));
    ['categorized','customSources','teamIndex','sourceMeta','sourceSettings','aliases','coachNameCorrections','packageSettings','manifest'].forEach(k=>markImportCacheDirty('misc',k,reason));
  }
  if(!opts.lifecycleSave && !opts.deferIndexes && (dirty.sources.size || dirty.misc.has('categorized') || dirty.misc.has('aliases') || dirty.misc.has('customSources'))) dirty.misc.add('teamIndex');
  if(!importCacheHasDirty(dirty) && !opts.force){ if(!opts.noRender) await renderImportCacheStatus('Local cache already up to date.'); return true; }
  state.importCacheSaving=true; state.importCache.status='saving';
  let snapshot=null;
  let writeTx=null;
  let db;
  try{
    db=await importCacheOpenDb();
    const existingBookKeys=opts.dirtyOnly||opts.noCompaction?[]:await importCacheBookStoreKeys(db);
    const expectedBookIds=opts.dirtyOnly||opts.noCompaction?new Set():expectedImportCacheBookIds();
    const obsoleteBookKeys=existingBookKeys.filter(k=>!expectedBookIds.has(String(k)));
    const meta=importCacheMetadata(reason);
    if(opts.importJob?.categoryBuild)meta.categorizationId=opts.importJob.id;
    if(opts.importJob?.coachRename)meta.coachRenameId=opts.importJob.id;
    snapshot={sources:new Set(dirty.sources),books:new Set(dirty.books),sheets:new Set(dirty.sheets),misc:new Set(dirty.misc),deletedSources:new Set(dirty.deletedSources),deletedBooks:new Set(dirty.deletedBooks),deletedSheets:new Set(dirty.deletedSheets)};
    // Edits arriving during the commit belong to the next batch. Clearing dirty
    // flags after awaiting IndexedDB used to discard those concurrent edits.
    clearImportCacheDirty();
    const teamIndex=snapshot.misc.has('teamIndex') ? serializeTeamIndex(state.teamIndexCache || buildCompactTeamIndexFromRows(reason,{mutateRows:opts.mutateRows!==false && !opts.lifecycleSave})) : null;
    if(teamIndex) state.teamIndexCache=restoreTeamIndex(teamIndex);
    const workerWriter=await prepareAllstarStorageWriter(opts.importJob,db);
    const tx=workerWriter||db.transaction([IMPORT_CACHE_META_STORE,IMPORT_CACHE_SOURCE_STORE,IMPORT_CACHE_BOOK_STORE,IMPORT_CACHE_MISC_STORE],'readwrite');
    writeTx=tx;
    if(opts.importJob) opts.importJob.transaction=tx;
    const done=workerWriter?null:idbTxDone(tx); done?.catch(()=>{});
    const metaStore=tx.objectStore(IMPORT_CACHE_META_STORE), sourceStore=tx.objectStore(IMPORT_CACHE_SOURCE_STORE), bookStore=tx.objectStore(IMPORT_CACHE_BOOK_STORE), miscStore=tx.objectStore(IMPORT_CACHE_MISC_STORE);
    // Cleanup and writes share one transaction, so an unsuccessful save still leaves the previous cache intact.
    obsoleteBookKeys.forEach(k=>bookStore.delete(k));
    snapshot.deletedSources.forEach(k=>sourceStore.delete(k));
    snapshot.deletedBooks.forEach(k=>bookStore.delete(bookRecordId(k)));
    snapshot.deletedSheets.forEach(k=>bookStore.delete(sheetRecordId(...splitSheetDirtyKey(k))));
    snapshot.sources.forEach(k=>{ const id=sourceCacheRecordId(k); sourceStore.put({id,value:sourceCacheValue(id,false),updatedAt:meta.savedAt,revision:Number(state.importCache?.revision||0)+1}); });
    snapshot.books.forEach(k=>bookStore.put({id:bookRecordId(k),type:'book',bookKey:k,value:importCacheClone(workbookMetadataRecord(k))}));
    snapshot.sheets.forEach(k=>{ const [bookKey,sheetName]=splitSheetDirtyKey(k); if(!sheetName) return; bookStore.put({id:sheetRecordId(bookKey,sheetName),type:'sheet',bookKey,sheetName,value:{aoa:getBookSheetAoa(bookKey,sheetName),version:Date.now()}}); });
    if(snapshot.misc.has('categorized')) miscStore.put({id:'categorized',value:state.categorized||{}});
    if(snapshot.misc.has('customSources')) miscStore.put({id:'customSources',value:importCacheClone(normalizedCustomSourceDefinitions())});
    if(snapshot.misc.has('teamIndex') && teamIndex) miscStore.put({id:'teamIndex',value:importCacheClone(teamIndex)});
    if(snapshot.misc.has('sourceMeta')) miscStore.put({id:'sourceMeta',value:importCacheClone(state.sourceMeta||{})});
    if(snapshot.misc.has('sourceSettings')) miscStore.put({id:'sourceSettings',value:importCacheClone((state.models||[]).map(m=>({id:m.id,sourceSettings:m.sourceSettings||{}})))});
    if(snapshot.misc.has('aliases')) miscStore.put({id:'aliases',value:importCacheClone({active:[...(state.repAliases||new Map()).values()],quarantined:state.quarantinedRepAliases||[],sourceArea:state.aliasSourceArea||''})});
    if(snapshot.misc.has('coachNameCorrections')) miscStore.put({id:'coachNameCorrections',value:importCacheClone(state.coachNameCorrections||[])});
    if(snapshot.misc.has('coachRenameReferences')) miscStore.put({id:'coachRenameReferences',value:importCacheClone(state.coachRenameReferences||null)});
    if(snapshot.misc.has('packageSettings')) miscStore.put({id:'packageSettings',value:importCacheClone(state.packageSettings||null)});
    const manifest=opts.lifecycleSave?lightweightImportCacheManifest(meta,snapshot):importCacheManifest(meta, snapshot); meta.manifest=manifest; meta.revision=manifest.revision; meta.generationId=manifest.generationId;
    miscStore.put({id:'manifest',value:manifest});
    metaStore.put(meta); // metadata last is the commit marker for the completed dirty batch.
    // Read the newly written records within the same transaction. A failed
    // verification aborts every write, retaining the previous committed source.
    if(workerWriter){
      const checks=(opts.verifySources||[]).map(source=>({source,id:sourceCacheRecordId(source),rows:(getRowsUnscoped(source)||[]).length}));
      await workerWriter.commit(checks,meta.revision);
    }else{
      const verifications=(opts.verifySources||[]).map(source=>{
        const expectedRows=(getRowsUnscoped(source)||[]).length;
        return idbReq(sourceStore.get(sourceCacheRecordId(source)),`Verifying ${source}`).then(record=>{
          if(!record || record.value?.rows?.length!==expectedRows || record.revision!==meta.revision) throw new Error(`${source} read-back verification failed.`);
        });
      });
      // A cancelled progress callback can throw before Promise.all is reached.
      // Every queued verification still needs a rejection observer on abort.
      verifications.forEach(verification=>verification.catch(()=>{}));
      if(opts.verifySources?.length){
        if(opts.importJob) importJobStage(opts.importJob,'Verifying');
        updateProgress('Verifying saved Allstar sources…',94,{force:true});
        verifications.push(idbReq(miscStore.get('sourceMeta'),'Verifying source metadata').then(record=>{
          for(const source of opts.verifySources) if(record?.value?.[source]?.importJobId!==opts.importJob?.id) throw new Error(`${source} metadata verification failed.`);
        }));
      }
      try{ await Promise.all(verifications); }catch(error){ try{tx.abort();}catch(_){} await done.catch(()=>{}); throw error; }
      await done;
    }
    if(!opts.noCompaction) Object.keys(state.books||{}).forEach(bookKey=>{
      const pending=ensureImportCacheDirty();
      if(!pending.books.has(bookKey) && ![...pending.sheets].some(key=>splitSheetDirtyKey(key)[0]===bookKey)) releaseInactiveWorkbookSheets(bookKey);
    });
    state.importCache.meta=meta; state.importCache.generationId=manifest.generationId; state.importCache.revision=manifest.revision; state.importCache.status='saved'; state.importCache.lastError=''; state.importCache.retryCount=0; state.importCacheSaveReasons=[];
    if(!opts.silent) alert('Imported data saved locally in IndexedDB.');
    if(!opts.noRender) await renderImportCacheStatus(obsoleteBookKeys.length?`Saved imported data locally and removed ${obsoleteBookKeys.length.toLocaleString()} obsolete duplicated workbook cache records.`:'Saved imported data locally.');
    return true;
  }catch(err){
    try{writeTx?.abort();writeTx?.close?.();}catch(_){}
    console.error('[Import Cache] Save failed',err);
    mergeImportCacheDirtySnapshot(snapshot);
    const estimate=await importCacheStorageEstimate();
    state.importCache.status='error'; state.importCache.lastError=describeImportCacheError(err,estimate);
    if(!opts.silent) alert('Could not save local IndexedDB import cache. '+state.importCache.lastError+' The previous valid cache was left in place.');
    if(!opts.noRender) await renderImportCacheStatus('Local cache save failed; previous cache retained: '+state.importCache.lastError);
    if(!opts.lifecycleSave && !opts.noRetry) scheduleImportCacheRetry(reason);
    return false;
  }finally{
    if(db) db.close();
    state.importCacheSaving=false;
    if(!opts.noRetry && !state.activeImportJob && !state.reportingDataClearing && !state.lifecycle?.closing && (state.importCacheSaveQueued || importCacheHasDirty())){
      state.importCacheSaveQueued=false;
      scheduleImportedDataSave('changes queued during save',state.lifecycle?.hidden?{delay:0,silent:true,dirtyOnly:true,noRender:true,noCompaction:true,lifecycleSave:true}:{delay:250});
    }
  }
}
function restoreImportFileLabels(){
  if(typeof renderCoreSourceStatus==='function')renderCoreSourceStatus();
  const set=(node,txt)=>{ if(node) node.textContent=txt||''; };
  const retailRoster=(state.data.retail.controlRoster||[]).length, referralRoster=(state.data.referral.controlRoster||[]).length;
  set(els.retailFileName, (state.data.retail.fileName || state.books.retail.fileName) + (retailRoster?` · ${retailRoster.toLocaleString()} Control reps`:''));
  set(els.referralFileName, (state.data.referral.fileName || state.books.referral.fileName) + (referralRoster?` · ${referralRoster.toLocaleString()} Control reps`:''));
  const qaSheet=state.books.qa?.selectedSheets?.qa || '';
  set(els.qaFileName, state.data.qa.fileName ? `${state.data.qa.fileName}${qaSheet?' · '+qaSheet:''}` : state.books.qa.fileName);
  set(els.qaDirectFileName, state.data.qa_direct?.fileName ? `${state.data.qa_direct.fileName}${state.data.qa_direct.sheetName?' · '+state.data.qa_direct.sheetName:''} · direct mode source` : '');
  const checklistSheet=state.books.checklist?.selectedSheets?.checklist || '';
  set(els.checklistFileName, state.data.checklist.fileName ? `${state.data.checklist.fileName}${checklistSheet?' · '+checklistSheet:''}` : state.books.checklist.fileName);
  const dcSheet=state.books.documented_coaching?.selectedSheets?.documented_coaching || '';
  set(els.documentedCoachingFileName, state.data.documented_coaching.fileName ? `${state.data.documented_coaching.fileName}${dcSheet?' · '+dcSheet:''}` : state.books.documented_coaching.fileName);
  const compSheet=state.books.comp_calls?.selectedSheets?.comp_calls || '';
  set(els.compCallsFileName, state.data.comp_calls.fileName ? `${state.data.comp_calls.fileName}${compSheet?' · '+compSheet:''}` : state.books.comp_calls.fileName);
  set(els.packagedFileName, state.books.packaged.fileName ? `${state.books.packaged.fileName} · cached` : '');
  const area=els.rosterReassignmentArea?.value||'retail', areaData=state.data?.[area]||{};
  set(els.rosterReassignmentFileName, areaData.rosterFileName ? `${areaData.rosterFileName} · active roster override · ${(areaData.controlRoster||[]).length.toLocaleString()} representatives` : '');
  ['retail','referral'].forEach(area=>{ const node=area==='retail'?els.retailFileName:els.referralFileName, meta=state.sourceMeta?.[area+'_sv2']; if(node && meta?.status==='ready') node.textContent+=` · ${(state.data[area].sv2.length+state.data[area].wiper.length).toLocaleString()} stats rows · ${meta.lastImportedAt||''} · Ready`; });
  ['qa','qa_direct','checklist','documented_coaching','comp_calls'].forEach(source=>{
    const node=sourceNameElement(source), meta=state.sourceMeta?.[source];
    if(node && meta?.status==='ready') node.textContent+=` · ${(meta.normalizedRows||0).toLocaleString()} rows · ${meta.lastImportedAt||''} · Ready`;
  });

}

function renderAllStarAfterDataBatch({sourcesChanged=[],teamsChanged=false,aliasesChanged=false,reason='data batch',startup=false}={}){
  if(state.lifecycle?.closing) return false;
  const changed=new Set(sourcesChanged||[]);
  if(startup){
    setStatus();
    state.startup.diagnostics={...(state.startup.diagnostics||{}),lightweightStartupRenders:Number(state.startup.diagnostics?.lightweightStartupRenders||0)+1,lastRenderReason:reason};
    return true;
  }
  restoreImportFileLabels();
  if(changed.size || aliasesChanged) renderCustomSourcesList();
  if(changed.size) renderCategorizedSummary();
  if(teamsChanged || [...changed].some(source=>source.startsWith('retail')||source.startsWith('referral'))) renderTeamTotalsImportControls();
  if(changed.size || teamsChanged || aliasesChanged){
    if(els.modelsModal?.classList.contains('open')) renderModelList();
    if(els.runModal?.classList.contains('open')) populateRunModels(); // includes team controls
    if(els.editModelModal?.classList.contains('open')) renderEditModelSafe();
  }
  setStatus(); updateResearchCacheBadge();
  state.startup.diagnostics={...(state.startup.diagnostics||{}),fullRenders:Number(state.startup.diagnostics?.fullRenders||0)+1,lastRenderReason:reason};
  return true;
}
function afterImportedDataRestored(reason='local cache loaded', opts={}){
  state.data={...defaultImportedDataState(),...(state.data||{})};
  state.books={...defaultImportedBooksState(),...(state.books||{})};
  state.categorized=state.categorized||{nondated:{headers:['Representative','Coach'],rows:[],builtAt:'',sourceStats:[]},dated:{headers:['Representative','Coach','Date'],rows:[],builtAt:'',sourceStats:[]},warnings:[]};
  state.categorized={...state.categorized,stale:!!state.categorized.stale,staleReason:state.categorized.staleReason||'',changedSources:state.categorized.changedSources||[],sourceSignatures:state.categorized.sourceSignatures||{},fragments:state.categorized.fragments||{}};
  state.categorizedFragments=state.categorized.fragments;
  state.categorizationPending=!!state.categorized.stale;
  state.categorizationPendingReason=state.categorized.staleReason||'';
  // Restored rows are already normalized. Startup validates the compact index by
  // metadata signature and leaves every row-level fallback for the feature that
  // requests it instead of reapplying aliases or rebuilding global indexes here.
  const cachedTeamIndex=state.teamIndexCache, teamIndexValid=!!(cachedTeamIndex?.signature&&cachedTeamIndex.signature===dataIndexSignature());
  state.teamIndexCache=teamIndexValid?cachedTeamIndex:null;
  state.dataIndex={dirty:true,reason:`${reason}; full index deferred`,version:Number(state.dataIndex?.version||0),sources:{},reps:[],teamCounts:[],repsByTeam:new Map(),dateRanges:{qa:{interaction:null,assigned:null},date:new Map(),checklist:new Map(),documented_coaching:new Map(),comp_calls:new Map()},lastBuiltAt:0};
  state.indexes=null; state.runIndexes=new Map(); state.runPreparationJobs=new Map(); state.runPrep={generation:0,jobs:new Map(),ready:new Map(),dateRangeCache:new Map(),lastRequired:[],lastModelId:''};
  state.researchSourceIndexes=new Map(); state.researchSourceIndexJobs=new Map(); state.researchBuildingRowMeta=new WeakMap();
  state.rosterIndex=emptyRosterIndex(''); state.repTeams=new Map(); state.teams=teamIndexValid?(cachedTeamIndex.teamCounts||[]).map(item=>item.team).filter(Boolean):[];
  state.teamDetailsCache?.clear?.(); state.repSuggestionCache?.clear?.(); state._controlRosterCache=null;
  state.startup.diagnostics={...(state.startup.diagnostics||{}),indexesReused:Number(state.startup.diagnostics?.indexesReused||0)+(teamIndexValid?1:0),indexesRebuilt:Number(state.startup.diagnostics?.indexesRebuilt||0),indexesDeferred:Number(state.startup.diagnostics?.indexesDeferred||0)+(teamIndexValid?0:1),categorizedDataTouched:false};
  if(!opts.deferRender) renderAllStarAfterDataBatch({sourcesChanged:allSourceKeys(),teamsChanged:true,aliasesChanged:true,reason});
}
async function loadImportedDataFromIndexedDB(opts={}){
  const generation=Number(opts.generation??state.lifecycle?.generation??0);
  // Being hidden/minimized does not invalidate an in-flight hydration. The
  // iframe and its state remain alive; only close or a newer generation wins.
  const stillActive=()=>!state.lifecycle?.closing && generation===Number(state.lifecycle?.generation||0);
  if(state.activeImportJob || state.importCacheSaving || state.reportingDataClearing || state.coachRenameActive || !stillActive()) return false;
  state.importCacheLoading=true; state.importCache.status='loading';
  if(opts.showProgress) showProgress('Loading local IndexedDB import cache...',6);
  let db;
  try{
    db=await importCacheOpenDb();
    const tx=db.transaction([IMPORT_CACHE_META_STORE,IMPORT_CACHE_SOURCE_STORE,IMPORT_CACHE_BOOK_STORE,IMPORT_CACHE_MISC_STORE],'readonly');
    const metaStore=tx.objectStore(IMPORT_CACHE_META_STORE), sourceStore=tx.objectStore(IMPORT_CACHE_SOURCE_STORE), bookStore=tx.objectStore(IMPORT_CACHE_BOOK_STORE), miscStore=tx.objectStore(IMPORT_CACHE_MISC_STORE);
    const meta=await idbReq(metaStore.get('current'));
    if(!stillActive()) return false;
    if(!meta){ state.importCache.status='empty'; if(opts.showProgress) hideProgress(); if(!opts.deferRender) await renderImportCacheStatus(); if(opts.alert) alert('No local IndexedDB import cache has been saved yet.'); return false; }
    if(opts.showProgress) updateProgress('Loading cached source rows...',28);
    const sourceRecords=await idbReq(sourceStore.getAll());
    if(!stillActive()) return false;
    if(opts.showProgress) updateProgress('Loading cached workbook metadata...',54);
    const metadataOnly=Number(meta.version||0)>=IMPORT_CACHE_SCHEMA_VERSION && typeof IDBKeyRange!=='undefined';
    const bookRecords=await idbReq(metadataOnly?bookStore.getAll(IDBKeyRange.bound('book:','book:\uffff')):bookStore.getAll());
    state.startup.diagnostics={...(state.startup.diagnostics||{}),workbookMetadataRecords:bookRecords.length,workbookSheetsExpanded:0};
    if(!stillActive()) return false;
    if(opts.showProgress) updateProgress('Restoring categorized/custom sources...',76);
    const categorized=await idbReq(miscStore.get('categorized'));
    const customSources=await idbReq(miscStore.get('customSources'));
    const teamIndex=await idbReq(miscStore.get('teamIndex'));
    const sourceMeta=await idbReq(miscStore.get('sourceMeta'));
    const sourceSettings=await idbReq(miscStore.get('sourceSettings'));
    const aliases=await idbReq(miscStore.get('aliases'));
    const coachNameCorrections=await idbReq(miscStore.get('coachNameCorrections'));
    const coachRenameReferences=await idbReq(miscStore.get('coachRenameReferences'));
    const packageSettings=await idbReq(miscStore.get('packageSettings'));
    const manifest=await idbReq(miscStore.get('manifest'));
    if(!stillActive()) return false;
    state.coachNameCorrections=Array.isArray(coachNameCorrections?.value)?coachNameCorrections.value:[];
    state.packageSettings=packageSettings?.value||null;
    state.reportingDataCleared=!!meta.reportingDataCleared;
    state.reportingDataClearedAt=meta.reportingDataClearedAt||'';
    state.reportingDataGeneration=meta.reportingDataGeneration||'';
    state.reportingDataCleanupPending=!!meta.reportingDataCleanupPending;
    restoreCoachRenameReferences(coachRenameReferences?.value);
    const nextData=defaultImportedDataState();
    const customData={};
    const legacySourceRecordIds=hydrateSourceCacheRecords(nextData,sourceRecords,customData);
    if(typeof restoreMonthlyBundles==='function') await restoreMonthlyBundles(nextData,stillActive);
    if(!stillActive())return false;
    if(Number(meta.controlRosterSchemaVersion||0)<CONTROL_ROSTER_SCHEMA_VERSION){
      if(nextData.retail) nextData.retail.controlRoster=[];
      if(nextData.referral) nextData.referral.controlRoster=[];
      state.importCache.lastError='Cached Control rosters used an older schema and were discarded; re-upload or rebuild from Control before categorizing.';
    }
    const nextBooks=defaultImportedBooksState();
    const legacyBookRecords=[];
    bookRecords.forEach(r=>{
      if(!r?.id) return;
      if(r.type==='sheet' || String(r.id).startsWith('sheet:')) return;
      if(r.type==='book' || String(r.id).startsWith('book:')){ const key=r.bookKey||String(r.id).slice(5); nextBooks[key]={...(nextBooks[key]||{}),...(r.value||{}),aoaBySheet:{}}; return; }
      legacyBookRecords.push(r); if(r.id) nextBooks[r.id]={...(nextBooks[r.id]||{}),...(r.value||{})};
    });
    // Migration path: legacy book records with aoaBySheet load correctly, are marked as
    // dirty sheet records, and get one scheduled schema save instead of being discarded.
    let migrated=legacySourceRecordIds.length>0;
    legacyBookRecords.forEach(r=>{ const sheets=r.value?.aoaBySheet||{}; Object.keys(sheets).forEach(sn=>{ markImportCacheDirty('sheet',`${r.id}:${sn}`,'legacy workbook sheet migration'); migrated=true; }); markImportCacheDirty('book',r.id,'legacy workbook metadata migration'); });
    state.data=nextData; state.books=nextBooks; state.customSources=Array.isArray(customSources?.value) ? customSources.value.map(c=>({...c,headers:customData[c.sourceKey]?.headers||c.headers||[],rows:customData[c.sourceKey]?.rows||c.rows||[],aoaBySheet:{}})) : []; Object.entries(customData).forEach(([key,val])=>{ if(!customSource(key)) state.customSources.push({...val,sourceKey:key,aoaBySheet:{}}); }); state.categorized=categorized?.value || state.categorized; state.teamIndexCache=restoreTeamIndex(teamIndex?.value); state.sourceMeta=sourceMeta?.value || meta.sourceMeta || {}; if(sourceSettings?.value) mergeSourceSettingsFromImportCache(sourceSettings.value); if(aliases?.value) restoreAliasesFromImportCache(aliases.value); state.importCache.meta={...meta,manifest:manifest?.value||meta.manifest}; state.importCache.generationId=state.importCache.meta.generationId||state.importCache.meta.manifest?.generationId||''; state.importCache.revision=Number(state.importCache.meta.revision||state.importCache.meta.manifest?.revision||0); state.importCache.status='loaded';
    if(typeof recoverAllStarPackageSettings==='function') recoverAllStarPackageSettings();
    const teamTotalsBefore=[teamTotalsPersistedIdentitySignature(state.data.retail.teamTotals),teamTotalsPersistedIdentitySignature(state.data.referral.teamTotals)];
    const teamTotalsIdentityMigrated=[state.data.retail.teamTotals,state.data.referral.teamTotals].some(ds=>(ds?.rows||[]).length && Number(ds.identitySchemaVersion||0)<TEAM_TOTAL_IDENTITY_SCHEMA_VERSION);
    revalidateRepAliases();
    state.data.retail.teamTotals=rebuildTeamTotalsIndex(state.data.retail.teamTotals||emptyTeamTotalsDataset('retail')); state.data.referral.teamTotals=rebuildTeamTotalsIndex(state.data.referral.teamTotals||emptyTeamTotalsDataset('referral')); afterImportedDataRestored('local IndexedDB import cache loaded',{deferRender:!!opts.deferRender}); if(!opts.deferRender) renderTeamTotalsImportControls();
    const teamTotalsIdentityChanged=teamTotalsBefore.some((signature,i)=>signature!==teamTotalsPersistedIdentitySignature(i===0?state.data.retail.teamTotals:state.data.referral.teamTotals));
    clearImportCacheDirty();
    legacySourceRecordIds.forEach(id=>markImportCacheDirty('deletedSource',id,'obsolete aggregate source cache migrated'));
    const compactedPackageCache=compactPackagedWorkbookViews({markDirty:true});
    if(Number(meta.version||0)<IMPORT_CACHE_SCHEMA_VERSION || migrated || compactedPackageCache){ ['retail:metadata','retail:sv2','retail:wiper','retail:controlRoster','retail:teamTotals','referral:metadata','referral:sv2','referral:wiper','referral:itac','referral:controlRoster','referral:teamTotals'].forEach(k=>markImportCacheDirty('source',k,'schema v8 migration')); markImportCacheDirty('misc','customSources','schema v8 migration'); markImportCacheDirty('misc','manifest','schema v8 migration'); migrated=true; }
    if(teamTotalsIdentityMigrated || teamTotalsIdentityChanged){ ['retail:teamTotals','referral:teamTotals'].forEach(k=>markImportCacheDirty('source',k,'canonical Team Totals coach-name migration')); migrated=true; }
    if(migrated){ legacyBookRecords.forEach(r=>{ markBookCacheDirty(r.id,'legacy cache migrated to sheet records'); }); if(!opts.deferRender) scheduleImportedDataSave(compactedPackageCache?'compacting duplicated packaged workbook cache':'legacy cache migrated to sheet records',{delay:500}); }
    if(state.reportingDataClearedAt) discardClearedReportingResults();
    if(state.reportingDataCleanupPending) await cleanupClearedReportingStorage();
    if(opts.showProgress) updateProgress('Local data loaded',100,{force:true});
    if(opts.showProgress) setTimeout(hideProgress,250);
    if(!opts.deferRender) await renderImportCacheStatus(migrated?'Loaded and scheduled one cache migration save.':'Loaded local IndexedDB data.');
    if(opts.alert) alert('Local IndexedDB data loaded.');
    return true;
  }catch(err){
    console.error('[Import Cache] Load failed',err);
    state.importCache.status='error'; state.importCache.lastError=String(err?.message||err);
    if(opts.showProgress) hideProgress();
    if(!opts.deferRender) await renderImportCacheStatus('Local cache load failed: '+state.importCache.lastError);
    if(opts.alert) alert('Could not load local IndexedDB data.');
    return false;
  }finally{
    if(db) db.close();
    state.importCacheLoading=false;
    if(state.importCachePostLoadSave && state.importCache.status==='loaded' && importCacheHasDirty()){
      state.importCachePostLoadSave=false;
      scheduleImportedDataSave('post-load cache migration',{delay:250});
    }else state.importCachePostLoadSave=false;
  }
}
function emptyCategorizedReportingData(){
  return {stats:{version:1,sources:{},builtAt:''},nondated:{headers:['Representative','Coach'],rows:[],builtAt:'',sourceStats:[]},dated:{headers:['Representative','Coach','Date'],rows:[],builtAt:'',sourceStats:[]},warnings:[],stale:false,staleReason:'',changedSources:[],sourceSignatures:{},fragments:{}};
}
function restoreCoachRenameReferences(snapshot){
  if(!snapshot?.id) return;
  state.coachRenameReferences=snapshot;
  try{
    if(localStorage.getItem('allStarCoachRenameApplied.v1')===snapshot.id) return;
    if(Array.isArray(snapshot.models)){ state.models=snapshot.models; localStorage.setItem(MODEL_KEY,JSON.stringify(state.models)); }
    if(Array.isArray(snapshot.orgs)){ state.orgs=snapshot.orgs; localStorage.setItem(ORG_BUILDER_KEY,JSON.stringify(state.orgs)); }
    if(Array.isArray(snapshot.researchItems)){ state.researchItems=snapshot.researchItems; persistResearchItemsToLocalStorage(); }
    if(Array.isArray(snapshot.selectedTeams)) state.selectedTeams=new Set(snapshot.selectedTeams);
    if(typeof snapshot.activeTeam==='string') state.activeTeam=snapshot.activeTeam;
    if(snapshot.runSettings) localStorage.setItem(RUN_SETTINGS_KEY,JSON.stringify(snapshot.runSettings));
    else if(typeof saveRunSettings==='function') saveRunSettings();
    if(Array.isArray(snapshot.runPresets)) localStorage.setItem(ALLSTAR_PRESET_KEY,JSON.stringify(snapshot.runPresets));
    localStorage.setItem('allStarCoachRenameApplied.v1',snapshot.id);
  }catch(error){ console.warn('[Import Cache] Coach-name settings recovered; local preference save will retry on reload.',error); }
}
function discardClearedReportingResults(){
  const cutoff=Date.parse(state.reportingDataClearedAt||'');
  for(const item of state.researchItems||[]){
    if(item.renderedResult && (!Number.isFinite(Date.parse(item.renderedResult.renderedAt)) || Date.parse(item.renderedResult.renderedAt)<=cutoff)) delete item.renderedResult;
  }
  if(state.reportingDataCleanupPending){
    clearResearchComputedCaches('reporting data cleared');
    state.lastRenderedReport=null;
  }
  if(typeof persistResearchItemsToLocalStorage==='function') try{ persistResearchItemsToLocalStorage(); }catch(error){ console.warn('[Import Cache] Saved-result pointers will be discarded again on reload.',error); }
}
async function invalidateAllStarRenderedData(reason='reporting data changed'){
  state.researchResultGeneration=Number(state.researchResultGeneration||0)+1;
  if(typeof invalidateSourceHealthCaches==='function')invalidateSourceHealthCaches();
  for(const key of ['researchRenderToken','researchRenderAllToken','researchPreviewCancel','researchWarmToken']) if(state[key]&&typeof state[key]==='object') state[key].cancelled=true;
  state.researchSaveGenerations?.clear?.();
  for(const chart of state.researchCanvasCharts?.values()||[]) chart?.destroy?.();
  state.researchCanvasCharts?.clear?.(); state.lastRenderedReport=null;
  clearResearchComputedCaches(reason);
  for(const item of state.researchItems||[]) delete item.renderedResult;
  try{ persistResearchItemsToLocalStorage(); }catch(error){ console.warn('[Import Cache] Research result references could not be saved after invalidation.',error); }
  for(const key of ['workArea','researchCanvas','researchFoundPreview','spreadsheetDataPreview']) if(els[key]) els[key].innerHTML='';
  if(els.workArea) els.workArea.innerHTML='<div class="empty">Reporting data changed. Run a report to use the updated data.</div>';
  window.AllStarWorkspaceNavigation?.invalidateReportingData?.();
  // Saved reports are historical records; their owner updates coach identities.
  // Only derived Research results are discarded here.
  await clearReportingDatabaseStores(RESEARCH_RENDER_DB,[RESEARCH_RENDER_META_STORE,RESEARCH_RENDER_CHUNK_STORE]);
}
async function clearReportingDatabaseStores(name,storeNames,deletions={}){
  // Do not create an empty version-1 database: its normal owner must create its
  // schema on first use. Existing databases retain all unrelated object stores.
  const db=await new Promise((resolve,reject)=>{
    let missing=false;
    const req=indexedDB.open(name);
    req.onupgradeneeded=()=>{ missing=true; req.transaction.abort(); };
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>missing?resolve(null):reject(req.error||new Error(`Could not open ${name}.`));
  });
  if(!db) return;
  try{
    const stores=[...new Set([...storeNames,...Object.keys(deletions)])].filter(key=>db.objectStoreNames.contains(key));
    if(!stores.length) return;
    const tx=db.transaction(stores,'readwrite'), done=idbTxDone(tx,`Clearing ${name}`); done.catch(()=>{});
    for(const key of storeNames) if(stores.includes(key)) tx.objectStore(key).clear();
    for(const [key,ids] of Object.entries(deletions)) if(stores.includes(key)) for(const id of ids) tx.objectStore(key).delete(id);
    await done;
  }finally{ db.close(); }
}
async function renameQualtricsCoachHistory(from,to){
  const frame=els.qualtricsEmailFrame?.contentWindow;
  if(typeof frame?.renameAllStarQualtricsCoach==='function') return frame.renameAllStarQualtricsCoach({from,to});
  const key=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase(),fromKey=key(from);
  if(!fromKey||!key(to))return;
  const db=await new Promise((resolve,reject)=>{
    let missing=false;const req=indexedDB.open('coachingEmailGeneratorDB');
    req.onupgradeneeded=()=>{missing=true;req.transaction.abort();};req.onsuccess=()=>resolve(req.result);req.onerror=()=>missing?resolve(null):reject(req.error);
  });
  if(!db)return;
  try{
    if(!db.objectStoreNames.contains('problemHistory'))return;
    const tx=db.transaction('problemHistory','readwrite'),done=idbTxDone(tx,'Renaming Qualtrics coach history');done.catch(()=>{});
    const req=tx.objectStore('problemHistory').openCursor();
    req.onsuccess=()=>{const cursor=req.result;if(!cursor)return;const row=cursor.value;let changed=false;for(const field of ['coach','team'])if(key(row[field])===fromKey){row[field]=to;changed=true;}if(changed)cursor.update(row);cursor.continue();};
    await done;
  }finally{db.close();}
}
async function cleanupClearedReportingStorage(){
  if(!state.reportingDataCleanupPending) return true;
  try{
    localStorage.removeItem('allStarReportList.v1');
    // These are independent databases, so the main transaction records a durable
    // cleanup marker first. Interrupted cleanup is retried on the next startup;
    // result readers never expose snapshots while that marker is present.
    await Promise.all([
      clearReportingDatabaseStores(RESEARCH_RENDER_DB,[RESEARCH_RENDER_META_STORE,RESEARCH_RENDER_CHUNK_STORE]),
      clearReportingDatabaseStores('allStarSavedReports.v1',['reports']),
      clearReportingDatabaseStores('coachingEmailGeneratorDB',['problemHistory'],{settings:['concernHistoryLoadedFile.v1']})
    ]);
    const db=await importCacheOpenDb();
    try{
      const tx=db.transaction(IMPORT_CACHE_META_STORE,'readwrite'), done=idbTxDone(tx); done.catch(()=>{});
      const store=tx.objectStore(IMPORT_CACHE_META_STORE), req=store.get('current');
      req.onsuccess=()=>{ if(req.result) store.put({...req.result,reportingDataCleanupPending:false}); };
      await done;
    }finally{ db.close(); }
    state.reportingDataCleanupPending=false;
    if(state.importCache.meta) state.importCache.meta.reportingDataCleanupPending=false;
    return true;
  }catch(error){
    state.importCache.lastError=`Reporting data was cleared; saved-result cleanup will retry when reopened. ${error?.message||error}`;
    console.warn('[Import Cache] Saved-result cleanup pending',error);
    return false;
  }
}
function resetAllStarReportingMemory(nextData,customSources){
  if(typeof invalidateSourceHealthCaches==='function')invalidateSourceHealthCaches();
  for(const key of ['researchRenderToken','researchRenderAllToken','researchPreviewCancel','researchWarmToken']) if(state[key]&&typeof state[key]==='object') state[key].cancelled=true;
  for(const token of state.researchActiveCalculations?.values()||[]) token.cancelled=true;
  state.researchSaveGenerations?.clear?.();
  for(const chart of state.researchCanvasCharts?.values()||[]) chart?.destroy?.();
  state.data=nextData; state.books=defaultImportedBooksState(); state.customSources=customSources;
  state.categorized=emptyCategorizedReportingData(); state.categorizedFragments={}; state.sourceMeta={}; state.teamIndexCache=null;
  state.selectedTeams=new Set(); state.activeTeam=''; state.teamSelectionInitialized=false;
  state.pendingRosterReassignment=null; state.lastRenderedReport=null; state.coachToolsPendingFiles=[]; state.coachRenameReferences=null;
  state.importJobHistory=[]; state.identityConflicts=[]; state.rosterDiagnostics={}; state.teamSummaryRevision='';
  state.researchEntityTable={signature:'',byRepKey:new Map(),byEntityId:new Map(),teamsById:new Map(),teamIdByKey:new Map(),nextRepId:1,nextTeamId:1};
  for(const key of ['criterionInputCache','compiledFilterCache','expressionCache','repCandidateCache','quarantineIndexCache','researchTraceStore','researchDrilldownStore','researchCanvasCharts','researchVirtualTables','researchConversationViewers']) state[key]?.clear?.();
  state.expressionStats=null; state.researchBuildingRowMeta=new WeakMap(); state.researchPerformanceRuns=[]; state.renderedLargeResearchCards=new Set();
  ['data','retail','referral','roster','teams'].forEach(bumpVersion);
  clearResearchComputedCaches('all reporting data cleared');
  afterImportedDataRestored('all reporting data cleared',{deferRender:true});
  discardClearedReportingResults();
  try{ const saved=JSON.parse(localStorage.getItem(RUN_SETTINGS_KEY)||'{}'); localStorage.setItem(RUN_SETTINGS_KEY,JSON.stringify({...saved,selectedTeams:[],activeTeam:''})); }catch(error){ console.warn('[Import Cache] Cleared team selection could not be saved.',error); }
  state.qualtricsAutoConnectSuppressed=true; state.qualtricsCoreBuildToken=id(); state.qualtricsCoreConnectedSignature=''; state.qualtricsCorePendingSignature='';
  // Unload the iframe to stop pending history writes and discard manually loaded
  // report rows. Opening it again reloads its preserved rules and preferences.
  if(els.qualtricsEmailFrame){ els.qualtricsEmailFrame.srcdoc=''; els.qualtricsEmailFrame.removeAttribute('src'); }
  state.qualtricsReady=false; state.qualtricsLoaded=false;
  if(typeof qualtricsGeneratorLoadPromise!=='undefined') qualtricsGeneratorLoadPromise=null;
  for(const node of document.querySelectorAll('#importModal input[type="file"]')) node.value='';
  for(const key of ['workArea','spreadsheetDataPreview','researchCanvas','researchFoundPreview','teamSelectGrid','teamManagerList','teamRepList']) if(els[key]) els[key].innerHTML='';
  for(const id of ['recentRunsList','recentRunComparison','fixTeamsReview','fixRepReview','teamRepList']){ const node=el(id); if(node) node.innerHTML=''; }
  if(els.workArea) els.workArea.innerHTML='<div class="empty">Reporting data cleared. Upload new files to create reports.</div>';
  if(els.qualtricsBridgeStatus) els.qualtricsBridgeStatus.textContent='Reporting data cleared. Saved rules and settings were kept.';
}
async function clearAllStarReportingData(){
  if(state.reportingDataClearing) return false;
  if(state.activeImportJob || state.centralSyncStageActive || state.coachRenameActive || state.coachToolsBatchImportRunning || state.importCacheLoading || state.startup?.running){
    alert('Wait for the current data operation to finish, then clear reporting data.'); return false;
  }
  if(!confirm('Clear all stored Allstar reporting data, imported workbooks, saved reports, Research results, and Qualtrics concern history? Application settings, models, mappings, rules, and preferences will be kept. Shared files used by other CoachTools apps will be kept and will not automatically reload into Allstar.')) return false;
  state.reportingDataClearing=true;
  if(state.batchDiscovering){state.batchDiscovering.cancelled=true;state.batchDiscovering.cancelRead?.();}
  const controls=[el('settingsClearAllDataBtn'),els.clearImportCacheBtn].filter(Boolean), disabled=controls.map(node=>node.disabled); controls.forEach(node=>node.disabled=true);
  if(state.importCacheSaveTimer){ clearTimeout(state.importCacheSaveTimer); state.importCacheSaveTimer=null; }
  let db,tx,committed=false;
  try{
    if(state.importCacheSavePromise) await state.importCacheSavePromise;
    const nextData=defaultImportedDataState();
    // Weekly calendar/unit mappings and custom source definitions are settings.
    for(const key of ['weeklyRetail','weeklyReferral']) nextData[key].config=importCacheClone(state.data[key]?.config||null);
    const customSources=normalizedCustomSourceDefinitions().map(source=>({...source,fileName:'',sheetName:'',selectedWorksheet:'',sheetNames:[],headers:[],rows:[],aoaBySheet:{}}));
    const savedAt=new Date().toISOString(),generation=id();
    const meta={id:'current',version:IMPORT_CACHE_SCHEMA_VERSION,controlRosterSchemaVersion:CONTROL_ROSTER_SCHEMA_VERSION,allstarModelSchemaVersion,allstarDataSchemaVersion,allstarSourceMappingVersion,savedAt,reason:'all reporting data cleared',rowCounts:{},totalRows:0,sheetCount:0,fileNames:{},customSourceCount:customSources.length,sourceMeta:{},revision:Number(state.importCache.revision||0)+1,generationId:generation,reportingDataGeneration:generation,reportingDataCleared:true,reportingDataClearedAt:savedAt,reportingDataCleanupPending:true};
    db=await importCacheOpenDb();
    tx=db.transaction([IMPORT_CACHE_META_STORE,IMPORT_CACHE_SOURCE_STORE,IMPORT_CACHE_BOOK_STORE,IMPORT_CACHE_MISC_STORE],'readwrite');
    const done=idbTxDone(tx,'Clearing Allstar reporting data'); done.catch(()=>{});
    const sources=tx.objectStore(IMPORT_CACHE_SOURCE_STORE),misc=tx.objectStore(IMPORT_CACHE_MISC_STORE),metadata=tx.objectStore(IMPORT_CACHE_META_STORE);
    metadata.clear(); sources.clear(); tx.objectStore(IMPORT_CACHE_BOOK_STORE).clear(); misc.clear();
    for(const key of ['weeklyRetail','weeklyReferral']) if(nextData[key].config) sources.put({id:key,value:nextData[key]});
    misc.put({id:'customSources',value:customSources});
    misc.put({id:'sourceSettings',value:(state.models||[]).map(model=>({id:model.id,sourceSettings:importCacheClone(model.sourceSettings||{})}))});
    misc.put({id:'aliases',value:importCacheClone({active:[...(state.repAliases||new Map()).values()],quarantined:state.quarantinedRepAliases||[],sourceArea:state.aliasSourceArea||''})});
    misc.put({id:'coachNameCorrections',value:importCacheClone(state.coachNameCorrections||[])});
    if(state.packageSettings) misc.put({id:'packageSettings',value:importCacheClone(state.packageSettings)});
    metadata.put(meta);
    await done; committed=true;
    state.reportingDataCleared=true; state.reportingDataClearedAt=savedAt; state.reportingDataGeneration=generation; state.reportingDataCleanupPending=true;
    state.centralSyncGeneration++; state.lifecycle.generation++;
    state.importCache={...state.importCache,meta,generationId:generation,revision:meta.revision,status:'saved',lastError:'',retryCount:0};
    clearImportCacheDirty(); state.importCacheSaveQueued=false; state.importCachePostLoadSave=false; state.importCacheSaveReasons=[];
    resetAllStarReportingMemory(nextData,customSources);
    state.coachToolsImportBatch=null;
    if(els.coachtoolsFiles)els.coachtoolsFiles.value='';
    if(els.coachtoolsImportSummary)els.coachtoolsImportSummary.textContent='Add files to start a batch.';
    renderCoachToolsImportReview();
    const cleaned=await cleanupClearedReportingStorage();
    renderAllStarAfterDataBatch({sourcesChanged:allSourceKeys(),teamsChanged:true,reason:'all reporting data cleared'});
    if(typeof renderSourceHealthOverview==='function') renderSourceHealthOverview();
    if(typeof refreshCoachNameManager==='function') refreshCoachNameManager();
    window.AllStarWorkspaceNavigation?.invalidateReportingData?.({clearPeople:true});
    await renderImportCacheStatus(cleaned?'All reporting data cleared. Settings were kept. Ready for new uploads.':state.importCache.lastError);
    return true;
  }catch(error){
    if(!committed) try{tx?.abort();}catch(_){}
    console.error('[Import Cache] Clear failed',error);
    const message=committed?'Reporting data was cleared, but part of the display refresh failed. Reopen Allstar to finish refreshing.':'Could not clear reporting data. Your previous data was kept. '+String(error?.message||error);
    state.importCache.lastError=message;
    alert(message);
    return committed;
  }finally{ if(db) db.close(); state.reportingDataClearing=false; controls.forEach((node,index)=>node.disabled=disabled[index]); if(!committed && importCacheHasDirty()) scheduleImportedDataSave('retry edits retained after failed clear'); }
}
// Keep the public name used by older links and integrations on the same path.
async function clearImportedDataIndexedDB(){ return clearAllStarReportingData(); }
async function requestImportCachePersistence(){
  if(!navigator.storage?.persist){ alert('This browser does not expose persistent storage requests. IndexedDB can still work, but browser cleanup rules may apply.'); return false; }
  try{
    const already=await navigator.storage.persisted?.();
    const granted=already || await navigator.storage.persist();
    await renderImportCacheStatus(granted ? 'Persistent storage is enabled for this report.' : 'Persistent storage was not granted by the browser.');
    alert(granted ? 'Persistent storage is enabled for this report.' : 'The browser did not grant persistent storage. The cache can still save, but may be easier for the browser to clear under storage pressure.');
    return granted;
  }catch(err){ console.error('[Import Cache] Persistence request failed',err); alert('Persistent storage request failed.'); return false; }
}
async function loadImportCacheOnStartup(opts={}){
  try{
    const meta=await importCacheReadMeta();
    state.importCache.meta=meta||null;
    if(!opts.deferRender) await renderImportCacheStatus(meta ? 'Found saved local import data. Loading it automatically...' : 'No saved local import data yet.');
    if(!meta) return false;
    const loaded=await loadImportedDataFromIndexedDB({showProgress:!!opts.showProgress,deferRender:!!opts.deferRender,generation:opts.generation});
    if(loaded && !opts.deferRender) await renderImportCacheStatus('Automatically loaded the last valid local import cache.');
    return loaded;
  }catch(err){
    console.warn('[Import Cache] Startup check failed',err);
    state.importCache.status='error'; state.importCache.lastError=String(err?.message||err);
    if(!opts.deferRender) await renderImportCacheStatus('Could not check or auto-load local IndexedDB cache: '+state.importCache.lastError);
    return false;
  }
}
