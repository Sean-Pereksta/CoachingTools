/* Guided Research shares source mappings, scope, identities and period math with All-Star. */
(function(){
'use strict';
if(typeof window==='undefined'||!window.MutationObserver)return;
const I=window.ResearchInputs,E=window.ResearchImpact,D=window.AllStarDatedStats,html=esc,finite=Number.isFinite;
const $=s=>document.querySelector(s),modal=$('#researchModal'),host=document.createElement('section');
host.id='ri';host.hidden=true;modal.querySelector('.modal').append(host);
const pref='allStar.studies.v1.',read=k=>JSON.parse(localStorage.getItem(pref+k)||'[]'),write=(k,x)=>localStorage.setItem(pref+k,JSON.stringify(x));
let q,result,version=0,rows=[],filtered=[],page=0,sortBy=-1,ascending=false,search='',snapshot=false,selected=new Set(),collapsed=new Set(),lastKey='',cache=new Map();
const clone=x=>JSON.parse(JSON.stringify(x)),scope=()=>typeof allStarGlobalScopeKey==='function'?allStarGlobalScopeKey():'all';
const heads=s=>I.sheet(s)?I.info(s,q)?.headers||[]:(getHeaders(s)||[]).filter(h=>h&&!h.startsWith('_'));
const sources=()=>[...concreteResearchSources().filter(s=>heads(s.value).length),...[...I.books.keys()].map(value=>({value,label:I.label(value)}))];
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
const counts=[['records','Count matching rows'],['sessions','Distinct sessions'],['phrases','Score by phrase'],['people','Unique representatives'],['coaches','Unique coaches'],['distinct','Unique column values'],['hits','Phrase occurrences'],['days','Distinct days'],['weeks','Distinct weeks'],['last','Days since latest'],['percent','% of rows matching'],['average','Average value'],['sum','Sum'],['ratio','Divide two columns · rate from totals'],['formula','Calculate two values']];
const modes=[['count','Count something','Count rows, people, sessions or words.'],['coach','Track coaching','See who was coached and how often.'],['impact','Coaching effectiveness','Track coaching and add a performance statistic.'],['trend','Track a statistic','Follow one measure across dates or teams.'],['compare','Compare activity','Match dated records with other measures.'],['advanced','Advanced research','Models, distributions, formulas and saved reports.']];
const scopeName=()=>window.CoachToolsStorage?.getScope?.()?.label||'Current data view';
function mapping(s){
  if(I.sheet(s))return I.mapping(heads(s));
  if(isDatedStatsSource(s)){const c=datedStatsConfig(s);return {date:c.dateField,rep:c.repField,coach:c.coachField}}
  return researchMappedSourceFields(s);
}
function textFields(s){return [...new Set([mapping(s).text,...heads(s).filter(h=>/desc|comment|note|coaching type|behavior|action plan|topic/i.test(h))].filter(Boolean))]}
function rule(s){return {id:id(),source:s,name:'',terms:'',op:'any',join:'and',fields:textFields(s)}}
function start(mode,reportSource,reportTitle,starter){
  if(mode==='advanced')return classic();
  const coaching=['coach','impact'].includes(mode);
  const first=sources().find(s=>state.data[s.value]?.rows?.length||state.sourceMeta[s.value]?.rowCount||I.sheet(s.value));
  const s=coaching?'documented_coaching':first?.value||'documented_coaching';
  const trend=mode==='trend';
  q={id:id(),title:'',folder:'',source:s,mode,count:coaching?'sessions':trend?'average':'records',field:'',den:'',op:'+',filters:[],types:[],start:'',end:'',stats:[],
    keys:[trend?'date':'rep'],weight:'rep',within:'equal',anchor:'first',timing:'around',before:3,after:3,min:1,offset:0,
    display:'both',chart:trend?'line':'bar',complete:false,controls:false,include:false,extras:[],columns:[]};
  if(reportSource){
    Object.assign(q,{source:reportSource,title:reportTitle,field:'Total points',count:'average',chart:'bar',reportSource:true,reportColumns:heads(reportSource),reportPercentages:I.info(reportSource)?.percentages||[]});
    result=null;snapshot=false;lastKey='';edit();return run();
  }
  if(starter){
    Object.assign(q,starter.patch);
    if(starter.terms.length)q.filters.push({...rule(q.source),fields:starter.column?[starter.column]:[],terms:starter.terms.join('\n')});
    if(starter.compare&&!starter.stat)q.stats=[{source:quick.lane,name:'',field:'',kind:'number'}];
  }else if(['compare','impact'].includes(mode))addStat();
  snapshot=false;result=null;edit();
}
function matchByPerson(){
  q.timing='person';q.controls=false;q.offset=0;
  q.anchor=scoring()||q.types.length>1?'byType':'first';
  if(q.chart==='timeline')q.chart='bar';
}
function addStat(){
  const src=['weeklyRetail','weeklyReferral'].find(s=>heads(s).length)||'weeklyRetail';
  q.stats.push({source:src,name:'',field:'',kind:'number'});
  if(q.activityDate===''||q.activityDate==null&&heads(q.source).length&&!dateColumn(q.source))matchByPerson();
  if(q.timing==='around')q.chart='timeline';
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
  office:'M7 3h10v6a5 5 0 0 1-10 0z M7 5H3v2a5 5 0 0 0 5 5 M17 5h4v2a5 5 0 0 1-5 5 M12 14v6 M7 21h10',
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
paths.activity=paths.chart;
paths.modules='M3 4h6v6H3z M15 14h6v6h-6z M9 7h6v7 M3 17h7 M6.5 13.5v7';
const coaching=window.AllStarCoachingStudies;
function openStudy(seed){return openCoaching('builder',seed)}
function openCoaching(mode='overview',seed={}){
 const ticket=++version,view=scope();
 if(pageName()==='saved'){remember();api()?.embed?.(null)}
 else resetNavigation();
 frame(`<section id="cw" aria-label="Coachings &amp; Correctives">
 <div class="cw-heading"><h1>Coachings &amp; Correctives</h1>
 <div class="cw-switch" role="group" aria-label="Coaching research tools">
 <button type="button" data-cw-mode="overview" aria-controls="ca">${icon('chart')}Compare coaches</button>
 <button type="button" data-cw-mode="builder" aria-controls="study-lab">${icon('modules')}Study Builder</button>
 </div><button type="button" data-cw="library">${icon('saved')}Saved studies <span></span></button></div>
 <div id="cw-message" role="status" hidden></div>
 <section id="ca" hidden></section><section id="study-lab" hidden></section></section>`,'','activity');
 return coaching.mount($('#cw'),{heads,mapping,sources,rows:I.rows,visible:allStarGlobalScopeMatcher(),upload:button('upload','Update Data'),
  library:key=>key?action('locateStudy',key):enterLibrary('coaching'),
  current:()=>ticket===version&&scope()===view&&modal.classList.contains('open')},mode,seed);
}
const navigation=[['home','New research'],['activity','Coachings & Correctives'],['office','Back Office'],['saved','Library'],['types','Coaching types'],['classic','Advanced tools']];
const history=[],advancedSelection=new Set();
let office;
function openOffice(restore=false){
  if(!restore&&pageName()!=='office')remember();
  version++;
  frame('','<strong>Back Office All Star Report</strong>','office');
  if(!office){
    office=window.ResearchBackOffice.instance({sources,heads,configuration:()=>q,scope,chart:(src,title)=>{
      remember();
      return start('count',src,title).catch(error=>notice(error.message));
    }});
  }
  scroller().append(office.pane);
}
function scoreStudy(){
  if(!result||result.scope!==scope())return notice('Run the study again in this data view.');
  const entries=resultTable([q.grain==='rows'?'entry':'rep']);
  const focus=Number(q.focus||0),stat=q.stats[focus],rate=stat?stat.kind==='percentage'&&!around():['percent','ratio'].includes(q.count);
  const measure=(stat?stat.name+(around()?' change':''):q.field||Object.fromEntries(counts)[q.count])+' · result';
  const data=entries.filter(r=>r.name&&r.name!=='Unassigned').map(r=>{
    const value=stat?r.stats[focus].value:r.value;
    return {Representative:r.name,Coach:r.part[0]?.coach||'',[measure]:finite(value)&&rate?value/100:value};
  });
  if(!data.length)return notice('Choose a representative or username column before scoring.');
  const name=q.title||I.label(q.source),config=RetailBackOfficeCore.createConfig(),team=id(),rule=id();
  const src=I.report('Study · '+name,['Representative','Coach',measure],data);
  const source={kind:'stored',dataset:'research-source:'+src,fields:{name:'Representative'}};
  config.name=name;config.authoritativeTeamId=team;
  config.teams=[{id:team,name:'Selected representatives',source,statIds:[rule]}];
  config.stats=[{id:rule,name:measure,calculation:'value',format:rate?'percent':'number',direction:stat?.lower?'low':'high',
    source:{...source,fields:{...source.fields,value:measure}}}];
  openOffice();
  office.engine.editReport(config,'Created from '+data.length+' study results. Save these rules to run them. Use this study again to refresh its rows after reopening.');
}
function chooseRows(){
  return grid(select('Show representatives','grain',[['person','One result per representative'],['rows','One result for every row'],['one','Only a specific row']],q.grain||'person'),
    q.grain==='one'?input(I.sheet(q.source)?'Worksheet row number':'Data row number','oneRow',q.oneRow||1,'number','min="1" step="1"'):'');
}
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
  if(!['new','results','saved','types','office'].includes(view))return;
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
  if(prior.view==='office'){
    openOffice(true);
  }else if(prior.view==='saved'){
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
  host.querySelector('dialog.ri-dig')?.close();
  disposeStudyView();
  show();delete modal.dataset.riPanel;host.dataset.page=tab;
  if(!host.querySelector('main')){
    host.innerHTML='<aside aria-label="Research navigation">'+navigation.map(([a,l])=>'<button type="button" data-act="'+a+'">'+icon(a)+l+'</button>').join('')+'<hr><small>DATA VIEW</small><strong data-current-scope></strong><p>Results follow your MyOne selection.</p></aside><main></main>';
  }
  host.querySelector('[data-current-scope]').textContent=scopeName();
  updateNav(tab);
  const prev=history.at(-1)?.view;
  const target=({new:'question',results:'results',office:'Back Office',saved:'library',types:'coaching types'})[prev]||'Research';
  const backLink=tab==='home'?'':tab==='results'&&prev==='office'?button('back','← Back to Back Office','ri-back')+button('edit','Edit study'):tab==='results'?'<button class="ri-back" data-act="edit">'+icon('back')+'Back to study</button>':'<button class="ri-back" data-act="back">'+icon('back')+'Back to '+target+'</button>';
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
const Quick=window.AllStarQuick;
const quick={intent:'impact',lane:'weeklyRetail',metric:'cash',group:'coach',weeks:3,terms:[]};
function quickPlan(){
  return Quick.plan(quick,{headers:heads,exact:I.exact});
}
function quickPicker(label,key,values){
  return '<label>'+label+'<select data-quick="'+key+'">'+options(values,quick[key])+'</select></label>';
}
function quickStart(){
  if(!Quick)return '';
  if(!heads(quick.lane).length&&heads('weeklyReferral').length)quick.lane='weeklyReferral';
  const spec=quickPlan(),choices=Quick.plans,committed=quick.terms;
  const metrics=Object.entries(Quick.fields).map(([key,[title]])=>[key,title]);
  const terms=committed.map((term,i)=>'<button class="rq-tag" data-act="fastRemove" data-i="'+i+'" aria-label="Remove '+html(term)+'">'+html(term)+' ×</button>').join('');
  const formula=spec.stat?(spec.math+(spec.stat.numerator?' × 100':' · reported rate')):'';
  const sentence=spec.compare?'Match each person to their first session. Compare up to '+quick.weeks+' week'+(quick.weeks===1?'':'s')+' on each side, excluding the coaching week. Each person counts once.':
     quick.intent==='volume'?'Count matching coaching sessions in each reporting week.':'Count matching coaching sessions in the current data view.';
  return '<section id="ri-quick" aria-label="Quick research">'+
    '<div class="rq-heading"><div><small>ALL-STAR RESEARCH</small><h1>What would you like to know?</h1></div>'+button('office','Open Back Office')+'</div>'+
    '<div class="rq-choices">'+choices.map(([key,label,note],i)=>'<button type="button" data-act="fastQuestion" data-i="'+key+'" aria-pressed="'+(quick.intent===key)+'">'+icon(['chart','star','clock','search'][i])+'<span><strong>'+label+'</strong><small>'+note+'</small></span></button>').join('')+'</div>'+
    '<div class="rq-work"><div class="rq-inputs"><div class="rq-fields">'+
      (spec.compare?quickPicker('Weekly stats','lane',[['weeklyRetail','Retail'],['weeklyReferral','Referral']])+quickPicker('Measure','metric',metrics)+quickPicker('Weeks each side','weeks',[1,2,3,4,6,8,12]):'')+
      (['volume','frequency'].includes(quick.intent)?'':quickPicker('Show by','group',[['coach','Coach'],['rep','Associate'],['overall','Overall']]))+
    '</div><label for="rq-terms">Coaching descriptions · match any phrase</label>'+
    '<div class="rq-terms">'+terms+'<input type="text" id="rq-terms" maxlength="150" autocomplete="off" placeholder="'+(terms?'Another phrase…':'Leave blank for all coaching')+'">'+button('fastAdd','Add')+'</div>'+
    '<div class="rq-try"><small>Try</small>'+['Qualtrics','wipers','Save the Sale','call review'].filter(term=>!committed.some(t=>t.toLowerCase()===term.toLowerCase())).map(term=>button('fastAdd',term,'',term)).join('')+(terms?button('fastClear','Clear all'):'')+'</div></div>'+
    '<aside class="rq-plan"><strong>'+html(spec.patch.title)+'</strong>'+
    '<p>'+html(sentence)+'</p>'+(formula?'<div>'+html(formula)+'</div>':'')+
    '<small>'+html([spec.who,spec.when,spec.terms.length&&spec.column].filter(Boolean).join(' · '))+'</small>'+
    (spec.errors.length?'<p class="rq-warn">'+html(spec.errors.join('. '))+'.</p>':'')+
    '<div class="rq-actions">'+(spec.errors.length?button('upload','Update Data','primary'):button('fastRun','Run now','primary'))+button('fastEdit','Review setup')+'</div></aside></div></section>';
}
function updateQuick(focus=false){
  const block=$('#ri-quick');
  if(!block)return;
  block.outerHTML=quickStart();
  if(focus)$('#rq-terms')?.focus();
}
function captureTerms(value){
  const items=[value||'',$('#rq-terms')?.value||''].flatMap(s=>s.split(/[|\n,]/)).map(t=>t.trim()).filter(Boolean);
  for(const term of items)if(!quick.terms.some(t=>t.toLowerCase()===term.toLowerCase()))quick.terms.push(term);
}
function home(){
  version++;resetNavigation();
  frame(quickStart()+'<div class="ca-launch">'+icon('chart')+'<div><b>Coachings &amp; Correctives</b><p>Compare weekly activity and warnings by coach. Open Study Builder to test milestones, match by week or add an undated roster.</p></div>'+button('activity','Compare coaches →')+button('modules','Study Builder')+'</div>'+draftButtons()+'<h2>Guided questions</h2><p>Choose any source, add a workbook, or open the advanced tools.</p><div class="ri-cards">'+modes.map(([k,t,d],i)=>'<button data-act="start" data-i="'+k+'"><b>'+['#','◎','↗','∿','⇄','⋯'][i]+'</b><strong>'+t+'</strong><span>'+d+'</span></button>').join('')+'</div><h2>Recent studies</h2>'+recent(),button('types','Manage coaching types'),'home');
}
function dimensions(){
  return [['overall','All people'],['rep',q.personMode==='user'&&!q.peopleName?'Username':'Representative'],['entry','Individual row'],['coach','Most recent coach'],['manager','Manager'],['org','Organization'],['group','Research group'],['type',scoring()?'Phrase':'Matched coaching type'],['date','Date'],['week','Reporting week'],['month','Month'],
    ...heads(q.source).map(h=>['f:'+h,h+' · activity']),...(q.stats.length?[['assigned','Coach in performance week'],['frequency','Session frequency'],...heads(q.stats[0].source).map(h=>['s:'+h,h+' · statistic'])]:[])];
}
const comparisons=[['eq','= Equal to'],['ne','≠ Not equal to'],['gt','> Greater than'],['gte','≥ At least'],['lt','< Less than'],['lte','≤ At most'],['between','Between (inclusive)'],['blank','No number'],['filled','Has a number']];
function numberColumns(){
  const seen=new Map();
  return columns().flatMap((title,index)=>{
    if(!index||!phraseGrid()&&q.stats.length&&around()&&index>=2&&(index-2)%6===5)return [];
    const n=(seen.get(title)||0)+1;
    seen.set(title,n);
    return [{title,index,n,label:title+(n>1?' ('+n+')':'')}];
  });
}
const aggregations=[['sum','Total'],['average','Average'],['min','Minimum'],['max','Maximum']];
const hasNumberFilters=()=>q.valueFilters?.length||q.variableFilters?.length;
function valueSummary(){
  const ops=Object.fromEntries(comparisons);
  const condition=f=>(['blank','filled','between'].includes(f.op)?ops[f.op]:(ops[f.op]||'').split(' ')[0])+
    (['blank','filled'].includes(f.op)?'':' '+f.lo+(f.op==='between'?' and '+f.hi:''));
  const variables=(q.variableFilters||[]).map(f=>(f.level==='coach'?'Coach':'Rep')+' · '+Object.fromEntries(aggregations)[f.aggregate]+
    ' of '+f.field+' '+condition(f)+' in '+I.label(f.source)+
    (f.start||f.end?' by '+f.dateColumn+(f.start?' from '+f.start:'')+(f.end?' through '+f.end:''):' · all dates'));
  const table=(q.valueFilters||[]).map(f=>f.title+' '+condition(f)).join(q.matchAny?' OR ':' AND ');
  if(table)variables.push(variables.length&&q.matchAny?'('+table+')':table);
  return variables.join(' AND ');
}
function updateValueFilters(){
  delete q.design;
  if(host.dataset.page!=='results')return edit();
  // A new source, range or grouping requires fresh totals. A threshold
  // change can use the original unfiltered run, including saved snapshots.
  if(q.variableFilters?.some(f=>!fullResult().variableValues?.has(E.variableKey(f))))return run();
  const top=scroller().scrollTop;
  page=0;sortBy=-1;search='';collapsed.clear();present();scroller().scrollTop=top;
}
function clearNumberFilters(){
  delete q.valueFilters;delete q.variableFilters;delete q.matchAny;
  return updateValueFilters();
}
function validateVariable(f){
  const fields=heads(f.source),label=I.label(f.source);
  if(!fields.length)throw Error('Load '+label+' to calculate the variable filter.');
  if(!f.field||!fields.includes(f.field)||isDatedStatsSource(f.source)&&!datedStatsConfig(f.source).fields[f.field])
    throw Error('Select a numeric variable in '+label+'.');
  if((f.level==='rep'||!f.coachField||isDatedStatsSource(f.source)||f.personField)&&!fields.includes(f.personField))
    throw Error('Choose a representative or username column for '+label+'.');
  if(f.coachField&&!fields.includes(f.coachField))throw Error('Review the coach column for '+label+'.');
  if(!f.personField&&(q.personFilter||q.peopleSource&&q.peopleOnly!==false))
    throw Error('Choose a rep column in '+label+' to apply your people list.');
  if((f.start||f.end)&&!fields.includes(f.dateColumn))throw Error('Choose a date column for the range in '+label+'.');
  if(f.start&&f.end&&f.end<f.start)throw Error('The Through date must be on or after the From date.');
  if(f.level==='rep'&&q.personMode!==f.personMode&&!(q.peopleSource&&q.peopleName&&q.peopleUser))
    throw Error('Link names and usernames on a people sheet, or use the same identifier in both sources.');
}
function variableFields(row,saved){
  const get=name=>row.querySelector('[data-var-'+name+']');
  const src=get('source').value,fields=heads(src),owner={source:src};
  I.infer(owner,fields,mapping(src));
  const match=[q,...q.stats].find(x=>x.source===src);
  const defaults=saved||match||owner;
  const date=saved?.dateColumn??(match===q?q.activityDate:match?.dateColumn)??dateColumn(src);
  const config=isDatedStatsSource(src)?datedStatsConfig(src):null;
  const numeric=config?fields.filter(h=>config.fields[h]):fields;
  const list=(value,empty,items)=>options([['',empty],...(value&&!items.includes(value)?[[value,value+' · missing']]:[]),...items],value||'');
  const choice=(label,key,value,empty)=>'<label>'+label+'<select data-var-'+key+'>'+list(value,empty,key==='field'?numeric:fields)+'</select></label>';
  const field=saved?.field||I.exact(fields,['Consumer Opportunities'])||'';
  get('fields').innerHTML=grid(
    '<label>Find a column<input type="search" data-var-search placeholder="Search variables"></label>',
    choice('Variable','field',field,'Choose a column'),
    '<label>Calculate<select data-var-aggregate>'+options(aggregations,saved?.aggregate||'sum')+'</select></label>')+
    grid(choice('Date column','date',date,'No date column'),
      '<label>From · optional<input type="date" data-var-start></label>',
      '<label>Through · optional<input type="date" data-var-end></label>')+
    '<details '+(!defaults.personField?'open':'')+'><summary>Match people and coaches</summary>'+
    grid('<label>Identify reps by<select data-var-mode>'+options([['name','Name'],['user','Username']],defaults.personMode)+'</select></label>',
      choice('Rep or username column','person',defaults.personField,'No rep column'),
      choice('Coach column','coach',defaults.coachField,'Use roster or matched team'))+'</details>';
  get('start').value=saved?.start||'';
  get('end').value=saved?.end||'';
  get('mode').onchange=()=>{get('person').value=I.find(fields,get('mode').value)};
  get('search').oninput=()=>{
    const needle=E.fold(get('search').value),select=get('field');
    const matches=numeric.filter(h=>E.fold(h).includes(needle));
    const current=matches.includes(select.value)?select.value:matches.length===1?matches[0]:'';
    select.innerHTML=options([['',matches.length?'Choose a column':'No matching columns'],...matches],current);
    select.onchange();
  };
  get('field').onchange=()=>{
    const name=get('field').value,def=config?.fields[name];
    const rate=def?.kind==='percentage'||/%|\brate\b|percentage/i.test(name);
    const total=get('aggregate').querySelector('[value="sum"]');
    if(rate&&total.selected)get('aggregate').value='average';
    else if(!rate&&total.disabled&&get('aggregate').value==='average')get('aggregate').value='sum';
    total.disabled=rate;
  };
  get('field').onchange();
}
function readVariable(row){
  const value=name=>row.querySelector('[data-var-'+name+']').value;
  return {source:value('source'),field:value('field'),level:value('level'),aggregate:value('aggregate'),
    dateColumn:value('date'),start:value('start'),end:value('end'),personMode:value('mode'),personField:value('person'),coachField:value('coach')};
}
function chooseValueFilters(){
  const fields=numberColumns(),ops=options(comparisons,'');
  pop('Filter results by number',
    '<div class="ri-row"><strong>Reps and coaches</strong><button type="button" id="ri-variable-add">+ Filter by a variable</button></div>'+
    '<small>Keep people who meet every requirement. These dates use the selected source and include both endpoints. Leave them blank for all dates.</small>'+
    '<div id="ri-variables"></div>'+
    '<div class="ri-row"><strong>Table results</strong><button type="button" id="ri-limit-add">+ Condition</button></div>'+
    '<small>Filter the final breakdown after filtering people. Use 40 for 40% and 3.2 for a change of 3.2 percentage points. Charts and totals use the groups that pass.</small>'+
    '<label>Show groups matching<select id="ri-combine">'+options([['all','All conditions (AND)'],['any','Any condition (OR)']],q.matchAny?'any':'all')+'</select></label>'+
    '<div id="ri-limits"></div>'+
    '<div class="ri-limit-actions"><p id="ri-limit-error" class="ri-error" role="alert"></p><div class="ri-row"><button type="button" id="ri-clear">Clear filters</button><button type="button" class="primary" id="ri-apply">Apply filters</button></div></div>');
  const box=$('#ri-limits'),variables=$('#ri-variables'),error=$('#ri-limit-error');
  box.closest('dialog').classList.add('ri-number-dialog');
  let initial;
  function refresh(){ $('#ri-combine').closest('label').hidden=box.children.length<2 }
  function append(f,variable=false){
    const row=document.createElement('article');
    let extra='',column='';
    if(variable){
      const choices=sourceChoices(f?.source||q.source);
      const source=f?.source||[q.source,...q.stats.map(s=>s.source),'weeklyRetail',...choices.map(x=>x[0])]
        .find(s=>choices.some(([k])=>k===s)&&I.exact(heads(s),['Consumer Opportunities']))||q.source;
      extra=grid('<label>Filter at<select data-var-level>'+options([['rep','Rep'],['coach','Coach']],f?.level||'rep')+'</select></label>',
        '<label>Data source<select data-var-source>'+options(choices,source)+'</select></label>')+
        '<div data-var-fields></div><small data-var-hint></small>';
    }else{
      const field=f?fields.find(x=>x.title===f.title&&x.n===f.n):fields[0];
      column='<label>Table column<select data-limit-field>'+(!field?'<option value="">Choose a column</option>':'')+
        options(fields.map(x=>[x.index,x.label]),field?.index)+'</select></label>';
    }
    row.innerHTML=extra+grid(column,
      '<label>Comparison<select data-limit-op>'+ops+'</select></label>',
      '<label data-first>Value<input data-limit-from inputmode="decimal" value="'+html(f?.lo??'')+'"></label>',
      '<label data-last>Through<input data-limit-to inputmode="decimal" value="'+html(f?.hi??'')+'"></label>')+
      '<button type="button">Remove</button>';
    (variable?variables:box).append(row);
    if(variable){
      const level=row.querySelector('[data-var-level]');
      level.onchange=()=>{row.querySelector('[data-var-hint]').textContent=level.value==='coach'?
        'Use each coach’s team data for the selected dates. Keep everyone on a qualifying team.':
        'Calculate a separate value for each rep. Keep only qualifying reps, even in coach totals.'};
      level.onchange();
      variableFields(row,f);
      row.querySelector('[data-var-source]').onchange=()=>variableFields(row);
    }
    const op=row.querySelector('[data-limit-op]');
    op.value=f?.op||(variable?'gt':'gte');
    op.onchange=()=>{
      row.querySelector('[data-first]').style.display=['blank','filled'].includes(op.value)?'none':'';
      row.querySelector('[data-last]').style.display=op.value==='between'?'':'none';
    };
    op.onchange();
    row.querySelector('button').onclick=()=>{row.remove();refresh()};
    refresh();return row;
  }
  for(const f of q.variableFilters||[])append(f,true);
  for(const f of q.valueFilters||[])append(f);
  if(!hasNumberFilters()){
    initial=append();
    initial.oninput=initial.onchange=()=>{initial=null};
  }
  $('#ri-variable-add').onclick=()=>{
    initial?.remove();
    append(null,true).querySelector('[data-var-level]').focus();
  };
  $('#ri-limit-add').onclick=()=>append();
  $('#ri-clear').onclick=()=>{box.closest('dialog').close();clearNumberFilters()};
  $('#ri-apply').onclick=guard(async()=>{
    const list=[],rules=[];
    try{
      for(const row of [...variables.children,...box.children]){
        const variable=row.parentNode===variables;
        const field=variable?readVariable(row):fields.find(x=>x.index===Number(row.querySelector('[data-limit-field]').value));
        if(!field)throw Error('Choose an available column or remove the condition.');
        if(variable){
          if(row.querySelector('input[type="date"]:invalid'))throw Error('Enter a valid date or clear the date field.');
          const cached=pageName()==='results'&&fullResult().variableValues?.has(E.variableKey(field));
          if(!cached)validateVariable(field);
        }
        const op=row.querySelector('[data-limit-op]').value;
        const lo=E.numericValue(row.querySelector('[data-limit-from]').value),hi=E.numericValue(row.querySelector('[data-limit-to]').value);
        const needs=!['blank','filled'].includes(op);
        if(needs&&!finite(lo)||op==='between'&&(!finite(hi)||lo>hi))
          throw Error('Enter a number for '+(variable?field.field:field.label)+(op==='between'?' and an upper bound at least as large.':'.'));
        const bounds={op,lo:needs?lo:null,hi:op==='between'?hi:null};
        if(variable)rules.push({...field,...bounds});
        else list.push({title:field.title,n:field.n,...bounds});
      }
    }catch(e){error.textContent=e.message;return}
    q.valueFilters=list;q.matchAny=$('#ri-combine').value==='any';
    if(rules.length)q.variableFilters=rules;else delete q.variableFilters;
    box.closest('dialog').close();await updateValueFilters();
  });
}
function filterNumbers(source){
  if(!q.valueFilters?.length)return source;
  const fields=numberColumns(),rules=q.valueFilters.map(f=>({...f,index:fields.find(x=>x.title===f.title&&x.n===f.n)?.index}));
  if(rules.some(f=>!f.index))return {...source,events:[],anchors:[],controls:[],missingFilter:true};
  return E.filterGroups(source,q,r=>{
    const values=cells(r);
    return rules[q.matchAny?'some':'every'](f=>E.numericTest(E.numericValue(values[f.index]),f.op,f.lo,f.hi));
  });
}
function resultFilters(){
  return '<div class="ri-row">'+button('valueFilters','Filter results by number')+
    (hasNumberFilters()?button('clearValues','Clear number filters'):'')+'</div>'+
    (hasNumberFilters()?'<small>'+html(valueSummary())+'</small>':'')+
    '<details data-fold="empty" '+(q.hideEmptyReps||q.hideEmptyCoaches?'open':'')+'><summary>Hide empty results</summary>'+
    check('Hide representatives without results','hideEmptyReps',q.hideEmptyReps)+
    check('Hide coaches without results','hideEmptyCoaches',q.hideEmptyCoaches)+
    '<small>'+(q.stats.length?'Keep groups with at least one valid comparison across the selected statistics.':'Keep groups with a matching row and a usable value.')+' Zero values and unchanged rates count as results.</small></details>';
}
function breakdown(){
  return '<div class="ri-row">'+q.keys.map((x,i)=>select(i?'Then by':'Show results by','keys.'+i,dimensions(),x)+(i?button('removeKey','×','',i):'')).join('')+button('key','+ Breakdown')+'</div>';
}
function description(){
  const names=Object.fromEntries(dimensions());
  return (Object.fromEntries(counts)[q.count]||'Count')+' in '+I.label(q.source)+(!scoring()&&q.field?' · '+q.field:'')+
    (scoring()?' · '+q.phrases.length+(q.phrases.length===1?' phrase':' phrases'):q.types.length?' matching '+q.types.map(t=>t.name).join(' or '):'')+
    q.filters.map((f,i)=>' '+(i?f.join:'where')+' '+f.fields.join(' / ')+' '+f.op+' '+E.list(f.terms).join(', ')).join('')+
    (q.start?' from '+q.start:'')+(q.end?' through '+q.end:'')+'. '+(q.stats.length?
    'Compare '+q.stats.map(s=>(s.name||'a statistic')+' in '+I.label(s.source)).join(' and ')+'. '+
    (q.timing==='person'?'Use all matching rows per person. ':q.timing==='around'?'Use up to '+q.before+' weeks with data before and '+q.after+' after each match. '+(q.include?'Count the event week as follow-up. ':'Exclude the event week from both averages. '):
    'Match by '+(q.timing==='day'?'exact date':'reporting week')+(Number(q.offset)?' with offset '+q.offset:'')+'. '):'')+(q.stats.length?Object.fromEntries(weights)[q.weight]+'. ':'')+'Group by '+q.keys.map(k=>names[k]).join(' → ')+'.'+
    (q.teamFilter?' '+teamSummary()+'.':'')+(q.hideEmptyReps?' Hide representatives without results.':'')+(q.hideEmptyCoaches?' Hide coaches without results.':'')+(hasNumberFilters()?' Show results where '+valueSummary()+'.':'');
}
function ruleForm(r,p,type=false){
  return (type?input('Coaching type name',p+'name',r.name):'')+
    grid(multiFields('Search these fields',p+'fields',heads(r.source),r.fields),
    select('Match',p+'op',[['any','Contains any phrase'],['all','Contains all phrases'],...(!type?[['none','Contains none'],['equal','Exactly matches'],['starts','Starts with'],['ends','Ends with'],['filled','Contains anything'],['blank','Is blank'],...comparisons.slice(0,7)]:[])],r.op))+
    '<small>Check the columns to search. Enter one phrase or number per line. For Between, put the lower number first.</small>'+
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
    (key?button('deleteType','Delete type'):'')+'</div><section><h3>Saved types</h3>'+types.map(t=>'<p>'+button('editType',t.name,'',t.id)+' '+html(I.label(t.source))+' · '+html(E.list(t.terms).join(', '))+'</p>').join('')+button('editType','+ New type')+'</section></div>','','types');
}
function sourceChoices(s){const a=sources().map(v=>[v.value,v.label]);if(s&&!a.some(p=>p[0]===s))a.unshift([s,I.label(s)+' · upload needed']);return a}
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
    const name=E.fold([m.name,hint,I.label(m.source),String(m.name).replace(/appointment rate/i,'AR')].join(' '));
    if(!query.every(x=>name.includes(x)))return;
    if(!groups.has(cat))groups.set(cat,[]);
    const g=groups.get(cat);
    if(g.length<60)g.push('<button data-act="choose" data-i="'+el.dataset.find+':'+i+'">'+html(m.name)+'<small>'+html(I.label(m.source))+' · '+html(m.numerator?m.numerator+' ÷ '+m.denominator:m.kind||cat)+'</small></button>');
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
  const fields=heads(src),start=I.info(src,q)?.bounds.s.c||0;
  const names=[...fields].sort((a,b)=>Number(/date|week|day/i.test(b))-Number(/date|week|day/i.test(a)));
  return select(title,key,[['','No date column'],...(value&&!names.includes(value)?[[value,value+' · missing']]:[]),...names.map(name=>[name,name+' ('+I.columnLetter(fields.indexOf(name)+start)+')'])],value);
}
function weekLabel(s,c){
  if(s.dateColumn===c.dateField&&c.calendar?.reviewed&&c.calendar.frequency==='week')return c.calendar.label;
  return /end|through/i.test(s.dateColumn)?'ending':/begin|start/i.test(s.dateColumn)?'beginning':'contains';
}
function setupDates(){
  q.activityDate??=dateColumn(q.source);
  for(const s of q.stats){
    s.dateColumn??=dateColumn(s.source);
    if(I.sheet(s.source)){
      if(s.dateColumn)s.weekLabel??=weekLabel(s,{});
      s.offsetDays??=0;
      continue;
    }
    if(!isDatedStatsSource(s.source))continue;
    const c=datedStatsConfig(s.source);
    s.weekLabel??=weekLabel(s,c);
    s.offsetDays??=c.calendar.offsetDays||0;
  }
}
function statDates(s,k,c){
  const weekly=(c||I.sheet(s.source))&&!['day','person'].includes(q.timing);
  const labels=[['contains','Within the reporting week'],['beginning','First day of the week'],['ending','Last day of the week'],['publication','Publication date']];
  return '<div class="ri-dates">'+grid(datePicker('Statistic date column (optional)',k+'dateColumn',s.source,s.dateColumn),
    weekly?select('Each date represents',k+'weekLabel',labels,s.weekLabel):'',
    weekly&&s.weekLabel==='publication'?input('Days from publication to week start',k+'offsetDays',s.offsetDays,'number','min="-365" max="365"'):'')+
    '<small>'+html(q.timing==='person'?(s.aggregate==='latest'?'Use this column to find the latest row per person.':'All dates are included. Choose a dated match above to compare by day or week.'):
      q.timing==='day'?'Use the date in this column exactly, even for weekly uploads.':
      weekly&&s.weekLabel==='ending'?'The statistic covers this date and the six days before it.':
      weekly&&s.weekLabel==='beginning'?'The statistic covers this date and the six days after it.':
      weekly&&s.weekLabel==='publication'?'Use a negative number when the reporting week starts before publication.':
      'Group dates into the same reporting week as the activity.')+'</small></div>';
}
function activityDates(){
  const title=q.source==='documented_coaching'?'Coaching date column (optional)':'Activity date column (optional)';
  return '<div class="ri-dates ri-activity-dates">'+grid(
    datePicker(title,'activityDate',q.source,q.activityDate),
    input('From · optional','start',q.start,'date'),input('Through · optional','end',q.end,'date'))+
    '<small>Leave blank for counts or person-only comparisons. For a line graph by date, choose a column here and select Date on the X axis.</small></div>';
}
function dateMatch(){
  const modes=[['week','Same reporting week'],['day','Exact date'],['around','Weeks before and after']];
  modes.push(['person','Same person · all dates']);
  return '<div class="ri-dates ri-match">'+grid(
    select('Match this activity to','timing',modes,q.timing),
    q.timing==='around'?input('Weeks before','before',q.before,'number','min="1" max="104"'):'',
    q.timing==='around'?input('Weeks after','after',q.after,'number','min="1" max="104"'):'')+
    '<small>'+html(q.timing==='person'?'Use all matching rows for each person. The statistic can be on a sheet without dates.':q.timing==='around'?'For each person, skip missing weeks and compare the nearest weeks with data on each side.':
      q.timing==='week'?'A Wednesday coaching matches the statistic for the week containing that Wednesday.':
      'Match the activity and the statistic on the same calendar day.')+'</small>'+
    button('jumpDate',q.activityDate?'Step 2 · Change '+q.activityDate:'Step 2 · Choose an activity date column','ri-date-link')+'</div>';
}
// The picker is shared by activity, performance and optional name lists.
function chooseColumn(title,key,src,value,empty='Choose a column'){
  const fields=heads(src),start=I.info(src,q)?.bounds.s.c||0;
  return select(title,key,[['',empty],...(value&&!fields.includes(value)?[[value,value+' · missing']]:[]),
    ...fields.map((h,i)=>[h,h+'  ('+I.columnLetter(i+start)+')'])],value||'');
}
function sheetSource(title,key,src,optional=false){
  const orig=sourceChoices(src).filter(([s])=>!I.sheet(s)),tab=I.info(src,q),groups=new Map();
  for(const t of I.books.values()){
    if(!groups.has(t.file))groups.set(t.file,[]);
    groups.get(t.file).push([t.id,t.name+' · '+t.file]);
  }
  const missing=I.sheet(src)&&!tab;
  const list=(optional?options([['','Use the people in the activity']],src):'')+
    (missing?options([[src,I.label(src)+' · attach again']],src):'')+
    [...groups].map(([file,tabs])=>'<optgroup label="'+html(file)+'">'+options(tabs,src)+'</optgroup>').join('')+
    '<optgroup label="All-Star data">'+options(orig,src)+'</optgroup>';
  return '<div class="ri-source"><div class="ri-row"><label>'+html(title)+'<select data-k="'+key+'">'+list+'</select></label>'+
    '<label class="ri-upload">'+icon('saved')+'Add workbook<input type="file" data-file="'+key+'" multiple accept=".xlsx,.xls,.xlsm,.xlsb,.csv" aria-label="Add workbook for '+html(title)+'"></label></div>'+
    (tab?.fixed?'<small>Calculated report · '+tab.rows.length+' rows</small>':tab?'<div class="ri-row ri-heading-row"><label>'+(tab.across?'Names on row':'Column headings on row')+'<input type="number" data-header="'+key+'" min="1" max="'+(tab.bounds.e.r+1)+'" value="'+tab.header+'"></label><small>'+tab.headers.length+' columns · '+html(tab.name)+'</small></div><label class="tick"><input type="checkbox" data-across="'+key+'" '+(tab.across?'checked':'')+'>Names run across one row</label>'+(tab.across?'<small>Put names across the top and metric labels down the first column.</small>':''):
      missing?'<small class="ri-error">'+(src.startsWith('worksheet:Report%20results/')?'Run this rule set in Back Office again to refresh its data.':'Attach the original file here. Your selections are saved.')+'</small>':'')+'</div>';
}
function personFields(owner,prefix=''){
  return grid(select('Identify people by',prefix+'personMode',[['name','Representative name'],['user','Username']],owner.personMode),
    chooseColumn(owner.personMode==='user'?'Username column':'Representative column',prefix+'personField',owner.source,owner.personField,'Choose a column'),
    chooseColumn('Coach column (optional)',prefix+'coachField',owner.source,owner.coachField,'No coach column'));
}
function teamSummary(){
  const f=q.teamFilter;
  if(!f)return '';
  return [f.assigned?'Only representatives with a team':'',...['teams','managers','orgs'].map((key,i)=>
    f[key]?.length?['Teams','Managers','Organizations'][i]+' · '+f[key].join(', '):'')].filter(Boolean).join(' · ');
}
function teamOptions(){
  return '<div class="ri-row">'+button('browseTeams','All-Star orgs, teams & managers')+
    (q.teamFilter?button('clearTeams','Clear selection'):'')+'</div><small>'+
    html(teamSummary()||'All people in your MyOne view. Choose All-Star orgs, teams or manager groups to narrow this study.')+'</small>';
}
async function browseTeams(){
  const ticket=++version,view=scope();
  const pause=async()=>{await yieldToBrowser();if(ticket!==version||view!==scope()||!$('#ri-form'))throw new DOMException('Cancelled','AbortError')};
  if(!q.personField&&!q.coachField)throw Error('Choose a representative, username or coach column to filter by team.');
  setBusy(true);notice('Finding orgs, teams and managers…');
  try{
    for(const src of studySheets(q))await I.prepare(src,q,pause);
    const people=await I.matching({...q,personFilter:''},pause);
    const {choices}=await I.teamScope(q,people,pause,true);
    await pause();
    const filter=q.teamFilter||{},labels={teams:'Teams and coaches',managers:'Manager groups',orgs:'All-Star orgs'};
    const chosen={};
    for(const k in choices){
      chosen[k]=new Map((filter[k]||[]).map(v=>[E.fold(v),v]));
      for(const [key,name] of chosen[k])if(!choices[k].has(key))choices[k].set(key,name);
    }
    pop('All-Star orgs, teams & managers','<p>Include anyone in a selected org, team or manager group. A name or username list narrows the selection further.</p>'+
      '<small>Research uses the activity team first, then the people sheet or All-Star roster. A consistent team in the statistics can fill a gap. Managers come from your data or saved Weekly Data Builder groups.</small>'+
      '<label class="tick"><input type="checkbox" id="ri-assigned" '+(filter.assigned?'checked':'')+'>Only representatives with a team</label>'+
      '<input type="search" id="ri-team-search" placeholder="Find an org, team, coach or manager" aria-label="Find an org, team, coach or manager">'+
      '<div id="ri-people"></div><div class="ri-row"><small id="ri-picked"></small><button type="button" id="ri-clear">Clear</button><button type="button" class="primary" id="ri-apply">Apply selection</button></div>');
    const box=$('#ri-people'),search=$('#ri-team-search'),assigned=$('#ri-assigned');
    const count=()=>{
      const n=Object.values(chosen).reduce((n,g)=>n+g.size,0);
      $('#ri-picked').textContent=n?n+' selected':assigned.checked?'All assigned teams':'All people';
    };
    function draw(){
      const term=E.fold(search.value);
      box.innerHTML=Object.entries(choices).map(([k,list])=>{
        const hits=[...list].filter(([v])=>v.includes(term)).sort((a,b)=>a[1].localeCompare(b[1]));
        return hits.length?'<h3>'+labels[k]+'</h3>'+hits.map(([key,v])=>'<label class="tick"><input type="checkbox" data-team-list="'+k+'" value="'+html(v)+'" '+(chosen[k].has(key)?'checked':'')+'>'+html(v)+'</label>').join(''):'';
      }).join('')||'<p>'+(term?'No matching teams or groups.':'No groups found. Choose a people sheet that links names or usernames to a coach or manager, or run without a team filter.')+'</p>';
      count();
    }
    box.onchange=e=>{const el=e.target,list=chosen[el.dataset.teamList];if(el.checked)list.set(E.fold(el.value),el.value);else list.delete(E.fold(el.value));count()};
    assigned.onchange=count;search.oninput=draw;
    $('#ri-clear').onclick=()=>{Object.values(chosen).forEach(g=>g.clear());assigned.checked=false;search.value='';draw()};
    $('#ri-apply').onclick=()=>{
      if(assigned.checked||Object.values(chosen).some(g=>g.size)){
        q.teamFilter={assigned:assigned.checked};
        for(const k in chosen)q.teamFilter[k]=[...chosen[k].values()];
      }else delete q.teamFilter;
      box.closest('dialog').close();edit();
    };
    draw();search.focus();notice('');
  }finally{if(ticket===version)setBusy(false)}
}
function peopleOptions(){
  const mixed=q.stats.some(s=>s.personMode!==q.personMode);
  return '<details data-fold="people" '+(q.peopleSource||mixed||q.personFilter?'open':'')+'><summary>Choose people from a sheet or list</summary>'+
    '<p>Use a roster to limit this study or to connect usernames on one sheet to names on another.</p>'+
    sheetSource('Which sheet lists the people?','peopleSource',q.peopleSource||'',true)+
    (q.peopleSource?grid(chooseColumn('Representative names','peopleName',q.peopleSource,q.peopleName,'No name column'),
      chooseColumn('Usernames','peopleUser',q.peopleSource,q.peopleUser,'No username column'),
      chooseColumn('Coach column (optional)','peopleCoach',q.peopleSource,q.peopleCoach,'No coach column'))+
      check('Only include people on this sheet','peopleOnly',q.peopleOnly!==false):'')+
    button('browsePeople','Choose people from the list')+area('Or enter names or usernames · one per line','personFilter',q.personFilter||'')+'</details>';
}
function multiFields(title,key,fields,values=[]){
  return '<details class="ri-multi" data-fold="'+key+'"><summary>'+html(title)+' <span>'+values.length+' selected</span></summary>'+
    '<input type="search" data-column-filter placeholder="Search columns" aria-label="Search columns">'+
    '<div>'+fields.map(f=>'<label class="tick"><input type="checkbox" data-list="'+key+'" value="'+html(f)+'" '+(values.includes(f)?'checked':'')+'>'+html(key==='extras'?I.label(f):f)+'</label>').join('')+'</div></details>';
}
async function browsePeople(){
  const ticket=++version,src=q.peopleSource||q.source;
  const pause=async()=>{await yieldToBrowser();if(ticket!==version||!$('#ri-form'))throw new DOMException('Cancelled','AbortError')};
  const field=q.peopleSource?q.peopleUser||q.peopleName:q.personField;
  if(!field)throw Error('Choose a person column first.');
  const owner=q.peopleSource?{source:src,personMode:q.peopleUser?'user':'name',coachField:q.peopleCoach}:q;
  const seen=new Map(),chosen=new Map(E.list(q.personFilter).map(v=>[E.fold(v),v]));
  setBusy(true);notice('Finding people…');
  try{
    if(I.sheet(src))await I.prepare(src,q,pause);
    const lookup=await I.matching({...q,personFilter:'',stats:[]},pause);
    let n=0;
    for(const row of I.rows(src)){
      if(++n%1500===0)await pause();
      const person=lookup.identify(owner,row[field],row[owner.coachField]);
      if(!person.id||person.outside||seen.has(person.id))continue;
      const value=String(row[field]).trim(),name=person.name||value;
      const label=[name,E.fold(value)!==E.fold(name)?value:'',row[owner.coachField]||person.coach].filter(Boolean).join(' · ');
      seen.set(person.id,{value,label,key:E.fold(value),search:E.fold(label)});
    }
    await pause();
    const options=[...seen.values()].sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true}));
    pop('Choose people','<p>'+html(I.label(src))+' · '+html(field)+'</p><input type="search" id="ri-person-search" placeholder="Find a name, username or coach">'+
      '<div id="ri-people"></div><div class="ri-row"><small id="ri-picked"></small><button type="button" id="ri-clear">Clear</button><button type="button" class="primary" id="ri-apply">Apply selection</button></div>');
    const box=$('#ri-people'),search=$('#ri-person-search');
    let limit=80;
    const count=()=>$('#ri-picked').textContent=chosen.size?chosen.size+' selected':'All people';
    function draw(){
      const words=E.fold(search.value).split(' '),hits=options.filter(o=>words.every(w=>o.search.includes(w)));
      box.innerHTML=hits.slice(0,limit).map(o=>'<label class="tick"><input type="checkbox" value="'+html(o.value)+'" '+(chosen.has(o.key)?'checked':'')+'>'+html(o.label)+'</label>').join('')+
        (hits.length>limit?'<button type="button">Show more</button>':!hits.length?'<p>No people found in this view.</p>':'');
      count();
    }
    box.onchange=e=>{const v=e.target.value;e.target.checked?chosen.set(E.fold(v),v):chosen.delete(E.fold(v));count()};
    box.onclick=e=>{if(e.target.matches('button')){limit+=80;draw()}};
    search.oninput=()=>{limit=80;draw()};
    $('#ri-clear').onclick=()=>{chosen.clear();draw()};
    $('#ri-apply').onclick=()=>{q.personFilter=[...chosen.values()].join('\n');box.closest('dialog').close();edit()};
    draw();search.focus();notice('');
  }finally{if(ticket===version)setBusy(false)}
}
function preparePeople(){
  for(const owner of [q,...q.stats])I.infer(owner,heads(owner.source),mapping(owner.source));
  if(q.peopleSource){
    const h=heads(q.peopleSource);
    if(h.length){
      q.peopleName??=I.find(h,'name');q.peopleUser??=I.find(h,'user');q.peopleCoach=I.coachColumn(h,q.peopleCoach,I.find(h,'coach'));
    }
  }
}
function selectSource(key,value){
  if(value!==selectedSource(key))delete q.nameDecisions;
  if(key==='peopleSource'){
    q.peopleSource=value;delete q.peopleName;delete q.peopleUser;delete q.peopleCoach;q.peopleOnly=true;
  }else if(key==='source'){
    q.source=value;delete q.reportSource;delete q.reportPercentages;q.grain='person';delete q.personField;delete q.personMode;delete q.coachField;delete q.activityDate;delete q.recordFields;
    q.roster='';q.manualGroup=false;q.manualAnchor=false;q.filters=[];q.types=[];q.field='';q.den='';q.columns=[];q.complete=false;q.keys=[q.mode==='trend'?'date':'rep'];
    if(q.stats.length&&heads(value).length&&!dateColumn(value))matchByPerson();
    if(q.phrases){
      q.phraseFields=defaultPhraseFields();
      for(const item of q.phrases)item.fields=[];
    }
    delete q.chartSeries;delete q.chartAxis;delete q.design;
  }else{
    const index=Number(key.split('.')[1]);
    q.stats[index]={source:value,name:'',field:'',calculation:'value'};
    if(q.stats.length===1&&heads(value).length&&!dateColumn(value))matchByPerson();
    delete q.design;
  }
  cache.clear();
}
function selectedSource(key){
  return key==='source'?q.source:key==='peopleSource'?q.peopleSource:q.stats[Number(key.split('.')[1])].source;
}
async function addFiles(input){
  const files=[...input.files],key=input.dataset.file,prior=selectedSource(key),study=q;
  if(!files.length)return;
  const added=[];
  setBusy(true);
  try{
    for(const f of files){
      notice('Reading '+f.name+'…');await yieldToBrowser();
      added.push(...await I.attach(f));
    }
    if(q!==study||!input.isConnected)return;
    const restoring=added.includes(prior)||[q.source,q.peopleSource,...q.stats.map(s=>s.source)].some(src=>added.includes(src));
    if(!restoring)selectSource(key,added[0]);
    cache.clear();lastKey='';edit();
    notice(added.length+' worksheets available. Choose a sheet in any source list.');
  }finally{setBusy(false);input.value=''}
}
function rememberDraft(){
  if(!q?.id)return;
  try{
    const previous=read('drafts').filter(d=>d.q.id!==q.id);
    write('drafts',[{q,at:Date.now()},...previous].slice(0,10));
    const status=$('#ri-autosaved');if(status)status.textContent='Draft saved on this device';
    if(host.querySelector('main>header .ri-locate'))notice('Draft updated. Save to update the Library.');
  }catch(_){
    try{sessionStorage.setItem(pref+'draft',JSON.stringify(q))}catch(_){}
    notice('Storage is full. Keep this study open until you can save it.');
  }
}
function drafts(){
  const items=read('drafts');
  const old=sessionStorage.getItem(pref+'draft');
  if(!items.length&&old)items.push({q:JSON.parse(old)});
  // Continue working must resume the saved chart and table, even if the
  // last automatic draft predates changes made on the results screen.
  const saved=new Map(read('items').map(x=>[x.id,x]));
  return items.map(d=>{
    const item=saved.get(d.q.id);
    return item&&(d.at||0)<=item.updated?{q:item.q,at:item.updated}:d;
  }).sort((a,b)=>b.at-a.at);
}
function draftButtons(){
  const items=drafts();
  if(!items.length)return '';
  return '<div class="ri-drafts"><strong>Continue working</strong>'+items.slice(0,1).map(d=>button('resume',d.q.title||I.label(d.q.source),'',d.q.id)).join('')+
    (items.length>1?'<details><summary>Other drafts ('+(items.length-1)+')</summary>'+items.slice(1).map(d=>button('resume',(d.q.title||I.label(d.q.source))+' · '+savedTime(d.at),'',d.q.id)).join('')+'</details>':'')+'</div>';
}
function setBusy(busy){
  const editor=$('#ri-form');
  if(editor)editor.disabled=busy;
  for(const b of host.querySelectorAll('main>header [data-act="save"],main>header [data-act="run"]'))b.disabled=busy;
  const stop=host.querySelector('[data-act="cancel"]');if(stop)stop.hidden=!busy;
}
function explain(message,counts,inspect=false){
  if(!$('#ri-form'))edit();
  const box=$('#ri-feedback');
  box.hidden=false;
  box.innerHTML='<strong>Your selections are still here</strong><p id="ri-finding">'+html(message)+'</p>'+
    (counts?'<div class="ri-trace">'+Object.entries(counts).map(([name,n])=>'<span><b>'+n.toLocaleString()+'</b> '+html(name)+'</span>').join('')+'</div>':'')+
    button('edit','Review selections')+(inspect?button('inspect','View details and exclusions'):'');
  scroller().scrollTop=0;notice('Review your selections');
}
function statForm(s,i){
  const k='stats.'+i+'.',c=isDatedStatsSource(s.source)?datedStatsConfig(s.source):null;
  const calc=s.calculation||(s.metricId?'metric':s.numerator?'ratio':'value');
  const methods=[['value','Use one column'],['ratio','Divide two columns'],...(!c?[['count','Count rows']]:[]),['metric','Choose a saved measure']];
  const formula=calc==='ratio'?grid(
    chooseColumn('Number to divide · achieved',k+'numerator',s.source,s.numerator),
    chooseColumn('Divide by · opportunities',k+'denominator',s.source,s.denominator))+
    (s.numerator&&s.denominator?'<p class="ri-formula">'+html(s.numerator)+' ÷ '+html([s.denominator].flat().join(' + '))+' × 100</p>':''):
    calc==='value'?chooseColumn('Numbers to use',k+'field',s.source,s.field):
    calc==='metric'?'<p>'+html(s.metricId?s.name:'Choose a global metric or model above.')+'</p>':'';
  return '<article><div class="ri-row"><strong data-stat-label="'+i+'">Statistic '+(i+1)+(s.name?' · '+html(s.name):'')+'</strong>'+button('removeStat',scoring()&&q.stats.length===1?'Count sessions only':'Remove','',i)+'</div>'+
    sheetSource('Where are the numbers?',k+'source',s.source)+
    statDates(s,k,c)+
    personFields(s,k)+
    grid(select('How do you get the value?',k+'calculation',methods,calc),picker(i))+formula+
    grid(input('Label on the chart',k+'name',s.name),!c&&calc==='value'?select('Multiple rows for one person',k+'aggregate',
      [['average','Take the average'],['sum','Add the values'],['latest','Use the most recent'],['min','Use the lowest'],['max','Use the highest']],s.aggregate||'average'):'')+

    '<div class="ri-row">'+check('Lower values are better',k+'lower',s.lower)+
    (calc==='ratio'&&!I.sheet(s.source)?button('saveMetric','Save as global metric','',i):'')+'</div></article>';
}
const weights=[['rep','Equal weight per representative'],['event','Every event'],['coach','Each coach equally'],['median','Median representative change'],['volume','Weight by follow-up opportunities'],['combined','Combine opportunities on each side']];
function comparisonOptions(){
  const active=q.timing==='around',undated=q.timing==='person';
  return dateMatch()+q.stats.map(statForm).join('')+button('addStat','+ Another statistic')+

    (q.stats.some(s=>!s.weekLabel||s.weekLabel==='contains')&&!undated&&q.timing!=='day'?select('Reporting week starts on','weekday',[[0,'Sunday'],[1,'Monday']],q.weekday||0):'')+
    (undated||scoring()?'':check('Compare with people without a match','controls',q.controls)+(q.controls?check('I have complete activity records for these people and dates','complete',q.complete)+'<small>Choose start and end dates. A person without matching activity needs a statistic in the reference period.</small>':''))+
    '<details data-fold="advanced"><summary>Timing and averaging options</summary>'+
    (undated?'':(scoring()?'':select('Which activity counts?','anchor',[['first','First match per person'],['last','Most recent match'],['all','Every matching session'],['weekly','One per period'],['byType','First per matched coaching type']],q.anchor))+
      (active?input('Minimum valid weeks on each side','min',q.min,'number','min="1" max="104"')+check('Include the event week in follow-up','include',q.include):
      input('Periods to shift · 0 uses the same period','offset',q.offset,'number','min="-104" max="104"')))+
    grid(select('Average across people','weight',weights,q.weight),select('Across weeks','within',[['equal','Average valid weeks'],['combined','Combine rate components']],q.within))+'</details>';
}
const scoring=()=>q.count==='phrases';
const typeCount=()=>scoring()?q.phrases.length:q.types.length;
const newPhrase=(terms='')=>({id:id(),terms,name:'',fields:[],op:'any'});
function defaultPhraseFields(){
  const h=heads(q.source);
  return [...new Set([...textFields(q.source),I.find(h,'text')].filter(k=>k&&h.includes(k)))];
}
function changeCalculation(value){
  if(value==='phrases'&&!scoring()){
    q.beforeScoring={anchor:q.anchor,timing:q.timing,controls:q.controls};
    q.phrases??=q.types.length?q.types.map(t=>({...clone(t),id:id()})):[newPhrase()];
    q.phraseFields??=defaultPhraseFields();
    q.anchor='byType';q.controls=false;
    if(q.stats.length&&!q.activityDate)matchByPerson();
    q.hideBeforeAfter??=true;
  }else if(scoring()&&value!=='phrases'){
    const old=q.beforeScoring||{};
    if(old.added&&q.stats.length===1&&!q.stats[0].field&&!q.stats[0].name&&!q.stats[0].numerator&&!q.stats[0].metricId)q.stats=[];
    q.anchor=old.anchor||'first';q.timing=old.timing||'around';q.controls=!!old.controls;
    delete q.beforeScoring;
  }
  q.count=value;
}
function phraseItem(item,i){
  const path='phrases.'+i+'.',title=E.phraseTitle(item);
  return '<details class="ri-phrase" data-fold="phrase-'+html(item.id)+'" '+(!title&&i===0?'open':'')+'>'+
    '<summary><b>'+(i+1)+'</b><span data-phrase-title="'+i+'">'+html(title||'New comparison')+'</span><small><span>Edit</span><span>Close</span></small></summary>'+
    grid(area('Phrase or phrases · one per line',path+'terms',item.terms),input('Optional title',path+'name',item.name,'text','placeholder="Use the first phrase"'))+
    '<details data-fold="phrase-options-'+html(item.id)+'"><summary>Matching options</summary>'+
    select('Match',path+'op',[['any','Any of these phrases'],['all','All of these phrases']],item.op)+
    '<div class="ri-row">'+check('Whole words',path+'whole',item.whole)+check('Case sensitive',path+'sensitive',item.sensitive)+'</div>'+
    area('Exclude rows containing',path+'exclude',item.exclude||'')+
    multiFields('Different columns for this item only',path+'fields',heads(q.source),item.fields)+
    '<small>Leave these unchecked to use the shared columns.</small></details>'+
    '<div class="ri-row">'+(i?button('phraseUp','Move up','',i):'')+(i+1<q.phrases.length?button('phraseDown','Move down','',i):'')+
    button('phraseRemove','Remove','',i)+'</div></details>';
}
function phraseForm(){
  const sets=read('phraseSets');
  return '<div class="ri-phrase-list"><strong>Phrase comparisons</strong>'+
    '<p>Each item gets its own column. Enter variations together in one item, or add another item to score it separately.</p>'+
    multiFields('Columns to search','phraseFields',heads(q.source),q.phraseFields)+
    '<small>'+html(q.phraseFields.join(' · ')||'Choose a text column above.')+'</small>'+
    q.phrases.map(phraseItem).join('')+
    '<div class="ri-row">'+button('phraseAdd','+ Add comparison','primary')+button('phrasePaste','Paste a list')+'</div>'+
    '<details data-fold="phrase-sets"><summary>Save or reuse a set</summary>'+
    '<small>Save study keeps these comparisons with this study. Save a set to use the same list in other studies on this device.</small>'+
    '<div class="ri-row"><label>Set name<input id="ri-set-name" placeholder="Appointment coaching"></label>'+button('phraseSave','Save set')+'</div>'+
    (sets.length?'<div class="ri-row"><label>Saved sets<select id="ri-set">'+options(sets.map(s=>[s.id,s.name+' ('+s.items.length+')']),'')+'</select></label>'+
      button('phraseLoad','Add set')+button('phraseDelete','Delete set')+'</div>':'')+'</details>'+
    '<small>'+(!q.stats.length?'Count matching sessions for each phrase. Add a statistic in step 3 to compare performance.':
      q.timing==='person'?'The same person’s statistic is used across all dates.':
      q.grain==='rows'?'Each matching row is scored separately.':'Each person’s first matching session sets the date for that phrase.')+'</small></div>';
}
function openPhrase(i){
  edit();
  const el=host.querySelectorAll('.ri-phrase')[i];
  if(!el)return;
  for(const item of host.querySelectorAll('.ri-phrase'))item.open=item===el;
  el.querySelector('textarea').focus({preventScroll:true});
  el.scrollIntoView({block:'nearest'});
}
function addComparisons(items){
  if(!items.length)return;
  if(q.phrases.length===1&&!q.phrases[0].terms.trim()&&!q.phrases[0].name.trim())q.phrases=[];
  const at=q.phrases.length;
  q.phrases.push(...items);openPhrase(at);
}
function pastePhrases(){
  pop('Add comparisons','<p>Paste one phrase per line. Each line becomes its own comparison.</p>'+
    '<textarea id="ri-phrase-paste" rows="8" aria-label="Phrases"></textarea><p role="alert"></p><button type="button" class="primary" id="ri-apply">Add comparisons</button>');
  const el=$('#ri-phrase-paste');el.focus();
  $('#ri-apply').onclick=()=>{
    const seen=new Set(q.phrases.map(p=>E.fold(E.phraseTitle(p))));
    const items=[];
    for(const term of E.list(el.value)){
      const key=E.fold(term);
      if(!seen.has(key)){seen.add(key);items.push(newPhrase(term))}
    }
    if(!items.length){el.nextElementSibling.textContent='Enter at least one new phrase.';return}
    el.closest('dialog').close();addComparisons(items);
  };
}
function phraseSet(action){
  const sets=read('phraseSets'),chosen=sets.find(s=>s.id===$('#ri-set')?.value);
  if(action==='phraseSave'){
    const name=$('#ri-set-name').value.trim();
    if(!name){$('#ri-set-name').focus();return notice('Enter a name for the set.')}
    E.compile({...q,filters:[]});
    const old=sets.find(s=>E.fold(s.name)===E.fold(name));
    if(old&&!confirm('Replace the saved set “'+old.name+'”?'))return;
    write('phraseSets',[{id:old?.id||id(),name,items:q.phrases,fields:q.phraseFields},...sets.filter(s=>s!==old)]);
    edit();return notice('Saved set · '+name);
  }
  if(!chosen)return;
  if(action==='phraseDelete'){
    if(confirm('Delete “'+chosen.name+'” from saved sets? Your studies keep their copies.')){
      write('phraseSets',sets.filter(s=>s!==chosen));edit();
    }
    return;
  }
  const h=heads(q.source),seen=new Set(q.phrases.map(p=>E.fold(E.phraseTitle(p))));
  const items=chosen.items.filter(p=>!seen.has(E.fold(E.phraseTitle(p))));
  if(!items.length)return notice('These comparisons are already in this study.');
  if(q.phrases.every(p=>!E.phraseTitle(p))&&chosen.fields?.length&&chosen.fields.every(f=>h.includes(f)))q.phraseFields=chosen.fields;
  addComparisons(items.map(p=>({...p,id:id(),fields:(p.fields||[]).filter(f=>h.includes(f))})));
  notice('Added '+items.length+' comparisons. Check the search columns for this source.');
}
function calculationFields(){
  if(scoring())return select('What should we calculate?','count',counts,q.count);
  return grid(select('What should we calculate?','count',counts,q.count),picker(-1))+
    (['distinct','average','sum','ratio','formula'].includes(q.count)?grid(
      chooseColumn(q.count==='ratio'?'Number to divide':'Column to use','field',q.source,q.field),
      q.count==='formula'?select('Operation','op',['+','-','*','/','% change'],q.op):'',
      ['ratio','formula'].includes(q.count)?chooseColumn(q.count==='ratio'?'Divide by':'Second column','den',q.source,q.den):''):'')+
    (q.count==='sessions'?'<small>Duplicate session IDs count once per person.</small>':'')+
    (q.count==='hits'?'<small>Choose a coaching type or enter phrases below. Each appearance counts.</small>':'')+
    '<details data-fold="sources"><summary>Search other data sources</summary>'+
    multiFields('Include columns from','extras',sourceChoices().filter(a=>a[0]!==q.source).map(a=>a[0]),q.extras)+'</details>';
}
function syncTypeDefaults(){
  if(q.types.length>1){
    if(!q.manualAnchor&&q.anchor==='first')q.anchor='byType';
    if(!q.manualGroup&&q.keys.length===1&&q.keys[0]==='rep')q.keys=['type'];
  }else{
    if(!q.types.length||!q.manualAnchor){
      if(q.anchor==='byType')q.anchor='first';
    }
    if(!q.manualGroup&&q.keys.length===1&&q.keys[0]==='type')q.keys=['rep'];
  }
}
function edit(){
  preparePeople();setupDates();choices=[];snapshot=false;
  if(!q.stats[q.focus])q.focus=0;
  if(!allowedCharts().some(([key])=>key===q.chart))q.chart='bar';
  const sideTop=host.querySelector('#ri-form .ri-side')?.scrollTop||0;
  const types=[...q.types,...read('types').filter(t=>t.source===q.source&&!q.types.some(v=>v.id===t.id))],has=q.stats.length;
  const prior=$('#ri-form')?scroller().scrollTop:0;
  const expanded=new Set([...host.querySelectorAll('details[data-fold][open]')].map(el=>el.dataset.fold));
  const filters=q.filters.map((r,i)=>'<article>'+(i?select('Combine with previous','filters.'+i+'.join',[['and','AND'],['or','OR']],r.join):'')+ruleForm(r,'filters.'+i+'.')+button('removeRule','Remove condition','',i)+'</article>').join('');
  const coverage=!has&&q.count==='sessions'?select('Include reps with no matching sessions','roster',[['','Activity source only'],...['weeklyRetail','weeklyReferral'].filter(s=>heads(s).length).map(s=>[s,'Use eligible reps in '+I.label(s)])],q.roster||'')+
    (q.roster?check('All coaching records for these dates are available','complete',q.complete):''):'';
  frame('<div id="ri-feedback" role="alert" hidden></div><fieldset id="ri-form"><div class="ri-layout"><div>'+
    '<div class="ri-builder-title"><small>RESEARCH &nbsp; / &nbsp; BUILD A STUDY</small><h1>'+html(modes.find(a=>a[0]===q.mode)?.[1]||'New study')+'</h1></div>'+
    section(1,'Where does the data come from?',sheetSource('Activity source or worksheet','source',q.source)+
      '<small>Use All-Star data or add Excel and CSV files. Every worksheet becomes a source for this session.</small>'+
      (!heads(q.source).length&&!I.sheet(q.source)?button('upload','Open Update Data'):'')+
      personFields(q)+chooseRows()+teamOptions()+peopleOptions()+window.ResearchNameReview.options(q))+
    section(2,'What should count?',calculationFields()+
      activityDates()+(scoring()?phraseForm():'')+
      (!scoring()&&types.length?'<strong>Match any selected coaching type</strong><div class="ri-row">'+types.map(t=>check(t.name,'type.'+t.id,q.types.some(r=>r.id===t.id))).join('')+'</div>':'')+
      (!scoring()&&q.types.length>1?'<p class="ri-type-note">'+q.types.length+' coaching types selected. '+(has&&q.anchor==='byType'&&q.grain!=='rows'?'Each type uses its first match per person. ':'')+'A session can appear in more than one type. '+(q.keys.includes('type')?'':button('splitTypes','Compare by type'))+'</p>':'')+
      filters+button('rule',scoring()?'+ Filter source rows':'+ Filter rows or phrases')+(scoring()?'':button('newType','+ Coaching type'))+coverage)+
    section(3,scoring()?'Which statistic should each phrase score?':'Compare with another statistic',has?comparisonOptions():'<p>Optional. Connect another worksheet by person, date or reporting week.</p>'+button('addStat',scoring()?'+ Add statistic':'+ Add comparison'))+
    '</div><section class="ri-side ri-step"><small>YOUR REPORT</small>'+input('Study name','title',q.title)+breakdown()+(phraseGrid()?phraseSettings():'')+resultFilters()+
      select('Display','display',displayModes,q.display)+(hasPlot()?select('Chart','chart',allowedCharts(),q.chart)+
      '<div id="ri-chart-fields">'+chartGuide()+'</div>'+
      (q.chart==='heat'?'':'<details data-fold="axes" '+(['line','multi-line','area','combo'].includes(q.chart)?'open':'')+'><summary>Change chart fields</summary>'+chartFields()+
      (q.stats.length>1?select('Y axis · statistic','focus',q.stats.map((s,i)=>[i,s.name||'Statistic '+(i+1)]),q.focus):'<small>Change the value in the calculation or comparison step.</small>')+'</details>'):'')+
      '<details data-fold="method"><summary>How this is calculated</summary><p id="ri-summary">'+html(description())+'</p></details>'+button('run','Run research','primary')+button('save','Save study')+
      '<small id="ri-autosaved"></small><details data-fold="folder"><summary>Library folder</summary>'+input('Folder','folder',q.folder)+'</details></section></div></fieldset>',
    '<button type="button" data-act="cancel" hidden>Cancel</button>'+button('save','Save')+button('run','Run research','primary'));
  for(const el of host.querySelectorAll('details[data-fold]'))if(expanded.has(el.dataset.fold))el.open=true;
  scroller().scrollTop=prior;host.querySelector('#ri-form .ri-side').scrollTop=sideTop;
  rememberDraft();
}
function studySheets(x){
  return new Set([x.source,x.peopleSource,...x.stats.map(s=>s.source),...(x.variableFilters||[]).map(f=>f.source)].filter(I.sheet));
}
function signature(x){
  const deps=[...new Set([x.source,...x.stats.map(s=>s.source),x.roster,x.peopleSource,...(x.variableFilters||[]).map(f=>f.source)].filter(Boolean))];
  return researchHashText(JSON.stringify([scope(),state.versions?.data,state.versions?.aliases,state.versions?.teams,
    deps.map(s=>[s,I.sheet(s)?I.info(s,x)?.revision:state.sourceMeta[s]?.sourceVersion,I.sheet(s)?I.info(s,x)?.headers:heads(s),I.sheet(s)?null:mapping(s),isDatedStatsSource(s)?datedStatsConfig(s):null]),
    state.orgs?.map(o=>[o.name,o.coachNames]),state.researchGroups?.map(g=>[g.name,g.repNames]),
    x.stats.map(m=>state.metrics.find(v=>v.id===m.metricId)),window.CoachToolsStatsDirectory?.snapshot().revision]));
}
const viewKeys=['manualGroup','showVolume','hideBeforeAfter','openPhrases','valueFilters','variableFilters','matchAny','hideEmptyReps','hideEmptyCoaches','keys','display','chart','focus','weight','columns','chartAxis','chartSeries','chartViews','design','recordFields','compact','precision','totals','wrap','hidePct'];
function calculation(x){
  const {title,folder,id,extras,...rest}=x;
  for(const key of viewKeys)delete rest[key];
  if(x.variableFilters?.length)rest.variableKeys=x.variableFilters.map(E.variableKey);
  return JSON.stringify(rest);
}
function keyOf(x){return calculation(x)+signature(x)}
const day=v=>{const t=D.day(v);return finite(t)?t:v?D.day(parseDateOnly(v)):NaN};
function number(v){return D.cell(v,{kind:'number',nonnegative:false}).value}
function numeric(r,cfg){
  const n=cfg?.fields[q.field]?D.cell(r[q.field],cfg.fields[q.field]).value:number(r[q.field]),d=number(r[q.den]);
  if(q.count!=='formula')return n;
  if(!finite(n)||!finite(d))return null;
  return q.op==='+'?n+d:q.op==='-'?n-d:q.op==='*'?n*d:q.op==='/'?(d?n/d:null):d?(n-d)/d*100:null;
}
function identityResolver(owner,dateField,people){
  const managerField=I.exact(heads(owner.source),['Manager','Manager Name']);
  return r=>{
    const name=owner.personField?r[owner.personField]:r._rep||'',team=owner.coachField?r[owner.coachField]:'';
    const entry=people.identify(owner,name,team);
    return {id:entry.id,rep:entry.name||name,reason:entry.reason,outside:entry.outside,coach:team||entry.coach||'',
      manager:r[managerField]||entry.manager||'',t:dateField?day(r[dateField]):NaN};
  };
}
// Resolve transfers before team filters or phrase matching. Keep raw rows and
// performance-week assignments intact for drill-down and historical breakdowns.
async function latestMembership(people,pause){
  const base=await I.teamScope(q,people,pause),latest=new Map(),scanned=new Set();
  for(const owner of [...q.stats,q]){
    const field=owner===q?q.activityDate:owner.dateColumn;
    if(!owner.personField||!owner.coachField)continue;
    const key=JSON.stringify([owner.source,owner.personField,owner.personMode,owner.coachField,field]);
    if(scanned.has(key))continue;
    scanned.add(key);
    const identify=identityResolver(owner,field,people);
    let i=0;
    for(const row of I.rows(owner.source)){
      if(++i%2000===0)await pause();
      if(owner===q&&q.grain==='one'&&(row._riRow??i)!==Number(q.oneRow))continue;
      const coach=String(row[owner.coachField]??'').trim();
      if(!coach||['unassigned','n/a'].includes(E.fold(coach)))continue;
      const e=identify(row);
      if(!e.id||e.outside||q.end&&finite(e.t)&&E.date(e.t)>q.end)continue;
      // Last source row wins ties. Dated rows outrank undated assignments.
      const time=finite(e.t)?e.t:-Infinity,prior=latest.get(e.id);
      if(!prior||time>=prior.time)latest.set(e.id,{coach,manager:e.manager,time});
    }
  }
  const current=p=>latest.has(p.id)?{...p,...latest.get(p.id)}:p;
  return {...base,assign:p=>base.assign(current(p)),teamFor:p=>base.teamFor(current(p))};
}
function allDatesIndex(points){
  const people=new Map();
  for(const p of points){
    if(!people.has(p.id))people.set(p.id,[]);
    people.get(p.id).push(p);
  }
  return {people,size:E.DAY};
}
function reportingWeek(t){return t-((new Date(t).getUTCDay()-Number(q.weekday||0)+7)%7)*E.DAY}
async function datedObservations(s,direct,people,stop){
  const src=s.source,original=datedStatsConfig(src);
  const calendar=direct?{reviewed:false,frequency:'observation'}:{reviewed:true,frequency:'week',label:s.weekLabel,offsetDays:Number(s.offsetDays)};
  const sameCalendar=direct||original.calendar.reviewed&&original.calendar.frequency==='week'&&original.calendar.label===s.weekLabel&&
    (s.weekLabel!=='publication'||Number(original.calendar.offsetDays)===calendar.offsetDays);
  const progress=()=>notice('Preparing '+I.label(src)+'…');
  let pack;
  const resolve=value=>people.identify(s,value);
  if(original.dateField===s.dateColumn&&sameCalendar&&!people.restricted&&s.personMode==='name'&&original.repField===s.personField&&original.coachField===s.coachField){
    pack=await datedStatsResearchCategory(src,direct,stop,progress);
  }else{
    // Use the same deduplication, unit handling and identities on scoped rows.
    const coaches=new Map();
    pack=await D.categorizeAsync(getRowsRaw(src),{...original,repField:s.personField,coachField:s.coachField,dateField:s.dateColumn,calendar},{
      headers:heads(src),fileName:state.data[src].fileName,resolveIdentity:resolve,
      resolveCoach:raw=>{if(!coaches.has(raw))coaches.set(raw,datedStatsResolveCoach(raw));return coaches.get(raw)},
      yield:yieldToBrowser,cancelled:stop,progress
    });
  }
  return pack;
}
// Read the variable source independently of activity dates, phrases and groupings.
// Group identical mappings so several conditions only scan the source once.
async function calculateVariables(people,membership,events,pause,stop){
  const values=new Map(),sources=new Map(),activityTeams=new Map();
  if(q.variableFilters.some(f=>f.level==='coach'))for(const e of events){
    if(!e.id||!e.coach)continue;
    if(!activityTeams.has(e.id))activityTeams.set(e.id,e.coach);
    else if(E.fold(activityTeams.get(e.id))!==E.fold(e.coach))activityTeams.set(e.id,'');
  }
  for(const f of q.variableFilters){
    const key=JSON.stringify([f.source,f.personMode,f.personField,f.coachField,f.dateColumn]);
    if(!sources.has(key))sources.set(key,new Map());
    sources.get(key).set(E.variableKey(f),f);
  }
  for(const group of sources.values()){
    const rules=[...group.values()].map(f=>({f,acc:E.variableAccumulator(f)}));
    const {f}=rules[0],src=f.source,weekly=isDatedStatsSource(src),byCoach=rules.some(x=>x.f.level==='coach');
    notice('Checking variable filters in '+I.label(src)+'…');await pause();
    let i=0;
    function collect(e,row){
      if(e.outside||membership.excluded.has(e.id)||!e.id&&(f.personField||!e.coach))return;
      if(byCoach){
        // Use the same assignment as the activity and team filters.
        e.coach=membership.teamFor(e)||activityTeams.get(e.id)||'';
      }
      for(const {f,acc} of rules)acc.add(e,weekly?row[f.field]?.value:E.numericValue(row[f.field]));
    }
    if(weekly){
      const mapped=f.dateColumn?f:{...f,dateColumn:dateColumn(src)};
      const pack=await datedObservations(mapped,true,people,stop);
      for(const o of pack.observations){
        if(++i%2000===0)await pause();
        if(!o.conflict)collect({id:o.repId,coach:o.coach,manager:o.manager,t:o.period.startMs},o.values);
      }
    }else{
      const identity=identityResolver(f,f.dateColumn,people);
      for(const row of I.rows(src)){
        if(++i%1500===0)await pause();
        collect(identity(row),row);
      }
    }
    for(const {f,acc} of rules)values.set(E.variableKey(f),acc.finish());
  }
  return values;
}
async function performanceIndex(s,pause,stop,people){
  const src=s.source,field=s.field;
  // Weekly sources still use their own calendar to identify observations.
  // Person-only comparisons never match those dates to the activity.
  if(q.timing==='person'&&isDatedStatsSource(src)&&!heads(src).includes(s.dateColumn))s={...s,dateColumn:dateColumn(src)};
  const weekly=isDatedStatsSource(src)&&!!s.dateColumn;
  const global=s.metricId?state.metrics.find(m=>m.id===s.metricId):null;
  if(s.metricId&&!global)throw Error('This metric is no longer available. Select another.');
  const m=global||s;
  if(!heads(src).length)throw Error('Upload '+I.label(src)+' in Update Data.');
  if(s.custom&&(!s.numerator||!s.denominator))throw Error('Choose both columns to calculate the rate.');
  if(!s.name||(!field&&!s.numerator&&!global&&s.calculation!=='count'))throw Error('Choose a statistic or finish your custom rate.');
  const points=[];
  if(weekly){
    const direct=['day','person'].includes(q.timing)||s.weekLabel==='contains';
    const pack=await datedObservations(s,direct,people,stop),resolve=value=>people.identify(s,value);
    const metric=D.normalizeMetric(m),spec=ResearchDig.inputSpec(metric),extras=heads(src).filter(h=>!pack.config.fields[h]);
    const labels=new Map(),cfg=pack.config;
    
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
      points.push({id:o.repId,rep:o.rep,t:direct&&!['day','person'].includes(q.timing)?reportingWeek(o.period.startMs):o.period.startMs,coach:o.coach,manager:o.manager,value:v.value,n:v.numerator,d:v.denominator,reason:v.reason,
        inputs:{spec,rows:[[o.provenance?.row,o.provenance?.sourceDate??o.period.start,...spec.names.map(k=>o.values[k]?.raw??o.values[k]?.value)]]},
        raw:{...labels.get(o.repId+'|'+o.period.key),...Object.fromEntries(Object.entries(o.values).map(([k,c])=>[k,c.value]))}});
      if(points.length%1500===0)await pause();
    }
  }else{
    const identity=identityResolver(s,s.dateColumn,people),parts=new Map(),undated=q.timing==='person';
    const spec=ResearchDig.inputSpec(m);
    let n=0;for(const r of I.rows(src)){
      if(++n%1500===0)await pause();
      const e=identity(r);if(e.outside||!e.id||(!undated||s.aggregate==='latest')&&!finite(e.t))continue;
      const instant=e.t;
      if(undated)e.t=null;
      if(!undated&&q.timing!=='day'){
        e.t=s.weekLabel==='ending'?e.t-6*E.DAY:s.weekLabel==='beginning'?e.t:
          s.weekLabel==='publication'?e.t+Number(s.offsetDays)*E.DAY:reportingWeek(e.t);
      }
      const key=e.id+'|'+e.t;
      if(!parts.has(key))parts.set(key,{...e,raw:r,records:[],latest:-Infinity,inputs:{spec,rows:[]}});
      const part=parts.get(key);
      if(s.aggregate==='latest'&&instant>=part.latest){part.latest=instant;part.raw=r;part.inputs.latest=part.inputs.rows.length}
      part.records.push(r);
      // Keep only the selected inputs before per-person/period aggregation.
      part.inputs.rows.push([r._riRow??r._dsRow??n,E.date(instant),...spec.names.map(k=>r[k])]);
    }
    for(const p of parts.values()){
      const records=p.records;delete p.records;delete p.latest;
      if(s.calculation==='count')p.value=records.length;
      else if(global){
        const v=evaluateMetric(global,records,src,[]);p.value=finite(v)?v:null;
      }else if(m.numerator&&m.denominator){
        const a=records.map(r=>({n:number(r[m.numerator]),d:number(r[m.denominator])})).filter(x=>finite(x.n)&&x.d>0);
        p.n=a.reduce((v,r)=>v+r.n,0);p.d=a.reduce((v,r)=>v+r.d,0);p.value=E.rate(a);
      }else{
        const values=records.map(r=>number(r[field])).filter(finite);
        p.value=!values.length?null:s.aggregate==='latest'?number(p.raw[field]):s.aggregate==='sum'?values.reduce((a,b)=>a+b,0):
          s.aggregate==='min'?values.reduce((a,b)=>Math.min(a,b)):s.aggregate==='max'?values.reduce((a,b)=>Math.max(a,b)):E.mean(values);
      }
      points.push(p);if(points.length%1000===0)await pause();
    }
  }
  if(!points.length)throw Error('No usable rows in '+I.label(src)+'. Check the person column, the people list and the statistic date. For a sheet without dates, choose Same person.');
  if(!points.some(p=>finite(p.value)))throw Error('No numeric values for '+s.name+' in '+I.label(src)+'. Check the selected columns and any zero denominators.');
  if(q.timing==='person')return allDatesIndex(points);
  return E.index(points,q.timing==='day'?E.DAY:E.WEEK,q.weekday);
}

async function run(){
  const ticket=++version,view=scope(),stop=()=>ticket!==version||view!==scope()||!modal.classList.contains('open');
  const pause=async()=>{await yieldToBrowser();if(stop())throw new DOMException('Cancelled','AbortError')};
  if(!$('#ri-form'))edit();
  preparePeople();setupDates();rememberDraft();let token=keyOf(q);
  if(result&&!snapshot&&lastKey===token)return present();
  setBusy(true);$('#ri-feedback').hidden=true;notice('Checking your data…');
  const counts={},unavailable=new Map(),dataNotes=[];
  try{
    await pause();
    const h=heads(q.source),comp=q.stats.length>0;
    for(const src of studySheets(q)){
      notice('Reading '+I.label(src)+'…');
      try{await I.prepare(src,q,pause)}catch(error){
        if(error.name==='AbortError'||src===q.source||src===q.peopleSource||!q.stats.some(s=>s.source===src))throw error;
        for(const s of q.stats)if(s.source===src)unavailable.set(s,error.message);
      }
    }
    for(const f of q.variableFilters||[])validateVariable(f);
    for(const owner of [q,...q.stats]){
      const cols=heads(owner.source);
      if((owner.personField||comp||q.peopleSource||q.personFilter||q.roster||q.teamFilter&&!q.coachField||q.variableFilters?.some(f=>f.level==='rep')||q.count==='people')&&!cols.includes(owner.personField))
      {
        const problem='Choose the '+(owner.personMode==='user'?'username':'representative')+' column in '+I.label(owner.source)+'.';
        if(owner===q)throw Error(problem);
        unavailable.set(owner,problem);
      }
    }
    if(q.peopleSource&&[q.peopleName,q.peopleUser].some(f=>f&&!heads(q.peopleSource).includes(f)))throw Error('Review the columns on the people sheet.');
    const people=await I.matching(q,pause);
    if(comp&&!scoring()&&q.anchor==='byType'&&!q.types.length)throw Error('Choose at least one coaching type.');
    if(q.keys.some(k=>!dimensions().some(a=>a[0]===k)))throw Error('A breakdown column is missing. Choose another grouping.');
    if(!h.length)throw Error('Upload '+I.label(q.source)+' in Update Data.');
    if(q.start&&q.end&&q.end<q.start)throw Error('End date must follow the start date.');
    if(q.before<1||q.after<1||q.min<1||q.min>Math.min(q.before,q.after)||[q.before,q.after,q.min,q.offset].some(n=>!Number.isInteger(n)||Math.abs(n)>104))throw Error('Choose whole periods up to 104. The minimum must fit both windows.');
    if(['distinct','average','sum','formula','ratio'].includes(q.count)&&(!h.includes(q.field)||['formula','ratio'].includes(q.count)&&!h.includes(q.den)))throw Error('Choose the columns required for this calculation.');
    if(q.count==='hits'&&![...q.filters,...q.types].some(f=>['any','all'].includes(f.op)))throw Error('Add a phrase condition or coaching type to count occurrences.');
    if(q.stats.length&&(q.within==='combined'||['combined','volume'].includes(q.weight))&&q.stats.some(s=>!s.denominator))throw Error('Opportunity weighting requires a rate with both components for every statistic.');
    for(const r of [...E.phraseRules(q),...q.filters])if(r.fields.some(f=>!h.includes(f)))throw Error('Review missing search columns for '+(r.name||'your condition'));
    if(!scoring()&&q.types.some(t=>t.source!==q.source))throw Error('Please review the selected coaching types for this source.');
    const match=E.compile(q),events=[],seen=new Set(),conflicts=new Map(),staff=new Map();
    const coverage=!comp&&q.count==='sessions'&&q.roster&&q.grain!=='one';
    let exceptions=[];
    const idField=I.exact(h,['Coaching ID','Session ID','Evaluation ID','Event ID','Record ID','ID']);
    const staffField=I.exact(h,['Employee ID','Associate ID','Representative ID','Agent ID','Rep ID']);
    const config=isDatedStatsSource(q.source)?datedStatsConfig(q.source):null;
    const identity=identityResolver(q,q.activityDate,people),records=I.rows(q.source),dateNeeded=!!(comp&&q.timing!=='person'||q.start||q.end||['last','days','weeks'].includes(q.count));
    if(dateNeeded&&!h.includes(q.activityDate))throw Error('Choose the '+(q.source==='documented_coaching'?'coaching':'activity')+' date column for '+I.label(q.source)+' in step 2.');
    for(const s of q.stats)if((q.timing!=='person'||s.aggregate==='latest')&&!heads(s.source).includes(s.dateColumn))
      unavailable.set(s,'No usable date field in '+I.label(s.source)+'. Same person can use undated sources.');
    if(!records.length)throw Error('No rows in the selected data view.');
    if(q.grain==='one'&&(!Number.isInteger(q.oneRow)||q.oneRow<1))throw Error('Select a row number.');
    await window.ResearchNameReview.apply(q,people,host,view,pause,stop,notice);
    if(stop())return;
    token=keyOf(q);rememberDraft();
    notice('Checking the most recent coach for each representative…');
    const membership=await latestMembership(people,pause);
    const decisions=q.nameDecisions?.pairs;
    if(decisions?.length)counts['approved name differences']=decisions.filter(p=>p[1]).length;
    const groups=new Map();
    for(const x of state.researchGroups||[])for(const n of x.repNames||[]){
      const k=E.fold(n);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(x.name);
    }
    let i=0,unknown=0,duplicates=0;
    Object.assign(counts,{'source rows':records.length,'rows for selected people':0,'in date range':0,'matched activity':0});
    for(const r of records){
      if(++i%1500===0){notice('Checking activity '+i.toLocaleString()+' / '+records.length.toLocaleString());await pause()}
      if(!r||typeof r!=='object'){unknown++;continue}
      const rowNumber=r._riRow??i;
      if(q.grain==='one'&&rowNumber!==Number(q.oneRow))continue;
      const e=identity(r),d=E.date(e.t),staffId=staffField&&String(r[staffField]??'').trim();
      if(e.outside)continue;
      const assignment=membership.assign(e);
      if(!assignment)continue;
      e.coach=assignment.coach;e.manager=assignment.manager;
      if((q.personField||comp||people.restricted)&&!e.id){
        exceptions.push([e.rep,d,I.label(q.source),e.reason||'Missing identity']);unknown++;continue;
      }
      counts['rows for selected people']++;
      if(dateNeeded&&!d){exceptions.push([e.rep,'',I.label(q.source),'Missing activity date']);unknown++;continue}
      if(q.start&&d<q.start||q.end&&d>q.end)continue;
      counts['in date range']++;
      if(staffId&&e.id&&(comp||coverage)){
        if(staff.has(e.id)&&staff.get(e.id)!==staffId)conflicts.set(e.id,e.rep);
        staff.set(e.id,staffId);
      }
      if(q.count==='sessions'&&q.grain!=='rows'){
        const key=JSON.stringify([e.id,idField&&String(r[idField]??'').trim()||h.map(k=>r[k])]);
        if(seen.has(key)){duplicates++;continue}seen.add(key);
      }
      const matched=match(r);
      if(matched&&scoring()&&q.grain!=='rows'){
        const session=idField&&String(r[idField]??'').trim()||h.map(k=>r[k]);
        const key=JSON.stringify([e.id,session]);
        matched.matches=matched.matches.filter(hit=>{
          const token=key+'|'+hit.name;
          if(seen.has(token))return false;
          seen.add(token);return true;
        });
        if(!matched.matches.length){duplicates++;continue}
        matched.types=matched.matches.map(hit=>hit.name);
        matched.hits=[...new Set(matched.matches.flatMap(hit=>hit.hits))];
      }
      if(matched)counts['matched activity']++;
      if((comp||scoring())&&!matched)continue;
      events.push({...e,rowNumber,raw:r,match:matched,org:assignment.org,groups:groups.get(E.fold(e.rep)),
        numeric:numeric(r,config),n:number(r[q.field]),d:number(r[q.den])});
    }
    if(conflicts.size){
      counts['names excluded for multiple staff IDs']=conflicts.size;
      const skipped=[];
      for(const name of conflicts.values())skipped.push([name,'',I.label(q.source),'Multiple values in '+staffField+' for this name. Check the representative mapping.']);
      const hadMatches=events.length>0;
      let end=0;
      for(const e of events)if(!conflicts.has(e.id))events[end++]=e;
      events.length=end;
      counts['matched activity']=events.reduce((n,e)=>n+Number(!!e.match),0);
      if(comp&&hadMatches&&!end){
        // No defensible comparison remains if every matched identity was ambiguous.
        throw Error('All matching activity has conflicting '+staffField+' values. Review '+skipped.slice(0,5).map(r=>r[0]).join(', ')+'. Choose a unique representative identifier in both sources.');
      }
      exceptions=skipped.concat(exceptions);
    }
    const skipControl=!!(q.controls&&comp&&unknown);
    if(skipControl)dataNotes.push('Uncoached comparison omitted because '+unknown+' activity rows lack a date or identity. Matched activity remains available.');
    if(!counts['rows for selected people'])throw Error(q.grain==='one'?'No usable data on row '+q.oneRow+'. Choose a data row below the headings.':people.ambiguous?'The people sheet links a username or name to different people. Resolve the conflicting entries and run again.':membership.active?'No rows matched these All-Star orgs, teams or managers. Check the assigned coaches or clear the selection.':'No people matched. Check the person columns, selected list and current MyOne view.');
    if(!counts['in date range'])throw Error('No activities fall in the selected dates. Check the date column or clear the From and Through dates.');
    if(!counts['matched activity']&&(comp||scoring()))throw Error('No activity matched the selected phrases or coaching types. Check which columns you are searching or remove a filter.');
    if(coverage){
      if(q.personMode==='user'&&!(q.peopleUser&&q.peopleName))throw Error('Choose a people sheet linking usernames to names for weekly roster coverage.');
      if(!q.complete||unknown||!q.start||!q.end)throw Error('Confirm complete activity, dates and unambiguous identities before reporting coverage.');
      const cal=datedStatsConfig(q.roster).calendar;
      if(!cal.reviewed||cal.frequency!=='week')throw Error('Review the reporting calendar of the roster source first.');
      const eligible=new Map(),pack=await datedStatsResearchCategory(q.roster,false,stop,()=>{});
      for(const o of pack.observations)if(!o.conflict&&o.period.end>=q.start&&o.period.start<=q.end){
        const entry=people.identify({source:q.roster,personMode:'name'},o.rep,o.coach);
        if(entry.id&&!conflicts.has(entry.id)&&(!eligible.has(entry.id)||eligible.get(entry.id).period.start<o.period.start))eligible.set(entry.id,o);
      }
      const seenReps=new Set();let end=0;
      for(const e of events)if(eligible.has(e.id)){seenReps.add(e.id);events[end++]=e}
      events.length=end;
      for(const [key,o] of eligible)if(!seenReps.has(key)){
        const assignment=membership.assign({id:key,coach:o.coach,manager:o.manager});
        if(assignment)events.push({id:key,rep:o.rep,...assignment,match:null,raw:{},t:null});
      }
    }
    const series=[];
    for(const s of q.stats){
      notice('Preparing '+s.name+'…');await pause();
      const key=JSON.stringify([s,signature(q),q.timing,q.weekday,q.personMode,q.stats[0]?.source,q.peopleSource,q.peopleName,q.peopleUser,q.peopleCoach,q.peopleOnly,q.personFilter,q.sheetRows,q.across,q.maxDifference,q.nameDecisions]);
      if(!cache.has(key)&&!unavailable.has(s)){
        try{
          const data=await performanceIndex(s,pause,stop,people);await pause();
          if(cache.size>=4)cache.delete(cache.keys().next().value);cache.set(key,data);
        }catch(error){
          if(error.name==='AbortError'||stop())throw error;
          unavailable.set(s,error.message);
        }
      }
      if(unavailable.has(s)){
        dataNotes.push((s.name||I.label(s.source))+' skipped. '+unavailable.get(s));
        series.push({first:(3+Number(q.weekday||0))*E.DAY,size:q.timing==='day'?E.DAY:E.WEEK,people:new Map(),missing:true});
      }else{
        const data=cache.get(key);series.push(data);
        if(data.normalized)dataNotes.push((s.name||I.label(s.source))+' included dates on different weekdays. Aligned to the selected reporting week.');
      }
    }
    notice('Matching representatives and periods…');await pause();
    membership.excluded=conflicts;
    const out=await E.analyze(skipControl?{...q,controls:false}:q,events,series,pause,p=>conflicts.has(p.id)?null:membership.assign(p));
    if(q.variableFilters?.length)out.variableValues=await calculateVariables(people,membership,events,pause,stop);
    if(stop()||token!==keyOf(q))throw Error('The selection or data changed. Run again.');
    out.excluded=exceptions.concat(out.excluded);
    result={...out,dataNotes,staffConflicts:conflicts.size,duplicates,scope:view,stamp:signature(q),at:new Date().toISOString()};
    snapshot=false;lastKey=token;search='';page=0;collapsed.clear();sortBy=-1;
    if(comp&&!out.anchors.some(e=>e.w.some(w=>!w.issue))){
      const matched=out.anchors.filter(e=>e.w.some(w=>w.issue!=='No matching performance history')).length;
      counts['matched to statistics']=matched;
      const reason=!matched?'No matching names or usernames in the statistics. Check both person columns or choose a people sheet.':
        q.timing==='around'?'Check for valid weeks before and after the activity or lower the minimum weeks.':
        q.timing==='day'?'No statistic on the exact activity date. For weekly data, try Same reporting week.':
        'Check the statistic dates, reporting week and selected columns.';
      lastKey='';return explain('0 representatives with valid data. '+[...dataNotes,reason].join(' '),counts,true);
    }
    if(series[q.focus||0]?.missing&&series.some(s=>!s.missing))q.focus=series.findIndex(s=>!s.missing);
    present();
   }catch(e){if(ticket===version){lastKey='';if(e.name==='AbortError')notice('Returned to your study without changing matches.');else explain(e.message,counts)}}
  finally{if(ticket===version)setBusy(false)}
}
const fmt=(v,u='',delta=false,precision=2)=>finite(v)?(delta&&v>0?'+':'')+v.toLocaleString(undefined,{maximumFractionDigits:precision})+u:'—';
const unit=(i,change=false)=>q.stats[i]?.kind==='percentage'?(change?' pp':'%'):'';
const around=()=>q.stats.length&&q.timing==='around';
const phraseGrid=()=>scoring()&&!q.keys.includes('type');
const phraseCounts=()=>scoring()&&!q.stats.length;
const phraseColumns=()=>phraseCounts()?['Sessions']:around()?['Change','Before','After','Sessions','Valid reps']:['Value','Sessions','Valid reps'];
const phraseCache=new WeakMap();
function phraseValues(r){
  const index=Number(q.focus||0);
  let entry=phraseCache.get(r);
  if(!entry||entry.index!==index||entry.weight!==q.weight){
    const values=[r.path.join(' / ')];
    if(phraseCounts()){
      const totals=new Map();
      for(const e of r.part)for(const name of e.match?.types||[])totals.set(name,(totals.get(name)||0)+1);
      for(const item of q.phrases)values.push(totals.get(E.phraseTitle(item))||0);
    }else{
      for(const s of E.phraseScores(r.part,q,index,r.volumePart))values.push(...(around()?[s.value,s.b,s.y,s.sessions,s.n]:[s.value,s.sessions,s.n]));
    }
    entry={index,weight:q.weight,values};phraseCache.set(r,entry);
  }
  return entry.values;
}
function phraseSettings(){
  return '<div class="ri-row ri-phrase-settings">'+
    check('Show phrase totals','totals',q.totals)+
    (!phraseCounts()?check('Show volume','showVolume',q.showVolume):'')+
    (phraseGrid()&&around()?check('Hide before and after','hideBeforeAfter',q.hideBeforeAfter):'')+'</div>';
}
function phraseTotal(){
  const overall=resultTable(['overall'],false,q.showVolume)[0],term=E.fold(search);
  if(!term)return overall;
  // The search can match both a parent and its children. Count their shared
  // observations once across all pages, independent of which rows are folded.
  const part=new Set(),volume=rows[0]?.volumePart?new Set():null;
  for(const r of rows){
    if(q.display==='ranked'&&r.depth!==q.keys.length-1)continue;
    if(!E.fold(r.path.join(' / ')).includes(term))continue;
    for(const event of r.part)part.add(event);
    if(volume)for(const event of r.volumePart)volume.add(event);
  }
  return {path:['Overall'],part:[...part],volumePart:volume?[...volume]:undefined};
}
function drawPhraseTable(el,ranked){
  const focus=Number(q.focus||0),stat=q.stats[focus];
  const group=Object.fromEntries(dimensions())[q.keys[0]]||'Group';
  const visible=[],header=[],stride=phraseColumns().length,paired=around();
  const metric=phraseCounts()?'Sessions':paired?'Change':'Value';
  for(const [i,item] of q.phrases.entries()){
    const base=1+i*stride,open=paired&&(!q.hideBeforeAfter||q.openPhrases?.includes(item.id)),title=E.phraseTitle(item);
    const toggle=!paired?'<strong>'+html(title)+'</strong>':'<button type="button" data-act="togglePhrase" data-i="'+i+'" aria-expanded="'+!!open+'" title="'+html((open?'Hide':'Show')+' before and after for '+title)+'">'+html(title)+' '+(open?'−':'+')+'</button>';
    visible.push(base);
    header.push('<th scope="col" class="ri-phrase-head">'+toggle+'<small><button type="button" data-act="sort" data-i="'+base+'" aria-label="Sort by '+html(title)+' '+metric.toLowerCase()+'">'+metric+' '+(sortBy===base?(ascending?'↑':'↓'):'↕')+'</button></small></th>');
    if(open){
      visible.push(base+1,base+2);
      header.push('<th class="ri-side-value">'+button('sort','Before','',base+1)+'</th>','<th class="ri-side-value">'+button('sort','After','',base+2)+'</th>');
    }
    if(q.showVolume&&!phraseCounts()){
      const col=base+stride-2;
      visible.push(col);
      header.push('<th scope="col" class="ri-volume"><button type="button" data-act="sort" data-i="'+col+'" aria-label="Sort by '+html(title)+' volume">Volume '+(sortBy===col?(ascending?'↑':'↓'):'↕')+'</button></th>');
    }
  }
  function values(v,total=false,row='all'){
    function digVolume(value,i){
      if(!value)return fmt(value);
      const label='Dig into '+E.phraseTitle(q.phrases[i]);
      return '<button type="button" class="ri-dig-volume" data-act="dig" data-i="'+row+':'+i+'" title="'+html(label)+'" aria-label="'+html(label)+' · '+fmt(value)+'">'+fmt(value)+'</button>';
    }
    return visible.map(j=>{
      if(phraseCounts())return '<td class="ri-change">'+digVolume(v[j],j-1)+'</td>';
      const offset=(j-1)%stride,base=j-offset,i=(base-1)/stride,change=paired&&!offset;
      if(offset===stride-2)return '<td class="ri-volume">'+digVolume(v[j],i)+'</td>';
      const color=change&&v[j]?((stat.lower?-1:1)*v[j]>0?'positive':'negative'):'';
      const u=unit(focus,change),value=fmt(v[j],q.hidePct&&u==='%'?'':u,change,Number(q.precision??2));
      const sessions=v[base+stride-2],reps=v[base+stride-1];
      const detail=sessions+' session'+(sessions===1?'':'s')+' · '+reps+' valid rep'+(reps===1?'':'s');
      return '<td class="'+(offset?'ri-side-value':'ri-change')+'" title="'+html(detail)+'">'+
        (change?'<button type="button" data-act="togglePhrase" data-i="'+i+'"><span class="'+color+'">'+value+'</span></button>':value)+
        (total&&!offset?'<small>'+html(detail)+'</small>':'')+'</td>';
    }).join('');
  }
  const old=el.querySelector('.ri-scroll'),left=old?.scrollLeft||0,top=old?.scrollTop||0;
  el.innerHTML='<div class="ri-scroll"><table class="ri-phrase-table"><caption>'+html(stat?.name||'Matching activity')+' · '+metric+' by phrase</caption>'+
    '<thead><tr>'+(ranked?'<th>Rank</th>':'')+'<th>'+button('sort',q.keys.length===1?group:'Group','',0)+'</th>'+header.join('')+'</tr></thead><tbody>'+
    filtered.slice(page*60,page*60+60).map(({r,i,v,rank})=>'<tr data-act="detail" data-i="'+i+'">'+(ranked?'<td>'+rank+'</td>':'')+
      '<td class="ri-phrase-group">'+(r.depth<q.keys.length-1?button('collapse',collapsed.has(JSON.stringify(r.path))?'+':'−','',i):'')+button('detail',v[0],'',i)+digRow(i,v[0])+'</td>'+values(v,false,i)+'</tr>').join('')+
    '</tbody>'+(q.totals?'<tfoot><tr>'+(ranked?'<td></td>':'')+'<td class="ri-phrase-group">Phrase totals</td>'+values(phraseValues(phraseTotal()),true)+'</tr></tfoot>':'')+
    '</table></div>'+pagination(filtered.length);
  const box=el.querySelector('.ri-scroll');box.scrollLeft=left;box.scrollTop=top;
}
function columns(){
  if(phraseGrid())return [q.keys.length===1?Object.fromEntries(dimensions())[q.keys[0]]:'Group',
    ...q.phrases.flatMap(p=>phraseColumns().map(k=>E.phraseTitle(p)+' · '+k))];
  const head=['Group'];
  if(!q.stats.length)return [...head,q.reportSource?q.field:Object.fromEntries(counts)[q.count],'Matches','Reps','Coaches','Per rep',...(q.roster&&q.count==='sessions'?['Eligible','Coverage %']:[]),...q.columns];
  head.push('Activity¹');
  q.stats.forEach(s=>{for(const title of (around()?['Before','After','Change','Valid reps','Improved %','Periods used']:['Value','Valid reps']))head.push(s.name+' · '+title)});
  return head;
}
function cells(r){
  if(phraseGrid())return phraseValues(r);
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
  const u=q.stats.length&&i>=2?(k===4?'%':k===0||around()&&k<=2?unit(j,delta):''):!q.stats.length&&i===1&&(['percent','ratio'].includes(q.count)||q.reportPercentages?.includes(q.field))?'%':'';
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
  const names=Object.fromEntries(dimensions()),stat=q.stats[q.focus]||q.stats[0],timeline=q.chart==='timeline';
  const correlation=!!stat&&['scatter','bubble'].includes(q.chart);
  const trend=['line','multi-line','area','combo'].includes(q.chart);
  const defaultAxis=trend&&q.activityDate?q.keys.find(calendarAxis)||'week':q.keys[0];
  const axis=timeline?'relative':correlation?'frequency':Object.hasOwn(names,q.chartAxis)?q.chartAxis:defaultAxis;
  // A coach or team breakdown should immediately produce separate lines.
  // Keep individual reps together by default on large rosters.
  const grouped=q.keys.find(k=>['coach','manager','org','group','type','assigned'].includes(k));
  const byType=(scoring()||q.types.length>1)&&axis!=='type'?'type':null;
  const compareCoaches=axis==='type'&&q.coachField&&['grouped-bar','stacked-bar','heatmap'].includes(q.chart);
  const fallback=byType||(timeline||correlation?grouped:q.keys.find(k=>k!==axis&&k!=='overall'))||(compareCoaches?'coach':'overall');
  const split=Object.hasOwn(names,q.chartSeries)?q.chartSeries:fallback;
  const series=split===axis?'overall':split;
  const name=stat?.name||(phraseCounts()?'Matching sessions':q.reportSource?q.field:Object.fromEntries(counts)[q.count]+(q.field?' · '+q.field+(q.count==='ratio'&&q.den?' ÷ '+q.den:''):''));
  const measure=stat&&around()&&!timeline?name+' change'+(stat.kind==='percentage'?' (pp)':''):name;
  const key=JSON.stringify([axis,series,q.focus,q.chart==='pie',q.chart==='histogram']);
  return {axis,series,key,measure,stat,correlation,timeline,names};
}
// The builder and the viewer derive their field labels from the same projection.
function chartFields(){
  const {axis,series,timeline,correlation,names}=chartConfig();
  if(q.chart==='heat')return '';
  const numeric=['scatter','bubble'].includes(q.chart);
  return (timeline||correlation?'':select(numeric||q.chart==='histogram'?'Group points by':q.chart==='pie'?'Slices by':'X axis · categories','chartAxis',[['','Automatic · '+names[axis]],...dimensions()],q.chartAxis||''))+
    select('One series per','chartSeries',[['','Automatic · '+(series==='overall'?'All together':names[series])],['overall','All together'],...dimensions().filter(([k])=>k!=='overall'&&k!==axis)],q.chartSeries===axis?'overall':q.chartSeries||'');
}
function chartGuide(view){
  const {axis,series,timeline,correlation,names,measure,stat,key}=chartConfig();
  const custom=q.design?.key===key?q.design.definition:null;
  const def=view?.current?.def||custom;
  const type=def?.type||q.chart;
  const labels=view?.session?.result.columns.map(c=>c.label)||[];
  const numeric=['scatter','bubble'].includes(type);
  let x=timeline?'Weeks from coaching':correlation?'Matching activities':numeric?'Matching rows':names[axis];
  if(timeline&&q.source!=='documented_coaching')x='Weeks from activity';
  let y=stat&&!stat.name?'Choose a statistic':measure;
  let color=series==='overall'?'All together':names[series];
  if(timeline&&q.controls)color=series==='overall'?'Matched vs. no match':color+' and match status';
  if(custom){
    if(def.x?.startsWith('value:'))x=labels[Number(def.x.slice(6))]||def.xLabel||'Custom measure';
    else if(def.x==='xValue')x=correlation?'Matching activities':timeline?'Week offset':'Matching rows';
    else if(def.x==='date')x='Date';
    else if(!timeline)x=names[axis];
    y=def.y?.map(i=>labels[i]).filter(Boolean).join(' + ')||def.yLabel||y;
    if(def.secondary===false)color='All together';
  }
  let fields=[['X axis',x],['Y axis',y],['Series',color]];
  if(type==='pie')fields=[['Slices',x],['Size',y],['Split by',color]];
  else if(type==='histogram')fields=[['X · bins',y],['Y axis','Number of values'],['Series',color]];
  else if(type==='heat')fields=[['Columns',scoring()?'Phrase':'Coaching type'],['Rows','Coach'],['Color',y]];
  else if(type==='heatmap')fields=[['Columns',x],['Rows',color],['Color',y]];
  else if(type==='bubble')fields.push(['Bubble size',labels[def?.bubble]|| (correlation?'Matching activities':'Matching rows')]);
  else if(type==='box')fields[1]=['Y · spread',y];
  else if(def?.horizontal&&type.includes('bar'))fields=[['X axis',y],['Y axis',x],['Series',color]];
  const visible=view?.current?.visible||[];
  let example='';
  if(!['pie','heat','heatmap','box'].includes(type)){
    const line=visible.find(s=>s.points.some(p=>finite(p.value))),point=line?.points.find(p=>finite(p.value));
    if(point){
      const val=point.value.toLocaleString(undefined,{maximumFractionDigits:2})+(def.format==='percent'&&type!=='histogram'?'%':'');
      example='<small><b>Example point</b> '+html(line.name)+' · '+html(point.label)+' → <strong>'+html(val)+'</strong></small>';
    }
  }
  return '<div class="ri-chart-map" aria-label="Chart fields" aria-live="polite">'+fields.map(([k,v])=>'<div><b>'+html(k)+'</b><span>'+html(v||'Choose a field')+'</span></div>').join('')+example+'</div>';
}
function plotShell(){
  if(q.chart==='heat')return '<section class="ri-step ri-plot">'+chartGuide()+coachMatrix()+'</section>';
  return '<section class="ri-step ri-plot"><div class="ri-row ri-axes">'+chartFields()+
    button('expandChart','Expand chart')+button('designChart','Chart designer')+button('resetChart','Reset chart')+'</div>'+
    '<div id="ri-chart-fields">'+chartGuide()+'</div>'+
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
const tableCache=new WeakMap(),filteredViews=new WeakMap();
const fullResult=()=>filteredViews.get(result)?.source||result;
function applyResultFilters(){
  const key=JSON.stringify([q.showVolume,q.hideEmptyReps,q.hideEmptyCoaches,q.valueFilters,q.variableFilters,q.matchAny,q.keys,q.weight,q.columns,q.focus]);
  if(filteredViews.get(result)?.key===key)return;
  const source=fullResult();
  result=filterNumbers(E.visibleResults(source,q));
  if(result!==source)filteredViews.set(result,{source,key});
}
function resultTable(keys,controls=false,volume=false){
  let cache=tableCache.get(result);
  if(!cache){cache=new Map();tableCache.set(result,cache)}
  const key=JSON.stringify([keys,controls,q.weight,volume]);
  if(!cache.has(key)){
    const table=E.table(result,q,keys,controls,volume);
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
    const details=[];
    xLabel='Matching activities';
    columns.push(xLabel);
    for(const group of E.split(result.anchors,series)){
      const stats=series==='overall'?all.stats[focus]:E.summarize(group.rows,focus,q);
      if(!stats.pairs.length)continue;
      details.push((series==='overall'?'':group.name+' · ')+stats.pairs.length+' points · '+(finite(stats.r)?'Pearson r '+fmt(stats.r):'Correlation unavailable'));
      for(const [x,y] of stats.pairs)data.push({label:String(x),secondary:series==='overall'?'':group.name,xValue:x,values:[y,x],rows:x,box:boxStats([y])});
    }
    caption=details.length>4?data.length+' points across '+details.length+' groups':details.join('   /   ');
  }else{
    const keys=series==='overall'?[axis]:[axis,series];
    const groups=resultTable(keys);
    const others=q.stats.map((s,i)=>i).filter(i=>i!==focus);
    if(stat&&paired)columns.push('Before','After');
    columns.push(...others.map(i=>q.stats[i].name+(paired?' change':'')),'Matching rows','Representatives','Coaches','Rows per representative');
    for(const r of groups){
      if(r.depth!==keys.length-1)continue;
      // Keep undated activity in counts, but don't draw a fictitious date on either axis.
      if((calendarAxis(axis)&&r.path[0]==='Unassigned')||(calendarAxis(series)&&r.name==='Unassigned'))continue;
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
  const percent=stat?stat.kind==='percentage'&&(!paired||timeline):['percent','ratio'].includes(q.count)||q.reportPercentages?.includes(q.field);
  const title=q.title||stat?.name||I.label(q.source);
  const id='study:'+q.id+':'+result.at+':'+researchHashText(JSON.stringify([c.key,q.weight,type,result.scope]));
  const item={id,title,studyChart:true,studyScope:result.scope,studyCaption:caption,groupField:xLabel,outputType:type,sort:'source',showPercent:percent};
  const projection={data,columns:columns.map(label=>({label})),hasSecondary:!!data.some(r=>r.secondary),renderedAt:result.at};
  return {item,projection,type,xLabel,yLabel};
}
function paintStudy(all){
  const target=host.querySelector('#ri-viewer');
  if(!target)return;
  const A=window.AllStarCharts,c=chartConfig();
  if(!q.activityDate&&(calendarAxis(c.axis)||calendarAxis(c.series))){
    target.innerHTML=button('jumpDate','Choose a date column in Step 2 to plot these dates');
    return;
  }
  const {item,projection,type,xLabel,yLabel}=studyProjection(c,all);
  if(!projection.data.some(r=>finite(r.values[0]))){
    target.textContent=calendarAxis(c.axis)||calendarAxis(c.series)?'No dated points to plot. Check the date column in Step 2 and any filters.':'No valid points for this selection.';
    return;
  }
  // The shared engine aligns every line to the same tick marks. Avoid dense
  // grids for accidental combinations such as one series per free-text note.
  const labels=new Set(projection.data.map(r=>r.label)),groups=new Set(projection.data.map(r=>r.secondary));
  if((type==='pie'&&projection.data.length>500)||(!['scatter','bubble','histogram'].includes(type)&&groups.size*labels.size>300000)){
    target.textContent='Too many groups to draw together. Choose fewer series or a broader time interval. All results remain in the table.';return;
  }
  const session=A.viewerSession(item,projection);
  const design=q.design?.key===c.key?q.design.definition:null;
  // Fit all lines together so hiding a series keeps the original scale.
  let axisMin=null;
  if(c.timeline&&!design){
    let lo=Infinity,hi=-Infinity;
    for(const row of projection.data){
      const v=row.values[0];if(!finite(v))continue;
      lo=Math.min(lo,v);hi=Math.max(hi,v);
    }
    if(lo>0&&hi>lo){
      const pad=(hi-lo)*.15,step=10**Math.floor(Math.log10(pad));
      if(step>0)axisMin=Math.max(0,Math.floor((lo-pad)/step)*step);
    }
  }
  session.definition=design?A.normalize({...design,researchId:item.id},item,projection):
    {...session.definition,axisMin,type:type==='bar'&&projection.hasSecondary?'grouped-bar':type,xLabel,
      yLabel:type==='histogram'?'Count':yLabel,x:['scatter','bubble'].includes(type)?'xValue':'label',decimals:2};
  if(q.chartViews?.[c.key])session.preferences=A.viewerPreferences(q.chartViews[c.key]);
  session.onPreferences=prefs=>{
    q.chartViews??={};
    q.chartViews[c.key]={...prefs,selectedPoint:null};
    queueMicrotask(()=>{if(studyView?.session===session&&$('#ri-chart-fields'))$('#ri-chart-fields').innerHTML=chartGuide(studyView)});
  };
  studyView=A.mountViewer(target,session,true);
  if($('#ri-chart-fields'))$('#ri-chart-fields').innerHTML=chartGuide(studyView);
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
  return [...chartOptions,['scatter',q.stats.length?'Frequency correlation':'Scatter plot'],...(around()?[['timeline','Before and after']]:[]),...(typeCount()?[['heat',scoring()?'Coach × Phrase':'Coach × Type']]:[])];
}
function resultList(){
  if(['chart','cards'].includes(q.display))return '';
  const records=q.display==='records';
  const settings=records?select('Show activity fields','recordFields',heads(q.source),q.recordFields||[],true):
    '<details><summary>Table options</summary><div class="ri-row">'+
    select('Decimal places','precision',Array.from({length:7},(_,i)=>[i,String(i)]),q.precision??2)+
    check('Compact rows','compact',q.compact)+check('Wrap long text','wrap',q.wrap)+(phraseGrid()?'':check('Overall row','totals',q.totals))+check('Hide % signs','hidePct',q.hidePct)+'</div></details>';
  return '<section class="ri-step">'+(!records&&phraseGrid()?phraseSettings()+'<small>'+(around()?'Click a phrase to show its before and after. ':'')+(q.stats.length?'Volume counts matching '+(q.grain==='rows'?'rows':'sessions')+' once per phrase. ':'')+'Totals use all filtered rows across pages and the selected averaging method.</small>':'')+settings+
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
function tableData(compact=false){
  const data=q.display==='ranked'?[['Rank',...columns()],...rankedGroups().map(r=>[r.rank,...r.v])]:[columns(),...rows.map(cells)];
  if(phraseGrid()&&E.fold(search)){
    const group=q.display==='ranked'?1:0,needle=E.fold(search);
    let write=1;
    for(let i=1;i<data.length;i++)if(E.fold(data[i][group]).includes(needle))data[write++]=data[i];
    data.length=write;
  }
  if(q.totals)data.push([...(q.display==='ranked'?['']:[]),...cells(phraseGrid()?phraseTotal():resultTable(['overall'])[0])]);
  if(compact&&phraseGrid()){
    const offset=q.display==='ranked'?2:1,keep=Array.from({length:offset},(_,i)=>i);
    for(const [i,item] of q.phrases.entries()){
      const stride=phraseColumns().length,base=offset+stride*i;
      keep.push(base);
      if(around()&&(!q.hideBeforeAfter||q.openPhrases?.includes(item.id)))keep.push(base+1,base+2);
      if((q.totals||q.showVolume)&&!phraseCounts())keep.push(base+stride-2);
    }
    return data.map(row=>keep.map(i=>row[i]));
  }
  return data;
}
function present(){
  if(result.scope!==scope())return home();
  applyResultFilters();
  if(!q.stats[q.focus])q.focus=0;
  const all=resultTable(['overall'],false,q.showVolume)[0],control=q.controls&&q.stats.length?resultTable(['overall'],true)[0]:null;
  rows=resultTable(q.keys,false,q.showVolume);

  if(!all&&(q.hideEmptyReps||q.hideEmptyCoaches||hasNumberFilters())){
    frame('<h1>No groups match these filters</h1><section class="ri-step"><p>'+
      (result.missingFilter?'One of the filtered columns is no longer in the table. Choose a different column or clear the number filters.':'Adjust the filters to see more groups. Your study and its data are still here.')+
      '</p>'+resultFilters()+'</section>','','results');
    host.dataset.page='results';return;
  }
  if(!all)return explain('No rows matched. Check the selected dates, people and filters.');
  const s=all.stats[q.focus],c=control?.stats[q.focus],d=around(),m=q.stats[q.focus];
  const total=s?result.events.length:all.counts.records;
  const summary=s?(m.name+' · '+s.n+' representatives with valid data. '+(d?s.improved+' improved, '+s.declined+' declined and '+(s.n-s.improved-s.declined)+' were unchanged. '+s.partial+' partial comparisons. ':'')+
    (c?'Without a match, '+c.n+(c.n===1?' eligible rep averaged ':' eligible reps averaged ')+fmt(c.value,unit(q.focus,d),d)+'. Gap '+fmt(finite(c.value)&&finite(s.value)?s.value-c.value:null,unit(q.focus,d),true)+'. ':q.controls?'No eligible controls. ':'')+
    (s.n<10?'Small sample. ':'')+(s.used>s.n?'Repeated observations. ':'')+(q.anchor==='byType'?(scoring()?(q.timing==='person'?'All dates per person. ':'Each phrase has its own reference date per person. '):'A rep may contribute to multiple types. '):'')+'Observed association only.'):fmt(all.value)+' · '+(phraseCounts()?'Matching sessions':Object.fromEntries(counts)[q.count])+' across '+all.counts.n+' representatives.';
  const cards=s?[['Matched activity',total],['Eligible reps',s.n],...(d?[['Before',fmt(s.b,unit(q.focus))],['After',fmt(s.y,unit(q.focus))],['Change',fmt(s.value,unit(q.focus,true),true)],['Improved',fmt(s.n?s.improved/s.n*100:null,'%')],['Median change',fmt(s.median,unit(q.focus,true),true)]]:[['Average',fmt(s.value,unit(q.focus))]])]:
    [['Result',fmt(all.value)],['Matching rows',total],['Representatives',all.counts.n],['Coaches',all.counts.coaches],['Per rep',fmt(all.counts.per)],...(q.roster&&q.count==='sessions'?[['Coached',fmt(all.counts.coverage,'%')]]:[])];
  const chartTypes=allowedCharts();
  if(!chartTypes.some(a=>a[0]===q.chart))q.chart='bar';
  frame('<h1>'+html(q.title||m?.name||I.label(q.source))+'</h1><p>'+html(description())+'</p>'+
   '<div class="ri-metrics">'+cards.map(([k,v])=>'<button data-act="detail" data-i="all"><small>'+k+'</small><strong>'+v+'</strong></button>').join('')+'</div>'+
   (result.dataNotes?.length?'<div class="rq-caution"><strong>Available results</strong><span>'+html(result.dataNotes.join(' '))+'</span></div>':'')+
   (result.staffConflicts?'<p>Names excluded for multiple staff IDs: '+result.staffConflicts+'. Open Exclusions to review them.</p>':'')+
   (s&&d&&s.partial?'<div class="rq-caution"><strong>Check the available weeks</strong><span>'+s.partial+' comparison'+(s.partial===1?' uses':'s use')+' less than the full window. The change includes any comparison meeting your minimum of '+q.min+' period'+(q.min===1?'':'s')+' on each side. Tighten that minimum in the study settings to require complete windows.</span></div>':'')+
   '<p id="ri-finding">'+html(summary)+'</p>'+
   (s&&d&&finite(s.r)&&s.n>=5?'<p class="rq-question">Coaching frequency and change · r = '+s.r.toFixed(2)+' across '+s.n+' eligible associates. '+(Math.abs(s.r)<.20?'No clear linear relationship.':s.r>0?'More sessions coincided with larger gains or smaller declines.':'More sessions coincided with smaller gains or larger declines.')+' Timing, team mix and starting levels can also affect these results.</p>':'')+
   button('copy','Copy finding')+button('exclusions','Exclusions ('+result.excluded.length+')')+
   (c?button('detail','Inspect comparison group','','control'):'')+
   '<section class="ri-step">'+(q.reportSource?select('Chart a report column','reportField',(q.reportColumns||heads(q.source)).filter(k=>!['Representative','Coach','Winner'].includes(k)),q.field):'')+breakdown()+resultFilters()+'<div class="ri-row">'+select('View','display',displayModes,q.display)+(hasPlot()?select('Chart','chart',chartTypes,q.chart):'')+(q.stats.length>1?select('Featured statistic','focus',q.stats.map((t,j)=>[j,t.name]),q.focus):'')+(s?select('Average by','weight',weights.filter(([k])=>!['volume','combined'].includes(k)||q.stats.every(a=>a.denominator)),q.weight):select('Extra columns','columns',heads(q.source),q.columns,true))+'</div></section>'+
    (hasPlot()?plotShell():'')+
    resultList()+
   '<small>'+html(new Date(result.at).toLocaleString())+' · '+result.duplicates+' duplicate sessions skipped. '+(s?'¹ Matching activity per selected reference. Overlapping groups can share representatives. Overall is calculated separately.':'')+'</small>',
   (q.reportSource?'':button('scoreStudy','Use in Back Office'))+button('save','Save study')+button('run','Refresh')+'<button type="button" data-act="dig" data-i="all" class="ri-dig-open">'+icon('search')+' Dig</button>'+button('export','Export','primary'),'results');
  host.dataset.page='results';paintStudy(all);if(snapshot)notice('Saved snapshot · '+new Date(result.at).toLocaleString());
  drawTable();
}
function drawTable(){
  const el=$('#ri-data');if(!el)return;
  if(q.display==='records')return drawRecords(el);
  const head=columns(),ranked=q.display==='ranked';
  const simple=q.stats.length===1&&!!q.stats[0].name,metric=simple?q.stats[0].name:'';
  if(simple&&!phraseGrid())for(let i=2;i<head.length;i++)head[i]=head[i].slice(metric.length+3);
  if(q.keys.length===1)head[0]=Object.fromEntries(dimensions())[q.keys[0]]||'Group';
  el.classList.toggle('ri-wrap',!!q.wrap);el.classList.toggle('ri-compact',!!q.compact);
  filtered=(ranked?rankedGroups():rows.map((r,i)=>({i,r,v:cells(r)}))).filter(({r,v})=>E.fold(v[0]).includes(E.fold(search))&&(ranked||search||!r.path.some((_,j)=>collapsed.has(JSON.stringify(r.path.slice(0,j))))));
  if(sortBy>=0)filtered.sort((a,b)=>(finite(a.v[sortBy])&&finite(b.v[sortBy])?a.v[sortBy]-b.v[sortBy]:String(a.v[sortBy]??'').localeCompare(String(b.v[sortBy]??''),undefined,{numeric:true}))*(ascending?1:-1));
  page=Math.max(0,Math.min(page,Math.ceil(filtered.length/60)-1));
  if(phraseGrid())return drawPhraseTable(el,ranked);
  el.innerHTML='<div class="ri-scroll"><table>'+(simple?'<caption>'+html(metric)+'</caption>':'')+'<thead><tr>'+(ranked?'<th>Rank</th>':'')+head.map((h,i)=>'<th>'+button('sort',h,'',i)+'</th>').join('')+'</tr></thead><tbody>'+
    filtered.slice(page*60,page*60+60).map(({r,i,v,rank})=>'<tr data-act="detail" data-i="'+i+'">'+(ranked?'<td>'+rank+'</td>':'')+v.map((x,j)=>'<td>'+(j?renderCell(x,j):(r.depth<q.keys.length-1?button('collapse',collapsed.has(JSON.stringify(r.path))?'+':'−','',i):'')+button('detail',x,'',i)+digRow(i,x))+'</td>').join('')+'</tr>').join('')+
    '</tbody>'+(q.totals?'<tfoot><tr>'+(ranked?'<td></td>':'')+cells(resultTable(['overall'])[0]).map((x,i)=>'<td>'+renderCell(x,i)+'</td>').join('')+'</tr></tfoot>':'')+'</table></div>'+pagination(filtered.length);
}

function pop(title,body){
  host.querySelector('dialog')?.remove();
  const d=document.createElement('dialog');d.innerHTML='<div class="ri-row">'+button('dismiss','Close')+'<h2>'+html(title)+'</h2></div>'+body;
  host.append(d);d.showModal();d.onclose=()=>d.remove();
}
function plain(a){return '<div class="ri-scroll"><table>'+a.map(row=>'<tr>'+row.map(v=>'<td>'+html(v??'—')+'</td>').join('')+'</tr>').join('')+'</table></div>'}
function digRow(i,name){
  return '<button type="button" data-act="dig" data-i="'+i+'" class="ri-dig-row" aria-label="Dig into '+html(name)+'" title="Dig into supporting rows">'+icon('search')+'</button>';
}
function dig(target){
  const [k,phraseIndex]=target.split(':');
  if(!result||result.scope!==scope())return notice('The data view changed. Run research again.');
  const data=result,study=q,term=E.fold(search),control=k==='control';
  let groups=null,recordMatch;
  if(k!=='all'&&!control)groups=[rows[+k]];
  else if(term&&!control&&q.display==='records'){
    const fields=q.recordFields?.length?q.recordFields:textFields(q.source);
    recordMatch=e=>E.fold([e.rep,e.coach,E.date(e.t),...fields.map(f=>e.raw[f])].join(' ')).includes(term);
  }else if((term||q.valueFilters?.length)&&!control){
    groups=rows.filter(r=>(q.display!=='ranked'||r.depth===q.keys.length-1)&&E.fold(r.path.join(' / ')).includes(term));
  }
  const name=q.title||q.stats[q.focus]?.name||I.label(q.source);
  const title=name+(control?' · Comparison group':groups?.length===1?' · '+groups[0].path.join(' / '):'');
  ResearchDig.open({host,q,result,groups,control,title,recordMatch,label:I.label,pause:yieldToBrowser,
    initialPhrase:phraseIndex!==undefined?E.phraseTitle(q.phrases[phraseIndex]):groups?.length===1?groups[0].path[q.keys.indexOf('type')]:null,
    valid:()=>!host.hidden&&study===q&&data===result&&data.scope===scope()});
}
function detail(k,from=0){
  const a=k==='all'?(q.stats.length?result.anchors:result.events):k==='control'?result.controls:k.startsWith('heat')?E.table(result,q,['coach','type']).filter(a=>a.depth)[+k.slice(4)].part:rows[+k].part.length?rows[+k].part:rows[+k].volumePart||[];
  const markup=a.slice(from,from+30).map(e=>{
    const terms=e.match?.hits||[],re=terms.length?new RegExp('('+terms.map(t=>t.replace(/[.*+?^{}$()|[\]\\]/g,'\\$&')).join('|')+')','ig'):null;
    const highlight=x=>re?String(x).split(re).map((t,i)=>i%2?'<mark>'+html(t)+'</mark>':html(t)).join(''):html(x);
    return '<article><h3>'+html(e.rep||'Record')+' · '+E.date(e.t)+' · '+html(e.coach)+'</h3><p>'+html(e.control?'Reference date · no matching activity':e.match?[...e.match.types,...terms].join(' · ')||'Matched':'Did not match')+'</p>'+
      (e.w||[]).map((w,i)=>'<h4>'+html(q.stats[i].name)+' · '+html(w.issue||fmt(around()?w.change:w.y,unit(i,around()),around()))+'</h4><p>'+w.gaps+' gaps · '+(e.other||0)+' additional matches through follow-up '+(e.overlap?' · Overlapping windows':'')+'</p>'+plain([['Window','Start','Value','Numerator','Denominator','Reason'],...periodRows(w)])).join('')+
      '<details><summary>Activity fields</summary>'+Object.entries(e.raw).filter(([k])=>!k.startsWith('_')).map(([k,v])=>'<p><strong>'+html(k)+'</strong> '+highlight(v)+'</p>').join('')+'</details></article>';
  }).join('');
  pop('Supporting records · '+a.length,(k.startsWith('heat')?'':button('dig','Dig into raw data','ri-dig-open',k))+markup+(from?button('moreDetail','Previous','',k+':'+(from-30)):'')+(from+30<a.length?button('moreDetail','Next','',k+':'+(from+30)):''));
}
function periodRows(w){
  return [['Before',w.before],['Event / reference',w.at?[w.at]:[]],['After / target',w.after],['Skipped',w.skipped]].flatMap(([k,a])=>a.map(p=>[k,E.date(p.t),p.value,p.n,p.d,p.reason]));
}
function archive(key,value){
  return new Promise((resolve,reject)=>{
    const db=indexedDB.open('allStar.study.results',1);
    let blocked=false;
    db.onupgradeneeded=()=>db.result.createObjectStore('runs');
    db.onblocked=()=>{blocked=true;reject(Error('Close other All-Star windows and retry.'))};
    db.onerror=()=>reject(db.error);
    db.onsuccess=()=>{
      const connection=db.result;
      if(blocked){connection.close();return}
      try{
        const t=connection.transaction('runs',value===undefined?'readonly':'readwrite'),s=t.objectStore('runs');
        const req=value===undefined?s.get(key):value===null?s.delete(key):s.put(value,key);
        t.oncomplete=()=>resolve(req.result);
        t.onabort=()=>reject(t.error||Error('Unable to store result.'));
      }catch(error){
        // A non-cloneable record can throw synchronously inside this callback.
        reject(error);
      }finally{connection.close()}
    };
  });
}
const pendingSaves=new Map();
function saveNotice(study,message,warning=false){
  if(pageName()==='saved')refreshShelf();
  if(pageName()==='home'&&host.querySelector('.ri-shelf'))host.querySelector('.ri-shelf').outerHTML=recent();
  if(!['saved','home'].includes(pageName())&&q?.id!==study.id)return;
  if(!['saved','home','new','results'].includes(pageName()))return;
  const status=host.querySelector('main>header [role=status]');
  if(!status)return;
  status.innerHTML='<span class="'+(warning?'ri-save-warning':'ri-saved')+'">'+html(message)+'</span> '+button('locateStudy','Show in Library','ri-locate',study.id);
  const side=$('#ri-autosaved');
  if(side)side.textContent=message;
}
function storeStudy(item){
  const items=read('items').filter(x=>x.id!==item.id);
  write('items',[item,...items]);
}
function currentRun(item){
  if(!item)return;
  return item.runs.find(r=>r.scope===scope()&&(item.currentRun===undefined||item.currentRun===r.key));
}
function rememberView(run,study){
  run.view=Object.fromEntries(viewKeys.map(k=>[k,study[k]]));
}
async function save(){
  const study=clone(q),key=study.id,old=read('items').find(s=>s.id===key);
  study.title=study.title.trim()||study.stats[0]?.name||I.label(study.source)+' · '+Object.fromEntries(counts)[study.count];
  const data=result?.scope===scope()&&(pageName()==='results'||lastKey&&lastKey===keyOf(study))?fullResult():null;
  const item={id:key,q:study,star:old?.star,updated:Date.now(),revision:id(),runs:old?.runs||[],currentRun:null};
  const run=data?item.runs.find(r=>r.scope===data.scope&&r.at===data.at&&r.stamp===data.stamp):
    old&&old.currentRun&&calculation(old.q)===calculation(study)?currentRun(old):null;
  if(run){item.currentRun=run.key;rememberView(run,study)}
  // Commit the editable study before the (potentially large) snapshot. A failed
  // or interrupted result must never remove edits or point at an earlier run.
  try{storeStudy(item)}
  catch(error){
    const message='Study not saved. '+(error.name==='QuotaExceededError'?'Device storage is full. Keep the study open and free space before retrying.':error.message);
    notice(message);
    const side=$('#ri-autosaved');if(side)side.textContent=message;
    return;
  }
  q.title=study.title;
  const title=host.querySelector('[data-k="title"]');if(title)title.value=study.title;
  if(!data||run)return saveNotice(study,'Saved '+(run?'study and result':'study')+' · '+study.title);
  const pending=pendingSaves.get(key);
  let job=pending;
  if(!pending||pending.data!==data){
    const token=id();
    job={data,token,done:archive(token,{q:study,result:data})};
    pendingSaves.set(key,job);
  }
  job.revision=item.revision;
  notice('Saving result · '+study.title);
  try{
    await job.done;
    // A newer save, another study or a deletion may have happened while writing.
    if(job.revision!==item.revision)return;
    const saved=read('items').find(x=>x.id===key);
    if(saved?.revision!==item.revision){await archive(job.token,null);return}
    const latest={key:job.token,at:data.at,scope:data.scope,stamp:data.stamp};
    if(pending===job)rememberView(latest,study);
    saved.runs.unshift(latest);saved.currentRun=job.token;
    storeStudy(saved);
    saveNotice(study,'Saved study and result · '+study.title);
  }catch(error){
    if(job.revision!==item.revision)return;
    if(pendingSaves.get(key)===job)pendingSaves.delete(key);
    if(read('items').find(x=>x.id===key)?.revision!==item.revision)return;
    const why=error.name==='QuotaExceededError'?'Device storage is full.':error.name==='DataCloneError'?'Some source rows could not be stored.':error.message;
    saveNotice(study,'Saved study settings only. Result not saved. '+why,true);
  }finally{
    if(job.revision===item.revision&&pendingSaves.get(key)===job)pendingSaves.delete(key);
  }
}
function savedTime(value){
  if(!value)return 'Not run yet';
  const stamp=new Date(value);
  return Number.isFinite(stamp.getTime())?stamp.toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}):'Saved result';
}
function savedEntries(){
  const favorites=new Set(read('advancedStars'));
  const studies=read('items').map(item=>({item,kind:'study',id:item.id,title:item.q.title,folder:item.q.folder||'General',source:I.label(item.q.source),star:item.star,updated:item.updated}));
  const advanced=(state.researchItems||[]).map(item=>({item,kind:'advanced',id:item.id,title:item.title||'Untitled research',folder:item.questionKind||item.outputType||'Analysis',source:I.label(item.source),star:favorites.has(item.id),updated:Date.parse(item.renderedResult?.renderedAt)||0}));
  const joint=(coaching?.list()||[]).map(item=>{
    const c=item.config;
    const source=item.kind==='builder'?[c.a.source,c.b.source,c.lookup.enabled&&c.lookup.source].filter(Boolean).map(s=>{
     try{return I.label(s)||s}catch{return String(s)}
    }).join(' → '):'Documented Coaching + Checklist';
    return {item,kind:'study',coaching:true,id:item.id,title:item.name,folder:item.folder,source,star:item.star,updated:item.updated,
      tags:'Coachings Correctives '+item.description+' '+(item.kind==='builder'?'Study Builder '+(c.counts||''):[c.opts.terms,c.opts.incident,c.opts.level].join(' '))};
  });
  return [...studies,...joint,...advanced];
}
function coachingCard(entry){
 const {item,id:key,title,source,folder,star}=entry;
 const stamped=item.updated?'Saved '+savedTime(item.updated):'Saved setup';
 const type=item.kind==='builder'?'Study Builder':'Coach comparison';
 return `<article class="ri-study" data-study="${html(key)}" data-kind="study" data-coaching="${item.kind}">
   <div class="ri-card-top"><span>${icon(item.kind==='builder'?'modules':'chart')}${type}</span>
    <button type="button" class="ri-star" data-act="coachingStar" data-i="${html(key)}" aria-pressed="${star}" aria-label="${star?'Unfavorite ':'Favorite '}${html(title)}">${icon('star')}</button></div>
   <h3>${html(title)}</h3><p>${html(source)} · ${html(folder)}</p>
   <div class="ri-run-info"><span>${item.kind==='builder'?html(item.description):'Current data view'}</span><small>${icon('clock')}${html(stamped)}</small></div>
   <div class="ri-actions">${button('coachingRun','Run','primary',key)}${button('coachingOpen',item.kind==='builder'?'Edit':'Open study','',key)}</div>
   <details><summary>Study options</summary><div class="ri-options-list"><p>Uses the current MyOne data view. Reattach any external sheets before running.</p>
    ${button('coachingCopy','Use as template','',key)}${button('coachingRemove','Delete','ri-delete',key)}</div></details>
  </article>`;
}
function studyCard(entry){
  if(entry.coaching)return coachingCard(entry);
  const {kind,item,id:key,star,title,source,folder}=entry,advanced=kind==='advanced';
  const runs=advanced?[]:item.runs.filter(r=>r.scope===scope()),latest=advanced?null:currentRun(item);
  const saved=advanced?item.renderedResult:latest;
  const stamp=advanced?saved?.renderedAt:item.updated;
  const status=advanced?api().status(key)|| (saved?'Snapshot saved':'Ready to run'):
    !latest?(item.revision&&pendingSaves.get(key)?.revision===item.revision?'Saving result…':runs.length?'Run to update':'Saved study'):
    latest.stamp!==signature(item.q)?'Check for updates':item.currentRun?'Current':'Saved result';
  const favorite='<button type="button" class="ri-star" data-act="'+(advanced?'advancedStar':'star')+'" data-i="'+html(key)+'" aria-pressed="'+!!star+'" aria-label="'+(star?'Unfavorite ':'Favorite ')+html(title)+'">'+icon('star')+'</button>';
  const actions=advanced?(saved?button('advancedOpen','View result','primary',key):'')+button('advancedRun','Run',saved?'':'primary',key)+button('advancedEdit','Edit','',key):
    (latest?button('past','View result','primary',latest.key):button('load','Open study','primary',key))+
    button('rerun','Run','',key)+(latest?button('load','Edit','',key):'');
  const tools=advanced?'<label class="tick"><input type="checkbox" data-advanced-check="'+html(key)+'" '+(advancedSelection.has(key)?'checked':'')+'>Select for run or comparison</label>':
    '<details><summary>History ('+runs.length+') &amp; options</summary><div class="ri-options-list">'+runs.map(r=>
      '<div>'+button('past',savedTime(r.at),'',r.key)+check('Compare / export','pick.'+r.key,selected.has(r.key))+'</div>').join('')+
      button('duplicate','Use as template','',key)+button('delete','Delete','ri-delete',key)+'</div></details>';
  return '<article class="ri-study" data-study="'+html(key)+'" data-kind="'+kind+'"><div class="ri-card-top"><span>'+icon(advanced?'classic':'chart')+(advanced?'Advanced':'Study')+'</span>'+favorite+'</div>'+
    '<h3>'+html(title)+'</h3><p>'+html(source)+' · '+html(folder)+'</p><div class="ri-run-info"><span>'+html(status)+'</span><small>'+icon('clock')+html((advanced?'':'Saved ')+savedTime(stamp))+'</small></div>'+
    '<div class="ri-actions">'+actions+'</div>'+tools+'</article>';
}
function recent(){
  const entries=savedEntries().sort((a,b)=>b.updated-a.updated).slice(0,4);
  return '<div class="ri-shelf">'+entries.map(studyCard).join('')+'</div>'+(entries.length?'':'<p>Your saved studies and advanced research will appear here.</p>');
}
function refreshShelf(){
  const target=$('#ri-shelf');if(!target||pageName()!=='saved')return;
  const marked=target.querySelector('.ri-just-saved')?.dataset.study;
  const all=savedEntries(),query=E.fold(libraryQuery).split(' ');
  const matches=all.filter(r=>query.every(word=>E.fold([r.title,r.source,r.folder,r.kind,r.tags].join(' ')).includes(word)));
  const fits=(r,k)=>k==='all'||k===r.kind||k==='coaching'&&r.coaching||k==='favorites'&&r.star;
  const shown=matches.filter(r=>fits(r,libraryFilter)).sort((a,b)=>Number(!!b.star)-Number(!!a.star)||b.updated-a.updated);
  $('#ri-filters').innerHTML=[['all','All'],['study','Studies'],['coaching','Coachings & Correctives'],['advanced','Advanced'],['favorites','Favorites']].map(([k,l])=>
    '<button type="button" data-act="filter" data-i="'+k+'" aria-pressed="'+(libraryFilter===k)+'">'+l+' <span>'+matches.filter(r=>fits(r,k)).length+'</span></button>').join('');
  target.innerHTML=shown.slice(0,libraryLimit).map(studyCard).join('')||
    '<div class="ri-empty">'+icon('saved')+'<h3>'+(libraryQuery?'No matches':libraryFilter==='favorites'?'No favorites yet':'Nothing saved here yet')+'</h3><p>'+(libraryQuery?'Try a different name, folder or source.':libraryFilter==='favorites'?'Use the star on any card to pin it here.':'Create a study or use the advanced editor above.')+'</p>'+button(libraryQuery?'resetSearch':'home',libraryQuery?'Clear search':'New research')+'</div>';
  if(marked)for(const card of target.querySelectorAll('[data-study]'))if(card.dataset.study===marked)card.classList.add('ri-just-saved');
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
  return {'Summary':[[q.title||I.label(q.source)],[$('#ri-finding').textContent],[description()],[result.at]],
    'Results':tableData(),...(q.controls?{'Comparison':[columns(),...E.table(result,q,['rep'],true).map(cells)]}:{}),
    'Periods':[['Rep','Activity date','Group','Measure','Window','Period start','Value','Numerator','Denominator','Reason',...(scoring()?['Phrase']:[])],...items.flatMap(e=>e.w.flatMap((w,i)=>periodRows(w).map(a=>[e.rep,E.date(e.t),e.control?'No match':'Match',q.stats[i].name,...a,...(scoring()?[e.match.types[0]]:[])])))],
    'Calculations':[['Rep','Coach','Date','Measure','Before','After','Change','Notes',...(scoring()?['Phrase']:[])],...items.flatMap(e=>e.w.map((w,i)=>[e.rep,e.coach,E.date(e.t),q.stats[i].name,w.b,w.y,w.change,w.issue||[w.partial?'Partial':'',w.gaps?w.gaps+' gaps':'',e.overlap?'Overlapping windows':''].filter(Boolean).join(' · '),...(scoring()?[e.match.types[0]]:[])]))],
    'Matching activity':[['Rep','Coach','Date',scoring()?'Comparison':'Coaching types','Phrases',...(notes?heads(q.source):[])],...events.map(e=>[e.rep,e.coach,E.date(e.t),e.match.types.join(', '),e.match.hits.join(', '),...(notes?heads(q.source).map(h=>e.raw[h]):[])])],
    'Exclusions':[['Rep','Date','Source / stat','Reason',...(scoring()?['Phrase']:[])],...result.excluded],
    'Settings':[['Setting','Value'],...Object.entries(q).map(([k,v])=>[k,typeof v==='object'?JSON.stringify(v):v])]};
}
function exportMenu(){
  pop('Export study','<p>The workbook includes all pages of results that pass your number and people filters. Rates use percentage points (45 represents 45%).</p><label class="tick"><input id="ri-notes" type="checkbox"> Include original activity fields in Excel</label>'+button('xlsx','Excel workbook','primary')+button('pdf','PDF report')+button('png','PNG report')+button('plot','Chart PNG')+button('cards','Summary PNG')+button('tableImage','Table PNG'));
}
async function exportStudy(a){
  const notes=$('#ri-notes').checked;host.querySelector('dialog').close();
  if(result.scope!==scope())throw Error('The view changed. Reopen Research.');
  const name=q.title||q.stats[q.focus]?.name||I.label(q.source);
  notice('Preparing export…');await yieldToBrowser();
  if(a==='xlsx')return ResearchFiles.xlsx(name,sheets(notes));
  const plot=host.querySelector('.ri-plot'),cards=host.querySelector('.ri-metrics');
  if(a==='plot'&&!plot)throw Error('Switch to chart or chart and table first.');
  const visual=(['plot','tableImage'].includes(a)?'':cards.outerHTML)+(['cards','tableImage'].includes(a)?'':chartVisual(plot));
  return ResearchFiles.report(a,name,description()+' '+$('#ri-finding').textContent,visual,['cards','plot'].includes(a)||q.display==='cards'&&a!=='tableImage'?[]:tableData(true),scope);
}
function change(el){
  if(el.dataset.quick){captureTerms();quick[el.dataset.quick]=el.dataset.quick==='weeks'?+el.value:el.value;return updateQuick()}
  if(el.dataset.file!==undefined)return addFiles(el);
  if(el.dataset.across){
    const key=el.dataset.across,src=selectedSource(key);
    q.across??={};q.across[src]=el.checked;
    selectSource(key,src);return edit();
  }
  if(el.dataset.header){
    const key=el.dataset.header,src=selectedSource(key),n=Number(el.value);
    if(!Number.isInteger(n)||n<1||n>Number(el.max))return notice('Choose an existing row of column headings.');
    q.sheetRows??={};q.sheetRows[src]=n;
    for(const owner of [q,...q.stats].filter(x=>x.source===src)){
      delete owner.personMode;delete owner.personField;delete owner.coachField;delete owner.dateColumn;delete owner.weekLabel;
      if(owner===q)delete q.activityDate;
    }
    if(q.peopleSource===src){delete q.peopleName;delete q.peopleUser;delete q.peopleCoach}
    cache.clear();return edit();
  }
  if(el.dataset.list){
    const path=el.dataset.list.split('.'),last=path.pop();
    const obj=path.reduce((r,n)=>r[n],path[0]==='draft'?{draft}:q);
    obj[last]=[...el.closest('details').querySelectorAll('[data-list]:checked')].map(c=>c.value);
    el.closest('details').querySelector('summary span').textContent=obj[last].length+' selected';
    choices=[];
    if(el.dataset.list==='phraseFields')el.closest('details').nextElementSibling.textContent=q.phraseFields.join(' · ')||'Choose a text column above.';
    if(path[0]!=='draft'){rememberDraft();$('#ri-summary').textContent=description()}
    return;
  }
  const key=el.dataset.k;if(!key)return;
  const value=el.multiple?[...el.selectedOptions].map(o=>o.value):el.type==='checkbox'?el.checked:el.type==='number'?Number(el.value):el.value;
  const path=key.split('.'),[kind,idx,field]=path;
  if(kind==='count'){changeCalculation(value);return edit()}
  if(kind==='reportField'){
    q.field=value;
    result=fullResult();for(const e of result.events)e.numeric=number(e.raw[value]);
    tableCache.delete(result);delete q.design;lastKey='';sortBy=-1;present();return;
  }
  if(kind==='pick'){value?selected.add(idx):selected.delete(idx);return}
  if(kind==='type'){q.types=q.types.filter(t=>t.id!==idx);if(value)q.types.push(read('types').find(t=>t.id===idx));syncTypeDefaults();return edit()}
  if(kind==='source'||kind==='peopleSource'||kind==='stats'&&field==='source'){
    selectSource(key,value);return edit();
  }
  const k=path.pop(),obj=path.reduce((r,n)=>r[n],{...q,draft});
  if(path.length)obj[k]=value;else q[k]=value;
  if(kind==='phrases'){
    const label=host.querySelector('[data-phrase-title="'+idx+'"]');
    if(label)label.textContent=E.phraseTitle(q.phrases[idx])||'New comparison';
  }
  if(kind==='draft'){
    if(idx==='source'){draft.fields=textFields(value);return typeScreen(draft.id,returnToEditor,draft)}
    return;
  }
  choices=[];
  if(kind==='keys'||kind==='grain')q.manualGroup=true;
  if(kind==='anchor')q.manualAnchor=true;
  if(kind==='grain'){
    if(value==='one')q.oneRow=(I.info(q.source,q)?.header||0)+1;
    q.keys=[value==='rows'?'entry':'rep'];
    q.anchor=scoring()?'byType':value==='rows'?'all':'first';
  }
  if(kind==='roster')q.complete=false;
  if(['personMode','personField','peopleSource','peopleName','peopleUser','maxDifference'].includes(k))delete q.nameDecisions;
  if((kind==='activityDate'||kind==='stats'&&field==='dateColumn')&&!value){
    if(q.stats.length)matchByPerson();
    if(kind==='activityDate'){
      if(calendarAxis(q.chartAxis))delete q.chartAxis;
      if(calendarAxis(q.chartSeries))delete q.chartSeries;
    }else if(q.stats[idx].aggregate==='latest')q.stats[idx].aggregate='average';
  }
  if(kind==='timing'){
    q.offset=0;if(value!=='around'&&q.chart==='timeline')q.chart='bar';
    if(value==='around')q.chart='timeline';
    if(value==='person')matchByPerson();
  }
  const owner=kind==='stats'?q.stats[idx]:q;
  if(k==='personMode'){
    const h=heads(owner.source);
    owner.personField=I.find(h,value)||'';
  }
  if(kind==='stats'&&field==='name'){
    const title=host.querySelector('[data-stat-label="'+idx+'"]');
    if(title)title.textContent='Statistic '+(Number(idx)+1)+(value?' · '+value:'');
    if($('#ri-chart-fields'))$('#ri-chart-fields').innerHTML=chartGuide();
  }
  if(kind==='stats'&&field==='calculation'){
    Object.assign(owner,{name:value==='count'?'Matching rows':'',field:'',kind:value==='ratio'?'percentage':'number',custom:value==='ratio'});
    for(const prop of ['statistic','metricId','numerator','denominator','aggregate'])delete owner[prop];
  }
  if(kind==='stats'&&field==='field'){
    owner.name=value;owner.kind=isDatedStatsSource(owner.source)?datedStatsConfig(owner.source).fields[value]?.kind||'number':'number';
  }
  if(kind==='hideBeforeAfter')q.openPhrases=[];
  if(kind==='display'){page=0;search='';sortBy=-1}
  if(field==='dateColumn'&&kind==='stats')delete q.stats[idx].weekLabel;

  if(['start','end'].includes(key))q.complete=false;

  if(['numerator','denominator'].includes(field)){
    const s=q.stats[idx];s.custom=true;delete s.metricId;delete s.statistic;s.field='';s.kind='percentage';if(!s.name&&s.numerator&&s.denominator)s.name=s.numerator+' rate';
  }
  if(['hideEmptyReps','hideEmptyCoaches','chart','chartAxis','chartSeries','keys','focus','source','stats'].includes(kind))delete q.design;
  if(host.dataset.page==='results'){
    if(['precision','totals','wrap','compact','hidePct','hideBeforeAfter','recordFields'].includes(kind))return drawTable();
    const top=scroller().scrollTop;
    if(!['chart','chartAxis','chartSeries','display'].includes(kind)){collapsed.clear();sortBy=-1;page=0}
    present();scroller().scrollTop=top;return;
  }
  if(el.matches('select:not([multiple])')||kind==='controls')edit();
  else {$('#ri-summary').textContent=description();rememberDraft()}
}
async function action(a,i,fromHistory=false){
  const items=read('items'),item=items.find(x=>x.id===i);
  switch(a){
    case 'valueFilters':return chooseValueFilters();
    case 'clearValues':return clearNumberFilters();
    case 'browseTeams':return browseTeams();
    case 'clearTeams':delete q.teamFilter;return edit();
    case 'browsePeople':return browsePeople();
    case 'resetNames':delete q.nameDecisions;lastKey='';cache.clear();return edit();
    case 'resume':q=clone(drafts().find(d=>d.q.id===i).q);result=null;lastKey='';return edit();
    case 'modules':captureTerms();return openStudy({terms:quick.terms.join(', ')});
    case 'activity':
      if(pageName()==='activity')return $('#cw [data-cw-mode=overview]')?.click();
      if(pageName()==='home')captureTerms();
      return openCoaching('overview',{terms:pageName()==='home'?quick.terms.join(', '):''});
    case 'coachingOpen':case 'coachingRun':case 'coachingCopy':{
      const entry=coaching.find(i);
      if(!entry)return notice('This saved setup is no longer available.');
      return openCoaching(entry.kind,{entry,run:a==='coachingRun',copy:a==='coachingCopy'});
    }
    case 'coachingStar':case 'coachingRemove':
      if(coaching.edit(i,a==='coachingStar'?'star':'remove'))return pageName()==='home'?home():refreshShelf();
      return;
    case 'fastQuestion':captureTerms();quick.intent=i;return updateQuick();
    case 'fastAdd':captureTerms(i);return updateQuick(true);
    case 'fastRemove':quick.terms.splice(+i,1);captureTerms();return updateQuick(true);
    case 'fastClear':quick.terms=[];return updateQuick(true);
    case 'fastRun':case 'fastEdit':{
      captureTerms();
      const plan=quickPlan();
      start(plan.compare?'impact':'coach',null,null,plan);
      if(plan.errors.length)return notice(plan.errors.join('. ')+'.');
      if(a==='fastRun')return run();
      return;
    }
    case 'start':return start(i);
    case 'home':return home();
    case 'office':return openOffice();
    case 'scoreStudy':return scoreStudy();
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
    case 'cancel':version++;setBusy(false);notice('Calculation stopped. Your selections are saved.');return;
    case 'expandChart':return studyView?window.AllStarCharts.openViewer(studyView.session.key,studyView.session):notice('Choose a chart with data first.');
    case 'designChart':return designStudy();
    case 'resetChart':{
      const top=scroller().scrollTop;
      delete q.chartAxis;delete q.chartSeries;delete q.design;
      q.chartViews={[chartConfig().key]:{}};
      present();scroller().scrollTop=top;return;
    }
    case 'inspect':return present();
    case 'edit':return edit();


    case 'upload':closeModal('researchModal');return openModal('importModal');
    case 'run':if(host.dataset.page==='results'){lastKey='';cache.clear()}return run();
    case 'save':return save();
    case 'locateStudy':{
      enterLibrary('study');
      libraryLimit=Math.max(libraryLimit,savedEntries().length);refreshShelf();
      const card=[...host.querySelectorAll('#ri-shelf [data-study]')].find(el=>el.dataset.study===i);
      if(card){
        card.classList.add('ri-just-saved');card.scrollIntoView({block:'center'});
        card.querySelector('.ri-actions button')?.focus({preventScroll:true});
      }
      return;
    }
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
      if(returnToEditor){history.pop();q.types=q.types.filter(t=>t.id!==draft.id);if(a==='saveType'&&draft.source===q.source)q.types.push(draft);syncTypeDefaults();return edit()}
      return typeScreen();
    }
    case 'jumpDate':{
      if(!$('#ri-form'))edit();
      const field=host.querySelector('[data-k="activityDate"]');
      field.scrollIntoView({block:'center'});field.focus({preventScroll:true});return;
    }
    case 'phraseAdd':return addComparisons([newPhrase()]);
    case 'phrasePaste':return pastePhrases();
    case 'phraseSave':case 'phraseLoad':case 'phraseDelete':return phraseSet(a);
    case 'phraseRemove':
      q.phrases.splice(+i,1);if(!q.phrases.length)q.phrases.push(newPhrase());return edit();
    case 'phraseUp':case 'phraseDown':{
      const at=+i+(a==='phraseUp'?-1:1);
      q.phrases.splice(at,0,q.phrases.splice(+i,1)[0]);return openPhrase(at);
    }
    case 'rule':q.filters.push(rule(q.source));return edit();
    case 'removeRule':q.filters.splice(+i,1);return edit();
    case 'addStat':addStat();return edit();
    case 'removeStat':
      q.stats.splice(+i,1);
      if(!q.stats.length){
        q.controls=false;
        if(!scoring()){q.chart='bar';q.keys=['rep']}
        else if(q.chart==='timeline')q.chart='bar';
      }
      return edit();
    case 'splitTypes':
      q.manualGroup=true;q.keys=['type'];delete q.chartSeries;delete q.chartAxis;delete q.design;
      if(q.grain!=='rows')q.anchor='byType';
      return edit();
    case 'key':case 'removeKey':
      q.manualGroup=true;
      if(a==='key'){
        const available=['rep',q.coachField||q.peopleCoach||q.teamFilter?'coach':'',typeCount()?'type':'',q.activityDate?'week':'','entry','overall'];
        q.keys.push(available.find(k=>k&&!q.keys.includes(k))||'coach');
      }else q.keys.splice(+i,1);
      return host.dataset.page==='results'?present():edit();
    case 'choose':{
      const [at,j]=i.split(':').map(Number),m=clone(choices[j].m);
      if(at>=0&&m.source===q.stats[at].source){
        const {dateColumn,weekLabel,offsetDays,personMode,personField,coachField}=q.stats[at];Object.assign(m,{dateColumn,weekLabel,offsetDays,personMode,personField,coachField});
      }
      if(m.model){
        const c=state.models.find(v=>v.id===m.model)?.criteria?.find(v=>v.id===m.criterion);
        const linked=c?.datedStatsMetricId&&state.metrics.find(v=>v.id===c.datedStatsMetricId);
        if(linked){
          Object.assign(m,linked,{metricId:linked.id,name:m.name+' · underlying '+linked.name});
          delete m.model;
        }
      }
      if(m.model||m.metricId&&at<0&&!heads(m.source).length){
        sessionStorage.setItem(pref+'draft',JSON.stringify(q));
        const field=m.model?'model('+JSON.stringify(m.model)+','+JSON.stringify(m.criterion)+')':'@'+m.metricId;
        classic();if(isDatedStatsSource(m.source)&&m.metricId){openDatedStatsResearchEditor(null,m.source,{title:m.name,datedStats:{metricId:m.metricId,mode:'fixed'}});return markWeekly()}
        state.newResearchQuestion={title:m.name,source:m.source,outputType:'table',columns:[{field,mode:'avg',label:m.name}],groupField:'_rep',guidedEnabled:false};
        try{return openResearchItemEditor(null)}finally{delete state.newResearchQuestion}
      }
      if(at<0&&m.source===q.source&&!m.metricId&&!Array.isArray(m.denominator)){
        q.field=m.field||m.numerator;q.den=m.denominator||'';if(m.denominator)q.count='ratio';
        else if(!['sum','average','ratio','formula','distinct'].includes(q.count))q.count='distinct';
      }else if(at<0){
        if(!q.stats.length&&(!q.activityDate||!dateColumn(m.source)))matchByPerson();
        if(!q.field&&['sum','average','ratio','formula','distinct'].includes(q.count))q.count='records';
        q.stats.push(m);q.chart=q.timing==='around'?'timeline':'bar';
        edit();host.querySelector('[data-stat-label="'+(q.stats.length-1)+'"]')?.scrollIntoView({block:'center'});return;
      }else q.stats[at]=m;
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
    case 'togglePhrase':{
      const id=q.phrases[i].id,open=new Set(q.hideBeforeAfter?q.openPhrases||[]:q.phrases.map(p=>p.id));
      if(open.has(id))open.delete(id);else open.add(id);
      q.hideBeforeAfter=true;q.openPhrases=[...open];
      host.querySelector('[data-k="hideBeforeAfter"]').checked=true;
      return drawTable();
    }
    case 'sort':ascending=sortBy===+i?!ascending:true;sortBy=+i;return drawTable();
    case 'collapse':{const key=JSON.stringify(rows[i].path);collapsed.has(key)?collapsed.delete(key):collapsed.add(key);return drawTable()}
    case 'dig':return dig(i);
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
      const token=version,owner=items.find(x=>x.runs.some(r=>r.key===i));
      const primary=owner&&currentRun(owner)?.key===i&&!fromHistory;
      let s;
      try{s=await getRun(i)}
      catch(error){
        if(token!==version)return;
        if(!primary)throw error;
        remember();q=clone(owner.q);result=null;lastKey='';edit();
        return notice('Opened the saved settings. Run research to rebuild the unavailable result.');
      }
      if(token!==version)return;
      remember();q=primary?clone(owner.q):s.q;lastKey='';search='';sortBy=-1;page=0;collapsed.clear();
      // Older studies have no currentRun marker. Their question may have been
      // edited after the snapshot, even when the data source is unchanged.
      if(primary&&owner.currentRun===undefined&&calculation(q)!==calculation(s.q)){
        result=null;edit();return notice('Opened your latest settings. Run research to update the result.');
      }
      result=s.result;snapshot=i;
      const view=owner?.runs.find(r=>r.key===i)?.view;
      if(view&&!primary)for(const k of viewKeys)q[k]=view[k];
      setupDates();return present();
    }
    case 'side':case 'batch':{
      if(!selected.size||a==='side'&&selected.size!==2)throw Error('Select '+(a==='side'?'two':'at least one')+' saved snapshot(s).');
      const tabs={},old=q;
      try{for(const key of selected){const s=await getRun(key);q=s.q;Object.assign(q,items.find(x=>x.id===q.id)?.runs.find(r=>r.key===key)?.view);tabs['Study '+(Object.keys(tabs).length+1)]=[[q.title,s.result.at],[description()],columns(),...E.table(filterNumbers(E.visibleResults(s.result,q)),q,q.keys,false,q.showVolume).map(cells)]}}
      finally{q=old}
      return a==='side'?pop('Independent snapshots',grid(...Object.values(tabs).map(v=>plain(v.slice(0,103))))):ResearchFiles.xlsx('Selected studies',tabs);
    }
  }
}

host.addEventListener('click',guard(async e=>{
  const b=e.target.closest('[data-act]');if(b)await action(b.dataset.act,b.dataset.i,!!b.closest('.ri-options-list'));
}));
host.addEventListener('change',guard(e=>{
  const key=e.target.dataset.advancedCheck;
  if(key!==undefined){if(e.target.checked)advancedSelection.add(key);else advancedSelection.delete(key)}
  else if(pageName()!=='saved')return change(e.target);
  else change(e.target);
  if(pageName()==='saved')updateSelection();
}));
host.addEventListener('input',guard(e=>{
  const el=e.target;
  if(el.dataset.find!==undefined)return suggest(el);
  if(el.hasAttribute('data-column-filter')){
    for(const label of el.closest('details').querySelectorAll('.tick'))label.hidden=!E.fold(label.textContent).includes(E.fold(el.value));
    return;
  }
  if(el.dataset.header||el.dataset.file)return;
  if(el.id==='ri-search'){search=el.value;page=0;return drawTable()}
  if(el.id==='ri-library'){libraryQuery=el.value;libraryLimit=24;return refreshShelf()}
  if(el.matches('textarea,input:not([type=checkbox]):not([type=date])'))change(el);
}));
host.addEventListener('focusin',e=>{if(e.target.dataset.find!==undefined)suggest(e.target)});
host.addEventListener('focusout',e=>{const find=e.target.closest('.ri-find');if(find&&!find.contains(e.relatedTarget))setTimeout(()=>{if(!find.contains(document.activeElement))find.querySelector('.ri-options').hidden=true},150)});
host.addEventListener('keydown',e=>{
  if(e.target.id==='rq-terms' && e.key==='Enter'){e.preventDefault();captureTerms();updateQuick(true);return}
  const find=e.target.closest('.ri-find');if(!find)return;
  const box=find.querySelector('.ri-options'),buttons=[...box.querySelectorAll('button')],i=buttons.indexOf(e.target);
  if(e.key==='Escape'){e.stopPropagation();box.hidden=true}
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();buttons[Math.max(0,i+(e.key==='ArrowDown'?1:-1))]?.focus()}
  if(e.key==='Enter'&&i<0){e.preventDefault();buttons[0]?.click()}
});
function invalidate(){
  host.querySelector('#ri-name-review')?.close();
  office=null;
  for(const [id,tab] of I.books)if(tab.fixed)I.books.delete(id);
  version++;cache.clear();result=null;lastKey='';selected.clear();rows=[];filtered=[];
  if(!host.hidden&&modal.classList.contains('open')){
    if(q&&['new','results'].includes(pageName())){history.length=0;edit();notice('Data view changed. Your selections are saved. Run again to refresh.')}
    else {home();notice('Data view changed. Reopen or rerun your study.')}
  }
}
window.addEventListener('coachtools:scope-updated',invalidate);
window.addEventListener('coachtools:data-updated',invalidate);
new MutationObserver(()=>{
  if(!modal.classList.contains('open')&&!host.hidden){version++;host.querySelector('#ri-name-review')?.close();disposeStudyView();resetNavigation();host.hidden=true;modal.classList.remove('studio');host.replaceChildren()}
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
window.addEventListener('message',async e=>{
  if(parent===window||e.source!==parent||e.data?.type!=='coachtools:open-view')return;
  const page=e.data.page;
  const routes={study:'nth','study-week':'same','study-profile':'profile','study-prior':'prior'};
  if(!Object.hasOwn(routes,page)&&!['activity','research','study-library'].includes(page))return;
  try{if(typeof startAllStar==='function')await startAllStar()}catch(_){}
  if(modal.classList.contains('open')&&pageName()!=='home')return;
  if(Object.hasOwn(routes,page))return openStudy({mode:routes[page]});
  home();
  if(page==='study-library')return enterLibrary('study');
  if(page==='activity')host.querySelector('[data-act=activity]')?.click();
});
window.AllStarStudio={home,classic,syncAdvanced,advancedEditor,storeChart,resolveChart};
new MutationObserver(syncStatus).observe($('#researchCanvasStatus'),{childList:true,characterData:true,subtree:true});
})();
