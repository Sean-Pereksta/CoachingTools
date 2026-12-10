import assert from 'node:assert/strict';
import test from 'node:test';
import { executeFlow } from '../src/engine.mjs';
import { readWorkbook } from '../src/workbooks.mjs';

const create = (alias, sheetName) => ['create-workbook', { alias, sheetName }];
const paste = (book, sheet, destination, values) => ['paste-delimited', { book, sheet, destination, values }];
const save = ['export-workbook', { book: 'Report', name: 'Coaching counts' }];

function run(steps) {
  return executeFlow({
    id: 'count-matching-test', name: 'Count coachings', schemaVersion: 1,
    steps: steps.map(([action, params], index) => ({ action, id: `step-${index}`, params })),
  });
}

async function exportedSummary(result) {
  assert.equal(result.status, 'completed', result.message);
  const [file] = result.outputs;
  const workbook = await readWorkbook(file.bytes, file.name);
  return workbook.getWorksheet('Summary');
}

test('counts each selected coaching type beside the original names and makes the numbers available immediately', async () => {
  const result = await run([
    create('Report', 'Summary'), create('Log', 'Coaching Log'),
    paste('Report', 'Summary', 'B3', 'Coach\tTeam\nJohn Doe\tEast\n\tKeep this gap\nSally Seashell\tWest\nNo Matches\tEast\nJohn Doe\tCopy'),
    paste('Log', 'Coaching Log', 'C2', [
      'Session ID\tCoaching Type\tCoach',
      '1\tAppointment Rate\tJohn Doe',
      '2\tAppointment Rate\t JOHN DOE ',
      '3\tCall Quality\tJohn Doe',
      '4\t Appointment Rate \t sally seashell ',
      '5\tCall Quality\tSally Seashell',
      '6\tcall quality\tSally Seashell',
      '7\tCall Quality Review\tSally Seashell',
      '8\tAppointment Rate\t',
    ].join('\n')),
    ['count-matching-rows', {
      book: 'Report', sheet: 'Summary', nameColumn: 'Coach', summaryHeaderRow: 3,
      sourceBook: 'Log', sourceSheet: 'Coaching Log', sourceHeaderRow: 2,
      sourceNameColumn: 'Coach', categoryColumn: 'Coaching Type', outputColumn: 'D',
      counts: [{ value: 'Appointment Rate', heading: '' }, { value: 'Call Quality', heading: 'QA Count' }],
    }],
    ['store-cell-value', { book: 'Report', sheet: 'Summary', range: 'D4', store: 'appointmentCount' }],
    ['store-cell-value', { book: 'Report', sheet: 'Summary', range: 'E7', store: 'zeroCount' }],
    save,
  ]);

  const summary = await exportedSummary(result);
  assert.equal(result.variables.appointmentCount, 2);
  assert.equal(result.variables.zeroCount, 0);
  assert.deepEqual(['D3', 'E3', 'D4', 'E4', 'D5', 'E5', 'D6', 'E6', 'D7', 'E7', 'D8', 'E8'].map(address => summary.getCell(address).value),
    ['Appointment Rate', 'QA Count', 2, 1, null, null, 1, 2, 0, 0, 2, 1]);
  assert.equal(summary.getCell('C5').value, 'Keep this gap');
});

test('builds a summary for a typed name list using a log in the same workbook', async () => {
  const result = await run([
    create('Report', 'Summary'),
    ['create-worksheet', { book: 'Report', name: 'Coachings' }],
    paste('Report', 'Coachings', 'A1', 'Coach\tNotes\tTopic\nSally Seashell\tReviewed\tCall Quality\nJohn Doe\tReviewed\tAppointment Rate'),
    ['count-matching-rows', {
      book: 'Report', sheet: 'Summary', nameMode: 'list', names: ' Sally Seashell \r\n\r\nJohn Doe\r\nNo Matches',
      sourceSheet: 'Coachings', sourceNameColumn: 'A2', categoryColumn: 'C',
      counts: [{ value: 'Appointment Rate' }, { value: 'Call Quality' }],
    }],
    save,
  ]);

  const summary = await exportedSummary(result);
  assert.deepEqual(['B1', 'C1', 'A2', 'B2', 'C2', 'A3', 'B3', 'C3', 'A4', 'B4', 'C4'].map(address => summary.getCell(address).value),
    ['Appointment Rate', 'Call Quality', 'Sally Seashell', 0, 1, 'John Doe', 1, 0, 'No Matches', 0, 0]);
});

test('rejects a count destination with occupied cells without writing partial results', async () => {
  const result = await run([
    create('Report', 'Summary'), create('Log', 'Coachings'),
    paste('Report', 'Summary', 'A1', 'Coach\nJohn Doe'),
    paste('Report', 'Summary', 'C2', 'Keep me'),
    paste('Log', 'Coachings', 'A1', 'Coach\tCategory\nJohn Doe\tAppointment Rate'),
    ['count-matching-rows', {
      book: 'Report', sheet: 'Summary', nameColumn: 'A2', sourceBook: 'Log', sourceSheet: 'Coachings',
      sourceNameColumn: 'Coach', categoryColumn: 'Category', outputColumn: 'B',
      counts: [{ value: 'Appointment Rate' }, { value: 'Call Quality' }],
    }],
    save,
  ]);

  assert.equal(result.status, 'failed');
  assert.match(result.message, /C2.*already in use/i);
  assert.equal(result.outputs.length, 0);
  assert.deepEqual(result.inspector.books[0].sheets[0].rows, [['John Doe', '', 'Keep me']]);
});

test('a Count Ifs step and flow decision can consume the coaching totals before export', async () => {
  const result = await run([
    create('Report', 'Summary'),
    ['create-worksheet', { book: 'Report', name: 'Coachings' }],
    paste('Report', 'Coachings', 'A1', 'Coach\tTopic\nJohn Doe\tAppointment Rate\nJohn Doe\tCall Quality\nSally Seashell\tCall Quality'),
    ['count-matching-rows', {
      book: 'Report', sheet: 'Summary', nameMode: 'list', names: 'John Doe\nSally Seashell',
      sourceSheet: 'Coachings', sourceNameColumn: 'Coach', categoryColumn: 'Topic',
      counts: [{ value: 'Appointment Rate' }, { value: 'Call Quality' }],
    }],
    ['count-ifs', {
      book: 'Report', sheet: 'Summary', destination: 'E2', store: 'coachesWithBoth',
      conditions: [
        { column: 'Appointment Rate', operator: 'greater-than', value: '0' },
        { column: 'Call Quality', operator: 'greater-than', value: '0' },
      ],
    }],
    ['if', { condition: 'coachesWithBoth = 1' }],
    ['set-variable', { variable: 'decision', valueType: 'text', value: 'Both coaching types' }],
    ['end-if', {}],
    save,
  ]);
  const summary = await exportedSummary(result);
  assert.equal(result.variables.coachesWithBoth, 1);
  assert.equal(result.variables.decision, 'Both coaching types');
  assert.equal(summary.getCell('E2').value, 1);
});
