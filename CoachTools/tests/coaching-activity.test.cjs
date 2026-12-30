'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const A=require('../apps/allstar/js/coaching-activity.js');
require('../apps/allstar/js/research-start.js');
const coaching=(Date,id,Coach='Jordan Lee',rep='Madison Gray',desc='Qualtrics')=>({Date,'Coaching ID':id,'Job Coach':Coach,'Associate Name':rep,Description:desc});
const check=(date,id,Corrective='Verbal',Coach='Lee, Jordan',rep='Gray, Madison')=>({'Incident Date':date,ID:id,Corrective,'Coach Assigned':Coach,'Associate Name':rep,'Incident':'Quality'});
const c=coaching('2026-09-29',1),d=check('2026-10-10',4,'FWW');
function data(events=[c],items=[d]){
 const sources={coaching:events,corrective:items};
 const fields=Object.fromEntries(Object.entries(sources).map(([k,rows])=>[k,A.fields(Object.keys(rows[0]||{}),k)]));
 return A.build(sources,fields);
}
const input={split:'2026-10-08',weeks:1,days:7};
test('per 100 uses totals and distinct events. A warning without sessions never has a rate',()=>{
 const records=[c,coaching('2026-10-02',2),coaching('2026-10-07',3),coaching('2026-10-08',4),coaching('2026-10-12',5),coaching('2026-10-15',6),coaching('2026-10-15',6)];
 const file=data(records,[check('2026-10-01',1,'WW'),check('2026-10-03',2,'No warning'),check('2026-10-09',3,'Verbal','Max Green'),d,d,check('2026-10-15',5,'None')]);
 const result=A.analyze(file,input);
 assert.equal(result.after.sessions,2);assert.equal(result.before.sessions,2);
 assert.equal(result.before.correctives,1);assert.equal(result.after.correctives,2);
 assert.equal(result.after.rate,100);assert.equal(result.before.rate,50);
 assert.equal(result.byCoach.find(r=>r.label==='Max Green').after.rate,null);
 assert.equal(result.byCoach.find(r=>r.label==='Jordan Lee').after.rate,50);
 assert.equal(result.pairs.find(r=>r.level==='Final').later,2);
 assert.equal(result.pairs.find(r=>r.level==='Final').prior,2);
 assert.equal(file.coaching.duplicates,1);assert.equal(file.corrective.duplicates,1);
 assert.equal(file.corrective.notWarnings,2);
 assert.equal(result.after.linked,1);
});
test('matching requires same coach and person. Same day and later events cannot count as prior sessions',()=>{
 const events=[coaching('2026-10-10',1),coaching('2026-10-11',2),coaching('2026-10-06',3,'Jamie Lee'),coaching('2026-10-09',4,'Jordan Lee','Different Person')];
 const result=A.analyze(data(events),input);
 assert.equal(result.after.linked,0);assert.equal(result.pairs[0].later,1);
 assert.equal(result.pairs[0].prior,0);
 assert.equal(A.analyze(data(events),{...input,linked:true}).after.correctives,0);
 assert.equal(A.analyze(data(events),{...input,terms:'wipers'}).after.rate,null);
 assert.equal(A.analyze(data(events),{...input,level:'Written'}).after.correctives,0);
});
test('missing data and unrecognized fields never count as measured zero',()=>{
 for(const file of [data([c],[]),data([c],[{Date:'2026-10-09','Coach Assigned':'Jordan Lee',Status:'Completed'}])]){
   const result=A.analyze(file,{...input,confirm:true});
   assert.equal(result.after.correctives,null);assert.equal(result.after.rate,null);
   assert.equal(result.weekly[0].correctives,null);assert.equal(result.weekly[1].rate,null);
 }
 assert.equal(A.when('2026-02-30'),null);assert.equal(A.when('12/5/26'),A.when('2026-12-05'));
});
test('an ambiguous first initial or staff ID never joins unrelated associates',()=>{
 const session=coaching('2026-10-09',1);
 const other=coaching('2026-10-08',2,'Jamie Lee');
 const flagged=check('2026-10-10',1,'WW','J Lee');
 assert.equal(A.analyze(data([session],[flagged]),input).after.linked,1);
 assert.equal(A.analyze(data([session,other],[flagged]),input).after.linked,0);
 assert.equal(A.analyze(data([session,other],[flagged]),{...input,links:{'j lee':'jordan lee'}}).after.linked,1);
 const same=data([{...session,'Employee ID':1},{...session,'Coaching ID':2,'Employee ID':2}],[d]);
 assert.equal(A.analyze(same,input).after.linked,0);
});
test('starter never pairs wiper count with an unrelated offers denominator',()=>{
 const exact=(headers,candidates)=>candidates.find(x=>headers.includes(x))||'';
 const get=headers=>AllStarQuick.metric('weeklyRetail',headers,'wipers',exact);
 assert.equal(get(['Wiper Count','Wipers Asked']),null);
 assert.equal(get(['Wiper Count','Wiper Jobs']).denominator,'Wiper Jobs');
 assert.equal(get(['Wipers Accepted','Wipers Asked']).denominator,'Wipers Asked');
});

test('follow-up counts a session once and uses warnings outside the selected end only when the whole window is observed',()=>{
 const session=[coaching('2026-10-08',1),coaching('2026-10-09',2),coaching('2026-10-12',3),coaching('2026-10-14',4)];
 const items=[check('2026-10-01',1,'None'),check('2026-10-08',2),check('2026-10-10',3,'Written','Different Coach'),check('2026-10-15',4),check('2026-10-16',5)];
 const results=A.analyze(data(session,items),input);
 assert.equal(results.after.sessions,4);assert.equal(results.after.eligible,2);
 assert.equal(results.after.followedSessions,2);assert.equal(results.after.followup,100);
 assert.equal(results.after.correctives,2); // later warnings are outside the selected period
 assert.equal(results.events.filter(e=>e.kind==='coaching')[1].nextCount,2);
 assert.equal(results.events.filter(e=>e.kind==='coaching')[0].nextDate,A.when('2026-10-15'));
 const incomplete=A.analyze(data(session,items),{...input,days:30,confirm:true});
 assert.equal(incomplete.after.eligible,0);assert.equal(incomplete.after.followup,null);
});
test('a warning on the same day, a transfer, another ID or a filtered warning cannot qualify',()=>{
 const records=[coaching('2026-10-09',1),coaching('2026-10-10',2,'Alex J')];
 const items=[check('2026-09-20',1,'None'),check('2026-10-09',2),check('2026-10-11',3,'WW','New Coach'),check('2026-10-14',4,'WW','Lee, Jordan','Another rep'),check('2026-11-11',5,'None')];
 const file=data(records,items),total=A.analyze(file,input);
 assert.equal(total.after.eligible,2);assert.equal(total.after.followup,0);
 const row=A.selectCoach(total,'jordan lee',file,false);
 assert.equal(row.after.eligible,1);assert.equal(row.after.sessions,1);
 assert.deepEqual(row.weekly,A.analyze(file,{...input,coach:'jordan lee'}).weekly);
 const data2=data(records,items.concat(check('2026-10-12',6,'Final')));
 assert.equal(A.analyze(data2,{...input,level:'Written'}).after.followup,0);
 assert.equal(A.analyze(data2,{...input,level:'Final'}).after.followup,50);
});
