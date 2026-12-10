'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {paired}=require('../shared/cg-health.js');
const session=(n,d,a,b,pending=false)=>({
  before:{rate:d?n/d:null,d},
  after:{rate:b?a/b:null,d:b},
  pending,change:d&&b?a/b-n/d:null
});
test('Coaching heat cells weight both rates by the smaller volume and deduplicate same-week sessions',()=>{
  const events=[
    {rep:'A',week:'2026-11-01'}, {rep:'A',week:'2026-11-01'},
    {rep:'A',week:'2026-11-08'}, {rep:'B',week:'2026-11-01'}
  ];
  const v=paired(events,e=>e.rep==='B'?session(2,20,3,10):
    e.week.endsWith('01')?session(10,20,15,20):session(1,10,5,10));
  assert.equal(v.n,3);
  assert.equal(v.rows[0].events.length,2);
  assert.equal(v.before,12/40);
  assert.equal(v.after,23/40);
  assert.equal(v.change,11/40);
});
test('Pending and absent comparisons are disclosed separately and do not dilute or invent a mean',()=>{
  const events=[{rep:'A',week:'2026-11-01'},{rep:'B',week:'2026-11-01'}];
  const v=paired(events,e=>e.rep==='A'?session(1,2,2,2,true):session(0,0,4,5));
  assert.equal(v.n,0);
  assert.equal(v.pending,1);
  assert.equal(v.missing,1);
  assert.equal(v.change,null);
});
test('Measured zero and decline remain valid outcomes',()=>{
  const v=paired([{rep:'A',week:'2026-11-01'}],()=>session(3,4,0,4));
  assert.equal(v.n,1);
  assert.equal(v.after,0);
  assert.equal(v.change,-.75);
});

test('Ordinary coaching defaults to 1:1 regardless of source labels, missing fields or practice mentions',()=>{
  const {types}=require('../shared/cg-health.js');
  assert.deepEqual(types({raw:{coachingType:'Cash',topics:['Cash']},desc:'We roleplayed'}),['1:1 Coaching']);
  for(const e of [{},{desc:'',raw:{recordedType:'   '}},{raw:{recordedType:'Follow-up; Other'}}])assert.deepEqual(types(e),['1:1 Coaching']);
  assert.deepEqual(types({raw:{recordedType:'1:1 Coaching'},desc:'We practiced it'}),['1:1 Coaching']);
});
test('Description groups recognize capitalization, spacing, dashes and plurals without changing source evidence',()=>{
  const {types}=require('../shared/cg-health.js');
  for(const [label,variants] of [
    ['Scorecard',['scorecard','SCORE   CARDS','Score-card','score – cards']],
    ['Team meeting',['Team Meeting','TEAMMEETINGS','team‑meeting','team  -  meetings']]
  ]){
    for(const word of variants){
      const e={raw:{recordedType:'1:1 Coaching'},desc:'Discussed '+word+'.'};
      assert.deepEqual(types(e),[label]);
      assert.equal(e.raw.recordedType,'1:1 Coaching');
      assert.deepEqual(types({desc:e.desc}),types(e));
    }
  }
});
test('Repeated words count once, mixed descriptions match both groups and unrelated words count as 1:1',()=>{
  const {types}=require('../shared/cg-health.js');
  assert.deepEqual(types({desc:'Scorecards, score-card and team meetings'}),['Scorecard','Team meeting']);
  assert.deepEqual(types({desc:'scorecarding, steam meeting, team meetinghouse',raw:{recordedType:'1:1 Coaching'}}),['1:1 Coaching']);
  assert.deepEqual(types({raw:{recordedType:'Scorecard'}}),['Scorecard']);
  assert.deepEqual(types({raw:{recordedType:'Team-meeting'},desc:'Score card'}),['Scorecard','Team meeting']);
  assert.deepEqual(types({raw:{recordedType:'Team meeting'},desc:'Team meeting'}),['Team meeting']);
});
test('Combined selection counts a dual match once but preserves separate same-week sessions as evidence',()=>{
  const {types,selectedEvents}=require('../shared/cg-health.js');
  const a={rep:'A',week:'2026-10-25',desc:'Scorecards at the team meeting'};
  const b={...a,desc:'Second scorecard'};
  const groups=new Map();
  for(const e of [a,b])for(const name of types(e)){
    const key=name.toLowerCase();
    groups.set(key,[...(groups.get(key)||[]),e]);
  }
  const combined=selectedEvents(groups,types(a));
  assert.deepEqual(combined,[a,b]);
  assert.deepEqual(selectedEvents(groups,['Team meeting']),[a]);
  const result=paired(combined,()=>session(1,4,2,4));
  assert.equal(result.n,1);
  assert.equal(result.rows[0].events.length,2);
});
test('Practice matches preserve context including negation, plans and late mentions',()=>{
  const {mention}=require('../shared/cg-health.js');
  for(const text of ['roleplay','role-playing','Role played','practiced','practising','practice']){
    assert.equal(mention('x'.repeat(200)+' '+text+' today').word,text);
  }
  assert.match(mention('We did not practice today').before,/did not/);
  assert.equal(mention('Plan to roleplay next week').after,' next week');
  assert.equal(mention('practical advice'),null);
  assert.equal(mention(undefined),null);
});

test('A missing baseline never enters either side of the pooled result, but a measured zero does',()=>{
  const rows=[{rep:'A',week:'2026-10-25'},{rep:'B',week:'2026-10-25'}];
  const result=paired(rows,e=>e.rep==='A'
    ?{...session(0,20,20,20),before:{rate:null,d:20}}
    :session(0,10,2,10));
  assert.equal(result.n,1);
  assert.equal(result.missing,1);
  assert.equal(result.before,0);
  assert.equal(result.change,.2);
});
