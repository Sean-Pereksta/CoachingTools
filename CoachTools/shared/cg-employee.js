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

  function reviews(rows) {
    if (!rows.length) return null;
    const yes=rows.filter(r=>r.readFlag==='yes').length;
    const no=rows.filter(r=>r.readFlag==='no').length;
    const unknown=rows.length-yes-no;
    return {state:no?'unread':unknown?'unknown':'reviewed',yes,no,unknown,
      text:yes+' reviewed, '+no+' unreviewed'+(unknown?', '+unknown+' unknown':'')};
  }
  // Self-contained headset symbols survive printing and detached presentations.
  function headset(review,x,y) {
    if (!review) return '';
    const {state,text}=review;
    const color={unread:'#b5243d',reviewed:'#087656',unknown:'#667480'}[state];
    const symbol=state==='reviewed'?'<path d="M-4 1l3 3 6-7"/>':
      state==='unread'?'<path d="M0 -4V1 M0 5v.2"/>':'<text y="5" fill="#455665" stroke="none">?</text>';
    return `<g transform="translate(${x} ${y})" data-review="${state}" stroke="${color}" stroke-width="2.5"
      stroke-linecap="round" stroke-linejoin="round" fill="none"><title>${text}</title>
      <path d="M-10 1v-2a10 10 0 0 1 20 0v2"/><rect x="-12" y="0" width="4" height="8" rx="2"/>
      <rect x="8" y="0" width="4" height="8" rx="2"/>${symbol}</g>`;
  }
  // Compare only adjacent completed weeks. Compute before splitting long charts.
  const swingColor=d=>d>0?'#087252':d<0?'#b12240':'#536778';
  const rounded=d=>Math.abs(d)<.0005?0:d;
  function weeklyMoves(points){
    return points.map((p,i)=>{
      const prev=points[i-1];
      return p.complete&&prev?.complete&&valid(p.rate)&&valid(prev.rate)&&
        Date.parse(p.week)-Date.parse(prev.week)===604800000?rounded(p.rate-prev.rate):null;
    });
  }
  function movementSummary(points){
    const rows=points.filter(p=>p.complete&&valid(p.rate));
    if(rows.length<2)return '';
    let up=0,down=0,flat=0,reversals=0,previous=0,best=null,worst=null;
    weeklyMoves(points).forEach((value,i)=>{
      if(value===null){previous=0;return;}
      if(value===0){flat++;return;}
      const sign=Math.sign(value);
      if(previous&&sign!==previous)reversals++;
      previous=sign;
      if(value>0){up++;if(!best||value>best.value)best={value,week:points[i].week};}
      else{down++;if(!worst||value<worst.value)worst={value,week:points[i].week};}
    });
    if(!up&&!down&&!flat)return '<p>No consecutive completed weeks to compare.</p>';
    const net=rounded(rows.at(-1).rate-rows[0].rate);
    const rates=rows.map(p=>p.rate);
    const headline=reversals>1?'The direction changed '+reversals+' times':up&&down?'Both gains and declines':up?'Weekly gains':down?'Weekly declines':'No weekly change';
    const extreme=(label,item)=>item?'<span>'+label+' <b style="color:'+swingColor(item.value)+'">'+pp(item.value)+'</b> on '+short(item.week)+'</span>':'';
    return '<section class="cge-movement" aria-label="Week-to-week movement"><div><strong>'+headline+'</strong>'+
      '<span class="cge-net" style="color:'+swingColor(net)+'">'+pp(net)+' overall</span></div>'+
      '<div class="cge-counts"><span>Completed weeks</span><b class="cge-up">&#8599; '+up+' up</b><b class="cge-down">&#8600; '+down+' down</b>'+
      (flat?'<b>'+flat+' flat</b>':'')+'<span>Range '+pct(Math.min(...rates))+' to '+pct(Math.max(...rates))+'</span></div>'+
      '<div class="cge-extremes">'+extreme('Largest rise',best)+extreme('Largest drop',worst)+'</div></section>';
  }
  function discussion(points){
    const moves=weeklyMoves(points);
    if(!moves.some(v=>v>0)||!moves.some(v=>v<0))return '';
    return '<p class="cge-prompt">What went differently in your strongest weeks, and what could you repeat next week?</p>';
  }
  function trendCharts(m,showDates){
    const moves=weeklyMoves(m.points),scale=bounds(m.points,m.goal);
    let html='';
    for(let i=0;i<m.points.length;i+=12){
      const part=m.points.slice(i,i+12).map((p,j)=>({...p,dates:showDates?p.dates:[],move:moves[i+j]}));
      html+=chart(part,m.goal,showDates?m.changes:[],scale);
    }
    return html;
  }

  function chart(points, goal, changes, bounds, session=false) {
    const width = 920, left = 82, right = width-58, top = 38, base = 172;
    const x = i => points.length===1 ? (left+right)/2 : left + i*(right-left)/(points.length-1);
    const [lo,hi] = bounds;
    const y = n => base-(n-lo)/(hi-lo)*(base-top);
    const guide = [lo,(hi+lo)/2,hi].map(v =>
      `<path d="M62 ${y(v)}H899" stroke="#d8e3e9"/><text x="55" y="${y(v)+5}" text-anchor="end">${pct(v)}</text>`).join('');
    const target = valid(goal) ? `<path d="M62 ${y(goal)}H899" stroke="#93520a" stroke-width="2" stroke-dasharray="7 6"/>` : '';
    const ink=i=>!session?swingColor(points[i].move):i>3?'var(--cge-after-ink)':'#1762ad';
    const path=points.map((p,i)=>valid(p.rate)&&valid(points[i-1]?.rate)?
      `<line x1="${x(i-1)}" y1="${y(points[i-1].rate)}" x2="${x(i)}" y2="${y(p.rate)}" stroke="${ink(i)}" stroke-width="3.5" stroke-linecap="round"/>`:'').join('');
    const marks = points.map((p,i) => {
      const at=x(i), height=y(p.rate), shift=changes.some(c=>c.week===p.week);
      const dot = valid(p.rate) ? `
        ${shift?`<circle cx="${at}" cy="${height}" r="10" fill="none" stroke="#164777" stroke-width="2"/>`:''}
        <circle cx="${at}" cy="${height}" r="6" fill="${session&&i===3?'#984a00':ink(i)}" stroke="white" stroke-width="2"/>
        <text x="${at}" y="${height-15}" font-weight="700" stroke="white" stroke-width="5" paint-order="stroke">${pct(p.rate)}</text>` : '';
      const diamond=`<path d="M${at} 182l8 8-8 8-8-8Z" fill="#984a00"/>`;
      const marker=!p.dates.length?'':session?diamond:
        `<a role="button" tabindex="0" data-cge-date="${p.dates[0]}" aria-label="Compare around coaching on ${date(p.dates[0])}">
          <title>${p.dates.map(date).join(', ')}</title><rect x="${at-16}" y="178" width="32" height="24" fill="transparent"/>${diamond}</a>`;
      let delta='';
      if(!session){
        const value=p.move;
        const label=valid(value)?(value>0?'&#8593; ':value<0?'&#8595; ':'')+pp(value).replace(' pp',''):p.complete?'&#8212;':'Open';
        const fill=value>0?'#daf5e9':value<0?'#ffe2e7':'#edf1f5';
        delta='<g class="cge-delta"><title>'+(!p.complete?'Week still open':valid(value)?pp(value)+' from prior week':'No comparison')+'</title>'+
          '<rect x="'+(at-33)+'" y="244" width="66" height="26" rx="8" fill="'+fill+'"/>'+
          '<text x="'+at+'" y="262" font-weight="700" fill="'+swingColor(value)+'">'+label+'</text></g>';
      }
      return `<g text-anchor="middle">${dot}${marker}${delta}
        <text x="${at}" y="212">${short(p.week)}</text>
        <text x="${at}" y="233" fill="#506177">${valid(p.rate)?count(p.den):'-'}</text>
        ${headset(p.review,at,session?257:291)}</g>`;
    }).join('');
    const qa=points.some(p=>p.review), h=(qa?278:246)+(session?0:34);
    const leftEdge=(x(2)+x(3))/2, rightEdge=(x(3)+x(4))/2;
    const shade=session?`<rect x="61" width="${leftEdge-61}" height="${h}" rx="10" fill="#e1f0ff"/>
      <rect x="${leftEdge}" width="${rightEdge-leftEdge}" height="${h}" fill="#fff3d8"/>
      <rect x="${rightEdge}" width="${900-rightEdge}" height="${h}" rx="10" fill="var(--cge-after-fill)"/>
      <path d="M${x(3)} 0V183" stroke="#ae6000" stroke-dasharray="4 5" stroke-width="2"/>`:'';
    return `<div class="cge-scroll" tabindex="0" role="region" aria-label="Weekly trend starting ${date(points[0].week)}">
      <svg viewBox="0 0 920 ${h}" fill="#17344d" font-size="15">
        ${shade}
        ${guide}${target}${path}
        ${marks}<text x="55" y="212" text-anchor="end">Week</text><text x="55" y="233" text-anchor="end">Count</text>
        ${session?'':'<text x="45" y="262" text-anchor="end" font-size="13">± pp</text>'}
        ${qa?'<text x="45" y="'+(session?262:296)+'" text-anchor="end">Review</text>':''}
      </svg></div>`;
  }

  const lanes = { retail:'Retail', referral:'Referral' };
  const metrics = [
    ['consumerRate','Cash Appointment Rate','Opportunities'],
    ['wiperRate','Wiper Rate','Jobs'],
    ['callQuality','Call Quality','Evaluations']
  ];
  const kinds = [
    ['progress','Weekly ups and downs'],
    ['endpoints','First and latest week bars'],
    ['months','Monthly progress'],
    ['coaching','Before and after coaching'],
    ['goal','Progress toward goal']
  ];
  const iso = s => /^\d{4}-\d\d-\d\d$/.test(s) && valid(Date.parse(s)) &&
    new Date(s).toISOString().slice(0,10)===s;
  const monthFmt=new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
  const month=week=>monthFmt.format(new Date(week+'T00:00:00Z'));
  const eligible=lane=>metrics.filter(([key])=>lane==='retail'||key!=='consumerRate');
  const difference=(a,b)=>valid(a)&&valid(b)?b-a:null;
  const hero=(lane,rep,a,b)=>`<div class="cge-hero"><span>${lanes[lane]} · Performance conversation</span>
    <h1>${esc(rep)}</h1><p>${range(a,b)}</p></div>`;
  const bounds=(points,goal)=>{
    const v=points.map(p=>p.rate).concat(goal).filter(valid);
    return v.length?[Math.max(0,Math.floor((Math.min(...v)-.06)*10)/10),
      Math.ceil((Math.max(...v)+.06)*10)/10]:[0,1];
  };
  const stats=items=>'<dl>'+items.map(([label,value,sub])=>
    `<div><dt>${label}</dt><dd>${value}</dd>${sub?'<small>'+sub+'</small>':''}</div>`).join('')+'</dl>';
  const reviewKey='<p class="cge-review-key"><b>Headsets</b> <span>Red ! &nbsp; At least one unreviewed</span> <span>Green ✓ &nbsp; All reviewed</span> <span>Gray ? &nbsp; Unknown status</span></p>';
  function safeEvent(e,rep){
    return e.rep===rep && iso(e.date) &&
      !/\b(corrective|disciplin\w*|warnings?|verbal|written|final|vw|ww|fww)\b/i
        .test([e.types,e.desc,e.raw?.correctiveType,e.raw?.coachingType,e.raw?.Corrective].join(' '));
  }

  // Only return display-safe numbers, dates and fixed labels. Never serialize
  // event payloads or identifiers, team aggregates, coach names or free text.
  function projection(D,{lane,team,rep,start,end,asOf,context,selected}) {
    if (!Object.hasOwn(lanes,lane)||!rep||!iso(start)||!iso(end)||start>end) return null;
    const a=D.sun(start), b=D.add(D.sun(end),6), weeks=D.weeks(a,b);
    if (!weeks.length||!D.reps(lane,team,a,b).includes(rep)) return null;
    const pa=D.add(a,-7*weeks.length),pb=D.add(a,-1);
    const cards=eligible(lane).filter(([k])=>!selected||selected.includes(k)).map(([key,title,label])=>{
      const quality=key==='callQuality';
      const unit=lane==='referral'&&key==='wiperRate'?'Asks':label;
      const clean=p=>({num:p.n,den:p.d,rate:p.rate});
      const period=(s,t)=>clean(D.period(lane,team,key,s,t,rep));
      const review=week=>quality?reviews(D.evidence?.(lane,team,rep,week)?.qa||[]):null;
      const events=context?D.events(lane,team,key,a,b,rep).filter(e=>safeEvent(e,rep)&&e.date<=asOf):[];
      // Same-day sessions share the same comparison window and have no private labels.
      const dates=[...new Set(events.map(e=>e.date))].sort();
      const points=weeks.map(week=>{
        const through=D.add(week,6);
        return {week,...period(week,through),complete:through<=asOf,review:review(week),
          dates:dates.filter(day=>day>=week&&day<=through)};
      });
      const changes=D.turns(key,points.filter(p=>p.complete).map(p=>({
        week:p.week,n:p.num,d:p.den,rate:p.rate
      })));
      const comparisons=D.session?dates.map(day=>{
        const event=events.find(e=>e.date===day);
        const s=D.session(lane,team,key,event,asOf);
        const rows=s.points.map(q=>({week:q.week,...clean(q),review:review(q.week),
          dates:q.week===event.week?[day]:[]}));
        const overlap=events.some(e=>e!==event&&e.date>=rows[0]?.week&&e.date<=D.add(rows.at(-1)?.week,6));
        return {day,points:rows,change:s.change,direction:s.direction,pending:s.pending,low:s.low,overlap,
          before:{...clean(s.before),weeks:s.before.weeks},after:{...clean(s.after),weeks:s.after.weeks}};
      }):[];
      return {key,title,unit,points,changes,comparisons,goal:D.goal(lane,key),current:period(a,b),
        prior:period(pa,pb),minimum:quality?3:10};
    });
    return {a,b,pa,pb,cards};
  }

  function comparison(m,c) {
    const countLine=q=>count(q.den)+' '+m.unit.toLowerCase()+' · '+q.weeks+'/3 weeks';
    const note=[c.pending?'Follow-up is still open.':'',c.low?'Limited volume or incomplete weeks.':'',
      c.overlap?'Other coaching falls within this window.':''].filter(Boolean).join(' ');
    const rounded=valid(c.change)?Number((c.change*100).toFixed(2)):null;
    const shown=rounded===null?'Unavailable':(rounded>0?'+':'')+rounded.toFixed(Number.isInteger(rounded*10)?1:2)+' pp';
    const explanation=rounded===null
      ? (!(c.before.den>0)?'No measured baseline':'No measured follow-up')+' · Excluded from gains and declines'
      : rounded===0?'No measured change':'Weighted difference';
    return `<div class="cge-comparison" data-direction="${c.direction}"><span class="cge-kicker">Coaching · ${date(c.day)}</span>
      <h3>Observed change after coaching</h3>
      ${stats([['Before coaching',pct(c.before.rate),countLine(c.before)],
        ['After coaching',pct(c.after.rate),countLine(c.after)],
        ['Observed change',shown,explanation]])}
      <p>Three complete weeks on each side. The gold coaching week stays out of the comparison.
        ${valid(m.goal)?'Dashed line · Goal '+pct(m.goal)+'.':''}</p>
      ${chart(c.points,m.goal,[],bounds(c.points,m.goal),true)}
      ${c.points.some(p=>p.review)?reviewKey:''}
      <p>${note} This comparison describes movement after coaching. Other factors can also affect results.</p>
    </div>`;
  }

  function metricCard(m) {
    const {points,goal,current,prior,unit,minimum,changes,comparisons}=m;
    const measured=points.filter(p=>valid(p.rate)).length,dates=points.flatMap(p=>p.dates);
    const charts=trendCharts(m,true);
    const turns=changes.map(c=>`<li><strong>${date(c.week)} · ${pp(c.change)}</strong> &nbsp;
      ${pct(c.before.rate)} (n = ${count(c.before.d)}) → ${pct(c.after.rate)} (n = ${count(c.after.d)})</li>`).join('');
    const qa=m.key==='callQuality';
    const buttons=dates.map(day=>`<button type="button" data-cge-date="${day}" aria-pressed="false">◆ ${date(day)}</button>`).join('');
    return `<section class="cge-panel" data-employee-metric="${m.key}">
      <h2>${m.title}</h2>
      ${dates.length?`<div class="cge-choices"><strong>Coaching dates</strong><span>Select a date to compare before and after.</span>
        <div class="cge-actions">${buttons}</div></div>`:''}
      <div class="cge-normal">
        ${dates.length?'<p class="cge-print-dates">Coaching dates · '+dates.map(date).join(' · ')+'</p>':''}
        ${stats([['Period result',pct(current.rate)],['Goal',pct(goal)],
          ['Vs previous period',pp(difference(prior.rate,current.rate))],[unit,count(current.den)]])}
        <p>Previous period &nbsp; ${pct(prior.rate)} · ${count(prior.den)} ${unit.toLowerCase()} &nbsp; / &nbsp;
        ${measured} of ${points.length} selected weeks measured</p>
        ${measured?`<p class="cge-key">● Weekly result ${valid(goal)?'<span>┄ Goal '+pct(goal)+'</span>':''}
          ${changes.length?' ◎ Sustained shift':''} ${dates.length?' ◆ Coaching':''}</p>
          ${movementSummary(points)}${charts}<small>Arrows compare consecutive completed weeks in percentage points (pp). Overall compares the first and last measured completed weeks.</small>${discussion(points)}${qa?reviewKey:''}
          ${turns?`<h3>Sustained shifts</h3><ul>${turns}</ul>`:''}
          <p class="cge-rule">A shift starts when two weeks together move at least 5 percentage points from the previous two weeks.
          Both newer weeks must move in that direction. Each of the four completed weeks needs at least
          ${minimum} ${unit.toLowerCase()}.</p>
          <details><summary>Weekly numbers</summary><table><thead><tr><th>Week of</th><th>Result</th>
          <th>${unit}</th>${qa?'<th>Monitor reviews</th>':''}</tr></thead><tbody>${points.map(p=>`<tr><td>${date(p.week)}${p.complete?'':' (open)'}</td>
          <td>${pct(p.rate)}</td><td>${count(p.den)}</td>${qa?'<td>'+esc(p.review?.text||'-')+'</td>':''}</tr>`).join('')}</tbody></table></details>`
          : '<p>No measured results in these weeks.</p>'}
      </div>
      ${comparisons.map(c=>`<div hidden data-cge-comparison="${c.day}"><div class="cge-actions"><button type="button" data-cge-back>← Back to full trend</button></div>${comparison(m,c)}</div>`).join('')}
    </section>`;
  }

  function report(D, options) {
    const data=projection(D,options);
    if(!data) return '';
    const {a,b,pa,pb,cards}=data;
    return `<article class="cge-report">${hero(options.lane,options.rep,a,b)}
      <p class="cge-caption">Weighted results across Sunday-Saturday reporting weeks.
        Change compares with ${range(pa,pb)}. One pp is one percentage point.
        A dash means no measurement.${b>options.asOf?' The selected period includes weeks still open as of '+date(options.asOf)+'.':''}</p>
      ${cards.map(metricCard).join('')}</article>`;
  }

  function activateCharts(root) {
    function choose(control){
      const panel=control.closest('[data-employee-metric]');
      if(!panel)return;
      const day=control.dataset.cgeDate||'';
      const previous=panel.querySelector('button[aria-pressed=true]');
      const views=[...panel.querySelectorAll('[data-cge-comparison]')];
      if(day&&!views.some(v=>v.dataset.cgeComparison===day))return;
      const normal=panel.querySelector('.cge-normal');
      normal.hidden=!!day;
      for(const v of views)v.hidden=v.dataset.cgeComparison!==day;
      for(const b of panel.querySelectorAll('button[data-cge-date]')) b.setAttribute('aria-pressed',String(b.dataset.cgeDate===day));
      const active=day?views.find(v=>!v.hidden):normal;
      const focus=day?active.querySelector('button'):previous;
      focus?.focus({preventScroll:true});
      if(panel.getBoundingClientRect().top<60)panel.scrollIntoView({block:'start'});
    }
    root.addEventListener('click',e=>{
      const control=e.target.closest('[data-cge-date],[data-cge-back]');
      if(control){e.preventDefault();choose(control);}
    });
    root.addEventListener('keydown',e=>{
      const control=e.target.closest('a[data-cge-date]');
      if(control&&['Enter',' '].includes(e.key)){e.preventDefault();choose(control);}
    });
  }


  function bars(rows,unit){
    return '<div class="cge-bars">'+rows.map(q=>
      `<div><strong>${q.name}</strong><span><i style="width:${Math.min(100,q.rate*100)}%"></i></span>
      <b>${pct(q.rate)}</b><small>${count(q.den)} ${unit.toLowerCase()}</small></div>`).join('')+'</div>';
  }
  function summary(D,options){
    const {lane,rep,sections,context,sessions}=options;
    const data=projection(D,{...options,context:context&&sections.includes('coaching')});
    if(!data)return '';
    const pages=[];
    for(const m of data.cards){
      const measured=m.points.filter(p=>p.complete&&valid(p.rate));
      const first=measured[0],last=measured.at(-1);
      function page(title,body){
        pages.push(`<section class="cge-panel cge-slide" tabindex="-1"><span class="cge-kicker">${esc(rep)} · ${m.title}</span>
          <h2>${title}</h2>${body}</section>`);
      }
      if(first&&sections.includes('progress')){
        const phrase=first===last?'One complete measured week':
          `From ${pct(first.rate)} to ${pct(last.rate)}`;
        page(phrase,movementSummary(m.points)+trendCharts(m,false)+
          '<small>Arrows compare consecutive completed weeks in percentage points (pp). Overall compares the first and last measured completed weeks. '+
          (valid(m.goal)?'Dashed line marks the '+pct(m.goal)+' goal.':'')+'</small>'+
          (m.key==='callQuality'?reviewKey:'')+discussion(m.points));
      }
      if(first&&sections.includes('endpoints')){
        const ends=first===last?[first]:[first,last];
        page('First and latest measured weeks',
          bars(ends.map(p=>({...p,name:date(p.week)})),m.unit)+
          '<p>'+(first===last?'One completed week has a measurement.':pp(rounded(last.rate-first.rate))+' from the first measured week to the latest.')+'</p>');
      }
      if(first&&sections.includes('months')){
        const byMonth=new Map();
        for(const p of measured){
          const k=month(p.week),r=byMonth.get(k)||{name:k,num:0,den:0,weeks:0};
          r.num+=p.num;r.den+=p.den;r.weeks++;byMonth.set(k,r);
        }
        const rows=Array.from(byMonth.values(),v=>({...v,name:v.name+' · '+v.weeks+' wk',rate:v.num/v.den}));
        for(let i=0;i<rows.length;i+=6)page('Month by month',bars(rows.slice(i,i+6),m.unit)+
          '<p>Results combine measured, completed weeks by their Sunday start date. The selected range may include only part of a month.</p>');
      }
      if(sections.includes('coaching'))for(const c of m.comparisons){
        if(sessions&&!sessions.includes(m.key+'|'+c.day)) continue;
        const movement=valid(c.change)?`Your measured result went from ${pct(c.before.rate)} to ${pct(c.after.rate)}.`:
          'This session has no comparable result on one or both sides.';
        page('Around our '+date(c.day)+' coaching','<p>'+movement+'</p>'+comparison(m,c));
      }
      if(sections.includes('goal')&&valid(m.current.rate)&&valid(m.goal)){
        const gap=m.current.rate-m.goal;
        page(Math.abs(gap)<.0005?'At goal':Math.abs(gap*100).toFixed(1)+' points '+(gap>0?'above':'below')+' goal',
          stats([['Selected period',pct(m.current.rate)],['Goal',pct(m.goal)],['Previous period',pct(m.prior.rate)],[m.unit,count(m.current.den)]])+
          `<p>The selected period combines ${count(m.current.den)} ${m.unit.toLowerCase()} from ${range(data.a,data.b)}. Previous period covers ${range(data.pa,data.pb)}.</p>`+
          '<h3>Looking ahead</h3><p>What helped you most? What is one thing we should practice or keep doing next week?</p>');
      }
    }
    if(!pages.length)return '';
    return `<article class="cge-report cge-deck">${hero(lane,rep,data.a,data.b)}
      <nav aria-label="Presentation pages" class="cge-actions"><button type="button" data-move="-1">← Previous</button>
      <span role="status"></span><button type="button" data-move="1">Next →</button></nav>${pages.join('')}</article>`;
  }

  function activateDeck(win){
    const doc=win.document,deck=doc.querySelector('.cge-deck');
    if(!deck)return;
    const slides=Array.from(deck.querySelectorAll('.cge-slide'));
    const [prev,next]=deck.querySelectorAll('[data-move]');
    let index=0;
    function show(i,focus=true){
      index=Math.max(0,Math.min(slides.length-1,i));
      slides.forEach((s,n)=>s.hidden=n!==index);
      prev.disabled=index===0;
      next.disabled=index===slides.length-1;
      deck.querySelector('[role=status]').textContent='Page '+(index+1)+' of '+slides.length;
      if(focus){slides[index].focus({preventScroll:true});win.scrollTo(0,0);}
    }
    prev.onclick=()=>show(index-1);next.onclick=()=>show(index+1);
    doc.addEventListener('keydown',e=>{
      if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();show(index+(e.key==='ArrowRight'?1:-1));}
    });
    show(0,false);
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
    activateCharts(doc);
    activateDeck(win);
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


  function employeeLabels(D,lane,team,names,through){
    const latest=new Map();
    for(const r of D.sources()[lane]){
      if(team&&r.Sheet!==team)continue;
      const day=D.day(r._d);
      if(!day||day>through)continue;
      const old=latest.get(r.Name);
      if(!old||day>old.day)latest.set(r.Name,{day,teams:new Set([r.Sheet])});
      else if(day===old.day)old.teams.add(r.Sheet);
    }
    return names.map(name=>({name,label:name+' - '+(Array.from(latest.get(name)?.teams||[]).sort().join(' / ')||'Coach unavailable')}));
  }
  function render(el,params={}){
    nativePrintHooks();
    const D=window.CGData,p=params;
    if(!Object.hasOwn(lanes,p.lane))p.lane='';
    p.team??='';
    const lane=p.lane,asOf=p.asOf||window.CG?.scope?.asOf||D.day(new Date());
    const latest=lane&&D.latest(lane,p.team);
    const lastComplete=D.add(D.sun(D.add(asOf,1)),-1);
    const latestEnd=latest&&D.add(D.sun(latest),6);
    const end=latestEnd&&latestEnd<lastComplete?latestEnd:lastComplete;
    if(lane){p.end??=end;p.start??=D.add(D.sun(end),-49);}
    const names=lane?D.reps(lane,p.team,D.earliest(lane,p.team)||p.start,latestEnd||p.end):[];
    const presets=Object.entries(lanes).map(([key,title])=>
      `<button type="button" data-lane="${key}" aria-pressed="${key===lane}"><strong>${title}</strong>
      <span>${key==='retail'?'Cash Appointment Rate · ':''}Wiper Rate · Call Quality</span></button>`).join('');
    const teamChoices=lane?D.teams(lane):[];
    p.selected??=eligible(lane).map(([key])=>key);
    p.sections??=kinds.map(([key])=>key).filter(key=>key!=='endpoints');
    const checks=(field,choices,selected)=>choices.map(([k,t])=>
      `<label><input type="checkbox" data-choice="${field}" value="${esc(k)}" ${selected.includes(k)?'checked':''}> ${esc(t)}</label>`).join('');
    el.innerHTML=`<div class="cge">
      <section class="cge-panel cge-controls" aria-label="Employee View setup">
        <h2>Choose a performance preset</h2>
        <p>Choose an employee to review their results or start a screen-sharing presentation.</p>
        <div class="cge-presets">${presets}</div>
        ${lane?`<div class="cge-fields cge-people">
          <label>Team<select data-field="team"><option value="">All teams</option>
            ${teamChoices.map(t=>`<option ${t===p.team?'selected':''}>${esc(t)}</option>`).join('')}</select></label>
          <div class="cge-find"><label>Search employee or coach<input type="search" autocomplete="off" data-find placeholder="Type a name" aria-controls="cge-matches"></label>
          <div id="cge-matches" hidden></div></div>
          <label>Employee<select data-field="rep"></select></label>
        </div><p>Names show the latest weekly coach through the selected end week.</p>
        <section class="cge-launch" aria-label="Employee presentation">
          <div><span>SCREEN SHARING</span><h3>Employee presentation</h3><p data-deck-info></p></div>
          <div><button type="button" data-action="summary"><svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4M7 21h10M10 7l5 3-5 3Z"/></svg>Start presentation</button>
          <button type="button" data-configure-show>Choose metrics and slides &#8595;</button></div>
        </section>
        <div class="cge-fields">
          <label>First week containing<input type="date" data-field="start" value="${esc(p.start)}"></label>
          <label>Last week containing<input type="date" data-field="end" value="${esc(p.end)}"></label>
        </div>
        <label class="cge-context"><input type="checkbox" data-field="context" ${p.context?'checked':''}> Include relevant coaching dates and before/after comparisons</label>
        <p>Dates expand to whole reporting weeks. Present and print open a separate employee-only report.</p>
        <div class="cge-actions"><button type="button" data-action="present">Present full report</button>
          <button type="button" data-action="print">Print or save PDF</button></div>
        <section class="cge-builder" tabindex="-1"><span class="cge-kicker">Presentation settings</span><h3>Choose what to share</h3>
          <p>Choose a path through the results. Each page covers one metric and one topic. Use the arrow keys to advance. Print includes every selected page.</p>
          <fieldset><legend>Metrics</legend>${checks('selected',eligible(lane),p.selected)}</fieldset>
          <fieldset><legend>Topics</legend>${checks('sections',kinds,p.sections)}</fieldset>
          <div class="cge-session-choices"></div>
          <div class="cge-actions"><button type="button" data-action="start-selected">Start presentation with these slides</button></div>
        </section>`:''}
        <p role="status"></p>
      </section><div class="cge-output"></div></div>`;
    const root=el.querySelector('.cge'),output=root.querySelector('.cge-output');
    const notify=msg=>root.querySelector('[role=status]').textContent=msg;
    activateCharts(output);
    const search=root.querySelector('[data-find]'),matches=root.querySelector('#cge-matches'),picker=root.querySelector('[data-field=rep]');
    let choices=[];
    function populate(){
      const through=iso(p.end)?D.add(D.sun(p.end),6):asOf;
      choices=employeeLabels(D,lane,p.team,names,through);
      picker.innerHTML='<option value="">Choose a person</option>'+choices.map(({name,label})=>
        `<option value="${esc(name)}" ${name===p.rep?'selected':''}>${esc(label)}</option>`).join('');
    }
    function match(){
      const q=search.value.trim().toLowerCase();
      const visible=choices.filter(x=>x.label.toLowerCase().includes(q)).slice(0,30);
      matches.hidden=!q;
      matches.innerHTML=visible.map(x=>`<button type="button" data-person="${esc(x.name)}">${esc(x.label)}</button>`).join('')||'<p>No matches in this team.</p>';
    }
    if(lane){
      populate();
      search.oninput=search.onfocus=match;
      root.querySelector('.cge-find').onfocusout=e=>{if(!e.currentTarget.contains(e.relatedTarget))matches.hidden=true;};
      root.querySelector('.cge-find').onkeydown=e=>{
        if(e.key==='Escape'){matches.hidden=true;search.focus();matches.hidden=true;return;}
        if(matches.hidden)return;
        if(e.key==='Enter'&&e.target===search){e.preventDefault();matches.querySelector('button')?.click();}
        if(['ArrowDown','ArrowUp'].includes(e.key)){
          e.preventDefault();
          const options=[search,...matches.querySelectorAll('button')];
          options[Math.max(0,Math.min(options.length-1,options.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)))].focus();
        }
      };
    }
    function configure(){
      const box=root.querySelector('.cge-session-choices');
      if(!box)return;
      const options=[...output.querySelectorAll('[data-cge-comparison]')].flatMap(v=>{
        const key=v.closest('[data-employee-metric]').dataset.employeeMetric;
        if(!p.selected.includes(key))return [];
        const day=v.dataset.cgeComparison;
        return [[key+'|'+day,metrics.find(([m])=>m===key)[1]+' · '+date(day)]];
      });
      const chosen=eligible(lane).filter(([k])=>p.selected.includes(k)).map(([,name])=>name);
      root.querySelector('[data-deck-info]').textContent=output.firstElementChild?
        p.rep+' · '+(chosen.join(', ')||'Choose a metric below')+'. Opens in a separate window.':
        'Choose an employee and reporting dates to start.';
      if(!p.sections.includes('coaching'))box.innerHTML='';
      else if(!p.context)box.innerHTML='<p>Enable “Include relevant coaching dates” above to add comparison pages.</p>';
      else if(!options.length)box.innerHTML='<p>No shareable coaching dates in these weeks for the chosen metrics.</p>';
      else box.innerHTML='<fieldset><legend>Coaching dates to present</legend>'+checks('sessions',options,p.sessions||options.map(([k])=>k))+'</fieldset>';
    }
    function refresh(){
      let msg='',html='';
      if(lane){
        if(!names.length)msg='No employees found. Check the team and imported weekly files.';
        else if(!names.includes(p.rep))msg='Select an employee to see their results.';
        else if(!iso(p.start)||!iso(p.end)||p.start>p.end)msg='Choose a start date on or before the end date.';
        else{
          html=report(D,{lane,team:p.team,rep:p.rep,start:p.start,end:p.end,asOf,context:p.context});
          if(!html)msg='No records for this person in these weeks. Try another date range or team.';
        }
      }
      output.innerHTML=html;
      root.querySelectorAll('[data-action]').forEach(b=>b.disabled=!html);
      configure();
      notify(msg);
    }
    root.onclick=e=>{
      const btn=e.target.closest('button');
      if(!btn)return;
      if(btn.hasAttribute('data-configure-show')){
        const settings=root.querySelector('.cge-builder');
        settings.focus({preventScroll:true});
        settings.scrollIntoView({block:'start'});
        return;
      }
      if(btn.dataset.lane&&btn.dataset.lane!==lane){
        Object.assign(p,{lane:btn.dataset.lane,team:'',rep:'',start:null,end:null,context:false,selected:null,sessions:null});
        render(el,p);
        el.querySelector('[aria-pressed=true]')?.focus();
      }else if(btn.dataset.person){
        picker.value=btn.dataset.person;
        picker.dispatchEvent(new Event('change',{bubbles:true}));
        picker.focus();
      }else if(btn.dataset.action&&output.firstElementChild){
        const story=['summary','start-selected'].includes(btn.dataset.action);
        const html=story?summary(D,{...p,asOf}):output.innerHTML;
        if(!html){notify('Select a metric and a topic with measured results or an available coaching date.');root.querySelector('[role=status]').scrollIntoView({block:'center'});return;}
        notify('');
        separateView(html,btn.dataset.action==='print',notify);
      }
    };
    root.onchange=e=>{
      const {field,choice}=e.target.dataset;
      if(choice){
        p[choice]=Array.from(root.querySelectorAll('[data-choice="'+choice+'"]:checked'),b=>b.value);
        if(choice!=='sessions')configure();
        notify('');
        return;
      }
      if(!field)return;
      p[field]=field==='context'?e.target.checked:e.target.value;
      if(field==='team'){
        p.rep='';p.sessions=null;
        render(el,p);el.querySelector('[data-field=team]')?.focus();
      }else{
        if(field==='rep'){search.value='';matches.hidden=true;}
        if(field==='end')populate();
        if(field!=='context')p.sessions=null;
        refresh();
      }
    };
    refresh();
  }
  window.CGEmployee={render,report,summary,employeeLabels};
})();

