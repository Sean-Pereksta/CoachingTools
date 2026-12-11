/* Weekly comparisons and coaching evidence share the dashboard's authorized scope.
   The two measures answer different questions. Weekly attribution reconciles to
   team movement. Coaching comparisons describe paired observations. */
(function(root){
  'use strict';
  const finite=Number.isFinite;
  const delta=(a,b)=>finite(a)&&finite(b)?a-b:null;
  const monthDay=s=>new Date(s+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  const periodLabel=(a,b)=>monthDay(a)+' – '+monthDay(b)+', '+b.slice(0,4);
  const sign=x=>x>0?'+':'';
  function matchDescription(desc,pattern){
    const text=String(desc||'');
    const match=pattern.exec(text);
    if(!match)return null;
    const i=match.index,j=i+match[0].length;
    return {i,j,before:(i>80?'...':'')+text.slice(Math.max(0,i-80),i),word:match[0],after:text.slice(j,j+90)+(text.length>j+90?'...':'')};
  }
  const mention=desc=>matchDescription(desc,/\b(?:role[\s-]*play(?:s|ed|ing)?|practi[cs](?:e[ds]?|ing))\b/i);
  // Group both sources under the same labels without changing imported records.
  const patterns=[
    ['Scorecard',/\bscore[\s\u2010-\u2015-]*cards?\b/i],
    ['Team meeting',/\bteam[\s\u2010-\u2015-]*meetings?\b/i]
  ];
  const matches=e=>patterns.map(([name,re])=>({name,hit:matchDescription(e.desc,re)})).filter(x=>x.hit);
  function types(e){
    const labels=patterns.filter(([,re])=>re.test(e.desc||'')||re.test(e.raw?.recordedType||'')).map(([name])=>name);
    return labels.length?labels:['1:1 Coaching'];
  }
  // The same event can occur in both description groups. Deduplicate by event
  // identity before paired() collapses multiple events in the same rep-week.
  function selectedEvents(groups,names){
    return [...new Set(names.flatMap(name=>groups.get(name.toLowerCase())||[]))];
  }

  // A person coached twice in one week contributes just one paired change.
  // Weight both rates by the smaller side so their difference uses identical weights.
  const measuredSide=x=>finite(x?.rate)&&finite(x.d)&&x.d>0;
  const comparableSession=v=>measuredSide(v.before)&&measuredSide(v.after)&&finite(v.change);
  function paired(events,measure){
    const groups=new Map();
    for(const e of events){
      const key=JSON.stringify([e.rep,e.week]);
      if(!groups.has(key)) groups.set(key,{e,v:measure(e),events:[]});
      groups.get(key).events.push(e);
    }
    let pending=0,missing=0,weight=0,before=0,after=0,n=0;
    for(const {v} of groups.values()){
      if(v.pending){pending++;continue;}
      if(!comparableSession(v)){missing++;continue;}
      const w=Math.min(v.before.d,v.after.d);
      n++; weight+=w; before+=w*v.before.rate; after+=w*v.after.rate;
    }
    return {n,pending,missing,rows:[...groups.values()],before:weight?before/weight:null,
      after:weight?after/weight:null,change:weight?(after-before)/weight:null};
  }
  const changeValue=x=>finite(x)&&Math.abs(x)<.00005?0:x;
  const heat=x=>!finite(x)?'none':Math.abs(x)<.00005?'flat':
    (x>0?'up':'down')+(Math.abs(x)>=.1-1e-10?3:Math.abs(x)>=.05-1e-10?2:1);

  function render(c){
    const {D,L,T,M,A,goal,metric,p,healthStart:start,healthEnd:finish,healthWeek,add,endOf,period,esc,pct,num,pp,tone,ratio,
      table,button,select,details,eventLink,rerender,chart}=c;
    const priorStart=add(start,healthWeek?-7:-60),priorEnd=add(start,-1);
    const metrics=D.metrics(L);
    const points=D.weeks(start,finish).map(week=>{
      const from=week<start?start:week,to=endOf(week)>finish?finish:endOf(week);
      return {week,from,to,...period(from,to)};
    });
    const current=period(start,finish),compare=period(priorStart,priorEnd);
    const records=new Map(metrics.map(m=>[m,D.events(L,T,m,add(D.sun(start),-7),finish)]));
    const events=records.get(M)||[],selected=events.filter(e=>e.date>=start);
    const history=new Map(), cache=new Map();
    const drivers=w=>{
      if(!history.has(w))history.set(w,D.drivers(L,T,M,w));
      return history.get(w);
    };
    const session=(m,e)=>{
      const key=JSON.stringify([m,e.rep,e.week]);
      if(!cache.has(key))cache.set(key,D.session(L,T,m,e,A));
      return cache.get(key);
    };
    const stamp=(label,main,sub)=>'<div class="ch-stat"><span>'+esc(label)+'</span><strong>'+main+'</strong><small>'+sub+'</small></div>';
    const vol=(m,x)=>!x.d?'No volume':m==='callQuality'?num(x.d)+' evaluations':num(x.n)+' / '+num(x.d);
    const value=(m,x)=>pct(x.rate)+'<small>'+vol(m,x)+'</small>';
    const pill=x=>finite(x)?'<span class="ch-pill ch-'+heat(x)+'">'+pp(changeValue(x))+'</span>':'—';
    const gap=(v,target)=>{
      if(!v.d||!finite(target))return '—';
      if(M==='callQuality')return pp(changeValue(v.rate-target));
      const g=v.n-Math.ceil(target*v.d-1e-9);
      return '<b class="'+tone(g)+'">'+sign(g)+num(g)+'</b>';
    };
    const units=M==='consumerRate'?'appointments':M==='wiperRate'?'wiper sales':'percentage points';
    const byWeek=new Map(),loaded=!!root.CG?.peek('documentedCoaching');
    const weeklyTypes=[...new Set(events.flatMap(types))].sort();
    const weeklyType=weeklyTypes.includes(p.weeklyType)?p.weeklyType:'';
    for(const e of events){
      if(weeklyType&&!types(e).includes(weeklyType))continue;
      if(!byWeek.has(e.week))byWeek.set(e.week,[]);
      byWeek.get(e.week).push(e);
    }
    const beforeAfter=(m,rows,id)=>table(id,'Coaching comparisons by person and week',rows,[
      ['Representative',x=>x.e.rep,x=>button(esc(x.e.rep),()=>details(x.e.rep,x.e.week,x.e.week,endOf(x.e.week),{metric:m}),'d-link')],
      ['Coaching date and type',x=>x.e.date,x=>x.events.map(e=>eventLink(e,{metric:m})+evidence(e,id==='chPaired'&&p.mentionsOnly)).join('')],
      ['Before',x=>x.v.before.rate,x=>value(m,x.v.before)+'<small>'+x.v.before.weeks+' / 3 weeks</small>'],
      ['After',x=>x.v.after.rate,x=>value(m,x.v.after)+'<small>'+x.v.after.weeks+' / 3 weeks</small>'],
      ['Observed change',x=>x.v.change,x=>(!measuredSide(x.v.before)?'No baseline':x.v.pending?'Follow-up pending':!comparableSession(x.v)||x.partial?'Insufficient evidence':pill(x.v.change))+
        (x.v.low?'<small>Low or incomplete sample</small>':'')+(x.v.overlap?'<small>Overlapping coaching</small>':'')]
    ],1,-1);

    function headline(){
      const changes=D.reps(L,T,start,finish).map(rep=>delta(period(start,finish,rep).rate,period(priorStart,priorEnd,rep).rate)).filter(finite);
      const up=changes.filter(x=>changeValue(x)>0).length;
      const latest=new Map();
      for(const e of selected)if(!latest.has(e.rep)||latest.get(e.rep).date<e.date)latest.set(e.rep,e);
      const cases=Array.from(latest.values(),e=>{
        const v=session(M,e);
        return {e,v,events:[e],partial:v.before.weeks<3||v.after.weeks<3};
      });
      const measured=cases.filter(x=>!x.v.pending&&!x.partial&&comparableSession(x.v));
      const pending=cases.filter(x=>x.v.pending).length,improved=measured.filter(x=>changeValue(x.v.change)>0).length;
      const meter=(a,b)=>'<div class="ch-meter"><i style="width:'+(b?100*a/b:0)+'%"></i></div>';
      return '<section class="d-card ch-lead"><div class="d-row d-split"><div><h2>'+esc(metric)+'</h2><small>'+periodLabel(start,finish)+' · '+esc(T||'All teams')+'</small></div></div>'+
        '<div class="ch-stats">'+
        stamp('Weighted team rate',pct(current.rate),vol(M,current)+' · '+current.weeks+' measured weeks · Goal '+pct(goal))+
        stamp(healthWeek?'Change vs prior week':'Change vs prior 60 days',pill(delta(current.rate,compare.rate)),periodLabel(priorStart,priorEnd)+' · '+pct(compare.rate)+' · '+vol(M,compare)+' · '+compare.weeks+' measured weeks')+
        stamp('Reps improving',ratio(up,changes.length),meter(up,changes.length)+up+' of '+changes.length+' measured in both periods')+
        stamp('Improving after coaching',ratio(improved,measured.length),meter(improved,measured.length)+improved+' of '+measured.length+' measured · '+pending+' pending · '+(cases.length-pending-measured.length)+' incomplete')+
        '</div><div class="d-row d-split"><small>Each rep counts once after their latest matching session. Both sides need three measured weeks by '+A+'.</small>'+
        (cases.length?button((p.showLatest?'Hide':'Review')+' latest sessions',()=>{p.showLatest=!p.showLatest;rerender()},'','data-focus="latest-cases" aria-expanded="'+!!p.showLatest+'"'):'')+'</div>'+
        (p.showLatest&&cases.length?beforeAfter(M,cases,'chLatest'):'')+'</section>';
    }

    function breakdown(w,now,old){
      const from=add(w,-7),rows=drivers(w),baseWeeks=Number(p.normWeeks)||4;
      const show=p.driverView||'contribution';
      const labels={contribution:'Team drivers',change:'Rep changes',vsNorm:'Against usual rate'};
      const valid=finite(delta(now.rate,old.rate));
      const sum=k=>valid?rows.reduce((s,x)=>s+(x[k]||0),0):null;
      const open=(r,at=w)=>details(r.rep,at,from,endOf(w));
      const full=rows.map(r=>{
        const norm=period(add(w,-7*baseWeeks),add(w,-1),r.rep);
        return {...r,norm,vsNorm:delta(r.current.rate,norm.rate)};
      });
      const max=full.reduce((n,r)=>Math.max(n,Math.abs(r[show]||0)),.00001);
      const side=positive=>{
        const best=full.filter(x=>finite(x[show])&&(positive?x[show]>1e-10:x[show]<-1e-10))
          .sort((a,b)=>(positive?-1:1)*(a[show]-b[show])).slice(0,5);
        return '<section class="ch-side '+(positive?'ch-positive':'ch-negative')+'"><h3>'+(positive?'↗ Biggest increases':'↘ Biggest decreases')+'</h3>'+
          (best.map(r=>button('<span><b>'+esc(r.rep)+'</b><small>'+pct((show==='vsNorm'?r.norm:r.prior).rate)+' → '+pct(r.current.rate)+' · '+vol(M,r.current)+'</small>'+
            '<i style="width:'+Math.abs(r[show])*100/max+'%"></i></span>'+pill(r[show]),()=>open(r),'ch-person')).join('')||'<small>No measured movement in this direction.</small>')+'</section>';
      };
      const normClass=x=>!finite(x)?'No baseline':x>=.10-1e-12?'Above usual':x<=-.10+1e-12?'Below usual':'Within 10 points';
      const sessions=byWeek.get(w)||[];
      return '<div class="ch-breakdown"><div class="d-row d-split"><h3>'+periodLabel(w,endOf(w))+'</h3>'+
        select('normWeeks','Usual rate uses',[3,4,5,8,12,26].map(n=>[String(n),n+' prior weeks']),String(baseWeeks))+'</div>'+
        '<div class="ch-equation">'+stamp('Team change',pill(delta(now.rate,old.rate)),monthDay(from)+' → '+monthDay(w))+
        stamp('Rate changes',pill(sum('performance')),'Weighted by each rep’s share')+
        stamp('Volume mix',pill(sum('mix')),'Changes in who handled volume')+
        stamp('Measured reps',rows.filter(x=>x.prior.d).length+' → '+rows.filter(x=>x.current.d).length,'Prior → selected week')+'</div>'+
        '<div class="d-row ch-switch">'+Object.entries(labels).map(([k,text])=>button(text,()=>{p.driverView=k;rerender()},'','aria-pressed="'+(show===k)+'" data-focus="view-'+w+k+'"')).join('')+'</div>'+
        '<small>'+({contribution:'Top five contributions in each direction. Rate change and volume mix add up to team movement before rounding.',change:'Top five changes in individual rates. Each rep needs measured volume in both weeks.',vsNorm:'Top five differences from each rep’s volume-weighted usual rate. Differences of at least 10 points are flagged.'})[show]+'</small>'+
        '<div class="ch-sides">'+side(true)+side(false)+'</div>'+
        '<h3>All representatives</h3><small>Gaps show '+units+' at the selected volume. New and departing reps affect mix. Select a rate to inspect that week.</small>'+
        table('chReps'+w,'Weekly performance and contribution',full,[
          ['Representative',r=>r.rep,r=>button(esc(r.rep),()=>open(r),'d-link')],
          ['Prior',r=>r.prior.rate,r=>button(value(M,r.prior),()=>open(r,from),'d-link')],
          ['Selected',r=>r.current.rate,r=>button(value(M,r.current),()=>open(r),'d-link')],
          ['Rep change',r=>r.change,r=>pill(r.change)],
          ['Contribution to team change',r=>r.contribution,r=>pill(r.contribution)],
          ['Rate effect',r=>r.performance,r=>pp(changeValue(r.performance))],
          ['Mix effect',r=>r.mix,r=>pp(changeValue(r.mix))],
          ['Usual rate',r=>r.norm.rate,r=>pct(r.norm.rate)+'<small>'+r.norm.weeks+' weeks</small>'],
          ['Vs usual',r=>r.vsNorm,r=>pp(r.vsNorm)+'<small>'+normClass(r.vsNorm)+'</small>'],
          ['Vs goal',r=>delta(r.current.rate,goal),r=>gap(r.current,goal)],
          ['Vs prior team rate',r=>delta(r.current.rate,old.rate),r=>gap(r.current,old.rate)]
        ],4,-1)+
        (sessions.length?'<h3>Matching sessions this week</h3>'+table('chEvents'+w,'Matching sessions',sessions,[
          ['Representative',e=>e.rep],['Session',e=>e.date,e=>eventLink(e)],['Notes',e=>e.desc,e=>evidence(e,false,true)]
        ]):'')+'</div>';
    }

    function weekly(){
      const rows=points.filter(pt=>pt.from===pt.week&&pt.to===endOf(pt.week)).reverse().filter((x,i)=>x.d||byWeek.has(x.week)||i===0||period(add(x.week,-7),add(x.week,-1)).d);
      const max=rows.reduce((n,x)=>Math.max(n,Math.abs(delta(x.rate,period(add(x.week,-7),add(x.week,-1)).rate)||0)),.0001);
      return '<section class="d-card ch-weekly" id="chWeekly" tabindex="-1"><div class="d-row d-split"><div><h2>Weekly changes</h2><small>Open a week for positive and negative drivers. Only complete Sunday–Saturday weeks inside the selected period appear here. Each is compared with its preceding week.</small></div>'+
        select('weeklyType','Sessions shown',[['','All matching types'],...weeklyTypes.map(t=>[t,t])],weeklyType)+'</div>'+
        '<small>Scorecard and Team meeting use the description or imported type. All other sessions count as 1:1 Coaching. The filter changes session counts and records only.</small>'+
        '<div class="ch-week-grid" role="table" aria-label="Weekly changes"><div role="row" class="ch-week-head">'+
        ['Reporting week','Prior','Team rate','Weekly change','Vs goal','Sessions'].map(x=>'<span role="columnheader">'+x+'</span>').join('')+'</div>'+
        rows.map(now=>{
          const w=now.week,old=period(add(w,-7),add(w,-1)),v=delta(now.rate,old.rate),id='ch-'+w;
          const expanded=(p.openWeeks||[]).includes(w);
          const bar=finite(v)?'<i class="ch-delta"><i style="width:'+Math.abs(v)*50/max+'%;'+(v<0?'right':'left')+':50%"></i></i>':'';
          return '<div class="ch-week-row" role="row"><div role="cell">'+button('<span aria-hidden="true">'+(expanded?'−':'+')+'</span> '+periodLabel(w,endOf(w)),()=>{
            const open=new Set(p.openWeeks||[]);expanded?open.delete(w):open.add(w);p.openWeeks=[...open];rerender();
          },'ch-disclose','data-focus="'+id+'" aria-expanded="'+expanded+'" aria-controls="'+id+'"')+'</div>'+
          '<span role="cell"><em>Prior</em>'+value(M,old)+'</span><span role="cell"><em>Team rate</em>'+value(M,now)+'</span>'+
          '<span role="cell" class="'+tone(v)+'"><em>Weekly change</em>'+pill(v)+bar+'</span>'+
          '<span role="cell"><em>Vs goal</em>'+gap(now,goal)+'<small>'+units+'</small></span>'+
          '<span role="cell"><em>Sessions</em>'+(loaded?(byWeek.get(add(w,-7))?.length||0)+' → '+(byWeek.get(w)?.length||0)+'<small>Prior → current</small>':'Source missing')+'</span></div>'+
          '<div role="row" id="'+id+'" '+(expanded?'':'hidden')+'><div role="cell" aria-colspan="6">'+(expanded?breakdown(w,now,old):'')+'</div></div>';
        }).join('')+'</div></section>';
    }
    function evidence(e,practice,full=false){
      const found=matches(e);
      const snippets=found.map(x=>x.hit);
      const practiceHit=practice&&mention(e.desc);
      if(practiceHit)snippets.push(practiceHit);
      const text=String(e.desc||'');
      let cursor=0,highlights='';
      for(const {i,j,word} of snippets.sort((a,b)=>a.i-b.i)){
        const gap=text.slice(cursor,i);
        highlights+=!full&&gap.length>170?esc(gap.slice(0,cursor?90:0))+' … '+esc(gap.slice(-80)):esc(gap);
        highlights+='<mark>'+esc(word)+'</mark>';
        cursor=j;
      }
      highlights+=esc(full?text.slice(cursor):text.slice(cursor,cursor+90)+(text.length>cursor+90?' …':''));
      const original=String(e.raw?.recordedType||'').trim();
      return '<div class="ch-evidence">'+(original?'<small>Imported type &middot; '+esc(original)+'</small>':'')+
        types(e).map(name=>'<span class="ch-source">'+esc(name)+(found.some(x=>x.name===name)?' (description)':'')+'</span>').join('')+
        '<small class="ch-match">'+(snippets.length?highlights:esc(full?text:text.slice(0,125)))+'</small></div>';
    }
    function outcomes(){
      const rows=new Map(metrics.map(m=>[m,records.get(m).filter(e=>e.date>=start&&(!p.mentionsOnly||mention(e.desc)))]));
      const labels=new Map(),byType=new Map();
      for(const [m,list] of rows){
        const groups=new Map();
        for(const e of list){
          for(const key of new Set(types(e).map(name=>{
            const key=name.toLowerCase();
            if(!labels.has(key))labels.set(key,name);
            return key;
          }))){
            if(!groups.has(key))groups.set(key,[]);
            groups.get(key).push(e);
          }
        }
        byType.set(m,groups);
      }
      const options=Array.from(labels.values());
      options.sort((a,b)=>a.localeCompare(b));
      const disabled=new Set(p.omitTypes||[]);
      const visible=options.filter(t=>!disabled.has(t));
      let detail='';
      const line=(t,index)=>'<div class="ch-heat-row" role="row"><strong role="rowheader">'+esc(t||'Selected types together')+'</strong>'+
        metrics.map(m=>{
          const groups=byType.get(m);
          const list=selectedEvents(groups,t?[t]:visible);
          if(!list.length)return '<div role="cell" class="ch-empty">No sessions</div>';
          const summary=paired(list,e=>session(m,e)),key=JSON.stringify([t,m]),active=p.heatKey===key;
          if(active){
            detail='<div class="ch-outcome"><div class="d-row d-split"><h3>'+esc(t||'Selected types')+' · '+esc(D.label(L,m))+'</h3>'+
              button('Close records',()=>{delete p.heatKey;rerender()})+'</div>'+
              '<div class="ch-equation">'+stamp('Before',pct(summary.before),'Three prior weeks')+
              stamp('After',pct(summary.after),'Three following weeks')+
              stamp('Average change',pill(summary.change),summary.n+' measured rep-weeks')+
              stamp('Other rep-weeks',summary.pending+summary.missing,summary.pending+' pending · '+summary.missing+' missing evidence')+'</div>'+
              '<small>Select a dated session for the individual chart. Multiple sessions in one rep-week share the same comparison.</small>'+
              beforeAfter(m,summary.rows,'chPaired')+'</div>';
          }
          return '<div role="cell">'+button('<strong>'+(finite(summary.change)?sign(changeValue(summary.change))+(changeValue(summary.change)*100).toFixed(2)+' pp':summary.pending?'Awaiting data':'No comparison')+'</strong>'+
            '<span>'+pct(summary.before)+' → '+pct(summary.after)+'</span>'+
            '<small>'+summary.n+' / '+summary.rows.length+' rep-week'+(summary.rows.length===1?'':'s')+' measured · '+list.length+' session'+(list.length===1?'':'s')+'</small>',
            ()=>{p.heatKey=active?'':key;rerender();if(!active)document.querySelector('.ch-outcome')?.scrollIntoView({block:'nearest'})},
            'ch-heat-tile ch-'+heat(summary.change),'data-focus="heat-'+index+m+'" aria-expanded="'+active+'"')+'</div>';
        }).join('')+'</div>';
      const matrix=[null,...visible].map(line).join('');
      return '<section id="chCoaching" class="d-card" tabindex="-1"><div><h2>Average change after coaching</h2>'+
        '<small>'+periodLabel(start,finish)+' · '+esc(L==='retail'?'Retail':'Referral')+' · Select a colored box to see the sessions. Other factors can also affect these results.</small></div>'+
        '<p>Scorecard and Team meeting match the description or imported type. All other sessions count as 1:1 Coaching, even when the imported type is blank.</p>'+
        '<small>Open a box to check the original wording. A session matching both categories appears in both rows. The combined row counts each session once and measures each rep-week once.</small>'+
        '<div class="d-row ch-switch">'+button('Roleplay or practice mentioned',()=>{
          p.mentionsOnly=!p.mentionsOnly;delete p.heatKey;p.tables={};rerender();
        },'','data-focus="practice-mentions" aria-pressed="'+!!p.mentionsOnly+'"')+
        '<small>'+(p.mentionsOnly?'Showing matching descriptions only. Select a box to read the highlighted wording. A mention may describe a plan or something that did not happen.':'Optional keyword filter on coaching descriptions. A mention does not confirm practice.')+'</small></div>'+
        (options.length?'<div class="d-row ch-switch">'+
          button('All types',()=>{p.omitTypes=[];rerender()})+button('Clear',()=>{p.omitTypes=options.slice();rerender()})+
          options.map((t,i)=>button(esc(t),()=>{disabled.has(t)?disabled.delete(t):disabled.add(t);p.omitTypes=[...disabled];rerender()},'','aria-pressed="'+!disabled.has(t)+'" data-focus="type-'+i+'"')).join('')+'</div>'+
          '<div class="ch-legend"><span class="ch-down3">−10 pp</span><span class="ch-down2">−5</span><span class="ch-down1">Decline</span><span class="ch-flat">Flat</span><span class="ch-up1">Gain</span><span class="ch-up2">+5</span><span class="ch-up3">+10 pp</span></div>'+
          '<div class="d-scroll" tabindex="0" role="region" aria-label="Coaching outcomes by type"><div class="ch-matrix" role="table" aria-label="Average observed change by coaching type" style="--ch-cols:'+metrics.length+'"><div role="row" class="ch-heat-row"><span role="columnheader">Coaching type</span>'+
          metrics.map(m=>'<strong role="columnheader">'+esc(D.label(L,m))+'</strong>').join('')+'</div>'+matrix+'</div></div>'+detail+
          '<small>Each column uses that KPI’s Quick Focus matches. Each coached rep-week counts once per row. Compare the three weeks before and after, skipping the coaching week and missing volume. Wait for the full follow-up window through '+A+'. Weight each measurable pair by its smaller volume. Unlike the headline, this includes repeat weeks and partial samples. Overlapping sessions can affect results.</small>':
          (p.mentionsOnly?'<p>No matching wording in available descriptions. Practice status is unknown.</p>':'<p>No matching sessions in the selected window. Check the coaching source or choose another period.</p>'))+'</section>';
    }
    const jump=id=>{
      const node=document.getElementById(id);
      node?.focus({preventScroll:true});
      node?.scrollIntoView({block:'start'});
    };
    if(p.showHeat){delete p.showHeat;requestAnimationFrame(()=>jump('chCoaching'));}
    const links='<nav aria-label="Team health sections" class="d-row ch-jump">'+
      [['chWeekly','Weekly changes'],['chCoaching','Change by coaching type'],['chTrend','Trend and sessions'],['crSummary','Team summary']]
        .map(([id,label])=>button(label+' ↓',()=>jump(id))).join('')+'</nav>';
    return '<div class="ch-health">'+headline()+links+'<div id="chTrend" tabindex="-1">'+chart(points,selected)+'</div>'+weekly()+outcomes()+'</div>';
  }
  const api={render,paired,mention,types,selectedEvents};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.CGHealth=api;
})(globalThis);
