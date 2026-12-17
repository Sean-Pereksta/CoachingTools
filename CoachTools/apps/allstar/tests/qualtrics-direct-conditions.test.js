'use strict';
const assert=require('node:assert/strict');
require('../qualtrics/workflow.js');
globalThis.repKey=name=>name.toLowerCase();
globalThis.resolveIdentityFromRow=(raw,name)=>({key:raw.ID||repKey(name),name,stable:!!raw.ID});

async function run(){
  const source=(id,column,matchBy,book,sheet,pct=false)=>({id,name:column,kind:'field',matchBy,book,sheet,column,agent:'Agent Name',agg:'last',pct});
  const ar=source('ar','Appointment Rate','file','KPI Scorecard','',true);
  const cq=source('cq','Clarifying Questions','both','language','discovery',true);
  const status=source('status','Status','sheet','','QA Details');
  const plan={enabled:true,autoTarget:true,limit:'',mode:'conditions',metrics:[ar,cq,status],
    filter:{logic:'and',items:[
      {metric:'ar',op:'gt',value:'50%'},
      {metric:'cq',op:'lt',value:'15%'},
      {logic:'or',items:[{metric:'status',op:'blank'},{metric:'status',op:'contains',value:'coach'}]}
    ]}};
  const rule={plan,ruleType:'multiHeader'};
  const data=(workbookName,sheetName,rows)=>({workbookName,sheetName,headers:Object.keys(rows[0]),rows});
  const file=data('December KPI SCORECARD.xlsx','Reps',[1,2,3].map(ID=>({ID,'Rep Name':'Person '+ID,'Appointment Rate':0.61})));
  const sheet=data('Report v2.xlsx','East QA Details 2026',[{ID:1,Representative:'Person 1',Status:''},{ID:2,Representative:'Person 2',Status:'Needs Coaching'}]);
  const both=data('Latest Language Report.xlsx','December Discovery data',[1,2,3].map(ID=>({ID,'Employee Name':'Person '+ID,'Clarifying Questions':'8%'})));
  const files=[file,sheet,both];
  assert.ok(QScore.mapped(rule,{workbookName:'Weekly KPI scorecard - Jan.csv'}));
  assert.ok(QScore.mapped(rule,{sheetName:'east qa details weekly'}));
  assert.ok(QScore.mapped(rule,{workbookName:'Language (2)',sheetName:'Discovery - North'}));
  assert.ok(!QScore.mapped(rule,{workbookName:'Language (2)',sheetName:'Other'}));
  assert.ok(!QScore.mapped(rule,{workbookName:'Another file',sheetName:'Discovery'}));
  assert.equal(QScore.issue(plan,files),'');
  assert.match(QScore.issue(plan,[file,both]),/Missing source/);
  const ctx=await QScore.index(files,[rule],async()=>{});
  const result=id=>QScore.evaluate(rule,ctx,id,new Date());
  assert.equal(result(1).pass,true);
  assert.equal(result(2).pass,true);
  assert.equal(result(3).missing,true,'a missing rep is never a blank field');
  assert.equal(result(3).pass,false);
  for(const [op,raw,value,value2,want] of [
    ['between',50,50,55,true],['outside',55,50,55,false],['outside',56,50,55,true],
    ['gt',50,'50%',null,false],['lte',15,'15%',null,true],['gte',15,'15%',null,true],
    ['eq','YES','yes',null,true],['neq','YES','yes',null,false],['notBlank','  ',null,null,false],
    ['notContains','West team','EAST',null,true],['notContains',null,'East',null,null],
    ['blank',0,null,null,false],['lt','',15,null,null]
  ])assert.equal(QScore.compare(raw,{op,value,value2}),want,op);
  plan.filter={logic:'or',items:[{metric:'ar',op:'gt',value:'50%'},{metric:'status',op:'blank'}]};
  assert.equal(result(3).pass,true,'one matching branch suffices without a separate target');
  plan.filter={logic:'and',items:[{metric:'status',op:'contains',value:'COACH'}]};
  assert.equal(result(2).displayValue,'Matched');
  plan.filter.items[0]={metric:'ar',op:'between',value:'50%'};
  assert.match(QScore.issue(plan,files),/conditions/);
  assert.ok(!QScore.matches({book:'Language',sheet:'Discovery'},both),'older exact sheet matches stay exact');
  console.log('PASS direct conditions, workbook and sheet includes, joined rows, ranges, text, blanks and missing evidence');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
