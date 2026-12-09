import { bounds, columnLetter, coord, MAX_COLUMN, MAX_ROW } from './xlsx-address.mjs';
import { DOCUMENT_REL, relationshipsXml, tag, xml, XML_HEAD } from './xlsx-xml.mjs';

const CHART_NS = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const DRAWING_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const DRAWING_SHEET_NS = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
const CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.drawing';
const MAX_POINTS = 10000;

const chartTag = (name, content, options = {}) => tag(`c:${name}`, options, content);
const chartProperty = (name, val) => chartTag(name, undefined, { val });

function seriesRange(range) {
  const selected = bounds(range);
  const rows = selected.bottom - selected.top + 1;
  const cols = selected.right - selected.left + 1;
  if (rows > 1 && cols > 1) throw new Error(`Chart range ${range} must be one row or one column.`);
  return { ...selected, length: Math.max(rows, cols), vertical: cols === 1 };
}

export function validateChart(chart) {
  if (!['bar', 'column', 'line', 'pie'].includes(chart.type)) throw new Error(`Unknown chart type “${chart.type}”.`);
  const categories = seriesRange(chart.categories);
  const values = seriesRange(chart.values);
  if (categories.length !== values.length) throw new Error('The chart label and value ranges must contain the same number of cells.');
  if (values.length > MAX_POINTS) throw new Error(`Charts support up to ${MAX_POINTS.toLocaleString()} data points.`);
  const from = coord(chart.anchor || 'E2');
  const width = Number(chart.widthColumns ?? 9);
  const height = Number(chart.heightRows ?? 16);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 2 || height < 3 || from.col + width > MAX_COLUMN || from.row + height > MAX_ROW) {
    throw new Error('The chart needs at least two columns and three rows of room inside the worksheet.');
  }
  return { categories, values, from, to: { row: from.row + height, col: from.col + width } };
}

function chartTitle(value) {
  if (!value) return '';
  const run = tag('a:r', {}, tag('a:rPr', { lang: 'en-US' }) + tag('a:t', {}, xml(value)));
  const rich = chartTag('rich', tag('a:bodyPr') + tag('a:lstStyle') + tag('a:p', {}, run));
  return chartTag('title', chartTag('tx', rich) + chartTag('layout') + chartProperty('overlay', 0));
}

function rangeReference(sheet, { top, left, bottom, right }) {
  return `'${sheet.name.replace(/'/g, "''")}'!$${columnLetter(left)}$${top}:$${columnLetter(right)}$${bottom}`;
}

function getValue(cell) {
  if (!cell) return null;
  return cell.formula == null ? cell.value : cell.result;
}

function dataReference(sheet, range, numeric) {
  const formatCode = numeric ? chartTag('formatCode', 'General') : '';
  const points = [];
  for (let index = 0; index < range.length; index++) {
    const cell = sheet.findCell(range.top + (range.vertical ? index : 0), range.left + (range.vertical ? 0 : index));
    const data = getValue(cell);
    if (data == null || data?.error) continue;
    if (numeric && (typeof data !== 'number' || !Number.isFinite(data))) continue;
    points.push(chartTag('pt', chartTag('v', xml(numeric ? data : cell.text)), { idx: index }));
  }
  const refType = numeric ? 'num' : 'str';
  const cache = chartTag(`${refType}Cache`, formatCode + chartProperty('ptCount', range.length) + points.join(''));
  return chartTag(`${refType}Ref`, chartTag('f', xml(rangeReference(sheet, range))) + cache);
}

function chartSeries(sheet, data, chart) {
  const name = chart.seriesName || chart.title || 'Values';
  return chartTag('ser', [chartProperty('idx', 0), chartProperty('order', 0), chartTag('tx', chartTag('v', xml(name))),
    chart.type === 'line' ? chartTag('marker', chartProperty('symbol', 'none')) : '',
    chartTag('cat', dataReference(sheet, data.categories, false)), chartTag('val', dataReference(sheet, data.values, true)),
    chart.type === 'line' ? chartProperty('smooth', 0) : ''].join(''));
}

function axes(horizontal) {
  const xId = 840001;
  const yId = 840002;
  const base = (id, position) => chartProperty('axId', id) + chartTag('scaling', chartProperty('orientation', 'minMax')) + chartProperty('delete', 0) + chartProperty('axPos', position);
  const ticks = chartProperty('majorTickMark', 'none') + chartProperty('minorTickMark', 'none') + chartProperty('tickLblPos', 'nextTo');
  const cat = chartTag('catAx', base(xId, horizontal ? 'l' : 'b') + ticks + chartProperty('crossAx', yId) + chartProperty('crosses', 'autoZero') + chartProperty('auto', 1) + chartProperty('lblAlgn', 'ctr') + chartProperty('lblOffset', 100));
  const value = chartTag('valAx', base(yId, horizontal ? 'b' : 'l') + chartTag('majorGridlines') + chartTag('numFmt', undefined, { formatCode: 'General', sourceLinked: 1 }) + ticks + chartProperty('crossAx', xId) + chartProperty('crosses', 'autoZero') + chartProperty('crossBetween', 'between'));
  return { ids: chartProperty('axId', xId) + chartProperty('axId', yId), chartAxes: cat + value };
}

function writeChartXml(sheet, chart, data) {
  const series = chartSeries(sheet, data, chart);
  const { ids, chartAxes } = axes(chart.type === 'bar');
  let plot;
  if (chart.type === 'pie') plot = chartTag('pieChart', chartProperty('varyColors', 1) + series + chartProperty('firstSliceAng', 0));
  else if (chart.type === 'line') plot = chartTag('lineChart', chartProperty('grouping', 'standard') + chartProperty('varyColors', 0) + series + chartProperty('marker', 0) + chartProperty('smooth', 0) + ids);
  else plot = chartTag('barChart', chartProperty('barDir', chart.type === 'bar' ? 'bar' : 'col') + chartProperty('grouping', 'clustered') + chartProperty('varyColors', 0) + series + chartProperty('gapWidth', 120) + ids);
  const plotArea = chartTag('plotArea', chartTag('layout') + plot + (chart.type === 'pie' ? '' : chartAxes));
  const legend = chart.type === 'pie' ? chartTag('legend', chartProperty('legendPos', 'r') + chartTag('layout') + chartProperty('overlay', 0)) : '';
  return XML_HEAD + chartTag('chartSpace', chartProperty('date1904', sheet.workbook.properties.date1904 ? 1 : 0) + chartProperty('lang', 'en-US') + chartTag('chart', chartTitle(chart.title) + chartProperty('autoTitleDeleted', chart.title ? 0 : 1) + plotArea + legend + chartProperty('plotVisOnly', 1) + chartProperty('dispBlanksAs', 'gap') + chartProperty('showDLblsOverMax', 0)), { 'xmlns:c': CHART_NS, 'xmlns:a': DRAWING_NS, 'xmlns:r': DOCUMENT_REL });
}

function drawingCell(point, name) {
  return tag(`xdr:${name}`, {}, tag('xdr:col', {}, point.col - 1) + tag('xdr:colOff', {}, 0) + tag('xdr:row', {}, point.row - 1) + tag('xdr:rowOff', {}, 0));
}

function chartFrame(chart, data, id) {
  const name = chart.title || `Chart ${id}`;
  const identity = tag('xdr:nvGraphicFramePr', {}, tag('xdr:cNvPr', { id, name }) + tag('xdr:cNvGraphicFramePr'));
  const transform = tag('xdr:xfrm', {}, tag('a:off', { x: 0, y: 0 }) + tag('a:ext', { cx: 0, cy: 0 }));
  const contents = tag('a:graphic', {}, tag('a:graphicData', { uri: CHART_NS }, chartTag('chart', undefined, { 'r:id': `rId${id}` })));
  const frame = tag('xdr:graphicFrame', { macro: '' }, identity + transform + contents);
  return tag('xdr:twoCellAnchor', { editAs: 'oneCell' }, drawingCell(data.from, 'from') + drawingCell(data.to, 'to') + frame + tag('xdr:clientData'));
}

export function addNativeCharts(sheet, number, files, overrides, sheetRelationships) {
  if (!sheet.forgeCharts?.length) return '';
  const relationships = [];
  const drawing = sheet.forgeCharts.map((chart, index) => {
    const id = index + 1;
    const data = validateChart(chart);
    const file = `chart${number}-${id}.xml`;
    relationships.push({ Id: `rId${id}`, Type: `${DOCUMENT_REL}/chart`, Target: `../charts/${file}` });
    const source = chart.sourceSheet == null ? sheet : sheet.workbook.getWorksheet(chart.sourceSheet);
    if (!source) throw new Error(`The source worksheet for chart "${chart.title}" is missing.`);
    files.push([`xl/charts/${file}`, writeChartXml(source, chart, data)]);
    overrides.push([`/xl/charts/${file}`, `${CONTENT_TYPE}ml.chart+xml`]);
    return chartFrame(chart, data, id);
  }).join('');
  const path = `drawing${number}.xml`;
  files.push([`xl/drawings/${path}`, XML_HEAD + tag('xdr:wsDr', { 'xmlns:xdr': DRAWING_SHEET_NS, 'xmlns:a': DRAWING_NS, 'xmlns:c': CHART_NS, 'xmlns:r': DOCUMENT_REL }, drawing)]);
  files.push([`xl/drawings/_rels/${path}.rels`, relationshipsXml(relationships)]);
  overrides.push([`/xl/drawings/${path}`, `${CONTENT_TYPE}+xml`]);
  const id = `rId${sheetRelationships.length + 1}`;
  sheetRelationships.push({ Id: id, Type: `${DOCUMENT_REL}/drawing`, Target: `../drawings/${path}` });
  return tag('drawing', { 'r:id': id });
}
