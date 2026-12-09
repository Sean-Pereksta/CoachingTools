import { attrs, colorAttributes, firstTag, fromXml, readColor, tag, tags, xml } from './xlsx-xml.mjs';

const CODIFIED = ['cellIs', 'expression', 'colorScale', 'dataBar', 'iconSet', 'top10', 'uniqueValues', 'duplicateValues', 'containsText', 'notContainsText', 'beginsWith', 'endsWith', 'containsBlanks', 'notContainsBlanks', 'containsErrors', 'notContainsErrors', 'timePeriod', 'aboveAverage'];
const RULE_KEYS = ['type','operator','text','timePeriod','rank','stdDev','stopIfTrue','aboveAverage','percent','bottom','equalAverage'];

function thresholds(source) {
  return Array.from(tags(source, 'cfvo'), match => {
    const settings = attrs(match[1]);
    return { type: settings.type, value: settings.val, gte: settings.gte == null ? undefined : settings.gte !== '0' };
  });
}

function colors(source) { return Array.from(tags(source, 'color'), match => readColor(attrs(match[1]))); }

const booleanKeys = ['stopIfTrue', 'aboveAverage', 'percent', 'bottom', 'equalAverage'];

export function importConditionalFormats(sheet, source, dxfs) {
  let skipped = false;
  for (const entry of tags(source, 'conditionalFormatting')) {
    const ref = attrs(entry[1]).sqref;
    if (!ref) continue;
    const rules = [];
    for (const match of tags(entry[2] || '', 'cfRule')) {
      const value = attrs(match[1]);
      if (!CODIFIED.includes(value.type)) { skipped = true; continue; }
      const rule = {};
      for (const key of RULE_KEYS) {
        if (value[key] == null) continue;
        rule[key] = booleanKeys.includes(key) ? value[key] === '1' : value[key];
      }
      if (value.priority) rule.priority = Number(value.priority);
      if (dxfs[Number(value.dxfId)]) rule.style = dxfs[Number(value.dxfId)];
      const formulas = Array.from(tags(match[2] || '', 'formula'), element => fromXml(element[2] || ''));
      if (formulas.length) rule.formulae = formulas;
      const extra = firstTag(match[2] || '', rule.type);
      if (extra && ['colorScale', 'dataBar', 'iconSet'].includes(rule.type)) {
        const values = colors(extra.body);
        rule.cfvo = thresholds(extra.body);
        if (rule.type === 'colorScale') rule.color = values;
        if (rule.type === 'dataBar') rule.color = values[0];
        if (rule.type === 'iconSet') rule.iconSet = extra.attrs.iconSet;
        for (const key of ['showValue', 'percent', 'reverse', 'minLength', 'maxLength']) if (extra.attrs[key] != null) rule[key] = extra.attrs[key];
      }
      rules.push(rule);
    }
    if (rules.length) sheet.addConditionalFormatting({ ref, rules });
  }
  return skipped;
}

export function exportConditionalFormats(sheet, styles) {
  let priority = Math.max(0, ...sheet.conditionalFormattings.flatMap(item => item.rules.map(rule => Number(rule.priority) || 0)));
  return sheet.conditionalFormattings.map(({ ref, rules }) => {
    const body = rules.map(rule => {
      if (!CODIFIED.includes(rule.type)) throw new Error(`Unsupported conditional formatting rule “${rule.type}”.`);
      const settings = { priority: Number(rule.priority) || ++priority };
      for (const key of RULE_KEYS) if (rule[key] != null && (key !== 'percent' || rule.type !== 'iconSet')) settings[key] = rule[key];
      const dxf = styles.addDifferential(rule.style);
      if (dxf != null) settings.dxfId = dxf;
      let nested = (rule.formulae || []).map(value => tag('formula', {}, xml(String(value).replace(/^=/, '')))).join('');
      if (['colorScale', 'dataBar', 'iconSet'].includes(rule.type)) {
        const steps = (rule.cfvo || []).map(step => tag('cfvo', { type: step.type, val: step.value ?? (['min', 'max'].includes(step.type) ? 0 : undefined), gte: step.gte }));
        if (rule.type === 'colorScale') nested = tag('colorScale', {}, steps.join('') + (rule.color || []).map(color => tag('color', colorAttributes(color))).join(''));
        if (rule.type === 'dataBar') nested = tag('dataBar', { minLength: rule.minLength, maxLength: rule.maxLength, showValue: rule.showValue }, steps.join('') + tag('color', colorAttributes(rule.color)));
        if (rule.type === 'iconSet') nested = tag('iconSet', { iconSet: rule.iconSet, showValue: rule.showValue, percent: rule.percent, reverse: rule.reverse }, steps.join(''));
      }
      return tag('cfRule', settings, nested || undefined);
    }).join('');
    return tag('conditionalFormatting', { sqref: ref }, body);
  }).join('');
}
