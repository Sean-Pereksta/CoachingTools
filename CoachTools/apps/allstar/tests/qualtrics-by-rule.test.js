'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const model=require('../qualtrics/weekly-review-model');
const review=require('../qualtrics/weekly-review-by-rule');
require('../qualtrics/weekly-review-emails');
const mail=require('../qualtrics/weekly-review-rule-mail');
const leadership=require('../qualtrics/weekly-review-leadership');
const week='2026-12-12';
const day=n=>new Date(Date.parse(week)+n*86400000).toISOString().slice(0,10);
const base={repName:'Sarah Miller',repId:'1',behaviorId:'offers',coach:'Taylor',team:'Retail',goal:50,unit:'%',denominator:20,historyAvailable:true};
function score(i,result,pulled=result<50,changes={}){
  return {...base,week:day(i*7),result,below:pulled,ruleId:'wiper',ruleEvidence:[{ruleId:'wiper',ruleName:'Wiper Offers',pulled,
    canVerify:true,detailsAvailable:true,lookbackDays:21,historyAvailable:true,criteria:['Offer < 50% or explanation < 70%'],...changes}]};
}
function coaching(i,props={}){
  return {date:day(i),repId:'1',behaviorId:'offers',type:'coaching',id:'C'+i,topicVerified:true,
    ruleMatches:[{topicVerified:true,ruleId:'wiper'}],...props};
}
function team(observations,events=[],options={}){
  const source=model.build({week,observations,events,...options});
  const before=JSON.stringify(source.observations);
  const result=review.build(source);
  assert.equal(JSON.stringify(source.observations),before);
  return result.teams[0];
}
test('First qualified week is new. Only a second consecutive flag creates a gap. Missing and low samples cannot imply a recovery.',()=>{
  const now=score(0,0);
  const first=team([now]);
  assert.equal(first.rules[0].due,0);
  assert.match(first.rules[0].rows[0].title,/New Concern/);
  assert.match(mail.summary(first),/First report/);
  const two=team([score(-1,48),now]).rules[0];
  assert.deepEqual([two.due,two.onTime,two.longest],[1,0,2]);
  assert.equal(two.rows[0].title,'Rapid Decline');
  assert.ok(two.rows[0].tags.includes('Coaching Gap'));
  assert.equal(two.rows[0].deadline,'Coaching due this week');
  assert.equal(team([score(-1,48),{...now,denominator:0}]),undefined);
  const gap=team([score(-2,48),score(-1,49,true,{minSample:30}),now]).rules[0];
  assert.equal(gap.due,0);
  const unknown=team([score(-1,48),score(0,0,true,{historyAvailable:false})],[coaching(-2,{ruleMatches:[{topicVerified:false,ruleId:'wiper'}]})]);
  assert.equal(unknown.rules[0].due,0);
  assert.match(unknown.rules[0].rows[0].title,/Coaching Unverified/);
});
test('Coach, executive and rep history use the report week and preserve genuinely overdue dates',()=>{
  const data=[score(-2,49),score(-1,47),score(0,45)];
  const current=team(data.slice(1));
  const late=team(data);
  for(const [t,expected] of [[current,'Coaching due this week'],[late,'Coach this week · Overdue since Dec 5']]){
    for(const html of [mail.summary(t),mail.history(t,'Rep1',{popup:true}),leadership.render({week,teams:[t]})]){
      assert.ok(html.includes(expected));
      assert.doesNotMatch(html,/today/i);
    }
  }
  for(const offset of [-6,-3,0]){
    const r=team(data,[coaching(-13,{nextCheck:day(offset)})]).rules[0];
    assert.equal(r.rows[0].title,'Follow-Up Needed');
    assert.match(r.rows[0].deadline,/Follow-up due this week/);
    assert.equal(r.rows[0].followUpDate,day(offset));
    assert.equal(r.followDue,1);
  }
  const future=team(data,[coaching(-13,{nextCheck:day(1)})]).rules[0];
  assert.equal(future.followDue,0);
  assert.doesNotMatch(future.rows[0].title,/due this week|overdue/i);
  const earlier=team(data,[coaching(-14,{nextCheck:day(-7)})]).rules[0];
  assert.equal(earlier.rows[0].title,'Follow-Up Overdue');
  assert.equal(earlier.rows[0].followUpDate,day(-7));
  assert.match(earlier.rows[0].deadline,/Follow-up overdue since Dec 5/);
});
test('Opening older summaries updates both views without rewriting the saved record',()=>{
  const t=team([score(-1,48),score(0,45)]);
  const snapshot={week,teams:[t]};
  const row=t.rules[0].rows[0], history=t.people[0].history[0];
  for(const [old,title] of [['Coach today · Due Dec 12','Coaching due this week'],['Follow up today','Follow-up due this week'],['Follow-up overdue','Follow-up due this week']]){
    row.title=history.title=old;
    row.detail=history.detail='Check a new call. Follow-up due Dec 12.';
    const before=JSON.stringify(snapshot);
    const updated=review.forDisplay(snapshot).teams[0];
    assert.equal(updated.rules[0].rows[0].title,title);
    assert.equal(updated.people[0].history[0].title,title);
    assert.equal(JSON.stringify(snapshot),before);
  }
});
test('Main measure improvement and full recovery are independent. No sibling-rule credit.',()=>{
  for(const stillFlagged of [true,false]){
    const now=score(0,55,stillFlagged,{conditionResults:[{header:'Benefit explained',result:58,goal:70,unit:'%',matched:stillFlagged}]});
    const all=[score(-3,40),score(-2,40),score(-1,45),now];
    for(const o of all)o.ruleEvidence.push({...o.ruleEvidence[0],ruleId:'other',ruleName:'Other',goal:80,pulled:true,
      denominator:20,unit:'%',result:23,direction:'higher',historyAvailable:true});
    const output=team(all,[coaching(-10)]);
    const group=output.rules.find(g=>g.id==='wiper'),other=output.rules.find(g=>g.id==='other');
    assert.deepEqual([group.improved,group.cleared,group.changes,group.due,group.onTime],[1,stillFlagged?0:1,[15],1,0]);
    assert.equal(group.rows[0].recovered,!stillFlagged);
    if(stillFlagged)assert.match(group.rows[0].detail,/Benefit explained is 58% vs. 70%/);
    assert.equal(other.changes.length,0);
    assert.equal(other.rows[0].coaching,'No matching coaching');
    assert.equal(output.people[0].history.length,2);
    assert.equal(output.flagged,1);
    const html=mail.summary(output);
    assert.match(html,/Wiper Offers/);
    assert.match(html,/Offer &lt; 50%/);
    assert.match(html,/href="#Rep1"/);
    const detail=mail.history(output,'Rep1',{popup:true});
    assert.match(detail,/Other/);
    assert.match(detail,/55%/);
  }
});
test('One on-time session, overdue check and worsening across three sessions are distinct',()=>{
  const data=Array.from({length:7},(_,i)=>score(i-6,49-i*4));
  const first=team(data,[coaching(-40)]).rules[0];
  assert.deepEqual([first.due,first.onTime,first.followDue,first.followOnTime],[1,1,1,0]);
  assert.equal(first.rows[0].title,'Declining After Coaching');
  assert.ok(first.rows[0].tags.includes('Follow-Up Overdue'));
  const action=team(data,[coaching(-40),coaching(-34),coaching(-12)]).rules[0];
  assert.equal(action.rows[0].title,'Follow-Up Needed');
  assert.ok(action.rows[0].tags.includes('Awaiting Data'),'Only one full week since the most recent coaching');
  const measured=team(data,[coaching(-40),coaching(-34),coaching(-16)]).rules[0];
  assert.equal(measured.rows[0].title,'Repeated Coaching — No Progress');
  assert.ok(measured.rows[0].tags.includes('Corrective Review Recommended'));
  assert.equal(action.changes.length,1);
  assert.equal(action.followOnTime,1);
  assert.equal(action.improved,0);
  const incident=team(data,[coaching(-10,{recordKind:'checklist'})]).rules[0];
  assert.equal(incident.changes.length,0);
  assert.equal(incident.rows[0].coaching,'Checklist only');
  assert.equal(incident.rows[0].sessionCount,0);
  assert.equal(incident.rows[0].title,'Persistent Concern');
});
test('History is scoped, escaped, limited to ten weeks and carries an older streak as context only',()=>{
  const output=team([score(-16,40),score(-15,45),score(-14,55),{...score(0,40),repName:'<img onerror=x>'}]);
  assert.equal(output.dates.length,10);
  assert.match(output.rules[0].rows[0].detail,/Previous 2-week/);
  assert.equal(output.rules[0].due,0);
  assert.doesNotMatch(mail.summary(output),/<img onerror/);
  assert.doesNotMatch(mail.history(output,'Rep1'),/<img onerror/);
  const fresh=team([score(-1,35,true,{ruleVersion:'older'}),score(0,40,true,{ruleVersion:'current'})]);
  assert.equal(fresh.rules[0].due,0);
});
test('Only a full measured week after coaching can enter the impact average. Lower-is-better is signed correctly.',()=>{
  const all=[score(-2,80,true,{direction:'lower'}),score(-1,60,true,{direction:'lower'}),score(0,20,false,{direction:'lower'})];
  assert.deepEqual(team(all,[coaching(-5)]).rules[0].changes,[]);
  assert.deepEqual(team(all,[coaching(-10)]).rules[0].changes,[60]);
  assert.deepEqual(team(all,[coaching(1)]).rules[0].changes,[]);
});


test('Weekly scores label each numeric trend once, with literal text and no changes to blank rules',()=>{
  const label='Cash appointment rate when offering discounts';
  const labeled=team([score(-1,17.5),score(0,5,true,{scoreDescriptor:label})]);
  assert.ok(mail.summary(labeled).includes('<b>17.5% → 5%</b> '+label));
  const plain=team([score(0,5)]);
  const blank=team([score(0,5,true,{scoreDescriptor:'   '})]);
  assert.equal(mail.summary(plain),mail.summary(blank));
  const unsafe=team([score(0,0,true,{scoreDescriptor:'<notes> & details'})]);
  assert.ok(mail.summary(unsafe).includes('<b>0%</b> &lt;notes&gt; &amp; details'));
});

test('Weekly boxes map earlier reporting days and revisions without changing scores or deadlines',()=>{
  const current=score(0,41,true,{ruleVersion:'new',valueHeader:'Offer %'});
  const archived=(days,result,changes={})=>({...score(-1,result,result<50,{ruleVersion:'old',valueHeader:'Offer %',...changes}),
    week:day(days),behaviorId:'old-topic'});
  const t=team([current,archived(-11,17.5),archived(-12,13),archived(-18,0),archived(-25,72),
    archived(-32,12,{valueHeader:'Other %'}),archived(-39,12,{unit:'number'}),archived(-46,24,{minSample:40}),
    archived(-3,55),archived(4,99)]);
  const cells=t.people[0].history[0].days;
  assert.deepEqual(cells.map(p=>p.value),['—','—','—','—','—','—','72%','0%','17.5%','41%']);
  assert.equal(cells.at(-2).sourceWeek,day(-11));
  assert.equal(cells.at(-2).historical,true);
  assert.equal(cells.at(-2).flag,null);
  assert.equal(t.rules[0].rows[0].trend,'41%');
  assert.equal(t.rules[0].rows[0].streak,1);
  assert.equal(t.rules[0].due,0);
  assert.ok(t.hasHistory);
  assert.match(mail.history(t,'Rep1'),/17\.5%\*<br><small[^>]*>Dec 1/);
});

test('Only unambiguous identity and same-rule numeric evidence can populate prior weeks',()=>{
  const now={...score(0,30),repId:'stable:101'};
  const old={...score(-1,0),repId:'stable:retail|team|sarah',repName:'Miller, Sarah'};
  const before={...score(-2,72),repId:'sarah miller'};
  const details=[{ruleId:'wiper',repKey:'stable:101',reportDate:day(-21),currentValue:15,archived:true},
    {ruleId:'wiper',repKey:'stable:101',reportDate:day(-28),currentValue:'0%'},
    {ruleId:'wiper',repKey:'stable:101',reportDate:day(-35),currentValue:'',concernScore:42},
    {ruleId:'other',repKey:'stable:101',reportDate:day(-42),currentValue:55},
    {ruleId:'wiper',repKey:'stable:101',reportDate:day(-49),currentValue:70,assignedStatistic:'Unrelated KPI'},
    {ruleId:'wiper',repKey:'stable:101',reportDate:day(-56),currentValue:44,denominator:0}];
  const get=options=>team([old,before,now],[],{priorConcerns:details,...options}).people[0].history[0].days.map(p=>p.value);
  assert.deepEqual(get({}),['—','—','—','—','—','0%','15%','72%','0%','30%']);
  assert.deepEqual(get({roster:[{...base,repId:'stable:202'}]}).slice(-4),['15%','—','—','30%']);
});

test('Opening an older edition fills blank boxes on the display copy only',()=>{
  const now=score(0,32), t=team([now]), original={week,teams:[t]}, before=JSON.stringify(original);
  const lookup=model.scoreHistory({week,observations:[now,score(-1,28),score(-2,70)]});
  const result=review.forDisplay(original,lookup,[now]);
  assert.deepEqual(result.teams[0].people[0].history[0].days.slice(-3).map(c=>c.value),['70%','28%','32%']);
  assert.equal(JSON.stringify(original),before);
});
