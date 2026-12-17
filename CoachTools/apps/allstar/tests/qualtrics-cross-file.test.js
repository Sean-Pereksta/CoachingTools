'use strict';
for(const file of ['workflow','individual-messages','weekly-review-model','weekly-review-emails','weekly-review-by-rule','weekly-review-rule-mail'])require('../qualtrics/'+file+'.js');

globalThis.repKey=n=>n.toLowerCase();
globalThis.resolveIdentityFromRow=(raw,name)=>({key:raw.ID||repKey(name),name,stable:!!raw.ID});
globalThis.parseDate=s=>new Date(s+'T00:00:00');
async function run(){
 const check=(ok,msg)=>{if(!ok)throw Error(msg);};
 const field=(id,book,column)=>({id,name:id,kind:'field',book,column,agent:'Agent',agg:'last',pct:true,range:'all'});
 const plan={enabled:true,priority:5,limit:1,rank:'balanced',metrics:[field('AR','KPI','Value'),field('CQ','Language','Value')],
 target:'CQ',goal:15,direction:'higher',mode:'hybrid',minimum:20,windows:false,
 filter:{logic:'and',items:[{metric:'AR',op:'gt',value:50},{metric:'CQ',op:'lt',value:15}]},
 points:[{metric:'CQ',op:'lt',value:10,points:30,band:'cq'},{metric:'CQ',op:'lt',value:15,points:20,band:'cq'}],
 messages:[],scoreMessages:true};
 const rule={id:'rule',title:'Discovery',plan,ruleType:'multiHeader'};
 const files=['KPI December','Language'].map((fileName,i)=>({fileName,rows:[{Agent:'Sam One',ID:'a',Value:i?'8%':0.61},{Agent:'Pat Two',ID:'b',Value:i?'15%':0.5}]}));
 const end=new Date(2026,11,12);
 check(!QScore.issue(plan,files),'valid scheme');
 check(QScore.issue(plan,files.slice(1)),'missing source');
 const ctx=await QScore.index(files,[rule],async()=>{});
 const score=key=>QScore.evaluate(rule,ctx,key,end);
 check(score('a').pass&&score('a').score===30,'two workbooks, percent conversion, exclusive bands');
 check(!score('b').pass&&score('c').missing,'strict threshold and unknown');
 plan.metrics.push({kind:'formula',left:'AR',right:'CQ',op:'sub',name:'Difference',id:'d'});
 check(score('a').values.get('d')===53,'calculated result');
 plan.windows=true;Object.assign(plan.metrics[1],{date:'Week',range:'week'});
 files[1].rows[0].Week='2026-12-01';check(score('a').missing,'independent date window');
 files[1].rows[0].Week='2026-12-11';check(score('a').pass,'in window');
 plan.minimum=100;
 plan.messages.push({id:'extra',name:'Extra',enabled:true,priority:3,filter:{logic:'and',items:[{metric:'score',op:'gte',value:20}]},mode:'replace',targets:{concern:true},body:'{FirstName} has {CQ} and {Score} points.',side:'concern'});
 check(!score('a').pass,'parent fails');
 const api=QualtricsIndividualMessages;
 const result=api.evaluateRepresentative({repKey:'a',fullName:'Sam One'},[rule],api.buildRosterIndex([]),{scorePlan:()=>score('a'),resolveObservation:()=>({value:1,raw:1})},{});
 check(result.message.includes('Sam has 8% and 30 points.'),'independent message '+result.message);
 plan.scoreMessages=false;
 check(!QScore.trigger(rule,score('a'),{})[0].pass,'optional score');
 const groups=[{order:{priority:2},rows:[]},{order:{priority:5,limit:1},rows:[
 {repName:'A',streak:1,rankValue:2,supported:true},{repName:'B',streak:1,rankValue:.5},{repName:'C',streak:3,rankValue:.3}]}];
 QScore.tiers(groups);
 check(groups[0].rows.map(r=>r.repName+r.bucket).join('|')==='ACoached · follow-up|CVitals|BNon-Vitals','priority, cap, coaching and persistence');
 const week='2026-12-12',observations=[];
 for(const [id,coach] of [['a','Coach A'],['b','Coach A'],['c','Coach B']])for(const ruleId of ['one','two']){
 const raw={repId:id,repName:'Rep '+id,week,coach,team:coach,behaviorId:ruleId,behavior:ruleId,ruleId,goal:15,direction:'higher',measured:true,result:id==='a'?4:7,denominator:1,unit:'%',below:true,historyAvailable:true};
 raw.ruleEvidence=[{...raw,order:{priority:ruleId==='one'?2:5,limit:1},ruleName:ruleId,pulled:true,canVerify:true,criteria:[],requirements:[]}];
 observations.push(raw);
 }
 const model=WeeklyReviewModel.build({week,cutoff:week,observations,events:[],settings:{},scope:{}});
 const review=WeeklyRuleReview.build(model);
 check(review.teams.length===2,'per coach grouping');
 for(const team of review.teams){
 check(team.tiered&&team.rules[0].id==='two','priority in review');
 check(team.rules.every(r=>r.rows.filter(x=>x.bucket==='Vitals').length===1),'no overall cap, same rep eligible twice');
 const html=WeeklyRuleMail.summary(team,true);
 check(html.includes('Vitals')&&html.includes('Rep '),'email sections');
 if(team.coach==='Coach A')check(html.indexOf('Non-Vitals')>html.indexOf('Vitals'),'overflow section');
 }
}

run().then(()=>console.log('Cross-file rules and weekly placement passed.')).catch(error=>{console.error(error);process.exitCode=1;});
