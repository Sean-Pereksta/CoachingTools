import { interpolate, variableKey } from './flow.mjs';
import { findCellRangeAction, includesRectangle, resolveCellRange } from './range-finder.mjs';
import { colByHeader, parseRange, usedBounds } from './workbooks.mjs';
import { addressOf, rangeOf } from './xlsx-address.mjs';
import { atDestination, destinationFields } from './destination.mjs';

const rectangleActions = new Set([
  'native-table', 'copy-range', 'copy-values', 'copy-formulas', 'copy-formatting', 'copy-visible', 'transpose-range',
  'format-header', 'conditional-rule', 'conditional-color-scale', 'conditional-data-bar', 'conditional-icon-set', 'conditional-row-highlight',
  'append-range', 'remove-duplicates', 'remove-blank-rows', 'remove-blank-cells', 'extract-unique',
  'sort-data', 'create-pivot-table', 'sheet-style', 'add-sparklines', 'count-cells', 'count-if', 'count-ifs',
]);
const namedColumnRules = new Set(['conditional-rule', 'conditional-color-scale', 'conditional-data-bar', 'conditional-icon-set']);

export const inlineRangeFields = findCellRangeAction.fields.filter(field => !['book', 'sheet', 'store'].includes(field.key));

export function hasInlineRange(action, p) {
  return Boolean(action.inlineRangeKey) && !usesFirstCell(action, p) && ['find', 'saved', 'header'].includes(p.rangePicker?.mode);
}

const usesFirstCell = (action, p) => action.id === 'extract-unique' && p.setupMode === 'columns';

function validatePicker(picker, supportsHeaderTarget) {
  if (picker == null) return [];
  if (typeof picker !== 'object' || Array.isArray(picker)) return ['Choose how to select the range.'];
  if (picker.mode === 'address') return [];
  if (picker.mode === 'find') return findCellRangeAction.validate(picker);
  if (picker.mode === 'saved') {
    variableKey(picker.selection);
    return [];
  }
  if (picker.mode === 'header' && supportsHeaderTarget) {
    return String(picker.header ?? '').trim() ? [] : ['Enter the column heading to format.'];
  }
  return ['Choose a supported way to select cells for this step.'];
}

function searchSettings(picker, vars) {
  const settings = {};
  for (const field of inlineRangeFields) {
    if (field.showWhen && !field.showWhen.values.includes(settings[field.showWhen.key])) continue;
    settings[field.key] = interpolate(picker[field.key] ?? field.default, vars);
  }
  return settings;
}

function savedRange(ctx, sheet, name) {
  const value = ctx.vars[name];
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Saved selection "${name}" is unavailable. Run its Find Cell Range step first.`);
  const rectangles = value.split(',').map(address => {
    if (!address.trim()) throw new Error(`Saved selection "${name}" contains an empty range.`);
    const rectangle = parseRange(sheet, address);
    if (rectangle.bottom < rectangle.top || rectangle.right < rectangle.left) throw new Error(`Saved selection "${name}" has no cells on ${sheet.name}.`);
    return rectangle;
  });
  const originalBounds = ctx.vars[`${name}Bounds`];
  const area = typeof originalBounds === 'string' && originalBounds ? parseRange(sheet, originalBounds) : rectangles[0];
  return { rectangles, area };
}

function headedColumn(sheet, picker, vars) {
  const header = String(interpolate(picker.header, vars) ?? '').trim();
  if (!header) throw new Error('Enter the column heading to format.');
  const headerRow = Number(interpolate(picker.headerRow ?? 1, vars));
  const column = colByHeader(sheet, header, headerRow, true, false);
  const top = headerRow + Number(!picker.includeHeader);
  const bottom = usedBounds(sheet).bottom;
  if (bottom < top) throw new Error(`No data rows were found under "${header}" in "${sheet.name}".`);
  const area = { top, bottom, left: column, right: column };
  return { rectangles: [area], area };
}

async function chooseRectangle(ctx, action, sheet, { rectangles }) {
  const isTable = action.id === 'native-table';
  const sample = rectangles.filter(area => !isTable || area.bottom > area.top).slice(0, 100).map(rangeOf);
  const response = await ctx.prompt({
    kind: 'form', title: `Resolve range for ${action.label}`,
    description: `${sheet.name} has ${rectangles.length.toLocaleString()} separate selected areas. Choose one area or enter a rectangle without skipped cells.${isTable ? ' Include a header and at least one data row.' : ''}`,
    optional: true,
    fields: [
      ...(sample.length ? [{ key: 'selection', type: 'select', label: 'Included area', options: sample }] : []),
      { key: 'address', type: 'text', label: 'Or enter an included range' },
    ],
  });
  if (response == null) return null;
  const chosen = String(response.address || '').trim() || response.selection;
  if (!chosen) throw new Error('Choose an included area or enter an included range.');
  const rectangle = parseRange(sheet, chosen);
  if (!includesRectangle(rectangles, rectangle)) throw new Error('Choose one of the included rectangles to preserve the skipped cells.');
  if (isTable && rectangle.bottom === rectangle.top) throw new Error('Select a header row and at least one data row.');
  return rectangle;
}

async function runPicker(action, ctx, p, rangeKey) {
  const { mode, selection } = p.rangePicker;
  const name = mode === 'saved' ? variableKey(selection) : '';
  const settings = mode === 'find' ? searchSettings(p.rangePicker, ctx.vars) : null;
  const worksheets = action.acceptsRangeUnion ? ctx.sheets(p.book, p.sheet) : [ctx.sheet(p.book, p.sheet)];
  const resolve = mode === 'header' ? sheet => headedColumn(sheet, p.rangePicker, ctx.vars) :
    settings ? sheet => resolveCellRange(ctx, sheet, settings) : sheet => savedRange(ctx, sheet, name);
  const ranges = new Map(worksheets.map(sheet => [sheet, resolve(sheet)]));
  if (action.acceptsRangeUnion) return action.run({ ...ctx, inlineSelection: sheet => ranges.get(sheet) }, p);

  const sheet = worksheets[0];
  const range = ranges.get(sheet);
  const rectangle = range.rectangles.length === 1 ? range.rectangles[0] : await chooseRectangle(ctx, action, sheet, range);
  if (!rectangle) return `Skipped ${action.label} on ${sheet.name}.`;
  return action.run(ctx, { ...p, [rangeKey]: rangeOf(rectangle) });
}

export function withInlineRange(action) {
  const formula = action.id === 'formula.apply';
  if (!formula && !action.acceptsRangeUnion && !rectangleActions.has(action.id)) return action;
  const supportsHeaderTarget = namedColumnRules.has(action.id) || action.category === 'Formatting' && Boolean(action.acceptsRangeUnion);
  const rangeKey = formula ? 'target' : 'range';
  const placement = formula ? [
    { key: 'destinationSheet', label: 'Destination worksheet (optional)', type: 'text', default: '', section: 'Destination',
      showWhen: { scope: 'destination', destinationMode: ['fixed', 'blank', 'after', 'column', 'after-column', 'wording', 'relative', 'matching'] } },
    ...destinationFields().map(field => ({ ...field, showWhen: {
      scope: 'destination', ...(field.showWhen && { destinationMode: field.showWhen.values }),
    } })),
  ] : [];
  return {
    ...action,
    inlineRangeKey: rangeKey,
    supportsHeaderTarget,
    fields: [...action.fields, ...placement, { key: 'rangePicker', label: 'Select a range', type: 'range-picker' }],
    validate(p) {
      const issues = usesFirstCell(action, p) ? [] : validatePicker(p.rangePicker, supportsHeaderTarget);
      if (formula && hasInlineRange(this, p) && p.scope && p.scope !== 'range') issues.push('Use the Range target shape for an inline or saved selection.');
      return [...issues, ...(action.validate?.(p) || [])];
    },
    run(ctx, p) {
      if (formula && p.scope === 'destination') {
        return atDestination(ctx, p, parseRange, {}, (sheet, { top, left }) => action.run({
          ...ctx, sheets: () => [sheet],
        }, { ...p, scope: 'range', target: addressOf(top, left) }));
      }
      return hasInlineRange(this, p) ? runPicker(action, ctx, p, rangeKey) : action.run(ctx, p);
    },
  };
}
