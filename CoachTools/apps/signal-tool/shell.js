(()=>{
'use strict';
const $=id=>document.getElementById(id),E=SignalEngine;
const views={research:'Coaching Research',usage:'Qualtrics Usage',analytics:'Trends & Analytics',strategy:'Most Successful Strategies',tracking:'Trend Tracking',library:'Signal Room',daily:'Build report',atlas:'Atlas',correlations:'Original Correlations'};
let kpi='Cash',data=E.parse(),source={},sample=false,seq=0,current='',status='MyOne',busy=false,hideMsg,requestedRoom='library';
const frame=$('original');
const note=window.signalNotice=msg=>{
 $('feedback').textContent=String(msg);$('feedback').hidden=false;clearTimeout(hideMsg);
 hideMsg=setTimeout(()=>$('feedback').hidden=true,6000)
};
function goto(view){
 if(!views[view])return;
 const room=['library','daily','atlas','correlations'].includes(view);
 if(room){
  requestedRoom=view;
  if(!frame.dataset.loaded){
   frame.dataset.loaded='1';
   if(window.signalOffline)frame.srcdoc=window.signalOffline();
   else frame.src='signal-room.html';
  }else frame.contentWindow.postMessage({action:'signal-route',page:view},'*');
 }
 document.querySelectorAll('#stage>.pane').forEach(p=>p.hidden=p.id!==(room?'room':view));
 document.querySelectorAll('#nav button').forEach(b=>b.classList.toggle('is-on',b.dataset.go===view));
 if(current!==view)$('stage').scrollTop=0;
 $('currentView').textContent=views[view];current=view;
 if(innerWidth<850)$('workspace').classList.remove('open');
}
window.signalNavigate=goto;
window.addEventListener('message',e=>{
 if(e.source!==frame.contentWindow||!e.data)return;
 if(e.data.action==='signal-ready')frame.contentWindow.postMessage({action:'signal-route',page:requestedRoom},'*');
 if(e.data.action==='signal-analyze'&&e.data.dataset){
  SignalTrends.setData('room',e.data.dataset);SignalTrends.select('room','analytics');goto('analytics');
 }
 if(e.data.action==='signal-tab')goto(e.data.page);
});
function draw(reset=false){
 $('connection').textContent=sample?'Sample workspace':status;
 $('mode').textContent=sample?(window.privateSignal?'Illustrative coaches · Private workbook examples':'Fictional sample'):status;
 $('sourceStats').textContent=Number(data.stats.length).toLocaleString()+' rep weeks · '+Number(data.events.length).toLocaleString()+' coachings';
 $('demo').textContent=sample?'Exit sample':'Try sample data';
 $('refresh').disabled=sample;
 document.querySelectorAll('[data-kpi]').forEach(b=>b.classList.toggle('is-on',b.dataset.kpi===kpi));
 SignalResearch.setData(data,SignalUsage.getData(),kpi,sample,reset);
}
async function reload(){
 const token=++seq;
 status='Reading MyOne…';data=E.parse();source={};draw(true);
 try{
  if(!window.CoachToolsAppData)throw Error('Standalone');
  const rows=await CoachToolsAppData.getMany(['weeklyRetail','documentedCoaching'],{progressUi:false,appId:'signal-tool'});
  if(token!==seq||sample)return;
  source=rows;data=E.parse(rows.weeklyRetail,rows.documentedCoaching);
  status=(data.stats.length||data.events.length)?'MyOne · current scope':'No shared uploads';
 }catch(e){
  if(token!==seq||sample)return;
  status='Standalone • local files';if(e.message!=='Standalone')note('Shared data unavailable. Load exports under Sources & local imports.');
 }
 draw(true);
}
const reads={};
window.signalLocalImport=async(type,file)=>{
 if(sample){note('Exit the sample before loading your own sources.');return}
 const token=seq,run=reads[type]=1+(reads[type]||0);
 try{
  const w=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:false});
  if(token!==seq||reads[type]!==run)return;
  const next={workbook:{sheets:w.SheetNames,data:Object.fromEntries(w.SheetNames.map(name=>[name,{aoa:XLSX.utils.sheet_to_json(w.Sheets[name],{header:1,defval:'',blankrows:false,raw:true})}]))}};
  const alt={...source,[type]:next},parsed=E.parse(alt.weeklyRetail,alt.documentedCoaching);
  if(!(type==='weeklyRetail'?parsed.stats:parsed.events).length)throw Error('No compatible rows. Check the file type and headers.');
  source=alt;data=parsed;status='Local override';draw(true);note('Loaded '+file.name);
 }catch(e){note(e.message)}
};
function exit(){
 if(!sample)return;
 busy=true;sample=false;
 if(SignalUsage.isDemo?.())SignalUsage.exitDemo();
 busy=false;
 if(window.privateSignal){location.hash='live';location.reload();return}
 reload();
}
async function simulate(){
 if(sample)return exit();
 ++seq;const s=signalSample();
 busy=true;sample=true;
 try{
  data=E.parse(s.stats,s.events);
  SignalUsage.loadDemo(s.periods,s.teams);draw(true);
  if(window.privateSignal){
   SignalStrategy.loadDemo(window.privateSignal.strategy);
   const file=new File([Uint8Array.from(atob(window.privateSignal.trend),c=>c.charCodeAt(0))],'Trend Tracking.xlsx');
   await SignalTrends.loadDemo(file);
  }
  SignalTrends.select('coaches','analytics');goto('research');
 }finally{busy=false}
}
$('nav').innerHTML=Object.entries(views).map(([id,title],i)=>`${i===0?'<div class="section">Explore</div>':i===5?'<div class="section">Original workspace</div>':''}<button data-go="${id}"><span>${['◉','▥','⌁','▦','◷','◫','▤','◎','↗'][i]}</span>${title}</button>`).join('');
$('collapse').onclick=()=>$('workspace').classList.toggle(innerWidth<850?'open':'minimal');
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-go],[data-kpi]');if(!b)return;
 if(b.dataset.go)goto(b.dataset.go);
 else{kpi=b.dataset.kpi;draw()}
});
$('refresh').onclick=reload;$('demo').onclick=simulate;
SignalResearch.mount($('research'));
SignalTrends.mount($('tracking'),$('analysisMount'));
SignalStrategy.mount($('strategy'));SignalUsage.mount($('usage'));
window.addEventListener('signal-usage-change',()=>{
 if(busy)return;
 if(sample&&SignalUsage.isDemo&&!SignalUsage.isDemo())return exit();
 draw();
});
goto('research');
if(window.privateSignal&&location.hash!=='#live')simulate();
else reload();
try{window.CoachToolsAppData?.subscribe(['weeklyRetail','documentedCoaching'],()=>{if(!sample)reload()})}catch{}
})();
