/* The inbox uses document bookmarks. All-Star enhances the same rep links with
   a native dialog and uses disclosures for saved rule guidance. */
(function(root){
  'use strict';
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clean=s=>String(s??'').replace(/[\x00-\x1f\x7f]+/g,' ').trim();
  const short=(s,n)=>s.length<=n?s:s.slice(0,n-1).replace(/\s+\S*$/,'')+'…';
  const font="font-family:'Segoe UI',Arial,sans-serif;line-height:1.42;color:#142e43;overflow-wrap:anywhere";
  const table='role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"';
  const colors={urgent:['#ae2b3b','#fff0ed'],review:['#624399','#f2eefc'],watch:['#965306','#fff3d6'],
    good:['#087450','#dff5e9'],info:['#2858a7','#eaf2ff'],teal:['#026575','#e7f3fa']};
  const palette=t=>Object.hasOwn(colors,t)?colors[t]:colors.info;
  const label=d=>new Date(d+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  const link=(to,text)=>'<a href="#'+esc(to)+'" style="color:inherit;text-decoration:underline;font-weight:bold">'+esc(text)+'</a>';
  const anchor=to=>'<a id="'+esc(to)+'" name="'+esc(to)+'"></a>';
  const people=team=>team.people;
  function metrics(team){
    const total=k=>team.rules.reduce((n,r)=>n+r[k],0);
    const pairs=team.rules.reduce((n,r)=>n+r.changes.length,0);
    const cells=[
      ['Flagged this week',team.flagged,team.measured,'info',total('flagged')+' flags across '+team.rules.filter(r=>r.flagged).length+' rules'],
      ['First coaching on time',total('onTime'),total('due'),'watch',total('due')?total('onTime')+' of '+total('due')+' due':'No verified deadlines'],
      ['Improved',total('improved'),pairs,'teal',pairs?'After coaching':'Awaiting comparison'],
      ['Met goal and cleared',total('cleared'),pairs,'good',pairs?'After coaching':'Awaiting comparison']
    ];
    return '<table '+table+' style="table-layout:fixed;border-spacing:4px;border-collapse:separate"><tr>'+cells.map(([name,v,n,tone,sub],i)=>{
      const [fg,bg]=palette(tone);
      const ring=i && n?root.WeeklyReviewEmails.progressRing(v,n,fg):'';
      const figure=!n?'—':i===1?Math.round(100*v/n)+'%':v+' of '+n;
      return '<td class="ruleMetric" width="25%" valign="top" bgcolor="'+bg+'" style="padding:11px 10px;color:'+fg+';border-radius:10px">'+
        '<div style="font-size:14px;font-weight:600">'+name+'</div><table '+table+'><tr><td style="font-size:23px;padding:7px 0;font-weight:700;color:'+fg+'">'+esc(figure)+
        '</td>'+(ring?'<td width="42" align="right">'+ring+'</td>':'')+'</tr></table><div style="font-size:13px;color:#354e64">'+esc(sub)+'</div></td>';
    }).join('')+'</tr></table>';
  }
  function definition(rule){
    const text=clean(rule.guidance), criteria=clean(rule.description);
    return [text,criteria&&criteria!==text?'Flag conditions · '+criteria:'',rule.goal].filter(Boolean).join('\n') || 'No description saved for this rule.';
  }
  function disclosure(rule){
    return '<details style="cursor:pointer"><summary style="font-weight:bold">'+esc(rule.name)+'</summary><div style="white-space:pre-line;font-size:14px;margin:7px 0;color:#142e43;cursor:auto;font-weight:400">'+esc(definition(rule))+'</div></details>';
  }
  function average(rule){
    if(!rule.changes.length)return '';
    const change=rule.changes.reduce((a,b)=>a+b,0)/rule.changes.length;
    return (change>0?'+':'')+(Math.round(change*10)/10)+(rule.unit==='%'?' pp':'')+' avg. after coaching';
  }
  function indicators(row){
    return (row.tags||[]).map(tag=>'<span style="display:inline-block;margin:2px 3px;padding:2px 5px;background:#edf2f7;color:#334155;font-size:12px;border-radius:5px">'+esc(tag)+'</span>').join('');
  }
  function section(rule,index,mail){
    const [fg,bg]=palette(rule.rows[0]?.tone||'good');
    const heading=rule.classic?esc(rule.name):mail ? (rule.secondary?'':anchor('Topic'+index))+link('Rule'+index,rule.name):disclosure(rule);
    const caption=short(clean(rule.guidance || rule.description || rule.goal),95);
    const metric=average(rule);
    const renderRow=(row,tint)=>{
      const shade=tint?' bgcolor="'+tint+'"':'';
      const tone=palette(row.tone)[0];
      const descriptor=String(rule.scoreDescriptor||'').trim();
      const label=descriptor && /\d/.test(row.trend)?' '+esc(descriptor):'';
      return '<tr'+shade+'><td'+shade+' width="24%" style="border-bottom:1px solid #dae3eb;padding:10px 6px;color:#164d70">'+
        (rule.classic?esc(row.repName):link(row.key,row.repName))+'<div style="font-size:13px;color:#53697d">'+esc(row.span)+'</div></td>'+
        '<td'+shade+' width="25%" style="border-bottom:1px solid #dae3eb;padding:10px 5px"><b>'+esc(row.trend)+'</b>'+label+
        '<div style="font-size:13px;color:#53697d">'+esc(row.coaching)+'</div></td>'+
        '<td'+shade+' style="border-bottom:1px solid #dae3eb;padding:10px 5px"><div style="padding-left:10px;border-left:3px solid '+tone+'"><b style="color:'+tone+'">'+esc(row.title)+
        '</b> '+indicators(row)+'<div style="font-size:14px">'+esc(row.detail)+'</div></div></td></tr>';
    };
    const body=rule.combined ? [
      ['Vitals','Not coached','#fff6e7','#874708'],
      ['Coached · follow-up','Coached · follow-up','#eaf8f2','#096349']
    ].map(([bucket,label,tint,color])=>{
      const rows=rule.rows.filter(row=>row.bucket===bucket);
      return rows.length?'<tr><td colspan="3" bgcolor="'+tint+'" style="padding:8px 6px;font-size:14px;font-weight:bold;color:'+color+'">'+
        label+' ('+rows.length+')</td></tr>'+rows.map(row=>renderRow(row,tint)).join(''):'';
    }).join('') : rule.rows.map(row=>renderRow(row)).join('');
    return '<table '+table+' style="margin-top:15px;table-layout:fixed"><tr bgcolor="'+bg+'"><td style="padding:9px 12px;color:'+fg+';font-size:17px;font-weight:bold">'+heading+
      (mail && caption?'<div style="color:#354e64;font-size:14px;font-weight:normal">'+esc(caption)+'</div>':'')+
      '</td><td width="32%" align="right" style="padding:10px;color:'+fg+';font-size:14px"><b>'+esc(rule.flagged)+' of '+esc(rule.measured)+' flagged</b>'+
      (metric?'<div style="color:'+(rule.changes.reduce((a,b)=>a+b,0)<0?'#ae2b3b':'#165d50')+'">'+esc(metric)+'</div>':'')+
      '</td></tr></table><table '+table+' style="font-size:15px;table-layout:fixed">'+body+'</table>';
  }
  function ranked(team,mail=false,classic=false){
    const show=team.rules.filter(r=>r.rows.length);
    // Combine at render time so saved reports keep their buckets and per-coach caps.
    const area=row=>row.bucket==='Coached · follow-up'?'Vitals':row.bucket;
    const anchored=new Set();
    const sections=['Vitals','Progress','Non-Vitals'].map((bucket,k)=>{
      const body=show.map((g,i)=>{
        const rows=g.rows.filter(r=>area(r)===bucket).map(r=>({...r,detail:[r.detail,r.summary].filter(Boolean).join(' · ')}));
        if(!rows.length)return '';
        const secondary=anchored.has(i);
        anchored.add(i);
        return section({...g,rows,secondary,classic,combined:bucket==='Vitals'},i+1,mail);
      }).join('');
      return !body?'':'<h2 style="font-size:19px;margin:22px 0 5px;color:'+(k===0?'#9a3412':'#174763')+'">'+esc(bucket)+'</h2>'+body;
    }).join('');
    return '<div style="'+font+'">'+(classic?'':'<h2>'+esc(team.coach)+' · Week ending '+esc(team.week)+'</h2>'+metrics(team))+coverage(team)+sections+'</div>';
  }
  function coverage(team){
    const all=team.rules.flatMap(g=>g.rows).filter(r=>!r.recovered);
    const stat=rows=>rows.filter(r=>r.supported).length+' / '+rows.length;
    return '<p style="font-size:14px;color:#24485b"><b>'+esc(team.coach)+'</b> · Coaching on file for the highest-ranked slots '+stat(all.filter(r=>r.topSlot))+' · All qualifying opportunities '+stat(all)+'</p>';
  }
  function summary(team,mail=false){
    if(team.tiered)return ranked(team,mail);
    const show=team.rules.filter(rule=>rule.rows.length);
    const focus=show.find(rule=>rule.flagged), top=focus?.rows[0];
    const title=focus?'Start with '+focus.name:show.length?'Recognize progress':'This week’s measured results';
    const intro=top?top.repName+' · '+top.title+'. '+top.detail:
      show.length?'These reps are clear of last week’s flags. Check their next measured results.':'No measured rules flagged a rep this week.';
    return '<div style="'+font+';background:#fff;text-align:left;font-size:15px">'+
      (mail?anchor('WeeklyTop'):'')+'<table '+table+'><tr bgcolor="#102a41"><td style="padding:15px 12px;color:#fff;font-size:17px"><b>All-Star</b> &nbsp; / &nbsp; Weekly coaching</td>'+
      '<td align="right" style="padding:12px;color:#fff;font-size:14px">Week ending '+esc(team.week)+'</td></tr></table>'+
      '<div style="padding:14px 8px 4px;font-weight:bold;color:#006d65">'+esc(team.coach)+'</div>'+
      '<h2 style="margin:2px 8px;font-size:25px;color:#142e43">'+esc(title)+'</h2><div style="margin:5px 8px 14px">'+esc(intro)+'</div>'+
      metrics(team)+'<div style="color:#53697d;font-size:13px;padding:8px">'+
      (!team.hasHistory?'First report with measured results. ':'')+
      'Flags count each rep once. Timing and outcomes cover up to 10 weeks by rule. pp = percentage points.'+
      (mail && show.length?' Select a rule for its description or a name for progress below.':'')+'</div>'+
      show.map((r,i)=>section(r,i+1,mail)).join('')+'</div>';
  }
  function history(team,id,{popup=false}={}){
    const person=people(team).find(p=>p.key===id);
    if(!person)return '';
    const rows=person.history.filter(h=>popup||h.title);
    const head=team.dates.map(d=>'<th style="padding:6px 1px;color:white;font-size:11px">'+esc(label(d))+'</th>').join('');
    const shown=team.rules.filter(r=>r.rows.length);
    function heading(h){
      const rule=team.rules.find(r=>r.id===h.id);
      if(!rule)return esc(h.name);
      if(popup)return disclosure(rule);
      const index=shown.indexOf(rule);
      return index<0 ? esc(h.name) : link('Rule'+(index+1),h.name);
    }
    const body=rows.map(h=>'<tr><th align="left" style="padding:6px;font-size:13px;color:#142e43">'+heading(h)+
      (h.prior?' <span style="color:#53697d;font-size:12px">('+esc(h.prior)+' prior)</span>':'')+
      (h.goal?'<div style="color:#53697d;font-size:12px;font-weight:400">'+esc(h.goal)+'</div>':'')+'</th>'+
      h.days.map(point=>{
        const [color,bg]=point.flag==null?['#53697d','#f2f6fa']:palette(point.flag?'urgent':'good');
        return '<td align="center" bgcolor="'+bg+'" style="color:'+color+';padding:5px 0;border-bottom:3px solid '+(point.due?'#ae2b3b':bg)+'">'+
          esc(point.value)+(point.historical?'*':'')+
          (point.sourceWeek?'<br><small style="font-size:10px">'+esc(label(point.sourceWeek))+'</small>':'')+
          (point.events.length?'<br><b style="color:#2858a7" title="'+esc(point.events.join(' · '))+'">●</b>':'')+'</td>';
      }).join('')+'</tr>').join('');
    const notes=rows.filter(h=>h.title).map(h=>'<div style="margin-top:9px;padding:4px 9px;border-left:3px solid '+palette(h.tone)[0]+'"><b>'+
      esc(h.name)+' · '+esc(h.title)+'</b> '+indicators(h)+'<br>'+esc([h.span,h.trend,h.coaching].join(' · '))+'. '+esc(h.detail)+
      (h.days.some(day=>day.events.length)?'<br><small>'+esc(h.days.flatMap(day=>day.events).join(' · '))+'</small>':'')+'</div>').join('');
    return '<div style="'+font+';font-size:14px;margin:15px 0">'+anchor(person.key)+'<div style="margin:9px 0"><b style="font-size:18px">'+esc(person.name)+
      '</b> &nbsp; '+(popup?'':link('WeeklyTop','Back to summary'))+'</div>'+
      '<table width="100%" border="0" cellspacing="2" cellpadding="0" style="font-size:12px;table-layout:fixed;'+(popup?'min-width:720px':'')+'"><thead><tr bgcolor="#102a41"><th width="23%" style="color:white;padding:6px;font-size:13px">Week ending</th>'+head+
      '</tr></thead><tbody>'+body+'</tbody></table>'+
      (rows.some(h=>h.days.some(d=>d.sourceWeek))?
        '<div style="font-size:12px;color:#53697d">Dates under scores show when the original report ended.</div>':'')+
      (rows.some(h=>h.days.some(d=>d.historical))?
        '<div style="font-size:12px;color:#53697d">* Earlier rule version or unknown flag status. Shown for reference.</div>':'')+
      (popup?legend+notes:'')+'</div>';
  }
  const legend='<div style="font-size:13px;color:#354e64">Red = flagged · Green = rule clear · Gray = missing or reference only · Blue dot = matching record · Underline = first coaching due</div>';
  function coachBody(team){
    const shown=team.rules.filter(r=>r.rows.length);
    const descriptions=shown.map((r,i)=>'<div style="margin-top:10px">'+anchor('Rule'+(i+1))+'<b>'+esc(r.name)+'</b> &nbsp; '+link('Topic'+(i+1),'Back to rule')+
      '<div>'+esc(definition(r)).replace(/\n/g,'<br>')+'</div></div>').join('');
    const details=people(team).map(p=>history(team,p.key)).join('');
    return '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>@media(max-width:650px){.ruleMetric{display:inline-block!important;width:43%!important;vertical-align:top;margin:3px 1%}td{overflow-wrap:anywhere}}</style></head>'+
      '<body style="margin:0;padding:10px;background:#f3f7fa"><div style="max-width:960px;margin:auto;background:#fff;padding:12px;'+font+'">'+summary(team,true)+
      (descriptions?'<h3 style="color:#102a41">Rule descriptions</h3>'+descriptions:'')+
      (details?'<h3 style="color:#102a41">Progress by rule</h3>'+legend+details:'')+'</div></body></html>';
  }
  function report(review,coach,to=''){
    const executive=coach==null, teams=executive?review.teams:review.teams.filter(t=>t.coach===coach);
    if(!teams.length) throw Error('No measured team available for this email.');
    let html=executive?root.WeeklyRuleLeadership.render(review):coachBody(teams[0]);
    if(executive&&teams.some(t=>t.tiered))html=html.replace(/<\/body>/i,()=>teams.filter(t=>t.tiered).map(coverage).join('')+'</body>');
    const name=executive?'Executive':clean(coach);
    const file=name.replace(/[<>:"/\\|?*]/g,'-').slice(0,90);
    return {audience:executive?'executive':'coach',coach,week:review.week,cutoff:review.cutoff,format:'byRule',
      to:clean(to),filename:file+'_Weekly_by_rule_'+review.week+'.eml',subject:name+' - Weekly by rule - '+review.week,
      html,text:root.WeeklyReviewEmails.opportunityText(html),
      included:teams.flatMap(t=>t.rules.flatMap(r=>r.rows.map(row=>({repId:row.repId,ruleId:r.id,coach:t.coach}))))};
  }
  const api={report,summary,history,people,ranked,coverage};
  root.WeeklyRuleMail=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);

