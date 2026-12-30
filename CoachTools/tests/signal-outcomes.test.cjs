'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
global.CoachToolsKpis=require('../shared/coachtools-kpis.js');
for(const s of ['engine','sources','outcomes','model','outliers'])require('../apps/signal-tool/'+s+'.js');
const E=SignalEngine,M=SignalModel,S=SignalSources,O=SignalOutcomes,X=SignalOutliers;
const owner='Alex North',name='Rep 1';
const stat=(week,rep=name,a=2,o=10,coach=owner)=>({week,rep,coach,a,o,w:2,j:5});
const dates=['2026-11-01','2026-11-08','2026-11-15'];
const coached={date:'2026-11-10',week:dates[1],coach:owner,rep:name,raw:'A. North',search:'qualtrics call search'};
const stats=[...dates.map((d,i)=>stat(d,name,[3,1,8][i])),...dates.map((d,i)=>stat(d,'Rep 2',[2,4,3][i],10)),stat(dates[2],'Rep 3',5,10)];
test('rep links retain numeric suffixes, collapse same-week sessions and exclude missing and transferred peers',()=>{
 const index=O.index([...stats,stat(dates[0],'Rep 3',1,10,'Other')]);
 const events=[coached,{...coached,date:'2026-11-12'},{...coached,rep:'Rep 3'},{...coached,rep:'Unknown'}];
 const result=index.analyze(owner,events,'Cash',()=>true);
 assert.deepEqual([result.records,result.unmatched,result.anchors,result.pending,result.measured,result.improved],[4,1,2,1,1,1]);
 assert.deepEqual([result.examples[0].count,result.examples[0].peerCount],[2,1]);
 assert.equal(result.before,.3);assert.equal(result.after,.8);assert.equal(result.change,.5);assert.equal(result.success,1);
 assert.ok(Math.abs(result.difference-.4)<1e-7);
 assert.equal(index.analyze(owner,events,'Wipers',()=>true).change,0);
 assert.equal(O.pool([result,result]).measured,2);assert.equal(O.pool([result,result]).change,result.change);
});
test('partial Excel packs still yield valid Cash or Wipers without counting malformed dates and totals',async()=>{
 const keys=['Date','Associate Name','Job Coach','Consumer Appointments','Consumer Opportunities','Wiper Count','Wiper Jobs'];
 const rows=[null,'bad title',keys,['2026-11-01T01:00:00Z','Rep 1','Alex North',3,10,2,5],['2026-11-35','Rep 1','Alex North',14,15,2,5],
 ['Week ending 11/7/2026','Rep 2','Alex North',null,10,3,5],['20261101','Rep 3','Alex North','4,','1,000','',''],['2026-11-01','Total','Alex North',4,10,1,5]];
 const src=await S.collect('weeklyRetail',{payload:{sheets:{Bad:[[0]],Good:rows}}});
 assert.equal(src.valid,2);assert.equal(src.stats[0].week,'2026-11-01');
 assert.equal(E.statsFor(src.stats).Cash,.3);
 assert.equal(E.statsFor(src.stats).Wipers,.5);
 assert.equal(src.info.missingDate,1);
});
test('matching respects email, distinct numeric owners, fuzzy threshold, labels and manual overrides',()=>{
 const get=E.directory(['Jordan White','Casey Porter','Sam Lee','Susan Lee','Test Coach 1','Test Coach 2'],new Map([['sam@example.invalid',new Set(['Sam Lee'])]]));
 assert.equal(get('S. Lee','sam@example.invalid').name,'Sam Lee');
 assert.equal(get('S. Lee').how,'Review');
 assert.equal(get('Test Coach 2').name,'Test Coach 2');
 assert.equal(get('Jordan Whitte').name,'Jordan White');
 assert.ok(get('Jordan Whitte').score>=90);assert.equal(get('Jordan Wht').name,'');
 const usage={periods:[{users:[{name:'S Lee',email:'s@example.invalid'}]}]};
 assert.equal(E.link(usage,{owners:['Sam Lee','Susan Lee']},{'s@example.invalid':'Susan Lee'}).get('s@example.invalid').how,'Manual');
});
test('period summaries separate aligned dates from overall fallback and do not multiply matching session counts',()=>{
 const source={stats,events:[{...coached,date:'2026-11-15',search:'another topic'},coached],coaches:[owner],owners:[owner],lane:'retail'};
 const period={id:'ok',users:[{name:owner,email:'alex@example.invalid'}],start:dates[1],end:'2026-11-14'};
 const usage={periods:[period,{...period,id:'missing',start:'',end:''}],afterId:'ok'};
 M.configure({retail:'auto',include:'qualtrics',window:'all'},false);M.refresh(source,usage,'Cash',false);
 const email=period.users[0].email;
 assert.equal(M.referenceAll,false);assert.equal(M.maps.ok[email].Cash,.25);assert.equal(M.maps.ok[email].hits,1);assert.equal(M.maps.ok[email].session.sessions,2);
 usage.afterId='missing';M.refresh(source,usage,'Cash',false);
 assert.equal(M.fallback,true);assert.equal(M.maps.missing[email].den,0);
 assert.equal(M.maps.ok[email].Cash,.25);
 M.configure({include:'',window:'range',from:'2026-11-10',to:'2026-11-10'},false);M.refresh(source,usage,'Cash',false);
 assert.equal(M.maps.ok[email].session.sessions,1);assert.equal(M.maps.ok[email].session.hits,1);
 M.configure({retail:'aligned',window:'all',include:'another topic'},false);M.refresh(source,usage,'Cash',false);
 assert.equal(M.referenceAll,false);assert.equal(M.maps.ok[email].hits,0);
 assert.equal(M.maps.ok[email].session.hits,1);
});
test('page differences exclude self and thin samples, high and low calls use measured peers',()=>{
 const people=[0,19,20,21,21,22,22,23,79,null].map((calls,i)=>({id:String(i),name:'Coach '+i,a:{calls}}));
 const details=people.map(({id})=>({email:id,page:id==='0'?'Rare':'Popular',count:id==='9'?3:30}));
 const visits=X.namedVisits({details},()=>true),mix=X.analyze(people,visits,'mix');
 assert.equal(mix.results.length,9);assert.equal(mix.results[0].id,'0');assert.equal(mix.results[0].flag,'Different');
 assert.equal(mix.details(mix.results[0]).find(r=>r.name==='Rare').other,0);
 assert.deepEqual(X.topPages(visits,['1','2']),[['Popular',60]]);
 const tied=X.analyze(people.map((r,i)=>({...r,a:{calls:i===1?99:10}})),visits,'calls');
 assert.equal(tied.results[0].flag,'High');assert.equal(tied.results.filter(x=>x.flag).length,1);
 const calls=X.analyze(people,visits,'calls');
 assert.equal(calls.results.length,9);assert.deepEqual(calls.results.filter(x=>x.flag).map(x=>x.flag),['High','Low']);
});
