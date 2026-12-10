import { writeCells } from './destination.mjs';
import { variableKey } from './flow.mjs';
import { compileExpression, employeeName, numeric } from './relational.mjs';
import { rawValue, usedBounds } from './workbooks.mjs';
import { addressOf, columnLetter, columnNumber, MAX_ROW, rowNumber } from './xlsx-address.mjs';

export const guidedLookupDefaults = {
  setupMode: 'guided',
  statsType: 'worksheet',
  reportHeaderRow: 1,
  statsHeaderRow: 1,
  nameFormat: 'same',
  repeated: 'review',
  dateMode: 'none',
  lastDays: 30,
  matchResult: 'matchResult',
  outputs: [{ mode: 'copy', column: '', name: '' }],
};

const clean = value => String(value ?? '').trim();
const fold = value => clean(value).toWellFormed().normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();
const dateParts = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: '2-digit', day: '2-digit' });
const formats = { number: '0.00', integer: '0', percent: '0.0%' };
const maxCells = 2_000_000;
const sampleSize = 24;
const operators = {
  add: (left, right) => left + right,
  subtract: (left, right) => left - right,
  multiply: (left, right) => left * right,
  divide: (left, right) => right === 0 ? null : left / right,
};
const symbol = { add: '+', subtract: '−', multiply: '×', divide: '÷' };

export function pickedHeading(value) {
  return 'header:' + encodeURIComponent(String(value).toWellFormed());
}

function decoded(value) {
  try { return decodeURIComponent(value); }
  catch { return value; }
}

function exactHeading(reference) {
  return reference.startsWith('header:') ? decoded(reference.slice(7)) : '';
}

export function sheetColumn(sheet, value, headerRow, label, allowRange = false) {
  const reference = clean(value);
  if (!reference) throw new Error('Choose ' + label + '.');
  const explicitHeading = exactHeading(reference);
  const positional = /^[#$]?([A-Z]{1,3})(?:\$?(\d+))?(?::\$?([A-Z]{1,3})(?:\$?(\d+))?)?$/i.exec(reference);
  const bare = /^[A-Z]{1,3}$/i.test(reference);
  const heading = explicitHeading || (!positional || bare ? reference : '');
  if (heading) {
    const columns = [];
    sheet.findRow(headerRow)?.eachCell((cell, column) => {
      if (fold(rawValue(cell)) === fold(heading)) columns.push(column);
    });
    if (columns.length === 1) return { column: columns[0], first: headerRow + 1, last: MAX_ROW };
    if (columns.length > 1) throw new Error('“' + heading + '” appears twice or more on ' + sheet.name + '. Choose its column letter.');
    if (!bare) throw new Error('Could not find “' + heading + '” on row ' + headerRow + ' of ' + sheet.name + '. Check the heading row or choose a column letter.');
  }
  const [, letter, firstRow, endLetter, endRow] = positional;
  if (endLetter && (!allowRange || letter.toUpperCase() !== endLetter.toUpperCase())) {
    throw new Error('Choose a single column for ' + label + '.');
  }
  const first = firstRow ? rowNumber(firstRow) : headerRow + 1;
  const last = endRow ? rowNumber(endRow) : MAX_ROW;
  if (last < first) throw new Error('Choose an ending row below the first row for ' + label + '.');
  return { column: columnNumber(letter), first, last };
}

export function cellValue(row, column) {
  if (!column) return null;
  const cell = row?.findCell(column);
  return cell?.isMerged && cell.master !== cell ? null : rawValue(cell);
}

function sourceReference(value, saved) {
  const reference = clean(value);
  if (/^[#$]?[A-Z]{1,3}\$?\d+$/i.test(reference)) {
    return (saved ? '' : '#') + reference.replace(/[#$\d]/g, '').toUpperCase();
  }
  return saved ? reference.replace(/^[#$]/, '') : reference;
}

function columnTitle(reference) {
  const cleanRef = clean(reference);
  const verified = /^column:([A-Z]+):(.*)$/.exec(cleanRef);
  return exactHeading(cleanRef) || (verified ? decoded(verified[2]) || verified[1] : cleanRef);
}

function worksheetHeading(sheet, headerRow, column) {
  return clean(cellValue(sheet.findRow(headerRow), column)) || columnLetter(column);
}

function day(value) {
  if (value instanceof Date) return Number.isFinite(+value) ? value.toISOString().slice(0, 10) : '';
  if (typeof value === 'number' && value >= 1 && value <= 2_958_465) {
    const serial = Math.floor(value);
    if (serial === 60) return '';
    return new Date(Date.UTC(1899, 11, 31) + (serial < 60 ? serial : serial - 1) * 86_400_000).toISOString().slice(0, 10);
  }
  const text = clean(value);
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(text);
  const american = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})(?:[T ].*)?$/.exec(text);
  if (!iso && !american) return '';
  let [year, month, date] = iso ? iso.slice(1).map(Number) : [american[3], american[1], american[2]].map(Number);
  if (american && american[3].length === 2) year += year >= 70 ? 1900 : 2000;
  const time = new Date(0);
  time.setUTCFullYear(year, month - 1, date);
  return time.getUTCFullYear() === year && time.getUTCMonth() === month - 1 && time.getUTCDate() === date
    ? time.toISOString().slice(0, 10) : '';
}

function dateLimit(value, label) {
  const result = clean(value);
  if (result && (!/^\d{4}-\d{2}-\d{2}$/.test(result) || day(result) !== result)) {
    throw new Error('Enter a valid ' + label + ' as YYYY-MM-DD.');
  }
  return result;
}

function localDay(date) {
  const parts = Object.fromEntries(dateParts.formatToParts(date).map(part => [part.type, part.value]));
  return [parts.year.padStart(4, '0'), parts.month, parts.day].join('-');
}

function lookupDates(ctx, p) {
  if (p.dateMode === 'none') return { startDate: '', endDate: '' };
  if (p.dateMode === 'range') {
    const startDate = dateLimit(p.startDate, 'start date');
    const endDate = dateLimit(p.endDate, 'end date');
    if (!startDate && !endDate) throw new Error('Enter a start date, an end date, or both.');
    if (startDate && endDate && startDate > endDate) throw new Error('Start date must be on or before the end date.');
    return { startDate, endDate };
  }
  if (p.dateMode !== 'last-days') throw new Error('Choose how to limit the dates.');
  const days = Number(p.lastDays);
  if (!Number.isInteger(days) || days < 1 || days > 36_600) throw new Error('Enter a whole number from 1 to 36,600 days.');
  const current = new Date(ctx.today());
  const endDate = localDay(current);
  current.setDate(current.getDate() - days + 1);
  return { startDate: localDay(current), endDate };
}

function matchKey(name, second, p) {
  const primary = p.nameFormat === 'switch' ? employeeName(name) : fold(name);
  const extra = fold(second);
  if (!primary || (p.statsKey2 && !extra)) return '';
  return p.statsKey2 ? JSON.stringify([primary, extra]) : primary;
}

function expressionColumns(expression, useColumn) {
  // Skip bracketed text inside quoted strings. The shared parser validates the resulting expression.
  const token = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\[([^\]]+)\]/g;
  return expression.replace(token, (whole, reference) => {
    if (!reference) return whole;
    const column = clean(reference);
    return '[Input ' + (useColumn(column.startsWith('#') ? column : pickedHeading(column)) + 1) + ']';
  });
}

function lookupPlan(p, ctx) {
  const columns = [];
  const useColumn = value => {
    const reference = sourceReference(value, p.statsType === 'saved');
    if (!reference) throw new Error('Choose a stats column to use.');
    const existing = columns.indexOf(reference);
    if (existing >= 0) return existing;
    return columns.push(reference) - 1;
  };
  const key = useColumn(p.statsKey);
  const extra = p.statsKey2 ? useColumn(p.statsKey2) : -1;
  const date = p.repeated === 'latest' || p.dateMode !== 'none' ? useColumn(p.dateColumn) : -1;
  if (!Array.isArray(p.outputs) || !p.outputs.length) throw new Error('Add at least one column to your report.');
  const outputs = p.outputs.map(output => {
    const mode = output.mode || 'copy';
    const name = clean(output.name);
    const format = formats[output.format] || null;
    if (mode === 'copy') return { mode, name, format, index: useColumn(output.column), aggregate: output.aggregate };
    if (mode === 'math') {
      if (!name) throw new Error('Give each calculated column a name.');
      if (!Object.hasOwn(operators, output.operator)) throw new Error('Choose how to calculate “' + name + '”.');
      return { mode, name, format, left: useColumn(output.left), right: useColumn(output.right), operator: output.operator };
    }
    if (mode === 'expression') {
      if (!name) throw new Error('Give each calculated column a name.');
      const expression = expressionColumns(clean(output.expression).replace(/^=/, ''), useColumn);
      const calculate = compileExpression(expression, columns.map((_, index) => 'Input ' + (index + 1)), ctx.vars);
      return { mode, name, format, calculate, combine: output.aggregate === 'sum' };
    }
    throw new Error('Choose how to add “' + (name || 'the new column') + '”.');
  });
  return { columns, outputs, key, extra, date };
}

function rosterRows(sheet, p) {
  const headerRow = rowNumber(p.reportHeaderRow || 1);
  const key = sheetColumn(sheet, p.reportKey, headerRow, 'the column with names or IDs on your report', true);
  const extra = p.reportKey2 ? sheetColumn(sheet, p.reportKey2, headerRow, 'the second match column on your report').column : 0;
  const roster = [];
  sheet.eachRow((row, number) => {
    if (number < key.first || number > key.last) return;
    const name = cellValue(row, key.column);
    if (!clean(name)) return;
    roster.push({ number, name: clean(name), key: matchKey(name, cellValue(row, extra), p) });
  });
  if (!roster.length) throw new Error('No names or IDs were found in the selected column of ' + sheet.name + '.');
  return { roster, first: key.first, headerRow };
}

function collectMatching(rows, plan, p) {
  const groups = new Map(rows.map(item => item.key).filter(Boolean).map(key => [key, []]));
  let found = 0;
  return {
    groups,
    add(values, date) {
      const key = matchKey(values[plan.key], values[plan.extra], p);
      const matches = groups.get(key);
      if (!matches) return;
      if (p.repeated === 'first' && matches.length >= 2) return;
      if (++found * plan.columns.length > maxCells) {
        throw new Error('Too many stats matched to fit in memory. Limit the dates or choose fewer columns.');
      }
      matches.push({ values, date });
    },
  };
}

function readWorksheetStats(ctx, p, plan, dates, collection) {
  const sheet = ctx.sheet(p.statsBook || p.book, p.statsSheet);
  const header = rowNumber(p.statsHeaderRow || 1);
  const entry = sheetColumn(sheet, p.statsKey, header, 'the names or IDs column in the stats', true);
  const locations = plan.columns.map((value, index) => index === plan.key ? entry.column : sheetColumn(sheet, value, header, 'stats column “' + columnTitle(value) + '”').column);
  const columnFormats = plan.columns.map(() => new Set());
  const limitingDates = Boolean(dates.startDate || dates.endDate);
  sheet.eachRow((row, number) => {
    if (number < entry.first || number > entry.last) return;
    const key = matchKey(cellValue(row, locations[plan.key]), cellValue(row, locations[plan.extra]), p);
    if (!collection.groups.has(key)) return;
    const date = plan.date < 0 ? '' : day(cellValue(row, locations[plan.date]));
    if (limitingDates && (!date || date < dates.startDate || (dates.endDate && date > dates.endDate))) return;
    const values = locations.map((column, index) => {
      const value = cellValue(row, column);
      if (typeof value === 'number' || value instanceof Date) columnFormats[index].add(row.findCell(column)?.numFmt || '');
      return value;
    });
    collection.add(values, date);
  });
  return {
    headers: locations.map(column => worksheetHeading(sheet, header, column)),
    formats: columnFormats.map(items => items.size === 1 ? items.values().next().value : null),
  };
}

async function readSavedStats(ctx, p, plan, dates, collection) {
  const filterPrimaryKeys = !p.statsKey2 && p.nameFormat !== 'switch';
  const columns = plan.columns;
  const sourceId = clean(p.sourceId);
  const sourceSheet = clean(p.sourceSheet);
  const opened = await ctx.savedData({
    type: 'open', sourceId, sourceSheet, columns, matchMode: 'all',
    matchColumn: filterPrimaryKeys ? columns[plan.key] : '',
    keys: filterPrimaryKeys ? [...collection.groups.keys()] : null,
    dateColumn: plan.date < 0 ? '' : columns[plan.date], ...dates,
  });
  const cursor = opened?.cursor;
  if (!cursor) throw new Error('Could not open the saved stats. Check which file you chose.');
  try {
    if (!Array.isArray(opened.headers) || opened.headers.length !== columns.length) {
      throw new Error('The saved stats did not return the selected columns.');
    }
    for (;;) {
      const page = await ctx.savedData({ type: 'next', cursor });
      if (!Array.isArray(page?.rows) || typeof page.done !== 'boolean') throw new Error('Could not read a batch of saved stats.');
      for (const { values } of page.rows) {
        if (!Array.isArray(values) || values.length !== columns.length) throw new Error('A saved stats row is missing requested columns.');
        collection.add(values, plan.date < 0 ? '' : day(values[plan.date]));
      }
      ctx.progress(opened.total ? Math.min(90, 90 * (page.scanned || 0) / opened.total) : 0, 100,
        'Reading saved stats' + (Number.isFinite(page.scanned) ? ' (' + page.scanned.toLocaleString() + ' rows checked)' : '') + '.');
      if (page.done) break;
    }
    return { headers: opened.headers, formats: [] };
  } finally {
    await ctx.savedData({ type: 'close', cursor }).catch(() => {});
  }
}

function newest(matches) {
  let latest = matches[0];
  let tied = false;
  for (const row of matches) {
    if (!row.date) return [];
    if (row === latest) continue;
    if (row.date > latest.date) {
      latest = row;
      tied = false;
    } else if (row.date === latest.date) tied = true;
  }
  return tied ? [] : [latest];
}

const finite = value => typeof value !== 'number' || Number.isFinite(value) ? value : null;

function numberValue(value) {
  const raw = clean(value);
  return numeric(typeof value === 'string' && /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?%?$/.test(raw) ? raw.replaceAll(',', '') : value);
}

function valuesAt(matches, index, operation) {
  if (matches.length === 1) return matches[0].values[index];
  if (operation === 'first') return matches[0].values[index];
  const values = matches.map(item => numberValue(item.values[index]));
  if (values.some(value => value == null)) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  return operation === 'average' ? total / values.length : total;
}

function compute(output, matches, columns) {
  if (output.mode === 'copy') {
    if (matches.length > 1 && !['sum', 'average', 'first'].includes(output.aggregate)) return { value: null, issue: 'Choose how to combine this column' };
    const value = finite(valuesAt(matches, output.index, output.aggregate));
    return { value, issue: value == null && matches.length > 1 ? 'Missing or non-numeric stats' : '' };
  }
  if (output.mode === 'math') {
    const left = numberValue(valuesAt(matches, output.left, 'sum'));
    const right = numberValue(valuesAt(matches, output.right, 'sum'));
    if (left == null || right == null) return { value: null, issue: 'Missing or non-numeric calculation input' };
    if (output.operator === 'divide' && right === 0) return { value: null, issue: 'Cannot divide by zero' };
    const value = finite(operators[output.operator](left, right));
    return { value, issue: value == null ? 'Calculation result is out of range' : '' };
  }
  if (matches.length > 1 && !output.combine) return { value: null, issue: 'Choose how to combine this calculation' };
  const values = matches.length > 1 ? columns.map((_, index) => finite(valuesAt(matches, index, 'sum'))) : matches[0].values;
  const result = finite(output.calculate(values));
  return { value: result, issue: result == null ? 'Calculation returned a blank or invalid value' : '' };
}

export function validateGuidedLookup(raw) {
  if (raw.setupMode !== 'guided') return [];
  const p = { ...guidedLookupDefaults, ...raw };
  const issues = [];
  if (!clean(p.reportKey)) issues.push('Choose the column with names or IDs on your report.');
  if (!clean(p.statsKey)) issues.push('Choose the column with names or IDs in the stats.');
  if (Boolean(clean(p.reportKey2)) !== Boolean(clean(p.statsKey2))) issues.push('Choose a second match column on both the report and the stats.');
  if (p.statsType === 'saved' && !clean(p.sourceId)) issues.push('Choose a saved file to get the stats from.');
  if ((p.repeated === 'latest' || p.dateMode !== 'none') && !clean(p.dateColumn)) issues.push('Choose the stats date column.');
  if (!Array.isArray(p.outputs) || !p.outputs.length) issues.push('Add at least one column to your report.');
  else for (const [index, output] of p.outputs.entries()) {
    const number = index + 1;
    if (!output || typeof output !== 'object') {
      issues.push('Configure report column ' + number + '.');
      continue;
    }
    if ((output.mode === 'copy' || !output.mode) && !clean(output.column)) issues.push('Choose a stats column to copy into report column ' + number + '.');
    if (output.mode === 'math' && (!clean(output.left) || !clean(output.right))) issues.push('Choose both stats columns for calculation ' + number + '.');
    if (output.mode === 'expression' && !clean(output.expression)) issues.push('Enter the calculation for report column ' + number + '.');
  }
  try { variableKey(clean(p.matchResult) || guidedLookupDefaults.matchResult); }
  catch (error) { issues.push(error.message); }
  return issues;
}

export function guidedLookupSummary(raw) {
  const p = { ...guidedLookupDefaults, ...raw };
  const title = p.statsType === 'saved' ? p.sourceSheet || 'saved data' : p.statsSheet || 'the stats sheet';
  const keys = [columnTitle(p.reportKey), columnTitle(p.statsKey)].filter(Boolean);
  const columns = (Array.isArray(p.outputs) ? p.outputs : []).filter(Boolean).map(output => clean(output.name)
    || columnTitle(output.column) || (output.mode === 'math' && output.left && output.right && symbol[output.operator]
      ? [columnTitle(output.left), symbol[output.operator], columnTitle(output.right)].join(' ') : ''));
  const added = columns.filter(Boolean);
  if (keys.length !== 2) return 'Choose the report and the stats columns that have the same names or IDs.';
  return 'Match ' + (p.sheet || 'the report') + ' › ' + keys[0] + ' to ' + title + ' › ' + keys[1]
    + (added.length ? '. Add ' + added.join(', ') + '.' : '.');
}

export async function runGuidedLookup(ctx, raw) {
  const p = { ...guidedLookupDefaults, ...raw };
  const issues = validateGuidedLookup(p);
  if (issues.length) throw new Error(issues[0]);
  if (!['worksheet', 'saved'].includes(p.statsType)) throw new Error('Choose where the stats come from.');
  if (!['review', 'first', 'latest', 'combine'].includes(p.repeated)) throw new Error('Choose how to handle repeated matches.');
  const name = variableKey(clean(p.matchResult) || guidedLookupDefaults.matchResult);
  const sheet = ctx.sheet(p.book, p.sheet);
  const { roster, first, headerRow } = rosterRows(sheet, p);
  const dates = lookupDates(ctx, p);
  const plan = lookupPlan(p, ctx);
  const collection = collectMatching(roster, plan, p);
  const stats = p.statsType === 'saved'
    ? await readSavedStats(ctx, p, plan, dates, collection) : readWorksheetStats(ctx, p, plan, dates, collection);
  const headers = plan.outputs.map(output => output.name || stats.headers[output.index]);
  if (new Set(headers.map(fold)).size !== headers.length) throw new Error('Give each new column a different heading.');
  const placement = clean(p.outputColumn);
  const letter = /^\$?([A-Z]{1,3})(?:\$?(\d+))?$/i.exec(placement);
  if (placement && !letter) throw new Error('Choose an output column using a letter such as D.');
  if (letter?.[2] && Number(letter[2]) !== first) throw new Error('The first output row must be the same as the first report name row (' + first + ').');
  const left = placement ? columnNumber(letter[1]) : usedBounds(sheet).right + 1;
  const header = first > 1;
  const top = header ? Math.min(headerRow, first - 1) : first;
  const height = roster.at(-1).number - top + 1;
  if (height * headers.length > maxCells) throw new Error('Use an output smaller than two million cells or select fewer report rows.');
  const lastCell = addressOf(top + height - 1, left + headers.length - 1);
  const output = Array.from({ length: height }, () => []);
  if (header) output[0] = headers;

  const counts = { total: roster.length, matched: 0, unmatched: 0, ambiguous: 0, duplicates: 0, invalid: 0 };
  const samples = [];
  const exampleMatches = [];
  const blank = headers.map(() => null);
  for (const person of roster) {
    const candidates = collection.groups.get(person.key) || [];
    let matches = candidates;
    let issue = '';
    if (!candidates.length) {
      counts.unmatched++;
      issue = person.key ? 'No matching stats' : 'Missing a match value on the report';
    }
    if (candidates.length > 1) {
      counts.duplicates++;
      if (p.repeated === 'first') matches = candidates.slice(0, 1);
      if (p.repeated === 'latest') matches = newest(candidates);
      if (p.repeated === 'review') matches = [];
      if (matches.length) issue = 'Several matches. Used your repeated-row setting.';
      else {
        counts.ambiguous++;
        issue = 'Several possible matches. Left blank.';
      }
    }
    let values = blank;
    if (matches.length) {
      const results = plan.outputs.map(column => compute(column, matches, plan.columns));
      const problems = [...new Set(results.map(result => result.issue).filter(Boolean))];
      counts.matched++;
      if (problems.length) {
        counts.invalid++;
        issue = problems.join('. ');
      }
      values = results.map(result => result.value);
    }
    output[person.number - top] = values;
    const example = [person.name, person.number, issue || 'Matched', ...values];
    if (issue && samples.length < sampleSize) samples.push(example);
    if (!issue && exampleMatches.length < 5) exampleMatches.push(example);
  }
  const status = counts.matched.toLocaleString() + ' matched, ' + counts.unmatched.toLocaleString() + ' missing, '
    + counts.ambiguous.toLocaleString() + ' unresolved, and ' + counts.invalid.toLocaleString() + ' with calculation or combined-value issues.';
  if (p.reviewMatches === true || p.checkOnly === true) {
    const range = `${sheet.name}!${addressOf(top, left)}:${lastCell}`;
    const confirmed = await ctx.prompt({
      kind: 'review', title: p.checkOnly ? 'Check which stats match' : 'Review columns before writing',
      description: `${status} The columns go in ${range}.`,
      headers: ['Name or ID', 'Report row', 'What happened', ...headers], rows: [...samples, ...exampleMatches],
    });
    if (!confirmed) throw new Error('The columns were not written. Reopen this step to change your selections.');
  }
  if (p.checkOnly === true) {
    ctx.vars[name] = counts;
    ctx.record(counts.matched);
    return 'Checked matches. ' + status;
  }
  ctx.progress(95, 100, 'Writing the new columns to ' + sheet.name + '.');
  writeCells(sheet, { top, left }, output, {
    header, overwrite: p.replaceFields === true,
    formats: plan.outputs.map(item => item.format || (item.mode === 'copy' ? stats.formats[item.index] : null)),
  });
  ctx.vars[name] = counts;
  if (counts.duplicates || counts.unmatched || counts.invalid) {
    ctx.warn(status + (counts.duplicates ? ' ' + counts.duplicates.toLocaleString() + ' report rows had repeated matches.' : ''));
  }
  ctx.record(counts.matched);
  return 'Added ' + headers.join(', ') + ' at ' + sheet.name + '!' + addressOf(top, left) + '. ' + status;
}

