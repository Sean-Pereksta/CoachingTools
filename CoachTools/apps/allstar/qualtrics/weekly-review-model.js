/* Shared, as-of-date counting for the Weekly Review, archive, and both email editions. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.WeeklyReviewModel = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const DAY = 86400000;
  const actions = ['Act today', 'Coach this week', 'Check data', 'Monitor', 'Recognize progress'];
  const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const value = x => x == null ? '' : String(x).trim();
  function number(x) {
    if (x == null || typeof x === 'boolean' || typeof x === 'string' && !x.trim()) return null;
    const n = Number(x);
    return Number.isFinite(n) ? n : null;
  }
  function day(input) {
    if (!input) return '';
    if (input instanceof Date) return Number.isFinite(+input) ? input.toISOString().slice(0, 10) : '';
    const date = String(input).match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/);
    if (!date) return '';
    const time = Date.parse(date[1] + 'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date[1] ? date[1] : '';
  }
  const offset = (date, n) => new Date(Date.parse(date) + DAY * n).toISOString().slice(0, 10);
  const days = (first, last) => Math.round((Date.parse(last) - Date.parse(first)) / DAY);
  const weekOf = (date, week) => offset(week, 7 * Math.ceil(days(week, date) / 7));
  const key = (...fields) => JSON.stringify(fields);
  function get(map, id, create) {
    if (!map.has(id)) map.set(id, create());
    return map.get(id);
  }
  function lowerIsBetter(direction) {
    return /^(lower|lower is better|lower-is-better|lowerIsBetter|low|down|at most|atMost|less|<=|<|decrease)$/i.test(value(direction));
  }
  function policy(settings, team, id) {
    const teamRules = settings.teams?.[team] || {};
    return {...settings, ...teamRules, ...settings.behaviors?.[id], ...teamRules.behaviors?.[id]};
  }
  const strings = xs => Array.isArray(xs) ? [...new Set(xs.map(value).filter(Boolean))] : [];
  const isPercentage = unit => ['%', 'percent', 'percentage'].includes(value(unit).toLowerCase());
  // Validate each saved rule before merging duplicate behavior observations. A
  // disqualified alias must never borrow a sibling's measured sample or score.
  function eligibleEvidence(obs, entry) {
    if (!obs.measured || entry.gap || entry.measured === false) return false;
    const own = !obs.ruleId || value(entry.ruleId) === value(obs.ruleId) ? obs : {};
    const sample = number(Object.hasOwn(entry,'denominator') ? entry.denominator : own.denominator);
    const min = Math.max(1, number(entry.minSample ?? obs.minSample) ?? 1);
    if (sample == null || sample < min) return false;
    const numerator = number(entry.numerator ?? own.numerator);
    if (numerator != null && numerator < 0) return false;
    if (isPercentage(entry.unit || obs.unit)) {
      if (numerator != null && numerator > sample) return false;
      if (numerator == null && number(entry.result ?? own.result) == null) return false;
    }
    return true;
  }
  function eligiblePull(raw, entry) {
    if (!raw || entry?.pulled !== true) return false;
    const obs = normalize(raw,{});
    return !!obs && eligibleEvidence(obs,entry);
  }
  function savedRuleEvidence(obs) {
    let input = obs.ruleEvidence;
    if (!Array.isArray(input) || !input.length) {
      // Older dated concern imports prove which rule pulled. They do not record
      // its exact topic criteria. A below-goal result alone does not prove a pull.
      if (!obs.ruleId) return [];
      input = [{ruleId:obs.ruleId,ruleName:obs.ruleName || obs.ruleTitle,
        pulled:obs.priorFlag === true ? true : typeof obs.pulled === 'boolean' ? obs.pulled : null,detailsAvailable:false}];
    }
    const result = [];
    for (const entry of input) {
      const id = value(entry?.ruleId);
      if (!id) continue;
      // A restored canonical observation contains one behavior score and several
      // independent rule scores. Never borrow the primary rule's score for an alias.
      const own = id === value(obs.ruleId) || !obs.ruleId ? obs : {};
      const valid = eligibleEvidence(obs,entry);
      result.push({...entry, ruleId:id, ruleName:value(entry.ruleName || own.ruleName || own.ruleTitle) || id,
        ruleVersion:value(entry.ruleVersion ?? own.ruleVersion), pulled:valid && typeof entry.pulled === 'boolean' ? entry.pulled : null,
        goal:number(entry.goal ?? own.goal), direction:value(entry.direction ?? own.direction),
        sampleLabel:value(entry.sampleLabel ?? own.sampleLabel), minSample:number(entry.minSample ?? own.minSample),
        coachingTrend:valid ? entry.coachingTrend ?? own.coachingTrend : null,
        requirements:strings(entry.requirements), criteria:strings(entry.criteria),
        detailsAvailable:entry.detailsAvailable ?? (Array.isArray(entry.requirements) && Array.isArray(entry.criteria)),
        source:value(entry.source ?? own.source), sourceEvidence:strings(entry.sourceEvidence ?? own.evidence),
        displayValue:value(entry.displayValue ?? own.displayValue),
        result:number(entry.result ?? own.result), numerator:number(entry.numerator ?? own.numerator),
        denominator:number(entry.denominator ?? own.denominator), unit:value(entry.unit ?? own.unit),
        historyAvailable:entry.historyAvailable ?? own.historyAvailable, firstFlagDate:day(entry.firstFlagDate ?? own.firstFlagDate)});
    }
    return result;
  }
  function mergeRuleEvidence(first, second) {
    const byRule = new Map();
    for (const row of [...first, ...second]) {
      const prior = byRule.get(row.ruleId);
      // Reruns repeat evidence for the same saved rule. Within a selected
      // revision a positive source match suffices to include that person once.
      if (!prior || row.pulled != null && prior.pulled == null || row.pulled === true && prior.pulled !== true ||
          row.pulled === prior.pulled && row.detailsAvailable && !prior.detailsAvailable) byRule.set(row.ruleId,row);
    }
    return Array.from(byRule.values()).sort((a,b) => compare(a.ruleId,b.ruleId));
  }
  function pulledRules(obs, flags) {
    for (const row of obs.ruleEvidence || []) {
      if (row.pulled === false) flags.delete(row.ruleId);
      if (row.pulled !== true) continue;
      const previous = flags.get(row.ruleId);
      if (!previous || previous.version !== row.ruleVersion) {
        flags.set(row.ruleId,{first:row.firstFlagDate || obs.week,version:row.ruleVersion});
      }
    }
  }
  function ruleDetail(row, obs, person, need, first, events, unknownEvents) {
    const matchedEvidence = [], seen = new Set();
    let priorMatchedEvidence = [];
    const lookbackDays = number(row.lookbackDays);
    const lookbackStart = day(row.lookbackStart) || (lookbackDays != null && lookbackDays >= 0 ? offset(obs.week,-Math.floor(lookbackDays)) : '');
    let uncertain = unknownEvents.some(e => e.date >= first);
    let recentUncertain = unknownEvents.some(e => e.date >= (lookbackStart || first));
    let recentMatchedDate = '';
    for (const event of events) {
      if (event.type !== 'coaching') continue;
      const prior = event.date < first;
      if (prior ? !lookbackStart || event.date < lookbackStart : event.needId && event.needId !== need?.id) continue;
      // A dated entry from the rep's history identifies a behavior. Only
      // infer a rule if there is just one possibility. Never credit all aliases.
      let matches = event.ruleMatches;
      if (!matches && event.topicVerified === true && event.behaviorId === obs.behaviorId &&
          event.needId && event.needId === need?.id && obs.ruleEvidence?.length === 1) {
        matches = [{ruleId:row.ruleId, topicVerified:true, reason:'Recorded for this behavior in Weekly Report.'}];
      }
      if (!Array.isArray(matches)) {
        if (!prior) uncertain = true;
        if (event.date >= (lookbackStart || first)) recentUncertain = true;
        continue;
      }
      for (const match of matches) {
        if (value(match.ruleId) !== row.ruleId || match.ruleVersion && row.ruleVersion && value(match.ruleVersion) !== row.ruleVersion) continue;
        if (match.topicVerified !== true) {
          if (!prior) uncertain = true;
          if (event.date >= (lookbackStart || first)) recentUncertain = true;
          continue;
        }
        if (event.date >= (lookbackStart || first)) recentMatchedDate = event.date;
        const hit = {date:event.date, matchedTerms:strings(match.matchedTerms),reason:value(match.reason),source:value(match.source || event.source)};
        const identity = key(event.id || '',hit.date,hit.matchedTerms,hit.reason,hit.source);
        if (seen.has(identity)) continue;
        seen.add(identity);
        if (prior) {
          // Events are chronological. Preserve multiple records from the latest prior day.
          if (priorMatchedEvidence[0]?.date !== hit.date) priorMatchedEvidence = [];
          priorMatchedEvidence.push(hit);
        } else matchedEvidence.push(hit);
      }
    }
    // A conversation earlier in the lookback counts as recent support without
    // backdating the first coaching due for a newly opened need.
    const coverage = (matched, unsure) => matched ? 'Verified coaching' :
      !row.detailsAvailable ? 'Rule details unavailable' :
      row.historyAvailable !== true ? 'Coaching history unavailable' :
      row.canVerify !== true || unsure ? 'Topic unverified' : 'No matching coaching';
    const status = coverage(matchedEvidence.length,uncertain);
    const recentStatus = coverage(recentMatchedDate,recentUncertain);
    return {...row, ...person, category:obs.category, behavior:obs.behavior, behaviorId:obs.behaviorId,week:obs.week,
      recentMatchedDate,recentStatus,
      status,matchedDate:matchedEvidence[0]?.date || '',matchedEvidence,priorMatchedDate:priorMatchedEvidence[0]?.date || '',
      priorMatchedEvidence,lookbackStart,firstFlagDate:first,dueDate:need?.dueDate || ''};
  }
  function normalize(raw, settings) {
    const week = day(raw.week);
    const repName = value(raw.repName || raw.repId) || 'Unknown representative';
    const repId = value(raw.repId) || 'unmatched:' + key(repName, raw.team, raw.source);
    const behaviorId = value(raw.behaviorId || raw.ruleId);
    if (!week || !behaviorId) return null;
    const rules = policy(settings, raw.team, behaviorId);
    const numerator = number(raw.numerator), denominator = number(raw.denominator);
    const goal = number(raw.goal ?? rules.goal);
    const minSample = Math.max(1, number(raw.minSample ?? rules.minSample) ?? 1);
    const unit = value(raw.unit) || '%';
    const isRate = isPercentage(unit);
    const result = number(raw.result) ?? (numerator != null && denominator > 0 ? (isRate ? numerator / denominator * 100 : numerator) : null);
    const direction = value(raw.direction ?? rules.direction) || 'higher';
    let gap = value(raw.gap);
    if (!gap && !raw.repId) gap = 'Representative identity could not be matched.';
    if (!gap && denominator === 0) gap = 'No eligible ' + (value(raw.sampleLabel) || 'opportunities') + '.';
    if (!gap && denominator == null) gap = 'Eligible sample unavailable.';
    if (!gap && (denominator < 0 || numerator != null && (numerator < 0 || isRate && numerator > denominator))) gap = 'Invalid eligible sample or numerator.';
    if (!gap && denominator < minSample) gap = denominator + ' eligible; ' + minSample + ' required.';
    if (!gap && raw.measured === false) gap = 'Rule evidence unavailable.';
    if (!gap && isRate && result == null) gap = 'Rate unavailable.';
    if (!gap && (result == null || goal == null) && typeof raw.below !== 'boolean') gap = 'Rule result or goal unavailable.';
    const below = !gap && (typeof raw.below === 'boolean' ? raw.below : lowerIsBetter(direction) ? result > goal : result < goal);
    return {...raw, week, repId, repName, behaviorId, behavior:value(raw.behavior) || behaviorId,
      category:value(raw.category ?? rules.category) || 'Uncategorized', team:value(raw.team),
      coach:value(raw.coach) || 'Unassigned', direction, goal, result, numerator, denominator,
      unit, minSample, gap, measured:!gap, below};
  }
  function stableEvidenceOrder(a, b) {
    return Number(b.measured) - Number(a.measured) || Number(!!b.primaryRule) - Number(!!a.primaryRule)
      || (number(a.rulePriority) ?? Infinity) - (number(b.rulePriority) ?? Infinity)
      || compare(value(a.ruleId), value(b.ruleId)) || compare(value(a.source), value(b.source))
      || compare(value(a.ruleVersion), value(b.ruleVersion)) || compare(value(a.result), value(b.result))
      || compare(value(a.denominator), value(b.denominator)) || compare(value(a.gap), value(b.gap));
  }
  function newNeed(obs, rules) {
    const first = day(obs.firstFlagDate) || obs.week;
    const explicit = Object.hasOwn(obs, 'dueDate') && obs.dueDate !== undefined;
    const timing = obs.dueDays !== undefined ? number(obs.dueDays) : Object.hasOwn(rules, 'dueDays') ? number(rules.dueDays) : 7;
    const due = obs.timingUnknown ? '' : explicit ? day(obs.dueDate) : timing != null && timing >= 0 ? offset(first, Math.floor(timing)) : '';
    return {id:key(obs.repId,obs.behaviorId,obs.week), repId:obs.repId, repName:obs.repName,
      behaviorId:obs.behaviorId, behavior:obs.behavior, category:obs.category, firstWeek:obs.week,
      firstFlagDate:first, dueDate:due, historicalCoach:obs.coach, historicalTeam:obs.team,
      dueCoach:obs.dueCoach || obs.coach, dueTeam:obs.dueTeam || obs.team, coach:obs.coach, team:obs.team,
      owner:value(obs.owner) || obs.coach, practice:value(obs.practice), nextCheck:day(obs.nextCheck),
      coachedDate:'', followupDate:'', coaching:null, followup:null, measuredMisses:0, missesSinceCoaching:0,
      checkDays:obs.checkDays !== undefined ? obs.checkDays : rules.checkDays, status:'open', daysOverdue:0, warning:''};
  }
  function applyPlan(need, entry) {
    if (entry.owner) need.owner = value(entry.owner);
    if (entry.practice) need.practice = value(entry.practice);
    if (entry.nextCheck) need.nextCheck = day(entry.nextCheck);
  }
  function useEvent(need, event, rules) {
    if (!need || event.date < need.firstFlagDate || event.needId && event.needId !== need.id || event.topicVerified !== true) return;
    if (event.type === 'coaching') {
      if (!need.coachedDate) {
        need.coachedDate = event.date;
        need.coaching = event;
      }
      const setting = event.checkDays !== undefined ? event.checkDays : need.checkDays !== undefined ? need.checkDays : rules.checkDays;
      const wait = setting === undefined ? 7 : number(setting);
      if (!event.nextCheck && wait != null && wait >= 0) need.nextCheck = offset(event.date, Math.floor(wait));
      applyPlan(need, event);
    } else if (event.type === 'followup' && need.coachedDate) {
      need.followupDate = event.date;
      need.followup = event;
      need.nextCheck = day(event.nextCheck);
      applyPlan(need, event);
    }
  }
  function checkThreshold(observation, threshold) {
    const limit = number(threshold);
    return limit != null && observation.measured && observation.below && observation.result != null &&
      (lowerIsBetter(observation.direction) ? observation.result >= limit : observation.result <= limit);
  }
  function makeCell(obs, previous, latestMeasured, need, streak, rules, cutoff) {
    const dueDate = need?.dueDate || '', nextCheck = need?.nextCheck || day(obs.nextCheck);
    const signals = [];
    const corrective = obs.measured && obs.below && streak >= Math.max(1, number(obs.repeatThreshold ?? rules.repeatThreshold) ?? 2);
    if (corrective) signals.push('Corrective concern');
    const coachingGap = obs.measured && !!need && need.status === 'open' && need.daysOverdue > 0;
    if (coachingGap) signals.push('Coaching gap');
    const change = obs.measured && previous?.result != null && obs.result != null && previous.unit === obs.unit ? obs.result - previous.result : null;
    const improved = change != null && (lowerIsBetter(obs.direction) ? change < 0 : change > 0);
    const materialChange = change != null && Math.abs(change) > 0 && Math.abs(change) >= (number(obs.materialChange ?? rules.materialChange) ?? 5);
    const recognized = obs.measured && (!obs.below || improved && materialChange);
    let action, reason;
    const critical = checkThreshold(obs, obs.critical ?? rules.critical);
    if (coachingGap) {
      action = 'Act today';
      reason = 'First flagged ' + need.firstWeek + '. First coaching due ' + dueDate + ' · ' + need.daysOverdue + ' days overdue.';
    } else if (critical) {
      action = 'Act today';
      reason = 'The result crossed the critical threshold. Review the source evidence today.';
    } else if (!obs.measured || need?.warning) {
      action = 'Check data';
      reason = [obs.gap, need?.warning].filter(Boolean).join(' ');
    } else if (need?.status === 'open') {
      action = dueDate === cutoff ? 'Act today' : 'Coach this week';
      reason = 'First coaching due ' + dueDate + '. Review ' + obs.behavior + ' with ' + obs.repName + '.';
    } else if (obs.below && need?.coachedDate && nextCheck && nextCheck <= cutoff) {
      if (obs.week >= nextCheck) {
        action = 'Act today';
        reason = 'Follow-up due ' + nextCheck + '. The measured result still misses goal after coaching on ' + need.coachedDate + '.';
      } else {
        action = 'Check data';
        reason = 'Follow-up due ' + nextCheck + '. No eligible result since that check became due.';
      }
    } else if (obs.below && need?.coachedDate && !nextCheck) {
      action = 'Act today';
      reason = 'The behavior still misses goal. Agree on the next practice and check date.';
    } else if (obs.below && need?.coachedDate && nextCheck > cutoff && materialChange && !improved && obs.week > need.coachedDate) {
      action = 'Act today';
      reason = 'The result worsened materially after coaching on ' + need.coachedDate + '. Bring forward the check scheduled for ' + nextCheck + '.';
    } else if (nextCheck > cutoff && obs.below) {
      action = 'Monitor';
      reason = 'Check again ' + nextCheck + '. Review sooner if the result worsens materially or crosses the critical threshold.';
    } else {
      action = 'Recognize progress';
      reason = improved ? 'Improved since the previous measured week.' : previous && !previous.below ? 'Sustained the goal.' : 'Reached the goal.';
    }
    if (corrective) {
      const since = need?.missesSinceCoaching ? ', including ' + need.missesSinceCoaching + ' since the ' + need.coachedDate + ' coaching' : '';
      reason += ' ' + obs.behavior + ' missed goal in ' + streak + ' successive measured weeks' + since + '.';
    }
    return {...obs, action, reason, signals, previous, change, improved, materialChange, recognized, dueDate, nextCheck,
      need, critical, streak, unresolved:obs.measured && !!latestMeasured?.below, warning:need?.warning || ''};
  }
  function isInScope(coach, team, scope) {
    return (!scope.allowedCoaches || scope.allowedCoaches.includes(coach)) && (!scope.coach || scope.coach === coach) && (!scope.team || scope.team === team);
  }
  const emptyCounts = () => ({due:0, onTime:0, late:0, open:0, unverified:0, timingUnknown:0, coached:0, rate:null});
  function addNeed(counts, need) {
    counts.due++;
    counts[need.status]++;
  }
  function finishCounts(counts) {
    counts.coached = counts.onTime + counts.late;
    counts.scorableDue = counts.due - counts.unverified;
    counts.completionRate = percentage(counts.coached, counts.scorableDue);
    counts.rate = counts.due && !counts.unverified ? Math.round(100 * counts.onTime / counts.due) : null;
    return counts;
  }
  function compareCells(a, b) {
    return actions.indexOf(a.action) - actions.indexOf(b.action) ||
      (b.need?.daysOverdue || 0) - (a.need?.daysOverdue || 0) || Number(!!b.critical) - Number(!!a.critical)
      || b.streak - a.streak || Number(!!b.materialChange) - Number(!!a.materialChange) || compare(a.behavior, b.behavior);
  }
  // One observation per person and behavior already survived alias resolution.
  // Use the latest verified conversation and no more than three measured weeks
  // either side, excluding the week of coaching. Match trendAroundCoaching's
  // 84-day window. Missing values never count as zero; declines stay negative.
  function improvementPair(current, history, events, person, selectedRules) {
    if (!current.measured || current.historyAvailable === false || !events.length) return null;
    const selected = id => !Array.isArray(selectedRules) || selectedRules.includes(id);
    const entries = (current.ruleEvidence || []).filter(r => r.pulled != null && selected(r.ruleId));
    const primary = value(current.ruleId);
    function matches(e, id = '') {
      // Behavior-level manual assignments may not specify a rule. When the
      // event does specify rules, require a verified match of the same version.
      if (!e.ruleMatches?.length) return true;
      return e.ruleMatches.some(m => {
        if (m.topicVerified !== true || (id && m.ruleId !== id) || !selected(m.ruleId)) return false;
        const entry = entries.find(r => r.ruleId === m.ruleId);
        if (!entry && (entries.length || primary && primary !== m.ruleId)) return false;
        const version = entry?.ruleVersion || value(current.ruleVersion);
        return !m.ruleVersion || !version || version === value(m.ruleVersion);
      });
    }
    const event = events.findLast(e => e.type === 'coaching' && e.topicVerified === true && e.date <= current.week && matches(e));
    if (!event || event.date === current.week || days(event.date,current.week) > 84) return null;
    // The adapter uses the linked KPI's actual period boundaries. A Sunday
    // after a Saturday coaching can belong to a new source period already.
    const trend = [current.coachingTrend,...entries.map(r => r.coachingTrend)]
      .find(t => t && day(t.date) === event.date && matches(event,value(t.ruleId) || primary) &&
        (!t.ruleId || selected(t.ruleId) && (t.ruleId === primary || entries.some(r => r.ruleId === t.ruleId))));
    let beforeAvg, afterAvg, beforeCount, afterCount, label, direction, unit, ruleId, source;
    if (trend) {
      beforeAvg = number(trend.beforeAvg); afterAvg = number(trend.afterAvg);
      beforeCount = number(trend.beforeCount); afterCount = number(trend.afterCount);
      if (beforeAvg == null || afterAvg == null || !(beforeCount > 0 && afterCount > 0)) return null;
      label = value(trend.label) || current.behavior;
      direction = value(trend.direction) || current.direction;
      unit = trend.isPercent ? 'pp' : 'number';
      if (trend.isPercent) { beforeAvg *= 100; afterAvg *= 100; }
      ruleId = value(trend.ruleId) || primary;
      source = 'Linked statistic';
    } else {
      // Without a linked statistic, compare only like-for-like archived
      // behavior scores. Never mix a missing linked KPI with a dashboard rate.
      if (current.coachingMetric || current.result == null || (primary && (!selected(primary) || !matches(event,primary)))) return null;
      const sameMetric = o => o.measured && o.result != null && !o.coachingMetric &&
        value(o.ruleId) === primary && value(o.ruleVersion) === value(current.ruleVersion) &&
        o.unit === current.unit && lowerIsBetter(o.direction) === lowerIsBetter(current.direction);
      const before = [], after = [];
      for (const o of history) {
        if (!sameMetric(o)) continue;
        const distance = days(event.date,o.week);
        if (distance < 0 && distance >= -84) before.push(o.result);
        if (distance >= 7 && distance <= 84 && after.length < 3) after.push(o.result);
      }
      if (!before.length || !after.length) return null;
      const mean = rows => rows.reduce((a,b) => a+b,0)/rows.length;
      beforeCount = Math.min(before.length,3); afterCount = after.length;
      beforeAvg = mean(before.slice(-3)); afterAvg = mean(after);
      label = current.behavior; direction = current.direction;
      unit = isPercentage(current.unit) ? 'pp' : 'number';
      ruleId = primary || entries.find(r => matches(event,r.ruleId))?.ruleId || '';
      source = 'Weekly behavior';
    }
    const average = lowerIsBetter(direction) ? beforeAvg-afterAvg : afterAvg-beforeAvg;
    if (!Number.isFinite(average)) return null;
    return {...person,behaviorId:current.behaviorId,behavior:current.behavior,ruleId,date:event.date,
      beforeAvg,afterAvg,beforeCount,afterCount,label,average,unit,count:1,direction,source};
  }
  function summarizeImprovement(pairs) {
    const groups = new Map();
    for (const pair of pairs) {
      const id = pair.unit === 'pp' ? 'pp' : key(pair.unit,pair.label,pair.direction);
      const item = get(groups,id,() => ({label:pair.label,unit:pair.unit,count:0,average:0,beforeAvg:0,afterAvg:0}));
      if (item.label !== pair.label) item.label = 'Percentage measures';
      item.count++;
      for (const field of ['average','beforeAvg','afterAvg']) item[field] += pair[field];
    }
    const result = Array.from(groups.values());
    for (const row of result) for (const field of ['average','beforeAvg','afterAvg']) row[field] /= row.count;
    return result.sort((a,b) => Number(b.unit==='pp')-Number(a.unit==='pp') || b.count-a.count || compare(a.label,b.label));
  }
  function percentage(n, d) {
    return d > 0 ? Math.round(1000 * n / d) / 10 : null;
  }
  // The current report asks about each eligible rep/rule once. Repeated
  // coaching records do not add to this count. Deadline metrics use needs.
  function summarizeRecent(details, queue = []) {
    const people = new Map(), starts = new Set();
    const result = {flags:0,matched:0,scorable:0,unknown:0,rate:null,reps:0,withMatch:0,scorableReps:0,repRate:null,
      full:0,partial:0,none:0,unverified:0,start:''};
    for (const r of details) {
      const rep = get(people,r.repId,()=>({flags:0,matched:0,unknown:0,last:''}));
      rep.flags++;
      if (r.lookbackStart) starts.add(r.lookbackStart);
      if (r.recentStatus === 'Verified coaching') {
        rep.matched++;
        if (r.recentMatchedDate > rep.last) rep.last = r.recentMatchedDate;
      } else if (r.recentStatus !== 'No matching coaching') rep.unknown++;
    }
    if (starts.size === 1) result.start = [...starts][0];
    for (const rep of people.values()) {
      rep.scorable = rep.flags - rep.unknown;
      rep.rate = percentage(rep.matched, rep.scorable);
      // With only matches and unknowns we cannot yet call coverage complete
      // or partial. Known matches still count in both recent totals.
      const category = rep.matched === rep.flags ? 'full' :
        rep.matched && rep.matched < rep.scorable ? 'partial' :
        rep.unknown ? 'unverified' : 'none';
      rep.status = {full:'Fully coached',partial:'Partially coached',none:'No matching coaching',unverified:'Unable to verify'}[category];
      result[category]++;
      result.reps++;
      if (rep.matched) result.withMatch++;
      // One positive match establishes rep coverage even when another flag
      // is uncertain. A negative needs a definite answer for every flag.
      if (rep.matched || !rep.unknown) result.scorableReps++;
      for (const k of ['flags','matched','scorable','unknown']) result[k] += rep[k];
    }
    for (const row of queue) row.recent = people.get(row.repId) || null;
    result.rate = percentage(result.matched, result.scorable);
    result.repRate = percentage(result.withMatch, result.scorableReps);
    return result;
  }
  function summarize(cohort, backlog, uncertain, queue, weeks, threshold, details, lastSavedWeek) {
    const result = emptyCounts(), categories = new Map(), topics = new Map();
    const weekly = new Map(weeks.map(week => [week, {...emptyCounts(), week}]));
    for (const need of cohort) {
      addNeed(result, need);
      addNeed(weekly.get(need.dueWeek), need);
      addNeed(get(categories, need.category, () => ({...emptyCounts(), category:need.category})), need);
      addNeed(get(topics, need.behaviorId, () => ({...emptyCounts(), behavior:need.behavior, behaviorId:need.behaviorId})), need);
    }
    const pairs = [], byBehavior = new Map();
    for (const row of queue) for (const cell of row.cells) {
      if (!cell.improvement) continue;
      pairs.push(cell.improvement);
      get(byBehavior,cell.behaviorId,() => []).push(cell.improvement);
      get(topics,cell.behaviorId,() => ({...emptyCounts(),behavior:cell.behavior,behaviorId:cell.behaviorId}));
    }
    const flagsByBehavior = new Map();
    for (const r of details) {
      get(flagsByBehavior,r.behaviorId,() => []).push(r);
      get(topics,r.behaviorId,() => ({...emptyCounts(),behavior:r.behavior,behaviorId:r.behaviorId}));
    }
    for (const topic of topics.values()) {
      topic.improvement = summarizeImprovement(byBehavior.get(topic.behaviorId) || []);
      topic.recent = summarizeRecent(flagsByBehavior.get(topic.behaviorId) || []);
    }
    const sorted = backlog.slice().sort((a,b) => b.daysOverdue - a.daysOverdue || compare(a.repName,b.repName) || compare(a.behavior,b.behavior));
    const oldestDays = sorted[0]?.daysOverdue || 0;
    const weeklyNeed = {reps:0, needs:0, urgentReps:0};
    for (const row of queue) {
      if (!row.weeklyNeeds) continue;
      weeklyNeed.reps++;
      weeklyNeed.needs += row.weeklyNeeds;
      if (row.cells.some(c=>c.weeklyNeed && c.action==='Act today')) weeklyNeed.urgentReps++;
    }
    const recent = summarizeRecent(details,queue);
    const status = oldestDays >= threshold ? 'Behind' : oldestDays ? 'Needs a check' :
      !lastSavedWeek ? 'First report' : uncertain.length || recent.unknown ? 'Check data' :
      weeklyNeed.reps ? 'Coaching needed' : 'Caught up';
    const sortedGroups = (map, label) => Array.from(map.values(), finishCounts).sort((a,b) => b.due-a.due || compare(a[label],b[label]));
    return {...finishCounts(result), status, oldestDays, overdueNeeds:sorted.length, overdueReps:new Set(sorted.map(n => n.repId)).size,
      olderOpen:sorted.filter(n => n.dueWeek < weeks[0]).length, unknownBacklog:uncertain.length,
      timingUnknown:uncertain.filter(n => n.status === 'timingUnknown').length,
      backlog:sorted, uncertain, queue, weekly:Array.from(weekly.values(),finishCounts),
      recent, weeklyNeed, lastSavedWeek, improvement:summarizeImprovement(pairs),
      categories:sortedGroups(categories,'category'), topics:sortedGroups(topics,'behavior')};
  }
  function build(input) {
    const options = input || {}, settings = options.settings || {}, scope = options.scope || {};
    const observations = options.observations || [], events = options.events || [];
    const week = day(options.week) || observations.reduce((last, o) => day(o.week) > last ? day(o.week) : last, '') || day(new Date());
    const cutoff = day(options.cutoff) || week;
    const weeks = Array.from({length:5}, (_,i) => offset(week,(i - 4) * 7));
    const groups = new Map(), people = new Map(), roster = new Map(), coachNames = new Set(), behaviorCatalog = new Map();
    const historyByCoach = new Map();
    let latestHistory = '';
    function person(id) {
      return get(people, id, () => ({repId:id, latest:null, cells:[], groups:new Map(), uncertainEvents:[]}));
    }
    function group(repId, behaviorId) {
      const p = person(repId);
      const id = key(repId,behaviorId);
      return get(groups,id,() => {
        const result = {repId, behaviorId, weeks:new Map(), ruleIds:new Set(), events:[], needs:[]};
        p.groups.set(behaviorId,result);
        return result;
      });
    }
    for (const r of options.roster || []) {
      if (r.asOf && day(r.asOf) > cutoff) continue;
      const repId = value(r.repId);
      if (repId && (!roster.has(repId) || value(roster.get(repId).asOf) <= value(r.asOf))) {
        roster.set(repId,r);
        person(repId);
      }
      if (r.coach && isInScope(r.coach,r.team,scope)) coachNames.add(r.coach);
    }
    for (const raw of observations) {
      if (!raw || value(raw.week).slice(0,10) > week || value(raw.week).slice(0,10) > cutoff) continue;
      const obs = normalize(raw,settings);
      if (!obs || obs.week > week || obs.week > cutoff) continue;
      // Only earlier measured snapshots count. A report cannot become its own
      // history on regeneration, and a transferred rep keeps the original owner.
      if (obs.week < week && !obs.legacy && obs.measured && obs.coach !== 'Unassigned' &&
          isInScope(obs.coach,obs.team,scope) && obs.week > (historyByCoach.get(obs.coach) || '')) {
        historyByCoach.set(obs.coach,obs.week);
        if (obs.week > latestHistory) latestHistory = obs.week;
      }
      const g = group(obs.repId,obs.behaviorId);
      const evidence = savedRuleEvidence(obs);
      for (const row of evidence) g.ruleIds.add(row.ruleId);
      if (obs.ruleId) g.ruleIds.add(obs.ruleId);
      const existing = g.weeks.get(obs.week);
      const winner = !existing || stableEvidenceOrder(obs,existing) < 0 ? obs : existing;
      if (evidence.length || existing?.ruleEvidence?.length) {
        const old = existing?.ruleEvidence || [];
        winner.ruleEvidence = winner === obs ? mergeRuleEvidence(evidence,old) : mergeRuleEvidence(old,evidence);
      }
      g.weeks.set(obs.week,winner);
      const p = person(obs.repId);
      if (!p.latest || obs.week > p.latest.week || obs.week === p.latest.week && stableEvidenceOrder(obs,p.latest) < 0) p.latest = obs;
    }
    const uniqueEvents = new Map();
    for (const raw of events) {
      if (!raw || !raw.repId) continue;
      const date = day(raw.date);
      if (!date || date > cutoff) continue;
      const event = {...raw, repId:value(raw.repId), behaviorId:value(raw.behaviorId), date};
      // One documented conversation can explicitly cover several topics.
      const id = key(event.repId,event.behaviorId,event.id || key(event.date,event.type,event.practice,event.outcome,event.topicVerified));
      uniqueEvents.set(id,event);
    }
    for (const event of uniqueEvents.values()) {
      if (event.behaviorId) group(event.repId,event.behaviorId).events.push(event);
      else if (event.type === 'coaching') person(event.repId).uncertainEvents.push(event);
    }
    const allNeeds = [], currentRows = [], scopedObservations = [], ruleDetails = [], catalog = new Map(), improvementPairs = [];
    for (const p of people.values()) {
      const assignment = roster.get(p.repId) || {}, latest = p.latest || {};
      const repName = value(assignment.repName || latest.repName || p.repId);
      const coach = value(assignment.coach || latest.coach) || 'Unassigned';
      const team = value(assignment.team || latest.team);
      const visible = isInScope(coach,team,scope);
      const repRules = new Map();
      p.uncertainEvents.sort((a,b) => compare(a.date,b.date));
      for (const g of p.groups.values()) {
        const sorted = Array.from(g.weeks.values()).sort((a,b) => compare(a.week,b.week));
        if (!sorted.length) continue;
        const last = sorted[sorted.length-1];
        const rules = policy(settings,team,g.behaviorId);
        const selectedRules = rules.trackedRuleIds;
        const tracked = !Array.isArray(selectedRules) || !g.ruleIds.size || selectedRules.some(id => g.ruleIds.has(id));
        // A historical assessment can contain hits for a sibling rule that
        // has since been deselected. It cannot close a selected rule's need.
        if (tracked && Array.isArray(selectedRules)) {
          g.events = g.events.flatMap(event => {
            if (event.type !== 'coaching' || !event.ruleMatches?.length) return [event];
            const matches = event.ruleMatches.filter(m => selectedRules.includes(m.ruleId));
            return matches.length ? [{...event,ruleMatches:matches,topicVerified:matches.some(m=>m.topicVerified===true)}] : [];
          });
        }
        g.events.sort((a,b) => compare(a.date,b.date) || Number(b.type === 'coaching') - Number(a.type === 'coaching') || compare(value(a.id),value(b.id)));
        const flags = new Map();
        let cursor = 0, active = null, prior = null, measured = null, recovered = false, streak = 0;
        function through(date, inclusive) {
          while (cursor < g.events.length && (g.events[cursor].date < date || inclusive && g.events[cursor].date === date)) {
            useEvent(active,g.events[cursor++],rules);
          }
        }
        for (const obs of sorted) {
          if (visible && obs.ruleEvidence?.length) pulledRules(obs,flags);
          const flagDate = day(obs.firstFlagDate) || obs.week;
          through(flagDate,false);
          if (obs.measured) {
            prior = measured;
            measured = obs;
            if (obs.below) {
              streak++;
              if (!active || recovered && active.coachedDate) {
                active = newNeed(obs,policy(settings,obs.team,g.behaviorId));
                g.needs.push(active);
              }
              recovered = false;
              active.measuredMisses++;
              if (active.coachedDate && obs.week > active.coachedDate) active.missesSinceCoaching++;
            } else {
              streak = 0;
              recovered = true;
            }
          }
          if (active) {
            if (active.dueDate && obs.week <= active.dueDate && !obs.dueCoach) {
              active.dueCoach = obs.coach;
              active.dueTeam = obs.team;
            }
            applyPlan(active,obs);
          }
          through(obs.week,true);
        }
        through(cutoff,true);
        for (const need of g.needs) {
          need.coach = coach;
          need.team = team;
          need.repName = repName;
          if (need.owner === need.historicalCoach && coach !== need.historicalCoach) need.owner = coach;
          if (need.dueDate) need.dueWeek = weekOf(need.dueDate,week);
          if (!need.dueDate) {
            need.status = 'timingUnknown';
            need.warning = 'First-coaching due date could not be determined.';
          } else if (need.coachedDate) {
            need.status = need.coachedDate <= need.dueDate ? 'onTime' : 'late';
          } else {
            const unverified = last.ruleEvidence?.length && last.ruleEvidence.every(r => r.canVerify === false) ||
              p.uncertainEvents.some(e => e.date >= need.firstFlagDate) ||
              g.events.some(e => e.type === 'coaching' && e.topicVerified !== true && e.date >= need.firstFlagDate);
            if (last.historyAvailable === false || unverified || last.topicVerified === false) {
              need.status = 'unverified';
              need.warning = last.historyAvailable === false ? 'Coaching history unavailable.' : 'Topic unverified.';
            } else {
              need.status = 'open';
              need.daysOverdue = Math.max(0,days(need.dueDate,cutoff));
            }
          }
          allNeeds.push(need);
        }
        if (!visible) continue;
        if (!tracked && (!active || active.coachedDate && !active.nextCheck)) continue;
        const existing = g.weeks.get(week);
        const current = existing && tracked ? existing : {...last, week, measured:false, below:false,
          gap:tracked ? 'No result recorded for the selected reporting week.' : 'This behavior is no longer tracked. An earlier commitment remains open.',
          numerator:null, denominator:null, result:null, displayValue:'', source:'', ruleVersion:'', ruleEvidence:[],
          coachingTrend:null, nextCheck:active?.nextCheck || ''};
        const personInfo = {repId:p.repId,repName,coach,team};
        const improvement = improvementPair(current,sorted,g.events,personInfo,selectedRules);
        if (improvement) improvementPairs.push(improvement);
        if (existing && tracked) {
          scopedObservations.push(existing);
          for (const row of existing.ruleEvidence || []) {
            if (Array.isArray(selectedRules) && !selectedRules.includes(row.ruleId)) continue;
            const record = get(repRules,row.ruleId,() => ({rule:row,assessed:false,detail:null}));
            if (row.pulled != null) record.assessed = true;
            if (row.pulled !== true) continue;
            const since = flags.get(row.ruleId)?.first || existing.week;
            const first = active?.firstFlagDate > since ? active.firstFlagDate : since;
            const detail = ruleDetail(row,existing,personInfo,active,first,g.events,p.uncertainEvents);
            detail.improvement = improvement?.ruleId === row.ruleId ? improvement : null;
            if (!record.detail || detail.matchedEvidence.length > record.detail.matchedEvidence.length) record.detail = detail;
          }
        }
        const previous = measured === current ? prior : measured;
        const cell = makeCell(current,previous,measured,active,streak,rules,cutoff);
        cell.improvement = improvement;
        p.cells.push(cell);
        if (tracked) behaviorCatalog.set(g.behaviorId,{behaviorId:g.behaviorId,behavior:last.behavior,category:last.category});
      }
      if (!visible || !p.cells.length) continue;
      const uncovered = new Map();
      for (const {rule,assessed,detail} of repRules.values()) {
        const record = get(catalog,key(rule.ruleId,coach,team), () => ({ruleId:rule.ruleId,ruleName:rule.ruleName,
          coach,team,people:0,assessed:0,pulled:0,unknown:0}));
        record.people++;
        if (assessed) record.assessed++;
        else record.unknown++;
        if (detail) { ruleDetails.push(detail); record.pulled++; }
        if (detail?.recentStatus==='No matching coaching' && !uncovered.has(detail.behaviorId)) {
          uncovered.set(detail.behaviorId,detail);
        }
      }
      // Each measured rep/behavior is one action, even with several failed
      // rules. A matched sibling cannot hide another unaddressed rule.
      let weeklyNeeds=0;
      for (const cell of p.cells) {
        const missing=uncovered.get(cell.behaviorId);
        const actionable=cell.below && !cell.warning && ['Act today','Coach this week'].includes(cell.action);
        cell.weeklyNeed=!!(cell.measured && !cell.gap && (missing || actionable));
        if (!cell.weeklyNeed) continue;
        weeklyNeeds++;
        if (missing && !actionable) {
          cell.action='Coach this week';
          cell.uncoveredRule=missing.ruleName;
          cell.reason='Review '+missing.ruleName+'. No recent matching coaching was found for this rule.';
        }
      }
      const sorted = p.cells.sort((a,b) => Number(b.measured)-Number(a.measured) || compareCells(a,b));
      const primary = sorted[0], signals = new Set(sorted.flatMap(c => c.signals));
      if (sorted.filter(c => c.unresolved).length >= 2) signals.add('General concern');
      currentRows.push({repId:p.repId,repName,coach,team,primary,weeklyNeeds,action:primary.action,reason:primary.reason,
        signals:Array.from(signals),measured:sorted.filter(c => c.measured).length,below:sorted.filter(c => c.below).length,cells:sorted});
      coachNames.add(coach);
    }
    currentRows.sort((a,b) => compareCells(a.primary,b.primary) || compare(a.repName,b.repName));
    ruleDetails.sort((a,b) => compare(a.ruleName,b.ruleName) || compare(a.ruleId,b.ruleId) || compare(a.repName,b.repName) || compare(a.repId,b.repId));
    const ruleCatalog = Array.from(catalog.values()).sort((a,b) => compare(a.ruleName,b.ruleName) || compare(a.ruleId,b.ruleId) || compare(a.coach,b.coach) || compare(a.team,b.team));
    const needs = allNeeds.filter(n => isInScope(n.coach,n.team,scope) || isInScope(n.dueCoach,n.dueTeam,scope));
    const cohort = needs.filter(n => n.dueDate && n.dueDate <= cutoff && n.dueWeek >= weeks[0] && n.dueWeek <= week && isInScope(n.dueCoach,n.dueTeam,scope));
    const backlog = needs.filter(n => n.status === 'open' && n.daysOverdue > 0 && isInScope(n.coach,n.team,scope));
    const uncertain = needs.filter(n => (n.status === 'timingUnknown' || n.status === 'unverified' && n.dueDate <= cutoff) && isInScope(n.coach,n.team,scope));
    const threshold = Math.max(1,number(settings.behindDays) ?? 14);
    const byCoach = new Map();
    const forCoach = name => get(byCoach,name,() => ({cohort:[],backlog:[],uncertain:[],queue:[],details:[]}));
    for (const name of coachNames) forCoach(name);
    for (const n of cohort) forCoach(n.dueCoach).cohort.push(n);
    for (const n of backlog) forCoach(n.coach).backlog.push(n);
    for (const n of uncertain) forCoach(n.coach).uncertain.push(n);
    for (const r of currentRows) forCoach(r.coach).queue.push(r);
    for (const detail of ruleDetails) forCoach(detail.coach).details.push(detail);
    const coaches = Array.from(byCoach,([coach,c]) => ({coach,...summarize(c.cohort,c.backlog,c.uncertain,c.queue,weeks,threshold,c.details,historyByCoach.get(coach) || '')}))
      .sort((a,b) => b.oldestDays - a.oldestDays || b.overdueNeeds - a.overdueNeeds || b.weeklyNeed.needs - a.weeklyNeed.needs || b.unknownBacklog - a.unknownBacklog || compare(a.coach,b.coach));
    const totals = summarize(cohort,backlog,uncertain,currentRows,weeks,threshold,ruleDetails,latestHistory);
    function filter(query) {
      const q = query || {}, term = value(q.search).toLowerCase();
      return currentRows.filter(r => isInScope(r.coach,r.team,q) && (!q.multiple || r.below >= 2) && (!q.action || r.action === q.action) &&
        (!term || r.repName.toLowerCase().includes(term) || r.cells.some(c => c.behavior.toLowerCase().includes(term))));
    }
    function history(repId,behaviorId) {
      const p = people.get(repId), g = p?.groups.get(behaviorId);
      if (!g || !g.weeks.size) return [];
      const rows = new Map(), dates = Array.from(g.weeks.keys()).sort();
      for (let at = dates[0]; at <= week; at = offset(at,7)) {
        rows.set(at,{week:at,observation:null,events:[],gap:'Missing reporting week.'});
      }
      for (const [at,obs] of g.weeks) rows.set(at,{week:at,observation:obs,events:[],gap:obs.gap});
      for (const event of [...g.events,...p.uncertainEvents]) {
        const at = weekOf(event.date,week);
        if (at > week) continue;
        get(rows,at,() => ({week:at,observation:null,events:[],gap:'Missing reporting week.'})).events.push(event);
      }
      return Array.from(rows.values()).sort((a,b) => compare(a.week,b.week));
    }
    return {week,cutoff,scope,behindDays:threshold,queue:currentRows,behaviors:Array.from(behaviorCatalog.values()).sort((a,b) => compare(a.behavior,b.behavior)),
      needs,coaches,totals,improvementPairs,observations:scopedObservations,ruleDetails,ruleCatalog,filter,history};
  }
  return {build,eligiblePull,summarizeImprovement,summarizeRecent};
});
