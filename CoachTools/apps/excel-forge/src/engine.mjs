import { coreActions } from './actions.mjs';
import { formulaActions, formulaCatalog } from './formulas.mjs';
import { relationalActions } from './relational.mjs';
import { findCellRangeAction } from './range-finder.mjs';
import { hasInlineRange, withInlineRange } from './inline-range.mjs';
import { structuredActions } from './structured-actions.mjs';
import { workbookActions, createWorkbook, writeWorkbook } from './workbooks.mjs';
import { branchConditionSummary, branchPathLabel, checkFlow, compileCondition, controlActions, indexControls, interpolate, variableKey } from './flow.mjs';
import { reportPreparationActions } from './prepare-match.mjs';
import { reportAnalyticsActions } from './report-analytics.mjs';
import { reportOutputActions } from './report-output.mjs';
import { configureWorkflowFields } from './workflow-fields.mjs';
import { withTableDestination } from './destination.mjs';
import { pivotAction } from './pivot-action.mjs';
import { scorecardAction, configureWorksheetScoring } from './worksheet-scores.mjs';
import { savedDataAction } from './saved-data-action.mjs';
import { sheetStyleAction } from './sheet-style-action.mjs';
import { sparklineAction } from './sparkline-action.mjs';
import { countMatchingAction } from './count-matching-action.mjs';
import { countActions } from './count-actions.mjs';

export { formulaCatalog };
export const actions = [
  ...coreActions, ...reportPreparationActions, ...reportAnalyticsActions, scorecardAction, ...reportOutputActions,
  ...workbookActions, findCellRangeAction, ...relationalActions, pivotAction, ...formulaActions, ...structuredActions, savedDataAction,
  sheetStyleAction, sparklineAction, countMatchingAction, ...countActions,
].map(configureWorkflowFields).map(withTableDestination).map(configureWorksheetScoring).map(withInlineRange);
const registry = new Map(actions.map(action => [action.id, action]));
if (registry.size !== actions.length) throw new Error('Workflow action IDs must be unique.');

export function validateFlow(flow) {
  return checkFlow(flow, registry);
}

const mimeTypes = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv', tsv: 'text/tab-separated-values',
};
const clean = value => String(value ?? '').trim();
const keyFor = value => clean(value).toLowerCase();

function displayValue(value) {
  if (value == null) return '';
  if (value instanceof Date) return Number.isFinite(+value) ? value.toISOString() : '';
  if (typeof value !== 'object') return String(value).slice(0, 320);
  if ('formula' in value || 'sharedFormula' in value) return value.result == null ? `=${value.formula || '…'}` : `${displayValue(value.result)}  ·  =${value.formula || '…'}`;
  if (value.richText) return value.richText.map(segment => segment.text).join('').slice(0, 320);
  return String(value.text ?? value.error ?? '').slice(0, 320);
}

function previewWorksheet(worksheet, limit = 30) {
  const width = Math.min(worksheet.columnCount, 24);
  const take = row => Array.from({ length: width }, (_, index) => displayValue(worksheet.getCell(row, index + 1).value));
  const firstRow = take(1);
  const headers = firstRow.map((value, index) => value || `Column ${index + 1}`);
  const rows = [];
  for (let row = 2; row <= Math.min(worksheet.rowCount, limit + 1); row++) rows.push(take(row));
  return { name: worksheet.name, firstRow, headers, rows, totalRows: Math.max(worksheet.rowCount - 1, 0), totalColumns: worksheet.columnCount };
}

function outputName(raw) {
  const safe = clean(raw).replace(/[\\/\u0000-\u001f<>:"|?*]+/g, '-').replace(/^[. ]+|[. ]+$/g, '');
  return safe.slice(0, 190) || 'Excel Forge Output';
}

function sheetMatches(worksheets, selector) {
  const name = clean(selector);
  if (!name) return worksheets.slice(0, 1);
  const exact = worksheets.find(worksheet => keyFor(worksheet.name) === keyFor(name));
  if (exact) return [exact];
  if (/^#\d+$/.test(name)) return worksheets.slice(Number(name.slice(1)) - 1, Number(name.slice(1)));
  if (name.includes('*') || name.includes('?')) {
    const pattern = `^${name.split(/([*?])/).map(part => part === '*' ? '.*' : part === '?' ? '.' : part.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')).join('')}$`;
    const regex = new RegExp(pattern, 'i');
    return worksheets.filter(worksheet => regex.test(worksheet.name));
  }
  return [];
}

function getParams(step, settings, variables) {
  const action = registry.get(step.action);
  const params = Object.assign(Object.create(null), Object.fromEntries((action.fields || []).map(field => [field.key, field.default])), step.params);
  const rawFields = new Set(action.fields.filter(field => field.raw).map(field => field.key));
  for (const name of ['__proto__', 'constructor', 'prototype']) delete params[name];
  const pickerActive = hasInlineRange(action, params);
  const resolved = Object.fromEntries(Object.entries(params).map(([key, value]) => {
    if (action.inlineRangeKey && (key === 'rangePicker' || (pickerActive && key === action.inlineRangeKey))) return [key, value];
    const handlesVariables = rawFields.has(key) || ['condition', 'guidedCondition', 'pathLabel', 'expression'].includes(key) || (step.action === 'formula.apply' && key === 'formula');
    return [key, handlesVariables ? value : interpolate(value, variables)];
  }));
  if (!Object.hasOwn(step.params || {}, 'safeCSV') && Object.hasOwn(resolved, 'safeCSV')) resolved.safeCSV = settings.safeCSV !== false;
  if (step.action === 'formula.apply' && !Object.hasOwn(step.params || {}, 'mode') && settings.formulaMode) resolved.mode = settings.formulaMode;
  return resolved;
}

export async function executeFlow(flow, config = {}, hooks = {}) {
  const steps = Array.isArray(flow?.steps) ? flow.steps : [];
  const selected = new Set(config.stepIds || []);
  const lastSelected = selected.size ? steps.reduce((last, step, index) => selected.has(step?.id) ? index : last, -1) : -1;
  const throughIndex = config.throughStepId ? steps.findIndex(step => step?.id === config.throughStepId) : lastSelected;
  const lastIndex = config.mode === 'test' && throughIndex >= 0 ? throughIndex : steps.length - 1;
  const validation = checkFlow(flow, registry, lastIndex);
  if (validation.errors.length) throw new Error(validation.errors.map(issue => issue.message).join('\n'));
  const { links } = indexControls(steps);
  const records = new Map();
  const vars = Object.create(null);
  const data = Object.create(null);
  const savedDataSamples = new WeakMap();
  const outputs = [];
  const log = [];
  const snapshots = [];
  const branchSelections = [];
  let branchSelectionCount = 0;
  const requestInput = hooks.prompt || (() => { throw new Error('This workflow requires interactive input.'); });
  const startedAt = new Date().toISOString();
  const start = performance.now();
  const settings = config.settings || {};
  const maxVisits = Math.max(100, Math.min(Number(settings.maxVisits) || 10000, 50000));
  const maxIterations = Math.max(1, Math.min(Number(settings.maxIterations) || 1000, 10000));
  const maxOutputBytes = Math.max(1, Math.min(Number(settings.maxOutputMB) || 250, 1000)) * 1024 * 1024;
  const breakpointIds = new Set(config.breakpoints || []);
  let processed = 0;
  let filesProcessed = 0;
  let warningCount = 0;
  let errorCount = 0;
  let status = config.mode === 'test' ? 'tested' : 'completed';
  let currentStep = null;
  let position = 0;
  let visits = 0;
  let outputBytes = 0;
  let completionMessage = '';

  const totals = () => ({ processed, filesProcessed, warningCount, errorCount, downloads: outputs.length });
  const send = event => hooks.onEvent?.({ ...event, ...totals() });
  function report(level, message, details = {}) {
    const item = { level, message: String(message ?? ''), stepId: currentStep?.id, position: position + 1, ...details };
    if (log.length < 1500) log.push(item);
    send({ type: 'log', ...item });
  }

  function getWorkbook(alias) {
    const item = records.get(keyFor(alias));
    if (item) return item.workbook;
    if (!clean(alias) && records.size === 1) return records.values().next().value.workbook;
    const list = [...records.values()].map(record => record.alias).join(', ');
    throw new Error(`Workbook “${clean(alias) || '(unspecified)'}” is unavailable.${list ? ` Available workbooks: ${list}.` : ' Request or create a workbook first.'}`);
  }

  function getWorksheets(alias, selector) {
    const workbook = getWorkbook(alias);
    const sheets = sheetMatches(workbook.worksheets, selector);
    if (!sheets.length) throw new Error(`Worksheet “${clean(selector) || '(first sheet)'}” was not found in ${clean(alias) || 'the workbook'}. Available: ${workbook.worksheets.map(worksheet => worksheet.name).join(', ') || '(none)'}.`);
    return sheets;
  }

  function inspector(full) {
    const books = [...records.values()].slice(0, 18).map(record => ({
      alias: record.alias, filename: record.filename,
      sheets: record.workbook.worksheets.slice(0, full ? 15 : 3).map(worksheet => previewWorksheet(worksheet, full ? 60 : 15)),
    }));
    const variables = Object.fromEntries(Object.entries(vars).slice(0, 150).map(([key, value]) => [key, savedDataSamples.get(value) ?? value]));
    return { books, workbooks: books, variables, datasets: Object.keys(data) };
  }

  const ctx = {
    vars, data,
    book: getWorkbook,
    sheet(alias, selector) {
      const found = getWorksheets(alias, selector);
      if (found.length > 1) throw new Error(`“${selector}” matched ${found.length} worksheets. Select a single worksheet for this step.`);
      return found[0];
    },
    sheets: getWorksheets,
    newBook(alias) { return ctx.addBook(alias, createWorkbook()); },
    addBook(alias, workbook, filename = '') {
      const name = clean(alias);
      if (!name) throw new Error('A workbook needs a name or alias.');
      if (records.has(keyFor(name))) throw new Error(`Workbook alias “${name}” already exists in this run. Choose a different alias.`);
      records.set(keyFor(name), { alias: name, workbook, filename });
      return workbook;
    },
    renameBook(oldAlias, newAlias) {
      const workbook = getWorkbook(oldAlias);
      const prior = records.get(keyFor(oldAlias));
      if (keyFor(oldAlias) === keyFor(newAlias)) { prior.alias = clean(newAlias); return workbook; }
      ctx.addBook(newAlias, workbook, prior?.filename || '');
      records.delete(keyFor(oldAlias));
      return workbook;
    },
    listBooks: () => [...records.values()].map(record => record.alias),
    record(count = 1) { if (Number.isFinite(count) && count >= 0) processed += count; },
    countFile() { filesProcessed++; },
    warn(message) { warningCount++; report('warning', message); },
    note(message) { send({ type: 'progress', index: position, total: lastIndex + 1, message: String(message), stepId: currentStep?.id }); },
    progress(done, total, message) { send({ type: 'progress', index: position, total: lastIndex + 1, done, workTotal: total, message, stepId: currentStep?.id }); },
    today: hooks.today || (() => new Date()),
    prompt: requestInput,
    async savedData(request) {
      if (!hooks.savedData) throw new Error('Open Excel Forge from CoachingTools Data Management to use saved data.');
      return hooks.savedData(request);
    },
    storeSavedDataVariable(name, value) {
      const sampleRows = 30;
      const sampleColumns = 24;
      const sampleRow = row => row?.slice(0, sampleColumns).map(cell => typeof cell === 'string' ? cell.slice(0, 320) : cell) ?? null;
      const sample = {
        ...value,
        headers: sampleRow(value.headers),
        rows: value.rows.slice(0, sampleRows).map(sampleRow),
        first: sampleRow(value.first),
        value: sampleRow([value.value])[0],
        keys: sampleRow(value.keys),
        matches: value.matches.slice(0, 10).map(match => ({ key: sampleRow([match.key])[0], rows: match.rows.slice(0, 5).map(sampleRow) })),
        rowCount: value.rows.length,
        columnCount: value.headers.length,
      };
      vars[name] = value;
      savedDataSamples.set(value, sample);
      for (const key of ['headers', 'rows', 'first', 'keys', 'matches']) {
        if (value[key]) savedDataSamples.set(value[key], sample[key]);
      }
    },
    totals,
    preview: previewWorksheet,
    condition: condition => compileCondition(condition)(vars),
    emit(file, { replace = false } = {}) {
      const raw = file.bytes;
      const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
      if ((replace ? 0 : outputBytes) + bytes.byteLength > maxOutputBytes) throw new Error('Generated files exceeded the output memory limit. Raise the limit in Settings or reduce the output size.');
      if (replace) { outputs.length = 0; outputBytes = 0; }
      const desired = outputName(file.name);
      const extension = desired.match(/\.[A-Za-z0-9]{1,10}$/)?.[0] || '';
      const stem = desired.slice(0, desired.length - extension.length);
      let name = desired;
      for (let suffix = 2; outputs.some(item => keyFor(item.name) === keyFor(name)); suffix++) name = `${stem} (${suffix})${extension}`;
      outputs.push({ ...file, name, bytes, size: bytes.byteLength });
      outputBytes += bytes.byteLength;
    },
    async emitWorkbook(alias, filename, options = {}) {
      const format = options.format || 'xlsx';
      const workbook = getWorkbook(alias);
      const bytes = await writeWorkbook(workbook, { format, safeCSV: settings.safeCSV !== false, ...options });
      const selectedSheets = options.sheet ? getWorksheets(alias, options.sheet) : format === 'xlsx' ? workbook.worksheets : workbook.worksheets.slice(0, 1);
      const base = clean(filename) || clean(alias) || 'Report';
      const name = base.toLowerCase().endsWith(`.${format}`) ? base : `${base}.${format}`;
      ctx.emit({ name, bytes, type: mimeTypes[format], sheets: selectedSheets.length, records: selectedSheets.reduce((sum, worksheet) => sum + Math.max(worksheet.rowCount - 1, 0), 0) });
    },
    outputFiles: () => [...outputs],
  };

  function loopItems(id, p) {
    if (id === 'repeat') {
      const count = Number(p.count);
      if (!Number.isInteger(count) || count < 0 || count > maxIterations) throw new Error(`Repeat count must be a whole number from 0 through ${maxIterations.toLocaleString()}.`);
      return Array.from({ length: count }, (_, index) => index + 1);
    }
    if (p.source === 'worksheets') return getWorkbook(p.book).worksheets.map(worksheet => worksheet.name);
    if (p.source === 'column') {
      const column = clean(p.column).toUpperCase();
      if (!/^[A-Z]{1,3}$/.test(column)) throw new Error('Enter a valid column letter for the loop.');
      const worksheet = ctx.sheet(p.book, p.sheet);
      const values = new Set();
      worksheet.getColumn(column).eachCell((cell, row) => {
        if (row < Number(p.startRow || 2)) return;
        const value = cell.value;
        const literal = value && typeof value === 'object' && 'result' in value ? value.result : value;
        if (literal != null && literal !== '') values.add(typeof literal === 'object' ? displayValue(literal) : literal);
      });
      if (values.size > maxVisits) throw new Error(`The loop contains ${values.size} items, above the run limit.`);
      return [...values];
    }
    const list = Array.isArray(p.items) ? p.items : String(p.items ?? '').split(',').map(item => item.trim()).filter(Boolean);
    return p.source === 'workbooks' && !list.length ? ctx.listBooks() : list;
  }

  const branches = new Map();
  const loops = new Map();
  const completed = new Set();
  function setIteration(frame) {
    vars[frame.variable] = frame.items[frame.index];
    vars[`${frame.variable}_index`] = frame.index + 1;
  }

  function reportBranch(step, link, matched) {
    const fallback = step.action === 'else';
    const detail = {
      decisionId: steps[link.head].id,
      pathId: matched ? step.id : null,
      label: matched ? branchPathLabel(step, link.ordinal) : 'No path matched',
      reason: matched && !fallback ? branchConditionSummary(step.params) : 'None of the rules matched.',
      skipped: link.pathCount - Number(matched),
    };
    branchSelectionCount++;
    if (branchSelections.length < 200) branchSelections.push(detail);
    send({ type: 'branch', ...detail });
  }

  function runControl(step, p) {
    const id = step.action;
    const link = links.get(position);
    const { head, next, end } = link;
    if (id === 'end-if') { branches.delete(head); return position + 1; }
    if (id === 'if' || id === 'else-if' || id === 'else') {
      if (branches.get(head)) return end;
      const matched = id === 'else' || ctx.condition(p.condition);
      if (matched) {
        branches.set(head, true);
        reportBranch(step, link, true);
        return position + 1;
      }
      if (next === end) reportBranch(step, link, false);
      return next;
    }
    if (id === 'repeat' || id === 'for-each') {
      const items = loopItems(id, p);
      if (!items.length) return end + 1;
      if (items.length > maxIterations) throw new Error(`This loop has ${items.length.toLocaleString()} items, above the configured ${maxIterations.toLocaleString()}-iteration limit.`);
      const variable = variableKey(p.variable);
      const frame = { items, index: 0, variable, previous: vars[variable], hadPrevious: Object.hasOwn(vars, variable), previousIndex: vars[`${variable}_index`], hadIndex: Object.hasOwn(vars, `${variable}_index`) };
      loops.set(position, frame);
      setIteration(frame);
      return position + 1;
    }
    const frame = loops.get(head);
    if (++frame.index < frame.items.length) {
      for (let index = head + 1; index < position; index++) completed.delete(steps[index].id);
      setIteration(frame);
      return head + 1;
    }
    if (frame.hadPrevious) vars[frame.variable] = frame.previous;
    else delete vars[frame.variable];
    if (frame.hadIndex) vars[`${frame.variable}_index`] = frame.previousIndex;
    else delete vars[`${frame.variable}_index`];
    loops.delete(head);
    return position + 1;
  }

  try {
    while (position <= lastIndex) {
      if (hooks.isStopped?.()) { status = 'stopped'; break; }
      if (++visits > maxVisits) throw new Error(`This run exceeded the ${maxVisits.toLocaleString()}-step execution limit.`);
      currentStep = steps[position];
      if (currentStep.enabled === false) { position++; continue; }
      const action = registry.get(currentStep.action);
      const title = clean(currentStep.title) || action.label;
      const stepStart = performance.now();
      send({ type: 'step', index: position, total: lastIndex + 1, title, description: currentStep.description, stepId: currentStep.id });
      const control = controlActions.has(action.id);
      if (currentStep.runWhen && !ctx.condition(currentStep.runWhen)) {
        report('skipped', `${title} · condition was false`);
        position++;
        continue;
      }
      for (const dependency of currentStep.dependsOn || []) {
        if (!completed.has(dependency)) throw new Error(`Required step “${dependency}” did not run on this path.`);
      }
      if (config.mode === 'test' && currentStep.breakpoint) breakpointIds.add(currentStep.id);
      const p = getParams(currentStep, settings, vars);
      const next = control ? runControl(currentStep, p) : position + 1;
      const outcome = control ? undefined : await action.run(ctx, p);
      const elapsed = Math.round(performance.now() - stepStart);
      report('completed', typeof outcome === 'string' ? outcome : title, { title, elapsed, selected: selected.has(currentStep.id) });
      completed.add(currentStep.id);
      if (config.mode === 'test' && !control && (selected.has(currentStep.id) || snapshots.length < 16)) {
        snapshots.push({ stepId: currentStep.id, title, ...inspector(false) });
        if (snapshots.length > 24) snapshots.shift();
      }
      if (breakpointIds.has(currentStep.id)) {
        const sample = inspector(false);
        const preview = sample.books.at(-1)?.sheets.at(-1);
        const approved = await requestInput({ kind: 'review', title: `Breakpoint · ${title}`, description: 'Review the latest worksheet sample and continue the test.', ...preview });
        if (!approved) { status = 'stopped'; completionMessage = 'Test stopped at the breakpoint.'; break; }
      }
      position = next;
    }
  } catch (error) {
    if (hooks.isStopped?.()) status = 'stopped';
    else {
      status = 'failed';
      errorCount++;
      completionMessage = error?.message || String(error);
      report('error', completionMessage, { title: clean(currentStep?.title) || registry.get(currentStep?.action)?.label });
    }
  }
  const finalInspector = inspector(true);
  return {
    status, flowName: flow.name, flowId: flow.id, startedAt, finishedAt: new Date().toISOString(),
    elapsed: Math.round(performance.now() - start), ...totals(), steps: log, outputs, message: completionMessage,
    variables: finalInspector.variables, inspector: { ...finalInspector, snapshots }, branchSelections, branchSelectionCount,
  };
}
