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
    if (!data.reps.length) throw Error('No reps found. Expand the coach rows and export again.');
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

  function join(kpi, wipers) {
    const issues = [], used = new Set();
    for (const data of [kpi, wipers]) {
      for (const item of data.skipped) issues.push({ ...item, source: data.kind });
    }
    // Never match by row order or assign the same Wipers measurements twice.
    function combine(list, identify) {
      const left = groupBy(kpi[list], identify), right = groupBy(wipers[list], identify);
      return kpi[list].map(item => {
        const id = identify(item);
        const matches = right.get(id) || [];
        if (left.get(id).length !== 1 || matches.length > 1 || !matches.length) {
          const reason = !matches.length ? 'No Wipers row' : 'Repeated name';
          issues.push({ ...item, source: 'kpi', reason });
          return { ...item, reason };
        }
        const match = matches[0];
        used.add(match);
        return { ...item, stats: { ...item.stats, ...match.stats }, wipersRow: match.row };
      });
    }
    const coaches = combine('coaches', item => key(item.coach));
    const reps = combine('reps', item => pairKey(item.coach, item.name));
    for (const item of [...wipers.coaches, ...wipers.reps]) {
      if (!used.has(item)) issues.push({ ...item, source: 'wipers', reason: 'Unlinked Wipers row' });
    }
    return { reps, coaches, managers: kpi.managers, issues, matched: reps.filter(r => r.wipersRow).length,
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

  return { metrics, modes, defaultViews, key, parseRows, parseWorkbook, join, ranks };
});

