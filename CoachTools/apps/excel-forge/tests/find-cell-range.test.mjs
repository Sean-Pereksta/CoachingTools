import assert from 'node:assert/strict';
import test from 'node:test';
import { executeFlow } from '../src/engine.mjs';
import { createWorkbook, readWorkbook, writeWorkbook } from '../src/workbooks.mjs';

const label = { anchor: 'cell-text', text: 'Team Results', match: 'exact' };
const exportWorkbook = { id: 'export', action: 'export-workbook', params: { book: 'Report', name: 'Team Results', format: 'xlsx' } };
const tableOutput = [
  { id: 'table', action: 'native-table', params: { book: 'Report', range: '{{foundRange}}' } },
  exportWorkbook,
];

async function run(input, params = {}, nextSteps = []) {
  const files = typeof input === 'string'
    ? [{ name: 'Report.csv', bytes: new TextEncoder().encode(input) }]
    : [{ name: 'Report.xlsx', bytes: input }];
  const steps = [
    { id: 'upload', action: 'request-file', params: { alias: 'Report' } },
    { id: 'find', action: 'find-cell-range', params: { book: 'Report', ...label, ...params } },
    ...nextSteps,
  ];
  return executeFlow({ id: 'range-workflow', name: 'Find a range for the team results', schemaVersion: 1, steps }, {}, {
    async prompt() { return files; },
  });
}

test('finds a label and creates an editable two-column Excel table ending before the first blank', async () => {
  const result = await run(`Monthly export,,,
Overview,,,
,  TEAM RESULTS  ,Rep,Appointments
,,Alex,3
,,Jordan,0
,,,Notes
,,Other section,99`, { columnOffset: 1, heightMode: 'first-column-blank' }, tableOutput);
  assert.equal(result.status, 'completed', result.message);
  assert.equal(result.variables.foundRange, 'C3:D5');
  assert.equal(result.outputs.length, 1);
  const report = await readWorkbook(result.outputs[0].bytes, result.outputs[0].name);
  const sheet = report.worksheets[0];
  const table = sheet.getTable('ReportTable');
  assert.equal(table.ref, 'C3:D5');
  assert.deepEqual(table.columns.map(column => column.name), ['Rep', 'Appointments']);
  assert.equal(table.autoFilter, 'C3:D5');
  assert.equal(sheet.getCell('D5').value, 0);
  assert.equal(sheet.getCell('D7').value, 99);
});

test('a contains match can move horizontally and vertically and supports a fixed-size selection', async () => {
  const result = await run(`Summary,,,,,,
,,,,,,
,,Confirmed Team Results for December,,,,
,,,,Rep,Appointments,Team
,,,,Alex,3,Retail
,,,,Jordan,4,Referral`, {
    match: 'contains', rowOffset: 1, columnOffset: 2, width: 3, heightMode: 'fixed', height: 3, store: 'designedRange',
  });
  assert.equal(result.status, 'completed', result.message);
  assert.equal(result.variables.designedRange, 'E4:G6');
});

test('finds a fixed-cell range up to the first blank heading and first blank data row', async () => {
  const result = await run(`Note,,,
,Name,Rate,,Another group
,Alex,0,,Present
,Jordan,4,,Present
,,,,Other notes`, {
    anchor: 'fixed-cell', cell: 'B2', widthMode: 'until-blank', heightMode: 'first-column-blank',
  });
  assert.equal(result.status, 'completed', result.message);
  assert.equal(result.variables.foundRange, 'B2:C4');
});

test('reuses the first and last populated cells of the chosen search area', async () => {
  const input = `Summary,,,,
,,,,
,Alex,0,,
,,Jordan,,
,,,,Footer`;
  const first = await run(input, { anchor: 'first-used', searchRange: 'B2:D5', width: 2, heightMode: 'fixed', height: 2 });
  assert.equal(first.status, 'completed', first.message);
  assert.equal(first.variables.foundRange, 'B3:C4');
  const last = await run(input, { anchor: 'last-used', searchRange: 'B2:D5', rowOffset: -1, width: 2, heightMode: 'fixed', height: 2 });
  assert.equal(last.status, 'completed', last.message);
  assert.equal(last.variables.foundRange, 'C3:D4');
});

test('passes the found range to a formula action without a hardcoded address', async () => {
  const result = await run(`Team Results,Rep,Appointments
,Alex,3
,Jordan,0
,,
,Later,8`, { columnOffset: 2, rowOffset: 1, width: 1, heightMode: 'first-column-blank' }, [
    { id: 'formula', action: 'formula.apply', params: { book: 'Report', scope: 'range', target: '{{foundRange}}', formula: '={value}*2', mode: 'values', allowOverwrite: true } },
    exportWorkbook,
  ]);
  assert.equal(result.status, 'completed', result.message);
  assert.equal(result.variables.foundRange, 'C2:C3');
  const report = await readWorkbook(result.outputs[0].bytes, result.outputs[0].name);
  const sheet = report.worksheets[0];
  assert.equal(sheet.getCell('C2').value, 6);
  assert.equal(sheet.getCell('C3').value, 0);
  assert.equal(sheet.getCell('C5').value, 8);
});

test('stops before an end label and applies include and exclude rules to individual cells', async () => {
  const result = await run(`Team Results,Rep,Appointments,Exclude
,Alex,3,false
,Jordan,5,true
,Riley,0,false
,Sage,4,TRUE
,Grand Total,12,false
,Later,500,false`, {
    columnOffset: 1, rowOffset: 1, width: 2, heightMode: 'end-text', endText: 'Grand Total',
    includeRules: [{ source: 'cell', operator: 'is-number' }],
    excludeRules: [{ source: 'column', column: 'Exclude', operator: 'is-true' }],
  });
  assert.equal(result.status, 'completed', result.message);
  assert.equal(result.variables.foundRangeBounds, 'B2:C5');
  assert.equal(result.variables.foundRange, 'C2:C2,C4:C4');
  assert.equal(result.variables.foundRangeCount, 2);
});

test('clips explicit includes to the found bounds, skips named cells, and coalesces selections', async () => {
  const result = await run('Summary\n,,,,\n,,,,\n,,,,\n,,,,', {
    anchor: 'fixed-cell', cell: 'B2', width: 4, heightMode: 'fixed', height: 4,
    includeRanges: 'A1:D4, E5:F6', excludeRanges: 'C3, C4',
  });
  assert.equal(result.status, 'completed', result.message);
  assert.equal(result.variables.foundRangeBounds, 'B2:E5');
  assert.equal(result.variables.foundRange, 'B2:D2,B3:B4,D3:D4,E5:E5');
  assert.equal(result.variables.foundRangeCount, 8);
});

test('reports when address and cell exclusions leave no matching cells', async () => {
  const result = await run('Name,Count\nAlex,2', {
    anchor: 'fixed-cell', cell: 'A2', width: 2, heightMode: 'fixed', height: 1,
    includeRules: [{ source: 'cell', operator: 'is-number' }], excludeRanges: 'B2',
  });
  assert.equal(result.status, 'failed');
  assert.match(result.message, /No cells.*matched/i);
  assert.match(result.message, /A2:B2/);
  assert.equal(result.variables.foundRange, undefined);
});

test('the three stopping rules handle blanks in tracked columns independently', async () => {
  const report = `Team Results,Rep,Appointments
,Alex,3
,Jordan,
,,7
,,
,Other section,4`;
  const expected = {
    'first-column-blank': 'B1:C3',
    'any-column-blank': 'B1:C2',
    'all-columns-blank': 'B1:C4',
  };
  for (const [heightMode, expectedRef] of Object.entries(expected)) {
    const result = await run(report, { columnOffset: 1, heightMode });
    assert.equal(result.status, 'completed', result.message);
    assert.equal(result.variables.foundRange, expectedRef, heightMode);
  }
});

test('a duplicate label can be disambiguated by search area or occurrence', async () => {
  const report = `Team Results,Rep,Appointments,,
,Alex,1,,
,,Team Results,Leader,Volume
,,,Second Leader,7`;
  const params = { columnOffset: 1, heightMode: 'first-column-blank' };
  const duplicate = await run(report, { ...params, occurrence: 'unique' });
  assert.equal(duplicate.status, 'failed');
  assert.match(duplicate.message, /Team Results/i);
  assert.match(duplicate.message, /search|multiple|more than one|ambiguous/i);

  const scoped = await run(report, { ...params, searchRange: 'A:A' });
  assert.equal(scoped.status, 'completed', scoped.message);
  assert.equal(scoped.variables.foundRange, 'B1:C2');

  const last = await run(report, { ...params, occurrence: 'last' });
  assert.equal(last.status, 'completed', last.message);
  assert.equal(last.variables.foundRange, 'D3:E4');
});

test('only counts a formula returning an empty string as a blank when selected', async () => {
  const book = createWorkbook();
  const sheet = book.addWorksheet('Team');
  sheet.addRows([['Team Results', 'Rep', 'Appointments'], [null, 'Alex', 0], [null, { formula: '""', result: '' }, 2], [null, 'Jordan', 3]]);
  const input = await writeWorkbook(book);
  const params = { columnOffset: 1, heightMode: 'first-column-blank' };
  const structural = await run(input, { ...params, blankRule: 'structural' });
  assert.equal(structural.status, 'completed', structural.message);
  assert.equal(structural.variables.foundRange, 'B1:C4');
  const formulaResult = await run(input, { ...params, blankRule: 'formula-result' });
  assert.equal(formulaResult.status, 'completed', formulaResult.message);
  assert.equal(formulaResult.variables.foundRange, 'B1:C2');
});

test('a one-row found range remains usable by other actions and a table checks for data rows', async () => {
  const fixture = 'Team Results,Rep,Appointments\n,,\n,Other section,5';
  const params = { columnOffset: 1, heightMode: 'first-column-blank' };
  const found = await run(fixture, params);
  assert.equal(found.status, 'completed', found.message);
  assert.equal(found.variables.foundRange, 'B1:C1');
  const table = await run(fixture, params, tableOutput);
  assert.equal(table.status, 'failed');
  assert.match(table.message, /data row|no data|below the header/i);
  assert.equal(table.outputs.length, 0);
});
