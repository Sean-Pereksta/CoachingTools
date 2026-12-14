'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true});
 try{
  const p=await browser.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(12000);
  await p.goto(require('node:url').pathToFileURL(path.resolve(__dirname,'..',process.env.STUDIO_PORTABLE?'dist/All-Star-Portable.html':'allstar.html')).href);
  await p.waitForFunction(()=>state.startup.completed);
  await p.evaluate(()=>{
  const headers=['Representative','Coach','Coaching Date','Coaching Description','Region','Session ID'];
  const events=[['John Doe','Coach A','2026-11-11','Appointment Rate appointment rate','West','a'],['John Doe','Coach A','2026-11-15','other','West','b'],['Jane Smith','Coach B','2026-11-12','Appointment Rate','East','c']];
  state.data.documented_coaching={headers,rows:events.map(row=>Object.fromEntries(headers.map((h,i)=>[h,row[i]])))};
  const h=['Name','Sheet','Date','Consumer Appointments','Consumer Opportunities','Market'];
  const rows=['John Doe','Jane Smith','Joe Miller'].flatMap((name,i)=>['2026-10-11','2026-10-18','2026-11-01','2026-11-08','2026-11-15','2026-11-29','2026-12-06'].map((date,j)=>({Name:name,Sheet:i===1?'Coach B':'Coach A',Date:date,'Consumer Appointments':[200,210,220,240,225,225,228][j],'Consumer Opportunities':500,Market:'Ohio'})));
  const config=AllStarDatedStats.defaultConfig('weeklyRetail',h,rows);config.calendar={reviewed:true,frequency:'week',label:'beginning'};
  state.data.weeklyRetail={headers:h,rows,config};
  });
  const click=(a,i='')=>p.locator('#ri [data-act="'+a+'"]'+(i?'[data-i="'+i+'"]':'')).first().click(),field=k=>p.locator('#ri [data-k="'+k+'"]');
  await p.locator('[data-as-section="Research"]').first().click();
  assert(await p.locator('#researchModal').evaluate(el=>el.classList.contains('rwWorkspaceFullscreen')));
  await click('start','impact');await click('newType');await field('draft.name').fill('AR');await field('draft.terms').fill('Appointment Rate');await click('saveType');
  await p.locator('[data-find="0"]').fill('Cash');await p.locator('#ri .ri-options button').filter({hasText:'Cash / Consumer Appointment Rate'}).first().click();
  await field('start').fill('2026-11-01');await field('end').fill('2026-11-30');await field('controls').check();await field('complete').check();
  await click('run');
  assert.match(await p.locator('#ri-finding').innerText(),/1 eligible/);
  await field('keys.0').selectOption('coach');
  assert.match(await p.locator('#ri-data').innerText(),/\+3\.2 pp/);
  await click('save');await p.waitForFunction(()=>document.querySelector('#ri [role=status]').textContent.startsWith('Saved'));
  await click('detail','0');assert.match(await p.locator('#ri dialog').innerText(),/2 gaps/);await click('dismiss');
  for(const a of ['xlsx','pdf','png']){
    await click('export');
    const [file]=await Promise.all([p.waitForEvent('download'),click(a)]);
    const buf=fs.readFileSync(await file.path());assert(buf.length>1000);
    assert.equal(buf.subarray(0,2).toString('hex'),{xlsx:'504b',pdf:'2550',png:'8950'}[a]);
    if(a==='xlsx'){
      const cells=await p.evaluate(b=>XLSX.utils.sheet_to_json(XLSX.read(b,{type:'base64'}).Sheets.Results,{header:1})[1],buf.toString('base64'));
      assert.equal(cells[0],'Coach A');assert(Math.abs(cells[4]-3.2)<1e-8);
    }
  }
  await click('saved');await click('past');await click('edit');
  await field('keys.0').selectOption('f:Region');await click('run');
  assert.match(await p.locator('#ri-data').innerText(),/West/);
  await click('home');await click('start','coach');await field('count').selectOption('hits');
  await p.locator('[data-k^="type."]').check();await click('run');
  assert.match(await p.locator('#ri-data').innerText(),/John Doe\s+2\s+1/);
  await click('edit');await field('count').selectOption('sessions');await field('roster').selectOption('weeklyRetail');
  await field('start').fill('2026-11-01');await field('end').fill('2026-11-30');await field('complete').check();await click('run');
  assert.match(await p.locator('#ri-data').innerText(),/Joe Miller\s+0/);
  assert.match(await p.locator('.ri-metrics').innerText(),/66.67%/);
  await click('classic');await p.locator('[data-close="researchModal"]').first().click();
  await p.locator('#researchModal').waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);console.log('Research studio browser checks passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});