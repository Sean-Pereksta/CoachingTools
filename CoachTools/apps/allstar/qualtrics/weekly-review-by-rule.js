/* Weekly by rule reads the existing resolved weekly evidence, never a separate archive. */
(function(root) {
  'use strict';
  const classifier=root.WeeklyClassification || (typeof require==='function' && require('./weekly-review-classification.js'));
  const shift=(date,n)=>new Date(Date.parse(date)+86400000*n).toISOString().slice(0,10);
  const shortDate=d=>d ? new Date(d+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'}) : '';
  const num=n=>typeof n==='number' && Number.isFinite(n);
  const rate=u=>/^(%|percent|percentage)$/i.test(u);
  const display=(v,u)=>num(v) ? String(Math.round(v*10)/10)+(rate(u)?'%':'') : '—';
  const lower=d=>/^(lower|lower is better|lower-is-better|lowerIsBetter|low|down|at most|atMost|less|<=|<|decrease)$/i.test(d);
  const compatible=(a,b)=>!a.ruleVersion || !b.ruleVersion || a.ruleVersion===b.ruleVersion;
  const sameScale=(a,b)=>a.unit===b.unit && lower(a.direction)===lower(b.direction) &&
    (!a.valueHeader || !b.valueHeader || a.valueHeader===b.valueHeader);
  const verified=r=>r.coachingVerifiable!==false && r.historyAvailable===true && r.canVerify===true && r.detailsAvailable!==false;
  const key=(...items)=>JSON.stringify(items);

  // Keep evidence for aliases independent even when the underlying behavior is shared.
  function series(history,current,until){
    const points=[],events=[],unknown=[],excluded=new Set();
    for(const {week,observation:o,events:entries} of history){
      const row=o?.ruleEvidence?.find(r=>r.ruleId===current.ruleId);
      if(row && !o.legacy && typeof row.pulled==='boolean' && compatible(row,current) && sameScale(row,current)){
        points.push({...row,week,coach:o.coach,team:o.team,checkDays:o.checkDays});
      }else if(row&&!o.legacy)excluded.add(week);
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
    return {points,excluded,events:events.sort((a,b)=>a.date.localeCompare(b.date)),unknown};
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

  // Only fill empty historical boxes. Keep stored numbers, deadlines and
  // coaching markers intact, including when opening an older saved edition.
  function fillDays(days,dates,person,rule,lookup){
    if(!lookup)return days;
    const owner={repId:person.id,repName:person.name};
    const header=s=>String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
    return days.map((point,i)=>{
      if(i>=dates.length-1 || point.value!=='—')return point;
      const saved=lookup(owner,rule.ruleId,dates[i]);
      if(!saved||!num(saved.result))return point;
      if(saved.unit && rule.unit && saved.unit!==rule.unit && !(rate(saved.unit)&&rate(rule.unit)))return point;
      if(saved.valueHeader&&(rule.valueHeader||saved.linkedKpi)&&header(saved.valueHeader)!==header(rule.valueHeader))return point;
      const revised=!compatible(saved,rule) || (saved.direction&&rule.direction&&lower(saved.direction)!==lower(rule.direction));
      return {...point,value:display(saved.result,saved.unit||rule.unit),
        flag:revised?null:saved.pulled??null,sourceWeek:saved.date!==dates[i]?saved.date:'',
        historical:!!revised || saved.pulled==null};
    });
  }

  // Saved reviews contain the original action text in both views. Refresh only
  // the display copy, without reassessing the saved week against newer records.
  function forDisplay(review,lookup,observations=[]){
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
    const current=new Map();
    if(lookup)for(const obs of observations)for(const rule of obs.ruleEvidence||[])
      current.set(key(obs.repId,rule.ruleId),rule);
    return {...review,teams:review.teams.map(team=>{
      const rules=team.rules.map(rule=>({...rule,rows:rule.rows.map(update)}));
      const people=team.people.map(person=>({...person,history:person.history.map(entry=>{
        const h=update(entry);
        if(!lookup||!h.days)return h;
        const rule=current.get(key(person.id,h.id))||{ruleId:h.id,unit:rules.find(r=>r.id===h.id)?.unit};
        return {...h,days:fillDays(h.days,team.dates,person,rule,lookup)};
      })}));
      const hasHistory=team.hasHistory||people.some(p=>p.history.some(h=>h.days?.slice(0,-1).some(d=>d.value!=='—')));
      return {...team,rules,people,hasHistory};
    })};
  }
  function assess({points,events,unknown,excluded},current,group,person,dates,cutoff,prior,settings,context,lookup){
    const week=dates.at(-1), firstWeek=dates[0];
    const flags=runs(points), lastRun=flags.at(-1)||[];
    const active=current.pulled ? lastRun : [];
    const recentStart=current.lookbackStart || shift(week,-(current.lookbackDays??21));
    const support=events.filter(e=>e.type==='coaching');
    const conversations=support.filter(e=>!e.checklist);
    const latest=conversations.at(-1);
    const uncertain=(r,from,to)=>!verified(r)||unknown.some(d=>d>=from && d<=to);
    const byDate=new Map(points.map(p=>[p.week,p]));
    const dueDates=new Set();
    let pending='', firstDue='', matched=[], responseUnknown=uncertain(current,recentStart,cutoff);
    for(const run of flags){
      const start=run[0], end=run.at(-1);
      if(end.week<firstWeek && shift(end.week,7)<firstWeek)continue;
      const startDate=start.week;
      // A matching conversation preceding the first flag still establishes recent support.
      const since=start.lookbackStart || shift(startDate,-(start.lookbackDays??21));
      const through=end.week===week ? cutoff : end.week;
      const valid=conversations.filter(e=>e.date>=since && e.date<=through);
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
        responseUnknown=uncertain(current,since,cutoff);
        const last=contacts.at(-1);
        if(last){
          if(last.type==='coaching' || last.nextCheck)pending=followDue(last,days);
        }
      }
    }

    // Each measured rep contributes at most once per rule. Skip the session week,
    // which may mix calls from both sides. Do not substitute a different KPI.
    const session=conversations.filter(e=>e.date>=shift(firstWeek,-6)).at(-1);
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
    const seriesDays=dates.map(date=>{
      const p=byDate.get(date);
      const entries=events.filter(e=>e.date<=date && e.date>shift(date,-7));
      return {value:p?display(p.result,p.unit):'—',flag:p?.pulled??null,due:dueDates.has(date),
        events:entries.map(e=>(e.checklist?'Checklist':e.type==='followup'?'Follow-up':'Coaching')+' '+shortDate(e.date))};
    });
    const record={id:group.id,name:group.name,goal:group.goal,days:fillDays(seriesDays,dates,person,current,lookup),prior:prior?.priorConcernCount||0};
    person.history.push(record);
    if(!current.pulled && (!lastRun.length || (!recovered && !latest)))return;
    // A conversation can still explain a later recovery after the recent window.
    // Keep the Vitals coverage decision tied to this rule's current lookback.
    const recent=latest?.date>=recentStart?latest:null;
    const horizon=shift(week,-7*Math.max(context.config.chronicWindow,context.config.success+1,context.config.postWeeks+1));
    const inEpisode=latest && (matched.length || recent || latest.date>=horizon &&
      points.some(p=>p.pulled&&p.week<latest.date&&p.week>=horizon));
    const sessions=inEpisode?conversations.filter(e=>e.date>=horizon || (matched.length&&e.date>=matched[0].date) || e.date>=recentStart):[];
    const sessionDates=[...new Set(sessions.map(e=>e.date))];
    const priorWeeks=(prior?.priorConcernWeeks||[]).filter(d=>!excluded.has(d)&&!byDate.has(d));
    if(!pending && recent && !events.some(e=>!e.checklist&&e.date>recent.date))
      pending=followDue(recent,points.at(-1).checkDays??settings.teams?.[person.team]?.checkDays??settings.checkDays??7);
    const decision=classifier.classify({points,priorWeeks,dates:sessionDates,sign,cutoff,firstDue,pending,unknown:responseUnknown,...context});
    if(!current.pulled && !recovered && !decision.milestone)return;
    const last=sessions.at(-1);
    const before=last?decision.baseline:byDate.get(shift(week,-7))?.result;
    const displayNow=num(current.result) ? display(current.result,current.unit) : current.pulled?'Flagged':'Cleared';
    const trend=(num(before)&&num(current.result)?display(before,current.unit)+' → ':'')+displayNow;
    const count=prior?.priorConcernCount || 0;
    const row={...(root.QScore?root.QScore.bucketInfo(current,recent):{}),repName:person.name,repId:person.id,key:person.key,streak:active.length,trend,
      prior:count,delta,sessionCount:sessionDates.length,recovered:!current.pulled,
      span:decision.title==='Sustained Success'?context.config.success+' clear weeks':recovered?lastRun.length+'-week run ended':
        decision.milestone?'At goal':
        active.length>1?active.length+' weeks in a row':count?count+' prior flagged '+(count===1?'week':'weeks'):points.length===1?'First report':'First week',
      coaching:last ? (sessionDates.length>1?sessionDates.length+' sessions · Last ':recent?'Coached ':'Last coached ')+shortDate(last.date) :
        responseUnknown?'Check source':support.at(-1)?.checklist?'Checklist only':'No matching coaching',
      ...decision};
    if(current.pulled&&!responseUnknown){
      if(row.followUpDate)row.deadline=(row.followUpDate<shift(week,-6)?'Follow-up overdue since ':
        row.followUpDate<=week?followTitle+' · ':'Follow-up due ')+shortDate(row.followUpDate);
      else if(firstDue&&!last){
        row.deadline=coachingTitle(firstDue===week,shortDate(firstDue));
        row.detail+=' '+row.deadline+'.';
      }
    }
    if(active.length===1){
      const older=flags.slice(0,-1).filter(run=>run.length>=2&&run.at(-1).week<firstWeek).at(-1);
      if(older)row.detail+=' Previous '+older.length+'-week run ended '+shortDate(older.at(-1).week)+'.';
    }
    const extra=current.conditionResults?.find(c=>c.matched===true);
    if(current.pulled && (extra||metGoal))row.detail+=' '+(extra?extra.header+' is '+display(extra.result,extra.unit)+' vs. '+display(extra.goal,extra.unit)+'.':
      'The main measure met goal. Another condition still flags.');
    const classification={followUpDate:row.followUpDate,title:row.title,tags:row.tags,detail:row.detail,tone:row.tone,trend,coaching:row.coaching};
    if(prior)prior.classification=classification;
    Object.assign(record,classification,{span:row.span});
    group.rows.push(row);
  }

  function build(model,{ids,settings={}}={}){
    const {week,cutoff}=model;
    const dates=Array.from({length:10},(_,i)=>shift(week,7*(i-9)));
    const select=ids ? new Set(ids) : null, lookup=model.scoreHistory?.();
    const teams=new Map(), owners=new Map(model.queue.map(p=>[p.repId,p]));
    const prior=new Map(model.ruleDetails.map(r=>[key(r.repId,r.ruleId),r]));
    const seen=new Set(), peerContext=classifier.peers(model,owners,select,settings.classification);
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
        if(!team.groups.has(id))team.groups.set(id,{id,name:ev.ruleName,unit:ev.unit,scoreDescriptor:ev.scoreDescriptor,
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
        assess(data,ev,group,person,dates,cutoff,prior.get(pair),settings,peerContext(person,ev),lookup);
        if(person.history.at(-1).days.slice(0,-1).some(day=>day.value!=='—'))team.hasHistory=true;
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

