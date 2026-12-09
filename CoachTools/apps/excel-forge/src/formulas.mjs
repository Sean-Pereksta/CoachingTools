import { interpolate } from './flow.mjs';

const MAX_ROW = 1048576;
const MAX_COLUMN = 16384;
const MAX_TARGET_CELLS = 1000000;
const MAX_CALCULATION_CELLS = 2000000;
const cellPattern = /^(\$?)([A-Z]{1,3})(\$?)([1-9]\d{0,6})$/i;
const columnPattern = /^\$?([A-Z]{1,3})$/i;
const rowPattern = /^\$?([1-9]\d{0,6})$/;

function columnName(number) {
  let name = '';
  while (number > 0) {
    number -= 1;
    name = String.fromCharCode(65 + number % 26) + name;
    number = Math.floor(number / 26);
  }
  return name;
}

function columnNumber(name) {
  return [...name.toUpperCase()].reduce((result, letter) => result * 26 + letter.charCodeAt(0) - 64, 0);
}

function readAddress(value) {
  const parts = cellPattern.exec(value);
  if (!parts) return null;
  const column = columnNumber(parts[2]);
  const row = Number(parts[4]);
  if (row > MAX_ROW || column > MAX_COLUMN) return null;
  return { row, column, absoluteColumn: Boolean(parts[1]), absoluteRow: Boolean(parts[3]) };
}

function address(row, column) {
  return columnName(column) + row;
}

function rectangle(rowA, columnA, rowB, columnB) {
  return {
    top: Math.min(rowA, rowB), bottom: Math.max(rowA, rowB),
    left: Math.min(columnA, columnB), right: Math.max(columnA, columnB),
  };
}

function locationAreas(scope, target, worksheet) {
  const lastRow = Math.max(1, worksheet.rowCount);
  const lastColumn = Math.max(1, worksheet.columnCount);
  return String(target || '').split(/[,\n]+/).map(part => {
    const raw = part.trim();
    const [start, end = start, extra] = raw.split(':').map(text => text.trim());
    if (!start || !end || extra !== undefined) throw new Error(`Invalid formula target “${raw}”.`);
    const from = readAddress(start);
    const to = readAddress(end);
    if (from && to) {
      if (scope === 'column' && from.column !== to.column) {
        throw new Error(`Enter a single column or a vertical range for “${raw}”.`);
      }
      if (scope === 'row' && from.row !== to.row) {
        throw new Error(`Enter a single row or a horizontal range for “${raw}”.`);
      }
      return rectangle(from.row, from.column, to.row, to.column);
    }
    if (scope === 'column') {
      const first = columnPattern.exec(start);
      const second = columnPattern.exec(end);
      if (first && second) {
        const left = columnNumber(first[1]);
        const right = columnNumber(second[1]);
        if (left <= MAX_COLUMN && right <= MAX_COLUMN) return rectangle(1, left, lastRow, right);
      }
      throw new Error(`Invalid column “${raw}”. Use C, C:E, or C2:C150.`);
    }
    if (scope === 'row') {
      const first = rowPattern.exec(start);
      const second = rowPattern.exec(end);
      if (first && second && Number(first[1]) <= MAX_ROW && Number(second[1]) <= MAX_ROW) {
        return rectangle(Number(first[1]), 1, Number(second[1]), lastColumn);
      }
      throw new Error(`Invalid row “${raw}”. Use 7, 7:10, or B7:K7.`);
    }
    throw new Error(`Invalid range “${raw}”. Use addresses such as C2, C2:E150 or C2:C10,E2:E10.`);
  });
}

function isFormula(value) {
  return value && typeof value === 'object' && ('formula' in value || 'sharedFormula' in value);
}

function rawValue(value, includeFormulaResults) {
  if (isFormula(value)) return includeFormulaResults ? rawValue(value.result, false) : null;
  if (value?.richText) return value.richText.map(fragment => fragment.text).join('');
  if (value?.hyperlink) return value.text || '';
  return value;
}

function allowed(value, eligible, includeFormulaResults) {
  if (eligible === 'all') return true;
  if (eligible === 'blank') return value === null || value === undefined;
  const literal = rawValue(value, includeFormulaResults);
  const hasText = typeof literal === 'string' && literal.length > 0;
  const hasNumber = typeof literal === 'number' && Number.isFinite(literal);
  if (eligible === 'text') return hasText;
  if (eligible === 'number') return hasNumber;
  return hasText || hasNumber;
}

const structuralBoundary = new Set(['target', 'sheet', 'data']);
const filterKinds = new Set([
  'cell-populated', 'cell-text', 'cell-number', 'cell-blank', 'cell-not-blank',
  'cell-contains', 'cell-equals', 'cell-greater', 'cell-less',
  'row-blank', 'row-populated', 'column-blank', 'column-populated',
]);

function targetColumnsByRow(areas) {
  const starts = [...areas].sort((a, b) => a.top - b.top);
  const ends = [...areas].sort((a, b) => a.bottom - b.bottom);
  const active = new Set();
  let start = 0;
  let end = 0;
  let spans = [];

  function includesColumn(column) {
    let left = 0;
    let right = spans.length - 1;
    while (left <= right) {
      const middle = (left + right) >>> 1;
      const [first, last] = spans[middle];
      if (column < first) right = middle - 1;
      else if (column > last) left = middle + 1;
      else return true;
    }
    return false;
  }

  // Worksheet rows arrive in ascending order. Update the column intervals only
  // when a target rectangle starts or ends.
  return row => {
    let changed = false;
    while (starts[start]?.top <= row) {
      active.add(starts[start++]);
      changed = true;
    }
    while (ends[end]?.bottom < row) {
      active.delete(ends[end++]);
      changed = true;
    }
    if (changed) {
      spans = [];
      for (const area of [...active].sort((a, b) => a.left - b.left)) {
        const previous = spans.at(-1);
        if (previous && area.left <= previous[1] + 1) previous[1] = Math.max(previous[1], area.right);
        else spans.push([area.left, area.right]);
      }
    }
    return spans.length ? includesColumn : null;
  };
}

function formulaFilters(worksheet, areas, p, headerRow) {
  const rules = p.filters || [];
  if (!rules.length) return () => true;
  const includeFormulaResults = p.includeFormulaResults === true;
  const boundaries = new Map();
  for (const rule of rules) {
    if (!rule.kind.startsWith('cell-')) {
      boundaries.set(rule.within || 'target', { rows: new Set(), columns: new Set() });
    }
  }
  if (boundaries.size) {
    const targetColumns = boundaries.has('target') ? targetColumnsByRow(areas) : null;
    worksheet.eachRow((row, rowNumber) => {
      const inTarget = targetColumns?.(rowNumber);
      row.eachCell((cell, column) => {
        if (cell.value === null || cell.value === undefined) return;
        for (const [boundary, occupied] of boundaries) {
          if (boundary === 'target' && !inTarget?.(column)) continue;
          if (boundary === 'data' && rowNumber <= headerRow) continue;
          occupied.rows.add(rowNumber);
          occupied.columns.add(column);
        }
      });
    });
  }
  const predicates = rules.map(rule => {
    const kind = rule.kind;
    if (!kind.startsWith('cell-')) {
      const occupied = boundaries.get(rule.within || 'target');
      return (_value, row, column) => {
        const exists = kind.startsWith('row-') ? occupied.rows.has(row) : occupied.columns.has(column);
        return kind.endsWith('-blank') ? !exists : exists;
      };
    }
    if (['cell-populated', 'cell-text', 'cell-number', 'cell-blank'].includes(kind)) {
      return value => allowed(value, kind.slice(5), includeFormulaResults);
    }
    if (kind === 'cell-not-blank') return value => value !== null && value !== undefined;
    const expected = typeof rule.value === 'string' ? rule.value.toLowerCase() : rule.value;
    return value => {
      const literal = rawValue(value, includeFormulaResults);
      if (kind === 'cell-greater') return typeof literal === 'number' && literal > Number(expected);
      if (kind === 'cell-less') return typeof literal === 'number' && literal < Number(expected);
      if (kind === 'cell-contains') return typeof literal === 'string' && literal.toLowerCase().includes(String(expected));
      if (typeof literal === 'number') return expected !== '' && Number(expected) === literal;
      if (typeof literal === 'string') return literal.toLowerCase() === String(expected);
      if (typeof literal === 'boolean') return String(literal) === String(expected);
      return false;
    };
  });
  return (value, row, column) => {
    const evaluator = predicate => predicate(value, row, column);
    return p.filterLogic === 'any' ? predicates.some(evaluator) : predicates.every(evaluator);
  };
}

function targetCells(worksheet, areas, eligible, includeFormulaResults, passesFilters) {
  const cells = new Map();
  function add(row, column, cell) {
    const value = cell?.value;
    if (!allowed(value, eligible, includeFormulaResults) || !passesFilters(value, row, column)) return;
    const key = address(row, column);
    cells.set(key, { row, column, key, cell });
    if (cells.size > MAX_TARGET_CELLS) {
      throw new Error(`Formula target exceeds ${MAX_TARGET_CELLS.toLocaleString()} cells. Narrow the target or split the action.`);
    }
  }
  if (['text', 'number', 'populated'].includes(eligible)) {
    const targetColumns = targetColumnsByRow(areas);
    worksheet.eachRow((row, rowNumber) => {
      const includes = targetColumns(rowNumber);
      if (!includes) return;
      row.eachCell((cell, column) => {
        if (includes(column)) add(rowNumber, column, cell);
      });
    });
  } else {
    const slots = areas.reduce((sum, area) => sum + (area.bottom - area.top + 1) * (area.right - area.left + 1), 0);
    if (slots > MAX_TARGET_CELLS) {
      throw new Error(`Formula target spans ${slots.toLocaleString()} cells. Use a smaller range or a content filter.`);
    }
    for (const area of areas) {
      for (let row = area.top; row <= area.bottom; row += 1) {
        const existingRow = worksheet.findRow?.(row);
        for (let column = area.left; column <= area.right; column += 1) {
          const cell = worksheet.findRow ? existingRow?.findCell(column) : worksheet.getCell(row, column);
          add(row, column, cell);
        }
      }
    }
  }
  return cells;
}

const excelErrors = new Set(['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A']);
const fault = error => ({ error });
const isFault = value => typeof value?.error === 'string' && excelErrors.has(value.error);

function dateSerial(date, worksheet) {
  const unixDays = date.getTime() / 86400000;
  if (worksheet.workbook?.properties?.date1904) return unixDays + 24107;
  const serial = unixDays + 25569;
  return serial < 61 ? serial - 1 : serial;
}

function asExcelValue(value, worksheet, includeFormulaResults = true) {
  const normalized = rawValue(value, includeFormulaResults);
  if (normalized === null || normalized === undefined) return null;
  if (normalized instanceof Date) return dateSerial(normalized, worksheet);
  if (['string', 'number', 'boolean'].includes(typeof normalized) || isFault(normalized)) return normalized;
  throw new Error('The formula references a cell with an unsupported Excel value type.');
}

function excelLiteral(value, worksheet) {
  const normalized = asExcelValue(value, worksheet);
  if (typeof normalized === 'number') return normalized < 0 ? `(${normalized})` : String(normalized);
  if (typeof normalized === 'boolean') return normalized ? 'TRUE' : 'FALSE';
  if (isFault(normalized)) return normalized.error;
  if (normalized === null) return '""';
  const chunks = normalized.match(/[\s\S]{1,100}/g) || [''];
  const literals = chunks.map(chunk => '"' + chunk.replaceAll('"', '""') + '"');
  return literals.length === 1 ? literals[0] : '(' + literals.join('&') + ')';
}

function escapedHeaderColumns(worksheet, rowNumber) {
  let columns;
  return name => {
    if (!columns) {
      columns = new Map();
      worksheet.getRow(rowNumber).eachCell((cell, column) => {
        const value = rawValue(cell.value, true);
        if (typeof value !== 'string' || !value.trim()) return;
        const key = value.trim().toLowerCase();
        columns.set(key, columns.has(key) ? null : column);
      });
    }
    const nameKey = name.trim().toLowerCase();
    const column = columns.get(nameKey);
    if (column === null) throw new Error(`Header “${name}” appears more than once on row ${rowNumber} of “${worksheet.name}”.`);
    if (!column) throw new Error(`Header “${name}” was not found on row ${rowNumber} of “${worksheet.name}”. Found: ${[...columns.keys()].slice(0, 15).join(', ') || 'no headers'}.`);
    return column;
  };
}

const excelOnlyPrefixes = new Map(Object.entries({
  XLOOKUP: '_xlfn.', XMATCH: '_xlfn.', IFS: '_xlfn.', SWITCH: '_xlfn.',
  FILTER: '_xlfn._xlws.', SORT: '_xlfn._xlws.', SORTBY: '_xlfn.', UNIQUE: '_xlfn.',
  SEQUENCE: '_xlfn.', LET: '_xlfn.', LAMBDA: '_xlfn.', MAP: '_xlfn.', REDUCE: '_xlfn.',
  SCAN: '_xlfn.', BYROW: '_xlfn.', BYCOL: '_xlfn.', TAKE: '_xlfn.', DROP: '_xlfn.',
  HSTACK: '_xlfn.', VSTACK: '_xlfn.', CHOOSECOLS: '_xlfn.', CHOOSEROWS: '_xlfn.',
  EXPAND: '_xlfn.', TOCOL: '_xlfn.', TOROW: '_xlfn.', WRAPCOLS: '_xlfn.', WRAPROWS: '_xlfn.',
  MAKEARRAY: '_xlfn.', RANDARRAY: '_xlfn.', GROUPBY: '_xlfn.', PIVOTBY: '_xlfn.',
  MAXIFS: '_xlfn.', MINIFS: '_xlfn.', CONCAT: '_xlfn.', TEXTJOIN: '_xlfn.',
  TEXTBEFORE: '_xlfn.', TEXTAFTER: '_xlfn.', TEXTSPLIT: '_xlfn.', IFNA: '_xlfn.',
  XOR: '_xlfn.', 'RANK.EQ': '_xlfn.', 'PERCENTILE.INC': '_xlfn.', 'QUARTILE.INC': '_xlfn.',
}));

const templateToken = /"(?:[^"]|"")*"|'(?:[^']|'')*'(?=!)|\{header:[^{}]+\}|\{\{\s*[\w.-]+\s*\}\}|\{var:\s*[\w.-]+\s*\}|\{(?:row|col|cell|value)\}|\[(?:[^\[\]]|\[[^\[\]]*\])*\]|\$?[A-Z]{1,3}:\$?[A-Z]{1,3}(?![\w.!])|\$?[1-9]\d{0,6}:\$?[1-9]\d{0,6}(?![\w.!])|\$?[A-Z_\\][A-Z0-9_.$\\]*/gi;

const spillFunctions = new Set([
  'FILTER', 'SORT', 'SORTBY', 'UNIQUE', 'SEQUENCE', 'RANDARRAY', 'TEXTSPLIT', 'XLOOKUP',
  'LET', 'LAMBDA', 'MAP', 'SCAN', 'REDUCE', 'BYROW', 'BYCOL', 'MAKEARRAY',
  'TAKE', 'DROP', 'HSTACK', 'VSTACK', 'CHOOSECOLS', 'CHOOSEROWS', 'EXPAND',
  'TOCOL', 'TOROW', 'WRAPCOLS', 'WRAPROWS', 'GROUPBY', 'PIVOTBY',
]);

function usesSpillFunction(formula) {
  for (const match of formula.matchAll(templateToken)) {
    const name = match[0].toUpperCase().replace(/^_XLFN\.(?:_XLWS\.)?/, '');
    if (spillFunctions.has(name) && /^\s*\(/.test(formula.slice(match.index + match[0].length))) return true;
  }
  return false;
}

function checkBounds(row, column, token) {
  if (row < 1 || row > MAX_ROW || column < 1 || column > MAX_COLUMN) {
    throw new Error(`Relative formula reference ${token} moves beyond the Excel sheet. Choose a different anchor or make the reference absolute with $.`);
  }
}

function shiftFullSpan(token, rowDelta, columnDelta) {
  return token.split(':').map(part => {
    const absolute = part.startsWith('$');
    const letters = columnPattern.exec(part);
    if (letters) {
      const column = columnNumber(letters[1]) + (absolute ? 0 : columnDelta);
      checkBounds(1, column, token);
      return (absolute ? '$' : '') + columnName(column);
    }
    const row = Number(part.replace('$', '')) + (absolute ? 0 : rowDelta);
    checkBounds(row, 1, token);
    return (absolute ? '$' : '') + row;
  }).join(':');
}

function checkFormulaShape(formula) {
  if (!formula.trim()) throw new Error('Enter an Excel formula, such as =IFERROR(B2/C2,"").');
  const remaining = formula.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'(?=!)/g, '');
  const braces = [];
  for (const character of remaining) {
    if ('([{'.includes(character)) braces.push(character);
    if (')]}'.includes(character) && braces.pop() !== '([{'[')]}'.indexOf(character)]) {
      throw new Error('The formula has an unmatched bracket or parenthesis.');
    }
  }
  if (braces.length || remaining.includes('"') || remaining.includes("'")) {
    throw new Error('The formula has an unmatched quote, bracket, or parenthesis.');
  }
  if (/[+\-*/^,&=<>:]\s*$/.test(formula)) throw new Error('The formula ends with an operator or separator.');
}

function renderFormula(source, target, anchor, sheet, header, excelOutput, variables) {
  const rowDelta = target.row - anchor.row;
  const columnDelta = target.column - anchor.column;
  return source.replace(templateToken, (token, offset) => {
    const lower = token.toLowerCase();
    if (variables && (lower.startsWith('{{') || lower.startsWith('{var:'))) {
      const key = lower.startsWith('{{') ? token.slice(2, -2).trim() : token.slice(5, -1).trim();
      return excelLiteral(interpolate('{{' + key + '}}', variables), sheet);
    }
    if (sheet && lower === '{row}') return String(target.row);
    if (sheet && lower === '{col}') return columnName(target.column);
    if (sheet && lower === '{cell}') return target.key;
    if (sheet && lower === '{value}') {
      const value = target.cell?.value;
      if (isFormula(value) && value.result === undefined) {
        throw new Error(`${target.key} has a formula without a saved result for {value}. Recalculate and save the source in Excel first.`);
      }
      return excelLiteral(value, sheet);
    }
    if (sheet && lower.startsWith('{header:')) return address(target.row, header(token.slice(8, -1)));
    if ('"[\'{'.includes(token[0])) return token;
    const tail = source.slice(offset + token.length);
    const following = tail[0];
    if (following === '!') return token;
    if (/^\s*\(/.test(tail)) {
      return excelOutput ? (excelOnlyPrefixes.get(token.toUpperCase()) || '') + token : token;
    }
    const prior = source[offset - 1];
    if (prior && /[A-Z0-9_.]/i.test(prior)) return token;
    if (!rowDelta && !columnDelta) return token;
    if (token.includes(':')) return shiftFullSpan(token, rowDelta, columnDelta);
    const position = readAddress(token);
    if (!position || following === '[') return token;
    const row = position.row + (position.absoluteRow ? 0 : rowDelta);
    const column = position.column + (position.absoluteColumn ? 0 : columnDelta);
    checkBounds(row, column, token);
    return (position.absoluteColumn ? '$' : '') + columnName(column) + (position.absoluteRow ? '$' : '') + row;
  });
}

export function shiftFormula(formula, rowOffset, columnOffset) {
  const isPrefixed = formula.startsWith('=');
  const source = isPrefixed ? formula.slice(1) : formula;
  const shifted = renderFormula(source, { row: rowOffset, column: columnOffset }, { row: 0, column: 0 },
    null, () => { throw new Error('Header placeholders are only available in Apply Formula.'); }, false);
  return (isPrefixed ? '=' : '') + shifted;
}

const formulaToken = /\s+|"(?:[^"]|"")*"|'(?:[^']|'')*'(?=!)|#[\w/]+[!?]?|\$?[A-Z]{1,3}:\$?[A-Z]{1,3}(?![\w.!])|\$?[1-9]\d{0,6}:\$?[1-9]\d{0,6}(?![\w.!])|(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?|\$?[A-Z_\\][A-Z0-9_.$\\]*|<=|>=|<>|[=<>+*/^&%(),:!\-]/giy;
const operatorPrecedence = { '=': 1, '<>': 1, '<': 1, '<=': 1, '>': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };

function parseFormula(formula) {
  const tokens = [];
  let position = 0;
  while (position < formula.length) {
    formulaToken.lastIndex = position;
    const found = formulaToken.exec(formula);
    if (!found) throw new Error(`Unsupported formula syntax near “${formula.slice(position, position + 20)}”. Use Write Excel formula for Excel-only syntax.`);
    if (!/^\s/.test(found[0])) tokens.push(found[0]);
    if (tokens.length > 5000) throw new Error('The formula is too long for local calculation.');
    position = formulaToken.lastIndex;
  }

  let index = 0;
  const peek = () => tokens[index];
  const take = () => tokens[index++];
  function expect(token) {
    if (take() !== token) throw new Error(`Expected “${token}” in the formula.`);
  }
  function reference(text, sheetName) {
    if (text?.includes(':')) {
      const [first, last] = text.split(':');
      const left = columnPattern.exec(first);
      const right = columnPattern.exec(last);
      if (left && right) return { type: 'range', sheetName, area: rectangle(1, columnNumber(left[1]), MAX_ROW, columnNumber(right[1])) };
      if (rowPattern.test(first) && rowPattern.test(last)) {
        return { type: 'range', sheetName, area: rectangle(Number(first.replace('$', '')), 1, Number(last.replace('$', '')), MAX_COLUMN) };
      }
    }
    const from = readAddress(text || '');
    if (!from) {
      if (text && /^[A-Z_\\][\w.\\]*$/i.test(text)) return { type: 'name', sheetName, name: text };
      throw new Error(`Invalid cell reference “${text || ''}”.`);
    }
    if (peek() !== ':') return { type: 'cell', sheetName, row: from.row, column: from.column };
    take();
    const to = readAddress(take() || '');
    if (!to) throw new Error('Expected an ending cell for the formula range.');
    return { type: 'range', sheetName, area: rectangle(from.row, from.column, to.row, to.column) };
  }
  function atom(depth) {
    const token = take();
    if (!token) throw new Error('The formula ends before an expression is complete.');
    if (token === '(') {
      const result = expression(0, depth + 1);
      expect(')');
      return result;
    }
    if (token[0] === '"') return { type: 'literal', value: token.slice(1, -1).replaceAll('""', '"') };
    if (excelErrors.has(token.toUpperCase())) return { type: 'literal', value: fault(token.toUpperCase()) };
    if (peek() === '!') {
      take();
      const sheetName = token.startsWith("'") ? token.slice(1, -1).replaceAll("''", "'") : token;
      return reference(take(), sheetName);
    }
    if (peek() === '(' && /^[A-Z_][\w.]*$/i.test(token)) {
      take();
      const args = [];
      if (peek() !== ')') {
        do {
          const next = peek();
          args.push(next === ',' || next === ')' ? { type: 'literal', value: null } : expression(0, depth + 1));
          if (peek() !== ',') break;
          take();
        } while (index < tokens.length);
      }
      expect(')');
      const name = token.toUpperCase().replace(/^_XLFN\.(?:_XLWS\.)?/, '');
      return { type: 'function', name, args };
    }
    if (/^(TRUE|FALSE)$/i.test(token)) return { type: 'literal', value: token.toUpperCase() === 'TRUE' };
    if (!token.includes(':') && /^(?:\d|\.\d)/.test(token)) {
      const value = Number(token);
      if (!Number.isFinite(value)) throw new Error(`Invalid number “${token}”.`);
      return { type: 'literal', value };
    }
    return reference(token);
  }
  function expression(minimum, depth) {
    if (depth > 80) throw new Error('The formula has too many levels of nesting for local calculation.');
    const unary = [];
    while (peek() === '+' || peek() === '-') {
      unary.push(take());
      if (unary.length > 80) throw new Error('The formula has too many consecutive signs.');
    }
    let left = atom(depth);
    for (let sign = unary.length - 1; sign >= 0; sign -= 1) {
      left = { type: 'operator', operator: unary[sign], left };
    }
    while (peek() === '%') {
      take();
      left = { type: 'operator', operator: '%', left };
    }
    while (operatorPrecedence[peek()] >= minimum) {
      const operator = take();
      const right = expression(operatorPrecedence[operator] + 1, depth + 1);
      left = { type: 'operator', operator, left, right };
    }
    return left;
  }
  const result = expression(0, 0);
  if (index !== tokens.length) throw new Error(`Unexpected “${peek()}” in the formula. Local formulas use commas between arguments.`);
  return result;
}

class FormulaGrid {
  constructor(area, worksheet, reader, bounds) {
    this.area = area;
    this.worksheet = worksheet;
    this.reader = reader;
    this.bounds = bounds;
    this.height = area.bottom - area.top + 1;
    this.width = area.right - area.left + 1;
  }

  at(row, column) {
    if (row < 0 || column < 0 || row >= this.height || column >= this.width) return fault('#REF!');
    return this.reader(this.worksheet, this.area.top + row, this.area.left + column);
  }

  *values(skipBlankTail = false, extraBottom = -1, extraRight = -1) {
    const used = this.bounds(this.worksheet);
    const height = skipBlankTail ? Math.min(this.height, Math.max(used.row - this.area.top + 1, extraBottom)) : this.height;
    const width = skipBlankTail ? Math.min(this.width, Math.max(used.column - this.area.left + 1, extraRight)) : this.width;
    if (height * width > MAX_CALCULATION_CELLS) throw new Error('A local formula references too many cells. Use a smaller formula range or calculate it in Excel.');
    for (let row = 0; row < height; row += 1) {
      for (let column = 0; column < width; column += 1) yield this.at(row, column);
    }
  }
}

function scalar(value) {
  if (value instanceof FormulaGrid) {
    if (value.height === 1 && value.width === 1) return value.at(0, 0);
    throw new Error('This formula returns a range. Use a function such as SUM or INDEX, or write the formula for Excel to calculate.');
  }
  return value;
}

function numeric(value) {
  value = scalar(value);
  if (isFault(value)) return value;
  if (value === null) return 0;
  if (typeof value === 'boolean') return Number(value);
  if (typeof value === 'number') return value;
  const text = value.trim();
  const match = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?(%?)$/i.exec(text);
  if (!match) return fault('#VALUE!');
  return finite(Number(text.replace(/%$/, '')) / (match[1] ? 100 : 1));
}

function boolean(value) {
  value = scalar(value);
  if (isFault(value)) return value;
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return Boolean(value);
  if (/^(true|false)$/i.test(value)) return /^true$/i.test(value);
  return fault('#VALUE!');
}

function textValue(value) {
  value = scalar(value);
  if (isFault(value)) return value;
  if (value === null) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return String(value);
}

function finite(number) {
  return Number.isFinite(number) ? number : fault('#NUM!');
}

function compare(first, second) {
  if (first === null) first = typeof second === 'string' ? '' : typeof second === 'boolean' ? false : 0;
  if (second === null) second = typeof first === 'string' ? '' : typeof first === 'boolean' ? false : 0;
  const kind = value => ({ number: 0, string: 1, boolean: 2 })[typeof value];
  if (typeof first !== typeof second) return Math.sign(kind(first) - kind(second));
  if (typeof first === 'string') {
    first = first.toUpperCase();
    second = second.toUpperCase();
  }
  if (first === second) return 0;
  return first < second ? -1 : 1;
}

function operatorResult(operator, first, second) {
  first = scalar(first);
  if (isFault(first)) return first;
  if (second === undefined) {
    const result = numeric(first);
    if (isFault(result)) return result;
    return finite(operator === '-' ? -result : operator === '%' ? result / 100 : result);
  }
  second = scalar(second);
  if (isFault(second)) return second;
  if (operator === '&') return textValue(first) + textValue(second);
  if (operatorPrecedence[operator] === 1) {
    const order = compare(first, second);
    return ({ '=': order === 0, '<>': order !== 0, '<': order < 0, '<=': order <= 0, '>': order > 0, '>=': order >= 0 })[operator];
  }
  const a = numeric(first);
  const b = numeric(second);
  if (isFault(a)) return a;
  if (isFault(b)) return b;
  switch (operator) {
    case '+': return finite(a + b);
    case '-': return finite(a - b);
    case '*': return finite(a * b);
    case '/': return b ? finite(a / b) : fault('#DIV/0!');
    case '^': return a === 0 && b === 0 ? fault('#NUM!') : finite(a ** b);
    default: throw new Error(`Unsupported operator ${operator}.`);
  }
}

function* unpack(argumentsList, skipBlankTail) {
  for (const argument of argumentsList) {
    if (argument instanceof FormulaGrid) {
      for (const value of argument.values(skipBlankTail)) yield { value, indirect: true };
    } else {
      yield { value: argument, indirect: false };
    }
  }
}

function naturalNumbers(argumentsList, count = false) {
  const result = [];
  for (const { value, indirect } of unpack(argumentsList, true)) {
    if (typeof value === 'number') {
      result.push(value);
    } else if (isFault(value)) {
      if (!count) return value;
    } else if (!indirect && value !== null) {
      const number = numeric(value);
      if (isFault(number)) {
        if (!count) return number;
      } else {
        result.push(number);
      }
    }
  }
  return result;
}

const add = values => values.reduce((sum, value) => sum + value, 0);
const average = values => values.length ? finite(add(values) / values.length) : fault('#DIV/0!');
function median(values) {
  if (!values.length) return fault('#NUM!');
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 === 1 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

function wildcard(text) {
  const escaped = character => character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let pattern = '';
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    const next = text[index + 1];
    if (character === '~' && (next === '~' || next === '*' || next === '?')) {
      pattern += escaped(next);
      index += 1;
    } else if (character === '*') {
      pattern += '.*';
    } else if (character === '?') {
      pattern += '.';
    } else {
      pattern += escaped(character);
    }
  }
  return new RegExp(pattern, 'isu');
}

function fullWildcard(text) {
  const pattern = wildcard(text);
  return new RegExp(`^(?:${pattern.source})$`, pattern.flags);
}

function criteriaMatcher(criteria) {
  criteria = scalar(criteria);
  if (isFault(criteria)) return value => isFault(value) && value.error === criteria.error;
  if (criteria === null) criteria = 0;
  if (typeof criteria !== 'string') return value => !isFault(value) && (value === criteria || value === null && criteria === 0);
  const [, operator = '=', operand] = /^(<=|>=|<>|=|<|>)?([\s\S]*)$/.exec(criteria);
  const converted = operand !== '' ? numeric(operand) : fault('#VALUE!');
  const target = isFault(converted) ? operand : converted;
  const useWildcard = typeof target === 'string' && /[?*~]/.test(target) && ['=', '<>'].includes(operator);
  const exactPattern = useWildcard ? fullWildcard(target) : null;
  return value => {
    if (isFault(value)) return false;
    if (exactPattern) {
      const matches = typeof value === 'string' && exactPattern.test(value);
      return operator === '=' ? matches : !matches;
    }
    if (target === '' && value === null) value = '';
    if (typeof target === 'number' && typeof value === 'string') {
      const convertedValue = numeric(value);
      if (!isFault(convertedValue)) value = convertedValue;
    }
    if (typeof value !== typeof target && value !== null) return operator === '<>';
    return operatorResult(operator, value, target);
  };
}

const implementations = new Map();
function define(names, minimum, maximum, run) {
  for (const name of names.split(' ')) implementations.set(name, { minimum, maximum, run });
}

function converted(argumentsList, conversions) {
  const results = argumentsList.map((argument, index) => (conversions[index] || conversions.at(-1))(argument));
  return results.find(isFault) || results;
}

function simple(names, minimum, maximum, conversions, run) {
  define(names, minimum, maximum, (argumentsList, name) => {
    const args = converted(argumentsList, conversions);
    return isFault(args) ? args : run(args, name);
  });
}

define('SUM PRODUCT AVERAGE MIN MAX MEDIAN COUNT STDEV STDEV.S STDEV.P VAR VAR.S VAR.P', 1, 255, (args, name) => {
  const values = naturalNumbers(args, name === 'COUNT');
  if (isFault(values)) return values;
  switch (name) {
    case 'SUM': return finite(add(values));
    case 'PRODUCT': return values.length ? finite(values.reduce((product, value) => product * value, 1)) : 0;
    case 'AVERAGE': return average(values);
    case 'MIN': return values.length ? values.reduce((a, b) => Math.min(a, b)) : 0;
    case 'MAX': return values.length ? values.reduce((a, b) => Math.max(a, b)) : 0;
    case 'MEDIAN': return median(values);
    case 'COUNT': return values.length;
    default: {
      const sample = !name.endsWith('.P');
      if (values.length < (sample ? 2 : 1)) return fault('#DIV/0!');
      const center = average(values);
      if (isFault(center)) return center;
      const variance = values.reduce((sum, value) => sum + (value - center) ** 2, 0) / (values.length - (sample ? 1 : 0));
      return finite(name.startsWith('STDEV') ? Math.sqrt(variance) : variance);
    }
  }
});

define('COUNTA COUNTBLANK', 1, 255, (args, name) => {
  let count = 0;
  for (const { value } of unpack(args, name === 'COUNTA')) {
    if (name === 'COUNTA' ? value !== null : value === null || value === '') count += 1;
  }
  return count;
});

simple('ABS SQRT INT SIGN', 1, 1, [numeric], ([value], name) => {
  return finite(({ ABS: Math.abs, SQRT: Math.sqrt, INT: Math.floor, SIGN: Math.sign })[name](value));
});
simple('ROUND ROUNDUP ROUNDDOWN TRUNC', 1, 2, [numeric], ([value, digits = 0], name) => {
  const exponent = Math.trunc(digits);
  const step = 10 ** exponent;
  const magnitude = Math.abs(value) * step;
  if (!Number.isFinite(magnitude) || !step) return fault('#NUM!');
  const tolerance = magnitude * Number.EPSILON;
  const result = name === 'ROUND' ? Math.floor(magnitude + 0.5 + tolerance)
    : name === 'ROUNDUP' ? Math.ceil(magnitude - tolerance) : Math.floor(magnitude + tolerance);
  return finite(Math.sign(value) * result / step);
});
simple('POWER MOD', 2, 2, [numeric], ([a, b], name) => {
  if (name === 'POWER') return operatorResult('^', a, b);
  return b ? finite(a - b * Math.floor(a / b)) : fault('#DIV/0!');
});
simple('VALUE', 1, 1, [numeric], ([value]) => value);
simple('LEN UPPER LOWER PROPER TRIM CLEAN', 1, 1, [textValue], ([value], name) => {
  switch (name) {
    case 'LEN': return value.length;
    case 'UPPER': return value.toUpperCase();
    case 'LOWER': return value.toLowerCase();
    case 'PROPER': return value.toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_, prefix, letter) => prefix + letter.toUpperCase());
    case 'TRIM': return value.replace(/^ +| +$/g, '').replace(/ {2,}/g, ' ');
    default: return value.replace(/[\u0000-\u001F]/g, '');
  }
});
simple('LEFT RIGHT', 1, 2, [textValue, numeric], ([text, count = 1], name) => {
  count = Math.trunc(count);
  if (count < 0) return fault('#VALUE!');
  return name === 'LEFT' ? text.slice(0, count) : count === 0 ? '' : text.slice(-count);
});
simple('MID', 3, 3, [textValue, numeric, numeric], ([text, start, count]) => {
  start = Math.trunc(start);
  count = Math.trunc(count);
  return start < 1 || count < 0 ? fault('#VALUE!') : text.slice(start - 1, start - 1 + count);
});
simple('FIND SEARCH', 2, 3, [textValue, textValue, numeric], ([target, text, start = 1], name) => {
  start = Math.trunc(start);
  if (start < 1 || start > text.length + 1) return fault('#VALUE!');
  const offset = name === 'FIND' ? text.indexOf(target, start - 1) : text.slice(start - 1).search(wildcard(target));
  return offset < 0 ? fault('#VALUE!') : name === 'FIND' ? offset + 1 : offset + start;
});
simple('SUBSTITUTE', 3, 4, [textValue, textValue, textValue, numeric], ([text, search, replacement, occurrence]) => {
  if (!search) return text;
  if (occurrence === undefined) return text.split(search).join(replacement);
  occurrence = Math.trunc(occurrence);
  if (occurrence < 1) return fault('#VALUE!');
  let position = -search.length;
  for (let count = 0; count < occurrence; count += 1) {
    position = text.indexOf(search, position + search.length);
    if (position < 0) return text;
  }
  return text.slice(0, position) + replacement + text.slice(position + search.length);
});
simple('REPLACE', 4, 4, [textValue, numeric, numeric, textValue], ([text, start, remove, replacement]) => {
  start = Math.trunc(start);
  remove = Math.trunc(remove);
  return start < 1 || remove < 0 ? fault('#VALUE!') : text.slice(0, start - 1) + replacement + text.slice(start - 1 + remove);
});
define('CONCAT CONCATENATE TEXTJOIN', 1, 255, (args, name) => {
  const isJoin = name === 'TEXTJOIN';
  if (isJoin && args.length < 3) throw new Error('TEXTJOIN needs a delimiter, an ignore-empty setting, and values.');
  const separator = isJoin ? textValue(args[0]) : '';
  const ignoreEmpty = isJoin ? boolean(args[1]) : false;
  if (isFault(separator)) return separator;
  if (isFault(ignoreEmpty)) return ignoreEmpty;
  const fragments = [];
  for (const { value } of unpack(args.slice(isJoin ? 2 : 0), ignoreEmpty || !isJoin)) {
    const fragment = textValue(value);
    if (isFault(fragment)) return fragment;
    if (fragment || !ignoreEmpty) fragments.push(fragment);
  }
  const result = fragments.join(separator);
  return result.length > 32767 ? fault('#VALUE!') : result;
});
define('AND OR XOR', 1, 255, (args, name) => {
  let total = 0;
  let truthy = 0;
  for (const { value, indirect } of unpack(args, true)) {
    if (indirect && (typeof value === 'string' || value === null)) continue;
    const result = boolean(value);
    if (isFault(result)) return result;
    total += 1;
    truthy += Number(result);
  }
  if (!total) return fault('#VALUE!');
  return name === 'AND' ? truthy === total : name === 'OR' ? truthy > 0 : Boolean(truthy % 2);
});
simple('NOT', 1, 1, [boolean], ([value]) => !value);
define('ISBLANK ISNUMBER ISTEXT ISERROR ISNA ISLOGICAL ISNONTEXT', 1, 1, ([value], name) => {
  value = scalar(value);
  return ({
    ISBLANK: value === null, ISNUMBER: typeof value === 'number', ISTEXT: typeof value === 'string',
    ISERROR: isFault(value), ISNA: value?.error === '#N/A', ISLOGICAL: typeof value === 'boolean', ISNONTEXT: typeof value !== 'string',
  })[name];
});
simple('EXACT', 2, 2, [textValue], ([first, second]) => first === second);

function resultGrid(argument) {
  if (argument instanceof FormulaGrid) return argument;
  throw new Error('This formula argument expects a worksheet cell or range.');
}

function filteredNumbers(results, pairs) {
  const grids = pairs.map(([grid, criterion]) => [resultGrid(grid), criteriaMatcher(criterion)]);
  const primary = grids[0][0];
  if ([...grids.map(([grid]) => grid), ...(results ? [resultGrid(results)] : [])]
    .some(grid => grid.height !== primary.height || grid.width !== primary.width)) {
    throw new Error('Local conditional calculations require criteria ranges and value ranges of the same size.');
  }
  if (primary.height * primary.width > MAX_CALCULATION_CELLS) throw new Error('Narrow the conditional formula ranges for local calculation.');
  let count = 0;
  const numbers = [];
  for (let row = 0; row < primary.height; row += 1) {
    for (let column = 0; column < primary.width; column += 1) {
      if (!grids.every(([grid, predicate]) => predicate(grid.at(row, column)))) continue;
      count += 1;
      if (!results) continue;
      const value = results.at(row, column);
      if (isFault(value)) return value;
      if (typeof value === 'number') numbers.push(value);
    }
  }
  return { count, numbers };
}

define('COUNTIF COUNTIFS SUMIF SUMIFS AVERAGEIF AVERAGEIFS MINIFS MAXIFS', 2, 255, (args, name) => {
  const isCount = name.startsWith('COUNT');
  const multiple = name.endsWith('IFS');
  const resultRange = isCount ? null : multiple ? args[0] : args[2] || args[0];
  const relevant = multiple ? args.slice(isCount ? 0 : 1) : args.slice(0, 2);
  if (relevant.length === 0 || relevant.length % 2 || !multiple && args.length > (isCount ? 2 : 3)) {
    throw new Error(`${name} needs complete range and criterion pairs.`);
  }
  const pairs = [];
  for (let index = 0; index < relevant.length; index += 2) pairs.push([relevant[index], relevant[index + 1]]);
  const answer = filteredNumbers(resultRange, pairs);
  if (isFault(answer)) return answer;
  if (isCount) return answer.count;
  const numbers = answer.numbers;
  if (name.startsWith('AVERAGE')) return average(numbers);
  if (name === 'MINIFS') return numbers.length ? numbers.reduce((a, b) => Math.min(a, b)) : 0;
  if (name === 'MAXIFS') return numbers.length ? numbers.reduce((a, b) => Math.max(a, b)) : 0;
  return finite(add(numbers));
});

define('SUMPRODUCT', 1, 255, args => {
  const grids = args.map(resultGrid);
  const first = grids[0];
  if (grids.some(grid => grid.height !== first.height || grid.width !== first.width)) return fault('#VALUE!');
  if (first.height * first.width > MAX_CALCULATION_CELLS) throw new Error('Narrow the SUMPRODUCT ranges for local calculation.');
  let result = 0;
  for (let row = 0; row < first.height; row += 1) {
    for (let column = 0; column < first.width; column += 1) {
      let product = 1;
      for (const grid of grids) {
        const value = grid.at(row, column);
        if (isFault(value)) return value;
        product *= typeof value === 'number' ? value : 0;
      }
      result += product;
    }
  }
  return finite(result);
});

define('LARGE SMALL RANK RANK.EQ PERCENTILE PERCENTILE.INC QUARTILE QUARTILE.INC', 2, 3, (args, name) => {
  const rank = name.startsWith('RANK');
  if (!rank && args.length !== 2) throw new Error(`${name} takes exactly two arguments.`);
  const values = naturalNumbers([args[rank ? 1 : 0]]);
  if (isFault(values)) return values;
  if (!values.length) return fault('#NUM!');
  const value = numeric(args[rank ? 0 : 1]);
  if (isFault(value)) return value;
  values.sort((a, b) => a - b);
  if (rank) {
    const order = args.length === 3 ? numeric(args[2]) : 0;
    if (isFault(order)) return order;
    const matches = order === 0 ? values.lastIndexOf(value) : values.indexOf(value);
    return matches < 0 ? fault('#N/A') : order === 0 ? values.length - matches : matches + 1;
  }
  if (name === 'LARGE' || name === 'SMALL') {
    const index = Math.trunc(value) - 1;
    if (index < 0 || index >= values.length) return fault('#NUM!');
    return values[name === 'LARGE' ? values.length - 1 - index : index];
  }
  const fraction = name.startsWith('QUARTILE') ? Math.trunc(value) / 4 : value;
  if (fraction < 0 || fraction > 1) return fault('#NUM!');
  const position = (values.length - 1) * fraction;
  const index = Math.floor(position);
  return values[index] + (position === index ? 0 : (values[index + 1] - values[index]) * (position - index));
});

function exactMatch(find, grid, useWildcards = false, reversed = false) {
  const vertical = grid.width === 1;
  if (!vertical && grid.height !== 1) return fault('#N/A');
  const length = vertical ? grid.height : grid.width;
  if (length > MAX_CALCULATION_CELLS) throw new Error('Narrow the lookup range for local calculation.');
  const pattern = useWildcards && typeof find === 'string' && /[*?~]/.test(find) ? fullWildcard(find) : null;
  const predicate = pattern ? value => typeof value === 'string' && pattern.test(value)
    : value => !isFault(value) && compare(value, find) === 0;
  for (let step = 0; step < length; step += 1) {
    const index = reversed ? length - 1 - step : step;
    if (predicate(grid.at(vertical ? index : 0, vertical ? 0 : index))) return index;
  }
  return fault('#N/A');
}

define('MATCH XMATCH XLOOKUP', 2, 6, (args, name) => {
  if (args.length > ({ MATCH: 3, XMATCH: 4, XLOOKUP: 6 })[name] || name === 'XLOOKUP' && args.length < 3) {
    throw new Error(`Check the number of arguments supplied to ${name}.`);
  }
  const find = scalar(args[0]);
  if (isFault(find)) return find;
  const grid = resultGrid(args[1]);
  const mode = numeric(args[name === 'XLOOKUP' ? 4 : 2] ?? (name === 'MATCH' ? 1 : 0));
  const direction = numeric(args[name === 'XLOOKUP' ? 5 : 3] ?? 1);
  if (isFault(mode)) return mode;
  if (isFault(direction)) return direction;
  if (mode !== 0 && !(name !== 'MATCH' && mode === 2) || ![1, -1].includes(direction)) {
    throw new Error(`${name} supports exact or wildcard matches locally. Choose Excel calculation for approximate or binary matching.`);
  }
  const index = exactMatch(find, grid, name === 'MATCH' || mode === 2, direction === -1);
  if (name !== 'XLOOKUP') return isFault(index) ? index : index + 1;
  if (isFault(index)) return args.length > 3 ? scalar(args[3]) : index;
  const output = resultGrid(args[2]);
  if (output.height !== grid.height || output.width !== grid.width) {
    throw new Error('Local XLOOKUP requires a one-dimensional return range with the same shape as the lookup range.');
  }
  return grid.width === 1 ? output.at(index, 0) : output.at(0, index);
});

define('VLOOKUP HLOOKUP', 3, 4, (args, name) => {
  const find = scalar(args[0]);
  const position = numeric(args[2]);
  const approximate = args.length === 4 ? boolean(args[3]) : true;
  if (isFault(find)) return find;
  if (isFault(position)) return position;
  if (isFault(approximate)) return approximate;
  if (approximate) throw new Error(`${name} requires FALSE for exact lookup in local calculation.`);
  const grid = resultGrid(args[1]);
  const vertical = name === 'VLOOKUP';
  const length = vertical ? grid.height : grid.width;
  if (length > MAX_CALCULATION_CELLS) throw new Error('Narrow the lookup range for local calculation.');
  const index = Math.trunc(position) - 1;
  if (index < 0) return fault('#VALUE!');
  const pattern = typeof find === 'string' && /[*?~]/.test(find) ? fullWildcard(find) : null;
  const predicate = pattern ? value => typeof value === 'string' && pattern.test(value)
    : value => !isFault(value) && compare(value, find) === 0;
  for (let cursor = 0; cursor < length; cursor += 1) {
    if (!predicate(grid.at(vertical ? cursor : 0, vertical ? 0 : cursor))) continue;
    return vertical ? grid.at(cursor, index) : grid.at(index, cursor);
  }
  return fault('#N/A');
});

define('INDEX', 2, 3, args => {
  const grid = resultGrid(args[0]);
  const first = numeric(args[1]);
  const second = numeric(args[2] ?? 1);
  if (isFault(first)) return first;
  if (isFault(second)) return second;
  if (!first || !second) throw new Error('Local INDEX can return a single cell. Use Excel calculation for entire rows or columns.');
  return grid.height === 1 && args.length === 2 ? grid.at(0, Math.trunc(first) - 1)
    : grid.at(Math.trunc(first) - 1, Math.trunc(second) - 1);
});
define('ROWS COLUMNS', 1, 1, ([input], name) => {
  const grid = resultGrid(input);
  return name === 'ROWS' ? grid.height : grid.width;
});

function dateParts(value, worksheet) {
  const serial = Math.floor(value);
  if (!worksheet.workbook?.properties?.date1904) {
    if (serial === 0) return { year: 1900, month: 1, day: 0 };
    if (serial === 60) return { year: 1900, month: 2, day: 29 };
  }
  const offset = worksheet.workbook?.properties?.date1904 ? 24107 : serial < 60 ? 25568 : 25569;
  const date = new Date((serial - offset) * 86400000);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

define('DATE YEAR MONTH DAY HOUR MINUTE SECOND DAYS EDATE EOMONTH', 1, 3, (args, name, worksheet) => {
  const count = ({ DATE: 3, DAYS: 2, EDATE: 2, EOMONTH: 2 })[name] || 1;
  if (args.length !== count) throw new Error(`${name} needs ${count} argument${count === 1 ? '' : 's'}.`);
  const values = converted(args, [numeric]);
  if (isFault(values)) return values;
  const [value, step, day] = values.map(Math.trunc);
  if (name === 'DATE') {
    const year = value < 1900 ? value + 1900 : value;
    if (value < 0 || year > 9999) return fault('#NUM!');
    if (year === 1900 && step === 2 && day === 29 && !worksheet.workbook?.properties?.date1904) return 60;
    return finite(dateSerial(new Date(Date.UTC(year, step - 1, day)), worksheet));
  }
  if (name === 'DAYS') return value - step;
  if (values[0] < 0 || value > (worksheet.workbook?.properties?.date1904 ? 2957003 : 2958465)) return fault('#NUM!');
  if (['HOUR', 'MINUTE', 'SECOND'].includes(name)) {
    const seconds = Math.round((values[0] - value) * 86400) % 86400;
    if (name === 'HOUR') return Math.floor(seconds / 3600);
    if (name === 'MINUTE') return Math.floor(seconds / 60) % 60;
    return seconds % 60;
  }
  const parts = dateParts(value, worksheet);
  if (name === 'YEAR') return parts.year;
  if (name === 'MONTH') return parts.month;
  if (name === 'DAY') return parts.day;
  const lastDay = new Date(Date.UTC(parts.year, parts.month + step, 0));
  return finite(dateSerial(name === 'EOMONTH' ? lastDay
    : new Date(Date.UTC(parts.year, parts.month + step - 1, Math.min(parts.day, lastDay.getUTCDate()))), worksheet));
});

const conditionalNames = new Set(['IF', 'IFS', 'IFERROR', 'IFNA', 'SWITCH', 'CHOOSE']);

function conditional(name, args, evaluate) {
  if (name === 'IF') {
    if (args.length < 2 || args.length > 3) throw new Error('IF expects a condition, a true value, and an optional false value.');
    const test = boolean(evaluate(args[0]));
    if (isFault(test)) return test;
    return test ? evaluate(args[1]) : args.length === 3 ? evaluate(args[2]) : false;
  }
  if (name === 'IFERROR' || name === 'IFNA') {
    if (args.length !== 2) throw new Error(`${name} needs a value and a fallback.`);
    const result = scalar(evaluate(args[0]));
    return isFault(result) && (name === 'IFERROR' || result.error === '#N/A') ? evaluate(args[1]) : result;
  }
  if (name === 'CHOOSE') {
    if (args.length < 2) throw new Error('CHOOSE requires an index and at least one option.');
    const index = numeric(evaluate(args[0]));
    if (isFault(index)) return index;
    const choice = Math.trunc(index);
    return choice >= 1 && choice < args.length ? evaluate(args[choice]) : fault('#VALUE!');
  }
  if (name === 'IFS') {
    if (!args.length || args.length % 2) throw new Error('IFS needs complete condition and value pairs.');
    for (let index = 0; index < args.length; index += 2) {
      const test = boolean(evaluate(args[index]));
      if (isFault(test)) return test;
      if (test) return evaluate(args[index + 1]);
    }
    return fault('#N/A');
  }
  if (args.length < 3) throw new Error('SWITCH needs an expression and at least one match and value pair.');
  const value = scalar(evaluate(args[0]));
  if (isFault(value)) return value;
  for (let index = 1; index + 1 < args.length; index += 2) {
    const candidate = scalar(evaluate(args[index]));
    if (isFault(candidate)) return candidate;
    if (compare(candidate, value) === 0) return evaluate(args[index + 1]);
  }
  return args.length % 2 === 0 ? evaluate(args.at(-1)) : fault('#N/A');
}

function createCalculator(pending) {
  const active = new Set();
  const sheetValues = new Map();
  const sheetBounds = new Map();
  const parsed = new Map();
  function tree(formula) {
    if (parsed.has(formula)) return parsed.get(formula);
    const result = parseFormula(formula);
    if (parsed.size >= 4096) parsed.clear();
    parsed.set(formula, result);
    return result;
  }
  function bounds(worksheet) {
    if (!sheetBounds.has(worksheet)) {
      const sizes = { row: worksheet.rowCount, column: worksheet.columnCount };
      for (const target of pending.get(worksheet)?.values() || []) {
        sizes.row = Math.max(sizes.row, target.row);
        sizes.column = Math.max(sizes.column, target.column);
      }
      sheetBounds.set(worksheet, sizes);
    }
    return sheetBounds.get(worksheet);
  }
  function sheetFor(worksheet, name) {
    if (!name) return worksheet;
    return worksheet.workbook?.worksheets.find(candidate => candidate.name.toLowerCase() === name.toLowerCase());
  }
  function valueAt(worksheet, row, column) {
    const key = address(row, column);
    const cached = sheetValues.get(worksheet);
    if (cached?.has(key)) return cached.get(key);
    const target = pending.get(worksheet)?.get(key);
    const cell = typeof worksheet.findRow === 'function' ? worksheet.findRow(row)?.findCell(column) : worksheet.getCell(row, column);
    const formula = target?.formula ?? cell?.formula ?? (isFormula(cell?.value) ? cell.value.formula : undefined);
    if (!formula && isFormula(cell?.value) && cell.value.result === undefined) {
      throw new Error(`${worksheet.name}!${key} has an imported formula without a saved value or readable formula.`);
    }
    if (!formula) return asExcelValue(cell?.value, worksheet);
    const id = JSON.stringify([worksheet.name, key]);
    if (active.has(id)) throw new Error(`Circular reference at ${worksheet.name}!${key}. Use {value} to reuse a target's original value.`);
    if (active.size >= 250) throw new Error('Formula dependencies are nested too deeply for local calculation. Choose Excel calculation for this chain.');
    active.add(id);
    try {
      const result = scalar(calculate(tree(formula.replace(/^=/, '')), worksheet)) ?? 0;
      if (!sheetValues.has(worksheet)) sheetValues.set(worksheet, new Map());
      sheetValues.get(worksheet).set(key, result);
      return result;
    } finally {
      active.delete(id);
    }
  }
  function calculate(node, worksheet, asReference = false) {
    const evaluate = child => calculate(child, worksheet);
    if (node.type === 'literal') return node.value;
    if (node.type === 'operator') return operatorResult(node.operator, evaluate(node.left), node.right ? evaluate(node.right) : undefined);
    if (node.type === 'function') {
      if (conditionalNames.has(node.name)) return conditional(node.name, node.args, evaluate);
      const entry = implementations.get(node.name);
      if (!entry) throw new Error(`${node.name} is not available for local calculation. Use Write Excel formula.`);
      if (node.args.length < entry.minimum || node.args.length > entry.maximum) {
        throw new Error(`Check the number of arguments supplied to ${node.name}.`);
      }
      return entry.run(node.args.map(argument => calculate(argument, worksheet, true)), node.name, worksheet);
    }
    const referenceSheet = sheetFor(worksheet, node.sheetName);
    if (!referenceSheet) return fault('#REF!');
    if (node.type === 'name') {
      const ranges = referenceSheet.workbook?.definedNames?.getRanges(node.name)?.ranges || [];
      if (ranges.length !== 1) {
        throw new Error(`Local calculation expects “${node.name}” to be an existing named range with one area.`);
      }
      const range = tree(ranges[0].replace(/^=/, ''));
      if (range.type !== 'cell' && range.type !== 'range') {
        throw new Error(`The name “${node.name}” is not a fixed worksheet range. Choose Excel calculation.`);
      }
      return calculate(range, referenceSheet, asReference);
    }
    if (node.type === 'cell' && !asReference) return valueAt(referenceSheet, node.row, node.column);
    const area = node.type === 'cell' ? rectangle(node.row, node.column, node.row, node.column) : node.area;
    return new FormulaGrid(area, referenceSheet, valueAt, bounds);
  }
  return valueAt;
}

const sampleWorksheet = { rowCount: 10, columnCount: 10 };
const scopes = [['range', 'One or more A1 ranges'], ['column', 'Column or column span'], ['row', 'Row or row span'], ['destination', 'One destination cell']];
const eligibleModes = [
  ['all', 'All cells in target'], ['populated', 'Cells with text or numbers'],
  ['text', 'Cells with text only'], ['number', 'Cells with numbers only'], ['blank', 'Blank cells only'],
];
const calculationModes = [
  ['excel', 'Write Excel formula'], ['values', 'Calculate locally and write values'],
  ['cached', 'Write formula and local result'],
];

function formulaSource(value) {
  return String(value ?? '').trim().replace(/^=/, '').trim();
}

function validateFormula(p) {
  const issues = [];
  if (p.scope && !scopes.some(([scope]) => scope === p.scope)) issues.push('Select a valid formula target scope.');
  if (p.eligible && !eligibleModes.some(([mode]) => mode === p.eligible)) issues.push('Select a valid formula cell filter.');
  if (p.mode && !calculationModes.some(([mode]) => mode === p.mode)) issues.push('Select a valid formula output mode.');
  if (p.filterLogic && !['all', 'any'].includes(p.filterLogic)) issues.push('Select whether all or any formula filters must match.');
  if (p.filters != null && !Array.isArray(p.filters)) issues.push('Formula filters must be a list of rules.');
  else for (const [index, rule] of (p.filters || []).entries()) {
    if (!rule || !filterKinds.has(rule.kind)) {
      issues.push(`Formula filter ${index + 1} needs a rule type.`);
      continue;
    }
    if (rule.within && !structuralBoundary.has(rule.within)) issues.push(`Formula filter ${index + 1} has an invalid row or column boundary.`);
    if (['cell-greater', 'cell-less'].includes(rule.kind)
      && !(typeof rule.value === 'string' && rule.value.includes('{{'))
      && (String(rule.value ?? '').trim() === '' || typeof rule.value === 'boolean' || !Number.isFinite(Number(rule.value)))) {
      issues.push(`Formula filter ${index + 1} needs a numeric comparison value.`);
    }
    if (['cell-contains', 'cell-equals'].includes(rule.kind) && rule.value == null
      || rule.kind === 'cell-contains' && String(rule.value).length === 0) {
      issues.push(`Enter a comparison value for formula filter ${index + 1}.`);
    }
  }
  if (p.anchor && !String(p.anchor).includes('{{') && !readAddress(String(p.anchor).trim())) {
    issues.push('The formula anchor must be a single Excel cell, such as C2.');
  }
  if (p.headerRow && !String(p.headerRow).includes('{{') && !rowPattern.test(String(p.headerRow))) {
    issues.push('Enter a positive whole number for the formula header row.');
  }
  try {
    if (p.scope !== 'destination' && !['find', 'saved'].includes(p.rangePicker?.mode) && !String(p.target ?? '').includes('{{')) {
      locationAreas(p.scope || 'range', p.target, sampleWorksheet);
    }
  } catch (error) {
    issues.push(error.message);
  }
  try {
    checkFormulaShape(formulaSource(p.formula));
  } catch (error) {
    issues.push(error.message);
  }
  return issues;
}

function applyFormula(ctx, p) {
  const issues = validateFormula(p);
  if (issues.length) throw new Error(issues.join(' '));
  const scope = p.scope || 'range';
  const eligible = p.eligible || 'all';
  const mode = p.mode || 'excel';
  const source = formulaSource(p.formula);
  const dynamicArray = mode !== 'values' && !source.startsWith('@') && (p.arrayMode === 'spill' || usesSpillFunction(source));
  const headerRow = Number(p.headerRow || 1);
  if (headerRow > MAX_ROW) throw new Error('The header row exceeds Excel’s row limit.');
  const worksheets = ctx.sheets ? ctx.sheets(p.book, p.sheet) : [ctx.sheet(p.book, p.sheet)];
  const pending = new Map();
  let count = 0;
  for (const worksheet of worksheets) {
    const inline = ctx.inlineSelection?.(worksheet);
    const areas = inline?.rectangles ?? locationAreas(scope, p.target, worksheet);
    const passesFilters = formulaFilters(worksheet, areas, p, headerRow);
    const targets = targetCells(worksheet, areas, eligible, p.includeFormulaResults === true, passesFilters);
    const corner = inline?.area ?? areas[0];
    const origin = p.anchor ? readAddress(String(p.anchor).trim()) : { row: corner.top, column: corner.left };
    const header = escapedHeaderColumns(worksheet, headerRow);
    if (!targets.size) ctx.warn?.(`No cells in “${worksheet.name}” match the formula scope and content filter.`);
    count += targets.size;
    if (count > MAX_TARGET_CELLS) throw new Error('Formula action exceeds one million target cells across the selected worksheets.');
    for (const target of targets.values()) {
      const cell = target.cell;
      if (cell?.isMerged && cell.master?.address !== target.key) throw new Error(`${worksheet.name}!${target.key} is part of a merged cell. Target its upper-left cell or unmerge it first.`);
      if (cell?.value !== null && cell?.value !== undefined && !p.allowOverwrite) {
        throw new Error(`${worksheet.name}!${target.key} already contains data. Use Blank cells only or enable Replace existing contents.`);
      }
      const anchor = p.relative === false ? target : origin;
      target.formula = renderFormula(source, target, anchor, worksheet, header, mode !== 'values', ctx.vars || {});
    }
    pending.set(worksheet, targets);
  }
  if (mode !== 'excel') {
    const calculate = createCalculator(pending);
    let done = 0;
    for (const [worksheet, cells] of pending) {
      for (const target of cells.values()) {
        try {
          target.result = calculate(worksheet, target.row, target.column);
        } catch (error) {
          throw new Error(`${worksheet.name}!${target.key}: ${error.message}`);
        }
        done += 1;
        if (done % 5000 === 0) ctx.note?.(`Calculated ${done.toLocaleString()} of ${count.toLocaleString()} formula cells`);
      }
    }
  }
  let errorCount = 0;
  for (const [worksheet, cells] of pending) {
    for (const target of cells.values()) {
      const cell = target.cell || worksheet.getCell(target.row, target.column);
      if (isFault(target.result)) errorCount += 1;
      if (mode === 'values') cell.value = target.result;
      else {
        cell.value = {
          formula: target.formula,
          ...(mode === 'cached' && { result: target.result }),
          ...(dynamicArray && { dynamicArray: true }),
        };
      }
    }
    if (mode !== 'values' && worksheet.workbook?.calcProperties) worksheet.workbook.calcProperties.fullCalcOnLoad = true;
  }
  if (errorCount) ctx.warn?.(`${errorCount.toLocaleString()} calculated cells contain Excel error values. Use IFERROR or review the input data if needed.`);
  ctx.record?.(count);
  return `Applied ${mode === 'values' ? 'calculated values' : 'formulas'} to ${count.toLocaleString()} ${count === 1 ? 'cell' : 'cells'}.`;
}

const field = (key, label, type, value, help, options) => ({ key, label, type, default: value, help, options });

export const formulaActions = [{
  id: 'formula.apply', label: 'Apply formula', category: 'Formulas',
  acceptsRangeUnion: true,
  description: 'Apply Excel formulas to selected ranges, or target only cells with text or numbers in a column, row, or range.',
  fields: [
    field('book', 'Workbook alias', 'text', ''),
    field('sheet', 'Worksheet', 'text', '', 'Leave blank for the first sheet. Use * for every sheet.'),
    field('scope', 'Target shape', 'select', 'range', 'Choose how to locate the formula target.', scopes),
    { ...field('target', 'Target address', 'text', 'C2:C10', 'Range: C2:E10 or C2:C10,E2:E10. Column: C, C:E, or C2:C100. Row: 7, 7:10, or B7:K7. Whole rows and columns stop at the used sheet edge.'),
      showWhen: { key: 'scope', values: ['range', 'column', 'row'] } },
    field('eligible', 'Apply to', 'select', 'all', 'Text/number filters use contents present before this action. Numeric zero counts. Blank cells, Booleans and errors do not.', eligibleModes),
    field('filters', 'Additional target filters', 'formulaFilters', [], 'Combine conditions on cells, rows, and columns. Content and structure are checked before any values change.'),
    field('filterLogic', 'Combine additional filters', 'select', 'all', 'The Apply to choice must also match.', [['all', 'Match all filters (AND)'], ['any', 'Match any filter (OR)']]),
    field('includeFormulaResults', 'Include saved text or number results from existing formulas', 'checkbox', false),
    field('formula', 'Excel formula', 'textarea', '=IFERROR(B2/A2,"")', 'Use {value} for the original destination value, {row}, {col}, {cell} for its location, {header:Header Name} for a column on that row, or {{workflow_variable}} for a safely quoted value.'),
    field('relative', 'Adjust relative references as the formula fills', 'checkbox', true),
    field('anchor', 'Formula anchor cell (optional)', 'text', '', 'The formula is written as if entered at this cell. Defaults to the first target area’s upper-left cell, even when that cell is filtered out. Use $ to lock references.'),
    field('headerRow', 'Header row', 'number', 1, 'Used by {header:Header Name}.'),
    field('allowOverwrite', 'Replace existing cell contents', 'checkbox', false, 'Enable when intentionally replacing text or numbers in place.'),
    field('mode', 'Formula output', 'select', 'excel', 'Excel calculates Excel-only syntax on open. Local modes support the functions marked in the formula library.', calculationModes),
    field('arrayMode', 'Array behavior', 'select', 'auto', 'Common spill formulas such as UNIQUE and FILTER are detected automatically. Use a single destination cell and leave space for the results.', [['auto', 'Detect automatically'], ['spill', 'Evaluate as a dynamic array']]),
  ],
  validate: validateFormula,
  run: applyFormula,
}];

const catalogItems = [
  ['SUM', '=SUM(B2:B20)', 'Totals numeric values.'],
  ['SUMIF', '=SUMIF(A2:A20,"Retail",B2:B20)', 'Totals values matching one criterion.'],
  ['SUMIFS', '=SUMIFS(C2:C20,A2:A20,"Retail",B2:B20,">0")', 'Totals values that meet every criterion.'],
  ['SUMPRODUCT', '=SUMPRODUCT(B2:B20,C2:C20)', 'Multiplies corresponding values and totals the products. Local calculation accepts equal-sized ranges.'],
  ['PRODUCT', '=PRODUCT(B2:C2)', 'Multiplies numeric values.'],
  ['ABS', '=ABS(B2)', 'Returns the magnitude of a value.'],
  ['ROUND', '=ROUND(B2,2)', 'Rounds a number to a given number of digits.'],
  ['ROUNDUP', '=ROUNDUP(B2,2)', 'Rounds away from zero.'],
  ['ROUNDDOWN', '=ROUNDDOWN(B2,2)', 'Rounds toward zero.'],
  ['MOD', '=MOD(B2,4)', 'Returns the remainder with the sign of the divisor.'],
  ['POWER', '=POWER(B2,2)', 'Raises a number to a power.'],
  ['SQRT', '=SQRT(B2)', 'Returns the positive square root.'],
  ['INT', '=INT(B2)', 'Rounds down to an integer.'],
  ['TRUNC', '=TRUNC(B2,1)', 'Removes digits past a specified precision.'],
  ['SUBTOTAL', '=SUBTOTAL(109,B2:B20)', 'Totals visible rows and skips nested subtotals.'],
  ['AGGREGATE', '=AGGREGATE(9,6,B2:B20)', 'Summarizes values using a selected function and ignore option.'],
  ['AVERAGE', '=AVERAGE(B2:B20)', 'Returns the mean of numeric values.'],
  ['AVERAGEIF', '=AVERAGEIF(A2:A20,"Retail",B2:B20)', 'Averages values matching one criterion.'],
  ['AVERAGEIFS', '=AVERAGEIFS(C2:C20,A2:A20,"Retail",B2:B20,">0")', 'Averages values meeting all criteria.'],
  ['MEDIAN', '=MEDIAN(B2:B20)', 'Returns the middle numeric value.'],
  ['MIN', '=MIN(B2:B20)', 'Finds the smallest numeric value.'],
  ['MAX', '=MAX(B2:B20)', 'Finds the largest numeric value.'],
  ['MINIFS', '=MINIFS(B2:B20,A2:A20,"Retail")', 'Returns the smallest number matching all criteria.'],
  ['MAXIFS', '=MAXIFS(B2:B20,A2:A20,"Retail")', 'Returns the largest number matching all criteria.'],
  ['COUNT', '=COUNT(B2:B20)', 'Counts numbers.'],
  ['COUNTA', '=COUNTA(B2:B20)', 'Counts nonempty cells.'],
  ['COUNTBLANK', '=COUNTBLANK(B2:B20)', 'Counts blank cells and empty-string results.'],
  ['COUNTIF', '=COUNTIF(B2:B20,">=75%")', 'Counts cells matching one criterion.'],
  ['COUNTIFS', '=COUNTIFS(A2:A20,"Retail",B2:B20,">=75%")', 'Counts records matching all criteria.'],
  ['STDEV', '=STDEV(B2:B20)', 'Calculates sample standard deviation.'],
  ['VAR', '=VAR(B2:B20)', 'Calculates sample variance.'],
  ['PERCENTILE', '=PERCENTILE(B2:B20,0.9)', 'Finds an inclusive percentile.'],
  ['QUARTILE', '=QUARTILE(B2:B20,3)', 'Finds a point at the requested quartile.'],
  ['LARGE', '=LARGE(B2:B20,3)', 'Gets the nth highest value.'],
  ['SMALL', '=SMALL(B2:B20,3)', 'Gets the nth lowest value.'],
  ['RANK', '=RANK(B2,$B$2:$B$20,0)', 'Ranks a value. Ties share the best position.'],
  ['IF', '=IF(B2>=75%,"Met goal","Below goal")', 'Returns one of two values based on a test.'],
  ['IFS', '=IFS(B2>=90%,"Gold",B2>=75%,"Silver",TRUE,"Below goal")', 'Returns the result for the first true condition.'],
  ['AND', '=AND(B2>=75%,C2>=100)', 'Tests whether all conditions are true.'],
  ['OR', '=OR(A2="Retail",A2="Referral")', 'Tests whether any condition is true.'],
  ['NOT', '=NOT(ISBLANK(B2))', 'Reverses a logical value.'],
  ['XOR', '=XOR(B2=1,C2=1)', 'Returns true when an odd number of conditions are true.'],
  ['SWITCH', '=SWITCH(A2,"Retail",0.75,"Referral",0.7,"")', 'Returns the result for the first matching value.'],
  ['IFERROR', '=IFERROR(B2/C2,"")', 'Returns a fallback when an expression has an Excel error.'],
  ['IFNA', '=IFNA(MATCH(A2,$A$3:$A$20,0),"Missing")', 'Handles a missing match.'],
  ['ISBLANK', '=ISBLANK(A2)', 'Tests whether a cell contains no value.'],
  ['ISNUMBER', '=ISNUMBER(B2)', 'Tests whether a value is numeric.'],
  ['ISTEXT', '=ISTEXT(B2)', 'Tests whether a value is text.'],
  ['ISERROR', '=ISERROR(B2/C2)', 'Tests whether a formula returns an error.'],
  ['VLOOKUP', '=VLOOKUP(A2,$E$2:$G$20,3,FALSE)', 'Looks up a value in the first column. Local calculation requires exact matching.'],
  ['HLOOKUP', '=HLOOKUP(A2,$E$1:$K$3,3,FALSE)', 'Looks up a value in the first row. Local calculation requires exact matching.'],
  ['XLOOKUP', '=XLOOKUP(A2,$E$2:$E$20,$F$2:$F$20,"Missing")', 'Looks up a value and returns an aligned result. Local calculation supports exact and wildcard matches.'],
  ['INDEX', '=INDEX($E$2:$G$20,4,2)', 'Returns a single cell at a row and column position.'],
  ['MATCH', '=MATCH(A2,$E$2:$E$20,0)', 'Returns a position in a range. Local calculation requires exact matching.'],
  ['XMATCH', '=XMATCH(A2,$E$2:$E$20)', 'Returns a position in a range. Local calculation supports exact and wildcard matches.'],
  ['LOOKUP', '=LOOKUP(B2,$F$2:$F$6,$G$2:$G$6)', 'Uses a sorted lookup vector.'],
  ['CHOOSE', '=CHOOSE(B2,"First","Second","Third")', 'Selects an item using a numeric index.'],
  ['OFFSET', '=OFFSET(A1,1,2)', 'References a cell or range using row and column offsets.'],
  ['INDIRECT', '=INDIRECT("B"&C2)', 'Converts a text address into a reference.'],
  ['ROWS', '=ROWS(A2:C20)', 'Counts rows in a range.'],
  ['COLUMNS', '=COLUMNS(A2:C20)', 'Counts columns in a range.'],
  ['LEFT', '=LEFT(A2,3)', 'Extracts characters from the start of text.'],
  ['RIGHT', '=RIGHT(A2,4)', 'Extracts characters from the end of text.'],
  ['MID', '=MID(A2,2,5)', 'Extracts characters starting at a chosen position.'],
  ['LEN', '=LEN(A2)', 'Counts characters in text.'],
  ['FIND', '=FIND(",",A2)', 'Finds text with case sensitivity.'],
  ['SEARCH', '=SEARCH("retail",A2)', 'Finds text without case sensitivity.'],
  ['SUBSTITUTE', '=SUBSTITUTE(A2,"-"," ")', 'Replaces matching text.'],
  ['REPLACE', '=REPLACE(A2,1,3,"")', 'Replaces a character span.'],
  ['TRIM', '=TRIM(A2)', 'Trims repeated and outside spaces.'],
  ['CLEAN', '=CLEAN(A2)', 'Removes ASCII control characters.'],
  ['CONCAT', '=CONCAT(A2:C2)', 'Joins values into one text value.'],
  ['CONCATENATE', '=CONCATENATE(A2," ",B2)', 'Joins individual text values.'],
  ['TEXTJOIN', '=TEXTJOIN(", ",TRUE,A2:C2)', 'Joins text with a delimiter and optional blank handling.'],
  ['TEXT', '=TEXT(B2,"0.0%")', 'Formats a numeric value as text.'],
  ['VALUE', '=VALUE("75.5%")', 'Converts decimal or percentage text to a number locally. Excel also supports locale-specific formats.'],
  ['UPPER', '=UPPER(A2)', 'Converts text to uppercase.'],
  ['LOWER', '=LOWER(A2)', 'Converts text to lowercase.'],
  ['PROPER', '=PROPER(A2)', 'Capitalizes the first letter of each word.'],
  ['TEXTBEFORE', '=TEXTBEFORE(A2,",")', 'Gets the text before a delimiter.'],
  ['TEXTAFTER', '=TEXTAFTER(A2,",")', 'Gets the text after a delimiter.'],
  ['TEXTSPLIT', '=TEXTSPLIT(A2,",")', 'Splits text into cells. Requires an Excel version with dynamic arrays.'],
  ['TODAY', '=TODAY()', 'Returns today’s Excel date.'],
  ['NOW', '=NOW()', 'Returns the current date and time.'],
  ['DATE', '=DATE(2026,12,8)', 'Creates an Excel date serial.'],
  ['YEAR', '=YEAR(B2)', 'Extracts the year from an Excel date.'],
  ['MONTH', '=MONTH(B2)', 'Extracts the month from an Excel date.'],
  ['DAY', '=DAY(B2)', 'Extracts the day of the month.'],
  ['DAYS', '=DAYS(C2,B2)', 'Returns the number of days between dates.'],
  ['WEEKDAY', '=WEEKDAY(B2,2)', 'Returns the day of the week number.'],
  ['WEEKNUM', '=WEEKNUM(B2)', 'Returns the week number.'],
  ['ISOWEEKNUM', '=ISOWEEKNUM(B2)', 'Returns the ISO week number.'],
  ['EDATE', '=EDATE(B2,1)', 'Adds a number of months.'],
  ['EOMONTH', '=EOMONTH(B2,0)', 'Returns the last day of a month.'],
  ['DATEDIF', '=DATEDIF(B2,C2,"M")', 'Returns complete days, months or years between dates.'],
  ['NETWORKDAYS', '=NETWORKDAYS(B2,C2)', 'Counts working days.'],
  ['WORKDAY', '=WORKDAY(B2,5)', 'Returns a date a number of business days away.'],
  ['HOUR', '=HOUR(B2)', 'Extracts the hour from an Excel time.'],
  ['MINUTE', '=MINUTE(B2)', 'Extracts the minute from an Excel time.'],
  ['SECOND', '=SECOND(B2)', 'Extracts the second from an Excel time.'],
  ['FILTER', '=FILTER(A2:C20,C2:C20>=75%,"No matches")', 'Returns matching rows in modern Excel.'],
  ['SORT', '=SORT(A2:C20,3,-1)', 'Sorts a dynamic array in modern Excel.'],
  ['SORTBY', '=SORTBY(A2:C20,C2:C20,-1)', 'Sorts an array using another range in modern Excel.'],
  ['UNIQUE', '=UNIQUE(A2:A20)', 'Returns distinct values in modern Excel.'],
  ['SEQUENCE', '=SEQUENCE(10,1)', 'Creates a sequence in modern Excel.'],
  ['LET', '=LET(rate,B2/C2,IFERROR(rate,""))', 'Names intermediate expressions in modern Excel.'],
  ['LAMBDA', '=LAMBDA(x,x*2)(B2)', 'Defines and invokes a local function in modern Excel.'],
  ['MAP', '=MAP(B2:B10,LAMBDA(x,x*2))', 'Applies a function to every array value in modern Excel.'],
  ['REDUCE', '=REDUCE(0,B2:B10,LAMBDA(a,x,a+x))', 'Reduces an array to one value in modern Excel.'],
  ['SCAN', '=SCAN(0,B2:B10,LAMBDA(a,x,a+x))', 'Returns intermediate accumulator values in modern Excel.'],
  ['BYROW', '=BYROW(B2:D10,LAMBDA(r,SUM(r)))', 'Calculates a result for each row in modern Excel.'],
  ['BYCOL', '=BYCOL(B2:D10,LAMBDA(c,SUM(c)))', 'Calculates a result for each column in modern Excel.'],
  ['TAKE', '=TAKE(A2:C20,5)', 'Takes a number of rows or columns in modern Excel.'],
  ['DROP', '=DROP(A2:C20,1)', 'Drops a number of rows or columns in modern Excel.'],
  ['HSTACK', '=HSTACK(A2:B10,D2:E10)', 'Combines arrays side by side in modern Excel.'],
  ['VSTACK', '=VSTACK(A2:B10,D2:E10)', 'Combines arrays vertically in modern Excel.'],
  ['CHOOSECOLS', '=CHOOSECOLS(A2:D20,1,4)', 'Selects array columns in modern Excel.'],
  ['CHOOSEROWS', '=CHOOSEROWS(A2:D20,1,4)', 'Selects array rows in modern Excel.'],
];

export const formulaCatalog = catalogItems.map(([name, example, description]) => ({
  name, example, description, mode: implementations.has(name) || conditionalNames.has(name) ? 'local' : 'excel',
}));
