(function () {
  'use strict';

  const finite = Number.isFinite;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  }[c]));
  const pct = v => finite(v) ? (v*100).toFixed(1)+'%' : '—';
  const num = v => finite(v) ? v.toLocaleString(undefined,{maximumFractionDigits:2}) : '—';
  const sign = v => v>0 ? '+' : '';
  const tone = v => v>0 ? 'd-up' : v<0 ? 'd-down' : '';
  const pp = v => finite(v) ? `<b class="${tone(v)}">${sign(v)}${(100*v).toFixed(2)} pp</b>` : '—';
  const date = d => d ? d.slice(5).replace('-','/') : '—';
  const laneLabel = l => l==='retail' ? 'Retail' : 'Referral';
  const count = p => p?.d>0 ? num(p.n)+' / '+num(p.d) : 'No volume';
  const result = p => pct(p?.rate)+'<small>'+count(p)+'</small>';
  const statuses = {open:'Still open',missed:'Missed',missing:'Unverified',met:'In time'};
  const ratio = (a,b) => b ? pct(a/b) : '—';
  const unit = (l,m) => m==='callQuality' ? 'QA score sum / evaluations'
    : m.endsWith('Rate') && m!=='wiperRate' ? 'Appointments / '+m.replace('Rate','')+' opportunities'
    : l==='retail' ? 'Wiper count / jobs' : 'Accepted / asked';
  const card = content => '<section class="d-card">'+content+'</section>';
  const grid = content => '<div class="d-grid">'+content+'</div>';
  const tag = text => '<span class="d-tag">'+esc(text)+'</span>';
  const empty = text => '<p>'+esc(text)+'</p>';
  const option = (v,t,x) => `<option value="${esc(v)}"${v===x?' selected':''}>${esc(t)}</option>`;
  const select = (field,label,items,x) => `<label>${label}<select data-field="${field}">${items.map(([v,t])=>option(v,t,x)).join('')}</select></label>`;
  const input = (f,t,v,type='date',extra='') => `<label>${t}<input type="${type}" data-field="${f}" value="${esc(v)}" ${extra}></label>`;
  const sorted = (rows,get,dir) => [...rows].sort((a,b)=>{
    const x=get(a), y=get(b), missing=z=>z==null || z==='' || Number.isNaN(z);
    if(missing(x)||missing(y)) return Number(missing(x))-Number(missing(y));
    return dir*(typeof x==='number' ? x-y : String(x).localeCompare(String(y),undefined,{numeric:true}));
  });

  function render(el,tab,p={}) {
    const D=window.CGData, CG=window.CG, commands=[];
    const today=D.day(new Date());
    const lanes=D.lanes();
    const teams=[...new Set(lanes.flatMap(l=>D.teams(l)))].sort((a,b)=>a.localeCompare(b));
    const s={...CG.scope,...p.dScope};
    if(!teams.includes(s.team)) s.team='';
    const active=lanes.filter(l=>!s.team||D.teams(l).includes(s.team));
    if(!active.length) {
      el.innerHTML='<div class="cgd">'+card('<h2>Bring in your weekly results</h2><p>Choose Retail or Referral weekly data in Timelines. Add documented coaching and QA for follow-up and quality results.</p>')+'</div>';
      return;
    }
    if(!active.includes(s.lane)) s.lane=active[0];
    const extra=['insuranceRate','commercialRate'];
    const available=l=>tab==='roster'&&l==='retail'
      ? [...D.metrics(l),...extra.filter(m=>m===s.metric||D.period(l,s.team,m,'','').d)]
      : D.metrics(l);
    if(!available(s.lane).includes(s.metric)) s.metric=D.metrics(s.lane)[0];
    if(!s.asOf || s.asOf>today) s.asOf=today;
    const {lane:L,team:T,metric:M,asOf:A}=s;
    document.body.dataset.cgMetric=tab==='overview'?'overview':M;
    const scope={team:T,lane:L,metric:M,asOf:A};
    delete p.dScope;
    Object.assign(CG.scope,scope);
    const add=D.add, endOf=w=>add(w,6), first=add(A,-59);
    const last=D.sun(add(A,-6)); // Latest Saturday on or before the as-of date.
    const candidate=p.week||s.week;
    const healthWeek=tab==='health' && p.healthWeek && p.healthWeek<=last ? D.sun(p.healthWeek) : '';
    const week=tab==='health' ? healthWeek||last : candidate && candidate<=last ? D.sun(candidate) : last;
    delete p.week;
    CG.scope.week=week;
    const end=endOf(week), goal=D.goal(L,M), metric=D.label(L,M);
    const healthStart=healthWeek||first, healthEnd=healthWeek?end:A;
    const period=(start,end,rep)=>D.period(L,T,M,start,end,rep);
    const rerender=()=>render(el,tab,p);
    const cmd=fn=>`data-command="${commands.push(fn)-1}"`;
    const button=(label,fn,css='',attrs='')=>`<button type="button" class="${css}" ${cmd(fn)} ${attrs}>${label}</button>`;
    const go=(dest,override={},params={})=>CG.go(dest,{...params,dScope:{...scope,...override}});
    const details=(rep,w,start=w,end=endOf(w),extra={})=>CG.details({...scope,rep,week:w,start,end,...(tab==='roster'?{type:'@focus',filter:'focus'}:{}),...extra});
    const repLink=(rep,w,start,finish,extra)=>button(esc(rep),()=>details(rep,w,start,finish,extra),'d-link');
    const eventLink=(e,override={})=>button(esc(e.date+' · '+(e.types?.join(', ')||'Coaching')),
      ()=>CG.effect({...scope,...override,rep:e.rep,start:e.week,end:endOf(e.week),week:e.week,eventId:e.id,window:'all',filter:'focus',...(tab==='roster'?{type:'@focus'}:{})}),'d-link');
    const eventText=e=>eventLink(e)+'<small>'+esc(String(e.desc||'').slice(0,120))+'</small>';
    const paintings={consumerRate:'cash',wiperRate:'wipers',callQuality:'quality',insuranceRate:'insurance',commercialRate:'commercial'};
    function paintedMetrics(){
      if(tab==='overview')return '';
      return '<div class="d-picks" role="group" aria-label="Choose a KPI">'+available(L).map(m=>{
        const v=D.period(L,T,m,tab==='health'?healthStart:week,tab==='health'?healthEnd:end);
        const title=m==='consumerRate'?'Cash':m==='wiperRate'?'Wipers':m==='insuranceRate'?'Insurance':m==='commercialRate'?'Commercial':'Call Quality';
        return button('<span>'+esc(title)+'</span><strong>'+pct(v.rate)+'</strong><small>'+
          (M===m?'✓ Selected · ':'')+'Goal '+pct(D.goal(L,m))+'</small>',()=>{
            CG.scope.metric=m;
            if(p.session){p.session.metric=m;p.session.eventId='';p.session.filter='focus';p.session.type='@focus';}
            delete p.zoom;delete p.onlyWeek;delete p.status;
            p.tables={};rerender();
          },'d-pick','data-art="'+paintings[m]+'" data-focus="pick-'+m+'" aria-pressed="'+(M===m)+'"');
      }).join('')+'</div><small class="d-caption">'+laneLabel(L)+' · Results for '+(tab==='health'?healthStart:week)+' through '+(tab==='health'?healthEnd:end)+'. Select a painting to change the KPI.</small>';
    }
    const filterBar=()=>{
      const pair=active.flatMap(l=>available(l).map(m=>[l+'/'+m,laneLabel(l)+' · '+D.label(l,m)]));
      const start=tab==='overview'?active.map(l=>D.earliest(l,T)).filter(Boolean).sort()[0]:D.earliest(L,T);
      const weeks=start ? D.weeks(start,last).filter(w=>w<=last).reverse() : [];
      if(!weeks.includes(week)) weeks.unshift(week);
      return card('<div class="d-tools">'+
        select('team','Coach or team',[['','All teams'],...teams.map(t=>[t,t])],T)+
        (tab==='overview'?'':'<div class="'+(active.length>1||available(L).length>D.metrics(L).length?'':'d-pair-hidden')+'">'+select('pair','Lane and KPI',pair,L+'/'+M)+'</div>')+input('asOf','Reporting as of',A,'date','max="'+today+'"')+
        (tab==='health' ? select('healthWeek','Team Health period',[['','Last 60 days'],...weeks.map(w=>[w,'Week of '+w+' → '+endOf(w)])],healthWeek) : tab!=='opportunities' ? select('week','Completed week',weeks.map(w=>[w,w+' → '+endOf(w)]),week) : '')+
        '</div>')+paintedMetrics();
    };

    // A single table renderer gives every column an accessible sort action,
    // keeps unknowns last in either direction and limits large rosters to one page.
    function table(id,label,rows,cols,initial=0,direction=1) {
      if(!rows.length) return empty('No matching records for this scope.');
      const st=(p.tables??={})[id]??={key:initial,dir:direction,page:0};
      const order=sorted(rows,cols[st.key][1],st.dir);
      const size=40, pages=Math.ceil(rows.length/size);
      st.page=Math.min(st.page,pages-1);
      const headers=cols.map(([name],i)=>{
        const on=i===st.key;
        const label=esc(name)+(on ? st.dir===1?' ↑':' ↓':' ↕');
        return '<th scope="col"'+(on?' aria-sort="'+(st.dir===1?'ascending':'descending')+'"':'')+'>'+
          button(label,()=>{st.dir=on?-st.dir:1;st.key=i;st.page=0;rerender()},'','data-focus="'+id+i+'"')+'</th>';
      }).join('');
      const body=order.slice(st.page*size,(st.page+1)*size).map(row=>'<tr>'+cols.map(([,get,show])=>
        '<td>'+(show?show(row):esc(get(row)??'—'))+'</td>').join('')+'</tr>').join('');
      const pager=pages>1 ? '<div class="d-row">'+
        button('Previous',()=>{st.page--;rerender()},'',st.page?'':'disabled')+
        '<span>Page '+(st.page+1)+' of '+pages+' · '+num(rows.length)+' records</span>'+
        button('Next',()=>{st.page++;rerender()},'',st.page<pages-1?'':'disabled')+'</div>' : '';
      return `<div class="d-scroll" data-scroll="${id}" tabindex="0" role="region" aria-label="${esc(label)}"><table aria-label="${esc(label)}"><thead><tr>${headers}</tr></thead><tbody>${body}</tbody></table></div>${pager}`;
    }

    const status=r=>'<b class="d-state d-'+r.status+'">'+statuses[r.status]+'</b>';
    const source=r=>!r.source?'Missing KPI or coaching source':r.through?'Verified through '+esc(r.through):'Coverage unverified';
    const meter=r=>'<span class="d-bar"><i style="width:'+Math.min(100,100*(r.rate||0))+'%"></i></span>';
    function responseCard(l,m) {
      const r=D.response(l,T,m,A);
      return button('<span class="d-painted-title" data-art="'+paintings[m]+'">'+tag(laneLabel(l))+'<strong>'+esc(D.label(l,m))+' →</strong></span>'+
        '<span class="d-big">'+pct(r.rate)+'</span><span>'+r.met+' of '+r.total+' verified opportunities coached in time</span>'+meter(r)+
        '<span><b class="d-state d-missed">'+r.missed+' missed</b> <b class="d-state d-open">'+r.open+' open</b></span>'+
        '<small>'+r.missing+' unverified · '+r.low+' low sample<br>'+source(r)+'</small>',
        ()=>go('opportunities',{lane:l,metric:m}),'d-card d-follow');
    }
    function opportunities() {
      const r=D.response(L,T,M,A);
      const toggle='<div class="d-row">'+['Follow-up by week','Compare coaches'].map((name,i)=>
        button(name,()=>{p.compare=!!i;rerender()},'','aria-pressed="'+(!!p.compare===!!i)+'" data-focus="compare'+i+'"')).join('')+'</div>';
      const help='<p>For weeks ending '+first+' through '+A+', follow-up counts when matching coaching occurs during a below-goal week or the next week. The percentage uses only verified outcomes. Low sample flags can overlap any status and mean fewer than '+(M==='callQuality'?'3 evaluations':'10 opportunities')+'.</p>';
      if(p.compare) {
        const rows=D.teams(L).map(team=>({team,...D.response(L,team,M,A)}));
        return card(tag('Last 60 days · '+laneLabel(L))+'<h2>'+esc(metric)+' follow-up by coach</h2>'+toggle+help+
          table('comparison','Coach follow-up',rows,[
            ['Coach',r=>r.team,r=>button(esc(r.team),()=>go('opportunities',{team:r.team}),'d-link')],
            ['Coached in time',r=>r.rate,r=>'<strong>'+pct(r.rate)+'</strong>'+meter(r)+'<small>'+r.met+' of '+r.total+' verified</small>'],
            ['Missed',r=>r.missed,r=>'<b class="d-state d-missed">'+r.missed+'</b>'],
            ['Still open',r=>r.open],['Unverified',r=>r.missing],['Low sample',r=>r.low]
          ]));
      }
      const buckets=[['met','Coached in time'],['missed','Missed'],['open','Still open'],['missing','Unverified']];
      const tiles='<div class="d-buckets">'+buckets.map(([key,name])=>button('<strong>'+r[key]+'</strong><span>'+name+'</span>',
        ()=>{p.status=p.status===key?'':key;p.tables={};rerender()},'d-bucket d-'+key,'aria-pressed="'+(p.status===key)+'" data-focus="bucket-'+key+'"')).join('')+'</div>';
      const rows=r.rows.filter(x=>(!p.onlyWeek||x.week===p.onlyWeek)&&(!p.status||x.status===p.status)&&(!p.find||x.rep.toLowerCase().includes(p.find.toLowerCase())));
      const redWeeks=[...new Set([...r.rows.map(x=>x.week),...(p.onlyWeek?[p.onlyWeek]:[])])].sort().reverse();
      return card(tag('60 days · '+laneLabel(L))+'<h2>'+esc(metric)+' follow-up</h2>'+toggle+help+
        tiles+'<strong>'+pct(r.rate)+' · '+r.met+' of '+r.total+' verified opportunities coached in time</strong>'+meter(r)+
        '<small>'+source(r)+' · '+r.low+' low sample</small>'+
        '<div class="d-tools">'+select('status','Follow-up',[['','All ('+r.rows.length+')'],...Object.entries(statuses).map(([k,t])=>[k,t+' ('+r[k]+')'])],p.status||'')+
        select('onlyWeek','Week of',[['','All qualifying weeks'],...redWeeks.map(w=>[w,w])],p.onlyWeek||'')+
        input('find','Find representative',p.find,'search')+'</div>'+
        table('opps','Below-goal opportunities',rows,[
          ['Representative',x=>x.rep,x=>repLink(x.rep,x.week,undefined,undefined,{team:x.team||T})],
          ['Owner that week',x=>x.team||'Unknown'],
          ['Week of',x=>x.week,x=>button(esc(x.week),()=>details(x.rep,x.week,undefined,undefined,{team:x.team||T}),'d-link')],
          ['Result',x=>x.rate,x=>pct(x.rate)+'<small>Goal '+pct(x.goal)+'</small>'],
          ['Below goal',x=>x.gap,x=>num(x.gap*100)+' pp'],
          ['Volume',x=>x.d,x=>count(x)+(x.low?'<small>Low sample</small>':'')],
          ['Due',x=>x.due],['Status',x=>x.status,status],
          ['Matched coaching',x=>x.matches[0]?.date,x=>x.matches.map(e=>eventLink(e,{team:x.team||T})+'<small>'+esc(String(e.desc||'').slice(0,110))+'</small>').join('')||'—']
        ],6));
    }

    function banner(){
      // Keep the original ranking calculation and its own filters intact.
      // Loading a second team's report must never change the timeline index.
      let score='Coach rankings →', note='Select a team for its historical grade.';
      const {sd,ed,weeks}=getSelectedWindow();
      if(T && L!==mode) note='Switch Coach Rankings to '+laneLabel(L)+' to view this grade.';
      else if(T && !weeks.length) note='Set a date range in Coach Rankings to see this grade.';
      else if(T) {
        const savedIndex=teamIndex;
        try {
          const min=(parseFloat(els.minCovInp.value)||0)/100;
          const reps=getTeamRepSummary(T,weeks,getGoalFracForKpi(els.kpiSel.value),
            els.oppSel.value||'',parseFloat(els.oppMin.value)||0,sd,ed)
            .filter(x=>x.withDataN>0 && x.withDataN/weeks.length>=min);
          const historical=CGRankings.coverage(reps);
          score=historical.total ? 'Grade '+gradeFromScore(historical.rate*100)+' · '+pct(historical.rate)+' →':'No red weeks →';
          note=(getKpiDef()?.label||'KPI')+' · '+D.day(sd)+' through '+D.day(ed)+' · Coach Rankings filters';
        } finally { teamIndex=savedIndex; }
      }
      return '<header class="d-banner"><div>'+tag(active.map(laneLabel).join(' + ')+' · As of '+A)+
        '<h2>'+esc(T||'All teams')+'</h2></div><div>'+
        button(tag('Red weeks coached')+'<strong>'+esc(score)+'</strong><small>'+esc(note)+'</small>',()=>CG.go('rankings'),'d-score')+'</div></header>';
    }
    function impactRoster(l,m,w){
      go('roster',{lane:l,metric:m},{span:'custom',start:w,finish:endOf(w),
        tables:{roster:{key:4,dir:-1,page:0}}});
    }
    function metricCard(l,m){
      const points=Array.from({length:8},(_,i)=>{
        const w=add(week,7*(i-7));
        return {w,...D.period(l,T,m,w,endOf(w))};
      });
      const now=points[7],old=points[6],target=D.goal(l,m);
      const measured=points.filter(v=>finite(v.rate));
      if(extra.includes(m)&&!measured.length)return '';
      // Match Timelines' fitted change across the displayed window, preserving gaps.
      const trend=linearTrendTotal(points.map(v=>({hasData:finite(v.rate),v:v.rate})));
      const movement=(label,kind,value,detail)=>{
        const n=finite(value)?Number((value*100).toFixed(2)):null;
        const arrow=n===null?'':n>0?'&#8599; ':n<0?'&#8600; ':'&#8594; ';
        return '<div class="d-movement '+tone(n)+'"><span>'+label+'</span><strong class="'+kind+'">'+
          (n===null?'Unavailable':'<span aria-hidden="true">'+arrow+'</span>'+sign(n)+n.toFixed(2)+' pp')+
          '</strong><small>'+detail+'</small></div>';
      };
      const title=D.label(l,m),quality=m==='callQuality';
      const volume=v=>!v.d?'No measurement':quality?num(v.d)+' evaluations':count(v);
      const diff=finite(now.rate)&&finite(old.rate)?now.rate-old.rate:null;
      const gap=finite(now.rate)&&finite(target)?now.rate-target:null;
      const needed=gap===null?null:Math.ceil(target*now.d-1e-9)-now.n;
      const goalText=gap===null?'No comparison':quality?pp(gap)+' vs goal':
        needed===0?'Goal met':num(Math.abs(needed))+(m==='wiperRate'?' wiper sales':' appointments')+(needed>0?' short':' above target');
      const values=[target,...measured.map(v=>v.rate)].filter(finite);
      const lo=Math.max(0,Math.floor((Math.min(...values)-.025)*20)/20);
      const hi=Math.max(lo+.1,Math.ceil((Math.max(...values)+.025)*20)/20);
      const x=i=>20+40*i, y=r=>109-94*(r-lo)/(hi-lo);
      const id='trend-'+l+'-'+m;
      // Break the line across unmeasured weeks. Each interval has its own
      // fill so an isolated point cannot imply continuity with another week.
      const graph=points.map((v,i)=>{
        if(!finite(v.rate))return '';
        const b=points[i-1],X=x(i),Y=y(v.rate);
        return (finite(b?.rate)?
          `<path fill="url(#${id})" d="M${X-40},109 V${y(b.rate)} L${X},${Y} V109 Z"/>
           <path fill="none" stroke="currentColor" stroke-width="3" d="M${X-40},${y(b.rate)} L${X},${Y}"/>`:'')+
          `<circle cx="${X}" cy="${Y}" r="${i===7?6:4}" stroke="white" stroke-width="2" fill="currentColor"/>`;
      }).join('');
      const keys=points.map((v,i)=>{
        const label=v.w+' through '+endOf(v.w)+' · '+pct(v.rate)+' · '+volume(v);
        return button('<span>'+date(v.w)+'</span><strong>'+pct(v.rate)+'</strong>',
          ()=>impactRoster(l,m,v.w),'','data-focus="'+id+i+'" aria-label="'+esc(label+' · Open team impact')+'" title="'+esc(label)+'"');
      }).join('');
      return `<section class="d-card d-metric" data-metric="${m}" data-lane="${l}">
        <h3 class="${paintings[m]?'d-painted-title':''}" data-art="${paintings[m]||''}">${esc(title)}</h3>
        <div class="d-row d-split"><strong class="d-big">${pct(now.rate)}</strong><small>${volume(now)}</small></div>
        <div class="d-movements">
          ${movement("8-week trend","d-trend-value",trend,measured.length+" of 8 weeks measured")}
          ${movement("This week’s change","d-week-value",diff,"Prior "+pct(old.rate)+" ("+volume(old)+")")}
        </div>
        <div class="d-mini">
          <svg viewBox="0 0 320 112" preserveAspectRatio="none" aria-hidden="true">
            <defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".28"/><stop offset="1" stop-color="currentColor" stop-opacity=".02"/></linearGradient></defs>
            <path stroke="#dce8e8" d="M0 15H320 M0 62H320 M0 109H320"/>
            ${finite(target)?'<path stroke="#935409" stroke-width="1.6" stroke-dasharray="5 4" d="M0 '+y(target)+'H320"/>':''}
            ${graph}
          </svg>
          <div class="d-week-links">${keys}</div>
        </div>
        <div class="d-row d-split"><span class="d-target">Goal ${pct(target)}</span><span>${goalText}</span></div>
        <div class="d-kpi-actions">
          ${button('Team impact →',()=>impactRoster(l,m,week),'','data-focus="'+id+'impact"')}
          ${extra.includes(m)?'':button('Team health →',()=>go('health',{lane:l,metric:m},{week}),'d-link','data-focus="'+id+'health"')}
        </div>
      </section>`;
    }
    function overview(){
      return active.map(l=>'<h2>'+laneLabel(l)+' performance</h2>'+
        '<small>Eight weeks ending '+end+'. Select any week to see each representative’s impact. Dashed lines show goals. Trend fits a straight line to the measured weeks, as in Timelines. Weekly change compares the last two weeks shown. Both use percentage points (pp).</small>'+
        '<div class="d-grid d-kpis">'+[...D.metrics(l),...(l==='retail'?extra:[])].map(m=>metricCard(l,m)).join('')+'</div>').join('')+
        '<div class="d-row d-split"><h2>Where did we follow up?</h2>'+
        button('Compare follow-up by coach',()=>go('opportunities',{},{compare:true}))+'</div>'+
        '<p>'+first+' through '+A+' · Each card tracks below-goal rep-weeks. Open a card to see who still needs coaching and verify report coverage.</p>'+
        active.map(l=>grid(D.metrics(l).map(m=>responseCard(l,m)).join(''))).join('')+
        card('<h3>What to review next</h3><div class="d-row">'+
          button('Team trend and drivers →',()=>go('health',{},{week}))+
          button('Representative calendars →',()=>go('roster'))+
          button('Historical coach scores →',()=>CG.go('rankings'))+'</div>'+
          '<small>Coach Rankings scores each red week and also shows streak coverage.</small>');
    }

    function roster(){
      const span=p.span||'4', custom=span==='custom';
      const start=custom?(p.start||add(last,-21)):add(last,-7*(Number(span)-1));
      const finish=custom?(p.finish||endOf(last)):endOf(last);
      const tools='<div class="d-tools">'+select('span','Roster period',
        [['1','Last complete week'],['4','Last 4 complete weeks'],['8','Last 8 complete weeks'],['13','Last 13 complete weeks'],['custom','Custom range']],span)+
        (custom?input('start','Start',start)+input('finish','End',finish,'date','max="'+A+'"'):'')+
        input('find','Find representative',p.find,'search')+'</div>';
      if(start>finish || finish>A) return card(tools+empty('Choose a start on or before the end, and an end on or before the reporting date.'));
      const days=Math.round((Date.parse(finish)-Date.parse(start))/86400000)+1;
      const priorStart=add(start,-days), priorEnd=add(start,-1);
      const weeks=D.weeks(start,finish), latest=weeks.at(-1);
      const byRep=new Map(), latestRed=new Map();
      for(const e of D.events(L,T,M,start,finish)){
        if(!byRep.has(e.rep))byRep.set(e.rep,[]);
        byRep.get(e.rep).push(e);
      }
      for(const x of D.opportunities(L,T,M,A)) if(!latestRed.has(x.rep)||latestRed.get(x.rep).week<x.week) latestRed.set(x.rep,x);
      const rows=D.reps(L,T,start,finish).filter(rep=>!p.find||rep.toLowerCase().includes(p.find.toLowerCase())).map(rep=>{
        const current=period(start,finish,rep), prior=period(priorStart,priorEnd,rep);
        const change=finite(prior.rate)&&finite(current.rate)?current.rate-prior.rate:null;
        return {rep,current,prior,change,event:byRep.get(rep)?.reduce((latest,e)=>!latest||latest.date<e.date?e:latest,null),red:latestRed.get(rep)};
      });
      // The table calls cell renderers only for its visible page. Avoid computing
      // seven-week comparisons for everyone else on search, sort or pagination.
      function effectiveness(x){
        const events=byRep.get(x.rep)||[];
        const summary=CGHealth.paired(events,e=>D.session(L,T,M,e,A));
        const {n,pending,missing,before,after}=summary;
        const change=finite(summary.change)&&Math.abs(summary.change)<.00005?0:summary.change;
        const state=!finite(change)||change===0?'neutral':change>0?'positive':'negative';
        const result=finite(change)?sign(change)+(change*100).toFixed(2)+' pp':
          pending?'Pending':missing?'Insufficient data':'No matching sessions';
        const measured=num(n)+' measured rep-week'+(n===1?'':'s');
        const hint=laneLabel(L)+' · '+metric+' · '+start+' through '+finish+'. '+result+' · '+measured+'. '+
          ('Quick Focus sessions are grouped once per representative and coaching week. '+
            'Compare three complete weeks before and after, excluding the coaching week, as of '+A+'. '+
            'Both sides use the smaller measured volume as the weight. '+
            (n?'Weighted before '+pct(before)+' and after '+pct(after)+'. ':'')+
            pending+' pending, '+missing+' without paired evidence. Observed changes can have other causes. ')+
          'Open the chart to explore individual sessions across all dates.';
        const id='d-effect-hint-'+commands.length;
        return button('<span>'+CG.icon('effectiveness')+' Coaching effectiveness</span><strong>'+result+
          '</strong><small>'+measured+'</small>',()=>{
            CG.go('roster',{...structuredClone(p),reveal:true,session:{...scope,rep:x.rep,start,end:finish,
              eventId:x.event?.id,window:'all',filter:'focus',type:'@focus'}});
          },'d-show-effect d-effect-'+state,'aria-label="Coaching effectiveness for '+esc(x.rep)+
            '" aria-expanded="'+(p.session?.rep===x.rep)+'" data-focus="effect-'+esc(x.rep)+
            '" title="'+esc(hint)+'" aria-describedby="'+id+'"')+
          '<small class="d-effect-hint" id="'+id+'" role="tooltip">'+esc(hint)+'</small>';
      }
      const calendar=x=>'<div class="d-cal" data-scroll="cal'+esc(x.rep)+'">'+weeks.map(w=>{
        const v=period(w<start?start:w,endOf(w)>finish?finish:endOf(w),x.rep);
        const measured=finite(v.rate)&&finite(goal);
        const state=measured?v.rate>=goal?'At goal':'Below goal':'';
        const title=esc(x.rep+' · '+w+' · '+pct(v.rate)+' · '+count(v)+' '+state);
        return button(date(w)+'<br>'+(measured?(v.rate>=goal?'✓ ':'↓ '):'')+pct(v.rate),
          ()=>details(x.rep,w,start,finish),measured?(v.rate>=goal?'d-up':'d-down'):'',
          'aria-label="'+title+'" title="'+title+'"');
      }).join('')+'</div>';
      return card(tag(laneLabel(L))+'<h2>'+esc(metric)+' roster</h2>'+tools+
        '<small>'+start+' → '+finish+' compared with '+priorStart+' → '+priorEnd+
        '. Impact is the team rate with this rep minus the rate without them. Follow-up shows the latest red week in the 60-day window through '+A+
        '. Select a date for evidence. Sort the calendar by the final week.</small>'+
        table('roster','Representative roster',rows,[
          ['Representative',x=>x.rep,x=>'<div class="d-person">'+repLink(x.rep,latest,start,finish)+
            effectiveness(x)+'</div>'],
          ['Result',x=>x.current.rate,x=>pct(x.current.rate)],
          ['Volume',x=>x.current.d,x=>count(x.current)],
          ['Change',x=>x.change,x=>pp(x.change)+'<small>Prior '+pct(x.prior.rate)+'</small>'],
          ['Impact on team rate',x=>x.current.impact,x=>button(pp(x.current.impact),()=>details(x.rep,latest,start,finish),'d-link','aria-label="'+esc('Explain '+x.rep+' impact on team rate')+'"')],
          ['Latest relevant coaching',x=>x.event?.date,x=>x.event?eventLink(x.event):'-'],
          ['Follow-up',x=>x.red?.status,x=>x.red?button(status(x.red)+'<small>'+esc(x.red.week)+'</small>',()=>details(x.rep,x.red.week),'d-link'):'-'],
          ['Weekly calendar',x=>period(latest>start?latest:start,finish,x.rep).rate,calendar]
        ]));
    }

    function chart(points,events){
      const turns=D.turns(M,points.filter(pt=>pt.from===pt.week&&pt.to===endOf(pt.week)));
      const measured=points.filter(pt=>finite(pt.rate));
      const max=Math.max(1,Math.ceil(Math.max(goal||0,...measured.map(pt=>pt.rate))*4)/4);
      const height=144, width=points.length*100, y=r=>8+height*(1-r/max);
      const ticks=[max,max*.75,max*.5,max*.25,0];
      const plotLine=(rate,attrs)=>'<path d="M0 '+y(rate)+'H'+width+'" '+attrs+' vector-effect="non-scaling-stroke"/>';
      let marks=ticks.map(t=>plotLine(t,'stroke="#c8d7d9"')).join('');
      if(finite(goal))marks+=plotLine(goal,'stroke="#996000" stroke-dasharray="6 4" stroke-width="2"');
      let previous=null,markers='';
      const controls=points.map((pt,i)=>{
        const x=i*100+50,Y=y(pt.rate),turn=turns.some(t=>t.week===pt.week);
        if(finite(pt.rate)){
          if(previous) marks+='<path d="M'+previous.x+' '+previous.Y+'L'+x+' '+Y+'" stroke="currentColor" stroke-width="3" vector-effect="non-scaling-stroke"/>';
          markers+='<i class="'+(turn?'turn':'')+'" style="left:'+100*x/width+'%;top:'+Y+'px"></i>';
          previous={x,Y};
        }else previous=null;
        const n=events.filter(e=>e.week===pt.week).length;
        const label=pt.from+' through '+pt.to+' · '+pct(pt.rate)+' · '+count(pt)+' · '+n+' matching sessions';
        return button('<span>'+date(pt.from)+'</span><strong>'+pct(pt.rate)+'</strong>',()=>{
          p.zoom=p.zoom===pt.week?'':pt.week;rerender();
        },'','data-focus="w'+pt.week+'" aria-label="'+esc(label)+'" aria-pressed="'+(p.zoom===pt.week)+'" title="'+esc(label)+'"');
      }).join('');
      const pt=points.find(v=>v.week===p.zoom);
      const records=pt?events.filter(e=>e.week===pt.week):[];
      const selected=pt?'<h3>'+pt.from+' through '+pt.to+' · '+pct(pt.rate)+'</h3><p>'+count(pt)+' · '+esc(unit(L,M))+'</p>'+
        (records.length?table('events','Coaching in selected week',records,[
          ['Representative',e=>e.rep,e=>repLink(e.rep,e.week)],['Session',e=>e.date,eventText]
        ],1,-1):empty('No matching coaching in this week.')):'';
      const explanation=M==='callQuality'?'Each evaluation counts equally. The team score is the sum of QA scores divided by the number of evaluations.':
        'The weekly team rate is total '+(M==='consumerRate'?'cash appointments divided by total consumer opportunities':L==='retail'?'wiper count divided by total wiper jobs':'wipers accepted divided by total wipers asked')+'. Reps with more measured volume contribute more to the rate.';
      return card('<h2>'+esc(metric)+' by week</h2><p>'+esc(explanation)+'</p>'+
        '<small>'+healthStart+' through '+healthEnd+' · '+measured.length+' of '+points.length+' weeks measured. Dates at the edges include only days in the selected period.</small>'+
        '<div class="d-trend-key"><span>Team result</span>'+(finite(goal)?'<span>Goal '+pct(goal)+'</span>':'')+'</div>'+
        '<div class="d-trend-scroll"><div class="d-trend-layout" style="--weeks:'+points.length+'">'+
        '<div class="d-trend-scale" aria-hidden="true">'+ticks.map(t=>'<span>'+num(t*100)+'%</span>').join('')+'</div>'+
        '<div class="d-trend-graph" aria-hidden="true"><svg viewBox="0 0 '+width+' 160" preserveAspectRatio="none">'+marks+'</svg>'+markers+'</div>'+
        '<div class="d-trend-weeks">'+controls+'</div></div></div>'+
        '<small>Select a date for volume and matching coaching. Gaps indicate weeks without measurements.</small>'+
        turns.map(t=>'<small>Gold point · '+t.week+' · Two-week rate shifted from '+pct(t.before.rate)+' to '+pct(t.after.rate)+' ('+pp(t.change)+').</small>').join('')+selected);
    }

    function health(){
      return CGHealth.render({D,L,T,M,A,week,end,goal,metric,p,healthStart,healthEnd,healthWeek,add,endOf,period,esc,pct,num,pp,tone,ratio,
        table,button,select,details,eventLink,rerender,chart});
    }

    function coverage(){
      const c=D.coverage();
      const from=p.coverStart??c.start??'', to=p.coverEnd??c.end??'';
      const valid=from&&to&&from<=to&&to<=today;
      return card('<h3>Documented coaching coverage</h3>'+
        '<p>'+ (c.start&&c.end?'Verified '+esc(c.start)+' through '+esc(c.end)+'.':'No complete interval verified.')+
        ' Confirm only dates covered in full by the loaded report for all coaches in both lanes. This confirmation lasts for this session and resets when sources reload. Without full coverage, unmatched closed weeks stay unverified.</p>'+
        '<div class="d-tools">'+input('coverStart','Complete from',from,'date','max="'+today+'"')+
        input('coverEnd','Complete through',to,'date','max="'+today+'"')+
        button('Confirm complete coverage',()=>{D.confirmCoverage(from,to);rerender()},'',valid?'':'disabled')+
        button('Clear confirmation',()=>{D.confirmCoverage('','');delete p.coverStart;delete p.coverEnd;rerender()})+'</div>');
    }

    const old=el.querySelector('.cgd');
    const activeField=old?.contains(document.activeElement)?document.activeElement:null;
    const cursor=activeField?.selectionStart;
    const focus=activeField?.dataset.focus||activeField?.dataset.field;
    const scrolled=new Map(Array.from(old?.querySelectorAll('[data-scroll]')||[],n=>[n.dataset.scroll,n.scrollLeft]));
    function sessionPanel(){
      if(!p.session?.rep)return '';
      const v=p.session;
      Object.assign(v,{lane:L,team:T,metric:M,asOf:A});
      v.start ||= add(week,-49);v.end ||= end;
      return '<section class="cd-root d-session-panel" tabindex="-1" aria-label="Roster coaching effectiveness"><div class="cd-card">'+
        '<div class="d-row d-split"><h2>'+esc(v.rep)+' · '+esc(metric)+'</h2><div class="d-row">'+
        button('Employee View',()=>CG.go('employee',{lane:L,team:T,rep:v.rep,start:v.start,end:v.end,asOf:A}))+
        button('Close chart ×',()=>{delete p.session;rerender();const target=Array.from(el.querySelectorAll(".d-show-effect")).find(b=>b.dataset.focus==="effect-"+v.rep);target?.focus();})+
        '</div></div><div data-sessions></div></div></section>';
    }
    const body=tab==='opportunities'?opportunities()+'<details class="d-coverage" '+(p.coverOpen?'open':'')+'><summary>Verify coaching report dates · '+source(D.response(L,T,M,A))+'</summary>'+coverage()+'</details>':
      tab==='roster'?sessionPanel()+roster():tab==='health'?health():overview();
    el.innerHTML='<div class="cgd">'+(tab==='overview'?banner():'')+filterBar()+body+'</div>';
    const root=el.firstElementChild;
    if(tab==='health')window.CGRankings?.mount(root,{...scope,week,healthStart,healthEnd},p);
    const panel=root.querySelector('.d-session-panel');
    if(panel){
      CGDetails.rosterSession(panel.querySelector('[data-sessions]'),p.session);
      if(p.reveal){
        delete p.reveal;
        requestAnimationFrame(()=>{if(panel.isConnected){panel.focus({preventScroll:true});panel.scrollIntoView({block:'start'});}});
      }
    }
    const coverageBox=root.querySelector('.d-coverage');
    if(coverageBox)coverageBox.ontoggle=()=>{p.coverOpen=coverageBox.open;};
    for(const n of root.querySelectorAll('[data-scroll]')) n.scrollLeft=scrolled.get(n.dataset.scroll)??p.scroll?.[n.dataset.scroll]??0;
    if(tab==='health'&&p.sessionsOpen&&root.querySelector('details')) root.querySelector('details').open=true;
    const restore=focus||p.focus;
    const target=Array.from(root.querySelectorAll('[data-focus],[data-field],[data-command]')).find(n=>
      (n.dataset.focus||n.dataset.field||'cmd'+n.dataset.command)===restore);
    if(target){
      target.focus({preventScroll:true});
      if(cursor!=null&&target.type==='search') target.setSelectionRange(cursor,cursor);
    }
    delete p.focus;
    function savePosition(){
      p.sessionsOpen=!!root.querySelector('details[open]');
      p.scroll=Object.fromEntries(Array.from(root.querySelectorAll('[data-scroll]'),n=>[n.dataset.scroll,n.scrollLeft]));
    }
    root.onclick=e=>{
      const b=e.target.closest('[data-command]');
      if(!b||b.disabled)return;
      savePosition();
      p.focus=b.dataset.focus||'cmd'+b.dataset.command;
      commands[Number(b.dataset.command)]();
    };
    const change=e=>{
      const field=e.target.dataset.field, value=e.target.value;
      if(e.target.closest('.d-session-panel'))return;
      if(!field || (e.type==='input')!==(field==='find')) return;
      savePosition();
      if(field==='pair') [CG.scope.lane,CG.scope.metric]=value.split('/');
      else if(field==='team'||field==='asOf') CG.scope[field]=value;
      else if(field==='week') CG.scope.week=value;
      else p[field]=value;
      if(field==='asOf'){delete CG.scope.week;if(p.healthWeek>D.sun(add(value,-6)))delete p.healthWeek;}
      if(field==='healthWeek'){delete p.summaryRange;delete p.summaryWeeks;delete p.openWeeks;}
      if(field==='team'||field==='pair')delete p.session;
      if(['pair','team','asOf','week','healthWeek'].includes(field)) delete p.zoom;
      Object.values(p.tables||{}).forEach(t=>t.page=0);
      rerender();
    };
    root.oninput=root.onchange=change;
  }
  window.CGDashboard={render};
})();

