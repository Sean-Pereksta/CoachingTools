#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const workflow=require('../qualtrics/workflow.js');
const engine=require('../qualtrics/individual-messages.js');
const XLSX=require('../../../vendor/xlsx.full.min.js');
const html=fs.readFileSync(path.join(__dirname,'../qualtrics/generator.html'),'utf8');
const ui=fs.readFileSync(path.join(__dirname,'../qualtrics/individual-ui.js'),'utf8');
const rules=[{id:'a',title:'Insurance Cash',baseName:'Insurance Cash',ruleType:'multiHeader',individualMessage:{concern:{enabled:true,source:'cashAppointmentRate',message:'Discuss payment options'},strength:{enabled:false}}},{id:'b',title:'QA',baseName:'QA 90',ruleType:'multiHeader'},{id:'c',title:'Stats',baseName:'Insurance',ruleType:'statRule'}];
assert.deepEqual(workflow.matchingRules('Insurance Cash.xlsx',rules).map(r=>r.id),['a']);
assert.equal(workflow.matchingRules('Unknown.xlsx',rules).length,0);
assert.equal(workflow.matchingRules('Insurance Cash.xlsx',[...rules,{id:'d',baseName:'Insurance',ruleType:'multiHeader'}]).length,2,'ambiguous filenames must be exposed, not silently resolved');
for(const query of ['insurance','cashAppointmentRate','payment options']) assert.ok(workflow.matchesSearch(rules[0],query));
assert.ok(!workflow.matchesSearch(rules[0],'unrelated'));
rules[0].title='New title'; workflow.invalidateSearch(rules[0]); assert.ok(workflow.matchesSearch(rules[0],'new title'),'editing invalidates search text');
const attachment={fingerprint:workflow.fingerprint(rules)};
assert.equal(workflow.rulesetStatus(null,rules).kind,'none');
assert.equal(workflow.rulesetStatus(attachment,rules).kind,'current');
assert.equal(workflow.rulesetStatus(attachment,rules,true).kind,'dirty');
rules[0].updatedAt='today';assert.equal(workflow.rulesetStatus(attachment,rules).kind,'current','auto-save timestamp alone does not dirty file content');
rules[0].individualMessage.concern.message='Changed';assert.equal(workflow.rulesetStatus(attachment,rules).kind,'dirty');
attachment.fingerprint=workflow.fingerprint(rules);assert.equal(workflow.rulesetStatus(attachment,rules).kind,'current');
assert.equal(workflow.rulesetStatus({...attachment,error:'Invalid file'},rules).kind,'review');
assert.equal(engine.normalizeTemplate().maxConcerns,1);assert.equal(engine.DEFAULT_TEMPLATE.maxConcerns,1);assert.equal(engine.DEFAULT_TEMPLATE.maxStrengths,2);
assert.equal(engine.normalizeTemplate({maxConcerns:0,maxStrengths:0}).maxConcerns,0,'saved unlimited stays unlimited');
assert.equal(engine.normalizeTemplate({header:'Saved before limits existed'}).maxConcerns,0,'legacy settings retain unlimited behavior');
assert.equal(engine.normalizeTemplate({maxConcerns:4,maxStrengths:5}).maxStrengths,5);
const representative={repKey:'rep',fullName:'Alex Able',coach:'Job Coach'};
const roster=[{'First Name':'Alex','Last Name':'Able',Username:'alex@example.com',Supervisor:' Sam Rivera ','Supervisor Email':'sam@example.com'}];
const evaluationRules=Array.from({length:4},(_,i)=>({id:String(i),title:'Rule '+i,individualMessage:{concern:{enabled:true,sourceType:'stat',source:'score',operator:'lt',threshold:'50',message:'Concern '+i},strength:{enabled:true,sourceType:'stat',source:'score',operator:'gte',threshold:'1',message:'Strength '+i}}}));
const resolver={resolveVariable(){return {missing:true};},resolveObservation(){return {value:20,raw:20,formatted:'20',missing:false};}};
const result=engine.evaluateAll({representatives:[representative],rules:evaluationRules,rosterRows:roster,resolver,template:{...engine.DEFAULT_TEMPLATE,includeGeneric:true,genericMessage:'Weekly note'}}).results[0];
assert.equal(result.supervisor,'Sam Rivera');
for(const rosterRows of [[],[{...roster[0],Supervisor:undefined}],[roster[0],{...roster[0],Supervisor:'Pat Lee'}]]){
  const {results:[review]}=engine.evaluateAll({representatives:[representative],rules:evaluationRules,rosterRows,resolver});
  assert.equal(workflow.emailFields(review).Supervisor,'','missing or ambiguous roster supervisors export blank');
}
assert.equal(result.concerns.length,1);assert.equal(result.strengths.length,2);assert.equal(result.qualifyingConcernCount,4,'limits do not alter qualifying counts');
for(const placement of ['before','after']){
  const evaluated=engine.evaluateAll({representatives:[representative],rules:evaluationRules,rosterRows:roster,resolver,template:{...engine.DEFAULT_TEMPLATE,includeGeneric:true,genericMessage:'Weekly note',genericPlacement:placement}}).results[0];
  const fields=workflow.emailFields(evaluated,{genericPlacement:placement});
  assert.deepEqual(Object.keys(fields),workflow.EMAIL_COLUMNS);
  assert.equal(workflow.EMAIL_BODY_COLUMNS.map(key=>fields[key]).filter(Boolean).join('\n\n'),evaluated.message,'preview/export preserves the fully rendered message and generic placement');
}
let written,notices=[];
const context=vm.createContext({state:{rules,dashboardFiles:[{id:'f',fileName:'Insurance Cash.xlsx',ruleId:'a',status:'matched'}],individualResults:[result,{...result,sendReady:false,email:''}],individualTemplate:{genericPlacement:'before'}},QualtricsWorkflow:workflow,QualtricsIndividualMessages:engine,XLSX:{...XLSX,writeFile(wb){written=wb;}},window:{XLSX},toast:message=>notices.push(message),ymd:()=> '2026-09-08',console});
vm.runInContext(ui,context);
const section=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
vm.runInContext(section('function reportIdentity','function selectReportSheet'),context);
vm.runInContext(section('function autoSelectUploadedRules','function currentRule'),context);
vm.runInContext(html.slice(html.indexOf('function autoSelectCoreRules('),html.indexOf('function autoSelectUploadedRules(')),context);
Object.assign(context,{isStatRule:rule=>rule.ruleType==='statRule',isStatCountRule:rule=>rule.ruleType==='statCount',isCoachingCorrectiveRule:rule=>rule.ruleType==='coachingCorrective',isCoreDataRule:rule=>['statRule','statCount','coachingCorrective'].includes(rule.ruleType),headerKey:value=>String(value||'').toLowerCase().replace(/[^a-z0-9]/g,''),saveOtherRuleSelection(){}});
context.state.masterRows={qa:[{raw:{Score:90}}]};context.state.selectedOtherRuleIds=new Set();
const coreRule={id:'qa-count',ruleType:'statCount',statCount:{source:'qa'}};context.state.rules.push(coreRule);
context.autoSelectCoreRules('qa');assert.ok(context.individualRuleSelection().has('qa-count'));assert.ok(context.state.selectedOtherRuleIds.has('qa-count'));assert.ok(!context.individualRuleSelection().has('c'),'QA upload does not select a Weekly Stats rule');
context.individualRuleSelection().clear();context.state.rules.pop();
context.autoSelectUploadedRules([...context.state.dashboardFiles,{id:'err',status:'error'}]);
assert.ok(context.individualRuleSelection().has('a'));assert.ok(!context.individualRuleSelection().has('b'));assert.ok(context.individualReportSelection().has('f'));assert.ok(!context.individualReportSelection().has('err'));
context.ruleNeedsReportFile=rule=>!context.isCoreDataRule(rule);
context.state.individualRosterRows=roster;context.state.dashboardFiles[0].headers=['Score'];
context.state.rules[0].individualMessage.concern={enabled:true,sourceType:'reportField',field:'Score',operator:'lt',threshold:'50',message:'Review score'};
assert.equal(context.individualPreflight()[0].issues.length,0,'known field and roster pass source preflight');
context.state.dashboardFiles[0].headers=[];
assert.ok(context.individualPreflight()[0].issues.some(issue=>issue.includes('Report column missing')),'missing fields are shown before evaluation');
context.individualRuleSelection().delete('a'); assert.equal(context.individualSelectedRules().length,0,'manual deselection remains authoritative');
context.exportFinalIndividualEmails();
const bytes=XLSX.write(written,{type:'buffer',bookType:'xlsx'}), roundTrip=XLSX.read(bytes,{type:'buffer'});
assert.deepEqual(roundTrip.SheetNames,['Email Messages']);
const rows=XLSX.utils.sheet_to_json(roundTrip.Sheets['Email Messages'],{header:1});
assert.deepEqual(rows[0],['Name','Supervisor','Email','Header','Concern Areas','Strengths','Footer']);
assert.equal(rows.length,2,'only send-ready people are exported');
assert.deepEqual(rows[1].slice(0,3),['Alex Able','Sam Rivera','alex@example.com']);
context.exportIndividualReview();
const reviewBook=XLSX.read(XLSX.write(written,{type:'buffer',bookType:'xlsx'}),{type:'buffer'});
const reviewRows=XLSX.utils.sheet_to_json(reviewBook.Sheets['Individual Messages'],{header:1});
assert.deepEqual(reviewRows[0].slice(0,3),['Representative','Supervisor','Coach']);
assert.deepEqual(reviewRows[1].slice(0,3),['Alex Able','Sam Rivera','Job Coach']);
written=null;context.state.individualResultsStale=true;context.exportFinalIndividualEmails();assert.equal(written,null,'stale review cannot export');
const nav=html.slice(html.indexOf('<nav class="tabs">'),html.indexOf('</nav>'));
for(const tab of ['orgsummary','coachprofiles','overallcoaching','topicimpact']) assert.ok(!nav.includes(`data-tab="${tab}"`));
assert.ok(html.includes('id="individualPreflight"'));
// Superseded All-Star bridge conversion must stop by the next yield boundary.
const bridge=fs.readFileSync(path.join(__dirname,'../js/qualtrics-bridge.js'),'utf8');
const bridgeContext=vm.createContext({setTimeout,console});vm.runInContext(bridge,bridgeContext);
// Exercise the actual workbook reader and report intake with a scripted picker.
async function checkReportSheets(){
  let id=0,choose,opened=0;
  const noop=()=>{},selected=new Set(),selectedRules=new Set();
  const state={rules:rules.slice(),dashboardFiles:[],reportSettings:{}};
  const els={ruleAgentHeader:{value:'Agent Name'},ruleBaseName:{value:'',dispatchEvent:noop},
    sampleOnly:{},sampleHint:{},sampleHeaderHint:{classList:{remove:noop}}};
  const ctx=vm.createContext({state,els,XLSX,window:{XLSX},QScore:globalThis.QScore,QualtricsWorkflow:workflow,QualtricsIndividualMessages:engine,Event,
    uid:()=>String(++id),reportSettingForFile:noop,saveReportSettings:noop,setProgress:noop,setStatus:noop,
    invalidateIndividualScopeIndex:noop,renderDashboardFileList:noop,renderHeaderOptions:noop,
    individualReportSelection:()=>selected,individualRuleSelection:()=>selectedRules,
    isCoreDataRule:()=>false,currentRule:()=>null,autoSaveRuleEdit:noop,markRulePreviewStale:noop,
    toast:message=>{throw Error(message);}});
  vm.runInContext(ui,ctx);
  Object.assign(ctx,{individualReportSelection:()=>selected,individualRuleSelection:()=>selectedRules});
  vm.runInContext([html.match(/function headerKey.*$/m)[0],
    section('function parseDelimitedText','function findHeader'),
    section('function autoSelectUploadedRules','function currentRule'),
    section('function reportIdentity','function viewReportRows'),
    section('function reportSheetStatus','function renderDashboardFileList'),
    section('function previewSourceRowsForRule','function criteriaValueSummary')].join('\n'),ctx);
  ctx.chooseReportSheets=(name,choices,sample)=>{opened++;return choose(choices,sample);};
  function workbook(names,bookType='xlsx'){
    const wb=XLSX.utils.book_new();
    names.forEach((name,i)=>XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(name==='Empty'?[]:
      [['Export'],['Agent Name','Value '+i],...Array.from({length:i+1},()=>['Rep '+i,i])]),name));
    const data=XLSX.write(wb,{type:'array',bookType});
    return {name:'Insurance Cash.'+bookType,arrayBuffer:async()=>data};
  }
  const file=workbook(['insurance cash weekly','QA 90','Other','Insurance Cash QA 90','Empty',...Array.from({length:7},(_,i)=>'Extra '+i)]);
  choose=(choices,sample)=>{
    assert.equal(sample,false);assert.equal(choices.length,12);
    assert.equal(choices.filter(c=>ctx.selectReportSheet(c,'all')).length,11);
    assert.equal(choices.filter(c=>ctx.selectReportSheet(c,'none')).length,0);
    return choices.filter(c=>ctx.selectReportSheet(c,'matched'));
  };
  const added=await ctx.addDashboardFiles([file]);
  assert.deepEqual(Array.from(added,f=>[f.fileName,f.ruleId,f.headerIndex,f.rows.length]),[['insurance cash weekly','a',1,1],['QA 90','b',1,2],['Insurance Cash QA 90','',1,4]]);
  assert.equal(selected.size,3);assert.equal(selectedRules.size,2);

  const matchedConfig={concern:{enabled:true,sourceType:'reportField',field:'Value 3',operator:'lt',threshold:'10',message:'Review score'}};
  const sharedRules=[{...rules[0],individualMessage:matchedConfig},{...rules[1],individualMessage:matchedConfig}];
  state.rules=[...sharedRules,rules[2],{id:'unrelated',title:'Unrelated',baseName:'Unrelated'},{id:'failed',title:'Failed',baseName:'Failed'}];
  state.dashboardFiles.push({id:'failed-file',fileName:'Failed.csv',status:'error'});
  state.individualRosterRows=roster;
  selectedRules.clear();
  for(const report of added.slice(0,2)) selected.delete(report.id);

  const registered=new Map(), control={addEventListener:noop};
  const button={addEventListener:(event,handler)=>registered.set(event,handler)};
  ctx.els=new Proxy({...els,selectMatchedIndividualRulesBtn:button},{get:(target,key)=>target[key]||control});
  Object.assign(ctx,{
    document:{getElementById:()=>null,querySelectorAll:()=>[]},
    toast:noop,autoSaveRuleEdit:noop,invalidateIndividualRunCache:noop,renderIndividualDataSelection:noop,
    ruleNeedsReportFile:rule=>rule.ruleType!=='statRule',isStatRule:rule=>rule.ruleType==='statRule',
    isStatCountRule:()=>false,isCoachingCorrectiveRule:()=>false,isHeaderCountRule:()=>false,
    getAgentFromRow:row=>row['Agent Name'],resolveIdentityFromRow:(_row,name)=>({key:name,name}),setTimeout
  });
  ctx.bindIndividualMessages();
  registered.get('click')();
  assert.deepEqual([...selectedRules].sort(),['a','b'],'the button selects every matching saved rule');
  assert.deepEqual([...selected],[added[2].id],'the button preserves manual report choices');
  assert.equal(ctx.individualPreflight().filter(check=>check.issues.length===0).length,2,'both rules see the shared sheet during preflight');
  const run=await ctx.buildIndividualRunContext({},sharedRules,[added[2]]);
  for(const rule of sharedRules) assert.equal(run.dashboardByRuleRep.get(rule.id).get('Rep 3').length,4);
  assert.equal(run.dashboardByRep.get('Rep 3').length,4,'the shared sheet only contributes one fallback copy per row');
  selected.clear();
  selectedRules.clear();
  registered.get('click')();
  assert.deepEqual([...selectedRules].sort(),['a','b'],'uploaded reports count even after Clear Reports');
  assert.equal(selected.size,0);
  assert.equal(ctx.individualRulesForFile({fileName:'Other',workbookName:file.name,sheetName:'Other',multi:true,excel:true,sheetNames:added[0].sheetNames}).length,0);

  state.rules=rules.slice();
  ctx.els=els;
  Object.assign(ctx,{toast:message=>{throw Error(message);}});
  choose=()=>[];assert.equal((await ctx.addDashboardFiles([file])).length,0);
  choose=(choices,sample)=>{assert.equal(sample,true);return [choices[2]];};
  await ctx.loadRuleSample(file);
  assert.equal(els.ruleBaseName.value,'Other');assert.equal(state.currentHeaders[1],'Value 2');
  assert.equal(ctx.previewSourceRowsForRule(rules[0])[0].rows[0]['Agent Name'],'Rep 2');
  choose=()=>[];await ctx.loadRuleSample(file);assert.equal(state.sampleRows.length,3);
  choose=choices=>[choices[2]];
  const [other]=await ctx.addDashboardFiles([file]);assert.equal(other.status,'unmatched');
  state.rules.push({id:'new',title:'Other',baseName:'Other'});ctx.refreshReportMatches();
  assert.equal(other.ruleId,'new');assert.ok(selectedRules.has('new'));
  const before=opened;
  const [single,csv]=await ctx.addDashboardFiles([workbook(['QA 90'],'xls'),{name:'QA 90.csv',text:async()=>'Agent Name,Count\nPat,2'}]);
  assert.equal(opened,before);assert.equal(single.ruleId,'a');assert.equal(csv.ruleId,'b');
  assert.deepEqual(Array.from(ctx.individualRulesForFile(single),rule=>rule.id),['a','b'],'single-sheet workbooks support both the file name and sheet name');
  assert.equal(ctx.reportIdentity('Generic.xlsx','QA 90',false,true).rules[0].id,'b');

  // Exercise the real parser and picker, including a cover sheet that should
  // not poison the compatible data sheet when only the workbook name matches.
  state.rules=[{id:'view',title:'Insurance',baseName:' View Insurance ',criteria:[{header:'Value 1'}]},
    {id:'pay',title:'Afterpay',baseName:'Afterpay Misinformation'}];
  const exportBook=workbook(['Cover','Details']);
  exportBook.name='View Insurance Cash Offers_A782b19.xlsx';
  choose=choices=>choices.filter(c=>ctx.selectReportSheet(c,'matched'));
  const [cover,details,pay]=await ctx.addDashboardFiles([exportBook,
    {name:'Afterpay Misinformation123456.csv',text:async()=>'Agent Name,Score\\nMorgan Reed,11'}]);
  assert.equal(cover.ruleId,'');
  assert.match(ctx.reportSheetStatus(cover,[]),/Filename matched.*Missing column: Value 1/);
  assert.equal(details.ruleId,'view');
  assert.equal(pay.ruleId,'pay');
  ctx.refreshReportMatches();
  assert.deepEqual(Array.from(ctx.individualRulesForFile(details),r=>r.id),['view']);
  assert.equal(cover.ruleId,'');
  assert.ok(workflow.nameIncludes('VIEW_Insurance-Cash-A1.xlsx','view insurance'));
  assert.ok(workflow.nameIncludes('Afterpay\u00a0  Misinformation_21.csv','Afterpay Misinformation'));
  assert.ok(!workflow.nameIncludes('Afterpay Information_21.csv','Afterpay Misinformation'));
  assert.ok(!workflow.nameIncludes('anything.csv','  '));
}
(async()=>{
  await checkReportSheets();
  let count=0;bridgeContext.qualtricsBridgeRow=row=>{count++;return row;};
  await assert.rejects(()=>bridgeContext.qualtricsBridgeRowsDeferred(Array.from({length:5000},()=>({x:1})),'qa','',()=>count<1500),{name:'AbortError'});
  assert.equal(count,1500,'cancelled conversion skips remaining rows');
  const original=[{x:1},{x:2}], converted=await bridgeContext.qualtricsBridgeRowsDeferred(original,'qa');assert.equal(JSON.stringify(converted),JSON.stringify(original));
  console.log('PASS Qualtrics workflow: selection, defaults, export round-trip, status, search, navigation, bridge cancellation');
})().catch(error=>{console.error(error);process.exitCode=1;});
