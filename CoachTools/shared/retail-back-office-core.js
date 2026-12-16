(function (root) {
  'use strict';

  const VERSION = 1;
  const isoDay = /^\d{4}-\d{2}-\d{2}$/;
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const clean = value => String(value ?? '').trim().replace(/\s+/g, ' ');
  const isObject = value => value != null && typeof value === 'object' && !Array.isArray(value);
  const choice = (value, allowed, fallback) => allowed.includes(value) ? value : fallback;
  const settingNumber = (value, fallback) => clean(value) ? Number(value) : fallback;
  const newId = () => root.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  const nameOrder = new Intl.Collator(undefined, { sensitivity: 'base' });

  function normalizeSource(raw = {}) {
    if (!isObject(raw) || (raw.fields != null && !isObject(raw.fields))) {
      throw new Error('A report source must contain valid field selections.');
    }
    const fields = {};
    for (const key of ['name', 'value', 'numerator', 'denominator', 'text', 'date']) {
      const field = raw.fields?.[key];
      if (typeof field === 'string') fields[key] = clean(field);
      else if (isObject(field)) {
        fields[key] = {
          mode: choice(field.mode, ['cell', 'header'], 'cell'),
          cell: clean(field.cell),
          range: clean(field.range),
          header: clean(field.header),
          headerMatch: choice(field.headerMatch, ['exact', 'contains'], 'exact'),
          stop: choice(field.stop, ['blank', 'count', 'sheet'], key === 'name' || field.mode === 'header' ? 'blank' : 'sheet'),
          count: settingNumber(field.count, 30)
        };
      }
    }
    return {
      kind: choice(raw.kind, ['workbook', 'stored'], 'workbook'),
      workbookContains: clean(raw.workbookContains),
      sheetMode: choice(raw.sheetMode, ['exact', 'contains'], 'exact'),
      sheetName: clean(raw.sheetName),
      dataset: clean(raw.dataset),
      ...(typeof raw.history === 'boolean' ? { history: raw.history } : {}),
      fields
    };
  }

  function createTeam(source = {}) {
    return { id: newId(), name: '', source: normalizeSource(source), statIds: [] };
  }

  function createStat(source = {}) {
    return {
      id: newId(), name: '', source: normalizeSource(source),
      calculation: 'value', aggregate: 'average', format: 'auto', dateMode: 'none', startDate: '', endDate: '',
      phrases: '', direction: 'high', scoring: 'rank', rankMultiplier: 1,
      awardThreshold: 1, awardPoints: 0, awardEffect: 'bonus', missing: 'ignore', missingPoints: 0
    };
  }

  function createConfig() {
    return {
      version: VERSION, id: newId(), name: 'Retail Back Office Allstar Report',
      teams: [], stats: [], authority: null, authoritativeTeamId: '',
      normalizeNames: true, maxDifference: 20
    };
  }

  function normalizeConfig(raw) {
    if (!isObject(raw)) throw new Error('Choose a Retail Back Office report settings object.');
    if (raw.version != null && raw.version !== VERSION) {
      throw new Error('This version of Retail Back Office report settings is unsupported.');
    }
    for (const key of ['teams', 'stats']) {
      if (raw[key] != null && (!Array.isArray(raw[key]) || raw[key].some(item => !isObject(item)))) {
        throw new Error('Report settings must contain a valid ' + key + ' list.');
      }
    }
    const teams = (raw.teams || []).map(team => {
      if (team.statIds != null && !Array.isArray(team.statIds)) {
        throw new Error('Team stat assignments must be a list.');
      }
      return {
        id: clean(team.id) || newId(), name: clean(team.name), source: normalizeSource(team.source),
        statIds: [...new Set((team.statIds || []).map(clean).filter(Boolean))]
      };
    });
    const stats = (raw.stats || []).map(stat => ({
      id: clean(stat.id) || newId(), name: clean(stat.name), source: normalizeSource(stat.source),
      calculation: choice(stat.calculation, ['value', 'ratio', 'contains', 'count'], 'value'),
      aggregate: choice(stat.aggregate, ['average', 'sum', 'latest', 'min', 'max'], 'average'),
      format: choice(stat.format, ['auto', 'number', 'percent'], 'auto'),
      dateMode: choice(stat.dateMode, ['none', 'run', 'fixed'], 'none'),
      startDate: clean(stat.startDate), endDate: clean(stat.endDate), phrases: String(stat.phrases ?? '').trim(),
      direction: choice(stat.direction, ['high', 'low'], 'high'),
      scoring: choice(stat.scoring, ['rank', 'award'], 'rank'),
      rankMultiplier: settingNumber(stat.rankMultiplier, 1),
      awardThreshold: settingNumber(stat.awardThreshold, 1),
      awardPoints: settingNumber(stat.awardPoints, 0),
      awardEffect: choice(stat.awardEffect, ['bonus', 'penalty'], 'bonus'),
      missing: choice(stat.missing, ['ignore', 'penalty'], 'ignore'),
      missingPoints: settingNumber(stat.missingPoints, 0)
    }));
    return {
      version: VERSION, id: clean(raw.id) || newId(), name: clean(raw.name), teams, stats,
      authority: raw.authority == null ? null : normalizeSource(raw.authority),
      authoritativeTeamId: clean(raw.authoritativeTeamId),
      normalizeNames: raw.normalizeNames !== false,
      maxDifference: settingNumber(raw.maxDifference, 20)
    };
  }

  function calendarDay(year, month, day) {
    if (year < 100 || year > 9999) return '';
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return '';
    return date.toISOString().slice(0, 10);
  }

  function normalizeDate(value) {
    if (value instanceof Date) {
      return Number.isFinite(value.getTime())
        ? calendarDay(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate()) : '';
    }
    const raw = clean(value);
    if (!raw) return '';
    if (/\d\s*[-\u2013\u2014]\s*\d{1,2}\//.test(raw)) return '';
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?=$|[T,\s])/.exec(raw);
    if (iso) return calendarDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    const us = /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4}|\d{2})(?=$|[,\sT])/.exec(raw);
    if (us) {
      let year = Number(us[3]);
      if (us[3].length === 2) year += year >= 70 ? 1900 : 2000;
      return calendarDay(year, Number(us[1]), Number(us[2]));
    }
    if (typeof value === 'number' || /^\d+(?:\.\d+)?$/.test(raw)) {
      const serial = Math.floor(Number(value));
      if (!Number.isFinite(serial) || serial < 1 || serial > 2958465 || serial === 60) return '';
      const epoch = serial < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30);
      return new Date(epoch + serial * 86400000).toISOString().slice(0, 10);
    }
    if (!/[A-Za-z]/.test(raw) || !/\d{4}/.test(raw)) return '';
    const date = new Date(raw);
    return Number.isFinite(date.getTime())
      ? calendarDay(date.getFullYear(), date.getMonth() + 1, date.getDate()) : '';
  }

  function validDateRange(start, end) {
    return isoDay.test(start) && isoDay.test(end)
      && normalizeDate(start) === start && normalizeDate(end) === end && start <= end;
  }

  function parsePhrases(input) {
    const source = String(input ?? '').replace(/[\u201C\u201D]/g, '"');
    const quoted = [...source.matchAll(/"([^"]+)"/g)].map(match => match[1]);
    const values = quoted.length ? quoted : source.split(/[,;\n]+/);
    return [...new Set(values.map(value => clean(value).toLowerCase()).filter(Boolean))];
  }

  function sourceErrors(source, label, fields, errors) {
    if (source.kind === 'workbook') {
      if (!source.workbookContains) errors.push(label + ' needs a workbook filename match.');
      if (!source.sheetName) errors.push(label + ' needs a sheet name or part of one.');
    } else if (!source.dataset) {
      errors.push(label + ' needs a stored dataset.');
    }
    for (const field of fields) {
      const selection = source.fields[field];
      const valid = typeof selection === 'string' ? Boolean(selection)
        : source.kind === 'workbook' && selection && (selection.mode === 'header'
          ? Boolean(selection.range && selection.header) : Boolean(selection.cell));
      if (!valid) errors.push(label + ' needs a ' + field + ' column.');
      if (field === 'name' && isObject(selection) && selection.stop === 'count'
          && (!Number.isInteger(selection.count) || selection.count < 1)) {
        errors.push(label + ' needs a positive whole number of names to read.');
      }
    }
  }

  function validateConfig(raw) {
    let config;
    try {
      config = normalizeConfig(raw);
    } catch (error) {
      return [error.message];
    }
    const errors = [];
    if (!config.name) errors.push('Give the report a name.');
    if (!config.teams.length) errors.push('Add at least one team roster.');
    const teamIds = new Set(config.teams.map(team => team.id));
    const statIds = new Set(config.stats.map(stat => stat.id));
    const activeIds = new Set(config.teams.flatMap(team => team.statIds));
    if (teamIds.size !== config.teams.length || statIds.size !== config.stats.length) {
      errors.push('Each team and stat must have a unique ID.');
    }
    if (config.authoritativeTeamId && !teamIds.has(config.authoritativeTeamId)) {
      errors.push('Choose a team from this report as the priority roster.');
    }
    if (config.authority) sourceErrors(config.authority, 'The priority sheet', ['name'], errors);
    if (config.normalizeNames && (!Number.isFinite(config.maxDifference) || config.maxDifference < 0 || config.maxDifference > 100)) {
      errors.push('Enter a maximum name difference between 0 and 100 percent.');
    }
    config.teams.forEach((team, index) => {
      const label = team.name || 'Team ' + (index + 1);
      if (!team.name) errors.push(label + ' needs a name.');
      if (!team.statIds.length) errors.push(label + ' needs at least one assigned stat.');
      if (team.statIds.some(id => !statIds.has(id))) errors.push(label + ' has an assignment to a missing stat.');
      sourceErrors(team.source, label, ['name'], errors);
    });
    config.stats.forEach((stat, index) => {
      if (!activeIds.has(stat.id)) return;
      const label = stat.name || 'Stat ' + (index + 1);
      if (!stat.name) errors.push(label + ' needs a name.');
      const fields = ['name'];
      if (stat.calculation === 'value') fields.push('value');
      if (stat.calculation === 'ratio') fields.push('numerator', 'denominator');
      if (stat.calculation === 'contains') {
        fields.push('text');
        if (!parsePhrases(stat.phrases).length) errors.push(label + ' needs at least one phrase to match.');
      }
      const usesAggregate = stat.calculation === 'value' || stat.calculation === 'ratio';
      if (stat.dateMode !== 'none' || (usesAggregate && stat.aggregate === 'latest')) fields.push('date');
      sourceErrors(stat.source, label, fields, errors);
      if (stat.dateMode === 'fixed' && !validDateRange(stat.startDate, stat.endDate)) {
        errors.push(label + ' needs a valid start date and end date in order.');
      }
      if (stat.scoring === 'rank' && (!Number.isFinite(stat.rankMultiplier) || stat.rankMultiplier < 0)) {
        errors.push(label + ' needs a nonnegative rank multiplier.');
      }
      if (stat.scoring === 'award' && (!Number.isFinite(stat.awardThreshold)
          || !Number.isFinite(stat.awardPoints) || stat.awardPoints < 0)) {
        errors.push(label + ' needs a numeric threshold and nonnegative award points.');
      }
      if (stat.missing === 'penalty' && (!Number.isFinite(stat.missingPoints) || stat.missingPoints < 0)) {
        errors.push(label + ' needs nonnegative missing-data points.');
      }
    });
    return errors;
  }

  function normalizeName(value, enabled = true) {
    const original = clean(value).normalize('NFC').toLowerCase();
    if (!enabled) return original;
    const [surname, given, ...suffixes] = original.split(',').map(clean);
    const ordered = surname && given ? [given, surname, ...suffixes].join(' ') : original;
    return clean(ordered.normalize('NFKD').replace(/\p{M}/gu, '')
      .replace(/['\u2018\u2019]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' '));
  }

  // Bounded edit distance includes adjacent transpositions, a common roster typo.
  function editDistance(left, right, limit) {
    if (Math.abs(left.length - right.length) > limit) return limit + 1;
    let older = new Array(right.length + 1);
    let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
    let current = new Array(right.length + 1);
    for (let i = 1; i <= left.length; i += 1) {
      const start = Math.max(1, i - limit);
      const end = Math.min(right.length, i + limit);
      current[start - 1] = start === 1 ? i : limit + 1;
      for (let j = start; j <= end; j += 1) {
        const equal = left[i - 1] === right[j - 1];
        current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (equal ? 0 : 1));
        if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
          current[j] = Math.min(current[j], older[j - 2] + 1);
        }
      }
      current[end + 1] = limit + 1;
      [older, previous, current] = [previous, current, older];
    }
    return previous[right.length];
  }

  function findChoices(key, candidates, maxDifference) {
    if (!maxDifference) return [];
    const choices = [];
    for (const person of candidates) {
      const length = Math.max(key.length, person.key.length);
      const limit = Math.floor(length * maxDifference / 100 + 1e-10);
      const distance = editDistance(key, person.key, limit);
      if (distance <= limit) choices.push({ id: person.id, name: person.name, difference: distance * 100 / length });
    }
    return choices.sort((a, b) => a.difference - b.difference || nameOrder.compare(a.name, b.name));
  }

  function newReview(type, sourceId, sourceName, name, key, choices, allowedIds, count) {
    const best = choices[0];
    const tied = best && choices[1] && Math.abs(best.difference - choices[1].difference) < 1e-10;
    return {
      id: JSON.stringify([type, sourceId, key]),
      type, sourceId, sourceName, name, choices, allowedIds, count,
      suggestedId: best && !tied ? best.id : null
    };
  }

  function getRows(groups, id) {
    return groups instanceof Map ? groups.get(id) : groups && has(groups, id) ? groups[id] : undefined;
  }

  function addGroup(groups, key, first, row) {
    if (!groups.has(key)) groups.set(key, { first, rows: [] });
    groups.get(key).rows.push(row);
  }

  function prepareRun(raw, input = {}) {
    const config = normalizeConfig(raw);
    const errors = validateConfig(config);
    if (errors.length) throw new Error(errors.join('\n'));
    const activeIds = new Set(config.teams.flatMap(team => team.statIds));
    const stats = config.stats.filter(stat => activeIds.has(stat.id));
    const byKey = new Map();
    const diagnostics = Array.isArray(input.diagnostics) ? [...input.diagnostics] : [];
    const reviews = [];
    const keyFor = name => normalizeName(name, config.normalizeNames);
    const maxDifference = config.normalizeNames ? config.maxDifference : 0;
    const runStart = clean(input.dates?.start);
    const runEnd = clean(input.dates?.end);
    if (stats.some(stat => stat.dateMode === 'run') && !validDateRange(runStart, runEnd)) {
      throw new Error('Choose a valid report start date and end date in order.');
    }

    function remember(name) {
      const key = keyFor(name);
      if (!key) return null;
      if (!byKey.has(key)) byKey.set(key, { id: 'rep-' + (byKey.size + 1), name, key });
      return byKey.get(key);
    }

    const readName = row => clean(isObject(row) ? row.name : row);
    const authorityRows = config.authority ? input.authority
      : config.authoritativeTeamId ? getRows(input.rosters, config.authoritativeTeamId) : [];
    if (!Array.isArray(authorityRows)) throw new Error('The priority roster could not be loaded.');
    authorityRows.forEach(row => remember(readName(row)));
    const authority = [...byKey.values()];
    if ((config.authority || config.authoritativeTeamId) && !authority.length) {
      throw new Error('The priority roster did not contain any names.');
    }
    const priorityIds = authority.map(person => person.id);
    const priorityKeys = new Set(authority.map(person => person.key));
    const rosterReviews = new Map();
    const teams = config.teams.map(team => {
      const rows = getRows(input.rosters, team.id);
      if (!Array.isArray(rows)) throw new Error('The roster for ' + team.name + ' could not be loaded.');
      const entries = new Map();
      let duplicates = 0;
      for (const row of rows) {
        const name = readName(row);
        const person = remember(name);
        if (!person) continue;
        if (entries.has(person.id)) {
          duplicates += 1;
          continue;
        }
        entries.set(person.id, person);
        if (!priorityKeys.has(person.key)) addGroup(rosterReviews, person.key, person, team.name);
      }
      if (!entries.size) diagnostics.push(team.name + ' roster contains no names.');
      if (duplicates) diagnostics.push(team.name + ' roster contains ' + duplicates + ' repeated name row(s).');
      return { ...team, entries: [...entries.values()] };
    });

    const rosterMatch = new Map();
    for (const [key, group] of rosterReviews) {
      const choices = findChoices(key, authority, maxDifference);
      if (!choices.length) continue;
      const review = newReview('roster', group.first.id, group.rows.join(', '),
        group.first.name, key, choices, priorityIds, group.rows.length);
      rosterMatch.set(group.first.id, review);
      reviews.push(review);
    }

    const people = [...byKey.values()];
    const statRows = new Map();
    const scoreSources = new Map();
    for (const stat of stats) {
      const rows = getRows(input.rows, stat.id);
      if (!Array.isArray(rows)) throw new Error('The source for ' + stat.name + ' could not be loaded.');
      const start = stat.dateMode === 'fixed' ? stat.startDate : runStart;
      const end = stat.dateMode === 'fixed' ? stat.endDate : runEnd;
      const usesDates = stat.dateMode !== 'none';
      const usesLatest = ['value', 'ratio'].includes(stat.calculation) && stat.aggregate === 'latest';
      const ids = new Set();
      let hasRosterReview = false;
      for (const team of teams) {
        if (!team.statIds.includes(stat.id)) continue;
        for (const entry of team.entries) {
          ids.add(entry.id);
          const review = rosterMatch.get(entry.id);
          if (review) {
            hasRosterReview = true;
            for (const candidate of review.choices) ids.add(candidate.id);
          }
        }
      }
      // An exact name belonging to a team that does not use this stat is excluded.
      const candidates = people.filter(person => ids.has(person.id));
      const candidateIds = candidates.map(person => person.id);
      const exactIds = hasRosterReview ? new Set([...candidateIds, ...priorityIds]) : ids;
      const groups = new Map();
      let invalidDates = 0;
      let outsideDates = 0;
      for (const [order, row] of rows.entries()) {
        const name = readName(row);
        const key = keyFor(name);
        if (!key) continue;
        const date = normalizeDate(row.date);
        if ((usesDates || usesLatest) && !date) {
          invalidDates += 1;
          continue;
        }
        if (usesDates && (date < start || date > end)) {
          outsideDates += 1;
          continue;
        }
        addGroup(groups, key, name, { ...row, date, order });
      }
      // Keep compact, date-filtered scores even for names outside matching tolerance.
      const scores = new Map();
      scoreSources.set(stat.id, scores);
      const phrases = parsePhrases(stat.phrases);
      const matches = [];
      let unmatched = 0;
      for (const [key, group] of groups) {
        const value = measure(stat, group.rows, phrases);
        if (value != null) scores.set(key, { name: group.first, value, count: group.rows.length });
        const person = byKey.get(key);
        if (person && exactIds.has(person.id)) {
          matches.push({ personId: person.id, rows: group.rows });
        } else if (!person) {
          const choices = findChoices(key, candidates, maxDifference);
          if (choices.length) {
            const review = newReview('stat', stat.id, stat.name, group.first, key, choices, candidateIds, group.rows.length);
            reviews.push(review);
            matches.push({ reviewId: review.id, rows: group.rows });
          } else {
            unmatched += 1;
          }
        }
      }
      if (invalidDates) diagnostics.push(stat.name + ' skipped ' + invalidDates + ' row(s) with a missing or invalid date.');
      if (outsideDates) diagnostics.push(stat.name + ' skipped ' + outsideDates + ' row(s) outside its date range.');
      if (unmatched) diagnostics.push(stat.name + ' skipped ' + unmatched + ' name(s) outside the matching tolerance.');
      statRows.set(stat.id, matches);
    }
    return { config, teams, stats, statRows, scoreSources, people, reviews, diagnostics };
  }

  function numericValue(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value !== 'string') return null;
    let raw = value.trim();
    const negative = raw.startsWith('(') && raw.endsWith(')');
    if (negative) raw = raw.slice(1, -1).trim();
    const percent = raw.endsWith('%');
    if (percent) raw = raw.slice(0, -1).trim();
    raw = raw.replace(/^([+-]?)[$\u00A3\u20AC]/u, '$1');
    if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)?(?:\.\d*)?(?:e[+-]?\d+)?$/i.test(raw)
        || !/\d/.test(raw) || (negative && /^[+-]/.test(raw))) return null;
    const number = Number(raw.replace(/,/g, '')) * (negative ? -1 : 1) / (percent ? 100 : 1);
    return Number.isFinite(number) ? number : null;
  }

  function measure(stat, rows, phrases) {
    if (!rows?.length) return null;
    if (stat.calculation === 'count') return rows.length;
    if (stat.calculation === 'contains') {
      return rows.filter(row => {
        const text = clean(row.text).toLowerCase();
        return phrases.some(phrase => text.includes(phrase));
      }).length;
    }
    let count = 0;
    let sum = 0;
    let selected = null;
    let latest = '';
    let latestOrder = -1;
    for (const row of rows) {
      let value = numericValue(row.value);
      if (stat.calculation === 'ratio') {
        const numerator = numericValue(row.numerator);
        const denominator = numericValue(row.denominator);
        value = numerator != null && denominator != null && denominator !== 0 ? numerator / denominator : null;
      }
      if (value == null || !Number.isFinite(value)) continue;
      if (stat.aggregate === 'latest') {
        if (row.date && (row.date > latest || (row.date === latest && row.order > latestOrder))) {
          latest = row.date;
          latestOrder = row.order;
          selected = value;
        }
      } else if (stat.aggregate === 'min') {
        selected = selected == null ? value : Math.min(selected, value);
      } else if (stat.aggregate === 'max') {
        selected = selected == null ? value : Math.max(selected, value);
      } else {
        count += 1;
        sum += value;
      }
    }
    if (stat.aggregate === 'sum' || stat.aggregate === 'average') {
      const value = stat.aggregate === 'sum' ? sum : sum / count;
      return count && Number.isFinite(value) ? value : null;
    }
    return selected;
  }

  function rankRows(rows, value, direction, apply) {
    const sorted = [...rows].sort((a, b) => direction * (value(a) - value(b)) || nameOrder.compare(a.name, b.name));
    let previous = null;
    let rank = 0;
    sorted.forEach((row, index) => {
      // Spreadsheet percentages and point totals can carry floating-point residue.
      const comparable = Number(value(row).toPrecision(12));
      if (index === 0 || comparable !== previous) rank = index + 1;
      previous = comparable;
      apply(row, rank);
    });
    return sorted;
  }

  function scoreCellKey(teamId, personId, statId) {
    return JSON.stringify([teamId, personId, statId]);
  }

  function buildReport(prepared, decisions = {}, corrections = new Map()) {
    const { teams, stats, statRows, reviews, people } = prepared;
    const diagnostics = [...prepared.diagnostics];
    const selected = new Map();
    const rosterAliases = new Map();
    const peopleById = new Map(people.map(person => [person.id, person]));
    for (const review of reviews) {
      const decision = decisions instanceof Map ? decisions.get(review.id)
        : has(decisions, review.id) ? decisions[review.id] : undefined;
      if (decision !== '' && !review.allowedIds.includes(decision)) {
        throw new Error('Resolve the name match for ' + review.name + ' in ' + review.sourceName + '.');
      }
      selected.set(review.id, decision);
      if (review.type === 'roster' && decision) rosterAliases.set(review.sourceId, decision);
    }
    const canonical = personId => rosterAliases.get(personId) || personId;
    const measures = new Map();
    for (const stat of stats) {
      const byPerson = new Map();
      let skipped = 0;
      for (const record of statRows.get(stat.id)) {
        const personId = canonical(record.personId || selected.get(record.reviewId));
        if (!personId) {
          skipped += 1;
          continue;
        }
        if (!byPerson.has(personId)) byPerson.set(personId, []);
        const rows = byPerson.get(personId);
        for (const row of record.rows) rows.push(row);
      }
      if (skipped) diagnostics.push(stat.name + ' skipped ' + skipped + ' name match(es) during review.');
      const phrases = parsePhrases(stat.phrases);
      measures.set(stat.id, new Map([...byPerson].map(([id, rows]) => [id, measure(stat, rows, phrases)])));
    }
    return {
      diagnostics,
      teams: teams.map(team => {
        const assigned = stats.filter(stat => team.statIds.includes(stat.id));
        const ids = [...new Set(team.entries.map(entry => canonical(entry.id)))];
        if (ids.length < team.entries.length) {
          diagnostics.push(team.name + ' merged ' + (team.entries.length - ids.length) + ' roster alias(es) during review.');
        }
        const rows = ids.map(id => ({
          id, name: peopleById.get(id).name, metrics: Object.create(null), total: 0,
          rank: null, winner: false, observed: 0
        }));
        for (const stat of assigned) {
          const values = measures.get(stat.id);
          for (const row of rows) {
            const original = values.get(row.id);
          const key = corrections.get(scoreCellKey(team.id, row.id, stat.id));
          const source = original == null && key ? prepared.scoreSources.get(stat.id)?.get(key) : null;
          const value = original ?? source?.value ?? null;
            const missing = value == null;
            let points = 0;
            if (missing && stat.missing === 'penalty') points = stat.missingPoints;
            if (!missing && stat.scoring === 'award' && value >= stat.awardThreshold) {
              points = stat.awardEffect === 'penalty' ? stat.awardPoints : -stat.awardPoints;
            }
            row.metrics[stat.id] = { value, rank: null, points, missing };
            if (source) row.metrics[stat.id].sourceName = source.name;
          if (!missing) row.observed += 1;
          }
          if (stat.scoring === 'rank') {
            rankRows(rows.filter(row => !row.metrics[stat.id].missing), row => row.metrics[stat.id].value,
              stat.direction === 'high' ? -1 : 1, (row, rank) => {
                row.metrics[stat.id].rank = rank;
                row.metrics[stat.id].points = rank * stat.rankMultiplier;
              });
          }
        }
        for (const row of rows) {
          const total = assigned.reduce((sum, stat) => sum + row.metrics[stat.id].points, 0);
          if (!Number.isFinite(total)) throw new Error('The configured points for ' + team.name + ' exceed the supported range.');
          row.total = Number(total.toPrecision(12));
        }
        const ranked = rankRows(rows.filter(row => row.observed), row => row.total, 1, (row, rank) => {
          row.rank = rank;
          row.winner = rank === 1;
        });
        const unscored = rows.filter(row => !row.observed).sort((a, b) => nameOrder.compare(a.name, b.name));
        if (unscored.length) diagnostics.push(team.name + ' has ' + unscored.length + ' representative(s) with no measured stats.');
        return {
          id: team.id, name: team.name, stats: assigned, rows: [...ranked, ...unscored],
          winners: ranked.filter(row => row.winner)
        };
      })
    };
  }

  const api = {
    VERSION, createConfig, createTeam, createStat, normalizeConfig, validateConfig,
    normalizeName, normalizeDate, parsePhrases, prepareRun, buildReport, scoreCellKey, findChoices
  };
  root.RetailBackOfficeCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
