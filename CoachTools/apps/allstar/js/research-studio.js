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
  if(!modal.classList.contains('open'))openModal('researchModal');
  maximize(modal);
}
function maximize(m){if(!m.classList.contains('rwWorkspaceFullscreen'))m.querySelector('[data-rw-fullscreen]')?.click()}
function frame(body,action='',tab='new'){
  show();host.dataset.page='';
  host.innerHTML='<aside>'+[['home','New research'],['saved','Saved studies'],['types','Coaching types'],['classic','Advanced & library']].map(([a,l])=>button(a,l,tab===a?'current':'')).join('')+'<hr><small>DATA VIEW</small><strong>'+html(scopeName())+'</strong><p>Results follow your MyOne selection.</p></aside><main><header><div role="status" aria-live="polite"></div>'+action+'</header><div class="ri-content">'+body+'</div></main>';
}
function classic(){version++;host.hidden=true;modal.classList.remove('studio');return openResearchWorkspace()}
function home(){
  version++;frame('<div class="ri-hero"><small>ALL-STAR &nbsp; / &nbsp; RESEARCH</small><h1>Start with a question</h1><p>Start with a count. Add a statistic whenever you want to see what changed.</p></div><div class="ri-cards">'+modes.map(([k,t,d],i)=>'<button data-act="start" data-i="'+k+'"><b>'+['#','◎','↗','∿','⇄','⋯'][i]+'</b><strong>'+t+'</strong><span>'+d+'</span></button>').join('')+'</div><h2>Recent studies</h2>'+libraryCards(read('items').slice(0,4)),(sessionStorage.getItem(pref+'draft')?button('resume','Resume draft'):'')+button('types','Manage coaching types'),'home');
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
    'Match each representative to '+q.stats.map(s=>(s.name||'a statistic')+' in '+labelSource(s.source)).join(' and ')+'. '+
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
function typeScreen(key='',inside=false){
  version++;
  returnToEditor=inside;
  const types=read('types');
  draft=clone(types.find(t=>t.id===key)||rule(inside?q.source:'documented_coaching'));
  frame('<h1>Coaching types</h1><p>Turn the phrases you coach on into a reusable category. One session can match multiple types and still counts once overall.</p><div class="ri-layout"><div class="ri-step">'+
    select('Activity source','draft.source',sourceChoices(draft.source),draft.source)+ruleForm(draft,'draft.',true)+button('saveType',inside?'Save & use':'Save type','primary')+
    (key?button('deleteType','Delete type'):'')+'</div><section><h3>Saved types</h3>'+types.map(t=>'<p>'+button('editType',t.name,'',t.id)+' '+html(labelSource(t.source))+' · '+html(E.list(t.terms).join(', '))+'</p>').join('')+button('editType','+ New type')+'</section></div>',button(inside?'edit':'home','Back'),'types');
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
  const groups=new Map();
  choices.forEach(({m,hint,cat},i)=>{
    const name=E.fold([m.name,hint,labelSource(m.source),String(m.name).replace(/appointment rate/i,'AR')].join(' '));
    if(!query.every(x=>name.includes(x)))return;
    if(!groups.has(cat))groups.set(cat,[]);
    const g=groups.get(cat);
    if(g.length<60)g.push('<button data-act="choose" data-i="'+el.dataset.find+':'+i+'">'+html(m.name)+'<small>'+html(labelSource(m.source))+' · '+html(m.numerator?m.numerator+' ÷ '+m.denominator:m.kind||cat)+'</small></button>');
  });
  box.innerHTML=[...groups].map(([k,g])=>'<strong>'+k+'</strong>'+g.join('')).join('')||'<p>No match. Add a source or build a rate.</p>';
  box.hidden=false;
}
function statForm(s,i){
  const k='stats.'+i+'.',a=heads(s.source),c=isDatedStatsSource(s.source)?datedStatsConfig(s.source):null;
  return '<article><div class="ri-row"><strong>'+html(s.name||'Choose a statistic')+'</strong>'+button('removeStat','Remove','',i)+'</div>'+
    grid(select('Performance source',k+'source',sourceChoices(s.source),s.source),picker(i))+
    (s.numerator?'<p>'+html(s.numerator)+' ÷ '+html([s.denominator].flat().join(' + '))+' × 100</p>':'')+
    '<details '+(s.custom?'open':'')+'><summary>Build a rate from two columns</summary>'+grid(select('Numerator · achieved',k+'numerator',['',...a],s.numerator),select('Denominator · opportunities',k+'denominator',['',...a],s.denominator))+
    input('Rate name',k+'name',s.name)+button('saveMetric','Save as global metric','',i)+'</details>'+
    (c?'<p>'+html(c.calendar.reviewed?c.dateField+' · '+c.calendar.frequency+' '+(c.calendar.label||''):'Confirm what each weekly date represents before comparing weeks.')+' '+button('calendar','Review calendar & units','',i)+'</p>':'<p>Daily data · one value per representative and date. Weekly comparisons use the selected week start.</p>')+
    check('Lower values are better',k+'lower',s.lower)+'</article>';
}

const weights=[['rep','Each representative equally'],['event','Every event'],['coach','Each coach equally'],['median','Median representative change'],['volume','Weight by follow-up opportunities'],['combined','Combine opportunities on each side']];
function edit(){
  choices=[];snapshot=false;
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
      (isDatedStatsSource(q.source)?button('sourceCalendar','Review calendar & units'):grid(...['rep','coach','date','text'].map(k=>select(({rep:'Representative',coach:'Coach',date:'Activity date',text:'Coaching text'})[k],'map.'+k,['',...h],fields[k]))))+
      select('Also search columns in','extras',sourceChoices().filter(a=>a[0]!==q.source),q.extras,true)+'<small>Additional sources are available in search. Only selected measures are loaded.</small></details>')+
    section(2,'Who should we show?',breakdown()+
    (!has&&q.count==='sessions'?select('Include reps with no matching sessions','roster',[['','Activity source only'],...['weeklyRetail','weeklyReferral'].filter(s=>heads(s).length).map(s=>[s,'Use eligible reps in '+labelSource(s)])],q.roster||'')+
    (q.roster?check('All coaching records for these dates are available','complete',q.complete)+'<small>Eligibility requires a weekly observation overlapping the activity date range. The coverage summary counts each representative once.</small>':''):'')+'<p>'+(has?'Performance is calculated for each representative first. Add a breakdown to see individuals within a group.':'Each distinct value gets its own result. Weeks run Sunday through Saturday.')+'</p>')+
    section(3,'What qualifies?',grid(input('Activities from','start',q.start,'date'),input('Through','end',q.end,'date'))+
    '<p>Blank dates include the entire activity history. Performance can extend beyond these dates.</p>'+
    (types.length?'<strong>Any selected coaching type</strong><div class="ri-row">'+types.map(t=>check(t.name,'type.'+t.id,q.types.some(r=>r.id===t.id))).join('')+'</div>':'')+
    button('newType','+ Coaching type')+filters+button('rule','+ Condition')+(!q.types.length&&!q.filters.length?'<p>Including all records.</p>':''))+
    section(4,'Compare with another statistic',q.stats.map(statForm).join('')+button('addStat',has?'+ Another statistic':'+ Add comparison')+
    (has?grid(select('Match by','timing',[['around','Before and after'],['week','Reporting week'],['day','Exact source date']],q.timing),
      select('Use','anchor',[['first','First match per rep'],['last','Most recent match'],['all','Every matching session'],['weekly','One per period · frequency'],['byType','First per matched coaching type']],q.anchor))+
      (active?grid(...['before','after','min'].map((k,i)=>input(['Valid weeks before','Valid weeks after','Minimum per side'][i],k,q[k],'number','min="1" max="104"')))+check('Include the event week in follow-up', 'include',q.include):
      input('Period offset · −1 previous, 0 same, 1 following','offset',q.offset,'number','min="-104" max="104"'))+
      (q.stats.some(s=>!isDatedStatsSource(s.source))&&q.timing!=='day'?select('Week starts on for daily sources','weekday',[[0,'Sunday'],[1,'Monday']],q.weekday||0):'')+
      grid(select('Across people','weight',weights,q.weight),select('Across weeks','within',[['equal','Average valid weeks'],['combined','Combine rate components']],q.within))+
      check('Compare with people without a match','controls',q.controls)+(q.controls?check('I have complete activity records for this population and date range','complete',q.complete)+'<p>Each person without a match gets one reference date drawn in rotation from eligible matches. Requires a performance observation that period.</p>':''):'<p>Optional. Compare an activity with a measure on the same date, in the same week or before and after.</p>'))+
    '</div><section class="ri-side ri-step"><small>YOUR QUESTION</small>'+input('Research title','title',q.title)+input('Folder','folder',q.folder)+'<p id="ri-summary">'+html(description())+'</p>'+select('Display','display',[['both','Chart and table'],['chart','Chart'],['table','Table']],q.display)+button('run','Run research','primary')+button('save','Save question')+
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
function keyOf(x){const {title,folder,id,keys,display,chart,focus,weight,columns,extras,...rest}=x;return JSON.stringify(rest)+signature(x)}
const day=v=>{const t=D.day(v);return finite(t)?t:v?D.day(parseDateOnly(v)):NaN};
function number(v){return D.cell(v,{kind:'number',nonnegative:false}).value}
function numeric(r,cfg){
  const n=cfg?.fields[q.field]?D.cell(r[q.field],cfg.fields[q.field]).value:number(r[q.field]),d=number(r[q.den]);
  if(q.count!=='formula')return n;
  if(!finite(n)||!finite(d))return null;
  return q.op==='+'?n+d:q.op==='-'?n-d:q.op==='*'?n*d:q.op==='/'?(d?n/d:null):d?(n-d)/d*100:null;
}
function identityResolver(s){
  const resolve=datedStatsIdentityResolver(s==='weeklyReferral'?s:q.stats[0]?.source||s),fields=mapping(s);
  return r=>{
    const name=r[fields.rep]||r._rep||researchRowRepName(r,s);
    const entry=resolve(name);
    return {id:entry.id,rep:entry.name||name,reason:entry.reason,coach:r[fields.coach]||r._team||'',manager:r.Manager||r['Manager Name']||'',t:day(r[fields.date]||r._date)};
  };
}
async function performanceIndex(s,pause,stop){
  const src=s.source,weekly=isDatedStatsSource(src),field=s.field;
  const global=s.metricId?state.metrics.find(m=>m.id===s.metricId):null;
  if(s.metricId&&!global)throw Error('This metric is no longer available. Select another.');
  const m=global||s;
  if(!heads(src).length)throw Error('Upload '+labelSource(src)+' in Update Data.');
  if(!s.name||(!field&&!s.numerator&&!global))throw Error('Choose a statistic or finish your custom rate.');
  const points=[];
  if(weekly){
    const cal=datedStatsConfig(src).calendar,direct=q.timing==='day';
    if(!direct&&(!cal.reviewed||cal.frequency!=='week'))throw Error('Review the reporting calendar for '+labelSource(src)+' and confirm the weekly date.');
    const pack=await datedStatsResearchCategory(src,direct,stop,()=>notice('Preparing '+labelSource(src)+'…'));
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
      points.push({id:o.repId,rep:o.rep,t:o.period.startMs,coach:o.coach,manager:o.manager,value:v.value,n:v.numerator,d:v.denominator,reason:v.reason,
        raw:{...labels.get(o.repId+'|'+o.period.key),...Object.fromEntries(Object.entries(o.values).map(([k,c])=>[k,c.value]))}});
      if(points.length%1500===0)await pause();
    }
  }else{
    const identity=identityResolver(src),parts=new Map();
    let n=0;for(const r of getRowsRaw(src)){
      if(++n%1500===0)await pause();
      const e=identity(r);if(!e.id||!finite(e.t))continue;
      if(q.timing!=='day')e.t-=((new Date(e.t).getUTCDay()-Number(q.weekday||0)+7)%7)*E.DAY;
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
  const token=keyOf(q);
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
    const identity=identityResolver(q.source),records=getRowsRaw(q.source),dateNeeded=!!(comp||q.start||q.end||['last','days','weeks'].includes(q.count));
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
const fmt=(v,u='',delta=false)=>finite(v)?(delta&&v>0?'+':'')+v.toLocaleString(undefined,{maximumFractionDigits:2})+u:'—';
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
  return '<span class="'+(delta&&v?((q.stats[j].lower?-1:1)*v>0?'positive':'negative'):'')+'">'+fmt(v,u,delta)+'</span>';
}
function chart(data,all){
  const focus=Number(q.focus||0),stat=q.stats[focus];
  const clean=data.map(r=>({...r,value:stat?r.stats[focus].value:r.value})).filter(r=>finite(r.value)),series=[],h=276,w=850;
  let body='',title='',labels=[],split=0;
  if(q.chart==='rank')clean.sort((a,b)=>(b.value-a.value)*(stat?.lower?-1:1));
  if(q.chart==='heat'){
    const types=E.table(result,q,['coach','type']).filter(a=>a.depth);
    for(const r of types)if(stat)r.value=r.stats[focus].value;
    const cols=[...new Set(types.map(a=>a.name))],coaches=[...new Set(types.map(a=>a.path[0]))];
    return '<table><thead><tr><th>Coach</th>'+cols.map(k=>'<th>'+html(k)+'</th>').join('')+'</tr></thead><tbody>'+coaches.map(n=>'<tr><th>'+html(n)+'</th>'+cols.map(k=>{const j=types.findIndex(a=>a.path[0]===n&&a.name===k),r=types[j];return '<td style="background:'+(r?.value>0?'#d8f5eb':r?.value<0?'#ffe3de':'#eff3fa')+'">'+(r?button('heat',fmt(r.value,unit(focus,around())),'',j):'—')+'</td>'}).join('')+'</tr>').join('')+'</tbody></table>';
  }
  if(q.chart==='timeline'&&around()){
    title=stat.name+' · available weeks · equal rep averages · '+(q.include?'event in follow-up':'event shown separately');
    labels=Array.from({length:q.before+q.after+(q.include?0:1)},(_,i)=>i===q.before?'Event':(i>q.before?'+':'')+(i-q.before));split=q.before;
    for(const part of [result.anchors,...(q.controls?[result.controls]:[])]){
      const reps=E.split(part.filter(e=>!e.w[focus].issue),'rep');
      series.push(labels.map((_,i)=>E.mean(reps.map(r=>E.mean(r.rows.map(e=>{
        const a=e.w[focus],n=i-split;return (n===0?a.at:n<0?a.before.at(n):a.after[n-1+(q.include&&finite(a.at?.value)?1:0)])?.value;
      }).filter(finite))).filter(finite))));
    }
  }else if(q.chart==='scatter'&&q.stats.length){
    const pairs=all.stats[focus].pairs;
    title='Activity × '+stat.name+(around()?' change':' score')+' · Pearson r '+fmt(all.stats[focus].r)+' · '+pairs.length+' pairs · '+all.stats[focus].n+' reps';
    labels=pairs.map(p=>p[0]);series.push(pairs.map(p=>p[1]));
  }else{
    const selected=clean.slice(0,18);labels=selected.map(r=>r.name);series.push(selected.map(r=>r.value));
    title=(clean.length>18?'First 18 of '+clean.length+' · ':'')+(stat?.name||Object.fromEntries(counts)[q.count]);
  }
  const values=series.flat().filter(finite);if(!values.length)return '<p>No valid points to plot.</p>';
  const max=a=>a.reduce((v,n)=>Math.max(v,n),0),hi=max(values),lo=-max(values.map(v=>-v)),scatter=q.chart==='scatter',line=['timeline','line'].includes(q.chart);
  const xmax=scatter?max(labels):0;
  const x=i=>62+750*(scatter?labels[i]/(xmax||1):(i+.5)/labels.length),y=v=>225-200*(v-lo)/(hi-lo||1);
  for(let i=0;i<=4;i++){
    const v=lo+(hi-lo)*i/4;
    body+='<path d="M54 '+y(v)+'H824" stroke="#dce5ef"/><text x="50" y="'+(y(v)+4)+'" text-anchor="end">'+fmt(v)+'</text>';
  }
  if(split)body+='<path d="M'+x(split)+' 15V230" stroke="#dc9231" stroke-dasharray="5 4"/>';
  series.forEach((data,j)=>{
    const color=j?'#c07a24':'#1266cb';
    data.forEach((v,i)=>{
      if(!finite(v))return;
      const bx=x(i),by=y(v),bar=460/labels.length;
      if(line&&finite(data[i-1])&&!(q.chart==='line'&&['date','week'].includes(q.keys[0])&&day(labels[i])-day(labels[i-1])>(q.keys[0]==='week'?E.WEEK:E.DAY)))body+='<path d="M'+x(i-1)+' '+y(data[i-1])+' L'+bx+' '+by+'" stroke="'+color+'" stroke-width="3"/>';
      body+='<g><title>'+html(labels[i])+' · '+fmt(v)+'</title>'+(line||scatter?'<circle cx="'+bx+'" cy="'+by+'" r="4" fill="'+color+'" opacity=".83"/>':'<rect x="'+(bx-bar/2)+'" y="'+Math.min(y(0),by)+'" width="'+bar+'" height="'+Math.abs(by-y(0))+'" rx="3" fill="'+(v<0?'#ce564a':color)+'"/>')+'</g>';
    });
  });
  const axis=scatter?Array.from(new Set(labels)):labels;
  axis.forEach((l,i)=>{if(i%Math.ceil(axis.length/14)===0)body+='<text x="'+x(scatter?labels.indexOf(l):i)+'" y="249" text-anchor="middle">'+html(String(l).slice(0,labels.length>9?7:14))+'</text>'});
  return '<strong>'+html(title)+'</strong><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+w+' '+h+'" style="font:12px Arial;fill:#40536c">'+body+'</svg>';
}
function present(){
  if(result.scope!==scope())return home();
  if(!q.stats[q.focus])q.focus=0;
  const all=E.table(result,q,['overall'])[0],control=q.controls&&q.stats.length?E.table(result,q,['overall'],true)[0]:null;
  rows=E.table(result,q,q.keys);
  if(['date','week','month'].includes(q.keys[0]))rows.sort((a,b)=>a.path[0].localeCompare(b.path[0]));
  if(!all){frame('<h2>No qualifying activity</h2><p>Review your dates, source columns and phrase conditions.</p>',button('edit','Edit question'));return}
  const s=all.stats[q.focus],c=control?.stats[q.focus],d=around(),m=q.stats[q.focus];
  const total=s?result.events.length:all.counts.records;
  const summary=s?(m.name+' · '+s.n+' representatives with valid data. '+(d?s.improved+' improved, '+s.declined+' declined and '+(s.n-s.improved-s.declined)+' were unchanged. '+s.partial+' partial comparisons. ':'')+
    (c?'Without a match, '+c.n+(c.n===1?' eligible rep averaged ':' eligible reps averaged ')+fmt(c.value,unit(q.focus,d),d)+'. Gap '+fmt(finite(c.value)&&finite(s.value)?s.value-c.value:null,unit(q.focus,d),true)+'. ':q.controls?'No eligible controls. ':'')+
    (s.n<10?'Small sample. ':'')+(s.used>s.n?'Repeated observations. ':'')+(q.anchor==='byType'?'A rep may contribute to multiple types. ':'')+'Observed association only.'):fmt(all.value)+' · '+Object.fromEntries(counts)[q.count]+' across '+all.counts.n+' representatives.';
  const cards=s?[['Matched activity',total],['Eligible reps',s.n],...(d?[['Before',fmt(s.b,unit(q.focus))],['After',fmt(s.y,unit(q.focus))],['Change',fmt(s.value,unit(q.focus,true),true)],['Improved',fmt(s.n?s.improved/s.n*100:null,'%')],['Median change',fmt(s.median,unit(q.focus,true),true)]]:[['Average',fmt(s.value,unit(q.focus))]])]:
    [['Result',fmt(all.value)],['Matching rows',total],['Representatives',all.counts.n],['Coaches',all.counts.coaches],['Per rep',fmt(all.counts.per)],...(q.roster&&q.count==='sessions'?[['Coached',fmt(all.counts.coverage,'%')]]:[])];
  const chartTypes=[['bar','Bars'],['line','Line'],['rank','Ranked bars'],...(s?[['scatter','Frequency correlation'],...(d?[['timeline','Before and after']]:[])]:[]),...(q.types.length?[['heat','Coach × Type']]:[])];
  if(!chartTypes.some(a=>a[0]===q.chart))q.chart='bar';
  frame('<h1>'+html(q.title||m?.name||labelSource(q.source))+'</h1><p>'+html(description())+'</p>'+
   '<div class="ri-metrics">'+cards.map(([k,v])=>'<button data-act="detail" data-i="all"><small>'+k+'</small><strong>'+v+'</strong></button>').join('')+'</div>'+
   '<p id="ri-finding">'+html(summary)+'</p>'+button('copy','Copy finding')+button('exclusions','Exclusions ('+result.excluded.length+')')+
   (c?button('detail','Inspect comparison group','','control'):'')+
   '<section class="ri-step">'+breakdown()+'<div class="ri-row">'+select('View','display',[['both','Chart and table'],['chart','Chart'],['table','Table']],q.display)+select('Chart','chart',chartTypes,q.chart)+(q.stats.length>1?select('Featured statistic','focus',q.stats.map((t,j)=>[j,t.name]),q.focus):'')+(s?select('Average by','weight',weights.filter(([k])=>!['volume','combined'].includes(k)||q.stats.every(a=>a.denominator)),q.weight):select('Extra columns','columns',heads(q.source),q.columns,true))+'</div></section>'+
   (q.display==='table'?'':'<section class="ri-step ri-plot">'+chart(rows.filter(r=>!r.depth),all)+(q.controls&&q.chart==='timeline'?'<p>Blue · matching &nbsp; Amber · no match</p>':'')+'</section>')+
   (q.display==='chart'?'':'<section class="ri-step"><input id="ri-search" placeholder="Filter results" value="'+html(search)+'"><div id="ri-data"></div></section>')+
   '<small>'+html(new Date(result.at).toLocaleString())+' · '+result.duplicates+' duplicate sessions skipped. '+(s?'¹ Matching activity per selected reference. Overlapping groups can share representatives. Overall is calculated separately.':'')+'</small>',
   button('edit','Edit')+button('save','Save study')+button('run','Refresh')+button('export','Export','primary'));
  host.dataset.page='results';if(snapshot)notice('Saved snapshot · '+new Date(result.at).toLocaleString());
  drawTable();
}
function drawTable(){
  const el=$('#ri-data');if(!el)return;
  const head=columns();
  filtered=rows.map((r,i)=>({i,r,v:cells(r)})).filter(({r,v})=>E.fold(v[0]).includes(E.fold(search))&&(search||!r.path.some((_,j)=>collapsed.has(JSON.stringify(r.path.slice(0,j))))));
  if(sortBy>=0)filtered.sort((a,b)=>(finite(a.v[sortBy])&&finite(b.v[sortBy])?a.v[sortBy]-b.v[sortBy]:String(a.v[sortBy]??'').localeCompare(String(b.v[sortBy]??''),undefined,{numeric:true}))*(ascending?1:-1));
  page=Math.max(0,Math.min(page,Math.ceil(filtered.length/60)-1));
  el.innerHTML='<div class="ri-scroll"><table><thead><tr>'+head.map((h,i)=>'<th>'+button('sort',h,'',i)+'</th>').join('')+'</tr></thead><tbody>'+
    filtered.slice(page*60,page*60+60).map(({r,i,v})=>'<tr data-act="detail" data-i="'+i+'">'+v.map((x,j)=>'<td>'+(j?renderCell(x,j):(r.depth<q.keys.length-1?button('collapse',collapsed.has(JSON.stringify(r.path))?'+':'−','',i):'')+button('detail',x,'',i))+'</td>').join('')+'</tr>').join('')+
    '</tbody></table></div>'+button('prev','Previous')+' '+(page+1)+' / '+Math.max(1,Math.ceil(filtered.length/60))+' · '+filtered.length+' results '+button('next','Next');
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
  if(host.dataset.page==='results'&&result&&!snapshot&&result.scope===scope()){
    const key=id();await archive(key,{q:study,result});item.runs.unshift({key,at:result.at,scope:scope(),stamp:result.stamp});
  }
  write('items',[item,...a.filter(x=>x.id!==q.id)]);notice('Saved · '+study.title);
}
function libraryCards(items){
  return items.map(item=>{
    const latest=item.runs.find(r=>r.scope===scope());
    const status=!latest?'Question':latest.stamp===signature(item.q)?'Current':'Check for updates';
    return '<article data-study="'+html(item.id)+'"><h3>'+button('star',item.star?'★':'☆','',item.id)+html(item.q.title)+'</h3><p>'+html(item.q.folder||'General')+' · '+status+' · '+html(labelSource(item.q.source))+'</p>'+
      button('load','Edit','',item.id)+button('rerun','Run','',item.id)+button('duplicate','Use as template','',item.id)+button('delete','Delete','',item.id)+
      item.runs.filter(r=>r.scope===scope()).map(r=>'<p>'+button('past',new Date(r.at).toLocaleString(),'',r.key)+' '+check('Compare / export','pick.'+r.key,selected.has(r.key))+'</p>').join('')+'</article>';
  }).join('')||'<p>No saved studies yet. Run a question and save to keep its results.</p>';
}
function library(){
  version++;
  frame('<h1>Saved studies</h1><input id="ri-library" placeholder="Search titles, sources and folders">'+libraryCards(read('items').sort((a,b)=>Number(!!b.star)-Number(!!a.star))),
    button('side','Compare two')+button('batch','Export selected Excel')+button('classic','Advanced library'),'saved');
}
async function getRun(k){
  const saved=await archive(k);
  if(!saved||saved.result.scope!==scope())throw Error('Snapshot unavailable for this data view.');
  return saved;
}
function sheets(notes){
  const events=result.events.filter(e=>e.match),items=[...result.anchors,...result.controls];
  return {'Summary':[[q.title||labelSource(q.source)],[$('#ri-finding').textContent],[description()],[result.at]],
    'Results':[columns(),...rows.map(cells)],...(q.controls?{'Comparison':[columns(),...E.table(result,q,['rep'],true).map(cells)]}:{}),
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
  const visual=(['plot','tableImage'].includes(a)?'':cards.outerHTML)+(['cards','tableImage'].includes(a)?'':plot?.outerHTML||'');
  return ResearchFiles.report(a,name,description()+' '+$('#ri-finding').textContent,visual,['cards','plot'].includes(a)?[]:[columns(),...rows.map(cells)],scope);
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
  if(kind==='source'){q.roster='';q.filters=[];q.types=[];q.field='';q.columns=[];q.complete=false;q.keys=['rep']}
  if(['start','end'].includes(key))q.complete=false;
  if(kind==='stats'&&field==='source')q.stats[idx]={source:value,name:'',field:''};
  if(['numerator','denominator'].includes(field)){
    const s=q.stats[idx];s.custom=true;delete s.metricId;s.field='';s.kind='percentage';if(!s.name&&s.numerator&&s.denominator)s.name=s.numerator+' rate';
  }
  if(host.dataset.page==='results'){collapsed.clear();sortBy=-1;page=0;return present()}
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
    case 'saved':return library();
    case 'cancel':version++;return edit();
    case 'edit':return edit();
    case 'sourceCalendar':return openDatedStatsSourceEditor(q.source);
    case 'calendar':return openDatedStatsSourceEditor(q.stats[i].source);
    case 'upload':closeModal('researchModal');return openModal('importModal');
    case 'run':if(host.dataset.page==='results'){lastKey='';cache.clear()}return run();
    case 'save':return save();
    case 'types':return typeScreen();
    case 'newType':return typeScreen('',true);
    case 'editType':return typeScreen(i,returnToEditor);
    case 'deleteType':case 'saveType':{
      if(a==='deleteType'&&!confirm('Delete this type? Saved questions retain their own rules.'))return;
      const list=read('types').filter(t=>t.id!==draft.id);
      if(a==='saveType'){
        if(!draft.name.trim()||list.some(t=>t.source===draft.source&&E.fold(t.name)===E.fold(draft.name)))throw Error('Choose a unique coaching type name.');
        E.matcher(draft);list.push(draft);
      }
      write('types',list);
      if(returnToEditor){q.types=q.types.filter(t=>t.id!==draft.id);if(a==='saveType'&&draft.source===q.source)q.types.push(draft);return edit()}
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
      if(m.model){
        const c=state.models.find(v=>v.id===m.model)?.criteria?.find(v=>v.id===m.criterion);
        const linked=c?.datedStatsMetricId&&state.metrics.find(v=>v.id===c.datedStatsMetricId);
        if(linked&&at>=0){
          q.stats[at]={...linked,metricId:linked.id,name:m.name+' · underlying '+linked.name};return edit();
        }
      }
      if(m.model||m.metricId&&at<0){
        if(!confirm('This measure uses the advanced editor. Open it with the selected definition? Your current study is available through Resume draft.'))return;
        sessionStorage.setItem(pref+'draft',JSON.stringify(q));
        const field=m.model?'model('+JSON.stringify(m.model)+','+JSON.stringify(m.criterion)+')':'@'+m.metricId;
        await classic();if(isDatedStatsSource(m.source)&&m.metricId)return openDatedStatsResearchEditor(null,m.source,{title:m.name,datedStats:{metricId:m.metricId,mode:'fixed'}});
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
      const metric=isDatedStatsSource(s.source)?D.normalizeMetric({...s,id:id()}):normalizeMetric({id:id(),name:s.name,source:s.source,mode:'representative_rate',field:s.numerator,percentOfField:s.denominator});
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
      result=null;q=clone(item.q);if(a==='duplicate'){q.id=id();q.title+=' copy'}return a==='rerun'?run():edit();
    case 'star':item.star=!item.star;write('items',items);return library();
    case 'delete':if(confirm('Delete this study and its snapshots?')){for(const r of item.runs)await archive(r.key,null);write('items',items.filter(x=>x.id!==i));library()}return;
    case 'past':{const s=await getRun(i);q=s.q;result=s.result;snapshot=true;search='';sortBy=-1;return present()}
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
host.addEventListener('change',guard(e=>change(e.target)));
host.addEventListener('input',guard(e=>{
  const el=e.target;
  if(el.dataset.find!==undefined)return suggest(el);
  if(el.id==='ri-search'){search=el.value;page=0;return drawTable()}
  if(el.id==='ri-library'){for(const n of host.querySelectorAll('[data-study]'))n.hidden=!E.fold(n.textContent).includes(E.fold(el.value));return}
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
  if(!modal.classList.contains('open')&&!host.hidden){version++;host.hidden=true;modal.classList.remove('studio');host.replaceChildren()}
}).observe(modal,{attributes:true,attributeFilter:['class']});
for(const target of [modal,$('#researchEditorModal')])new MutationObserver(records=>{
  if(target.classList.contains('open')&&records.some(r=>!r.oldValue?.split(/\s+/).includes('open')))maximize(target);
}).observe(target,{attributes:true,attributeOldValue:true,attributeFilter:['class']});
window.AllStarStudio={home,classic};
})();
