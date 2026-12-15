/* Study-scoped name approvals. The roster defines the target spelling.
 * Logins, staff conflicts, and ambiguous directory links never use edit distance. */
(function(root){
'use strict';
const I=root.ResearchInputs,core=root.RetailBackOfficeCore,html=esc;
const text=v=>String(v??'').trim();
const prefix='ri-match-';
function options(q){
  if(!q.stats.length&&!q.peopleSource&&!q.roster&&!q.variableFilters?.length)return '';
  const saved=q.nameDecisions?.pairs||[],n=saved.filter(p=>p[1]).length;
  const tolerance=q.maxDifference??20;
  return '<details data-fold="matching"><summary>Review name differences'+(saved.length?' · '+n+' approved':tolerance?' · on':' · off')+'</summary>'+
    '<p>Exact names match automatically. Review close spellings before combining results. Usernames must match exactly. Choose a people sheet above to set the official names.</p>'+
    '<label>Maximum spelling difference (%)<input type="number" min="0" max="100" step="1" data-k="maxDifference" value="'+html(tolerance)+'"></label>'+
    '<small>Back Office uses 20%. Set 0 for exact matches only. Decisions are saved with this study.</small>'+
    (saved.length?'<button type="button" data-act="resetNames">Review again on next run</button>':'')+'</details>';
}
function review(host,rows,targets,label,stop){
  return new Promise((resolve,reject)=>{
    const d=document.createElement('dialog');
    d.id='ri-name-review';d.setAttribute('aria-labelledby','ri-name-heading');
    d.innerHTML='<header><small>RESEARCH &nbsp; / &nbsp; MATCH PEOPLE</small><h2 id="ri-name-heading">Review name differences</h2>'+
      '<p>Match to '+html(label)+'. Review once for all rows with the same spelling. Ties and competing suggestions need a decision.</p></header>'+
      '<div class="ri-row"><button type="button" id="ri-match-bulk" class="primary"></button><button type="button" id="ri-match-skip">Leave remaining separate</button><strong role="status"></strong></div>'+
      '<div id="ri-match-list"></div><datalist id="ri-match-names"></datalist>'+
      '<div class="ri-row"><button type="button" id="ri-match-cancel">Back to study</button><button type="button" id="ri-match-prev">Previous</button><small id="ri-match-page"></small><button type="button" id="ri-match-next">Next</button>'+
      '<button type="button" id="ri-match-apply" class="primary">Continue research</button></div>';
    const $=id=>d.querySelector('#'+prefix+id),pageSize=20,choices=new Map(),edits=new Map();
    const names=new Map([...targets.values()].map(p=>[p.name,p.id]));
    let page=0,done=false;
    function choice(r){
      return edits.has(r)?names.get(edits.get(r)):r.suggestion;
    }
    function summary(){
      const remain=rows.length-choices.size;
      const eligible=rows.filter(r=>!choices.has(r)&&r.suggestion&&choice(r)===r.suggestion).length;
      $('bulk').disabled=!eligible;$('bulk').textContent='Approve all suggestions ('+eligible+')';
      $('skip').disabled=!remain;$('apply').disabled=!!remain;
      d.querySelector('[role=status]').textContent=remain+' of '+rows.length+' unresolved';
    }
    function draw(){
      $('list').innerHTML=rows.slice(page*pageSize,(page+1)*pageSize).map((r,i)=>{
        const id=choices.get(r),selected=targets.get(id===undefined?r.suggestion:id);
        const label=edits.get(r)??selected?.name??'';
        const best=r.hits[0];
        return '<section><div><small>'+html(r.source)+' · '+r.count+' row'+(r.count===1?'':'s')+'</small><strong>'+html(r.name)+'</strong>'+
          '<small>'+html(r.suggestion?best.name+' · '+Number(best.difference.toFixed(1))+'% different':'Choose individually · '+r.hits.slice(0,3).map(h=>h.name).join(' / '))+'</small></div>'+
          '<label>Use name<input list="ri-match-names" autocomplete="off" aria-label="Match '+html(r.name)+'" value="'+html(label)+'" placeholder="Search names"></label>'+
          '<div class="ri-row"><button type="button" data-approve '+(!choice(r)||id?'disabled':'')+'>'+(id?'Approved':'Approve')+'</button>'+
          '<button type="button" data-separate '+(id===''?'disabled':'')+'>'+(id===''?'Kept separate':'Leave separate')+'</button></div></section>';
      }).join('');
      [...$('list').children].forEach((el,i)=>{
        const r=rows[page*pageSize+i],input=el.querySelector('input'),approve=el.querySelector('[data-approve]'),skip=el.querySelector('[data-separate]');
        const suggest=()=>{
          const query=input.value.toLowerCase();
          const list=new Set(r.hits.slice(0,6).map(h=>h.name));
          for(const name of names.keys()){
            if(name.toLowerCase().includes(query))list.add(name);
            if(list.size>=50)break;
          }
          $('names').innerHTML=[...list].map(name=>'<option value="'+html(name)+'"></option>').join('');
        };
        input.onfocus=suggest;
        input.oninput=()=>{
          edits.set(r,input.value);choices.delete(r);approve.disabled=!choice(r);approve.textContent='Approve';skip.disabled=false;skip.textContent='Leave separate';suggest();summary();
        };
        approve.onclick=()=>{if(choice(r)){choices.set(r,choice(r));draw()}};
        skip.onclick=()=>{edits.set(r,'');choices.set(r,'');draw()};
      });
      $('prev').disabled=page===0;$('next').disabled=(page+1)*pageSize>=rows.length;
      $('page').textContent='Page '+(page+1)+' of '+Math.ceil(rows.length/pageSize);
      summary();
    }
    $('bulk').onclick=()=>{
      for(const r of rows)if(!choices.has(r)&&r.suggestion&&choice(r)===r.suggestion)choices.set(r,r.suggestion);
      draw();
    };
    $('skip').onclick=()=>{for(const r of rows)if(!choices.has(r)){edits.set(r,'');choices.set(r,'')}draw()};
    $('prev').onclick=()=>{page--;draw();$('list').scrollTop=0};
    $('next').onclick=()=>{page++;draw();$('list').scrollTop=0};
    $('cancel').onclick=()=>d.close();
    $('apply').onclick=()=>{if(choices.size===rows.length&&!stop()){done=true;d.close()}};
    d.onclose=()=>{
      d.remove();
      if(done&&!stop())resolve(choices);
      else reject(new DOMException('Name review cancelled','AbortError'));
    };
    host.append(d);draw();d.showModal();
  });
}
// One edit can introduce or remove at most one distinct character on
// each side. A bit collision only costs an extra distance check.
function letters(key){
  let bits=0;
  for(let i=0;i<key.length;i++)bits|=1<<(key.charCodeAt(i)&31);
  return bits;
}
function possible(bits,limit){
  while(bits&&limit>0){bits&=bits-1;limit--}
  return !bits;
}
async function apply(q,people,host,scope,pause,stop,notice){
  const limit=Number(q.maxDifference??20);
  if(!Number.isFinite(limit)||limit<0||limit>100)throw Error('Enter a name difference between 0 and 100 percent.');
  const roster=q.peopleSource&&q.peopleName,primary=roster?q.peopleSource:q.source;
  if(!limit||!roster&&q.personMode!=='name')return;
  const base=roster?{source:primary,personField:q.peopleName}:q;
  const sources=new Map();
  const weekly=q.roster?[{source:q.roster,personMode:'name',personField:datedStatsConfig(q.roster).repField}]:[];
  const variables=(q.variableFilters||[]).filter(f=>f.level==='rep'||!f.coachField);
  for(const owner of [q,...q.stats,...weekly,...variables]){
    if(owner.personMode!=='name'||!owner.personField||people.fieldKey(owner)===people.fieldKey(base))continue;
    sources.set(people.fieldKey(owner),owner);
  }
  if(!sources.size)return;
  notice('Checking name differences…');
  const visible=allStarGlobalScopeMatcher(),targets=new Map(),byLength=new Map(),byKey=new Map();
  const allowed=new Set(root.ResearchImpact.list(q.personFilter).map(root.ResearchImpact.fold));
  const allowedName=p=>!allowed.size||[p.name,p.user].some(v=>v&&allowed.has(root.ResearchImpact.fold(v)));
  const add=p=>{
    if(!p?.id||!p.name||targets.has(p.id)||people.ambiguousIds.has(p.id)||!allowedName(p))return;
    const key=core.normalizeName(p.name);
    if(!key)return;
    const target={...p,key,bits:letters(key)};
    targets.set(p.id,target);
    if(!byLength.has(key.length))byLength.set(key.length,[]);
    byLength.get(key.length).push(target);
    if(!byKey.has(key))byKey.set(key,[]);
    byKey.get(key).push(target);
  };
  let i=0;
  if(roster){
    for(const [id,p] of people.directory)if(!id.startsWith('login:'))add(p);
  }else{
    for(const row of I.rows(q.source)){
      if(++i%1800===0)await pause();
      if(q.grain==='one'&&(row._riRow??i)!==q.oneRow)continue;
      add(people.identify(q,row[q.personField],row[q.coachField]));
    }
  }
  if(!targets.size)return;
  const basis=JSON.stringify([scope,people.fieldKey(base),q.peopleUser,limit,q.sheetRows,q.across]);
  const saved=new Map(q.nameDecisions?.basis===basis?q.nameDecisions.pairs:[]),pairs=[],unresolved=[];
  const applyChoice=(r,id)=>{
    pairs.push([r.key,id]);
    if(id){
      if(!people.aliases.has(r.field))people.aliases.set(r.field,new Map());
      people.aliases.get(r.field).set(r.id,targets.get(id));
    }
  };
  let last=performance.now();
  for(const [field,owner] of sources){
    const unique=new Map(),covered=new Set(),frequency=new Map(),pending=[];
    let rowIndex=0;
    for(const row of I.rows(owner.source)){
      if(++rowIndex%1800===0)await pause();
      if(owner===q&&q.grain==='one'&&(row._riRow??rowIndex)!==q.oneRow)continue;
      const name=text(row[owner.personField]);
      if(!name||I.sheet(owner.source)&&!visible({_rep:name,_team:row[owner.coachField]}))continue;
      const entry=people.resolve(name);
      if(!entry.id||people.ambiguousIds.has(entry.id))continue;
      if(targets.has(entry.id)||people.directory.has(entry.id)){covered.add(entry.id);continue}
      if(!unique.has(entry.id))unique.set(entry.id,{id:entry.id,name,source:I.label(owner.source),count:0,field});
      unique.get(entry.id).count++;
    }
    for(const r of unique.values()){
      const key=core.normalizeName(r.name);
      if(!key)continue;
      const exact=byKey.get(key);
      if(exact?.length===1){
        if(!people.aliases.has(field))people.aliases.set(field,new Map());
        people.aliases.get(field).set(r.id,exact[0]);continue;
      }
      const hits=[],bits=letters(key);
      for(const [length,candidates] of byLength){
        const edits=Math.floor(limit*Math.max(length,key.length)/100+1e-10);
        if(Math.abs(length-key.length)>edits)continue;
        for(let n=0;n<candidates.length;n+=250){
          const shortlist=candidates.slice(n,n+250).filter(p=>possible(bits&~p.bits,edits)&&possible(p.bits&~bits,edits));
          if(shortlist.length)hits.push(...core.findChoices(key,shortlist,limit));
          if(performance.now()-last>14){await pause();last=performance.now()}
        }
      }
      if(!hits.length)continue;
      hits.sort((a,b)=>a.difference-b.difference||a.name.localeCompare(b.name));
      r.key=JSON.stringify([field,r.id]);
      r.hits=hits.slice(0,8);
      const best=hits[0],tied=hits[1]&&Math.abs(hits[1].difference-best.difference)<1e-10;
      if(!tied&&!covered.has(best.id)){
        r.suggestion=best.id;
        frequency.set(best.id,(frequency.get(best.id)||0)+1);
      }
      pending.push(r);
    }
    for(const r of pending){
      if(frequency.get(r.suggestion)>1)r.suggestion=null;
      const prior=saved.get(r.key);
      if(prior===''||targets.has(prior))applyChoice(r,prior);
      else unresolved.push(r);
    }
  }
  if(unresolved.length){
    await pause();
    const decisions=await review(host,unresolved,targets,I.label(primary),stop);
    for(const [r,id] of decisions)applyChoice(r,id);
  }
  if(pairs.length)q.nameDecisions={basis,pairs};
  else delete q.nameDecisions;
}
root.ResearchNameReview={apply,options};
})(window);
