/* Coach picker only. This summary never replaces the report scope or the
   directory used to match names. Cache at most one revision per lane. */
(function(root){
  'use strict';
  const types=['weeklyRetail','weeklyReferral'], cache=new Map(), running=new Map();
  const key=type=>'coachtools.desktop.currentTeams.v3.'+type;
  const norm=v=>root.CoachToolsIdentity?.normalizeName?.(v) ?? String(v??'').trim().toLowerCase().replace(/\s+/g,' ');
  const header=v=>String(v??'').toLowerCase().replace(/[^a-z0-9]/g,'');
  const invalid=/^(?:total|all|totals?|sub ?total|grand total|overall|average|unknown|blank|none|null|n a|0|unassigned|all people|team total|grand totals)$/i;
  const revision=version=>JSON.stringify([version.datasetId,version.fingerprint,version.version,version.importedAt]);
  const source=type=>root.CoachToolsData?.getDatasetVersion?.(type);
  function latest(preference){
    return types.map(type=>({type,version:source(type)})).filter(item=>item.version&&(!preference||preference===item.type))
      .sort((a,b)=>(Date.parse(b.version.importedAt)||0)-(Date.parse(a.version.importedAt)||0))[0];
  }
  const DAY=86400000;
  // Use the calendar date printed in the export. Z or a time component
  // must not roll an early Sunday record back into Saturday.
  function timestamp(v){
    if(v==null||v==='')return null;
    if(v instanceof Date)return Number.isFinite(+v)?Date.UTC(v.getFullYear(),v.getMonth(),v.getDate()):null;
    const text=String(v).trim().replace(/^(?:week(?: of| ending| beginning| starting)?|w\/e|w\/c)\s*[:\-]?\s*/i,'');
    if(/^\d{5}(?:\.\d+)?$/.test(text)&&+text>=20000&&+text<90000)return (Math.floor(+text)-25569)*DAY;
    const iso=text.match(/^(\d{4})[-/]?(\d{2})[-/]?(\d{2})(?:T|\s|$)/)||text.match(/^(\d{4})[-/](\d\d?)[-/](\d\d?)(?:T|\s|$)/);
    const local=text.match(/^(\d\d?)[-/](\d\d?)[-/](\d{4}|\d{2})(?:[,\s]|$)/);
    if(!iso&&!local){
      if(!/[a-z]{3}/i.test(text)||!/\d{4}/.test(text))return null;
      const d=new Date(text);
      return Number.isFinite(+d)&&d.getFullYear()>=1950&&d.getFullYear()<2200?Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()):null;
    }
    let [y,m,d]=iso?iso.slice(1).map(Number):[+local[3],+local[1],+local[2]];
    if(y<100)y+=y>=80?1900:2000;
    const t=Date.UTC(y,m-1,d),check=new Date(t);
    return y>=1950&&y<2200&&check.getUTCMonth()===m-1&&check.getUTCDate()===d?t:null;
  }
  function weekOf(ms){return ms-new Date(ms).getUTCDay()*DAY}
  function collector(type,version){
    const people=new Map(),memo=new Map(),dates=new Map(),namedIds=new Map();
    let latestWeek=null,valid=0;
    const name=v=>{if(!memo.has(v))memo.set(v,norm(v));return memo.get(v)};
    function append(chunk){
      if(!Array.isArray(chunk?.header)||!Array.isArray(chunk.rows))return;
      const keys=chunk.header.map(header);
      const find=aliases=>aliases.map(s=>keys.indexOf(s)).find(i=>i>=0)??-1;
      const owner=find(['jobcoach','jobcoachname','coachassigned','coachname','coach','supervisor','manager','teamlead','sheet','team']);
      const rep=find(['associatename','representativename','representative','agentname','csrssrname','employeename','employee','repname','rep','agent','name','associate','csrname','ssrname','csr','ssr','title']);
      const id=find(['employeeid','associateid','agentid','personid','workerid','employeenumber','associatenumber','repid']);
      const date=find(['weekstart','weekstarting','weekstartdate','weekending','weekenddate','weekof','weekbeginning','date','week','day','dt','reportdate','periodstart','businessdate']);
      if(id<0&&rep<0)return;
      for(let i=0;i<chunk.rows.length;i++){
        if((chunk.rowStart||0)+i<=Number(chunk.headerRow))continue;
        const row=chunk.rows[i];if(!Array.isArray(row))continue;
        const person=name(row[rep]),stable=name(row[id]);
        const coach=name(row[owner]||row[keys.indexOf('sheet')]||(owner===-1?chunk.sheetName:''));
        if(!coach||invalid.test(coach)||invalid.test(person)||person===coach)continue;
        if(/^(?:sheet|weekly retail|weekly referral|weekly stats|data|report|export|table)\s*\d*$/i.test(coach))continue;
        const identified=stable&&!invalid.test(stable);
        const identifier=identified?'id:'+stable:person?'name:'+person:'';
        if(!identifier)continue;
        valid++;
        const raw=row[date];
        if(!dates.has(raw)){
          const ms=timestamp(raw);dates.set(raw,ms==null?null:{ms,week:weekOf(ms)});
        }
        const stamp=dates.get(raw);
        if(stamp && (latestWeek==null||stamp.week>latestWeek)){
          latestWeek=stamp.week;people.clear();namedIds.clear();
        }
        if(latestWeek!==null&&stamp?.week!==latestWeek)continue;
        // A row with a missing ID cannot create a sixth person if the
        // same name also appeared on an identified record this week.
        if(identified&&person)namedIds.set(person,true);
        const previous=people.get(identifier);
        if(!previous||previous.at<(stamp?.ms??0))people.set(identifier,{coach,at:stamp?.ms??0});
        // Conflicting ownership on the same date cannot be safely credited twice.
        else if(previous.at===(stamp?.ms??0)&&previous.coach!==coach)previous.coach=null;
      }
    }
    function result(){
      const counts=new Map();
      for(const [id,entry] of people){
        if(!entry.coach||id.startsWith('name:')&&namedIds.has(id.slice(5)))continue;
        counts.set(entry.coach,(counts.get(entry.coach)||0)+1);
      }
      return {type,revision:revision(version),latestWeek,valid,counts:[...counts]};
    }
    function save(){
      const record=result(),current=source(type);
      if(!current||record.revision!==revision(current))return null;
      cache.set(type,record);
      try{root.localStorage.setItem(key(type),JSON.stringify(record))}catch(_){}
      return record;
    }
    return {append,save,result};
  }
  function capture(type,descriptor){
    if(!types.includes(type))return null;
    const version=source(type);
    if(!version||descriptor?.datasetId&&descriptor.datasetId!==version.datasetId)return null;
    return collector(type,version);
  }
  async function read(preference){
    const data=root.CoachToolsData;if(!data?.streamRows)return null;
    await data.ready?.();
    const selected=latest(preference);if(!selected)return null;
    const {type,version}=selected,rev=revision(version),job=type+'|'+rev;
    let existing=cache.get(type);
    if(!existing||existing.revision!==rev){
      try{existing=JSON.parse(root.localStorage.getItem(key(type))||'null')}catch(_){}
    }
    if(existing?.revision===rev&&Array.isArray(existing.counts)){cache.set(type,existing);return existing}
    if(!running.has(job)){
      const task=(async()=>{
        const scan=collector(type,version);
        for await(const chunk of data.streamRows(type,{datasetId:version.datasetId,requireDataset:true})){
          scan.append(chunk);
          if(source(type)?.datasetId!==version.datasetId)return null;
        }
        return scan.save();
      })().finally(()=>running.delete(job));
      running.set(job,task);
    }
    return running.get(job);
  }
  function countsFor(record){
    const counts=new Map(record?.counts||[]);
    return option=>{
      const candidates=[option.label,...(option.aliases||[])];
      return candidates.reduce((n,label)=>Math.max(n,counts.get(norm(label))||0),0);
    };
  }
  root.CoachToolsRecentTeams=Object.freeze({read,latest,capture,countsFor,collector});
})(window);
