import { writeCells } from './destination.mjs';
import { guidedLookupDefaults, guidedLookupSummary, runGuidedLookup, validateGuidedLookup } from './guided-lookup.mjs';
import { dataValue, emitTable, employeeName, field, numeric, options, outputFields, toggle } from './relational.mjs';
import { rankValues } from './report-analytics.mjs';
import { usedBounds } from './workbooks.mjs';
import { addressOf, columnLetter, columnNumber, coord, rowNumber } from './xlsx-address.mjs';

const clean = value => String(value ?? '').trim();
const folded = value => clean(value).normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();
const rowsField = (key, label, itemLabel, rowFields, help, ordered = false) =>
  ({ ...field(key, label, [], help), type: 'workflowRows', itemLabel, rowFields, ordered });
const cellField = (key, label, example, help, value = '') => ({ ...field(key, label, value, help), placeholder: example });
const direction = options('direction', 'Best score', [['desc', 'Highest'], ['asc', 'Lowest']]);
const ties = options('ties', 'Ties', [['competition', 'Share rank and skip places (1, 1, 3)'], ['dense', 'Share rank without gaps (1, 1, 2)'], ['ordinal', 'Break ties by list order (1, 2, 3)']]);
const matching = options('nameMatch', 'Match names using', [['case', 'Ignore case and extra spaces'], ['name', 'Also match Last, First to First Last']]);
const duplicateNames = options('ambiguity', 'If a lookup name appears more than once', [['skip', 'Leave its results blank'], ['first', 'Use the first row'], ['last', 'Use the last row']]);

function columnStart(value, defaultRow, label) {
  const address = clean(value);
  try {
    if (/^\$?[a-z]{1,3}$/i.test(address)) return { row: defaultRow, col: columnNumber(address.replace('$', '')) };
    return coord(address);
  } catch {
    throw new Error(`${label} needs a column letter or first cell, such as C or C2.`);
  }
}

function readColumn(sheet, start, defaultRow, label) {
  const { row, col } = columnStart(start, defaultRow, label);
  const values = new Map();
  const formats = new Set();
  sheet.eachRow((record, number) => {
    if (number < row) return;
    const cell = record.findCell(col);
    if (!cell || (cell.isMerged && cell.master !== cell)) return;
    const value = dataValue(cell.value);
    if (value == null || typeof value === 'string' && !value.trim()) return;
    values.set(number - row, value);
    if (typeof value === 'number' || value instanceof Date) formats.add(cell.numFmt || null);
  });
  const heading = row > 1 ? clean(dataValue(sheet.findCell(row - 1, col)?.value)) : '';
  const format = formats.size === 1 ? formats.values().next().value : null;
  return { row, col, values, heading, format };
}

function chooseNameRecords(column, key, duplicates) {
  const names = new Map();
  const repeated = new Set();
  for (const [index, value] of column.values) {
    const name = key(value);
    if (!name) continue;
    if (names.has(name)) {
      repeated.add(name);
      if (duplicates !== 'last') continue;
    }
    names.set(name, index);
  }
  if (duplicates === 'skip') for (const name of repeated) names.delete(name);
  return { names, repeated };
}

const normalizer = p => p.nameMatch === 'name' ? employeeName : folded;
const scoreRanks = (values, p) => rankValues(values, { direction: p.direction === 'asc' ? 1 : -1, ties: p.ties });

function displayNumber(column, index) {
  const raw = column.values.get(index);
  return numeric(typeof raw === 'string' && /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?%?$/.test(raw.trim()) ? raw.replaceAll(',', '') : raw);
}

function writeAlignedColumns(sheet, anchor, sourceRow, heads, records, formats, overwrite) {
  const { row, col } = anchor ? columnStart(anchor, sourceRow, 'First output cell') :
    { row: sourceRow, col: usedBounds(sheet).right + 1 };
  const header = row > 1 && heads.some(Boolean);
  const rows = header ? [heads] : [];
  const offset = rows.length;
  for (const [index, values] of records) {
    rowNumber(row + index);
    while (rows.length < index + offset) rows.push([]);
    rows.push(values);
  }
  writeCells(sheet, { top: row - offset, left: col }, rows, { overwrite, formats, header });
  return addressOf(row, col);
}

function runRankColumn(ctx, p) {
  const sheet = ctx.sheet(p.book, p.sheet);
  const scores = readColumn(sheet, p.scoreStart, 2, 'Scores');
  const entries = [...scores.values.keys()].flatMap(index => {
    const value = displayNumber(scores, index);
    return value == null ? [] : [{ index, value }];
  });
  if (!entries.length) throw new Error(`No numeric scores were found in ${sheet.name} starting at ${addressOf(scores.row, scores.col)}.`);
  const ranks = new Map(scoreRanks(entries, p).map(({ index, rank }) => [index, rank]));
  const records = [...scores.values.keys()].map(index => [index, [ranks.get(index) ?? null]]);
  const destination = writeAlignedColumns(sheet, p.rankStart, scores.row, [clean(p.result)], records, [], p.replace);
  ctx.record(ranks.size);
  return `Ranked ${ranks.size} scores at ${sheet.name}!${destination}.`;
}

function runMatchColumns(ctx, p) {
  if (!clean(p.lookupBook) && !clean(p.rightSheet)) throw new Error('Choose the lookup worksheet or workbook to bring columns from.');
  const sheet = ctx.sheet(p.book, p.sheet);
  const lookup = ctx.sheet(p.lookupBook || p.book, p.rightSheet);
  const names = readColumn(sheet, p.namesStart, 2, 'Report names');
  const lookupNames = readColumn(lookup, p.lookupNamesStart, 2, 'Lookup names');
  const key = normalizer(p);
  const matches = chooseNameRecords(lookupNames, key, p.ambiguity);
  const fields = listOfRows(p.columnsToBring, 'column to bring').map(spec => {
    const column = readColumn(lookup, spec.start, lookupNames.row, 'Column to bring');
    return { ...column, heading: clean(spec.heading) || column.heading || columnLetter(column.col) };
  });
  let matched = 0;
  const records = [...names.values].flatMap(([index, value]) => {
    const normalized = key(value);
    if (!normalized) return [];
    const target = matches.names.get(normalized);
    if (target != null) matched++;
    return [[index, fields.map(field => field.values.get(target) ?? null)]];
  });
  if (!records.length) throw new Error(`No names were found in ${sheet.name} starting at ${addressOf(names.row, names.col)}.`);
  const destination = writeAlignedColumns(sheet, p.matchOutputStart, names.row, fields.map(field => field.heading),
    records, fields.map(field => field.format), p.replaceFields);
  if (matches.repeated.size) ctx.warn(`${lookup.name} contains ${matches.repeated.size} repeated lookup names.`);
  if (matched < records.length) ctx.warn(`${records.length - matched} rows on ${sheet.name} had no unique lookup result.`);
  ctx.record(matched);
  return `Matched ${matched} of ${records.length} names and wrote ${fields.length} columns at ${sheet.name}!${destination}.`;
}

function listOfRows(value, item, optional = false) {
  if (optional && (value == null || value === '')) return [];
  if (!Array.isArray(value) || value.some(row => !row || typeof row !== 'object' || Array.isArray(row))) {
    throw new Error(`Configure each ${item} using its editable fields.`);
  }
  if (!optional && !value.length) throw new Error(`Add at least one ${item}.`);
  return value;
}

const comparisons = {
  gt: (a, b) => a > b, gte: (a, b) => a >= b,
  lt: (a, b) => a < b, lte: (a, b) => a <= b,
  eq: (a, b) => a === b, between: (a, b, c) => a >= b && a <= c,
};

function pointRules(value, label, required) {
  return listOfRows(value, 'points rule', !required).map((spec, index) => {
    const operator = spec.operator || 'gte';
    const test = Object.hasOwn(comparisons, operator) ? comparisons[operator] : null;
    const threshold = numeric(spec.threshold);
    const upper = numeric(spec.upper);
    const points = numeric(spec.points);
    if (!test || threshold == null || points == null || (operator === 'between' && (upper == null || upper < threshold))) {
      throw new Error(`Check the comparison, limits and points for rule ${index + 1} in "${label}".`);
    }
    return { matches: value => test(value, threshold, upper), points };
  });
}

const rankModes = ['rank', 'rank-column'];
const scoreModes = ['show', 'value', 'thresholds', ...rankModes];

function loadMetric(ctx, p, spec, mainSheet, key) {
  const sheet = spec.book || spec.sheet ? ctx.sheet(spec.book || p.book, spec.sheet) : mainSheet;
  const nameStart = clean(spec.namesStart) || p.namesStart;
  const names = readColumn(sheet, nameStart, 2, 'Metric names');
  const scores = readColumn(sheet, spec.scoreStart, names.row, 'Metric score or rank column');
  const label = clean(spec.label) || scores.heading || `${sheet.name} ${columnLetter(scores.col)}`;
  const mode = spec.mode || 'rank';
  if (!scoreModes.includes(mode)) throw new Error(`Choose a scoring method for "${label}".`);
  const hasRank = rankModes.includes(mode);
  const rules = hasRank || mode === 'thresholds' ? pointRules(spec.rules, label, mode === 'thresholds') : [];
  const lookup = chooseNameRecords(names, key, p.ambiguity);
  if (lookup.repeated.size) ctx.warn(`${label} has ${lookup.repeated.size} repeated names on ${sheet.name}.`);
  return { spec, names, scores, sheet: sheet.name, label, mode, hasRank, hasPoints: mode === 'value' || rules.length > 0, rules, lookup };
}

function calculateMetric(metric, roster, p) {
  const { scores, lookup, label, mode, hasPoints, rules } = metric;
  const values = roster.map(({ key }) => {
    const index = lookup.names.get(key);
    return mode === 'show' ? scores.values.get(index) ?? null : displayNumber(scores, index);
  });
  const ranks = values.map(value => mode === 'rank-column' && Number.isInteger(value) && value > 0 ? value : null);
  if (mode === 'rank') {
    const eligible = values.flatMap((value, index) => value == null ? [] : [{ value, index }]);
    for (const { index, rank } of scoreRanks(eligible, { ...metric.spec, ties: p.ties })) ranks[index] = rank;
  }
  const points = values.map((value, index) => {
    if (!hasPoints || value == null) return null;
    if (mode === 'value') return value;
    const input = metric.hasRank ? ranks[index] : value;
    return input == null ? null : (rules.find(rule => rule.matches(input))?.points ?? 0);
  });
  const columns = mode === 'rank-column' ? [] : [{ label, values, format: scores.format }];
  if (metric.hasRank) columns.push({ label: mode === 'rank-column' ? label : `${label} Rank`, values: ranks });
  if (hasPoints) columns.push({ label: `${label} Points`, values: points });
  return { columns, ranks: metric.hasRank ? ranks : null, points: hasPoints ? points : null };
}

function runScorecard(ctx, p) {
  const sheet = ctx.sheet(p.book, p.sheet);
  const names = readColumn(sheet, p.namesStart, 2, 'Names');
  const key = normalizer(p);
  const metrics = listOfRows(p.metrics, 'metric').map(spec => loadMetric(ctx, p, spec, sheet, key));
  const roster = new Map();
  const primary = chooseNameRecords(names, key, 'first');
  for (const [normalized, index] of primary.names) {
    roster.set(normalized, { key: normalized, name: names.values.get(index), row: names.row + index, source: sheet.name });
  }
  if (primary.repeated.size) ctx.warn(`${sheet.name} has ${primary.repeated.size} repeated names. The first row supplies the name for the scorecard.`);
  if (p.includeOtherNames && p.outputMode === 'scorecard') {
    for (const metric of metrics) {
      for (const [index, name] of metric.names.values) {
        const normalized = key(name);
        if (normalized && !roster.has(normalized)) roster.set(normalized, { key: normalized, name, row: metric.names.row + index, source: metric.sheet });
      }
    }
  }
  if (!roster.size) throw new Error('No names were found for the scorecard. Check the first name cell.');
  const people = [...roster.values()];
  const results = metrics.map(metric => calculateMetric(metric, people, p));
  const pointColumns = results.flatMap(result => result.points ? [result.points] : []);
  const rankColumns = results.flatMap(result => result.ranks ? [result.ranks] : []);
  const automatic = pointColumns.length ? 'points' : rankColumns.length ? 'average-rank' : 'none';
  const overall = p.overall === 'auto' ? automatic : p.overall;
  if (p.outputMode === 'column' && overall === 'none') throw new Error('Choose an overall score calculation and a metric that supplies points or ranks.');
  const overallColumns = [];
  let order = people.map((_, index) => index);
  if (overall !== 'none') {
    const contributors = overall === 'points' ? pointColumns : rankColumns;
    if (!contributors.length) throw new Error('Add a scoring metric that supplies points or ranks for the selected overall score.');
    const totals = people.map((_, index) => {
      const values = contributors.map(column => column[index]).filter(value => value != null);
      if (!values.length || (p.missing !== 'available' && values.length < contributors.length)) return null;
      const total = values.reduce((sum, value) => sum + value, 0);
      if (!Number.isFinite(total)) throw new Error('An overall score exceeds the supported numeric range.');
      return overall === 'average-rank' ? total / values.length : total;
    });
    overallColumns.push({ label: clean(p.overallHeader) || 'Overall Score', values: totals, format: overall === 'average-rank' ? '0.00' : null });
    const ranks = scoreRanks(totals.flatMap((value, index) => value == null ? [] : [{ value, index }]),
      { direction: overall === 'points' ? 'desc' : 'asc', ties: p.ties });
    if (p.overallRank) {
      const byIndex = new Map(ranks.map(entry => [entry.index, entry.rank]));
      overallColumns.push({ label: 'Overall Rank', values: people.map((_, index) => byIndex.get(index) ?? null) });
    }
    if (p.sortOverall && p.outputMode === 'scorecard') order = [...ranks.map(entry => entry.index), ...order.filter(index => totals[index] == null)];
  }
  if (p.outputMode === 'column') {
    if (new Set(overallColumns.map(column => folded(column.label))).size !== overallColumns.length) {
      throw new Error('Choose different headings for the overall score and rank.');
    }
    const rosterIndexes = new Map(people.map((person, index) => [person.row - names.row, index]));
    const records = [...names.values.keys()].map(index =>
      [index, overallColumns.map(column => column.values[rosterIndexes.get(index)] ?? null)]);
    const destination = writeAlignedColumns(sheet, p.overallStart, names.row, overallColumns.map(column => column.label),
      records, overallColumns.map(column => column.format), p.replaceOverall);
    ctx.record(records.length);
    return `Wrote overall scores at ${sheet.name}!${destination}.`;
  }
  const columns = [
    { label: clean(p.nameHeader) || names.heading || 'Name', values: people.map(person => person.name) },
    ...results.flatMap(result => result.columns),
    ...overallColumns,
  ];
  const headers = columns.map(item => item.label);
  if (new Set(headers.map(folded)).size !== headers.length) throw new Error('Give each scorecard column a different name. Check the metric names and overall score heading.');
  return emitTable(ctx, p, {
    headers, rows: order.map(index => columns.map(column => column.values[index])),
    formats: columns.map(column => column.format ?? null), styleHeader: true,
    rowNumbers: order.map(index => people[index].row), rowSources: order.map(index => people[index].source),
  }, 'Scorecard');
}

const ruleRows = rowsField('rules', 'Points rules', 'rule', [
  options('operator', 'When the value or rank is', [['gte', 'At least'], ['gt', 'Greater than'], ['between', 'Between (inclusive)'], ['lte', 'At most'], ['lt', 'Less than'], ['eq', 'Equal to']]),
  cellField('threshold', 'Number or lower limit', '75% or 10'),
  { ...cellField('upper', 'Upper limit', '85% or 20'), when: { operator: 'between' } },
  cellField('points', 'Points to award', '10'),
], 'The first matching rule wins. A number with no matching rule earns zero points.', true);

const metrics = rowsField('metrics', 'Metrics from worksheets', 'metric', [
  field('label', 'Scorecard column name', '', 'Blank uses the source heading.'),
  field('sheet', 'Worksheet', '', 'Blank uses the main names worksheet unless you choose another workbook.'),
  field('book', 'Workbook alias (optional)'),
  cellField('namesStart', 'First name on this sheet', 'A2', 'Blank uses the same address as the main names list.'),
  cellField('scoreStart', 'Score or rank column', 'C or C2', 'A letter starts on the first name row.'),
  options('mode', 'How to score this metric', [['rank', 'Rank the scores'], ['rank-column', 'Use existing ranks'], ['thresholds', 'Award points by score'], ['value', 'Use score as points'], ['show', 'Show the value only']]),
  { ...direction, when: { mode: 'rank' } },
  { ...ruleRows, when: { mode: ['thresholds', ...rankModes] } },
], 'Add a row for each stat or rank column you want to bring in.');

export const scorecardAction = {
  id: 'build-scorecard', label: 'Build Scorecard', aliases: ['Overall Score', 'Combine Ranks', 'Points Scorecard'], category: 'Reports',
  description: 'Bring scores or ranks together by name, award points, and write an overall score and rank to one worksheet.',
  newStepParams: { metrics: [{ scoreStart: '', mode: 'rank' }] },
  fields: [
    field('book', 'Workbook alias', '', 'Leave blank if the flow uses one workbook.'),
    field('sheet', 'Main names worksheet', '', 'Blank uses the first worksheet.'),
    cellField('namesStart', 'First name', 'A2', 'Enter the first data cell below the heading.', 'A2'),
    { ...toggle('includeOtherNames', 'Include names found only on metric worksheets'), showWhen: { outputMode: 'scorecard' } },
    metrics,
    options('overall', 'Overall score calculation', [['auto', 'Automatic (total points, otherwise average ranks)'], ['points', 'Total points'], ['average-rank', 'Average ranks'], ['sum-rank', 'Add ranks'], ['none', 'No overall score']]),
    options('missing', 'When an overall metric is missing', [['blank', 'Leave the overall score blank'], ['available', 'Use available metrics']]),
    options('outputMode', 'Write results as', [['scorecard', 'Full scorecard'], ['column', 'Overall score column on the names worksheet']]),
    { ...cellField('overallStart', 'First overall score cell', 'H2', 'Blank adds the score column to the right. The heading goes one row above.'), showWhen: { outputMode: 'column' } },
    { ...toggle('replaceOverall', 'Replace occupied score or rank cells'), showWhen: { outputMode: 'column' } },
    { ...toggle('overallRank', 'Add overall rank', true), showWhen: p => p.overall !== 'none' },
    { ...toggle('sortOverall', 'Sort by overall score', true), showWhen: p => p.overall !== 'none' && p.outputMode === 'scorecard' },
    ...[matching, duplicateNames, ties, field('nameHeader', 'Name column heading'), field('overallHeader', 'Overall score heading', 'Overall Score')]
      .map(spec => ({ ...spec, advanced: true })),
    ...outputFields('Scorecard'),
  ],
  run: runScorecard,
};

function extractFromLine(ctx, p, run) {
  const value = clean(p.firstValue);
  const rowRange = /^\$?([1-9]\d*)(?::\$?([1-9]\d*))?$/.exec(value);
  if (rowRange) {
    const row = rowNumber(rowRange[1]);
    if (rowRange[2] && rowNumber(rowRange[2]) !== row) throw new Error('Choose a single row or column to extract.');
    return run(ctx, { ...p, range: `${row}:${row}`, hasHeader: false });
  }
  const [start, end, extra] = value.split(':');
  if (extra != null) throw new Error('Choose a single row or column to extract.');
  const first = columnStart(clean(start), 1, 'First value');
  const last = end == null ? null : columnStart(clean(end), first.row, 'Last value');
  const includeLastCell = last && /\d$/.test(clean(end));
  if (last && last.col !== first.col && (!includeLastCell || last.row !== first.row)) {
    throw new Error('Choose a single row or column to extract.');
  }
  if (last && (last.row < first.row || last.col < first.col)) throw new Error('The last value must follow the first value.');
  const letter = columnLetter(first.col);
  const range = includeLastCell ? `${addressOf(first.row, first.col)}:${addressOf(last.row, last.col)}` :
    `${addressOf(first.row, first.col)}:${letter}`;
  return run(ctx, { ...p, range, hasHeader: false });
}

const basic = {
  'extract-unique': {
    description: 'Choose values from a row or column and list each distinct value once.',
    newStepParams: { setupMode: 'columns', book: '', destinationMode: 'fixed' },
    shared: ['book', 'sheet', 'ignoreCase', 'ignoreBlank', 'order', 'outputDirection', 'outputHeader', 'overwrite'],
    fields: [cellField('firstValue', 'Source cell, row, or column', 'B4, B4:B100, B4:H4, or 4:4',
      'A first cell reads down its column. Use a row number or a one-row range to read across.')],
    run: extractFromLine,
    summarize: p => p.firstValue ? `Extract unique values from ${p.firstValue}` : '',
  },
  'match-bring-columns': {
    description: 'Fill columns in your report by matching names or IDs to another sheet or saved stats.',
    newStepParams: { ...guidedLookupDefaults, book: '', columnsToBring: [{ start: '', heading: '' }] },
    shared: ['book', 'sheet', 'rightSheet', 'ambiguity', 'replaceFields'],
    fields: [
      cellField('namesStart', 'First name on the report sheet', 'A2', 'Enter the first data cell below the heading.', 'A2'),
      field('lookupBook', 'Lookup workbook alias (optional)', '', 'Blank uses the report workbook.'),
      cellField('lookupNamesStart', 'First name on the lookup sheet', 'B2', 'Enter the first data cell below the heading.', 'A2'),
      rowsField('columnsToBring', 'Columns to bring', 'column', [
        cellField('start', 'Lookup column or first cell', 'F or F2', 'A letter starts on the first lookup name row.'),
        field('heading', 'New heading (optional)', '', 'Blank uses the lookup heading.'),
      ]),
      cellField('matchOutputStart', 'First output cell on the report sheet', 'D2', 'Blank adds columns to the right. The headings go one row above the output.'),
      { ...matching, advanced: true },
    ],
    run: runMatchColumns,
    summarize: p => `Bring lookup columns from ${p.rightSheet || 'a worksheet'} by name`,
  },
  rank: {
    description: 'Rank a score column and put the ranks next to the original rows.',
    newStepParams: { setupMode: 'columns', book: '' },
    shared: ['book', 'sheet', 'ties', 'result', 'replace'],
    fields: [
      cellField('scoreStart', 'Score column or first score', 'C or C2', 'A column letter starts at row 2.'),
      direction,
      cellField('rankStart', 'First rank cell', 'D2', 'Blank adds the rank to the right. The heading goes one row above the ranks.'),
    ],
    run: runRankColumn,
    summarize: p => p.scoreStart ? `Rank scores from ${p.scoreStart}` : '',
  },
};

function onlyWhen(spec, visibility) {
  const condition = spec.showWhen;
  if (typeof condition === 'function') {
    return { ...spec, showWhen: p => Object.entries(visibility).every(([key, value]) => p[key] === value) && condition(p) };
  }
  const rule = condition?.key ? { [condition.key]: condition.values || condition.value } : condition;
  return { ...spec, showWhen: { ...rule, ...visibility } };
}

export function configureWorksheetScoring(action) {
  if (action.id === scorecardAction.id) {
    const placement = ['outputBook', 'outputSheet', 'outputData', 'replace'];
    return { ...action, fields: action.fields.map(spec => spec.section === 'Destination' || placement.includes(spec.key) ?
      onlyWhen(spec, { outputMode: 'scorecard' }) : spec) };
  }
  const config = basic[action.id];
  if (!config) return action;
  const hasGuidedSetup = action.id === 'match-bring-columns';
  const simple = { setupMode: 'columns' };
  const advanced = { setupMode: 'advanced' };
  const existing = action.fields.map(spec => {
    if (config.shared.includes(spec.key) || (action.id === 'extract-unique' && (spec.section === 'Destination' || spec.key.startsWith('destination')))) {
      const shared = spec.key === 'rightSheet' ? { ...spec, label: 'Lookup worksheet' } : spec;
      return hasGuidedSetup ? onlyWhen(shared, { setupMode: ['columns', 'advanced'] }) : shared;
    }
    return onlyWhen(spec, advanced);
  });
  const simpleLabel = action.id === 'extract-unique' ? 'Row, column, or first cell' : 'Column letters and first cells';
  const modes = [['columns', simpleLabel], ['advanced', 'Advanced settings']];
  if (hasGuidedSetup) modes.unshift(['guided', 'Guided setup']);
  const mode = options('setupMode', 'Set up using', modes, 'advanced');
  const primaryKeys = ['book', 'sheet', 'rightSheet'];
  return {
    ...action, ...(hasGuidedSetup ? {
      label: 'Add columns from another report',
      aliases: [...action.aliases || [], 'Match & Bring Columns', 'VLOOKUP', 'XLOOKUP', 'lookup', 'copy columns', 'agent names'],
      validate: p => [...action.validate?.(p) || [], ...validateGuidedLookup(p)],
    } : {}), description: config.description, newStepParams: config.newStepParams,
    fields: [mode, ...existing.filter(spec => primaryKeys.includes(spec.key)),
      ...config.fields.map(spec => ({ ...spec, showWhen: simple })), ...existing.filter(spec => !primaryKeys.includes(spec.key)),
      ...(hasGuidedSetup ? [{ key: 'outputs', raw: true, showWhen: () => false }] : [])],
    summarize: p => hasGuidedSetup && p.setupMode === 'guided' ? guidedLookupSummary(p)
      : p.setupMode === simple.setupMode ? config.summarize(p) : action.summarize?.(p),
    run: (ctx, p) => hasGuidedSetup && p.setupMode === 'guided' ? runGuidedLookup(ctx, p)
      : p.setupMode === simple.setupMode ? config.run(ctx, p, action.run) : action.run(ctx, p),
  };
}
