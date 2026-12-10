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

test('Only explicit imported type fields label the heatmap, even when notes mention practice',()=>{
  const {types}=require('../shared/cg-health.js');
  assert.deepEqual(types({raw:{coachingType:'Cash',topics:['Cash']},desc:'We roleplayed'}),['Type not recorded']);
  assert.deepEqual(types({raw:{recordedType:'1:1 Coaching'},desc:'We practiced it'}),['1:1 Coaching']);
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
