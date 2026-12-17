'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('../vendor/xlsx.full.min.js');
const { parseWorkbook, join, ranks, metrics, defaultViews } = require('../shared/stat-shell-core.js');

// Exercise the same XLSX encoding, sparse cells and number formats as a file drop.
function parse(rows) {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([[], ['Reporting period'], [], ...rows]);
  XLSX.utils.book_append_sheet(book, sheet, 'Sheet 1');
  const bytes = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
  return parseWorkbook(XLSX, XLSX.read(bytes, { type: 'buffer' }));
}

const accepted = 'Wipers Accepted VAPs';
const offered = 'Wipers Offered VAPs';
const rate = 'Wipers Acceptance Rate';
test('pairs rates with source counts and only sums complete overall appointment data', () => {
  const { rateCounts } = require('../shared/stat-shell-core.js');
  const stats = {
    'Commercial Appointments': 1, 'Commercial Opportunities': 2,
    'Consumer Appointments': 0, 'Consumer Opportunities': 0,
    'Insurance Appointments': 6, 'Insurance Opportunities': 7,
    'SMS Accepted': 3, 'SMS Opportunities': 4, 'Email Accepted': 7, 'Email Opportunities': 8,
    'ITAC ACCEPTED': 2, 'ITAC OFFERED': 5, [accepted]: 4, [offered]: 17
  };
  assert.deepEqual(rateCounts(stats, 'Appt Rate'), [7, 9]);
  assert.deepEqual(rateCounts(stats, 'Consumer Appointment Rate'), [0, 0]);
  assert.deepEqual(rateCounts(stats, 'SMS Rate'), [3, 4]);
  assert.deepEqual(rateCounts(stats, 'Email Rate'), [7, 8]);
  assert.deepEqual(rateCounts(stats, 'ITAC Rate'), [2, 5]);
  assert.deepEqual(rateCounts(stats, rate), [4, 17]);
  assert.equal(rateCounts(stats, accepted), null);
  stats['Commercial Opportunities'] = null;
  assert.equal(rateCounts(stats, 'Appt Rate'), null);
});
const kpiHeaders = [
  'Appt Rate', 'Commercial Appointment Rate', 'Commercial Appointments',
  'Commercial Opportunities', 'Consumer Appointment Rate', 'Consumer Appointments',
  'Consumer Opportunities', 'ITAC ACCEPTED', 'ITAC OFFERED', 'ITAC Rate',
  'Insurance Appointment Rate', 'Insurance Appointments', 'Insurance Opportunities',
  'Email Accepted', 'Email Opportunities', 'Email Rate',
  'SMS Accepted', 'SMS Opportunities', 'SMS Rate'
];
const pct = n => ({ t: 'n', v: n, z: '0.0%' });
const rep = (name, value) => [null, null, null, name, 'Fiscal MTD', value];

function kpi(extra = []) {
  return parse([
    [null, null, null, null, null, ...kpiHeaders],
    [null, 'Grand Total', 'Total', 'Total', 'Total', '62%'],
    [null, 'North', 'Total', 'Total', 'Total', '70%'],
    [null, null, 'Red', 'Total', 'Total', '65%'],
    [...rep('Alex', pct(0.625)), '50.5%', '1,010', '2,000'],
    rep('Robin', '0%'),
    ...extra,
    [null, 'South', 'Total', 'Total', 'Total', '54%'],
    [null, null, 'Blue', 'Total', 'Total', '54%'],
    rep('Alex', '54%')
  ]);
}

function wipers(extra = []) {
  return parse([
    [null, 'COACH_FULL_NAME', 'EMPLOYEE_FULL_NAME', accepted, offered, rate],
    [null, 'Grand Total', 'Total', 10, 40, '25%'],
    [null, 'Blue', 'Total', 6, 20, '30%'],
    [null, null, 'Alex', 6, 20, pct(0.3)],
    [null, 'Red', 'Total', 4, 20, '20%'],
    [null, null, 'Robin', 0, 10, '0%'],
    [null, null, 'Alex', 4, 10, '40%'],
    ...extra
  ]);
}

test('distinguishes rollups from reps, carries hierarchy and preserves blanks and zeros', () => {
  const a = kpi(), b = wipers();
  assert.equal(a.kind, 'kpi');
  assert.equal(b.kind, 'wipers');
  assert.deepEqual(a.managers.map(r => r.name), ['North', 'South']);
  assert.deepEqual(a.coaches.map(r => r.name), ['Red', 'Blue']);
  assert.deepEqual(a.reps.map(r => [r.manager, r.coach, r.name]), [
    ['North', 'Red', 'Alex'], ['North', 'Red', 'Robin'], ['South', 'Blue', 'Alex']
  ]);
  assert.equal(b.coaches.length, 2);
  assert.equal(b.reps.length, 3);
  const stats = a.reps[0].stats;
  assert.equal(stats['Appt Rate'], 62.5);
  assert.equal(stats['Commercial Appointment Rate'], 50.5);
  assert.equal(stats['Commercial Appointments'], 1010);
  assert.equal(stats['Commercial Opportunities'], 2000);
  assert.ok(stats['ITAC Rate'] == null);
  assert.equal(a.reps[1].stats['Appt Rate'], 0);
});

test('joins by coach and rep despite reversed order and keeps coach totals distinct', () => {
  const result = join(kpi(), wipers());
  assert.equal(result.reps.length, 3);
  assert.equal(result.coaches.length, 2);
  const red = result.coaches.find(r => r.name === 'Red');
  assert.equal(red.stats[rate], 20);
  assert.equal(red.stats[offered], 20);
  const alex = result.reps.find(r => r.coach === 'Red' && r.name === 'Alex');
  assert.equal(alex.stats['Appt Rate'], 62.5);
  assert.equal(alex.stats[rate], 40);
  assert.equal(result.reps.find(r => r.coach === 'Blue').stats[rate], 30);
  assert.equal(result.reps.find(r => r.name === 'Robin').stats[accepted], 0);
});

test('keeps every KPI row but never guesses among duplicate or missing Wipers matches', () => {
  const a = kpi([rep('Robin', '13%'), rep('Casey', '33%')]);
  const b = wipers([[null, null, 'Alex', 7, 10, '70%']]);
  const { reps } = join(a, b);
  assert.equal(reps.length, 5);
  for (const row of reps.filter(r => r.coach === 'Red')) {
    assert.ok(row.stats[accepted] == null);
    assert.ok(row.stats[rate] == null);
  }
  assert.equal(reps.find(r => r.coach === 'Blue').stats[accepted], 6);
});

test('ranks ties equally, skips missing scores and supports lower-is-better', () => {
  const rows = [18, null, 0, 18, 7].map(value => ({ stats: { [accepted]: value } }));
  const high = ranks(rows, accepted), low = ranks(rows, accepted, true);
  assert.deepEqual(rows.map(r => high.get(r) ?? null), [1, null, 4, 1, 3]);
  assert.deepEqual(rows.map(r => low.get(r) ?? null), [3, null, 1, 3, 2]);
});

test('rejects a workbook without scorecard headers', () => {
  assert.throws(() => parse([['Name', 'Score'], ['Alex', 82]]));
});

test('keeps Retail and Referral selections and goals independent', () => {
  const { Retail, Referral } = defaultViews();
  const selected = prefs => metrics.filter(m => prefs[m.header].visible).map(m => m.number);
  assert.deepEqual(metrics.map(m => m.header), [...kpiHeaders, accepted, offered, rate]);
  assert.deepEqual(selected(Retail), [1,2,3,4,5,6,7,11,12,13,14,15,16,17,18,19,20,21,22]);
  assert.deepEqual(selected(Referral), [8,9,10,14,15,16,17,18,19,20,21,22]);
  for (const view of [Retail, Referral]) {
    assert.equal(view[rate].goal, 23);
    assert.equal(view['Email Rate'].goal, 85);
    assert.equal(view['SMS Rate'].goal, 75);
  }
  assert.equal(Retail['Consumer Appointment Rate'].goal, 47);
  assert.equal(Retail['Insurance Appointment Rate'].goal, 92);
  assert.equal(Retail['Commercial Appointment Rate'].goal, 85);
  assert.equal(Retail['Appt Rate'].goal, null);
  assert.equal(Referral['ITAC Rate'].goal, null);
  Retail[rate].goal = 30;
  assert.equal(Referral[rate].goal, 23);
});

test('matches normalized names, keeps unmapped rows for review and rejects mixed periods', () => {
  const a = kpi([rep('  Lee  Chen ', '10%')]);
  const b = wipers([[null,null,'lee CHEN',5,8,'62.5%'],[null,null,'Unknown',1,4,'25%']]);
  const result = join(a, b);
  assert.equal(result.reps.find(r => r.name === 'Lee Chen').stats[rate], 62.5);
  assert.equal(result.matched, 4);
  assert.ok(result.issues.some(i => i.source === 'wipers' && i.name === 'Unknown'));
  assert.throws(() => kpi([[null,null,null,'Sam','Last week',0.55]]), /period/i);
});

test('managers pool unique coach totals from KPI assignments in any Wipers order', () => {
  const a = kpi([
    [null, null, 'Gold', 'Total', 'Total', '60%'], rep('Jules', '25%'),
    [null, null, 'GOLD', 'Total', 'Total', '60%'], rep('Max', '90%')
  ]);
  const b = wipers([
    [null, '  gold ', 'Total', 6, 80, '7.5%'],
    [null, null, 'Jules', 4, 5, '80%'],
    [null, 'Not in KPI', 'Total', 99, 100, '99%']
  ]);
  const { managers, coaches } = join(a, b);
  assert.equal(coaches.filter(c => c.stats[accepted] === 6 && c.manager === 'North').length, 1);
  const [north, south] = managers;
  assert.deepEqual(north.wipersCoverage, { matched: 2, total: 2 });
  assert.deepEqual([north.stats[accepted], north.stats[offered], north.stats[rate]], [10, 100, 10]);
  assert.equal(north.stats['Appt Rate'], 70);
  assert.equal(south.stats[rate], 30);
  assert.equal(ranks(managers, rate).get(south), 1);
  assert.equal(a.managers[0].stats[accepted], undefined);
  // New KPI upload, same Wipers file. Gold no longer belongs to North.
  assert.equal(join(kpi(), b).managers[0].stats[accepted], 4);
});

test('reports partial coach coverage without inventing zeros for missing teams', () => {
  const a = kpi([[null, null, 'Gold', 'Total', 'Total', '60%'], rep('Jules', '25%')]);
  const b = parse([
    [null, 'COACH_FULL_NAME', 'EMPLOYEE_FULL_NAME', accepted, offered, rate],
    [null, 'Red', 'Total', 0, 0, null]
  ]);
  const { managers: [north, south], issues } = join(a, b);
  assert.deepEqual(north.wipersCoverage, { matched: 1, total: 2 });
  assert.deepEqual([north.stats[accepted], north.stats[offered], north.stats[rate]], [0, 0, null]);
  assert.deepEqual(south.wipersCoverage, { matched: 0, total: 1 });
  assert.deepEqual([south.stats[accepted], south.stats[offered], south.stats[rate]], [null, null, null]);
  assert.ok(issues.some(i => i.name === 'Gold' && i.reason === 'No Wipers row'));
});

test('retains standalone coach rates without guessing a manager denominator', () => {
  const b = parse([
    [null, 'COACH_FULL_NAME', 'EMPLOYEE_FULL_NAME', accepted, offered, rate],
    [null, 'Red', 'Total', null, null, '31%'],
    [null, 'Blue', 'Total', 7, 10, null]
  ]);
  const result = join(kpi(), b);
  assert.deepEqual(result.coaches.map(c => c.stats[rate]), [31, 70]);
  assert.deepEqual(result.managers.map(m => m.stats[rate]), [null, 70]);
});

test('does not assign a shared coach to two managers or count duplicate Wipers totals', () => {
  const a = kpi([[null, null, 'BLUE', 'Total', 'Total', '65%'], rep('Chris', '25%')]);
  const b = wipers([[null, ' Red ', 'Total', 4, 20, '20%']]);
  const { managers, issues } = join(a, b);
  assert.ok(managers.every(m => m.wipersCoverage.matched === 0 && m.stats[accepted] === null));
  assert.ok(issues.some(i => i.coach === 'Blue' && /multiple KPI managers/.test(i.reason)));
  assert.ok(issues.some(i => i.coach === 'Red' && /Multiple Wipers/.test(i.reason)));
});

test('falls back to rep counts only when the Wipers entries form a reliable team', () => {
  const a = kpi(), b = parse([
    [null, 'COACH_FULL_NAME', 'EMPLOYEE_FULL_NAME', accepted, offered, rate],
    [null, 'Red', 'Robin', 0, 10, '0%'],
    [null, 'Red', 'Alex', 3, 5, '60%'],
    [null, 'Blue', 'Total', null, 8, null],
    [null, null, 'Alex', 1, 8, '12.5%']
  ]);
  const result = join(a, b);
  assert.deepEqual(result.managers.map(m => m.stats[rate]), [20, 12.5]);
  assert.ok(result.coaches.every(c => c.wipersFromReps));
  b.reps[0].name = 'Alex';
  b.coaches[0].stats[offered] = 9;
  const invalid = join(a, b);
  assert.ok(invalid.managers.every(m => m.stats[rate] === null));
  assert.ok(invalid.issues.some(i => i.reason.includes('disagree')));
  b.reps[0].name = 'Robin';
  b.reps[0].stats[accepted] = null;
  assert.equal(join(a, b).managers[0].stats[accepted], null);
});
