// Compare each matched coach/representative/week to its own prior period
// and to other in-scope reps under that coach at the same anchor week.
(function(){
'use strict';
const html=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=x=>String(x??'').trim().toLowerCase().replace(/\s+/g,' ');
function identity(x){
 const s=norm(x.rep);
 if(!s||!norm(x.coach))return '';
 const p=s.split(',');
 const name=p.length===2?(p[1].trim()+' '+p[0].trim()):s;
 return JSON.stringify([norm(x.coach),name]);
}
const shift=(s,n)=>new Date(Date.parse(s+'T00:00:00Z')+86400000*n).toISOString().slice(0,10);
const rate=n=>Number.isFinite(n)?(100*n).toFixed(2)+'%':'—';
const pts=n=>Number.isFinite(n)?(n>0?'+':'')+(100*n).toFixed(2)+' pp':'—';
const count=n=>n.toLocaleString('en-US');
function render({stats=[],allStats,events=[],test=()=>true,kpi='Cash',confirmed=false}={}){
 const cash=kpi!=='Wipers',name=cash?'Cash':'Wipers',num=cash?'a':'w',den=cash?'o':'j';
 const people=new Map(),dates=new Map();
 function personId(row){
   let group=people.get(row.coach);
   if(!group){group=new Map();people.set(row.coach,group)}
   if(!group.has(row.rep))group.set(row.rep,identity(row));
   return group.get(row.rep);
 }
 const roster=new Map(),anchors=new Map(),matched=new Set(),weeks=new Map(),groups=new Map();
 for(const s of stats){
   const id=personId(s);if(!id||roster.has(id))continue;
   roster.set(id,s);
   const c=norm(s.coach);
   if(!groups.has(c))groups.set(c,[]);
   groups.get(c).push(id);
 }
 let missing=0,records=0;
 for(const e of events){
   if(!test(e))continue;
   records++;
   const id=personId(e);
   if(!roster.has(id)){missing++;continue}
   matched.add(id);
   const week=e.week||window.SignalEngine?.sunday(e.date);
   if(!week||!Number.isFinite(Date.parse(week+'T00:00:00Z'))){missing++;continue}
   const k=JSON.stringify([id,week]);
   if(!anchors.has(k))anchors.set(k,{id,week,n:0});
   anchors.get(k).n++;
 }
 const title='<div class="rs-panel" id="rs-outcomes"><div class="rs-heading"><h2>Team results after matching coaching · '+name+'</h2><button data-rs="history">Use all coaching dates</button></div><p>Comparing the three weeks before and after a session, excluding the coaching week.</p>';
 const noRows='<p>'+count(records)+' matching sessions · '+count(missing)+' without a matching in-scope coach, representative and week.</p>';
 if(!anchors.size)return title+noRows+'<p>Choose a search with documented sessions and matching weekly rep data. This comparison needs activity on both sides of a coaching week.</p></div>';
 for(const r of allStats||stats){
   const id=personId(r);if(!roster.has(id)||!(r[den]>0)||!Number.isFinite(r[num])||!Number.isFinite(r[den]))continue;
   if(!weeks.has(id))weeks.set(id,new Map());
   const m=weeks.get(id),pair=m.get(r.week)||[0,0];
   pair[0]+=r[num];pair[1]+=r[den];m.set(r.week,pair);
 }
 function pair(id,week){
   const data=weeks.get(id);if(!data)return null;
   if(!dates.has(week))dates.set(week,[-3,-2,-1,0,1,2,3].map(i=>shift(week,i*7)));
   const neighbors=dates.get(week);
   function side(sign){
     let n=0,d=0,w=0;
     for(let i=1;i<=3;i++){
       const v=data.get(neighbors[3+sign*i]);if(!v)continue;
       n+=v[0];d+=v[1];w++;
     }
     return {d,w,r:d?n/d:null};
   }
   const a=side(-1),b=side(1);
   if(!a.d||!b.d)return null;
   return {a,b,delta:b.r-a.r,weight:Math.min(a.d,b.d)};
 }
 const peers=new Map(),out=[];
 let before=0,after=0,total=0,matchedDelta=0,peerDelta=0,comparable=0,pairs=0,improved=0;
 for(const {id,week,n} of anchors.values()){
   const s=roster.get(id),c=norm(s.coach),x=pair(id,week),k=JSON.stringify([c,week]);
   if(!x)continue;
   if(!peers.has(k)){
     let w=0,v=0,size=0;
     for(const other of groups.get(c)){
       if(matched.has(other))continue;
       const y=pair(other,week);if(!y)continue;
       w+=y.weight;v+=y.delta*y.weight;size++;
     }
     peers.set(k,{size,delta:w?v/w:null});
   }
   const p=peers.get(k);
   total+=x.weight;before+=x.a.r*x.weight;after+=x.b.r*x.weight;
   if(x.delta>0)improved++;
   if(p.size){
     pairs++;comparable+=x.weight;matchedDelta+=x.delta*x.weight;peerDelta+=p.delta*x.weight;
   }
   out.push({s,x,p,week,n});
 }
 if(!out.length)return title+noRows+'<p>'+count(anchors.size)+' distinct representative-weeks matched, but none has measured '+name+' volume both before and after coaching. Supply weekly results within three weeks on each side. The coaching week is excluded.</p></div>';
 out.sort((x,y)=>y.week.localeCompare(x.week)||y.x.delta-x.x.delta);
 const metric=(v,label)=>'<div><b>'+v+'</b>'+label+'</div>';
 const summary='<div class="rs-summary">'+metric(rate(before/total),'Before')+metric(rate(after/total),'After')+metric(pts((after-before)/total),'Observed change')+metric(count(improved)+' / '+count(out.length),'Rep-weeks improved')+'</div>';
 const comparison=comparable?'<p><strong>Same-coach comparison</strong> · '+count(pairs)+' comparable rep-weeks. Matching coaching '+pts(matchedDelta/comparable)+' · peers with no recorded match '+pts(peerDelta/comparable)+' · difference <strong>'+pts((matchedDelta-peerDelta)/comparable)+'</strong>.</p>':'<p>No same-coach peers with measured volume on both sides and no recorded match in the selected dates.</p>';
 const line=(r)=>'<tr>'+[html(r.s.coach),html(r.s.rep),html(r.week),count(r.n),rate(r.x.a.r),rate(r.x.b.r),pts(r.x.delta),count(r.x.a.d)+' / '+count(r.x.b.d),r.x.a.w+' / '+r.x.b.w,pts(r.p.delta),count(r.p.size)].map(v=>'<td>'+v+'</td>').join('')+'</tr>';
 return title+summary+comparison+
 '<p>'+count(records)+' matching sessions · '+count(missing)+' unmatched · '+count(anchors.size-out.length)+' rep-weeks missing before or after volume. '+(confirmed?'':'Coaching coverage is unconfirmed. Missing records may hide sessions. ')+'Observed changes do not establish cause.</p>'+
 '<details><summary>Inspect '+count(out.length)+' measured rep-weeks and method</summary>'+
 '<p>One result per coach, representative and matching week. Pool available volume in the three weeks before and after, excluding the coaching week. '+(allStats?'Outcome weeks may extend beyond the session date filter. ':'')+'Weight both sides by the smaller volume. For each anchor, compare peers under the same coach in the same weeks with no search match in the filtered period. Average those peer changes using the same anchor weights. Windows may overlap.</p>'+
 '<div class="rs-scroll"><table><thead><tr>'+['Coach','Representative','Week of','Sessions','Before','After','Change',cash?'Opps before / after':'Jobs before / after','Weeks before / after','Peer change','Peers'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+out.slice(0,300).map(line).join('')+'</tbody></table></div>'+(out.length>300?'<p>Showing the latest 300 rows. Narrow the dates for earlier matches.</p>':'')+'</details></div>';
}
window.SignalImpact={render};
})();
