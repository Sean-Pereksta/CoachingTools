/* Weekly Review email editions and offline exports from the shared accountability model. */
(function(root){
  'use strict';
  const palette = {ink:'#163447', sub:'#536a76', teal:'#176d66', late:'#bd811b', open:'#b34b40', pale:'#ecf2f3', line:'#d7e1e2'};
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g,' ').trim();
  const filePart = value => clean(value).replace(/[<>:"/\\|?*.]/g,'_').slice(0,100) || 'Unassigned';
  const people = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;
  const pct = n => `${Math.round(n)}%`;
  const oneDecimal = n => Number(n).toLocaleString('en-US',{maximumFractionDigits:1});
  const date = value => {
    if (!value) return 'date unknown';
    const d = new Date(String(value).slice(0,10)+'T12:00:00Z');
    return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  };
  const shortWeek = value => String(value || '').slice(0,10);
  const onTime = item => !item.due ? 'No needs due' : item.rate == null ? `${item.onTime}/${item.due} verified on time · coverage unknown` : `${item.onTime}/${item.due} · ${pct(item.rate)}`;
  const tone = status => ({'Behind':palette.open,'Needs a check':'#8b5f12','Caught up':palette.teal,'Check data':palette.sub}[status] || palette.ink);
  const valueOf = (n,unit='%') => n == null ? 'unknown' : oneDecimal(n)+(unit==='%'?'%':'');
  const sample = c => c.denominator == null ? '' : c.numerator == null ? `${c.denominator} ${c.sampleLabel || 'eligible opportunities'}` : `${c.numerator}/${c.denominator} eligible`;
  const result = c => c.measured ? [c.displayValue || valueOf(c.result,c.unit),sample(c)].filter(Boolean).join(' · ') : '';
  const action = c => c.action==='Monitor' && c.nextCheck ? `Monitor until ${date(c.nextCheck)}` : c.action;
  const point = text => `<p style="margin:4px 0 8px;line-height:1.45">${esc(text)}</p>`;
  const small = html => `<p style="font-size:12px;color:${palette.sub};line-height:1.45;margin:6px 0">${html}</p>`;
  const smallText = text => small(esc(text));
  const heading = text => `<h2 style="color:${palette.ink};font-size:17px;margin:22px 0 7px;line-height:1.28">${esc(text)}</h2>`;
  function shell(edition,model,title,body){
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>@media(max-width:560px){.qr-pad{padding:12px!important}.qr-trend{display:none!important}.qr-cell{padding:6px 3px!important;font-size:12px!important}.qr-only-wide{display:none!important}}@media print{tr{break-inside:avoid}}</style></head><body style="margin:0;background:#fff;color:${palette.ink};font:14px/1.45 'Segoe UI',Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:760px;margin:0 auto;border-collapse:collapse"><tr><td class="qr-pad" style="padding:20px 22px">${small(`<strong style="color:${palette.teal}">ALL-STAR REPORT &nbsp; / &nbsp; ${esc(edition.toUpperCase())}</strong> &nbsp; / &nbsp; ${esc(shortWeek(model.week))}`)}<h1 style="font-size:25px;margin:3px 0 5px;line-height:1.2">${esc(title)}</h1>${body}</td></tr></table></body></html>`;
  }
  function table(headers,body,classes=[]){
    const head = headers.map((h,i)=>`<th scope="col" align="left" class="qr-cell ${classes[i]||''}" style="padding:7px 5px;background:${palette.pale};font-size:12px;color:${palette.sub}">${esc(h)}</th>`).join('');
    const rows = body.map(cells=>'<tr>'+cells.map((v,i)=>`<td valign="top" class="qr-cell ${classes[i]||''}" style="padding:8px 5px;border-bottom:1px solid ${palette.line};font-size:13px">${v}</td>`).join('')+'</tr>').join('');
    return `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
  }
  function bar(parts){
    const sum=parts.reduce((n,p)=>n+p[0],0);
    if(!sum) return '';
    const cols=parts.filter(([value])=>value>0).map(([value,color])=>{
      const width=(value*100/sum).toFixed(2)+'%';
      return `<td width="${width}" bgcolor="${color}" style="width:${width};height:7px;line-height:7px;font-size:1px">&nbsp;</td>`;
    }).join('');
    return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" aria-hidden="true" style="width:100%;border-collapse:collapse;margin:4px 0"><tr>${cols}</tr></table>`;
  }
  function trend(weeks){
    const cols=weeks.map(w=>{
      const height=w.rate==null ? 0 : Math.max(0,Math.min(24,Math.round(w.rate*24/100)));
      const fill=height ? `<tr><td height="${height}" bgcolor="${palette.teal}" style="height:${height}px;line-height:1px;font-size:1px">&nbsp;</td></tr>` : '';
      return `<td valign="bottom" style="padding-right:2px;width:11px"><table role="presentation" cellspacing="0" cellpadding="0" width="100%"><tr><td height="${24-height}" bgcolor="${w.rate==null?'#f7f8f9':palette.pale}" style="height:${24-height}px;line-height:0;font-size:0"></td></tr>${fill}</table></td>`;
    }).join('');
    return `<table role="presentation" cellspacing="0" cellpadding="0" aria-hidden="true" style="margin:2px 0"><tr>${cols}</tr></table>`;
  }
  function weeklyLine(weeks){
    return weeks.map(w=>`${date(w.week)} ${w.onTime}/${w.due}${w.due&&w.rate==null?' (unverified)':''}`).join(' · ');
  }
  function warnings(item){
    const parts=[];
    if(item.unverified) parts.push(`${people(item.unverified,'due need has','due needs have')} unverified coaching coverage`);
    if(item.timingUnknown) parts.push(`${people(item.timingUnknown,'need has','needs have')} no verified due date`);
    if(item.unknownBacklog) parts.push(`${people(item.unknownBacklog,'outstanding need requires','outstanding needs require')} a source or topic check`);
    return parts.length ? parts.join('. ')+'.' : '';
  }
  function section(title,html,text){return {html:heading(title)+html,text:title+'\n'+text};}
  function report(audience,model,title,subject,filename,sections,options,more){
    return {audience,week:model.week,cutoff:model.cutoff,to:clean(options.to),subject,filename,
      html:shell(audience+' review',model,title,sections.map(s=>s.html).join('')),
      text:[title,`Reporting week ${model.week} · Cutoff ${model.cutoff}`,...sections.map(s=>s.text)].join('\n\n'),...more};
  }
  function findCoach(model,name){
    const item=model.coaches.find(c=>c.coach===name);
    if(!item) throw Error('Select an in-scope coach to generate a team email.');
    return item;
  }
  const priorities={'Act today':0,'Coach this week':1,'Check data':2,'Recognize progress':3,'Monitor':4};
  function defaultFocus(model,coachName){
    const coach=findCoach(model,coachName);
    return coach.queue.filter(row=>row.action==='Act today'||row.action==='Coach this week')
      .slice().sort((a,b)=>priorities[a.action]-priorities[b.action]||
        (b.primary.need?.daysOverdue||0)-(a.primary.need?.daysOverdue||0)||
        Number(b.primary.signals?.includes('Corrective concern')||false)-Number(a.primary.signals?.includes('Corrective concern')||false)||
        a.repName.localeCompare(b.repName)).slice(0,3).map(row=>({repId:row.repId,behaviorId:row.primary.behaviorId}));
  }
  function selectedFocus(model,coach,options){
    const picks=Array.isArray(options.focus)?options.focus:defaultFocus(model,coach.coach);
    const seen=new Set(), rows=[];
    const byRep=new Map(coach.queue.map(row=>[row.repId,row]));
    for(const pick of picks){
      if(seen.has(pick.repId))continue;
      const row=byRep.get(pick.repId), cell=row?.cells.find(c=>c.behaviorId===pick.behaviorId);
      if(!cell)continue;
      rows.push({row,cell,note:clean(pick.note)});seen.add(pick.repId);
      if(rows.length===3)break;
    }
    return rows;
  }
  function coachingDate(cell){
    return cell.need?.coachedDate || cell.coachedDate || cell.linkedCoaching?.date || '';
  }
  function story(row,c,note){
    const parts=[c.reason];
    if(result(c))parts.push(result(c)+'.');
    const coached=coachingDate(c);
    if(coached && !String(c.reason).includes(coached))parts.push(`Matching coaching ${date(coached)}.`);
    if(!coached && c.need?.status==='open') {
      if(c.dueDate && !String(c.reason).includes(c.dueDate))parts.push(`First coaching due ${date(c.dueDate)}.`);
      parts.push('Schedule and document the first conversation.');
    }else if(c.action==='Act today' && coached)parts.push('Review the latest evidence together and record the follow-up outcome.');
    if(c.signals?.includes('Corrective concern'))parts.push(`${c.streak} successive measured misses warrant coach review.`);
    if(c.nextCheck && !String(c.reason).includes(c.nextCheck))parts.push(`Next check ${date(c.nextCheck)}.`);
    if(note)parts.push(note);
    return {title:`${row.repName} · ${c.behavior}`, text:[...new Set(parts.filter(Boolean))].join(' '), action:action(c)};
  }
  function rankedTopics(topics,key,limit=3){
    const sorted=topics.filter(t=>t[key]>0).slice().sort((a,b)=>b[key]-a[key]||a.behavior.localeCompare(b.behavior));
    const ranks=new Map();
    for(const t of sorted)ranks.set(t[key],(ranks.get(t[key])||0)+1);
    return sorted.slice(0,limit).map(t=>`${t.behavior} · ${t[key]} of ${t.due} ${key==='open'?'still open':'coached'}${ranks.get(t[key])>1?' (tied)':''}`).concat(
      sorted.length>limit&&sorted[limit][key]===sorted[limit-1][key]?
        [`Also tied at ${sorted[limit][key]}: ${sorted.slice(limit).filter(t=>t[key]===sorted[limit][key]).map(t=>`${t.behavior} (${t[key]} of ${t.due})`).join(', ')}.`]:[]);
  }
  function openPlan(item,model){
    const top=item.topics.filter(t=>t.open).slice().sort((a,b)=>b.open-a.open||a.behavior.localeCompare(b.behavior))[0];
    if(!top)return '';
    const weeks=new Set(item.weekly.map(w=>w.week));
    const candidates=model.needs.filter(n=>n.coach===item.coach&&n.dueCoach===item.coach&&n.behaviorId===top.behaviorId&&n.status==='open'&&weeks.has(n.dueWeek)&&n.dueDate<=model.cutoff)
      .sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||a.repName.localeCompare(b.repName));
    const names=[...new Set(candidates.map(n=>n.repName))].slice(0,2);
    return names.length?`Start with ${top.behavior} for ${names.join(' and ')}.`:`Start with ${top.behavior}, with ${people(top.open,'open need','open needs')}.`;
  }
  function ruleGroups(model,coachName){
    const groups=new Map();
    for(const row of model.ruleDetails || []){
      if(coachName!=null && row.coach!==coachName)continue;
      const key=row.ruleId || row.ruleName;
      if(!key)continue;
      let group=groups.get(key);
      if(!group){
        group={ruleId:row.ruleId,ruleName:row.ruleName||row.ruleId,rows:[],verified:0,uncoached:0,unknown:0,requirements:new Set(),criteria:new Set()};
        groups.set(key,group);
      }
      group.rows.push(row);
      if(row.status==='Verified coaching')group.verified++;
      else if(row.status==='No matching coaching')group.uncoached++;
      else group.unknown++;
      for(const item of row.requirements||[])if(item)group.requirements.add(item);
      for(const item of row.criteria||[])if(item)group.criteria.add(item);
    }
    return [...groups.values()].map(group=>({...group,requirements:[...group.requirements],criteria:[...group.criteria],
      rows:group.rows.sort((a,b)=>String(a.coach).localeCompare(String(b.coach))||String(a.repName).localeCompare(String(b.repName))||String(a.repId).localeCompare(String(b.repId)))}))
      .sort((a,b)=>a.ruleName.localeCompare(b.ruleName)||String(a.ruleId).localeCompare(String(b.ruleId)));
  }
  function matchEvidence(entry){
    const terms=(entry.matchedTerms||[]).filter(Boolean).join(', ');
    return [entry.date,entry.source,entry.reason,terms?'Matched terms: '+terms:''].filter(Boolean).join(' · ');
  }
  function ruleCoverage(model,coachName){
    const totals=new Map();
    for(const item of model.ruleCatalog||[]){
      if(coachName!=null && item.coach!==coachName)continue;
      const id=item.ruleId||item.ruleName;
      if(!id)continue;
      if(!totals.has(id))totals.set(id,{ruleId:item.ruleId,ruleName:item.ruleName||id,people:0,assessed:0,pulled:0,unknown:0});
      const counts=totals.get(id);
      for(const field of ['people','assessed','pulled','unknown'])counts[field]+=item[field]||0;
    }
    return [...totals.values()].sort((a,b)=>a.ruleName.localeCompare(b.ruleName)||String(a.ruleId).localeCompare(String(b.ruleId)));
  }
  function ruleTable(groups,executive,cutoff,coverage){
    const title='Who each rule pulled';
    const lead=`Reporting-week rule matches, with documented coaching checked through ${cutoff}. A representative can appear under more than one saved rule.`;
    let html=smallText(lead);
    const text=[lead],included=[];
    const byId=new Map(coverage.map(r=>[r.ruleId,r]));
    const namesById=new Map([...groups,...coverage].map(r=>[r.ruleId||r.ruleName,r.ruleName]));
    const ruleNames=new Map();
    for(const name of namesById.values())ruleNames.set(name,(ruleNames.get(name)||0)+1);
    const labelFor=r=>ruleNames.get(r.ruleName)>1?`${r.ruleName} (${r.ruleId})`:r.ruleName;
    for(const group of groups){
      const label=labelFor(group);
      const counts=`${people(group.rows.length,'rep','reps')} pulled · ${group.verified} coached · ${group.uncoached} without matching coaching · ${group.unknown} unverified`;
      html+=`<h3 style="font-size:15px;margin:14px 0 1px;color:${palette.ink}">${esc(label)}</h3>${smallText(counts)}`;
      text.push('',label,counts);
      const assessment=byId.get(group.ruleId);
      if(assessment?.unknown){
        const gap=`${assessment.assessed} of ${assessment.people} representatives assessed. ${assessment.unknown} lack sufficient pull evidence.`;
        html+=smallText(gap);text.push(gap);
      }
      const perVersion=new Map();
      for(const row of group.rows){
        const version=row.ruleVersion||'version unknown';
        const requirements=row.requirements||[],criteria=row.criteria||[];
        const key=JSON.stringify([version,requirements,criteria]);
        if(!perVersion.has(key))perVersion.set(key,{version,requirements,criteria});
      }
      for(const {version,requirements,criteria} of perVersion.values()){
        const parts=[];
        if(perVersion.size>1)parts.push(`Rule version ${version}.`);
        if(criteria.length)parts.push(`Pulled when: ${criteria.join(' · ')}`);
        parts.push(requirements.length?`Matching coaching must document: ${requirements.join(' · ')}`:'Matching words, phrases or types are unavailable for this rule.');
        html+=smallText(parts.join(' '));
        text.push(...parts);
      }
      const cells=[];
      for(const row of group.rows){
        const context=[executive?row.coach:'',row.behavior,perVersion.size>1?row.ruleVersion:''].filter(Boolean).join(' · ');
        const measure=row.displayValue || (row.result!=null?valueOf(row.result,row.unit):'');
        const eligible=row.denominator==null?'':row.numerator==null?`${row.denominator} eligible`:`${row.numerator}/${row.denominator} eligible`;
        const sampleText=[measure,eligible].filter(Boolean).join(' · ');
        const sourceEvidence=[...new Set([row.source,...(row.sourceEvidence||[])].filter(Boolean))];
        const pullSource=sourceEvidence.length?'Pull evidence: '+sourceEvidence.join(' · '):'';
        const status=row.status||'Rule details unavailable';
        const shade=status==='Verified coaching'?palette.teal:status==='No matching coaching'?palette.open:palette.sub;
        const matchDate=row.matchedDate ? ` · ${row.matchedDate}` : '';
        const evidence=(row.matchedEvidence||[]).map(matchEvidence).filter(Boolean);
        const earlier=(row.priorMatchedEvidence||[]).map(matchEvidence).filter(Boolean).map(s=>'Earlier coaching before this flag: '+s);
        cells.push([`<strong>${esc(row.repName)}</strong>${context?'<br>'+esc(context):''}${sampleText?smallText(sampleText):''}${pullSource?smallText(pullSource):''}`,
          `<strong style="color:${shade}">${esc(status+matchDate)}</strong>${evidence.concat(earlier).map(smallText).join('')}`]);
        text.push([row.repName,context,sampleText,status+matchDate,...evidence,...earlier,pullSource].filter(Boolean).join(' | '));
        included.push({section:'rule detail',ruleId:row.ruleId,repId:row.repId,behaviorId:row.behaviorId,coach:row.coach});
      }
      html+=table([executive?'Representative / coach / behavior':'Representative / behavior','Documented coaching'],cells);
    }
    const unpulled=coverage.filter(r=>r.pulled===0);
    if(unpulled.length){
      const zero=unpulled.filter(r=>r.assessed>0).map(r=>`${labelFor(r)} (${r.assessed} assessed${r.unknown?', '+r.unknown+' unknown':''})`);
      const missing=unpulled.filter(r=>!r.assessed).map(r=>`${labelFor(r)} (${people(r.unknown,'representative','representatives')})`);
      const lines=[zero.length?'Zero pulls among assessed representatives: '+zero.join(' · '):'',missing.length?'No assessed data: '+missing.join(' · '):''].filter(Boolean);
      html+=lines.map(smallText).join('');text.push('',...lines);
    }
    if(!groups.length && !coverage.length){
      const empty='No attributable saved-rule pulls are available for this reporting week and scope.';
      text.push(empty);html+=point(empty);
    }
    return {...section(title,html,text.join('\n')),included};
  }
  function coach(model,coachName,options={}){
    const item=findCoach(model,coachName), sections=[];
    const headline=item.due?`${item.coached} of ${item.due} needs coached · ${item.onTime} on time · ${item.late} late · ${item.open} open`:'No needs due in the latest five reporting weeks.';
    const warning=warnings(item), carry=item.olderOpen?`${people(item.olderOpen,'older need remains','older needs remain')} overdue from before these five weeks.`:'';
    const period=`Five reporting weeks through ${date(model.week)}. Weekly counts show on-time first coachings / due.`;
    const counts=weeklyLine(item.weekly);
    sections.push({html:`<p style="font-size:18px;color:${palette.teal};margin:4px 0 8px"><strong>${esc(headline)}</strong></p>${smallText(period)}${trend(item.weekly)}${smallText(counts)}${carry?point(carry):''}${warning?point(warning):''}`,
      text:[headline,period,counts,carry,warning].filter(Boolean).join('\n')});
    const categoryTitle='Which topics received coaching?';
    const cats=item.categories.map(c=>{
      const detail=`${c.onTime} on time · ${c.late} late · ${c.open} still open${c.unverified?' · '+c.unverified+' unverified':''}`;
      const coverage=!c.due?'No needs due':`${c.coached}/${c.due} coached · ${c.unverified?'coverage unknown':pct(c.coached*100/c.due)}`;
      const chart=bar([[c.onTime,palette.teal],[c.late,palette.late],[c.open,palette.open],[c.unverified||0,palette.line]]);
      return {name:c.category,detail,coverage,chart};
    });
    const rankings=[['Most still open',rankedTopics(item.topics,'open')],['Most coached',rankedTopics(item.topics,'coached')]];
    const plan=openPlan(item,model);
    const charts=cats.length?table(['Category','On time / late / still open','Coverage'],cats.map(c=>[esc(c.name),c.chart+smallText(c.detail),esc(c.coverage)])):point('No categories had first coachings due in this period.');
    sections.push(section(categoryTitle,charts+rankings.map(([label,rows])=>`<p style="margin:10px 0 4px"><strong>${label}</strong><br>${rows.length?rows.map(esc).join('<br>'):'None'}</p>`).join('')+(plan?point(plan):''),
      [...cats.map(c=>`${c.name} · ${c.detail} · ${c.coverage}`),...rankings.map(([label,rows])=>label+'\n'+(rows.join('\n')||'None')),plan].filter(Boolean).join('\n')));
    const focus=selectedFocus(model,item,options);
    const stories=focus.map(({row,cell,note})=>story(row,cell,note));
    const today=item.queue.filter(r=>r.action==='Act today').length;
    const shown=focus.filter(f=>f.cell.action==='Act today').length;
    const balance=today?`${today} due today · ${shown} shown${today>shown?` · ${today-shown} more in Act today`:''}.`:'No reps require action today.';
    const queueText='The full Weekly Review queue and offline workbook include every representative and behavior.';
    const storyHtml=stories.map(s=>`<p style="margin:6px 0 10px"><strong>${esc(s.title)}</strong> &nbsp; <span style="color:${palette.teal}">${esc(s.action)}</span><br>${esc(s.text)}</p>`).join('');
    sections.push(section('Who needs coaching?',point(balance)+storyHtml+smallText(queueText),
      [balance,...stories.map(s=>`${s.title} | ${s.action}\n${s.text}`),queueText].join('\n')));
    const wins=[], details=[];
    let next='';
    for(const row of item.queue)for(const c of row.cells){
      if(c.nextCheck && c.nextCheck>model.cutoff && (!next||c.nextCheck<next))next=c.nextCheck;
      if(c.action==='Recognize progress'||c.recognized){
        const reading=c.displayValue||valueOf(c.result,c.unit);
        const movement=c.previous?.result!=null ? `from ${c.previous.displayValue||valueOf(c.previous.result,c.unit)} to ${reading}` : `at ${reading}`;
        const dateText=coachingDate(c);
        const change=c.improved ? `improved ${movement}` : (c.change===0 && !c.below) ? `sustained goal at ${reading}` : !c.below ? `met goal at ${reading}` : `recorded ${reading}`;
        const timing=dateText ? (c.week>dateText ? ' after the '+date(dateText)+' coaching' : ' · coaching documented '+date(dateText)) : '';
        wins.push({row,c,text:`${row.repName} ${change} on ${c.behavior}${timing}${sample(c)?' · '+sample(c):''}.`});
      }else if(c.action==='Check data'||(c.action==='Monitor'&&(c.materialChange||!c.previous))){
        details.push({row,c});
      }
    }
    wins.sort((a,b)=>Number(b.c.improved)-Number(a.c.improved)||Number(b.c.materialChange)-Number(a.c.materialChange)||a.row.repName.localeCompare(b.row.repName));
    const seenWins=new Set();
    const highlights=wins.filter(w=>!seenWins.has(w.row.repId)&&seenWins.add(w.row.repId)).slice(0,3);
    const intro=highlights.length ? highlights.map(w=>w.text) : [item.coached?`${people(item.coached,'first-coaching need received','first-coaching needs received')} matching support in this five-week cohort.`:'No new recovery to recognize in the measured evidence.'];
    if(next)intro.push(`Next scheduled check ${date(next)}.`);
    const visible=details.slice(0,3);
    const detailRows=visible.map(({row,c})=>[row.repName+' · '+c.behavior,action(c),[c.reason,c.nextCheck?'Next check '+date(c.nextCheck):''].filter(Boolean).join(' ')]);
    sections.push(section('Progress and upcoming checks',intro.map(point).join('')+(visible.length?table(['Representative / behavior','Action','Evidence'],detailRows.map(r=>r.map(esc))):''),[...intro,...detailRows.map(r=>r.join(' | '))].join('\n')));
    const included=[...focus.map(f=>({repId:f.row.repId,behaviorId:f.cell.behaviorId,section:'focus',note:f.note})),...highlights.map(w=>({repId:w.row.repId,behaviorId:w.c.behaviorId,section:'recognition'})),...visible.map(v=>({repId:v.row.repId,behaviorId:v.c.behaviorId,section:'details'}))];
    const detail=ruleTable(ruleGroups(model,coachName),false,model.cutoff,ruleCoverage(model,coachName));
    sections.push(detail);
    for(const r of detail.included)included.push(r);
    return report('coach',model,`${coachName}’s weekly coaching review`,`${coachName} | Weekly coaching review | ${model.week}`,`Coach_${filePart(coachName)}_${filePart(model.week)}.eml`,sections,options,{coach:coachName,included});
  }

  function followThrough(coach){
    const weeks=coach.weekly;
    const tail=[];
    for(let i=weeks.length-1;i>=0;i--){
      if(!weeks[i].due||weeks[i].rate==null||weeks[i].onTime!==weeks[i].due)break;
      tail.unshift(weeks[i]);
    }
    if(tail.length){
      const count=tail.reduce((total,w)=>total+w.due,0);
      const howMany=count===1?'The one':count===2?'Both':'All '+count;
      return `${howMany} first ${count===1?'coaching was':'coachings were'} on time ${tail.length===1?'in the latest week':'over the last '+tail.length+' weeks'}.`;
    }
    const latest=weeks.at(-1), previous=weeks.at(-2);
    if(latest?.due && latest.rate!=null){
      const tied=previous&&latest.due===previous.due&&latest.onTime===previous.onTime&&previous.rate!=null;
      return `${latest.onTime} of ${latest.due} due were coached on time ${tied?'in each of the last two weeks':'in the latest week'}.`;
    }
    return latest?.due?'Verify the latest week’s coaching records.':'No first coachings were due in the latest week.';
  }
  function breakdown(c){
    const oldest=c.backlog[0], descriptions=[];
    let title;
    if(oldest){
      title=c.overdueNeeds===1?'Close one gap':c.overdueReps===c.overdueNeeds?`Reach ${people(c.overdueReps,'representative','representatives')}`:'Clear the oldest gap';
      descriptions.push(`${oldest.repName}’s ${oldest.behavior} was due ${date(oldest.dueDate)} and is ${people(oldest.daysOverdue,'day','days')} overdue.`);
      const topics=new Map();
      for(const n of c.backlog)topics.set(n.behavior,(topics.get(n.behavior)||0)+1);
      const common=[...topics].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];
      if(common[1]>1)descriptions.push(`${common[0]} accounts for ${common[1]} of ${c.overdueNeeds} overdue needs.`);
      const other=c.backlog.find(n=>n.repId!==oldest.repId&&n.behavior===oldest.behavior)||c.backlog.find(n=>n.repId!==oldest.repId);
      descriptions.push(other?`Agree a coaching date for ${oldest.repName}, then follow up with ${other.repName} on ${other.behavior}.`:`Agree a completion date for ${oldest.repName}’s ${oldest.behavior} conversation.`);
    }else if(c.status==='Check data'){
      title='Verify coaching coverage';
      descriptions.push('Review the missing source, topic matches or due dates before assessing the outstanding workload.');
    }else{
      title=c.due?'Recognize follow-through':'No needs due';
      descriptions.push(c.due?`${c.coached} of ${c.due} needs received matching coaching. No verified first coaching is overdue.`:'There are no first coachings due in this window and no verified overdue needs.');
      if(c.late)descriptions.push(`${people(c.late,'coaching was','coachings were')} late.`);
    }
    if(c.olderOpen)descriptions.push(`${people(c.olderOpen,'overdue need carries','overdue needs carry')} forward from before these five weeks.`);
    descriptions.push(followThrough(c));
    const warning=warnings(c);
    if(warning)descriptions.push(warning);
    return {title,body:descriptions.join(' ')};
  }
  function executive(model,options={}){
    const coaches=model.coaches, sections=[];
    const statuses=new Map();
    for(const c of coaches)statuses.set(c.status,(statuses.get(c.status)||0)+1);
    const subject='Coach follow-up | '+['Behind','Needs a check','Caught up','Check data'].filter(s=>statuses.has(s)).map(s=>{
      let label=s.toLowerCase();
      if(s==='Needs a check'&&statuses.get(s)!==1)label='need a check';
      return `${statuses.get(s)} ${label}`;
    }).join(', ');
    const order='Ranked by the oldest outstanding first coaching. On-time rates cover the latest five reporting weeks. Each weekly bar uses a 0–100% scale.';
    const threshold=model.behindDays;
    const rules=Number.isFinite(threshold) ? `Behind starts at ${people(threshold,'day','days')} overdue. ${threshold>1?'Needs a check covers '+(threshold===2?'1 day':'1–'+(threshold-1)+' days')+' overdue. ':''}Caught up means zero verified overdue needs with complete coaching coverage.` : '';
    const rows=coaches.map((c,i)=>{
      const progress=c.rate==null?'':bar([[c.onTime,palette.teal],[Math.max(0,c.due-c.onTime),palette.line]]);
      return [`<strong>${i+1}. ${esc(c.coach)}</strong><br><span style="color:${tone(c.status)}">${esc(c.status)}</span>`,
        `<strong>${esc(onTime(c))}</strong>${progress}`,trend(c.weekly),`${people(c.overdueReps,'rep','reps')}<br>${people(c.overdueNeeds,'need','needs')}`,c.overdueNeeds?esc(people(c.oldestDays,'day','days')):'—'];
    });
    sections.push({html:smallText(order)+(rows.length?table(['Coach / status','On time / due','Weekly trend','Overdue now','Oldest'],rows,['','','qr-trend','','']):point('No coaches in the selected scope.'))+(rules?smallText(rules):''),
      text:[order,...coaches.map((c,i)=>`${i+1}. ${c.coach} | ${c.status} | ${onTime(c)}${c.due?' on time':''} | ${people(c.overdueReps,'rep','reps')} / ${people(c.overdueNeeds,'need','needs')} overdue | oldest ${c.overdueNeeds?people(c.oldestDays,'day','days'):'—'}`),rules].filter(Boolean).join('\n')});
    const summaries=coaches.map(c=>({c,summary:breakdown(c)}));
    sections.push(section('Coach by coach',summaries.map(({c,summary})=>`<div style="border-top:1px solid ${palette.line};padding:9px 0"><h3 style="font-size:15px;margin:0;color:${palette.ink}">${esc(c.coach)} · ${esc(summary.title)}</h3>${point(summary.body)}${smallText('On time / due by week · '+weeklyLine(c.weekly))}</div>`).join(''),
      summaries.map(({c,summary})=>`${c.coach} · ${summary.title}\n${summary.body}\nOn time / due by week · ${weeklyLine(c.weekly)}`).join('\n\n')));
    const t=model.totals;
    const detail=ruleTable(ruleGroups(model),true,model.cutoff,ruleCoverage(model));
    sections.push(detail);
    const totals=`Across ${people(coaches.length,'coach','coaches')} · ${onTime(t)}${t.due?' on time':''}. ${people(t.overdueReps,'representative has','representatives have')} ${people(t.overdueNeeds,'overdue need','overdue needs')}. ${t.open} open from these five weeks · ${t.olderOpen} older overdue.`;
    sections.push({html:`<div style="border-top:2px solid ${palette.line};margin-top:8px;padding:8px 0">${smallText(totals)}${warnings(t)?smallText(warnings(t)):''}</div>`,text:[totals,warnings(t)].filter(Boolean).join('\n')});
    const included=coaches.map(c=>({coach:c.coach,section:'standings and breakdown',repId:c.backlog[0]?.repId,behaviorId:c.backlog[0]?.behaviorId})).concat(detail.included);
    return report('executive',model,'Coach standings',coaches.length?subject:'Coach follow-up | No coaches in scope',`Executive_${filePart(model.week)}.eml`,sections,options,{included});
  }
  function workbookRows(model,coachName){
    const coaches=coachName==null?model.coaches:[findCoach(model,coachName)];
    const scoped=model.needs.filter(n=>coachName==null||n.coach===coachName||n.dueCoach===coachName);
    const queue=coaches.flatMap(c=>c.queue);
    const queueRows=[];
    for(const row of queue)for(const c of row.cells){
      queueRows.push({'Reporting week':model.week,Cutoff:model.cutoff,Team:row.team,Coach:row.coach,Representative:row.repName,'Rep ID':row.repId,
        Behavior:c.behavior,'Behavior ID':c.behaviorId,Category:c.category,'Next action':action(c),Reason:c.reason,Signals:(c.signals||[]).join(', '),
        'Rep signals':(row.signals||[]).join(', '),'Below goal':c.measured?(c.below?'Yes':'No'):'Unknown',Result:c.measured?c.result:null,'Reported value':c.displayValue,Unit:c.unit,
        Goal:c.goal,Direction:c.direction,Numerator:c.numerator,'Eligible sample':c.denominator,'Sample type':c.sampleLabel,'Minimum sample':c.minSample,
        Source:c.source,'Rule ID':c.ruleId,'Rule version':c.ruleVersion,Evidence:Array.isArray(c.evidence)?c.evidence.join('\n'):c.evidence,
        'Evidence gap':c.gap,'First coaching due':c.dueDate,'Matched coaching':coachingDate(c),'Next check':c.nextCheck,
        'Agreed practice':c.need?.practice||c.practice||c.agreedPractice,Owner:c.need?.owner||c.owner||row.coach});
    }
    const counts=c=>({'First needs due':c.due,'Matching coaching':c.coached,'On time':c.onTime,Late:c.late,'Still open':c.open,'Unverified':c.unverified||0,'Unknown timing':c.timingUnknown||0,'On time %':c.rate});
    const ruleRows=ruleGroups(model,coachName).flatMap(group=>group.rows.map(r=>({'Saved rule':group.ruleName,'Rule ID':r.ruleId,'Rule version':r.ruleVersion,
      'Reporting week':r.week,Cutoff:model.cutoff,Coach:r.coach,Team:r.team,Representative:r.repName,'Rep ID':r.repId,Behavior:r.behavior,'Behavior ID':r.behaviorId,
      'Reported value':r.displayValue,Result:r.result,Unit:r.unit,Numerator:r.numerator,'Eligible sample':r.denominator,
      'Pulled when':(r.criteria||[]).join('\n'),'Source of pull':r.source,'Pull evidence':(r.sourceEvidence||[]).join('\n'),
      'Matching coaching must document':(r.requirements||[]).join('\n'),'Coaching status':r.status,'Matched date':r.matchedDate,
      'Matching evidence':(r.matchedEvidence||[]).map(matchEvidence).join('\n'),'First flagged':r.firstFlagDate,'First coaching due':r.dueDate,
      'Earlier matching coaching before flag':(r.priorMatchedEvidence||[]).map(matchEvidence).join('\n')})));
    const coverage=(model.ruleCatalog||[]).filter(r=>coachName==null||r.coach===coachName).map(r=>({'Saved rule':r.ruleName,'Rule ID':r.ruleId,
      Coach:r.coach,Team:r.team,'Reporting week':model.week,'Representatives':r.people,Assessed:r.assessed,Pulled:r.pulled,'Pull unknown':r.unknown}));
    return {'Full queue':queueRows,'Rule detail':ruleRows,'Rule coverage':coverage,'Coach standings':coaches.map(c=>({Coach:c.coach,Status:c.status,...counts(c),'Overdue reps':c.overdueReps,'Overdue needs':c.overdueNeeds,'Oldest days overdue':c.oldestDays,'Older overdue':c.olderOpen})),
      'Weekly trend':coaches.flatMap(c=>c.weekly.map(w=>({Coach:c.coach,Week:w.week,...counts(w)}))),
      'Categories':coaches.flatMap(c=>c.categories.map(t=>({Coach:c.coach,Category:t.category,...counts(t)}))),
      'Behaviors':coaches.flatMap(c=>c.topics.map(t=>({Coach:c.coach,Behavior:t.behavior,...counts(t)}))),
      'First coaching needs':scoped.map(n=>({Representative:n.repName,'Rep ID':n.repId,Behavior:n.behavior,'Behavior ID':n.behaviorId,Category:n.category,
        'First week':n.firstWeek,'First coaching due':n.dueDate,'Due week':n.dueWeek,Status:n.status,'Matched coaching':n.coachedDate,
        'Days overdue':n.daysOverdue,'Next check':n.nextCheck,'Agreed practice':n.practice,'Coach at first need':n.historicalCoach,
        'Coach when due':n.dueCoach,'Team when due':n.dueTeam,'Current coach':n.coach,'Current owner':n.owner||n.coach,Team:n.team}))};
  }
  function workbook(model,coachName,xlsx=globalThis.XLSX){
    if(!xlsx?.utils)throw Error('Excel support is still loading. Try the workbook export again.');
    const book=xlsx.utils.book_new();
    for(const [name,rows] of Object.entries(workbookRows(model,coachName))){
      const sheet=rows.length?xlsx.utils.json_to_sheet(rows):xlsx.utils.aoa_to_sheet([['No records in the selected scope.']]);
      if(rows.length){
        sheet['!autofilter']={ref:sheet['!ref']};
        sheet['!cols']=Object.keys(rows[0]).map((key)=>({wch:Math.min(60,Math.max(12,key.length+2,...rows.slice(0,40).map(r=>String(r[key]??'').length+1)))}));
      }
      xlsx.utils.book_append_sheet(book,sheet,name);
    }
    return book;
  }
  function encodedBody(str){
    // Encode and wrap each MIME part for safe transport, including long HTML table rows.
    const bytes=new TextEncoder().encode(String(str).replace(/\r\n|\r|\n/g,'\r\n'));
    if(typeof Buffer!=='undefined')return Buffer.from(bytes).toString('base64');
    const chunks=[];
    for(let i=0;i<bytes.length;i+=8192)chunks.push(String.fromCharCode(...bytes.subarray(i,i+8192)));
    return btoa(chunks.join(''));
  }
  function subjectHeader(input){
    const subject=clean(input);
    if(/^[\x20-\x7e]{0,68}$/.test(subject))return subject;
    let chunk='',parts=[];
    for(const ch of subject){
      if(new TextEncoder().encode(chunk+ch).length>42){
        parts.push(`=?UTF-8?B?${encodedBody(chunk)}?=`);
        chunk='';
      }
      chunk+=ch;
    }
    if(chunk)parts.push(`=?UTF-8?B?${encodedBody(chunk)}?=`);
    return parts.join('\r\n ');
  }
  function eml(report,stamp={}){
    const time=new Date(stamp.time??Date.now());
    if(Number.isNaN(+time))throw Error('Invalid email export date.');
    const suffix=clean(stamp.suffix||Math.random().toString(36).slice(2)).replace(/[^a-zA-Z0-9-]/g,'').slice(0,48);
    const boundary='=_weekly_'+time.getTime()+'_'+suffix;
    const lines=['X-Unsent: 1',`Date: ${time.toUTCString()}`,`Subject: ${subjectHeader(report.subject)}`];
    if(report.to)lines.push(`To: ${clean(report.to)}`);
    lines.push('MIME-Version: 1.0',`Content-Type: multipart/alternative; boundary="${boundary}"`,'');
    for(const [type,content] of [['plain',report.text],['html',report.html]]){
      const wrapped=(encodedBody(content).match(/.{1,76}/g)||['']).join('\r\n');
      lines.push(`--${boundary}`,`Content-Type: text/${type}; charset="utf-8"`,'Content-Transfer-Encoding: base64','',wrapped,'');
    }
    lines.push(`--${boundary}--`,'');
    return lines.join('\r\n');
  }
  async function zip(reports,options={}){
    if(!reports.length)throw Error('Select a weekly report to export.');
    const isCurrent=options.isCurrent||(()=>true);
    const check=()=>{if(!isCurrent())throw new DOMException('Weekly Review changed during export.','AbortError');};
    const archive=globalThis.QualtricsEmailPackage?.create(isCurrent);
    const Zip=options.JSZip||globalThis.JSZip;
    if(!archive&&!Zip)throw Error('ZIP support is still loading. Try the export again.');
    const bundle=archive?null:new Zip();
    const names=new Set();
    async function add(name,body){
      check();
      let candidate=name,version=1;
      while(names.has(candidate.toLowerCase()))candidate=name.replace(/(\.[^.]+)$/,`-${++version}$1`);
      names.add(candidate.toLowerCase());
      if(archive)await archive.add(candidate,'file',[body]);else bundle.file(candidate,body);
    }
    try{
      for(const r of reports)await add(r.filename,eml(r));
      if(options.model){
        const model=options.model, xlsx=options.XLSX||globalThis.XLSX;
        const scopes=reports.some(r=>r.audience==='executive')?[null]:[...new Set(reports.map(r=>r.coach))];
        for(const scope of scopes){
          const book=workbook(model,scope,xlsx);
          await add(`${scope?filePart(scope):'All_coaches'}_weekly_review_${filePart(model.week)}.xlsx`,xlsx.write(book,{type:'array',bookType:'xlsx'}));
        }
      }
      const output=archive?await archive.finish(options.onProgress):await bundle.generateAsync({type:'blob'},options.onProgress);
      check();return output;
    }finally{archive?.close();}
  }
  const api={coach,executive,defaultFocus,eml,zip,workbookRows,workbook,ruleGroups,ruleCoverage};
  root.WeeklyReviewEmails=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
