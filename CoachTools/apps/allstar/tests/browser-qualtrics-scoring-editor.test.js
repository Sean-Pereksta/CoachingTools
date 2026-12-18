'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const url=require('node:url'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
 const page=await browser.newPage({viewport:{width:1366,height:768}});
 const errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 page.setDefaultTimeout(10000);
 await page.goto(url.pathToFileURL(path.join(__dirname,'../allstar.html')).href); await page.waitForFunction(()=>typeof openQualtricsEmailWorkspace==='function');await page.evaluate(()=>openQualtricsEmailWorkspace());const f=page.frameLocator('#qualtricsEmailFrame');await f.locator('.tabBtn[data-tab=rules]').click();
assert.equal(await f.locator('body').evaluate(el=>el.ownerDocument.URL),'about:srcdoc','Test the shipped Allstar bundle, not the standalone fallback');
await f.locator('.tabBtn[data-tab=reportfiles]').click();
await f.locator('#dashboardInput').setInputFiles(['KPI Scorecard','Language Behaviors'].map((name,i)=>({name:name+'.csv',mimeType:'text/csv',buffer:Buffer.from('Agent Name,'+(i?'Clarifying Questions':'Consumer Appointment Rate')+'\r\nSam One,'+(i?'8%':'61%')+'\r\nAlex Two,'+(i?'16%':'51%')+'\r\n')})));
await f.locator('#dashboardInput').evaluate(()=>new Promise(resolve=>{
  const ready=()=>state.dashboardFiles.length===2?resolve():setTimeout(ready,20);ready();
}));await f.locator('.tabBtn[data-tab=rules]').click();
await f.locator('#qtNew').click();await f.locator('#ruleTitle').fill('Discovery');
const q=f.locator('#matchingSection'),btn=label=>q.getByRole('button',{name:label,exact:true}).click();
await f.locator('.qpNav [data-qp-jump=matchingSection]').click();
await btn('Multi-file scoring');
assert.ok(await f.locator('#qpSource #qpUploadReports').isVisible(),'Multi-file setup must retain report uploads');
assert.ok(await f.locator('#qpSource #ruleGuidanceEditor').isVisible(),'Show the email description in setup');
assert.ok(!await f.locator('#criteriaHeader').isVisible());
assert.ok(!await f.locator('#ruleBaseName').isVisible());
const field=(label,i=0)=>q.locator('.qpDirect').nth(i).getByLabel(label,{exact:true});
const item=(i,label)=>q.locator('.qpDirect').nth(i).getByRole('button',{name:label,exact:true});
assert.ok(!await q.getByLabel('Coaching target',{exact:true}).isVisible());
assert.ok(!await q.getByLabel('Measure label',{exact:true}).first().isVisible());
assert.equal(await q.locator('.qpDirect').count(),1);
await field('File name includes').fill('kPi Score');
await field('Header').fill('Consumer Appointment Rate');
await field('Operator').selectOption('gt');
await field('Value').fill('50%');
await item(0,'Done').click();
await btn('+ Add condition');
await field('File name includes',1).fill('Language Behav');
await field('Header',1).fill('Clarifying Questions');
await field('Operator',1).selectOption('between');
assert.ok(await field('Value 2',1).isVisible());
await field('Operator',1).selectOption('blank');
assert.ok(!await field('Value',1).isVisible());
await field('Operator',1).selectOption('lt');
assert.ok(!await field('Value 2',1).isVisible());
await field('Value',1).fill('15%');
await item(1,'Done').click();
assert.equal(await q.locator('.qpSummary').count(),2);
await item(0,'Duplicate').click();
assert.equal(await field('File name includes',1).inputValue(),'kPi Score');
await item(1,'Remove').click();
await item(1,'Edit').click();
assert.equal(await field('Value',1).inputValue(),'15%');
await item(1,'Done').click();
await btn('Test scoring and messages');
await f.getByText(/Concern · Your current Discovery result/).waitFor();
assert.match(await f.locator('#qTest').innerText(),/2 evaluated · 1 qualified · 0 missing/);
await f.locator('[data-qp-jump=weeklyPlacement]').click();
await f.locator('#qpPriority [data-field-key=limit]').fill('2');
await f.locator('#qpPriority [data-field-key=priority]').selectOption('5');
await f.locator('[data-qp-jump=individualRuleSection]').click();

for(const [side,op,threshold,body] of [['Concern','lt','15','Check discovery {Clarifying Questions}'],['Strength','gte','15','Great work {Clarifying Questions}']]){
  const box=f.locator('#qp'+side);
  await box.getByRole('button',{name:'+ Add another '+side.toLowerCase()}).click();
  await box.getByLabel('Measure',{exact:true}).selectOption({label:'Clarifying Questions'});
  await box.getByLabel('Compare',{exact:true}).selectOption(op);
  await box.getByLabel('Threshold',{exact:true}).fill(threshold);
  await box.getByLabel('Individual message',{exact:true}).fill(body);
  if(side==='Concern'){
    await box.getByLabel('When triggered').selectOption('replace');
    await box.getByLabel('Original concern',{exact:true}).check();
  }
}

await f.locator('#qtTest').click();
await f.getByText('Concern · Check discovery 8%',{exact:true}).waitFor();
await f.locator('#qTest select').selectOption('1');
assert.match(await f.locator('#qTest').innerText(),/Strength · Great work 16%/);
await f.locator('#saveRuleBtn').click();
await f.locator('#ruleList .sourceLeaf').first().waitFor({state:'attached'});

await f.locator('#qtNew').click();await f.locator('.qpMessage').first().waitFor({state:'detached'});assert.equal(await f.locator('.qpMessage').count(),0);
const leaf=f.locator('#ruleList .sourceLeaf').first();
if(!await leaf.isVisible())await f.locator('#ruleList .sourceToggle').first().click();
await leaf.click();await f.locator('#qpStrength textarea').waitFor();
assert.equal(await f.locator('#qpConcern textarea').inputValue(),'Check discovery {Clarifying Questions}');
assert.equal(await f.locator('#qpStrength textarea').inputValue(),'Great work {Clarifying Questions}');
assert.equal(await f.locator('#qpPriority [data-field-key=limit]').inputValue(),'2');
assert.equal(await f.locator('#qpPriority [data-field-key=priority]').inputValue(),'5');
assert.equal(await q.locator('.qpSummary').count(),2);
const weekly=await f.locator('#qPlan').evaluate(async()=>{
  const rule=state.rules.find(r=>r.title==='Discovery');
  const result=await WeeklyReviewAdapter.evaluate({settings:{trackedRuleIds:[rule.id]}});
  return result.observations.filter(o=>o.ruleId===rule.id).map(o=>[o.repName,o.result,o.goal,o.ruleEvidence[0].pulled]).sort();
});
assert.deepEqual(weekly,[['Alex Two',16,15,false],['Sam One',8,15,true]]);
await f.locator('#qpStrength [data-expand]').click();
assert.equal(await f.locator('#qpStrength [data-expand]').getAttribute('aria-expanded'),'true');
for(const width of [1440,1210,1024,540,390]){
  await page.setViewportSize({width,height:830});
  const overflow=await f.locator('#view-rules').evaluate(el=>[el,...el.querySelectorAll('.qpMount, .qpNav, .individualSide, .qpMessage')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>n.id||n.className));
  assert.deepEqual(overflow,[],'Editor must fit at '+width+' pixels');
}
await page.setViewportSize({width:1366,height:768});
await f.locator('#qtNew').click();
const extra=f.locator('#qpStrength');
await extra.locator('.qpAdd').click();
await extra.locator('[data-sheet]').selectOption('1');
await extra.locator('[data-column]').selectOption('Clarifying Questions');
await extra.locator('[data-pct]').check();
await extra.locator('[data-quick]').click();
await extra.getByLabel('Threshold',{exact:true}).fill('15');
await extra.locator('textarea').fill('Strong discovery {Clarifying Questions}');
await btn('Test extra messages');
await f.locator('#qTest div:not(.qpEvidence)').last().waitFor();
await f.locator('#qTest select').selectOption('1');
await f.getByText(/Strength · Strong discovery 16%/).waitFor();
assert.ok(await f.locator('#criteriaHeader').isVisible());

await f.locator('#qtNew').click();
await f.locator('#ruleTitle').fill('Workbook and sheet');
await btn('Multi-file scoring');
await field('Match by').selectOption('sheet');
assert.equal(await field('File name includes').count(),0);
await field('Sheet name includes').fill('east qa');
await field('Header').fill('Status');
await field('Operator').selectOption('contains');
await field('Value').fill('Coach');
await item(0,'Done').click();
await btn('+ Add AND/OR group');
await field('Match by',1).selectOption('both');
await field('File name includes',1).fill('behavior audit');
await field('Sheet name includes',1).fill('discovery');
await field('Header',1).fill('Clarification');
await field('Operator',1).selectOption('between');
await field('Value',1).fill('5%');
await field('Value 2',1).fill('12%');
await item(1,'Done').click();
await f.locator('#saveRuleBtn').click();
await f.locator('#ruleList .sourceLeaf').filter({hasText:'Workbook and sheet'}).first().waitFor({state:'attached'});
await f.locator('.tabBtn[data-tab=reportfiles]').click();
const XLSX=require('../../../vendor/xlsx.full.min.js');
const workbook=XLSX.utils.book_new();
for(const [name,fieldName,number] of [['East QA Results','Status','Coach this week'],['New Discovery Results','Clarification',.08],['Unrelated','Clarification',.2]]){
  XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['Agent Name',fieldName],['Sam One',number]]),name);
}
await f.locator('#dashboardInput').setInputFiles({name:'December Behavior Audit FINAL.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(XLSX.write(workbook,{type:'array',bookType:'xlsx'}))});
await f.locator('.sheetPicker [data-mode="matched"]').click();
assert.equal(await f.locator('.sheetPicker input:checked').count(),2);
await f.locator('.sheetPicker [data-apply]').click();
await f.locator('#dashboardInput').evaluate(()=>new Promise(resolve=>{
  const ready=()=>state.dashboardFiles.length===4?resolve():setTimeout(ready,20);ready();
}));
await f.locator('.tabBtn[data-tab=rules]').click();
await item(1,'Edit').click();
assert.equal(await field('Value 2',1).inputValue(),'12%');
assert.ok(await field('Header',1).evaluate(n=>[...n.list.options].some(o=>o.value==='Clarification')));
await item(1,'Done').click();
await btn('Test scoring and messages');
await f.locator('#qTest select').waitFor();
assert.match(await f.locator('#qTest').innerText(),/1 evaluated · 1 qualified/);
await f.locator('#qpAdvanced > summary').click();
await f.getByLabel('Enable weighted point scoring').check();
await btn('+ Add point condition');
await field('File name includes',2).fill('KPI');
await field('Header',2).fill('Consumer Appointment Rate');
await field('Operator',2).selectOption('gt');
await field('Value',2).fill('55%');
await field('Points ±',2).fill('75');
await item(2,'Done').click();
await btn('Test scoring and messages');
await f.locator('#qTest select').waitFor();
assert.match(await f.locator('#qTest').innerText(),/1 qualified/);
await f.getByLabel('Minimum score').fill('80');
await btn('Test scoring and messages');
await f.locator('#qTest select').waitFor();
assert.match(await f.locator('#qTest').innerText(),/0 qualified/);


{
// Upload two reports directly from setup and override a misleading title row.
await f.locator('#qtNew').click();
await f.locator('#qpQualification .qpDirect').first().waitFor({state:'detached'});
await f.locator('#ruleTitle').fill('Setup upload');
await btn('Multi-file scoring');
const description='Review appointment results alongside discovery questions.';
await f.locator('#qpSource #ruleGuidanceEditor').fill(description);
const workbook=await f.locator('#qpSource').evaluate(()=>{
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([
    [],['Agent Name','Incorrect','Heading'],['Report','Date'],['Rep Name','Appointment Rate'],['Sam One','61%']
  ]),'Results');
  return XLSX.write(wb,{type:'base64',bookType:'xlsx'});
});
const [chooser]=await Promise.all([page.waitForEvent('filechooser'),f.locator('#qpUploadReports').click()]);
assert.ok(chooser.isMultiple());
await chooser.setFiles([
  {name:'December KPI.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(workbook,'base64')},
  {name:'December Discovery.csv',mimeType:'text/csv',buffer:Buffer.from('Agent Name,Questions\nSam One,8%')}
]);
const direct=q.locator('.qpDirect').first();
await direct.getByLabel('Choose uploaded file',{exact:true}).selectOption({label:'December KPI.xlsx'});
await direct.getByLabel('Choose header row',{exact:true}).selectOption('4');
await direct.getByLabel('Choose header',{exact:true}).selectOption({label:'Appointment Rate'});
assert.equal(await field('Header').inputValue(),'Appointment Rate');
await field('Header').fill('pointment');
await field('Operator').selectOption('gt');
await field('Value').fill('50%');
await item(0,'Done').click();
await btn('+ Add condition');
assert.equal(await field('Match by',1).inputValue(),'file');
await field('Choose uploaded file',1).selectOption({label:'December Discovery.csv'});
await field('Choose header',1).selectOption({label:'Questions'});
await field('Value',1).fill('15%');
await item(1,'Done').click();
await btn('Test scoring and messages');
await f.locator('#qTest select').waitFor();
assert.match(await f.locator('#qTest').innerText(),/1 qualified/);
await f.locator('#saveRuleBtn').click();
await f.locator('#ruleList .sourceLeaf').filter({hasText:'Setup upload'}).first().waitFor({state:'attached'});
const saved=await f.locator('#qpSource').evaluate(()=>{
  const rule=state.rules.find(r=>r.title==='Setup upload');
  fillRuleForm(JSON.parse(JSON.stringify(rule)));
  return [WeeklyReviewEmails.guidanceContent(rule.guidance).text,simpleQualtricsRuleDescription({ruleId:rule.id})];
});
assert.ok(saved.every(text=>text.includes(description)));
await item(0,'Edit').click();
assert.equal(await field('Choose header row').inputValue(),'4');
assert.equal(await field('File name includes').inputValue(),'December KPI.xlsx');
}
assert.deepEqual(errors,[]);
console.log('PASS embedded scoring, weekly priority, independent messages, save and reopen, responsive layout quick report mapping, batch upload, header overrides and email description');
}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
