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
  const loadWeeklyData=()=>p.evaluate(()=>{
  const headers=['Representative','Coach','Coaching Date','Coaching Description','Region','Session ID'];
  const events=[['John Doe','Coach A','2026-11-11','Appointment Rate appointment rate','West','a'],['John Doe','Coach A','2026-11-15','other','West','b'],['Jane Smith','Coach B','2026-11-12','Appointment Rate','East','c']];
  state.data.documented_coaching={headers,rows:events.map(row=>Object.fromEntries(headers.map((h,i)=>[h,row[i]])))};
  const h=['Name','Sheet','Date','Consumer Appointments','Consumer Opportunities','Market'];
  const rows=['John Doe','Jane Smith','Joe Miller'].flatMap((name,i)=>['2026-10-11','2026-10-18','2026-11-01','2026-11-08','2026-11-15','2026-11-29','2026-12-06'].map((date,j)=>({Name:name,Sheet:i===1?'Coach B':'Coach A',Date:date,'Consumer Appointments':[200,210,220,240,225,225,228][j],'Consumer Opportunities':500,Market:'Ohio'})));
  const config=AllStarDatedStats.defaultConfig('weeklyRetail',h,rows);config.calendar={reviewed:true,frequency:'week',label:'beginning'};
  state.data.weeklyRetail={headers:h,rows,config};
  });
  await loadWeeklyData();
  const click=(a,i='')=>p.locator('#ri [data-act="'+a+'"]'+(i?'[data-i="'+i+'"]':'')).first().click(),field=k=>p.locator('#ri [data-k="'+k+'"]');
  await p.locator('[data-as-section="Research"]').first().click();
  assert(await p.locator('#researchModal').evaluate(el=>el.classList.contains('rwWorkspaceFullscreen')));
   // Run a real saved Back Office scoring rule over All-Star data.
 await p.evaluate(()=>{
   const source={kind:'stored',dataset:'research-source:documented_coaching',fields:{name:'Representative'}};
   const report={id:'team-run',name:'Team report',version:1,teams:[{id:'service',name:'Service',source,statIds:['contacts']}],
     stats:[{id:'contacts',name:'Sessions',calculation:'count',source}]};
   RetailBackOfficeRuleLibrary.createLibrary().save(report);
 });
 await click('office');
 await p.locator('#rbo-open-build').click();
 assert.equal(await p.locator('#rbo-name').inputValue(),'Team report');
 assert.equal(await p.locator('.rbo-editor-step').count(),3);
 await p.locator('.rbo-editor-step').nth(1).click();
 await p.locator('.rbo-editor-step').nth(2).click();
 await p.locator('#rbo-name').fill('Service report');await p.locator('#rbo-save').click();
 await p.locator('#rbo-nav-run').click();
 await p.locator('#rbo-run').click();
 await p.locator('#rbo-chart-results').waitFor({state:'visible'});
 assert.match(await p.locator('#rbo-rankings').innerText(),/John Doe/);
 const [excel]=await Promise.all([p.waitForEvent('download'),p.locator('#rbo-export-results').click()]);
 assert.match(excel.suggestedFilename(),/xlsx/i);
 await p.locator('#rbo-chart-results').click();await p.locator('#ri-data').waitFor();
 await field('reportField').selectOption('Sessions');await field('chart').selectOption('pie');
 assert.match(await p.locator('#ri-data').innerText(),/John Doe\s+2/);
 await click('back');
 assert(await p.locator('#rbo-rankings').isVisible());
 await click('back');
 await click('start','impact');await click('newType');await field('draft.name').fill('AR');await field('draft.terms').fill('Appointment Rate');await click('saveType');
  await p.locator('[data-find="0"]').fill('Cash');await p.locator('#ri .ri-options button').filter({hasText:'Cash / Consumer Appointment Rate'}).first().click();
  assert.match(await p.locator('#ri-chart-fields').innerText(),/Weeks from coaching[\s\S]*Cash/);
  await field('start').fill('2026-11-01');await field('end').fill('2026-11-30');await field('controls').check();await field('complete').check();
  await click('run');
  assert.match(await p.locator('#ri-finding').innerText(),/1 eligible/);
  await field('keys.0').selectOption('coach');
  assert.match(await p.locator('#ri-chart-fields').innerText(),/Most recent coach[\s\S]*Example point/);
  assert.match(await p.locator('#ri [data-k=chartSeries] option:checked').innerText(),/Most recent coach/);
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
 await field('stats.0.calculation').selectOption('ratio');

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
  // Workbook selection, username crosswalk and recovery after a zero-match run.
 await click('home');await click('start','coach');
 const upload=async (key,rows)=>{
   const base64=await p.evaluate(sheets=>{
     const wb=XLSX.utils.book_new();
     for(const [name,aoa] of Object.entries(sheets))XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(aoa),name);
     return XLSX.write(wb,{type:'base64',bookType:'xlsx'});
   },rows);
   await p.locator('#ri [data-file="'+key+'"]').setInputFiles({name:'Study.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(base64,'base64')});
   await p.waitForFunction(()=>document.querySelector('#ri [role=status]').textContent.includes('worksheets available'));
 };
 const book={
   Coaching:[['November'],['User Name','Coach','Coaching Date','Notes'],['s.one','Team A','2026-11-11','Offer coverage'],['S.Two','Team B','2026-11-12','Offer coverage']],
   People:[['Login','Full Name'],['S.ONE','Sam One'],['s.two','Sue Two']],
   Stats:[['Representative','Week Ending','Accepted','Opportunities'],['Sam One','2026-11-07',3,10],['Sam One','2026-11-14',4,10],['Sam One','2026-11-21',6,10],['Sue Two','2026-11-14',2,10]],
   Other:[['User Name','Amount'],['s.ONE',8],['S.ONE',12],['s.two',15]]
 };
 const tab=name=>'worksheet:Study.xlsx/'+name;
 await upload('source',book);
 assert.equal(await field('source').inputValue(),tab('Coaching'));
 assert.equal(await p.locator('[data-header=source]').inputValue(),'2');
 assert.equal(await field('personMode').inputValue(),'user');
 await field('title').fill('Workbook follow-up');
 await p.locator('[data-fold=people] summary').click();
 await field('peopleSource').selectOption(tab('People'));
 assert.equal(await field('peopleUser').inputValue(),'Login');
 await click('browsePeople');
 await p.locator('#ri-person-search').fill('sam');
 assert.equal(await p.locator('#ri-people label').count(),1);
 await p.locator('#ri-people input').check();await p.locator('#ri-apply').click();
 assert.equal((await field('personFilter').inputValue()).toLowerCase(),'s.one');
 await click('addStat');await field('stats.0.source').selectOption(tab('Stats'));
 await field('stats.0.calculation').selectOption('ratio');
 await field('stats.0.numerator').selectOption('Accepted');await field('stats.0.denominator').selectOption('Opportunities');
 await field('timing').selectOption('week');
 await click('rule');await field('filters.0.terms').fill('missing phrase');
 await click('run');
 await p.locator('#ri-feedback').waitFor({state:'visible'});
 assert.match(await p.locator('#ri-feedback').innerText(),/phrases/);
 assert.equal(await field('stats.0.denominator').inputValue(),'Opportunities');
 assert.equal(await field('filters.0.terms').inputValue(),'missing phrase');
 await p.locator('[data-close="researchModal"]').first().click();
 await p.locator('#researchModal').waitFor({state:'hidden'});
 await p.locator('[data-as-section="Research"]').first().click();
 await click('resume');
 assert.equal(await field('title').inputValue(),'Workbook follow-up');
 assert.equal(await field('filters.0.terms').inputValue(),'missing phrase');
 await field('filters.0.terms').fill('coverage');
 await click('run');await p.locator('#ri-data').waitFor();
 assert.match(await p.locator('#ri-data').innerText(),/Sam One.*40%/s);
 assert.doesNotMatch(await p.locator('#ri-data').innerText(),/Sue Two/);
 await click('edit');await field('timing').selectOption('around');
 await click('run');assert.match(await p.locator('#ri-data').innerText(),/\+30 pp/);
 await click('edit');await field('stats.0.source').selectOption(tab('Other'));
 await field('timing').selectOption('person');
 await field('stats.0.field').selectOption('Amount');await field('stats.0.aggregate').selectOption('sum');
 await click('run');assert.match(await p.locator('#ri-data').innerText(),/Sam One.*20/s);
 await click('edit');await field('peopleSource').selectOption('');await field('personFilter').fill('');
 await click('run');assert.match(await p.locator('#ri-data').innerText(),/s\.two.*15/is);
 await click('edit');await p.locator('[data-fold=people] summary').click();await field('peopleSource').selectOption(tab('People'));
 await field('personFilter').fill('s.one');
 await upload('source',{...book,People:[...book.People,['s.one','Somebody Else']]});
 await click('run');await p.locator('#ri-feedback').waitFor({state:'visible'});
 assert.match(await p.locator('#ri-feedback').innerText(),/different people/);
 await upload('source',book);await click('run');await p.locator('#ri-data').waitFor();
 assert.match(await p.locator('#ri-data').innerText(),/Sam One.*20/s);
 await click('save');await p.waitForFunction(()=>document.querySelector('#ri [role=status]').textContent.startsWith('Saved'));
 await p.reload();await p.waitForFunction(()=>state.startup.completed);
 await p.locator('[data-as-section="Research"]').first().click();await click('resume');
 assert.equal(await field('source').inputValue(),tab('Coaching'));
 await click('run');await p.locator('#ri-feedback').waitFor({state:'visible'});
 assert.match(await p.locator('#ri-feedback').innerText(),/Attach/);
 await upload('source',book);
 assert.equal(await field('stats.0.field').inputValue(),'Amount');
 await click('run');assert.match(await p.locator('#ri-data').innerText(),/Sam One.*20/s);
  await click('scoreStudy');
 await p.locator('#rbo-save').click();
 assert.match(await p.locator('#rbo-library-status').innerText(),/Ready to run/);
 await p.locator('#rbo-nav-run').click();await p.locator('#rbo-run').click();
 await p.locator('#rbo-chart-results').waitFor({state:'visible'});
 assert.match(await p.locator('#rbo-rankings').innerText(),/Sam One.*20/s);
 await click('back');await click('edit');
 await field('source').selectOption(tab('Other'));await click('removeStat');await field('peopleSource').selectOption('');await field('personFilter').fill('');
 await field('count').selectOption('sum');await field('field').selectOption('Amount');
 await field('grain').selectOption('rows');await click('run');
 assert.match(await p.locator('#ri-data').innerText(),/row 2\s+8.*row 3\s+12/s);
 await click('edit');await field('grain').selectOption('one');await field('oneRow').fill('3');await click('run');
 assert.match(await p.locator('#ri-data').innerText(),/s\.one\s+12/i);
 await click('edit');await field('grain').selectOption('person');
 await upload('source',{Sideways:[['Stat','Reed Park','Ari Lake'],['Visits',8,5],['Orders',3,1]]});
 await field('source').selectOption(tab('Sideways'));
 await p.locator('[data-across=source]').check();
 await field('count').selectOption('sum');await field('field').selectOption('Visits');await click('run');
 assert.match(await p.locator('#ri-data').innerText(),/Reed Park\s+8.*Ari Lake\s+5/s);
  // The same approvals must be used by the categorized weekly stats path.
  await loadWeeklyData();
  await p.evaluate(()=>{
    state.data.documented_coaching.rows=[{Representative:'John Doe',Coach:'Coach A','Coaching Date':'2026-11-11','Session ID':'a'}];
    for(const r of state.data.weeklyRetail.rows)if(r.Name==='John Doe')r.Name='John Doee';
  });
  await click('home');await click('start','impact');
  await p.locator('[data-find="0"]').fill('Cash');
  await p.locator('#ri .ri-options button').filter({hasText:'Cash / Consumer Appointment Rate'}).first().click();
  await field('timing').selectOption('week');await field('stats.0.dateColumn').selectOption('Date');
  await click('run');
  await p.locator('#ri-match-bulk').click();await p.locator('#ri-match-apply').click();
  await p.locator('#ri-data').waitFor();
  assert.match(await p.locator('#ri-data').innerText(),/John Doe.*48%/s);
  // Match once per spelling. Review ties individually and retain approvals on rerun.
  await click('home');await click('start','count');
  await upload('source',{
    Activity:[['Representative','Coach'],['Morgan Blake','North'],['Casey Green','East'],['Jon Hill','West'],['Jan Hill','West']],
    Values:[['Name','Sales'],['Morgan Blkae',5],['Morgan Blkae',8],['Casey Greene',21],['Jen Hill',19]]
  });
  await field('source').selectOption(tab('Activity'));
  await click('addStat');await field('stats.0.source').selectOption(tab('Values'));
  await field('stats.0.field').selectOption('Sales');await field('stats.0.aggregate').selectOption('sum');
  await click('run');
  const review=p.locator('#ri-name-review');
  await review.waitFor();
  assert.equal(await review.locator('section').count(),3);
  await p.locator('#ri-match-cancel').click();
  await p.locator('#ri-form:not([disabled])').waitFor();
  assert.equal(await field('stats.0.field').inputValue(),'Sales');
  await click('run');await review.waitFor();
  await p.locator('#ri-match-bulk').click();
  assert.equal(await p.locator('#ri-match-apply').isDisabled(),true);
  const tie=review.locator('section').filter({hasText:'Jen Hill'});
  await tie.locator('input').fill('Jan Hill');await tie.locator('[data-approve]').click();
  await p.locator('#ri-match-apply').click();
  await p.locator('#ri-data').waitFor();
  for(const [rep,amount] of [['Morgan Blake',13],['Casey Green',21],['Jan Hill',19]]){
    assert.match(await p.locator('#ri-data tr').filter({hasText:rep}).first().innerText(),new RegExp(String(amount)));
  }
  await click('run');await p.locator('#ri-data').waitFor();
  await click('edit');await p.locator('[data-fold=matching] summary').click();
  await click('resetNames');await click('run');await review.waitFor();
  await p.locator('#ri-match-skip').click();await p.locator('#ri-match-apply').click();
  await p.locator('#ri-feedback').waitFor({state:'visible'});
  // A representative can have separate first sessions and frequencies for two types.
  await click('home');
  await p.evaluate(()=>{
    const headers=['Representative','Coach','Coaching Date','Coaching Description','Session ID'];
    const h=['Name','Sheet','Date','Consumer Appointments','Consumer Opportunities'];
    const events=[],stats=[];
    const dates=['2026-10-25','2026-11-01','2026-11-08','2026-11-15','2026-11-22'];
    for(let i=0;i<6;i++){
      const name='Representative '+(i+1),coach=i<3?'North':'South';
      const start=36+i,mid=start+[2,3,2,6,4,7][i],end=mid+[1,5,4,2,-1,1][i];
      dates.forEach((date,j)=>stats.push({Name:name,Sheet:coach,Date:date,'Consumer Appointments':[start,start+1,mid,mid+1,end][j],'Consumer Opportunities':100}));
      for(const [type,n,date] of [['Booking skills',i+1,'2026-11-04'],['Needs discovery',6-i,'2026-11-18']]){
        for(let k=0;k<n;k++)events.push({Representative:name,Coach:coach,'Coaching Date':date,'Coaching Description':type,'Session ID':'session-'+events.length});
      }
    }
    const config=AllStarDatedStats.defaultConfig('weeklyRetail',h,stats);config.calendar={reviewed:true,frequency:'week',label:'beginning'};
    state.data.documented_coaching={headers,rows:events};
    state.data.weeklyRetail={headers:h,rows:stats,config};
    bumpVersion('data');
  });
  await click('start','impact');
  for(const type of ['Booking skills','Needs discovery']){
    await click('newType');await field('draft.name').fill(type);await field('draft.terms').fill(type);await click('saveType');
  }
  await field('title').fill('Coaching types and Cash Appointment Rate');
  await p.locator('[data-find="0"]').fill('Cash');
  await p.locator('#ri .ri-options button').filter({hasText:'Cash / Consumer Appointment Rate'}).first().click();
  await field('stats.0.name').fill('Cash Appointment Rate');
  await field('before').fill('1');await field('after').fill('1');
  assert.equal(await field('anchor').inputValue(),'byType');
  assert.equal(await field('keys.0').inputValue(),'type');
  await click('run');await p.locator('#ri-viewer').waitFor();
  const plotData=()=>p.locator('#ri-viewer').evaluate(el=>el._ascViewer.current.visible.map(s=>[s.name,s.points.map(p=>[p.label,p.value])]));
  const byType=await plotData();
  assert.equal(byType.length,2);assert(byType.every(([,points])=>points.length===3));
  for(const chart of ['bar','scatter','bubble','grouped-bar','stacked-bar','line','multi-line','area','combo','heatmap','box','histogram','rank','pie','heat']){
    await field('chart').selectOption(chart);
    if(chart==='heat'){
      assert.equal(await p.locator('.ri-plot table tbody tr').count(),2);
      assert.match(await p.locator('.ri-plot table').innerText(),/Booking skills.*Needs discovery/s);continue;
    }
    await p.locator('#ri-viewer [data-v-svg] svg').first().waitFor();
    const data=await plotData();
    if(chart==='bar'){
      const points=Object.fromEntries(data[0][1]);
      assert(Math.abs(points['Booking skills']-4)<1e-8);assert(Math.abs(points['Needs discovery']-2)<1e-8);
    }
    if(['grouped-bar','stacked-bar','heatmap'].includes(chart)){
      assert.equal(data.length,2);
      assert(data.every(([,points])=>points.length===2));
    }
    if(chart==='scatter'){
      const caption=await p.locator('#ri-viewer').innerText();
      assert.match(caption,/Booking skills · 6 points · Pearson r/);
      assert.match(caption,/Needs discovery · 6 points · Pearson r/);
    }
    if(['scatter','bubble'].includes(chart)){
      assert.equal(data.length,2);
      for(const [name,points] of data){
        assert.equal(points.length,6);
        const sorted=points.slice().sort((a,b)=>Number(a[0])-Number(b[0]));
        assert.deepEqual(sorted.map(p=>Number(p[0])),[1,2,3,4,5,6]);
        assert.deepEqual(sorted.map(p=>Math.round(p[1])),name.includes('Booking')?[2,3,2,6,4,7]:[1,-1,2,4,5,1]);
      }
    }
  }
 // Score by phrase keeps the existing row dimension, including coached teams.
 await click('home');await click('start','impact');
 await field('title').fill('Phrase change study');
 await field('count').selectOption('phrases');
 assert.equal(await field('keys.0').inputValue(),'rep');
 await field('phrases.0.terms').fill('Booking skills');
 await click('phraseAdd');
 await field('phrases.1.terms').fill('Needs discovery\nAsking questions');
 await field('phrases.1.name').fill('Discovery');
 assert.equal(await p.locator('.ri-phrase').count(),2);
 await p.locator('.ri-phrase summary').first().click();
 assert.equal(await field('phrases.0.terms').inputValue(),'Booking skills');
 await p.locator('[data-fold="phrase-sets"] summary').click();
 await p.locator('#ri-set-name').fill('Call skills');await click('phraseSave');
 await p.locator('[data-find="0"]').fill('Cash');
 await p.locator('#ri .ri-options button').filter({hasText:'Cash / Consumer Appointment Rate'}).first().click();
 await field('before').fill('1');await field('after').fill('1');
 await field('totals').check();await click('run');await p.locator('#ri-data table').waitFor();
 const header=()=>p.locator('#ri-data thead').innerText(),footer=()=>p.locator('#ri-data tfoot').innerText();
 const personRow=p.locator('#ri-data tbody tr').filter({hasText:'Representative 1'});
 assert.equal(await p.locator('#ri-data tbody tr').count(),6);
 assert.match(await header(),/Booking skills.*Discovery/s);assert.doesNotMatch(await header(),/Before|After/);
 assert.match(await personRow.innerText(),/\+2 pp.*\+1 pp/s);
 assert.match(await footer(),/21 sessions.*21 sessions/s);
 const phraseVolume=row=>row.locator('td.ri-volume').allTextContents();
 assert.equal(await field('showVolume').isChecked(),false);
 await field('showVolume').check();
 assert.deepEqual(await phraseVolume(personRow),['1','6']);
 await personRow.locator('.ri-dig-volume').last().click();
 const volumeDig=p.locator('#ri dialog.ri-dig');
 await volumeDig.locator('tbody tr').first().waitFor();
 assert.equal(await volumeDig.locator('[data-dig=phrase]').inputValue(),'Discovery');
 assert.equal(await volumeDig.locator('tbody tr').count(),6);
 assert.doesNotMatch(await volumeDig.locator('tbody').innerText(),/Booking skills/);
 await volumeDig.locator('[data-dig=close]').click();
 assert.deepEqual(await phraseVolume(p.locator('#ri-data tfoot')),['21','21']);
 await p.locator('#ri-data th.ri-volume button').first().click();
 assert.deepEqual(await phraseVolume(p.locator('#ri-data tbody tr').first()),['1','6']);
 await field('showVolume').uncheck();
 await p.locator('#ri-data thead [data-act="togglePhrase"]').first().click();
 assert.equal(await p.locator('#ri-data thead th').count(),5);
 assert.match(await personRow.innerText(),/\+2 pp.*36%.*38%.*\+1 pp/s);
 await p.locator('#ri-search').fill('Representative 1');
 assert.match(await footer(),/1 session · 1 valid rep.*6 sessions · 1 valid rep/s);
 await p.locator('#ri-search').fill('');
 await click('valueFilters');
 await p.locator('[data-limit-field]').selectOption({label:'Booking skills · Change'});
 await p.locator('[data-limit-op]').selectOption('gte');await p.locator('[data-limit-from]').fill('6');
 await p.locator('#ri-apply').click();
 assert.equal(await p.locator('#ri-data tbody tr').count(),2);
 await field('showVolume').check();
 assert.deepEqual(await phraseVolume(p.locator('#ri-data tfoot')),['10','4']);
 assert.match(await footer(),/\+6.5 pp.*10 sessions · 2 valid reps.*\+1.5 pp.*4 sessions · 2 valid reps/s);
 await click('export');
 const [phraseDownload]=await Promise.all([p.waitForEvent('download'),click('xlsx')]);
 const scoreSheet=await p.evaluate(b=>XLSX.utils.sheet_to_json(XLSX.read(b,{type:'base64'}).Sheets.Results,{header:1}),fs.readFileSync(await phraseDownload.path()).toString('base64'));
 assert.equal(scoreSheet[0][1],'Booking skills · Change');
 assert.equal(scoreSheet[0][6],'Discovery · Change');
 assert.deepEqual([scoreSheet.at(-1)[4],scoreSheet.at(-1)[9]],[10,4]);
 await click('clearValues');await field('keys.0').selectOption('coach');
 assert.equal(await p.locator('#ri-data tbody tr').count(),2);
 await field('display').selectOption('ranked');
 assert.match(await header(),/Rank.*Most recent coach.*Booking skills.*Discovery/s);
 await p.locator('#ri-search').fill('North');
 assert.deepEqual(await phraseVolume(p.locator('#ri-data tbody tr').first()),['6','15']);
 assert.deepEqual(await phraseVolume(p.locator('#ri-data tfoot')),['6','15']);
 assert.match(await footer(),/6 sessions · 3 valid reps.*15 sessions · 3 valid reps/s);
 await p.locator('#ri-search').fill('');
 await field('keys.0').selectOption('type');
 assert.match(await p.locator('#ri-data').innerText(),/Discovery/);
 await field('keys.0').selectOption('rep');
 await click('save');await p.waitForFunction(()=>document.querySelector('#ri [role=status]').textContent.startsWith('Saved'));
 await click('saved');await p.locator('#ri-library').fill('Phrase change study');await click('past');
 assert.match(await footer(),/21 sessions.*21 sessions/s);
 assert.equal(await field('showVolume').isChecked(),true);
 assert.deepEqual(await phraseVolume(personRow),['1','6']);
 await click('edit');assert.equal(await field('phrases.1.name').inputValue(),'Discovery');
 await click('home');await click('start','count');await field('source').selectOption('documented_coaching');
 await field('keys.0').selectOption('coach');await field('count').selectOption('phrases');
 assert.equal(await field('keys.0').inputValue(),'coach');
 await p.locator('[data-fold="phrase-sets"] summary').click();await click('phraseLoad');
 assert.equal(await field('phrases.1.name').inputValue(),'Discovery');
 await click('phrasePaste');await p.locator('#ri-phrase-paste').fill('New topic\nNew follow-up');
 await p.locator('#ri-apply').click();assert.equal(await p.locator('.ri-phrase').count(),4);
 await field('count').selectOption('sessions');assert.equal(await field('keys.0').inputValue(),'coach');
 assert.equal(await field('stats.0.source').count(),0);
 // Totals include filtered matches beyond the first page and count a shared session in each matching phrase.
 await p.evaluate(()=>{
   const headers=['Representative','Coaching Date','Description','Session ID'];
   const events=[],stats=[],h=['Name','Date','Consumer Appointments','Consumer Opportunities'];
   for(let i=0;i<65;i++){
     const name='Member '+String(i+1).padStart(2,'0');
     events.push({Representative:name,'Coaching Date':'2026-11-11',Description:'Booking skills and discovery','Session ID':'case-'+i});
     for(const [date,value] of [['2026-11-01',20],['2026-11-15',22]])
       stats.push({Name:name,Date:date,'Consumer Appointments':value,'Consumer Opportunities':100});
   }
   const config=AllStarDatedStats.defaultConfig('weeklyRetail',h,stats);config.calendar={reviewed:true,frequency:'week',label:'beginning'};
   state.data.documented_coaching={headers,rows:events};
   state.data.weeklyRetail={headers:h,rows:stats,config};bumpVersion('data');
 });
 await click('home');await click('start','impact');await field('count').selectOption('phrases');
 await field('phrases.0.terms').fill('Booking');await click('phraseAdd');await field('phrases.1.terms').fill('discovery');
 await p.locator('[data-find="0"]').fill('Cash');
 await p.locator('#ri .ri-options button').filter({hasText:'Cash / Consumer Appointment Rate'}).first().click();
 await field('display').selectOption('table');await click('run');await p.locator('#ri-data table').waitFor();
 assert.equal(await p.locator('#ri-data tfoot').count(),0);
 await field('totals').check();
 assert.match(await footer(),/65 sessions · 65 valid reps.*65 sessions · 65 valid reps/s);
 // Dig respects table filters across pages and the native Retail Weekly Stats calendar.
 await click('dig','all');
 const nativeDig=p.locator('#ri dialog.ri-dig'),nativeGrid=nativeDig.locator('[data-dig=grid]');
 await nativeGrid.locator('tbody tr').first().waitFor();
 assert.equal(await nativeGrid.locator('tbody tr').count(),40);
 await nativeDig.locator('[data-dig=next]').click();assert.equal(await nativeGrid.locator('tbody tr').count(),25);
 await nativeDig.locator('[data-dig=phrase]').selectOption('Booking');
 await nativeDig.locator('[data-dig="1"]').click();
 assert.match(await nativeGrid.innerText(),/Consumer Appointments.*Consumer Opportunities.*Before.*After/s);
 const [nativeFile]=await Promise.all([p.waitForEvent('download'),nativeDig.locator('[data-dig=export]').click()]);
 const evidence=await p.evaluate(b=>{
  const wb=XLSX.read(b,{type:'base64'}),lines=XLSX.utils.sheet_to_json(wb.Sheets['Statistic inputs']);
  return [XLSX.utils.sheet_to_json(wb.Sheets['Matching activity']).length,lines.length,...lines.slice(0,2).map(x=>[x.Window,x['Consumer Appointments'],x['Consumer Opportunities'],x['Row rate %']])];
 },fs.readFileSync(await nativeFile.path()).toString('base64'));
 assert.deepEqual(evidence,[65,130,['Before',20,100,20],['After',22,100,22]]);
 await nativeDig.locator('[data-dig=close]').click();
 await click('next');assert.equal(await p.locator('#ri-data tbody tr').count(),5);
 assert.match(await footer(),/65 sessions · 65 valid reps/);
 await p.locator('#ri-search').fill('Member 6');
 assert.match(await footer(),/6 sessions · 6 valid reps/);
 // Replacing a workbook can remove any or all coach mappings.
 await click('home');await click('start','coach');
 const withTeams={
  Visits:[['User Name','Coaching Date','Coach'],['ash','2026-11-11','North'],['lee','2026-11-11','East'],['max','2026-11-11','North'],['kia','2026-11-11','South']],
  Roster:[['Login','Full Name','Coach'],['ash','Ash Keller','North'],['lee','Lee Olsen','East'],['max','Max Winter','North'],['kia','Kia Parker','South']],
  Rates:[['Name','Week Ending','Accepted','Opportunities','Coach'],['Ash Keller','2026-11-07',2,10,'North'],['Ash Keller','2026-11-14',0,10,'North'],['Ash Keller','2026-11-21',5,10,'North'],['Lee Olsen','2026-11-14',4,10,'East']]
 };
 const withoutTeams=Object.fromEntries(Object.entries(withTeams).map(([k,sheet])=>[k,sheet.map(r=>r.slice(0,-1))]));
 await upload('source',withTeams);await field('source').selectOption(tab('Visits'));
 await p.locator('[data-fold=people] summary').click();await field('peopleSource').selectOption(tab('Roster'));
 await click('addStat');await field('stats.0.source').selectOption(tab('Rates'));
 await field('stats.0.calculation').selectOption('ratio');
 await field('stats.0.numerator').selectOption('Accepted');await field('stats.0.denominator').selectOption('Opportunities');
 await field('timing').selectOption('week');
 const teamFields=['coachField','stats.0.coachField','peopleCoach'];
 for(const key of teamFields)assert.equal(await field(key).inputValue(),'Coach');
 await field('coachField').selectOption('');await field('title').fill('Optional coaches');
 assert.equal(await field('coachField').inputValue(),'');
 await field('coachField').selectOption('Coach');
 await click('run');await p.locator('#ri-data').waitFor();await click('edit');
 await upload('source',withoutTeams);
 for(const key of teamFields)assert.equal(await field(key).inputValue(),'');
 await click('run');
 const gridText=()=>p.locator('#ri-data').innerText();
 assert.match(await gridText(),/Lee Olsen.*40%/s);
 assert.match(await gridText(),/Ash Keller\s+1\s+0%/);
 assert.match(await gridText(),/Max Winter/);
 await p.locator('[data-fold=empty] summary').click();await field('hideEmptyReps').check();
 assert.doesNotMatch(await gridText(),/Max Winter|Kia Parker/);
 assert.match(await gridText(),/Ash Keller\s+1\s+0%/);
 await field('hideEmptyReps').uncheck();assert.match(await gridText(),/Kia Parker/);
 await click('edit');await field('timing').selectOption('around');await click('run');
 assert.match(await gridText(),/Ash Keller.*\+30 pp/s);
 await click('edit');await field('timing').selectOption('week');
 // Only the name list contains teams. A manager's group comes from Weekly Data Builder.
 await upload('source',{...withoutTeams,Roster:withTeams.Roster});
 await field('peopleCoach').selectOption('Coach');
 await p.evaluate(()=>{window.CoachToolsStatsDirectory={...window.CoachToolsStatsDirectory,grouped:()=>[{name:'Pat Green',coaches:['North','South']}]};});
 await click('browseTeams');await p.locator('#ri-team-search').fill('Pat');
 await p.locator('input[data-team-list="managers"][value="Pat Green"]').check();
 await p.locator('#ri-apply').click();await click('run');
 assert.match(await gridText(),/Ash Keller/);assert.match(await gridText(),/Kia Parker/);
 assert.doesNotMatch(await gridText(),/Lee Olsen/);
 await field('keys.0').selectOption('coach');
 assert.match(await gridText(),/South/);assert.match(await gridText(),/North/);
 await p.locator('[data-fold=empty] summary').click();await field('hideEmptyCoaches').check();
 assert.doesNotMatch(await gridText(),/South/);assert.match(await gridText(),/North/);
 await field('keys.0').selectOption('rep');assert.match(await gridText(),/Max Winter/);
 await field('hideEmptyReps').check();assert.doesNotMatch(await gridText(),/Max Winter/);
 await click('export');
 const [filteredDownload]=await Promise.all([p.waitForEvent('download'),click('xlsx')]);
 const exported=await p.evaluate(b=>{
   const wb=XLSX.read(b,{type:'base64'});
   return ['Results','Calculations','Matching activity'].map(k=>XLSX.utils.sheet_to_json(wb.Sheets[k],{header:1}).slice(1).map(r=>r[0]));
 },fs.readFileSync(await filteredDownload.path()).toString('base64'));
 assert.deepEqual(exported,[['Ash Keller'],['Ash Keller'],['Ash Keller']]);
 await click('save');await p.waitForFunction(()=>document.querySelector('#ri [role=status]').textContent.startsWith('Saved'));
 await click('saved');await p.locator('#ri-library').fill('Optional coaches');await click('past');
 assert.doesNotMatch(await gridText(),/Max Winter|Kia Parker|Lee Olsen/);
 await field('hideEmptyReps').uncheck();assert.match(await gridText(),/Max Winter/);
 await click('edit');await click('browseTeams');await p.locator('#ri-clear').click();
 await p.locator('input[data-team-list="teams"][value="East"]').check();
 await p.locator('#ri-apply').click();await click('run');
 assert.match(await gridText(),/Lee Olsen.*40%/s);assert.doesNotMatch(await gridText(),/Ash Keller/);
 await click('edit');await click('clearTeams');await click('run');
 assert.match(await gridText(),/Ash Keller/);
 // Filter on a computed rate, combine bounds and recover from an empty result.
 await click('valueFilters');
 const setCondition=async(index,col,op,value)=>{
   const row=p.locator('#ri-limits article').nth(index);
   await row.locator('[data-limit-field]').selectOption({label:col});
   await row.locator('[data-limit-op]').selectOption(op);
   await row.locator('[data-limit-from]').fill(value);
 };
 await setCondition(0,'Accepted rate · Value','gte','40%');
 await p.locator('#ri-apply').click();
 assert.match(await gridText(),/Lee Olsen/);assert.doesNotMatch(await gridText(),/Ash Keller|Max Winter/);
 assert.equal(await p.locator('.ri-metrics strong').first().textContent(),'1');
 await click('valueFilters');await p.locator('#ri-limit-add').click();
 await setCondition(1,'Accepted rate · Value','eq','0');await p.locator('#ri-apply').click();
 await p.locator('#ri h1').filter({hasText:'No groups match'}).waitFor();
 await click('valueFilters');await p.locator('#ri-combine').selectOption('any');await p.locator('#ri-apply').click();
 assert.match(await gridText(),/Ash Keller/);assert.match(await gridText(),/Lee Olsen/);assert.doesNotMatch(await gridText(),/Max Winter/);
 await click('clearValues');
 // With no coach fields in either All-Star source, weekly matches still work.
 await loadWeeklyData();
 await p.evaluate(()=>{
   for(const [src,column] of [['weeklyRetail','Sheet'],['documented_coaching','Coach']]){
     const data=state.data[src];
     data.headers=data.headers.filter(h=>h!==column);
     for(const row of data.rows)delete row[column];
     state.sourceMeta[src]={sourceVersion:416};
   }
   markDataIndexDirty('no coach column',{sources:['weeklyRetail','documented_coaching']});
 });
 await click('home');await click('start','impact');await p.locator('[data-find="0"]').fill('Cash');
 await p.locator('#ri .ri-options button').filter({hasText:'Cash / Consumer Appointment Rate'}).first().click();
 await field('timing').selectOption('week');await field('stats.0.dateColumn').selectOption('Date');
 assert.equal(await field('coachField').inputValue(),'');assert.equal(await field('stats.0.coachField').inputValue(),'');
 await click('run');assert.match(await gridText(),/John Doe.*48%/s);
 // A date is optional for phrase counts. A calendar chart uses the chosen column independently of table rows.
 await click('home');await click('start','coach');
 assert.equal(await field('activityDate').inputValue(),'Coaching Date');
 await field('activityDate').selectOption('');await field('count').selectOption('phrases');
 assert.equal(await field('activityDate').inputValue(),'');
 assert.equal(await field('stats.0.source').count(),0);
 await field('count').selectOption('sessions');await click('run');
 await p.locator('#ri-data tbody tr').first().waitFor();
 await click('edit');assert.equal(await field('activityDate').inputValue(),'');
 await click('home');await click('start','count');
 await upload('source',{
  VisitsAlt:[['Representative','Occurred','Notes'],['Taylor Lake','2026-11-11','Book'],['Taylor Lake','2026-11-18','Book'],['Taylor Lake','','Book']],
  ValuesAlt:[['Representative','Reported','Accepted','Opportunities'],['Taylor Lake','2026-11-04',2,10],['Taylor Lake','2026-11-11',4,10],['Taylor Lake','2026-11-18',7,10]]
 });
 await field('source').selectOption(tab('VisitsAlt'));await field('count').selectOption('phrases');
 assert.equal(await field('activityDate').inputValue(),'');
 assert(await p.locator('.ri-activity-dates + .ri-phrase-list').isVisible());
 await field('phrases.0.terms').fill('Book');await field('totals').check();await click('run');
 const phraseRow=()=>p.locator('#ri-data .ri-phrase-table tbody tr').first().innerText();
 assert.match(await phraseRow(),/Taylor Lake\s+3/);assert.match(await p.locator('#ri-data tfoot').innerText(),/Phrase totals\s+3/);
 await field('chart').selectOption('line');await field('chartAxis').selectOption('date');
 await p.locator('#ri-viewer [data-act="jumpDate"]').click();
 assert(await field('activityDate').evaluate(el=>document.activeElement===el));
 await field('activityDate').selectOption('Occurred');
 assert(await field('chartAxis').isVisible());assert.equal(await field('chartAxis').inputValue(),'date');
 assert.equal(await field('keys.0').inputValue(),'rep');await click('run');
 assert.match(await phraseRow(),/Taylor Lake\s+3/);
 const datedPoints=()=>p.locator('#ri-viewer').evaluate(el=>el._ascViewer.current.visible.flatMap(s=>s.points.filter(p=>p.value!=null).map(p=>[p.label,p.value])));
 assert.deepEqual(await datedPoints(),[['2026-11-11',1],['2026-11-18',1]]);
 await field('chartAxis').selectOption('week');
 assert.deepEqual(await datedPoints(),[['2026-11-08',1],['2026-11-15',1]]);
 await click('edit');await click('addStat');await field('stats.0.source').selectOption(tab('ValuesAlt'));
 await field('stats.0.calculation').selectOption('ratio');
 await field('stats.0.numerator').selectOption('Accepted');await field('stats.0.denominator').selectOption('Opportunities');
 await field('stats.0.dateColumn').selectOption('Reported');await field('timing').selectOption('around');
 await click('jumpDate');assert.equal(await field('activityDate').inputValue(),'Occurred');
 await click('run');assert.match(await phraseRow(),/\+50 pp/);
 for(const timing of ['day','week']){
  await click('edit');await field('timing').selectOption(timing);
  assert.equal(await field('stats.0.dateColumn').inputValue(),'Reported');await click('run');
  assert.match(await phraseRow(),/40%/);
 }
 await click('edit');await field('activityDate').selectOption('');await field('stats.0.dateColumn').selectOption('');
 assert.equal(await field('timing').inputValue(),'person');assert.equal(await field('activityDate').inputValue(),'');
 await click('run');assert.match(await phraseRow(),/43\.33%/);
 await click('classic');await p.locator('[data-close="researchModal"]').first().click();
  await p.locator('#researchModal').waitFor({state:'hidden'});
  // A missing historical coach column must also be optional in the guided editor.
 const advancedOptional=await p.evaluate(async()=>{
  const source='documented_coaching',headers=['Associate Name','Coaching Date','Description'];
  state.data[source]={headers,rows:[{'Associate Name':'Taylor Smith','Coaching Date':'2026-11-11','Description':'AR'}]};
  state.sourceMeta[source]={sourceVersion:417};
  markDataIndexDirty('missing coach fixture',{sources:[source]});
  saveResearchSourceMapping(source,{coach:'Old coach column',rep:'Associate Name',date:'Coaching Date'});
  openResearchItemEditor(null);
  els.guidedPrimarySource.value=source;els.guidedResearchSubject.value='records';els.guidedRecordType.value=source;
  els.guidedResearchQuestion.value='count';els.guidedBreakdown.value='coach';els.guidedDisplay.value='line';
  state.editingGuidedResearchConditions=[];state.editingGuidedResearchActive=true;syncGuidedResearchToAdvanced();
  els.researchTypedMeasure.value='record_count';renderResearchTypedMeasureMeta();applyResearchTypedMeasureToEditor();
  renderResearchSourceMapping(source);el('researchMappingSampleBtn').click();
  const item=currentResearchItemFromEditor(),valid=validateGuidedResearch();
  const result=await evaluateResearchItemAsync(item);
  return {errors:valid.errors,field:researchMappedSourceFields(source).coach,sample:el('researchMappingSample').textContent,
    total:result.data.reduce((n,row)=>n+row.values[0],0)};
 });
 assert.deepEqual(advancedOptional.errors,[]);
 assert.equal(advancedOptional.field,'');
 assert.match(advancedOptional.sample,/0 have missing representative/);
 assert.equal(advancedOptional.total,1);
 // Saving an edited study must not reopen a previous calculation, even after a reload.
 await p.reload();await p.waitForFunction(()=>state.startup.completed);await loadWeeklyData();
 const reopenResearch=async()=>{
  await p.locator('[data-as-section="Research"]').first().click();await click('saved');
  await p.locator('#ri-library').fill('Offer trend');
 };
 await p.locator('[data-as-section="Research"]').first().click();
 await click('start','coach');await field('title').fill('Offer trend v1');
 await click('run');await p.locator('#ri-data tr').first().waitFor();
 const savedStudy=()=>p.locator('#ri [role=status] [data-act=locateStudy]').waitFor();
 await click('save');await savedStudy();await click('save');await savedStudy();
 await click('edit');await field('title').fill('Offer trend v2');
 await field('activityDate').selectOption('');await field('count').selectOption('people');
 await field('keys.0').selectOption('coach');await field('chart').selectOption('line');
 await click('save');await click('save');await click('locateStudy');
 const card=p.locator('#ri .ri-study').filter({hasText:'Offer trend'});
 assert.equal(await card.count(),1);assert.match(await card.innerText(),/Run to update.*Open study.*History \(1\)/s);
 await p.reload();await p.waitForFunction(()=>state.startup.completed);await loadWeeklyData();await reopenResearch();
 await card.locator('[data-act=load]').click();
 const verifyEdits=async()=>{
  assert.equal(await field('title').inputValue(),'Offer trend v2');
  assert.equal(await field('count').inputValue(),'people');
  assert.equal(await field('activityDate').inputValue(),'');
  assert.equal(await field('keys.0').inputValue(),'coach');
  assert.equal(await field('chart').inputValue(),'line');
 };
 await verifyEdits();
 // Simulate an older installation that saved the edited definition next to an old snapshot.
 await p.evaluate(()=>{
  const k='allStar.studies.v1.items',items=JSON.parse(localStorage.getItem(k));
  delete items.find(x=>x.q.title==='Offer trend v2').currentRun;
  localStorage.setItem(k,JSON.stringify(items));
 });
 await click('saved');await p.locator('#ri-library').fill('Offer trend');
 await card.locator('.ri-actions [data-act=past]').click();await verifyEdits();
 await click('run');await p.locator('#ri-data tr').first().waitFor();
 // Finish the snapshot after the Library has opened. Repeated clicks share the same result.
 const delayResult=()=>p.evaluate(()=>{
  const open=indexedDB.open.bind(indexedDB);
  indexedDB.open=(...args)=>{
   const req=open(...args);
   if(args[0]==='allStar.study.results'){
    delete indexedDB.open;
    Object.defineProperty(req,'onsuccess',{set(fn){req.addEventListener('success',()=>{window.finishSnapshot=fn})}});
   }
   return req;
  };
 });
 await delayResult();
 await click('save');await click('save');await click('saved');
 await p.waitForFunction(()=>!!window.finishSnapshot);await p.evaluate(()=>{window.finishSnapshot();delete window.finishSnapshot});
 await card.locator('.ri-actions [data-act=past]').waitFor();
 assert.match(await card.innerText(),/History \(2\)/);
 await card.locator('.ri-actions [data-act=past]').click();await click('edit');await verifyEdits();
 await click('saved');await card.locator('summary').click();await card.locator('.ri-options-list [data-act=past]').last().click();await click('edit');
 assert.equal(await field('title').inputValue(),'Offer trend v1');
 assert.equal(await field('count').inputValue(),'sessions');
 // A slow result commit cannot revert a subsequent editor save.
 await field('title').fill('Offer trend v3');await click('run');await p.locator('#ri-data tr').first().waitFor();
 await delayResult();await click('save');await click('edit');await field('title').fill('Offer trend v4');
 await field('count').selectOption('people');await click('save');await click('locateStudy');
 await p.waitForFunction(()=>!!window.finishSnapshot);await p.evaluate(()=>{window.finishSnapshot();delete window.finishSnapshot});
 await card.locator('[data-act=load]').click();assert.equal(await field('title').inputValue(),'Offer trend v4');
 // A failed result write must still leave an editable study and a clear warning.
 await click('run');await p.locator('#ri-data tr').first().waitFor();
 await p.evaluate(()=>{
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(...args){
   if(this.transaction.db.name!=='allStar.study.results')return put.apply(this,args);
   IDBObjectStore.prototype.put=put;throw new DOMException('Test failure','DataCloneError');
  };
 });
 await click('save');await savedStudy();assert.match(await p.locator('#ri .ri-save-warning').innerText(),/Result not saved/);
 await click('locateStudy');assert.match(await card.innerText(),/Offer trend v4.*Open study/s);
 await card.locator('[data-act=load]').click();assert.equal(await field('title').inputValue(),'Offer trend v4');
 // Dig uses every matching session, including ones beyond a phrase’s first scored date.
 await click('home');await click('start','count');
 const digBook={
  Visits:[['Representative','Coach','Coaching Date','Description','Session ID'],
    ['Taylor Lake','North','2026-11-11','Offered <cash> appointment & discovery','A'],
    ['Taylor Lake','North','2026-11-12','A second appointment','B'],
    ['Taylor Lake','North','2026-11-12','A second appointment','B'],
    ['Avery Lake','South','2026-11-12','Discovery question','C'],
    ['Avery Lake','South','2026-11-12','No match','D']],
  Numbers:[['Representative','Date','Cash Appointments','Cash Opportunities'],
    ['Taylor Lake','2026-11-10',2,5],['Taylor Lake','2026-11-11',1,5],['Avery Lake','2026-11-12',0,2]]
 };
 await upload('source',digBook);await field('source').selectOption(tab('Visits'));await field('title').fill('Dig test');
 await field('count').selectOption('phrases');await field('phrases.0.terms').fill('appointment');
 await click('phraseAdd');await field('phrases.1.terms').fill('discovery');
 await click('addStat');await field('stats.0.source').selectOption(tab('Numbers'));await field('stats.0.calculation').selectOption('ratio');
 await field('stats.0.numerator').selectOption('Cash Appointments');await field('stats.0.denominator').selectOption('Cash Opportunities');
 await field('timing').selectOption('week');await field('display').selectOption('table');await click('run');
 const digDialog=p.locator('#ri dialog.ri-dig'),dig=k=>digDialog.locator('[data-dig="'+k+'"]');
 const digRows=dig('grid').locator('tbody tr');
 const openDig=async()=>{await click('dig','all');await dig('export').waitFor();await digRows.first().waitFor()};
 await openDig();assert.equal(await digRows.count(),3);
 assert.equal(await dig('grid').locator('mark').count(),4);
 assert.match(await dig('grid').innerText(),/Offered <cash> appointment & discovery/);
 assert.doesNotMatch(await dig('grid').innerText(),/No match/);
 await dig('coach').selectOption('North');await dig('phrase').selectOption('appointment');assert.equal(await digRows.count(),2);
 await dig('1').click();assert.equal(await digRows.count(),2);
 assert.match(await dig('grid').innerText(),/Cash Appointments.*Cash Opportunities/s);
 const digExport=async()=>{
  const [file]=await Promise.all([p.waitForEvent('download'),dig('export').click()]);
  return p.evaluate(b=>{
   const book=XLSX.read(b,{type:'base64'});
   return Object.fromEntries(book.SheetNames.map(k=>[k,XLSX.utils.sheet_to_json(book.Sheets[k])]));
  },fs.readFileSync(await file.path()).toString('base64'));
 };
 const digData=await digExport();
 assert.deepEqual(digData['Matching activity'].map(x=>x.Description),['Offered <cash> appointment & discovery','A second appointment']);
 assert.deepEqual(digData['Statistic inputs'].map(x=>[x['Cash Appointments'],x['Cash Opportunities'],x['Row rate %'],x['Period value %'],x['Source row']]),[[2,5,40,30,2],[1,5,20,30,3]]);
 await dig('close').click();await field('keys.0').selectOption('coach');
 await p.locator('#ri-data .ri-dig-row[aria-label="Dig into South"]').click();
 await digRows.first().waitFor();assert.equal(await digRows.count(),1);assert.match(await dig('grid').innerText(),/Avery Lake/);
 await dig('1').click();assert.match(await dig('grid').innerText(),/0\s+2\s+0\s+0/);
 await dig('close').click();await click('save');await p.locator('#ri [data-act=locateStudy]').waitFor();
 await p.reload();await p.waitForFunction(()=>state.startup.completed);
 await p.locator('[data-as-section="Research"]').first().click();await click('saved');await p.locator('#ri-library').fill('Dig test');await click('past');
 await openDig();await dig('rep').selectOption('Taylor Lake');await dig('phrase').selectOption('appointment');
 assert.deepEqual(await digExport(),digData);
 await dig('close').click();await click('home');await click('start','count');await upload('source',digBook);
 await field('source').selectOption(tab('Numbers'));await field('count').selectOption('ratio');
 await field('field').selectOption('Cash Appointments');await field('den').selectOption('Cash Opportunities');
 await click('run');await p.locator('#ri-data tbody tr').first().waitFor();await p.locator('#ri-search').fill('Taylor');await openDig();
 assert.equal(await digRows.count(),2);assert.match(await dig('grid').innerText(),/Cash Appointments.*Cash Opportunities.*40.*20/s);
 await dig('search').fill('2026-11-11');
 await p.waitForFunction(()=>document.querySelectorAll('#ri dialog.ri-dig tbody tr').length===1);
 assert.equal((await digExport())['Matching activity'].length,1);
 await dig('close').click();
 {
 // Date-scoped variable filters are independent of activity dates and the displayed breakdown.
 await click('home');
 await p.evaluate(()=>{
   const rows=[
     ['Robin Hart','North'],['Alex Cole','North'],['Casey Grant','South'],['Devin Moss','West']
   ];
   state.orgs=[{id:'active',name:'Service',coachNames:['North','South']},{id:'empty',name:'Training',coachNames:['East']}];
   const headers=['Representative','Coach','Coaching Date','Session ID'];
   state.data.documented_coaching={headers,rows:rows.map(([rep,coach],i)=>({Representative:rep,Coach:coach,'Coaching Date':'2026-11-19','Session ID':'S'+i}))};
   const h=['Name','Sheet','Date','Consumer Opportunities'];
   const stats=rows.flatMap(([Name,Sheet],i)=>['2026-10-25','2026-11-01','2026-11-08','2026-11-15'].map((Date,j)=>
     ({Name,Sheet,Date,'Consumer Opportunities':[[0,15,16,0],[100,10,20,100],[50,15,15,50],[0,50,50,0]][i][j]})));
   stats.push({...stats[9]}); // Importing the same measurement twice cannot put South over 30.
   state.data.weeklyRetail={headers:h,rows:stats,config:AllStarDatedStats.defaultConfig('weeklyRetail',h,stats)};
   markDataIndexDirty('variable filters',{sources:['documented_coaching','weeklyRetail']});
 });
 await click('start','coach');await field('title').fill('Opportunity cutoffs');
 await field('start').fill('2026-11-19');await field('end').fill('2026-11-19');
 await click('browseTeams');
 const orgChoice=name=>p.locator('input[data-team-list="orgs"][value="'+name+'"]');
 await orgChoice('Training').waitFor({state:'visible'});
 await p.locator('#ri-team-search').fill('Service');
 await orgChoice('Service').check();await p.locator('#ri-apply').click();
 await click('run');await p.locator('#ri-data').waitFor();
 assert.match(await gridText(),/Casey Grant/);assert.doesNotMatch(await gridText(),/Devin Moss/);
 await click('valueFilters');await p.locator('#ri-variable-add').click();
 const variable=name=>p.locator('#ri-variables [data-var-'+name+']');
 const threshold=p.locator('#ri-variables [data-limit-from]');
 const applyNumber=()=>p.locator('#ri-apply').click();
 await variable('source').selectOption('weeklyRetail');
 await variable('search').fill('consumer opp');
 assert.equal(await variable('field').inputValue(),'Consumer Opportunities');
 assert.equal(await variable('level').inputValue(),'rep');
 assert.equal(await variable('aggregate').inputValue(),'sum');
 assert.equal(await variable('date').inputValue(),'Date');
 await variable('start').fill('2026-11-09');await variable('end').fill('2026-11-08');
 await threshold.fill('30');await applyNumber();
 assert.match(await p.locator('#ri-limit-error').innerText(),/on or after/);
 await variable('start').fill('2026-11-01');await applyNumber();
 await p.locator('#ri-data').waitFor();
 assert.match(await gridText(),/Robin Hart/);assert.doesNotMatch(await gridText(),/Alex Cole|Casey Grant|Devin Moss/);
 await field('keys.0').selectOption('coach');
 assert.match(await gridText(),/North\s+1/);assert.doesNotMatch(await gridText(),/South/);
 await click('valueFilters');await variable('level').selectOption('coach');await applyNumber();
 await p.locator('#ri-data').waitFor();
 assert.match(await gridText(),/North\s+2/);assert.doesNotMatch(await gridText(),/South/);
 await field('keys.0').selectOption('rep');
 assert.match(await gridText(),/Alex Cole/);assert.doesNotMatch(await gridText(),/Casey Grant/);
 await openDig();assert.equal(await digRows.count(),2);assert.doesNotMatch(await dig('grid').innerText(),/Casey Grant/);await dig('close').click();
 await click('export');
 const [download]=await Promise.all([p.waitForEvent('download'),click('xlsx')]);
 const names=await p.evaluate(b=>{
   const wb=XLSX.read(b,{type:'base64'});
   return XLSX.utils.sheet_to_json(wb.Sheets['Matching activity'],{header:1}).slice(1).map(r=>r[0]);
 },fs.readFileSync(await download.path()).toString('base64'));
 assert.deepEqual(names.sort(),['Alex Cole','Robin Hart']);
 await click('save');await p.waitForFunction(()=>document.querySelector('#ri [role=status]').textContent.startsWith('Saved'));
 await click('saved');await p.locator('#ri-library').fill('Opportunity cutoffs');await click('past');
 assert.match(await gridText(),/Alex Cole/);assert.doesNotMatch(await gridText(),/Casey Grant/);
 await click('valueFilters');assert.equal(await variable('level').inputValue(),'coach');
 assert.equal(await variable('start').inputValue(),'2026-11-01');
 await threshold.fill('61');await applyNumber();
 await p.locator('#ri h1').filter({hasText:'No groups match'}).waitFor();
 await click('clearValues');assert.match(await gridText(),/Casey Grant/);assert.doesNotMatch(await gridText(),/Devin Moss/);
 // Optional worksheet inputs use the name/login crosswalk, date mapping, and the activity team's coach.
 await click('home');await click('start','coach');
 await upload('source',{
   Activity:[['User Name','Coach','Coaching Date','Session ID'],['one','A','2026-12-01',1],['two','A','2026-12-01',2],['three','B','2026-12-01',3]],
   People:[['Login','Full Name'],['one','Robin Hart'],['two','Alex Cole'],['three','Casey Grant']],
   Volume:[['Representative','Posting','Jobs'],['Robin Hart','11/01/2026',11],['Robin Hart','11/15/2026',9],
     ['Alex Cole','11/11/2026',11],['Casey Grant','11/01/2026',30],['Casey Grant','12/01/2026',20]]
 });
 await p.locator('[data-fold="people"] summary').click();
 await field('peopleSource').selectOption(tab('People'));
 await click('valueFilters');await p.locator('#ri-variable-add').click();
 await variable('source').selectOption(tab('Volume'));
 await variable('field').selectOption('Jobs');await variable('level').selectOption('coach');
 await variable('start').fill('2026-11-01');await variable('end').fill('2026-11-15');await threshold.fill('30');
 await applyNumber();assert.match(await p.locator('#ri-limit-error').innerText(),/date column/);
 await variable('date').selectOption('Posting');await applyNumber();await click('run');
 await p.locator('#ri-data').waitFor();
 assert.match(await gridText(),/Robin Hart/);assert.match(await gridText(),/Alex Cole/);assert.doesNotMatch(await gridText(),/Casey Grant/);
 await click('valueFilters');await variable('level').selectOption('rep');
 await p.locator('#ri-variables [data-limit-op]').selectOption('between');
 await threshold.fill('20');await p.locator('#ri-variables [data-limit-to]').fill('30');await applyNumber();
 await p.locator('#ri-data').waitFor();
 assert.match(await gridText(),/Casey Grant/);assert.match(await gridText(),/Robin Hart/);assert.doesNotMatch(await gridText(),/Alex Cole/);
 await click('valueFilters');await p.locator('#ri-limit-add').click();
 await p.locator('#ri-limits [data-limit-op]').selectOption('gt');await p.locator('#ri-limits [data-limit-from]').fill('1');
 await applyNumber();await p.locator('#ri h1').filter({hasText:'No groups match'}).waitFor();
 await click('clearValues');assert.match(await gridText(),/Alex Cole/);
 }
 // A transfer after the matching session should survive a separate ID collision.
 await p.reload();await p.waitForFunction(()=>state.startup.completed);await loadWeeklyData();
 await p.evaluate(()=>{
   const {headers,rows}=state.data.documented_coaching;
   headers.push('Employee ID');
   rows[0]['Employee ID']=42;
   Object.assign(rows[1],{'Employee ID':' 42 ',Coach:'New Team','Coaching Date':'2026-11-30'});
   rows[2]['Employee ID']='101';
   rows.push({...rows[2],'Employee ID':'102','Session ID':'other'});
   bumpVersion('data');
 });
 await p.locator('[data-as-section="Research"]').first().click();
 await click('start','impact');await click('newType');await field('draft.name').fill('Transfer check');
 await field('draft.terms').fill('Appointment Rate');await click('saveType');
 await p.locator('[data-find="0"]').fill('Cash');await p.locator('#ri .ri-options button').filter({hasText:'Cash / Consumer Appointment Rate'}).first().click();
 await field('start').fill('2026-11-01');await field('end').fill('2026-11-30');
 await field('controls').check();await field('complete').check();await click('run');
 await p.locator('#ri-data').waitFor();
 assert.match(await p.locator('#ri-finding').innerText(),/1 eligible/);
 await field('keys.0').selectOption('coach');
 assert.match(await p.locator('#ri-data').innerText(),/New Team/);
 await click('exclusions');assert.match(await p.locator('#ri dialog').innerText(),/Jane Smith[\s\S]*Employee ID/);
 assert.deepEqual(errors,[]);console.log('Research studio browser checks passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});