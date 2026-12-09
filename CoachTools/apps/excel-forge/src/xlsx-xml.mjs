export const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
export const SHEET_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
export const DOCUMENT_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const PACKAGE_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeEntity(character, name) {
  if (name in XML_ENTITIES) return XML_ENTITIES[name];
  const numeric = name.startsWith('#x') ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return Number.isInteger(numeric) && numeric > 0 && numeric <= 0x10ffff ? String.fromCodePoint(numeric) : character;
}

export function fromXml(value) {
  return String(value ?? '')
    .replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, decodeEntity)
    .replace(/_x([0-9a-f]{4})_/gi, (_match, hex) => String.fromCharCode(parseInt(hex, 16)));
}

export function xml(value) {
  return String(value ?? '')
    .replace(/_x[0-9a-f]{4}_/gi, match => `_x005F_${match.slice(1)}`)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, char => `_x${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export function attrs(source) {
  const result = Object.create(null);
  const pair = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const match of String(source || '').matchAll(pair)) result[match[1]] = fromXml(match[2] ?? match[3]);
  return result;
}

export function attrString(values) {
  return Object.entries(values).filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => ` ${key}="${xml(typeof value === 'boolean' ? Number(value) : value)}"`).join('');
}

export function tag(name, values = {}, child) {
  const content = child == null ? undefined : String(child);
  return content === undefined ? `<${name}${attrString(values)}/>` : `<${name}${attrString(values)}>${content}</${name}>`;
}

export function tags(source, name) {
  const prefixed = `(?:[\\w.-]+:)?${name}`;
  return String(source).matchAll(new RegExp(`<${prefixed}(?=[\\s/>])([^>]*?)(?:\\s*\\/>|>([\\s\\S]*?)<\\/${prefixed}\\s*>)`, 'g'));
}

export function firstTag(source, name) {
  const match = tags(source, name).next().value;
  return match && { attrs: attrs(match[1]), body: match[2] || '' };
}

export function innerText(source, name) {
  const element = firstTag(source, name);
  return element && fromXml(element.body);
}

export function textRuns(source) {
  const text = Array.from(tags(String(source).replace(/<(?:[\w.-]+:)?rPh(?=[\s>])[\s\S]*?<\/(?:[\w.-]+:)?rPh>/g, ''), 't'), match => fromXml(match[2] || ''));
  return text.join('');
}

export function readColor(source) {
  if (source?.rgb) return { argb: source.rgb };
  if (source?.indexed != null) return { indexed: Number(source.indexed) };
  if (source?.theme != null) return { theme: Number(source.theme), ...(source.tint == null ? {} : { tint: Number(source.tint) }) };
  if (source?.auto) return { auto: true };
  return undefined;
}

export function colorAttributes(color) {
  if (!color) return {};
  if (typeof color === 'string') color = { argb: color };
  if (color.argb) return { rgb: argb(color.argb) };
  if (color.indexed != null) return { indexed: color.indexed };
  if (color.theme != null) return { theme: color.theme, tint: color.tint };
  if (color.auto) return { auto: 1 };
  return {};
}

function argb(value) {
  const hex = String(value).replace(/^#/, '').toUpperCase();
  if (/^[0-9A-F]{6}$/.test(hex)) return `FF${hex}`;
  if (/^[0-9A-F]{8}$/.test(hex)) return hex;
  return 'FF000000';
}

export function relationshipPath(path) {
  const index = path.lastIndexOf('/');
  return `${path.slice(0, index + 1)}_rels/${path.slice(index + 1)}.rels`;
}

export function resolvePath(path, target) {
  const relative = target.startsWith('/') ? target.slice(1) : `${path.slice(0, path.lastIndexOf('/') + 1)}${target}`;
  const segments = [];
  for (const segment of relative.split('/')) {
    if (segment === '..') segments.pop();
    else if (segment && segment !== '.') segments.push(segment);
  }
  return segments.join('/');
}

export function relationships(source) {
  return Array.from(tags(source, 'Relationship'), match => attrs(match[1]));
}

export function relationshipsXml(items) {
  return XML_HEAD + tag('Relationships', { xmlns: PACKAGE_REL }, items.map(item => tag('Relationship', item)).join(''));
}
