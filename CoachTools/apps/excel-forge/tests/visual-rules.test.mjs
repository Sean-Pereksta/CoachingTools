import assert from 'node:assert/strict';
import test from 'node:test';
import { executeFlow } from '../src/engine.mjs';
import { createWorkbook, readWorkbook, writeWorkbook } from '../src/workbooks.mjs';

async function format(rows, rules) {
  const input = createWorkbook();
  input.addWorksheet('Tracker').addRows(rows);
  const bytes = await writeWorkbook(input);
  const steps = [
    ['request-file', { alias: 'Tracker' }], ...rules,
    ['export-workbook', { book: 'Tracker', name: 'Formatted tracker' }],
  ].map(([action, params], index) => ({ id: String(index), action, params: { book: 'Tracker', ...params } }));
  const result = await executeFlow({ id: 'visual-rules', name: 'Visual rules', schemaVersion: 1, steps }, {},
    { prompt: request => request.kind === 'files' ? [{ name: 'Tracker.xlsx', bytes }] : null });
  if (result.status !== 'completed') return { result };
  const [output] = result.outputs;
  const workbook = await readWorkbook(output.bytes, output.name);
  return { result, sheet: workbook.getWorksheet('Tracker') };
}

test('fixed progress bars use exact limits, and an old bar step still scales to the data', async () => {
  const { result, sheet } = await format([
    ['Progress', 'Calls', 'Amount'], [0.6, 120, 25], [0.3, 75, 60],
  ], [
    ['conditional-data-bar', { range: 'A2:A', barScale: 'percentage' }],
    ['conditional-data-bar', { range: 'B2:B', barScale: 'fixed', minimum: '0', maximum: '200', showValue: false }],
    ['conditional-data-bar', { range: 'C2:C' }],
  ]);

  assert.equal(result.status, 'completed', result.message);
  const [progress, calls, relative] = sheet.conditionalFormattings;
  assert.equal(progress.ref, 'A2:A3');
  assert.equal(progress.rules[0].type, 'dataBar');
  assert.deepEqual(progress.rules[0].cfvo.map(({ type, value }) => [type, value]), [['num', '0'], ['num', '1']]);
  assert.equal(progress.rules[0].minLength, '0');
  assert.equal(progress.rules[0].maxLength, '100');
  assert.equal(sheet.getCell('A2').value, 0.6);
  assert.deepEqual(calls.rules[0].cfvo.map(({ type, value }) => [type, value]), [['num', '0'], ['num', '200']]);
  assert.equal(calls.rules[0].showValue, '0');
  assert.deepEqual(relative.rules[0].cfvo.map(({ type }) => type), ['min', 'max']);
});

test('fixed heatmaps and exact goal bands survive export without coloring blank cells', async () => {
  const { result, sheet } = await format([
    ['Completion', 'Coverage', 'Response rate'], [0.65, 0.7, 0.91], [0.85, 0.85, 0.75],
  ], [
    ['conditional-color-scale', { range: 'A2:A', colorScale: 'fixed', lowValue: '0%', midValue: '75%', highValue: '100%' }],
    ['conditional-color-scale', { range: 'B2:B', colorScale: 'bands', middleStarts: '70%', highStarts: '85%' }],
    ['conditional-color-scale', { range: 'C2:C' }],
  ]);

  assert.equal(result.status, 'completed', result.message);
  const [fixed, bands, relative] = sheet.conditionalFormattings;
  assert.equal(fixed.rules[0].type, 'colorScale');
  assert.deepEqual(fixed.rules[0].cfvo.map(({ type, value }) => [type, value]), [['num', '0'], ['num', '0.75'], ['num', '1']]);
  assert.equal(bands.ref, 'B2:B3');
  assert.deepEqual(bands.rules.map(rule => rule.formulae[0]), [
    'AND(ISNUMBER(B2),B2<0.7)', 'AND(ISNUMBER(B2),B2>=0.7,B2<0.85)', 'AND(ISNUMBER(B2),B2>=0.85)',
  ]);
  assert.deepEqual(bands.rules.map(rule => rule.style.fill.fgColor.argb), ['FFF9A8AB', 'FFFFF0B6', 'FF9BDAB9']);
  assert.deepEqual(relative.rules[0].cfvo.map(({ type }) => type), ['min', 'percentile', 'max']);
});

test('row rules resolve a named column, exclude the header, and keep the column fixed across the row', async () => {
  const { result, sheet } = await format([
    ['Open items'], ['Owner', 'Progress', 'STATUS', 'Notes'], ['Julia', 0.6, 'Needs "review"', 'Call'],
    ['Andy', 0.9, 'Closed', 'Done'],
  ], [
    ['conditional-row-highlight', { headerRow: 2, checkColumn: 'Status', matchValue: 'Needs "review"' }],
    ['conditional-row-highlight', {
      range: 'B4:D4', headerRow: 2, checkColumn: 'Progress', rowComparison: 'greaterThanOrEqual', matchValue: '85%',
    }],
  ]);

  assert.equal(result.status, 'completed', result.message);
  const [textRule, numericRule] = sheet.conditionalFormattings;
  assert.equal(textRule.ref, 'A3:D4');
  assert.equal(textRule.rules[0].formulae[0], 'AND(ISTEXT($C3),$C3="Needs ""review""")');
  assert.equal(numericRule.ref, 'B4:D4');
  assert.equal(numericRule.rules[0].formulae[0], 'AND(ISNUMBER($B4),$B4>=0.85)');
});

test('invalid fixed limits and duplicate condition headings produce actionable failures', async () => {
  const rows = [['State', 'State'], ['Open', 'Closed']];
  const { result: bounds } = await format(rows, [
    ['conditional-data-bar', { barScale: 'fixed', minimum: '85%', maximum: '70%' }],
  ]);
  assert.equal(bounds.status, 'failed');
  assert.match(bounds.message, /lowest to highest/);

  const { result: headers } = await format(rows, [
    ['conditional-row-highlight', { checkColumn: 'State', matchValue: 'Open' }],
  ]);
  assert.equal(headers.status, 'failed');
  assert.match(headers.message, /ambiguous|more than once/i);
});
