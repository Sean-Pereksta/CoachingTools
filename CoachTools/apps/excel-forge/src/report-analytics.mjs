import { interpolate, variableKey } from './flow.mjs';
import { applyFormats, tableColumnFormat } from './prepare-match.mjs';
import { comparableDate, compileExpression, emitTable, employeeName, headerIndex, inputTable, keyOf, numeric } from './relational.mjs';

const clean = value => String(value ?? '').trim();
const normalized = value => clean(value).toLowerCase();
const blank = value => value == null || (typeof value === 'string' && !value.trim());
const list = value => (Array.isArray(value) ? value : clean(value).split(/[,\n]/)).map(clean).filter(Boolean);
const sourceNumber = (table, index) => table.rowNumbers?.[index] ?? index + (table.first ?? 1) + 1;
const indexes = (table, value) => list(value).map(name => headerIndex(table.headers, name));
const optionalIndex = (table, value) => clean(value) ? headerIndex(table.headers, value) : -1;
const isIncluded = (expression, table, vars) => clean(expression) ? compileExpression(expression, table.headers, vars) : () => true;

const field = (key, label, value = '', help = '') => ({ key, label, type: 'text', default: value, help });
const number = (key, label, value = '', help = '') => ({ ...field(key, label, value, help), type: 'number' });
const toggle = (key, label, value = false) => ({ ...field(key, label, value), type: 'checkbox' });
const choice = (key, label, value, options) => ({ ...field(key, label, value), type: 'select', options });
const rowField = (key, label, itemLabel, rowFields, help) => ({ ...field(key, label, [], help), type: 'workflowRows', itemLabel, rowFields, raw: true });
const when = (spec, ...types) => ({ ...spec, when: { type: types.length === 1 ? types[0] : types } });
const matchMode = choice('match', 'Matching method', 'case', [['case', 'Text, ignoring case and outer spaces'], ['exact', 'Exact value and data type'], ['name', 'Normalized name']]);
const rankDirection = choice('direction', 'Best value', 'desc', [['desc', 'Higher'], ['asc', 'Lower']]);
const sourceFields = [field('book', 'Source workbook'), field('sheet', 'Source worksheet'), number('headerRow', 'Header row', 1), field('sourceData', 'Or use a named dataset')];
const referenceFields = [field('rightBook', 'Comparison workbook'), field('rightSheet', 'Comparison worksheet'), number('rightHeaderRow', 'Comparison header row', 1), field('rightData', 'Or use a named comparison dataset')];
const outputFields = name => [field('outputBook', 'Output workbook'), field('outputSheet', 'Output worksheet', name), field('outputData', 'Or save as a named dataset'), toggle('replace', 'Replace an existing output')];

function records(value, label, vars) {
  let entries = typeof value === 'string' && /^\{\{\s*[\w.-]+\s*\}\}$/.test(value.trim()) ? interpolate(value.trim(), vars) : value;
  if (typeof entries === 'string' && entries.trim()) {
    try { entries = JSON.parse(entries); }
    catch { throw new Error(`${label} must be a list of settings.`); }
  }
  if (!Array.isArray(entries) || entries.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new Error(`${label} must be a list of settings.`);
  return entries.map(item => Object.fromEntries(Object.entries(item).map(([key, setting]) => [key, ['condition', 'rightCondition', 'expression'].includes(key) ? setting : interpolate(setting, vars)])));
}

function nonnegative(value, label) {
  if (blank(value)) return 0;
  const result = numeric(value);
  if (result == null || result < 0) throw new Error(`${label} must be a nonnegative number.`);
  return result;
}

function numberLimit(value, label) {
  if (blank(value)) return null;
  const result = numeric(value);
  if (result == null) throw new Error(`${label} must be a number.`);
  return result;
}

function referenceInput(p, override = {}) {
  if (![override.rightBook, override.rightSheet, override.rightData, p.rightBook, p.rightSheet, p.rightData].some(value => !blank(value))) {
    throw new Error('Choose a comparison workbook, worksheet, or dataset.');
  }
  const book = override.rightBook || p.rightBook || p.book;
  const sheet = override.rightSheet || p.rightSheet;
  const useDifferentSheet = override.rightBook || override.rightSheet;
  const headerRow = blank(override.rightHeaderRow) ? p.rightHeaderRow : override.rightHeaderRow;
  return { book, sheet, headerRow: blank(headerRow) ? 1 : headerRow, sourceData: override.rightData || (useDifferentSheet ? '' : p.rightData) };
}

function describeSource(ctx, p, table) {
  const worksheet = p.sourceData ? null : ctx.sheet(p.book, p.sheet);
  const sourceLabel = table.sourceLabel || p.sourceData || [p.book, worksheet.name].filter(Boolean).join(' / ');
  const rowSource = index => table.rowSources?.[index] || sourceLabel;
  return { worksheet, sourceLabel, rowSource };
}

const tableFormats = (table, worksheet) => table.headers.map((_header, index) => tableColumnFormat(table, index, worksheet));

function emitAnalyticsTable(ctx, p, result, name) {
  emitTable(ctx, p, result, name);
  applyFormats(ctx, p, result.formats, name);
}

function columnsFor(table, formats) {
  const headers = [...table.headers];
  const rows = table.rows.map(row => [...row]);
  const claimed = new Set();
  const outputColumn = (name, format = null) => {
    const key = normalized(name);
    if (!key || claimed.has(key)) throw new Error(`Choose distinct result column names. "${name}" is used more than once.`);
    claimed.add(key);
    const found = headers.flatMap((header, index) => normalized(header) === key ? [index] : []);
    if (found.length > 1) throw new Error(`More than one existing column is named "${name}".`);
    const column = found.length ? found[0] : headers.push(name) - 1;
    formats[column] = format;
    return column;
  };
  const result = provenance => ({ ...table, headers, rows: rows.map(row => Array.from({ length: headers.length }, (_, index) => row[index] ?? null)), formats, ...provenance });
  return { headers, rows, outputColumn, result };
}

function configuredMetrics(value, vars) {
  const entries = records(value, 'Metrics', vars);
  if (!entries.length) throw new Error('Add at least one metric.');
  return entries;
}

function rankMetric(table, spec, ctx, populationIndex, formats) {
  const type = spec.type || 'rate';
  const population = normalized(spec.population);
  if (population && populationIndex < 0) throw new Error(`Choose a population column for "${spec.name}".`);
  const test = isIncluded(spec.condition, table, ctx.vars);
  const minimum = nonnegative(spec.minimum, `Minimum volume for "${spec.name}"`);
  const volume = optionalIndex(table, spec.volume);
  const source = type === 'value' ? headerIndex(table.headers, spec.value) : -1;
  const expression = type === 'expression' ? compileExpression(spec.expression, table.headers, ctx.vars) : null;
  const numerator = type === 'rate' ? headerIndex(table.headers, spec.numerator) : -1;
  const denominator = type === 'rate' ? headerIndex(table.headers, spec.denominator) : -1;
  if (!['rate', 'value', 'expression'].includes(type)) throw new Error(`Choose a calculation for "${spec.name}".`);
  if (minimum > 0 && volume < 0 && type !== 'rate') throw new Error(`Choose a volume column for "${spec.name}".`);
  const applies = row => (!population || population === normalized(row[populationIndex])) && test(row);
  const measure = row => {
    const count = numeric(row[numerator]);
    const opportunities = numeric(row[denominator]);
    const value = type === 'rate' ? count == null || opportunities == null || opportunities <= 0 ? null : count / opportunities : numeric(expression ? expression(row) : row[source]);
    return { value: Number.isFinite(value) ? value : null, count, opportunities, volume: volume >= 0 ? numeric(row[volume]) : opportunities };
  };
  const format = type === 'rate' ? '0.0%' : formats[source] ?? null;
  return { applies, measure, population, minimum, type, format, ties: spec.ties || 'competition', direction: spec.direction === 'asc' ? 1 : -1, teamCalculation: spec.teamCalculation || 'average' };
}

export function rankValues(eligible, config) {
  eligible.sort((left, right) => config.direction * (left.value - right.value) || left.index - right.index);
  let dense = 0;
  let competition = 0;
  return eligible.map((entry, index) => {
    if (index === 0 || entry.value !== eligible[index - 1].value) {
      dense++;
      competition = index + 1;
    }
    const rank = config.ties === 'dense' ? dense : config.ties === 'ordinal' ? index + 1 : competition;
    return { ...entry, rank };
  });
}

function teamMeasure(values, config) {
  if (!values.length) return { value: null, volume: null };
  if (config.type === 'rate') {
    const opportunities = values.reduce((sum, entry) => sum + entry.opportunities, 0);
    const count = values.reduce((sum, entry) => sum + entry.count, 0);
    const value = count / opportunities;
    return { value: Number.isFinite(value) ? value : null, volume: Number.isFinite(opportunities) ? opportunities : null };
  }
  const sum = values.reduce((total, entry) => total + entry.value, 0);
  const value = config.teamCalculation === 'sum' ? sum : sum / values.length;
  return { value: Number.isFinite(value) ? value : null, volume: values.length };
}

function calculateAndRank(ctx, p) {
  const table = inputTable(ctx, p);
  const origin = describeSource(ctx, p, table);
  const formats = tableFormats(table, origin.worksheet);
  const output = columnsFor(table, [...formats]);
  const populationIndex = optionalIndex(table, p.population);
  const grouping = [...new Set([...indexes(table, p.groups), ...(populationIndex >= 0 ? [populationIndex] : [])])];
  const groups = new Map();
  table.rows.forEach((row, index) => {
    const values = grouping.map(column => row[column] ?? null);
    const key = keyOf(values.map((value, index) => grouping[index] === populationIndex ? normalized(value) : value));
    if (!groups.has(key)) groups.set(key, { values, entries: [], summary: [] });
    groups.get(key).entries.push({ row, index });
  });

  const definitions = new Map();
  for (const spec of configuredMetrics(p.metrics, ctx.vars)) {
    const name = clean(spec.name);
    if (!name) throw new Error('Give each metric a name.');
    const key = normalized(name);
    if (!definitions.has(key)) definitions.set(key, { name, rules: [] });
    definitions.get(key).rules.push(rankMetric(table, spec, ctx, populationIndex, formats));
  }

  const teamHeaders = grouping.map(column => table.headers[column]);
  const teamFormats = grouping.map(column => formats[column]);
  for (const { name, rules } of definitions.values()) {
    const orderedRules = [...rules].sort((left, right) => Number(Boolean(right.population)) - Number(Boolean(left.population)));
    const format = rules.every(rule => rule.format === rules[0].format) ? rules[0].format : null;
    const resultColumn = output.outputColumn(name, format);
    const rankColumn = output.outputColumn(`${name} Rank`);
    const teamColumn = p.includeTeam ? output.outputColumn(`${name} Team`, format) : -1;
    teamHeaders.push(name, `${name} Volume`);
    teamFormats.push(format, null);
    for (const group of groups.values()) {
      const buckets = new Map();
      for (const { row, index } of group.entries) {
        output.rows[index][resultColumn] = null;
        output.rows[index][rankColumn] = null;
        if (teamColumn >= 0) output.rows[index][teamColumn] = null;
        const config = orderedRules.find(rule => rule.applies(row));
        if (!config) continue;
        if (!buckets.has(config)) buckets.set(config, { eligible: [], all: [], members: [] });
        const bucket = buckets.get(config);
        bucket.members.push(index);
        const measurement = config.measure(row);
        const { value, volume } = measurement;
        if (value == null) continue;
        output.rows[index][resultColumn] = value;
        const entry = { ...measurement, index };
        bucket.all.push(entry);
        if (!config.minimum || (volume != null && volume >= config.minimum)) bucket.eligible.push(entry);
      }
      const needsSummary = p.teamOutputData || p.teamOutputSheet;
      if (needsSummary && buckets.size > 1) throw new Error(`"${name}" uses multiple calculation rules in one team group. Group by a column that separates these populations to save team summaries.`);
      let summary = { value: null, volume: null };
      for (const [config, bucket] of buckets) {
        for (const { index, rank } of rankValues(bucket.eligible, config)) output.rows[index][rankColumn] = rank;
        if (teamColumn >= 0 || needsSummary) summary = teamMeasure(bucket.all, config);
        if (teamColumn >= 0) {
          for (const index of bucket.members) output.rows[index][teamColumn] = summary.value;
        }
      }
      group.summary.push(summary.value, summary.volume);
    }
  }

  const teamRows = [...groups.values()].map(({ values, summary }) => [...values, ...summary]);
  if (p.teamOutputData || p.teamOutputSheet) {
    if (p.outputData && p.teamOutputData === p.outputData) throw new Error('Give the rep results and team results different dataset names.');
    if (!p.outputData && !p.teamOutputData && normalized(p.teamOutputSheet) === normalized(p.outputSheet)) throw new Error('Give the rep results and team results different worksheet names.');
    if (new Set(teamHeaders.map(normalized)).size !== teamHeaders.length) throw new Error('Use distinct group column and metric names for the team results.');
    emitAnalyticsTable(ctx, { ...p, destinationMode: 'legacy', outputData: p.teamOutputData, outputSheet: p.teamOutputSheet }, { headers: teamHeaders, rows: teamRows, formats: teamFormats }, 'Team metrics');
  }
  const rowNumbers = table.rows.map((_row, index) => sourceNumber(table, index));
  const rowSources = table.rows.map((_row, index) => origin.rowSource(index));
  emitAnalyticsTable(ctx, p, output.result({ rowNumbers, rowSources, sourceLabel: origin.sourceLabel }), 'Ranked metrics');
  return `Calculated ${definitions.size} ${definitions.size === 1 ? 'metric' : 'metrics'} for ${table.rows.length} reps across ${groups.size} ${groups.size === 1 ? 'group' : 'groups'}.`;
}

function rowKey(row, columns, mode) {
  const values = columns.map(index => row[index]);
  if (values.some(blank)) return null;
  const cleaned = values.map(value => mode === 'name' ? employeeName(value) : mode === 'case' ? normalized(value) : value);
  return cleaned.some(blank) ? null : keyOf(cleaned);
}

function lookup(table, columns, mode, included = () => true) {
  const groups = new Map();
  const keys = table.rows.map((row, index) => {
    if (!included(row)) return null;
    const key = rowKey(row, columns, mode);
    if (key != null) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(index);
    }
    return key;
  });
  return { keys, groups };
}

function matchColumns(left, right, leftKeys, rightKeys) {
  const leftColumns = indexes(left, leftKeys);
  const rightColumns = indexes(right, rightKeys);
  if (!leftColumns.length || leftColumns.length !== rightColumns.length) throw new Error('Choose the same number of match columns on both sides.');
  return [leftColumns, rightColumns];
}

function comparePeriods(ctx, p) {
  const current = inputTable(ctx, p);
  const priorInput = referenceInput(p);
  const prior = inputTable(ctx, priorInput);
  const currentOrigin = describeSource(ctx, p, current);
  const priorOrigin = describeSource(ctx, priorInput, prior);
  const currentFormats = tableFormats(current, currentOrigin.worksheet);
  const priorFormats = tableFormats(prior, priorOrigin.worksheet);
  const [leftColumns, rightColumns] = matchColumns(current, prior, p.leftKeys, p.rightKeys);
  const left = lookup(current, leftColumns, p.match);
  const right = lookup(prior, rightColumns, p.match);
  const output = columnsFor(current, [...currentFormats]);
  const status = output.outputColumn('Period Match');
  const metrics = configuredMetrics(p.metrics, ctx.vars).map(spec => {
    const now = headerIndex(current.headers, spec.current || spec.name);
    const then = headerIndex(prior.headers, spec.prior || spec.current || spec.name);
    const name = clean(spec.name) || current.headers[now];
    const format = currentFormats[now] ?? priorFormats[then];
    return {
      now, then, goal: numberLimit(spec.goal, `Goal for "${name}"`), goalColumn: optionalIndex(current, spec.goalColumn),
      threshold: nonnegative(spec.threshold, `Trend threshold for "${name}"`), direction: spec.direction === 'asc' ? -1 : 1,
      previous: output.outputColumn(`${name} Prior`, priorFormats[then] ?? format), change: output.outputColumn(`${name} Change`, format),
      trend: output.outputColumn(`${name} Trend`), gap: output.outputColumn(`${name} Goal Gap`, format),
    };
  });

  const counts = { matched: 0, missingPrior: 0, missingCurrent: 0, flagged: 0 };
  const rowNumbers = current.rows.map((_row, index) => sourceNumber(current, index));
  const rowSources = current.rows.map((_row, index) => currentOrigin.rowSource(index));
  function writeComparison(result, present, earlier, state) {
    result[status] = state;
    for (const metric of metrics) {
      const now = numeric(present?.[metric.now]);
      const then = numeric(earlier?.[metric.then]);
      const goal = metric.goalColumn >= 0 ? numeric(present?.[metric.goalColumn]) ?? metric.goal : metric.goal;
      const delta = now == null || then == null ? null : now - then;
      const change = Number.isFinite(delta) ? delta : null;
      const tolerance = metric.threshold + Number.EPSILON * Math.max(Math.abs(now), Math.abs(then), metric.threshold);
      const flat = Math.abs(change) <= tolerance;
      const trend = change == null ? null : flat ? 'Flat' : change * metric.direction > 0 ? 'Improving' : 'Declining';
      result[metric.previous] = then;
      result[metric.change] = change;
      result[metric.trend] = trend;
      const gap = now == null || goal == null ? null : now - goal;
      result[metric.gap] = Number.isFinite(gap) ? gap : null;
    }
  }
  current.rows.forEach((row, index) => {
    const key = left.keys[index];
    const matches = right.groups.get(key) || [];
    if (key == null) {
      counts.flagged++;
      writeComparison(output.rows[index], row, null, 'Missing match key');
    } else if (left.groups.get(key).length > 1 || matches.length > 1) {
      counts.flagged++;
      writeComparison(output.rows[index], row, null, 'Ambiguous match key');
    } else if (!matches.length) {
      counts.missingPrior++;
      writeComparison(output.rows[index], row, null, 'Missing prior');
    } else {
      counts.matched++;
      writeComparison(output.rows[index], row, prior.rows[matches[0]], 'Matched');
    }
  });
  if (p.includePriorOnly) prior.rows.forEach((row, index) => {
    const key = right.keys[index];
    if (left.groups.has(key)) return;
    const result = Array(current.headers.length).fill(null);
    leftColumns.forEach((column, position) => { result[column] = row[rightColumns[position]]; });
    const state = key == null ? 'Missing prior match key' : right.groups.get(key).length > 1 ? 'Ambiguous prior match key' : 'Missing current';
    if (state === 'Missing current') counts.missingCurrent++;
    else counts.flagged++;
    writeComparison(result, null, row, state);
    output.rows.push(result);
    rowNumbers.push(sourceNumber(prior, index));
    rowSources.push(priorOrigin.rowSource(index));
  });
  if (counts.flagged) ctx.warn(`${counts.flagged} period ${counts.flagged === 1 ? 'record has a' : 'records have'} missing or ambiguous match keys.`);
  if (clean(p.storeAs)) ctx.vars[variableKey(p.storeAs)] = counts;
  emitAnalyticsTable(ctx, p, output.result({ rowNumbers, rowSources, sourceLabel: currentOrigin.sourceLabel }), 'Period comparison');
  return `${counts.matched} matched, ${counts.missingPrior} missing prior, ${counts.missingCurrent} missing current, ${counts.flagged} flagged.`;
}

const reviewHeaders = ['Source', 'Source row', 'Issue', 'Key / field', 'Reason', 'Candidate rows'];
const auditChecks = ['missing', 'duplicate', 'number', 'date', 'one-of', 'unmatched', 'condition'];

function validDate(value) {
  if (comparableDate(value) == null) return false;
  if (value instanceof Date) return true;
  const calendarDate = value.slice(0, 10);
  const date = new Date(`${calendarDate}T00:00:00.000Z`);
  return Number.isFinite(+date) && date.toISOString().startsWith(calendarDate);
}

function exceptionCheck(ctx, p, table, check, origin, add) {
  const type = check.type;
  if (!auditChecks.includes(type)) throw new Error(`Unknown exception check "${type || ''}".`);
  const eligible = isIncluded(check.condition, table, ctx.vars);
  const columns = indexes(table, check.columns || check.field);
  const labels = columns.map(index => table.headers[index]);
  const label = labels.join(', ');
  const reason = clean(check.reason);
  if (type !== 'condition' && !columns.length) throw new Error('Choose at least one column for every exception check.');
  if (type === 'condition' && !clean(check.condition)) throw new Error('Enter a condition for the custom exception check.');
  const mode = check.match || 'case';
  const minimum = type === 'number' ? numberLimit(check.min, 'Minimum valid value') : null;
  const maximum = type === 'number' ? numberLimit(check.max, 'Maximum valid value') : null;
  if (minimum != null && maximum != null && minimum > maximum) throw new Error('Minimum valid value cannot exceed the maximum.');
  const accepted = new Set(list(check.values).map(normalized));
  if (type === 'one-of' && !accepted.size) throw new Error('Enter one or more allowed values.');
  const observed = type === 'unmatched' ? optionalIndex(table, check.field) : -1;
  let comparison;
  if (type === 'unmatched') {
    const reference = inputTable(ctx, referenceInput(p, check));
    const [, comparisonColumns] = matchColumns(table, reference, check.columns, check.rightKeys || p.rightKeys || check.columns);
    comparison = lookup(reference, comparisonColumns, mode, isIncluded(check.rightCondition, reference, ctx.vars)).groups;
  }
  const duplicates = new Map();
  table.rows.forEach((row, index) => {
    if (!eligible(row)) return;
    const rowNumber = sourceNumber(table, index);
    const flag = (issue, field, detail, candidates = null) => add(index, issue, field, reason || detail, candidates);
    if (type === 'condition') {
      flag('Custom condition', label, 'The configured condition was met.');
    } else if (type === 'duplicate') {
      const key = rowKey(row, columns, mode);
      if (key == null) return;
      if (!duplicates.has(key)) duplicates.set(key, []);
      duplicates.get(key).push({ index, rowNumber, source: origin.rowSource(index) });
    } else if (type === 'unmatched') {
      if (observed >= 0 && blank(row[observed])) return;
      const key = rowKey(row, columns, mode);
      if (!comparison.has(key)) {
        const observedField = observed >= 0 ? table.headers[observed] : '';
        const detail = key == null ? 'A required matching key is missing.' : observedField ? `${observedField} has a value but no matching source record.` : 'No matching reference record was found.';
        flag('Unmatched', observedField || label, detail);
      }
    } else {
      for (const column of columns) {
        const value = row[column];
        const name = table.headers[column];
        if (blank(value)) {
          if (type === 'missing') flag('Missing field', name, 'Required value is missing.');
          continue;
        }
        if (type === 'number') {
          const measured = numeric(value);
          if (measured == null) flag('Invalid value', name, `Expected a number. Found "${clean(value).slice(0, 120)}".`);
          else if ((minimum != null && measured < minimum) || (maximum != null && measured > maximum)) flag('Invalid value', name, `${measured} is outside the allowed bounds (${minimum ?? 'no minimum'} to ${maximum ?? 'no maximum'}).`);
        } else if (type === 'date' && !validDate(value)) flag('Invalid value', name, `Expected an Excel date or ISO date. Found "${clean(value).slice(0, 120)}".`);
        else if (type === 'one-of' && !accepted.has(normalized(value))) flag('Invalid value', name, `"${clean(value).slice(0, 120)}" is outside the allowed values.`);
      }
    }
  });
  for (const rows of duplicates.values()) {
    if (rows.length < 2) continue;
    const mixedSources = rows.some(row => row.source !== rows[0].source);
    const sample = rows.slice(0, 50).map(row => mixedSources ? `${row.source}, row ${row.rowNumber}` : row.rowNumber);
    const candidates = sample.join(mixedSources ? ' · ' : ', ') + (rows.length > 50 ? ` and ${rows.length - 50} more` : '');
    for (const { index } of rows) add(index, 'Duplicate key', label, reason || `${rows.length} rows share this key.`, candidates);
  }
}

async function findReviewExceptions(ctx, p) {
  const checks = records(p.checks, 'Checks', ctx.vars);
  const matchReviews = list(p.matchReviewData);
  if (!checks.length && !matchReviews.length) throw new Error('Add a check or choose a match review dataset.');
  const rows = [];
  for (const name of matchReviews) {
    if (!Object.hasOwn(ctx.data, name)) throw new Error(`Match review dataset "${name}" does not exist.`);
    const review = ctx.data[name];
    const positions = reviewHeaders.map(column => headerIndex(review.headers, column));
    for (const row of review.rows) rows.push(positions.map(position => row[position] ?? null));
  }
  if (checks.length) {
    const table = inputTable(ctx, p);
    const origin = describeSource(ctx, p, table);
    const add = (index, issue, field, reason, candidates) => rows.push([origin.rowSource(index), sourceNumber(table, index), issue, field, reason, candidates ?? null]);
    for (const check of checks) exceptionCheck(ctx, p, table, check, origin, add);
  }
  rows.sort((left, right) => clean(left[0]).localeCompare(clean(right[0])) || left[1] - right[1]);
  const counts = { total: rows.length, missing: 0, duplicate: 0, invalid: 0, unmatched: 0, ambiguous: 0, other: 0 };
  for (const row of rows) {
    const issue = normalized(row[2]);
    const type = ['missing', 'duplicate', 'invalid', 'unmatched', 'ambiguous'].find(kind => issue.startsWith(kind)) || 'other';
    counts[type]++;
  }
  const summary = `${counts.total} ${counts.total === 1 ? 'exception' : 'exceptions'} found.`;
  if (rows.length && p.review) {
    const approved = await ctx.prompt({ kind: 'review', title: 'Review report exceptions', description: summary, headers: reviewHeaders, rows: rows.slice(0, 3200), totalRows: rows.length, paginate: true });
    if (!approved) throw new Error('Exception review was declined.');
  }
  if (clean(p.storeAs)) ctx.vars[variableKey(p.storeAs)] = counts;
  if (rows.length) ctx.warn(summary);
  emitTable(ctx, p, { headers: reviewHeaders, rows }, 'Report exceptions');
  return summary;
}

const metrics = rowField('metrics', 'Metrics to calculate and rank', 'metric', [
  field('name', 'Metric name'), field('population', 'Population value', '', 'For example, Retail or Referral. Blank applies across populations.'),
  choice('type', 'Calculate from', 'rate', [['rate', 'Rate from raw counts'], ['value', 'Existing value column'], ['expression', 'Expression']]),
  when(field('numerator', 'Numerator column'), 'rate'), when(field('denominator', 'Denominator column'), 'rate'),
  when(field('value', 'Metric column'), 'value'), when(field('expression', 'Calculation expression', '', 'Use column names in brackets, for example [Sales] - [Returns].'), 'expression'),
  field('volume', 'Volume column', '', 'A rate uses its denominator when this is blank.'), number('minimum', 'Minimum volume for rank', 0), rankDirection,
  choice('ties', 'Tie handling', 'competition', [['competition', 'Competition (1, 1, 3)'], ['dense', 'Dense (1, 1, 2)'], ['ordinal', 'Source row order (1, 2, 3)']]),
  when(choice('teamCalculation', 'Team calculation', 'average', [['average', 'Average'], ['sum', 'Sum']]), 'value', 'expression'),
  field('condition', 'Additional eligibility condition', '', 'For example, [Active] = TRUE.'),
], 'Add multiple definitions with the same metric name to calculate it differently across populations.');
metrics.ordered = true;

const comparisonMetrics = rowField('metrics', 'Metrics to compare', 'metric', [
  field('name', 'Metric name'), field('current', 'Current metric column'), field('prior', 'Prior metric column', '', 'Blank uses the current column name.'),
  field('goal', 'Goal', '', 'Examples include 0.75 and 75%.'), field('goalColumn', 'Goal column', '', 'A populated row goal takes precedence over the fixed goal. Subject to the current report.'),
  rankDirection, field('threshold', 'Flat trend within', 0, 'Examples include 0.01 and 1%.'),
], 'Adds prior value, change, trend, and goal gap for each metric.');

const checks = rowField('checks', 'Exception checks', 'check', [
  choice('type', 'Check for', 'missing', [['missing', 'Missing field'], ['duplicate', 'Duplicate key'], ['number', 'Invalid number or out of range'], ['date', 'Invalid date'], ['one-of', 'Value outside allowed list'], ['unmatched', 'Missing matching source record'], ['condition', 'Custom condition']]),
  field('columns', 'Columns or match keys', '', 'Use comma-separated columns.'),
  when(field('field', 'Only check when this field has a value', '', 'For example, Caller Name. Zero counts as a value.'), 'unmatched'),
  when(field('min', 'Minimum valid value'), 'number'), when(field('max', 'Maximum valid value'), 'number'),
  when(field('values', 'Allowed values', '', 'Use commas between accepted values.'), 'one-of'),
  ...referenceFields.map(spec => when(spec, 'unmatched')),
  when(field('rightKeys', 'Reference match keys'), 'unmatched'), when(matchMode, 'duplicate', 'unmatched'),
  when(field('rightCondition', 'Only count reference rows meeting this condition', '', 'For example, [Item] = "Caller Name".'), 'unmatched'),
  field('condition', 'Only check rows meeting this condition', '', 'For example, [Population] = "Retail".'), field('reason', 'Custom review reason'),
], 'Add checks for separate fields or evidence sources and review all results together.');

export const reportAnalyticsActions = [
  {
    id: 'calculate-rank', label: 'Calculate & Rank', category: 'Reports',
    description: 'Calculate multiple metrics and rank eligible reps within their teams. Team rates use summed raw counts.',
    fields: [...sourceFields, field('population', 'Population column', '', 'For example, Report Type. Ranking separates these populations.'), field('groups', 'Group by columns', 'Team'),
      metrics, toggle('includeTeam', 'Add team metric columns to the rep report', true), field('teamOutputData', 'Save team summary dataset'), field('teamOutputSheet', 'Or write team summary to a worksheet'), ...outputFields('Ranked metrics')],
    run: calculateAndRank,
  },
  {
    id: 'compare-periods', label: 'Compare Reports', aliases: ['Compare Periods'], category: 'Reports',
    description: 'Match records across current and prior reports, then show changes, trends, and distance from goal.',
    fields: [...sourceFields, ...referenceFields, field('leftKeys', 'Current match keys', 'Rep ID'), field('rightKeys', 'Prior match keys', 'Rep ID'), matchMode,
      comparisonMetrics, toggle('includePriorOnly', 'Include reps present only in the prior report', true), field('storeAs', 'Save match counts to a variable'), ...outputFields('Period comparison')],
    run: comparePeriods,
  },
  {
    id: 'find-review-exceptions', label: 'Find & Review Exceptions', category: 'Reports',
    description: 'List missing fields, duplicate keys, unmatched records, and invalid values in one review.',
    fields: [...sourceFields, checks, field('matchReviewData', 'Include match review datasets', '', 'Use commas for multiple datasets.'), toggle('review', 'Pause the flow to review exceptions', true),
      field('storeAs', 'Save exception counts to a variable'), ...outputFields('Report exceptions')],
    run: findReviewExceptions,
  },
];
