import { addressOf, coord } from './xlsx-address.mjs';
import { attrs, firstTag, innerText, tag, tags, xml } from './xlsx-xml.mjs';

const sparklineExtension = '{05C60535-1F16-4FD2-B633-F4F36F0B64E0}';
const sparklineNamespace = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main';
const formulaNamespace = 'http://schemas.microsoft.com/office/excel/2006/main';
const groupKeys = [
  'manualMax', 'manualMin', 'lineWeight', 'type', 'dateAxis', 'displayEmptyCellsAs',
  'markers', 'high', 'low', 'first', 'last', 'negative', 'displayXAxis', 'displayHidden',
  'minAxisType', 'maxAxisType', 'rightToLeft',
];
const colorKeys = ['colorSeries', 'colorNegative', 'colorAxis', 'colorMarkers', 'colorFirst', 'colorLast', 'colorHigh', 'colorLow'];
const colorAttributes = ['rgb', 'theme', 'indexed', 'auto', 'tint'];

function pick(values, keys) {
  return Object.fromEntries(keys.filter(key => values?.[key] != null).map(key => [key, values[key]]));
}

function sheetReference(formula, sheet) {
  if (!formula) return {};
  const separator = formula.lastIndexOf('!');
  if (separator < 0) return { formula };
  const prefix = formula.slice(0, separator);
  const name = prefix.startsWith("'") ? prefix.slice(1, -1).replaceAll("''", "'") : prefix;
  const range = formula.slice(separator + 1);
  if (name.toLowerCase() !== sheet.name.toLowerCase()) return { formula };
  return /^\$?[A-Z]{1,3}\$?[1-9]\d{0,6}(?::\$?[A-Z]{1,3}\$?[1-9]\d{0,6})?$/i.test(range)
    ? { range } : { formula };
}

function readSparklineGroup(sheet, match) {
  const body = match[2] || '';
  const list = tags(body, 'sparklines').next().value;
  if (!list) return;
  const sparklines = [];
  const destinations = new Set();
  for (const item of tags(list[2] || '', 'sparkline')) {
    const content = item[2] || '';
    const location = innerText(content, 'sqref')?.trim();
    if (!location) continue;
    let target;
    try { target = coord(location); } catch { continue; }
    const destination = addressOf(target.row, target.col);
    if (destinations.has(destination)) continue;
    destinations.add(destination);
    sparklines.push({ destination, ...sheetReference(innerText(content, 'f'), sheet) });
  }
  if (!sparklines.length) return;
  const colors = {};
  for (const key of colorKeys) {
    const value = firstTag(body, key);
    if (value) colors[key] = pick(value.attrs, colorAttributes);
  }
  const dateReference = body.slice(0, list.index);
  sheet.sparklineGroups.push({
    options: pick(attrs(match[1]), groupKeys), colors, dateSource: sheetReference(innerText(dateReference, 'f'), sheet), sparklines,
  });
}

export function importSparklines(sheet, source) {
  for (const extension of tags(source, 'ext')) {
    if (attrs(extension[1]).uri?.toUpperCase() !== sparklineExtension) continue;
    const list = firstTag(extension[2] || '', 'sparklineGroups');
    for (const group of tags(list?.body || '', 'sparklineGroup')) readSparklineGroup(sheet, group);
  }
}

function serializeReference(sheet, source) {
  return source?.range ? `'${sheet.name.replaceAll("'", "''")}'!${source.range}` : source?.formula;
}

export function exportSparklines(sheet) {
  const groups = sheet.sparklineGroups.map(group => {
    const points = group.sparklines.map(item => {
      const formula = serializeReference(sheet, item);
      return tag('x14:sparkline', {}, (formula ? tag('xm:f', {}, xml(formula)) : '') + tag('xm:sqref', {}, xml(item.destination)));
    }).join('');
    if (!points) return '';
    const colors = colorKeys.filter(key => group.colors?.[key]).map(key => tag(`x14:${key}`, group.colors[key])).join('');
    const dateSource = serializeReference(sheet, group.dateSource);
    const date = dateSource ? tag('xm:f', {}, xml(dateSource)) : '';
    return tag('x14:sparklineGroup', group.options, colors + date + tag('x14:sparklines', {}, points));
  }).join('');
  return groups ? tag('extLst', {}, tag('ext', { uri: sparklineExtension, 'xmlns:x14': sparklineNamespace },
    tag('x14:sparklineGroups', { 'xmlns:xm': formulaNamespace }, groups))) : '';
}
