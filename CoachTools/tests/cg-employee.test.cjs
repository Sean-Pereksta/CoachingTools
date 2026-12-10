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

test('employee reports and presentation slides distinguish declines and missing comparisons',()=>{
  const D=fake(), settings={...selected,context:true,selected:['consumerRate'],sections:['coaching']};
  const before={rate:.6,n:6,d:10,weeks:1},after={rate:0,n:0,d:10,weeks:1};
  const points=Array.from({length:7},(_,i)=>({week:add('2026-10-18',7*i),...(i<4?before:after)}));
  for(const build of [report,host.CGEmployee.summary]){
    D.session=()=>({before,after,points,change:-.6,direction:'decline'});
    const down=build(D,settings);
    assert.match(down,/data-direction="decline"/);
    assert.match(down,/-60\.0 pp/);
    D.session=()=>({before:{rate:null,d:0,n:0,weeks:0},after,points,change:null,direction:'missing'});
    const missing=build(D,settings);
    assert.match(missing,/data-direction="missing"/);
    assert.match(missing,/No measured baseline/);
    assert.doesNotMatch(missing,/data-direction="(gain|decline)"/);
  }
});
function weeklyFixture(rates){
  const D=fake(),weeks=rates.map((_,i)=>add('2026-08-02',7*i));
  D.weeks=()=>weeks;
  D.period=(l,t,m,a)=>({rate:rates[weeks.indexOf(a)]??null,n:0,d:1000});
  return {D,options:{...selected,start:weeks[0],end:add(weeks.at(-1),6),asOf:'2026-12-10',selected:['wiperRate'],sections:['progress']}};
}
test('Wiper gains, declines and reversals survive both the employee report and the presentation',()=>{
  const {D,options}=weeklyFixture([.259,.162,.52,.25,.167,.412]);
  for(const build of [report,host.CGEmployee.summary]){
    const html=build(D,options);
    for(const text of ['direction changed 3 times','+15.3 pp overall','2 up','3 down','16.2% to 52.0%','+35.8 pp','-27.0 pp','-9.7','-8.3','+24.5']){
      assert.ok(html.includes(text),text);
    }
    assert.match(html,/stroke="#b12240"/);
    assert.match(html,/stroke="#087252"/);
  }
});
test('Gaps interrupt comparisons, zero counts, and open weeks do not affect the summary',()=>{
  const {D,options}=weeklyFixture([0,.1,null,.9,.5,.99]);
  const html=host.CGEmployee.summary(D,{...options,asOf:'2026-09-06'});
  assert.match(html,/1 up/);
  assert.match(html,/1 down/);
  assert.match(html,/Both gains and declines/);
  assert.doesNotMatch(html,/80\.0 pp|49\.0 pp|direction changed/);
  assert.match(html,/Week still open/);
});
test('The first week in the next chart retains its comparison with week twelve',()=>{
  const {D,options}=weeklyFixture([...Array(12).fill(.25),.5]);
  const html=host.CGEmployee.summary(D,options);
  assert.match(html,/\+25\.0 pp from prior week/);
  assert.match(html,/11 flat/);
});
