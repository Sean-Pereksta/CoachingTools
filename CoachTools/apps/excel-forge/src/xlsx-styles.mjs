import { XML_HEAD, SHEET_NS, attrs, colorAttributes, firstTag, readColor, tag, tags } from './xlsx-xml.mjs';

const BUILTINS = new Map(Object.entries({
  0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??',
  14: 'mm-dd-yy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yy h:mm',
  27: 'yyyy-mm-dd', 28: 'yyyy-mm-dd', 29: 'yyyy-mm-dd', 30: 'm/d/yy', 31: 'yyyy-mm-dd', 32: 'h:mm', 33: 'h:mm:ss', 34: 'yyyy-mm-dd', 35: 'yyyy-mm-dd', 36: 'yyyy-mm-dd',
  37: '#,##0 ;(#,##0)', 38: '#,##0 ;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mmss.0', 48: '##0.0E+0', 49: '@',
  50: 'yyyy-mm-dd', 51: 'yyyy-mm-dd', 52: 'yyyy-mm-dd', 53: 'yyyy-mm-dd', 54: 'yyyy-mm-dd', 55: 'h:mm', 56: 'h:mm:ss', 57: 'yyyy-mm-dd', 58: 'yyyy-mm-dd'
}).map(([id, format]) => [Number(id), format]));
const PATTERN = ['none', 'solid', 'mediumGray', 'darkGray', 'lightGray', 'darkHorizontal', 'darkVertical', 'darkDown', 'darkUp', 'darkGrid', 'darkTrellis', 'lightHorizontal', 'lightVertical', 'lightDown', 'lightUp', 'lightGrid', 'lightTrellis', 'gray125', 'gray0625'];
const BORDER_EDGES = ['left', 'right', 'top', 'bottom', 'diagonal', 'vertical', 'horizontal'];
const STYLE_KEYS = ['font', 'fill', 'border', 'numFmt', 'alignment', 'protection'];
const FONT_PROPS = ['bold', 'italic', 'strike', 'condense', 'extend', 'outline', 'shadow'];
const FONT_XML = ['b', 'i', 'strike', 'condense', 'extend', 'outline', 'shadow'];
const ALIGN_NUMERIC = ['textRotation', 'indent', 'relativeIndent', 'readingOrder'];
const ALIGN_BOOLEAN = ['wrapText', 'shrinkToFit', 'justifyLastLine'];

const defaultFont = { name: 'Calibri', size: 11, family: 2, color: { theme: 1 }, scheme: 'minor' };
const defaultFill = { type: 'pattern', pattern: 'none' };
const defaultBorder = {};

function child(source, name) { return firstTag(source, name)?.attrs || {}; }

function boolean(value) { return value !== '0' && value !== 'false'; }

function readFont(source) {
  const font = {};
  FONT_PROPS.forEach((key, index) => {
    const entry = firstTag(source, FONT_XML[index]);
    if (entry) font[key] = boolean(entry.attrs.val);
  });
  for (const [key, tagName] of Object.entries({ name: 'name', size: 'sz', family: 'family', charset: 'charset', scheme: 'scheme', vertAlign: 'vertAlign' })) {
    const value = child(source, tagName).val;
    if (value != null) font[key] = ['size', 'family', 'charset'].includes(key) ? Number(value) : value;
  }
  const color = readColor(child(source, 'color'));
  if (color) font.color = color;
  const underline = firstTag(source, 'u');
  if (underline && underline.attrs.val !== 'none') font.underline = underline.attrs.val || true;
  return font;
}

function writeFont(font) {
  const items = [];
  FONT_PROPS.forEach((key, index) => { if (font[key]) items.push(tag(FONT_XML[index])); });
  if (font.underline) items.push(tag('u', { val: font.underline === true ? undefined : font.underline }));
  if (font.vertAlign) items.push(tag('vertAlign', { val: font.vertAlign }));
  if (font.size != null) items.push(tag('sz', { val: font.size }));
  const color = colorAttributes(font.color);
  if (Object.keys(color).length) items.push(tag('color', color));
  for (const [key, tagName] of Object.entries({ name: 'name', family: 'family', charset: 'charset', scheme: 'scheme' })) {
    if (font[key] != null) items.push(tag(tagName, { val: font[key] }));
  }
  return tag('font', {}, items.join(''));
}

function readFill(source) {
  const pattern = firstTag(source, 'patternFill');
  if (pattern) {
    const fill = { type: 'pattern', pattern: pattern.attrs.patternType || 'none' };
    const foreground = readColor(child(pattern.body, 'fgColor'));
    const background = readColor(child(pattern.body, 'bgColor'));
    if (foreground) fill.fgColor = foreground;
    if (background) fill.bgColor = background;
    return fill;
  }
  const gradient = firstTag(source, 'gradientFill');
  if (!gradient) return defaultFill;
  const stops = Array.from(tags(gradient.body, 'stop'), match => ({ position: Number(attrs(match[1]).position), color: readColor(child(match[2], 'color')) }));
  if (gradient.attrs.type === 'path') return { type: 'gradient', gradient: 'path', center: { left: Number(gradient.attrs.left || 0), top: Number(gradient.attrs.top || 0), right: Number(gradient.attrs.right || 0), bottom: Number(gradient.attrs.bottom || 0) }, stops };
  return { type: 'gradient', gradient: 'angle', degree: Number(gradient.attrs.degree || 0), stops };
}

function writeFill(fill) {
  if (fill.type === 'gradient') {
    const attrs = fill.gradient === 'path' ? { type: 'path', ...fill.center } : { degree: fill.degree };
    return tag('fill', {}, tag('gradientFill', attrs, (fill.stops || []).map(stop => tag('stop', { position: stop.position }, tag('color', colorAttributes(stop.color)))).join('')));
  }
  const fg = fill.fgColor ? tag('fgColor', colorAttributes(fill.fgColor)) : '';
  const bg = fill.bgColor ? tag('bgColor', colorAttributes(fill.bgColor)) : '';
  return tag('fill', {}, tag('patternFill', { patternType: PATTERN.includes(fill.pattern) ? fill.pattern : 'none' }, fg || bg ? fg + bg : undefined));
}

function readBorder(match) {
  const values = attrs(match[1]);
  const border = {};
  for (const edge of BORDER_EDGES) {
    const entry = firstTag(match[2], edge);
    if (!entry?.attrs.style) continue;
    border[edge] = { style: entry.attrs.style };
    const color = readColor(child(entry.body, 'color'));
    if (color) border[edge].color = color;
    if (edge === 'diagonal') {
      border[edge].up = values.diagonalUp === '1';
      border[edge].down = values.diagonalDown === '1';
    }
  }
  return border;
}

function writeBorder(border) {
  const values = { diagonalUp: border.diagonal?.up || undefined, diagonalDown: border.diagonal?.down || undefined };
  const edges = BORDER_EDGES.map(edge => {
    const entry = border[edge];
    if (!entry) return edge === 'vertical' || edge === 'horizontal' ? '' : tag(edge);
    return tag(edge, { style: entry.style }, entry.color ? tag('color', colorAttributes(entry.color)) : undefined);
  });
  return tag('border', values, edges.join(''));
}

function parseAlignment(source) {
  if (!source) return undefined;
  const model = { ...source };
  for (const key of ALIGN_NUMERIC) if (source[key] != null) model[key] = Number(source[key]);
  for (const key of ALIGN_BOOLEAN) if (source[key] != null) model[key] = boolean(source[key]);
  if (model.vertical === 'center') model.vertical = 'middle';
  if (model.textRotation === 255) model.textRotation = 'vertical';
  else if (model.textRotation > 90) model.textRotation = 90 - model.textRotation;
  return model;
}

function writeAlignment(values) {
  const model = {};
  for (const key of [...ALIGN_NUMERIC, ...ALIGN_BOOLEAN, 'horizontal', 'vertical']) if (values[key] != null) model[key] = values[key];
  if (model.vertical === 'middle') model.vertical = 'center';
  if (model.textRotation === 'vertical') model.textRotation = 255;
  else if (model.textRotation < 0) model.textRotation = 90 - model.textRotation;
  return tag('alignment', model);
}

export function readStyles(source) {
  if (!source) return { styles: [], dxf: [], indexedColors: [] };
  const fonts = Array.from(tags(firstTag(source, 'fonts')?.body || '', 'font'), match => readFont(match[2] || ''));
  const fills = Array.from(tags(firstTag(source, 'fills')?.body || '', 'fill'), match => readFill(match[2] || ''));
  const borders = Array.from(tags(firstTag(source, 'borders')?.body || '', 'border'), readBorder);
  const formats = new Map(BUILTINS);
  for (const match of tags(firstTag(source, 'numFmts')?.body || '', 'numFmt')) {
    const format = attrs(match[1]);
    formats.set(Number(format.numFmtId), format.formatCode);
  }
  const styles = Array.from(tags(firstTag(source, 'cellXfs')?.body || '', 'xf'), match => {
    const values = attrs(match[1]);
    const style = {};
    if (fonts[Number(values.fontId)]) style.font = fonts[Number(values.fontId)];
    if (Number(values.fillId) && fills[Number(values.fillId)]) style.fill = fills[Number(values.fillId)];
    if (Number(values.borderId) && borders[Number(values.borderId)]) style.border = borders[Number(values.borderId)];
    if (Number(values.numFmtId) && formats.has(Number(values.numFmtId))) style.numFmt = formats.get(Number(values.numFmtId));
    const alignment = firstTag(match[2] || '', 'alignment');
    if (alignment) style.alignment = parseAlignment(alignment.attrs);
    const protection = firstTag(match[2] || '', 'protection');
    if (protection) style.protection = Object.fromEntries(Object.entries(protection.attrs).map(([key, value]) => [key, boolean(value)]));
    return style;
  });
  const dxf = Array.from(tags(firstTag(source, 'dxfs')?.body || '', 'dxf'), match => {
    const body = match[2] || '';
    const style = {};
    const font = firstTag(body, 'font');
    const fill = firstTag(body, 'fill');
    const number = firstTag(body, 'numFmt');
    const alignment = firstTag(body, 'alignment');
    const border = tags(body, 'border').next().value;
    const protection = firstTag(body, 'protection');
    if (font) style.font = readFont(font.body);
    if (fill) style.fill = readFill(fill.body);
    if (number) style.numFmt = number.attrs.formatCode;
    if (alignment) style.alignment = parseAlignment(alignment.attrs);
    if (border) style.border = readBorder(border);
    if (protection) style.protection = Object.fromEntries(Object.entries(protection.attrs).map(([key, value]) => [key, boolean(value)]));
    return style;
  });
  const indexedColors = Array.from(tags(firstTag(source, 'indexedColors')?.body || '', 'rgbColor'), match => attrs(match[1]).rgb).filter(Boolean);
  return { styles, dxf, indexedColors };
}

function styleIndex(list, index, value) {
  const key = JSON.stringify(value);
  if (index.has(key)) return index.get(key);
  const position = list.length;
  list.push(value);
  index.set(key, position);
  return position;
}

export class StyleWriter {
  constructor(indexedColors = []) {
    this.fonts = [defaultFont];
    this.fills = [defaultFill, { type: 'pattern', pattern: 'gray125' }];
    this.borders = [defaultBorder];
    this.models = [{ fontId: 0, fillId: 0, borderId: 0, numFmtId: 0 }];
    this.fontKeys = new Map([[JSON.stringify(defaultFont), 0]]);
    this.fillKeys = new Map(this.fills.map((fill, index) => [JSON.stringify(fill), index]));
    this.borderKeys = new Map([[JSON.stringify(defaultBorder), 0]]);
    this.modelKeys = new Map([[JSON.stringify(this.models[0]), 0]]);
    this.formatKeys = new Map([...BUILTINS].filter(([id]) => id < 27 || id > 36 && id < 50).map(([id, format]) => [format, id]));
    this.formats = [];
    this.differentialStyles = [];
    this.differentialStyleKeys = new Map();
    this.indexedColors = indexedColors;
    this.styleKeys = new WeakMap();
  }

  add(style, defaultFormat) {
    if (!style || typeof style !== 'object') style = {};
    if (!defaultFormat && this.styleKeys.has(style)) return this.styleKeys.get(style);
    const model = { fontId: 0, fillId: 0, borderId: 0, numFmtId: 0 };
    const f = style.numFmt || defaultFormat;
    for (const key of STYLE_KEYS) {
      if (!style[key]) continue;
      if (key === 'font') model.fontId = styleIndex(this.fonts, this.fontKeys, style[key]);
      if (key === 'fill') model.fillId = styleIndex(this.fills, this.fillKeys, style[key]);
      if (key === 'border') model.borderId = styleIndex(this.borders, this.borderKeys, style[key]);
      if (key === 'alignment' || key === 'protection') model[key] = style[key];
    }
    if (f && !this.formatKeys.has(f)) {
      const id = 164 + this.formats.length;
      this.formatKeys.set(f, id);
      this.formats.push({ numFmtId: id, formatCode: f });
    }
    model.numFmtId = this.formatKeys.get(f) || 0;
    const index = styleIndex(this.models, this.modelKeys, model);
    if (!defaultFormat) this.styleKeys.set(style, index);
    return index;
  }

  addDifferential(style) {
    if (!style || !Object.keys(style).some(key => STYLE_KEYS.includes(key))) return undefined;
    const id = styleIndex(this.differentialStyles, this.differentialStyleKeys, style);
    if (style.numFmt && !this.formatKeys.has(style.numFmt)) {
      const formatId = 164 + this.formats.length;
      this.formatKeys.set(style.numFmt, formatId);
      this.formats.push({ numFmtId: formatId, formatCode: style.numFmt });
    }
    return id;
  }

  write() {
    const listTag = (name, elements) => tag(name, { count: elements.length }, elements.join(''));
    const formats = this.formats.map(model => tag('numFmt', model));
    const xfs = this.models.map(({ alignment, protection, ...model }) => tag('xf', {
      ...model,
      xfId: 0,
      applyNumberFormat: model.numFmtId ? 1 : undefined,
      applyFont: model.fontId ? 1 : undefined,
      applyFill: model.fillId ? 1 : undefined,
      applyBorder: model.borderId ? 1 : undefined,
      applyAlignment: alignment ? 1 : undefined,
      applyProtection: protection ? 1 : undefined
    }, alignment || protection ? (alignment ? writeAlignment(alignment) : '') + (protection ? tag('protection', { locked: protection.locked, hidden: protection.hidden }) : '') : undefined));
    const indexed = this.indexedColors.length ? tag('colors', {}, tag('indexedColors', {}, this.indexedColors.map(rgb => tag('rgbColor', { rgb })).join(''))) : '';
    const dxfs = this.differentialStyles.map(style => tag('dxf', {}, [
      style.font ? writeFont(style.font) : '',
      style.numFmt ? tag('numFmt', { numFmtId: this.formatKeys.get(style.numFmt), formatCode: style.numFmt }) : '',
      style.fill ? writeFill(style.fill) : '',
      style.alignment ? writeAlignment(style.alignment) : '',
      style.border ? writeBorder(style.border) : '',
      style.protection ? tag('protection', { locked: style.protection.locked, hidden: style.protection.hidden }) : ''
    ].join('')));
    return XML_HEAD + tag('styleSheet', { xmlns: SHEET_NS }, [
      formats.length ? listTag('numFmts', formats) : '',
      listTag('fonts', this.fonts.map(writeFont)),
      listTag('fills', this.fills.map(writeFill)),
      listTag('borders', this.borders.map(writeBorder)),
      listTag('cellStyleXfs', [tag('xf', { numFmtId: 0, fontId: 0, fillId: 0, borderId: 0 })]),
      listTag('cellXfs', xfs),
      listTag('cellStyles', [tag('cellStyle', { name: 'Normal', xfId: 0, builtinId: 0 })]),
      listTag('dxfs', dxfs),
      tag('tableStyles', { count: 0, defaultTableStyle: 'TableStyleMedium2', defaultPivotStyle: 'PivotStyleLight16' }),
      indexed
    ].join(''));
  }
}

export function isDateFormat(format) {
  const cleaned = String(format || '').replace(/"[^"]*"|\\.|_.|\*./g, '').replace(/\[([^hms\]]+|[hms].[^\]]*)\]/gi, '');
  return /(?:^|[^a-z])[dmyhs]{1,5}(?:[^a-z]|$)/i.test(cleaned);
}
