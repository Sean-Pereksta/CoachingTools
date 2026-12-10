(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const menu = [
    ['timelines','Timelines','Review red weeks, follow-up and team impact.','timelines'],
    ['overview','Coach Dashboard','Track weekly changes and coaching results.','coach'],
    ['employee','Employee View','Present or print an individual performance report.','employee'],
    ['analysis','Analysis','Explore trends, test lists and export findings.','analysis']
  ];
  const dashboard = {overview:'Overview',health:'Team health',roster:'Roster',opportunities:'Opportunities',rankings:'Coach rankings',impact:'Impact & scenarios'};
  const paths={
    overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    health:'M2 12h5l3-8 4 16 3-8h5',
    roster:'M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M17 4a4 4 0 0 1 0 7 M18 14q4 1 4 6',
    opportunities:'M21 12a9 9 0 1 1-9-9 M17 12a5 5 0 1 1-5-5 M12 12l9-9 M17 3h4v4',
    rankings:'M7 3h10v6a5 5 0 0 1-10 0z M7 5H3q0 7 5 7 M17 5h4q0 7-5 7 M12 14v6 M7 21h10',
    impact:'M4 4v16h17 M8 16v-4 M13 16V6 M18 16V9',
    effectiveness:'M2 16h5l4-9 4 11 3-7h4 M12 2v2 M12 20v2'
  };
  const icon=key=>paths[key]?`<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`:'';
  const native = {timelines:'individual',rankings:'team',analysis:'analysis',list:'list'};
  const titles = {...dashboard,home:'Coaching Gaps',timelines:'Timelines',analysis:'Analysis',list:'List Analysis',employee:'Employee View',details:'Rep Details'};
  const shell = document.createElement('div');
  shell.id = 'cgShell';
  shell.innerHTML = `
    <nav id="cgNav" aria-label="Coaching Gaps">
      <button id="cgBack" type="button">← Back</button>
      <button data-page="home" type="button">Main menu</button>
      <strong id="cgTitle" tabindex="-1"></strong>
      <span id="cgStatus" role="status"></span>
    </nav>
    <section id="cgHome" aria-labelledby="cgHeading">
      <div class="cgWelcome"><span>MYONE &nbsp; / &nbsp; COACHING</span><h1 id="cgHeading" tabindex="-1">Coaching Gaps</h1></div>
      <div class="cgTiles">${menu.map(([page,title,summary,art])=>`
        <button type="button" data-page="${page}">
          <img src="../assets/coaching/${art}.webp" alt="">
          <span><strong>${title}</strong><small>${summary}</small></span>
          <b aria-hidden="true">→</b>
        </button>`).join('')}</div>
      <p id="cgLoad" role="status">Opening shared reports…</p>
    </section>
    <nav id="cgTabs" aria-label="Sections"></nav>
    <div id="cgContent"></div>
    <div id="cgImpact">
      <div class="cgScenario">
        <button type="button" id="cgUseScope">Use dashboard selection</button>
        <span id="cgScenarioHint" role="status">Scenarios retain their own filters and exclusions. Rep Details uses the full team.</span>
      </div>
    </div>`;
  document.body.prepend(shell);
  const content = $('cgContent');
  const scope = {};
  const history = [];
  const saved = new Map();
  let current, frame, pending, ready = false;
  const has = (obj,key) => Object.prototype.hasOwnProperty.call(obj,key);
  function timelineAsOf(){
    const today=CGData.day(new Date()), end=els.endDate.value;
    if(!end || end>=today) return today;
    return CGData.sun(end)===end ? [today,CGData.add(end,6)].sort()[0] : end;
  }
  function snapshot(){
    if (!current) return;
    current.scope = {...scope};
    current.focus = content.contains(document.activeElement) ? null : document.activeElement;
    current.scroll = [[window,scrollX,scrollY]];
    for (const el of document.querySelectorAll('#mainWrap, #mainWrap [class*="croll"], #mainWrap [class*="rap"], #repList, #topPanel, .modalOverlay.show .modalBody')) {
      if (el.scrollLeft || el.scrollTop) current.scroll.push([el,el.scrollLeft,el.scrollTop]);
    }
    current.modals = Array.from(document.querySelectorAll('.modalOverlay.show'));
    for (const modal of current.modals) {
      modal.classList.remove('show');
      modal.setAttribute('aria-hidden','true');
    }
  }
  function go(page,params){
    if(page==='effectiveness'){
      const session={...scope,...params};
      return go('roster',{dScope:{...scope,...params},session,reveal:true});
    }
    if(!has(titles,page)) page='home';
    snapshot();
    if(page==='home') history.length=0;
    else if(current) history.push(current);
    if(history.length>60) history.shift();
    if(current?.page==='timelines'){
      Object.assign(scope,{team:selectedTeam||'',lane:mode,metric:getKpiDef()?.key,asOf:timelineAsOf()});
    }
    const state = params || (['details','employee'].includes(page) ? {} : structuredClone(saved.get(page)||{}));
    if(params?.lane && ['overview','opportunities','health','roster'].includes(page)){
      state.dScope={lane:params.lane,team:params.team,metric:params.metric,asOf:params.asOf};
    }
    saved.set(page,state);
    current={page,params:state};
    paint(true);
  }
  function back(){
    if(!history.length) return go('home');
    snapshot();
    current=history.pop();
    for(const k of Object.keys(scope)) delete scope[k];
    Object.assign(scope,current.scope);
    paint(true);
    for(const modal of current.modals||[]){
      modal.classList.add('show');
      modal.setAttribute('aria-hidden','false');
    }
    const restoring=current;
    requestAnimationFrame(()=>{
      if(current!==restoring) return;
      if(current.focus?.isConnected) current.focus.focus({preventScroll:true});
      for(const [el,x,y] of current.scroll||[]) el.scrollTo(x,y);
    });
  }
  function paint(navigate=false){
    const {page,params}=current;
    const legacy=has(native,page);
    const tabs=has(dashboard,page)?dashboard:page==='analysis'||page==='list'?{analysis:'Analysis',list:'List Analysis'}:{};
    document.body.dataset.cgPage=page;
    document.body.dataset.cgSection=page==='employee'?'employee':
      page==='analysis'||page==='list'?'analysis':
      page==='timelines'?'timelines':page==='details'?
        (history.at(-1)?.section||'overview'):page==='home'?'home':'overview';
    current.section=document.body.dataset.cgSection;
    document.body.classList.toggle('cgNative',legacy);
    $('cgHome').hidden=page!=='home';
    $('cgNav').hidden=page==='home';
    $('cgTitle').textContent=has(dashboard,page)?'Coach Dashboard':titles[page];
    $('cgTabs').hidden=!Object.keys(tabs).length;
    $('cgTabs').innerHTML=Object.entries(tabs).map(([key,label])=>`<button type="button" data-page="${key}" ${page===key?'aria-current="page"':''}>${icon(key)}${label}</button>`).join('');
    content.hidden=legacy||page==='home'||page==='impact';
    $('cgImpact').hidden=page!=='impact';
    if(navigate){
      content.replaceChildren();
      (page==='home'?$('cgHeading'):$('cgTitle')).focus({preventScroll:true});
      window.scrollTo(0,0);
    }
    $('cgStatus').textContent=ready?'':'Opening shared reports…';
    if(!ready||page==='home') return;
    if(page==='rankings') document.body.dataset.cgMetric=getKpiDef()?.key||'consumerRate';
    if(legacy){
      if(reportView!==native[page]) setReportView(native[page]);
      else if(page==='timelines') CGDetails.timeline();
    }else if(page==='impact'){
      if(!frame){
        frame=document.createElement('iframe');
        frame.title='Weekly Changes, KPI Impact and scenarios';
        frame.src='kpi-impact-galactic.html?embedded=1';
        $('cgImpact').append(frame);
      }
    }else if(page==='employee') CGEmployee.render(content,params);
    else if(page==='details') CGDetails.render(content,page,params);
    else CGDashboard.render(content,page,params);
  }
  function updated(){
    if(!coachingGapsReady) return;
    cancelAnimationFrame(pending);
    pending=requestAnimationFrame(()=>{
      $('cgLoad').textContent=(allRows.length||sharedDockData.weeklyReferral||sharedDockData.weeklyRetail)?'':'Open Timelines to check sources, or load weekly reports in Data Manager.';
      if(!ready){
        ready=true;
        Object.assign(scope,{lane:mode,team:selectedTeam||'',metric:getKpiDef()?.key,asOf:CGData.day(new Date())});
        paint();
      }else if(current.page==='timelines') CGDetails.timeline();
      else if(!has(native,current.page)) paint();
    });
  }
  const events=new EventTarget();
  window.CG={scope,go,back,icon,refresh:()=>paint(),updated,events,
    get page(){return current?.page;},
    goal:key=>CGData.goal('retail',key+'Rate'),
    hasGoal:key=>kpiGoalOverrides.has(key+'Rate'),
    setGoal(key,rate){
      if(!['consumer','commercial','insurance','wiper'].includes(key)) return;
      if(rate===null) kpiGoalOverrides.delete(key+'Rate');
      else kpiGoalOverrides.set(key+'Rate',rate*100);
      applyGoalForCurrentKpi();
      savePrefs();
      render();
    },
    peek:type=>sharedDockData[type]||null,
    sourceChanged(){window.CGData?.invalidate?.();events.dispatchEvent(new Event('change'));},
    details:p=>go('details',{...scope,...p}),effect:p=>go('effectiveness',{...scope,...p})};
  $('cgBack').onclick=back;
  $('cgUseScope').onclick=()=>{
    const hint=$('cgScenarioHint');
    try{
      const tool=frame.contentWindow.document.getElementById('kpiFrame').contentWindow;
      hint.textContent=tool.applyDashboardSelection(scope);
    }catch{
      hint.textContent='Wait for scenarios to load, then try again or use the selectors below.';
    }
  };
  shell.addEventListener('click',e=>{
    const b=e.target.closest('#cgShell [data-page]');
    if(!b||content.contains(b)) return;
    go(b.dataset.page);
  });
  const routes={individual:'timelines',team:'rankings',dashboard:'overview',weekly:'health',effectiveness:'roster','kpi-impact':'impact'};
  const view=new URLSearchParams(location.search).get('view')||location.hash.slice(1);
  go('home');
  if(view&&view!=='home') go(has(routes,view)?routes[view]:view);
  updated();
})();
