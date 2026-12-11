'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const directory = path.join(__dirname, '../qualtrics');
const read = name => fs.readFileSync(path.join(directory, name), 'utf8');
const ctx = vm.createContext({console, setTimeout, clearTimeout, performance});
ctx.window = ctx;
ctx.addEventListener = () => {};
ctx.dispatchEvent = () => {};
ctx.CustomEvent = class {};
const run = source => vm.runInContext(source, ctx);
for (const name of ['insights','workflow','individual-messages','individual-ui','weekly-review-adapter']) run(read(name+'.js'));
const generator = read('generator.html');
const script = generator.slice(generator.indexOf("const DB_NAME ="),generator.lastIndexOf('init().catch'));
run(script);
run(`
  els.reportDate={value:'2026-12-05'};
  state.rules=['name','closing','omitted'].map((id,i)=>normalizeRule({id,title:['Caller Name','Confirm Next Step','Unloaded workbook'][i],
    baseName:id,agentHeader:'Agent Name',criteria:[{header:'Score %',operator:'lt',value:'80%'}],
    coaching:{mode:'descriptionContains',descriptionPhrases:[id==='name'?'caller name':'next step']}}));
  state.dashboardFiles=state.rules.slice(0,2).map((rule,i)=>({id:rule.id,ruleId:rule.id,fileName:rule.id+'.xlsx',sheetName:'Team A',rows:[
    {'Agent Name':'Morgan Reed','Employee ID':'R01',Coach:'Taylor Brooks','Score %':i?'88%':'0%',Passed:i?11:0,'Eligible Calls':12},
    {'Agent Name':'Empty Sample',Coach:'Taylor Brooks','Score %':'0%',Passed:0,'Eligible Calls':0},
    {'Agent Name':'Broken Field',Coach:'Taylor Brooks','Eligible Calls':12},
    {'Agent Name':'',Coach:'Taylor Brooks','Score %':'0%','Eligible Calls':12}
  ]}));
  state.masterFileNames.coaching='Documented.xlsx';
  state.coachingRows=[
    {repKey:'stable:r01',date:parseDate('2026-12-04'),type:'General',desc:'Practiced caller name.',searchText:'Practiced caller name.'},
    {repKey:'stable:r01',date:parseDate('2026-12-05'),type:'General',desc:'',searchText:'General'},
    {repKey:'stable:r01',date:parseDate('2026-12-06'),type:'General',desc:'next step',searchText:'next step'}
  ];
  state.concernHistoryLoad={counts:new Map([['morgan reed',3]]),names:[{name:'Morgan Reed',count:3}]};
`);
(async () => {
  const result = await run("WeeklyReviewAdapter.evaluate({week:'2026-12-05',settings:{trackedRuleIds:['name','closing','omitted']}})");
  const get = (name, id) => result.observations.find(x => x.repName === name && x.ruleId === id);
  assert.equal(result.roster.length,3);
  assert.deepEqual([get('Morgan Reed','name').result,get('Morgan Reed','name').numerator,get('Morgan Reed','name').denominator],[0,0,12]);
  assert.equal(get('Morgan Reed','name').below,true);
  assert.equal(get('Morgan Reed','closing').below,false);
  assert.match(get('Morgan Reed','omitted').gap,/sheet was not loaded/);
  assert.match(get('Empty Sample','name').gap,/No eligible calls/);
  assert.match(get('Broken Field','name').gap,/Score %/);
  assert.equal(result.exclusions.filter(x=>/identity/.test(x.reason)).length,2);
  assert.equal(result.events.filter(e => e.topicVerified).length,1);
  assert.equal(result.events.find(e => e.topicVerified).behavior,'Caller Name');
  assert.equal(result.events.some(e => e.date>'2026-12-05'),false);
  assert.ok(result.events.some(e => !e.topicVerified));
  assert.equal(result.legacyAppearances[0].count,3);
  const prior = await run("WeeklyReviewAdapter.evaluate({week:'2026-11-28',settings:{trackedRuleIds:['name']}})");
  assert.match(prior.observations[0].gap,/belongs to reporting week/);
  run(`
    const coreName=repKey('Morgan Reed');
    state.teamMap.set(coreName,{name:'Morgan Reed',team:'Team A',coach:'Taylor Brooks'});
    state.coachingRows.push({repKey:coreName,date:parseDate('2026-12-05'),type:'General',desc:'Practiced caller name.',searchText:'Practiced caller name.'});
    const scoped=normalizeRule({id:'scoped',baseName:'scoped',title:'Wiper Offer',criteria:[],
      individualMessage:{concern:{enabled:true,sourceType:'scopedReportField',field:'Offered %',operator:'lt',threshold:'75%'}}});
    state.rules.push(scoped);
    state.dashboardFiles.push({id:'scoped',ruleId:'scoped',fileName:'scoped.xlsx',rows:[{'Agent Name':'Morgan Reed','Offered %':'60%','Eligible Calls':10}]});
  `);
  const joined=await run("WeeklyReviewAdapter.evaluate({week:'2026-12-05',settings:{trackedRuleIds:['name','scoped']}})");
  assert.equal(joined.roster.filter(rep=>rep.repName==='Morgan Reed').length,1);
  assert.ok(joined.events.filter(e=>e.topicVerified).every(e=>e.repId==='stable:r01'));
  assert.ok(joined.observations.some(o=>o.ruleId==='scoped' && o.repId==='stable:r01' && o.result===60 && o.below));
  run(`
    const alias=normalizeRule({id:'alias',baseName:'alias',title:'Personal Greeting Rule',
      agentHeader:'Agent Name',criteria:[{header:'Score %',operator:'lt',value:'75%'}],
      coaching:{mode:'typeOrDescription',typeValue:'Greeting Practice',descriptionPhrases:['personal greeting','customer salutation']}});
    state.rules.push(alias);
    state.dashboardFiles.push({...state.dashboardFiles[0],id:'alias',ruleId:'alias',fileName:'alias.xlsx'});
    state.coachingRows.push({repKey:'stable:r01',date:parseDate('2026-12-05'),type:'Greeting Practice',desc:'Discuss customer salutation.',searchText:'Greeting Practice Discuss customer salutation.'});
  `);
  const aliasSetup="({week:'2026-12-05',settings:{trackedRuleIds:['name','alias'],behaviors:{alias:{behaviorId:'caller name'}}}})";
  const aliases=await run('WeeklyReviewAdapter.evaluate'+aliasSetup);
  const alias=aliases.observations.find(o=>o.ruleId==='alias' && o.measured).ruleEvidence[0];
  assert.equal(alias.pulled,true);
  assert.equal(alias.lookbackStart,'2026-11-21');
  assert.equal(alias.lookbackDays,14);
  assert.match(alias.requirements.join(' '),/Greeting Practice/);
  assert.match(alias.requirements.join(' '),/personal greeting/);
  assert.match(alias.criteria.join(' '),/Score % < 75%/);
  const aliasMatches=aliases.events.flatMap(e=>e.ruleMatches.map(match=>({...match,date:e.date}))).filter(m=>m.topicVerified && m.ruleId==='alias');
  assert.equal(aliasMatches.length,1);
  assert.deepEqual(Array.from(aliasMatches[0].matchedTerms),['Greeting Practice','customer salutation']);
  assert.equal(aliasMatches[0].date,'2026-12-05');
  assert.ok(aliasMatches[0].ruleVersion);
  assert.ok(!aliases.events.find(e=>e.date==='2026-12-04').ruleMatches.some(m=>m.ruleId==='alias' && m.topicVerified));
  run("state.coachingRows=[];state.coachingDiagnostics={headers:[],received:0};");
  const emptyFallback=await run('WeeklyReviewAdapter.evaluate'+aliasSetup);
  assert.ok(emptyFallback.observations.every(o=>o.ruleEvidence.every(r=>!r.historyAvailable)));
  run("state.coachingDiagnostics.headers=['Associate Name','Documented Coaching Date','Coaching Type'];");
  const emptyValidated=await run('WeeklyReviewAdapter.evaluate'+aliasSetup);
  assert.ok(emptyValidated.observations.every(o=>o.ruleEvidence.every(r=>r.historyAvailable)));
  run("state.masterRows.coaching=[{repKey:'stable:r01',rawName:'Morgan Reed',date:null}];");
  const undated=await run('WeeklyReviewAdapter.evaluate'+aliasSetup);
  assert.ok(undated.observations.filter(o=>o.repId==='stable:r01').every(o=>!o.historyAvailable));
  console.log('Weekly Review generator adapter: aliased rule-specific triggers, phrase/type evidence, source gaps, empty/undated coaching, valid zero and identity joins passed.');
})().catch(error => {console.error(error);process.exitCode=1;});
