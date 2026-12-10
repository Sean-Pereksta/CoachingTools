import { writeCells } from './destination.mjs';
import { variableKey } from './flow.mjs';
import { compileSelectionRules, validateSelectionRules } from './selection-rules.mjs';
import { colByHeader, parseRange, rawValue } from './workbooks.mjs';
import { columnLetter, columnNumber, coord, rowNumber } from './xlsx-address.mjs';

const text = value => String(value ?? '').trim();
const blank = value => value == null || typeof value === 'string' && !value.trim();
const dynamic = input => /\{\{\s*[\w.-]+\s*\}\}/.test(text(input));
const field = (key, label, type, defaultValue, options = {}) => ({ key, label, type, default: defaultValue, ...options });

const modes = [
  ['numbers', 'Numeric cells (COUNT)'], ['filled', 'Filled cells (COUNTA)'], ['empty', 'Empty cells (COUNTBLANK)'],
  ['unique', 'Unique filled values'], ['rows', 'Rows with data'],
];
const comparisons = [
  ['equals', 'Equals'], ['not-equals', 'Does not equal'], ['contains', 'Contains text'], ['starts-with', 'Starts with'],
  ['ends-with', 'Ends with'], ['greater-than', 'Greater than'], ['at-least', 'At least'], ['less-than', 'Less than'],
  ['at-most', 'At most'], ['is-blank', 'Is blank'], ['is-filled', 'Is filled'],
];
const source = [
  field('book', 'Workbook with the data', 'text', ''),
  field('sheet', 'Worksheet with the data', 'text', '', { help: 'Leave blank to use the first worksheet.' }),
  field('range', 'Area to count', 'text', 'used', { help: 'Use the worksheet’s used area or enter a range such as A2:E100.' }),
];
const placement = [
  field('destinationBook', 'Workbook for the result (optional)', 'text', '', { section: 'Save the count', help: 'Leave blank to use the data workbook.' }),
  field('destinationSheet', 'Worksheet for the result (optional)', 'text', '', { section: 'Save the count', help: 'Leave blank to use the data sheet or the first sheet in another workbook.' }),
  field('destination', 'Write the count to this cell', 'text', '', { section: 'Save the count', placeholder: 'H2', help: 'Enter a cell, a variable name below, or both.' }),
  field('store', 'Store the count as a variable', 'text', '', { section: 'Save the count', placeholder: 'matchingCount', help: 'Use this number in a later step.' }),
  field('overwrite', 'Replace the existing result cell', 'checkbox', false, { section: 'Save the count' }),
];
const headerField = field('headerRow', 'Row with column headings', 'number', 1, {
  min: 0, step: 1, help: 'Counting starts below this row. Use 0 for data without headings.',
});
const conditionFields = [
  field('column', 'Column to check', 'text', '', { placeholder: 'Coaching Type', help: 'Use the column heading or a column letter. Use #D to force column D when headings repeat.' }),
  field('operator', 'Comparison', 'select', 'equals', { options: comparisons }),
  field('value', 'Value to match', 'text', '', {
    placeholder: 'Appointment Rate', help: 'Enter text, a number, a percentage for numeric comparisons, or a date such as 2026-05-01.',
    showWhen: { key: 'operator', values: comparisons.map(([key]) => key).filter(key => key !== 'is-blank' && key !== 'is-filled') },
  }),
];
const firstCondition = { column: '', operator: 'equals', value: '' };

function visibleValue(cell) {
  if (cell?.isMerged && cell.master !== cell) return null;
  return rawValue(cell);
}

function eachValue(row, area, visit) {
  row.eachCell((cell, column) => {
    if (column < area.left || column > area.right) return;
    const value = visibleValue(cell);
    if (!blank(value)) visit(value);
  });
}

function distinctKey(value) {
  if (value instanceof Date) return 'date:' + Number(value);
  if (typeof value === 'string') return 'text:' + value.trim().toLowerCase();
  return typeof value + ':' + String(value);
}

function countCells(sheet, area, mode) {
  let count = 0;
  const unique = mode === 'unique' ? new Set() : null;
  sheet.eachRow((row, index) => {
    if (index < area.top || index > area.bottom) return;
    let filled = false;
    eachValue(row, area, value => {
      filled = true;
      if (mode === 'filled' || mode === 'empty') count++;
      else if (mode === 'numbers' && (Number.isFinite(value) || value instanceof Date && Number.isFinite(+value))) count++;
      else unique?.add(distinctKey(value));
    });
    if (mode === 'rows' && filled) count++;
  });
  if (mode === 'unique') return unique.size;
  if (mode === 'empty') {
    const size = Math.max(0, area.bottom - area.top + 1) * Math.max(0, area.right - area.left + 1);
    return size - count;
  }
  return count;
}

function rulesFor(p, multiple) {
  const criteria = multiple ? p.conditions : [{ column: p.column, operator: p.operator ?? 'equals', value: p.value }];
  if (!Array.isArray(criteria) || !criteria.length) throw new Error('Add at least one condition.');
  return criteria.map(criterion => {
    const operator = criterion?.operator ?? 'equals';
    if (!comparisons.some(([key]) => key === operator)) throw new Error('Choose a supported comparison.');
    const raw = text(criterion?.value);
    const numericComparison = ['greater-than', 'at-least', 'less-than', 'at-most'].includes(operator);
    const percent = numericComparison && /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*%$/.exec(raw);
    return { source: 'column', column: text(criterion?.column), operator, value: percent ? Number(percent[1]) / 100 : criterion?.value };
  });
}

function resolveColumn(sheet, column, header) {
  if (column.startsWith('#')) return columnNumber(column.slice(1));
  const found = header ? colByHeader(sheet, column, header, false, false) : null;
  if (found) return found;
  if (/^[a-z]{1,3}$/i.test(column)) return columnNumber(column);
  if (!header) throw new Error('Use a column letter when there is no header row.');
  return colByHeader(sheet, column, header, true, false);
}

function countRows(sheet, area, p, multiple) {
  const header = text(p.headerRow) === '0' ? 0 : rowNumber(p.headerRow ?? 1);
  const includeRules = rulesFor(p, multiple).map(rule => ({
    ...rule, column: '#' + columnLetter(resolveColumn(sheet, rule.column, header)),
  }));
  const matches = compileSelectionRules(sheet, {
    includeMode: multiple ? p.logic : 'all', includeRules, blankRule: 'formula-result',
  });
  let count = 0;
  const first = Math.max(area.top, header + 1);
  sheet.eachRow((row, index) => {
    if (index < first || index > area.bottom || !matches(index, area.left)) return;
    let filled = false;
    eachValue(row, area, () => { filled = true; });
    if (filled) count++;
  });
  return count;
}

function validate(p, kind) {
  const issues = [];
  if (!text(p.destination) && !text(p.store)) issues.push('Choose a result cell or a variable name for the count.');
  if (text(p.destination) && !dynamic(p.destination)) {
    try { coord(text(p.destination)); } catch { issues.push('Enter one result cell such as H2.'); }
  }
  if (text(p.store) && !dynamic(p.store)) {
    try { variableKey(p.store); } catch (error) { issues.push(error.message); }
  }
  if (kind === 'cells') {
    if (p.mode != null && !dynamic(p.mode) && !modes.some(([key]) => key === p.mode)) issues.push('Choose what to count.');
    return issues;
  }
  if (p.headerRow != null && text(p.headerRow) !== '0' && !dynamic(p.headerRow)) {
    try { rowNumber(p.headerRow); } catch { issues.push('Enter a valid header row or use 0 for data without headings.'); }
  }
  try {
    const includeRules = rulesFor(p, kind === 'ifs');
    issues.push(...validateSelectionRules({ includeRules, includeMode: kind === 'ifs' ? p.logic : 'all' })
      .map(issue => issue.replace(/^Include rule /, 'Condition ')));
  } catch (error) {
    issues.push(error.message);
  }
  return issues;
}

function action(id, label, aliases, description, extra, kind) {
  return {
    id, label, aliases, category: 'Analytics', description, fields: [...source, ...extra, ...placement],
    validate: p => validate(p, kind),
    run(ctx, p) {
      const issues = validate(p, kind);
      if (issues.length) throw new Error(issues[0]);
      const sheet = ctx.sheet(p.book, p.sheet);
      const area = parseRange(sheet, p.range);
      const result = kind === 'cells' ? countCells(sheet, area, p.mode ?? 'numbers') : countRows(sheet, area, p, kind === 'ifs');
      if (text(p.destination)) {
        const { row, col } = coord(text(p.destination));
        const book = text(p.destinationBook);
        const destination = text(p.destinationSheet);
        const sameSheet = !destination && (!book || ctx.book(book) === sheet.workbook);
        const target = sameSheet ? sheet : ctx.sheet(book || p.book, destination);
        writeCells(target, { top: row, left: col }, [[result]], { overwrite: p.overwrite === true, formats: ['0'], header: false });
      }
      if (text(p.store)) ctx.vars[variableKey(p.store)] = result;
      ctx.record(result);
      return 'Counted ' + result.toLocaleString() + '.';
    },
  };
}

export const countActions = [
  action('count-cells', 'Count Cells', ['COUNT', 'COUNTA', 'COUNTBLANK', 'Count Unique', 'Count Rows'],
    'Count numeric cells, filled cells, empty cells, unique values, or rows with data.',
    [field('mode', 'What should count?', 'select', 'numbers', { options: modes })], 'cells'),
  action('count-if', 'Count If', ['COUNTIF', 'Count by Condition'],
    'Count rows where one column meets a condition.',
    [headerField, ...conditionFields], 'if'),
  action('count-ifs', 'Count Ifs', ['COUNTIFS', 'Count with Multiple Conditions'],
    'Count rows where all or any of your conditions match.',
    [headerField, field('logic', 'How should the conditions match?', 'select', 'all', {
      options: [['all', 'Match every condition'], ['any', 'Match at least one condition']],
    }), field('conditions', 'Conditions', 'workflowRows', [firstCondition], {
      itemLabel: 'condition', newRow: firstCondition, rowFields: conditionFields,
    })], 'ifs'),
];
