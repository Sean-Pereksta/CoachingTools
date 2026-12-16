'use strict';
// Run the actual rule evaluator and the archive's shared-behavior merge.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Model = require('../qualtrics/weekly-review-model.js');
const read = file => fs.readFileSync(path.join(__dirname,'../qualtrics',file),'utf8');
const ctx = vm.createContext({console,performance,setTimeout,clearTimeout});
ctx.window = ctx;
ctx.addEventListener = ctx.dispatchEvent = () => {};
ctx.CustomEvent = class {};
const run = source => vm.runInContext(source,ctx);
for (const name of ['insights','workflow','individual-messages','individual-ui','weekly-review-adapter']) run(read(name+'.js'));
const generator = read('generator.html');
run(generator.slice(generator.indexOf('const DB_NAME ='),generator.lastIndexOf('init().catch')));
run(`
  els.reportDate={value:'2026-12-12'};
  const rule=(id,criteria,criteriaLogic='or')=>normalizeRule({id,title:id,baseName:id,agentHeader:'Agent Name',
    criteria,criteriaLogic,coaching:{mode:'descriptionContains',descriptionPhrases:[id]}});
  state.rules=[
    rule('offer',[{header:'Offers %',operator:'lt',value:'50%'},{header:'Benefits %',operator:'lt',value:'70%'}]),
    rule('exceptions',[{header:'Exceptions %',operator:'gt',value:'10%'}]),
    rule('duration',[{header:'Seconds',operator:'gt',value:45}]),
    rule('status',[{header:'Outcome',operator:'eq',value:'retry'}])
  ];
  const row=(rep,score,benefit,n=20)=>({'Agent Name':rep,Coach:'Taylor Brooks','Offers %':score,'Benefits %':benefit,
    'Eligible Calls':n,'Exceptions %':'15%',Seconds:30,Outcome:'success'});
  const rows=[row('Sarah Miller','55%','80%'),row('Rae Lyons','55%','58%'),row('Tiny Sample','30%','20%',2),
    row('Missing Score',null,'60%'),row('Missing Benefit','55%','N/A'),row('Real Zero','0%','75%'),
    row('Two Rows','40%','80%',10),row('Two Rows','60%','60%',10)];
  state.dashboardFiles=state.rules.map(({id})=>({id,ruleId:id,fileName:id+'.xlsx',rows}));
  // This generic column belongs to another measure in the shared worksheet.
  state.dashboardFiles[0].rows=rows.map(row=>({...row,'Passed Calls':3}));
  state.masterFileNames.coaching='Coaching.xlsx';
  state.coachingDiagnostics={headers:['Associate Name','Coached Date','Description'],received:0};
  const evaluate=(overrides={})=>WeeklyReviewAdapter.evaluate({week:els.reportDate.value,settings:{
    trackedRuleIds:state.rules.map(r=>r.id),behaviors:{offer:{behaviorId:'wipers',minSample:5,...overrides},exceptions:{behaviorId:'wipers'}}}});
`);
(async()=>{
  const live=await run('evaluate()');
  const get=(name,id='offer')=>live.observations.find(o=>o.repName===name && o.ruleId===id).ruleEvidence[0];
  const sarah=get('Sarah Miller'),rae=get('Rae Lyons');
  assert.equal(sarah.pulled,false);
  assert.equal(rae.pulled,true,'A passing primary measure cannot clear another active condition');
  for (const r of [sarah,rae]) {
    assert.ok(Math.abs(r.result-55)<1e-8);
    assert.deepEqual([r.measured,r.valueHeader,r.direction,r.unit,r.goal,r.denominator,r.displayValue],
      [true,'Offers %','higher','%',50,20,'55%']);
    assert.equal(r.conditionResults.length,1);
  }
  assert.ok(Math.abs(rae.conditionResults[0].result-58)<1e-8);
  const {header,operator,unit,goal,matched}=rae.conditionResults[0];
  assert.deepEqual([header,operator,unit,goal,matched],['Benefits %','lt','%',70,true]);
  assert.equal(sarah.conditionResults[0].matched,false);
  for (const name of ['Tiny Sample','Missing Score','Missing Benefit']) {
    const r=get(name);
    assert.deepEqual([r.measured,r.result,r.pulled],[false,null,null],name);
  }
  assert.equal(get('Tiny Sample').denominator,2);
  assert.equal(get('Real Zero').result,0);
  assert.equal(get('Real Zero').pulled,true);
  assert.equal(get('Two Rows').conditionResults.length,0);
  assert.equal(get('Two Rows').pulled,true);
  const duration=get('Sarah Miller','duration');
  assert.deepEqual([duration.direction,duration.unit,duration.goal,duration.result],['lower','number',45,30]);
  assert.equal(get('Sarah Miller','status').result,null,'Categorical results are not zero');
  const withMapping=async expr=>(await run(expr)).observations.find(o=>o.repName==='Sarah Miller' && o.ruleId==='offer').ruleEvidence[0];
  const mapped=await withMapping("evaluate({valueHeader:'Benefits %'})");
  assert.deepEqual([mapped.result,mapped.valueHeader,mapped.goal,mapped.conditionResults[0].header],[80,'Benefits %',70,'Offers %']);
  const explicit=await withMapping("evaluate({numeratorHeader:'Passed Calls'})");
  assert.equal(explicit.result,15,'An explicit numerator overrides generic column detection');
  assert.equal(explicit.pulled,false,'Full saved criteria still determine the flag');
  const week='2026-12-12';
  const model=Model.build({...live,week});
  const restored=Model.build({week,observations:JSON.parse(JSON.stringify(model.observations))});
  for (const report of [model,restored]) {
    const evidence=report.observations.find(o=>o.repName==='Sarah Miller' && o.behaviorId==='wipers').ruleEvidence;
    const offer=evidence.find(r=>r.ruleId==='offer'), other=evidence.find(r=>r.ruleId==='exceptions');
    assert.equal(offer.pulled,false);
    assert.equal(offer.result,sarah.result);
    assert.equal(offer.conditionResults[0].result,80);
    assert.deepEqual([other.pulled,other.result,other.goal,other.direction],[true,15,10,'lower']);
  }
  console.log('Per-rule measures retain independent scores and full-condition results through archive replay.');
})().catch(err=>{console.error(err);process.exitCode=1;});
