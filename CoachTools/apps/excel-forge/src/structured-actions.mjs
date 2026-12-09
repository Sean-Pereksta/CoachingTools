import { parseRange } from './workbooks.mjs';
import { rangeOf } from './xlsx-address.mjs';

const field = (key, label, type, value, options, help) => ({ key, label, type, default: value, options, help });
const bookFields = [field('book', 'Workbook alias', 'text', 'workbook'), field('sheet', 'Worksheet', 'text', '', undefined, 'Leave blank to use the first worksheet.')];
const areaField = field('range', 'Range', 'text', 'used', undefined, 'Use a dynamic range such as used or D2:D, a named range, or an explicit range.');
const category = 'Formatting';
const thresholds = [{ type: 'min' }, { type: 'max' }];

function color(value) {
  const hex = String(value ?? '').trim().replace(/^#/, '').toUpperCase();
  if (!/^(?:[A-F0-9]{6}|[A-F0-9]{8})$/.test(hex)) throw new Error(`Use a six-digit hex color for “${value}”.`);
  return { argb: hex.length === 6 ? `FF${hex}` : hex };
}

function current(ctx, p) { return ctx.sheet(p.book, p.sheet); }

function setRule(ctx, p, rule) {
  const sheet = current(ctx, p);
  const area = parseRange(sheet, p.range);
  if (!area.bottom || !area.right || area.bottom < area.top) throw new Error('The conditional formatting range has no cells.');
  sheet.addConditionalFormatting({ ref: rangeOf(area), rules: [rule] });
  ctx.record((area.bottom - area.top + 1) * (area.right - area.left + 1));
}

export const structuredActions = [
  {
    id: 'native-table', label: 'Create Excel table', category,
    description: 'Convert a range with unique headers into a native Excel table with table styling and filters.',
    fields: [...bookFields, areaField, field('name', 'Table name', 'text', 'ReportTable'),
      field('theme', 'Built-in table style', 'select', 'TableStyleMedium2', ['TableStyleLight1', 'TableStyleMedium2', 'TableStyleMedium4', 'TableStyleMedium7', 'TableStyleDark1']),
      field('stripes', 'Alternate row colors', 'checkbox', true), field('filter', 'Enable table filters', 'checkbox', true)],
    run(ctx, p) {
      const sheet = current(ctx, p);
      const area = parseRange(sheet, p.range);
      if (!area.bottom || !area.right || area.bottom <= area.top) throw new Error('Select a header row and at least one data row.');
      const ref = rangeOf(area);
      sheet.addTable({ name: p.name, ref, style: { theme: p.theme, showRowStripes: p.stripes }, autoFilter: p.filter ? ref : false });
      ctx.record(area.bottom - area.top);
    }
  },
  {
    id: 'remove-native-table', label: 'Convert table to cells', category,
    description: 'Remove an Excel table definition while keeping its worksheet cells and values.',
    fields: [...bookFields, field('name', 'Table name', 'text', 'ReportTable')],
    run(ctx, p) {
      const sheet = current(ctx, p);
      if (!sheet.getTable(p.name)) throw new Error(`Table “${p.name}” was not found in ${sheet.name}.`);
      sheet.removeTable(p.name);
      ctx.record(1);
    }
  },
  {
    id: 'conditional-rule', label: 'Highlight by condition', category,
    description: 'Add a native Excel conditional formatting rule using a threshold, formula, or duplicates check.',
    fields: [...bookFields, areaField,
      field('type', 'Condition', 'select', 'cellIs', [['cellIs', 'Compare cell value'], ['expression', 'Excel formula returns TRUE'], ['duplicateValues', 'Duplicate values'], ['uniqueValues', 'Unique values']]),
      field('operator', 'Comparison', 'select', 'lessThan', [['lessThan', 'Less than'], ['lessThanOrEqual', 'Less than or equal'], ['equal', 'Equals'], ['notEqual', 'Does not equal'], ['greaterThanOrEqual', 'Greater than or equal'], ['greaterThan', 'Greater than'], ['between', 'Between'], ['notBetween', 'Outside range']]),
      field('formula', 'Threshold or Excel formula', 'text', '0.75', undefined, 'For a formula condition, use Excel syntax with references based on the first target cell.'),
      field('secondFormula', 'Second threshold for between checks', 'text', ''), field('fill', 'Highlight color', 'text', '#FBDADA'), field('font', 'Text color', 'text', '#7B2428')],
    run(ctx, p) {
      const formula = String(p.formula ?? '').trim();
      const formulae = ['cellIs', 'expression'].includes(p.type) ? [formula] : [];
      if (formulae.length && !formula) throw new Error('Provide the initial threshold or Excel formula.');
      if (p.type === 'cellIs' && ['between', 'notBetween'].includes(p.operator)) {
        if (!String(p.secondFormula ?? '').trim()) throw new Error('Provide a second threshold for a between comparison.');
        formulae.push(p.secondFormula);
      }
      setRule(ctx, p, { type: p.type, operator: p.type === 'cellIs' ? p.operator : undefined, formulae, style: { fill: { type: 'pattern', pattern: 'solid', fgColor: color(p.fill), bgColor: color(p.fill) }, font: { color: color(p.font) } } });
    }
  },
  {
    id: 'conditional-color-scale', label: 'Apply color scale', category,
    description: 'Apply an editable native color scale from minimum through median to maximum.',
    fields: [...bookFields, areaField, field('low', 'Low color', 'text', '#F9A8AB'), field('mid', 'Middle color', 'text', '#FFF0B6'), field('high', 'High color', 'text', '#9BDAB9')],
    run(ctx, p) { setRule(ctx, p, { type: 'colorScale', cfvo: [thresholds[0], { type: 'percentile', value: 50 }, thresholds[1]], color: [color(p.low), color(p.mid), color(p.high)] }); }
  },
  {
    id: 'conditional-data-bar', label: 'Apply data bars', category,
    description: 'Display an Excel data bar in each numeric cell based on the range minimum and maximum.',
    fields: [...bookFields, areaField, field('color', 'Bar color', 'text', '#339A86'), field('showValue', 'Display value and bar together', 'checkbox', true)],
    run(ctx, p) { setRule(ctx, p, { type: 'dataBar', cfvo: thresholds, color: color(p.color), showValue: p.showValue }); }
  },
  {
    id: 'conditional-icon-set', label: 'Apply status icons', category,
    description: 'Add native Excel symbols based on relative numeric bands across a range.',
    fields: [...bookFields, areaField, field('iconSet', 'Icon set', 'select', '3TrafficLights1', [['3TrafficLights1', 'Traffic lights'], ['3Arrows', 'Colored arrows'], ['3Symbols', 'Symbols'], ['3Flags', 'Flags']]),
      field('reverse', 'Reverse icon order', 'checkbox', false), field('showValue', 'Display value and icon together', 'checkbox', true)],
    run(ctx, p) { setRule(ctx, p, { type: 'iconSet', iconSet: p.iconSet, reverse: p.reverse, showValue: p.showValue, cfvo: [0, 33, 67].map(value => ({ type: 'percent', value })) }); }
  }
];
