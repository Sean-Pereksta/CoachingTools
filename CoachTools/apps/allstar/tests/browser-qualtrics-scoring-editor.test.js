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
await f.locator('.tabBtn[data-tab=reportfiles]').click();
await f.locator('#dashboardInput').setInputFiles(['KPI Scorecard','Language Behaviors'].map((name,i)=>({name:name+'.csv',mimeType:'text/csv',buffer:Buffer.from('Agent Name,'+(i?'Clarifying Questions':'Consumer Appointment Rate')+'\r\nSam One,'+(i?'8%':'61%')+'\r\nAlex Two,'+(i?'16%':'51%')+'\r\n')})));
await f.locator('#dashboardInput').evaluate(()=>new Promise(resolve=>{
  const ready=()=>state.dashboardFiles.length===2?resolve():setTimeout(ready,20);ready();
}));await f.locator('.tabBtn[data-tab=rules]').click();
await f.locator('#qtNew').click();await f.locator('#ruleTitle').fill('Discovery');
const q=f.locator('#matchingSection'),btn=label=>q.getByRole('button',{name:label,exact:true}).click();
await f.locator('.qpNav [data-qp-jump=matchingSection]').click();
await btn('Multi-file scoring');
assert.ok(!await f.locator('#criteriaHeader').isVisible());
assert.ok(!await f.locator('#ruleBaseName').isVisible());
const fill=async (name,val,i=0)=>{const t=q.getByLabel(name,{exact:true}).nth(i);await t.fill(val);await t.blur()};
for(let i=0;i<2;i++){
await btn('+ File column');
await fill('Measure label',i?'CQ':'AR',i);
await fill('Workbook contains',i?'Language Behaviors':'KPI Scorecard',i);
await fill('Value column',i?'Clarifying Questions':'Consumer Appointment Rate',i);
await q.getByLabel('Percentage',{exact:true}).nth(i).click()}
await q.getByLabel('Coaching target',{exact:true}).selectOption({label:'CQ'});await fill('Goal','15');
for(let i=0;i<2;i++){
await btn('+ Condition');await q.getByLabel('Measure',{exact:true}).nth(i).selectOption({label:i?'CQ':'AR'});
await q.getByLabel('Compare',{exact:true}).nth(i).selectOption(i?'lt':'gt');
await fill('Threshold',i?'15':'50',i)}

await btn('Test scoring and messages');
await f.getByText(/Concern · Your current Discovery result/).waitFor();
assert.match(await f.locator('#qTest').innerText(),/2 evaluated · 1 qualified · 0 missing/);
await f.locator('[data-qp-jump=weeklyPlacement]').click();
await f.locator('#qpPriority [data-field-key=limit]').fill('2');
await f.locator('#qpPriority [data-field-key=priority]').selectOption('5');
await f.locator('[data-qp-jump=individualRuleSection]').click();

for(const [side,op,threshold,body] of [['Concern','lt','15','Check discovery {CQ}'],['Strength','gte','15','Great work {CQ}']]){
  const box=f.locator('#qp'+side);
  await box.getByRole('button',{name:'+ Add another '+side.toLowerCase()}).click();
  await box.getByLabel('Measure',{exact:true}).selectOption({label:'CQ'});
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

await f.locator('#qtNew').click();assert.equal(await f.locator('.qpMessage').count(),0);
const leaf=f.locator('#ruleList .sourceLeaf').first();
if(!await leaf.isVisible())await f.locator('#ruleList .sourceToggle').first().click();
await leaf.click();await f.locator('#qpStrength textarea').waitFor();
assert.equal(await f.locator('#qpConcern textarea').inputValue(),'Check discovery {CQ}');
assert.equal(await f.locator('#qpStrength textarea').inputValue(),'Great work {CQ}');
assert.equal(await f.locator('#qpPriority [data-field-key=limit]').inputValue(),'2');
assert.equal(await f.locator('#qpPriority [data-field-key=priority]').inputValue(),'5');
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
assert.deepEqual(errors,[]);
console.log('PASS embedded scoring, weekly priority, independent messages, save and reopen, responsive layout and quick report mapping');
}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
