/* Enable the integrated layout only when the MyOne host explicitly requests it.
   Opening signal-room.html directly still provides the full original application. */
(function(){
'use strict';
if(parent===window||!window.signalEmbedded)return;
document.documentElement.classList.add('sr-integrated');
const toolbar=document.querySelector('.top-right');
const allowed=new Set([...document.querySelectorAll('.sidebar nav [data-page]')].map(b=>b.dataset.page));
const send=payload=>parent.postMessage(payload,location.protocol==='file:'||location.origin==='null'?'*':location.origin);
const graph=document.createElement('button');
graph.className='btn';graph.textContent='Explore correlations ↗';
const groupKey=d=>d.groupColumnId||d.regionColumnId;
function groupName(d,row){
 if(d.groupColumnId)return String(SR.groupOf(row,d)??'');
 const c=d.columns.find(c=>c.id===groupKey(d));
 return String(row.values?.[c?.id]??row.values?.[c?.key]??'');
}
function groups(d){
 if(!groupKey(d))return [];
 return [...new Set(d.rows.map(row=>groupName(d,row)))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
}
function catalog(id){
 const items=SR.state.datasets.map(d=>({id:d.id,name:d.name,count:d.rows.length,period:d.period,metrics:d.columns.filter(c=>c.type!=='category').length,groups:groups(d)}));
 send({action:'signal-catalog',items,selected:id||SR.getDataset()?.id});
}
function analyze(id,group){
 const d=SR.getDataset(id);
 if(!d){send({action:'signal-data-note',message:'Choose another dataset or add one to Dataset Library.'});return}
 const cols=d.columns.filter(c=>c.type!=='category');
 const names=groups(d);
 if(names.length>1&&!names.includes(group)){catalog(d.id);return}
 const rows=names.length>1?d.rows.filter(r=>groupName(d,r)===group):d.rows;
 const used=new Set(['date','partial']);
 const labels=cols.map((c,i)=>{
  const base=c.name||c.key||'Metric '+(i+1);
  let name=base,n=1;while(used.has(name))name=base+' ('+(++n)+')';
  used.add(name);return name;
 });
 const selected=names.length>1?' · '+(group||'Unlabeled'):'';
 const dataset={
  name:d.name+selected+' · Signal Room',
  rows:rows.map(r=>Object.fromEntries([['date',r.date],...cols.map((c,i)=>[labels[i],r.values[c.id]??r.values[c.key]])])),
  units:Object.fromEntries(cols.map((c,i)=>[labels[i],c.type==='percent'?'%':''])),
  labelKey:d.period==='week'?undefined:'date',
  notes:[(d.period==='week'?'Weekly':d.period==='day'?'Daily':'Dated')+' observations from Dataset Library'+selected+'. Reopen Saved datasets to refresh this selection.']
 };
 send({action:'signal-analyze',dataset,id:d.id});
}
graph.onclick=()=>{
 const d=SR.getDataset();
 if(!d){document.getElementById('datasetSelect').focus();UI.toast('Choose a dataset first.');return}
 analyze(d.id);
};
toolbar?.append(graph);
window.addEventListener('message',e=>{
 if(e.source!==parent||e.data?.action!=='signal-route')return;
 if(e.data.page==='catalog'||e.data.page==='analyze'){
  try{
   if(e.data.page==='catalog')catalog(e.data.id);
   else analyze(e.data.id,e.data.group);
  }catch{send({action:'signal-data-note',message:'Could not read this dataset. Choose another or check Data & sources.'})}
  return;
 }
 if(e.data.page==='correlations'&&e.data.id&&SR.getDataset(e.data.id)&&SR.getDataset()?.id!==e.data.id){
  const picker=document.getElementById('datasetSelect');
  if(picker&&[...picker.options].some(o=>o.value===e.data.id)){
   picker.value=e.data.id;picker.dispatchEvent(new Event('change',{bubbles:true}));
  }
 }
 if(e.data.page==='roomHelp')return document.getElementById('helpBtn')?.click();
 if(allowed.has(e.data.page))UI.navigate(e.data.page);
});
window.signalHostPage=page=>{if(allowed.has(page))send({action:'signal-current',page})};
window.signalBoot.then(()=>send({action:'signal-ready'})).catch(()=>send({action:'signal-error'}));
})();
