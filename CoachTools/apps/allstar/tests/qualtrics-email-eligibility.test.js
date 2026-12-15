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
  // Exercise the same saved match modes as the original coaching report.
  run(`
    state.teamMap.clear();
    state.weeklyStatsFilter.enabled=false;
    const name='Morgan Reed';
    const session=(when,extra={})=>({repKey:repKey(name),key:repKey(name),rawName:name,date:parseDate(when),
      coach:'Earlier Coach',type:'Practice',desc:'Reviewed caller name',searchText:'Reviewed caller name',...extra});
    const fileRows=(people=[row(name,'50%',10,5)])=>{
      state.dashboardFiles=state.rules.map(r=>file(r.id,people));
    };
    const sharedType={mode:'type',typeValue:'Practice'};
    const sharedWords={mode:'descriptionContains',descriptionPhrases:['caller name']};
    state.rules=[
      report('default',rate,{coaching:undefined}),
      report('any',rate,{coaching:{mode:'none',typeValue:'Unused'},coachingImpact:{enabled:false,topicName:'Unused'}}),
      ...['type1','type2'].map(id=>report(id,rate,{coaching:sharedType})),
      ...['words1','words2'].map(id=>report(id,rate,{coaching:sharedWords})),
      report('typeOnly',rate,{coaching:{mode:'type',typeValue:'caller name'}}),
      report('wordsOnly',rate,{coaching:{mode:'descriptionContains',descriptionPhrases:['Practice']}}),
      report('missingType',rate,{coaching:{mode:'type',typeValue:''}}),
      report('either',rate,{coaching:{...sharedWords,mode:'typeOrDescription',typeValue:'Other'}}),
      report('linked',rate,{coaching:{mode:'none'},coachingImpact:{enabled:true,topicPhrases:['CALLER NAME']}}),
      report('unrelated',rate,{coaching:{mode:'none'},coachingImpact:{enabled:true,topicName:'Wiper Offer'}}),
      report('corrective',rate,{ruleType:'coachingCorrective',coachingCorrective:{coachingMatch:'equals',coachingTopic:'Other'}})
    ];
    fileRows();
    state.coachingRows=[session('2026-12-02')];
  `);
  const weekly=async()=>Model.build({...await run('evaluate()'),week:'2026-12-12'});
  let review=await weekly();
  const detail=id=>review.ruleDetails.find(r=>r.ruleId===id);
  for(const id of ['default','any','type1','type2','words1','words2','either','linked']) {
    assert.equal(detail(id).recentMatchedDate,'2026-12-02',id);
    assert.equal(detail(id).status,'No matching coaching','Recent support must not close a later flag');
  }
  assert.match(detail('any').priorMatchedEvidence[0].reason,/No category match/);
  assert.deepEqual(Array.from(detail('words2').priorMatchedEvidence[0].matchedTerms),['caller name']);
  for(const id of ['typeOnly','wordsOnly','unrelated']) assert.equal(detail(id).recentStatus,'No matching coaching',id);
  assert.equal(detail('missingType').recentStatus,'Topic unverified');
  assert.equal((await run('evaluate()')).events.some(e=>e.ruleMatches.some(m=>m.ruleId==='corrective')),false);
  run(`
    const decision=impactRowId(state.coachingRows[0]);
    state.rules.find(r=>r.id==='any').coachingImpact.manualResolutions[decision]='exclude';
    state.rules.find(r=>r.id==='unrelated').coachingImpact.manualResolutions[decision]='assign:unrelated';
  `);
  review=await weekly();
  assert.equal(detail('any').recentMatchedDate,'');
  assert.equal(detail('unrelated').recentMatchedDate,'2026-12-02');

  run(`
    state.rules=[report('any',rate,{coaching:{mode:'none'},stats:[{metric:'wiperRate'}]})];
    fileRows();
    state.coachingRows=[session('2026-11-28T00:00:00'),session('2026-11-27T23:59:59'),session('2026-12-13T00:00:00'),
      session(null,{date:new Date(NaN)}),session('2026-12-07',{repKey:'different person',rawName:'Different Person'})];
  `);
  review=await weekly();
  assert.equal(detail('any').lookbackStart,'2026-11-28');
  assert.equal(detail('any').recentMatchedDate,'2026-11-28');
  run("els.globalCoachLookback={value:'1'}");
  review=await weekly();
  assert.equal(detail('any').recentMatchedDate,'');
  run("state.coachingRows.push(session('2026-12-12T23:59:59.999',{type:'',desc:'',searchText:''}))");
  review=await weekly();
  assert.equal(detail('any').recentMatchedDate,'2026-12-12');
  assert.equal(detail('any').status,'Verified coaching');

  // No team-map row is required to join a unique full name to a stable ID.
  run(`
    els.globalCoachLookback.value='2';
    const identifiedRep=id=>({...row(name,'50%',10,5),'Employee ID':id});
    fileRows([identifiedRep('A')]);
    state.coachingRows=[session('2026-12-02'),session('2026-11-28')];
    state.weeklyStatsRows=[weekly(name,'2026-11-22','50%'),weekly(name,'2026-12-06','70%')];
  `);
  review=await weekly();
  assert.equal(detail('any').repId,'stable:a');
  assert.equal(detail('any').recentMatchedDate,'2026-12-02');
  assert.equal(review.improvementPairs[0].date,'2026-12-02');
  assert.equal(review.improvementPairs[0].average,20);
  run("fileRows([identifiedRep('A'),identifiedRep('B')])");
  assert.equal((await run('evaluate()')).events.length,0,'Ambiguous name cannot credit either ID');
  assert.equal((await weekly()).totals.recent.rate,null,'An unresolved identity is not a coaching miss');
  run(`
    const identifiedSession=id=>session('2026-12-02',{repKey:'stable:'+id,raw:{'Employee ID':id}});
    state.coachingRows=[identifiedSession('b')];
  `);
  assert.deepEqual(Array.from((await run('evaluate()')).events,e=>e.repId),['stable:b']);
  run("state.coachingRows.push({...identifiedSession('a'),repKey:'stable:b'})");
  assert.deepEqual(Array.from((await run('evaluate()')).events,e=>e.repId).sort(),['stable:a','stable:b'],
    'A same-name alias must not overwrite two source IDs with identical notes on the same day');
  run("state.coachingRows.pop(); fileRows()");
  review=await weekly();
  assert.equal(detail('any').recentMatchedDate,'2026-12-02');
  run("state.coachingRows.push(identifiedSession('c'))");
  assert.equal((await run('evaluate()')).events.length,0,'Two source IDs cannot credit a name-only rep');
  assert.equal((await weekly()).totals.recent.unknown,1);
  console.log('Weekly Report eligibility, pooled rates, activity, saved matching modes, date boundaries, identities and verified KPI comparisons passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
