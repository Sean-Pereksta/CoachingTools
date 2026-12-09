import assert from 'node:assert/strict';
import test from 'node:test';
import { compileSelectionRules, isBlankCell, validateSelectionRules } from '../src/selection-rules.mjs';
import { createWorkbook } from '../src/workbooks.mjs';
import { formulaActions } from '../src/formulas.mjs';

function worksheet(rows) {
  const sheet = createWorkbook().addWorksheet('Report');
  for (const row of rows) sheet.addRow(row);
  return sheet;
}

test('blank policies retain numeric zero, false, formulas without results and Excel errors', () => {
  for (const value of [0, false, { formula: 'A1' }, { formula: '1/0', result: { error: '#DIV/0!' } }]) {
    for (const policy of ['structural', 'trimmed', 'formula-result']) assert.equal(isBlankCell({ value }, policy), false);
  }
  assert.equal(isBlankCell({ value: '   ' }), false);
  assert.equal(isBlankCell({ value: '   ' }, 'trimmed'), true);
  assert.equal(isBlankCell({ value: { formula: '""', result: '' } }, 'trimmed'), false);
  assert.equal(isBlankCell({ value: { formula: '""', result: '' } }, 'formula-result'), true);
  assert.equal(isBlankCell(undefined), true);
});

test('inclusion and exclusion modes combine rules independently', () => {
  const sheet = worksheet([
    ['Representative', 'Amount', 'Exclude', 'Notes'],
    ['One', 0, false, 'Review'],
    ['Two', 12, 'TRUE', 'Eligible'],
    ['Three', 18, true, 'Review'],
    ['Four', '001', false, 'Eligible'],
  ]);
  const excludeRules = [
    { source: 'column', column: 'exclude', operator: 'is-true' },
    { source: 'column', column: '#D', operator: 'contains', value: 'review' },
  ];
  const includeRules = [{ source: 'cell', operator: 'is-number' }];
  const excludeAny = compileSelectionRules(sheet, { includeRules, excludeRules });
  assert.deepEqual([2, 3, 4, 5].map(row => excludeAny(row, 2)), [false, false, false, false]);
  const excludeAll = compileSelectionRules(sheet, { includeRules, excludeMode: 'all', excludeRules });
  assert.deepEqual([2, 3, 4, 5].map(row => excludeAll(row, 2)), [true, true, false, false]);
  const includeAny = compileSelectionRules(sheet, { includeMode: 'any', includeRules: [...includeRules, { source: 'cell', operator: 'equals', value: '001' }] });
  assert.deepEqual([2, 3, 4, 5].map(row => includeAny(row, 2)), [true, true, true, true]);
});

test('relative and fixed-cell criteria evaluate from each candidate and respect worksheet edges', () => {
  const sheet = worksheet([['enabled', 'flag', 'field'], [true, false, 0], [false, true, 9]]);
  const predicate = compileSelectionRules(sheet, {
    includeRules: [{ source: 'fixed', address: '$A$2', operator: 'is-true' }, { source: 'relative', columnOffset: -1, operator: 'is-false' }],
  });
  assert.equal(predicate(2, 3), true);
  assert.equal(predicate(3, 3), false);
  assert.equal(predicate(2, 1), false);
});

test('numeric and date comparisons distinguish stored numbers, number-like text and dates', () => {
  const sheet = worksheet([[1], ['001'], ['1'], [new Date('2026-12-08T00:00:00Z')], [{ error: '#N/A' }]]);
  const betweenNumbers = compileSelectionRules(sheet, { includeRules: [{ source: 'cell', operator: 'between', value: '0', secondValue: '2' }] });
  assert.deepEqual([1, 2, 3, 4, 5].map(row => betweenNumbers(row, 1)), [true, false, false, false, false]);
  const dateRange = compileSelectionRules(sheet, { includeRules: [{ source: 'cell', operator: 'between', value: '2026-12-01', secondValue: '2026-12-31' }] });
  assert.deepEqual([1, 2, 3, 4, 5].map(row => dateRange(row, 1)), [false, false, false, true, false]);
  const isText = compileSelectionRules(sheet, { includeRules: [{ source: 'cell', operator: 'is-text' }] });
  assert.deepEqual([1, 2, 3, 4, 5].map(row => isText(row, 1)), [false, true, true, false, false]);
});

test('invalid criteria and duplicate headers produce actionable errors', () => {
  const sheet = worksheet([[null, null], ['Status', 'Status'], [true, false]]);
  assert.throws(() => compileSelectionRules(sheet, { headerRow: 2, excludeRules: [{ source: 'column', column: 'status', operator: 'is-true' }] }), /ambiguous.*#A/);
  const explicit = compileSelectionRules(sheet, { headerRow: 2, excludeRules: [{ source: 'column', column: '#B', operator: 'is-true' }] });
  assert.equal(explicit(3, 1), true);
  assert.throws(() => compileSelectionRules(sheet, { headerRow: 2, excludeRules: [{ source: 'column', column: 'Rep', operator: 'is-true' }] }), /header “Rep” was not found/i);
  assert.match(validateSelectionRules({ includeRules: [{ source: 'fixed', address: 'A0', operator: 'is-true' }] })[0], /valid Excel|needs an Excel cell/);
  assert.match(validateSelectionRules({ includeRules: [{ source: 'cell', operator: 'between', value: 4, secondValue: '2026-12-01' }] })[0], /two numbers or two dates/);
  assert.deepEqual(validateSelectionRules({ includeRules: [{ source: 'cell', operator: 'at-least', value: '{{goal}}' }] }), []);
});

test('formulas honor sparse range unions and their target-only structural filters', () => {
  const sheet = worksheet([['Name', 'Current', 'Skip', 'Alternate']]);
  const targets = [];
  for (let row = 2; row <= 6000; row++) {
    sheet.getCell(row, 2).value = row % 2;
    sheet.getCell(row, 4).value = 3;
    if (row % 2 === 0) targets.push(`B${row}`, `D${row}`);
  }
  targets.unshift('B4:B5');
  let processed;
  formulaActions[0].run({ sheets: () => [sheet], record: count => { processed = count; } }, {
    target: targets.join(','), eligible: 'number', formula: '={value}+10', mode: 'values', allowOverwrite: true,
    filters: [{ kind: 'column-populated', within: 'target' }],
  });
  assert.equal(processed, 6001);
  assert.equal(sheet.getCell('B2').value, 10);
  assert.equal(sheet.getCell('B3').value, 1);
  assert.equal(sheet.getCell('B4').value, 10);
  assert.equal(sheet.getCell('B5').value, 11);
  assert.equal(sheet.getCell('D5').value, 3);
  assert.equal(sheet.getCell('D6000').value, 13);
});
