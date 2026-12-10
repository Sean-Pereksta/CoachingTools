import { countMatchingFields, countMatchingNewStepParams } from './count-matching-ui.mjs';
import { writeCells } from './destination.mjs';
import { cellValue, sheetColumn } from './guided-lookup.mjs';
import { usedBounds } from './workbooks.mjs';
import { addressOf, columnNumber, rowNumber } from './xlsx-address.mjs';

const clean = value => String(value ?? '').trim();
const keyOf = value => clean(value).normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();
const nameValues = value => (Array.isArray(value) ? value : String(value ?? '').split(/\r?\n/)).map(clean).filter(Boolean);

function validate(p) {
  const issues = [];
  if (p.nameMode === 'list') {
    if (!nameValues(p.names).length) issues.push('Enter at least one name to count.');
  } else if (p.nameMode != null && p.nameMode !== 'column') issues.push('Choose where the names come from.');
  else if (!clean(p.nameColumn)) issues.push('Choose the column with names on the summary.');
  if (!clean(p.sourceNameColumn)) issues.push('Choose the source column with matching names.');
  if (!clean(p.categoryColumn)) issues.push('Choose the source column with the type or category.');
  if (!Array.isArray(p.counts) || !p.counts.length) issues.push('Add at least one count.');
  else if (p.counts.some(item => !clean(item?.value))) issues.push('Enter the type or category to match for each count.');
  return issues;
}

function namesFor(sheet, p, headerRow) {
  if (p.nameMode === 'list') {
    const distinct = new Map();
    for (const name of nameValues(p.names)) {
      const key = keyOf(name);
      if (!distinct.has(key)) distinct.set(key, name);
    }
    const names = [...distinct].map(([key, name], index) => ({ key, name, row: headerRow + index + 1 }));
    return { names };
  }
  const { column, first, last } = sheetColumn(sheet, p.nameColumn, headerRow, 'the summary name column', true);
  if (first <= headerRow) throw new Error('Start reading names below the summary heading row.');
  const names = [];
  sheet.eachRow((row, number) => {
    if (number < first || number > last) return;
    const key = keyOf(cellValue(row, column));
    if (key) names.push({ key, row: number });
  });
  return { names, column };
}

function configuredCounts(settings, listMode) {
  const counts = settings.map(item => ({ key: keyOf(item.value), heading: clean(item.heading) || clean(item.value) }));
  const headings = counts.map(item => keyOf(item.heading));
  if (listMode) headings.push('name');
  if (new Set(headings).size !== headings.length) throw new Error('Give each output column a different heading.');
  return counts;
}

function runCountMatching(ctx, p) {
  const issues = validate(p);
  if (issues.length) throw new Error(issues[0]);
  const report = ctx.sheet(p.book, p.sheet);
  const source = ctx.sheet(clean(p.sourceBook) || p.book, p.sourceSheet);
  const headerRow = rowNumber(p.summaryHeaderRow ?? 1);
  const sourceHeader = rowNumber(p.sourceHeaderRow ?? 1);
  const listMode = p.nameMode === 'list';
  const { names, column } = namesFor(report, p, headerRow);
  if (!names.length) throw new Error(`No names were found under the headings on ${report.name}.`);
  const columns = configuredCounts(p.counts, listMode);
  const outputWidth = columns.length + Number(listMode);
  const left = clean(p.outputColumn) ? columnNumber(clean(p.outputColumn).replace(/^\$/, '')) : usedBounds(report).right + 1;
  const right = left + outputWidth - 1;
  if (column >= left && column <= right) throw new Error('Choose an output column beside the summary names.');
  const lastOutputRow = names.at(-1).row;
  addressOf(lastOutputRow, right);
  const height = lastOutputRow - headerRow + 1;
  if (height * outputWidth > 2_000_000) throw new Error('Use an output smaller than two million cells.');

  const nameSource = sheetColumn(source, p.sourceNameColumn, sourceHeader, 'the source name column', true);
  const categorySource = sheetColumn(source, p.categoryColumn, sourceHeader, 'the source category column', true);
  const first = Math.max(sourceHeader + 1, nameSource.first, categorySource.first);
  const last = Math.min(nameSource.last, categorySource.last);
  const categories = new Set(columns.map(item => item.key));
  const byName = new Map(names.map(person => [person.key, new Map()]));
  let matched = 0;
  source.eachRow((row, number) => {
    if (number < first || number > last) return;
    if (number % 5000 === 0) ctx.progress?.(number, Math.min(last, source.rowCount), 'Counting matching rows.');
    const counts = byName.get(keyOf(cellValue(row, nameSource.column)));
    if (!counts) return;
    const category = keyOf(cellValue(row, categorySource.column));
    if (!categories.has(category)) return;
    counts.set(category, (counts.get(category) ?? 0) + 1);
    matched++;
  });

  const output = Array(height).fill([]);
  output[0] = [...(listMode ? ['Name'] : []), ...columns.map(item => item.heading)];
  for (const person of names) {
    const counts = byName.get(person.key);
    output[person.row - headerRow] = [...(listMode ? [person.name] : []), ...columns.map(item => counts.get(item.key) ?? 0)];
  }
  writeCells(report, { top: headerRow, left }, output, {
    formats: [...(listMode ? [null] : []), ...columns.map(() => '0')], overwrite: p.overwrite === true,
  });
  ctx.record(names.length);
  return `Counted ${matched.toLocaleString()} matching source rows for ${names.length.toLocaleString()} summary rows at ${report.name}!${addressOf(headerRow, left)}.`;
}

export const countMatchingAction = {
  id: 'count-matching-rows', label: 'Count Matching Rows', category: 'Analytics',
  aliases: ['count by name', 'count by category', 'count coaching by type', 'countifs by name'],
  description: 'Count how often each name appears with the types you choose and write the counts beside the names during the run.',
  fields: countMatchingFields, newStepParams: countMatchingNewStepParams, validate,
  summarize(p) {
    const counts = Array.isArray(p.counts) ? p.counts.map(item => clean(item?.value)).filter(Boolean) : [];
    return counts.length ? `Count ${counts.join(', ')} per name${p.sourceSheet ? ` from ${p.sourceSheet}` : ''}.` : '';
  },
  run: runCountMatching,
};
