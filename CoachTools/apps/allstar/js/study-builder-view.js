/* Editable studies in the scoped All-Star workspace. Only the choices are
   stored. Preview and results always use the currently selected sources. */
(function(root){
'use strict';
const S=root.AllStarStudy,A=root.CoachingActivity,I=root.ResearchInputs,Q=root.AllStarQuick;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=x=>Number.isFinite(x)?x.toLocaleString('en-US',{maximumFractionDigits:2}):'—';
const pct=x=>Number.isFinite(x)?fmt(100*x)+'%':'—';
const shown=(v,p)=>p?pct(v):fmt(v);
const delta=(v,p)=>!Number.isFinite(v)?'—':(v>0?'+':'')+fmt(v*(p?100:1))+(p?' pp':'');
const clone=x=>JSON.parse(JSON.stringify(x));
const button=(action,title,value='',cls='')=>'<button type="button" class="'+cls+'" data-sl="'+action+'" data-v="'+esc(value)+'">'+esc(title)+'</button>';
const check=(k,l,v)=>'<label class="sl-check"><input type="checkbox" data-sl-key="'+k+'" '+(v?'checked':'')+'>'+esc(l)+'</label>';
const input=(k,l,v='',type='text',extra='')=>'<label>'+esc(l)+'<input type="'+type+'" data-sl-key="'+k+'" value="'+esc(v)+'" '+extra+'></label>';
const select=(k,l,items,v)=>'<label>'+esc(l)+'<select data-sl-key="'+k+'">'+items.map(item=>{
 const [key,title]=Array.isArray(item)?item:[item,item];
 return '<option value="'+esc(key)+'" '+(String(key)===String(v)?'selected':'')+'>'+esc(title)+'</option>';
}).join('')+'</select></label>';
const line=(...v)=>'<div class="sl-line">'+v.join('')+'</div>';
const message=s=>'<p class="sl-help">'+esc(s)+'</p>';
const info=(n,title,inside)=>'<section class="sl-card"><h3><i>'+n+'</i>'+esc(title)+'</h3>'+inside+'</section>';
const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].map((d,i)=>[i,d]);
const modes=[['nth','After a selected count','Compare outcomes after event 3, 4 or 5.'],['prior','Count earlier events','How often was there activity before an outcome?'],['same','Same reporting week','Match different dates in the same period.'],['profile','Match by person or key','Combine dated or undated lists.']];
const groups=[['coach','Coach'],['person','Person or key'],['all','Overall'],['day','Date'],['week','Week'],['month','Month'],['year','Year'],['column','Another field']];
const filters=[['any','Contains any'],['all','Contains all'],['is','Equals any'],['isnot','Does not equal'],['exclude','Excludes'],['filled','Has a value'],['empty','Is blank'],['gte','At least'],['lte','At most'],['gt','Greater than'],['lt','Less than']];
const kinds=[['warning','Corrective warning'],['event','Any matching event'],['count','Count rows'],['unique','Count distinct values'],['sum','Total'],['mean','Average'],['ratio','Rate from counts'],['percent','Average rate (0.45 or 45%)'],['points','Average rate (45 means 45%)'],['median','Median'],['min','Minimum'],['max','Maximum']];
const library=()=>root.AllStarCoachingStudies.list('builder');
function csv(name,rows){
 const field=x=>{const s=String(x??'');return '"'+(typeof x==='string'&&/^\s*[+=@-]/.test(s)?"'":'')+s.replace(/"/g,'""')+'"'};
 const blob=new Blob(['\ufeff',rows.map(row=>row.map(field).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
 const a=document.createElement('a');a.download=name+'.csv';a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function mount(node,api,seed={}){
 const $=s=>node.querySelector(s),live=()=>node.isConnected&&api.current();
 let selected='',titleText='';
 let q={sheetRows:{}},result,study,ticket=0,issues=[],notice='',search='',limit=75,open=new Set(),dir=-1,sort=0;
 const candidates=()=>{
  const m=new Map();
  for(const src of api.sources())m.set(src.value,src.label||src.value);
  for(const [id] of I.books)m.set(id,I.label(id));
  for(const [key,name] of [['documented_coaching','Documented Coaching'],['checklist','Checklist'],['weeklyRetail','Weekly Retail'],['weeklyReferral','Weekly Referral']])if(!m.has(key))m.set(key,name);
  return [...m];
 };
 const title=s=>candidates().find(([k])=>k===s)?.[1]||s||'Choose a source';
 const headers=source=>{try{return I.sheet(source)?I.info(source,q)?.headers||[]:api.heads(source)||[]}catch{return []}};
 const choices=(source,empty='Choose a column')=>[['',empty],...headers(source)];
 function defaultSide(source,key){
  const h=headers(source);
  let mapped={};try{mapped=I.sheet(source)?I.mapping(h):api.mapping(source)||{}}catch{}
  const fields=S.fields(h,source,mapped);
  const s={source,...fields,extra:'',value:'',den:'',warning:'',kind:source==='checklist'?'warning':'event'};
  if(key==='b'&&source!=='checklist'){
   const stat=Q.metric(source,h,'cash',I.exact)||Q.metric(source,h,'wipers',I.exact);
   if(stat){s.kind=stat.denominator?'ratio':'mean';s.value=stat.numerator||stat.field;s.den=stat.denominator||''}
  }
  return s;
 }
 function autoLink(){
  if(q.a.staff&&q.b.staff){
   q.a.rep=q.a.staff;q.b.rep=q.b.staff;
  }
  q.match=q.a.coach&&q.b.coach?(q.a.rep&&q.b.rep?'both':'coach'):q.a.rep&&q.b.rep?'person':q.mode==='same'?'calendar':'person';
  q.group=q.a.coach?'coach':q.a.rep?'person':'all';
 }
 function init(mode='nth'){
  q={sheetRows:{},mode,match:'both',group:'coach',groupField:'',counts:'3, 4, 5',unit:'days',start:0,period:'week',shift:0,
   every:false,collapse:true,priorUnit:'days',before:30,after:30,lookback:30,exact:false,confirm:false,full:false,weekly:false,common:false,total:false,weight:'volume',from:'',to:'',
   lookup:{enabled:false,source:'',key:'',rep:'',value:'',raw:false,only:false,filters:[]}};
  q.a=defaultSide('documented_coaching','a');
  const retail=headers('weeklyRetail').length?'weeklyRetail':headers('weeklyReferral').length?'weeklyReferral':'';
  q.b=defaultSide((mode==='same'||mode==='profile'||mode==='nth'&&!headers('checklist').length)&&retail?retail:'checklist','b');
  if(retail&&q.b.source===retail){q.unit='weeks';q.before=q.after=3;q.weekly=true}
  if(seed.terms&&q.a.text)q.a.filters.push({field:q.a.text,op:'any',value:seed.terms});
  if(seed.incident&&q.b.source==='checklist'){
   const name=I.exact(headers('checklist'),['Incident','Incident Type','Incident Category','Description']);
   if(name)q.b.filters.push({field:name,op:'any',value:seed.incident});
  }
  if(seed.level)q.b.warning=seed.level;
  if(seed.days&&q.b.source==='checklist')q.before=q.after=q.lookback=+seed.days;
  autoLink();open.clear();notice='';issues=[];clearResults();
 }
 function restore(entry,copy=false){
  init(entry.config.mode);
  const config=clone(entry.config),defaults=q;
  q={...defaults,...config,confirm:false};
  for(const k of ['a','b','lookup']){
   const values=config[k]||{};
   q[k]={...defaults[k],...values,filters:Array.isArray(values.filters)?values.filters.filter(x=>x&&typeof x.field==='string'&&typeof x.op==='string'):[]};
  }
  q.sheetRows=config.sheetRows&&typeof config.sheetRows==='object'?config.sheetRows:{};
  selected=copy?'':entry.id;titleText=entry.name+(copy?' copy':'');
  notice='Loaded '+entry.name+'. Review the fields before running.';
 }
 function clearResults(){ticket++;result=null;study=null;search='';limit=75;dir=-1;sort=0}
 function options(s){const list=candidates();if(s&&!list.some(([id])=>id===s))list.unshift([s,s+' · attach again']);return list}
 function remember(){open=new Set([...node.querySelectorAll('details[open][data-panel]')].map(e=>e.dataset.panel))}
 const detail=(key,label,body,show=false)=>'<details data-panel="'+key+'" '+(open.has(key)||show?'open':'')+'><summary>'+esc(label)+'</summary>'+body+'</details>';
 const stateKey=k=>k.split('.').reduce((a,b)=>a?.[b],q);
 function put(k,v){const parts=k.split('.'),end=parts.pop();let p=q;for(const key of parts)p=p[key];p[end]=v}
 const picker=(side,field,label,empty)=>select(side+'.'+field,label,choices(q[side].source,empty),q[side][field]);
 function sourcePicker(k,label){
  const s=q[k],tab=I.sheet(s.source)?I.info(s.source,q):null;
  return select(k+'.source',label,[['','Choose a source'],...options(s.source)],s.source)+
   (tab&&!tab.fixed?input('header.'+k,'Header row',tab.header,'number','min="1" max="'+(tab.bounds.e.r+1)+'"'):'');
 }
 function conditions(k){
  const s=q[k],rules=s.filters||[];
  return '<div class="sl-rules">'+rules.map((r,i)=>{
   const key=k+'.filters.'+i;
   return line(select(key+'.field',i?'And field':'Filter field',choices(s.source),r.field),select(key+'.op','Condition',filters,r.op),
    !['filled','empty'].includes(r.op)?input(key+'.value','Match',r.value,'text','placeholder="Word or values, separated by commas"'):'',
    button('removeRule','Remove',k+':'+i,'sl-link'));
  }).join('')+button('rule',rules.length?'+ Add condition':'+ Filter rows',k,'sl-link')+'</div>';
 }
 function eventPart(k){
  const s=q[k],isA=k==='a',h=headers(s.source);
  const number=S.valueKinds.includes(s.kind),fields=line(
   sourcePicker(k,isA?'Activity source':'Result source'),picker(k,'date','Date','No date · match by key'));
  const side=line(q.match==='coach'||q.match==='calendar'?'':picker(k,'rep',q.match==='exact'?'ID or shared key':'Person or key'),
    q.match==='calendar'?'':picker(k,'coach','Coach','No coach'));
  const metric=!isA?line(select('b.kind','Measure',q.mode==='prior'?kinds.slice(0,2):kinds,s.kind),
    s.kind==='warning'?picker(k,'level','Corrective field')+select('b.warning','Level',[['','Any warning'],'Verbal','Written','Final'],s.warning):
    number?picker(k,'value',s.kind==='ratio'?'Numerator':'Value')+(s.kind==='ratio'?picker(k,'den','Denominator'):''):''):'';
  return info(isA?1:2,isA?'What counts as activity?':'What result do you want?',fields+
   (h.length?side+metric+conditions(k)+detail(k+'-advanced','Record IDs and duplicates',line(picker(k,'id','Unique event ID','No event ID'),check(k+'.dedup','Skip exact duplicates without IDs',s.dedup))+message('A record ID counts once. A person’s ID belongs in the matching field above.')):
    message('No fields available. Choose a loaded source or attach a workbook.')));
 }

 function lookupPart(){
  const s=q.lookup,r=q.mode==='prior'?'b':'a';
  return detail('lookup','Optional roster or extra grouping',line(check('lookup.enabled','Use another sheet for groups or membership',s.enabled))+
   (s.enabled?line(sourcePicker('lookup','Lookup source'),
   select('lookup.key','From '+(r==='a'?'activity':'result'),choices(q[r].source),s.key),picker('lookup','rep','Match this key'),picker('lookup','value','Group from lookup'))+
   line(check('lookup.raw','Use IDs exactly',s.raw),check('lookup.only','Keep matched members only',s.only))+conditions('lookup')+
   message('A static roster describes the selected records. It cannot establish who was assigned on a past date. Conflicting lookup values are flagged.'):''),s.enabled);
 }
 function milestoneNumbers(){
  if(!['prior','nth'].includes(q.mode))return '';
  const every=q.mode==='nth'?check('every','Every event',q.every):'';
  if(q.mode==='nth'&&q.every)return '<div class="sl-numbers">'+line(every,check('collapse','One per matching key and '+(q.unit==='weeks'?'week':'day'),q.collapse!==false))+'</div>';
  return '<div class="sl-numbers">'+line(every,input('counts',q.mode==='prior'?'Earlier event counts':'Event numbers to compare',q.counts,'text','placeholder="3, 4, 5" class="sl-counts"'),
    ...[1,2,3,4,5,10].map(n=>button('toggle',n,n,String(q.counts).split(/[ ,;|]+/).includes(String(n))?'sl-chip on':'sl-chip')),
    button('demoCounts','3 / 4 / 5','','sl-link'))+'</div>';
 }
 function setup(){
  const {mode}=q,prior=mode==='prior',nth=mode==='nth',same=mode==='same',src=prior?q.b:q.a;
  let timing='';
  if(nth){
   timing+=line(select('unit','Compare in',[['days','Calendar days'],['weeks','Reporting weeks']],q.unit),
    input('before','Before',q.before,'number','min="1"'),input('after','After',q.after,'number','min="1"'),
    q.every?'':check('common','Same people at every count',q.common));
  }
  if(prior)timing+=line(select('exact','Count rule',[[0,'At least this many'],[1,'Exactly this many']],+q.exact),select('priorUnit','Look back in',[['days','Days'],['weeks','Full reporting weeks']],q.priorUnit||'days'),input('lookback','Periods before result',q.lookback,'number','min="1"'));
  if(same)timing+=line(select('period','Match dates in the same',[['day','Day'],['week','Reporting week'],['month','Month'],['year','Year']],q.period),
   input('shift','Shift result dates by days',q.shift,'number','step="1"'));
  const matchOptions=[['both','Coach and person'],['person','Person across coaches'],['coach','Coach only'],['exact','ID or custom key'],...(same?[['calendar','Calendar period only']]:[])];
  const controls=line(select('match','Connect by',matchOptions,q.match),select('start','Week starts',days,q.start),
    select('group','Show by',[...groups,...(q.lookup.enabled?[['lookup','Lookup group']]:[])],q.group),
    q.group==='column'?select('groupField','Group field',choices(src.source),q.groupField):'',
    input('from',prior?'Results from':mode==='profile'?'Dated rows from':'Activity from',q.from,'date'),input('to','Through',q.to,'date'));
  const events=['event','warning','count','unique'].includes(q.b.kind);
  const extra=detail('extra','More matching and calculation options',
   line(picker('a','extra','Additional activity key','None'),picker('b','extra','Additional result key','None'))+
   message('If you add a second key, both columns must match. Use this for a location, department or account number.')+
   line(q.b.kind==='ratio'?select('weight','Combine rates',[['volume','Pool counts'],['equal','Average each matched rate']],q.weight):'',
    ['sum','count'].includes(q.b.kind)&&!prior&&!nth?check('total','Show total across matches',q.total):'',
    nth&&!events?check('full','Require every period on each side',q.full):'',
    nth&&q.unit==='weeks'&&events?check('weekly','Result dates represent full weeks',q.weekly):'',
    events?check('confirm','I verified the exports include quiet periods',q.confirm):'')+
   message('Dates outside the visible export range are unmeasured by default. Confirm coverage only if you know those periods are in the file.'));
  return info(3,'How should the records connect?',timing+controls+lookupPart()+extra);
 }
 function explain(p){
  const src=title(p.a.source),dst=title(p.b.source);
  const link={both:'the same person and coach',person:'the same person across coaches',coach:'the same coach',exact:'the same key',calendar:'the period alone'}[p.match];
  const names=String(p.counts).split(/[,;|\s]+/).filter(Boolean).join(', ');
  if(p.mode==='profile')return 'Connect '+src+' to '+dst+' using '+link+'. Only dated records use the date range. Undated values remain a snapshot.';
  if(p.mode==='same')return 'Combine records for '+link+' within the same '+p.period+'. '+(p.period==='week'?'Weeks begin on '+days[Number(p.start)][1]+'. ':'')+'Multiple activity rows in one period share a single outcome.';
  if(p.mode==='prior')return 'For every qualifying '+dst+' event, count matching '+src+' records for '+link+' in the prior '+p.lookback+(p.priorUnit==='weeks'?' full weeks. Exclude the result week.':' days. Exclude the result day.')+' Compare '+(p.exact?'exactly ':'at least ')+names+'.';
  if(p.every)return 'Compare '+dst+' for '+p.before+' '+p.unit+' before and '+p.after+' after each '+src+' event for '+link+'. Exclude the event '+(p.unit==='weeks'?'week':'day')+'.'+(p.collapse!==false?' Repeated events in that period count once.':'');
  return 'Count '+src+' records for '+link+' from the start of the selected history. Compare '+dst+' for '+p.before+' '+p.unit+' before and '+p.after+' after event numbers '+names+'. Exclude the event '+(p.unit==='weeks'?'week':'day')+'.';
 }
 function render(){
  const saved=library(),chosen=saved.findIndex(r=>r.id===selected);
  node.innerHTML='<div class="sl-head"><div><strong>'+esc(titleText||'New study')+'</strong><small>Connect sources, choose a time window and test an outcome.</small></div><div>'+
   '<label class="sl-file">Attach workbook<input type="file" multiple accept=".xlsx,.xls,.csv" data-sl-files></label> '+api.upload+' '+button('save','Save to Library')+' '+button('runTop','Run study','','primary')+'</div></div>'+
   (saved.length?line(select('reuse','Open from Library',[['','Choose a saved study'],...saved.map((r,i)=>[i,r.name+' · '+r.folder])],chosen<0?'':chosen),chosen<0?'':button('forget','Remove from Library','','sl-link')):'')+
   '<div class="sl-modes">'+modes.map(([k,label,text])=>'<button type="button" data-sl="mode" data-v="'+k+'" aria-pressed="'+(q.mode===k)+'"><b>'+esc(label)+'</b><small>'+esc(text)+'</small></button>').join('')+'</div>'+
   milestoneNumbers()+'<div class="sl-parts">'+eventPart('a')+eventPart('b')+'</div>'+setup()+
   '<div class="sl-run"><p>'+esc(explain(q))+'</p>'+button('reset','Reset')+button('run','Run study →','','primary')+'</div>'+
   '<p class="sl-status" role="status">'+esc(notice)+'</p><div id="sl-output"></div>';
 }
 const periodLabel=(p,n)=>p.mode==='prior'?(p.exact?'Exactly ':'At least ')+n:p.mode==='nth'?(p.every?'Every event':'After #'+n):'Result';
 const measureLabel=p=>p.mode==='prior'?'Share meeting the count':p.b.kind==='event'?'With a matching event':p.b.kind==='warning'?'With a corrective':p.b.kind==='ratio'?p.b.value+' ÷ '+p.b.den:
     p.b.kind==='count'?(p.total&&p.mode!=='nth'?'Matching rows':'Rows per match'):(kinds.find(([k])=>k===p.b.kind)?.[1]||'')+' · '+p.b.value;
 const isRate=p=>p.mode==='prior'||['event','warning','ratio','percent','points'].includes(p.b.kind);
 function details(p,r){
  const lines=[...issues];
  for(const [key,t] of [['a',r.a],['b',r.b]]){
   const label=title(p[key].source);
   lines.push(label+' · '+fmt(t.input)+' rows. '+fmt(t.undated)+' undated or malformed, '+fmt(t.unkeyed)+' missing keys, '+fmt(t.duplicate)+' duplicates, '+fmt(t.filtered)+' filtered, '+fmt(t.unusable)+' unusable values.'+
    (t.lo!=null?' Observed '+A.date(t.lo)+' to '+A.date(t.hi)+'.':' No dates used.'));
  }
  if(r.stats.ambiguous||r.stats.unmatched)lines.push('Lookup · '+fmt(r.stats.ambiguous)+' conflicting groups, '+fmt(r.stats.unmatched)+' missing groups, '+fmt(r.stats.filtered)+' excluded by membership.');
  if(r.stats.collapsed)lines.push(fmt(r.stats.collapsed)+' extra events in the same period counted once.');
  if(r.stats.conflicting)lines.push(fmt(r.stats.conflicting)+' keys have multiple groups and appear separately.');
  if(r.stats.noKey)lines.push(fmt(r.stats.noKey)+' activity or result rows had no related key in the other source. Absence of a matching event is counted only when its period is covered.');
  if(r.stats.excluded)lines.push(fmt(r.stats.excluded)+' observations excluded to compare the same people.');
  const reasons=new Map();
  for(const row of r.evidence)for(const reason of [row.reason,row.preReason])if(reason)reasons.set(reason,(reasons.get(reason)||0)+1);
  for(const [reason,count] of reasons)lines.push(reason+' · '+fmt(count)+' windows.');
  return detail('audit','Skipped records and matching details',lines.map(message).join(''),issues.length>0||!r.total.some(t=>t.n));
 }
 function describe(s,p){
  return s.rate?fmt(s.matched)+' of '+fmt(s.n)+' eligible':fmt(s.n)+' measured · '+fmt(s.outcomes)+' result rows';
 }
 function draw(){
  const p=study,r=result;if(!r)return;
  const rate=isRate(p),nth=p.mode==='nth',out=$('#sl-output');
  const skip=!!(r.a.undated||r.b.undated||r.a.unkeyed||r.b.unkeyed||r.a.unusable||r.b.unusable||issues.length);
  const cards=r.levels.map((level,i)=>{
   const t=r.total[i];
   return '<button type="button" data-sl="evidence" data-v="'+i+'"><small>'+esc(periodLabel(p,level))+'</small><b>'+shown(t.x,rate)+'</b>'+
    '<span>'+esc(describe(t,p))+'</span>'+(nth?'<span>'+fmt(t.total)+' reached · '+fmt(t.total-t.n)+' unavailable</span>':'')+
    (nth?'<span class="sl-pair">'+fmt(t.paired)+' paired · '+shown(t.pre,rate)+' → '+shown(t.post,rate)+' <b>'+delta(t.change,rate)+'</b></span>':'')+'</button>';
  }).join('');
  out.innerHTML='<section class="sl-card sl-results"><div class="sl-head"><div><small>STUDY RESULTS</small><h2>'+esc(measureLabel(p))+'</h2></div>'+
   button('export','Export comparison')+'</div><p>'+esc(explain(p))+'</p>'+
   '<div class="sl-cards">'+cards+'</div>'+
   (nth?message('The main value uses every eligible follow-up. Paired change uses only records measured on both sides. Windows may overlap.'+(p.every?' One person can appear multiple times.':' Later counts can represent different people.')):'')+
   (!r.total.some(t=>t.n)?'<p class="sl-warn">No complete comparisons. Check the date window, matching keys or event numbers. See the records below.</p>':'')+
   (skip?'<p class="sl-warn">Some records could not be used. Available results are shown.</p>':'')+
   details(p,r)+'<div class="sl-head"><h3>Compare groups</h3><input id="sl-query" type="search" placeholder="Find a group" aria-label="Search results"></div>'+
   '<div class="sl-scroll"><table><thead></thead><tbody></tbody></table></div>'+
   button('more','Show more groups','','sl-link')+message('Select any result to inspect the records. A dash indicates insufficient data. These comparisons describe associations.')+'</section>';
  drawRows();
 }

 function drawRows(){
  const r=result,p=study,rate=isRate(p),items=r.byGroup.map((g,i)=>({...g,i})).filter(g=>!search||A.fold(g.label).includes(A.fold(search)));
  if(sort>=0&&!['month','year','day','week'].includes(p.group))items.sort((a,b)=>{
   const v=a.values[sort]?.x,w=b.values[sort]?.x;
   return v==null&&w==null?0:v==null?1:w==null?-1:dir*(v-w);
  });
  let max=0;
  for(const g of items)for(const s of g.values)if(Number.isFinite(s.x))max=Math.max(max,Math.abs(s.x));
  $('#sl-output thead').innerHTML='<tr><th>Group</th>'+r.levels.map((l,i)=>'<th>'+button('sort',periodLabel(p,l)+(sort===i?(dir<0?' ↓':' ↑'):''),i,'sl-link')+'</th>').join('')+'</tr>';
  $('#sl-output tbody').innerHTML=items.slice(0,limit).map(g=>'<tr><th scope="row">'+esc(g.label)+'</th>'+g.values.map((s,j)=>
    '<td><button type="button" data-sl="evidence" data-v="'+j+':'+g.i+'"><strong>'+shown(s.x,rate)+'</strong> <small>'+esc(s.rate?fmt(s.matched)+' / '+fmt(s.n):'n = '+fmt(s.n))+'</small>'+
    (Number.isFinite(s.x)?'<i><em style="width:'+Math.min(100,Math.abs(s.x)*100/((s.rate?1:max)||1))+'%"></em></i>':'')+
    (p.mode==='nth'?'<small>'+shown(s.pre,rate)+' → '+shown(s.post,rate)+' · '+delta(s.change,rate)+'</small>':'')+'</button></td>').join('')+'</tr>').join('');
  $('[data-sl=more]').hidden=items.length<=limit;
 }
 const stamp=t=>Number.isFinite(t)?A.date(t):'';
 function evidence(val){
  const [col,idx]=val.split(':'),level=result.levels[col],group=result.byGroup[idx]?.label;
  const p=study,rate=isRate(p),label=periodLabel(p,level)+(group?' · '+group:' · All groups');
  const entries=result.evidence.filter(r=>r.level===level&&(!group||group===r.group));
  const head=['Group','Coach','Person','Period or date','Activity count','Before','Result','Result rows','First match','Status','Source row','Related row','Prior from','Prior through','After from','After through'];
  const convert=r=>[r.group,r.coach,r.rep,r.period||stamp(r.day),r.activity,
   r.pair?shown(r.pre.x,rate):'—',r.reason?'—':shown(r.post.x,rate),r.post.n,stamp(r.firstRelated),
   r.reason||r.preReason&&'After only · '+r.preReason||'Measured',r.row,r.relatedRow,stamp(r.beforeFrom),stamp(r.beforeTo),stamp(r.afterFrom),stamp(r.afterTo)];
  const d=document.createElement('dialog');d.className='sl-dialog';d.setAttribute('aria-label',label);
  d.innerHTML='<div class="sl-head"><h2>'+esc(label)+'</h2>'+button('download','Download CSV')+button('close','Close')+'</div>'+
   message(fmt(entries.length)+' observations. Row positions refer to the selected data view or the workbook row when available.')+
   '<div class="sl-scroll"><table><thead><tr>'+head.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody></tbody></table></div><div class="sl-head">'+button('prev','Previous')+'<span></span>'+button('next','Next')+'</div>';
  let pg=0;
  function show(){
   d.querySelector('tbody').innerHTML=entries.slice(pg*75,(pg+1)*75).map(r=>'<tr>'+convert(r).map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('');
   d.querySelector('.sl-head span').textContent='Page '+(pg+1)+' of '+Math.max(1,Math.ceil(entries.length/75));
   d.querySelector('[data-sl=prev]').disabled=!pg;d.querySelector('[data-sl=next]').disabled=(pg+1)*75>=entries.length;
  }
  d.onclick=e=>{
   e.stopPropagation();
   const action=e.target.closest('[data-sl]')?.dataset.sl;
   if(action==='close')d.close();
   if(action==='next'){pg++;show()}
   if(action==='prev'){pg--;show()}
   if(action==='download')csv('Study-records',[head,...entries.map(convert)]);
  };
  d.onclose=()=>d.remove();node.append(d);show();d.showModal();
 }
 function exportResults(){
  const p=study,r=result;
  const head=['Group','Comparison','Reached','Eligible','Value','Met condition','Paired','Before','After','Change','Units','Activity','Result source','Matching','Question'];
  const body=[head];
  for(const g of [{label:'Overall',values:r.total},...r.byGroup]){
   g.values.forEach((t,j)=>body.push([g.label,periodLabel(p,r.levels[j]),t.total,t.n,t.x,t.rate?t.matched:'',t.paired,t.pre,t.post,t.change,
    isRate(p)?'Fraction':'Number',title(p.a.source),title(p.b.source),p.match,explain(p)]));
  }
  csv('Study-comparison',body);
 }
 // Keep valid activity visible when a secondary worksheet is missing.
 // This is a source count, never an inferred event rate or an invented date.
 function availableRows(p,data,h,reason){
  const parts=[];
  for(const key of ['a','b']){
   const s=p[key],cols=h[key]||[],rows=data[key]||[];
   if(!rows.length||s.filters.some(f=>!cols.includes(f.field)))continue;
   let keep;try{keep=S.filters(s.filters)}catch{continue}
   let n=0,missing=0,lo=null,hi=null;
   const observed=new Set(),times=new Map();
   for(const row of rows){
    if(!row||!keep(row))continue;
    if(s.kind==='warning'&&key==='b'&&s.level){
     const level=A.severity(row[s.level]);if(!level||s.warning&&s.warning!==level)continue;
    }
    if(s.date){
     const raw=row[s.date];if(!times.has(raw))times.set(raw,A.when(raw));
     const t=times.get(raw);
     if(!Number.isFinite(t)){missing++;continue}
     const stamp=A.date(t);
     if(p.from&&stamp<p.from||p.to&&stamp>p.to)continue;
     if(lo==null||t<lo)lo=t;if(hi==null||t>hi)hi=t;
    }
    n++;
    if(s.rep&&row[s.rep])observed.add(A.fold(row[s.rep]));
   }
   parts.push('<article><b>'+esc(title(s.source))+'</b>'+message(fmt(n)+' filtered rows'+(observed.size?' · '+fmt(observed.size)+' unique people or keys':'')+(missing?' · '+fmt(missing)+' invalid dates skipped':'')+(lo!=null?' · '+A.date(lo)+' to '+A.date(hi):''))+'</article>');
  }
  const out=$('#sl-output');
  out.innerHTML='<section class="sl-card"><h2>Available records</h2>'+message(reason)+issues.map(message).join('')+parts.join('')+
   message('Source counts are shown before the join. Comparisons need the relevant fields on both sides.')+
   (p.mode!=='profile'&&(!p.a.date||!p.b.date)?button('mode','Match by person or key','profile'):'')+'</section>';
  out.scrollIntoView({block:'nearest'});
 }
 function reconcile(p,h){
  const labels={a:'Activity',b:'Results',lookup:'Lookup'};
  if(p.mode==='prior'||p.mode==='nth'&&!p.every){
   const raw=String(p.counts||'').split(/[,;|\s]+/).filter(Boolean);
   const keep=raw.filter(v=>Number.isSafeInteger(+v)&&+v>=(p.mode==='prior'?0:1));
   if(keep.length&&keep.length!==raw.length){
    issues.push('Skipped non-numeric or invalid event counts. Used '+keep.join(', ')+'.');
    p.counts=keep.join(', ');
   }
  }
  for(const [k,spec] of [['a',p.a],['b',p.b],['lookup',p.lookup]]){
   const all=spec.filters||[];
   // A fresh, blank editor row is not a filter. A specified rule whose
   // column went missing is retained and reported so scope never expands.
   spec.filters=all.filter(f=>['empty','filled'].includes(f.op)||String(f.value??'').trim());
   if(spec.filters.length!==all.length)issues.push(labels[k]+' · Unfinished blank filters ignored.');
  }
  for(const k of Object.keys(h)){
   const s=p[k],head=h[k];if(!head.length)continue;
   for(const field of ['id','date','extra','text','staff','coach','rep']){
    if(s[field]&&!head.includes(s[field])){
     const detected=k==='lookup'?null:defaultSide(s.source,k)[field];
     issues.push(labels[k]+' · '+s[field]+' unavailable.'+(detected?' Using '+detected+'.':''));
     s[field]=detected||'';
    }
   }
  }
  if(!!p.a.extra!==!!p.b.extra)throw Error('Choose the second key on both sides, or clear both additional keys.');
  if(p.lookup.enabled&&!h.lookup?.length){
   issues.push('The lookup is unavailable. No roster groups can be assigned.');
   if(!p.lookup.only){p.lookup.enabled=false;if(p.group==='lookup')p.group='coach'}
  }
  if(p.mode==='profile'&&!p.a.date&&!p.b.date){p.from=p.to=''}
 }
 async function run(){
  const id=++ticket,p=clone(q),keys=['a','b',...(p.lookup.enabled?['lookup']:[])],status=$('.sl-status');
  result=null;issues=[];$('#sl-output').replaceChildren();
  const ok=()=>live()&&ticket===id;
  let lastYield=0;
  async function pause(label,n){
   if(!ok())throw new DOMException('Cancelled','AbortError');
   if(n&&performance.now()-lastYield<9)return;
   status.textContent=label+(n?' · '+fmt(n):'')+'…';
   if(root.scheduler?.yield)await root.scheduler.yield();else await new Promise(r=>setTimeout(r,0));
   lastYield=performance.now();
  }
  try{
   const input={},mapped={};
   for(const k of keys){
    const s=p[k];
    try{
     if(I.sheet(s.source))await I.prepare(s.source,p,()=>pause('Reading worksheet'));
     input[k]=api.rows(s.source)||[];
     mapped[k]=headers(s.source);
     if(I.sheet(s.source)&&api.visible){
      const scoped=[];
      for(let i=0;i<input[k].length;i++){
       const row=input[k][i];
       if(row&&api.visible({_rep:row[s.rep]||'',_team:row[s.coach]||''}))scoped.push(row);
       if(i&&i%3000===0)await pause('Applying your data view',i);
      }
      input[k]=scoped;
     }
    }catch(e){
     input[k]=[];mapped[k]=[];issues.push(title(s.source)+' · '+e.message);
    }
   }
   if(!ok())return;
   try{
    reconcile(p,mapped);
    S.validate(p,mapped);
   }catch(error){status.textContent='Comparison unavailable · other source counts shown below.';availableRows(p,input,mapped,error.message);return}
   await pause('Preparing study');
   const analysis=await S.analyze(input,p,pause);
   if(!ok())return;
   result=analysis;study=p;search='';limit=75;sort=0;dir=-1;
   notice=fmt(result.activity)+' activity records · '+fmt(result.outcome)+' result records · '+fmt(result.byGroup.length)+' groups';
   status.textContent=notice;
   draw();$('#sl-output').scrollIntoView({block:'start'});
  }catch(e){if(ok())status.textContent=e.message}
 }
 function modified(k,v){
  remember();
  if(k==='reuse'){
   if(v==='')return;
   const saved=library()[+v];if(!saved)return;
   restore(saved);render();return;
  }
  const [branch,key]=k.split('.');
  if(branch==='header'){
   const source=q[key].source;q.sheetRows[source]=Math.max(1,Math.floor(+v||1));
   if(key!=='lookup')q[key]=defaultSide(source,key);
  }else if(key==='source'&&branch!=='lookup'){
   q[branch]=defaultSide(v,branch);
   if(branch==='b'){
    q.weekly=/weekly/i.test(v);
    if(q.weekly&&q.unit==='days'){q.before=q.after=3;q.unit='weeks'}
    if(q.mode==='prior'&&!['event','warning'].includes(q.b.kind))q.b.kind='event';
   }
   if(!q.a.date||!q.b.date)q.mode='profile';
   if(q.match==='both'&&(!q.a.coach||!q.b.coach))q.match='person';
   if(q.mode==='profile'&&q.match==='calendar')q.match='person';
  }else{
   if(['before','after','lookback'].includes(k))v=Math.max(1,Math.floor(+v||1));
   if(k==='exact')v=!!+v;
   put(k,v);
   if(k==='lookup.enabled'){q.group=v?'lookup':q.a.coach?'coach':'person'}
   if(k==='lookup.source'){
    const s=defaultSide(v,'lookup');q.lookup.rep=s.rep;q.lookup.value=s.coach;q.lookup.filters=[];
    q.lookup.key=q[q.mode==='prior'?'b':'a'].rep;
   }
   if(key==='date'&&!v&&q.mode!=='profile'){q.mode='profile';if(q.match==='calendar')q.match='person'}
  }
  clearResults();if(k!=='confirm')q.confirm=false;notice='';
  render();
 }

 node.oninput=e=>{
  const el=e.target;
  if(el.id==='sl-query'){search=el.value;limit=75;drawRows();return}
  if(!el.matches('input[data-sl-key]:not([type=checkbox])')||el.dataset.slKey.startsWith('header.'))return;
  const k=el.dataset.slKey;
  put(k,el.type==='number'?Number(el.value):el.value);
  clearResults();q.confirm=false;
  const confirm=$('[data-sl-key=confirm]');if(confirm)confirm.checked=false;
  $('#sl-output').replaceChildren();$('.sl-status').textContent='';
  $('.sl-run p').textContent=explain(q);
  if(k==='counts')for(const b of node.querySelectorAll('[data-sl=toggle]'))b.classList.toggle('on',q.counts.split(/[ ,;|]+/).includes(b.dataset.v));
 };
 node.onchange=async e=>{
  const el=e.target,k=el.dataset.slKey;
  if(el.hasAttribute('data-sl-files')){
   let count=0,errors=[];
   for(const file of el.files){
    try{
     const ids=await I.attach(file);count+=ids.length;
    }catch(error){errors.push(file.name+' · '+error.message)}
   }
   if(!live())return;
   notice=fmt(count)+' worksheets added. Choose a sheet in either source or the roster.'+(errors.length?' Skipped '+errors.join(' · '):'');
   clearResults();render();return;
  }
  if(!k||el.matches('input:not([type=checkbox])')&&!k.startsWith('header.'))return;
  modified(k,el.type==='checkbox'?el.checked:el.type==='number'?+el.value:el.value);
 };
 node.onclick=e=>{
  const b=e.target.closest('[data-sl]');if(!b)return;
  const {sl:k,v}=b.dataset;
  if(k==='run'||k==='runTop')return run();
  if(k==='sort'){dir=sort===+v?-dir:-1;sort=+v;drawRows();return}
  if(k==='more'){limit+=75;drawRows();return}
  if(k==='evidence')return evidence(v);
  if(k==='export')return exportResults();
  if(k==='save'){
   remember();
   api.save('builder',q,selected,titleText||modes.find(m=>m[0]===q.mode)[1],entry=>{
    selected=entry.id;titleText=entry.name;notice='Saved to Research Library.';render();if(result)draw();
   });return;
  }
  if(k==='forget'){
   if(!selected||!root.AllStarCoachingStudies.edit(selected,'remove'))return;
   selected='';titleText='';notice='Removed from Research Library.';api.refresh();remember();render();if(result)draw();return;
  }
  remember();clearResults();q.confirm=false;notice='';
  if(k==='mode'){
   q.mode=v;
   if(q.match==='calendar'&&v!=='same')q.match='person';
   if(v==='prior'&&!['warning','event'].includes(q.b.kind))q.b.kind='event';
   if(v==='same')q.period='week';
  }
  if(k==='reset'){selected='';titleText='';init(q.mode)}
  if(k==='toggle'){
   const nums=new Set(String(q.counts).split(/[,;|\s]+/).filter(Boolean).map(Number).filter(Number.isSafeInteger));
   if(nums.has(+v))nums.delete(+v);else nums.add(+v);
   q.counts=[...nums].sort((a,b)=>a-b).join(', ');
  }
  if(k==='demoCounts')q.counts='3, 4, 5';
  if(k==='rule')q[v].filters.push({field:q[v].text||headers(q[v].source)[0]||'',op:'any',value:''});
  if(k==='removeRule'){const [id,i]=v.split(':');q[id].filters.splice(+i,1)}
  render();
 };
 if(seed.entry)restore(seed.entry,seed.copy);else init(seed.mode||'nth');
 render();if(seed.run)run();
}
root.AllStarStudyView={mount};
})(window);
