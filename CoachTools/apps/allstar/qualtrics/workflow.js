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

globalThis.QPlan=(()=>{
  let p,id,dirty=false;
  const clone=x=>JSON.parse(JSON.stringify(x));
  const group=()=>({logic:'and',items:[]});
  const condition=()=>({metric:p.metrics[0]?.id||'',op:'lt',value:'',points:'10',band:''});
  const fresh=()=>({metrics:[],messages:[],points:[],filter:group(),priority:'3',limit:'',rank:'balanced',mode:'conditions',minimum:'60',direction:'higher',goal:'',target:''});
  const host=()=>document.getElementById('qPlan');
  function load(rule){
    if(typeof document==='undefined'||!host())return;
    id=rule?.id;p=clone(rule?.plan||fresh());dirty=!!rule?.plan;
    draw();
  }
  function read(rule){if(p&&dirty&&(!id||rule.id===id))rule.plan=clone(p);}
  function changed(){dirty=true;if(!state.ruleStudio)rulesetDraftDirty=true;autoSaveRuleEdit();}
  function draw(){
    const root=host(), bindings=[],actions=[],files=state.dashboardFiles.filter(f=>f.status!=='error');
    const e=s=>esc(String(s??''));
    const button=(label,fn)=>'<button type="button" class="btn" data-act="'+(actions.push(fn)-1)+'">'+e(label)+'</button>';
    const field=(o,k,label,options,type='text',refresh=false)=>{
      const n=bindings.push({o,k,refresh})-1,attr=' data-bind="'+n+'"',v=o[k]??'';
      const list=Array.isArray(options)?options:null;
      let html=options&&!list?'<select'+attr+'>'+Object.entries(options).map(([key,name])=>'<option value="'+e(key)+'" '+(v===key?'selected':'')+'>'+e(name)+'</option>').join('')+'</select>':
        type==='area'?'<textarea rows="4"'+attr+'>'+e(v)+'</textarea>':
        '<input type="'+type+'"'+attr+(type==='checkbox'?(v?' checked':''):' value="'+e(v)+'"')+(list?' list="qp'+n+'"':'')+'>'+
        (list?'<datalist id="qp'+n+'">'+[...new Set(list.filter(Boolean))].map(x=>'<option value="'+e(x)+'"></option>').join('')+'</datalist>':'');
      return '<label>'+e(label)+html+'</label>';
    };
    const check=(o,k,s)=>field(o,k,s,null,'checkbox',true);
    const row=(...a)=>'<div class="qpRow">'+a.join('')+'</div>';
    const box=s=>'<div class="qpBox">'+s+'</div>';
    const remove=(a,x)=>button('Remove',()=>a.splice(a.indexOf(x),1));
    const measures=(a=p.metrics)=>Object.fromEntries([['','Choose measure'],...a.map(m=>[m.id,m.name])]);
    const cond=(c,opts=measures())=>field(c,'metric','Measure',opts)+field(c,'op','Compare',{lt:'<',lte:'≤',gt:'>',gte:'≥',eq:'=',neq:'≠'})+field(c,'value','Threshold');
    const build=(g,opts,depth=0)=>box(row(field(g,'logic','Match',{and:'All · AND',or:'Any · OR'}),button('+ Condition',()=>g.items.push(condition())),depth<5?button('+ Group',()=>g.items.push(group())):'')+
      g.items.map(c=>c.items?build(c,opts,depth+1)+remove(g.items,c):row(cond(c,opts),remove(g.items,c))).join(''));
    const metric=(m,i)=>{
      const tabs=files.filter(f=>QScore.matches({...m,sheet:''},f)),cols=tabs.filter(f=>QScore.matches(m,f)).flatMap(f=>f.headers||[]);
      const previous=measures(p.metrics.slice(0,i));
      return box(row(field(m,'name','Measure label'),remove(p.metrics,m))+
        (m.kind==='field'?row(field(m,'book','Workbook contains',files.map(f=>f.workbookName||f.fileName), 'text',true),field(m,'sheet','Worksheet',tabs.map(f=>f.sheetName),'text',true),field(m,'agent','Rep column',cols),field(m,'column','Value column',cols))+
          row(field(m,'agg','Combine rows',{last:'Latest / last row',sum:'Sum',avg:'Average',count:'Numeric count'}),check(m,'pct','Percentage'),field(m,'date','Date column',cols),
            p.windows?field(m,'range','Window',{all:'Uploaded rows',week:'Report week',previous:'Previous week',days:'Last N days',month:'Month to date',custom:'Date range'},'text',true)+
              (m.range==='days'?field(m,'days','Days'):m.range==='custom'?field(m,'from','From',null,'date')+field(m,'to','Through',null,'date'):''):''):
          m.kind==='formula'?row(field(m,'left','Measure',previous),field(m,'op','Calculate',{rate:'÷ as %',div:'÷',mul:'×',add:'+',sub:'−'}),field(m,'right','By measure',previous),field(m,'constant','Or fixed number')):'Days since last matching coaching. No dated match is unavailable.'));
    };
    const add=kind=>p.metrics.push({kind,id:uid(),name:'Measure '+(p.metrics.length+1),book:'',sheet:'',agent:els.ruleAgentHeader.value||'Agent Name',column:'',range:'all',agg:'last',op:kind==='formula'?'rate':'',left:'',right:''});
    const copyBase=async side=>{
      const dest=state.rules.find(r=>r.id===root.querySelector('[data-base-copy]').value);
      if(!dest)return toast('Choose another rule first.');
      if(state.parkedRuleDrafts?.has(dest.id))return toast('Save the destination draft first.');
      const copy=clone(dest),config=QualtricsIndividualMessages.normalizeRuleConfig(copy);
      if(!confirm('Replace the original '+side+' settings in '+dest.title+' with this copy?'))return;
      config[side]=clone(individualRuleFormSnapshot(currentRule())[side]);
      copy.individualMessage=config;
      if(!await saveRuleObj(copy,{background:true,fullRender:false,preview:false,commitStudio:true,expected:studioDefinition(dest)}))return toast('Check the destination coaching settings.');
      toast('Copied '+side+' to '+dest.title+'.');
    };
    const messages=p.messages.map((m,i)=>{
      const targets=[['concern','Original concern'],['strength','Original strength'],...p.messages.filter(x=>x!==m).map(x=>[x.id,x.name])];
      const choices=measures();if(p.scoreMessages&&p.mode!=='conditions')choices.score='Weighted score';
      const tokens=['FirstName','Coach',...p.metrics.map(x=>x.name),...(choices.score?['Score']:[])];
      return box(row(field(m,'name','Message '+(i+1)),field(m,'side','Send to',{concern:'Concerns',strength:'Strengths'}),field(m,'priority','Priority',null,'number'),check(m,'enabled','Enabled'),remove(p.messages,m))+
        row(field(m,'mode','When triggered',{append:'Add to box',replace:'Replace selected',suppress:'Suppress selected',fallback:'Only if box empty'},'text',true),
          ['replace','suppress'].includes(m.mode)?targets.map(([k,v])=>check(m.targets,k,v)).join(''):'')+
        build(m.filter,choices)+(m.mode==='suppress'?'':field(m,'body','Individual message',null,'area')+
          row('<select data-token="'+i+'"><option value="">Insert variable…</option>'+tokens.map(t=>'<option>'+e(t)+'</option>').join('')+'</select>',
          button('Expand / shrink',()=>{m.large=!m.large;})))+
        row('<select aria-label="Copy to rule" data-copy="'+i+'"><option value="">Choose destination rule</option>'+state.rules.filter(r=>r.id!==id).map(r=>'<option value="'+e(r.id)+'">'+e(r.title)+'</option>').join('')+'</select>',
        button('Duplicate to rule',async()=>{
          const dest=state.rules.find(r=>r.id===root.querySelector('[data-copy="'+i+'"]').value);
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
          await saveRuleObj(copy,{background:true,fullRender:false,preview:false,commitStudio:true,expected:studioDefinition(dest)});toast('Copied disabled. Check targets and score settings in '+dest.title+'.');
        })));
    }).join('');
    root.innerHTML='<p>Upload report sheets first. Use 15 for 15%. Measures are shared only within this rule.</p>'+
      row(check(p,'enabled','Use multi-file scoring'),check(p,'prioritize','Set weekly priority'),check(p,'windows','Different timelines'))+
      (p.enabled||p.prioritize?row(field(p,'priority','Priority · 5 first',{'5':'5 · Critical','4':'4 · High','3':'3 · Standard','2':'2 · Development','1':'1 · Supplemental'}),field(p,'limit','Vitals per coach · blank for all',null,'number'),field(p,'rank','Rank by',{balanced:'Severity + persistence',streak:'Longest streak',high:'Highest value',low:'Lowest value',...Object.fromEntries(p.metrics.map(m=>[m.id,m.name+' · high first']))})): '')+
      '<h4>Measures</h4>'+p.metrics.map(metric).join('')+row(button('+ File column',()=>add('field')),button('+ Calculation',()=>add('formula')),button('+ Days since coaching',()=>add('coaching')),button('Refresh sources',()=>{}))+
      (p.enabled?'<h4>Weekly qualification</h4><p>For Match conditions across headers rules. Replaces the original row conditions. The target tracks progress.</p>'+
      row(field(p,'target','Coaching target',measures()),field(p,'goal','Goal'),field(p,'direction','Better when',{higher:'Higher',lower:'Lower'}),field(p,'mode','Method',{conditions:'Conditions',points:'Points',hybrid:'Conditions + points'},'text',true))+
      (p.mode==='points'?'':build(p.filter,measures()))+
      (p.mode==='conditions'?'':'<p>Same band name awards only the first matching row. Leave blank to add every match.</p>'+p.points.map(c=>row(cond(c),field(c,'points','Points ±'),field(c,'band','Band'),remove(p.points,c))).join('')+
      row(button('+ Point condition',()=>p.points.push(condition())),field(p,'minimum','Minimum score'),check(p,'scoreMessages','Use score in messages'))):'')+
      (p.enabled?'<p><b>Qualifies when</b> '+e(QScore.description(p))+'</p>':'')+'<h4>Individual messages</h4><p>Each trigger runs independently. Higher priorities resolve replacements first.</p>'+
      row('<select data-base-copy aria-label="Copy original settings to"><option value="">Copy original box to…</option>'+state.rules.filter(r=>r.id!==id).map(r=>'<option value="'+e(r.id)+'">'+e(r.title)+'</option>').join('')+'</select>',button('Duplicate Strength',()=>copyBase('strength')),button('Duplicate Concern',()=>copyBase('concern')))+messages+
      row(button('+ Message',()=>p.messages.push({id:uid(),name:'Message '+(p.messages.length+1),side:'concern',enabled:true,filter:group(),body:'',priority:3,targets:{},mode:'append'})),button('Test measures and messages',test))+'<div id="qTest" role="status"></div>';
    root.querySelectorAll('textarea').forEach(t=>{if(bindings[t.dataset.bind].o.large)t.style.height='45vh';});
    root.oninput=ev=>{
      const b=bindings[ev.target.dataset.bind];if(!b)return;
      b.o[b.k]=ev.target.type==='checkbox'?ev.target.checked:ev.target.value;changed();
    };
    root.onchange=ev=>{
      const t=ev.target,b=bindings[t.dataset.bind];
      if(t.dataset.token!=null&&t.value){
        const area=t.closest('.qpBox').querySelector('textarea');
        area.setRangeText('{'+t.value+'}',area.selectionStart,area.selectionEnd,'end');area.dispatchEvent(new Event('input',{bubbles:true}));area.focus();t.value='';
      }else if(b&&(b.refresh||b.k==='name'))draw();
    };
    root.onclick=async ev=>{
      const fn=actions[ev.target.dataset.act];if(!fn)return;
      try{if(fn===test)return await test();const result=fn();if(result?.then){await result;return;}changed();draw();}
      catch(err){toast(err.message);}
    };
  }
  async function test(){
    const rule=readRuleForm();rule.plan=clone(p);const out=document.getElementById('qTest'),files=state.dashboardFiles.filter(f=>f.status!=='error');
    const problem=QScore.issue(p,files,p.enabled);
    if(problem){out.textContent=problem;return;}
    out.textContent='Checking rows…';
    const ctx=await QScore.index(files,[rule],allStarBridgeYield),end=parseDate(els.reportDate.value)||new Date();
    let n=0,missing=0,i=0;const lines=[];
    for(const [key,person] of ctx.people){
      const x=QScore.evaluate(rule,ctx,key,end);
      if(x.pass)n++;if(x.missing)missing++;
      const msgs=QScore.trigger(rule,x,{fullName:person.name,coach:state.teamMap.get(key)?.coach});
      lines.push(person.name+' — '+(p.enabled?(x.missing?'Missing':x.pass?'Qualified':'Excluded')+' · ':'')+x.audit.join(' · ')+' · '+msgs.map(m=>m.name+' '+(m.pass?'✓ '+m.text:'—')).join(' / '));
      if(++i%250===0)await allStarBridgeYield();
    }
    out.textContent=i+' evaluated'+(p.enabled?' · '+n+' qualified · '+missing+' missing':'')+'\n'+lines.join('\n');
  }
  return {read,load,test};
})();
