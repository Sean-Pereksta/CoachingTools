import { zipFiles } from './archive.mjs';
import { variableKey } from './flow.mjs';
import { headerIndex, inputTable } from './relational.mjs';
import { createWorkbook, parseRange, rawValue, writeWorkbook } from './workbooks.mjs';
import { bounds, columnNumber, MAX_ROW, rangeOf } from './xlsx-address.mjs';

const clean = value => String(value ?? '').trim();
const normalized = value => clean(value).toLowerCase();
const empty = value => value == null || (typeof value === 'string' && !value.trim());
const field = (key, label, type, value, help, options) => ({ key, label, type, default: value, help, options });
const sourceFields = [
  field('book', 'Source workbook', 'text', 'source'),
  field('sheet', 'Source worksheet', 'text', '', 'Leave blank to use the first worksheet.'),
  field('headerRow', 'Source header row', 'number', 1, 'Use 0 to detect the header row.'),
  field('sourceData', 'Or use a named dataset', 'text', '', 'Takes priority over the workbook and worksheet.'),
];

const itemList = value => Array.isArray(value) ? value : clean(value).split(/[\n,]/).map(clean).filter(Boolean);
const mappingList = (value, toKey, fromKey = 'source') => itemList(value).map(item => {
  const [from, to = from] = typeof item === 'string' ? item.split(/\s*=>\s*/) : [item?.[fromKey], item?.[toKey] || item?.[fromKey]];
  return [clean(from), clean(to)];
}).filter(([from, to]) => from && to);

function selectedMappings(source, destination, mapping) {
  return mapping.map(([from, to]) => [headerIndex(source, from), headerIndex(destination, to)]);
}

function dateKey(date) {
  if (!Number.isFinite(+date)) return null;
  const iso = date.toISOString();
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
}

function keyValue(value) {
  if (empty(value)) return null;
  if (value instanceof Date) return dateKey(value);
  const text = clean(value);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:.*(?:Z|[+-]\d{2}:\d{2})$/i.test(text)) return dateKey(new Date(text)) ?? text;
  const englishDate = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (englishDate) {
    const [, month, day, year] = englishDate;
    const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    const date = new Date(`${iso}T00:00:00Z`);
    if (Number.isFinite(+date) && date.toISOString().slice(0, 10) === iso) return iso;
  }
  return text.normalize('NFC').toLowerCase();
}

function keyed(rows, indexes) {
  const index = new Map();
  for (const entry of rows) {
    entry.parts = indexes.map(column => keyValue(entry.values[column]));
    entry.key = entry.parts.some(value => value == null) ? null : JSON.stringify(entry.parts);
    if (!entry.key) continue;
    if (!index.has(entry.key)) index.set(entry.key, []);
    index.get(entry.key).push(entry);
  }
  return index;
}

function rowValues(sheet, row, area) {
  return Array.from({ length: area.right - area.left + 1 }, (_, index) => rawValue(sheet.findCell(row, area.left + index)));
}

function labels(sheet, area) {
  return rowValues(sheet, area.top, area).map((value, index) => clean(value) || `Column ${index + 1}`);
}

const overlaps = (a, b) => a.top <= b.bottom && a.bottom >= b.top && a.left <= b.right && a.right >= b.left;
const sameArea = (a, b) => a.top === b.top && a.bottom === b.bottom && a.left === b.left && a.right === b.right;

function hasHeaders(headers, keys) {
  try { return keys.every(([, key]) => headerIndex(headers, key) >= 0); }
  catch { return false; }
}

function plainDestination(sheet, p, keys) {
  if (p.destRange) {
    const area = parseRange(sheet, p.destRange);
    if (area.bottom < area.top || area.right < area.left) throw new Error('Choose a destination range with a header row.');
    return area;
  }
  const row = Number(p.destHeaderRow || 0);
  if (!Number.isInteger(row) || row < 0 || row > sheet.rowCount) throw new Error('Enter an existing destination header row or use 0 for automatic detection.');
  const candidate = top => {
    const cells = [];
    sheet.findRow(top)?.eachCell(cell => { if (!empty(rawValue(cell))) cells.push(cell.col); });
    if (!cells.length) return null;
    const area = { top, left: cells[0], bottom: top, right: cells.at(-1) };
    if (!hasHeaders(labels(sheet, area), keys)) return null;
    sheet.eachRow((item, number) => {
      if (number >= top && rowValues(sheet, number, area).some(value => !empty(value))) area.bottom = number;
    });
    return area;
  };
  if (row) {
    const area = candidate(row);
    if (area) return area;
  } else {
    for (let top = 1; top <= Math.min(50, sheet.rowCount); top++) {
      const area = candidate(top);
      if (area) return area;
    }
  }
  return null;
}

function masterDestination(ctx, p, keys) {
  const book = ctx.book(p.destBook);
  const sheets = p.destSheet ? [ctx.sheet(p.destBook, p.destSheet)] : book.worksheets;
  const tables = sheets.flatMap(sheet => sheet.tables.map(table => ({ sheet, table, area: bounds(table.ref), headers: table.columns.map(column => column.name) })));
  if (p.destTable || (tables.length && !p.destRange && !Number(p.destHeaderRow))) {
    const selected = p.destTable ? tables.filter(({ table }) => [table.name, table.displayName].some(name => normalized(name) === normalized(p.destTable))) :
      tables.filter(({ headers, table }) => table.headerRow && hasHeaders(headers, keys));
    if (selected.length > 1) throw new Error('Several master tables match. Choose a destination worksheet and table by name.');
    if (selected.length) {
      if (!selected[0].table.headerRow) throw new Error('The master Excel table must have a header row.');
      return selected[0];
    }
    if (p.destTable) throw new Error(`Could not find the master table "${p.destTable}".`);
  }
  if (!sheets.length) throw new Error('Add a worksheet to the destination workbook.');
  const search = p.destRange || Number(p.destHeaderRow) ? sheets.slice(0, 1) : sheets;
  const candidates = search.map(sheet => ({ sheet, area: plainDestination(sheet, p, keys) })).filter(item => item.area);
  if (!candidates.length) throw new Error('Could not locate the master header. Enter a worksheet, table name, header row, or range that contains the destination keys.');
  if (candidates.length > 1) throw new Error('Several worksheets contain the master key columns. Choose the destination worksheet.');
  const { sheet, area } = candidates[0];
  const overlapping = tables.filter(item => item.sheet === sheet && overlaps(item.area, area));
  if (overlapping.length) {
    if (overlapping.length === 1 && sameArea(overlapping[0].area, area) && overlapping[0].table.headerRow) return overlapping[0];
    throw new Error('The destination range overlaps an Excel table. Select that table by name or choose another range.');
  }
  if (sheet.model.merges.map(bounds).some(merge => overlaps(merge, area))) throw new Error('The destination range contains merged cells. Choose a range with separate cells.');
  return { sheet, area, headers: labels(sheet, area), table: null };
}

function requireRoom(sheet, table, area, bottom) {
  if (bottom <= area.bottom) return;
  if (bottom > MAX_ROW) throw new Error('The master update would exceed Excel\'s row limit.');
  const growth = { ...area, top: area.bottom + 1, bottom };
  if (sheet.tables.some(other => other !== table && overlaps(bounds(other.ref), growth)) ||
      sheet.model.merges.map(bounds).some(merge => overlaps(merge, growth))) {
    throw new Error('There is no room to expand the destination before the next table or merged cells. Make more room and rerun the update.');
  }
  for (let row = growth.top; row <= growth.bottom; row++) {
    for (let col = growth.left; col <= growth.right; col++) {
      const cell = sheet.findCell(row, col);
      if (cell?.value != null || cell?.note != null) throw new Error(`There is no room to expand the destination at ${cell.address}. Make more room and rerun the update.`);
    }
  }
}

function expandedTotalsFormula(formula, area, bottom) {
  return formula.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|\[[^\]]*\]|(?<![\w!.$:])(\$?([A-Z]{1,3})\$?)(\d+):(\$?([A-Z]{1,3})\$?)(\d+)(?![\w.!])/gi,
    (token, start, startColumn, startRow, end, endColumn, endRow) => {
      if (Number(startRow) !== area.top + 1 || Number(endRow) !== area.bottom - 1) return token;
      try {
        if (columnNumber(startColumn) < area.left || columnNumber(endColumn) > area.right) return token;
      } catch { return token; }
      return `${start}${startRow}:${end}${bottom - 1}`;
    });
}

function growNativeTable(sheet, table, area, bottom) {
  if (!table || bottom <= area.bottom) return;
  if (table.totalsRow) {
    for (let column = area.left; column <= area.right; column++) {
      const old = sheet.findCell(area.bottom, column);
      if (!old) continue;
      const cell = sheet.getCell(bottom, column);
      if (typeof old.value?.formula === 'string') {
        const { result, ...value } = old.value;
        cell.value = { ...value, formula: expandedTotalsFormula(value.formula, area, bottom) };
      } else cell.value = old.value;
      cell.style = structuredClone(old.style);
      cell.note = old.note;
      old.value = null;
      old.note = undefined;
      old.style = {};
    }
    for (const column of table.columns) {
      if (column.totalsRowFormula) column.totalsRowFormula = expandedTotalsFormula(column.totalsRowFormula, area, bottom);
    }
  }
  table.ref = rangeOf({ ...area, bottom });
  if (table.autoFilter) table.autoFilter = rangeOf({ ...area, bottom: bottom - Number(table.totalsRow) });
}

function runMasterUpdate(ctx, p) {
  const incoming = inputTable(ctx, p);
  const keySpecs = mappingList(p.keys, 'destination');
  if (!keySpecs.length) throw new Error('Choose at least one key column to update the master report.');
  if (!['preserve', 'clear'].includes(p.blankPolicy)) throw new Error('Choose whether blank incoming cells preserve or clear existing values.');
  const reviewName = clean(p.reviewData);
  if (reviewName && (reviewName === p.sourceData || Object.hasOwn(ctx.data, reviewName) && ctx.data[reviewName]?.kind !== 'masterUpdateReview')) {
    throw new Error(`Dataset "${reviewName}" already exists. Choose a different name for the review.`);
  }
  const store = p.storeAs && variableKey(p.storeAs);
  const { sheet, area, headers, table } = masterDestination(ctx, p, keySpecs);
  const keyColumns = selectedMappings(incoming.headers, headers, keySpecs);
  const destinationKeys = new Set(keyColumns.map(([, column]) => column));
  if (destinationKeys.size !== keyColumns.length) throw new Error('Choose a different destination column for each key.');
  const sourceHeaders = new Set(incoming.headers.map(normalized));
  const columnSpecs = mappingList(p.columns, 'destination');
  const updates = selectedMappings(incoming.headers, headers, columnSpecs.length ? columnSpecs :
    headers.filter((header, column) => !destinationKeys.has(column) && sourceHeaders.has(normalized(header))).map(header => [header, header]));
  const writes = new Map(keyColumns.map(([source, destination]) => [destination, source]));
  for (const [source, destination] of updates) {
    if (destinationKeys.has(destination) && writes.get(destination) === source) continue;
    if (writes.has(destination)) throw new Error(`Destination column "${headers[destination]}" has more than one incoming field.`);
    writes.set(destination, source);
  }
  const first = area.top + 1;
  const last = area.bottom - Number(table?.totalsRow || false);
  const master = [];
  sheet.eachRow((existing, row) => {
    if (row < first || row > last) return;
    const values = rowValues(sheet, row, area);
    if (values.some(value => !empty(value)) || existing.values.some((value, col) => col >= area.left && col <= area.right && value?.formula != null)) master.push({ row, values });
  });
  const submitted = incoming.rows.map((values, index) => ({
    values, row: incoming.rowNumbers?.[index] ?? index + 2, source: incoming.rowSources?.[index],
  }));
  const masterKeys = keyed(master, keyColumns.map(([, destination]) => destination));
  const incomingKeys = keyed(submitted, keyColumns.map(([source]) => source));
  const review = [];
  const flag = (source, entry, reason) => review.push([source, entry.row, reason, entry.parts.map(value => value ?? '(blank)').join(' / ')]);
  const masterName = sheet.name;
  const incomingName = incoming.sourceLabel || p.sourceData || p.sheet || 'Incoming report';
  for (const item of master) {
    if (!item.key) flag(masterName, item, 'Missing master key');
    else if (masterKeys.get(item.key).length > 1) flag(masterName, item, 'Duplicate master key');
  }
  const inserts = [];
  const changes = [];
  let unchanged = 0;
  for (const item of submitted) {
    const source = item.source || incomingName;
    if (!item.key) { flag(source, item, 'Missing incoming key'); continue; }
    if (incomingKeys.get(item.key).length > 1) { flag(source, item, 'Duplicate incoming key'); continue; }
    const matches = masterKeys.get(item.key) || [];
    if (matches.length > 1) { flag(source, item, 'Matches multiple master rows'); continue; }
    const previous = matches[0];
    if (!previous) { inserts.push(item); continue; }
    const edits = [];
    for (const [destination, source] of writes) {
      if (destinationKeys.has(destination)) continue;
      let value = item.values[source];
      if (empty(value)) {
        if (p.blankPolicy === 'preserve') continue;
        value = null;
      }
      const prior = sheet.findCell(previous.row, area.left + destination)?.value ?? null;
      if (value instanceof Date && prior instanceof Date ? +value === +prior : value === prior) continue;
      edits.push([destination, value]);
    }
    if (edits.length) changes.push({ row: previous.row, edits });
    else unchanged++;
  }
  const occupied = new Set(master.map(({ row }) => row));
  const destinations = [];
  for (let row = first; destinations.length < inserts.length; row++) {
    if (!occupied.has(row)) destinations.push(row);
  }
  const bottom = Math.max(area.bottom, (destinations.at(-1) ?? last) + Number(table?.totalsRow || false));
  requireRoom(sheet, table, area, bottom);
  const baseStyles = Array.from({ length: headers.length }, (_, index) => sheet.findCell(master.at(-1)?.row || first, area.left + index)?.style);
  growNativeTable(sheet, table, area, bottom);
  for (const { row, edits } of changes) for (const [destination, value] of edits) sheet.getCell(row, area.left + destination).value = value;
  inserts.forEach((item, index) => {
    const row = destinations[index];
    for (let destination = 0; destination < headers.length; destination++) {
      const column = area.left + destination;
      const source = writes.get(destination);
      const value = source == null ? null : item.values[source];
      const cell = sheet.getCell(row, column);
      if (baseStyles[destination] && !Object.keys(cell.style).length) cell.style = structuredClone(baseStyles[destination]);
      if (!empty(value)) cell.value = value;
      else if (source == null && table?.columns[destination]?.calculatedColumnFormula) cell.value = { formula: table.columns[destination].calculatedColumnFormula };
    }
  });
  if ((changes.length || inserts.length) && sheet.workbook.calcProperties) sheet.workbook.calcProperties.fullCalcOnLoad = true;
  const counts = { inserted: inserts.length, updated: changes.length, unchanged, flagged: review.length };
  if (store) ctx.vars[store] = counts;
  if (reviewName) ctx.data[reviewName] = { kind: 'masterUpdateReview', headers: ['Source', 'Source Row', 'Reason', 'Key'], rows: review };
  if (review.length) ctx.warn(`${review.length.toLocaleString()} rows were flagged during the master update.${reviewName ? ` Review the ${reviewName} dataset.` : ''}`);
  ctx.record(inserts.length + changes.length);
  return `Master report · ${counts.inserted} inserted · ${counts.updated} updated · ${counts.unchanged} unchanged · ${counts.flagged} flagged`;
}

function filename(value, extension, used = new Set()) {
  let stem = clean(value).replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-').replace(/^[. ]+|[. ]+$/g, '');
  if (normalized(stem).endsWith(extension)) stem = stem.slice(0, -extension.length).replace(/[. ]+$/g, '');
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)) stem = `_${stem}`;
  stem = stem.slice(0, 155).replace(/[. ]+$/g, '') || 'Report';
  let name = `${stem}${extension}`;
  for (let n = 2; used.has(normalized(name)); n++) name = `${stem} (${n})${extension}`;
  used.add(normalized(name));
  return name;
}

const display = value => value instanceof Date ? value.toISOString().slice(0, 10) : clean(value);

function partitionName(pattern, table, entries, label) {
  const replacements = new Map([['group', label]]);
  return String(pattern || '{group} - Report').replace(/\{([^{}]+)\}/g, (_, token) => {
    const name = clean(token);
    if (!replacements.has(name)) {
      const column = headerIndex(table.headers, name);
      const values = new Set(entries.map(({ row }) => display(row[column])));
      if (values.size > 1) throw new Error(`Filename field "${name}" has several values in group "${label}". Choose a field shared by each group or use a flow variable.`);
      replacements.set(name, [...values][0] || '');
    }
    return replacements.get(name);
  });
}

function reportBook(source, table, entries, columns, formats, p) {
  if (entries.length >= MAX_ROW) throw new Error('The output exceeds Excel\'s row limit.');
  const book = createWorkbook();
  const sheet = book.addWorksheet(clean(p.outputSheet) || 'Report');
  sheet.addRow(columns.map(([, name]) => name));
  for (const { row } of entries) sheet.addRow(columns.map(([column]) => row[column] ?? null));
  columns.forEach(([original, name], index) => {
    const column = index + 1;
    const width = source?.getColumn(original + 1).width;
    const numberFormat = formats.get(index) ?? table.formats?.[original];
    if (width != null) sheet.getColumn(column).width = width;
    else if (p.layout === 'scorecard') {
      const contentWidth = entries.slice(0, 200).reduce((max, { row }) => Math.max(max, display(row[original]).length), name.length);
      sheet.getColumn(column).width = Math.min(48, Math.max(12, contentWidth + 3));
    }
    for (let row = 1; row <= entries.length + 1; row++) {
      const cell = sheet.getCell(row, column);
      const origin = row === 1 ? table.first : table.rowNumbers?.[entries[row - 2].index];
      const style = source && origin != null ? source.findCell(origin, original + 1)?.style : null;
      if (style && Object.keys(style).length) cell.style = structuredClone(style);
      if (row > 1 && numberFormat) cell.numFmt = numberFormat;
    }
  });
  if (p.layout === 'scorecard') {
    sheet.views = [{ state: 'frozen', xSplit: 0, ySplit: 1, topLeftCell: 'A2' }];
    sheet.getRow(1).height = 24;
    for (let index = 1; index <= columns.length; index++) {
      const cell = sheet.getCell(1, index);
      cell.font = { ...cell.font, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF263E55' } };
      cell.alignment = { ...cell.alignment, vertical: 'middle' };
    }
    if (entries.length) {
      const ref = rangeOf({ top: 1, left: 1, bottom: entries.length + 1, right: columns.length });
      sheet.addTable({ name: 'ReportData', ref, style: { theme: 'TableStyleMedium2', showRowStripes: true } });
    }
  }
  return book;
}

async function runExportPackage(ctx, p) {
  const source = p.preserveStyles && !p.sourceData ? ctx.sheet(p.book, p.sheet) : null;
  const table = inputTable(ctx, p);
  const groupFields = itemList(p.groups).map(value => headerIndex(table.headers, value));
  if (!groupFields.length) throw new Error('Choose at least one supervisor, team, or other grouping field.');
  if (!['xlsx', 'zip'].includes(p.format)) throw new Error('Choose separate XLSX files or one ZIP.');
  if (!['scorecard', 'simple'].includes(p.layout)) throw new Error('Choose a recognized report layout.');
  const max = Number(p.maxGroups || 100);
  if (!Number.isInteger(max) || max < 1 || max > 250) throw new Error('Enter a group limit from 1 through 250.');
  const projection = mappingList(p.columns, 'name');
  const columns = projection.length ? projection.map(([column, name]) => [headerIndex(table.headers, column), name]) : table.headers.map((name, column) => [column, name]);
  const names = columns.map(([, name]) => name);
  if (!names.length || new Set(names.map(normalized)).size !== names.length) throw new Error('Choose distinct, nonempty output column names.');
  const formats = new Map(mappingList(p.formats, 'format', 'column').map(([column, format]) => [headerIndex(names, column), format]));
  const groups = new Map();
  table.rows.forEach((row, index) => {
    const values = groupFields.map(column => display(row[column]));
    if (p.skipUnassigned && values.some(value => !value)) return;
    const key = JSON.stringify(values.map(normalized));
    if (!groups.has(key)) groups.set(key, { label: values.map(value => value || 'Unassigned').join(' - '), entries: [] });
    groups.get(key).entries.push({ row, index });
  });
  if (groups.size > max) throw new Error(`The report has ${groups.size} groups, above the selected limit of ${max}.`);
  if (!groups.size) { ctx.warn('No report groups contained rows to export.'); return 'No reports exported'; }
  const used = new Set();
  const planned = [...groups.values()].map(({ label, entries }) => ({ label, entries, name: filename(partitionName(p.filename, table, entries, label), '.xlsx', used) }));
  const files = [];
  for (const { label, entries, name } of planned) {
    ctx.progress?.(files.length, planned.length, `Writing ${label} report`);
    const book = reportBook(source, table, entries, columns, formats, p);
    const bytes = await writeWorkbook(book);
    files.push({ name, bytes, records: entries.length, sheets: 1, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const records = files.reduce((total, file) => total + file.records, 0);
  if (p.format === 'zip') ctx.emit({ name: filename(p.zipName || 'Report Package', '.zip'), bytes: zipFiles(files), records, sheets: files.length, type: 'application/zip' });
  else for (const file of files) ctx.emit(file);
  ctx.record(records);
  return `Exported ${files.length} ${files.length === 1 ? 'report' : 'reports'} with ${records} ${records === 1 ? 'record' : 'records'}`;
}

export const reportOutputActions = [
  {
    id: 'update-master-report', label: 'Update Master Report', category: 'Output',
    description: 'Insert or update records in a master Excel table using one or more key columns. Review source rows with missing or duplicate keys.',
    summarize(p) {
      const where = [p.destBook, p.destSheet, p.destTable || p.destRange].filter(Boolean).join(' / ');
      const keys = mappingList(p.keys, 'destination').map(([, name]) => name);
      return `Insert or update records${where ? ` in ${where}` : ''}${keys.length ? ` by ${keys.join(' and ')}` : ''}`;
    },
    fields: [...sourceFields,
      field('destBook', 'Master workbook', 'text', 'master'),
      field('destSheet', 'Master worksheet', 'text', '', 'Leave blank to find a matching Excel table across worksheets.'),
      field('destTable', 'Excel table name', 'text', '', 'Leave blank to locate an Excel table with the key columns.'),
      field('destRange', 'Or use a destination range', 'text', '', 'For a normal cell range, enter the header and data area, such as B3:G18.'),
      field('destHeaderRow', 'Or use a destination header row', 'number', 0, 'For a normal cell range, use 0 to locate the destination key headers near the top of the sheet.'),
      field('keys', 'Match by columns', 'textarea', 'Rep ID, Week Ending', 'Enter matching column names. Use Incoming name => Master name if they differ.'),
      field('columns', 'Columns to update', 'textarea', '', 'Leave blank to use matching column headers. Use Incoming name => Master name if they differ.'),
      field('blankPolicy', 'When an incoming value is blank', 'select', 'preserve', '', [['preserve', 'Keep the existing value'], ['clear', 'Clear the existing value']]),
      field('storeAs', 'Save counts in a flow variable', 'text', 'masterUpdate'),
      field('reviewData', 'Save flagged rows as a dataset', 'text', '', 'Optional. A later step can export or review this dataset.'),
    ],
    run: runMasterUpdate,
  },
  {
    id: 'export-report-package', label: 'Export Report Package', category: 'Output',
    description: 'Create one formatted XLSX workbook per supervisor, team, or another field, optionally packaged in a ZIP.',
    summarize(p) {
      const groups = itemList(p.groups).join(' and ');
      return `Export ${groups ? `one workbook per ${groups}` : 'report workbooks'}${p.format === 'zip' ? ' in one ZIP' : ' as XLSX files'}`;
    },
    fields: [...sourceFields,
      field('groups', 'Split by columns', 'text', 'Supervisor', 'Use one or more headers, such as Supervisor, Team.'),
      field('skipUnassigned', 'Skip rows with missing grouping values', 'checkbox', false),
      field('format', 'Download as', 'select', 'zip', '', [['zip', 'ZIP of XLSX files'], ['xlsx', 'Separate XLSX files']]),
      field('filename', 'Workbook filename pattern', 'text', '{group} - Report', 'Use {group} for the group name, {Week Ending} for a field with one value per group, or {{variable}} for a flow variable.'),
      field('zipName', 'ZIP filename', 'text', 'Report Package'),
      field('layout', 'Report layout', 'select', 'scorecard', 'Save this action as a preset to reuse its layout, column order, and formats.', [['scorecard', 'Scorecard with filters and frozen header'], ['simple', 'Simple worksheet']]),
      field('outputSheet', 'Worksheet name in each workbook', 'text', 'Report'),
      field('columns', 'Columns to include in order', 'textarea', '', 'Leave blank to include all columns. Use Source name => Output name to rename a column.'),
      field('formats', 'Excel number formats', 'textarea', '', 'One per line, such as Appointment Rate => 0.0%. Use output column names.'),
      field('preserveStyles', 'Copy cell styling from a source worksheet', 'checkbox', true),
      field('maxGroups', 'Maximum group count', 'number', 100),
    ],
    run: runExportPackage,
  },
];
