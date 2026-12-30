/* Suggested studies use the same fields and calculations as the full editor.
   Detection is conservative. Unknown columns stay unassigned for review. */
(function(root){
'use strict';
const fields = {
 cash:['Cash',['Consumer Appointments','Consumer Appointment','Consumer Appts','Cash Appointments','Cash Appts'],['Consumer Opportunities','Consumer Opportunity','Consumer Opps','Cash Opportunities','Cash Opps'],['Consumer Appointment Rate','Cash Appointment Rate','Consumer Appt Rate','Cash Rate']],
 wipers:['Wipers',['Wiper Count','Wipers Count','Wiper Accepted','Wipers Accepted'],['Wiper Jobs','Wipers Jobs','Wiper Offers','Wipers Asked','Wiper Asked'],['Wiper Rate','Wipers Rate','Wiper Conversion','Wiper Acceptance Rate']],
 insurance:['Insurance',['Insurance Appointments','Insurance Appts'],['Insurance Opportunities','Insurance Opps'],['Insurance Appointment Rate','Insurance Appt Rate']],
 commercial:['Commercial',['Commercial Appointments','Commercial Appts'],['Commercial Opportunities','Commercial Opps'],['Commercial Appointment Rate','Commercial Appt Rate']]
};
function metric(source,headers,id,exact){
 const [name,num,den,rates]=fields[id]||fields.cash;
 let numerator=exact(headers,num), denominator=exact(headers,den);
 if(id==='wipers'){
   // Keep penetration (count/jobs) and offer acceptance (accepted/asked)
   // aligned with their own denominators.
   numerator=exact(headers,num.slice(0,2));denominator=exact(headers,den.slice(0,2));
   if(!numerator||!denominator){numerator=exact(headers,num.slice(2));denominator=exact(headers,den.slice(2))}
 }
 if(numerator&&denominator)return {source,kind:'percentage',name,calculation:'ratio',custom:true,field:'',numerator,denominator};
 const field=exact(headers,rates);
 return field?{source,kind:'percentage',name,calculation:'value',field}:null;
}
const plans=[
 ['impact','Did coaching help?','Compare the same people around their first matching session.'],
 ['people','Who was coached?','Count sessions by person or coach.'],
 ['volume','When was coaching busiest?','Count matching sessions each week.'],
 ['frequency','Does frequency matter?','Compare changes across groups with different session counts.']
];
function plan(p,opts){
 const {headers,exact}=opts;
 const activity='documented_coaching', source=p.lane, compare=['impact','frequency'].includes(p.intent);
 const a=headers(activity), stats=headers(source);
 const stat=compare&&metric(source,stats,p.metric,exact);
 const column=exact(a,['Description','Coaching Description','Coaching Notes','Notes','Comments','Details','Summary','Topic','Coaching Type Multi','Coaching Type']);
 const owner=exact(a,['Job Coach','Coach Assigned','Coach Name','Coach','Supervisor','Manager']);
 const who=exact(a,['Associate Name','Representative','Representative Name','Name','Agent Name','Employee','Rep','Title']);
 const when=exact(a,['Coaching Date','Date','Date Coached','Created On','Created','Start Date','Documented Date']);
 const errors=[], terms=[...new Set(p.terms.map(t=>t.trim()).filter(Boolean))];
 if(!a.length)errors.push('Load Documented Coaching');
 else {
   if(!who)errors.push('Choose the associate field');
   if(!when&&p.intent!=='people')errors.push('Check the coaching date');
   if(!column&&terms.length)errors.push('Choose a description field');
   if(!owner&&p.group==='coach'&&!['volume','frequency'].includes(p.intent))errors.push('Choose a coach field');
 }
 if(compare){
  if(!stats.length)errors.push('Load '+(source==='weeklyRetail'?'Weekly Retail':'Weekly Referral'));
  else if(!stat)errors.push('Map the '+fields[p.metric][0]+' statistic');
 }
 const title=(compare?fields[p.metric][0]+(p.intent==='frequency'?' by coaching frequency':' after coaching'):p.intent==='volume'?'Weekly sessions':'Coaching sessions')+(terms.length?' · '+terms.join(' or '):' · All descriptions');
 const patch={title,keys:[p.intent==='volume'?'week':p.intent==='frequency'?'frequency':p.group],
   stats:stat?[stat]:[],before:p.weeks,after:p.weeks,chart:p.intent==='impact'?'timeline':p.intent==='volume'?'line':'bar',
   within:stat?.denominator?'combined':'equal',anchor:'first'};
 if(who)patch.personField=who;
 if(when)patch.activityDate=when;
 if(owner)patch.coachField=owner;
 const math=stat?.numerator?stat.numerator+' ÷ '+stat.denominator:stat?.field||'';
 return {errors,stat,math,patch,terms,column,compare,who,when,owner,activity};
}
root.AllStarQuick={fields,plans,metric,plan};
})(typeof window==='undefined'?globalThis:window);
