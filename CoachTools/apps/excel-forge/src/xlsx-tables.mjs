import { bounds, rangeOf } from './xlsx-address.mjs';
import { attrs, DOCUMENT_REL, firstTag, innerText, resolvePath, SHEET_NS, tag, tags, xml, XML_HEAD } from './xlsx-xml.mjs';

const TABLE_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml';
const TABLE_STYLE = /^TableStyle(?:Light(?:[1-9]|1\d|2[01])|Medium(?:[1-9]|1\d|2[0-8])|Dark(?:[1-9]|1[01]))$/;

function overlap(a, b) { return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top; }

export function validateTableName(name) {
  if (!/^[a-z_\\][a-z0-9_.\\]*$/i.test(name) || /^[a-z]{1,3}[1-9]\d*$/i.test(name) || /^r(?:\d+c\d+)?$|^c$/i.test(name) || name.length > 255) throw new Error(`“${name}” is not a valid Excel table name.`);
}

export function recordTable(sheet, config, imported = false) {
  const name = String(config?.name || '').trim();
  if (!imported) validateTableName(name);
  const existing = sheet.workbook.worksheets.flatMap(tab => tab.tables);
  if (!name || existing.some(item => item.name.toLowerCase() === name.toLowerCase())) throw new Error(`An Excel table named “${name}” already exists.`);
  const area = bounds(config.ref);
  if (!imported && (sheet.tables.some(item => overlap(bounds(item.ref), area)) || sheet._merges.some(merge => overlap(merge, area)))) throw new Error('Excel tables cannot overlap another table or merged cells.');
  const headerRow = config.headerRow !== false;
  const totalsRow = config.totalsRow === true;
  if (!imported && area.bottom - area.top < Number(headerRow) + Number(totalsRow)) throw new Error('An Excel table needs at least one data row beyond headers and totals.');
  const columns = [];
  const labels = new Set();
  for (let col = area.left; col <= area.right; col++) {
    const column = config.columns?.[col - area.left] || {};
    const label = String(column.name ?? (headerRow ? sheet.findCell(area.top, col)?.text || '' : `Column${col - area.left + 1}`));
    if ((!label.trim() || label.length > 255 || labels.has(label.toLowerCase())) && !imported) throw new Error('Each Excel table header must be nonempty, at most 255 characters, and unique.');
    labels.add(label.toLowerCase());
    columns.push({ ...column, id: column.id || col - area.left + 1, name: label });
  }
  const style = { theme: 'TableStyleMedium2', showRowStripes: true, ...config.style };
  if (!imported && style.theme && !TABLE_STYLE.test(style.theme)) throw new Error(`“${style.theme}” is not a built-in Excel table style.`);
  const table = { name, displayName: config.displayName || name, ref: rangeOf(area), headerRow, totalsRow, columns, style, autoFilter: config.autoFilter ?? (headerRow ? rangeOf({ ...area, bottom: totalsRow ? area.bottom - 1 : area.bottom }) : false) };
  sheet.tables.push(table);
  return table;
}

export async function importTables(sheet, source, sheetRelationships, archive, sheetPath) {
  let unsupported = false;
  const byId = new Map(sheetRelationships.map(item => [item.Id, item]));
  for (const match of tags(firstTag(source, 'tableParts')?.body || '', 'tablePart')) {
    const id = attrs(match[1])['r:id'];
    const relationship = byId.get(id);
    if (!relationship?.Type?.endsWith('/table') || relationship.TargetMode === 'External') { unsupported = true; continue; }
    const tableXml = await archive.text(resolvePath(sheetPath, relationship.Target));
    const table = firstTag(tableXml, 'table');
    if (!table || table.attrs.tableType && table.attrs.tableType !== 'worksheet') { unsupported = true; continue; }
    const filter = firstTag(table.body, 'autoFilter');
    if (filter?.body.trim()) unsupported = true;
    const columns = Array.from(tags(firstTag(table.body, 'tableColumns')?.body || '', 'tableColumn'), entry => {
      const { id, name, totalsRowLabel, totalsRowFunction } = attrs(entry[1]);
      return { id: Number(id), name, totalsRowLabel, totalsRowFunction, totalsRowFormula: innerText(entry[2] || '', 'totalsRowFormula'), calculatedColumnFormula: innerText(entry[2] || '', 'calculatedColumnFormula') };
    });
    const view = firstTag(table.body, 'tableStyleInfo')?.attrs || {};
    const style = { theme: view.name || '' };
    for (const option of ['showFirstColumn', 'showLastColumn', 'showRowStripes', 'showColumnStripes']) if (view[option] != null) style[option] = view[option] === '1';
    if (view.name && !TABLE_STYLE.test(view.name)) { style.theme = ''; unsupported = true; }
    recordTable(sheet, { ...table.attrs, headerRow: table.attrs.headerRowCount !== '0', totalsRow: table.attrs.totalsRowCount === '1', columns, style, autoFilter: filter?.attrs.ref ?? false }, true);
  }
  return unsupported;
}

function tableXml(table, id) {
  const { name, displayName, ref, columns, style, headerRow, totalsRow } = table;
  const content = [];
  if (table.autoFilter) content.push(tag('autoFilter', { ref: table.autoFilter }));
  const fields = columns.map(column => {
    const formulas = ['calculatedColumnFormula', 'totalsRowFormula'].filter(key => column[key] != null).map(key => tag(key, {}, xml(column[key]))).join('');
    return tag('tableColumn', { id: column.id, name: column.name, totalsRowLabel: column.totalsRowLabel, totalsRowFunction: column.totalsRowFunction }, formulas || undefined);
  });
  content.push(tag('tableColumns', { count: fields.length }, fields.join('')));
  content.push(tag('tableStyleInfo', {
    name: style.theme || undefined, showFirstColumn: Boolean(style.showFirstColumn), showLastColumn: Boolean(style.showLastColumn),
    showRowStripes: Boolean(style.showRowStripes), showColumnStripes: Boolean(style.showColumnStripes)
  }));
  return XML_HEAD + tag('table', { xmlns: SHEET_NS, id, name, displayName, ref, headerRowCount: headerRow ? 1 : 0, totalsRowCount: totalsRow ? 1 : 0, totalsRowShown: totalsRow }, content.join(''));
}

export function exportTables(sheet, files, overrides, sheetRelationships, ids) {
  if (!sheet.tables.length) return '';
  const refs = sheet.tables.map(table => {
    const id = ids.value++;
    const path = `table${id}.xml`;
    const rel = `rId${sheetRelationships.length + 1}`;
    sheetRelationships.push({ Id: rel, Type: `${DOCUMENT_REL}/table`, Target: `../tables/${path}` });
    files.push([`xl/tables/${path}`, tableXml(table, id)]);
    overrides.push([`/xl/tables/${path}`, TABLE_TYPE]);
    return tag('tablePart', { 'r:id': rel });
  });
  return tag('tableParts', { count: refs.length }, refs.join(''));
}
