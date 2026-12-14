/* Supporting rows for a completed study. Never look up current worksheet data
   when inspecting a saved result. Build the tables only when Dig is opened. */
(function(root){
'use strict';
const E=root.ResearchImpact,D=root.AllStarDatedStats,finite=Number.isFinite;
const distinct=a=>[...new Set(a.filter(Boolean))];
const fields=v=>[v||[]].flat().filter(f=>typeof f==='string'&&f);
function inputSpec(m){
  const rate=['pooled_rate','representative_rate'].includes(m.mode);
  const n=fields(m.numerator||(rate&&m.field)),d=fields(m.denominator||(rate&&m.percentOfField));
  const names=distinct([...n,...d,...fields(m.field),...fields(m.percentOfField),
    ...Array.from(String(m.expression||'').matchAll(/\[([^\]]+)\]/g),a=>a[1]),
    ...(Array.isArray(m.components)?m.components.flatMap(c=>fields(c?.field)):[])]);
  return {names,n,d};
}
const cell=v=>v==null||typeof v==='number'&&!finite(v)?null:typeof v==='number'||typeof v==='boolean'?v:String(v);
const number=v=>D.cell(v,{kind:'number',nonnegative:false}).value;
const ratio=(a,b)=>finite(a)&&b>0?100*a/b:null;
const key=v=>E.fold(v)||'unassigned';
function activityFields(q,events){
  const names=distinct([...(q.filters||[]).flatMap(r=>r.fields),...E.phraseRules(q).flatMap(r=>r.fields),
    ...fields(q.field),...fields(q.den),...(q.recordFields||[]),...(q.columns||[])]);
  if(!names.length){
    const headers=Object.keys(events.find(e=>e.raw)?.raw||{}).filter(k=>!k.startsWith('_'));
    names.push(...headers.filter(k=>/desc|comment|note|coaching type|behavior|action plan|topic/i.test(k)));
    if(!names.length)names.push(...headers.filter(k=>![q.personField,q.coachField,q.activityDate].includes(k)).slice(0,8));
  }
  return names;
}
// Group membership for scored rows normally refers to the first matching
// session. For activity dimensions, inspect all matching sessions in that group.
function selection(q,groups){
  if(!groups)return {};
  const part=new Set(),paths=new Map();
  for(const row of groups){
    for(const e of row.part)part.add(e);
    const path=row.path.map(key);
    if(!paths.has(path.length))paths.set(path.length,new Set());
    paths.get(path.length).add(JSON.stringify(path));
  }
  if(!q.stats.length)return {part,accept:e=>part.has(e)};
  if(q.keys.some(k=>k==='assigned'||k==='frequency'||k.startsWith('s:'))){
    const ids=new Set([...part].map(e=>e.id));
    return {part,accept:e=>ids.has(e.id)};
  }
  function matches(e,level,path){
    for(const value of E.dimensions(e,q.keys[level])){
      const next=path.concat(key(value));
      if(paths.get(next.length)?.has(JSON.stringify(next))||next.length<q.keys.length&&matches(e,level+1,next))return true;
    }
    return false;
  }
  return {part,accept:e=>matches(e,0,[])};
}
function activityTable(q,events,label){
  const names=activityFields(q,events),isRate=q.count==='ratio',isFormula=q.count==='formula';
  const types=events.some(e=>e.match?.types?.length),hits=events.some(e=>e.match?.hits?.length);
  return {
    title:'Matching activity',source:label(q.source),items:events,
    headers:['Representative','Coach','Activity date',...(types?['Phrase / type']:[]),...(hits?['Matched words']:[]),
      ...names,...(isRate?['Row rate %','Status']:isFormula?['Calculated value']:[]),'Source row'],
    values(e,phrase){
      const matches=phrase?e.match?.matches?.find(m=>m.name===phrase):null;
      const value=ratio(e.n,e.d);
      return [e.rep,e.coach,E.date(e.t),...(types?[phrase||e.match.types.join(' · ')]:[]),
        ...(hits?[(matches||e.match).hits.join(' · ')]:[]),...names.map(n=>e.raw[n]),
        ...(isRate?[value,finite(value)?'Included':'Missing number or invalid denominator']:isFormula?[e.numeric]:[]),
        e.raw._riRow??e.raw._dsRow??e.rowNumber];
    },
    highlight:headersIndex=>headersIndex>=3+Number(types)+Number(hits)&&headersIndex<3+Number(types)+Number(hits)+names.length
  };
}
function windows(w,timing){
  const list=[];
  for(const p of w.before)list.push([p,'Before']);
  if(w.at&&!w.after.includes(w.at)&&!w.skipped.includes(w.at))list.push([w.at,'Reference only']);
  for(const p of w.after)list.push([p,timing==='around'?'After':'Matched']);
  for(const p of w.skipped)list.push([p,'Skipped']);
  if(!list.length)list.push([null,'Missing']);
  return list;
}
function statTable(q,stat,items,label){
  const spec=items.find(x=>x.point?.inputs)?.point.inputs.spec||inputSpec(stat);
  const {names,n,d}=spec,rate=n.length&&d.length,types=items.some(x=>x.e.match?.types?.length);
  const legacy=items.some(x=>x.point&&!x.point.inputs);
  const component=(values,cols)=>{
    const a=cols.map(k=>number(values[names.indexOf(k)]));
    return a.every(finite)?a.reduce((s,x)=>s+x,0):null;
  };
  return {
    title:'Statistic inputs',source:label(stat.source),items,legacy,
    headers:['Representative','Coach','Activity date',...(types?['Phrase / type']:[]),'Window','Statistic date',...names,
      ...(rate?['Row rate %']:[]),'Period value'+(stat.kind==='percentage'?' %':''),'Status','Statistic coach','Source row','Activity row'],
    values({e,point:p,line,window,issue},phrase){
      const saved=p&&!p.inputs;
      const values=line?line.slice(2):names.map(k=>saved&&n.length===1&&n[0]===k?p.n:saved&&d.length===1&&d[0]===k?p.d:null);
      const rowRate=rate&&line?ratio(component(values,n),component(values,d)):null;
      const other=p?.inputs?.latest!=null&&p.inputs.rows[p.inputs.latest]!==line;
      const date=line?.[1],sourceDate=typeof date==='string'&&/^\d{5}$/.test(date)?E.date(D.day(Number(date))):date;
      const note=distinct([saved?'Saved period only':'',window==='Reference only'?'Excluded from comparison':'',
        p?.reason,issue,other?'Not the latest row':'',rate&&line&&!finite(rowRate)?'Invalid rate inputs':'']).join(' · ');
      return [e.rep,e.coach,E.date(e.t),...(types?[phrase||e.match?.types?.join(' · ')]:[]),window,
        sourceDate??E.date(p?.t),...values,...(rate?[rowRate]:[]),p?.value,note,p?.coach,line?.[0],e.raw?._riRow??e.raw?._dsRow??e.rowNumber];
    },
    highlight:()=>false
  };
}
function open({host,q,result,groups,title,label,pause,valid,control=false,recordMatch,initialPhrase}){
  const h=v=>esc(String(v??'')),dialog=document.createElement('dialog');
  const scoring=q.count==='phrases',comp=q.stats.length>0;
  const selector=(name,caption)=>'<label>'+caption+'<select data-dig="'+name+'"></select></label>';
  const find=k=>dialog.querySelector('[data-dig="'+k+'"]');
  let active=control||comp&&!scoring&&!q.filters.length&&!q.types.length?1:0;
  let page=0,generation=0,timer;
  const tables=[],queries=['',''],pagesize=40;
  const activity=[],anchors=[],reps=new Set(),coaches=new Set(),phrases=new Set();
  const live=()=>dialog.open&&dialog.isConnected&&valid();
  const ready=()=>live()&&tables[active];
  host.querySelector('dialog')?.remove();
  dialog.className='ri-dig';dialog.setAttribute('aria-label','Dig into results');
  dialog.innerHTML='<header><div><small>RESEARCH &nbsp; / &nbsp; DIG</small><h2>'+h(title)+'</h2></div>'+
    '<button type="button" class="primary" data-dig="export" disabled>Export Excel</button>'+
    '<button type="button" data-dig="close">Close</button></header>'+
    '<div class="ri-dig-tools" hidden>'+selector('rep','Representative')+selector('coach','Coach')+selector('phrase',scoring?'Phrase':'Coaching type')+
    (comp?selector('stat','Statistic'):'')+'</div>'+
    '<div class="ri-dig-tabs" hidden><button type="button" data-dig="0">Matching activity</button>'+
    (comp?'<button type="button" data-dig="1">Statistic inputs</button>':'')+
    '<input type="search" aria-label="Search these rows" placeholder="Search these rows" data-dig="search"></div>'+
    '<p data-dig="hint"></p><div data-dig="grid"></div><footer><span data-dig="status" role="status">Loading supporting rows…</span>'+
    '<button type="button" data-dig="prev" disabled>Previous</button><button type="button" data-dig="next" disabled>Next</button></footer>';
  host.append(dialog);dialog.showModal();
  find('close').onclick=()=>dialog.close();
  dialog.onclose=()=>{clearTimeout(timer);dialog.remove()};
  const status=m=>{find('status').textContent=m};
  function fail(error){
    if(!live())return;
    status('Unable to finish. '+error.message);
    find('export').disabled=true;
  }
  function busy(message){
    status(message);
    for(const k of ['export','next','prev'])find(k).disabled=true;
  }
  function options(name,values,empty){
    const el=find(name);
    el.replaceChildren(new Option(empty,''));
    for(const v of [...values].sort((a,b)=>a.localeCompare(b)))el.add(new Option(v,v));
    el.parentElement.hidden=!values.size;
  }
  function register(e){
    if(e.rep)reps.add(String(e.rep));
    if(e.coach)coaches.add(String(e.coach));
    for(const name of e.match?.types||[])phrases.add(name);
  }
  function mark(v,hits){
    const s=String(v),words=distinct(hits||[]).filter(x=>s.toLowerCase().includes(x.toLowerCase()));
    if(!words.length)return h(s);
    const re=new RegExp('('+words.map(x=>x.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&')).join('|')+')','ig');
    return s.split(re).map((x,i)=>i%2?'<mark>'+h(x)+'</mark>':h(x)).join('');
  }
  function render(){
    if(!ready())return;
    const table=tables[active],rows=table.shown,phrase=find('phrase').value;
    const start=page*pagesize,end=Math.min(rows.length,start+pagesize);
    const header=table.headers.map(x=>'<th scope="col">'+h(x)+'</th>').join('');
    const body=rows.slice(start,end).map(row=>{
      const e=active?row.e:row;
      const terms=phrase?e.match?.matches?.find(m=>m.name===phrase)?.hits:null;
      return '<tr>'+table.values(row,phrase).map((raw,i)=>{
        const value=cell(raw);
        if(value==null||value==='')return '<td class="ri-empty-cell">—</td>';
        const long=table.highlight(i)&&typeof value==='string'||String(value).length>50;
        const text=typeof value==='number'?h(value.toLocaleString(undefined,{maximumFractionDigits:6})):long?mark(value,terms||e.match?.hits):h(value);
        return '<td'+(long?' class="ri-dig-text"':'')+'>'+text+'</td>';
      }).join('')+'</tr>';
    }).join('');
    find('grid').innerHTML=body?'<table><thead><tr>'+header+'</tr></thead><tbody>'+body+'</tbody></table>':
      '<p>No matching rows. Try changing the filters above.</p>';
    find('grid').scrollTop=0;
    find('hint').textContent=table.source+' · '+(active?
      (table.legacy?'Older result. Rows marked “Saved period only” lack individual inputs. Run research again to capture them. ':
        'Each input is listed by comparison. A shared period value can appear on several rows. '):
      'One row per matching activity. ')+(comp?'Excel includes all filtered rows from both tabs.':'Excel includes all filtered rows.');
    for(const [i,t] of tables.entries()){
      const tab=find(String(i));tab.setAttribute('aria-pressed',String(active===i));
      tab.textContent=t.title+' ('+t.shown.length.toLocaleString()+')';
    }
    find('prev').disabled=start===0;find('next').disabled=end===rows.length;
    find('export').disabled=!tables.some(t=>t.shown.length);
    status(rows.length?(start+1)+'–'+end+' of '+rows.length.toLocaleString()+' rows':'0 rows');
  }
  async function update(rebuild=false){
    const token=++generation;
    const current=()=>live()&&generation===token;
    const rep=find('rep').value,coach=find('coach').value,phrase=find('phrase').value;
    const idx=comp?Number(find('stat').value):0;
    busy('Loading supporting rows…');
    if(comp&&(rebuild||tables[1]?.idx!==idx)){
      const inputs=[];
      let i=0;
      for(const e of anchors){
        const w=e.w[idx];
        for(const [point,window] of windows(w,q.timing)){
          for(const line of point?.inputs?.rows||[null]){
            inputs.push({e,point,line,window,issue:w.issue});
            if(++i%2000===0){await pause();if(!current())return}
          }
        }
      }
      tables[1]=statTable(q,q.stats[idx],inputs,label);
      tables[1].idx=idx;
    }
    for(const [i,t] of tables.entries()){
      const query=E.fold(queries[i]),shown=[];
      let n=0;
      for(const row of t.items){
        if(++n%2000===0){await pause();if(!current())return}
        const e=i?row.e:row;
        if(rep&&String(e.rep)!==rep||coach&&String(e.coach)!==coach||phrase&&!e.match?.types.includes(phrase))continue;
        if(!query||E.fold(t.values(row,phrase).join(' ')).includes(query))shown.push(row);
      }
      t.shown=shown;
    }
    if(!current())return;
    page=0;render();
  }
  async function exportRows(){
    if(!live())return;
    const token=generation,phrase=find('phrase').value,tabs={};
    busy('Preparing Excel…');
    for(const [i,t] of tables.entries()){
      if(!t.shown.length)continue;
      const data=[t.headers.concat('Source',...(i?['Statistic']:[]))];
      for(const row of t.shown){
        data.push(t.values(row,phrase).map(cell).concat(t.source,...(i?[q.stats[t.idx].name]:[])));
        if(data.length%1500===0){await pause();if(!live()||token!==generation)return}
      }
      tabs[t.title]=data;
    }
    await pause();if(!live()||token!==generation)return;
    ResearchFiles.xlsx('Dig - '+title,tabs);
    render();status('Excel exported · all filtered rows');
  }
  async function load(){
    await pause();if(!live())return;
    const selected=selection(q,groups),recordIds=recordMatch?new Map():null;
    let i=0;
    if(!control)for(const e of result.events){
      if(++i%2000===0){await pause();if(!live())return}
      if(!e.match||selected.accept&&!selected.accept(e)||recordMatch&&!recordMatch(e))continue;
      if(recordIds){
        if(!recordIds.has(e.id))recordIds.set(e.id,new Set());
        for(const name of e.match.types)recordIds.get(e.id).add(name);
      }
      activity.push(e);register(e);
    }
    if(comp)for(const e of control?result.controls:result.anchors){
      if(++i%2000===0){await pause();if(!live())return}
      if(selected.part&&!selected.part.has(e))continue;
      if(recordIds&&(!recordIds.has(e.id)||scoring&&!e.match.types.some(name=>recordIds.get(e.id).has(name))))continue;
      anchors.push(e);register(e);
    }
    tables[0]=activityTable(q,activity,label);
    options('rep',reps,'All representatives');options('coach',coaches,'All coaches');
    options('phrase',phrases,scoring?'All phrases':'All types');
    if(initialPhrase&&phrases.has(initialPhrase))find('phrase').value=initialPhrase;
    if(comp){
      const stats=find('stat');
      q.stats.forEach((s,i)=>stats.add(new Option(s.name,String(i))));
      stats.value=String(q.focus||0);
      stats.onchange=()=>{active=1;queries[1]='';find('search').value='';update(true).catch(fail)};
    }
    for(const k of ['rep','coach','phrase'])find(k).onchange=()=>update().catch(fail);
    find('search').oninput=e=>{
      queries[active]=e.target.value;
      clearTimeout(timer);generation++;busy('Filtering…');
      timer=setTimeout(()=>update().catch(fail),150);
    };
    for(const i of comp?[0,1]:[0])find(String(i)).onclick=()=>{
      clearTimeout(timer);active=i;find('search').value=queries[i];update().catch(fail);
    };
    find('prev').onclick=()=>{page--;render()};
    find('next').onclick=()=>{page++;render()};
    find('export').onclick=()=>exportRows().catch(fail);
    if(control)find('0').hidden=true;
    for(const el of dialog.querySelectorAll('.ri-dig-tools,.ri-dig-tabs'))el.hidden=false;
    await update();
  }
  load().catch(fail);
}
root.ResearchDig={inputSpec,open};
})(window);
