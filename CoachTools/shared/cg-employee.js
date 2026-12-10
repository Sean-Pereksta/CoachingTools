/* Employee View. Only the report projection crosses into print or presentation. */
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
  const valid = Number.isFinite;
  const pct = n => valid(n) ? (n * 100).toFixed(1) + '%' : '—';
  const count = n => valid(n) ? n.toLocaleString('en-US', {maximumFractionDigits: 2}) : '—';
  const pp = n => valid(n) ? (n >= .0005 ? '+' : '') + (n * 100).toFixed(1) + ' pp' : '—';
  const dateFmt = new Intl.DateTimeFormat('en-US', {month:'short', day:'numeric', year:'numeric', timeZone:'UTC'});
  const date = iso => dateFmt.format(new Date(iso + 'T00:00:00Z'));
  const short = iso => Number(iso.slice(5,7)) + '/' + Number(iso.slice(8,10));
  const range = (a,b) => date(a) + ' – ' + date(b);

  function chart(points, goal, changes, bounds) {
    const width = 920, left = 82, right = width-58, top = 38, base = 172;
    const x = i => points.length===1 ? (left+right)/2 : left + i*(right-left)/(points.length-1);
    const [lo,hi] = bounds;
    const y = n => base-(n-lo)/(hi-lo)*(base-top);
    const guide = [lo,(hi+lo)/2,hi].map(v =>
      `<path d="M62 ${y(v)}H899" stroke="#d8e3e9"/><text x="55" y="${y(v)+5}" text-anchor="end">${pct(v)}</text>`).join('');
    const target = valid(goal) ? `<path d="M62 ${y(goal)}H899" stroke="#93520a" stroke-width="2" stroke-dasharray="7 6"/>` : '';
    const path = points.map((p,i) => !valid(p.rate) ? '' :
      `${valid(points[i-1]?.rate)?'L':'M'}${x(i)} ${y(p.rate)}`).join(' ');
    const marks = points.map((p,i) => {
      const at=x(i), height=y(p.rate), shift=changes.some(c=>c.week===p.week);
      const dot = valid(p.rate) ? `
        ${shift?`<circle cx="${at}" cy="${height}" r="10" fill="none" stroke="#164777" stroke-width="2"/>`:''}
        <circle cx="${at}" cy="${height}" r="6" fill="#06766d" stroke="white" stroke-width="2"/>
        <text x="${at}" y="${height-15}" font-weight="700" stroke="white" stroke-width="5" paint-order="stroke">${pct(p.rate)}</text>` : '';
      return `<g text-anchor="middle">${dot}
        ${p.dates.length?`<path d="M${at} 184l6 6-6 6-6-6Z" fill="#984a00"/>`:''}
        <text x="${at}" y="212">${short(p.week)}</text>
        <text x="${at}" y="233" fill="#506177">${valid(p.rate)?count(p.den):'—'}</text></g>`;
    }).join('');
    return `<div class="cge-scroll" tabindex="0" role="region" aria-label="Weekly trend starting ${date(points[0].week)}. Exact results are in Weekly numbers.">
      <svg viewBox="0 0 920 246" aria-hidden="true" fill="#17344d" font-size="15">
        ${guide}${target}<path d="${path}" fill="none" stroke="#06766d" stroke-width="3.5" stroke-linejoin="round"/>
        ${marks}<text x="55" y="212" text-anchor="end">Week</text><text x="55" y="233" text-anchor="end">Count</text>
      </svg></div>`;
  }

  function metricCard(m) {
    const {points,goal,current,prior,unit,minimum} = m;
    const rates = points.map(p=>p.rate).filter(valid);
    const values = [...rates,goal].filter(valid);
    const lo = Math.max(0,Math.floor((Math.min(...values)-.06)*10)/10);
    const hi = Math.ceil((Math.max(...values)+.06)*10)/10;
    const changes = m.changes;
    const delta = valid(current.rate) && valid(prior.rate) ? current.rate-prior.rate : null;
    const dates = points.flatMap(p=>p.dates);
    const stats = [
      ['Period result',pct(current.rate)], ['Goal',pct(goal)],
      ['Change',pp(delta)], [unit,count(current.den)]
    ].map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
    let charts = '';
    for(let i=0;i<points.length;i+=12) charts += chart(points.slice(i,i+12),goal,changes,[lo,hi]);
    const turns = changes.map(c=>`<li><strong>${date(c.week)} · ${pp(c.change)}</strong> &nbsp;
      ${pct(c.before.rate)} (n = ${count(c.before.d)}) → ${pct(c.after.rate)} (n = ${count(c.after.d)})</li>`).join('');
    return `<section class="cge-panel">
      <h2>${m.title}</h2><dl>${stats}</dl>
      <p>Previous period &nbsp; ${pct(prior.rate)} · ${count(prior.den)} ${unit.toLowerCase()} &nbsp; / &nbsp;
      ${rates.length} of ${points.length} selected weeks measured</p>
      ${rates.length ? `
        <p class="cge-key">● Weekly result ${valid(goal)?'<span>┄ Goal '+pct(goal)+'</span>':''}
          ${changes.length?' ◎ Sustained shift':''} ${dates.length?' ◆ Coaching':''}</p>
        ${charts}
        ${dates.length?`<p>◆ Coaching dates &nbsp; ${dates.map(date).join(' · ')}</p>`:''}
        ${turns?`<h3>Sustained shifts</h3><ul>${turns}</ul>`:''}
        <p class="cge-rule">A shift starts when two weeks together move at least 5 percentage points from the previous two weeks.
        Both newer weeks must move in that direction. Each of the four completed weeks needs at least
        ${minimum} ${unit.toLowerCase()}.</p>
        <details><summary>Weekly numbers</summary><table><thead><tr><th>Week of</th><th>Result</th>
        <th>${unit}</th></tr></thead><tbody>${points.map(p=>`<tr><td>${date(p.week)}${p.complete?'':' (open)'}</td>
        <td>${pct(p.rate)}</td><td>${count(p.den)}</td></tr>`).join('')}</tbody></table></details>`
        : '<p>No measured results in these weeks.</p>'}
    </section>`;
  }

  const lanes = { retail:'Retail', referral:'Referral' };
  const metrics = [
    ['consumerRate','Cash Appointment Rate','Opportunities'],
    ['wiperRate','Wiper Rate','Jobs'],
    ['callQuality','Call Quality','Evaluations']
  ];
  const iso = s => /^\d{4}-\d\d-\d\d$/.test(s) && valid(Date.parse(s)) &&
    new Date(s).toISOString().slice(0,10)===s;
  function contextDates(events, rep) {
    const dates = new Set();
    for (const e of events) {
      if (e.rep!==rep || !iso(e.date)) continue;
      // Omit even dates when a session may be corrective. Never render free text.
      if (/\b(corrective|disciplin\w*|warnings?|verbal|written|final|vw|ww|fww)\b/i
        .test([e.types,e.desc,e.raw?.correctiveType].join(' '))) continue;
      dates.add(e.date);
    }
    return [...dates].sort();
  }

  function report(D, {lane,team,rep,start,end,asOf,context}) {
    if (!Object.hasOwn(lanes,lane) || !rep || !iso(start) || !iso(end) || start>end) return '';
    const a=D.sun(start), b=D.add(D.sun(end),6);
    const weeks=D.weeks(a,b);
    if (!weeks.length || !D.reps(lane,team,a,b).includes(rep)) return '';
    const pa=D.add(a,-7*weeks.length), pb=D.add(a,-1);
    const cards = metrics.filter(([key])=>lane==='retail'||key!=='consumerRate').map(([key,title,label])=>{
      const unit=lane==='referral' && key==='wiperRate'?'Asks':label;
      const period=(s,t)=>{
        const p=D.period(lane,team,key,s,t,rep);
        return {num:p.n,den:p.d,rate:p.rate};
      };
      const dates=context?contextDates(D.events(lane,team,key,a,b,rep),rep):[];
      const points=weeks.map(week=>{
        const through=D.add(week,6);
        return {week,...period(week,through),complete:through<=asOf,
          dates:dates.filter(day=>day>=week&&day<=through)};
      });
      const changes=D.turns(key,points.filter(p=>p.complete).map(p=>({
        week:p.week,n:p.num,d:p.den,rate:p.rate
      })));
      return metricCard({title,unit,points,changes,goal:D.goal(lane,key),current:period(a,b),
        prior:period(pa,pb),minimum:key==='callQuality'?3:10});
    }).join('');
    return `<article class="cge-report">
      <div class="cge-hero"><span>${lanes[lane]} · Performance conversation</span>
      <h1>${esc(rep)}</h1><p>${range(a,b)}</p></div>
      <p class="cge-caption">Weighted results across Sunday–Saturday reporting weeks.
        Change compares with ${range(pa,pb)}. One pp is one percentage point.
        A dash means no measurement.${b>asOf?' The selected period includes weeks still open as of '+date(asOf)+'.':''}</p>
      ${cards}</article>`;
  }

  const cssURL = typeof document==='undefined' ? '' : new URL('../shared/cg-employee.css',document.baseURI).href;
  function loadStyle(doc) {
    const link=doc.createElement('link');
    link.rel='stylesheet';
    link.href=cssURL;
    doc.head.append(link);
    return link;
  }
  // Native print (including Ctrl+P in the desktop shell) gets the same
  // allowlisted document. Never copy the employee picker or surrounding UI.
  let printHooks=false;
  function nativePrintHooks() {
    if (printHooks) return;
    printHooks=true;
    function attach(win) {
      const doc=win.document;
      const link=win===window?null:loadStyle(doc);
      // Apply isolation even if the external stylesheet is still loading.
      const guard=doc.createElement('style');
      guard.media='print';
      guard.textContent='html body.cge-printing > :not(#cge-paper){display:none!important}html body.cge-printing > #cge-paper{display:block!important}';
      doc.head.append(guard);
      function clear() {
        doc.getElementById('cge-paper')?.remove();
        doc.body?.classList.remove('cge-printing');
      }
      function prepare() {
        clear();
        if (document.body.dataset.cgPage!=='employee') return;
        if (win!==window && (!window.frameElement || window.frameElement.closest('[hidden]'))) return;
        const paper=doc.createElement('div');
        paper.id='cge-paper';
        paper.hidden=true;
        const source=document.querySelector('.cge-output > .cge-report');
        if (source) paper.append(source.cloneNode(true));
        doc.body.append(paper);
        doc.body.classList.add('cge-printing');
      }
      win.addEventListener('beforeprint',prepare);
      win.addEventListener('afterprint',clear);
      window.addEventListener('pagehide',e=>{
        if (e.persisted) return;
        clear();
        link?.remove();
        guard.remove();
        win.removeEventListener('beforeprint',prepare);
        win.removeEventListener('afterprint',clear);
      });
    }
    attach(window);
    if (window.parent!==window) {
      try { attach(window.parent); } catch { /* Local file isolation. Use the dedicated print button. */ }
    }
  }

  // A detached about:blank document can skip background-image requests.
  // Paint just the public illustration from the original window. Drawing it
  // directly also works for file:// installs without reading canvas pixels.
  function paintPresentationHero(doc) {
    const hero=doc.querySelector('.cge-hero');
    const image=new Image();
    image.onload=()=>{
      if (!hero?.isConnected) return;
      const art=doc.createElement('canvas');
      art.setAttribute('aria-hidden','true');
      art.width=image.naturalWidth;
      art.height=image.naturalHeight;
      const ctx=art.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(image,0,0);
      hero.prepend(art);
    };
    image.src=new URL('../assets/coaching/hero.webp',cssURL).href;
  }

  function separateView(html, print, notify) {
    const win=window.open('', '_blank');
    if (!win) {
      notify('Allow this window to open for presentation or printing.');
      return;
    }
    win.opener=null;
    const doc=win.document;
    doc.documentElement.lang='en';
    doc.title='Performance conversation';
    const viewport=doc.createElement('meta');
    viewport.name='viewport';
    viewport.content='width=device-width,initial-scale=1';
    doc.head.append(viewport);
    doc.body.className='cge-present';
    doc.body.innerHTML=`<div class="cge-actions"><button type="button">← Back to Coaching Gaps</button>
      <button type="button">Print or save PDF</button></div><main>${html}</main>`;
    paintPresentationHero(doc);
    const [back,save]=doc.querySelectorAll('button');
    back.onclick=()=>win.close();
    save.onclick=()=>win.print();
    // A newly detached about:blank window can miss its first stylesheet
    // request. Reuse only the employee stylesheet, keeping asset URLs valid.
    const base=doc.createElement('base');
    base.href=cssURL;
    doc.head.append(base);
    let rules;
    try {
      const sheet=Array.from(document.styleSheets).find(s=>s.href?.split('?')[0]===cssURL);
      rules=Array.from(sheet.cssRules,r=>r.cssText).join('\n');
    } catch { /* Local file policies can restrict CSSOM access. */ }
    if (rules) {
      const style=doc.createElement('style');
      style.textContent=rules;
      doc.head.append(style);
      if (print) win.requestAnimationFrame(()=>{ if(!win.closed) win.print(); });
      return;
    }
    const style=loadStyle(doc);
    style.onload=()=>{ if(print&&!win.closed) win.print(); };
    style.onerror=()=>notify('The report styles could not load. Reopen Employee View before printing.');
  }

  function render(el, params={}) {
    nativePrintHooks();
    const D=window.CGData;
    const p=params;
    if (!Object.hasOwn(lanes,p.lane)) p.lane='';
    p.team ??= '';
    const lane=p.lane;
    const asOf=p.asOf || window.CG?.scope?.asOf || D.day(new Date());
    const latest=lane && D.latest(lane,p.team);
    const lastComplete=D.add(D.sun(asOf),-1);
    const latestEnd=latest && D.add(D.sun(latest),6);
    const end=latestEnd && latestEnd<lastComplete?latestEnd:lastComplete;
    if (lane) {
      p.end ??= end;
      p.start ??= D.add(D.sun(end),-49);
    }
    const names=lane ? D.reps(lane,p.team,D.earliest(lane,p.team)||p.start,latestEnd||p.end) : [];
    const presets=Object.entries(lanes).map(([key,title])=>
      `<button type="button" data-lane="${key}" aria-pressed="${key===lane}"><strong>${title}</strong>
      <span>${key==='retail'?'Cash Appointment Rate · ':''}Wiper Rate · Call Quality</span></button>`).join('');
    const teamChoices=lane?D.teams(lane):[];
    el.innerHTML=`<div class="cge">
      <section class="cge-panel cge-controls" aria-label="Employee View setup">
        <h2>Choose a performance preset</h2>
        <div class="cge-presets">${presets}</div>
        ${lane?`<div class="cge-fields">
          <label>Team<select data-field="team"><option value="">All teams</option>
            ${teamChoices.map(t=>`<option ${t===p.team?'selected':''}>${esc(t)}</option>`).join('')}</select></label>
          <label>Employee<select data-field="rep"><option value="">Choose a person</option>
            ${names.map(n=>`<option ${n===p.rep?'selected':''}>${esc(n)}</option>`).join('')}</select></label>
          <label>First week containing<input type="date" data-field="start" value="${esc(p.start)}"></label>
          <label>Last week containing<input type="date" data-field="end" value="${esc(p.end)}"></label>
        </div>
        <label class="cge-context"><input type="checkbox" data-field="context" ${p.context?'checked':''}> Include relevant coaching dates</label>
        <p>Dates expand to whole reporting weeks. Presentation and print open a separate window containing only the employee report.</p>
        <div class="cge-actions"><button type="button" data-action="present">Present</button>
          <button type="button" data-action="print">Print or save PDF</button></div>`:''}
        <p role="status"></p>
      </section><div class="cge-output"></div></div>`;
    const root=el.querySelector('.cge');
    const notify=msg=>root.querySelector('[role=status]').textContent=msg;
    const output=root.querySelector('.cge-output');
    function refresh() {
      let msg='', html='';
      if (lane) {
        if (!names.length) msg='No employees found. Check the team and imported weekly files.';
        else if (!names.includes(p.rep)) msg='Select an employee to see their results.';
        else if (!iso(p.start)||!iso(p.end)||p.start>p.end) msg='Choose a start date on or before the end date.';
        else {
          html=report(D,{...p,asOf});
          if (!html) msg='No records for this person in these weeks. Try another date range or team.';
        }
      }
      output.innerHTML=html;
      root.querySelectorAll('[data-action]').forEach(b=>b.disabled=!html);
      notify(msg);
    }
    root.onclick=e=>{
      const btn=e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.lane && btn.dataset.lane!==lane) {
        Object.assign(p,{lane:btn.dataset.lane,team:'',rep:'',start:null,end:null,context:false});
        render(el,p);
        el.querySelector('[aria-pressed=true]')?.focus();
      } else if (btn.dataset.action && output.firstElementChild) {
        separateView(output.innerHTML,btn.dataset.action==='print',notify);
      }
    };
    root.onchange=e=>{
      const field=e.target.dataset.field;
      if (!field) return;
      p[field]=field==='context'?e.target.checked:e.target.value;
      if (field==='team') {
        p.rep='';
        render(el,p);
        el.querySelector('[data-field=team]')?.focus();
      } else refresh();
    };
    refresh();
  }
  window.CGEmployee={render,report};
})();
