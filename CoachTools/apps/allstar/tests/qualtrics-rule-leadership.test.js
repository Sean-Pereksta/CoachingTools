'use strict';
const assert=require('node:assert/strict');
const {render}=require('../qualtrics/weekly-review-leadership.js');
const rule=(id,name,options={})=>({
  id,name,measured:12,flagged:0,longest:0,onTime:0,due:0,followOnTime:0,followDue:0,
  unit:'%',changes:[],improved:0,cleared:0,rows:[],...options
});
const review={week:'2026-12-12',teams:[
  {coach:'Chris Ellis',rules:[rule('ask','Clarifying Questions',{
    onTime:6,due:6,followOnTime:5,followDue:5,changes:[10,11,12,13,14],improved:5,cleared:5
  })]},
  {coach:'Dana Ortiz',rules:[rule('offer','Wiper Offers',{
    flagged:4,measured:11,longest:5,onTime:6,due:6,followOnTime:4,followDue:4,
    changes:[-10,-9,-8,-6,8],improved:1,cleared:1
  })]},
  {coach:'Taylor <Brooks>',rules:[
    rule('offer','Wiper Offers',{flagged:1,measured:10,longest:3,
      rows:[{repName:'Rae',title:'Improving',priority:6}]}),
    rule('book','Appointment & Ask',{flagged:3,longest:6,onTime:2,due:5,followOnTime:1,followDue:3,
      changes:[-12,-10,4],improved:1,cleared:1,
      rows:[{repName:'Kai <Chen>',title:'Review potential corrective',priority:1}]})
  ]}
]};
const before=JSON.stringify(review);
const html=render(review);
assert.equal(JSON.stringify(review),before,'the executive email does not change the shared history or sort the input');
assert.match(html,/Week ending Dec 12, 2026/);
assert.match(html,/10 weeks .*Oct 10 .*Dec 12/);
assert.match(html,/3 coaches .*3 rules/);
assert.match(html,/Missed deadlines[\s\S]*?Taylor &lt;Brooks&gt;[\s\S]*?2 of 5 first sessions on time\. 1 of 3 follow-ups on time/);
assert.match(html,/Coached, still declining[\s\S]*?Dana Ortiz[\s\S]*?−5 pp across 5 reps/);
assert.match(html,/Consistent and effective[\s\S]*?Chris Ellis[\s\S]*?5 of 5 reps improved/);
assert.match(html,/Review potential corrective · Kai &lt;Chen&gt; · Appointment &amp; Ask/);
assert.match(html,/40%<\/strong><br>.*2\/5/);
assert.match(html,/33%<\/strong><br>.*1\/3/);
assert.match(html,/−6 pp/);
assert.match(html,/\+12 pp/);
assert.doesNotMatch(html,/<Brooks>|<Chen>|<script|<img|https?:|NaN|undefined/);

function one(options){
  return render({week:'2026-01-03',teams:[{coach:'Test',rules:[rule('r','New rule',options)]}]});
}
const first=one({flagged:1,longest:1,rows:[{repName:'Jamie',priority:4,title:'First week'}]});
assert.match(first,/1 coach .*1 rule/);
assert.match(first,/No deadlines can be scored yet/);
assert.match(first,/First week · Jamie · New rule/);
assert.match(first,/data-label="Coached on time">—/);
assert.match(first,/data-label="Avg. change"><strong[^>]*>—/);
assert.doesNotMatch(first,/Missed deadlines|Coached, still declining|Consistent and effective|>0%|0 pp|>0 \/ 0/);
assert.doesNotMatch(one({onTime:2,due:2,changes:[1],improved:1,cleared:1}),/Consistent and effective/);
assert.match(one({onTime:2,due:2,changes:[-1,1],improved:1}),/Coached, no average gain/);
assert.doesNotMatch(one({onTime:2,due:2,changes:[1,3],improved:2,unit:null}),/Consistent and effective|\+2 pp/);
const count=one({onTime:2,due:2,changes:[1,3],improved:2,unit:'number'});
assert.match(count,/data-label="Avg. change"><strong[^>]*>\+2<\/strong>/);
assert.doesNotMatch(count,/\+2 pp/);
assert.match(render({week:'2026-12-12',teams:[]}),/No rules with eligible results/);
const sameName='Check & clarify';
const oddId='id#"><script>test</script>';
const linked=render({week:'2026-12-12',teams:[
  {coach:'A',rules:[rule(oddId,sameName,{description:'Lower priority fallback'})]},
  {coach:'B',rules:[
    rule(oddId,sameName,{guidance:'Ask <one> & listen.\nPractice again.'}),
    rule('other',sameName,{description:'Score < 80% on 5+ calls.'})
  ]}
]});
assert.equal((linked.match(/href="#AllStarRule1"/g)||[]).length,2,'both teams link to the same rule');
assert.equal((linked.match(/href="#AllStarRule2"/g)||[]).length,1,'same title with another ID has its own definition');
assert.equal((linked.match(/name="AllStarRule1" id="AllStarRule1"/g)||[]).length,1);
assert.equal((linked.match(/Ask &lt;one&gt; &amp; listen\.<br>Practice again\./g)||[]).length,1);
assert.match(linked,/name="AllStarRule2" id="AllStarRule2"[\s\S]*Score &lt; 80% on 5\+ calls\./);
assert.equal((linked.match(/href="#AllStarTeams"/g)||[]).length,2);
assert.match(linked,/name="AllStarTeams" id="AllStarTeams"/);
assert.doesNotMatch(linked,/Lower priority fallback|<one>|<script>|id#/);
assert.equal((html.match(/href="#AllStarRule\d+"/g)||[]).length,7,'three cards and four rule headers link to the saved definitions');
console.log('PASS weekly by rule executive email, timing, impact, urgency, no-data and escaping checks');
