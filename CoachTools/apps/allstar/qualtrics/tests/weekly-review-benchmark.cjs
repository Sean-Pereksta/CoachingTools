'use strict';

// Playwright + Chromium. Uses an isolated browser context and an empty origin.
// Measures rendering and an actual IndexedDB read, including the next animation frame.
const {chromium} = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const base = path.join(__dirname,'..');

async function main() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,
    args:['--disable-crashpad-for-testing']});
  try {
    const page = await browser.newPage({viewport:{width:1366,height:768}});
    await page.route('http://localhost/weekly-benchmark', route=>route.fulfill({contentType:'text/plain',body:''}));
    await page.goto('http://localhost/weekly-benchmark');
    await page.addScriptTag({path:path.join(base,'weekly-review-archive.js')});
    const count = await page.evaluate(async () => {
      const last = '2026-11-28', weekAt = n => new Date(Date.parse(last)-n*604800000).toISOString().slice(0,10);
      let total = 0;
      for (let n=49;n>=0;n--) {
        const week = weekAt(n), observations = [];
        for (let r=0;r<200;r++) for (let b=0;b<5;b++) {
          const numerator = (r+b+n)%5===0 ? 6 : 10;
          observations.push({week,repId:'r'+r,repName:'Representative '+String(r).padStart(3,'0'),
            team:'Retail',coach:'Coach '+r%10,behaviorId:'b'+b,behavior:'Behavior '+b,category:'Category '+b%3,
            denominator:12,numerator,result:numerator*100/12,goal:80,minSample:5,direction:'higher',
            source:'Weekly sheet',ruleVersion:'1',historyAvailable:true,
            ruleEvidence:[{ruleId:'rule-'+b,ruleName:'Weekly behavior '+b+' under goal',ruleVersion:'1',
              pulled:numerator<9.6,criteria:['Below 80% on five or more opportunities'],
              requirements:['practice behavior '+b],canVerify:true,historyAvailable:true}]});
        }
        await WeeklyReviewArchive.saveWeek({week,scope:{team:'Retail'},observations});
        total += observations.length;
      }
      window.WeeklyReviewAdapter = {context:()=>({week:last,ready:false}),evaluate:async()=>({})};
      return total;
    });
    assert.equal(count,50000);
    for (const file of ['weekly-review-model.js','weekly-review-emails.js','weekly-review-ui.js'])
      await page.addScriptTag({path:path.join(base,file)});
    await page.addStyleTag({path:path.join(base,'weekly-review-ui.css')});
    const numbers = await page.evaluate(async () => {
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      async function waitUntil(ready) {
        const deadline = performance.now()+15000;
        while (!ready()) {
          if (performance.now()>deadline) throw Error('Timed out waiting for rendered benchmark state.');
          await frame();
        }
      }
      async function open() {
        const node = document.createElement('section');
        document.body.replaceChildren(node);
        const mounted = QualtricsWeeklyReviewUI.mount(node);
        await mounted.ready;
        await waitUntil(()=>node.querySelector('[data-act="person"]'));
        await frame();
        return node;
      }
      const mountStart = performance.now();
      const initial = await open();
      const cold = performance.now()-mountStart;
      const groups = initial.querySelectorAll('[data-rule-group]');
      if (groups.length!==5) throw Error('Expected five saved-rule groups on the weekly queue.');
      groups[0].open = true;
      await waitUntil(()=>groups[0].querySelector('[data-rule-body] tbody tr'));
      const times = {queue:[],history:[],filter:[]};
      for (let i=0; i<30; i++) {
        let start = performance.now();
        const node = await open();
        times.queue.push(performance.now()-start);
        const search = node.querySelector('[data-field="search"]');
        start = performance.now();
        search.value = 'Representative '+String(i).padStart(3,'0');
        search.dispatchEvent(new Event('input',{bubbles:true}));
        await waitUntil(()=>node.querySelector('[data-slot="results"]').textContent.includes(search.value)
          && node.querySelectorAll('[data-act="person"]').length<=6);
        await frame();
        times.filter.push(performance.now()-start);
        const person = node.querySelector('[data-act="person"]');
        start = performance.now();
        person.click();
        await waitUntil(()=>node.querySelector('.wr-timeline li'));
        await frame();
        times.history.push(performance.now()-start);
      }
      const p95 = a => +a.sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1].toFixed(1);
      return {coldMs:+cold.toFixed(1),warmQueueP95Ms:p95(times.queue),historyP95Ms:p95(times.history),filterP95Ms:p95(times.filter)};
    });
    console.log(JSON.stringify({chromium:browser.version(),observations:count,repetitions:30,...numbers},null,2));
  } finally {await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
