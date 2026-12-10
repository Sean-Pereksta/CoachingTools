import { addressOf } from './xlsx-address.mjs';

const clean = value => typeof value === 'string' ? value.trim() : '';
const reference = name => '{{' + name + '}}';
const isVariable = value => /^[a-z_][\w.-]*$/i.test(value);

export function editorParams(action, current = {}) {
  return { ...Object.fromEntries((action?.fields || []).filter(field => field.default !== undefined)
    .map(field => [field.key, field.default])), ...current };
}

export function priorSelections(steps) {
  const selections = new Map();
  for (const step of steps) {
    if (step.enabled === false || step.action !== 'find-cell-range') continue;
    const name = clean(step.params?.store ?? 'foundRange');
    if (isVariable(name)) selections.set(name, {
      name,
      book: clean(step.params?.book ?? 'Input'),
      sheet: clean(step.params?.sheet),
      filtered: ['includeRules', 'excludeRules', 'includeRanges', 'excludeRanges'].some(key => Boolean(step.params?.[key]?.length)),
    });
  }
  return [...selections.values()];
}

function stepContext(step, action) {
  const p = editorParams(action, step.params);
  const keys = new Set(action?.fields?.map(field => field.key) || Object.keys(p));
  const book = clean(p.book);
  const sheet = clean(p.sheet);
  if (step.action === 'find-cell-range') {
    const name = clean(p.store ?? 'foundRange');
    return { book, sheet, selection: isVariable(name) ? name : '' };
  }
  if (['request-file', 'create-workbook', 'combine-workbooks'].includes(step.action)) return { book: clean(p.alias) };
  if (step.action === 'rename-workbook') return { book: clean(p.newAlias) || clean(p.name) || book };
  if (['rename-worksheet', 'create-worksheet', 'duplicate-worksheet'].includes(step.action)) return { book, sheet: clean(p.name) };
  if (step.action === 'copy-worksheet') return { book: clean(p.destinationBook) || book, sheet: clean(p.name) || sheet };
  if (step.action === 'storage.lookup') {
    const spilled = ['spill', 'both'].includes(p.outputMode);
    return { book: spilled ? book : '', sheet: spilled ? sheet : '', sourceData: clean(p.dataset) };
  }
  if (p.destinationMode === 'new') {
    return { book: clean(p.destinationBook) || clean(p.outputBook) || book, sheet: clean(p.destinationNewSheet) };
  }
  if (p.destinationMode && p.destinationMode !== 'legacy' && (p.destinationSheet || p.destinationBook || p.outputBook)) {
    return { book: clean(p.destinationBook) || clean(p.outputBook) || book, sheet: clean(p.destinationSheet),
      range: p.destinationMode === 'fixed' ? clean(p.destination || p.range || p.anchor) : '' };
  }
  if (['copy-range', 'copy-formatting', 'transpose-range', 'paste-values-only', 'paste-formulas-only'].includes(step.action)) {
    if (p.destinationBook || p.destinationSheet || p.destination) return {
      book: clean(p.destinationBook) || book, sheet: clean(p.destinationSheet) || (p.destinationBook ? '' : sheet),
    };
  }
  if (step.action === 'update-master-report') return { book: clean(p.destBook), sheet: clean(p.destSheet), range: clean(p.destRange) };
  if ((p.setupMode === 'columns' && ['rank', 'match-bring-columns'].includes(step.action)) ||
      (step.action === 'build-scorecard' && p.outputMode === 'column')) {
    return { book, sheet };
  }
  const sourceData = clean(p.outputData);
  if (!keys.has('book')) return { sourceData };
  if (p.rangePicker?.mode === 'saved') return { book, sheet, selection: clean(p.rangePicker.selection) };
  if (p.rangePicker?.mode === 'find') return { book, sheet };
  const target = action?.inlineRangeKey || (step.action === 'formula.apply' && p.scope === 'range' ? 'target' : 'range');
  return { book: clean(p.outputBook) || book, sheet: clean(p.outputSheet) || sheet, sourceData,
    range: p.outputBook || p.outputSheet || (step.action === 'formula.apply' && p.scope !== 'range') ? '' : clean(p[target]) };
}

export function priorInputContext(steps, getAction) {
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step.enabled === false) continue;
    const context = stepContext(step, getAction(step.action));
    if (Object.values(context).some(Boolean)) return context;
  }
  return {};
}

export function applyInitialInputs(params, action, previous) {
  const keys = new Set(action.fields.map(field => field.key));
  if (keys.has('book') && previous.book) {
    params.book = previous.book;
    if (keys.has('sheet') && previous.sheet) params.sheet = previous.sheet;
  }
  if (keys.has('sourceData') && previous.sourceData) params.sourceData = previous.sourceData;
  if (action.id === 'storage.lookup' && previous.book) {
    params.keyBook = previous.book;
    if (previous.sheet) params.keySheet = previous.sheet;
  }
  return params;
}

export function actionSummary(step, action) {
  const p = editorParams(action, step.params);
  try {
    const summary = action?.summarize?.(p);
    if (summary) return summary;
  } catch { /* Incomplete settings still get a timeline summary while the user edits. */ }
  const label = action?.label || step.action;
  const place = [p.book || p.destBook, p.sheet || p.destSheet].filter(Boolean).join(' / ') || p.sourceData;
  const location = place ? ' in ' + place : '';
  const picker = p.rangePicker;
  const range = picker?.mode === 'find' ? (picker.anchor === 'fixed-cell' ? 'from ' + (picker.cell || 'A1') :
    picker.anchor === 'cell-text' || !picker.anchor ? 'near “' + (picker.text || 'enter wording') + '”' : 'using a worksheet boundary') :
    picker?.mode === 'saved' ? 'using ' + (picker.selection || 'a saved selection') :
    picker?.mode === 'header' ? 'in the ' + (picker.header || 'selected') + ' column' :
    p.range || (step.action === 'formula.apply' ? p.target : '');
  switch (step.action) {
    case 'request-file': return p.alias ? 'Load a workbook as ' + p.alias : 'Ask for one workbook';
    case 'request-files': return 'Load multiple workbooks' + (p.alias ? ' into ' + p.alias : '');
    case 'request-folder': return 'Load workbooks from a folder' + (p.alias ? ' into ' + p.alias : '');
    case 'find-cell-range': {
      const start = p.anchor === 'cell-text' && p.text ? 'Find “' + p.text + '”' :
        p.anchor === 'fixed-cell' && p.cell ? 'Start at ' + p.cell : 'Find cells';
      return start + location + ' and save as ' + (p.store || 'foundRange');
    }
    case 'formula.apply': return ['Fill', range, location.trimStart(), p.formula && 'with ' + p.formula].filter(Boolean).join(' ');
    case 'copy-range': return ['Copy', range, location.trimStart(), p.destination && 'to ' + [p.destinationBook, p.destinationSheet, p.destination].filter(Boolean).join(' / ')].filter(Boolean).join(' ');
    case 'prepare-report': return (p.headerRow ? 'Use header row ' + p.headerRow : 'Detect report headers') + location + ' and standardize the columns';
    case 'match-bring-columns': return 'Match records' + location + ' and bring in selected columns';
    case 'calculate-rank': return 'Calculate metrics and rank records' + location;
    case 'update-master-report': return 'Insert or update records' + location + ' by key';
    case 'compare-periods': return 'Compare current and prior results' + location + ' and add changes and trends';
    case 'find-review-exceptions': return 'Review missing, duplicate, unmatched, and invalid records' + location;
    case 'export-report-package': return 'Export ' + (p.groups ? 'one report per ' + p.groups : 'reports') + location;
    case 'if':
    case 'else-if': return p.condition ? 'Continue when ' + p.condition : label;
    default:
      if (range || place) return [label, range, location.trimStart()].filter(Boolean).join(' ');
      return p.message || action?.description || label;
  }
}

export function sampleSelection(first, last) {
  const top = Math.min(first.row, last.row), bottom = Math.max(first.row, last.row);
  const left = Math.min(first.col, last.col), right = Math.max(first.col, last.col);
  const start = addressOf(top, left);
  return { top, bottom, left, right, address: top === bottom && left === right ? start : start + ':' + addressOf(bottom, right) };
}

export function sampleFindOptions(selection, wordingCell, wording, current) {
  const { top, bottom, left, right } = selection;
  const { mode, selection: savedSelection, ...previous } = current || {};
  return {
    ...previous,
    anchor: 'cell-text',
    text: wording,
    match: 'exact',
    occurrence: 'unique',
    searchRange: 'used',
    rowOffset: top - wordingCell.row,
    columnOffset: left - wordingCell.col,
    widthMode: 'fixed',
    width: right - left + 1,
    heightMode: 'fixed',
    height: bottom - top + 1,
  };
}

export function savedRangeReference(name, bounds = false) {
  return reference(name + (bounds ? 'Bounds' : ''));
}
