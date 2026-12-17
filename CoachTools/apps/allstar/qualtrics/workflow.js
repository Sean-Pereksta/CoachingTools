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
  function matchingRules(name,rules){
    const low=String(name||'').toLowerCase();
    return rules.filter(rule=>!['statRule','statCount','coachingCorrective'].includes(rule.ruleType)&&rule.baseName&&low.includes(String(rule.baseName).toLowerCase()));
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
  return {EMAIL_COLUMNS,EMAIL_BODY_COLUMNS,emailFields,fingerprint,rulesetStatus,matchingRules,matchesSearch,invalidateSearch,COACHING_NEEDS_COLUMNS,coachingNeedsRows,coachingNeedsCsv};
});

/* Cross-workbook measures use percentage points internally. Index each selected sheet
   once per run, keeping source rows separate even when the column names coincide. */
globalThis.QScore=(()=>{
  'use strict';
  const norm=v=>String(v??'').trim().toLowerCase(), finite=Number.isFinite;
  const active=r=>r?.plan?.enabled && r.ruleType==='multiHeader';
  const matches=(m,f)=>!!norm(m.book)&&norm(f.workbookName||f.fileName).includes(norm(m.book))&&(!m.sheet||norm(f.sheetName)===norm(m.sheet));
  const mapped=(r,f)=>r.plan?.metrics?.some(m=>m.kind==='field'&&matches(m,f));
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
  function issue(p,files,scoring=true){
    const ids=new Set(),names=new Set(['score','firstname','coach']);
    for(const m of p.metrics){
      if(!norm(m.name)||names.has(norm(m.name))||/[{}]/.test(m.name))return 'Use a distinct label for each measure.';
      names.add(norm(m.name));
      if(m.kind==='field'){
        const tabs=files.filter(f=>matches(m,f));
        if(!tabs.length)return 'Missing source for '+m.name;
        if(new Set(tabs.map(f=>f.sheetName)).size>1&&!m.sheet)return 'Choose a sheet for '+m.name;
        const dated=p.windows&&m.range!=='all';
        if(dated&&m.range==='custom'&&(!parseDate(m.from)||!parseDate(m.to)||m.from>m.to))return 'Check dates for '+m.name;
        if(dated&&m.range==='days'&&!(+m.days>0))return 'Enter days for '+m.name;
        for(const key of [m.column,m.agent,...(dated?[m.date]:[])]){
          if(!key||tabs.some(f=>!(f.headers||Object.keys(f.rows[0]||{})).includes(key)))return 'Check '+(key||'column')+' for '+m.name;
        }
      }else if(m.kind==='formula'&&(!ids.has(m.left)||(!ids.has(m.right)&&!m.constant)))return 'Choose earlier measures for '+m.name;
      ids.add(m.id);
    }
    if(!scoring)return '';
    if(p.limit!==''&&(!Number.isInteger(+p.limit)||+p.limit<=0))return 'Enter a positive whole number of Vitals or leave blank.';
    if(!ids.has(p.target))return 'Select a coaching measure.';
    if(number(p.goal)==null)return 'Enter a target goal in points (15 for 15%).';
    const bad=g=>!g.items.length||g.items.some(c=>c.items?bad(c):!ids.has(c.metric)||number(c.value)==null);
    if(p.mode!=='points'&&bad(p.filter))return 'Complete the qualification conditions.';
    if(p.mode!=='conditions'&&(!p.points.length||p.points.some(c=>!ids.has(c.metric)||number(c.value)==null||number(c.points)==null)||number(p.minimum)==null))return 'Complete the point conditions and minimum.';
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
    for(const file of files){
      const sources=rules.flatMap(r=>r.plan?.metrics||[]).filter(m=>matches(m,file));
      if(!sources.length)continue;
      for(const raw of file.rows||[]){
        if(++count%400===0)await checkpoint();
        const name=raw[sources[0].agent]||individualReportRepresentative(raw,{agentHeader:sources[0].agent});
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
      if(!matches(m,file))continue;
      for(const row of map.get(key)||[]){
        const d=m.date?parseDate(row[m.date]):null;
        if(range&&(!d||d<range[0]||new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime()>range[1]))continue;
        const value=number(row[m.column],m.pct);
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
    const b=number(c.value);
    if(!finite(a)||b==null)return null;
    return ({lt:a<b,lte:a<=b,gt:a>b,gte:a>=b,eq:a===b,neq:a!==b})[c.op]??null;
  }
  function group(g,values){
    if(!g.items?.length)return null;
    const flags=g.items.map(c=>c.items?group(c,values):compare(values.get(c.metric),c));
    if(g.logic==='or')return flags.includes(true)?true:flags.includes(null)?null:false;
    return flags.includes(false)?false:flags.includes(null)?null:true;
  }
  function evaluate(rule,ctx,key,end){
    const p=rule.plan,values=new Map(),tokens=new Map(),audit=[];
    for(const m of p.metrics){
      let v=null;
      if(m.kind==='field')v=field(m,ctx,key,end,p.windows);
      else if(m.kind==='coaching'){
        const last=coachMatch({repKey:key},rule,end).latestMatch;
        if(last)v=Math.floor((end-last.date)/86400000);
      }else{
        const a=values.get(m.left),b=m.constant?number(m.constant):values.get(m.right);
        if(finite(a)&&finite(b))v=({add:a+b,sub:a-b,mul:a*b,div:b?a/b:null,rate:b?100*a/b:null})[m.op];
      }
      v=finite(v)?Math.round(v*1e8)/1e8:null;
      values.set(m.id,v);
      const display=v==null?null:String(+v.toFixed(2))+(m.pct||m.op==='rate'?'%':'');
      tokens.set(m.name,display);
      audit.push(m.name+' '+(display??'unavailable'));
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
    const value=values.get(p.target),missing=gate==null||score==null||!finite(value);
    const pass=!missing&&gate&&(p.mode==='conditions'||score>=+p.minimum);
    const goal=number(p.goal),gap=Math.max(0,(goal-value)*(p.direction==='lower'?-1:1));
    return {values,tokens,audit,score,pass,missing,value,goal,severity:p.mode==='conditions'?gap/Math.max(1,Math.abs(goal)):score/Math.max(1,Math.abs(+p.minimum))};
  }
  function description(p){
    const names=new Map(p.metrics.map(m=>[m.id,m.name]));
    const op={lt:'<',gt:'>',lte:'≤',gte:'≥',eq:'=',neq:'≠'};
    const show=c=>c.items?'('+c.items.map(show).join(c.logic==='or'?' OR ':' AND ')+')':(names.get(c.metric)||'?')+' '+op[c.op]+' '+c.value;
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
  return {trigger,apply,description,active,mapped,matches,issue,index,evaluate,compare,group,ordering,tiers,bucketInfo,number};
})();

// One draft, rendered next to the matching, placement and message settings it extends.
globalThis.QPlan=(()=>{
  'use strict';
  let p,id,dirty=false,revision=0;
  const byId=name=>document.getElementById(name);
  const clone=x=>JSON.parse(JSON.stringify(x));
  const group=()=>({logic:'and',items:[]});
  const condition=()=>({metric:p.metrics[0]?.id||'',op:'lt',value:'',points:'10',band:''});
  const fresh=()=>({metrics:[],messages:[],points:[],filter:group(),priority:'3',limit:'',rank:'balanced',mode:'conditions',minimum:'60',direction:'higher',goal:'',target:''});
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
    const bindings=[],actions=[],files=state.dashboardFiles.filter(f=>f.status!=='error');
    const e=s=>esc(String(s??''));
    const options=(items,v)=>Object.entries(items).map(([key,name])=>'<option value="'+e(key)+'" '+(String(v)===key?'selected':'')+'>'+e(name)+'</option>').join('');
    const button=(label,fn,css='')=>'<button type="button" class="btn '+css+'" data-act="'+(actions.push(fn)-1)+'">'+e(label)+'</button>';
    const field=(o,k,label,choices,type='text',refresh=false)=>{
      const n=bindings.push({o,k,refresh,choices})-1,attr=' data-bind="'+n+'" data-field-key="'+e(k)+'" aria-label="'+e(label)+'"',v=o[k]??'';
      const list=Array.isArray(choices)?choices:null;
      const html=choices&&!list?'<select'+attr+'>'+options(choices,v)+'</select>':
        type==='area'?'<textarea rows="4"'+attr+'>'+e(v)+'</textarea>':
        '<input type="'+type+'"'+attr+(type==='checkbox'?(v?' checked':''):' value="'+e(v)+'"')+(list?' list="qp'+n+'"':'')+(k==='limit'?' min="1" step="1" placeholder="All"':'')+'>'+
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
      const tabs=files.filter(f=>QScore.matches({...m,sheet:''},f));
      return {sheets:tabs.map(f=>f.sheetName),headers:tabs.filter(f=>QScore.matches(m,f)).flatMap(f=>f.headers||[])};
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
    const markup={
      qPlan:multi?'<div class="qpSwitch">'+row(
        button('Single-file conditions',()=>{p.enabled=false;},!advanced?'qpSelected':''),
        button('Multi-file scoring',()=>{p.enabled=true;},advanced?'qpSelected':''))+
        '<div class="qpHint">'+(advanced?'Join reports by representative. Your single-file conditions are saved separately.':'Use columns from the same row. For multiple workbooks, calculations or points, choose Multi-file scoring.')+'</div></div>':'',
      qpMeasures:sharedMeasures?'<h3>'+(advanced?'Measures and sources':'Measures for individual messages')+'</h3>'+
        '<p class="qpHint">Use the files in step 2. Enter 15 for 15%. Give each measure a short name.</p>'+
        row(check(p,'windows','Different timelines',true),button('Refresh sources',()=>{draw();return false;},'qpLink'))+
        p.metrics.map(metric).join('')+measureTools+
        (!advanced&&p.messages.length?row(button('Back to messages',()=> 'individualRuleSection','qpLink')):''):'',
      qpQualification:advanced?'<h3>Who qualifies?</h3>'+
        row(field(p,'mode','Scoring method',modes,'text',true),field(p,'target','Coaching target',measures()))+
        row(field(p,'goal','Goal'),field(p,'direction','Better when',{higher:'Higher',lower:'Lower'}))+
        (p.mode==='points'?'':build(p.filter,measures()))+
        (p.mode==='conditions'?'':'<h4>Point rules</h4><p class="qpHint">Use the same band name to award only the first match. Leave it blank to add every match.</p>'+
        p.points.map(c=>box(row(cond(c))+row(field(c,'points','Points ±'),field(c,'band','Band'),remove(p.points,c)))).join('')+
        row(button('+ Point condition',()=>p.points.push(condition())),field(p,'minimum','Minimum score'),check(p,'scoreMessages','Use score in messages',true)))+
        '<p id="qpSentence" class="qpHint"></p>':'',
      qpCheck:advanced||p.messages.length?row(button(advanced?'Test scoring and messages':'Test extra messages',test,'blue')):'',
      qpPriority:(!advanced?check(p,'prioritize','Customize weekly priority and Vitals',true):'')+
        (advanced||p.prioritize?row(field(p,'priority','Rule priority',{'5':'5 · Critical','4':'4 · High','3':'3 · Standard','2':'2 · Development','1':'1 · Supplemental'}),field(p,'limit','Vitals per coach',null,'number'),field(p,'rank','Rank by',ranking))+
        '<p class="qpHint">Higher priorities appear first. Leave the limit blank for all. Extra matches stay in Non-Vitals. Recently coached reps appear in follow-up.</p>':''),
      qpConcern:extras('concern','Concern'),qpStrength:extras('strength','Strength')
    };
    function input(ev){
      const t=ev.target,b=bindings[t.dataset.bind];if(!b)return;
      const {o,k}=b;
      o[k]=t.type==='checkbox'?t.checked:t.value;
      if(k==='book'||k==='sheet'){
        const {sheets,headers}=columns(o);
        for(const [i,other] of bindings.entries())if(other.o===o&&['sheet','column','date','agent'].includes(other.k))
          byId('qp'+i).innerHTML=suggestions(other.k==='sheet'?sheets:headers);
      }
      if(k==='name'&&p.metrics.includes(o)){
        for(const option of document.querySelectorAll('.qpMount select option'))if(option.value===o.id)
          option.textContent=o.name+(option.parentElement.dataset.fieldKey==='rank'?' · high first':'');
      }
      changed();
    }
    function change(ev){
      const t=ev.target,b=bindings[t.dataset.bind];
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
        if(result==='qpMeasures'||result==='individualRuleSection'){jump(result);return;}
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
