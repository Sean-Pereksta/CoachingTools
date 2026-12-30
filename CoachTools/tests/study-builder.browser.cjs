// End-to-end with generated records, scoped MyOne sources and an undated local roster.
'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const path=require('node:path'),fs=require('node:fs/promises'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const mime={'.svg':'image/svg+xml','.css':'text/css','.js':'text/javascript','.html':'text/html','.webp':'image/webp','.png':'image/png','.json':'application/json'}
;(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{})})
 try{
 const page=await browser.newPage({viewport:{width:1440,height:900}})
 page.setDefaultTimeout(15000)
 const errors=[];page.on('pageerror',e=>errors.push(e.message))
 page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,110))})
 await page.context().route('**/*',async route=>{
  const url=new URL(route.request().url()),file=path.resolve(root,'.'+decodeURIComponent(url.pathname))
  if(url.origin!=='http://localhost'||!file.startsWith(root+path.sep))return route.abort()
  try{return route.fulfill({body:await fs.readFile(file),contentType:mime[path.extname(file)]||'application/octet-stream'})}catch{return route.fulfill({status:404})}
 })
 await page.goto('http://localhost/index.html')
 await page.evaluate(async()=>{
 await CoachToolsData.ready();CoachToolsStorage.setScope({mode:'all',label:'All people'})
 const retail=[['Name','Sheet','Date','Consumer Appointments','Consumer Opportunities','Wiper Count','Wiper Jobs']]
 const events=[['Job Coach','Associate Name','Date','Description']]
 for(let [i,coach] of ['Avery Mitchell','Casey West','Cameron Taylor','Jordan Lee','Eden Martin','Sage White','James Stone','Lee Foster','Riley Cole'].entries())for(let j=1;j<=i+2;j++)for(let w=0;w<20;w++){
  const date=new Date(Date.parse('2026-08-02')+w*604800000).toISOString().slice(0,10)
  const rep='Rep '+String.fromCharCode(65+i)+String.fromCharCode(66+j)
  retail.push([rep,coach,date,4+(i+2*j+w)%10,20,3+(i+j+w)%3,14])
  if(w%3===1)events.push([coach,rep,date,j%2?'Qualtrics call review':'Price practice'])
 }
 const warnings=[['Coach Assigned','Associate Name','Incident Date','Incident','Corrective','Description','ID']];
 events.slice(1).forEach(([coach,rep,date,note],i)=>{
  if(i%13===0||i%17===0||i%19===0)warnings.push([coach,rep,new Date(Date.parse(date)+3*86400000).toISOString().slice(0,10),'Attendance',['VW','Written Warning','Final'][i%3],note,i+1])
 });
 warnings.push(['Sage White','Rep FA','2026-07-01','Follow up','None','Reminder',1111],['Sage White','Rep FA','2027-01-30','Follow up','None','Reminder',1112]);
 for(const [key,aoa] of [['weeklyRetail',retail],['documentedCoaching',events],['checklist',warnings]]){
  const fileName=key+'.csv';await CoachToolsData.importDataset(key,{meta:{fileName},workbook:{sheets:['Data'],data:{Data:{aoa}}}},{originalFileName:fileName,scopeSnapshot:{mode:'all'}})
 }
 })
 await page.reload();await page.waitForFunction(()=>document.getElementById('startupSplash').hidden);await page.waitForTimeout(850)
 await page.click('#hzResearch');
 const f=page.frameLocator('iframe').first();
 await f.locator('#ri [data-act=modules]').first().click()
 const lab=f.locator('#study-lab'),key=s=>lab.locator('[data-sl-key="'+s+'"]'),btn=(s,v)=>lab.locator('[data-sl="'+s+'"]'+(v?'[data-v="'+v+'"]':''))
 await key('counts').waitFor()
 const run=async pattern=>{
  await btn('run').click();
  await lab.locator('.sl-results').waitFor();
  const value=await lab.locator('.sl-results').innerText();
  assert.match(value,pattern);
  return value;
 };
 const milestones=await run(/After #3/);
 assert.match(milestones,/17 of 54 eligible/);assert.match(milestones,/After #5/);
 await btn('evidence','0').first().click();
 assert.equal(await lab.locator('.sl-dialog tbody tr').count(),54);
 await btn('close').click();
 await key('every').check();
 await run(/Every event/);
 await key('every').uncheck();
 await btn('toggle','2').click();
 assert.equal(await key('counts').inputValue(),'2, 3, 4, 5');
 await key('counts').fill('1, 2, bad, 3');
 await key('after').fill('14');
 await btn('rule','a').click();
 await key('a.filters.0.value').fill('Qualtrics');
 const filtered=await run(/5 of 29 eligible/);
 assert.match(filtered,/Skipped non-numeric/);
 await key('counts').fill('1, 2, 3');
 await btn('mode','prior').click();
 await run(/29 of 38 eligible/);
 await key('priorUnit').selectOption('weeks');
 await key('lookback').fill('3');
 await run(/3 full weeks/);
 await btn('mode','same').click();
 await key('b.source').selectOption('weeklyRetail');
 await run(/203 measured/);
 page.once('dialog',d=>d.accept('Reporting weeks'));
 await btn('save').click();
 await key('reuse').locator('option').filter({hasText:'Reporting weeks'}).waitFor({state:'attached'});
 await btn('mode','profile').click();
 await lab.locator('[data-sl-files]').setInputFiles({name:'Roster.csv',mimeType:'text/csv',buffer:Buffer.from('Name,Group\nRep AC,New\nRep AD,New\nRep BD,North')})
 await key('b.source').locator('option').filter({hasText:'Roster.csv'}).first().waitFor({state:'attached'})
 const roster=await key('b.source').locator('option').filter({hasText:'Roster.csv'}).first().getAttribute('value')
 await key('b.source').selectOption(roster)
 await key('match').selectOption('person')
 await run(/1 of 29 eligible/);
 await key('reuse').selectOption('0');
 await run(/203 measured/);
 await key('b.source').selectOption('weeklyReferral');
 await btn('run').click();
 await lab.getByText('Available records',{exact:true}).waitFor();
 assert.match(await lab.locator('#sl-output').innerText(),/filtered rows/);
 assert.deepEqual(errors,[]);
 console.log('PASS scoped fields, editable milestones, every session, date windows, reporting weeks, undated roster, partial input, saved studies and detail records');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
