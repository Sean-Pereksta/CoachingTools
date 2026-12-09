import assert from 'node:assert/strict';
import test from 'node:test';
import { Workbook } from '../src/xlsx.mjs';
import { formulaActions, formulaCatalog, shiftFormula } from '../src/formulas.mjs';

const apply = formulaActions[0].run;

function fixture() {
  const book = new Workbook();
  const sheet = book.addWorksheet('Data');
  const counts = [];
  const warnings = [];
  const context = { vars: {}, sheets: (_, selector) => selector === '*' ? book.worksheets : [sheet],
    record: count => counts.push(count), warn: warning => warnings.push(warning) };
  return { book, sheet, context, counts, warnings };
}

test('fills multiple explicit ranges once and respects relative, mixed and absolute references', () => {
  const { sheet, context, counts } = fixture();
  apply(context, { target: 'B2:B4, B4:C4', formula: '=$A2+B$1+$A$1', anchor: 'B2' });
  assert.equal(sheet.getCell('B2').formula, '$A2+B$1+$A$1');
  assert.equal(sheet.getCell('B3').formula, '$A3+B$1+$A$1');
  assert.equal(sheet.getCell('C4').formula, '$A4+C$1+$A$1');
  assert.equal(sheet.getCell('C3').value, null);
  assert.deepEqual(counts, [4]);
});

test('targets text and number cells in a whole column, leaving blanks, booleans and other columns untouched', () => {
  const { sheet, context } = fixture();
  sheet.getCell('B1').value = 'First';
  sheet.getCell('B2').value = 0;
  sheet.getCell('B4').value = true;
  sheet.getCell('B5').value = { error: '#N/A' };
  sheet.getCell('B6').value = { formula: '2+3', result: 5 };
  sheet.getCell('C3').value = 100;
  apply(context, { scope: 'column', target: 'B', eligible: 'populated', formula: '={value}&"!"', mode: 'cached', allowOverwrite: true });
  assert.deepEqual(sheet.getCell('B1').value, { formula: '"First"&"!"', result: 'First!' });
  assert.deepEqual(sheet.getCell('B2').value, { formula: '0&"!"', result: '0!' });
  assert.equal(sheet.getCell('B3').value, null);
  assert.equal(sheet.getCell('B4').value, true);
  assert.deepEqual(sheet.getCell('B5').value, { error: '#N/A' });
  assert.deepEqual(sheet.getCell('B6').value, { formula: '2+3', result: 5 });
  assert.equal(sheet.getCell('C3').value, 100);
});

test('supports text-only row and bounded numeric range targets with original values', () => {
  const { sheet, context } = fixture();
  sheet.getCell('A3').value = ' Retail  ';
  sheet.getCell('B3').value = 0;
  sheet.getCell('C3').value = ' Referral ';
  sheet.getCell('B4').value = -2;
  sheet.getCell('B5').value = 14;
  apply(context, { scope: 'row', target: '3', eligible: 'text', formula: '=TRIM({value})', mode: 'values', allowOverwrite: true });
  apply(context, { target: 'A3:C4', eligible: 'number', formula: '={value}+10', mode: 'values', allowOverwrite: true });
  assert.equal(sheet.getCell('A3').value, 'Retail');
  assert.equal(sheet.getCell('C3').value, 'Referral');
  assert.equal(sheet.getCell('B3').value, 10);
  assert.equal(sheet.getCell('B4').value, 8);
  assert.equal(sheet.getCell('B5').value, 14);
});

test('keeps existing values when filling blanks and refuses an overwrite atomically', () => {
  const { sheet, context } = fixture();
  sheet.getCell('B2').value = 45;
  assert.throws(() => apply(context, { target: 'A2:C2', formula: '=22' }), /B2 already contains data/);
  assert.equal(sheet.getCell('A2').value, null);
  apply(context, { target: 'A2:C2', eligible: 'blank', formula: '=22' });
  assert.equal(sheet.getCell('B2').value, 45);
  assert.equal(sheet.getCell('C2').formula, '22');
});

test('can match text and numbers in saved results when explicitly selected', () => {
  const { sheet, context } = fixture();
  sheet.getCell('A2').value = { formula: '2+3', result: 5 };
  sheet.getCell('A3').value = { formula: '2+4' };
  sheet.getCell('A4').value = { formula: '""', result: '' };
  apply(context, { scope: 'column', target: 'A', eligible: 'number', includeFormulaResults: true, formula: '={value}*2', mode: 'values', allowOverwrite: true });
  assert.equal(sheet.getCell('A2').value, 10);
  assert.equal(sheet.getCell('A3').formula, '2+4');
  assert.equal(sheet.getCell('A4').formula, '""');
});

test('supports matching headers, cross-sheet references and safely quoted workflow variables', () => {
  const { book, sheet, context } = fixture();
  const goals = book.addWorksheet('Team Goals');
  goals.getCell('B1').value = 2;
  sheet.getCell('A1').value = 'Opportunities';
  sheet.getCell('C1').value = 'Appointments';
  sheet.getCell('A2').value = 5;
  sheet.getCell('C2').value = 4;
  context.vars.label = '",99)&WEBSERVICE("https://example.invalid';
  apply(context, { target: 'D2', formula: '=IF({header:Appointments}/{header:Opportunities}<\'Team Goals\'!$B$1,{{label}},"")', mode: 'cached' });
  assert.equal(sheet.getCell('D2').value.result, context.vars.label);
  assert.match(sheet.getCell('D2').formula, /"\u0022",99\)&WEBSERVICE/);
});

test('shifts references across sheets and preserves string literals, names and structured references', () => {
  assert.equal(shiftFormula('=SUM(\'B2 Name\'!$B2:D$4)+LOG10(B2)+A2+$C:$D+SUM(Staff[Rep])+N("C2")', 3, 2),
    '=SUM(\'B2 Name\'!$B5:F$4)+LOG10(D5)+C5+$C:$D+SUM(Staff[Rep])+N("C2")');
  assert.throws(() => shiftFormula('=A1', -1, 0), /beyond the Excel sheet/);
});

test('produces local results for joins, conditional aggregates and zero denominators', () => {
  const { sheet, context } = fixture();
  sheet.getCell('A1').value = 'Retail';
  sheet.getCell('A2').value = 'Referral';
  sheet.getCell('B1').value = 4;
  sheet.getCell('B2').value = 2;
  apply(context, { target: 'D1', formula: '=SUMIF(A1:A2,"ret*",B1:B2)+XLOOKUP("Referral",A1:A2,B1:B2)', mode: 'values' });
  apply(context, { target: 'D2', formula: '=IFERROR(D1/0,"No opportunities")', mode: 'values' });
  assert.equal(sheet.getCell('D1').value, 6);
  assert.equal(sheet.getCell('D2').value, 'No opportunities');
});

test('fails before changing cells when a local expression is unsupported or circular', () => {
  const { sheet, context } = fixture();
  assert.throws(() => apply(context, { target: 'B2', formula: '=FILTER(A2:A5,A2:A5<>0)', mode: 'values' }), /Use Write Excel formula/);
  assert.throws(() => apply(context, { target: 'B2', formula: '=B2*2', mode: 'values' }), /Circular reference/);
  assert.equal(sheet.getCell('B2').value, null);
  assert.equal(formulaCatalog.find(entry => entry.name === 'FILTER').mode, 'excel');
  assert.equal(formulaCatalog.find(entry => entry.name === 'SUM').mode, 'local');
});

test('writes Excel formulas and caches across selected worksheets and round-trips the workbook', async () => {
  const { book, sheet, context } = fixture();
  const second = book.addWorksheet('Other');
  sheet.getCell('A2').value = 5;
  second.getCell('A2').value = 0;
  apply(context, { sheet: '*', target: 'B2', formula: '=A2', mode: 'cached' });
  const restored = new Workbook();
  await restored.xlsx.load(await book.xlsx.writeBuffer());
  assert.deepEqual(restored.getWorksheet('Data').getCell('B2').value, { formula: 'A2', result: 5 });
  assert.deepEqual(restored.getWorksheet('Other').getCell('B2').value, { formula: 'A2', result: 0 });
});

test('combines blank columns and blank rows inside a range using the original sheet', () => {
  const { sheet, context, counts } = fixture();
  sheet.getCell('B1').value = 'Heading';
  sheet.getCell('A2').value = 1;
  sheet.getCell('C4').value = 'Outside target';
  apply(context, {
    target: 'A2:C3', formula: '=7', mode: 'values', filterLogic: 'all',
    filters: [{ kind: 'column-blank', within: 'target' }, { kind: 'row-blank', within: 'target' }],
  });
  assert.equal(sheet.getCell('B3').value, 7);
  assert.equal(sheet.getCell('C3').value, 7);
  assert.equal(sheet.getCell('A3').value, null);
  assert.equal(sheet.getCell('B2').value, null);
  assert.equal(sheet.getCell('C4').value, 'Outside target');
  assert.deepEqual(counts, [2]);
});

test('can require a column to be blank below the header, or match any of several cell filters', () => {
  const { sheet, context } = fixture();
  sheet.getCell('A1').value = 'Employee';
  sheet.getCell('A2').value = 'Retail East';
  sheet.getCell('A3').value = 'Referral';
  sheet.getCell('A4').value = 100;
  sheet.getCell('B1').value = 'Output';
  sheet.getCell('C1').value = 'Existing';
  sheet.getCell('C8').value = 0;
  apply(context, {
    target: 'B2:C4', formula: '=99', mode: 'values',
    filters: [{ kind: 'column-blank', within: 'data' }],
  });
  assert.equal(sheet.getCell('B2').value, 99);
  assert.equal(sheet.getCell('B4').value, 99);
  assert.equal(sheet.getCell('C2').value, null);
  apply(context, {
    target: 'A2:A4', formula: '=FALSE', mode: 'values', filterLogic: 'any', allowOverwrite: true,
    filters: [{ kind: 'cell-contains', value: 'retail' }, { kind: 'cell-greater', value: 50 }],
  });
  assert.equal(sheet.getCell('A2').value, false);
  assert.equal(sheet.getCell('A3').value, 'Referral');
  assert.equal(sheet.getCell('A4').value, false);
});
