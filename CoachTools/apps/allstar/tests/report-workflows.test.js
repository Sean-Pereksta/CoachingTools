'use strict';
const assert=require('node:assert/strict');
const {IDBObjectStore}=require('fake-indexeddb');
const {createHarness,plain}=require('./modernization-compatibility.test.js');

async function repeatedRepresentatives(){
  const h=createHarness();
  try{
    h.run(`
      const person=(name,team,id,values)=>({name,team,kind:'rep',key:fullNameIdentityKey(name),rosterId:id,fixture:values});
      const people=[
        person('Alex Reed','A','a',[null,0,4,null]),
        person('Alex Reed','B','b',[80,0,4,1]),
        person('Alex Reed Jr','B','c',[60,5,3,1]),
        person('Jordan Mills','A','d',[70,null,2,2]),
        person('  JORDAN  MILLS ','C','e',[50,3,2,null])
      ];
      const model={name:'Duplicates',criteria:['ar','bonus','shared','extra'].map((id,i)=>({
        id,name:id,calcType:'single',audience:'rep',scoreType:i===0?'rank':'points',direction:'higher',weight:1,points:1,zeroCanWin:true
      }))};
      criterionValue=(c,entry)=>entry.fixture[model.criteria.indexOf(c)]??NaN;
    `);
    for(const run of ['computeEntries','computeEntriesAsync']){
      const pack=await h.run(run+"(model,people,'rep',{})");
      assert.equal(pack.rows.length,3);
      const alex=pack.rows.find(r=>r.entry.name==='Alex Reed');
      assert.equal(alex.entry.team,'B');
      assert.equal(alex.values.shared,4,'same value counted once');
      assert.equal(alex.values.bonus,0,'measured zero is retained');
      assert.equal(alex.ranks.ar,1);
      assert.equal(pack.rows.find(r=>r.entry.name==='Alex Reed Jr').ranks.ar,3,'different suffix is a different full name');
      const jordan=pack.rows.find(r=>r.entry.name==='Jordan Mills');
      assert.equal(jordan.values.ar,70);
      assert.equal(jordan.values.bonus,3);
      assert.equal(jordan.consolidation.sources.bonus.team,'C');
      assert.equal(jordan.consolidation.conflicts.length,1);
      h.context.pack=pack;
      const result=h.run('workflowReportSnapshot({model,repPack:pack,teamPack:{rows:[]},teamRepPack:buildTeamScopedRepresentativePack(pack),view:"rep"})');
      assert.equal(result.repPack.rows.length,3);
      assert.equal(result.teamRepPack.rows.length,3);
      assert.equal(result.teamRepPack.rows.filter(r=>r.entry.name==='Alex Reed').length,1);
    }
    console.log('PASS exact full names ranked once, complementary fields, true zeros, ties, conflicts, scoped ranks and snapshot parity');
  }finally{h.close();}
}

async function reportActions(){
  const h=createHarness();
  try{
    h.run(`
      state.data.retail.headers.sv2=['Representative','Team','Offers','Quality'];
      state.data.retail.sv2=[['Ann One','Alpha',0,0],['Ben Two','Beta',24,1]].map(([name,team,Offers,Quality])=>({
        Representative:name,Team:team,Offers,Quality,_rep:name,_repKey:fullNameIdentityKey(name),_team:team,_sourceKey:'retail_sv2'
      }));
      state.sourceMeta.retail_sv2={sourceVersion:1};
      markDataIndexDirty('report tabs',{sources:['retail_sv2']});rebuildDataIndexSync('report tabs');
      const base={...emptyCriterion(),source:'retail_sv2',aggregate:'sum',audience:'both',zeroCanWin:false};
      const model=normalizeModelForStorage({id:'coach-flags',name:'Coach review',criteria:[
        {...base,id:'offers',name:'Cash offers',column:'Offers',scoreType:'rank'},
        {...base,id:'qa',name:'Quality',column:'Quality',scoreType:'points',points:1},
        {...base,id:'allowed',name:'Valid zero',column:'Offers',scoreType:'points',points:1,zeroCanWin:true},
        {...base,id:'rep',name:'Rep only',column:'Offers',audience:'rep',scoreType:'points'},
        {...base,id:'display',name:'Display only',column:'Offers',scoreType:'display'}
      ]});
      state.models.push(model);
      state.orgs=[{id:'east',name:'East & Co',coachNames:['Alpha']},{id:'west',name:'West',coachNames:['Beta']}];
      populateRunModels();els.runModelSelect.value=model.id;
      const settings={...captureRunExecutionSettings(),modelId:model.id,startDate:'',endDate:'',selectedTeams:['Alpha'],view:'both',multiOrgIds:['east','west']};
      const notices=[],downloads=[];
      alert=message=>notices.push(message);
      let failWest=false;
      exportPDF=async({report})=>{
        const org=report.runOpts.organizationId;
        if(failWest&&org==='west')throw Error('Failed download');
        downloads.push(org||'single');return {fileName:'test.pdf'};
      };
    `);
    await h.run("buildRun({settings})");
    assert.deepEqual(plain(h.run('notices')),['Alpha has no score in Cash offers, Quality.']);
    await h.run("buildRun({settings:{...settings,selectedTeams:['Beta']},exportAfterRun:true})");
    assert.deepEqual(plain(h.run('downloads')),['single']);
    assert.equal(h.run('notices.length'),1);
    assert.equal(h.run("el('resultTab1').getAttribute('aria-selected')"),'true');
    h.run("el('resultTab0').click()");
    assert.equal(h.run('state.lastRenderedReport.teamPack.rows[0].entry.name'),'Alpha');
    h.run("state.runMode='multi';settings.runMode='multi';el('reportFocusedMode').checked=true;");
    await h.run("buildRun({settings})");
    assert.equal(h.run('downloads.length'),1,'Run never invokes the PDF writer');
    assert.equal(h.run('notices.length'),1,'multi mode uses a list');
    assert.match(h.run("els.workArea.querySelector('.coachScoreNotice').textContent"),/East & Co.*Alpha has no score in Cash offers, Quality/);
    assert.equal(h.run("els.workArea.querySelectorAll('.coachScoreNotice li').length"),1);
    h.run("el('resultTab1').click()");
    assert.equal(h.run('state.lastRenderedReport.teamPack.rows[0].entry.name'),'Beta');
    assert.equal(h.run("state.lastRenderedReport.teamPack.rows[0].values.offers"),24);
    h.run("const coachOnly={...state.lastRenderedReport,repPack:{rows:[]},teamRepPack:{rows:[]}}");
    assert.equal(h.run('validatePdfOptions(defaultPdfOptions(),coachOnly)'),'');
    assert.deepEqual(plain(h.run('buildPdfContentPlan(coachOnly,defaultPdfOptions()).map(item=>item.type)')),['winner-coach']);
    assert.equal(h.run("el('reportResultScope').options.length"),3);
    h.run("failWest=true");
    await h.run("buildRun({settings,exportAfterRun:true})");
    assert.equal(h.run("els.workArea.querySelectorAll('[role=tab]').length"),2);
    assert.deepEqual(plain(h.run('downloads')),['single','east']);
    const saved=(await h.run('listSavedReportSummaries()')).length;
    await h.run("failWest=false;el('multiReportStatus').querySelector('button').onclick()");
    assert.deepEqual(plain(h.run('downloads')),['single','east','west']);
    assert.equal((await h.run('listSavedReportSummaries()')).length,saved,'retry export does not rescore or duplicate snapshots');
    assert.deepEqual(h.errors,[]);
    console.log('PASS coach-only warnings, zero policy, single and multi tabs, optional PDFs and failed download recovery');
  }finally{h.close();}
}

async function main(){
  await reportActions();
  await repeatedRepresentatives();
  const h=createHarness();
  try{
    h.run(`
      const source='documented_coaching', headers=['System ID','Created By','Updated','Associate Name','Job Coach','Coaching Date','Description','Coaching Type'];
      state.data[source].headers=headers;
      state.data[source].rows=['2026-01-01','2026-01-07','2026-02-01'].map((date,i)=>({
        'System ID':i,'Associate Name':'Alice Able','Job Coach':'Alpha','Coaching Date':date,
        'Description':i===1?'Punctuality':'Attendance','Coaching Type':i===1?'Attendance':'Other',
        _date:date,_rep:'Alice Able',_repKey:fullNameIdentityKey('Alice Able'),_team:'Alpha',_sourceKey:source
      }));
      state.sourceMeta[source]={sourceVersion:1};markDataIndexDirty('trace test',{sources:[source]});rebuildDataIndexSync('trace test');
      const rule={...emptyCriterion(),source,id:'attendance',name:'Attendance coaching',audience:'rep',calcType:'checklistCount',
        checkColumn:'Description',checkDateColumn:'Coaching Date',checkText:'Attendance',scoreType:'points',points:2,
        rowPullConditions:[{id:'desc',column:'Description',connector:'base',operator:'contains',phrasesText:'"Attendance"'}]};
      const example=normalizeModelForStorage({id:'rule-model',name:'Rules',criteria:[rule,{...rule,id:'other',name:'Other'}]});state.models.push(example);
      window.AllStarModelWorkspace.init();openEditModel(example.id);
      const library=el('useRuleLibrary');library.checked=true;library.onchange();
    `);
    assert.equal(h.run("els.criteriaList.querySelectorAll('[data-crit]').length"),1);
    h.run("el('criterionLibraryList').querySelector('[data-library-rule=other]').click()");
    assert.equal(h.run("els.criteriaList.firstElementChild.dataset.crit"),'other');
    h.run(`
      [...els.criteriaList.querySelectorAll('button')].find(b=>b.textContent==='Test rule').click();
      const panel=els.criteriaList.querySelector('.ruleTestPanel');
      panel.querySelector('[data-start]').value='2026-01-01';panel.querySelector('[data-end]').value='2026-01-31';
    `);
    await h.run("panel.querySelector('[data-run]').onclick()");
    const trace=h.run("panel.querySelector('[data-output]').textContent");
    assert.match(trace,/Description → Description/);
    assert.match(trace,/3 source rows · 2 for Alice Able in period · 2 after filters · 1 after conditions/);
    assert.match(trace,/Result 1.*Score 2/);
    assert.doesNotMatch(trace,/Punctuality/);
    assert.equal(h.run("countRunDates(state.runIndexes.get(source).coaching.dates,parseDateOnly('2026-01-01'),parseDateOnly('2026-01-31'))"),2);
    h.run(`
      populateRunModels();els.runModelSelect.value=example.id;state.selectedTeams=new Set(['Alpha']);state.runMode='single';
      els.runStartDate.value='2026-01-01';els.runEndDate.value='2026-01-31';el('reportFocusedMode').checked=true;
      const config=captureRunExecutionSettings();
      const oldReport={model:{name:'previous'}};state.lastRenderedReport=oldReport;
      const oldYield=yieldToBrowser;let first=true;
      yieldToBrowser=async()=>{if(first){first=false;state.versions.models++;}await oldYield();};
    `);
    assert.equal(await h.run('buildRun({settings:config})'),null);
    assert.equal(h.run('state.lastRenderedReport===oldReport'),true);
    h.run('yieldToBrowser=oldYield');
    const report=await h.run('buildRun({settings:config})');
    assert.ok(report,'run should complete');
    assert.equal(report.repPack.rows[0].values.other,1);
    assert.equal(h.run("el('reportResultScope').options.length"),3);
    await h.run('listSavedReportSummaries()');
    const oldGet=IDBObjectStore.prototype.get,oldGetAll=IDBObjectStore.prototype.getAll;
    let reads=0;
    try{
      IDBObjectStore.prototype.getAll=function(){if(this.name==='reports')throw Error('Full snapshot scan');return oldGetAll.apply(this,arguments);};
      IDBObjectStore.prototype.get=function(){if(this.name==='reports')reads++;return oldGet.apply(this,arguments);};
      const summaries=plain(await h.run('listSavedReportSummaries()'));
      assert.equal(summaries.length,1);assert.equal(summaries[0].report,undefined);assert.equal(reads,0);
      h.context.reportId=summaries[0].id;
      await h.run('openSavedReport(reportId)');
      assert.equal(reads,1);assert.equal(h.run('state.lastRenderedReport.repPack.rows[0].values.other'),1);
      await h.run(`workflowReportTransaction('readwrite',store=>{
        for(let i=1;i<=16;i++)store.put({id:'legacy-'+i,modelName:'Old report '+i,teams:['Alpha'],
          createdAt:'2020-01-'+String(i).padStart(2,'0')+'T00:00:00Z',report:{model:{},teamPack:{},repPack:{}}});
      })`);
      const legacy=await h.run('listSavedReportSummaries()');
      assert.equal(legacy.length,17);assert.equal(reads,17,'one targeted read per historical record on first discovery');
      await h.run('listSavedReportSummaries()');assert.equal(reads,17,'warm reads skip backfilled payloads');
      await h.run('saveCompletedReport(state.lastRenderedReport,config)');
      const retained=await h.run('listSavedReportSummaries()');
      assert.equal(retained.length,15);
      assert.equal(retained.some(r=>r.id==='legacy-3'),false);
      assert.equal(retained.some(r=>r.id==='legacy-4'),true);
      await h.run('renderRecentRuns()');
      assert.equal(h.run("el('recentRunsList').querySelectorAll('[data-open-report]').length"),5);
    }finally{IDBObjectStore.prototype.get=oldGet;IDBObjectStore.prototype.getAll=oldGetAll;}
    console.log('PASS single-editor library, physical Description trace, date index, stale report rejection, bounded result view and targeted snapshot reads');
  }finally{h.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
