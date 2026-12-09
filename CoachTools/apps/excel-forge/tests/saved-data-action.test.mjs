import assert from 'node:assert/strict';
import test from 'node:test';
import { executeFlow, validateFlow } from '../src/engine.mjs';
import { readWorkbook } from '../src/workbooks.mjs';

const flow = steps => ({
  schemaVersion: 1, id: 'saved-data', name: 'Saved data flow',
  steps: steps.map(([action, params], index) => ({ action, id: `step-${index}`, params })),
});

function mockSource(headers, pages, total = null) {
  const calls = [];
  let page = 0;
  return {
    calls,
    async savedData(request) {
      calls.push(request);
      if (request.type === 'open') return { headers, total, cursor: 'saved-source' };
      assert.equal(request.cursor, 'saved-source');
      if (request.type === 'next') return pages[page++];
      assert.equal(request.type, 'close');
    },
  };
}

test('saved lookup scopes the query and spills first matches in the order of a worksheet range', async () => {
  const source = mockSource(['Appointments', 'Rate'], [
    { rows: [], done: false, scanned: 1024 },
    { rows: [{ key: 'alice jones', values: [5, 0.5] }, { key: 'bob', values: [0, 0] }], done: true, scanned: 2048 },
  ], 3072);
  const events = [];
  const result = await executeFlow(flow([
    ['request-file', { alias: 'Report' }],
    ['enter-date-range', { variable: 'week' }],
    ['storage.lookup', {
      sourceId: 'weeklyRetail', sourceSheet: 'By rep', matchColumn: 'A', columns: ['D', 'F'],
      keyMode: 'range', keyBook: 'Report', keyAddress: 'A2:A6',
      dateColumn: 'B', startDate: '{{week.start}}', endDate: '{{week.end}}',
      outputMode: 'both', book: 'Report', cell: 'B1', variable: 'stats',
    }],
    ['set-variable', { variable: 'firstResult', value: '{{stats.value}}' }],
    ['export-workbook', { book: 'Report', name: 'Results' }],
  ]), {}, {
    savedData: source.savedData,
    onEvent: event => events.push(event),
    async prompt(payload) {
      if (payload.dateRange) return { start: '2026-12-01', end: '2026-12-07' };
      return [{ name: 'roster.csv', bytes: new TextEncoder().encode('Name\nＡLICE   JONES\n\nBob\nCharlie\nAlice Jones') }];
    },
  });
  assert.equal(result.status, 'completed', result.message);
  assert.deepEqual(source.calls[0], {
    type: 'open', sourceId: 'weeklyRetail', sourceSheet: 'By rep', columns: ['D', 'F'], matchColumn: 'A',
    matchMode: 'first', dateColumn: 'B', startDate: '2026-12-01', endDate: '2026-12-07',
    keys: ['alice jones', 'bob', 'charlie'],
  });
  assert.deepEqual(source.calls.map(item => item.type), ['open', 'next', 'next', 'close']);
  assert.ok(events.some(event => event.type === 'progress' && event.done === 30 && /1,024/.test(event.message)));
  assert.equal(result.warningCount, 1);
  assert.equal(result.variables.firstResult, 5);
  assert.equal(result.variables.stats.count, 3);
  assert.equal(result.variables.stats.matchedKeys, 3);
  assert.deepEqual(result.variables.stats.rows, [[5, 0.5], [null, null], [0, 0], [null, null], [5, 0.5]]);
  const workbook = await readWorkbook(result.outputs[0].bytes, result.outputs[0].name);
  const sheet = workbook.worksheets[0];
  assert.equal(sheet.getCell('B1').value, 'Appointments');
  assert.equal(sheet.getCell('B2').value, 5);
  assert.equal(sheet.getCell('B3').value, null);
  assert.equal(sheet.getCell('B4').value, 0);
  assert.equal(sheet.getCell('B5').value, null);
  assert.equal(sheet.getCell('C6').value, 0.5);
});

test('a variable lookup expands all matching rows and its dataset can be reused by a worksheet action', async () => {
  const source = mockSource(['Name', 'Appointments'], [
    { rows: [{ key: 'lee', values: ['Lee', 2] }, { key: 'lee', values: ['Lee', 4] }], done: false, scanned: 120 },
    { rows: [{ key: 'kim', values: ['Kim', 8] }], done: true, scanned: 140 },
  ]);
  const events = [];
  const result = await executeFlow(flow([
    ['set-variable', { variable: 'names', valueType: 'list', value: 'Kim,Lee' }],
    ['storage.lookup', {
      sourceId: 'saved-file', keyMode: 'variable', keyVariable: '{{names}}', matchMode: 'all',
      matchColumn: 'Name', columns: 'Name\nAppointments', outputMode: 'variable', dataset: 'Selected',
    }],
    ['create-workbook', { alias: 'Report', sheetName: 'Source' }],
    ['summarize', { sourceData: 'Selected', outputBook: 'Report', outputSheet: 'Result', groups: 'Name', measures: 'Appointments:sum:Total' }],
  ]), {}, { savedData: source.savedData, onEvent: event => events.push(event) });
  assert.equal(result.status, 'completed', result.message);
  assert.deepEqual(source.calls[0].keys, ['kim', 'lee']);
  assert.deepEqual(result.variables.savedData.rows, [['Kim', 8], ['Lee', 2], ['Lee', 4]]);
  assert.deepEqual(result.variables.savedData.matches[1].rows, [['Lee', 2], ['Lee', 4]]);
  assert.ok(events.some(event => event.type === 'progress' && /120 saved rows/.test(event.message)));
  assert.deepEqual(result.inspector.books[0].sheets[1].rows, [['Kim', '8'], ['Lee', '6']]);
});

test('all rows and selected column order survive a large input while the inspector remains bounded', async () => {
  const rows = Array.from({ length: 250 }, (_, index) => ({ values: [index, String(index)] }));
  const source = mockSource(['Score', 'Name'], [{ rows, scanned: rows.length, done: true }], rows.length);
  const result = await executeFlow(flow([
    ['storage.lookup', { sourceId: 'saved-file', columns: ['D', 'C'], outputMode: 'variable' }],
    ['set-variable', { variable: 'laterValue', value: '{{savedData.rows.249.0}}' }],
    ['set-variable', { variable: 'copiedRows', value: '{{savedData.rows}}' }],
  ]), { mode: 'test' }, source);
  assert.equal(result.status, 'tested', result.message);
  assert.deepEqual(source.calls[0].columns, ['D', 'C']);
  assert.equal(source.calls[0].keys, null);
  assert.equal(source.calls[0].matchMode, 'all');
  assert.equal(result.variables.savedData.count, 250);
  assert.equal(result.variables.savedData.rowCount, 250);
  assert.equal(result.variables.savedData.rows.length, 30);
  assert.equal(result.variables.copiedRows.length, 30);
  assert.equal(result.variables.laterValue, 249);
});

test('spill refuses occupied cells and closes its source before preserving the worksheet', async () => {
  const source = mockSource(['KPI'], [{ rows: [{ key: 'alice', values: [5] }], scanned: 1, done: true }]);
  const result = await executeFlow(flow([
    ['create-workbook', { alias: 'Report', sheetName: 'Data' }],
    ['set-cell', { book: 'Report', range: 'B2', value: 'Existing' }],
    ['storage.lookup', {
      sourceId: 'kpi', columns: ['C'], keyMode: 'literal', keyValue: 'Alice', matchColumn: 'A', book: 'Report', cell: 'B1',
    }],
  ]), {}, source);
  assert.equal(result.status, 'failed');
  assert.match(result.message, /B2 is already in use/);
  assert.equal(source.calls.at(-1).type, 'close');
  const sheet = result.inspector.books[0].sheets[0];
  assert.equal(sheet.firstRow[1], '');
  assert.equal(sheet.rows[0][1], 'Existing');
});

test('a cell lookup treats the interior of a merged cell as blank and only reads source headers', async () => {
  const source = mockSource(['Metric'], []);
  const result = await executeFlow(flow([
    ['create-workbook', { alias: 'Report', sheetName: 'Data' }],
    ['set-cell', { book: 'Report', range: 'A2', value: 'Alice' }],
    ['merge-cells', { book: 'Report', range: 'A2:B2' }],
    ['storage.lookup', {
      sourceId: 'kpi', columns: ['C'], keyMode: 'cell', keyAddress: 'B2', matchColumn: 'A', outputMode: 'variable',
    }],
  ]), {}, source);
  assert.equal(result.status, 'completed', result.message);
  assert.deepEqual(source.calls[0].keys, []);
  assert.deepEqual(source.calls.map(request => request.type), ['open', 'close']);
  assert.deepEqual(result.variables.savedData.rows, [[null]]);
});

test('saved file validation and missing CoachingTools connection fail with actionable messages', async () => {
  const incomplete = flow([['storage.lookup', { sourceId: 'Retail', columns: 'A', keyMode: 'cell', keyAddress: 'C2' }]]);
  assert.match(validateFlow(incomplete).errors[0].message, /column to match/);
  const date = await executeFlow(flow([
    ['storage.lookup', { sourceId: 'Retail', columns: 'A', dateColumn: 'B', startDate: '2026-02-30', outputMode: 'variable' }],
  ]));
  assert.equal(date.status, 'failed');
  assert.match(date.message, /YYYY-MM-DD/);
  const standalone = await executeFlow(flow([
    ['storage.lookup', { sourceId: 'Retail', columns: 'A', outputMode: 'variable' }],
  ]));
  assert.equal(standalone.status, 'failed');
  assert.match(standalone.message, /CoachingTools Data Management/);
});

test('unique saved results compare selected columns together and can spill across the chosen report row', async () => {
  const source = mockSource(['Name', 'Score'], [
    { rows: [{ values: ['Lee', 4] }, { values: ['LEE  ', 4] }, { values: [null, ''] }], scanned: 3, done: false },
    { rows: [{ values: ['Lee', 0] }, { values: ['Kim', 4] }], scanned: 5, done: true },
  ]);
  const result = await executeFlow(flow([
    ['create-workbook', { alias: 'Report', sheetName: 'Data' }],
    ['storage.lookup', {
      sourceId: 'saved-file', columns: ['A', 'B'], distinct: true, book: 'Report', cell: 'B5',
      orientation: 'across', outputMode: 'both', dateMode: 'none', startDate: '{{unused.start}}',
    }],
    ['export-workbook', { book: 'Report', name: 'Unique results' }],
  ]), {}, source);
  assert.equal(result.status, 'completed', result.message);
  assert.deepEqual(result.variables.savedData.rows, [['Lee', 4], ['Lee', 0], ['Kim', 4]]);
  assert.equal(source.calls[0].startDate, '');
  const workbook = await readWorkbook(result.outputs[0].bytes, result.outputs[0].name);
  const sheet = workbook.worksheets[0];
  assert.deepEqual(['B5', 'C5', 'D5', 'E5'].map(cell => sheet.getCell(cell).value), ['Name', 'Lee', 'Lee', 'Kim']);
  assert.deepEqual(['B6', 'C6', 'D6', 'E6'].map(cell => sheet.getCell(cell).value), ['Score', 4, 0, 4]);
});

test('unique values from an exact source row honor Last N days and spill from the first destination cell', async () => {
  const source = mockSource(['Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'], [
    { rows: [{ values: ['Ohio', ' OHIO ', 'Kentucky', null, 0, false] }], scanned: 1, done: true },
  ], 1);
  const result = await executeFlow(flow([
    ['create-workbook', { alias: 'Report', sheetName: 'Data' }],
    ['storage.lookup', {
      sourceId: 'saved-file', columns: ['E', 'F', 'G', 'H', 'I', 'J'], keyMode: 'source-row', sourceRow: '8',
      book: 'Report', cell: 'C4', includeHeaders: false, orientation: 'across', outputMode: 'both',
      dateMode: 'last-days', lastDays: 30, dateColumn: 'Report Date',
    }],
    ['export-workbook', { book: 'Report', name: 'Unique values' }],
  ]), {}, { ...source, today: () => new Date(2026, 11, 9, 23) });
  assert.equal(result.status, 'completed', result.message);
  const { sourceRow, startDate, endDate, dateColumn } = source.calls[0];
  assert.deepEqual({ sourceRow, startDate, endDate, dateColumn }, {
    sourceRow: 8, startDate: '2026-11-10', endDate: '2026-12-09', dateColumn: 'Report Date',
  });
  assert.deepEqual(result.variables.savedData.rows, [['Ohio'], ['Kentucky'], [0], [false]]);
  const workbook = await readWorkbook(result.outputs[0].bytes, result.outputs[0].name);
  const sheet = workbook.worksheets[0];
  assert.deepEqual(['C4', 'D4', 'E4', 'F4'].map(cell => sheet.getCell(cell).value), ['Ohio', 'Kentucky', 0, false]);
});

test('both date filter modes require a comparison column when active', () => {
  for (const params of [{ dateMode: 'range', startDate: '2026-12-01' }, { dateMode: 'last-days', lastDays: 30 }]) {
    const result = validateFlow(flow([['storage.lookup', { sourceId: 'saved-file', columns: ['E'], ...params }]]));
    assert.match(result.errors[0].message, /date column to compare/);
  }
});
