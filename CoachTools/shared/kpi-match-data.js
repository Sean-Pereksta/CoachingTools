(function installKpiMatchData(root) {
  'use strict';

  const modes = { retail: 'weeklyRetail', referral: 'weeklyReferral' };
  const idHeaders = ['employeeid', 'associateid', 'agentid', 'repid', 'representativeid', 'personid', 'employeeidnumber', 'employeenumber', 'agentnumber', 'workdayid'];
  const qaNameHeaders = ['agentname', 'agent', 'csr', 'associate', 'rep', 'name'];

  function text(value) {
    return String(value ?? '').trim();
  }

  function key(value) {
    return text(value).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
  }

  function nameKey(value) {
    const name = key(value).replace(/[.'’]/g, '');
    const [family, given] = name.split(',');
    return given ? key(given + ' ' + family) : name;
  }

  function employeeId(row) {
    return text(root.CoachToolsKpis.pickFieldFromRow(row, idHeaders));
  }

  function addRecord(index, grouping, name, id, team, row) {
    if (!index.has(grouping)) index.set(grouping, { name, id, team, aliases: [], weekly: [], quality: [] });
    const record = index.get(grouping);
    if (record.name !== name && !record.aliases.includes(name)) record.aliases.push(name);
    record.weekly.push(row);
    return record;
  }

  function weeklyPeople(dock) {
    const kpis = root.CoachToolsKpis;
    const rows = kpis.canonicalizeStatRows(dock);
    const records = new Map();
    const identified = new Map();
    const anonymous = [];
    for (const row of rows) {
      const id = employeeId(row);
      const group = JSON.stringify([nameKey(row.Name), key(row.Sheet)]);
      if (!id) {
        anonymous.push({ row, group });
        continue;
      }
      const record = addRecord(records, 'id:' + key(id), row.Name, id, row.Sheet, row);
      if (!identified.has(group)) identified.set(group, new Set());
      identified.get(group).add(record);
    }
    for (const { row, group } of anonymous) {
      const possibilities = identified.get(group);
      if (!possibilities?.size) addRecord(records, group, row.Name, '', row.Sheet, row);
      else if (possibilities.size === 1) possibilities.values().next().value.weekly.push(row);
    }
    return { rows, people: [...records.values()] };
  }

  function qaRecord(row) {
    const kpis = root.CoachToolsKpis;
    const name = text(kpis.pickFieldFromRow(row, qaNameHeaders)) || row.rep;
    const id = employeeId(row);
    const team = text(kpis.pickFieldFromRow(row, ['team', 'sheet', 'group', 'dock']));
    return { name, id, team, score: row.score, date: row.startDate };
  }

  function qaTarget(item, roster, matcher) {
    const result = matcher.match(item);
    if (result.status === 'matched') return { person: result.match.person, plausible: true };
    const candidates = result.candidates.filter(candidate => candidate.score >= 92 &&
      (!item.id || !candidate.person.id || key(candidate.person.id) === key(item.id)));
    if (!item.id && item.team && candidates.length > 1) {
      const sameTeam = roster.filter(person => key(person.team) === key(item.team));
      const scoped = root.KpiNameMatcher.createMatcher(sameTeam).match(item);
      if (scoped.status === 'matched') return { person: scoped.match.person, plausible: true };
    }
    return { person: null, plausible: candidates.length > 0 || result.status === 'review' };
  }

  function assignQuality(docks, qaRows) {
    const qualityOnly = new Map();
    const matchers = Object.fromEntries(Object.entries(docks).map(([mode, dock]) =>
      [mode, root.KpiNameMatcher.createMatcher(dock.people)]));
    for (const row of qaRows) {
      const item = qaRecord(row);
      const matches = Object.entries(docks).map(([mode, dock]) => qaTarget(item, dock.people, matchers[mode]));
      const targets = matches.map(match => match.person).filter(Boolean);
      const sameId = targets.length && targets.every(person => person.id && key(person.id) === key(targets[0].id));
      const sameTeam = targets.length && targets.every(person => person.team && key(person.team) === key(targets[0].team));
      const knownIds = new Set(targets.map(person => key(person.id)).filter(Boolean));
      if (targets.length <= 1 || sameId || (knownIds.size <= 1 && sameTeam)) {
        for (const person of targets) person.quality.push(item);
      } else if (item.team) {
        const selected = targets.filter(person => key(person.team) === key(item.team));
        if (selected.length === 1) selected[0].quality.push(item);
      }
      if (!matches.some(match => match.plausible)) {
        const group = item.id ? 'id:' + key(item.id) : JSON.stringify([nameKey(item.name), key(item.team)]);
        if (!qualityOnly.has(group)) qualityOnly.set(group, { name: item.name, id: item.id, team: item.team, weekly: [], quality: [] });
        qualityOnly.get(group).quality.push(item);
      }
    }
    for (const dock of Object.values(docks)) dock.people.push(...qualityOnly.values());
  }

  function section(dock, mode) {
    const kpis = root.CoachToolsKpis;
    const fieldMap = kpis.buildFieldMap(dock.rows);
    const ratioColumns = new Map();
    const nativeColumns = new Set(Object.values(fieldMap).filter(Boolean));
    const countHeader = /appoint|opportunit|\bopps?\b|wiper|accepted|asked|offered|count|jobs|sales|calls|conversions|bookings|volume|attempts|eligible/i;
    const rateHeader = /%|percent|pct|rate|ratio|score|average|\bavg\b/i;
    for (const row of dock.rows) {
      for (const [column, value] of Object.entries(row)) {
        if (rateHeader.test(column) || (!nativeColumns.has(column) && !countHeader.test(column))) continue;
        if (!Number.isFinite(kpis.toNumRaw(value))) continue;
        const id = kpis.normHdr(column);
        if (!ratioColumns.has(id)) ratioColumns.set(id, { key: id, label: column, columns: new Set() });
        ratioColumns.get(id).columns.add(column);
      }
    }
    const ratioFields = [...ratioColumns.values()].map(({ key, label }) => ({ key, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
    let start = '';
    let end = '';
    const people = dock.people.sort((a, b) => a.name.localeCompare(b.name) || a.team.localeCompare(b.team) || a.id.localeCompare(b.id));
    for (const person of people) {
      for (const [rows, date] of [[person.weekly, '_d'], [person.quality, 'date']]) {
        for (const row of rows) {
          const day = kpis.ymd(row[date]);
          if (!start || day < start) start = day;
          if (!end || day > end) end = day;
        }
      }
    }

    function inRange(date, from, through) {
      const day = kpis.ymd(date);
      return (!from || day >= from) && (!through || day <= through);
    }

    function values(person, from, through) {
      const weekly = person.weekly.filter(row => inRange(row._d, from, through));
      const quality = person.quality.filter(row => inRange(row.date, from, through));
      const totals = kpis.computeTeamForRows(weekly, mode, fieldMap);
      const numerator = {
        consumerRate: fieldMap.consumerApps,
        commercialRate: fieldMap.commercialApps,
        insuranceRate: fieldMap.insuranceApps,
        wiperRate: mode === 'referral'
          ? (totals.wipersAsked > 0 ? fieldMap.wipersAccept : fieldMap.wiperCount)
          : (totals.wiperJobs > 0 ? fieldMap.wiperCount : fieldMap.wipersAccept)
      };
      for (const [metric, field] of Object.entries(numerator)) {
        if (!field || !weekly.some(row => Number.isFinite(kpis.toNumRaw(row[field])))) totals[metric] = NaN;
      }
      return { ...totals, callQuality: kpis.mean(quality.map(row => row.score)) };
    }

    function valueAt(row, columns) {
      for (const column of columns) {
        const value = kpis.toNumRaw(row[column]);
        if (Number.isFinite(value)) return value;
      }
      return NaN;
    }

    function ratio(person, from, through, numerator, denominator) {
      const numeratorColumns = ratioColumns.get(numerator)?.columns;
      const denominatorColumns = ratioColumns.get(denominator)?.columns;
      if (!numeratorColumns || !denominatorColumns) return NaN;
      let totalNumerator = 0;
      let totalDenominator = 0;
      for (const row of person.weekly) {
        if (!inRange(row._d, from, through)) continue;
        const top = valueAt(row, numeratorColumns);
        const bottom = valueAt(row, denominatorColumns);
        if (!Number.isFinite(top) || !Number.isFinite(bottom)) continue;
        totalNumerator += top;
        totalDenominator += bottom;
      }
      return totalDenominator > 0 ? totalNumerator / totalDenominator : NaN;
    }

    return { metrics: kpis.KPI_DEFS[mode], people, start, end, values, ratioFields, ratio };
  }

  async function load() {
    const kpis = root.CoachToolsKpis;
    const data = await root.CoachToolsAppData.getMany([...Object.values(modes), 'qa'], { progressUi: false });
    const docks = Object.fromEntries(Object.entries(modes).map(([mode, source]) => [mode, weeklyPeople(data[source])]));
    assignQuality(docks, kpis.canonicalizeQA(data.qa));
    const sections = Object.fromEntries(Object.entries(docks).map(([mode, dock]) => [mode, section(dock, mode)]));
    return { forMode: mode => sections[mode] };
  }

  root.CoachToolsKpiMatchData = { load };
})(globalThis);
