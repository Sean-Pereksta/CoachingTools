import { rawValue } from './workbooks.mjs';
import { MAX_COLUMN, MAX_ROW, columnLetter, columnNumber, coord } from './xlsx-address.mjs';

const sources = new Set(['cell', 'column', 'relative', 'fixed']);
const simpleOperators = new Set(['is-blank', 'is-filled', 'is-number', 'is-text', 'is-true', 'is-false']);
const comparisonOperators = new Set(['equals', 'not-equals', 'contains', 'starts-with', 'ends-with', 'greater-than', 'at-least', 'less-than', 'at-most', 'between']);
const numericOperators = new Set(['greater-than', 'at-least', 'less-than', 'at-most', 'between']);
const containsVariable = value => typeof value === 'string' && /\{\{\s*[\w.-]+\s*\}\}/.test(value);
const clean = value => String(value ?? '').trim();
const normalized = value => clean(value).toLowerCase();

function isFormula(value) {
  return value && typeof value === 'object' && ('formula' in value || 'sharedFormula' in value);
}

export function isBlankCell(cell, rule = 'structural') {
  const value = cell?.value;
  if (value == null || value === '') return true;
  if (rule === 'structural') return false;
  if (isFormula(value)) {
    return rule === 'formula-result' && Object.hasOwn(value, 'result') &&
      (value.result === null || (typeof value.result === 'string' && !value.result.trim()));
  }
  const effective = rawValue(cell);
  return typeof effective === 'string' && !effective.trim();
}

function effectiveValue(cell) {
  const value = cell?.value;
  const evaluated = isFormula(value) ? value.result : value;
  if (evaluated && typeof evaluated === 'object' && 'error' in evaluated) return evaluated;
  return rawValue(cell);
}

function booleanValue(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return undefined;
  const word = normalized(value);
  if (word === 'true') return true;
  if (word === 'false') return false;
  return undefined;
}

function numberValue(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string' || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return undefined;
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) ? parsed : undefined;
}

function dateValue(value) {
  if (value instanceof Date) return Number.isFinite(+value) ? +value : undefined;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return undefined;
  const parsed = new Date(`${value.trim()}T00:00:00Z`);
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== value.trim()) return undefined;
  return +parsed;
}

function equalValue(actual, expected) {
  if (typeof actual === 'number') return !/^[-+]?0\d/.test(clean(expected)) && actual === numberValue(expected);
  if (typeof actual === 'boolean') return actual === booleanValue(expected);
  if (actual instanceof Date) return +actual === dateValue(expected);
  return typeof actual === 'string' && normalized(actual) === normalized(expected);
}

function validOffset(value, limit) {
  const number = Number(value ?? 0);
  return Number.isInteger(number) && Math.abs(number) < limit;
}

export function validateSelectionRules(p = {}) {
  const issues = [];
  for (const group of ['include', 'exclude']) {
    const mode = p[`${group}Mode`];
    if (mode != null && !['all', 'any'].includes(mode) && !containsVariable(mode)) issues.push(`Choose All or Any for ${group} rules.`);
    const rules = p[`${group}Rules`] ?? [];
    if (!Array.isArray(rules)) {
      issues.push(`Use a list for ${group} rules.`);
      continue;
    }
    for (const [index, rule] of rules.entries()) {
      const prefix = `${group === 'include' ? 'Include' : 'Exclude'} rule ${index + 1}`;
      if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
        issues.push(`${prefix} needs a source and condition.`);
        continue;
      }
      if (!sources.has(rule.source)) issues.push(`${prefix} needs a valid cell source.`);
      if (!simpleOperators.has(rule.operator) && !comparisonOperators.has(rule.operator)) issues.push(`${prefix} needs a valid comparison.`);
      if (rule.source === 'column') {
        const input = clean(rule.column);
        if (!input) issues.push(`${prefix} needs a column header or an Excel column such as #D.`);
        else if (input.startsWith('#') && !containsVariable(input)) {
          try { columnNumber(input.slice(1)); } catch { issues.push(`${prefix} needs a valid Excel column such as #D.`); }
        }
      }
      if (rule.source === 'fixed' && !containsVariable(rule.address)) {
        try { coord(clean(rule.address)); } catch { issues.push(`${prefix} needs an Excel cell address such as D1.`); }
      }
      if (rule.source === 'relative') {
        if (!containsVariable(rule.rowOffset) && !validOffset(rule.rowOffset, MAX_ROW)) issues.push(`${prefix} needs a whole number of rows for its offset.`);
        if (!containsVariable(rule.columnOffset) && !validOffset(rule.columnOffset, MAX_COLUMN)) issues.push(`${prefix} needs a whole number of columns for its offset.`);
      }
      if (comparisonOperators.has(rule.operator)) {
        const values = rule.operator === 'between' ? [rule.value, rule.secondValue] : [rule.value];
        if (values.some(value => !['number', 'string', 'boolean'].includes(typeof value) || clean(value) === '')) {
          issues.push(`${prefix} needs ${values.length === 1 ? 'a comparison value' : 'two comparison values'}.`);
        } else if (numericOperators.has(rule.operator) && values.some(value => !containsVariable(value) && numberValue(value) === undefined && dateValue(value) === undefined)) {
          issues.push(`${prefix} needs a number or date in YYYY-MM-DD format.`);
        } else if (rule.operator === 'between' && !values.some(containsVariable) && ![numberValue, dateValue].some(parse => values.every(value => parse(value) !== undefined))) {
          issues.push(`${prefix} needs two numbers or two dates.`);
        }
      }
    }
  }
  return issues;
}

function valueTest(rule, blankRule) {
  const { operator, value, secondValue } = rule;
  if (operator === 'is-blank') return cell => isBlankCell(cell, blankRule);
  if (operator === 'is-filled') return cell => !isBlankCell(cell, blankRule);

  const expectedText = normalized(value);
  const expectedNumber = numberValue(value);
  const expectedDate = dateValue(value);
  const upperNumber = numberValue(secondValue);
  const upperDate = dateValue(secondValue);
  const predicates = {
    'is-number': actual => typeof actual === 'number' && Number.isFinite(actual),
    'is-text': actual => typeof actual === 'string',
    'is-true': actual => booleanValue(actual) === true,
    'is-false': actual => booleanValue(actual) === false,
    equals: actual => equalValue(actual, value),
    'not-equals': actual => !equalValue(actual, value),
    contains: actual => typeof actual === 'string' && normalized(actual).includes(expectedText),
    'starts-with': actual => typeof actual === 'string' && normalized(actual).startsWith(expectedText),
    'ends-with': actual => typeof actual === 'string' && normalized(actual).endsWith(expectedText),
  };
  const compare = {
    'greater-than': (a, b) => a > b,
    'at-least': (a, b) => a >= b,
    'less-than': (a, b) => a < b,
    'at-most': (a, b) => a <= b,
    between: (a, b, c) => a >= Math.min(b, c) && a <= Math.max(b, c),
  };
  if (numericOperators.has(operator)) {
    const test = compare[operator];
    return cell => {
      const actual = effectiveValue(cell);
      if (typeof actual === 'number') return test(actual, expectedNumber, upperNumber);
      if (actual instanceof Date) return test(+actual, expectedDate, upperDate);
      return false;
    };
  }
  return cell => predicates[operator](effectiveValue(cell));
}

function columnLookup(sheet, headerRow) {
  let columns;
  return spec => {
    const selector = clean(spec);
    if (selector.startsWith('#')) return columnNumber(selector.slice(1));
    if (!columns) {
      if (!Number.isInteger(headerRow) || headerRow < 1 || headerRow > MAX_ROW) throw new Error('Choose a valid header row for selection rules.');
      columns = new Map();
      sheet.findRow(headerRow)?.eachCell((cell, column) => {
        const label = normalized(effectiveValue(cell));
        if (label) columns.set(label, [...(columns.get(label) || []), column]);
      });
    }
    const matches = columns.get(normalized(selector)) || [];
    if (matches.length > 1) {
      throw new Error(`Header “${selector}” is ambiguous in ${sheet.name}. Use an explicit Excel column like #${columnLetter(matches[0])}.`);
    }
    if (matches.length === 1) return matches[0];
    throw new Error(`Header “${selector}” was not found in row ${headerRow} of ${sheet.name}. Check the header row or use an explicit column like #D.`);
  };
}

function compileRule(sheet, rule, blankRule, resolveColumn) {
  const test = valueTest(rule, blankRule);
  if (rule.source === 'fixed') {
    const position = coord(clean(rule.address));
    const result = test(sheet.findCell(position.row, position.col));
    return () => result;
  }
  if (rule.source === 'column') {
    const fixedColumn = resolveColumn(rule.column);
    let previousRow = -1;
    let previousResult;
    return row => {
      if (row !== previousRow) {
        previousRow = row;
        previousResult = test(sheet.findCell(row, fixedColumn));
      }
      return previousResult;
    };
  }
  if (rule.source === 'relative') {
    const rowOffset = Number(rule.rowOffset) || 0;
    const columnOffset = Number(rule.columnOffset) || 0;
    return (row, column) => {
      const r = row + rowOffset;
      const c = column + columnOffset;
      return r >= 1 && r <= MAX_ROW && c >= 1 && c <= MAX_COLUMN && test(sheet.findCell(r, c));
    };
  }
  return (row, column) => test(sheet.findCell(row, column));
}

function groupTest(rules, mode, whenEmpty) {
  if (!rules.length) return () => whenEmpty;
  if (mode === 'any') return (row, column) => rules.some(rule => rule(row, column));
  return (row, column) => rules.every(rule => rule(row, column));
}

export function compileSelectionRules(sheet, p = {}) {
  const issues = validateSelectionRules(p);
  if (issues.length) throw new Error(issues.join(' '));
  const resolveColumn = columnLookup(sheet, Number(p.headerRow ?? 1));
  const includes = (p.includeRules || []).map(rule => compileRule(sheet, rule, p.blankRule, resolveColumn));
  const excludes = (p.excludeRules || []).map(rule => compileRule(sheet, rule, p.blankRule, resolveColumn));
  const include = groupTest(includes, p.includeMode || 'all', true);
  const exclude = groupTest(excludes, p.excludeMode || 'any', false);
  return (row, column) => include(row, column) && !exclude(row, column);
}
