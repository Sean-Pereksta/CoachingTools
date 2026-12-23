/* Classify one saved rule at a time. Every date is relative to the report cutoff. */
(function(root){
  'use strict';
  // Key, label, default, minimum, maximum, step. Rates use percentage points.
  const fields=[
    ['recentWeeks','Recent coaching (weeks)',3,1,52],
    ['postWeeks','Complete weeks after coaching',2,1,26],
    ['persistent','Consecutive flags',3,2,52],
    ['recurring','Recurring flags',3,2,52],
    ['recurringWindow','Recurring window (weeks)',6,2,52],
    ['chronic','Chronic flags',6,2,52],
    ['chronicWindow','Chronic window (measured weeks)',8,2,52],
    ['gain','Significant improvement',5,0.1,10000,0.1],
    ['loss','Significant decline',5,0.1,10000,0.1],
    ['near','Near goal distance',3,0,10000,0.1],
    ['improving','Sustained improvement (weeks)',3,2,26],
    ['success','Sustained success (weeks)',4,2,26],
    ['sessions','Repeated coaching (session dates)',3,2,26],
    ['strong','Prior weeks clear (%)',75,1,100],
    ['history','Minimum prior weeks for strong history',4,2,52],
    ['sample','Minimum eligible sample',5,1,100000],
    ['volume','High volume (eligible sample)',50,1,100000],
    ['impact','High impact (opportunities short)',5,1,100000],
    ['peers','Minimum team size',5,3,5000],
    ['outlier','Team outlier (standard deviations)',1.5,0.1,10,0.1],
    ['widespread','Team flagged (%)',40,1,100],
    ['hireDays','New hire (days)',90,1,730],
    ['teamDays','New to team (days)',28,1,365]
  ];
  const defaults=Object.fromEntries(fields.map(([k,,v])=>[k,v]));
  function resolve(config,id){
    return {...defaults,...config?.defaults,...config?.rules?.[id]};
  }
  function validate(config){
    for(const id of [null,...Object.keys(config.rules||{})]){
      const values=resolve(config,id);
      for(const [k,name,,min,max,step=1] of fields){
        const v=values[k];
        if(!Number.isFinite(v)||v<min||v>max||Math.abs(v/step-Math.round(v/step))>1e-6)
          throw Error(name+' must be between '+min+' and '+max+' in steps of '+step+'.');
      }
      if(values.recurring>values.recurringWindow || values.chronic>values.chronicWindow)
        throw Error('A flag threshold exceeds its window. Check defaults and saved rule overrides.');
      if(values.sample>values.volume)throw Error('High volume must be at least the minimum sample.');
    }
    return config;
  }
  const num=Number.isFinite;
  const offset=(date,n)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
  const eligible=p=>/^eligible (opportunities|rows)$/i.test(p.sampleLabel||'') && num(p.denominator);
  const enough=(p,c)=>!eligible(p)||p.denominator>=c.sample;
  // Include clear results in both the distribution and the team flag rate.
  function peers(model,owners,select,settings){
    const groups=new Map(),flags=new Map(),seen=new Set(),configs=new Map();
    const key=(...a)=>JSON.stringify(a);
    for(const o of model.observations){
      const owner=owners.get(o.repId);
      if(!owner || !o.measured || o.gap || o.week!==model.week)continue;
      for(const r of o.ruleEvidence||[]){
        const pair=key(o.repId,r.ruleId);
        if(select&&!select.has(r.ruleId) || typeof r.pulled!=='boolean'||seen.has(pair))continue;
        seen.add(pair);
        if(r.pulled)flags.set(o.repId,1+(flags.get(o.repId)||0));
        if(!configs.has(r.ruleId))configs.set(r.ruleId,resolve(settings,r.ruleId));
        if(!enough(r,configs.get(r.ruleId)))continue;
        const k=key(owner.coach,owner.team,r.ruleId,r.unit,r.direction);
        if(!groups.has(k))groups.set(k,{total:0,flags:0,n:0,mean:0,m2:0});
        const g=groups.get(k);
        g.total++;
        if(r.pulled)g.flags++;
        if(num(r.result)){
          const d=r.result-g.mean;
          g.mean+=d/++g.n;
          g.m2+=d*(r.result-g.mean);
        }
      }
    }
    return (person,r)=>({multiple:flags.get(person.id)>1,config:configs.get(r.ruleId),
      group:groups.get(key(person.coach,person.team,r.ruleId,r.unit,r.direction))});
  }
  function consecutive(rows,accept){
    let n=0;
    for(let i=rows.length-1;i>=0;i--){
      if(!accept(rows[i]) || n && offset(rows[i].week,7)!==rows[i+1].week)break;
      n++;
    }
    return n;
  }
  // Compare separate sessions only when there is a complete measured period
  // between them. Do not reuse one result as the response to several sessions.
  function sessionGains(dates,values,sign){
    const gains=[];
    for(let i=0;i<dates.length;i++){
      const start=dates[i],end=dates[i+1];
      const before=values.filter(p=>p.week<start).at(-1);
      const after=values.filter(p=>p.week>=offset(start,7)&&(!end||p.week<end));
      if(!before||!after.length)continue;
      const gain=sign*(after.at(-1).result-before.result);
      const reversed=after.some(p=>sign*(p.result-before.result)>0)&&gain<=0;
      gains.push({gain,reversed});
    }
    return gains;
  }
  function classify({points,dates,priorWeeks=[],sign,cutoff,firstDue,pending,unknown,config:c,group,multiple}){
    const now=points.at(-1),week=now.week,prev=points.at(-2);
    const consecutivePrior=prev?.week===offset(week,-7);
    const good=p=>num(p.result)&&enough(p,c);
    const values=points.filter(p=>good(p)&&p.week<=cutoff);
    const low=!enough(now,c);
    const gap=num(now.goal)&&num(now.result)?sign*(now.goal-now.result):null;
    const close=gap>0&&gap<=c.near;
    const earlier=points.slice(0,-1).filter(p=>enough(p,c)).slice(-Math.max(c.history,c.chronicWindow));
    const strong=earlier.length>=c.history && earlier.filter(p=>!p.pulled).length*100>=c.strong*earlier.length;
    const streak=consecutive(points,p=>p.pulled);
    const persistent=streak>=c.persistent;
    const chronic=points.length>=c.chronicWindow&&points.slice(-c.chronicWindow).filter(p=>p.pulled).length>=c.chronic;
    const flagged=new Set([...priorWeeks,...points.filter(p=>p.pulled).map(p=>p.week)]);
    const recentFlags=[...flagged].filter(d=>d>=offset(week,-7*(c.recurringWindow-1))&&d<=week).length;
    const recurring=recentFlags>=c.recurring;
    const repeated=flagged.size>1;
    const change=consecutivePrior&&good(prev)&&good(now)?sign*(now.result-prev.result):null;
    const emerging=change<0&&points.length>=3&&good(points.at(-3))&&points.at(-3).week===offset(week,-14)&&
      sign*(prev.result-points.at(-3).result)<0;
    const last=dates.at(-1);
    const cleared=p=>!p.pulled&&good(p)&&num(p.goal)&&sign*(p.result-p.goal)>=0;
    const baseline=last&&values.filter(p=>p.week<last).at(-1);
    const post=last?values.filter(p=>p.week>=offset(last,7)):[];
    const complete=post.length>=c.postWeeks && post.at(-1)?.week===week;
    const ready=complete&&!!baseline;
    const delta=ready?sign*(now.result-baseline.result):null;
    const afterFlags=last&&points.some(p=>p.pulled&&good(p)&&p.week<last);
    const clearCount=consecutive(post,cleared);
    const success=ready&&afterFlags&&cleared(now);
    const sustained=success&&clearCount>=c.success;
    const milestone=success&&(post.length===c.postWeeks||clearCount===c.success);
    const gainWeeks=consecutive(post,()=>true);
    const improving=ready&&delta>0&&gainWeeks>=c.improving&&post.slice(-c.improving).every((p,i,a)=>
      sign*(p.result-(i?a[i-1]:baseline).result)>0);
    const due=now.pulled && pending && !unknown && pending<=cutoff;
    const overdue=due&&pending<offset(week,-6);
    const context=[],secondary=[];
    if(low)context.push('Low Sample Size');
    if(eligible(now)&&now.denominator>=c.volume)context.push('High Volume Opportunity');
    if(!low&&gap>0&&eligible(now)&&/^(%|percent|percentage)$/i.test(now.unit)&&gap*now.denominator>=100*c.impact)
      context.unshift('High Impact');
    if(!low&&group?.n>=c.peers&&good(now)&&group.m2>0&&sign*(group.mean-now.result)>=c.outlier*Math.sqrt(group.m2/group.n))
      context.push('Team Outlier');
    if(multiple)context.push('Multiple Concerns');
    if(group?.total>=c.peers&&group.flags*100>=c.widespread*group.total)context.push('Widespread Concern');
    if(now.hireDate&&now.hireDate<=cutoff&&now.hireDate>offset(cutoff,-c.hireDays))context.push('New Hire');
    // A first appearance in a partial archive cannot establish a transfer.
    const transfer=points.findLastIndex(p=>p.team&&p.team!=='Unassigned'&&p.team!==now.team);
    if(now.team&&now.team!=='Unassigned'&&transfer>=0&&points[transfer+1]?.week>=offset(cutoff,-c.teamDays)&&
        offset(points[transfer].week,7)===points[transfer+1].week)context.push('New to Team');
    if(strong)context.push('Historically Strong');
    if(points.length<2)context.push('Insufficient History');

    const corrections=new Set();
    if(now.correctiveStart)for(const p of points)for(const date of p.correctiveDates||[])
      if(date>=now.correctiveStart&&date<=cutoff)corrections.add(date);
    const corrective=[...corrections].sort().at(-1);
    let correctiveTag='';
    if(corrective&&now.pulled){
      const before=values.filter(p=>p.week<corrective).at(-1);
      const after=values.filter(p=>p.week>=offset(corrective,7));
      const movement=before&&after.length>=c.postWeeks&&after.at(-1).week===week?sign*(now.result-before.result):0;
      correctiveTag=movement>0?'Improving After Corrective':movement<0?'Declining After Corrective':
        corrections.size>1?'Repeat Corrective Concern':now.correctiveActive?'Active Corrective Concern':'Prior Corrective History';
      secondary.push(correctiveTag);
      if(now.correctiveActive)secondary.push('Active Corrective Concern');
      if(corrections.size>1)secondary.push('Repeat Corrective Concern');
    }
    const action=due?(overdue?'Follow-Up Overdue':'Follow-Up Needed'):'';
    function result(title,detail,priority,tone,support=[]){
      const tags=[...new Set([action,unknown?'Coaching Unverified':'',...support,...secondary,...context]
        .filter(t=>t&&t!==title))].slice(0,2);
      if(now.pulled){
        if(pending&&!unknown)detail+=' Follow-up '+(overdue?'overdue since ':'due ')+pending+'.';
        if(action)priority=Math.min(2,priority);
        if(!last&&firstDue&&!unknown)priority=Math.min(1,priority);
      }
      return {title,tags,detail,priority,tone,milestone:!!milestone,baseline:baseline?.result,
        followUpDate:now.pulled&&!unknown?pending||'':''};
    }
    if(!now.pulled){
      if(sustained)return result('Sustained Success',clearCount+' consecutive weeks at goal after coaching. Recognize consistency.',8,'good');
      if(success)
        return result('Successful Coaching','At goal after coaching. Confirm the next complete week.',8,'good',[improving?'Sustained Improvement':'']);
      return result('Flag cleared','The full rule cleared. Confirm the next measured result.',7,'good');
    }
    if(unknown&&!last)return result('Coaching Unverified',now.checkIssue||'Verify the matching coaching records before assigning a gap.',4,'info');
    if(low)return result('Low Sample Size',now.denominator+' eligible. Check again with at least '+c.sample+'.',5,'info');
    if(!last){
      const gapTag=recentFlags>=2&&!unknown?'Coaching Gap':'';
      const support=[gapTag,close?'Near Goal':''];
      if(chronic)return result('Chronic Concern','Flagged in '+points.slice(-c.chronicWindow).filter(p=>p.pulled).length+' of '+c.chronicWindow+' measured weeks. Review the pattern.',0,'urgent',support);
      if(change<=-c.loss)return result('Rapid Decline','Check what changed since the prior week and review two examples.',1,'urgent',support);
      if(persistent)return result('Persistent Concern',streak+' consecutive flagged weeks. Agree on a specific practice step.',1,'urgent',support);
      if(recurring)return result('Recurring Concern',recentFlags+' flagged weeks in the last '+c.recurringWindow+'. Look for a shared trigger.',2,'review',support);
      if(emerging)return result('Emerging Concern','Two consecutive declines. Review the behavior before the gap widens.',3,'review',support);
      if(strong&&consecutivePrior&&!prev.pulled&&!earlier.some(p=>p.pulled))return result('Isolated Dip','First flag after '+earlier.length+' clear weeks. Check for an unusual call mix.',5,'watch',['Historically Strong']);
      if(repeated&&consecutivePrior&&!prev.pulled)return result('Regression','The rule cleared and is flagged again. Review what changed.',3,'review',support);
      if(gapTag)return result('Coaching Gap','Repeated flag without matching documented coaching in the review period. Schedule a conversation.',2,'urgent',[close?'Near Goal':'']);
      if(close)return result('Near Goal','Focus on the small remaining gap and recheck next week.',5,'watch');
      return result(repeated?'Returning Concern':'New Concern',repeated?'Review the earlier flags for a common pattern.':'Review one example and agree on a next step.',4,'info');
    }
    if(!ready){
      if(due)return result(action,(!baseline?'No comparable pre-coaching score. ':post.length+' of '+c.postWeeks+' complete weeks measured. ')+
        'Review a new example and document the next check.',2,'urgent',['Awaiting Data']);
      if(week<offset(last,7))return result('Recently Coached','Allow a full reporting week after the conversation.',5,'info');
      return result('Awaiting Data',!baseline?'A comparable pre-coaching score is missing.':post.length+' complete weeks measured. Need '+c.postWeeks+' and a current score.',5,'info');
    }
    const repeatedSessions=dates.length>=c.sessions;
    const gains=dates.length>=2?sessionGains(dates,values,sign):[];
    const shortSuccess=post.slice(0,-1).some(cleared);
    const movements=post.map((p,i)=>Math.sign(sign*(p.result-(i?post[i-1]:baseline).result)));
    const alternating=gainWeeks>=3&&movements.slice(-3).every((d,i,a)=>d&&(!i||d===-a[i-1]));
    const temporary=post.slice(0,-1).some(p=>sign*(p.result-baseline.result)>0&&sign*(p.result-now.result)>0);
    const fading=gains.length>=3&&gains.slice(-3).every(({gain},i,a)=>gain>0&&(!i||gain<a[i-1].gain));
    const cycles=gains.filter(g=>g.reversed).length>=2;
    const noProgress=repeatedSessions&&delta<=0&&!shortSuccess&&!cycles;
    if(!unknown&&repeatedSessions&&!improving&&!shortSuccess&&!temporary&&delta<c.gain){
      if(chronic&&corrective&&delta<=0)secondary.unshift('Leadership Review Recommended');
      else if(persistent&&delta<=0)secondary.unshift('Corrective Review Recommended');
      secondary.push('Alternative Approach Needed');
    }
    if(cycles)return result('Coaching Not Sticking','Gains reversed after multiple sessions. Try a different practice plan.',1,'review');
    if(shortSuccess)return result('Short-Term Success','The rule cleared after coaching, then returned. Review what changed.',3,'review');
    if(noProgress)return result('Repeated Coaching — No Progress',dates.length+' coaching dates. The latest score has not improved from baseline. Review the approach.',1,'review');
    if(fading)return result('Diminishing Returns','Gains were smaller after each of the last three measured sessions. Adjust the plan.',3,'review');
    if(alternating)return result('Inconsistent Response','The direction changed twice after coaching. Compare stronger and weaker examples.',3,'review');
    if(temporary)return result('Temporary Improvement','An earlier gain has slipped. Revisit the practice step.',3,'review');
    if(delta<0)return result('Declining After Coaching','Review recent calls for a barrier and revise the practice plan.',3,'review',[delta<=-c.loss?'Rapid Decline':'']);
    if(delta===0)return result('No Improvement','The latest result matches the pre-coaching score. Check whether the practice step was used.',3,'review');
    const progress=[improving?'Sustained Improvement':'',delta>=c.gain?'Strong Improvement':''];
    if(close)return result('Approaching Goal','Improving and close to goal. Reinforce the last step.',6,'watch',progress);
    if(improving)return result('Sustained Improvement',c.improving+' improving weeks. Reinforce the behavior.',6,'good',progress);
    if(delta>=c.gain)return result('Strong Improvement','A substantial gain since coaching. Confirm it holds.',6,'good');
    if(repeatedSessions)return result('Limited Improvement','A small gain after repeated coaching. Review the practice plan.',4,'watch');
    return result('Responding to Coaching','Improved since the prior baseline. Reinforce the behavior on the next check.',6,'watch');
  }
  const api={fields,defaults,resolve,validate,peers,classify};
  root.WeeklyClassification=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
