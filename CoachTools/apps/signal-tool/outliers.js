/* Compare activity totals and named-page mix separately. Pure functions are also exercised in Node. */
(function(root){
'use strict';
const finite=Number.isFinite;
const measures={mix:'Page mix',calls:'Calls listened',pages:'Pages visited',activity:'Activity / login',logins:'Logins'};
function quartile(sorted,p){
 if(!sorted.length)return null;
 const i=(sorted.length-1)*p,left=sorted[Math.floor(i)],right=sorted[Math.ceil(i)];
 return left+(right-left)*(i%1)
}
function namedVisits(period,named){
 const totals=new Map();
 for(const d of period?.details||[]){
  if(!named(d.page)||!finite(d.count)||d.count<=0)continue;
  if(!totals.has(d.email))totals.set(d.email,new Map());
  const pages=totals.get(d.email);
  pages.set(d.page,(pages.get(d.page)||0)+d.count);
 }
 return totals;
}
function topPages(totals,ids){
 const counts=new Map();
 for(const id of ids)for(const [page,v] of totals.get(id)||[])counts.set(page,(counts.get(page)||0)+v);
 return [...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
}
function analyze(people,visits,key){
 const distribution=new Map(),sums=new Map();
 if(key==='mix'){
  for(const {id} of people){
   const pages=visits.get(id);
   if(!pages)continue;
   let sum=0;for(const n of pages.values())sum+=n;
   if(sum<10)continue;
   const shares=new Map();
   for(const [name,n] of pages){shares.set(name,n/sum);sums.set(name,(sums.get(name)||0)+n/sum)}
   distribution.set(id,{shares,sum});
  }
 }
 const n=distribution.size;
 const peer=(id,name)=>n>1?Math.max(0,((sums.get(name)||0)-(distribution.get(id)?.shares.get(name)||0))/(n-1)):null;
 const results=[];
 for(const row of people){
  const dist=distribution.get(row.id);
  let value=row.a[key],reason='';
  if(key==='mix'){
   if(n<2||!dist)continue;
   let shared=0,largest=0;
   // Total variation distance = 1 - the shared probability mass. Each peer has equal weight.
   for(const [name,share] of dist.shares){
    const reference=peer(row.id,name);
    shared+=Math.min(reference,share);
    if(share-reference>largest){largest=share-reference;reason=name}
   }
   value=100*Math.max(0,Math.min(1,1-shared));
  }
  if(!finite(value))continue;
  results.push({id:row.id,name:row.name,value,raw:row,reason,dist});
 }
 const sorted=results.map(r=>r.value).sort((a,b)=>a-b);
 const mid=quartile(sorted,.5),q1=quartile(sorted,.25),q3=quartile(sorted,.75),width=q3-q1;
 const lo=q1-1.5*width,hi=q3+1.5*width,threshold=Math.max(30,Math.min(hi,mid+20));
 const enough=key==='mix'?sorted.length>=5:sorted.length>=8;
 for(const r of results){
  r.flag=!enough?'':key==='mix'?r.value>threshold?'Different':'':r.value>hi?'High':r.value<lo?'Low':'';
  r.delta=r.value-mid;
 }
 results.sort((a,b)=>Number(Boolean(b.flag))-Number(Boolean(a.flag))||(key==='mix'?b.value-a.value:Math.abs(b.delta)-Math.abs(a.delta))||a.name.localeCompare(b.name));
 const details=r=>[...sums].map(([name])=>{
  const personal=100*(r.dist?.shares.get(name)||0),other=100*peer(r.id,name);
  return {name,personal,other,diff:personal-other};
 }).sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff));
 return {key,results,mid,q1,q3,lo,hi,threshold,enough,details,sorted};
}
function create({host,esc,fmt,named,people,calc,active,selection,dialog,s}){
 let snapshots=new WeakMap(),chosen='all',selectedKey='',focus='',memo=null;
 const getVisits=p=>{
  if(!p)return new Map();
  if(!snapshots.has(p))snapshots.set(p,namedVisits(p,named));
  return snapshots.get(p);
 };
 const names=Object.keys(measures);
 function dataset(){
  const board=active(),ids=new Set(selection('').map(u=>u.email)),filter=new Set(selection().map(u=>u.email));
  const cacheKey=[SignalModel.revision,s.mode,JSON.stringify([...ids])].join('|');
  if(memo?.cacheKey!==cacheKey||memo.board!==board){
   const visits=getVisits(board),rows=people().filter(u=>ids.has(u.email)).map(u=>{
    const subset=new Set([u.email]);return {id:u.email,name:u.name,a:calc(board,subset)}
   });
   memo={cacheKey,board,tracks:names.map(k=>analyze(rows,visits,k))};
  }
  return {tracks:memo.tracks,filter};
 }
 const number=(value,key)=>!finite(value)?'—':key==='mix'?value.toFixed(1)+'%':key==='activity'?value.toFixed(2):fmt(value);
 const flag=tag=>`<span class="sb-flag ${tag}">${tag||'Compare'}</span>`;
 function paint(){
  const section=host.querySelector('#sb-outliers');
  if(!section)return;
  const {tracks,filter}=dataset();
  const cards=tracks.filter(d=>chosen==='all'||d.key===chosen).map(d=>{
   const rows=d.results.filter(x=>filter.has(x.id));
   const flagged=rows.filter(x=>x.flag),display=flagged.length?flagged:rows.slice(0,2);
   const mix=d.key==='mix';
   const hint=!rows.length?mix?'No comparable named-page visits. Check Specific Details.':'No measured values.':!d.enough?mix?'Need 5 people with at least 10 named visits each.':'Need at least 8 measured people.':!flagged.length?'No flags. Compare the largest differences.':'';
   return `<article class="sb-paper sb-out-card"><div class="sb-line"><h3>${measures[d.key]}</h3><b>${flagged.length} flagged</b></div>
    <small>${d.sorted.length} measured · ${mix?'Median difference':'Median'} ${number(d.mid,d.key)}</small>
    ${hint?'<p>'+esc(hint)+'</p>':''}
    <div class="sb-out-list">${display.map(x=>`<button data-case="${d.key}" data-account-key="${esc(x.id)}">
    <span>${flag(x.flag)} ${esc(x.name)}</span><b>${number(x.value,d.key)}</b>
    <small>${mix?esc(x.reason||'Inspect page mix'):esc((x.delta>0?'+':'')+number(x.delta,d.key)+' vs median')} →</small></button>`).join('')}</div></article>`;
  });
  section.innerHTML=`<div class="sb-line"><div><h2>Outliers</h2><p>Compare the After board with the selected team. Choose a name for the breakdown.</p></div>
   <button data-out-top>↑ Coach table</button></div>
   <div class="sb-actions">${['all',...names].map(k=>`<button data-out-filter="${k}" aria-pressed="${k===chosen}" class="${k===chosen?'su-active':''}">${measures[k]||'All measures'}</button>`).join('')}</div>
   <div class="sb-out-grid">${cards.join('')}</div>
   <details><summary>How are outliers identified?</summary><p>Activity flags need at least eight measured coaches. High and Low fall beyond 1.5 times the spread of the middle half. If that spread is zero, any departure from the shared value is flagged. Page mix compares each coach’s share of named visits with the average shares of everyone else. The difference is the share of visits that would need to move to another page to match peers. We require five people with at least ten named visits each. Flag a distance above 30% that also exceeds the upper outlier cutoff or the median plus 20 percentage points. Search narrows the displayed names and keeps the comparison group fixed. Higher usage alone does not indicate better results.</p></details>`;
 }
 function open(key,id){
  const {tracks}=dataset(),d=tracks.find(t=>t.key===key),r=d?.results.find(v=>v.id===id);
  if(!r)return;
  const mix=key==='mix',f=n=>number(n,key);
  const bar=(name,first,second,max,unit='')=>`<div class="sb-out-plot"><strong>${esc(name)}</strong>${[first,second].map((v,i)=>`<div><span>${i?mix?'Peers':'Median':'Coach'}</span><span class="sb-out-track"><i style="width:${Math.min(100,100*v/(max||1))}%"></i></span><b>${unit?v.toFixed(1)+unit:f(v)}</b></div>`).join('')}</div>`;
  const rank=1+d.sorted.filter(n=>n>r.value).length;
  let html=`<div class="sb-line"><h3>${measures[key]}</h3>${flag(r.flag)}</div>`;
  if(mix){
   const peers=d.details(r).slice(0,10),top=peers[0];
   html+=`<p><strong>${f(r.value)} of this coach’s page mix differs from peers.</strong> ${fmt(r.dist.sum)} named visits · ${d.sorted.length-1} other coaches. ${r.flag?'The flag threshold is '+f(d.threshold)+'.':''}</p>
   <p>Largest gap on <b>${esc(top.name)}</b> · ${top.personal.toFixed(1)}% of visits vs ${top.other.toFixed(1)}% for peers.</p>
   <div class="sb-out-charts">${peers.map(x=>bar(x.name,x.personal,x.other,Math.max(1,...peers.map(y=>Math.max(y.personal,y.other))),'%')).join('')}</div>`;
  }else{
   const a=r.raw.a,explain=key==='activity'?`${fmt(a.calls)} calls + ${fmt(a.pages)} pages across ${fmt(a.logins)} logins. Small login counts can amplify this ratio.`:'';
   const change=r.flag==='High'?'above the high cutoff of '+f(d.hi):r.flag==='Low'?'below the low cutoff of '+f(d.lo):'within the measured group';
   html+=`<p><strong>${f(r.value)} · ${change}.</strong> Rank ${rank} of ${d.sorted.length}. The middle half ranges from ${f(d.q1)} to ${f(d.q3)}. ${explain}</p>${bar(measures[key],r.value,d.mid,Math.max(...[r.value,d.mid,d.q3]))}
    <h3>Other usage measures</h3><div class="sb-out-charts">${tracks.filter(t=>t.key!=='mix'&&t.key!==key&&finite(a[t.key])&&finite(t.mid)).map(t=>bar(measures[t.key],a[t.key],t.mid,Math.max(a[t.key],t.mid,t.q3))).join('')}</div>`;
  }
  html+=`<p>${s.mode==='rate'&&!mix?'Counts normalized per 30 days. ':''}The comparison uses the whole selected team. Check job role, time off and coverage before interpreting a difference.</p><button class="sb-blue" data-out-go="${esc(id)}">Open coach details</button>`;
  const dbox=dialog(r.name,html);dbox.classList.add('sb-detail');dbox.setAttribute('data-coach-analysis',key);
 }
 return {paint,open,select(k){chosen=k;paint()},top:(p,ids)=>topPages(getVisits(p),ids)};
}
root.SignalOutliers={create,analyze,namedVisits,topPages};
})(globalThis);
