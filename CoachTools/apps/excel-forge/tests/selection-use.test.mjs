import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkbook, workbookActions } from '../src/workbooks.mjs';

function testWorkbook() {
  const sheet = createWorkbook().addWorksheet('Report');
  const sizes = [];
  const context = { sheet: () => sheet, sheets: () => [sheet], record: count => sizes.push(count) };
  const run = (id, params) => {
    const action = workbookActions.find(item => item.id === id);
    const defaults = Object.fromEntries(action.fields.map(field => [field.key, field.default]));
    return action.run(context, { ...defaults, ...params });
  };
  return { sheet, sizes, run };
}

test('formatting and clearing a filtered selection preserve excluded cells', () => {
  const { sheet, sizes, run } = testWorkbook();
  const range = 'B2:B3,D2';
  sheet.getCell('B2').value = 0;
  sheet.getCell('B3').value = { formula: '2+2', result: 4 };
  sheet.getCell('C2').value = 'Excluded';
  sheet.getCell('D2').value = 'Selected';
  sheet.getCell('C2').font = { bold: true };
  run('format-fill', { range, color: '#DEFADE' });
  run('format-number', { range, format: '#,##0' });
  assert.deepEqual(sizes, [3, 3]);
  for (const address of ['B2', 'B3', 'D2']) {
    assert.equal(sheet.getCell(address).fill.fgColor.argb, 'FFDEFADE');
    assert.equal(sheet.getCell(address).numFmt, '#,##0');
  }
  assert.equal(sheet.getCell('C2').fill, undefined);
  assert.equal(sheet.getCell('C2').numFmt, undefined);
  run('clear-contents', { range, confirm: true });
  run('clear-formatting', { range });
  for (const address of ['B2', 'B3', 'D2']) {
    assert.equal(sheet.getCell(address).value, null);
    assert.equal(sheet.getCell(address).fill, undefined);
  }
  assert.equal(sheet.getCell('C2').value, 'Excluded');
  assert.equal(sheet.getCell('C2').font.bold, true);
});

test('overlapping ranges edit each included cell only once', () => {
  const { sheet, sizes, run } = testWorkbook();
  for (const address of ['A1', 'A2', 'B1', 'B2', 'C1']) sheet.getCell(address).value = 1;
  run('add-number', { range: 'A1:B2,B1:C1', amount: 2 });
  assert.deepEqual(sizes, [5]);
  for (const address of ['A1', 'A2', 'B1', 'B2', 'C1']) assert.equal(sheet.getCell(address).value, 3);
  assert.equal(sheet.findCell('C2'), undefined);
});

test('validates the full selection before an in-place operation', () => {
  const { sheet, run } = testWorkbook();
  sheet.getCell('C2').value = 'Keep';
  assert.throws(() => run('set-range', { range: 'A1,C2', value: 'Change' }), /C2 already contains/);
  assert.equal(sheet.getCell('A1').value, null);
  assert.equal(sheet.getCell('C2').value, 'Keep');
  assert.throws(() => run('format-bold', { range: 'A1,' }), /between each comma/);
  assert.throws(() => run('format-bold', { range: 'A1,C0' }), /could not be resolved/);
  assert.throws(() => run('format-bold', { range: 'A1:A1048576,C1:C1048576' }), /more than .* cells/);
  assert.equal(sheet.getCell('A1').font, undefined);
  assert.equal(sheet.rowCount, 2);
});

test('actions that need one rectangle report a clear error for a filtered selection', () => {
  const { sheet, run } = testWorkbook();
  sheet.getCell('A1').value = 'Header';
  for (const id of ['copy-range', 'transpose-range', 'merge-cells']) {
    assert.throws(() => run(id, { range: 'A1,A3', destination: 'D1' }), /needs one rectangular range/);
  }
  assert.equal(sheet.findCell('D1'), undefined);
  assert.equal(workbookActions.find(item => item.id === 'copy-range').acceptsRangeUnion, undefined);
  assert.equal(workbookActions.find(item => item.id === 'format-fill').acceptsRangeUnion, true);
});
