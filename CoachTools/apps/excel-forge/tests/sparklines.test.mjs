import assert from 'node:assert/strict';
import test from 'node:test';
import { sparklineAction } from '../src/sparkline-action.mjs';
import { Workbook } from '../src/xlsx.mjs';
import { XlsxArchive, zipEntries } from '../src/xlsx-zip.mjs';

const sheetXml = 'xl/worksheets/sheet1.xml';
const format = (sheet, values = {}) => {
  let count;
  sparklineAction.run({ sheet: () => sheet, record: value => { count = value; } }, { range: 'B2:E', ...values });
  return count;
};

test('adds editable sparklines beside populated rows and preserves them on reopen', async () => {
  const book = new Workbook();
  const sheet = book.addWorksheet("Week's Progress & QA");
  sheet.addRows([['Team', 'Week 1', 'Week 2', 'Week 3', 'Week 4'], ['Alpha', 10, 11, 9, 13]]);
  sheet.getCell('D4').value = { formula: '4+5' };
  sheet.getCell('A5').value = 'No weekly data';
  assert.equal(format(sheet, { sparklineType: 'column', color: '#21708C', sharedScale: true }), 2);
  assert.equal(sheet.findCell('F2'), undefined);

  const bytes = await book.xlsx.writeBuffer();
  const xml = await new XlsxArchive(bytes).text(sheetXml);
  assert.match(xml, /<dimension ref="A1:F5"\/>/);
  assert.match(xml, /<extLst><ext uri="\{05C60535-1F16-4FD2-B633-F4F36F0B64E0\}"/);
  assert.match(xml, /<x14:sparklineGroup type="column" displayEmptyCellsAs="gap" minAxisType="group" maxAxisType="group">/);
  assert.match(xml, /<x14:colorSeries rgb="FF21708C"\/>/);
  assert.match(xml, /<xm:f>&apos;Week&apos;&apos;s Progress &amp; QA&apos;!\$B\$2:\$E\$2<\/xm:f><xm:sqref>F2<\/xm:sqref>/);
  assert.match(xml, /<xm:sqref>F4<\/xm:sqref>/);
  assert.doesNotMatch(xml, /<xm:sqref>F[35]<\/xm:sqref>/);

  const reopened = await new Workbook().xlsx.load(bytes);
  const restored = reopened.worksheets[0];
  assert.deepEqual(restored.sparklineGroups[0].sparklines, [
    { destination: 'F2', range: '$B$2:$E$2' },
    { destination: 'F4', range: '$B$4:$E$4' },
  ]);
  assert.equal(format(restored), 2);
  assert.deepEqual(restored.sparklineGroups[1].sparklines.map(item => item.destination), ['G2', 'G4']);
  restored.name = 'Renamed weekly data';
  const renamed = await new XlsxArchive(await reopened.xlsx.writeBuffer()).text(sheetXml);
  assert.match(renamed, /<xm:f>&apos;Renamed weekly data&apos;!\$B\$2:\$E\$2<\/xm:f>/);
  assert.doesNotMatch(renamed, /&apos;Week/);
  assert.deepEqual(reopened.compatibilityWarnings, []);
});

test('checks the entire destination before adding any charts', () => {
  const sheet = new Workbook().addWorksheet('Reports');
  sheet.addRows([['Team', 'Jan', 'Feb'], ['Alpha', 0, 5], ['Beta', 3, 9]]);
  sheet.getCell('F3').value = 'Keep this value';
  assert.throws(() => format(sheet, { range: 'B2:C3', destination: 'F2' }), /F3 is already in use/);
  assert.throws(() => format(sheet, { range: 'B2:C3', destination: 'F3' }), /first row/);
  assert.throws(() => format(sheet, { range: 'B2:C3', destination: 'C' }), /outside the trend/);
  assert.equal(sheet.sparklineGroups.length, 0);
  assert.equal(sheet.getCell('F3').value, 'Keep this value');
  assert.equal(format(sheet, { range: 'B2:C3', destination: 'E' }), 2);
  assert.throws(() => format(sheet, { range: 'B2:C3', destination: 'E' }), /E2 is already in use/);
  assert.equal(sheet.sparklineGroups.length, 1);
});

test('preserves custom imported sparkline settings alongside unrelated worksheet extensions', async () => {
  const original = await zipEntries([
    ['_rels/.rels', '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="/xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<workbook><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/><sheet name="History" sheetId="2" r:id="rId2"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="/worksheet"/><Relationship Id="rId2" Target="worksheets/sheet2.xml" Type="/worksheet"/></Relationships>'],
    [sheetXml, '<worksheet xmlns:custom="urn:local-example"><sheetData/><extLst>'
      + '<ext uri="{example}"><custom:record label="Keep this"/></ext>'
      + '<ext uri="{related}"><custom:record r:id="rId8"/></ext>'
      + '<ext xmlns:s="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}">'
      + '<s:sparklineGroups xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><s:sparklineGroup dateAxis="1" type="column" manualMax="10" maxAxisType="custom">'
      + '<s:colorSeries theme="4" tint="-0.2"/><xm:f>Sales!$B$1:$D$1</xm:f><s:sparklines><s:sparkline>'
      + '<xm:f>History!$B$2:$D$2</xm:f><xm:sqref>F2</xm:sqref></s:sparkline></s:sparklines>'
      + '</s:sparklineGroup></s:sparklineGroups></ext></extLst></worksheet>'],
    ['xl/worksheets/sheet2.xml', '<worksheet><sheetData/></worksheet>'],
  ]);
  const workbook = await new Workbook().xlsx.load(original);
  const sheet = workbook.getWorksheet('Sales');
  assert.deepEqual(sheet.sparklineGroups[0].dateSource, { range: '$B$1:$D$1' });
  assert.equal(sheet.sparklineGroups[0].sparklines[0].formula, 'History!$B$2:$D$2');
  const restored = await new XlsxArchive(await workbook.xlsx.writeBuffer()).text(sheetXml);
  assert.match(restored, /<x14:sparklineGroup[^>]+dateAxis="1"/);
  assert.match(restored, /<x14:colorSeries theme="4" tint="-0.2"\/>/);
  assert.match(restored, /<xm:f>History!\$B\$2:\$D\$2<\/xm:f>/);
  assert.doesNotMatch(restored, /rId8/);
  assert.deepEqual(workbook.compatibilityWarnings, []);
});
