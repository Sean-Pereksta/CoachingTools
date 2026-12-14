/* Guided Research shares source mappings, scope, identities and period math with All-Star. */
(function(){
'use strict';
if(typeof window==='undefined'||!window.MutationObserver)return;
const E=window.ResearchImpact,D=window.AllStarDatedStats,html=esc,finite=Number.isFinite;
const $=s=>document.querySelector(s),modal=$('#researchModal'),host=document.createElement('section');
host.id='ri';host.hidden=true;modal.querySelector('.modal').append(host);
const pref='allStar.studies.v1.',read=k=>JSON.parse(localStorage.getItem(pref+k)||'[]'),write=(k,x)=>localStorage.setItem(pref+k,JSON.stringify(x));
let q,result,version=0,rows=[],filtered=[],page=0,sortBy=-1,ascending=false,search='',snapshot=false,selected=new Set(),collapsed=new Set(),lastKey='',cache=new Map();
const clone=x=>JSON.parse(JSON.stringify(x)),scope=()=>typeof allStarGlobalScopeKey==='function'?allStarGlobalScopeKey():'all';
const heads=s=>(getHeaders(s)||[]).filter(h=>h&&!h.startsWith('_'));
const sources=()=>concreteResearchSources().filter(s=>heads(s.value).length);
const options=(a,v)=>a.map(pair=>{
  const [k,l]=Array.isArray(pair)?pair:[pair,pair];
  return '<option value="'+html(k)+'" '+((Array.isArray(v)?v.includes(k):String(v)===String(k))?'selected':'')+'>'+html(l)+'</option>';
}).join('');
const button=(a,l,c='',i='')=>'<button type="button" class="'+c+'" data-act="'+a+'" data-i="'+html(i)+'">'+html(l)+'</button>';
const select=(l,k,a,v,m=false)=>'<label>'+html(l)+'<select data-k="'+k+'" '+(m?'multiple':'')+'>'+options(a,v)+'</select></label>';
const input=(l,k,v,t='text',attr='')=>'<label>'+html(l)+'<input data-k="'+k+'" type="'+t+'" value="'+html(v)+'" '+attr+'></label>';
const check=(l,k,v)=>'<label class="tick"><input data-k="'+k+'" type="checkbox" '+(v?'checked':'')+'>'+html(l)+'</label>';
const area=(l,k,v)=>'<label>'+l+'<textarea data-k="'+k+'" rows="3">'+html(v)+'</textarea></label>';
const section=(n,title,body)=>'<section class="ri-step"><h3><b>'+n+'</b>'+title+'</h3>'+body+'</section>';
const grid=(...body)=>'<div class="ri-grid">'+body.join('')+'</div>';
const counts=[['records','Matching rows'],['sessions','Distinct sessions'],['people','Unique representatives'],['coaches','Unique coaches'],['distinct','Unique column values'],['hits','Phrase occurrences'],['days','Distinct days'],['weeks','Distinct weeks'],['last','Days since latest'],['percent','% of rows matching'],['average','Average value'],['sum','Sum'],['ratio','Rate from totals'],['formula','Calculate two values']];
const modes=[['count','Count something','Count rows, people, sessions or words.'],['coach','Track coaching','See who was coached and how often.'],['impact','Coaching effectiveness','Track coaching and add a performance statistic.'],['trend','Track a statistic','Follow one measure across dates or teams.'],['compare','Compare activity','Match dated records with other measures.'],['advanced','Advanced research','Models, distributions, formulas and saved reports.']];
const scopeName=()=>window.CoachToolsStorage?.getScope?.()?.label||'Current data view';
function mapping(s){
  if(isDatedStatsSource(s)){const c=datedStatsConfig(s);return {date:c.dateField,rep:c.repField,coach:c.coachField}}
  return researchMappedSourceFields(s);
}
function textFields(s){return [...new Set([mapping(s).text,...heads(s).filter(h=>/desc|comment|note|coaching type|behavior|action plan|topic/i.test(h))].filter(Boolean))]}
function rule(s){return {id:id(),source:s,name:'',terms:'',op:'any',join:'and',fields:textFields(s)}}
function start(mode){
  if(mode==='advanced')return classic();
  const coaching=['coach','impact'].includes(mode),s=coaching?'documented_coaching':sources()[0]?.value||'documented_coaching';
  const trend=mode==='trend';
  q={id:id(),title:'',folder:'',source:s,mode,count:coaching?'sessions':trend?'average':'records',field:'',den:'',op:'+',filters:[],types:[],start:'',end:'',stats:[],
    keys:[trend?'date':'rep'],weight:'rep',within:'equal',anchor:'first',timing:'around',before:3,after:3,min:1,offset:0,
    display:'both',chart:trend?'line':'bar',complete:false,controls:false,include:false,extras:[],columns:[]};
  if(['compare','impact'].includes(mode))addStat();
  snapshot=false;result=null;edit();
}
function addStat(){
  const src=['weeklyRetail','weeklyReferral'].find(s=>heads(s).length)||'weeklyRetail';
  q.stats.push({source:src,name:'',field:'',kind:'number'});
  q.chart='timeline';
}
function notice(s){const n=host.querySelector('[role=status]');if(n)n.textContent=s}
function guard(fn){return async e=>{try{await fn(e)}catch(error){if(error.name!=='AbortError'){notice(error.message);if(!host.querySelector('[role=status]'))alert(error.message);console.error(error)}}}}
function show(){
  modal.classList.add('studio');host.hidden=false;
  if(!modal.classList.contains('open')){openModal('researchModal');maximize(modal)}
}
function maximize(m){if(!m.classList.contains('rwWorkspaceFullscreen'))m.querySelector('[data-rw-fullscreen]')?.click()}
// Keep the navigation mounted. Only the work area changes when switching tools.
const paths={
  home:'M12 5v14 M5 12h14',
  saved:'M4 5h4v15H4z M10 5h4v15h-4z M16 6l3-1 3 14-3 1z',
  types:'M3 4h9l9 9-8 8-10-10z M8 8h.1',
  classic:'M3 7h5m4 0h9M3 17h10m4 0h4 M8 5h4v4H8z M13 15h4v4h-4z',
  back:'M20 12H4m7-7-7 7 7 7',
  chart:'M4 20V4M4 20h17M8 16v-4m5 4V6m5 10V9',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l4 2',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  star:'M12 3l3 6 7 1-5 5 1 6-6-3-6 3 1-6-5-5 7-1z'
};
const icon=k=>'<svg class="ri-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
const navigation=[['home','New research'],['saved','Library'],['types','Coaching types'],['classic','Advanced tools']];
const history=[],advancedSelection=new Set();
let libraryFilter='all',libraryQuery='',libraryLimit=24,libraryRevision=0;
const api=()=>window.AllStarResearchLibrary;
const pageName=()=>host.dataset.page;
const scroller=()=>host.querySelector('.ri-content');
function resetNavigation(){
  history.length=0;advancedSelection.clear();selected.clear();
  libraryQuery='';libraryFilter='all';libraryLimit=24;libraryRevision++;
  delete modal.dataset.riPanel;
  api()?.embed?.(null);
}
function remember(){
  const view=pageName();
  if(!['new','results','saved','types'].includes(view))return;
  const record={view,top:scroller()?.scrollTop||0,scope:scope(),libraryQuery,libraryFilter,libraryLimit};
  if(view==='results'||view==='new')Object.assign(record,{q:clone(q),result,lastKey,snapshot,page,sortBy,ascending,search,collapsed:new Set(collapsed)});
  if(view==='types')Object.assign(record,{draft:clone(draft),returnToEditor});
  history.push(record);
  if(history.length>6)history.shift();
}
function back(){
  version++;
  const prior=history.pop();
  if(!prior||prior.scope!==scope())return home();
  if(prior.view==='saved'){
    ({libraryFilter,libraryQuery,libraryLimit}=prior);library();
  }else if(prior.view==='types'){
    typeScreen(prior.draft.id,prior.returnToEditor,prior.draft);
  }else{
    ({q,result,lastKey,snapshot,page,sortBy,ascending,search,collapsed}=prior);
    if(prior.view==='results')present();else edit();
  }
  if(scroller())scroller().scrollTop=prior.top;
}
function frame(body,action='',tab='new'){
  disposeStudyView();
  show();delete modal.dataset.riPanel;host.dataset.page=tab;
  if(!host.querySelector('main')){
    host.innerHTML='<aside aria-label="Research navigation">'+navigation.map(([a,l])=>'<button type="button" data-act="'+a+'">'+icon(a)+l+'</button>').join('')+'<hr><small>DATA VIEW</small><strong data-current-scope></strong><p>Results follow your MyOne selection.</p></aside><main></main>';
  }
  host.querySelector('[data-current-scope]').textContent=scopeName();
  updateNav(tab);
  const prev=history.at(-1)?.view;
  const target=({new:'question',results:'results',saved:'library',types:'coaching types'})[prev]||'Research';
  const backLink=tab==='home'?'':'<button class="ri-back" data-act="back">'+icon('back')+'Back to '+target+'</button>';
  host.querySelector('main').innerHTML='<header>'+backLink+'<div role="status" aria-live="polite"></div>'+action+'</header><div class="ri-content">'+body+'</div>';
}
function updateNav(tab){
  const key=tab==='new'?'home':tab==='saved'&&libraryFilter==='advanced'?'classic':tab;
  for(const b of host.querySelectorAll(':scope > aside > button')){
    b.classList.toggle('current',b.dataset.act===key);
    if(b.dataset.act===key)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  }
}
function enterLibrary(filter='all'){
  if(pageName()!=='saved')remember();
  libraryFilter=filter;libraryQuery='';libraryLimit=24;library();
}
function classic(){enterLibrary('advanced')}
function home(){
  version++;resetNavigation();frame('<div class="ri-hero"><small>ALL-STAR &nbsp; / &nbsp; RESEARCH</small><h1>Start with a question</h1><p>Start with a count. Add a statistic whenever you want to see what changed.</p></div><div class="ri-cards">'+modes.map(([k,t,d],i)=>'<button data-act="start" data-i="'+k+'"><b>'+['#','◎','↗','∿','⇄','⋯'][i]+'</b><strong>'+t+'</strong><span>'+d+'</span></button>').join('')+'</div><h2>Recent studies</h2>'+recent(),(sessionStorage.getItem(pref+'draft')?button('resume','Resume draft'):'')+button('types','Manage coaching types'),'home');
}
function dimensions(){
  return [['overall','All people'],['rep','Representative'],['coach','Coach on activity'],['manager','Manager'],['org','Organization'],['group','Research group'],['type','Matched coaching type'],['date','Date'],['week','Reporting week'],['month','Month'],
    ...heads(q.source).map(h=>['f:'+h,h+' · activity']),...(q.stats.length?[['assigned','Coach in performance week'],['frequency','Session frequency'],...heads(q.stats[0].source).map(h=>['s:'+h,h+' · statistic'])]:[])];
}
function breakdown(){
  return '<div class="ri-row">'+q.keys.map((x,i)=>select(i?'Then by':'Show results by','keys.'+i,dimensions(),x)+(i?button('removeKey','×','',i):'')).join('')+button('key','+ Breakdown')+'</div>';
}
function description(){
  const names=Object.fromEntries(dimensions());
  return (Object.fromEntries(counts)[q.count]||'Count')+' in '+labelSource(q.source)+(q.field?' · '+q.field:'')+
    (q.types.length?' matching '+q.types.map(t=>t.name).join(' or '):'')+
    q.filters.map((f,i)=>' '+(i?f.join:'where')+' '+f.fields.join(' / ')+' '+f.op+' '+E.list(f.terms).join(', ')).join('')+
    ' ('+(q.start||'earliest')+' to '+(q.end||'latest')+'). '+(q.stats.length?
    'Match each representative’s '+(q.activityDate||'activity date')+' to '+q.stats.map(s=>(s.name||'a statistic')+' in '+labelSource(s.source)+' ('+(s.dateColumn||'statistic date')+')').join(' and ')+'. '+
    (q.timing==='around'?'Use up to '+q.before+' valid periods before and '+q.after+' after. '+(q.include?'Include the event period after. ':'Skip the event period. '):
    'Match '+(q.timing==='day'?'source date':'reporting week')+' with offset '+q.offset+'. '):'')+(q.stats.length?'Average by '+Object.fromEntries(weights)[q.weight].toLowerCase()+'. ':'')+'Group by '+q.keys.map(k=>names[k]).join(' → ')+'.';
}
function ruleForm(r,p,type=false){
  return (type?input('Coaching type name',p+'name',r.name):'')+
    grid(select('Search these fields',p+'fields',heads(r.source),r.fields,true),
    select('Match',p+'op',[['any','Contains any phrase'],['all','Contains all phrases'],...(!type?[['none','Contains none'],['equal','Exactly matches'],['starts','Starts with'],['ends','Ends with'],['filled','Contains anything'],['blank','Is blank'],['gt','Greater than'],['lt','Less than'],['between','Between']]:[])],r.op))+
    '<small>Use Ctrl or Shift to select several columns. Enter one phrase or number per line.</small>'+
    (['blank','filled'].includes(r.op)?'':grid(area('Words, phrases or values',p+'terms',r.terms),area('Exclude any of these phrases',p+'exclude',r.exclude)))+
    '<div class="ri-row">'+check('Whole words',p+'whole',r.whole)+check('Case sensitive',p+'sensitive',r.sensitive)+'</div>';
}
let draft,returnToEditor;
function typeScreen(key='',inside=false,priorDraft=null){
  version++;
  returnToEditor=inside;
  const types=read('types');
  draft=priorDraft||clone(types.find(t=>t.id===key)||rule(inside?q.source:'documented_coaching'));
  frame('<h1>Coaching types</h1><p>Turn the phrases you coach on into a reusable category. One session can match multiple types and still counts once overall.</p><div class="ri-layout"><div class="ri-step">'+
    select('Activity source','draft.source',sourceChoices(draft.source),draft.source)+ruleForm(draft,'draft.',true)+button('saveType',inside?'Save & use':'Save type','primary')+
    (key?button('deleteType','Delete type'):'')+'</div><section><h3>Saved types</h3>'+types.map(t=>'<p>'+button('editType',t.name,'',t.id)+' '+html(labelSource(t.source))+' · '+html(E.list(t.terms).join(', '))+'</p>').join('')+button('editType','+ New type')+'</section></div>','','types');
}
function sourceChoices(s){const a=sources().map(v=>[v.value,v.label]);if(s&&!a.some(p=>p[0]===s))a.unshift([s,labelSource(s)+' · upload needed']);return a}
function catalog(){
  const a=[],add=(cat,m,hint='')=>a.push({cat,m,hint});
  for(const source of new Set([q.source,...q.extras,...q.stats.map(s=>s.source)])){
    const config=isDatedStatsSource(source)?datedStatsConfig(source):{};
    for(const field of heads(source))add('Columns',{field,name:field,source,kind:config.fields?.[field]?.kind||'number'},/consumer|cash/i.test(field)?'cash ar':'');
  }
  for(const s of ['weeklyRetail','weeklyReferral']){
    const h=heads(s);
    for(const m of D.standardMetrics(s)){
      let denominator=m.denominator,numerator=m.numerator;
      if(numerator==='Wipers Accept'&&h.includes('Wipers Accepted'))numerator='Wipers Accepted';
      if(![numerator,denominator].flat().every(f=>h.includes(f)))continue;
      add('Rates',{name:m.name,kind:'percentage',source:s,numerator,denominator},'AR '+numerator);
    }
    for(const k of ['Commercial','Referral'])if(h.includes(k+' Appointments')&&h.includes(k+' Opportunities'))add('Rates',{name:k+' Appointment Rate',kind:'percentage',source:s,numerator:k+' Appointments',denominator:k+' Opportunities'},'AR');
  }
  for(const m of state.metrics||[])add('Global metrics',{source:m.source,field:m.field,metricId:m.id,name:m.name,kind:m.kind,denominator:m.denominator,numerator:m.numerator},m.formulaLabel||'');
  for(const m of state.models||[])for(const c of m.criteria||[])add('Models',{name:m.name+' / '+c.name,model:m.id,criterion:c.id,source:c.source},c.field||'');
  return a;
}
let choices=[];
function picker(i){
  return '<div class="ri-find"><label>Find a measure<input autocomplete="off" data-find="'+i+'" placeholder="Search columns, rates, metrics and models"></label><div class="ri-options" hidden></div></div>';
}
function suggest(el){
  const box=el.parentNode.nextElementSibling;
  if(!choices.length)choices=catalog();
  const query=E.fold(el.value).split(' ');
  const source=Number(el.dataset.find)<0?q.source:q.stats[Number(el.dataset.find)].source;
  const groups=new Map();
  choices.forEach(({m,hint,cat},i)=>{
    if(cat==='Columns'&&m.source!==source&&!q.extras.includes(m.source))return;
    const name=E.fold([m.name,hint,labelSource(m.source),String(m.name).replace(/appointment rate/i,'AR')].join(' '));
    if(!query.every(x=>name.includes(x)))return;
    if(!groups.has(cat))groups.set(cat,[]);
    const g=groups.get(cat);
    if(g.length<60)g.push('<button data-act="choose" data-i="'+el.dataset.find+':'+i+'">'+html(m.name)+'<small>'+html(labelSource(m.source))+' · '+html(m.numerator?m.numerator+' ÷ '+m.denominator:m.kind||cat)+'</small></button>');
  });
  box.innerHTML=[...groups].map(([k,g])=>'<strong>'+k+'</strong>'+g.join('')).join('')||'<p>No match. Add a source or build a rate.</p>';
  box.hidden=false;
}
// Date mappings belong to this question. Never modify a shared source here.
function dateColumn(src){
  const names=heads(src),mapped=mapping(src).date;
  return names.includes(mapped)?mapped:names.find(h=>/date|week (?:end|start|begin)/i.test(h))||'';
}
function datePicker(title,key,src,value){
  const names=heads(src).sort((a,b)=>Number(/date|week|day/i.test(b))-Number(/date|week|day/i.test(a)));
  return select(title,key,[['','Choose a date column'],...(value&&!names.includes(value)?[[value,value+' · missing']]:[]),...names],value);
}
function weekLabel(s,c){
  if(s.dateColumn===c.dateField&&c.calendar.reviewed&&c.calendar.frequency==='week')return c.calendar.label;
  return /end|through/i.test(s.dateColumn)?'ending':/begin|start/i.test(s.dateColumn)?'beginning':'contains';
}
function setupDates(){
  q.activityDate??=dateColumn(q.source);
  for(const s of q.stats){
    s.dateColumn??=dateColumn(s.source);
    if(!isDatedStatsSource(s.source))continue;
    const c=datedStatsConfig(s.source);
    s.weekLabel??=weekLabel(s,c);
    s.offsetDays??=c.calendar.offsetDays||0;
  }
}
function statDates(s,k,c){
  const weekly=c&&q.timing!=='day';
  const labels=[['contains','Within the reporting week'],['beginning','First day of the week'],['ending','Last day of the week'],['publication','Publication date']];
  return '<div class="ri-dates">'+grid(datePicker('Statistic date column',k+'dateColumn',s.source,s.dateColumn),
    weekly?select('Each date represents',k+'weekLabel',labels,s.weekLabel):'',
    weekly&&s.weekLabel==='publication'?input('Days from publication to week start',k+'offsetDays',s.offsetDays,'number','min="-365" max="365"'):'')+
    '<small>'+html(q.timing==='day'?'Use the date in this column exactly, even for weekly uploads.':
      weekly&&s.weekLabel==='ending'?'The statistic covers this date and the six days before it.':
      weekly&&s.weekLabel==='beginning'?'The statistic covers this date and the six days after it.':
      weekly&&s.weekLabel==='publication'?'Use a negative number when the reporting week starts before publication.':
      'Group dates into the same reporting week as the activity.')+'</small></div>';
}
function dateMatch(){
  return '<div class="ri-dates">'+grid(
    datePicker(q.source==='documented_coaching'?'Coaching date column':'Activity date column','activityDate',q.source,q.activityDate),
    select('Match this activity to','timing',[['week','Same reporting week'],['day','Exact date'],['around','Weeks before and after']],q.timing))+
    '<small>'+html(q.timing==='around'?'For each person, skip missing weeks and compare the nearest weeks with data on each side.':
      q.timing==='week'?'A Wednesday coaching matches the statistic for the week containing that Wednesday.':
      'Match the activity and the statistic on the same calendar day.')+'</small></div>';
}
function statForm(s,i){
  const k='stats.'+i+'.',a=heads(s.source),c=isDatedStatsSource(s.source)?datedStatsConfig(s.source):null;
  return '<article><div class="ri-row"><strong>'+html(s.name||'Choose a statistic')+'</strong>'+button('removeStat','Remove','',i)+'</div>'+
    grid(select('Performance source',k+'source',sourceChoices(s.source),s.source),picker(i))+
    (s.numerator&&s.denominator?'<p>'+html(s.numerator)+' ÷ '+html([s.denominator].flat().join(' + '))+' × 100</p>':'')+
    '<details '+(s.custom?'open':'')+'><summary>Divide two columns to get a rate</summary>'+grid(select('Number to divide · achieved',k+'numerator',[['','Choose a column'],...a],s.numerator),select('Divide by · opportunities',k+'denominator',[['','Choose a column'],...a],s.denominator))+
    input('Rate name',k+'name',s.name)+button('saveMetric','Save as global metric','',i)+'</details>'+
    statDates(s,k,c)+
    check('Lower values are better',k+'lower',s.lower)+'</article>';
}

const weights=[['rep','Each representative equally'],['event','Every event'],['coach','Each coach equally'],['median','Median representative change'],['volume','Weight by follow-up opportunities'],['combined','Combine opportunities on each side']];
function edit(){
  setupDates();choices=[];snapshot=false;
  const h=heads(q.source),fields=mapping(q.source),types=[...q.types,...read('types').filter(t=>t.source===q.source&&!q.types.some(v=>v.id===t.id))],has=q.stats.length,prior=host.querySelector('.ri-content')?.scrollTop||0;
  const filters=q.filters.map((r,i)=>'<article>'+(i?select('Combine with previous','filters.'+i+'.join',[['and','AND'],['or','OR']],r.join):'')+ruleForm(r,'filters.'+i+'.')+button('removeRule','Remove condition','',i)+'</article>').join('');
  const active=!!has&&q.timing==='around';
  frame('<div class="ri-layout"><div><h1>'+modes.find(a=>a[0]===q.mode)[1]+'</h1>'+
    section(1,'What are you tracking?',grid(select('Activity source','source',sourceChoices(q.source),q.source),select('Count or calculate','count',counts,q.count))+
      (['distinct','average','sum','ratio','formula'].includes(q.count)?grid(select('Column / numerator','field',['',...h],q.field),picker(-1))+
      (q.count==='formula'?select('Operation','op',['+','-','*','/','% change'],q.op):'')+(['ratio','formula'].includes(q.count)?select('Second column / denominator','den',['',...h],q.den):''):picker(-1))+
      (q.count==='sessions'?'<p>Use the session ID when available. Otherwise collapse exact copies only.</p>':'')+
      (q.count==='hits'?'<p>Each appearance counts. Add a phrase condition or type below.</p>':'')+
      '<details><summary>Source columns & additional sources</summary>'+
    (isDatedStatsSource(q.source)?'':grid(...['rep','coach','text'].map(k=>select(({rep:'Representative',coach:'Coach',text:'Coaching text'})[k],'map.'+k,['',...h],fields[k]))))+
      select('Also search columns in','extras',sourceChoices().filter(a=>a[0]!==q.source),q.extras,true)+'<small>Additional sources are available in search. Only selected measures are loaded.</small></details>')+
    section(2,'Who should we show?',breakdown()+
    (!has&&q.count==='sessions'?select('Include reps with no matching sessions','roster',[['','Activity source only'],...['weeklyRetail','weeklyReferral'].filter(s=>heads(s).length).map(s=>[s,'Use eligible reps in '+labelSource(s)])],q.roster||'')+
    (q.roster?check('All coaching records for these dates are available','complete',q.complete)+'<small>Eligibility requires a weekly observation overlapping the activity date range. The coverage summary counts each representative once.</small>':''):'')+'<p>'+(has?'Performance is calculated for each representative first. Add a breakdown to see individuals within a group.':'Each distinct value gets its own result. Weeks run Sunday through Saturday.')+'</p>')+
    section(3,'What qualifies?',(has?'':datePicker(q.source==='documented_coaching'?'Coaching date column':'Activity date column','activityDate',q.source,q.activityDate))+grid(input('Activities from','start',q.start,'date'),input('Through','end',q.end,'date'))+
    '<p>Blank dates include the entire activity history. Performance can extend beyond these dates.</p>'+
    (types.length?'<strong>Any selected coaching type</strong><div class="ri-row">'+types.map(t=>check(t.name,'type.'+t.id,q.types.some(r=>r.id===t.id))).join('')+'</div>':'')+
    button('newType','+ Coaching type')+filters+button('rule','+ Condition')+(!q.types.length&&!q.filters.length?'<p>Including all records.</p>':''))+
    section(4,'Compare with another statistic',(has?dateMatch():'')+q.stats.map(statForm).join('')+button('addStat',has?'+ Another statistic':'+ Add comparison')+
    (has?grid(
      select('Use','anchor',[['first','First match per rep'],['last','Most recent match'],['all','Every matching session'],['weekly','One per period · frequency'],['byType','First per matched coaching type']],q.anchor))+
      (active?grid(...['before','after','min'].map((k,i)=>input(['Valid weeks before','Valid weeks after','Minimum per side'][i],k,q[k],'number','min="1" max="104"')))+check('Include the event week in follow-up', 'include',q.include):
      input('Period offset · −1 previous, 0 same, 1 following','offset',q.offset,'number','min="-104" max="104"'))+
      (q.stats.some(s=>!isDatedStatsSource(s.source)||s.weekLabel==='contains')&&q.timing!=='day'?select('Reporting week starts on','weekday',[[0,'Sunday'],[1,'Monday']],q.weekday||0):'')+
      grid(select('Across people','weight',weights,q.weight),select('Across weeks','within',[['equal','Average valid weeks'],['combined','Combine rate components']],q.within))+
      check('Compare with people without a match','controls',q.controls)+(q.controls?check('I have complete activity records for this population and date range','complete',q.complete)+'<p>Each person without a match gets one reference date drawn in rotation from eligible matches. Requires a performance observation that period.</p>':''):'<p>Optional. Compare an activity with a measure on the same date, in the same week or before and after.</p>'))+
    '</div><section class="ri-side ri-step"><small>YOUR QUESTION</small>'+input('Research title','title',q.title)+input('Folder','folder',q.folder)+'<p id="ri-summary">'+html(description())+'</p>'+select('Display','display',displayModes,q.display)+(hasPlot()?select('Chart','chart',allowedCharts(),q.chart):'')+button('run','Run research','primary')+button('save','Save question')+
    (!h.length?'<p>Upload '+html(labelSource(q.source))+' in Update Data.</p>'+button('upload','Open Update Data'):'')+'</section></div>',button('save','Save')+button('run','Run research','primary'));
  host.querySelector('.ri-content').scrollTop=prior;
}
function signature(x){
  const deps=[...new Set([x.source,...x.stats.map(s=>s.source),x.roster].filter(Boolean))];
  return researchHashText(JSON.stringify([scope(),state.versions?.data,state.versions?.aliases,state.versions?.teams,
    deps.map(s=>[s,state.sourceMeta[s]?.sourceVersion,heads(s),mapping(s),isDatedStatsSource(s)?datedStatsConfig(s):null]),
    state.orgs?.map(o=>[o.name,o.coachNames]),state.researchGroups?.map(g=>[g.name,g.repNames]),
    x.stats.map(m=>state.metrics.find(v=>v.id===m.metricId)),window.CoachToolsStatsDirectory?.snapshot().revision]));
}
const viewKeys=['keys','display','chart','focus','weight','columns','chartAxis','chartSeries','chartViews','design','recordFields','compact','precision','totals','wrap','hidePct'];
function keyOf(x){
  const {title,folder,id,extras,...rest}=x;
  for(const key of viewKeys)delete rest[key];
  return JSON.stringify(rest)+signature(x);
}
const day=v=>{const t=D.day(v);return finite(t)?t:v?D.day(parseDateOnly(v)):NaN};
function number(v){return D.cell(v,{kind:'number',nonnegative:false}).value}
function numeric(r,cfg){
  const n=cfg?.fields[q.field]?D.cell(r[q.field],cfg.fields[q.field]).value:number(r[q.field]),d=number(r[q.den]);
  if(q.count!=='formula')return n;
  if(!finite(n)||!finite(d))return null;
  return q.op==='+'?n+d:q.op==='-'?n-d:q.op==='*'?n*d:q.op==='/'?(d?n/d:null):d?(n-d)/d*100:null;
}
function identityResolver(s,dateField){
  const resolve=datedStatsIdentityResolver(s==='weeklyReferral'?s:q.stats[0]?.source||s),fields=mapping(s);
  return r=>{
    const name=r[fields.rep]||r._rep||researchRowRepName(r,s);
    const entry=resolve(name);
    return {id:entry.id,rep:entry.name||name,reason:entry.reason,coach:r[fields.coach]||r._team||'',manager:r.Manager||r['Manager Name']||'',t:day(dateField?r[dateField]:r[fields.date]??r._date)};
  };
}
function reportingWeek(t){return t-((new Date(t).getUTCDay()-Number(q.weekday||0)+7)%7)*E.DAY}
async function performanceIndex(s,pause,stop){
  const src=s.source,weekly=isDatedStatsSource(src),field=s.field;
  const global=s.metricId?state.metrics.find(m=>m.id===s.metricId):null;
  if(s.metricId&&!global)throw Error('This metric is no longer available. Select another.');
  const m=global||s;
  if(!heads(src).length)throw Error('Upload '+labelSource(src)+' in Update Data.');
  if(s.custom&&(!s.numerator||!s.denominator))throw Error('Choose both columns to calculate the rate.');
  if(!s.name||(!field&&!s.numerator&&!global))throw Error('Choose a statistic or finish your custom rate.');
  const points=[];
  if(weekly){
    const original=datedStatsConfig(src),direct=q.timing==='day'||s.weekLabel==='contains';
    const calendar=direct?{reviewed:false,frequency:'observation'}:{reviewed:true,frequency:'week',label:s.weekLabel,offsetDays:Number(s.offsetDays)};
    const sameCalendar=direct||original.calendar.reviewed&&original.calendar.frequency==='week'&&original.calendar.label===s.weekLabel&&
      (s.weekLabel!=='publication'||Number(original.calendar.offsetDays)===calendar.offsetDays);
    const progress=()=>notice('Preparing '+labelSource(src)+'…');
    let pack;
    if(original.dateField===s.dateColumn&&sameCalendar){
      pack=await datedStatsResearchCategory(src,direct,stop,progress);
    }else{
      // Use the same deduplication, unit handling and identities on scoped rows.
      const coaches=new Map();
      pack=await D.categorizeAsync(getRowsRaw(src),{...original,dateField:s.dateColumn,calendar},{
        headers:heads(src),fileName:state.data[src].fileName,resolveIdentity:datedStatsIdentityResolver(src),
        resolveCoach:raw=>{if(!coaches.has(raw))coaches.set(raw,datedStatsResolveCoach(raw));return coaches.get(raw)},
        yield:yieldToBrowser,cancelled:stop,progress
      });
    }
    const metric=D.normalizeMetric(m),extras=heads(src).filter(h=>!pack.config.fields[h]);
    const labels=new Map(),cfg=pack.config;
    const resolve=datedStatsIdentityResolver(src);
    if(extras.length){
      let i=0;
      for(const r of getRowsRaw(src)){
        const rep=resolve(r[cfg.repField]),period=D.period(r[cfg.dateField],cfg.calendar);
        if(rep.id&&period)labels.set(rep.id+'|'+period.key,Object.fromEntries(extras.map(k=>[k,r[k]])));
        if(++i%3000===0)await pause();
      }
    }
    for(const o of pack.observations){
      const v=D.measure(o,metric);
      if(m.startDate&&o.period.start<m.startDate||m.endDate&&o.period.end>m.endDate)continue;
      points.push({id:o.repId,rep:o.rep,t:direct&&q.timing!=='day'?reportingWeek(o.period.startMs):o.period.startMs,coach:o.coach,manager:o.manager,value:v.value,n:v.numerator,d:v.denominator,reason:v.reason,
        raw:{...labels.get(o.repId+'|'+o.period.key),...Object.fromEntries(Object.entries(o.values).map(([k,c])=>[k,c.value]))}});
      if(points.length%1500===0)await pause();
    }
  }else{
    const identity=identityResolver(src,s.dateColumn),parts=new Map();
    let n=0;for(const r of getRowsRaw(src)){
      if(++n%1500===0)await pause();
      const e=identity(r);if(!e.id||!finite(e.t))continue;
      if(q.timing!=='day')e.t=reportingWeek(e.t);
      const key=e.id+'|'+e.t;
      if(!parts.has(key))parts.set(key,{...e,raw:r,records:[]});parts.get(key).records.push(r);
    }
    for(const p of parts.values()){
      const records=p.records;delete p.records;
      if(global){
        const v=evaluateMetric(global,records,src,[]);p.value=finite(v)?v:null;
      }else if(m.numerator&&m.denominator){
        const a=records.map(r=>({n:number(r[m.numerator]),d:number(r[m.denominator])})).filter(x=>finite(x.n)&&x.d>0);
        p.n=a.reduce((v,r)=>v+r.n,0);p.d=a.reduce((v,r)=>v+r.d,0);p.value=E.rate(a);
      }else p.value=E.mean(records.map(r=>number(r[field])).filter(finite));
      points.push(p);if(points.length%1000===0)await pause();
    }
  }
  if(!points.some(p=>finite(p.value)))throw Error('No valid numerical values for '+s.name+'. Check the fields, dates and units.');
  return E.index(points,q.timing==='day'?E.DAY:E.WEEK);
}

async function run(){
  const ticket=++version,view=scope(),stop=()=>ticket!==version||view!==scope()||!modal.classList.contains('open');
  const pause=async()=>{await yieldToBrowser();if(stop())throw new DOMException('Cancelled','AbortError')};
  setupDates();const token=keyOf(q);
  if(result&&!snapshot&&lastKey===token)return present();
  frame('<h1>Calculating your research…</h1><progress></progress>',button('cancel','Cancel'));
  try{
    await pause();
    const h=heads(q.source),comp=q.stats.length>0;
    if(comp&&q.anchor==='byType'&&!q.types.length)throw Error('Choose at least one coaching type.');
    if(q.keys.some(k=>!dimensions().some(a=>a[0]===k)))throw Error('A breakdown column is missing. Choose another grouping.');
    if(!h.length)throw Error('Upload '+labelSource(q.source)+' in Update Data.');
    if(q.start&&q.end&&q.end<q.start)throw Error('End date must follow the start date.');
    if(q.before<1||q.after<1||q.min<1||q.min>Math.min(q.before,q.after)||[q.before,q.after,q.min,q.offset].some(n=>!Number.isInteger(n)||Math.abs(n)>104))throw Error('Choose whole periods up to 104. The minimum must fit both windows.');
    if(['distinct','average','sum','formula','ratio'].includes(q.count)&&(!h.includes(q.field)||['formula','ratio'].includes(q.count)&&!h.includes(q.den)))throw Error('Choose the columns required for this calculation.');
    if(q.count==='hits'&&![...q.filters,...q.types].some(f=>['any','all'].includes(f.op)))throw Error('Add a phrase condition or coaching type to count occurrences.');
    if(q.stats.length&&(q.within==='combined'||['combined','volume'].includes(q.weight))&&q.stats.some(s=>!s.denominator))throw Error('Opportunity weighting requires a rate with both components for every statistic.');
    for(const r of [...q.types,...q.filters])if(r.fields.some(f=>!h.includes(f)))throw Error('Review missing search columns for '+(r.name||'your condition'));
    if(q.types.some(t=>t.source!==q.source))throw Error('Please review the selected coaching types for this source.');
    const match=E.compile(q),events=[],exceptions=[],seen=new Set(),conflicts=new Set(),staff=new Map();
    const idField=researchExactHeader(q.source,['Coaching ID','Session ID','Evaluation ID','Event ID','Record ID','ID']);
    const staffField=researchExactHeader(q.source,['Employee ID','Associate ID','Representative ID','Agent ID','Rep ID']);
    const config=isDatedStatsSource(q.source)?datedStatsConfig(q.source):null;
    const identity=identityResolver(q.source,q.activityDate),records=getRowsRaw(q.source),dateNeeded=!!(comp||q.start||q.end||['last','days','weeks'].includes(q.count));
    if((dateNeeded||q.activityDate)&&!h.includes(q.activityDate))throw Error('Choose the activity date column in '+labelSource(q.source)+'.');
    for(const s of q.stats)if(!heads(s.source).includes(s.dateColumn))throw Error('Choose the statistic date column in '+labelSource(s.source)+'.');
    if(!records.length)throw Error('No rows in the selected data view.');
    const orgs=new Map(),groups=new Map();
    for(const [a,map,field] of [[state.orgs,orgs,'coachNames'],[state.researchGroups,groups,'repNames']])for(const x of a||[])for(const n of x[field]||[]){
      const k=E.fold(n);if(!map.has(k))map.set(k,[]);map.get(k).push(x.name);
    }
    let i=0,unknown=0,duplicates=0;
    for(const r of records){
      if(++i%1500===0){notice('Checking activity '+i.toLocaleString()+' / '+records.length.toLocaleString());await pause()}
      const e=identity(r),d=E.date(e.t),staffId=staffField&&r[staffField];
      if(dateNeeded&&!d){exceptions.push([e.rep,'',labelSource(q.source),'Missing activity date']);unknown++;continue}
      if(q.start&&d<q.start||q.end&&d>q.end)continue;
      if((comp||q.roster)&&!e.id){exceptions.push([e.rep,d,labelSource(q.source),e.reason||'Missing identity']);unknown++;continue}
      if(staffId&&e.id){if(staff.has(e.id)&&staff.get(e.id)!==staffId)conflicts.add(e.id);staff.set(e.id,staffId)}
      if(q.count==='sessions'){
        const key=JSON.stringify([e.id,idField&&String(r[idField]??'').trim()||h.map(k=>r[k])]);
        if(seen.has(key)){duplicates++;continue}seen.add(key);
      }
      const matched=match(r);
      if(comp&&!matched)continue;
      events.push({...e,raw:r,match:matched,org:orgs.get(E.fold(e.coach)),groups:groups.get(E.fold(e.rep)),
        numeric:numeric(r,config),n:number(r[q.field]),d:number(r[q.den])});
    }
    if(conflicts.size&&comp)throw Error('Multiple staff IDs share a name. Review representative mappings before comparing.');
    if(q.controls&&comp&&unknown)throw Error('Some records lack dates or identities. Correct the mapping or turn off the no-match comparison.');
    if(!events.length&&exceptions.length)throw Error('No usable rows. Check representative and activity date mappings.');
    if(!comp&&q.count==='sessions'&&q.roster){
      if(!q.complete||unknown||conflicts.size||!q.start||!q.end)throw Error('Confirm complete activity, dates and unambiguous identities before reporting coverage.');
      const cal=datedStatsConfig(q.roster).calendar;
      if(!cal.reviewed||cal.frequency!=='week')throw Error('Review the reporting calendar of the roster source first.');
      const eligible=new Map(),pack=await datedStatsResearchCategory(q.roster,false,stop,()=>{});
      for(const o of pack.observations)if(!o.conflict&&o.period.end>=q.start&&o.period.start<=q.end){
        if(!eligible.has(o.repId)||eligible.get(o.repId).period.start<o.period.start)eligible.set(o.repId,o);
      }
      const seenReps=new Set();let end=0;
      for(const e of events)if(eligible.has(e.id)){seenReps.add(e.id);events[end++]=e}
      events.length=end;
      for(const [key,o] of eligible)if(!seenReps.has(key))events.push({id:key,rep:o.rep,coach:o.coach,manager:o.manager,match:null,raw:{},t:null});
    }
    const series=[];
    for(const s of q.stats){
      notice('Preparing '+s.name+'…');await pause();
      const key=JSON.stringify([s,signature(q),q.timing,q.weekday]);
      if(!cache.has(key)){
        const data=await performanceIndex(s,pause,stop);await pause();
        if(cache.size>=4)cache.delete(cache.keys().next().value);cache.set(key,data);
      }
      series.push(cache.get(key));
    }
    notice('Matching representatives and periods…');await pause();
    const out=await E.analyze(q,events,series,pause);
    if(stop()||token!==keyOf(q))throw Error('The selection or data changed. Run again.');
    out.excluded=exceptions.concat(out.excluded);
    result={...out,duplicates,scope:view,stamp:signature(q),at:new Date().toISOString()};
    snapshot=false;lastKey=token;search='';page=0;collapsed.clear();sortBy=-1;present();
  }catch(e){if(ticket===version){edit();notice(e.message)}}
}
const fmt=(v,u='',delta=false,precision=2)=>finite(v)?(delta&&v>0?'+':'')+v.toLocaleString(undefined,{maximumFractionDigits:precision})+u:'—';
const unit=(i,change=false)=>q.stats[i]?.kind==='percentage'?(change?' pp':'%'):'';
const around=()=>q.stats.length&&q.timing==='around';
function columns(){
  const head=['Group'];
  if(!q.stats.length)return [...head,Object.fromEntries(counts)[q.count],'Matches','Reps','Coaches','Per rep',...(q.roster&&q.count==='sessions'?['Eligible','Coverage %']:[]),...q.columns];
  head.push('Activity¹');
  q.stats.forEach(s=>{for(const title of (around()?['Before','After','Change','Valid reps','Improved %','Periods used']:['Value','Valid reps']))head.push(s.name+' · '+title)});
  return head;
}
function cells(r){
  const a=[r.path.join(' / ')];
  if(!q.stats.length)return [...a,r.value,r.counts.records,r.counts.n,r.counts.coaches,r.counts.per,...(q.roster&&q.count==='sessions'?[r.counts.eligible,r.counts.coverage]:[]),...q.columns.map(f=>[...new Set(r.part.filter(p=>p.match).map(p=>p.raw[f]))].join(', '))];
  a.push(r.part.reduce((v,e)=>v+(q.anchor==='first'||q.anchor==='byType'||q.anchor==='last'||q.anchor==='weekly'?e.frequency:1),0));
  r.stats.forEach((s,i)=>{
    if(around()){
      const w=r.part[0].w[i];a.push(s.b,s.y,s.value,s.n,s.n?s.improved/s.n*100:null,r.part.length===1?w.before.length+' / '+w.after.length:s.partial+' partial');
    }else a.push(s.y,s.n);
  });return a;
}
function renderCell(v,i){
  const stride=around()?6:2,j=Math.floor((i-2)/stride),k=(i-2)%stride;
  if(typeof v==='string')return html(v);
  const delta=around()&&i>=2&&k===2;
  const u=q.stats.length&&i>=2?(k===4?'%':k===0||around()&&k<=2?unit(j,delta):''):!q.stats.length&&i===1&&['percent','ratio'].includes(q.count)?'%':'';
  return '<span class="'+(delta&&v?((q.stats[j].lower?-1:1)*v>0?'positive':'negative'):'')+'">'+fmt(v,q.hidePct&&u==='%'?'':u,delta,Number(q.precision??2))+'</span>';
}
function coachMatrix(){
  const focus=+q.focus,stat=q.stats[focus];
  const types=E.table(result,q,['coach','type']).filter(a=>a.depth);
    for(const r of types)if(stat)r.value=r.stats[focus].value;
    const cols=[...new Set(types.map(a=>a.name))],coaches=[...new Set(types.map(a=>a.path[0]))];
    return '<table><thead><tr><th>Coach</th>'+cols.map(k=>'<th>'+html(k)+'</th>').join('')+'</tr></thead><tbody>'+coaches.map(n=>'<tr><th>'+html(n)+'</th>'+cols.map(k=>{const j=types.findIndex(a=>a.path[0]===n&&a.name===k),r=types[j];return '<td style="background:'+(r?.value>0?'#d8f5eb':r?.value<0?'#ffe3de':'#eff3fa')+'">'+(r?button('heat',fmt(r.value,unit(focus,around())),'',j):'—')+'</td>'}).join('')+'</tr>').join('')+'</tbody></table>';
  }
// Use the same series, chart designer and capture pipeline as Advanced.
// These projections operate on the calculated result only, never on source rows.
const chartOptions=[['bar','Bars'],['line','Line'],['multi-line','Multiple lines'],['area','Area'],['rank','Ranked bars'],['grouped-bar','Grouped bars'],['stacked-bar','Stacked bars'],['combo','Bars and lines'],['pie','Pie'],['heatmap','Heat map'],['histogram','Histogram'],['box','Box plot'],['bubble','Bubbles']];
const calendarAxis=k=>['date','week','month'].includes(k);
let studyView;
function disposeStudyView(){
  if(!studyView)return;
  const {session}=studyView;
  studyView.dispose?.();session.views.delete(studyView);delete session.onPreferences;studyView=null;
}
function chartConfig(){
  const names=Object.fromEntries(dimensions()),stat=q.stats[q.focus],timeline=q.chart==='timeline';
  const correlation=!!stat&&['scatter','bubble'].includes(q.chart);
  const trend=['line','multi-line','area','combo'].includes(q.chart);
  const defaultAxis=trend&&q.activityDate?q.keys.find(calendarAxis)||'week':q.keys[0];
  const axis=timeline?'relative':correlation?'frequency':Object.hasOwn(names,q.chartAxis)?q.chartAxis:defaultAxis;
  const fallback=timeline||correlation?'overall':q.keys.find(k=>k!==axis&&k!=='overall')||'overall';
  const split=Object.hasOwn(names,q.chartSeries)?q.chartSeries:fallback;
  const series=split===axis?'overall':split;
  const name=stat?.name||Object.fromEntries(counts)[q.count];
  const measure=stat&&around()&&!timeline?name+' change'+(stat.kind==='percentage'?' (pp)':''):name;
  const key=JSON.stringify([axis,series,q.focus,q.chart==='pie',q.chart==='histogram']);
  return {axis,series,key,measure,stat,correlation,timeline,names};
}
function plotShell(){
  if(q.chart==='heat')return '<section class="ri-step ri-plot">'+coachMatrix()+'</section>';
  const {axis,series,correlation,timeline,names}=chartConfig();
  return '<section class="ri-step ri-plot"><div class="ri-row ri-axes">'+
    (timeline||correlation?'':select('Horizontal axis','chartAxis',[['','Automatic · '+names[axis]],...dimensions()],q.chartAxis||''))+
    select('One series per','chartSeries',[['','Automatic · '+(series==='overall'?'All together':names[series])],['overall','All together'],...dimensions().filter(([k])=>k!=='overall'&&k!==axis)],q.chartSeries===axis?'overall':q.chartSeries||'')+
    button('expandChart','Expand chart')+button('designChart','Chart designer')+button('resetChart','Reset chart')+'</div>'+
    '<p class="ri-series-hint">'+(q.design?.key===chartConfig().key?'<strong>Custom '+html(q.design.definition.type)+' chart</strong> · ':'')+'Search the series list, select individual lines or choose Only to isolate one. The table keeps every group.</p>'+
    '<div id="ri-viewer"></div></section>';
}
function boxStats(values){
  const a=values.filter(finite).sort((x,y)=>x-y);
  if(!a.length)return null;
  const quantile=f=>{const x=(a.length-1)*f,i=Math.floor(x);return a[i]+(x-i)*(a[Math.ceil(x)]-a[i])};
  return {count:a.length,min:a[0],q1:quantile(.25),median:quantile(.5),q3:quantile(.75),max:a.at(-1)};
}
function timelineRows(series){
  const data=[];
  for(const control of q.controls?[false,true]:[false]){
    const rows=control?result.controls:result.anchors;
    for(const group of E.split(rows.filter(e=>!e.w[q.focus].issue),series)){
      const reps=E.split(group.rows,'rep');
      const secondary=[series==='overall'?'':group.name,q.controls?(control?'No match':'Matched'):''].filter(Boolean).join(' · ');
      for(let n=-q.before;n<=q.after;n++){
        const values=reps.map(r=>E.mean(r.rows.map(e=>{
          const a=e.w[q.focus],shift=q.include&&finite(a.at?.value)?1:0;
          return (n===0?a.at:n<0?a.before.at(n):a.after[n-1+shift])?.value;
        }).filter(finite))).filter(finite);
        const label=n===0?'Event':(n<0?'Before ':'After ')+Math.abs(n);
        data.push({label,secondary,xValue:n,values:[E.mean(values),values.length],rows:values.length,box:boxStats(values)});
      }
    }
  }
  return data;
}
// Reuse the most recent breakdowns when switching charts or toggling tables.
const tableCache=new WeakMap();
function resultTable(keys,controls=false){
  let cache=tableCache.get(result);
  if(!cache){cache=new Map();tableCache.set(result,cache)}
  const key=JSON.stringify([keys,controls,q.weight]);
  if(!cache.has(key)){
    const table=E.table(result,q,keys,controls);
    if(calendarAxis(keys[0]))table.sort((a,b)=>a.path[0].localeCompare(b.path[0]));
    if(cache.size>=5)cache.delete(cache.keys().next().value);
    cache.set(key,table);
  }
  return cache.get(key);
}
function studyProjection(c,all){
  const {series,axis,measure,stat,correlation,timeline,names}=c;
  const yLabel=measure,columns=[measure],focus=+q.focus,paired=around();
  let data=[],caption='',xLabel=names[axis];
  if(timeline){
    xLabel='Weeks with data relative to the activity';
    caption='Equal representative averages · '+(q.include?'Event week counts toward follow-up':'Event week shown separately');
    columns.push('Representatives');data=timelineRows(series);
  }else if(correlation){
    const stats=all.stats[focus];
    xLabel='Matching activities';caption='Pearson r '+fmt(stats.r)+' · '+stats.pairs.length+' pairs · '+stats.n+' representatives';
    columns.push('Matching activities');
    for(const group of E.split(result.anchors,series)){
      for(const [x,y] of E.summarize(group.rows,focus,q).pairs)data.push({label:String(x),secondary:series==='overall'?'':group.name,xValue:x,values:[y,x],rows:x,box:boxStats([y])});
    }
  }else{
    const keys=series==='overall'?[axis]:[axis,series];
    const groups=resultTable(keys);
    const others=q.stats.map((s,i)=>i).filter(i=>i!==focus);
    if(stat&&paired)columns.push('Before','After');
    columns.push(...others.map(i=>q.stats[i].name+(paired?' change':'')),'Matching rows','Representatives','Coaches','Rows per representative');
    for(const r of groups){
      if(r.depth!==keys.length-1)continue;
      const s=r.stats[focus],n=r.counts,values=[s?s.value:r.value];
      if(s&&paired)values.push(s.b,s.y);
      values.push(...others.map(i=>r.stats[i].value),n.records,n.n,n.coaches,n.per);
      const samples=s?s.pairs.map(p=>p[1]):n.eligible===1?[n.value]:E.split(r.part,'rep').map(rep=>E.count(rep.rows,q).value);
      data.push({label:r.path[0],secondary:series==='overall'?'':r.name,xValue:n.records,rows:s?s.n:n.n,values,box:boxStats(samples)});
    }
    if(q.chart==='rank')data.sort((a,b)=>finite(a.values[0])&&finite(b.values[0])?(b.values[0]-a.values[0])*(stat?.lower?-1:1):Number(finite(b.values[0]))-Number(finite(a.values[0])));
    else if(calendarAxis(axis)){
      data.sort((a,b)=>a.label.localeCompare(b.label));
      // One explicit null at each gap breaks a line without manufacturing zeros.
      if(axis!=='month'&&['line','multi-line','area','combo'].includes(q.chart)){
        const step=axis==='date'?E.DAY:E.WEEK,withGaps=[];let last;
        for(const row of data){
          const t=day(row.label);
          if(finite(last)&&t-last>step)withGaps.push({...row,label:E.date(last+step),values:columns.map(()=>null),box:null,rows:0});
          withGaps.push(row);last=t;
        }
        data=withGaps;
      }
    }
    caption=xLabel+' · '+(series==='overall'?'All together':'One series per '+names[series])+(stat?' · '+Object.fromEntries(weights)[q.weight]:'');
    if(['scatter','bubble'].includes(q.chart))xLabel='Matching rows';
    if(q.chart==='box')caption+=' · Distribution across '+(stat&&q.weight==='event'?'events':'representatives');
  }
  const type=timeline?'line':q.chart==='rank'?'bar':q.chart;
  const percent=stat?stat.kind==='percentage'&&(!paired||timeline):['percent','ratio'].includes(q.count);
  const title=q.title||stat?.name||labelSource(q.source);
  const id='study:'+q.id+':'+result.at+':'+researchHashText(JSON.stringify([c.key,q.weight,type,result.scope]));
  const item={id,title,studyChart:true,studyScope:result.scope,studyCaption:caption,groupField:xLabel,outputType:type,sort:'source',showPercent:percent};
  const projection={data,columns:columns.map(label=>({label})),hasSecondary:!!data.some(r=>r.secondary),renderedAt:result.at};
  return {item,projection,type,xLabel,yLabel};
}
function paintStudy(all){
  const target=host.querySelector('#ri-viewer');
  if(!target)return;
  const A=window.AllStarCharts,c=chartConfig(),{item,projection,type,xLabel,yLabel}=studyProjection(c,all);
  if(!projection.data.some(r=>finite(r.values[0]))){target.textContent='No valid points for this selection.';return}
  // The shared engine aligns every line to the same tick marks. Avoid dense
  // grids for accidental combinations such as one series per free-text note.
  const labels=new Set(projection.data.map(r=>r.label)),groups=new Set(projection.data.map(r=>r.secondary));
  if((type==='pie'&&projection.data.length>500)||(!['scatter','bubble','histogram'].includes(type)&&groups.size*labels.size>300000)){
    target.textContent='Too many groups to draw together. Choose fewer series or a broader time interval. All results remain in the table.';return;
  }
  const session=A.viewerSession(item,projection);
  const design=q.design?.key===c.key?q.design.definition:null;
  session.definition=design?A.normalize({...design,researchId:item.id},item,projection):
    {...session.definition,type:type==='bar'&&projection.hasSecondary?'grouped-bar':type,xLabel,
      yLabel:type==='histogram'?'Count':yLabel,x:['scatter','bubble'].includes(type)?'xValue':'label',decimals:2};
  if(q.chartViews?.[c.key])session.preferences=A.viewerPreferences(q.chartViews[c.key]);
  session.onPreferences=prefs=>{
    q.chartViews??={};
    q.chartViews[c.key]={...prefs,selectedPoint:null};
  };
  studyView=A.mountViewer(target,session,true);
}
function designStudy(){
  if(!studyView)return notice('Choose a chart with data first.');
  const {session,current}=studyView,view=studyView,key=chartConfig().key;
  const def={...current.def,start:session.preferences.start,end:session.preferences.end};
  window.AllStarCharts.open(session.item,session.result,def,design=>{
    if(studyView!==view||result.scope!==scope())throw Error('Reopen this study in the original data view.');
    const top=scroller().scrollTop;
    const {start,end,hiddenSeries}=design;
    session.onPreferences({...session.preferences,...window.AllStarCharts.linePreferences(design),hiddenSeries,
      window:start||end?'custom':'all',start,end});
    q.design={key,definition:{...design,id:'',researchId:''}};
    present();scroller().scrollTop=top;
  });
}
function chartVisual(plot){
  if(!studyView)return plot?.outerHTML||'';
  const {session,current}=studyView;
  return window.AllStarCharts.captureSurface(current.def,current.data,current,session.preferences.captureLayout).svg;
}
async function storeChart(item,projection){
  if(item.studyScope!==scope())throw Error('Reopen the study in the original data view.');
  await archive(item.id,{item,result:projection});
}
async function resolveChart(key){
  const saved=await archive(key);
  if(!saved||saved.item.studyScope!==scope())throw Error('This chart is unavailable in the current data view.');
  return saved;
}
const displayModes=[['both','Chart and table'],['chart','Chart'],['table','Detailed table'],['ranked','Ranked table'],['cards','Summary cards'],['records','Conversation viewer']];
const hasPlot=()=>['chart','both'].includes(q.display);
function allowedCharts(){
  return [...chartOptions,['scatter',q.stats.length?'Frequency correlation':'Scatter plot'],...(around()?[['timeline','Before and after']]:[]),...(q.types.length?[['heat','Coach × Type']]:[])];
}
function resultList(){
  if(['chart','cards'].includes(q.display))return '';
  const records=q.display==='records';
  const settings=records?select('Show activity fields','recordFields',heads(q.source),q.recordFields||[],true):
    '<details><summary>Table options</summary><div class="ri-row">'+
    select('Decimal places','precision',Array.from({length:7},(_,i)=>[i,String(i)]),q.precision??2)+
    check('Compact rows','compact',q.compact)+check('Wrap long text','wrap',q.wrap)+check('Overall row','totals',q.totals)+check('Hide % signs','hidePct',q.hidePct)+'</div></details>';
  return '<section class="ri-step">'+settings+
    '<input type="search" id="ri-search" placeholder="'+(records?'Search matching activity':'Filter results')+'" value="'+html(search)+'"><div id="ri-data"></div></section>';
}
function pagination(length){
  return button('prev','Previous')+' '+(page+1)+' / '+Math.max(1,Math.ceil(length/60))+' · '+length+' results '+button('next','Next');
}
function drawRecords(el){
  const fields=q.recordFields?.length?q.recordFields:textFields(q.source),needle=E.fold(search);
  const list=result.events.filter(e=>e.match&&(!needle||E.fold([e.rep,e.coach,E.date(e.t),...fields.map(k=>e.raw[k])].join(' ')).includes(needle)));
  page=Math.max(0,Math.min(page,Math.ceil(list.length/60)-1));
  el.innerHTML=list.slice(page*60,page*60+60).map(e=>'<article><h3>'+html(e.rep||'Record')+' · '+html(e.coach)+' · '+E.date(e.t)+'</h3>'+
    fields.filter(k=>e.raw[k]!=null&&e.raw[k]!=='').map(k=>'<p><strong>'+html(k)+'</strong> '+html(e.raw[k])+'</p>').join('')+
    (e.match.hits.length?'<small>Matched '+html(e.match.hits.join(', '))+'</small>':'')+'</article>').join('')+pagination(list.length);
}
function rankedGroups(){
  const benefit=q.stats[q.focus]?.lower?-1:1;
  const score=r=>q.stats.length?r.stats[q.focus].value:r.value;
  return rows.map((r,i)=>({r,i})).filter(({r})=>r.depth===q.keys.length-1)
    .sort((a,b)=>finite(score(a.r))&&finite(score(b.r))?benefit*(score(b.r)-score(a.r)):Number(finite(score(b.r)))-Number(finite(score(a.r))))
    .map(({r,i},j)=>({r,i,v:cells(r),rank:finite(score(r))?j+1:'—'}));
}
function tableData(){
  const data=q.display==='ranked'?[['Rank',...columns()],...rankedGroups().map(r=>[r.rank,...r.v])]:[columns(),...rows.map(cells)];
  if(q.totals)data.push([...(q.display==='ranked'?['']:[]),...cells(resultTable(['overall'])[0])]);
  return data;
}
function present(){
  if(result.scope!==scope())return home();
  if(!q.stats[q.focus])q.focus=0;
  const all=resultTable(['overall'])[0],control=q.controls&&q.stats.length?resultTable(['overall'],true)[0]:null;
  rows=resultTable(q.keys);

  if(!all){frame('<h2>No qualifying activity</h2><p>Review your dates, source columns and phrase conditions.</p>',button('edit','Edit question'));return}
  const s=all.stats[q.focus],c=control?.stats[q.focus],d=around(),m=q.stats[q.focus];
  const total=s?result.events.length:all.counts.records;
  const summary=s?(m.name+' · '+s.n+' representatives with valid data. '+(d?s.improved+' improved, '+s.declined+' declined and '+(s.n-s.improved-s.declined)+' were unchanged. '+s.partial+' partial comparisons. ':'')+
    (c?'Without a match, '+c.n+(c.n===1?' eligible rep averaged ':' eligible reps averaged ')+fmt(c.value,unit(q.focus,d),d)+'. Gap '+fmt(finite(c.value)&&finite(s.value)?s.value-c.value:null,unit(q.focus,d),true)+'. ':q.controls?'No eligible controls. ':'')+
    (s.n<10?'Small sample. ':'')+(s.used>s.n?'Repeated observations. ':'')+(q.anchor==='byType'?'A rep may contribute to multiple types. ':'')+'Observed association only.'):fmt(all.value)+' · '+Object.fromEntries(counts)[q.count]+' across '+all.counts.n+' representatives.';
  const cards=s?[['Matched activity',total],['Eligible reps',s.n],...(d?[['Before',fmt(s.b,unit(q.focus))],['After',fmt(s.y,unit(q.focus))],['Change',fmt(s.value,unit(q.focus,true),true)],['Improved',fmt(s.n?s.improved/s.n*100:null,'%')],['Median change',fmt(s.median,unit(q.focus,true),true)]]:[['Average',fmt(s.value,unit(q.focus))]])]:
    [['Result',fmt(all.value)],['Matching rows',total],['Representatives',all.counts.n],['Coaches',all.counts.coaches],['Per rep',fmt(all.counts.per)],...(q.roster&&q.count==='sessions'?[['Coached',fmt(all.counts.coverage,'%')]]:[])];
  const chartTypes=allowedCharts();
  if(!chartTypes.some(a=>a[0]===q.chart))q.chart='bar';
  frame('<h1>'+html(q.title||m?.name||labelSource(q.source))+'</h1><p>'+html(description())+'</p>'+
   '<div class="ri-metrics">'+cards.map(([k,v])=>'<button data-act="detail" data-i="all"><small>'+k+'</small><strong>'+v+'</strong></button>').join('')+'</div>'+
   '<p id="ri-finding">'+html(summary)+'</p>'+button('copy','Copy finding')+button('exclusions','Exclusions ('+result.excluded.length+')')+
   (c?button('detail','Inspect comparison group','','control'):'')+
   '<section class="ri-step">'+breakdown()+'<div class="ri-row">'+select('View','display',displayModes,q.display)+(hasPlot()?select('Chart','chart',chartTypes,q.chart):'')+(q.stats.length>1?select('Featured statistic','focus',q.stats.map((t,j)=>[j,t.name]),q.focus):'')+(s?select('Average by','weight',weights.filter(([k])=>!['volume','combined'].includes(k)||q.stats.every(a=>a.denominator)),q.weight):select('Extra columns','columns',heads(q.source),q.columns,true))+'</div></section>'+
    (hasPlot()?plotShell():'')+
    resultList()+
   '<small>'+html(new Date(result.at).toLocaleString())+' · '+result.duplicates+' duplicate sessions skipped. '+(s?'¹ Matching activity per selected reference. Overlapping groups can share representatives. Overall is calculated separately.':'')+'</small>',
   button('edit','Edit')+button('save','Save study')+button('run','Refresh')+button('export','Export','primary'));
  host.dataset.page='results';paintStudy(all);if(snapshot)notice('Saved snapshot · '+new Date(result.at).toLocaleString());
  drawTable();
}
function drawTable(){
  const el=$('#ri-data');if(!el)return;
  if(q.display==='records')return drawRecords(el);
  const head=columns(),ranked=q.display==='ranked';
  el.classList.toggle('ri-wrap',!!q.wrap);el.classList.toggle('ri-compact',!!q.compact);
  filtered=(ranked?rankedGroups():rows.map((r,i)=>({i,r,v:cells(r)}))).filter(({r,v})=>E.fold(v[0]).includes(E.fold(search))&&(ranked||search||!r.path.some((_,j)=>collapsed.has(JSON.stringify(r.path.slice(0,j))))));
  if(sortBy>=0)filtered.sort((a,b)=>(finite(a.v[sortBy])&&finite(b.v[sortBy])?a.v[sortBy]-b.v[sortBy]:String(a.v[sortBy]??'').localeCompare(String(b.v[sortBy]??''),undefined,{numeric:true}))*(ascending?1:-1));
  page=Math.max(0,Math.min(page,Math.ceil(filtered.length/60)-1));
  el.innerHTML='<div class="ri-scroll"><table><thead><tr>'+(ranked?'<th>Rank</th>':'')+head.map((h,i)=>'<th>'+button('sort',h,'',i)+'</th>').join('')+'</tr></thead><tbody>'+
    filtered.slice(page*60,page*60+60).map(({r,i,v,rank})=>'<tr data-act="detail" data-i="'+i+'">'+(ranked?'<td>'+rank+'</td>':'')+v.map((x,j)=>'<td>'+(j?renderCell(x,j):(r.depth<q.keys.length-1?button('collapse',collapsed.has(JSON.stringify(r.path))?'+':'−','',i):'')+button('detail',x,'',i))+'</td>').join('')+'</tr>').join('')+
    '</tbody>'+(q.totals?'<tfoot><tr>'+(ranked?'<td></td>':'')+cells(resultTable(['overall'])[0]).map((x,i)=>'<td>'+renderCell(x,i)+'</td>').join('')+'</tr></tfoot>':'')+'</table></div>'+pagination(filtered.length);
}

function pop(title,body){
  host.querySelector('dialog')?.remove();
  const d=document.createElement('dialog');d.innerHTML='<div class="ri-row">'+button('dismiss','Close')+'<h2>'+html(title)+'</h2></div>'+body;
  host.append(d);d.showModal();d.onclose=()=>d.remove();
}
function plain(a){return '<div class="ri-scroll"><table>'+a.map(row=>'<tr>'+row.map(v=>'<td>'+html(v??'—')+'</td>').join('')+'</tr>').join('')+'</table></div>'}
function detail(k,from=0){
  const a=k==='all'?(q.stats.length?result.anchors:result.events):k==='control'?result.controls:k.startsWith('heat')?E.table(result,q,['coach','type']).filter(a=>a.depth)[+k.slice(4)].part:rows[+k].part;
  const markup=a.slice(from,from+30).map(e=>{
    const terms=e.match?.hits||[],re=terms.length?new RegExp('('+terms.map(t=>t.replace(/[.*+?^{}$()|[\]\\]/g,'\\$&')).join('|')+')','ig'):null;
    const highlight=x=>re?String(x).split(re).map((t,i)=>i%2?'<mark>'+html(t)+'</mark>':html(t)).join(''):html(x);
    return '<article><h3>'+html(e.rep||'Record')+' · '+E.date(e.t)+' · '+html(e.coach)+'</h3><p>'+html(e.control?'Reference date · no matching activity':e.match?[...e.match.types,...terms].join(' · ')||'Matched':'Did not match')+'</p>'+
      (e.w||[]).map((w,i)=>'<h4>'+html(q.stats[i].name)+' · '+html(w.issue||fmt(around()?w.change:w.y,unit(i,around()),around()))+'</h4><p>'+w.gaps+' gaps · '+(e.other||0)+' additional matches through follow-up '+(e.overlap?' · Overlapping windows':'')+'</p>'+plain([['Window','Start','Value','Numerator','Denominator','Reason'],...periodRows(w)])).join('')+
      '<details><summary>Activity fields</summary>'+Object.entries(e.raw).filter(([k])=>!k.startsWith('_')).map(([k,v])=>'<p><strong>'+html(k)+'</strong> '+highlight(v)+'</p>').join('')+'</details></article>';
  }).join('');
  pop('Supporting records · '+a.length,markup+(from?button('moreDetail','Previous','',k+':'+(from-30)):'')+(from+30<a.length?button('moreDetail','Next','',k+':'+(from+30)):''));
}
function periodRows(w){
  return [['Before',w.before],['Event / reference',w.at?[w.at]:[]],['After / target',w.after],['Skipped',w.skipped]].flatMap(([k,a])=>a.map(p=>[k,E.date(p.t),p.value,p.n,p.d,p.reason]));
}
function archive(key,value){
  return new Promise((resolve,reject)=>{
    const db=indexedDB.open('allStar.study.results',1);
    db.onupgradeneeded=()=>db.result.createObjectStore('runs');
    db.onerror=()=>reject(db.error);
    db.onsuccess=()=>{
      const t=db.result.transaction('runs',value===undefined?'readonly':'readwrite'),s=t.objectStore('runs');
      const req=value===undefined?s.get(key):value===null?s.delete(key):s.put(value,key);
      t.oncomplete=()=>{db.result.close();resolve(req.result)};
      t.onabort=()=>reject(t.error||Error('Unable to store result.'));
    };
  });
}
async function save(){
  const a=read('items'),old=a.find(s=>s.id===q.id),study=clone(q);
  study.title=study.title.trim()||q.stats[0]?.name||labelSource(q.source)+' · '+Object.fromEntries(counts)[q.count];
  const item={id:q.id,q:study,star:old?.star,updated:Date.now(),runs:old?.runs||[]};
  if(snapshot&&host.dataset.page==='results'&&result?.scope===scope()){
    const run=item.runs.find(r=>r.key===snapshot);
    if(run)run.view=Object.fromEntries(viewKeys.map(k=>[k,study[k]]));
  }else if(host.dataset.page==='results'&&result&&result.scope===scope()){
    const key=id();await archive(key,{q:study,result});item.runs.unshift({key,at:result.at,scope:scope(),stamp:result.stamp});
  }
  write('items',[item,...a.filter(x=>x.id!==q.id)]);notice('Saved · '+study.title);
}
function savedTime(value){
  if(!value)return 'Not run yet';
  const stamp=new Date(value);
  return Number.isFinite(stamp.getTime())?stamp.toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}):'Saved result';
}
function savedEntries(){
  const favorites=new Set(read('advancedStars'));
  const studies=read('items').map(item=>({item,kind:'study',id:item.id,title:item.q.title,folder:item.q.folder||'General',source:labelSource(item.q.source),star:item.star,updated:item.updated}));
  const advanced=(state.researchItems||[]).map(item=>({item,kind:'advanced',id:item.id,title:item.title||'Untitled research',folder:item.questionKind||item.outputType||'Analysis',source:labelSource(item.source),star:favorites.has(item.id),updated:Date.parse(item.renderedResult?.renderedAt)||0}));
  return [...studies,...advanced];
}
function studyCard(entry){
  const {kind,item,id:key,star,title,source,folder}=entry,advanced=kind==='advanced';
  const runs=advanced?[]:item.runs.filter(r=>r.scope===scope()),latest=runs[0];
  const saved=advanced?item.renderedResult:latest;
  const stamp=advanced?saved?.renderedAt:latest?.at;
  const status=advanced?api().status(key)|| (saved?'Snapshot saved':'Ready to run'):
    !latest?'Question':latest.stamp===signature(item.q)?'Current':'Check for updates';
  const favorite='<button type="button" class="ri-star" data-act="'+(advanced?'advancedStar':'star')+'" data-i="'+html(key)+'" aria-pressed="'+!!star+'" aria-label="'+(star?'Unfavorite ':'Favorite ')+html(title)+'">'+icon('star')+'</button>';
  const actions=advanced?(saved?button('advancedOpen','View result','primary',key):'')+button('advancedRun','Run',saved?'':'primary',key)+button('advancedEdit','Edit','',key):
    (latest?button('past','View result','primary',latest.key):'')+button('rerun','Run',latest?'':'primary',key)+button('load','Edit','',key);
  const tools=advanced?'<label class="tick"><input type="checkbox" data-advanced-check="'+html(key)+'" '+(advancedSelection.has(key)?'checked':'')+'>Select for run or comparison</label>':
    '<details><summary>History ('+runs.length+') &amp; options</summary><div class="ri-options-list">'+runs.map(r=>
      '<div>'+button('past',savedTime(r.at),'',r.key)+check('Compare / export','pick.'+r.key,selected.has(r.key))+'</div>').join('')+
      button('duplicate','Use as template','',key)+button('delete','Delete','ri-delete',key)+'</div></details>';
  return '<article class="ri-study" data-study="'+html(key)+'" data-kind="'+kind+'"><div class="ri-card-top"><span>'+icon(advanced?'classic':'chart')+(advanced?'Advanced':'Study')+'</span>'+favorite+'</div>'+
    '<h3>'+html(title)+'</h3><p>'+html(source)+' · '+html(folder)+'</p><div class="ri-run-info"><span>'+html(status)+'</span><small>'+icon('clock')+html(savedTime(stamp))+'</small></div>'+
    '<div class="ri-actions">'+actions+'</div>'+tools+'</article>';
}
function recent(){
  const entries=savedEntries().sort((a,b)=>b.updated-a.updated).slice(0,4);
  return '<div class="ri-shelf">'+entries.map(studyCard).join('')+'</div>'+(entries.length?'':'<p>Your saved studies and advanced research will appear here.</p>');
}
function refreshShelf(){
  const target=$('#ri-shelf');if(!target||pageName()!=='saved')return;
  const all=savedEntries(),query=E.fold(libraryQuery).split(' ');
  const matches=all.filter(r=>query.every(word=>E.fold([r.title,r.source,r.folder,r.kind].join(' ')).includes(word)));
  const fits=(r,k)=>k==='all'||k===r.kind||k==='favorites'&&r.star;
  const shown=matches.filter(r=>fits(r,libraryFilter)).sort((a,b)=>Number(!!b.star)-Number(!!a.star)||b.updated-a.updated);
  $('#ri-filters').innerHTML=[['all','All'],['study','Studies'],['advanced','Advanced'],['favorites','Favorites']].map(([k,l])=>
    '<button type="button" data-act="filter" data-i="'+k+'" aria-pressed="'+(libraryFilter===k)+'">'+l+' <span>'+matches.filter(r=>fits(r,k)).length+'</span></button>').join('');
  target.innerHTML=shown.slice(0,libraryLimit).map(studyCard).join('')||
    '<div class="ri-empty">'+icon('saved')+'<h3>'+(libraryQuery?'No matches':libraryFilter==='favorites'?'No favorites yet':'Nothing saved here yet')+'</h3><p>'+(libraryQuery?'Try a different name, folder or source.':libraryFilter==='favorites'?'Use the star on any card to pin it here.':'Create a study or use the advanced editor above.')+'</p>'+button(libraryQuery?'resetSearch':'home',libraryQuery?'Clear search':'New research')+'</div>';
  $('#ri-more').innerHTML=shown.length>libraryLimit?button('moreStudies','Show more · '+(shown.length-libraryLimit)+' remaining'):'';
  for(const key of advancedSelection)if(!all.some(r=>r.kind==='advanced'&&r.id===key))advancedSelection.delete(key);
  $('#ri-advanced-tools').hidden=!['all','advanced'].includes(libraryFilter);
  updateNav('saved');updateSelection();
}
function updateSelection(){
  const box=$('#ri-selected');if(!box)return;
  const n=selected.size,m=advancedSelection.size;
  box.hidden=!n&&!m;
  box.innerHTML=(n?'<strong>'+n+' study snapshots</strong>'+button('side','Compare two')+button('batch','Export Excel'):'')+
    (m?'<strong>'+m+' advanced items</strong>'+button('advancedBatch','Run selected')+button('advancedCompare','Compare two'):'')+button('clearSelection','Clear selection');
}
function library(){
  version++;libraryRevision++;
  api().embed('library');
  frame('<div class="ri-library-heading"><div><small>RESEARCH</small><h1>Library</h1><p>Find a saved question, run it on current data or open a previous result.</p></div>'+
    '<label class="ri-library-search">'+icon('search')+'<input id="ri-library" type="search" aria-label="Search library" placeholder="Search name, folder or source" value="'+html(libraryQuery)+'"></label></div>'+
    '<div id="ri-filters" aria-label="Library filters"></div>'+
    '<div id="ri-advanced-tools"><strong>'+icon('classic')+'Advanced tools</strong>'+button('advancedNew','New analysis','primary')+button('canvas','Analysis canvas')+button('board','Charts & board')+
    '<details><summary>More tools</summary>'+button('stale','Run outdated')+button('diagnostics','Diagnostics')+button('import','Import definitions')+button('definitions','Export definitions')+'</details></div>'+
    '<div id="ri-selected" hidden></div><div class="ri-shelf" id="ri-shelf"></div><div id="ri-more"></div>',
    button('stop','Stop run','ri-stop')+button('home','+ New research','primary'),'saved');
  refreshShelf();syncStatus();
}
function syncStatus(){
  if(!['saved','advanced'].includes(pageName()))return;
  const stop=host.querySelector('.ri-stop');
  if(stop)stop.hidden=!state.researchRenderAllToken;
  if(state.researchRenderAllToken)notice($('#researchCanvasStatus').textContent);
}
function syncAdvanced(){
  const revision=++libraryRevision;
  requestAnimationFrame(()=>{
    if(revision!==libraryRevision||host.hidden)return;
    if(pageName()==='saved')refreshShelf();
    syncStatus();
  });
}
function embedded(kind,title){
  remember();version++;
  frame('',button('stop','Stop run','ri-stop')+'<strong>'+html(title)+'</strong>','advanced');
  modal.dataset.riPanel=kind;updateNav('classic');syncStatus();
  api().embed(kind==='canvas'?'canvas':'library');
}
async function openAdvanced(key){
  const item=state.researchItems.find(v=>v.id===key);
  if(!item?.renderedResult)return notice('Run this analysis to save a result.');
  embedded('detail',item.title||'Saved result');
  await api().view(key);
}
async function runAdvanced(ids){
  if(!ids.length)return notice('Select an advanced analysis first.');
  if(state.researchRenderAllToken)return notice('A calculation is already running.');
  const rev=version;
  await api().run(ids);
  if(rev!==version)return;
  const msg=$('#researchCanvasStatus').textContent;
  if(ids.length===1&&!api().status(ids[0])&&state.researchItems.some(v=>v.id===ids[0]&&v.renderedResult))return openAdvanced(ids[0]);
  notice(msg);
}
function advancedEditor(key){
  if(pageName()!=='saved')enterLibrary('advanced');
  const existing=key&&state.researchItems.find(r=>r.id===key);
  if(existing?.datedStats){openDatedStatsResearchEditor(key);return markWeekly()}
  if(!existing)state.newResearchQuestion={guidedEnabled:false,populationFilterVersion:2};
  try{openResearchItemEditor(existing?.id||null)}finally{delete state.newResearchQuestion}
}
async function getRun(k){
  const saved=await archive(k);
  if(!saved||saved.result.scope!==scope())throw Error('Snapshot unavailable for this data view.');
  return saved;
}
function sheets(notes){
  const events=result.events.filter(e=>e.match),items=[...result.anchors,...result.controls];
  return {'Summary':[[q.title||labelSource(q.source)],[$('#ri-finding').textContent],[description()],[result.at]],
    'Results':tableData(),...(q.controls?{'Comparison':[columns(),...E.table(result,q,['rep'],true).map(cells)]}:{}),
    'Periods':[['Rep','Activity date','Group','Measure','Window','Period start','Value','Numerator','Denominator','Reason'],...items.flatMap(e=>e.w.flatMap((w,i)=>periodRows(w).map(a=>[e.rep,E.date(e.t),e.control?'No match':'Match',q.stats[i].name,...a])))],
    'Calculations':[['Rep','Coach','Date','Measure','Before','After','Change','Notes'],...items.flatMap(e=>e.w.map((w,i)=>[e.rep,e.coach,E.date(e.t),q.stats[i].name,w.b,w.y,w.change,w.issue||[w.partial?'Partial':'',w.gaps?w.gaps+' gaps':'',e.overlap?'Overlapping windows':''].filter(Boolean).join(' · ')]))],
    'Matching activity':[['Rep','Coach','Date','Coaching types','Phrases',...(notes?heads(q.source):[])],...events.map(e=>[e.rep,e.coach,E.date(e.t),e.match.types.join(', '),e.match.hits.join(', '),...(notes?heads(q.source).map(h=>e.raw[h]):[])])],
    'Exclusions':[['Rep','Date','Source / stat','Reason'],...result.excluded],
    'Settings':[['Setting','Value'],...Object.entries(q).map(([k,v])=>[k,typeof v==='object'?JSON.stringify(v):v])]};
}
function exportMenu(){
  pop('Export study','<p>The workbook includes all calculated rows, regardless of the page or filter. Rates use percentage points (45 represents 45%).</p><label class="tick"><input id="ri-notes" type="checkbox"> Include original activity fields in Excel</label>'+button('xlsx','Excel workbook','primary')+button('pdf','PDF report')+button('png','PNG report')+button('plot','Chart PNG')+button('cards','Summary PNG')+button('tableImage','Table PNG'));
}
async function exportStudy(a){
  const notes=$('#ri-notes').checked;host.querySelector('dialog').close();
  if(result.scope!==scope())throw Error('The view changed. Reopen Research.');
  const name=q.title||q.stats[q.focus]?.name||labelSource(q.source);
  notice('Preparing export…');await yieldToBrowser();
  if(a==='xlsx')return ResearchFiles.xlsx(name,sheets(notes));
  const plot=host.querySelector('.ri-plot'),cards=host.querySelector('.ri-metrics');
  if(a==='plot'&&!plot)throw Error('Switch to chart or chart and table first.');
  const visual=(['plot','tableImage'].includes(a)?'':cards.outerHTML)+(['cards','tableImage'].includes(a)?'':chartVisual(plot));
  return ResearchFiles.report(a,name,description()+' '+$('#ri-finding').textContent,visual,['cards','plot'].includes(a)||q.display==='cards'&&a!=='tableImage'?[]:tableData(),scope);
}
function change(el){
  const key=el.dataset.k;if(!key)return;
  const value=el.multiple?[...el.selectedOptions].map(o=>o.value):el.type==='checkbox'?el.checked:el.type==='number'?Number(el.value):el.value;
  const path=key.split('.'),[kind,idx,field]=path;
  if(kind==='pick'){value?selected.add(idx):selected.delete(idx);return}
  if(kind==='type'){q.types=q.types.filter(t=>t.id!==idx);if(value)q.types.push(read('types').find(t=>t.id===idx));return edit()}
  if(kind==='map'){saveResearchSourceMapping(q.source,{...researchSourceMappings()[q.source],[idx]:value});cache.clear();return edit()}
  const k=path.pop(),obj=path.reduce((r,n)=>r[n],{...q,draft});
  if(path.length)obj[k]=value;else q[k]=value;
  if(kind==='draft'){
    if(idx==='source'){draft.fields=textFields(value);const target=host.querySelector('[data-k="draft.fields"]');target.innerHTML=options(heads(value),draft.fields)}
    return;
  }
  choices=[];
  if(kind==='roster')q.complete=false;
  if(kind==='timing'){q.offset=0;if(value!=='around'&&q.chart==='timeline')q.chart='bar'}
  if(kind==='display'){page=0;search='';sortBy=-1}
  if(field==='dateColumn'&&kind==='stats')delete q.stats[idx].weekLabel;
  if(kind==='source'){delete q.activityDate;delete q.recordFields;q.roster='';q.filters=[];q.types=[];q.field='';q.columns=[];q.complete=false;q.keys=['rep']}
  if(['start','end'].includes(key))q.complete=false;
  if(kind==='stats'&&field==='source')q.stats[idx]={source:value,name:'',field:''};
  if(['numerator','denominator'].includes(field)){
    const s=q.stats[idx];s.custom=true;delete s.metricId;delete s.statistic;s.field='';s.kind='percentage';if(!s.name&&s.numerator&&s.denominator)s.name=s.numerator+' rate';
  }
  if(['chart','chartAxis','chartSeries','keys','focus','source','stats'].includes(kind))delete q.design;
  if(host.dataset.page==='results'){
    if(['precision','totals','wrap','compact','hidePct','recordFields'].includes(kind))return drawTable();
    const top=scroller().scrollTop;
    if(!['chart','chartAxis','chartSeries','display'].includes(kind)){collapsed.clear();sortBy=-1;page=0}
    present();scroller().scrollTop=top;return;
  }
  if(el.matches('select:not([multiple])')||kind==='controls')edit();
  else $('#ri-summary').textContent=description();
}
async function action(a,i){
  const items=read('items'),item=items.find(x=>x.id===i);
  switch(a){
    case 'resume':q=JSON.parse(sessionStorage.getItem(pref+'draft'));result=null;return edit();
    case 'start':return start(i);
    case 'home':return home();
    case 'classic':return classic();
    case 'saved':return enterLibrary();
    case 'back':return back();
    case 'filter':libraryLimit=24;libraryFilter=i;return refreshShelf();
    case 'moreStudies':libraryLimit+=24;return refreshShelf();
    case 'resetSearch':libraryQuery='';$('#ri-library').value='';refreshShelf();return $('#ri-library').focus();
    case 'clearSelection':advancedSelection.clear();selected.clear();return refreshShelf();
    case 'advancedStar':{
      const stars=new Set(read('advancedStars'));
      if(stars.has(i))stars.delete(i);else stars.add(i);
      write('advancedStars',[...stars]);return pageName()==='home'?home():refreshShelf();
    }
    case 'advancedOpen':return openAdvanced(i);
    case 'advancedNew':case 'advancedEdit':return advancedEditor(i);
    case 'advancedRun':if(pageName()!=='saved')enterLibrary('advanced');return runAdvanced([i]);
    case 'advancedBatch':return runAdvanced([...advancedSelection]);
    case 'advancedCompare':{
      const ids=[...advancedSelection];
      if(ids.length!==2||ids.some(k=>!state.researchItems.find(t=>t.id===k)?.renderedResult))return notice('Choose two advanced analyses with saved results.');
      embedded('detail','Compare results');return api().compare(ids);
    }
    case 'canvas':
      embedded('canvas','Analysis canvas');
      if(state.researchDefinitionsOnly)loadResearchItems();
      return renderResearchCanvasAsync({reason:'open'});
    case 'stop':return cancelResearchRenderAll('Stopping…');
    case 'board':return $('#rwAnalysisBoard').click();
    case 'diagnostics':return $('#researchDiagnosticsBtn').click();
    case 'import':return $('#importResearchFile').click();
    case 'definitions':return $('#exportResearchBtn').click();
    case 'stale':{
      const ids=state.researchItems.filter(t=>!t.renderedResult?.inputKey||t.renderedResult.inputKey!==researchSnapshotKey(t)).map(t=>t.id);
      return ids.length?runAdvanced(ids):notice('All saved advanced results are current.');
    }
    case 'cancel':version++;return edit();
    case 'expandChart':return studyView?window.AllStarCharts.openViewer(studyView.session.key,studyView.session):notice('Choose a chart with data first.');
    case 'designChart':return designStudy();
    case 'resetChart':{
      const top=scroller().scrollTop;
      delete q.chartAxis;delete q.chartSeries;delete q.design;
      q.chartViews={[chartConfig().key]:{}};
      present();scroller().scrollTop=top;return;
    }
    case 'edit':return edit();


    case 'upload':closeModal('researchModal');return openModal('importModal');
    case 'run':if(host.dataset.page==='results'){lastKey='';cache.clear()}return run();
    case 'save':return save();
    case 'types':if(pageName()!=='types')remember();return typeScreen();
    case 'newType':remember();return typeScreen('',true);
    case 'editType':return typeScreen(i,returnToEditor);
    case 'deleteType':case 'saveType':{
      if(a==='deleteType'&&!confirm('Delete this type? Saved questions retain their own rules.'))return;
      const list=read('types').filter(t=>t.id!==draft.id);
      if(a==='saveType'){
        if(!draft.name.trim()||list.some(t=>t.source===draft.source&&E.fold(t.name)===E.fold(draft.name)))throw Error('Choose a unique coaching type name.');
        E.matcher(draft);list.push(draft);
      }
      write('types',list);
      if(returnToEditor){history.pop();q.types=q.types.filter(t=>t.id!==draft.id);if(a==='saveType'&&draft.source===q.source)q.types.push(draft);return edit()}
      return typeScreen();
    }
    case 'rule':q.filters.push(rule(q.source));return edit();
    case 'removeRule':q.filters.splice(+i,1);return edit();
    case 'addStat':addStat();return edit();
    case 'removeStat':q.stats.splice(+i,1);if(!q.stats.length){q.controls=false;q.chart='bar';q.keys=['rep']}return edit();
    case 'key':case 'removeKey':
      if(a==='key')q.keys.push(q.keys.includes('rep')?'coach':'rep');else q.keys.splice(+i,1);
      return host.dataset.page==='results'?present():edit();
    case 'choose':{
      const [at,j]=i.split(':').map(Number),m=clone(choices[j].m);
      if(at>=0&&m.source===q.stats[at].source){
        const {dateColumn,weekLabel,offsetDays}=q.stats[at];Object.assign(m,{dateColumn,weekLabel,offsetDays});
      }
      if(m.model){
        const c=state.models.find(v=>v.id===m.model)?.criteria?.find(v=>v.id===m.criterion);
        const linked=c?.datedStatsMetricId&&state.metrics.find(v=>v.id===c.datedStatsMetricId);
        if(linked&&at>=0){
          q.stats[at]={...linked,metricId:linked.id,name:m.name+' · underlying '+linked.name};return edit();
        }
      }
      if(m.model||m.metricId&&at<0){
        sessionStorage.setItem(pref+'draft',JSON.stringify(q));
        const field=m.model?'model('+JSON.stringify(m.model)+','+JSON.stringify(m.criterion)+')':'@'+m.metricId;
        classic();if(isDatedStatsSource(m.source)&&m.metricId){openDatedStatsResearchEditor(null,m.source,{title:m.name,datedStats:{metricId:m.metricId,mode:'fixed'}});return markWeekly()}
        state.newResearchQuestion={title:m.name,source:m.source,outputType:'table',columns:[{field,mode:'avg',label:m.name}],groupField:'_rep',guidedEnabled:false};
        try{return openResearchItemEditor(null)}finally{delete state.newResearchQuestion}
      }
      if(at<0&&m.source===q.source&&!m.metricId&&!Array.isArray(m.denominator)){
        q.field=m.field||m.numerator;q.den=m.denominator||'';if(m.denominator)q.count='ratio';
        else if(!['sum','average','ratio','formula','distinct'].includes(q.count))q.count='distinct';
      }else if(at<0){q.stats.push(m);q.chart='timeline'}else q.stats[at]=m;
      return edit();
    }
    case 'saveMetric':{
      const s=q.stats[i];if(!s.numerator||!s.denominator||!s.name)throw Error('Choose both columns and name the rate.');
      const metric=isDatedStatsSource(s.source)?D.normalizeMetric({source:s.source,name:s.name,numerator:s.numerator,denominator:s.denominator,kind:'percentage',id:id()}):normalizeMetric({id:id(),name:s.name,source:s.source,mode:'representative_rate',field:s.numerator,percentOfField:s.denominator});
      const old=state.metrics;state.metrics=[...old,metric];if(!await saveMetrics()){state.metrics=old;throw Error('Could not save this rate.')}
      choices=[];notice('Global rate saved');return;
    }
    case 'prev':page--;return drawTable();
    case 'next':page++;return drawTable();
    case 'sort':ascending=sortBy===+i?!ascending:true;sortBy=+i;return drawTable();
    case 'collapse':{const key=JSON.stringify(rows[i].path);collapsed.has(key)?collapsed.delete(key):collapsed.add(key);return drawTable()}
    case 'detail':return detail(i);
    case 'heat':return detail('heat'+i);
    case 'moreDetail':{const [k,n]=i.split(':');return detail(k,+n)}
    case 'dismiss':return host.querySelector('dialog').close();
    case 'exclusions':return pop('Exclusions · first 250',plain([['Representative','Date','Source','Reason'],...result.excluded.slice(0,250)]));
    case 'copy':await navigator.clipboard.writeText($('#ri-finding').textContent);return notice('Copied');
    case 'export':return exportMenu();
    case 'xlsx':case 'pdf':case 'png':case 'tableImage':case 'plot':case 'cards':await exportStudy(a);return notice('Export complete');
    case 'load':case 'rerun':case 'duplicate':
      remember();result=null;q=clone(item.q);if(a==='duplicate'){q.id=id();q.title+=' copy'}return a==='rerun'?run():edit();
    case 'star':item.star=!item.star;write('items',items);return pageName()==='home'?home():refreshShelf();
    case 'delete':if(confirm('Delete this study and its snapshots?')){for(const r of item.runs)await archive(r.key,null);write('items',items.filter(x=>x.id!==i));for(const r of item.runs)selected.delete(r.key);if(pageName()==='home')home();else refreshShelf()}return;
    case 'past':{
      const token=version,s=await getRun(i);if(token!==version)return;
      remember();q=s.q;result=s.result;snapshot=i;lastKey='';search='';sortBy=-1;page=0;collapsed.clear();
      const view=items.find(x=>x.id===q.id)?.runs.find(r=>r.key===i)?.view;
      if(view)for(const k of viewKeys)q[k]=view[k];
      setupDates();return present();
    }
    case 'side':case 'batch':{
      if(!selected.size||a==='side'&&selected.size!==2)throw Error('Select '+(a==='side'?'two':'at least one')+' saved snapshot(s).');
      const tabs={},old=q;
      try{for(const key of selected){const s=await getRun(key);q=s.q;tabs['Study '+(Object.keys(tabs).length+1)]=[[q.title,s.result.at],[description()],columns(),...E.table(s.result,q,q.keys).map(cells)]}}
      finally{q=old}
      return a==='side'?pop('Independent snapshots',grid(...Object.values(tabs).map(v=>plain(v.slice(0,103))))):ResearchFiles.xlsx('Selected studies',tabs);
    }
  }
}

host.addEventListener('click',guard(async e=>{
  const b=e.target.closest('[data-act]');if(b)await action(b.dataset.act,b.dataset.i);
}));
host.addEventListener('change',guard(e=>{
  const key=e.target.dataset.advancedCheck;
  if(key!==undefined){if(e.target.checked)advancedSelection.add(key);else advancedSelection.delete(key)}
  else change(e.target);
  if(pageName()==='saved')updateSelection();
}));
host.addEventListener('input',guard(e=>{
  const el=e.target;
  if(el.dataset.find!==undefined)return suggest(el);
  if(el.id==='ri-search'){search=el.value;page=0;return drawTable()}
  if(el.id==='ri-library'){libraryQuery=el.value;libraryLimit=24;return refreshShelf()}
  if(el.matches('textarea,input:not([type=checkbox]):not([type=date])'))change(el);
}));
host.addEventListener('focusin',e=>{if(e.target.dataset.find!==undefined)suggest(e.target)});
host.addEventListener('focusout',e=>{const find=e.target.closest('.ri-find');if(find&&!find.contains(e.relatedTarget))setTimeout(()=>{if(!find.contains(document.activeElement))find.querySelector('.ri-options').hidden=true},150)});
host.addEventListener('keydown',e=>{
  const find=e.target.closest('.ri-find');if(!find)return;
  const box=find.querySelector('.ri-options'),buttons=[...box.querySelectorAll('button')],i=buttons.indexOf(e.target);
  if(e.key==='Escape'){e.stopPropagation();box.hidden=true}
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();buttons[Math.max(0,i+(e.key==='ArrowDown'?1:-1))]?.focus()}
  if(e.key==='Enter'&&i<0){e.preventDefault();buttons[0]?.click()}
});
function invalidate(){
  version++;cache.clear();result=null;lastKey='';selected.clear();rows=[];filtered=[];
  if(!host.hidden&&modal.classList.contains('open')){home();notice('Data view changed. Reopen or rerun your study.')}
}
window.addEventListener('coachtools:scope-updated',invalidate);
window.addEventListener('coachtools:data-updated',invalidate);
new MutationObserver(()=>{
  if(!modal.classList.contains('open')&&!host.hidden){version++;disposeStudyView();resetNavigation();host.hidden=true;modal.classList.remove('studio');host.replaceChildren()}
}).observe(modal,{attributes:true,attributeFilter:['class']});
for(const target of [modal,$('#researchEditorModal')])new MutationObserver(records=>{
  if(target.classList.contains('open')&&records.some(r=>!r.oldValue?.split(/\s+/).includes('open')))maximize(target);
}).observe(target,{attributes:true,attributeOldValue:true,attributeFilter:['class']});
function markWeekly(){
  const dialog=$('.ds-modal[aria-label="Weekly Stats Research"]');
  if(dialog){dialog.classList.add('ri-editor');dialog.querySelector('[data-ds-close]').textContent='← Back to library'}
}
const editor=$('#researchEditorModal');
new MutationObserver(()=>{
  const active=editor.classList.contains('open')&&!host.hidden;
  if(active===editor.classList.contains('ri-edit'))return;
  editor.classList.toggle('ri-edit',active);
  editor.querySelector('[data-close="researchEditorModal"]').textContent=active?(pageName()==='saved'?'← Back to library':'← Back to research'):'Close';
}).observe(editor,{attributes:true,attributeFilter:['class']});
window.AllStarStudio={home,classic,syncAdvanced,advancedEditor,storeChart,resolveChart};
new MutationObserver(syncStatus).observe($('#researchCanvasStatus'),{childList:true,characterData:true,subtree:true});
})();
