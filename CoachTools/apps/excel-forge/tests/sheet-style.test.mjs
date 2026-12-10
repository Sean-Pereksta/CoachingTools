import assert from 'node:assert/strict';
import test from 'node:test';
import { saveActionPreset } from '../src/editor-storage.mjs';
import { withInlineRange } from '../src/inline-range.mjs';
import { sheetStyleAction } from '../src/sheet-style-action.mjs';
import { createWorkbook, readWorkbook, writeWorkbook } from '../src/workbooks.mjs';

function sheetStyleContext(workbook) {
  let count = 0;
  return {
    vars: Object.create(null),
    get count() { return count; },
    record(cells) { count += cells; },
    sheet(_book, name) { return workbook.getWorksheet(name); },
    sheets(_book, name) { return name === '*' ? workbook.worksheets : [workbook.getWorksheet(name)]; },
  };
}

test('applies a saved sheet style to a different worksheet and round-trips XLSX without changing values', async () => {
  const workbook = createWorkbook();
  const notes = workbook.addWorksheet('Notes');
  const tasks = workbook.addWorksheet('Release plan');
  notes.getCell('A1').value = 'Unchanged';
  tasks.getCell('A1').value = 'Notes outside the selected range';
  tasks.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF0000' } };
  tasks.getCell('B2').value = 'Task';
  tasks.getCell('C2').value = 'Hours';
  tasks.getCell('B3').value = 'Setup';
  tasks.getCell('C3').value = { formula: '1+2', result: 3 };
  tasks.getCell('C3').numFmt = '0.00';
  tasks.getCell('C3').font = { italic: true };
  tasks.getCell('B4').value = 'Run';
  tasks.getCell('C4').value = 0;
  tasks.getCell('D3').value = 'Outside the selected columns';
  tasks.getColumn(1).width = 34;
  tasks.views = [{ state: 'frozen', xSplit: 1, ySplit: 0, showGridLines: false }];
  const state = { presets: [] };
  saveActionPreset(state, sheetStyleAction.id, 'Project layout', {
    sheet: 'Other project', headerFill: '#17324d', headerColor: '#fefefe', fontName: 'Arial', fontSize: 12,
    bodyColor: '#17324d', firstFill: '#ffffff', secondFill: '#e5efff', widthMode: 'fixed', fixedWidth: 21,
  });
  const [style] = JSON.parse(JSON.stringify(state)).presets;
  const context = sheetStyleContext(workbook);
  sheetStyleAction.run(context, { ...style.params, sheet: 'Release plan', range: 'B2:C4' });
  assert.equal(context.count, 6);

  const result = await readWorkbook(await writeWorkbook(workbook), 'Styled release.xlsx');
  const styled = result.getWorksheet('Release plan');
  assert.equal(result.getWorksheet('Notes').getCell('A1').value, 'Unchanged');
  assert.equal(styled.getCell('A1').fill.fgColor.argb, 'FFFF0000');
  assert.equal(styled.getCell('B2').font.name, 'Arial');
  assert.equal(styled.getCell('B2').font.bold, true);
  assert.equal(styled.getCell('B2').font.color.argb, 'FFFEFEFE');
  assert.equal(styled.getCell('B2').fill.fgColor.argb, 'FF17324D');
  assert.equal(styled.getCell('B3').fill.fgColor.argb, 'FFFFFFFF');
  assert.equal(styled.getCell('B4').fill.fgColor.argb, 'FFE5EFFF');
  assert.equal(styled.getCell('C3').font.color.argb, 'FF17324D');
  assert.equal(styled.getCell('C3').font.italic, true);
  assert.equal(styled.getCell('C3').numFmt, '0.00');
  assert.deepEqual(styled.getCell('C3').value, { formula: '1+2', result: 3 });
  assert.equal(styled.getCell('C4').value, 0);
  assert.equal(styled.getCell('D3').font, undefined);
  assert.equal(styled.getColumn(1).width, 34);
  assert.equal(styled.getColumn(2).width, 21);
  assert.equal(styled.getColumn(3).width, 21);
  assert.deepEqual(styled.views.map(view => [view.state, view.xSplit, view.ySplit, view.showGridLines]), [['frozen', 1, 2, false]]);
});

test('fits selected columns, keeps existing fills when row colors are disabled, and skips empty sheets', () => {
  const workbook = createWorkbook();
  const stock = workbook.addWorksheet('Stock');
  const queue = workbook.addWorksheet('Queue');
  const blank = workbook.addWorksheet('Blank');
  stock.getCell('A1').value = 'A very long inventory description';
  stock.getCell('B1').value = 4;
  stock.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDDCCAA' } };
  queue.getCell('A1').value = 'Call';
  queue.views = [{ state: 'frozen', xSplit: 0, ySplit: 4 }];
  const context = sheetStyleContext(workbook);
  sheetStyleAction.run(context, { sheet: '*', headerRows: 0, banding: false, minimumWidth: 8, maximumWidth: 12 });
  assert.equal(context.count, 3);
  assert.equal(stock.getColumn(1).width, 12);
  assert.equal(stock.getColumn(2).width, 8);
  assert.equal(stock.getCell('A1').fill.fgColor.argb, 'FFDDCCAA');
  assert.equal(queue.views[0].ySplit, 4);
  assert.equal(blank.rowCount, 0);
});

test('styles only the chosen rectangle when its position is found dynamically', async () => {
  const workbook = createWorkbook();
  const report = workbook.addWorksheet('Tasks');
  report.getCell('C3').value = 'Work to do';
  report.getCell('D4').value = 'Somewhere inside the selected area';
  report.getCell('C5').value = 'Just below the area';
  const context = sheetStyleContext(workbook);
  await withInlineRange(sheetStyleAction).run(context, {
    book: 'input', sheet: 'Tasks', rangePicker: { mode: 'find', text: 'Work to do', heightMode: 'fixed', height: 2, width: 2 },
    freezeHeaders: false, widthMode: 'keep',
  });
  assert.equal(context.count, 4);
  assert.equal(report.getCell('C3').fill.fgColor.argb, 'FF0F4D43');
  assert.equal(report.getCell('D4').fill.fgColor.argb, 'FFFFFFFF');
  assert.equal(report.getCell('C5').fill, undefined);
  assert.equal(report.views[0]?.state, undefined);
});
