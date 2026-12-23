'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../qualtrics/weekly-review-classification.js');
const Review=require('../qualtrics/weekly-review-by-rule.js');
require('../qualtrics/workflow.js');
const day=n=>new Date(Date.parse('2026-08-01')+86400000*n).toISOString().slice(0,10);
const end=i=>day(i*7);
const point=(result,i)=>({result,goal:80,week:end(i),pulled:result<80,unit:'%',team:'Retail',
  ruleId:'ask',ruleVersion:'v1',ruleName:'Scheduling Ask',historyAvailable:true,canVerify:true,detailsAvailable:true});
function check(scores,coaching=[],options={}){
  const points=scores.map(point).filter(p=>p.result!==null);
  Object.assign(points.at(-1),options.now);
  const result=C.classify({points,dates:coaching.map(day),cutoff:points.at(-1).week,sign:1,...options,
    config:{...C.defaults,...options.config}});
  assert.ok(result.tags.length<=2);
  assert.equal(new Set([result.title,...result.tags]).size,result.tags.length+1);
  return result;
}
test('uncoached patterns distinguish consecutive, dated and intermittent concerns',()=>{
  for(const [scores,title] of [
    [[62],'New Concern'],[[79],'Near Goal'],[[88,85,83,81,82,79],'Isolated Dip'],[[88,85,83,86,82,79],'Emerging Concern'],
    [[74,72,70],'Persistent Concern'],[[83,81,79],'Emerging Concern'],
    [[69,68],'Coaching Gap'],[[71,85,76,85,74,83,72,71,70,70,70],'Chronic Concern'],
    [[71,85,75,82,78],'Recurring Concern'],[[75,82,78],'Regression'],[[76,69],'Rapid Decline']
  ])assert.equal(check(scores).title,title,title);
  assert.equal(check([69,null,68]).title,'Coaching Gap');
  assert.equal(check([69,null,68],[],{priorWeeks:[end(0),end(0)]}).title,'Coaching Gap');
  assert.equal(check([69,null,68],[],{priorWeeks:[end(-1)]}).title,'Recurring Concern');
  assert.equal(check([69,68],[],{unknown:true}).title,'Coaching Unverified');
  assert.deepEqual(check([69,68,67],[],{firstDue:end(1)}).tags,['Coaching Gap']);
});
test('allow complete post-coaching weeks, direction-aware changes and measured zero',()=>{
  for(const [scores,title] of [
    [[65,67],'Recently Coached'],[[65,69,70],'Awaiting Data'],[[65,69,null,73],'Awaiting Data'],
    [[65,69,66,67],'Responding to Coaching'],[[65,68,72,78],'Approaching Goal'],
    [[65,69,68,73],'Strong Improvement'],[[65,69,68,73,75],'Sustained Improvement'],
    [[65,68,65,65],'No Improvement'],[[65,64,62,60],'Declining After Coaching'],
    [[65,70,76,74],'Temporary Improvement'],[[65,65,71,69,73],'Inconsistent Response'],
    [[65,65,81,79],'Short-Term Success'],[[65,65,70,80],'Successful Coaching'],
    [[65,65,80,81,82,82],'Sustained Success']
  ])assert.equal(check(scores,[1]).title,title,title);
  assert.equal(check([0,0,0,5],[1]).title,'Strong Improvement');
  assert.equal(check([20,21,18,15],[1],{sign:-1,now:{unit:'number',goal:5,pulled:true}}).title,'Strong Improvement');
  assert.equal(check([65,65,80,null,81,82,82],[1]).milestone,false);
  assert.equal(check([64,63,60,60],[1],{cutoff:day(19)}).title,'Awaiting Data');
  assert.equal(check([63,60,60],[1],{pending:end(2)}).title,'Follow-Up Needed');
  assert.equal(check([63,60,60],[1],{pending:end(0)}).title,'Follow-Up Overdue');
});
test('multiple coaching dates have distinct outcomes and an advisory review cannot replace a deadline',()=>{
  const repeated=check([65,64,62,60],[1,2,3,4],{pending:day(11)});
  assert.equal(repeated.title,'Repeated Coaching — No Progress');
  assert.deepEqual(repeated.tags,['Follow-Up Overdue','Corrective Review Recommended']);
  assert.match(repeated.detail,/4 coaching dates.*overdue since/);
  const limited=check([65,64,66,67],[1,2,3]);
  assert.equal(limited.title,'Limited Improvement');
  assert.ok(limited.tags.includes('Alternative Approach Needed'));
  assert.equal(check([40,40,50,50,56,56,57,58],[1,15,29]).title,'Diminishing Returns');
  assert.equal(check([55,55,61,54,53,58,52],[1,22]).title,'Coaching Not Sticking');
  const incomplete=check([65,64,62,60],[1,2,3],{unknown:true});
  assert.ok(!incomplete.tags.some(t=>t.includes('Review Recommended')));
});
test('correctives require dated evidence and explicit activity, with movement assessed separately',()=>{
  const now={correctiveStart:day(-90),correctiveDates:[day(1)]};
  const tag=(scores,extra={})=>check(scores,[],{now:{...now,...extra}}).tags;
  assert.ok(tag([72,72]).includes('Prior Corrective History'));
  assert.ok(tag([72,72],{correctiveActive:true}).includes('Active Corrective Concern'));
  assert.ok(tag([72,72],{correctiveDates:[day(-30),day(1)]}).includes('Repeat Corrective Concern'));
  assert.ok(tag([72,72,73,74]).includes('Improving After Corrective'));
  assert.ok(tag([72,72,71,70]).includes('Declining After Corrective'));
  assert.ok(!tag([72,72],{correctiveDates:[day(9)]}).some(t=>t.includes('Corrective')));
  assert.ok(check([73,72,71,70,69,68,67,66],[16,17,18],{now}).tags.includes('Leadership Review Recommended'));
});
test('context uses eligible volume, the full team, and dated hire or transfer evidence',()=>{
  const now={sampleLabel:'eligible opportunities',denominator:3};
  assert.equal(check([60],[],{now}).title,'Low Sample Size');
  assert.equal(check([60],[],{now:{...now,sampleLabel:'source rows'}}).title,'New Concern');
  assert.deepEqual(check([60],[],{now:{...now,denominator:50}}).tags,['High Impact','High Volume Opportunity']);
  assert.deepEqual(check([65],[],{now:{hireDate:day(-7)}}).tags,['New Hire','Insufficient History']);
  assert.ok(check([82,79],[],{now:{team:'Referral'}}).tags.includes('New to Team'));
  assert.ok(!check([82,null,79],[],{now:{team:'Referral'}}).tags.includes('New to Team'));
  const owners=new Map(),observations=[50,79,90,90,90].map((n,i)=>{
    owners.set(i,{id:i,team:'Retail',coach:'Taylor'});
    return {repId:i,week:end(0),measured:true,ruleEvidence:[point(n,0)]};
  });
  observations[0].ruleEvidence.push({...point(60,0),ruleId:'other'});
  const context=C.peers({week:end(0),observations},owners,null,{})(owners.get(0),point(50,0));
  assert.deepEqual(check([50],[],context).tags,['Team Outlier','Multiple Concerns']);
  assert.ok(check([50],[],{...context,multiple:false}).tags.includes('Widespread Concern'));
});
test('settings inherit defaults, validate overrides and leave unrelated rules unchanged',()=>{
  const config=C.validate({defaults:{gain:10},rules:{ask:{gain:4,postWeeks:1}}});
  assert.equal(C.resolve(config,'new').gain,10);
  assert.equal(check([66,67,70],[1],{config:C.resolve(config,'ask')}).title,'Strong Improvement');
  assert.throws(()=>C.validate({rules:{ask:{recurring:7}}}));
  assert.throws(()=>C.validate({defaults:{postWeeks:2.5}}));
  assert.throws(()=>C.validate({defaults:{loss:0}}));
});
function run(scores,events,edit=()=>{}){
  const owner={repId:'rep',repName:'Morgan',team:'Retail',coach:'Taylor'};
  const observations=scores.map((n,i)=>({...owner,week:end(i),measured:true,behaviorId:'offer',ruleEvidence:[{...point(n,i),order:{limit:1}}]}));
  edit(observations);
  const week=observations.at(-1).week;
  const model={week,cutoff:week,queue:[owner],observations,ruleDetails:[{...owner,ruleId:'ask'}],
    history:()=>observations.map((observation,i)=>({week:observation.week,observation,events:i===1?events:[]}))};
  const rows=Review.build(model).teams[0].rules[0].rows;
  if(scores.at(-1)<80)assert.equal(model.ruleDetails[0].classification.title,rows[0].title);
  return rows[0];
}
test('rule review separates sessions from checklist evidence, old versions and future contacts',()=>{
  const session={date:day(2),type:'coaching',ruleMatches:[{ruleId:'ask',ruleVersion:'v1',topicVerified:true}]};
  const scores=[65,65,60,59];
  const row=run(scores,[session,session]);
  assert.equal(row.sessionCount,1);
  assert.equal(row.bucket,'Coached · follow-up');
  assert.equal(row.title,'Declining After Coaching');
  for(const event of [{...session,recordKind:'checklist'},{...session,date:day(45)},
    {...session,ruleMatches:[{ruleId:'ask',topicVerified:true,ruleVersion:'old'}]}]){
    const result=run(scores,[event]);
    assert.equal(result.bucket,'Vitals');
    assert.equal(result.sessionCount,0);
  }
  assert.equal(run(scores,[session],rows=>rows[0].ruleEvidence[0].ruleVersion='old').tags.includes('Awaiting Data'),true);
  const clear=[65,65,81,82,83,84];
  assert.equal(run(clear.slice(0,3),[session]).title,'Flag cleared');
  assert.equal(run(clear.slice(0,4),[session]).title,'Successful Coaching');
  assert.equal(run(clear,[session]).bucket,'Progress');
  assert.equal(run(clear,[session]).title,'Sustained Success');
  assert.equal(run([...clear,85],[session]),undefined);
});

test('saved weeks feed the next assessment, spreadsheet and original report without duplicate sessions',async()=>{
  require('fake-indexeddb/auto');
  const archive=require('../qualtrics/weekly-review-archive.js');
  const model=require('../qualtrics/weekly-review-model.js');
  const emails=require('../qualtrics/weekly-review-emails.js');
  const scope={team:'Retail',coach:'Taylor'};
  const row=(i,n)=>({...scope,repId:'rep',repName:'Morgan Reed',behaviorId:'ask',behavior:'Scheduling Ask',
    ...point(n,i),denominator:100,numerator:n,minSample:1,ruleEvidence:[{...point(n,i),criteria:['below 80%'],
      requirements:['scheduling ask'],sampleLabel:'eligible opportunities',numerator:n,denominator:100}]});
  const session={id:'session',repId:'rep',behaviorId:'ask',type:'coaching',date:day(2),topicVerified:true,
    nextCheck:day(8),ruleMatches:[{ruleId:'ask',ruleVersion:'v1',topicVerified:true}]};
  for(const [i,n] of [60,55,61].entries()){
    const data={week:end(i),scope,observations:[row(i,n)],events:i===1?[session]:[]};
    assert.equal((await archive.saveWeek(data)).status,'added');
    assert.equal((await archive.saveWeek(data)).status,'duplicate');
  }
  const week=end(3);
  const observations=[...await archive.listObservations({through:week}),row(3,67)];
  const events=await archive.listEvents({through:week});
  const m=model.build({observations,events,scope,week,cutoff:week});
  const review=Review.build(m);
  const decision=review.teams[0].rules[0].rows[0];
  assert.equal(decision.title,'Strong Improvement');
  assert.equal(decision.sessionCount,1);
  assert.equal(decision.trend,'60% → 67%');
  assert.ok(decision.tags.includes('Follow-Up Overdue'));
  const [excel]=emails.workbookRows(m)['Rule detail'];
  assert.equal(excel.Classification,decision.title);
  assert.equal(excel['Follow-up date'],day(8));
  assert.ok(excel['Supporting tags'].includes('Follow-Up Overdue'));
  const data={week,scope,observations:[row(3,67)],assessment:{byRuleReview:review},ruleDetails:m.ruleDetails};
  await archive.saveWeek(data);
  const different=Review.build(m,{settings:{classification:{defaults:{gain:10}}}});
  assert.equal(different.teams[0].rules[0].rows[0].title,'Responding to Coaching');
  const saved=await archive.getWeek(week,scope);
  assert.equal(Review.forDisplay(saved.assessment.byRuleReview).teams[0].rules[0].rows[0].title,'Strong Improvement');
  assert.equal(saved.ruleDetails[0].classification.title,'Strong Improvement');
});
