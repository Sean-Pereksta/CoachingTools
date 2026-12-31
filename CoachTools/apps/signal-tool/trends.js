/* Weekly workbook reader, seasonal views and cross-metric research. No remote dependencies. */
(() => {
'use strict';
const day=86400000, iso=t=>new Date(Math.round(t)*day).toISOString().slice(0,10), toDay=s=>Math.floor(Date.parse(s+'T00:00:00Z')/day), finite=Number.isFinite, uniq=a=>[...new Set(a)], by=(fn,a)=>a.slice().sort((x,y)=>fn(x)-fn(y)), clean=a=>a.filter(finite), avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
function quant(a,q=.5){if(!a.length)return null;let b=by(x=>x,a),i=q*(b.length-1),j=Math.floor(i);return b[j]+(b[Math.ceil(i)]-b[j])*(i-j)}
function esc(v){return String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}
const fmt=(x,u='',delta=false)=>!finite(x)?'—':(delta&&x>0?'+':'')+(u==='$'?'$':'')+(x*(u==='%'?100:1)).toLocaleString('en-US',{maximumFractionDigits:2})+(u==='%'?(delta?' pp':'%'):'');
const dateLabel=t=>new Date(t*day).toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric'});
const {parseDay,num}=SignalCalendar.calendarEngine();
const stores=new Map(),blank=()=>({active:'',from:'',to:'',metric:'',window:4,band:1,eventList:[],mode:'weekly',compare:'',query:'',tolerance:0,incl:false,exclude:[],target:'*',lag:0,method:'Pearson',min:0,sort:'strength',pin:'',omit:[],group:'',branch:'',filter:'',baseline:null,control:''});
let state=blank(),pending=[],host,view,persistKey='signal.research.views.1';
function setData(id,data){
 if(!Array.isArray(data?.rows)||!data.rows.length){stores.delete(id);return}
 let label=data.labelKey||(id==='periods'?'date':''),weekly=!label,columns=data.columns||uniq(data.rows.flatMap(row=>Object.keys(row))).filter(k=>!['date','partial',label].includes(k)&&data.rows.some(r=>finite(r[k])));
 let rows=data.rows.map((r,i)=>({t:weekly?parseDay(r.date):i,label:String(weekly?r.date:r[label]??i+1),v:columns.map(c=>num(r[c])),partial:!!r.partial})).filter(r=>finite(r.t));
 if(!rows.length||!columns.length){stores.delete(id);return}
 stores.set(id,{id,name:data.name||id,weekly,rows:by(r=>r.t,rows),fields:columns.map(k=>({name:k,u:data.units?.[k]||'',g:data.categories?.[k]||'Metrics'})),notes:[...(Array.isArray(data.notes)?data.notes:data.notes?[data.notes]:[]),...(id==='periods'?['One observation per snapshot. Overlapping periods can inflate apparent connections.']:[])],sources:[]});
}
function headerFingerprint(row){
 let key=Array.from(row||[],v=>String(v??'').trim().toLowerCase()).join('|'),h=17;
 for(let i=0;i<key.length;i++)h=Math.imul(h,31)+key.charCodeAt(i)|0;
 return 'signal.weekly.header.'+key.length+'-'+h
}
const btn=(s,k,v='',cls='')=>'<button type="button" class="'+cls+'" data-act="'+k+'" data-val="'+esc(v)+'">'+esc(s)+'</button>',
 sel=(items,key,val,label='')=>'<label>'+esc(label)+'<select data-key="'+key+'">'+items.map(x=>{let [a,b]=Array.isArray(x)?x:[x,x];return '<option value="'+esc(a)+'" '+(String(a)===String(val)?'selected':'')+'>'+esc(b)+'</option>'}).join('')+'</select></label>',
 input=(key,v,type,label,extra='')=>'<label>'+esc(label)+'<input data-key="'+key+'" type="'+type+'" value="'+esc(v)+'" '+extra+'></label>',
 tab=(heads,rows)=>'<div class="st-over"><table><thead><tr>'+heads.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>',
 card=(name,b)=>'<section class="st-card"><h3>'+esc(name)+'</h3>'+b+'</section>',
 flex=s=>'<div class="st-flex">'+s+'</div>',note=s=>'<div class="st-note">'+esc(s)+'</div>';
const reductions=[['unique','Keep unique'],['average','Mean'],['sum','Sum'],['last','Last value'],['weighted','Weighted mean'],['skip','Skip']];
function mapping(){
 const formats=p=>p.header.map((x,j)=>[j,(j+1)+' · '+(x||'Blank')]);
 const dayNames=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
 function review(p,i){
   const cols=formats(p);
   let text=flex('<label><input type="checkbox" data-key="use'+i+'" '+(p.enabled?'checked':'')+'>'+esc(p.sheet)+'</label>'+
     input('head'+i,p.h+1,'number','Header row','min="1" max="'+p.total+'"')+
     sel([['rows','Dates down rows'],['wide','Dates across columns'],['long','Metric and value columns']],'layout'+i,p.layout,'Layout')+
     sel(cols,'date'+i,p.c,p.layout==='wide'?'Metric name':'Date field'));
   if(!p.enabled)return '<section class="st-map">'+text+'</section>';
   if(p.layout==='long')text+=flex(sel(cols,'pivot'+i,p.pivot,'Metric name')+sel(cols,'value'+i,p.value,'Value'));
   text+=flex(sel([['auto','Detect automatically'],['weeks','Weekly'],['daily','Dated rows']],'mode'+i,p.mode,'Calendar')+
     (p.daily?sel(dayNames.map((n,x)=>[x,n]),'start'+i,p.start,'Week starts'):sel([[0,'Starts'],[1,'Ends']],'end'+i,+p.end,'Week'))+
     sel([['auto','By measure'],['sum','Sum'],['average','Mean'],['last','Last value'],['unique','Keep unique']],'reduce'+i,p.reduce,'Combine rows by')+
     '<span class="st-info">'+p.count.toLocaleString()+' rows · '+p.fields.length+' measures · '+esc(p.calendar||'Check dates')+' start</span>');
   text+=note((p.restored?'Saved mapping · ':'')+(p.count?p.from+' through '+p.to:'Check the date column')+
     (p.estimated?' · '+p.estimated.toLocaleString()+' repeated date values':'')+(p.dropped?' · '+p.dropped+' undated rows skipped':''));
   if(p.fields.length){
    const methods=reductions.filter(([k])=>k!=='weighted'||p.layout==='rows');
    const included=p.fields.filter(f=>f.aggregation!=='skip').length;
    text+='<details class="st-more" '+(p.expanded??(p.fields.length<12||p.estimated>0&&p.fields.length<25)?'open':'')+' data-sheet="'+i+'"><summary>Measures and units · '+included+' included</summary>'+
     tab(['Measure','Sample','Read as','Weekly summary','Weight'],p.fields.map(f=>[
       esc(f.name),fmt(f.sample),
       sel([['','Number'],['%','Rate (0–1)'],['pct','Percent (0–100)'],['$','Currency']],'unit'+i+'_'+f.j,f.u,'Unit'),
       sel(methods,'aggregation'+i+'_'+f.j,f.aggregation,'Combine'),
       f.aggregation==='weighted'?sel([['','Choose volume'],...cols.filter(([j])=>j!==f.j&&p.candidates.includes(j))],'weight'+i+'_'+f.j,f.weight,'Weight by'):'—'
     ]))+note('Sum counts. Use a mean for equal-weight observations or a weighted mean with the volume behind each rate. Keep unique skips a week if values conflict.')+'</details>';
   }else text+=note('No numeric measures detected. Review the header row, date and layout.');
   return '<section class="st-map">'+text+'</section>';
 }
 return card('Review the detected sheets',note('Check the dates, units and weekly summaries. You can change the row number and skip sheets or individual measures.')+
  pending.map(review).join('')+flex(btn('Analyze selected sheets','confirm','','st-primary')+btn('Save format locally','saveFormat')+btn('Cancel','cancel')));
}
function line(pts,u,wide=false,events=[],span=null,col='#155edf'){
 if(!pts.length)return note('No usable measurements');
 const a=pts.map(p=>p.x),lo=Math.min(...a),hi=Math.max(...a),t0=span?.[0]??pts[0].t,t1=span?.[1]??pts.at(-1).t;
 const w=wide?800:132,h=wide?205:38,m=wide?76:4,base=wide?166:34;
 const X=t=>+(m+(w-m-22)*(t-t0)/(t1-t0||1)).toFixed(2),Y=x=>+(base-(base-(wide?16:4))*(hi===lo?.5:(x-lo)/(hi-lo))).toFixed(2);
 const ranges=hi===lo?[hi]:[lo,(hi+lo)/2,hi],ticks=t0===t1?[0]:[0,.25,.5,.75,1];
 const dates=new Map();
 for(const e of events)if(e.t>=t0&&e.t<=t1)dates.set(e.t,[...(dates.get(e.t)||[]),e.name]);
 const data=wide||pts.length<=90?pts:pts.filter((p,i)=>!(i%Math.ceil(pts.length/90))||i===pts.length-1);
 const path=data.map((p,i)=>(!i||p.t-data[i-1].t>(wide||pts.length<=90?7:7*Math.ceil(pts.length/90))?'M':'L')+X(p.t)+' '+Y(p.x)).join(' ');
 const layers=wide?ranges.map(x=>'<path d="M'+m+' '+Y(x)+' H782" stroke="#dde5f2"/><text x="3" y="'+(Y(x)+4)+'">'+fmt(x,u)+'</text>').join('')+
   ticks.map(q=>'<text x="'+X(t0+q*(t1-t0))+'" y="193" text-anchor="'+(q===1?'end':'middle')+'">'+(t1-t0>365?iso(t0+q*(t1-t0)).slice(0,7):dateLabel(Math.round(t0+q*(t1-t0))))+'</text>').join('')+
   [...dates].map(([t,names])=>'<path d="M'+X(t)+' 9V170" stroke="#efab35" opacity=".48" stroke-width="2" stroke-dasharray="5 5"><title>'+esc(names.join(' · '))+'</title></path>').join(''):'';
 const dots=wide?data.map((p,i)=>'<circle fill="'+col+'" stroke="white" stroke-width="1.2" r="'+(i===data.length-1?5:pts.length>180?1.8:3.6)+'" cx="'+X(p.t)+'" cy="'+Y(p.x)+'"><title>'+esc(p.label)+' · '+fmt(p.x,u)+(dates.has(p.t)?' · '+esc(dates.get(p.t).join(' / ')):'')+'</title></circle>').join(''):'';
 return '<svg class="'+(wide?'st-wide':'st-mini')+'" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="From '+fmt(a[0],u)+' to '+fmt(a.at(-1),u)+'">'+layers+
   '<path d="'+path+'" stroke="'+col+'" fill="none" stroke-width="'+(wide?2.7:2)+'" stroke-linejoin="round" stroke-linecap="round"/>'+dots+'</svg>';
}
function series(rows,i){return rows.filter(r=>finite(r.v[i])).map(r=>({t:r.t,x:r.v[i],label:r.label}))}
function fit(x,y){
 if(x.length<2)return {};
 let mx=avg(x),my=avg(y),s=0,a=0,b=0;
 for(let i=0;i<x.length;i++){let dx=x[i]-mx,dy=y[i]-my;s+=dx*dy;a+=dx*dx;b+=dy*dy}
 return {r:a&&b?Math.max(-1,Math.min(1,s/Math.sqrt(a*b))):null,slope:a?s/a:null,mx,my}
}
function summarize(pts,n,end,tol=0){
 let vals=pts.map(p=>p.x),a=pts.slice(-2*n,-n),b=pts.slice(-n);
 const enough=pts.length>=2*n&&a[0].t===end-(2*n-1)*7&&b.at(-1).t===end;
 let first=enough?avg(a.map(p=>p.x)):null,last=enough?avg(b.map(p=>p.x)):null,
 bestUp=null,bestDown=null,current=null,changes=[],rev=0,neighbors=0,past=0;
 for(let i=1;i<pts.length;i++){
  let p=pts[i-1],q=pts[i],dx=q.x-p.x,dir=Math.abs(dx)<=tol?0:Math.sign(dx);
  if(q.t-p.t!==7){current=null;past=0;continue}
  changes.push(Math.abs(dx));
  if(past&&dir){neighbors++;if(past!==dir)rev++}past=dir;
  if(!dir){current=null;continue}
  current={start:current?.dir===dir?current.start:p,end:q,dir,n:(current?.dir===dir?current.n:0)+1};
  if(dir>0&&current.n>(bestUp?.n||0))bestUp=current;
  if(dir<0&&current.n>(bestDown?.n||0))bestDown=current;
 }
 const med=quant(vals.map(Math.abs)),slope=enough?fit(b.map(p=>p.t/7),b.map(p=>p.x)).slope:null;
 return {pts,first,last,delta:enough?last-first:null,slope,bestUp,bestDown,current:pts.at(-1)?.t===end?current:null,typ:quant(changes),rel:med&&changes.length?quant(changes)/med:null,rev:neighbors?rev/neighbors:null}
}
function holidays(start,end){
 let out=[],add=(name,d)=>{if(d>=start&&d<=end+6)out.push({t:start+7*Math.floor((d-start)/7),date:iso(d),name})};
 for(let y=+iso(start).slice(0,4);y<=+iso(end+6).slice(0,4);y++){
  let D=(m,d)=>Date.UTC(y,m-1,d)/day,nth=(m,k,i)=>D(m,1)+(k-new Date(D(m,1)*day).getUTCDay()+7)%7+(i-1)*7;
  for(let [s,m,d] of [['New Year',1,1],['Juneteenth',6,19],['Independence Day',7,4],['Veterans Day',11,11],['Christmas',12,25]]){
   let t=D(m,d),weekday=new Date(t*day).getUTCDay();add(s,t);if([0,6].includes(weekday))add(s+' observed',t+(weekday===6?-1:1))
  }
  for(let [s,t] of [['MLK Day',nth(1,1,3)],['Presidents Day',nth(2,1,3)],['Memorial Day',nth(6,1,1)-7],['Labor Day',nth(9,1,1)],['Columbus Day',nth(10,1,2)],['Thanksgiving',nth(11,4,4)],['Black Friday',nth(11,4,4)+1]])add(s,t);
  let a=y%19,b=Math.floor(y/100),c=y%100,h=(19*a+b-Math.floor(b/4)-Math.floor((b-Math.floor((b+8)/25)+1)/3)+15)%30,l=(32+2*(b%4)+2*Math.floor(c/4)-h-c%4)%7,e=h+l-7*Math.floor((a+11*h+22*l)/451)+114;
  add('Easter',D(Math.floor(e/31),1+e%31))
 }
 for(let e of state.eventList)add(e.name,e.t);return by(e=>e.t,out)
}

function hStats(pts,events,n,tol=0){
 let map=new Map(pts.map(p=>[p.t,p.x]));
 return events.map(e=>{
  function around(dir){let a=clean(Array.from({length:n},(_,i)=>map.get(e.t+dir*7*(i+1))));return a.length===n?avg(a):null}
  let pre=around(-1),post=around(1),during=map.get(e.t),diff=finite(pre)&&finite(during)?during-pre:null,remain=finite(pre)&&finite(post)?post-pre:null,
  status=!finite(diff)?'Incomplete':!finite(post)?'Follow-up pending':Math.abs(remain)<=tol?'Back to baseline':Math.abs(diff)<=tol?'Shifted after':Math.sign(diff)!==Math.sign(remain)?'Crossed baseline':Math.abs(remain)<Math.abs(diff)?'Moving back':remain<0?'Stayed lower':'Stayed higher';
  return {...e,pre,during,post,diff,remain,status}
 })
}
function holidayPanel(pts,u,events,info,tol){
 let a=hStats(pts,events,state.band,tol),names=uniq(a.map(e=>e.name)),b=by(e=>-Math.abs(e.diff),a.filter(e=>finite(e.diff)))[0],
 repeated=names.map(name=>[name,a.filter(e=>e.name===name&&finite(e.diff)&&finite(e.post))]).filter(([,g])=>g.length>1);
 return card('Holiday and event windows',
 flex(sel([1,2,3,4],'band',state.band,'Weeks either side')+sel([['','All holidays'],...state.holidayNames],'holiday',state.holiday||'','Event')+btn('Add local event','event')+(state.eventList.length?btn('Clear local events','clearEvents'):''))+
 (b?'<p>Largest change from the prior window · <b>'+esc(b.name)+' '+b.date.slice(0,4)+' '+fmt(b.diff,u,true)+'</b>. Typical one-week movement '+fmt(info.typ,u)+'.</p>':'')+
 (a.length?tab(['Event','Week of','Before','During','Change','After','Gap to before','Recovery'],a.map(e=>[esc(e.name)+(a.filter(z=>z.t===e.t).length>1?' · shared':''),iso(e.t),fmt(e.pre,u),fmt(e.during,u),fmt(e.diff,u,true),fmt(e.post,u),fmt(e.remain,u,true),e.status])):'No events in range.')+
 note('U.S. calendar · Event changes compare with the prior window. A shared week combines events. Missing neighbors leave the comparison open.')+
 (repeated.length?'<h4>What usually happens?</h4>'+tab(['Event','Complete years','Median before','During','After','Range of shifts','Same direction'],repeated.map(([name,g])=>[esc(name),g.length,...['pre','during','post'].map(k=>fmt(quant(g.map(v=>v[k])),u)),fmt(Math.min(...g.map(e=>e.diff)),u,true)+' to '+fmt(Math.max(...g.map(e=>e.diff)),u,true),uniq(g.map(e=>Math.sign(e.diff))).length===1?'Yes':'Mixed'])):note('A typical holiday pattern requires at least two complete event windows.')))
}
function seasonPanel(pts,u){
 let peak=by(p=>-p.x,pts)[0],latest=pts.at(-1),after=pts.slice(pts.indexOf(peak)),turn=after.find((p,i)=>i>=2&&p.t-after[i-2].t===14&&p.x<after[i-1].x&&after[i-1].x<after[i-2].x),back=turn?after.find(p=>p.t>turn.t&&p.x>=peak.x):null;
 let years=uniq(pts.map(p=>iso(p.t).slice(0,4))),groups=(key)=>{let m=new Map();for(let p of pts){let id=key(iso(p.t));if(!m.has(id))m.set(id,[]);m.get(id).push(p)}return [...m]};
 let months=groups(s=>s.slice(0,7)),quarter=groups(s=>s.slice(0,4)+' Q'+Math.ceil(+s.slice(5,7)/3)),
 seasons=groups(s=>{let m=+s.slice(5,7);return (+s.slice(0,4)+(m===12?1:0))+' '+['Winter','Spring','Summer','Fall'][Math.floor(m%12/3)]});
 const mean=a=>avg(a.map(p=>p.x)), monthlyMeans=months.map(([,p])=>mean(p)),lo=Math.min(...monthlyMeans),hi=Math.max(...monthlyMeans);
 let text='Peak '+fmt(peak.x,u)+' in the week of '+peak.label+'. '+(turn?'Two consecutive decreases by '+turn.label+'. '+(back?'Recovered by '+back.label+'. ':'No return to peak yet. '):'No sustained two-week decline after peak. ')+'Latest gap '+fmt(latest.x-peak.x,u,true)+'.';
 const byYear=years.map(y=>{
  const mm=months.filter(([k])=>k.startsWith(y)).map(([k,g])=>({k,v:mean(g),n:g.length}));
  const top=by(m=>-m.v,mm)[0],low=by(m=>m.v,mm)[0],last=mm.at(-1);
  const label=m=>new Date(m.k+'-01T00:00:00Z').toLocaleString('en-US',{month:'short',timeZone:'UTC'})+' · '+fmt(m.v,u);
  const next=mm[mm.indexOf(top)+1];
  const adjacent=next&&Number(next.k.slice(5))===Number(top.k.slice(5))+1;
  return [y,mm.length+' / 12',label(top)+' ('+top.n+' wk)',label(low),adjacent?fmt(next.v-top.v,u,true):'—',label(last),last!==top?fmt(last.v-top.v,u,true):'—'];
 });
 let answer=card('Peak and recovery',note(text)+
 (months.length>=2?tab(['Year','Months','Highest mean','Lowest mean','Next month vs peak','Last month','Last vs peak'],byYear):'')+
 tab(['Year','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],years.map(y=>[y,...Array.from({length:12},(_,i)=>{
 let g=months.find(([k])=>k===y+'-'+String(i+1).padStart(2,'0'));if(!g)return '—';let v=mean(g[1]);return '<span class="st-heat" style="background:rgba(42,114,244,'+(.07+.39*(v-lo)/(hi-lo||1))+')" title="'+g[1].length+' weeks">'+fmt(v,u)+'</span>'
 })]))+note('Unweighted weekly averages by week start. Darker months have higher values. Boundary months may be incomplete.'));
 function groupRows(groups){return groups.map(([k,g])=>[k,g.length,fmt(mean(g),u),fmt(Math.min(...g.map(p=>p.x)),u),fmt(Math.max(...g.map(p=>p.x)),u)])}
 let headings=['Period','Weeks','Mean','Low','High'];
 answer+=card('Calendar detail',tab(headings,groupRows(months)));
 if(pts.length>=52)answer+=card('Quarter and season summaries',tab(headings,groupRows(quarter))+tab(headings,groupRows(seasons))+note('Northern hemisphere seasons. December counts toward the following winter.'));
 else answer+=note('Add a full year to compare quarters and seasons.');
 if(years.length>=2&&pts.length>=53){
  let colors=['#165cdb','#149498','#af640d','#7549cb','#ab4176'],yl=Math.min(...pts.map(p=>p.x)),yh=Math.max(...pts.map(p=>p.x)),X=t=>80+675*t/366,Y=x=>185-(x-yl)*165/(yh-yl||1);
  let lines=years.map((y,i)=>'<path stroke="'+colors[i%5]+'" stroke-width="2.6" fill="none" d="'+pts.filter(p=>iso(p.t).startsWith(y)).map((p,j,a)=>(j&&p.t-a[j-1].t===7?'L':'M')+X(p.t-toDay(y+'-01-01'))+' '+Y(p.x)).join(' ')+'"><title>'+y+'</title></path>').join('');
  answer+=card('Years on the same calendar',flex(years.map((y,i)=>'<b style="color:'+colors[i%5]+'">━ '+y+'</b>').join(''))+'<svg class="st-wide" viewBox="0 0 780 225" role="img" aria-label="Yearly comparison">'+[0,90,181,273,365].map((t,i)=>'<text x="'+X(t)+'" y="211" text-anchor="middle">'+['Jan','Apr','Jul','Oct','Dec'][i]+'</text>').join('')+[Math.min(...pts.map(p=>p.x)),Math.max(...pts.map(p=>p.x))].map(x=>'<path d="M80 '+Y(x)+' H755" stroke="#dce6df"/><text x="3" y="'+(Y(x)+4)+'">'+fmt(x,u)+'</text>').join('')+lines+'</svg>'+note('Lines align by day of year. Use Holidays to compare movable events by event date.'))
 }
 return answer
}
function signalStrip(infos,events,n){
 const eligible=infos.filter(q=>finite(q.delta)&&q.first!==0);
 const movement=by(q=>q.delta/Math.abs(q.first),eligible);
 const up=movement.filter(q=>q.delta>0).at(-1),down=movement.find(q=>q.delta<0);
 const longest=by(q=>-(q.current?.n||0),infos.filter(q=>q.current))[0];
 const thresholds=uniq(events.map(e=>e.t)).length;
 function metric(q,title,main){
  return '<button type="button" data-act="field" data-val="'+q.i+'"><small>'+esc(title)+'</small><b>'+esc(main)+'</b><span>'+esc(q.f.name)+'</span></button>';
 }
 return '<div class="st-insights">'+
  (up?metric(up,'Largest relative rise',fmt(up.delta/Math.abs(up.first),'%',false)):'')+
  (down?metric(down,'Largest relative fall',fmt(down.delta/Math.abs(down.first),'%',false)):'')+
  (longest?metric(longest,'Longest current run',(longest.current.dir>0?'Up':'Down')+' for '+longest.current.n+' week'+(longest.current.n===1?'':'s')):'')+
  '<button type="button" data-act="mode" data-val="holiday"><small>Holiday weeks</small><b>'+thresholds+'</b><span>Review before and after →</span></button></div>';
}
function tracking(d,rows){
 let s=state,idx=+s.metric||0,f=d.fields[idx]||d.fields[0],u=f.u,tol=Math.abs(s.tolerance)/(u==='%'?100:1),end=rows.at(-1).t,pts=series(rows,idx),events=holidays(rows[0].t,end),
 modes=[['weekly','What’s moving?'],['runs','Longest runs'],['noise','Most variable'],['peaks','Peaks & seasons'],['halves','Halves & quartiles'],['holiday','Holidays']];
 s.holidayNames=uniq(events.map(e=>e.name));if(!s.holidayNames.includes(s.holiday))s.holiday='';
 if(s.mode==='holiday'&&s.holiday)events=events.filter(e=>e.name===s.holiday);
 if(s.mode==='holiday'&&s.askedEvents?.length&&!s.holiday)events=events.filter(e=>s.askedEvents.includes(e.name));
 let hdr=flex(sel(d.fields.map((f,i)=>[i,f.name]),'metric',idx,'Trend metric')+sel([['','One series'],...d.fields.map((f,i)=>[i,f.name]).filter(([i])=>i!==idx)],'compare',s.compare,'Compare with')+sel([1,2,3,4,6,8,10,12,13,26],'window',s.window,'Window · weeks')+input('tolerance',s.tolerance,'number','Flat tolerance · units or pp','min="0" step="any"')+btn('Explore correlations','go','','st-primary'))+
 flex(modes.map(([k,n])=>btn(n,'mode',k,s.mode===k?'st-on':'')).join(''))+
 '<form class="st-flex"><input aria-label="Ask about the weekly data" name="ask" placeholder="Try ‘What changed around Christmas?’ or ‘Longest Wiper Rate trend’" value="'+esc(s.query)+'"><button type="submit">Ask</button></form>';
 if(!pts.length){
  const candidates=d.fields.map((f,i)=>({i,f})).filter(x=>rows.some(r=>finite(r.v[x.i])));
  return hdr+note('No measured values for this metric in the selected window.')+
   (candidates.length?flex(candidates.slice(0,8).map(x=>btn(x.f.name,'field',x.i,'st-link')).join('')):'');
 }
 let infos=d.fields.map((f,i)=>({f,i,...summarize(series(rows,i),s.window,end,s.tolerance/(f.u==='%'?100:1))})),info=infos[idx],vals=pts.map(p=>p.x),latest=pts.at(-1),a=pts.slice(-2*s.window),text=finite(info.delta)?fmt(info.last,u)+' vs '+fmt(info.first,u)+' · '+fmt(info.delta,u,true)+' across consecutive '+s.window+'-week averages from '+a[0].label+' through '+a.at(-1).label:'Need '+(2*s.window)+' consecutive weeks through '+iso(end)+' to compare windows.';
 function run(v,u){return v?'<b>'+v.n+' moves · '+fmt(v.end.x-v.start.x,u,true)+'</b><small>'+v.start.label+' – '+v.end.label+'</small>':'—'}
 let details='';
 if(s.mode==='weekly'){
  details=card('Recent movement',tab(['Metric','History','Prior','Recent','Change','Relative','Slope / week'],by(q=>finite(q.delta)&&q.first?(s.direction==='fall'?1:-1)*q.delta/Math.abs(q.first):Infinity,infos).map(q=>[btn(q.f.name,'field',q.i,'st-link'),line(q.pts,q.f.u),fmt(q.first,q.f.u),fmt(q.last,q.f.u),fmt(q.delta,q.f.u,true),q.first?fmt(q.delta/Math.abs(q.first),'%'):'—',fmt(q.slope,q.f.u,true)]))+
  note((s.direction==='fall'?'Largest relative decreases first. ':'Largest relative increases first. ')+'Slope fits the most recent window. A dash indicates insufficient or interrupted coverage.'));
 }else if(s.mode==='runs')details=card('Longest uninterrupted runs',tab(['Metric','Rising','Falling','Current'],by(q=>-Math.max(q.bestUp?.n||0,q.bestDown?.n||0),infos).map(q=>[btn(q.f.name,'field',q.i,'st-link'),run(q.bestUp,q.f.u),run(q.bestDown,q.f.u),run(q.current,q.f.u)]))+note('Each move spans two adjacent observations. Flat values and calendar gaps end a run.'));
 else if(s.mode==='noise')details=card('Volatility and reversals',tab(['Metric','History','Typical movement','Relative movement','Reversal rate'],by(q=>-(q.rel??-1),infos).map(q=>[btn(q.f.name,'field',q.i,'st-link'),line(q.pts,q.f.u),fmt(q.typ,q.f.u),fmt(q.rel,'%'),fmt(q.rev,'%')]))+note('Median absolute weekly movement divided by the median absolute value. Reversal rate counts direction switches between consecutive non-flat moves.'));
 else if(s.mode==='halves')details=card('First half vs latest half',tab(['Metric','Each half','Early','Late','Change','25th','Median','75th','Latest percentile'],infos.map(q=>{
 let x=q.pts.map(p=>p.x),n=Math.floor(x.length/2),a=avg(x.slice(0,n)),b=n?avg(x.slice(-n)):null;
 return [btn(q.f.name,'field',q.i,'st-link'),n,fmt(a,q.f.u),fmt(b,q.f.u),fmt(n?b-a:null,q.f.u,true),...[.25,.5,.75].map(v=>fmt(quant(x,v),q.f.u)),fmt(x.filter(v=>v<=x.at(-1)).length/x.length,'%')]
 }))+note('Equal numbers of measured weeks in each half. The middle observation is skipped for odd totals. Quartiles use all measured weeks.'));
 else if(s.mode==='peaks')details=seasonPanel(pts,u);
 else {
  let shifts=infos.map(q=>({...q,b:by(e=>-Math.abs(e.diff/(q.typ||1)),hStats(q.pts,events,s.band).filter(e=>finite(e.diff)))[0]}));
  details=holidayPanel(pts,u,events,info,tol)+card('Largest event shifts',tab(['Metric','Event','Week','Change','× typical week'],by(q=>q.b&&q.typ?-Math.abs(q.b.diff/q.typ):Infinity,shifts).map(q=>[btn(q.f.name,'field',q.i,'st-link'),esc(q.b?.name||'—'),q.b?iso(q.b.t):'—',fmt(q.b?.diff,q.f.u,true),q.b&&q.typ?fmt(Math.abs(q.b.diff/q.typ)):'—'])))
 }
 const other=s.compare!==''&&+s.compare!==idx?infos[+s.compare]:null,span=[rows[0].t,end];
 const figure=(q,color)=>'<div class="st-trace"><div class="st-trace-head"><b>'+esc(q.f.name)+'</b><strong style="color:'+color+'">'+fmt(q.pts.at(-1)?.x,q.f.u)+'</strong> <span>'+esc(q.pts.at(-1)?.label)+'</span></div>'+line(q.pts,q.f.u,true,events,span,color)+'</div>';
 let out=hdr+(s.mode==='weekly'?signalStrip(infos,events,s.window):'')+
 '<section class="st-card st-figure"><div class="'+(other?'st-two':'')+'">'+figure(info,'#155edf')+(other?figure(other,'#087a92'):'')+'</div>'+
 '<p>'+esc(text)+'</p>'+note(pts.length+' measurements · dashed lines mark holiday weeks · weekly averages · pp = percentage points'+(other?' · same calendar, separate scales':''))+'</section>'+details;
 if(s.mode==='weekly')out+='<details class="st-more"><summary>Holiday analysis · '+events.length+' events</summary>'+holidayPanel(pts,u,events,info,tol)+'</details><details class="st-more"><summary>Peaks, months and seasons</summary>'+seasonPanel(pts,u)+'</details>';
 return out+'<details class="st-more"><summary>Show calculations and weekly observations</summary>'+tab(['Week',...d.fields.map(f=>f.name)],rows.map(r=>[esc(r.label)+(r.partial?' · partial':''),...d.fields.map((f,i)=>fmt(r.v[i],f.u))]))+'</details>'
}

function ranks(vals){
 let order=by(i=>vals[i],vals.map((v,i)=>i)),a=[];
 for(let i=0;i<order.length;){let j=i+1;while(j<order.length&&vals[order[j]]===vals[order[i]])j++;
 for(let k=i;k<j;k++)a[order[k]]=(i+j+1)/2;i=j}
 return a
}
function lg(z){
 let c=[676.5203681218851,-1259.1392167224028,771.3234287776531,-176.6150291621406,12.5073432786869,-.13857109526572,9.984369578e-6,1.505632735e-7];
 let x=.9999999999998099,t=z+6.5;for(let j=0;j<c.length;j++)x+=c[j]/(z+j);
 return .9189385332046727+(z-.5)*Math.log(t)-t+Math.log(x)
}
function ibeta(x,a,b){
 if(x<=0)return 0;if(x>=1)return 1;if(x>(a+1)/(a+b+2))return 1-ibeta(1-x,b,a);
 const safe=t=>Math.abs(t)<1e-30?1e-30:t;
 let d=1/safe(1-(a+b)*x/(a+1)),c=1,h=d;
 for(let m=1;m<=120;m++){
  let n=2*m;
  let first=m*(b-m)*x/((a-1+n)*(a+n)),second=-(a+m)*(a+b+m)*x/((a+n)*(a+1+n));
  d=1/safe(1+first*d);c=safe(1+first/c);h*=d*c;
  d=1/safe(1+second*d);c=safe(1+second/c);h*=d*c;
  if(Math.abs(d*c-1)<1e-10)break
 }
 return h*Math.exp(a*Math.log(x)+b*Math.log1p(-x)+lg(a+b)-lg(a)-lg(b))/a
}
function stat(pairs,method,partial=false,quick=false){
 let n=pairs.length;if(n<3)return {};
 let xx=pairs.map(v=>v.x),yy=pairs.map(v=>v.y),x=xx,y=yy;
 if(method==='Spearman'){x=ranks(xx);y=ranks(yy)}
 let ctrls=[];if(method==='Detrended')ctrls.push(pairs.map(v=>v.t));if(partial)ctrls.push(pairs.map(v=>v.z));
 let df=n-2-ctrls.length;
 if(df<=0)return {};
 function adjust(arr,z){let {slope,mx,my}=fit(z,arr);if(!finite(slope))return null;
 let r=arr.map((v,i)=>v-my-slope*(z[i]-mx));return r.some(v=>Math.abs(v)>1e-12)?r:null}
 for(let j=0;j<ctrls.length;j++){
  let z=ctrls[j];if(!z)return {};
  x=adjust(x,z);y=adjust(y,z);if(!x||!y)return {};
  if(ctrls[j+1])ctrls[j+1]=adjust(ctrls[j+1],z);
 }
 let {r}=fit(x,y);if(!finite(r))return {};
 if(quick)return {r};
 const sorted=by(x=>x,xx),value=q=>{const z=(n-1)*q,k=Math.floor(z);return sorted[k]+(sorted[Math.ceil(z)]-sorted[k])*(z-k)};
 let slope=fit(xx,yy).slope,iqr=value(.75)-value(.25),diff=slope*iqr;
 let p=ibeta(1-r*r,df/2,.5),ci=df>1?[Math.tanh(Math.atanh(r)-1.96/Math.sqrt(df-1)),Math.tanh(Math.atanh(r)+1.96/Math.sqrt(df-1))]:null;
 return {r,p,ci,diff,iqr,slope}
}
function paired(rows,i,j,lag,method,control='',omit=[],prepared){
 let map=prepared||new Map(rows.filter(r=>!omit.includes(r.label)).map(r=>[r.t,r])),pairs=[];
 function val(t,col){let v=map.get(t)?.v[col];if(method!=='Weekly change')return v;let z=map.get(t-7)?.v[col];return finite(v)&&finite(z)?v-z:null}
 for(let [t,row] of map){
  let t2=t+lag*7,x=val(t,i),y=val(t2,j),z=control===''?0:val(t,+control);
  if(finite(x)&&finite(y)&&finite(z))pairs.push({t,x,y,z,label:row.label,label2:map.get(t2).label})
 }
 return pairs
}
function compute(rows,indices,s,progress){
 const excluded=new Set(s.omit),prepared=new Map(rows.filter(r=>!excluded.has(r.label)).map(r=>[r.t,r]));
 let all=[],partial=s.control!==''&&s.control!=null;
 for(let i of indices)for(let j of indices){
  if(i===j||s.target!=='*'&&j!==+s.target)continue;
  for(let lag of s.lag==='scan'?(s.target==='*'?[0,1,2,3,4]:[0,1,2,3,4,-1,-2,-3,-4]):[+s.lag]){
   if(!lag&&s.target==='*'&&i>j)continue;
   let pairs=paired(rows,i,j,lag,s.method,s.control,s.omit,prepared),n=pairs.length,main=stat(pairs,s.method,partial),half=Math.floor(n/2);
   let early=stat(pairs.slice(0,half),s.method,partial,true).r,late=stat(pairs.slice(-half),s.method,partial,true).r;
   if(progress&&all.length&&all.length%1000===0)progress(all.length);
   all.push({...main,i,j,lag,early,late,n,id:[i,j,lag].join(':'),flip:(early*late)<0})
  }
 }
 let sorted=by(q=>q.p,all.filter(q=>finite(q.p))),q=1;
 for(let k=sorted.length-1;k>=0;k--){q=Math.min(q,sorted[k].p*sorted.length/(k+1));sorted[k].q=q}
 return all
}
function scatter(pairs,xu,yu){
 let xx=pairs.map(p=>p.x),yy=pairs.map(p=>p.y),x0=Math.min(...xx),x1=Math.max(...xx),y0=Math.min(...yy),y1=Math.max(...yy),X=x=>82+(x-x0)*615/(x1-x0||1),Y=y=>185-(y-y0)*158/(y1-y0||1);
 if(!pairs.length)return '';
 let {mx,my,slope}=fit(xx,yy),line=finite(slope)?'<line x1="82" x2="697" y1="'+Y(my+slope*(x0-mx))+'" y2="'+Y(my+slope*(x1-mx))+'" stroke="#c38c34" stroke-width="2" stroke-dasharray="6 4"/>':'';
 return '<svg role="img" aria-label="Scatterplot of paired values" class="st-wide" viewBox="0 0 775 225"><defs><clipPath id="st-clip"><rect x="74" y="19" width="632" height="174"/></clipPath></defs>'+
 [0,.25,.5,.75,1].map(q=>'<path d="M80 '+Y(y0+q*(y1-y0))+' H705" stroke="#dce6df"/><text x="4" y="'+(Y(y0+q*(y1-y0))+4)+'">'+fmt(y0+q*(y1-y0),yu)+'</text><text x="'+X(x0+q*(x1-x0))+'" y="212" text-anchor="middle">'+fmt(x0+q*(x1-x0),xu)+'</text>').join('')+'<g clip-path="url(#st-clip)">'+line+pairs.map(p=>'<circle cx="'+X(p.x)+'" cy="'+Y(p.y)+'" r="5" opacity=".72" fill="#1663df"><title>'+esc(p.label)+' · '+fmt(p.x,xu)+' / '+fmt(p.y,yu)+'</title></circle>').join('')+'</g></svg>'
}
const signed=r=>finite(r)?(r>0?'+':'')+r.toFixed(2):'—',sig=q=>!finite(q)?'—':q<.001?'&lt;.001':q.toFixed(3),
 lagTxt=n=>n>0?'X earlier by '+n+'w':n<0?'Y earlier by '+(-n)+'w':'Aligned',
 mark=q=>!finite(q.r)?(q.n<3?'Too few pairs':'No variation / unstable'):q.n<12?'Exploratory':q.flip?'Changed sign':Math.abs(q.r)>.995?'Check overlap':q.q>.05?'Uncertain':'Review';
function diagnostics(d,rows,q,s){
 let fx=d.fields[q.i],fy=d.fields[q.j],pairs=paired(rows,q.i,q.j,q.lag,s.method,s.control,s.omit),all=paired(rows,q.i,q.j,q.lag,s.method,s.control),
 partial=s.control!=='',full=stat(all,s.method,partial),n=pairs.length;
 let influence=n>3&&n<=220&&finite(q.r)?pairs.map((p,i)=>({label:p.label,r:stat(pairs.filter((_,k)=>i!==k),s.method,partial).r})).filter(x=>finite(x.r)).sort((a,b)=>Math.abs(b.r-q.r)-Math.abs(a.r-q.r))[0]:null;
 let more=flex(btn('Focus on '+fx.name,'target',q.i)+btn('Focus on '+fy.name,'target',q.j)+btn('Explore every pair','target','*')+btn('Export observations','pairCSV'));
 let context='<p><b>'+signed(q.r)+'</b> · '+esc(s.method)+' · '+q.n+' pairs · '+lagTxt(q.lag)+' · adjusted q '+sig(q.q)+(q.ci?' · Approx. 95% interval '+q.ci.map(signed).join(' to '):'')+'</p>';
 context+=note((d.weekly?'First half '+signed(q.early)+' · last half '+signed(q.late)+' · ':'')+'Including omitted observations '+signed(full.r)+(influence?' · Removing '+influence.label+' gives '+signed(influence.r):''));
 if(finite(q.diff))context+=note('Unadjusted linear fit · For an interquartile increase of '+fmt(q.iqr,fx.u,true)+' in '+fx.name+', the estimated difference in '+fy.name+' is '+fmt(q.diff,fy.u,true)+'. This does not establish cause.');
 let charts=scatter(pairs,fx.u,fy.u)+note('Horizontal · '+fx.name+'   /   Vertical · '+fy.name+'   /   Dashed line · unadjusted fit');
 if(d.weekly&&pairs.length)charts+='<div class="st-two">'+[[fx,'x'],[fy,'y']].map(([f,k])=>'<div><b>'+esc(f.name)+'</b>'+line(pairs.map(p=>({...p,x:p[k]})),f.u,true)+'</div>').join('')+'</div>'+note('Both series plotted against the first observation’s week. The table shows both source dates.');
 let obs='<details class="st-more"><summary>Inspect source pairs and exclude observations</summary>'+tab(['Observation X',fx.name,'Observation Y',fy.name,'Include'],all.map(p=>[esc(p.label),fmt(p.x,fx.u),esc(p.label2),fmt(p.y,fy.u),btn(s.omit.includes(p.label)?'Restore':'Exclude','omit',p.label)]))+'</details>';
 return card(fx.name+' × '+fy.name,more+context+charts+obs)
}
// Reuse joins and the full set of tests across pin, filter, sort and branch
// changes. A large study runs in a local worker, independent of the UI.
let activeRun=null;
function stopRun(){
 if(activeRun?.worker)activeRun.worker.terminate();
 activeRun=null;
}
function scan(d,rows,indices,s,tests){
 const key=JSON.stringify([indices,s.from,s.to,s.incl,s.lag,s.method,s.control,s.target,s.omit]);
 if(activeRun?.data===d&&activeRun.key===key)return activeRun;
 stopRun();
 const run=activeRun={data:d,key,all:null,done:0,tests};
 const params={method:s.method,control:s.control,lag:s.lag,target:s.target,omit:s.omit};
 if(tests*rows.length<140000||typeof Worker==='undefined'){
  run.all=compute(rows,indices,params);return run;
 }
 const again=()=>{if(activeRun===run&&stores.get(d.id)===d)render('analytics')};
 const fallback=()=>{
  if(activeRun!==run)return;
  run.worker?.terminate();run.worker=null;
  try{run.all=compute(rows,indices,params)}catch(error){run.error=error.message}
  again();
 };
 try{
  const code='const finite=Number.isFinite,by='+by.toString()+',avg='+avg.toString()+';\n'+
   [quant,fit,ranks,lg,ibeta,stat,paired,compute].map(f=>f.toString()).join('\n')+
   '\nonmessage=e=>{const {rows,indices,s}=e.data;try{const all=compute(rows,indices,s,n=>postMessage({done:n}));postMessage({all})}catch(e){postMessage({error:e.message})}}';
  const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
  try{run.worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
  run.worker.onmessage=e=>{
   if(activeRun!==run)return;
   if(e.data.error){fallback();return}
   if(e.data.done){
    run.done=e.data.done;
    const el=roots.analytics.querySelector('.st-scan progress');
    if(el)el.value=run.done;
    return;
   }
   run.all=e.data.all;run.worker.terminate();run.worker=null;again();
  };
  run.worker.onerror=e=>{e.preventDefault();fallback()};
  run.worker.postMessage({rows,indices,s:params});
 }catch{run.all=compute(rows,indices,params)}
 return run;
}
function topCards(d,rank,selected){
 const used=new Set(),cards=[];
 for(const q of rank){
  const id=[q.i,q.j].sort().join('/');
  if(used.has(id))continue;
  used.add(id);
  cards.push('<button type="button" data-act="pin" class="'+(q===selected?'chosen':'')+'" data-val="'+q.id+'"><small>'+esc(d.fields[q.i].name)+' × '+esc(d.fields[q.j].name)+'</small><b>'+signed(q.r)+'</b><span>'+q.n+' pairs · '+lagTxt(q.lag)+'</span></button>');
  if(cards.length===3)break;
 }
 return '<div class="st-insights st-best">'+cards.join('')+'</div>';
}
// A two-step path is two separate correlations between distinct measures.
// Require a consistent time order and show the direct endpoint test, if any.
function pathways(d,rank,home,s){
 const neighbors=new Map();
 function edge(a,b,q,lag){
  if(!neighbors.has(a))neighbors.set(a,new Map());
  const list=neighbors.get(a);
  if(!list.has(b)||Math.abs(list.get(b).q.r)<Math.abs(q.r))list.set(b,{a,b,q,lag});
 }
 for(const q of rank){
  if(q.n<3)continue;
  if(q.lag>=0)edge(q.i,q.j,q,q.lag);
  if(q.lag<=0)edge(q.j,q.i,q,-q.lag);
 }
 const chains=[],seen=new Set();
 for(const first of neighbors.get(home)?.values()||[]){
  for(const next of neighbors.get(first.b)?.values()||[]){
   if(home===next.b||next.b===first.b)continue;
   const id=first.b+'|'+next.b;
   if(seen.has(id))continue;seen.add(id);
   const n=Math.min(first.q.n,next.q.n),score=Math.min(Math.abs(first.q.r),Math.abs(next.q.r));
   chains.push({first,next,n,score,stable:n>=12&&!first.q.flip&&!next.q.flip});
  }
 }
 chains.sort((a,b)=>Number(b.stable)-Number(a.stable)||b.score-a.score||b.n-a.n);
 if(!chains.length)return '';
 const timing=k=>k?'+'+k+'w':'same period';
 const cell=e=>btn(signed(e.q.r)+' · '+(d.weekly?timing(e.lag):'aligned'),'pin',e.q.id,'st-link');
 const data=chains.slice(0,s.paths||8).map(({first:a,next:b,n,stable})=>{
  const lag=a.lag+b.lag;
  const direct=rank.find(q=>q.i===home&&q.j===b.b&&q.lag===lag||q.i===b.b&&q.j===home&&-q.lag===lag);
  return [esc(d.fields[home].name),cell(a),btn(d.fields[a.b].name,'branch',a.b,'st-link'),cell(b),btn(d.fields[b.b].name,'branch',b.b,'st-link'),
    direct?cell(direct):'—',n+' / '+(stable?'Review':n<12?'Small sample':'Changed sign')];
 });
 return '<h4>Connections through a second metric</h4>'+note('Each row links two separate tests. Start with either connection to see its chart. A direct test checks the endpoints at their combined timing. The links can use different weeks and do not establish a causal chain.')+
  tab(['Start','First link','Middle','Second link','End','Direct link','Smaller sample'],data)+
  (chains.length>data.length?btn('Show more paths · '+chains.length.toLocaleString()+' found','paths'):'');
}

let lastRun={};
function analytics(d,rows){
 let s=state,items=d.fields.map((f,i)=>[i,f.name]),allIndices=items.map(a=>a[0]),indices=allIndices.filter(i=>!s.exclude.includes(i)&&String(i)!==s.control);
 if(!d.weekly){s.lag=0;if(!['Pearson','Spearman'].includes(s.method))s.method='Pearson'}
 if(s.target!=='*'&&!indices.includes(+s.target))s.target='*';
 const cash=d.fields.findIndex(f=>/cash|consumer appointment/i.test(f.name));
 let hdr='<div class="st-presets">'+btn('Explore all relationships','preset','all')+(cash>=0?btn('What moves with Cash?','preset','cash'):'')+(d.weekly?btn('Which comes first?','preset','timing')+btn('Compare weekly changes','preset','changes'):'')+'</div>'+flex(sel([['*','All metric pairs'],...items.filter(([i])=>indices.includes(i))],'target',s.target,'Focus outcome')+
 sel(d.weekly?['Pearson','Spearman','Weekly change','Detrended']:['Pearson','Spearman'],'method',s.method,'Method')+
 (d.weekly?sel([[0,'Same week'],...[1,2,3,4,-1,-2,-3,-4].map(n=>[n,lagTxt(n)]),['scan','Scan 0–4 weeks']],'lag',s.lag,'Timing'):'')+
 sel([['','No adjustment'],...items],'control',s.control,'Control variable')+
 sel([[0,'All strengths'],[.2,'≥ 0.2'],[.4,'≥ 0.4'],[.6,'≥ 0.6'],[.8,'≥ 0.8']],'min',s.min,'Absolute r')+
 sel([['strength','Strength'],['effect','Fitted difference'],['pairs','Pair count'],['quality','Adjusted q']],'sort',s.sort,'Order'));
 let groups=uniq(d.fields.map(f=>f.g));
 hdr+='<details class="st-more" '+(s.open?'open':'')+'><summary>Choose categories & metrics · '+indices.length+' included</summary>'+flex(btn('Include all','all')+btn('Clear selection','none'))+groups.map(g=>'<div class="st-map">'+flex(btn(g,'group',g)+items.filter(([i])=>d.fields[i].g===g).map(([i,n])=>'<label><input type="checkbox" data-key="metric'+i+'" '+(!s.exclude.includes(i)?'checked':'')+'>'+esc(n)+'</label>').join(''))+'</div>').join('')+'</details>';
 hdr+=flex(input('filter',s.filter,'search','Find pair','placeholder="Metric name"')+btn('Filter results','update')+btn('Save view','save')+btn('Restore view','restore')+btn('Export CSV','csv')+(s.omit.length?btn('Restore '+s.omit.length+' observations','restoreObs'):''));
 let ct=s.target==='*'?indices.length*(indices.length-1):indices.length-1;
 if(ct<1)return hdr+note('Include at least two metrics.');
 const tests=s.target==='*'?Math.round(ct*(s.lag==='scan'?4.5:+s.lag===0?.5:1)):ct*(s.lag==='scan'?9:1);
 const scanResult=scan(d,rows,indices,s,tests);
 if(scanResult.error)return hdr+note(scanResult.error);
 if(!scanResult.all){
  lastRun={};
  return hdr+'<div class="st-scan"><strong>Testing '+tests.toLocaleString()+' combinations…</strong><progress max="'+tests+'" value="'+scanResult.done+'"></progress><p>You can change the category or timing while the scan runs.</p></div>';
 }
 const all=scanResult.all,valid=all.filter(q=>finite(q.r)),rank=by(q=>s.sort==='pairs'?-q.n:s.sort==='quality'?q.q:s.sort==='effect'?-Math.abs(q.diff):-Math.abs(q.r),valid.filter(q=>Math.abs(q.r)>=+s.min&&[q.i,q.j].some(i=>d.fields[i].name.toLowerCase().includes(s.filter.toLowerCase())))),
 stable=rank.filter(q=>q.n>=12),small=rank.filter(q=>q.n<12),top=stable[0]||small[0],selected=rank.find(q=>q.id===s.pin)||top;
 lastRun={all,rank,d,rows,selected};
 const text=top?'Top result · '+d.fields[top.i].name+' and '+d.fields[top.j].name+' ('+signed(top.r)+', '+top.n+' pairs)':'No qualifying pairs. Check the dates, constant fields or filters.';
 const cards=topCards(d,[...stable,...small],selected);
 let out=hdr+cards+'<div class="st-match"><strong>'+esc(text)+'</strong>'+note(valid.length.toLocaleString()+' tests · '+indices.length+' metrics · '+rows.length+' '+(d.weekly?'weeks':'observations')+' · '+small.length.toLocaleString()+' exploratory. Associations do not establish cause.')+'</div>';
 out+='<details class="st-more st-details"><summary>How to read the results</summary>'+note('Positive values move together. Negative values move in opposite directions. A value close to zero means little association using this method. Results with at least 12 pairs are shown first. A relationship may appear several times with different timing.')+
 note('Pearson measures straight-line association. Spearman compares ranks. Weekly change compares adjacent periods. Detrended removes a fitted time trend. Adjusted q uses the Benjamini–Hochberg calculation over all valid tests in this run. Intervals and q-values are approximate when neighboring weeks are dependent. The unadjusted fitted difference is in outcome units or percentage points.')+'</details>';
 if(!rank.length&&all.length)out+=note('At least three paired, nonconstant observations are needed. Lagged and controlled tests may require more.');
 const link=(q)=>btn(d.fields[q.i].name+' × '+d.fields[q.j].name,'pin',q.id,'st-link');
 function list(values){return tab(['Open a relationship','r','Pairs','Timing','q','Fitted Δ Y','Review'],values.slice(0,s.limit||75).map(q=>[link(q),'<b class="'+(q.r>=0?'st-pos':'st-neg')+'">'+signed(q.r)+'</b>',q.n,lagTxt(q.lag),sig(q.q),fmt(q.diff,d.fields[q.j].u,true),mark(q)]))+(values.length>(s.limit||75)?btn('Show more · '+values.length.toLocaleString()+' results','moreTests'):'')}
 if(selected)out+='<div data-evidence>'+diagnostics(d,rows,selected,s)+'</div>';
 if(s.target==='*'&&rank.length){
 let home=indices.includes(+s.branch)&&s.branch!==''?+s.branch:top.i;
 let edges=rank.filter(q=>q.i===home||q.j===home),adj=uniq(edges.map(q=>q.i===home?q.j:q.i));
 out+=card('Explore a branch',flex(sel(items.filter(([i])=>indices.includes(i)),'branch',home,'Start from')+btn('Reset branch','resetBranch'))+
 '<div class="st-edges">'+adj.map(i=>{let q=edges.find(q=>q.i===i||q.j===i);return '<div><b>'+esc(d.fields[home].name)+'</b><span class="'+(q.r>=0?'st-pos':'st-neg')+'">'+signed(q.r)+' · '+(q.lag?(q.i===home?q.lag:-q.lag)+'w':'aligned')+'</span>'+btn(d.fields[i].name,'branch',i,'st-link')+btn('Test','pin',q.id)+'</div>'}).join('')+'</div>'+note('Choose a neighbor to follow its connections. Positive weeks mean the starting metric comes first. Each link uses its first displayed test in the current sort order.')+pathways(d,rank,home,s));
 if(indices.length<=32&&+s.lag===0){
 let map=new Map(rank.map(q=>[[q.i,q.j].sort().join(),q]));
 out+='<details class="st-more"><summary>Relationship matrix</summary>'+tab(['Metric',...indices.map(i=>d.fields[i].name)],indices.map(i=>[esc(d.fields[i].name),...indices.map(j=>{let q=map.get([i,j].sort().join());return q?'<span class="st-heat" style="background:rgba('+(q.r>0?'25,142,113':'217,125,47')+','+Math.abs(q.r)*.38+')">'+btn(signed(q.r),'pin',q.id,'st-link')+'</span>':'—'})]))+'</details>'
 }
 }
 if(stable.length)out+=s.target==='*'?card('All qualifying relationships',list(stable)):['Positive','Negative'].map((k,i)=>card(k+' relationships',list(stable.filter(q=>i?q.r<0:q.r>=0)))).join('');
 if(small.length)out+=card('Exploratory · fewer than 12 pairs',list(small));
 let missing=all.filter(q=>!finite(q.r));if(missing.length)out+='<details class="st-more"><summary>Untestable comparisons · '+missing.length+'</summary>'+list(missing)+'</details>';
 return out;
}

const roots={},states={tracking:blank(),analytics:blank()};
function choose(key){view=key;host=roots[key];state=states[key]}
const myOneSources=new Set(['weekly','periods','coaches','changes','selection']);
let preferredKpi='Cash';
function rateField(d,kpi){
 return d.fields.findIndex(f=>kpi==='Wipers'?/^wipers(?: change \(pp\))?$/i.test(f.name):/^cash(?: change \(pp\))?$/i.test(f.name));
}
function reset(key,id){
 const d=stores.get(id),s=states[key]={...blank(),active:id};
 const target=d?(myOneSources.has(id)?rateField(d,preferredKpi):d.fields.findIndex(f=>/cash|consumer appointment/i.test(f.name))):-1;
 if(target>=0)s.target=String(target);
 if(key===view)state=s;
}
function focusPerformance(kpi){
 preferredKpi=kpi;
 const s=states.analytics,d=stores.get(s.active);
 if(!d||!myOneSources.has(d.id))return;
 const target=rateField(d,kpi);
 s.target=target<0?'*':String(target);
 s.note=target<0?kpi+' is unavailable in this selection. Showing all measured pairs.':'';
 s.exclude=s.exclude.filter(i=>i!==target);
 if(s.control===s.target)s.control='';
 s.pin='';s.branch='';s.filter='';
}
function getRows(d,s){
 return d.rows.filter(r=>(!d.weekly||(!s.from||r.t>=toDay(s.from))&&(!s.to||r.t<=toDay(s.to))&&(s.incl||!r.partial)))
}
function render(key){
 if(!roots[key]||roots[key].closest('[hidden]'))return;choose(key);
 let options=[...stores.values()].filter(d=>key==='analytics'||d.weekly);
 if(!options.some(d=>d.id===state.active))reset(key,options[0]?.id||'');
 let s=state,d=stores.get(s.active);
 let out=flex((d?sel(options.map(d=>[d.id,d.name]),'active',s.active,'Source'):'')+
 (key==='analytics'?'<button type="button" data-corr="choose">Saved datasets</button>':'')+
 '<label class="st-upload">Load dated files<input data-key="load" type="file" multiple accept=".xlsx,.xls,.csv"></label>'+
 (d?btn('Download data','dataCSV'):'')+(d?.id==='file'?btn('Remove workbook','remove'):'')+
 (key==='analytics'?'<button type="button" data-corr="extra" aria-controls="corrExtras room" aria-expanded="'+!document.getElementById('corrExtras')?.hidden+'">Weekday &amp; group analysis ↓</button>':''));
 if(s.note)out+=note(s.note);
 if(reading&&key===pendingFor)out+='<progress aria-label="Reading workbook"></progress> '+btn('Cancel','cancel');
 else if(pending.length&&key===pendingFor)out+=mapping();
 else if(d){
  if(d.weekly)out+=flex(input('from',s.from,'date','From')+input('to',s.to,'date','Through')+btn('Last 10 weeks','ten')+btn('Full range','range')+'<label><input type="checkbox" data-key="incl" '+(s.incl?'checked':'')+'>Include partial weeks</label>');
  if(d.notes.length||d.sources.length)out+='<details class="st-more st-details"><summary>Source sheets & filters · '+d.rows.length+' observations'+(d.notes.length?' · '+d.notes.length+' data note'+(d.notes.length===1?'':'s'):'')+'</summary>'+d.notes.map(note).join('')+d.sources.map(note).join('')+'</details>';
  let rows=getRows(d,s);out+=rows.length?(key==='tracking'?tracking(d,rows):analytics(d,rows)):note('No complete observations in this range. Check the dates or include partial weeks.');
 }else out+='<div class="st-empty"><strong>Drop a dated workbook here</strong><p>Choose one or more Excel or CSV files. We’ll scan each sheet for dates, metric headers and values. Review the mapping before analyzing.</p>'+note(key==='tracking'?'Compare recent changes, streaks, quartiles and holiday patterns.':'Or load MyOne metrics and Qualtrics activity to investigate their relationships.')+'</div>';
 host.innerHTML='<div class="st-app">'+out+'</div>';
}
let pendingFor='',readIndex=0,reader,reading=false,loadNotes=[];
function repaint(){for(let k of ['tracking','analytics'])render(k)}
function discard(){++readIndex;reader?.close();reader=null;pending=[];reading=false}
function planFor(p){
 return Object.fromEntries(['c','end','layout','mode','start','overrides','agg','weights','pivot','value','reduce'].map(k=>[k,p[k]]));
}
async function load(files,key,demo=false){
 discard();
 const idx=readIndex;
 pendingFor=key;reading=true;loadNotes=[];states[key].note='Reading dated workbooks…';render(key);
 const legacy=files.some(f=>/\.xls$/i.test(f.name));
 async function read(safe){
  const active=reader=SignalCalendar.client({legacy:safe});
  const next=[];
  for(const f of files){
   let list;
   try{
    const bytes=await f.arrayBuffer();if(idx!==readIndex)return;
    list=await active.run({type:'load',bytes,name:f.name});
   }catch(error){
    if(idx!==readIndex)return;
    if(active.background&&error.message.includes('background reader'))throw error;
    loadNotes.push(f.name+' skipped. '+error.message);continue;
   }
   if(!list.length)loadNotes.push(f.name+' skipped. No readable sheets.');
   if(idx!==readIndex)return;
   for(let p of list){
    if(p.warnings)loadNotes.push(...p.warnings);
    let old;
    try{old=!demo&&JSON.parse(localStorage.getItem(headerFingerprint(p.header))||'null')}catch{}
    if(old&&p.header[old.c]&&typeof old.overrides==='object'){
     const patch=Object.fromEntries(Object.keys(planFor(p)).filter(k=>Object.hasOwn(old,k)).map(k=>[k,old[k]]));
     p=await active.run({type:'describe',i:p.i,patch});p.restored=true;
    }
    next.push(p);
   }
  }
  return next;
 }
 try{
  let next;
  try{next=await read(legacy)}catch(err){
   if(idx!==readIndex)return;
   if(!reader?.background)throw err;
   reader.close();next=await read(true);
  }
  if(idx!==readIndex)return;
  if(!next?.length)throw Error('No readable worksheets in the selected files.');
  pending=next;reading=false;states[key].note=loadNotes.join(' ');
  if(demo)await confirmInput();else render(key);
 }catch(e){
  if(idx!==readIndex)return;
  discard();states[key].note='Could not load data. '+e.message;render(key);if(demo)throw e;
 }
}
async function confirmInput(){
 const idx=readIndex,key=pendingFor;
 const chosen=pending.filter(p=>p.enabled).map(p=>p.i);
 reading=true;states[key].note='Preparing weekly measures…';render(key);
 try{
  const d=await reader.run({type:'build',chosen});
  if(idx!==readIndex)return;
  d.notes.push(...loadNotes);
  const skipped=pending.filter(p=>!p.enabled&&!p.count);
  if(skipped.length)d.notes.push('No dated rows found · '+skipped.map(s=>s.sheet).join(', '));
  stores.set('file',d);discard();for(const k of ['tracking','analytics'])reset(k,'file');repaint();
 }catch(e){
  if(idx!==readIndex)return;
  reading=false;states[key].note=e.message;render(key);throw e;
 }
}
async function revise(key,index,kind,j,v){
 const p=pending[index],idx=readIndex;
 if(!p)return;
 const holder=host.querySelector('details[data-sheet="'+index+'"]');
 const expanded=holder?.open;
 if(kind==='use'){p.enabled=v;render(key);return}
 let patch={};
 if(kind==='head')patch={h:Math.max(0,Math.min(p.total-1,Math.floor(+v||1)-1))};
 if(kind==='date')patch.c=+v;
 if(kind==='end')patch.end=!!+v;
 if(['mode','start','layout','value','pivot','reduce'].includes(kind))patch[kind]=v;
 if(kind==='reduce')patch.agg={};
 if(['head','date','layout','pivot','value'].includes(kind))Object.assign(patch,{agg:{},weights:{},overrides:{}});
 const prop={unit:'overrides',aggregation:'agg',weight:'weights'}[kind];
 if(prop)patch[prop]={...p[prop],[j]:v};
 // Keep the form stable while the reader reviews changes to large sheets.
 const page=host;page.setAttribute('aria-busy','true');
 try{
  const next=await reader.run({type:'describe',i:p.i,patch});
  if(idx!==readIndex)return;
  pending[index]={...next,expanded,enabled:p.enabled};
  states[key].note='';render(key);
 }catch(err){if(idx===readIndex){states[key].note=err.message;render(key)}}
 finally{page.removeAttribute('aria-busy')}
}
function csv(rows,name){
 let t=rows.map(row=>row.map(v=>'"'+(typeof v==='string'&&/^\s*[+\-=@]/.test(v)?"'":'')+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n');
 let a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF',t],{type:'text/csv;charset=utf-8'}));a.download=name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
function exportPair(type){
 let {d,rows,rank,selected:q}=lastRun,s=state,
 metadata=[['Source',d.name],['Method',s.method],['Range',s.from,s.to],['Control',d.fields[s.control]?.name],['Omitted',...s.omit],['Excluded fields',...s.exclude.map(i=>d.fields[i]?.name)],['Tests',lastRun.all.filter(v=>finite(v.r)).length],['Minimum |r|',s.min],['Search',s.filter],...d.sources.map(v=>['Sheet',v])];
 if(type==='csv')csv([...metadata,['X','Y','Lag weeks','Pairs','r','Adjusted q','CI low','CI high','Raw fit delta Y','Review'],...rank.map(v=>[d.fields[v.i].name,d.fields[v.j].name,v.lag,v.n,v.r,v.q,...(v.ci||[null,null]),v.diff,mark(v)])],'Relationships');
 else if(q)csv([...metadata,['Lag',q.lag],['Label X',d.fields[q.i].name,'Label Y',d.fields[q.j].name,'Adjustment'],...paired(rows,q.i,q.j,q.lag,s.method,s.control,s.omit).map(p=>[p.label,p.x,p.label2,p.y,s.control!==''?p.z:null])],'Observations')
}
function change(key,e){
 choose(key);
 let el=e.target,k=el.dataset.key,v=el.type==='checkbox'?el.checked:el.value;if(!k)return;
 let s=state,m=k.match(/^(use|head|date|end|unit|layout|mode|pivot|value|start|reduce|aggregation|weight)(\d+)(?:_(-?\d+))?$/);
 if(key==='tracking'&&['metric','compare','from','to','window','holiday','band'].includes(k)){s.note='';s.query='';if(k==='holiday'||k==='from'||k==='to')s.askedEvents=[]}
 if(k==='load'){if(el.files.length)load([...el.files],key);return}
 if(m)return revise(key,+m[2],m[1],m[3],v);
 else if(k==='active')reset(key,v);
 else if(/^metric\d/.test(k)){let i=+k.slice(6);s.exclude=v?s.exclude.filter(x=>x!==i):uniq([...s.exclude,i]);s.open=true}
 else {s[k]=['window','band','min','tolerance'].includes(k)?Number(v):v;if(k==='metric'&&v===s.compare)s.compare='';if(k!=='branch')s.pin='';if(k==='filter'&&e.type==='change')return}
 render(key)
}
function act(key,k,v){
 choose(key);
 let s=state,d=stores.get(s.active);s.note='';
 try{
 if(k==='moreTests')s.limit=(s.limit||75)+150;
 if(k==='paths')s.paths=(s.paths||8)+24;
 if(k==='preset'){
  s.pin='';s.branch='';s.filter='';s.limit=75;s.min=0;s.sort='strength';s.lag=0;s.method='Pearson';s.control='';
  if(v==='all')s.target='*';
  if(v==='cash'){const i=d.fields.findIndex(f=>/cash|consumer appointment/i.test(f.name));s.target=String(i);s.exclude=s.exclude.filter(k=>k!==i)}
  if(v==='timing')s.lag='scan';
  if(v==='changes')s.method='Weekly change';
 }
 if(k==='cancel'){discard()}
 if(k==='saveFormat'){
  for(let p of pending.filter(p=>p.enabled&&p.fields.length)){
   localStorage.setItem(headerFingerprint(p.header),JSON.stringify(planFor(p)));
   p.restored=true
  }
  s.note='Saved date columns, week conventions and unit overrides for matching header rows.'
 }
 if(k==='confirm'){confirmInput().catch(()=>{});return}
 if(k==='remove'){stores.delete('file');stopRun();lastRun={};repaint();return}
 if(k==='ten'){let last=d.rows.filter(r=>s.incl||!r.partial).at(-1);if(last){s.to=iso(last.t);s.from=iso(last.t-63)}}
 if(k==='range')s.from=s.to='';
 if(k==='event'){let name=prompt('Event name'),t=name?parseDay(prompt('Date (YYYY-MM-DD)')):null;if(name&&finite(t)){s.eventList.push({name,t});s.holiday='';s.mode='holiday'}}
 if(k==='clearEvents')s.eventList=[];
 if(k==='mode'){s.mode=v;s.query='';s.holiday='';s.askedEvents=[];s.direction=''}
 if(k==='ten'||k==='range'){s.query='';s.holiday='';s.askedEvents=[];s.direction=''}
 if(k==='field'){s.metric=v;if(s.compare===v)s.compare=''}
 if(k==='go'){
 reset('analytics',s.active);Object.assign(states.analytics,{from:s.from,to:s.to,metric:s.metric,target:String(+s.metric||0),incl:s.incl});
 render('analytics');window.signalNavigate?.('correlations');return
 }
 if(k==='dataCSV'){csv([['Source',d.name],...d.sources.map(v=>['Sheet',v]),['Observation','Partial',...d.fields.map(f=>f.name+(f.u?' ('+f.u+')':''))],...getRows(d,s).map(r=>[r.label,r.partial,...d.fields.map((_,i)=>r.v[i])])],'Signal-observations');return}
 if(k==='group'){let ids=d.fields.map((f,i)=>f.g===v?i:-1).filter(i=>i!==-1);s.exclude=ids.every(i=>s.exclude.includes(i))?s.exclude.filter(i=>!ids.includes(i)):uniq([...s.exclude,...ids]);s.open=true}
 if(k==='all'||k==='none'){s.exclude=k==='none'?d.fields.map((f,i)=>i):[];s.open=true}
 if(k==='target'){s.target=v;s.pin='';s.branch='';s.filter=''}
 if(k==='pin')s.pin=v;
 if(k==='branch')s.branch=v;
 if(k==='resetBranch')s.branch='';
 if(k==='omit')s.omit=s.omit.includes(v)?s.omit.filter(l=>l!==v):[...s.omit,v];
 if(k==='restoreObs')s.omit=[];
 if(k==='csv'||k==='pairCSV'){exportPair(k);return}
 if(k==='save'){
 let saved={...s,omit:[],note:'',eventList:[]};localStorage.setItem(persistKey+'.'+s.active,JSON.stringify({s:saved,fields:d.fields.map(f=>f.name)}));s.note='View saved locally for this source. Observation exclusions stay in the current session.'
 }
 if(k==='restore'){
 let saved=JSON.parse(localStorage.getItem(persistKey+'.'+s.active)||'null');if(!saved||JSON.stringify(saved.fields)!==JSON.stringify(d.fields.map(f=>f.name)))throw Error('No view saved for these metrics.');
 Object.assign(s,saved.s);s.note='Restored saved filters.'
 }
 }catch(e){s.note=e.message}
 render(key);
 if(k==='pin')host.querySelector('[data-evidence]')?.scrollIntoView({block:'start',behavior:'smooth'});
 if(k==='omit'){let el=host.querySelector('[data-evidence] details');if(el)el.open=true}
}
// This is a local question parser. It only selects controls and measured
// observations, so coach queries do not leave the device.
function ask(key,e){
 choose(key);e.preventDefault();
 const s=state,d=stores.get(s.active);s.query=e.target.elements.ask.value.trim();
 const q=s.query.toLowerCase().replace(/[’']/g,'').replace(/\bxmas\b/g,'christmas').replace(/\b4th of july\b/g,'independence day');
 const years=uniq((q.match(/\b(?:19|20|21)\d{2}\b/g)||[]).map(Number)).sort();
 const match=q.match(/\b(?:last|past|recent)\s+(\d+)\s+(weeks?|months?|years?)\b/);
 const all=d.rows.filter(r=>s.incl||!r.partial);
 if(match&&all.length){
  const t=all.at(-1).t,count=Math.min(5200,Math.max(1,+match[1]));
  let from=t-(count-1)*7;
  if(!match[2].startsWith('week')){
   const then=new Date(t*day);
   then.setUTCDate(1);then.setUTCMonth(then.getUTCMonth()-(match[2].startsWith('year')?12*count:count)+1);
   from=Math.max(toDay('1900-01-01'),then.getTime()/day);
  }
  s.to=iso(t);s.from=iso(Math.max(all[0].t,from));
 }else if(years.length){
  s.from=years[0]+'-01-01';s.to=years.at(-1)+'-12-31';
 }else if(/all (history|years|weeks)|full (history|range)|entire/.test(q))s.from=s.to='';
 const rows=getRows(d,s);
 if(!rows.length){
  s.note='No observations fall in the requested range. Returning to the available dates.';
  s.from=s.to='';s.askedEvents=[];s.holiday='';render(key);return;
 }
 const directions=[/fall|drop|slow|declin|decreas|down|shr[iu]nk|losing|lost/,/grow|ris[ei]|increas|upward|climb|gain|went up|grew/];
 s.direction=directions[0].test(q)&&!directions[1].test(q)?'fall':directions[1].test(q)&&!directions[0].test(q)?'rise':'';
 const knownEvents=uniq(holidays(rows[0].t,rows.at(-1).t).map(h=>h.name));
 const named=knownEvents.filter(n=>q.includes(n.toLowerCase())&&!n.endsWith(' observed'));
 const requested=/christmas|thanksgiving|new year|juneteenth|memorial day|easter|independence day|labor day|black friday|presidents day|veterans day|mlk day/.test(q);
 s.holiday=named.length===1?named[0]:'';
 s.askedEvents=named.length>1?named:[];
 if(requested&&!named.length)s.askedEvents=['-'];
 let noteText=requested&&!named.length?'The requested event is outside this range. ':'';
 const period=q.match(/(\d+)\s*weeks?\s+(?:each side|either side|before|around)/);
 if(period)s.band=Math.max(1,Math.min(4,+period[1]));
 const mode=[['holiday',requested||named.length>0||/holida|festival|event/.test(q)],
  ['halves',/half|halves|quartile|median|percentile/.test(q)],['runs',/longest|streak|run|consecutive/.test(q)],
  ['noise',/random|variab|erratic|volatil|unpredict|unstable|bounc/.test(q)],
  ['peaks',/season|month|peak|quarter|recover|highest|lowest|annual|by year/.test(q)],
  ['weekly',!!s.direction||/chang|today|now|trend|current|compar|fastest|lately|recent/.test(q)]].find(x=>x[1]);
 s.mode=mode?.[0]||'weekly';
 const before=s.window;
 if(s.mode==='weekly'&&rows.length<2*s.window&&rows.length>=2){
  s.window=[4,3,2,1].find(n=>n*2<=rows.length)||1;
  if(before!==s.window)noteText+='Using '+s.window+'-week windows for this shorter range. ';
 }
 const tokens=v=>v.toLowerCase().replace(/[’']/g,'').split(/[^a-z0-9]+/).map(x=>x.replace(/s$/,'')).filter(w=>w.length>=3);
 const words=tokens(q),hits=[];
 const weak=new Set(['the','and','rate','week','total','number','month','average','for','percent','count']);
 d.fields.forEach((f,i)=>{
  const keys=tokens(f.name),alias=/consumer appointment|cash/i.test(f.name)&&/\bcash\b/.test(q);
  const matching=keys.filter(w=>!weak.has(w)&&words.includes(w));
  const exact=q.indexOf(f.name.toLowerCase());
  const score=exact>=0?5+keys.length:alias?4:matching.length;
  if(score)hits.push({i,score,at:exact>=0?exact:alias?q.indexOf('cash'):q.indexOf(matching[0])});
 });
 hits.sort((a,b)=>b.score-a.score||a.at-b.at);
 const compare=hits.length>1&&/\b(?:and|with|against|vs|versus|compare|between)\b/.test(q);
 const direct=hits.length===1||hits.length&&hits[0].score>hits[1].score||compare;
 if(direct){
  const pick=hits.slice(0,compare?2:1).sort((a,b)=>a.at-b.at);
  s.metric=String(pick[0].i);s.compare=compare?String(pick[1].i):'';
 }else{
  s.compare='';
  const rank=d.fields.map((f,i)=>({i,...summarize(series(rows,i),s.window,rows.at(-1).t,s.tolerance/(f.u==='%'?100:1))}));
  const eligible=rank.filter(x=>x.pts.length>=2);
  const score=x=>s.mode==='noise'?x.rel:s.mode==='runs'?s.direction==='fall'?x.bestDown?.n:s.direction==='rise'?x.bestUp?.n:Math.max(x.bestUp?.n||0,x.bestDown?.n||0):
   s.mode==='weekly'&&x.first&&finite(x.delta)?(s.direction==='fall'?-x.delta:s.direction==='rise'?x.delta:Math.abs(x.delta))/Math.abs(x.first):null;
  const ranked=by(x=>-score(x),eligible.filter(x=>finite(score(x))&&score(x)>0));
  if(ranked.length&&!hits.length){
   s.metric=String(ranked[0].i);
   noteText+=s.mode==='weekly'?'Showing the largest relative '+(s.direction||'change')+'. ':s.mode==='noise'?'Showing the largest typical relative movement. ':'Showing the longest uninterrupted run. ';
  }else if(s.mode==='weekly'&&!ranked.length&&s.direction)noteText+='No measurable '+s.direction+' in the selected comparisons. ';
  if(hits.length>1)noteText+='Several metrics matched. Check the metric selector. ';
 }
 s.note=noteText+(mode||direct?'Selected ':'Choose a view above to refine the question. Selected ')+d.fields[+s.metric||0].name+
  (s.compare!==''?' and '+d.fields[+s.compare].name:'')+'.';
 render(key);
}
function mount(trackingRoot,analyticsRoot){
 Object.assign(roots,{tracking:trackingRoot,analytics:analyticsRoot});
 for(let [key,el] of Object.entries(roots)){
  if(!el||el.dataset.stMounted)continue;el.dataset.stMounted='1';
  el.addEventListener('change',e=>change(key,e));
  el.addEventListener('keydown',e=>{if(e.target.dataset.key==='filter'&&e.key==='Enter'){states[key].filter=e.target.value;render(key)}});
  el.addEventListener('submit',e=>ask(key,e));
  el.addEventListener('click',e=>{let b=e.target.closest('[data-act]');if(b)act(key,b.dataset.act,b.dataset.val)});
  el.addEventListener('dragover',e=>e.preventDefault());
  el.addEventListener('drop',e=>{e.preventDefault();if(e.dataTransfer.files.length)load([...e.dataTransfer.files],key)});
 }
 repaint()
}
window.SignalTrends={mount,focusPerformance,
 boardActive:()=>states.analytics.active==='selection'&&stores.has('selection')&&!!roots.analytics&&!roots.analytics.closest('[hidden]'),
 loadDemo:file=>load([file],'tracking',true),show:render,setData(id,data,defer=false){
 let old=stores.get(id);setData(id,data);
 let d=stores.get(id);if(old&&(!d||old.fields.map(f=>f.name).join('|')!==d.fields.map(f=>f.name).join('|'))){
  for(let k of ['tracking','analytics'])if(states[k].active===id)reset(k,d?id:'');
 }
 if(activeRun?.data===old&&old&&old!==d)stopRun();
 if(lastRun.d?.id===id)lastRun={};
 if(!defer)repaint();
  return !!d;
 },select(id,key='analytics',field){
  const d=stores.get(id);if(!d||!['analytics','tracking'].includes(key))return false;
  reset(key,id);
  if(field&&key==='analytics'){
   const target=d.fields.findIndex(f=>f.name===field);
   states[key].target=target<0?'*':String(target);
   if(target<0)states[key].note=field+' is unavailable in this selection. Showing all measured pairs.';
  }
  render(key);return true;
 }};
})();

