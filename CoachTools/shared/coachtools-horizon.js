(function horizonWorkspace(root) {
  'use strict';
  const $ = id => document.getElementById(id);
  let scopeGeneration = 0;
  let opener = null;
  let selectedCoaches = new Map();
  let coachSelectionChanged = false;
  function pickerOpen() { return $('scopePicker').hasAttribute('open'); }
  function currentScope() { return root.CoachToolsStorage?.getScope?.() || {mode:'all',label:'All people'}; }
  function scopeName(scope) { return scope.mode === 'all' ? 'All people' : scope.label || scope.coaches?.[0] || scope.representatives?.[0] || scope.team || scope.department || 'Selected data view'; }
  function modeName(mode) { return ({coach:'Coach',representative:'Representative',team:'Team',department:'Department',coordinator:'Coordinator'})[mode] || 'Data view'; }
  let directory, optionCount;
  let request=0, latestRoster, checking=false, readError=false;
  const recent=root.CoachToolsRecentTeams;
  function allowed(option){
    return option.mode!=='coach'||!recent||$('scopeShowEveryone').checked||members(option)>=5;
  }
  function members(option){
    if(!latestRoster)return 0;
    if(option.countSource!==latestRoster){
      option.countSource=latestRoster;
      option.count=latestRoster.countFor(option);
    }
    return option.count;
  }
  async function loadRecent(){
    if(!recent)return;
    const current=++request;
    checking=true;readError=false;
    try {
      const record=await recent.read();
      if(current!==request)return;
      latestRoster=record?{...record,countFor:recent.countsFor(record)}:null;
    }catch(_){if(current===request){latestRoster=null;readError=true}}
    finally{if(current===request){checking=false;if(pickerOpen())renderScopeResults()}}
  }
  function describeRecent(type) {
    if(!recent)return;
    const box=$('scopeCoachFilter'),all=$('scopeShowEveryone').checked;
    box.hidden=type!=='coach'&&type!=='all';
    $('scopeRecentTitle').textContent=all?'All saved coaches':'Teams with 5+ people';
    $('scopeBulkNote').textContent=all?'All coaches, including those hidden by search':'All qualifying coaches, including those hidden by search';
    const title=latestRoster?.type==='weeklyReferral'?'Weekly Referral':'Weekly Retail';
    const date=latestRoster?.latestWeek;
    $('scopeRecentDetail').textContent=checking?'Checking the latest upload…':readError?'Could not check the upload. Show all coaches to continue.':
      !latestRoster?'Upload weekly stats or show all saved coaches.':
      !latestRoster.valid?'No coach and team member pairs found. Try Show all coaches.':
      'Latest import · '+title+(date?' · Week of '+new Date(date).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}):' · All dated and undated rows');
  }
  function scopeOptions() {
    const count=$('globalScopeSelect')?.options.length;
    if(directory && optionCount===count && !directory.some(option=>option.mode==='coach'&&option.node.textContent!==option.caption))return directory.slice();
    optionCount=count;
    const options=[...($('globalScopeSelect')?.options || [])].filter(option => option.value !== 'all:' && !option.value.startsWith('coaches:')).map(option => {
      const mode = option.value.split(':')[0];
      const saved=/^Saved /i.test(option.textContent);
      let aliases=[];try{if(option.dataset.aliases)aliases=JSON.parse(option.dataset.aliases)}catch(_){}
      return {node:option,caption:option.textContent,aliases,value:option.value,mode,saved,personId:option.dataset.personId || (mode==='coach' && !saved?option.value.slice(6):''),label:option.textContent.replace(/^(?:Saved )?(?:Coach|Representative|Team|Department|Coordinator):\s*/i,'')};
    });
    const active=new Set(options.filter(item=>!item.saved&&item.mode==='coach').map(item=>item.label.toLowerCase()));
    directory=options.filter(option=>!(option.saved && option.mode==='coach' && active.has(option.label.toLowerCase())));
    return directory.slice();
  }
  function resetCoachSelection() {
    const scope=currentScope(), ids=new Set(scope.coachPersonIds || []);
    if(scope.mode==='coach' && scope.personId)ids.add(scope.personId);
    const names=new Set((scope.coaches || []).map(name=>name.trim().toLowerCase()));
    selectedCoaches=new Map();
    if(scope.mode!=='coach' && !(scope.mode==='team' && !scope.team && scope.coaches?.length))return;
    for(const option of scopeOptions().filter(option=>option.mode==='coach')) {
      if(ids.size ? ids.has(option.personId) : names.has(option.label.toLowerCase()) || scope.mode==='coach' && scope.label===option.label)selectedCoaches.set(option.value,option);
    }
  }
  function updateCoachSelection() {
    const count=selectedCoaches.size;
    $('scopeSelectionCount').textContent=count ? count+' coach'+(count===1?'':'es')+' selected' : 'No coaches selected';
    const hidden=[...selectedCoaches.values()].filter(option=>!allowed(option)).length;
    if(hidden)$('scopeSelectionCount').textContent+=' · '+hidden+' outside filter';
    $('applyCoachScope').disabled=!count;
    $('scopeUnselectAllCoaches').disabled=!count;
  }
  function renderScopeResults() {
    const query = $('scopeSearch').value.trim().toLowerCase(), type = $('scopeType').value;
    // Directory hydration can finish after opening the picker. Until the user
    // changes a checkbox, restore the saved selection by identity each render.
    if(!coachSelectionChanged)resetCoachSelection();
    const available=scopeOptions();
    describeRecent(type);
    $('scopeCoachBulkActions').hidden=type!=='coach' && type!=='all';
    $('scopeSelectAllCoaches').disabled=!available.some(option=>option.mode==='coach'&&allowed(option));
    for(const option of available)if(selectedCoaches.has(option.value))selectedCoaches.set(option.value,option);
    const known=new Set(available.map(option=>option.value));
    for(const option of selectedCoaches.values())if(!known.has(option.value))available.push(option);
    const options = available.filter(option => allowed(option) && (type === 'all' || option.mode === type) && (!query || option.label.toLowerCase().includes(query)));
    const selected = $('globalScopeSelect').value;
    const results=$('scopeResults');
    let next=0;
    function appendPage(){
      const page=options.slice(next,next+100);next+=page.length;
      results.append(...page.map(option => {
      const item=document.createElement('div');item.setAttribute('role','listitem');
      const coach=option.mode==='coach',checked=coach?selectedCoaches.has(option.value):selected===option.value;
      const button=document.createElement(coach?'label':'button');if(!coach)button.type='button';button.className='scope-result'+(checked?' selected':'');
      const avatar=document.createElement('span');avatar.className='scope-avatar';avatar.textContent=option.label.split(/\s+/).map(part=>part[0]).slice(0,2).join('').toUpperCase();avatar.setAttribute('aria-hidden','true');
      const copy=document.createElement('span'),name=document.createElement('strong'),detail=document.createElement('small');
      name.textContent=option.label;detail.textContent=coach&&latestRoster?members(option)+' team member'+(members(option)===1?'':'s'):modeName(option.mode);copy.append(name,detail);button.append(avatar,copy);
      if(coach) {
        const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.className='scope-coach-checkbox';checkbox.value=option.value;checkbox.checked=checked;
        checkbox.setAttribute('aria-label','Coach: '+option.label);
        checkbox.addEventListener('change',()=>{coachSelectionChanged=true;if(checkbox.checked)selectedCoaches.set(option.value,option);else selectedCoaches.delete(option.value);button.classList.toggle('selected',checkbox.checked);updateCoachSelection();});
        button.append(checkbox);
      } else {
        const marker=document.createElement('span');marker.className='scope-check';marker.textContent=checked?'✓':'→';button.append(marker);
        button.setAttribute('aria-label',modeName(option.mode)+': '+option.label+(checked?', current data view':''));
        button.addEventListener('click',()=>chooseScope(option.value));
      }
      item.append(button);return item;
    }));
      if(next<options.length){
        const more=document.createElement('button');more.type='button';more.textContent='Show more ('+(options.length-next)+' remaining)';
        more.onclick=()=>{more.remove();appendPage();};results.append(more);
      }
    }
    results.replaceChildren();appendPage();
    $('scopeResultCount').textContent=options.length ? options.length+' matching data view'+(options.length===1?'':'s') : scopeOptions().length ? 'No matches. Try a different name or type.' : 'No coach directory is available yet. Load weekly team data in Data Manager to add coaches and representatives.';
    if(!options.length && type==='coach' && recent && !$('scopeShowEveryone').checked){
      $('scopeResultCount').textContent=checking?'Checking team sizes…':'No matching teams with 5+ people. Choose Show all coaches to see the full directory.';
    }
    $('scopeAllPeople').classList.toggle('selected',currentScope().mode==='all');updateCoachSelection();
  }
  function closePicker() { if($('scopePicker').open)$('scopePicker').close();else $('scopePicker').removeAttribute('open');opener?.focus(); }
  function chooseScope(value) {
    const select=$('globalScopeSelect');
    if (value!=='all:' && !scopeOptions().some(option=>option.value===value)) return;
    closePicker();select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function applyCoachScope() {
    const coaches=[...selectedCoaches.values()];
    if(!coaches.length)return;
    if(coaches.length===1 && scopeOptions().some(option=>option.value===coaches[0].value))return chooseScope(coaches[0].value);
    closePicker();
    root.CoachToolsStorage?.setScope?.({
      mode:coaches.length===1?'coach':'team',label:coaches.length===1?coaches[0].label:coaches.length+' selected coaches',
      coaches:coaches.map(option=>option.label),coachPersonIds:coaches.map(option=>option.personId).filter(Boolean),
      personId:'',team:'',department:'',coordinator:'',representatives:[]
    });
    updateScope();
  }
  function openPicker(event) {
    opener=event?.currentTarget || $('scopeTrigger');$('scopeSearch').value='';
    coachSelectionChanged=false;resetCoachSelection();
    if(recent){$('scopeShowEveryone').checked=false;loadRecent()}
    const scope=currentScope(),mode=scope.mode;$('scopeType').value=mode==='all' || mode==='team' && !scope.team && scope.coaches?.length?'coach':mode;
    renderScopeResults();
    if(typeof $('scopePicker').showModal==='function'){if(!$('scopePicker').open)$('scopePicker').showModal();}else $('scopePicker').setAttribute('open','');
    $('scopeSearch').focus();
  }
  async function updateScope(event) {
    const stamp=JSON.stringify(currentScope());
    if(currentScope().updatedAt && updateScope.last===stamp && event?.type!=='coachtools:identity-updated')return;
    updateScope.last=stamp;
    const generation=++scopeGeneration,scope=currentScope(),name=scopeName(scope),specific=scope.mode!=='all';
    $('activeScopeName').textContent=name;$('workspaceScopeName').textContent=name;$('clearScope').hidden=!specific;
    document.querySelector('.scope-card').classList.toggle('scoped',specific);
    const view=scope.coaches?.length>1 && !scope.team?'Selected coaches':modeName(scope.mode);
    $('activeScopeDetail').textContent=specific?view+' view · Connected reports show this selection’s data.':'All available people · Choose one or more coaches to focus connected reports on their teams.';
    try {
      if(!specific || !root.CoachToolsAppData?.filterPeople || !root.CoachToolsIdentity?.getAllPeople)return;
      const people=await root.CoachToolsAppData.filterPeople(await root.CoachToolsIdentity.getAllPeople());
      if(generation!==scopeGeneration)return;
      const reps=people.filter(person=>person.role==='representative').length;
      $('activeScopeDetail').textContent=view+' view · '+reps+' representative'+(reps===1?'':'s')+' in the loaded directory. Connected reports follow this selection.';
    } catch(_) { /* The selected view remains explicit even before the directory loads. */ }
    finally { if(pickerOpen())renderScopeResults(); }
  }
  function favoriteIds() {
    const fallback=(root.COACHTOOLS_MANIFEST?.apps||[]).filter(app=>app.enabled!==false&&app.favorite).map(app=>app.id);
    try { const stored=JSON.parse(localStorage.getItem('coachtools.desktop.favorites.v1')||'null');return Array.isArray(stored)?stored:fallback; }catch(_){return fallback;}
  }
  function renderFavorites() {
    const ids=favoriteIds(),apps=(root.COACHTOOLS_MANIFEST?.apps||[]).filter(app=>app.enabled!==false);
    const favorites=ids.map(id=>apps.find(app=>app.id===id)).filter(Boolean);
    $('favoritesEmpty').hidden=Boolean(favorites.length);
    $('favoriteTools').replaceChildren(...favorites.map(app=>{
      const button=document.createElement('button');button.type='button';button.className='favorite-tool';
      const icon=document.createElement('img');icon.src=app.icon;icon.alt='';
      const name=document.createElement('span');name.textContent=app.name;
      button.append(icon,name);button.addEventListener('click',()=>{
        // Existing desktop tiles own app activation, window restore, and data readiness.
        let tile=document.querySelector('[data-app-id="'+app.id+'"]');
        if(!tile){const search=$('appSearch');search.value='';search.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#categoryFilters .category-filter')?.click();tile=document.querySelector('[data-app-id="'+app.id+'"]');}
        tile?.click();
      });return button;
    }));
  }
  function editFavorites() {
    const selected=new Set(favoriteIds());
    $('favoritesChoices').replaceChildren(...(root.COACHTOOLS_MANIFEST?.apps||[]).filter(app=>app.enabled!==false).map(app=>{
      const label=document.createElement('label'),input=document.createElement('input'),icon=document.createElement('img'),name=document.createElement('span');
      input.type='checkbox';input.value=app.id;input.checked=selected.has(app.id);icon.src=app.icon;icon.alt='';name.textContent=app.name;label.append(input,icon,name);return label;
    }));
    if(typeof $('favoritesPicker').showModal==='function')$('favoritesPicker').showModal();else $('favoritesPicker').setAttribute('open','');
  }
  function closeFavorites() { if($('favoritesPicker').open)$('favoritesPicker').close();else $('favoritesPicker').removeAttribute('open');$('editFavorites').focus(); }
  function start() {
    if(!$('scopePicker')||!$('globalScopeSelect'))return;
    for(const id of ['scopeTrigger','changeScope','workspaceScopeButton'])$(id).addEventListener('click',openPicker);
    $('closeScopePicker').addEventListener('click',closePicker);
    $('scopePicker').addEventListener('click',event=>{if(event.target===$('scopePicker'))closePicker();});
    $('scopeSearch').addEventListener('input',renderScopeResults);$('scopeType').addEventListener('change',renderScopeResults);
    $('scopeShowEveryone')?.addEventListener('change',renderScopeResults);
    root.addEventListener('coachtools:data-updated',()=>{request++;latestRoster=null;if(pickerOpen())loadRecent()});
    $('scopeSelectAllCoaches').addEventListener('click',()=>{coachSelectionChanged=true;selectedCoaches=new Map(scopeOptions().filter(option=>option.mode==='coach'&&allowed(option)).map(option=>[option.value,option]));renderScopeResults();});
    $('scopeUnselectAllCoaches').addEventListener('click',()=>{coachSelectionChanged=true;selectedCoaches.clear();renderScopeResults();});
    $('scopeAllPeople').addEventListener('click',()=>chooseScope('all:'));$('clearScope').addEventListener('click',()=>chooseScope('all:'));
    $('applyCoachScope').addEventListener('click',applyCoachScope);
    $('globalScopeSelect').addEventListener('change',()=>{updateScope();});
    new MutationObserver(()=>{directory=null;if(pickerOpen())renderScopeResults();}).observe($('globalScopeSelect'),{childList:true,subtree:true,characterData:true});
    root.addEventListener('coachtools:scope-updated',updateScope);root.addEventListener('coachtools:identity-updated',updateScope);
    $('editFavorites').addEventListener('click',editFavorites);$('closeFavoritesPicker').addEventListener('click',closeFavorites);
    $('favoritesPicker').addEventListener('click',event=>{if(event.target===$('favoritesPicker'))closeFavorites();});
    $('saveFavorites').addEventListener('click',()=>{const ids=[...$('favoritesChoices').querySelectorAll('input:checked')].map(input=>input.value);localStorage.setItem('coachtools.desktop.favorites.v1',JSON.stringify(ids));root.dispatchEvent(new CustomEvent('coachtools:favorites-updated'));renderFavorites();closeFavorites();});
    root.addEventListener('coachtools:favorites-updated',renderFavorites);
    updateScope();renderFavorites();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})(window);
