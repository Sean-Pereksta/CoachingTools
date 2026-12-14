'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');

function verifyRuleTree({tab,listId}){
  function check(condition,message){
    if(!condition) throw new Error(tab+': '+message);
  }
  function clickVisible(control){
    control.scrollIntoView({block:'center',inline:'nearest'});
    const {left,top,width,height}=control.getBoundingClientRect();
    const hit=document.elementFromPoint(left+width/2,top+height/2);
    check(control.contains(hit),'Can click '+control.textContent.trim());
    control.click();
  }
  const savedRules=state.rules;
  state.currentRuleId=null;
  const openTab=()=>document.querySelector('[data-tab="'+tab+'"]').click();
  state.rules=savedRules.slice(0,3);
  openTab();

  const list=document.getElementById(listId);
  const firstToggle=list.querySelector('.sourceToggle');
  const shortHeight=list.clientHeight;
  clickVisible(firstToggle);
  check(list.clientHeight>shortHeight,'A short list grows when a branch opens');
  clickVisible(firstToggle);

  state.rules=savedRules;
  openTab();
  check(list.children.length===20,'All 20 workbook groups are rendered');
  check(list.scrollHeight>list.clientHeight,'The long list scrolls before expanding a branch');

  const workbook=list.lastElementChild;
  const workbookToggle=workbook.querySelector('.sourceToggle');
  const collapsedHeight=workbook.offsetHeight;
  const initialScrollHeight=list.scrollHeight;
  clickVisible(workbookToggle);
  check(workbook.offsetHeight>collapsedHeight,'The last workbook expands at its natural height');
  const sheet=workbook.querySelector('.sourceChildren>.sourceBranch');
  clickVisible(sheet.querySelector('.sourceToggle'));
  const leaf=Array.from(sheet.querySelectorAll('.sourceLeaf')).at(-1);
  check(list.scrollHeight>initialScrollHeight,'Opening a sheet increases the scroll range');
  check(leaf.getBoundingClientRect().bottom<=sheet.getBoundingClientRect().bottom,'The last rule fits inside its sheet');

  clickVisible(leaf);
  check(list.scrollTop>0,'The last rule is reachable by scrolling the list');
  if(tab==='rules') check(state.currentRuleId==='report-20-rule-24','The last rule opens in the editor');
  else check(leaf.querySelector('input').checked,'The last rule can be selected');
  clickVisible(list.lastElementChild.querySelector('.sourceToggle'));
  check(list.scrollHeight===initialScrollHeight,'Closing the branch restores the scroll range');
}

function seedRuleTrees(){
  state.rules=Array.from({length:20},(_,index)=>{
    const report=index+1;
    const count=report===20?24:3;
    return Array.from({length:count},(_,item)=>{
      const rule=item+1;
      return normalizeRule({id:'report-'+report+'-rule-'+rule,title:'Rule '+rule,baseName:'Sheet '+report+' Scores'});
    });
  }).flat();
  state.dashboardFiles=Array.from({length:20},(_,index)=>{
    const report=index+1,workbookName='Report '+report+'.xlsx',sheetName='Sheet '+report+' Scores';
    return {id:'file-'+report,workbookName,fileName:sheetName,sheetName,excel:true,multi:true,status:'matched',headers:['Agent Name'],rows:[]};
  });
}

(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
  try{
    for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
      const page=await browser.newPage({viewport}),errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(pathToFileURL(path.join(__dirname,'../qualtrics/generator.html')).href);
      await page.waitForFunction(()=>typeof state!=='undefined'&&state.db&&document.getElementById('status').textContent.startsWith('Ready.'));
      await page.evaluate(seedRuleTrees);
      await page.evaluate(verifyRuleTree,{tab:'rules',listId:'ruleList'});
      await page.evaluate(verifyRuleTree,{tab:'individual',listId:'individualRuleOptions'});
      assert.deepEqual(errors,[]);
      await page.close();
    }
    console.log('PASS Qualtrics rule tree expansion, scrolling, and rule access on both pages');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
