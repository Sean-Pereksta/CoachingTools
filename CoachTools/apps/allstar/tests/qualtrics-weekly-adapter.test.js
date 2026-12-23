'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Model = require('../qualtrics/weekly-review-model.js');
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
  assert.equal(alias.lookbackStart,'2026-11-14');
  assert.equal(alias.lookbackDays,21);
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

  // Exercise both connected sources through the same bridge and staged imports as All-Star.
  const bridge=vm.createContext({});
  vm.runInContext(read('../js/qualtrics-bridge.js'),bridge);
  ctx.bridgeRow=bridge.qualtricsBridgeRow;
  run(`
    const connectedReview=async (coaching,stats,rows)=>{
      state.identityAliases.clear();
      (await loadCoaching({name:'Coaching.xlsx',__allStarRows:coaching},{stage:true})).apply();
      (await loadWeeklyStats({name:'Weekly.xlsx',__allStarRows:stats},{stage:true})).apply();
      rebuildIdentityAliases();
      applyIdentityToRows(state.coachingRows);
      applyIdentityToRows(state.weeklyStatsRows);
      rebuildTeamMapFromCoreData();
      rebuildDataIndexes();
      state.dashboardFiles[0].rows=rows;
      return WeeklyReviewAdapter.evaluate({week:'2026-12-05',settings:{trackedRuleIds:['name']}});
    };
    const session=(name,fields={})=>bridgeRow({_rep:name,_team:'Taylor Brooks',_date:'2026-11-19',
      _rosterId:'unknown|taylor brooks|'+repKey(name),Description:'Practiced caller name.',...fields},'coaching');
    const statsFor=name=>bridgeRow({_rep:name,_team:'Taylor Brooks',_date:'2026-12-03',
      _rosterId:'retail|taylor brooks|'+repKey(name),'Wiper Rate':'70%'},'stats');
    const flagged=(name,id='')=>({...state.dashboardFiles[0].rows[0],'Agent Name':name,'Employee ID':id});
    const reviewMorgan=(ids,fields)=>connectedReview([session('Morgan Reed',fields)],[statsFor('Morgan Reed')],
      ids.map(id=>flagged('Morgan Reed',id)));
  `);
  const connected=await run("reviewMorgan([''])");
  assert.equal(connected.events.length,1,'Coaching and weekly stats use different generated roster keys for the same person');
  assert.equal(connected.events[0].repId,connected.observations.find(o=>o.below).repId);
  assert.equal(connected.events[0].topicVerified,true);
  assert.equal((await run("reviewMorgan(['R01','R02'])")).events.length,0,'A shared name cannot credit either employee');
  const identified=await run("reviewMorgan(['R01','R02'],{'Employee ID':'R02'})");
  assert.deepEqual(Array.from(identified.events,e=>e.repId),['stable:r02'],'A real employee ID identifies the right person');
  const key='All-Star Representative Key';
  const control='roster|referral|taylor brooks|morgan reed|workbook|sheet';
  assert.equal(bridge.qualtricsBridgeRow({_rosterId:control},'stats')[key],undefined);
  assert.equal(bridge.qualtricsBridgeRow({_rosterId:control,_employeeId:'001'},'qa')[key],'001');
  assert.equal(bridge.qualtricsBridgeRow({_rosterId:'referral||morgan reed',[key]:'R02'},'stats')[key],'R02');
  assert.equal(bridge.qualtricsBridgeRow({_rosterId:'opaque-123'},'coaching')[key],'opaque-123');

  // Every third rep has matching coaching 16 days before the first flag.
  // The other two cohorts have a recent unrelated topic or an older match.
  const batch=await run(`
    const names=Array.from({length:246},(_,i)=>'Example'+i+' Person'+i);
    connectedReview(names.map((name,i)=>session(name,[
      {},{Description:'Practiced confirming next steps.'},{_date:'2026-11-01'}
    ][i%3])),names.map(statsFor),names.map(name=>flagged(name)));
  `);
  const review=Model.build({...batch,week:'2026-12-05'});
  assert.equal(review.totals.recent.reps,246);
  assert.equal(review.totals.recent.withMatch,82);
  assert.equal(review.totals.recent.matched,82);
  assert.equal(review.totals.weeklyNeed.reps,164);
  assert.equal(review.coachingSource.coaching.inWindow,164);
  const byName=new Map(review.ruleDetails.map(r=>[r.repName,r]));
  for (const [i,name] of run('names').entries()) {
    const detail=byName.get(name);
    assert.equal(detail.pulled,true,name);
    assert.equal(detail.recentMatchedDate,i%3===0?'2026-11-19':'',name);
    assert.equal(detail.recentStatus,i%3===0?'Verified coaching':'No matching coaching',name);
  }
  // A configured checklist phrase is an alternative on the incident date.
  // A recent entry timestamp must never revive an old or undated incident.
  const incidentReview=async script=>Model.build({...await run(script),week:'2026-12-05'});
  let model=await incidentReview(`
    const reviewIncident=async (incident,fields={},coaching={},mode='descriptionContains',terms='Wiper offer, save the sale')=>{
      const row=bridgeRow({_rep:'Reed, Morgan',_team:'Taylor Brooks',_date:'2026-12-04',
        'Created On':'2026-12-04','Date of Incident':incident,'Incident Category':'Practiced SAVE-the-SALE!',...fields},'checklist');
      (await loadChecklist({name:'Incident.xlsx',__allStarRows:[row]},{stage:true})).apply();
      state.rules[0].coaching={mode,descriptionPhrases:['caller name'],checklistIncident:terms};
      return reviewMorgan([''],{Description:'Unrelated practice',...coaching});
    };
    reviewIncident('2026-11-18')
  `);
  const current=()=>model.ruleDetails[0];
  assert.equal(current().recentMatchedDate,'2026-11-18');
  assert.equal(current().recentMatch.kind,'checklist');
  assert.equal(current().recentMatch.source,'Incident.xlsx');
  assert.deepEqual(Array.from(current().recentMatch.matchedTerms),['save the sale']);
  assert.equal(model.totals.weeklyNeed.reps,0);
  model=await incidentReview("reviewIncident('2026-11-13')");
  assert.equal(current().recentStatus,'No matching coaching');
  assert.equal(current().recentRecords,1);
  assert.equal(model.totals.weeklyNeed.reps,1);
  model=await incidentReview("reviewIncident('')");
  assert.equal(current().recentStatus,'Coaching history unavailable');
  assert.match(current().recentReason,/missing its event date/);
  model=await incidentReview("reviewIncident('2026-12-05',{}, {},'descriptionContains','')");
  assert.equal(current().recentStatus,'No matching coaching','Unconfigured checklist records never qualify');
  model=await incidentReview("reviewIncident('2026-12-05',{'Incident Category':'Other'}, {},'none')");
  assert.equal(current().recentStatus,'No matching coaching','A checklist-only rule cannot credit unrelated coaching');
  model=await incidentReview("reviewIncident('2026-12-05T23:58:00',{}, {},'none')");
  assert.equal(current().recentMatchedDate,'2026-12-05');
  model=await incidentReview("reviewIncident('2026-12-06',{}, {'Coaching Type':'Caller name','Coaching Type-Multi':'Other'},'typeOrDescription')");
  assert.equal(current().recentMatchedDate,'2026-11-19');
  assert.equal(current().recentMatch.kind,'coaching');
  model=await incidentReview("reviewIncident('2026-12-06',{}, {'Coaching Type':'Caller name','Coaching Type-Multi':'Other'},'descriptionContains')");
  assert.equal(current().recentStatus,'No matching coaching','Description-only cannot match a type');
  model=await incidentReview("reviewIncident('2026-12-06',{}, {'Coached Date':'','Created On':'2026-12-04',Description:'Caller name'})");
  assert.equal(current().recentMatchedDate,'');
  assert.match(current().recentReason,/missing its event date/);
  run("state.rules[0].correctiveContext={enabled:true,phrase:'save the sale',scope:'incident',lookbackWeeks:52}");
  const corrective=async fields=>{
    const input=await run("reviewIncident('2026-11-18',"+JSON.stringify(fields)+")");
    return input.observations.find(r=>r.repName==='Morgan Reed').ruleEvidence[0];
  };
  const action={'Corrective Type':'WW','Corrective Status':'Active'};
  assert.equal((await corrective(action)).correctiveActive,true);
  assert.equal((await corrective({...action,'Expiration Date':'2026-11-30'})).correctiveActive,false);
  assert.equal((await corrective({'Corrective Type':'Verbal'})).correctiveActive,false);
  assert.equal((await corrective({'Corrective Status':'Active'})).correctiveDates.length,0);
  assert.equal((await corrective({...action,'Incident Category':'Attendance'})).correctiveDates.length,0);
  run('state.rules[0].correctiveContext.enabled=false');
  console.log('Weekly Review passed 246-rep coverage, dated checklist and coaching alternatives, phrase evidence, source gaps, valid zero and identity joins.');
  run(read('weekly-review-flow.js'));
  run(`
    const field=(id,book,column)=>({kind:'field',id,name:id,matchBy:'file',book,column,agg:'last',agent:'Agent Name'});
    const measures=[field('cash','View Insurance','Offers'),field('pay','Afterpay Misinformation','Issues')];
    const plan={enabled:true,autoTarget:true,limit:'',mode:'conditions',metrics:measures,
      filter:{logic:'and',items:measures.map(m=>({metric:m.id,op:'gt',value:0}))}};
    const upload=(fileName,data)=>({fileName,rows:[{'Agent Name':'Morgan Reed','Employee ID':'R01',...data}]});
    state.rules=[
      normalizeRule({id:'ok',title:'Cash only',baseName:'View Insurance',criteria:[{header:'Offers',operator:'gt',value:'0'}]}),
      normalizeRule({id:'join',title:'Joined',plan}),
      normalizeRule({id:'bad',title:'Wrong header',baseName:'View Insurance',criteria:[{header:'Not present'}]}),
      normalizeRule({id:'missing',title:'Unavailable QA',ruleType:'statRule',statRule:{metric:'callQuality'}})
    ];
    state.selectedOtherRuleIds=new Set(['missing']);
    state.masterRows.qa=[];state.keySlotInfo={};
    state.dashboardFiles=[upload('View_Insurance Cash Offers 5Ac7.xlsx',{Offers:7})];
  `);
  run("individualRuleSelection().add('ok').add('join')");
  const messageIds=()=>Array.from(run('individualSelectedRules(state.dashboardFiles)'),r=>r.id);
  assert.deepEqual(messageIds(),['ok']);
  const ready=()=>Array.from(run('WeeklyFlow.selection().ids'));
  assert.deepEqual(ready(),['ok']);
  assert.deepEqual(Array.from(run('WeeklyFlow.reportSheets()'),f=>f.ruleId),['ok']);
  assert.deepEqual(Array.from(run('WeeklyFlow.selection().skipped'),x=>x.id),['join','bad','missing']);
  const needed=run('QScore.sourceChecks(plan,state.dashboardFiles)');
  assert.equal(needed[0].problem,'');
  assert.equal(needed[1].book,'Afterpay Misinformation');
  assert.match(needed[1].problem,/Missing source/);
  const weekly=()=>run('WeeklyReviewAdapter.evaluate({week:els.reportDate.value,settings:{trackedRuleIds:[...WeeklyFlow.selection().ids]}})');
  const partial=await weekly();
  assert.ok(partial.observations.some(o=>o.ruleId==='ok'&&o.below));
  assert.ok(partial.observations.every(o=>o.ruleId==='ok'));
  run("state.dashboardFiles.push(upload('Afterpay Misinformation123456.csv',{Issues:2}))");
  assert.deepEqual(ready(),['ok','join']);
  assert.deepEqual(messageIds(),['ok','join']);
  assert.deepEqual(Array.from(run('WeeklyFlow.reportSheets()'),f=>f.ruleId),['ok','join','join']);
  assert.ok((await weekly()).observations.some(o=>o.ruleId==='join'&&o.below));
  run("state.dashboardFiles[1].rows=[{'Agent Name':'Morgan Reed',Other:2}]");
  assert.deepEqual(ready(),['ok']);
  assert.match(run("WeeklyFlow.selection().errors.get('join')"),/Header not found/);
  run("state.dashboardFiles.pop();state.rules[1].plan.filter=null");
  assert.deepEqual(ready(),['ok'],'a malformed saved plan cannot stop another rule');
  assert.equal(run('state.rules.length'),4);
  assert.ok(run("state.selectedOtherRuleIds.has('missing')"));
  console.log('PASS partial weekly runs, matched worksheet reuse, file checklist and automatic recovery.');
})().catch(error => {console.error(error);process.exitCode=1;});
