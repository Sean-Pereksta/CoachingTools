/* Organization persistence, coverage, builder UI, and run selection.
 * Behavior-preserving extraction from the definitive All-Star application.
 */
'use strict';

function normalizeOrgName(v){ return normalizeResearchText(v); }
function normalizeOrg(o={}){ return window.CoachToolsOrganizationImport.normalize(o,{canonicalCoach:canonicalCoachName,coachKey:coachNameKey,createId:id}); }
function loadOrgs(){ try{ const raw=JSON.parse(localStorage.getItem(ORG_BUILDER_KEY)||'[]'); state.orgs=(Array.isArray(raw)?raw:(raw.orgs||[])).map(normalizeOrg); }catch(_){ state.orgs=[]; } }
function saveOrgs(orgs=state.orgs){
  const normalized=(orgs||[]).map(normalizeOrg);
  localStorage.setItem(ORG_BUILDER_KEY,JSON.stringify(normalized));
  state.orgs=normalized;
  selectiveResearchInvalidation({reason:'org builder changed',teams:true});
  if(els.runModal?.classList.contains('open')){renderRunOrgSelect();renderMultiRunOrgSelect();}
}
function findOrg(ref){ const raw=String(ref||'').replace(/^\$/,'').trim(), n=normalizeOrgName(raw); return (state.orgs||[]).find(o=>o.id===raw||normalizeOrgName(o.name)===n); }
function orgCoachSet(ref){ const o=typeof ref==='object'?ref:findOrg(ref); return new Set((o?.coachNames||[]).map(coachNameKey)); }
function inOrg(value, orgNameOrId){ const set=orgCoachSet(orgNameOrId); return set.has(coachNameKey(value)); }
function orgTokenNames(){ return (state.orgs||[]).map(o=>'$'+o.name); }

function parseListTesterNames(value,commaSeparated=false){
  const lines=String(value||'').replace(/\u00a0/g,' ').split(/\r?\n/), out=[];
  const pushName=v=>{ let s=String(v||'').trim().replace(/^[\s•·▪◦*-]+/,'').replace(/^\d+[.)-]\s*/, '').replace(/^['"]|['"]$/g,'').trim(); if(s) out.push(s); };
  lines.forEach(line=>{
    const trimmed=String(line||'').trim(); if(!trimmed) return;
    let parts=trimmed.split(/[\t;]+/);
    if(commaSeparated) parts=parts.flatMap(part=>String(part).split(','));
    parts.forEach(pushName);
  });
  return out;
}

// Membership and name edits stay local until either Save changes button is used.
let orgDraft=null,orgAvailableCoaches=[],orgCards=[];
function startOrgDraft(org,creating=false){
  orgDraft=org?{org,name:org.name,coaches:new Set(org.coachNames),creating,dirty:creating,previous:state.activeOrgId}:null;
  if(org)state.activeOrgId=org.id;
}
function leaveOrgDraft(ask=true){
  if(ask&&orgDraft?.dirty&&!confirm('Discard unsaved organization changes? Choose Cancel to keep editing.'))return false;
  if(orgDraft?.creating)state.activeOrgId=orgDraft.previous;
  orgDraft=null;
  return true;
}
function openOrgBuilder(){
  if(!leaveOrgDraft())return;
  loadOrgs();
  if(!activeOrg())state.activeOrgId=state.orgs[0]?.id||'';
  renderOrgBuilder();
  openModal('orgBuilderModal');
}
function selectOrganization(id){
  if(id===state.activeOrgId)return true;
  if(!leaveOrgDraft())return false;
  state.activeOrgId=id;
  invalidateOrgReadiness('Organization selection changed');
  renderOrgBuilder();
  return true;
}
function createOrg(copy=null){
  if(!leaveOrgDraft())return;
  const org=normalizeOrg(copy?{name:copy.name+' copy',coachNames:copy.coachNames}:{name:'New Org'});
  startOrgDraft(org,true);
  state.orgWorkspaceTab='members';
  invalidateOrgReadiness('New organization');
  renderOrgBuilder();
  els.orgNameInput?.focus();
}
function saveOrgDraft(){
  if(!orgDraft)return;
  const {org,creating,coaches}=orgDraft;
  if(!creating&&activeOrg()!==org){
    alert('This organization changed while you were editing. Discard the draft and review the saved membership.');
    return;
  }
  const next={...org,name:els.orgNameInput.value,coachNames:[...coaches],updatedAt:new Date().toISOString()};
  try{saveOrgs(creating?[...state.orgs,next]:state.orgs.map(o=>o.id===org.id?next:o));}
  catch(error){alert('Could not save the organization. Your draft is still open. '+error.message);return;}
  orgDraft=null;
  renderOrgBuilder();
  document.getElementById('orgEditStatus').textContent='Changes saved.';
}
function bindOrgBuilder(){
  if(els.createOrgBtn)els.createOrgBtn.onclick=()=>createOrg();
  if(els.saveOrgBtn)els.saveOrgBtn.onclick=saveOrgDraft;
  const discard=document.getElementById('orgDiscardBtn');
  if(discard)discard.onclick=()=>{leaveOrgDraft(false);renderOrgBuilder();};
  if(els.duplicateOrgBtn)els.duplicateOrgBtn.onclick=()=>createOrg(activeOrg());
  if(els.deleteOrgBtn)els.deleteOrgBtn.onclick=()=>{
    const org=activeOrg();
    if(!org||!confirm('Delete organization "'+org.name+'" and discard any unsaved edits?'))return;
    saveOrgs(state.orgs.filter(o=>o.id!==org.id));
    orgDraft=null;
    state.activeOrgId=state.orgs[0]?.id||'';
    renderOrgBuilder();
  };
  if(els.exportOrgsBtn)els.exportOrgsBtn.onclick=exportOrgs;
  if(els.importOrgsFile)els.importOrgsFile.onchange=async e=>{
    const f=e.target.files[0];if(!f)return;
    try{importOrgs(await f.text());}catch(error){alert('Organization import failed. '+error.message);}
    finally{e.target.value='';}
  };
  if(els.orgNameInput)els.orgNameInput.oninput=()=>{
    if(!orgDraft)return;
    orgDraft.name=els.orgNameInput.value;
    showOrgDraftStatus();
  };
  if(els.orgSearchInput)els.orgSearchInput.oninput=()=>{state.orgSearch=els.orgSearchInput.value;renderOrgCards();};
  if(els.orgCoachSearchInput)els.orgCoachSearchInput.oninput=()=>{state.orgCoachSearch=els.orgCoachSearchInput.value;renderOrgChoices();};
  if(els.selectVisibleOrgCoachesBtn)els.selectVisibleOrgCoachesBtn.onclick=()=>{
    if(!orgDraft)return;
    for(const c of visibleOrgCoaches())orgDraft.coaches.add(c);
    renderOrgChoices();renderOrgMembership();
  };
  if(els.clearOrgCoachesBtn)els.clearOrgCoachesBtn.onclick=()=>{
    if(!orgDraft)return;
    orgDraft.coaches.clear();renderOrgChoices();renderOrgMembership();
  };
}
function showOrgDraftStatus(){
  const saved=orgDraft?.org,selected=orgDraft?.coaches;
  const dirty=!!orgDraft&&(orgDraft.creating||orgDraft.name!==saved.name||selected.size!==saved.coachNames.length||saved.coachNames.some(c=>!selected.has(c)));
  if(orgDraft)orgDraft.dirty=dirty;
  const status=document.getElementById('orgEditStatus');
  if(status)status.textContent=dirty?'Unsaved changes. Save to update coverage and reports.':'Save changes to apply the name and membership together.';
  const discard=document.getElementById('orgDiscardBtn');
  if(discard)discard.hidden=!dirty;
  for(const button of [els.saveOrgBtn,document.getElementById('orgSaveFootBtn')])if(button)button.disabled=!dirty;
  const badge=els.orgCountBadge;
  if(badge)badge.textContent=dirty?selected.size+' coaches · Unsaved changes':badge.dataset.saved;
  const note=document.getElementById('orgCoverageNote');
  if(note)note.hidden=dirty;
  const active=document.getElementById('orgActiveNameSummary');
  if(active)active.textContent=orgDraft?.name||'No organization selected';
  const summary=document.getElementById('orgCoachSummary');
  if(summary)summary.textContent=(els.orgCoachList?.querySelectorAll('[data-org-coach]').length||0)+' teams shown · '+(selected?.size||0)+' selected';
  const readiness=document.getElementById('orgReadinessTab');
  if(readiness)readiness.disabled=dirty;
  if(dirty&&state.orgWorkspaceTab==='readiness'){state.orgWorkspaceTab='members';renderOrgReadinessControls();}
}
function visibleOrgCoaches(){
  const q=normalizeOrgName(state.orgCoachSearch||'');
  return orgAvailableCoaches.filter(c=>!q||normalizeOrgName(c).includes(q));
}
function renderOrgChoices(){
  if(!els.orgCoachList)return;
  const selected=orgDraft?.coaches;
  els.orgCoachList.innerHTML=visibleOrgCoaches().map(c=>`<label class="checkItem orgCoachRow ${selected?.has(c)?'selected':''}"><input type="checkbox" ${orgDraft?'':'disabled'} data-org-coach="${esc(c)}" ${selected?.has(c)?'checked':''}><span>${esc(c)}</span></label>`).join('')||'<div class="checkItem">No coaches match.</div>';
  els.orgCoachList.querySelectorAll('[data-org-coach]').forEach(x=>x.onchange=()=>{
    if(!selected)return;
    const coach=x.dataset.orgCoach;
    if(x.checked)selected.add(coach);else selected.delete(coach);
    x.closest('label').classList.toggle('selected',x.checked);
    renderOrgMembership();
  });
  showOrgDraftStatus();
}
function renderOrgMembership(){
  if(!els.orgSelectedList)return;
  els.orgSelectedList.innerHTML=[...(orgDraft?.coaches||[])].sort((a,b)=>a.localeCompare(b)).map(c=>`<div class="checkItem orgMembership"><span>${esc(c)}</span><button class="smallBtn red" data-remove-org-coach="${esc(c)}" type="button" aria-label="Remove ${esc(c)} from this organization">Remove</button></div>`).join('')||'<div class="checkItem">No coaches selected.</div>';
  els.orgSelectedList.querySelectorAll('[data-remove-org-coach]').forEach(b=>b.onclick=()=>{
    orgDraft.coaches.delete(b.dataset.removeOrgCoach);
    renderOrgChoices();renderOrgMembership();
  });
  showOrgDraftStatus();
}
function renderOrgCards(){
  if(!els.orgList)return;
  const q=normalizeOrgName(state.orgSearch||'');
  els.orgList.innerHTML=orgCards.filter(card=>!q||card.search.includes(q)).map(card=>card.html).join('')||'<div class="teamManagerItem">'+(q?'No organizations match your search.':'Create an organization to start assigning teams.')+'</div>';
  els.orgList.querySelectorAll('[data-org-id]').forEach(x=>x.onclick=()=>selectOrganization(x.dataset.orgId));
}
// Group the roster once. Coverage still counts a name only once across teams.
function orgRosterGroups(){
  const groups=new Map(),keys=new Map();
  for(const rep of currentTeamIndex().reps||[]){
    if(!keys.has(rep.team))keys.set(rep.team,coachNameKey(rep.team));
    const key=keys.get(rep.team);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(rep);
  }
  return groups;
}
function orgCoverage(org,groups=orgRosterGroups()){
  const reps=new Map(),coveredTeams=new Set(),missing=[];
  for(const team of orgCoachSet(org))for(const rep of groups.get(team)||[]){
    const key=normalizeIdentityName(rep.key||rep.name||'');
    if(!key){missing.push(rep.team);continue;}
    if(!reps.has(key))reps.set(key,rep);
    coveredTeams.add(team);
  }
  const noRoster=(org?.coachNames||[]).filter(team=>!coveredTeams.has(coachNameKey(team)));
  return {reps:[...reps.values()],count:reps.size,noRoster,missing,complete:!noRoster.length&&!missing.length};
}
function renderOrgBuilder(){
  if(!orgDraft||orgDraft.org.id!==state.activeOrgId||!orgDraft.dirty)startOrgDraft(activeOrg());
  if(els.orgNameInput){els.orgNameInput.value=orgDraft?.name||'';els.orgNameInput.disabled=!orgDraft;}
  const groups=orgRosterGroups(),coverageByOrg=new Map();
  orgCards=(state.orgs||[]).map(o=>{
    const coverage=orgCoverage(o,groups),active=o.id===state.activeOrgId;
    coverageByOrg.set(o,coverage);
    return {search:normalizeOrgName(o.name),html:`<button type="button" class="teamManagerItem orgCard ${active?'active':''}" aria-pressed="${active}" data-org-id="${esc(o.id)}"><strong>${esc(o.name)}</strong><span>${o.coachNames.length} coaches · ${coverage.count} unique reps${coverage.complete?'':' · coverage incomplete'}</span></button>`};
  });
  renderOrgCards();
  orgAvailableCoaches=knownCoachNames();
  const coverage=coverageByOrg.get(activeOrg())||orgCoverage(null,groups);
  if(els.orgCountBadge)els.orgCountBadge.dataset.saved=(orgDraft?.coaches.size||0)+' coaches · '+coverage.count+' unique reps covered';
  const note=document.getElementById('orgCoverageNote');
  if(note)note.textContent=coverage.complete?'Coverage uses the current imported roster.':'Coverage is incomplete for '+(coverage.noRoster.join(', ')||coverage.missing.join(', '))+'.';
  for(const id of ['duplicateOrgBtn','deleteOrgBtn'])if(els[id])els[id].disabled=!activeOrg();
  for(const id of ['selectVisibleOrgCoachesBtn','clearOrgCoachesBtn'])if(els[id])els[id].disabled=!orgDraft;
  if(els.orgHealthPanel)renderOrgHealth(coverageByOrg,orgAvailableCoaches);
  renderOrgReadinessControls();
  renderOrgChoices();
  renderOrgMembership();
}
function orgHealthIssues(coverageByOrg=new Map(),coaches=knownCoachNames()){
  const known=new Map(coaches.map(c=>[coachNameKey(c),c])), memberships=new Map();
  for(const org of state.orgs||[]) for(const coach of org.coachNames||[]){
    const key=coachNameKey(coach); if(!memberships.has(key)) memberships.set(key,{coach,orgs:[]}); memberships.get(key).orgs.push(org);
  }
  const orgIssue=org=>({label:org.name,orgs:[org]});
  return [
    {label:'Organizations',items:(state.orgs||[]).map(orgIssue)},
    {label:'Overlapping membership',note:'Informational: a coach may intentionally belong to multiple organizations.',items:[...memberships.values()].filter(x=>x.orgs.length>1).map(x=>({...x,label:x.coach}))},
    {label:'Stale coaches',warning:true,items:[...memberships].filter(([key])=>!known.has(key)).map(([,x])=>({...x,label:x.coach}))},
    {label:'Unassigned coaches',warning:true,items:[...known].filter(([key])=>!memberships.has(key)).map(([,coach])=>({label:coach,orgs:[]}))},
    {label:'Empty organizations',warning:true,items:(state.orgs||[]).filter(o=>!o.coachNames.length).map(orgIssue)},
    {label:'No reps covered',warning:true,note:'No representatives could be identified in the current roster. This is not proof that a team has no people.',items:(state.orgs||[]).filter(o=>(coverageByOrg.get(o)||orgCoverage(o)).count===0).map(orgIssue)}
  ];
}
function renderOrgHealth(coverageByOrg,coaches){
  const issues=orgHealthIssues(coverageByOrg,coaches);
  els.orgHealthPanel.innerHTML=issues.map((issue,i)=>`<button type="button" data-org-health="${i}" class="orgHealthCard ${issue.warning&&issue.items.length?'warning':''}" aria-expanded="${state.orgHealthSelection===i}" aria-controls="orgHealthDetails"><strong>${issue.items.length}</strong><span>${esc(issue.label)}</span></button>`).join('');
  els.orgHealthPanel.querySelectorAll('[data-org-health]').forEach(b=>b.onclick=()=>{ state.orgHealthSelection=+b.dataset.orgHealth; renderOrgHealth(coverageByOrg,coaches); document.getElementById('orgHealthDetails')?.focus(); });
  const details=document.getElementById('orgHealthDetails'), issue=issues[state.orgHealthSelection];
  if(!details) return;
  details.innerHTML=issue?`<h3>${esc(issue.label)}</h3>${issue.note?`<p class="hint">${esc(issue.note)}</p>`:''}<ul class="orgIssueList">${issue.items.map(x=>`<li><span>${esc(x.label)}</span><span>${x.orgs.map(org=>`<button type="button" class="smallBtn" data-inspect-org="${esc(org.id)}">Open ${esc(org.name)}</button>`).join(' ')||'Use Members to explicitly assign this coach to the selected organization.'}</span></li>`).join('')||'<li>No items to review.</li>'}</ul>`:'';
  details.querySelectorAll('[data-inspect-org]').forEach(b=>b.onclick=()=>{ if(!selectOrganization(b.dataset.inspectOrg))return; state.orgWorkspaceTab='members'; renderOrgReadinessControls(); document.getElementById('orgNameInput')?.focus(); });
}

function exportOrgs(){ downloadText('all_star_orgs.json',JSON.stringify({version:1,orgs:state.orgs||[]},null,2)); }
function importOrgs(text){
  const merged=window.CoachToolsOrganizationImport.merge(text,state.orgs,{normalizeOrg,nameKey:normalizeOrgName});
  if(!leaveOrgDraft())return;
  saveOrgs(merged.orgs);
  if(!activeOrg())state.activeOrgId=state.orgs[0]?.id||'';
  renderOrgBuilder();
}

function updateRunQADateField(){
  const model=findModel(els.runModelSelect?.value);
  const show=modelUsesQA(model);
  if(els.qaDateField) els.qaDateField.classList.toggle('hidden', !show);
  if(els.qaTeamScoreModeField) els.qaTeamScoreModeField.classList.toggle('hidden', !show);
}
function selectedRunOrgSet(set){ const names=[]; (set||new Set()).forEach(idv=>{ const o=(state.orgs||[]).find(x=>x.id===idv); if(o) names.push(...(o.coachNames||[])); }); return new Set(names.map(coachNameKey)); }
function renderRunOrgSelect(){ if(!els.runIncludeOrgGrid) return; const q=normalizeOrgName(state.runOrgSearch||''); const orgs=(state.orgs||[]).filter(o=>!q||normalizeOrgName(o.name).includes(q)); const grid=(set,kind)=>orgs.map(o=>`<label class="checkItem"><input type="checkbox" data-run-org="${esc(kind)}" value="${esc(o.id)}" ${set.has(o.id)?'checked':''}> ${esc(o.name)} <span class="badge">${o.coachNames.length}</span></label>`).join('')||'<div class="checkItem">No orgs found.</div>'; els.runIncludeOrgGrid.innerHTML=grid(state.runIncludeOrgs,'include'); els.runExcludeOrgGrid.innerHTML=grid(state.runExcludeOrgs,'exclude'); document.querySelectorAll('[data-run-org]').forEach(x=>x.onchange=()=>{ const s=x.dataset.runOrg==='include'?state.runIncludeOrgs:state.runExcludeOrgs; x.checked?s.add(x.value):s.delete(x.value); updateRunOrgBadge(); saveRunSettings(); }); updateRunOrgBadge(); }
function updateRunOrgBadge(){ if(!els.runOrgBadge) return; const ids=new Set([...(state.runIncludeOrgs||[]),...(state.runExcludeOrgs||[])]), coaches=new Set(); ids.forEach(idv=>{ const o=(state.orgs||[]).find(x=>x.id===idv); (o?.coachNames||[]).forEach(c=>coaches.add(coachNameKey(c))); }); const reps=new Set(); (currentTeamIndex().reps||[]).forEach(r=>{ if(coaches.has(coachNameKey(r.team))) reps.add(r.key||r.name); }); els.runOrgBadge.textContent=`${ids.size} orgs selected · ${coaches.size} coaches · ${reps.size} reps covered`; }

function captureRunExecutionSettings(){
  syncTeamSelectionsFromDom();
  return {
    modelId:els.runModelSelect?.value||'', startDate:els.runStartDate?.value||'', endDate:els.runEndDate?.value||'', view:els.runViewSelect?.value||'both',
    qaDateMode:els.runQADateSelect?.value||'interaction', qaTeamScoreMode:els.runQATeamScoreMode?.value||'assignedReps', hideNoScore:!!els.hideNoScoreReps?.checked,
    hideNoScoreThreshold:els.hideNoScoreThreshold?.value||'all', teamSpecificRepRanking:!!els.rankRepresentativesWithinTeam?.checked, selectedTeams:[...(state.selectedTeams||[])], includeOrgIds:[...(state.runIncludeOrgs||[])], excludeOrgIds:[...(state.runExcludeOrgs||[])],
    multiOrgIds:[...(state.multiRunOrgIds||[])], runMode:state.runMode||'single', qualtricsStatsSource:els.qualtricsStatsSource?.value||''
  };
}
function saveRunSettings(){ try{ localStorage.setItem(RUN_SETTINGS_KEY,JSON.stringify(captureRunExecutionSettings())); }catch(e){ console.warn('Run settings could not be saved',e); } }
function loadRunSettings(){
  if(state.runSettingsLoaded) return;
  state.runSettingsLoaded=true;
  let s={}; try{ s=JSON.parse(localStorage.getItem(RUN_SETTINGS_KEY)||'{}')||{}; }catch(_){ s={}; }
  const setSelect=(node,value)=>{ if(node&&value!=null&&[...node.options].some(o=>o.value===String(value))) node.value=String(value); };
  setSelect(els.runModelSelect,s.modelId); if(els.runStartDate&&s.startDate) els.runStartDate.value=s.startDate; if(els.runEndDate&&s.endDate) els.runEndDate.value=s.endDate; setSelect(els.runViewSelect,s.view); setSelect(els.runQADateSelect,s.qaDateMode); setSelect(els.runQATeamScoreMode,s.qaTeamScoreMode);
  if(els.hideNoScoreReps) els.hideNoScoreReps.checked=!!s.hideNoScore; setSelect(els.hideNoScoreThreshold,s.hideNoScoreThreshold); els.hideNoScoreThreshold?.classList.toggle('hidden',!els.hideNoScoreReps?.checked);
  if(els.rankRepresentativesWithinTeam) els.rankRepresentativesWithinTeam.checked=!!s.teamSpecificRepRanking;
  if(Array.isArray(s.selectedTeams)){ state.selectedTeams=new Set(s.selectedTeams.map(canonicalCoachName).filter(Boolean)); state.teamSelectionInitialized=true; }
  state.runIncludeOrgs=new Set((s.includeOrgIds||[]).filter(idv=>(state.orgs||[]).some(o=>o.id===idv))); state.runExcludeOrgs=new Set((s.excludeOrgIds||[]).filter(idv=>(state.orgs||[]).some(o=>o.id===idv)));
  state.multiRunOrgIds=new Set((s.multiOrgIds||[]).filter(idv=>(state.orgs||[]).some(o=>o.id===idv))); state.runMode=s.runMode==='multi'?'multi':'single'; state.savedQualtricsStatsSource=s.qualtricsStatsSource||'';
}
function applyRunMode(mode){
  state.runMode=mode==='multi'?'multi':'single'; const multi=state.runMode==='multi';
  els.runSingleTab?.classList.toggle('active',!multi); els.runMultiTab?.classList.toggle('active',multi); els.runSingleTab?.setAttribute('aria-selected',String(!multi)); els.runMultiTab?.setAttribute('aria-selected',String(multi));
  els.singleRunSelectionPanel?.classList.toggle('hidden',multi); els.multiRunPanel?.classList.toggle('hidden',!multi); if(els.executeRunBtn) els.executeRunBtn.textContent=multi?'Run & Export Selected Orgs':'Run Single Report';
  if(multi) renderMultiRunOrgSelect(); saveRunSettings();
}
function visibleMultiRunOrgs(){ const q=normalizeOrgName(state.multiRunOrgSearch||''); return (state.orgs||[]).filter(o=>!q||normalizeOrgName(o.name).includes(q)); }
function renderMultiRunOrgSelect(){
  if(!els.multiRunOrgGrid) return;
  const valid=new Set((state.orgs||[]).map(o=>o.id)); state.multiRunOrgIds=new Set([...(state.multiRunOrgIds||[])].filter(idv=>valid.has(idv)));
  const orgs=visibleMultiRunOrgs(); els.multiRunOrgGrid.innerHTML=orgs.map(o=>`<label class="multiRunOrg"><input type="checkbox" data-multi-run-org="${esc(o.id)}" ${state.multiRunOrgIds.has(o.id)?'checked':''}><span><strong>${esc(o.name)}</strong><small>${o.coachNames.length.toLocaleString()} coaches · ${orgRepCount(o).toLocaleString()} representatives</small></span></label>`).join('')||'<div class="checkItem">No organizations match this search. Create organizations in Import → Org Builder.</div>';
  els.multiRunOrgGrid.querySelectorAll('[data-multi-run-org]').forEach(cb=>cb.onchange=()=>{ cb.checked?state.multiRunOrgIds.add(cb.dataset.multiRunOrg):state.multiRunOrgIds.delete(cb.dataset.multiRunOrg); updateMultiRunSummary(); saveRunSettings(); }); updateMultiRunSummary();
}
function updateMultiRunSummary(){
  const orgs=[...(state.multiRunOrgIds||[])].map(idv=>(state.orgs||[]).find(o=>o.id===idv)).filter(Boolean), count=orgs.length; if(els.multiRunOrgBadge) els.multiRunOrgBadge.textContent=`${count} selected`;
  if(els.multiRunSummary){ const model=findModel(els.runModelSelect?.value), dates=els.runStartDate?.value&&els.runEndDate?.value?`${els.runStartDate.value} to ${els.runEndDate.value}`:'all available dates', ranking=els.rankRepresentativesWithinTeam?.checked?'team-specific representative ranks on team pages':'overall representative ranks on every page'; els.multiRunSummary.textContent=count?`${count} organization PDF${count===1?'':'s'} queued · ${model?.name||'No model selected'} · ${dates} · ${els.runViewSelect?.selectedOptions?.[0]?.textContent||'Both'} · ${ranking}.`:'Choose one or more organizations. Every organization will use the same model, dates, view, QA settings, no-score setting, ranking scope, and saved PDF options.'; }
}
function compileRunCriterionPlan(model, opts={}){
  return window.AllStarAnalysis ? window.AllStarAnalysis.modelPlan(model,opts,()=>compileRunCriterionPlanUncached(model,opts)) : compileRunCriterionPlanUncached(model,opts);
}
function compileRunCriterionPlanUncached(model, opts={}){
  const signature=stableSerialize({modelId:model?.id||'',modelsVersion:state.versions?.models||0,dataVersion:state.versions?.data||0,mappings:state.versions?.mappings||0,aliases:state.versions?.aliases||0,qaDateMode:opts.qaDateMode||'',qaTeamScoreMode:opts.qaTeamScoreMode||'',criteria:(model?.criteria||[]).map(c=>({id:c.id,name:c.name,source:c.source,calcType:c.calcType,audience:c.audience,scoreType:c.scoreType,weight:c.weight,points:c.points,column:c.column,filters:c.filters,trueValueEnabled:c.trueValueEnabled,trueValueSource:c.trueValueSource,trueValueColumn:c.trueValueColumn}))});
  const criteria=(model?.criteria||[]).map(c=>{
    const source=c.customSource||c.source||rowPullSourceForCriterion(c)||'retail_sv2';
    const plan={criterion:c,source,audience:c.audience||'both',scoreType:c.scoreType||'rank',weight:Number(c.weight||1),isAutofail:String(c.weight)==='autofail',points:Number(c.points||0),trueValueColumn:c.trueValueColumn?resolveColumn(c.trueValueSource,c.trueValueColumn)||c.trueValueColumn:'',column:c.column?resolveColumn(source,c.column)||c.column:'',dateColumn:c.checkDateColumn?resolveColumn(source,c.checkDateColumn)||c.checkDateColumn:'',filters:(c.filters||[]).map(f=>normalizeFilterForStorage(f,source)),compiledFilterKey:compiledFilterSignature(source,c.filters||[],opts),zeroCanWin:!!c.zeroCanWin,missingRank:missingRankForCriterion(c),missingPoints:missingPointsForCriterion(c),requiresFullPopulation:!!(c.populationScope==='all'||c.populationScope==='organization'||c.fullPopulation||c.calcType==='custom')};
    if(c.calcType==='custom' && c.expression) plan.compiledExpression=compileCachedExpression(source,c.expression,getHeaders(source),raw=>Function('row','toNum','return ('+raw+');'),{source,context:'Model criterion'});
    return plan;
  });
  return {model,signature,criteria,teamCriteria:criteria.filter(p=>p.audience==='both'||p.audience==='team'||p.audience==='coach'),repCriteria:criteria.filter(p=>p.audience==='both'||p.audience==='rep'),requiredSources:requiredRunSourcesForModel(model,opts),createdAt:Date.now()};
}
function runPerfSnapshot(){ const p=state.perfCounters||{}; return {teamTotalsIndexBuilds:p.teamTotalsIndexBuilds||0,trueTeamValueLookups:p.trueTeamValueLookups||0,runIndexCacheHits:p.runIndexCacheHits||0,runIndexCacheMisses:p.runIndexCacheMisses||0,sourceRowCacheHits:p.sourceRowCacheHits||0,sourceRowCacheMisses:p.sourceRowCacheMisses||0,entryRowCacheHits:p.entryRowCacheHits||0,entryRowCacheMisses:p.entryRowCacheMisses||0}; }
function runPerfDelta(a){ const b=runPerfSnapshot(), out={}; Object.keys(b).forEach(k=>out[k]=b[k]-(a?.[k]||0)); out.teamTotalsIndexBuildsBySource={...(state.perfCounters.teamTotalsIndexBuildsBySource||{})}; return out; }
