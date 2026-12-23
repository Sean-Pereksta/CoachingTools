/* Weekly Review email editions and offline exports from the shared accountability model. */
(function(root){
  'use strict';
  const palette = {ink:'#142e4b', sub:'#536a7d', teal:'#087260', late:'#995406', open:'#b43437', pale:'#f1f6fb', line:'#d7e1e2'};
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
  const tone = status => ({'Behind':palette.open,'Needs a check':palette.late,'Caught up':palette.teal,'Check data':palette.sub}[status] || palette.ink);
  const valueOf = (n,unit='%') => n == null ? '' : oneDecimal(n)+(unit==='%'?'%':'');
  const action = c => c.action==='Monitor' && c.nextCheck ? `Monitor until ${date(c.nextCheck)}` : c.action;
  const point = text => `<p style="margin:4px 0 9px;line-height:1.45">${esc(text)}</p>`;
  const smallText = text => `<p style="font-size:12px;color:${palette.sub};line-height:1.45;margin:6px 0">${esc(text)}</p>`;
  const heading = text => `<h2 style="font-size:18px;margin:20px 0 8px;line-height:1.28">${esc(text)}</h2>`;
  const strong = (text,color=palette.ink) => `<strong style="color:${color}">${esc(text)}</strong>`;
  const layout = (body,style='') => `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;${style}">${body}</table>`;
  function panel(body,color=palette.pale) {
    return layout(`<tr><td bgcolor="${color}" style="padding:13px 15px;border-radius:8px">${body}</td></tr>`);
  }
  function shell(edition,model,title,body){
    const brand=layout(`<tr><td width="40" align="center" bgcolor="${palette.ink}" style="font-size:23px;color:#ffd36e;border-radius:8px">★</td>
      <td style="padding-left:10px">${strong('All-Star Report')}<br><span style="color:${palette.sub};font-size:12px">${esc(edition)}</span></td>
      <td align="right" style="font-size:12px;color:${palette.sub}">Week ending<br>${strong(shortWeek(model.week))}</td></tr>`);
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
      <style>table{font-family:'Segoe UI',Arial,sans-serif;color:${palette.ink}}td,th{overflow-wrap:anywhere;word-break:normal}tr{break-inside:avoid}
      @media(max-width:560px){.qr-pad{padding:12px!important}.qr-cell{padding:6px 3px!important;font-size:12px!important}.qr-week{padding:2px!important;font-size:11px!important}.qr-stack{display:block!important;width:auto!important;padding:4px!important}.qr-kpi{font-size:16px!important}.qr-wide{display:none!important}.qr-title{font-size:21px!important}}</style></head>
      <body style="margin:0;background:white;color:${palette.ink};font:14px/1.45 'Segoe UI',Arial,sans-serif">
      ${layout(`<tr><td class="qr-pad" style="padding:22px 24px;border-top:5px solid ${palette.ink}">${brand}
      <h1 class="qr-title" style="font-size:25px;border-top:1px solid ${palette.line};padding-top:15px;margin:14px 0 8px;line-height:1.22">${esc(title)}</h1>${body}
      <div style="margin-top:20px;border-top:1px solid ${palette.line}">${smallText('All-Star Report   /   Qualtrics   /   Weekly Report')}</div></td></tr>`,'margin:0 auto;max-width:720px;table-layout:fixed;')}
      </body></html>`;
  }
  function table(headers,body,widths=[]){
    const head=headers.map((h,i)=>`<th scope="col" align="left" class="qr-cell" ${widths[i]?`width="${widths[i]}%"`:''} style="padding:8px;background:${palette.ink};color:white;font-size:12px">${esc(h)}</th>`).join('');
    return `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;table-layout:fixed"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }
  function cell(html,style='',span=1){
    return `<td class="qr-cell" colspan="${span}" valign="top" style="padding:9px 8px;border-bottom:1px solid ${palette.line};font-size:13px;line-height:1.45;${style}">${html}</td>`;
  }
  function bar(rate){
    if(rate==null)return '';
    const color=rate>=80?palette.teal:'#4877b3';
    return layout('<tr>'+[[rate,color],[100-rate,palette.line]].filter(([n])=>n>0).map(([n,bg])=>
      `<td width="${n}%" bgcolor="${bg}" style="width:${n}%;height:6px;line-height:6px;font-size:1px">&nbsp;</td>`).join('')+'</tr>','margin:5px 0');
  }
  // Keep the adjacent numeric label independent of image support. A 2x PNG
  // gives Outlook a crisp arc without remote requests, CSS gradients or SVG.
  function progressRing(value,total,color=palette.teal){
    if(!Number.isFinite(value)||!Number.isFinite(total)||total<=0)return '';
    try{
      const canvas=root.document?.createElement('canvas');
      if(!canvas)return '';
      canvas.width=canvas.height=84;
      const ctx=canvas.getContext('2d');
      if(!ctx)return '';
      const start=-Math.PI/2, fraction=Math.max(0,Math.min(1,value/total));
      function arc(amount,stroke){
        ctx.beginPath();
        ctx.arc(42,42,34,start,start+2*Math.PI*amount);
        ctx.lineWidth=11;
        ctx.strokeStyle=stroke;
        ctx.stroke();
      }
      arc(1,'#D1DEE4');
      if(fraction)arc(fraction,color);
      const src=canvas.toDataURL('image/png');
      if(!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(src))return '';
      return `<img class="qr-progress-ring" src="${src}" width="42" height="42" alt="" style="width:42px;height:42px;border:0;vertical-align:middle">`;
    }catch{return '';}
  }
  const weekResult = w=>w.due ? `${w.onTime}/${w.due}${w.rate==null?' unverified':''}` : '—';
  function weeklyLine(weeks){
    return weeks.map(w=>`${date(w.week)} ${weekResult(w)}`).join(' · ');
  }
  function warnings(item){
    const parts=[];
    if(item.unverified)parts.push(`${item.unverified} unverified`);
    if(item.timingUnknown)parts.push(`${item.timingUnknown} without a due date`);
    if(item.olderOpen)parts.push(`${item.olderOpen} older overdue`);
    return parts.join(' · ');
  }
  function section(title,html,text){return {html:heading(title)+html,text:title+'\n'+text};}
  function report(audience,model,title,subject,filename,sections,options,more){
    const edition='Qualtrics  /  '+(more.coach||'Leadership');
    return {audience,week:model.week,cutoff:model.cutoff,to:clean(options.to),subject,filename,
      html:shell(edition,model,title,sections.map(s=>s.html).join('')),
      text:[edition,title,`Week ending ${model.week}`,...sections.map(s=>s.text)].filter(Boolean).join('\n\n'),...more};
  }
  function findCoach(model,name){
    const item=model.coaches.find(c=>c.coach===name);
    if(!item)throw Error('Select an in-scope coach to generate a team email.');
    return item;
  }
  function reportableCoaches(model){
    return model.coaches.filter(c=>c.due||c.overdueNeeds||c.unknownBacklog||c.recent?.flags||c.improvement?.length||
      c.queue?.some(r=>r.cells.some(x=>x.measured&&!x.gap)));
  }
  const eligibleFocus = c=>!!(c?.measured&&!c.gap&&(c.weeklyNeed ?? (!c.warning&&c.below&&['Act today','Coach this week'].includes(c.action))));
  const coachingDate = c=>c.need?.coachedDate||c.coachedDate||c.linkedCoaching?.date||'';
  function candidates(coach){
    return coach.queue.map(row=>({row,cell:row.cells.find(eligibleFocus)})).filter(p=>p.cell)
      .sort((a,b)=>Number(b.cell.action==='Act today')-Number(a.cell.action==='Act today')||
        (b.cell.need?.daysOverdue||0)-(a.cell.need?.daysOverdue||0)||
        b.cell.streak-a.cell.streak||a.row.repName.localeCompare(b.row.repName));
  }
  function defaultFocus(model,coachName){
    return candidates(findCoach(model,coachName)).slice(0,3).map(({row,cell})=>({repId:row.repId,behaviorId:cell.behaviorId}));
  }
  function selectedFocus(model,coach,options){
    const picks=Array.isArray(options.focus)?options.focus:defaultFocus(model,coach.coach);
    const seen=new Set(), rows=[], byRep=new Map(coach.queue.map(row=>[row.repId,row]));
    for(const pick of picks){
      if(!pick||seen.has(pick.repId))continue;
      const row=byRep.get(pick.repId), cell=row?.cells.find(c=>c.behaviorId===pick.behaviorId);
      if(!eligibleFocus(cell))continue;
      rows.push({row,cell,note:clean(pick.note)});seen.add(pick.repId);
      if(rows.length===3)break;
    }
    return rows;
  }

  // Each eligible rep and behavior contributes one signed change. A fall in
  // a lower-is-better metric is an improvement. Never add unlike units.
  const impactValue = g => {
    const v=Number(g.average.toFixed(1));
    return (v>0?'+':'')+oneDecimal(v)+(g.unit==='pp'?' pp':' '+g.label);
  };
  function improvementText(groups){
    return groups?.length ? groups.map(g=>`${impactValue(g)} (n=${g.count})`).join(' · ') : 'Awaiting paired results';
  }
  const impactColor = g => g.average>0 ? palette.teal : g.average<0 ? palette.open : palette.sub;
  function improvementBlock(groups){
    const title='Average improvement after coaching';
    const rows=(groups||[]).map(g=>`${impactValue(g)} across ${people(g.count,'comparison','comparisons')}`);
    const copy=rows.length?rows.join(' · '):'Awaiting results from both before and after coaching.';
    const method='Up to 3 measured weeks before and after, excluding the coaching week. Rates use percentage points (pp).';
    const html=rows.length?rows.map((s,i)=>strong(s,impactColor(groups[i]))).join(' · '):esc(copy);
    return {html:`<div style="margin:14px 0 4px">${strong(title)}<br>${html}${rows.length?smallText(method):''}</div>`,
      text:[title,copy,rows.length?method:''].filter(Boolean).join('\n')};
  }
  const coverageText=(rate,yes,total)=>rate==null?'—':oneDecimal(rate)+'% ('+yes+'/'+total+')';
  const repText=r=>coverageText(r?.repRate,r?.withMatch,r?.scorableReps);
  const flagText=r=>coverageText(r?.rate,r?.matched,r?.scorable);
  const completionText=c=>coverageText(c.completionRate,c.coached,c.scorableDue);
  const needText=c=>c.weeklyNeed ? people(c.weeklyNeed.reps,'rep','reps')+' · '+people(c.weeklyNeed.needs,'need','needs') : '—';
  const historyText=c=>c.lastSavedWeek?'Last saved '+date(c.lastSavedWeek):c.status==='First report'?'No prior week':'';
  const recentDates=(r,cutoff)=>r?.start?' · '+date(r.start)+' – '+date(cutoff):'';
  function recentBlock(item,cutoff){
    const r=item.recent;
    if(!r?.flags)return null;
    const title='Recent coaching'+recentDates(r,cutoff);
    const values=[repText(r)+' reps coached',flagText(r)+' flags covered',
      r.unknown?people(r.unknown,'flag to verify','flags to verify'):''].filter(Boolean).join(' · ');
    return {html:point(title)+strong(values),text:title+'\n'+values};
  }
  function fiveWeeks(item){
    const kpis=[[item.due?`${item.coached}/${item.due}`:'—','coached',palette.ink],
      [item.rate==null?'—':pct(item.rate),`on time (${item.onTime})`,palette.teal],
      [item.late,'late',palette.late],[item.open,'open',item.open?palette.open:palette.teal]];
    const heading='First coachings due over five weeks';
    const numbers=layout('<tr>'+kpis.map(([value,label,color])=>`<td width="25%" valign="top" style="padding:8px 0"><span class="qr-kpi" style="color:${color};font-size:22px;font-weight:bold">${esc(value)}</span><br><span style="font-size:12px">${esc(label)}</span></td>`).join('')+'</tr>');
    const trend=layout('<tr>'+item.weekly.map(w=>`<td width="20%" class="qr-week" valign="top" style="padding:5px 6px 0 0;font-size:12px">${esc(date(w.week))}${bar(w.rate)}${w.rate==null?'<br>':''}${strong(weekResult(w))}</td>`).join('')+'</tr>');
    const notes=warnings(item);
    const coverage=item.due?`${item.coached}/${item.due} coached · ${item.onTime} on time (${item.rate==null?'unverified':pct(item.rate)}) · ${item.late} late · ${item.open} open`:'No needs due';
    return {html:panel(strong(heading)+numbers+trend+(notes?smallText(notes):'')),
      text:[heading,coverage,weeklyLine(item.weekly),notes].filter(Boolean).join('\n')};
  }
  // Saved instructions belong to the rule, once above its people. Rebuild
  // the formatting toolbar's allowed elements even for imported archives.
  function guidanceContent(saved){
    if(saved?.enabled===false || !saved?.html)return null;
    const title=saved.title && saved.title!=='How to understand this report' ? clean(saved.title) : '';
    let html='',text='';
    if(root.document?.createElement){
      const template=root.document.createElement('template');
      template.innerHTML=String(saved.html);
      function read(node){
        if(node.nodeType===3){text+=node.data;return esc(node.data);}
        if(node.nodeType!==1)return '';
        const tag=node.tagName.toLowerCase();
        if(['script','style','iframe','object','embed','svg','math','template'].includes(tag))return '';
        if(tag==='br'){text+='\n';return '<br>';}
        const body=Array.from(node.childNodes,read).join('');
        if(tag==='a'){
          const href=(node.getAttribute('href')||'').trim();
          if(/^(?:https?:\/\/|mailto:)[^\s<>]+$/i.test(href)){
            text+=' ('+href+')';
            return '<a href="'+esc(href)+'" target="_blank" rel="noopener noreferrer">'+body+'</a>';
          }
        }
        if(['p','div','li'].includes(tag))text+='\n';
        if(['b','strong','i','em','u','ol','ul','li','p','div'].includes(tag))return '<'+tag+'>'+body+'</'+tag+'>';
        return body;
      }
      html=Array.from(template.content.childNodes,read).join('');
    }else{
      text=String(saved.html).replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
      html=esc(text.trim());
    }
    if(!text.trim())return null;
    return {html:(title?strong(title)+'<br>':'')+html,text:[title,text.trim()].filter(Boolean).join('\n')};
  }
  function ruleGroups(model,coachName){
    const groups=new Map();
    // Old saved assessments could include a match even when the observation
    // failed its sample check. Leave saved wording intact, guard re-exports.
    const allowed=new Map();
    if(model.queue)for(const row of model.queue){
      if(coachName!=null&&coachName!==row.coach)continue;
      for(const c of row.cells)if(c.measured&&!c.gap)allowed.set(JSON.stringify([row.repId,c.behaviorId]),c);
    }
    for(const row of model.ruleDetails || []){
      if(coachName!=null && row.coach!==coachName)continue;
      if(model.queue){
        const c=allowed.get(JSON.stringify([row.repId,row.behaviorId]));
        if(!c||row.denominator!=null&&row.denominator<(row.minSample||c.minSample||1))continue;
        if(row.denominator==null&&c.ruleId&&row.ruleId!==c.ruleId)continue;
      }
      const key=row.ruleId || row.ruleName;
      if(!key)continue;
      let group=groups.get(key);
      if(!group){
        group={ruleId:row.ruleId,ruleName:row.ruleName||row.ruleId,rows:[],verified:0,uncoached:0,unknown:0,requirements:new Set(),criteria:new Set()};
        group.guidance=guidanceContent(model.ruleGuidance?.[row.ruleId]);
        groups.set(key,group);
      }
      group.rows.push(row);
      if((row.recentStatus||row.status)==='Verified coaching')group.verified++;
      else if((row.recentStatus||row.status)==='No matching coaching')group.uncoached++;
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

  function reading(c){
    if(c.numerator!=null && c.denominator>0)return `${c.numerator}/${c.denominator}`;
    return c.displayValue || valueOf(c.result,c.unit);
  }
  function ruleSummary(groups,included,pairs){
    const names=new Set(), out=[], rows=[];
    const byRule=new Map();
    for(const pair of pairs){
      if(!byRule.has(pair.ruleId))byRule.set(pair.ruleId,[]);
      byRule.get(pair.ruleId).push(pair);
    }
    for(const group of groups){
      const needs=[],coached=[],unknown=[];
      let goal='';
      for(const r of group.rows){
        names.add(r.repId);
        const status=r.recentStatus||r.status;
        const recent=r.recentMatchedDate||r.matchedDate;
        const person=[r.repName,reading(r)].filter(Boolean).join('  ');
        if(status==='Verified coaching')coached.push(person+(recent?' · '+(r.recentMatch?.kind==='checklist'?'Checklist ':'')+date(recent):''));
        else if(status==='No matching coaching')needs.push(person);
        else unknown.push(person);
        if(r.goal!=null && !group.ruleName.includes(String(r.goal)))goal='Goal '+valueOf(r.goal,r.unit);
        included.push({section:'rule detail',ruleId:r.ruleId,repId:r.repId,behaviorId:r.behaviorId,coach:r.coach});
      }
      // Source observations and per-person criteria belong only in the workbook.
      const requirements=group.requirements.filter(t=>!/^An explicit coaching impact assignment|^No topic phrase/.test(t))
        .map(t=>t.replace(/^Coaching description contains any of /,'In the notes, use any of ').replace(/^Coaching type contains any of /,'Coaching type can include ')).join(' ');
      const unverified=unknown.length?'Verify coaching history: '+unknown.join(', '):'';
      const lines=(xs,color)=>xs.length?xs.map(x=>strong(x,color)).join('<br>'):'—';
      const name=strong(group.ruleName)+(goal?`<br><span style="color:${palette.sub}">${esc(goal)}</span>`:'');
      const metrics=byRule.get(group.ruleId);
      const gain=metrics?.length?'Average improvement: '+improvementText(root.WeeklyReviewModel.summarizeImprovement(metrics)):'';
      const footer=[unverified,requirements,gain].filter(Boolean);
      const style=footer.length?'border-bottom:0;padding-bottom:4px;':'';
      if(group.guidance)rows.push('<tr>'+cell(strong(group.ruleName)+'<div style="margin-top:4px;line-height:1.45">'+group.guidance.html+'</div>',
        'background:'+palette.pale+';font-size:13px;',3)+'</tr>');
      rows.push('<tr>'+cell(group.guidance?esc(goal||'—'):name,style)+cell(lines(needs,palette.open),style)+cell(lines(coached,palette.teal),style)+'</tr>');
      if(footer.length)rows.push('<tr>'+cell(footer.map(esc).join('<br>'),`padding-top:3px;font-size:12px;color:${palette.sub}`,3)+'</tr>');
      out.push([[group.ruleName,goal].filter(Boolean).join(' · '),group.guidance?.text,needs.length?'Needs coaching: '+needs.join(', '):'',
        coached.length?'Recently coached: '+coached.join(', '):'',...footer].filter(Boolean).join('\n'));
    }
    const count=groups.reduce((n,g)=>n+g.rows.length,0);
    const label=`${people(names.size,'person','people')} · ${people(count,'rule match','rule matches')}`;
    return section('This week by rule',smallText(label)+table(['Rule and goal','Needs coaching','Recently coached'],rows.join(''),[27,35,38]),[label,...out].join('\n\n'));
  }

  function focusEntry({row,cell:c,note},details,cutoff){
    const current=details.get(JSON.stringify([row.repId,c.behaviorId,c.ruleId||'']));
    const coached=c.uncoveredRule?'':coachingDate(c), earlier=c.uncoveredRule?'':current?.recentMatchedDate;
    const needsCheck=coached&&c.nextCheck&&c.nextCheck<=cutoff;
    const urgency=c.uncoveredRule && c.need?.status!=='open'?'Coach this week':c.need?.daysOverdue?people(c.need.daysOverdue,'day','days')+' overdue'
      : needsCheck?'Check due '+date(c.nextCheck):c.action==='Coach this week'&&c.dueDate?'Due '+date(c.dueDate):c.action;
    const signal=c.signals.includes('Corrective concern')?'Corrective concern':row.signals.includes('General concern')?'General concern':'';
    const behavior=c.uncoveredRule || c.behavior;
    const title=[row.repName,behavior,signal,urgency].filter(Boolean).join(' · ');
    const facts=[reading(c),c.streak>1?`Below goal for ${c.streak} measured weeks`:'',coached?'Coached '+date(coached):earlier?'Last coached '+date(earlier):''].filter(Boolean);
    const next=c.uncoveredRule?'No recent coaching matched this rule.':coached?'Review progress and agree on the next check.':earlier?'Check whether the earlier conversation covered this result.':
      c.need?.practice;
    const body=[facts.join(' · '),note||next].filter(Boolean).join('. ');
    const badge=signal?` &nbsp; ${strong(signal,signal==='General concern'?palette.late:palette.open)}`:'';
    return {html:`<tr><td style="padding:9px 0;border-bottom:1px solid ${palette.line}">${strong(row.repName)} &nbsp; ${esc(behavior)}${badge} &nbsp; ${strong(urgency,palette.open)}<br>${esc(body)}</td></tr>`,
      text:title+'\n'+body};
  }
  function opportunityText(html){
    // Build the review text and plain MIME alternative from the very same
    // ranked names, linked metrics and colored table as the rich edition.
    const template=root.document.createElement('template');
    template.innerHTML=html;
    const body=template.content;
    body.querySelectorAll('style,script,meta,title').forEach(node=>node.remove());
    body.querySelectorAll('br').forEach(node=>node.replaceWith('\n'));
    body.querySelectorAll('li').forEach(node=>node.prepend('• '));
    body.querySelectorAll('span').forEach(node=>node.after(' '));
    body.querySelectorAll('div,h1,h2,h3,p,li,ol,ul,tr').forEach(node=>{node.before('\n');node.after('\n');});
    body.querySelectorAll('table').forEach(table=>{
      const headings=Array.from(table.tHead?.rows[0]?.cells || [],cell=>cell.textContent.trim());
      if(headings.length)table.tHead.remove();
      for(const row of table.rows)for(const cell of row.cells){
        if(headings[cell.cellIndex])cell.prepend(headings[cell.cellIndex]+'\n');
        cell.append('\n');
      }
    });
    return body.textContent.replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();
  }
  function emailCoachNames(model){
    return model.opportunityEmails ? model.opportunityEmails.filter(r=>r.audience==='coach').map(r=>r.coach) :
      reportableCoaches(model).map(c=>c.coach);
  }
  function opportunityEdition(model,coach,to){
    const report=model.opportunityEmails.find(r=>coach==null ? r.audience==='executive' : r.audience==='coach' && r.coach===coach);
    if(!report)throw Error('No opportunity email for the selected scope.');
    return {...report,to:clean(to)};
  }
  function coach(model,coachName,options={}){
    if(model.opportunityEmails)return opportunityEdition(model,coachName,options.to);
    const item=findCoach(model,coachName);
    const groups=ruleGroups(model,coachName);
    const sections=[], included=[], candidatesNow=candidates(item), focus=selectedFocus(model,item,options);
    const details=new Map();
    for(const group of groups)for(const row of group.rows){
      details.set(JSON.stringify([row.repId,row.behaviorId,row.ruleId]),row);
    }
    const urgent=candidatesNow.filter(p=>p.cell.action==='Act today').length;
    const title=item.overdueReps ? `${people(item.overdueReps,'person is','people are')} overdue for coaching`
      :urgent?`${people(urgent,'person needs','people need')} attention today`
      :candidatesNow.length?`${people(candidatesNow.length,'person needs','people need')} coaching this week`
      :item.unknownBacklog?'Check coaching records'
      :item.due&&item.due===item.coached?`All ${item.due} ${item.due===1?'coaching is':'coachings are'} complete`:'Weekly coaching review';
    const nextDue=item.queue.flatMap(r=>r.cells.filter(c=>c.measured&&c.nextCheck>model.cutoff).map(c=>({r,c})))
      .sort((a,b)=>a.c.nextCheck.localeCompare(b.c.nextCheck))[0];
    const currentOpen=new Set(item.queue.flatMap(r=>r.cells.filter(c=>eligibleFocus(c)&&c.need?.daysOverdue).map(c=>c.need.id)));
    const carry=item.backlog.filter(n=>!currentOpen.has(n.id)).length;
    const intro=focus.length?`Start with ${focus[0].row.repName} on ${focus[0].cell.uncoveredRule || focus[0].cell.behavior}.`:
      candidatesNow.length?'Review the open items in Weekly Report.':item.unknownBacklog?'Verify the outstanding records before rating coverage.':
      carry?'Review earlier commitments in Weekly Report.':item.recent?.unknown?'Check the coaching records for unverified flags.':'No reps require action today.';
    const opening=item.weeklyNeed?.needs?'This week · '+needText(item)+'. '+intro:intro;
    sections.push({html:point(opening),text:opening});
    const recent=recentBlock(item,model.cutoff);
    if(recent)sections.push(recent);
    if(item.lastSavedWeek || item.due || !item.weeklyNeed)sections.push(fiveWeeks(item));
    sections.push(improvementBlock(item.improvement));
    if(carry){
      const note=`${people(carry,'overdue commitment has','overdue commitments have')} no current qualifying miss. See history for follow-up.`;
      sections.push({html:smallText(note),text:note});
    }
    if(candidatesNow.length){
      const remaining=candidatesNow.filter(p=>!focus.some(f=>f.row.repId===p.row.repId));
      const entries=focus.map(f=>focusEntry(f,details,model.cutoff));
      const more=remaining.length?'Also due: '+remaining.slice(0,3).map(({row,cell})=>row.repName+' · '+(cell.uncoveredRule || cell.behavior)).join(', ')+
        (remaining.length>3?` and ${remaining.length-3} more in Weekly Report.`:''):'';
      const shown=focus.filter(f=>f.cell.action==='Act today').length;
      const total=urgent?`${people(urgent,'person needs','people need')} action today · ${shown} highlighted${urgent>shown?` · ${urgent-shown} more`:''}`:'';
      sections.push(section('Who to coach first',(total?smallText(total):'')+(entries.length?layout(entries.map(s=>s.html).join('')):'')+(more?point(more):''),
        [total,...entries.map(s=>s.text),more].filter(Boolean).join('\n')));
      for(const f of focus)included.push({repId:f.row.repId,behaviorId:f.cell.behaviorId,section:'focus',note:f.note});
      for(const p of remaining.slice(0,3))included.push({repId:p.row.repId,behaviorId:p.cell.behaviorId,section:'also due'});
    }
    // A first observation at goal is not evidence of a gain.
    const wins=[], seen=new Set();
    for(const row of item.queue)for(const c of row.cells){
      if(!c.measured||c.gap||c.below||c.warning||!c.recognized)continue;
      const p=c.improvement;
      if(p?.average>0){
        const unit=p.unit==='pp'?'%':'number';
        wins.push({row,c,priority:2,copy:`${p.label} improved from ${valueOf(p.beforeAvg,unit)} to ${valueOf(p.afterAvg,unit)} after the ${date(p.date)} coaching.`});
      }else if(c.improved&&c.previous?.measured&&c.previous.result!=null&&c.result!=null&&c.previous.ruleVersion===c.ruleVersion){
        wins.push({row,c,priority:1,copy:`${c.behavior} improved from ${valueOf(c.previous.result,c.unit)} to ${valueOf(c.result,c.unit)} since the last measured week.`});
      }else if(c.previous?.measured&&!c.previous.below&&c.previous.ruleVersion===c.ruleVersion&&c.result!=null){
        wins.push({row,c,priority:0,copy:`${c.behavior} met goal again at ${valueOf(c.result,c.unit)}.`});
      }
    }
    const highlights=wins.sort((a,b)=>b.priority-a.priority).filter(w=>!seen.has(w.row.repId)&&seen.add(w.row.repId)).slice(0,candidatesNow.length?1:3);
    if(highlights.length){
      const h=highlights.map(w=>strong(w.row.repName,palette.teal)+' &nbsp; '+esc(w.copy)).join('<br>');
      sections.push(section('Worth recognizing',panel(h,'#e7f7f0'),highlights.map(w=>w.row.repName+' · '+w.copy).join('\n')));
      for(const w of highlights)included.push({repId:w.row.repId,behaviorId:w.c.behaviorId,section:'recognition'});
    }
    if(groups.length)sections.push(ruleSummary(groups,included,(model.improvementPairs||[]).filter(p=>p.coach===coachName)));
    if(nextDue){
      const {r,c}=nextDue;
      const text=`Next scheduled check · ${date(c.nextCheck)} · ${r.repName} · ${c.behavior}`;
      sections.push({html:smallText(text),text});
      included.push({repId:r.repId,behaviorId:c.behaviorId,section:'next check'});
    }
    return report('coach',model,title,`${coachName} | ${title} | ${model.week}`,`Coach_${filePart(coachName)}_${filePart(model.week)}.eml`,sections,options,{coach:coachName,included});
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

  function coverageMatrix(coaches,totals){
    // Keep the matrix readable on a phone. The workbook includes every topic.
    const current=!!totals.recent?.flags;
    const available=totals.topics.filter(t=>current?t.recent?.flags:t.due);
    const missed=t=>current?t.recent.scorable-t.recent.matched:t.open;
    const topics=available.sort((a,b)=>missed(b)-missed(a)||b.due-a.due||a.behavior.localeCompare(b.behavior)).slice(0,4);
    if(!topics.length)return null;
    const annotation=(current?'Recent matches / verifiable flags':'Completed / due over five weeks')+
      (topics.length<available.length?' · Four behaviors with the most gaps':'');
    const lines=[annotation];
    const rows=coaches.map(c=>{
      const byId=new Map(c.topics.map(x=>[x.behaviorId,x]));
      const copy=[c.coach];
      const cells=topics.map(t=>{
        const info=byId.get(t.behaviorId);
        if(current?!info?.recent?.flags:!info?.due)return cell('—');
        const n=current?info.recent.matched:info.coached;
        const d=current?info.recent.scorable:info.scorableDue??(info.due-info.unverified);
        if(!d){copy.push(t.behavior+' unverified');return cell('Unverified');}
        const ratio=n/d;
        const pair=n+'/'+d;
        const percentage=oneDecimal(Math.round(1000*ratio)/10)+'%';
        const [fg,bg]=ratio===1?[palette.teal,'#e7f7f0']:ratio<.7?[palette.open,'#fdecea']:[palette.late,'#fff3da'];
        copy.push(`${t.behavior} ${pair} (${percentage})`);
        return cell(strong(pair,fg)+' '+esc(percentage),`background:${bg};color:${fg};border-left:2px solid white;`);
      });
      lines.push(copy.join(' · '));
      return '<tr>'+cell(strong(c.coach))+cells.join('')+'</tr>';
    });
    return section('Coaching coverage by behavior',smallText(annotation)+table(['Coach',...topics.map(t=>t.behavior)],rows.join(''),[25]),lines.join('\n'));
  }
  function executive(model,options={}){
    if(model.opportunityEmails)return opportunityEdition(model,null,options.to);
    const coaches=reportableCoaches(model), totals=model.totals, sections=[], included=[];
    const statuses=['Behind','Needs a check','Coaching needed','Caught up','Check data'].map(status=>{
      const n=coaches.filter(c=>c.status===status).length;
      if(!n)return '';
      if(status==='Coaching needed')return n+(n===1?' coach has new work':' coaches have new work');
      if(status==='Check data')return n+' to verify';
      return n+' '+(status==='Needs a check'&&n>1?'need a check':status.toLowerCase());
    }).filter(Boolean);
    const history=coaches.some(c=>c.lastSavedWeek || c.due || c.overdueNeeds || !c.weeklyNeed);
    const title=!coaches.length?'No coaches with reportable results':totals.weeklyNeed?
      'This week · '+needText(totals):statuses.join(' · ') || 'Weekly coaching review';
    const standings=[], follow=[], summary=[];
    for(const c of coaches){
      const r=c.recent, completion=completionText(c);
      const unresolved=r?.unknown?people(r.unknown,'flag to verify','flags to verify'):'';
      const overdue=c.overdueNeeds?people(c.overdueNeeds,'need','needs')+' overdue · oldest '+people(c.oldestDays,'day','days'):'';
      const timing=c.due?(c.rate==null?'Check timing':pct(c.rate)+' on time'):'';
      const statusLine=c.lastSavedWeek?c.status+' · '+historyText(c):c.status;
      const dueCell=history?cell(esc(completion)+(timing?smallText(timing):'')):'';
      standings.push('<tr>'+cell(strong(c.coach)+'<br>'+strong(c.status,tone(c.status))+(c.lastSavedWeek?smallText(historyText(c)):'')+(overdue?smallText(overdue):''))+
        cell(strong(needText(c)))+cell(esc(repText(r))+bar(r?.repRate))+cell(esc(flagText(r))+(unresolved?smallText(unresolved):''))+
        dueCell+cell(esc(improvementText(c.improvement)))+'</tr>');
      summary.push([[c.coach,statusLine,overdue].filter(Boolean).join(' · '),needText(c),repText(r),
        [flagText(r),unresolved].filter(Boolean).join(' · '),...(history?[[completion,timing].filter(Boolean).join(' · ')]:[]),
        improvementText(c.improvement)].join(' | '));
      const first=candidates(c)[0];
      const pending=first?.cell, target=pending?.uncoveredRule || pending?.behavior;
      const deadline=pending?.uncoveredRule && pending?.need?.status!=='open'?'':pending?.need?.coachedDate?pending.nextCheck:pending?.dueDate;
      const guidance=first?'Start with '+first.row.repName+' on '+target+(deadline?', due '+date(deadline):'')+'.':
        c.overdueNeeds?'Review the overdue commitments in history. There is no new measured miss for those items.':
        c.unknownBacklog||r?.unknown?'Verify coaching records before assessing the backlog.':
        c.due?followThrough(c):'No coaching needed this week.';
      if(first || c.overdueNeeds || c.unknownBacklog || r?.unknown || c.due)follow.push({coach:c.coach,guidance});
      included.push({coach:c.coach,section:'standings and breakdown',repId:first?.row.repId,behaviorId:pending?.behaviorId});
    }
    if(coaches.length){
      const key='Recent coaching'+recentDates(totals.recent,model.cutoff)+
        '. One match counts a rep once. Each flagged rule counts separately. Unverified results are excluded.';
      const note='Each rep and behavior counts once toward this week’s needs. Coverage and improvement follow the current team.'+
        (history?' Completion and on-time rates use the coach responsible when due.':'');
      const headers=['Coach / status','This week','Reps coached','Recent coaching by flag',...(history?['Completed · 5 wk']:[]),'Avg. improvement'];
      const statusText=statuses.join(' · ');
      sections.push({html:(statusText?point(statusText):'')+smallText(key)+table(headers,standings.join(''),history?[21,15,14,15,16,19]:[24,17,18,18,23])+smallText(note),
        text:[statusText,key,headers.join(' | '),...summary,note].filter(Boolean).join('\n')});
      const recent=recentBlock(totals,model.cutoff);
      if(recent)sections.push(recent);
      sections.push(improvementBlock(totals.improvement));
      const matrix=coverageMatrix(coaches,totals);
      if(matrix)sections.push(matrix);
      if(follow.length)sections.push(section('Where to follow up',layout(follow.map(x=>'<tr>'+cell(strong(x.coach),'width:25%')+cell(esc(x.guidance))+'</tr>').join('')),
        follow.map(x=>x.coach+' · '+x.guidance).join('\n')));
      if(totals.due || totals.overdueNeeds){
        const footer=[totals.due?onTime(totals)+' on time':'No needs due in the five-week window',totals.due?totals.late+' late':'',
          totals.due?totals.open+' open among those due':'',warnings(totals)].filter(Boolean).join(' · ')+
          (totals.overdueNeeds?'\n'+people(totals.overdueReps,'person','people')+' waiting for '+people(totals.overdueNeeds,'overdue coaching','overdue coachings')+'.':'');
        sections.push({html:panel(esc(footer).replace('\n','<br>')),text:footer});
      }
    }
    const subject=['Coach follow-up',title,statuses.join(' · '),model.week].filter(Boolean).join(' | ');
    return report('executive',model,title,subject,`Executive_${filePart(model.week)}.eml`,sections,options,{included});
  }
  function workbookRows(model,coachName){
    const coaches=coachName==null?reportableCoaches(model):[findCoach(model,coachName)];
    const scoped=model.needs.filter(n=>coachName==null||n.coach===coachName||n.dueCoach===coachName);
    const queue=coaches.flatMap(c=>c.queue);
    const queueRows=[];
    for(const row of queue)for(const c of row.cells){
      queueRows.push({'Reporting week':model.week,Cutoff:model.cutoff,Team:row.team,Coach:row.coach,Representative:row.repName,'Rep ID':row.repId,
        Behavior:c.behavior,'Behavior ID':c.behaviorId,Category:c.category,'Needs coaching this week':c.weeklyNeed==null?'':c.weeklyNeed?'Yes':'No',
        'Next action':action(c),Reason:c.reason,Signals:(c.signals||[]).join(', '),
        'Rep signals':(row.signals||[]).join(', '),'Below goal':c.measured?(c.below?'Yes':'No'):'Unknown',Result:c.measured?c.result:null,'Reported value':c.displayValue,Unit:c.unit,
        Goal:c.goal,Direction:c.direction,Numerator:c.numerator,'Eligible sample':c.denominator,'Sample type':c.sampleLabel,'Minimum sample':c.minSample,
        Source:c.source,'Rule ID':c.ruleId,'Rule version':c.ruleVersion,Evidence:Array.isArray(c.evidence)?c.evidence.join('\n'):c.evidence,
        'Evidence gap':c.gap,'First coaching due':c.dueDate,'Matched coaching':coachingDate(c),'Next check':c.nextCheck,
        'Agreed practice':c.need?.practice||c.practice||c.agreedPractice,Owner:c.need?.owner||c.owner||row.coach});
    }
    const counts=c=>({'First needs due':c.due,'Matching coaching':c.coached,'Scorable due':c.scorableDue,'Completed %':c.completionRate,'On time':c.onTime,Late:c.late,'Still open':c.open,'Unverified':c.unverified||0,'Unknown timing':c.timingUnknown||0,'On time %':c.rate});
    const recent=r=>({'Flagged reps':r?.reps,'Reps coached':r?.withMatch,'Scorable reps':r?.scorableReps,'Reps coached %':r?.repRate,
      'Recent matches':r?.matched,'Scorable flags':r?.scorable,'Recent coaching %':r?.rate,'Flags to verify':r?.unknown,
      'Fully coached':r?.full,'Partially coached':r?.partial,'No matching coaching':r?.none,'Unable to verify':r?.unverified,
      'Recent window starts':r?.start,'Through':model.cutoff});
    const repCoverage=queue.filter(row=>row.recent).map(row=>({Coach:row.coach,Team:row.team,Representative:row.repName,'Rep ID':row.repId,
      'Prior concern weeks':row.priorConcernCount,'Prior week endings':(row.priorConcernWeeks||[]).join(', '),'Concern History file appearances':row.legacyConcernCount,
      'Recent status':row.recent.status,'Latest match':row.recent.last,Flags:row.recent.flags,'Recent matches':row.recent.matched,
      'Scorable flags':row.recent.scorable,'Recent coaching %':row.recent.rate,'Flags to verify':row.recent.unknown}));
    const ruleRows=ruleGroups(model,coachName).flatMap(group=>group.rows.map(r=>({'Saved rule':group.ruleName,'Rule ID':r.ruleId,'Rule version':r.ruleVersion,
      'Reporting week':r.week,Cutoff:model.cutoff,Coach:r.coach,Team:r.team,Representative:r.repName,'Rep ID':r.repId,Behavior:r.behavior,'Behavior ID':r.behaviorId,
      'Reported value':r.displayValue,Result:r.result,Unit:r.unit,Numerator:r.numerator,'Eligible sample':r.denominator,
      Classification:r.classification?.title,'Supporting tags':r.classification?.tags?.join(' | '),'Coaching guidance':r.classification?.detail,'Follow-up date':r.classification?.followUpDate,'Score trend':r.classification?.trend,
      'Rule instructions':group.guidance?.text,'Prior concern weeks':r.priorConcernCount,'Prior week endings':(r.priorConcernWeeks||[]).join(', '),
      'Pulled when':(r.criteria||[]).join('\n'),'Source of pull':r.source,'Pull evidence':(r.sourceEvidence||[]).join('\n'),
      'Matching coaching must document':(r.requirements||[]).join('\n'),'Recent status':r.recentStatus,'Recent coaching date':r.recentMatchedDate,'Coaching status':r.status,'Matched date':r.matchedDate,
      'Recent window starts':r.lookbackStart,'Dated records checked':r.recentRecords,'Recent match source':r.recentMatch?.source,
      'Matched phrases':(r.recentMatch?.matchedTerms||[]).join(', '),'Recent match check':r.recentReason,
      'Matching evidence':(r.matchedEvidence||[]).map(matchEvidence).join('\n'),'First flagged':r.firstFlagDate,'First coaching due':r.dueDate,
      'Earlier matching coaching before flag':(r.priorMatchedEvidence||[]).map(matchEvidence).join('\n')})));
    const coverage=(model.ruleCatalog||[]).filter(r=>coachName==null||r.coach===coachName).map(r=>({'Saved rule':r.ruleName,'Rule ID':r.ruleId,
      Coach:r.coach,Team:r.team,'Reporting week':model.week,'Representatives':r.people,Assessed:r.assessed,Pulled:r.pulled,'Pull unknown':r.unknown}));
    const pairs=(model.improvementPairs||[]).filter(p=>coachName==null||p.coach===coachName).map(p=>({
      Coach:p.coach,Team:p.team,Representative:p.repName,'Rep ID':p.repId,Behavior:p.behavior,Metric:p.label,
      'Coaching date':p.date,Before:p.beforeAvg,After:p.afterAvg,Improvement:p.average,Unit:p.unit,
      'Measured weeks before':p.beforeCount,'Measured weeks after':p.afterCount,Direction:p.direction,Source:p.source,'Rule ID':p.ruleId}));
    return {'Full queue':queueRows,'Coaching improvement':pairs,'Rule detail':ruleRows,'Rule coverage':coverage,
      'Recent coaching':repCoverage,
      'Coach standings':coaches.map(c=>({Coach:c.coach,Status:c.status,'Last saved week':c.lastSavedWeek || '',
        'Reps needing coaching this week':c.weeklyNeed?.reps,'Needs this week':c.weeklyNeed?.needs,'Urgent reps this week':c.weeklyNeed?.urgentReps,
        ...recent(c.recent),'Average improvement':improvementText(c.improvement),
        'Average change (pp)':c.improvement?.find(g=>g.unit==='pp')?.average??null,'Rate comparisons':c.improvement?.find(g=>g.unit==='pp')?.count||0,
        ...counts(c),'Overdue reps':c.overdueReps,'Overdue needs':c.overdueNeeds,'Oldest days overdue':c.oldestDays,'Older overdue':c.olderOpen})),
      'Weekly trend':coaches.flatMap(c=>c.weekly.map(w=>({Coach:c.coach,Week:w.week,...counts(w)}))),
      'Categories':coaches.flatMap(c=>c.categories.map(t=>({Coach:c.coach,Category:t.category,...counts(t)}))),
      'Behaviors':coaches.flatMap(c=>c.topics.map(t=>({Coach:c.coach,Behavior:t.behavior,'Average improvement':t.improvement?.length?improvementText(t.improvement):'',...recent(t.recent),...counts(t)}))),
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
    // Put the HTML and its locally generated rings together in the rich
    // alternative. Do not rewrite the saved report or user-supplied content.
    const images=[];
    const html=String(report.html).replace(/<img class="qr-progress-ring" src="data:image\/png;base64,([A-Za-z0-9+/]+=*)"/g,(_,png)=>{
      const cid=`ring-${images.length+1}-${time.getTime()}-${suffix}@coachtools`;
      images.push({cid,png});
      return `<img class="qr-progress-ring" src="cid:${cid}"`;
    });
    const wrap=b64=>(b64.match(/.{1,76}/g)||['']).join('\r\n');
    const addText=(type,content)=>lines.push(`Content-Type: text/${type}; charset="utf-8"`,'Content-Transfer-Encoding: base64','',wrap(encodedBody(content)),'');
    lines.push(`--${boundary}`);
    addText('plain',report.text);
    lines.push(`--${boundary}`);
    const related=`=_rings_${time.getTime()}_${suffix}`;
    if(images.length)lines.push(`Content-Type: multipart/related; boundary="${related}"; type="text/html"`,'',`--${related}`);
    addText('html',html);
    for(const [index,{cid,png}] of images.entries()){
      lines.push(`--${related}`,'Content-Type: image/png',`Content-ID: <${cid}>`,
        `Content-Disposition: inline; filename="progress-${index+1}.png"`,'Content-Transfer-Encoding: base64','',wrap(png),'');
    }
    if(images.length)lines.push(`--${related}--`,'');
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
  const api={coach,executive,opportunityText,emailCoachNames,defaultFocus,eligibleFocus,reportableCoaches,improvementText,repText,flagText,completionText,needText,historyText,eml,zip,workbookRows,workbook,ruleGroups,ruleCoverage,guidanceContent,progressRing};
  root.WeeklyReviewEmails=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
