import assert from 'node:assert/strict';
import test from 'node:test';
import { executeFlow } from '../src/engine.mjs';
import { createWorkbook, readWorkbook, writeWorkbook } from '../src/workbooks.mjs';

async function run(rows, actions) {
  const workbook = createWorkbook();
  workbook.addWorksheet('Log').addRows(rows);
  const bytes = await writeWorkbook(workbook);
  const steps = [['request-file', { alias: 'Input' }], ...actions].map(([action, params], index) => ({
    id: 'step-' + index, action, params,
  }));
  return executeFlow({ id: 'native-count', name: 'Native count', schemaVersion: 1, steps }, {}, {
    prompt(request) {
      assert.equal(request.kind, 'files');
      return [{ name: 'Input.xlsx', bytes }];
    },
  });
}

const save = ['export-workbook', { book: 'Input', name: 'Counts' }];

test('Count Cells writes numeric, filled, empty, unique, and row counts as editable numbers', async () => {
  const rows = [
    ['Status', 'Score', 'Coach'],
    ['Open', 0, 'Sally'],
    ['Open', 3, 'John'],
    [' ', null, ' sally '],
    ['Pending', false, null],
  ];
  const modes = ['numbers', 'filled', 'empty', 'unique', 'rows'];
  const steps = modes.map((mode, i) => ['count-cells', {
    book: 'Input', range: 'A2:C5', mode, destination: 'F' + (i + 2), store: mode + 'Count',
  }]);
  const result = await run(rows, [...steps, save]);

  assert.equal(result.status, 'completed', result.message);
  assert.deepEqual(result.variables, { numbersCount: 2, filledCount: 9, emptyCount: 3, uniqueCount: 7, rowsCount: 4 });
  const [output] = result.outputs;
  const sheet = (await readWorkbook(output.bytes, output.name)).getWorksheet('Log');
  assert.deepEqual(modes.map((_mode, i) => sheet.getCell('F' + (i + 2)).value), [2, 9, 3, 7, 4]);
});

test('Count Ifs uses headings, row scope, literal text, and intersection or union matching', async () => {
  const rows = [
    ['Coaching log'],
    ['Coach', 'Coaching Type', 'Score', 'Review'],
    ['John Doe', 'Call* Quality', 0.9, null],
    ['JOHN DOE', 'Call Quality', 0.76, 'reviewed'],
    ['Sally Seashell', 'Appointment Rate', 0.8, null],
    ['Sally Seashell', 'Call* Quality', 0.55, true],
    ['Other', 'Case', 0.85, null],
    [],
    ['John Doe', 'Call* Quality', 0.99, true],
  ];
  const setup = { book: 'Input', range: 'A2:D8', headerRow: 2 };
  const result = await run(rows, [
    ['count-if', { ...setup, column: 'Coaching Type', operator: 'contains', value: '*', destination: 'F2', store: 'literal' }],
    ['count-ifs', { ...setup, conditions: [
      { column: 'Coach', operator: 'equals', value: ' john doe ' },
      { column: 'Score', operator: 'at-least', value: '80%' },
    ], destination: 'F3', store: 'both' }],
    ['count-ifs', { ...setup, logic: 'any', conditions: [
      { column: 'Coaching Type', operator: 'contains', value: '*' },
      { column: 'Review', operator: 'is-blank' },
    ], destination: 'F4', store: 'either' }],
    ['store-cell-value', { book: 'Input', range: 'F3', store: 'readByLaterStep' }],
    save,
  ]);

  assert.equal(result.status, 'completed', result.message);
  assert.deepEqual(result.variables, { literal: 2, both: 1, either: 4, readByLaterStep: 1 });
  const [output] = result.outputs;
  const sheet = (await readWorkbook(output.bytes, output.name)).getWorksheet('Log');
  assert.deepEqual(['F2', 'F3', 'F4'].map(cell => sheet.getCell(cell).value), [2, 1, 4]);
});

test('a result can go to another workbook, or only to a variable, including zero', async () => {
  const result = await run([['Open', 1], ['', 2]], [
    ['create-workbook', { alias: 'Output', sheetName: 'Counts' }],
    ['count-if', { book: 'Input', headerRow: 0, column: '#A', value: 'Closed',
      destinationBook: 'Output', destination: 'A1', store: 'closedCount' }],
    ['count-if', { book: 'Input', headerRow: 0, column: 'A', operator: 'is-blank', store: 'blankStatuses' }],
    ['export-workbook', { book: 'Output', name: 'Separate counts' }],
  ]);

  assert.equal(result.status, 'completed', result.message);
  assert.deepEqual(result.variables, { closedCount: 0, blankStatuses: 1 });
  const [output] = result.outputs;
  const sheet = (await readWorkbook(output.bytes, output.name)).getWorksheet('Counts');
  assert.equal(sheet.getCell('A1').value, 0);
});

test('Count If does not replace a result cell or publish a variable without explicit permission', async () => {
  const result = await run([['Coach', 'Result'], ['Mia', 'Keep me']], [
    ['count-if', { book: 'Input', column: 'Coach', value: 'Mia', destination: 'B2', store: 'miaCount' }],
    save,
  ]);

  assert.equal(result.status, 'failed');
  assert.match(result.message, /B2.*already in use/i);
  assert.equal(Object.hasOwn(result.variables, 'miaCount'), false);
  assert.deepEqual(result.inspector.books[0].sheets[0].rows, [['Mia', 'Keep me']]);
});
