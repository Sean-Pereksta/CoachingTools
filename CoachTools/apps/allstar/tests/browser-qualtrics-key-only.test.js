'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const JSZip = require('../../../vendor/jszip.min.js');

async function exercise(browser,embedded){
  const context=await browser.newContext({acceptDownloads:true});
  const page=await context.newPage(), errors=[];
  page.setDefaultTimeout(10000);
  page.on('pageerror',err=>errors.push(err.message));
  page.on('dialog',dialog=>dialog.accept());
  let f=page.mainFrame();
  try{
    await page.goto(pathToFileURL(path.join(__dirname,'..',embedded?'allstar.html':'qualtrics/generator.html')).href);
    if(embedded){
      await page.waitForFunction(()=>typeof document.getElementById('qualtricsEmailBtn')?.onclick==='function');
      await page.locator('#qualtricsEmailBtn').evaluate(btn=>btn.click());
      f=await (await page.locator('#qualtricsEmailFrame').elementHandle()).contentFrame();
      await page.waitForFunction(()=>!!state.qualtricsCoreConnectedSignature);
    }
    await f.waitForFunction(()=>!!document.querySelector('#weeklyReviewRoot')?.__weeklyReview);
    const run=f.locator('#generateWeeklyReport'), send=f.locator('#generateReportBtn');
    const checks=()=>f.locator('#qtChecks').textContent();
    await f.evaluate(async embedded=>{
      await saveRuleObj(normalizeRule({id:'qa',title:'Call Quality',ruleType:'statRule',
        individualMessage:{concern:{enabled:true,sourceType:'legacy',operator:'legacy',message:'Check call quality'},strength:{enabled:false}},
        statRule:{metric:'callQuality',goalRaw:'90%',lookbackWeeks:4,minimumMode:'weeks',minWeeks:1}}),{fullRender:false});
      const date=els.reportDate.value, older=ymd(addDays(parseDate(date),-12));
      const csv=['Agent Name,Team,Coach,Interaction Start Time,Score %',
        'Morgan Reed,Retail,Taylor Brooks,'+date+'T23:59:59,72%',
        'Avery Cole,Retail,Taylor Brooks,'+date+',97%',
        'Avery Cole,Retail,Taylor Brooks,'+ymd(addDays(parseDate(date),1))+',30%',
        'Robin Bell,Retail,Taylor Brooks,'+older+',81%'].join('\r\n');
      if(embedded){
        const [headers,...records]=csv.split('\r\n').map(row=>row.split(','));
        const rows=records.map(values=>Object.fromEntries(headers.map((key,i)=>[key,values[i]])));
        await importAllStarCoreFiles({files:{qa:{rows,fileName:'90-day QA.csv'}}});
      }else await loadQA(new File([csv],'90-day QA.csv',{type:'text/csv'}));
      switchTab('report');
    },embedded);
    const generate=async()=>{
      assert.equal(await run.isDisabled(),false,await checks());
      await run.click();
      await f.waitForFunction(()=>!document.getElementById('generateWeeklyReport').disabled);
      assert.ok(await f.locator('#qtDownloads').isVisible(),await f.locator('#qtRunMessage').textContent());
    };
    const coachEmail=async format=>{
      await f.locator('#qtEmailFormat').selectOption(format);
      assert.ok(await send.isEnabled());
      const download=page.waitForEvent('download');
      await send.click();
      const zip=await JSZip.loadAsync(require('node:fs').readFileSync(await (await download).path()));
      assert.equal(zip.file(/\.eml$/).length,2);
      assert.equal(zip.file(/^Executive.*\.eml$/).length,1);
      const message=await zip.file(/Taylor[ _]Brooks.*\.eml$/)[0].async('string');
      return Buffer.from(message.split('base64\r\n\r\n')[1].split('\r\n--')[0],'base64').toString('utf8');
    };
    assert.match(await checks(),/90-Day QA.*Key files only/);
    assert.doesNotMatch(await checks(),/Upload report|Weekly Stats/);
    assert.deepEqual(await f.evaluate(()=>individualPreflight().flatMap(r=>r.issues.filter(s=>/Weekly Stats|report file/i.test(s)))),[]);
    await generate();
    for(const format of ['classic','byRule']){
      const text=await coachEmail(format);
      assert.match(text,/Call Quality/);
      assert.match(text,/Morgan Reed/);
      assert.match(text,/Robin Bell/,'the saved lookback includes intermittent evaluations');
      assert.doesNotMatch(text,/Avery Cole|0% coached|No matching Call Quality coaching/);
      if(format==='classic')assert.match(text,/Coaching history unavailable/);
    }
    await f.evaluate(()=>{
      els.hideRepsWithoutRecentStats.checked=true;
      WeeklyFlow.update();
    });
    assert.ok(await run.isDisabled());
    assert.match(await checks(),/! Weekly Stats/);
    await f.evaluate(async()=>{
      els.hideRepsWithoutRecentStats.checked=false;
      const date=els.reportDate.value;
      await loadCoaching({name:'Coaching.csv',__allStarRows:[
        {'Associate Name':'Morgan Reed','Job Coach':'Taylor Brooks','Coaching Date':date,Description:'Other topic'}]});
      await loadChecklist({name:'Checklist.csv',__allStarRows:[
        {'Associate Name':'Morgan Reed','Job Coach':'Taylor Brooks','Incident Date':date,Incident:'Attendance'}]});
      await loadWeeklyStats({name:'Weekly.csv',__allStarRows:[
        {'Agent Name':'Morgan Reed',Team:'Retail',Coach:'Taylor Brooks','Date Column':date,'Consumer Appointments':5,'Consumer Opportunities':10}]});
      const field=(id,column,book,sheet)=>({id,kind:'field',name:column,matchBy:sheet?'both':'file',
        book,sheet,column,agent:'Agent Name',agg:'last',pct:true});
      const plan={enabled:true,autoTarget:true,limit:'',mode:'conditions',messages:[],
        metrics:[field('ar','Consumer Appointment Rate','KPI Scorecard',''),field('cq','Clarifying Questions','Language Behaviors','Discovery')],
        filter:{logic:'and',items:[{metric:'ar',op:'gt',value:'50%'},{metric:'cq',op:'lt',value:'15%'}]}};
      await saveRuleObj(normalizeRule({id:'joined',title:'Discovery follow-up',ruleType:'multiHeader',plan}),{fullRender:false});
      await addDashboardFiles([new File(['Agent Name,Consumer Appointment Rate\r\nAvery Cole,63%\r\nMorgan Reed,40%'],
        'Dec KPI Scorecard.csv',{type:'text/csv'})]);
      switchTab('report');
    });
    assert.ok(await run.isDisabled());
    assert.match(await checks(),/Missing source for Clarifying Questions/);
    const XLSX=require('../../../vendor/xlsx.full.min.js'),book=XLSX.utils.book_new();
    for(const [sheet,value] of [['West Discovery',.08],['Unrelated',.99]]){
      const rows=[['Agent Name','Clarifying Questions'],['Avery Cole',value],['Morgan Reed',.05]];
      XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(rows),sheet);
    }
    await f.locator('[data-tab=reportfiles]').click();
    await f.locator('#dashboardInput').setInputFiles({name:'Language Behaviors December.xlsx',
      mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer:Buffer.from(XLSX.write(book,{type:'array',bookType:'xlsx'}))});
    await f.locator('.sheetPicker [data-mode="all"]').click();
    await f.locator('.sheetPicker [data-apply]').click();
    await f.waitForFunction(()=>state.dashboardFiles.length===3);
    await f.locator('[data-tab=report]').click();
    assert.match(await checks(),/2 matching report sheets/);
    await generate();
    for(const format of ['classic','byRule']){
      const text=await coachEmail(format);
      assert.match(text,/Call Quality/);
      assert.match(text,/Morgan Reed/);
      assert.match(text,/Discovery follow-up/);
      assert.match(text,/Avery Cole/);
    }
    const scored=await f.evaluate(async()=>{
      await generateReport();
      return state.report.flagged.map(r=>r.ruleId+' / '+r.repName).sort();
    });
    assert.deepEqual(scored,['joined / Avery Cole','qa / Morgan Reed','qa / Robin Bell']);
    await f.locator('[data-tab=rules]').click();
    await f.locator('[data-weekly-rule="joined"]').first().evaluate(el=>el.click());
    await f.locator('[data-tab=report]').click();
    assert.ok(await f.locator('#qtDownloads').isHidden());
    assert.match(await checks(),/Key files only/);
    await generate();
    assert.doesNotMatch(await coachEmail('classic'),/Discovery follow-up|Avery Cole/);
    assert.deepEqual(await f.evaluate(async()=>{
      await generateReport();
      return [...new Set(state.report.flagged.map(r=>r.ruleId))];
    }),['qa']);
    await f.locator('[data-tab=rules]').click();
    await f.locator('[data-weekly-rule="joined"]').first().evaluate(el=>el.click());
    await f.locator('[data-tab=reportfiles]').click();
    await f.locator('#clearDashboardFilesBtn').click();
    await f.locator('[data-tab=report]').click();
    assert.ok(await run.isDisabled());
    assert.match(await checks(),/Discovery follow-up.*No matching report/);
    assert.ok(await f.locator('#qtDownloads').isHidden());
    assert.deepEqual(errors,[]);
  }catch(e){
    console.error({errors,checks:await f.locator('#qtChecks').textContent(),message:await f.locator('#qtRunMessage').textContent()});
    throw e;
  }finally{await context.close();}
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
  try{
    for(const embedded of [false,true])await exercise(browser,embedded);
    console.log('PASS Qualtrics key files and selected report sources');
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
