/* Monthly exports: select files, inspect combined totals, and save. */
(function(root){
  'use strict';
  const M=root.CoachToolsMonthly;
  const pause=()=>root.scheduler?.yield?.()||(typeof setTimeout==='function'?new Promise(resolve=>setTimeout(resolve,0)):Promise.resolve());
  function check(job){
    if(job.cancelled)throw new Error('Upload stopped. Your previous selection is unchanged.');
  }
  async function sheetRows(wb,name,job){
    const direct=wb.__coachToolsAoaBySheet?.[name];
    if(direct)return direct;
    const utils=root.XLSX.utils,sheet=wb.Sheets[name],options={header:1,defval:'',raw:false};
    if(!sheet?.['!ref']||!utils.decode_range)return utils.sheet_to_json(sheet,options);
    const {s,e}=utils.decode_range(sheet['!ref']),rows=[];
    const size=Math.max(1,Math.min(256,Math.floor(8192/(1+e.c-s.c))));
    for(let r=s.r;r<=e.r;r+=size){
      check(job);
      const range={s:{...s,r},e:{...e,r:Math.min(e.r,r+size-1)}};
      rows.push(...utils.sheet_to_json(sheet,{...options,range}));
      if(range.e.r<e.r){job.progress?.('Reading '+name+' · '+rows.length+' rows');await pause();}
    }
    return rows;
  }
  async function read(file,kind='',job={}){
    const bytes=await file.arrayBuffer();check(job);
    let rows;
    if(/\.xlsx?$/i.test(file.name)){
      const wb=root.CoachToolsMonthlyWorkbookReader
        ?await root.CoachToolsMonthlyWorkbookReader(bytes,job)
        :root.XLSX.read(bytes,{type:'array',raw:true});
      // Inspect the headers before using the filename so a cover sheet is skipped.
      const preferred=kind||M.fileKind(file.name);
      let best=-1;
      for(const name of wb.SheetNames){
        const sheet=await sheetRows(wb,name,job);
        if(!sheet.some(row=>row.some(M.display)))continue;
        const detected=M.detect(sheet);
        const matches=detected&&(!preferred||preferred===detected);
        const score=matches?3:detected?2:sheet.some(r=>r.filter(M.display).length>1)?1:0;
        if(score>best){rows=sheet;best=score;}
        if(best===3)break;
      }
    }else rows=await M.delimitedAsync(M.decode(bytes),job);
    check(job);
    if(!rows?.some(row=>row.some(M.display)))throw new Error(file.name+' is empty.');
    if(!kind&&!M.detect(rows,file.name))return {name:file.name,aoa:rows};
    return M.sourceAsync(rows,file.name,kind?{kind}:undefined,job);
  }
  function element(tag,text){const e=root.document.createElement(tag);if(text!==undefined)e.textContent=text;return e;}
  function button(text,fn){const e=element('button',text);e.type='button';e.onclick=fn;return e;}
  function field(label,input){const e=element('label');e.append(element('span',label+' '),input);e.style.cssText='display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap;margin:5px;max-width:100%';return e;}
  function select(options,value,change){const e=element('select');e.style.maxWidth='100%';for(const [v,t] of options){const o=element('option',t);o.value=v;e.append(o);}e.value=value||'';e.onchange=()=>change(e.value);return e;}
  function input(type,value,change){const e=element('input');e.style.maxWidth='100%';e.type=type;if(type==='checkbox')e.checked=!!value;else e.value=value||'';e.onchange=()=>change(type==='checkbox'?e.checked:e.value);return e;}
  function table(headers,rows){const wrap=element('div');wrap.style.cssText='overflow:auto;max-height:360px;max-width:100%;border:1px solid #ddd;margin:8px 0';const t=element('table');t.style.cssText='border-collapse:collapse;width:100%;font-size:13px';const head=element('tr');headers.forEach(h=>head.append(element('th',h)));t.append(head);for(const row of rows){const tr=element('tr');for(const v of row){const td=element('td');td.style.cssText='padding:8px;border-bottom:1px solid #ddd;vertical-align:top';if(v&&typeof v==='object'&&v.nodeType)td.append(v);else td.textContent=String(v??'N/A');tr.append(td);}t.append(tr);}wrap.append(t);return wrap;}
  function details(label,content,open=false){
    const d=element('details');
    d.open=open;d.append(element('summary',label));d.style.margin='12px 0';
    if(typeof content==='function'&&!open){
      d.ontoggle=()=>{if(d.open){d.ontoggle=null;d.append(content());}};
    }else d.append(typeof content==='function'?content():content);
    return d;
  }
  const count=c=>c?.value===null?`${c.status} (${c.raw||'blank'})`:c?.value??'N/A';
  const percent=n=>n===null||n===undefined?'N/A':(n*100).toFixed(2)+'%';
  const ratio=g=>`${g.appointments??g.accepted??'N/A'} / ${g.opportunities??g.offered??'N/A'} · ${percent(g.rate)}${g.status==='partial'||g.status==='missing'||g.status==='incomplete'?' · '+g.status:''}`;
  const loaded=value=>value?new Date(value).toLocaleString():'Not recorded';
  function columnLabel(index){
    let letters='';
    for(let n=index+1;n>0;n=Math.floor((n-1)/26))letters=String.fromCharCode(65+(n-1)%26)+letters;
    return letters;
  }
  function columnEditor(file,onApply,remap){
    const form=element('div'),map=file.mapping||{},rows=file.aoa;
    const headerRows=map.headerRows??1,header=rows[headerRows-1]||[];
    const samples=rows.slice(headerRows,headerRows+60);
    const width=Math.max(header.length,...samples.map(r=>r.length));
    const columns=Array.from({length:width},(_,i)=>{
      const example=samples.map(r=>M.display(r[i])).find(s=>s&&!/^(grand total|total|subtotal)$/i.test(s));
      const caption=[columnLabel(i),M.display(header[i]),example].filter(Boolean).join(' · ');
      return [String(i),caption.slice(0,75)];
    });
    const options={kind:file.kind,headerRows};
    const roles=[['name','Representative'],['coach','Coach']];
    if(file.kind==='opportunity')roles.push(['manager','Manager']);
    for(const [role,label] of roles){
      const index=map[role];
      options[role]=Number.isInteger(index)&&index>=0?index:null;
      const choose=select([['',role==='name'?'Choose column':'None'],...columns],String(options[role]??''),v=>{options[role]=v===''?null:Number(v);});
      choose.dataset.monthlyColumn=role;
      choose.style.width='min(230px,70vw)';
      form.append(field(label,choose));
    }
    const first=input('number',headerRows+1,v=>{options.headerRows=Number(v)-1;});
    first.min=1;first.max=rows.length;first.style.width='85px';
    const error=element('p');error.setAttribute('role','alert');
    form.append(field('First data row',first),button('Apply columns',async()=>{
      try{
        if(options.name==null)throw new Error('Choose the representative column.');
        const indices=roles.map(([k])=>options[k]).filter(v=>v!=null);
        if(new Set(indices).size!==indices.length)throw new Error('Choose a different column for each role.');
        if(!Number.isInteger(options.headerRows)||options.headerRows<0||options.headerRows>=rows.length)throw new Error('Choose a first data row in this file.');
        const updated=rows.length>256?await remap(file,options):M.source(rows,file.name,options);
        if(updated.mappingRequired||!updated.rows.some(r=>(!r.kind||r.kind==='detail')&&r.name))throw new Error('No representative names found. Check the column and first data row.');
        await onApply(updated);
      }catch(e){error.textContent=e.message;}
    }),error);
    const summary=file.mappingRequired?'Choose the representative column for ':'Change columns for ';
    return details(summary+file.name,form,!!file.mappingRequired);
  }
  let reviewOpen=false;
  async function review(options={}){
    if(reviewOpen)throw new Error('Finish the current monthly upload first.');
    let prior=options.bundle||M.create(options.scope||'mixed'),b=M.draft(prior);
    let managerFilter='',areaFilter='all',coachFilter='',query='',notice='',busy=false,closed=false,job=null,preview=null;
    if(!options.readOnly)Object.assign(b,{dateMode:'undated',consumerAsCash:true});
    const ordered=sources=>[...sources].sort((a,c)=>(a.kind==='opportunity'?0:1)-(c.kind==='opportunity'?0:1));
    const stagedWipers=new Map(),unassigned=new Map();
    function removeWipers(bundle,removed){
      const ids=new Set(removed.map(f=>f.id));
      bundle.wipers=bundle.wipers.filter(f=>!ids.has(f.id));
      for(const f of bundle.wipers)if(ids.has(f.replaces))delete f.replaces;
      for(const id of Object.keys(bundle.allocations))if(ids.has(id.split(':')[0]))delete bundle.allocations[id];
    }
    const addSources=(bundle,sources)=>{
      let next=M.draft(bundle),duplicates=0;
      const area=next.uploadArea,selected=new Set(stagedWipers.get(area));
      // Each new Wipers scorecard is a snapshot. Keep all files picked in this
      // draft together and avoid stacking them on top of last month's counts.
      const refresh=area&&sources.some(s=>s.scorecard&&s.kind==='wiper'&&!next.wipers.some(w=>w.canonical===s.canonical));
      const previous=refresh?next.wipers.filter(f=>!selected.has(f.id)):[];
      if(previous.length)removeWipers(next,previous);
      for(const src of ordered(sources)){
        const added=M.add(next,src,M.draft);
        // Changing the KPI period clears old Wipers. If Wipers were picked first
        // for this update, keep them just as we do for a single multi-file pick.
        if(area&&src.kind==='opportunity'&&src.scorecard&&!added.bundle.wipers.length){
          added.bundle.wipers=next.wipers.filter(f=>selected.has(f.id));
        }
        if(area&&src.kind==='wiper')selected.add(src.id);
        next=added.bundle;
        if(added.duplicate)duplicates++;
      }
      if(area)stagedWipers.set(area,selected);
      notice=previous.length?'Saving will replace the previous Wipers files with the files selected here.':duplicates?duplicates+' duplicate file(s) ignored.':'';
      return next;
    };
    const initialSources=options.sources||[];b=addSources(b,initialSources);
    const category=()=>b.uploadArea||b.scope||'mixed';
    const categoryLabel=()=>b.uploadArea==='retail'?'Retail':b.uploadArea==='referral'?'Referral':'';
    const drafts=new Map([[category(),b]]),priors=new Map([[category(),prior]]);
    const resetFilters=()=>{managerFilter=coachFilter=query='';areaFilter='all';};
    const chooseCategory=area=>{
      notice='';
      drafts.set(category(),b);priors.set(category(),prior);
      if(drafts.has(area)){b=drafts.get(area);prior=priors.get(area);}
      else{
        const saved=(options.existingBundles||[]).find(e=>area==='mixed'?e.bundle.scope==='mixed'&&!e.bundle.uploadArea:e.area===area&&(e.bundle.uploadArea===area||(!e.bundle.uploadArea&&e.bundle.scope===area)))?.bundle;
        prior=saved||M.create(area);
        b={...M.draft(prior),dateMode:'undated',consumerAsCash:true};
        if(area!=='mixed')Object.assign(b,{scope:area,uploadArea:area});
        // Clean Upload already read these files before opening the category picker.
        // Keep that incoming selection when the user chooses its destination.
        b=addSources(b,initialSources);
      }
      resetFilters();
    };
    const pending=()=>unassigned.get(category())||[];
    const canSave=out=>out.canApply&&!pending().length&&!b.opportunity?.mappingRequired&&!b.wipers.some(f=>f.mappingRequired);
    let manualOpen=false;
    const overlay=element('div');overlay.id='monthlyImportReview';overlay.style.cssText='position:fixed;inset:0;background:#0009;z-index:100000;display:flex;align-items:center;justify-content:center;padding:12px';
    const dialog=element('section');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','Monthly import review');dialog.style.cssText='background:white;color:#18202b;width:min(1200px,96vw);max-height:94vh;overflow:auto;padding:20px;border-radius:12px;box-shadow:0 12px 60px #0008';overlay.append(dialog);
    const body=element('div');dialog.append(body);
    const previousFocus=root.document.activeElement;root.document.body.append(overlay);reviewOpen=true;
    return new Promise((resolve,reject)=>{
      const close=value=>{if(busy)return;closed=true;reviewOpen=false;overlay.remove();if(previousFocus?.isConnected)previousFocus.focus?.();resolve(value);};
      const progress=message=>{
        const status=body.querySelector('[role="status"]');
        if(status)status.textContent=message;
      };
      const stop=()=>{
        if(!job)return close(null);
        job.cancelled=true;job.cancelRead?.();progress('Stopping upload…');
      };
      const refresh=async()=>{
        preview=null;
        if([b.opportunity,...b.wipers].reduce((n,f)=>n+(f?.rows.length||0),0)<=256)return render();
        busy=true;notice='Updating monthly totals…';render();
        try{preview=await M.compileAsync(b,{progress});}
        finally{busy=false;notice='';}
        render();
      };
      const change=fn=>{if(busy)return;fn();return refresh();};
      const remap=async(file,mapping)=>{
        if(busy)throw new Error('Wait for the current upload.');
        busy=true;
        const controls=[...dialog.querySelectorAll('button,input,select')].filter(node=>!node.disabled);
        controls.forEach(node=>node.disabled=true);
        try{return await M.sourceAsync(file.aoa,file.name,mapping,{progress});}
        finally{busy=false;controls.forEach(node=>node.disabled=false);progress('');}
      };
      const save=async()=>{
        if(busy||!preview||!canSave(preview))return;
        const bundle={...b,importedAt:new Date().toISOString()};
        busy=true;notice='Saving monthly data…';render();
        try{
          await pause();
          if(options.onApply&&(await options.onApply(bundle,preview,progress))===false)throw new Error('The data could not be saved. Your selected files are still here; please retry.');
          busy=false;close(bundle);
        }catch(error){busy=false;notice='Could not save: '+(error?.message||String(error));render();dialog.querySelector('[role="status"]')?.scrollIntoView?.({block:'nearest'});}
      };
      // Keep the Save button mounted when a file, search, or assignment changes.
      // A blur/change event must not remove the button before its click fires.
      const actions=element('div');actions.style.cssText='position:sticky;bottom:-20px;background:white;border-top:1px solid #ddd;padding:12px 0;z-index:1';
      const apply=options.readOnly?null:button('Save monthly data',save),cancel=button(options.readOnly?'Close':'Cancel',stop);
      if(apply){apply.id='monthlyApply';actions.append(apply);}actions.append(cancel);dialog.append(actions);
      const picker=(id,label,kind='')=>{
        const upload=input('file','',()=>{});
        upload.id=id;upload.accept='.csv,.tsv,.xlsx,.xls';upload.multiple=kind!=='opportunity';
        upload.dataset.coachtoolsAutoImport='false';
        upload.onchange=async()=>{
          const files=Array.from(upload.files||[]);
          if(busy||!files.length)return;
          manualOpen=!!kind;
          const savedWipers=new Map(stagedWipers);
          job={progress};busy=true;notice='Reading files…';render();
          try{
            const sources=[],unknown=[];
            for(const [index,file] of files.entries()){
              job.progress=message=>progress('File '+(index+1)+' of '+files.length+' · '+file.name+' · '+message);
              job.progress('Opening…');await pause();check(job);
              const source=await read(file,kind,job);
              check(job);
              if(!source.kind||(source.kind==='opportunity'&&sources.some(s=>s.kind==='opportunity')))unknown.push(source);
              else sources.push(source);
            }
            job.progress=progress;progress('Building the roster…');
            const next=addSources(b,sources);
            const result=await M.compileAsync(next,job);
            check(job);
            b=next;preview=result;
            unassigned.set(category(),[...pending(),...unknown]);
            resetFilters();
          }catch(error){
            stagedWipers.clear();savedWipers.forEach((v,k)=>stagedWipers.set(k,v));
            notice=job.cancelled?'Upload stopped. Your previous selection is unchanged.':error?.message||String(error);
          }finally{job=null;busy=false;render();}
        };
        return field(label,upload);
      };
      const remove=file=>{
        if(file===b.opportunity){b.opportunity=null;b.allocations={};}
        else removeWipers(b,[file]);
        notice='';
        resetFilters();
      };
      const render=()=>{
        if(closed)return;
        const scroll=dialog.scrollTop,out=busy?null:(preview??=M.compile(b));body.replaceChildren();
        const label=categoryLabel();
        body.append(element('h2',options.readOnly?'Monthly Data Settings':label?`Upload ${label} monthly exports`:'Upload monthly exports'));
        if(!options.readOnly)body.append(element('p',label?
          'Choose KPI Export, Wipers Export or both. Representative names build the '+label+' roster. Coaches and managers are optional.':
          'Choose a KPI export and its Wipers files to assign teams automatically.'));
        const status=element('p',notice);status.setAttribute('role','status');status.setAttribute('aria-live','polite');body.append(status);
        if(!options.readOnly){
          const areaSelect=select([['retail','Retail'],['referral','Referral'],['mixed','All areas — automatic team assignments']],category(),v=>change(()=>chooseCategory(v)));areaSelect.id='monthlyUploadArea';
          body.append(field('Category',areaSelect),picker('monthlyFiles','Auto-detect files'));
          const manual=element('div');
          manual.append(picker('monthlyKpiFile','KPI Export','opportunity'),picker('monthlyWiperFiles','Wipers Export','wiper'));
          body.append(details('Choose files manually',manual,manualOpen));
          for(const file of pending()){
            const discard=()=>unassigned.set(category(),pending().filter(f=>f!==file));
            const kind=select([['','Choose file type'],['opportunity',b.opportunity?'Replace KPI Export':'KPI Export'],['wiper','Wipers Export']],'',async v=>{
              if(!v||busy)return;
              try{const source=await remap(file,{kind:v});b=addSources(b,[source]);discard();resetFilters();return refresh();}
              catch(error){notice=error.message;}
              render();
            });
            kind.dataset.monthlyType='';
            const row=element('div');
            row.append(field(file.name,kind),button('Remove',()=>change(discard)));
            body.append(row);
          }
        }
        const sources=[...(b.opportunity?[b.opportunity]:[]),...b.wipers];
        if(apply){
          apply.textContent=busy?'Working…':label?'Save '+label+' monthly data':'Save monthly data';
          apply.disabled=busy||!canSave(out);
        }
        cancel.textContent=job?'Stop upload':options.readOnly?'Close':'Cancel';
        cancel.disabled=busy&&!job;
        dialog.setAttribute('aria-busy',String(busy));
        if(busy){
          body.querySelectorAll('button,input,select').forEach(node=>node.disabled=true);
          dialog.scrollTop=0;
          return;
        }
        if(!sources.length)return;
        body.append(table(['File','Type','Detail rows','Loaded',''],sources.map(f=>[
          f.name,f.kind==='opportunity'?'KPI Export':b.wipers.some(n=>!n.excluded&&n.replaces===f.id)?'Wipers — replaced':'Wipers Export',
          f.mappingRequired?'Choose columns':f.rows.filter(r=>!r.kind||r.kind==='detail').length,loaded(f.importedAt),
          options.readOnly?'':button('Remove',()=>change(()=>remove(f)))
        ])));
        if(!options.readOnly)for(const file of sources){
          if(!file.aoa||(!label&&!file.scorecard))continue;
          body.append(columnEditor(file,updated=>change(()=>{
            Object.assign(file,updated,{mappingRequired:false,assignments:file.assignments,importedAt:file.importedAt});
            resetFilters();notice='';
          }),remap));
        }
        const rosterSize=out.reps.filter(r=>r.ranked!==false).length;
        const wiperFiles=b.wipers.filter(f=>!f.excluded&&!b.wipers.some(n=>!n.excluded&&n.replaces===f.id)).length;
        const summary=rosterSize+' representatives · '+out.teams.length+' teams';
        body.append(element('p',summary+(wiperFiles>1?' · '+wiperFiles+' Wiper files combined':'')));
        if(out.issues.some(i=>i.code==='ambiguous-scorecard')){
          const unlinked=out.reps.some(r=>r.ranked===false&&r.name!=='Unattributed Representative');
          body.append(element('p',unlinked?
            'Repeated names have Wiper counts at team level. Assign them under “Missing or unmatched data” if you know the representative.':
            'Repeated names are kept separate by source row.'));
        }
        if(!label)body.append(element('p','Cash = Consumer opportunities ÷ (Consumer + Insurance + Commercial opportunities). 15% or higher → Retail. Other teams → Referral.'));
        if(out.wipersOnly&&out.reps.length)body.append(element('p','The roster comes from Wipers. Appointment and opportunity totals remain N/A.'));
        if(out.reps.length){
          const search=input('search',query,v=>{query=v;render();});search.id='monthlyPreviewSearch';search.placeholder='Representative or coach';body.append(field('Filter preview',search));
          const includes=value=>!query||M.key(value).includes(M.key(query));
          const filter=fn=>{if(!busy){fn();render();}};
          if(out.managers){
            body.append(field('Manager',select([['','All managers'],...out.managers.map(m=>[m.manager,m.manager])],managerFilter,v=>filter(()=>{managerFilter=v;coachFilter='';}))));
            if(!label)body.append(field('Area',select([['all','All Teams'],['retail','Retail'],['referral','Referral']],areaFilter,v=>filter(()=>{areaFilter=v;coachFilter='';}))));
            const coaches=out.teams.filter(t=>(!managerFilter||(t.manager||'Unassigned Manager')===managerFilter)&&(areaFilter==='all'||t.area===areaFilter));
            body.append(field('Coach',select([['','All coaches'],...coaches.map(t=>[t.coach,t.coach])],coachFilter,v=>filter(()=>coachFilter=v))));
          }
          const scopeMatch=r=>(!managerFilter||(r.manager||'Unassigned Manager')===managerFilter)&&(areaFilter==='all'||r.area===areaFilter)&&(!coachFilter||r.coach===coachFilter);
          const buildTotals=()=>{
            const totals=element('div');
            if(out.managers){
              const scoped=!managerFilter&&areaFilter==='all'&&!coachFilter?out:M.compile(b,{manager:managerFilter,area:areaFilter,coach:coachFilter});
              totals.append(element('h3','Manager totals'),table(['Manager','Coaches','Representatives','Total source','Consumer share',...M.SEGMENTS.map(s=>s+' apps / opps'),'Wipers accepted / offered','Missing Wiper reps'],scoped.managers.map(m=>[m.manager,m.coachCount,m.repCount,m.totalSource,percent(m.share),...M.SEGMENTS.map(s=>ratio(m.segments[s])),ratio(m.wiper),m.wiper.missingRepresentatives])));
              totals.append(details('Source coverage',table(['Source','Original coverage label','Included'],[...out.sourcePeriods.map(p=>['Opportunity',p,'Yes']),...out.coverage.map(c=>[c.source,c.reportLabel||c.reportDate,c.included?'Yes':'No'])])));
            }
            const teams=out.teams.filter(t=>includes(t.coach)&&scopeMatch(t));
            totals.append(element('h3','Team totals'));
            const shares=new Map(out.coachAssignments.map(c=>[c.key,c.share]));
            const teamTable=table(['Coach','Manager','Total source','Area','Reps','Cash share','Commercial apps / opps','Consumer (Cash) apps / opps','Insurance apps / opps','Wipers accepted','Wipers offered','Wiper rate'],teams.map(t=>[t.coach,t.manager||'Unassigned Manager',t.totalSource||'Calculated total',t.area||'referral',t.repCount,percent(shares.get(M.key(t.coach))),...M.SEGMENTS.map(s=>ratio(t.segments[s])),t.wiper.accepted,t.wiper.offered,percent(t.wiper.rate)]));teamTable.id='monthlyTeamPreview';totals.append(teamTable);
            return totals;
          };
          body.append(label?details('Team and manager totals',out.reps.length>256?buildTotals:buildTotals()):buildTotals());
          const reps=out.reps.filter(r=>r.ranked!==false&&includes(r.name+' '+r.coach)&&scopeMatch(r));
          const repTable=table(['Representative','Coach','Manager','Area','Commercial apps / opps','Consumer (Cash) apps / opps','Insurance apps / opps','Wipers accepted','Wipers offered','Wiper rate'],reps.slice(0,150).map(r=>[r.name,r.coach,r.manager||'Unassigned Manager',r.area||'referral',...M.SEGMENTS.map(s=>ratio(r.segments[s])),r.wiper.accepted,r.wiper.offered,percent(r.wiper.rate)]));repTable.id='monthlyRepPreview';body.append(repTable);
          if(reps.length>150)body.append(element('p',`Showing 150 of ${reps.length} representatives. Filter by name or coach to find others.`));
        }
        if(!options.readOnly&&out.partial&&canSave(out))body.append(element('p','Missing values stay N/A. You can save now and add more data later.'));
        const blockers=out.issues.filter(i=>i.severity==='blocker');
        if(blockers.length){const box=element('div');box.setAttribute('role','alert');box.append(element('strong','Before saving:'),...blockers.slice(0,10).map(i=>element('p',i.message)));body.append(box);}
        const adjustments=element('div');
        if(b.scope==='mixed')adjustments.append(table(['Coach','Cash / all opportunities','Cash share','Area'],out.coachAssignments.map(c=>[c.coach,c.complete?`${c.cash} / ${c.total}`:'Incomplete counts',percent(c.share),options.readOnly?c.area||'Unassigned':select([['',c.automatic?`Automatic — ${c.automatic==='retail'?'Monthly Retail':'Monthly Referral'}`:'Choose area'],['retail','Monthly Retail (manual)'],['referral','Monthly Referral (manual)']],c.override,v=>change(()=>{if(v)b.coachAreas[c.key]=v;else delete b.coachAreas[c.key];}))])));
        if(!options.readOnly)adjustments.append(field('Fully blank segment groups',select([['missing','Missing / unknown'],['no-activity','No activity in this export']],b.blankSegments,v=>change(()=>b.blankSegments=v))));
        for(const f of b.wipers){
          const body=element('div');body.append(element('strong',f.name));
          if(!options.readOnly)body.append(field('Corrects an earlier file',select([['','Adds counts'],...b.wipers.filter(x=>x.id!==f.id).map(x=>[x.id,x.name])],f.replaces,v=>change(()=>f.replaces=v))));
          const labels=new Map();
          for(const row of f.rows)labels.set(row.reportDate||row.reportLabel,row.reportLabel);
          let n=0;for(const [label,original] of labels){const a=f.assignments?.[label]||{};body.append(field(`Source group ${++n} · ${original||label||'(blank label)'}`,options.readOnly?element('span',a.exclude?'Excluded':'Included'):select([['include','Include'],['exclude','Exclude']],a.exclude?'exclude':'include',v=>change(()=>{f.assignments=f.assignments||{};f.assignments[label]={...a,exclude:v==='exclude'};}))));}
          adjustments.append(body);
        }
        body.append(details('Optional team assignments and file corrections',adjustments,blockers.some(i=>i.code==='area-required')));
        if(!label&&b.opportunity?.mappingRequired&&!b.opportunity.scorecard&&!options.readOnly){
          const src=b.opportunity,form=element('div'),map={coach:0,name:1,period:2,headerRows:3,columns:{}};
          const width=Math.max(...src.aoa.slice(0,5).map(r=>r.length)),cols=Array.from({length:width},(_,i)=>[String(i),`${i+1}: ${src.aoa.slice(0,3).map(r=>r[i]||'').join(' / ')}`]);
          for(const k of ['coach','name','period'])form.append(field(k==='period'?'Unused export label column':k,select(cols,String(map[k]),v=>map[k]=Number(v))));
          let offset=3;for(const s of M.SEGMENTS)for(const m of ['opportunities','appointments','rate']){const k=s+':'+m;map.columns[k]=offset++;form.append(field(k,select(cols,String(map.columns[k]),v=>map.columns[k]=Number(v))));}
          form.append(field('First data row',input('number',4,v=>map.headerRows=Number(v)-1)),button('Use column mapping',()=>{try{change(()=>b.opportunity=M.source(src.aoa,src.name,map));}catch(e){notice=e.message;render();}}));
          form.append(table(['Row','Cells'],src.aoa.slice(0,8).map((r,i)=>[i+1,r.join(' | ')])));body.append(details('Changed file structure — map columns',form,true));
        }
        if(out.issues.length){
          const diagnostics=()=>{
            const diagnostic=element('div'),choices=element('datalist');
            choices.id='monthlyRepresentativeChoices';
            const choiceLabel=r=>`${r.name} - ${r.coach} (${r.area||'unassigned'}; row ${r.sourceRow})`;
            const choiceIds=new Map(out.reps.filter(r=>r.ranked!==false).map(r=>[choiceLabel(r),r.id]));
            const suggest=value=>{
              const search=M.key(value);
              choices.replaceChildren();
              for(const label of choiceIds.keys()){
                if(search&&!M.key(label).includes(search))continue;
                const option=element('option');option.value=label;choices.append(option);
                if(choices.childElementCount>=60)break;
              }
          };
          diagnostic.append(choices);
          const issues=out.issues.filter(i=>!query||M.key(JSON.stringify(i)).includes(M.key(query))).sort((a,c)=>Number(c.severity==='blocker')-Number(a.severity==='blocker'));
          diagnostic.append(table(['Record / issue','Source / row','Counts / optional correction'],issues.slice(0,200).map(i=>{
            const action=element('div');if(i.exported!==undefined)action.append(element('p',`Exported: ${i.exported} · Calculated detail: ${i.calculated}`));if(i.accepted)action.append(element('p',`Accepted: ${count(i.accepted)} · Offered: ${count(i.offered)}`));
            if(!options.readOnly&&i.contributionId){
              let target=b.allocations[i.contributionId]?.repId||'';
              const choose=input('text','',v=>target=choiceIds.get(v)||'');choose.setAttribute('list',choices.id);choose.onfocus=choose.oninput=()=>suggest(choose.value);choose.placeholder='Choose representative';action.append(choose,button('Assign',()=>{if(!target){notice='Choose a representative from the list.';render();return;}change(()=>b.allocations[i.contributionId]={repId:target,reason:'Assigned in monthly import preview'});}),button('Exclude row',()=>change(()=>b.allocations[i.contributionId]={exclude:true,reason:'Excluded in monthly import preview'})));
            }
            return [i.name?i.name+' — '+i.message:i.message,`${i.source||''}${i.row?' · row '+i.row:''}`,action];
          })));
          if(issues.length>200)diagnostic.append(element('p',`Showing 200 of ${issues.length} issues. Filter the preview to narrow the list.`));
          return diagnostic;
          };
          body.append(details(`Missing or unmatched data (${out.issues.length})`,diagnostics,blockers.some(i=>i.contributionId)));
        }
        if(wiperFiles)body.append(details('Contributing Wiper rows',()=>table(
          ['Representative','Coach','File','Row','Accepted','Offered'],
          out.reps.filter(r=>M.key(r.name+' '+r.coach).includes(M.key(query))).slice(0,150)
            .flatMap(r=>r.wiper.contributions.map(c=>[r.name,r.coach,c.file,c.row,c.accepted,c.offered]))
        )));
        body.append(details('Roster changes',()=>table(['Change','Representative','From','To'],M.changes(prior,b,options.previousRoster||[],out.reps).map(c=>[c.type,c.name,c.from,c.to]))));
        if(options.readOnly)body.append(element('p',`Loaded ${loaded(b.importedAt)}`));
        dialog.scrollTop=scroll;
      };
      overlay.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();stop();}if(e.key==='Tab'){const nodes=[...dialog.querySelectorAll('button,input,select,summary')].filter(n=>!n.disabled&&n.getClientRects().length);const first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&root.document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&root.document.activeElement===last){e.preventDefault();first?.focus();}}};
      refresh().then(()=>dialog.querySelector('input,button')?.focus()).catch(error=>{reviewOpen=false;overlay.remove();reject(error);});
    });
  }
  root.CoachToolsMonthlyReview={read,review,sheetRows};
})(typeof window!=='undefined'?window:globalThis);
