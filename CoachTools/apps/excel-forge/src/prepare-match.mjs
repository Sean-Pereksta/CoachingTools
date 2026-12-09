import { area, field, options, outputFields, rightSource, source, toggle, whole } from './relational.mjs';
import { buildPass, comparableDate, compileExpression, dataValue, emitTable, headerIndex, indexOfKey, inputTable, numeric, readTable, sheetName, writeSheet } from './relational.mjs';
import { interpolate } from './flow.mjs';

const trim = value => String(value ?? '').trim();
const folded = value => trim(value).normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();
const missing = value => value == null || typeof value === 'string' && !value.trim();
const rules = value => Array.isArray(value) ? value : String(value ?? '').split(/\r?\n/).map(trim).filter(Boolean);
const output = (name, dataset) => outputFields(name).map(item => item.key === 'outputData' ? { ...item, default: dataset } : item);
const recognizedTypes = ['keep', 'text', 'number', 'integer', 'percent', 'date', 'boolean'];
const knownHeading = /^(?:(?:rep|agent|associate|employee|supervisor|team|department|market|region|manager|customer|member|order|product|item)\b|id$|name$|date\b|week\b|.*\b(?:opportunities|appointments|rate|count|score)$)/i;
const defaultTotal = /^(?:grand\s+|overall\s+|report\s+|team\s+)?(?:sub[ -]?)?totals?(?:\s+(?:for|of)\s+.+|\s+(?:records|rows|results)\s*:?\s*\d+|\s*:\s*)?$/i;
const defaultFooter = /^(?:end of (?:the )?report\b|(?:report )?generated\b|(?:report )?printed\b|run date\b|confidential\b|page\s+\d+(?:\s+of\s+\d+)?\s*$)/i;

function findColumn(headers, selector, optional = false) {
  try {
    return headerIndex(headers, selector);
  } catch (error) {
    if (optional && error.message.includes('was not found')) return null;
    throw error;
  }
}

function parsePrepareColumns(value) {
  return rules(value).map(rule => {
    if (typeof rule === 'object' && rule) {
      const column = { source: trim(rule.source), name: trim(rule.name), type: trim(rule.type) || 'keep', optional: Boolean(rule.optional) };
      if (!column.source || !recognizedTypes.includes(column.type)) throw new Error('Each prepared column needs a source header and a supported data type.');
      return column;
    }
    const body = trim(rule);
    const typed = body.match(/\s*:\s*(keep|text|number|integer|percent|date|boolean)\s*$/i);
    const [selector, name] = (typed ? body.slice(0, typed.index) : body).split(/\s*=>\s*/);
    const optional = selector.endsWith('?');
    const source = trim(optional ? selector.slice(0, -1) : selector);
    if (!source) throw new Error('Each prepared column needs a source header.');
    return { source, name: trim(name), type: typed?.[1].toLowerCase() || 'keep', optional };
  });
}

const namedAliases = selector => String(selector).split('|').map(trim).filter(value => value && !/^[#~/]/.test(value));

function detectPreparedHeader(sheet, mappings, scanRows) {
  const limit = Number(scanRows ?? 200);
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) throw new Error('Look for the header in 1 to 5,000 rows.');
  const selectors = mappings.map(mapping => ({ aliases: namedAliases(mapping.source).map(folded), optional: mapping.optional }));
  const canonical = new Map(selectors.flatMap(({ aliases }, index) => aliases.map(alias => [alias, index])));
  let best = null;
  for (let number = 1; number <= Math.min(limit, sheet.rowCount); number++) {
    const entries = [];
    sheet.getRow(number).eachCell(cell => {
      if (cell.isMerged && cell.master !== cell) return;
      const value = dataValue(cell.value);
      if (!missing(value)) entries.push(value);
    });
    if (!entries.length) continue;
    const textEntries = entries.filter(value => typeof value === 'string' && numeric(value) == null && !/^(?:true|false)$/i.test(value));
    if (!textEntries.length) continue;
    const labels = new Set(textEntries.map(folded));
    const count = selectors.reduce((total, { aliases, optional }) =>
      total + (aliases.some(alias => labels.has(alias)) ? optional ? 1 : 2 : 0), 0);
    const hints = textEntries.filter(value => knownHeading.test(trim(value))).length;
    const shape = labels.size * 2 + hints * 4 - (entries.length - textEntries.length) * 2 - Math.log2(number + 1);
    const matchedLayout = textEntries.map(value => canonical.get(folded(value))).filter(index => index != null);
    const signature = JSON.stringify(matchedLayout.length > 1 ? matchedLayout : textEntries.map(folded));
    if (!best || count > best.count || count === best.count && signature !== best.signature && shape > best.shape) {
      best = { number, count, shape, signature };
    }
  }
  if (!best) throw new Error(`No header could be detected in the first ${limit} rows of "${sheet.name}". Enter its row number or expand the search.`);
  return best.number;
}

function columnProjection(headers, mappings, keepOtherColumns) {
  const columns = mappings.map(mapping => {
    const index = findColumn(headers, mapping.source, mapping.optional);
    return { ...mapping, index, name: mapping.name || headers[index] || namedAliases(mapping.source)[0] || mapping.source };
  });
  if (!mappings.length || keepOtherColumns) {
    const assigned = new Set(columns.map(column => column.index));
    headers.forEach((name, index) => {
      if (!assigned.has(index)) columns.push({ name, index, source: name, type: 'keep' });
    });
  }
  const seen = new Set();
  for (const column of columns) {
    const key = folded(column.name);
    if (seen.has(key)) throw new Error(`Prepared column "${column.name}" appears more than once. Rename one of the columns.`);
    seen.add(key);
  }
  return columns;
}

function dateText(value, date1904) {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 2_958_466) {
    const days = Math.floor(value);
    if (!date1904 && days === 60) return null;
    const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, days < 60 ? 31 : 30);
    const time = epoch + days * 86_400_000;
    const date = new Date(time).toISOString();
    return date.length === 24 ? date.slice(0, 10) : null;
  }
  const text = trim(value);
  const american = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const canonical = american ? `${american[3]}-${american[1].padStart(2, '0')}-${american[2].padStart(2, '0')}` : text;
  if (value instanceof Date) {
    const time = comparableDate(value);
    return time == null ? null : value.toISOString().slice(0, 10);
  }
  const date = canonical.slice(0, 10);
  const dateOnly = comparableDate(date);
  if (dateOnly == null || comparableDate(canonical) == null) return null;
  return new Date(dateOnly).toISOString().slice(0, 10) === date ? date : null;
}

function converted(value, type, cell, date1904) {
  if (missing(value)) return null;
  if (type === 'keep') return value;
  if (type === 'text') {
    if (value instanceof Date) return dateText(value, date1904);
    const numberMask = trim(cell?.numFmt?.split(';')[0]);
    if (Number.isSafeInteger(value) && value >= 0 && /^0{2,30}$/.test(numberMask)) return String(value).padStart(numberMask.length, '0');
    return trim(value);
  }
  if (type === 'date') {
    const date = dateText(value, date1904);
    return date == null ? null : new Date(`${date}T00:00:00Z`);
  }
  if (type === 'boolean') {
    const text = folded(value);
    return ['true', 'yes', '1'].includes(text) ? true : ['false', 'no', '0'].includes(text) ? false : null;
  }
  const cleaned = typeof value === 'string' ? value.trim().replace(/^([+-]?)\$([\d.,]+%?)$/, '$1$2') : value;
  const ungrouped = typeof cleaned === 'string' && /^[-+]?\d{1,3}(?:,\d{3})+(?:\.\d+)?%?$/.test(cleaned) ? cleaned.replaceAll(',', '') : cleaned;
  const number = numeric(ungrouped);
  return type === 'integer' && !Number.isSafeInteger(number) ? null : number;
}

function reviewHeaders(headers, columns) {
  const mapped = new Map(columns.filter(column => column.index != null).map(column => [column.index, column]));
  return headers.flatMap((header, index) => {
    if (header === `Column ${index + 1}`) return [];
    const column = mapped.get(index);
    return [[index, new Set([header, column?.name, ...namedAliases(column?.source ?? '')].filter(Boolean).map(folded))]];
  });
}

function repeatedHeader(row, headings) {
  let matched = 0;
  for (const [index, aliases] of headings) {
    if (missing(row[index])) continue;
    if (!aliases.has(folded(row[index]))) return false;
    matched++;
  }
  return headings.length > 0 && matched >= Math.min(2, headings.length);
}

function labelMatch(label, custom) {
  return custom.some(prefix => label === prefix || label.startsWith(`${prefix} `) || label.startsWith(`${prefix}:`));
}

export function applyFormats(ctx, p, formats, name) {
  if (p.outputData || (p.destinationMode && p.destinationMode !== 'legacy') || !formats.some(Boolean)) return;
  const sheet = ctx.sheet(p.outputBook || p.book, p.outputSheet || name);
  sheet.eachRow((row, number) => {
    if (number === 1) return;
    row.eachCell((cell, column) => {
      if (formats[column - 1]) cell.numFmt = formats[column - 1];
    });
  });
}

export function tableColumnFormat(table, index, worksheet) {
  if (index == null) return null;
  if (table.formats) return table.formats[index] ?? null;
  if (!worksheet) return null;
  const format = worksheet.getColumn(index + 1).numFmt;
  if (format) return format;
  const samples = new Set();
  for (const number of table.rowNumbers?.slice(0, 100) || []) {
    const cell = worksheet.getRow(number).findCell(index + 1);
    const value = dataValue(cell?.value);
    if (typeof value === 'number' || value instanceof Date) samples.add(cell.numFmt || null);
    if (samples.size > 1) return null;
  }
  return samples.values().next().value ?? null;
}

function preparedFormat(column, table, worksheet) {
  if (column.type === 'percent') return '0.0%';
  if (column.type === 'date') return 'yyyy-mm-dd';
  return column.type === 'keep' ? tableColumnFormat(table, column.index, worksheet) : null;
}

function runPrepareReport(ctx, p) {
  const mappings = parsePrepareColumns(p.columns);
  const worksheet = p.sourceData ? null : ctx.sheet(p.book, p.sheet);
  const date1904 = worksheet?.workbook?.properties?.date1904;
  const headerRow = worksheet && Number(p.headerRow) === 0 ? detectPreparedHeader(worksheet, mappings, p.headerSearchRows) : p.headerRow;
  const table = worksheet ? readTable(worksheet, headerRow) : inputTable(ctx, p);
  const columns = columnProjection(table.headers, mappings, p.keepOtherColumns);
  const repeated = p.skipRepeated ? reviewHeaders(table.headers, columns) : [];
  const totalLabels = rules(p.totalLabels).map(folded);
  const footerLabels = rules(p.footerLabels).map(folded);
  const sourceLabel = table.sourceLabel || (worksheet ? `${p.book} / ${worksheet.name}` : p.sourceData);
  const rows = [];
  const rowNumbers = [];
  const rowSources = [];
  const invalid = new Map();
  let skipped = 0;
  for (const [index, row] of table.rows.entries()) {
    const label = folded(row.find(value => !missing(value)));
    const footer = defaultFooter.test(label) || labelMatch(label, footerLabels);
    if (footer && p.excludeFooters && p.stopAtFooter) {
      skipped += table.rows.length - index;
      break;
    }
    if (footer && p.excludeFooters || p.excludeTotals && (defaultTotal.test(label) || labelMatch(label, totalLabels)) ||
        repeatedHeader(row, repeated)) {
      skipped++;
      continue;
    }
    const rowNumber = table.rowNumbers?.[index] ?? index + 2;
    const output = columns.map(column => {
      if (column.index == null) return null;
      const value = row[column.index];
      const cell = column.type === 'text' ? worksheet?.getRow(rowNumber).findCell(column.index + 1) : null;
      const result = converted(value, column.type, cell, date1904);
      if (result == null && !missing(value)) invalid.set(column.name, (invalid.get(column.name) || 0) + 1);
      return result;
    });
    rows.push(output);
    rowNumbers.push(rowNumber);
    rowSources.push(table.rowSources?.[index] || sourceLabel);
  }
  const result = {
    headers: columns.map(column => column.name),
    formats: columns.map(column => preparedFormat(column, table, worksheet)),
    rows, rowNumbers, rowSources, sourceLabel, first: table.first,
    preparation: { headerRow: table.first, skipped, invalid: Object.fromEntries(invalid) },
  };
  emitTable(ctx, p, result, 'Prepared report');
  applyFormats(ctx, p, result.formats, 'Prepared report');
  if (invalid.size) ctx.warn(`Left invalid values blank in ${[...invalid].map(([name, count]) => `${name} (${count})`).join(', ')}.`);
  return result;
}

function parseMatchRules(value) {
  return rules(value).map(rule => {
    if (typeof rule === 'object' && rule) {
      return { mode: trim(rule.mode) || 'case', left: trim(rule.left), right: trim(rule.right), optional: Boolean(rule.optional) };
    }
    const match = trim(rule).match(/^(?:(case|exact|name)(\?)?\s*:\s*)?(.+?)\s*=>\s*(.+)$/i);
    if (!match) throw new Error('Enter one matching rule per line, such as case: Rep ID => Employee ID.');
    return { mode: match[1]?.toLowerCase() || 'case', optional: Boolean(match[2]), left: trim(match[3]), right: trim(match[4]) };
  });
}

function parseMatchFields(value, vars) {
  return rules(value).map(rule => {
    if (typeof rule === 'object' && rule) {
      const populations = interpolate(rule.populations, vars);
      return {
        source: trim(interpolate(rule.source, vars)), name: trim(interpolate(rule.name, vars)),
        when: trim(rule.when), optional: Boolean(rule.optional), populationColumn: trim(interpolate(rule.populationColumn, vars)),
        populations: (Array.isArray(populations) ? populations : String(populations ?? '').split(/[,\n]/)).map(folded).filter(Boolean),
      };
    }
    const [projection, ...condition] = trim(rule).split(/\s+WHEN\s+/i);
    const [source, name] = projection.split(/\s*=>\s*/);
    return { source: trim(interpolate(source, vars)), name: trim(interpolate(name, vars)), when: condition.join(' WHEN ') };
  });
}

function labelValues(row, positions) {
  return positions.map(position => {
    const value = row[position];
    return value instanceof Date ? dateText(value) ?? '' : trim(value);
  }).join(' / ');
}

function sourceRow(table, index) { return table.rowNumbers?.[index] ?? index + 2; }
function rowSource(table, index, fallback) { return table.rowSources?.[index] || table.sourceLabel || fallback; }

function matchPasses(left, right, matchRules) {
  const passes = [];
  for (const rule of parseMatchRules(matchRules)) {
    if (!rule.left || !rule.right || !['case', 'exact', 'name'].includes(rule.mode)) throw new Error('Each matching rule needs left and right key columns, and a valid comparison method.');
    try {
      const pass = buildPass(left, right, rule.left, rule.right, rule.mode, {});
      passes.push({ ...pass, label: `${rule.left} → ${rule.right}` });
    } catch (error) {
      if (!rule.optional || !error.message.includes('was not found')) throw error;
    }
  }
  if (!passes.length) throw new Error('Set at least one matching rule with columns available in both reports.');
  return passes;
}

function matchRows(row, passes) {
  let matches = [];
  let ambiguous = null;
  let matchedBy = '';
  for (const pass of passes) {
    const found = pass.match(row);
    if (!found.length) continue;
    if (matches.length) {
      const eligible = new Set(matches);
      const overlapping = found.filter(index => eligible.has(index));
      if (!overlapping.length || overlapping.length === matches.length) continue;
      matches = overlapping;
      matchedBy += ` then ${pass.label}`;
    } else {
      matches = found;
      matchedBy = pass.label;
      if (found.length > 1) ambiguous = { candidates: found, pass };
    }
    if (matches.length === 1) break;
  }
  return { matches, ambiguous, matchedBy };
}

const auditHeaders = ['Source', 'Source row', 'Issue', 'Key / field', 'Reason', 'Candidate rows'];

function groupRows(table, indexes, fallback) {
  const firstSource = rowSource(table, indexes[0], fallback);
  return indexes.slice(0, 30).map(index => {
    const source = rowSource(table, index, fallback);
    return source === firstSource ? String(sourceRow(table, index)) : `${source} row ${sourceRow(table, index)}`;
  }).join(', ') + (indexes.length > 30 ? ` (+${indexes.length - 30} more)` : '');
}

function duplicateIssues(table, positions, mode, rule, fallback) {
  const index = indexOfKey(table, positions, mode);
  const issues = [];
  for (const indexes of index.values()) {
    if (indexes.length < 2) continue;
    const first = indexes[0];
    issues.push([rowSource(table, first, fallback), sourceRow(table, first), 'Duplicate', labelValues(table.rows[first], positions),
      `${rule} matches ${indexes.length} records in this input.`, groupRows(table, indexes, fallback)]);
  }
  return issues;
}

function outputPosition(headers, label, overwrite) {
  const existing = headers.findIndex(header => folded(header) === folded(label));
  if (existing >= 0) {
    if (!overwrite) throw new Error(`Column "${label}" already exists in the primary report. Rename it or enable replacement of existing fields.`);
    return existing;
  }
  headers.push(label);
  return headers.length - 1;
}

async function runMatchBring(ctx, p) {
  const leftSheet = p.sourceData ? null : ctx.sheet(p.book, p.sheet);
  const rightSheet = p.rightData ? null : ctx.sheet(p.rightBook, p.rightSheet);
  const left = leftSheet ? readTable(leftSheet, p.headerRow) : inputTable(ctx, p);
  const right = rightSheet ? readTable(rightSheet, p.rightHeaderRow) : inputTable(ctx, { sourceData: p.rightData });
  const leftName = p.sourceData || `${p.book} / ${leftSheet.name}`;
  const rightName = p.rightData || `${p.rightBook} / ${rightSheet.name}`;
  const passes = matchPasses(left, right, p.matchRules);
  const headers = [...left.headers];
  const eligibilityHeaders = [...left.headers, ...right.headers.map(name => `Lookup.${name}`)];
  const requested = parseMatchFields(p.fields, ctx.vars);
  if (!requested.length) throw new Error('Choose at least one field to bring in from the lookup report.');
  const usedNames = new Set();
  const fields = requested.map(rule => {
    const from = findColumn(right.headers, rule.source, rule.optional);
    const name = rule.name || right.headers[from] || namedAliases(rule.source)[0] || rule.source;
    const label = folded(name);
    if (usedNames.has(label)) throw new Error(`Lookup field "${name}" is configured more than once.`);
    usedNames.add(label);
    const populations = new Set(rule.populations);
    if (Boolean(rule.populationColumn) !== Boolean(populations.size)) throw new Error(`Specify both a population column and allowed values for "${name}".`);
    return {
      from, to: outputPosition(headers, name, p.replaceFields),
      eligible: rule.when ? compileExpression(rule.when, eligibilityHeaders, ctx.vars) : null,
      populationIndex: rule.populationColumn ? headerIndex(eligibilityHeaders, rule.populationColumn) : null,
      populations,
    };
  });
  const statusName = trim(p.matchStatus);
  if (statusName && usedNames.has(folded(statusName))) throw new Error('Use a different name for the match status and the fields you bring in.');
  const statusColumn = statusName ? outputPosition(headers, statusName, p.replaceFields) : null;
  if (!['skip', 'first', 'last'].includes(p.ambiguity)) throw new Error('Select how to handle an ambiguous match.');
  const auditName = trim(p.auditSheet);
  const auditDataset = trim(p.auditData);
  const outputName = trim(p.outputData);
  const resultSheet = p.outputSheet || 'Matched report';
  let auditBook;
  if (auditName) {
    if (!outputName && folded(auditName) === folded(resultSheet)) throw new Error('Choose different sheets for the report and its match review.');
    if (auditName !== sheetName(auditName)) throw new Error('Provide a valid Excel worksheet name for the match review.');
    auditBook = ctx.book(p.outputBook || p.book);
    if (!p.replace && auditBook.worksheets.some(sheet => folded(sheet.name) === folded(auditName))) throw new Error(`Match review worksheet "${auditName}" already exists.`);
  }
  if (auditDataset && auditDataset === outputName) throw new Error('Choose different datasets for the report and its match review.');
  if (auditDataset && !p.replace && Object.hasOwn(ctx.data, auditDataset)) throw new Error(`Match review dataset "${auditDataset}" already exists.`);
  const auditRows = [];
  const rows = [];
  const primaryKeys = passes[0].leftIndexes;
  const checkEligibility = fields.some(field => field.eligible);
  const used = new Set();
  const summary = { matched: 0, unmatched: 0, ambiguous: 0, duplicates: 0 };
  for (const [index, row] of left.rows.entries()) {
    if (index % 5_000 === 0) ctx.progress?.(index, left.rows.length, 'Matching records');
    const { matches, ambiguous, matchedBy } = matchRows(row, passes);
    const selected = matches.length === 1 || p.ambiguity === 'first' ? matches[0] : p.ambiguity === 'last' ? matches.at(-1) : null;
    const source = rowSource(left, index, leftName);
    const rowNumber = sourceRow(left, index);
    const key = passes.map(pass => labelValues(row, pass.leftIndexes)).find(value => value.replace(/[ /]/g, '')) || '';
    if (ambiguous) {
      summary.ambiguous++;
      const candidates = groupRows(right, ambiguous.candidates, rightName);
      const disposition = selected == null ? 'Fields were left blank.' : `Selected lookup row ${sourceRow(right, selected)} using ${matchedBy}.`;
      auditRows.push([source, rowNumber, 'Ambiguous', labelValues(row, ambiguous.pass.leftIndexes),
        `${ambiguous.pass.label} found ${ambiguous.candidates.length} candidates. ${disposition}`, candidates]);
    }
    if (!matches.length) {
      summary.unmatched++;
      auditRows.push([source, rowNumber, 'Unmatched', key, 'No lookup record matched any configured key.', '']);
    }
    const match = selected == null ? null : right.rows[selected];
    const values = Array.from({ length: headers.length }, (_, column) => row[column] ?? null);
    if (match) {
      summary.matched++;
      used.add(selected);
    }
    const context = match && checkEligibility ? [...left.headers.map((_, column) => values[column]), ...match] : null;
    for (const field of fields) {
      const population = field.populationIndex < left.headers.length ? row[field.populationIndex] : match?.[field.populationIndex - left.headers.length];
      const inPopulation = field.populationIndex == null || field.populations.has(folded(population));
      const value = match && field.from != null && inPopulation && (!field.eligible || field.eligible(context)) ? match[field.from] : null;
      values[field.to] = missing(value) ? null : value;
    }
    if (statusColumn != null) values[statusColumn] = match ? 'Matched' : matches.length ? 'Ambiguous' : 'Unmatched';
    rows.push(values);
  }
  const duplicateRows = duplicateIssues(left, primaryKeys, passes[0].mode, passes[0].label, leftName);
  for (const pass of passes) {
    for (const record of duplicateIssues(right, pass.rightIndexes, pass.mode, pass.label, rightName)) duplicateRows.push(record);
  }
  summary.duplicates = duplicateRows.length;
  for (const record of duplicateRows) auditRows.push(record);
  if (p.reviewUnused) right.rows.forEach((row, index) => {
    if (!used.has(index)) auditRows.push([rowSource(right, index, rightName), sourceRow(right, index), 'Unused lookup', labelValues(row, passes[0].rightIndexes),
      'This lookup record was not selected for any primary row.', '']);
  });
  if (auditName && auditRows.length >= 1_048_576) throw new Error('The match review exceeds the number of rows that fit on a worksheet. Use a named review dataset or reduce the input.');
  const audit = { headers: auditHeaders, rows: auditRows, rowNumbers: auditRows.map(row => row[1]), rowSources: auditRows.map(row => row[0]) };
  if (auditRows.length && p.review) {
    const confirmed = await ctx.prompt({ kind: 'review', title: 'Review match results', headers: auditHeaders, rows: auditRows.slice(0, 3200), paginate: true,
      totalRows: auditRows.length, description: `${summary.matched} matched, ${summary.unmatched} unmatched, ${summary.ambiguous} ambiguous, and ${summary.duplicates} duplicate key groups.` });
    if (!confirmed) throw new Error('Match review was declined.');
  }
  const formats = Array.from({ length: headers.length }, (_, index) =>
    index < left.headers.length ? tableColumnFormat(left, index, leftSheet) : null);
  for (const field of fields) formats[field.to] = tableColumnFormat(right, field.from, rightSheet);
  if (statusColumn != null) formats[statusColumn] = null;
  const result = emitTable(ctx, p, { headers, rows, formats, summary, sourceLabel: left.sourceLabel || leftName,
    rowNumbers: left.rowNumbers, rowSources: left.rowSources }, 'Matched report');
  applyFormats(ctx, p, formats, 'Matched report');
  if (auditDataset) Object.defineProperty(ctx.data, auditDataset, { value: audit, writable: true, configurable: true, enumerable: true });
  if (auditName) writeSheet(auditBook, auditName, audit.headers, audit.rows, p.replace);
  if (auditRows.length) ctx.warn(`Match review has ${auditRows.length} entries. ${summary.unmatched} primary records had no match.`);
  return result;
}

const prepareColumns = area('columns', 'Columns to keep, rename, or convert', '',
  'Enter one mapping per line. To rename an ID and keep its leading zeros, use Employee ID|Agent ID => Rep ID : text. Append ? for an optional column.');
const matchFields = { ...area('fields', 'Fields to bring in', '',
  'Enter one field per line. Use Supervisor to copy a field, or Score => Cash Rate WHEN [Population] = "Retail" to rename and restrict a field.'), raw: true };

export const reportPreparationActions = [
  {
    id: 'prepare-report', label: 'Prepare Report', category: 'Transform',
    description: 'Find the header, skip repeated headings, and select, rename and convert columns for recurring reports.',
    fields: [
      ...source.map(item => item.key === 'headerRow' ? { ...item, default: 0, help: 'Use 0 to detect the header, or enter its worksheet row.' } : item),
      prepareColumns, toggle('keepOtherColumns', 'Keep other columns after the mapped columns'),
      toggle('skipRepeated', 'Skip repeated header rows', true), toggle('excludeTotals', 'Exclude totals and subtotals', true),
      toggle('excludeFooters', 'Exclude report footer rows', true), toggle('stopAtFooter', 'Stop at the first footer'),
      area('totalLabels', 'Additional total labels', '', 'Optional. Enter one first-cell label per line.'),
      area('footerLabels', 'Additional footer labels', '', 'Optional. Enter one first-cell label per line.'),
      whole('headerSearchRows', 'Maximum rows to scan for the header', 200),
      ...output('Prepared report', 'PreparedReport'),
    ],
    run: runPrepareReport,
  },
  {
    id: 'match-bring-columns', label: 'Match & Bring Columns', category: 'Matching',
    description: 'Try match keys in order, bring in several lookup fields, and review duplicate, ambiguous and unmatched records together.',
    fields: [
      ...source, ...rightSource,
      area('matchRules', 'Match keys in priority order', 'case?: Rep ID|Employee ID => Rep ID|Employee ID\nname?: Rep Name|Employee Name => Rep Name|Employee Name',
        'One per line. Use case for trimmed case-insensitive text, exact for typed matches, or name for normalized names. Add ? to allow missing key columns.'),
      matchFields, options('ambiguity', 'If a match is still ambiguous', [['skip', 'Leave lookup cells blank'], ['first', 'Use first lookup row'], ['last', 'Use last lookup row']]),
      toggle('replaceFields', 'Allow lookup fields to replace existing columns'), field('matchStatus', 'Optional match status column'),
      toggle('review', 'Review match findings together before continuing', true), toggle('reviewUnused', 'Also report unused lookup rows'),
      field('auditData', 'Match review dataset', 'MatchReview'), field('auditSheet', 'Optional match review worksheet'),
      ...output('Matched report', 'MatchedReport'),
    ],
    run: runMatchBring,
  },
];
