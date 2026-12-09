import { atDestination, destinationFields, writeCells } from './destination.mjs';
import { field, headerIndex, keyOf, options } from './relational.mjs';
import { parseRange, rawValue } from './workbooks.mjs';
import { rangeOf } from './xlsx-address.mjs';

const aggregations = [
  ['sum', 'Sum'], ['count', 'Count'], ['average', 'Average'], ['min', 'Minimum'], ['max', 'Maximum'],
];
const columns = (headers, value) => String(value ?? '').split(/[,\n]/).map(name => name.trim()).filter(Boolean)
  .map(name => headerIndex(headers, name));
const intersects = (a, b) => a.top <= b.bottom && a.bottom >= b.top && a.left <= b.right && a.right >= b.left;

function axisGroups(records, fields) {
  const groups = new Map();
  records.forEach((row, index) => {
    const values = fields.map(field => row[field]);
    const key = keyOf(values);
    if (!groups.has(key)) groups.set(key, { values, indexes: [] });
    groups.get(key).indexes.push(index);
  });
  return groups;
}

function groupValues(records, indexes, measures) {
  return measures.map(({ field, operation }) => {
    let count = 0, total = 0, min = Infinity, max = -Infinity;
    for (const index of indexes) {
      const value = records[index][field];
      if (value == null || value === '' || (operation !== 'count' && typeof value !== 'number')) continue;
      count++;
      if (operation === 'count') continue;
      total += value;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    if (operation === 'count') return count;
    if (operation === 'sum') return total;
    if (!count) return null;
    if (operation === 'min') return min;
    if (operation === 'max') return max;
    return total / count;
  });
}

function makeLayout(records, headers, rowFields, columnFields, pageFields, measures) {
  const rowGroups = axisGroups(records, rowFields);
  const columnGroups = axisGroups(records, columnFields);
  const rowItems = Array.from(rowGroups.values(), group => group.values);
  const expandedColumns = Array.from(columnGroups.values()).flatMap(group =>
    measures.map((_measure, index) => ({ values: group.values, measure: index })));
  const columnItems = expandedColumns.map(item => item.values);
  const firstDataColumn = rowFields.length;
  const headerDepth = columnFields.length + Number(measures.length > 1);
  const firstDataRow = Math.max(1, headerDepth + 1);
  const width = Math.max(firstDataColumn + expandedColumns.length, pageFields.length ? 2 : 1);
  const height = firstDataRow + rowItems.length + (pageFields.length ? pageFields.length + 1 : 0);
  if (width * height > 2_000_000 || width > 16_384 || height > 1_048_576) {
    throw new Error('The PivotTable output is too large. Choose fewer fields or a smaller source range.');
  }
  const output = [];
  if (pageFields.length) {
    for (const field of pageFields) output.push([headers[field], '(All)']);
    output.push([null, null]);
  }
  const filterRows = output.length;
  if (headerDepth) {
    output.push([...Array(firstDataColumn).fill(null), measures.length === 1 ? measures[0].label : 'Values']);
    for (let level = 0; level < columnFields.length; level++) {
      output.push([
        ...Array.from({ length: firstDataColumn }, (_, index) => level === headerDepth - 1 ? headers[rowFields[index]] : null),
        ...expandedColumns.map(item => item.values[level] ?? '(blank)'),
      ]);
    }
  }
  if (!columnFields.length || measures.length > 1) {
    const titleRow = [...rowFields.map(field => headers[field]), ...expandedColumns.map(item => measures[item.measure].label)];
    if (headerDepth) output[firstDataRow - 1 + filterRows] = titleRow;
    else output.push(titleRow);
  }
  for (const group of rowGroups.values()) {
    const subset = new Map();
    for (const index of group.indexes) {
      const key = keyOf(columnFields.map(field => records[index][field]));
      if (!subset.has(key)) subset.set(key, []);
      subset.get(key).push(index);
    }
    const values = Array.from(columnGroups.keys()).flatMap(key => subset.has(key) ? groupValues(records, subset.get(key), measures) : measures.map(() => null));
    output.push([...group.values.map(value => value ?? '(blank)'), ...values]);
  }
  return { output, rowItems, columnItems, expandedColumns, filterRows, firstDataRow, firstDataColumn, width, height };
}

export const pivotAction = {
  id: 'create-pivot-table', category: 'Analytics', label: 'Create Pivot Table',
  description: 'Create an editable Excel PivotTable with row fields, column fields, calculations, and report filters.',
  fields: [
    field('book', 'Source workbook', 'input'), field('sheet', 'Source worksheet'), field('range', 'Source range', 'used', 'The first selected row contains the column headers.'),
    field('rowFields', 'Row fields', '', 'Enter column names separated by commas.'),
    field('columnFields', 'Column fields', '', 'Optional. Enter column names separated by commas.'),
    field('filterFields', 'Report filter fields', '', 'Optional. Add filter dropdowns above the pivot. They initially show all values.'),
    { key: 'measures', default: [{ column: '', operation: 'sum', label: '' }], type: 'workflowRows', label: 'Values', itemLabel: 'value',
      ordered: true, rowFields: [field('column', 'Column to summarize'), options('operation', 'Calculate', aggregations), field('label', 'Optional display name')] },
    field('name', 'PivotTable name', 'PivotTable1'),
    { ...field('destinationSheet', 'Destination worksheet (optional)'), showWhen: p => !['new', 'saved'].includes(p.destinationMode) },
    ...destinationFields('new').map(spec => spec.key === 'destinationNewSheet' ? { ...spec, default: 'Pivot' } : spec),
  ],
  run(ctx, p) {
    const source = ctx.sheet(p.book, p.sheet);
    const area = parseRange(source, p.range);
    const width = area.right - area.left + 1;
    if (area.bottom <= area.top || width < 1 || width * (area.bottom - area.top + 1) > 2_000_000) {
      throw new Error('Select a range with headers and data containing at most two million cells.');
    }
    const headers = Array.from({ length: width }, (_, index) => String(rawValue(source.findCell(area.top, area.left + index)) ?? '').trim());
    const headingKeys = new Set(headers.map(name => name.toLocaleLowerCase()));
    if (headingKeys.has('') || headingKeys.size !== width) throw new Error('PivotTable source columns need unique, nonblank headers.');
    const rowFields = columns(headers, p.rowFields);
    const columnFields = columns(headers, p.columnFields);
    const pageFields = columns(headers, p.filterFields);
    const axes = [...rowFields, ...columnFields, ...pageFields];
    if (new Set(axes).size !== axes.length) throw new Error('Choose different fields for rows, columns and filters.');
    const measureNames = new Set(headingKeys);
    const measures = (p.measures || []).map(item => {
      const field = headerIndex(headers, item.column);
      const operation = item.operation || 'sum';
      const calculation = aggregations.find(([value]) => value === operation);
      if (!calculation) throw new Error('Choose a supported PivotTable calculation.');
      const label = String(item.label || '').trim() || (calculation[1] + ' of ' + headers[field]);
      const key = label.toLocaleLowerCase();
      if (measureNames.has(key)) throw new Error('Give each pivot value a unique display name that differs from the source headers.');
      measureNames.add(key);
      return { field, operation, label };
    });
    if (!measures.length) throw new Error('Add at least one value to summarize.');
    const records = [];
    for (let row = area.top + 1; row <= area.bottom; row++) {
      records.push(Array.from({ length: width }, (_, index) => {
        const value = rawValue(source.findCell(row, area.left + index));
        return value === '' ? null : value;
      }));
    }
    const name = String(p.name ?? '').trim();
    if (!/^[A-Za-z_][A-Za-z0-9_.]{0,254}$/.test(name)) throw new Error('Use a PivotTable name without spaces and start it with a letter or underscore.');
    if (source.workbook.worksheets.some(sheet => sheet.forgePivots?.some(pivot => pivot.name.toLowerCase() === name.toLowerCase()))) {
      throw new Error('That PivotTable name already exists in the workbook.');
    }
    const layout = makeLayout(records, headers, rowFields, columnFields, pageFields, measures);
    const { width: outWidth, height } = layout;
    atDestination(ctx, p, parseRange, { source, width: outWidth, height }, (sheet, { top, left }) => {
      if (sheet.workbook !== source.workbook) throw new Error('Place the PivotTable in its source workbook.');
      const footprint = { top, left, bottom: top + height - 1, right: left + outWidth - 1 };
      if (sheet === source && intersects(footprint, area)) throw new Error('Choose a PivotTable destination outside the source range.');
      if (sheet.tables.some(table => intersects(footprint, parseRange(sheet, table.ref))) ||
          sheet.forgePivots?.some(pivot => intersects(footprint, parseRange(sheet, pivot.location)))) {
        throw new Error('Choose a PivotTable destination outside existing Excel tables and PivotTables.');
      }
      const location = rangeOf({ ...footprint, top: top + layout.filterRows, right: left + rowFields.length + layout.expandedColumns.length - 1 });
      writeCells(sheet, { top, left }, layout.output, { styleHeader: true });
      sheet.forgePivots ??= [];
      sheet.forgePivots.push({ ...layout, output: undefined, sourceId: source.id, sourceRange: rangeOf(area),
        location, name, headers, records, rowFields, columnFields, pageFields, measures });
    });
    ctx.record(records.length);
  },
};
