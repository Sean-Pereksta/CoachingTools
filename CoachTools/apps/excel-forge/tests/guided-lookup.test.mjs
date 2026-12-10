import assert from 'node:assert/strict';
import test from 'node:test';
import { executeFlow, validateFlow } from '../src/engine.mjs';
import { pickedHeading } from '../src/guided-lookup.mjs';
import { readWorkbook } from '../src/workbooks.mjs';

const create = (alias, sheetName) => ['create-workbook', { alias, sheetName }];
const paste = (book, sheet, destination, values) => ['paste-delimited', { book, sheet, destination, values }];
const lookup = (params = {}) => ['match-bring-columns', {
  setupMode: 'guided', book: 'Report', sheet: 'Scorecard', reportKey: pickedHeading('Agent Name'),
  statsBook: 'Inputs', statsSheet: 'Weekly', statsKey: pickedHeading('Rep Name'), outputColumn: 'D',
  outputs: [{ mode: 'copy', column: pickedHeading('Calls') }], ...params,
}];
const exportReport = ['export-workbook', { book: 'Report', name: 'Scorecard' }];

const flow = actions => ({
  schemaVersion: 1, id: 'guided-lookup', name: 'Look up weekly stats',
  steps: actions.map(([action, params], index) => ({ action, id: 'step-' + index, params: params || {} })),
});

async function outputSheet(result) {
  assert.equal(result.status, 'completed', result.message);
  const workbook = await readWorkbook(result.outputs[0].bytes, result.outputs[0].name);
  return workbook.getWorksheet('Scorecard');
}

test('adds copied and calculated columns beside names, matching headings and preserving report gaps', async () => {
  const result = await executeFlow(flow([
    create('Report', 'Scorecard'), create('Inputs', 'Weekly'),
    paste('Report', 'Scorecard', 'B3', 'Agent Name\nAda Lovelace\n Bob  Smith \n\nNo result\nZero Opps\nSame Name'),
    paste('Inputs', 'Weekly', 'A1',
      'Rep Name\tOpps\tCalls\tAppts\nLovelace, Ada\t20\t100\t10\nbob smith\t40\t0\t20\nZero Opps\t0\t9\t5\nSame Name\t2\t9\t0\nSame Name\t5\t10\t1'),
    lookup({
      reportHeaderRow: 3, reportKey: 'B4:B9', nameFormat: 'switch', matchResult: 'weekly',
      outputs: [
        { mode: 'copy', column: pickedHeading('Calls') },
        { mode: 'math', left: pickedHeading('Appts'), right: pickedHeading('Opps'), operator: 'divide', name: 'Appointment Rate', format: 'percent' },
        { mode: 'expression', name: 'Net Calls', expression: '[Calls] - [Appts]' },
      ],
    }),
    ['if', { condition: 'weekly.unmatched > 0 AND weekly.ambiguous > 0' }],
    ['set-variable', { variable: 'needsReview', valueType: 'boolean', value: 'true' }],
    ['else'], ['set-variable', { variable: 'needsReview', valueType: 'boolean', value: 'false' }], ['end-if'],
    exportReport,
  ]));
  const sheet = await outputSheet(result);
  assert.deepEqual(['D3', 'E3', 'F3', 'D4', 'E4', 'F4', 'D5', 'E5', 'D6', 'E7', 'E8', 'E9'].map(cell => sheet.getCell(cell).value),
    ['Calls', 'Appointment Rate', 'Net Calls', 100, 0.5, 90, 0, 0.5, null, null, null, null]);
  assert.equal(sheet.getCell('E4').numFmt, '0.0%');
  assert.deepEqual(result.variables.weekly, { total: 5, matched: 3, unmatched: 1, ambiguous: 1, duplicates: 1, invalid: 1 });
  assert.equal(result.variables.needsReview, true);
});

test('combines rows for the same person with a second match column, then calculates a rate from totals', async () => {
  const result = await executeFlow(flow([
    create('Report', 'Scorecard'), create('Inputs', 'Weekly'),
    paste('Report', 'Scorecard', 'A1', 'Agent Name\tID\nSam Lee\tABC\nSam Lee\tXYZ'),
    paste('Inputs', 'Weekly', 'A1',
      'Rep Name\tID\tCalls\tQA\tVolume\tWeek Ending\nSam Lee\tABC\t4\t12\t20\t2026-12-01\nSam Lee\tABC\t6\t24\t50\t2026-12-08\nSam Lee\tXYZ\t18\t9\t10\t2026-12-08\nSam Lee\tABC\t1000\t1000\t1000\t2026-11-30'),
    lookup({
      statsKey2: pickedHeading('ID'), reportKey2: pickedHeading('ID'), repeated: 'combine',
      dateMode: 'range', dateColumn: pickedHeading('Week Ending'), startDate: '2026-12-01', endDate: '2026-12-08',
      outputs: [
        { mode: 'copy', column: 'C', aggregate: 'sum' },
        { mode: 'math', left: pickedHeading('QA'), right: pickedHeading('Volume'), operator: 'divide', name: 'Rate' },
        { mode: 'expression', name: 'Custom rate', expression: '[QA] / [#E]', aggregate: 'sum' },
      ],
    }), exportReport,
  ]));
  const sheet = await outputSheet(result);
  assert.deepEqual(['D2', 'E2', 'F2', 'D3', 'E3', 'F3'].map(cell => sheet.getCell(cell).value),
    [10, 36 / 70, 36 / 70, 18, 0.9, 0.9]);
  assert.deepEqual(result.variables.matchResult, { total: 2, matched: 2, unmatched: 0, ambiguous: 0, duplicates: 1, invalid: 0 });
});

test('only selects requested saved columns in batches and leaves a tied newest date unresolved', async () => {
  const calls = [];
  const events = [];
  const reports = [];
  const pages = [
    { rows: [{ values: ['Bea', '2026-12-02', 3] }, { values: ['Dee', '2026-12-04', 7] }], scanned: 10, done: false },
    { rows: [{ values: ['Bea', '2026-12-08', 4] }, { values: ['Dee', '2026-12-04', 8] }], scanned: 20, done: true },
  ];
  const result = await executeFlow(flow([
    create('Report', 'Scorecard'),
    paste('Report', 'Scorecard', 'A1', 'Agent Name\nBea\nDee\nMia'),
    lookup({
      statsType: 'saved', sourceId: 'retail-weekly', sourceSheet: 'Stats', statsKey: 'A', dateColumn: 'C', reviewMatches: true,
      repeated: 'latest', dateMode: 'last-days', lastDays: 8, outputs: [{ mode: 'copy', column: 'F' }],
    }),
    exportReport,
  ]), {}, {
    today: () => new Date(2026, 11, 8, 12),
    onEvent: event => events.push(event),
    prompt: async form => { reports.push(form); return true; },
    async savedData(request) {
      calls.push(request);
      if (request.type === 'open') return { cursor: 'weekly', headers: ['Rep Name', 'Week Ending', 'Calls'], total: 20 };
      if (request.type === 'next') return pages.shift();
    },
  });
  const sheet = await outputSheet(result);
  assert.deepEqual(['D2', 'D3', 'D4'].map(cell => sheet.getCell(cell).value), [4, null, null]);
  assert.deepEqual(calls[0], {
    type: 'open', sourceId: 'retail-weekly', sourceSheet: 'Stats', columns: ['A', 'C', 'F'], matchMode: 'all',
    matchColumn: 'A', keys: ['bea', 'dee', 'mia'], dateColumn: 'C', startDate: '2026-12-01', endDate: '2026-12-08',
  });
  assert.deepEqual(calls.map(call => call.type), ['open', 'next', 'next', 'close']);
  assert.ok(events.some(event => event.type === 'progress' && event.done === 45));
  assert.deepEqual(reports[0].rows, [
    ['Bea', 2, 'Several matches. Used your repeated-row setting.', 4],
    ['Dee', 3, 'Several possible matches. Left blank.', null],
    ['Mia', 4, 'No matching stats', null],
  ]);
});

test('Check matches displays projected results without writing or replacing report cells', async () => {
  const sample = [];
  const start = [
    create('Report', 'Scorecard'), create('Inputs', 'Weekly'),
    paste('Report', 'Scorecard', 'A1', 'Agent Name\tExisting\nAda\tKeep this'),
    paste('Inputs', 'Weekly', 'A1', 'Rep Name\tCalls\nAda\t3'),
  ];
  const configured = flow([...start, lookup({ outputColumn: 'B', checkOnly: true }), exportReport]);
  const result = await executeFlow(configured, { mode: 'test', throughStepId: 'step-4' }, {
    prompt: async form => { sample.push(form.rows); return true; },
  });
  assert.equal(result.status, 'tested', result.message);
  assert.deepEqual(sample, [[['Ada', 2, 'Matched', 3]]]);
  assert.deepEqual(result.inspector.books[0].sheets[0].rows, [['Ada', 'Keep this']]);
  assert.equal(result.variables.matchResult.matched, 1);

  const collision = await executeFlow(flow([...start, lookup({ outputColumn: 'B' }), exportReport]));
  assert.equal(collision.status, 'failed');
  assert.match(collision.message, /Destination cell B1 is already in use/);
});

test('a selected segment of the report leaves skipped rows alone and uses the report heading row', async () => {
  const result = await executeFlow(flow([
    create('Report', 'Scorecard'), create('Inputs', 'Weekly'),
    paste('Report', 'Scorecard', 'A1', 'Agent Name\nAda\nBea\nCee'),
    paste('Inputs', 'Weekly', 'A1', 'Rep Name\tCalls\nAda\t3\nBea\t9\nCee\t12'),
    lookup({ reportKey: 'A3:A3' }),
    exportReport,
  ]));
  const sheet = await outputSheet(result);
  assert.deepEqual(['D1', 'D2', 'D3', 'D4'].map(cell => sheet.getCell(cell).value),
    ['Calls', null, 9, null]);
});

test('requires a date column when limiting dates or reading the newest stats row', () => {
  const inputs = [create('Report', 'Scorecard'), create('Inputs', 'Weekly')];
  for (const settings of [{ repeated: 'latest' }, { dateMode: 'last-days' }]) {
    const report = validateFlow(flow([...inputs, lookup(settings), exportReport]));
    assert.ok(report.errors.some(error => /Choose the stats date column/.test(error.message)));
  }
});

