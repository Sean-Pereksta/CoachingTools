import { colByHeader, parseRange } from './workbooks.mjs';
import { addressOf, columnLetter, columnNumber, rangeOf, rowNumber } from './xlsx-address.mjs';

const field = (key, label, type, value, options, help) => ({ key, label, type, default: value, options, help });
const bookFields = [field('book', 'Workbook alias', 'text', 'workbook'), field('sheet', 'Worksheet', 'text', '', undefined, 'Leave blank to use the first worksheet.')];
const areaField = field('range', 'Range', 'text', 'used', undefined, 'Use a dynamic range such as used or D2:D, a named range, or an explicit range.');
const category = 'Formatting';
const thresholds = [{ type: 'min' }, { type: 'max' }];
const numericComparisons = {
  equal: '=', notEqual: '<>', lessThan: '<', lessThanOrEqual: '<=', greaterThan: '>', greaterThanOrEqual: '>=',
};
const comparisonOptions = [
  ['equal', 'Is'], ['notEqual', 'Is not'], ['contains', 'Contains'], ['doesNotContain', 'Does not contain'],
  ['lessThan', 'Is below'], ['lessThanOrEqual', 'Is at or below'], ['greaterThan', 'Is above'],
  ['greaterThanOrEqual', 'Is at or above'],
];
const showField = (spec, key, ...values) => ({ ...spec, showWhen: { key, values } });

function numberOrPercent(input, label) {
  const value = String(input ?? '').trim();
  const percent = value.endsWith('%');
  const numeric = percent ? value.slice(0, -1).trim() : value;
  const number = Number(numeric);
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(numeric) || !Number.isFinite(number)) {
    throw new Error(`${label} must be a number or percentage, such as 85%.`);
  }
  return percent ? number / 100 : number;
}

function increasingThresholds(inputs) {
  const values = inputs.map(([value, label]) => numberOrPercent(value, label));
  if (values.some((value, index) => index > 0 && value <= values[index - 1])) {
    throw new Error('Enter the scale values from lowest to highest, with a different value for each point.');
  }
  return values;
}

const fixedThresholds = values => values.map(value => ({ type: 'num', value }));

function color(value) {
  const hex = String(value ?? '').trim().replace(/^#/, '').toUpperCase();
  if (!/^(?:[A-F0-9]{6}|[A-F0-9]{8})$/.test(hex)) throw new Error(`Use a six-digit hex color for “${value}”.`);
  return { argb: hex.length === 6 ? `FF${hex}` : hex };
}

function current(ctx, p) { return ctx.sheet(p.book, p.sheet); }

function setRules(ctx, p, buildRules, firstRow = 1) {
  const sheet = current(ctx, p);
  const area = parseRange(sheet, p.range);
  area.top = Math.max(area.top, firstRow);
  if (!area.bottom || !area.right || area.bottom < area.top || area.right < area.left) throw new Error('The conditional formatting range has no cells.');
  sheet.addConditionalFormatting({ ref: rangeOf(area), rules: buildRules(area, sheet) });
  ctx.record((area.bottom - area.top + 1) * (area.right - area.left + 1));
}

function setRule(ctx, p, rule) { return setRules(ctx, p, () => [rule]); }

const solidFill = fill => ({ type: 'pattern', pattern: 'solid', fgColor: fill, bgColor: fill });
const expressionRule = (formula, fill, font) => ({
  type: 'expression', formulae: [formula], style: { fill: solidFill(fill), ...(font && { font: { color: font } }) },
});

function runColorScale(ctx, p) {
  const colors = [color(p.low), color(p.mid), color(p.high)];
  switch (p.colorScale || 'relative') {
    case 'relative':
      return setRule(ctx, p, { type: 'colorScale', cfvo: [thresholds[0], { type: 'percentile', value: 50 }, thresholds[1]], color: colors });
    case 'fixed': {
      const values = increasingThresholds([[p.lowValue, 'The low point'], [p.midValue, 'The middle point'], [p.highValue, 'The high point']]);
      return setRule(ctx, p, { type: 'colorScale', cfvo: fixedThresholds(values), color: colors });
    }
    case 'bands': {
      const [middle, high] = increasingThresholds([[p.middleStarts, 'The middle band start'], [p.highStarts, 'The high band start']]);
      return setRules(ctx, p, ({ top, left }) => {
        const cell = addressOf(top, left);
        return [
          `AND(ISNUMBER(${cell}),${cell}<${middle})`,
          `AND(ISNUMBER(${cell}),${cell}>=${middle},${cell}<${high})`,
          `AND(ISNUMBER(${cell}),${cell}>=${high})`,
        ].map((formula, index) => expressionRule(formula, colors[index]));
      });
    }
    default: throw new Error('Choose how the heatmap colors should be applied.');
  }
}

function runDataBars(ctx, p) {
  const rule = { type: 'dataBar', cfvo: thresholds, color: color(p.color), showValue: p.showValue };
  const scale = p.barScale || 'relative';
  if (scale === 'relative') return setRule(ctx, p, rule);
  if (!['percentage', 'fixed'].includes(scale)) throw new Error('Choose how the data bars should fill.');
  const values = scale === 'percentage' ? [0, 1] : increasingThresholds([[p.minimum, 'The empty bar value'], [p.maximum, 'The full bar value']]);
  return setRule(ctx, p, { ...rule, cfvo: fixedThresholds(values), minLength: 0, maxLength: 100 });
}

function excelText(value) {
  if (value.length > 255) throw new Error('Use 255 characters or fewer for the row comparison.');
  return `"${value.replaceAll('"', '""')}"`;
}

function rowCondition(p, cell) {
  const operator = p.rowComparison;
  if (operator === 'blank') return `LEN(${cell})=0`;
  if (operator === 'notBlank') return `LEN(${cell})>0`;
  const value = String(p.matchValue ?? '');
  if (!value.trim()) throw new Error('Enter a value for the row comparison. Use Is blank to match an empty cell.');
  if (['contains', 'doesNotContain'].includes(operator)) {
    const text = excelText(value);
    const includes = `ISNUMBER(FIND(LOWER(${text}),LOWER(${cell})))`;
    return operator === 'contains' ? `AND(ISTEXT(${cell}),${includes})` : `AND(ISTEXT(${cell}),NOT(${includes}))`;
  }
  if (!Object.hasOwn(numericComparisons, operator)) throw new Error('Choose how to compare the row value.');
  const symbol = numericComparisons[operator];
  if (p.valueType === 'number' || !['equal', 'notEqual'].includes(operator)) {
    const number = numberOrPercent(value, 'The row comparison value');
    return `AND(ISNUMBER(${cell}),${cell}${symbol}${number})`;
  }
  return `AND(ISTEXT(${cell}),${cell}${symbol}${excelText(value)})`;
}

function runRowHighlight(ctx, p) {
  const header = rowNumber(p.headerRow);
  return setRules(ctx, p, ({ top }, sheet) => {
    const heading = String(p.checkColumn ?? '').trim();
    if (!heading) throw new Error('Choose the column to check for each row.');
    const position = /^#([a-z]{1,3})$/i.exec(heading);
    const column = position ? columnNumber(position[1]) : colByHeader(sheet, heading, header, true, false);
    const cell = `$${columnLetter(column)}${top}`;
    return [expressionRule(rowCondition(p, cell), color(p.fill), p.font && color(p.font))];
  }, header + 1);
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
    description: 'Create a heatmap that follows the values in a range, uses fixed scale points, or changes color at fixed goals.',
    aliases: ['heatmap', 'goal colors', 'goal-based colors'],
    fields: [...bookFields, areaField,
      field('colorScale', 'What values should change the color?', 'select', 'relative', [
        ['relative', 'Use the values in this range'], ['fixed', 'Blend between three fixed values'], ['bands', 'Change colors at two fixed goals'],
      ]),
      showField(field('lowValue', 'Value for low color', 'text', '0%', undefined, 'Enter a number or a percentage like 0%.'), 'colorScale', 'fixed'),
      showField(field('midValue', 'Value for middle color', 'text', '70%'), 'colorScale', 'fixed'),
      showField(field('highValue', 'Value for high color', 'text', '100%'), 'colorScale', 'fixed'),
      showField(field('middleStarts', 'Middle color starts at', 'text', '70%', undefined, 'Lower numbers use the low color.'), 'colorScale', 'bands'),
      showField(field('highStarts', 'High color starts at', 'text', '85%', undefined, 'Numbers at or above this goal use the high color.'), 'colorScale', 'bands'),
      field('low', 'Low color', 'text', '#F9A8AB'), field('mid', 'Middle color', 'text', '#FFF0B6'), field('high', 'High color', 'text', '#9BDAB9')],
    run: runColorScale,
  },
  {
    id: 'conditional-data-bar', label: 'Apply data bars', category,
    description: 'Show a bar inside each numeric cell. Use the range values, 0–100% progress, or a custom scale.',
    aliases: ['progress bars', 'fixed progress bars'],
    fields: [...bookFields, areaField,
      field('barScale', 'How should the bars fill?', 'select', 'relative', [
        ['relative', 'Use the lowest and highest values in this range'], ['percentage', 'Fixed progress from 0% to 100%'], ['fixed', 'Use my own start and end values'],
      ], 'For the 0–100% option, a cell showing 60% stores 0.6 and fills 60% of the bar.'),
      showField(field('minimum', 'Empty bar value', 'text', '0', undefined, 'Enter a number or a percentage like 25%.'), 'barScale', 'fixed'),
      showField(field('maximum', 'Full bar value', 'text', '100', undefined, 'For a count out of 200, enter 200.'), 'barScale', 'fixed'),
      field('color', 'Bar color', 'text', '#339A86'), field('showValue', 'Display value and bar together', 'checkbox', true)],
    run: runDataBars,
  },
  {
    id: 'conditional-row-highlight', label: 'Highlight full rows', category,
    description: 'Color each row in the selected area when a value in the same row meets your condition.',
    aliases: ['highlight whole row', 'highlight rows by condition', 'row colors'],
    fields: [...bookFields, { ...areaField, label: 'Area to highlight' },
      field('headerRow', 'Row with column names', 'number', 1),
      field('checkColumn', 'Which column should Forge check?', 'text', '', undefined, 'Enter a heading like Status. To select by position, enter # followed by the letter, such as #D.'),
      field('rowComparison', 'What should it check?', 'select', 'equal', [...comparisonOptions, ['blank', 'Is blank'], ['notBlank', 'Is not blank']]),
      showField(field('valueType', 'What kind of value?', 'select', 'text', [['text', 'Text'], ['number', 'Number or percentage']]), 'rowComparison', 'equal', 'notEqual'),
      showField(field('matchValue', 'Compare with', 'text', '', undefined, 'For example, Overdue or 85%.'), 'rowComparison', ...comparisonOptions.map(([value]) => value)),
      field('fill', 'Row color', 'text', '#FBDADA'), field('font', 'Text color (optional)', 'text', '#7B2428')],
    run: runRowHighlight,
  },
  {
    id: 'conditional-icon-set', label: 'Apply status icons', category,
    description: 'Add native Excel symbols based on relative numeric bands across a range.',
    fields: [...bookFields, areaField, field('iconSet', 'Icon set', 'select', '3TrafficLights1', [['3TrafficLights1', 'Traffic lights'], ['3Arrows', 'Colored arrows'], ['3Symbols', 'Symbols'], ['3Flags', 'Flags']]),
      field('reverse', 'Reverse icon order', 'checkbox', false), field('showValue', 'Display value and icon together', 'checkbox', true)],
    run(ctx, p) { setRule(ctx, p, { type: 'iconSet', iconSet: p.iconSet, reverse: p.reverse, showValue: p.showValue, cfvo: [0, 33, 67].map(value => ({ type: 'percent', value })) }); }
  }
];
