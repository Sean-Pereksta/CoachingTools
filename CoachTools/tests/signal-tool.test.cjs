'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
global.CoachToolsKpis=require('../shared/coachtools-kpis.js');
require('../apps/signal-tool/engine.js');
const E=global.SignalEngine;
test('Full name, reversed name, fallback initial, unresolved ambiguity',()=>{
 const lookup=E.directory(['Jamie Smith','Jordan Lee','Jo Lee']);
 assert.equal(lookup('Smith, Jamie').how,'Exact');
 assert.equal(lookup('J. Smith').name,'Jamie Smith');
 assert.equal(lookup('J. Lee').how,'Review');
 assert.equal(lookup('Jane Lee').name,'');
 assert.equal(lookup('jordan.lee'+'@example.invalid').name,'Jordan Lee');
 assert.equal(lookup('foo').how,'Unmatched');
});
test('Dated MyOne rows join without treating an appointment rate as a count',()=>{
 const stats=[{Name:'Rep One',Sheet:'C Jordan',Date:'2026-11-01','Consumer Appointments':12,'Consumer Opportunities':20,'Wiper Count':1,'Wiper Jobs':4}];
 const a=E.parse(stats,[{'Job Coach':'Cameron Jordan',Date:'11/5/2026',Description:'QUALTRICS, call review.'}]);
 assert.equal(a.events[0].coach,'C Jordan');
 assert.equal(E.statsFor(a.stats).Cash,.6);
 assert.equal(E.statsFor(a.stats).Wipers,.25);
 assert.equal(E.conditions('qualtrics, call review','','all')(a.events[0]),true);
 assert.equal(E.conditions('qualtrics','call review','any')(a.events[0]),false);
 assert.equal(E.conditions('qual','','any')(a.events[0]),false);
 const b=E.parse([{Name:'T',Date:'2026-11-02',Sheet:'Test','Consumer Appointment Rate':.5,'Consumer Opportunities':60}],[]);
 assert.equal(E.statsFor(b.stats).Cash,null);
});
test('Missing usage and missing coaching coverage stay unmeasured',()=>{
 const a=E.measure([{pages:30,calls:null,logins:5}],[],[],()=>true,false);
 assert.equal(a['Activity / login'],null);
 assert.equal(a['Calls listened'],null);
 assert.equal(a['Matching sessions'],null);
 assert.equal(E.measure([],[],[],()=>true,true)['Matching sessions'],0);
 assert.equal(E.bounds({start:'2026-11-02',end:'2026-11-06'}),null);
 assert.deepEqual(E.bounds({start:'2026-11-02',end:'2026-11-16'}),{from:'2026-11-08',to:'2026-11-14'});
});
test('Paired associations exclude missing values, constant series and tiny samples',()=>{
 const a=[{x:1,y:3},{x:2,y:2},{x:3,y:1},{x:null,y:0}];
 assert.equal(E.corr(a,'x','y').r,-1);
 assert.equal(E.corr(a.slice(1),'x','y').r,null);
 assert.equal(E.corr(a.map(r=>({...r,x:1})),'x','y').r,null);
});
test('Rep outcomes use matching weeks and exclude coaching week',()=>{
 global.window=global;
 require('../apps/signal-tool/impact.js');
 const stats=['2026-11-01','2026-11-08','2026-11-15'].map((week,i)=>({rep:'Rep One',coach:'C Jordan',week,a:[5,0,6][i],o:10}));
 const v=SignalImpact.render({stats,events:[{...stats[1]}],kpi:'Cash'});
 assert.match(v,/\+10\.00 pp/);
});
