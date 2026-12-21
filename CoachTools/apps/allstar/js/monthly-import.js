/* Adapter into the existing All-Star sources, rosters and verified import transaction. */
'use strict';
// Use the same offline-capable worker as other Allstar file pickers.
window.CoachToolsMonthlyWorkbookReader=(buffer,job)=>parseAllStarWorkbook(buffer,{cellDates:false,raw:false},job);
function monthlyAreaData(...args){
  const steps=monthlyAreaSteps(...args);
  let step;
  do{step=steps.next();}while(!step.done);
  return step.value;
}
function* monthlySnapshot(bundle){
  const M=window.CoachToolsMonthly,copy=M.draft(bundle);
  for(const f of [copy.opportunity,...copy.wipers]){
    if(!f)continue;
    for(const key of ['rows','aoa']){
      if(!Array.isArray(f[key]))continue;
      const rows=f[key],result=[];
      for(let offset=0;offset<rows.length;offset+=64){
        yield 'Preparing '+f.name+' · '+offset+' / '+rows.length;
        result.push(...M.clone(rows.slice(offset,offset+64)));
      }
      f[key]=result;
    }
  }
  return copy;
}
function monthlySelectionMatch(selection){
  if(!selection)return ()=>true;
  const key=window.CoachToolsMonthly.key;
  const selected=new Set(selection.map(([name,coach])=>JSON.stringify([key(name),key(coach)])));
  return r=>selected.has(JSON.stringify([key(r.name),key(r.coach)]));
}
function* monthlyAreaSteps(bundle,area,current={},selection=null,compiled=null,restoring=false){
  const M=window.CoachToolsMonthly,out=compiled||M.compile(bundle,selection?{selection}:{}),fileName=M.bundleName(bundle);
  if(!out.canApply)throw new Error('Monthly bundle needs review before it can replace committed data.');
  const matches=monthlySelectionMatch(selection),rows=[];
  for(const [i,r] of out.reps.entries()){
    if(i%256===0)yield 'Checking monthly assignments';
    if(r.area===area&&matches(r))rows.push(r);
  }
  const metadata=Object.fromEntries(Object.entries(out.fieldMetadata||{}).map(([k,m])=>[k,{...m,storageUnit:m.kind==='percentage'?'percentage-points':'number'}]));
  const identity=r=>({_monthly:true,_rosterId:`monthly|${area}|${r.id}`,_rep:r.name,_repKey:fullNameIdentityKey(r.name),_rawRep:r.name,_rawRepKey:fullNameIdentityKey(r.name),_team:r.coach,_sourceArea:area,_date:'',_monthlyPeriod:out.period?.id||'',_monthlyUndated:out.undated,_manager:r.manager||'Unassigned Manager',_ranked:r.ranked!==false,_fieldStates:Object.fromEntries(Object.entries(r.fields||{}).map(([k,c])=>[k,c.status])),_fieldMeta:metadata,_importedAt:bundle.importedAt||''});
  const sv2=[],wiper=[],controlRoster=[];
  for(const [i,r] of rows.entries()){
    if(i%64===0)yield 'Preparing '+area+' roster · '+i+' / '+rows.length;
    const common=identity(r);
    sv2.push({...M.stats(r,out.consumerAsCash),...common,_sourceKey:`${area}_sv2`,_sourceRow:r.sourceRow,_monthlyStatus:Object.fromEntries(M.SEGMENTS.map(s=>[s,r.segments[s].status]))});
    wiper.push({...M.wipers(r),...common,_sourceKey:`${area}_wiper`,_monthlyStatus:r.wiper.status,_contributions:r.wiper.contributions});
    if(r.ranked!==false)controlRoster.push({...common,
      _hasKpi:r.hasOpportunity!==false,_kpiVolume:M.kpiVolume(r),
      _hasKpiData:r.hasOpportunity!==false&&(M.SEGMENTS.some(s=>Number.isFinite(r.segments[s].rate)||Number.isFinite(r.segments[s].opportunities)||Number.isFinite(r.segments[s].appointments))||Object.values(r.fields||{}).some(c=>c.status==='valid')),
      _hasKpiCoach:r.hasOpportunity!==false&&r.hasKpiCoach!==false,
      _kpiImportedAt:bundle.opportunity?.importedAt||bundle.importedAt||'',
      _lastWiperActivity:r.wiper.contributions.reduce((time,part)=>Math.max(time,Date.parse(part.end||part.reportDate)||0),0),
      rosterId:`monthly|${area}|${r.id}`,source:area,sourceArea:area,team:r.coach,representative:r.name,displayName:r.name,originalName:r.name,fullNameKey:fullNameIdentityKey(r.name),_isControlRoster:true,_sourceKey:`${area}_control_roster`,workbook:r.hasOpportunity===false?r.wiper.contributions[0]?.file||fileName:bundle.opportunity?.name||fileName,sheetName:r.hasOpportunity===false?'Monthly Wipers':'Monthly Opportunity',rowNumber:r.sourceRow,controlRosterSchemaVersion:CONTROL_ROSTER_SCHEMA_VERSION});
  }
  const teamRows=out.teams.filter(t=>t.area===area).map(t=>({...M.stats(t,out.consumerAsCash),...M.wipers(t),'Full Team Name':t.coach,_team:t.coach,_teamKey:coachNameKey(t.coach),_sourceKey:`${area}_team_totals`,_monthly:true,_monthlyUndated:out.undated,_importedAt:bundle.importedAt||'',_monthlyPartial:out.partial,_summarySheet:t.totalSource||'Calculated total',_totalSource:t.totalSource||'Calculated total',_calculatedSegments:t.calculatedSegments,_monthlyStatus:{...Object.fromEntries(M.SEGMENTS.map(s=>[s,t.segments[s].status])),wiper:t.wiper.status}}));
  const headers=rs=>[...new Set(rs.flatMap(r=>Object.keys(r)))].filter(k=>!k.startsWith('_'));
  function* sheet(rs){
    const names=new Set();
    for(const [i,r] of rs.entries()){
      if(i%128===0)yield 'Checking '+area+' columns';
      for(const key of Object.keys(r))if(!key.startsWith('_'))names.add(key);
    }
    const columns=[...names],aoa=[columns];
    for(const [i,r] of rs.entries()){
      if(i%128===0)yield 'Preparing '+area+' statistics';
      aoa.push(columns.map(h=>r[h]));
    }
    return aoa;
  }
  const sv2Aoa=yield* sheet(sv2),wiperAoa=yield* sheet(wiper);
  const sv2Headers=sv2Aoa[0],wiperHeaders=wiperAoa[0];
  const history={...(current.monthlyHistory||{})};
  if(!restoring&&current.monthlyBundle){
    const saved=current.monthlyBundle,previous=current.monthlySummary?.period??(saved.dateMode==='undated'?null:M.compile(saved).period);
    const replaced=saved.opportunity?.canonical!==bundle.opportunity?.canonical||
      saved.wipers.some(f=>!bundle.wipers.some(next=>next.canonical===f.canonical));
    if(previous?previous.id!==out.period?.id:replaced){
      const key=previous?.id||`loaded-${saved.importedAt||'unknown'}-${saved.opportunity?.id||'wipers'}`;
      history[key]=saved;
    }
  }
  const snapshot=restoring?bundle:yield* monthlySnapshot(bundle);
  // Cache by the live rows, not the archived bundle. Replacing a month lets
  // the old projections be collected even when its raw history is retained.
  monthlyProjections.set(sv2,yield* monthlyProjectionSteps(area,snapshot,selection,out));
  return {...current,fileName,monthlyBundle:snapshot,monthlySelection:selection,monthlyHistory:history,monthlySummary:{period:out.period,undated:out.undated,importedAt:bundle.importedAt||'',partial:out.partial,wipersOnly:!!out.wipersOnly,issues:out.issues.length,files:bundle.wipers.map(f=>({id:f.id,name:f.name,importedAt:f.importedAt||'',assignments:f.assignments,replaces:f.replaces})),repCount:new Set(controlRoster.map(r=>M.key(r.team)+'|'+M.key(r._rep))).size,teamCount:teamRows.length,managerCount:out.managers?.length||0,unclassifiedCount:out.reps.filter(r=>r.area==='unclassified').length},sv2,wiper,sv2Aoa,wiperAoa,controlRoster,headers:{...(current.headers||{}),sv2:sv2Headers,wiper:wiperHeaders},...(area==='referral'&&current.itac?.length?{independentSourceStatus:{...(current.independentSourceStatus||{}),itac:'Preserved separately; coverage has not been confirmed for this Opportunity snapshot.'}}:{}),teamTotals:{...emptyTeamTotalsDataset(area),fileName:'Monthly team totals with source provenance',headers:headers(teamRows),rows:teamRows,_sourceKey:`${area}_team_totals`,diagnostics:{controlTeamsInspected:teamRows.length,teamsWithNoExtractedRow:[]}}};
}
async function restoreMonthlyBundles(data,stillActive=()=>true){
  const M=window.CoachToolsMonthly;
  if(!M)return;
  const job={get cancelled(){return !stillActive();}};
  for(const area of ['retail','referral']){
    const current=data[area],bundle=current?.monthlyBundle;
    if(!bundle)continue;
    const selection=current.monthlySelection||null;
    const out=await M.compileAsync(bundle,job,selection?{selection}:{});
    data[area]=await M.runBatches(monthlyAreaSteps(bundle,area,current,selection,out,true),job);
  }
}
function monthlyBundleAreas(bundle,out=window.CoachToolsMonthly.compile(bundle)){
  return window.CoachToolsMonthly.referralWipersOnly(bundle)?['referral']:bundle.uploadArea?[bundle.uploadArea]:(out.managers||bundle.scope==='mixed')?['retail','referral']:[...new Set(out.reps.map(r=>r.area))];
}
function monthlyUploadBundle(area,bundle){
  const M=window.CoachToolsMonthly;
  const compatible=bundle&&(bundle.uploadArea===area||(!bundle.uploadArea&&bundle.scope===area));
  return {...M.draft(compatible?bundle:M.create(area)),scope:area,uploadArea:area};
}
function monthlySavedBundles(){
  return ['retail','referral'].filter(area=>state.data[area]?.monthlyBundle).map(area=>({area,bundle:state.data[area].monthlyBundle}));
}
function applyMonthlyBundleInStage(bundle,onlyArea,selection=null,options={}){
  bundle={...bundle,importedAt:bundle.importedAt||new Date().toISOString()};
  const M=window.CoachToolsMonthly,out=options.compiled||M.compile(bundle);
  if(!out.canApply)throw new Error('Resolve monthly import issues before applying.');
  if(bundle.uploadArea&&onlyArea&&bundle.uploadArea!==onlyArea)throw new Error('This monthly upload belongs to '+bundle.uploadArea+'.');
  const areas=onlyArea?[onlyArea]:monthlyBundleAreas(bundle,out);
  // Legacy shared bundles retain their cross-area contribution check. Explicit
  // Retail and Referral uploads own independent files, even for the same labels.
  if(areas.length===1&&!bundle.uploadArea&&!options.coordinated){
    const other=areas[0]==='retail'?'referral':'retail',otherBundle=state.data[other]?.monthlyBundle;
    if(otherBundle&&!otherBundle.uploadArea){const otherOut=M.compile(otherBundle);if(out.undated||otherOut.undated||otherOut.period?.id===out.period?.id){const used=new Set(otherOut.reps.filter(r=>r.area===other).flatMap(r=>r.wiper.contributions.map(c=>`${c.fileId}:${c.row}`)));if(out.reps.filter(r=>r.area===areas[0]).some(r=>r.wiper.contributions.some(c=>used.has(`${c.fileId}:${c.row}`))))throw new Error('Some wiper contributions are already assigned to the other monthly area. Use one mixed-area bundle and review the coach mapping.');}}
  }
  for(const area of areas){
    state.data[area]=options.prepared?.[area]||monthlyAreaData(bundle,area,state.data[area],selection,selection?null:out);
    const d=state.data[area];
    replaceWorkbookCache(area,{fileName:d.fileName,sheetNames:['Monthly Opportunity','Monthly Wipers'],selectedSheets:{[`${area}_sv2`]:'Monthly Opportunity',[`${area}_wiper`]:'Monthly Wipers'},aoaBySheet:{'Monthly Opportunity':d.sv2Aoa,'Monthly Wipers':d.wiperAoa}},'monthly export bundle');
    for(const source of [`${area}_sv2`,`${area}_wiper`,`${area}_team_totals`]){noteCategorizationSourceVersion(source,getRowsUnscoped(source));state.sourceMeta[source]={...(state.sourceMeta[source]||{}),monthlyFormat:1,monthlyPartial:out.partial,monthlyPeriod:out.period?.id||'',monthlyUndated:out.undated,lastImportedAt:bundle.importedAt};}
    for(const source of [`${area}_sv2`,`${area}_wiper`,`${area}_team_totals`])state.sourceMeta[source]={...(state.sourceMeta[source]||{}),importJobId:state.activeImportJob?.id};
    (area==='retail'?markRetailPersistenceDirty:markReferralPersistenceDirty)('monthly export bundle');
    markCategorizationNeeded('Monthly bundle updated',[`${area}_sv2`,`${area}_wiper`]);
  }
  return true;
}
async function commitMonthlyBundle(bundle,options={}){
  if(!bundle?.opportunity&&!bundle?.wipers?.length)throw new Error('Choose a KPI or Wipers file.');
  if(options.throwOnFailure&&(state.activeImportJob||state.centralSyncStageActive||state.importCacheLoading||state.startup?.running))throw new Error('All-Star is still loading or saving data. Your files are retained; try Save monthly data again when it finishes.');
  const compiled=options.compiled||await window.CoachToolsMonthly.compileAsync(bundle);
  const areas=monthlyBundleAreas(bundle,compiled);
  const source=areas.length===2?'monthly':areas[0];
  let failure;
  const ok=await runAllStarImport(source,{name:window.CoachToolsMonthly.bundleName(bundle),size:0},{
    ...options,label:'Monthly export bundle',
    onCommitted:async job=>{
      const message='Saved. Refreshing teams and representatives.';
      importJobStage(job,message);
      updateProgress(message,96,{force:true});
      const progress=step=>{if(step){job.monthlyProgress?.(step);updateProgress(step,97);}};
      const M=window.CoachToolsMonthly,revision=state.versions.data,scope=allStarGlobalScopeKey();
      const refresh={progress,get cancelled(){return state.lifecycle?.closing||state.versions.data!==revision||allStarGlobalScopeKey()!==scope;}};
      const sources=await M.runBatches(rebuildTeamSteps({mutateRows:false}),refresh);
      const index=await M.runBatches(compactTeamSteps('Monthly upload',{mutateRows:false},sources),refresh);
      if(!refresh.cancelled)state.teamIndexCache=index;
      return options.onCommitted?.(job);
    },
    onError:error=>{failure=error;options.onError?.(error);}
  },async()=>{
    if(!compiled.canApply)throw new Error('Resolve monthly import issues before applying.');
    const prepared={},job=state.activeImportJob;
    job.monthlyUpload=true;
    job.monthlyProgress=options.progress;
    const progress=message=>{
      assertAllStarImportActive();
      job.lastProgressAt=Date.now();
      options.progress?.(message);
    };
    for(const area of areas){
      prepared[area]=await window.CoachToolsMonthly.runBatches(
        monthlyAreaSteps(bundle,area,state.data[area],null,compiled),{progress}
      );
    }
    progress('Saving and verifying monthly data…');
    return applyMonthlyBundleInStage(bundle,null,null,{compiled,prepared});
  });
  if(ok)renderMonthlyImportSummary();
  else if(options.throwOnFailure)throw failure||new Error('Monthly data was not saved. Your selected files are retained; please retry.');
  return ok;
}
async function monthlyFileRoute(area,file,options={}){
  if(!window.CoachToolsMonthly)return {handled:false,workbook:options.workbook};
  if(options.monthlyBundle)return {handled:true,result:await commitMonthlyBundle(options.monthlyBundle,options)};
  const wb=options.workbook||await readFileWorkbook(file);
  if(wb.__monthlyBundle)return {handled:true,result:await commitMonthlyBundle(wb.__monthlyBundle,options)};
  const M=window.CoachToolsMonthly,sheets=wb.SheetNames||[];
  const sn=sheets.find(sn=>M.detect(sheetAoa(wb,sn)))||
    (M.fileKind(file.name)&&sheets.find(sn=>sheetAoa(wb,sn).some(r=>r.some(M.display))));
  if(!sn)return {handled:false,workbook:wb};
  const src=await M.sourceAsync(sheetAoa(wb,sn),file.name);
  const current=state.data[area]?.monthlyBundle;
  hideProgress();
  const bundle=await window.CoachToolsMonthlyReview.review({bundle:monthlyUploadBundle(area,current),sources:[src],existingBundles:monthlySavedBundles(),previousRoster:monthlyExistingRoster(),onApply:(b,compiled,progress)=>commitMonthlyBundle(b,{compiled,progress,...options,silent:true,throwOnFailure:true})});
  return {handled:true,result:!!bundle};
}
async function openMonthlyImport(area='mixed',readOnly=false,period=''){
  let existing=period?state.data[area]?.monthlyHistory?.[period]:state.data[area]?.monthlyBundle;
  if(area==='mixed')existing=['retail','referral'].map(a=>state.data[a]?.monthlyBundle).find(b=>b?.scope==='mixed'&&!b.uploadArea)||null;
  const bundle=!readOnly&&area!=='mixed'?monthlyUploadBundle(area,existing):existing||window.CoachToolsMonthly.create(area);
  return window.CoachToolsMonthlyReview.review({bundle,readOnly,existingBundles:monthlySavedBundles(),previousRoster:monthlyExistingRoster(),onApply:(b,compiled,progress)=>commitMonthlyBundle(b,{compiled,progress,silent:true,throwOnFailure:true})});
}
function renderMonthlyImportSummary(){
  const node=el('monthlyImportSummary');if(!node)return;
  const lines=[];
  for(const area of ['retail','referral']){const d=state.data[area],s=d.monthlySummary;if(!d.monthlyBundle||!s)continue;lines.push(`${area==='retail'?'Monthly Retail':'Monthly Referral'}: ${monthlyImportLabel(s)} · ${s.repCount} reps / ${s.teamCount} teams · ${s.managerCount||0} manager groups · ${s.files.length} Wiper files${s.wipersOnly?' · Wipers only':''} · ${s.partial?'PARTIAL — review missing data':'loaded records complete'}`);}
  if(state.data.referral.independentSourceStatus?.itac)lines.push('ITAC: '+state.data.referral.independentSourceStatus.itac);
  node.textContent=lines.join(' | ')||'Choose Retail or Referral to import monthly scorecards.';
  const banner=el('monthlyCompleteness');if(banner){banner.hidden=!lines.length;banner.textContent=lines.join(' | ');}
  const history=el('monthlyHistory');if(history){history.replaceChildren();for(const area of ['retail','referral'])for(const [key,bundle] of Object.entries(state.data[area]?.monthlyHistory||{})){const btn=document.createElement('button');btn.type='button';const dates=String(key).match(/^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/),period=bundle.reportingSummary?.period||bundle.period||(dates?{start:dates[1],end:dates[2]}:null);btn.textContent=`${area} ${monthlyImportLabel({undated:bundle.dateMode==='undated',importedAt:bundle.importedAt,period})}`;btn.onclick=()=>openMonthlyImport(area,true,key);history.append(btn);}}
}
function monthlyImportLabel(summary){return summary.undated?`Non-dated · ${summary.importedAt?'Loaded '+summary.importedAt:'Load date not recorded'}`:summary.period?`${summary.period.start}–${summary.period.end}`:'Non-dated';}
window.CoachToolsGetMonthlyBundle=async area=>state.data[area]?.monthlyBundle||null;

window.CoachToolsMonthlyAreaAssignments=()=>{
  const matches=new Map();for(const area of ['retail','referral'])for(const r of state.data[area]?.controlRoster||[]){const k=window.CoachToolsMonthly.key(r._team||r.team);if(!matches.has(k))matches.set(k,new Set());matches.get(k).add(area);}
  return Object.fromEntries([...matches].filter(([,areas])=>areas.size===1).map(([k,areas])=>[k,[...areas][0]]));
};

// Keep the saved uploads independent. Select the reporting department once
// before team grouping, categorization or scoring, including after a reload.
let departmentCache=null;
function* monthlyDepartmentSteps(){
  const retail=state.data.retail.controlRoster,referral=state.data.referral.controlRoster;
  if(departmentCache?.retail===retail&&departmentCache?.referral===referral&&departmentCache?.size===(retail?.length||0)+(referral?.length||0))return departmentCache;
  const result={retail,referral,size:(retail?.length||0)+(referral?.length||0),excluded:new Set(),owners:new Map(),views:new WeakMap(),totals:new WeakMap()};
  if(retail?.length&&referral?.length){
    let i=0;
    const groups=new Map();
    for(const rows of [retail,referral])for(const r of rows){
      if(++i%256===0)yield 'Matching KPI departments';
      if(!r._monthly||!r.rosterId)continue;
      const key=cleanName(r.displayName||r._rep||r.representative);
      if(!key)continue;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(r);
    }
    // Neither Wiper volume nor Wiper file dates can displace a KPI assignment.
    const priority=r=>{
      const kpi=r._hasKpi??(r.sheetName==='Monthly Opportunity'||!!r._hasKpiCoach);
      return kpi?[1,Number(!!r._hasKpiData),Date.parse(r._kpiImportedAt||r._importedAt||'')||0,r._kpiVolume||0,Number(!!r._hasKpiCoach)]:[0];
    };
    for(const [name,records] of groups){
      if(++i%256===0)yield 'Selecting KPI departments';
      if(!records.some(r=>r.sourceArea!==records[0].sourceArea))continue;
      let owner=records[0],best=priority(owner);
      for(const record of records.slice(1)){
        const rank=priority(record);
        const difference=rank.findIndex((v,j)=>v!==best[j]);
        if(difference>=0&&rank[difference]>best[difference]){owner=record;best=rank;}
      }
      result.owners.set(name,owner);
      for(const r of records)if(r.sourceArea!==owner.sourceArea)result.excluded.add(r.rosterId);
    }
  }
  departmentCache=result;
  return result;
}
function monthlyDepartments(){return finishTeamSteps(monthlyDepartmentSteps());}
function monthlyReportRows(source,rows){
  if(!rows?.length||!['monthly_opportunity','monthly_wiper','retail_sv2','retail_wiper','referral_sv2','referral_wiper','retail_team_totals','referral_team_totals',NONDATED_SOURCE,DATED_SOURCE].includes(source))return rows;
  const plan=monthlyDepartments();
  if(!plan.excluded.size)return rows;
  if(source.endsWith('_team_totals'))return monthlyReportTotals(source,plan)?.rows||rows;
  if(!plan.views.has(rows))plan.views.set(rows,rows.filter(r=>!plan.excluded.has(r._rosterId)));
  return plan.views.get(rows);
}
function monthlyReportTotals(source,plan=monthlyDepartments()){
  const area=sourceAreaForSource(source),data=state.data[area],ds=data?.teamTotals;
  if(!ds||!data.monthlyBundle||!plan.excluded.size)return ds;
  if(plan.totals.has(ds))return plan.totals.get(ds);
  const M=window.CoachToolsMonthly;
  // Use the already parsed details. Keep exported totals for unaffected
  // coaches and recalculate only teams that lost a cross-department row.
  if(!monthlyProjections.has(data.sv2))monthlySources();
  const projected=monthlyProjections.get(data.sv2);
  if(!projected)return ds;
  const changed=new Set(),groups=new Map();
  for(const {wiper,detail} of projected.entries){
    if(wiper._sourceArea!==area)continue;
    const team=coachNameKey(wiper._team);
    if(plan.excluded.has(wiper._rosterId)){changed.add(team);continue;}
    if(!groups.has(team))groups.set(team,[]);
    groups.get(team).push(detail);
  }
  const rows=[];
  for(const row of ds.rows){
    const team=coachNameKey(row._team);
    if(!changed.has(team)){rows.push(row);continue;}
    const members=groups.get(team);
    if(!members?.length)continue;
    const total={coach:row._team,manager:row.Manager,...M.detailTotals(members,projected.metadata)};
    rows.push({...row,...M.stats(total,projected.consumerAsCash),...M.wipers(total),_totalSource:total.totalSource,_calculatedSegments:total.segments});
  }
  const view=changed.size?markTeamTotalsRowsChanged({...ds,rows}):ds;
  plan.totals.set(ds,view);
  return view;
}
function preserveMonthlyRosterEntries(map,roster=ensureRosterIndex()){
  // Report scores still use the original source IDs. Team pickers and
  // organization coverage count each membership once.
  const names=new Set(roster.rows.filter(r=>r._monthly).map(r=>r._repKey));
  if(!names.size)return map;
  for(const [key,rep] of map)if(names.has(rep.key))map.delete(key);
  for(const team of roster.repsByTeamKey.values())for(const r of team.values()){
    if(names.has(r.key))map.set(r.rosterId,{kind:'rep',key:r.key,rosterId:r.rosterId,name:r.name,team:r.team,sourceArea:r.sourceArea});
  }
  return map;
}

function monthlyReportCoverage(model){
  const sources=new Set((model?.criteria||[]).flatMap(c=>[c.source,c.leftSource,c.rightSource,c.customSource,c.trueValueSource]).filter(Boolean));
  const notes=[];
  for(const area of ['retail','referral']){
    const d=state.data[area], s=d?.monthlySummary;
    if(!d?.monthlyBundle||!s||(!sources.has('nondate')&&![...sources].some(src=>src.startsWith(area))))continue;
    notes.push(`${area==='retail'?'Retail':'Referral'} ${monthlyImportLabel(s)}: ${s.partial?'PARTIAL monthly data; rates use available valid counts':s.undated?'loaded records complete':'complete monthly coverage'}`);
  }
  return notes.join(' | ');
}

function monthlyExistingRoster(){return controlRosterRows().map(r=>({name:r._rep,coach:r._team,area:r.sourceArea}));}
window.CoachToolsMonthlyExistingRoster=monthlyExistingRoster;

// Combined monthly sources include unresolved activity, without duplicating the
// mixed bundle persisted in both monthly areas. The cache follows committed data.
const monthlyProjections=new WeakMap();
function* monthlyProjectionSteps(area,bundle,selection,out){
  const M=window.CoachToolsMonthly,entries=[],matches=monthlySelectionMatch(selection);
  const metadata=Object.fromEntries(Object.entries(out.fieldMetadata||{}).map(([k,m])=>[k,{...m,storageUnit:m.kind==='percentage'?'percentage-points':'number'}]));
  const coverage=(out.sourcePeriods||[]).join(' · ');
  for(const [i,r] of out.reps.entries()){
    if(i%64===0)yield 'Preparing monthly report rows';
    if((r.area!==area&&r.area!=='unclassified')||!matches(r))continue;
    const identity=(bundle.uploadArea||'mixed')+'|'+(bundle.opportunity?.id||'wipers')+'|'+r.id;
    const common={_monthly:true,_rep:r.name,_repKey:fullNameIdentityKey(r.name),_team:r.coach,_manager:r.manager||'Unassigned Manager',_ranked:r.ranked!==false,_rosterId:`monthly|${r.area}|${r.id}`,_sourceArea:r.area,'Area':r.area,'Opportunity Coverage':coverage,'Loaded':bundle.importedAt||'',_fieldStates:Object.fromEntries(Object.entries(r.fields||{}).map(([k,c])=>[k,c.status])),_fieldMeta:metadata};
    const opportunity=r.hasOpportunity===false?null:({...M.stats(r,true),...common,_sourceKey:'monthly_opportunity'});
    const wiper=({...M.wipers(r),...common,'Wiper Coverage':[...new Set(r.wiper.contributions.map(c=>c.reportLabel||c.reportDate))].join(' · '),_sourceKey:'monthly_wiper'});
    const detail={hasOpportunity:r.hasOpportunity,segments:r.segments,fields:r.fields,wiper:{accepted:r.wiper.accepted,offered:r.wiper.offered,status:r.wiper.status}};
    entries.push({identity,opportunity,wiper,detail});
  }
  return {bundle,selection,entries,metadata,consumerAsCash:out.consumerAsCash};
}
let monthlySourceCache=null;
function monthlySources(){
  const M=window.CoachToolsMonthly,{retail,referral}=state.data;
  const areas=[retail,referral];
  if(monthlySourceCache&&areas.every((d,i)=>monthlySourceCache.bundles[i]===d?.monthlyBundle&&monthlySourceCache.selections[i]===d?.monthlySelection))return monthlySourceCache;
  const cache={bundles:areas.map(d=>d?.monthlyBundle),selections:areas.map(d=>d?.monthlySelection),monthly_opportunity:[],monthly_wiper:[],headers:{}};
  const seen=new Set();
  if(M)for(const area of ['retail','referral']){
    const data=state.data[area],bundle=data?.monthlyBundle;
    if(!bundle)continue;
    let projection=monthlyProjections.get(data.sv2);
    if(projection?.bundle!==bundle||projection.selection!==(data.monthlySelection||null)){
      projection=finishTeamSteps(monthlyProjectionSteps(area,bundle,data.monthlySelection||null,M.compile(bundle)));
      if(data.sv2)monthlyProjections.set(data.sv2,projection);
    }
    for(const {identity,opportunity,wiper} of projection.entries){
      if(seen.has(identity))continue;
      seen.add(identity);
      if(opportunity)cache.monthly_opportunity.push(opportunity);
      cache.monthly_wiper.push(wiper);
    }
  }
  monthlySourceCache=cache;
  return cache;
}
function monthlySourceRows(source){return monthlySources()[source]||[];}
function monthlySourceHeaders(source){
  const cache=monthlySources();
  if(!cache.headers[source]){
    const headers=new Set();
    for(const row of cache[source])for(const name of Object.keys(row))if(!name.startsWith('_'))headers.add(name);
    cache.headers[source]=[...headers];
  }
  return cache.headers[source];
}
function openMonthlyManagerReport(){
  const M=window.CoachToolsMonthly,bundles=[];
  for(const area of ['retail','referral']){const b=state.data[area]?.monthlyBundle;if(b&&!bundles.some(x=>JSON.stringify(x.bundle)===JSON.stringify(b)))bundles.push({area,bundle:b});}
  if(!bundles.length)return alert('Upload monthly exports first.');
  const previous=document.activeElement,overlay=document.createElement('div');overlay.className='modalBackdrop open';overlay.id='monthlyManagerReport';
  overlay.innerHTML='<section class="modal" role="dialog" aria-modal="true" aria-label="Monthly manager report"><div class="modalHead"><div class="modalTitle">Monthly managers, coaches and representatives</div><button data-monthly-close>Close</button></div><div class="modalBody"><div class="row"><label>Snapshot <select data-monthly-snapshot></select></label><label>Manager <select data-monthly-manager></select></label><label>Area <select data-monthly-area><option value="all">All Teams</option><option value="retail">Retail</option><option value="referral">Referral</option></select></label><label>Coach <select data-monthly-coach></select></label></div><div data-monthly-report></div></div></section>';
  document.body.append(overlay);const get=s=>overlay.querySelector(s),snapshot=get('[data-monthly-snapshot]'),manager=get('[data-monthly-manager]'),area=get('[data-monthly-area]'),coach=get('[data-monthly-coach]');
  snapshot.innerHTML=bundles.map((x,i)=>`<option value="${i}">${esc(M.bundleName(x.bundle))} · ${esc(x.bundle.importedAt||x.area)}</option>`).join('');
  const close=()=>{overlay.remove();previous?.focus?.();};get('[data-monthly-close]').onclick=close;
  overlay.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();close();}if(e.key==='Tab'){const nodes=[...overlay.querySelectorAll('button,select')],first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}};
  let compiled=null;
  const {excluded}=monthlyDepartments();
  const departmentFilter=excluded.size?{includeRep:r=>!excluded.has('monthly|'+r.area+'|'+r.id)}:{};
  const table=(title,rows)=>{const hs=[...new Set(rows.flatMap(r=>Object.keys(r)))];return `<h3>${esc(title)}</h3><div class="researchTableWrap"><table><thead><tr>${hs.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${hs.map(h=>`<td>${r[h]==null?'N/A':esc(typeof r[h]==='number'?Number(r[h].toFixed(4)):r[h])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;};
  const render=()=>{
    const entry=bundles[Number(snapshot.value)||0],bundle=entry.bundle,selection=state.data[entry.area].monthlySelection;
    const out=M.compile(bundle,{...departmentFilter,manager:manager.value,area:area.value,coach:coach.value,...(selection?{selection}:{})});
    const metrics=(state.metrics||[]).filter(m=>m.mode==='component_avg'&&['monthly_opportunity','retail_sv2','referral_sv2'].includes(m.source));
    const metricRows=out.reps.filter(r=>r.hasOpportunity!==false&&r.ranked!==false).map(r=>({...M.stats(r,true),_rep:r.name,_repKey:fullNameIdentityKey(r.name),_team:r.coach,_manager:r.manager||'Unassigned Manager',_sourceArea:r.area,_rosterId:r.id,_fieldStates:Object.fromEntries(Object.entries(r.fields||{}).map(([k,c])=>[k,c.status])),_fieldMeta:Object.fromEntries(Object.entries(out.fieldMetadata||{}).map(([k,m])=>[k,{...m,storageUnit:m.kind==='percentage'?'percentage-points':'number'}]))}));
    const values=(record,level)=>{const result={...M.stats(record,true),...M.wipers(record)};if(level!=='rep')delete result.Representative;
      result['Opportunity total source']=record.totalSource||'Representative detail';result['Missing Wiper representatives']=record.wiper.missingRepresentatives??(record.wiper.status==='missing'?1:0);
      for(const m of metrics){const rs=metricRows.filter(r=>(m.source==='monthly_opportunity'||r._sourceArea===(m.source==='retail_sv2'?'retail':'referral'))&&(level==='manager'?r._manager===record.manager:level==='coach'?M.key(r._team)===M.key(record.coach):M.key(r._team)===M.key(record.coach)&&M.key(r._rep)===M.key(record.name)));result[m.name+' (%)']=evaluateMetric(m,rs,m.source,[]);}
      return result;};
    get('[data-monthly-report]').innerHTML=`<p>Percent fields are shown in percentage points. KPI Export sets the reporting department and coach. Each representative contributes to one department. Unattributed activity is included in totals and excluded from rankings.</p><p>Opportunity: ${esc((out.sourcePeriods||[]).join(' · '))}. Wiper groups: ${esc([...new Set(out.coverage.filter(c=>c.included!==false).map(c=>c.reportLabel||c.reportDate))].join(' · '))}.</p>`+table('Managers',out.managers?.map(m=>values(m,'manager'))||[])+table('Coaches',out.teams.map(t=>values(t,'coach')))+table('Representatives',out.reps.map(r=>values(r,'rep')));
  };
  const coaches=()=>{coach.innerHTML='<option value="">All coaches</option>'+compiled.teams.filter(t=>(!manager.value||(t.manager||'Unassigned Manager')===manager.value)&&(area.value==='all'||t.area===area.value)).map(t=>`<option>${esc(t.coach)}</option>`).join('');render();};
  snapshot.onchange=()=>{compiled=M.compile(bundles[Number(snapshot.value)||0].bundle,departmentFilter);manager.innerHTML='<option value="">All managers</option>'+(compiled.managers||[]).map(m=>`<option>${esc(m.manager)}</option>`).join('');coaches();};
  manager.onchange=area.onchange=coaches;coach.onchange=render;snapshot.onchange();get('[data-monthly-close]').focus();
}
