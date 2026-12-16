'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');

const sides=['Concern','Strength'];
async function checkLayout(page,width,variables) {
  await page.setViewportSize({width,height:800});
  await page.evaluate(expectVariables=>{
    const root=document.getElementById('individualRuleSection');
    const cards=[...root.querySelectorAll('.individualSide')];
    const check=(pass,message)=>{if(!pass)throw Error(innerWidth+'px: '+message);};
    check(cards.length===2,'Both outcomes are available');
    for(const card of cards) {
      const field=card.querySelector('textarea');
      const bounds=card.getBoundingClientRect();
      const controls=card.querySelectorAll('input,select,textarea,button');
      for(const control of controls) {
        const box=control.getBoundingClientRect();
        if(!box.width)continue;
        check(box.left>=bounds.left && box.right<=bounds.right &&
          box.top>=bounds.top && box.bottom<=bounds.bottom,'Control escaped '+card.className);
      }
      for(const node of [root,card,field,card.querySelector('.individualSideGrid'),card.querySelector('.individualVariableList')]) {
        check(node.scrollWidth<=node.clientWidth+1,'Horizontal overflow in '+(node.id||node.className));
      }
      check(field.clientHeight>0 && field.getBoundingClientRect().bottom<=card.querySelector('.individualVariableList').getBoundingClientRect().top,'Message covers variables');
      if(expectVariables) {
        check(card.querySelector('[data-individual-variable]'),'Variable present');
        check(field.scrollHeight>field.clientHeight,'Long messages can be scrolled');
        check(field.offsetHeight<=parseFloat(getComputedStyle(field).maxHeight)+1,'Message stays within height limit');
      }
    }
    const [c,s]=cards.map(card=>card.getBoundingClientRect());
    check(c.right<=s.left || c.bottom<=s.top,'Outcome cards overlap');
  },variables);
}

(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
  try {
    const page=await browser.newPage({viewport:{width:1366,height:800}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(path.join(__dirname,'../qualtrics/generator.html')).href);
    await page.waitForFunction(()=>!!document.getElementById('weeklyReviewRoot')?.__weeklyReview);
    await page.locator('[data-tab="rules"]').click();
    await page.locator('#qtNew').click();
    await page.locator('#individualStrengthEnabled').check();
    await checkLayout(page,1366,false);
    const expected={};
    for(const side of sides) {
      await page.locator('#addIndividual'+side+'VariableBtn').click();
      const variables=page.locator('#individual'+side+'Variables');
      await variables.locator('[data-variable-name]').fill('AR');
      await variables.locator('[data-variable-source]').fill('Consumer Appointment Rate');
      const field=page.locator('#individual'+side+'Message');
      const body=side+' for (FirstName)\n'+('Your rate was (AR).\n').repeat(35)+'x'.repeat(640);
      await field.fill(body);
      await field.press('Control+End');
      await field.press('Enter');
      await page.keyboard.type('Last line');
      expected[side.toLowerCase()]=body+'\nLast line';
      assert.equal(await field.inputValue(),expected[side.toLowerCase()]);
      const caret=await field.evaluate(el=>el.selectionEnd===el.value.length &&
        el.scrollHeight-el.scrollTop-el.clientHeight<=parseFloat(getComputedStyle(el).paddingBottom)+2);
      assert.ok(caret,side+' keeps the last line visible while typing');
    }
    for(const width of [1920,1440,1366,1280,1211,1210,1024,841,768,375])await checkLayout(page,width,true);
    await page.setViewportSize({width:1366,height:800});
    await page.locator('#qtPanel').click();
    await checkLayout(page,1366,true);
    const config=await page.evaluate(()=>readRuleForm().individualMessage);
    for(const [key,value] of Object.entries(expected)){
      assert.equal(config[key].message,value,'Soft wrapping preserves literal tokens and line breaks');
      assert.equal(config[key].variables[0].name,'AR');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS Qualtrics Concern and Strength editor containment, typing, scrolling, wrapping and variables');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
