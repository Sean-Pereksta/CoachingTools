'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../apps/coaching-gaps.html'),'utf8');
function section(from,to){
  const start=html.indexOf(from),end=html.indexOf(to,start);
  assert.ok(start>=0 && end>start);
  return html.slice(start,end);
}
const helpers=section('function taMeasuredDelta(','function openTeamAnalysisSessionModal(');
const analysis=section('  const coachTypeLift =','  const behaviorPairs =');
const api=vm.runInNewContext(helpers+'({taMeasuredDelta,taMovement,taChangeBadge})');
test('Analysis distinguishes real zero, missing windows and small declines',()=>{
  const {taMeasuredDelta:delta,taMovement:direction,taChangeBadge:badge}=api;
  assert.equal(direction(delta(0,.2)),'Improved');
  assert.match(badge(delta(0,.2)),/metricGood.*\+20.00 pp/);
  assert.equal(direction(delta(.002,0)),'Worsened');
  assert.match(badge(delta(.002,0)),/metricBad.*-0.20 pp/);
  assert.equal(direction(delta(.3,.3)),'Flat');
  assert.doesNotMatch(badge(delta(.1+.2,.3)),/metricBad|metricGood|-0.00/);
  for(const missing of [null,undefined,NaN]){
    for(const d of [delta(missing,.4),delta(.4,missing)]){
      assert.equal(direction(d),'Insufficient data');
      assert.equal(badge(d),'Unavailable');
    }
  }
});
test('Unpaired coaching stays in history but is excluded from totals, flags and type averages',()=>{
  const pairs=[[NaN,.4],[.4,NaN],[.4,.398],[0,.2],[.4,.4]];
  const repIntel=pairs.map(([a,b],i)=>({rep:String(i),wp:{rate:a},w6:{rate:b},belowGoalAny:true}));
  const laneRows={consumerRate:repIntel.map(r=>({rep:r.rep,c13:[r.wp.rate,0,r.w6.rate].map((v,wk)=>({wk,v,hasData:Number.isFinite(v)}))}))};
  const context={repIntel,laneRows,correctiveStatusByLane:{callQuality:[],consumerRate:[]},
    last6:[1],personKey:x=>x,coachingByRepKey:new Map(repIntel.map(r=>[r.rep,[{wk:1}]])),
    isTeamMeetingCoaching:()=>false,isScorecardCoaching:()=>false,coachMatchesLane:(_,l)=>l==='consumerRate',
    laneLabel:{consumerRate:'Cash'},mmddyy:()=>'',avg:a=>a.length?a[0]:NaN};
  const result=vm.runInNewContext(helpers+analysis+
    '({coachedTotal,coachedImproved,coachedFlat,coachedWorse,wastedCoaching,typeRows,coachingSessions})',context);
  assert.equal(result.coachedTotal,3);
  assert.equal(result.coachedImproved,1);
  assert.equal(result.coachedFlat,1);
  assert.equal(result.coachedWorse,1);
  assert.deepEqual(Array.from(result.wastedCoaching,r=>r.rep),['2','4']);
  assert.equal(result.typeRows[0].n,3);
  assert.ok(Math.abs(result.typeRows[0].avgLift-.066)<1e-10);
  assert.ok(Number.isNaN(result.typeRows[1].avgLift));
  assert.deepEqual(Array.from(result.coachingSessions,s=>s.impact),['Insufficient data','Insufficient data','Worsened','Improved','Flat']);
});
