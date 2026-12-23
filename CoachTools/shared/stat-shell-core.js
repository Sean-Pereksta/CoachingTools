(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StatShell = factory();
})(globalThis, function () {
  'use strict';

  // The source labels are also stable preference keys. Keep the export order here.
  const metrics = [
    ['Appt Rate', 'Appt rate'],
    ['Commercial Appointment Rate', 'Commercial AR'],
    ['Commercial Appointments', 'Commercial appts'],
    ['Commercial Opportunities', 'Commercial opps'],
    ['Consumer Appointment Rate', 'Consumer AR'],
    ['Consumer Appointments', 'Consumer appts'],
    ['Consumer Opportunities', 'Consumer opps'],
    ['ITAC ACCEPTED', 'ITAC accepted'],
    ['ITAC OFFERED', 'ITAC offered'],
    ['ITAC Rate', 'ITAC rate'],
    ['Insurance Appointment Rate', 'Insurance AR'],
    ['Insurance Appointments', 'Insurance appts'],
    ['Insurance Opportunities', 'Insurance opps'],
    ['Email Accepted', 'Email accepted'],
    ['Email Opportunities', 'Email opps'],
    ['Email Rate', 'Email rate'],
    ['SMS Accepted', 'SMS accepted'],
    ['SMS Opportunities', 'SMS opps'],
    ['SMS Rate', 'SMS rate'],
    ['Wipers Accepted VAPs', 'Wipers accepted'],
    ['Wipers Offered VAPs', 'Wipers offered'],
    ['Wipers Acceptance Rate', 'Wipers rate']
  ].map(([header, label], index) => ({
    header, label, number: index + 1, rate: /Rate$/.test(header),
    source: header.startsWith('Wipers') ? 'wipers' : 'kpi'
  }));

  const modes = ['Retail', 'Referral'];
  function defaultViews() {
    const goals = { 'Consumer Appointment Rate': 47, 'Commercial Appointment Rate': 85,
      'Insurance Appointment Rate': 92, 'Wipers Acceptance Rate': 23, 'SMS Rate': 75,
      'Email Rate': 85 };
    const views = { Retail: {}, Referral: {} };
    for (const { header } of metrics) {
      views.Retail[header] = { visible: !/^ITAC /.test(header), goal: goals[header] ?? null };
      const shared = /^(ITAC|Email|SMS|Wipers) /.test(header);
      views.Referral[header] = { visible: shared, goal: shared ? goals[header] ?? null : null };
    }
    return views;
  }

  const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  const key = value => clean(value).normalize('NFKC').toLowerCase();
  const total = value => /^(?:grand )?total$/i.test(clean(value));
  const named = value => !!clean(value) && !total(value);
  const pairKey = (coach, rep) => JSON.stringify([key(coach), key(rep)]);

  function numeric(value, rate) {
    const s = clean(value).replace(/,/g, '');
    if (!s) return null;
    const n = Number(s.replace(/%$/, ''));
    if (!Number.isFinite(n)) return null;
    // Raw Excel percent cells contain fractions. Text exports may include a % sign.
    if (!rate) return n;
    return Number((!s.endsWith('%') && Math.abs(n) <= 1 ? n * 100 : n).toFixed(10));
  }

  function layout(row) {
    const labels = row.map(key);
    const columns = metrics.map(m => ({ ...m, col: labels.indexOf(key(m.header)) }))
      .filter(m => m.col >= 0);
    const coach = labels.indexOf('coach_full_name');
    const rep = labels.indexOf('employee_full_name');
    const wipers = columns.filter(m => m.source === 'wipers');
    if (coach >= 0 && rep >= 0 && wipers.length) return { kind: 'wipers', coach, rep, columns: wipers };
    const kpi = columns.filter(m => m.source === 'kpi');
    if (kpi.length < 2) return null;
    // In the KPI crosstab the four cells before the first measure have no headers.
    const start = Math.min(...kpi.map(m => m.col));
    if (start < 4) return null;
    return { kind: 'kpi', manager: start - 4, coach: start - 3, rep: start - 2,
      period: start - 1, columns: kpi };
  }

  function parseRows(rows, sheetName = '') {
    let spec;
    const head = rows.findIndex(row => (spec = layout(row)) != null);
    if (!spec) return null;
    const { kind, columns } = spec;
    const reps = [], coaches = [], managers = [], skipped = [], periods = new Set();
    let manager = '', coach = '';
    for (let index = head + 1; index < rows.length; index++) {
      const cells = rows[index];
      const mgrName = clean(cells[spec.manager]);
      const coachName = clean(cells[spec.coach]);
      const rep = clean(cells[spec.rep]);
      const period = clean(cells[spec.period]);
      if (!mgrName && !coachName && !rep) continue;
      if ([mgrName, coachName, rep].some(name => key(name) === 'grand total')) {
        manager = coach = '';
        continue;
      }
      if (key(cells[columns[0].col]) === key(columns[0].header)) continue;
      if (named(mgrName)) {
        if (key(mgrName) !== key(manager)) coach = '';
        manager = mgrName;
      }
      if (named(coachName)) coach = coachName;
      const stats = {};
      for (const m of columns) stats[m.header] = numeric(cells[m.col], m.rate);
      const row = index + 1;
      if (named(rep)) {
        if (!coach || (kind === 'kpi' && !manager)) {
          skipped.push({ row, name: rep, coach, stats, reason: 'Missing team' });
          continue;
        }
        if (period && !total(period)) periods.add(period);
        reps.push({ row, name: rep, manager, coach, period, stats });
      } else if (named(coachName)) {
        coaches.push({ row, name: coach, manager, coach, stats });
      } else if (named(mgrName)) {
        coach = '';
        managers.push({ row, name: manager, manager, coach: '', stats });
      }
    }
    return { kind, sheetName, reps, coaches, managers, skipped, periods: [...periods],
      headers: columns.map(m => m.header) };
  }

  function parseWorkbook(XLSX, book) {
    const tables = [];
    for (const name of book.SheetNames) {
      const sheet = book.Sheets[name];
      if (!sheet || !sheet['!ref']) continue;
      const range = XLSX.utils.decode_range(sheet['!ref']);
      range.s = { r: 0, c: 0 };
      const data = parseRows(XLSX.utils.sheet_to_json(sheet, {
        range, header: 1, raw: true, blankrows: true, defval: null
      }), name);
      if (data) tables.push(data);
    }
    if (tables.length > 1) throw Error('Multiple scorecards found. Use a single export per workbook.');
    if (!tables.length) throw Error('No scorecard headers found. Use the original KPI or Wipers export.');
    const data = tables[0];
    if (!data.reps.length && !(data.kind === 'wipers' && data.coaches.length)) {
      throw Error('No reps found. Expand the coach rows and export again.');
    }
    if (data.periods.length > 1) throw Error('Multiple KPI periods found. Export one period for the comparison.');
    return data;
  }

  function groupBy(rows, identify) {
    const map = new Map();
    for (const item of rows) {
      const id = identify(item);
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(item);
    }
    return map;
  }

  const accepted = 'Wipers Accepted VAPs', offered = 'Wipers Offered VAPs', rate = 'Wipers Acceptance Rate';

  function validCounts(stats) {
    return Number.isSafeInteger(stats[accepted]) && Number.isSafeInteger(stats[offered]) &&
      stats[accepted] >= 0 && stats[accepted] <= stats[offered];
  }

  function pooledCounts(rows) {
    let a = 0, o = 0;
    for (const { stats } of rows) {
      a += stats[accepted];
      o += stats[offered];
    }
    return { [accepted]: rows.length ? a : null, [offered]: rows.length ? o : null,
      [rate]: o ? Number((100 * a / o).toFixed(10)) : null };
  }

  // Rebuild the roster from this KPI import only. A Wipers coach has no manager
  // column, so a name mapped to more than one KPI manager cannot be assigned.
  function teamWipers(kpi, wipers, used, issues) {
    const byCoach = item => key(item.coach);
    const owners = new Map(), rosters = new Map(), linked = new Map();
    for (const item of [...kpi.coaches, ...kpi.reps]) {
      const id = byCoach(item), manager = key(item.manager);
      if (!id || !manager) continue;
      if (!rosters.has(manager)) rosters.set(manager, new Map());
      const roster = rosters.get(manager);
      if (!roster.has(id)) roster.set(id, item);
      if (!owners.has(id)) owners.set(id, manager);
      else if (owners.get(id) !== manager) owners.set(id, null);
    }
    const totals = groupBy(wipers.coaches, byCoach), people = groupBy(wipers.reps, byCoach);
    for (const roster of rosters.values()) {
      for (const [id, item] of roster) {
        const matches = totals.get(id) || [], reps = people.get(id) || [];
        const source = matches[0];
        let result;
        if (!owners.get(id)) result = { reason: 'Coach under multiple KPI managers' };
        else if (matches.length > 1) result = { reason: 'Multiple Wipers coach totals' };
        else if (source && validCounts(source.stats)) {
          // A subtotal already includes all reps. Never add their values again.
          used.add(source);
          result = { stats: { ...source.stats, [rate]: source.stats[offered]
            ? source.stats[rate] ?? pooledCounts([source])[rate] : null }, wipersRow: source.row };
        } else if (!reps.length) {
          result = { reason: source ? 'Incomplete Wipers counts' : 'No Wipers row' };
        } else if (new Set(reps.map(r => key(r.name))).size !== reps.length ||
          !reps.every(r => validCounts(r.stats))) {
          result = { reason: 'Repeated or incomplete Wipers rep rows' };
        } else {
          const pooled = pooledCounts(reps);
          // A surviving count on a partial subtotal must agree with the rep rows.
          if (source && [accepted, offered].some(h => source.stats[h] != null && source.stats[h] !== pooled[h])) {
            result = { reason: 'Coach and rep Wipers counts disagree' };
          } else {
            result = { stats: pooled, wipersFromReps: true };
            if (source) used.add(source);
          }
        }
        if (result.reason) {
          issues.push({ ...item, source: 'kpi', reason: result.reason });
          // A source rate alone can still be displayed for its coach, but cannot
          // be weighted with other coaches without both counts.
          if (owners.get(id) && matches.length === 1) {
            used.add(source);
            result.stats = source.stats;
            result.wipersRow = source.row;
          }
        }
        linked.set(id, result);
      }
    }
    const coaches = kpi.coaches.map(item => {
      const id = byCoach(item), match = linked.get(id);
      if (!match || !item.manager) return { ...item, reason: 'Missing KPI manager' };
      if (rosters.get(key(item.manager)).get(id) !== item) {
        const reason = 'Repeated KPI coach row';
        issues.push({ ...item, source: 'kpi', reason });
        return { ...item, reason };
      }
      return { ...item, ...match, stats: { ...item.stats, ...match.stats } };
    });
    const managers = kpi.managers.map(item => {
      const roster = rosters.get(key(item.name));
      const matches = roster ? [...roster.keys()].map(id => linked.get(id)).filter(row => !row.reason) : [];
      return { ...item, stats: { ...item.stats, ...pooledCounts(matches) },
        wipersCoverage: { matched: matches.length, total: roster?.size || 0 } };
    });
    return { coaches, managers };
  }

  function join(kpi, wipers) {
    const issues = [], used = new Set();
    for (const data of [kpi, wipers]) {
      for (const item of data.skipped) issues.push({ ...item, source: data.kind });
    }
    const { coaches, managers } = teamWipers(kpi, wipers, used, issues);
    // Never match by row order or assign the same Wipers measurements twice.
    const identify = item => pairKey(item.coach, item.name);
    const left = groupBy(kpi.reps, identify), right = groupBy(wipers.reps, identify);
    const reps = kpi.reps.map(item => {
      const id = identify(item);
      const matches = right.get(id) || [];
      if (left.get(id).length !== 1 || matches.length !== 1) {
        const reason = !matches.length ? 'No Wipers row' : 'Repeated name';
        issues.push({ ...item, source: 'kpi', reason });
        return { ...item, reason };
      }
      const match = matches[0];
      used.add(match);
      return { ...item, stats: { ...item.stats, ...match.stats }, wipersRow: match.row };
    });
    for (const item of [...wipers.coaches, ...wipers.reps]) {
      if (!used.has(item)) issues.push({ ...item, source: 'wipers', reason: 'Unlinked Wipers row' });
    }
    return { reps, coaches, managers, issues, matched: reps.filter(r => r.wipersRow).length,
      period: kpi.periods[0] || '', headers: [...kpi.headers, ...wipers.headers] };
  }

  function ranks(rows, header, lowerBetter = false) {
    const values = rows.filter(r => Number.isFinite(r.stats[header]))
      .sort((a, b) => (a.stats[header] - b.stats[header]) * (lowerBetter ? 1 : -1));
    const result = new Map();
    let position;
    values.forEach((row, i) => {
      if (!i || row.stats[header] !== values[i - 1].stats[header]) position = i + 1;
      result.set(row, position);
    });
    return result;
  }

  const countFields = new Map([
    ['Commercial Appointment Rate', ['Commercial Appointments', 'Commercial Opportunities']],
    ['Consumer Appointment Rate', ['Consumer Appointments', 'Consumer Opportunities']],
    ['Insurance Appointment Rate', ['Insurance Appointments', 'Insurance Opportunities']],
    ['Email Rate', ['Email Accepted', 'Email Opportunities']],
    ['SMS Rate', ['SMS Accepted', 'SMS Opportunities']],
    ['ITAC Rate', ['ITAC ACCEPTED', 'ITAC OFFERED']],
    [rate, [accepted, offered]]
  ]);

  // Pair the displayed rate with source counts, never counts inferred from a rounded rate.
  function rateCounts(stats, header) {
    if (header === 'Appt Rate') {
      const parts = ['Commercial', 'Consumer', 'Insurance'].map(group =>
        rateCounts(stats, group + ' Appointment Rate'));
      if (parts.includes(null)) return null;
      return [0, 1].map(i => parts.reduce((sum, part) => sum + part[i], 0));
    }
    const counts = countFields.get(header)?.map(h => stats[h]);
    return counts?.every(n => Number.isSafeInteger(n) && n >= 0) ? counts : null;
  }

  const teamId = row => pairKey(row.manager, row.coach);
  const opportunityFields = ['Consumer Opportunities', 'Commercial Opportunities', 'Insurance Opportunities'];

  function aggregateKpi(rows, subtotal = {}) {
    const stats = {};
    for (const { header, source, rate } of metrics) {
      if (source !== 'kpi' || rate) continue;
      const values = rows.map(r => r.stats[header]).filter(Number.isFinite);
      stats[header] = values.length ? values.reduce((a, b) => a + b, 0) : null;
    }
    for (const [field, value] of Object.entries(subtotal)) {
      if (value != null) stats[field] = value;
    }
    for (const { header, source, rate } of metrics) {
      if (source !== 'kpi' || !rate || subtotal[header] != null) continue;
      const pair = rateCounts(stats, header);
      stats[header] = pair?.[1] ? Number((100 * pair[0] / pair[1]).toFixed(10)) : null;
    }
    return stats;
  }

  // Prefer each KPI subtotal. Expanded exports may only have names and rep rows.
  function buildRoster(kpi, wipers) {
    const teams = groupBy(kpi.reps, teamId);
    const coaches = new Map(), managers = new Map();
    for (const row of kpi.managers) managers.set(key(row.name), row);
    const subtotals = new Set(kpi.coaches);
    for (const row of [...kpi.coaches, ...kpi.reps]) {
      const id = teamId(row);
      if (coaches.has(id)) continue;
      const members = teams.get(id) || [];
      const subtotal = subtotals.has(row) ? row.stats : {};
      const stats = aggregateKpi(members, subtotal);
      const counts = opportunityFields.map(field => stats[field]);
      const total = counts.every(n => Number.isFinite(n) && n >= 0)
        ? counts.reduce((a, b) => a + b, 0) : null;
      coaches.set(id, { ...row, name: row.coach, stats, id,
        share: total ? 100 * counts[0] / total : null });
      if (row.manager && !managers.has(key(row.manager))) {
        managers.set(key(row.manager), { row: row.row, manager: row.manager, name: row.manager, coach: '', stats: {} });
      }
    }
    return join({ ...kpi, coaches: [...coaches.values()], managers: [...managers.values()] }, wipers);
  }

  function automaticMode(coach, threshold) {
    return coach.share != null && coach.share >= threshold ? 'Retail' : 'Referral';
  }

  function splitRoster(roster, mode, threshold = 20, overrides = new Map()) {
    const coaches = roster.coaches.filter(c => (overrides.get(c.id) ?? automaticMode(c, threshold)) === mode);
    const ids = new Set(coaches.map(c => c.id));
    const reps = roster.reps.filter(r => ids.has(teamId(r)));
    const byManager = groupBy(coaches, c => key(c.manager));
    const managers = roster.managers.map(manager => {
      const teams = byManager.get(key(manager.name)) || [];
      const linked = teams.filter(c => !c.reason && validCounts(c.stats));
      return { ...manager, stats: { ...aggregateKpi(teams), ...pooledCounts(linked) },
        wipersCoverage: { matched: linked.length, total: teams.length } };
    });
    return { ...roster, coaches, reps, managers };
  }

  return { buildRoster, automaticMode, splitRoster, metrics, modes, defaultViews, key, parseRows, parseWorkbook, join, ranks, rateCounts };
});

