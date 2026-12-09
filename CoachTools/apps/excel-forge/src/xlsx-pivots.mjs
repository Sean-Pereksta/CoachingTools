import { DOCUMENT_REL, relationshipsXml, SHEET_NS, tag, XML_HEAD } from './xlsx-xml.mjs';

const CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const namespace = { xmlns: SHEET_NS, 'xmlns:r': DOCUMENT_REL };
const oneRelationship = (type, target) => relationshipsXml([{ Id: 'rId1', Type: DOCUMENT_REL + '/' + type, Target: target }]);
const counted = (name, children) => children.length ? tag(name, { count: children.length }, children.join('')) : '';

function itemType(value) {
  if (value == null) return 'm';
  if (typeof value === 'number' && Number.isFinite(value)) return 'n';
  if (typeof value === 'boolean') return 'b';
  if (value instanceof Date) return 'd';
  return 's';
}

function itemKey(value) {
  return itemType(value) + ':' + (value instanceof Date ? value.valueOf() : String(value ?? ''));
}

function cacheItem(value) {
  const type = itemType(value);
  return tag(type, type === 'm' ? {} : { v: type === 'd' ? value.toISOString().slice(0, -1) : type === 'b' ? Number(value) : String(value) });
}

function makeCache(pivot) {
  const axes = new Set([...pivot.rowFields, ...pivot.columnFields, ...pivot.pageFields]);
  const fields = pivot.headers.map(() => ({ shared: new Map(), types: new Set(), numbers: new Set(), dates: [] }));
  for (const row of pivot.records) for (const [index, value] of row.entries()) {
    const field = fields[index];
    const type = itemType(value);
    field.types.add(type);
    if (type === 'n') field.numbers.add(value);
    if (type === 'd') field.dates.push(value.valueOf());
  }
  for (const [i, field] of fields.entries()) {
    field.inline = !axes.has(i) && [...field.types].every(type => type === 'n' || type === 'm');
  }
  for (const row of pivot.records) for (const [index, value] of row.entries()) {
    const field = fields[index];
    if (field.inline) continue;
    const key = itemKey(value);
    if (!field.shared.has(key)) field.shared.set(key, { value, index: field.shared.size });
  }
  return fields;
}

function sharedItems(field) {
  const { types, numbers, dates } = field;
  const has = type => types.has(type);
  let low = Infinity, high = -Infinity;
  let integer = true;
  for (const number of numbers) {
    low = Math.min(low, number);
    high = Math.max(high, number);
    integer &&= Number.isInteger(number);
  }
  let minDate, maxDate;
  if (dates.length) {
    const limits = dates.reduce(([min, max], value) => [Math.min(min, value), Math.max(max, value)], [Infinity, -Infinity]);
    [minDate, maxDate] = limits.map(value => new Date(value).toISOString().slice(0, -1));
  }
  const items = [...field.shared.values()].map(item => cacheItem(item.value));
  return tag('sharedItems', {
    containsSemiMixedTypes: has('s') || has('b') || has('m') ? undefined : 0,
    containsNonDate: has('d') && !has('s') && !has('n') && !has('b') ? 0 : undefined,
    containsDate: has('d') ? 1 : undefined,
    containsString: has('s') ? undefined : 0,
    containsBlank: has('m') ? 1 : undefined,
    containsMixedTypes: has('d') && (has('s') || has('n') || has('b')) ? 1 : undefined,
    containsNumber: has('n') ? 1 : undefined,
    containsInteger: has('n') && integer ? 1 : undefined,
    minValue: numbers.size ? low : undefined, maxValue: numbers.size ? high : undefined,
    minDate, maxDate, count: items.length || undefined,
  }, items.length ? items.join('') : undefined);
}

function cacheDefinition(source, pivot, fields) {
  return XML_HEAD + tag('pivotCacheDefinition', {
    ...namespace, 'r:id': 'rId1', createdVersion: 6, refreshedVersion: 6,
    minRefreshableVersion: 3, recordCount: pivot.records.length,
  }, tag('cacheSource', { type: 'worksheet' }, tag('worksheetSource', { ref: pivot.sourceRange, sheet: source.name })) +
    counted('cacheFields', pivot.headers.map((name, index) => tag('cacheField', { name, numFmtId: fields[index].types.has('d') ? 14 : 0 }, sharedItems(fields[index])))));
}

function cacheRecords(pivot, fields) {
  return XML_HEAD + tag('pivotCacheRecords', { xmlns: SHEET_NS, count: pivot.records.length }, pivot.records.map(row =>
    tag('r', {}, row.map((value, index) => fields[index].inline ? cacheItem(value) :
      tag('x', { v: fields[index].shared.get(itemKey(value)).index })).join(''))).join(''));
}

function pivotFields(pivot, fields) {
  return counted('pivotFields', fields.map((field, index) => {
    const axis = pivot.rowFields.includes(index) ? 'axisRow' : pivot.columnFields.includes(index) ? 'axisCol' : pivot.pageFields.includes(index) ? 'axisPage' : undefined;
    const dataField = pivot.measures.some(measure => measure.field === index) ? 1 : undefined;
    const items = axis ? counted('items', Array.from(field.shared.values(), item => tag('item', { x: item.index }))) : undefined;
    return tag('pivotField', { axis, dataField, showAll: 0, defaultSubtotal: axis ? 0 : undefined }, items);
  }));
}

function axisItems(items, columns, fields, measures) {
  return items.map((values, i) => {
    const measure = measures?.[i];
    const references = values.map((value, j) => tag('x', { v: fields[columns[j]].shared.get(itemKey(value)).index }));
    if (measure != null) references.push(tag('x', { v: measure }));
    return tag('i', { i: measure || undefined, t: 'data' }, references.length ? references.join('') : undefined);
  });
}

function tableDefinition(pivot, fields, cacheId) {
  const multipleValues = pivot.measures.length > 1;
  const columns = multipleValues ? [...pivot.columnFields, -2] : pivot.columnFields;
  const rowFields = counted('rowFields', pivot.rowFields.map(x => tag('field', { x })));
  const rowItems = counted('rowItems', axisItems(pivot.rowItems, pivot.rowFields, fields));
  const colFields = counted('colFields', columns.map(x => tag('field', { x })));
  const colItems = counted('colItems', axisItems(pivot.columnItems, pivot.columnFields, fields,
    multipleValues ? pivot.expandedColumns.map(item => item.measure) : undefined));
  const pageFields = counted('pageFields', pivot.pageFields.map(fld => tag('pageField', { fld, hier: -1 })));
  const dataFields = counted('dataFields', pivot.measures.map(({ label, field, operation }) =>
    tag('dataField', { name: label, fld: field, subtotal: operation, baseField: 0, baseItem: 0 })));
  const location = tag('location', {
    ref: pivot.location, firstHeaderRow: 1, firstDataRow: pivot.firstDataRow, firstDataCol: pivot.firstDataColumn,
    rowPageCount: pivot.pageFields.length || undefined, colPageCount: pivot.pageFields.length ? 1 : undefined,
  });
  return XML_HEAD + tag('pivotTableDefinition', {
    ...namespace, name: pivot.name, cacheId, dataCaption: 'Values', createdVersion: 6, updatedVersion: 6,
    minRefreshableVersion: 3, useAutoFormatting: 1, applyWidthHeightFormats: 1,
    compact: 0, compactData: 0, outline: 0, rowGrandTotals: 0, colGrandTotals: 0, multipleFieldFilters: 1,
  }, location + pivotFields(pivot, fields) + rowFields + rowItems + colFields + colItems + pageFields + dataFields +
    tag('pivotTableStyleInfo', { name: 'PivotStyleMedium9', showRowHeaders: 1, showColHeaders: 1, showRowStripes: 0, showColStripes: 0, showLastColumn: 1 }));
}

export function exportPivots(sheet, parts, overrides, sheetRelationships, state) {
  for (const pivot of sheet.forgePivots || []) {
    const source = sheet.workbook.getWorksheet(pivot.sourceId);
    if (!source) throw new Error('The source worksheet for PivotTable "' + pivot.name + '" is missing.');
    const id = state.nextId++;
    const definition = 'pivotCacheDefinition' + id + '.xml';
    const recordsPart = 'pivotCacheRecords' + id + '.xml';
    const table = 'pivotTable' + id + '.xml';
    const fields = makeCache(pivot);
    parts.push(
      ['xl/pivotTables/' + table, tableDefinition(pivot, fields, id)],
      ['xl/pivotTables/_rels/' + table + '.rels', oneRelationship('pivotCacheDefinition', '../pivotCache/' + definition)],
      ['xl/pivotCache/' + definition, cacheDefinition(source, pivot, fields)],
      ['xl/pivotCache/_rels/' + definition + '.rels', oneRelationship('pivotCacheRecords', recordsPart)],
      ['xl/pivotCache/' + recordsPart, cacheRecords(pivot, fields)],
    );
    for (const [path, type] of [['pivotTables/' + table, 'pivotTable'], ['pivotCache/' + definition, 'pivotCacheDefinition'], ['pivotCache/' + recordsPart, 'pivotCacheRecords']]) {
      overrides.push(['/xl/' + path, CONTENT_TYPE + type + '+xml']);
    }
    const relation = 'rIdPivot' + id;
    state.relationships.push({ Id: relation, Type: DOCUMENT_REL + '/pivotCacheDefinition', Target: 'pivotCache/' + definition });
    state.caches.push(tag('pivotCache', { cacheId: id, 'r:id': relation }));
    sheetRelationships.push({ Id: 'rId' + (sheetRelationships.length + 1), Type: DOCUMENT_REL + '/pivotTable', Target: '../pivotTables/' + table });
  }
}
