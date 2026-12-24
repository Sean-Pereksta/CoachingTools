/* Read-only adapter to the Qualtrics generator's selected files, indexes and saved rule evaluators. */
'use strict';
(function (root) {
  const text = value => String(value ?? '').trim();
  const present = value => value != null && text(value) !== '';
  const finite = value => present(value) && Number.isFinite(Number(value));
  const normalized = value => text(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const eligibleHeaders = ['Eligible Calls', 'Eligible Opportunities', 'Eligible Count', 'Eligible', 'Opportunities', 'Total Calls', 'Sample Size', 'Denominator'];
  const rateSamples = [...eligibleHeaders,'Eligible Volume','Opportunity Count','Volume','Base Size','Sample Count','N'];
  const successHeaders = ['Passed Calls', 'Successful Calls', 'Success Count', 'Successes', 'Passed', 'Numerator'];
  let revision = 0;
  function invalidate() {
    revision++;
    root.dispatchEvent(new CustomEvent('weekly-review-inputs-changed'));
  }
  function context() {
    const audience = state.reportAudienceSettings || {};
    const ready=state.dashboardFiles.some(f=>f.status!=='error') || state.teamMap.size>0 || Object.values(state.keySlotInfo || {}).length>0;
    return {week: els.reportDate?.value || ymd(new Date()), team: '', coach: audience.scope === 'coach' ? audience.value : '',ready,revision};
  }
  function setReportingWeek(week) {
    if (!els.reportDate || !/^\d{4}-\d{2}-\d{2}$/.test(week) || ymd(parseDate(week))!==week) throw Error('Choose a valid reporting week.');
    if (els.reportDate.value===week) return;
    els.reportDate.value=week;
    els.reportDate.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function reviewRule(rule) {
    if(rule.plan?.enabled&&QScore.active(rule))return rule;
    const side=rule.individualMessage?.concern;
    if (isCoreDataRule(rule) || isHeaderCountRule(rule) || rule.criteria?.length || !side?.enabled || side.operator==='legacy') return rule;
    if (['reportField','scopedReportField'].includes(side.sourceType) && side.field) {
      return {...rule,criteria:[{header:side.field,operator:side.operator,value:side.threshold,value2:side.threshold2}],reviewSide:side};
    }
    if (side.sourceType==='stat' && side.source) return {...rule,reviewStat:side};
    return rule;
  }
  function descriptor(rule, settings = {}) {
    const overrides = settings.behaviors?.[rule.id] || {};
    // A category (e.g. Call Quality) can contain many distinct behaviors.
    const topic = text(rule.coachingImpact?.topicName || rule.coachingCorrective?.coachingTopic || rule.title);
    const conditions = rule.criteria || [];
    const numeric = conditions.filter(c => ['lt','lte','gt','gte','between'].includes(c.operator) ||
      (['eq','neq'].includes(c.operator) && finite(sourceNumber(c.value))));
    const threshold = numeric.find(c => hasPercentSign(c.value) || isPercentHeader(c.header)) ||
      numeric.find(c => !eligibleHeaders.map(normalized).includes(normalized(c.header)));
    const config = rule.statRule || {};
    // Two differently titled thresholds over the same named behavior share its history.
    // Generic "Score"/"Value" columns recur in unrelated worksheets; those use the topic/title.
    const fieldName=normalized(threshold?.header).replace(/\b(score|value|usage|percentage|percent|rate|average|avg|total|count|volume|calls|eligible|of|the)\b/g,'').trim();
    const statistic=isStatRule(rule) ? [metricLabel(config.metric,config.customHeader),config.customValueHeader,config.customNumeratorHeader,config.customDenominatorHeader,config.cashNumeratorHeader,config.cashDenominatorHeader].filter(Boolean).join(' ') : '';
    const behaviorId = overrides.behaviorId || normalized(rule.coachingImpact?.topicName || rule.coachingCorrective?.coachingTopic || statistic || fieldName || topic) || rule.id;
    const conf = {...settings.behaviors?.[behaviorId], ...overrides};
    const primary = numeric.find(c => c.header===conf.valueHeader) || threshold;
    const inputGoal = isStatRule(rule) ? config.goalRaw : isStatCountRule(rule) ? rule.statCount.minCount : isHeaderCountRule(rule) ? countThreshold(rule) : rule.reviewStat?.threshold ?? primary?.value;
    const valueHeader = conf.valueHeader || rule.reviewStat?.source || threshold?.header || (rule.displayColumn?.enabled && rule.displayColumn.header) || '';
    const percentage = !!(isPercentHeader(valueHeader) || hasPercentSign(inputGoal) || (isStatRule(rule) && isPercentHeader(metricLabel(config.metric,config.customHeader))));
    const numericGoal = numberForComparison(inputGoal, valueHeader, percentage);
    const inheritedGoal = Number.isFinite(numericGoal) ? numericGoal * (percentage ? 100 : 1) : null;
    const goal = finite(conf.goal) ? Number(conf.goal) : inheritedGoal;
    const inheritedDirection = ['gt','gte'].includes(rule.reviewStat?.operator || primary?.operator) || isStatCountRule(rule) || isHeaderCountRule(rule) ? 'lower' : rule.coachingImpact?.direction || 'higher';
    const direction = conf.direction || inheritedDirection;
    const overrideGoal = goal != null && (goal !== inheritedGoal || direction !== inheritedDirection);
    return {id:rule.id,name:conf.name || conf.behavior || topic,behaviorId,category:conf.category || ruleCategories(rule)[0] || 'Uncategorized',
      goal,direction,overrideGoal,minSample:Math.max(1,Number(conf.minSample)||1),valueHeader,percentage,conf};
  }
  function rules(settings = {}) {
    const map=reportFilesByRule();
    return state.rules.map(rule => ({...descriptor(reviewRule(rule), settings),
      selected:map.has(rule.id) || state.selectedOtherRuleIds.has(rule.id)}));
  }
  // Use the same worksheet matches in readiness, weekly evidence and email exports.
  // Extra sources configured only for individual messages cannot trigger a weekly rule.
  function reportFilesByRule() {
    const map=new Map(), reports=state.rules.filter(ruleNeedsReportFile);
    const byId=new Map(reports.map(r=>[r.id,r]));
    for(const file of state.dashboardFiles){
      if(file.status==='error'||!file.rows?.length)continue;
      const {reviewRules}=reportIdentity(file.workbookName||file.fileName,file.sheetName,file.multi,file.excel,reports,file);
      const ids=new Set(reviewRules.map(r=>r.id));
      const assigned=byId.get(file.ruleId);
      if(assigned&&!QScore.active(assigned))ids.add(assigned.id);
      for(const id of ids){
        if(!map.has(id))map.set(id,[]);
        map.get(id).push(file);
      }
    }
    return map;
  }
  function fileLabel(file) {
    return [file.workbookName || file.fileName, file.sheetName].filter((v,i,a) => v && a.indexOf(v) === i).join(' / ');
  }
  function sourceLoaded(slot) {
    return !!(state.masterFileNames?.[slot] || state.keySlotInfo?.[slot] || state.masterRows?.[slot]?.length);
  }
  function identityLinks(people) {
    // A source with employee IDs can be joined to a name-only source only on a unique full name.
    const byName=new Map(), links=new Map();
    for (const person of people.values()) {
      if (!String(person.repId).startsWith('stable:')) continue;
      const key=repKey(person.repName);
      if (!byName.has(key)) byName.set(key,new Set());
      byName.get(key).add(person.repId);
    }
    for (const person of people.values()) {
      if (String(person.repId).startsWith('stable:')) continue;
      const stable=byName.get(repKey(person.repName));
      if (stable?.size===1) links.set(person.repId,[...stable][0]);
      else if (stable?.size>1) links.set(person.repId,null);
    }
    // A name-only source need not have its own row in the team map.
    for (const [name,ids] of byName) {
      if (!links.has(name) && isLikelyFullName(name)) links.set(name,ids.size===1 ? ids.values().next().value : null);
    }
    return links;
  }
  function coachingRecord(row) {
    // An imported name alias can mask a source ID. Keep distinct IDs in both
    // rule decisions and archived event keys without changing imported rows.
    const explicit=row.sourceRepId ?? stableRepresentativeKey(row.raw);
    return explicit && explicit!==row.repKey ? {...row,repKey:explicit} : row;
  }
  function coachingIdentity(people,canonical,unresolvedNames,end,records) {
    // If only the coaching file supplies IDs, a name-only report can still
    // match one distinct ID. Never join two IDs on a common display name.
    const byName=new Map();
    for (const row of records) {
      if (row.date>end) continue;
      const name=repKey(row.rawName || row.name);
      if (!people.has(name) || canonical(name)!==name || !isLikelyFullName(name)) continue;
      const id=coachingRecord(row).repKey || row.key;
      if (!String(id).startsWith('stable:') || people.has(id)) continue;
      if (!byName.has(name)) byName.set(name,id);
      else if (byName.get(name)!==id) byName.set(name,null);
    }
    for (const row of records) {
      if (row.date>end) continue;
      const name=repKey(row.rawName || row.name);
      if (byName.get(name)===null || canonical(name)===null && !(row.sourceRepId ?? stableRepresentativeKey(row.raw))) {
        unresolvedNames.add(name);
      }
    }
    return row=>{
      const id=row.repKey || row.key;
      const name=repKey(row.rawName || row.name);
      if (name && canonical(name)===null && row.raw && !(row.sourceRepId ?? stableRepresentativeKey(row.raw))) return null;
      if (id && byName.get(name)===id) return name;
      return canonical(id);
    };
  }
  function gap(reason, more = {}) {
    return {...more,measured:false,gap:reason,displayValue:'Check data'};
  }
  function sourceNumber(value) {
    // Reject text, including the empty value. An actual numeric 0 remains usable.
    return present(value) && QualtricsIndividualMessages.isNumericField(value) ? num(value) : NaN;
  }
  async function measuredActivity(end,canonical,checkpoint) {
    const filter=currentWeeklyStatsFilter();
    if (!filter.enabled) return null;
    const range=coachingDateRange(end,filter.weeks), ids=new Set();
    const metadata=/^(?:(?:allstar)?(?:employee|agent|rep|representative|associate|coach|manager|supervisor|team|department|location|site|org|user|csr|ssr|person|work|payroll)?(?:id|key|number|no|name|email|code)?|.*date.*|doh|week|weekof|weekstart|weekend|weekstarting|weekending|weeknumber|year|month|sheet|row|index)$/;
    let scanned=0;
    for (const row of state.weeklyStatsRows || []) {
      if (++scanned%400===0) await checkpoint();
      const id=canonical(row.repKey || row.key);
      if (!id || ids.has(id) || !(row.date>=range.start && row.date<=range.end)) continue;
      // A dated roster entry, even with a numeric ID, is not a statistic.
      if (Object.entries(row.raw || {}).some(([header,v]) =>
        header!==row.dateHeader && !metadata.test(headerKey(header)) && finite(sourceNumber(v)))) ids.add(id);
    }
    return ids;
  }
  function field(raw, explicit, options) {
    if (explicit) return Object.hasOwn(raw, explicit) ? explicit : '';
    const keys = Object.keys(raw);
    for (const option of options) {
      const hit = keys.find(key => normalized(key) === normalized(option));
      if (hit) return hit;
    }
    return '';
  }
  function secondaryCriteria(rule,d) {
    const excluded=new Set([d.valueHeader,d.conf.numeratorHeader,d.conf.denominatorHeader,...rateSamples].map(normalized));
    return (rule.criteria||[]).filter(c=>!excluded.has(normalized(c.header)) && ['lt','lte','gt','gte'].includes(c.operator));
  }
  // Multi-row criteria are tested per source row. Showing any one row (or an
  // average of rows) as the reason for the whole flag would be misleading.
  function secondaryMeasures(criteria,items) {
    if (items?.length!==1 || !criteria.length) return [];
    const {raw}=items[0];
    const results=[];
    for (const {header,operator,value} of criteria) {
      if (!finite(sourceNumber(raw[header])) || !finite(sourceNumber(value))) continue;
      const pct=isPercentHeader(header) || hasPercentSign(raw[header]) || hasPercentSign(value);
      const scale=pct ? 100 : 1;
      results.push({header,operator,unit:pct?'%':'number',direction:operator.startsWith('gt')?'lower':'higher',
        result:numberForComparison(raw[header],header,pct)*scale,goal:numberForComparison(value,header,pct)*scale,
        matched:criterionPass(raw,{header,operator,value})});
    }
    return results;
  }
  function dashboardObservation(rule, d, items) {
    if (!items.length) return gap('No row for this representative in the matching workbook and sheet.');
    if (isHeaderCountRule(rule)) {
      const count = items.length, threshold = countThreshold(rule);
      const below=d.overrideGoal ? (d.direction==='lower' ? count>d.goal : count<d.goal) : count>=threshold;
      return {result:count,measured:true,below,savedRuleMatched:count>=threshold,denominator:count,sampleLabel:'source rows',
        displayValue:count + ' rows',evidence:['Saved count threshold ' + threshold, items[0].source]};
    }
    const conditions = rule.criteria || [], measures = [];
    const isRate = !!(d.percentage || d.conf.numeratorHeader || items.some(({raw}) => d.valueHeader && hasPercentSign(raw[d.valueHeader])));
    const samples = isRate ? rateSamples : eligibleHeaders;
    const comparison = conditions.find(c => c.header === d.valueHeader);
    // A generic "Passed" column cannot be assigned to one of several rates.
    // Keep an explicit numerator mapping authoritative even for these rules.
    const multipleRates=d.secondary.some(c=>hasPercentSign(c.value) || isPercentHeader(c.header) ||
      items.some(({raw})=>hasPercentSign(raw[c.header])));
    for (const {raw,source} of items) {
      const denKey = field(raw,d.conf.denominatorHeader,samples);
      const numKey = field(raw,d.conf.numeratorHeader,isRate && !multipleRates ? successHeaders : []);
      for (const [wanted,found] of [[d.conf.denominatorHeader,denKey],[d.conf.numeratorHeader,numKey],[d.conf.valueHeader,field(raw,d.conf.valueHeader,[])]]) {
        if (wanted && !found) return gap('Missing configured field “' + wanted + '” in ' + source + '.');
      }
      const denominator = denKey ? sourceNumber(raw[denKey]) : null;
      const numerator = numKey ? sourceNumber(raw[numKey]) : null;
      if (denKey && (!finite(denominator) || denominator < 0)) return gap('Invalid eligible sample in “' + denKey + '” in ' + source + '.');
      // A worksheet placeholder is neither a measured miss nor a contributing sample.
      if (denominator === 0 && (!numKey || !present(raw[numKey]) || numerator === 0)) continue;
      if (numKey && (!finite(numerator) || numerator < 0 || (denKey && numerator > denominator))) return gap('Invalid numerator in “' + numKey + '” in ' + source + '.');
      const absent = conditions.find(c => !Object.hasOwn(raw,c.header) ||
        (!present(raw[c.header]) && !['blank','notBlank'].includes(c.operator)));
      if (absent) return gap('Missing field or value “' + absent.header + '” in ' + source + '.');
      // Text such as "N/A" in another rate field cannot prove a recovery.
      const invalid = conditions.find(c => ['lt','lte','gt','gte','between'].includes(c.operator) && !finite(sourceNumber(raw[c.header])));
      if (invalid) return gap('Nonnumeric field "' + invalid.header + '" in ' + source + '.');
      if (!denKey && (isRate || numKey)) return gap('Eligible sample field is missing. Select the denominator column for this rate.');
      const value = d.valueHeader && present(raw[d.valueHeader]) && QualtricsIndividualMessages.isNumericField(raw[d.valueHeader])
        ? numberForComparison(raw[d.valueHeader],d.valueHeader,isRate) * (isRate ? 100 : 1) : null;
      if (d.valueHeader && value == null) return gap('Missing or nonnumeric field “' + d.valueHeader + '” in ' + source + '.');
      const sampleCondition = conditions.find(c => normalized(c.header) === normalized(denKey) && ['gt','gte'].includes(c.operator));
      if (sampleCondition && rule.criteriaLogic !== 'or' && !criterionPass(raw,sampleCondition)) return gap('Eligible sample does not meet the saved minimum for “' + denKey + '”.',{denominator});
      let hit=rowMeetsRule(raw,rule);
      if (rule.reviewSide) {
        const side=rule.reviewSide, cell=raw[side.field], isPercent=isPercentHeader(side.field) || hasPercentSign(cell);
        const compared=QualtricsIndividualMessages.compareObservation({raw:cell,value:numberForComparison(cell,side.field,isPercent),isPercent},side);
        if (compared.missing) return gap(compared.reason+' in “'+side.field+'”.');
        hit=compared.pass;
      }
      measures.push({value,numerator,denominator,hit,denKey,summary:criteriaValueSummary(raw,rule),source});
    }
    if (!measures.length) return gap('No eligible calls in the selected report.',{denominator:0});
    const hasSamples = measures.every(m=>finite(m.denominator));
    // A standalone score or categorical rule can be evaluated on the matching
    // source records alone. Never infer rate volume from a row count.
    const denominator = hasSamples ? measures.reduce((sum,m)=>sum+m.denominator,0) : measures.length;
    const numerator = hasSamples && measures.every(m=>finite(m.numerator)) ? measures.reduce((sum,m)=>sum+m.numerator,0) : null;
    const values = measures.map(m=>m.value);
    let result = null;
    if (numerator != null) result = 100 * numerator / denominator;
    else if (values.every(finite) && hasSamples) result = measures.reduce((sum,m)=>sum+m.value*m.denominator,0)/denominator;
    else if (values.every(v=>finite(v) && v===values[0])) result=values[0];
    // Compare the same pooled rate that the coach sees. Complex row-level
    // rules (e.g. A OR B) keep their saved matching semantics.
    const pooled = isRate && finite(result) && comparison &&
      conditions.every(c => c === comparison || (rule.criteriaLogic !== 'or' && measures.every(m=>m.denKey===c.header)));
    let matched = measures.some(m=>m.hit);
    if (pooled) matched = rule.reviewSide
      ? QualtricsIndividualMessages.compareObservation({raw:result+'%',value:result/100,isPercent:true},rule.reviewSide).pass
      : criterionPass({[d.valueHeader]:result+'%'},comparison);
    const below = d.overrideGoal && result != null ? (d.direction === 'lower' ? result > d.goal : result < d.goal) : matched;
    if (!conditions.length && (!finite(d.conf.goal) || !finite(result))) return gap('Set a goal and a numeric result column or save a rule condition.');
    const displayValue = result == null ? (below ? 'Matched concern rule' : 'Met saved rule target')
      : String(Math.round(result * 10) / 10) + (isRate ? '%' : '');
    return {measured:true,below,savedRuleMatched:conditions.length ? matched : below,result,numerator,denominator,sampleLabel:hasSamples?'eligible opportunities':'source rows',displayValue,
      unit:isRate ? '%' : 'number',
      evidence:[...new Set(measures.map(m=>m.source + ' · ' + m.summary))].slice(0,12)};
  }

  async function dashboardRows(rule, files, people, exclusions, rosterIndex, checkpoint) {
    let scanned=0;
    const rows = new Map();
    for (const file of files) {
      const source = fileLabel(file), header = isHeaderCountRule(rule) ? rule.countRule?.nameHeader || rule.agentHeader : rule.agentHeader;
      for (const raw of file.rows || []) {
        if(++scanned%400===0)await checkpoint();
        const name = raw[header] ?? individualReportRepresentative(raw,rule);
        const id = resolveIdentityFromRow(raw,name);
        const rosterMatch=rosterIndex ? QualtricsIndividualMessages.matchRosterName(id.name,rosterIndex) : null;
        const unverified=rosterMatch && ['ambiguous','unmatched'].includes(rosterMatch.status) && !(id.stable && people.has(id.key));
        if (!id.key || !text(name) || unverified || (!id.stable && !isLikelyFullName(name) && !state.identityAliases?.has(repKey(name)))) {
          exclusions.push({source,ruleId:rule.id,repName:text(name),reason:'Representative identity could not be verified' + (header ? ' using “' + header + '”.' : '.')});
          if (id.key && text(name)) {
            if (!people.has(id.key)) people.set(id.key,{repId:id.key,repName:id.name,coach:canonicalCoachName(rowVal(raw,['Coach','Manager','Supervisor'])) || 'Unassigned',team:rowVal(raw,['Team','Team Name']) || 'Unassigned'});
            if (!rows.has(id.key)) rows.set(id.key,[]);
            rows.get(id.key).push({identityGap:true,source});
          }
          continue;
        }
        const mapped = state.teamMap.get(id.key) || {};
        const coach = mapped.coach || canonicalCoachName(rowVal(raw,['Coach','Manager','Supervisor','Team Lead','Job Coach']));
        const team = mapped.team || rowVal(raw,['Team','Team Name','Sheet']);
        if (!people.has(id.key)) people.set(id.key,{repId:id.key,repName:id.name,coach:coach || 'Unassigned',team:team || coach || 'Unassigned'});
        if (!rows.has(id.key)) rows.set(id.key,[]);
        rows.get(id.key).push({raw,source});
      }
    }
    return rows;
  }
  function statObservation(rep,rule,d,end) {
    const cfg = rule.statRule, slot = cfg.metric==='callQuality' ? 'qa' : 'weeklyStats';
    if (!sourceLoaded(slot)) return gap('Missing ' + statCountSourceLabel(slot) + ' source.');
    if (cfg.dateMode==='fixed' && parseDate(cfg.endDate)>end) return gap('The saved measurement period ends after this report.');
    const check = evaluateStatRuleForRep(rep.repId,cfg,end);
    const newest = check.values?.at(-1);
    if (!newest) return gap('No eligible values for “' + check.label + '” in the saved rule date range.');
    const from = addDays(end,-6); from.setHours(0,0,0,0);
    // QA evaluations can be intermittent. Honor the same saved lookback as Classic.
    if (slot!=='qa' && cfg.dateMode!=='fixed' && newest.date < from) return gap('No measured ' + check.label + ' in this reporting week.');
    const isPercentage = d.percentage || isPercentHeader(check.label);
    const result = check.avg * (isPercentage ? 100 : 1);
    const below = d.overrideGoal ? (d.direction === 'lower' ? result > d.goal : result < d.goal) : check.meets;
    return {measured:true,below,savedRuleMatched:check.meets,result,displayValue:formatMetricValue(check.label,check.avg),denominator:check.valuedWeeks,sampleLabel:'measured weeks',
      evidence:[statRuleWhy(check,cfg), 'Measurement range ' + ymd(check.start) + ' – ' + ymd(check.end), newest.source || check.label]};
  }
  function individualStatResult(person,rule,d,end) {
    const side=rule.reviewStat, cfg=individualMetricConfig(side.source);
    const source=cfg.metric==='callQuality'?'qa':'weeklyStats';
    if (!sourceLoaded(source)) return gap('Missing '+statCountSourceLabel(source)+' source for “'+side.source+'”.');
    const from=addDays(end,-6); from.setHours(0,0,0,0);
    const series=weeklyStatSeries(person.repId,cfg,from,end).filter(item=>item.hasValue);
    const latest=series.at(-1);
    if (!latest) return gap('No eligible value for “'+side.source+'” in this reporting week.');
    const isPercent=d.percentage || isPercentHeader(side.source);
    const compared=QualtricsIndividualMessages.compareObservation({raw:latest.value,value:latest.value,isPercent},side);
    if (compared.missing) return gap(compared.reason);
    const result=latest.value*(isPercent?100:1);
    return {result,measured:true,savedRuleMatched:compared.pass,below:d.overrideGoal ? (d.direction==='lower'?result>d.goal:result<d.goal) : compared.pass,
      denominator:latest.rowCount,sampleLabel:'source rows',unit:isPercent?'%':'number',displayValue:formatMetricValue(side.source,latest.value),
      evidence:[latest.source || statCountSourceLabel(source),side.source+' '+side.operator+' '+side.threshold,'Through '+ymd(latest.date)]};
  }
  function countTable(rule,end) {
    const cfg=rule.statCount, range=statCountDateRange(cfg,end), rows=statCountSourceRows(cfg.source), table=new Map();
    if (!sourceLoaded(cfg.source)) return {gap:'Missing ' + statCountSourceLabel(cfg.source) + ' source.'};
    for (const row of rows) {
      if (row.date && (row.date > end || (range.start && row.date < range.start) || (range.end && row.date > range.end))) continue;
      const raw=row.raw || {}, name=raw[cfg.nameHeader] || row.rawName || row.name, id=row.repKey || row.key || resolveIdentityFromRow(raw,name).key;
      if (!id) continue;
      const rec=table.get(id) || {count:0,sample:0}; table.set(id,rec);
      if (!row.date && (range.start || range.end || cfg.dateMode !== 'all')) {rec.gap='Missing date in ' + statCountSourceLabel(cfg.source) + '.';continue;}
      if (!Object.hasOwn(raw,cfg.conditionHeader) || !Object.hasOwn(raw,cfg.nameHeader)) {rec.gap='Missing required field “' + (!Object.hasOwn(raw,cfg.conditionHeader) ? cfg.conditionHeader : cfg.nameHeader) + '”.';continue;}
      rec.sample++;
      if (statCountConditionPass(raw[cfg.conditionHeader],cfg)) rec.count++;
    }
    return {table};
  }
  function scoreCount(rule,d,counts,id) {
    const rec=counts.table?.get(id);
    if (counts.gap || rec?.gap || !rec?.sample) return gap(counts.gap || rec?.gap || 'No eligible source rows for this representative in the rule date range.');
    const below=d.overrideGoal ? (d.direction==='lower' ? rec.count>d.goal : rec.count<d.goal) : rec.count>=rule.statCount.minCount;
    return {result:rec.count,denominator:rec.sample,sampleLabel:'eligible rows',measured:true,below,savedRuleMatched:rec.count>=rule.statCount.minCount,displayValue:rec.count+' matching rows',
      evidence:[rule.statCount.conditionHeader+' '+statCountOperatorLabel(rule.statCount.operator)+' '+(rule.statCount.value||''),rec.sample+' source rows assessed']};
  }
  const termsText=terms=>terms.map(term=>'“'+term+'”').join(', ');
  function coachingPolicy(rule) {
    const requirements=[], mode=rule.coaching?.mode || 'none', corrective=isCoachingCorrectiveRule(rule);
    const types=['type','typeOrDescription'].includes(mode) ? typeListFromRule(rule) : [];
    const phrases=['descriptionContains','typeOrDescription'].includes(mode) ? phraseListFromRule(rule) : [];
    // Legacy rules normalize "Do not require category match" to mode 'none'.
    // Only an enabled, explicit Impact topic may supply a missing link. Never
    // infer a topic from a title, a hidden field or a disabled configuration.
    const impact=mode==='none' && rule.coachingImpact?.enabled ?
      impactUniqueStrings([rule.coachingImpact.topicName,...(rule.coachingImpact.topicPhrases || [])].filter(p=>cleanTextForSearch(p))) : [];
    const checklist=splitListInput(corrective ? rule.coachingCorrective?.checklistPhrase : rule.coaching?.checklistIncident)
      .filter(term=>cleanTextForSearch(term));
    const anyCoaching=!corrective && mode==='none' && !impact.length && !checklist.length;
    let c=null;
    if (corrective) {
      c=ccNormalizeCorrectiveConfig(rule.coachingCorrective,false);
      if (c.coachingMatch==='equals' && c.coachingTopic) requirements.push('Coaching type equals '+termsText([c.coachingTopic])+'.');
      if (c.coachingMatch!=='equals' && c.coachingPhrases.length) requirements.push('Coaching record contains '+(c.coachingPhraseLogic==='and'?'all':'any')+' of '+termsText(c.coachingPhrases)+
        ' ('+[c.coachingExactPhrase?'whole phrase':'substring',c.coachingCaseInsensitive?'ignore case':'case-sensitive',c.coachingNormalizeSpacing?'normalize spacing':'preserve spacing'].join(', ')+').');
    } else if (anyCoaching) {
      requirements.push('Any documented coaching for this representative counts. No category match required.');
    } else {
      if (types.length) requirements.push('Coaching type contains any of '+termsText(types)+'.');
      if (phrases.length) requirements.push((mode==='typeOrDescription'?'Coaching type or description':'Coaching description')+' contains any of '+termsText(phrases)+'.');
      if (impact.length) requirements.push('Coaching impact topic or keyword in the record: '+termsText(impact)+'.');
    }
    const checkCoaching=requirements.length>0 || mode!=='none' || corrective;
    if (checklist.length) {
      const field=c?.checklistField || 'incident';
      const label=({incident:'incident',corrective:'corrective action',coachingTypeMulti:'coaching type',incidentOrCorrective:'incident or corrective action',all:'record'})[field] || 'record';
      requirements.push('Checklist '+label+(c?.checklistMatch==='equals'?' equals one of ':' contains any of ')+termsText(checklist)+'.');
    }
    if (requirements.length>1) requirements.unshift('Any of these saved matching conditions qualifies.');
    const canVerify=requirements.length>0;
    if (!canVerify) requirements.push('No topic phrase or type configured for this rule.');
    const hasOverrides=Object.keys(rule.coachingImpact?.manualResolutions || {}).length>0;
    if (hasOverrides) requirements.push('An explicit coaching impact assignment or exclusion overrides the text match for that record.');
    return {requirements,canVerify,mode,types,phrases,impact,c,anyCoaching,checklist,checkCoaching,hasOverrides};
  }
  function selectionCriteria(rule) {
    if (isHeaderCountRule(rule)) return ['At least '+countThreshold(rule)+' source rows in “'+(rule.countRule?.nameHeader || rule.agentHeader)+'”.'];
    if (isStatCountRule(rule)) return ['At least '+rule.statCount.minCount+' matches where '+rule.statCount.conditionHeader+' '+statCountOperatorLabel(rule.statCount.operator)+' '+text(rule.statCount.value)+'.'];
    if (isStatRule(rule)) {
      const cfg=rule.statRule, label=metricLabel(cfg.metric,cfg.customHeader);
      return [label+' below '+cfg.goalRaw+' in '+(cfg.minimumMode==='weeks'?cfg.minWeeks+' measured weeks':cfg.minPctRaw+' of measured weeks')+'.'];
    }
    if (isCoachingCorrectiveRule(rule)) return ['At least '+rule.coachingCorrective.minCoachingCount+' qualifying documented coaching(s) in '+rule.coachingCorrective.coachingLookbackWeeks+' weeks.'];
    const operators={lt:'<',lte:'≤',gt:'>',gte:'≥',eq:'=',neq:'≠',between:'between',notContains:'does not contain',notBlank:'is populated',blank:'is blank'};
    const values=(rule.criteria||[]).map(c=>c.header+' '+(operators[c.operator]||c.operator)+' '+text(c.value)+(c.operator==='between'?' and '+text(c.value2):''));
    if (rule.reviewStat) values.push(rule.reviewStat.source+' '+(operators[rule.reviewStat.operator]||rule.reviewStat.operator)+' '+rule.reviewStat.threshold);
    return values.length ? [values.join(rule.criteriaLogic==='or'?' OR ':' AND ')] : [];
  }
  function matchTopic(row,rule,policy,kind) {
    const verified=(terms,reason)=>({topicVerified:true,matchedTerms:terms,reason});
    const unknown=()=>({topicVerified:false,matchedTerms:[],reason:'Topic unverified'});
    if (kind==='checklist') {
      const content=cleanTextForSearch(checklistTextForScope(row,policy.c?.checklistField || 'incident'));
      if (!content) return unknown();
      const hits=policy.checklist.filter(term=>policy.c?.checklistMatch==='equals' ?
        content===cleanTextForSearch(term) : content.includes(cleanTextForSearch(term)));
      return hits.length ? verified(hits,'Checklist: '+termsText(hits)) : null;
    }
    const resolution=policy.hasOverrides && rule.coachingImpact.manualResolutions[impactRowId(row)];
    if (resolution) return resolution==='assign:'+rule.id ? verified([],'Manually assigned to this rule in coaching impact review.') : null;
    if (policy.anyCoaching) return verified([],'Documented coaching. No category match required.');
    const joined=[row.type,row.searchText].filter(Boolean).join(' | ');
    if (policy.c) {
      const c=policy.c;
      if (!policy.canVerify || !(c.coachingMatch==='equals' ? present(row.type) || row.typeParts?.length : present(joined))) return unknown();
      if (!coachingTopicMatches(row,c)) return null;
      const terms=c.coachingMatch==='equals' ? [c.coachingTopic] : c.coachingPhrases.filter(phrase=>ccPhraseMatchesText(joined,phrase,c));
      return verified(terms,(c.coachingMatch==='equals'?'Coaching type: ':'Coaching record: ')+termsText(terms));
    }
    if (policy.types.length || policy.phrases.length) {
      const info=coachingMatchInfo(row,rule);
      if (info.matches) {
        const typeHits=policy.types.length ? info.typeHits || [] : [], phraseHits=policy.phrases.length ? info.phraseHits || [] : [];
        const terms=[...new Set([...typeHits,...phraseHits])];
        if (terms.length) return verified(terms,[typeHits.length && 'Coaching type: '+termsText(typeHits),phraseHits.length && (policy.mode==='typeOrDescription'?'Type or description: ':'Description: ')+termsText(phraseHits)].filter(Boolean).join(' · '));
      }
    }
    if (policy.impact.length) {
      const record=[joined,row.desc].filter(Boolean).join(' | ');
      const terms=policy.impact.filter(p=>impactPhraseMatch(record,p));
      if (terms.length) return verified(terms,'Coaching impact: '+termsText(terms));
    }
    const missing=(!policy.canVerify || (policy.types.length && !present(row.type) && !row.typeParts?.length) ||
      (policy.phrases.length && !present(row.desc) && !row.descParts?.length) || (policy.impact.length && !present(joined) && !present(row.desc)));
    return missing ? unknown() : null;
  }
  async function coachingEvents(selected,end,people,identify,checkpoint) {
    let scanned=0;
    const events=new Map(), checked=new Map(), coachingSource={};
    const starts=[...new Set(selected.map(s=>s.period.start.getTime()))];
    const start=Math.min(...starts);
    for (const kind of ['coaching','checklist']) {
      const applicable=selected.filter(({policy})=>kind==='coaching'?policy.checkCoaching:policy.checklist.length);
      if (!applicable.length) continue;
      const rows=kind==='coaching'?state.coachingRows:state.checklistRows;
      const source=state.masterFileNames?.[kind] || (kind==='coaching'?'Documented Coaching':'Checklist');
      const totals=coachingSource[kind]={loaded:state.masterRows?.[kind]?.length || rows.length,inWindow:0};
      for (const imported of rows) {
        if(++scanned%100===0)await checkpoint();
        const row=coachingRecord(imported);
        const repId=identify(row,kind), date=ymd(row.date);
        if (!date || row.date>end) continue;
        const recent=row.date>=start;
        if (recent) totals.inWindow++;
        if (!people.has(repId)) continue;
        if (recent) {
          if (!checked.has(repId)) checked.set(repId,new Map());
          const windows=checked.get(repId);
          for(const from of starts)if(row.date>=from){
            if(!windows.has(from))windows.set(from,{coaching:0,checklist:0});
            windows.get(from)[kind]++;
          }
        }
        const matches=new Map();
        // Each rule gets its own decision. Two behaviors can intentionally use
        // the same phrase or coaching type, as in the original report.
        for (const {rule,d,policy,ruleVersion} of applicable) {
          const match=matchTopic(row,rule,policy,kind);
          if (!match) continue;
          if (!matches.has(d.behaviorId)) matches.set(d.behaviorId,{behaviorId:d.behaviorId,behavior:d.name,ruleMatches:[]});
          matches.get(d.behaviorId).ruleMatches.push({...match,ruleId:rule.id,ruleName:rule.title,ruleVersion,source});
        }
        if (!matches.size) continue;
        const recordId=QualtricsWorkflow.fingerprint([{type:row.type,text:row.searchText || row.desc,incident:row.incident}]);
        for (const match of matches.values()) {
          const verified=match.ruleMatches.filter(item=>item.topicVerified);
          match.topicVerified=verified.length>0;
          match.evidence=[...new Set((verified.length ? verified : match.ruleMatches).map(item=>item.reason))].join(' · ');
          // Same-day records can have identical introductory text and distinct topics.
          const id=JSON.stringify([kind,repId,date,match.behaviorId,recordId]);
          events.set(id,{id,repId,type:'coaching',recordKind:kind,date,...match,coach:row.coach || '',source,
            practice:text(rowVal(row.raw || {},['Agreed Practice','Agreed Action','Practice'])),
            nextCheck:ymd(parseDate(rowVal(row.raw || {},['Next Check','Next Check Date','Follow-Up Date']))),
            owner:text(rowVal(row.raw || {},['Action Owner','Owner']))});
        }
      }
    }
    return {events:[...events.values()],checked,coachingSource};
  }
  // A typed, dated corrective must match this rule's configured topic. Only
  // explicit, unexpired status evidence from the current upload establishes activity.
  function correctiveEvidence(rows,config,end){
    if(!config?.enabled||!text(config.phrase))return {};
    const start=addDays(end,-7*Math.max(1,Number(config.lookbackWeeks)||52)),dates=new Set();
    let active=false;
    for(const row of rows||[]){
      if(!row.date||row.date<start||row.date>end)continue;
      const kind=rowVal(row.raw||{},['Corrective Type','Corrective','Corrective Action','Discipline Type','Action Type']);
      if(!/\b(?:verbal|written|final|corrective action|VW|WW|FWW)\b/i.test(kind))continue;
      if(!textMatch(checklistTextForScope(row,config.scope),config.phrase,config.match))continue;
      const status=text(rowVal(row.raw||{},['Corrective Status','Action Status','Status']));
      const through=ymd(parseDate(rowVal(row.raw||{},['Corrective End Date','Expiration Date','Expires'])));
      const from=ymd(parseDate(rowVal(row.raw||{},['Effective Date','Corrective Start Date'])));
      if(from&&from>ymd(end))continue;
      dates.add(ymd(row.date));
      if((/^active$/i.test(status)||!status&&from&&through)&&(!through||through>=ymd(end)))active=true;
    }
    return {correctiveStart:ymd(start),correctiveDates:[...dates].sort(),correctiveActive:active};
  }
  function trendMetric(rule) {
    // Respect an explicit choice, including "none". Legacy rules can attach
    // a KPI without turning on the separate Coaching Impact workspace.
    if (rule.coachingImpact?.assignedStatistic==='none') return null;
    if (rule.coachingImpact?.enabled) return impactMetricConfig(rule);
    return impactInheritedMetricCandidate(rule)?.config ||
      (rule.reviewStat ? individualMetricConfig(rule.reviewStat.source) : null);
  }
  function addCoachingTrend(obs, event, metric, rule, end, links) {
    const date=parseDate(event.date);
    // Weekly Stats commonly date an entire Sun-Sat period by its Sunday.
    // Anchor to the same period label so the coaching week cannot leak into
    // the baseline when the generator groups dates by ISO week.
    const index=metric.metric==='callQuality' ? 'qaByRep' : 'weeklyByRep';
    const nameKey=repKey(obs.repName);
    const id=links.get(nameKey)===obs.repId && !rowsForRep(index,obs.repId).length ? nameKey : obs.repId;
    const rows=rowsForRep(index,id);
    const sundayStarts=index==='weeklyByRep' && rows.length && rows.every(r=>r.date?.getDay()===0);
    const anchor=sundayStarts ? addDays(date,-date.getDay()) : date;
    const trend=trendAroundCoaching(id,metric,anchor,end);
    if (!trend.available) return;
    const label=obs.coachingMetric;
    const {beforeAvg,afterAvg,beforeCount,afterCount}=trend;
    const direction=rule.coachingImpact?.direction || metric.direction || 'higher';
    const isPercent=isPercentHeader(label) || isPercentHeader(metric.customValueHeader) ||
      (metric.customSourceMode==='ratio' && hasPercentSign(metric.goalRaw));
    obs.coachingTrend={date:event.date,label,ruleId:obs.ruleId,direction,isPercent,beforeAvg,afterAvg,beforeCount,afterCount};
    const evidence=label+' around '+event.date+' coaching: '+formatMetricValue(label,beforeAvg)+' across '+beforeCount+' prior periods, '+formatMetricValue(label,afterAvg)+' across '+afterCount+' later periods.';
    obs.evidence.push(evidence);
    obs.ruleEvidence[0].sourceEvidence.push(evidence);
  }
  function legacyNames() {
    return (legacyConcernHistoryNameSummary().names || []).map(item=>({
      repId:repKey(item.name),repName:item.name,count:item.count,label:'Earlier appearances · dates and behaviors unknown'
    }));
  }
  async function legacyHistory(settings = {}) {
    await ensureDatedConcernHistory();
    const byId=new Map(state.rules.map(rule=>[rule.id,descriptor(reviewRule(rule),settings)]));
    const observations=[];
    for (const row of state.history || []) {
      if (!row.repKey || !row.ruleId || !row.reportDate) continue;
      const d=byId.get(row.ruleId);
      observations.push({week:row.reportDate,repId:row.repKey,repName:row.repName,coach:row.coach,team:row.team,
        behaviorId:d?.behaviorId || normalized(row.ruleTitle) || row.ruleId,behavior:d?.name || row.ruleTitle || row.ruleId,
        category:row.category || d?.category,ruleId:row.ruleId,ruleVersion:'Historical version unknown',source:'Dated concern history',legacy:true,priorFlag:true,
        ...gap('Dated rule match. Original result and sample unavailable.'),historyAvailable:false,dueDate:null});
    }
    return {observations,legacyAppearances:legacyNames()};
  }
  async function evaluate({week=context().week,settings={}}={}) {
    const startRevision=revision, end=parseDate(week);
    let lastYield=Date.now();
    async function checkpoint(){
      if(Date.now()-lastYield>=12){await allStarBridgeYield();lastYield=Date.now();}
      if(revision!==startRevision)throw Error('Sources changed. Generate the report again.');
    }
    if (!end) throw Error('Choose a valid reporting week.');
    await refreshReportHistory();
    end.setHours(23,59,59,999);
    const observations=[],exclusions=[],readiness=[],people=new Map(),selected=[];
    const rosterIndex=state.individualRosterRows?.length ? QualtricsIndividualMessages.buildRosterIndex(state.individualRosterRows) : null;
    for (const base of knownRepUniverse().values()) people.set(base.repKey,{repId:base.repKey,repName:base.repName,coach:base.coach,team:base.team});
    const tracked=Array.isArray(settings.trackedRuleIds) ? new Set(settings.trackedRuleIds) : null;
    const reportFiles=reportFilesByRule();
    for (const saved of state.rules) {
      if(tracked&&!tracked.has(saved.id))continue;
      await checkpoint();
      const rule=reviewRule(saved);
      const files=reportFiles.get(rule.id)||[];
      if (tracked ? !tracked.has(rule.id) : !(files.length || state.selectedOtherRuleIds.has(rule.id))) continue;
      const d=descriptor(rule,settings);
      const advanced=rule.plan?.enabled&&QScore.active(rule);
      if(advanced){
        const target=QScore.targetFor(rule.plan),m=rule.plan.metrics.find(m=>m.id===target.id);
        Object.assign(d,{goal:target.goal,valueHeader:m?.name||'Rule match',direction:target.direction,percentage:!!m?.pct||m?.op==='rate'});
      }
      d.secondary=advanced?[]:secondaryCriteria(rule,d);
      d.measureLabel=isStatRule(rule) ? metricLabel(rule.statRule.metric,rule.statRule.customHeader)
        : isStatCountRule(rule) ? rule.statCount.label : isHeaderCountRule(rule) ? rule.countRule?.label : d.valueHeader;
      const inputs={rule,d,files,policy:coachingPolicy(rule),selection:selectionCriteria(rule),period:urgencyCoachingPeriod(rule,end,currentCoachLookbackWeeks()),
        ruleVersion:rule.updatedAt || rule.createdAt || QualtricsWorkflow.fingerprint([rule])};
      if(advanced){
        inputs.problem=QScore.issue(rule.plan,files);
        inputs.planIndex=await QScore.index(files,[rule],checkpoint);
        inputs.selection=[QScore.description(rule.plan)];
        for(const [key,person] of inputs.planIndex.people){
          const info=state.teamMap.get(key)||{},coach=info.coach||canonicalCoachName(rowVal(person.raw,['Coach','Manager','Supervisor']))||'Unassigned';
          if(!people.has(key))people.set(key,{repId:key,repName:person.name,coach,team:info.team||coach});
        }
      }else if (!isCoreDataRule(rule)) inputs.rows=await dashboardRows(rule,files,people,exclusions,rosterIndex,checkpoint);
      else if (isStatCountRule(rule)) inputs.counts=countTable(rule,end);
      else if (isCoachingCorrectiveRule(rule)) {
        inputs.corrective=new Map(buildCoachingCorrectiveRecords(rule,end).map(row=>[row.repKey,row]));
      }
      selected.push(inputs);
    }
    if (!selected.length) readiness.push('Choose tracked rules or load a workbook matched to a saved rule.');
    if (!people.size) readiness.push('No representative identities available from the selected sources.');
    const historyAvailable=executiveHistoryCoachingAvailable() &&
      (!state.coachingRows.length || state.coachingRows.some(row=>row.date instanceof Date && Number.isFinite(row.date.getTime())));
    if (!historyAvailable) readiness.push('Coaching history unavailable');
    if (exclusions.length) readiness.push(exclusions.length+' source rows with unverified representative identities.');
    for (const [id,person] of people) if (!hireDatePassesReportFilter(id)) {
      people.delete(id); exclusions.push({...person,reason:'Excluded by the active hire date filter.'});
    }
    const links=identityLinks(people);
    const canonical=id=>links.has(id) ? links.get(id) : id;
    const active=await measuredActivity(end,canonical,checkpoint);
    if (active) for (const [id,person] of people) if (!active.has(canonical(id))) {
      people.delete(id); exclusions.push({...person,reason:'No dated Weekly Stats row with a measured statistic in the selected window.'});
    }
    for (const {rule,d,files,rows,counts,corrective,ruleVersion,planIndex,problem} of selected) {
      const source=files.map(fileLabel).join(', ') || (isCoreDataRule(rule) ? ruleDataSource(rule) : rule.baseName || rule.title);
      for (const person of people.values()) {
        let evidence;
        if(planIndex){
          if(problem||week!==context().week)evidence=gap(problem||'Different reporting week');
          else{
            const x=QScore.evaluate(rule,planIndex,canonical(person.repId),end);
            evidence=x.missing?gap('A required measure is unavailable. '+x.audit.join(' · ')):
              {measured:true,savedRuleMatched:x.pass,below:x.pass,result:x.value,denominator:1,sampleLabel:'joined representative',displayValue:x.displayValue,evidence:x.audit,order:QScore.ordering(rule,x)};
          }
        }else if (rule.reviewStat) evidence=individualStatResult(person,rule,d,end);
        else if (rows) {
          const items=rows.get(person.repId) || [];
          evidence=!files.length ? gap('Matching workbook or sheet was not loaded for “'+rule.title+'”.')
            : week!==context().week ? gap('Uploaded dashboard belongs to reporting week '+context().week+'.')
            : items.some(item=>item.identityGap) ? gap('Representative identity could not be verified in the matching report.')
            : dashboardObservation(rule,d,items);
        } else if (isStatRule(rule)) evidence=statObservation(person,rule,d,end);
        else if (counts) evidence=scoreCount(rule,d,counts,person.repId);
        else {
          const cfg=rule.coachingCorrective, hit=corrective.get(person.repId);
          if (!historyAvailable || (cfg.requireChecklist && !sourceLoaded('checklist')) || (cfg.buildUp?.enabled && !sourceLoaded(cfg.buildUp.metric==='callQuality'?'qa':'weeklyStats'))) evidence=gap('Required documented coaching, checklist or performance source unavailable.');
          else if (!hit) evidence=gap('No qualifying dated coaching and checklist evidence for this saved rule.');
          else evidence={measured:true,below:true,result:hit.coachings.length,denominator:hit.coachings.length,sampleLabel:'coaching records',displayValue:hit.ratioLabel,evidence:[hit.matchedValues]};
        }
        if (evidence.measured && (!finite(evidence.denominator) || evidence.denominator<d.minSample)) {
          evidence=gap('Eligible sample '+(evidence.denominator??'unknown')+' is below the configured minimum of '+d.minSample+'.',evidence);
        }
        observations.push({...person,week,behaviorId:d.behaviorId,behavior:d.name,category:d.category,ruleId:rule.id,
          ruleVersion,goal:d.goal,direction:d.direction,minSample:d.minSample,
          historyAvailable,source,unit:d.percentage || (evidence.numerator!=null && !d.valueHeader) ? '%' : 'number',...evidence});
        if (observations.length%400===0) {
          await allStarBridgeYield();
          if (revision!==startRevision) throw Error('Source data changed during review. Refresh the reporting week.');
        }
      }
    }
    const unresolvedNames=new Set(), checklistNames=new Set();
    const contexts=new Map(selected.map(({rule})=>[rule.id,correctiveContextConfigForRule(rule)]));
    const needCorrectives=[...contexts.values()].some(c=>c.enabled&&text(c.phrase));
    const usesChecklist=needCorrectives||selected.some(item=>item.policy.checklist.length);
    const identify=coachingIdentity(people,canonical,unresolvedNames,end,state.coachingRows);
    const identifyChecklist=usesChecklist ? coachingIdentity(people,canonical,checklistNames,end,state.checklistRows) : null;
    const shared=new Set([...unresolvedNames,...checklistNames]);
    if (shared.size) readiness.push('Records for '+shared.size+' shared names need an employee ID to verify the representative.');
    const undated=(kind,join)=>new Set((state.masterRows?.[kind] || []).filter(r=>!ymd(r.date)).map(r=>join(coachingRecord(r))));
    const undatedIds=undated('coaching',identify);
    const undatedIncidents=usesChecklist ? undated('checklist',identifyChecklist) : new Set();
    const {events,checked,coachingSource}=await coachingEvents(selected,end,people,
      (row,kind)=>kind==='checklist'?identifyChecklist(row):identify(row),checkpoint);
    const correctives=new Map();
    if(needCorrectives)for(const row of state.checklistRows){
      const id=identifyChecklist(coachingRecord(row));
      if(!id||!people.has(id))continue;
      if(!correctives.has(id))correctives.set(id,[]);
      correctives.get(id).push(row);
    }
    const byRule=new Map(selected.map(input=>[input.rule.id,input]));
    for (const obs of observations) {
      const {rule,d,policy,selection,period,rows}=byRule.get(obs.ruleId);
      const items=rows?.get(obs.repId);
      const repId=canonical(obs.repId);
      if (!repId) Object.assign(obs,gap('Multiple employee identities share this name. Verify the representative ID.'));
      else if (repId!==obs.repId) {
        const assigned=people.get(repId);
        if (assigned?.coach && assigned.coach!=='Unassigned') obs.coach=assigned.coach;
        if (assigned?.team && assigned.team!=='Unassigned') obs.team=assigned.team;
        obs.repId=repId;
      }
      const key=repKey(obs.repName);
      const ambiguous=policy.checkCoaching && unresolvedNames.has(key) || policy.checklist.length && checklistNames.has(key);
      const missingDate=policy.checkCoaching && undatedIds.has(obs.repId) || policy.checklist.length && undatedIncidents.has(obs.repId);
      const missingSource=policy.checkCoaching && !historyAvailable || policy.checklist.length && !sourceLoaded('checklist');
      obs.historyAvailable=!(ambiguous || missingDate || missingSource);
      if (!obs.measured) {obs.savedRuleMatched=null; obs.below=false;}
      const pulled=obs.measured ? (obs.savedRuleMatched ?? obs.below) : null;
      const counts=checked.get(obs.repId)?.get(period.start.getTime());
      const recentRecords=(policy.checkCoaching ? counts?.coaching || 0 : 0)+(policy.checklist.length ? counts?.checklist || 0 : 0);
      const checkIssue=ambiguous?'Shared name needs an employee ID.':missingDate?'A record is missing its event date.':
        missingSource?'A required source is unavailable.':!policy.canVerify?'No matching terms configured.':
        !recentRecords?'No dated records linked to this rep in the window.':'';
      // Preserve each rule's own measure before the model groups shared behaviors.
      // A measured pass is needed for recovery. Never treat a missing week as zero.
      obs.ruleEvidence=[{...(rule.plan?{order:obs.order||QScore.ordering(rule)}:{}),ruleId:obs.ruleId,ruleName:rule.title || obs.behavior,ruleVersion:obs.ruleVersion,pulled,recentRecords,checkIssue,
        hireDate:ymd((hireDateForRep(obs.repId)||(canonical(key)===obs.repId&&hireDateForRep(key)))?.date),
        ...(!checklistNames.has(key)?correctiveEvidence(correctives.get(obs.repId),contexts.get(rule.id),end):{}),
        scoreDescriptor:text(rule.scoreDescriptor),valueHeader:d.measureLabel,measured:obs.measured,result:obs.measured && finite(obs.result) ? obs.result : null,
        conditionResults:obs.measured ? secondaryMeasures(d.secondary,items) : [],
        goal:obs.goal,direction:obs.direction,unit:obs.unit,displayValue:obs.displayValue,
        numerator:obs.measured ? obs.numerator ?? null : null,denominator:obs.denominator ?? null,
        sampleLabel:obs.sampleLabel,minSample:obs.minSample,
        requirements:policy.requirements,criteria:selection,sourceEvidence:[...(obs.evidence||[]),...(obs.gap?[obs.gap]:[])],
        canVerify:policy.canVerify,coachingVerifiable:policy.checkCoaching,historyAvailable:obs.historyAvailable,source:obs.source,
        lookbackStart:ymd(period.start),lookbackDays:period.lookbackWeeks*7}];
    }
    const latestMatch=new Map();
    for (const event of events) for (const match of event.ruleMatches) {
      if (!match.topicVerified || event.recordKind==='checklist') continue;
      const key=JSON.stringify([event.repId,match.ruleId]);
      if (!latestMatch.has(key) || latestMatch.get(key).date<event.date) latestMatch.set(key,event);
    }
    const impactMetrics=new Map(selected.map(({rule})=>[rule.id,trendMetric(rule)]));
    for (const obs of observations) {
      const event=latestMatch.get(JSON.stringify([obs.repId,obs.ruleId])), metric=impactMetrics.get(obs.ruleId);
      if (!metric || !obs.measured) continue;
      obs.coachingMetric=metricLabel(metric.metric,metric.customHeader);
      if (event) addCoachingTrend(obs,event,metric,byRule.get(obs.ruleId).rule,end,links);
    }
    const roster=[...people.values()].filter(person=>!links.get(person.repId));
    await ensureDatedConcernHistory();
    await checkpoint();
    const ruleGuidance=Object.fromEntries(selected.filter(({rule})=>rule.guidance?.enabled!==false && text(rule.guidance?.html))
      .map(({rule})=>[rule.id,{title:rule.guidance.title,html:rule.guidance.html}]));
    return {observations,events,roster,readiness,exclusions,coachingSource,ruleGuidance,priorConcerns:state.history,scoreRows:reportHistoryRows(),
      legacyAppearances:state.concernHistoryLoad?.names?.length ? legacyNames() : []};
  }
  async function historyChanged(){
    await refreshReportHistory(true);
    await state.renderHistoryBrowser?.();
  }
  root.WeeklyReviewAdapter={historyChanged,rules,reportFilesByRule,evaluate,context,legacyHistory,invalidate,setReportingWeek,identityLinks};
})(window);
