import { loadXlsx, writeXlsx } from './xlsx-codec.mjs';
import { addressOf, bounds, columnLetter, columnNumber, coord, MAX_COLUMN, MAX_ROW, rangeOf, rowNumber } from './xlsx-address.mjs';
import { recordTable } from './xlsx-tables.mjs';

const valueTypes = { Null: 0, Merge: 1, Number: 2, String: 3, Date: 4, Hyperlink: 5, Formula: 6, SharedString: 7, RichText: 8, Boolean: 9, Error: 10 };

function valueType(value) {
  if (value == null) return valueTypes.Null;
  if (value instanceof Date) return valueTypes.Date;
  if (typeof value === 'number') return valueTypes.Number;
  if (typeof value === 'string') return valueTypes.String;
  if (typeof value === 'boolean') return valueTypes.Boolean;
  if (value.formula !== undefined || value.sharedFormula !== undefined) return valueTypes.Formula;
  if (value.error !== undefined) return valueTypes.Error;
  if (value.hyperlink !== undefined) return valueTypes.Hyperlink;
  if (Array.isArray(value.richText)) return valueTypes.RichText;
  return valueTypes.String;
}

function styleAccessor(klass) {
  for (const key of ['alignment', 'border', 'fill', 'font', 'numFmt', 'protection']) {
    Object.defineProperty(klass.prototype, key, {
      get() { return this.style[key]; },
      set(value) { this.style = { ...this.style, [key]: value }; }
    });
  }
}

class Cell {
  constructor(owner, col) {
    this._owner = owner;
    this.col = col;
    this._value = null;
    this.style = { ...owner.worksheet._columns.get(col)?.style, ...owner.style };
  }

  get row() { return this._owner.number; }
  get address() { return addressOf(this.row, this.col); }
  get master() { return this._master || this; }
  get isMerged() { return Boolean(this._master || this._mergeMaster); }
  get value() { return this._master ? this._master.value : this._value; }
  set value(value) {
    if (this._master) this._master.value = value;
    else this._value = value === undefined ? null : value;
  }
  get type() { return this._master ? valueTypes.Merge : valueType(this.value); }
  get effectiveType() { return this.type === valueTypes.Formula ? valueType(this.result) : valueType(this.value); }
  get formula() { return this.value?.formula; }
  get result() { return this.value?.result; }
  get text() {
    const value = this.formula == null ? this.value : this.result;
    if (value instanceof Date) return value.toISOString();
    if (value?.hyperlink) return String(value.text ?? value.hyperlink);
    if (value?.richText) return value.richText.map(run => run.text).join('');
    if (value?.error) return value.error;
    return value == null ? '' : String(value);
  }
}

styleAccessor(Cell);

class Row {
  constructor(worksheet, number) {
    this.worksheet = worksheet;
    this.number = number;
    this._cells = new Map();
    this._maxCell = 0;
    this.style = {};
    this.hidden = false;
    this.outlineLevel = 0;
  }

  getCell(column) {
    const col = this.worksheet._keys.has(column) ? this.worksheet._keys.get(column).number : columnNumber(column);
    if (!this._cells.has(col)) {
      this._cells.set(col, new Cell(this, col));
      this._maxCell = Math.max(this._maxCell, col);
      this.worksheet._maxColumn = Math.max(this.worksheet._maxColumn, col);
    }
    return this._cells.get(col);
  }

  findCell(column) { return this._cells.get(columnNumber(column)); }
  get cellCount() { return this._maxCell; }
  get actualCellCount() { return [...this._cells.values()].filter(cell => cell.value != null).length; }
  get hasValues() { return [...this._cells.values()].some(cell => cell.value != null); }
  get values() {
    const values = [];
    for (const [column, cell] of this._cells) if (cell.value != null) values[column] = cell.value;
    return values;
  }
  set values(values) {
    if (this._maxCell && this._maxCell === this.worksheet._maxColumn) this.worksheet._columnsDirty = true;
    this._cells.clear();
    this._maxCell = 0;
    if (Array.isArray(values)) {
      const offset = Object.hasOwn(values, 0) ? 1 : 0;
      values.forEach((value, index) => { if (index + offset > 0 && value != null) this.getCell(index + offset).value = value; });
      return;
    }
    for (const [key, value] of Object.entries(values || {})) {
      if (this.worksheet._keys.has(key) && value != null) this.getCell(key).value = value;
    }
  }
  eachCell(options, callback) {
    if (typeof options === 'function') { callback = options; options = {}; }
    if (options?.includeEmpty) {
      const count = this.cellCount;
      for (let column = 1; column <= count; column++) callback(this.getCell(column), column);
      return;
    }
    for (const [column, cell] of sortedEntries(this._cells)) if (options?.includeStyled || cell.value != null) callback(cell, column);
  }
  commit() {}
}

styleAccessor(Row);

class Column {
  constructor(worksheet, number) {
    this.worksheet = worksheet;
    this.number = number;
    this.style = {};
    this.hidden = false;
    this.outlineLevel = 0;
  }
  get letter() { return columnLetter(this.number); }
  get key() { return this._key; }
  set key(value) {
    if (this._key) this.worksheet._keys.delete(this._key);
    this._key = value;
    if (value) this.worksheet._keys.set(value, this);
  }
  get header() { return this._header; }
  set header(header) {
    this._header = header;
    const values = Array.isArray(header) ? header : [header];
    values.forEach((value, index) => { this.worksheet.getCell(index + 1, this.number).value = value; });
  }
  get values() {
    const values = [];
    this.eachCell((cell, index) => { values[index] = cell.value; });
    return values;
  }
  set values(values) {
    this.eachCell(cell => { cell.value = null; });
    const offset = Object.hasOwn(values, 0) ? 1 : 0;
    values.forEach((value, index) => {
      if (index + offset > 0 && value != null) this.worksheet.getCell(index + offset, this.number).value = value;
    });
  }
  eachCell(options, callback) {
    if (typeof options === 'function') { callback = options; options = {}; }
    this.worksheet.eachRow(options, (row, index) => {
      const cell = row.findCell(this.number);
      if (options?.includeEmpty || cell?.value != null) callback(cell || row.getCell(this.number), index);
    });
  }
}

styleAccessor(Column);

function maxNumber(iterable) {
  let value = 0;
  for (const candidate of iterable) if (candidate > value) value = candidate;
  return value;
}

function sortedEntries(map) { return [...map].sort(([a], [b]) => a - b); }

function intersects(a, b) {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

function sheetName(value, workbook, current) {
  const name = String(value ?? '').trim();
  if (!name || name.length > 31 || /[\\/*?:\[\]\x00-\x1f]/.test(name) || name.startsWith("'") || name.endsWith("'")) {
    throw new Error('A worksheet name must contain 1–31 characters and avoid Excel’s reserved punctuation.');
  }
  if (workbook.worksheets.some(sheet => sheet !== current && sheet.name.toLowerCase() === name.toLowerCase())) throw new Error(`Worksheet “${name}” already exists.`);
  return name;
}

class Worksheet {
  constructor(workbook, id, name, options = {}) {
    this.workbook = workbook;
    this.id = id;
    this.name = name;
    this.state = options.state || 'visible';
    this._rows = new Map();
    this._columns = new Map();
    this._maxRow = 0;
    this._maxColumn = 0;
    this._columnsDirty = false;
    this._keys = new Map();
    this._merges = [];
    this._hyperlinks = new Map();
    this.properties = { ...options.properties };
    this.pageSetup = { ...options.pageSetup };
    this.headerFooter = { ...options.headerFooter };
    this.views = options.views || [];
    this.autoFilter = options.autoFilter;
    this.conditionalFormattings = [];
    this.sparklineGroups = [];
    this.tables = [];
    this.dataValidations = { model: {}, add: (range, options) => { this.dataValidations.model[range] = options; } };
  }

  get name() { return this._name; }
  set name(name) { this._name = sheetName(name, this.workbook, this); }
  get rowCount() { return this._maxRow; }
  get actualRowCount() { return [...this._rows.values()].filter(row => row.hasValues).length; }
  get columnCount() {
    if (this._columnsDirty) {
      this._maxColumn = maxNumber(this._columns.keys());
      for (const row of this._rows.values()) this._maxColumn = Math.max(this._maxColumn, row.cellCount);
      this._columnsDirty = false;
    }
    return this._maxColumn;
  }
  get actualColumnCount() {
    const used = new Set();
    this.eachRow(row => row.eachCell((cell, col) => used.add(col)));
    return used.size;
  }
  get lastRow() { return this._rows.get(this.rowCount); }
  get rowBreaks() { return []; }
  get model() { return { merges: this._merges.map(rangeOf) }; }

  getRow(index) {
    const row = rowNumber(index);
    if (!this._rows.has(row)) {
      this._rows.set(row, new Row(this, row));
      this._maxRow = Math.max(this._maxRow, row);
    }
    return this._rows.get(row);
  }

  findRow(index) { return this._rows.get(Number(index)); }
  getRows(start, length) { return Array.from({ length }, (_, index) => this.getRow(start + index)); }

  getColumn(key) {
    if (this._keys.has(key)) return this._keys.get(key);
    const col = columnNumber(key);
    if (!this._columns.has(col)) {
      this._columns.set(col, new Column(this, col));
      this._maxColumn = Math.max(this._maxColumn, col);
    }
    return this._columns.get(col);
  }

  get columns() { return Array.from({ length: this.columnCount }, (_, index) => this.getColumn(index + 1)); }
  set columns(values) {
    this._columns.clear();
    this._keys.clear();
    this._columnsDirty = true;
    values.forEach((value = {}, index) => {
      const column = this.getColumn(index + 1);
      for (const key of ['header', 'key', 'width', 'hidden', 'style', 'outlineLevel']) {
        if (value[key] !== undefined) column[key] = value[key];
      }
    });
  }

  getCell(row, col) {
    if (col == null) ({ row, col } = coord(row));
    return this.getRow(row).getCell(col);
  }

  findCell(row, col) {
    if (col == null) ({ row, col } = coord(row));
    return this.findRow(row)?.findCell(col);
  }

  addRow(values) {
    const next = this.getRow(this.rowCount + 1);
    next.values = values;
    return next;
  }

  addRows(rows) {
    const start = this.rowCount + 1;
    return rows.map((values, index) => {
      const row = this.getRow(start + index);
      row.values = values;
      return row;
    });
  }

  insertRow(index, values) { this.spliceRows(index, 0, values); return this.getRow(index); }
  insertRows(index, values) { this.spliceRows(index, 0, ...values); return this.getRows(index, values.length); }

  eachRow(options, callback) {
    if (typeof options === 'function') { callback = options; options = {}; }
    if (options?.includeEmpty) {
      const count = this.rowCount;
      for (let row = 1; row <= count; row++) callback(this.getRow(row), row);
      return;
    }
    for (const [index, row] of sortedEntries(this._rows)) if (options?.includeStyled || row.hasValues) callback(row, index);
  }

  mergeCells(...args) { this._merge(args, false); }
  mergeCellsWithoutStyle(...args) { this._merge(args, true); }
  _merge(args, keepStyles) {
    let range;
    if (args.length === 4) range = bounds(`${addressOf(args[0], args[1])}:${addressOf(args[2], args[3])}`);
    else range = bounds(args.join(':'));
    if (this._merges.some(item => intersects(item, range))) throw new Error('Merged cells cannot overlap.');
    const master = this.getCell(range.top, range.left);
    master._mergeMaster = true;
    for (let row = range.top; row <= range.bottom; row++) {
      for (let col = range.left; col <= range.right; col++) {
        if (row === range.top && col === range.left) continue;
        const cell = this.getCell(row, col);
        cell._master = master;
        cell._value = null;
        if (!keepStyles) cell.style = master.style;
      }
    }
    this._merges.push(range);
  }

  unMergeCells(...args) {
    const selected = args.length === 4 ? bounds(`${addressOf(args[0], args[1])}:${addressOf(args[2], args[3])}`) : bounds(args.join(':'));
    for (const range of this._merges.filter(item => intersects(item, selected))) {
      for (let row = range.top; row <= range.bottom; row++) {
        for (let col = range.left; col <= range.right; col++) {
          const cell = this.getCell(row, col);
          cell._master = undefined;
          cell._mergeMaster = false;
          cell.style = { ...cell.style };
        }
      }
    }
    this._merges = this._merges.filter(item => !intersects(item, selected));
  }

  spliceRows(start, count, ...insert) {
    start = rowNumber(start);
    count = Math.max(0, Number(count) || 0);
    const delta = insert.length - count;
    this._splices(start, count, delta, 'row', () => {
      this._rows = replacePositions(this._rows, start, count, delta, (row, number) => { row.number = number; });
      this._maxRow = maxNumber(this._rows.keys());
      this._columnsDirty = true;
      insert.forEach((values, index) => { this.getRow(start + index).values = values; });
    });
  }

  spliceColumns(start, count, ...insert) {
    start = columnNumber(start);
    count = Math.max(0, Number(count) || 0);
    const delta = insert.length - count;
    this._splices(start, count, delta, 'column', () => {
      this._columns = replacePositions(this._columns, start, count, delta, (column, number) => { column.number = number; });
      this._keys = new Map([...this._columns.values()].filter(column => column.key).map(column => [column.key, column]));
      for (const row of this._rows.values()) {
        row._cells = replacePositions(row._cells, start, count, delta, (cell, number) => { cell.col = number; });
        row._maxCell = maxNumber(row._cells.keys());
      }
      this._columnsDirty = true;
      insert.forEach((values, index) => { this.getColumn(start + index).values = values; });
    });
  }

  _splices(start, count, delta, axis, modify) {
    const low = axis === 'row' ? 'top' : 'left';
    const high = axis === 'row' ? 'bottom' : 'right';
    const limit = axis === 'row' ? MAX_ROW : MAX_COLUMN;
    const used = axis === 'row' ? this.rowCount : this.columnCount;
    if (Math.max(used + delta, start + count + delta - 1) > limit) throw new Error(`Cannot add ${axis}s beyond Excel’s worksheet limit.`);
    const affected = this._merges.filter(range => range[high] >= start);
    for (const range of affected) this.unMergeCells(rangeOf(range));
    modify();
    for (const range of affected) {
      if (range[low] >= start + count) {
        range[low] += delta;
        range[high] += delta;
        this.mergeCellsWithoutStyle(rangeOf(range));
      } else if (range[low] < start) {
        range[high] = range[high] < start + count ? start - 1 : range[high] + delta;
        if (range[high] >= range[low]) this.mergeCellsWithoutStyle(rangeOf(range));
      }
    }
  }

  async protect(password, options = {}) {
    this.sheetProtection = { ...options, sheet: true };
    if (password) {
      const text = String(password).slice(0, 15);
      let hash = 0;
      for (let i = text.length - 1; i >= 0; i--) hash = ((hash >>> 14) & 1) ^ ((hash << 1) & 0x7fff) ^ text.charCodeAt(i);
      hash = ((hash >>> 14) & 1) ^ ((hash << 1) & 0x7fff) ^ text.length ^ 0xce4b;
      this.sheetProtection.password = hash.toString(16).toUpperCase().padStart(4, '0');
    }
  }

  unprotect() { this.sheetProtection = undefined; }

  addConditionalFormatting(rule) {
    if (typeof rule?.ref !== 'string' || !Array.isArray(rule.rules) || !rule.rules.length) throw new Error('Specify a range and at least one conditional formatting rule.');
    for (const range of rule.ref.split(/\s+/).filter(Boolean)) bounds(range);
    this.conditionalFormattings.push(rule);
  }

  removeConditionalFormatting(filter) {
    const test = typeof filter === 'function' ? filter : typeof filter === 'number' ? (_rule, index) => index === filter : typeof filter === 'string' ? item => item.ref === filter : () => true;
    this.conditionalFormattings = this.conditionalFormattings.filter((item, index) => !test(item, index));
  }

  addTable(config) { return recordTable(this, config); }

  removeTable(name) { this.tables = this.tables.filter(table => table.name.toLowerCase() !== String(name).toLowerCase()); }

  getTable(name) { return this.tables.find(table => table.name.toLowerCase() === String(name).toLowerCase()); }
}

function replacePositions(map, start, count, delta, update) {
  const moved = new Map();
  for (const [number, item] of map) {
    if (number >= start && number < start + count) continue;
    const destination = number < start ? number : number + delta;
    update(item, destination);
    moved.set(destination, item);
  }
  return moved;
}

class DefinedNames {
  constructor() { this.model = []; }
  add(address, name) {
    const key = String(name || '').trim();
    if (!/^[a-z_\\][a-z0-9_.\\]*$/i.test(key) || /^\$?[a-z]{1,3}\$?[1-9]\d*$/i.test(key) || /^[rc]$/i.test(key)) throw new Error(`Invalid Excel name “${name}”.`);
    const current = this.model.find(item => item.name.toLowerCase() === key.toLowerCase() && item.localSheetId == null);
    if (!current) this.model.push({ name: key, ranges: [address] });
    else if (!current.ranges.includes(address)) current.ranges.push(address);
  }
  remove(address, name) {
    const current = this.model.find(item => item.name === name);
    if (current) current.ranges = current.ranges.filter(range => range !== address);
    this.model = this.model.filter(item => item.ranges.length);
  }
  getRanges(name) {
    const target = this.model.find(item => item.name.toLowerCase() === String(name).toLowerCase());
    return { name, ranges: target?.ranges.slice() || [] };
  }
}

export class Workbook {
  constructor() {
    this.worksheets = [];
    this.properties = { date1904: false };
    this.calcProperties = { fullCalcOnLoad: true };
    this.definedNames = new DefinedNames();
    this.compatibilityWarnings = [];
    this._nextSheetId = 1;
    this.created = new Date();
    this.modified = new Date();
    this.xlsx = {
      load: async data => { await loadXlsx(this, data); return this; },
      writeBuffer: () => writeXlsx(this)
    };
  }

  addWorksheet(name, options) {
    const id = this._nextSheetId++;
    const sheet = new Worksheet(this, id, name ?? `Sheet${id}`, options);
    this.worksheets.push(sheet);
    return sheet;
  }
  getWorksheet(which) {
    if (which == null) return this.worksheets[0];
    if (typeof which === 'number') return this.worksheets.find(sheet => sheet.id === which);
    return this.worksheets.find(sheet => sheet.name === which);
  }
  removeWorksheet(which) {
    const sheet = this.getWorksheet(which);
    if (sheet) this.worksheets.splice(this.worksheets.indexOf(sheet), 1);
  }
  eachSheet(callback) { this.worksheets.forEach(sheet => callback(sheet, sheet.id)); }
}

export default { Workbook, ValueType: valueTypes };
