(function installKpiMatchData(root) {
  'use strict';

  const modes = {
    retail: { source: 'weeklyRetail', label: 'Reading Retail Weekly KPIs' },
    referral: { source: 'weeklyReferral', label: 'Reading Referral Weekly KPIs' }
  };
  const batchSize = 300;
  const idHeaders = ['employeeid', 'associateid', 'agentid', 'repid', 'representativeid', 'personid', 'employeeidnumber', 'employeenumber', 'agentnumber', 'workdayid'];
  const weeklyNameHeaders = ['name', 'associate', 'agentname'];
  const qaNameHeaders = ['agentname', 'agent', 'csr', 'associate', 'rep', 'name'];
  const qaDateHeaders = ['interactionstarttime', 'interactionstart', 'starttime', 'interactiontime', 'scoreddate', 'date'];
  const qaScoreHeaders = ['score%', 'scorepct', 'score', 'qascore', 'qa%'];
  const countHeader = /appoint|opportunit|\bopps?\b|wiper|accepted|asked|offered|count|jobs|sales|calls|conversions|bookings|volume|attempts|eligible/i;
  const rateHeader = /%|percent|pct|rate|ratio|score|average|\bavg\b/i;
  const percentHeader = /%|\b(?:pct|percent|percentage|ratio)\b|\b(?:appointments?|wipers?|conversion|acceptance|compliance|abandonment|resolution|coverage)\b.*\brate\b/i;
  const rawNumberPattern = /^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const unavailableCell = /^(?:n\/?a|none|null|not available|#n\/a|#div\/0!|#value!|#ref!|[-—–])$/i;
  const rawSampleLimit = 48;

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

  function identityGroup(name, team) {
    return JSON.stringify([nameKey(name), key(team)]);
  }

  function newPerson(name, id, team) {
    return { name, id, team, aliases: [], weekly: [], quality: [] };
  }

  function recordAlias(person, name) {
    if (person.name !== name && !person.aliases.includes(name)) person.aliases.push(name);
  }

  async function yieldWork(signal) {
    signal?.throwIfAborted();
    if (typeof root.scheduler?.yield === 'function') await root.scheduler.yield();
    else await new Promise(resolve => root.setTimeout(resolve, 0));
    signal?.throwIfAborted();
  }

  function indexedColumns(headings) {
    const kpis = root.CoachToolsKpis;
    const fields = new Map(headings.map((title, index) => [kpis.normHdr(title), index]));
    return choices => {
      for (const choice of choices) {
        if (fields.has(choice)) return fields.get(choice);
      }
      return -1;
    };
  }

  function columnLayout(headings) {
    const kpis = root.CoachToolsKpis;
    const occurrences = new Map();
    const layout = new Map();
    for (const [index, title] of headings.entries()) {
      if (!title) continue;
      const base = kpis.normHdr(title) || key(title);
      const count = (occurrences.get(base) || 0) + 1;
      occurrences.set(base, count);
      const field = count === 1 ? base : base + '#' + count;
      const words = title.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
      const isText = idHeaders.includes(base) ||
        /^(?:(?:employee|associate|agent|rep|team|person|user|store|site|location|job|postal|zip)(?:id|code|number)|(?:report|reporting|work)?date|week|weekof|weekending|weekstarting|reportingweek|periodstart|periodend|id|zip|zipcode|postalcode)$/.test(base);
      layout.set(field, {
        index, key: field, label: count === 1 ? title : title + ' (' + count + ')',
        isText, percentHint: percentHeader.test(words)
      });
    }
    return layout;
  }

  function parseSourceNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? { value, percent: false } : null;
    if (typeof value !== 'string') return null;
    let cell = value.trim();
    const negative = cell.startsWith('(') && cell.endsWith(')');
    if (negative) cell = cell.slice(1, -1).trim();
    const percent = cell.endsWith('%');
    if (percent) cell = cell.slice(0, -1).trim();
    cell = cell.replace(/^([+-]?)\$/u, '$1').trim();
    if (!rawNumberPattern.test(cell)) return null;
    const number = Number(cell.replace(/,/g, ''));
    return Number.isFinite(number) ? { value: negative ? -Math.abs(number) : number, percent } : null;
  }

  function sourceColumnCatalog() {
    const fields = new Map();
    const pendingByLayout = new WeakMap();

    function observe(layout, row) {
      if (!pendingByLayout.has(layout)) {
        const pending = [];
        for (const descriptor of layout.values()) {
          if (!fields.has(descriptor.key)) fields.set(descriptor.key, {
            key: descriptor.key, label: descriptor.label, isText: false, percentHint: false, samples: 0
          });
          const profile = fields.get(descriptor.key);
          profile.isText ||= descriptor.isText;
          profile.percentHint ||= descriptor.percentHint;
          pending.push({ profile, index: descriptor.index, samples: 0 });
        }
        pendingByLayout.set(layout, pending);
      }

      const pending = pendingByLayout.get(layout);
      for (let i = pending.length - 1; i >= 0; i--) {
        const sample = pending[i];
        const { profile, index } = sample;
        if (!profile.isText && sample.samples < rawSampleLimit) {
          const value = row[index];
          const cleaned = typeof value === 'string' ? value.trim() : value;
          if (cleaned == null || cleaned === '' || (typeof cleaned === 'string' && unavailableCell.test(cleaned))) continue;
          const parsed = parseSourceNumber(cleaned);
          if (!parsed || (typeof cleaned === 'string' && /^[+-]?0\d+$/.test(cleaned))) profile.isText = true;
          else {
            profile.samples++;
            sample.samples++;
            profile.percentHint ||= parsed.percent;
            if (sample.samples < rawSampleLimit) continue;
          }
        }
        pending[i] = pending.at(-1);
        pending.pop();
      }
    }

    function list() {
      return [...fields.values()].map(({ key, label, isText, samples, percentHint }) => ({
        key, label, type: isText ? 'text' : percentHint ? 'percent' : samples ? 'number' : 'text'
      })).sort((left, right) => left.label.localeCompare(right.label, undefined, { numeric: true }));
    }

    return { observe, list };
  }

  function identifyDepartment(value) {
    const retail = /\bretail\b/i.test(text(value));
    const referral = /\breferral\b/i.test(text(value));
    return retail === referral ? '' : retail ? 'retail' : 'referral';
  }

  function createWeeklyReader(rawHeader, sheetName) {
    const kpis = root.CoachToolsKpis;
    const headings = rawHeader.map(text);
    const column = indexedColumns(headings);
    const nameIndex = column(weeklyNameHeaders);
    const dateIndex = column(['date', 'week']);
    const teamIndex = column(['sheet', 'team', 'coach']);
    const idIndex = column(idHeaders);
    if (nameIndex < 0 || dateIndex < 0 || teamIndex < 0) return () => null;
    const layout = columnLayout(headings);
    const numeric = [...new Map(headings.map((title, index) => [title, index]))]
      .filter(([title]) => countHeader.test(title));
    return row => {
      const name = text(row[nameIndex]);
      if (!name || kpis.isTotalName(name)) return null;
      const day = kpis.ymd(kpis.parseDate(row[dateIndex]));
      const team = text(row[teamIndex] ?? sheetName);
      if (!day || !team) return null;
      const values = Object.create(null);
      for (const [title, index] of numeric) {
        const value = kpis.toNumRaw(row[index]);
        if (Number.isFinite(value)) values[title] = value;
      }
      return { name, team, day, id: text(row[idIndex]), values, headings, layout, cells: row };
    };
  }

  function createQaReader(rawHeader) {
    const kpis = root.CoachToolsKpis;
    const column = indexedColumns(rawHeader);
    const nameIndex = column(qaNameHeaders);
    const dateIndex = column(qaDateHeaders);
    const scoreIndex = column(qaScoreHeaders);
    const teamIndex = column(['team', 'sheet', 'group', 'dock']);
    const idIndex = column(idHeaders);
    const departmentIndex = column(['department', 'businessunit']);
    if (nameIndex < 0 || dateIndex < 0 || scoreIndex < 0) return () => null;
    return row => {
      const name = text(row[nameIndex]);
      if (!name || kpis.isTotalName(name)) return null;
      const day = kpis.ymd(kpis.parseDate(row[dateIndex]));
      const score = kpis.normPct(row[scoreIndex]);
      if (!day || !Number.isFinite(score)) return null;
      return { name, day, score, id: text(row[idIndex]), team: text(row[teamIndex]), department: identifyDepartment(row[departmentIndex]) };
    };
  }

  function datasetVersion(adapter, type) {
    const version = adapter.getVersion?.(type);
    return version ? JSON.stringify([version.datasetId, version.version, version.scopedFingerprint, version.fingerprint]) : '';
  }

  async function readSource(adapter, type, options) {
    const { signal, scoped, reader, legacyRows, accept, report, phase, label, start, end } = options;
    const readers = new Map();
    const version = datasetVersion(adapter, type);
    let processed = 0;
    let total = 0;
    let streamed = false;
    report({ phase, label, fraction: start });
    await yieldWork(signal);
    for await (const chunk of adapter.streamRows(type, { signal, includeHeaders: false })) {
      signal?.throwIfAborted();
      streamed = true;
      const header = Array.isArray(chunk.header) ? chunk.header : [];
      if (!readers.has(chunk.sheetName)) readers.set(chunk.sheetName, reader(header, chunk.sheetName));
      const parse = readers.get(chunk.sheetName);
      // Scoped streams already strip the header and preamble. Unscoped chunks
      // keep physical offsets even when includeHeaders is false.
      const first = scoped || !Number.isInteger(chunk.headerRow) ? 0 : Math.max(0, chunk.headerRow - chunk.rowStart + 1);
      const rowCount = chunk.rows.length;
      total = scoped ? 0 : Math.max(total, Number(chunk.metadata?.rowCount) || 0);
      if (!header.length || first >= rowCount) continue;
      for (let offset = first; offset < rowCount; offset += batchSize) {
        const limit = Math.min(rowCount, offset + batchSize);
        for (let index = offset; index < limit; index++) {
          const row = chunk.rows[index];
          if (!Array.isArray(row)) continue;
          const item = parse(row);
          if (item) accept(item);
        }
        processed += limit - offset;
        const chunks = Number(chunk.metadata?.chunkCount) || 0;
        const portion = total ? processed / total
          : chunks ? (chunk.index + limit / rowCount) / chunks : 0;
        report({ phase, label, processed, total: total ? Math.max(total, processed) : 0,
          fraction: start + Math.min(0.99, portion) * (end - start) });
        await yieldWork(signal);
      }
    }
    // Imported workbooks use the stream above. A missing pointer or an old
    // non-workbook dock can still use the shared compatibility reader.
    if (!streamed && (!scoped || !version) && typeof adapter.get === 'function') {
      const fallback = await adapter.get(type, { signal });
      signal?.throwIfAborted();
      if (fallback) {
        const rows = legacyRows(fallback);
        if (rows.length) {
          total = rows.length;
          for (let offset = 0; offset < rows.length; offset += batchSize) {
            const limit = Math.min(rows.length, offset + batchSize);
            for (let index = offset; index < limit; index++) accept(rows[index]);
            processed = limit;
            report({ phase, label, processed, total, fraction: start + (processed / total) * (end - start) });
            await yieldWork(signal);
          }
        }
      }
    }
    if (version && datasetVersion(adapter, type) !== version) {
      throw new Error('A KPI source was updated during loading. Retry to load its current data.');
    }
    report({ phase, label, processed, total: scoped || !total ? 0 : Math.max(total, processed), fraction: end });
  }

  function weeklyCollector() {
    const kpis = root.CoachToolsKpis;
    const identified = new Map();
    const byNameAndTeam = new Map();
    const anonymous = new Map();
    const sourceHeadings = Object.create(null);
    const seenHeadings = new WeakSet();
    const ratioColumns = new Map();
    const rawCatalog = sourceColumnCatalog();

    function accept(item) {
      const { name, team, id, day, values, headings, layout, cells } = item;
      if (!seenHeadings.has(headings)) {
        seenHeadings.add(headings);
        for (const title of headings) sourceHeadings[title] = null;
      }
      for (const title of Object.keys(values)) {
        if (rateHeader.test(title)) continue;
        const columnKey = kpis.normHdr(title);
        if (!ratioColumns.has(columnKey)) ratioColumns.set(columnKey, { key: columnKey, label: title, columns: new Set() });
        ratioColumns.get(columnKey).columns.add(title);
      }
      rawCatalog.observe(layout, cells);
      const group = identityGroup(name, team);
      const idKey = key(id);
      const records = idKey ? identified : anonymous;
      const recordKey = idKey || group;
      if (!records.has(recordKey)) records.set(recordKey, newPerson(name, id, team));
      const person = records.get(recordKey);
      recordAlias(person, name);
      person.weekly.push({ day, team, name, id, values, layout, cells });
      if (idKey) {
        if (!byNameAndTeam.has(group)) byNameAndTeam.set(group, new Set());
        byNameAndTeam.get(group).add(person);
      }
    }

    async function finish(signal) {
      const people = [...identified.values()];
      let merged = 0;
      for (const [group, person] of anonymous) {
        const possible = byNameAndTeam.get(group);
        if (!possible?.size) people.push(person);
        else if (possible.size === 1) {
          const known = possible.values().next().value;
          for (const row of person.weekly) {
            known.weekly.push(row);
            if (++merged % batchSize === 0) await yieldWork(signal);
          }
        }
        if (++merged % batchSize === 0) await yieldWork(signal);
      }
      return { people, fieldMap: kpis.buildFieldMap([sourceHeadings]), ratioColumns, rawFields: rawCatalog.list() };
    }

    return { accept, finish };
  }

  function qualityCollector(people, mode) {
    const allowUnclassified = people.length === 0;
    const matcher = root.KpiNameMatcher.createMatcher(people, { suggestSpelling: false });
    const teams = new Map();
    const teamMatchers = new Map();
    const knownTargets = new Map();
    const qualityOnly = new Map();
    for (const person of people) {
      const team = key(person.team);
      if (!teams.has(team)) teams.set(team, []);
      teams.get(team).push(person);
    }

    function target(item) {
      const result = matcher.match(item);
      if (result.match) return result.match.person;
      const team = key(item.team);
      if (result.candidates.length > 1 && !item.id && team && teams.has(team)) {
        if (!teamMatchers.has(team)) {
          teamMatchers.set(team, root.KpiNameMatcher.createMatcher(teams.get(team), { suggestSpelling: false }));
        }
        const scoped = teamMatchers.get(team).match(item);
        if (scoped.match) return scoped.match.person;
      }
      if (result.status === 'review' || (!allowUnclassified && item.department !== mode)) return null;
      const group = item.id ? 'id:' + key(item.id) : identityGroup(item.name, item.team);
      if (!qualityOnly.has(group)) qualityOnly.set(group, newPerson(item.name, item.id, item.team));
      const person = qualityOnly.get(group);
      recordAlias(person, item.name);
      return person;
    }

    function find(item) {
      if (item.department && item.department !== mode) return null;
      const group = JSON.stringify([key(item.name), key(item.id), key(item.team), item.department]);
      if (!knownTargets.has(group)) knownTargets.set(group, target(item));
      return knownTargets.get(group);
    }

    return { find, people: () => [...people, ...Array.from(qualityOnly.values()).filter(person => person.quality.length)] };
  }

  function teamOnDate(person, day) {
    let latest = '';
    let team = '';
    for (const row of person.weekly) {
      if (row.day > day || row.day < latest) continue;
      if (row.day > latest) {
        latest = row.day;
        team = key(row.team);
      } else if (team !== key(row.team)) {
        team = '';
      }
    }
    return team;
  }

  function distributeQuality(collectors, item) {
    const matches = collectors.map(collector => collector.find(item)).filter(Boolean);
    let targets = matches.filter(person => person.weekly.length);
    if (!targets.length) targets = matches;
    if (targets.length > 1 && targets.some(person => person.weekly.length)) {
      const id = key(item.id);
      const verified = id ? targets.filter(person => key(person.id) === id) : [];
      if (verified.length) targets = verified;
      const ids = new Set(targets.map(person => key(person.id)).filter(Boolean));
      const teams = new Set(targets.map(person => teamOnDate(person, item.day)));
      const sameId = ids.size === 1 && targets.every(person => person.id);
      const sameTeam = teams.size === 1 && !teams.has('') && ids.size < 2;
      if (targets.length > 1 && !sameId && !sameTeam) {
        const qaTeam = key(item.team);
        const byTeam = qaTeam ? targets.filter(person => teamOnDate(person, item.day) === qaTeam) : [];
        targets = byTeam.length === 1 ? byTeam : [];
      }
    }
    const quality = { day: item.day, score: item.score };
    for (const person of targets) person.quality.push(quality);
  }

  function legacyWeekly(dock) {
    const kpis = root.CoachToolsKpis;
    const readers = new Map();
    return kpis.canonicalizeStatRows(dock).map(row => {
      const headings = Object.keys(row).filter(heading => heading !== '_d');
      const signature = JSON.stringify([row.Sheet, headings]);
      if (!readers.has(signature)) readers.set(signature, createWeeklyReader(headings, row.Sheet));
      return readers.get(signature)(headings.map(key => row[key]));
    }).filter(Boolean);
  }

  function legacyQa(dock) {
    const kpis = root.CoachToolsKpis;
    return kpis.canonicalizeQA(dock).map(row => ({
      name: text(kpis.pickFieldFromRow(row, qaNameHeaders)) || row.rep,
      team: text(kpis.pickFieldFromRow(row, ['team', 'sheet', 'group', 'dock'])),
      id: text(kpis.pickFieldFromRow(row, idHeaders)),
      department: identifyDepartment(kpis.pickFieldFromRow(row, ['department', 'businessunit'])),
      day: kpis.ymd(row.startDate),
      score: row.score
    }));
  }

  async function section({ people, mode, fieldMap, ratioColumns, rawFields }, signal) {
    const kpis = root.CoachToolsKpis;
    people.sort((a, b) => a.name.localeCompare(b.name) || a.team.localeCompare(b.team) || a.id.localeCompare(b.id));
    const ratioFields = [...ratioColumns.values()].map(({ key, label }) => ({ key, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const fieldTypes = new Map(rawFields.map(field => [field.key, field.type]));
    let start = '';
    let end = '';
    let processed = 0;
    const rosterRows = [];
    for (const person of people) {
      for (const rows of [person.weekly, person.quality]) {
        for (const row of rows) {
          if (rows === person.weekly) rosterRows.push({
            day: row.day, team: row.team, name: row.name, id: row.id || person.id, person
          });
          if (!start || row.day < start) start = row.day;
          if (!end || row.day > end) end = row.day;
          if (++processed % (batchSize * 4) === 0) await yieldWork(signal);
        }
      }
    }

    function inRange(day, from, through) {
      return (!from || day >= from) && (!through || day <= through);
    }

    function values(person, from, through) {
      const weekly = person.weekly.filter(row => inRange(row.day, from, through)).map(row => row.values);
      const quality = person.quality.filter(row => inRange(row.day, from, through));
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
        if (!field || !weekly.some(row => Number.isFinite(row[field]))) totals[metric] = NaN;
      }
      return { ...totals, callQuality: kpis.mean(quality.map(row => row.score)) };
    }

    function valueAt(row, columns) {
      for (const column of columns) {
        if (Number.isFinite(row[column])) return row[column];
      }
      return NaN;
    }

    function ratio(person, from, through, numerator, denominator) {
      const topColumns = ratioColumns.get(numerator)?.columns;
      const bottomColumns = ratioColumns.get(denominator)?.columns;
      if (!topColumns || !bottomColumns) return NaN;
      let totalNumerator = 0;
      let totalDenominator = 0;
      for (const row of person.weekly) {
        if (!inRange(row.day, from, through)) continue;
        const top = valueAt(row.values, topColumns);
        const bottom = valueAt(row.values, bottomColumns);
        if (!Number.isFinite(top) || !Number.isFinite(bottom)) continue;
        totalNumerator += top;
        totalDenominator += bottom;
      }
      return totalDenominator > 0 ? totalNumerator / totalDenominator : NaN;
    }

    function raw(person, from, through, field, aggregation = 'auto') {
      const type = fieldTypes.get(field);
      if (!type) return undefined;
      const latestOnly = type === 'text' || aggregation === 'latest';
      const average = aggregation === 'average' || (aggregation === 'auto' && type === 'percent');
      let latestDay = '';
      let latest;
      let total = 0;
      let count = 0;
      for (const row of person.weekly) {
        if (!inRange(row.day, from, through) || (latestOnly && row.day < latestDay)) continue;
        const index = row.layout?.get(field)?.index;
        if (index === undefined) continue;
        const cell = row.cells[index];
        let value;
        if (type === 'text') {
          if (cell == null) continue;
          value = Object.prototype.toString.call(cell) === '[object Date]' ? kpis.ymd(cell) : text(cell);
          if (!value) continue;
        } else {
          const parsed = parseSourceNumber(cell);
          if (!parsed || (parsed.percent && type !== 'percent')) continue;
          value = type === 'percent' && (parsed.percent || Math.abs(parsed.value) > 1)
            ? parsed.value / 100
            : parsed.value;
        }
        if (latestOnly) {
          latest = value;
          latestDay = row.day;
        } else {
          total += value;
          count++;
        }
      }
      if (latestOnly) return latest;
      if (!count || !Number.isFinite(total)) return undefined;
      return average ? total / count : total;
    }

    return { metrics: kpis.KPI_DEFS[mode], people, rosterRows, start, end, values, ratioFields, ratio, rawFields, raw };
  }

  async function loadMany(requested, { signal, onProgress: report = () => {} } = {}) {
    const selected = [...new Set(requested)];
    if (!selected.length || selected.some(mode => !Object.hasOwn(modes, mode))) {
      throw new Error('Choose Retail or Referral for the KPI load.');
    }
    const adapter = root.CoachToolsAppData;
    if (!adapter?.streamRows) throw new Error('The shared KPI data reader did not initialize.');
    report({ phase: 'opening', label: 'Opening shared KPI data', fraction: 0.02 });
    await yieldWork(signal);
    await adapter.ready?.({ signal });
    signal?.throwIfAborted();
    const scope = adapter.getScopeKey?.() || 'all';
    const scoped = scope !== 'all';
    const versions = new Map([...selected.map(mode => modes[mode].source), 'qa']
      .map(source => [source, datasetVersion(adapter, source)]));
    const latestWeeklyProgress = selected.length === 1 ? 0.47 : 0.63;
    const unit = (latestWeeklyProgress - 0.06) / selected.length;
    const docks = [];
    for (const [index, mode] of selected.entries()) {
      const { source, label } = modes[mode];
      const start = 0.06 + index * unit;
      const end = start + unit;
      const weekly = weeklyCollector();
      await readSource(adapter, source, {
        reader: createWeeklyReader, legacyRows: legacyWeekly, accept: weekly.accept, phase: 'weekly',
        label, start, end: end - 0.02, signal, scoped, report
      });
      report({ phase: 'prepare', label: 'Indexing representatives', fraction: end });
      await yieldWork(signal);
      const dock = await weekly.finish(signal);
      docks.push({ ...dock, mode, quality: qualityCollector(dock.people, mode) });
    }
    const collectors = docks.map(dock => dock.quality);
    await readSource(adapter, 'qa', {
      reader: createQaReader, legacyRows: legacyQa, phase: 'qa',
      accept: collectors.length === 1
        ? item => collectors[0].find(item)?.quality.push({ day: item.day, score: item.score })
        : item => distributeQuality(collectors, item),
      label: 'Reading Call Quality evaluations', start: latestWeeklyProgress + 0.03, end: 0.94, signal, scoped, report
    });
    report({ phase: 'prepare', label: 'Preparing KPI coverage and columns', fraction: 0.97 });
    await yieldWork(signal);
    const views = {};
    for (const dock of docks) {
      views[dock.mode] = await section({ ...dock, people: dock.quality.people() }, signal);
    }
    signal?.throwIfAborted();
    if ((adapter.getScopeKey?.() || 'all') !== scope) throw new DOMException('KPI data scope changed.', 'AbortError');
    if ([...versions].some(([source, version]) => version && version !== datasetVersion(adapter, source))) {
      throw new Error('A KPI source was updated during loading. Retry to load its current data.');
    }
    report({ phase: 'ready', label: 'KPI data ready', fraction: 1 });
    return views;
  }

  async function load(mode, options) {
    return (await loadMany([mode], options))[mode];
  }

  root.CoachToolsKpiMatchData = { load, loadMany };
})(globalThis);
