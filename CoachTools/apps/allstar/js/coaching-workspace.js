/* The coaching overview and the configurable builder share one workspace.
   Keep old builder definitions readable in place. Never store rows, results,
   or an assertion about the completeness of another data upload. */
(function(root){
'use strict';
const keys={builder:'allStar.modular.studies.1',overview:'allStar.studies.v1.coaching'};
const clone=x=>JSON.parse(JSON.stringify(x));
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const modeNames={nth:'Event milestones',same:'Same reporting period',prior:'Earlier events',profile:'By person or key'};
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const empty=x=>typeof x!=='string'||!x.trim();
const uid=()=>root.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
function records(kind,writing=false){
 const key=keys[kind];
 try{
  const raw=localStorage.getItem(key);
  if(raw==null)return [];
  let rows;
  try{rows=JSON.parse(raw)}catch{}
  if(Array.isArray(rows))return rows;
  if(writing)localStorage.setItem(key+'.unreadable.'+Date.now(),raw);
 }catch(error){if(writing)throw error}
 return [];
}
function asEntry(raw,i,kind){
 if(empty(raw?.name)||!plain(raw.config))return;
 const c=raw.config;
 if(kind==='builder'&&(!Object.hasOwn(modeNames,c.mode)||!plain(c.a)||!plain(c.b)||!plain(c.lookup)))return;
 if(kind==='overview'&&!plain(c.opts))return;
 const id=kind+':'+(empty(raw.id)?'legacy:'+raw.name:raw.id);
 return {kind,id,index:i,name:raw.name,config:c,star:!!raw.star,folder:empty(raw.folder)?'Coachings & Correctives':raw.folder,
  updated:Number.isFinite(raw.updated)?raw.updated:0,description:kind==='builder'?modeNames[c.mode]:'Coach comparison'};
}
function list(kind){
 if(!kind)return Object.keys(keys).flatMap(k=>list(k));
 return records(kind).map((r,i)=>asEntry(r,i,kind)).filter(Boolean);
}
function find(id){return list().find(r=>r.id===id)}
function edit(id,op){
 const item=find(id);
 if(!item)return false;
 const all=records(item.kind,true);
 if(asEntry(all[item.index],item.index,item.kind)?.id!==id)return false;
 if(op==='remove'){
  if(!confirm('Delete “'+item.name+'” from the Research Library?'))return false;
  all.splice(item.index,1);
 }else if(op==='star')all[item.index].star=!item.star;
 else return false;
 localStorage.setItem(keys[item.kind],JSON.stringify(all));return true;
}
function save(host,kind,config,active,title,done){
 const item=find(active),d=document.createElement('dialog');
 d.className='cw-dialog';d.setAttribute('aria-labelledby','cw-save-title');
 d.innerHTML=`<form><h2 id="cw-save-title">Save to Research Library</h2>
 <p>Save filters and field choices on this device. Each run uses your current data view. Reattach any external worksheets when needed.</p>
 <label>Study name<input name="titleText" required maxlength="180" value="${esc(item?.name||title)}"></label>
 <label>Folder<input name="collection" list="cw-folders" maxlength="100" value="${esc(item?.folder||'Coachings & Correctives')}"></label>
 <datalist id="cw-folders">${[...new Set(['Coachings & Correctives',...list().map(r=>r.folder)])].map(t=>`<option value="${esc(t)}"></option>`).join('')}</datalist>
 ${item?'<label class="tick"><input type="checkbox" name="copy"> Save as a new study</label>':''}
 <p role="alert"></p>
 <div class="ri-actions"><button type="button" data-cancel>Cancel</button><button type="submit" class="primary">${item?'Save changes':'Save study'}</button></div></form>`;
 host.append(d);d.onclose=()=>d.remove();
 const form=d.querySelector('form'),f=form.elements;
 d.querySelector('[data-cancel]').onclick=()=>d.close();
 d.onkeydown=e=>e.stopPropagation();
 if(f.copy)f.copy.onchange=()=>{if(f.copy.checked&&f.titleText.value===item.name)f.titleText.value=item.name+' copy';form.querySelector('[type=submit]').textContent=f.copy.checked?'Save copy':'Save changes'};
 form.onsubmit=e=>{
  e.preventDefault();
  const error=message=>{d.querySelector('[role=alert]').textContent=message};
  const name=f.titleText.value.trim(),folder=f.collection.value.trim()||'General';
  if(!name)return error('Give your study a name.');
  let result;
  try{
   const all=records(kind,true),entries=all.map((r,i)=>asEntry(r,i,kind)).filter(Boolean);
   const old=!f.copy?.checked&&item?entries.find(r=>r.id===item.id):null;
   if(entries.some(r=>r.id!==old?.id&&r.name.trim().toLowerCase()===name.toLowerCase()&&r.folder.trim().toLowerCase()===folder.toLowerCase()))return error('That name is already in this folder. Choose another name or open the existing study to update it.');
   const previous=old?all[old.index]:{};
   const row={...previous,id:previous.id||uid(),name,folder,updated:Date.now(),config:clone(config)};
   if(kind==='builder')row.config.confirm=false;
   else row.config.opts.confirm=false;
   if(old)all.splice(old.index,1);
   all.unshift(row);
   localStorage.setItem(keys[kind],JSON.stringify(all));
   result=asEntry(row,0,kind);
  }catch{return error('The browser could not save this study. You can still run it and export results.')}
  d.close();done(result);
 };
 d.showModal();f.titleText.select();
}
function mount(host,api,mode='overview',seed={}){
 const section={overview:host.querySelector('#ca'),builder:host.querySelector('#study-lab')};
 const loaded={},inside=()=>host.isConnected&&api.current();
 let active='',getFilters=()=>({terms:seed.terms||''});
 const sync=()=>{
  host.querySelector('[data-cw="library"] span').textContent=String(list().length);
  for(const button of host.querySelectorAll('[data-cw-mode]'))button.setAttribute('aria-pressed',String(active===button.dataset.cwMode));
 };
 const actions={...api,
  registerFilters:fn=>{getFilters=fn},
  openStudy:params=>open('builder',params,true),
  save:(kind,config,id,title,done)=>save(host,kind,config,id,title,saved=>{
   if(!inside())return;
   done(saved);sync();
   const message=host.querySelector('#cw-message');
   message.innerHTML='Saved “'+esc(saved.name)+'” · <button type="button" data-cw="locate">Show in Library</button>';
   message.dataset.entry=saved.id;message.hidden=false;
  }),
  refresh:sync
 };
 function open(which,params,reset=false){
  if(!inside())return;
  if(reset&&loaded[which]){
   // A milestone shortcut supplies current filters. Keep the existing draft
   // unless the user explicitly chooses to start another setup.
   if(!confirm('Start a new milestone study using the current comparison filters? Your current builder draft will be replaced.'))return;
   const old=section[which];section[which]=old.cloneNode(false);old.replaceWith(section[which]);
   loaded[which]=false;
  }
  active=which;
  for(const k of Object.keys(section))section[k].hidden=k!==which;
  sync();
  host.querySelector('#cw-message').hidden=true;
  if(!loaded[which]){
   loaded[which]=true;
   const view=which==='overview'?root.AllStarCoachingActivity:root.AllStarStudyView;
   const init=params||(which==='builder'?getFilters():{terms:seed.terms||''});
   view.mount(section[which],actions,init);
  }
  const content=host.closest('.ri-content');if(content)content.scrollTop=0;
 }
 host.addEventListener('click',e=>{
  const b=e.target.closest('[data-cw-mode],[data-cw]');
  if(!b)return;
  if(b.dataset.cw==='library')return api.library();
  if(b.dataset.cw==='locate')return api.library(b.parentNode.dataset.entry);
  if(b.dataset.cwMode)open(b.dataset.cwMode);
 });
 open(mode,seed);
}
root.AllStarCoachingStudies={list,find,edit,mount};
})(window);
