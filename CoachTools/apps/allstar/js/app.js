/* DOM event wiring, optional test loader, lifecycle persistence, and startup.
 * Behavior-preserving extraction from the definitive All-Star application.
 */
'use strict';

function wire(){
  initResearchGroups();
  if(el('manageResearchGroupsBtn')) el('manageResearchGroupsBtn').onclick=openResearchGroupBuilder;
  [[els.researchIncludeGroupAdd,'includeResearchGroups',els.researchIncludeGroupInput],[els.researchExcludeGroupAdd,'excludeResearchGroups',els.researchExcludeGroupInput]].forEach(([button,type,input])=>{ if(button) button.onclick=()=>addResearchPopulationSelection(type,input); if(input) input.addEventListener('keydown',event=>{ if(event.key==='Enter'){ event.preventDefault(); addResearchPopulationSelection(type,input); } }); });
  if(el('addMissingDefaultModelsBtn')) el('addMissingDefaultModelsBtn').onclick=addMissingDefaultModels;
  const previewSearch=el('columnPreviewSearch'); if(previewSearch) previewSearch.oninput=renderColumnPreviewValues;
  ['columnPreviewCloseBtn','columnPreviewDoneBtn'].forEach(pid=>{ const b=el(pid); if(b) b.onclick=closeColumnPreview; });
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>closeModal(b.dataset.close));
  if(els.openTroubleshootBtn) els.openTroubleshootBtn.onclick=()=>openTroubleshoot('qa');
  if(els.fixTeamsBtn) els.fixTeamsBtn.onclick=renderFixTeamsReview;
  if(els.applyFixTeamsBtn) els.applyFixTeamsBtn.onclick=applySelectedFixTeams;
  if(els.applyFixRepMatchesBtn) els.applyFixRepMatchesBtn.onclick=applySelectedFixRepMatches;
  if(els.cancelFixTeamsBtn) els.cancelFixTeamsBtn.onclick=()=>els.fixTeamsPanel?.classList.add('hidden');
  if(els.categorizeDataBtn){ els.categorizeDataBtn.onclick=event=>categorizeImportedData({manual:true,triggerEvent:event,reason:'Categorize Data button'}); els.categorizeDataBtn.title='Categorization runs only when you press this button.'; }
  if(els.viewSpreadsheetDataBtn) els.viewSpreadsheetDataBtn.onclick=renderSpreadsheetDataPreview;
  if(els.packageDataBtn) els.packageDataBtn.onclick=packageImportedData;
  if(els.saveImportCacheBtn) els.saveImportCacheBtn.onclick=()=>saveImportedDataToIndexedDB('manual cache save',{silent:false,full:true});
  if(els.loadImportCacheBtn) els.loadImportCacheBtn.onclick=()=>loadImportedDataFromIndexedDB({showProgress:true,alert:true});
  if(els.persistImportCacheBtn) els.persistImportCacheBtn.onclick=requestImportCachePersistence;
  if(els.clearImportCacheBtn) els.clearImportCacheBtn.onclick=()=>clearAllStarReportingData();
  if(el('allstarCancelImportBtn')) el('allstarCancelImportBtn').onclick=()=>cancelAllStarImport();
  if(els.addCustomSourceBtn) els.addCustomSourceBtn.onclick=()=>{ state.pendingCustomName=(prompt('Name this custom source','Weekly Stats')||'').trim(); if(state.pendingCustomName) els.customSourceFile.click(); };
  if(els.customSourceFile) els.customSourceFile.onchange=e=>{const f=e.target.files[0]; if(f) loadCustomSourceFile(f,state.pendingCustomName||'Custom Source'); e.target.value=''; state.pendingCustomName='';};
  if(els.troubleSourceSelect) els.troubleSourceSelect.onchange=()=>{ state.troubleshoot.source=els.troubleSourceSelect.value; const cfg=getSourceSetting(activeModelForImport(),state.troubleshoot.source); const book=bookForSource(state.troubleshoot.source); state.troubleshoot.sheetName=preferredRequiredSheetForSource(book.sheetNames||[],state.troubleshoot.source)||cfg.sheetName||book.selectedSheets[state.troubleshoot.source]||book.sheetNames?.[0]||''; state.troubleshoot.headerRow=Math.max(1,Number(cfg.headerRow)||1); state.troubleshoot.startCol=Math.max(1,Number(cfg.startCol)||1); state.troubleshoot.manualHeaders=JSON.parse(JSON.stringify(cfg.manualHeaders||[])); renderTroubleshootControls(); renderTroubleshootPreview(); };
  if(els.troubleSheetSelect) els.troubleSheetSelect.onchange=()=>{ const suggested=packageSheetToSource(els.troubleSheetSelect.value); if(suggested && sourceHasImportedData(suggested) && suggested!==state.troubleshoot.source){ state.troubleshoot.source=suggested; state.troubleshoot.sheetName=els.troubleSheetSelect.value; const cfg=getSourceSetting(activeModelForImport(),suggested); state.troubleshoot.headerRow=Math.max(1,Number(cfg.headerRow)||1); state.troubleshoot.startCol=Math.max(1,Number(cfg.startCol)||1); state.troubleshoot.manualHeaders=JSON.parse(JSON.stringify(cfg.manualHeaders||[])); renderTroubleshootControls(); } else state.troubleshoot.sheetName=els.troubleSheetSelect.value; ensureTroubleshootSheetLoaded().finally(()=>renderTroubleshootPreview()); };
  if(els.troubleHeaderRowInput) els.troubleHeaderRowInput.onchange=()=>{ state.troubleshoot.headerRow=Math.max(1,Number(els.troubleHeaderRowInput.value)||1); renderTroubleshootPreview(false); };
  if(els.troubleStartColInput) els.troubleStartColInput.onchange=()=>{ state.troubleshoot.startCol=Math.max(1,Number(els.troubleStartColInput.value)||1); renderTroubleshootPreview(false); };
  if(els.troublePreviewBtn) els.troublePreviewBtn.onclick=()=>renderTroubleshootPreview();
  if(els.troubleApplyBtn) els.troubleApplyBtn.onclick=applyTroubleshootSelection;
  if(els.troubleApplyFootBtn) els.troubleApplyFootBtn.onclick=applyTroubleshootSelection;
  if(els.troubleDeclareHeaderBtn) els.troubleDeclareHeaderBtn.onclick=declareTroubleHeader;
  ['troubleNameMode','troubleFullNameColumn','troubleFirstNameColumn','troubleLastNameColumn','troubleConvertLastFirst','troubleTeamColumn','troubleSkipTeamBuild','troubleDateColumn'].forEach(id=>{ if(els[id]) els[id].onchange=renderTroubleshootHeaderPreview; });
  if(els.troubleUseDateColumn) els.troubleUseDateColumn.onchange=()=>{ if(els.troubleDateColumn) els.troubleDateColumn.disabled=!els.troubleUseDateColumn.checked; };
  els.categoriesDrop.onchange=()=>{ if(els.categoriesDrop.value==='models'){ renderModelList(); openModal('modelsModal'); } if(els.categoriesDrop.value==='massHeaders') openMassHeaderCheck(); if(els.categoriesDrop.value==='metrics') openMetricsPage(); els.categoriesDrop.value=''; };
  els.importDrop.onchange=()=>{ if(els.importDrop.value==='data') openModal('importModal'); if(els.importDrop.value==='roster') openRosterReassignment(); if(els.importDrop.value==='teams') openTeamsImported(); if(els.importDrop.value==='orgs') openOrgBuilder(); if(els.importDrop.value==='researchGroups') openResearchGroupBuilder(); els.importDrop.value=''; };
  if(els.qualtricsEmailBtn) els.qualtricsEmailBtn.onclick=openQualtricsEmailWorkspace;
  if(els.refreshQualtricsDataBtn) els.refreshQualtricsDataBtn.onclick=()=>sendQualtricsCoreFiles(true);
  if(els.clearQualtricsDataBtn) els.clearQualtricsDataBtn.onclick=clearQualtricsEmailData;
  if(els.loadQualtricsWeeklyBtn) els.loadQualtricsWeeklyBtn.onclick=sendQualtricsWeeklyStats;
  if(els.qualtricsStatsSource) els.qualtricsStatsSource.onchange=()=>{ state.savedQualtricsStatsSource=els.qualtricsStatsSource.value; saveRunSettings(); if(els.qualtricsBridgeStatus) els.qualtricsBridgeStatus.textContent='Weekly Stats selection changed. Nothing has loaded or calculated; press Load Selected Weekly Stats when ready.'; };
  window.addEventListener('message',handleQualtricsMessage);
  if(els.teamManagerList) els.teamManagerList.onclick=e=>{ const b=e.target.closest('[data-team-pick]'); if(b) loadTeamDetails(b.dataset.teamPick); };
  if(els.teamManagerSearch) els.teamManagerSearch.oninput=debounce(()=>renderTeamsImportedModal(),180);
  if(els.teamRepSearch) els.teamRepSearch.oninput=debounce(()=>{ if(state.activeTeam) renderCachedTeamDetails(state.activeTeam); },180);
  const clearAliases=(area='')=>{ if(area){ [...state.repAliases.keys()].forEach(k=>{ const v=state.repAliases.get(k); if(v?.sourceArea===area || v?.sourceArea==='global') state.repAliases.delete(k); }); state.quarantinedRepAliases=(state.quarantinedRepAliases||[]).filter(v=>v?.sourceArea!==area && v?.sourceArea!=='global'); } else { state.repAliases.clear(); state.quarantinedRepAliases=[]; } saveRepAliases(); applyRepAliasMappingsToAllRows(); markDataIndexDirty('representative aliases cleared'); renderTeamsImportedModal(); };
  if(els.rebuildControlRosterBtn) els.rebuildControlRosterBtn.onclick=async()=>{ revalidateRepAliases(); applyRepAliasMappingsToAllRows(); renderTeamsImportedModal(); alert('Roster rebuild safety checks completed. Re-upload Control workbooks if this cache was loaded under an older roster schema.'); };
  if(els.clearAllRepAliasesBtn) els.clearAllRepAliasesBtn.onclick=()=>clearAliases('');
  if(els.clearRetailRepAliasesBtn) els.clearRetailRepAliasesBtn.onclick=()=>clearAliases('retail');
  if(els.clearReferralRepAliasesBtn) els.clearReferralRepAliasesBtn.onclick=()=>clearAliases('referral');
  if(els.refreshMassHeaderBtn) els.refreshMassHeaderBtn.onclick=renderMassHeaderCheck;
  if(els.applyMassHeaderBtn) els.applyMassHeaderBtn.onclick=applyAllMassHeaderFixes;
  if(els.massShowAllHeaders) els.massShowAllHeaders.onchange=renderMassHeaderCheck;
  els.runBtn.onclick=async()=>{
    const t0=performance.now();
    state.teamSearch='';
    if(els.teamSearchInput) els.teamSearchInput.value='';
    try{
      console.groupCollapsed('[All Star Run] Open Run modal');
      console.time('[All Star Run] Model-selector rendering'); populateRunModels(); console.timeEnd('[All Star Run] Model-selector rendering');
      loadRunSettings();
      updateRunQADateField();
      console.time('[All Star Run] Team rendering'); renderTeamSelect(); console.timeEnd('[All Star Run] Team rendering');
      console.time('[All Star Run] Organization rendering'); renderRunOrgSelect(); console.timeEnd('[All Star Run] Organization rendering');
      setDefaultRunDates();
      renderMultiRunOrgSelect(); applyRunMode(state.runMode);
      openModal('runModal');
      console.info('[All Star Run] Global rebuild avoided', !dataIndexReady());
      console.info('[All Star Run] Time until Run modal visible', Math.round(performance.now()-t0)+'ms');
      console.groupEnd();
      await new Promise(resolve=>requestAnimationFrame(()=>resolve()));
      setTimeout(beginSelectedModelPreparation,0);
    }catch(err){ console.error(err); alert('Run setup failed. Check the console for details.'); }
    finally{ hideProgress(); }
  };
  if(els.pdfDrop) els.pdfDrop.onchange=()=>{ const v=els.pdfDrop.value; els.pdfDrop.value=''; if(v==='export') exportPDF(); if(v==='options') openPdfOptionsModal(); };
  [els.pdfTitleInput,els.pdfSubtitleInput,els.pdfColorScheme,els.pdfCustomPrimary,els.pdfCustomSecondary,els.pdfCustomHeaderText,els.pdfCustomLightFill,els.pdfOrientation,els.pdfPageSize,els.pdfWinCoach,els.pdfWinRepTeam,els.pdfWinRepOverall,els.pdfTop50,els.pdfEachTeam,els.pdfCoaches,els.pdfAllReps].forEach(x=>{ if(x) x.oninput=x.onchange=()=>{ if(x===els.pdfColorScheme) els.pdfCustomColors?.classList.toggle('hidden',x.value!=='custom'); updatePdfOptionsSummary(); }; });
  if(els.pdfWinnerSummaryBtn) els.pdfWinnerSummaryBtn.onclick=()=>{ els.pdfWinCoach.checked=true; els.pdfWinRepTeam.checked=true; els.pdfWinRepOverall.checked=true; els.pdfTop50.checked=false; els.pdfEachTeam.checked=false; els.pdfCoaches.checked=false; els.pdfAllReps.checked=false; updatePdfOptionsSummary(); };
  if(els.pdfFullReportBtn) els.pdfFullReportBtn.onclick=()=>{ els.pdfWinCoach.checked=true; els.pdfWinRepTeam.checked=true; els.pdfWinRepOverall.checked=true; els.pdfTop50.checked=true; els.pdfEachTeam.checked=true; els.pdfCoaches.checked=true; els.pdfAllReps.checked=true; updatePdfOptionsSummary(); };
  if(els.pdfClearBreakdownsBtn) els.pdfClearBreakdownsBtn.onclick=()=>{ els.pdfTop50.checked=false; els.pdfEachTeam.checked=false; els.pdfCoaches.checked=false; els.pdfAllReps.checked=false; updatePdfOptionsSummary(); };
  if(els.pdfRestoreDefaultsBtn) els.pdfRestoreDefaultsBtn.onclick=()=>{ state.pdfOptions=defaultPdfOptions(); populatePdfOptionsModal(); };
  if(els.pdfSaveOptionsBtn) els.pdfSaveOptionsBtn.onclick=()=>{ const o=readPdfOptionsFromModal(); if(!pdfHasAnyContent(o)) return alert('Select at least one winner or breakdown option.'); savePdfOptions(o); closeModal('pdfOptionsModal'); };
  if(els.pdfSaveExportBtn) els.pdfSaveExportBtn.onclick=()=>{ const o=readPdfOptionsFromModal(); if(!pdfHasAnyContent(o)) return alert('Select at least one winner or breakdown option.'); savePdfOptions(o); closeModal('pdfOptionsModal'); exportPDF(); };
  els.clearOutputBtn.onclick=()=>{els.workArea.innerHTML='<div class="empty"></div>';};
  if(els.researchBtn) els.researchBtn.onchange=async()=>{ const v=els.researchBtn.value; els.researchBtn.value=''; if(v==='listTester') openListTester(); if(v==='open') await (window.AllStarStudio?AllStarStudio.home():openResearchWorkspace()); if(v==='clear') clearResearchItemsWithConfirm(); };
  if(els.listTesterBtn) els.listTesterBtn.onclick=openListTester;
  if(els.runListTesterBtn) els.runListTesterBtn.onclick=runListTester;
  if(els.clearListTesterBtn) els.clearListTesterBtn.onclick=clearListTester;
  if(els.copyListTesterCoachesBtn) els.copyListTesterCoachesBtn.onclick=copyListTesterCoaches;
  if(els.exportListTesterBtn) els.exportListTesterBtn.onclick=exportListTesterResults;
  if(els.exportListTesterPdfBtn) els.exportListTesterPdfBtn.onclick=exportListTesterPdf;
  if(els.listTesterInput) els.listTesterInput.addEventListener('keydown',e=>{ if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){ e.preventDefault(); runListTester(); } });
  if(els.listTesterCheckEnabled) els.listTesterCheckEnabled.onchange=()=>{ updateListTesterCheckMeta(); };
  if(els.listTesterCheckPreset) els.listTesterCheckPreset.onchange=applyListTesterCheckPreset;
  if(els.listTesterCheckSource) els.listTesterCheckSource.onchange=()=>populateListTesterCheckHeaders({keepHeader:false,keepDate:false});
  if(els.listTesterCheckHeader) els.listTesterCheckHeader.onchange=updateListTesterCheckMeta;
  if(els.listTesterCheckDateHeader) els.listTesterCheckDateHeader.onchange=updateListTesterCheckMeta;
  if(els.listTesterCheckContains) els.listTesterCheckContains.oninput=debounce(updateListTesterCheckMeta,120);
  [els.listTesterCheckStartDate,els.listTesterCheckEndDate].forEach(x=>{ if(x) x.onchange=updateListTesterCheckMeta; });
  if(els.addResearchItemBtn) els.addResearchItemBtn.onclick=()=>openResearchItemEditor(null); if(els.researchApplyTemplateBtn) els.researchApplyTemplateBtn.onclick=applyResearchTemplate;
  [[els.researchAddIncludeOrgBtn,'includeOrgs',els.researchIncludeOrgInput],[els.researchAddIncludeTeamBtn,'includeTeams',els.researchIncludeTeamInput],[els.researchAddIncludeRepBtn,'includeReps',els.researchIncludeRepInput],[els.researchAddExcludeOrgBtn,'excludeOrgs',els.researchExcludeOrgInput],[els.researchAddExcludeTeamBtn,'excludeTeams',els.researchExcludeTeamInput],[els.researchAddExcludeRepBtn,'excludeReps',els.researchExcludeRepInput]].forEach(([button,type,input])=>{ if(button) button.onclick=()=>addResearchPopulationSelection(type,input); if(input) input.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); addResearchPopulationSelection(type,input); } }); });
  [el('researchWeeklyCoverageEnabled'),el('researchWeeklyCoverageMin')].forEach(input=>input?.addEventListener(input.type==='checkbox'?'change':'input',()=>{scheduleResearchWeeklyPreview();updateGuidedResearchUi();scheduleResearchJoinPreview();}));
  document.querySelectorAll('[data-monthly-area]').forEach(button=>button.onclick=()=>openMonthlyImport(button.dataset.monthlyArea));
  initResearchRateControls();
  if(els.researchTypedMeasure) els.researchTypedMeasure.onchange=renderResearchTypedMeasureMeta;
  if(els.researchMissingBehavior) els.researchMissingBehavior.onchange=renderResearchTypedMeasureMeta;
  if(els.researchUseTypedMeasureBtn) els.researchUseTypedMeasureBtn.onclick=()=>applyResearchTypedMeasureToEditor(false);
  if(els.researchAddTypedMeasureColumnBtn) els.researchAddTypedMeasureColumnBtn.onclick=()=>applyResearchTypedMeasureToEditor(true);
  if(els.researchPreviewMeasureSamplesBtn) els.researchPreviewMeasureSamplesBtn.onclick=previewResearchMeasureSamples;
  document.querySelectorAll('[data-guided-template]').forEach(b=>b.onclick=()=>applyGuidedResearchTemplate(b.dataset.guidedTemplate));
  if(els.addGuidedConditionBtn) els.addGuidedConditionBtn.onclick=()=>{ state.editingGuidedResearchActive=true; state.editingGuidedResearchConditions=state.editingGuidedResearchConditions||[]; state.editingGuidedResearchConditions.push({id:id(),logic:state.editingGuidedResearchConditions.length?'and':'and',source:els.guidedPrimarySource?.value||els.researchSource?.value||'',field:'',expression:false,operator:'contains',value:'',value2:'',caseSensitive:false,exactPhrase:false,normalizeSpacing:true}); renderGuidedResearchConditions(); activateGuidedResearch(); };
  if(els.guidedEvidenceSources) els.guidedEvidenceSources.onchange=()=>{ const selected=guidedSelectedEvidenceSources(); if(selected.length&&!selected.includes(els.guidedPrimarySource.value)) els.guidedPrimarySource.value=selected[0]; activateGuidedResearch(); };
  if(els.guidedPrimarySource) els.guidedPrimarySource.onchange=()=>{ const primary=els.guidedPrimarySource.value; if(els.guidedEvidenceSources&&![...els.guidedEvidenceSources.selectedOptions].some(o=>o.value===primary)){ const previous=guidedSelectedEvidenceSources();[...els.guidedEvidenceSources.options].forEach(o=>o.selected=o.value===primary||(previous.length>1&&o.selected)); } populateResearchFieldSelectors({source:primary}); renderGuidedResearchConditions(); activateGuidedResearch(); };
  if(els.guidedRecordType) els.guidedRecordType.onchange=()=>{ const source=els.guidedRecordType.value; if(source!=='custom'&&guidedSourceChoices().some(o=>o.value===source)){ els.guidedPrimarySource.value=source; [...els.guidedEvidenceSources.options].forEach(o=>{ if(o.value===source) o.selected=true; }); } activateGuidedResearch(); };
  ['guidedResearchSubject','guidedResearchQuestion','guidedPercentageUnit','guidedAggregate','guidedRankUnit','guidedMeasureField','guidedBreakdown','guidedBreakdownColumn','guidedDisplay','guidedSort'].forEach(id=>{ if(els[id]) els[id].addEventListener(els[id].tagName==='SELECT'?'change':'input',activateGuidedResearch); });
  if(els.guidedResearchTitle) els.guidedResearchTitle.addEventListener('input',()=>{ state.editingGuidedResearchActive=true; els.researchTitleInput.value=els.guidedResearchTitle.value; updateGuidedResearchUi(); });
  if(els.exportResearchBtn) els.exportResearchBtn.onclick=exportResearchConfig;
  if(els.renderAllResearchBtn) els.renderAllResearchBtn.onclick=renderAllResearchItems;
  if(els.buildResearchIndexBtn) els.buildResearchIndexBtn.onclick=async()=>{ showProgress('Preparing only sources used by saved Research items...',4); const prepared=await ensureResearchItemsExecutionIndexes(state.researchItems||[],{start:4,end:96,showProgress:true}); updateResearchCacheBadge(); setResearchCanvasStatus(`${prepared.sources.length.toLocaleString()} used source${prepared.sources.length===1?'':'s'} prepared in ${prepared.totalMs.toLocaleString()} ms.`); hideProgress(); };
  if(els.clearResearchCacheBtn) els.clearResearchCacheBtn.onclick=()=>{ clearResearchComputedCaches('manual clear'); setResearchCanvasStatus('Cached Research results cleared. The fast source index remains available until data changes.'); };
  if(els.clearResearchRenderedBtn) els.clearResearchRenderedBtn.onclick=clearStoredResearchRenderedResults;
  if(els.stopResearchRenderBtn) els.stopResearchRenderBtn.onclick=()=>cancelResearchRenderAll('Stopping after the current safe checkpoint...');
  if(els.newMetricBtn) els.newMetricBtn.onclick=()=>openMetricEditor('');
  if(els.metricSearchInput) els.metricSearchInput.oninput=()=>renderMetricList();
  if(els.metricSourceSelect) els.metricSourceSelect.onchange=()=>{ const chosen=els.metricSourceSelect.value; if(isDatedStatsSource(chosen)){closeModal('metricEditorModal');return openDatedStatsMetricEditor(undefined,chosen);} refreshMetricDatalist(); if(chosen) els.metricSourceSelect.value=chosen; state.editingMetricGear={...researchGearDefault()}; state.editingMetricRules=(state.editingMetricRules||[]).map(r=>({...r,gear:{...researchGearDefault()},selectedValues:[]})); renderMetricRules(); renderMetricComponentFields(); handleMetricModeOrRangeChange(); };
  if(el('metricSMSPreset'))el('metricSMSPreset').onclick=applySegmentSMSPreset;
  for(const id of ['metricComponents','metricExcludeZero','metricExcludeMissing','metricMissingAsZero','metricComponentUnit'])if(el(id))el(id).onchange=()=>{handleMetricModeOrRangeChange();};
  if(el('metricPreviewGrouping'))el('metricPreviewGrouping').onchange=renderMetricFoundPreview;
  if(els.metricModeSelect) els.metricModeSelect.onchange=handleMetricModeOrRangeChange;
  if(els.metricWithinUseRange) els.metricWithinUseRange.onchange=handleMetricModeOrRangeChange;
  if(els.metricFieldInput) els.metricFieldInput.oninput=validateMetricNumeric;
  if(els.metricPercentOfField) els.metricPercentOfField.oninput=validateMetricNumeric;
  if(el('previewMetricFoundBtn')) el('previewMetricFoundBtn').onclick=renderMetricFoundPreview;
  if(els.metricFieldGearBtn) els.metricFieldGearBtn.onclick=openMetricValuePicker; if(els.metricFieldInput) els.metricFieldInput.oninput=()=>{ const box=el('metricFoundPreview'); if(box) box.classList.add('hidden'); validateMetricNumeric(); attachModelReferencePicker(els.metricEditorModal); };
  if(els.addMetricAndBtn) els.addMetricAndBtn.onclick=()=>{state.editingMetricRules.push({join:'AND',op:'is'});renderMetricRules();};
  if(els.addMetricOrBtn) els.addMetricOrBtn.onclick=()=>{state.editingMetricRules.push({join:'OR',op:'is'});renderMetricRules();};
  if(els.saveMetricBtn) els.saveMetricBtn.onclick=()=>saveMetricFromEditor(false);
  if(els.saveExitMetricBtn) els.saveExitMetricBtn.onclick=()=>saveMetricFromEditor(true);
  if(els.deleteMetricBtn) els.deleteMetricBtn.onclick=async ()=>{ const idv=els.metricEditId.value; if(idv&&confirm('Delete this metric?')){ const prev=state.metrics; state.metrics=state.metrics.filter(m=>m.id!==idv); const ok=await saveMetrics(); if(ok){ renderMetricList(); closeModal('metricEditorModal'); } else state.metrics=prev; }};
  if(els.exportMetricsBtn) els.exportMetricsBtn.onclick=exportMetricsConfig;
  if(els.importMetricsFile) els.importMetricsFile.onchange=async e=>{ const f=e.target.files[0]; if(!f) return; try{ await importMetricsConfig(await f.text()); }catch(err){ alert('Metric import failed.'); } e.target.value=''; };
  if(els.importResearchFile) els.importResearchFile.onchange=async e=>{ const f=e.target.files[0]; if(!f) return; try{ await importResearchConfig(await f.text()); }catch(err){ console.error(err); alert('Research import failed. Choose a valid TXT/JSON export.'); } e.target.value=''; };
  if(els.createOrgBtn) els.createOrgBtn.onclick=createOrg;
  if(els.saveOrgBtn) els.saveOrgBtn.onclick=()=>{ const o=activeOrg(); if(!o) return createOrg(); o.name=(els.orgNameInput.value||'New Org').trim(); o.updatedAt=new Date().toISOString(); saveOrgs(); renderOrgBuilder(); };
  if(els.duplicateOrgBtn) els.duplicateOrgBtn.onclick=()=>{ const o=activeOrg(); if(!o) return; const cp=normalizeOrg({...clonePlain(o),id:id(),name:o.name+' copy',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}); state.orgs.push(cp); state.activeOrgId=cp.id; saveOrgs(); renderOrgBuilder(); };
  if(els.deleteOrgBtn) els.deleteOrgBtn.onclick=()=>{ const o=activeOrg(); if(o&&confirm(`Delete org "${o.name}"?`)){ state.orgs=state.orgs.filter(x=>x.id!==o.id); state.activeOrgId=state.orgs[0]?.id||''; saveOrgs(); renderOrgBuilder(); } };
  if(els.exportOrgsBtn) els.exportOrgsBtn.onclick=exportOrgs;
  if(els.importOrgsFile) els.importOrgsFile.onchange=async e=>{ const f=e.target.files[0]; if(!f) return; try{ importOrgs(await f.text()); }catch(err){ alert('Org import failed.'); } e.target.value=''; };
  if(els.orgSearchInput) els.orgSearchInput.oninput=()=>{ state.orgSearch=els.orgSearchInput.value; renderOrgBuilder(); };
  if(els.orgCoachSearchInput) els.orgCoachSearchInput.oninput=()=>{ state.orgCoachSearch=els.orgCoachSearchInput.value; renderOrgBuilder(); };
  if(els.selectVisibleOrgCoachesBtn) els.selectVisibleOrgCoachesBtn.onclick=()=>{ const o=activeOrg(); if(!o) return; const next=new Set(o.coachNames||[]); knownCoachNames().filter(c=>!state.orgCoachSearch||normalizeOrgName(c).includes(normalizeOrgName(state.orgCoachSearch))).forEach(c=>next.add(c)); o.coachNames=[...next].sort((a,b)=>a.localeCompare(b)); saveOrgs(); renderOrgBuilder(); };
  if(els.clearOrgCoachesBtn) els.clearOrgCoachesBtn.onclick=()=>{ const o=activeOrg(); if(!o) return; o.coachNames=[]; saveOrgs(); renderOrgBuilder(); };
  if(els.clearResearchBtn) els.clearResearchBtn.onclick=clearResearchItemsWithConfirm;
  if(els.researchSource) els.researchSource.onchange=()=>{ scheduleResearchWeeklyPreview(); populateResearchFieldSelectors({}); populateResearchTypedMeasurePicker(currentResearchItemFromEditor()); renderResearchTypedMeasureMeta(); if(state.editingPercentBuilder&&state.editingPercentBuilder.fromMode!=='custom_expression') state.editingPercentBuilder.qualifierSource=els.researchSource.value; renderResearchColumnsEditor(); renderPercentBuilderEditor(currentResearchItemFromEditor()); scheduleResearchJoinPreview(); updateResearchBuilderVisibility(); };
  if(els.researchOutputType) els.researchOutputType.onchange=()=>{ const t=els.researchOutputType.value, graph=['line','bar','scatter','histogram','heatmap','box','pie'].includes(t); if(graph&&els.researchShowValues) els.researchShowValues.checked=true; if(t==='line'&&els.researchUseDots) els.researchUseDots.checked=true; if(t==='heatmap'&&els.researchUseSecondaryGroup) els.researchUseSecondaryGroup.value='yes'; if(t==='scatter'&&els.researchAnalysisGrain?.value==='auto') els.researchAnalysisGrain.value='representatives'; if(t==='histogram'&&els.researchValueMode) els.researchValueMode.value='count'; if((graph||els.researchUseSecondaryGroup?.value==='yes')&&els.researchShowLegend) els.researchShowLegend.checked=true; populateResearchTypedMeasurePicker(currentResearchItemFromEditor()); validateResearchEditor(); updateResearchBuilderVisibility(); };
  if(els.researchAnalysisGrain) els.researchAnalysisGrain.onchange=()=>{ populateResearchTypedMeasurePicker(currentResearchItemFromEditor()); renderResearchTypedMeasureMeta(); scheduleResearchJoinPreview(); validateResearchEditor(); };
  if(els.researchCrossSourceJoin) els.researchCrossSourceJoin.onchange=()=>{ scheduleResearchJoinPreview(); validateResearchEditor(); };
  if(els.researchUnmatchedBehavior) els.researchUnmatchedBehavior.onchange=scheduleResearchJoinPreview;
  [els.researchGroupField,els.researchSecondaryGroupField,els.researchPanelField].forEach(input=>{ if(input) input.addEventListener('input',debounce(()=>{ scheduleResearchJoinPreview(); validateResearchEditor(); },160)); });
  if(els.researchValueMode) els.researchValueMode.onchange=updateResearchBuilderVisibility; if(els.researchWithinUseRange) els.researchWithinUseRange.onchange=updateResearchBuilderVisibility; if(els.researchGroupMultiAdd) els.researchGroupMultiAdd.onchange=updateResearchBuilderVisibility; if(els.researchUseSecondaryGroup) els.researchUseSecondaryGroup.onchange=()=>{ if(els.researchUseSecondaryGroup.value==='yes'&&els.researchShowLegend) els.researchShowLegend.checked=true; updateResearchBuilderVisibility(); }; if(els.researchValueField) els.researchValueField.oninput=validateResearchEditor; if(els.researchPercentOfField) els.researchPercentOfField.oninput=validateResearchEditor;
  if(els.researchModelSelect) els.researchModelSelect.onchange=()=>populateResearchCriteria();
  if(els.addResearchFilterBtn) els.addResearchFilterBtn.onclick=()=>{ state.editingResearchFilters.push({include:'include',op:'contains'}); renderResearchFiltersEditor(); };
  if(els.addResearchColumnBtn) els.addResearchColumnBtn.onclick=()=>{ state.editingResearchColumns.push({label:'Value',mode:'count',field:''}); renderResearchColumnsEditor(); }; if(els.researchGroupMultiAdd) els.researchGroupMultiAdd.onchange=renderResearchGroupAxisItemsEditor; if(els.researchGroupMultiAddBtn) els.researchGroupMultiAddBtn.onclick=()=>{ const v=(els.researchGroupMultiAddInput.value||'').trim(); if(!v) return; state.editingResearchGroupAxisItems=state.editingResearchGroupAxisItems||[]; state.editingResearchGroupAxisItems.push({id:id(),expression:v,label:'',conditionResult:'true'}); els.researchGroupMultiAddInput.value=''; renderResearchGroupAxisItemsEditor(); };
  if(els.previewResearchFoundBtn) els.previewResearchFoundBtn.onclick=()=>{ if(state.editingGuidedResearchActive) syncGuidedResearchToAdvanced(); const validation=state.editingGuidedResearchActive?validateGuidedResearch(false):{ok:true,errors:[]}; if(!validation.ok){ alert(validation.errors.join('\n')); return; } renderResearchFoundPreview(); };
  if(els.saveResearchItemBtn) els.saveResearchItemBtn.onclick=saveResearchItemFromEditor;
  if(els.coachtoolsFiles) els.coachtoolsFiles.onchange=e=>{ const files=Array.from(e.target.files||[]); e.target.value=''; if(files.length) stageCoachToolsImportFiles(files); };
  if(els.coachtoolsImportAllBtn) els.coachtoolsImportAllBtn.onclick=()=>importCoachToolsBatch();
  wireAllstarBatchReview();
  if(el('monthlyManagersBtn'))el('monthlyManagersBtn').onclick=openMonthlyManagerReport;
  for(const [id,area,readOnly] of [['monthlyRetailBtn','retail',false],['monthlyReferralBtn','referral',false],['monthlyMixedBtn','mixed',false],['monthlyRetailSettingsBtn','retail',true],['monthlyReferralSettingsBtn','referral',true]]) if(el(id)) el(id).onclick=()=>openMonthlyImport(area,readOnly);
  renderMonthlyImportSummary();
  els.retailFile.onchange=e=>{const f=e.target.files[0]; if(f) loadRetailFile(f);};
  if(els.rosterReassignmentArea) els.rosterReassignmentArea.onchange=()=>{ clearRosterReassignmentPreview(); restoreImportFileLabels(); };
  if(els.rosterReassignmentFile) els.rosterReassignmentFile.onchange=e=>{ const f=e.target.files[0]; if(f) previewRosterReassignmentFile(f); };
  if(els.applyRosterReassignmentBtn) els.applyRosterReassignmentBtn.onclick=applyRosterReassignment;
  if(els.applyRosterReassignmentFootBtn) els.applyRosterReassignmentFootBtn.onclick=applyRosterReassignment;
  if(els.clearRosterReassignmentBtn) els.clearRosterReassignmentBtn.onclick=clearRosterReassignmentPreview;
  els.referralFile.onchange=e=>{const f=e.target.files[0]; if(f) loadReferralFile(f);};
  els.qaFile.onchange=e=>{const f=e.target.files[0]; if(f) loadQAFile(f);};
  if(els.qaDirectFile) els.qaDirectFile.onchange=e=>{const f=e.target.files[0]; if(f) loadDirectQAFile(f);};
  if(els.clearQADirectFileBtn) els.clearQADirectFileBtn.onclick=clearDirectQAFile;
  els.checklistFile.onchange=e=>{const f=e.target.files[0]; if(f) loadChecklistFile(f);};
  if(els.documentedCoachingFile) els.documentedCoachingFile.onchange=e=>{const f=e.target.files[0]; if(f) loadChecklistLikeFile(f,'documented_coaching');};
  if(els.compCallsFile) els.compCallsFile.onchange=e=>{const f=e.target.files[0]; if(f) loadChecklistLikeFile(f,'comp_calls');};
  if(els.packagedFile) els.packagedFile.onchange=e=>{const f=e.target.files[0]; if(f) loadPackagedFile(f);};
  els.createModelBtn.onclick=()=>openEditModel(null);
  els.exportModelsBtn.onclick=()=>downloadText('all_star_models.txt', serializeModelsForExport(state.models||[]));
  els.coachingDiagnosticsBtn.onclick=()=>openCoachingDiagnostics();
  els.importModelsFile.onchange=async e=>{const f=e.target.files[0]; if(!f) return; const text=await f.text(); try{parseModelsImportText(text).forEach(upsertModel); saveModels(); renderEditModelSafe(); renderMassHeaderCheck();}catch(err){console.error(err); alert('Import failed. Make sure this is a model TXT/JSON export.');} e.target.value='';};
  els.addCriterionBtn.onclick=()=>{syncEditModelFields(); state.editModel.criteria.push(emptyCriterion()); renderEditModel();};
  els.cancelModelBtn.onclick=els.cancelModelTopBtn.onclick=()=>closeModal('editModelModal');
  els.saveModelBtn.onclick=()=>saveEditModel(false);
  els.saveExitModelBtn.onclick=()=>saveEditModel(true);
  els.modelNameInput.oninput=()=>{ if(state.editModel) state.editModel.name=els.modelNameInput.value; };
  els.modelTypeInput.onchange=()=>{ if(state.editModel) state.editModel.type=els.modelTypeInput.value; };
  els.modelTiebreakerInput.onchange=()=>{ if(state.editModel) state.editModel.tiebreaker=els.modelTiebreakerInput.value; };
  if(els.runSingleTab) els.runSingleTab.onclick=()=>applyRunMode('single');
  if(els.runMultiTab) els.runMultiTab.onclick=()=>applyRunMode('multi');
  if(els.runModelSelect) els.runModelSelect.onchange=()=>{ updateRunQADateField(); setDefaultRunDates(); renderTeamSelect(); updateMultiRunSummary(); saveRunSettings(); beginSelectedModelPreparation(); };
  if(els.runStartDate) els.runStartDate.onchange=()=>{ updateMultiRunSummary(); saveRunSettings(); };
  if(els.runEndDate) els.runEndDate.onchange=()=>{ updateMultiRunSummary(); saveRunSettings(); };
  if(els.runViewSelect) els.runViewSelect.onchange=()=>{ updateMultiRunSummary(); saveRunSettings(); };
  if(els.hideNoScoreReps) els.hideNoScoreReps.onchange=()=>{ if(els.hideNoScoreThreshold) els.hideNoScoreThreshold.classList.toggle('hidden', !els.hideNoScoreReps.checked); saveRunSettings(); };
  if(els.hideNoScoreThreshold) els.hideNoScoreThreshold.onchange=saveRunSettings;
  if(els.rankRepresentativesWithinTeam) els.rankRepresentativesWithinTeam.onchange=()=>{ updateMultiRunSummary(); saveRunSettings(); };
  if(els.runQADateSelect) els.runQADateSelect.onchange=()=>{ setDefaultRunDates(); saveRunSettings(); beginSelectedModelPreparation(); };
  if(els.runQATeamScoreMode) els.runQATeamScoreMode.onchange=()=>{ saveRunSettings(); beginSelectedModelPreparation(); };
  if(els.runOrgSearchInput) els.runOrgSearchInput.oninput=()=>{ state.runOrgSearch=els.runOrgSearchInput.value; renderRunOrgSelect(); };
  if(els.clearRunOrgsBtn) els.clearRunOrgsBtn.onclick=()=>{ state.runIncludeOrgs.clear(); state.runExcludeOrgs.clear(); renderRunOrgSelect(); saveRunSettings(); };
  if(els.multiRunOrgSearch) els.multiRunOrgSearch.oninput=()=>{ state.multiRunOrgSearch=els.multiRunOrgSearch.value; renderMultiRunOrgSelect(); };
  if(els.multiRunSelectVisibleBtn) els.multiRunSelectVisibleBtn.onclick=()=>{ visibleMultiRunOrgs().forEach(o=>state.multiRunOrgIds.add(o.id)); renderMultiRunOrgSelect(); saveRunSettings(); };
  if(els.multiRunClearBtn) els.multiRunClearBtn.onclick=()=>{ state.multiRunOrgIds.clear(); renderMultiRunOrgSelect(); saveRunSettings(); };
  els.teamSearchInput.oninput=()=>{ syncTeamSelectionsFromDom(); state.teamSearch=els.teamSearchInput.value; renderTeamSelect(); };
  els.addVisibleTeamsBtn.onclick=()=>setVisibleTeamsChecked(true);
  els.removeVisibleTeamsBtn.onclick=()=>setVisibleTeamsChecked(false);
  els.selectAllTeamsBtn.onclick=()=>{ state.teamSelectionInitialized=true; state.selectedTeams=new Set(runTeamNames()); renderTeamSelect(); saveRunSettings(); };
  els.clearTeamsBtn.onclick=()=>{ state.teamSelectionInitialized=true; state.selectedTeams.clear(); renderTeamSelect(); saveRunSettings(); };
  if(els.teamManagerSearch) els.teamManagerSearch.oninput=debounce(()=>renderTeamsImportedModal(),180);
  if(els.teamRepSearch) els.teamRepSearch.oninput=debounce(()=>{ if(state.activeTeam) renderCachedTeamDetails(state.activeTeam); },180);
  if(els.selectAllTeamRepsBtn) els.selectAllTeamRepsBtn.onclick=()=>setVisibleTeamRepsChecked(true);
  if(els.unselectAllTeamRepsBtn) els.unselectAllTeamRepsBtn.onclick=()=>setVisibleTeamRepsChecked(false);
  if(els.moveTeamBtn) els.moveTeamBtn.onclick=moveSelectedRepsToTeam;
  if(els.teamConnectThreshold) els.teamConnectThreshold.oninput=renderTeamConnectionPanel;
  if(els.connectVisibleRepMatchesBtn) els.connectVisibleRepMatchesBtn.onclick=()=>connectRepMatches(true);
  if(els.connectAllRepMatchesBtn) els.connectAllRepMatchesBtn.onclick=()=>connectRepMatches(false);
  els.executeRunBtn.onclick=buildRun;

}

let coachToolsCentralSyncTimer=0;
let coachToolsCentralSyncQueue=Promise.resolve(false);
let pendingAllStarCentralSync=null;
const ALLSTAR_CENTRAL_DATASETS=new Set(['all','weeklyRetail','weeklyReferral','monthlyRetail','monthlyReferral','qa','documentedCoaching','checklist','compCoaching']);
function queueAllStarCentralSync(reason){
  if(state.lifecycle?.closing) return Promise.resolve({changed:false,cancelled:true});
  const generation=state.lifecycle.generation;
  coachToolsCentralSyncQueue=coachToolsCentralSyncQueue.catch(error=>{ console.warn('[All-Star] Previous shared data sync failed.',error); return false; }).then(async()=>{
    const result=await syncAllStarFromCoachToolsData({reason,generation,render:true});
    if(result?.busy && !state.lifecycle?.closing) scheduleAllStarCentralSync({reason});
    return result;
  });
  return coachToolsCentralSyncQueue;
}
function scheduleAllStarCentralSync(detail={}){
  if(state.lifecycle?.closing) return;
  const source=detail.source||'all';
  if(!ALLSTAR_CENTRAL_DATASETS.has(source)) return;
  // Keep the latest notification while hydration or an import owns the data.
  // In particular, a coach switch during startup must be applied afterwards.
  pendingAllStarCentralSync={source:'all',reason:detail.reason||'shared IndexedDB update'};
  clearTimeout(coachToolsCentralSyncTimer);
  if(state.startup?.running) return;
  coachToolsCentralSyncTimer=setTimeout(()=>{
    coachToolsCentralSyncTimer=0;
    if(state.lifecycle?.closing){ pendingAllStarCentralSync=null; return; }
    if(state.startup?.running) return;
    if(state.coachToolsBatchImportRunning || state.activeImportJob || state.coachRenameActive || state.reportingDataClearing){
      scheduleAllStarCentralSync(pendingAllStarCentralSync||{}); return;
    }
    const pending=pendingAllStarCentralSync; pendingAllStarCentralSync=null;
    const ready=state.importCacheStartupPromise||Promise.resolve();
    ready.then(()=>queueAllStarCentralSync(pending?.reason||'shared IndexedDB update')).catch(error=>console.warn('[All-Star] Shared CoachTools update sync failed',error));
  },350);
}

function allStarStartupRowCount(){
  return typeof allSourceKeys==='function' ? allSourceKeys().reduce((total,key)=>total+Number((getRowsRaw(key)||[]).length),0) : 0;
}
function setAllStarStartupDiagnosticPhase(label,dataset=''){
  const startup=state.startup;
  if(startup.phase) clearAllStarStartupDiagnosticPhase('success');
  const now=performance.now();
  startup.phase={label,dataset,rows:allStarStartupRowCount(),startedAt:now,token:startup.generation};
  const report=()=>{
    if(!startup.running || startup.phase?.startedAt!==now) return;
    const elapsedMs=Math.round(performance.now()-now), snapshot={phase:label,dataset:dataset||undefined,elapsedMs,rows:startup.phase.rows,activeLoadToken:startup.generation,concurrentStartupOperations:startup.running?1:0};
    startup.diagnostics.currentPhase=snapshot;
    if(els.loadingDiagnostics) els.loadingDiagnostics.textContent=`${label} · ${(elapsedMs/1000).toFixed(1)}s · ${snapshot.rows.toLocaleString()} rows · load ${snapshot.activeLoadToken}`;
    if(elapsedMs>=15000){ startup.diagnostics.stalls=[...(startup.diagnostics.stalls||[]),snapshot].slice(-10); console.warn('[All-Star Startup Stall]',snapshot); }
  };
  report(); startup.watchdogTimer=setInterval(report,5000);
}
function clearAllStarStartupDiagnosticPhase(outcome='complete'){
  const startup=state.startup, phase=startup.phase;
  if(startup.watchdogTimer){clearInterval(startup.watchdogTimer);startup.watchdogTimer=0;}
  if(phase){ startup.diagnostics.phases=[...(startup.diagnostics.phases||[]),{label:phase.label,dataset:phase.dataset,rows:phase.rows,outcome,durationMs:Math.round(performance.now()-phase.startedAt)}]; startup.phase=null; }
}
function showAllStarStartupFailure(error){
  if(els.loadingTitle) els.loadingTitle.textContent='All-Star could not finish loading';
  if(els.loadingText) els.loadingText.textContent=String(error?.message||error||'An unexpected startup operation failed.');
  if(els.loadingDiagnostics) els.loadingDiagnostics.textContent=`Phase: ${state.startup.diagnostics?.lastFailedPhase||'startup'} · load ${state.startup.generation}`;
  if(els.loadingActions) els.loadingActions.classList.remove('hidden');
  els.loadingOverlay?.classList.add('open'); els.loadingOverlay?.setAttribute('aria-hidden','false');
}


let allStarRegressionTestsLoadPromise=null;
function loadAllStarRegressionTests(){
  if(typeof window.runAllStarRegressionTests==='function') return Promise.resolve(window.runAllStarRegressionTests);
  if(allStarRegressionTestsLoadPromise) return allStarRegressionTestsLoadPromise;
  allStarRegressionTestsLoadPromise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    if(typeof window.__ALLSTAR_REGRESSION_TESTS_SOURCE__==='string') script.text=window.__ALLSTAR_REGRESSION_TESTS_SOURCE__;
    else script.src='tests/regression-tests.js';
    script.onload=()=>typeof window.runAllStarRegressionTests==='function'?resolve(window.runAllStarRegressionTests):reject(new Error('Regression tests loaded without exposing runAllStarRegressionTests().'));
    script.onerror=()=>reject(new Error('Could not load tests/regression-tests.js. Keep the full All-Star folder together.'));
    document.head.appendChild(script);
    if(script.text&&typeof window.runAllStarRegressionTests==='function') resolve(window.runAllStarRegressionTests);
  });
  return allStarRegressionTestsLoadPromise;
}
window.loadAllStarRegressionTests=loadAllStarRegressionTests;
if(new URLSearchParams(window.location.search).get('debug')==='1'){
  loadAllStarRegressionTests().then(()=>console.info('[All Star] Regression tests loaded. Run await runAllStarRegressionTests() when ready.')).catch(err=>console.error('[All Star] Regression tests could not load',err));
}

function cancelAllStarBackgroundWork(reason='lifecycle cancellation'){
  state.lifecycle.generation++;
  state.centralSyncGeneration++;
  clearTimeout(coachToolsCentralSyncTimer); coachToolsCentralSyncTimer=0;
  pendingAllStarCentralSync=null;
  if(state.importCacheSaveTimer){ clearTimeout(state.importCacheSaveTimer); state.importCacheSaveTimer=null; }
  if(state.researchWarmToken) state.researchWarmToken.cancelled=true;
  if(state.researchRenderToken) state.researchRenderToken.cancelled=true;
  if(state.researchRenderAllToken) state.researchRenderAllToken.cancelled=true;
  if(state.researchPreviewCancel) state.researchPreviewCancel.cancelled=true;
  if(state.runPrep){ state.runPrep.generation++; state.runPrep.jobs?.clear?.(); }
  state.runPreparationJobs?.clear?.();
  cancelAllStarProgressJob(reason);
}
function allStarCloseReply(requestId,dirtySaveQueued){
  try{ window.parent?.postMessage({type:'coachtools:close-ready',requestId,dirtySaveQueued:!!dirtySaveQueued},'*'); }catch(_){}
}
function prepareAllStarClose(requestId=''){
  const started=performance.now();
  if(state.lifecycle.closing){ allStarCloseReply(requestId,state.lifecycleSaveQueued); return; }
  state.lifecycle.closing=true; state.lifecycle.hidden=true;
  cancelAllStarBackgroundWork('close preparation');
  const dirty=importCacheHasDirty(),saveAlreadyRunning=!!state.importCacheSaving;
  const closePlan=window.CoachToolsClosePolicy?.allStarPersistencePlan({dirty,saveAlreadyRunning,centralSyncActive:state.centralSyncStageActive,importCacheLoading:state.importCacheLoading});
  const canQueue=closePlan?closePlan.shouldQueueDirtySave:dirty && !state.centralSyncStageActive && !saveAlreadyRunning && !state.importCacheLoading;
  state.lifecycleSaveQueued=!!canQueue;
  if(canQueue) flushImportCacheSave('close preparation',{dirtyOnly:true,noRender:true,noCompaction:true,lifecycleSave:true}).catch(error=>console.warn('[Import Cache] Close preparation save failed',error));
  state.lifecycle.closeDiagnostics={durationMs:Math.round(performance.now()-started),dirty,dirtySaveQueued:canQueue,saveAlreadyRunning,centralSyncActive:!!state.centralSyncStageActive,startupRunning:!!state.startup?.running};
  if(state.lifecycle.closeDiagnostics.durationMs>25) console.warn('[All-Star Close] Slow preparation',state.lifecycle.closeDiagnostics);
  else console.info('[All-Star Close]',state.lifecycle.closeDiagnostics);
  allStarCloseReply(requestId,canQueue);
}
async function measureAllStarStartupStep(label,task){
  const started=performance.now();
  setAllStarStartupDiagnosticPhase(label);
  try{ const result=await task(); clearAllStarStartupDiagnosticPhase('success'); return result; }
  catch(error){ state.startup.diagnostics.lastFailedPhase=label; clearAllStarStartupDiagnosticPhase('failure'); throw error; }
  finally{
    const durationMs=Math.round(performance.now()-started), diagnostics=state.startup.diagnostics||(state.startup.diagnostics={});
    diagnostics.steps={...(diagnostics.steps||{}),[label]:durationMs};
    if(durationMs>100){ diagnostics.slowOperations=[...(diagnostics.slowOperations||[]),{label,durationMs}]; console.warn('[All-Star Startup] Slow operation',{label,durationMs}); }
  }
}
async function runAllStarStartupPipeline(){
  if(state.lifecycle.closing) return false;
  state.startup.running=true; state.startup.completed=false; state.startup.diagnostics={startupSource:'defaults',sourceDatasetsLoaded:0,centralCompared:0,centralRefreshed:0,cachedSourcesReused:0,indexesReused:0,indexesRebuilt:0,indexesDeferred:0,indexedDbWrites:0,fullRenders:0,lightweightStartupRenders:0,categorizedDataTouched:false,workbookSheetsExpanded:0,progressRegressions:0,slowOperations:[],steps:{}};
  state.startup.pipelineCount++;
  const generation=++state.lifecycle.generation; state.startup.generation=generation;
  const job=createAllStarStartupJob('Loading settings…');
  const started=performance.now();
  try{
    setAllStarStartupPhase(job,0,20,'Loading settings…');
    await measureAllStarStartupStep('settings',async()=>{
      if(!state.startup.initialized){
        loadModels(); loadRepAliases(); loadResearchGroups(); loadResearchItems({definitionsOnly:true}); loadPdfOptions(); loadOrgs(); wire(); initDatedStatsWorkspace();
        configureResearchCharts();
        window.AllStarModelWorkspace?.init();
        window.AllStarWorkspaceNavigation?.init();
        window.addEventListener('coachtools:data-updated',event=>scheduleAllStarCentralSync(event.detail||{}));
        window.CoachToolsAppData?.subscribeScope?.(()=>scheduleAllStarCentralSync({source:'all',reason:'scope changed'}));
        state.startup.initialized=true;
        await loadMetrics().catch(error=>console.warn('[Research Metrics] Startup load failed',error));
      }
    });
    updateAllStarStartupProgress(job,'Settings loaded.',20);
    if(state.lifecycle.closing || generation!==state.lifecycle.generation) return false;

    setAllStarStartupPhase(job,20,85,'Connecting CoachingTools data…');
    state.importCacheStartupPromise=measureAllStarStartupStep('local cache restore',()=>loadImportCacheOnStartup({showProgress:false,deferRender:true,generation}));
    const localLoaded=await state.importCacheStartupPromise;
    await recoverCoachSavedReportRenames().catch(error=>console.warn('[Saved reports] Coach name recovery will retry on next load.',error));
    state.startup.diagnostics.startupSource=localLoaded?'local cache':'defaults';
    updateAllStarStartupProgress(job,localLoaded?'CoachingTools data connected.':'Ready for CoachingTools data.',55);
    if(state.lifecycle.closing || generation!==state.lifecycle.generation) return false;

    let reconciliation;
    do{
      reconciliation=await measureAllStarStartupStep('shared data reconciliation',()=>syncAllStarFromCoachToolsData({reason:'startup IndexedDB synchronization',generation,job,render:false,deferTeamRebuild:true,deferIndexes:true,allowLegacyBackfill:false}));
      if(reconciliation?.cancelled && !state.lifecycle.closing && generation===state.lifecycle.generation){
        // A scope switch can cancel only the shared-data attempt. Continue the
        // same hydration job with the latest scope so the loading screen closes.
        pendingAllStarCentralSync=null;
        await yieldToBrowser();
      }
    }while(reconciliation?.cancelled && !state.lifecycle.closing && generation===state.lifecycle.generation);
    if(reconciliation?.cancelled || state.lifecycle.closing || generation!==state.lifecycle.generation) return false;
    updateAllStarStartupProgress(job,'CoachingTools data ready.',85);
    if(importCacheHasDirty()){
      const saved=await measureAllStarStartupStep('incremental cache commit',()=>flushImportCacheSave('Allstar startup batch complete',{dirtyOnly:true,noCompaction:true,noRender:true,deferIndexes:true}));
      if(saved) state.startup.diagnostics.indexedDbWrites=Number(state.startup.diagnostics.indexedDbWrites||0)+1;
    }
    const reconciliationWarning=reconciliation?.error ? 'Shared refresh needs retry; the previous valid state was retained.' : '';
    setAllStarStartupPhase(job,85,100,reconciliationWarning||'Preparing interface…');
    const changedSources=reconciliation?.changedSources||[];
    await measureAllStarStartupStep('interface render',()=>Promise.resolve(renderAllStarAfterDataBatch({sourcesChanged:localLoaded?allSourceKeys():changedSources,teamsChanged:false,aliasesChanged:false,reason:'Allstar startup lightweight render',startup:true})));
    state.startup.completed=true;
    const sourceGroups=typeof currentCoachToolsDataGroups==='function'?currentCoachToolsDataGroups():[];
    state.startup.diagnostics={...(state.startup.diagnostics||{}),sourceDatasetsLoaded:sourceGroups.filter(group=>group.ready).length,durationMs:Math.round(performance.now()-started),categorizedDataTouched:false};
    console.info('[All-Star Startup]',state.startup.diagnostics);
    finishAllStarStartupProgress(job,'Ready.');
    window.AllStarWorkspaceNavigation?.refresh();
    return true;
  }catch(error){
    console.warn('[All-Star] Startup retained the last valid state.',error);
    if(!state.lifecycle.closing){ renderAllStarAfterDataBatch({sourcesChanged:[],reason:'startup recovery',startup:true}); showAllStarStartupFailure(error); }
    return false;
  }finally{
    clearAllStarStartupDiagnosticPhase('finished'); state.startup.running=false;
    if(state.startup.completed && pendingAllStarCentralSync && !state.lifecycle.closing) scheduleAllStarCentralSync(pendingAllStarCentralSync);
  }
}
function startAllStar(){
  state.startup.requestCount++;
  if(state.lifecycle.closing) return Promise.resolve(false);
  if(state.startup.completed) return Promise.resolve(true);
  if(state.startup.promise && state.startup.running){ state.startup.diagnostics.awaitedExisting=Number(state.startup.diagnostics?.awaitedExisting||0)+1; return state.startup.promise; }
  const flight=runAllStarStartupPipeline(); state.startup.promise=flight;
  flight.finally(()=>{ if(state.startup.promise===flight) state.startup.promise=null; });
  return flight;
}

window.addEventListener('message',event=>{
  const type=event.data?.type;
  if(type==='coachtools:prepare-close') prepareAllStarClose(event.data.requestId||'');
  if(type==='coachtools:cancel-data-loads' && !state.lifecycle.closing) cancelAllStarBackgroundWork('desktop cancellation');
  if(type==='coachtools:app-hidden' && !state.lifecycle.closing){
    state.lifecycle.hidden=true;
    if(!state.startup.running && !state.centralSyncStageActive && importCacheHasDirty()) scheduleImportedDataSave('hidden dirty save',{delay:0,silent:true,dirtyOnly:true,noRender:true,noCompaction:true,lifecycleSave:true});
  }
  if(type==='coachtools:app-visible' && !state.lifecycle.closing){
    state.lifecycle.hidden=false;
    if(!state.startup.completed) startAllStar();
  }
});
window.addEventListener('pagehide',()=>{ state.lifecycle.hidden=true; cancelAllStarBackgroundWork('pagehide'); });
document.addEventListener('visibilitychange',()=>{
  state.lifecycle.hidden=document.visibilityState==='hidden';
  if(state.lifecycle.hidden && !state.lifecycle.closing){
    if(!state.startup.running && !state.centralSyncStageActive && importCacheHasDirty()) scheduleImportedDataSave('hidden dirty save',{delay:0,silent:true,dirtyOnly:true,noRender:true,noCompaction:true,lifecycleSave:true});
  }else if(!state.lifecycle.closing){
    if(!state.startup.completed) startAllStar();
  }
});
if(els.loadingRetryBtn) els.loadingRetryBtn.onclick=()=>{ state.startup.completed=false; startAllStar(); };
if(els.loadingTroubleshootBtn) els.loadingTroubleshootBtn.onclick=()=>{ hideProgress({force:true}); openTroubleshoot('documented_coaching'); };
if(els.loadingContinueBtn) els.loadingContinueBtn.onclick=()=>{ hideProgress({force:true}); setStatus(); };
startAllStar();
