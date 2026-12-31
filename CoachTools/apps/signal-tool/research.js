(function(){
'use strict';
const E=SignalEngine,$=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const metrics=['Activity / login','Calls listened','Logins','Page visits','Matching sessions','Session share'],pct=['Cash','Wipers','Session share'];
const nf=new Intl.NumberFormat('en-US',{maximumFractionDigits:1});
const fmt=(n,k)=>!Number.isFinite(n)?'—':pct.includes(k)?(n*100).toFixed(2)+'%':k==='Activity / login'?n.toFixed(2):nf.format(n);
const sign=(v,k)=>!Number.isFinite(v)?'—':(v>0?'+':'')+(pct.includes(k)?(100*v).toFixed(2)+' pp':nf.format(v));
const diff=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?a-b:null;
const options=(list,v)=>list.map(([id,t])=>`<option value="${esc(id)}" ${id===v?'selected':''}>${esc(t)}</option>`).join('');
const read=(key,def)=>{try{return JSON.parse(localStorage.getItem('signal.research.'+key))??def}catch{return def}};
const save=(key,obj)=>{try{localStorage.setItem('signal.research.'+key,JSON.stringify(obj))}catch{}};
let source=E.parse(),usage={periods:[],teams:[]},links=new Map(),byCoach=new Map(),kpi='Cash',root,aliases=read('aliases',{}),demo=false,selectedName='',exportData=[],dataPending=true;
const defaults={include:'qualtrics',exclude:'',rule:'any',field:'',coach:'',group:'',from:'',to:'',basis:'coaches',normalize:false,confirm:false,focus:'Calls listened'};
let config={...defaults,...read('words',{})};
const uniq=x=>[...new Set(x)].sort();
const range=(d,a,b)=>d&&(!a||d>=a)&&(!b||d<=b);
let linkBasis='coaches',linkMeasure='Matching sessions';
function renderUsageLinks(maps){
 const anchor=$('#history .su-wrap');
 if(!anchor)return;
 let panel=$('#history #coaching-links');
 if(!panel){
  panel=document.createElement('section');panel.id='coaching-links';panel.className='rs rs-panel';
  anchor.before(panel);
 }
 const selected=new Set(usage.selected||[]);
 const periods=usage.periods.filter(p=>maps[p.id]).slice().sort((a,b)=>a.start.localeCompare(b.start));
 const points=periods.map(p=>{
  const all=p.users.filter(u=>selected.has(u.email)),users=all.filter(u=>maps[p.id][u.email]);
  const records=users.map(u=>maps[p.id][u.email]);
  let hits=0,n=0,num=0,den=0,measured=0;
  const seen=new Set();
  const rows=users.map((u,i)=>{
   const k=records[i],rate=E.div(k.num,k.den);
   if(!seen.has(k.coach)){
    if(Number.isFinite(k.hits)){measured++;hits+=k.hits;n+=k.sessions}
    if(k.den){num+=k.num;den+=k.den}
    seen.add(k.coach)
   }
   const values=E.measure([u],[],[],()=>false,false);
   return {...values,id:u.email,coach:k.coach,'Matching sessions':k.hits,'Session share':E.div(k.hits,k.sessions),[kpi]:rate}
  });
  return {date:p.start,end:p.end,id:p.id,rows,...E.measure(users,[],[],()=>false,false),'Matching sessions':measured?hits:null,'Session share':E.div(hits,n),[kpi]:E.div(num,den),hits,n,measured};
 });
 const cur=points.find(p=>p.id===usage.afterId),prior=points.find(p=>p.id===usage.beforeId);
 const changes=[];
 const columns=[...metrics.slice(0,4),kpi];
 if(cur&&prior&&prior.end<cur.date){
  const prev=new Map(prior.rows.map(r=>[r.id,r]));
  for(const r of cur.rows)if(prev.has(r.id))changes.push(Object.fromEntries([...columns,linkMeasure].map(k=>[k,diff(r[k],prev.get(r.id)[k])])));
 }
 const pairs=linkBasis==='coaches'?cur?.rows||[]:linkBasis==='periods'?points:changes;
 const ranked=columns.map(key=>({key,...E.corr(pairs,linkMeasure,key)})).sort((a,b)=>(b.r===null?-1:Math.abs(b.r))-(a.r===null?-1:Math.abs(a.r)));
 const desc=cur?`${cur.date} – ${cur.end} · ${cur.measured} coaches with session coverage · ${cur.measured?cur.hits+' of '+cur.n+' sessions matched':'No session data'} · ${fmt(cur[kpi],kpi)} ${kpi}`:'Set Current dates in Periods to link MyOne.';
 panel.innerHTML=`<div class="rs-heading"><h2>Coaching frequency & ${kpi}</h2><button data-link="research">Review rep outcomes →</button></div>
 <div class="rs-inline"><label>Words or phrases <input data-terms value="${esc(config.include)}" placeholder="qualtrics, call review"></label>
 <button class="accent" data-link="apply">Apply</button>
 <select aria-label="Coaching measure" data-link="metric">${options([['Matching sessions','Matching count'],['Session share','Share of coachings']],linkMeasure)}</select>
 <select aria-label="Compare coaching frequency" data-link="basis">${options([['coaches','Across coaches'],['periods','Across periods'],['changes','Change by coach']],linkBasis)}</select></div>
 <div><strong>${esc(desc)}</strong><p>${config.rule==='all'?'All':'Any'} phrases${config.exclude?' · Excluding '+esc(config.exclude):''}${config.field?' · '+esc(config.field):''}. Choose Review rep outcomes to edit search rules in Detailed study.</p></div>
 <div class="link-grid">${ranked.map(r=>`<div class="${r.key===kpi?'key-outcome':''}"><small>${esc(r.key)}</small><b>${r.r===null?'—':(r.r>0?'+':'')+r.r.toFixed(2)}</b><span>${r.n} pairs</span><i style="width:${Math.abs(r.r||0)*100}%;background:${r.r<0?'#b86a3e':'#17776b'}"></i></div>`).join('')}</div>
 <p>${linkMeasure} vs. each metric, ranked by absolute Pearson correlation. + moves together, − moves apart. At least three varying pairs required. ${linkBasis==='changes'?'Choose non-overlapping Prior and Current periods. ':linkBasis==='periods'?'Uses raw counts across uploads. Overlapping or unequal periods can distort comparisons. ':''}Small samples are exploratory. Association alone does not establish impact.</p>`;
 panel.querySelector('[data-link=metric]').onchange=e=>{linkMeasure=e.target.value;renderUsageLinks(maps)};
 panel.querySelector('[data-link=basis]').onchange=e=>{linkBasis=e.target.value;renderUsageLinks(maps)};
 panel.querySelector('[data-link=apply]').onclick=()=>{config.include=panel.querySelector('[data-terms]').value;if(!demo)save('words',{include:config.include,exclude:config.exclude,rule:config.rule});update()};
 panel.querySelector('[data-terms]').onkeydown=e=>{if(e.key==='Enter')panel.querySelector('[data-link=apply]').click()};
 panel.querySelector('[data-link=research]').onclick=()=>{
  config.include=panel.querySelector('[data-terms]').value;config.group='@selected';config.coach='';
  config.from='';config.to='';selectedName='';update();signalNavigate('research');
  document.querySelector('#rs-outcomes')?.scrollIntoView({block:'start'});
 };
}
function assemble(){
 links=SignalModel.links;
 const periods=usage.periods.filter(p=>p.start&&p.end&&p.end>=p.start).slice().sort((a,b)=>a.start.localeCompare(b.start));
 // Every upload refers to whole days and complete weeks. Index each date once,
 // then join the selected owners inside those buckets instead of scanning all
 // historical rows for every usage file.
 const ends=new Map();
 function eligibleWeek(week,start,end){
  if(start&&week<start)return false;
  if(!end)return true;
  if(!ends.has(week))ends.set(week,E.shift(week,6));
  return ends.get(week)<=end;
 }
 const matcher=E.conditions(config.include,config.exclude,config.rule);
 const test=e=>(!config.field||config.field===e.type)&&matcher(e);
 const memberSet=config.group==='@selected'?new Set(usage.selected||[]):config.group?new Set(usage.resolved?.[config.group]||[]):null;
 const allowed=new Set([...links.values()].filter(x=>!memberSet||memberSet.has(x.id)||memberSet.has(E.person(x.label).key)).map(x=>x.name).filter(Boolean));
 const accept=name=>(!config.coach||config.coach===name)&&(!memberSet||allowed.has(name));
 const acceptUser=u=>{
  const id=E.fold(u.email||u.name),coach=links.get(id)?.name;
  return (!config.coach||coach===config.coach)&&(!memberSet||memberSet.has(id)||memberSet.has(E.person(u.name).key));
 };
 const stats=source.stats.filter(r=>accept(r.coach)&&eligibleWeek(r.week,config.from,config.to));
 const events=source.events.filter(r=>accept(r.coach)&&range(r.date,config.from,config.to));
 const eventDays=E.group(events,'date');
 const sw=E.group(stats,'week'),ew=E.group(events,'week'),cw=E.group((source.checklist||[]).filter(r=>accept(r.coach)&&r.coach&&range(r.date,config.from,config.to)),'week');
 const weekly=uniq([...sw.keys(),...ew.keys(),...cw.keys()]).map(date=>({date,'Checklist items':cw.get(date)?.length??null,'Checklist served':cw.get(date)?.filter(x=>x.served).length??null,...E.measure([],sw.get(date)||[],ew.get(date)||[],test,config.confirm)}));
 const overlap=periods.some((p,i)=>i&&periods[i-1].end>=p.start);
 const snapshots=periods.filter(p=>range(p.start,config.from,config.to)&&range(p.end,config.from,config.to)).map(p=>{
  const users=p.users.filter(acceptUser), matched=new Set(users.map(u=>links.get(E.fold(u.email||u.name))?.name).filter(Boolean));
  const periodStats=[],periodEvents=[];
  for(const [week,rows] of sw)if(eligibleWeek(week,p.start,p.end))for(const r of rows)if(matched.has(r.coach))periodStats.push(r);
  for(const [day,rows] of eventDays)if(range(day,p.start,p.end))for(const r of rows)if(matched.has(r.coach))periodEvents.push(r);
  const factor=config.normalize?30/(p.days||((Date.parse(p.end)-Date.parse(p.start))/86400000+1)):1;
  const row=E.measure(users,periodStats,periodEvents,test,config.confirm&&matched.size>0,factor);
  const g=E.group(periodStats,'coach'),h=E.group(periodEvents,'coach');
  const coaches=users.map(u=>{
   const id=E.fold(u.email||u.name),m=links.get(id);
   return {id,coach:m?.name||u.name,method:m?.how,...E.measure([u],g.get(m?.name)||[],h.get(m?.name)||[],test,config.confirm&&!!m?.name,factor)};
  });
  const measured=[...g.values()].filter(rs=>rs.some(r=>kpi==='Cash'?r.o>0:r.j>0)).length;
  return {date:p.start,end:p.end,id:p.id,...row,coaches,matched:matched.size,measured};
 });
 const latest=snapshots.find(p=>p.id===usage.afterId)||snapshots.at(-1);
 const prior=snapshots.find(p=>p.id===usage.beforeId&&p!==latest);
 const previous=new Map((prior?.coaches||[]).map(c=>[c.id,c]));
 const filteredStats=!latest&&E.group(stats,'coach'),filteredEvents=!latest&&E.group(events,'coach');
 const coaches=(latest?.coaches||source.coaches.filter(accept).map(coach=>({coach,...E.measure([],filteredStats.get(coach)||[],filteredEvents.get(coach)||[],test,config.confirm)}))).map(x=>({...x,previous:previous.get(x.id)}));
 const changes=prior&&latest&&latest.id===usage.afterId&&prior.end<latest.date?coaches.filter(u=>u.previous).map(u=>({coach:u.coach,...Object.fromEntries([...metrics,kpi].map(m=>[m,diff(u[m],u.previous[m])]))})):[];
 for(const row of coaches){
  const result=SignalModel.active.get(row.coach);
  if(result){
   row['Coaching improvement rate']=result.result.success;
   row['Coaching change']=result.result.change;
   row['Checklist items']=result.items.length||null;
   row['Search matches']=result.hits;
  }
 }
 return {weekly,snapshots,coaches,changes,latest,prior,events,stats,test,overlap};
}
function mini(rows,key){
 const vs=rows.map(r=>r[key]),nums=vs.filter(Number.isFinite);
 if(!nums.length)return '<div class="emptySpark">No matching observations</div>';
 const min=Math.min(...nums),max=Math.max(...nums);
 const pos=vs.map((v,i)=>Number.isFinite(v)?[8+i*244/Math.max(vs.length-1,1),46-((max===min)?.5:(v-min)/(max-min))*38]:null);
 return `<svg class="spark" viewBox="0 0 260 56" role="img" aria-label="${esc(key)} trend"><path d="M8 50H252" stroke="#d8e7e1"/><path d="${pos.map((pt,i)=>pt?(pos[i-1]?'L':'M')+pt.join(' '):'').join(' ')}" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" fill="none"/>${pos.map((pt,i)=>pt?`<circle cx="${pt[0]}" cy="${pt[1]}" r="${i===vs.length-1?4:2.4}" fill="currentColor"><title>${esc(rows[i].date+' · '+fmt(vs[i],key))}</title></circle>`:'').join('')}</svg>`;
}
function table(headers,rows){
 return `<div class="rs-scroll"><table><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${headers.length}">No matching records in this window.</td></tr>`}</tbody></table></div>`;
}
function scatter(rows,x,y){
 const pts=rows.filter(r=>Number.isFinite(r[x])&&Number.isFinite(r[y]));
 if(pts.length<2)return '<p>Choose more coaches or time periods to plot pairs.</p>';
 const xs=pts.map(r=>r[x]),ys=pts.map(r=>r[y]),lo=Math.min(...xs),hi=Math.max(...xs),bot=Math.min(...ys),top=Math.max(...ys);
 const pos=(v,a,b)=>a===b?.5:(v-a)/(b-a);
 return `<svg class="scatter" viewBox="0 0 415 212"><path d="M74 23V177H393" fill="none" stroke="#9cada9"/><g fill="#455e5c" font-size="12"><text x="3" y="27">${fmt(top,y)}</text><text x="3" y="177">${fmt(bot,y)}</text><text x="74" y="199">${fmt(lo,x)}</text><text x="393" y="199" text-anchor="end">${fmt(hi,x)}</text></g>${pts.map(r=>`<circle cx="${80+304*pos(r[x],lo,hi)}" cy="${169-142*pos(r[y],bot,top)}" r="6" stroke="#fff" fill="#127465" opacity=".84"><title>${esc(r.coach||r.date)} · ${fmt(r[x],x)} / ${fmt(r[y],y)}</title></circle>`).join('')}</svg>`;
}
function syncGraphs(d){
 if(!dataPending)return;
 const units={Cash:'%',Wipers:'%','Session share':'%','Coaching improvement rate':'%','Coaching change':'%'},categories={'Checklist items':'Checklist','Checklist served':'Checklist','Coaching improvement rate':'Coaching','Coaching change':'Coaching','Search matches':'Coaching',Cash:'Performance',Wipers:'Performance','Matching sessions':'Coaching','Session share':'Coaching','All sessions':'Coaching',...Object.fromEntries(metrics.slice(0,4).map(k=>[k,'Usage']))};
 for(const [id,name,rows,label] of [['weekly','MyOne · weekly coaching & KPIs',d.weekly,'date'],['periods','Usage · matched periods',d.snapshots,'date'],['coaches','Usage · across coaches',d.coaches,'coach']]){
  const simple=rows.map(r=>Object.fromEntries([label,...Object.keys(categories)].map(k=>[k,r[k]])));
  SignalTrends.setData(id,{name,rows:simple,units,categories,...(label==='coach'?{labelKey:label}:{})},true);
 }
 const deltas=Object.create(null);
 const deltaRows=d.changes.map(row=>{
  const item={coach:row.coach};
  for(const k of [...metrics,kpi]){
   const rate=pct.includes(k),name=k+' change'+(rate?' (pp)':'');
   if(Number.isFinite(row[k]))item[name]=row[k]*(rate?100:1);
   deltas[name]=categories[k];
  }
  return item;
 });
 SignalTrends.setData('changes',{name:'Usage · change by coach',rows:deltaRows,labelKey:'coach',categories:deltas,notes:['After minus Before for accounts present in both boards. Rate changes are in percentage points.']},true);
 dataPending=false;
}
let cached;
function study(){if(!cached)cached=assemble();return cached}
function render(){
 const d=study(),{weekly,snapshots,coaches,changes,latest,prior,events,stats,test,overlap}=d;
 syncGraphs(d);
 const series=snapshots.length?snapshots:weekly;
 const basis=config.basis==='changes'?changes:config.basis==='weeks'?weekly:config.basis==='periods'?snapshots:coaches;
 const ranks=metrics.map(key=>({key,...E.corr(basis,key,kpi)})).sort((a,b)=>(b.r===null?-1:Math.abs(b.r))-(a.r===null?-1:Math.abs(a.r)));
 const strong=ranks.find(r=>r.r!==null&&r.n>=3);
 const keys=[kpi,...metrics.slice(0,5)];
 const hits=events.filter(test),names=source.coaches;
 const active=series.at(-1),first=series[0],focus=config.focus;
 const people=coaches.slice().sort((a,b)=>(b[kpi]??-1)-(a[kpi]??-1));
 const total=E.statsFor(stats);
 const toDate=x=>x?.date?x.date.slice(5).replace('-','/'):'—';
 const sampleNames=uniq(events.map(e=>e.type).filter(Boolean));
 const note=overlap?'Some uploads overlap. Period comparisons are descriptive.':'';
 const matching=hits.filter(e=>!selectedName||e.coach===selectedName).sort((a,b)=>b.date.localeCompare(a.date));
 const isWeekly=series===weekly;
 const header=`<div class="rs-inline"><button data-go="usage">← Qualtrics Usage</button><button data-board-terms>Search terms</button></div><div class="rs-title"><div><div class="eyebrow">Research &nbsp; / &nbsp; ${demo?'Sample data':'MyOne'}</div><h1>Coaching & performance</h1><p>Connect tool activity with documented sessions and team results.</p></div><button data-rs="download">Export comparison ↓</button></div>`;
 const filters=`<div class="rs-panel rs-form">
 <label>Coach<select id="rs-coach">${options([['','All visible coaches'],...names.map(n=>[n,n])],config.coach)}</select></label>
 <label>Usage group<select id="rs-group">${options([['','All groups'],['@selected','Current Usage selection'],...usage.teams.map(t=>[t.id,t.name])],config.group)}</select></label>
 <label>From<input type="date" id="rs-from" value="${esc(config.from)}"></label><label>Through<input type="date" id="rs-to" value="${esc(config.to)}"></label>
 <button data-rs="reset">Reset</button>
 <label class="wide">Description includes<input id="rs-include" placeholder="qualtrics, call review" value="${esc(config.include)}"></label>
 <label>Match<select id="rs-rule">${options([['any','Any phrase'],['all','All phrases']],config.rule)}</select></label>
 <label>Exclude<input id="rs-exclude" placeholder="Omit phrases" value="${esc(config.exclude)}"></label>
 <label>Coaching type<select id="rs-field">${options([['','Any type'],...sampleNames.map(n=>[n,n])],config.field)}</select></label>
 <div class="full rs-inline"><span>Separate words or phrases with commas. Blank includes all descriptions.</span><button class="accent" data-rs="apply">Apply search</button><button data-rs="save">Save search</button><select id="rs-load" aria-label="Saved searches">${options([['','Saved searches…'],...Object.keys(read('saved',{})).map(k=>[k,k])],'')}</select></div>
 <label class="full rs-inline"><input type="checkbox" id="rs-confirm" ${config.confirm?'checked':''}> Coaching records cover all selected periods. Count empty periods as zero.</label></div>`;
 const hints=`<div class="rs-summary"><div><b>${fmt(total[kpi],kpi)}</b>${kpi} • ${fmt(kpi==='Cash'?total.o:total.j)} ${kpi==='Cash'?'opportunities':'jobs'}</div><div><b>${nf.format(hits.length)} / ${nf.format(events.length)}</b>Matching sessions • ${fmt(E.div(hits.length,events.length),'Session share')}</div><div><b>${new Set(hits.map(e=>e.coach)).size}</b>Coaches with a match</div><div><b>${latest?latest.measured+' / '+latest.people:'—'}</b>Latest usage with team stats</div></div>`;
 const cards=`<div class="rs-panel"><div class="rs-heading"><h2>${isWeekly?'Weekly MyOne trends':'Overall usage & '+kpi}</h2><label><input id="rs-normalize" type="checkbox" ${config.normalize?'checked':''}> Usage per 30 days</label></div>
 <p>${series.length?esc(first.date+' – '+(active.end||E.shift(active.date,6)))+' · '+series.length+(isWeekly?' reported weeks':' uploads by start date'):'No dated observations.'} ${isWeekly?'Add dated workbooks in Qualtrics Usage for the four activity trends.':'KPIs use complete Sunday–Saturday weeks for matched coaches. Counts include all selected usage accounts.'} ${note}</p>
 <div class="rs-cards">${keys.map(k=>`<div class="rs-card ${k===kpi?'primary':''}"><div>${k}</div><b>${fmt(active?.[k],k)}</b> <small>${series.length>1?sign(diff(active?.[k],first?.[k]),k)+' vs first':''}</small>${mini(series,k)}</div>`).join('')}</div>
 <details><summary>Inspect periods and coverage</summary>${table(['Start','End',...keys,'Other KPI','Sessions','KPI coaches'],series.map(r=>[r.date,r.end||E.shift(r.date,6),...keys.map(k=>fmt(r[k],k)),fmt(r[kpi==='Cash'?'Wipers':'Cash'],'Cash'),fmt(r['All sessions']),r.measured??'—']))}</details>
 </div>`;
 const ranking=`<div class="rs-panel"><div class="rs-heading"><h2>What moves with ${kpi}?</h2><select id="rs-basis" aria-label="Comparison basis">${options([['coaches','Across coaches'],['changes','Change by coach'],['periods','Across usage periods'],['weeks','Across MyOne weeks']],config.basis)}</select></div>
 <p>${strong?'Largest observed association • <b>'+strong.key+'</b> (r = '+strong.r.toFixed(2)+', '+strong.n+' pairs).':'Need at least three measured pairs with variation.'} ${config.basis==='changes'?'Uses the chosen non-overlapping Before and After windows.':config.basis==='coaches'&&latest?'Uses the selected After window.':''} Pearson correlations describe association. Small samples, trends and differences in team size can distort ranks.</p>
 <div class="rs-split"><div>${ranks.map(r=>`<button data-focus="${r.key}" class="rs-rank ${focus===r.key?'active':''}"><span>${r.key}</span><i><em style="width:${Math.abs(r.r||0)*100}%;background:${r.r<0?'#ad613b':'#197968'}"></em></i><b>${r.r==null?'—':(r.r>0?'+':'')+r.r.toFixed(2)}</b><small>n ${r.n}</small></button>`).join('')}</div>
 <div><strong>${esc(focus)} × ${kpi}</strong>${scatter(basis,focus,kpi)}</div></div>
 <p>${basis.length<12?'Exploratory • fewer than 12 observations. ':''}The bar shows absolute strength. Select a row to inspect the points.</p><button data-rs="correlate">Explore correlations →</button></div>`;
 const isPaired=latest&&prior&&prior.end<latest.date;
 const comparison=`<div class="rs-panel"><h2>Coach comparison</h2><p>${latest?esc(latest.date+' through '+latest.end):'Filtered date range'} · ${isPaired?'Change since '+esc(prior.date)+' through '+esc(prior.end):'Choose two distinct, non-overlapping usage windows for change.'} Select a coach to see matching sessions.</p>
 ${table(['Coach',kpi,'Change',kpi==='Cash'?'Opps':'Jobs','Matching','Share','Calls','Logins','Pages','Activity / login','Link'],people.map(c=>[`<button data-person="${esc(c.coach)}">${esc(c.coach)}</button>`,fmt(c[kpi],kpi),isPaired?sign(diff(c[kpi],c.previous?.[kpi]),kpi):'—',fmt(kpi==='Cash'?c.o:c.j),...[metrics[4],metrics[5],metrics[1],metrics[2],metrics[3],metrics[0]].map(k=>fmt(c[k],k)),esc(c.method||'MyOne')]))}
 <details id="rs-links"><summary>Review coach matching · ${[...links.values()].filter(r=>!r.name).length} unresolved</summary>
 <p>Unique full names match first. A unique surname and first initial can match next. Choose an override when a name is ambiguous.</p>
 ${table(['Usage account','MyOne coach','Method','Override'],[...links.values()].map(r=>[esc(r.id),esc(r.name||'—'),r.how,`<select aria-label="Match ${esc(r.id)}" data-match="${esc(r.id)}">${options([['','Automatic'],['-','Ignore'],...(source.owners||names).map(n=>[n,n])],aliases[r.id])}</select>`]))}</details></div>`;
 const sessions=`<div class="rs-panel" id="rs-sessions"><div class="rs-heading"><h2>Matching coaching descriptions</h2>${selectedName?`<button data-person="">Clear ${esc(selectedName)} ×</button>`:''}</div><p>${matching.length} matches in the date filter. Counts use documented records. Confirm coverage before interpreting a missing week as inactivity.</p>
 ${table(['Date','Coach','Associate','Type','Description'],matching.slice(0,150).map(e=>[e.date,esc(e.coach),esc(e.rep),esc(e.type),esc(e.desc)]))}
 ${matching.length>150?'<small>Showing the latest 150 matches. Narrow dates for older entries.</small>':''}</div>`;
 const blank=`<div class="rs-panel start-hint"><h2>Connect your data</h2><p>Open MyOne’s Data Manager to load Weekly Retail and Documented Coaching, or choose local files below. Add an Admin Usage Board workbook in Qualtrics Usage. The sample opens separately from your live records.</p><button data-go="usage">Qualtrics Usage →</button> <button data-rs="sample">Try sample data</button></div>`;
 const local=`<details class="rs-panel" ${!source.stats.length&&!events.length?'open':''}><summary>Sources & local imports</summary><p>Read Weekly Retail and Documented Coaching from the current MyOne scope. For a standalone comparison, supply the same exports here. Local replacements affect this tab until refresh.</p><div class="rs-inline"><label>Weekly Retail <input type="file" id="rs-retail" accept=".csv,.xlsx,.xls"></label><label>Documented Coaching <input type="file" id="rs-events" accept=".csv,.xlsx,.xls"></label></div></details>`;
 exportData=people.map(c=>Object.fromEntries(['coach','Cash','Wipers',...metrics,'All sessions','o','j'].map(k=>[k,c[k]])));
 const outcomes=d.outcomes??=window.SignalImpact?.render({stats,events,test,kpi,confirmed:demo||config.confirm,allStats:source.stats})||'';
 root.innerHTML=header+(!names.length?blank:'')+filters+hints+cards+ranking+outcomes+comparison+sessions+local;
}
function capture(){
 for(const k of Object.keys(defaults)){const input=$('#rs-'+k);if(input)config[k]=input.type==='checkbox'?input.checked:input.value}
 if(!demo)save('words',{include:config.include,exclude:config.exclude,rule:config.rule});
}
function update(){
 const {include,rule,exclude,field,confirm}=config;
 SignalModel.configure({include,rule,exclude,field,confirm});
 window.signalRefreshBoard();
}
function mount(el){
 root=el;root.classList.add('rs');
 root.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.type==='text'){capture();update()}});
 root.addEventListener('change',e=>{
  const t=e.target;
  if(t.type==='file'){if(t.files[0])window.signalLocalImport(t.id==='rs-events'?'documentedCoaching':'weeklyRetail',t.files[0]);return}
  if(t.dataset.match!=null){SignalModel.setOwner(t.dataset.match,t.value);update();return}
  if(t.id==='rs-load'){const obj=read('saved',{})[t.value];if(obj){Object.assign(config,obj);update()}return}
  if(t.type==='text')return;
  capture();selectedName='';update();
 });
 root.addEventListener('click',e=>{
  const t=e.target.closest('button');if(!t)return;
  if(t.hasAttribute('data-board-terms'))return SignalTerms.edit();
  if(t.dataset.focus){config.focus=t.dataset.focus;render();return}
  if(t.dataset.person!=null){selectedName=t.dataset.person;render();$('#rs-sessions').scrollIntoView({block:'start'});return}
  switch(t.dataset.rs){
   case 'correlate':{
    const id=config.basis==='weeks'?'weekly':config.basis;
    if(!SignalTrends.select(id,'analytics',id==='changes'?kpi+' change (pp)':kpi))
     return window.signalNotice(id==='changes'?'Choose separate Before and After boards with shared coaches.':'No measured rows for this selection. Widen the filters or choose another source.');
    return signalNavigate('correlations');
   }
   case 'history':config.from='';config.to='';update();$('#rs-outcomes').scrollIntoView({block:'start'});break;
   case 'reset':config={...defaults};selectedName='';update();break;
   case 'apply':capture();selectedName='';update();break;
   case 'sample':$('#demo').click();break;
   case 'save':{capture();const name=prompt('Name this search',config.include||'All descriptions');if(name){const {include,exclude,rule,field}=config;save('saved',{...read('saved',{}),[name]:{include,exclude,rule,field}});update()}break}
   case 'download':{if(!exportData.length)return window.signalNotice('No rows to export yet.');const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(exportData),'Coaches');XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet([{...config,kpi,sample:demo}]),'Filters');XLSX.writeFile(wb,'Signal-coaches.xlsx');break}
  }
 });
}
// Search, pinning and outlier filters redraw the table without reindexing MyOne.
function syncSelection({selected,filtered},adopt=false){
 const prior=usage.selected||[];
 const changed=prior.length!==selected.length||prior.some((id,i)=>id!==selected[i]);
 usage={...usage,selected};
 const follow=adopt&&(filtered||config.group==='@selected');
 if(follow){
  config.group=filtered?'@selected':'';
  config.coach='';selectedName='';
 }
 if(follow||(changed&&config.group==='@selected')){cached=null;dataPending=true}
}
window.SignalResearch={mount,syncSelection,setData(s,u,k,isDemo,reset){
 if(reset){selectedName='';config={...defaults};SignalTrends.setData('selection',null,true)}
 source=s;usage=u;kpi=k;demo=isDemo;
 aliases=SignalModel.ownerOverrides();
 const {include,rule,exclude,field,confirm}=SignalModel.config;
 Object.assign(config,{include,rule,exclude,field,confirm});
 if(!s.coaches.includes(config.coach))config.coach='';
 if(config.group&&config.group!=='@selected'&&!u.teams.some(t=>t.id===config.group))config.group='';
 dataPending=true;cached=null;
},show(){render()},graphs(){syncGraphs(study())},history(){renderUsageLinks(SignalModel.maps)}};
})();
