import test from 'node:test';
import assert from 'node:assert/strict';
import { reportAnalyticsActions } from '../src/report-analytics.mjs';
import { Workbook } from '../src/xlsx.mjs';

function harness() {
  const books = new Map();
  const warnings = [];
  const prompts = [];
  const ctx = {
    data: Object.create(null), vars: Object.create(null),
    book: alias => books.get(alias),
    sheet: (alias, name) => name ? books.get(alias).getWorksheet(name) : books.get(alias).worksheets[0],
    record() {}, warn: message => warnings.push(message),
    prompt: async message => { prompts.push(message); return true; },
  };
  const addSheet = (bookAlias, name, rows) => {
    if (!books.has(bookAlias)) books.set(bookAlias, new Workbook());
    const sheet = books.get(bookAlias).addWorksheet(name);
    rows.forEach(row => sheet.addRow(row));
    return sheet;
  };
  const addData = (name, headers, rows, rowNumbers) => { ctx.data[name] = { headers, rows, rowNumbers }; };
  const run = (id, params) => {
    const action = reportAnalyticsActions.find(entry => entry.id === id);
    const defaults = Object.fromEntries(action.fields.map(field => [field.key, field.default]));
    return action.run(ctx, { ...defaults, ...params });
  };
  const values = (name, column) => {
    const table = ctx.data[name];
    const index = table.headers.indexOf(column);
    assert.ok(index >= 0, `Expected ${column} in ${name}`);
    return table.rows.map(row => row[index]);
  };
  return { ctx, warnings, prompts, addSheet, addData, run, values };
}

test('Calculate & Rank separates populations and teams, filters rank by volume, and pools raw counts', () => {
  const { ctx, addData, run, values } = harness();
  const active = 'Eligible " by review';
  ctx.vars.active = active;
  ctx.vars.minimum = 10;
  addData('joined', ['Rep ID', 'Team', 'Population', 'Consumer Appointments', 'Consumer Opportunities', 'Appointments', 'Opportunities', 'Quality Score', 'Active'], [
    ['001', 'North', 'Retail', 0, 10, null, null, '0%', active],
    ['002', 'North', 'Retail', 20, 100, null, null, '90%', active],
    ['003', 'North', 'retail', 1, 5, null, null, 1, 'No'],
    ['004', 'North', 'Retail', null, 12, null, null, null, active],
    ['005', 'South', 'Retail', 5, 10, null, null, 0.8, active],
    ['006', 'North', 'Referral', null, null, 4, 4, null, 'No'],
    ['007', 'North', 'Referral', null, null, 6, 6, null, 'No'],
    ['008', 'North', 'Referral', null, null, 5, 10, null, 'No'],
  ], [4, 5, 7, 8, 9, 10, 12, 15]);
  const summary = run('calculate-rank', {
    sourceData: 'joined', outputData: 'ranked', teamOutputData: 'teams', population: 'Population',
    metrics: [
      { name: 'Appointment Rate', population: 'Retail', numerator: 'Consumer Appointments', denominator: 'Consumer Opportunities', minimum: '{{minimum}}' },
      { name: 'Appointment Rate', population: 'Referral', numerator: 'Appointments', denominator: 'Opportunities', ties: 'dense' },
      { name: 'QA', type: 'value', value: 'Quality Score', condition: '[Active] = {{active}}' },
    ],
  });
  assert.match(summary, /2 metrics for 8 reps across 3 groups/);
  assert.deepEqual(values('ranked', 'Appointment Rate'), [0, 0.2, 0.2, null, 0.5, 1, 1, 0.5]);
  assert.deepEqual(values('ranked', 'Appointment Rate Rank'), [2, 1, null, null, 1, 1, 1, 2]);
  assert.deepEqual(values('ranked', 'Appointment Rate Team'), [21 / 115, 21 / 115, 21 / 115, 21 / 115, 0.5, 0.75, 0.75, 0.75]);
  assert.deepEqual(values('ranked', 'QA'), [0, 0.9, null, null, 0.8, null, null, null]);
  assert.deepEqual(values('ranked', 'QA Rank'), [2, 1, null, null, 1, null, null, null]);
  assert.deepEqual(ctx.data.ranked.rowNumbers, [4, 5, 7, 8, 9, 10, 12, 15]);
  assert.deepEqual(ctx.data.teams.headers, ['Team', 'Population', 'Appointment Rate', 'Appointment Rate Volume', 'QA', 'QA Volume']);
  assert.deepEqual(ctx.data.teams.rows, [['North', 'Retail', 21 / 115, 115, 0.45, 2], ['South', 'Retail', 0.5, 10, 0.8, 1], ['North', 'Referral', 0.75, 20, null, null]]);
  assert.equal(ctx.data.ranked.formats[ctx.data.ranked.headers.indexOf('Appointment Rate')], '0.0%');
  assert.equal(ctx.data.teams.formats[ctx.data.teams.headers.indexOf('Appointment Rate')], '0.0%');
  assert.equal(ctx.data.joined.headers.length, 9);
});

test('Calculate & Rank handles the three tie policies and expression metrics', () => {
  const { addData, run, values } = harness();
  addData('one', ['Sales', 'Returns'], [[3, 1], [2, 0], [1, 0], [0, 0]]);
  run('calculate-rank', {
    sourceData: 'one', outputData: 'ranks', groups: '', includeTeam: false,
    metrics: JSON.stringify(['competition', 'dense', 'ordinal'].map(ties => ({ name: ties, type: 'expression', expression: '[Sales] - [Returns]', ties }))),
  });
  assert.deepEqual(values('ranks', 'competition Rank'), [1, 1, 3, 4]);
  assert.deepEqual(values('ranks', 'dense Rank'), [1, 1, 2, 3]);
  assert.deepEqual(values('ranks', 'ordinal Rank'), [1, 2, 3, 4]);
});

test('Compare Periods preserves measured zero, shows period and key gaps, and orients trends by metric', () => {
  const { ctx, addSheet, run, values, warnings } = harness();
  addSheet('now', 'Current', [
    ['Rep ID', 'Score', 'Handle Time', 'Goal'],
    ['001', 0, 30, 0], ['002', 1, 20, null], ['003', 0.4, 20, 0.5], ['004', 0.5, 10, 0.7],
    ['005', null, 10, null], ['006', 0.8, 10, null], ['006', 0.9, 10, null], [' ', 1, 2, null],
  ]);
  addSheet('then', 'Prior', [
    ['Employee ID', 'Rate', 'Handle Time'],
    ['001', 0, 60], ['002', 0, 10], ['003', 0.3, 20], ['004', 0.7, 20], ['004', 0.8, 25],
    ['005', 0.6, 10], ['006', 0.4, 10], ['007', 0, 0],
  ]);
  run('compare-periods', {
    book: 'now', rightBook: 'then', rightKeys: 'Employee ID', outputData: 'periods', storeAs: 'comparisonCounts',
    metrics: [
      { name: 'Score', current: 'Score', prior: 'Rate', goal: '75%', goalColumn: 'Goal', threshold: '10%' },
      { name: 'Handle Time', current: 'Handle Time', direction: 'asc' },
    ],
  });
  assert.deepEqual(values('periods', 'Period Match'), ['Matched', 'Matched', 'Matched', 'Ambiguous match key', 'Matched', 'Ambiguous match key', 'Ambiguous match key', 'Missing match key', 'Missing current']);
  assert.deepEqual(values('periods', 'Score Prior'), [0, 0, 0.3, null, 0.6, null, null, null, 0]);
  assert.deepEqual(values('periods', 'Score Trend'), ['Flat', 'Improving', 'Flat', null, null, null, null, null, null]);
  assert.deepEqual(values('periods', 'Handle Time Trend').slice(0, 3), ['Improving', 'Declining', 'Flat']);
  assert.deepEqual(values('periods', 'Score Change').slice(0, 2), [0, 1]);
  assert.deepEqual(values('periods', 'Score Goal Gap').slice(0, 2), [0, 0.25]);
  assert.equal(values('periods', 'Score').at(-1), null);
  assert.equal(values('periods', 'Rep ID').at(-1), '007');
  assert.deepEqual(ctx.vars.comparisonCounts, { matched: 4, missingPrior: 0, missingCurrent: 1, flagged: 4 });
  assert.equal(warnings.length, 1);
});

test('Compare Periods marks a current-only zero independently of a missing prior period', () => {
  const { addData, run, values } = harness();
  addData('current', ['Rep ID', 'Score'], [['002', 0]]);
  addData('prior', ['Rep ID', 'Score'], [['001', 0]]);
  run('compare-periods', { sourceData: 'current', rightData: 'prior', outputData: 'changes', includePriorOnly: false, metrics: [{ current: 'Score', goal: 0 }] });
  assert.deepEqual(values('changes', 'Period Match'), ['Missing prior']);
  assert.deepEqual(values('changes', 'Score'), [0]);
  assert.deepEqual(values('changes', 'Score Prior'), [null]);
  assert.deepEqual(values('changes', 'Score Change'), [null]);
  assert.deepEqual(values('changes', 'Score Goal Gap'), [0]);
});

test('Find & Review combines provenance, duplicate rows, invalid values, and missing evidence for zero scores', async () => {
  const { ctx, addData, run, prompts, values } = harness();
  addData('prepared', ['Rep ID', 'Caller Name', 'Team', 'Date'], [
    ['001', 0, 'Retail', '2026-11-22'], ['002', null, null, '2026-02-30'], ['003', 'No score', 'Referral', '2026-11-22'], ['003', 2, 'Referral', new Date('2026-11-22')],
  ], [6, 9, 11, 14]);
  addData('callerScores', ['Employee ID', 'Item'], [['1', 'Caller Name'], ['001', 'Different metric'], ['003', 'Caller Name']]);
  addData('rosterReview', ['Source', 'Source row', 'Issue', 'Key / field', 'Reason', 'Candidate rows'], [
    ['Roster', 27, 'Ambiguous', 'Rep ID', 'More than one roster record.', '3, 4'],
  ]);
  const message = await run('find-review-exceptions', {
    sourceData: 'prepared', matchReviewData: ['rosterReview'], outputData: 'found', storeAs: 'findings',
    checks: [
      { type: 'missing', columns: 'Team' }, { type: 'duplicate', columns: 'Rep ID' },
      { type: 'number', columns: 'Caller Name', min: 0, max: 1 }, { type: 'date', columns: 'Date' },
      { type: 'unmatched', columns: 'Rep ID', rightKeys: 'Employee ID', rightData: 'callerScores', field: 'Caller Name', rightCondition: '[Item] = "Caller Name"' },
    ],
  });
  assert.equal(message, '8 exceptions found.');
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].kind, 'review');
  assert.equal(prompts[0].paginate, true);
  assert.deepEqual(prompts[0].rows, ctx.data.found.rows);
  assert.deepEqual(values('found', 'Source row'), [6, 9, 9, 11, 11, 14, 14, 27]);
  assert.deepEqual(ctx.data.found.rows[0], ['prepared', 6, 'Unmatched', 'Caller Name', 'Caller Name has a value but no matching source record.', null]);
  assert.deepEqual(ctx.vars.findings, { total: 8, missing: 1, duplicate: 2, invalid: 3, unmatched: 1, ambiguous: 1, other: 0 });
});

test('Find & Review bounds the paginated prompt and retains every finding in the report', async () => {
  const { ctx, addData, run, prompts } = harness();
  addData('source', ['Rep ID', 'Team'], Array.from({ length: 3205 }, (_, index) => [String(index + 1), null]));
  await run('find-review-exceptions', { sourceData: 'source', outputData: 'audit', checks: [{ type: 'missing', columns: 'Team' }] });
  assert.equal(prompts[0].rows.length, 3200);
  assert.equal(prompts[0].totalRows, 3205);
  assert.equal(ctx.data.audit.rows.length, 3205);
});

test('Report shortcuts preserve worksheet formats and identify the original source when exception checks run after comparison', async () => {
  const { ctx, addSheet, run, values } = harness();
  const current = addSheet('current', 'Week 2', [
    ['Rep ID', 'Team', 'Appointments', 'Opportunities', 'Original Rate'],
    [], ['001', 'A', 0, 20, 0],
  ]);
  current.getCell('E3').numFmt = '0.00%';
  const prior = addSheet('prior', 'Week 1', [
    ['Rep ID', 'Rate'], ['001', 0.5], ['002', 0],
  ]);
  prior.getCell('B2').numFmt = '0.0%';
  prior.getCell('B3').numFmt = '0.0%';
  const rank = { book: 'current', metrics: [{ name: 'Rate', numerator: 'Appointments', denominator: 'Opportunities' }] };
  run('calculate-rank', rank);
  assert.equal(ctx.sheet('current', 'Ranked metrics').getCell('E2').numFmt, '0.00%');
  assert.equal(ctx.sheet('current', 'Ranked metrics').getCell('F2').numFmt, '0.0%');
  run('calculate-rank', { ...rank, outputData: 'ranked' });
  run('compare-periods', { sourceData: 'ranked', rightBook: 'prior', outputData: 'comparison', metrics: [{ current: 'Rate' }] });
  assert.deepEqual(ctx.data.comparison.rowSources, ['current / Week 2', 'prior / Week 1']);
  assert.deepEqual(ctx.data.comparison.rowNumbers, [3, 3]);
  assert.equal(ctx.data.comparison.formats[ctx.data.comparison.headers.indexOf('Rate Change')], '0.0%');
  await run('find-review-exceptions', { sourceData: 'comparison', outputData: 'audit', review: false,
    checks: [{ type: 'condition', condition: '[Period Match] = "Missing current"' }] });
  assert.deepEqual(values('audit', 'Source'), ['prior / Week 1']);
  assert.deepEqual(values('audit', 'Source row'), [3]);
});
