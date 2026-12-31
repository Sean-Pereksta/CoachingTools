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
 const sky=()=>page.locator('.hz-sky').evaluate(el=>el.getAnimations({subtree:true}).map(a=>a.playState));
 await page.emulateMedia({reducedMotion:'no-preference'});
 const moving=await sky();assert.ok(moving.length>=3&&moving.every(x=>x==='running'));
 await page.click('#hzMotion');
 assert.ok((await sky()).every(x=>x==='paused'));
 await page.reload();await page.waitForFunction(()=>document.getElementById('startupSplash').hidden);
 assert.equal(await page.locator('#hzMotion').innerText(),'Play sky');
 await page.click('#hzMotion');await page.emulateMedia({reducedMotion:'reduce'});
 await page.waitForFunction(()=>document.querySelector('#hzMotion').disabled);assert.deepEqual(await sky(),[]);
 await page.emulateMedia({reducedMotion:'no-preference'});await page.waitForFunction(()=>!document.querySelector('#hzMotion').disabled);
 await page.click('#hzResearch');
 const f=page.frameLocator('iframe').first();
 const rail=f.locator('#ri > aside'),view=x=>f.locator('[data-cw-mode="'+x+'"]');
 await rail.locator('[data-act=activity]').click();
 assert.equal(await rail.locator('[data-act=modules]').count(),0);
 assert.ok((await sky()).every(x=>x==='paused'),'Background pauses inside apps');
 await f.locator('#ca .ca-chart').waitFor();
 const ca=k=>f.locator('#ca [data-ca="'+k+'"]');
 const save=async name=>{
  const form=f.locator('.cw-dialog');
  await form.locator('[name=titleText]').fill(name);
  await form.locator('[name=collection]').fill('Quality research');
  await form.locator('[type=submit]').click();
  await form.waitFor({state:'detached'});
  await f.locator('#cw-message [data-cw=locate]').waitFor();
 };
 await view('builder').click();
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
 await btn('save').click();await save('Reporting weeks');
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
 await view('overview').click();
 await ca('terms').fill('Qualtrics');
 await ca('weeks').selectOption('3');
 await ca('level').selectOption('Written');
 await ca('days').selectOption('14');
 await f.locator('#ca [data-ca-action=save]').click();await save('Warnings per coach');
 await view('builder').click();
 assert.equal(await key('b.source').inputValue(),'weeklyReferral','Switching views keeps the edited draft');
 await view('overview').click();assert.equal(await ca('terms').inputValue(),'Qualtrics');
 await f.locator('#cw-message').waitFor({state:'hidden'});
 await f.locator('#cw [data-cw=library]').click();
 const shelf=f.locator('#ri-shelf'),card=kind=>shelf.locator('[data-coaching="'+kind+'"]').first();
 await card('overview').waitFor();
 assert.equal(await shelf.locator('[data-coaching]').count(),2);
 assert.equal(await f.locator('#ri-filters [data-i=coaching]').getAttribute('aria-pressed'),'true');
 assert.match(await shelf.innerText(),/Reporting weeks/);assert.match(await shelf.innerText(),/Warnings per coach/);
 await card('builder').locator('[data-act=coachingStar]').click();
 await f.locator('#ri-filters [data-i=favorites]').click();
 assert.equal(await shelf.locator('[data-coaching]').count(),1);
 await f.locator('#ri-filters [data-i=study]').click();
 await f.locator('#ri-library').fill('Quality research');assert.equal(await shelf.locator('[data-coaching]').count(),2);
 await card('builder').locator('[data-act=coachingRun]').click();
 await lab.locator('.sl-results').waitFor();
 assert.match(await lab.locator('.sl-results').innerText(),/203 measured/);
 await f.locator('.ri-back').click();
 assert.equal(await f.locator('#ri-library').inputValue(),'Quality research');
 await card('overview').locator('[data-act=coachingOpen]').click();await f.locator('#ca .ca-chart').waitFor();
 assert.equal(await ca('level').inputValue(),'Written');assert.equal(await ca('weeks').inputValue(),'3');
 assert.equal(await ca('terms').inputValue(),'Qualtrics');assert.equal(await ca('days').inputValue(),'14');
 await view('builder').click();
 assert.equal(await key('a.filters.0.value').inputValue(),'Qualtrics');assert.equal(await key('after').inputValue(),'14');
 assert.equal(await key('b.warning').inputValue(),'Written');
 await rail.locator('[data-act=home]').click();
 assert.equal(await f.locator('.ri-shelf [data-coaching]').count(),2);
 await page.evaluate(()=>{
  const key='allStar.modular.studies.1', saved=JSON.parse(localStorage.getItem(key));
  localStorage.setItem(key,JSON.stringify([{name:'Older setup',config:saved[0].config},null,{invalid:true},...saved]));
 });
 await rail.locator('[data-act=saved]').click();
 assert.equal(await shelf.locator('[data-coaching]').count(),3);
 await f.locator('#ri-library').fill('Older setup');
 await card('builder').locator('[data-act=coachingRun]').click();await lab.locator('.sl-results').waitFor();
 assert.match(await lab.locator('.sl-results').innerText(),/203 measured/);
 await btn('save').click();await save('Renamed older setup');
 await f.locator('#cw-message [data-cw=locate]').click();
 assert.equal(await shelf.locator('.ri-just-saved').count(),1);
 assert.match(await shelf.locator('.ri-just-saved').innerText(),/Renamed older setup/);
 assert.equal(await shelf.locator('[data-coaching]').count(),3);
 await f.locator('#ri-library').fill('Renamed older setup');
 await card('builder').locator('summary').click();
 page.once('dialog',d=>d.accept());
 await card('builder').locator('[data-act=coachingRemove]').click();
 await f.locator('#ri-library').fill('');
 assert.equal(await shelf.locator('[data-coaching]').count(),2);
 await page.click('[data-action=minimize-app]');
 await page.waitForFunction(()=>!document.querySelector('#desktop').hidden);
 assert.ok((await sky()).every(x=>x==='running'),'Sky resumes when the desktop returns');
 await page.reload();await page.waitForFunction(()=>document.getElementById('startupSplash').hidden);
 if(await page.locator('#desktop').isHidden())await page.click('[data-action=minimize-app]');
 await page.click('[data-action=upload-help]');await page.fill('#hzQuestion','Where are my saved coaching studies?');
 await page.locator('#hzAnswers button').first().click();
 await f.locator('#ri-shelf [data-coaching]').first().waitFor();
 assert.equal(await shelf.locator('[data-coaching]').count(),2);
 await card('overview').locator('[data-act=coachingRun]').click();await f.locator('#ca .ca-chart').waitFor();
 assert.equal(await ca('terms').inputValue(),'Qualtrics');
 console.log('PASS shared Library, recent studies, favorite, search, folders, saved overview, preserved drafts, re-run, legacy setups and scoped navigation');
 assert.deepEqual(errors,[]);
 console.log('PASS scoped fields, editable milestones, every session, date windows, reporting weeks, undated roster, partial input, saved studies and detail records');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
