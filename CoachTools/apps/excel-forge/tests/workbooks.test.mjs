import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWorkbook, parseDelimited, parseRange, readWorkbook, workbookActions, writeWorkbook,
} from '../src/workbooks.mjs';
import { XlsxArchive } from '../src/xlsx-zip.mjs';

function runHarness() {
  const books = new Map();
  const warnings = [];
  const outputs = [];
  const context = {
    vars: Object.create(null),
    record() {},
    emit(output) { outputs.push(output); },
    warn(message) { warnings.push(message); },
    addBook(alias, book) {
      assert(!books.has(alias));
      books.set(alias, book);
      return book;
    },
    book(alias) {
      assert(books.has(alias), `Unknown book: ${alias}`);
      return books.get(alias);
    },
    sheet(alias, name) {
      const workbook = books.get(alias);
      return name ? workbook.getWorksheet(name) : workbook.worksheets[0];
    },
    sheets(alias, name) {
      return name === '*' ? books.get(alias).worksheets : [this.sheet(alias, name)];
    },
  };
  const actions = new Map(workbookActions.map(action => [action.id, action]));
  const run = (id, overrides = {}) => {
    const action = actions.get(id);
    assert(action, `Unknown action: ${id}`);
    const defaults = Object.fromEntries(action.fields.map(field => [field.key, field.default]));
    return action.run(context, { ...defaults, ...overrides });
  };
  run('create-workbook', { alias: 'input', sheetName: 'Data' });
  return { context, run, sheet: context.sheet('input'), warnings, outputs };
}

test('delimited parsing supports record separators, quotes and trailing empty cells', () => {
  assert.deepEqual(parseDelimited('ID,Label,Value\r\n001,"A,B",0\r\n002,"Second\n""line""",\r\n'), [
    ['ID', 'Label', 'Value'], ['001', 'A,B', '0'], ['002', 'Second\n"line"', ''],
  ]);
  assert.throws(() => parseDelimited('broken,"quoted'), /inside a quoted field/);
  assert.throws(() => parseDelimited('"quoted"junk'), /Unexpected character/);
});

test('CSV import preserves zero and padded IDs, and export protects text without altering numbers', async () => {
  const source = new TextEncoder().encode('ID,Value,Note\n001,0,=1+1\n002,-2,"\treview"\n');
  const book = await readWorkbook(source, 'ops.csv');
  const sheet = book.getWorksheet('Data');
  assert.equal(sheet.getCell('A2').value, '001');
  assert.equal(sheet.getCell('B2').value, 0);
  assert.equal(sheet.getCell('B3').value, -2);
  assert.equal(sheet.getCell('C2').value, '=1+1');
  const csv = new TextDecoder().decode(await writeWorkbook(book, { format: 'csv' }));
  assert.equal(csv, "ID,Value,Note\r\n001,0,'=1+1\r\n002,-2,'\treview\r\n");
  const raw = new TextDecoder().decode(await writeWorkbook(book, { format: 'csv', safeCSV: false }));
  assert.match(raw, /001,0,=1\+1/);
});

test('dynamic positions distinguish zero, blank formulas, spaces, and missing rows', () => {
  const { context, sheet, run } = runHarness();
  sheet.getCell('A1').value = 'Agent';
  sheet.getCell('A2').value = 0;
  sheet.getCell('A3').value = { formula: 'IF(1=1,"",0)', result: '' };
  sheet.getCell('A4').value = ' ';
  sheet.getCell('A6').value = 'Sam';
  run('find-position', { mode: 'first-empty-row', scope: 'A:A', store: 'gap' });
  run('find-position', { mode: 'first-empty-row', scope: 'A:A', store: 'resultGap', emptyRule: 'result' });
  run('find-position', { mode: 'first-empty-row', scope: 'A:A', store: 'spaceGap', emptyRule: 'trimmed' });
  run('find-position', { mode: 'next-column', scope: 'used', store: 'edge' });
  run('find-position', { mode: 'header', match: 'agent', rowOffset: 1, columnOffset: 2, store: 'relative' });
  assert.deepEqual([context.vars.gap, context.vars.resultGap, context.vars.spaceGap, context.vars.edge, context.vars.relative],
    ['A5', 'A3', 'A3', 'B1', 'C2']);
});

test('copy checks every target before committing and retains relative and absolute Excel syntax', () => {
  const { sheet, run } = runHarness();
  sheet.getCell('A1').value = { formula: '$B1+B$1+$C$1' };
  sheet.getCell('A2').value = 'new';
  sheet.getCell('D4').value = 99;
  assert.throws(() => run('copy-range', { range: 'A1:A2', destination: 'D3' }), /D4 already contains data/);
  assert.equal(sheet.getCell('D3').value, null);
  run('copy-range', { range: 'A1:A2', destination: 'D3', overwrite: true });
  assert.deepEqual(sheet.getCell('D3').value, { formula: '$B3+E$1+$C$1' });
  assert.equal(sheet.getCell('D4').value, 'new');
});

test('append handles distinct sheets and range formatting can follow a header or open range', () => {
  const { context, sheet, run } = runHarness();
  sheet.getRow(1).values = ['Agent', 'Rate'];
  sheet.getRow(2).values = ['Lee', 0.91];
  run('create-workbook', { alias: 'out', sheetName: '' });
  assert.equal(context.book('out').worksheets.length, 0);
  run('create-worksheet', { book: 'out', name: 'Report' });
  const report = context.sheet('out');
  report.getRow(1).values = ['Agent', 'Rate'];
  report.getRow(2).values = ['Ari', 0.75];
  run('append-range', { range: 'used', destinationBook: 'out', destinationSheet: 'Report', skipHeader: true, paste: 'values' });
  run('format-number-column', { book: 'out', column: 'Rate', format: '0.0%' });
  assert.equal(report.getCell('A3').value, 'Lee');
  assert.equal(report.getCell('B3').value, 0.91);
  assert.equal(report.getCell('B3').numFmt, '0.0%');
  assert.deepEqual(parseRange(report, 'B2:B'), { top: 2, left: 2, bottom: 3, right: 2 });
});

test('formatting and merge settings survive a real XLSX round trip', async () => {
  const { context, sheet, run } = runHarness();
  sheet.getRow(1).values = ['Employee', 'Rate'];
  sheet.getRow(2).values = ['Harris, Lea', 0.93];
  run('format-header');
  run('format-number', { range: 'B2:B', format: '0.0%' });
  run('standardize-names', { range: 'A2:A' });
  run('set-column-width', { range: 'B', width: 25 });
  run('set-cell', { range: 'C1', valueType: 'text', value: 'Snapshot' });
  run('merge-cells', { range: 'C1:D1' });
  run('define-name', { name: 'Report_Data', range: 'A1:B2' });
  const bytes = await writeWorkbook(context.book('input'));
  assert.deepEqual(Array.from(bytes.subarray(0, 4)), [80, 75, 3, 4]);
  const loaded = await readWorkbook(bytes, 'result.xlsx');
  const report = loaded.getWorksheet('Data');
  assert.equal(report.getCell('A2').value, 'Lea Harris');
  assert.equal(report.getCell('A1').font.bold, true);
  assert.equal(report.getCell('B2').numFmt, '0.0%');
  assert.equal(report.getColumn('B').width, 25);
  assert.equal(report.getCell('D1').master.address, 'C1');
  assert.equal(report.views[0].state, 'frozen');
  assert.match(loaded.definedNames.getRanges('Report_Data').ranges[0], /A1:B2/);
});

test('workbook structural changes require confirmation and preserve the run’s content on rejection', () => {
  const { sheet, run } = runHarness();
  sheet.getCell('A1').value = 'Title';
  sheet.getCell('A3').value = 'ID';
  sheet.getCell('A4').value = 0;
  assert.throws(() => run('promote-header', { index: 3 }), /Enable structural changes/);
  assert.equal(sheet.getCell('A1').value, 'Title');
  run('promote-header', { index: 3, confirm: true });
  assert.equal(sheet.getCell('A1').value, 'ID');
  assert.equal(sheet.getCell('A2').value, 0);
  run('insert-columns', { index: 1, count: 1, confirm: true });
  assert.equal(sheet.getCell('A1').value, null);
  assert.equal(sheet.getCell('B1').value, 'ID');
});

test('editable chart records dynamic source ranges and writes native XLSX parts', async () => {
  const { context, sheet, run } = runHarness();
  sheet.getRow(1).values = ['Team', 'Appointments'];
  sheet.getRow(2).values = ['Retail', 7];
  sheet.getRow(3).values = ['Referral', 11];
  assert.throws(() => run('add-chart', { categories: 'A2:A', values: 'B2:B4' }), /same number/);
  assert.equal(sheet.forgeCharts?.length || 0, 0);
  run('add-chart', { title: 'Appointments by Team', type: 'column' });
  assert.equal(sheet.forgeCharts[0].categories, 'A2:A3');
  const archive = new XlsxArchive(await writeWorkbook(context.book('input')));
  assert.ok(archive.entries.has('xl/drawings/drawing1.xml'));
  assert.ok(archive.entries.has('xl/charts/chart1-1.xml'));
  const xml = await archive.text('xl/charts/chart1-1.xml');
  assert.match(xml, /<c:barChart>/);
  assert.match(xml, /Appointments by Team/);
  assert.match(xml, /\$A\$2:\$A\$3/);
  assert.match(xml, /<c:v>11<\/c:v>/);
});

test('native worksheet extras round trip as XLSX metadata', async () => {
  const { context, sheet, run } = runHarness();
  run('add-hyperlink', { range: 'A1', url: 'https://example.com/', label: 'Documentation' });
  run('add-cell-note', { range: 'A1', note: 'Reviewed by leads' });
  run('validation-dropdown', { range: 'A2:A100', options: 'Ready\nPending' });
  run('format-print-area', { range: 'A1:B20' });
  run('format-page-setup', { orientation: 'landscape' });
  run('format-header-footer', { header: 'Weekly report' });
  await run('protect-worksheet', { allowFilter: true, allowSort: false });
  assert.equal(sheet.sheetProtection.autoFilter, false);
  assert.equal(sheet.sheetProtection.sort, true);
  const roundTrip = await readWorkbook(await writeWorkbook(context.book('input')), 'native.xlsx');
  const found = roundTrip.getWorksheet('Data');
  assert.equal(found.getCell('A1').value.hyperlink, 'https://example.com/');
  assert.equal(found.getCell('A1').note, 'Reviewed by leads');
  assert.deepEqual(found.dataValidations.model['A2:A100'].formulae, ['"Ready,Pending"']);
  assert.equal(found.pageSetup.printArea, 'A1:B20');
  assert.equal(found.pageSetup.orientation, 'landscape');
  assert.equal(found.headerFooter.oddHeader, '&CWeekly report');
});

test('consolidation verifies headers before creating the destination', () => {
  const { context, run, sheet } = runHarness();
  sheet.getRow(1).values = ['Employee', 'Rate'];
  sheet.getRow(3).values = ['Lopez', 0.78];
  run('create-worksheet', { book: 'input', name: 'Other' });
  const second = context.sheet('input', 'Other');
  second.getRow(1).values = ['Member', 'Rate'];
  second.getRow(2).values = ['Carter', 0.92];
  const p = { book: 'input', sheet: '*', destinationBook: 'input', name: 'Consolidated', trackSource: true };
  assert.throws(() => run('consolidate-worksheets', p), /Headers in “Other” do not match/);
  assert.equal(context.book('input').worksheets.length, 2);
  second.getCell('A1').value = 'Employee';
  run('consolidate-worksheets', p);
  const result = context.sheet('input', 'Consolidated');
  assert.equal(result.getCell('A2').value, 'Lopez');
  assert.equal(result.getCell('A3').value, 'Carter');
  assert.equal(result.getCell('C2').value, 'Data');
});

test('workbook actions expose unique stable identifiers', () => {
  assert.equal(workbookActions.length, new Set(workbookActions.map(action => action.id)).size);
  assert.ok(workbookActions.length >= 75);
  assert.equal(createWorkbook().worksheets.length, 0);
});
