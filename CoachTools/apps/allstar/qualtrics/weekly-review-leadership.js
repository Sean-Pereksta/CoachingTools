/* Read-only executive edition for the same ten-week rule review used by the coach email. */
(function(root){
  'use strict';
  const ink='#142e43', navy='#102a41', muted='#53697d', line='#dae3eb';
  const gap={fg:'#ae2b3b',bg:'#fff0ed'}, flat={fg:'#965306',bg:'#fff3d6'}, win={fg:'#087450',bg:'#dff5e9'};
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const plural=(n,word,pluralForm=word+'s')=>n+' '+(n===1?word:pluralForm);
  const font="font-family:'Segoe UI',Arial,sans-serif";
  const layout='width="100%" cellpadding="0" cellspacing="0" border="0"';
  const date=(d,year=false)=>d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:year?'numeric':undefined,timeZone:'UTC'});
  const scored=(n,d)=>Number.isInteger(d)&&d>0&&Number.isInteger(n)&&n>=0&&n<=d;
  const fraction=(n,d)=>scored(n,d)?n+' / '+d:'—';
  const missed=(n,d)=>scored(n,d)?d-n:0;

  function summarize(team,rule){
    const {due,onTime,followDue,followOnTime,changes,unit}=rule;
    // Never infer a zero gain from a missing pair or combine different units.
    const rate=/^(%|percent|percentage)$/i.test(unit);
    const valid=(rate||unit==='number')&&Array.isArray(changes)&&changes.every(Number.isFinite);
    const n=valid?changes.length:0;
    const average=n?changes.reduce((sum,x)=>sum+x,0)/n:null;
    const gaps=missed(onTime,due)+missed(followOnTime,followDue);
    const consistent=due>=2&&onTime===due&&(!followDue||followOnTime===followDue);
    return {team,rule,n,average,gaps,consistent,rate};
  }
  function signed(item){
    if(!item.n)return '—';
    const v=item.average, abs=Math.abs(v);
    const amount=abs>0&&abs<0.05?'&lt;0.05':abs.toLocaleString('en-US',{maximumFractionDigits:1});
    return (v>0?'+':v<0?'−':'')+amount+(item.rate?' pp':'');
  }
  // Keep raw IDs and rule names out of URLs. Classic Outlook recognizes the
  // named bookmarks, while other readers can use the matching fragment IDs.
  function definitions(rows){
    const byRule=new Map();
    for(const item of rows){
      const {id,name,guidance,description}=item.rule;
      const key=id??name;
      if(!byRule.has(key))byRule.set(key,{name,bookmark:'AllStarRule'+(byRule.size+1)});
      const entry=byRule.get(key);
      entry.guidance ||= String(guidance??'').trim();
      entry.description ||= String(description??'').trim();
      item.definition=entry;
    }
    return [...byRule.values()];
  }
  function ruleLink(item,color=ink){
    return `<a href="#${item.definition.bookmark}" style="color:${color};text-decoration:underline">${esc(item.rule.name)}</a>`;
  }
  function appendix(entries){
    if(!entries.length)return '';
    return '<h2 style="font-size:20px;margin:22px 0 8px">Rule definitions</h2>'+entries.map(d=>{
      const text=d.guidance||d.description||'No saved guidance or condition summary is available.';
      return `<div style="padding:10px 0;border-top:1px solid ${line}">
        <a name="${d.bookmark}" id="${d.bookmark}" style="color:${ink}"><strong>${esc(d.name)}</strong></a>
        &nbsp; <a href="#AllStarTeams" style="font-size:13px;color:#006d65">Back to results</a>
        <p style="font-size:14px;margin:5px 0">${esc(text).replace(/\r\n?|\n/g,'<br>')}</p>
      </div>`;
    }).join('');
  }
  function examples(rows){
    // The examples are individual coach/rule combinations. A team can be
    // strong in one area and need intervention in another.
    const result=[];
    const missedMost=rows.filter(r=>r.gaps).sort((a,b)=>b.gaps-a.gaps || b.rule.longest-a.rule.longest)[0];
    if(missedMost){
      const r=missedMost.rule;
      const first=scored(r.onTime,r.due)?r.onTime+' of '+plural(r.due,'first session')+' on time. ':'';
      const check=scored(r.followOnTime,r.followDue)?r.followOnTime+' of '+plural(r.followDue,'follow-up')+' on time.':'';
      result.push({item:missedMost,color:gap,title:'Missed deadlines',note:first+check});
    }
    const timed=rows.filter(r=>r.consistent&&r.n>=2).sort((a,b)=>b.n-a.n);
    const slipping=timed.find(r=>r.average<0)||timed.find(r=>r.average===0);
    if(slipping){
      const {rule:r,n}=slipping;
      result.push({item:slipping,color:flat,title:slipping.average<0?'Coached, still declining':'Coached, no average gain',
        note:r.onTime+' of '+r.due+' first sessions on time. Average change of '+signed(slipping)+' across '+n+' reps.'});
    }
    const strong=timed.find(r=>r.average>0&&scored(r.rule.improved,r.n)&&r.rule.improved>r.n/2);
    if(strong){
      const {rule:r,n}=strong;
      result.push({item:strong,color:win,title:'Consistent and effective',
        note:r.onTime+' of '+r.due+' first sessions on time. '+r.improved+' of '+n+' reps improved.'});
    }
    return result;
  }
  function highlights(picks){
    if(!picks.length)return '';
    return `<table role="presentation" ${layout} style="border-collapse:collapse;table-layout:fixed;${font}"><tr>`+
      picks.map(({item,color,title,note})=>
        `<td class="ql-card" valign="top" bgcolor="${color.bg}" style="padding:12px 14px;border:4px solid white;border-radius:10px;font-size:14px;color:${ink}">
        <strong style="font-size:12px;text-transform:uppercase;color:${color.fg}">${title}</strong>
        <div style="font-size:19px;font-weight:bold;margin:5px 0 2px">${esc(item.team.coach)}</div>
        <strong>${ruleLink(item)}</strong><div style="margin-top:6px">${note}</div></td>`).join('')+'</tr></table>';
  }
  function timing(n,d){
    if(!scored(n,d))return '—';
    const color=n===d?win.fg:n*2<=d?gap.fg:ink;
    return `<strong style="color:${color}">${Math.round(100*n/d)}%</strong><br><span style="font-size:12px;color:${muted}">${n}/${d}</span>`;
  }
  const headings=['Rule','Flagged this week','Longest run','Coached on time','Follow-ups on time','Avg. change','Reps improved','Met goal and cleared'];
  const widths=[23,10,9,11,13,11,11,12];
  function detail(item,color){
    const {rule:r,n,average}=item;
    const deltaColor=average>0?win.fg:average<0?gap.fg:muted;
    const cells=[ruleLink(item,color?.fg),fraction(r.flagged,r.measured),r.longest?plural(r.longest,'wk'):'—',
      timing(r.onTime,r.due),timing(r.followOnTime,r.followDue),`<strong style="color:${deltaColor}">${signed(item)}</strong>`,
      fraction(r.improved,n),fraction(r.cleared,n)];
    return `<tr style="border-bottom:1px solid ${line}"${color?' bgcolor="'+color.bg+'"':''}>
      <th scope="row" align="left" style="padding-left:8px;${color?'border-left:3px solid '+color.fg+';color:'+color.fg:''}">${cells[0]}</th>`+
      cells.slice(1).map((v,i)=>`<td align="center" data-label="${headings[i+1]}">${v}</td>`).join('')+'</tr>';
  }
  function checkIn(items){
    const priority=items.flatMap(({rule})=>(rule.rows||[]).slice(0,1).map(row=>({rule,row})))
      .sort((a,b)=>a.row.priority-b.row.priority)[0];
    const action=priority?.row.title?[priority.row.title,...(priority.row.tags||[]),priority.row.repName,
      priority.rule.name,priority.row.deadline].filter(Boolean).map(esc).join(' · '):'';
    if(action&&priority.row.priority<=3)return action;
    const late=items.filter(item=>item.gaps).sort((a,b)=>b.gaps-a.gaps)[0];
    if(late)return 'Review missed deadlines for '+esc(late.rule.name)+'.';
    const drop=items.find(item=>item.average<0);
    if(drop)return 'Review two recent calls together for '+esc(drop.rule.name)+'.';
    if(action&&priority.row.priority<7)return action;
    const positive=items.find(item=>item.consistent&&item.average>0&&item.n>=2);
    return positive?'Ask what helped on '+esc(positive.rule.name)+'.':action;
  }
  function grid(teams,picks){
    if(!teams.length)return '<p>No rules with eligible results in this scope.</p>';
    const colors=new Map(picks.map(p=>[p.item,p.color]));
    const head=headings.map((s,i)=>`<th scope="col" width="${widths[i]}%" align="${i?'center':'left'}">${s}</th>`).join('');
    return `<table class="ql-grid" width="100%" cellpadding="6" cellspacing="0" border="0" style="border-collapse:collapse;table-layout:fixed;font-size:13px;color:${ink};${font}">
      <thead><tr bgcolor="${navy}" style="color:white">${head}</tr></thead>`+
      teams.map(({team,items})=>`<tbody>
        <tr bgcolor="#e8eff5"><th scope="rowgroup" align="left" colspan="8" style="padding:9px">
          <strong style="font-size:16px">${esc(team.coach)}</strong> &nbsp; <span style="font-weight:normal">${checkIn(items)}</span>
        </th></tr>${items.map(item=>detail(item,colors.get(item))).join('')}</tbody>`).join('')+'</table>';
  }
  function render(review){
    const end=new Date(review.week+'T00:00:00Z');
    const valid=Number.isFinite(+end);
    const range=valid?'10 weeks &nbsp; / &nbsp; '+date(new Date(+end-63*86400000))+' – '+date(end):'10 weeks';
    const teams=review.teams.filter(t=>t.rules.length).map(team=>{
      const items=team.rules.map(r=>summarize(team,r));
      return {team,items,gaps:items.reduce((sum,i)=>sum+i.gaps,0)};
    }).sort((a,b)=>b.gaps-a.gaps||a.team.coach.localeCompare(b.team.coach));
    const rows=teams.flatMap(t=>t.items), picks=examples(rows);
    const rules=definitions(rows);
    const lead=rows.some(r=>r.rule.due||r.rule.followDue)?
      'Check where coaching happened on time, who still needs follow-up and which results improved.':
      'No deadlines can be scored yet. Review this week’s measured flags before planning conversations.';
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Qualtrics leadership review</title>
      <style>td,th{overflow-wrap:anywhere}tr{break-inside:avoid}
      @media(max-width:680px){.ql-pad{padding:10px!important}.ql-card,.ql-grid tbody,.ql-grid tr,.ql-grid th{display:block!important;width:auto!important}
      .ql-grid thead{display:none!important}.ql-grid td{display:inline-block;width:33%;box-sizing:border-box;vertical-align:top}
      .ql-grid td:before{content:attr(data-label);display:block;font-size:11px;color:${muted}}}</style></head>
      <body style="margin:0;background:white">
      <table role="presentation" ${layout} align="center" style="max-width:950px;border-collapse:collapse;color:${ink};${font};font-size:15px;line-height:1.35">
       <tr><td bgcolor="${navy}" style="padding:16px 20px;color:white;font-size:17px">
        <strong><span style="color:#ffbc50">&#9733;</span> All-Star</strong> &nbsp; / &nbsp; Qualtrics Leadership Review &nbsp; · &nbsp; Week ending ${valid?date(end,true):esc(review.week)}
       </td></tr>
       <tr><td class="ql-pad" style="padding:20px">
        <strong style="font-size:13px;text-transform:uppercase;color:#006d65">${plural(teams.length,'coach','coaches')} &nbsp; / &nbsp; ${plural(rules.length,'rule')}</strong>
        <h1 style="font-size:29px;margin:6px 0">Where each coach needs support</h1>
        <p style="margin:0 0 15px">${lead}</p>${highlights(picks)}
        <h2 style="margin:18px 0 10px;font-size:20px"><a name="AllStarTeams" id="AllStarTeams" style="color:${ink}">Coaching and results by rule</a> &nbsp; <span style="font-size:14px;color:${muted}">${range}</span></h2>
        ${grid(teams,picks)}
        <div style="margin-top:14px;color:${muted};font-size:13px">
         First coaching is due by the second consecutive flagged week with enough data. Follow-ups use the configured interval.<br>
         Average change compares the main measure before and after coaching. Positive means improvement. Rates use percentage points (pp).<br>
         Only comparable results count. A dash means no applicable result. Recovery requires the full rule to clear.
        </div>
        ${appendix(rules)}
       </td></tr></table></body></html>`;
  }
  root.WeeklyRuleLeadership={render};
  if(typeof module==='object'&&module.exports)module.exports=root.WeeklyRuleLeadership;
})(globalThis);
