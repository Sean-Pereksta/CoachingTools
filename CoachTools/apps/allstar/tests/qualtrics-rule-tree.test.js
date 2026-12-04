'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ui=fs.readFileSync(path.join(__dirname,'../qualtrics/individual-ui.js'),'utf8');
class Element {
  constructor(tag){
    this.tag=tag;this.children=[];this.dataset={};this.classList={add(){}};
  }
  appendChild(el){this.children.push(el);}
  replaceChildren(){this.children=[];}
  setAttribute(key,value){this[key]=value;}
  all(){return [this,...this.children.flatMap(el=>el.all())];}
  find(cls){return this.all().filter(el=>el.className===cls);}
  check(value){this.checked=value;this.onchange();}
}
const rules=[
  {id:'b',title:'Score 10',baseName:'QA'},
  {id:'a',title:'Score 2',baseName:'QA',message:'Review introductions'},
  {id:'c',title:'Second only',baseName:'QA 2'},
  {id:'d',title:'Other rule',baseName:'Unloaded'}
];
const sheets=['QA 2','QA 1'].map(sheetName=>({sheetName,workbookName:'Weekly.xlsx',multi:true}));
const files=new Map([['a',sheets],['b',sheets],['c',[sheets[0]]]]);
const context={
  document:{createElement:tag=>new Element(tag)},state:{dashboardFiles:sheets},
  QualtricsWorkflow:require('../qualtrics/workflow.js'),individualReportFilesByRule:()=>files,
  ruleNeedsReportFile:()=>true,ruleTypeLabel:()=>'Report'
};
vm.runInNewContext(ui.slice(ui.indexOf('function ruleSourcePaths('),ui.indexOf('function renderIndividualRuleOptions(')),context);
const host=new Element('div'),selected=new Set(['d']);
let changes=0;
const draw=query=>context.renderSourceTree(host,rules,query,{selected,onChange:()=>changes++});
draw('');
assert.deepEqual(host.find('sourceTitle').map(el=>el.textContent),['Unloaded','Other rule','Weekly.xlsx','QA 1','Score 2','Score 10','QA 2','Score 2','Score 10','Second only']);
const workbook=host.children[1],toggle=workbook.find('sourceToggle')[0];
assert.equal(toggle['aria-expanded'],'false');
toggle.onclick();
assert.equal(toggle['aria-expanded'],'true');
assert.equal(changes,0,'expanding does not select');
const [book,first,a,b,second,otherA]=workbook.find('sourceCheck');
a.check(true);
assert.ok(otherA.checked&&book.indeterminate&&first.indeterminate&&second.indeterminate);
first.check(true);
assert.ok(b.checked&&first.checked&&book.indeterminate);
book.check(true);
assert.deepEqual([...selected].sort(),['a','b','c','d']);
assert.equal(workbook.find('sourceTotal')[0].textContent,'3 / 3');
draw('weekly score 10');
assert.ok(host.find('sourceToggle').every(el=>el['aria-expanded']==='true'));
assert.equal(host.find('sourceLeaf').length,2);
host.find('sourceCheck')[0].check(false);
assert.deepEqual([...selected],['d'],'a filtered branch still controls the entire branch');
assert.equal(changes,4);
draw('');
assert.equal(host.children[1].find('sourceToggle')[0]['aria-expanded'],'true','clearing search restores expansion');
let opened;
context.renderSourceTree(host,rules,'introductions',{activeId:'a',onOpen:rule=>opened=rule.id});
assert.equal(host.find('sourceCheck').length,0);
const leaf=host.find('sourceLeaf')[0];
assert.equal(leaf['aria-pressed'],'true');
leaf.onclick();
assert.equal(opened,'a');
console.log('Qualtrics rule tree tests passed');
