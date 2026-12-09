import { addressOf, MAX_COLUMN, MAX_ROW, rangeOf } from './xlsx-address.mjs';
import { cellText, parseRange, usedBounds } from './workbooks.mjs';
import { compileSelectionRules, isBlankCell, validateSelectionRules } from './selection-rules.mjs';
import { variableKey } from './flow.mjs';

const FILTER_CELL_LIMIT = 2_000_000;
const clean = value => String(value ?? '').trim();
const normalized = value => clean(value).toLowerCase();

function wholeNumber(value, label, minimum, maximum) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < minimum || number > maximum) {
    throw new Error(`${label} must be a whole number from ${minimum.toLocaleString()} through ${maximum.toLocaleString()}.`);
  }
  return number;
}

function textMatches(actual, expected, match) {
  const text = normalized(actual);
  return match === 'contains' ? text.includes(expected) : text === expected;
}

function locateAnchor(sheet, settings) {
  if (settings.anchor === 'fixed-cell') {
    const { top, left } = parseRange(sheet, settings.cell, { single: true });
    return { row: top, column: left };
  }
  const clue = normalized(settings.text);
  if (settings.anchor === 'cell-text' && !clue) throw new Error('Enter the wording to look for.');
  const scope = parseRange(sheet, settings.searchRange);
  let first;
  let last;
  let count = 0;
  let bottom = scope.top - 1;
  let right = scope.left - 1;
  const examples = [];
  sheet.eachRow((row, number) => {
    if (number < scope.top || number > scope.bottom) return;
    row.eachCell((cell, column) => {
      if (column < scope.left || column > scope.right || isBlankCell(cell, settings.blankRule)) return;
      bottom = Math.max(bottom, number);
      right = Math.max(right, column);
      if (settings.anchor === 'cell-text' && !textMatches(cellText(cell), clue, settings.match)) return;
      const found = { row: number, column };
      first ??= found;
      last = found;
      count++;
      if (examples.length < 4) examples.push(addressOf(number, column));
    });
  });
  if (settings.anchor === 'after-last-row') return { row: bottom + 1, column: scope.left };
  if (settings.anchor === 'after-last-column') return { row: scope.top, column: right + 1 };
  if (settings.anchor === 'last-used') {
    if (last) return last;
  } else if (settings.anchor === 'first-used') {
    if (first) return first;
  } else if (first) {
    if (settings.occurrence === 'unique' && count > 1) {
      throw new Error(`Found ${count.toLocaleString()} cells matching “${settings.text}” in ${sheet.name}, including ${examples.join(', ')}. Narrow the search area or choose the first or last match.`);
    }
    return settings.occurrence === 'last' ? last : first;
  }
  if (settings.anchor === 'cell-text') throw new Error(`Could not find “${settings.text}” in ${sheet.name} within ${settings.searchRange || 'the used area'}. Check the wording or search area.`);
  throw new Error(`No populated cells were found in ${sheet.name} within ${settings.searchRange || 'the used area'}.`);
}

function findArea(sheet, settings, anchor) {
  const top = anchor.row + wholeNumber(settings.rowOffset, 'Rows from the starting cell', -MAX_ROW, MAX_ROW);
  const left = anchor.column + wholeNumber(settings.columnOffset, 'Columns from the starting cell', -MAX_COLUMN, MAX_COLUMN);
  if (top < 1 || left < 1 || top > MAX_ROW || left > MAX_COLUMN) throw new Error('The starting point is outside the worksheet. Check the row and column offsets.');
  const blank = cell => isBlankCell(cell, settings.blankRule);
  const needsUsedEdge = settings.widthMode === 'used-edge' || settings.heightMode === 'used-edge' || settings.heightMode === 'end-text';
  const used = needsUsedEdge ? usedBounds(sheet) : null;
  let right;
  if (settings.widthMode === 'until-blank') {
    let boundary = left;
    while (boundary <= MAX_COLUMN && !blank(sheet.findCell(top, boundary))) boundary++;
    right = boundary - 1;
  } else if (settings.widthMode === 'used-edge') right = used.right;
  else right = left + wholeNumber(settings.width, 'Number of columns', 1, MAX_COLUMN) - 1;
  if (right < left) throw new Error(`The starting cell ${addressOf(top, left)} has no data to extend across. Choose a fixed number of columns to include blank cells.`);
  if (right > MAX_COLUMN) throw new Error('The range extends past the last Excel column.');

  let bottom;
  if (settings.heightMode === 'fixed') bottom = top + wholeNumber(settings.height, 'Number of rows', 1, MAX_ROW) - 1;
  else if (settings.heightMode === 'used-edge') bottom = used.bottom;
  else if (settings.heightMode === 'end-text') {
    const target = normalized(settings.endText);
    if (!target) throw new Error('Enter the wording that marks the end of the range.');
    for (let row = top + 1; row <= used.bottom && bottom == null; row++) {
      sheet.findRow(row)?.eachCell((cell, column) => {
        if (column >= left && column <= right && textMatches(cellText(cell), target, settings.endMatch)) bottom = row - 1;
      });
    }
    if (bottom == null) throw new Error(`Could not find end wording “${settings.endText}” below ${addressOf(top, left)} in the selected columns.`);
  } else {
    const rowHasData = row => {
      if (settings.heightMode === 'first-column-blank') return !blank(sheet.findCell(row, left));
      let populated = 0;
      sheet.findRow(row)?.eachCell((cell, column) => {
        if (column >= left && column <= right && !blank(cell)) populated++;
      });
      return settings.heightMode === 'all-columns-blank' ? populated > 0 : populated === right - left + 1;
    };
    let boundary = top;
    while (boundary <= MAX_ROW && rowHasData(boundary)) boundary++;
    bottom = boundary - 1;
  }
  if (bottom < top) throw new Error(`The row stopping rule leaves no cells at ${addressOf(top, left)}. Change how the range ends or start at a populated cell.`);
  if (bottom > MAX_ROW) throw new Error('The range extends past the last Excel row.');
  return { top, left, bottom, right };
}

function spanIndex(rectangles, area) {
  if (!rectangles.length) return null;
  const changes = new Map();
  for (const bounds of rectangles) {
    const top = Math.max(bounds.top, area.top);
    const bottom = Math.min(bounds.bottom, area.bottom);
    const from = Math.max(bounds.left, area.left);
    const to = Math.min(bounds.right, area.right);
    if (top > bottom || from > to) continue;
    const span = [from, to];
    if (!changes.has(top)) changes.set(top, []);
    if (!changes.has(bottom + 1)) changes.set(bottom + 1, []);
    changes.get(top).push({ span, start: true });
    changes.get(bottom + 1).push({ span, start: false });
  }
  const active = new Set();
  let merged = [];
  return {
    row(number) {
      const events = changes.get(number);
      if (!events) return;
      for (const { span, start } of events) {
        if (start) active.add(span);
        else active.delete(span);
      }
      merged = [];
      for (const [from, to] of [...active].sort((a, b) => a[0] - b[0])) {
        const previous = merged.at(-1);
        if (previous && previous[1] >= from - 1) previous[1] = Math.max(previous[1], to);
        else merged.push([from, to]);
      }
    },
    contains(column, end = column) {
      let low = 0;
      let high = merged.length - 1;
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        const [from, to] = merged[mid];
        if (column < from) high = mid - 1;
        else if (column > to) low = mid + 1;
        else return end <= to;
      }
      return false;
    },
  };
}

function addressIndex(sheet, addresses, area) {
  const rectangles = addresses.split(/[;,\n]/).map(clean).filter(Boolean).map(address => parseRange(sheet, address));
  return spanIndex(rectangles, area);
}

export function includesRectangle(rectangles, area) {
  if (area.bottom < area.top || area.right < area.left) return false;
  const coverage = spanIndex(rectangles, area);
  if (!coverage) return false;
  for (let row = area.top; row <= area.bottom; row++) {
    coverage.row(row);
    if (!coverage.contains(area.left, area.right)) return false;
  }
  return true;
}

function selectWithin(ctx, sheet, area, p) {
  const size = (area.bottom - area.top + 1) * (area.right - area.left + 1);
  const includeAddresses = clean(p.includeRanges);
  const excludeAddresses = clean(p.excludeRanges);
  if (!p.includeRules?.length && !p.excludeRules?.length && !includeAddresses && !excludeAddresses) return { rectangles: [area], count: size };
  if (size > FILTER_CELL_LIMIT) throw new Error(`This range covers ${size.toLocaleString()} cells. Narrow the range before applying cell filters (limit ${FILTER_CELL_LIMIT.toLocaleString()} per step).`);
  const predicate = compileSelectionRules(sheet, p);
  const included = addressIndex(sheet, includeAddresses, area);
  const excluded = addressIndex(sheet, excludeAddresses, area);
  const rectangles = [];
  let previous = new Map();
  let count = 0;
  for (let row = area.top; row <= area.bottom; row++) {
    included?.row(row);
    excluded?.row(row);
    const current = new Map();
    let start = null;
    function recordRun(right) {
      const key = `${start}:${right}`;
      const rectangle = previous.get(key);
      if (rectangle) rectangle.bottom = row;
      else rectangles.push({ top: row, left: start, bottom: row, right });
      current.set(key, rectangle || rectangles.at(-1));
      start = null;
    }
    for (let column = area.left; column <= area.right; column++) {
      const selected = (!included || included.contains(column)) && !excluded?.contains(column) && predicate(row, column);
      if (selected) { start ??= column; count++; }
      else if (start != null) recordRun(column - 1);
    }
    if (start != null) recordRun(area.right);
    previous = current;
    if (row % 2000 === 0) ctx.progress?.(row - area.top + 1, area.bottom - area.top + 1, `Checking cells through row ${row.toLocaleString()}`);
  }
  if (!count) throw new Error(`No cells in ${rangeOf(area)} matched the selection rules. Check the Include and Exclude rules or widen the range.`);
  return { rectangles, count };
}

export function resolveCellRange(ctx, sheet, settings) {
  const anchor = locateAnchor(sheet, settings);
  const area = findArea(sheet, settings, anchor);
  return { anchor, area, ...selectWithin(ctx, sheet, area, settings) };
}

const show = (key, values) => ({ key, values });
const field = (section, key, label, type, defaultValue, options, help, showWhen, advanced = false) => ({ section, key, label, type, default: defaultValue, options, help, showWhen, advanced });

export const findCellRangeAction = {
  id: 'find-cell-range', label: 'Find Cell Range', category: 'Cells',
  description: 'Start at a cell or label, find the edges of the range, and optionally pick which cells to include or skip. Reuse the selection in later steps.',
  acceptsRangeUnion: false,
  fields: [
    field('Workbook', 'book', 'Workbook alias', 'text', 'Input'),
    field('Workbook', 'sheet', 'Worksheet', 'text', '', undefined, 'Leave blank to use the first worksheet.'),
    field('Start the range', 'anchor', 'Start from', 'select', 'cell-text', [
      ['cell-text', 'A cell containing wording'], ['fixed-cell', 'A specific cell'], ['first-used', 'First cell with data'], ['last-used', 'Last cell with data'],
      ['after-last-row', 'First row after the data'], ['after-last-column', 'First column after the data'],
    ]),
    field('Start the range', 'text', 'Wording to find', 'text', '', undefined, 'Example: Team Results.', show('anchor', ['cell-text'])),
    field('Start the range', 'searchRange', 'Search in', 'text', 'used', undefined, 'Use the whole used area, a column such as A:A, or a smaller range.', show('anchor', ['cell-text', 'first-used', 'last-used', 'after-last-row', 'after-last-column'])),
    field('Start the range', 'cell', 'Starting address', 'text', 'A1', undefined, undefined, show('anchor', ['fixed-cell'])),
    field('Start the range', 'columnOffset', 'Columns to the right', 'number', 0, undefined, 'Use 1 for the cell next to the starting point. Use a negative number to move left.'),
    field('Start the range', 'rowOffset', 'Rows below', 'number', 0, undefined, 'Use 1 to start on the next row. Use a negative number to move up.'),
    field('Start the range', 'match', 'Match the wording', 'select', 'contains', [['contains', 'Contains wording'], ['exact', 'Matches entire cell']], 'Matching ignores letter case.', show('anchor', ['cell-text']), true),
    field('Start the range', 'occurrence', 'When wording matches more than one cell', 'select', 'unique', [['unique', 'Ask me to narrow the search'], ['first', 'Use the first match'], ['last', 'Use the last match']], undefined, show('anchor', ['cell-text']), true),
    field('Size the range', 'widthMode', 'How far across?', 'select', 'fixed', [['fixed', 'A fixed number of columns'], ['until-blank', 'Before the first blank on the starting row'], ['used-edge', 'To the last used worksheet column']]),
    field('Size the range', 'width', 'Number of columns', 'number', 2, undefined, undefined, show('widthMode', ['fixed'])),
    field('Size the range', 'heightMode', 'How far down?', 'select', 'first-column-blank', [
      ['first-column-blank', 'Before the first blank in the leftmost column'], ['all-columns-blank', 'Before the first completely blank row'], ['any-column-blank', 'Before the first row with any blank'],
      ['used-edge', 'To the last used worksheet row'], ['end-text', 'Before a row containing specific wording'], ['fixed', 'A fixed number of rows'],
    ]),
    field('Size the range', 'height', 'Number of rows', 'number', 1, undefined, undefined, show('heightMode', ['fixed'])),
    field('Size the range', 'endText', 'Wording that ends the range', 'text', '', undefined, 'Looks below the first row and within the selected columns.', show('heightMode', ['end-text'])),
    field('Size the range', 'endMatch', 'Match the end wording', 'select', 'contains', [['contains', 'Contains wording'], ['exact', 'Matches entire cell']], undefined, show('heightMode', ['end-text']), true),
    field('Size the range', 'blankRule', 'What counts as blank?', 'select', 'structural', [['structural', 'Empty cells only'], ['trimmed', 'Empty cells or whitespace'], ['formula-result', 'Empty cells, whitespace, or saved blank formula results']], 'A numeric zero always counts as data.', undefined, true),
    field('Select or skip individual cells', 'includeRules', 'Include cells that meet these rules', 'selectionRules', [], undefined, 'Leave empty to include all cells in the range before exclusions.'),
    field('Select or skip individual cells', 'includeMode', 'Include when', 'select', 'all', [['all', 'All include rules match (AND)'], ['any', 'Any include rule matches (OR)']]),
    field('Select or skip individual cells', 'excludeRules', 'Exclude cells that meet these rules', 'selectionRules', [], undefined, 'Example: choose a column on the same row, enter Exclude, and select Is true.'),
    field('Select or skip individual cells', 'excludeMode', 'Exclude when', 'select', 'any', [['any', 'Any exclude rule matches (OR)'], ['all', 'All exclude rules match (AND)']]),
    field('Select or skip individual cells', 'headerRow', 'Row containing column names', 'number', 1, undefined, 'Used when a rule refers to a column by its header. Use #D for column D regardless of header.', undefined, true),
    field('Select or skip individual cells', 'includeRanges', 'Include only these addresses', 'text', '', undefined, 'Optional. Separate addresses and ranges with commas.', undefined, true),
    field('Select or skip individual cells', 'excludeRanges', 'Always skip these addresses', 'text', '', undefined, 'Optional. Example: D2, E5:E8. This applies independently of the exclude rules.', undefined, true),
    field('Save the selection', 'store', 'Save selection as', 'text', 'foundRange', undefined, 'Select this saved range in a later step. You can also type {{foundRange}}.'),
  ],
  validate(params) {
    const issues = validateSelectionRules(params);
    if ((params.anchor || 'cell-text') === 'cell-text' && !clean(params.text)) issues.push('Enter the wording to find.');
    if (params.heightMode === 'end-text' && !clean(params.endText)) issues.push('Enter the wording that marks the end of the range.');
    return issues;
  },
  run(ctx, params) {
    const sheet = ctx.sheet(params.book, params.sheet);
    const name = variableKey(params.store);
    const { anchor, area, rectangles, count } = resolveCellRange(ctx, sheet, params);
    const range = rectangles.map(rangeOf).join(',');
    ctx.vars[name] = range;
    ctx.vars[`${name}Bounds`] = rangeOf(area);
    ctx.vars[`${name}Count`] = count;
    ctx.vars[`${name}Anchor`] = addressOf(anchor.row, anchor.column);
    ctx.vars[`${name}Start`] = addressOf(area.top, area.left);
    ctx.vars[`${name}End`] = addressOf(area.bottom, area.right);
    ctx.vars[`${name}Sheet`] = sheet.name;
    ctx.vars[`${name}Book`] = clean(params.book);
    ctx.record(count);
    return `Saved ${count.toLocaleString()} cells from ${sheet.name} ${rangeOf(area)} as ${name}${rectangles.length > 1 ? ` (${rectangles.length.toLocaleString()} separate areas)` : ''}.`;
  },
};
