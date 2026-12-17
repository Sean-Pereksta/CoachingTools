/* Weekly by rule reads the existing resolved weekly evidence, never a separate archive. */
(function(root) {
  'use strict';
  const shift=(date,n)=>new Date(Date.parse(date)+86400000*n).toISOString().slice(0,10);
  const shortDate=d=>d ? new Date(d+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'}) : '';
  const num=n=>typeof n==='number' && Number.isFinite(n);
  const rate=u=>/^(%|percent|percentage)$/i.test(u);
  const display=(v,u)=>num(v) ? String(Math.round(v*10)/10)+(rate(u)?'%':'') : '—';
  const lower=d=>/^(lower|lower is better|lower-is-better|lowerIsBetter|low|down|at most|atMost|less|<=|<|decrease)$/i.test(d);
  const compatible=(a,b)=>!a.ruleVersion || !b.ruleVersion || a.ruleVersion===b.ruleVersion;
  const sameScale=(a,b)=>a.unit===b.unit && lower(a.direction)===lower(b.direction) &&
    (!a.valueHeader || !b.valueHeader || a.valueHeader===b.valueHeader);
  const verified=r=>r.historyAvailable===true && r.canVerify===true && r.detailsAvailable!==false;
  const key=(...items)=>JSON.stringify(items);

  // Keep evidence for aliases independent even when the underlying behavior is shared.
  function series(history,current,until){
    const points=[],events=[],unknown=[];
    for(const {week,observation:o,events:entries} of history){
      const row=o?.ruleEvidence?.find(r=>r.ruleId===current.ruleId);
      if(row && !o.legacy && typeof row.pulled==='boolean' && compatible(row,current) && sameScale(row,current)){
        points.push({...row,week,coach:o.coach,checkDays:o.checkDays});
      }
      for(const e of entries){
        if(!['coaching','followup'].includes(e.type) || !e.date || e.date>until)continue;
        const hits=e.ruleMatches?.filter(m=>m.ruleId===current.ruleId && compatible(m,current));
        if(hits && !hits.length)continue;
        // A behavior-only manual entry cannot prove coverage for multiple rules.
        const certain=hits ? hits.some(m=>m.topicVerified===true) :
          e.topicVerified===true && e.behaviorId && o?.ruleEvidence?.length===1 && row && compatible(row,current);
        if(!certain){unknown.push(e.date);continue;}
        events.push({date:e.date,type:e.type,checklist:e.recordKind==='checklist',nextCheck:e.nextCheck});
      }
    }
    return {points,events:events.sort((a,b)=>a.date.localeCompare(b.date)),unknown};
  }

  // A missing week breaks consecutiveness. Repeated flags never move a deadline.
  function runs(points){
    const result=[];
    for(const point of points){
      if(!point.pulled)continue;
      const prior=result.at(-1);
      if(prior && shift(prior.at(-1).week,7)===point.week)prior.push(point);
      else result.push([point]);
    }
    return result;
  }
  function followDue(event,days){
    return /^\d{4}-\d{2}-\d{2}$/.test(event.nextCheck||'') && event.nextCheck>event.date ? event.nextCheck :
      num(days) && days>=0 ? shift(event.date,Math.floor(days)) : '';
  }
  const coachingTitle=(thisWeek,date)=>thisWeek?'Coaching due this week':'Coach this week · Overdue since '+date;
  const followTitle='Follow-up due this week';

  // Saved reviews contain the original action text in both views. Refresh only
  // the display copy, without reassessing the saved week against newer records.
  function forDisplay(review){
    const oldFirst='Coach today · Due ';
    const dates=new Set(Array.from({length:7},(_,i)=>shortDate(shift(review.week,-i))));
    function update(row){
      if(row.title?.startsWith(oldFirst)){
        const date=row.title.slice(oldFirst.length);
        return {...row,title:coachingTitle(row.streak===2 || row.days?.at(-1)?.due,date)};
      }
      if(row.title==='Follow up today' || row.title==='Follow-up overdue'){
        const due=row.detail?.match(/ Follow-up due ([A-Za-z]+ \d{1,2})\.$/);
        if(due && dates.has(due[1]))return {...row,title:followTitle,detail:row.detail.slice(0,due.index)};
        if(row.title==='Follow up today')return {...row,title:'Follow up this week'};
      }
      return row;
    }
    return {...review,teams:review.teams.map(team=>({...team,
      rules:team.rules.map(rule=>({...rule,rows:rule.rows.map(update)})),
      people:team.people.map(person=>({...person,history:person.history.map(update)}))
    }))};
  }
  function assess({points,events,unknown},current,group,person,dates,cutoff,prior,settings){
    const week=dates.at(-1), firstWeek=dates[0];
    const flags=runs(points), lastRun=flags.at(-1)||[];
    const active=current.pulled ? lastRun : [];
    const recentStart=current.lookbackStart || shift(week,-(current.lookbackDays??21));
    const support=events.filter(e=>e.type==='coaching');
    const latest=support.at(-1);
    const uncertain=(r,from,to)=>!verified(r)||unknown.some(d=>d>=from && d<=to);
    const byDate=new Map(points.map(p=>[p.week,p]));
    const dueDates=new Set();
    let lastCheck='', pending='', firstDue='', realSessions=[], matched=[], responseUnknown=false;
    for(const run of flags){
      const start=run[0], end=run.at(-1);
      if(end.week<firstWeek && shift(end.week,7)<firstWeek)continue;
      const startDate=start.week;
      // A matching conversation preceding the first flag still establishes recent support.
      const since=start.lookbackStart || shift(startDate,-(start.lookbackDays??21));
      const through=end.week===week ? cutoff : end.week;
      const valid=support.filter(e=>e.date>=since && e.date<=through);
      const deadline=run[1];
      if(deadline){
        dueDates.add(deadline.week);
        const onTime=valid.some(e=>e.date>=startDate && e.date<=deadline.week);
        // An existing match can prevent an initial request. It does not give
        // the coach on-time credit for work before this streak started.
        const supported=valid.some(e=>e.date<startDate);
        if((onTime || !supported) && deadline.week>=firstWeek && deadline.week<=cutoff && deadline.coach===person.coach &&
            (onTime || !uncertain(deadline,since,deadline.week))){
          group.due++;
          if(onTime)group.onTime++;
        }
      }
      // Only documented sessions, not stand-alone checklist incidents, create rechecks.
      const sessions=valid.filter(e=>!e.checklist && e.date>=startDate);
      const contacts=events.filter(e=>!e.checklist && e.date>=startDate && e.date<=through);
      const days=start.checkDays ?? settings.teams?.[person.team]?.checkDays ?? settings.checkDays ?? 7;
      for(let i=0;i<sessions.length;i++){
        const event=sessions[i], due=followDue(event,days);
        if(!due || due>cutoff || due<firstWeek)continue;
        const atDue=run.find(p=>p.week>=due);
        if(!atDue || atDue.coach!==person.coach)continue;
        const next=contacts.find(e=>e.date>event.date);
        const onTime=next && next.date<=due;
        if(onTime || !uncertain(atDue,event.date,due)){
          group.followDue++;
          if(onTime)group.followOnTime++;
        }
      }
      if(end.week===week){
        firstDue=deadline?.week || '';
        matched=valid;
        realSessions=sessions;
        responseUnknown=uncertain(current,since,cutoff);
        const last=contacts.at(-1);
        if(last){
          lastCheck=last.date;
          if(last.type==='coaching' || last.nextCheck)pending=followDue(last,days);
        }
      }
    }

    // Each measured rep contributes at most once per rule. Skip the session week,
    // which may mix calls from both sides. Do not substitute a different KPI.
    const session=support.filter(e=>!e.checklist && e.date>=shift(firstWeek,-6)).at(-1);
    const baseline=session && points.filter(p=>p.week>=firstWeek && p.week<session.date && num(p.result)).at(-1);
    const sign=lower(current.direction)?-1:1;
    const hasPair=!!(baseline && num(current.result) && shift(week,-6)>session.date);
    const delta=hasPair ? sign*(current.result-baseline.result) : null;
    const metGoal=num(current.goal) && num(current.result) && sign*(current.result-current.goal)>=0;
    if(hasPair){
      group.changes.push(delta);
      if(delta>0)group.improved++;
      if(metGoal && !current.pulled)group.cleared++;
    }
    const recovered=!current.pulled && lastRun.length>0 && shift(lastRun.at(-1).week,7)===week;
    const base=hasPair ? baseline : active.length>=2 ? active[0] : byDate.get(shift(week,-7));
    const change=num(base?.result)&&num(current.result)?sign*(current.result-base.result):null;
    const seriesDays=dates.map(date=>{
      const p=byDate.get(date);
      const entries=events.filter(e=>e.date<=date && e.date>shift(date,-7));
      return {value:p?display(p.result,p.unit):'—',flag:p?.pulled??null,due:dueDates.has(date),
        events:entries.map(e=>(e.checklist?'Checklist':e.type==='followup'?'Follow-up':'Coaching')+' '+shortDate(e.date))};
    });
    const record={id:group.id,name:group.name,goal:group.goal,days:seriesDays,prior:prior?.priorConcernCount||0};
    person.history.push(record);
    if(!current.pulled && !recovered)return;
    const displayNow=num(current.result) ? display(current.result,current.unit) : current.pulled?'Flagged':'Cleared';
    const trend=(num(base?.result)&&num(current.result)?display(base.result,base.unit)+' → ':'')+displayNow;
    const last=matched.at(-1) || (latest?.date>=recentStart ? latest : null);
    const older=flags.slice(0,-1).filter(run=>run.length>=2 && run.at(-1).week<firstWeek).at(-1);
    const count=prior?.priorConcernCount || 0;
    const repeat=older ? 'Previous '+older.length+'-week run ended '+shortDate(older.at(-1).week)+'.' :
      count && active.length===1 ? count+' earlier flagged '+(count===1?'week.':'weeks.') : '';
    const row={...(root.QScore?root.QScore.bucketInfo(current,matched.filter(e=>!e.checklist).at(-1)||last):{}),repName:person.name,repId:person.id,key:person.key,streak:active.length,trend,
      prior:count,delta,sessionCount:realSessions.length,recovered,
      span:recovered?lastRun.length+'-week run ended':active.length>1?active.length+' weeks in a row':repeat?'Flag returned':points.length===1?'First report':'First week',
      coaching:last ? (last.checklist?'Checklist ':realSessions.length>1?realSessions.length+' sessions · Last ':'Coached ')+shortDate(last.date) :
        responseUnknown?'Check source':recovered?'No recent match':'No matching coaching'};
    function action(priority,tone,title,detail){
      Object.assign(row,{priority,tone,title,detail});
    }
    const extra=current.conditionResults?.find(c=>c.matched===true);
    const other=extra ? extra.header+' is '+display(extra.result,extra.unit)+' vs. '+display(extra.goal,extra.unit)+'.' :
      metGoal?'The main measure met goal. Another condition still flags.':'Check the next eligible result against the full rule.';
    if(recovered){
      if(metGoal)action(8,'good','Recognize the improvement','All conditions passed. Check for another clear week.');
      else action(7,'watch','Flag cleared','The full rule cleared. Keep monitoring the main measure.');
    }else if(!last && responseUnknown){
      action(4,'info','Verify the record',current.checkIssue || 'Confirm the coaching source before assigning a gap.');
    }else if(!last && firstDue){
      action(change<0?0:1,'urgent',coachingTitle(firstDue===week,shortDate(firstDue)),
        change<0?'Results worsened. Practice this behavior on two calls.':'This concern repeated without a matching session.');
    }else if(!last){
      action(4,'info',repeat?'Returning concern':'New concern',repeat || 'Cover this now. The first week carries no coaching gap.');
    }else if(last.checklist && !realSessions.length){
      action(5,'info','Checklist match','Confirm the next step. An incident alone cannot measure coaching impact.');
    }else if(realSessions.length>=3 && delta<0){
      action(1,'review','Review potential corrective','Results declined after repeated coaching. Review the plan and documentation.');
    }else if(pending && pending<=cutoff && !responseUnknown){
      const overdue=pending<shift(week,-6);
      action(2,'urgent',overdue?'Follow-up overdue':followTitle,
        (delta>0?'Improving, still flagged.':delta<0?'Results worsened.':'Check a new call.')+
        (extra || metGoal ? ' '+other : '')+(overdue?' Follow-up due '+shortDate(pending)+'.':''));
    }else if(last.date<recentStart && !lastCheck && firstDue && !responseUnknown){
      action(2,'urgent','Follow up this week','The last match predates this run. Check the continued concern.');
    }else if(delta<0){
      action(3,'review','Revisit the approach','The measure fell after coaching. Observe another call and adjust the plan.');
    }else if(delta>0 || change>0){
      action(6,'watch','Improving, still flagged',other);
    }else if(extra || metGoal){
      action(5,'watch','Still flagged',other);
    }else{
      action(5,'watch',hasPair?'Check progress':'Monitor the next result',
        pending && pending>cutoff?'Check again '+shortDate(pending)+'.':lastCheck?'Review progress since '+shortDate(lastCheck)+'.':'Verify whether the recent session helped.');
    }
    Object.assign(record,{title:row.title,detail:row.detail,span:row.span,trend,coaching:row.coaching,tone:row.tone});
    group.rows.push(row);
  }

  function build(model,{ids,settings={}}={}){
    const {week,cutoff}=model;
    const dates=Array.from({length:10},(_,i)=>shift(week,7*(i-9)));
    const select=ids ? new Set(ids) : null;
    const teams=new Map(), owners=new Map(model.queue.map(p=>[p.repId,p]));
    const prior=new Map(model.ruleDetails.map(r=>[key(r.repId,r.ruleId),r]));
    const seen=new Set();
    for(const obs of model.observations){
      const owner=owners.get(obs.repId);
      if(!owner || !obs.measured || obs.gap || obs.week!==week)continue;
      let history;
      for(const ev of obs.ruleEvidence||[]){
        const id=ev.ruleId, pair=key(obs.repId,id);
        if(select && !select.has(id) || typeof ev.pulled!=='boolean' || seen.has(pair))continue;
        seen.add(pair);
        if(!teams.has(owner.coach))teams.set(owner.coach,{coach:owner.coach,week,dates,groups:new Map(),roster:new Map()});
        const team=teams.get(owner.coach);
        if(!team.roster.has(obs.repId))team.roster.set(obs.repId,{id:obs.repId,key:'Rep'+(team.roster.size+1),
          name:owner.repName,coach:owner.coach,team:owner.team,history:[]});
        const person=team.roster.get(obs.repId);
        if(!team.groups.has(id))team.groups.set(id,{id,name:ev.ruleName,unit:ev.unit,
          goal:num(ev.goal)?(lower(ev.direction)?'At most ':'Goal ')+display(ev.goal,ev.unit):'',
          guidance:root.WeeklyReviewEmails?.guidanceContent(model.ruleGuidance?.[id])?.text||'',
          description:(ev.criteria||[]).join(' '),
          measured:0,flagged:0,longest:0,onTime:0,due:0,followOnTime:0,followDue:0,changes:[],improved:0,cleared:0,rows:[]});
        const group=team.groups.get(id);
        if(ev.order)group.order=ev.order;
        group.measured++;
        if(ev.pulled){person.flagged=true;group.flagged++;}
        history ||= model.history(obs.repId,obs.behaviorId);
        const data=series(history,ev,cutoff);
        if(data.points.length>1)team.hasHistory=true;
        assess(data,ev,group,person,dates,cutoff,prior.get(pair),settings);
      }
    }
    const reviews=[];
    for(const {groups,roster,...team} of teams.values()){
      const rules=[...groups.values()];
      const shown=new Set();
      for(const rule of rules){
        for(const row of rule.rows){shown.add(row.repId);rule.longest=Math.max(rule.longest,row.streak);}
        rule.rows.sort((a,b)=>a.priority-b.priority || b.streak-a.streak || a.repName.localeCompare(b.repName));
      }
      rules.sort((a,b)=>(a.rows[0]?.priority??10)-(b.rows[0]?.priority??10) || b.flagged-a.flagged || a.name.localeCompare(b.name));
      if(root.QScore?.tiers(rules))team.tiered=true;
      const people=[...roster.values()];
      reviews.push({...team,rules,measured:people.length,flagged:people.filter(p=>p.flagged).length,
        people:people.filter(p=>shown.has(p.id)).sort((a,b)=>a.name.localeCompare(b.name))});
    }
    return {week,cutoff,teams:reviews.sort((a,b)=>a.coach.localeCompare(b.coach))};
  }
  const api={build,forDisplay};
  root.WeeklyRuleReview=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);

