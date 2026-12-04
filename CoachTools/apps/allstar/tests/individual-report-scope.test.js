'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const engine=require('../qualtrics/individual-messages.js');
const read=name=>fs.readFileSync(path.join(__dirname,'../qualtrics',name),'utf8');
const html=read('generator.html');
function section(start,end){
  const from=html.indexOf('function '+start+'('), to=html.indexOf('function '+end+'(',from);
  assert.ok(from>=0&&to>from,start);
  return html.slice(from,to);
}

async function run(){
  const reps=Array.from({length:620},(_,i)=>({repKey:'Person '+i,fullName:'Person '+i}));
  const rosterRows=reps.map((_,i)=>({'First Name':'Person','Last Name':String(i),Username:i+'@example.com'}));
  const field={sourceType:'scopedReportField',field:'Caller Name'};
  const rule={id:'caller',title:'Caller Name',baseName:'Courtesy',ruleType:'multiHeader',agentHeader:'Name',
    individualMessage:{
      concern:{...field,enabled:true,operator:'lt',threshold:'50%',message:'Review (Result)',variables:[{...field,name:'Result',format:'percent'}]},
      strength:{...field,enabled:true,operator:'gte',threshold:'50%',message:'Well done'}
    }};
  const sheet=(sheetName,rows)=>({workbookName:'Courtesy.xlsx',multi:true,excel:true,sheetName,fileName:sheetName,rows});
  const target=sheet('Courtesy weekly',reps.slice(0,440).map(({fullName},i)=>({Name:fullName,'Caller Name':i===0?0:'80%'})));
  const unrelated=sheet('Other',reps.slice(440).map(({fullName})=>({Name:fullName,'Caller Name':0})));
  const state={rules:[],indexes:{weeklyByRep:new Map([['Person 440',[{raw:{'Caller Name':0}}]]])}};
  const ctx=vm.createContext({state,setTimeout,QualtricsIndividualMessages:engine,
    QualtricsWorkflow:require('../qualtrics/workflow.js'),QualtricsInsights:require('../qualtrics/insights.js'),
    isHeaderCountRule:()=>false,resolveIdentityFromRow:(_,name)=>({key:name}),getAgentFromRow:row=>row.Name});
  vm.runInContext(read('individual-ui.js'),ctx);
  vm.runInContext([section('reportIdentity','reportMatchSignature'),section('num','formatValueForHeader'),
    html.match(/^function formatValueForHeader.*$/m)[0],html.match(/^function headerKey.*$/m)[0],
    section('findHeader','normalizeRule')].join('\n'),ctx);
  const files=[unrelated,target];
  target.headers=['Name','Caller Name'];
  unrelated.headers=['Name','External only','Caller Name'];
  state.dashboardFiles=files;
  state.currentHeaders=['Sample only'];
  ctx.currentRule=()=>rule;
  ctx.esc=String;
  ctx.els={ruleBaseName:{value:'Courtesy'},ruleType:{value:'multiHeader'},individualScopedFieldOptions:{}};
  ctx.populateIndividualScopedOptions();
  assert.match(ctx.els.individualScopedFieldOptions.innerHTML,/Caller Name/);
  assert.doesNotMatch(ctx.els.individualScopedFieldOptions.innerHTML,/External only|Sample only/);
  ctx.els.ruleBaseName.value='Other';
  ctx.populateIndividualScopedOptions();
  assert.match(ctx.els.individualScopedFieldOptions.innerHTML,/External only/);
  const saved=engine.normalizeRuleConfig(JSON.parse(JSON.stringify(rule)));
  assert.equal(saved.concern.sourceType,field.sourceType);
  assert.equal(saved.strength.sourceType,field.sourceType);
  assert.match(ctx.individualVariableRowHtml(saved.concern.variables[0]),/value="scopedReportField" selected/);
  assert.deepEqual(Array.from(ctx.individualScopedReportFiles(rule,files)),[target],'draft rules match the sheet, not the shared workbook name');
  const context=await ctx.buildIndividualRunContext({},[rule],files);
  const resolver=ctx.createIndividualResolver(new Date(),context);
  const wide={...field,sourceType:'reportField'};
  assert.equal(resolver.resolveVariable(reps[440],wide,rule).value,0,'legacy external lookup stays available');
  assert.equal(resolver.resolveVariable(reps[440],field,rule).missing,true,'strict lookup cannot reuse cached wide values');
  const {results}=engine.evaluateAll({representatives:reps,rosterRows,rules:[rule],resolver});
  assert.equal(results.filter(r=>r.concern).length,1);
  assert.equal(results.filter(r=>r.strength).length,439);
  assert.equal(results.filter(r=>r.status==='Missing Metric'&&!r.sendReady).length,180);
  assert.equal(results.find(r=>r.concern).areasToFocusOn,'Review 0%');
  const rep=reps[440], row={Name:rep.fullName,'Caller Name Count':0};
  const context2=await ctx.buildIndividualRunContext({},[rule],[sheet('Courtesy',[row])]);
  assert.equal(ctx.individualReportObservation(rep,field.field,rule,context2,true).missing,true,'no partial column match');
  row['Caller Name']=' ';
  assert.equal(ctx.individualReportObservation(rep,field.field,rule,context2,true).missing,true,'blank cannot use the weekly fallback');
  assert.equal(ctx.individualReportObservation(rep,field.field,rule,context2,false).value,0,'legacy weekly fallback');
  for(const text of ['N/A','#DIV/0!','—','Alex Able','Person 440']){
    row['Caller Name']=text;
    const obs=ctx.individualReportObservation(rep,field.field,rule,context2,true);
    for(const operator of ['lt','neq','eq']){
      const check=engine.compareObservation(obs,{operator,threshold:'50%'});
      assert.ok(check.missing&&!check.pass,text);
    }
  }
  assert.equal(engine.compareObservation({raw:'Yes'},{operator:'eq',threshold:'Yes'}).pass,true);
  delete row['Caller Name'];
  delete row['Caller Name Count'];
  const nameFallback=ctx.individualReportObservation(rep,field.field,rule,context2,false);
  assert.equal(engine.compareObservation(nameFallback,rule.individualMessage.concern).missing,true,'a fuzzy Name match is never zero');
  console.log('PASS individual report scope, missing scores and real zeros');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
