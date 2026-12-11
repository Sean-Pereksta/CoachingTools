/* Coaching Gaps • weekly evidence and event-centered comparisons.
 * All scope dates are local calendar dates in YYYY-MM-DD form. Calculations
 * belong to CGData, including source assignment and the exclusion denominator.
 */
(() => {
  'use strict';
  const h = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const finite = Number.isFinite;
  const number = n => finite(n) ? n.toLocaleString('en-US',{maximumFractionDigits:2}) : '—';
  const rate = (n,digits=1) => finite(n) ? (n*100).toFixed(digits)+'%' : 'Unavailable';
  // Keep the sign and color consistent with the displayed precision.
  const points = n => finite(n) ? Number((n*100).toFixed(2)) : null;
  const signed = n => {
    const v=points(n);
    return v===null?'Unavailable':(v>0?'+':'')+v.toFixed(2)+' pp';
  };
  const tone = n => points(n)>0?'cd-pos':points(n)<0?'cd-neg':'';
  const date = (d,year=true) => d ? new Date(d+'T12:00:00').toLocaleDateString('en-US',
    {month:'short',day:'numeric',year:year?'numeric':undefined}) : '—';
  const range = (a,b) => date(a,a?.slice(0,4)!==b?.slice(0,4))+' – '+date(b);
  const count = (r,metric) => r?.d>0 ? metric==='callQuality'
    ? number(r.d)+(r.d===1?' monitor':' monitors')
    : number(r.n)+' / '+number(r.d) : 'No volume';
  const options = (entries,current) => entries.map(([v,t])=>
    `<option value="${h(v)}"${v===current?' selected':''}>${h(t)}</option>`).join('');
  const type = e => e.types?.join(' · ') || 'Documented coaching';
  const measure = (label,value,note,cls='') => `<div class="cd-measure ${cls}"><span>${h(label)}</span><strong>${h(value)}</strong><small>${h(note)}</small></div>`;
  const today = () => CGData.day(new Date());
  const inWeek = (p,w) => [w>p.start?w:p.start, CGData.add(w,6)<p.end?CGData.add(w,6):p.end];
  const period = (p,a=p.start,b=p.end) => CGData.period(p.lane,p.team,p.metric,a,b,p.rep);
  const weekDate = key => /^\d{4}-W/.test(key) ? reportWeekStart(key)?.toISOString().slice(0,10) : key;
  const metricList = p => [...new Set([...CGData.metrics(p.lane),...KPI_DEFS[p.lane].map(d=>d.key)])]
    .map(m=>[m,CGData.label(p.lane,m) || m]);
  const base = p => Object.fromEntries(['lane','team','metric','asOf','rep','start','end','week','eventId'].map(k=>[k,p[k]]));
  const noRows = '<p class="cd-hint">No records in the loaded sources for this selection.</p>';
  const pref = 'myone2.gaps.showTeamImpact';
  let showImpact=true;
  try { showImpact=localStorage.getItem(pref)!=='0'; } catch (_) {}

  function fromTimeline(rep) {
    const {sd,ed}=getSelectedWindow();
    return {lane:mode,team:selectedTeam,metric:getKpiDef()?.key,rep,
      start:CGData.day(sd),end:CGData.day(ed),asOf:today(),filter:'timeline'};
  }

  function impactButton(p,week,value) {
    const pct=finite(value)?Math.min(46,Math.abs(value)*920):0;
    const title=`${p.rep} · ${CGData.label(p.lane,p.metric)} · ${date(week)} · ${signed(value)} team impact. Open week evidence.`;
    return `<button type="button" class="cd-mark ${tone(value)}" data-cd-week="${h(week)}" data-cd-metric="${h(p.metric)}"
      title="${h(title)}" aria-label="${h(title)}"><i aria-hidden="true">${finite(value)?
        `<b style="width:${pct}%;left:${value<0?50-pct:50}%"></b>`:''}</i>${finite(value)?signed(value):'—'}</button>`;
  }

  // Enhance existing rows without replacing them, their listeners or scroll positions.
  function timeline() {
    const list=els.repList;
    if (!list || !window.CGData) return;
    let toggle=document.getElementById('cdImpactToggle');
    if (!toggle) {
      toggle=document.createElement('label');
      toggle.id='cdImpactToggle';
      toggle.innerHTML='<input type="checkbox"> Show team impact <small>Each strip centers on zero and caps at ±5 pp. Select a week for counts and records.</small>';
      list.before(toggle);
      toggle.firstChild.checked=showImpact;
      toggle.firstChild.addEventListener('change',()=>{
        showImpact=toggle.firstChild.checked;
        try { localStorage.setItem(pref,showImpact?'1':'0'); } catch (_) {}
        timeline();
      });
      list.addEventListener('click',e=>{
        const btn=e.target.closest('[data-cd-metric]');
        const row=btn?.closest('[data-timeline-rep]');
        if (row) CG.details({...fromTimeline(row.dataset.timelineRep),metric:btn.dataset.cdMetric,week:btn.dataset.cdWeek});
      });
    }
    const rows=list.querySelectorAll('[data-timeline-rep]');
    toggle.hidden=!rows.length;
    if (!rows.length) return;
    const weeks=getSelectedWindow().weeks.map(weekDate);
    const metrics=[getKpiDef()?.key,getSecondaryKpiKey()];
    for (const row of rows) {
      row.querySelectorAll('.cd-badge,.cd-strip').forEach(node=>node.remove());
      row.querySelectorAll('.timelineRow .scoreline').forEach((line,i)=>{
        const p={...fromTimeline(row.dataset.timelineRep),metric:metrics[i]};
        if (!p.metric || !p.start || !p.end) return;
        const v=period(p).impact;
        const label=i||metrics[1]?CGData.label(p.lane,p.metric)+' · ':'';
        row.querySelector('.repHead .mini')?.insertAdjacentHTML('beforeend',
          `<button type="button" class="cd-badge ${tone(v)}" data-cd-metric="${h(p.metric)}" title="Team rate with this rep minus team rate without this rep">${h(label)}${signed(v)} team impact</button>`);
        if (showImpact) line.insertAdjacentHTML('afterend',`<div class="cd-strip">${weeks.map(w=>
          impactButton(p,w,period(p,...inWeek(p,w)).impact)).join('')}</div>`);
      });
    }
  }

  function impact(p,r) {
    return `<div class="cd-numbers">
      ${measure('Impact on team rate',signed(r.impact),'With rep minus without rep',tone(r.impact))}
      ${measure('Representative',rate(r.rate,2),count(r,p.metric))}
      ${measure('Team with rep',rate(r.team?.rate,2),count(r.team,p.metric))}
      ${measure('Team without rep',rate(r.without?.rate,2),count(r.without,p.metric))}
    </div>${finite(r.impact)?'':'<small>Impact needs measured volume for the representative and the rest of the team.</small>'}`;
  }

  function calendar(p,weeks) {
    const goal=CGData.goal(p.lane,p.metric);
    return `<div class="cd-weeks" aria-label="Weekly results">${weeks.map(w=>{
      const r=period(p,...inWeek(p,w));
      const ev=CGData.evidence(p.lane,p.team,p.rep,w);
      const state=finite(r.rate)&&finite(goal)?r.rate>=goal?'At goal':'Below goal':'';
      return `<button type="button" data-week-choice="${h(w)}" aria-pressed="${p.week===w}" class="${state==='At goal'?'cd-good':state?'cd-bad':''}">
        ${date(w,false)}<strong>${finite(r.rate)?rate(r.rate):'—'}</strong>${count(r,p.metric)}<small>${state||'—'}</small><small>${signed(r.impact)} impact</small>
        <small>${ev.coaching.length} coaching · ${ev.qa.length} QA</small><small>${ev.checklist.length} checklist</small></button>`;
    }).join('')}</div>`;
  }

  function monitor(row) {
    const field=(keys)=>pickFieldFromRow(row,keys);
    const info=[qaInteractionStartLabel(row),qaReviewStatus(row).label,rate(row.score)];
    const extra=[['Conversation',qaConversationId(row)],['Evaluator',row.evaluator],
      ['Queue',field(['queuename','queue','interactionqueue'])],
      ['Duration',formatInteractionDuration(field(['interactionduration','duration','callduration','conversationduration']))]];
    return `<details><summary>${h(info.join(' · '))}</summary>${extra.map(([k,v])=>`<div>${k} · ${h(v||'—')}</div>`).join('')}</details>`;
  }

  function evidence(p) {
    if (!p.week) return '';
    const w=p.week, end=CGData.add(w,6), due=CGData.add(w,13);
    const [a,b]=inWeek(p,w);
    const ev=CGData.evidence(p.lane,p.team,p.rep,w);
    const relevant=CGData.events(p.lane,p.team,p.metric,w,due>p.asOf?p.asOf:due,p.rep);
    return `<section class="cd-card" id="cdEvidence">
      <div class="cd-kicker">Selected week · ${range(w,end)}</div>
      <h3>Weekly counts and evidence</h3>
      ${a!==w||b!==end?`<p>Counts cover ${range(a,b)} within your selection. The records below cover the whole reporting week.</p>`:''}
      ${impact(p,period(p,a,b))}
      <h4>Quick Focus matches through ${date(due>p.asOf?p.asOf:due)}</h4>
      <p class="cd-hint">The response window includes this week and the following week, ending ${date(due)}. Select a session to compare the surrounding weeks.</p>
      ${relevant.map(e=>`<button type="button" class="cd-link" data-match="${h(e.id)}">${date(e.date)} · ${h(type(e))} →</button>`).join('')||noRows}
      <div class="cd-records">${[
        ['Documented coaching',ev.coaching,r=>reportCoachingRecord(p.rep,r)],
        ['QA monitors',ev.qa,monitor],
        ['Checklist',ev.checklist,r=>reportChecklistRecord(p.rep,r)]
      ].map(([label,rows,fn])=>`<div><h4>${label} · ${rows.length}</h4>${rows.map(fn).join('')||noRows}</div>`).join('')}</div>
      <details class="cd-raw"><summary>Weekly source rows · ${ev.stats.length}</summary>
        ${ev.stats.map(row=>`<dl>${Object.entries(row).filter(([k,v])=>!k.startsWith('_') && v!=='' && v!=null && typeof v!=='object')
          .map(([k,v])=>`<dt>${h(k)}</dt><dd>${h(v)}</dd>`).join('')}</dl>`).join('')||noRows}
      </details>
      <small>Weekly records include all loaded topics and types. Timelines may show fewer records under its active filters.</small>
    </section>`;
  }


  // Missing observations break the line. The central week is plotted, but
  // CGData.session excludes it from both weighted comparisons.
  function plot(p,e,s,events) {
    const goal=CGData.goal(p.lane,p.metric);
    const values=[goal,...s.points.map(r=>r.rate)].filter(finite);
    const min=Math.min(...values,1),max=Math.max(...values,0);
    const low=Math.min(0,Math.floor(min*10)/10);
    const high=Math.max(1,Math.ceil(max*10)/10);
    const x=i=>60+120*i, y=v=>258-164*(v-low)/(high-low);
    const region=(i,w,fill,title)=>`<rect x="${i}" width="${w}" height="342" fill="${fill}"/><text x="${i+w/2}" y="28" font-weight="700">${title}</text>`;
    const ticks=Array.from({length:5},(_,i)=>low+(high-low)*i/4);
    const label=`${e.rep}, ${CGData.label(p.lane,p.metric)} around ${date(e.date)}. ${s.points.map(r=>date(r.week)+' '+rate(r.rate)+' '+count(r,p.metric)).join('. ')}`;
    return `<div class="cd-scroll" tabindex="0" aria-label="Seven-week coaching chart">
      <div class="cd-plot">
      <svg viewBox="0 0 840 342" role="img" aria-label="${h(label)}" xmlns="http://www.w3.org/2000/svg" text-anchor="middle" fill="#13384a" font-size="15">
        ${region(0,360,'#e4f1ff','Before coaching')}
        ${region(360,120,'#fff4d9','Coaching')}
        ${region(480,360,'var(--cd-after-fill)','After coaching')}
        ${ticks.map(v=>`<line x1="0" x2="840" y1="${y(v)}" y2="${y(v)}" stroke="#193249" opacity=".11"/>`).join('')}
        ${finite(goal)?`<line x1="0" x2="840" y1="${y(goal)}" y2="${y(goal)}" stroke="#755128" stroke-width="2" stroke-dasharray="7 6"/>`:''}
        <path d="M420 58V276" stroke="#af6a00" stroke-width="2" stroke-dasharray="3 4"/>
        <text x="420" y="49" font-size="13">${date(e.date)}</text>
        ${s.points.map((r,i)=>{
          const prev=s.points[i-1];
          return finite(r.rate)&&finite(prev?.rate)?
            `<line x1="${x(i-1)}" y1="${y(prev.rate)}" x2="${x(i)}" y2="${y(r.rate)}" stroke="${i>3?'var(--cd-after-ink)':'#1762ad'}" stroke-width="3"/>`:'';
        }).join('')}
        ${s.points.map((r,i)=>`<g transform="translate(${x(i)},0)">
          ${finite(r.rate)?`<circle cy="${y(r.rate)}" r="7" fill="${i===3?'#a55f00':i<3?'#1762ad':'var(--cd-after-ink)'}" stroke="white" stroke-width="3"/>
            <text y="${y(r.rate)-15}" font-size="17" font-weight="700" paint-order="stroke" stroke="white" stroke-width="4">${rate(r.rate)}</text>`:
            '<text y="180">—</text>'}
          <text y="296" font-weight="700">${date(r.week,false)}</text>
          <text y="319" font-size="13">${count(r,p.metric)}</text>
        </g>`).join('')}
      </svg>
      <div class="cd-events">${s.points.map(r=>`<div>${events.filter(v=>v.week===r.week && v.rep===e.rep).map(v=>
        `<button type="button" title="${h(type(v)+' · '+(v.desc||'').slice(0,120))}" data-event="${h(v.id)}" aria-pressed="${v.id===e.id}" aria-label="Select ${h(type(v))} on ${date(v.date)}">◆ ${date(v.date,false)}</button>`).join('')}</div>`).join('')}</div>
      </div></div>
      <div class="cd-legend">${finite(goal)?`<span>Dashed line · Goal ${rate(goal)}</span>`:''}<span>◆ Select a listed coaching</span><span>Weeks begin Sunday</span></div>`;
  }

  function comparison(p,e,events) {
    if (!e) return '<p class="cd-empty">No sessions match. Try all topics, a wider date range or another representative.</p>';
    const s=CGData.session(p.lane,p.team,p.metric,e,p.asOf);
    const sample=r=>`${r.weeks||0}/3 measured weeks · ${count(r,p.metric)}`;
    const flags=[
      s.pending?'Follow-up pending through '+date(CGData.add(e.week,27))+'.':'',
      s.before.weeks<3||s.after.weeks<3?'Partial evidence. Only measured complete weeks enter the comparison.':'',
      s.before.low||s.after.low?'Low volume. Interpret this comparison cautiously.':'',
      s.overlap?'Other coaching overlaps this window. Several events may affect the result.':''
    ].filter(Boolean);
    const explanation=s.change===null
      ? (!(s.before.d>0)?'No measured baseline':'No measured follow-up')+' · Excluded from gains and declines'
      : s.pending?'Follow-up pending':s.direction==='flat'?'No measured change':'Weighted difference';
    return `<div class="cd-compare" data-direction="${s.direction}">
      <div class="cd-kicker">${h(CGData.label(p.lane,p.metric))} · ${date(e.date)}</div>
      <h3>${h(e.rep)} · Observed change after coaching</h3>
      <div class="cd-note"><strong>${h(type(e))}</strong>${e.raw?.coach?' · '+h(e.raw.coach):''}<p>${h(e.desc||'No description recorded.')}</p></div>
      <div class="cd-numbers">
        ${measure('Before',rate(s.before.rate),sample(s.before),'cd-before')}
        ${measure('After',rate(s.after.rate),sample(s.after),'cd-after')}
        ${measure('Observed change',signed(s.change),explanation,'cd-after')}
      </div>
      ${plot(p,e,s,events)}
      <p class="cd-hint">The coaching week stays visible for context. Each side pools counts from up to three complete calendar weeks as of ${date(p.asOf)}. The change alone cannot establish what caused it.</p>
      ${flags.length?`<ul class="cd-flags">${flags.map(t=>`<li>${h(t)}</li>`).join('')}</ul>`:''}
      <button class="cd-link" type="button" data-open-week="${h(e.week)}" data-rep-name="${h(e.rep)}">Open coaching week and records →</button>
    </div>`;
  }

  function filters(p,events,detail) {
    const types=[...new Set(events.flatMap(e=>e.types||[]))].sort();
    const preset=CGData.focusPreset(p.metric);
    const topic=preset?.coachingTerms[0];
    const topicName=topic==='appt rate'?'Appt Rate':topic==='wiper'?'Wipers':preset?.label;
    const people=[...new Set(events.map(e=>e.rep).concat(p.person||[]))].sort();
    return `<div class="cd-filters">
      ${detail?'':`<label>Representative<select data-field="person">${options([['','All representatives'],...people.map(v=>[v,v])],p.person||'')}</select></label>`}
      <label>Search names, topics or notes<input type="search" data-field="query" value="${h(p.query)}" placeholder="Name or keyword"></label>
      <label>Coaching type<select data-field="type">${options([...(preset?[['@focus',topicName+' (Quick Focus)']]:[]),['','All types'],...types.map(v=>[v,v])],p.type||'')}</select></label>
      <label>Topic matching<select data-field="filter">${options([['focus','Quick Focus matches'],['all','All coaching'],['timeline','Active Timelines filters']],p.filter)}</select></label>
      <label>Session dates<select data-field="window">${options([['scope','Selected period'],['all','All dates through as-of']],p.window||'scope')}</select></label>
    </div>`;
  }

  function sessions(host,p,detail) {
    const a=p.window==='all'?'1900-01-01':p.start;
    const b=p.window==='all'||p.end>p.asOf?p.asOf:p.end;
    // A linked opportunity can follow an employee across a transfer. Keep
    // that person's sessions available even when the original team is selected.
    const args=[p.lane,p.team,null,a,b,detail?p.rep:undefined];
    const all=CGData.events(...args);
    const matching=new Set(CGData.events(...[p.lane,p.team,p.metric,...args.slice(3)]).map(e=>e.id));
    if (!detail && p.rep) {
      const ids=new Set(all.map(e=>e.id));
      for (const e of CGData.events(p.lane,p.team,null,a,b,p.rep)) if (!ids.has(e.id)) all.push(e);
      for (const e of CGData.events(p.lane,p.team,p.metric,a,b,p.rep)) matching.add(e.id);
      all.sort((x,y)=>y.date.localeCompare(x.date));
    }
    if (!detail && p.person===undefined) p.person=p.rep||'';
    if (p.type==='@focus' && !CGData.focusPreset(p.metric)) p.type='';
    if (p.type && p.type!=='@focus' && !all.some(e=>e.types.includes(p.type))) p.type='';
    host.innerHTML=`<div class="cd-kicker">Coaching effectiveness</div><h3>Select a documented session</h3>
      <small>${p.window==='all'?'Through '+date(b):range(a,b)} · ${h(p.team||'All teams')} · ${h(p.lane)}</small>
      ${filters(p,all,detail)}
      <div class="cd-split"><div><small data-total aria-live="polite"></small><div class="cd-list"></div></div>
        <div class="cd-graph"></div></div>`;
    const list=host.querySelector('.cd-list');
    const graph=host.querySelector('.cd-graph');
    let events=[];
    function draw(reveal=false) {
      const q=(p.query||'').trim().toLowerCase();
      events=all.filter(e=>(detail||!p.person||p.person===e.rep)
        && (!p.type||(p.type==='@focus'?matching.has(e.id):e.types.includes(p.type)))
        && (p.filter==='all'||(p.filter==='timeline'?coachingPassesFilters(e.raw):matching.has(e.id)))
        && (!q||[e.rep,e.date,type(e),e.desc].join(' ').toLowerCase().includes(q)));
      const next=p.week && CGData.add(p.week,7);
      const selected=events.find(e=>e.id===p.eventId)||events.find(e=>e.week===p.week)
        ||events.find(e=>e.week===next)||events[0];
      p.eventId=selected?.id;
      const index=selected?events.indexOf(selected):0;
      p.page=Math.min(Math.max(0,p.page||0),Math.max(0,Math.ceil(events.length/40)-1));
      if (reveal) p.page=Math.floor(index/40);
      const page=events.slice(p.page*40,p.page*40+40);
      host.querySelector('[data-total]').textContent=events.length.toLocaleString()+' sessions'+(events.length>40?' · Page '+(p.page+1):'');
      list.innerHTML=page.map(e=>`<button type="button" class="cd-session" data-event="${h(e.id)}" aria-pressed="${selected===e}">
        <small>${date(e.date)} · ${h(e.rep)}</small><strong>${h(type(e))}</strong><span>${h((e.desc||'No note').slice(0,145))}</span>
        </button>`).join('')+
        (p.page?'<button type="button" data-step="-1">Newer sessions</button>':'')+
        ((p.page+1)*40<events.length?'<button type="button" data-step="1">Older sessions</button>':'');
      graph.innerHTML=comparison(p,selected,events);
      const scroller=graph.querySelector('.cd-scroll');
      if (scroller) {
        scroller.scrollLeft=p.plotLeft??(scroller.scrollWidth-scroller.clientWidth)/2;
        scroller.onscroll=()=>{p.plotLeft=scroller.scrollLeft;};
      }
      const active=list.querySelector('[aria-pressed=true]');
      if (reveal && active) list.scrollTop=active.offsetTop;
    }
    host.oninput=e=>{
      const key=e.target.dataset.field;
      if (!key) return;
      p[key]=e.target.value;
      if(key==='filter' && p.type==='@focus' && p.filter!=='focus'){
        p.type='';
        host.querySelector('[data-field="type"]').value='';
      }
      if(key==='type' && p.type==='@focus'){
        p.filter='focus';
        host.querySelector('[data-field="filter"]').value='focus';
      }
      p.page=0;
      if (key==='window') {
        sessions(host,p,detail);
        host.querySelector('[data-field="window"]').focus({preventScroll:true});
      } else draw(true);
    };
    host.onclick=e=>{
      const btn=e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.step) {
        p.page+=Number(btn.dataset.step);
        draw();
        list.scrollTop=0;
        list.querySelector('button')?.focus({preventScroll:true});
      } else if (btn.dataset.event) {
        p.eventId=btn.dataset.event;
        draw(true);
        list.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
      } else if (btn.dataset.openWeek) {
        const w=btn.dataset.openWeek;
        CG.details({...base(p),rep:btn.dataset.repName,week:w,start:w,end:CGData.add(w,6),filter:p.filter});
      }
    };
    draw(true);
    if (p.listTop!=null) list.scrollTop=p.listTop;
    list.onscroll=()=>{p.listTop=list.scrollTop;};
  }


  function controls(p,detail) {
    const teams=CGData.teams(p.lane);
    return `<div class="cd-filters">
      ${detail?'':`<label>Lane<select data-scope="lane">${options([['retail','Retail'],['referral','Referral']],p.lane)}</select></label>
        <label>Team<select data-scope="team">${options([['','All teams'],...teams.map(t=>[t,t])],p.team)}</select></label>`}
      <label>KPI<select data-scope="metric">${options(metricList(p),p.metric)}</select></label>
      <label>Start<input type="date" data-scope="start" value="${h(p.start)}"></label>
      <label>End<input type="date" data-scope="end" value="${h(p.end)}"></label>
      <label>Follow-up as of<input type="date" data-scope="asOf" value="${h(p.asOf)}"></label>
    </div>`;
  }

  function render(el,tab,p={}) {
    const D=CGData, detail=tab==='details';
    p.lane ||= CG.scope.lane || D.lanes()[0] || 'retail';
    p.team ??= CG.scope.team || '';
    p.metric ||= CG.scope.metric;
    if (!KPI_DEFS[p.lane]?.some(d=>d.key===p.metric)) p.metric=D.metrics(p.lane)[0];
    p.asOf ||= CG.scope.asOf || today();
    p.week=weekDate(p.week);
    if (p.week) p.week=D.sun(p.week);
    p.end ||= p.week?D.add(p.week,6):p.asOf;
    p.start ||= p.week||D.add(D.sun(p.end),-49);
    if (p.eventId && !p.window) {
      const event=D.events(p.lane,p.team,null,'1900-01-01',p.asOf,p.rep).find(e=>e.id===p.eventId);
      if (event) {
        if (!detail || event.date<p.start || event.date>p.end) p.window='all';
        if (!D.events(p.lane,p.team,p.metric,event.date,event.date,event.rep).some(e=>e.id===event.id)) p.filter='all';
      }
    }
    p.filter ||= 'focus';
    p.window ||= 'scope';
    const valid=p.start<=p.end;
    const weeks=valid?D.weeks(p.start,p.end):[];
    if (detail && !weeks.includes(p.week)) p.week=weeks.at(-1);
    if (detail && !p.rep) {
      el.innerHTML='<p>Select a representative from Timelines or the Coach Dashboard roster.</p>';
      return;
    }
    const legacy=detail && p.lane===mode && selectedTeam===p.team && teamIndex.has(p.rep);
    const title=detail?p.rep:'Coaching effectiveness';
    el.innerHTML=`<div class="cd-root">
      <section class="cd-card">
        <div class="cd-kicker">${h(p.lane)} · ${h(p.team||'All teams')}</div>
        <h2>${h(title)}</h2>
        ${controls(p,detail)}
        ${!valid?'<p role="alert">Choose an end date on or after the start date.</p>':detail?`
          <h3>${h(D.label(p.lane,p.metric))} · ${range(p.start,p.end)}</h3>
          ${impact(p,period(p))}
          <p class="cd-hint">A positive impact means the representative raised the weighted team rate. The comparison uses the same team, period and KPI on both sides. Expand a week in Team Health to see who drove the change from the previous week.</p>
          <div class="cd-actions">
            <button type="button" data-employee>Employee View →</button>
            <button type="button" data-opportunities>60-day opportunities →</button>
            ${legacy?'<button type="button" data-original>Original report with current Timelines filters</button>':''}
          </div>
          <h3>Weekly timeline · Goal ${rate(D.goal(p.lane,p.metric))}</h3>
          ${calendar(p,weeks)}`:''}
      </section>
      ${valid&&detail?evidence(p):''}
      ${valid?'<section class="cd-card" data-sessions></section>':''}
    </div>`;
    const root=el.firstElementChild;
    const records=root.querySelectorAll('#cdEvidence details');
    records.forEach((node,i)=>{
      node.open=!!p.expanded?.[i];
      node.ontoggle=()=>{(p.expanded??={})[i]=node.open;};
    });
    const chosen=root.querySelector('[data-week-choice][aria-pressed=true]');
    if (chosen) {
      const rail=chosen.parentNode;
      rail.scrollLeft=p.rail??(chosen.offsetLeft-(rail.clientWidth-chosen.clientWidth)/2);
      rail.onscroll=()=>{p.rail=rail.scrollLeft;};
    }
    if (valid) sessions(root.querySelector('[data-sessions]'),p,detail);
    root.onchange=e=>{
      const key=e.target.dataset.scope;
      if (!key||(!e.target.value && key!=='team')) return;
      p[key]=e.target.value;
      if (key==='lane') { p.team=''; p.metric=D.metrics(p.lane)[0]; }
      if (key==='lane'||key==='team') { p.person=''; p.rep=''; p.eventId=''; }
      if (key==='start'||key==='end') { delete p.rail; delete p.expanded; p.window='scope'; }
      if (!detail) Object.assign(CG.scope,{lane:p.lane,team:p.team,metric:p.metric,asOf:p.asOf});
      render(el,tab,p);
      el.querySelector('[data-scope="'+key+'"]')?.focus({preventScroll:true});
    };
    root.onclick=e=>{
      const btn=e.target.closest('button');
      if (!btn) return;
      if (btn.hasAttribute('data-original')) openOriginalRepModal(p.rep);
      else if (btn.hasAttribute('data-employee')) CG.go('employee',base(p));
      else if (btn.hasAttribute('data-opportunities')) CG.go('opportunities',{
        dScope:{team:p.team,lane:p.lane,metric:p.metric,asOf:p.asOf},find:p.rep,onlyWeek:p.week
      });
      else if (btn.dataset.match) CG.effect({...base(p),eventId:btn.dataset.match,window:'all',filter:'focus'});
      else if (btn.dataset.weekChoice) {
        p.week=btn.dataset.weekChoice;
        delete p.expanded;
        delete p.listTop;
        p.rail=btn.parentNode.scrollLeft;
        p.eventId='';
        render(el,tab,p);
        el.querySelector('[data-week-choice][aria-pressed=true]')?.focus({preventScroll:true});
      }
    };
  }

  function rosterSession(host,p){
    p.window ||= 'all';
    p.filter ||= 'focus';
    sessions(host,p,true);
  }
  window.CGDetails={render,timeline,fromTimeline,rosterSession};
})();

