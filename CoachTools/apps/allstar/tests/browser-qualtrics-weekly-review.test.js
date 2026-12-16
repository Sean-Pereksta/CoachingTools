'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const JSZip = require('../../../vendor/jszip.min.js');
const XLSX = require('../../../vendor/xlsx.full.min.js');

function emailParts(message) {
  const parts = [...message.matchAll(/Content-Type: text\/(plain|html);[^\r\n]+\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n\r\n--/g)];
  assert.deepEqual(parts.map(part=>part[1]), ['plain','html']);
  return parts.map(([, ,body]) => Buffer.from(body,'base64').toString('utf8'));
}

// Morgan has one matching coaching across two flagged rules. Avery passed and
// Jo has no sample. Only Avery has a before/after pair, moving from 50% to 70%.
const gain = /\+20(?:\.0)?\s*pp/i;
async function assertManagerTable(root, onlyUnmatched=false) {
  const table = root.locator('.wr-coach-standings');
  const headers = await table.locator('thead th').allTextContents();
  const row = table.locator('tbody tr').filter({hasText:'Taylor Brooks'});
  assert.equal(await row.count(),1);
  const cells = await row.locator('th,td').allTextContents();
  assert.match(cells[0],/First report/);
  assert.doesNotMatch(cells[0],/Caught up/i);
  assert.match(cells[headers.findIndex(h=>/this week/i.test(h))],/1 rep · 1 need/);
  const recent = cells[headers.findIndex(h=>/recent coaching/i.test(h))];
  assert.match(recent, onlyUnmatched ? /\b0(?:\.0)?%/ : /\b50(?:\.0)?%/);
  assert.match(recent, onlyUnmatched ? /\b0\s*\/\s*1\b/ : /\b1\s*\/\s*2\b/);
  if (!onlyUnmatched) assert.match(cells[headers.findIndex(h=>/improvement/i.test(h))],gain);
}

function assertStandings(book) {
  const rows = XLSX.utils.sheet_to_json(book.Sheets['Coach standings']);
  const coach = rows.find(r=>r.Coach==='Taylor Brooks');
  assert.ok(coach, 'Taylor is included in the coach standings');
  assert.deepEqual([coach.Status,coach['Reps needing coaching this week'],coach['Needs this week']],['First report',1,1]);
  assert.deepEqual([coach['Recent matches'],coach['Scorable flags'],coach['Recent coaching %']],[1,2,50]);
  assert.match(coach['Average improvement'],gain);
}

async function frameDebug(page){
  return Promise.all(page.frames().map(f=>f.evaluate(()=>[document.getElementById('status')?.innerText,document.getElementById('qtRunMessage')?.innerText,document.getElementById('keyBatchStatus')?.innerText,document.getElementById('qtChecks')?.innerText]).catch(()=>'')));
}
async function exercise(browser, embedded, portable=false) {
  const context = await browser.newContext({acceptDownloads:true});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const local = file => pathToFileURL(path.resolve(__dirname, '..', file)).href;
  try {
    await page.goto(local(portable ? 'dist/All-Star-Portable.html' : embedded ? 'allstar.html' : 'qualtrics/generator.html'));
    let frame = page.mainFrame();
    if (embedded) {
      await page.waitForFunction(() => typeof document.getElementById('qualtricsEmailBtn')?.onclick === 'function');
      await page.locator('#qualtricsEmailBtn').evaluate(button => button.click());
      const iframe = await page.locator('#qualtricsEmailFrame').elementHandle();
      frame = await iframe.contentFrame();
      await page.waitForFunction(() => !!state.qualtricsCoreConnectedSignature);
    }
    const app = frame.locator('#weeklyReviewRoot');
    page.setDefaultTimeout(6000);
    await frame.waitForFunction(()=>!!document.querySelector('#weeklyReviewRoot').__weeklyReview);
    assert.equal(await frame.locator('[data-tab="weekly"]').count(),0);
    assert.ok(await frame.locator('#generateWeeklyReport').isDisabled());
    assert.equal(await frame.locator('#view-keyfiles').isVisible(), true);
    await frame.evaluate(async () => {
      await saveRuleObj(normalizeRule({id:'caller-name',title:'Caller Name',baseName:'Caller Name',agentHeader:'Agent Name',
        criteria:[{header:'Caller Name %',operator:'lt',value:'85%'}],
        coachingImpact:{enabled:true,assignedStatistic:'cashAppointmentRate',direction:'higher'},
        guidance:{enabled:true,title:'What to listen for',html:'Listen for <b>how the caller is greeted</b>.<script>badMarkup()</script>'},
        coaching:{mode:'descriptionContains',descriptionPhrases:['Caller Name']}}), {fullRender:false});
      await loadCoaching({name:'Documented coaching.csv',__allStarRows:[
        {'Associate Name':'Avery Cole','Job Coach':'Taylor Brooks','Coaching Date':els.reportDate.value,Description:'Caller Name practice'},
        {'Associate Name':'Morgan Reed','Job Coach':'Taylor Brooks','Coaching Date':els.reportDate.value,Description:'Caller Name practice'}
      ]});
      const csv = [
        'Agent Name,Coach,Team,Caller Name %,Passed Calls,Eligible Calls',
        'Avery Cole,Taylor Brooks,Retail,100%,12,12',
        'Morgan Reed,Taylor Brooks,Retail,0%,0,12',
        'Jo Bell,Taylor Brooks,Retail,,0,0'
      ].join('\r\n');
      await addDashboardFiles([new File([csv], 'Caller Name.csv', {type:'text/csv'})]);
      await saveRuleObj(normalizeRule({id:'name-below-target',title:'Name below target',baseName:'Name Audit',agentHeader:'Agent Name',
        guidance:{enabled:false,title:'Hidden guidance',html:'Private instructions'},
        criteria:[{header:'Caller Name %',operator:'lt',value:'85%'}],
        coaching:{mode:'descriptionContains',descriptionPhrases:['confirm how to address']}}), {fullRender:false});
      await addDashboardFiles([new File([csv], 'Name Audit.csv', {type:'text/csv'})]);
    });
    await frame.locator('[data-tab="report"]').click();
    assert.ok(await frame.locator('#generateWeeklyReport').isDisabled());
    await frame.locator('[data-tab="keyfiles"]').click();
    await frame.locator('#toggleKeyBatch').click();
    const date = await frame.locator('#reportDate').inputValue();
    const offset = days => new Date(Date.parse(date+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);
    // Avery improved 20 points after coaching. The intervening week's 0/10 must be excluded.
    const weekly = ['Morgan Reed,Retail,Taylor Brooks,'+date+',6,12',
      ...[[-35,4],[-28,6],[-21,0],[-14,8],[-7,6]].map(([days,booked])=>
        ['Avery Cole','Retail','Taylor Brooks',offset(days),booked,10].join(','))].join('\r\n');
    const files = [
      ['QA','Agent Name,Team,Coach,Interaction Start Time,Score %','Morgan Reed,Retail,Taylor Brooks,'+date+',95%'],
      ['Checklist','Associate Name,Job Coach,Incident Date,Incident','Morgan Reed,Taylor Brooks,'+date+',Attendance'],
      ['Weekly Stats','Agent Name,Team,Coach,Date Column,Consumer Appointments,Consumer Opportunities',weekly],
      ['Coaching','Associate Name,Job Coach,Coached Date,Description','Morgan Reed,Taylor Brooks,'+offset(-16)+',Caller Name practice\r\nAvery Cole,Taylor Brooks,'+offset(-21)+',Caller Name practice']
    ].map(([name,headers,row])=>({name:name+'.csv',mimeType:'text/csv',buffer:Buffer.from(headers+'\r\n'+row)}));
    await frame.locator('#keyBatchPicker').setInputFiles(files);
    page.on('dialog',d=>d.accept());
    await frame.waitForFunction(()=>state.keyBatch && !state.keyBatch.busy);
    const issues=await frame.evaluate(()=>state.keyBatch.items.map(i=>batchIssue(i,state.keyBatch.items)).filter(Boolean));
    assert.deepEqual(issues,[]);
    await frame.locator('#applyKeyBatch').click();
    await frame.locator('#keyBatchTools').waitFor({state:'hidden'});
    await frame.evaluate(dates=>{
      state.historyDeferred=false;
      state.history=dates.map(reportDate=>({reportDate,repKey:'morgan reed',repName:'Morgan Reed',ruleId:'caller-name'}));
      rebuildConcernHistoryIndex();
    },[-28,-21,-14,-7,-7,0].map(offset));
    await frame.locator('[data-tab="rules"]').click();
    assert.equal(await frame.locator('[data-weekly-rule]:checked').count(),2);
    await frame.locator('#qtPreview').click();
    await frame.locator('#qtEvidence details').first().waitFor();
    assert.match(await frame.locator('#qtEvidence').innerText(),/1 unique reps/);
    await frame.locator('[data-weekly-rule]').first().evaluate(el=>el.click());
    assert.equal(await frame.locator('[data-weekly-rule]:checked').count(),1);
    await frame.locator('#qtSelect').click();
    assert.equal(await frame.locator('[data-weekly-rule]:checked').count(),2);
    await frame.locator('[data-tab="report"]').click();
    assert.equal(await app.isVisible(),false);
    assert.equal(await frame.locator('#qtLookback').inputValue(),'3');
    assert.ok((await frame.locator('#qtDateRange').innerText()).includes(offset(-21)));
    await frame.locator('#generateWeeklyReport').click();
    await app.getByRole('button', {name:'Morgan Reed',exact:true}).waitFor();
    assert.match(await app.locator('section.wr-comparison').innerText(),/average improvement after coaching[\s\S]*\+20(?:\.0)?\s*pp/i);
    await assertManagerTable(app);
    assert.match(await app.locator('[data-slot="results"]').innerText(),/Prior concerns · 4×/);
    assert.match(await app.innerText(),/Coaching match check · 1 of 1/);
    await app.locator('[data-act="need-coach"]').click();
    const work=await app.locator('[data-slot="results"]').innerText();
    assert.match(work,/Morgan Reed/);
    assert.match(work,/Coach this week/);
    assert.doesNotMatch(work,/Jo Bell|Avery Cole/);
    await app.locator('[data-act="clear-need-coach"]').click();
    assert.match(await app.locator('[data-slot="results"]').innerText(),/Avery Cole/);
    await app.locator('[data-act="toggle-matrix"]').click();
    await app.getByRole('button', {name:/0%.*0\/12/}).first().click();
    assert.match(await app.innerText(), /Morgan Reed/);
    await app.locator('[data-act="queue"]').first().click();
    const emails=page.waitForEvent('download');
    await frame.locator('#generateReportBtn').click();
    const bundle=await JSZip.loadAsync(await fs.readFile(await (await emails).path()));
    const messages = bundle.file(/\.eml$/);
    assert.equal(messages.length,2,'One coach and one executive email');
    const [managerWorkbook] = bundle.file(/\.xlsx$/);
    assertStandings(XLSX.read(await managerWorkbook.async('nodebuffer'), {type:'buffer'}));
    const subjects = new Set();
    let coachBodies;
    for (const file of messages) {
      const bodies = emailParts(await file.async('string'));
      const isCoach=bodies[0].includes('Taylor Brooks Coaching Opportunity Review');
      if(isCoach){
        coachBodies=bodies;
        for(const body of bodies){
          assert.equal(body.split('how the caller is greeted').length,2);
          assert.doesNotMatch(body,/badMarkup|Private instructions|Hidden guidance/);
        }
        assert.match(bodies[1],/<b>how the caller is greeted<\/b>/);
      }
      for (const body of bodies) {
        assert.doesNotMatch(body,/caught up|No needs due/i);
        // One person with one of two flags covered = 100% on the original
        // rep metric. The manager workbook still shows 50% by flag.
        assert.match(body,/Overall Coaching Rate[\s\S]*?100\.0%/i);
        assert.match(body,/Representatives Identified[\s\S]*?Team strength/);
        assert.doesNotMatch(body,/This week by rule|5-week completion|Average improvement after coaching/i);
        if(isCoach){
          assert.match(body,/Reps Needing Coaching[\s\S]*?Average of Reps Not Coached[\s\S]*?Has Been Coached[\s\S]*?Coached Average/);
          assert.match(body,/Latest matching coaching/);
        }else assert.match(body,/Executive Coaching Opportunity Review[\s\S]*?Coach Summary/);
        assert.doesNotMatch(body,/Jo Bell|Pull evidence:|Name Audit\.csv|Caller Name\.csv|Rule version /i);
      }
      subjects.add(isCoach ? 'coach' : 'executive');
    }
    assert.deepEqual(subjects,new Set(['coach','executive']));
    const chooser=frame.locator('#qtEmailFormat');
    const format=app.locator('[data-field="email-format"]');
    assert.equal(await chooser.inputValue(),'classic');
    await chooser.selectOption('byRule');
    assert.equal(await format.inputValue(),'byRule');
    const summary=app.locator('.wr-rule-summary');
    const description=summary.locator('details').filter({hasText:'how the caller is greeted'});
    assert.equal(await description.count(),1);
    assert.ok(!await description.evaluate(n=>n.open));
    await description.locator('summary').click();
    assert.match(await description.innerText(),/how the caller is greeted/);
    assert.doesNotMatch(await summary.textContent(),/Hidden guidance|Private instructions|badMarkup|Jo Bell/);
    const morgan=summary.getByRole('button',{name:'Morgan Reed',exact:true});
    assert.equal(await morgan.count(),2);
    await morgan.first().click();
    const dialog=app.locator('dialog.wr-rule-dialog');
    await dialog.waitFor();
    assert.equal(await dialog.locator('thead th').count(),11);
    assert.match(await dialog.innerText(),/4 prior/);
    assert.equal(await dialog.locator('tbody tr').count(),2);
    assert.equal(await dialog.locator('tbody summary').count(),2);
    const savedGuidance=dialog.locator('details').filter({hasText:'how the caller is greeted'});
    await savedGuidance.locator('summary').click();
    assert.match(await dialog.innerText(),/how the caller is greeted/);
    assert.doesNotMatch(await dialog.textContent(),/Hidden guidance|Private instructions|badMarkup/);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    assert.ok(await morgan.first().evaluate(n=>n===document.activeElement));
    const byRuleZip=page.waitForEvent('download');
    await frame.locator('#generateReportBtn').click();
    const byRuleBundle=await JSZip.loadAsync(await fs.readFile(await (await byRuleZip).path()));
    assert.equal(byRuleBundle.file(/Weekly_by_rule_.*\.eml$/).length,2);
    let weeklyBodies;
    for(const file of byRuleBundle.file(/\.eml$/)){
      const bodies=emailParts(await file.async('string'));
      if(!file.name.startsWith('Executive'))weeklyBodies=bodies;
      const html=bodies[1];
      assert.match(html,/how the caller is greeted/);
      assert.doesNotMatch(html,/badMarkup|Private instructions|Jo Bell|<script|Review with manager/i);
      for(const [,id] of html.matchAll(/href="#([^"]+)"/g))
        assert.ok(html.includes('name="'+id+'"') || html.includes('id="'+id+'"'),id);
    }
    assert.ok(weeklyBodies[1].includes('Progress by rule'));
    assert.match(weeklyBodies[1],/href="#Rep\d+"/);
    assert.match(weeklyBodies[1],/First report/);
    await format.selectOption('classic');
    assert.equal(await chooser.inputValue(),'classic');
    assert.equal(await summary.count(),0);
    assert.equal(await frame.evaluate(async()=> (await WeeklyReviewArchive.listWeeks()).length),0);
    await app.locator('[data-act="queue"]').first().click();
    await app.locator('[data-act="email"]').click();
    assert.match(await app.locator('.wr-wording').innerText(),/Overall Coaching Rate/);
    assert.equal(await app.locator('[data-field="focus"]').count(),0,'The original ranking chooses the top three');
    const download = page.waitForEvent('download');
    await app.locator('[data-act="export-package"]').click();
    const archive = await JSZip.loadAsync(await fs.readFile(await (await download).path()));
    const names = Object.keys(archive.files);
    const eml = names.find(name => name.endsWith('.eml')), excel = names.find(name => name.endsWith('.xlsx'));
    assert.ok(eml && excel, 'The coach package includes a message and its offline workbook');
    assert.match(await archive.file(eml).async('string'), /multipart\/alternative/i);
    assert.deepEqual(emailParts(await archive.file(eml).async('string')),coachBodies);
    const wb = XLSX.read(await archive.file(excel).async('nodebuffer'), {type:'buffer'});
    assertStandings(wb);
    assert.ok(wb.SheetNames.some(name => XLSX.utils.sheet_to_csv(wb.Sheets[name]).includes('Morgan Reed')));
    const improvement=XLSX.utils.sheet_to_json(wb.Sheets['Coaching improvement']);
    assert.equal(improvement.length,1,'One matched before and after comparison');
    const [pair]=improvement;
    assert.equal(pair.Representative,'Avery Cole');
    assert.equal(pair.Metric,'Cash Appointment Rate');
    assert.deepEqual([pair['Measured weeks before'],pair['Measured weeks after']],[2,2]);
    assert.deepEqual([pair.Before,pair.After,Math.round(pair.Improvement),pair.Unit],[50,70,20,'pp']);
    const ruleRows = XLSX.utils.sheet_to_json(wb.Sheets['Rule detail']);
    assert.equal(ruleRows.length, 2, 'A single behavior can be pulled by two distinct rules');
    assert.ok(ruleRows.every(r => r.Representative === 'Morgan Reed'));
    const matched = ruleRows.find(r => r['Rule ID'] === 'caller-name');
    const unmatched = ruleRows.find(r => r['Rule ID'] === 'name-below-target');
    assert.equal(matched['Coaching status'], 'No matching coaching','A recent earlier conversation does not satisfy a later deadline');
    assert.equal(matched['Prior concern weeks'],4);
    assert.equal(matched['Matched phrases'],'Caller Name');
    assert.match(matched['Rule instructions'],/how the caller is greeted/);
    assert.equal(unmatched['Coaching status'], 'No matching coaching');
    assert.equal(matched['Recent status'], 'Verified coaching');
    assert.equal(matched['Recent coaching date'],offset(-16));
    assert.equal(unmatched['Recent status'], 'No matching coaching');
    assert.match(unmatched['Matching coaching must document'], /confirm how to address/i);
    await frame.waitForFunction(async () => (await WeeklyReviewArchive.listEvents({})).some(e => e.type === 'email-exported'));
    await frame.locator('#qtSave').click();
    await app.locator('[data-act="archive-save"]').click();
    await frame.waitForFunction(async () => (await WeeklyReviewArchive.listWeeks()).length === 1);
    const snapshot = await frame.evaluate(async () => {
      const [week] = await WeeklyReviewArchive.listWeeks();
      const saved = await WeeklyReviewArchive.getWeek(week.week, week.scope);
      const coach = saved.assessment.coaches.find(c=>c.coach==='Taylor Brooks');
      return {rows:saved.observations, emails:saved.emails, events:await WeeklyReviewArchive.listEvents({}),
        recent:coach.recent,improvement:coach.improvement};
    });
    assert.deepEqual([snapshot.recent.matched,snapshot.recent.scorable,snapshot.recent.rate],[1,2,50]);
    assert.equal(snapshot.improvement.length,1);
    assert.deepEqual(snapshot.improvement.map(p=>[p.count,Math.round(p.average),p.unit]),[[1,20,'pp']]);
    assert.equal(snapshot.rows.length, 3);
    assert.ok(snapshot.rows.some(r => r.repName === 'Morgan Reed' && r.numerator === 0 && r.denominator === 12));
    assert.ok(snapshot.rows.some(r => r.repName === 'Avery Cole' && r.measured));
    assert.ok(snapshot.rows.some(r => r.repName === 'Jo Bell' && r.gap));
    assert.ok(snapshot.emails.some(r => r.coach === 'Taylor Brooks' && r.text.includes('Morgan Reed')));
    const message = snapshot.emails.find(r => r.coach === 'Taylor Brooks').text;
    assert.match(message, /confirm how to address/i, 'Saved emails retain the rule-specific coaching phrase');
    assert.ok(!snapshot.events.some(e => e.type === 'sent'));
    await frame.locator('#qtSave').click();
    await app.locator('[data-act="archive-save"]').click();
    await app.getByText(/already archived/).waitFor();
    await frame.locator('[data-tab="rules"]').click();
    await frame.locator('[data-weekly-rule="caller-name"]').evaluate(el=>el.click());
    await frame.locator('[data-tab="report"]').click();
    assert.ok(await app.isHidden());
    await frame.locator('#generateWeeklyReport').click();
    await app.locator('[data-act="email"]').waitFor();
    assert.equal(await app.locator('[data-rule-group]').count(),1);
    await assertManagerTable(app,true);
    await app.locator('[data-act="email"]').click();
    assert.match(await app.locator('.wr-wording').innerText(),/Overall Coaching Rate\s+0\.0%/);
    assert.doesNotMatch(await app.locator('.wr-wording').innerText(),/how the caller is greeted/);
    await app.locator('[data-act="queue"]').first().click();
    assert.match(await app.innerText(),/No record met the saved matching conditions/);
    // Recording a session for one rule must update the generated report,
    // without replacing the archived two-rule assessment.
    await app.getByRole('button',{name:'Morgan Reed',exact:true}).click();
    await app.getByText('Prior concerns · 4× across saved weeks',{exact:true}).click();
    assert.ok((await app.innerText()).includes(offset(-28)));
    await app.getByText('Record coaching or complete a follow-up',{exact:true}).click();
    await app.locator('[name="practice"]').fill('Reviewed how to confirm the form of address.');
    await app.getByRole('button',{name:'Save dated activity'}).click();
    await frame.waitForFunction(async()=> (await WeeklyReviewArchive.listEvents({})).some(e=>
      e.practice==='Reviewed how to confirm the form of address.' && e.ruleMatches?.[0]?.ruleId==='name-below-target'));
    await frame.locator('#generateWeeklyReport').click();
    await app.locator('[data-act="email"]').waitFor();
    assert.match(await app.locator('.wr-coach-standings tbody').innerText(),/100% \(1\/1\)/);
    assert.match(await app.locator('.wr-recent-full').first().innerText(),/Fully coached/);
    assert.match(await app.locator('.wr-coach-standings tbody').innerText(),/0 reps · 0 needs/);
    assert.doesNotMatch(await app.locator('.wr-coach-standings tbody').innerText(),/Caught up/i);
    await app.locator('[data-act="email"]').click();
    assert.equal(await app.locator('[data-field="focus"]').count(),0,'No focus slots for covered, passing or unmeasured results');
    await app.locator('[data-act="queue"]').first().click();
    await frame.locator('.tabBtn[data-tab="individual"]').click();
    assert.equal(await frame.locator('#view-individual').isVisible(), true);
    await frame.evaluate(async () => {
      switchTab('report');
      await runEmailWorkflow(false);
      if (!state.report) throw Error(els.status.textContent);
    });
    const pdfDownload = page.waitForEvent('download');
    await frame.evaluate(() => exportUrgencyEmailPdf());
    const pdf = await fs.readFile(await (await pdfDownload).path());
    assert.equal(pdf.subarray(0,5).toString(), '%PDF-');
    await frame.locator('[data-tab="keyfiles"]').click();
    await frame.locator('#qtClear').click();
    await frame.locator('[data-tab="report"]').click();
    assert.ok(await frame.locator('#generateWeeklyReport').isDisabled());
    assert.equal(await app.isVisible(),false);
    await frame.locator('.tabBtn[data-tab="history"]').click();
    await frame.locator('#weeklyArchiveRoot [data-act="arch-open"]').click();
    await frame.locator('#weeklyArchiveRoot [data-act="arch-review"]').click();
    await frame.locator('#weeklyArchiveRoot').getByRole('button',{name:'Morgan Reed',exact:true}).waitFor();
    assert.match(await frame.locator('#weeklyArchiveRoot section.wr-comparison').innerText(),/\+20(?:\.0)?\s*pp/i);
    await assertManagerTable(frame.locator('#weeklyArchiveRoot'));
    const savedView=frame.locator('#weeklyArchiveRoot');
    await savedView.locator('[data-act="email"]').click();
    const savedDownload=page.waitForEvent('download');
    await savedView.locator('[data-act="export-email"]').click();
    assert.deepEqual(emailParts(await fs.readFile(await (await savedDownload).path(),'utf8')),coachBodies,
      'The original coach email survives an archive restore with the source files removed');
    await savedView.locator('[data-field="email-format"]').selectOption('byRule');
    await savedView.locator('.wr-rule-summary [data-act="rule-history"]').first().click();
    await savedView.locator('dialog.wr-rule-dialog button').click();
    const savedRuleDownload=page.waitForEvent('download');
    await savedView.locator('[data-act="export-email"]').click();
    assert.deepEqual(emailParts(await fs.readFile(await (await savedRuleDownload).path(),'utf8')),weeklyBodies,
      'Both formats use the same saved week, even after a subsequent manual coaching');
    assert.deepEqual(errors, []);
  } catch(error){
    console.error(errors,await frameDebug(page));throw error;
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || undefined});
  try {
    await exercise(browser, false);
    await exercise(browser, true);
    await exercise(browser, true, true);
    console.log('Weekly Report passed standalone, portable and embedded rule intake, matrix, ZIP and archive checks.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
