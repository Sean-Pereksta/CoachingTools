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
