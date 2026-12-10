import assert from 'node:assert/strict';
import test from 'node:test';
import { Workbook } from '../src/xlsx.mjs';
import { XlsxArchive, zipEntries } from '../src/xlsx-zip.mjs';
import { structuredActions } from '../src/structured-actions.mjs';

test('opens a workbook with shared strings, mixed values and standard shared formulas', async () => {
  const bytes = await zipEntries([
    ['_rels/.rels', '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="/xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<workbook><sheets><sheet name="Operations" sheetId="3" r:id="rId1"/><sheet name="Goals &amp; Targets" sheetId="7" state="hidden" r:id="rId4"/></sheets><definedNames><definedName name="Goals">'Goals &amp; Targets'!$B$2:$B$10</definedName></definedNames></workbook>`],
    ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet3.xml" Type="/worksheet"/><Relationship Id="rId4" Target="worksheets/sheet7.xml" Type="/worksheet"/><Relationship Id="rId6" Target="sharedStrings.xml" Type="/sharedStrings"/></Relationships>'],
    ['xl/sharedStrings.xml', '<sst><si><t xml:space="preserve"> hard &amp; fast </t></si><si><r><t>A</t></r><r><t>B</t></r></si></sst>'],
    ['xl/worksheets/sheet3.xml', `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>7</v></c><c r="C1"><f t="shared" ref="C1:C2" si="0">IF(B1&gt;0,B1+$B$1,0)</f><v>14</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>0</v></c><c r="C2"><f t="shared" si="0"/><v>0</v></c><c r="D2" t="e"><v>#DIV/0!</v></c></row></sheetData><autoFilter ref="A1:D2"/></worksheet>`],
    ['xl/worksheets/sheet7.xml', '<worksheet><cols><col min="2" max="2" width="22" customWidth="1"/></cols><sheetData><row r="2"><c r="B2" t="b"><v>0</v></c></row></sheetData></worksheet>']
  ]);
  const book = await new Workbook().xlsx.load(bytes);
  const sheet = book.getWorksheet('Operations');
  const goals = book.getWorksheet('Goals & Targets');
  assert.equal(sheet.getCell('A1').value, ' hard & fast ');
  assert.equal(sheet.getCell('A2').value, 'AB');
  assert.equal(sheet.getCell('B2').value, 0);
  assert.deepEqual(sheet.getCell('C2').value, { formula: 'IF(B2>0,B2+$B$1,0)', result: 0 });
  assert.deepEqual(sheet.getCell('D2').value, { error: '#DIV/0!' });
  assert.equal(sheet.autoFilter, 'A1:D2');
  assert.equal(goals.getCell('B2').value, false);
  assert.equal(goals.getColumn(2).width, 22);
  assert.equal(goals.state, 'hidden');
  assert.deepEqual(book.definedNames.getRanges('goals').ranges, ["'Goals & Targets'!$B$2:$B$10"]);
});

test('export preserves dates, notes, styles, validation and the displayed cell values', async () => {
  const book = new Workbook();
  const sheet = book.addWorksheet('Report');
  sheet.addRow(['Category', 'Volume', 'Date', 'Formula', 'User input']);
  sheet.addRow(['Retail', 0, new Date('2026-12-08T00:00:00.000Z'), { formula: 'B2+1', result: 1 }, '=literal _x0041_']);
  sheet.getCell('A1').font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF148269' } };
  sheet.getCell('B2').numFmt = '0.00';
  sheet.getCell('A2').note = 'Retail & commercial';
  sheet.getCell('A3').value = { text: 'Report', hyperlink: '#Report!A1' };
  sheet.getCell('A4').value = 'Merged title';
  sheet.mergeCells('A4:B4');
  sheet.autoFilter = 'A1:E2';
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.pageSetup = { orientation: 'landscape', printArea: 'A1:E4' };
  sheet.dataValidations.add('B2:B10', { type: 'whole', operator: 'greaterThanOrEqual', formulae: [0] });
  const bytes = await book.xlsx.writeBuffer();
  const out = await new Workbook().xlsx.load(bytes);
  const report = out.getWorksheet('Report');
  assert.equal(report.getCell('E2').value, '=literal _x0041_');
  assert.equal(report.getCell('B2').value, 0);
  assert.equal(report.getCell('B2').numFmt, '0.00');
  assert.equal(report.getCell('C2').value.toISOString(), '2026-12-08T00:00:00.000Z');
  assert.deepEqual(report.getCell('D2').value, { formula: 'B2+1', result: 1 });
  assert.equal(report.getCell('A2').note, 'Retail & commercial');
  assert.equal(report.getCell('A3').value.hyperlink, '#Report!A1');
  assert.equal(report.getCell('A1').font.bold, true);
  assert.equal(report.getCell('A1').fill.fgColor.argb, 'FF148269');
  assert.equal(report.getCell('B4').master.address, 'A4');
  assert.equal(report.getCell('B4').value, 'Merged title');
  assert.equal(report.views[0].ySplit, 1);
  assert.equal(report.pageSetup.printArea, 'A1:E4');
  assert.equal(report.pageSetup.orientation, 'landscape');
  assert.deepEqual(report.dataValidations.model['B2:B10'].formulae, ['0']);
  assert.match(await new XlsxArchive(bytes).text('[Content_Types].xml'), /application\/vnd.openxmlformats-package\.relationships\+xml/);
});

test('places connected native Excel chart parts in the exported archive', async () => {
  const book = new Workbook();
  const sheet = book.addWorksheet('Leader Report');
  sheet.addRows([['Group', 'Volume'], ['Referral', 8], ['Retail', 11]]);
  sheet.forgeCharts = [
    { type: 'column', title: 'Volume by group', categories: 'A2:A3', values: 'B2:B3', anchor: 'D2' },
    { type: 'pie', title: 'Share', categories: 'A2:A3', values: 'B2:B3', anchor: 'D20' }
  ];
  const output = new XlsxArchive(await book.xlsx.writeBuffer());
  const chart = await output.text('xl/charts/chart1-1.xml');
  assert.match(chart, /<c:barChart>/);
  assert.match(chart, /<c:barDir val="col"\/>/);
  assert.match(chart, /&apos;Leader Report&apos;!\$B\$2:\$B\$3/);
  assert.match(chart, /<c:v>11<\/c:v>/);
  assert.match(await output.text('xl/charts/chart1-2.xml'), /<c:pieChart>/);
  assert.match(await output.text('xl/drawings/_rels/drawing1.xml.rels'), /Target="\.\.\/charts\/chart1-1\.xml"/);
  assert.match(await output.text('xl/worksheets/_rels/sheet1.xml.rels'), /Target="\.\.\/drawings\/drawing1\.xml"/);
  assert.match(await output.text('xl/worksheets/sheet1.xml'), /<drawing r:id="rId1"\/>/);
});

test('updates tracked dimensions when adding and removing rows or columns', () => {
  const sheet = new Workbook().addWorksheet('Data');
  sheet.addRow(['a', 'b', 'c']);
  sheet.addRows([['d'], ['e']]);
  assert.equal(sheet.rowCount, 3);
  assert.equal(sheet.columnCount, 3);
  sheet.spliceRows(1, 1);
  assert.equal(sheet.rowCount, 2);
  assert.equal(sheet.columnCount, 1);
  sheet.spliceColumns(1, 0, ['key', 'other']);
  assert.equal(sheet.columnCount, 2);
  assert.equal(sheet.getCell('A2').value, 'other');
  assert.equal(sheet.getCell('B2').value, 'e');
});

test('keeps editable native tables and conditional rules through the workbook adapter', async () => {
  const book = new Workbook();
  const sheet = book.addWorksheet('Retail');
  sheet.addRows([['Name', 'Rate'], ['Alex', 0], ['Jordan', 1]]);
  const legacyActions = ['native-table', 'conditional-rule', 'conditional-color-scale', 'conditional-data-bar', 'conditional-icon-set'];
  for (const id of legacyActions) {
    const action = structuredActions.find(item => item.id === id);
    const settings = Object.fromEntries(action.fields.map(item => [item.key, item.default]));
    action.run({ sheet: () => sheet, record() {} }, { ...settings, range: id === 'native-table' ? 'A1:B3' : 'B2:B3' });
  }
  const bytes = await book.xlsx.writeBuffer();
  const archive = new XlsxArchive(bytes);
  assert.match(await archive.text('xl/tables/table1.xml'), /name="ReportTable"/);
  assert.match(await archive.text('xl/worksheets/sheet1.xml'), /type="cellIs"/);
  assert.match(await archive.text('xl/styles.xml'), /<dxfs count="1">/);
  const restored = await new Workbook().xlsx.load(bytes);
  const retail = restored.getWorksheet('Retail');
  assert.equal(retail.getTable('reporttable').ref, 'A1:B3');
  assert.equal(retail.conditionalFormattings.length, 4);
  assert.equal(retail.conditionalFormattings[0].rules[0].style.fill.fgColor.argb, 'FFFBDADA');
  assert.deepEqual(restored.compatibilityWarnings, []);
});
