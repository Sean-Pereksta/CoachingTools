/* Pure presentation/workflow helpers. Existing evaluation and storage schemas are unchanged. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports) module.exports=api;
  if(root) root.QualtricsWorkflow=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const EMAIL_BODY_COLUMNS=Object.freeze(['Header','Concern Areas','Strengths','Footer']);
  const EMAIL_COLUMNS=Object.freeze(['Name','Supervisor','Email',...EMAIL_BODY_COLUMNS]);
  const join=parts=>parts.filter(Boolean).join('\n\n');
  function emailFields(result,template={}){
    return {
      Name:result.fullName||'', Supervisor:result.supervisor||'', Email:result.email||'',
      Header:join([result.greeting,template.genericPlacement!=='after'?result.genericMessage:'']),
      'Concern Areas':join([result.concernHeading,result.areasToFocusOn||(result.concernMessages||[]).join('\n\n')]),
      Strengths:join([result.strengthHeading,result.strengthSection||(result.strengthMessages||[]).join('\n\n')]),
      Footer:join([template.genericPlacement==='after'?result.genericMessage:'',result.closing])
    };
  }
  function canonical(value){
    if(Array.isArray(value)) return value.map(canonical);
    if(value&&typeof value==='object') return Object.fromEntries(Object.keys(value).sort().filter(key=>key!=='updatedAt'&&key!=='createdAt').map(key=>[key,canonical(value[key])]));
    return value;
  }
  function fingerprint(rules){
    // A small advisory content checksum avoids persisting a second rule library.
    const text=JSON.stringify(rules.slice().sort((a,b)=>String(a.id).localeCompare(String(b.id))).map(canonical));
    let first=2166136261,second=5381;
    for(let i=0;i<text.length;i++){ first=Math.imul(first^text.charCodeAt(i),16777619); second=Math.imul(second,33)^text.charCodeAt(i); }
    return `${text.length}:${(first>>>0).toString(16)}:${(second>>>0).toString(16)}`;
  }
  function rulesetStatus(attachment,rules,draftDirty=false){
    if(!attachment) return {kind:'none',label:'— No Ruleset Attached'};
    if(attachment.error) return {kind:'review',label:'! File Changed / Review Required'};
    return draftDirty||attachment.fingerprint!==fingerprint(rules)?{kind:'dirty',label:'● Unsaved Changes'}:{kind:'current',label:'✓ Up to Date'};
  }
  // Keep "contains" semantics, including export IDs attached directly to a word.
  const reportName=value=>String(value??'').normalize('NFKC').toLowerCase()
    .replace(/[\u200b-\u200d\ufeff]/g,'').replace(/[\s_.\-\u2010-\u2015]+/g,' ').trim();
  function nameIncludes(name,phrase){
    const key=reportName(phrase);
    return !!key&&reportName(name).includes(key);
  }
  function matchingRules(name,rules){
    const value=reportName(name);
    return rules.filter(rule=>{
      if(['statRule','statCount','coachingCorrective'].includes(rule.ruleType))return false;
      const key=reportName(rule.baseName);
      return !!key&&value.includes(key);
    });
  }
  function reportHeaderIssue(rule,headers){
    const count=rule.ruleType==='headerCount';
    const name=(count&&rule.countRule?.nameHeader)||rule.agentHeader;
    const aliases=['agentname','associatename','representativename','repname','agent','representative','rep','csrname','name'];
    if(!headers.includes(name)&&!headers.includes(rule.agentHeader)&&
      !headers.some(h=>aliases.includes(String(h).toLowerCase().replace(/[^a-z0-9]/g,''))))
      return 'Missing column: '+(name||'Agent Name');
    if(!count&&rule.criteria&&(!Array.isArray(rule.criteria)||rule.criteria.some(c=>!c?.header)))return 'Check the saved column conditions';
    const missing=!count&&(rule.criteria||[]).find(c=>!headers.includes(c.header));
    return missing?'Missing column: '+missing.header:'';
  }
  const searchCache=new WeakMap();
  function invalidateSearch(rule){ searchCache.delete(rule); }
  function searchText(rule){
    if(!searchCache.has(rule)){
      const values=[];
      function visit(value){ if(Array.isArray(value)) value.forEach(visit); else if(value&&typeof value==='object') Object.entries(value).forEach(([key,item])=>{ if(!['id','createdAt','updatedAt'].includes(key)) visit(item); }); else if(typeof value==='string') values.push(value); }
      visit(rule); searchCache.set(rule,values.join(' ').toLowerCase());
    }
    return searchCache.get(rule);
  }
  function matchesSearch(rule,query){ return String(query||'').toLowerCase().trim().split(/\s+/).every(word=>searchText(rule).includes(word)); }
  const COACHING_NEEDS_COLUMNS=Object.freeze(['Representative','Priority','Priority Reason','Coach','Team','Organizations','Topics Needing Coaching','Recently Coached Topics','Follow-up Topics','Total Concern Topics','Topics Without Recent Coaching','Topics Never Coached','Latest Topic Coaching','Latest Any Coaching','Days Since Any Coaching','Topic Coaching Details','Topic Lookback Days','Report Date']);
  function calendarDate(value){
    if(!value) return '';
    if(value instanceof Date) return isNaN(value)?'':`${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,'0')}-${String(value.getDate()).padStart(2,'0')}`;
    const match=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
    if(!match) return '';
    const date=new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`);
    return !isNaN(date)&&date.toISOString().slice(0,10)===match[0]?match[0]:'';
  }
  function coachingNeedsRows(records,reportDate){
    const asOf=calendarDate(reportDate), groups=new Map();
    const historicalDate=value=>{ const date=calendarDate(value); return date&&(!asOf||date<=asOf)?date:''; };
    for(const record of records||[]){
      const name=String(record.repName||record.fullName||'').trim(), key=String(record.repKey||name.toLowerCase().replace(/\s+/g,' ')).trim();
      if(!key||!name) continue;
      if(!groups.has(key)) groups.set(key,{name,coach:record.coach||'',team:record.team||'',organizations:new Set(),topics:new Map(),latestAny:''});
      const group=groups.get(key), topic=String(record.topic||record.ruleTitle||'Concern').trim(), topicKey=String(record.topicId||record.ruleId||topic);
      for(const org of record.organizationNames||[]) if(org) group.organizations.add(org);
      const latest=historicalDate(record.latestTopicCoaching), latestAny=historicalDate(record.latestAnyCoaching);
      if(latestAny>group.latestAny) group.latestAny=latestAny;
      const current=group.topics.get(topicKey)||{title:topic,recent:false,followUp:false,latest:'',lookbackDays:0};
      current.recent=current.recent||!!record.recent;
      current.followUp=current.followUp||!!record.followUp;
      current.lookbackDays=Math.max(current.lookbackDays,Number(record.lookbackDays)||0);
      if(latest>current.latest) current.latest=latest;
      group.topics.set(topicKey,current);
    }
    const rows=[];
    for(const group of groups.values()){
      const topics=[...group.topics.values()].sort((a,b)=>a.title.localeCompare(b.title)), overdue=topics.filter(topic=>!topic.recent), recent=topics.filter(topic=>topic.recent), followUp=topics.filter(topic=>topic.recent&&topic.followUp);
      // Recent coaching closes the coaching gap unless the current need explicitly requires follow-up.
      if(!overdue.length&&!followUp.length) continue;
      const priority=!recent.length?'High':overdue.length?'Medium':'Low — follow-up';
      const reason=!recent.length?`No recent topic-matched coaching on any of ${topics.length} concern topic(s).`:overdue.length?`${overdue.length} of ${topics.length} concern topic(s) lack recent topic-matched coaching.`:'All concern topics were coached recently; repeated or elevated concerns still require follow-up.';
      const latest=topics.map(topic=>topic.latest).sort().pop()||'', days=group.latestAny&&asOf?Math.round((Date.parse(`${asOf}T00:00:00Z`)-Date.parse(`${group.latestAny}T00:00:00Z`))/86400000):'';
      rows.push({Representative:group.name,Priority:priority,'Priority Reason':reason,Coach:group.coach,Team:group.team,Organizations:[...group.organizations].sort().join(' | '),'Topics Needing Coaching':overdue.map(topic=>topic.title).join(' | '),'Recently Coached Topics':recent.map(topic=>topic.title).join(' | '),'Follow-up Topics':followUp.map(topic=>topic.title).join(' | '),'Total Concern Topics':topics.length,'Topics Without Recent Coaching':overdue.length,'Topics Never Coached':topics.filter(topic=>!topic.latest).length,'Latest Topic Coaching':latest,'Latest Any Coaching':group.latestAny,'Days Since Any Coaching':days,'Topic Coaching Details':topics.map(topic=>`${topic.title}: ${topic.latest||'No matching coaching found'} (${topic.recent?'recent':'needs coaching'})`).join(' | '),'Topic Lookback Days':topics.map(topic=>`${topic.title}: ${topic.lookbackDays}`).join(' | '),'Report Date':asOf});
    }
    const priorityOrder={'High':0,'Medium':1,'Low — follow-up':2};
    return rows.sort((a,b)=>priorityOrder[a.Priority]-priorityOrder[b.Priority]||b['Topics Never Coached']-a['Topics Never Coached']||b['Topics Without Recent Coaching']-a['Topics Without Recent Coaching']||String(a['Latest Topic Coaching']).localeCompare(String(b['Latest Topic Coaching']))||a.Representative.localeCompare(b.Representative));
  }
  function coachingNeedsCsv(rows){
    // Keep pasted names/topic labels as text when Excel opens the CSV.
    const cell=value=>{ let text=String(value??''); if(/^[\s]*[=+@-]/.test(text)) text="'"+text; return '"'+text.replace(/"/g,'""')+'"'; };
    return '\ufeff'+[COACHING_NEEDS_COLUMNS,...(rows||[]).map(row=>COACHING_NEEDS_COLUMNS.map(column=>row[column]))].map(row=>row.map(cell).join(',')).join('\r\n');
  }
  return {EMAIL_COLUMNS,EMAIL_BODY_COLUMNS,emailFields,fingerprint,rulesetStatus,nameIncludes,matchingRules,reportHeaderIssue,matchesSearch,invalidateSearch,COACHING_NEEDS_COLUMNS,coachingNeedsRows,coachingNeedsCsv};
});

/* Cross-workbook measures use percentage points internally. Index each selected sheet
   once per run, keeping source rows separate even when the column names coincide. */
globalThis.QScore=(()=>{
  'use strict';
  const norm=v=>String(v??'').trim().toLowerCase(), finite=Number.isFinite;
  const active=r=>r?.plan?.enabled && r.ruleType==='multiHeader';
  // New rows use partial, case-insensitive matches. Legacy worksheet mappings
  // keep their original exact binding until the source is edited.
  const headers=f=>f.headers||Object.keys(f.rows?.[0]||{});
  const clean=v=>norm(v).replace(/\s+/g,' ');
  const agentNames=['agent name','associate name','rep name','representative name','employee name','representative','agent','rep','csr name','name','employee','associate'];
  const rawSheet=Symbol('report input');
  const layouts=new WeakMap();
  // A report can feed several rules, each with its own header row.
  function layout(m,f){
    if(!m.headerRow)return f;
    const raw=f[rawSheet],index=Number(m.headerRow)-1-(raw?.firstRow||0);
    if(index===f.headerIndex)return f;
    if(!Number.isInteger(index)||index<0||!raw?.aoa?.[index]?.some(v=>String(v??'').trim()))return {headers:[],rows:[]};
    if(!layouts.has(raw))layouts.set(raw,new Map());
    const cache=layouts.get(raw);
    if(!cache.has(index)){
      // Typing a row number should only read its headings. Parse data on scoring.
      const view=aoaToRows([raw.aoa[index]],0);
      view.headerIndex=index;
      let parsed;
      Object.defineProperty(view,'rows',{enumerable:true,get:()=>parsed??=aoaToRows(raw.aoa,index).rows});
      cache.set(index,view);
    }
    return cache.get(index);
  }
  function candidates(m,f){
    const list=headers(layout(m,f)),key=clean(m.column);
    const exact=list.find(h=>h===m.column)??list.find(h=>clean(h)===key);
    if(exact)return [exact];
    return key&&m.headerIncludes?list.filter(h=>clean(h).includes(key)):[];
  }
  function column(m,f){
    const found=candidates(m,f);
    return found.length===1?found[0]:undefined;
  }
  const repColumn=(m,f)=>headers(f).find(h=>clean(h)===clean(m.agent||'Agent Name'))||headers(f).find(h=>agentNames.includes(clean(h)));
  const operators={lt:'Less than',lte:'Less than or equal to',gt:'Greater than',gte:'Greater than or equal to',eq:'Equals',neq:'Does not equal',between:'Between',outside:'Not between',contains:'Contains',notContains:'Does not contain',blank:'Is blank',notBlank:'Is not blank'};
  const rangeOp=op=>op==='between'||op==='outside';
  const unary=op=>op==='blank'||op==='notBlank';
  const sourceMode=m=>m.matchBy||(m.sheet?'both':'file');
  function sourceReady(m){
    const mode=sourceMode(m);
    return !!((mode==='sheet'||norm(m.book))&&(mode==='file'||norm(m.sheet)));
  }
  function matches(m,f){
    if(!sourceReady(m))return false;
    const mode=sourceMode(m);
    return (mode==='sheet'||QualtricsWorkflow.nameIncludes(f.workbookName||f.fileName,m.book))&&
      (mode==='file'||(m.matchBy?QualtricsWorkflow.nameIncludes(f.sheetName,m.sheet):norm(f.sheetName)===norm(m.sheet)));
  }
  const uses=(m,f)=>matches(m,f)&&(!m.matchBy||!m.column||column(m,f)!=null);
  // Workbook intake asks for matches before any sheet headers have been read.
  const mapped=(r,f)=>Array.isArray(r.plan?.metrics)&&r.plan.metrics.some(m=>m?.kind==='field'&&matches(m,f));
  const leaves=g=>g.items.flatMap(c=>c.items?leaves(c):[c]);
  function validCondition(c){
    if(!Object.hasOwn(operators,c.op))return false;
    if(unary(c.op))return true;
    if(!norm(c.value))return false;
    if(['eq','neq','contains','notContains'].includes(c.op))return true;
    return number(c.value)!=null&&(!rangeOp(c.op)||number(c.value2)!=null);
  }
  // No configuration is needed to show a measured threshold in the weekly report.
  // A compound OR, text or range rule has no single numeric goal.
  function targetFor(p){
    if(!p.autoTarget)return {id:p.target,goal:number(p.goal),direction:p.direction};
    const simple=g=>g.items.length&&(!g.items.slice(1).length||g.logic!=='or')&&g.items.every(c=>!c.items||simple(c));
    const items=p.mode==='points'||!simple(p.filter)?[]:leaves(p.filter);
    const c=items.find(c=>['lt','lte'].includes(c.op))||items.find(c=>['gt','gte'].includes(c.op));
    return c?{id:c.metric,goal:number(c.value),direction:c.op.startsWith('gt')?'lower':'higher'}:
      {id:'',goal:0,direction:'lower',flag:true};
  }
  function inferPercent(m,c){
    return (rangeOp(c.op)?[c.value,c.value2]:[c.value]).some(v=>String(v??'').includes('%'))||
      (typeof isPercentHeader==='function'?isPercentHeader(m.column):/%|percent|rate\b/i.test(m.column));
  }

  const number=(v,pct=false)=>{
    const s=norm(v).replace(/,/g,'');
    if(!s || !/^[+-]?(?:\d+\.?\d*|\.\d+)%?$/.test(s))return null;
    const n=Number(s.replace('%',''));
    return pct&&!s.includes('%')&&Math.abs(n)<=1?n*100:n;
  };
  function windowFor(m,end){
    const day=d=>new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime();
    const back=n=>new Date(end.getFullYear(),end.getMonth(),end.getDate()-n).getTime();
    if(m.range==='custom')return [day(parseDate(m.from)),day(parseDate(m.to))];
    if(m.range==='month')return [new Date(end.getFullYear(),end.getMonth(),1).getTime(),day(end)];
    if(m.range==='previous')return [back(13),back(7)];
    return [back((m.range==='days'?+m.days:7)-1),day(end)];
  }
  function enabledMetrics(p,scoring){
    if(!p.metrics.some(m=>m.matchBy))return p.metrics;
    const refs=new Set();
    if(scoring&&p.mode!=='points')for(const c of leaves(p.filter))refs.add(c.metric);
    if((scoring||p.scoreMessages)&&p.mode!=='conditions')for(const c of p.points)refs.add(c.metric);
    if(!p.autoTarget)refs.add(p.target);
    refs.add(p.rank);
    for(const msg of p.messages||[])if(msg.enabled){
      for(const c of leaves(msg.filter))refs.add(c.metric);
      for(const m of p.metrics)if(msg.body?.includes('{'+m.name+'}'))refs.add(m.id);
    }
    for(const m of p.metrics)if(m.kind==='formula'){refs.add(m.left);refs.add(m.right);}
    return p.metrics.filter(m=>!m.matchBy||refs.has(m.id));
  }
  function fieldIssue(p,m,matched){
    if(!sourceReady(m))return 'Enter the file or sheet name for '+m.name+'.';
    if(!norm(m.column))return 'Choose a header for '+m.name+'.';
    if(matched.some(f=>candidates(m,f).length>1))return 'Several headers contain “'+m.column+'”. Choose a full header.';
    const tabs=matched.filter(f=>uses(m,f)).map(f=>layout(m,f));
    if(!tabs.length)return matched.length?'Header not found: '+m.column:'Missing source for '+m.name;
    if(!m.matchBy&&new Set(tabs.map(f=>f.sheetName)).size>1&&!m.sheet)return 'Choose a sheet for '+m.name;
    const dated=p.windows&&m.range!=='all';
    if(dated&&m.range==='custom'&&(!parseDate(m.from)||!parseDate(m.to)||m.from>m.to))return 'Check dates for '+m.name;
    if(dated&&m.range==='days'&&!(+m.days>0))return 'Enter days for '+m.name;
    if(m.matchBy&&tabs.some(f=>!repColumn(m,f)))return 'Check the representative header for '+m.name+' under Advanced settings.';
    for(const key of [...(m.matchBy?[]:[m.column,m.agent]),...(dated?[m.date]:[])]){
      if(!key||tabs.some(f=>!(f.headers||Object.keys(f.rows[0]||{})).includes(key)))return 'Check '+(key||'column')+' for '+m.name;
    }
    return '';
  }
  // The upload checklist uses the same active measures and checks as scoring.
  function sourceChecks(plan,files){
    return enabledMetrics(plan,true).filter(m=>m.kind==='field').map(m=>{
      const matched=files.filter(f=>matches(m,f)),mode=sourceMode(m);
      return {book:mode==='sheet'?'':m.book,sheet:mode==='file'?'':m.sheet,
        column:m.column,headerRow:m.headerRow,problem:fieldIssue(plan,m,matched),
        files:matched.filter(f=>uses(m,f))};
    });
  }
  function issue(p,files,scoring=true){
    if(!Array.isArray(p.metrics)||p.metrics.some(m=>!m))return 'Check the saved measures.';
    if((scoring||p.enabled)&&p.mode!=='points'&&!Array.isArray(p.filter?.items))return 'Complete the qualification conditions.';
    if((scoring||p.enabled)&&p.mode!=='conditions'&&!Array.isArray(p.points))return 'Complete the point conditions and minimum.';
    const ids=new Set(),names=new Set(['score','firstname','coach']);
    for(const m of enabledMetrics(p,scoring||p.enabled)){
      if(!norm(m.name)||names.has(norm(m.name))||/[{}]/.test(m.name))return 'Use a distinct label for each measure.';
      names.add(norm(m.name));
      if(m.kind==='field'){
        const problem=fieldIssue(p,m,files.filter(f=>matches(m,f)));
        if(problem)return problem;
      }else if(m.kind==='formula'&&(!ids.has(m.left)||(!ids.has(m.right)&&!m.constant)))return 'Choose earlier measures for '+m.name;
      ids.add(m.id);
    }
    if(!scoring)return '';
    if(p.limit!==''&&(!Number.isInteger(+p.limit)||+p.limit<=0))return 'Enter a positive whole number of Vitals or leave blank.';
    if(!p.autoTarget&&!ids.has(p.target))return 'Select a coaching measure.';
    if(!p.autoTarget&&number(p.goal)==null)return 'Enter a target goal in points (15 for 15%).';
    const bad=g=>!g.items.length||g.items.some(c=>c.items?bad(c):!ids.has(c.metric)||!validCondition(c));
    if(p.mode!=='points'&&bad(p.filter))return 'Complete the qualification conditions.';
    if(p.mode!=='conditions'&&(!p.points.length||p.points.some(c=>!ids.has(c.metric)||!validCondition(c)||number(c.points)==null)||number(p.minimum)==null))return 'Complete the point conditions and minimum.';
    return '';
  }
  function add(index,file,raw,id){
    if(!index.has(file))index.set(file,new Map());
    const rows=index.get(file);
    if(!rows.has(id))rows.set(id,[]);
    rows.get(id).push(raw);
  }
  async function index(files,rules,checkpoint){
    const result=new Map(), people=new Map(), byName=new Map();
    let count=0;
    function* inputs(){
      for(const source of files){
        const seen=new Set();
        for(const m of rules.flatMap(r=>r.plan?.metrics||[])){
          if(!uses(m,source))continue;
          const data=layout(m,source),who=repColumn(m,data)||m.agent;
          const key=JSON.stringify([data.headerIndex,who]);
          if(seen.has(key))continue;
          seen.add(key);
          yield {file:{...source,...data,source,who},who};
        }
      }
    }
    for(const {file,who} of inputs()){
      for(const raw of file.rows||[]){
        if(++count%400===0)await checkpoint();
        const name=raw[who]||(typeof individualReportRepresentative==='function'&&individualReportRepresentative(raw,{agentHeader:who}));
        const id=resolveIdentityFromRow(raw,name);
        if(!id.key||!name||(!id.stable&&typeof isLikelyFullName==='function'&&!isLikelyFullName(name)))continue;
        const key=repKey(name);
        if(!byName.has(key))byName.set(key,new Set());
        if(id.stable)byName.get(key).add(id.key);
        if(!people.has(id.key))people.set(id.key,{...id,raw,keyName:key});
        add(result,file,raw,id.key);
      }
    }
    for(const [key,id] of people){
      const ids=byName.get(id.keyName);
      if(id.stable||!ids.size)continue;
      for(const [file,map] of result){
        if(ids.size===1)for(const raw of map.get(key)||[])add(result,file,raw,[...ids][0]);
        map.delete(key);
      }
      people.delete(key);
    }
    return {result,people};
  }
  function field(m,ctx,key,end,windows){
    const vals=[],range=windows&&m.range!=='all'?windowFor(m,end):null;
    for(const [file,map] of ctx.result){
      const source=file.source||file;
      if(!uses(m,source))continue;
      const data=layout(m,source);
      if(file.source&&(file.headerIndex!==data.headerIndex||file.who!==(repColumn(m,data)||m.agent)))continue;
      const header=m.matchBy?column(m,source):m.column;
      for(const row of map.get(key)||[]){
        const d=m.date?parseDate(row[m.date]):null;
        if(range&&(!d||d<range[0]||new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime()>range[1]))continue;
        const raw=row[header];
        let value=number(raw,m.pct);
        // A real row with an empty cell is different from an absent representative.
        if(value==null&&m.matchBy&&m.agg==='last')value=String(raw??'').trim();
        if(value!=null)vals.push({value,time:d?.getTime()||0});
      }
    }
    if(!vals.length)return null;
    if(m.agg==='count')return vals.length;
    if(m.agg==='last')return vals.reduce((a,b)=>a.time>b.time?a:b).value;
    const total=vals.reduce((t,v)=>t+v.value,0);
    return m.agg==='sum'?total:total/vals.length;
  }
  function compare(a,c){
    if(a==null)return null;
    const s=norm(a),op=c.op;
    if(unary(op))return op==='blank'?!s:!!s;
    if(!s||!validCondition(c))return null;
    if(op==='contains'||op==='notContains')return s.includes(norm(c.value))===(op==='contains');
    const b=number(c.value),x=finite(a)?a:number(a);
    if(op==='eq'||op==='neq'){
      const equal=x!=null&&b!=null?Math.abs(x-b)<1e-8:s===norm(c.value);
      return op==='eq'?equal:!equal;
    }
    if(x==null||b==null)return null;
    if(rangeOp(op)){
      const end=number(c.value2);
      return (x>=Math.min(b,end)&&x<=Math.max(b,end))===(op==='between');
    }
    return ({lt:x<b,lte:x<=b,gt:x>b,gte:x>=b})[op]??null;
  }
  function group(g,values){
    if(!g.items?.length)return null;
    const flags=g.items.map(c=>c.items?group(c,values):compare(values.get(c.metric),c));
    if(g.logic==='or')return flags.includes(true)?true:flags.includes(null)?null:false;
    return flags.includes(false)?false:flags.includes(null)?null:true;
  }
  function evaluate(rule,ctx,key,end){
    const p=rule.plan,values=new Map(),tokens=new Map(),audit=[];
    for(const m of enabledMetrics(p,p.enabled)){
      let v=null;
      if(m.kind==='field')v=field(m,ctx,key,end,p.windows);
      else if(m.kind==='coaching'){
        const last=coachMatch({repKey:key},rule,end).latestMatch;
        if(last)v=Math.floor((end-last.date)/86400000);
      }else{
        const a=values.get(m.left),b=m.constant?number(m.constant):values.get(m.right);
        if(finite(a)&&finite(b))v=({add:a+b,sub:a-b,mul:a*b,div:b?a/b:null,rate:b?100*a/b:null})[m.op];
      }
      v=finite(v)?Math.round(v*1e8)/1e8:typeof v==='string'?v:null;
      values.set(m.id,v);
      const display=v==null?null:typeof v==='string'?v:String(+v.toFixed(2))+(m.pct||m.op==='rate'?'%':'');
      tokens.set(m.name,display);
      audit.push(m.name+' '+(display===''?'(blank)':display??'unavailable'));
    }
    const gate=p.mode==='points'?true:group(p.filter,values);
    let score=0;
    const bands=new Set();
    if(p.mode!=='conditions')for(const c of p.points){
      if(c.band&&bands.has(c.band))continue;
      const pass=compare(values.get(c.metric),c);
      if(pass==null){score=null;break;}
      if(pass){score+=Number(c.points);if(c.band)bands.add(c.band);audit.push((+c.points>=0?'+':'')+c.points+' pts');}
    }
    if(p.mode!=='conditions')tokens.set('Score',score);
    const target=targetFor(p),qualified=!!gate&&(p.mode==='conditions'||score>=+p.minimum);
    const value=target.flag?Number(qualified):values.get(target.id);
    const missing=gate==null||score==null||!finite(value);
    const pass=!missing&&qualified;
    const goal=target.goal,gap=Math.max(0,(goal-value)*(target.direction==='lower'?-1:1));
    const displayValue=target.flag?(missing?'Unavailable':pass?'Matched':'Cleared'):tokens.get(p.metrics.find(m=>m.id===target.id)?.name);
    return {values,tokens,audit,score,pass,missing,value,displayValue,goal,severity:p.mode==='conditions'?gap/Math.max(1,Math.abs(goal)):score/Math.max(1,Math.abs(+p.minimum))};
  }
  function description(p){
    const names=new Map(p.metrics.map(m=>[m.id,m.name]));
    const op={...operators,lt:'<',gt:'>',lte:'≤',gte:'≥',eq:'=',neq:'≠'};
    const show=c=>c.items?'('+c.items.map(show).join(c.logic==='or'?' OR ':' AND ')+')':(names.get(c.metric)||'?')+' '+op[c.op]+(unary(c.op)?'':' '+c.value)+(rangeOp(c.op)?' and '+c.value2:'');
    return [p.mode!=='points'?show(p.filter):'',p.mode!=='conditions'?'Score ≥ '+p.minimum+' · '+p.points.map(c=>show(c)+' ('+c.points+' pts)').join(', '):''].filter(Boolean).join(' AND ');
  }
  function ordering(rule,e){
    const p=rule.plan;
    if(!p?.prioritize&&!active(rule))return undefined;
    return {priority:+p.priority||3,limit:Math.max(0,Math.floor(+p.limit||0)),rank:p.rank,
      severity:e?.severity,score:e?.score,custom:e?.values.get(p.rank),summary:e?.audit.join(' · ')};
  }
  function tiers(rules){
    if(!rules.some(g=>g.order))return false;
    for(const g of rules){
      const cap=g.order?.limit||Infinity;
      const rank=x=>x.rankValue+(Math.max(1,x.streak)-1)*0.25;
      g.rows.sort((a,b)=>rank(b)-rank(a)||b.streak-a.streak||a.repName.localeCompare(b.repName));
      g.rows.filter(r=>!r.recovered).forEach((r,i)=>r.topSlot=i<cap);
      let n=0;
      for(const row of g.rows)row.bucket=row.recovered?'Progress':row.supported?'Coached · follow-up':++n<=cap?'Vitals':'Non-Vitals';
    }
    rules.sort((a,b)=>(b.order?.priority||3)-(a.order?.priority||3));
    return true;
  }
  function bucketInfo(ev,last){
    const o=ev.order||{},gap=Math.max(0,(ev.goal-ev.result)*(ev.direction==='lower'?-1:1));
    const base=o.severity??gap/Math.max(1,Math.abs(ev.goal||0));
    return {supported:!!last&&!last.checklist,summary:o.summary,rankValue:o.rank==='streak'?0:o.rank==='high'?+ev.result:o.rank==='low'?-ev.result:o.custom??base};
  }
  
  function trigger(rule,x,rep){
    const p=rule.plan,values=new Map(x.values),tokens=new Map(x.tokens);
    if(p.scoreMessages&&p.mode!=='conditions')values.set('score',x.score);
    else tokens.delete('Score');
    tokens.set('FirstName',String(rep.fullName||rep.repName||rep.name||'').split(/\s+/)[0]);
    tokens.set('Coach',rep.coach||rep.coachName);
    const blocked=new Set(),matches=[];
    for(const m of p.messages.filter(m=>m.enabled).sort((a,b)=>+b.priority- +a.priority)){
      const test=group(m.filter,values);
      let missing=test==null;
      const text=m.mode==='suppress'?'':m.body.replace(/\{([^{}]+)\}/g,(_,key)=>{
        const value=tokens.get(key);
        if(value==null||value==='')missing=true;
        return value??'';
      });
      const pass=test&&!missing&&!blocked.has(m.id)&&(m.mode==='suppress'||!!text.trim());
      if(pass&&['replace','suppress'].includes(m.mode))for(const [id,on] of Object.entries(m.targets))if(on&&!matches.some(h=>h.id===id&&h.pass))blocked.add(id);
      matches.push({...m,text,pass,missing});
    }
    return matches.filter(m=>!blocked.has(m.id));
  }
  function apply(rule,x,rep,ruleIndex,concerns,strengths,diagnostics){
    const list=trigger(rule,x,rep);
    for(const [sideName,arr] of [['strength',strengths],['concern',concerns]]){
      if(list.some(m=>m.pass&&['replace','suppress'].includes(m.mode)&&m.targets[sideName])){
        const i=arr.findIndex(c=>c.rule===rule);
        if(i>=0){arr[i].diagnostic.reason='Replaced by a message rule';arr.splice(i,1);}
      }
      for(const m of list.filter(m=>m.side===sideName).sort((a,b)=>Number(a.mode==='fallback')-Number(b.mode==='fallback'))){
        const pass=!!m.pass&&(m.mode!=='fallback'||!arr.some(c=>c.rule===rule));
        const diagnostic={ruleId:rule.id,ruleTitle:rule.title,side:sideName,enabled:true,pass,missing:m.missing,condition:m.name,reason:pass?m.mode:m.missing?'Missing measure':'Not selected',score:+m.priority};
        diagnostics.push(diagnostic);
        if(!pass||m.mode==='suppress')continue;
        const observation={value:x.value,raw:x.value,isPercent:false,formatted:x.tokens.get(rule.plan.metrics.find(v=>v.id===rule.plan.target)?.name)||''};
        arr.push({rule,ruleIndex,title:m.name,sideName,side:{message:m.text,variables:[],threshold:''},observation,score:+m.priority,diagnostic});
      }
    }
  }
  return {rawSheet,layout,candidates,headers,column,repColumn,operators,rangeOp,unary,sourceMode,sourceReady,validCondition,targetFor,inferPercent,leaves,trigger,apply,description,active,mapped,matches,sourceChecks,issue,index,evaluate,compare,group,ordering,tiers,bucketInfo,number};
})();

// One draft, rendered next to the matching, placement and message settings it extends.
globalThis.QPlan=(()=>{
  'use strict';
  let p,id,dirty=false,revision=0;
  let editing=new Set(),advancedOpen=false,sourcesOpen=false;
  const byId=name=>document.getElementById(name);
  const clone=x=>JSON.parse(JSON.stringify(x));
  const group=()=>({logic:'and',items:[]});
  const condition=()=>({metric:p.metrics[0]?.id||'',op:'lt',value:'',points:'10',band:''});
  const fresh=()=>({autoTarget:true,metrics:[],messages:[],points:[],filter:group(),priority:'3',limit:'',rank:'balanced',mode:'conditions',minimum:'60',direction:'higher',goal:'',target:''});
  const modes={conditions:'Conditions',points:'Weighted points',hybrid:'Conditions + points'};
  const scoring=()=>!!p?.enabled&&els.ruleType?.value==='multiHeader';
  const sentence=()=>scoring()?'Multi-file scoring · '+(QScore.description(p).replace(/\(\)/g,'Add a condition')||'Choose your measures'):'';
  const counts=()=>Object.fromEntries(['concern','strength'].map(key=>[key,p?.messages.filter(m=>m.enabled&&m.side===key).length||0]));
  function jump(name){
    const node=byId(name);if(!node)return;
    for(let el=node;el;el=el.parentElement)if(el.tagName==='DETAILS')el.open=true;
    const h=document.querySelector('.ruleEditorHero');
    const offset=h&&getComputedStyle(h).position==='sticky'?h.getBoundingClientRect().height:0;
    node.style.scrollMarginTop=(offset+18)+'px';
    node.scrollIntoView({block:'start',inline:'nearest'});
  }
  function load(rule){
    if(typeof document==='undefined'||!byId('qPlan'))return;
    id=rule?.id;p=clone(rule?.plan||fresh());dirty=!!rule?.plan;revision++;
    editing=new Set();advancedOpen=false;sourcesOpen=false;
    byId('qTest').replaceChildren();
    draw();
  }
  function read(rule){if(p&&dirty&&(!id||rule.id===id))rule.plan=clone(p);}
  function sync(){
    if(!p)return;
    const advanced=scoring(),multi=els.ruleType?.value==='multiHeader';
    byId('qpRowRules').hidden=advanced;
    for(const b of byId('qPlan').querySelectorAll('.qpSwitch button'))b.setAttribute('aria-pressed',String(b.classList.contains('qpSelected')));
    byId('qpSourceNote').hidden=!advanced;
    byId('qpRowRules').classList.toggle('hidden',advanced);
    byId('qpSource').classList.toggle('qpLinked',advanced);
    if(multi){
      const total=currentRule()?.criteria?.length||0;
      byId('criteriaSectionState').textContent=advanced?modes[p.mode]:total+' row condition'+(total===1?'':'s');
      byId('identitySectionState').textContent=advanced?p.metrics.filter(m=>m.kind==='field').length+' mapped columns':els.ruleBaseName.value?'File matched':'Needs filename';
      byId('ruleEditorSubtitle').textContent=advanced?'Match by representative across report files':els.ruleBaseName.value?'Match file or sheet containing '+els.ruleBaseName.value:'Choose a file or set up multi-file scoring.';
    }
    byId('qpPriorityBadge').textContent=advanced||p.prioritize?'Priority '+p.priority+' · '+(p.limit||'All')+' per coach':'Default';
    const line=byId('qpSentence');if(line)line.textContent=sentence();
    updateIndividualRuleSectionState();
  }
  function changed(){
    dirty=true;revision++;
    const out=byId('qTest');
    if(out.textContent)out.textContent='Settings changed. Test again to update results.';
    if(state.ruleStudio){state.ruleStudio.dirty=true;state.ruleStudio.revision++;refreshRuleStudioSummary();}
    else{rulesetDraftDirty=true;updateRulesetStatus();}
    WeeklyFlow.editorChanged();sync();autoSaveRuleEdit();
  }
  function draw(){
    if(!p)return;
    if(byId('qpAdvanced')&&id===state.currentRuleId){advancedOpen=byId('qpAdvanced').open;sourcesOpen=byId('qpSources')?.open;}
    const bindings=[],actions=[],files=state.dashboardFiles.filter(f=>f.status!=='error');
    const upload=byId('qpUploadStatus');
    if(upload)upload.textContent=files.length+' report sheet'+(files.length===1?'':'s')+' loaded';
    const e=s=>esc(String(s??''));
    const options=(items,v)=>Object.entries(items).map(([key,name])=>'<option value="'+e(key)+'" '+(String(v)===key?'selected':'')+'>'+e(name)+'</option>').join('');
    const button=(label,fn,css='')=>'<button type="button" class="btn '+css+'" data-act="'+(actions.push(fn)-1)+'">'+e(label)+'</button>';
    const field=(o,k,label,choices,type='text',refresh=false)=>{
      const n=bindings.push({o,k,refresh,choices})-1,attr=' data-bind="'+n+'" data-field-key="'+e(k)+'" aria-label="'+e(label)+'"',v=o[k]??'';
      const list=Array.isArray(choices)?choices:null;
      const html=choices&&!list?'<select'+attr+'>'+options(choices,v)+'</select>':
        type==='area'?'<textarea rows="4"'+attr+'>'+e(v)+'</textarea>':
        '<input type="'+type+'"'+attr+(type==='checkbox'?(v?' checked':''):' value="'+e(v)+'"')+(list?' list="qp'+n+'"':'')+(k==='headerRow'?' min="1" step="1" placeholder="Auto"':k==='limit'?' min="1" step="1" placeholder="All"':'')+'>'+
        (list?'<datalist id="qp'+n+'">'+suggestions(list)+'</datalist>':'');
      return type==='checkbox'?'<label class="qpToggle">'+html+e(label)+'</label>':'<label>'+e(label)+html+'</label>';
    };
    const suggestions=list=>[...new Set(list.filter(Boolean))].map(x=>'<option value="'+e(x)+'"></option>').join('');
    const check=(o,k,s,refresh=false)=>field(o,k,s,null,'checkbox',refresh);
    const row=(...a)=>'<div class="qpRow">'+a.join('')+'</div>';
    const box=s=>'<div class="qpBox">'+s+'</div>';
    const remove=(a,x)=>button('Remove',()=>a.splice(a.indexOf(x),1),'qpRemove');
    const measures=(a=p.metrics)=>Object.fromEntries([['','Choose measure'],...a.map(m=>[m.id,m.name])]);
    const cond=(c,opts=measures())=>field(c,'metric','Measure',opts)+field(c,'op','Compare',{lt:'<',lte:'≤',gt:'>',gte:'≥',eq:'=',neq:'≠'})+field(c,'value','Threshold');
    const build=(g,opts,depth=0)=>box(row(field(g,'logic','Match',{and:'All · AND',or:'Any · OR'}),button('+ Condition',()=>g.items.push(condition())),depth<5?button('+ Group',()=>g.items.push(group())):'')+
      g.items.map(c=>c.items?build(c,opts,depth+1)+remove(g.items,c):row(cond(c,opts),remove(g.items,c))).join(''));
    const columns=m=>{
      const tabs=files.filter(f=>QScore.sourceMode(m)==='sheet'||!m.book||QScore.matches({...m,matchBy:'file'},f));
      const matched=tabs.filter(f=>QScore.matches(m,f));
      return {sheets:tabs.map(f=>f.sheetName),matched,headers:matched.flatMap(f=>QScore.headers(QScore.layout(m,f)))};
    };
    const metric=(m,i)=>{
      const {sheets,headers}=columns(m),previous=measures(p.metrics.slice(0,i));
      return '<div class="qpBox" id="qpMeasure'+i+'">'+row('<b class="qpNumber">'+(i+1)+'</b>',field(m,'name','Measure label'),remove(p.metrics,m))+
        (m.kind==='field'?row(field(m,'book','Workbook contains',files.map(f=>f.workbookName||f.fileName)),field(m,'sheet','Worksheet',sheets))+
          row(field(m,'agent','Rep column',headers),field(m,'column','Value column',headers),check(m,'pct','Percentage'))+
          row(field(m,'agg','Combine rows',{last:'Latest / last row',sum:'Sum',avg:'Average',count:'Numeric count'}),field(m,'date','Date column',headers),
            p.windows?field(m,'range','Window',{all:'Uploaded rows',week:'Report week',previous:'Previous week',days:'Last N days',month:'Month to date',custom:'Date range'},'text',true)+
              (m.range==='days'?field(m,'days','Days'):m.range==='custom'?field(m,'from','From',null,'date')+field(m,'to','Through',null,'date'):''):''):
          m.kind==='formula'?row(field(m,'left','Measure',previous),field(m,'op','Calculate',{rate:'÷ as %',div:'÷',mul:'×',add:'+',sub:'−'}),field(m,'right','By measure',previous),field(m,'constant','Or fixed number')):'Days since last matching coaching. No dated match is unavailable.')+'</div>';
    };
    function add(kind){
      let n=p.metrics.length+1;
      while(p.metrics.some(m=>m.name==='Measure '+n))n++;
      p.metrics.push({kind,id:uid(),name:'Measure '+n,book:'',sheet:'',agent:els.ruleAgentHeader.value||'Agent Name',column:'',range:'all',agg:'last',op:kind==='formula'?'rate':'',left:'',right:''});
      if(p.metrics.length===1)p.target=p.metrics[0].id;
      return 'qpMeasure'+(p.metrics.length-1);
    }
    // Each row edits its own source in place. Metric IDs remain stable for messages,
    // saved reports and formulas, but users do not need to create a measure first.
    const sourceTypes={file:'File name',sheet:'Sheet name',both:'File and sheet name'};
    const shortOp={...QScore.operators,lt:'<',lte:'≤',gt:'>',gte:'≥',eq:'=',neq:'≠'};
    const findMetric=c=>p.metrics.find(m=>m.id===c.metric);
    const allRows=()=>[...QScore.leaves(p.filter),...p.points];
    const hasRef=m=>allRows().some(c=>c.metric===m.id)||
      p.messages.some(msg=>QScore.leaves(msg.filter).some(c=>c.metric===m.id)||msg.body?.includes('{'+m.name+'}'))||
      p.metrics.some(x=>x.left===m.id||x.right===m.id)||p.rank===m.id||(!p.autoTarget&&m.id===p.target);
    function prune(rows){
      const removed=new Set(rows.map(c=>c.metric));
      p.metrics=p.metrics.filter(m=>!removed.has(m.id)||!m.matchBy||hasRef(m));
    }
    function directName(m){
      const base=(m.column||'').replace(/[{}]/g,'').trim()||'New column';
      let name=base,n=2;
      const used=new Set(['score','firstname','coach',...p.metrics.filter(x=>x!==m).map(x=>x.name.toLowerCase())]);
      while(used.has(name.toLowerCase()))name=base+' '+n++;
      return name;
    }
    function updateSource(m,c){
      if(!m?.matchBy)return;
      const name=directName(m);
      if(m.name!==name){
        const old='{'+m.name+'}';
        for(const msg of p.messages)if(msg.body)msg.body=msg.body.split(old).join('{'+name+'}');
        m.name=name;
      }
      m.pct=QScore.inferPercent(m,c);
    }
    function createRow(items,original){
      const src=original&&findMetric(original);
      const m=src?clone(src):{kind:'field',matchBy:'file',headerIncludes:true,book:'',sheet:'',column:'',agent:'Agent Name',range:'all',agg:'last',pct:false};
      if(m.kind==='field'){
        m.id=uid();m.matchBy=QScore.sourceMode(m);m.name=directName(m);p.metrics.push(m);
      }
      const c={...(original?clone(original):condition()),metric:m.id,value2:original?.value2||''};
      items.splice(original?items.indexOf(original)+1:items.length,0,c);
      editing.add(c);
      return 'qpDirect'+allRows().indexOf(c);
    }
    // Repair saved placeholder conditions without replacing valid calculations.
    if(scoring()){
      if(p.mode!=='points'&&!p.filter.items.length)createRow(p.filter.items);
      for(const c of allRows())if(!findMetric(c)){
        const source=[];
        createRow(source);
        editing.delete(source[0]);
        c.metric=source[0].metric;
        editing.add(c);
      }
    }
    function removeRow(items,c){
      const children=c.items?QScore.leaves(c):[c];
      items.splice(items.indexOf(c),1);
      children.forEach(item=>editing.delete(item));prune(children);
    }
    const ready=(m,c)=>m&&(m.kind!=='field'||QScore.sourceReady(m)&&m.column?.trim())&&QScore.validCondition(c);
    function origin(m){
      if(!m)return 'Choose a source';
      if(m.kind!=='field')return m.kind==='formula'?'Calculation':'Coaching';
      const mode=QScore.sourceMode(m);
      return [mode!=='sheet'?'File · '+m.book:'',mode!=='file'?'Sheet · '+m.sheet:''].filter(Boolean).join('  /  ');
    }
    function status(m){
      if(!m||m.kind!=='field'||!QScore.sourceReady(m))return '';
      if(!files.length)return 'Upload report files in Step 1 or type a header now.';
      const tabs=files.filter(f=>QScore.matches(m,f));
      if(!tabs.length)return 'No matching file or sheet loaded.';
      if(m.headerRow&&!tabs.some(f=>QScore.layout(m,f).headers.length))return 'No headers on row '+m.headerRow+'. Select another row or clear to detect automatically.';
      if(tabs.some(f=>QScore.candidates(m,f).length>1))return 'Several headers match. Choose a full header.';
      const n=tabs.filter(f=>!m.column||QScore.column(m,f)!=null).length;
      if(tabs.length===1){
        const f=tabs[0],detected=(QScore.layout(m,f).headerIndex??0)+1+(f[QScore.rawSheet]?.firstRow||0);
        return (m.headerRow?'Header row ':'Detected header row ')+detected+' · '+(m.column?(QScore.column(m,f)||'Header not found'):'Choose a header');
      }
      if(!n)return 'Header not found in the matching reports.';
      return n+' matching sheet'+(n===1?'':'s')+(n>1?' · Use both names to narrow the match.':'');
    }
    const opValue=c=>shortOp[c.op]+(QScore.unary(c.op)?'':' '+c.value)+(QScore.rangeOp(c.op)?' and '+c.value2:'');
    const pickerOptions=(label,list)=>'<option value="">'+e(label)+'</option>'+[...new Set(list.filter(Boolean))].map(x=>'<option>'+e(x)+'</option>').join('');
    function pick(m,key,label,list){
      const index=bindings.length;
      return field(m,key,label,list)+'<label>Choose '+(key==='book'?'uploaded file':'header')+
        '<select aria-label="Choose '+(key==='book'?'uploaded file':'header')+'" data-pick="'+index+'">'+pickerOptions('Select from list…',list)+'</select></label>';
    }
    function rowOptions(tabs,selected){
      const rows=new Map();
      for(const f of tabs){
        const raw=f[QScore.rawSheet];
        if(!raw?.aoa)continue;
        for(let i=0;i<Math.min(50,raw.aoa.length);i++){
          const sample=raw.aoa[i].filter(v=>String(v??'').trim()).slice(0,3).join(' · ').slice(0,85);
          if(sample)rows.set(i+1+raw.firstRow,sample);
        }
      }
      if(+selected>0&&!rows.has(+selected))rows.set(+selected,'Manual selection');
      return '<option value="">Auto-detect</option>'+[...rows].map(([n,title])=>'<option value="'+n+'"'+(n===+selected?' selected':'')+'>'+n+' — '+e(title)+'</option>').join('');
    }
    const sourceFields=(m,c)=>{
      const mode=QScore.sourceMode(m),{sheets,headers,matched}=columns(m);
      const proxy={mode};
      const selection=field(proxy,'mode','Match by',sourceTypes,'text',true);
      bindings.at(-1).source=m;
      const source=row(selection,mode==='sheet'?'':pick(m,'book','File name includes',files.map(f=>f.workbookName||f.fileName)),
        mode==='file'?'':field(m,'sheet','Sheet name includes',sheets));
      const index=bindings.length;
      const override=field(m,'headerRow','Header row (blank for auto)',null,'number');
      return source+row(pick(m,'column','Header',headers),field(c,'op','Operator',QScore.operators,'text',true))+
        row(override,'<label>Choose header row<select aria-label="Choose header row" data-pick="'+index+'" data-rows>'+rowOptions(matched,m.headerRow)+'</select></label>')+
        '<div class="qpSourceStatus" aria-live="polite">'+e(status(m))+'</div>';
    };
    function directRow(c,items,points){
      const m=findMetric(c),index=allRows().indexOf(c),key='qpDirect'+index;
      const open=editing.has(c)||!ready(m,c);
      const actions=button('Duplicate',()=>createRow(items,c))+button('Remove',()=>removeRow(items,c),'qpRemove');
      const wrap=s=>'<section class="qpDirect" id="'+key+'">'+s+'</section>';
      if(!open)return wrap('<div class="qpSummary"><div><small>'+e(origin(m))+'</small><b>'+e(m.column||m.name)+' '+e(opValue(c))+(points?' · '+e(c.points)+' pts':'')+'</b></div>'+
        row(button('Edit',()=>{editing.add(c);return key;}),actions)+'</div>');
      const src=m?.kind==='field'?sourceFields(m,c):
        row(field(c,'metric','Calculation',measures()),field(c,'op','Operator',QScore.operators,'text',true));
      const values=QScore.unary(c.op)?'':row(field(c,'value','Value'),QScore.rangeOp(c.op)?field(c,'value2','Value 2'):'');
      const score=points?row(field(c,'points','Points ±',null,'number'),field(c,'band','Band (optional)')):'';
      const done=()=>{
        if(!ready(m,c)){toast('Enter the source, header and comparison values.');return false;}
        editing.delete(c);
      };
      return wrap('<div class="qpDirectTitle">'+(points?'Point condition':'Condition')+' '+(index+1)+'</div>'+
        src+values+score+row(button('Done',done,'blue'),actions));
    }
    const extraMetrics=p.metrics.filter(m=>m.kind!=='field');
    function directGroup(g,level=0){
      const children=g.items.map((c,i)=>(i?'<div class="qpJoin">'+(g.logic==='or'?'OR':'AND')+'</div>':'')+
        (c.items?'<div class="qpNested">'+directGroup(c,level+1)+button('Remove group',()=>removeRow(g.items,c),'qpRemove')+'</div>':directRow(c,g.items,false))).join('');
      return row(field(g,'logic',level?'Match this group':'Match representatives when',{and:'All conditions are met (AND)',or:'Any condition is met (OR)'},'text',true))+
        children+row(button('+ Add condition',()=>createRow(g.items),'blue'),
        level<5?button('+ Add AND/OR group',()=>{const sub=group();sub.logic=g.logic==='and'?'or':'and';g.items.push(sub);return createRow(sub.items);}):'',
        extraMetrics.length?button('+ Calculated condition',()=>{const c={...condition(),metric:extraMetrics[0].id};g.items.push(c);editing.add(c);}):'');
    }
    const weighted=p.mode!=='conditions';
    function advancedControls(){
      const toggles={weighted,pointsOnly:p.mode==='points',calculations:p.calculations||extraMetrics.length>0,tracking:!p.autoTarget};
      const toggle=(k,label,cb)=>{
        const markup=check(toggles,k,label,true);bindings.at(-1).toggle=cb;return markup;
      };
      const pointOptions=toggle('weighted','Enable weighted point scoring',on=>{p.mode=on?'hybrid':'conditions';})+
        (weighted?'<div class="qpBox">'+toggle('pointsOnly','Qualify by points alone',on=>{p.mode=on?'points':'hybrid';})+
        '<p>Leave the band blank to add every matching row. Rows in the same band award the first match only.</p>'+
        p.points.map(c=>directRow(c,p.points,true)).join('')+
        row(button('+ Add point condition',()=>createRow(p.points)),field(p,'minimum','Minimum score',null,'number'),check(p,'scoreMessages','Use score in messages',true))+'</div>':'');
      const dates=check(p,'windows','Use different date ranges',true);
      const calculations=toggle('calculations','Add calculated measurements',on=>{p.calculations=on;})+
        (toggles.calculations?row(button('+ Calculation',()=>add('formula')),button('+ Days since coaching',()=>add('coaching'))):'');
      const track=toggle('tracking','Choose a specific coaching target',on=>{p.autoTarget=!on;})+
        (!p.autoTarget?row(field(p,'target','Coaching target',measures()),field(p,'goal','Goal'),field(p,'direction','Better when',{higher:'Higher',lower:'Lower'})):'');
      const settings=p.metrics.map((m,i)=>{
        if(m.kind!=='field')return metric(m,i);
        if(!allRows().some(c=>c.metric===m.id))return metric(m,i);
        const {headers}=columns(m);
        return box('<b>'+e(m.name)+'</b>'+row(field(m,'agent','Representative header',headers),field(m,'agg','Combine rows',{last:'Latest / last row',sum:'Sum',avg:'Average',count:'Numeric count'}),field(m,'date','Date column',headers))+
          (p.windows?row(field(m,'range','Window',{all:'Uploaded rows',week:'Report week',previous:'Previous week',days:'Last N days',month:'Month to date',custom:'Date range'},'text',true),
            m.range==='days'?field(m,'days','Days'):m.range==='custom'?field(m,'from','From',null,'date')+field(m,'to','Through',null,'date'):''):''));
      }).join('');
      return '<details class="qpHelp qpAdvanced" id="qpAdvanced"'+(advancedOpen?' open':'')+'><summary>Advanced settings</summary>'+
        pointOptions+dates+calculations+track+'<details class="qpHelp" id="qpSources"'+(sourcesOpen||p.windows||extraMetrics.length?' open':'')+'><summary>Column settings and calculations</summary>'+
        settings+row(button('+ File column',()=>add('field')))+'</details></details>';
    }
    const destOptions=()=>state.rules.filter(r=>r.id!==id&&r.id!==state.currentRuleId).map(r=>'<option value="'+e(r.id)+'">'+e(r.title)+'</option>').join('');
    const selectDest=(key)=>'<select aria-label="Destination rule" id="qpCopy'+key+'"><option value="">Choose destination rule</option>'+destOptions()+'</select>';
    const destination=key=>state.rules.find(r=>r.id===byId('qpCopy'+key).value);
    const copyPanel=(key,label,fn)=>'<details class="qpHelp"><summary>'+e(label)+'</summary>'+row(selectDest(key),button('Copy to rule',fn))+'</details>';
    const copyBase=async side=>{
      const dest=destination(side);
      if(!dest)return toast('Choose another rule first.');
      if(state.parkedRuleDrafts?.has(dest.id))return toast('Save the destination draft first.');
      const copy=clone(dest),config=QualtricsIndividualMessages.normalizeRuleConfig(copy);
      if(!confirm('Replace the original '+side+' settings in '+dest.title+' with this copy?'))return;
      config[side]=clone(individualRuleFormSnapshot(currentRule())[side]);
      copy.individualMessage=config;
      if(!await saveRuleObj(copy,{background:true,fullRender:false,preview:false,commitStudio:true,expected:studioDefinition(dest)}))return toast('Check the destination coaching settings.');
      toast('Copied '+side+' to '+dest.title+'.');
    };
    const copyExtra=async (m,i)=>{
      const dest=destination(i);
          if(!dest)return toast('Choose a destination rule first.');
          if(state.parkedRuleDrafts?.has(dest.id))return toast('Save the destination draft first.');
          const copy=clone(dest),plan=copy.plan||fresh(),msg=clone(m),ids=new Map();
          for(const src of p.metrics){
            const metric=clone(src);metric.id=uid();
            if(metric.left)metric.left=ids.get(metric.left);
            if(metric.right)metric.right=ids.get(metric.right);
            const same=plan.metrics.find(x=>x.name===src.name);
            if(same&&JSON.stringify({...same,id:''})!==JSON.stringify({...metric,id:''}))return toast('Different measure named '+src.name+'. Rename it before copying.');
            if(!same)plan.metrics.push(metric);
            ids.set(src.id,same?.id||metric.id);
          }
          const remap=g=>g.items.forEach(c=>c.items?remap(c):c.metric=ids.get(c.metric)||c.metric);
          remap(msg.filter);msg.id=uid();msg.targets={concern:m.targets.concern,strength:m.targets.strength};
          msg.enabled=false;plan.messages.push(msg);copy.plan=plan;
      if(!await saveRuleObj(copy,{background:true,fullRender:false,preview:false,commitStudio:true,expected:studioDefinition(dest)}))return toast('Check the destination coaching settings.');
      toast('Copied disabled. Review the triggers and enable this message in '+dest.title+'.');
    };
    const advanced=scoring(),multi=els.ruleType.value==='multiHeader';
    const targets=m=>[['concern','Original concern'],['strength','Original strength'],...p.messages.filter(x=>x!==m).map(x=>[x.id,x.name])];
    const choices=measures();
    if(p.scoreMessages&&p.mode!=='conditions')choices.score='Weighted score';
    const tokens=['FirstName','Coach',...p.metrics.map(x=>x.name),...(choices.score?['Score']:[])];
    const quickSource=i=>files.length?'<details class="qpHelp qpQuick" '+(p.metrics.length?'':'open')+'><summary>Use a column from a report</summary>'+
      row('<label>Report sheet<select data-sheet><option value="">Select file and sheet</option>'+files.map((f,n)=>'<option value="'+n+'">'+e([f.workbookName||f.fileName,f.sheetName].filter(Boolean).join(' / '))+'</option>').join('')+'</select></label>',
        '<label>Value column<select data-column disabled><option>Choose a report</option></select></label>')+
      row('<label class="qpToggle"><input type="checkbox" data-pct>Percentage</label>',
        '<button type="button" data-quick="'+i+'" class="btn">Use column</button>')+'</details>':'';
    const message=(m,i)=>{
      const targeted=['replace','suppress'].includes(m.mode);
      return '<article class="qpMessage" id="qpMessage'+i+'">'+
        row(field(m,'name','Message name'),check(m,'enabled','Enabled'),remove(p.messages,m))+
        row(field(m,'side','Show in',{concern:'Concerns',strength:'Strengths'},'text',true),field(m,'priority','Priority · high first',null,'number'))+
        field(m,'mode','When triggered',{append:'Add to box',replace:'Replace selected',suppress:'Suppress selected',fallback:'Only if box empty'},'text',true)+
        (targeted?'<fieldset><legend>Which messages?</legend>'+targets(m).map(([k,v])=>check(m.targets,k,v)).join('')+'</fieldset>':'')+
        '<h4>Trigger</h4>'+quickSource(i)+
        (p.metrics.length||choices.score?build(m.filter,choices):'<p>Choose a file column to start. You can use it for other messages in this rule.</p>')+
        row(button(p.metrics.length?'Manage measures':'+ Add file column',()=>p.metrics.length?'qpMeasures':add('field'),'qpLink'))+
        (m.mode==='suppress'?'':field(m,'body','Individual message',null,'area')+
          row('<select aria-label="Insert variable" data-token="'+i+'"><option value="">Insert variable…</option>'+tokens.map(t=>'<option>'+e(t)+'</option>').join('')+'</select>',
          '<button type="button" class="btn" data-expand aria-expanded="false">Expand</button>'))+
        copyPanel(i,'Copy this message to another rule',()=>copyExtra(m,i))+'</article>';
    };
    function extras(side,label){
      const addMessage=()=>{
        const filter=group();filter.items.push({...condition(),op:side==='strength'?'gte':'lt'});
        let n=2;while(p.messages.some(m=>m.name===label+' '+n))n++;
        p.messages.push({id:uid(),name:label+' '+n,side,enabled:true,filter,body:'',priority:3,targets:{},mode:'append'});
        return 'qpMessage'+(p.messages.length-1);
      };
      return copyPanel(side,'Copy original '+side+' to another rule',()=>copyBase(side))+
        p.messages.map((m,i)=>m.side===side?message(m,i):'').join('')+
        button('+ Add another '+side,addMessage,'qpAdd');
    }
    const sharedMeasures=advanced||p.metrics.length||p.messages.length;
    const measureTools=row(button('+ File column',()=>add('field'),'blue'),button('+ Calculation',()=>add('formula')),button('+ Days since coaching',()=>add('coaching')));
    const ranking={balanced:'Severity + persistence',streak:'Longest streak',high:'Highest value',low:'Lowest value'};
    if(advanced)for(const m of p.metrics)ranking[m.id]=m.name+' · high first';
    const priorityChoices={'5':'5 · Critical','4':'4 · High','3':'3 · Standard','2':'2 · Development','1':'1 · Supplemental'};
    const rating=advanced||p.prioritize?String(p.priority||3):'';
    const markup={
      qpEmailPriority:'<label>Weekly email priority<select id="qpRulePriority" data-field-key="priority">'+
        (advanced?'':'<option value="">Default · 3 Standard</option>')+
        Object.entries(priorityChoices).reverse().map(([key,name])=>'<option value="'+key+'"'+(key===rating?' selected':'')+'>'+name+'</option>').join('')+
        '</select><span class="qpHint">Higher ratings appear first in each email section.</span></label>',
      qPlan:multi?'<div class="qpSwitch">'+row(
        button('Single-file conditions',()=>{p.enabled=false;},!advanced?'qpSelected':''),
        button('Multi-file scoring',()=>{
          if(!p.enabled&&!p.target&&!p.goal)p.autoTarget=true;
          p.enabled=true;
          if(!p.filter.items.length&&p.mode!=='points')createRow(p.filter.items);
        },advanced?'qpSelected':''))+
        '<div class="qpHint">'+(advanced?'Choose a file and header or type part of each name. Clear the header row for automatic detection. Use 15% for percentages.':'Use columns from the same row. For multiple workbooks, calculations or points, choose Multi-file scoring.')+'</div></div>':'',
      qpMeasures:sharedMeasures&&!advanced?'<h3>'+(advanced?'Measures and sources':'Measures for individual messages')+'</h3>'+
        '<p class="qpHint">Use the files in step 2. Enter 15 for 15%. Give each measure a short name.</p>'+
        row(check(p,'windows','Different timelines',true),button('Refresh sources',()=>{draw();return false;},'qpLink'))+
        p.metrics.map(metric).join('')+measureTools+
        (!advanced&&p.messages.length?row(button('Back to messages',()=> 'individualRuleSection','qpLink')):''):'',
      qpQualification:advanced?(p.mode==='points'?'<p>Weighted points determine who qualifies.</p>':directGroup(p.filter))+
        advancedControls()+'<p id="qpSentence" class="qpHint"></p>':'',
      qpCheck:advanced||p.messages.length?row(button(advanced?'Test scoring and messages':'Test extra messages',test,'blue')):'',
      qpPriority:(!advanced?check(p,'prioritize','Customize weekly priority and Vitals',true):'')+
        (advanced||p.prioritize?row(field(p,'limit','Vitals per coach',null,'number'),field(p,'rank','Rank by',ranking))+
        '<p class="qpHint">Higher priorities appear first. Leave the limit blank for all. Extra matches stay in Non-Vitals. Recently coached reps appear under the same rule in Vitals, in Coached · follow-up.</p>':''),
      qpConcern:extras('concern','Concern'),qpStrength:extras('strength','Strength')
    };
    function input(ev){
      const t=ev.target,b=bindings[t.dataset.bind];if(!b)return;
      const {o,k}=b;
      o[k]=t.type==='checkbox'?t.checked:t.value;
      if(b.toggle)b.toggle(o[k]);
      if(b.source)b.source.matchBy=o[k];
      const card=t.closest('.qpDirect');
      if(card){
        const c=allRows()[Number(card.id.slice('qpDirect'.length))],m=c&&findMetric(c);
        if(m?.kind==='field'){
          if(k==='column')m.headerIncludes=true;
          if(!m.matchBy&&['book','sheet','column'].includes(k))m.matchBy=QScore.sourceMode(m);
          if(['column','value','value2','op'].includes(k))updateSource(m,c);
          const info=card.querySelector('.qpSourceStatus');if(info)info.textContent=status(m);
        }
      }
      if(k==='column'&&card){
        const index=p.metrics.indexOf(o);
        for(const option of document.querySelectorAll('.qpMount select option'))if(option.value===o.id)
          option.textContent=o.name+(option.parentElement.dataset.fieldKey==='rank'?' · high first':'');
        for(const menu of document.querySelectorAll('[data-token]'))if(menu.options[index+3])menu.options[index+3].textContent=o.name;
        for(const [j,entry] of bindings.entries())if(entry.k==='body'){
          const area=document.querySelector('.qpMount textarea[data-bind="'+j+'"]');
          if(area&&area.value!==entry.o.body)area.value=entry.o.body;
        }
      }
      if(k==='book'||k==='sheet'||k==='headerRow'){
        const {sheets,headers,matched}=columns(o);
        if(card){
          const menu=card.querySelector('[data-rows]');
          if(menu)menu.innerHTML=rowOptions(matched,o.headerRow);
          const col=card.querySelector('input[data-field-key="column"]')?.dataset.bind;
          const picker=card.querySelector('select[data-pick="'+col+'"]');
          if(picker)picker.innerHTML=pickerOptions('Select from list…',headers);
        }
        for(const [i,other] of bindings.entries())if(other.o===o&&['sheet','column','date','agent'].includes(other.k))
          if(byId('qp'+i))byId('qp'+i).innerHTML=suggestions(other.k==='sheet'?sheets:headers);
      }
      if(k==='name'&&p.metrics.includes(o)){
        for(const option of document.querySelectorAll('.qpMount select option'))if(option.value===o.id)
          option.textContent=o.name+(option.parentElement.dataset.fieldKey==='rank'?' · high first':'');
      }
      changed();
    }
    function change(ev){
      const t=ev.target,b=bindings[t.dataset.bind];
      if(t.dataset.pick!=null){
        const target=t.closest('.qpDirect').querySelector('input[data-bind="'+t.dataset.pick+'"]');
        if(t.value||t.hasAttribute('data-rows')){
          target.value=t.value;
          target.dispatchEvent(new Event('input',{bubbles:true}));
        }
        if(!t.hasAttribute('data-rows'))t.value='';
        return;
      }
      if(t.hasAttribute('data-sheet')){
        const select=t.closest('.qpQuick').querySelector('[data-column]'),file=files[t.value];
        select.disabled=!file;
        select.innerHTML='<option value="">Choose column</option>'+(file?.headers||[]).map(h=>'<option>'+e(h)+'</option>').join('');
        return;
      }
      if(t.dataset.token!=null&&t.value){
        const area=t.closest('.qpMessage').querySelector('textarea');
        area.setRangeText('{'+t.value+'}',area.selectionStart,area.selectionEnd,'end');
        area.dispatchEvent(new Event('input',{bubbles:true}));area.focus();t.value='';
      }else if(b?.refresh){
        const target=t.closest('.qpMessage')?.id;
        draw();
        if(b.k==='side'&&target)jump(target);
      }else if(b?.k==='name'){
        // Keep variable choices in sync without replacing the field being edited.
        const idx=p.metrics.indexOf(b.o);
        if(idx>=0)for(const menu of document.querySelectorAll('[data-token]'))menu.options[idx+3].textContent=b.o.name;
        for(const flag of document.querySelectorAll('.qpMessage input[type=checkbox]'))
          if(flag.dataset.fieldKey===b.o.id)flag.parentElement.lastChild.textContent=b.o.name;
      }
    }
    async function click(ev){
      const t=ev.target;
      if(t.hasAttribute('data-quick')){
        const panel=t.closest('.qpQuick'),file=files[panel.querySelector('[data-sheet]').value],column=panel.querySelector('[data-column]').value;
        if(!file||!column)return toast('Select a report and a column first.');
        const pct=panel.querySelector('[data-pct]').checked;
        let measure=p.metrics.find(m=>m.kind==='field'&&QScore.matches(m,file)&&m.column===column&&!!m.pct===pct);
        if(!measure){
          add('field');measure=p.metrics.at(-1);
          const name=column.replace(/[{}]/g,'').trim()||'Measure';
          let label=name,n=1;
          while(['score','firstname','coach',...p.metrics.slice(0,-1).map(m=>m.name.toLowerCase())].includes(label.toLowerCase()))label=name+' '+(++n);
          const headers=file.headers||[],agent=headers.includes(measure.agent)?measure.agent:headers.find(h=>/^(agent|rep|representative|associate|employee)( name)?$|^name$/i.test(h))||measure.agent;
          Object.assign(measure,{name:label,book:file.workbookName||file.fileName,sheet:file.sheetName||'',column,agent,pct});
        }
        const msg=p.messages[+t.dataset.quick],items=msg.filter.items;
        const slot=items.find(c=>!c.items&&!c.value);
        if(slot)slot.metric=measure.id;
        else items.push({...condition(),metric:measure.id,op:msg.side==='strength'?'gte':'lt'});
        changed();draw();jump('qpMessage'+t.dataset.quick);return;
      }
      if(t.hasAttribute('data-expand')){
        const area=t.closest('.qpMessage').querySelector('textarea'),open=t.getAttribute('aria-expanded')!=='true';
        area.style.height=open?'45vh':'';t.textContent=open?'Shrink':'Expand';t.setAttribute('aria-expanded',String(open));return;
      }
      const fn=actions[t.dataset.act];if(!fn)return;
      try{
        const result=fn();if(result?.then){await result;return;}
        if(result===false)return;
        if(result==='qpMeasures'||result==='individualRuleSection'){
          if(advanced&&result==='qpMeasures')jump('qpSources');else jump(result);return;
        }
        changed();draw();
        if(typeof result==='string'&&byId(result)){
          jump(result);byId(result).querySelector('input')?.select();
        }
      }catch(err){toast(err.message);}
    }
    for(const [key,html] of Object.entries(markup)){
      const node=byId(key);
      node.innerHTML=html;node.hidden=!html;
      node.oninput=input;node.onchange=change;node.onclick=click;
    }
    byId('qpRulePriority').onchange=event=>{
      const rating=event.target.value;
      p.prioritize=!!rating;
      p.priority=rating||'3';
      changed();draw();
    };
    const extra=byId('qpAdvanced'),sources=byId('qpSources');
    if(extra)extra.ontoggle=()=>{if(extra.isConnected)advancedOpen=extra.open;};
    if(sources)sources.ontoggle=()=>{if(sources.isConnected)sourcesOpen=sources.open;};
    sync();
  }
  async function test(){
    const out=byId('qTest'),seq=++revision,rule=readRuleForm(),plan=clone(p),active=scoring();
    rule.plan=plan;
    const files=state.dashboardFiles.filter(f=>f.status!=='error');
    const current=()=>seq===revision;
    const end=parseDate(els.reportDate.value)||new Date();
    out.textContent='Checking uploaded reports…';
    jump('qTest');
    try{
      const issue=QScore.issue(plan,files,active);
      if(!active&&!plan.metrics.length){out.textContent='Add a report column for the message trigger first.';return;}
      if(issue){out.textContent=issue;return;}
      const ctx=await QScore.index(files,[rule],allStarBridgeYield);
      let n=0,missing=0,i=0;
      const people=[],lines=[];
      for(const [key,person] of ctx.people){
        const x=QScore.evaluate(rule,ctx,key,end);
        if(x.pass)n++;if(x.missing)missing++;
        people.push({repKey:key,repName:person.name,fullName:person.name,coach:state.teamMap.get(key)?.coach});
        lines.push(person.name+' — '+(active?(x.missing?'Missing':x.pass?'Qualified':'Excluded')+' · ':'')+x.audit.join(' · '));
        if(++i%250===0){await allStarBridgeYield();if(!current())return;}
      }
      if(!current())return;
      out.textContent=i+' evaluated'+(active?' · '+n+' qualified · '+missing+' missing':'');
      if(!i){out.textContent+=' · Check the report files and representative column.';return;}
      const details=document.createElement('div');
      details.className='qpEvidence';details.textContent=lines.join('\n');
      out.append(details);
      const picker=document.createElement('select'),display=document.createElement('div');
      picker.setAttribute('aria-label','Check individual message');
      people.forEach((person,i)=>picker.add(new Option(person.repName,i)));
      out.append('Check individual message',picker,display);
      const roster=QualtricsIndividualMessages.buildRosterIndex(state.individualRosterRows||[]);
      const context=await buildIndividualRunContext({representatives:people},[rule],files,{get aborted(){return !current();}});
      if(!current())return;
      const resolver=createIndividualResolver(end,context);
      picker.onchange=()=>{
        const result=QualtricsIndividualMessages.evaluateRepresentative(people[Number(picker.value)],[rule],roster,resolver,individualTemplateFromForm());
        display.textContent=[...result.concernMessages.map(t=>'Concern · '+t),...result.strengthMessages.map(t=>'Strength · '+t),...result.errors].join('\n')||'No message triggered.';
      };
      picker.onchange();
    }catch(err){if(current())out.textContent=err.message||String(err);}
  }
  return {read,load,test,draw,jump,sync,scoring,counts,sentence};
})();
