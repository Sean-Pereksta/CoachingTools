(() => {
  'use strict';
  const h=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const stat=(label,value,sub='',tone='')=>`<div class="cr-stat ${tone}"><small>${h(label)}</small><strong>${h(value)}</strong><small>${h(sub)}</small></div>`;
  const chip=(value,tone='')=>`<span class="cr-chip ${tone}">${h(value)}</span>`;
  const pct=n=>Number.isFinite(n)?(n*100).toFixed(1)+'%':'—';
  const score=n=>n.toFixed(1)+'%';
  const dates=(a,b)=>[a,b].map(v=>new Date(v+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})).join(' – ');
  const icon='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 8h5v13H3zM10 3h5v18h-5zM17 12h5v9h-5z"/></svg>';
  const severity=s=>s==='high'?'cr-red':s==='medium'?'cr-amber':'';
  let query='';

  // Keep the existing score calculation and all diagnostic tables. Only
  // materialize the detailed tables for coaches whose rows are expanded.
  function render(el,rows,ctx,tables){
    const D=CGData,lane=mode,metric=getKpiDef().key,start=D.day(ctx.sd),end=D.day(ctx.ed);
    const data=rows.map(r=>({...r,total:r.repSummaries.reduce((n,x)=>n+x.seg2plus,0),
      met:r.repSummaries.reduce((n,x)=>n+x.seg2plusCoached,0)}))
      .sort((a,b)=>Number(!!b.total)-Number(!!a.total)||b.originalScore-a.originalScore||a.teamName.localeCompare(b.teamName));
    const n=data.filter(r=>r.total).length;
    el.innerHTML=`<div class="cr">
      <header class="cr-head"><div><span class="cr-kicker">${icon} Historical streak coverage</span>
      <h2>Coach rankings</h2><p>${h(D.label(lane,metric))} · ${dates(start,end)} · ${n} of ${rows.length} teams with qualifying streaks</p>
      </div><label>Find a coach<input type="search" value="${h(query)}" placeholder="Coach name"></label></header>
      <p>Scores show how often a coach followed up on runs of two or more below-goal weeks. Coaching during the run or the next week counts within this reporting window.</p>
      <div class="cr-list"></div><p role="status" hidden>No coaches match this search.</p>
    </div>`;
    const list=el.querySelector('.cr-list');
    let rank=0;
    data.forEach((r,i)=>{
      if(!i || data[i-1].originalScore!==r.originalScore) rank=i+1;
      const row=document.createElement('article');
      row.className='cr-coach';
      row.dataset.teamRow=r.teamName;
      const tone=r.grade==='A'||r.grade==='B'?'cr-green':r.grade==='C'?'cr-amber':'cr-red';
      const open=teamReportExpanded.has(r.teamName);
      row.innerHTML=`<div class="cr-band">
        <div class="cr-name"><span class="cr-place">${r.total?'#'+rank:'—'}</span>
          <div><strong>${h(r.teamName)}</strong><small>${r.repSummaries.length} ${r.repSummaries.length===1?'rep':'reps'} with enough data</small></div></div>
        <div class="cr-coverage"><div>${r.total?chip('Grade '+r.grade,tone)+' <b>'+score(r.originalScore)+'</b>':chip('No qualifying streaks')}
          <small>${r.met} of ${r.total} ${r.total===1?'streak':'streaks'} coached</small></div>
          <div class="cr-track"><i style="width:${r.originalScore}%"></i></div></div>
        <button class="cr-break" aria-expanded="${open}">Score details ${open?'−':'+'}</button>
        <button class="cr-primary">Team summary →</button>
      </div><div class="cr-detail" hidden></div>`;
      const detail=row.querySelector('.cr-detail'),toggle=row.querySelector('.cr-break');
      function show(expanded){
        detail.hidden=!expanded;
        toggle.setAttribute('aria-expanded',String(expanded));
        toggle.textContent='Score details '+(expanded?'−':'+');
        if(!expanded||detail.hasChildNodes()) return;
        detail.innerHTML=`<div class="cr-stats">
          ${stat('Adjusted grade',r.total?r.adjustedGrade+' · '+score(r.adjustedScore):'—','Excludes scorecards and team meetings')}
          ${stat('Relative score drop',r.total?score(r.dropPct):'—',r.total?r.dropLabel:'No qualifying streaks')}
          ${stat('False comfort',r.falseComfort.label,'Indirect '+pct(r.indirectPct)+' · Direct '+pct(r.directPct))}
          ${stat('Corrective log',r.correctiveLog.label,r.neededAndAlreadyCorrectiveCount+' of '+r.needsCorrectiveCount+' covered · '+pct(r.correctiveCoveragePct))}
          ${stat('Coaching conversion',r.conversion.label,'Average trend · Direct '+fmtPp(r.conversion.directTrend)+' ('+r.conversion.directN+') · Indirect '+fmtPp(r.conversion.indirectTrend)+' ('+r.conversion.indirectN+')')}
          ${stat('Overall standing',r.overallStandingLabel,r.overallStandingSummary)}
        </div><h3>Representative follow-up</h3><div class="cr-scroll" tabindex="0" role="region" aria-label="Corrective review">${tables(r)}</div>`;
        detail.querySelectorAll('[data-rep]').forEach(b=>b.onclick=()=>CG.details({team:r.teamName,lane,metric,rep:b.dataset.rep,start,end,asOf:D.day(new Date())}));
      }
      show(open);
      toggle.onclick=()=>{
        if(detail.hidden) teamReportExpanded.add(r.teamName);
        else teamReportExpanded.delete(r.teamName);
        show(detail.hidden);
      };
      row.querySelector('.cr-primary').onclick=()=>{
        const asOf=[end,D.day(new Date())].sort()[0];
        CG.go('health',{dScope:{lane,team:r.teamName,metric,asOf,week:D.sun(D.add(asOf,-6))},
          summaryRange:{start,end,metric},summaryFilter:'timeline',focusSummary:true});
      };
      list.append(row);
    });
    const input=el.querySelector('input');
    input.oninput=()=>{
      query=input.value;
      let matches=0;
      for(const r of list.children){
        r.hidden=!r.dataset.teamRow.toLowerCase().includes(query.trim().toLowerCase());
        if(!r.hidden) matches++;
      }
      el.querySelector('[role=status]').hidden=matches>0;
    };
    input.oninput();
  }

  // Supply dated team evidence to the same streak and advisory calculations
  // as Timelines, without swapping its team, lane, dates or filter state.
  function summaryRows({team,lane,metric,start,end},goal,preset){
    const D=CGData,days=D.weeks(start,end),keys=days.map(D.weekKey);
    const weekIdx=new Map(keys.map((k,i)=>[k,i]));
    const out=[];
    for(const rep of D.reps(lane,team,start,end)){
      const scoped=new Map(),all=[],visible=[],hits=[];
      days.forEach((w,i)=>{
        const a=w<start?start:w,b=D.add(w,6)<end?D.add(w,6):end;
        const ev=D.evidence(lane,team,rep,w);
        const inRange=r=>{const d=D.day(r.date);return d>=a&&d<=b;};
        const rows=ev.coaching.filter(inRange),coaching=rows.filter(r=>preset?coachingMatchesFocus(r,preset):coachingPassesFilters(r));
        const checklist=ev.checklist.filter(r=>inRange(r)&&(preset?checklistMatchesFocus(r,preset):checklistCriteriaForItem(r).length)).map(r=>({...r,_weekIdx:i}));
        all.push(...rows); visible.push(...coaching); hits.push(...checklist);
        scoped.set(keys[i],{rate:D.period(lane,team,metric,a,b,rep).rate??NaN,coaching,checklist});
      });
      const s=computeRepSummary(rep,keys,goal,'',0,null,null,metric,null,scoped);
      if(!s.withDataN) continue;
      s.latestCoachingLabel=latestCoachingLabel(visible);
      s.advisory=buildCoachingAdvisory(s,keys,visible,all,hits,{goalFrac:goal,recentWindow:RECENT_COACHING_WEEKS,weekIdx});
      out.push(s);
    }
    return out.sort(compareSummaryPriority);
  }

  function mount(el,scope,p){
    el.querySelector('#crSummary')?.remove();
    const node=document.createElement('section');
    node.id='crSummary';
    node.className='cr d-card';
    node.tabIndex=-1;
    el.append(node);
    const D=CGData,{lane,team,asOf}=scope;
    const key=JSON.stringify([lane,team,scope.metric,scope.week,asOf]);
    if(p.summaryScope&&p.summaryScope!==key){
      delete p.summaryRange;
      delete p.summaryFilter;
      delete p.openAdvisories;
    }
    p.summaryScope=key;
    function paint(){
      const range=p.summaryRange;
      const metric=range?.metric||scope.metric;
      const week=scope.week||D.sun(D.add(asOf,-6));
      const span=p.summaryWeeks||8;
      const start=range?.start||D.add(week,-7*(span-1)),end=range?.end||D.add(week,6);
      const ctx={lane,team,metric,start,end,asOf},goal=D.goal(lane,metric);
      const focus=Object.values(PRESET_DEFS).find(x=>x.kpi===metric);
      const preset=p.summaryFilter==='timeline'?null:focus;
      node.innerHTML=`<header class="cr-head"><div><span class="cr-kicker">Coaching priorities · ${h(team||'All teams')}</span>
        <h2>Team summary</h2><p>${h(D.label(lane,metric))} · ${dates(start,end)} · Goal ${pct(goal)}</p></div>
        <div class="cr-choices">${focus?'<label>Count matching records<select data-summary-filter><option value="focus">Quick Focus</option><option value="timeline">Timelines filters</option></select></label>':''}
        <label>Summary period<select data-summary-period>${range?'<option value="rankings">Coach Rankings dates</option>':''}
        ${[4,8,13,26].map(n=>'<option value="'+n+'" '+(!range&&span===n?'selected':'')+'>Last '+n+' weeks</option>').join('')}</select></label></div></header>`;
      const filter=node.querySelector('[data-summary-filter]');
      if(filter){
        filter.value=preset?'focus':'timeline';
        filter.onchange=e=>{
          p.summaryFilter=e.target.value;
          paint();
          node.querySelector('[data-summary-filter]').focus({preventScroll:true});
        };
      }
      node.querySelector('[data-summary-period]').onchange=e=>{
        p.summaryWeeks=+e.target.value;
        delete p.summaryRange;
        paint();
        node.querySelector('[data-summary-period]').focus({preventScroll:true});
      };
      if(!team){
        node.insertAdjacentHTML('beforeend','<p>Select a coach above to see individual follow-up priorities.</p>');
        return;
      }
      const rows=summaryRows(ctx,goal,preset);
      if(!rows.length){
        node.insertAdjacentHTML('beforeend','<p>No measured representatives in this reporting period.</p>');
        return;
      }
      const count=f=>rows.filter(r=>f(r.advisory)).length;
      const totals=rows.map(r=>r.coachTotal);
      const low=Math.max(0,Math.floor(quantile(totals,.25)));
      node.insertAdjacentHTML('beforeend',`
        <div class="cr-stats">
          ${stat('High concern',count(a=>a.severity==='high'),'of '+rows.length+' measured reps','cr-red')}
          ${stat('Medium concern',count(a=>a.severity==='medium'),'Review coaching mix','cr-amber')}
          ${stat('High or medium 1:1 need',count(a=>['High','Medium'].includes(a.oneToOneNeed)),'Prioritize these conversations','cr-blue')}
          ${stat('Checklist follow-up',count(a=>a.checklistHitsWithoutNearbyMeaningfulCoaching>0),'Reps with a gap in nearby 1:1 coaching','cr-purple')}
        </div>
        <details class="cr-method"><summary>Coaching mix, filters and scoring</summary>
          <p>Coaching filter · ${h(preset?preset.coachingTerms.join(', '):coachingFilterLabel())}. Checklist filter · ${h(preset?preset.checklistTerms.join(', '):checklistFilterLabel())}. Priority also considers unfiltered coaching to distinguish direct sessions from scorecards and team meetings.</p>
          <p>Reps appear in order of 1:1 need, concern and urgency. Average KPI gives every measured week equal weight. Trend estimates movement across the period. Coachings per corrective shows the coaching count when there are no matching checklist hits. Ratios above five are amber and above seven are red.</p>
          <div class="cr-stats">
            ${stat('Direct coaching gaps',count(a=>a.needsDirectOneToOne),'Includes reps with no recent direct sessions, even at goal')}
            ${stat('Average coachings per rep',mean(totals).toFixed(1),'Lower quartile at '+low+' or fewer')}
            ${stat('Mostly indirect',count(a=>a.mostlyWeakOverall||a.mostlyWeakRecent),'Overall or recent mix')}
            ${stat('Indirect only',count(a=>a.onlyWeakRecent),'Recent coaching')}
            ${stat('At least 70% fewer',count(a=>a.coachingLossPct>=.7),'After excluding indirect coaching')}
          </div>
        </details><div class="cr-list"></div>`);
      const list=node.querySelector('.cr-list');
      rows.forEach((s,i)=>{
        const a=s.advisory,flag=classifyRep(s,low,goal,goal);
        const ratio=s.correctiveTotal?s.coachPerCorrective.toFixed(2):String(s.coachTotal);
        const row=document.createElement('article');
        row.className='cr-person';
        row.innerHTML=`<div class="cr-person-line">
          <div><button class="cr-rep">${h(s.repName)} →</button><small>Priority ${i+1} · ${s.coachTotal} coachings</small></div>
          <div>${chip(a.oneToOneNeed+' · 1:1 need',severity(a.severity))}<small>${h(a.concernText)}</small></div>
          <div><strong>${pct(s.avgKpi)}</strong><small>Weekly average · ${s.withDataN} weeks</small></div>
          <div><strong class="${trendClass(s.trendTotal)}">${h(fmtPp(s.trendTotal).replace('pp',' pp'))}</strong><small>Trend</small></div>
          <div><small>Next step</small>${h(a.nextStep)}</div>
        </div>
        <details><summary>Coaching, correctives and reasoning</summary>
          <div class="cr-stats">
            ${stat('Latest matching coaching',s.latestCoachingLabel,flag.label==='-'?'':flag.label)}
            ${stat('Correctives',s.correctiveTotal,'Matching checklist hits')}
            ${stat('Coachings per corrective',ratio,'',+ratio>7?'cr-red':+ratio>5?'cr-amber':'')}
            ${stat('Recent coaching mix',fmtPct0(a.oneToOneMix?.coachingPct||0)+' direct',fmtPct0(a.oneToOneMix?.scorecardPct||0)+' scorecard · '+fmtPct0(a.oneToOneMix?.teamMeetingPct||0)+' team meeting')}
          </div>
          <ul>${(a.reasonLines||[]).map(line=>'<li>'+h(line)+'</li>').join('')}</ul>
        </details>`;
        row.querySelector('button').onclick=()=>CG.details({...ctx,rep:s.repName});
        const details=row.querySelector('details');
        details.open=(p.openAdvisories||[]).includes(s.repName);
        details.ontoggle=()=>{
          if(!row.isConnected)return;
          const open=new Set(p.openAdvisories||[]);
          if(details.open)open.add(s.repName);else open.delete(s.repName);
          p.openAdvisories=[...open];
        };
        list.append(row);
      });
    }
    paint();
    if(p.focusSummary){
      delete p.focusSummary;
      requestAnimationFrame(()=>{if(node.isConnected){node.focus({preventScroll:true});node.scrollIntoView({block:'start'});}});
    }
  }
  window.CGRankings={mount,render};
})();
