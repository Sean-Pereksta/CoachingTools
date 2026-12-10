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
