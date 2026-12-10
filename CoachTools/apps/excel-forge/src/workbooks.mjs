import ExcelJS from './xlsx.mjs';
import { shiftFormula } from './formulas.mjs';
import { validateChart } from './xlsx-charts.mjs';
import { atDestination, destinationFields, writeCells } from './destination.mjs';

const MAX_ROWS = 1_048_576;
const MAX_COLUMNS = 16_384;
const MAX_EDIT_CELLS = 2_000_000;
const copy = value => typeof value === 'object' && value !== null ? structuredClone(value) : value;
const clean = value => String(value ?? '').trim();
const textValue = value => value instanceof Date ? value.toISOString() : String(value ?? '');
const normalized = value => clean(value).toLocaleLowerCase();

export function createWorkbook() {
  return new ExcelJS.Workbook();
}

export function parseDelimited(input, delimiter = ',') {
  const rows = [];
  let row = [], field = '', inQuotes = false, closedQuote = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (inQuotes) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
        closedQuote = true;
      } else {
        field += char;
      }
    } else if (char === delimiter || char === '\r' || char === '\n') {
      row.push(field);
      field = '';
      closedQuote = false;
      if (char === delimiter) continue;
      if (char === '\r' && input[i + 1] === '\n') i++;
      rows.push(row);
      row = [];
    } else if (closedQuote) {
      if (char !== ' ' && char !== '\t') throw new Error(`Unexpected character after a quoted field on record ${rows.length + 1}.`);
    } else if (char === '"' && !field) {
      inQuotes = true;
    } else {
      field += char;
    }
  }
  if (inQuotes) throw new Error('The delimited file ends inside a quoted field.');
  if (field || row.length || closedQuote) rows.push([...row, field]);
  return rows;
}

function numericText(value) {
  return /^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value) &&
    value.replace(/[^\d]/g, '').length <= 15 && Number.isFinite(Number(value));
}

export function typedValue(value, mode = 'auto') {
  if (mode === 'text') return String(value ?? '');
  if (value === '' || value === null || value === undefined) return null;
  if (mode === 'number') {
    if (!clean(value) || !Number.isFinite(Number(value))) throw new Error(`“${value}” is not a valid number.`);
    return Number(value);
  }
  if (mode === 'boolean') {
    if (/^(true|false)$/i.test(value)) return /^true$/i.test(value);
    throw new Error('Enter true or false for a Boolean value.');
  }
  if (mode === 'date') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Enter the date as YYYY-MM-DD.');
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(+date) || date.toISOString().slice(0, 10) !== value) throw new Error(`“${value}” is not a valid date.`);
    return date;
  }
  return typeof value === 'string' && numericText(value) ? Number(value) : value;
}

export async function readWorkbook(buffer, filename) {
  const workbook = createWorkbook();
  const extension = /\.([^.]+)$/.exec(String(filename))?.[1]?.toLowerCase();
  if (extension === 'xlsx' || extension === 'xlsm') {
    await workbook.xlsx.load(buffer);
    return workbook;
  }
  if (extension === 'csv' || extension === 'tsv' || extension === 'txt') {
    const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const encoding = data[0] === 255 && data[1] === 254 ? 'utf-16le' :
      data[0] === 254 && data[1] === 255 ? 'utf-16be' : 'utf-8';
    const source = new TextDecoder(encoding, { fatal: true }).decode(data);
    const sheet = workbook.addWorksheet('Data');
    const delimiter = extension === 'tsv' || (extension === 'txt' && source.split(/\r?\n/, 1)[0].includes('\t')) ? '\t' : ',';
    parseDelimited(source, delimiter).forEach((row, r) => {
      if (r >= MAX_ROWS || row.length > MAX_COLUMNS) throw new Error('The file exceeds the Excel worksheet size limit.');
      row.forEach((value, c) => {
        if (value !== '') sheet.getCell(r + 1, c + 1).value = typedValue(value);
      });
    });
    return workbook;
  }
  if (extension === 'xls') throw new Error('Legacy .xls files must be saved as .xlsx or .csv before they can be opened.');
  throw new Error('Choose an XLSX, XLSM, CSV, or TSV workbook.');
}

export function rawValue(cell) {
  const value = cell?.value;
  if (!value || typeof value !== 'object' || value instanceof Date) return value ?? null;
  if ('formula' in value || 'sharedFormula' in value) return value.result ?? null;
  if ('richText' in value) return value.richText.map(part => part.text).join('');
  if ('text' in value) return value.text;
  if ('error' in value) return value.error;
  return value;
}

const populated = cell => cell?.value != null && cell.value !== '';

export function cellText(cell) {
  return textValue(rawValue(cell));
}

export async function writeWorkbook(workbook, { format = 'xlsx', sheet, safeCSV = true } = {}) {
  format = String(format).toLowerCase();
  if (!workbook.worksheets.length) throw new Error('Add a worksheet before exporting a workbook.');
  if (format === 'xlsx') return new Uint8Array(await workbook.xlsx.writeBuffer());
  if (format !== 'csv' && format !== 'tsv') throw new Error(`Output format “${format}” is unavailable.`);
  const outputSheet = sheet && typeof sheet === 'object' ? sheet :
    sheet ? workbook.getWorksheet(sheet) : workbook.worksheets[0];
  if (!outputSheet) throw new Error(`Worksheet “${sheet}” could not be found.`);
  const delimiter = format === 'csv' ? ',' : '\t';
  const quote = text => (text.includes(delimiter) || /["\r\n]/.test(text)) ? `"${text.replaceAll('"', '""')}"` : text;
  const bounds = usedBounds(outputSheet);
  editLimit({ top: 1, left: 1, bottom: bounds.bottom, right: bounds.right }, 20_000_000);
  const lines = [];
  for (let r = 1; r <= bounds.bottom; r++) {
    const fields = [];
    for (let c = 1; c <= bounds.right; c++) {
      const cell = outputSheet.findCell(r, c);
      const raw = rawValue(cell);
      let value = textValue(raw);
      if (safeCSV && typeof raw === 'string' && /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/.test(raw)) value = "'" + value;
      fields.push(quote(value));
    }
    lines.push(fields.join(delimiter));
  }
  return new TextEncoder().encode(lines.length ? '\uFEFF' + lines.join('\r\n') + '\r\n' : '');
}

export function columnNumber(name) {
  return [...name.toUpperCase()].reduce((n, char) => n * 26 + char.charCodeAt(0) - 64, 0);
}

export function columnName(number) {
  let label = '';
  for (; number > 0; number = Math.floor((number - 1) / 26)) label = String.fromCharCode(65 + ((number - 1) % 26)) + label;
  return label;
}

function checkPosition(row, column) {
  if (row < 1 || column < 1 || row > MAX_ROWS || column > MAX_COLUMNS) throw new Error('The position is outside Excel’s worksheet limits.');
}

export function usedBounds(sheet) {
  let top = MAX_ROWS, left = MAX_COLUMNS, bottom = 0, right = 0;
  sheet.eachRow((row, r) => {
    row.eachCell((cell, c) => {
      if (!populated(cell)) return;
      top = Math.min(top, r);
      left = Math.min(left, c);
      bottom = Math.max(bottom, r);
      right = Math.max(right, c);
    });
  });
  return { top: bottom ? top : 1, left: right ? left : 1, bottom, right };
}

export function parseRange(sheet, source, { single = false } = {}) {
  const input = clean(source).toUpperCase().replaceAll('$', '');
  if (input.includes(',')) {
    throw new Error(single ? 'Choose one cell address.' : 'This action needs one rectangular range. Use a rectangle from Find Cell Range or an action that accepts a filtered selection.');
  }
  let bounds;
  if (!input || input === 'USED') bounds = usedBounds(sheet);
  else {
    const rectangle = /^([A-Z]{1,3})([1-9]\d*)(?::([A-Z]{1,3})([1-9]\d*))?$/.exec(input);
    const openEnded = /^([A-Z]{1,3})([1-9]\d*):([A-Z]{1,3})$/.exec(input);
    const columns = /^([A-Z]{1,3}):([A-Z]{1,3})$/.exec(input);
    const rows = /^([1-9]\d*):([1-9]\d*)$/.exec(input);
    if (rectangle) {
      const [, a, b, c = a, d = b] = rectangle;
      const [left, right] = [columnNumber(a), columnNumber(c)].sort((x, y) => x - y);
      const [top, bottom] = [Number(b), Number(d)].sort((x, y) => x - y);
      bounds = { top, left, bottom, right };
    } else if (openEnded) {
      const [, a, b, c] = openEnded;
      const [left, right] = [columnNumber(a), columnNumber(c)].sort((x, y) => x - y);
      bounds = { top: Number(b), left, bottom: usedBounds(sheet).bottom, right };
    } else if (columns) {
      const [left, right] = columns.slice(1).map(columnNumber).sort((x, y) => x - y);
      bounds = { top: 1, left, bottom: usedBounds(sheet).bottom, right };
    } else if (rows) {
      const [top, bottom] = rows.slice(1).map(Number).sort((x, y) => x - y);
      bounds = { top, left: 1, bottom, right: usedBounds(sheet).right };
    } else {
      const areas = sheet.workbook?.definedNames?.getRanges(source)?.ranges ?? [];
      const prefix = `'${sheet.name.replaceAll("'", "''")}'!`;
      const area = areas.length === 1 && (areas[0].startsWith(prefix) || areas[0].startsWith(`${sheet.name}!`)) ? areas[0].split('!').at(-1) : '';
      if (area && area.toUpperCase() !== input) return parseRange(sheet, area, { single });
      throw new Error(`Use an Excel range such as B2:D20, B:B, 2:2, or used. “${source}” could not be resolved.`);
    }
  }
  checkPosition(bounds.top, bounds.left);
  checkPosition(bounds.bottom || 1, bounds.right || 1);
  if (single && (bounds.top !== bounds.bottom || bounds.left !== bounds.right)) throw new Error('Choose one cell address.');
  return bounds;
}

function dimensions(bounds) {
  return [Math.max(0, bounds.bottom - bounds.top + 1), Math.max(0, bounds.right - bounds.left + 1)];
}

function editLimit(bounds, limit = MAX_EDIT_CELLS) {
  const [height, width] = dimensions(bounds);
  if (height * width > limit) throw new Error(`The range contains more than ${limit.toLocaleString()} cells. Use a smaller range.`);
  return height * width;
}

function* cells(sheet, bounds) {
  editLimit(bounds);
  for (let r = bounds.top; r <= bounds.bottom; r++) {
    for (let c = bounds.left; c <= bounds.right; c++) yield [sheet.getCell(r, c), r, c];
  }
}

function selectionAreas(sheet, source, { single = false } = {}) {
  const input = clean(source);
  if (single || !input.includes(',')) return [parseRange(sheet, source, { single })];
  const areas = [];
  let total = 0;
  for (const address of input.split(',')) {
    if (!address.trim()) throw new Error('Enter a cell or range between each comma in the selection.');
    const area = parseRange(sheet, address);
    total += editLimit(area);
    if (total > MAX_EDIT_CELLS) throw new Error(`The selection contains more than ${MAX_EDIT_CELLS.toLocaleString()} cells. Use a smaller selection.`);
    areas.push(area);
  }
  return areas;
}

function actionAreas(ctx, sheet, source, { single = false } = {}) {
  const inline = ctx.inlineSelection?.(sheet);
  if (!inline) return selectionAreas(sheet, source, { single });
  const count = inline.rectangles.reduce((total, area) => total + editLimit(area), 0);
  if (count > MAX_EDIT_CELLS) throw new Error(`The selection contains more than ${MAX_EDIT_CELLS.toLocaleString()} cells. Use a smaller selection.`);
  return inline.rectangles;
}

function* selectedCells(sheet, areas) {
  if (areas.length === 1) {
    yield* cells(sheet, areas[0]);
    return;
  }
  const visited = new Set();
  for (const area of areas) {
    for (let row = area.top; row <= area.bottom; row++) {
      for (let column = area.left; column <= area.right; column++) {
        const key = (row - 1) * MAX_COLUMNS + column;
        if (visited.has(key)) continue;
        visited.add(key);
        yield [sheet.getCell(row, column), row, column];
      }
    }
  }
}

function contained(bounds, row, column) {
  return row >= bounds.top && row <= bounds.bottom && column >= bounds.left && column <= bounds.right;
}

function int(value, label, min = 1, max = MAX_ROWS) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
  return parsed;
}

function finite(value, label) {
  if (clean(value) === '' || !Number.isFinite(Number(value))) throw new Error(`${label} must be a number.`);
  return Number(value);
}

function field(key, label, type = 'text', defaultValue = '', options, help) {
  return { key, label, type, default: defaultValue, ...(options ? { options } : {}), ...(help ? { help } : {}) };
}

const sheetFields = [field('book', 'Workbook alias', 'text', 'input'), field('sheet', 'Worksheet name or position', 'text', '', null, 'Leave blank for the first worksheet. Use * in actions that support all worksheets.')];
const target = field('range', 'Range', 'text', 'used', null, 'Enter an Excel range such as A1:D20, B:B, 4:4, or used. You can also use a saved range such as {{foundRange}}.');
const rowRange = field('range', 'Rows', 'text', '2:2', null, 'Enter 2 or 2:10.');
const colRange = field('range', 'Columns', 'text', 'B:B', null, 'Enter B or B:D.');
const modeField = field('valueType', 'Value type', 'select', 'auto', ['auto', 'text', 'number', 'boolean', 'date']);
const overwriteField = field('overwrite', 'Replace occupied cells', 'checkbox', false);
const yesReplace = field('confirm', 'Allow structural changes', 'checkbox', false);
const fileType = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', tsv: 'text/tab-separated-values' };

function action(id, label, category, description, fields, run) {
  return { id, label, category, description, fields, run };
}

function selectionAction(id, label, category, description, fields, run) {
  return { ...action(id, label, category, description, fields, run), acceptsRangeUnion: true };
}

function forSheets(ctx, params, process) {
  return ctx.sheets(params.book, params.sheet).map(sheet => process(sheet, params));
}

function guardWrite(cell, overwrite) {
  if (cell.isMerged && cell.master && cell.master.address !== cell.address) {
    throw new Error(`Cell ${cell.address} belongs to merged cell ${cell.master.address}.`);
  }
  if (!overwrite && populated(cell)) throw new Error(`Cell ${cell.address} already contains data. Enable replacement or choose another destination.`);
}

function dataCell(cell) {
  return { value: copy(cell.value), style: copy(cell.style ?? {}), ...(cell.note ? { note: copy(cell.note) } : {}) };
}

function restoreCell(cell, content) {
  cell.value = copy(content.value ?? null);
  cell.style = copy(content.style ?? {});
  cell.note = copy(content.note);
}

function formatRange(bounds) {
  return `${columnName(bounds.left)}${bounds.top}:${columnName(bounds.right)}${bounds.bottom}`;
}

function newSheet(workbook, name) {
  return workbook.addWorksheet(validatedTitle(workbook, name));
}

function uniqueSheetName(workbook, name) {
  const base = clean(name).replace(/[\\/:*?\[\]]/g, ' ').replace(/^'+|'+$/g, '').slice(0, 31) || 'Sheet';
  let result = base;
  for (let index = 2; workbook.worksheets.some(sheet => normalized(sheet.name) === normalized(result)); index++) {
    const suffix = ` (${index})`;
    result = base.slice(0, 31 - suffix.length) + suffix;
  }
  return result;
}

function mergedAreas(sheet) {
  return sheet.model?.merges ?? sheet.merges ?? [];
}

function copySheet(source, workbook, name) {
  const destination = newSheet(workbook, name);
  destination.properties = copy(source.properties ?? {});
  destination.views = copy(source.views ?? []);
  destination.autoFilter = copy(source.autoFilter);
  destination.pageSetup = copy(source.pageSetup ?? {});
  destination.headerFooter = copy(source.headerFooter ?? {});
  destination.sheetProtection = copy(source.sheetProtection);
  destination.dataValidations.model = copy(source.dataValidations.model);
  for (const formatting of source.conditionalFormattings) destination.addConditionalFormatting(copy(formatting));
  if (source.sparklineGroups?.length) destination.sparklineGroups = copy(source.sparklineGroups);
  if (source.forgeCharts?.length) destination.forgeCharts = copy(source.forgeCharts);
  for (let c = 1; c <= source.columnCount; c++) {
    const from = source.getColumn(c);
    const to = destination.getColumn(c);
    to.width = from.width;
    to.hidden = from.hidden;
    to.style = copy(from.style ?? {});
  }
  source.eachRow({ includeStyled: true }, (from, r) => {
    const to = destination.getRow(r);
    to.height = from.height;
    to.hidden = from.hidden;
    to.style = copy(from.style ?? {});
    from.eachCell({ includeStyled: true }, (cell, c) => {
      const target = destination.getCell(r, c);
      if (!cell.isMerged || !cell.master || cell.address === cell.master.address) restoreCell(target, dataCell(cell));
      else target.style = copy(cell.style);
    });
  });
  for (const merge of mergedAreas(source)) destination.mergeCellsWithoutStyle(merge);
  return destination;
}

function aliasList(value) {
  return [...new Set((Array.isArray(value) ? value : String(value).split(/[,\n]/)).map(clean).filter(Boolean))];
}

function namedOutput(p, format) {
  const base = clean(p.name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\.(xlsx|csv|tsv)$/i, '').replace(/^[ .]+|[ .]+$/g, '').slice(0, 180);
  return `${base || 'Excel Forge Output'}.${format}`;
}

export async function emitWorkbook(ctx, output, p) {
  const format = p.format || 'xlsx';
  const data = await writeWorkbook(output, { format, sheet: p.sheet, safeCSV: p.safeCSV !== false });
  const byteView = new Uint8Array(data);
  const sheets = format === 'xlsx' ? output.worksheets : [p.sheet ? output.getWorksheet(p.sheet) : output.worksheets[0]];
  if (format !== 'xlsx') {
    let missing = 0;
    sheets[0].eachRow(row => row.eachCell(cell => {
      const value = cell.value;
      if (value && typeof value === 'object' && ('formula' in value || 'sharedFormula' in value) && value.result == null) missing++;
    }));
    if (missing) ctx.warn?.(`${missing.toLocaleString()} formula cells had no cached result and are blank in the delimited output.`);
  }
  ctx.emit({
    name: namedOutput(p, format),
    bytes: byteView,
    type: fileType[format],
    sheets: sheets.length,
    records: sheets.reduce((n, sheet) => n + Math.max(0, usedBounds(sheet).bottom - 1), 0),
  });
}

const worksheetName = field('name', 'New worksheet name', 'text', 'Report');
const alias = field('alias', 'New workbook alias', 'text', 'output');
const bookField = sheetFields[0];
const outputFields = [
  field('format', 'File format', 'select', 'xlsx', ['xlsx', 'csv', 'tsv']),
  field('name', 'Filename', 'text', 'Excel Forge Output', null, 'You may use workflow variables in the filename.'),
  field('safeCSV', 'Protect delimited output from formula injection', 'checkbox', true),
];

const bookActions = [
  action('create-workbook', 'Create workbook', 'Workbooks', 'Create a new workbook with one worksheet.', [alias, field('sheetName', 'Initial worksheet', 'text', 'Data')], (ctx, p) => {
    const book = createWorkbook();
    if (p.sheetName !== '') newSheet(book, p.sheetName || 'Data');
    ctx.addBook(p.alias, book);
  }),
  action('duplicate-workbook', 'Duplicate workbook', 'Workbooks', 'Clone a loaded workbook under a different alias.', [bookField, alias], async (ctx, p) => {
    const source = ctx.book(p.book);
    const buffer = await writeWorkbook(source);
    const result = await readWorkbook(buffer, 'Copy.xlsx');
    source.worksheets.forEach((sheet, index) => {
      if (sheet.forgeCharts?.length) result.worksheets[index].forgeCharts = copy(sheet.forgeCharts);
    });
    ctx.addBook(p.alias, result);
  }),
  action('rename-workbook', 'Rename workbook alias', 'Workbooks', 'Change the alias used by later workflow steps.', [bookField, alias], (ctx, p) => {
    ctx.renameBook(p.book, p.alias);
  }),
  action('combine-workbooks', 'Combine workbooks', 'Workbooks', 'Copy each source worksheet into one new workbook. Duplicate titles receive numeric suffixes.',
    [field('sources', 'Workbook aliases', 'text', 'input, secondary'), alias], (ctx, p) => {
      const sources = aliasList(p.sources).map(key => ctx.book(key));
      if (!sources.length) throw new Error('Enter at least one workbook alias.');
      const result = createWorkbook();
      for (const source of sources) for (const sheet of source.worksheets) copySheet(sheet, result, uniqueSheetName(result, sheet.name));
      ctx.addBook(p.alias, result);
    }),
  action('export-workbook', 'Save the Excel File', 'Output', 'Export workbook results as a downloadable Excel, CSV or TSV file.',
    [...sheetFields, ...outputFields], async (ctx, p) => {
      const book = ctx.book(p.book);
      const selected = clean(p.sheet);
      if (p.format === 'xlsx' || !selected) return emitWorkbook(ctx, book, { ...p, sheet: undefined });
      return emitWorkbook(ctx, book, { ...p, sheet: ctx.sheet(p.book, p.sheet).name });
    }),
  action('export-worksheet', 'Export one worksheet', 'Output', 'Copy one worksheet into its own XLSX, CSV or TSV file.',
    [...sheetFields, ...outputFields], async (ctx, p) => {
      const source = ctx.sheet(p.book, p.sheet);
      const result = createWorkbook();
      copySheet(source, result, source.name);
      await emitWorkbook(ctx, result, { ...p, sheet: source.name });
    }),
  action('export-each-worksheet', 'Export each worksheet separately', 'Output', 'Generate one named file per selected worksheet.',
    [...sheetFields, ...outputFields], async (ctx, p) => {
      for (const source of ctx.sheets(p.book, p.sheet || '*')) {
        const result = createWorkbook();
        copySheet(source, result, source.name);
        await emitWorkbook(ctx, result, { ...p, sheet: source.name, name: `${p.name ? p.name + ' - ' : ''}${source.name}` });
      }
    }),
];

function validatedTitle(workbook, value, current) {
  const title = clean(value);
  if (!title || title.length > 31 || /[\\/:*?\[\]]/.test(title) || title.startsWith("'") || title.endsWith("'")) {
    throw new Error('Worksheet names need 1–31 characters and cannot contain \\ / : * ? [ ] or begin or end with an apostrophe.');
  }
  if (workbook.worksheets.some(sheet => sheet !== current && normalized(sheet.name) === normalized(title))) throw new Error(`Worksheet “${title}” already exists.`);
  return title;
}

function sameHeaders(a, b) {
  return a.length === b.length && a.every((value, index) => normalized(value) === normalized(b[index]));
}

function worksheetVisibility(ctx, p, visibility) {
  const book = ctx.book(p.book);
  const sheets = ctx.sheets(p.book, p.sheet);
  if (visibility !== 'visible' && book.worksheets.every(sheet => sheet.state !== 'visible' || sheets.includes(sheet))) {
    throw new Error('Keep at least one visible worksheet in the workbook.');
  }
  sheets.forEach(sheet => { sheet.state = visibility; });
}

const sheetActions = [
  action('create-worksheet', 'Create worksheet', 'Worksheets', 'Add a blank worksheet to an existing workbook.', [bookField, worksheetName], (ctx, p) => {
    newSheet(ctx.book(p.book), p.name);
  }),
  action('rename-worksheet', 'Rename worksheet', 'Worksheets', 'Change a worksheet title. Formulas with explicit old sheet names may need updating.',
    [...sheetFields, worksheetName], (ctx, p) => {
      const sheet = ctx.sheet(p.book, p.sheet);
      sheet.name = validatedTitle(ctx.book(p.book), p.name, sheet);
      ctx.warn?.('Review formulas and defined names that explicitly reference the previous worksheet title.');
    }),
  action('copy-worksheet', 'Copy worksheet to workbook', 'Worksheets', 'Copy the sheet’s cells, styles, merges, view, and dimensions to another open workbook.',
    [...sheetFields, field('destinationBook', 'Destination workbook alias', 'text', 'output'), worksheetName], (ctx, p) => {
      const source = ctx.sheet(p.book, p.sheet);
      copySheet(source, ctx.book(p.destinationBook), p.name || source.name);
    }),
  action('duplicate-worksheet', 'Duplicate worksheet', 'Worksheets', 'Create a copy of a worksheet in the same workbook.',
    [...sheetFields, worksheetName], (ctx, p) => {
      const book = ctx.book(p.book);
      const source = ctx.sheet(p.book, p.sheet);
      copySheet(source, book, p.name || uniqueSheetName(book, source.name));
    }),
  action('reorder-worksheet', 'Reorder worksheet', 'Worksheets', 'Change the worksheet’s position in the workbook tab bar.',
    [...sheetFields, field('position', 'New tab position', 'number', 1)], (ctx, p) => {
      const workbook = ctx.book(p.book);
      const selected = ctx.sheet(p.book, p.sheet);
      const destination = int(p.position, 'New position', 1, workbook.worksheets.length) - 1;
      const previous = workbook.worksheets.slice();
      workbook.worksheets.splice(workbook.worksheets.indexOf(selected), 1);
      workbook.worksheets.splice(destination, 0, selected);
      for (const item of workbook.definedNames.model) {
        if (item.localSheetId != null) item.localSheetId = workbook.worksheets.indexOf(previous[item.localSheetId]);
      }
    }),
  action('consolidate-worksheets', 'Consolidate matching worksheets', 'Worksheets', 'Stack worksheets with identical headers and preserve source values.',
    [...sheetFields, field('destinationBook', 'Destination workbook alias', 'text', 'output'), worksheetName,
      field('headerRow', 'Header row', 'number', 1), field('trackSource', 'Include source worksheet column', 'checkbox', false)], (ctx, p) => {
      const headerRow = int(p.headerRow, 'Header row');
      const sources = ctx.sheets(p.book, p.sheet || '*');
      if (!sources.length) throw new Error('Select at least one worksheet to consolidate.');
      const info = sources.map(sheet => ({ sheet, ...usedBounds(sheet) }));
      const headersFor = ({ sheet, right }) => Array.from({ length: right }, (_, c) => cellText(sheet.getCell(headerRow, c + 1)));
      const headers = headersFor(info[0]);
      if (!headers.some(Boolean)) throw new Error(`No headers found on row ${headerRow} in “${info[0].sheet.name}”.`);
      for (const source of info.slice(1)) {
        if (!sameHeaders(headers, headersFor(source))) throw new Error(`Headers in “${source.sheet.name}” do not match the first worksheet.`);
      }
      const count = info.reduce((sum, source) => sum + Math.max(0, source.bottom - headerRow), 0);
      checkPosition(count + 1, headers.length + Number(Boolean(p.trackSource)));
      const destination = newSheet(ctx.book(p.destinationBook), p.name);
      destination.getRow(1).values = p.trackSource ? [...headers, 'Source Worksheet'] : headers;
      let rowIndex = 1;
      for (const source of info) {
        source.sheet.eachRow((row, r) => {
          if (r <= headerRow) return;
          rowIndex++;
          row.eachCell((cell, c) => { destination.getCell(rowIndex, c).value = rawValue(cell); });
          if (p.trackSource) destination.getCell(rowIndex, headers.length + 1).value = source.sheet.name;
        });
      }
      ctx.record(rowIndex - 1);
    }),
  action('delete-worksheet', 'Delete worksheet', 'Worksheets', 'Remove one worksheet from the run’s working copy.',
    [...sheetFields, yesReplace], (ctx, p) => {
      if (!p.confirm) throw new Error('Enable structural changes before deleting a worksheet.');
      const book = ctx.book(p.book);
      const sheet = ctx.sheet(p.book, p.sheet);
      if (!book.worksheets.some(other => other !== sheet && other.state === 'visible')) throw new Error('Keep at least one visible worksheet.');
      const index = book.worksheets.indexOf(sheet);
      book.definedNames.model = book.definedNames.model.filter(item => item.localSheetId !== index);
      for (const item of book.definedNames.model) if (item.localSheetId > index) item.localSheetId--;
      book.removeWorksheet(sheet.id);
    }),
  action('hide-worksheet', 'Hide worksheet', 'Worksheets', 'Hide a worksheet while retaining its content.', sheetFields, (ctx, p) => worksheetVisibility(ctx, p, 'hidden')),
  action('show-worksheet', 'Unhide worksheet', 'Worksheets', 'Restore worksheet visibility.', sheetFields, (ctx, p) => worksheetVisibility(ctx, p, 'visible')),
  action('protect-worksheet', 'Protect worksheet', 'Worksheets', 'Lock worksheet editing in Excel, optionally allowing filters and sorting.',
    [...sheetFields, field('password', 'Protection password (optional)'), field('allowFilter', 'Allow filtering', 'checkbox', true),
      field('allowSort', 'Allow sorting', 'checkbox', false)], async (ctx, p) => {
      for (const sheet of ctx.sheets(p.book, p.sheet)) await sheet.protect(p.password || '', { autoFilter: !p.allowFilter, sort: !p.allowSort });
    }),
  action('unprotect-worksheet', 'Unprotect worksheet', 'Worksheets', 'Remove worksheet editing restrictions from the working copy.',
    [...sheetFields, yesReplace], (ctx, p) => {
      if (!p.confirm) throw new Error('Enable structural changes before removing protection.');
      return forSheets(ctx, p, sheet => sheet.unprotect());
    }),
];

function axisBounds(sheet, range, axis) {
  const value = clean(range);
  return parseRange(sheet, /^([A-Z]+|\d+)$/i.test(value) ? `${value}:${value}` : value);
}

function axisRange(sheet, p, axis) {
  const bounds = axisBounds(sheet, p.range, axis);
  return axis === 'row' ? [bounds.top, bounds.bottom] : [bounds.left, bounds.right];
}

function indexForSheet(sheet, fieldValue, headerRow = 1) {
  const value = clean(fieldValue);
  if (/^[1-9]\d*$/.test(value)) return int(value, 'Column position', 1, MAX_COLUMNS);
  if (/^[a-z]{1,3}$/i.test(value) && columnNumber(value) <= MAX_COLUMNS) {
    const named = colByHeader(sheet, value, headerRow, false);
    return named ?? columnNumber(value);
  }
  return colByHeader(sheet, value, headerRow);
}

export function colByHeader(sheet, value, row, required = true, alternatives = true) {
  const headerRow = int(row, 'Header row');
  const names = (alternatives ? String(value).split('|') : [String(value)]).map(normalized).filter(Boolean);
  const matches = [];
  const headers = [];
  sheet.getRow(headerRow).eachCell((cell, c) => {
    const contents = cellText(cell);
    if (contents) headers.push(contents);
    if (names.includes(normalized(contents))) matches.push(c);
  });
  if (matches.length > 1) throw new Error(`Header “${value}” is ambiguous in “${sheet.name}”. Use a column position.`);
  if (matches.length === 0 && required) throw new Error(`Header “${value}” is missing on row ${headerRow} in “${sheet.name}”. Found: ${headers.join(', ') || 'no headers'}.`);
  return matches[0];
}

function firstUnoccupied(positions, start) {
  let found = start;
  while (positions.has(found)) found++;
  return found;
}

function findPosition(sheet, p) {
  const bounds = parseRange(sheet, p.scope || 'used');
  const occupiedRows = new Set(), occupiedColumns = new Set();
  const expected = normalized(p.match);
  const matching = ['match', 'header', 'contains'].includes(p.mode);
  if (matching && !expected) throw new Error('Enter text to find.');
  let first, last, matched;
  let maxRow = bounds.top - 1, maxColumn = bounds.left - 1;
  sheet.eachRow((row, r) => {
    if (r < bounds.top || r > bounds.bottom) return;
    row.eachCell((cell, c) => {
      if (c < bounds.left || c > bounds.right || !populated(cell)) return;
      const raw = rawValue(cell);
      if (p.emptyRule === 'trimmed' && typeof raw === 'string' && !raw.trim()) return;
      if (p.emptyRule === 'result' && (raw === '' || raw === null)) return;
      occupiedRows.add(r);
      occupiedColumns.add(c);
      const position = { r, c };
      first ??= position;
      last = position;
      maxRow = Math.max(maxRow, r);
      maxColumn = Math.max(maxColumn, c);
      if (!matching || matched || (p.mode === 'header' && r !== Number(p.headerRow || 1))) return;
      const value = normalized(cellText(cell));
      if (p.mode === 'contains' ? value.includes(expected) : value === expected) matched = position;
    });
  });
  const startRow = Math.max(bounds.top, Number(p.startRow) || bounds.top);
  const startColumn = Math.max(bounds.left, Number(p.startColumn) || bounds.left);
  const choices = {
    'next-row': { r: Math.max(maxRow + 1, startRow), c: startColumn },
    'next-column': { r: startRow, c: Math.max(maxColumn + 1, startColumn) },
    'first-empty-row': { r: firstUnoccupied(occupiedRows, startRow), c: startColumn },
    'first-empty-column': { r: startRow, c: firstUnoccupied(occupiedColumns, startColumn) },
    'first-used': first,
    'last-used': last,
    match: matched,
    contains: matched,
    header: matched,
  };
  if (!choices[p.mode]) throw new Error(`No cell satisfies “${p.mode}” in “${sheet.name}”.`);
  const r = choices[p.mode].r + int(p.rowOffset || 0, 'Row offset', -MAX_ROWS, MAX_ROWS);
  const c = choices[p.mode].c + int(p.columnOffset || 0, 'Column offset', -MAX_COLUMNS, MAX_COLUMNS);
  checkPosition(r, c);
  return { r, c, address: `${columnName(c)}${r}` };
}

const positionFields = [
  field('mode', 'Position', 'select', 'next-row', [
    ['next-row', 'First row after data'], ['next-column', 'First column after data'], ['first-empty-row', 'First gap in rows'],
    ['first-empty-column', 'First gap in columns'], ['first-used', 'First populated cell'], ['last-used', 'Last populated cell'],
    ['match', 'Cell matching text'], ['contains', 'Cell containing text'], ['header', 'Matching header'],
  ]),
  field('scope', 'Search area', 'text', 'used'), field('match', 'Text or header to find'),
  field('headerRow', 'Header row', 'number', 1),
  field('emptyRule', 'Empty-cell rule', 'select', 'structural', [
    ['structural', 'Only truly empty cells'], ['trimmed', 'Ignore whitespace'], ['result', 'Use formula result and ignore blank results'],
  ]),
  field('startRow', 'Earliest row (optional)', 'number', ''), field('startColumn', 'Earliest column number (optional)', 'number', ''),
  field('rowOffset', 'Row offset', 'number', 0), field('columnOffset', 'Column offset', 'number', 0),
  field('store', 'Save address as variable', 'text', 'position'),
];

const positionActions = [
  action('find-position', 'Find dynamic cell position', 'Cells', 'Save a discovered Excel address, row number, and column number for later steps.',
    [...sheetFields, ...positionFields], (ctx, p) => {
      const found = findPosition(ctx.sheet(p.book, p.sheet), p);
      const name = clean(p.store);
      if (!name) throw new Error('Enter a variable name.');
      ctx.vars[name] = found.address;
      ctx.vars[`${name}Row`] = found.r;
      ctx.vars[`${name}Column`] = found.c;
      ctx.vars[`${name}ColumnLetter`] = columnName(found.c);
    }),
  action('store-cell-value', 'Read cell into variable', 'Cells', 'Store a cell’s value or formula result under a reusable variable.',
    [...sheetFields, field('range', 'Cell', 'text', 'A1'), field('store', 'Variable name', 'text', 'cellValue')], (ctx, p) => {
      const sheet = ctx.sheet(p.book, p.sheet);
      const { top, left } = parseRange(sheet, p.range, { single: true });
      const name = clean(p.store);
      if (!name) throw new Error('Enter a variable name.');
      ctx.vars[name] = rawValue(sheet.getCell(top, left));
    }),
];

const structuralField = field('index', 'Starting position', 'number', 2);
const countField = field('count', 'Count', 'number', 1);

function requireStructure(p, sheet) {
  if (!p.confirm) throw new Error('Enable structural changes before running this step.');
  if (mergedAreas(sheet).length) throw new Error('Unmerge the affected worksheet before moving, inserting, or deleting its rows or columns.');
}

function axisEdit(ctx, p, axis, operation) {
  return forSheets(ctx, p, sheet => {
    requireStructure(p, sheet);
    const row = axis === 'row';
    const limit = row ? MAX_ROWS : MAX_COLUMNS;
    const start = int(p.index, 'Starting position', 1, limit);
    const count = int(p.count, 'Count', 1, limit - start + 1);
    const total = row ? sheet.rowCount : sheet.columnCount;
    if (operation === 'insert' && total >= start && total + count > limit) throw new Error('Insertion would exceed the worksheet size limit.');
    if (operation === 'insert' && count > 10_000) throw new Error('Insert at most 10,000 rows or columns per step.');
    const items = operation === 'insert' ? Array.from({ length: count }, () => []) : [];
    if (row) sheet.spliceRows(start, operation === 'delete' ? count : 0, ...items);
    else sheet.spliceColumns(start, operation === 'delete' ? count : 0, ...items);
    ctx.record(count);
    ctx.warn?.('Review worksheet formulas and ranges after changing row or column positions.');
  });
}

function rowsToDelete(sheet, range) {
  const bounds = axisBounds(sheet, range, 'row');
  const used = usedBounds(sheet);
  const result = [];
  const populatedRows = new Set();
  sheet.eachRow((row, r) => {
    if (r >= bounds.top && r <= bounds.bottom) row.eachCell((cell, c) => {
      if (contained(bounds, r, c) && populated(cell)) populatedRows.add(r);
    });
  });
  for (let row = bounds.top; row <= Math.min(used.bottom, bounds.bottom); row++) {
    if (!populatedRows.has(row)) result.push(row);
  }
  return result;
}

function deleteDescending(sheet, rows) {
  for (let i = rows.length - 1; i >= 0;) {
    const end = rows[i];
    while (i > 0 && rows[i - 1] === rows[i] - 1) i--;
    sheet.spliceRows(rows[i], end - rows[i] + 1);
    i--;
  }
}

function measurePosition(ctx, p, axis, property, value) {
  return forSheets(ctx, p, sheet => {
    const [start, end] = axisRange(sheet, p, axis);
    for (let index = start; index <= end; index++) {
      const item = axis === 'row' ? sheet.getRow(index) : sheet.getColumn(index);
      item[property] = value;
    }
    ctx.record(end - start + 1);
  });
}

const axisActions = ['row', 'column'].flatMap(axis => {
  const row = axis === 'row';
  const category = row ? 'Rows' : 'Columns';
  const selectable = row ? rowRange : colRange;
  return [
    action(`insert-${axis}s`, `Insert ${axis}s`, category, `Insert blank ${axis}s at a selected position.`,
      [...sheetFields, structuralField, countField, yesReplace], (ctx, p) => axisEdit(ctx, p, axis, 'insert')),
    action(`delete-${axis}s`, `Delete ${axis}s`, category, `Delete a chosen block of ${axis}s.`,
      [...sheetFields, structuralField, countField, yesReplace], (ctx, p) => axisEdit(ctx, p, axis, 'delete')),
    action(`hide-${axis}s`, `Hide ${axis}s`, category, `Hide selected ${axis}s in Excel.`, [...sheetFields, selectable],
      (ctx, p) => measurePosition(ctx, p, axis, 'hidden', true)),
    action(`show-${axis}s`, `Unhide ${axis}s`, category, `Restore selected ${axis}s in Excel.`, [...sheetFields, selectable],
      (ctx, p) => measurePosition(ctx, p, axis, 'hidden', false)),
  ];
});

const rowColumnActions = [
  ...axisActions,
  action('delete-empty-rows', 'Delete empty rows', 'Rows', 'Delete rows without data in a selected area. Zero and formulas count as data.',
    [...sheetFields, field('range', 'Check area', 'text', '2:1000'), yesReplace], (ctx, p) => forSheets(ctx, p, sheet => {
      requireStructure(p, sheet);
      const rows = rowsToDelete(sheet, p.range);
      deleteDescending(sheet, rows);
      ctx.record(rows.length);
    })),
  action('promote-header', 'Promote selected row to header', 'Rows', 'Remove preceding title rows so the selected row becomes row 1.',
    [...sheetFields, field('index', 'New header row', 'number', 2), yesReplace], (ctx, p) => forSheets(ctx, p, sheet => {
      requireStructure(p, sheet);
      const row = int(p.index, 'Header row');
      if (!sheet.getRow(row).hasValues && !sheet.getRow(row).values?.some?.(value => value != null)) throw new Error(`Row ${row} contains no headers.`);
      if (row > 1) sheet.spliceRows(1, row - 1);
      ctx.record(row - 1);
    })),
  action('set-row-height', 'Set row heights', 'Rows', 'Apply a point height to a selected row span.',
    [...sheetFields, rowRange, field('height', 'Height in points', 'number', 21)],
    (ctx, p) => measurePosition(ctx, p, 'row', 'height', int(p.height, 'Height', 1, 409))),
  action('set-column-width', 'Set column widths', 'Columns', 'Set a fixed width for selected columns.',
    [...sheetFields, colRange, field('width', 'Width in character units', 'number', 18)],
    (ctx, p) => measurePosition(ctx, p, 'column', 'width', int(p.width, 'Width', 1, 255))),
  action('auto-width', 'Fit column widths to data', 'Columns', 'Size columns to fit their contents up to a configurable maximum.',
    [...sheetFields, target, field('minimum', 'Minimum width', 'number', 10), field('maximum', 'Maximum width', 'number', 55)],
    (ctx, p) => forSheets(ctx, p, sheet => {
      const min = int(p.minimum, 'Minimum width', 1, 255), max = int(p.maximum, 'Maximum width', min, 255);
      const bounds = parseRange(sheet, p.range);
      const lengths = new Map();
      sheet.eachRow((row, r) => {
        if (r < bounds.top || r > bounds.bottom) return;
        row.eachCell((cell, c) => {
          if (!contained(bounds, r, c)) return;
          const lineWidth = cellText(cell).split(/\r?\n/).reduce((longest, line) => Math.max(longest, [...line].length), 0);
          lengths.set(c, Math.max(lengths.get(c) || 0, lineWidth + 2));
        });
      });
      for (let c = bounds.left; c <= bounds.right; c++) sheet.getColumn(c).width = Math.max(min, Math.min(max, lengths.get(c) || min));
      ctx.record(lengths.size);
    })),
  action('rename-header', 'Rename a column header', 'Columns', 'Rename a header by title, aliases, or column position.',
    [...sheetFields, field('column', 'Header or column'), field('headerRow', 'Header row', 'number', 1), field('name', 'New header', 'text', 'New Header')],
    (ctx, p) => forSheets(ctx, p, sheet => {
      const r = int(p.headerRow, 'Header row');
      const c = indexForSheet(sheet, p.column, r);
      if (!clean(p.name)) throw new Error('Enter the new column header.');
      const cell = sheet.getCell(r, c);
      guardWrite(cell, true);
      cell.value = p.name;
    })),
  action('append-column', 'Add column after existing data', 'Columns', 'Add a header after the rightmost data column without replacing existing data.',
    [...sheetFields, field('headerRow', 'Header row', 'number', 1), field('name', 'New header', 'text', 'New Column'),
      field('store', 'Save column address as variable', 'text', 'newColumn')],
    (ctx, p) => forSheets(ctx, p, sheet => {
      const row = int(p.headerRow, 'Header row');
      const col = usedBounds(sheet).right + 1;
      checkPosition(row, col);
      if (!clean(p.name)) throw new Error('Enter the new column header.');
      sheet.getCell(row, col).value = p.name;
      if (clean(p.store)) ctx.vars[p.store] = columnName(col);
    })),
  action('insert-after-header', 'Insert column after matching header', 'Columns', 'Find a header and insert a blank column to its right.',
    [...sheetFields, field('column', 'Header or column'), field('headerRow', 'Header row', 'number', 1),
      field('name', 'New header', 'text', 'New Column'), yesReplace], (ctx, p) => forSheets(ctx, p, sheet => {
      requireStructure(p, sheet);
      const row = int(p.headerRow, 'Header row');
      const col = indexForSheet(sheet, p.column, row) + 1;
      checkPosition(row, col);
      if (sheet.columnCount >= MAX_COLUMNS) throw new Error('Insertion would exceed the Excel column limit.');
      if (!clean(p.name)) throw new Error('Enter the new column header.');
      sheet.spliceColumns(col, 0, []);
      sheet.getCell(row, col).value = p.name;
      ctx.warn?.('Review worksheet formulas and ranges after inserting columns.');
    })),
];

const destinationSelectors = [
  field('destinationBook', 'Destination workbook alias (optional)'),
  { ...field('destinationSheet', 'Destination worksheet (optional)'), showWhen: { key: 'destinationMode', values: ['legacy', 'fixed', 'blank', 'after', 'column', 'after-column', 'wording', 'relative', 'matching'] } },
];
const pasteMode = field('paste', 'Paste mode', 'select', 'all', ['all', 'values', 'formulas', 'formatting']);

function destinationSheet(ctx, p, source) {
  if (!clean(p.destinationBook) && !clean(p.destinationSheet)) return source;
  return ctx.sheet(p.destinationBook || p.book, p.destinationSheet || '');
}

function shiftedData(cell, rowOffset, colOffset, mode) {
  const output = dataCell(cell);
  if (mode === 'values') return { value: copy(rawValue(cell)) };
  if (mode === 'formatting') return { style: output.style };
  if (output.value && typeof output.value === 'object' && ('formula' in output.value || 'sharedFormula' in output.value)) {
    const formula = output.value.formula ?? cell.formula;
    if (!formula) throw new Error(`Resolve shared formula ${cell.address} in Excel before copying it.`);
    output.value = {
      formula: shiftFormula(formula, rowOffset, colOffset),
      ...(output.value.dynamicArray && { dynamicArray: true }),
    };
  } else if (mode === 'formulas') return null;
  return mode === 'formulas' ? { value: output.value } : output;
}

function stageCopy(source, bounds, destination, start, p) {
  editLimit(bounds);
  const result = [];
  let outRow = start.r;
  for (let r = bounds.top; r <= bounds.bottom; r++) {
    if (p.visibleOnly && source.getRow(r).hidden) continue;
    let outCol = start.c;
    for (let c = bounds.left; c <= bounds.right; c++) {
      if (p.visibleOnly && source.getColumn(c).hidden) continue;
      const sourceCell = source.getCell(r, c);
      const row = p.transpose ? start.r + c - bounds.left : outRow;
      const col = p.transpose ? start.c + r - bounds.top : outCol;
      checkPosition(row, col);
      const data = shiftedData(sourceCell, row - r, col - c, p.paste || 'all');
      if (data) {
        const cell = destination.getCell(row, col);
        if (p.protectDestination && (cell.note != null || cell.isMerged)) throw new Error(`Destination cell ${cell.address} is already in use.`);
        if ('value' in data || p.protectDestination) guardWrite(cell, p.overwrite);
        result.push({ data, cell });
      }
      outCol++;
    }
    outRow++;
  }
  return result;
}

function applyPastes(staged) {
  for (const { cell, data } of staged) {
    if ('value' in data) cell.value = data.value;
    if ('style' in data) cell.style = data.style;
    if ('note' in data) cell.note = data.note;
  }
}

function runCopy(ctx, p, { visibleOnly = false, transpose = false, append = false } = {}) {
  const source = ctx.sheet(p.book, p.sheet);
  const bounds = parseRange(source, p.range);
  if (append && p.skipHeader) bounds.top++;
  const [height, width] = dimensions(bounds);
  if (!height || !width) return;
  const paste = (destination, start) => {
    const staged = stageCopy(source, bounds, destination, { r: start.top, c: start.left },
      { ...p, visibleOnly, transpose, overwrite: !append && p.overwrite, protectDestination: append });
    applyPastes(staged);
    ctx.record(staged.length);
  };
  if (append && (!p.destinationMode || p.destinationMode === 'legacy')) {
    const destination = destinationSheet(ctx, p, source);
    return paste(destination, { top: usedBounds(destination).bottom + 1, left: indexForSheet(destination, p.column || 'A') });
  }
  const exactSize = visibleOnly ? {} : { width: transpose ? height : width, height: transpose ? width : height };
  return atDestination(ctx, p, parseRange, { source, ...exactSize }, paste);
}

function cellChanges(ctx, p, change) {
  return forSheets(ctx, p, sheet => {
    const staged = [];
    for (const [cell, r, c] of selectedCells(sheet, actionAreas(ctx, sheet, p.range))) {
      const mutation = change(cell, r, c, sheet);
      if (mutation) staged.push([cell, mutation]);
    }
    staged.forEach(([cell, mutation]) => mutation(cell));
    ctx.record(staged.length);
  });
}

function setValues(ctx, p, single) {
  const value = typedValue(p.value, p.valueType);
  return forSheets(ctx, p, sheet => {
    const destinations = [...selectedCells(sheet, actionAreas(ctx, sheet, p.range, { single }))];
    destinations.forEach(([cell]) => guardWrite(cell, p.overwrite));
    destinations.forEach(([cell]) => { cell.value = copy(value); });
    ctx.record(destinations.length);
  });
}

function singleDestination(ctx, p, write) {
  if (!p.destinationMode || p.destinationMode === 'fixed') {
    return forSheets(ctx, p, sheet => write(sheet, parseRange(sheet, p.range, { single: true })));
  }
  return atDestination(ctx, p, parseRange, {}, write);
}

function fillCells(ctx, p, direction) {
  return forSheets(ctx, p, sheet => {
    const bounds = parseRange(sheet, p.range);
    const staged = [];
    for (const [cell, row, column] of cells(sheet, bounds)) {
      const first = direction === 'down' ? row === bounds.top : column === bounds.left;
      if (first) continue;
      const sourceRow = direction === 'down' ? bounds.top : row;
      const sourceColumn = direction === 'down' ? column : bounds.left;
      const source = sheet.getCell(sourceRow, sourceColumn);
      if (!populated(source)) continue;
      guardWrite(cell, p.overwrite);
      staged.push({ cell, data: shiftedData(source, row - sourceRow, column - sourceColumn, p.paste) });
    }
    applyPastes(staged.filter(item => item.data));
    ctx.record(staged.length);
  });
}

const isBlank = (cell, whitespace) => !populated(cell) || (whitespace && typeof cell.value === 'string' && !cell.value.trim());
const skipHeader = field('hasHeader', 'Keep the first selected row as a header', 'checkbox', false);
const ignoreCase = field('ignoreCase', 'Ignore letter case', 'checkbox', true);
const whitespaceField = field('whitespace', 'Treat whitespace as blank', 'checkbox', true);
const keyColumns = field('columns', 'Key columns', 'text', '', null, 'Use column letters or header names separated by commas. Leave blank to check every selected column.');
const removeScope = field('removeScope', 'When a row is removed', 'select', 'range', [['range', 'Shift records within the selected columns'], ['worksheet', 'Delete the entire worksheet row']]);

function columnsInArea(sheet, bounds, p) {
  const names = Array.isArray(p.columns) ? p.columns : clean(p.columns).split(',').map(clean).filter(Boolean);
  const indexes = names.length ? names.map(name => indexForSheet(sheet, name, bounds.top)) :
    Array.from({ length: dimensions(bounds)[1] }, (_, index) => bounds.left + index);
  if (indexes.some(column => column < bounds.left || column > bounds.right)) throw new Error('Choose key columns inside the selected range.');
  return indexes;
}

function valueKey(value, ignoreLetterCase) {
  if (value == null || value === '') return ['blank'];
  if (value instanceof Date) return ['date', value.valueOf()];
  if (typeof value === 'string' && ignoreLetterCase) return ['string', value.toLocaleLowerCase()];
  return [typeof value, value];
}

function checkMovedCell(cell) {
  if (cell?.isMerged) throw new Error(`Unmerge ${cell.address} before moving cells in this selection.`);
}

function stageLane(sheet, positions, kept) {
  return positions.flatMap(([row, col], index) => {
    const origin = kept[index];
    if (origin && row === origin[0] && col === origin[1]) return [];
    const target = sheet.findCell(row, col);
    const original = origin && sheet.findCell(...origin);
    checkMovedCell(target);
    checkMovedCell(original);
    if (!target && !original) return [];
    return [{ row, col, data: original ? shiftedData(original, row - origin[0], col - origin[1], 'all') :
      { value: null, style: {}, note: undefined } }];
  });
}

function updateLanes(sheet, staged) {
  applyPastes(staged.map(({ row, col, data }) => ({ cell: sheet.getCell(row, col), data })));
}

function rearrangeRows(sheet, bounds, top, kept) {
  const staged = [];
  for (let col = bounds.left; col <= bounds.right; col++) {
    const all = Array.from({ length: bounds.bottom - top + 1 }, (_, index) => [top + index, col]);
    for (const item of stageLane(sheet, all, kept.map(row => [row, col]))) staged.push(item);
  }
  updateLanes(sheet, staged);
}

function sortSelectedData(ctx, p) {
  const sheet = ctx.sheet(p.book, p.sheet);
  const bounds = parseRange(sheet, p.range);
  if (!editLimit(bounds)) return;
  if (!p.sortKeys?.length) throw new Error('Add one or more sort columns.');
  const sortKeys = p.sortKeys.map(({ column, direction }) => ({
    column: indexForSheet(sheet, column, bounds.top),
    direction: direction === 'desc' ? -1 : 1,
  }));
  if (sortKeys.some(key => key.column < bounds.left || key.column > bounds.right)) throw new Error('Choose sort columns inside the selected range.');
  const top = bounds.top + Number(Boolean(p.hasHeader));
  const rows = Array.from({ length: Math.max(0, bounds.bottom - top + 1) }, (_, index) => ({
    number: top + index, values: sortKeys.map(({ column }) => rawValue(sheet.findCell(top + index, column))),
  }));
  const textOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  rows.sort((a, b) => {
    for (const [i, { direction }] of sortKeys.entries()) {
      const left = a.values[i], right = b.values[i];
      const leftBlank = left == null || left === '', rightBlank = right == null || right === '';
      if (leftBlank || rightBlank) {
        if (leftBlank !== rightBlank) return leftBlank ? 1 : -1;
        continue;
      }
      const compare = typeof left === 'number' && typeof right === 'number' ? left - right :
        textOrder.compare(textValue(left), textValue(right));
      if (compare) return compare * direction;
    }
    return 0;
  });
  rearrangeRows(sheet, bounds, top, rows.map(row => row.number));
  ctx.record(rows.length);
}

function ensureStructuralRanges(sheet) {
  if (sheet.tables?.length || sheet.forgePivots?.length || sheet.forgeCharts?.length) {
    throw new Error('Delete within a selected range or remove the worksheet tables, charts, and pivots before deleting entire rows or columns.');
  }
}

function removeSelectedRows(ctx, p, operation) {
  const sheet = ctx.sheet(p.book, p.sheet);
  const bounds = parseRange(sheet, p.range);
  if (!editLimit(bounds)) return;
  const columns = columnsInArea(sheet, bounds, p);
  const top = bounds.top + Number(Boolean(p.hasHeader));
  const removed = [], kept = [];
  const seen = new Set();
  for (let row = top; row <= bounds.bottom; row++) {
    const selected = columns.map(column => sheet.findCell(row, column));
    let remove;
    if (operation === 'blank') {
      remove = p.blankMatch === 'any' ? selected.some(cell => isBlank(cell, p.whitespace)) :
        selected.every(cell => isBlank(cell, p.whitespace));
    } else {
      const key = JSON.stringify(selected.map(cell => valueKey(rawValue(cell), p.ignoreCase)));
      remove = seen.has(key);
      seen.add(key);
    }
    (remove ? removed : kept).push(row);
  }
  if (!removed.length) return;
  if (p.removeScope === 'worksheet') {
    requireStructure(p, sheet);
    ensureStructuralRanges(sheet);
    deleteDescending(sheet, removed);
    ctx.warn?.('Review worksheet formulas and ranges after deleting entire rows.');
  } else rearrangeRows(sheet, bounds, top, kept);
  ctx.record(removed.length);
}

function compactBlankCells(ctx, p) {
  const sheet = ctx.sheet(p.book, p.sheet);
  const bounds = parseRange(sheet, p.range);
  const [height, width] = dimensions(bounds);
  if (!editLimit(bounds)) return;
  const up = p.direction !== 'left';
  const staged = [];
  let removed = 0;
  for (let outer = 0; outer < (up ? width : height); outer++) {
    const positions = Array.from({ length: up ? height : width }, (_, inner) =>
      up ? [bounds.top + inner, bounds.left + outer] : [bounds.top + outer, bounds.left + inner]);
    const kept = positions.filter(position => !isBlank(sheet.findCell(...position), p.whitespace));
    if (!kept.length) continue;
    const last = positions.indexOf(kept.at(-1));
    removed += last + 1 - kept.length;
    for (const item of stageLane(sheet, positions.slice(0, last + 1), kept)) staged.push(item);
  }
  updateLanes(sheet, staged);
  ctx.record(removed);
}

function extractUnique(ctx, p) {
  const sheet = ctx.sheet(p.book, p.sheet);
  const area = parseRange(sheet, p.range);
  const seen = new Map();
  for (const [cell, r] of cells(sheet, area)) {
    if (p.hasHeader && r === area.top) continue;
    const value = rawValue(cell);
    if (p.ignoreBlank && (value == null || value === '' || (typeof value === 'string' && !value.trim()))) continue;
    const key = JSON.stringify(valueKey(value, p.ignoreCase));
    if (!seen.has(key)) seen.set(key, value);
  }
  const values = [...seen.values()];
  if (p.order !== 'source') values.sort((a, b) => {
    if (a == null || b == null) return Number(a == null) - Number(b == null);
    const order = typeof a === 'number' && typeof b === 'number' ? a - b :
      textValue(a).localeCompare(textValue(b), undefined, { numeric: true, sensitivity: p.ignoreCase ? 'base' : 'variant' });
    return p.order === 'desc' ? -order : order;
  });
  const count = values.length;
  if (clean(p.outputHeader)) values.unshift(p.outputHeader);
  if (!values.length) return 'No values matched the selection.';
  const rows = p.outputDirection === 'across' ? [values] : values.map(value => [value]);
  atDestination(ctx, p, parseRange, { source: sheet, height: rows.length, width: rows[0].length }, (destination, start) => {
    writeCells(destination, start, rows, p);
  });
  ctx.record(count);
}

function deleteAxes(ctx, p) {
  const sheet = ctx.sheet(p.book, p.sheet);
  requireStructure(p, sheet);
  ensureStructuralRanges(sheet);
  const rowAxis = p.axis !== 'columns';
  const override = ctx.inlineSelection?.(sheet);
  const areas = override ? override.rectangles : selectionAreas(sheet, p.range);
  const removed = new Set();
  const compare = p.deleteWhen || 'selected';
  const sought = p.ignoreCase ? normalized(p.deleteValue) : clean(p.deleteValue);
  const limit = rowAxis ? sheet.rowCount : sheet.columnCount;
  if (['contains', 'equals'].includes(compare) && !sought) throw new Error('Enter a value to match.');
  const threshold = ['greater', 'less'].includes(compare) ? finite(p.deleteValue, 'Comparison value') : null;
  const matches = cell => {
    if (compare === 'blank') return isBlank(cell, p.whitespace);
    const value = rawValue(cell);
    if (threshold != null) {
      const number = typeof value === 'number' ? value : numericText(clean(value)) ? Number(value) : NaN;
      return compare === 'greater' ? number > threshold : number < threshold;
    }
    const actual = p.ignoreCase ? normalized(value) : clean(value);
    return compare === 'contains' ? actual.includes(sought) : actual === sought;
  };
  for (const area of areas) {
    if (!editLimit(area)) continue;
    const start = rowAxis ? area.top : area.left;
    const end = Math.min(limit, rowAxis ? area.bottom : area.right);
    const crossStart = rowAxis ? area.left : area.top;
    const crossEnd = rowAxis ? area.right : area.bottom;
    for (let index = start; index <= end; index++) {
      if (compare === 'selected') { removed.add(index); continue; }
      for (let cross = crossStart; cross <= crossEnd; cross++) {
        if (!matches(rowAxis ? sheet.findCell(index, cross) : sheet.findCell(cross, index))) continue;
        removed.add(index);
        break;
      }
    }
  }
  const ordered = [...removed].sort((a, b) => a - b);
  if (rowAxis) deleteDescending(sheet, ordered);
  else for (let i = ordered.length - 1; i >= 0;) {
    const end = ordered[i];
    while (i > 0 && ordered[i - 1] === ordered[i] - 1) i--;
    sheet.spliceColumns(ordered[i], end - ordered[i] + 1);
    i--;
  }
  if (ordered.length) ctx.warn?.('Review worksheet formulas and ranges after deleting entire rows or columns.');
  ctx.record(ordered.length);
}

const rangeCleanupActions = [
  action('sort-data', 'Sort Data', 'Transform', 'Sort selected rows in place with multiple ascending or descending keys.',
    [...sheetFields, target, { ...skipHeader, default: true }, {
      key: 'sortKeys', label: 'Sort order', type: 'workflowRows', itemLabel: 'sort column', ordered: true,
      default: [{ column: 'A', direction: 'asc' }],
      rowFields: [field('column', 'Column letter or header'), field('direction', 'Order', 'select', 'asc', [['asc', 'Ascending'], ['desc', 'Descending']])],
    }], sortSelectedData),
  action('remove-duplicates', 'Remove Duplicates', 'Cleaning', 'Keep the first value or record for each combination of selected columns.',
    [...sheetFields, target, keyColumns, skipHeader, ignoreCase, removeScope,
      { ...yesReplace, showWhen: { removeScope: 'worksheet' } }], (ctx, p) => removeSelectedRows(ctx, p, 'duplicates')),
  action('remove-blank-rows', 'Remove Blank Rows', 'Cleaning', 'Remove records when all or any of the selected columns are blank.',
    [...sheetFields, target, keyColumns, skipHeader, whitespaceField,
      field('blankMatch', 'Remove a row when', 'select', 'all', [['all', 'All checked columns are blank'], ['any', 'Any checked column is blank']]),
      removeScope, { ...yesReplace, showWhen: { removeScope: 'worksheet' } }], (ctx, p) => removeSelectedRows(ctx, p, 'blank')),
  action('remove-blank-cells', 'Remove Blank Cells', 'Cleaning', 'Shift nonempty cells up or left inside the selected area.',
    [...sheetFields, target, field('direction', 'Shift cells', 'select', 'up', ['up', 'left']), whitespaceField], compactBlankCells),
  action('extract-unique', 'Extract Unique Values', 'Transform', 'Copy distinct values from a selected range into one destination row or column.',
    [...sheetFields, target, skipHeader, ignoreCase, field('ignoreBlank', 'Ignore blank values', 'checkbox', true),
      field('order', 'Output order', 'select', 'source', [['source', 'First appearance'], ['asc', 'Ascending'], ['desc', 'Descending']]),
      field('outputDirection', 'List values', 'select', 'down', [['down', 'Down a column'], ['across', 'Across a row']]),
      field('outputHeader', 'Optional output header'), ...destinationSelectors,
      ...destinationFields('new'), overwriteField], extractUnique),
  selectionAction('delete-selected-axes', 'Delete Rows or Columns', 'Rows', 'Delete whole worksheet rows or columns chosen by a selection, wording, or a condition.',
    [...sheetFields, target, field('axis', 'Delete', 'select', 'rows', ['rows', 'columns']),
      field('deleteWhen', 'When to delete', 'select', 'selected', [['selected', 'Touches a selected cell'], ['contains', 'Contains wording'], ['equals', 'Equals a value'],
        ['blank', 'Contains a blank cell'], ['greater', 'Contains a number greater than'], ['less', 'Contains a number less than']]),
      { ...field('deleteValue', 'Comparison value'), showWhen: { key: 'deleteWhen', values: ['contains', 'equals', 'greater', 'less'] } },
      { ...ignoreCase, showWhen: { key: 'deleteWhen', values: ['contains', 'equals'] } },
      { ...whitespaceField, showWhen: { deleteWhen: 'blank' } }, yesReplace], deleteAxes),
];

const destinations = [...destinationSelectors, ...destinationFields()];
const copyFields = [...sheetFields, target, ...destinations];
const replaceContents = field('confirm', 'Confirm clearing values and formulas', 'checkbox', false);
const setFields = [field('value', 'Value', 'textarea', ''), modeField, overwriteField];
const cellActions = [
  ...positionActions,
  action('set-cell', 'Set cell value', 'Cells', 'Write text, a number, a date, or a Boolean to one cell.',
    [...sheetFields, ...destinationFields('fixed', { addressKey: 'range' }), ...setFields], (ctx, p) => {
      if (!p.destinationMode || p.destinationMode === 'fixed') return setValues(ctx, p, true);
      const value = typedValue(p.value, p.valueType);
      return singleDestination(ctx, p, (sheet, { top, left }) => {
        const cell = sheet.getCell(top, left);
        guardWrite(cell, p.overwrite);
        cell.value = value;
        ctx.record(1);
      });
    }),
  selectionAction('set-range', 'Fill range with a value', 'Cells', 'Write the same typed value to every cell in the selection.',
    [...sheetFields, target, ...setFields], (ctx, p) => setValues(ctx, p, false)),
  action('paste-delimited', 'Paste a text table', 'Cells', 'Parse CSV or tab-separated text and paste a table.',
    [...sheetFields, ...destinations, field('values', 'Table contents', 'textarea', ''),
      field('separator', 'Separator', 'select', 'tab', ['tab', 'comma', 'semicolon']), modeField, overwriteField],
    (ctx, p) => {
      const rows = parseDelimited(String(p.values ?? ''), { tab: '\t', comma: ',', semicolon: ';' }[p.separator] || '\t');
      const paste = (sheet, { top, left }) => {
      const staged = rows.flatMap((row, i) => row.map((value, j) => {
        checkPosition(top + i, left + j);
        const cell = sheet.getCell(top + i, left + j);
        guardWrite(cell, p.overwrite);
        return [cell, typedValue(value, p.valueType)];
      }));
      staged.forEach(([cell, value]) => { cell.value = value; });
      ctx.record(staged.length);
      };
      if ((!p.destinationMode || p.destinationMode === 'fixed') && !p.destinationBook && !p.destinationSheet) {
        return forSheets(ctx, p, sheet => paste(sheet, parseRange(sheet, p.destination, { single: true })));
      }
      const width = rows.reduce((max, row) => Math.max(max, row.length), 1);
      return atDestination(ctx, p, parseRange, { width, height: rows.length }, paste);
    }),
  action('copy-range', 'Copy and paste range', 'Cells', 'Copy a range between locations, worksheets, or workbooks. Relative formulas shift with their destination.',
    [...copyFields, pasteMode, overwriteField], runCopy),
  action('copy-values', 'Paste values only', 'Cells', 'Paste values and cached formula results without replacing destination styling.',
    [...copyFields, overwriteField], (ctx, p) => runCopy(ctx, { ...p, paste: 'values' })),
  action('copy-formulas', 'Paste formulas only', 'Cells', 'Paste source formulas, adjusting their relative references.',
    [...copyFields, overwriteField], (ctx, p) => runCopy(ctx, { ...p, paste: 'formulas' })),
  action('copy-formatting', 'Paste formatting only', 'Cells', 'Apply the source formatting while preserving destination contents.',
    copyFields, (ctx, p) => runCopy(ctx, { ...p, paste: 'formatting' })),
  action('copy-visible', 'Copy visible cells only', 'Cells', 'Copy cells while skipping hidden source rows and columns.',
    [...copyFields, pasteMode, overwriteField], (ctx, p) => runCopy(ctx, p, { visibleOnly: true })),
  action('transpose-range', 'Transpose range', 'Cells', 'Swap the rows and columns of a copied range, using values and cached results.',
    [...copyFields, overwriteField], (ctx, p) => runCopy(ctx, { ...p, paste: 'values' }, { transpose: true })),
  action('append-range', 'Append Data', 'Rows', 'Paste below the last populated destination row without replacing existing data.',
    [...sheetFields, target, ...destinationSelectors, ...destinationFields('legacy', { legacyLabel: 'Below all existing worksheet data' }),
      { ...field('column', 'Destination column or header', 'text', 'A'), showWhen: { destinationMode: 'legacy' } },
      field('skipHeader', 'Skip first source row', 'checkbox', false), pasteMode],
    (ctx, p) => runCopy(ctx, p, { append: true })),
  selectionAction('clear-contents', 'Clear Contents', 'Cells', 'Remove values and formulas while retaining formatting.',
    [...sheetFields, target, replaceContents], (ctx, p) => {
      if (!p.confirm) throw new Error('Confirm clearing values and formulas before running the step.');
      return cellChanges(ctx, p, cell => {
        if (!populated(cell) || (cell.isMerged && cell.master?.address !== cell.address)) return null;
        return item => { item.value = null; };
      });
    }),
  selectionAction('clear-formatting', 'Clear range formatting', 'Formatting', 'Reset cell formatting while preserving contents.',
    [...sheetFields, target], (ctx, p) => cellChanges(ctx, p, () => item => { item.style = {}; })),
  action('merge-cells', 'Merge range', 'Cells', 'Merge a rectangular range into its top-left cell.',
    [...sheetFields, field('range', 'Range', 'text', 'A1:B1'), field('overwrite', 'Allow discarding values outside the top-left cell', 'checkbox', false)],
    (ctx, p) => forSheets(ctx, p, sheet => {
      const bounds = parseRange(sheet, p.range);
      if (editLimit(bounds) < 2) throw new Error('Select at least two cells to merge.');
      for (const [cell, r, c] of cells(sheet, bounds)) {
        if (r !== bounds.top || c !== bounds.left) guardWrite(cell, p.overwrite);
      }
      sheet.mergeCells(formatRange(bounds));
    })),
  action('unmerge-cells', 'Unmerge range', 'Cells', 'Separate merged cells intersecting the selected range.',
    [...sheetFields, target], (ctx, p) => forSheets(ctx, p, sheet => {
      const bounds = parseRange(sheet, p.range);
      if (editLimit(bounds)) sheet.unMergeCells(formatRange(bounds));
    })),
  action('fill-down', 'Fill down from first row', 'Cells', 'Fill each column using its first row, shifting relative formulas.',
    [...sheetFields, field('range', 'Range', 'text', 'A2:A20'), pasteMode, overwriteField], (ctx, p) => fillCells(ctx, p, 'down')),
  action('fill-right', 'Fill right from first column', 'Cells', 'Fill each row using its first column, shifting relative formulas.',
    [...sheetFields, field('range', 'Range', 'text', 'A2:D2'), pasteMode, overwriteField], (ctx, p) => fillCells(ctx, p, 'right')),
  action('define-name', 'Create Excel named range', 'Cells', 'Create a workbook-level name for a worksheet range.',
    [...sheetFields, target, field('name', 'Defined name', 'text', 'Report_Data')], (ctx, p) => {
      const name = clean(p.name);
      if (!/^[A-Z_\\][A-Z0-9_.\\]*$/i.test(name) || /^[A-Z]{1,3}\d+$/i.test(name) || /^[RC]$/i.test(name)) {
        throw new Error('Enter an Excel name such as Report_Data.');
      }
      const book = ctx.book(p.book);
      const sheet = ctx.sheet(p.book, p.sheet);
      if (book.definedNames.getRanges(name)?.ranges?.length) throw new Error(`The defined name “${name}” already exists.`);
      const bounds = parseRange(sheet, p.range);
      if (!editLimit(bounds)) throw new Error('The range is empty.');
      book.definedNames.add(`'${sheet.name.replaceAll("'", "''")}'!${formatRange(bounds)}`, name);
    }),
  action('find-cells', 'Find matching cells', 'Cells', 'Save addresses and values matching text or a numeric threshold into a list variable.',
    [...sheetFields, target, field('comparison', 'Comparison', 'select', 'contains', ['contains', 'equals', 'greater', 'less']),
      field('value', 'Value to match'), field('store', 'Save matches as variable', 'text', 'matches')],
    (ctx, p) => {
      const sheet = ctx.sheet(p.book, p.sheet);
      const bounds = parseRange(sheet, p.range);
      const expected = normalized(p.value);
      const numeric = p.comparison === 'greater' || p.comparison === 'less';
      const limit = numeric ? finite(p.value, 'Value to match') : null;
      const found = [];
      if (!numeric && !expected) throw new Error('Enter text to match.');
      sheet.eachRow((row, r) => {
        if (r < bounds.top || r > bounds.bottom) return;
        row.eachCell((cell, c) => {
          if (!contained(bounds, r, c) || !populated(cell)) return;
          const value = rawValue(cell);
          const match = numeric ? typeof value === 'number' && (p.comparison === 'greater' ? value > limit : value < limit) :
            p.comparison === 'contains' ? normalized(value).includes(expected) : normalized(value) === expected;
          if (match) found.push({ address: `${columnName(c)}${r}`, value });
        });
      });
      if (!clean(p.store)) throw new Error('Enter a variable name.');
      ctx.vars[p.store] = found;
      ctx.record(found.length);
    }),
  action('add-hyperlink', 'Add an Excel hyperlink', 'Cells', 'Turn a cell into a link to an HTTPS webpage, email address, or workbook location.',
    [...sheetFields, ...destinationFields('fixed', { addressKey: 'range' }), field('url', 'Link destination', 'text', '', null, 'Use https://, http://, mailto:, or a workbook link such as #Report!A1.'),
      field('label', 'Visible link text'), overwriteField], (ctx, p) => singleDestination(ctx, p, (sheet, { top, left }) => {
      const link = clean(p.url);
      if (!/^#.+![A-Z]{1,3}[1-9]\d*$/i.test(link)) {
        let address;
        try { address = new URL(link); } catch { throw new Error('Enter a valid hyperlink destination.'); }
        if (!['https:', 'http:', 'mailto:'].includes(address.protocol)) throw new Error('Use an HTTP, HTTPS, mailto, or workbook hyperlink.');
      }
      const cell = sheet.getCell(top, left);
      guardWrite(cell, p.overwrite);
      cell.value = { text: clean(p.label) || cellText(cell) || link, hyperlink: link };
      ctx.record(1);
    })),
  action('add-cell-note', 'Add an Excel cell note', 'Cells', 'Attach a note without modifying the cell value.',
    [...sheetFields, ...destinationFields('fixed', { addressKey: 'range' }), field('note', 'Note', 'textarea', 'Needs review')], (ctx, p) => singleDestination(ctx, p, (sheet, { top, left }) => {
      if (!clean(p.note)) throw new Error('Enter a note.');
      sheet.getCell(top, left).note = String(p.note);
      ctx.record(1);
    })),
  selectionAction('remove-cell-notes', 'Remove cell notes', 'Cells', 'Clear notes in the selection and retain values and formatting.',
    [...sheetFields, target], (ctx, p) => cellChanges(ctx, p, cell => cell.note ? item => { item.note = undefined; } : null)),
];

const textFields = [...sheetFields, target];
const valueField = field('value', 'Value', 'text', '');
const findField = field('find', 'Search text', 'text', '');
const replaceField = field('replacement', 'Replacement', 'text', '');
const separatorField = field('delimiter', 'Separator', 'text', ',');

function changeValues(ctx, p, transform, accepts = value => typeof value === 'string') {
  return cellChanges(ctx, p, cell => {
    const before = cell.value;
    if (!accepts(before) || (cell.isMerged && cell.master?.address !== cell.address)) return null;
    const after = transform(before);
    if (Object.is(before, after)) return null;
    return item => { item.value = after; };
  });
}

function cleaning(id, label, description, extraFields, transform, accepts) {
  return selectionAction(id, label, 'Cleaning', description, [...textFields, ...extraFields], (ctx, p) => {
    const mapper = transform(p);
    return changeValues(ctx, p, mapper, accepts);
  });
}

const constants = transform => () => transform;
const titleCase = value => value.toLocaleLowerCase().replace(/(^|[^\p{L}\p{M}])\p{L}/gu, start => start.toLocaleUpperCase());
const nameClean = value => {
  const [last, ...first] = value.split(',');
  const switched = first.length ? `${first.join(' ').trim()} ${last.trim()}` : last;
  return titleCase(switched.replace(/\s+/g, ' ').trim());
};
const isFiniteNumber = value => typeof value === 'number' && Number.isFinite(value);

function fillEmpty(ctx, p) {
  if (!p.fillMethod || p.fillMethod === 'value') {
    const replacement = typedValue(p.value, p.valueType);
    return cellChanges(ctx, p, cell => isBlank(cell, p.whitespace) && !cell.isMerged ? target => { target.value = copy(replacement); } : null);
  }
  const formula = clean(p.fillFormula).replace(/^=/, '');
  if (p.fillMethod === 'formula' && !formula) throw new Error('Enter an Excel formula to fill the blank cells.');
  return forSheets(ctx, p, sheet => {
    const areas = actionAreas(ctx, sheet, p.range);
    const first = areas.reduce((result, area) => ({
      top: Math.min(result.top, area.top), left: Math.min(result.left, area.left),
    }), { top: Infinity, left: Infinity });
    const selection = [...selectedCells(sheet, areas)].sort((a, b) => a[2] - b[2] || a[1] - b[1]);
    const staged = [];
    let priorColumn, lastChecked, previous;
    for (const [cell, row, column] of selection) {
      if (p.fillMethod === 'previous') {
        if (column !== priorColumn) { priorColumn = column; lastChecked = 0; previous = null; }
        for (let r = row - 1; r > lastChecked; r--) {
          const above = sheet.findCell(r, column);
          if (isBlank(above, p.whitespace)) continue;
          previous = above;
          break;
        }
        lastChecked = row;
        if (!isBlank(cell, p.whitespace)) { previous = cell; continue; }
        if (previous && !cell.isMerged) {
          const value = rawValue(previous);
          if (value != null) staged.push({ cell, data: { value: copy(value) } });
        }
      } else if (isBlank(cell, p.whitespace) && !cell.isMerged) {
        staged.push({ cell, data: { value: { formula: shiftFormula(formula, row - first.top, column - first.left) } } });
      }
    }
    applyPastes(staged);
    ctx.record(staged.length);
  });
}

function convertType(ctx, p) {
  return cellChanges(ctx, p, (cell, _row, _column, sheet) => {
    const value = cell.value;
    if (!populated(cell) || cell.isMerged || (typeof value === 'object' && !(value instanceof Date))) return null;
    let converted;
    let format;
    try {
      if (p.convertTo === 'percent') {
        const text = clean(value);
        const percentSign = text.endsWith('%');
        converted = finite(percentSign ? text.slice(0, -1) : text, 'Percent value');
        if (percentSign || p.percentInput === 'whole') converted /= 100;
        format = '0.00%';
      } else if (p.convertTo === 'date') {
        const usDate = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(clean(value));
        const dateText = usDate ? `${usDate[3]}-${usDate[1].padStart(2, '0')}-${usDate[2].padStart(2, '0')}` : clean(value);
        converted = value instanceof Date ? value : typeof value === 'number' ?
          new Date(Date.UTC(1899, 11, 30 + (sheet.workbook.properties.date1904 ? 1462 : value < 60 ? 1 : 0)) + value * 86400000) :
          typedValue(dateText, 'date');
        if (!(converted instanceof Date) || !Number.isFinite(converted.valueOf())) throw new Error('Expected a valid date.');
        format = 'yyyy-mm-dd';
      } else if (p.convertTo === 'number') {
        converted = finite(clean(value).replace(/^([+-]?\d{1,3}(?:,\d{3})+)(?=\.|$)/, match => match.replaceAll(',', '')), 'Number');
        format = 'General';
      } else {
        converted = p.convertTo === 'text' ? textValue(value) : typedValue(value, p.convertTo);
        format = p.convertTo === 'text' ? '@' : 'General';
      }
    } catch (error) {
      if (p.invalid === 'clear') return target => { target.value = null; };
      if (p.invalid === 'error') throw new Error(`${cell.address}: ${error.message}`);
      return null;
    }
    return target => {
      target.value = converted;
      target.numFmt = format;
    };
  });
}

const cleaningActions = [
  cleaning('trim-clean-text', 'Trim & Clean Text', 'Trim edges, collapse repeated whitespace, and remove selected unwanted characters.',
    [field('collapse', 'Collapse whitespace and line breaks', 'checkbox', true),
      field('removeControls', 'Remove invisible control characters', 'checkbox', true), field('removeCharacters', 'Additional characters to remove')],
    p => value => {
      let result = value;
      if (p.collapse) result = result.replace(/\s+/gu, ' ');
      if (p.removeControls) result = result.replace(/[\p{Cc}\p{Cf}]/gu, '');
      if (p.removeCharacters) {
        const unwanted = new Set(p.removeCharacters);
        result = [...result].filter(char => !unwanted.has(char)).join('');
      }
      return result.trim();
    }),
  cleaning('change-capitalization', 'Change Capitalization', 'Change selected text to uppercase, lowercase, or proper case.',
    [field('letterCase', 'Capitalization', 'select', 'proper', ['proper', 'upper', 'lower'])],
    p => p.letterCase === 'upper' ? value => value.toLocaleUpperCase() : p.letterCase === 'lower' ? value => value.toLocaleLowerCase() : titleCase),
  selectionAction('convert-data-type', 'Convert Data Type', 'Transform', 'Convert selected cells to numbers, dates, percentages, text, or TRUE/FALSE.',
    [...textFields, field('convertTo', 'Convert to', 'select', 'number', ['number', 'date', 'percent', 'text', 'boolean']),
      { ...field('percentInput', 'Numbers without a % sign', 'select', 'whole', [['whole', '75 means 75%'], ['decimal', '0.75 means 75%']]), showWhen: { convertTo: 'percent' } },
      field('invalid', 'When a value cannot be converted', 'select', 'keep', [['keep', 'Keep original value'], ['clear', 'Clear cell'], ['error', 'Stop with an error']])], convertType),
  cleaning('find-replace', 'Find & Replace', 'Replace exact values or partial matches in text and numeric cells.',
    [findField, replaceField, field('exact', 'Require entire cell match', 'checkbox', false), ignoreCase, modeField], p => {
      const search = String(p.find ?? '');
      if (!search) throw new Error('Enter a value to find.');
      const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), p.ignoreCase ? 'gi' : 'g');
      return value => {
        const original = String(value);
        const found = p.exact ? (p.ignoreCase ? original.toLocaleLowerCase() === search.toLocaleLowerCase() : original === search) :
          original.search(pattern) !== -1;
        if (!found) return value;
        const replacement = String(p.replacement ?? '');
        const result = p.exact ? replacement : original.replace(pattern, () => replacement);
        return typedValue(result, p.valueType);
      };
    }, value => typeof value === 'string' || isFiniteNumber(value)),
  cleaning('extract-text', 'Extract Text', 'Keep text before, after, or between literal delimiters.',
    [field('extractMode', 'Keep text', 'select', 'before', ['before', 'after', 'between']),
      separatorField, { ...field('endDelimiter', 'Closing delimiter'), showWhen: { extractMode: 'between' } },
      field('missingDelimiter', 'When a delimiter is missing', 'select', 'keep', [['keep', 'Keep original'], ['blank', 'Clear cell']])], p => {
      if (!p.delimiter || (p.extractMode === 'between' && !p.endDelimiter)) throw new Error('Enter the required delimiters.');
      const missing = value => p.missingDelimiter === 'blank' ? null : value;
      return value => {
        const start = value.indexOf(p.delimiter);
        if (start < 0) return missing(value);
        if (p.extractMode === 'before') return value.slice(0, start);
        const after = start + p.delimiter.length;
        if (p.extractMode === 'after') return value.slice(after);
        const end = value.indexOf(p.endDelimiter, after);
        return end < 0 ? missing(value) : value.slice(after, end);
      };
    }),
  cleaning('trim-text', 'Trim surrounding spaces', 'Remove leading and trailing whitespace from text cells.', [], constants(value => value.trim())),
  cleaning('normalize-spaces', 'Collapse repeated spaces', 'Replace sequences of whitespace with one space and trim each result.',
    [], constants(value => value.replace(/\s+/gu, ' ').trim())),
  cleaning('uppercase', 'Convert text to uppercase', 'Convert text in a selected range to uppercase.', [], constants(value => value.toLocaleUpperCase())),
  cleaning('lowercase', 'Convert text to lowercase', 'Convert text in a selected range to lowercase.', [], constants(value => value.toLocaleLowerCase())),
  cleaning('title-case', 'Convert text to title case', 'Capitalize each word in selected text.', [], constants(titleCase)),
  cleaning('strip-punctuation', 'Remove punctuation', 'Remove Unicode punctuation from text.', [], constants(value => value.replace(/\p{P}/gu, ''))),
  cleaning('strip-control-characters', 'Remove control characters', 'Remove text control characters while preserving ordinary spaces.',
    [], constants(value => value.replace(/[\p{Cc}\p{Cf}]/gu, ''))),
  cleaning('standardize-names', 'Standardize employee names', 'Trim and title-case names and convert Last, First to First Last.',
    [], constants(nameClean)),
  cleaning('standardize-email', 'Standardize email addresses', 'Trim email fields and normalize their case.',
    [], constants(value => value.trim().toLocaleLowerCase())),
  cleaning('standardize-phone', 'Standardize US phone numbers', 'Format valid 10-digit or leading-1 phone numbers as (555) 555-5555.',
    [], constants(value => {
      const digits = value.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
      return digits.length === 10 ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` : value;
    })),
  cleaning('replace-text', 'Replace text', 'Replace a literal string in selected text cells.',
    [findField, replaceField, field('exact', 'Require entire cell match', 'checkbox', false)], p => {
      if (!p.find) throw new Error('Enter text to find.');
      return value => p.exact ? (value === p.find ? p.replacement : value) : value.replaceAll(String(p.find), () => p.replacement);
    }),
  cleaning('extract-before', 'Extract text before separator', 'Keep the part of each text cell before the first separator.',
    [separatorField], p => {
      if (!p.delimiter) throw new Error('Enter a separator.');
      return value => value.includes(p.delimiter) ? value.split(p.delimiter)[0] : value;
    }),
  cleaning('extract-after', 'Extract text after separator', 'Keep the part of each text cell after the first separator.',
    [separatorField], p => {
      if (!p.delimiter) throw new Error('Enter a separator.');
      return value => value.includes(p.delimiter) ? value.slice(value.indexOf(p.delimiter) + p.delimiter.length) : value;
    }),
  cleaning('text-to-number', 'Convert numeric text', 'Convert valid numeric strings. Blank and invalid text remain distinguishable.',
    [field('groupSeparator', 'Remove comma thousands separators', 'checkbox', false), field('leadingZeros', 'Convert zero-padded text', 'checkbox', false)], p => value => {
      let source = value.trim();
      if (p.groupSeparator && /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(source)) source = source.replaceAll(',', '');
      if (p.leadingZeros) source = source.replace(/^([+-]?)0+(?=\d)/, '$1');
      return numericText(source) ? Number(source) : value;
    }),
  cleaning('number-to-text', 'Convert numbers to text', 'Convert number cells to their string values.',
    [], constants(String), isFiniteNumber),
  selectionAction('fill-blanks', 'Fill Empty Cells', 'Cleaning', 'Fill blanks with a typed value, a relative Excel formula, or the last value above.',
    [...textFields, field('fillMethod', 'Fill with', 'select', 'value', [['value', 'Fixed value'], ['formula', 'Excel formula'], ['previous', 'Last populated value above']]),
      { ...valueField, showWhen: { fillMethod: 'value' } }, { ...modeField, showWhen: { fillMethod: 'value' } },
      { ...field('fillFormula', 'Formula at the first cell', 'text', '=A1'), raw: true, showWhen: { fillMethod: 'formula' } },
      field('whitespace', 'Treat whitespace as empty', 'checkbox', false)], fillEmpty),
  cleaning('add-number', 'Add or subtract an amount', 'Offset each numeric cell by a positive or negative amount.',
    [field('amount', 'Amount', 'number', 0)], p => {
      const amount = finite(p.amount, 'Amount');
      return value => {
        const result = value + amount;
        if (!Number.isFinite(result)) throw new Error('The result is outside the supported numeric range.');
        return result;
      };
    }, isFiniteNumber),
  cleaning('change-numbers-percent', 'Apply a percentage change', 'Increase or decrease existing numeric values by a percentage.',
    [field('amount', 'Percentage (10 means 10%)', 'number', 10)], p => {
      const multiplier = 1 + finite(p.amount, 'Percentage') / 100;
      return value => {
        const result = value * multiplier;
        if (!Number.isFinite(result)) throw new Error('The result is outside the supported numeric range.');
        return result;
      };
    }, isFiniteNumber),
  cleaning('round-numbers', 'Round numeric values', 'Round existing numeric values to a chosen decimal precision.',
    [field('digits', 'Decimal places', 'number', 2)], p => {
      const digits = int(p.digits, 'Decimal places', 0, 15);
      return value => Number(value.toFixed(digits));
    }, isFiniteNumber),
];

const colorField = (key, name, initial) => field(key, name, 'text', initial, null, 'Use an RGB color such as #0F4D43.');
const fontSizeField = field('fontSize', 'Font size (points)', 'number', 11);
const headerFill = colorField('fill', 'Header fill', '#0F4D43');
const headerFont = colorField('fontColor', 'Header text color', '#FFFFFF');

function stylingColor(value, label) {
  const color = clean(value).replace(/^#/, '').toUpperCase();
  if (/^[\dA-F]{6}$/.test(color)) return { argb: `FF${color}` };
  if (/^[\dA-F]{8}$/.test(color)) return { argb: color };
  throw new Error(`${label} must be a color such as #0F4D43.`);
}

function styleFill(value) {
  return { type: 'pattern', pattern: 'solid', fgColor: stylingColor(value, 'Fill color') };
}

function fontStyle(cell, metadata) {
  cell.font = { ...cell.font, ...metadata };
}

function freeze(sheet, rows, columns) {
  const current = sheet.views?.[0] ?? {};
  sheet.views = [{ ...current, state: rows || columns ? 'frozen' : 'normal', xSplit: columns, ySplit: rows,
    topLeftCell: `${columnName(columns + 1)}${rows + 1}` }];
}

function styleHeader(ctx, p) {
  const fill = styleFill(p.fill);
  const color = stylingColor(p.fontColor, 'Font color');
  const size = int(p.fontSize || 11, 'Font size', 1, 409);
  return forSheets(ctx, p, sheet => {
    const bounds = parseRange(sheet, p.range);
    const occupied = usedBounds(sheet);
    for (const [cell] of cells(sheet, bounds)) {
      fontStyle(cell, { bold: true, color, size });
      cell.fill = copy(fill);
      cell.alignment = { ...cell.alignment, vertical: 'middle', wrapText: true };
    }
    for (let row = bounds.top; row <= bounds.bottom; row++) sheet.getRow(row).height = Math.max(sheet.getRow(row).height || 0, 24);
    if (p.freeze && editLimit(bounds)) freeze(sheet, bounds.bottom, 0);
    if (p.filter && editLimit(bounds)) {
      sheet.autoFilter = { from: { row: bounds.top, column: bounds.left }, to: { row: Math.max(bounds.top, occupied.bottom), column: bounds.right } };
    }
    ctx.record(editLimit(bounds));
  });
}

function numberFormat(ctx, p, format) {
  const valid = clean(format);
  if (!valid) throw new Error('Enter an Excel number format.');
  return cellChanges(ctx, p, () => cell => { cell.numFmt = valid; });
}

const fontFlagAction = (id, label, property) => selectionAction(id, label, 'Formatting', `Set the ${property} font style in a selection.`,
  [...textFields, field('enabled', 'Enable style', 'checkbox', true)], (ctx, p) => cellChanges(ctx, p, () => cell => fontStyle(cell, { [property]: p.enabled })));

const formatActions = [
  action('format-header', 'Style report headers', 'Formatting', 'Apply a colored header with bold text, optional freezing, and an Excel filter.',
    [...sheetFields, field('range', 'Header range', 'text', '1:1'), headerFill, headerFont, fontSizeField,
      field('freeze', 'Freeze header rows', 'checkbox', true), field('filter', 'Enable Excel auto filter', 'checkbox', true)], styleHeader),
  selectionAction('format-number', 'Apply custom number format', 'Formatting', 'Set an Excel number, date, or accounting format without changing underlying values.',
    [...textFields, field('format', 'Excel number format', 'text', '#,##0.00')], (ctx, p) => numberFormat(ctx, p, p.format)),
  action('format-number-column', 'Format column by header', 'Formatting', 'Find a column by title or position and format its data rows.',
    [...sheetFields, field('column', 'Header or column', 'text', 'Rate'), field('headerRow', 'Header row', 'number', 1), field('format', 'Excel number format', 'text', '0.0%')],
    (ctx, p) => forSheets(ctx, p, sheet => {
      const row = int(p.headerRow, 'Header row');
      const col = columnName(indexForSheet(sheet, p.column, row));
      if (!clean(p.format)) throw new Error('Enter an Excel number format.');
      const bounds = parseRange(sheet, `${col}${row + 1}:${col}`);
      for (const [cell] of cells(sheet, bounds)) cell.numFmt = p.format;
      ctx.record(editLimit(bounds));
    })),
  selectionAction('format-percentage', 'Format as percentage', 'Formatting', 'Display decimal values as percentages.',
    [...textFields, field('digits', 'Decimal places', 'number', 1)], (ctx, p) => {
      const digits = int(p.digits, 'Decimal places', 0, 10);
      return numberFormat(ctx, p, `0${digits ? '.' + '0'.repeat(digits) : ''}%`);
    }),
  selectionAction('format-currency', 'Format as currency', 'Formatting', 'Apply a currency symbol and two decimal places.',
    [...textFields, field('currency', 'Currency', 'select', '$', ['$', '€', '£', '¥', 'CAD', 'AUD'])], (ctx, p) => {
      if (!['$', '€', '£', '¥', 'CAD', 'AUD'].includes(p.currency)) throw new Error('Choose a supported currency symbol.');
      return numberFormat(ctx, p, `"${p.currency}"#,##0.00;[Red]("${p.currency}"#,##0.00)`);
    }),
  selectionAction('format-date', 'Format Excel dates', 'Formatting', 'Apply a date display format to existing Excel dates or serial values.',
    [...textFields, field('format', 'Date display format', 'select', 'yyyy-mm-dd', ['yyyy-mm-dd', 'mm/dd/yyyy', 'dd/mm/yyyy', 'mmm d, yyyy', 'mmmm yyyy'])],
    (ctx, p) => numberFormat(ctx, p, p.format)),
  selectionAction('format-font', 'Apply font styling', 'Formatting', 'Set font name, size, and color.',
    [...textFields, field('fontName', 'Font family', 'text', 'Calibri'), fontSizeField, colorField('color', 'Text color', '#18283B')],
    (ctx, p) => {
      const details = { name: clean(p.fontName) || 'Calibri', size: int(p.fontSize, 'Font size', 1, 409), color: stylingColor(p.color, 'Text color') };
      return cellChanges(ctx, p, () => cell => fontStyle(cell, details));
    }),
  fontFlagAction('format-bold', 'Bold or unbold', 'bold'),
  fontFlagAction('format-italic', 'Italicize or remove italics', 'italic'),
  fontFlagAction('format-underline', 'Underline or remove underline', 'underline'),
  selectionAction('format-fill', 'Fill cells with color', 'Formatting', 'Set a solid background color.',
    [...textFields, colorField('color', 'Fill color', '#E5F5ED')], (ctx, p) => {
      const fill = styleFill(p.color);
      return cellChanges(ctx, p, () => cell => { cell.fill = copy(fill); });
    }),
  selectionAction('format-alternating', 'Stripe alternating rows', 'Formatting', 'Apply alternating background colors across selected rows.',
    [...textFields, colorField('even', 'First row color', '#FFFFFF'), colorField('odd', 'Second row color', '#EAF5F2')], (ctx, p) => {
      const fills = [styleFill(p.even), styleFill(p.odd)];
      return forSheets(ctx, p, sheet => {
        const areas = actionAreas(ctx, sheet, p.range);
        const top = ctx.inlineSelection?.(sheet)?.area.top ?? areas.reduce((first, area) => Math.min(first, area.top), MAX_ROWS);
        let count = 0;
        for (const [cell, row] of selectedCells(sheet, areas)) {
          cell.fill = copy(fills[(row - top) % 2]);
          count++;
        }
        ctx.record(count);
      });
    }),
  selectionAction('format-alignment', 'Set alignment and wrapping', 'Formatting', 'Configure horizontal and vertical alignment and optional text wrapping.',
    [...textFields, field('horizontal', 'Horizontal', 'select', 'left', ['left', 'center', 'right', 'justify']),
      field('vertical', 'Vertical', 'select', 'middle', ['top', 'middle', 'bottom']), field('wrap', 'Wrap long text', 'checkbox', true)],
    (ctx, p) => cellChanges(ctx, p, () => cell => {
      cell.alignment = { ...cell.alignment, horizontal: p.horizontal, vertical: p.vertical, wrapText: p.wrap };
    })),
  selectionAction('format-borders', 'Apply cell borders', 'Formatting', 'Apply the selected border weight and color to each cell.',
    [...textFields, field('weight', 'Border weight', 'select', 'thin', ['thin', 'medium', 'thick', 'dashed', 'dotted']),
      colorField('color', 'Border color', '#BDC8CB')], (ctx, p) => {
      const side = { style: p.weight, color: stylingColor(p.color, 'Border color') };
      return cellChanges(ctx, p, () => cell => {
        cell.border = { top: copy(side), bottom: copy(side), left: copy(side), right: copy(side) };
      });
    }),
  selectionAction('format-threshold', 'Highlight threshold results', 'Formatting', 'Color cells that meet a numeric threshold at run time.',
    [...textFields, field('operator', 'Operator', 'select', 'lt', [['lt', 'Below'], ['lte', 'At or below'], ['gt', 'Above'], ['gte', 'At or above'], ['eq', 'Equal to']]),
      field('threshold', 'Threshold', 'number', 0), colorField('color', 'Highlight color', '#FDE8E7')], (ctx, p) => {
      const threshold = finite(p.threshold, 'Threshold');
      const test = { lt: n => n < threshold, lte: n => n <= threshold, gt: n => n > threshold, gte: n => n >= threshold, eq: n => n === threshold }[p.operator];
      const fill = styleFill(p.color);
      if (!test) throw new Error('Choose a comparison operator.');
      return cellChanges(ctx, p, cell => isFiniteNumber(rawValue(cell)) && test(rawValue(cell)) ? item => { item.fill = copy(fill); } : null);
    }),
  action('freeze-panes', 'Freeze rows and columns', 'Formatting', 'Keep the leading rows and columns visible while scrolling in Excel.',
    [...sheetFields, field('rows', 'Rows to freeze', 'number', 1), field('columns', 'Columns to freeze', 'number', 0)],
    (ctx, p) => forSheets(ctx, p, sheet => freeze(sheet, int(p.rows, 'Rows', 0, MAX_ROWS - 1), int(p.columns, 'Columns', 0, MAX_COLUMNS - 1)))),
  action('auto-filter', 'Set Excel auto filter', 'Formatting', 'Add filter dropdowns to the first row of the selected range.',
    textFields, (ctx, p) => forSheets(ctx, p, sheet => {
      const bounds = parseRange(sheet, p.range);
      if (!editLimit(bounds)) throw new Error('Choose a nonempty filter range.');
      sheet.autoFilter = formatRange(bounds);
    })),
  action('remove-auto-filter', 'Remove Excel auto filter', 'Formatting', 'Remove filter dropdowns from selected worksheets.',
    sheetFields, (ctx, p) => forSheets(ctx, p, sheet => { sheet.autoFilter = undefined; })),
  action('format-tab-color', 'Set worksheet tab color', 'Formatting', 'Color worksheet tabs in the exported workbook.',
    [...sheetFields, colorField('color', 'Tab color', '#0F4D43')], (ctx, p) => forSheets(ctx, p, sheet => {
      sheet.properties.tabColor = stylingColor(p.color, 'Tab color');
    })),
  action('format-print-area', 'Set worksheet print area', 'Formatting', 'Set the range Excel prints by default.',
    textFields, (ctx, p) => forSheets(ctx, p, sheet => {
      const bounds = parseRange(sheet, p.range);
      if (!editLimit(bounds)) throw new Error('Choose a nonempty print area.');
      sheet.pageSetup.printArea = formatRange(bounds);
    })),
  action('format-page-setup', 'Set Excel page layout', 'Formatting', 'Configure print orientation and scaling.',
    [...sheetFields, field('orientation', 'Page orientation', 'select', 'landscape', ['landscape', 'portrait']),
      field('fit', 'Fit to one page wide', 'checkbox', true)], (ctx, p) => forSheets(ctx, p, sheet => {
      sheet.pageSetup = { ...sheet.pageSetup, orientation: p.orientation, fitToPage: p.fit, fitToWidth: p.fit ? 1 : undefined, fitToHeight: p.fit ? 0 : undefined };
    })),
  action('format-header-footer', 'Set print header and footer', 'Formatting', 'Add print headings and page labels. Excel controls &P and &N insert page number and total.',
    [...sheetFields, field('header', 'Print header', 'text', ''), field('footer', 'Print footer', 'text', 'Page &P of &N')], (ctx, p) => forSheets(ctx, p, sheet => {
      sheet.headerFooter = { ...sheet.headerFooter, oddHeader: `&C${String(p.header ?? '')}`, oddFooter: `&C${String(p.footer ?? '')}` };
    })),
  action('validation-dropdown', 'Add Excel dropdown validation', 'Formatting', 'Restrict entries to a short list or a worksheet range.',
    [...textFields, field('options', 'Choices, one per line', 'textarea', 'Needs review\nComplete'),
      field('source', 'Choices from range (optional)', 'text', '', null, 'Use an Excel named range or a local range such as $H$2:$H$8.'),
      field('allowBlank', 'Allow blank values', 'checkbox', true)], (ctx, p) => forSheets(ctx, p, sheet => {
      const choices = String(p.options ?? '').split(/\r?\n/).map(clean).filter(Boolean);
      const source = clean(p.source).replace(/^=/, '');
      if (!source && !choices.length) throw new Error('Enter at least one dropdown choice.');
      if (!source && (choices.some(item => /[,"]/.test(item)) || choices.join(',').length > 255)) {
        throw new Error('Use a named range for choices containing commas, quotes, or more than 255 total characters.');
      }
      if (source) {
        const namedRange = sheet.workbook.definedNames.getRanges(source).ranges.length;
        const knownRange = /^\$?[A-Z]{1,3}\$?[1-9]\d*(?::\$?[A-Z]{1,3}\$?[1-9]\d*)?$/i.test(source);
        if (!namedRange && !knownRange) throw new Error('Use a valid named range or a local A1 range for dropdown entries.');
        if (knownRange) parseRange(sheet, source);
      }
      const bounds = parseRange(sheet, p.range);
      if (!editLimit(bounds)) throw new Error('Use an explicit cell range for dropdown validation.');
      sheet.dataValidations.add(formatRange(bounds), { type: 'list', allowBlank: p.allowBlank, showErrorMessage: true,
        errorTitle: 'Choose a list value', error: 'Select one of the available values.', formulae: [source || `"${choices.join(',')}"`] });
    })),
  action('add-chart', 'Create Chart', 'Formatting', 'Create an editable Excel chart from category labels and numeric values.',
    [...sheetFields, field('type', 'Chart type', 'select', 'column', ['column', 'bar', 'line', 'pie']),
      field('title', 'Chart title', 'text', 'Performance Summary'),
      field('categories', 'Category labels', 'text', 'A2:A', null, 'Use a single row or column range. A2:A expands to the last used row.'),
      field('values', 'Numeric series', 'text', 'B2:B', null, 'Use a range with the same number of cells as the category labels.'),
      field('seriesName', 'Series label', 'text', ''),
      { ...field('destinationSheet', 'Chart worksheet (optional)'), showWhen: { key: 'destinationMode', values: ['fixed', 'blank', 'after', 'column', 'after-column', 'wording', 'relative', 'matching'] } },
      ...destinationFields('fixed', { addressKey: 'anchor', address: 'E2' }),
      field('widthColumns', 'Width in columns', 'number', 9), field('heightRows', 'Height in rows', 'number', 16)],
    (ctx, p) => forSheets(ctx, p, sheet => {
      const categories = parseRange(sheet, p.categories);
      const values = parseRange(sheet, p.values);
      if (!dimensions(categories).every(Boolean) || !dimensions(values).every(Boolean)) {
        throw new Error('Select nonempty chart ranges for labels and values.');
      }
      return atDestination(ctx, { ...p, destination: p.anchor }, parseRange, { source: sheet }, (destination, start) => {
      if (destination.workbook !== sheet.workbook) throw new Error('Place the chart in the same workbook as its source data.');
      const chart = {
        type: p.type,
        title: clean(p.title) || 'Chart',
        categories: formatRange(categories),
        values: formatRange(values),
        seriesName: clean(p.seriesName),
        sourceSheet: sheet === destination ? undefined : sheet.id,
        anchor: `${columnName(start.left)}${start.top}`,
        widthColumns: int(p.widthColumns, 'Chart width', 2, 200),
        heightRows: int(p.heightRows, 'Chart height', 3, 200),
      };
      validateChart(chart);
      destination.forgeCharts ??= [];
      destination.forgeCharts.push(chart);
      });
    })),
];

export const workbookActions = [
  ...bookActions, ...sheetActions, ...rowColumnActions, ...cellActions, ...rangeCleanupActions, ...cleaningActions, ...formatActions,
];
