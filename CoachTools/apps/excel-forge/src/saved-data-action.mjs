import { writeCells } from './destination.mjs';
import { interpolate, variableKey } from './flow.mjs';
import { dataValue } from './relational.mjs';
import { parseRange } from './workbooks.mjs';
import { addressOf, coord, MAX_COLUMN, MAX_ROW, rowNumber } from './xlsx-address.mjs';

const lookupModes = ['literal', 'cell', 'range', 'variable'];
const pullModes = ['all', ...lookupModes, 'source-row'];
const dateModes = ['none', 'range', 'last-days'];
const spillModes = ['spill', 'both'];
const variableModes = ['variable', 'both'];
const maxCells = 2_000_000;
const maxKeys = 100_000;
const clean = value => String(value ?? '').trim();
const isReference = value => /\{\{\s*[\w.-]+\s*\}\}/.test(clean(value));
const visible = (key, ...values) => ({ showWhen: { key, values } });
const text = (key, label, section, details = {}) => ({ key, label, section, type: 'text', default: '', ...details });
const choice = (key, label, section, defaultValue, options, details = {}) =>
  ({ ...text(key, label, section, details), type: 'select', default: defaultValue, options });
const check = (key, label, defaultValue) =>
  ({ ...text(key, label, 'Output', visible('outputMode', ...spillModes)), type: 'checkbox', default: defaultValue });

const fields = [
  text('sourceId', 'Saved file', 'Source'),
  text('sourceSheet', 'Source worksheet', 'Source'),
  choice('keyMode', 'Rows to pull', 'Lookup', 'all', [
    ['all', 'All rows'], ['literal', 'Match a typed value'], ['cell', 'Match a cell value'],
    ['range', 'Match each cell in a range'], ['variable', 'Match a flow variable'], ['source-row', 'Use one source row'],
  ]),
  text('sourceRow', 'Source row number', 'Lookup', {
    raw: true, ...visible('keyMode', 'source-row'), help: 'Enter the Excel row number. This lists unique values across the selected source columns.',
  }),
  text('matchColumn', 'Find matches in column', 'Lookup', { raw: true, ...visible('keyMode', ...lookupModes) }),
  text('keyValue', 'Name or value to find', 'Lookup', { raw: true, ...visible('keyMode', 'literal') }),
  text('keyBook', 'Lookup workbook', 'Lookup', { raw: true, ...visible('keyMode', 'cell', 'range') }),
  text('keySheet', 'Lookup worksheet', 'Lookup', { raw: true, ...visible('keyMode', 'cell', 'range') }),
  text('keyAddress', 'Lookup cell or range', 'Lookup', {
    raw: true, ...visible('keyMode', 'cell', 'range'),
    help: 'Use a cell such as A2 or a single row or column such as A2:A100. A2:A extends through the last used row.',
  }),
  text('keyVariable', 'Flow variable to look up', 'Lookup', {
    raw: true, ...visible('keyMode', 'variable'), help: 'Enter a variable or field such as repName or savedData.value. A list looks up each item.',
  }),
  choice('matchMode', 'When several rows match', 'Lookup', 'first', [
    ['first', 'Use the first match'], ['all', 'Return all matches'],
  ], { raw: true, ...visible('keyMode', ...lookupModes) }),
  text('columns', 'Return columns', 'Source columns', { default: [] }),
  { ...text('distinct', 'Keep only unique results', 'Source columns', {
    showWhen: { keyMode: pullModes.filter(mode => mode !== 'source-row') },
    help: 'Compare all returned columns together. The result omits blank rows and keeps the first occurrence of each value or record.',
  }), type: 'checkbox', default: false },
  choice('dateMode', 'Date filter', 'Date filter', 'range', [
    ['none', 'No date filter'], ['range', 'Date range'], ['last-days', 'Last N days'],
  ]),
  text('dateColumn', 'Date column', 'Date filter', {
    raw: true, ...visible('dateMode', 'range', 'last-days'), help: 'Select the saved column whose date should be compared.',
  }),
  text('startDate', 'From date', 'Date filter', { raw: true, ...visible('dateMode', 'range'), help: 'Use YYYY-MM-DD or {{period.start}}. The boundary is inclusive.' }),
  text('endDate', 'Through date', 'Date filter', { raw: true, ...visible('dateMode', 'range'), help: 'Use YYYY-MM-DD or {{period.end}}. The boundary is inclusive.' }),
  text('lastDays', 'Days including today', 'Date filter', { default: 30, raw: true, ...visible('dateMode', 'last-days'), help: 'Use 7, 30, 90, or another whole number.' }),
  choice('outputMode', 'Save results as', 'Output', 'spill', [
    ['spill', 'Worksheet cells'], ['variable', 'Flow variable'],
    ['both', 'Worksheet cells and flow variable'], ['dataset', 'Named dataset'],
  ]),
  text('book', 'Destination workbook', 'Output', { raw: true, ...visible('outputMode', ...spillModes) }),
  text('sheet', 'Destination worksheet', 'Output', { raw: true, ...visible('outputMode', ...spillModes) }),
  text('cell', 'First destination cell', 'Output', { default: 'A1', raw: true, ...visible('outputMode', ...spillModes) }),
  choice('orientation', 'Spill direction', 'Output', 'down', [
    ['down', 'Down rows'], ['across', 'Across columns'],
  ], { raw: true, ...visible('outputMode', ...spillModes) }),
  check('includeHeaders', 'Include column headers', true),
  check('overwrite', 'Replace occupied cells', false),
  text('variable', 'Result variable name', 'Output', {
    default: 'savedData', raw: true, ...visible('outputMode', ...variableModes),
    help: 'Use {{savedData.value}} for the first value, {{savedData.rows}} for all rows or {{savedData.count}} for the match count.',
  }),
  text('dataset', 'Named dataset', 'Output', { help: 'Use this name as a source dataset in later matching, filtering or ranking steps.' }),
];

function returnColumns(value) {
  const raw = Array.isArray(value) ? '' : clean(value);
  const parts = Array.isArray(value) ? value : raw.split(/[\r\n]/.test(raw) ? /\r?\n/ : ',');
  if (parts.some(part => typeof part !== 'string')) throw new Error('Return columns must be column letters or header names.');
  return parts.map(clean).filter(Boolean);
}

function dateBound(value, label) {
  const date = clean(value);
  if (!date) return '';
  const time = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(+time) || time.toISOString().slice(0, 10) !== date) {
    throw new Error(`${label} must be a date in YYYY-MM-DD format.`);
  }
  return date;
}

function lastDayCount(value) {
  const days = Number(value);
  if (!Number.isSafeInteger(days) || days < 1 || days > 36600) throw new Error('Enter a whole number from 1 to 36,600 for Days including today.');
  return days;
}

function queryDates(ctx, p, resolve) {
  if (!dateModes.includes(p.dateMode)) throw new Error('Choose a date filter mode.');
  let startDate = '';
  let endDate = '';
  if (p.dateMode === 'range') {
    startDate = dateBound(resolve('startDate'), 'From date');
    endDate = dateBound(resolve('endDate'), 'Through date');
  } else if (p.dateMode === 'last-days') {
    const current = new Date(ctx.today());
    const localDay = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
    endDate = localDay(current);
    current.setDate(current.getDate() - lastDayCount(resolve('lastDays')) + 1);
    startDate = localDay(current);
  }
  const dateColumn = startDate || endDate ? clean(resolve('dateColumn')) : '';
  if ((startDate || endDate) && !dateColumn) throw new Error('Choose the saved date column to compare with the date filter.');
  if (startDate && endDate && startDate > endDate) throw new Error('From date must be on or before the through date.');
  return { dateColumn, startDate, endDate };
}

function canonicalKey(value) {
  if (value instanceof Date) return Number.isFinite(+value) ? value.toISOString().toLowerCase() : '';
  if (value != null && !['string', 'number', 'boolean'].includes(typeof value)) {
    throw new Error('Each lookup value must be text, a number, a date, or a true/false value.');
  }
  return String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function keepUnique(row, seen) {
  if (!row.some(value => clean(value))) return false;
  const key = JSON.stringify(row.map(value => {
    if (typeof value === 'string') return canonicalKey(value) || null;
    if (value instanceof Date) return ['date', +value];
    return value ?? null;
  }));
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}

function keyValues(ctx, p, resolve) {
  if (!lookupModes.includes(p.keyMode)) return null;
  if (p.keyMode === 'literal') {
    const value = resolve('keyValue');
    return Array.isArray(value) ? value : [value];
  }
  if (p.keyMode === 'variable') {
    const key = clean(p.keyVariable).replace(/^\{\{\s*|\s*\}\}$/g, '');
    const value = interpolate(`{{${variableKey(key)}}}`, ctx.vars);
    return Array.isArray(value) ? value : [value];
  }
  const fallbackBook = spillModes.includes(p.outputMode) && !clean(p.keyBook) ? resolve('book') : '';
  const sheet = ctx.sheet(resolve('keyBook') || fallbackBook, resolve('keySheet'));
  const address = clean(resolve('keyAddress'));
  if (!address) throw new Error('Enter the worksheet cell or range to use for lookup.');
  const { top, left, bottom, right } = parseRange(sheet, address, { single: p.keyMode === 'cell' });
  if (top !== bottom && left !== right) throw new Error('Lookup a single worksheet row or column at a time.');
  if (bottom < top || right < left) return [];
  const count = (bottom - top + 1) * (right - left + 1);
  if (count > maxKeys) throw new Error(`Lookup ranges can contain up to ${maxKeys.toLocaleString()} cells.`);
  return Array.from({ length: count }, (_, index) => {
    const cell = sheet.findCell(top + (top === bottom ? 0 : index), left + (left === right ? 0 : index));
    return cell?.isMerged && cell.master !== cell ? null : dataValue(cell?.value);
  });
}

function validate(p) {
  const errors = [];
  const mode = p.keyMode ?? 'all';
  const dateMode = p.dateMode ?? 'range';
  if (!clean(p.sourceId)) errors.push('Choose a CoachingTools saved file.');
  if (!returnColumns(p.columns).length) errors.push('Choose one or more columns to return.');
  if (lookupModes.includes(mode) && !clean(p.matchColumn)) errors.push('Choose the column to match against.');
  if (mode === 'literal' && !clean(p.keyValue)) errors.push('Enter a name or value to find.');
  if (['cell', 'range'].includes(mode) && !clean(p.keyAddress)) errors.push('Enter the worksheet cell or range to use for lookup.');
  if (mode === 'variable') variableKey(clean(p.keyVariable).replace(/^\{\{\s*|\s*\}\}$/g, ''));
  if (mode === 'source-row' && !isReference(p.sourceRow)) rowNumber(p.sourceRow);
  if ((dateMode === 'last-days' || (dateMode === 'range' && (clean(p.startDate) || clean(p.endDate)))) && !clean(p.dateColumn)) {
    errors.push('Choose the saved date column to compare with the date filter.');
  }
  if (dateMode === 'last-days' && !isReference(p.lastDays)) lastDayCount(p.lastDays ?? 30);
  if (p.outputMode === 'dataset' && !clean(p.dataset)) errors.push('Give the result dataset a name.');
  if (variableModes.includes(p.outputMode) && !isReference(p.variable)) variableKey(p.variable ?? 'savedData');
  return errors;
}

const rowLimit = width => Math.min(MAX_ROW, Math.floor(maxCells / width));
const outputLimitError = () => new Error('The saved data result is too large. Narrow the lookup or date range, or select fewer columns.');

async function loadRows(ctx, query, keys, limit, distinct) {
  ctx.note('Opening the selected CoachingTools saved data.');
  const opened = await ctx.savedData({ type: 'open', ...query });
  const cursor = opened?.cursor;
  if (!cursor) throw new Error('The saved data connection did not open a source.');
  try {
    const { headers, total } = opened;
    if (!Array.isArray(headers) || headers.length !== query.columns.length || !headers.length) {
      throw new Error('The saved file did not return the selected headers.');
    }
    const batches = keys === null ? null : new Map(query.keys.map(key => [key, []]));
    const seen = distinct && (batches ? new Map(query.keys.map(key => [key, new Set()])) : new Set());
    const loadLimit = distinct && batches ? rowLimit(headers.length) : limit;
    const rows = [];
    let scanned = 0;
    let matchedRows = 0;
    if (!distinct && (keys?.length ?? 0) > limit) throw outputLimitError();

    if (batches === null || batches.size) {
      for (;;) {
        const page = await ctx.savedData({ type: 'next', cursor });
        if (!Array.isArray(page?.rows) || typeof page.done !== 'boolean') throw new Error('The saved data connection returned an invalid batch.');
        for (const entry of page.rows) {
          if (!Array.isArray(entry?.values) || entry.values.length !== headers.length) {
            throw new Error('The saved data connection returned a row with missing columns.');
          }
          const destination = batches === null ? rows : batches.get(entry.key);
          if (!destination || (query.matchMode === 'first' && destination.length)) continue;
          if (seen && !keepUnique(entry.values, batches ? seen.get(entry.key) : seen)) continue;
          if (++matchedRows > loadLimit) throw outputLimitError();
          destination.push(entry.values);
        }
        if (Number.isFinite(page.scanned)) scanned = page.scanned;
        const status = `Read ${scanned.toLocaleString()} saved rows. Found ${matchedRows.toLocaleString()} matching rows.`;
        if (total > 0) ctx.progress(Math.min(90, 90 * scanned / total), 100, status);
        else ctx.note(status);
        if (page.done) break;
      }
    }
    ctx.progress(92, 100, 'Preparing the selected columns.');
    return { headers, rows, batches, scanned };
  } finally {
    await ctx.savedData({ type: 'close', cursor }).catch(() => {});
  }
}

async function lookupSavedData(ctx, p) {
  const resolve = key => interpolate(p[key], ctx.vars);
  const sourceId = clean(p.sourceId);
  const sourceSheet = clean(p.sourceSheet);
  const columns = returnColumns(p.columns);
  const spilling = spillModes.includes(p.outputMode);
  const variable = variableModes.includes(p.outputMode) ? variableKey(resolve('variable')) : '';
  const dataset = clean(p.dataset);
  const overwrite = spilling && resolve('overwrite') === true;
  const includeHeaders = spilling && resolve('includeHeaders') !== false;
  const distinct = p.distinct === true;
  const sourceRow = p.keyMode === 'source-row' ? rowNumber(resolve('sourceRow')) : null;
  if (!pullModes.includes(p.keyMode)) throw new Error('Choose which rows to pull from the saved file.');
  if (!['spill', 'variable', 'both', 'dataset'].includes(p.outputMode)) throw new Error('Choose where to keep the saved data result.');
  if (!sourceId || !columns.length) throw new Error('Choose a saved file and one or more columns to return.');
  if (p.outputMode === 'dataset' && !dataset) throw new Error('Give the result dataset a name.');
  if (dataset && Object.hasOwn(ctx.data, dataset)) throw new Error(`Dataset "${dataset}" already exists. Choose a different name.`);

  const dates = queryDates(ctx, p, resolve);
  const keyInput = keyValues(ctx, p, resolve);
  if ((keyInput?.length ?? 0) > maxKeys) throw new Error(`Lookup lists can contain up to ${maxKeys.toLocaleString()} values.`);
  const keys = keyInput?.map(canonicalKey) ?? null;
  const matchColumn = keys === null ? '' : clean(resolve('matchColumn'));
  const matchMode = keys === null ? 'all' : resolve('matchMode');
  if (keys !== null && !matchColumn) throw new Error('Choose the saved column to match against.');
  if (!['first', 'all'].includes(matchMode)) throw new Error('Choose whether to return the first match or all matches.');
  if (p.keyMode === 'literal' && !keys.some(Boolean)) throw new Error('Enter a name or value to find.');

  const width = sourceRow ? 1 : columns.length;
  let available = MAX_ROW;
  let placement;
  if (spilling) {
    const sheet = ctx.sheet(resolve('book'), resolve('sheet'));
    const { row, col } = coord(clean(resolve('cell')) || 'A1');
    const orientation = resolve('orientation');
    if (!['down', 'across'].includes(orientation)) throw new Error('Choose a spill direction.');
    const across = orientation === 'across';
    addressOf(row + (across ? width - 1 : 0), col + (across ? 0 : width - 1));
    available = across ? MAX_COLUMN - col + 1 : MAX_ROW - row + 1;
    placement = { sheet, top: row, left: col, across };
  }
  const limit = Math.min(available, rowLimit(width)) - Number(includeHeaders);
  const query = {
    sourceId, sourceSheet, columns, matchColumn, matchMode, ...dates,
    keys: keys === null ? null : [...new Set(keys.filter(Boolean))],
    ...(sourceRow && { sourceRow }),
  };
  const loaded = await loadRows(ctx, query, keys, sourceRow ? 1 : limit, distinct && !sourceRow);
  const { batches, scanned } = loaded;
  const headers = sourceRow ? ['Unique values'] : loaded.headers;
  const unique = sourceRow || (distinct && batches) ? new Set() : null;
  const rows = sourceRow ? (loaded.rows[0] ?? []).map(value => [value]).filter(row => keepUnique(row, unique)) : loaded.rows;

  const groups = [];
  let count = rows.length;
  let matchedKeys = 0;
  let unmatched = 0;
  let first = rows[0] ?? null;
  if (keys !== null) {
    const blank = Array(headers.length).fill(null);
    for (const [index, key] of keys.entries()) {
      const matched = batches.get(key) ?? [];
      if (variable) groups.push({ key: keyInput[index] ?? null, rows: matched });
      if (matched.length) {
        matchedKeys++;
        for (const row of matched) {
          if (unique && !keepUnique(row, unique)) continue;
          first ??= row;
          count++;
          rows.push(row);
          if (rows.length > limit) throw outputLimitError();
        }
      } else {
        if (key) unmatched++;
        if (!unique) rows.push(blank);
        if (rows.length > limit) throw outputLimitError();
      }
    }
  }
  if (rows.length > limit) throw outputLimitError();
  if (placement) {
    const { sheet, top, left, across } = placement;
    ctx.progress(95, 100, `Writing saved data to ${sheet.name}.`);
    const matrix = includeHeaders ? [headers, ...rows] : rows;
    const output = across && matrix.length ? headers.map((_, index) => matrix.map(row => row[index])) : matrix;
    writeCells(sheet, { top, left }, output, { overwrite, header: includeHeaders && !across });
  }
  if (dataset) ctx.data[dataset] = { headers, rows };
  if (variable) ctx.storeSavedDataVariable(variable, {
    headers, rows, first, value: first?.[0] ?? null, count, matchedKeys, keys: keyInput, matches: groups, scanned,
  });
  if (unmatched) ctx.warn(`${unmatched.toLocaleString()} lookup values had no matching saved row.`);
  ctx.record(count);
  ctx.countFile();
  ctx.progress(100, 100, 'Saved data is ready.');
  if (sourceRow) return `Pulled ${count.toLocaleString()} unique ${count === 1 ? 'value' : 'values'} from saved row ${sourceRow.toLocaleString()}.`;
  return `Pulled ${count.toLocaleString()} saved ${count === 1 ? 'row' : 'rows'} across ${headers.length.toLocaleString()} ${headers.length === 1 ? 'column' : 'columns'}.`;
}

export const savedDataAction = {
  id: 'storage.lookup',
  category: 'Saved Data',
  label: 'Pull from saved data',
  description: 'Look up rows from a CoachingTools saved file and return the selected columns to your report.',
  fields,
  newStepParams: { dateMode: 'none' },
  validate,
  run: lookupSavedData,
};
