import { attrs, firstTag, SHEET_NS, tag, tags, XML_HEAD } from './xlsx-xml.mjs';

const DYNAMIC_NS = 'http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray';
const DYNAMIC_EXTENSION = '{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}';
const TYPE = 'XLDAPR';

export function writeFormulaMetadata() {
  const types = tag('metadataTypes', { count: 1 }, tag('metadataType', {
    name: TYPE, minSupportedVersion: 120000, copy: 1, pasteAll: 1, pasteValues: 1,
    merge: 1, splitFirst: 1, rowColShift: 1, clearFormats: 1, clearComments: 1, assign: 1, coerce: 1, cellMeta: 1,
  }));
  const extension = tag('ext', { uri: DYNAMIC_EXTENSION }, tag('xda:dynamicArrayProperties', { fDynamic: 1, fCollapsed: 0 }));
  const future = tag('futureMetadata', { name: TYPE, count: 1 }, tag('bk', {}, tag('extLst', {}, extension)));
  const cells = tag('cellMetadata', { count: 1 }, tag('bk', {}, tag('rc', { t: 1, v: 0 })));
  return XML_HEAD + tag('metadata', { xmlns: SHEET_NS, 'xmlns:xda': DYNAMIC_NS }, types + future + cells);
}

export function readFormulaMetadata(source) {
  const result = new Set();
  if (!source) return result;
  const types = Array.from(tags(firstTag(source, 'metadataTypes')?.body || '', 'metadataType'), match => attrs(match[1]).name);
  const dynamicType = types.indexOf(TYPE) + 1;
  if (!dynamicType) return result;
  const future = Array.from(tags(source, 'futureMetadata')).find(match => attrs(match[1]).name === TYPE);
  const dynamic = Array.from(tags(future?.[2] || '', 'bk'), entry => ['1', 'true'].includes(firstTag(entry[2] || '', 'dynamicArrayProperties')?.attrs.fDynamic));
  let index = 0;
  for (const record of tags(firstTag(source, 'cellMetadata')?.body || '', 'bk')) {
    index++;
    for (const entry of tags(record[2] || '', 'rc')) {
      const { t, v } = attrs(entry[1]);
      if (Number(t) === dynamicType && dynamic[Number(v)]) result.add(index);
    }
  }
  return result;
}
