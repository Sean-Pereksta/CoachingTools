/* Chart-free Qualtrics workspace. Expanded comparisons and graphs live in Analytics. */
(function(root){
'use strict';
const E=root.SignalEngine;
const M=root.SignalModel;
const real=Number.isFinite;
function create(ctx){
 const {host,s,compare,redraw,btn,select,upload,active,esc,fmt,quartile,opt,labels,named}=ctx;
 const $=sel=>host.querySelector(sel);
 const outliers=SignalOutliers.create({...ctx,dialog:showDialog});
 const percent=n=>real(n)?n.toFixed(1)+'%':'—';
 const deltaText=(n,places=1)=>{
  if(!real(n))return '—';
  if(Math.abs(n)<1e-10)n=0;
  const abs=Math.abs(n);
  if(abs&&abs<10**-places)places=Math.min(4,Math.ceil(-Math.log10(abs)));
  const step=10**-places;
  return (n>0?'+':n<0?'-':'')+(abs&&abs<step?abs.toExponential(1):abs.toLocaleString('en-US',{minimumFractionDigits:places,maximumFractionDigits:places}));
 };
 const pp=n=>real(n)?deltaText(n)+' pp':'—';
 const color=n=>n>1e-10?'up':n< -1e-10?'down':'';
 const action=(k,t,v='',cls='')=>`<button type="button" class="${cls}" data-board="${k}" data-id="${esc(v)}">${esc(t)}</button>`;
 const stat=(name,value)=>`<div class="sb-stat"><span>${esc(name)}</span><b>${esc(value)}</b></div>`;
 const lane=()=>M.source.lane==='referral'?'Referral':'Retail';
 const sel=(k,options,cur,title)=>`<select aria-label="${esc(title)}" data-board-field="${k}">${options.map(([v,t])=>opt(v,t,cur)).join('')}</select>`;
 const options=()=>({calls:'Calls listened',logins:'Logins',pages:'Pages',activity:'Activity / login',total:'Total activity',cases:'Coachings',kpi:s.kpi,success:'Improved %',gain:'Coaching change'});
 const state={out:false,mode:'summary',edit:'',message:'',undo:null,limit:150,focus:'calls',target:'kpi',basis:'people',showPins:false,deltaSort:false};
 function clear(){Object.assign(state,{out:false,mode:'summary',edit:'',message:'',undo:null,limit:150,showPins:false,deltaSort:false})}
 const termText=()=>{const tags=SignalTerms.split(M.config.include);return tags.length?tags[0]+(tags.length>1?' +'+(tags.length-1):''):'All coachings'};
 function dates(p){return p.start&&p.end?p.start.slice(5).replace('-','/')+' – '+p.end.slice(5).replace('-','/')+' · '+p.end.slice(0,4):p.file}
 function compareNote(p){
  const b=ctx.get(s.beforeId);
  if(!b||!p)return '';
  const notes=[];
  if(!b.end||!b.start||!p.end||!p.start)notes.push('Some dates are missing. Usage compares the selected files in the order shown.');
  else if(b.end>=p.start)notes.push(b.start>p.end?'Before is later than After. Check the board order.':'Periods overlap. Usage may include the same activity twice.');
  if(b.days&&p.days&&b.days!==p.days&&s.mode==='raw')notes.push('Different lengths ('+b.days+' and '+p.days+' days). Use Options to compare per 30 days.');
  return notes.length?`<div class="sb-message">${notes.join(' ')} ${btn('view','Review dates','periods')}</div>`:'';
 }
 function main(){
  const p=active(),isVirtual=!s.periods.length,boards=s.periods.map(p=>[p.id,dates(p)+' · '+p.file]);
  const uploadOne=key=>`<label class="sb-add" title="Load ${key} workbook">+<input type="file" data-su-file="${key}" accept=".xlsx" aria-label="Upload ${key} board"></label>`;
  return `<div class="sb-area"><div class="sb-controls">
  ${isVirtual?`<span class="sb-info">MyOne results · Add a usage board to compare logins and calls.</span>${upload('usage','+ Add usage boards','.xlsx',true)}`:`
  ${select('team','Team',[['','All coaches'],...s.teams.map(t=>[t.id,t.name])])}
  <div class="sb-board">${select('beforeId','Before',[['','No baseline'],...boards.filter(([id])=>id!==s.afterId)])}${uploadOne('before')}</div>
  <div class="sb-board">${select('afterId','After',boards)}${uploadOne('after')}</div>`}
  <button class="sb-terms" data-board="terms" aria-haspopup="dialog" title="Edit coaching search terms"><span>Search terms</span><b>${esc(termText())}</b><em>✎</em></button>
  ${action('more','Options ⋯')}</div>
  ${!isVirtual&&(!p.start||!p.end||!E.bounds(p))&&!M.referenceAll?`<div class="sb-message">The After board needs at least one complete Sunday–Saturday week for aligned ${s.kpi}. ${btn('view','Set dates','periods')} ${action('reference','Use all weekly stats','all')}</div>`:''}
  ${!isVirtual&&M.referenceAll?`<div class="sb-message">${M.fallback?'No matching full weeks. ':''}${s.kpi} shows all Weekly ${lane()} dates. Trends still use aligned weeks. ${btn('view','Set dates','periods')} ${action('reference','Align to boards','aligned')}</div>`:''}
  ${isVirtual?'':compareNote(p)}
  <section class="sb-panes"><div class="sb-paper">
  <div class="sb-tools"><input type="search" aria-label="Search coaches or teams" data-su-query placeholder="${s.by==='teams'?'Find teams':'Search coaches or paste names'}" value="${esc(s.q)}">
  <label><input type="checkbox" data-board-field="out" ${state.out?'checked':''}> Outliers only</label>
  ${!isVirtual?action('outlierPage','Outliers ↓'):''}${s.pin.size?action('pins',state.showPins?'All rows':'Pinned · '+s.pin.size):''}${btn('csv','CSV')}</div>
  <div data-su-results></div></div>
  <aside class="sb-paper sb-right" aria-label="Selection summary"></aside></section>${isVirtual?'':'<section id="sb-outliers" aria-label="Outlier details"></section>'}</div>`;
 }
 function showDialog(title,html){
  const el=document.createElement('dialog');
  el.className='sb-dialog';el.setAttribute('aria-label',title);
  el.innerHTML=`<div class="sb-line"><h2>${esc(title)}</h2><button type="button" aria-label="Close" data-board="close">×</button></div>${html}`;
  host.append(el);el.onclose=()=>el.remove();el.showModal();return el;
 }
 function more(){
  const title='Board options';
  const mode=s.periods.length?`${select('by','Compare',[['people','Coaches'],['teams','Teams']])}
  ${select('mode','Usage counts',[['raw','Exported totals'],['rate','Per 30 days']])}
  ${select('coach','Only this coach',[['','All selected'],...ctx.people().map(u=>[u.email,u.name])])}
  <label>Weekly ${lane()} dates${sel('reference',[['auto','Match full weeks or show overall'],['aligned','Complete weeks in each board'],['all','All available weekly stats']],M.config.retail,'Weekly date alignment')}</label>`:'';
  showDialog(title,`<p>${esc(M.config.include||'All descriptions')} · ${dateText()}</p>${mode}
  <div class="sb-actions">${action('terms','Search terms')}${action('sources','Data sources')}${btn('reset','Clear filters')}${btn('unpin','Clear pins')}${btn('view','Manage periods','periods')}${btn('backup','Back up usage')}${btn('csv','Export CSV')}</div>
  <p>Explore all snapshots and named page comparisons in Analytics.</p>
  <div class="sb-actions">${action('charts','View usage graphs')}${action('study','Detailed study')}${action('help','How it works')}</div>`);
 }
 function dateText(){
  const c=M.config;
  return c.window==='all'?'All coaching dates':c.window==='after'?'After board dates':esc(c.from+' – '+c.to);
 }
 function measure(r,k=state.focus){
  if(k==='kpi'&&r.a.den<20||['gain','success'].includes(k)&&r.a.result?.measured<5)return null;
  return r.a[k];
 }
 function view(){
  const base=compare(''),list=base.rows.map(r=>measure(r)).filter(real).sort((a,b)=>a-b);
  const lo=quartile(list,.25),hi=quartile(list,.75),med=quartile(list,.5),spread=hi-lo;
  const low=lo-1.5*spread,high=hi+1.5*spread;
  const flag=r=>{const n=measure(r);return list.length<8||!real(n)?'':n<low?'Low':n>high?'High':''};
  const c=s.q?compare():base;
  for(const row of c.rows)row.flag=flag(row);
  if(!c.b||!Object.hasOwn(c.summary.changes,s.sort)||(s.sort==='kpi'&&M.referenceAll))state.deltaSort=false;
  if(state.deltaSort)c.rows.sort((x,y)=>{
   const a=x.changes[s.sort],b=y.changes[s.sort];
   return !real(a)||!real(b)?Number(!real(a))-Number(!real(b)):(s.asc?1:-1)*(a-b);
  });
  c.rows=c.rows.filter(r=>(!state.out||r.flag)&&(!state.showPins||s.pin.has(r.id)));
  if(state.out||state.showPins){
   c.ids=new Set(c.rows.flatMap(r=>[...r.subset]));
   c.summary=c.record('','',c.ids,c.ids.size);
  }
  return {...c,lo:low,hi:high,med,list,spread,flags:c.rows.filter(r=>r.flag)};
 }
 function fmtCell(k,v){
  if(!real(v))return '—';
  if(['kpi','before','after','success','share'].includes(k))return percent(v);
  if(k==='gain')return pp(v);
  return k==='activity'?v.toFixed(1):fmt(v);
 }
 function difference(r,k){
  const n=r.changes[k];
  const label=k==='kpi'?pp(n):deltaText(n,k==='activity'?1:s.mode==='rate'?2:0);
  return `<span class="sb-diff ${color(n)}" data-delta="${k}">${esc(label)}</span>`;
 }
 function cell(r,k,c){
  const flag=r.flag&&state.focus===k?`<span class="sb-flag ${r.flag}">${r.flag}</span>`:'';
  const value=r.a[k],old=r.b[k];
  const comparable=c.b&&Object.hasOwn(r.changes,k)&&!(k==='kpi'&&M.referenceAll);
  const title=k==='kpi'&&M.referenceAll?'All available weekly dates':!comparable?'':k==='kpi'&&(!c.b.end||!c.a.start||c.b.end>=c.a.start)?'Choose separate boards in date order for a rate change.':'Before '+fmtCell(k,old)+' · After '+fmtCell(k,value)+(real(r.changes[k])?'':' · Both values are required for a change.');
  if(k==='gain')return `<td class="sb-gain">${action('changeDetail',real(value)?pp(value):'Details',r.id,'sb-text '+color(value))}${flag}</td>`;
  if(k==='kpi'&&!real(value)){
   const record=M.maps[active().id]?.[r.id];
   if(s.by==='people'&&!M.virtual&&(!record||M.links.get(r.id)?.eventsOnly))return `<td>${action('match','Match',r.id,'sb-attention')}</td>`;
   return `<td>${action('inspect',record?.reason||'Review',r.id,'sb-attention')}</td>`;
  }
  return `<td class="${k==='kpi'?'sb-kpi':''}" title="${esc(title)}">${esc(fmtCell(k,value))}${comparable?difference(r,k):''}${flag}</td>`;
 }
 function candidates(id,q=''){
  const entry=M.links.get(id),suggest=new Set(entry?.names);
  const term=E.fold(q);
  const names=[...M.stats.values()].filter(x=>E.fold(x.name).includes(term)).sort((a,b)=>Number(suggest.has(b.name))-Number(suggest.has(a.name))||a.name.localeCompare(b.name));
  return names.map(x=>opt(x.name,`${x.name} · ${x.count} reps · ${fmt(s.kpi==='Cash'?x.o:x.j)} ${s.kpi==='Cash'?'opps':'volume'}`,entry?.name)).join('')||'<option value="">No matching owners</option>';
 }
 function match(id){
  const m=M.links.get(id);if(!m)return '';
  return `<div class="sb-match"><b>Weekly ${lane()} owner</b> · ${esc(m.how)} ${esc(m.name)}
  <div class="sb-actions"><input placeholder="Search coach name" aria-label="Find weekly owner" type="search" data-owner-find>
  <select data-owner-name aria-label="Choose weekly owner">${candidates(id)}</select>${action('save','Save link',id,'sb-blue')}</div>
  <small data-owner-preview></small>
  <div class="sb-actions">${action('auto','Automatic',id)}${action('ignore','Unlink',id)}${action('cancel','Cancel')}</div></div>`;
 }
 function previewOwner(){
  const select=$('[data-owner-name]');if(!select)return;
  const item=M.stats.get(select.value);
  $('[data-owner-preview]').textContent=item?`${item.from||'Dates unavailable'} – ${item.to?E.shift(item.to,6):'—'} · All available weeks. ${M.demo?'Sample changes end on exit.':'Saved locally and included in usage backups.'}`:'Check your weekly source or try another name.';
  $('[data-board="save"]').disabled=!item;
 }
 function table(c){
  const group=s.by==='teams';
  const cols=[['name',group?'Team':'Coach'],...M.virtual?[]:[['logins','Logins'],['calls','Calls'],['pages','Pages'],['activity','Act./login']],['kpi',s.kpi],['cases','Sessions'],['gain','Change']];
  const titles={name:group?'Team':'Coach',logins:'Logins',calls:'Calls listened',pages:'Pages visited',activity:'Activity per login',kpi:'Overall '+s.kpi,cases:'Matching coaching sessions',before:s.kpi+' before coaching',after:s.kpi+' after coaching',gain:s.kpi+' percentage-point change after coaching',success:'Share of measured rep-weeks improved'};
  const header=cols.map(([k,n])=>`<th scope="col" aria-sort="${s.sort===k?s.asc?'ascending':'descending':'none'}"><button data-su-action="sort" data-v="${k}" title="${titles[k]}" aria-label="Sort by ${titles[k]}">${n}${s.sort===k?s.asc?' ↑':' ↓':''}</button></th>`).join('');
  const row=r=>{
   const chosen=s.detail===r.id,hasLink=M.links.get(r.id)?.name;
   const edit=chosen&&!group&&!M.virtual?`<div>${action('match',hasLink?'Change match':'Match',r.id,'sb-text')}</div>`:'';
   return `<tr data-account="${esc(r.id)}" class="${chosen?'sb-selected':''}"><td>
   <div class="sb-person"><input type="checkbox" data-su-pin="${esc(r.id)}" aria-label="Pin ${esc(r.name)}" ${s.pin.has(r.id)?'checked':''}>
   <div><button class="sb-name" data-board="inspect" title="${esc(r.name+(group?' · '+r.subset.size+' of '+r.rosterSize:' · '+r.id))}" data-id="${esc(r.id)}">${esc(r.name)}</button>${edit}</div></div></td>
   ${cols.slice(1).map(([k])=>cell(r,k,c)).join('')}</tr>
   ${chosen&&state.edit===r.id?`<tr><td colspan="${cols.length}">${match(r.id)}</td></tr>`:''}`;
  };
  const description=M.virtual?'Weekly '+lane():c.b?'After · change vs Before':'After board';
  const sortToggle=c.b?`<button class="sb-sort-mode" data-board="sortChange" aria-pressed="${state.deltaSort}" title="Toggle sorting by each board column’s value or signed difference">${state.deltaSort?'Sort by value':'Sort by change'}</button>`:'';
  const ranges=`<tr class="sb-band"><th colspan="${cols.length-2}"><div>${description}${s.mode==='rate'&&!M.virtual?' · / 30 d':''} · ${c.rows.length} ${group?'teams':'coaches'} ${sortToggle}</div></th><th colspan="2" title="${dateText()}">Coaching · ${s.kpi}</th></tr>`;
  const noRows=`<tr><td colspan="${cols.length}" class="sb-nodata">${state.out?'No eligible outliers for this measure.':'No results for these filters.'} ${btn('reset','Clear filters')}</td></tr>`;
  return `<div class="su-scroll sb-roster"><table class="sb-table ${c.b?'sb-paired':''}" aria-label="Coach usage and coaching outcomes"><thead>${ranges}<tr>${header}</tr></thead>
  <tbody>${c.rows.slice(0,state.limit).map(row).join('')||noRows}</tbody></table>
  ${c.rows.length>state.limit?action('moreRows','Show more · '+(c.rows.length-state.limit)+' remaining'):''}</div>
  <div class="sb-foot"><span>${c.b?'Top number is After. Below it, + means up and − means down. ':''}Click Coaching change for ${s.kpi} before and after sessions. ${dateText()}.</span>${action('help','How it works','','sb-text')}</div>`;
 }
 function peers(c,r){
  const single=!!r;
  const value=single?measure(r):null;
  let body='';
  if(single&&real(value)){
   const rank=c.list.filter(v=>v>value).length+1;
   body=`<p>${fmtCell(state.focus,value)} vs median ${fmtCell(state.focus,c.med)} · Rank ${rank} of ${c.list.length}. ${r.flag?'Beyond the '+r.flag.toLowerCase()+' cutoff of '+fmtCell(state.focus,r.flag==='High'?c.hi:c.lo)+'.':''}</p>`;
  }else if(single)body='<p>Insufficient measured volume for this comparison.</p>';
  else if(!c.flags.length)body=`<p>${c.list.length<8?'Need eight measured peers for flags.':!c.spread?'No spread in the middle half.':'None in view · Median '+fmtCell(state.focus,c.med)}</p>`;
  else body=`<div class="sb-flags">${c.flags.slice(0,6).map(x=>`<button data-board="inspect" data-id="${esc(x.id)}"><span class="sb-flag ${x.flag}">${x.flag}</span> ${esc(x.name)} · ${fmtCell(state.focus,measure(x))}</button>`).join('')}</div>`;
  return `<div class="sb-peer"><div class="sb-line"><b>${single?r.flag?r.flag+' outlier':'Peer comparison':c.flags.length+' outlier'+(c.flags.length===1?'':'s')}</b>
  ${sel('focus',Object.entries(options()),state.focus,'Outlier measure')}</div>${body}</div>`;
 }
 function favorites(c,r){
  if(M.virtual||state.mode==='outcomes')return '';
  const rows=outliers.top(c.a,r?.subset||c.ids).slice(0,10);
  return `<section class="sb-favorites"><div class="sb-line"><b>Most visited pages</b>${action('pages','View all','','sb-text')}</div>
  ${rows.length?`<ol>${rows.map(([name,n],i)=>`<li><span>${i+1}</span><span title="${esc(name)}">${esc(name)}</span><b>${fmt(n)}</b></li>`).join('')}</ol>`:'<p>No named visits for this selection. Check the Specific Details sheet in the After board.</p>'}</section>`;
 }
 function summary(c,r){
  const current=r||c.summary,a=current.a,b=current.b;
  const k=s.kpi,entries=a.entries||[],single=!!r;
  const change=current.changes.kpi;
  const link=r&&s.by!=='teams'?M.links.get(r.id):null;
  const row=r?M.maps[active().id]?.[r.id]:null;
  const missing=single||M.virtual||s.by==='teams'?[]:c.rows.filter(x=>!M.links.get(x.id)?.name);
  const scope=M.referenceAll?'All weekly dates':c.a.start&&c.a.end?dates(c.a):'No board dates';
  const explanation=!M.source.stats.length?'Load Weekly '+lane():!a.den?row?.reason||'Check links, dates and volume':'';
  const metric=k==='Cash'?'Cash · Consumer appointment rate':'Wipers · '+(lane()==='Retail'?'Count / jobs':'Accepted / asked');
  const head=`<div class="sb-line"><h3>${esc(r?.name||'Overall')}</h3>${single?action('overall','Back to overall','','sb-text'):'<small>'+c.ids.size+' selected</small>'}</div>
  ${favorites(c,r)}${state.message?`<div class="sb-message">${esc(state.message)} ${state.undo?action('undo','Undo','','sb-text'):''}</div>`:''}
  <div class="sb-cash"><span>${esc(metric)}</span><div><strong>${percent(a.kpi)}</strong>${real(change)?`<b>${pp(change)}</b>`:''}</div>
  <small>${a.den?fmt(a.num)+' / '+fmt(a.den)+(real(change)?' · Prior '+percent(b.kpi):''):esc(explanation)} · ${esc(scope)}</small>
  <small>${link?esc(link.how)+(link.name?' · '+esc(link.name):''):'Weekly '+lane()+' · '+a.covered+' with '+k}</small></div>
  <div class="sb-issues">${missing.length?action('match',missing.length+' to match →',missing[0].id,'sb-attention'):''}
  ${explanation?action('sources','Review data','','sb-text'):''}${!M.virtual&&!a.den?action('reference',M.referenceAll?'Align dates':'All weekly dates',M.referenceAll?'aligned':'all','sb-text'):''}</div>`;
  if(state.mode==='outcomes')return head+outcomes(a);
  const keys=['calls','logins','pages','activity'];
  const usage=M.virtual?'':`<table class="sb-mini sb-periods" aria-label="Usage change for ${esc(r?.name||'overall')}"><thead><tr><th>Usage${s.mode==='rate'?' / 30 d':''}</th>${c.b?'<th>Before</th>':''}<th>After</th>${c.b?'<th>Change</th>':''}</tr></thead><tbody>${keys.map(key=>`<tr><td>${labels[key]}</td>${c.b?'<td>'+fmtCell(key,b[key])+'</td>':''}<td>${fmtCell(key,a[key])}</td>${c.b?'<td>'+difference(current,key)+'</td>':''}</tr>`).join('')}</tbody></table>${c.b&&b.size!==a.size?`<p>${b.size} accounts before · ${a.size} after. Totals reflect available accounts in each board.</p>`:''}`;
  const evidence=entries.reduce((n,x)=>n+x.items.length,0);
  return head+peers(c,r)+usage+
  stat('Matching sessions',real(a.all)?fmt(a.cases)+' / '+fmt(a.all)+(a.all?' · '+percent(100*a.cases/a.all):''):'—')+
  stat('Improved rep-weeks',a.result.measured?fmt(a.result.improved)+' / '+fmt(a.result.measured)+' · '+percent(a.success):'—')+
  action('outcomes','Did this help?   →','','sb-blue sb-wide')+
  `<div class="sb-links">${action('records','Sessions'+(evidence?' & '+fmt(evidence)+' checks':''),'','sb-text')}${M.virtual?'':action('pages','Top pages','','sb-text')}${action('study','Detailed study','','sb-text')}</div>`+
  (!single?relationships(c):'');
 }
 function outcomes(a){
  const v=a.result;
  return `${action('summary','← Usage overview','','sb-text')}<h4>Coaching outcomes</h4>
  <p>${esc(termText())} · ${dateText()}. Excludes the coaching week.</p>
  ${stat('Matching sessions',fmt(a.cases))}
  ${stat(s.kpi+' before',percent(a.before))}${stat(s.kpi+' after',percent(a.after))}${stat('Observed change',pp(a.gain))}
  ${stat('Improved rep-weeks',fmt(v.improved)+' / '+fmt(v.measured))}${stat('Improvement rate',percent(a.success))}
  ${stat('Pending or missing volume',fmt(v.pending))}${stat('Unmatched sessions',fmt(v.unmatched))}
  ${v.paired?stat('Peer change',pp(v.peer*100))+stat('Difference vs peers',pp(v.difference*100)):'<p>No comparable peers with measured volume.</p>'}
  <p>${v.measured&&v.measured<8?'Small sample. ':''}${v.incomplete?fmt(v.incomplete)+' pairs use partial windows. ':''}Changes may reflect other factors.</p>
  <div class="sb-actions">${action('evidence','View evidence','','sb-blue')}${action('terms','Edit terms')}</div>`;
 }
 function comparisonRows(c){
  if(s.by==='teams')return c.rows;
  const grouped=new Map();
  for(const r of c.rows){
   const name=M.links.get(r.id)?.name;if(!name)continue;
   if(!grouped.has(name))grouped.set(name,[]);
   grouped.get(name).push(r);
  }
  // Most owners have one account. Reuse its measured values and pool only aliases.
  return [...grouped].map(([name,group])=>{
   if(group.length===1)return {name,a:group[0].a,changes:group[0].changes};
   const ids=new Set(group.map(r=>r.id));
   return c.record(name,name,ids,ids.size);
  });
 }
 let comparingChanges=false;
 function explore(changes,refresh){
  const c=refresh||view(),labels=options(),items=comparisonRows(c),categories={},units={};
  const group=s.by==='teams'?'teams':'linked coaches';
  const keys=Object.keys(labels);
  labels.gain='Coaching change (pp)';
  if(changes)for(const k of ['logins','pages','calls','activity','total','kpi'])labels[k]+=' change'+(k==='kpi'?' (pp)':'');
  const rows=items.map(r=>{
   const out={coach:r.name};
   for(const k of keys){
    const field=labels[k],delta=changes&&Object.hasOwn(r.changes,k);
    const n=delta?r.changes[k]:r.a[k];
    const rate=k==='success'||k==='kpi'&&!delta;
    if(real(n))out[field]=rate?n/100:n;
    categories[field]=['gain','success','cases'].includes(k)?'Coaching':k==='kpi'?'Performance':'Usage';
    units[field]=rate?'%':'';
   }
   return out;
  });
  const notes=[(changes?'After minus Before · '+dates(c.b)+' → '+dates(c.a):M.virtual?'MyOne weekly totals':'After board · '+dates(c.a))+
   ' · '+group+' in the filtered table. '+(s.mode==='rate'?'Usage totals per 30 days. ':'')+
   (M.referenceAll&&!changes?s.kpi+' covers all available weekly dates. ':'')+
   (s.by==='teams'?'Overlapping teams can share members.':'Accounts linked to the same owner are combined.'),
   'Coachings, improvement and coaching change use '+dateText().toLowerCase()+' with '+termText()+'. Rate changes are in percentage points.'];
  if(!SignalTrends.setData('selection',{name:'Qualtrics · '+(changes?'changes for ':'selected ')+group,rows,labelKey:'coach',units,categories,notes},true))
   return window.signalNotice('No measured rows for this comparison. Check coach links or widen your filters.');
  comparingChanges=changes;
  if(refresh)return;
  SignalTrends.select('selection','analytics',labels[changes?'kpi':state.target]);
  signalNavigate('correlations');
 }
 function relationships(c){
  const metrics=options();
  const choices=[['kpi',s.kpi],['cases','Matching sessions'],['success','Improvement rate'],['gain','Coaching change']];
  const items=comparisonRows(c),rows=items.map(r=>r.a);
  const ranks=Object.keys(metrics).filter(k=>k!==state.target).map(k=>({k,...E.corr(rows,k,state.target)})).filter(t=>real(t.r)&&t.n>=8).sort((a,b)=>Math.abs(b.r)-Math.abs(a.r));
  return `<details class="sb-assoc" ${state.open?'open':''}><summary>What moves together?</summary>
  <div class="sb-line">Compare${sel('target',choices,state.target,'Compare relationships')}</div>
  ${ranks.length?`<table class="sb-mini"><thead><tr><th>Measure</th><th>N</th><th>Pearson r</th></tr></thead><tbody>${ranks.map(t=>`<tr><td>${metrics[t.k]}</td><td>${t.n}</td><td>${t.r>0?'+':''}${t.r.toFixed(2)}</td></tr>`).join('')}</tbody></table>`:'<p>Need eight measured pairs and variation in both measures.</p>'}
  ${M.referenceAll?'<p>The performance rate covers all uploaded weekly dates. Open Usage trends for comparisons by matching dates.</p>':''}
  <p>Positive values move together. Negative values move in opposite directions. Different time ranges, small samples and overlapping groups can mislead. Association does not establish cause.</p>
  <div class="sb-links">${action('trends','Explore correlations →','','sb-text')}${c.b&&items.some(r=>real(r.changes.kpi))?action('compareChanges','Compare board changes →','','sb-text'):''}</div></details>`;
 }
 function paint(){
  const box=$('[data-su-results]');if(!box||!M.maps||!active())return;
  const c=view();
  // When changing KPI inside a live graph, refresh its filtered people in place.
  // Edits on the board itself discard the old comparison until it is reopened.
  if(root.SignalTrends?.boardActive?.())explore(comparingChanges,c);
  else root.SignalTrends?.setData('selection',null,true);
  let selected=c.rows.find(r=>r.id===s.detail);
  if(!selected){s.detail='';state.edit=''}
  if(selected)state.limit=Math.max(state.limit,c.rows.indexOf(selected)+1);
  const scroll=$('.sb-roster'),y=scroll?.scrollTop||0,x=scroll?.scrollLeft||0;
  box.innerHTML=table(c);
  $('.sb-roster').scrollTop=y;$('.sb-roster').scrollLeft=x;
  const side=$('.sb-right'),key=(selected?.id||'overall')+'|'+state.mode;
  side.innerHTML=summary(c,selected);
  if(side.dataset.selection!==key){side.scrollTop=0;side.dataset.selection=key}
  previewOwner();outliers.paint();
 }


 function detail(kind){
  const c=view(),row=c.rows.find(r=>r.id===s.detail)||c.summary;
  const list=(heads,rows)=>`<div class="sb-list"><table class="sb-mini"><thead><tr>${heads.map(x=>'<th>'+esc(x)+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
  const who=esc(row.name||'Overall');
  let html=`<p>${who} · ${dateText()} · ${esc(M.config.include||'All coaching descriptions')}</p>`;
  let title='Coaching evidence';
  if(kind==='evidence'){
   const x=row.a.result;
   html+=`<p>${fmt(x.measured)} pairs · ${fmt(x.pending)} missing volume · ${fmt(x.unmatched)} sessions without a matching rep and owner. Showing up to 300 examples.</p>`+
    list(['Coach','Rep','Week','Before','After','Δ pp','Volume','Weeks','Peer Δ'],x.examples.map(e=>[e.coach,e.rep,e.week,percent(100*e.before),percent(100*e.after),pp(100*e.change),e.o+' / '+e.p,e.an+' / '+e.bn,real(e.peer)?pp(e.peer*100):'—']))+
    '<p>Each anchor is one coach, rep and matching week. Pool the available volume in the three weeks on either side. Weight each pair by its smaller volume. Compare with same-coach peers having no matching session in that seven-week window. Overlapping weeks can share results.</p>';
  }
  if(kind==='records'){
   title='Sessions & checklist';
   const recent=k=>row.a.entries.flatMap(x=>x[k]).sort((a,b)=>b.date.localeCompare(a.date));
   const sessions=recent('matched'),items=recent('items');
   html+=`<h3>${fmt(sessions.length)} matching sessions</h3>`+list(['Date','Coach','Associate','Type','Description'],sessions.slice(0,300).map(x=>[x.date,x.coach,x.rep,x.type,x.desc]))+
   `<h3>${fmt(items.length)} checklist records</h3>`+list(['Date','Coach','Associate','Incident','Served','Notes'],items.slice(0,300).map(x=>[x.date,x.coach,x.rep,x.incident,x.served||'—',x.desc]))+
   '<p>Showing the latest 300 of each. Checklist rows use an explicit coach or a unique weekly owner. They are separate from coaching counts.</p>';
  }
  if(kind==='pages'){
   title='Top named pages';
   const totals=p=>{
    const m=new Map();
    for(const v of p?.details||[])if(row.subset.has(v.email)&&named(v.page))m.set(v.page,(m.get(v.page)||0)+v.count);
    return m;
   };
   const a=totals(c.a),b=totals(c.b);
   html='<p>'+who+' · Named objects from Specific Details · Exported totals</p>'+
    (a.size||b.size?list(['Page','Before','After'],[...new Set([...a.keys(),...b.keys()])].sort((x,y)=>(a.get(y)||0)-(a.get(x)||0)).slice(0,300).map(name=>[name,fmt(b.get(name)),fmt(a.get(name))])):'<p>No named pages in these exports.</p>')+action('charts','Compare page mix in Analytics');
  }
  showDialog(title,html).classList.add('sb-detail');
 }
 function save(id,value){
  const prev=M.ownerOverrides()[id];
  if(value&&value!=='-'&&[...M.links].some(([key,l])=>key!==id&&l.name===value)&&!confirm('Another account uses that coach. Save the link and count team results only once?'))return;
  state.undo={id,value:prev};
  state.message=M.setOwner(id,value)?(value==='-'?'Link removed.':value?'Linked to '+value+'.':'Automatic matching restored.'):'Session only. Back up usage to retain this match.';
  state.edit='';window.signalRefreshBoard();
 }
 function inspect(id,editing=false){
  s.detail=id;state.edit=editing?id:'';state.message='';state.mode='summary';
  paint();
  if($('.sb-right'))$('.sb-right').scrollTop=0;
  if(editing){$('[data-owner-find]')?.focus();$('.sb-match')?.scrollIntoView({block:'nearest'})}
  else if(id){
   $('.sb-selected')?.scrollIntoView({block:'nearest'});
   if(innerWidth<970)$('.sb-right')?.scrollIntoView({block:'start'});
  }else if(innerWidth<970)$('.sb-tools')?.scrollIntoView({block:'start'});
 }
 function click(e){
  const extra=e.target.closest('[data-out-filter],[data-out-top],[data-case],[data-out-go]');
  if(extra){
   const d=extra.dataset;
   if(d.outFilter)return outliers.select(d.outFilter);
   if(d.case)return outliers.open(d.case,d.accountKey);
   if(d.outGo){extra.closest('dialog').close();s.by='people';s.q='';s.coach='';state.out=false;state.showPins=false;redraw(false);inspect(d.outGo)}
   $('.sb-area')?.scrollIntoView({block:'start'});return;
  }
  const el=e.target.closest('[data-board]');
  if(!el)return;
  const {board:act,id}=el.dataset;
  el.closest('dialog')?.close();
  switch(act){
   case 'close':return;
   case 'more':return more();
   case 'outlierPage':$('#sb-outliers')?.scrollIntoView({block:'start'});return;
   case 'terms':return SignalTerms.edit();
   case 'help':return showDialog('How to read this board',`<h3>Start with overall ${s.kpi}</h3><p>Choose a team and independently select Before and After usage boards. ${s.kpi} pools all linked team counts from complete Sunday–Saturday weeks. Use Options for a separate weekly reference. Select a coach, then Match to correct an owner.</p>
    <h3>What changed between boards?</h3><p>The top number is After. The small number is After minus Before. A plus means an increase, a minus means a decrease and zero means no change. A dash means a value is missing. Rates use percentage points (pp) and require separate boards in date order. Usage totals include all available accounts for each board. Sort by change, then select any usage or rate heading to rank gains and losses.</p>
    <h3>What changed after coaching?</h3><p>Search terms filters coaching descriptions. Clear the tags to include all sessions. Sessions and Change use coaching dates, separate from the two usage boards. Before and After compare up to three weeks on each side, excluding the session week. Δ pp means percentage points. Improved shows the percentage of measured rep-weeks with a positive change.</p>
    <h3>Who stands out?</h3><p>Change the measure beside Outliers. Flags compare with all peers in the selected group, even while searching. We use a 1.5 × interquartile range rule with eight or more peers. If the middle half is tied, values outside that tie are flagged. Rate flags need 20 opportunities or jobs. Coaching flags need 5 measured pairs. No flags are assigned to missing values.</p>
    <h3>What if Cash is blank?</h3><p>Check the coach link, weekly volume and date coverage. Click Options to change the reference or open Data sources to verify the owner field. A dash is unavailable. A measured 0% has volume.</p>`);
   case 'sortChange':
    state.deltaSort=!state.deltaSort;
    if(!['logins','calls','pages','activity','kpi'].includes(s.sort)||s.sort==='kpi'&&M.referenceAll)s.sort='calls';
    s.asc=false;paint();$('.sb-roster').scrollTop=0;return;
   case 'changeDetail':s.detail=id;state.edit='';state.message='';state.mode='outcomes';paint();if(innerWidth<970)$('.sb-right')?.scrollIntoView({block:'start'});return;
   case 'inspect':return inspect(id);
   case 'overall':return inspect('');
   case 'match':return inspect(id,true);
   case 'cancel':state.edit='';break;
   case 'save':return save(id,$('[data-owner-name]').value);
   case 'ignore':return save(id,'-');
   case 'auto':return save(id,'');
   case 'undo':if(state.undo){M.setOwner(state.undo.id,state.undo.value);state.undo=null;state.message='';window.signalRefreshBoard()}return;
   case 'summary':state.mode='summary';break;
   case 'outcomes':state.mode='outcomes';break;
   case 'moreRows':state.limit+=150;break;
   case 'pins':state.showPins=!state.showPins;redraw(false);return;
   case 'sources':return window.signalSourcesDialog();
   case 'reference':M.configure({retail:id});window.signalRefreshBoard();return;
   case 'charts':return signalNavigate('history');
   case 'study':return signalNavigate('research');
   case 'trends':return explore(false);
   case 'compareChanges':return explore(true);
   case 'evidence':case 'records':case 'pages':return detail(act);
  }
  paint()
 }
 function change(e){
  const el=e.target;
  if(el.hasAttribute('data-owner-name')){previewOwner();return}
  if(el.hasAttribute('data-su-pin')){
   if(el.checked)s.pin.add(el.dataset.suPin);else s.pin.delete(el.dataset.suPin);
   if(!s.pin.size)state.showPins=false;
   const old=$('.sb-roster')?.scrollTop||0;
   redraw(false);if($('.sb-roster'))$('.sb-roster').scrollTop=old;return;
  }
  if(el.dataset.su){state.edit='';state.message='';state.showPins=false;return}
  const k=el.dataset.boardField;if(!k)return;
  if(k==='reference'){M.configure({retail:el.value});el.closest('dialog')?.close();window.signalRefreshBoard();return}
  state[k]=el.type==='checkbox'?el.checked:el.value;
  if(k==='target')state.open=true;
  if(k==='focus'){state.deltaSort=false;s.sort=state.focus;s.asc=false;state.out=false;redraw(false);return}
  paint()
 }
 host.addEventListener('input',e=>{
  if(e.target.hasAttribute('data-owner-find')){
   $('[data-owner-name]').innerHTML=candidates(state.edit,e.target.value);
   previewOwner();
  }
 });
 host.addEventListener('click',click);
 host.addEventListener('change',change);
 host.addEventListener('toggle',e=>{if(e.target.matches('.sb-assoc'))state.open=e.target.open},true);
 return {main,paint,clear,view,outcomes(){state.mode='outcomes'},state};
}
root.SignalBoard={create};
})(globalThis);
