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
graph.className='btn';graph.textContent='Analyze dataset ↗';
graph.onclick=()=>{
 const d=SR.getDataset();
 if(!d){document.getElementById('datasetSelect').focus();UI.toast('Choose a dataset first.');return}
 const cols=d.columns.filter(c=>c.type!=='category');
 const group=d.groupColumnId||d.regionColumnId;
 let rows=d.rows;
 if(group){
  const names=[...new Set(rows.map(r=>r.values[group]))];
  if(names.length>1){
   const choice=prompt('Select one group by number\n'+names.map((n,i)=>(i+1)+' · '+n).join('\n'));
   if(!choice||!names[Number(choice)-1])return;
   rows=rows.filter(r=>r.values[group]===names[Number(choice)-1]);
  }
 }
 const dataset={name:d.name+' · Signal Room',rows:rows.map(r=>Object.fromEntries([['date',r.date],...cols.map(c=>[c.name,r.values[c.id]??r.values[c.key]])])),units:Object.fromEntries(cols.map(c=>[c.name,c.type==='percent'?'%':''])),labelKey:d.period==='week'?undefined:'date'};
 send({action:'signal-analyze',dataset});
};
toolbar?.append(graph);
window.addEventListener('message',e=>{
 if(e.source!==parent||e.data?.action!=='signal-route')return;
 if(e.data.page==='roomHelp')return document.getElementById('helpBtn')?.click();
 if(allowed.has(e.data.page))UI.navigate(e.data.page);
});
window.signalHostPage=page=>{if(allowed.has(page))send({action:'signal-current',page})};
window.signalBoot.then(()=>send({action:'signal-ready'})).catch(()=>send({action:'signal-error'}));
})();
