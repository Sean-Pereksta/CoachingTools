'use strict';

// Run with a browser-compatible IndexedDB implementation installed for Node.
require('fake-indexeddb/auto');
const assert = require('node:assert/strict');
const test = require('node:test');
const {fixture, observation, cutoff, shift} = require('./weekly-review-fixture.js');
const Archive = require('../weekly-review-archive.js');
const Model = require('../weekly-review-model.js');
const Emails = require('../weekly-review-emails.js');

test('overlapping coach and org handoffs converge and corrected versions remain readable', async () => {
  const coach = 'Dana Ortiz', scope = {team:'Retail',coach};
  const date = shift(cutoff,-7);
  const original = observation('Nico Hall',coach,'wiper',date,{dueDate:shift(cutoff,-3)});
  const report = {week:date,scope,observations:[original],emails:[{
    audience:'coach',coach,subject:'First weekly review',text:'Nico will practice Wiper Offer.',html:'<p>Nico will practice Wiper Offer.</p>'
  }]};
  const initial = await Archive.exportBackup();
  assert.equal((await Archive.saveWeek(report)).status,'added');
  assert.equal((await Archive.saveWeek(report)).status,'duplicate');
  const first = await Archive.exportBackup();
  assert.equal((await Archive.listRevisions(date,scope)).length,1);
  const corrected = {...report,observations:[{...original,numerator:8,result:100*8/12}]};
  assert.equal((await Archive.saveWeek(corrected)).status,'revised');
  const correction = await Archive.exportBackup();
  assert.equal((await Archive.listRevisions(date,scope)).length,2);
  await Archive.restoreBackup(first);
  const conflicts = await Archive.previewMerge(correction);
  assert.ok(conflicts.conflicts>0);
  await Archive.mergeBackup(correction,{conflicts:'keep-local'});
  assert.equal((await Archive.getWeek(date,scope)).observations[0].numerator,9);
  await Archive.mergeBackup(correction,{conflicts:'use-incoming'});
  assert.equal((await Archive.getWeek(date,scope)).observations[0].numerator,8);
  const revised = await Archive.listRevisions(date,scope);
  assert.ok(revised.length>=2);
  assert.ok((await Archive.getWeek(date,scope,revised[revised.length-1].revision)).emails[0].text.includes('Wiper Offer'));
  const org = {...corrected,scope:{team:'Retail'},observations:[...corrected.observations,observation('Mia Kirk','Taylor Brooks','caller',date)]};
  await Archive.saveWeek(org);
  const overlaps = await Archive.listObservations({week:date});
  assert.equal(overlaps.filter(item=>item.repId===original.repId && item.behaviorId==='wiper').length,1);
  const events = ['email-exported','sent','coaching','followup'].map((type,i)=>({
    id:type+'-1',type,date:shift(date,i+1),repId:original.repId,behaviorId:'wiper',
    topicVerified:true,practice:'Offer once before closing.',nextCheck:shift(cutoff,7)
  }));
  for (const event of events) {await Archive.recordEvent(event);await Archive.recordEvent(event);}
  const history = await Archive.history(original.repId);
  assert.equal(history.events.length,4);
  assert.deepEqual(new Set(history.events.map(e=>e.type)),new Set(events.map(e=>e.type)));
  const expected = await Archive.exportBackup();
  await Archive.restoreBackup(initial);
  const added = await Archive.previewMerge(expected);
  assert.ok(added.additions>0);
  await Archive.mergeBackup(expected,{conflicts:'keep-local'});
  assert.equal((await Archive.previewMerge(expected)).conflicts,0);
  assert.equal((await Archive.listEvents({repId:original.repId})).length,4);
  const transfer = Model.build({week:cutoff,cutoff,observations:await Archive.listObservations(),
    events:[],roster:[{repId:original.repId,repName:original.repName,team:'Retail',coach:'Taylor Brooks'}]});
  const need = transfer.needs.find(n=>n.repId===original.repId);
  assert.equal(need.historicalCoach,coach);
  assert.equal(need.coach,'Taylor Brooks');
  assert.equal(need.dueDate,original.dueDate);
});

test('the restored week preserves the compact coaching email and the source criteria for every pull', async () => {
  const data = fixture(), original = Model.build(data), coach = 'Taylor Brooks', scope = {team:'Retail',coach};
  const report = Emails.coach(original,coach), evidence = data.observations.filter(o=>o.coach===coach);
  const group = new Set(evidence.map(o=>o.repId));
  for (const week of [...new Set(evidence.map(o=>o.week))].sort()) {
    await Archive.saveWeek({week,scope,observations:evidence.filter(o=>o.week===week),
      events:data.events.filter(e=>group.has(e.repId) && e.date>shift(week,-7) && e.date<=week),
      emails:week===cutoff?[report]:[]});
  }
  const backup = await Archive.exportBackup();
  await Archive.restoreBackup(backup);
  const archived = await Archive.getWeek(cutoff,scope);
  assert.equal(archived.emails[0].text,report.text);
  const match = archived.observations.find(o=>o.repName==='Kai Chen' && o.behaviorId==='wiper');
  assert.ok(match.ruleEvidence.find(r=>r.ruleId==='rule-wiper-blades').requirements.some(item=>item.includes('blade replacement')));
  const reread = Model.build({week:cutoff,cutoff,scope,observations:await Archive.listObservations({coach}),
    events:await Archive.listEvents({through:cutoff})});
  const aliasStates = m=>m.ruleDetails.filter(r=>r.repName==='Kai Chen' && r.behaviorId==='wiper')
    .map(r=>[r.ruleId,r.status,r.matchedDate]).sort();
  assert.deepEqual(aliasStates(reread),aliasStates(original));
  const prior = reread.ruleDetails.find(r=>r.repName==='Morgan Reed' && r.ruleId==='rule-wiper-blades');
  assert.deepEqual(prior.priorMatchedEvidence.map(e=>e.date),['2026-11-07']);
  assert.match(archived.emails[0].text,/This week by rule/i);
  assert.match(archived.emails[0].text,/Average improvement after coaching/i);
  assert.doesNotMatch(archived.emails[0].text,/Pull evidence:|Rule version |Retail Weekly \/ Call Behaviors/i);
});

test('prior concerns combine saved weeks and dated appearances once per week without changing coaching or deadlines', async () => {
  const repName = 'Devon Rose', repId = 'stable:devon', coach = 'Morgan Park';
  const row = (days,more={}) => observation(repName,coach,'caller',shift(cutoff,days),{
    repId,ruleId:'caller',ruleEvidence:[{ruleId:'caller',pulled:true,canVerify:true,criteria:[],requirements:[]}],...more
  });
  const scope = {team:'Retail',coach};
  for (const original of [row(-7),row(-14),row(-35,{denominator:0}),row(-42,{ruleEvidence:[{ruleId:'caller',pulled:false}]})]) {
    await Archive.saveWeek({week:original.week,scope,observations:[original]});
  }
  const earlier = row(-21,{legacy:true,priorFlag:true,ruleEvidence:[],measured:false,denominator:null});
  await Archive.importLegacy([earlier]);
  const observations = [...await Archive.listObservations({repId}),row(0)];
  const before = Model.build({week:cutoff,scope,observations});
  const appearance = (days,overrides={}) => ({reportDate:shift(cutoff,days),repKey:'devon rose',repName,ruleId:'caller',...overrides});
  const input = {week:cutoff,scope,observations,priorConcerns:[
    appearance(-7),appearance(-8),appearance(-21),appearance(-28,{repKey:'stable:unknown|old coach|devon rose'}),
    appearance(-28,{repKey:'rose devon',repName:'Rose, Devon'}),
    appearance(-49,{ruleId:'other'}),appearance(-2),appearance(0),appearance(7),appearance(-56,{reportDate:'invalid'})
  ],legacyAppearances:[{repName,count:8}]};
  const after = Model.build(input);
  const rule = after.ruleDetails.find(r=>r.ruleId==='caller');
  assert.equal(rule.priorConcernCount,4);
  assert.deepEqual(rule.priorConcernWeeks,[-7,-14,-21,-28].map(d=>shift(cutoff,d)));
  assert.equal(after.queue[0].priorConcernCount,5);
  assert.equal(after.queue[0].legacyConcernCount,8);
  assert.equal(rule.legacyConcernCount,undefined);
  assert.deepEqual(after.needs,before.needs);
  assert.deepEqual(after.totals.recent,before.totals.recent);
  assert.equal(after.queue[0].weeklyNeeds,before.queue[0].weeklyNeeds);
  assert.equal(Model.build({...input,priorConcerns:input.priorConcerns.slice().reverse()}).ruleDetails[0].priorConcernCount,4);
});

test('name-only concerns stay separate when employee identities conflict, even across coach scopes', () => {
  const repName = 'Devon Rose', coach = 'Morgan Park';
  const row = (id,owner) => observation(repName,owner,'caller',cutoff,{repId:id,ruleId:'caller',pulled:true});
  const input = {week:cutoff,scope:{coach},observations:[row('stable:a',coach),row('stable:b','Another Coach')],
    priorConcerns:[{repName,repKey:'devon rose',ruleId:'caller',reportDate:shift(cutoff,-7)},
      {repName,repKey:'stable:a',ruleId:'caller',reportDate:shift(cutoff,-14)},
      {repName,repKey:'stable:b',ruleId:'caller',reportDate:shift(cutoff,-21)}],
    legacyAppearances:[{repName,count:4}]};
  const result = Model.build(input);
  assert.equal(result.ruleDetails.length,1);
  assert.deepEqual(result.ruleDetails[0].priorConcernWeeks,[shift(cutoff,-14)]);
  assert.equal(result.queue[0].legacyConcernCount,undefined);
  const onlyNames = Model.build({...input,observations:[row('stable:a',coach)],priorConcerns:[]});
  assert.equal(onlyNames.queue[0].legacyConcernCount,4);
  assert.equal(onlyNames.queue[0].priorConcernCount,0);
  assert.equal(onlyNames.ruleDetails[0].priorConcernCount,0);
  assert.equal(onlyNames.coaches[0].status,'First report');
});

test('Save to History indexes only active rule flags and preserves the original and backups', async ()=>{
  const initial=await Archive.exportBackup();
  try {
    const week='2026-12-23',scope={team:'Retail Team'},repId='stable:404';
    const row={week,repId,repName:'Riley Jones',coach:'Taylor',behaviorId:'wipers',
      ruleEvidence:[{ruleId:'offer',pulled:true,result:0,numerator:0,denominator:17},
        {ruleId:'accept',pulled:false},{ruleId:'unknown',pulled:null}]};
    const report={week,scope,observations:[row],ruleDetails:[{repId,repName:row.repName,ruleId:'offer'}]};
    await Archive.saveWeek(report);
    const backup=await Archive.exportBackup();
    const rows=async()=> (await Archive.reportHistory()).rows.filter(r=>r.repKey===repId);
    // Simulate the original store layout with a saved week but no Classic index.
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('qualtrics-weekly-review');
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
    const summary=(await Archive.listWeeks()).find(r=>r.week===week&&r.scope.team===scope.team);
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('state','readwrite');
      tx.objectStore('state').delete('history:'+summary.id);
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error);
    });
    db.close();
    assert.equal((await rows()).length,1);
    for(let i=0;i<2;i++)assert.equal((await Archive.saveToHistory(week,scope,1)).flags,1);
    assert.equal((await rows()).length,1);
    assert.equal((await rows())[0].currentValue,0);
    assert.equal((await rows())[0].denominator,17);
    assert.equal((await Archive.listRevisions(week,scope)).length,1);
    await Archive.saveWeek({...report,observations:[],ruleDetails:[]});
    await assert.rejects(Archive.saveToHistory(week,scope,1),/current revision/);
    assert.deepEqual(await rows(),[]);
    assert.equal((await Archive.getWeek(week,scope,1)).observations.length,1);
    await Archive.restoreBackup(backup);
    assert.equal((await rows()).length,1);
  } finally {await Archive.restoreBackup(initial);}
});
