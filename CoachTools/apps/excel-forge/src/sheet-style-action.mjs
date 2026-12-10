import { parseRange, workbookActions } from './workbooks.mjs';
import { MAX_ROW, columnLetter, rangeOf } from './xlsx-address.mjs';

const field = (key, label, type, value, extras) => ({ key, label, type, default: value, ...extras });
const visible = (key, ...values) => ({ key, values });
const fields = [
  field('book', 'Workbook alias', 'text', 'input'),
  field('sheet', 'Worksheet name or position', 'text', '', { help: 'Leave blank for the first worksheet. Enter * to style every worksheet.' }),
  field('range', 'Area to style', 'text', 'used', { help: 'Use all filled cells or choose a range such as B2:F30. The first row of the area is the header by default.' }),
  field('headerRows', 'Number of header rows', 'number', 1, { section: 'Headers', min: 0, max: MAX_ROW - 1 }),
  field('headerFill', 'Header background', 'color', '#0f4d43', { section: 'Headers' }),
  field('headerColor', 'Header text', 'color', '#ffffff', { section: 'Headers' }),
  field('freezeHeaders', 'Keep headers visible while scrolling', 'checkbox', true, { section: 'Headers' }),
  field('fontName', 'Font family', 'text', 'Calibri', { section: 'Text and rows' }),
  field('fontSize', 'Font size (points)', 'number', 11, { section: 'Text and rows', min: 1, max: 409 }),
  field('bodyColor', 'Data text', 'color', '#18283b', { section: 'Text and rows' }),
  field('banding', 'Use alternating row colors', 'checkbox', true, { section: 'Text and rows' }),
  field('firstFill', 'First row color', 'color', '#ffffff', { section: 'Text and rows', showWhen: visible('banding', true) }),
  field('secondFill', 'Second row color', 'color', '#eaf5f2', { section: 'Text and rows', showWhen: visible('banding', true) }),
  field('widthMode', 'Column widths', 'select', 'fit', { section: 'Columns', options: [
    ['fit', 'Fit to contents'], ['fixed', 'Use one width'], ['keep', 'Keep current widths'],
  ] }),
  field('minimumWidth', 'Minimum column width', 'number', 10, { section: 'Columns', min: 1, max: 255, showWhen: visible('widthMode', 'fit') }),
  field('maximumWidth', 'Maximum column width', 'number', 55, { section: 'Columns', min: 1, max: 255, showWhen: visible('widthMode', 'fit') }),
  field('fixedWidth', 'Width for each selected column', 'number', 18, { section: 'Columns', min: 1, max: 255, showWhen: visible('widthMode', 'fixed') }),
];
const defaults = Object.fromEntries(fields.map(spec => [spec.key, spec.default]));
const formatting = new Map(workbookActions.map(action => [action.id, action.run]));

function wholeNumber(value, label, min, max) {
  const number = Number(value);
  if (value == null || String(value).trim() === '' || !Number.isInteger(number) || number < min || number > max) {
    throw new Error(`${label} must be a whole number from ${min.toLocaleString()} to ${max.toLocaleString()}.`);
  }
  return number;
}

function color(value, label) {
  const input = String(value ?? '').trim();
  if (!/^#?[0-9a-f]{6}$/i.test(input)) throw new Error(`Choose a valid ${label} color.`);
  return input;
}

function styleSettings(raw) {
  const p = { ...defaults, ...raw };
  p.headerRows = wholeNumber(p.headerRows, 'Header rows', 0, MAX_ROW - 1);
  p.fontSize = wholeNumber(p.fontSize, 'Font size', 1, 409);
  p.bodyColor = color(p.bodyColor, 'data text');
  if (p.headerRows) {
    p.headerFill = color(p.headerFill, 'header background');
    p.headerColor = color(p.headerColor, 'header text');
  }
  if (p.banding) {
    p.firstFill = color(p.firstFill, 'first row');
    p.secondFill = color(p.secondFill, 'second row');
  }
  if (p.widthMode === 'fit') {
    p.minimumWidth = wholeNumber(p.minimumWidth, 'Minimum column width', 1, 255);
    p.maximumWidth = wholeNumber(p.maximumWidth, 'Maximum column width', p.minimumWidth, 255);
  } else if (p.widthMode === 'fixed') p.fixedWidth = wholeNumber(p.fixedWidth, 'Column width', 1, 255);
  else if (p.widthMode !== 'keep') throw new Error('Choose how to size the columns.');
  return p;
}

export const sheetStyleAction = {
  id: 'sheet-style',
  label: 'Style a Sheet',
  aliases: ['format a sheet', 'report style', 'sheet theme', 'saved sheet styles'],
  category: 'Formatting',
  description: 'Style headers, fonts and alternating rows, size columns, and keep headers visible in one step. Reuse the settings from Saved sheet styles.',
  fields,
  run(ctx, params) {
    const p = styleSettings(params);
    const targets = ctx.sheets(p.book, p.sheet).map(sheet => {
      const bounds = parseRange(sheet, p.range);
      const height = bounds.bottom - bounds.top + 1;
      const width = bounds.right - bounds.left + 1;
      if (height <= 0 || width <= 0) return null;
      const count = height * width;
      if (count > 2_000_000) throw new Error(`The style area in ${sheet.name} contains more than 2,000,000 cells. Choose a smaller area.`);
      const headerBottom = Math.min(bounds.top + p.headerRows - 1, bounds.bottom);
      if (p.headerRows && p.freezeHeaders && headerBottom >= MAX_ROW) {
        throw new Error('Leave at least one row below the headers to keep them visible while scrolling.');
      }
      return { sheet, bounds, headerBottom, count };
    }).filter(Boolean);

    for (const { sheet, bounds, headerBottom, count } of targets) {
      const local = { ...ctx, sheets: () => [sheet], inlineSelection: undefined, record() {} };
      const apply = (action, settings) => formatting.get(action)(local, settings);
      const range = rangeOf(bounds);
      apply('format-font', { range, fontName: p.fontName, fontSize: p.fontSize, color: p.bodyColor });
      if (p.headerRows) apply('format-header', {
        range: rangeOf({ ...bounds, bottom: headerBottom }), fontSize: p.fontSize,
        fontColor: p.headerColor, fill: p.headerFill, freeze: false, filter: false,
      });
      if (p.banding && headerBottom < bounds.bottom) apply('format-alternating', {
        range: rangeOf({ ...bounds, top: headerBottom + 1 }), even: p.firstFill, odd: p.secondFill,
      });
      if (p.widthMode === 'fit') apply('auto-width', { range, minimum: p.minimumWidth, maximum: p.maximumWidth });
      if (p.widthMode === 'fixed') apply('set-column-width', {
        range: `${columnLetter(bounds.left)}:${columnLetter(bounds.right)}`, width: p.fixedWidth,
      });
      if (p.headerRows && p.freezeHeaders) {
        const view = sheet.views?.[0];
        const columns = ['frozen', 'frozenSplit'].includes(view?.state) ? Number(view.xSplit) || 0 : 0;
        apply('freeze-panes', { rows: headerBottom, columns });
      }
      ctx.record(count);
    }
    return targets.length ? `Styled ${targets.length} ${targets.length === 1 ? 'worksheet' : 'worksheets'}.` : 'No filled area to style.';
  },
};
