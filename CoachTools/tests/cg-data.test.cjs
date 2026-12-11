'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const html=read('apps/coaching-gaps.html');
function slice(a,b){
  const start=html.indexOf(a),end=html.indexOf(b,start);
  assert.ok(start>=0 && end>start,a);
  return html.slice(start,end);
}
function setup(sharedDockData){
  const ctx=vm.createContext({sharedDockData,document:{body:{dataset:{}}},kpiGoalOverrides:new Map(),
    CoachToolsGapsWeeks:require('../shared/coaching-gaps-week-alignment.js'),
    CoachToolsKpis:require('../shared/coachtools-kpis.js'),Date});
  ctx.window=ctx;
  Object.assign(ctx,ctx.CoachToolsKpis);
  vm.runInContext([
    slice('var isoWeekKey =','function mmddyy'),
    slice('function splitTypes','/* =================== QA parsing'),
    slice('const PRESET_DEFS =','let coachingByRepKey'),
    slice('function coachingMatchesFocus','function checklistMatchesFocus'),
    read('shared/cg-data.js')
  ].join('\n'),ctx);
  return {D:ctx.CGData,ctx};
}
const cash='consumerRate', wiper='wiperRate', qa='callQuality', R='retail', F='referral';
const stat=(Name,Date,n,d,Sheet='Blue')=>({Name,Date,Sheet,'Consumer Appointments':n,'Consumer Opportunities':d});
const coaching=(Name,Date,Type='Appt Rate')=>({Name,Date,Type,Description:'Session'});
const near=(a,b)=>assert.ok(Number.isFinite(a) && Math.abs(a-b)<1e-10,a+' vs '+b);

test('Sunday alignment crosses New Year and DST, including late Saturday QA, coaching and checklist',()=>{
  const {D}=setup({weeklyRetail:[stat('Alex','2025-12-28',4,10)],
    qa:[{Name:'Alex',Date:'1/3/2026 11:59 PM',Score:'84%'}],
    checklist:[{Name:'Alex',Date:'1/3/2026 11:59 PM',Incident:'Review'}],
    documentedCoaching:[coaching('Alex','2025-12-28'),coaching('Alex','2026-01-04')]});
  assert.equal(D.weekKey('2025-12-28'),'2026-W01');
  assert.equal(D.sun('2026-03-14'),'2026-03-08');
  assert.equal(D.sun('2026-11-01'),'2026-11-01');
  const ev=D.evidence(R,'Blue','Alex','2025-12-28');
  for(const kind of ['coaching','qa','checklist']){
    assert.equal(ev[kind].length,1);
    assert.equal(ev[kind][0].wk,'2026-W01');
  }
  near(D.period(R,'Blue',qa,'2025-12-28','2026-01-03','Alex').rate,.84);
});

test('both wiper lanes, missing numerators, true zero and leave-one-out weighting',()=>{
  const w='2026-10-04';
  const both={...stat('Alex',w,2,5),'Wiper Count':4,'Wiper Jobs':8,'Wipers Accepted':1,'Wipers Asked':10};
  const {D}=setup({weeklyRetail:[both,stat('Pat',w,9,10),stat('Sam',w,'',8)],
    weeklyReferral:[{...both,Sheet:'Gold'},{...stat('Jo',w,1,2,'Gold'),'Wiper Count':7,'Wiper Jobs':12}]});
  const alex=D.period(R,'Blue',cash,w,w,'Alex');
  near(alex.rate,.4); near(alex.team.rate,11/15); near(alex.without.rate,.9); near(alex.impact,11/15-.9);
  assert.equal(alex.low,true);
  near(D.period(R,'Blue',wiper,w,w).rate,.5);
  near(D.period(F,'Gold',wiper,w,w).rate,.1);
  assert.equal(D.period(F,'Gold',wiper,w,w,'Jo').rate,null);
  assert.equal(D.period(R,'Blue',wiper,w,w,'Alex').impact,null);
  assert.equal(D.period(R,'Blue',cash,w,w,'Sam').rate,null);
});

test('red weeks, explicit coverage, open windows, late batch replacement, goal edits and dated transfer ownership',()=>{
  const w='2026-10-04',next='2026-10-11';
  const batch={weeklyRetail:[stat('Alex',w,0,20),stat('Alex',next,2,10,'Gold')],
    documentedCoaching:[coaching('Alex',next,'Wipers')]};
  const {D,ctx}=setup(batch);
  const status=asOf=>D.response(R,'Blue',cash,asOf).rows[0].status;
  assert.equal(status('2026-10-16'),'open');
  assert.equal(status('2026-10-17'),'missing');
  D.confirmCoverage(w,'2026-10-17');
  assert.equal(status('2026-10-17'),'missed');
  ctx.sharedDockData={...batch,documentedCoaching:[coaching('Alex','10/17/2026 11:59 PM')]};
  assert.equal(status('2026-10-17'),'met');
  const row=D.response(R,'Blue',cash,'2026-10-17').rows[0];
  assert.equal(row.team,'Blue');
  assert.equal(row.matches[0].id,D.events(R,'Blue',cash,w,row.due,'Alex')[0].id);
  assert.equal(D.events(R,'Blue',cash,w,row.due).length,0);
  assert.equal(D.events(R,'Gold',cash,w,row.due).length,1);
  ctx.sharedDockData={weeklyRetail:batch.weeklyRetail};
  D.confirmCoverage(w,'2026-10-17');
  assert.equal(status('2026-10-17'),'missing');
  ctx.kpiGoalOverrides.set(cash,0);
  assert.equal(D.response(R,'Blue',cash,'2026-10-17').rows.length,0);
});

test('event week remains visible but excluded, three complete weighted weeks each side, overlap and pending',()=>{
  const {D}=setup({weeklyRetail:['09-13','09-20','09-27','10-04','10-11','10-18','10-25']
    .map((s,i)=>stat('Alex','2026-'+s,[1,4,6,99,4,5,10][i],[10,10,20,100,10,10,20][i])),
    documentedCoaching:[coaching('Alex','2026-10-04'),coaching('Alex','2026-10-05')]});
  const events=D.events(R,'Blue',cash,'2026-09-01','2026-11-01','Alex');
  assert.equal(events[0].date,'2026-10-05');
  const result=asOf=>D.session(R,'Blue',cash,events[1],asOf);
  const s=result('2026-10-31');
  assert.equal(s.points.length,7); assert.equal(s.points[3].n,99);
  assert.equal(s.before.weeks,3); assert.equal(s.after.d,40);
  near(s.change,8/40); assert.equal(s.pending,false); assert.equal(s.overlap,true);
  assert.equal(result('2026-10-30').pending,true);
  assert.equal(result('2026-10-30').after.weeks,2);
  assert.equal(result('2026-10-10').change,null);
});

test('midpoint drivers reconcile entrants, exits and unequal volumes',()=>{
  const a='2026-10-04',b='2026-10-11';
  const {D}=setup({weeklyRetail:[stat('A',a,1,10),stat('B',a,2,10),stat('A',b,3,5),stat('C',b,9,10)]});
  const rows=D.drivers(R,'Blue',cash,b);
  near(rows.reduce((s,r)=>s+r.performance+r.mix,0),12/15-3/20);
  assert.equal(rows.find(r=>r.rep==='C').change,null);
  near(rows.find(r=>r.rep==='A').performance,(.5+1/3)/2*.5);
});

test('stable IDs distinguish same-name employees and join renamed evidence without ambiguous notes',()=>{
  const w='2026-10-04';
  const {D}=setup({weeklyRetail:[1,2].map(EmployeeID=>({...stat('Alex Lee',w,EmployeeID,10),EmployeeID})),
    documentedCoaching:[coaching('Alex Lee',w),{...coaching('Old Name',w),EmployeeID:2}]});
  const names=D.reps(R,'Blue',w,w);
  assert.equal(names.length,2);
  assert.equal(D.events(R,'Blue',cash,w,w).length,1);
  assert.equal(D.events(R,'Blue',cash,w,w)[0].rep,names[1]);
  near(D.period(R,'Blue',cash,w,w,names[1]).rate,.2);
});

test('response rank requires comparable evidence and verified misses, turns require sustained consecutive samples',()=>{
  const dates=['2026-10-04','2026-10-11','2026-10-18','2026-10-25','2026-11-01'];
  const {D}=setup({weeklyRetail:dates.flatMap(w=>[stat('Alex',w,1,10),stat('Pat',w,2,10,'Gold')]),
    documentedCoaching:dates.map(w=>coaching('Alex',w))});
  const card=()=>D.response(R,'Blue',cash,'2026-11-14');
  assert.equal(card().rank,null);
  D.confirmCoverage(dates[0],'2026-11-14');
  assert.equal(card().rank,1); assert.equal(card().peers,2);
  const pts=dates.slice(0,4).map((week,i)=>({week,n:i<2?2:6,d:10,rate:i<2?.2:.6}));
  assert.equal(D.turns(cash,pts)[0].week,dates[2]);
  pts[2].d=2;
  assert.equal(D.turns(cash,pts).length,0);
});


test('KPI Impact aliases, workbook sheet fallback and ID-based QA attach to the same employee',()=>{
  const date='2026-10-04';
  const {D}=setup({weeklyReferral:{sheets:{Gold:[
    {Employee:'Alex Doe',EmployeeID:9,DT:date,'Wipers Accepted':4,'Wipers Offered':8},
    {Rep:'Pat',Day:date,'Job Coach':'Blue','Wipers Accepted':2,'Wipers Asked':10,'Wipers Offered':15}
  ]}},qa:[{Name:'Alias',EmployeeID:9,Date:date,Score:90}]});
  near(D.period(F,'Gold',wiper,date,date).rate,.5);
  near(D.period(F,'Blue',wiper,date,date).rate,.2);
  near(D.period(F,'Gold',qa,date,date,'Alex Doe').rate,.9);
});


test('session direction requires two measured periods, accepts zero and preserves signed declines',()=>{
  for(const [prior,later,direction,change] of [
    [null,8,'missing',null],[8,null,'missing',null],[null,null,'missing',null],
    [8,3,'decline',-.5],[8,0,'decline',-.8],[0,8,'gain',.8],[0,0,'flat',0]
  ]){
    const rows=[stat('Alex','2026-10-04',5,10)];
    if(prior!==null)rows.push(stat('Alex','2026-09-27',prior,10));
    if(later!==null)rows.push(stat('Alex','2026-10-11',later,10));
    const {D}=setup({weeklyRetail:rows});
    const result=D.session(R,'Blue',cash,{week:'2026-10-04',rep:'Alex'},'2026-10-31');
    assert.equal(result.direction,direction);
    if(change===null)assert.equal(result.change,null);
    else near(result.change,change);
  }
});

test('Appointment coaching uses the same topic across three distinct retail rates',()=>{
  const date='2026-10-04';
  const row={...stat('Alex',date,3,10),'Insurance Appointments':4,'Insurance Opportunities':5,
    'Commercial Appointments':1,'Commercial Opportunities':4};
  const {D}=setup({weeklyRetail:[row],documentedCoaching:[
    coaching('Alex',date),coaching('Alex',date,'Call Quality'),
    {...coaching('Alex',date,'1:1'),Description:'Discussed appointment rate'}]});
  for(const [metric,rate] of [[cash,.3],['insuranceRate',.8],['commercialRate',.25]]){
    near(D.period(R,'Blue',metric,date,date).rate,rate);
    assert.equal(D.events(R,'Blue',metric,date,date).length,2);
    assert.ok(D.events(R,'Blue',metric,date,date).every(e=>!e.types.includes('Call Quality')));
  }
});

test('Ranking credits each red week once and follows the final week across a year boundary',()=>{
  const {D,ctx}=setup({});
  ctx.reportWeekStart=ctx.CoachToolsGapsWeeks.weekStartFromKey;
  ctx.coachingByRepWeek=new Map([['alex',new Map([['2026-W01',[{weak:false}]]])]]);
  ctx.isWeakCoachingRow=r=>r.weak;
  vm.runInContext(read('shared/cg-rankings.js'),ctx);
  const cells=['2025-11-23','2025-11-30','2025-12-07','2025-12-14','2025-12-21'].map((date,i)=>({
    wk:D.weekKey(date),hasData:true,isBelow:i!==0&&i!==2,coachCount:i===0?1:0,meaningfulCoachCount:i===0?1:0
  }));
  const value=ctx.CGRankings.coverage([{repKey:'alex',cells,runs2plus:[{end:4,coached:false}]}]);
  assert.equal(value.met,1);
  assert.equal(value.total,3);
  assert.equal(value.rate,1/3);
  assert.equal(value.direct,1);
  assert.equal(value.streaksMet,1);
  assert.equal(value.streaks,1);
  cells[3].coachCount=2;
  const within=ctx.CGRankings.coverage([{repKey:'alex',cells,runs2plus:[{end:4,coached:true}]}]);
  assert.equal(within.met,2);
  assert.equal(within.direct,1);
  assert.equal(ctx.CGRankings.coverage([]).rate,null);
});
