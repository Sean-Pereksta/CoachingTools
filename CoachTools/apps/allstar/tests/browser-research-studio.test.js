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
   // Keep the studio mounted when opening saved analyses, the editor or the canvas.
 await p.evaluate(()=>{
   const item=normalizeResearchItem({id:'advanced-a',title:'Regional totals',source:'documented_coaching',groupField:'Coach',valueMode:'count',outputType:'table',columns:[{label:'Sessions',mode:'count',field:''}],guidedEnabled:false});
   item.renderedResult={renderedAt:new Date().toISOString(),result:{data:[{label:'Coach A',values:[4]}],columns:item.columns}};
   state.researchItems=[item];
 });
 const nav=await p.locator('#ri>aside').elementHandle();
 await click('saved');
 assert.equal(await p.locator('#ri-shelf [data-kind=advanced]').count(),1);
 assert.equal(await p.locator('#ri-shelf [data-kind=study]').count(),1);
 await p.locator('#ri-library').fill('Regional');
 assert.equal(await p.locator('#ri-shelf article').count(),1);
 await click('advancedStar');await click('filter','favorites');await click('advancedOpen');
 await p.locator('#researchLibraryDetail').waitFor({state:'visible'});
 assert.match(await p.locator('#researchLibraryDetail').innerText(),/Regional totals/);
 await click('back');assert.equal(await p.locator('#ri-library').inputValue(),'Regional');
 assert.equal(await p.locator('#ri-filters [aria-pressed=true]').getAttribute('data-i'),'favorites');
 await click('classic');await click('advancedEdit');
 const exit=p.locator('#researchEditorModal [data-close="researchEditorModal"]').first();
 assert.match(await exit.innerText(),/Back to library/i);await exit.click();
 await click('canvas');await p.locator('#researchModal[data-ri-panel=canvas] .modalBody').first().waitFor({state:'visible'});
 await click('back');await click('back');
 assert(await nav.evaluate(el=>el.isConnected));
 assert.match(await p.locator('#ri-data').innerText(),/Joe Miller\s+0/);
 // Per-study columns override the source calendar, even on an unreviewed upload.
 await p.evaluate(()=>{
   const events=state.data.documented_coaching,stats=state.data.weeklyRetail;
   events.headers.push('Actual session date');
   for(const r of events.rows)r['Actual session date']='2026-11-15';
   stats.headers.push('Week Ending');
   for(const r of stats.rows)r['Week Ending']=new Date(Date.parse(r.Date)+6*86400000).toISOString().slice(0,10);
   stats.config.calendar={reviewed:false,frequency:'week',label:''};
 });
 await click('home');await click('start','impact');
 await field('title').fill('Weekly coaching');
 await field('timing').selectOption('week');
 const rate=p.locator('#ri details').filter({hasText:'Divide two columns'}).first();
 await rate.locator('summary').click();
 await field('stats.0.numerator').selectOption('Consumer Appointments');
 await field('stats.0.denominator').selectOption('Consumer Opportunities');
 await field('stats.0.dateColumn').selectOption('Week Ending');
 assert.equal(await field('stats.0.weekLabel').inputValue(),'ending');
 assert.equal(await field('activityDate').inputValue(),'Coaching Date');
 await click('run');
 assert.match(await p.locator('#ri-data').innerText(),/48%/);
 await click('edit');await field('activityDate').selectOption('Actual session date');await click('run');
 assert.match(await p.locator('#ri-data').innerText(),/45%/);
 await click('edit');await field('timing').selectOption('day');await click('run');
 assert.match(await p.locator('#ri-finding').innerText(),/0 representatives with valid data/);
 await click('edit');await field('stats.0.dateColumn').selectOption('Date');await click('run');
 assert.match(await p.locator('#ri-data').innerText(),/45%/);
 assert.equal(await p.evaluate(()=>state.data.weeklyRetail.config.calendar.reviewed),false);
 // Series visibility is independent of the table and works across display changes.
 const viewer=p.locator('#ri-viewer'),series=viewer.locator('[data-v-row]');
 const count=()=>viewer.locator('[data-v-count]').innerText();
 const session=fn=>viewer.evaluate(fn);
 await field('chart').selectOption('line');await field('chartSeries').selectOption('coach');
 assert.equal(await count(),'2 of 2');
 await viewer.locator('[data-v-search]').fill('Coach B');
 assert.equal(await viewer.locator('[data-v-row]:visible').count(),1);
 await series.filter({hasText:'Coach B'}).locator('[data-v-isolate]').click();
 assert.equal(await count(),'1 of 2');
 assert.match(await session(el=>el._ascViewer.current.visible[0].name),/Coach B/);
 assert.match(await p.locator('#ri-data').innerText(),/John Doe/);
 await viewer.locator('[data-v-search]').fill('');
 await viewer.locator('[data-v-setting=rolling]').selectOption('3');
 await field('chart').selectOption('area');assert.equal(await count(),'1 of 2');
 await field('display').selectOption('table');assert.equal(await viewer.count(),0);
 await field('display').selectOption('both');assert.equal(await count(),'1 of 2');
 await click('expandChart');
 const expanded=p.locator('.asc-explorer');
 assert.equal(await expanded.locator('[data-v-count]').innerText(),'1 of 2');
 await expanded.locator('[data-v-show]').click();
 await expanded.locator('[data-asc-close]').click();assert.equal(await count(),'2 of 2');
 await series.first().locator('[data-v-toggle]').click();assert.equal(await count(),'1 of 2');
 await click('save');await p.waitForFunction(()=>document.querySelector('#ri [role=status]').textContent.startsWith('Saved'));
 await click('saved');await p.locator('#ri-library').fill('Weekly coaching');await click('past');
 assert.equal(await count(),'1 of 2');assert.equal(await viewer.locator('[data-v-setting=rolling]').inputValue(),'3');
 await viewer.locator('[data-v-show]').click();
 await click('save');await p.waitForFunction(()=>document.querySelector('#ri [role=status]').textContent.startsWith('Saved'));
 await click('saved');await p.locator('#ri-library').fill('Weekly coaching');await click('past');
 assert.equal(await count(),'2 of 2');
 await click('designChart');
 const designer=p.locator('[aria-label="Chart Designer"]');
 await designer.locator('summary').filter({hasText:'Appearance'}).click();
 await designer.locator('[data-setting=title]').fill('By coach');
 await designer.locator('[data-setting=title]').press('Tab');
 await designer.locator('[data-pin]').click();
 await p.waitForFunction(()=>AllStarCharts.boardCards().some(c=>c.title==='By coach'));
 await designer.locator('[data-apply-study]').click();
 assert.equal(await session(el=>el._ascViewer.current.def.title),'By coach');
 await p.evaluate(async()=>{const saved=AllStarCharts.savedCharts().find(c=>c.title==='By coach');const source=await AllStarStudio.resolveChart(saved.researchId);if(source.result.data.length!==2)throw Error('Saved projection mismatch');});
 await p.evaluate(async()=>{await AllStarCharts.openSaved(AllStarCharts.savedCharts().find(c=>c.title==='By coach').id)});
 assert.equal(await designer.locator('[data-setting=title]').inputValue(),'By coach');
 await designer.locator('[data-asc-close]').click();
 for(const chart of ['bar','line','multi-line','grouped-bar','stacked-bar','combo','area','pie','histogram','heatmap','box','scatter','bubble','rank']){
   await field('chart').selectOption(chart);assert(await viewer.locator('[data-v-svg] svg').first().isVisible(),chart);
 }
 await click('edit');await field('timing').selectOption('around');await field('stats.0.dateColumn').selectOption('Week Ending');await click('run');
 await field('chart').selectOption('timeline');await field('chartSeries').selectOption('coach');
 assert.equal(await count(),'2 of 2');
 assert.equal(await session(el=>el._ascViewer.current.data.labels.length),7);
 await field('display').selectOption('ranked');
 assert.match(await p.locator('#ri-data').innerText(),/Rank/);
 await p.locator('#ri summary').filter({hasText:'Table options'}).click();
 await field('totals').check();await field('precision').selectOption('1');
 assert.match(await p.locator('#ri-data tfoot').innerText(),/Overall/);
 await field('display').selectOption('records');
 await p.locator('#ri-search').fill('Jane Smith');
 assert.match(await p.locator('#ri-data').innerText(),/Appointment Rate/);
 assert.doesNotMatch(await p.locator('#ri-data').innerText(),/John Doe/);
 await field('display').selectOption('cards');
 assert.equal(await p.locator('#ri-data,#ri-viewer').count(),0);
 // More than the old 18-result limit, with a missing reporting week.
 await click('home');await p.evaluate(()=>{
   const source=state.data.documented_coaching;
   source.rows=Array.from({length:32},(_,i)=>['2026-11-01','2026-11-08','2026-11-22'].map((date,j)=>({
     Representative:'Agent '+i,Coach:'Team '+i,'Coaching Date':date,'Session ID':i+'_'+j
   }))).flat();
 });
 await click('start','coach');await field('keys.0').selectOption('coach');await field('chart').selectOption('line');await click('run');
 assert.equal(await count(),'32 of 32');
 assert.deepEqual(await session(el=>el._ascViewer.current.visible[0].points.map(p=>p.value)),[1,1,null,1]);
 await viewer.locator('[data-v-search]').fill('Team 31');
 await series.filter({hasText:'Team 31'}).locator('[data-v-isolate]').click();
 assert.equal(await count(),'1 of 32');
 assert.equal(await viewer.locator('[data-chart-path]').count(),1);
 await viewer.locator('[data-v-show]').click();assert.equal(await count(),'32 of 32');
 await click('classic');await p.locator('[data-close="researchModal"]').first().click();
  await p.locator('#researchModal').waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);console.log('Research studio browser checks passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});