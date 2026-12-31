/* A focused activity study inside All-Star. It receives scoped readers from
   Research Studio, and has no access to a second, unfiltered workbook. */
(function(root){
'use strict';
const A=root.CoachingActivity,finite=Number.isFinite;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>finite(n)?n.toLocaleString(undefined,{maximumFractionDigits:1}):'—';
const change=n=>finite(n)?(n>0?'+':'')+fmt(n):'—';
const stamp=t=>finite(t)?new Date(t).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'}):'—';
const range=(a,b)=>A.date(a)+' – '+A.date(b);
const select=(name,title,choices,value)=>'<label>'+esc(title)+'<select data-ca="'+name+'">'+choices.map(pair=>{
  const [code,text]=Array.isArray(pair)?pair:[pair,pair];return '<option value="'+esc(code)+'" '+(String(value)===String(code)?'selected':'')+'>'+esc(text)+'</option>';
}).join('')+'</select></label>';
const button=(key,label,value='',cls='')=>'<button type="button" class="'+cls+'" data-ca-action="'+key+'" data-value="'+esc(value)+'">'+esc(label)+'</button>';
const check=(name,title,v)=>'<label class="ca-check"><input type="checkbox" data-ca="'+name+'" '+(v?'checked':'')+'>'+esc(title)+'</label>';
const ranges=[1,2,3,4,6,8,13,26,52];
const interval=(w)=>w+(w===1?' week':' weeks');
const stat=(n,key)=>fmt(n)+(finite(n)&&key==='followup'?'%':'');
const graphKeys={sessions:'Coachings',correctives:'Correctives',rate:'Per 100 coachings',people:'People coached',linked:'Prior coaching',followup:'Sessions followed by a warning'};
function chart(series,measure){
 const values=series.map(p=>p[measure]),cap=Math.max(1,...values.filter(finite));
 const n=series.length,width=860,H=146,baseline=115,left=46,bar=(width-left-12)/n;
 const nLabel=Math.max(1,Math.ceil(n/10));
 const grid=[0,.5,1].map(p=>'<line x1="43" x2="849" y1="'+(baseline-96*p)+'" y2="'+(baseline-96*p)+'" stroke="#deE7f2"/><text x="37" y="'+(baseline-96*p+4)+'" text-anchor="end">'+fmt(p*cap)+'</text>').join('');
 const bars=series.map((p,i)=>{
   const val=values[i],h=finite(val)?96*val/cap:0,x=left+i*bar+bar/2;
   const color=!finite(val)?'#aab8cc':i<n/2?'#9ebbe2':'#155bd8';
   const title=range(p.t,p.t+6*A.DAY)+' · '+(val==null?'No coverage or volume':stat(val,measure)+' '+graphKeys[measure]);
   return '<g><title>'+esc(title)+'</title><rect x="'+(x-bar*.36)+'" y="'+(baseline-Math.max(h,2))+'" width="'+bar*.72+'" height="'+Math.max(h,2)+'" rx="3" fill="'+color+'"/>'+
      (n<=18?'<text y="'+(baseline-h-5)+'" x="'+x+'" text-anchor="middle" font-weight="650">'+stat(val,measure)+'</text>':'')+
      (i%nLabel===0?'<text x="'+x+'" y="135" text-anchor="middle">'+stamp(p.t)+'</text>':'')+'</g>';
 }).join('');
 const mid=left+n/2*bar;
 return '<svg role="img" aria-label="'+esc(graphKeys[measure])+' by week, before and after" viewBox="0 0 '+width+' '+H+'">'+grid+bars+'<path d="M'+mid+' 7v112" stroke="#58749a" stroke-dasharray="4 5"/></svg>';
}
function table(head,rows,caption){
 return '<div class="ca-scroll"><table aria-label="'+esc(caption)+'"><thead><tr>'+head.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function exportCSV(title,records){
 const safe=value=>{
   let s=String(value??'');if(typeof value==='string'&&/^[\s]*[=+\-@]/.test(s))s="'"+s;
   return '"'+s.replace(/"/g,'""')+'"';
 };
 const output='\ufeff'+records.map(row=>row.map(safe).join(',')).join('\r\n');
 const url=URL.createObjectURL(new Blob([output],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download=title+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
async function mount(node,api,seed={}){
 const find=selector=>node.querySelector(selector),opts={weeks:4,split:'',days:30,linked:false,confirm:false,terms:'',incident:'',level:'',coach:'',links:{}};
 let selected=seed.copy?'':seed.entry?.id||'',titleText=seed.entry?seed.entry.name+(seed.copy?' copy':''):'';
 const saved=seed.entry?.config;
 opts.terms=seed.terms||'';
 if(saved?.opts){
  for(const key of ['weeks','split','days','linked','terms','incident','level']){
   if(Object.hasOwn(saved.opts,key)&&typeof saved.opts[key]===typeof opts[key])opts[key]=saved.opts[key];
  }
  if(saved.opts.links&&typeof saved.opts.links==='object')opts.links={...saved.opts.links};
 }
 let data,current,aggregate,revision=0,measure='sessions',limit=100,sort='sessions',direction=-1,search='',filterList;
 const source={coaching:'documented_coaching',corrective:'checklist'},headers={},cols={},raw={};
 const labels={coaching:'Documented Coaching',corrective:'Checklist'};
 for(const [k,v] of Object.entries(source)){
   headers[k]=api.heads(v);
   cols[k]=A.fields(headers[k],k,api.mapping(v));
   for(const key of Object.keys(cols[k])){
    const field=saved?.cols?.[k]?.[key];
    if(field===''||headers[k].includes(field))cols[k][key]=field;
   }
   raw[k]=api.rows(v);
 }
 const live=()=>node.isConnected&&api.current();
 function mapping(){
  const fields={coach:'Coach',rep:'Associate',date:'Date',text:'Description',level:'Warning or type',incident:'Incident',staff:'Staff ID',id:'Record ID'};
  return '<details class="ca-source"><summary>Data sources, fields and matching</summary><div class="ca-fieldsets">'+Object.keys(source).map(kind=>
   '<section><strong>'+labels[kind]+' · '+fmt(raw[kind].length)+' rows</strong><div class="ca-fields">'+
    Object.entries(fields).filter(([key])=>key!=='incident'||kind==='corrective').map(([field,title])=>
      select('column.'+kind+'.'+field,title,[['','Choose a column'],...headers[kind]],cols[kind][field])).join('')+'</div></section>').join('')+'</div>'+
    '<p>The coach written on each event owns it. Exact names, reversed names and a unique first initial plus surname can match. Review different names below. The same person must match by ID or an unambiguous name for timing analysis.</p><div id="ca-links"></div>'+
    '<p>A record ID counts once. Without one, matching people, date, owner, type and text count once. Verify coincident sessions in the source.</p><div id="ca-audit"></div></details>';
 }
 function render(){
  node.innerHTML='<div class="ca-title"><div><strong>'+esc(titleText||'Weekly comparison')+'</strong><small>Track coaching volume, warnings and changes by coach.</small></div><div>'+button('save','Save to Library')+button('export','Export comparison')+'</div></div>'+
   '<section class="ca-options">'+
    '<div class="ca-fields">'+select('weeks','Each period',ranges.map(w=>[w,interval(w)]),opts.weeks)+
    '<label>After starts<input type="date" data-ca="split" value="'+esc(opts.split)+'"></label>'+
    '<label>Coaching phrases<input type="search" data-ca="terms" placeholder="Any description" value="'+esc(opts.terms)+'"></label>'+
    select('level','Corrective',['',['Verbal','Verbal'],['Written','Written'],['Final','Final']].map(x=>x||['','All warnings']),opts.level)+
    '<label>Incident keywords<input type="search" data-ca="incident" placeholder="Any incident" value="'+esc(opts.incident)+'"></label>'+button('apply','Apply','','primary')+'</div>'+
    '<div class="ca-line">'+check('linked','Only warnings preceded by a matching coaching',opts.linked)+
    select('days','Look back / ahead',[7,14,21,30,45,60,90].map(x=>[x,x+' days']),opts.days)+button('latest','Use latest dates')+button('reset','Clear filters')+button('milestones','After 3, 4 or 5 coachings →')+'</div>'+
    '<p>Separate phrases with commas. The rate counts warnings per 100 matching sessions. The timing filter requires the same associate and coach on an earlier day.</p>'+
   '</section><div id="ca-status" role="status"></div><div id="ca-results"></div>'+mapping();
 }
 async function refresh(){
  const ticket=++revision;
  const status=find('#ca-status');
  status.textContent='Reading coaching activity…';
  const next=await A.prepare(raw,cols,async(kind,n)=>{
    if(!live()||revision!==ticket)throw new DOMException('Cancelled','AbortError');
    status.textContent='Reading '+labels[kind]+' · '+fmt(n)+' rows';
    await new Promise(r=>setTimeout(r,0));
  });
  if(!live()||revision!==ticket)return;
  data=next;opts.coach='';
  const names=A.overview(data.coaching,data.corrective);
  const links=[...names.aliases].filter(([key])=>!names.all.has(key));
  const area=find('#ca-links');
  area.innerHTML=links.length?'<strong>Coach links for this study</strong><div class="ca-fields">'+links.map(([key,label],i)=>select('link.'+i,label,[[key,'Separate · '+label],...[...names.all]],opts.links[key]||names.links.get(key))).join('')+'</div>':'';
  area.querySelectorAll('select').forEach((el,i)=>{el.dataset.name=links[i][0]});
  find('#ca-audit').innerHTML=Object.entries(data).map(([k,d])=>'<p><b>'+labels[k]+'</b> · '+fmt(d.input)+' rows · '+fmt(d.duplicates)+' duplicates · '+fmt(d.invalid)+' undated · '+fmt(d.unassigned)+' without a coach'+(k==='corrective'?' · '+fmt(d.notWarnings)+' other checklist items':'')+'</p>').join('');
  status.textContent='';draw();
 }
 function controls(){
  for(const el of node.querySelectorAll('.ca-options [data-ca]')){
    const key=el.dataset.ca;
    opts[key]=el.type==='checkbox'?el.checked:['weeks','days'].includes(key)?+el.value:el.value.trim();
  }
 }
 function filters(){
  controls();if(find('[data-ca=split]')?.dataset.auto==='1')opts.split='';
  return {mode:'nth',terms:opts.terms,incident:opts.incident,level:opts.level,days:opts.days};
 }
 api.registerFilters(filters);
 function sourceNotes(){
  const describe=d=>!d.input?'Not loaded':d.lo==null?'No dates':range(d.lo,d.hi);
  return '<div class="ca-note">Coaching dates · '+describe(data.coaching)+' &nbsp; / &nbsp; Checklist dates · '+describe(data.corrective)+
   ' <button type="button" data-ca-action="fields">Review columns</button></div>';
 }
 function draw(reuse=false){
  if(!data||!live())return;
  if(!reuse)aggregate=current=null;
  const box=find('#ca-results');
  if(!data.coaching.input||!cols.coaching.date||!cols.coaching.coach||data.coaching.lo==null){
   box.innerHTML=sourceNotes()+'<div class="ca-attention">Add Documented Coaching with a coach and a date, or review the columns below. Add Checklist to compare warnings. '+api.upload+'</div>';return;
  }
  const available=data.corrective.input&&cols.corrective.date&&cols.corrective.level&&cols.corrective.coach&&data.corrective.lo!=null;
  const timing=available&&(cols.coaching.staff||cols.coaching.rep)&&(cols.corrective.staff||cols.corrective.rep);
  if(!timing){opts.linked=false;find('[data-ca="linked"]').checked=false}
  find('[data-ca="linked"]').disabled=!timing;
  if((opts.terms&&!cols.coaching.text)||(opts.incident&&!cols.corrective.incident&&!cols.corrective.text)){
    box.innerHTML=sourceNotes()+'<div class="ca-attention">Choose the description or incident field before searching it.</div>';return;
  }
  aggregate??=A.analyze(data,{...opts,coach:''});
  if(opts.coach&&!aggregate.byCoach.some(r=>r.coach===opts.coach))opts.coach='';
  current=opts.coach?A.selectCoach(aggregate,opts.coach,data,opts.confirm):aggregate;
  const {span,before,after,change:delta,weekly,quality,pairs}=current;
  const title=aggregate.byCoach.find(r=>r.coach===opts.coach)?.label||'All coaches';
  const start=find('[data-ca=split]');
  if(!opts.split){start.value=A.date(span.split);start.dataset.auto='1'}
  const dates='<span><i></i>Before &nbsp; '+range(span.from,span.split-A.DAY)+'</span><span><i></i>After &nbsp; '+range(span.split,span.to)+'</span>';
  const counts=[['sessions','Coachings'],['people','People coached'],['correctives','Correctives'],['rate','Per 100 coachings'],['linked','Warnings after coaching'],['followup','Sessions → warning']];
  const cards=counts.map(([key,name])=>'<button type="button" data-ca-action="measure" data-value="'+key+'" aria-pressed="'+(measure===key)+'"><small>'+name+'</small><b>'+stat(after[key],key)+'</b><span>'+stat(before[key],key)+' prior · '+change(delta[key])+(key==='followup'&&finite(delta[key])?' pp':' change')+'</span></button>').join('');
  const missing=quality.some(x=>x!=='observed');
  const warnings=(!available?'<div class="ca-attention">Corrective rates require Checklist with a warning level, date and coach. Review the fields below. '+api.upload+'</div>':'')+
   (missing&&!opts.confirm?'<div class="ca-attention">The export dates cover only part of this comparison. Counts reflect available records. A dash means no coverage or no denominator.'+
   check('confirm','I verified both exports cover both periods, including quiet weeks.',false)+'</div>':opts.confirm?'<div class="ca-line">'+check('confirm','Export coverage confirmed for these periods',true)+'</div>':'');
  const columns=measure==='followup'?
   [['label','Coach'],['priorEligible','Eligible before'],['eligible','After'],['priorFollowedSessions','Followed before'],['followedSessions','After'],['priorFollowup','% before'],['followup','% after'],['followupChange','Change (pp)']]:
   [['label','Coach'],['prior','Sessions before'],['sessions','After'],['change','Change'],['priorCorrectives','Warnings before'],['correctives','After'],['priorRate','Per 100 before'],['rate','After'],['linked','After coaching']];
  if(!columns.some(([k])=>k===sort)){sort=measure==='followup'?'eligible':'sessions';direction=-1}
  const list=aggregate.byCoach.slice();
  const val=(r,k)=>k==='label'?r.label:k==='prior'?r.before.sessions:k==='change'?r.change.sessions:k==='followupChange'?r.change.followup:k.startsWith('prior')?r.before[k[5].toLowerCase()+k.slice(6)]:r.after[k];
  list.sort((a,b)=>{
    const x=val(a,sort),y=val(b,sort);
    return x==null&&y==null?0:x==null?1:y==null?-1:direction*(typeof x==='string'?x.localeCompare(y):x-y);
  });
  const totals=aggregate;
  const row=(r,key,selected)=>'<tr class="'+(selected?'ca-on':'')+'"><th scope="row">'+button('coach',r.label,key)+'</th>'+columns.slice(1).map(([id])=>'<td>'+(id==='change'||id==='followupChange'?change(val(r,id)):stat(val(r,id),id==='priorFollowup'?'followup':id))+'</td>').join('')+'</tr>';
  box.innerHTML='<div class="ca-panel">'+
    '<div class="ca-bar"><strong>'+esc(title)+'</strong><div class="ca-legend">'+dates+'</div></div><div class="ca-stats">'+cards+'</div>'+
    (measure==='followup'?'<p>'+fmt(after.followedSessions)+' of '+fmt(after.eligible)+' eligible sessions were followed by a warning for the same coach and associate within '+opts.days+' days. '+(after.sessions!=null?fmt(after.sessions-after.eligible)+' sessions lacked a match or a full follow-up window. ':'')+button('followup','Inspect follow-up')+'</p>':measure==='linked'?'<p>Warnings preceded by a session for the same coach and associate within '+opts.days+' days. Each warning counts once.</p>':'')+
    '<div class="ca-chart">'+chart(weekly,measure)+'</div>'+
    '<div class="ca-foot"><span>Weekly '+graphKeys[measure].toLowerCase()+' · Select a measure or coach to change the graph.</span>'+button('weeks','View weekly data')+'</div></div>'+
    '<section class="ca-panel ca-roster"><div class="ca-bar"><h2>Compare coaches</h2><span>'+fmt(list.length)+' coaches · Select a name to inspect</span><input type="search" aria-label="Find coach in comparison" id="ca-search" placeholder="Find a coach"></div>'+
    '<div class="ca-scroll"><table aria-label="Coaching and corrective comparison"><thead><tr>'+columns.map(([k,l])=>'<th scope="col">'+button('sort',l+(sort===k?(direction<0?' ↓':' ↑'):''),k)+'</th>').join('')+
    '</tr></thead><tbody></tbody></table></div>'+button('more','Show more coaches')+'</section>'+
    '<div class="ca-panel"><div class="ca-bar"><h2>What counted for '+esc(title)+'?</h2>'+button('events','Inspect records')+'</div>'+
    '<p>After period · '+fmt(after.correctives)+' warnings and '+fmt(after.sessions)+' matching sessions. '+(finite(after.rate)?(after.rate/100).toFixed(3)+' warnings per coaching. ':'')+(finite(after.correctives)?'Verbal '+fmt(after.Verbal)+' · Written '+fmt(after.Written)+' · Final '+fmt(after.Final)+'. ':'')+
    'The rate compares event volumes. It does not identify the cause of a warning.</p>'+
    '<p>'+fmt(after.linked)+' warnings had a prior session with the same coach and associate in the preceding '+opts.days+' days. Same-day sessions are excluded. '+fmt(current.noRep)+' warnings have missing or ambiguous associate identifiers.</p>'+
    (timing?'<p>Sessions followed by a warning · '+fmt(after.followedSessions)+' of '+fmt(after.eligible)+' eligible sessions in the after period had at least one later warning. We check days 1–'+opts.days+' after each session, even beyond the selected period. Each session counts once. One warning can follow several sessions.</p>':'<p>Choose an associate name or employee ID in both files to check timing.</p>')+
    (pairs.length?button('pairs','Before and after each warning'):'')+(timing?' '+button('followup','Follow-up by session'):'')+'</div>'+
    sourceNotes()+warnings;
  const lookup=find('#ca-search');
  lookup.value=search;
  filterList=()=>{
    const subset=search?list.filter(r=>A.fold(r.label).includes(A.fold(search))):list;
    find('.ca-roster tbody').innerHTML=row({...totals,label:'Overall'},'',!opts.coach)+subset.slice(0,limit).map(r=>row(r,r.coach,r.coach===opts.coach)).join('');
    find('[data-ca-action=more]').hidden=subset.length<=limit;
    find('.ca-roster .ca-bar span').textContent=fmt(subset.length)+(search?' matching coaches · Overall includes the full group':' coaches · Select a name to inspect');
  };
  filterList();
  if(!list.length)box.querySelector('.ca-roster').insertAdjacentHTML('afterbegin','<div class="ca-attention">No events in the selected dates. Review the dates and phrase filters.</div>');
  const notes=box.querySelectorAll(':scope > .ca-attention,:scope > .ca-line');
  for(const note of notes)box.querySelector('.ca-panel').after(note);
 }

 function evidence(kind){
  if(!current)return;
  const dialog=document.createElement('dialog');
  dialog.className='ca-modal';
  let rows,head,title;
  if(kind==='weeks'){
    title='Weekly comparison';
    head=['Week starting','Period','Coachings','People','Warnings','Per 100','Prior session','Eligible','Then a warning','% followed'];
    rows=current.weekly.map(r=>[A.date(r.t),r.t<current.span.split?'Before':'After',r.sessions,r.people,r.correctives,r.rate,r.linked,r.eligible,r.followedSessions,r.followup]);
  }else if(kind==='followup'){
    title='Warnings within '+opts.days+' days after each coaching';
    head=['Session date','Coach','Associate','Window through','Eligible','Warnings seen','First later warning'];
    rows=current.events.filter(r=>r.kind==='coaching').map(r=>[A.date(r.t),r.owner,r.rep,A.date(r.t+opts.days*A.DAY),!r.associate?'Missing ID':r.eligible?'Yes':'Partial or unavailable',r.associate&&current.allowTiming?r.nextCount:null,A.date(r.nextDate)||'—']);
  }else if(kind==='pairs'){
    title='Sessions within '+opts.days+' days of each warning';
    head=['Date','Coach','Associate','Warning','Prior sessions','Later sessions','Most recent prior','Date coverage'];
    rows=current.pairs.map(r=>[A.date(r.t),r.owner,r.rep,r.level,r.associate?r.prior:null,r.associate?r.later:null,A.date(r.nearest)||'—',r.windowOK?'Inside export':'Partial']);
  }else{
    title='Included records';
    head=['Date','Coach in source','Associate','Record','Type or level','Incident','Description','Input row'];
    rows=current.events.map(r=>[A.date(r.t),r.owner,r.rep,r.kind==='coaching'?'Coaching':'Warning',r.value,r.incident,r.text,r.row]);
  }
  dialog.setAttribute('aria-label',title);
  dialog.innerHTML='<div class="ca-bar"><h2>'+esc(title)+'</h2>'+button('download','CSV')+button('close','Close')+'</div><p>'+fmt(rows.length)+' rows in the two selected periods. '+(kind==='followup'?'Only full windows with a matched associate ID or name are included in the percent. Multiple warnings following one session count once.':kind==='pairs'?'Same-day sessions are excluded. Windows may overlap. Partial windows only show available sessions.':'')+'</p><div class="ca-evidence"></div><div class="ca-bar">'+button('prev','Previous')+'<span></span>'+button('next','Next')+'</div>';
  let page=0;
  function refreshPage(){
   dialog.querySelector('.ca-evidence').innerHTML=table(head,rows.slice(page*100,page*100+100).map(row=>row.map(v=>typeof v==='number'||v==null?fmt(v):esc(v))),title);
   dialog.querySelector('[data-ca-action=prev]').disabled=page<=0;
   dialog.querySelector('[data-ca-action=next]').disabled=page*100+100>=rows.length;
   dialog.querySelector('.ca-bar:last-child span').textContent='Page '+(page+1)+' of '+Math.max(1,Math.ceil(rows.length/100));
  }
  dialog.onclick=e=>{
   const key=e.target.closest('[data-ca-action]')?.dataset.caAction;
   if(key==='close')dialog.close();
   if(key==='prev'){page--;refreshPage()}
   if(key==='next'){page++;refreshPage()}
   if(key==='download')exportCSV('Coaching-'+kind,[head,...rows]);
  };
  node.append(dialog);dialog.onclose=()=>dialog.remove();refreshPage();dialog.showModal();
 }
 function csv(){
  if(!aggregate)return;
  const {span}=aggregate;
  const header=['Coach','From','Through','Period','Sessions','Associates','Warnings','Verbal','Written','Final','Warnings per 100 sessions','Warnings with prior coaching','Eligible sessions','Sessions followed by a warning','Percent followed','Window days','Coaching phrases','Incident filter','Warning filter','Linked only','Coverage confirmed'];
  const records=[header];
  for(const r of [{...aggregate,label:'Overall'},...aggregate.byCoach]){
   for(const key of ['before','after']){
    const m=r[key],prior=key==='before';
    records.push([r.label,A.date(prior?span.from:span.split),A.date(prior?span.split-A.DAY:span.to),key,m.sessions,m.people,m.correctives,...(finite(m.correctives)?[m.Verbal,m.Written,m.Final]:[null,null,null]),m.rate,m.linked,m.eligible,m.followedSessions,m.followup,opts.days,opts.terms,opts.incident,opts.level||'all',opts.linked,opts.confirm]);
   }
  }
  exportCSV('Coachings-and-correctives',records);
 }
 function apply(){
  const previous=opts.split,period=opts.weeks,days=opts.days;
  controls();
  if(find('[data-ca=split]')?.dataset.auto==='1')opts.split='';
  if(previous!==opts.split||period!==opts.weeks||days!==opts.days)opts.confirm=false;
  draw();
 }
 node.oninput=e=>{
  if(e.target.id!=='ca-search')return;
  search=e.target.value;limit=100;filterList?.();
 };
 node.onchange=e=>{
  const el=e.target,key=el.dataset.ca;
  if(!key)return;
  if(key.startsWith('column.')){
   const [,kind,field]=key.split('.');cols[kind][field]=el.value;
   opts.links={};opts.confirm=false;current=aggregate=data=null;find('#ca-results').replaceChildren();refresh().catch(failure);return;
  }
  if(key.startsWith('link.')){opts.links[el.dataset.name]=el.value;opts.coach='';draw();return}
  if(key==='split')delete el.dataset.auto;
  if(key==='confirm'){opts.confirm=el.checked;draw();return}
  if(el.type!=='search')apply();
 };
 node.onkeydown=e=>{if(e.key==='Enter'&&e.target.matches('input[type=search]')){e.preventDefault();apply()}};
 node.onclick=e=>{
   const b=e.target.closest('[data-ca-action]');if(!b||b.closest('.ca-modal'))return;
   const {caAction:key,value}=b.dataset;
   if(key==='export')return csv();
   if(key==='milestones')return api.openStudy(filters());
   if(key==='save'){
    filters();
    const config={opts:{...opts,coach:'',confirm:false},cols};
    api.save('overview',config,selected,titleText||'Coach comparison'+(opts.terms?' · '+opts.terms:''),entry=>{
     selected=entry.id;titleText=entry.name;
     find('.ca-title strong').textContent=entry.name;
    });return;
   }
   if(key==='fields'){const box=find('.ca-source');box.open=true;box.scrollIntoView({block:'nearest'});return}
   if(key==='apply')return apply();
   if(key==='latest'){opts.split='';opts.confirm=false;find('[data-ca=split]').dataset.auto='1';return apply()}
   if(key==='reset'){search='';Object.assign(opts,{linked:false,confirm:false,terms:'',incident:'',level:'',coach:'',split:'',links:{}});render();refresh().catch(failure);return}
   if(key==='sort'){direction=value===sort?-direction:value==='label'?1:-1;sort=value}
   if(key==='measure')measure=value;
   if(key==='coach')opts.coach=value;
   if(key==='more'){limit+=100;filterList?.();return}
   if(['events','weeks','pairs','followup'].includes(key))return evidence(key);
   const prev=find('.ca-roster .ca-scroll'),top=prev?.scrollTop||0,left=prev?.scrollLeft||0;
   draw(true);
   const scroller=find('.ca-roster .ca-scroll');if(scroller){scroller.scrollTop=top;scroller.scrollLeft=left}
   if(key==='coach')find('.ca-panel')?.scrollIntoView({block:'nearest'});
 };
 function failure(error){if(error.name!=='AbortError'&&live())find('#ca-status').textContent='Check your data fields. '+error.message}
 render();
 try{await refresh();if(seed.run&&live())find('#ca-results')?.scrollIntoView({block:'start'})}catch(error){failure(error)}
}
root.AllStarCoachingActivity={mount};
})(window);
