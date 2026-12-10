'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {drop,plot,badge}=require('../shared/cg-timeline.js');
const cell=(wk,v)=>({wk,v,hasData:true,isAbove:v>=.45});
const a=cell('2026-W53',.6), b=cell('2027-W01',.5);
test('A ten-point fall flags even above goal and across the reporting year',()=>{
  assert.match(badge([a,b],1),/10\.0 pp/);
  assert.match(plot([a,b],.45),/ct-fall/);
  assert.equal(drop(a,{...b,v:.5001}),null);
  assert.equal(drop(a,{...b,v:.9}),null);
});
test('No comparison bridges a missing, excluded or unmeasured week',()=>{
  for(const next of [{...b,wk:'2027-W02'},{...b,hasData:false},{...b,v:null}]){
    assert.equal(drop(a,next),null);
    assert.doesNotMatch(plot([a,next],.45),/ct-fall|ct-line/);
  }
  assert.equal(plot([],null),'');
  assert.equal(badge([a],0),'');
});
test('A measured zero can trigger a fall and a small move stays a normal line',()=>{
  assert.match(badge([a,{...b,v:0}],1),/60\.0 pp/);
  assert.match(plot([a,{...b,v:.58}],.45),/ct-line/);
});
const {badges}=require('../shared/cg-timeline.js');
test('A big gain can cross goal and set a new high, including at the ten-point boundary',()=>{
  const cells=[cell('2026-W53',.35),cell('2027-W01',.45)];
  assert.match(badges(cells)[1],/\+10\.0 pp.*Goal met.*New high/);
  assert.match(plot(cells,.45),/ct-rise/);
});
test('A recovery to a tie earns no crown. Below-goal gains get no goal flag',()=>{
  const cells=[cell('2026-W52',.4),cell('2026-W53',.2),cell('2027-W01',.4)];
  assert.match(badges(cells)[2],/ct-gain/);
  assert.doesNotMatch(badges(cells)[2],/ct-awards/);
  assert.equal(badges([cells[1],cell('2027-W02',.7)])[1],'');
  assert.equal(badges([cells[1],cell('2027-W01',.2999)])[1],'');
});
