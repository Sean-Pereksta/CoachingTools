/* Single point of entry for live weekly reporting. History never reads uploaded rows. */
'use strict';
globalThis.WeeklyFlow = (() => {
  let live, history, timer, running=false, active=null, proof=null, pendingHistory=null;
  const excluded=new Set(), included=new Set();
  const slots=()=>Object.entries(QualtricsKeyIntake.slots);
  const labels={qa:'90-Day QA',coaching:'Documented Coaching',checklist:'Checklist / Correctives',weeklyStats:'Weekly Stats'};
  const hasSlot=id=>!!(state.keySlotInfo?.[id] && state.masterRows[id]?.length && (id==='qa' ? state.keySlotInfo.qa.hasScore : state[id+'Rows']?.length));
  const tables=()=>state.dashboardFiles.filter(f=>f.status!=='error' && f.rows?.length);
  const number=n=>n.toLocaleString();
  const card=(name,value,filter)=>'<'+(filter?'button type="button" data-filter="'+filter+'"':'div')+'><small>'+esc(name)+'</small><strong>'+esc(String(value))+'</strong></'+(filter?'button':'div')+'>';
  function slotCard(id,label,info,file,rows,range){
    const ok=hasSlot(id);
    return '<section data-state="'+(ok?'ok':file?'warn':'empty')+'"><strong>'+esc(labels[id]||label)+'</strong><b>'+
      (ok?'✓ Ready':file?'Check source':'Missing')+'</b><div>'+esc(file||'Choose a source')+'</div><small>'+
      (file?esc([...(info?.sheets||[]),info?.origin,number(rows.length)+' records',range].filter(Boolean).join(' · ')):'CSV, TSV, TXT or Excel')+
      '</small><div class="row"><button class="btn small" data-slot-replace="'+id+'">'+(file?'Replace':'Upload')+'</button>'+
      (file?'<button class="btn small" data-inspect="'+id+'">View</button><button class="btn small" data-remove="'+id+'">Remove</button>':'')+'</div></section>';
  }
  function remove(ids){
    if(!confirm(ids.length===1?'Remove '+labels[ids[0]]+'?':'Clear the four key files? Report uploads, saved rules and history will stay in place.'))return;
    state.keySlotEpoch=(state.keySlotEpoch||0)+1;
    state.allStarCoreImportToken=uid();state.weeklyImportToken=uid();
    for(const session of Object.values(state.incomingBridge||{}))session.port.close();
    state.incomingBridge={};
    if(parent!==window)parent.postMessage({type:'qualtrics-clear-key-files'},'*');
    state.keyBatch?.controller.abort();state.keyBatch=null;renderBatchReview();
    for(const id of ids){clearConnectedSource(id);$(id+'Input').value='';}
    if(ids.includes('coaching')){state.coachingDiagnostics={source:'none',headers:[],received:0,parsed:0,survived:0};$('coachingDiagnosticPanel').replaceChildren();}
    $('qtInspect').querySelector('div').replaceChildren();
    $('qtImportStatus').textContent='Sources removed. Saved rules and history are unchanged.';
    $('keyBatchStatus').textContent='Choose files and review their destinations.';
    state.report=null;state.keyRuleJob=null;
    $('reportBody').replaceChildren();$('keyRuleTestResult').replaceChildren();
    rebuildDerivedMaps();renderOtherRulePicker();renderWeeklyColumnSelectors(currentRule());renderStatCountSelectors(currentRule());
    renderStatCountRuleChips();renderStatRuleChips();renderCoachingCorrectiveRuleChips();
    invalidate('Key files changed. Complete the missing sources to regenerate.');
  }
  function inspect(id){
    const d=$('qtInspect'), rows=state.masterRows[id].slice(0,20).map(r=>r.raw||r);
    const headers=Object.keys(rows[0]||{});
    d.querySelector('div').innerHTML='<h2>'+esc(labels[id])+' · first 20 records</h2><div class="tableWrap"><table><thead><tr>'+
      headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+headers.map(h=>'<td>'+esc(r[h]??'')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
    d.showModal();
  }
  function fileMap(){return WeeklyReviewAdapter.reportFilesByRule();}
  function selected(map=fileMap()){
    return state.rules.filter(r=>isCoreDataRule(r)?state.selectedOtherRuleIds.has(r.id):
      included.has(r.id)||(!excluded.has(r.id)&&map.has(r.id)));
  }
  function choose(ids){
    for(const r of state.rules){
      const on=ids.has(r.id);
      if(isCoreDataRule(r)){if(on)state.selectedOtherRuleIds.add(r.id);else state.selectedOtherRuleIds.delete(r.id);}
      else if(on){excluded.delete(r.id);included.add(r.id);}
      else {if(included.has(r.id)||library.map?.has(r.id))excluded.add(r.id);included.delete(r.id);}
    }
    saveOtherRuleSelection();renderOtherRulePicker();WeeklyReviewAdapter.invalidate();update();
  }
  function treeOptions(){
    const ids=new Set(selected().map(r=>r.id));
    return {selected:ids,onChange(){choose(ids);if(els.ruleTypeFilter.value==='weeklySelected')renderRules();}};
  }
  function issue(r,map){
    if(rulesetDraftDirty&&!state.ruleStudio&&r.id===state.currentRuleId)return 'Save rule changes';
    if(!r.title?.trim())return 'Name this rule';
    if(!r.id)return 'Save this rule first';
    if(isCoreDataRule(r)){
      const missing=ruleKeySources(r).filter(id=>isStatCountRule(r)?!state.masterRows[id]?.length:!hasSlot(id));
      if(missing.length)return 'Missing '+missing.map(id=>labels[id]||id).join(', ');
    }
    if(isStatRule(r))return metricSourceValidation(r.statRule)||(!String(r.statRule.goalRaw??'').trim()?'Set a goal':'');
    if(isStatCountRule(r))return !r.statCount.conditionHeader?'Select a count column':'';
    if(isCoachingCorrectiveRule(r))return ccCoachingPhraseValidation(r,{mark:false}).ok?'':'Check coaching phrases';
    const files=map.get(r.id);
    if(!files?.length)return 'No matching report';
    if(r.plan?.enabled&&QScore.active(r))return QScore.issue(r.plan,files);
    for(const f of files){
      const problem=QualtricsWorkflow.reportHeaderIssue(r,f.headers||Object.keys(f.rows[0]||{}));
      if(problem)return problem;
    }
    return '';
  }
  function keyChecks(rules){
    const required=new Set(rules.flatMap(ruleKeySources));
    const parsed=new Set(rules.filter(r=>!isStatCountRule(r)).flatMap(ruleKeySources));
    if(currentWeeklyStatsFilter().enabled){
      required.add('weeklyStats');
      parsed.add('weeklyStats');
    }
    return [...required].map(id=>{
      // Count rules read the raw column, which may not contain a QA score.
      const ready=!parsed.has(id)?!!state.masterRows[id]?.length:hasSlot(id);
      return [labels[id],ready,'keyfiles'];
    });
  }
  let library={};
  function matches(r,filter){
    return ({weeklySelected:library.requestedIds?.has(r.id),fileMatch:library.map?.has(r.id),
      needsFile:!isCoreDataRule(r)&&!library.map?.has(r.id),issues:library.errors?.has(r.id),pulled:proof?.rules.has(r.id)})[filter]||false;
  }
  // Keep the user's selection intact. A missing upload only affects this run.
  function selection(){
    const map=fileMap(),requested=selected(map),errors=new Map();
    for(const r of state.rules){
      try{
        const why=issue(r,map);
        if(why)errors.set(r.id,why);
      }catch(error){
        console.warn('Skipped Qualtrics rule',r.id,error);
        errors.set(r.id,'Check the saved conditions and source settings');
      }
    }
    const rules=requested.filter(r=>!errors.has(r.id));
    const skipped=requested.filter(r=>errors.has(r.id)).map(r=>({id:r.id,title:r.title,reason:errors.get(r.id)}));
    return {map,errors,rules,skipped,ids:new Set(rules.map(r=>r.id)),requestedIds:new Set(requested.map(r=>r.id))};
  }
  function read(){
    const chosen=selection(),{map,rules,skipped}=chosen,files=tables();
    const week=els.reportDate.value, audience=normalizeReportAudienceSettings({scope:els.reportAudienceScope.value,value:els.reportAudienceValue.value,minPeople:els.minTeamReportReps.value});
    const needsReports=rules.some(ruleNeedsReportFile);
    const keyOnly=rules.length>0&&!needsReports;
    const checks=keyChecks(rules);
    const sources=new Set(rules.flatMap(r=>map.get(r.id)||[]));
    const usedFiles=files.filter(f=>sources.has(f));
    if(keyOnly)checks.push(['Key files only · No report upload needed',true,'reportfiles']);
    if(needsReports)checks.push([usedFiles.length?usedFiles.length+' matching report sheet'+(usedFiles.length===1?'':'s'):'Upload matching report files',!!usedFiles.length,'reportfiles']);
    checks.push(
      [rules.length?rules.length+(rules.length===1?' rule ready':' rules ready'):skipped.length?'No rules ready':'Select rules',!!rules.length,'rules'],
      [week||'Choose week ending',!!week&&ymd(parseDate(week))===week,'qtWeek']);
    if(audience.scope!=='all')checks.push(['Select '+(audience.scope==='org'?'organization':'coach'),!!audience.value,'reportAudienceValue']);
    if(state.coachAliasIndex?.unresolved?.length)checks.push(['Resolve coach names',false,'keyfiles']);
    if(state.hireDateSettings?.filterEnabled&&!state.hireDateByRep.size)checks.push(['Check hire-date mapping',false,'hireDateSource']);
    return {...chosen,week,audience,team:$('qtTeam').value,checks,ok:checks.every(c=>c[1]),files,usedFiles,keyOnly};
  }
  function signature(x){
    return JSON.stringify([x.week,x.team,x.audience,state.evaluationRevision,state.keySlotEpoch,state.keySlotInfo,
      x.files.map(f=>[f.id,f.ruleId,f.fileName,f.rows.length,f.matchSignature]),QualtricsWorkflow.fingerprint(x.rules),x.skipped,
      state.classificationSettings,state.hireDateSettings,state.hireDateByRep.size,state.coachAliasOverrides,state.organizations,
      els.globalCoachLookback.value,currentWeeklyStatsFilter(),state.reportSettings,state.historyRevision]);
  }
  function current(){
    if(!active)return false;
    const x=read();
    return x.ok && active.signature===signature(x);
  }
  function invalidate(message){
    active=null;live?.reset();
    $('weeklyReviewRoot').hidden=$('qtDownloads').hidden=true;
    $('qtRunMessage').textContent=message;
    $('generateWeeklyReport').textContent='Generate Weekly Report';
    schedule();
  }
  function schedule(){
    if(!live)return;
    clearTimeout(timer);timer=setTimeout(update,50);
  }
  function fileChecklist(map,errors){
    const items=[];
    for(const rule of state.rules.filter(QScore.active)){
      let checks;
      try{checks=QScore.sourceChecks(rule.plan,map.get(rule.id)||[]);}
      catch{checks=[];} // The saved rule error is shown alongside the title.
      const rows=checks.map(c=>{
        const needed=[c.book&&'File “'+c.book+'”',c.sheet&&'Sheet “'+c.sheet+'”',c.column&&'Column “'+c.column+'”',
          c.headerRow&&'Header row '+c.headerRow].filter(Boolean).join(' · ');
        const found=c.files.map(f=>[f.workbookName||f.fileName,f.sheetName].filter(Boolean).join(' / ')).join(', ');
        return '<li>'+esc(needed)+' — '+esc(c.problem?'⚠ '+c.problem:'✓ '+found)+'</li>';
      });
      const problem=errors.get(rule.id);
      items.push('<li><strong>'+esc(rule.title)+'</strong> · '+esc(problem||'Ready')+
        (rows.length?'<ul>'+[...new Set(rows)].join('')+'</ul>':'')+'</li>');
    }
    return items.length?'<details class="qt-book" data-checklist><summary>Files needed for multi-file rules ('+items.length+')</summary><ul>'+items.join('')+'</ul></details>':'';
  }
  function update(){
    if(!live)return;
    const x=read();library=x;
    const {map,files,errors,rules,checks}=x;
    $('qtWeek').value=els.reportDate.value;
    const weeks=currentCoachLookbackWeeks(), date=parseDate(x.week);
    if(document.activeElement!==$('qtLookback'))$('qtLookback').value=String(weeks);
    $('qtDateRange').textContent=date ? ymd(coachingDateRange(date,weeks).start)+' through '+x.week+
      ' · Includes matches before the flag and configured checklist incidents.'+
      (rules.some(r=>urgencyCoachingLookbackWeeks(r,weeks)!==weeks)?' Some rules use their own recent coaching window.':'') : '';
    if(active && (!x.ok || signature(x)!==active.signature))invalidate('Report out of date. Regenerate before saving or exporting.');
    if(proof&&proof.key!==signature(x)){proof=null;$('qtEvidence').replaceChildren();}
    const ready=slots().filter(([id])=>hasSlot(id)).length;
    $('qtCount').textContent=ready+' of 4 ready';$('qtReady').value=ready;
    const matched=new Set([...map.values()].flat()), missing=state.dashboardFiles.length-matched.size;
    const ruleStats=card('Total rules',state.rules.length,'all')+card('Selected',x.requestedIds.size,'weeklySelected')+
      card('Matched sheets',matched.size,'fileMatch')+card('Needs attention',errors.size,'issues')+card('Unique reps matched',proof?.count??'Preview','pulled');
    $('qtRuleStats').innerHTML='<div class="qt-stats">'+ruleStats+'</div>';
    const groups=new Map();
    for(const f of state.dashboardFiles){
      const key=f.workbookName||f.fileName;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(f);
    }
    const checklistOpen=$('qtFileStats').querySelector('[data-checklist]')?.open;
    $('qtFileStats').innerHTML='<div class="qt-stats">'+card('Files',groups.size)+card('Worksheets',files.length)+
      card('Records',number(files.reduce((n,f)=>n+f.rows.length,0)))+card('Matching rules',map.size)+card('Needs review',missing)+'</div>'+
      fileChecklist(map,errors)+
      [...groups].map(([name,list])=>'<details class="qt-book"><summary>'+esc(name)+' · '+list.length+' sheets</summary>'+
        list.map(f=>'<p>'+esc(f.sheetName||f.fileName)+' — '+esc(reportSheetStatus(f,state.rules.filter(r=>map.get(r.id)?.includes(f))))+'</p>').join('')+'</details>').join('');
    if(checklistOpen)$('qtFileStats').querySelector('[data-checklist]')?.setAttribute('open','');
    const missingKeys=x.keyOnly||!rules.length?[]:slots().filter(([id])=>!hasSlot(id)).map(([id])=>labels[id]);
    $('qtSkipped').innerHTML=(x.skipped.length?'<details class="qt-book" open><summary>'+x.skipped.length+
      ' skipped this run · saved rules unchanged</summary><ul>'+x.skipped.map(r=>'<li>'+esc(r.title)+' — '+esc(r.reason)+'</li>').join('')+'</ul></details>':'')+
      (missingKeys.length?'<p>Coverage may be incomplete. Unavailable key data: '+esc(missingKeys.join(', '))+'</p>':'');
    $('qtChecks').innerHTML=checks.map(([label,ok,to])=>'<button type="button" class="'+(ok?'qt-ok':'qt-warn')+'" data-go="'+to+'">'+(ok?'✓ ':'! ')+esc(label)+'</button>').join('');
    $('generateWeeklyReport').disabled=running||!x.ok;
    $('reviewReportBtn').disabled=$('exportEmailCoachingNeedsBtn').disabled=running||!x.ok||!!state.emailWorkflowRunning;
    $('qtPreview').disabled=running||!rules.length;
    for(const row of $('ruleList').querySelectorAll('[data-rule-id]')){
      const id=row.dataset.ruleId, slot=row.querySelector('.qt-source');
      if(!slot)continue;
      slot.textContent=errors.get(id) || (map.has(id)?'Matched':'Key files');
      slot.classList.toggle('qt-issue',errors.has(id));
    }
    $('qtDirty').textContent=state.ruleStudio?.dirty?'Unsaved draft':rulesetDraftDirty?'Unsaved changes':'';
    $('qtDiscard').disabled=!$('qtDirty').textContent;
    const satisfied=step=>checks.filter(c=>c[2]===step).every(c=>c[1]);
    const statuses={keyfiles:satisfied('keyfiles'),reportfiles:x.keyOnly||!!x.usedFiles.length,rules:rules.length>0,report:!!active&&!running};
    for(const b of document.querySelectorAll('.tabBtn')){
      b.dataset.state=statuses[b.dataset.tab]?'ok':b.dataset.tab in statuses?'pending':'';
      if(b.dataset.tab===state.activeTab)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');
    }
  }
  function stage(message,percent){
    if(!running)return;
    $('qtRunMessage').textContent=message;
    setProgress(percent,message);
  }
  function modelScope(sc,all,roster,live){
    const {week,audience,ids}=active;
    // With the default minimum, retain quiet weeks, source diagnostics and older commitments.
    if(audience.minPeople===1){
      if(audience.scope!=='org')return sc;
      const coaches=new Set(roster.map(row=>row.coach));
      for(const row of all) coaches.add(row.coach);
      return {...sc,allowedCoaches:[...coaches].filter(coach=>reportAudienceAllowsCoach(coach,audience))};
    }
    // Use only this run's validated matches, grouped by the same owner the model will use.
    const pulled=new Map(), selectedIds=new Set(ids), owners=new Map(roster.map(r=>[r.repId,r]));
    for(const row of live){
      if(row.week!==week || !row.repId || !row.ruleEvidence?.some(r=>selectedIds.has(r.ruleId) && WeeklyReviewModel.eligiblePull(row,r)))continue;
      const {coach,team}=owners.get(row.repId)||row;
      if((sc.team && team!==sc.team)||!reportAudienceAllowsCoach(coach,audience))continue;
      if(!pulled.has(coach))pulled.set(coach,new Set());
      pulled.get(coach).add(row.repId);
    }
    return {...sc,allowedCoaches:[...pulled.keys()].filter(c=>pulled.get(c).size>=audience.minPeople)};
  }
  // Resolve the same checked rule/sheet pairs as Step 3. The original
  // opportunity report owns all email metrics, grouping and ranking.
  function reportSheets(ids,map){
    if(!ids)({map,ids}=selection());
    map=map||fileMap();
    const files=[];
    for(const file of tables()){
      for(const id of ids)if(map.get(id)?.includes(file)){
        files.push(file.ruleId===id ? file : {...file,ruleId:id});
      }
    }
    return files;
  }
  async function opportunityEmails(run,model,roster){
    const ids=new Set(run.ids), files=reportSheets(ids);
    const valid=()=>active===run && current();
    const report=await calculateOpportunityReport({files,ids,team:run.team,audience:run.audience,current:valid});
    if(!valid())throw Error('Inputs changed. Generate the weekly report again.');
    if(!report)throw Error('Check the selected rules and source settings before generating emails.');
    const editions=[];
    if(!report.flagged.length)return editions;
    // Resolve the same representative and rule in the Classic renderer. Never
    // use a display name to cross between employees with different IDs.
    const identity=(rep,rule)=>JSON.stringify([rep,rule]);
    const labels=new Map(model.ruleDetails.map(r=>[identity(r.repId,r.ruleId),r.classification]));
    const links=WeeklyReviewAdapter.identityLinks(roster);
    for(const row of report.flagged){
      const id=links.has(row.repKey)?links.get(row.repKey):row.repKey;
      if(id)row.classification=labels.get(identity(id,row.ruleId));
    }
    function render(coach,rows){
      const executive=coach==null, name=executive?'Executive':coach;
      const title=name+' Coaching Opportunity Review';
      // The classic renderer reads state.report synchronously for the date,
      // population and rule catalog. Never leave it set across a yield.
      const previous=state.report;
      let html;
      try{
        state.report=report;
        const teams=model.byRuleReview?.teams||[],team=teams.find(t=>t.coach===coach);
        html=makeEmailHtml(title,rows,executive,team);
        if(executive&&teams.some(t=>t.tiered))html=html.replace(/<\/body>/i,()=>teams.filter(t=>t.tiered).map(WeeklyRuleMail.coverage).join('')+'</body>');
      }finally{state.report=previous;}
      editions.push({audience:executive?'executive':'coach',coach,week:run.week,cutoff:model.cutoff,
        filename:sanitizeFile(name)+'_'+run.week+'.eml',subject:name+' - Coaching Opportunity Review - '+run.week,
        html,text:WeeklyReviewEmails.opportunityText(html),included:rows.map(r=>({repId:r.repKey,ruleId:r.ruleId,coach:r.coach}))});
    }
    render(null,report.flagged);
    for(const [coach,rows] of report.byCoach){
      await allStarBridgeYield();
      if(!valid())throw Error('Inputs changed. Generate the weekly report again.');
      render(coach,rows);
    }
    return editions;
  }
  function emailFormatChanged(format,canEmail){
    $('qtEmailFormat').value=format;
    $('generateReportBtn').disabled=!canEmail;
    const choice=format==='byRule'?'Weekly by rule':'Classic';
    $('qtRunMessage').textContent='Ready · '+active.week+' · '+active.ids.length+(active.ids.length===1?' rule. ':' rules. ')+(canEmail
      ? 'Generate Email Files downloads the '+choice+' coach and executive ZIP. Nothing is sent.'
      : 'No eligible results for '+choice+'. Choose another format, review Check data or download the workbook.');
  }
  async function generate(){
    if(running)return;
    // Seed settings for auto-selected key rules before capturing the run signature.
    renderOtherRulePicker();
    const x=read();
    if(!x.ok){update();return;}
    const {audience,team,week,rules,usedFiles:files}=x;
    const inputs={rules:structuredClone(rules),classification:structuredClone(state.classificationSettings),skipped:x.skipped,audience,week,team,
      keyFiles:slots().filter(([id])=>state.masterRows[id]?.length).map(([id])=>({slot:id,file:state.masterFileNames[id],sheets:state.keySlotInfo?.[id]?.sheets||[],rows:state.masterRows[id].length})),
      reports:files.map(f=>({file:f.workbookName||f.fileName,sheet:f.sheetName,rows:f.rows.length})),
      lookback:currentCoachLookbackWeeks(),stats:currentWeeklyStatsFilter(),hireDate:{...state.hireDateSettings}};
    const run={signature:signature(x),week,team,audience,ids:[...x.ids],inputs,coach:audience.scope==='coach'?audience.value:'',
      extraScope:audience.scope==='org'?{organization:reportAudienceOrganization(audience.value).name,organizationId:audience.value}:{}};
    running=true;active=run;
    $('weeklyReviewRoot').hidden=$('qtDownloads').hidden=true;
    try{
      update();stage(files.length?'Checking key files and '+files.length+' worksheets…':'Checking key files…',10);
      await allStarBridgeYield();
      if(!current())throw Error('Inputs changed. Please regenerate.');
      await live.generate(run);
      if(!current())throw Error('Inputs changed. Please regenerate.');
      $('weeklyReviewRoot').hidden=$('qtDownloads').hidden=false;
      $('generateWeeklyReport').textContent='Regenerate Report';
      live.setEmailFormat($('qtEmailFormat').value);
    }catch(err){invalidate(err.message||String(err));}
    finally{running=false;setProgress(null);update();}
  }
  function panel(show){
    document.querySelector('.rulesWorkspace').classList.toggle('qt-collapsed',!show);
    $('qtResults').hidden=!show;$('qtPanel').setAttribute('aria-expanded',String(show));
    $('qtPanel').textContent=show?'Hide Results':'Show Results';
  }
  async function preview(){
    panel(true);
    const out=$('qtEvidence'),x=read(),key=signature(x);
    if(!x.rules.length||!x.week){out.textContent='Choose a reporting week and at least one saved rule.';return;}
    out.textContent='Checking the selected rules…';
    try{
      const data=await live.evaluateRules(x.week,[...x.ids]);
      if(key!==signature(read())){out.textContent='Inputs changed. Run the preview again.';return;}
      const model=WeeklyReviewModel.build({...data,week:x.week,scope:{team:x.team},cutoff:x.week<ymd(new Date())?x.week:ymd(new Date())});
      const rows=model.ruleDetails.filter(row=>reportAudienceAllowsCoach(row.coach,x.audience));
      const recent=WeeklyReviewModel.summarizeRecent(rows),count=recent.reps;
      proof={key,count,rules:new Set(rows.map(r=>r.ruleId))};
      out.innerHTML='<h3>Selected rules · '+count+' unique reps</h3><p>Reps coached '+WeeklyReviewEmails.repText(recent)+
        ' · Recent coaching by flag '+WeeklyReviewEmails.flagText(recent)+(recent.unknown?' · '+recent.unknown+' to verify':'')+'</p>'+
        (recent.scorable?'<progress value="'+recent.matched+'" max="'+recent.scorable+'"></progress>':'')+
        '<p>'+esc((recent.start?recent.start+' through '+model.cutoff+' · ':'')+'Before team minimums · Current files and saved coaching')+'</p>';
      let index=0;
      const more=document.createElement('button');more.className='btn small';more.textContent='Show more';out.append(more);
      more.onclick=()=>{
        const chunk=rows.slice(index,index+40);
        for(const r of chunk){
          const details=document.createElement('details');
          const lines=[r.ruleName,model.ruleGuidance?.[r.ruleId] && WeeklyReviewEmails.guidanceContent(model.ruleGuidance[r.ruleId])?.text,r.source,
            ...(r.criteria||[]),...(r.sourceEvidence||[]),...(r.requirements||[]),r.recentMatchedDate||r.recentReason,
            ...[...(r.matchedEvidence||[]),...(r.priorMatchedEvidence||[])].map(e=>[e.date,e.reason,...(e.matchedTerms||[])].filter(Boolean).join(' · '))];
          details.innerHTML='<summary>'+esc(r.repName)+' · '+esc(r.recentStatus||r.status)+'</summary><p>'+esc([...new Set(lines.filter(Boolean))].join(' · '))+'</p>';
          more.before(details);
        }
        index+=chunk.length;more.hidden=index>=rows.length;
      };
      more.click(); update();
    }catch(err){out.textContent=err.message||String(err);}
  }
  function editorChanged(){
    state.keyRuleJob=null;$('cancelKeyRuleTest').hidden=true;
    if($('keyRuleTestResult').childElementCount)$('keyRuleTestResult').textContent='Rule changed. Run the test again.';
    schedule();
  }
  function setupEditor(){
    const workspace=document.querySelector('.rulesWorkspace');
    const previewSection=$('keyRuleTestResult').closest('.ruleSection');
    const aside=document.createElement('aside');aside.id='qtResults';aside.className='card';
    aside.innerHTML='<div class="qt-kicker">Rule results</div><div id="qtEvidence"></div>';aside.append(previewSection);workspace.append(aside);
    const tools=document.querySelector('.qt-tools');
    tools.append($('importRulesInput').closest('label'),$('exportRulesBtn'));
    for(const [index,section] of document.querySelectorAll('.ruleEditorBody > .ruleSection').entries()){
      section.style.setProperty('--section-index',"'"+String(index+1).padStart(2,'0')+"'");
    }
    $('qtNew').onclick=()=>$('newRuleBtn').click();
    $('qtTest').onclick=()=>{
      if(globalThis.QPlan?.scoring()){QPlan.test();return;}
      panel(true);previewSection.open=true;$('sampleKeyRuleBtn').click();
    };
    $('qtDiscard').onclick=()=>{
      if(!confirm('Discard unsaved changes in this editor?'))return;
      autoSaveRuleEdit.cancel?.();
      if(state.ruleStudio)leaveRuleStudio(true);
      else{rulesetDraftDirty=false;fillRuleForm(currentRule());updateRulesetStatus();}
      update();
    };
    $('qtPanel').onclick=()=>panel(aside.hidden);
    $('qtSelect').onclick=()=>{choose(new Set([...fileMap().keys(),...state.selectedOtherRuleIds]));renderRules();};
    $('qtPreview').onclick=preview;
    $('qtRuleStats').onclick=e=>{
      const k=e.target.closest('[data-filter]')?.dataset.filter;if(!k)return;
      if(k==='pulled'&&!proof)return preview();
      els.ruleTypeFilter.value=k;els.ruleSearchInput.value='';renderRules();
    };
    $('ruleStudioGuide').addEventListener('click',e=>{if(e.target.closest('[data-rule-step="test"]'))panel(true);},true);
    $('ruleList').addEventListener('click',e=>{if(e.target.closest('[data-rule-id]'))$('keyRuleTestResult').replaceChildren();});
  }
  function enter(tab){
    if(!live)return;
    if(tab==='history'){
      history.showArchive(pendingHistory).catch(e=>setStatus(e.message));pendingHistory=null;
    }
    if(tab==='rules')globalThis.QPlan?.draw();
    if(tab==='report'){
      $('qtWeek').value=els.reportDate.value;
      const select=$('qtTeam'),previous=select.value;
      const teams=new Set([...state.teamMap.values()].map(p=>p.team).filter(Boolean));
      select.replaceChildren(new Option('All teams',''),...[...teams].sort().map(t=>new Option(t,t)));
      if(teams.has(previous))select.value=previous;
    }
    update();
  }
  function classifications(){
    const storeKey='qualtrics.classification.v1', api=WeeklyClassification;
    const panel=$('qtClass'),scope=$('qtClassScope'),grid=$('qtClassFields'),status=$('qtClassStatus');
    const message=(s,error=false)=>{status.textContent=s;status.dataset.error=String(error);};
    state.classificationSettings={defaults:{},rules:{}};
    try{
      const saved=JSON.parse(localStorage.getItem(storeKey));
      if(saved?.rules&&saved?.defaults)state.classificationSettings=api.validate(saved);
    }catch{message('Saved settings are unavailable. Using defaults for this run.',true);}
    function draw(reset=false){
      const id=scope.value, cfg=state.classificationSettings;
      const inherited={...api.defaults,...cfg.defaults,recentWeeks:currentCoachLookbackWeeks()};
      const values=id?(reset?{}:cfg.rules[id]||{}):(reset?api.defaults:inherited);
      $('qtClassHint').textContent=id?'Blank fields inherit the defaults shown. Reset fields clears overrides when you save.':
        'Change the shared recent coaching window above. Rule overrides stay in effect when defaults change.';
      grid.replaceChildren();
      for(const [key,name,,min,max,step=1] of api.fields){
        if(!id&&key==='recentWeeks')continue;
        const label=document.createElement('label'),input=document.createElement('input');
        label.textContent=name;
        Object.assign(input,{type:'number',min,max,step,required:!id,placeholder:String(inherited[key]),value:values[key]??''});
        input.name=key;
        label.append(input);grid.append(label);
      }
    }
    function list(){
      const selected=scope.value;
      scope.replaceChildren(new Option('All rules · defaults',''));
      for(const rule of state.rules){
        const custom=state.classificationSettings.rules[rule.id]?' · custom':'';
        scope.add(new Option((rule.title||rule.id)+custom,rule.id));
      }
      if(state.rules.some(r=>r.id===selected))scope.value=selected;
      draw();
    }
    panel.ontoggle=()=>{if(panel.open)list();};
    scope.onchange=()=>{message('');draw();};
    $('qtClassReset').onclick=()=>{draw(true);message('Select Save settings to apply the reset.');};
    $('qtClassSave').onclick=()=>{
      const next=structuredClone(state.classificationSettings), values={},id=scope.value;
      for(const input of grid.querySelectorAll('input')){
        if(!input.reportValidity())return;
        if(input.value!=='')values[input.name]=input.valueAsNumber;
      }
      if(!id)next.defaults=values;
      else if(Object.keys(values).length)next.rules[id]=values;
      else delete next.rules[id];
      try{api.validate(next);}catch(err){message(err.message,true);return;}
      try{localStorage.setItem(storeKey,JSON.stringify(next));}
      catch{message('Could not save in this browser. Previous settings are unchanged.',true);return;}
      state.classificationSettings=next;
      list();message('Saved in this browser. Generate the report to apply.');
      invalidateIndividualRunCache('classification settings changed');
      WeeklyReviewAdapter.invalidate();
      invalidate('Classification settings saved. Regenerate the report.');
    };
    $('qtLookback').addEventListener('change',()=>{
      const field=grid.querySelector('input[name="recentWeeks"]');
      if(field)field.placeholder=String(normalizeCoachLookbackWeeks($('qtLookback').value));
    });
  }
  function mount(){
    classifications();
    const paths={
      keyfiles:'M5 3h10l4 4v14H5z M14 3v6h5 M8 13h8 M8 17h6',
      reportfiles:'M2 6h8l2 3h10v11H2z M12 17v-5m-3 2 3-3 3 3',
      rules:'M4 5h6m4 0h6M4 12h11m4 0h1M4 19h2m4 0h10 M10 3h4v4h-4z M15 10h4v4h-4z M6 17h4v4H6z',
      report:'M3 3v18h18M8 16v-4m5 4V7m5 9V4',
      individual:'M3 4h18v15H3z M3 5l9 8 9-8',
      history:'M3 12a9 9 0 1 0 3-6L3 9m0-5v5h5m4-2v5l4 3'
    };
    for(const b of document.querySelectorAll('.tabBtn'))b.insertAdjacentHTML('afterbegin',
      '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[b.dataset.tab]+'"/></svg>');
    const hooks={openIndividual:()=>switchTab('individual'),openTools:()=>switchTab('keyfiles'),invalidate};
    live=QualtricsWeeklyReviewUI.mount($('weeklyReviewRoot'),{...hooks,manual:true,current,schedule,stage,modelScope,opportunityEmails,emailFormatChanged,
      tracking(ids){proof=null;$('qtEvidence').replaceChildren();choose(new Set(ids));invalidate('Behavior settings saved. Regenerate the report.');},
      openHistory(s){pendingHistory=s;switchTab('history');}});
    history=QualtricsWeeklyReviewUI.mount($('weeklyArchiveRoot'),{...hooks,archiveOnly:true});
    $('qtScope').append(...els.reportAudienceScope.closest('.reportAudienceControls').children);
    $('qtScope').after($('reportAudienceStatus'));
    $('qtWeek').oninput=()=>{els.reportDate.value=$('qtWeek').value;};
    $('qtWeek').onchange=()=>{els.reportDate.value=$('qtWeek').value;els.reportDate.dispatchEvent(new Event('change',{bubbles:true}));update();};
    $('qtTeam').onchange=update;
    $('qtLookback').onchange=()=>{
      els.globalCoachLookback.value=String(normalizeCoachLookbackWeeks($('qtLookback').value));
      $('qtLookback').value=els.globalCoachLookback.value;
      els.globalCoachLookback.dispatchEvent(new Event('change',{bubbles:true}));
      update();
    };
    $('qtChecks').onclick=e=>{
      const go=e.target.closest('[data-go]')?.dataset.go;if(!go)return;
      if($(go)){if(go==='hireDateSource')$('qtExtras').open=true;$(go).focus();}
      else switchTab(go);
    };
    $('qtBridge').hidden=window===parent;
    $('qtBridge').onclick=()=>{parent.postMessage({type:'qualtrics-load-key-files'},'*');$('qtImportStatus').textContent='Requested All-Star sources. Manual uploads take priority.';};
    $('qtClear').onclick=()=>remove(slots().map(([id])=>id));
    $('keySlotSummary').addEventListener('click',e=>{
      if(e.target.dataset.inspect)inspect(e.target.dataset.inspect);
      if(e.target.dataset.remove)remove([e.target.dataset.remove]);
    });
    setupEditor();
    $('generateWeeklyReport').onclick=generate;
    $('qtEmailFormat').onchange=()=>live.setEmailFormat($('qtEmailFormat').value);
    for(const [id,action] of [['generateReportBtn',()=>{live.emails();$('weeklyReviewRoot').querySelector('[data-act="export-all"]').click();}],
      ['qtSave',()=>live.save()],['qtExcel',()=>live.excel()]]){
      $(id).onclick=()=>{if(!current())return invalidate('Inputs changed. Generate the report again.');action();};
    }
    for(const event of ['input','change'])document.addEventListener(event,e=>{
      if(!e.target.closest('#weeklyReviewRoot,#weeklyArchiveRoot,#view-individual,#qtEmailFormat') && e.target.type!=='search')schedule();
    });
    renderKeyFileSlots();renderRules();enter(state.activeTab);
  }
  return {mount,enter,slotCard,treeOptions,update,schedule,editorChanged,matches,reportSheets,selected,selection};
})();
