(()=>{
'use strict';
const $=id=>document.getElementById(id),E=SignalEngine,N=SignalNavigation,S=SignalSources,M=SignalModel;
const frame=$('original'),keys=S.keys;
let kpi='Cash',lane='retail',sample=false,current='',requestedRoom='',ready=false,busy=false;
let data=E.parse(),buckets={},overrides={},sourceName='MyOne',job,hideMsg,reloadTimer,progressState={},fields={},pendingHelp=false;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const note=window.signalNotice=msg=>{
 $('feedback').textContent=String(msg);$('feedback').hidden=false;clearTimeout(hideMsg);
 hideMsg=setTimeout(()=>$('feedback').hidden=true,6000);
};
function progress(key,status,rows){
 progressState[key]={status,rows};
 const n=Object.values(progressState).filter(x=>!['Reading','Waiting','Preparing'].includes(x.status)).length;
 const line=$('loadState');
 line.hidden=false;line.querySelector('span').textContent=`${S.labels[key]||'Signal Room'} · ${status} · ${Number(rows||0).toLocaleString()} rows · ${Math.min(n,4)} of 4 sources checked`;
 line.querySelector('progress').max=4;line.querySelector('progress').value=Math.min(4,n);
 const out=document.querySelector('[data-source-status="'+key+'"]');if(out)out.textContent=status+' · '+rows.toLocaleString();
}
let linkedRoom='',routeParams={},extraOpen=false;
function send(page,params={}){
 frame.contentWindow.postMessage({action:'signal-route',page,...params},location.protocol==='file:'||location.origin==='null'?'*':location.origin);
}
function requestRoom(page,params={}){
 requestedRoom=page;routeParams=params;
 if(!frame.dataset.loaded){
  frame.dataset.loaded='1';frame.dataset.signalFrame='1';
  if(window.signalOffline)frame.srcdoc=window.signalOffline();
  else frame.src='signal-room.html?integrated=1';
 }else if(ready){send(page,params);if(pendingHelp){send('roomHelp');pendingHelp=false}}
}
function extras(on,navigate=true){
 extraOpen=on;
 $('corrExtras').hidden=!on;
 $('room').hidden=!on;
 document.querySelector('[data-corr="extra"]')?.setAttribute('aria-expanded',String(on));
 if(on){
  if(navigate)requestRoom('correlations',{id:document.querySelector('#analysisMount [data-key="active"]')?.value==='room'?linkedRoom:''});
  $('corrExtras').scrollIntoView({block:'start'});
 }else $('stage').scrollTop=0;
}
function roomPicker(items,selected){
 $('corrPicker')?.close();
 const d=document.createElement('dialog');
 d.id='corrPicker';d.className='sb-dialog';d.setAttribute('aria-label','Saved datasets');
 d.innerHTML=`<div class="sb-line"><h2>Saved datasets</h2><button aria-label="Close" data-close>×</button></div>
 ${items.length?`<p>Choose a Signal Room dataset to use with the same ranking, pair comparisons and graphs.</p>
 <label>Dataset<select id="corrSource">${items.map(item=>`<option value="${esc(item.id)}" ${item.id===selected?'selected':''}>${esc(item.name)}</option>`).join('')}</select></label>
 <label hidden>Group<select id="corrGroup"></select></label><p id="corrMeta"></p>`:'<p>No saved datasets yet. Add one in Dataset Library or load a dated file directly.</p>'}
 <div class="sb-actions"><button data-go="library">Dataset Library</button>${items.length?'<button class="sb-blue" id="corrRun">Compare measures</button>':''}</div>`;
 d.onclose=()=>d.remove();document.body.append(d);
 const refresh=()=>{
  const item=items.find(x=>x.id===$('corrSource').value);
  $('corrGroup').parentElement.hidden=item.groups.length<2;
  $('corrGroup').replaceChildren(...item.groups.map(n=>new Option(n||'Unlabeled',n)));
  $('corrMeta').textContent=item.count.toLocaleString()+' rows · '+item.metrics+' measures · '+item.period+(item.groups.length>1?' · Choose one group to avoid mixing overlapping dates.':'');
 };
 if(items.length){$('corrSource').onchange=refresh;refresh()}
 d.onclick=e=>{
  if(e.target.closest('#corrRun')){requestRoom('analyze',{id:$('corrSource').value,group:$('corrGroup').value});d.close()}
  else if(e.target.closest('button'))d.close();
 };
 d.showModal();
}
$('analysisMount').addEventListener('click',e=>{
 const which=e.target.closest('[data-corr]')?.dataset.corr;
 if(which==='choose')requestRoom('catalog',{id:linkedRoom});
 if(which==='extra')extras(true);
});
$('corrReturn').onclick=()=>{extras(false);document.querySelector('[data-corr="extra"]')?.focus({preventScroll:true})};
function present(){
 if(current==='research')SignalResearch.show();
 if(['analytics','tracking'].includes(current)){SignalResearch.graphs();SignalTrends.show(current)}
 if(current==='history'){
  $('history').innerHTML='<div class="rs-heading"><h2>Usage trends</h2><button data-go="usage">Back to Usage</button></div>'+SignalUsage.history();
  SignalResearch.history();
 }
}
function goto(id){
 // Keep both bookmark names, with a single entry and one set of ranked results.
 if(id==='correlations')id='analytics';
 if(id==='categories')id='causes';
 if(id==='roomHelp'){
  pendingHelp=true;
  if(ready&&N.legacy.has(current)){send('roomHelp');pendingHelp=false;return}
  id='library';
 }
 if(id!=='analytics'&&!Object.hasOwn(N.titles,id))return;
 if(current==='usage'&&['research','history','analytics','tracking'].includes(id)){
  SignalResearch.syncSelection(SignalUsage.boardScope(),id==='research');
 }
 const room=N.legacy.has(id);
 extraOpen=false;$('corrExtras').hidden=true;
 if(room)requestRoom(id);
 else if(!ready)requestedRoom='';
 document.querySelectorAll('#stage>.pane').forEach(p=>p.hidden=p.id!==(room?'room':id));
 if(current!==id)$('stage').scrollTop=0;
 current=id;N.show(id);present();
}
window.signalNavigate=goto;
window.addEventListener('message',e=>{
 if(e.source!==frame.contentWindow||!e.data)return;
 const {action,page,dataset}=e.data;
 if(action==='signal-ready'){
  ready=true;if(requestedRoom)send(requestedRoom,routeParams);if(pendingHelp){send('roomHelp');pendingHelp=false}
 }
 if(action==='signal-error')note('The report workspace could not open. Your usage boards remain available.');
 if(action==='signal-current'&&ready&&N.legacy.has(page)&&(N.legacy.has(current)||extraOpen)){
  if(page==='correlations'){
   if(current!=='analytics'){goto('analytics');extras(true,false)}
  }else if(extraOpen){
   extraOpen=false;
   $('corrExtras').hidden=true;$('analytics').hidden=true;$('stage').scrollTop=0;
   current=page;N.show(page);
  }else {current=page;N.show(page)}
 }
 if(action==='signal-catalog'&&Array.isArray(e.data.items)&&(current==='analytics'||N.legacy.has(current)))roomPicker(e.data.items,e.data.selected);
 if(action==='signal-data-note')note(e.data.message);
 if(action==='signal-analyze'&&dataset&&(current==='analytics'||N.legacy.has(current))){
  if(!SignalTrends.setData('room',dataset,true)){note('No usable measures for this selection. Check the saved dataset or choose another.');present();return}
  linkedRoom=e.data.id;
  SignalTrends.select('room','analytics');goto('correlations');$('stage').scrollTop=0;
 }
 if(action==='signal-tab')goto(page);
});
function draw(reset=false,paint=true,refocus=false){
 $('connection').textContent=sample?'Sample workspace':sourceName;
 $('mode').textContent=sample?'Fictional sample':sourceName;
 $('sourceStats').textContent=`${data.stats.length.toLocaleString()} rep-weeks · ${data.events.length.toLocaleString()} sessions · ${(data.checklist?.length||0).toLocaleString()} checks`;
 $('demo').textContent=sample?'Exit sample':'Try sample data';
 $('refresh').disabled=sample;
 document.querySelectorAll('[data-kpi]').forEach(b=>b.classList.toggle('is-on',b.dataset.kpi===kpi));
 const usage=SignalUsage.getData();
 M.refresh(data,usage,kpi,sample);
 SignalUsage.setKpis(M.maps,kpi,paint);
 SignalResearch.setData(M.resolved,SignalUsage.getData(),kpi,sample,reset);
 if(refocus){
  if(current==='analytics')SignalResearch.graphs();
  SignalTrends.focusPerformance(kpi);
 }
 present();
}
window.signalRefreshBoard=()=>draw();
const views=new WeakMap();
function loadingLane(value){
 for(const id of ['usage','research','history','analytics','tracking']){
  if(value)$(id).setAttribute('aria-busy','true');else $(id).removeAttribute('aria-busy');
 }
 if(value){
  const bar=$('loadState');bar.hidden=false;
  bar.querySelector('span').textContent='Preparing Weekly '+(lane==='referral'?'Referral':'Retail')+' and matching coaching dates…';
  bar.querySelector('progress').removeAttribute('value');
 }
}
function cancel(){if(job)job.abort();loadingLane(false);clearTimeout(reloadTimer);job=new AbortController();return job.signal}
async function commit(next,signal){
 const target=lane;
 let prepared=views.get(next);
 if(!prepared){prepared={};views.set(next,prepared)}
 let base=prepared[target];
 if(!base){
  const large=(next.documentedCoaching?.events?.length||0)>5000;
  const long=large||(next[target==='referral'?'weeklyReferral':'weeklyRetail']?.stats?.length||0)>5000;
  if(long)loadingLane(true);
  try{
   base=large?await S.combineLarge(next,target,signal):S.combine(next,target);
   signal.throwIfAborted();
   const index=SignalOutcomes.index([]);
   let start=performance.now();
   for(let i=0;i<base.stats.length;i+=3500){
    index.add(base.stats.slice(i,i+3500));
    if(i+3500<base.stats.length&&performance.now()-start>=10){
     await S.pause();signal.throwIfAborted();start=performance.now();
    }
   }
   base.index=index;
   prepared[target]=base;
  }finally{if(long&&!signal.aborted)loadingLane(false)}
 }
 signal.throwIfAborted();
 buckets=next;data=base;
 $('loadState').hidden=true;
 sourceName=Object.keys(overrides).length?'Local overrides':keys.some(k=>buckets[k]?.status==='Error')?'Check sources':keys.some(k=>buckets[k]?.valid)?'MyOne · current scope':'No shared uploads';
 draw(true);
}
async function reload(keepLocal=false){
 const signal=cancel();progressState={};
 if(!keepLocal)overrides={};
 sourceName='Reading MyOne…';data=E.parse();buckets={};draw(true);
 const adapter=rootAdapter(),next={};
 try{
  if(!adapter&&!Object.keys(overrides).length)throw Error('Standalone');
  await adapter?.ready?.({signal,appId:'signal-tool'});signal.throwIfAborted();
  const first=lane==='retail'?'weeklyRetail':'weeklyReferral';
  for(const key of [first,'documentedCoaching','checklist',first==='weeklyRetail'?'weeklyReferral':'weeklyRetail']){
   signal.throwIfAborted();await S.pause();
   if(!adapter&&!overrides[key]){next[key]=S.fresh(key);progress(key,'No rows',0);continue}
   try{
    next[key]=await S.collect(key,{adapter,signal,payload:overrides[key],field:fields[key],progress});
   }catch(err){
    signal.throwIfAborted();
    if(/scope|abort|changed/i.test(err.message))throw err;
    next[key]={...S.fresh(key),status:'Error',error:err.message};progress(key,'Error',0);
   }
  }
  signal.throwIfAborted();
  await commit(next,signal);
 }catch(err){
  if(signal.aborted)return;
  $('loadState').hidden=true;
  sourceName=err.message==='Standalone'?'Local files':'Shared sources unavailable';draw(true);
  if(err.message!=='Standalone')note(err.message+' · Review sources or refresh.');
 }
}
function rootAdapter(){return window.CoachToolsAppData||null}
window.signalLocalImport=async(key,file)=>{
 if(sample){note('Exit the sample before loading personal data.');return}
 if(!keys.includes(key))return;
 const signal=cancel();
 try{
  const w=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:false});
  const sheets=[],tables=Object.create(null),skipped=[];
  for(const name of w.SheetNames){
   signal.throwIfAborted();
   try{
    const aoa=XLSX.utils.sheet_to_json(w.Sheets[name],{header:1,defval:'',blankrows:false,raw:true});
    if(aoa.length){tables[name]={aoa};sheets.push(name)}
    else skipped.push(name);
   }catch{skipped.push(name)}
   await S.pause();
  }
  const payload={workbook:{sheets,data:tables}};
  const result=await S.collect(key,{signal,payload,field:fields[key],progress});
  if(!result.valid)throw Error('No compatible rows. Check headers and dates.');
  signal.throwIfAborted();
  overrides[key]=payload;
  if(!Object.keys(buckets).length&&rootAdapter())await reload(true);
  else await commit({...buckets,[key]:result},signal);
  note('Loaded '+file.name+' · '+result.valid.toLocaleString()+' rows'+(skipped.length?' · '+skipped.length+' unreadable or empty sheets skipped.':''));
 }catch(e){if(!signal.aborted){$('loadState').hidden=true;note(e.message)}}
};
async function simulate(){
 if(sample){
  busy=true;sample=false;SignalUsage.exitDemo();busy=false;
  if(window.privateSignal){location.hash='live';location.reload();return}
  goto('usage');await reload(true);return;
 }
 const signal=cancel(),s=signalSample();
 busy=true;sample=true;
 try{
  $('loadState').hidden=true;
  const next={};
  for(const [k,payload] of Object.entries({weeklyRetail:s.stats,weeklyReferral:s.referral||[],documentedCoaching:s.events,checklist:s.checks||[]}))next[k]=await S.collect(k,{signal,payload});
  SignalUsage.loadDemo(s.periods,s.teams);goto('usage');
  await commit(next,signal);
  if(window.privateSignal){
   SignalStrategy.loadDemo(window.privateSignal.strategy);
   await SignalTrends.loadDemo(new File([Uint8Array.from(atob(window.privateSignal.trend),c=>c.charCodeAt(0))],'Weekly example.xlsx'));
  }
 }finally{busy=false}
}
function sourcesDialog(){
 const d=document.createElement('dialog');d.className='sb-dialog sb-detail';
 const weekly=lane==='retail'?'weeklyRetail':'weeklyReferral';
 const q=data.info;
 d.innerHTML=`<div class="sb-line"><h2>Sources & status</h2><button aria-label="Close" data-dismiss>×</button></div>
 <p>${sample?'Sample data is isolated. Exit the sample to use your own files.':'MyOne loads the current view in batches. A local file replaces only its own source in Signal until Refresh.'}</p>
 ${keys.map(key=>{
  const b=buckets[key],p=progressState[key];
  return `<div class="sb-source"><div><b>${S.labels[key]}</b><small data-source-status="${key}">${esc(b?.status||p?.status||'Waiting')} · ${Number(b?.valid||p?.rows||0).toLocaleString()} rows · ${b?.chunks||0} batches ${!sample&&overrides[key]?' · Local':''}</small>${b?.error?'<small>'+esc(b.error)+'</small>':''}</div>
   ${!sample?`<label>Choose local file<input aria-label="${S.labels[key]} local file" type="file" data-source-key="${key}" accept=".xlsx,.xls,.csv"></label>`:''}</div>`
 }).join('')}
 <h3>Weekly ${lane==='retail'?'Retail':'Referral'}</h3>
 <p>${data.owners.length} recognized owners · ${q.from||'—'} through ${q.to?E.shift(q.to,6):'—'} · ${q.noVolume} without usable counts · ${q.missingDate} missing dates · ${q.missingOwner} missing owners · ${q.missingRep} missing reps.</p>
 ${!sample&&q.fields?.length?`<label>Coach column<select id="ownerField"><option value="">Automatic · Prefer Job Coach</option>${q.fields.map(name=>`<option ${fields[weekly]===name?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`:''}
 <p>Weekly rates use pooled counts. Only complete Sunday–Saturday weeks align with a board. Choose Options for a separate weekly reference. ${(data.checklist||[]).filter(x=>!x.coach).length} checklist records have no unique owner in this lane.</p>
 <div class="sb-actions"><button data-dismiss>Close</button>${!sample?'<button class="sb-blue" data-refresh>Refresh shared data</button>':''}</div>`;
 d.onclick=e=>{if(e.target.closest('[data-dismiss]'))d.close();if(e.target.closest('[data-refresh]')){d.close();reload()}};
 d.onchange=e=>{const el=e.target;if(el.files?.[0]){d.close();signalLocalImport(el.dataset.sourceKey,el.files[0])}
  if(el.id==='ownerField'){fields[weekly]=el.value;d.close();reload(true)}};
 d.onclose=()=>d.remove();document.body.append(d);d.showModal();
}
window.signalSourcesDialog=sourcesDialog;
N.init();
$('collapse').onclick=()=>$('workspace').classList.toggle(innerWidth<850?'open':'minimal');
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-go],[data-kpi]');if(!b)return;
 if(b.dataset.go)goto(b.dataset.go);
 else{kpi=b.dataset.kpi;draw(false,true,true)}
});
$('lane').onchange=async e=>{
 lane=e.target.value;
 if(!Object.keys(buckets).length){if(!sample)reload(true);return}
 const signal=cancel();await commit(buckets,signal).catch(e=>{if(!signal.aborted){$('loadState').hidden=true;note(e.message)}});
};
$('refresh').onclick=()=>reload();$('demo').onclick=simulate;$('sources').onclick=sourcesDialog;
SignalResearch.mount($('research'));
SignalTrends.mount($('tracking'),$('analysisMount'));
SignalStrategy.mount($('strategy'));
$('history').addEventListener('click',e=>{if(!e.target.closest('[data-su-action]'))return;SignalUsage.click(e);goto(e.target.dataset.suAction==='view'?'usage':'history')});
$('history').addEventListener('change',e=>{if(e.target.hasAttribute('data-su')||e.target.hasAttribute('data-su-pin')){SignalUsage.change(e);present()}});
SignalUsage.mount($('usage'));
window.addEventListener('signal-usage-change',()=>{
 if(busy)return;
 if(sample&&!SignalUsage.isDemo())return simulate();
 draw(false,false);
});
let entry=location.hash.slice(1);
let opened=false;
function shortcut(key){
 if(key==='outcomes'){goto('usage');SignalUsage.openOutcomes();return}
 if(key==='analytics'||Object.hasOwn(N.titles,key))goto(key);
}
window.addEventListener('message',e=>{
 if(e.source!==parent||parent===window||e.data?.type!=='coachtools:open-view')return;
 entry=e.data.page;
 if(opened)shortcut(entry);
});
goto('usage');
if(window.privateSignal&&entry!=='live')simulate();
else reload().then(()=>{
 opened=true;shortcut(entry);
});
try{rootAdapter()?.subscribe(keys,()=>{
 if(sample)return;
 cancel();overrides={};data=E.parse();buckets={};sourceName='Refreshing scope…';draw(true);
 reloadTimer=setTimeout(()=>reload(),120);
})}catch{}
})();
