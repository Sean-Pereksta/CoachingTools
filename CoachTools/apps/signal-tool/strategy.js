// Signal Tool / Save the Sale. One aggregate per period, filter, job and rapport.
(function(){
'use strict';
const trim=x=>String(x??'').trim();
const low=x=>trim(x).replace(/\s+/g,' ').toLowerCase();
const key=x=>low(x).replace(/[_-]+/g,' ').replace(/\s+/g,' ');
const num=x=>trim(x)===''?NaN:Number(trim(x).replace(/[, %]/g,''))/(trim(x).includes('%')?100:1);
const esc=x=>String(x??'').replace(/[&<>"']/g,t=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[t]));
const unique=xs=>Array.from(new Set(xs.filter(Boolean)));
const jobs=['repair','replacement'];
const groups=[['Light rapport',['how is your day','humor / light banter']],['Intentional rapport',['sport','local connection','weather']]];
const methods=groups.flatMap(r=>r[1]);
const label=x=>({'how is your day':'How is your day','humor / light banter':'Humor / light banter','sport':'Sports','local connection':'Local connection','weather':'Weather','all':'All jobs','repair':'Repair','replacement':'Replacement','insurance cash pitch':'Insurance Cash Pitch','insurance flip':'Insurance Flip'}[x]||String(x).replace(/^[a-z]/,s=>s.toUpperCase()));
function method(value){
 let s=low(value);
 if(/light banter|humou?r/.test(s))return methods[1];
 if(/how.{0,5} your day/.test(s))return methods[0];
 if(/sports?/.test(s))return methods[2];
 if(/local connect/.test(s))return methods[3];
 return s;
}
const filters=['periods','linked filters','dashboard filters','organization filters','quick filter','additional conditions','model grouping filters'];
function periodStamp(s){
 const dates=String(s).match(/\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d\d-\d\d/g)||[];
 return dates.map(d=>{if(d.includes('-'))return d;let [m,a,y]=d.split('/');return [y,m.padStart(2,'0'),a.padStart(2,'0')].join('-')});
}
function parseSheet(name,rows){
 const headerAt=rows.findIndex(row=>{const h=row.map(key);return h.includes('volume')&&(h.includes('ais scheduled')||h.some(x=>/^(opportunity replace repair|rapport methods)/.test(x)))});
 if(headerAt<0)return null;
 const header=rows[headerAt].map(key),at=k=>header.indexOf(k);
 const vol=at('volume'),rate=at('ais scheduled'),ob=at('cancellation details'),q=at('save the sale 2'),strat=at('save the sale 1')>=0?at('save the sale 1'):at('save the sale');
 const kind=ob>=0?(q>=0?(strat>=0?'both':'questions'):(strat>=0?'with':'without')):strat>=0?'strategies':rate>=0?'baseline':header[0].startsWith('rapport')?'rapport':'jobs';
 const meta={};
 for(let i=0;i<headerAt-1;i++){
   let field=low(rows[i][0]);
   if(field==='n='&&num(rows[i+1][0])>0)meta.total=num(rows[i+1][0]);
   if(filters.includes(field))meta[field]=rows[i+1].map(trim).filter(Boolean).join(' · ');
 }
 let link=meta['linked filters']||'';
 const job=low(link.match(/opportunity replace repair\s*:\s*([^,]+)/i)?.[1])||'all';
 const tag=method(link.match(/rapport methods(?: \d+)?\s*:\s*([^,]+)/i)?.[1]||'');
 const dates=periodStamp(meta.periods);
 let extra=link.split(',').filter(s=>s&&!/^\s*(opportunity replace repair|rapport methods(?: \d+)?)\s*:/i.test(s)).join(',');
 const common=low([meta['dashboard filters'],meta['organization filters'],meta['quick filter'],extra].join('|'));
 const cond=low(meta['additional conditions']).replace(/,?\s*save the sale 1 is not .*/,'');
 const scope=low([meta.periods,common,cond].join('|'));
 let entries=[];
 for(let i=headerAt+1;i<rows.length;i++){
   let row=rows[i],n=num(row[vol]),r=num(row[rate]);
   if(!Number.isFinite(n)||n<0||!trim(row[0]))continue;
   if(rate>=0&&(!Number.isFinite(r)||r<0||r>1))continue;
   entries.push({item:trim(row[0]),s:low(row[strat]),q:low(row[q]),o:low(row[ob]),n,r:rate>=0&&n?r:null,line:i+1});
 }
 return {kind,name,meta,job,tag,dates,scope,common,cond,entries};
}
function parseBook(wb,file){
 const tables={},omitted=[];
 for(const name of wb.SheetNames){
   try{
   const rows=XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,raw:true,defval:null,blankrows:true,range:0});
   const t=parseSheet(name,rows);
   if(t&&t.entries.length){
    if(tables[t.kind]){omitted.push(name+' (duplicate table)');continue}
    tables[t.kind]=t;
   }else if(t)omitted.push(name+' (no usable values)');
   }catch{omitted.push(name+' (unreadable)')}
 }
 const main=tables.strategies||tables.with||tables.both||tables.questions||tables.without;
 if(!main)throw Error('Expected Save The Sale or Cancellation Details with Volume and AIS Scheduled');
 const {scope,job,tag,dates,common,cond}=main;
 for(let k of ['with','without','questions','both']){
   let t=tables[k];
   if(t&&(t.scope!==scope||t.job!==job||t.tag!==tag)){omitted.push(t.name);delete tables[k]}
 }
 const id=JSON.stringify([scope,job,tag]);
 const period=dates.length>=2?dates.join(' – '):main.meta.periods||'Dates unavailable';
 return {file,tables,scope,job,tag,dates,common,cond,id,period,omitted};
}

const fmt=n=>Number(n).toLocaleString('en-US',{maximumFractionDigits:0});
const pct=x=>Number.isFinite(x)?(x*100).toFixed(2)+'%':'—';
const pp=x=>Number.isFinite(x)?(x>0?'+':'')+(x*100).toFixed(2)+' pp':'—';
const date=()=>new Date().toLocaleDateString();
function interval({r,n}){
 if(!n||!Number.isFinite(r))return 'Unknown';
 const z=1.96,t=z*z/n,u=(r+t/2)/(1+t),h=z*Math.sqrt((r*(1-r)+t/4)/n)/(1+t);
 return pct(Math.max(0,u-h))+' to '+pct(Math.min(1,u+h));
}
const button=(action,title,attr='')=>`<button type="button" data-ss-act="${action}" ${attr}>${esc(title)}</button>`;
const select=(id,title,choices,selected)=>`<label>${esc(title)}<select data-ss-choose="${id}">${choices.map(([k,v])=>`<option value="${esc(k)}" ${String(k)===String(selected)?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;
const options=xs=>xs.map(x=>[x,label(x)]);
const st={books:[],demo:false,scope:'',mode:'rate',min:30,filter:'all',tag:'',focus:'insurance cash pitch',ob:'price',msg:'',selected:null,history:[],editor:false};
const cache='signal.strategies.memo.v1';
let host,cells=[],views=[],scopes=[],uploading=false;
function keyMemo(){return st.demo?cache+'.example':cache}
function readMemo(){
 try{const list=JSON.parse(localStorage.getItem(keyMemo())||'[]');st.history=Array.isArray(list)?list:[]}
 catch{st.history=[]}
}
function storeMemo(){
 try{localStorage.setItem(keyMemo(),JSON.stringify(st.history))}
 catch{st.msg='Memo stays in this session. Save a snapshot to keep it.'}
}
function fingerprint(){
 let text=JSON.stringify(views),h=0;
 for(let i=0;i<text.length;i++)h=(31*h+text.charCodeAt(i))|0;
 return h.toString(36);
}
const rows=(book,kind)=>book?.tables[kind]?.entries||[];
const find=(job,tag='')=>views.find(b=>b.job===job&&b.tag===tag);
const pick=(b,kind,attrs={})=>rows(b,kind).find(row=>Object.entries(attrs).every(([k,v])=>row[k]===v));
const strategy=(b,s)=>pick(b,'strategies',{s});
const valid=row=>row&&Number.isFinite(row.r);
const ok=row=>valid(row)&&row.n>=st.min;
const diff=(a,b)=>valid(a)&&valid(b)?a.r-b.r:null;
const evidence=r=>valid(r)?`<b>${pct(r.r)}</b> (n = ${fmt(r.n)})`:'unavailable';
const empty=msg=>`<div class="ss-empty">${esc(msg)}</div>`;
const headline=(eyebrow,h,sub='')=>`<div class="ss-eye">${esc(eyebrow)}</div><h3>${esc(h)}</h3>${sub?`<p>${esc(sub)}</p>`:''}`;
function heat(book,kind,row,base,context,baseTitle='reference'){
 if(!row)return '<td class="ss-na" title="No observed cell in the export">—</td>';
 let delta=diff(row,base),dMode=st.mode==='delta',vol=st.mode==='volume';
 let display=vol?fmt(row.n):dMode?pp(delta):pct(row.r);
 let side=vol?pct(row.r):'n = '+fmt(row.n);
 let thin=row.n<st.min||dMode&&base&&base.n<st.min;
 const fill=thin?'thin':dMode?(delta===null?'none':delta>.03?'high':delta<-.03?'neg':'low'):vol?(row.n>=500?'high':row.n>=100?'mid':'low'):(!valid(row)?'none':row.r>=.6?'high':row.r>=.5?'mid':row.r>=.4?'low':'faint');
 let id=cells.push({book,kind,row,base,context,baseTitle})-1;
 const hint=context+' · '+pct(row.r)+' · n = '+fmt(row.n)+(thin?' · Thin evidence':'')+' · Open evidence';
 return `<td><button class="ss-cell ss-${fill}" type="button" title="${esc(hint)}" aria-label="${esc(hint)}" data-ss-cell="${id}"><b>${display}</b><small>${side}${thin?' · Low':''}</small></button></td>`;
}
function table(headers,body){
 return `<div class="ss-table"><table><thead><tr>${headers.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
}
function leader(b,kind='strategies',o=''){
 const sorted=rows(b,kind).filter(x=>ok(x)&&(!o||o===x.o)).sort((a,b)=>b.r-a.r);
 if(!sorted.length)return 'No ranked cell';
 const top=sorted[0],near=sorted.filter(r=>top.r-r.r<=0.005);
 return near.map(x=>esc(label(x.s))+' '+pct(x.r)).join(' / ')+(near.length>1?' · close':'');
}
function jobPanel(all){
 const columns=['all',...jobs].filter(job=>find(job));
 const jobbook=find('all');
 const heading=columns.map(label);
 if(!columns.length)return empty('Add the overall, repair or replacement exports without a rapport filter for a job-type comparison.');
 const body=all.map(s=>{
   const base=strategy(jobbook,s);
   return `<tr><th scope="row">${esc(label(s))}</th>${columns.map(j=>heat(find(j),'strategies',strategy(find(j),s),base,label(s)+' · '+label(j),'all jobs for this strategy')).join('')}</tr>`;
 }).join('');
 return table(['Strategy',...heading],body)+
 `<div class="ss-leaders">${columns.map(j=>`<div><span>${esc(label(j))} · highest eligible</span>${leader(find(j))}</div>`).join('')}</div>
 <p class="ss-note">Differences compare the same strategy with all jobs. Overall and filtered calls may overlap. Rates within 0.5 points are labeled close. Select any cell for its interval and source.</p>`;
}
function rapportPanel(all){
 let tags=unique(views.map(b=>b.tag));
 if(!tags.length)return empty('Add linked Rapport Methods exports to compare individual methods.');
 let segments=[...groups,['Other tags',tags.filter(x=>!methods.includes(x))]];
 const columns=jobs.filter(x=>views.some(b=>b.job===x&&b.tag));
 if(views.some(b=>b.job==='all'&&b.tag))columns.unshift('all');
 const body=segments.filter(g=>g[1].length).map(([g,items])=>`<tr class="ss-band"><th colspan="${columns.length+1}">${g}</th></tr>`+items.map(tag=>`<tr><th scope="row">${esc(label(tag))}</th>${columns.map(j=>heat(find(j,tag),'strategies',strategy(find(j,tag),st.focus),strategy(find(j),st.focus),label(st.focus)+' · '+label(j)+' · '+label(tag),'all '+label(j)+' calls with this strategy')).join('')}</tr>`).join('')).join('');
 return select('focus','Compare strategy',options(all),st.focus)+table(['Rapport method',...columns.map(label)],body)+
 '<p class="ss-note">Differences compare each tag with that job type across all rapport. A call can carry more than one tag. Group rates need deduplicated calls.</p>';
}
function matched(b){
 let a=b?.tables.without,c=b?.tables.with||b?.tables.both||b?.tables.questions;
 return !!(a&&c&&a.scope===c.scope&&a.dates.length===2&&a.job===c.job&&a.tag===c.tag&&a.cond&&a.meta['model grouping filters']===c.meta['model grouping filters']&&/save the sale 1 is not/i.test(a.meta['additional conditions']||''));
}
function objectionPanel(book,all,obs){
 let without=pick(book,'without',{o:st.ob}),control=matched(book)?without:null;
 let compare='no listed strategy for this objection';
 const controls=`<div class="ss-line">${select('view','Call population',views.map((v,i)=>[i,label(v.job)+(v.tag?' · '+label(v.tag):'')]),views.indexOf(book))}${select('ob','Objection',options(obs),st.ob)}</div>`;
 if(!obs.length)return controls+empty('No objection rows in this population.');
 const qs=unique([...rows(book,'questions'),...rows(book,'both')].filter(r=>r.o===st.ob).map(r=>r.q));
 const cell=(kind,x,s)=>heat(book,kind,x,control,label(st.ob)+' · '+s,compare);
 let body=`<tr><th scope="row">Any question</th>${cell('without',without,'No listed strategy')}${all.map(s=>cell('with',pick(book,'with',{s,o:st.ob}),label(s))).join('')}</tr>`;
 body+=qs.map(q=>`<tr><th scope="row">${esc(label(q))}</th>${cell('questions',pick(book,'questions',{o:st.ob,q}),q+' · Any strategy')}${all.map(s=>cell('both',pick(book,'both',{o:st.ob,q,s}),q+' · '+label(s))).join('')}</tr>`).join('');
 return controls+`<p><b>${esc(label(st.ob))}</b> &nbsp; ${leader(book,'with',st.ob)}. Without a listed strategy, ${evidence(without)}.</p>`+
 table(['Clarifying question','Reference¹',...all.map(label)],body)+`<p class="ss-note">¹ The top reference is the no-strategy population. Each question’s reference column shows that question across all responses. ${control?'Every difference uses the top reference. The question rows are selected subsets, so differences are descriptive.':'No matching no-strategy population was verified. Differences are hidden.'}</p>`;
}

function jobLink(a,b){
 // Correlation of repair (1) vs replacement (0) with scheduled (1),
 // computed from category counts and rates. No individual outcomes inferred.
 if(!ok(a)||!ok(b))return null;
 const p=a.n/(a.n+b.n),s=p*a.r+(1-p)*b.r;
 return s>0&&s<1?(a.r-b.r)*Math.sqrt(p*(1-p)/(s*(1-s))):null;
}
function associationPanel(all){
 const body=all.map(s=>{
  const a=strategy(find('repair'),s),b=strategy(find('replacement'),s),r=jobLink(a,b);
  const value=r===null?'—':(r>0?'+':'')+r.toFixed(3);
  return `<tr><th>${esc(label(s))}</th><td>${evidence(a)}</td><td>${evidence(b)}</td><td>${pp(diff(a,b))}</td><td><b>${value}</b></td></tr>`;
 }).join('');
 return '<details class="ss-rel"><summary>How strongly is job type associated with scheduling?</summary>'+
 table(['Strategy','Repair','Replacement','Repair gap','Correlation'],body)+
 '<p class="ss-note">This is a binary correlation estimated from reported volumes and scheduling rates. Positive means a higher rate for repairs. It assumes each record belongs to one job type. Overall rows, other job types and rapport subsets are excluded. A dash means the volume threshold or variation requirement was not met. Job mix and customer selection can explain the gap.</p></details>';
}
function objectionLeaders(book,obs){
 const comparable=matched(book);
 const scores=obs.map(o=>{
   const choices=rows(book,'with').filter(r=>r.o===o&&r.s&&ok(r)).sort((a,b)=>b.r-a.r||b.n-a.n);
   const best=choices[0],second=choices[1],ref=pick(book,'without',{o});
   const gap=comparable&&ok(ref)&&best?diff(best,ref):null;
   return {o,best,second,ref,gap,count:choices.length};
 }).sort((a,b)=>(b.best?.n||0)-(a.best?.n||0));
 if(!scores.length)return '';
 const review=scores.map(x=>{
  const {o,best,second,ref,gap,count}=x;
  const compare=Number.isFinite(gap)?pp(gap):'—';
  const tag=!best?'Below minimum':!second?'One option':best.r-second.r<.005?'Close rates':'Compare '+count;
  return `<tr><th>${button('studyObjection',label(o),'data-ob="'+esc(o)+'" class="ss-ob-link"')}</th><td>${best?esc(label(best.s)):'—'}</td>${heat(book,'with',best,comparable?ref:null,label(o)+' · '+(best?label(best.s):'Unavailable'),'no listed strategy')}<td>${second?esc(label(second.s))+' · '+pct(second.r):'—'}</td><td>${evidence(ref)}</td><td>${compare}</td><td>${tag}</td></tr>`;
 }).join('');
 return '<section class="ss-card ss-summary">'+headline('03   /   Objection review','Which responses are worth reviewing?')+
  '<p class="ss-note">'+esc(label(book.job)+(book.tag?' · '+label(book.tag):''))+' · Select an objection to review the questions behind it. Highest observed rates use at least '+fmt(st.min)+' records. A single eligible strategy gives no head-to-head comparison.</p>'+
  table(['Objection','Highest rate','Evidence','Next eligible','No listed strategy','Gap','Coverage'],review)+
  '<p class="ss-note">Gaps require matching filters and enough volume for the reference. Responses may overlap and selection varies by caller.</p></section>';
}
function memoBody(book){
 const a=strategy(find('repair'),st.focus),b=strategy(find('replacement'),st.focus);
 const without=pick(book,'without',{o:st.ob}),withS=pick(book,'with',{o:st.ob,s:st.focus});
 const gap=diff(a,b),r=jobLink(a,b),current=strategy(find('all'),st.focus)||strategy(book,st.focus);
 const head=Number.isFinite(gap)?label(st.focus)+' · '+pp(gap)+' on repairs vs. replacements':label(st.focus)+' · '+(current?pct(current.r)+' scheduled':'review by segment');
 const stat=(name,x,job)=>{
  if(!valid(x))return '';
  const source=find(job);
  const attr=source?' data-ss-cell="'+(cells.push({book:source,kind:'strategies',row:x,base:null,context:label(st.focus)+' · '+name})-1)+'"':'';
  return `<button type="button" ${attr} class="ss-fact"><span>${esc(name)}</span><b>${pct(x.r)}</b><small>${fmt(x.n)} records${ok(x)?'':' · low volume'}</small><i><em style="width:${100*x.r}%"></em></i></button>`;
 };
 const facts=stat('All jobs',strategy(find('all'),st.focus),'all')+stat('Repairs',a,'repair')+stat('Replacements',b,'replacement');
 const segment=jobs.map(job=>{
  const data=methods.map(tag=>({tag,row:strategy(find(job,tag),st.focus)})).filter(v=>ok(v.row)).sort((a,b)=>b.row.r-a.row.r);
  const first=data[0],last=data.at(-1);
  if(data.length<2)return '';
  return `<b>${esc(label(job))} rapport.</b> ${esc(label(first.tag))} had ${evidence(first.row)} scheduled versus ${evidence(last.row)} for ${esc(label(last.tag))}.${data.length<methods.length?' Only '+data.length+' tags cleared the volume minimum.':''}`;
 }).filter(Boolean);
 const objection=ok(withS)&&ok(without)&&matched(book)?`<p><b>${esc(label(st.ob))} · ${esc(label(book.job)+(book.tag?' · '+label(book.tag):''))}.</b> With this strategy, ${evidence(withS)} scheduled vs. ${evidence(without)} with no listed strategy, a difference of ${pp(diff(withS,without))}.</p>`:'';
 const assoc=Number.isFinite(r)?'Job type and scheduling have a correlation of '+(r>0?'+':'')+r.toFixed(3)+' in these two groups. Compare similar jobs before drawing conclusions.':'Review similar job types and check volumes before drawing conclusions.';
 return `<div class="ss-feature">${headline('Coaching memo  /  AIS Scheduled',head)}<div class="ss-facts">${facts}</div><div class="ss-body"><div>${objection}<p>${esc(assoc)}</p></div><div>${segment.length?'<p>'+segment.join('</p><p>')+'</p><p>Tags can overlap. Check comparable calls and objections.</p>':'<p>Add linked rapport exports or check the volume minimum to compare rapport methods.</p>'}</div></div><div class="ss-line">${button('edit','Write a note')}${button('print','Print memo')}</div></div>`;
}
function revisions(){
 const history=st.history.filter(x=>x.scope===st.scope);
 let r=history[0];
 const entry=x=>`<div class="ss-revision"><strong>${esc(x.author||'Coaching team')}</strong> · ${esc(x.date)}${x.fp!==fingerprint()?' · Evidence changed, review note':''}<p>${esc(x.text)}</p></div>`;
 return `<div id="ss-notes">${r?entry(r):''}${history.length>1?`<details><summary>Earlier notes (${history.length-1})</summary>${history.slice(1).map(entry).join('')}</details>`:''}<div class="ss-edit" ${st.editor?'':'hidden'}><label>Author<input type="text" data-ss-author maxlength="100" value="${esc(st.draftAuthor??r?.author??'')}"></label><label>Coaching interpretation<textarea data-ss-note rows="5" maxlength="8000" placeholder="What did you hear? Which calls should the team review next?">${esc(st.draftNote??r?.text??'')}</textarea></label><div class="ss-line">${button('save','Save revision', 'class="ss-primary"')}${button('cancel','Cancel')}</div></div></div>`;
}
function seasonal(){
 let periods=st.books.filter(x=>x.job===st.filter&&x.tag===st.tag&&x.common===views[0].common&&x.cond===views[0].cond&&x.dates.length===2).map(x=>({b:x,row:strategy(x,st.focus),n:x.tables.strategies?.meta.total})).filter(x=>valid(x.row)&&x.n>=x.row.n&&x.n>0).sort((x,y)=>x.b.dates[1].localeCompare(y.b.dates[1]));
 let chosen=[];
 for(const p of periods)if(!chosen.length||chosen.at(-1).b.dates[1]<=p.b.dates[0])chosen.push(p);
 function corr(x,y){
   const avg=a=>a.reduce((v,k)=>v+k,0)/a.length;
   let a=avg(x),b=avg(y),xx=0,yy=0,xy=0;
   for(let i=0;i<x.length;i++){xx+=(x[i]-a)**2;yy+=(y[i]-b)**2;xy+=(x[i]-a)*(y[i]-b)}
   return xx&&yy?xy/Math.sqrt(xx*yy):null;
 }
 let r=chosen.length>=3?corr(chosen.map(x=>x.row.n/x.n),chosen.map(x=>x.row.r)):null;
 return `<details><summary>Strategy frequency and scheduling over time · ${chosen.length} periods</summary>
 <p>${esc(label(st.focus))} · ${esc(label(st.filter)+(st.tag?' · '+label(st.tag):''))}. ${r!==null?'Pearson r = '+r.toFixed(2)+(chosen.length<12?' · exploratory.':' · descriptive only.'):'At least three non-overlapping periods with variable usage and rates are needed.'}</p>
 ${chosen.length?table(['Period','Strategy volume / table N','AIS Scheduled'],chosen.map(p=>`<tr><th>${esc(p.b.period)}</th><td>${pct(p.row.n/p.n)} · ${fmt(p.row.n)} / ${fmt(p.n)}</td><td>${pct(p.row.r)}</td></tr>`).join('')):''}
 <p class="ss-note">The frequency measure uses the reported Save the Sale table N, which may count overlapping tags. It measures use within that export. Periods with conflicting filters, missing totals or overlapping windows are skipped. This association cannot show cause.</p></details>`;
}
function sourcePanel(b){
 let base=rows(b,'baseline').map(x=>esc(x.item)+' · '+evidence(x)).join(' / ');
 const context=['jobs','rapport'].map(k=>rows(b,k).map(x=>esc(x.item)+' '+fmt(x.n)).join(' · ')).filter(Boolean).join('<br>');
 return `<details><summary>Source conditions and baseline</summary><p>${esc(b.file)}</p>${base?'<p><b>Baseline</b> '+base+'<br>Pricing eligibility can differ. No adjustment is made against this baseline.</p>':''}<p>${context}</p>${table(['Sheet','Rows','Population'],Object.values(b.tables).map(t=>`<tr><th>${esc(t.name)}</th><td>${t.entries.length}</td><td>${esc([t.meta['additional conditions'],t.meta['linked filters'],t.meta['model grouping filters']].filter(Boolean).join(' · ')||'Volume context')}</td></tr>`).join(''))}</details>`;
}
function sourceDialog(cell){
 const {book,kind,row,context,base,baseTitle}=cell;
 const t=book.tables[kind],d=diff(row,base),desc=`${context}. ${pct(row.r)} scheduled (n = ${fmt(row.n)}).${d===null?'':' '+pp(d)+' vs. '+baseTitle+'.'} ${book.file}, ${t.name}, row ${row.line}.`;
 let dialog=document.createElement('dialog');
 dialog.className='ss-dialog';
 dialog.innerHTML=`<form method="dialog"><button type="submit" class="ss-close">Close</button></form><div class="ss-eye">AIS Scheduled · Evidence</div><h3>${esc(context)}</h3>
 <strong>${pct(row.r)} · n = ${fmt(row.n)}</strong>
 <p>Approximate 95% Wilson interval, assuming independent outcomes<br>${interval(row)}</p>
 ${d!==null?`<p>${pp(d)} vs. ${esc(baseTitle)} · ${evidence(base)}</p>`:''}
 <p>${ok(row)?'Meets the selected volume minimum.':'Thin evidence. Excluded from rankings.'}</p>
 <p>${esc(book.file)}<br>${esc(t.name)} · Row ${row.line}</p>
 <div class="ss-note">${Object.entries(t.meta).map(([k,v])=>'<p><b>'+esc(label(k))+'</b><br>'+esc(v)+'</p>').join('')}</div>
 <button type="button" class="ss-primary">Pin to memo draft</button>`;
 document.body.append(dialog);
 dialog.addEventListener('close',()=>dialog.remove());
 dialog.querySelector('.ss-primary').onclick=()=>{
   dialog.close();editNote(desc);
 };
 dialog.showModal();
}
function editNote(line){
 st.editor=true;
 let wrap=host.querySelector('.ss-edit'),note=wrap.querySelector('textarea');
 wrap.hidden=false;
 if(line)note.value=(note.value.trim()+' \n'+line).trim();
 st.draftNote=note.value;note.focus();
}

function render(){
 if(!host)return;
 cells=[];
 scopes=unique(st.books.map(b=>b.scope));
 if(!scopes.includes(st.scope))st.scope=scopes.at(-1)||'';
 views=st.books.filter(b=>b.scope===st.scope);
 const opening=`<div class="ss-main">
 <div class="ss-top"><div><div class="ss-eye">Coaching insights</div><h2>Most Successful Strategies</h2></div>
 <div class="ss-line"><input type="file" data-ss-files multiple accept=".xlsx,.xls,.json" hidden>${button('import','Import workbooks','class="ss-primary"')}${views.length?button('snapshot','Save snapshot')+button('clear','Clear view'):''}</div></div>
 <div class="ss-msg" role="status">${esc(st.msg)}</div>`;
 if(!views.length){
   host.innerHTML=opening+`<div class="ss-card ss-drop">${headline('Get started','Drop Save the Sale exports here','Select the entire batch together, including overall, repair, replacement and rapport views. You can also open a saved strategy snapshot.') }${button('import','Choose files','class="ss-primary"')}</div></div>`;
   return;
 }
 const b=find(st.filter,st.tag)||find('all')||views[0];
 st.filter=b.job;st.tag=b.tag;
 const all=unique(views.flatMap(x=>['strategies','with','both'].flatMap(k=>rows(x,k).map(r=>r.s))));
 const obs=unique(['with','without','questions','both'].flatMap(k=>rows(b,k).map(r=>r.o)));
 if(!all.includes(st.focus))st.focus=all[0]||'';
 if(!obs.includes(st.ob))st.ob=obs[0]||'';
 let controls=`<div class="ss-controls ss-line">${select('scope','Period and scope',scopes.map((s,i)=>[i,st.books.find(b=>b.scope===s).period+(scopes.length>1?' · '+(i+1):'')]),scopes.indexOf(st.scope))}${select('mode','Cell display',[['rate','AIS Scheduled'],['delta','Difference (pp)'],['volume','Volume']],st.mode)}
 <label>Min. volume<input type="number" data-ss-choose="min" value="${st.min}" min="1" max="10000000"></label>
 <div class="ss-count">${st.demo?'Private example · ':''}${views.length} views · ${views.reduce((n,b)=>n+Object.keys(b.tables).length,0)} sheets</div></div>`;
 host.innerHTML=opening+controls+
 `<div class="ss-card ss-memo">${memoBody(b)}${revisions()}</div>
 <div class="ss-hint">AIS Scheduled measures scheduling within these exported calls. Rates are descriptive. <span>▧ Low = below minimum · — = unavailable · pp = percentage points</span></div>
 <div class="ss-grid"><section class="ss-card">${headline('01   /   Job type','Which strategies stand out?')}${jobPanel(all)}${associationPanel(all)}</section><section class="ss-card">${headline('02   /   Rapport','How does the conversation differ?')}${rapportPanel(all)}</section></div>
 ${objectionLeaders(b,obs)}
 <section class="ss-card" id="ss-objection">${headline('04   /   Objections','Which response fits the objection?')}${objectionPanel(b,all,obs)}${seasonal()}${sourcePanel(b)}</section>
 <p class="ss-note">Raw workbooks stay on this device. To retain the imported views after closing the app, save a snapshot. Written revisions are stored locally when browser storage is available.</p></div>`;
}
function exportSnapshot(){
 let a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify({version:1,books:st.books,history:st.history,demo:st.demo})],{type:'application/json'}));
 a.href=url;a.download='Signal-Strategies-'+new Date().toISOString().slice(0,10)+'.json';a.click();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function checkBooks(data,notes=[]){
 if(!data||data.version!==1||!Array.isArray(data.books)||!data.books.length)throw Error('Unrecognized strategy snapshot.');
 const books=[],validKinds=new Set(['both','questions','with','without','strategies','baseline','jobs','rapport']);
 let bad=0,tablesSkipped=0,skipped=0;
 for(const b of data.books){
  if(!b||typeof b.file!=='string'||typeof b.scope!=='string'||!b.scope||typeof b.tag!=='string'||typeof b.job!=='string'||!b.tables){bad++;continue}
  const tables={};
  for(const [kind,t] of Object.entries(b.tables)){
   if(!validKinds.has(kind)||!Array.isArray(t?.entries)){tablesSkipped++;continue}
   const entries=t.entries.filter(x=>x&&Number.isFinite(x.n)&&x.n>=0&&(x.r===null||Number.isFinite(x.r)&&x.r>=0&&x.r<=1)&&[x.o,x.s,x.q].every(v=>typeof v==='string'));
   skipped+=t.entries.length-entries.length;
   if(!entries.length){tablesSkipped++;continue}
   tables[kind]={...t,meta:t.meta||{},dates:Array.isArray(t.dates)?t.dates:[],entries};
  }
  if(!Object.keys(tables).some(k=>['both','questions','with','without','strategies'].includes(k))){bad++;continue}
  books.push({...b,tables,id:JSON.stringify([b.scope,b.job,b.tag]),dates:Array.isArray(b.dates)?b.dates:[],omitted:Array.isArray(b.omitted)?b.omitted:[]});
 }
 if(bad||tablesSkipped||skipped)notes.push('Snapshot skipped '+bad+' views, '+tablesSkipped+' tables and '+skipped+' unusable rows.');
 if(!books.length)throw Error('No readable strategy views in the snapshot. The current set is unchanged.');
 return books;
}
async function upload(list){
 if(uploading||!list.length)return;
 uploading=true;
 let errors=[],added=0,unchanged=0,replaced=0,changed=null;
 let items=[],snapshot=null;
 try{
   for(let f of list){
     const msg=host.querySelector('.ss-msg');if(msg)msg.textContent='Reading '+f.name+'…';
     try{
       if(/\.json$/i.test(f.name)){
         const data=JSON.parse(await f.text());
         for(const b of checkBooks(data,errors))items.push(b);
         if(list.length===1)snapshot=data;
         else if(data.history?.length)errors.push('Only views were combined. To restore memo history, open a snapshot separately.');
       }else{
         let book=XLSX.read(await f.arrayBuffer(),{type:'array'});
         let b=parseBook(book,f.name);
         if(b.omitted.length)errors.push(f.name+' · skipped sheets · '+b.omitted.join(', '));
         items.push(b);
       }
     }catch(e){errors.push(f.name+' · '+e.message)}
     await new Promise(resolve=>setTimeout(resolve,0));
   }
   if(items.length){
     if(snapshot||st.demo){
       if(st.books.length&&!confirm('Switch to the selected data? Your current views will be closed. Save a snapshot first if needed.'))return;
       st.books=[];st.demo=!!snapshot?.demo;
       readMemo();
       if(Array.isArray(snapshot?.history)){
         let known=new Set(st.history.map(x=>JSON.stringify(x)));
         st.history=[...snapshot.history.filter(x=>x&&typeof x.text==='string'&&!known.has(JSON.stringify(x))),...st.history];
         storeMemo();
       }
     }
     const map=new Map(st.books.map(b=>[b.id,b]));
     for(let b of items){
       let prior=map.get(b.id);
       if(prior){
         if(JSON.stringify(prior.tables)===JSON.stringify(b.tables)){unchanged++;continue}
         if(!confirm('Same period and filters, different figures. Replace '+prior.file+' with '+b.file+'?')){unchanged++;continue}
         replaced++;
       }else added++;
       changed=b.scope;map.set(b.id,b);
     }
     st.books=[...map.values()];
     if(changed&&changed!==st.scope){st.scope=changed;st.editor=false;st.draftNote=undefined}
   }
   st.msg=(items.length?`${added} views added · ${unchanged} unchanged · ${replaced} replaced. `:'')+errors.join(' / ');
 }finally{uploading=false;render()}
}
function mount(root){
 host=root;
 if(!st.demo)readMemo();
 render();
 host.onclick=e=>{
   let btn=e.target.closest('[data-ss-act],[data-ss-cell]');if(!btn)return;
   if(btn.hasAttribute('data-ss-cell'))return sourceDialog(cells[Number(btn.dataset.ssCell)]);
   const action=btn.dataset.ssAct;
   if(action==='studyObjection'){st.ob=btn.dataset.ob;render();host.querySelector('#ss-objection')?.scrollIntoView({block:'start'});return}
   if(action==='import')return host.querySelector('[data-ss-files]').click();
   if(action==='snapshot')return exportSnapshot();
   if(action==='print')return window.print();
   if(action==='clear'){
     if(!confirm('Close the imported strategy views? Saved notes remain on this device.'))return;
     st.books=[];st.demo=false;st.msg='';readMemo();
   }
   if(action==='edit')return editNote();
   if(action==='save'){
     let author=host.querySelector('[data-ss-author]').value.trim(),text=host.querySelector('[data-ss-note]').value.trim();
     if(!text)return host.querySelector('[data-ss-note]').focus();
     st.history.unshift({text,author,date:date(),scope:st.scope,fp:fingerprint()});storeMemo();
   }
   st.draftNote=undefined;st.draftAuthor=undefined;st.editor=false;render();
 };
 host.oninput=e=>{
   if(e.target.hasAttribute('data-ss-note'))st.draftNote=e.target.value;
   if(e.target.hasAttribute('data-ss-author'))st.draftAuthor=e.target.value;
 };
 host.onchange=e=>{
   if(e.target.hasAttribute('data-ss-files'))return upload(Array.from(e.target.files));
   const field=e.target.dataset.ssChoose,value=e.target.value;
   if(!field)return;
   if(field==='scope'){st.scope=scopes[+value];st.editor=false;st.draftNote=undefined}
   else if(field==='view'){st.filter=views[+value].job;st.tag=views[+value].tag}
   else if(field==='min')st.min=Math.max(1,Math.min(1e7,Math.round(Number(value)||1)));
   else if(['focus','mode','ob'].includes(field))st[field]=value;
   render();
 };
 host.ondragover=e=>{e.preventDefault()};
 host.ondrop=e=>{e.preventDefault();e.stopPropagation();upload(Array.from(e.dataTransfer.files))};
}
window.SignalStrategy={mount,loadDemo(data){
 const books=checkBooks(data);
 st.demo=true;st.books=books;st.scope='';st.msg='';st.editor=false;st.draftNote=undefined;st.draftAuthor=undefined;readMemo();render();
}};
})();

