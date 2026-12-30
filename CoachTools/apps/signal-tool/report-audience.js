/* Keep the native grouping model, region controls, snapshots and rollups.
   Bulk selection commits once so a long list does not rebuild the report per name. */
(function(root){
 'use strict';
 const $=s=>document.querySelector(s);
 const el=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text!=null)n.textContent=text;return n};
 const button=(text,action,title)=>{const b=el('button','sa-action',text);b.type='button';b.dataset.audience=action;if(title)b.title=title;return b};
 const folded=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().trim();
 function bind(dataset,ui){
  const slot=$('#rsAudienceHost'), col=$('#rsReportGrouping');
  if(!slot||!col||slot.dataset.enhanced)return;
  slot.dataset.enhanced='true';
  const cfg=ui.config, mode=$('#workspaceGroupMode'), list=slot.querySelector('.rs-group-list');
  const id=SignalGrouping.columnId(dataset,cfg), options=[...col.options];
  const directorColumns=options.filter(o=>o.value&&/\b(?:e[\s-]?)?directors?\b/i.test(o.textContent.replace(/_/g,' ')));
  const groupLabel=SignalGrouping.groupLabel(dataset,cfg)||'Group';
  const name=/director/i.test(groupLabel)?'director':/coach/i.test(groupLabel)?'coach':/leader/i.test(groupLabel)?'leader':'group';
  const plural=name==='coach'?'coaches':name+'s';
  const title=slot.closest('.rs-audience').querySelector('h3');
  if(title)title.textContent=id?'Choose '+plural:'Who should appear in this report?';
  const field=col.closest('label');
  if(mode){const grid=el('div','sa-config');field.before(grid);grid.append(field,mode.closest('label'))}
  if(directorColumns.length&&directorColumns.every(o=>o.value!==id)){
   const wrap=el('div','sa-suggestion');
   wrap.append(el('span','','Available in your data'));
   for(const item of directorColumns){
    const b=button('Group by '+item.textContent,'use-director');
    b.onclick=()=>{col.value=item.value;col.dispatchEvent(new Event('change',{bubbles:true}))};wrap.append(b);
   }
   (field.closest('.sa-config')||field).after(wrap);
  }
  if(!mode||!list)return;
  mode.options[0].textContent='Everyone · separate sections';
  mode.options[1].textContent='Selected '+plural+' · separate sections';
  mode.options[2].textContent='Combined total · one rollup per region';
  const checks=[...slot.querySelectorAll('input[data-workspace-group]')];
  const old=cfg.groupValue!=null&&cfg.groupValue!=='*'?[cfg.groupValue]:Array.isArray(cfg.groupValues)?cfg.groupValues:cfg.selectedGroups;
  let requested=null;
  if(Array.isArray(old)){
   const resolve=SignalNames.resolver(dataset,id);
   requested=new Set(old.map(v=>folded(resolve(typeof v==='object'?v.name||v.value||v.id:v))));
   for(const input of checks)input.checked=requested.has(folded(input.dataset.workspaceGroup));
   if(mode.value==='all')mode.value='selected';
  }
  const controls=el('div','sa-controls'), summary=$('#rsAudienceSummary'),count=$('#rsGroupCount');
  list.open=true;
  list.querySelector('summary').firstChild.textContent='Choose by name ';
  const search=$('#rsGroupSearch')||el('input','');
  search.id='rsGroupSearch';search.type='search';search.placeholder='Find '+plural+'…';search.setAttribute('aria-label','Search '+plural);
  const oldLabel=search.closest('label'), matches=$('#rsGroupMatches')||el('p','');
  matches.id='rsGroupMatches';matches.setAttribute('role','status');matches.hidden=true;
  const all=button('Select all','all'), none=button('Clear','none'), add=button('Add results','add'), remove=button('Remove results','remove');
  controls.append(search,all,none,add,remove);oldLabel?.remove();
  slot.querySelector('.detected-groups').before(controls,matches);
  const build=$('#buildDailyBtn'), message=$('.rs-build strong'), extra=$('.rs-build p');
  const rows=checks.map(input=>{
   const label=input.closest('label'), box=el('div','sa-person'), raw=input.dataset.workspaceGroup;
   label.before(box);box.append(label);
   const only=button('Only','only','Select only '+raw);
   only.setAttribute('aria-label','Select only '+raw);box.append(only);
   only.onclick=()=>apply(item=>item===input);
   label.querySelector('small').textContent=label.querySelector('small').textContent.replace('observations','rows');
   return {input,box,key:folded(raw),raw};
  });
  function filter(){
   const query=folded(search.value), terms=query.split(/\s+/);
   let visible=0;
   for(const row of rows){row.box.hidden=!terms.every(t=>row.key.includes(t));if(!row.box.hidden)visible++}
   matches.hidden=!query;
   matches.textContent=visible?visible+' '+(visible===1?'match':'matches')+' · Other selections stay in place.':'No matching '+plural+'. Try another spelling.';
   add.hidden=remove.hidden=!query;add.disabled=remove.disabled=!visible;
  }
  function sync(){
   const picked=rows.filter(r=>r.input.checked),n=picked.length;
   const combined=mode.value==='combined';
   for(const row of rows)row.box.classList.toggle('sa-picked',row.input.checked);
   count.textContent=n+' of '+rows.length+' selected';
   const names=picked.slice(0,5).map(row=>row.raw).join(', ')+(n>5?' and '+(n-5)+' more':'');
   const missing=requested&&n<requested.size;
   const error=!n?'Select at least one '+name+' to build.':missing?'Some saved names are unavailable. Review the selection or select all.':'';
   if(build)build.disabled=!!error;
   summary.classList.toggle('sa-warning',!!error);
   summary.textContent=error||(combined?'Combined rollup for ':'Separate sections for ')+names+'.';
   if(message)message.textContent=error?'Review your selection':combined?'Combined report':n+' '+(n===1?name:plural)+' selected';
   if(extra)extra.textContent=error||((combined?'Uses your existing aggregation rules.':'Each selection gets its own comparison.')+(dataset.regionColumnId?' Your region filter also applies.':''));
   const context=$('#activeDatasetContext>div:first-child');
   if(context){
    const part=[...context.children].find(node=>/selected groups|^All \d+ groups|^Combined · |^Included · /.test(node.textContent.trim()));
    if(part)part.textContent='Included · '+n+' '+(n===1?name:plural)+(combined?' together':'');
   }
   none.disabled=!n;all.disabled=rows.length===0;
  }
  function apply(test,wholeDataset=false){
   for(const row of rows)row.input.checked=test(row.input,row.box.hidden);
   commit(wholeDataset);
  }
  function commit(wholeDataset){
   ui.readConfig();
   const combined=mode.value==='combined';
   cfg.groupScope=combined?'combined':'separate';
   delete cfg.groupValue;delete cfg.selectedGroups;delete cfg.groupMode;delete cfg.combinedGroups;requested=null;
   cfg.groupValues=wholeDataset?null:rows.filter(r=>r.input.checked).map(r=>r.raw);
   mode.value=combined?'combined':wholeDataset?'all':'selected';
   if(id===dataset.groupColumnId)dataset.selectedGroupValues=cfg.groupValues;
   sync();ui.invalidate();ui.checkpoint();
  }
  all.onclick=()=>apply(()=>true,true);
  none.onclick=()=>apply(()=>false);
  add.onclick=()=>apply((input,hidden)=>!hidden||input.checked);
  remove.onclick=()=>apply((input,hidden)=>hidden&&input.checked);
  search.oninput=filter;
  search.onkeydown=e=>{if(e.key==='Escape'&&search.value){e.stopPropagation();e.preventDefault();search.value='';filter()}};
  for(const input of checks)input.onchange=()=>commit(false);
  mode.onchange=()=>{
   list.open=true;
   if(mode.value==='all'){apply(()=>true,true);return}
   commit(mode.value==='combined'&&checks.every(c=>c.checked)&&cfg.groupValues==null);
   if(mode.value==='selected')search.focus();
  };
  filter();sync();
 }
 root.SignalAudience={bind};
})(window);
