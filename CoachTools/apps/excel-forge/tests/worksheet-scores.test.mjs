import assert from 'node:assert/strict';
import test from 'node:test';
import { actions, executeFlow } from '../src/engine.mjs';
import { actionSummary, editorParams, priorInputContext } from '../src/editor-assists.mjs';
import { readWorkbook } from '../src/workbooks.mjs';

const book = 'Input';
const sheet = 'Names';
const input = { book, sheet };
const create = ['create-workbook', { alias: book, sheetName: sheet }];
const add = name => ['create-worksheet', { book, name }];
const paste = (values, targetSheet = sheet, destination = 'A1') => ['paste-delimited', { book, sheet: targetSheet, destination, values }];
const simple = (action, params) => [action, { ...input, setupMode: 'columns', ...params }];
const exportBook = ['export-workbook', { book, name: 'Score Results', format: 'xlsx' }];
const flow = steps => ({
  schemaVersion: 1, name: 'Worksheet stats',
  steps: steps.map(([action, params], index) => ({ id: `step-${index}`, action, params })),
});

async function workbook(steps) {
  const result = await executeFlow(flow([...steps, exportBook]));
  assert.equal(result.status, 'completed', result.message);
  const output = result.outputs[0];
  return readWorkbook(output.bytes, output.name);
}

const readRows = (sheet, width) => Array.from({ length: sheet.rowCount }, (_, row) =>
  Array.from({ length: width }, (_, column) => sheet.findCell(row + 1, column + 1)?.value ?? null));

test('new steps offer simple settings while saved configurations still default to advanced', () => {
  const getAction = id => actions.find(action => action.id === id);
  for (const id of ['extract-unique', 'match-bring-columns', 'rank']) {
    const action = getAction(id);
    assert.equal(editorParams(action).setupMode, 'advanced');
    assert.equal(editorParams(action, action.newStepParams).setupMode, id === 'match-bring-columns' ? 'guided' : 'columns');
  }
  const [match] = flow([simple('match-bring-columns', { rightSheet: 'Lookup' })]).steps;
  assert.deepEqual(priorInputContext([match], getAction), input);
  assert.match(actionSummary(match, getAction(match.action)), /Lookup by name/);
});

test('simple extraction, matching, and ranking use first cells and preserve gaps in the report', async () => {
  const output = await workbook([
    create, add('Lookup'), add('Source'),
    paste('Names\n  Ada \nBEN\n\nLee\nNia\nAda', 'Source', 'C3'),
    simple('extract-unique', { sheet: 'Source', firstValue: 'C4:C8', destinationMode: 'fixed', destinationSheet: sheet, destination: 'B4' }),
    paste('Neighbor', sheet, 'E6'),
    paste('Agent\tVolume\tRate\nben\t12\t0.91\nada\t14\t0.91\n\nLEE\t5\t0.63\nlee\t8\t0.72', 'Lookup', 'B6'),
    simple('match-bring-columns', {
      namesStart: 'B4', rightSheet: 'Lookup', lookupNamesStart: 'B7',
      columnsToBring: [{ start: 'D' }, { start: 'C7', heading: 'Calls' }], matchOutputStart: 'F4',
    }),
    simple('rank', { scoreStart: 'F4', rankStart: 'H4', result: 'Place', ties: 'dense' }),
  ]);
  const report = output.getWorksheet(sheet);
  assert.deepEqual(['B4', 'B5', 'B6', 'B7', 'B8'].map(cell => report.getCell(cell).value), ['  Ada ', 'BEN', 'Lee', 'Nia', null]);
  assert.deepEqual(['F3', 'G3', 'H3'].map(cell => report.getCell(cell).value), ['Rate', 'Calls', 'Place']);
  assert.deepEqual(['F4', 'G4', 'H4', 'G5', 'H5', 'F6', 'F7', 'E6'].map(cell => report.getCell(cell).value),
    [0.91, 14, 1, 12, 1, null, null, 'Neighbor']);
});

test('extracts distinct values across a row and writes them across or down', async () => {
  const output = await workbook([
    create, add('Source'),
    paste('Left\tBeta\t\tAlpha\tbETA\t0\tRight', 'Source', 'A5'),
    simple('extract-unique', { sheet: 'Source', firstValue: 'B5:F5', destinationMode: 'fixed', destinationSheet: sheet,
      destination: 'D3', outputDirection: 'across', outputHeader: 'Unique' }),
    simple('extract-unique', { sheet: 'Source', firstValue: '5:5', destinationMode: 'fixed', destinationSheet: sheet, destination: 'A3' }),
  ]);
  const report = output.getWorksheet(sheet);
  assert.deepEqual(['D3', 'E3', 'F3', 'G3', 'H3', 'D4'].map(address => report.getCell(address).value),
    ['Unique', 'Beta', 'Alpha', 0, null, null]);
  assert.deepEqual(['A3', 'A4', 'A5', 'A6', 'A7', 'A8'].map(address => report.getCell(address).value),
    ['Left', 'Beta', 'Alpha', 0, 'Right', null]);
});

test('scorecard matches names across workbooks and applies ordered score and rank rules', async () => {
  const output = await workbook([
    create, add('Rates'),
    paste('Rep\nAna Moore\nBea West\nClive Reed'),
    paste('Representative\tCash Rate\nWest, Bea\t82%\nMoore, Ana\t85%\nReed, Clive\t0%', 'Rates', 'B3'),
    ['create-workbook', { alias: 'Lookup', sheetName: 'Calls' }],
    ['paste-delimited', { book: 'Lookup', sheet: 'Calls', destination: 'C5', values: 'Name\tCalls\nClive Reed\t95\nBea West\t120\nAna Moore\t100\nDevin Wade\t130' }],
    ['build-scorecard', {
      ...input, nameMatch: 'name', includeOtherNames: true,
      metrics: [
        { sheet: 'Rates', namesStart: 'B4', scoreStart: 'C', mode: 'thresholds', rules: [
          { operator: 'gte', threshold: '85%', points: 10 },
          { operator: 'between', threshold: '80%', upper: '85%', points: 5 },
        ] },
        { book: 'Lookup', sheet: 'Calls', namesStart: 'C6', scoreStart: 'D6', mode: 'rank', rules: [
          { operator: 'eq', threshold: 1, points: 12 },
          { operator: 'between', threshold: 2, upper: 3, points: 8 },
        ] },
      ],
    }],
  ]);
  assert.deepEqual(readRows(output.getWorksheet('Scorecard'), 8), [
    ['Rep', 'Cash Rate', 'Cash Rate Points', 'Calls', 'Calls Rank', 'Calls Points', 'Overall Score', 'Overall Rank'],
    ['Ana Moore', 0.85, 10, 100, 3, 8, 18, 1],
    ['Bea West', 0.82, 5, 120, 2, 8, 13, 2],
    ['Clive Reed', 0, 0, 95, 4, 0, 0, 3],
    ['Devin Wade', null, null, 130, 1, 12, null, null],
  ]);
});

test('combines existing rank columns, keeps unscored names, and writes to a chosen cell', async () => {
  const output = await workbook([
    create, add('Worksheet ranks'), add('Report'),
    paste('Rep\nJules\nHayden\nPat'),
    paste('Name\tRank 1\tRank 2\nPat\t4\tbad\nHayden\t1\t2\nJules\t2\t1', 'Worksheet ranks'),
    paste('Keep', 'Report', 'B4'),
    ['build-scorecard', {
      ...input, destinationMode: 'fixed', destinationSheet: 'Report', destination: 'C4',
      metrics: ['B', 'C'].map(scoreStart => ({ sheet: 'Worksheet ranks', scoreStart, mode: 'rank-column' })),
    }],
  ]);
  const report = output.getWorksheet('Report');
  assert.deepEqual(readRows(report, 7).slice(3), [
    [null, 'Keep', 'Rep', 'Rank 1', 'Rank 2', 'Overall Score', 'Overall Rank'],
    [null, null, 'Jules', 2, 1, 1.5, 1],
    [null, null, 'Hayden', 1, 2, 1.5, 1],
    [null, null, 'Pat', 4, null, null, null],
  ]);
  assert.equal(report.getCell('F5').numFmt, '0.00');
});

test('writes just the overall score and rank alongside existing names with blank rows', async () => {
  const output = await workbook([
    create, add('Rankings'),
    paste('Name\tNote\nJules\tOriginal\n\nPat\tKeep\nHayden\tAlso keep', sheet, 'A3'),
    paste('Rep\tRank\nHayden\t1\nJules\t2\nPat\t3', 'Rankings'),
    ['build-scorecard', {
      ...input, namesStart: 'A4', outputMode: 'column', overallStart: 'C4',
      metrics: [{ sheet: 'Rankings', namesStart: 'A2', scoreStart: 'B', mode: 'rank-column' }],
    }],
  ]);
  assert.equal(output.getWorksheet('Scorecard'), undefined);
  assert.deepEqual(readRows(output.getWorksheet(sheet), 4).slice(2), [
    ['Name', 'Note', 'Overall Score', 'Overall Rank'],
    ['Jules', 'Original', 2, 2],
    [null, null, null, null],
    ['Pat', 'Keep', 3, 3],
    ['Hayden', 'Also keep', 1, 1],
  ]);
});
