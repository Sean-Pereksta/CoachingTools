'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const {fixture, observation, cutoff, shift} = require('./weekly-review-fixture.js');
const Model = require('../weekly-review-model.js');
const Emails = require('../weekly-review-emails.js');

test('five-week standings, historical carryover and every subtotal reconcile', () => {
  const model = Model.build(fixture());
  const columns = c => [c.coach, c.status, c.onTime, c.due, c.late, c.open, c.overdueReps, c.overdueNeeds, c.oldestDays || 0];
  assert.deepEqual(model.coaches.map(columns), [
    ['Dana Ortiz', 'Behind', 10, 16, 3, 3, 2, 4, 36],
    ['Taylor Brooks', 'Behind', 16, 23, 3, 4, 4, 4, 21],
    ['Cameron Mills', 'Needs a check', 12, 15, 2, 1, 1, 1, 10],
    ['Chris Ellis', 'Caught up', 11, 12, 1, 0, 0, 0, 0]
  ]);
  const total = model.totals;
  assert.deepEqual([total.onTime,total.due,total.open,total.olderOpen,total.overdueReps,total.overdueNeeds],
    [49,66,8,1,7,9]);
  for (const c of model.coaches) for (const key of ['weekly','categories','topics']) {
    for (const count of ['onTime','due','late','open']) {
      assert.equal(c[key].reduce((sum,row) => sum + row[count], 0), c[count], c.coach + ' ' + key + ' ' + count);
    }
  }
  const historical = Model.build({...fixture(), week:'2026-11-14', cutoff:'2026-11-14'});
  assert.ok(historical.needs.every(n => !n.coachedDate || n.coachedDate <= '2026-11-14'));
});

test('first report shows open work before the seven-day deadline, without inventing a history', () => {
  const coach='Taylor Brooks';
  const current=(rep,topic,edits)=>observation(rep,coach,topic,cutoff,edits);
  const rows=[current('Jo Bell','caller'),current('Jo Bell','caller',{ruleId:'alias'}),
    current('Jo Bell','next'),current('Kai Chen','caller',{numerator:0,result:0}),
    current('No Sample','caller',{denominator:0}),current('At Goal','next',{result:100,numerator:12})];
  const first=Model.build({week:cutoff,observations:rows});
  const [team]=first.coaches;
  assert.equal(team.status,'First report');
  assert.equal(team.lastSavedWeek,'');
  assert.equal(team.due,0);
  assert.equal(team.overdueNeeds,0);
  assert.deepEqual(team.weeklyNeed,{reps:2,needs:3,urgentReps:0});
  const leadership=Emails.executive(first), personal=Emails.coach(first,coach);
  for (const report of [leadership,personal]) for(const content of [report.text,report.html]){
    assert.match(content,/2 reps · 3 needs/);
    assert.doesNotMatch(content,/caught up|no needs due|No reps require action/i);
  }
  assert.match(leadership.text,/First report/);
  assert.match(leadership.text,/Start with Jo Bell/);
  const sheet=Emails.workbookRows(first);
  assert.equal(sheet['Coach standings'][0]['Needs this week'],3);
  assert.equal(sheet['Full queue'].filter(row=>row['Needs coaching this week']==='Yes').length,3);
  const quiet=Model.build({week:cutoff,observations:[rows.at(-1)]});
  assert.doesNotMatch(Emails.executive(quiet).text,/caught up/i);
  assert.equal(quiet.coaches[0].weeklyNeed.reps,0);
});

test('history belongs to the earlier coach in scope, not the current owner of a transfer', () => {
  const old=shift(cutoff,-7);
  const atGoal=(name,coach,day,extra={})=>observation(name,coach,'caller',day,{result:100,numerator:12,...extra});
  const rows=[atGoal('Jo Bell','Former',old),atGoal('Jo Bell','New',cutoff),atGoal('Avery Cole','Former',cutoff),
    atGoal('Nell Diaz','New',old,{denominator:0}),atGoal('Nell Diaz','New',old,{legacy:true}),
    atGoal('Nell Diaz','New',shift(cutoff,7)),atGoal('Sam Jones','New',old,{team:'Referral'})];
  const m=Model.build({week:cutoff,observations:rows,scope:{team:'Retail'}});
  const prior=m.coaches.find(c=>c.coach==='Former'), fresh=m.coaches.find(c=>c.coach==='New');
  assert.deepEqual([prior.status,prior.lastSavedWeek],['Caught up',old]);
  assert.deepEqual([fresh.status,fresh.lastSavedWeek],['First report','']);
  const executive=Emails.executive(m);
  assert.match(executive.text,/Former · Caught up · Last saved Dec 5/);
  assert.match(executive.text,/New · First report/);
  assert.match(executive.subject,/1 caught up/);
  const freshOnly=Model.build({week:cutoff,observations:rows,scope:{team:'Retail',coach:'New'}});
  assert.doesNotMatch(Emails.executive(freshOnly).text,/caught up/i);
  const assigned=Model.build({week:cutoff,observations:[rows[0],observation('Avery Cole','Former','next',cutoff)]});
  assert.equal(assigned.coaches[0].status,'Coaching needed');
  assert.equal(assigned.coaches[0].weeklyNeed.reps,1);
});

test('same-behavior alias, repeats, gaps, 0/12 and distinct verified concerns', () => {
  const make = (topic, week, edits) => observation('River Cole','Rory Lake',topic,week,edits);
  const original = make('caller', shift(cutoff,-14), {dueDate:shift(cutoff,-7)});
  const observations = [original, {...original,ruleId:'alias'}, make('caller',cutoff, {numerator:0,result:0}),
    make('next',cutoff), make('coverage',cutoff,{denominator:0,numerator:0,result:null,gap:'No eligible calls'}),
    make('summary',cutoff,{gap:'Source sheet omitted',denominator:null,numerator:null,result:null})];
  const model = Model.build({week:cutoff,cutoff,observations,settings:{dueDays:7,repeatThreshold:2}});
  assert.equal(model.queue.length,1);
  const row = model.queue[0], caller = row.cells.find(c => c.behaviorId === 'caller');
  assert.equal(row.measured,2);
  assert.equal(row.below,2);
  assert.equal(caller.measured,true);
  assert.equal(caller.result,0);
  assert.equal(row.action,'Act today');
  assert.match(JSON.stringify(row.signals),/corrective/i);
  assert.match(JSON.stringify(row.signals),/general/i);
  assert.equal(model.needs.filter(n=>n.behaviorId==='caller').length,1);
  assert.equal(model.filter({multiple:true}).length,1);
  assert.ok(model.history(row.repId,'caller').some(h=>h.week===shift(cutoff,-7) && h.gap));
  for (const c of row.cells.filter(c=>['coverage','summary'].includes(c.behaviorId))) {
    assert.equal(c.action,'Check data');
    assert.equal(c.measured,false);
  }
});

test('a zero denominator never hides older carryover, and an uncertain topic cannot close it', () => {
  const old = observation('Drew Knox','Cory Lane','next',shift(cutoff,-49),{dueDate:shift(cutoff,-42)});
  const base = {week:cutoff,cutoff,observations:[old], roster:[
    {repId:old.repId,repName:old.repName,coach:'Cory Lane',team:'Retail'}]};
  const model = Model.build(base), [coach] = model.coaches;
  assert.equal(coach.due,0);
  assert.equal(coach.olderOpen,1);
  assert.equal(coach.oldestDays,42);
  assert.match(Emails.executive(model).text,/No needs due/i);
  const event = {id:'untagged',type:'coaching',repId:old.repId,date:shift(cutoff,-41),topicVerified:false};
  const uncertain = Model.build({...base,events:[event]});
  assert.equal(uncertain.needs[0].coachedDate || null,null);
  assert.match(JSON.stringify(uncertain.queue),/topic unverified/i);
  const unavailable = Model.build({...base,observations:[{...old,historyAvailable:false}]});
  assert.equal(unavailable.coaches[0].overdueNeeds,0);
  assert.match(JSON.stringify(unavailable.queue),/coaching history unavailable/i);
});

test('a transferred follow-up keeps its date through an incomplete week', () => {
  const prior = observation('Sage Cole','Dana Ortiz','caller',shift(cutoff,-7),{dueDate:shift(cutoff,-4)});
  const current = {...prior,week:cutoff,coach:'Taylor Brooks',result:null,numerator:null,denominator:null,gap:'Caller Name column missing'};
  const event = {id:'sage-plan',type:'coaching',topicVerified:true,repId:prior.repId,behaviorId:prior.behaviorId,
    date:shift(cutoff,-5),nextCheck:shift(cutoff,3)};
  const model = Model.build({week:cutoff,cutoff,observations:[prior,current],events:[event]});
  const [row] = model.queue;
  assert.equal(row.coach,'Taylor Brooks');
  assert.equal(row.primary.action,'Check data');
  assert.equal(row.primary.nextCheck,event.nextCheck);
  assert.equal(model.needs[0].coachedDate,event.date);
  const regained = Model.build({week:cutoff,cutoff,observations:[prior,{...current,result:90,numerator:9,denominator:10,gap:''}],events:[event]});
  assert.match(regained.queue[0].action,/Recognize progress|Monitor/);
  assert.equal(regained.queue[0].primary.nextCheck,event.nextCheck);
});

test('rule pulls include all reps, keep aliases distinct and verify only rule-specific coaching', () => {
  const data = fixture(), model = Model.build(data);
  const rows = model.ruleDetails.filter(row=>row.coach==='Taylor Brooks');
  const forPair = (rep,id) => rows.find(row=>row.repName===rep && row.ruleId===id);
  const wipers = rows.filter(row=>row.ruleId==='rule-wiper');
  assert.deepEqual(wipers.map(row=>row.repName).sort(),['Jo Bell','Kai Chen','Morgan Reed','Nell Diaz']);
  const verified = forPair('Kai Chen','rule-wiper');
  assert.equal(verified.status,'Verified coaching');
  assert.ok(verified.matchedDate);
  assert.ok(verified.matchedEvidence.some(item=>item.matchedTerms.includes('replacement wipers')));
  assert.equal(forPair('Kai Chen','rule-wiper-blades').status,'No matching coaching');
  assert.equal(forPair('Nell Diaz','rule-wiper-blades').status,'Topic unverified');
  assert.equal(forPair('Morgan Reed','rule-wiper').status,'No matching coaching');
  const older = forPair('Morgan Reed','rule-wiper-blades');
  assert.equal(older.status,'No matching coaching');
  assert.equal(older.matchedEvidence.length,0);
  assert.deepEqual(older.priorMatchedEvidence.map(e=>e.date),['2026-11-07']);
  assert.equal(rows.length,new Set(rows.map(r=>JSON.stringify([r.repId,r.ruleId]))).size);
  assert.ok(!forPair('Avery Cole','rule-wiper'),'a rule that did not pull this rep must stay out of the chart');
  assert.ok(forPair('Nell Diaz','rule-wiper-blades').requirements.some(item=>item.includes('blade replacement')));
  const partial = structuredClone(data);
  const pull = partial.observations.find(o=>o.week===cutoff && o.repName==='Jo Bell' && o.behaviorId==='wiper');
  pull.historyAvailable = false;
  pull.ruleEvidence.forEach(rule=>{rule.historyAvailable=false;});
  assert.equal(Model.build(partial).ruleDetails.find(r=>r.repName==='Jo Bell' && r.ruleId==='rule-wiper').status,'Coaching history unavailable');
  const coach = Emails.coach(model,'Taylor Brooks'), executive = Emails.executive(model);
  const chartStart = coach.text.indexOf('This week by rule');
  assert.ok(chartStart>0);
  const chart = coach.text.slice(chartStart);
  for (const name of ['Kai Chen','Nell Diaz','Jo Bell','Morgan Reed','Arlo Singh']) assert.ok(chart.includes(name),name);
  for (const phrase of ['replacement wipers','blade replacement']) assert.equal(chart.split(phrase).length,2);
  assert.match(chart,/Recently coached: Morgan Reed .*Nov 7/);
  assert.match(chart,/Verify coaching history: Nell Diaz/);
  assert.match(chart,/Average improvement:/);
  assert.match(executive.text,/Coaching coverage by behavior/);
  assert.doesNotMatch(executive.text,/This week by rule|replacement wipers|blade replacement/i);
  for (const report of [coach,executive]) for (const content of [report.text,report.html]) {
    assert.match(content,/Average improvement after coaching/);
    assert.doesNotMatch(content,/2026-09-30|Pull evidence:|Rule version |Retail Weekly|Documented Coaching \/ Practice|Zero pulls among/);
  }
  assert.doesNotMatch(coach.text,/Nico Hall/);
  const sheet = Emails.workbookRows(model,'Taylor Brooks')['Rule detail'];
  assert.equal(sheet.length,rows.length);
  const prior=sheet.find(r=>r.Representative==='Morgan Reed'&&r['Rule ID']==='rule-wiper-blades');
  assert.equal(prior['Recent coaching date'],'2026-11-07');
  assert.equal(prior['Coaching status'],'No matching coaching');
  assert.match(prior['Earlier matching coaching before flag'],/2026-11-07/);
  for (const phrase of ['replacement wipers','blade replacement','Nell Diaz','Kai Chen','Topic unverified'])
    assert.ok(JSON.stringify(sheet).includes(phrase));
  const quiet = model.ruleCatalog.filter(rule=>rule.coach==='Chris Ellis');
  assert.ok(quiet.length>=3 && quiet.every(rule=>rule.assessed>0 && rule.pulled===0 && rule.unknown===0));
  const incomplete = {...pull,ruleEvidence:[{...pull.ruleEvidence[0],pulled:null}]};
  const incompleteModel = Model.build({week:cutoff,cutoff,observations:[incomplete]});
  assert.equal(incompleteModel.ruleDetails.length,0);
  assert.deepEqual(incompleteModel.ruleCatalog.map(r=>[r.assessed,r.pulled,r.unknown]),[[0,0,1]]);
  assert.equal(Emails.workbookRows(incompleteModel,'Taylor Brooks')['Rule coverage'].length,1);
});

test('a busy rule keeps every eligible name and only one phrase list, even with stale focus picks', () => {
  const source = fixture().observations.find(o=>o.week===cutoff && o.behaviorId==='caller' && o.ruleEvidence?.[0]?.pulled);
  assert.ok(source);
  const observations = Array.from({length:20},(_,i)=>({...source,repName:'Person '+(100+i),repId:'p'+i}));
  observations.push({...source,repName:'No sample',repId:'missing',result:null,denominator:0,numerator:0});
  const model = Model.build({week:cutoff,cutoff,observations});
  const report = Emails.coach(model,source.coach,{focus:[{repId:'missing',behaviorId:source.behaviorId}]});
  for (const content of [report.text,report.html]) {
    assert.doesNotMatch(content,/No sample|Pull evidence:/);
    for (const row of observations.slice(0,20)) assert.ok(content.includes(row.repName),row.repName);
    assert.equal(content.split('use the customer’s name').length,2);
  }
});

test('real coach and executive EML writers emit the expected audience, wording and ranking', () => {
  const model = Model.build(fixture());
  const coach = Emails.coach(model,'Taylor Brooks');
  const executive = Emails.executive(model);
  assert.match(coach.text,/Taylor Brooks/);
  assert.match(coach.text,/Wiper Offer/);
  assert.match(coach.text,/4 people need action today · 3 highlighted · 1 more/);
  const quiet = Emails.coach(model,'Chris Ellis');
  assert.match(quiet.text,/No reps require action today/i);
  assert.match(quiet.text,/Next scheduled check/i);
  assert.doesNotMatch(quiet.text,/This week by rule|Who to coach first/);
  assert.match(quiet.text,/\+12\.5 pp across 9 comparisons/);
  assert.match(coach.text,/\+10\.7 pp across 14 comparisons/);
  assert.match(executive.text,/\+11\.9 pp across 45 comparisons/);
  assert.doesNotMatch(coach.text,/Nico Hall|Lena Pike|Jules Hart/);
  const names = model.coaches.map(c=>c.coach);
  assert.deepEqual([...names].sort((a,b)=>executive.text.indexOf(a)-executive.text.indexOf(b)),names);
  for (const name of names) assert.ok(executive.text.indexOf(name)!==executive.text.lastIndexOf(name), name+' needs its own breakdown');
  assert.match(executive.text,/36 days?/i);
  assert.match(executive.subject,/2 behind/i);
  const sheets = Emails.workbookRows(model,'Taylor Brooks');
  for (const [,rows] of Object.entries(sheets)) assert.ok(Array.isArray(rows));
  const contents = JSON.stringify(sheets);
  for (const name of ['Morgan Reed','Jo Bell','Arlo Singh','Nell Diaz']) assert.ok(contents.includes(name));
  assert.doesNotMatch(contents,/Nico Hall|Jules Hart/);
  assert.equal(sheets['Coaching improvement'].length,14);
  assert.ok(sheets['Coaching improvement'].every(row=>row.Coach==='Taylor Brooks' && row.Unit==='pp'));
  const [standing] = sheets['Coach standings'];
  assert.deepEqual([standing['Reps needing coaching this week'],standing['Needs this week'],standing['Urgent reps this week']],[5,5,4]);
  assert.deepEqual(model.totals.weeklyNeed,{reps:8,needs:10,urgentReps:7});
  assert.equal(standing['Last saved week'],'2026-12-05');
  assert.deepEqual([standing['Reps coached %'],standing['Recent coaching %'],standing['Flags to verify']],[60,33.3,1]);
  assert.deepEqual([standing['Completed %'],standing['On time %'],standing['Rate comparisons']],[82.6,70,14]);
  assert.equal(sheets['Recent coaching'].length,5);
  assert.equal(sheets['Recent coaching'].filter(r=>r['Recent status']==='Partially coached').length,3);
  for (const content of [coach.text,coach.html,executive.text,executive.html]) {
    assert.ok(content.includes('60% (3/5)'));
    assert.ok(content.includes('33.3% (3/9)'));
    assert.ok(content.includes('1 flag to verify'));
  }
  assert.ok(executive.text.includes('82.6% (19/23)'));
  assert.ok(executive.text.includes('18.8% (3/16)'));
  assert.ok(executive.text.includes('37.5% (3/8)'));
  const cases = [['coach-taylor-brooks',coach],['executive-coach-standings',executive],['coach-chris-ellis',Emails.coach(model,'Chris Ellis')]];
  for (const [name,report] of cases) {
    assert.ok(report.html.length>300 && report.text.length>100);
    const message = Emails.eml(report,{time:'2026-12-12T18:00:00.000Z',suffix:'weekly-review-fixture'});
    assert.match(message,/^Subject: /m);
    assert.match(message,/Content-Type: (multipart\/alternative|text\/html)/i);
    const bodies = [...message.matchAll(/Content-Type: text\/(plain|html);[^\r\n]+\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n\r\n--/g)];
    assert.deepEqual(bodies.map(part=>part[1]),['plain','html']);
    for (const [,format,body] of bodies) assert.equal(Buffer.from(body,'base64').toString('utf8').replace(/\r\n/g,'\n'),format==='html'?report.html:report.text);
    const file = path.join(__dirname,'../samples',name+'.eml');
    if (process.env.WRITE_WEEKLY_EMAIL_SAMPLES==='1') fs.writeFileSync(file,message);
    else assert.equal(fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n'),message.replace(/\r\n/g,'\n'),name+' sample differs from the actual export');
  }
});

test('offline coach ZIP contains the full team workbook and its real MIME email', async () => {
  const JSZip = require('../../../../vendor/jszip.min.js');
  const XLSX = require('../../../../vendor/xlsx.full.min.js');
  const model = Model.build(fixture()), report = Emails.coach(model,'Taylor Brooks');
  const bundle = await Emails.zip([report],{model,JSZip,XLSX});
  const zip = await JSZip.loadAsync(await bundle.arrayBuffer());
  assert.match(await zip.file(report.filename).async('text'),/Content-Type: multipart\/alternative/i);
  const [spreadsheet] = zip.file(/\.xlsx$/);
  const book = XLSX.read(await spreadsheet.async('uint8array'),{type:'array'});
  assert.equal(XLSX.utils.sheet_to_json(book.Sheets['Coaching improvement']).length,14);
  const rows = book.SheetNames.flatMap(name=>XLSX.utils.sheet_to_json(book.Sheets[name]));
  const contents = JSON.stringify(rows);
  for (const rep of ['Morgan Reed','Jo Bell','Arlo Singh','Nell Diaz']) assert.ok(contents.includes(rep));
  assert.doesNotMatch(contents,/Nico Hall|Jules Hart/);
});
