'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {build, eligiblePull} = require('../weekly-review-model.js');
const {cutoff, shift} = require('./weekly-review-fixture.js');
const date = days => shift(cutoff, days);
const report = (observations,events=[],extra={}) => build({week:cutoff,cutoff,observations,events,...extra});
const score = (repId,days,result,extra={}) => ({
  repId, repName:repId, team:'Retail', coach:'One', behaviorId:'name', behavior:'Caller Name',
  ruleId:'caller', ruleVersion:'1', historyAvailable:true, goal:85, minSample:5,
  week:date(days), unit:'%', result, denominator:12, ...extra
});
const event = (repId,days=-11,extra={}) => ({
  repId,type:'coaching',behaviorId:'name',date:date(days),topicVerified:true,...extra
});
const rule = (extra={}) => ({ruleId:'caller',ruleVersion:'1',pulled:true,canVerify:true,
  criteria:['under 85%'],requirements:['caller name'],lookbackDays:14,...extra});

test('one comparison per person and behavior, including declines and zeroes, across scopes', () => {
  const rows = [
    score('A',-14,0), score('A',-7,100), score('A',0,20),
    score('B',-14,70), score('B',0,60),
    score('C',-14,40,{direction:'lower',coach:'Two'}), score('C',0,10,{direction:'lower',coach:'Two'})
  ];
  const data = [...rows,...rows,...rows.map(o=>({...o,ruleId:'second'}))];
  const events = [event('A'),event('A'),event('B'),event('C')];
  const m = report(data,events);
  const one = m.coaches.find(c=>c.coach==='One');
  assert.equal(m.improvementPairs.length,3);
  assert.deepEqual(m.improvementPairs.map(p=>p.average),[20,-10,30]);
  assert.equal(m.totals.improvement[0].average,40/3);
  assert.deepEqual(one.improvement,one.topics[0].improvement);
  assert.deepEqual(one.improvement,[{unit:'pp',label:'Caller Name',count:2,beforeAvg:35,afterAvg:40,average:5}]);
  const scoped = report(data,events,{scope:{coach:'Two'}});
  assert.deepEqual(scoped.improvementPairs.map(p=>p.repId),['C']);
  assert.equal(scoped.totals.improvement[0].average,30);
});

test('three nearest usable weeks each side exclude coaching week, missing samples, other versions and future rows', () => {
  const rows = [-63,-56,-49,-42,-35,-28,-21,-14,-7,0,7].map((d,i) =>
    score('A',d,[99,10,20,30,90,100,90,40,50,60,100][i],
      d===-35 ? {ruleVersion:'2'} : d===-21 ? {denominator:0} : {}));
  const m = report(rows,[event('A',-31),event('A',5)]);
  const [p] = m.improvementPairs;
  assert.deepEqual([p.beforeAvg,p.afterAvg,p.average,p.beforeCount,p.afterCount],[20,50,30,3,3]);
  assert.equal(m.queue[0].primary.improvement,p);
  assert.equal(report(rows,[event('A',-31),event('A',-1)]).improvementPairs.length,0);
});

test('no invented impact when evidence is incomplete, unverified, or incomparable', () => {
  const before = score('A',-14,70), after = score('A',0,85);
  for (const rows of [[after],[before],...[{ruleVersion:'2'},{unit:'number'},{direction:'lower'},
    {coachingMetric:'Cash Appointment Rate'},{gap:'Missing source'},{denominator:0},{result:null},
    {historyAvailable:false}].map(changes=>[before,{...after,...changes}])]) {
    assert.deepEqual(report(rows,[event('A')]).totals.improvement,[]);
  }
  for (const e of [event('B'),event('A',0),event('A',-11,{topicVerified:false}),
    event('A',-11,{behaviorId:'different'}),event('A',-11,{ruleMatches:[{ruleId:'wrong',topicVerified:true}]}),
    event('A',-11,{ruleMatches:[{ruleId:'caller',ruleVersion:'2',topicVerified:true}]})]) {
    assert.deepEqual(report([before,after],[e]).improvementPairs,[]);
  }
});

test('linked statistic works on first import and never mixes raw metrics into percentage points', () => {
  const trend = {date:date(-11),beforeAvg:.5,afterAvg:.625,beforeCount:2,afterCount:1,
    ruleId:'caller',isPercent:true,label:'Cash Appointment Rate',direction:'higher'};
  const amount = {...trend,label:'Handle time',beforeAvg:240,afterAvg:220,direction:'lower',isPercent:false};
  const rows = [score('A',0,60,{ruleEvidence:[rule()],coachingTrend:trend}),
    score('B',0,70,{coachingTrend:amount}),score('C',0,80,{coachingTrend:{...amount,label:'Hold time'}})];
  const m = report(rows,['A','B','C'].map(id=>event(id)));
  assert.deepEqual(m.totals.improvement.map(a=>[a.label,a.unit,a.average,a.count]),[
    ['Cash Appointment Rate','pp',12.5,1],['Handle time','number',20,1],['Hold time','number',20,1]
  ]);
  assert.equal(m.ruleDetails[0].improvement.beforeAvg,50);
  assert.equal(m.ruleDetails[0].improvement.afterAvg,62.5);
  assert.deepEqual(report(rows).improvementPairs,[]);
  const short = [{...rows[0],coachingTrend:{...trend,date:date(-1)}}];
  assert.equal(report(short,[event('A',-1)]).improvementPairs.length,1);
  assert.equal(report([{...short[0],coachingTrend:{...trend,date:cutoff}}],[event('A',0)]).improvementPairs.length,0);
  for (const change of [{beforeAvg:null},{afterCount:0},{date:date(5)}]) {
    const row = {...rows[0],coachingTrend:{...trend,...change}};
    assert.deepEqual(report([row],[event('A')]).improvementPairs,[]);
  }
});

test('disqualified matches cannot reappear through a valid sibling or a saved observation', () => {
  const valid = score('A',0,0,{ruleEvidence:[rule()]});
  assert.ok(eligiblePull(valid,valid.ruleEvidence[0]));
  const invalid = [{denominator:0},{denominator:null},{result:null},{denominator:2},{measured:false},{gap:'Excluded'}]
    .map((change,i) => ({...valid,...change,ruleId:'alias'+i,ruleEvidence:[rule({ruleId:'alias'+i})]}));
  for (const row of invalid) assert.equal(eligiblePull(row,row.ruleEvidence[0]),false);
  const m = report([...invalid,valid]);
  assert.deepEqual(m.ruleDetails.map(r=>r.ruleId),['caller']);
  assert.equal(m.ruleCatalog.filter(r=>r.unknown===1).length,invalid.length);
  const archived = structuredClone(m.observations);
  for (const row of archived[0].ruleEvidence) if (row.ruleId!=='caller') {
    row.pulled=true; row.denominator=1; row.minSample=5;
  }
  assert.deepEqual(report(archived).ruleDetails.map(r=>r.ruleId),['caller']);
  const count = {...valid,unit:'number',numerator:null,result:null,below:true};
  assert.equal(eligiblePull(count,rule()),true);
});

test('an old overdue need remains in history without becoming a current action', () => {
  const old = score('A',-28,60,{ruleEvidence:[rule()]});
  for (const rows of [[old],[old,{...old,week:cutoff,denominator:0}]]) {
    const m = report(rows);
    assert.equal(m.totals.overdueNeeds,1);
    assert.equal(m.queue[0].action,'Check data');
    assert.equal(m.ruleDetails.length,0);
    assert.equal(m.filter({action:'Act today'}).length,0);
    assert.deepEqual(m.queue[0].signals,[]);
  }
  const unsure = report([{...old,ruleEvidence:[rule({canVerify:false})]}]);
  assert.equal(unsure.needs[0].status,'unverified');
  assert.equal(unsure.totals.overdueNeeds,0);
});

test('recent topic coverage is independent of the first coaching after the flag', () => {
  const rows = [score('A',0,65,{sampleLabel:'calls',ruleEvidence:[rule()]})];
  const conversation = days=>event('A',days,{ruleMatches:[{ruleId:'caller',ruleVersion:'1',topicVerified:true}]});
  const [r] = report(rows,[conversation(-6),conversation(-3)]).ruleDetails;
  assert.deepEqual([r.recentStatus,r.recentMatchedDate,r.matchedDate],['Verified coaching',date(-3),'']);
  assert.deepEqual([r.goal,r.direction,r.sampleLabel],[85,'higher','calls']);
  assert.equal(report(rows,[conversation(-20)]).ruleDetails[0].recentStatus,'No matching coaching');
  const same = report(rows,[conversation(0)]);
  assert.equal(same.ruleDetails[0].matchedDate,cutoff);
  assert.equal(same.needs[0].status,'onTime');
});
