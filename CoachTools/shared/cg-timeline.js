/* The timeline uses the same gated cells as the report. Never bridge missing weeks. */
(function(root){
  'use strict';
  const weeks=typeof module==='object'&&module.exports?require('./coaching-gaps-week-alignment.js'):null;
  // Every person shares the same reporting calendar.
  const starts=new Map();
  function start(key){
    if(!starts.has(key)){
      const date=(weeks||root.CoachToolsGapsWeeks).weekStartFromKey(key);
      starts.set(key,date?date.getTime():NaN);
    }
    return starts.get(key);
  }
  const adjacent=(a,b)=>start(b.wk)-start(a.wk)===604800000;
  const threshold=10;
  const measured=c=>c?.hasData&&Number.isFinite(c.v);
  function movement(previous,current){
    if(!measured(previous)||!measured(current)||!adjacent(previous,current))return null;
    const points=(current.v-previous.v)*100;
    return Math.abs(points)+1e-9>=threshold?points:null;
  }
  function drop(previous,current){
    const change=movement(previous,current);
    return change<0?-change:null;
  }
  function plot(cells,goal){
    const values=cells.filter(measured).map(c=>c.v);
    if(!values.length)return '';
    if(Number.isFinite(goal))values.push(goal);
    const lo=Math.min(...values),hi=Math.max(...values),span=Math.max(.2,hi-lo);
    const y=v=>+(40-54*(v-(lo+hi)/2)/span).toFixed(2);
    let lines='',dots='',area='',grid='';
    const width=cells.length*100;
    cells.forEach((c,i)=>{
      const x=i*100+50,previous=cells[i-1];
      if(i)grid+='M'+(x-50)+' 0v80';
      if(!measured(c))return;
      const top=y(c.v),change=movement(previous,c);
      if(measured(previous)&&adjacent(previous,c)){
        const path='M'+(x-100)+' '+y(previous.v)+'L'+x+' '+top;
        area+=path+'V80H'+(x-100)+'Z';
        lines+='<path class="'+(change<0?'ct-fall':change>0?'ct-rise':'ct-line')+'" vector-effect="non-scaling-stroke" pathLength="1" d="'+path+'"/>';
      }
      dots+='<i class="ct-dot '+(c.isAbove?'ct-good':'ct-bad')+(change<0?' ct-ring':change>0?' ct-burst':'')+'" style="left:'+((i+.5)*100/cells.length)+'%;top:'+top+'px"></i>';
    });
    return '<div class="ct-plot" aria-hidden="true"><svg width="100%" height="80" viewBox="0 0 '+width+' 80" preserveAspectRatio="none">'+
      '<path d="'+grid+'" stroke="#dce7f2"/><path d="'+area+'" fill="#4797ed" opacity=".12"/>'+
      (Number.isFinite(goal)?'<path d="M0 '+y(goal)+'H'+width+'" stroke="#866420" stroke-dasharray="5 5" vector-effect="non-scaling-stroke"/>':'')+
      lines+'</svg>'+dots+'</div>';
  }
  function gain(points,previous,reached,high){
    const note='Up '+points.toFixed(1)+' percentage points from '+(previous.v*100).toFixed(1)+'% the previous week'+
      (reached?'. Reached goal':'')+(high?'. Highest measured result so far in this view':'');
    const flag='<path d="M5 22V3m0 1c6-5 9 5 16 0v11c-7 5-10-5-16 0Z"/>';
    const crown='<path d="M2 6l5 5 5-9 5 9 5-5-3 12H5Zm3 15h14"/>';
    const award=(icon,label)=>'<span><svg aria-hidden="true" viewBox="0 0 24 24">'+icon+'</svg>'+label+'</span>';
    return '<span class="ct-win" role="img" aria-label="'+note+'" title="'+note+'">'+
      '<span class="ct-gain"><svg aria-hidden="true" viewBox="0 0 24 20"><path d="M2 16l7-7 4 4 9-10m-9 0h9v9"/></svg>+'+points.toFixed(1)+' pp</span>'+
      (reached||high?'<span class="ct-awards">'+(reached?award(flag,'Goal met'):'')+(high?award(crown,'New high'):'')+'</span>':'')+'</span>';
  }
  function badges(cells){
    let highest=-Infinity;
    return cells.map((c,i)=>{
      if(!measured(c))return '';
      const high=c.v>highest+1e-12;
      highest=Math.max(highest,c.v);
      const previous=cells[i-1],change=movement(previous,c);
      if(change>0)return gain(change,previous,!previous.isAbove&&c.isAbove,high);
      return change<0?badge(cells,i):'';
    });
  }
  function badge(cells,i){
    const loss=drop(cells[i-1],cells[i]);
    if(!loss)return '';
    const note='Down '+loss.toFixed(1)+' percentage points from '+(cells[i-1].v*100).toFixed(1)+'% the previous week';
    return '<span class="ct-drop" role="img" aria-label="'+note+'" title="'+note+'"><svg aria-hidden="true" viewBox="0 0 24 20"><path d="M2 4l7 7 4-4 9 10m-8 0h8V9"/></svg>−'+loss.toFixed(1)+' pp</span>';
  }
  let observer;
  function animate(list){
    observer?.disconnect();
    if(!root.IntersectionObserver||root.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    observer=new IntersectionObserver((entries,watch)=>{
      for(const entry of entries)if(entry.isIntersecting){
        entry.target.classList.add('ct-arrive');
        watch.unobserve(entry.target);
      }
    });
    list.querySelectorAll('.ct-ring,.ct-fall,.ct-drop,.ct-rise,.ct-burst,.ct-gain').forEach(n=>observer.observe(n));
  }
  const api={drop,plot,badge,badges,animate};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.CGTimeline=api;
})(globalThis);
