(function installCoachToolsKpis(root) {
  'use strict';
  const MS_PER_DAY = 86400000;

  const toNumRaw = v => {
    if (v===undefined||v===null||v==='') return NaN;
    const n = parseFloat(String(v).replace(/,/g,'').replace(/%/g,'').trim());
    return Number.isFinite(n) ? n : NaN;
  };

  function normHdr(s){
    return String(s ?? "")
      .trim().toLowerCase()
      .replace(/\s+/g," ")
      .replace(/[^a-z0-9% \-_]/g,"")
      .replace(/[-_]/g,"")
      .replace(/\s/g,"");
  }

  function parseDate(val){
    if(val===null || val===undefined || val==='') return null;
    if(val instanceof Date) return isNaN(val) ? null : val;

    const asLocalDateOnly = (d) => {
      if(!(d instanceof Date) || isNaN(d)) return null;
      return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    };

    if(typeof val === 'number' && Number.isFinite(val)){
      if(val > 1e11){
        const d = new Date(val);
        return isNaN(d) ? null : d;
      }
      if(val > 0 && val < 100000){
        const base = Date.UTC(1899,11,30);
        const tmp = new Date(base + (val * MS_PER_DAY));
        return asLocalDateOnly(tmp);
      }
      return null;
    }

    const s = String(val).trim();
    if(!s) return null;

    if(/^[+-]?\d+(\.\d+)?$/.test(s)){
      return parseDate(parseFloat(s));
    }

    const isoDateOnly = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if(isoDateOnly){
      const y = parseInt(isoDateOnly[1],10);
      const mo = parseInt(isoDateOnly[2],10);
      const da = parseInt(isoDateOnly[3],10);
      const d = new Date(y, mo-1, da);
      return isNaN(d) ? null : d;
    }

    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[,\s]+(\d{1,2})(?::(\d{2}))(?::(\d{2}))?\s*(AM|PM|am|pm)?)?$/);
    if(m){
      const mo = parseInt(m[1],10), da = parseInt(m[2],10);
      let yr = parseInt(m[3],10);
      if(m[3].length===2) yr = (m[3] <= 69) ? (2000+yr) : (1900+yr);

      let hh = m[4] ? parseInt(m[4],10) : 0;
      const mi = m[5] ? parseInt(m[5],10) : 0;
      const ss = m[6] ? parseInt(m[6],10) : 0;
      const ap = m[7] ? m[7].toUpperCase() : '';
      if(ap){
        if(ap==='PM' && hh<12) hh += 12;
        if(ap==='AM' && hh===12) hh = 0;
      }
      const d = new Date(yr, mo-1, da, hh, mi, ss);
      return isNaN(d) ? null : d;
    }

    if(/^\d{4}-\d{2}-\d{2}[T\s]/.test(s) && /([zZ]|[+\-]\d{2}:?\d{2})$/.test(s)){
      const tmp = new Date(s);
      const fixed = asLocalDateOnly(tmp);
      return fixed || (isNaN(tmp) ? null : tmp);
    }

    const d = new Date(s);
    return isNaN(d) ? null : d;
  }

  function ymd(d){
    if(!(d instanceof Date) || isNaN(d)) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth()+1).padStart(2,'0');
    const day = String(d.getDate()).padStart(2,'0');
    return `${y}-${m}-${day}`;
  }

  function isoWeekKey(d){
    if(!(d instanceof Date) || isNaN(d)) return '—';
    const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(),0,1));
    const weekNo = Math.ceil((((date - yearStart) / MS_PER_DAY) + 1)/7);
    return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2,'0')}`;
  }

  function personKey(name){
    let s = String(name||"").trim().toLowerCase();
    s = s.replace(/\./g,"").replace(/\s+/g," ");
    if(!s) return "";
    if(s.includes(",")){
      const parts = s.split(",");
      const last = (parts[0]||"").trim();
      const rest = (parts[1]||"").trim();
      const first = (rest.split(/\s+/)[0]||"").trim();
      if(first && last) s = `${first} ${last}`;
      else s = s.replace(/,/g," ");
    }
    const toks = s.split(/\s+/).filter(Boolean);
    if(toks.length>=2) return `${toks[0]} ${toks[toks.length-1]}`;
    return toks[0] || "";
  }

  function displayNameFromRaw(name){
    let s = String(name||"").trim().replace(/\s+/g," ");
    if(!s) return "";
    if(s.includes(",")){
      const parts = s.split(",");
      const last = (parts[0]||"").trim();
      const rest = (parts[1]||"").trim();
      const first = (rest.split(/\s+/)[0]||"").trim();
      if(first && last) s = `${first} ${last}`;
      else s = s.replace(/,/g," ");
    }
    s = s.replace(/[^\w\s'-]/g, " ").replace(/\s+/g, " ").trim();
    const toks = s.split(/\s+/).filter(Boolean);
    if(!toks.length) return "";
    if(toks.length===1) return toks[0];
    const first = toks[0];
    const last = toks[toks.length-1];
    return `${first} ${last}`.trim();
  }

  function parseAnyDate(v){ return parseDate(v); }

  function normPct(v){
    if(v===null || v===undefined || v==='') return NaN;
    if(typeof v === 'number' && Number.isFinite(v)){
      if(v <= 1) return clamp01(v);
      return clamp01(v/100);
    }
    const s = String(v).trim();
    if(!s) return NaN;
    const hasPct = s.includes('%');
    const n = toNumRaw(s);
    if(!Number.isFinite(n)) return NaN;
    if(hasPct) return clamp01(n/100);
    if(n <= 1) return clamp01(n);
    return clamp01(n/100);
  }

  function normalizeReadFlag(v){
    const s = String(v ?? '').trim().toLowerCase();
    if(!s) return '';
    if(['1','y','yes','true','read','reviewed','done','complete','completed'].includes(s)) return 'yes';
    if(['0','n','no','false','unread','not read','unreviewed','not reviewed','pending'].includes(s)) return 'no';
    return s;
  }

  function aoaToRows(aoa){
    if(!Array.isArray(aoa) || aoa.length<2) return [];
    const header = aoa[0].map(h=>String(h??"").trim());
    const out=[];
    for(let r=1;r<aoa.length;r++){
      const row=aoa[r];
      if(!row) continue;
      const obj={};
      let any=false;
      for(let c=0;c<header.length;c++){
        const k = header[c];
        if(!k) continue;
        const v = row[c];
        if(v!==null && v!==undefined && String(v).trim()!=="") any=true;
        obj[k]=v;
      }
      if(any) out.push(obj);
    }
    return out;
  }

  function extractRowArrays(root, sheetNameFallback){
    const found=[];
    const seen = new Set();

    function pushArray(arr, sheetName){
      if(!Array.isArray(arr) || !arr.length) return;
      const id = sheetName + "|" + arr.length + "|" + (typeof arr[0]);
      if(seen.has(id)) return;
      seen.add(id);

      if(arr[0] && typeof arr[0]==="object" && !Array.isArray(arr[0])){
        found.push({ rows: arr, sheetName });
        return;
      }
      if(Array.isArray(arr[0])){
        const rows = aoaToRows(arr);
        if(rows.length) found.push({ rows, sheetName });
      }
    }

    function walk(node, sheetName){
      if(node===null || node===undefined) return;
      if(Array.isArray(node)){
        pushArray(node, sheetName ?? sheetNameFallback ?? "");
        return;
      }
      if(typeof node!=="object") return;

      if(Array.isArray(node.rows)) pushArray(node.rows, sheetName ?? sheetNameFallback ?? "");
      if(Array.isArray(node.data)) pushArray(node.data, sheetName ?? sheetNameFallback ?? "");
      if(Array.isArray(node.table)) pushArray(node.table, sheetName ?? sheetNameFallback ?? "");

      if(node.sheets && typeof node.sheets==="object" && !Array.isArray(node.sheets)){
        for(const [sn, sv] of Object.entries(node.sheets)){
          walk(sv, sn);
        }
      }

      for(const [k,v] of Object.entries(node)){
        if(k==="meta" || k==="sheets") continue;
        walk(v, sheetName);
      }
    }

    walk(root, sheetNameFallback);
    return found;
  }

  function pickFieldFromRow(row, candidates){
    const map = {};
    for(const k of Object.keys(row)){
      map[normHdr(k)] = k;
    }
    for(const cand of candidates){
      const real = map[cand];
      if(real!==undefined) return row[real];
    }
    return undefined;
  }

  const isTotalName = name => {
    if (!name) return false;
    const n = String(name).trim().toLowerCase();
    return /^(total|totals|team totals?|summary)$/.test(n)
        || n.startsWith('totals -') || n.startsWith('total -');
  };

  function looksLikeStatRow(obj){
    if(!obj || typeof obj!=="object") return false;
    const nk = Object.keys(obj).map(normHdr);
    const hasName = nk.includes("name") || nk.includes("associate") || nk.includes("agentname");
    const hasDate = nk.includes("date") || nk.includes("week");
    const hasSheet= nk.includes("sheet") || nk.includes("team") || nk.includes("coach");
    return hasName && hasDate && hasSheet;
  }

  function canonicalizeStatRows(dockObj){
    if(!dockObj) return [];
    const arrays = extractRowArrays(dockObj,"");
    const out=[];
    for(const pack of arrays){
      for(const r of pack.rows){
        if(!looksLikeStatRow(r)) continue;

        const nameRaw = pickFieldFromRow(r, ["name","associate","agentname"]);
        const dateRaw = pickFieldFromRow(r, ["date","week"]);
        const sheetRaw= pickFieldFromRow(r, ["sheet","team","coach"]);

        const name = String(nameRaw ?? "").trim();
        const d = parseDate(dateRaw);
        const sheet = String(sheetRaw ?? pack.sheetName ?? "").trim();

        if(!name || !d || !sheet) continue;
        if(isTotalName(name)) continue;

        out.push({ ...r, Name:name, Date:dateRaw, Sheet:sheet, _d:d });
      }
    }
    return out;
  }

  function pickField(allKeys, patterns){
    for (const re of patterns){
      const hit = allKeys.find(k => re.test(k));
      if (hit) return hit;
    }
    return null;
  }

  function buildFieldMap(sampleRows){
    const headers = new Set();
    for (const row of sampleRows) for (const name of Object.keys(row || {})) headers.add(name);
    const keys = Array.from(headers);
    const map = {};
    map.consumerApps = pickField(keys, [/^Consumer[_\s-]*Appointments?$/i, /consumer.*appointments?/i]);
    map.consumerOpps = pickField(keys, [/^Consumer[_\s-]*Opportunit/i, /consumer.*opportunit/i]);

    map.insuranceApps = pickField(keys, [/^Insurance[_\s-]*Appointments?$/i, /insurance.*appointments?/i]);
    map.insuranceOpps = pickField(keys, [/^Insurance[_\s-]*Opportunit/i, /insurance.*opportunit/i]);

    map.commercialApps = pickField(keys, [/^Commercial[_\s-]*Appointments?$/i, /commercial.*appointments?/i]);
    map.commercialOpps = pickField(keys, [/^Commercial[_\s-]*Opportunit/i, /commercial.*opportunit/i]);

    map.wiperCount = pickField(keys, [/^Wiper[_\s-]*Count$/i, /wiper.*count/i, /^Wiper\s*Count$/i]);
    map.wiperJobs  = pickField(keys, [/^Wiper[_\s-]*Jobs$/i, /wiper.*jobs?/i]);

    map.wipersAccept = pickField(keys, [/^\s*Wipers[_\s-]*Accepted\s*$/i, /^\s*Wiper[_\s-]*Accepted\s*$/i, /^\s*Wipers?[_\s-]*Accept\s*$/i, /wipers?[_\s-]*accept/i]);
    map.wipersAsked  = pickField(keys, [/^\s*Wipers?[_\s-]*Asked\s*$/i, /wipers?[_\s-]*asked/i]);

    return map;
  }

  function sumCount(rows, field){
    if(!field) return 0;
    let s=0;
    for(const r of rows){
      const n = toNumRaw(r[field]);
      if(Number.isFinite(n)) s += n;
    }
    return s;
  }

  function computeTeamForRows(rows, mode, fm){
    const consumerApps = sumCount(rows, fm.consumerApps);
    const consumerOpps = sumCount(rows, fm.consumerOpps);
    const insuranceApps = sumCount(rows, fm.insuranceApps);
    const insuranceOpps = sumCount(rows, fm.insuranceOpps);
    const commercialApps = sumCount(rows, fm.commercialApps);
    const commercialOpps = sumCount(rows, fm.commercialOpps);

    const consumerRate = consumerOpps>0 ? (consumerApps/consumerOpps) : NaN;
    const insuranceRate= insuranceOpps>0 ? (insuranceApps/insuranceOpps) : NaN;
    const commercialRate=commercialOpps>0 ? (commercialApps/commercialOpps) : NaN;

    const wiperCount = sumCount(rows, fm.wiperCount);
    const wiperJobs  = sumCount(rows, fm.wiperJobs);
    const wipersAccept = sumCount(rows, fm.wipersAccept);
    const wipersAsked  = sumCount(rows, fm.wipersAsked);

    let wiperRate = NaN;
    if(mode==='referral'){
      if(wipersAsked>0) wiperRate = wipersAccept / wipersAsked;
      else if(wiperJobs>0) wiperRate = wiperCount / wiperJobs;
    }else{
      if(wiperJobs>0) wiperRate = wiperCount / wiperJobs;
      else if(wipersAsked>0) wiperRate = wipersAccept / wipersAsked;
    }

    return {
      consumerRate, insuranceRate, commercialRate, wiperRate,
      consumerApps, consumerOpps,
      insuranceApps, insuranceOpps,
      commercialApps, commercialOpps,
      wiperCount, wiperJobs,
      wipersAccept, wipersAsked
    };
  }

  function looksLikeQARow(obj){
    if(!obj || typeof obj!=="object") return false;
    const nk = Object.keys(obj).map(normHdr);
    const hasRep = nk.some(k => /^(agentname|agent|csr|associate|rep|name)$/.test(k));
    const hasScore = nk.some(k => /^(score%|scorepct|score|qascore|qa%)$/.test(k));
    const hasDate = nk.some(k => /^(interactionstarttime|interactionstart|starttime|interactiontime|date|scoreddate)$/.test(k));
    return hasRep && hasScore && hasDate;
  }

  function canonicalizeQA(dockObj){
    if(!dockObj) return [];
    const arrays = extractRowArrays(dockObj, "");
    const out = [];
    for(const pack of arrays){
      for(const r of pack.rows){
        if(!looksLikeQARow(r)) continue;
        const repRaw = pickFieldFromRow(r, ["agentname","agent","csr","associate","rep","name"]);
        const scoreRaw = pickFieldFromRow(r, ["score%","scorepct","score","qascore","qa%"]);
        const dateRaw = pickFieldFromRow(r, ["interactionstarttime","interactionstart","starttime","interactiontime","scoreddate","date"]);
        const evalRaw = pickFieldFromRow(r, ["evaluator","evaluatorname","monitor","reviewer","qaevaluator"]);
        const teamRaw = pickFieldFromRow(r, ["team","sheet","dock","group"]);
        const agentRead = normalizeReadFlag(pickFieldFromRow(r, ['agenthasread']));
        const readFlag = agentRead === 'yes' || agentRead === 'no' ? agentRead : normalizeReadFlag(pickFieldFromRow(r, ['read','readflag','readstatus']));

        const repDisplay = displayNameFromRaw(repRaw);
        const repKey = personKey(repDisplay || repRaw);
        const score = normPct(scoreRaw);
        const startDate = parseAnyDate(dateRaw);
        if(!repDisplay || !repKey || !Number.isFinite(score) || !startDate) continue;

        out.push({
          ...r,
          rep: repDisplay,
          repKey,
          score,
          startDate,
          wk: isoWeekKey(startDate),
          evaluator: String(evalRaw ?? "").trim(),
          team: String(teamRaw ?? pack.sheetName ?? "").trim(),
          readFlag
        });
      }
    }
    out.sort((a,b)=> b.startDate - a.startDate);
    return out;
  }

  const KPI_DEFS = {
    retail: [
      { key:'consumerRate',  label:'Consumer Appointment Rate', defaultGoal:47.0, oppLabel:'Consumer Opps', oppKey:'consumerOpps' },
      { key:'commercialRate',label:'Commercial Appointment Rate',defaultGoal:85.0, oppLabel:'Commercial Opps', oppKey:'commercialOpps' },
      { key:'insuranceRate', label:'Insurance Appointment Rate', defaultGoal:92.0, oppLabel:'Insurance Opps', oppKey:'insuranceOpps' },
      { key:'wiperRate',     label:'Wiper Rate',                defaultGoal:23.0, oppLabel:'Wiper Jobs', oppKey:'wiperJobs' },
      { key:'callQuality',   label:'Call Quality',              defaultGoal:85.0 }
    ],
    referral: [
      { key:'wiperRate', label:'Wiper Rate', defaultGoal:23.0, oppLabel:'Wipers Asked', oppKey:'wipersAsked' },
      { key:'callQuality', label:'Call Quality', defaultGoal:85.0 }
    ]
  };

  function clamp01(x){ return Math.max(0, Math.min(1, x)); }

  function mean(nums){
    const a = (nums||[]).filter(n=>Number.isFinite(n));
    if(!a.length) return NaN;
    return a.reduce((s,x)=>s+x,0) / a.length;
  }

  const api = { toNumRaw, normHdr, parseDate, ymd, isoWeekKey, personKey, displayNameFromRaw, parseAnyDate, normPct, normalizeReadFlag, aoaToRows, extractRowArrays, pickFieldFromRow, isTotalName, canonicalizeStatRows, buildFieldMap, computeTeamForRows, canonicalizeQA, KPI_DEFS, clamp01, mean };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CoachToolsKpis = api;
})(globalThis);
