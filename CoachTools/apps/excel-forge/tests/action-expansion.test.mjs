import assert from 'node:assert/strict';
import test from 'node:test';
import { executeFlow } from '../src/engine.mjs';
import { readWorkbook } from '../src/workbooks.mjs';
import { XlsxArchive } from '../src/xlsx-zip.mjs';

const input = { book: 'Input', sheet: 'Data' };
const workflow = steps => ({
  schemaVersion: 1, id: 'action-expansion', name: 'Action expansion',
  steps: steps.map(([action, params], index) => ({ id: 's' + index, action, params })),
});
const create = ['create-workbook', { alias: 'Input', sheetName: 'Data' }];
const paste = (values, params = {}) => ['paste-delimited', { ...input, values, ...params }];
const output = ['export-workbook', { book: 'Input', name: 'Results', format: 'xlsx' }];

async function run(steps) {
  const result = await executeFlow(workflow([...steps, output]));
  assert.equal(result.status, 'completed', result.message);
  const { bytes, name } = result.outputs[0];
  return { result, bytes, book: await readWorkbook(bytes, name) };
}

test('extracts names below View Discounts at Data!A1 and appends after the last occupied row', async () => {
  const { book } = await run([
    create,
    ['create-worksheet', { book: 'Input', name: 'Discounts' }],
    paste('View Discounts\tAmount\nJules\t9\nAda\t5\njules\t7\nRae\t4', { sheet: 'Discounts', destination: 'C3' }),
    ['extract-unique', { book: 'Input', sheet: 'Discounts',
      rangePicker: { mode: 'find', text: 'View Discounts', rowOffset: 1, width: 1, heightMode: 'used-edge' },
      order: 'asc', destinationMode: 'fixed', destinationSheet: 'Data', destination: 'A1' }],
    paste('Unrelated', { destination: 'H20' }),
    ['append-range', { book: 'Input', sheet: 'Discounts', range: 'C4:D4', destinationSheet: 'Data', destinationMode: 'after', destinationColumn: 'A', paste: 'values' }],
  ]);
  const sheet = book.getWorksheet('Data');
  assert.deepEqual([1, 2, 3, 4].map(row => sheet.getCell(row, 1).value), ['Ada', 'Jules', 'Rae', 'Jules']);
  assert.equal(sheet.getCell('B4').value, 9);
  assert.equal(sheet.getCell('H20').value, 'Unrelated');
});

test('uses saved, relative, matching, blank, new-sheet, and empty-column destinations', async () => {
  const { book } = await run([
    create, paste('Team\t\tScore\nAda\t\t0\n\nRae\t\t9'),
    ['find-cell-range', { ...input, anchor: 'fixed-cell', cell: 'D6', heightMode: 'fixed', height: 1, width: 1, store: 'targetCell' }],
    ['set-cell', { ...input, destinationMode: 'saved', destinationSelection: 'targetCell', value: 'Saved' }],
    ['set-cell', { ...input, destinationMode: 'relative', destinationText: 'Score', destinationRowOffset: 1, destinationColumnOffset: 1, value: 'Relative' }],
    ['set-cell', { ...input, destinationMode: 'matching', destinationSearch: 'A:A', destinationText: 'Rae', destinationColumn: 'D', value: 'Matched' }],
    paste('First\nSecond', { destinationMode: 'blank', destinationColumn: 'A', destinationStartRow: 2 }),
    ['set-cell', { ...input, destinationMode: 'column', value: 'Gap' }],
    ['set-cell', { ...input, destinationMode: 'new', destinationNewSheet: 'Export', value: 'New' }],
    ['set-cell', { ...input, destinationMode: 'after-column', value: 'After' }],
  ]);
  const sheet = book.getWorksheet('Data');
  assert.equal(sheet.getCell('A3').value, null);
  assert.deepEqual(['D6', 'D2', 'D4', 'A5', 'A6', 'B1', 'E1'].map(cell => sheet.getCell(cell).value),
    ['Saved', 'Relative', 'Matched', 'First', 'Second', 'Gap', 'After']);
  assert.equal(book.getWorksheet('Export').getCell('A1').value, 'New');
});

test('cleans a selected block, keeps zero and formulas, and preserves neighboring data', async () => {
  const { book } = await run([
    create, paste('Name\tTeam\tScore\tNote\nSam\tB\t0\tone\nSam\tB\t8\ttwo\n\t\t\tthree\nAlex\tA\t5\tfour\nSam\tA\t2\tfive'),
    ['remove-duplicates', { ...input, range: 'A1:C6', columns: 'Name, Team', hasHeader: true }],
    ['remove-blank-rows', { ...input, range: 'A1:C6', columns: 'A,B', hasHeader: true }],
    ['sort-data', { ...input, range: 'A1:C4', sortKeys: [{ column: 'Team', direction: 'asc' }, { column: 'Score', direction: 'desc' }] }],
    ['fill-blanks', { ...input, range: 'C5:C6', fillMethod: 'formula', fillFormula: '=C4+1' }],
    ['fill-blanks', { ...input, range: 'B5:B6', fillMethod: 'previous' }],
    paste('0\t\t7\n\t8\t9', { destination: 'F1' }),
    ['remove-blank-cells', { ...input, range: 'F1:H2', direction: 'left' }],
  ]);
  const sheet = book.getWorksheet('Data');
  assert.deepEqual([2, 3, 4].map(r => [1, 2, 3].map(c => sheet.getCell(r, c).value)),
    [['Alex', 'A', 5], ['Sam', 'A', 2], ['Sam', 'B', 0]]);
  assert.deepEqual(['D2', 'D3', 'D4', 'D5', 'D6'].map(cell => sheet.getCell(cell).value), ['one', 'two', 'three', 'four', 'five']);
  assert.equal(sheet.getCell('C6').formula, 'C5+1');
  assert.equal(sheet.getCell('B6').value, 'B');
  assert.deepEqual(['F1', 'G1', 'H1', 'F2', 'G2', 'H2'].map(cell => sheet.getCell(cell).value), [0, 7, null, 8, 9, null]);
});

test('filters, combines, matches, and writes a formatted weighted rate based on combined counts', async () => {
  const { book } = await run([
    create, paste('Rep ID\tTeam\tAppointments\tOpportunities\n001\tA\t1\t1\n002\tA\t2\t9\n003\tB\t1\t2'),
    ['create-worksheet', { book: 'Input', name: 'Other' }],
    paste('Team\tOpportunities\tAppointments\tRep ID\nA\t10\t6\t004\nB\t1\t0\t003', { sheet: 'Other' }),
    ['combine-worksheets', { ...input, inputs: [{ sheet: 'Other', headerRow: 1 }], outputData: 'combined' }],
    ['filter-rows', { ...input, sourceData: 'combined', filters: [{ column: 'Team', operator: '=', value: 'A' }], outputData: 'filtered' }],
    ['calculate-weighted-rates', { ...input, sourceData: 'filtered', groups: 'Team', destinationMode: 'new', destinationNewSheet: 'Rates' }],
    ['find-matching-records', { ...input, rightSheet: 'Other', leftKeys: 'Rep ID', outputSheet: 'Matches' }],
    ['find-missing-records', { ...input, rightSheet: 'Other', leftKeys: 'Rep ID', outputSheet: 'Missing' }],
  ]);
  const rates = book.getWorksheet('Rates');
  assert.equal(rates.getCell('B2').value, 9 / 20);
  assert.equal(rates.getCell('B2').numFmt, '0.00%');
  assert.equal(book.getWorksheet('Matches').getCell('A2').value, '003');
  assert.equal(book.getWorksheet('Missing').getCell('A3').value, '002');
});

test('exports connected native PivotTable, cache and chart parts with data and filters', async () => {
  const { book, bytes } = await run([
    create, paste('Team\tWeek\tPopulation\tAppointments\tOpportunities\nA\t1\tRetail\t2\t10\nA\t2\tRetail\t7\t10\nB\t1\tReferral\t4\t5'),
    ['create-pivot-table', { ...input, rowFields: 'Team', columnFields: 'Week', filterFields: 'Population',
      measures: [{ column: 'Appointments', operation: 'sum' }, { column: 'Opportunities', operation: 'average' }], destinationNewSheet: 'Pivot' }],
    ['add-chart', { ...input, categories: 'A2:A4', values: 'D2:D4', destinationMode: 'new', destinationNewSheet: 'Chart' }],
  ]);
  const pivot = book.getWorksheet('Pivot');
  assert.equal(pivot.getCell('A1').value, 'Population');
  assert.equal(pivot.getCell('B6').value, 2);
  assert.equal(pivot.getCell('E6').value, 10);
  const archive = new XlsxArchive(bytes);
  assert.match(await archive.text('xl/workbook.xml'), /<calcPr.*?<pivotCaches><pivotCache cacheId="1" r:id="rIdPivot1"/);
  assert.match(await archive.text('xl/worksheets/_rels/sheet2.xml.rels'), /pivotTable1\.xml/);
  const definition = await archive.text('xl/pivotTables/pivotTable1.xml');
  assert.match(definition, /<colFields count="2"><field x="1"\/><field x="-2"\/><\/colFields>/);
  assert.match(definition, /<pageFields count="1"><pageField fld="2"/);
  assert.match(await archive.text('xl/pivotCache/pivotCacheDefinition1.xml'), /<worksheetSource ref="A1:E4" sheet="Data"/);
  assert.match(await archive.text('xl/pivotCache/pivotCacheRecords1.xml'), /<n v="2"\/><n v="10"\/>/);
  assert.match(await archive.text('xl/charts/chart3-1.xml'), /Data&apos;!\$D\$2:\$D\$4/);
});

test('writes UNIQUE as an Excel dynamic array and preserves ordinary formulas and its spill metadata on reopening', async () => {
  const { book, bytes } = await run([
    create, paste('Ada\nRae\nAda'),
    ['formula.apply', { ...input, scope: 'destination', destinationMode: 'fixed', destination: 'B1', formula: '=UNIQUE(A:A)' }],
    ['formula.apply', { ...input, target: 'C1', formula: '=SUM(1,2)' }],
    ['formula.apply', { ...input, target: 'D1', formula: '="UNIQUE(A:A)"' }],
    ['copy-formulas', { ...input, range: 'B1', destination: 'B5' }],
  ]);
  const sheet = book.getWorksheet('Data');
  assert.equal(sheet.getCell('B1').formula, '_xlfn.UNIQUE(A:A)');
  assert.equal(sheet.getCell('B1').value.dynamicArray, true);
  assert.equal(sheet.getCell('B5').value.ref, 'B5');
  assert.equal(sheet.getCell('C1').value.dynamicArray, undefined);
  assert.equal(sheet.getCell('D1').value.dynamicArray, undefined);
  const archive = new XlsxArchive(bytes);
  const worksheet = await archive.text('xl/worksheets/sheet1.xml');
  assert.match(worksheet, /<c r="B1" cm="1"><f t="array" ref="B1">_xlfn\.UNIQUE\(A:A\)<\/f>/);
  assert.doesNotMatch(worksheet, /@UNIQUE/);
  assert.match(await archive.text('xl/metadata.xml'), /<xda:dynamicArrayProperties fDynamic="1"/);
  assert.match(await archive.text('xl/_rels/workbook.xml.rels'), /relationships\/sheetMetadata/);
  assert.match(await archive.text('xl/workbook.xml'), /fullCalcOnLoad="1"/);
});
