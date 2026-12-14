'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const p=await browser.newPage();
  p.on('pageerror',e=>console.log('pageerror',e.message));
  p.setDefaultTimeout(6500);
  await p.goto(require('node:url').pathToFileURL(path.resolve(__dirname,'../index.html')).href);
  await p.waitForTimeout(1200);
  const metrics=await p.evaluate(async()=>{
    const $=id=>document.getElementById(id),select=$('globalScopeSelect');
    const arr=Array.from({length:8000},(_,n)=>new Option((n<260?'Coach: ':'Representative: ')+'Person '+n,(n<260?'coach:':'representative:')+n));select.append(...arr);
    await new Promise(r=>setTimeout(r,50));
    CoachToolsStorage.setScope({mode:'coach',personId:'1',coaches:['Person 1'],label:'Person 1'});
    await new Promise(r=>setTimeout(r,300));
    $('changeScope').click();
    const shown=$('scopeResults').children.length;
    let alerts=0;window.addEventListener('coachtools:scope-updated',()=>alerts++);
    const start=performance.now();$('scopeAllPeople').click();const click=performance.now()-start;
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const painted=performance.now()-start;
    const selected=CoachToolsStorage.getScope();
    window.postMessage({type:'coachtools:scope-updated',detail:selected},'*');await new Promise(r=>setTimeout(r,150));
    return {click,painted,shown,alerts,mode:selected.mode,label:$('activeScopeName').textContent};
  });
  console.log(metrics);assert.equal(metrics.mode,'all');assert.equal(metrics.alerts,1);assert(metrics.shown<=101);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});