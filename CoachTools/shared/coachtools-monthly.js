/* Monthly export adapter. Pure functions; no legacy mappings or global state changes. */
(function(root){
  'use strict';
  const VERSION=1, SEGMENTS=['commercial','consumer','insurance'];
  const clone=x=>JSON.parse(JSON.stringify(x));
  const display=x=>String(x??'').normalize('NFKC').trim().replace(/\s+/gu,' ');
  const key=x=>display(x).replace(/\p{Cf}/gu,'').toLowerCase();
  const header=x=>key(x).replace(/[_\s]+/g,' ');
  const validDate=x=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
  function date(x){
    const s=display(x), m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    const d=m?`${m[3]}-${m[1].padStart(2,'0')}-${m[2].padStart(2,'0')}`:s;
    try{return validDate(d)?d:'';}catch(_){return '';}
  }
  function fiscal(x){const m=display(x).match(/(\d{4}-\d{2}-\d{2})\s*[-–—]\s*(\d{4}-\d{2}-\d{2})/);return m&&date(m[1])&&date(m[2])&&m[1]<=m[2]?{start:m[1],end:m[2],id:m[1]+'_'+m[2],label:display(x)}:null;}
  // Compare canonical content as well as this locator when deduplicating.
  function fingerprint(s){let a=2166136261,b=5381;for(let i=0;i<s.length;i++){a=Math.imul(a^s.charCodeAt(i),16777619);b=Math.imul(b,33)^s.charCodeAt(i);}return `monthly-${(a>>>0).toString(16)}-${(b>>>0).toString(16)}-${s.length}`;}
  function decode(buffer){const b=new Uint8Array(buffer);return new TextDecoder(b[0]===255&&b[1]===254?'utf-16le':b[0]===254&&b[1]===255?'utf-16be':'utf-8',{fatal:true}).decode(b).replace(/^\uFEFF/,'');}
  // Both the synchronous report API and the interactive importer run exactly
  // the same parser. The latter yields to input and paint between batches.
  function finish(steps){
    let step;
    do{step=steps.next();}while(!step.done);
    return step.value;
  }
  async function runBatches(steps,job={}){
    let started=Date.now(),count=0;
    for(;;){
      if(job.cancelled)throw Object.assign(new Error('Upload stopped. Your previous selection is unchanged.'),{cancelled:true});
      const step=steps.next();
      if(step.done)return step.value;
      if(++count<4&&Date.now()-started<8)continue;
      job.progress?.(step.value);
      if(root.scheduler?.yield)await root.scheduler.yield();
      else if(typeof setTimeout==='function')await new Promise(resolve=>setTimeout(resolve,0));
      started=Date.now();count=0;
    }
  }
  const delimited=text=>finish(delimitedSteps(text));
  const delimitedAsync=(text,job)=>runBatches(delimitedSteps(text),job);
  function* delimitedSteps(text){
    // RFC-style quoting applies to both TSV and CSV, including embedded newlines.
    const first=text.split(/\r?\n/,1)[0], separator=first.includes('\t')?'\t':',';
    const rows=[],row=[];let value='',quoted=false;
    for(let i=0;i<text.length;i++){
      if((i&32767)===0)yield 'Reading text · '+rows.length+' rows';
      const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){value+='"';i++;}else if(quoted||!value) quoted=!quoted;else value+=c;}else if(!quoted&&(c===separator||c==='\n'||c==='\r')){row.push(value);value='';if(c!==separator){rows.push(row.splice(0));if(c==='\r'&&text[i+1]==='\n')i++;}}else value+=c;
    }
    if(quoted)throw new Error('Unclosed quoted field.');if(value||row.length){row.push(value);rows.push(row);}return rows;
  }
  function legacyKind(aoa){
    const first=(aoa[0]||[]).map(header);
    if(!first.includes('coach full name')&&first.includes('employee full name')&&['wipers accepted','count wipers accepted'].some(x=>first.includes(x))&&['wipers offered','count wipers offered'].some(x=>first.includes(x)))return 'wiper';
    if(aoa.slice(0,3).some(r=>r.some(c=>header(c)==='opportunity latest segment')) || (aoa[1]||[]).some(c=>SEGMENTS.includes(key(c))))return 'opportunity';
    return '';
  }
  function fileKind(filename){
    const words=key(filename).replace(/[^a-z0-9]+/g,' ');
    const kpi=/\bkpi(?:s|export)?\b/.test(words),wiper=/\bwipers?(?:export)?\b/.test(words);
    return kpi===wiper?'':kpi?'opportunity':'wiper';
  }
  const scoreLabel=x=>header(x).replace(/[^a-z0-9%]+/g,' ').trim();
  const identityLabels={
    name:/^(?:rep(?:resentative)?|employee|agent|associate|staff|team member)(?: full)?(?: name)?$|^(?:full )?name$/,
    coach:/^(?:employee immediate supervisor|coach|supervisor|team lead|team leader|team)(?: full)?(?: name)?$/,
    manager:/^(?:mgr|manager|operations manager)(?: full)?(?: name)?$/,
    period:/^(?:fiscal|reporting|report)? ?(?:date|period|month)$/
  };
  function measure(label){
    const segment=label.match(/^(commercial|consumer|cash|insurance) (opps?|opportunit(?:y|ies)|apps?|appts?|appointments?|ar|(?:appt|appointment) (?:rate|%))$/);
    if(segment){
      const s=segment[1]==='cash'?'consumer':segment[1];
      const metric=/^opp/.test(segment[2])?'opportunities':/rate|%|^ar$/.test(segment[2])?'rate':'appointments';
      return {kind:'opportunity',column:s+':'+metric,name:title(s)+' '+(metric==='rate'?'Appointment Rate':title(metric))};
    }
    const extra=label.match(/^(sms|email|itac) (accepted|offered|opportunities|rate|%)$/);
    if(extra)return {kind:'opportunity',name:(extra[1]==='email'?'Email':extra[1].toUpperCase())+' '+(/rate|%/.test(extra[2])?'Rate':extra[1]==='itac'?extra[2].toUpperCase():title(extra[2]))};
    if(/^(?:appt|appointment) rate$/.test(label))return {kind:'opportunity',name:'Appt Rate'};
    const wiper=label.match(/^(?:count )?wipers? (accepted|offered|asked|count|jobs|acceptance rate|rate|%)(?: vaps?)?$/);
    if(wiper)return {kind:'wiper',column:/accepted|count/.test(wiper[1])?'accepted':/asked|offered|jobs/.test(wiper[1])?'offered':'rate'};
    return null;
  }
  // Generic uploads also include weekly files and already normalized monthly
  // datasets. Only claim strong scorecard signatures outside a monthly picker.
  function scoreHeader(aoa,kind){
    let best=null;
    for(let i=0;i<Math.min(60,aoa.length);i++){
      const row=aoa[i]||[];
      if(!kind&&!row.some(x=>typeof x==='string'&&/wiper|appt|appoint|opport|itac|sms|email|consumer|commercial|insurance/i.test(x)))continue;
      const labels=Array.from(row,scoreLabel);
      if(!kind&&labels.includes('manager source')&&labels.includes('total source'))return null;
      const metrics=labels.map(measure);
      const roles={};
      for(const [role,pattern] of Object.entries(identityLabels)){
        const index=labels.findIndex(label=>pattern.test(label));
        roles[role]=index<0?null:index;
      }
      const wipers=metrics.filter(m=>m?.kind==='wiper').length,kpis=metrics.filter(m=>m?.kind==='opportunity').length;
      const detected=wipers&&(labels.includes('coach full name')||labels.some(l=>/^wipers? .+ vaps?$|^wipers? acceptance rate$/.test(l)))?'wiper':
        kpis>=2&&(labels.slice(0,3).every(l=>!l)||roles.period==null&&labels.includes('appt rate')&&kpis>=4)?'opportunity':'';
      if(!kind){if(detected)return {kind:detected};continue;}
      const score=(kind||detected)==='wiper'?wipers:kpis;
      const weight=score*4+(roles.name!=null?2:0)+(roles.coach!=null?1:0);
      if(!best||weight>best.weight)best={index:i,labels,roles,metrics,kind:kind||detected,weight};
    }
    return best;
  }
  function detect(aoa,filename=''){
    return legacyKind(aoa)||scoreHeader(aoa)?.kind||fileKind(filename);
  }
  function opportunityMapping(aoa){
    const metricRow=aoa.findIndex((r,i)=>i<8&&r.some(c=>header(c)==='opportunities')&&r.some(c=>header(c)==='appt rate'));
    if(metricRow<1)return null;
    const columns={}, fields=[], used=new Set();let segment='';
    for(let i=0;i<(aoa[metricRow]||[]).length;i++){
      const upper=key(aoa[metricRow-1]?.[i]);if(SEGMENTS.includes(upper))segment=upper;
      const label=display(aoa[metricRow][i]);if(!label||!segment)continue;
      const metric={'opportunities':'opportunities','appointments':'appointments','appt rate':'rate'}[header(label)];
      if(metric){if(columns[segment+':'+metric]!==undefined)return null;columns[segment+':'+metric]=i;}
      const base=title(segment)+' '+(metric==='rate'?'Appointment Rate':label.replace(/_/g,' ')), n=fields.filter(f=>f.base===base).length;
      const name=base+(n?' ('+(n+1)+')':'');
      const values=aoa.slice(metricRow+1).map(r=>display(r[i])),isRate=/rate|percent|%/i.test(label)||values.some(v=>v.endsWith('%'));const sample=values.filter(v=>v&&!v.endsWith('%')&&Number.isFinite(Number(v)));const inputUnit=sample.some(v=>Number(v)>1)?'percentage-points':'fraction';
      fields.push({name,base,index:i,segment,inputUnit,kind:isRate?'percentage':'number',storageUnit:isRate?'fraction':'number'});used.add(i);
    }
    if(SEGMENTS.some(s=>['opportunities','appointments','rate'].some(m=>columns[s+':'+m]===undefined)))return null;
    const first=Math.min(...used), identity=(aoa[metricRow]||[]).slice(0,first).map(header);
    const named=(labels,fallback)=>{const i=identity.findIndex(h=>labels.includes(h));return i<0?fallback:i;};
    if(first!==3&&first!==4)return null;
    return {manager:first===4?named(['manager','manager name'],0):null,coach:named(['coach','coach name'],first-3),name:named(['representative','employee full name'],first-2),period:named(['fiscal period','reporting period'],first-1),headerRows:metricRow+1,columns,fields};
  }
  const total=x=>/^(grand total|total|subtotal)$/i.test(display(x));
  function rowKind(r,map){
    if(map.manager!=null&&total(r[map.manager]))return 'grand';
    if(total(r[map.coach]))return map.manager!=null?'manager':'grand';
    if(total(r[map.name]))return 'coach';
    return 'detail';
  }
  function cell(raw,rate=false){
    const s=display(raw);if(!s)return {value:null,status:'missing',raw:s};if(s==='*')return {value:null,status:'suppressed',raw:s};
    if(/^(n\/?a|not applicable|—)$/i.test(s))return {value:null,status:'not-applicable',raw:s};
    const n=Number(s.replace(/,/g,'').replace(/%$/,''));
    if(!/^-?(?:\d+(?:,\d{3})*(?:\.\d+)?|\.\d+)%?$/.test(s)||!Number.isFinite(n)||n<0||(!rate&&!Number.isSafeInteger(n))||(!rate&&s.endsWith('%'))||(rate&&n>100))return {value:null,status:'invalid',raw:s};
    return {value:rate?(s.endsWith('%')?n/100:n):n,status:'valid',raw:s};
  }
  function scorecardMapping(aoa,kind,manual,legacy){
    const fixed=manual?.headerRows;
    const head=fixed>0?scoreHeader([aoa[fixed-1]],kind):scoreHeader(aoa,kind);
    if(!head)return null;
    const headerRows=fixed??head.index+1,rows=aoa.slice(headerRows);
    const map={...head.roles,columns:{},fields:[],headerRows};
    const measures=head.metrics.map((m,i)=>m?.kind===kind?{...m,index:i}:null).filter(Boolean);
    if(legacy&&kind==='opportunity'){
      const original=opportunityMapping(aoa);
      if(original)Object.assign(map,original);
    }else{
      for(const m of measures){
        if(m.column)map.columns[m.column]=m.index;
        if(!m.name)continue;
        const rate=m.name.endsWith(' Rate');
        const points=rate&&rows.some(r=>Number(r[m.index])>1);
        map.fields.push({name:m.name,base:m.name,index:m.index,kind:rate?'percentage':'number',
          inputUnit:points?'percentage-points':'fraction',storageUnit:rate?'fraction':'number'});
      }
      // Tableau leaves the four dimension labels blank on KPI crosstabs.
      // Locate them relative to the measures, even with blank leading columns.
      if(kind==='opportunity'&&map.name==null&&measures.length){
        const start=measures[0].index;
        const hasPeriod=map.period!=null||rows.some(r=>/^fiscal\b/i.test(display(r[start-1]))||fiscal(r[start-1]));
        const standard=start>=4&&head.labels.slice(start-4,start).every(x=>!x);
        const grouped=start>=2&&rows.some(r=>total(r[start-1])&&display(r[start-2])&&!total(r[start-2]));
        if(standard||grouped||hasPeriod&&start>=2){
          if(hasPeriod||standard&&!grouped)map.period??=start-1;
          map.name=(map.period??start)-1;
          if(map.name>=1)map.coach??=map.name-1;
          if(map.name>=2)map.manager??=map.name-2;
        }
      }
      if(kind==='wiper'){
        // A manually assigned Wipers file may just say Accepted / Offered.
        for(const [column,pattern] of [['accepted',/^accepted$/],['offered',/^(offered|asked)$/],['rate',/^(acceptance rate|rate)$/]]){
          const i=head.labels.findIndex(label=>pattern.test(label));
          if(i>=0)map.columns[column]??=i;
        }
      }
    }
    for(const role of ['name','coach','manager'])if(manual?.[role]!==undefined)map[role]=manual[role];
    if([map.name,map.coach,map.manager].includes(map.period))map.period=null;
    return map;
  }
  function* parseScorecard(result,manual,legacy){
    const {aoa,kind}=result,map=scorecardMapping(aoa,kind,manual,legacy);
    result.scorecard=true;result.mapping=map;
    if(!map||map.name==null){result.mappingRequired=true;return result;}
    const roles=[map.name,map.coach,map.manager].filter(i=>i!=null);
    const width=aoa.reduce((max,row)=>Math.max(max,row.length),0);
    if(roles.some(i=>!Number.isInteger(i)||i<0||i>=width)||new Set(roles).size!==roles.length)
      throw new Error('Choose separate columns for representatives, coaches and managers.');
    if(!Number.isInteger(map.headerRows)||map.headerRows<0||map.headerRows>=aoa.length){result.mappingRequired=true;return result;}
    const wiper=kind==='wiper',data=aoa.slice(map.headerRows);
    const grouped=data.some(r=>total(r[map.name])&&(display(r[map.coach])||display(r[map.manager])))||
      data.some(r=>!display(r[map.name])&&(display(r[map.coach])||display(r[map.manager])))&&data.some(r=>display(r[map.name])&&!display(r[map.coach]));
    result.fields=map.fields;
    result.hasCoach=map.coach!=null;
    let manager='',coach='';
    for(const [i,r] of data.entries()){
      if(i%64===0)yield 'Reading representatives · '+i+' / '+data.length;
      const name=display(r[map.name]),mgr=display(r[map.manager]),lead=display(r[map.coach]),label=display(r[map.period]);
      if(!name&&!mgr&&!lead)continue;
      if(map.headerRows&&name&&r.every((v,j)=>display(v)===display(aoa[map.headerRows-1][j])))continue;
      const grand=[mgr,lead,name,label].some(v=>key(v)==='grand total');
      if(grand||!grouped){manager='';coach='';}
      if(mgr&&!total(mgr)){if(key(mgr)!==key(manager))coach='';manager=mgr;}
      if(lead&&!total(lead))coach=lead;
      let rowKind='detail';
      if(grand)rowKind='grand';
      else if(!name||total(name)){
        if(lead&&!total(lead))rowKind='coach';
        else if(mgr&&!total(mgr)){rowKind='manager';coach='';}
        else continue;
      }
      const base={row:map.headerRows+i+1,kind:rowKind,manager,coach,name};
      if(wiper){
        const {accepted,offered,rate}=map.columns;
        const exportedRate=numericCell(r[rate],true,Number(r[rate])>1?'percentage-points':'fraction');
        result.rows.push({...base,reportLabel:label,reportDate:date(label),accepted:cell(r[accepted]),offered:cell(r[offered]),exportedRate});
      }else{
        const segments={};
        for(const s of SEGMENTS)segments[s]=Object.fromEntries(['opportunities','appointments','rate'].map(m=>{
          const col=map.columns[s+':'+m];
          return [m,m==='rate'?numericCell(r[col],true,map.fields.find(f=>f.index===col)?.inputUnit):cell(r[col])];
        }));
        const fields=Object.fromEntries(map.fields.map(f=>[f.name,{...numericCell(r[f.index],f.kind==='percentage',f.inputUnit),kind:f.kind}]));
        // A hierarchy label by itself is not an exported subtotal.
        if(rowKind!=='detail'&&!Object.values(fields).some(c=>c.status==='valid'))continue;
        result.rows.push({...base,period:fiscal(label),periodLabel:label,segments,fields});
      }
    }
    result.mappingRequired=!result.rows.some(r=>r.kind==='detail'&&r.name);
    return result;
  }
  const source=(aoa,name,manual)=>finish(sourceSteps(aoa,name,manual));
  const sourceAsync=(aoa,name,manual,job)=>runBatches(sourceSteps(aoa,name,manual),job);
  function* sourceSteps(aoa,name,manual){
    const legacy=legacyKind(aoa);
    const kind=manual?.kind||legacy||detect(aoa,name)||(manual?.columns?'opportunity':'');
    if(!['opportunity','wiper'].includes(kind))throw new Error('Choose the KPI or Wipers slot for this file.');
    const parts=[],raw=[];
    for(let offset=0;offset<aoa.length;offset+=128){
      yield 'Checking rows · '+offset+' / '+aoa.length;
      const block=aoa.slice(offset,offset+128);
      raw.push(...clone(block));
      for(const r of block)if(r.some(c=>display(c)))parts.push(JSON.stringify(r.map(c=>String(c??'').normalize('NFKC').trim())));
    }
    const canonical='['+parts.join(',')+']';
    const result={id:fingerprint(canonical),canonical,name,kind,aoa:raw,rows:[],assignments:{},importedAt:new Date().toISOString()};
    if(!manual?.columns&&(legacy!==kind||manual?.name!==undefined))return yield* parseScorecard(result,manual,legacy===kind);
    if(kind==='opportunity'){
      const map=manual?.columns?manual:opportunityMapping(aoa);result.mapping=map;
      if(!map){result.mappingRequired=true;return result;}
      const indices=[map.coach,map.name,map.period,...SEGMENTS.flatMap(s=>['opportunities','appointments','rate'].map(m=>map.columns[s+':'+m]))];
      if(indices.some(i=>!Number.isInteger(i)||i<0)||new Set(indices).size!==12||!Number.isInteger(map.headerRows)||map.headerRows<1)throw new Error('Choose twelve distinct columns and a valid first data row.');
      result.fields=map.fields||[];
      for(const [i,r] of aoa.slice(map.headerRows).entries()){
        if(i%64===0)yield 'Reading opportunities · '+i+' rows';
        if(!r.some(c=>display(c)))continue;
        const segments={};for(const s of SEGMENTS)segments[s]=Object.fromEntries(['opportunities','appointments','rate'].map(m=>[m,cell(r[map.columns[s+':'+m]],m==='rate')]));
        const fields=Object.fromEntries(result.fields.map(f=>[f.name,{...numericCell(r[f.index],f.kind==='percentage',f.inputUnit),kind:f.kind}]));
        result.rows.push({row:i+map.headerRows+1,kind:rowKind(r,map),manager:map.manager==null?'':display(r[map.manager]),coach:display(r[map.coach]),name:display(r[map.name]),period:fiscal(r[map.period]),periodLabel:display(r[map.period]),segments,fields});
      }
    }else{
      const h=(aoa[0]||[]).map(header),col=(...labels)=>h.findIndex(v=>labels.includes(v));
      const coachCol=col('employee immediate supervisor name','coach','supervisor'), accepted=col('wipers accepted','count wipers accepted'),offered=col('wipers offered','count wipers offered');result.hasCoach=coachCol>=0;
      result.mapping={name:col('employee full name'),coach:coachCol<0?null:coachCol,manager:null,headerRows:1};
      for(const [i,r] of aoa.slice(1).entries()){
        if(i%128===0)yield 'Reading Wipers · '+i+' rows';
        if(!r.some(c=>display(c)))continue;
        const name=display(r[col('employee full name')]),coach=coachCol<0?'':display(r[coachCol]),reportLabel=display(r[col('report date')]);
        const kind=total(reportLabel)?'grand':total(coach)?'period':total(name)?'coach':'detail';
        result.rows.push({row:i+2,kind,coach,name,reportLabel,reportDate:date(reportLabel),accepted:cell(r[accepted]),offered:cell(r[offered])});
      }
    }
    return result;
  }
  function numericCell(raw,rate=false,inputUnit='fraction'){
    if(raw!==undefined&&raw!==null&&!display(raw))return {value:null,status:'blank',raw:''};
    if(rate){const c=cell(raw,true);if(c.value!==null&&!String(raw).trim().endsWith('%')&&inputUnit==='percentage-points')c.value/=100;return c;}
    const s=display(raw);if(!s||s==='*'||/^(n\/?a|not applicable|—)$/i.test(s))return cell(raw);
    const value=Number(s.replace(/,/g,''));return /^-?(?:\d+(?:,\d{3})*(?:\.\d+)?|\.\d+)$/.test(s)&&Number.isFinite(value)?{value,status:'valid',raw:s}:{value:null,status:'invalid',raw:s};
  }
  function create(scope='retail'){return {version:VERSION,dateMode:'undated',scope,opportunity:null,wipers:[],coachAreas:{},allocations:{},consumerAsCash:true,blankSegments:'missing',partialAcknowledged:false};}
  // Explicit upload categories are independent; old scope-only bundles retain auto assignment.
  function forArea(bundle,area){
    if(!['retail','referral'].includes(area))throw new Error('Choose Monthly Retail or Monthly Referral.');
    return {...clone(bundle),uploadArea:area,scope:area};
  }
  function referralWipersOnly(b){return !b?.opportunity&&(b?.uploadArea||b?.scope)==='referral';}
  function bundleName(b){return b.opportunity?.name||(b.wipers||[]).filter(f=>!f.excluded&&!b.wipers.some(n=>!n.excluded&&n.replaces===f.id)).map(f=>f.name).join(', ')||'Monthly Wipers';}
  // Existing saved bundles retain their original calculations until edited.
  function asUndated(bundle){return {...clone(bundle),dateMode:'undated',consumerAsCash:true};}
  function coachAssignments(b){
    const coaches=new Map();
    for(const r of b.opportunity?.rows||[]){
      if((r.kind&&r.kind!=='detail')||!r.coach||!r.name)continue;
      const k=key(r.coach),c=coaches.get(k)||{key:k,coach:r.coach,cash:0,total:0,complete:true};
      for(const s of SEGMENTS){
        const g=r.segments[s],noActivity=b.blankSegments==='no-activity'&&Object.values(g).every(v=>v.status==='missing');
        if(g.opportunities.status!=='valid'&&!noActivity){c.complete=false;continue;}
        const n=noActivity?0:g.opportunities.value;c.total+=n;if(s==='consumer')c.cash+=n;
      }
      coaches.set(k,c);
    }
    return [...coaches.values()].map(c=>{const share=c.complete&&c.total>0?c.cash/c.total:null,automatic=share!==null&&share>=0.15?'retail':'referral',override=b.coachAreas?.[c.key]||'',uploadArea=['retail','referral'].includes(b.uploadArea)?b.uploadArea:'';return {...c,share,automatic,override,area:uploadArea||override||automatic};});
  }

  // A review edits assignments and source settings only. Rows and original
  // cells stay immutable until the verified import takes its own snapshot.
  function draft(bundle){
    const sourceCopy=f=>f&&({...f,assignments:clone(f.assignments||{})});
    return {...bundle,opportunity:sourceCopy(bundle.opportunity),wipers:bundle.wipers.map(sourceCopy),
      coachAreas:{...bundle.coachAreas},allocations:{...bundle.allocations}};
  }
  function add(bundle,src,copy=clone){
    const copySource=()=>copy===draft?{...src,assignments:clone(src.assignments||{})}:clone(src);
    const b=copy(bundle);b.partialAcknowledged=false;
    if(['retail','referral'].includes(b.uploadArea))b.scope=b.uploadArea;
    else if(src.mapping?.manager!=null||src.hasCoach)b.scope='mixed';
    if(src.kind==='opportunity'){
      if(b.opportunity?.canonical===src.canonical)return {bundle:b,duplicate:true};
      const oldPeriods=new Set((b.opportunity?.rows||[]).filter(r=>!r.kind||r.kind==='detail').map(r=>r.period?.id||r.periodLabel)),newPeriods=new Set(src.rows.filter(r=>!r.kind||r.kind==='detail').map(r=>r.period?.id||r.periodLabel));
      if(b.opportunity&&((!src.scorecard&&b.dateMode==='undated'&&src.mapping?.manager==null)||[...newPeriods].some(p=>p&&!oldPeriods.has(p)))){b.wipers=[];b.allocations={};if(b.dateMode==='undated')b.coachAreas={};}
      b.opportunity=copySource();
    }else{if(b.wipers.some(f=>f.canonical===src.canonical))return {bundle:b,duplicate:true};b.wipers.push(copySource());}
    return {bundle:b,duplicate:false};
  }
  function compileLegacy(b,filter={}){
    if(b?.version!==VERSION)throw new Error('Unsupported monthly bundle version. Reimport the source exports.');
    const undated=b.dateMode==='undated',assignments=coachAssignments(b),coachAreas=new Map(assignments.map(c=>[c.key,c.area]));
    let reps=[];
    const issues=[],teams=[],op=b?.opportunity,active=(b?.wipers||[]).filter(f=>!f.excluded&&!b.wipers.some(n=>!n.excluded&&n.replaces===f.id)),coverage=[];
    const issue=(code,message,extra={},severity='warning')=>issues.push({code,message,severity,...extra});
    if(!op)issue('opportunity-required','Upload one Opportunity file to establish the roster.',{},'blocker');
    if(op?.mappingRequired)issue('mapping-required','Review the changed Opportunity header layout and map its columns.',{},'blocker');
    const periods=[...new Map((op?.rows||[]).filter(r=>r.period).map(r=>[r.period.id,r.period])).values()];
    if(!undated&&op&&periods.length!==1)issue('fiscal-period','Opportunity rows must describe one fiscal reporting period.',{},'blocker');
    const period=!undated&&periods.length===1?periods[0]:null,byName=new Map();
    for(const r of op?.rows||[]){
      if(!r.name||!r.coach){issue('blank-identity','Opportunity row excluded: representative or coach is blank.',{source:op.name,row:r.row,counts:r.segments});continue;}
      if(!undated&&(!r.period||r.period.id!==period?.id)){issue('invalid-fiscal','Review this row’s fiscal period.',{source:op.name,row:r.row},'blocker');continue;}
      const area=['retail','referral'].includes(b.uploadArea)?b.uploadArea:b.scope==='mixed'?coachAreas.get(key(r.coach)):b.scope;
      if(!['retail','referral'].includes(area))issue('area-required',`Assign ${r.coach} to Monthly Retail or Monthly Referral.`,{coach:r.coach},'blocker');
      const rep={id:`${r.period?.id||op.id}|${key(r.coach)}|${key(r.name)}|${r.row}`,name:r.name,coach:r.coach,area,sourceRow:r.row,segments:{},wiper:{accepted:null,offered:null,rate:null,complete:false,contributions:[]}};
      for(const s of SEGMENTS){
        const g=r.segments[s],allBlank=Object.values(g).every(c=>c.status==='missing');
        let opportunities=g.opportunities.value,appointments=g.appointments.value,status='complete';
        if(allBlank&&b.blankSegments==='no-activity'){opportunities=0;appointments=0;status='no-activity';}
        else if(g.opportunities.status!=='valid'||g.appointments.status!=='valid'){status='incomplete';issue('segment-missing',`${s}: missing, suppressed or invalid counts.`,{source:op.name,row:r.row,name:r.name,counts:g});}
        if(opportunities!==null&&appointments!==null&&appointments>opportunities){status='invalid';issue('appointments-exceed',`${s}: appointments exceed opportunities.`,{source:op.name,row:r.row,name:r.name,counts:g});opportunities=appointments=null;}
        if(status==='incomplete')opportunities=appointments=null;
        const rate=opportunities>0?appointments/opportunities:null;
        if(rate!==null&&g.rate.value!==null&&Math.abs(rate-g.rate.value)>0.00051)issue('rate-reconciliation',`${s}: exported rate differs from raw counts.`,{source:op.name,row:r.row,name:r.name,exported:g.rate.raw,calculated:rate});
        rep.segments[s]={opportunities,appointments,rate,status};
      }
      reps.push(rep);if(!byName.has(key(rep.name)))byName.set(key(rep.name),[]);byName.get(key(rep.name)).push(rep);
    }
    byName.forEach(rs=>{
      // In a mixed export use the KPI with the most opportunities for a
      // cross-department match. Retain all raw rows for explicit allocations.
      if(new Set(rs.map(r=>r.area)).size>1){
        const owner=rs.reduce((best,r)=>kpiVolume(r)>kpiVolume(best)?r:best);
        byName.set(key(owner.name),[owner]);
      }else if(rs.length>1)issue('duplicate-name',`${rs[0].name} has ${rs.length} Opportunity records; wiper allocations require review.`,{name:rs[0].name,candidates:rs.map(r=>r.id)});});
    const byId=new Map(reps.map(r=>[r.id,r])),seen=new Set(),buckets=new Map();let matched=0;
    for(const f of active){
      if(f.replaces&&!b.wipers.some(x=>x.id===f.replaces))issue('replacement-missing','The file selected for replacement no longer exists.',{source:f.name},'blocker');
      if(f.replaces&&b.wipers.some(x=>x.id===f.replaces&&x.replaces))issue('replacement-chain','Remove the earlier replacement before replacing this file.',{source:f.name},'blocker');
      const canonical=f.canonical;
      if(seen.has(canonical)){issue('duplicate-file','Duplicate file content excluded.',{source:f.name});continue;}seen.add(canonical);
      for(const reportDate of new Set(f.rows.map(r=>r.reportDate||r.reportLabel))){
        const a=f.assignments?.[reportDate]||{};
        if(a?.exclude)continue;
        if(!undated&&(!date(a.start)||!date(a.end)||a.start>a.end||!['activity-date','week-label','export-date'].includes(a.meaning)||!display(a.note))){
          issue('period-assignment',`Assign activity coverage and document the meaning of report label ${reportDate||'(blank)'}.`,{source:f.name,sourceId:f.id,reportDate},'blocker');continue;
        }
        if(!undated&&(!period||a.start<period.start||a.end>period.end)){issue('period-boundary','Coverage must be wholly within the fiscal period. Exclude or replace this aggregate; it cannot be prorated.',{source:f.name,sourceId:f.id,reportDate},'blocker');continue;}
        const bucket=undated?`${f.id}:${reportDate}`:`${a.start}_${a.end}`;
        if(!undated){coverage.push({source:f.name,sourceId:f.id,reportDate,start:a.start,end:a.end,meaning:a.meaning,note:a.note});buckets.set(bucket,{start:a.start,end:a.end});}
        for(const r of f.rows.filter(r=>(r.reportDate||r.reportLabel)===reportDate)){
          const contributionId=`${f.id}:${r.row}`,info={source:f.name,sourceId:f.id,row:r.row,name:r.name,accepted:r.accepted,offered:r.offered,reportDate,bucket,contributionId};
          if(!r.name){issue('blank-wiper-name','Blank-name wiper row excluded; its counts are retained here.',info);continue;}
          const candidates=byName.get(key(r.name))||[],allocation=b.allocations?.[contributionId];let target;
          if(allocation?.exclude&&display(allocation.reason)){issue('excluded-wiper',`Explicitly excluded: ${allocation.reason}`,info);continue;}
          if(allocation){target=byId.get(allocation.repId);if(!target||!display(allocation.reason)){issue('allocation-invalid','Choose a valid representative and document the allocation.',info,'blocker');continue;}}
          else if(candidates.length===1)target=candidates[0];
          if(!target){issue(candidates.length?'ambiguous-name':'unmatched-name',candidates.length?'Choose the recipient for these counts (different people / transfer).':'Match an approved alias or explicitly exclude this record.',{...info,candidates:candidates.map(r=>r.id)});continue;}
          if(r.accepted.status!=='valid'||r.offered.status!=='valid'||r.accepted.value>r.offered.value){issue('invalid-wiper','Missing, suppressed or invalid wiper counts; accepted must not exceed offered.',{...info,repId:target.id});target.wiper.invalid=true;continue;}
          if(target.wiper.contributions.some(c=>undated?c.bucket===bucket:c.start<=a.end&&a.start<=c.end)){issue('duplicate-bucket','This representative has duplicate contributions. Replace/remove the earlier file or explicitly exclude this row.',{...info,repId:target.id},'blocker');continue;}
          target.wiper.contributions.push({fileId:f.id,file:f.name,row:r.row,reportDate,bucket,...(undated?{importedAt:f.importedAt||''}:{start:a.start,end:a.end}),accepted:r.accepted.value,offered:r.offered.value,allocation:allocation||null});matched++;
        }
      }
    }
    const days=(start,end)=>Math.floor((Date.parse(end)-Date.parse(start))/86400000)+1;
    const covered=new Set();for(const c of coverage)for(let d=Date.parse(c.start);d<=Date.parse(c.end);d+=86400000)covered.add(d);
    const expectedDays=period?days(period.start,period.end):0;
    const coverageComplete=undated?null:expectedDays>0&&covered.size===expectedDays;
    if(period&&!coverageComplete)issue('coverage-gap',`${covered.size} of ${expectedDays} fiscal days have assigned wiper coverage; totals are partial.`);
    const distinctBuckets=[...buckets.values()].sort((a,c)=>a.start.localeCompare(c.start));
    for(let i=1;i<distinctBuckets.length;i++)if(distinctBuckets[i].start<=distinctBuckets[i-1].end)issue('coverage-overlap','Reporting buckets overlap. Review the files and replace or remove the overlapping component.',{},'blocker');
    for(const rep of reps){
      const w=rep.wiper,cs=w.contributions;
      if(cs.length){w.accepted=cs.reduce((n,c)=>n+c.accepted,0);w.offered=cs.reduce((n,c)=>n+c.offered,0);w.rate=w.offered>0?w.accepted/w.offered:null;}
      const repDays=undated?0:cs.reduce((n,c)=>n+days(c.start,c.end),0);
      w.complete=undated?cs.length>0&&!w.invalid:coverageComplete&&!w.invalid&&repDays===expectedDays;
      w.status=!cs.length?'missing':w.complete?'complete':'partial';
    }
    if(reps.some(r=>!r.wiper.complete))issue('rep-coverage',undated?'Representatives without valid wiper records retain missing/partial status.':'Representatives without every assigned reporting bucket retain missing/partial wiper status.');
    if(filter.includeRep)reps=reps.filter(filter.includeRep);
    const uncertain=issues.some(i=>['blank-identity','blank-wiper-name','unmatched-name','ambiguous-name','excluded-wiper','invalid-wiper'].includes(i.code));
    for(const teamKey of new Set(reps.map(r=>`${r.area}|${key(r.coach)}`))){
      const rs=reps.filter(r=>`${r.area}|${key(r.coach)}`===teamKey),team={coach:rs[0].coach,area:rs[0].area,repCount:rs.length,segments:{},wiper:{}};
      for(const s of SEGMENTS){const valid=rs.filter(r=>r.segments[s].opportunities!==null),opportunities=valid.reduce((n,r)=>n+r.segments[s].opportunities,0),appointments=valid.reduce((n,r)=>n+r.segments[s].appointments,0);team.segments[s]={opportunities:valid.length?opportunities:null,appointments:valid.length?appointments:null,rate:opportunities>0?appointments/opportunities:null,status:valid.length===rs.length&&!issues.some(i=>i.code==='blank-identity')?'complete':'partial'};}
      const valid=rs.filter(r=>r.wiper.accepted!==null),accepted=valid.reduce((n,r)=>n+r.wiper.accepted,0),offered=valid.reduce((n,r)=>n+r.wiper.offered,0);
      team.wiper={accepted:valid.length?accepted:null,offered:valid.length?offered:null,rate:offered>0?accepted/offered:null,status:rs.every(r=>r.wiper.complete)&&!uncertain?'complete':'partial'};teams.push(team);
    }
    const partial=issues.some(i=>i.severity==='warning')||teams.some(t=>t.wiper.status!=='complete'||SEGMENTS.some(s=>t.segments[s].status!=='complete'));
    return {period,undated,coachAssignments:assignments,reps,teams,issues,coverage,coverageComplete,partial,matched,canApply:!!reps.length&&!issues.some(i=>i.severity==='blocker')&&(undated||!partial||b.partialAcknowledged),consumerAsCash:undated||!!b.consumerAsCash};
  }
  // The same compiler serves individual uploads, Clean Upload and Update Data.
  // Older exports without source-owned hierarchy keep their explicit legacy allocations.
  function repeatedKeys(rows,getKey){
    const seen=new Set(),repeated=new Set();
    for(const r of rows){const id=getKey(r);if(seen.has(id))repeated.add(id);seen.add(id);}
    return repeated;
  }
  function group(rows,getKey){
    const result=new Map();
    for(const row of rows){
      const id=getKey(row);
      if(!result.has(id))result.set(id,[]);
      result.get(id).push(row);
    }
    return result;
  }
  const sumSegments=rows=>Object.fromEntries(SEGMENTS.map(s=>{
    const all=rows.map(r=>r.segments[s]),valid=all.filter(g=>g.opportunities!==null&&g.appointments!==null),opps=all.filter(g=>g.opportunities!==null),apps=all.filter(g=>g.appointments!==null),opportunities=opps.length?opps.reduce((n,g)=>n+g.opportunities,0):null,appointments=apps.length?apps.reduce((n,g)=>n+g.appointments,0):null;
    return [s,{opportunities,appointments,rate:opportunities>0&&appointments!==null&&valid.length===rows.length?appointments/opportunities:null,status:valid.length&&valid.length===rows.length?'complete':'partial'}];
  }));
  const mergedFields=(rows,fieldMetadata)=>Object.fromEntries(Object.entries(fieldMetadata).map(([name,m])=>{
    const valid=rows.map(r=>r.fields?.[name]).filter(c=>c?.status==='valid'),sum=valid.reduce((n,c)=>n+c.value,0);
    return [name,{value:valid.length?(m.kind==='percentage'?sum/valid.length:sum):null,status:valid.length?'valid':'missing',kind:m.kind,coverage:`${valid.length}/${rows.length}`,method:m.kind==='percentage'?'Average of eligible representatives':'Sum'}];
  }));
  const sumWipers=rows=>{const valid=rows.filter(r=>r.wiper.accepted!==null),accepted=valid.length?valid.reduce((n,r)=>n+r.wiper.accepted,0):null,offered=valid.length?valid.reduce((n,r)=>n+r.wiper.offered,0):null;return {accepted,offered,rate:offered>0?accepted/offered:null,status:valid.length===0?'missing':rows.every(r=>r.wiper.complete||r.wiper.status==='complete')?'complete':'partial',missingRepresentatives:rows.filter(r=>r.wiper.accepted===null).length};};

  function detailTotals(rows,fieldMetadata){
    const kpi=rows.filter(r=>r.hasOpportunity!==false);
    return {segments:sumSegments(kpi),fields:mergedFields(kpi,fieldMetadata),wiper:sumWipers(rows),totalSource:'Filtered total'};
  }
  function kpiVolume(rep){
    return SEGMENTS.reduce((n,s)=>n+(rep.segments?.[s]?.opportunities||0),0);
  }
  const compile=(bundle,filter)=>finish(compileSteps(bundle,filter));
  const compileAsync=(bundle,job,filter)=>runBatches(compileSteps(bundle,filter),job);
  function* compileSteps(b,filter={}){
    let tick=0;
    const wipersOnly=referralWipersOnly(b)||(!b.opportunity&&b.uploadArea==='retail');
    const modern=wipersOnly||b.opportunity?.scorecard||b.opportunity?.mapping?.manager!=null||(b.opportunity?.rows||[]).some(r=>r.kind&&r.kind!=='detail'||(b.uploadArea&&!r.coach))||(b.wipers||[]).some(f=>f.hasCoach||f.scorecard);
    if(!modern)return compileLegacy(b,filter);
    if(b.version!==VERSION)throw new Error('Unsupported monthly bundle version.');
    const uploadArea=['retail','referral'].includes(b.uploadArea)?b.uploadArea:'';
    const issues=[],issue=(code,message,extra={},severity='warning')=>issues.push({code,message,severity,...extra});
    const op=b.opportunity,active=(b.wipers||[]).filter(f=>!f.excluded&&!b.wipers.some(n=>!n.excluded&&n.replaces===f.id));
    if(!op&&!wipersOnly)issue('opportunity-required','Choose Retail or Referral to save Wipers alone, or add a KPI export for automatic team assignment.',{},'blocker');
    for(const f of [op,...active])if(f?.mappingRequired)issue('mapping-required','Choose the representative column in '+f.name+'.',{source:f.name},'blocker');
    // A KPI detail coach owns the current assignment. Wipers can fill a gap
    // but cannot move an exact name to another team. Preserve raw source rows.
    const byName=new Map(),kpi=new Map(),kpiByOrigin=new Map(),detail=r=>!r.kind||r.kind==='detail';
    const useKpi=op&&(op.scorecard||uploadArea||/\bkpi[\s_-]*export/i.test(op.name));
    const nameKey=name=>key(name).replace(/^([^,]+),\s*([^,]+)$/,'$2 $1').trim();
    for(const f of [op,...active])for(const r of f?.rows||[]){
      if(++tick%128===0)yield 'Matching coaches · '+tick+' rows';
      if(!detail(r)||!r.name||!r.coach||f.assignments?.[r.reportDate||r.reportLabel]?.exclude||b.allocations?.[f.id+':'+r.row]?.exclude)continue;
      const id=nameKey(r.name);
      if(!byName.has(id))byName.set(id,new Map());
      byName.get(id).set(key(r.coach),r.coach);
      if(useKpi&&f===op&&key(r.coach)!=='unassigned coach'){
        // When a name occurs on several KPI teams, preserve the original
        // team match through a correction made in just one of the exports.
        const origin=key(r._coachRenameIdentity||r.coach);
        if(!kpiByOrigin.has(id))kpiByOrigin.set(id,new Map());
        const matches=kpiByOrigin.get(id);
        if(!matches.has(origin))matches.set(origin,r.coach);
        else if(key(matches.get(origin))!==key(r.coach))matches.set(origin,null);
        if(!kpi.has(id))kpi.set(id,r);
        else if(key(kpi.get(id)?.coach)!==key(r.coach))kpi.set(id,null);
      }
    }
    const coachFor=r=>{
      const id=nameKey(r.name),owner=kpi.get(id);
      if(owner)return owner.coach;
      const original=kpiByOrigin.get(id)?.get(key(r._coachRenameIdentity||r.coach));
      if(original)return original;
      if(r.coach)return r.coach;
      const matches=byName.get(id);
      return matches?.size===1?[...matches.values()][0]:'Unassigned Coach';
    };
    const opRows=(op?.rows||[]).map(r=>detail(r)&&!r.coach?{...r,coach:coachFor(r),inferredCoach:true}:r);
    // Keep distinct measurements and explicit allocations. An identical
    // scorecard detail repeated in the same file is one observation.
    function* uniqueDetails(file,rows,identity,values){
      if(!file?.scorecard||Object.keys(b.allocations||{}).length)return rows;
      const first=new Map(),seen=new Map(),result=[];
      for(const row of rows){
        if(++tick%128===0)yield 'Checking repeated scorecard rows';
        if(detail(row)&&row.name){
          // Renaming a coach does not turn a repeated export row into a new
          // observation. Keep different pre-merge coaches distinct, though.
          const id=row._coachRenameIdentity
            ?JSON.stringify([identity(row),key(row._coachRenameIdentity)])
            :identity(row);
          if(first.has(id)){
            if(!seen.has(id))seen.set(id,new Set([JSON.stringify(values(first.get(id)))]));
            const signature=JSON.stringify(values(row));
            if(seen.get(id).has(signature))continue;
            seen.get(id).add(signature);
          }else first.set(id,row);
        }
        result.push(row);
      }
      return result;
    }
    const person=r=>key(coachFor(r))+'|'+key(kpi.get(nameKey(r.name))?.name||r.name);
    const periodOf=r=>key(r._coachRenameIdentity||r.coach)+'|'+key(r.name)+'|'+r.periodLabel;
    const details=yield* uniqueDetails(op,opRows.filter(detail),periodOf,r=>[r.segments,r.fields]);
    const fieldMetadata=Object.fromEntries((op?.fields||[]).map(f=>[f.name,{...f}]));
    const segmentsFor=r=>Object.fromEntries(SEGMENTS.map(s=>{
      const g=r?.segments?.[s], noActivity=b.blankSegments==='no-activity'&&g&&Object.values(g).every(c=>c.status==='missing');
      const opportunities=noActivity?0:g?.opportunities?.value??null,appointments=noActivity?0:g?.appointments?.value??null;
      const valid=opportunities!==null&&appointments!==null&&appointments<=opportunities;
      const exportedRate=g?.rate?.value??null;
      const rate=valid&&opportunities>0?appointments/opportunities:op?.scorecard&&opportunities===null&&appointments===null?exportedRate:null;
      if(r&&appointments!==null&&opportunities!==null&&appointments>opportunities)issue('appointments-exceed',`${s}: appointments exceed opportunities.`,{row:r.row,source:op?.name});
      if(rate!==null&&exportedRate!==null&&Math.abs(rate-exportedRate)>0.00051)issue('rate-reconciliation',`${s}: exported rate differs from counts beyond display rounding.`,{row:r.row,source:op?.name,exported:exportedRate,calculated:rate});
      return [s,{opportunities,appointments:appointments!==null&&opportunities!==null&&appointments>opportunities?null:appointments,rate,exportedRate,status:valid?'complete':'incomplete'}];
    }));
    const fieldsFor=r=>Object.fromEntries(Object.entries(r.fields||{}).map(([name,c])=>[name,{...c}]));
    const mapping=new Map(),coaches=new Map();
    for(const r of opRows){
      if(++tick%128===0)yield 'Grouping teams';
      if(!r.coach||total(r.coach)||r.kind==='grand'||r.kind==='manager')continue;
      const k=key(r.coach);coaches.set(k,r.coach);if(!mapping.has(k))mapping.set(k,new Map());if(r.manager&&!total(r.manager))mapping.get(k).set(key(r.manager),r.manager);
    }
    const managerFor=coach=>{const ms=mapping.get(key(coach));return ms?.size===1?[...ms.values()][0]:'';};
    for(const [coach,ms] of mapping)if(ms.size>1)issue('manager-conflict',`${coaches.get(coach)} has conflicting manager assignments. Activity is in Unassigned Manager.`,{coach:coaches.get(coach),managers:[...ms.values()]});
    const reps=[],repMap=new Map(),seenOp=new Map();
    // Repeated names in a single crosstab can represent different people.
    // Keep their source rows distinct and never pair them by row position.
    const repeatedPeriods=op?.scorecard?repeatedKeys(details,periodOf):new Set();
    const ambiguous=new Set();
    for(const r of details)if(repeatedPeriods.has(periodOf(r))&&!ambiguous.has(person(r))){
      ambiguous.add(person(r));
      issue('repeated-name','Multiple KPI rows have this name and coach. Kept separate by source row.',{source:op.name,name:r.name,coach:r.coach});
    }
    for(const r of details){
      if(++tick%64===0)yield 'Building roster · '+reps.length+' representatives';
      if(!r.coach||!r.name){issue('blank-identity','Opportunity detail lacks a representative or coach.',{row:r.row,source:op?.name});continue;}
      const suffix=ambiguous.has(person(r))?'|row:'+r.row:'';
      const identity=person(r)+suffix,periodKey=periodOf(r)+suffix;
      if(seenOp.has(periodKey)){
        const prior=seenOp.get(periodKey);
        if(JSON.stringify([prior.segments,prior.fields])!==JSON.stringify([r.segments,r.fields]))
          issue('opportunity-overlap','Conflicting Opportunity detail for the same coach, representative and period.',{row:r.row,source:op.name},'blocker');
        continue;
      }
      seenOp.set(periodKey,r);
      const part={segments:segmentsFor(r),fields:fieldsFor(r)};
      let rep=repMap.get(identity);
      if(!rep){rep={id:'op|'+identity,name:r.name,coach:r.coach,manager:managerFor(r.coach),managerProvenance:'Opportunity Coach → Manager',sourceRow:r.row,hasOpportunity:true,hasKpiCoach:!r.inferredCoach,ranked:true,parts:[],segments:part.segments,fields:part.fields,wiper:{contributions:[]}};reps.push(rep);repMap.set(identity,rep);}
      if(!r.inferredCoach)rep.hasKpiCoach=true;
      rep.parts.push(part);
    }
    for(const rep of reps)if(rep.parts.length>1){
      rep.segments=sumSegments(rep.parts);
      // Period-level percentages cannot be pooled without eligible denominators.
      for(const [name,m] of Object.entries(fieldMetadata)){
        const cells=rep.parts.map(p=>p.fields[name]),values=cells.filter(c=>c?.status==='valid').map(c=>c.value);
        rep.fields[name]=m.kind==='percentage'&&new Set(values).size>1?{value:null,status:'conflicting',raw:'Multiple reporting periods; select a single period'}:{value:values.length?(m.kind==='percentage'?values[0]:values.reduce((a,c)=>a+c,0)):null,status:values.length?'valid':'missing'};rep.fields[name].kind=m.kind;
      }
    }
    const subtotals=group(opRows.filter(r=>!detail(r)),r=>r.kind+'|'+key(r[r.kind]));
    const exported=(kind,id='')=>{const rows=subtotals.get(kind+'|'+id)||[];if(rows.length>1){
      // Permanent coach merges retain original source totals and pool counts.
      const origins=new Set(rows.map(r=>key(r._coachRenameIdentity||r.coach)));
      if(kind==='coach'&&rows.some(r=>r._coachRenameIdentity)&&origins.size===rows.length){
        const combined={...rows[0],segments:{},fields:{}};
        const sumCell=cells=>cells.every(c=>c?.status==='valid')?{value:cells.reduce((n,c)=>n+c.value,0),status:'valid'}:{value:null,status:'missing'};
        for(const segment of SEGMENTS){const opportunities=sumCell(rows.map(r=>r.segments[segment].opportunities)),appointments=sumCell(rows.map(r=>r.segments[segment].appointments));combined.segments[segment]={opportunities,appointments,rate:opportunities.value>0&&appointments.value!==null?{value:appointments.value/opportunities.value,status:'valid'}:{value:null,status:'missing'}};}
        for(const [name,meta] of Object.entries(fieldMetadata)){const cells=rows.map(r=>r.fields?.[name]);combined.fields[name]=meta.kind==='percentage'?(cells.every(c=>c?.status==='valid')&&new Set(cells.map(c=>c.value)).size===1?{...cells[0]}:{value:null,status:'missing'}):sumCell(cells);}
        return combined;
      }
      issue('subtotal-conflict',`Multiple ${kind} totals require review; calculated detail is used.`,{rows:rows.map(r=>r.row)});return null;}return rows[0]||null;};
    const sourceTotals=(rows,record,label)=>{
      const calculated=sumSegments(rows),segments=record?segmentsFor(record):calculated;
      if(record)for(const s of SEGMENTS)for(const m of ['opportunities','appointments'])if(segments[s][m]!==null&&calculated[s][m]!==null&&segments[s][m]!==calculated[s][m])issue('subtotal-reconciliation',`${label}: exported ${s} ${m} differs from detail.`,{exported:segments[s][m],calculated:calculated[s][m],row:record.row,source:op.name});
      return {segments,calculatedSegments:calculated,totalSource:record?'Exported total':'Calculated total',fields:record?fieldsFor(record):mergedFields(rows,fieldMetadata)};
    };
    const coachAssignments=[],kpiTeams=group(reps,r=>key(r.coach));
    for(const [k,coach] of coaches){
      if(++tick%8===0)yield 'Calculating team totals';
      const rows=kpiTeams.get(k)||[],record=exported('coach',k),totals=sourceTotals(rows,record,coach);
      const complete=SEGMENTS.every(s=>totals.segments[s].opportunities!==null&&(record||totals.segments[s].status==='complete')),cash=totals.segments.consumer.opportunities,totalCount=complete?SEGMENTS.reduce((n,s)=>n+totals.segments[s].opportunities,0):null;
      const share=totalCount>0?cash/totalCount:null,automatic=share!==null&&share>=.15?'retail':'referral',override=b.coachAreas?.[k]||'',area=uploadArea||override||automatic;
      coachAssignments.push({key:k,coach,cash,total:totalCount,complete,share,automatic,override,area,manager:managerFor(coach),...totals});
    }
    const assignmentMap=new Map(coachAssignments.map(c=>[c.key,c]));
    const seenFiles=new Set(),seenWiper=new Map(),seenFinalWiper=new Map(),unattributedSources=new Map(),coverage=[],wiperSummaries=[];let matched=0;
    for(const f of active){
      if(seenFiles.has(f.canonical))continue;seenFiles.add(f.canonical);
      const wiperKey=r=>person(r)+'|'+(r.reportDate||r.reportLabel);
      const wiperRows=yield* uniqueDetails(f,f.rows,wiperKey,r=>[r.accepted,r.offered,r.exportedRate]);
      const repeated=f.scorecard?repeatedKeys(wiperRows.filter(detail),wiperKey):new Set();
      if(f.replaces&&!b.wipers.some(x=>x.id===f.replaces))issue('replacement-missing','The selected replacement source is missing.',{source:f.name},'blocker');
      if(f.replaces&&b.wipers.some(x=>x.id===f.replaces&&x.replaces))issue('replacement-chain','Remove the earlier replacement before replacing this file.',{source:f.name},'blocker');
      const labels=new Set();
      for(const r of wiperRows){
        if(++tick%128===0)yield 'Matching Wipers · '+matched+' rows';
        const label=r.reportDate||r.reportLabel;
        if(r.kind!=='grand'&&!labels.has(label)){
          labels.add(label);
          coverage.push({source:f.name,sourceId:f.id,reportDate:label,reportLabel:r.reportLabel||label,included:!f.assignments?.[label]?.exclude});
        }
        const reportDate=r.reportDate||r.reportLabel,contributionId=f.id+':'+r.row,allocation=b.allocations?.[contributionId];
        if(f.assignments?.[reportDate]?.exclude)continue;
        if(r.kind&&r.kind!=='detail'){wiperSummaries.push({file:f,row:r});continue;}
        const info={source:f.name,sourceId:f.id,row:r.row,name:r.name,coach:r.coach,reportDate,contributionId,accepted:r.accepted,offered:r.offered};
        if(allocation?.exclude&&display(allocation.reason)){issue('excluded-wiper','Explicit exclusion: '+allocation.reason,info);continue;}
        const owner=kpi.get(nameKey(r.name));
        const coach=!owner&&!uploadArea&&!f.scorecard&&f.hasCoach&&!r.coach?'Unassigned Coach':coachFor(r);
        if(coach==='Unassigned Coach')issue('wiper-coach-missing','No unique coach found. Saved under Unassigned Coach.',info);
        let name=owner?.name||r.name,identity=key(coach)+'|'+key(name),target=repMap.get(identity);
        const separate=repeated.has(wiperKey(r))||ambiguous.has(identity);
        const unlinked=separate&&!owner&&(target?.hasOpportunity||ambiguous.has(identity));
        if(separate&&!allocation?.repId){
          identity+='|'+contributionId;target=null;
          if(!owner)issue('ambiguous-scorecard',unlinked?'Repeated name. Counts stay with the team until assigned to a representative.':'Repeated name. Kept separate by source row.',info);
        }
        if(allocation?.repId){const chosen=reps.find(p=>p.id===allocation.repId);if(!chosen||!display(allocation.reason)||(f.hasCoach&&key(chosen.coach)!==key(coach))){issue('allocation-invalid','An alias must preserve the Wiper source coach. Choose a matching representative under that coach.',info,'blocker');continue;}target=chosen;identity=key(target.coach)+'|'+key(target.name);}
        if(!target){
          const unmatched=!!name&&!unlinked;name=name||'Unattributed Representative';
          if(!separate)identity=key(coach)+'|'+(unmatched?key(name):'__unattributed');
          target=repMap.get(identity);
          if(!target){
            target={id:'wiper|'+identity,name,coach,manager:managerFor(coach),managerProvenance:managerFor(coach)?'Derived from Opportunity coach mapping':'Unresolved',sourceRow:r.row,hasOpportunity:false,ranked:unmatched,segments:segmentsFor(null),fields:{},wiper:{contributions:[]}};
            reps.push(target);repMap.set(identity,target);
            if(!owner&&!unlinked&&(!wipersOnly||!unmatched))issue(unmatched?'wiper-only-rep':'unattributed-wiper',unmatched?'Wiper activity retained under its source coach; Opportunity data unavailable.':'Activity retained as Unattributed Representative; excluded from representative ranking.',info);
          }
        }
        coaches.set(key(coach),coach);
        if(r.accepted.status!=='valid'||r.offered.status!=='valid'||r.accepted.value>r.offered.value){
          if(f.scorecard&&r.accepted.value==null&&r.offered.value==null&&r.exportedRate?.value!=null){
            (target.wiper.rates??=[]).push(r.exportedRate.value);
          }
          target.wiper.invalid=true;issue('invalid-wiper','Invalid or unavailable Wiper counts; not converted to zero.',info);continue;
        }
        // A date/coach/person is one source contribution, regardless of filename.
        // Legacy undated labels remain file-scoped when no report label is present.
        if(!r.name){const unattributedKey=reportDate+'|'+key(r._coachRenameIdentity||coach),prior=unattributedSources.get(unattributedKey);if(prior&&prior!==f.id){issue('duplicate-bucket','Unattributed activity overlaps another source. Select a replacement or exclude the row.',info,'blocker');continue;}unattributedSources.set(unattributedKey,f.id);}
        // Rows split above for a repeated name still represent distinct
        // contributions after a rename. Retain the same source-row suffix.
        const suffix=separate&&!allocation?.repId?'|'+contributionId:'';
        const contributionIdentity=r._coachRenameIdentity?key(r._coachRenameIdentity)+'|'+key(name)+suffix:identity;
        const bucket=(reportDate||f.id)+'|'+contributionIdentity+(!r.name?'|'+f.id+':'+r.row:''),signature=JSON.stringify([r.accepted.value,r.offered.value]);
        if(seenWiper.has(bucket)){
          if(seenWiper.get(bucket)!==signature)issue('duplicate-bucket','Conflicting overlapping Wiper records. Select the corrected source as a replacement or explicitly exclude the conflicting row.',info,'blocker');
          else issue('duplicate-contribution','Identical overlapping Wiper activity counted once.',info);
          continue;
        }
        // Original coach populations remain distinct after a merge. A newly
        // corrected upload must not count those same dates and people again.
        const finalBucket=(reportDate||f.id)+'|'+identity, priorFinal=seenFinalWiper.get(finalBucket)||[], origin=key(r._coachRenameIdentity||coach), renamed=!!r._coachRenameIdentity;
        const correctedOverlap=priorFinal.some(previous=>previous.origin!==origin&&previous.renamed!==renamed);
        if(correctedOverlap){
          if(!renamed&&priorFinal.length===1&&priorFinal[0].signature===signature)issue('duplicate-contribution','Identical activity uploaded with a corrected coach name counted once.',info);
          else issue('renamed-overlap','This upload overlaps records retained from a coach name correction. Select the corrected file as a replacement or explicitly exclude the overlapping rows.',info,'blocker');
          continue;
        }
        priorFinal.push({origin,renamed,signature});seenFinalWiper.set(finalBucket,priorFinal);
        seenWiper.set(bucket,signature);target.wiper.contributions.push({fileId:f.id,file:f.name,row:r.row,reportDate,reportLabel:r.reportLabel,bucket,coach,sourceCoach:r.coach,accepted:r.accepted.value,offered:r.offered.value,allocation:allocation||null});matched++;
      }
    }
    for(const rep of reps){
      if(++tick%128===0)yield 'Calculating Wiper rates';
      const cs=rep.wiper.contributions,accepted=cs.length?cs.reduce((n,c)=>n+c.accepted,0):null,offered=cs.length?cs.reduce((n,c)=>n+c.offered,0):null;
      const rateOnly=!cs.length&&rep.wiper.rates?.length===1?rep.wiper.rates[0]:null;
      Object.assign(rep.wiper,{accepted,offered,rate:offered>0?accepted/offered:rateOnly,complete:cs.length>0&&!rep.wiper.invalid,status:!cs.length&&rateOnly==null?'missing':rep.wiper.invalid?'partial':'complete'});
      rep.area=uploadArea||assignmentMap.get(key(rep.coach))?.area||'referral';rep.manager=managerFor(rep.coach);
    }
    // Reconcile subtotals against a single pass over each file. Rescanning
    // every detail for every coach made large grouped exports quadratic.
    const checks=new Map();
    for(const {file,row} of wiperSummaries){
      if(!checks.has(file)){
        const sums=new Map();
        for(const r of file.rows){
          if(++tick%128===0)yield 'Checking Wiper totals';
          const label=r.reportDate||r.reportLabel;
          if(!detail(r)||file.assignments?.[label]?.exclude||b.allocations?.[file.id+':'+r.row]?.exclude||
            r.accepted.status!=='valid'||r.offered.status!=='valid'||r.accepted.value>r.offered.value)continue;
          for(const id of ['grand','period|'+label,'coach|'+label+'|'+key(r.coach)]){
            if(!sums.has(id))sums.set(id,{accepted:0,offered:0});
            const sum=sums.get(id);sum.accepted+=r.accepted.value;sum.offered+=r.offered.value;
          }
        }
        checks.set(file,sums);
      }
      if(row.kind==='grand'&&Object.values(file.assignments||{}).some(a=>a.exclude))continue;
      // Reconcile within this file's detail, independent of identical rows deduped across files.
      const label=row.reportDate||row.reportLabel;
      const id=row.kind==='grand'?'grand':row.kind==='coach'?'coach|'+label+'|'+key(row.coach):'period|'+label;
      for(const m of ['accepted','offered']){const calculated=checks.get(file).get(id)?.[m]??0;if(row[m].value!==null&&row[m].value!==calculated)issue('wiper-reconciliation',`Wiper ${row.kind} ${m} differs from included detail.`,{source:file.name,row:row.row,exported:row[m].value,calculated});}
    }
    const memberCount=rs=>new Set(rs.filter(r=>r.ranked).map(r=>key(r.coach)+'|'+nameKey(r.name))).size;
    const allTeams=group(reps,r=>key(r.coach));
    const teams=[...coaches].map(([k,coach])=>{
      const rs=allTeams.get(k)||[],a=assignmentMap.get(k),opReps=rs.filter(r=>r.hasOpportunity);
      return {coach,manager:managerFor(coach),managerProvenance:managerFor(coach)?'Opportunity Coach → Manager':'Unresolved',area:uploadArea||a?.area||'referral',share:a?.share??null,repCount:memberCount(rs),...(a?{segments:a.segments,calculatedSegments:a.calculatedSegments,totalSource:a.totalSource,fields:a.fields}:sourceTotals(opReps,null,coach)),wiper:sumWipers(rs)};
    });
    const selection=filter.selection&&new Set(filter.selection.map(([name,coach])=>key(name)+'|'+key(coach)));
    const selectedDetail=filter.selection||filter.includeRep;
    const selectedReps=reps.filter(r=>(!filter.includeRep||filter.includeRep(r))&&(!filter.manager||key(r.manager||'Unassigned Manager')===key(filter.manager))&&(!filter.area||filter.area==='all'||r.area===filter.area)&&(!filter.coach||key(r.coach)===key(filter.coach))&&(!selection||selection.has(key(r.name)+'|'+key(r.coach))));
    const scopedTeams=selectedDetail?group(selectedReps,r=>key(r.coach)):allTeams;
    const selectedTeams=teams.filter(t=>(!filter.manager||key(t.manager||'Unassigned Manager')===key(filter.manager))&&(!filter.area||filter.area==='all'||t.area===filter.area)&&(!filter.coach||key(t.coach)===key(filter.coach))).map(t=>{
      if(!selectedDetail)return t;
      const rs=scopedTeams.get(key(t.coach))||[];if(rs.length===(allTeams.get(key(t.coach))?.length||0))return t;return {...t,...sourceTotals(rs.filter(r=>r.hasOpportunity),null,t.coach),totalSource:'Filtered total',wiper:sumWipers(rs),repCount:memberCount(rs)};
    }).filter(t=>!selectedDetail||t.repCount||t.wiper.accepted!==null);
    const managerNames=new Map(opRows.filter(r=>r.kind==='manager'&&r.manager&&!total(r.manager)).map(r=>[key(r.manager),r.manager]));
    for(const t of selectedTeams)managerNames.set(key(t.manager||'Unassigned Manager'),t.manager||'Unassigned Manager');
    const byManager=r=>key(r.manager||'Unassigned Manager');
    const managers=[],managerTeams=group(selectedTeams,byManager),managerReps=group(selectedReps,byManager),full=selectedDetail?group(reps,byManager):managerReps;
    for(const [mk,manager] of managerNames){
      yield 'Calculating manager totals';
      if(filter.manager&&mk!==key(filter.manager))continue;
      const ts=managerTeams.get(mk)||[],rs=managerReps.get(mk)||[],filtered=!!((filter.area&&filter.area!=='all')||filter.coach||(selectedDetail&&rs.length!==(full.get(mk)?.length||0)));
      if(!ts.length&&filtered)continue;
      const record=filtered||manager==='Unassigned Manager'?null:exported('manager',mk);
      const totals=sourceTotals(rs.filter(r=>r.hasOpportunity),record,manager);
      if(!record){totals.segments=sumSegments(ts);totals.fields=mergedFields(rs.filter(r=>r.hasOpportunity),fieldMetadata);}
      if(filtered)totals.totalSource='Filtered total';
      const totalCount=SEGMENTS.every(s=>totals.segments[s].opportunities!==null)?SEGMENTS.reduce((n,s)=>n+totals.segments[s].opportunities,0):null;
      managers.push({manager,coach:manager,coachCount:ts.length,repCount:memberCount(rs),share:totalCount>0?totals.segments.consumer.opportunities/totalCount:null,...totals,wiper:sumWipers(rs)});
    }
    const overall=sourceTotals(selectedReps.filter(r=>r.hasOpportunity),Object.keys(filter).length?null:exported('grand'),'Grand total');overall.wiper=sumWipers(selectedReps);if(Object.keys(filter).length)overall.totalSource='Filtered total';
    const sourcePeriods=[...new Set(details.map(r=>r.periodLabel))];
    const hasNamedRep=reps.some(r=>r.ranked&&r.name);
    if(wipersOnly&&!hasNamedRep)issue('wiper-roster-required','Choose a file with representative names.',{},'blocker');
    const checkWipers=!op?.scorecard||active.length>0;
    const incomplete=r=>SEGMENTS.some(s=>r.segments[s].status!=='complete');
    const partial=issues.length>0||(checkWipers&&teams.some(t=>t.wiper.status!=='complete'))||
      (!wipersOnly&&(selectedReps.some(incomplete)||selectedTeams.some(incomplete)));
    const canApply=hasNamedRep&&!issues.some(i=>i.severity==='blocker');
    return {period:null,undated:true,sourcePeriods,coachAssignments,reps:selectedReps,teams:selectedTeams,managers,overall,fieldMetadata,issues,coverage,coverageComplete:null,wipersOnly,partial,matched,consumerAsCash:true,canApply};
  }

  const title=s=>s[0].toUpperCase()+s.slice(1);
  function stats(rep,consumerAsCash){
    const row={Representative:rep.name||'',Coach:rep.coach,Manager:rep.manager||'Unassigned Manager','Manager Source':rep.managerProvenance||'Opportunity','Total Source':rep.totalSource||'Representative detail'};
    for(const [name,c] of Object.entries(rep.fields||{}))row[name]=c.value===null?null:c.value*(c.kind==='percentage'||/rate|percent|%/i.test(name)?100:1);
    for(const s of SEGMENTS){const g=rep.segments[s];row[title(s)+' Opportunities']=g.opportunities;row[title(s)+' Appointments']=g.appointments;row[title(s)+' Appointment Rate']=g.rate===null?null:g.rate*100;}
    const totalCount=SEGMENTS.every(s=>rep.segments[s].opportunities!==null)?SEGMENTS.reduce((n,s)=>n+rep.segments[s].opportunities,0):null;row['Consumer/Cash Opportunity Share']=totalCount>0?rep.segments.consumer.opportunities/totalCount*100:null;
    if(consumerAsCash){row['Cash Apps']=rep.segments.consumer.appointments;row['Cash Opps']=rep.segments.consumer.opportunities;row['Cash Appointment Rate']=row['Consumer Appointment Rate'];}
    return row;
  }
  function wipers(rep){return {Representative:rep.name||'',Coach:rep.coach,Manager:rep.manager||'Unassigned Manager','Manager Source':rep.managerProvenance||'Derived from Opportunity coach mapping',Accepted:rep.wiper.accepted,Offered:rep.wiper.offered,Declined:rep.wiper.offered===null?null:rep.wiper.offered-rep.wiper.accepted,'Wiper Rate':rep.wiper.rate===null?null:rep.wiper.rate*100,'Wiper Status':rep.wiper.status==='missing'?'No Wiper Data':rep.wiper.status};}
  const toDataset=(b,area)=>finish(datasetSteps(b,area,compile(b),clone));
  const toDatasetAsync=(b,area,out,job)=>runBatches(datasetSteps(b,area,out,draft),job);
  function* datasetSteps(b,area,out,copy){
    if(!out.canApply)throw new Error('Choose monthly files and resolve the highlighted import issues.');
    const reps=out.reps.filter(r=>r.area===area);
    function* sheet(map){
      const rows=[],columns=new Set();
      for(const [i,rep] of reps.entries()){
        if(i%64===0)yield 'Preparing '+area+' rows';
        const row=map(rep);rows.push(row);
        for(const name of Object.keys(row))columns.add(name);
      }
      const headers=[...columns],values=[headers];
      for(const [i,row] of rows.entries()){
        if(i%128===0)yield 'Preparing '+area+' columns';
        values.push(headers.map(h=>row[h]));
      }
      return values;
    }
    const sv2=yield* sheet(r=>stats(r,out.consumerAsCash)),wiper=yield* sheet(wipers);
    return {meta:{fileName:bundleName(b),totalRows:reps.length,sheetsCount:2,monthlyBundle:copy(b),monthlyArea:area,monthlyPeriod:out.period,monthlyUndated:out.undated,importedAt:b.importedAt||'',monthlyPartial:out.partial,monthlyWipersOnly:!!out.wipersOnly},workbook:{sheets:['Monthly Opportunity','Monthly Wipers'],data:{'Monthly Opportunity':{aoa:sv2},'Monthly Wipers':{aoa:wiper}}}};
  }
  function changes(previous,next,previousRoster=[],after=compile(next).reps){
    const areas=new Set(after.map(r=>r.area)),before=(previous?.opportunity||previous?.wipers?.length?compile(previous).reps:previousRoster).filter(r=>areas.has(r.area)),rows=[];
    const identity=r=>JSON.stringify([key(r.name),key(r.coach),r.area]),name=r=>key(r.name);
    const original=new Set(before.map(identity)),updated=new Set(after.map(identity));
    const oldNames=group(before,name),newNames=group(after,name);
    for(const r of after){
      if(original.has(identity(r)))continue;
      const prior=oldNames.get(name(r)),moved=prior?.length===1&&newNames.get(name(r)).length===1;
      rows.push({name:r.name,from:moved?prior[0].coach:'Not on this team',to:r.coach,type:moved?'Coach/area change':'Addition'});
    }
    for(const r of before)if(!updated.has(identity(r)))rows.push({name:r.name,from:r.coach,to:'Removed from this team',type:'Removal'});
    return rows;
  }
  const api={VERSION,runBatches,delimitedAsync,sourceAsync,compileAsync,toDatasetAsync,draft,SEGMENTS,detailTotals,kpiVolume,clone,key,display,date,fiscal,fingerprint,decode,delimited,detect,fileKind,opportunityMapping,cell,numericCell,source,create,forArea,referralWipersOnly,bundleName,asUndated,coachAssignments,add,compile,stats,wipers,toDataset,changes};
  root.CoachToolsMonthly=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
