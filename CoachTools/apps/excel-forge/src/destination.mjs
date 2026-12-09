import { addressOf, bounds, columnNumber } from './xlsx-address.mjs';

const clean = value => String(value ?? '').trim();
const normalized = value => clean(value).toLocaleLowerCase();
const occupied = cell => cell && (cell.isMerged || cell.note != null || (cell.value != null && cell.value !== ''));
const modes = [
  ['fixed', 'Fixed cell'], ['blank', 'First blank cell in column'], ['after', 'After last populated cell'],
  ['column', 'First empty column'], ['after-column', 'After last populated column'], ['wording', 'Find wording'], ['relative', 'Relative to wording'],
  ['saved', 'Previously saved selection'], ['new', 'Create new sheet'], ['matching', 'Find matching row'],
];

export function destinationFields(defaultMode = 'fixed', { legacyLabel, addressKey = 'destination', address = 'A1' } = {}) {
  const setting = (key, label, type, value, visible, options, help) => ({
    key, label, type, default: value, options, help, section: 'Destination',
    ...(visible && { showWhen: { key: 'destinationMode', values: visible } }),
  });
  return [
    setting('destinationMode', 'Place output at', 'select', defaultMode, null, legacyLabel ? [['legacy', legacyLabel], ...modes] : modes),
    setting(addressKey, 'Destination cell', 'text', address, ['fixed']),
    setting('destinationColumn', 'Destination column', 'text', 'A', ['blank', 'after', 'matching'], null, 'Enter a column letter.'),
    setting('destinationStartRow', 'Start checking at row', 'number', 1, ['blank', 'after']),
    setting('destinationText', 'Wording or matching value', 'text', '', ['wording', 'relative', 'matching']),
    setting('destinationSearch', 'Search in', 'text', 'used', ['wording', 'relative', 'matching'], null, 'Use a range such as A:A to look for names in one column.'),
    setting('destinationMatch', 'Match', 'select', 'exact', ['wording', 'relative', 'matching'], [['exact', 'Entire cell'], ['contains', 'Contains wording']]),
    setting('destinationOccurrence', 'If several cells match', 'select', 'unique', ['wording', 'relative', 'matching'], [['unique', 'Require one match'], ['first', 'Use first match'], ['last', 'Use last match']]),
    setting('destinationRowOffset', 'Rows below the match', 'number', 0, ['relative']),
    setting('destinationColumnOffset', 'Columns right of the match', 'number', 0, ['relative']),
    setting('destinationSelection', 'Saved selection', 'destination-selection', '', ['saved']),
    setting('destinationNewSheet', 'New worksheet name', 'text', 'Results', ['new']),
  ];
}

function findMatch(sheet, p, parseRange) {
  const area = parseRange(sheet, p.destinationSearch || 'used');
  const expected = normalized(p.destinationText);
  if (!expected) throw new Error('Enter the wording or value to find at the destination.');
  let result;
  sheet.eachRow((row, r) => {
    if (r < area.top || r > area.bottom || (result && p.destinationOccurrence === 'first')) return;
    row.eachCell((cell, c) => {
      if (c < area.left || c > area.right || (result && p.destinationOccurrence === 'first') || (cell.isMerged && cell.master !== cell)) return;
      const actual = normalized(cell.text);
      if (p.destinationMatch === 'contains' ? !actual.includes(expected) : actual !== expected) return;
      if (result && p.destinationOccurrence !== 'last') throw new Error(`More than one cell matches "${p.destinationText}". Narrow the search or choose the first or last match.`);
      result = { top: r, left: c };
    });
  });
  if (!result) throw new Error(`Could not find "${p.destinationText}" on ${sheet.name}.`);
  return result;
}

export function withTableDestination(action) {
  const keys = new Set(action.fields.map(field => field.key));
  if (!keys.has('outputBook') || !keys.has('outputSheet') || !keys.has('outputData')) return action;
  const legacy = { destinationMode: 'legacy' };
  return {
    ...action,
    fields: [
      ...action.fields.map(field => ['outputSheet', 'outputData'].includes(field.key) ? { ...field, showWhen: legacy } : field),
      ...destinationFields('legacy', { legacyLabel: 'Output worksheet or named dataset' }),
      { key: 'destinationIncludeHeader', label: 'Include output headers', section: 'Destination', type: 'checkbox', default: true,
        showWhen: { key: 'destinationMode', values: modes.map(([mode]) => mode) } },
      { key: 'destinationSheet', label: 'Destination worksheet (optional)', section: 'Destination', type: 'text', default: '',
        showWhen: { key: 'destinationMode', values: modes.map(([mode]) => mode).filter(mode => !['new', 'saved'].includes(mode)) } },
    ],
  };
}

function placement(sheet, p, parseRange, width, height) {
  const mode = p.destinationMode;
  if (mode === 'fixed') return parseRange(sheet, p.destination || 'A1', { single: true });
  if (['wording', 'relative', 'matching'].includes(mode)) {
    const { top, left } = findMatch(sheet, p, parseRange);
    if (mode === 'matching') return { top, left: columnNumber(clean(p.destinationColumn || 'A')) };
    if (mode === 'wording') return { top, left };
    return { top: top + Number(p.destinationRowOffset || 0), left: left + Number(p.destinationColumnOffset || 0) };
  }
  const start = Number(p.destinationStartRow ?? 1);
  if (!Number.isInteger(start) || start < 1) throw new Error('Enter a valid destination starting row.');
  if (mode === 'blank') {
    const left = columnNumber(clean(p.destinationColumn || 'A'));
    let top = start;
    addressOf(start, left + width - 1);
    sheet.eachRow({ includeStyled: true }, (row, r) => {
      if (r >= top && r < top + height && rowHasData(row, left, left + width - 1)) top = r + 1;
    });
    return { top, left };
  }
  if (mode === 'after') {
    const left = columnNumber(clean(p.destinationColumn || 'A'));
    let top = start;
    addressOf(start, left + width - 1);
    sheet.eachRow({ includeStyled: true }, (row, r) => {
      if (r >= top && rowHasData(row, left, left + width - 1)) top = r + 1;
    });
    return { top, left };
  }
  if (mode === 'column' || mode === 'after-column') {
    let right = 0;
    const filled = new Set();
    sheet.eachRow({ includeStyled: true }, row => row.eachCell({ includeStyled: true }, (cell, column) => {
      if (!occupied(cell)) return;
      filled.add(column);
      right = Math.max(right, column);
    }));
    if (mode === 'after-column') return { top: 1, left: right + 1 };
    let left = 1, run = 0;
    for (let column = 1; column <= right; column++) {
      if (filled.has(column)) { left = column + 1; run = 0; }
      else if (++run === width) break;
    }
    return { top: 1, left };
  }
  throw new Error('Choose a valid destination placement.');
}

function rowHasData(row, left, right) {
  for (let column = left; column <= right; column++) if (occupied(row.findCell(column))) return true;
  return false;
}

export function atDestination(ctx, p, parseRange, options, write) {
  const { source, width = 1, height = 1 } = options;
  const mode = p.destinationMode || 'fixed';
  const saved = mode === 'saved' ? clean(p.destinationSelection) : '';
  const book = (saved && ctx.vars[`${saved}Book`]) || p.destinationBook || p.book;
  const sheetName = mode === 'saved' ? (saved && ctx.vars[`${saved}Sheet`]) : p.destinationSheet;
  const created = mode === 'new';
  const sheet = created ? ctx.book(book).addWorksheet(clean(p.destinationNewSheet) || 'Results') :
    (sheetName || p.destinationBook || (saved && ctx.vars[`${saved}Book`]) ? ctx.sheet(book, sheetName || '') : source || ctx.sheet(book, p.sheet));
  try {
    let start;
    if (created) start = { top: 1, left: 1 };
    else if (mode === 'saved') {
      const selection = saved && ctx.vars[saved];
      if (typeof selection !== 'string' || !selection.trim()) throw new Error('Choose a saved selection from a step that has already run.');
      const first = parseRange(sheet, selection.split(',')[0]);
      start = { top: first.top, left: first.left };
    } else start = placement(sheet, { ...p, destinationMode: mode }, parseRange, width, height);
    addressOf(start.top, start.left);
    addressOf(start.top + Math.max(0, height - 1), start.left + Math.max(0, width - 1));
    return write(sheet, start);
  } catch (error) {
    if (created) sheet.workbook.removeWorksheet(sheet.id);
    throw error;
  }
}

export function writeCells(sheet, { top, left }, rows, { overwrite = false, formats = [], styleHeader = false, header = true } = {}) {
  const area = rows.length && rows.some(row => row.length) ? bounds(`${addressOf(top, left)}:${addressOf(top + rows.length - 1, left + rows.reduce((max, row) => Math.max(max, row.length), 0) - 1)}`) : null;
  if (!area) return;
  if ((area.bottom - area.top + 1) * (area.right - area.left + 1) > 2_000_000) throw new Error('Use an output smaller than two million cells.');
  for (const [r, row] of rows.entries()) for (let c = 0; c < row.length; c++) {
    const cell = sheet.findCell(top + r, left + c);
    if (cell?.isMerged || (!overwrite && occupied(cell))) throw new Error(`Destination cell ${cell.address} is already in use. Choose a different destination or enable replacement.`);
  }
  for (const [r, row] of rows.entries()) for (let c = 0; c < row.length; c++) {
    const cell = sheet.getCell(top + r, left + c);
    cell.value = row[c] ?? null;
    if ((r || !header) && formats[c]) cell.numFmt = formats[c];
    if (!r && header && styleHeader) {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF205569' } };
    }
  }
}
