// Synthetic regression fixtures only. Run with PLAYWRIGHT_MODULE and optionally BROWSER_CHANNEL.
'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const XLSX=require('../vendor/xlsx.full.min.js');
const root=path.resolve(__dirname,'..');
const mime={'.svg':'image/svg+xml','.css':'text/css','.js':'text/javascript','.html':'text/html','.png':'image/png','.json':'application/json'};
const url='http://localhost/apps/signal-tool/index.html';
function workbook(i){
 const book=XLSX.utils.book_new();
 const start='11/'+(1+7*i)+'/2026',end='11/'+(8+7*i)+'/2026';
 for(const [k,n] of ['Logins','Page Visits','# of Calls Listened','Specific Details'].entries()){
  if(i<0&&k!==2)continue;
  const rows=[['Info'],['Last 7 days',start+' 12:00 AM (UTC-04:00) - '+end+' 12:00 AM (UTC-05:00)'],k===3?['User','Object','Volume']:['User','Volume']];
  if(i<0){rows.splice(0,2);rows.push(['malformed@example.invalid','missing'])}
  for(const user of ['jamie.stone','cam.white','jordan.lee']){
   const email=user+'@example.invalid';
   if(k!==3)rows.push([email,10+k+i]);
   else for(let j=0;j<14;j++)rows.push([email,'Named page '+(j+1),j+1]);
  }
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(rows),n);
 }
 return {name:'Board'+i+'.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(XLSX.write(book,{bookType:'xlsx',type:'array'}))};
}
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{})});
 try{
  const p=await browser.newPage({viewport:{width:1366,height:768}});
  const issues=[];
  p.setDefaultTimeout(6500);
  p.on('pageerror',e=>{issues.push(e.message);console.error(e.stack)});
  p.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,160))});
  p.on('dialog',d=>d.accept());
  await p.context().route('**/*',async route=>{
   const uri=new URL(route.request().url()),file=path.resolve(root,'.'+decodeURIComponent(uri.pathname));
   if(uri.origin!=='http://localhost'||!file.startsWith(root+path.sep))return route.abort();
   try{await route.fulfill({body:await fs.readFile(file),contentType:mime[path.extname(file)]||'application/octet-stream'})}
   catch{await route.fulfill({status:404})}
  });
  const ready=()=>p.waitForFunction(()=>!/Reading|Refreshing/.test(document.querySelector('#connection').innerText)&&document.querySelector('#loadState').hidden);
  const click=s=>p.locator(s).first().click(),txt=s=>p.locator(s).first().innerText();
  const role=(k)=>'[data-board="'+k+'"]';
  await p.goto(url);await ready();
  const roster=[{id:'1',name:'Early import',members:['Jamie Stone','Cam White','Waiting Person']}];
  await p.setInputFiles('[data-su-file=roster]',{name:'teams.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,teams:roster}))});
  await click('[data-su-action=apply][data-v=merge]');
  assert.match(await txt('#usage'),/Waiting for data/);
  await p.evaluate(async()=>{
   await CoachToolsData.ready();CoachToolsStorage.setScope({mode:'all',label:'All people'});
   const weeklyRetail=[['Generated report'],['Representative Name','Job Coach','Sheet','Report Date','Consumer Appointment Rate','Consumer Appointments','Consumer Opportunities','Wiper Count','Wiper Jobs']];
   const weeklyReferral=[['Name','Sheet','Date','Consumer Appointments','Consumer Opportunities','Wipers Accepted','Wipers Asked','Wiper Count','Wiper Jobs']];
   const documentedCoaching=[['Job Coach','Associate Name','Date','Description','Coaching ID']];
   const checklist=[['Associate Name','Incident Date','Incident','Description','Date Served']];
   for(const [j,coach] of ['James Stone','Jules Stone','C. White','Jordan Lee'].entries()){
    const rep='Rep '+String.fromCharCode(65+j);
    for(let i=0;i<4;i++){
     const date='2026-11-'+String(1+i*7).padStart(2,'0');
     weeklyRetail.push([rep,coach,'Data',date,.999,[6,10,12,14][i],20,3,10]);
     weeklyReferral.push([rep,coach,date,2,20,1,5,3,10]);
    }
    documentedCoaching.push([coach,rep,'2026-11-12','Qualtrics and call review',j+'a'],[coach,rep,'2026-11-16','Another session',j+'b']);
    checklist.push([rep,'2026-11-12','Practice','Review','2026-11-16']);
   }
   for(const [key,aoa] of Object.entries({weeklyRetail,weeklyReferral,documentedCoaching,checklist})){
    const fileName=key+'.csv';
    await CoachToolsData.importDataset(key,{meta:{fileName},workbook:{sheets:['Data'],data:{Data:{aoa}}}},{originalFileName:fileName,scopeSnapshot:{mode:'all'}});
   }
  });
  await p.reload();await ready();
  const size=await p.evaluate(()=>[SignalModel.source.stats.length,SignalModel.source.events.length,SignalModel.source.checklist.length]);
  assert.deepEqual(size,[16,8,4]);
  assert.match(await txt('.sb-cash'),/52.5%/);
  await click('#sources');
  assert.equal(await p.locator('.sb-source').count(),4);
  await click('[data-dismiss]');
  await p.setInputFiles('[data-su-file=usage]',[workbook(0),workbook(1)]);
  await p.waitForFunction(()=>SignalUsage.getData().periods.length===2);
  assert.equal(await p.locator('#usage svg, #usage canvas').count(),0);
  assert.equal(await p.locator('#usage .sb-favorites li').count(),10);
  assert.equal(await p.locator('tr[data-account]').count(),3);
  assert.equal(await p.locator('[data-su=team] option').count(),2);
  assert.match(await txt('.sb-cash'),/50.0%/);
  const row='[data-account="jamie.stone@example.invalid"]';
  await click(row+' .sb-name');
  assert.equal(await p.locator('.sb-favorites li').count(),10);
  assert.match(await txt('.sb-favorites li'),/Named page 14/);
  await click(row+' [data-board=match]');
  await p.fill('[data-owner-find]','James');
  assert.equal(await p.locator('[data-owner-name] option').count(),1);
  await click(role('save'));
  assert.match(await txt(row),/50\.0%/);
  await click(row+' .sb-gain button');
  assert.match(await txt('.sb-right'),/35\.0 pp/);
  assert.match(await txt('.sb-right'),/100\.0%/);
  assert.equal(await p.locator('.sb-favorites').count(),0);
  await click('.sb-terms');await p.fill('#sb-term','call review');await click('[data-act=add]');
  assert.equal(await p.locator('.sb-tags button').count(),2);
  await click('.sb-dialog [type=submit]');
  assert.match(await txt('.sb-right'),/Matching sessions\s+1/);
  await click('.sb-terms');await click('[data-act=clear]');await click('.sb-dialog [type=submit]');
  assert.match(await txt('.sb-right'),/Matching sessions\s+2/);
  assert.equal(await txt('.sb-cash strong'),'50.0%');
  await click(role('summary'));await click(role('records'));assert.match(await txt('dialog'),/1 checklist records/);await p.keyboard.press('Escape');
  await p.selectOption('#lane','referral');await click('[data-kpi=Wipers]');
  await click(role('overall'));assert.equal(await txt('.sb-cash strong'),'20.0%');
  await p.selectOption('#lane','retail');assert.equal(await txt('.sb-cash strong'),'30.0%');
  await p.evaluate(()=>{
   const lane=document.getElementById('lane');
   for(const value of ['referral','retail','referral','retail']){lane.value=value;lane.dispatchEvent(new Event('change'))}
  });
  assert.equal(await txt('.sb-cash strong'),'30.0%');assert.equal(await p.evaluate(()=>SignalModel.source.lane),'retail');
  await click('[data-kpi=Cash]');
  await p.reload();await ready();
  await p.setInputFiles('[data-su-file=usage]',workbook(1));await p.waitForFunction(()=>SignalUsage.getData().periods.length===1);
  assert.match(await txt(row),/50\.0%/);assert.match(await txt('.sb-terms'),/All coachings/);
  await p.setInputFiles('[data-su-file=after]',workbook(-1));await p.waitForFunction(()=>SignalUsage.getData().periods.length===2);
  assert.equal(await p.evaluate(()=>SignalModel.fallback),true);
  assert.match(await txt('.sb-cash'),/52\.5%/);
  assert.match(await txt('.sb-message'),/No matching full weeks/);
  assert.match(await txt('.su-alert'),/Unavailable/);
  assert.equal(await p.evaluate(()=>Object.values(SignalModel.maps[SignalUsage.getData().afterId])[0].den),0,'An undated board must not receive dated evidence for trends');
  assert.equal(await p.evaluate(()=>SignalUsage.getData().periods.at(-1).users[0].logins),null);
  await click('[data-board=reference][data-id=aligned]');
  assert.doesNotMatch(await txt('.sb-cash'),/52\.5%/);
  await p.selectOption('[data-su=afterId]',await p.evaluate(()=>SignalUsage.getData().periods[0].id));
  assert.equal(await txt('.sb-cash strong'),'50.0%');
  await click('#demo');await p.waitForFunction(()=>document.querySelectorAll('tr[data-account]').length===12);
  assert.equal(await p.locator('.sb-favorites li').count(),10);
  await click(role('outlierPage'));
  assert.match(await txt('#sb-outliers'),/Local performance explorer/);
  await click('[data-case=mix]');assert.ok(await p.locator('[data-coach-analysis=mix] .sb-out-plot').count()>0);
  await p.keyboard.press('Escape');
  await click('[data-case=calls]');assert.ok(await p.locator('[data-coach-analysis=calls] .sb-out-plot').count()>1);
  await p.keyboard.press('Escape');
  await p.check('[data-board-field=out]');assert.ok((await p.locator('tr[data-account]').count())<12);
  await p.uncheck('[data-board-field=out]');
  await p.fill('[data-su-query]','Jordan,Robin');assert.equal(await p.locator('tr[data-account]').count(),2);
  await p.fill('[data-su-query]','');
  await click('[data-su-pin]');await click(role('pins'));assert.equal(await p.locator('tr[data-account]').count(),1);
  await click(role('pins'));
  await click('#nav [data-go=history]');assert.ok(await p.locator('#history svg').count()>0);
  await click('#nav [data-go=usage]');await click('[data-su-action=research]');
  await p.fill('#rs-include','wipers');await click('[data-rs=apply]');assert.match(await txt('#rs-outcomes'),/matching sessions/);
  await click('#nav [data-go=analytics]');assert.ok((await p.locator('#analysisMount').innerText()).length>100);
  const legacy=await p.evaluate(()=>[...SignalNavigation.legacy].filter(x=>x!=='audit'));
  for(const key of legacy){
   await p.evaluate(key=>signalNavigate(key),key);
   await p.waitForFunction(key=>document.body.dataset.tab===key,key);
   await p.waitForFunction(()=>document.querySelector('#original').contentDocument?.querySelector('.sidebar nav [data-page].active,.sidebar nav [aria-current="page"]')!=null);
   const f=p.frames()[1];
   await f.waitForFunction(key=>document.querySelector('.sidebar nav button[data-page="'+key+'"]')?.matches('.active,[aria-current="page"]'),key);
   assert.equal(await f.locator('.sidebar').isVisible(),false);
   assert.ok((await f.locator('#page').innerText()).trim().length>10);
  }
  await p.evaluate(()=>signalNavigate('library'));
  const room=p.frames()[1];
  await room.locator('[data-lib-example]').first().click();
  await room.click('[data-audience=none]');assert.ok(await room.isDisabled('#buildDailyBtn'));
  await room.click('[aria-label="Select only Director C"]');
  await room.fill('#rsGroupSearch','Director A');await room.click('[data-audience=add]');
  assert.equal(await room.locator('[data-workspace-group]:checked').count(),2);
  await room.fill('#rsGroupSearch','');await room.click('#buildDailyBtn');
  await room.waitForSelector('#saReview');
  assert.deepEqual(await room.evaluate(()=>UI.reports.map(r=>[r.groupName,r.rate.absolute])),[['Director A',3],['Director C',2]]);
  await room.click('[data-sa-step="1"]');assert.equal(await room.evaluate(()=>UI.report.groupName),'Director C');
  await room.click('[data-sa-step="-1"]');assert.equal(await room.evaluate(()=>UI.report.groupName),'Director A');
  await room.click('#rsToggleSetup');
  assert.equal(await room.locator('[data-workspace-group]:checked').count(),2);
  await room.selectOption('#workspaceGroupMode','combined');await room.click('#buildDailyBtn');
  await room.waitForFunction(()=>UI.reports.length===1);
  assert.equal(await room.evaluate(()=>UI.report.rate.absolute),2.5);
  await room.click('#rsToggleSetup');
  await room.selectOption('#workspaceGroupMode','all');await room.click('#buildDailyBtn');
  await room.waitForFunction(()=>UI.reports.length===3);
  assert.deepEqual(await room.evaluate(()=>UI.reports.map(r=>r.rate.absolute)),[3,-1,2]);
  console.log('PASS native three-director example, filtered set, separate and rolled-up results, section navigation');
  await p.evaluate(()=>signalNavigate('usage'));await click('#demo');await ready();
  assert.equal(await p.locator('tr[data-account]').count(),3);
  assert.equal(await txt('.sb-cash strong'),'50.0%');
  assert.deepEqual(issues,[]);
  console.log('PASS four shared sources, both lanes, original board JSON, real XLSX ingestion, manual links, editable terms, outcomes, 10 pages, research, all 14 report workspace destinations');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
