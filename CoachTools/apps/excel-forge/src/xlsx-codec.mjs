import { addressOf, bounds, columnLetter, columnNumber, coord } from './xlsx-address.mjs';
import { addNativeCharts } from './xlsx-charts.mjs';
import { exportConditionalFormats, importConditionalFormats } from './xlsx-conditional.mjs';
import { exportSparklines, importSparklines } from './xlsx-sparklines.mjs';
import { exportTables, importTables } from './xlsx-tables.mjs';
import { exportPivots } from './xlsx-pivots.mjs';
import { readFormulaMetadata, writeFormulaMetadata } from './xlsx-formula-metadata.mjs';
import { isDateFormat, readStyles, StyleWriter } from './xlsx-styles.mjs';
import { attrs, colorAttributes, DOCUMENT_REL, firstTag, fromXml, innerText, readColor, relationships, relationshipsXml, relationshipPath, resolvePath, SHEET_NS, tag, tags, textRuns, xml, XML_HEAD } from './xlsx-xml.mjs';
import { XlsxArchive, zipEntries } from './xlsx-zip.mjs';

const TYPE_NS = 'http://schemas.openxmlformats.org/package/2006/content-types';
const MS_TYPES = 'application/vnd.openxmlformats-officedocument.';
const PACKAGE_TYPES = 'application/vnd.openxmlformats-package.';
const CP_NS = 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties';
const DAY_MS = 864e5;
const EXCEL_START = Date.UTC(1899, 11, 30);
const EPOCH_SHIFT = 1462;
const PAGE_KEYS = ['paperSize', 'scale', 'firstPageNumber', 'fitToWidth', 'fitToHeight', 'pageOrder', 'orientation', 'usePrinterDefaults', 'blackAndWhite', 'draft', 'cellComments', 'useFirstPageNumber', 'errors', 'horizontalDpi', 'verticalDpi', 'copies'];
const SHEET_FORMAT_KEYS = ['defaultRowHeight', 'defaultColWidth', 'baseColWidth', 'outlineLevelRow', 'outlineLevelCol', 'zeroHeight', 'thickTop', 'thickBottom'];
const SHEET_PROTECT_KEYS = ['sheet','objects','scenarios','formatCells','formatColumns','formatRows','insertColumns','insertRows','insertHyperlinks','deleteColumns','deleteRows','selectLockedCells','sort','autoFilter','pivotTables','selectUnlockedCells','password','algorithmName','hashValue','saltValue','spinCount'];
const HEADER_FOOTER_PARTS = ['oddHeader', 'oddFooter', 'evenHeader', 'evenFooter', 'firstHeader', 'firstFooter'];

function selected(options, keys) {
  const result = {};
  for (const key of keys) if (options?.[key] != null) result[key] = options[key];
  return result;
}

function excelDate(number, date1904) {
  return new Date(Math.round((number + (date1904 ? EPOCH_SHIFT : number < 60 ? 1 : 0)) * DAY_MS + EXCEL_START));
}

function excelSerial(date, date1904) {
  const serial = (date.valueOf() - EXCEL_START) / DAY_MS;
  return serial - (date1904 ? EPOCH_SHIFT : serial < 61 ? 1 : 0);
}

function splitUnion(value) {
  return value.match(/(?:'[^']*(?:''[^']*)*'|[^,'])+/g)?.map(part => part.trim()).filter(Boolean) || [];
}

function translatedFormula(formula, anchor, destination) {
  const origin = coord(anchor);
  const target = coord(destination);
  const rowDelta = target.row - origin.row;
  const colDelta = target.col - origin.col;
  return formula.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|\[[^\]]*\]|(?<![\w.])(?<fixedCol>\$?)(?<letter>[A-Z]{1,3})(?<fixedRow>\$?)(?<row>[1-9]\d{0,6})(?![\w.!]|\s*\()/gi, (token, ...args) => {
    const { fixedCol, letter, fixedRow, row } = args.at(-1) || {};
    if (!letter) return token;
    try {
      return fixedCol + columnLetter(columnNumber(letter) + (fixedCol ? 0 : colDelta)) + fixedRow + addressOf(Number(row) + (fixedRow ? 0 : rowDelta), 1).slice(1);
    } catch { return '#REF!'; }
  });
}

function cellValue(type, stored, body, date1904, style, shared) {
  if (type === 's') return shared[Number(stored)] ?? '';
  if (type === 'inlineStr') return textRuns(firstTag(body, 'is')?.body || '');
  if (type === 'str') return stored ?? '';
  if (type === 'b') return stored === '1' || stored === 'true';
  if (type === 'd') {
    const date = new Date(stored);
    return Number.isNaN(date.valueOf()) ? null : date;
  }
  if (type === 'e') return { error: stored || '#VALUE!' };
  if (stored == null || stored === '') return null;
  const number = Number(stored);
  if (!Number.isFinite(number)) return stored;
  return isDateFormat(style.numFmt) ? excelDate(number, date1904) : number;
}

function readFilter(source) {
  return firstTag(source, 'autoFilter')?.attrs.ref;
}

function readViews(source) {
  return Array.from(tags(firstTag(source, 'sheetViews')?.body || '', 'sheetView'), match => {
    const config = attrs(match[1]);
    const pane = firstTag(match[2] || '', 'pane')?.attrs || {};
    const selection = [...tags(match[2] || '', 'selection')].at(-1);
    const view = { ...config, state: pane.state === 'frozenSplit' ? 'frozen' : pane.state || 'normal' };
    for (const key of ['showGridLines', 'showRowColHeaders', 'showZeros', 'rightToLeft', 'tabSelected']) if (view[key] != null) view[key] = view[key] !== '0';
    for (const key of ['xSplit', 'ySplit']) if (pane[key] != null) view[key] = Number(pane[key]);
    if (pane.topLeftCell) view.topLeftCell = pane.topLeftCell;
    if (selection) view.activeCell = attrs(selection[1]).activeCell;
    return view;
  });
}

function readProtection(values) {
  if (!values) return undefined;
  const protection = {};
  for (const key of SHEET_PROTECT_KEYS) {
    if (values[key] == null) continue;
    protection[key] = key === 'spinCount' ? Number(values[key]) : /^(?:password|algorithmName|hashValue|saltValue)$/.test(key) ? values[key] : values[key] === '1';
  }
  return protection;
}

function readSheetMetadata(sheet, source) {
  const format = firstTag(source, 'sheetFormatPr')?.attrs || {};
  const properties = firstTag(source, 'sheetPr')?.body || '';
  for (const key of SHEET_FORMAT_KEYS) if (format[key] != null) sheet.properties[key] = Number(format[key]);
  const tabColor = readColor(firstTag(properties, 'tabColor')?.attrs);
  if (tabColor) sheet.properties.tabColor = tabColor;
  const filter = readFilter(source);
  if (filter) sheet.autoFilter = filter;
  sheet.views = readViews(source);
  sheet.sheetProtection = readProtection(firstTag(source, 'sheetProtection')?.attrs);
  const page = firstTag(source, 'pageSetup')?.attrs || {};
  for (const key of PAGE_KEYS) if (page[key] != null) sheet.pageSetup[key] = /^\d+$/.test(page[key]) ? Number(page[key]) : page[key];
  const margins = firstTag(source, 'pageMargins')?.attrs;
  if (margins) sheet.pageSetup.margins = Object.fromEntries(Object.entries(margins).map(([key, value]) => [key, Number(value)]));
  const setupProperties = firstTag(properties, 'pageSetUpPr')?.attrs || {};
  if (setupProperties.fitToPage === '1') sheet.pageSetup.fitToPage = true;
  const footer = firstTag(source, 'headerFooter');
  if (footer) {
    for (const key of ['differentOddEven', 'differentFirst', 'scaleWithDoc', 'alignWithMargins']) if (footer.attrs[key] != null) sheet.headerFooter[key] = footer.attrs[key] === '1';
    for (const key of HEADER_FOOTER_PARTS) {
      const content = innerText(footer.body, key);
      if (content != null) sheet.headerFooter[key] = content;
    }
  }
  for (const match of tags(firstTag(source, 'dataValidations')?.body || '', 'dataValidation')) {
    const { sqref, errorStyle, ...validation } = attrs(match[1]);
    if (!sqref) continue;
    for (const key of ['allowBlank', 'showInputMessage', 'showErrorMessage', 'showDropDown']) if (validation[key] != null) validation[key] = validation[key] === '1';
    validation.errorStyle = errorStyle;
    validation.formulae = ['formula1', 'formula2'].map(key => innerText(match[2] || '', key)).filter(value => value != null);
    sheet.dataValidations.add(sqref, validation);
  }
}

function readRows(sheet, source, styles, shared, date1904, dynamicMetadata) {
  for (const match of tags(firstTag(source, 'cols')?.body || '', 'col')) {
    const config = attrs(match[1]);
    const start = Number(config.min);
    const end = Number(config.max);
    if (start < 1 || start > end || end > 16384) continue;
    for (let col = start; col <= end; col++) {
      const column = sheet.getColumn(col);
      if (config.width != null) column.width = Number(config.width);
      if (config.hidden === '1') column.hidden = true;
      if (config.outlineLevel != null) column.outlineLevel = Number(config.outlineLevel);
      if (styles[Number(config.style)]) column.style = { ...styles[Number(config.style)] };
    }
  }
  const sharedFormulas = new Map();
  const pending = [];
  let previous = 0;
  for (const match of tags(firstTag(source, 'sheetData')?.body || '', 'row')) {
    const config = attrs(match[1]);
    const number = Number(config.r || previous + 1);
    const row = sheet.getRow(number);
    previous = number;
    if (config.ht != null) row.height = Number(config.ht);
    if (config.hidden === '1') row.hidden = true;
    if (config.outlineLevel != null) row.outlineLevel = Number(config.outlineLevel);
    if (styles[Number(config.s)]) row.style = { ...styles[Number(config.s)] };
    let cellNumber = 0;
    for (const element of tags(match[2] || '', 'c')) {
      const value = attrs(element[1]);
      const cell = value.r ? sheet.getCell(value.r) : row.getCell(cellNumber + 1);
      cellNumber = cell.col;
      const format = styles[Number(value.s)];
      if (format) cell.style = format;
      const body = element[2] || '';
      const formula = firstTag(body, 'f');
      const raw = innerText(body, 'v');
      const stored = formula && raw == null ? null : cellValue(value.t, raw, body, date1904, cell.style, shared);
      if (!formula) { cell.value = stored; continue; }
      const result = stored == null ? {} : { result: stored };
      if (formula.attrs.t === 'shared') {
        if (formula.body) sharedFormulas.set(formula.attrs.si, { address: cell.address, formula: fromXml(formula.body) });
        else {
          pending.push({ cell, index: formula.attrs.si, result });
          continue;
        }
      }
      const metadata = formula.attrs.t === 'array' ? { shareType: 'array', ref: formula.attrs.ref } : formula.attrs.t === 'dataTable' ? { formulaAttributes: { ...formula.attrs } } : {};
      if (dynamicMetadata.has(Number(value.cm))) metadata.dynamicArray = true;
      cell.value = { formula: fromXml(formula.body), ...result, ...metadata };
    }
  }
  for (const item of pending) {
    const source = sharedFormulas.get(item.index);
    if (!source) throw new Error(`A shared formula in ${sheet.name}!${item.cell.address} is missing its base formula.`);
    item.cell.value = { formula: translatedFormula(source.formula, source.address, item.cell.address), ...item.result };
  }
  for (const match of tags(firstTag(source, 'mergeCells')?.body || '', 'mergeCell')) {
    const range = attrs(match[1]).ref;
    if (!range) continue;
    const area = bounds(range);
    if ((area.right - area.left + 1) * (area.bottom - area.top + 1) > 250000) throw new Error(`The merged area ${sheet.name}!${range} exceeds the supported size.`);
    sheet.mergeCellsWithoutStyle(range);
  }
}

function readLinks(sheet, source, sheetRel) {
  const byId = new Map(sheetRel.map(rel => [rel.Id, rel.Target]));
  for (const match of tags(firstTag(source, 'hyperlinks')?.body || '', 'hyperlink')) {
    const values = attrs(match[1]);
    const reference = values.ref;
    const external = byId.get(values['r:id']);
    if (!reference || !external && !values.location) continue;
    const at = bounds(reference);
    const cell = sheet.getCell(at.top, at.left);
    const link = `${external || ''}${values.location ? `#${values.location}` : ''}`;
    if (cell.type === 6) sheet._hyperlinks.set(cell.address, { hyperlink: link, tooltip: values.tooltip });
    else cell.value = { text: cell.text || values.display || link, hyperlink: link, tooltip: values.tooltip };
  }
}

async function readNotes(sheet, archive, path, sheetRel) {
  const link = sheetRel.find(item => item.Type?.endsWith('/comments'));
  if (!link) return;
  const source = await archive.text(resolvePath(path, link.Target));
  for (const match of tags(firstTag(source, 'commentList')?.body || '', 'comment')) {
    const address = attrs(match[1]).ref;
    if (address) sheet.getCell(address).note = textRuns(match[2] || '');
  }
}

export async function loadXlsx(workbook, bytes) {
  const archive = new XlsxArchive(bytes);
  const root = relationships(await archive.text('_rels/.rels'));
  const part = root.find(rel => rel.Type?.endsWith('/officeDocument'))?.Target || 'xl/workbook.xml';
  const workbookPath = resolvePath('', part);
  const book = await archive.text(workbookPath);
  if (!book) throw new Error('The XLSX archive does not contain a workbook.');
  const linked = relationships(await archive.text(relationshipPath(workbookPath)));
  const byId = new Map(linked.map(rel => [rel.Id, rel]));
  const getPart = type => linked.find(rel => rel.Type?.endsWith(`/${type}`) && rel.TargetMode !== 'External')?.Target;
  const styleTarget = getPart('styles');
  const stringsTarget = getPart('sharedStrings');
  const themeTarget = getPart('theme');
  const [styleXml, stringsXml, themeXml, metadataXml] = await Promise.all([styleTarget, stringsTarget, themeTarget, getPart('sheetMetadata')]
    .map(target => target && archive.text(resolvePath(workbookPath, target))));
  const dynamicMetadata = readFormulaMetadata(metadataXml);
  const { styles, dxf, indexedColors } = readStyles(styleXml);
  const shared = Array.from(tags(stringsXml || '', 'si'), match => textRuns(match[2] || ''));
  workbook.worksheets.length = 0;
  workbook._nextSheetId = 1;
  workbook._themeXml = themeXml;
  workbook._indexedColors = indexedColors;
  workbook.compatibilityWarnings.length = 0;
  workbook.properties.date1904 = firstTag(book, 'workbookPr')?.attrs.date1904 === '1';
  const date1904 = workbook.properties.date1904;
  const defined = firstTag(book, 'definedNames')?.body || '';
  workbook.definedNames.model = Array.from(tags(defined, 'definedName'), match => {
    const settings = attrs(match[1]);
    return { name: settings.name, localSheetId: settings.localSheetId, hidden: settings.hidden, ranges: splitUnion(fromXml(match[2] || '')) };
  }).filter(item => item.name && item.ranges.length);
  const supportedSheets = new Map();
  const structuralLosses = new Set();
  let index = 0;
  for (const match of tags(firstTag(book, 'sheets')?.body || '', 'sheet')) {
    const config = attrs(match[1]);
    const record = byId.get(config['r:id']) || byId.get(config.id);
    const oldIndex = index++;
    if (!record?.Type?.endsWith('/worksheet') || record.TargetMode === 'External') {
      structuralLosses.add('non-worksheet tabs');
      continue;
    }
    const path = resolvePath(workbookPath, record.Target);
    const source = await archive.text(path);
    if (!source) throw new Error(`Worksheet “${config.name}” is missing from the workbook archive.`);
    const sheet = workbook.addWorksheet(config.name, { state: config.state });
    supportedSheets.set(oldIndex, workbook.worksheets.length - 1);
    readSheetMetadata(sheet, source);
    if (importConditionalFormats(sheet, source, dxf)) structuralLosses.add('unsupported conditional formatting rules');
    importSparklines(sheet, source);
    readRows(sheet, source, styles, shared, date1904, dynamicMetadata);
    const sheetRel = relationships(await archive.text(relationshipPath(path)));
    if (await importTables(sheet, source, sheetRel, archive, path)) structuralLosses.add('some native table features');
    readLinks(sheet, source, sheetRel);
    await readNotes(sheet, archive, path, sheetRel);
  }
  if (!workbook.worksheets.length) throw new Error('The workbook contains no supported worksheets.');
  workbook.definedNames.model = workbook.definedNames.model.filter(item => item.localSheetId == null || supportedSheets.has(Number(item.localSheetId)));
  for (const item of workbook.definedNames.model) {
    if (item.localSheetId == null) continue;
    item.localSheetId = supportedSheets.get(Number(item.localSheetId));
    const sheet = workbook.worksheets[item.localSheetId];
    if (item.name === '_xlnm.Print_Area') sheet.pageSetup.printArea = item.ranges.map(range => range.slice(range.lastIndexOf('!') + 1).replace(/\$/g, '')).join('&&');
  }
  for (const [pattern, label] of [
    [/(?:^|\/)vbaProject\.bin$/i, 'macros'], [/(?:^|\/)activeX\//i, 'ActiveX controls'], [/(?:^|\/)drawings\/drawing/i, 'drawings or images'],
    [/(?:^|\/)charts\//i, 'native charts'], [/(?:^|\/)pivot(?:Tables|Cache)\//i, 'native pivot tables'],
    [/(?:^|\/)externalLinks\//i, 'external workbook links'], [/(?:^|\/)slicers\//i, 'slicers'], [/(?:^|\/)threadedComments\//i, 'threaded comments'], [/(?:^|\/)connections\.xml$/i, 'data connections']
  ]) if ([...archive.entries.keys()].some(path => pattern.test(path))) structuralLosses.add(label);
  if (structuralLosses.size) workbook.compatibilityWarnings.push(`This workbook contains ${[...structuralLosses].join(', ')}. These features will be omitted from generated copies.`);
}

function safeText(value) {
  const result = String(value ?? '');
  if (result.length > 32767) throw new Error('Excel permits up to 32,767 characters in a cell.');
  return result;
}

function inlineText(value) {
  return tag('is', {}, tag('t', { 'xml:space': 'preserve' }, xml(safeText(value))));
}

function serializedValue(input, date1904, cached) {
  if (input == null) return {};
  if (input instanceof Date) {
    if (Number.isNaN(input.valueOf())) return { type: 'e', body: tag('v', {}, '#VALUE!') };
    return { date: true, body: tag('v', {}, excelSerial(input, date1904)) };
  }
  if (typeof input === 'number') return Number.isFinite(input) ? { body: tag('v', {}, input) } : { type: 'e', body: tag('v', {}, '#NUM!') };
  if (typeof input === 'boolean') return { type: 'b', body: tag('v', {}, Number(input)) };
  if (input?.error) return { type: 'e', body: tag('v', {}, xml(input.error)) };
  if (input?.hyperlink) input = input.text ?? input.hyperlink;
  if (Array.isArray(input?.richText)) input = input.richText.map(run => run.text).join('');
  return cached ? { type: 'str', body: tag('v', {}, xml(safeText(input))) } : { type: 'inlineStr', body: inlineText(input) };
}

function cellXml(cell, styles, date1904, formulaMetadata) {
  const value = cell._master ? null : cell.value;
  const formula = value?.formula;
  const { type, body, date } = serializedValue(formula == null ? value : value.result, date1904, formula != null);
  const format = styles.add(cell.style, date ? 'yyyy-mm-dd hh:mm:ss' : undefined);
  if (formula == null && !body && !format && !cell.note) return '';
  const properties = { r: cell.address, s: format || undefined, t: type };
  if (formula == null) return tag('c', properties, body);
  const text = String(formula).replace(/^=/, '');
  if (value.dynamicArray) {
    formulaMetadata.dynamic = true;
    properties.cm = 1;
  }
  const formulaOptions = value.dynamicArray || value.shareType === 'array' ?
    { t: 'array', ref: value.ref || cell.address } : value.formulaAttributes || {};
  return tag('c', properties, tag('f', formulaOptions, xml(text)) + (body || ''));
}

function viewXml(view, index) {
  const values = selected(view, ['showGridLines', 'showRowColHeaders', 'showZeros', 'rightToLeft', 'tabSelected', 'showOutlineSymbols', 'showWhiteSpace', 'zoomScale', 'zoomScaleNormal', 'zoomScaleSheetLayoutView', 'zoomScalePageLayoutView']);
  const frozen = view.state === 'frozen' || view.state === 'frozenSplit';
  const split = view.state === 'split';
  const x = Number(view.xSplit) || 0;
  const y = Number(view.ySplit) || 0;
  const activePane = x && y ? 'bottomRight' : x ? 'topRight' : 'bottomLeft';
  const topLeftCell = view.topLeftCell || (frozen && (x || y) ? addressOf(y + 1, x + 1) : undefined);
  const pane = (frozen || split) && (x || y) ? tag('pane', { xSplit: x || undefined, ySplit: y || undefined, topLeftCell, activePane, state: view.state }) : '';
  const activeCell = view.activeCell || topLeftCell || 'A1';
  const selection = tag('selection', { pane: pane ? activePane : undefined, activeCell, sqref: activeCell });
  return tag('sheetView', { workbookViewId: index, ...values, view: view.style || view.view }, pane + selection);
}

function cellAddress(value) {
  if (typeof value === 'string') return value;
  if (value?.row && value?.column) return addressOf(value.row, value.column);
  return '';
}

function filterAddress(value) {
  if (typeof value === 'string') return value;
  if (!value?.from || !value?.to) return '';
  return `${cellAddress(value.from)}:${cellAddress(value.to)}`;
}

function validationXml(validations) {
  const rows = Object.entries(validations || {});
  if (!rows.length) return '';
  const content = rows.map(([address, rule]) => tag('dataValidation', {
    ...selected(rule, ['type', 'operator', 'allowBlank', 'showInputMessage', 'showErrorMessage', 'showDropDown', 'errorStyle', 'errorTitle', 'error', 'promptTitle', 'prompt']), sqref: address
  }, rule.formulae?.map((value, index) => tag(`formula${index + 1}`, {}, xml(String(value).replace(/^=/, '')))).join('') || undefined));
  return tag('dataValidations', { count: rows.length }, content.join(''));
}

function sheetNotes(notes) {
  const authors = tag('authors', {}, tag('author', {}, 'Excel Forge'));
  const comments = tag('commentList', {}, notes.map(([address, note]) => tag('comment', { ref: address, authorId: 0 }, tag('text', {}, tag('t', { 'xml:space': 'preserve' }, xml(note))))).join(''));
  const xmlText = XML_HEAD + tag('comments', { xmlns: SHEET_NS }, authors + comments);
  const meta = '<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout>';
  const shapeType = '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>';
  const shapes = notes.map(([address], index) => {
    const { row, col } = coord(address);
    return `<v:shape id="_x0000_s${1025 + index}" type="#_x0000_t202" style="position:absolute;width:144pt;height:80pt;z-index:1;visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto"><v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/><v:textbox style="mso-direction-alt:auto"/><x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:AutoFill>False</x:AutoFill><x:Row>${row - 1}</x:Row><x:Column>${col - 1}</x:Column></x:ClientData></v:shape>`;
  }).join('');
  const vml = `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">${meta}${shapeType}${shapes}</xml>`;
  return { xmlText, vml };
}

function writeSheet(sheet, date1904, styles, number, parts, overrides, tableIds, pivots, formulaMetadata) {
  const rows = [];
  const notes = [];
  const links = [];
  const sheetRel = [];
  let rowMin = Infinity;
  let rowMax = 0;
  let colMin = Infinity;
  let colMax = 0;
  for (const [index, row] of [...sheet._rows].sort(([a], [b]) => a - b)) {
    const cells = [];
    for (const [col, cell] of [...row._cells].sort(([a], [b]) => a - b)) {
      const text = cellXml(cell, styles, date1904, formulaMetadata);
      if (!text) continue;
      cells.push(text);
      rowMin = Math.min(rowMin, index);
      rowMax = Math.max(rowMax, index);
      colMin = Math.min(colMin, col);
      colMax = Math.max(colMax, col);
      const link = sheet._hyperlinks.get(cell.address) || cell.value;
      if (link?.hyperlink) {
        const hyperlink = String(link.hyperlink);
        const values = { ref: cell.address, tooltip: link.tooltip };
        if (hyperlink.startsWith('#')) values.location = hyperlink.slice(1);
        else {
          const id = `rId${sheetRel.length + 1}`;
          sheetRel.push({ Id: id, Type: `${DOCUMENT_REL}/hyperlink`, Target: hyperlink, TargetMode: 'External' });
          values['r:id'] = id;
        }
        links.push(tag('hyperlink', values));
      }
      if (cell.note != null) {
        const note = typeof cell.note === 'string' ? cell.note : cell.note.texts?.map(item => item.text).join('') || String(cell.note);
        notes.push([cell.address, note]);
      }
    }
    const format = styles.add(row.style);
    if (!cells.length && row.height == null && !row.hidden && !row.outlineLevel && !format) continue;
    rows.push(tag('row', { r: index, ht: row.height, customHeight: row.height == null ? undefined : 1, hidden: row.hidden || undefined, outlineLevel: row.outlineLevel || undefined, s: format || undefined, customFormat: format ? 1 : undefined }, cells.length ? cells.join('') : undefined));
  }
  const columns = [];
  for (const [index, col] of [...sheet._columns].sort(([a], [b]) => a - b)) {
    const format = styles.add(col.style);
    if (col.width == null && !col.hidden && !col.outlineLevel && !format) continue;
    columns.push(tag('col', { min: index, max: index, width: col.width, customWidth: col.width == null ? undefined : 1, hidden: col.hidden || undefined, outlineLevel: col.outlineLevel || undefined, style: format || undefined }));
  }
  const sheetProps = sheet.properties.tabColor ? tag('tabColor', colorAttributes(sheet.properties.tabColor)) : '';
  const pageSetupProps = sheet.pageSetup.fitToPage ? tag('pageSetUpPr', { fitToPage: 1 }) : '';
  const view = sheet.views[0] || {};
  const format = { defaultRowHeight: 15, ...selected(sheet.properties, SHEET_FORMAT_KEYS) };
  const filter = filterAddress(sheet.autoFilter);
  const merges = sheet.model.merges;
  const margins = { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3, ...sheet.pageSetup.margins };
  const pageSetup = selected(sheet.pageSetup, PAGE_KEYS);
  const footer = HEADER_FOOTER_PARTS.filter(key => sheet.headerFooter[key] != null).map(key => tag(key, {}, xml(sheet.headerFooter[key]))).join('');
  const chartDrawing = addNativeCharts(sheet, number, parts, overrides, sheetRel);
  let noteDrawing = '';
  if (notes.length) {
    const id = `rId${sheetRel.length + 2}`;
    const noteParts = sheetNotes(notes);
    noteDrawing = tag('legacyDrawing', { 'r:id': id });
    sheetRel.push({ Id: `rId${sheetRel.length + 1}`, Type: `${DOCUMENT_REL}/comments`, Target: `../comments${number}.xml` });
    sheetRel.push({ Id: id, Type: `${DOCUMENT_REL}/vmlDrawing`, Target: `../drawings/vmlDrawing${number}.vml` });
    parts.push([`xl/comments${number}.xml`, noteParts.xmlText], [`xl/drawings/vmlDrawing${number}.vml`, noteParts.vml]);
    overrides.push([`/xl/comments${number}.xml`, `${MS_TYPES}spreadsheetml.comments+xml`]);
  }
  const tables = exportTables(sheet, parts, overrides, sheetRel, tableIds);
  exportPivots(sheet, parts, overrides, sheetRel, pivots);
  if (sheetRel.length) parts.push([`xl/worksheets/_rels/sheet${number}.xml.rels`, relationshipsXml(sheetRel)]);
  for (const group of sheet.sparklineGroups) for (const sparkline of group.sparklines) {
    const { row, col } = coord(sparkline.destination);
    rowMin = Math.min(rowMin, row);
    rowMax = Math.max(rowMax, row);
    colMin = Math.min(colMin, col);
    colMax = Math.max(colMax, col);
  }
  const dimension = colMax && rowMax ? `${addressOf(rowMin, colMin)}:${addressOf(rowMax, colMax)}` : 'A1';
  return XML_HEAD + tag('worksheet', { xmlns: SHEET_NS, 'xmlns:r': DOCUMENT_REL }, [
    sheetProps || pageSetupProps ? tag('sheetPr', {}, sheetProps + pageSetupProps) : '',
    tag('dimension', { ref: dimension }),
    tag('sheetViews', {}, viewXml(view, 0)),
    tag('sheetFormatPr', format),
    columns.length ? tag('cols', {}, columns.join('')) : '',
    tag('sheetData', {}, rows.join('')),
    sheet.sheetProtection ? tag('sheetProtection', selected(sheet.sheetProtection, SHEET_PROTECT_KEYS)) : '',
    filter ? tag('autoFilter', { ref: filter }) : '',
    merges.length ? tag('mergeCells', { count: merges.length }, merges.map(ref => tag('mergeCell', { ref })).join('')) : '',
    exportConditionalFormats(sheet, styles),
    validationXml(sheet.dataValidations.model),
    links.length ? tag('hyperlinks', {}, links.join('')) : '',
    tag('pageMargins', margins),
    Object.keys(pageSetup).length ? tag('pageSetup', pageSetup) : '',
    footer ? tag('headerFooter', selected(sheet.headerFooter, ['differentOddEven', 'differentFirst', 'scaleWithDoc', 'alignWithMargins']), footer) : '',
    chartDrawing,
    noteDrawing,
    tables,
    exportSparklines(sheet)
  ].join(''));
}

function coreProperties(workbook) {
  const time = value => (value instanceof Date && !Number.isNaN(value.valueOf()) ? value : new Date()).toISOString();
  return XML_HEAD + tag('cp:coreProperties', { 'xmlns:cp': CP_NS, 'xmlns:dc': 'http://purl.org/dc/elements/1.1/', 'xmlns:dcterms': 'http://purl.org/dc/terms/', 'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance' }, [
    tag('dc:creator', {}, xml(workbook.creator || 'Excel Forge')),
    tag('cp:lastModifiedBy', {}, xml(workbook.lastModifiedBy || 'Excel Forge')),
    tag('dcterms:created', { 'xsi:type': 'dcterms:W3CDTF' }, time(workbook.created)),
    tag('dcterms:modified', { 'xsi:type': 'dcterms:W3CDTF' }, time(workbook.modified))
  ].join(''));
}

function definedNamesXml(workbook) {
  const names = workbook.definedNames.model.filter(item => item.name !== '_xlnm.Print_Area');
  workbook.worksheets.forEach((sheet, index) => {
    const setup = sheet.pageSetup;
    const escaped = `'${sheet.name.replace(/'/g, "''")}'`;
    if (setup.printArea) {
      const ranges = setup.printArea.split('&&').map(range => {
        const area = bounds(range);
        return `${escaped}!$${columnLetter(area.left)}$${area.top}:$${columnLetter(area.right)}$${area.bottom}`;
      });
      names.push({ name: '_xlnm.Print_Area', localSheetId: index, ranges });
    }
  });
  const content = names.filter(item => item.ranges.length).map(({ name, localSheetId, hidden, ranges }) => tag('definedName', { name, localSheetId, hidden }, xml(ranges.join(',')))).join('');
  return content ? tag('definedNames', {}, content) : '';
}

export async function writeXlsx(workbook) {
  if (!workbook.worksheets.length) throw new Error('Add at least one worksheet before exporting.');
  if (!workbook.worksheets.some(sheet => sheet.state === 'visible')) throw new Error('Unhide at least one worksheet before exporting.');
  const styles = new StyleWriter(workbook._indexedColors);
  const parts = [];
  const workbookRel = [];
  const tableIds = { value: 1 };
  const pivots = { nextId: 1, relationships: [], caches: [] };
  const formulaMetadata = { dynamic: false };
  const overrides = [
    ['/xl/workbook.xml', `${MS_TYPES}spreadsheetml.sheet.main+xml`], ['/docProps/core.xml', `${PACKAGE_TYPES}core-properties+xml`], ['/xl/styles.xml', `${MS_TYPES}spreadsheetml.styles+xml`]
  ];
  const rootRel = [
    { Id: 'rId1', Type: `${DOCUMENT_REL}/officeDocument`, Target: 'xl/workbook.xml' },
    { Id: 'rId2', Type: `${PACKAGE_REL_NAMESPACE()}/metadata/core-properties`, Target: 'docProps/core.xml' }
  ];
  const sheets = workbook.worksheets.map((sheet, index) => {
    const number = index + 1;
    const part = `worksheets/sheet${number}.xml`;
    const id = `rId${number}`;
    workbookRel.push({ Id: id, Type: `${DOCUMENT_REL}/worksheet`, Target: part });
    overrides.push([`/xl/${part}`, `${MS_TYPES}spreadsheetml.worksheet+xml`]);
    parts.push([`xl/${part}`, writeSheet(sheet, workbook.properties.date1904, styles, number, parts, overrides, tableIds, pivots, formulaMetadata)]);
    return tag('sheet', { name: sheet.name, sheetId: number, state: sheet.state === 'visible' ? undefined : sheet.state, 'r:id': id });
  });
  workbookRel.push({ Id: `rId${sheets.length + 1}`, Type: `${DOCUMENT_REL}/styles`, Target: 'styles.xml' });
  if (workbook._themeXml) {
    overrides.push(['/xl/theme/theme1.xml', `${MS_TYPES}theme+xml`]);
    workbookRel.push({ Id: `rId${sheets.length + 2}`, Type: `${DOCUMENT_REL}/theme`, Target: 'theme/theme1.xml' });
    parts.push(['xl/theme/theme1.xml', workbook._themeXml]);
  }
  workbookRel.push(...pivots.relationships);
  if (formulaMetadata.dynamic) {
    workbookRel.push({ Id: 'rIdFormulaMetadata', Type: `${DOCUMENT_REL}/sheetMetadata`, Target: 'metadata.xml' });
    overrides.push(['/xl/metadata.xml', `${MS_TYPES}spreadsheetml.sheetMetadata+xml`]);
    parts.push(['xl/metadata.xml', writeFormulaMetadata()]);
  }
  const workbookXml = XML_HEAD + tag('workbook', { xmlns: SHEET_NS, 'xmlns:r': DOCUMENT_REL }, [
    tag('workbookPr', { date1904: workbook.properties.date1904 || undefined }),
    tag('bookViews', {}, tag('workbookView', { activeTab: workbook.worksheets.findIndex(sheet => sheet.state === 'visible') })),
    tag('sheets', {}, sheets.join('')),
    definedNamesXml(workbook),
    tag('calcPr', { calcId: 191029, fullCalcOnLoad: formulaMetadata.dynamic || workbook.calcProperties.fullCalcOnLoad !== false, forceFullCalc: workbook.calcProperties.forceFullCalc || undefined, calcMode: workbook.calcProperties.calcMode }),
    pivots.caches.length ? tag('pivotCaches', {}, pivots.caches.join('')) : '',
  ].join(''));
  const content = XML_HEAD + tag('Types', { xmlns: TYPE_NS }, [
    tag('Default', { Extension: 'rels', ContentType: `${PACKAGE_TYPES}relationships+xml` }),
    tag('Default', { Extension: 'xml', ContentType: 'application/xml' }),
    tag('Default', { Extension: 'vml', ContentType: 'application/vnd.openxmlformats-officedocument.vmlDrawing' }),
    ...overrides.map(([PartName, ContentType]) => tag('Override', { PartName, ContentType }))
  ].join(''));
  return zipEntries([
    ['[Content_Types].xml', content], ['_rels/.rels', relationshipsXml(rootRel)], ['xl/workbook.xml', workbookXml],
    ['xl/_rels/workbook.xml.rels', relationshipsXml(workbookRel)], ['xl/styles.xml', styles.write()], ['docProps/core.xml', coreProperties(workbook)], ...parts
  ]);
}

function PACKAGE_REL_NAMESPACE() { return 'http://schemas.openxmlformats.org/package/2006/relationships'; }
