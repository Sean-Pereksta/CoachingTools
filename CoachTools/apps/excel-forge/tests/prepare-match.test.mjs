import test from 'node:test';
import assert from 'node:assert/strict';
import { reportPreparationActions } from '../src/prepare-match.mjs';
import { Workbook } from '../src/xlsx.mjs';

function setup() {
  const books = new Map();
  const warnings = [];
  const ctx = {
    data: Object.create(null),
    vars: Object.create(null),
    book: alias => books.get(alias),
    sheet: (alias, name) => name ? books.get(alias).getWorksheet(name) : books.get(alias).worksheets[0],
    record() {},
    warn: message => warnings.push(message),
    prompt() { throw new Error('Unexpected workbook review.'); },
  };
  function sheet(alias, name, rows) {
    if (!books.has(alias)) books.set(alias, new Workbook());
    const sheet = books.get(alias).addWorksheet(name);
    rows.forEach(row => sheet.addRow(row));
    return sheet;
  }
  function run(id, params = {}) {
    const action = reportPreparationActions.find(action => action.id === id);
    const defaults = Object.fromEntries(action.fields.map(field => [field.key, field.default]));
    return action.run(ctx, { ...defaults, ...params });
  }
  return { ctx, run, sheet, warnings };
}

test('Prepare Report finds the actual heading, maps alternate columns and preserves source row numbers and zeros', () => {
  const { ctx, run, sheet, warnings } = setup();
  const input = sheet('weekly', 'Retail Weekly', [
    ['Retail Weekly Breakdown'],
    ['Period snapshot', 'Week Ending 12/06/2026'],
    [],
    ['Agent ID', 'Associate', 'Consumer Opps', 'Consumer Appts', 'Wiper Rate', 'Week End', 'Debug'],
    ['00071', ' Ana Lopez ', '1,000', '0', '0%', '12/06/2026', 'ignored'],
    [18, 'Lee Smith', 'bad count', null, null, '2026-02-30'],
    ['Rep ID', 'Rep Name', 'Consumer Opportunities', 'Consumer Appointments', 'Wiper Rate', 'Week End', 'Debug'],
    ['Page 1 of 2'],
    ['00099', null, 0, 2, 0.25, null, 'ignored'],
    ['Rep ID', 'Rep Name', 'Consumer Opportunities', 'Consumer Appointments', 'Wiper Rate', 'Week End'],
    ['Grand Total', null, 1000, 2],
    ['Report generated on December 7'],
  ]);
  input.getCell('A6').numFmt = '00000';
  const result = run('prepare-report', {
    book: 'weekly',
    columns: [
      { source: 'Rep ID|Agent ID', name: 'Rep ID', type: 'text' },
      { source: 'Rep Name|Associate', name: 'Rep Name', type: 'text' },
      { source: 'Consumer Opportunities|Consumer Opps', name: 'Consumer Opportunities', type: 'integer' },
      { source: 'Consumer Appointments|Consumer Appts', name: 'Consumer Appointments', type: 'integer' },
      { source: 'Wiper Rate', type: 'percent' },
      { source: 'Week End', name: 'Week Ending', type: 'date' },
      { source: 'Channel', type: 'text', optional: true },
    ],
  });
  assert.equal(result.first, 4);
  assert.deepEqual(result.headers, ['Rep ID', 'Rep Name', 'Consumer Opportunities', 'Consumer Appointments', 'Wiper Rate', 'Week Ending', 'Channel']);
  assert.deepEqual(result.rows, [
    ['00071', 'Ana Lopez', 1000, 0, 0, new Date('2026-12-06T00:00:00Z'), null],
    ['00018', 'Lee Smith', null, null, null, null, null],
    ['00099', null, 0, 2, 0.25, null, null],
  ]);
  assert.deepEqual(result.rowNumbers, [5, 6, 9]);
  assert.equal(result.formats[5], 'yyyy-mm-dd');
  assert.deepEqual(result.rowSources, Array(3).fill('weekly / Retail Weekly'));
  assert.deepEqual(result.preparation, { headerRow: 4, skipped: 5, invalid: { 'Consumer Opportunities': 1, 'Week Ending': 1 } });
  assert.equal(ctx.data.PreparedReport, result);
  assert.match(warnings[0], /Week Ending \(1\)/);
  assert.equal(input.getCell('A6').value, 18);
});

test('Prepare Report supports exact header overrides and keeps records with missing projected fields', () => {
  const { ctx, run, sheet } = setup();
  sheet('weekly', 'Referral Weekly', [['December'], ['Name', 'Rate'], ['Agent A'], ['Agent B', '0%'], ['Custom footer'], ['Old Detail', '25%']]);
  const data = run('prepare-report', { book: 'weekly', headerRow: 2, columns: 'Rate=>Rate : percent', footerLabels: 'Custom footer', stopAtFooter: true,
    outputData: '', outputSheet: 'Prepared' });
  assert.deepEqual(data.rows, [[null], [0]]);
  const prepared = ctx.sheet('weekly', 'Prepared');
  assert.equal(prepared.getCell('A2').value, null);
  assert.equal(prepared.getCell('A3').value, 0);
  assert.equal(prepared.getCell('A3').numFmt, '0.0%');
});

test('Match & Bring Columns honors ordered keys, disambiguates by overlap, and reviews all exceptions together', async () => {
  const { ctx, run, sheet, warnings } = setup();
  sheet('weekly', 'Raw', [
    ['Rep ID', 'Rep Name', 'Population'],
    ['001', 'Wrong Spelling', 'Retail'],
    ['stale', 'Malik, Zoë', 'Referral'],
    ['dup', 'Confirm Person', 'Retail'],
    ['000', 'Alex Lee', 'Retail'],
    ['no-match', 'Missing Rep', 'Retail'],
    ['001', 'Any Name', 'Referral'],
    ['id-only', 'Alex Lee', 'Retail'],
  ]);
  sheet('roster', 'Roster', [
    ['Employee ID', 'Employee Name', 'Supervisor', 'Team', 'Score', 'Eligible'],
    ['001', 'Ana Perez', 'June', 'North', 0, true],
    ['002', 'Zoe Malik', 'Reese', 'South', 0.5, true],
    ['dup', 'Confirm Person', 'June', 'North', 0.7, false],
    ['dup', 'Other Person', 'Reese', 'South', 0.8, true],
    ['903', 'Alex Lee', 'June', 'North', 1, true],
    ['904', 'Alex Lee', 'Reese', 'South', 1, true],
    ['id-only', 'Another Spelling', 'June', 'North', null, true],
  ]);
  const received = [];
  ctx.prompt = payload => { received.push(payload); return true; };
  ctx.vars.population = 'Retail';
  const result = await run('match-bring-columns', {
    book: 'weekly', rightBook: 'roster', matchStatus: 'Roster Match', auditSheet: 'Review',
    matchRules: [{ mode: 'case', left: 'Rep ID', right: 'Employee ID' }, { mode: 'name', left: 'Rep Name', right: 'Employee Name' }],
    fields: [
      { source: 'Supervisor' },
      { source: 'Team' },
      { source: 'Score', name: 'Retail KPI', populationColumn: 'Population', populations: ['Retail'], when: '[Lookup.Eligible] = TRUE' },
      { source: 'Score', name: 'Same Population KPI', when: '[Population] = {{population}}' },
      { source: 'Missing Lookup Column', name: 'Future KPI', optional: true },
    ],
  });
  assert.deepEqual(result.headers, ['Rep ID', 'Rep Name', 'Population', 'Supervisor', 'Team', 'Retail KPI', 'Same Population KPI', 'Future KPI', 'Roster Match']);
  assert.deepEqual(result.rows.map(row => row.slice(3)), [
    ['June', 'North', 0, 0, null, 'Matched'],
    ['Reese', 'South', null, null, null, 'Matched'],
    ['June', 'North', null, 0.7, null, 'Matched'],
    [null, null, null, null, null, 'Ambiguous'],
    [null, null, null, null, null, 'Unmatched'],
    ['June', 'North', null, null, null, 'Matched'],
    ['June', 'North', null, null, null, 'Matched'],
  ]);
  assert.deepEqual(result.summary, { matched: 5, unmatched: 1, ambiguous: 2, duplicates: 3 });
  assert.equal(received.length, 1);
  assert.equal(received[0].paginate, true);
  assert.deepEqual(new Set(received[0].rows.map(row => row[2])), new Set(['Ambiguous', 'Unmatched', 'Duplicate']));
  assert.deepEqual(ctx.data.MatchReview.rows.slice(0, 3).map(row => [row[1], row[2]]), [[4, 'Ambiguous'], [5, 'Ambiguous'], [6, 'Unmatched']]);
  assert.equal(ctx.sheet('weekly', 'Review').rowCount, 7);
  assert.match(warnings[0], /6 entries/);
});

test('Match review decline leaves the worksheet and datasets untouched', async () => {
  const { ctx, sheet, run } = setup();
  sheet('left', 'Rows', [['ID'], ['absent']]);
  sheet('right', 'Lookup', [['ID', 'Score'], ['present', 0]]);
  ctx.prompt = () => false;
  await assert.rejects(run('match-bring-columns', {
    book: 'left', rightBook: 'right', matchRules: 'case: ID => ID', fields: 'Score', auditSheet: 'Review',
  }), /declined/);
  assert.equal(ctx.data.MatchedReport, undefined);
  assert.equal(ctx.data.MatchReview, undefined);
  assert.equal(ctx.book('left').getWorksheet('Review'), undefined);
});

test('Prepare and Match retain Excel formats and can gate scores on a lookup population', async () => {
  const { ctx, sheet, run } = setup();
  const performance = sheet('weekly', 'Retail Weekly', [['ID', 'Week'], ['01', '2026-12-06'], ['02', '2026-12-06']]);
  performance.getCell('B2').value = 46362;
  const lookup = sheet('roster', 'Roster', [['ID', 'Channel', 'Rate'], ['01', 'Retail', 0], ['02', 'Referral', 0.75]]);
  lookup.getColumn(3).numFmt = '0.00%';
  run('prepare-report', {
    book: 'weekly', columns: 'ID : text\nWeek : date', outputData: 'Input', keepOtherColumns: false,
  });
  const prepared = ctx.data.Input;
  assert.equal(prepared.formats[1], 'yyyy-mm-dd');
  assert.ok(prepared.rows[0][1] instanceof Date);
  const match = await run('match-bring-columns', {
    book: 'weekly', sourceData: 'Input', rightBook: 'roster', matchRules: 'case?: Unknown => ID\ncase: ID => ID',
    fields: [{ source: 'Rate', populationColumn: 'Lookup.Channel', populations: 'Retail' }], outputData: '', outputSheet: 'Matched',
  });
  assert.deepEqual(match.rows.map(row => row[2]), [0, null]);
  assert.deepEqual(match.formats, [null, 'yyyy-mm-dd', '0.00%']);
  assert.equal(ctx.sheet('weekly', 'Matched').getCell('C2').numFmt, '0.00%');
  assert.equal(ctx.sheet('weekly', 'Matched').getCell('B2').numFmt, 'yyyy-mm-dd');
});
