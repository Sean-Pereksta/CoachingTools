const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const host = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../shared/cg-employee.js'),'utf8'),{window:host});
const {report} = host.CGEmployee;
const add=(s,n)=>new Date(Date.parse(s)+n*86400000).toISOString().slice(0,10);
const rep='Jordan <img src=x> & Lee';
const selected={rep,team:'Private coach',lane:'retail',start:'2026-11-10',end:'2026-11-20',asOf:'2026-11-21'};
function fake(){
  return {
    add, sun:s=>add(s,-new Date(s).getUTCDay()), weeks:(a)=>[a,add(a,7)],
    reps:()=>[rep,'Other employee'], goal:()=>.7, turns:()=>[],
    period(l,t,m,a,b,r){
      assert.equal(t,selected.team);
      assert.equal(r,rep);
      if(l==='referral')assert.notEqual(m,'consumerRate');
      return {n:7,d:10,rate:a<'2026-11-08'?.6:.7,impact:.11,team:{rank:'Private rank'}};
    },
    events:()=>[
      {rep,date:'2026-11-09',desc:'Private note',raw:{coach:'Private coach'}},
      {rep,date:'2026-11-10',types:['FWW'],desc:'Private assessment'},
      {rep:'Other employee',date:'2026-11-11',desc:'Private note'}
    ]
  };
}
test('single-person print projection escapes names, expands calendar weeks and omits sensitive fields',()=>{
  const html=report(fake(),{...selected,context:true});
  assert.match(html,/Jordan &lt;img src=x&gt; &amp; Lee/);
  assert.match(html,/Cash Appointment Rate/);
  assert.match(html,/Wiper Rate/);
  assert.match(html,/Call Quality/);
  assert.match(html,/Nov 8, 2026 .* Nov 21, 2026/);
  assert.match(html,/Oct 25, 2026 .* Nov 7, 2026/);
  assert.match(html,/\+10.0 pp/);
  assert.match(html,/Nov 9, 2026/);
  assert.doesNotMatch(html,/Private|Other employee|Nov 10, 2026|Nov 11, 2026|FWW|<img/);
});
test('Referral excludes cash, hides dates by default, rejects unavailable employees',()=>{
  const D=fake();
  D.events=()=>assert.fail('Coaching dates were disabled');
  const html=report(D,{...selected,lane:'referral'});
  assert.match(html,/Asks/);
  assert.doesNotMatch(html,/Cash Appointment Rate|Coaching dates/);
  assert.equal(report(D,{...selected,rep:''}),'');
  assert.equal(report(D,{...selected,rep:'Unavailable'}),'');
});
test('no measurements never become a zero rate or change',()=>{
  const D=fake();
  D.period=()=>({n:0,d:0,rate:null});
  const html=report(D,selected);
  assert.match(html,/No measured results/);
  assert.doesNotMatch(html,/NaN|Infinity|>0\.0%|0\.0 pp/);
});
test('search labels use the most recent dated team and keep simultaneous assignments visible',()=>{
  const rows=[
    {Name:'Alex',Sheet:'Past',_d:'2026-10-04'},
    {Name:'Alex',Sheet:'Current',_d:'2026-11-01'},
    {Name:'Alex',Sheet:'Shared',_d:'2026-11-01'},
    {Name:'Alex',Sheet:'Later',_d:'2026-11-08'}
  ];
  const labels=(team,end)=>host.CGEmployee.employeeLabels({sources:()=>({retail:rows}),day:s=>s},'retail',team,['Alex'],end)[0].label;
  assert.equal(labels('','2026-10-31'),'Alex - Past');
  assert.equal(labels('','2026-11-07'),'Alex - Current / Shared');
  assert.equal(labels('Current','2026-11-15'),'Alex - Current');
});
test('QA weeks prioritize an unread monitor, preserve unknown states and never print raw evidence',()=>{
  const D=fake();
  D.evidence=(l,t,r,w)=>({qa:(w==='2026-11-08'?['yes','no','unknown']:['yes']).map(readFlag=>({readFlag,note:'Private'}))});
  const html=report(D,selected);
  assert.match(html,/data-review="unread"/);
  assert.match(html,/data-review="reviewed"/);
  assert.match(html,/1 reviewed, 1 unreviewed, 1 unknown/);
  assert.doesNotMatch(html,/Private/);
  D.evidence=()=>({qa:[{readFlag:'unknown'}]});
  assert.match(report(D,selected),/data-review="unknown"/);
});
test('summary includes only chosen sections and metrics and labels month grouping',()=>{
  const html=host.CGEmployee.summary(fake(),{...selected,context:true,selected:['wiperRate'],sections:['months']});
  assert.match(html,/Month by month/);
  assert.match(html,/November 2026/);
  assert.match(html,/Sunday start/);
  assert.doesNotMatch(html,/Cash Appointment Rate|Call Quality|Looking ahead|Private|Other employee/);
});
