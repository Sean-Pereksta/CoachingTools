// Qualtrics Admin Usage Board · local import & comparisons
(function(){
'use strict';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=x=>String(x??'').trim().toLowerCase().replace(/\s+/g,' ');
const plain=x=>norm(x).normalize('NFKD').replace(/\p{M}/gu,'').replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const name=x=>x.includes('@')?x.split('@')[0].split(/[._]+/).map(w=>w[0]?.toUpperCase()+w.slice(1)).join(' '):x.trim();
const real=x=>Number.isFinite(x);
const fmt=x=>real(x)?x.toLocaleString('en-US',{maximumFractionDigits:2}):'—';
const signed=x=>real(x)?(x>0?'+':'')+fmt(x):'—';
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const unique=xs=>Array.from(new Map(xs.map(k=>[norm(k),k])).values());
const day=86400000;
const iso=t=>new Date(t).toISOString().slice(0,10);
const duration=p=>p.start&&p.end?1+(Date.parse(p.end)-Date.parse(p.start))/day:null;
const storage='qualtrics-coach-usage-teams-v1', settings='signal-usage-v2';
const read=(k,f)=>{try{return JSON.parse(localStorage.getItem(k))??f}catch{return f}};
const save=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}};
const {teams:validate,aliases,prepare}=window.SignalUsageInput;
const s={view:'dash',team:'',coach:'',q:'',sort:'calls',metric:'calls',asc:false,mode:'raw',by:'people',kind:'value',edit:'',teams:[],pending:null,periods:[],beforeId:'',afterId:'',aliases:new Map(),message:'',detail:'',pin:new Set(),kpis:{},kpi:'Cash'};
s.teams=validate(read(storage,[]));s.aliases=aliases(read(settings,[]));
function saveTeams(){
 if(!save(storage,s.teams)||!save(settings,[...s.aliases]))s.message='Browser storage unavailable. Export teams to keep your changes.';
}
let board;
const cachedUsers=new WeakMap();
function active(){return get(s.afterId)||(!s.periods.length&&window.SignalModel?.virtual)}
function get(id){return s.periods.find(p=>p.id===id)}
function people(){
 if(!s.periods.length&&s.view==='dash'&&window.SignalModel?.virtual)return SignalModel.virtual.users;
 return [...new Map(s.periods.flatMap(p=>p.users.map(u=>[u.email,u]))).values()].sort((a,b)=>a.name.localeCompare(b.name))
}
function resolve(x,us){
 const alias=s.aliases.get(norm(x));
 if(alias)return {email:us.find(u=>u.email===alias)?.email,status:'Linked to '+alias};
 let m=us.filter(u=>u.email===norm(x));
 if(m.length===1)return {email:m[0].email,status:'Exact'};
 let n=name(x);if(n.includes(','))n=n.split(',').reverse().join(' ');
 let parts=plain(n).split(' ');
 m=us.filter(u=>plain(u.name)===plain(n));
 if(!m.length&&parts.length>=2)m=us.filter(u=>{
  let a=plain(u.name).split(' ');return a.length>=2&&a.at(-1)===parts.at(-1)&&a[0][0]===parts[0][0]
 });
 return m.length===1?{email:m[0].email,status:'Matched · '+m[0].email}:{status:m.length?'Needs review':us.length?'No matching row':'Waiting for data'};
}
function members(t,us){return new Set(t.members.map(x=>resolve(x,us).email).filter(Boolean))}
function selection(query=s.q){
 const us=people(),needle=norm(query),words=needle.split(/[,;]+/).map(k=>k.trim()).filter(Boolean);
 let teams=s.teams.filter(t=>!s.team||s.team===t.id);
 if(s.by==='teams')teams=teams.filter(t=>norm(t.name).includes(needle));
 const ids=s.team||s.by==='teams'?new Set(teams.flatMap(t=>[...members(t,us)])):null;
 return us.filter(u=>(!ids||ids.has(u.email))&&(!s.coach||s.coach===u.email)&&(s.by==='teams'||!words.length||
  words.some(q=>norm(u.name+' '+u.email+' '+(window.SignalModel?.links.get(u.email)?.name||'')).includes(q))));
}
function metadata(rows){
 let lines=rows.map(r=>r.join(' ')),start='',end='',days=0;
 for(let t of lines){
  let m=t.match(/\blast\s+(\d+)\s+days?\b/i);
  if(m)days=+m[1];
  let dates=t.match(/\b(?:\d{4}-\d\d?-\d\d?|\d\d?\/\d\d?\/\d{4})\b/g);
  if(!start&&dates?.length===2){
   let times=dates.map(d=>Date.parse(window.SignalUsageInput.date(d)+'T00:00:00Z'));
   if(times.every(real)&&times[1]>=times[0]){
    start=iso(times[0]);end=iso(times[1]-((times[1]>times[0]&&(days===(times[1]-times[0])/day||(!days&&/(12:00 AM|00:00:00)\s*\(?UTC/i.test(t))))?day:0));
   }
  }
 }
 return {start,end,days:duration({start,end})||days||null};
}
function named(x){
 if(!x||x.includes('@')||/^(null|undefined|none|nan|n\/a)$/i.test(x)||/(exception|^java\.|^jakarta\.|^com\.clarabridge\.)/i.test(x))return false;
 if(/^[\da-f]{8}-[\da-f-]{20,}$/i.test(x)||/^\d{10,}$/.test(x.replace(/[\s_-]/g,''))||/^[a-z0-9_-]{25,}$/i.test(x))return false;
 return !(!x.includes(' ')&&x.length>=20&&/\d/.test(x))&&!(x.length>=28&&/\d/.test(x)&&/[a-z]/i.test(x)&&!/^[\[A-Za-z][\w .&/()–-]+$/.test(x))
}

function parse(wb,file){
 return window.SignalUsageInput.parse(wb,file,{named,metadata,
  readSheet:ws=>window.XLSX.utils.sheet_to_json(ws,{header:1,blankrows:false,defval:'',raw:true})});
}
function ratio(u){return u.logins>0&&real(u.calls)&&real(u.pages)?(u.pages+u.calls)/u.logins:null}
function download(data,filename,type){
 const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}));a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)
}
const json=(data,file)=>download(JSON.stringify(data,null,2),file,'application/json');
const labels={activity:'Activity / login',calls:'Calls listened',logins:'Logins',pages:'Page visits',total:'Total activity',hits:'Matching coachings',share:'Match share'};
const percent=k=>k==='kpi'||k==='share';
const fields=Object.keys(labels);
const factor=p=>s.mode==='rate'?(p.days?30/p.days:null):1;
function calc(p,ids,timed=false){
 if(!p)return {};
 if(!cachedUsers.has(p))cachedUsers.set(p,new Map(p.users.map(u=>[u.email,u])));
 const users=cachedUsers.get(p),us=Array.from(ids,id=>users.get(id)).filter(Boolean),m={size:us.length},f=factor(p);
 for(let k of ['logins','pages','calls']){
  const vals=us.map(u=>u[k]).filter(real);
  m[k]=vals.length&&f?vals.reduce((a,b)=>a+b,0)*f:null;
  m[k+'N']=vals.length;
 }
 m.total=real(m.pages)&&real(m.calls)?m.calls+m.pages:null;
 const complete=us.filter(u=>[u.logins,u.pages,u.calls].every(real));
 const totals=complete.reduce((a,u)=>({pages:a.pages+u.pages,calls:a.calls+u.calls,logins:a.logins+u.logins}),{pages:0,calls:0,logins:0});
 m.activity=ratio(totals);m.activityN=complete.length;
 const kpis=s.kpis[p.id]||{},seen=new Set();m.num=m.den=0;
 const counted=new Set(),outcomes=new Map();m.hits=null;m.sessions=null;m.hitsN=0;
 for(let id of ids){
  const k=kpis[id];if(!k)continue;
  const key=k.id||k.coach||id;
  if(k.session)outcomes.set(key,k.session);
  if(!counted.has(key)&&real(k.hits)&&k.hits>=0&&real(k.sessions)&&k.sessions>=k.hits){
   counted.add(key);m.hits=(m.hits??0)+k.hits;m.sessions=(m.sessions??0)+k.sessions;m.hitsN++;
  }
  const overall=!timed&&window.SignalModel?.referenceAll;
  const raw=overall?SignalModel.stats?.get(k.coach):null;
  const num=overall?(s.kpi==='Cash'?raw?.a:raw?.w):k.num;
  const den=overall?(s.kpi==='Cash'?raw?.o:raw?.j):k.den;
  if(!real(num)||!(den>0)||!real(den))continue;
  const match=k.id||k.coach||id;if(seen.has(match))continue;seen.add(match);
  m.num+=num;m.den+=den;
 }
 m.kpi=m.den?m.num*100/m.den:null;
 m.share=m.sessions>0?100*m.hits/m.sessions:null;
 m.covered=seen.size;
 if(window.SignalOutcomes){
  const entries=[...outcomes.values()];
  const result=SignalOutcomes.pool(entries.map(x=>x.result));
  const known=entries.filter(x=>real(x.hits));
  const pct=v=>real(v)?v*100:null;
  Object.assign(m,{result,entries,before:pct(result.before),after:pct(result.after),gain:pct(result.change),success:pct(result.success),
    cases:known.length?known.reduce((n,x)=>n+x.hits,0):null,all:known.length?known.reduce((n,x)=>n+x.sessions,0):null});
 }
 return m;
}
let host;
function boardScope(){
 const limited=s.view==='dash'&&active()&&board&&(board.state.out||board.state.showPins);
 const selected=limited?[...board.view().ids]:selection().map(u=>u.email);
 return {selected,filtered:!!(limited||s.team||s.coach||s.by==='teams'||norm(s.q))};
}
function data(){
 const us=people();
 return {periods:s.periods,teams:s.teams,selected:boardScope().selected,beforeId:s.beforeId,afterId:s.afterId,
  resolved:Object.fromEntries(s.teams.map(t=>[t.id,[...members(t,us)]]))};
}
function backup(){return {version:2,...data(),aliases:[...s.aliases],...window.SignalModel?.backup()}}
function restore(o,demo=false){
 const notes=[],teams=validate(o,notes),periods=[],links=aliases(o?.aliases,notes),ids=new Set();
 if(!Array.isArray(o?.periods))throw Error('No usage periods in this backup. Use Import teams for a team list.');
 for(const item of o.periods){
  try{
   const p=prepare(item);
   if(ids.has(p.id)){notes.push('Skipped repeated period '+p.file+'.');continue}
   ids.add(p.id);periods.push(p);
  }catch(err){notes.push('Skipped a period. '+err.message)}
 }
 if(o.periods.length&&!periods.length)throw Error('No readable periods. Your current workspace was kept.');
 if(!periods.length&&!teams.length&&!s.demo&&!demo&&(!Array.isArray(o.teams)||o.teams.length))throw Error('No readable teams or periods.');
 if(demo&&!s.demo)s.original=backup();
 Object.assign(s,{teams,periods,aliases:links,demo,team:'',coach:'',q:'',by:'people',view:'dash',detail:'',beforeId:'',afterId:'',edit:'',pending:null,kpis:{},message:notes.join(' '),pin:new Set()});
 choosePeriods();
 if(get(o.afterId)){s.afterId=o.afterId;s.beforeId=get(o.beforeId)?o.beforeId:''}
 if(!demo){saveTeams();window.SignalModel?.restore(o)}
 redraw();
}
function choosePeriods(){
 s.periods.sort((a,b)=>a.end&&b.end?a.end.localeCompare(b.end):a.end?-1:b.end?1:0);
 s.beforeId=s.periods.at(-2)?.id||'';s.afterId=s.periods.at(-1)?.id||'';
}
function csv(){
 const rows=board?.view()?.rows||compare().rows;
 const cols=['logins','pages','calls','activity','total','kpi','den','hits','sessions','share'];
 const list=[['Name','Email / Team ID','Before file','Current file','Count mode',...cols.flatMap(k=>['Prior ','Current '].map(z=>z+(({sessions:'All coachings',share:'Match share %'})[k]||labels[k]|| (k==='kpi'?s.kpi+' %':'KPI volume')))),'Activity change','Coaching search','Matching coachings','All coachings','Coaching before %','Coaching after %','Change pp','Improved %','Measured rep-weeks','Pending','Weekly owner','Match method','Source','Metric','Coaching dates from','Coaching dates through','Weekly rate coverage','Logins change','Calls change','Page visits change','Total activity change',s.kpi+' board change pp','Before board users','After board users'],...rows.map(r=>[r.name,r.id,get(s.beforeId)?.file,get(s.afterId)?.file,s.mode,...cols.flatMap(k=>[r.b[k],r.a[k]]),r.change,SignalModel.config.include||'All',r.a.cases,r.a.all,r.a.before,r.a.after,r.a.gain,r.a.success,r.a.result?.measured,r.a.result?.pending,SignalModel.links.get(r.id)?.name,SignalModel.links.get(r.id)?.how,SignalModel.source.lane,s.kpi,SignalModel.time.from,SignalModel.time.to,SignalModel.referenceAll?'All weekly dates':'Complete weeks in each board',r.changes.logins,r.changes.calls,r.changes.pages,r.changes.total,r.changes.kpi,r.b.size,r.a.size])];
 const quote=x=>'"'+(typeof x==='string'&&/^\s*[=+@\-\t\r]/.test(x)?"'":'')+String(x??'').replace(/"/g,'""')+'"';
 download('\uFEFF'+list.map(r=>r.map(quote).join(',')).join('\r\n'),'coach-usage-comparison.csv','text/csv;charset=utf-8')
}
const opt=(value,title,current)=>`<option value="${esc(value)}" ${String(value)===String(current)?'selected':''}>${esc(title)}</option>`;
const btn=(act,label,id='',cls='')=>`<button type="button" data-su-action="${act}" data-v="${esc(id)}" class="${cls}">${esc(label)}</button>`;
const select=(k,title,options)=>`<label>${esc(title)}<select data-su="${k}">${options.map(([x,t])=>opt(x,t,s[k])).join('')}</select></label>`;
const upload=(action,label,accept='.xlsx',multiple=false)=>`<label class="su-load">${esc(label)}<input type="file" accept="${accept}" data-su-file="${action}" ${multiple?'multiple':''} aria-label="${esc(label)}"></label>`;
const label=p=>p.end?(p.start?p.start.slice(5)+' → ':'')+p.end:p.file;
const delta=(a,b,unit='')=>{
 if(!real(a)||!real(b))return '';
 return `<span class="su-delta ${a>b?'su-hi':a<b?'su-lo':''}">${signed(a-b)}${unit}${unit?'':b?' · '+signed((a-b)*100/b)+'%':a?' · new':''}</span>`
};
function top(){
 return `<div class="su-bar su-header"><div class="su-grow"><h2>Qualtrics Usage</h2><small>Admin Usage Board · Local workspace</small></div>
 ${btn('view','Overview','dash',s.view==='dash'?'su-active':'')}
 ${btn('view','Team Builder · '+s.teams.length,'teams',s.view==='teams'?'su-active':'')}
 ${btn('view','Periods · '+s.periods.length,'periods',s.view==='periods'?'su-active':'')}
 ${upload('roster','Import teams','.json')}${btn('research','Detailed study')}</div>

 <div class="su-alert" aria-live="polite">${esc(s.message)}</div>`;
}
function welcome(){
 return `<div class="su-intro"><div><small>01 &nbsp; / &nbsp; COACH COMPARISON</small><h2>How is your team using Qualtrics?</h2><p>Open an Admin Usage Board export to see activity. Choose several files for trends, or start by saving a roster.</p>
 <div class="su-bar">${upload('usage','+ Add usage workbooks','.xlsx',true)}${btn('view','Create a team','teams')}</div></div>
 <div class="su-hint"><b>What to export</b><p>Logins, Page Visits, # of Calls Listened and Specific Details. Each sheet can be read independently.</p><small>Teams can be imported before usage arrives. Roster entries are saved in this browser.</small></div></div>
 <div class="su-bar">${upload('restore','Restore usage backup','.json')}${s.teams.length?btn('export','Export teams'):''}</div>`
}
function periods(){
 return `<div class="su-card"><div class="su-bar"><h3 class="su-grow">Coverage and imports</h3>${upload('usage','+ Add workbooks','.xlsx',true)}${btn('backup','Back up usage')}${upload('restore','Restore backup','.json')}</div>
 <p>Verify the first and last included day. If a date is missing, set both dates here to connect MyOne. Dates are inclusive. Exports stay in this session unless backed up. Teams are saved automatically.</p>
 ${s.periods.map(p=>`<div class="su-bar su-period"><div class="su-grow"><b>${esc(p.file)}</b><small>${p.users.length} coaches · ${p.days||'?'} days</small>${p.notes?.length?'<small>'+esc(p.notes.join(' '))+'</small>':''}</div>
 ${['start','end'].map(k=>`<label>${k==='start'?'Start':'End'}<input type="date" data-su-date="${k}" data-v="${esc(p.id)}" value="${p[k]}"></label>`).join('')}
 ${btn('remove','Remove',p.id)}</div>`).join('')||'<p>No workbooks yet.</p>'}</div>`
}
function teams(){
 const us=people(),t=s.teams.find(t=>t.id===s.edit)??s.teams[0];
 s.edit=t?.id||'';
 const pending=s.pending;
 const assigned=t?members(t,us):new Set();
 
 return `<div class="su-card">
 <div class="su-bar"><input data-su-new placeholder="New team name" aria-label="New team name" maxlength="100">${btn('create','+ Create team','','su-active')}<div class="su-grow"></div>${btn('export','Export teams')}${btn('legacy','Export v1')}</div>
 ${pending?`<div class="su-note"><b>Review ${pending.teams.length} incoming teams</b>
 <p>${pending.teams.map(t=>esc(t.name)+' ('+t.members.length+')'+(s.teams.some(u=>u.id===t.id)?' · existing ID':'')).join(' / ')}</p>
 <p>Merge adds members to matching IDs and keeps existing team names. Replace overwrites the current list.</p>
 <div class="su-bar">${btn('apply','Merge','merge','su-active')}${btn('apply','Replace','replace')}${btn('cancel','Cancel')}</div></div>`:''}
 <div class="su-split"><div class="su-teams"><h3>Your teams</h3>${s.teams.map(g=>btn('edit',g.name+' · '+g.members.length,g.id,t===g?'su-active':'')).join('')||'<p>Create a team or import a saved list, even without a workbook.</p>'}</div>
 <div>${!t?'':`<div class="su-bar"><div class="su-grow"><h3>${esc(t.name)}</h3><small>${t.members.length} saved · ${assigned.size} matched coaches</small></div>${btn('rename','Rename')}${btn('delete','Delete')}</div>
 <textarea data-su-paste rows="3" placeholder="Paste one name or email per line" aria-label="Add team members"></textarea>
 ${btn('add','Add members','','su-active')}
 <p>Matches use email, name, then unique last name and first initial. Confirm a different email in the list to save a correction for all teams.</p>
 <div class="su-scroll">${t.members.map((v,i)=>{
 let m=resolve(v,us);
 return `<div class="su-member"><div class="su-grow"><b>${esc(v)}</b><small>${esc(m.status)}</small></div>
 ${us.length?`<select data-su-link="${i}" aria-label="Match ${esc(v)}">${opt('','Automatic','')}${us.map(u=>opt(u.email,u.email,s.aliases.get(norm(v)))).join('')}</select>`:''}${btn('unassign','Remove',i)}</div>`}).join('')}</div>
 ${us.length?`<h3>Workbook directory</h3><input type="search" data-su-members placeholder="Find coach by name or email" aria-label="Find coach">
 <div class="su-scroll">${us.map(u=>`<label class="su-member"><input type="checkbox" data-su-member="${esc(u.email)}" ${assigned.has(u.email)?'checked':''}><span>${esc(u.name)}<small>${esc(u.email)}</small></span></label>`).join('')}</div>`:''}`}
 </div></div></div>`
}

function compare(query=s.q,timed=false){
 const peopleAll=people(),visible=selection(query),ids=new Set(visible.map(u=>u.email)),a=active(),b=get(s.beforeId);
 const record=(id,name,subset,rosterSize)=>{
  const x=calc(a,subset,timed),y=calc(b,subset,timed),diff=k=>real(x[k])&&real(y[k])?x[k]-y[k]:null;
  // Usage is compared in the selected units. An all-history reference cannot be a board change.
  const aligned=b?.end&&a?.start&&b.end<a.start&&(timed||!window.SignalModel?.referenceAll);
  const changes={logins:diff('logins'),pages:diff('pages'),calls:diff('calls'),activity:diff('activity'),total:diff('total'),kpi:aligned?diff('kpi'):null};
  return {id,name,subset,rosterSize,a:x,b:y,changes,change:changes.activity,value:s.kind==='change'?diff(s.metric):x[s.metric]};
 };
 const rows=s.by==='teams'?s.teams.filter(t=>(!s.team||t.id===s.team)&&norm(t.name).includes(norm(query))).map(t=>record(t.id,t.name,new Set([...members(t,peopleAll)].filter(x=>ids.has(x))),t.members.length)):visible.map(u=>record(u.email,u.name,new Set([u.email]),1));
 const v=r=>s.sort==='name'?r.name:s.sort==='change'?r.change:r.a[s.sort];
 rows.sort((x,y)=>{
  const a=v(x),b=v(y);
  if(a==null||b==null)return (a==null)-(b==null);
  return (s.asc?1:-1)*(s.sort==='name'?a.localeCompare(b):a-b);
 });
 return {ids,rows,a,b,record,summary:record('', '',ids,ids.size)};
}
function graph(points,k){
 const vals=points.map(p=>p.m[k]),valid=vals.filter(real),max=Math.max(...valid,0),min=Math.min(...valid,max);
 const X=i=>10+(points.length===1?100:200*i/(points.length-1));
 const Y=v=>max===min?31:51-40*(v-min)/(max-min);
 return `<svg role="img" viewBox="0 0 220 62" aria-label="${esc(labels[k]||s.kpi)} by export period">${vals.map((v,i)=>{
 if(!real(v))return '';
 let path=i&&real(vals[i-1])?`<line x1="${X(i-1)}" y1="${Y(vals[i-1])}" x2="${X(i)}" y2="${Y(v)}" stroke="currentColor" stroke-width="2.5"/>`:'';
 return path+`<circle cx="${X(i)}" cy="${Y(v)}" r="${points[i].p.id===s.afterId?5:3.25}" fill="currentColor"><title>${esc(label(points[i].p))} · ${fmt(v)}${percent(k)?'%':''}</title></circle>`
 }).join('')}</svg>`
}
function trends(c){
 const points=s.periods.map(p=>({p,m:calc(p,c.ids,true)}));
 const keys=[...fields.slice(0,5),'kpi','hits','share'],multi=points.length>1;
 let roster=people(),teams=s.teams.filter(t=>s.team?t.id===s.team:s.by==='teams'&&norm(t.name).includes(norm(s.q)));
 let unmatched=unique(teams.flatMap(t=>t.members.filter(x=>!resolve(x,roster).email)));
 const unknown=points.some(x=>!x.p.start||!x.p.end),overlap=s.periods.some((p,i)=>p.start&&i&&s.periods[i-1].end>=p.start);
 return `<div class="su-title"><h3>Overall activity</h3><small>${c.ids.size} unique coaches · ${s.mode==='rate'?'counts / 30 days':'exported counts'} · ${points.length} period${multi?'s':''}</small></div>
 ${unmatched.length?`<div class="su-note">${unmatched.length} saved entries need review or data. ${btn('view','Check matches','teams')}</div>`:''}
 ${unknown||overlap||(c.b&&c.a.days!==c.b.days)||(c.b&&c.b.end&&c.a.end&&c.b.end>c.a.end)?`<div class="su-note">${unknown?'Some dates are missing. Undated exports follow dated ones in upload order. ':''}${overlap?'Periods overlap. Differences are descriptive only. ':''}${c.b&&c.a.days!==c.b.days?'Durations differ. Compare per 30 days for consistent counts. ':''}${c.b&&c.b.end>c.a.end?'Baseline is later than the selected current period. ':''}${btn('view','Review dates','periods')}</div>`:''}
 <div class="su-cards" style="grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))">${keys.map(k=>{
  const val=c.summary.a[k],old=c.summary.b[k];
  return `<div class="su-stat ${k==='kpi'?'su-kpi':''}"><small>${esc(labels[k]||s.kpi)}</small>
  <strong>${fmt(val)}${percent(k)&&real(val)?'%':''}</strong>
  ${multi?graph(points,k):''}
  <small>${c.b?'Prior '+fmt(old)+(real(old)&&percent(k)?'%':''):k==='kpi'?(real(val)?fmt(c.summary.a.den)+' volume':'Awaiting MyOne data'):k==='share'||k==='hits'?real(c.summary.a.sessions)?fmt(c.summary.a.sessions)+' coachings':'Awaiting MyOne data':'Current export'}</small>
  ${delta(val,old,percent(k)?' pp':'')}</div>`
 }).join('')}</div>
 <p>Matching coachings use your active description search in Usage + outcomes. ${real(c.summary.a.sessions)?fmt(c.summary.a.hits)+' of '+fmt(c.summary.a.sessions)+' documented sessions matched across '+c.summary.a.hitsN+' coaches. ':''}Counts are per period. No sessions means no share.</p>
 <details><summary>Inspect periods and coverage</summary><div class="su-scroll"><table><thead><tr><th>Period</th><th>Seen</th>${keys.map(k=>'<th>'+esc(labels[k]||s.kpi)+'</th>').join('')}</tr></thead>
 <tbody>${points.map(({p,m})=>`<tr><td>${esc(label(p))}<small>${esc(p.file)} · ${p.days||'?'} days</small></td><td>${m.size} / ${c.ids.size}</td>${keys.map(k=>'<td>'+fmt(m[k])+(percent(k)&&real(m[k])?'%':'')+(k==='hits'?'<small>of '+fmt(m.sessions)+'</small>':m[k+'N']!=null?'<small>'+m[k+'N']+' measured</small>':'')+'</td>').join('')}</tr>`).join('')}</tbody></table></div>
 <p>Lines show all imported snapshots, spaced by export order after sorting by end date. The larger dot marks Current. Activity per login pools page visits plus calls over logins across coaches with all three measures. Counts omit missing rows. A dash means unavailable, including ratios with no logins. KPI percentages use pooled numerator and volume.</p></details>`
}
function quartile(a,p){
 const n=(a.length-1)*p,i=Math.floor(n);return a.length?a[i]+(a[Math.ceil(n)]-a[i])*(n-i):null
}
function ranked(c){
 const subset=c.rows.filter(r=>!s.pin.size||s.pin.has(r.id)),rows=subset.filter(r=>real(r.value)).sort((a,b)=>b.value-a.value);
 const xs=c.rows.map(r=>r.value).filter(real).sort((a,b)=>a-b);
 const q1=quartile(xs,.25),q3=quartile(xs,.75),median=quartile(xs,.5),spread=q3-q1,lo=q1-1.5*spread,hi=q3+1.5*spread;
 const enough=xs.length>=8&&spread>0;
 const flagged=v=>enough&&real(v)?v>hi?'High':v<lo?'Low':'':'';
 const bands=xs.filter(v=>flagged(v)).length;
 const old=r=>s.kind==='value'?r.b[s.metric]:null;
 const vals=[...xs,...c.rows.map(old).filter(real)];
 const min=Math.min(0,...vals),max=Math.max(0,...vals),pos=v=>2+96*(v-min)/(max-min||1);
 const marker=v=>`<i style="left:${pos(v)}%"></i>`;
 const pct=x=>fmt(Math.round(100*xs.filter(v=>v<=x).length/xs.length))+'%';
 const unit=percent(s.metric)?(s.kind==='change'?' pp':'%'):'';
 return `<div class="su-card"><div class="su-bar"><h3 class="su-grow">Peer comparison</h3>
 ${select('metric','Measure',Object.entries({...labels,kpi:s.kpi}))}
 ${select('kind','Compare',[['value','Current values'],['change','Change vs prior']])}${s.pin.size?btn('unpin','Reset pins'):''}</div>
 <p>${xs.length} measured · median <b>${fmt(median)}${unit}</b> · ${enough?bands+(bands===1?' outlier':' outliers')+' · below '+fmt(lo)+' or above '+fmt(hi):'Ranks only · need 8 or more peers with nonzero quartile spread'}.</p>
 <div class="su-legend">${s.kind==='value'&&c.b?'○ Prior &nbsp; ':''}● ${s.kind==='value'?'Current':'Change'} &nbsp; ┆ Median &nbsp; · &nbsp; Last column shows the share at or below this value</div>
 <div class="su-scroll">${rows.map(r=>{
  const v=r.value,b=old(r),start=real(b)?pos(b):pos(0);
  return `<div class="su-rank">
  <div><b>${esc(r.name)}</b>${flagged(v)?'<span class="su-flag">'+flagged(v)+'</span>':''}</div>
  <div class="su-track">${marker(median)}<strong style="left:${Math.min(start,pos(v))}%;width:${Math.abs(pos(v)-start)}%"></strong>${real(b)?'<em style="left:'+pos(b)+'%"></em>':''}<em class="su-dot" style="left:${pos(v)}%"></em></div>
  <span>${real(b)?fmt(b)+' → ':''}<b>${fmt(v)}${unit}</b><small>${signed(v-median)} vs median</small></span>
  <span>${pct(v)}</span></div>`
 }).join('')||'<p>No measured rows here. Check the baseline, filters, available fields or pinned coaches.</p>'}</div>
 <small>Outliers fall beyond the middle 50% by more than 1.5 times its width. Pins keep the full filtered group as the benchmark. Small login counts can inflate activity per login.</small></div>`;
}
function table(c){
 const group=s.by==='teams';
 const sort=(k,t)=>btn('sort',t+(k===s.sort?s.asc?' ↑':' ↓':' ↕'),k);
 return `<div class="su-card"><div class="su-bar"><h3 class="su-grow">${group?'Team':'Coach'} performance</h3>${btn('csv','Export CSV')}</div>
 <p>Pin rows to compare above. Select a name to inspect its named pages below.</p>
 <div class="su-scroll"><table><thead><tr><th>Pin</th><th>${sort('name',group?'Team':'Coach')}</th>${['logins','calls','pages','activity','change','kpi','hits','share'].map(k=>'<th>'+sort(k,labels[k]||(k==='kpi'?s.kpi:'Δ activity'))+'</th>').join('')}</tr></thead><tbody>
 ${c.rows.map(r=>`<tr class="${s.detail===r.id?'su-sel':''}"><td><input type="checkbox" data-su-pin="${esc(r.id)}" ${s.pin.has(r.id)?'checked':''} aria-label="Pin ${esc(r.name)}"></td><td>${btn('detail',r.name,r.id)}<small>${group?r.subset.size+' matched of '+r.rosterSize:esc(r.id)}</small></td>
 ${['logins','calls','pages','activity'].map(k=>`<td>${fmt(r.a[k])}${c.b&&k!=='activity'?delta(r.a[k],r.b[k]):''}${c.b?'<small>Prior '+fmt(r.b[k])+'</small>':''}</td>`).join('')}
 <td>${delta(r.a.activity,r.b.activity)||'—'}</td>
 <td>${real(r.a.kpi)?fmt(r.a.kpi)+'%':'—'}${delta(r.a.kpi,r.b.kpi,' pp')}<small>${real(r.b.kpi)?'Prior '+fmt(r.b.kpi)+'% · ':''}${r.a.den?fmt(r.a.den)+' volume':''}</small></td> 
 <td>${fmt(r.a.hits)}${real(r.a.sessions)?' of '+fmt(r.a.sessions):''}${delta(r.a.hits,r.b.hits)}${c.b?'<small>Prior '+fmt(r.b.hits)+' of '+fmt(r.b.sessions)+'</small>':''}</td>
 <td>${real(r.a.share)?fmt(r.a.share)+'%':'—'}${delta(r.a.share,r.b.share,' pp')}${c.b?'<small>Prior '+(real(r.b.share)?fmt(r.b.share)+'%':'—')+'</small>':''}</td></tr>`).join('')}
 </tbody></table></div>${!c.rows.length?'<p>No matches. Check your filters or add a team.</p>':''}</div>`
}
function pages(c){
 const selected=c.rows.find(r=>r.id===s.detail),ids=selected?.subset||c.ids;
 const totals=(p,ids)=>{
  let m=new Map();
  if(!p||!factor(p))return m;
  for(let d of p.details)if(ids.has(d.email)&&named(d.page))m.set(d.page,(m.get(d.page)||0)+d.count*factor(p));
  return m;
 };
 const a=totals(c.a,ids),b=totals(c.b,ids),eligible=new Set(c.a.users.filter(u=>u.logins>0).map(u=>u.email)),all=totals(c.a,eligible);
 const sorted=m=>[...m.keys()].sort((x,y)=>m.get(y)-m.get(x));
 const names=sorted(a),overall=sorted(all),top=names.slice(0,10);
 let diffs=[];
 if(selected||ids.size===1){
  for(const x of overall.slice(0,5))if(!top.includes(x))diffs.push(esc(x)+' ranks #'+(overall.indexOf(x)+1)+' overall and '+(a.has(x)?'#'+(names.indexOf(x)+1)+' here':'has no named visits here')+'.');
  for(const x of top.slice(0,5))if(overall.indexOf(x)>=10)diffs.push(esc(x)+' ranks #'+(names.indexOf(x)+1)+' here and #'+(overall.indexOf(x)+1)+' overall.');
 }
 const pageRows=c.rows.filter(r=>!s.pin.size||s.pin.has(r.id)).slice(0,75);
 return `<div class="su-card" data-su-pages><div class="su-bar"><h3 class="su-grow">Top named pages · ${esc(selected?.name||'Current selection')}</h3>${selected?btn('detail','All selected coaches',selected.id):''}</div>
 ${top.map((x,i)=>`<div class="su-page"><div><b>${i+1}. ${esc(x)}</b><small>Overall rank ${all.has(x)?'#'+(overall.indexOf(x)+1):'—'} · ${fmt((all.get(x)||0)/eligible.size)} average</small></div><div><div class="su-fill" style="width:${100*a.get(x)/(a.get(top[0])||1)}%"></div></div><span>${c.b?fmt(b.get(x))+' → ':''}<b>${fmt(a.get(x))}</b>${delta(a.get(x),b.get(x))}</span></div>`).join('')||'<p>No named objects for this selection.</p>'}
 ${diffs.length?'<div class="su-note"><b>Different from the overall pattern</b><p>'+diffs.slice(0,3).join(' ')+'</p></div>':''}
 <p>Benchmarked against ${eligible.size} coaches with logins in the current export. Specific Details excludes technical labels and may differ from Page Visits totals.</p>
 ${top.length?`<details><summary>Page mix heatmap · up to 75 rows, pin to narrow</summary><div class="su-scroll"><table><thead><tr><th>Name</th>${top.map(x=>'<th>'+esc(x)+'</th>').join('')}</tr></thead>
 <tbody>${pageRows.map(r=>{
  const t=totals(c.a,r.subset),max=Math.max(1,...top.map(x=>t.get(x)||0));
  return '<tr><td>'+esc(r.name)+'</td>'+top.map(x=>'<td style="background:rgba(20,138,117,'+(t.get(x)||0)/max*.4+')">'+fmt(t.get(x))+'</td>').join('')+'</tr>';
 }).join('')}</tbody></table></div><small>Darker cells mark higher visit counts within that row.</small></details>`:''}</div>`;
}
function history(){
 if(!s.periods.length)return '<p>Add an Admin Usage Board workbook to explore usage history.</p>';
 const c=compare(s.q,true);return '<div class="su-wrap">'+trends(c)+ranked(c)+table(c)+pages(c)+'</div>';
}
function dashboard(){
 if(!active()?.users?.length)return welcome();
 return board?.main()||'';
}
function publish(){
 window.dispatchEvent(new CustomEvent('signal-usage-change',{detail:data()}));
}
function redraw(emit=true){
 if(emit)publish();
 if(host){
  host.innerHTML=`<div class="su-wrap">${top()}${s.view==='teams'?teams():s.view==='periods'?periods():dashboard()}</div>`;
  refreshRows();
 }
}
function refreshRows(){
 if(s.view==='dash'&&host?.querySelector('[data-su-results]'))board?.paint();
}
function reset(){Object.assign(s,{q:'',team:'',coach:'',detail:'',pin:new Set(),by:'people'})}
function toggle(){s.detail='';s.pin.clear()}
function changedTeam(){
 if(!s.teams.some(t=>t.id===s.team))s.team='';
 if(!s.demo)saveTeams();
 toggle();redraw()
}
function announce(t){
 s.message=t;
 let el=host?.querySelector('.su-alert');
 if(el)el.textContent=t;
}
async function files(input){
 const kind=input.dataset.suFile,files=[...input.files];
 if(!files.length)return;
 if(s.demo){announce('Exit demo to restore your private workspace first.');input.value='';return}
 const errors=[];announce('');
 try{
  if(['usage','before','after'].includes(kind)){
   let count=0,last='';
   for(let file of files){
    announce('Reading '+file.name+'…');
    try{
     const wb=window.XLSX.read(await file.arrayBuffer(),{type:'array'}),p=parse(wb,file.name);
     let duplicate=s.periods.find(old=>old.start===p.start&&old.end===p.end&&old.days===p.days&&JSON.stringify(p.users)===JSON.stringify(old.users)&&JSON.stringify(p.details)===JSON.stringify(old.details));
     if(duplicate&&(!p.start||!p.end)&&duplicate.file!==p.file){
      if(!confirm('Identical usage counts to '+duplicate.file+'. Add '+file.name+' as a separate period?'))continue;
      duplicate=null;
     }
     if(duplicate){if(kind!=='usage'){last=duplicate.id;count++;continue}errors.push(file.name+' already imported.');continue}
     s.periods.push(p);last=p.id;count++;
     if(p.notes.length)errors.push(file.name+' · '+p.notes.join(' '));
    }catch(e){errors.push(file.name+' · '+e.message)}
   }
   if(count){
    const prev=s.beforeId,cur=s.afterId;choosePeriods();
    if(kind==='before'&&cur){s.beforeId=last===cur?'':last;s.afterId=cur}
    if(kind==='after'&&cur){s.afterId=last;s.beforeId=last===prev?cur:prev||cur;if(s.beforeId===last)s.beforeId=''}
    reset();s.view='dash';s.kind='value';
   }
   announce((count?count+' workbook'+(count===1?'':'s')+' added. Confirm dates in Periods. ':'')+errors.join(' '));
   redraw(count>0);
  }else{
   const incoming=JSON.parse((await files[0].text()).replace(/^\uFEFF/,''));
   if(kind==='restore'){
    if((s.periods.length||s.teams.length)&&!confirm('Restore this backup and replace current usage periods and teams?'))return;
    restore(incoming);return
   }
   const teams=validate(incoming,errors);
   if(!teams.length)throw Error('No teams found.');
   s.pending={teams,aliases:aliases(incoming.aliases,errors)};s.view='teams';announce(errors.join(' '));redraw(false);
  }
 }catch(e){announce('Import failed. '+e.message)}finally{input.value=''}
}
function click(e){
 const el=e.target.closest('[data-su-action]');if(!el)return;
 const action=el.dataset.suAction,v=el.dataset.v,t=s.teams.find(t=>t.id===s.edit);
 announce('');
 switch(action){
 case 'research':window.signalNavigate?.('research');return;
 case 'exit':window.SignalUsage.exitDemo();return;
 case 'view':s.view=v;redraw(false);return;
 case 'reset':reset();board?.clear();break;
 case 'remove':
  if(!confirm('Remove '+get(v).file+' from this workspace?'))return;
  s.periods=s.periods.filter(p=>p.id!==v);choosePeriods();reset();break;
 case 'backup':json(backup(),'signal-usage-backup.json');return;
 case 'export':json({version:2,teams:s.teams,aliases:[...s.aliases]},'qualtrics-coach-teams.json');return;
 case 'legacy':{
  const out=s.teams.map(g=>({...g,members:unique(g.members.map(x=>s.aliases.get(norm(x))||(x.includes('@')?x:resolve(x,people()).email||x)))}));
  if(out.some(g=>g.members.some(m=>!m.includes('@')))){announce('The old tracker only reads emails. Match all names to emails first or use Export teams for the complete list.');return}
  json({version:1,teams:out},'qualtrics_coach_teams.json');return;
 }
 case 'csv':csv();return;
 case 'create':{
  const name=host.querySelector('[data-su-new]').value.trim();
  if(!name){announce('Give the team a name first.');return}
  s.edit=uid();s.teams.push({id:s.edit,name,members:[]});changedTeam();return;
 }
 case 'rename':{
  const n=prompt('Rename team',t.name)?.trim();
  if(n){t.name=n;changedTeam()}return;
 }
 case 'delete':
  if(confirm('Delete team '+t.name+'?')){s.teams=s.teams.filter(g=>g!==t);s.edit='';changedTeam()}return;
 case 'edit':s.edit=v;redraw(false);return;
 case 'cancel':s.pending=null;redraw(false);return;
 case 'apply':
  if(v==='replace'){
   if(s.teams.length&&!confirm('Replace existing team definitions and saved matches?'))return;
   s.teams=s.pending.teams;s.aliases=s.pending.aliases;
  }else{
   for(const g of s.pending.teams){
    const old=s.teams.find(t=>t.id===g.id);
    if(old)old.members=unique([...old.members,...g.members]);else s.teams.push(g)
   }
   s.aliases=new Map([...s.pending.aliases,...s.aliases]);
  }
  s.edit=s.pending.teams[0].id;s.pending=null;announce('Roster imported. Upload usage whenever you are ready.');changedTeam();return;
 case 'add':{
  const vals=host.querySelector('[data-su-paste]').value.split(/[\n;\t]+/).flatMap(z=>z.includes('@')?z.split(/,\s*|\s+/):[z]).map(x=>x.trim()).filter(Boolean);
  if(!vals.length){announce('Paste one coach name or email per line.');return}
  t.members=unique([...t.members,...vals]);changedTeam();return;
 }
 case 'unassign':t.members.splice(+v,1);changedTeam();return;
 case 'sort':s.asc=s.sort===v?!s.asc:v==='name';s.sort=v;refreshRows();return;
 case 'unpin':s.pin.clear();refreshRows();return;
 case 'detail':s.detail=s.detail===v?'':v;refreshRows();host.querySelector('[data-su-pages]')?.scrollIntoView({block:'nearest'});return;
 default:return;
 }
 redraw();
}
function change(e){
 const a=e.target,d=a.dataset,v=a.value,t=s.teams.find(t=>t.id===s.edit);
 if(d.suFile){files(a);return}
 if(d.suDate){
  const p=get(d.v),old={...p};p[d.suDate]=v;
  if(p.start&&p.end&&!(duration(p)>0)){Object.assign(p,old);a.value=old[d.suDate];announce('End must be on or after start.');return}
  p.days=duration(p);
  s.periods.sort((a,b)=>a.end&&b.end?a.end.localeCompare(b.end):a.end?-1:b.end?1:0);
  announce('Coverage saved. Review the selected prior and current periods.');redraw();return;
 }
 if(d.suLink!=null){
  const k=norm(t.members[+d.suLink]);
  if(v)s.aliases.set(k,v);else s.aliases.delete(k);
  changedTeam();return;
 }
 if(d.suMember){
  const el=host.querySelector('[data-su-members]'),q=el.value,y=el.nextElementSibling.scrollTop;
  t.members=a.checked?unique([...t.members,d.suMember]):t.members.filter(x=>resolve(x,people()).email!==d.suMember);
  changedTeam();
  const next=host.querySelector('[data-su-members]');next.value=q;input({target:next});next.nextElementSibling.scrollTop=y;return;
 }
 if(d.suPin){
  if(a.checked)s.pin.add(d.suPin);else s.pin.delete(d.suPin);
  const y=a.closest('.su-scroll').scrollTop;refreshRows();
  const el=host.querySelector('[data-su-pin]');if(el)el.closest('.su-scroll').scrollTop=y;
  return;
 }
 if(d.su){
  const key=d.su;
  if(key==='afterId'&&s.beforeId===v)s.beforeId=s.afterId;
  if(key==='by'){s.coach='';s.q=''}
  if(key==='team')s.coach='';
  s[key]=v;
  if(key==='metric'||key==='kind'){refreshRows();return}
  if(!s.beforeId)s.kind='value';
  if(key==='by'||key==='team'||key==='coach')toggle();
  redraw()
 }
}
function input(e){
 const a=e.target;
 if(a.hasAttribute('data-su-query')){
  s.q=a.value;s.detail='';refreshRows();
 }else if(a.hasAttribute('data-su-members')){
  for(const el of host.querySelectorAll('[data-su-member]'))el.closest('.su-member').hidden=!norm(el.parentElement.textContent).includes(norm(a.value))
 }
}
function mount(root){
 if(!root)return;
 if(host!==root){
  host=root;
  board=window.SignalBoard?.create({host,s,compare,calc,people,selection,refreshRows,redraw,announce,btn,select,upload,get,active,reset,esc,fmt,quartile,opt,labels,named});
  host.addEventListener('click',click);
  host.addEventListener('change',change);
  host.addEventListener('input',input);
  host.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.hasAttribute('data-su-new'))host.querySelector('[data-su-action=create]')?.click()})
 }
 redraw();
}
window.SignalUsage={mount,history,click,change,refreshRows,boardScope,showUsage(){s.view='dash';redraw(false)},openOutcomes(){s.view='dash';board?.outcomes();redraw(false)},getData:data,getBackup:backup,restoreBackup:restore,
 loadDemo(periods,teams){restore({periods,teams},true)},
 isDemo(){return !!s.demo},
 exitDemo(){if(s.demo)restore(s.original)},
 setKpis(map,label='Cash',paint=true){s.kpis=map||{};s.kpi=label;if(paint)redraw(false)}
};
})();

