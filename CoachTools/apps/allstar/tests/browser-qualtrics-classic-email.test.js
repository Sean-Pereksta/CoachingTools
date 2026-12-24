'use strict';
// End-to-end example using fictional people, real CSV imports and the user-facing ZIP.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const JSZip = require('../../../vendor/jszip.min.js');

const coach='Taylor Brooks', week='2026-12-12';
const date = days => new Date(Date.parse(week+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);
// Rep, observed behavior %, prior and current three-week KPI means, coaching
// day relative to week end (if coached), and prior concern weeks.
const rules=[
  {
    title:'Scheduling Ask', metric:'cashAppointmentRate', label:'Cash Appointment Rate', goal:80, kpiGoal:45,
    guidance:'After quoting a cash price, <b>offer a specific appointment</b> and ask which time works best.',
    phrase:'scheduling ask', expected:['32.0%','44.0%','+6.0%'],
    people:[
      ['Nora Ellis',45,38,32,null,4],
      ['Ava Lane',75,34,50,-19,2],
      ['Jules Park',70,40,44,-12,1],
      ['Leon Reed',65,40,38,-9,2]
    ]
  },
  {
    title:'Wiper Offer', metric:'wiperRate', label:'Wiper Rate', goal:75, kpiGoal:30,
    guidance:'On eligible jobs, <b>offer new wipers</b> and explain why replacing worn blades helps protect the glass.',
    phrase:'wiper offer', expected:['18.0%','32.0%','+6.0%'],
    people:[
      ['Omar Finch',40,24,18,null,3],
      ['Kai Monroe',70,24,36,-17,1],
      ['Hana Kim',60,28,28,-10,1]
    ]
  },
  {
    title:'Confirm Next Steps', metric:'callQuality', label:'Call Quality', goal:90, kpiGoal:92,
    guidance:'Before ending the call, <b>confirm the next step</b> and tell the customer when to expect an update.',
    phrase:'confirm next steps', expected:['84.0%','94.0%','+5.0%'],
    people:[
      ['Miles Tate',55,90,84,null,2],
      ['Imani Ross',85,86,95,-18,2],
      ['Eli Grant',80,92,93,-11,1]
    ]
  }
];
// Each person has seven measured weeks. The final three have the chosen mean,
// and the preceding three have the prior mean. The earliest week is a control.
function sources() {
  const weekly=['Agent Name,Team,Coach,Date Column,Consumer Appointments,Consumer Opportunities,Wiper Rate'];
  const qa=['Agent Name,Team,Coach,Interaction Start Time,Score %'];
  const coaching=['Associate Name,Job Coach,Coached Date,Description'];
  const history=['Representative,RuleID,Rule,ReportDate,Coach,Team,CurrentValue'];
  const people=rules.flatMap((rule,group)=>rule.people.map(([name,score,prior,current,day,count])=>({name,group,score,prior,current,day,count})));
  people.push({name:'Sam Porter',count:0},{name:'Jo Bell',count:0});
  for(const {name,group,prior,current,day,count} of people) {
    for(const [i,offset] of [-42,-35,-28,-21,-14,-7,0].entries()) {
      const baseline=i<4 ? prior : current;
      const shift=[-4,-2,0,2,-2,0,2][i];
      const cash=(group===0?baseline:48)+shift, wipers=(group===1?baseline:34)+shift;
      const quality=(group===2?baseline:94)+shift;
      weekly.push([name,'Retail',coach,date(offset),cash/2,50,wipers+'%'].join(','));
      qa.push([name,'Retail',coach,date(offset),quality+'%'].join(','));
    }
    if(day)coaching.push([name,coach,date(day),'Reviewed two calls and practiced how to '+[
      'make a direct scheduling ask.','make a wiper offer.','confirm next steps.'
    ][group]].join(','));
    for(let n=1;n<=count;n++)history.push([name,rules[group].metric,rules[group].title,date(-7*n),coach,'Retail',name==='Nora Ellis'&&n===1?'17.5':''].join(','));
  }
  coaching.push('Ava Lane,'+coach+','+date(-21)+',Practiced a clear scheduling ask after giving the price.');
  coaching.push('Imani Ross,'+coach+','+date(-20)+',Discussed how to confirm next steps before ending a call.');
  coaching.push('Nora Ellis,'+coach+','+date(-30)+',Reviewed the scheduling ask.');
  coaching.push('Omar Finch,'+coach+','+date(-2)+',Practiced customer verification.');
  const make=(name,rows)=>({name:name+'.csv',content:rows.join('\r\n')});
  const keys=[make('QA',qa),make('Weekly Stats',weekly),make('Documented Coaching',coaching),
    make('Checklist',['Associate Name,Job Coach,Incident Date,Incident','Miles Tate,'+coach+','+date(-6)+',Attendance'])];
  const reports=rules.map(({title},i)=>make(title,[
    'Agent Name,Coach,Team,'+title+' %,Passed Calls,Eligible Calls',
    ...people.map(({name,group,score})=>{
      const pct=i===group?score:95;
      return [name,coach,'Retail',pct+'%',pct/5,20].join(',');
    })
  ]));
  return {keys,reports,history:history.join('\r\n')};
}

async function downloadWeekly(page,week){
  const weeklyDownload=page.waitForEvent('download');
  await page.locator('#generateReportBtn').click();
  const weeklyZip=await JSZip.loadAsync(await fs.readFile(await (await weeklyDownload).path()));
  const weekly=weeklyZip.file(/Taylor.*Weekly_by_rule.*eml$/i)[0];
  assert.ok(weekly,'Weekly by rule is the default download');
  const rawWeekly=await weekly.async('string');
  assert.ok(rawWeekly.includes('Subject: '+coach+' - Weekly by rule - '+week));
  const htmlPart=rawWeekly.match(/Content-Type: text\/html;[^\r\n]+\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n\r\n--/);
  return Buffer.from(htmlPart[1],'base64').toString('utf8');
}

async function exportCoachEmail(page) {
  const {keys,reports,history}=sources();
  await page.clock.setFixedTime(new Date('2026-12-16T17:00:00Z'));
  await page.goto(pathToFileURL(path.resolve(__dirname,'../qualtrics/generator.html')).href);
  await page.waitForFunction(()=>!!document.querySelector('#weeklyReviewRoot').__weeklyReview);
  await page.evaluate(async ({rules,reports})=>{
    for(const {title,metric,goal,kpiGoal,guidance,phrase} of rules) {
      await saveRuleObj(normalizeRule({
        id:metric,title,baseName:title,agentHeader:'Agent Name',
        criteria:[{header:title+' %',operator:'lt',value:goal+'%'}],
        stats:[{metric,thresholdRaw:kpiGoal+'%',weeks:6,alarmPctRaw:'75%'}],
        coaching:{mode:'descriptionContains',descriptionPhrases:[phrase]},
        guidance:{enabled:true,html:guidance}
      }),{fullRender:false});
    }
    await addDashboardFiles(reports.map(f=>new File([f.content],f.name,{type:'text/csv'})));
  },{rules,reports});
  await page.locator('#toggleKeyBatch').click();
  await page.locator('#keyBatchPicker').setInputFiles(keys.map(({name,content})=>({name,mimeType:'text/csv',buffer:Buffer.from(content)})));
  await page.waitForFunction(()=>state.keyBatch && !state.keyBatch.busy);
  const issues=await page.evaluate(()=>state.keyBatch.items.map(i=>batchIssue(i,state.keyBatch.items)).filter(Boolean));
  assert.deepEqual(issues,[]);
  await page.locator('#applyKeyBatch').click();
  await page.locator('#keyBatchTools').waitFor({state:'hidden'});
  await page.locator('[data-tab="rules"]').click();
  assert.equal(await page.locator('[data-weekly-rule]:checked').count(),3);
  const initialVersion=await page.evaluate(async()=>{
    const rule=state.rules.find(r=>r.id==='cashAppointmentRate');
    await beginRuleStudio(rule);
    QPlan.jump('qpSource');
    return rule.updatedAt;
  });
  await page.clock.setFixedTime(new Date('2026-12-16T17:01:00Z'));
  const descriptor=page.locator('#qpSource #ruleScoreDescriptor');
  assert.equal(await descriptor.inputValue(),'');
  await descriptor.fill('  Cash appointment rate when offering discounts  ');
  await page.evaluate(()=>saveStudioDraft());
  assert.equal((await page.evaluate(()=>studioRuleRead('cashAppointmentRate'))).updatedAt,initialVersion);
  await page.locator('[data-tab="report"]').click();
  await page.locator('#qtClass summary').click();
  const setting=key=>page.locator('#qtClassFields input[name="'+key+'"]');
  await setting('recurring').fill('8');
  await page.locator('#qtClassSave').click();
  assert.match(await page.locator('#qtClassStatus').innerText(),/threshold exceeds/);
  await setting('recurring').fill('3');
  await setting('gain').fill('6');
  await page.locator('#qtClassSave').click();
  await page.locator('#qtClassScope').selectOption('cashAppointmentRate');
  assert.equal(await setting('gain').getAttribute('placeholder'),'6');
  await setting('gain').fill('8');
  await setting('recentWeeks').fill('4');
  await page.locator('#qtClassSave').click();
  assert.deepEqual(await page.evaluate(()=>state.rules.map(r=>urgencyCoachingLookbackWeeks(r))),[4,3,3]);
  await page.locator('#qtClass summary').click();
  await page.locator('#qtWeek').fill(week);
  await page.locator('#qtWeek').dispatchEvent('change');
  await page.locator('#importProblemRepsInput').setInputFiles({name:'Concern History.csv',mimeType:'text/csv',buffer:Buffer.from(history)});
  await page.waitForFunction(()=>state.concernHistoryLoad?.fileName==='Concern History.csv');
  assert.equal(await page.evaluate(()=>state.history.length),19);
  await page.locator('#generateWeeklyReport').click();
  const standings=page.locator('#weeklyReviewRoot .wr-coach-standings tbody');
  await standings.waitFor();
  assert.match(await standings.innerText(),/70% \(7\/10\)/);
  const picker=page.locator('#qtEmailFormat');
  assert.equal(await picker.inputValue(),'byRule');
  const weeklyHtml=await downloadWeekly(page,week);
  assert.match(weeklyHtml,/>17\.5%<\/td>/);
  await picker.selectOption('classic');
  const pending=page.waitForEvent('download');
  await page.locator('#generateReportBtn').click();
  const download=await pending;
  const bundle=await JSZip.loadAsync(await fs.readFile(await download.path()));
  for(const file of bundle.file(/\.eml$/)){
    const raw=await file.async('string');
    if(raw.split('\r\n').includes('Subject: '+coach+' - Coaching Opportunity Review - '+week))return raw;
  }
  assert.fail('The downloaded ZIP did not include Taylor Brooks’ coaching opportunity review.');
}

async function verify(page,html) {
  // Parse in an inert document. No message is opened or sent.
  const result=await page.evaluate(body=>{
    const doc=new DOMParser().parseFromString(body,'text/html');
    const label=n=>n?.textContent.replace(/\s+/g,' ').trim();
    const table=Array.from(doc.querySelectorAll('table')).find(t=>t.tHead?.rows[0]?.cells.length===6);
    const card=title=>Array.from(doc.querySelectorAll('div,td,strong')).find(n=>label(n)===title)?.parentElement;
    const names=title=>Array.from(card(title)?.querySelectorAll('li > strong:first-child')||[],label);
    const identified=card('Representatives Identified');
    return {title:label(doc.querySelector('h1')),rate:label(card('Overall Coaching Rate')),identified:label(identified),
      color:identified?.getAttribute('style'),needs:names('Top 3 Needing Coaching'),wins:names('Top 3 Success Stories'),
      headings:Array.from(table?.tHead.rows[0].cells||[],label),
      rows:Array.from(table?.tBodies[0].rows||[],row=>Array.from(row.cells,label))};
  },html);
  assert.equal(result.title,'Taylor Brooks Coaching Opportunity Review');
  assert.match(result.rate,/70(?:\.0)?%/);
  assert.match(result.identified,/Representatives Identified\s*10/);
  for(const band of ['0–4','5–9','10–14','15–19','20+'])assert.ok(result.identified.includes(band),band+' missing from the identified card');
  assert.match(result.color,/#fef9c3/i);
  assert.deepEqual(result.needs.sort(),['Miles Tate','Nora Ellis','Omar Finch']);
  assert.deepEqual(result.wins,['Ava Lane','Kai Monroe','Imani Ross']);
  assert.deepEqual(result.headings,['Rule','Breakdown','Reps Needing Coaching','Average of Reps Not Coached','Has Been Coached','Coached Average & Trend']);
  assert.equal(result.rows.length,3);
  assert.match(result.rows.find(r=>r[0].includes('Scheduling Ask'))[2],/Nora Ellis\s*4[x×]/i);
  for(const {title,label,people,guidance,phrase,expected} of rules){
    const row=result.rows.find(r=>r[0].includes(title));
    assert.ok(row,title);
    assert.ok(row[1].includes(guidance.replace(/<\/?b>/g,'')),row[1]);
    assert.ok(row[1].toLowerCase().includes(phrase),row[1]);
    for(const [name,,,,day] of people)assert.ok(row[day?4:2].includes(name),name);
    assert.ok(row[3].includes(label)&&row[3].includes(expected[0]),row[3]);
    assert.ok(row[5].includes(label)&&row[5].includes(expected[1])&&row[5].includes(expected[2]),row[5]);
  }
  assert.doesNotMatch(html,/Sam Porter|Jo Bell/);
}

async function verifyArchivedHistory(page) {
  // Use the same CSV inputs, with the existing per-coach priority option turned on.
  await page.evaluate(()=>{
    for(const rule of state.rules)rule.plan={enabled:false,prioritize:true,priority:3,limit:1};
    WeeklyReviewAdapter.invalidate();
    WeeklyFlow.update();
  });
  await page.locator('#generateWeeklyReport').click();
  const root=page.locator('#weeklyReviewRoot');
  await root.locator('.wr-coach-standings tbody').waitFor();
  assert.equal(await page.locator('#qtEmailFormat').inputValue(),'byRule','New runs default to weekly even after a Classic export');
  await page.locator('#qtSave').click();
  await root.locator('[data-act="archive-save"]').click();
  await root.locator('[data-act="arch-open"]').waitFor();
  const sample=await page.evaluate(async()=>{
    const [summary]=await WeeklyReviewArchive.listWeeks();
    const snap=await WeeklyReviewArchive.getWeek(summary.week,summary.scope);
    const team=snap.assessment.byRuleReview.teams[0];
    const output=WeeklyRuleMail.report(snap.assessment.byRuleReview,team.coach);
    const doc=new DOMParser().parseFromString(output.html,'text/html');
    return {html:output.html,plain:output.text,classic:snap.assessment.opportunityEmails.find(e=>e.audience==='coach').html,anchors:doc.querySelectorAll('[id="Topic1"]').length,
      labels:[...doc.querySelectorAll('h2')].map(el=>el.textContent),flags:snap.ruleDetails.length,
      classified:snap.ruleDetails.filter(r=>r.classification?.title&&r.classification.tags.length<=2).length,
      gain:snap.settings.classification.rules.cashAppointmentRate.gain};
  });
  assert.equal(sample.flags,10);
  assert.match(sample.html,/<b>45%<\/b> Cash appointment rate when offering discounts/);
  assert.ok(sample.plain.includes('45% Cash appointment rate when offering discounts'));
  assert.equal(sample.html.match(/Cash appointment rate when offering discounts/g).length,4);
  for(const html of [sample.html,sample.classic]){
    assert.ok(html.includes('Recurring Concern'));
    assert.ok(html.includes('Coaching Gap'));
    assert.ok(html.includes('Awaiting Data'));
  }
  assert.match(sample.classic,/Vitals[\s\S]+Not coached \(1\)[\s\S]+Coached · follow-up \([23]\)[\s\S]+All qualifying results/);
  assert.match(sample.classic,/Reps Needing Coaching[\s\S]+Has Been Coached/);
  assert.equal(sample.anchors,1);
  assert.equal(sample.classified,10);
  assert.equal(sample.gain,8);
  assert.ok(sample.labels.includes('Vitals'));
  assert.ok(!sample.labels.includes('Coached · follow-up'));
  assert.match(sample.html,/Not coached \(1\)[\s\S]+Coached · follow-up \(/);
  assert.match(sample.html,/bgcolor="#fff6e7"/);
  assert.match(sample.html,/bgcolor="#eaf8f2"/);
  await page.locator('[data-tab="history"]').click();
  const archive=page.locator('#weeklyArchiveRoot');
  await archive.locator('[data-act="arch-open"]').first().click();
  const save=archive.getByRole('button',{name:'Save to History',exact:true});
  for(let i=0;i<2;i++){
    await save.click();
    await page.waitForFunction(()=>document.querySelector('#weeklyArchiveRoot [data-slot="notice"]').textContent.includes('10 rule flags') &&
      !document.querySelector('#weeklyArchiveRoot [data-act="arch-history"]').disabled);
  }
  await archive.locator('[data-act="arch-review"]').click();
  await archive.locator('[data-act="email"]').click();
  assert.equal(await archive.locator('[data-field="email-format"]').inputValue(),'byRule');
  await archive.locator('[data-act="rule-history"]').filter({hasText:'Nora Ellis'}).first().click();
  assert.ok((await archive.locator('dialog').innerText()).includes('17.5%'));
  await page.keyboard.press('Escape');
  const counts=await page.evaluate(async()=>{
    const rule=state.rules.find(r=>r.id==='wiperRate');
    const rep={repKey:'kai monroe',repName:'Kai Monroe'};
    const live=coachMatch(rep,rule,parseDate('2026-12-12'),3).recentCount;
    state.coachingRows=state.coachingRows.filter(r=>r.repKey!==rep.repKey);
    rebuildDerivedMaps();
    const later=parseDate('2026-12-16');
    els.reportDate.value='2026-12-16';
    const report=await calculateOpportunityReport({...WeeklyFlow.selection(),current:()=>true});
    if(!report)throw Error('Classic report did not run.');
    const kai=report.flagged.find(r=>r.repKey===rep.repKey);
    return {live,archived:kai.coached.recentCount,
      saved:concernHistoryReportCount(rep,rule,later),
      sameWeek:concernHistoryReportCount(rep,rule,parseDate('2026-12-12')),
      last:historyStats(rep.repKey,rule.id,later).last,
      wrongTopic:coachMatch(rep,state.rules.find(r=>r.id==='callQuality'),later,3).recentCount,
      legacy:state.history.length,all:reportHistoryRows().length,
      revisions:(await WeeklyReviewArchive.listWeeks())[0].revisionCount};
  });
  assert.deepEqual(counts,{live:1,archived:1,saved:2,sameWeek:1,last:week,wrongTopic:0,legacy:19,all:29,revisions:1});
  // The next run ends on a Wednesday, after the Saturday archive. The
  // Dec 12 result belongs under Dec 16 and needs its original date visible.
  await page.clock.setFixedTime(new Date('2026-12-23T17:00:00Z'));
  await page.locator('[data-tab="report"]').click();
  await page.locator('#qtWeek').fill('2026-12-23');
  await page.locator('#qtWeek').dispatchEvent('change');
  await page.locator('#generateWeeklyReport').click();
  await root.locator('.wr-coach-standings tbody').waitFor();
  assert.equal(await page.locator('#qtEmailFormat').inputValue(),'byRule');
  const html=await downloadWeekly(page,'2026-12-23');
  assert.match(html,/>45%<br><small[^>]*>Dec 12<\/small>/);
  assert.match(html,/>17\.5%<br><small[^>]*>Dec 5<\/small>/);
  await page.reload();
  await page.waitForFunction(()=>!!document.querySelector('#weeklyReviewRoot').__weeklyReview);
  assert.deepEqual(await page.evaluate(()=>state.rules.map(r=>WeeklyClassification.resolve(state.classificationSettings,r.id).gain).sort()),[6,6,8]);
  await page.locator('[data-tab="history"]').click();
  await page.waitForFunction(()=>document.querySelector('#historyProvenance').textContent.includes('2026-12-12'));
  assert.equal(await page.evaluate(()=>reportHistoryRows().length),29);
  await page.locator('#historyBrowseMode').selectOption('details');
  await page.waitForFunction(()=>document.querySelector('#historyBrowseTable').textContent.includes('2026-12-12'));
}

async function verifyRuleSetup(page){
  await page.locator('[data-tab="rules"]').click();
  const version=await page.evaluate(async()=>{
    const rule=state.rules.find(r=>r.id==='cashAppointmentRate');
    await beginRuleStudio(rule);
    QPlan.jump('qpSource');
    return rule.updatedAt;
  });
  await page.clock.setFixedTime(new Date('2026-12-16T17:02:00Z'));
  const rating=page.locator('#qpSource #qpRulePriority'),descriptor=page.locator('#qpSource #ruleScoreDescriptor');
  assert.equal(await descriptor.inputValue(),'Cash appointment rate when offering discounts');
  await descriptor.fill('');
  assert.equal(await rating.inputValue(),'');
  await rating.selectOption('4');
  assert.equal(await page.locator('#qpPriority [data-field-key="prioritize"]').isChecked(),true);
  await rating.selectOption('');
  assert.equal(await page.locator('#qpPriority [data-field-key="prioritize"]').isChecked(),false);
  await rating.selectOption('5');
  await page.evaluate(()=>saveStudioDraft());
  const single=await page.evaluate(()=>studioRuleRead('cashAppointmentRate'));
  assert.equal(single.updatedAt,version);
  assert.equal(single.scoreDescriptor,'');
  assert.equal(single.plan.priority,'5');
  assert.ok(single.plan.prioritize);
  assert.equal(await rating.inputValue(),'5');
  await page.locator('#qPlan').getByText('Multi-file scoring',{exact:true}).click();
  await descriptor.fill('Discounts & offers');
  await rating.selectOption('4');
  await page.evaluate(()=>saveStudioDraft());
  const multi=await page.evaluate(()=>studioRuleRead('cashAppointmentRate'));
  assert.notEqual(multi.updatedAt,version);
  assert.ok(multi.plan.enabled);
  assert.equal(multi.plan.priority,'4');
  assert.equal(multi.scoreDescriptor,'Discounts & offers');
  assert.equal(await rating.inputValue(),'4');
  await page.clock.setFixedTime(new Date('2026-12-16T17:03:00Z'));
  await descriptor.fill('Discounts only');
  await rating.selectOption('2');
  await page.evaluate(()=>saveStudioDraft());
  const revised=await page.evaluate(()=>studioRuleRead('cashAppointmentRate'));
  assert.equal(revised.updatedAt,multi.updatedAt);
  assert.equal(revised.plan.priority,'2');
  assert.equal(revised.scoreDescriptor,'Discounts only');
  await page.clock.setFixedTime(new Date('2026-12-16T17:04:00Z'));
  const changed=await page.evaluate(async()=>{
    const rule=await studioRuleRead('cashAppointmentRate');
    rule.plan.filter.items[0].value='42';
    return saveRuleObj(rule,{commitStudio:true,expected:state.ruleStudio.expected,fullRender:false});
  });
  assert.notEqual(changed.updatedAt,revised.updatedAt);
}

(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || undefined});
  const page=await browser.newPage({acceptDownloads:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  try {
    const raw=await exportCoachEmail(page);
    assert.match(raw,/^X-Unsent: 1\r?$/m);
    assert.doesNotMatch(raw,/^(?:To|Cc|Bcc):/mi);
    const parts=[...raw.matchAll(/Content-Type: text\/(plain|html);[^\r\n]+\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n\r\n--/g)];
    assert.deepEqual(parts.map(p=>p[1]),['plain','html']);
    const [plain,html]=parts.map(p=>Buffer.from(p[2],'base64').toString('utf8'));
    assert.match(plain,/Taylor Brooks Coaching Opportunity Review/);
    assert.match(plain,/Top 3 Success Stories[\s\S]*Ava Lane[\s\S]*Kai Monroe[\s\S]*Imani Ross/);
    await verify(page,html);
    assert.ok(html.includes('Recurring Concern'));
    assert.ok(plain.includes('Awaiting Data'));
    await verifyArchivedHistory(page);
    await verifyRuleSetup(page);
    assert.deepEqual(errors,[]);
    if(process.env.QUALTRICS_SAMPLE_EML_PATH)await fs.writeFile(process.env.QUALTRICS_SAMPLE_EML_PATH,raw);
    console.log('Classic coach email passed the ten-rep CSV, three linked KPI, color key and best-three checks.');
  } catch(error){
    console.error(errors,await page.locator('#qtRunMessage').textContent().catch(()=>''));
    throw error;
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
