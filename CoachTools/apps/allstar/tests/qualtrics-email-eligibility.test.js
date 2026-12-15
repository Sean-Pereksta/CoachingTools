'use strict';
// Exercise the same saved-rule and metric helpers as the embedded Weekly Report.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Model = require('../qualtrics/weekly-review-model.js');
const read = file => fs.readFileSync(path.join(__dirname,'../qualtrics',file),'utf8');
const ctx = vm.createContext({console,performance,setTimeout,clearTimeout});
ctx.window=ctx;
ctx.addEventListener=ctx.dispatchEvent=()=>{};
ctx.CustomEvent=class {};
const run=script=>vm.runInContext(script,ctx);
for (const name of ['insights','workflow','individual-messages','individual-ui','weekly-review-adapter']) run(read(name+'.js'));
const generator=read('generator.html');
run(generator.slice(generator.indexOf('const DB_NAME ='),generator.lastIndexOf('init().catch')));
run(`
  els.reportDate={value:'2026-12-12'};
  state.masterFileNames.coaching='Coaching.xlsx';
  state.coachingDiagnostics={headers:['Associate Name','Documented Coaching Date','Description'],received:0};
  const report=(id,criteria,extra={})=>normalizeRule({id,title:id,baseName:id,agentHeader:'Agent Name',
    coaching:{mode:'descriptionContains',descriptionPhrases:[id]},criteria,...extra});
  const rate=[{header:'Score %',operator:'lt',value:'80%'}];
  const rule=report('caller',rate,{stats:[{metric:'wiperRate'}]});
  const agent=(name,other)=>({'Agent Name':name,Coach:'Taylor Brooks',...other});
  const row=(name,score,n,passed)=>agent(name,{'Score %':score,'Eligible Calls':n,Passed:passed});
  state.rules=[rule];
  const file=(id,rows)=>({id,ruleId:id,fileName:id+'.xlsx',rows});
  state.dashboardFiles=[file('caller',[
    row('Measured Zero','0%',12,0), row('Below Minimum','0%',2,0),
    row('Blank Score','',10,0), row('No Calls','0%',0,0), agent('Missing Sample',{'Score %':'0%'}),
    row('Mixed Sample','0%',0,0), row('Mixed Sample','100%',12,12),
    row('Pooled Sample','0%',1,0), row('Pooled Sample','100%',9,9),
    row('Measured Miss','50%',10,5),row('Blank Placeholder','',0,''),row('Blank Placeholder','50%',10,5)
  ])];
  function weekly(name,date,rate) {
    return {repKey:repKey(name),date:parseDate(date),dateHeader:'Week Start',raw:{
      'Employee ID':12345,'Team':7,'Week Start':45630,'Wiper Rate':rate}};
  }
  function evaluate(behaviors={}) {
    rebuildDataIndexes();
    return WeeklyReviewAdapter.evaluate({week:els.reportDate.value,settings:{trackedRuleIds:state.rules.map(r=>r.id),behaviors}});
  }
`);
(async()=>{
  let data=await run('evaluate({caller:{minSample:5}})');
  const result=(name,ruleId='caller')=>data.observations.find(o=>o.repName===name&&o.ruleId===ruleId);
  for (const name of ['Below Minimum','Blank Score','No Calls','Missing Sample']) {
    const o=result(name);
    assert.equal(o.measured,false,name);
    assert.equal(o.ruleEvidence[0].pulled,null,name);
    assert.equal(o.below,false,name);
  }
  for (const [name,value] of [['Measured Zero',0],['Measured Miss',50],['Blank Placeholder',50],['Mixed Sample',100],['Pooled Sample',90]]) {
    const o=result(name);
    assert.equal(o.result,value,name);
    assert.equal(o.measured,true,name);
    assert.equal(o.below,value<80,name);
    assert.equal(o.ruleEvidence[0].pulled,value<80,name);
    assert.deepEqual(Array.from(o.ruleEvidence[0].criteria),['Score % < 80%']);
    assert.match(o.ruleEvidence[0].sourceEvidence.join(' '),/caller\.xlsx/);
  }
  data=await run('evaluate()');
  assert.equal(result('Missing Sample').ruleEvidence[0].pulled,null);
  assert.equal(result('Below Minimum').ruleEvidence[0].pulled,true);
  run(`
    state.rules.push(report('score',[{header:'Points',operator:'lt',value:5}]),
      report('outcome',[{header:'Reason',operator:'eq',value:'repeat'}]),
      report('count',[],{ruleType:'headerCount',countRule:{nameHeader:'Agent Name',minCount:2}}));
    const pointRows=[agent('Measured Zero',{Points:0,Reason:'repeat'}),agent('Measured Zero',{Points:0,Reason:'other'})];
    for(const id of ['score','outcome','count']) state.dashboardFiles.push(file(id,pointRows));
  `);
  data=await run('evaluate()');
  for(const id of ['score','outcome','count']) {
    const o=result('Measured Zero',id);
    assert.equal(o.measured,true,id);
    assert.equal(o.denominator,2,id);
    assert.equal(o.ruleEvidence[0].pulled,true,id);
  }
  run(`
    state.weeklyStatsFilter={enabled:true,weeks:2};
    state.weeklyStatsRows=[weekly('Measured Zero','2026-12-06',0),weekly('Measured Miss','2026-12-06','')];
  `);
  data=await run('evaluate()');
  assert.ok(result('Measured Zero'));
  assert.ok(!result('Measured Miss'),'An employee ID, team and date alone do not establish activity');

  run(`
    state.weeklyStatsFilter={enabled:false,weeks:2};
    state.rules=[rule,report('alias',rate,{stats:[{metric:'wiperRate'}]})];
    state.dashboardFiles=[state.dashboardFiles[0],file('alias',[row('Measured Zero','0%',12,0)])];
    state.weeklyStatsRows=[
      weekly('Measured Zero','2026-11-15','40%'),weekly('Measured Zero','2026-11-22','60%'),
      weekly('Measured Zero','2026-11-29','0%'),weekly('Measured Zero','2026-12-06','80%'),
      weekly('Measured Zero','2026-12-13','100%'),
      weekly('Measured Miss','2026-12-06','80%')
    ];
    state.coachingRows=['Measured Zero','Measured Miss'].map(name=>({repKey:repKey(name),
      date:parseDate('2026-12-02'),type:'Practice',desc:'caller',searchText:'caller'}));
  `);
  data=await run("evaluate({alias:{behaviorId:'caller'}})");
  const trend=result('Measured Zero').coachingTrend;
  assert.equal(trend.ruleId,'caller');
  assert.equal(trend.date,'2026-12-02');
  assert.equal(trend.isPercent,true);
  assert.deepEqual([trend.beforeAvg,trend.afterAvg,trend.beforeCount,trend.afterCount],[0.5,0.8,2,1]);
  assert.equal(result('Measured Zero','alias').coachingTrend,undefined,'Never borrow another rule’s coaching');
  assert.equal(result('Measured Miss').coachingTrend,undefined,'No baseline');
  assert.equal(result('Measured Miss').coachingMetric,'Wiper Rate');
  const pairs=Model.build({...data,week:'2026-12-12'}).improvementPairs;
  assert.equal(pairs.length,1);
  assert.deepEqual([pairs[0].label,pairs[0].unit,pairs[0].average],['Wiper Rate','pp',30]);
  run(`
    state.teamMap.set('measured zero',{name:'Measured Zero',coach:'Taylor Brooks'});
    state.dashboardFiles[0].rows[0]['Employee ID']='001';
    state.weeklyStatsFilter.enabled=true;
  `);
  data=await run("evaluate({alias:{behaviorId:'caller'}})");
  const identified=data.observations.find(o=>o.repId==='stable:001' && o.ruleId==='caller' && o.measured);
  assert.equal(identified.coachingTrend.afterAvg,0.8,'Link name-only stats to one stable ID before applying activity filter');
  run("rule.coachingImpact={enabled:true,assignedStatistic:'none'}");
  data=await run('evaluate()');
  assert.ok(!data.observations.some(o=>o.coachingTrend));
  console.log('Weekly Report eligibility, measured zero, pooled rates, row counts, activity and verified before/after KPI checks passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
