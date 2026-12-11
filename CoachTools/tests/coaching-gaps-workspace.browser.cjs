'use strict';
// Run with Node + Playwright. CHROMIUM_PATH may point to an installed Chromium.
// Synthetic imports live only in an isolated browser context. No live network.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const mime = {'.svg':'image/svg+xml','.css':'text/css','.js':'text/javascript','.html':'text/html','.webp':'image/webp','.png':'image/png','.json':'application/json'};
async function seed() {
  await CoachToolsData.ready();
  CoachToolsStorage.setScope({mode:'all',label:'All people'});
  const headers = ['Date','Sheet','Name','Consumer Appointments','Consumer Opportunities','Wiper Count','Wiper Jobs','Wipers Accepted','Wipers Asked'];
  const retail = [[...headers,'Insurance Appointments','Insurance Opportunities','Commercial Appointments','Commercial Opportunities']], referral = [headers];
  const qa = [['Agent Name','Team','Interaction Start Time','Score','Agent Has Read']];
  const date = i => new Date(Date.UTC(2026,9,4+i)).toLocaleDateString('en-US',{timeZone:'UTC'});
  for (let i=0; i<9; i++) {
    const day = date(7*i);
    // A declining Wiper trend triggers the cross-KPI alert on the Cash timeline.
    retail.push([day,'Jordan Lee','Avery Reed',[9,10,8,5,11,12,13,10,14][i],20,[4,4,4,4,8,7,6,5,4][i],20,9,10],
      [day,'Jordan Lee','Blair Ellis',18+i%3,30,8,30,1,10],
      [day,'Casey Hall','Sam Rivera',9+i%4,30,6,30,1,10,19,20,8,10]);
    referral.push([day,'Taylor Park','Morgan Wells',0,0,8,10,3,20],
      [day,'Taylor Park','Drew Lane',0,0,9,10,7,20]);
    for(const [rep,team] of [['Avery Reed','Jordan Lee'],['Blair Ellis','Jordan Lee'],['Morgan Wells','Taylor Park']]) {
      qa.push([rep,team,day,80+i,'Yes'],[rep,team,date(7*i+6),84+i,'No']);
    }
  }
  const coaching = [['Associate Name','Job Coach','Date','Coaching Type Multi','Coaching Type','Description'],
    ['Avery Reed','Jordan Lee','10/25/2026','Appt Rate','1:1 Coaching','Private session on confirming next steps'],
    ['Avery Reed','Jordan Lee','11/03/2026','Appt Rate','1:1 Coaching','Practice the follow-up question'],
    ['Avery Reed','Jordan Lee','11/07/2026','Call Quality','1:1 Coaching','Listen and confirm'],
    ['Morgan Wells','Taylor Park','11/08/2026','Wipers','1:1 Coaching','Discuss replacement timing'],
    ['Sam Rivera','Casey Hall','10/25/2026','Appt Rate','1:1 Coaching','Review appointment conversion'],
    ['Sam Rivera','Casey Hall','12/05/2026','Wipers','1:1 Coaching','Review offer']];
  const checklist = [['Coach Assigned','Associate Name','Incident Date','Date Served','Action Taken','Incident','Corrective','Description'],
    ['Jordan Lee','Avery Reed','10/24/2026','10/24/2026','Served','Appointment behavior','Written warning','Confidential checklist'],
    ['Jordan Lee','Blair Ellis','11/30/2026','11/30/2026','Served','Appointment behavior','Written warning','Follow up with Blair']];
  for (const [key,name,aoa] of [
    ['weeklyRetail','Retail Weekly',retail],['weeklyReferral','Referral Weekly',referral],
    ['qa','QA',qa],['documentedCoaching','Documented Coaching',coaching],['checklist','Checklist',checklist]
  ]) {
    const fileName = name+'.csv';
    await CoachToolsData.importDataset(key,{meta:{fileName},workbook:{sheets:['Data'],data:{Data:{aoa}}}},
      {originalFileName:fileName,scopeSnapshot:{mode:'all'}});
  }
}
async function run(){
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:980},timezoneId:'America/New_York',reducedMotion:'reduce'});
    await page.clock.setFixedTime(new Date('2026-12-10T17:00:00Z'));
    page.setDefaultTimeout(5500);
    const errors=[];
    page.on('pageerror',e=>{console.log(e);errors.push(e.message)});
    await page.context().route('**/*',async route=>{
      const url=new URL(route.request().url());
      const file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
      if(url.origin!=='http://localhost'||!file.startsWith(root+path.sep)) return route.abort();
      try {
        const body=await fs.readFile(file);
        return route.fulfill({body,contentType:mime[path.extname(file)]||'application/octet-stream'});
      } catch {
        console.log('missing',url.pathname);
        return route.fulfill({status:404});
      }
    });
    await page.goto('http://localhost/apps/coaching-gaps.html');
    await page.evaluate(seed);
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('#dockHint')?.textContent.startsWith('Loaded')&&!sharedReloadJob);
    const snap=async name=>{
      if(process.env.CG_SCREENSHOTS) await page.screenshot({path:path.join(process.env.CG_SCREENSHOTS,name+'.png'),animations:'disabled'});
    };
    await page.locator('#cgHome [data-page=timelines]').click({trial:true});
    await snap('menu');
    const content=page.locator('#cgContent');
    const go=name=>page.click('[data-page="'+name+'"]:visible');
    assert.equal(await page.locator('#cgHome img').evaluateAll(es=>es.filter(e=>e.naturalWidth>0).length),4);
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.setViewportSize({width:1440,height:980});
    await go('timelines');
    await page.selectOption('#teamSel','Jordan Lee');
    await page.click('[data-preset=cash]');
    await page.fill('#repSearch','Avery');
    const timeline=page.locator('[data-timeline-rep="Avery Reed"]');
    // 50 to 40 is exactly ten points. Two other drops are fifteen points.
    // The partial week with no measurement must not count as another drop.
    assert.deepEqual(await timeline.locator('.ct-drop').allTextContents(),['−10.0 pp','−15.0 pp','−15.0 pp']);
    assert.equal(await timeline.locator('.ct-fall').count(),3);
    assert.equal(await timeline.locator('.ct-ring').count(),3);
    const gains=timeline.locator('.ct-gain');
    assert.equal(await gains.count(),2);
    assert.match(await gains.nth(0).innerText(),/\+30\.0 pp/);
    assert.match(await gains.nth(1).innerText(),/\+20\.0 pp/);
    assert.equal(await timeline.locator('.ct-rise').count(),2);
    assert.equal(await timeline.locator('.ct-burst').count(),2);
    const wins=timeline.locator('.ct-win');
    // Both gains reach a new window high. Only the first crosses the goal.
    assert.deepEqual(await wins.first().locator('.ct-awards span').allTextContents(),['Goal met','New high']);
    assert.deepEqual(await wins.last().locator('.ct-awards span').allTextContents(),['New high']);
    assert.match(await wins.first().getAttribute('aria-label'),/Reached goal.*Highest measured/);
    assert.doesNotMatch(await wins.last().getAttribute('aria-label'),/Reached goal/);
    assert.equal(await timeline.locator('.ct-arrive').count(),0);
    assert.equal(await timeline.locator('.ct-drop').first().evaluate(el=>
      el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length),0);
    const concern=timeline.locator('[data-recent-alert]');
    await concern.locator('img').evaluate(img=>img.decode());
    await concern.press('Enter');
    assert.ok(await page.locator('.recentTrendChart').isVisible());
    assert.match(await page.locator('.recentTrendDialog').innerText(),/Wipers/i);
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('.recentTrendChart').isHidden());
    await page.click('[data-preset=callQuality]');
    const busy=timeline.locator('.weekOrbCol').filter({has:page.locator('.weekOrb.coaching')});
    const icons=busy.locator('.weekOrb');
    assert.equal(await icons.count(),3);
    const col=await busy.boundingBox();
    for(const icon of await icons.all()){
      const rect=await icon.boundingBox();
      assert.ok(rect.width>=38&&rect.height>=38);
      assert.ok(rect.x>=col.x&&rect.x+rect.width<=col.x+col.width);
      await icon.click();
      assert.ok(await page.locator('#itemModalOverlay').isVisible());
      await page.click('#itemModalClose');
    }
    await page.click('[data-preset=cash]');
    const week=page.locator('[data-cd-week="2026-10-18"]');
    assert.match(await week.getAttribute('title'),/-10\.67 pp/);
    await week.press('Enter');
    const detail=await content.innerText();
    assert.match(detail,/Oct 18 .* Oct 24/i);
    assert.match(detail,/28 \/ 50/);
    assert.match(detail,/20 \/ 30/);
    assert.match(detail,/QA monitors · 2/);
    assert.match(detail,/Checklist · 1/);
    await page.click('#cgBack');
    assert.equal(await page.inputValue('#repSearch'),'Avery');
    assert.equal(await page.inputValue('#teamSel'),'Jordan Lee');
    await go('home');
    await go('overview');
    assert.equal(await content.locator('[data-field=team]').inputValue(),'Jordan Lee');
    const cards=content.locator('.d-metric');
    const keys=()=>cards.evaluateAll(nodes=>nodes.map(n=>n.dataset.lane+'/'+n.dataset.metric));
    const retail=['retail/consumerRate','retail/wiperRate','retail/callQuality'];
    const referralKeys=['referral/wiperRate','referral/callQuality'];
    assert.deepEqual(await keys(),retail);
    assert.deepEqual(await cards.locator('.d-big').allTextContents(),['68.0%','24.0%','90.0%']);
    // Wipers rose on the eight-week fitted line but slipped from 26% to 24% this week.
    const movement=async (card,selector)=>{
      const value=(await card.locator(selector).innerText()).replace(/\u2212/g,'-');
      return Number(value.match(/[+-]?\d+(?:\.\d+)?/)?.[0]);
    };
    assert.ok(Math.abs(await movement(cards.nth(1),'.d-trend-value')-5/3)<.05);
    assert.equal(await movement(cards.nth(1),'.d-week-value'),-2);
    assert.equal(await movement(cards.nth(2),'.d-trend-value'),7);
    assert.equal(await movement(cards.nth(2),'.d-week-value'),1);
    assert.equal(await cards.locator('.d-week-links button').count(),24);
    await snap('dashboard');
    await cards.first().locator('.d-week-links button').nth(1).press('Enter');
    assert.equal(await content.locator('[data-field=start]').inputValue(),'2026-10-18');
    assert.equal(await content.locator('[data-field=finish]').inputValue(),'2026-10-24');
    assert.match(await content.locator('[aria-sort=descending]').innerText(),/Impact on team rate/);
    const signed=content.getByRole('button',{name:'Explain Avery Reed impact on team rate'});
    assert.match(await signed.innerText(),/-10\.67 pp/);
    await signed.click();
    assert.match(await content.innerText(),/Team without rep/);
    await page.click('#cgBack');
    await page.click('#cgBack');
    await cards.nth(1).getByText('Team health →').click();
    assert.equal(await content.locator('[data-field=pair]').inputValue(),'retail/wiperRate');
    await page.click('#cgBack');
    const teamPicker=content.locator('[data-field=team]');
    await teamPicker.selectOption('Taylor Park');
    assert.deepEqual(await keys(),referralKeys);
    await teamPicker.selectOption('');
    assert.deepEqual(await keys(),[...retail,'retail/insuranceRate','retail/commercialRate',...referralKeys]);
    for(const card of await cards.all()){
      assert.ok(await card.locator('.d-trend-value').isVisible());
      assert.ok(await card.locator('.d-week-value').isVisible());
      const painted=await card.locator('h3').evaluate(async el=>{
        const url=getComputedStyle(el).backgroundImage.match(/url\("([^"]+)"\)/)?.[1];
        if(!url)return false;
        const image=new Image();
        image.src=url;
        await image.decode();
        return image.naturalWidth>0;
      });
      assert.ok(painted,'Every Overview KPI needs loaded header artwork');
    }
    await content.locator('[data-metric=insuranceRate]').getByText('Team impact →').click();
    assert.equal(await content.locator('[data-field=pair]').inputValue(),'retail/insuranceRate');
    assert.match(await content.locator('tbody').innerText(),/95\.0%/);
    for(const metric of ['insuranceRate','commercialRate']){
      await content.locator('[data-focus=pick-'+metric+']').click();
      await content.getByRole('button',{name:'Sam Rivera',exact:true}).click();
      assert.equal(await content.locator('[data-field=type] option:checked').innerText(),'Appt Rate (Quick Focus)');
      await content.locator('[data-field=window]').selectOption('all');
      assert.match(await content.locator('.cd-list').innerText(),/Review appointment conversion/);
      assert.doesNotMatch(await content.locator('.cd-list').innerText(),/Review offer/);
      await page.click('#cgBack');
    }
    await page.click('#cgBack');
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.setViewportSize({width:1440,height:980});
    await teamPicker.selectOption('Jordan Lee');
    await content.getByRole('button',{name:/Cash Appointment Rate/}).click();
    const themes=new Set();
    for(const metric of ['wiperRate','callQuality','consumerRate']){
      const pick=content.locator('[data-focus=pick-'+metric+']');
      await pick.click();
      assert.equal(await pick.getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('body').getAttribute('data-cg-metric'),metric);
      themes.add(await content.locator('th').first().evaluate(el=>getComputedStyle(el).backgroundColor));
    }
    assert.equal(themes.size,3);
    assert.doesNotMatch(await content.innerText(),/response rank/i);
    const row=content.locator('tbody tr').filter({hasText:'2026-10-18'});
    assert.match(await row.innerText(),/In time/);
    await row.getByRole('button',{name:/2026-10-25/}).click();
    const session=content.locator('button[data-event]').filter({hasText:'Private session'}).first();
    await session.click();
    const chart=await content.innerText();
    assert.match(chart,/27 \/ 60/);
    assert.match(chart,/36 \/ 60/);
    assert.match(chart,/\+15\.00 pp/);
    assert.match(chart,/overlap/i);
    await content.locator('[data-field=window]').selectOption('all');
    await content.getByRole('button',{name:/Select .*Nov 3/}).press('Enter');
    assert.match(await content.innerText(),/35 \/ 60/);
    await session.click();
    await content.locator('[data-sessions]').evaluate(el=>el.scrollIntoView());
    await snap('effectiveness');
    await page.click('#cgBack');
    assert.ok(await row.isVisible());
    await go('roster');
    const sort=content.getByRole('button',{name:/Impact on team rate/});
    await sort.click();
    const first=()=>content.locator('tbody tr').first().locator('td').first().innerText();
    const original=await first();
    await sort.click();
    assert.notEqual(await first(),original);
    await content.locator('[data-focus=pick-consumerRate]').click();
    await content.locator('[data-field=span]').selectOption('8');
    const effect=content.getByRole('button',{name:'Coaching effectiveness for Avery Reed'});
    assert.match(await effect.getAttribute('class'),/d-effect-positive/);
    assert.match(await effect.innerText(),/2 measured rep-weeks/);
    assert.ok(await content.locator('.d-effect-neutral').count()>0);
    await effect.click();
    assert.ok(await content.locator('.d-session-panel').isVisible());
    await content.getByRole('button',{name:/Close chart/}).click();
    assert.equal(await content.locator('.d-session-panel').count(),0);
    await go('health');
    const healthPeriod=content.locator('[data-field=healthWeek]');
    assert.equal(await healthPeriod.inputValue(),'');
    assert.match(await content.locator('.ch-lead').innerText(),/Change vs prior 60 days/);
    const pointCount=await content.locator('.d-trend-weeks button').count();
    assert.ok(pointCount>=9);
    await healthPeriod.selectOption('2026-11-01');
    assert.match(await content.locator('.ch-lead').innerText(),/Change vs prior week/);
    assert.equal(await content.locator('.d-trend-weeks button').count(),1);
    await healthPeriod.selectOption('');
    assert.equal(await content.locator('.d-trend-weeks button').count(),pointCount);
    const disclosure=content.locator('.ch-disclose').first();
    if(await disclosure.getAttribute('aria-expanded')!=='true')await disclosure.click();
    assert.equal(await disclosure.getAttribute('aria-expanded'),'true');
    assert.ok(await content.locator('.ch-heat-tile').first().isVisible());
    assert.equal(await content.locator('#crSummary').count(),1);
    const groups=content.locator('#crSummary button[data-priority-group]');
    const people=page.locator('dialog.cr-people[open]');
    assert.equal(await groups.count(),4);
    let populated;
    for(const group of await groups.all()){
      const expected=Number(await group.locator('strong').first().innerText());
      await group.press('Enter');
      await people.waitFor();
      const names=people.locator('button.cr-rep');
      assert.equal(await names.count(),expected);
      assert.equal(new Set(await names.allTextContents()).size,expected);
      if(!expected)assert.match(await people.innerText(),/No representatives match/);
      if((await group.innerText()).includes('Checklist follow-up')){
        assert.equal(expected,1);
        assert.match(await names.innerText(),/Blair Ellis/);
      }
      if(expected)populated=group;
      await page.keyboard.press('Escape');
      await people.waitFor({state:'hidden'});
      assert.ok(await group.evaluate(el=>document.activeElement===el));
    }
    assert.ok(populated,'At least one priority group must contain a representative');
    await populated.click();
    const person=people.locator('button.cr-rep').first();
    const personName=(await person.innerText()).match(/Avery Reed|Blair Ellis/)[0];
    await person.click();
    await page.waitForFunction(()=>CG.page==='details');
    assert.ok((await content.innerText()).includes(personName));
    await page.click('#cgBack');
    await groups.first().waitFor();
    if(await people.isVisible())await page.keyboard.press('Escape');
    const mentions=content.locator('[data-focus=practice-mentions]');
    assert.equal(await mentions.getAttribute('aria-pressed'),'false');
    await mentions.click();
    assert.match(await content.locator('#chCoaching').innerText(),/1:1 Coaching/);
    await content.locator('#chCoaching .ch-heat-tile').first().click();
    assert.equal(await content.locator('.ch-outcome mark').first().innerText(),'Practice');
    assert.doesNotMatch(await content.locator('.ch-outcome').innerText(),/Private session/);
    await mentions.click();
    await content.locator('[data-focus^=w2026]').last().click();
    await go('home');
    await go('employee');
    await content.locator('[data-lane=retail]').click();
    await content.locator('[data-find]').fill('Jordan Lee');
    await content.locator('#cge-matches').getByText('Avery Reed - Jordan Lee').click();
    assert.equal(await content.locator('[data-field=rep]').inputValue(),'Avery Reed');
    await content.locator('[data-field=context]').check();
    assert.ok(await content.locator('.cge-normal [data-review=unread]').count());
    const employeeCash=content.locator('[data-employee-metric=consumerRate]');
    await employeeCash.locator('button[data-cge-date="2026-10-25"]').click();
    assert.match(await employeeCash.innerText(),/\+15\.0 pp/);
    await employeeCash.locator('[data-cge-back]:visible').click();
    assert.ok(await employeeCash.locator('.cge-normal').isVisible());
    const launch=content.getByRole('button',{name:'Start presentation',exact:true});
    assert.ok(await launch.isEnabled());
    await content.locator('[data-configure-show]').click();
    assert.ok(await content.locator('.cge-builder').evaluate(el=>el===document.activeElement));
    await content.locator('[data-choice=selected][value=wiperRate]').uncheck();
    await content.locator('[data-choice=sessions][value="consumerRate|2026-11-03"]').uncheck();
    const [deck]=await Promise.all([page.waitForEvent('popup'),content.locator('[data-action=summary]').click()]);
    await deck.waitForSelector('.cge-slide:visible');
    assert.equal(await deck.evaluate(()=>window.opener),null);
    assert.doesNotMatch(await deck.content(),/Jordan Lee|Blair Ellis|Sam Rivera|Wiper Rate|Private session|Confidential checklist|Written warning|Nov 3, 2026 coaching/i);
    assert.ok(await deck.locator('.cge-slide:visible .cge-movement').isVisible());
    assert.ok(await deck.locator('.cge-slide:visible .cge-delta').count()>1);
    await deck.keyboard.press('ArrowRight');
    assert.match(await deck.locator('.cge-slide:visible').innerText(),/Month by month/);
    await deck.keyboard.press('ArrowRight');
    assert.match(await deck.locator('.cge-slide:visible').innerText(),/\+15\.0 pp/);
    await deck.emulateMedia({media:'print'});
    assert.equal(await deck.locator('.cge-slide:visible').count(),await deck.locator('.cge-slide').count());
    await deck.close();
    await snap('employee');
    // Capture the print request without opening an OS dialog, then render the same document to PDF.
    await page.evaluate(()=>{
      const open=window.open.bind(window);
      window.open=(...args)=>{
        const popup=open(...args);
        popup.print=()=>{ popup.printRequested=true; };
        return popup;
      };
    });
    const [report]=await Promise.all([page.waitForEvent('popup'),content.locator('[data-action=print]').click()]);
    await report.waitForFunction(()=>window.printRequested && document.styleSheets.length);
    await report.waitForLoadState('networkidle');
    await report.locator('.cge-panel').first().evaluate(el=>el.scrollIntoView());
    if(process.env.CG_SCREENSHOTS) await report.screenshot({path:path.join(process.env.CG_SCREENSHOTS,'presentation.png'),animations:'disabled'});
    await report.emulateMedia({media:'print'});
    const output=await report.locator('main').innerText();
    assert.match(output,/Avery Reed/);
    assert.match(output,/Cash Appointment Rate/);
    assert.doesNotMatch(await report.content(),/Blair Ellis|Sam Rivera|Private session|Confidential checklist|Written warning|Coach rankings/i);
    const pdf=await report.pdf({printBackground:true});
    assert.equal(pdf.subarray(0,4).toString(),'%PDF');
    await report.close();
    await content.locator('[data-lane=referral]').click();
    await content.locator('[data-field=rep]').selectOption('Morgan Wells');
    const referral=await content.innerText();
    assert.match(referral,/15\.0+%/);
    assert.equal(await page.evaluate(()=>CGData.period('retail','Jordan Lee','wiperRate','2026-10-18','2026-10-24','Avery Reed').rate),0.2);
    await go('home');
    await go('analysis');
    await go('list');
    assert.ok(await page.locator('#listAnalysisUpload').count());
    await go('home');
    await go('overview');
    await go('impact');
    const impact=page.frameLocator('#cgImpact iframe').frameLocator('#kpiFrame');
    await impact.locator('#coachSel').selectOption('Jordan Lee');
    await page.click('#cgUseScope');
    assert.match(await page.locator('#cgScenarioHint').innerText(),/Jordan Lee/);
    assert.equal(await impact.locator('#coachSel').inputValue(),'Jordan Lee');
    await impact.locator('#scenarioHealth').waitFor();
    const [download]=await Promise.all([page.waitForEvent('download'),impact.locator('#exportPdf').click()]);
    assert.equal((await fs.readFile(await download.path())).subarray(0,4).toString(),'%PDF');
    await impact.getByRole('button',{name:'Open coaching history for Avery Reed'}).click();
    await impact.locator('#sharedRepLink').click();
    await content.getByText('Avery Reed',{exact:true}).first().waitFor();
    assert.match(await content.innerText(),/Impact on team rate/);
    await page.click('#cgBack');
    assert.equal(await impact.locator('#coachSel').inputValue(),'Jordan Lee');
    assert.ok(await impact.locator('#sharedRepLink').isVisible());
    assert.deepEqual(errors,[]);
    console.log('Coaching Gaps browser workflow passed, including both lanes, scoped PDF, KPI export and shared details.');
  } finally { await browser.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1});

