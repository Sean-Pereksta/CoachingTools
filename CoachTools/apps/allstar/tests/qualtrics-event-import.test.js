'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const intake=require('../qualtrics/key-file-intake.js');
const read=file=>fs.readFileSync(path.join(__dirname,'../qualtrics',file),'utf8');
const ctx=vm.createContext({console,performance,setTimeout,clearTimeout});
ctx.window=ctx;
ctx.addEventListener=()=>{};
ctx.dispatchEvent=()=>{};
ctx.CustomEvent=class {};
const run=source=>vm.runInContext(source,ctx);
for(const library of ['insights','workflow','individual-messages','individual-ui','weekly-review-adapter']) run(read(library+'.js'));
const html=read('generator.html');
run(html.slice(html.indexOf('const DB_NAME ='),html.lastIndexOf('init().catch')));
const state=run('state');
async function load(loader,rows,selected=false){
  const file={name:'Events.csv'};
  if(selected) file.__selectedSheets=[{sheetName:'Events',headers:Object.keys(rows[0]),rows}];
  else file.__allStarRows=rows;
  const stage=await loader(file,{stage:true});
  stage.apply();
}
function reindex(){
  ctx.rebuildIdentityAliases();
  for(const rows of [state.coachingRows,state.weeklyStatsRows,state.checklistRows]) ctx.applyIdentityToRows(rows);
  ctx.rebuildTeamMapFromCoreData();
  ctx.rebuildDataIndexes();
}
(async()=>{
  const base={'Associate Name':'Reed, Morgan','Created On':'2026-11-04',Date:'2026-11-03'};
  for(const [kind,headers] of Object.entries({
    coaching:['Coached Date','Coaching Date','Documented Coaching Date','Date Coached','Date of Coaching','Documented Date'],
    checklist:['Incident Date','Date of Incident','Incident Date Time','Date of Occurrence','Occurrence Date']
  })){
    for(const header of headers){
      assert.deepEqual(intake.inspect([['Associate Name',header]],'Events','Events.csv').candidates,[kind],header);
      const fields=ctx.eventImportFields({...base,[header]:'46322.75'},kind);
      assert.equal(ctx.ymd(fields.date),'2026-10-27',header+' must outrank Date and Created On');
      assert.equal(fields.date.getHours(),18,'text Excel serials retain fractional local time');
      assert.equal(fields.coach,'','a date is never a coach');
      assert.equal(fields.incident,'','an incident date is never the incident');
      for(const invalid of ['','not a date']){
        assert.equal(ctx.eventImportFields({...base,[header]:invalid},kind).date,null,'a present but unusable event field cannot become a new event via Created On');
      }
    }
  }
  assert.equal(ctx.rowVal({'Coaching Date':'2026-10-26','Coaching Type':'Sales'},['Coach']),'');
  assert.equal(ctx.ymd(ctx.eventImportFields(base,'coaching').date),'2026-11-03','a legacy bridge Date works without an event column');
  assert.equal(ctx.ymd(ctx.eventImportFields({'Created On':'2026-10-10'},'coaching').date),'2026-10-10','legacy creation-only files remain readable');
  assert.equal(ctx.eventImportFields({'Hire Date':'2026-10-27'},'coaching').date,null);
  const source={...base,'Job Coach':'',Coach:'Prior Coach','Coaching Date':'','Documented Coaching Date':'46322.5',Description:'Discussed the greeting'};
  await load(ctx.loadCoaching,[source,{...source,'Coaching Date':'invalid','Documented Coaching Date':'2026-10-28'},
    {...source,'Coaching Date':'2026-10-29'},{...source,'Documented Coaching Date':''}],true);
  assert.equal(state.coachingDiagnostics.validDate,3);
  assert.equal(state.coachingDiagnostics.withCoachingDate,3);
  assert.deepEqual(Array.from(state.coachingRows,r=>ctx.ymd(r.date)),['2026-10-29','2026-10-28','2026-10-27']);
  assert.equal(state.coachingRows.at(-1).dateTrace.selectedSource,'Documented Coaching Date');
  assert.equal(state.coachingRows.at(-1).coach,'Prior Coach');
  await load(ctx.loadChecklist,[{...base,'Incident Date':'2026-10-22','Incident Category':'Attendance'},
    {...base,'Incident Date':'','Date of Incident':'2026-10-21'},{...base,'Incident Date':'invalid'}]);
  assert.deepEqual(Array.from(state.checklistRows,r=>[ctx.ymd(r.date),r.incident]),[['2026-10-22','Attendance'],['2026-10-21','']]);
  reindex();
  const topic={coaching:{mode:'descriptionContains',descriptionPhrases:['greeting']}};
  const recent=name=>ctx.coachMatch({repKey:ctx.resolveIdentity(name).key},topic,ctx.parseDate('2026-11-03')).recentCount;
  assert.equal(recent('Morgan Reed'),3,'Last, First and First Last match without changing the displayed name');
  assert.equal(recent('Peter Reed'),0,'a shared surname cannot match a different full name');
  assert.equal(recent('Marie Reed'),0,'a shared surname and initial cannot match a different full name');
  assert.equal(recent('Reed Morgan'),0,'space-separated names cannot be silently reversed');
  assert.equal(recent('Reed'),3,'a unique surname-only source remains supported');
  const weekly=id=>({'Agent Name':'Morgan Reed','Employee ID':id,'Week Start':'2026-11-02',Coach:'Coach '+id});
  await load(ctx.loadWeeklyStats,[weekly('A')]);reindex();
  assert.equal(state.coachingRows[0].repKey,'stable:a','a unique stable ID joins both name formats');
  await load(ctx.loadWeeklyStats,[weekly('A'),weekly('B')]);reindex();
  assert.equal(state.teamMap.size,2,'the two explicit identities keep separate assignments');
  assert.equal(state.coachingRows[0].repKey,'morgan reed','a previous name-only assignment is undone on ambiguous replacement');
  assert.equal(state.identityAliases.has('reed'),false,'ambiguous surnames cannot choose an employee');
  assert.equal(state.identityAliases.has('morgan reed'),false,'an ambiguous name cannot choose an employee');
  await load(ctx.loadCoaching,[{...source,'Employee ID':'B'}]);reindex();
  assert.equal(state.indexes.coachingByRep.has('stable:a'),false);
  assert.equal(state.indexes.coachingByRep.get('stable:b').length,1,'an explicit employee ID still identifies the intended rep');
  console.log('PASS Qualtrics event imports, date precedence, batch recognition, Excel serials, name ordering and ambiguous employee safeguards');
})().catch(error=>{console.error(error);process.exitCode=1;});
