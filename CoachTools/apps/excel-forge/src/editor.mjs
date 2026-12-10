import { clone, downloadJson, duplicateFlow, id, newFlow, normalizeFlow, persist, sameFlow, saveActionPreset, saveFlow, workspace } from './editor-storage.mjs';
import { actionSummary, applyInitialInputs, editorParams, priorInputContext, priorSelections, sampleFindOptions, savedRangeReference } from './editor-assists.mjs';
import { helpTopics, helpTopicFor } from './help.mjs';
import { bookSamples, sampleRangeEditor, snapshotSamples } from './sample-range-editor.mjs';
import { createSavedDataFields } from './saved-data-editor.mjs';
import { workflowField } from './workflow-fields.mjs';
import { createDecisionSteps, renderBranchCondition, renderBranchTimeline } from './branch-editor.mjs';
import { flowInsertEditor } from './flow-insert-editor.mjs';
import { reviewPathReferences } from './flow-insert.mjs';
import { guidedLookupEditor } from './guided-lookup-editor.mjs';
import { branchStepValues, branchValuesAt, stepsAvailableAt } from './flow.mjs';
import { createSwitchSteps, normalizeSwitchCaseValue, switchCaseOptions, switchSources } from './switch-decision.mjs';

const pages = [['home', 'Overview'], ['editor', 'Flow Editor'], ['run', 'Run Flow'], ['library', 'Flow Library'], ['templates', 'Templates'], ['history', 'History'], ['settings', 'Settings'], ['help', 'Help']];
const categoryColors = { files: 'blue', workbook: 'blue', workbooks: 'blue', worksheet: 'blue', worksheets: 'blue', rows: 'green', columns: 'green', cells: 'green', cleaning: 'green', data: 'green', transforms: 'green', formulas: 'purple', calculations: 'purple', interactive: 'orange', interactions: 'orange', input: 'orange', matching: 'teal', 'saved data': 'teal', analytics: 'gold', reports: 'gold', output: 'blue', outputs: 'blue', formatting: 'pink', validation: 'red', logic: 'slate', 'workflow logic': 'slate' };
const categoryIcons = { blue: '▤', green: '↔', purple: 'ƒ', orange: '?', teal: '⇄', gold: '↗', pink: '▨', red: '!', slate: '◇' };
const stepDrag = 'application/x-excel-forge-step';
const actionDrag = 'application/x-excel-forge-action';
const flowDrag = 'application/x-excel-forge-saved-flow';
const branchMarkers = new Set(['else-if', 'else', 'end-if']);
const decisionMarker = action => action === 'if' || branchMarkers.has(action);
const questionSteps = new Set(['choose-option', 'confirm', 'enter-text', 'enter-number', 'enter-date', 'enter-date-range', 'choose-options', 'request-output-name', 'select-worksheet', 'select-columns']);
const switchBuilder = { id: 'switch-cases', label: 'Switch on a Value', category: 'Workflow Logic',
  description: 'Send one answer or result to different paths by matching its value.', aliases: ['switch case', 'select case', 'route by value'] };
const quickSteps = ['request-file', 'match-bring-columns', 'rank', 'choose-option', 'if', switchBuilder.id, 'export-workbook'];
const optionPair = option => Array.isArray(option) ? option : typeof option === 'object' ? [option.value, option.label] : [option, option];
const valueText = value => value && typeof value === 'object' ? JSON.stringify(value) : value ?? '';
const truncate = (value, size = 84) => String(value).length > size ? `${String(value).slice(0, size - 1)}…` : String(value);

function dayTime(value) {
  const date = new Date(value || 0);
  return value && Number.isFinite(date.getTime()) ? date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—';
}

function node(tag, options = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(options)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') element.addEventListener(key.slice(2), value);
    else if (key === 'class') element.className = value;
    else if (key === 'dataset') Object.assign(element.dataset, value);
    else if (key in element && !key.startsWith('aria')) element[key] = value;
    else element.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child != null && child !== false) element.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return element;
}

function btn(label, action, options = {}) {
  const { tone = '', title = '', ...rest } = options;
  return node('button', { type: 'button', class: `btn ${tone}`, title, onclick: action, ...rest }, label);
}

const badge = (text, tone = '') => node('span', { class: `badge ${tone}` }, text);

function empty(title, message, action) {
  return node('div', { class: 'empty-state' }, node('strong', {}, title), node('p', {}, message), action);
}

function pageHeading(title, hint, actions) {
  return node('header', { class: 'page-heading' }, node('div', {}, node('h1', {}, title), hint && node('p', {}, hint)), actions && node('div', { class: 'button-row' }, actions));
}

function compactLabel(action) {
  const tone = categoryColors[String(action?.category || 'logic').toLowerCase()] || 'slate';
  return node('span', { class: `action-icon ${tone}`, 'aria-hidden': 'true' }, categoryIcons[tone]);
}

function field(label, control, help) {
  return node('label', { class: 'forge-field' }, node('span', { class: 'field-label' }, label), control, help ? node('small', {}, help) : null);
}

function allows(fieldSpec, params) {
  const rule = fieldSpec.showWhen;
  if (!rule) return true;
  if (typeof rule === 'function') return rule(params);
  if (typeof rule === 'object') {
    if ('key' in rule) return Array.isArray(rule.values) ? rule.values.includes(params[rule.key]) : 'value' in rule ? params[rule.key] === rule.value : Boolean(params[rule.key]);
    return Object.entries(rule).every(([key, value]) => Array.isArray(value) ? value.includes(params[key]) : value === params[key]);
  }
  return true;
}

function filePicker(consume) {
  const picker = node('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
    const file = picker.files?.[0];
    try { if (file) await consume(file); } finally { picker.remove(); }
  } });
  document.body.append(picker);
  picker.addEventListener('cancel', () => picker.remove(), { once: true });
  picker.click();
}

function table(headers, rows, formatter = valueText) {
  return node('div', { class: 'table-wrap' }, node('table', {},
    node('thead', {}, node('tr', {}, headers.map(label => node('th', { scope: 'col' }, label)))),
    node('tbody', {}, rows.map(row => node('tr', {}, row.map(value => node('td', {}, formatter(value))))))));
}

function recordRun(result, flow, mode) {
  return {
    id: id(), flowName: result.flowName || flow.name, mode,
    status: result.status || 'complete', at: result.timestamp || result.finishedAt || new Date().toISOString(),
    elapsed: Number(result.elapsed ?? result.elapsedMs ?? 0), processed: Number(result.processed || 0),
    warningCount: Number(result.warningCount || 0), errorCount: Number(result.errorCount || 0),
    outputCount: Array.isArray(result.outputs) ? result.outputs.length : Number(result.outputs || 0)
  };
}

export function mountApp({ actions, templates = [], formulaCatalog = [], createRun, validateFlow, mountRunner, savedData, art = {} }) {
  const root = document.getElementById('app');
  const data = workspace();
  const actionMap = new Map([...actions, switchBuilder].map(action => [action.id, action]));
  const savedDataProvider = typeof savedData?.catalog === 'function' ? savedData : null;
  const savedDataFields = createSavedDataFields(savedDataProvider, { node, btn, field, textControl });
  const shelfActions = [...actions, switchBuilder].filter(action => !branchMarkers.has(action.id) && (savedDataProvider || action.id !== 'storage.lookup'));
  const actionGroups = new Map();
  for (const action of shelfActions.slice().sort((a, b) => a.label.localeCompare(b.label))) {
    if (!actionGroups.has(action.category)) actionGroups.set(action.category, []);
    actionGroups.get(action.category).push(action);
  }
  const editorDrafts = new Map();
  const results = new Map();
  const sampleBooks = new Map();
  const lookupSampleBooks = new Map();
  const closedImports = new Set();
  const closedPaths = new Set();
  let page = 'home';
  let previousProject;
  let draft = null;
  let undo = [];
  let redo = [];
  let selected = new Set();
  let anchorStep = '';
  let clipboard = [];
  let shelfQuery = '';
  let activeCategory = '';
  let listQuery = '';
  let listCategory = '';
  let onlyFavorites = false;
  let layout = 'branch';
  let inspectorTab = 'data';
  let draggedStep = '';
  let editingControl;
  let runnerOpen = false;
  let helpTopic = 'ranges';
  let helpReturn;
  const shell = node('div', { class: 'app-shell' });
  const overlay = node('div', { class: 'modal-host', hidden: true });
  const statusLine = node('div', { class: 'status-line', role: 'status', 'aria-live': 'polite' });
  root.replaceChildren(shell, statusLine, overlay);

  function notify(message, tone = '') {
    statusLine.textContent = message;
    statusLine.className = `status-line ${tone}`;
  }

  function commit() {
    try { persist(data); return true; }
    catch (error) {
      notify(`Local saving failed. ${error.message} Export the flow as JSON to keep a copy.`, 'danger');
      return false;
    }
  }

  function navigate(next) {
    if (next === 'help') { openHelp(); return; }
    const returning = page === 'help' && helpReturn?.page === next ? helpReturn : null;
    if (page === 'help') helpReturn = undefined;
    page = next;
    listQuery = '';
    listCategory = '';
    onlyFavorites = false;
    notify('');
    if (page === 'editor' && !draft) return openEditor(previousProject || data.flows[0] || newFlow());
    render();
    if (returning?.editor) {
      const screen = shell.querySelector('.editor-screen');
      for (const [selector, top] of returning.editor.scrolls) {
        const element = screen?.querySelector(selector);
        if (element) element.scrollTop = top;
      }
      restoreConfigDetails(returning.editor.configuration, screen?.querySelector('.config-scroll'));
      window.scrollTo(0, returning.editor.windowScroll);
      shell.querySelector('[data-active-step="true"]')?.focus({ preventScroll: true });
    }
  }

  function openHelp(topic = helpTopic) {
    if (page !== 'help') {
      helpReturn = { page };
      if (page === 'editor') {
        const screen = shell.querySelector('.editor-screen');
        const selectors = ['.timeline-scroll', '.action-scroll', '.config-scroll'];
        helpReturn.editor = {
          configuration: screen?.querySelector('.config-scroll'),
          scrolls: selectors.map(selector => [selector, screen?.querySelector(selector)?.scrollTop || 0]),
          windowScroll: window.scrollY,
        };
      }
    }
    helpTopic = topic;
    page = 'help';
    notify('');
    render();
    window.scrollTo(0, 0);
    shell.querySelector('[data-help-heading]')?.focus({ preventScroll: true });
  }

  function helpButton(label, topic, ariaLabel = label) {
    return btn(label, () => openHelp(topic), { tone: 'subtle', 'aria-label': ariaLabel });
  }

  function openEditor(flow) {
    if (draft) editorDrafts.set(draft.id, { draft, undo, redo });
    const cached = editorDrafts.get(flow.id);
    draft = cached?.draft || normalizeFlow(clone(flow));
    undo = cached?.undo || [];
    redo = cached?.redo || [];
    selected = new Set();
    anchorStep = '';
    shelfQuery = '';
    activeCategory = '';
    previousProject = flow;
    page = 'editor';
    editingControl = null;
    render();
  }

  function snapshot() {
    undo.push(clone(draft));
    if (undo.length > 75) undo.shift();
    redo = [];
  }

  function mutate(change, { repaint = true } = {}) {
    snapshot();
    const before = draft.steps.length;
    change();
    if (draft.steps.length < before) {
      const remaining = new Set(draft.steps.map(step => step.id));
      selected = new Set([...selected].filter(stepId => remaining.has(stepId)));
      if (!selected.has(anchorStep)) anchorStep = [...selected].at(-1) || '';
    }
    if (repaint) renderEditor();
    else refreshDirty();
  }

  function restore(direction) {
    const source = direction === 'undo' ? undo : redo;
    const target = direction === 'undo' ? redo : undo;
    if (!source.length) return;
    target.push(clone(draft));
    draft = source.pop();
    selected = new Set([...selected].filter(stepId => draft.steps.some(step => step.id === stepId)));
    if (!selected.has(anchorStep)) anchorStep = [...selected].at(-1) || '';
    editingControl = null;
    renderEditor();
  }

  function dirty(flow = draft) {
    const saved = data.flows.find(item => item.id === flow?.id);
    return !saved || !sameFlow(saved, flow);
  }

  function refreshDirty() {
    const label = shell.querySelector('[data-dirty]');
    if (label) label.textContent = dirty() ? 'Unsaved changes' : `Saved · v${draft.version}`;
    const undoButton = shell.querySelector('[data-undo]');
    const redoButton = shell.querySelector('[data-redo]');
    if (undoButton) undoButton.disabled = !undo.length;
    if (redoButton) redoButton.disabled = !redo.length;
    const active = draft.steps.find(step => step.id === anchorStep);
    const brief = shell.querySelector('[data-active-step="true"] [data-step-brief]');
    if (active && brief) brief.textContent = stepBrief(active, actionMap.get(active.action));
  }

  function saveDraft() {
    if (!draft.name.trim()) {
      notify('Give the flow a name before saving.', 'danger');
      shell.querySelector('[data-flow-name]')?.focus();
      return;
    }
    const saved = saveFlow(data, draft);
    draft.version = saved.version;
    draft.updatedAt = saved.updatedAt;
    editorDrafts.set(draft.id, { draft, undo, redo });
    previousProject = draft;
    if (commit()) notify(`Saved ${draft.name} · v${draft.version}.`, 'success');
    refreshDirty();
  }

  function textControl(value, apply, { type = 'text', placeholder, min, max, step, onRefresh, multiline = false } = {}) {
    const control = node(multiline ? 'textarea' : 'input', { type: multiline ? undefined : type, rows: multiline ? 3 : undefined, value: value ?? '', placeholder, min, max, step });
    control.addEventListener('focus', () => { editingControl = null; });
    control.addEventListener('input', () => {
      if (editingControl !== control) { snapshot(); editingControl = control; }
      apply(type === 'number' && control.value !== '' ? control.valueAsNumber : control.value);
      refreshDirty();
    });
    control.addEventListener('change', () => onRefresh?.());
    return control;
  }

  function fieldControl(spec, value, setter, refresh = false) {
    if (spec.type === 'formulaFilters') return formulaFilters(value, setter);
    if (spec.type === 'selectionRules') return selectionRules(spec, value, setter);
    if (spec.type === 'workflowRows') return workflowField(spec, value, setter, { node, btn, field, textControl, mutate, fieldControl });
    if (spec.type === 'checkbox' || spec.type === 'boolean') {
      return node('input', { type: 'checkbox', class: 'forge-checkbox', checked: Boolean(value), onchange: event => mutate(() => setter(event.target.checked)) });
    }
    if (spec.type === 'select' || spec.type === 'multiselect') {
      const options = (spec.options || []).map(optionPair);
      const multiple = spec.type === 'multiselect';
      const current = new Set((multiple ? Array.isArray(value) ? value : [] : [value]).map(String));
      if (!multiple && value != null && !options.some(([key]) => String(key) === String(value))) options.unshift([value, value || 'Select…']);
      return node('select', { multiple, onchange: event => mutate(() => {
        const getValue = option => options.find(([key]) => String(key) === option.value)?.[0] ?? option.value;
        setter(multiple ? Array.from(event.target.selectedOptions, getValue) : getValue(event.target));
      }) }, options.map(([key, label]) => node('option', { value: String(key), selected: current.has(String(key)) }, label)));
    }
    const type = ['number', 'date', 'color', 'time'].includes(spec.type) ? spec.type : 'text';
    return textControl(valueText(value), setter, {
      type, placeholder: spec.placeholder, min: spec.min, max: spec.max, step: spec.step,
      multiline: ['textarea', 'json', 'expression'].includes(spec.type), onRefresh: refresh ? renderConfiguration : undefined
    });
  }

  function formulaFilters(value, setter) {
    const predicates = [
      ['cell-populated', 'Cell contains text or numbers'], ['cell-text', 'Cell contains text'], ['cell-number', 'Cell contains a number'],
      ['cell-blank', 'Cell is blank'], ['cell-not-blank', 'Cell has data'], ['cell-contains', 'Cell contains text matching'], ['cell-equals', 'Cell equals'],
      ['cell-greater', 'Cell is greater than'], ['cell-less', 'Cell is less than'], ['row-blank', 'Row is blank'], ['row-populated', 'Row has data'],
      ['column-blank', 'Column is blank'], ['column-populated', 'Column has data']
    ];
    const withinOptions = [['target', 'Inside the selected scope'], ['sheet', 'Across the used worksheet'], ['data', 'Below the header row']];
    const valueKinds = ['cell-contains', 'cell-equals', 'cell-greater', 'cell-less'];
    let filters = Array.isArray(value) ? clone(value) : [];
    const container = node('fieldset', { class: 'formula-filter-list' });
    const update = (index, filter, { repaint = false } = {}) => {
      filters[index] = filter;
      if (repaint) mutate(() => setter(clone(filters)));
      else setter(clone(filters));
    };
    container.append(node('legend', {}, 'Target filters'));
    filters.forEach((rule, index) => {
      const kind = typeof rule === 'string' ? rule : rule?.kind || '';
      const opts = predicates.some(([key]) => key === kind) ? predicates : [[kind, kind], ...predicates];
      const test = node('select', { 'aria-label': `Filter ${index + 1}`, onchange: event => {
        const newKind = event.target.value;
        const next = { kind: newKind };
        if (/^(row|column)-/.test(newKind)) next.within = rule?.within || 'target';
        if (valueKinds.includes(newKind)) next.value = rule?.value ?? '';
        update(index, next, { repaint: true });
      } }, opts.map(([key, label]) => node('option', { value: key, selected: key === kind }, label)));
      const region = /^(row|column)-/.test(kind) ? field('Check for data', node('select', { onchange: event => {
        update(index, { kind, within: event.target.value }, { repaint: true });
      } }, withinOptions.map(([key, label]) => node('option', { value: key, selected: key === (rule?.within || 'target') }, label)))) : null;
      const compare = valueKinds.includes(kind) ? field('Compare with', textControl(rule?.value, next => update(index, { kind, value: next }))) : null;
      container.append(node('div', { class: 'formula-filter' }, node('div', { class: 'formula-filter-top' }, test,
        btn('×', () => mutate(() => { filters = filters.filter((_, position) => position !== index); setter(clone(filters)); }), { title: 'Remove filter', 'aria-label': `Remove filter ${index + 1}` })), region, compare));
    });
    if (!filters.length) container.append(node('small', { class: 'muted' }, 'Add a test for the cell itself, its row, or its column.'));
    container.append(btn('Add filter', () => mutate(() => setter([...filters, { kind: 'cell-populated' }])), { tone: 'subtle' }));
    return container;
  }

  function selectionRules(spec, value, setter) {
    const sources = [
      ['cell', 'This cell'], ['column', 'Another column on the same row'],
      ['relative', 'A nearby cell'], ['fixed', 'A fixed cell'],
    ];
    const operators = [
      ['is-blank', 'is blank'], ['is-filled', 'has a value'], ['is-number', 'contains a number'],
      ['is-text', 'contains text'], ['is-true', 'is TRUE'], ['is-false', 'is FALSE'],
      ['equals', 'equals'], ['not-equals', 'does not equal'], ['contains', 'contains'],
      ['starts-with', 'starts with'], ['ends-with', 'ends with'],
      ['greater-than', 'is greater than'], ['at-least', 'is at least'], ['less-than', 'is less than'],
      ['at-most', 'is at most'], ['between', 'is between'],
    ];
    const needsValue = new Set(operators.slice(6).map(([key]) => key));
    const exclusion = spec.key === 'excludeRules';
    let rules = Array.isArray(value) ? clone(value) : [];
    const group = node('fieldset', { class: `selection-rules${exclusion ? ' selection-exclusions' : ''}` },
      node('legend', {}, spec.label));
    if (spec.help) group.append(node('small', { class: 'muted' }, spec.help));
    const select = (choices, current, change) => node('select', { onchange: event => change(event.target.value) },
      choices.map(([key, label]) => node('option', { value: key, selected: key === current }, label)));
    rules.forEach((stored, index) => {
      const rule = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
      const source = sources.some(([key]) => key === rule.source) ? rule.source : 'cell';
      const operator = operators.some(([key]) => key === rule.operator) ? rule.operator : 'is-filled';
      const change = (patch, repaint = false) => {
        const update = () => {
          const previous = rules[index];
          rules[index] = { ...(previous && typeof previous === 'object' ? previous : {}), source, operator, ...patch };
          setter(clone(rules));
        };
        if (repaint) mutate(update);
        else update();
      };
      const remove = btn('Remove', () => mutate(() => {
        rules = rules.filter((_, position) => position !== index);
        setter(clone(rules));
      }), { tone: 'danger subtle', 'aria-label': `Remove ${exclusion ? 'exclusion' : 'include rule'} ${index + 1}` });
      const fields = [field('Check', select(sources, source, next => change({ source: next }, true)))];
      if (source === 'column') fields.push(field('Column header or letter', textControl(rule.column, column => change({ column }), { placeholder: 'Status or #D' }), 'Use a header name or an Excel letter prefixed with #.'));
      if (source === 'relative') fields.push(node('div', { class: 'selection-rule-pair' },
        field('Row offset', textControl(rule.rowOffset ?? 0, rowOffset => change({ rowOffset }), { type: 'number', step: 1 }), 'Negative moves up.'),
        field('Column offset', textControl(rule.columnOffset ?? 0, columnOffset => change({ columnOffset }), { type: 'number', step: 1 }), 'Negative moves left.')));
      if (source === 'fixed') fields.push(field('Cell address', textControl(rule.address, address => change({ address }), { placeholder: 'D1' })));
      fields.push(field('Condition', select(operators, operator, next => change({ operator: next }, true))));
      if (operator === 'between') fields.push(node('div', { class: 'selection-rule-pair' },
        field('Minimum', textControl(rule.value, value => change({ value }))),
        field('Maximum', textControl(rule.secondValue, secondValue => change({ secondValue })))));
      else if (needsValue.has(operator)) fields.push(field('Compare with', textControl(rule.value, value => change({ value }))));
      group.append(node('div', { class: 'selection-rule' },
        node('div', { class: 'selection-rule-heading' }, node('strong', {}, `Rule ${index + 1}`), remove), fields));
    });
    group.append(btn(exclusion ? 'Add exclusion' : 'Add include rule', () => mutate(() => {
      setter([...rules, { source: 'cell', operator: exclusion ? 'is-blank' : 'is-filled' }]);
    }), { tone: 'subtle' }));
    return group;
  }

  function rangeChoices(earlierSteps, action, spec) {
    if (spec.key !== 'searchRange' && spec.key !== 'range') return [];
    return priorSelections(earlierSteps).map(({ name, filtered }) => {
      const bounds = filtered && !action?.acceptsRangeUnion;
      return [savedRangeReference(name, bounds), bounds ? `${name} outer rectangle (includes skipped cells)` : name];
    });
  }

  function saveImport(copy) {
    data.flows = [clone(copy), ...data.flows];
    const ok = commit();
    openEditor(copy);
    if (ok) notify(`Added ${copy.name} to the Flow Library.`, 'success');
  }

  function readFlowFile(callback, asNew = false) {
    filePicker(async file => {
      try {
        if (file.size > 10 * 1024 * 1024) throw new Error('Choose a flow JSON file smaller than 10 MB.');
        callback(normalizeFlow(JSON.parse(await file.text()), { importFlow: asNew }));
      } catch (error) { notify(error.message, 'danger'); }
    });
  }

  function importFlow() {
    readFlowFile(copy => {
      const result = reports(copy);
      saveImport(copy);
      if (result.errors.length || result.warnings.length) notify(`Imported ${copy.name}. Review ${result.errors.length} errors and ${result.warnings.length} warnings in Validation.`, 'danger');
    }, true);
  }

  function reports(flow = draft) {
    try {
      const { errors = [], warnings = [] } = validateFlow?.(flow) || {};
      const unavailable = savedDataProvider ? [] : (flow?.steps || [])
        .filter(step => step.enabled !== false && (step.action === 'storage.lookup' ||
          step.action === 'match-bring-columns' && step.params?.setupMode === 'guided' && step.params?.statsType === 'saved'))
        .map(step => ({ stepId: step.id, message: 'Open Excel Forge from CoachingTools Data Management to run this saved-data action.' }));
      const pathWarnings = reviewPathReferences(flow?.steps || [], key => actionMap.get(key));
      return { errors: [...errors, ...unavailable], warnings: [...warnings, ...pathWarnings] };
    } catch (error) { return { errors: [{ message: error.message }], warnings: [] }; }
  }

  function launch(flow, configuration = {}) {
    if (runnerOpen) return;
    const { mode = 'run', throughStepId, stepIds } = configuration;
    const report = reports(flow);
    if (report.errors.length && mode !== 'test') {
      notify(`Open the flow in the editor and resolve ${report.errors.length} validation ${report.errors.length === 1 ? 'error' : 'errors'}.`, 'danger');
      return;
    }
    if (!flow.steps.some(step => step.enabled !== false)) { notify('Add an enabled step to run this flow.', 'danger'); return; }
    runnerOpen = true;
    const origin = document.activeElement;
    const body = node('div', { class: 'modal-inner' });
    overlay.hidden = false;
    overlay.replaceChildren(body);
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', mode === 'test' ? 'Test flow' : 'Run flow');
    shell.inert = true;
    const visibleFlow = clone(flow);
    visibleFlow.settings = { ...data.settings, ...visibleFlow.settings };
    const exit = () => {
      overlay.hidden = true;
      overlay.replaceChildren();
      shell.inert = false;
      runnerOpen = false;
      if (page === 'editor') renderEditor();
      if (origin?.isConnected) origin.focus();
    };
    try {
      mountRunner(body, {
        flow: visibleFlow, createRun, mode, throughStepId, stepIds,
        breakpoints: mode === 'test' ? flow.steps.filter(step => step.breakpoint).map(step => step.id) : [],
        onExit: exit,
        onResult: result => {
          const { inspector, variables, steps } = result;
          results.delete(flow.id);
          results.set(flow.id, { inspector, variables, steps });
          if (results.size > 5) results.delete(results.keys().next().value);
          inspectorTab = 'data';
          if (data.settings.keepHistory) {
            data.history = [recordRun(result, flow, mode), ...data.history].slice(0, data.settings.historyLimit);
            commit();
          }
        },
      });
      body.querySelector('button, input, [tabindex]')?.focus();
    } catch (error) { exit(); notify(error.message, 'danger'); }
  }

  function populateActionShelf(container) {
    container.replaceChildren();
    const query = shelfQuery.trim().toLowerCase();
    let count = 0;
    for (const [group, items] of [...actionGroups].sort(([a], [b]) => a.localeCompare(b))) {
      if (activeCategory && group !== activeCategory) continue;
      const matching = items.filter(action => matchesAction(action, query));
      if (!matching.length) continue;
      count += matching.length;
      container.append(node('section', { class: 'action-group' }, node('h3', {}, group), matching.map(action =>
        node('button', {
          type: 'button', class: 'action-item', title: action.description || action.label, draggable: true, onclick: () => addStep(action),
          ondragstart: event => {
            event.dataTransfer.setData(actionDrag, action.id);
            event.dataTransfer.effectAllowed = 'copy';
          },
        }, compactLabel(action), node('span', {}, action.label), node('span', { class: 'add-indicator', 'aria-hidden': 'true' }, '+')))));
    }
    if (!count) container.append(empty('No matching actions', 'Try another action name or category.'));
  }

  function matchesAction(action, query) {
    return [action.label, action.description, action.id, action.category, ...(action.aliases || [])]
      .join(' ').toLowerCase().includes(query.toLowerCase().trim());
  }

  function pickStep(index, groups = []) {
    showEditorDialog('Add Step', 'step-picker-dialog', (content, close) => {
      const choices = node('div', { class: 'step-picker-list' });
      const search = node('input', { type: 'search', placeholder: 'Search steps', 'aria-label': 'Search steps', autofocus: true,
        oninput: () => populate(search.value) });
      const add = action => btn(action.label, () => { close(); addStep(action, index, groups); }, { tone: 'subtle', title: action.description });
      function populate(query) {
        const matches = shelfActions.filter(action => matchesAction(action, query));
        choices.replaceChildren(...matches.map(add));
        if (!matches.length) choices.append(node('p', { class: 'muted' }, 'No steps match that search.'));
      }
      const common = quickSteps.map(key => actionMap.get(key)).filter(Boolean);
      content.append(search, node('div', { class: 'step-picker-common' }, node('h3', {}, 'Common steps'), common.map(add)), choices);
      populate('');
    });
  }

  function savedFlowShelf() {
    const flows = data.flows.slice().sort((a, b) => a.name.localeCompare(b.name));
    return node('details', { class: 'saved-flow-shelf' }, node('summary', {}, 'Saved flows to insert'),
      flows.length ? node('div', { class: 'saved-flow-drags' }, flows.map(flow => node('button', {
        type: 'button', class: 'action-item', draggable: true, onclick: () => {
          const { index, groups } = insertionAfterSelection();
          openFlowInsertion(index, groups, flow);
        },
        ondragstart: event => { event.dataTransfer.setData(flowDrag, flow.id); event.dataTransfer.effectAllowed = 'copy'; },
      }, node('span', {}, flow.name)))) : node('p', { class: 'muted' }, 'Save a flow to insert a copy into another flow.'));
  }

  function actionShelf() {
    const list = node('div', { class: 'action-scroll' });
    populateActionShelf(list);
    const search = node('input', { type: 'search', class: 'shelf-search', placeholder: 'Search steps', value: shelfQuery, 'aria-label': 'Search steps', oninput: event => {
      shelfQuery = event.target.value;
      populateActionShelf(list);
    } });
    const category = node('select', { 'aria-label': 'Action category', onchange: event => {
      activeCategory = event.target.value;
      populateActionShelf(list);
    } }, node('option', { value: '' }, 'All categories'), [...actionGroups.keys()].sort().map(group => node('option', { value: group, selected: group === activeCategory }, group)));
    return node('aside', { class: 'work-pane action-pane', 'aria-label': 'Step library' },
      node('div', { class: 'pane-heading' }, node('h2', {}, 'Step Library')), node('div', { class: 'shelf-controls' }, search, category), list, savedFlowShelf());
  }

  function insertionAfterSelection() {
    const last = draft.steps.findLastIndex(step => selected.has(step.id));
    return { index: last < 0 ? draft.steps.length : last + 1, groups: draft.steps[last]?.importGroups || [] };
  }

  function uniqueResultName(field, stem) {
    const names = new Set(draft.steps.flatMap(item => [item.params?.[field], item.params?.matchResult, item.params?.variable]).filter(Boolean));
    let name = stem;
    for (let count = 2; names.has(name); count++) name = `${stem}${count}`;
    return name;
  }

  function addStep(action, index, groups) {
    const placement = index == null ? insertionAfterSelection() : { index, groups };
    const location = placement.index;
    if (action.id === 'if') {
      layout = 'branch';
      return insertStepCopies(createDecisionSteps(id), location, placement.groups);
    }
    if (action.id === switchBuilder.id) return openSwitchBuilder(location, placement.groups);
    const earlier = draft.steps.slice(0, location);
    const prior = priorInputContext(stepsAvailableAt(earlier, location), key => actionMap.get(key));
    const step = {
      id: id(), action: action.id, enabled: true, title: '', description: '',
      section: draft.steps[location - 1]?.section || draft.steps[location]?.section || '',
      params: applyInitialInputs(clone(editorParams(action, action.newStepParams)), action, prior)
    };
    if (action.id === 'formula.apply') step.params.mode = data.settings.formulaMode;
    if (Object.hasOwn(step.params, 'safeCSV')) step.params.safeCSV = data.settings.safeCSV;
    if (action.id === 'match-bring-columns') step.params.matchResult = uniqueResultName('matchResult', 'matchResult');
    if (questionSteps.has(action.id)) step.params.variable = uniqueResultName('variable', step.params.variable || 'answer');
    insertStepCopies([step], location, placement.groups);
  }

  function openSwitchBuilder(location, groups) {
    const prior = draft.steps.slice(0, location);
    const sources = switchSources(branchValuesAt(prior, location));
    showEditorDialog('Switch on a Value', 'switch-dialog', (content, close) => {
      const cases = node('div', { class: 'switch-case-picker' });
      const fallback = node('input', { type: 'checkbox', class: 'forge-checkbox', checked: true });
      const issue = node('p', { class: 'notice danger', role: 'status', hidden: true });
      const source = node('select', { onchange: () => {
        chosen = sources.find(item => item.source === source.value);
        populate();
      } }, node('option', { value: '' }, 'Choose an earlier answer or result'),
      sources.map(item => node('option', { value: item.source, selected: sources.length === 1 },
        item.context ? `${item.label} (${item.context})` : item.label)));
      let chosen = sources.length === 1 ? sources[0] : undefined;
      let selected = [];
      let entered = '';
      function populate() {
        issue.hidden = true;
        entered = '';
        selected = switchCaseOptions(chosen);
        if (!chosen) {
          cases.replaceChildren(node('p', { class: 'muted' }, sources.length ? 'Choose a value to see its case options.' : 'Add a question or a step that provides a result before the switch. You can also add the switch now and choose its value later.'));
          return;
        }
        if (!selected.length) {
          const placeholder = { number: '0\n10\n25', date: '2026-01-01\n2026-02-01' }[chosen.type] || 'Retail\nReferral';
          cases.replaceChildren(field('Case values', node('textarea', { rows: 3, placeholder, oninput: event => { entered = event.target.value; } }), 'Enter one exact value per line.'));
          return;
        }
        const choices = [...selected];
        cases.replaceChildren(node('fieldset', { class: 'decision-checks' }, node('legend', {}, 'Add cases for'),
          choices.map(value => node('label', { class: 'check-inline' }, node('input', { type: 'checkbox', class: 'forge-checkbox', checked: true,
            onchange: event => { selected = event.target.checked ? choices.filter(item => item === value || selected.includes(item)) : selected.filter(item => item !== value); },
          }), typeof value === 'boolean' ? value ? 'Yes' : 'No' : value))));
      }
      content.append(field('Switch on', source), cases,
        node('label', { class: 'check-inline' }, fallback, 'Include a default case for other values'), issue,
        node('div', { class: 'button-row' }, btn('Cancel', close, { tone: 'subtle' }), btn('Add switch', () => {
          const values = switchCaseOptions(chosen).length ? selected : entered.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
          const normalized = values.map(value => normalizeSwitchCaseValue(chosen, value));
          if (normalized.some(value => value === undefined) || new Set(normalized).size !== values.length) {
            issue.textContent = 'Enter a different, valid value for each case.';
            issue.hidden = false;
            return;
          }
          close();
          layout = 'branch';
          insertStepCopies(createSwitchSteps(id, chosen, normalized, fallback.checked), location, groups);
        }, { tone: 'primary' })));
      populate();
    });
  }

  function insertStepCopies(steps, location, groups) {
    if (!steps.length) return;
    mutate(() => {
      for (const step of steps) if (groups?.length) step.importGroups = clone(groups);
      for (const group of steps[0].importGroups || []) closedImports.delete(group.id);
      draft.steps.splice(location, 0, ...steps);
      anchorStep = steps[0].id;
      selected = new Set([anchorStep]);
    });
    shell.querySelector('[data-active-step="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  function openFlowInsertion(index, groups = [], source) {
    showEditorDialog('Add an Existing Flow', 'flow-insert-dialog', (content, close) => {
      content.append(flowInsertEditor({ node, btn, field, filePicker }, {
        flows: data.flows, target: draft, index, source, parentGroups: groups, settings: data.settings, getAction: key => actionMap.get(key),
        onCancel: close, onInsert: steps => { close(); insertStepCopies(steps, index); },
      }));
    });
  }

  function handleDrop(event, index, groups = []) {
    event.preventDefault();
    const flow = data.flows.find(item => item.id === event.dataTransfer.getData(flowDrag));
    if (flow) return openFlowInsertion(index, groups, flow);
    const draggedAction = event.dataTransfer.getData(actionDrag);
    if (draggedAction && actionMap.has(draggedAction)) return addStep(actionMap.get(draggedAction), index, groups);
    const stepId = event.dataTransfer.getData(stepDrag);
    draggedStep = '';
    if (!stepId) return;
    const moving = selected.has(stepId) ? selected : new Set([stepId]);
    const moved = draft.steps.filter(step => moving.has(step.id));
    if (!moved.length) return;
    if (layout === 'branch' && moved.some(step => decisionMarker(step.action))) return;
    const target = draft.steps.slice(0, index).filter(step => !moving.has(step.id)).length;
    mutate(() => {
      draft.steps = draft.steps.filter(step => !moving.has(step.id));
      for (const step of moved) {
        if (groups.length) step.importGroups = clone(groups);
        else delete step.importGroups;
      }
      draft.steps.splice(target, 0, ...moved);
    });
  }

  function dropZone(index, groups = []) {
    const zone = node('div', {
      class: 'drop-zone',
      ondragover: event => {
        if (Array.from(event.dataTransfer.types).some(type => [actionDrag, stepDrag, flowDrag].includes(type))) {
          event.preventDefault();
          event.dataTransfer.dropEffect = draggedStep ? 'move' : 'copy';
          zone.classList.add('drop-active');
        }
      },
      ondragleave: () => zone.classList.remove('drop-active'),
      ondrop: event => { zone.classList.remove('drop-active'); handleDrop(event, index, groups); },
    }, btn('+ Add Step', () => pickStep(index, groups), { tone: 'subtle' }),
    btn('Add an Existing Flow', () => openFlowInsertion(index, groups), { tone: 'subtle' }));
    return zone;
  }

  function selectStep(step, event) {
    if (event.shiftKey && anchorStep) {
      const first = draft.steps.findIndex(item => item.id === anchorStep);
      const last = draft.steps.indexOf(step);
      selected = new Set(draft.steps.slice(Math.min(first, last), Math.max(first, last) + 1).map(item => item.id));
    } else if (event.ctrlKey || event.metaKey) {
      if (selected.has(step.id)) selected.delete(step.id);
      else selected.add(step.id);
      anchorStep = selected.has(step.id) ? step.id : [...selected].at(-1) || '';
    } else {
      selected = new Set([step.id]);
      anchorStep = step.id;
    }
    renderEditor();
    [...shell.querySelectorAll('[data-step-id]')].find(control => control.dataset.stepId === step.id)?.focus({ preventScroll: true });
  }

  function stepBrief(step, action) {
    const summary = actionSummary(step, action);
    return step.description ? `${summary}. ${step.description}` : summary;
  }

  function timelineCards() {
    const report = reports();
    const errors = new Set(report.errors.map(item => item.stepId));
    const warnings = new Set(report.warnings.map(item => item.stepId));
    const steps = draft.steps;
    const drawStep = (step, index) => {
      const action = actionMap.get(step.action);
      return node('button', {
        type: 'button', class: `step-card ${selected.has(step.id) ? 'selected' : ''} ${step.enabled === false ? 'step-disabled' : ''}`,
        dataset: { stepId: step.id, activeStep: step.id === anchorStep ? 'true' : 'false' }, draggable: true,
        'aria-pressed': String(selected.has(step.id)), onclick: event => selectStep(step, event),
        ondragstart: event => {
          draggedStep = step.id;
          event.dataTransfer.setData(stepDrag, step.id);
          event.dataTransfer.effectAllowed = 'move';
        },
        ondragend: () => { draggedStep = ''; },
        ondragover: event => { if (event.dataTransfer.types.length) event.preventDefault(); },
        ondrop: event => handleDrop(event, index, step.importGroups || []),
      }, node('span', { class: 'step-number' }, index + 1), compactLabel(action),
      node('span', { class: 'step-labels' }, node('strong', { dataset: { stepTitle: '' } }, step.title || action?.label || step.action), node('small', { dataset: { stepBrief: '' } }, stepBrief(step, action))),
      node('span', { class: 'step-flags' }, step.breakpoint && badge('Breakpoint', 'purple'), step.runWhen && badge('Conditional', 'teal'),
        errors.has(step.id) && badge('Fix', 'red'), !errors.has(step.id) && warnings.has(step.id) && badge('Review', 'gold'), step.enabled === false && badge('Disabled')));
    };
    const activateStep = stepId => {
      const step = steps.find(candidate => candidate.id === stepId);
      if (step) selectStep(step, {});
    };
    const renderSteps = (entries, { start, importGroups = [] }) => renderGroupedSteps(entries, start, importGroups);
    const content = layout === 'branch'
      ? renderBranchTimeline({ steps, drawStep, addStepSlot: dropZone, mutate, makeId: id, activateStep, renderSteps, activeStepId: anchorStep, closedPaths })
      : renderSteps(steps.map((step, index) => ({ step, index, endIndex: index, node: drawStep(step, index) })), { start: 0, end: steps.length });
    if (!steps.length) content.push(empty('Your flow is empty', 'Choose Add Step or drop in a saved flow.'));
    return content;
  }

  function renderGroupedSteps(entries, start, groups) {
    const output = [dropZone(start, groups)];
    let section = '';
    for (let offset = 0; offset < entries.length;) {
      const entry = entries[offset];
      const group = entry.step.importGroups?.[groups.length];
      if (group) {
        let end = offset + 1;
        while (entries[end]?.step.importGroups?.[groups.length]?.id === group.id) end++;
        const members = entries.slice(offset, end);
        const groupEnd = members.at(-1).endIndex;
        const details = node('details', { class: 'inserted-flow', open: !closedImports.has(group.id),
          ontoggle: event => {
            if (event.currentTarget.open) closedImports.delete(group.id);
            else closedImports.add(group.id);
          },
        }, node('summary', {}, group.name), node('div', { class: 'inserted-flow-steps' }, renderGroupedSteps(members, entry.index, [...groups, group])));
        output.push(details, dropZone(groupEnd + 1, groups));
        offset = end;
        section = '';
      } else {
        if ((entry.step.section || '') !== section) {
          section = entry.step.section || '';
          if (section) output.push(node('h3', { class: 'section-divider' }, section));
        }
        output.push(entry.node, dropZone(entry.endIndex + 1, groups));
        offset++;
      }
    }
    return output;
  }

  function putSteps(steps) {
    if (!steps.length) return;
    const identities = new Map(steps.map(step => [step.id, id()]));
    const copies = steps.map(step => {
      const copy = { ...clone(step), id: identities.get(step.id) };
      if (step.dependsOn) copy.dependsOn = step.dependsOn.map(dependency => identities.get(dependency) || dependency);
      return copy;
    });
    const { index: to } = insertionAfterSelection();
    mutate(() => {
      draft.steps.splice(to, 0, ...copies);
      selected = new Set(copies.map(step => step.id));
      anchorStep = copies.at(-1).id;
    });
  }

  function moveSteps(direction) {
    const steps = draft.steps;
    const indexes = [];
    steps.forEach((step, index) => { if (selected.has(step.id)) indexes.push(index); });
    if (!indexes.length || direction < 0 && indexes[0] === 0 || direction > 0 && indexes.at(-1) === steps.length - 1) return;
    mutate(() => {
      for (const index of direction < 0 ? indexes : indexes.reverse()) [steps[index], steps[index + direction]] = [steps[index + direction], steps[index]];
    });
  }

  function stepTools() {
    const picked = draft.steps.filter(step => selected.has(step.id));
    const enabled = picked.some(step => step.enabled !== false);
    const has = Boolean(picked.length);
    const canEdit = has && !(layout === 'branch' && picked.some(step => decisionMarker(step.action)));
    return node('div', { class: 'timeline-tools' }, node('div', { class: 'button-row compact' },
      btn('↑', () => moveSteps(-1), { title: 'Move selected steps up', 'aria-label': 'Move selected steps up', disabled: !canEdit }),
      btn('↓', () => moveSteps(1), { title: 'Move selected steps down', 'aria-label': 'Move selected steps down', disabled: !canEdit }),
      btn('Duplicate', () => putSteps(picked), { disabled: !canEdit }),
      btn('Copy', () => {
        clipboard = clone(picked);
        renderEditor();
        notify(`Copied ${picked.length} ${picked.length === 1 ? 'step' : 'steps'}.`, 'success');
      }, { disabled: !canEdit }), btn('Paste', () => putSteps(clipboard), { disabled: !clipboard.length }),
      btn(enabled ? 'Disable' : 'Enable', () => mutate(() => picked.forEach(step => { step.enabled = !enabled; })), { disabled: !canEdit }),
      btn('Delete', () => mutate(() => {
        draft.steps = draft.steps.filter(step => !selected.has(step.id));
        selected = new Set();
        anchorStep = '';
      }), { disabled: !canEdit, tone: 'danger subtle' })),
      node('details', { class: 'mini-menu' }, node('summary', {}, 'More'), node('div', { class: 'menu-panel' },
        btn('Select all steps', () => {
          selected = new Set(draft.steps.map(step => step.id));
          anchorStep = draft.steps.at(-1)?.id || '';
          renderEditor();
        }, { disabled: !draft.steps.length }),
        btn('Name selected section', () => {
          const label = window.prompt('Section name', picked[0]?.section || '');
          if (label !== null) mutate(() => picked.forEach(step => { step.section = label.trim(); }));
        }, { disabled: !has }),
        btn('Export selected steps', () => downloadJson({ ...newFlow(), name: `${draft.name} steps`, steps: picked }), { disabled: !has }),
        btn('Add an Existing Flow', () => {
          const { index, groups } = insertionAfterSelection();
          openFlowInsertion(index, groups);
        }))));
  }

  function timeline() {
    return node('section', { class: 'work-pane timeline-pane', 'aria-label': 'Flow timeline' },
      node('div', { class: 'pane-heading' }, node('div', { class: 'pane-title' }, node('h2', {}, 'Timeline'), badge(`${draft.steps.length} ${draft.steps.length === 1 ? 'step' : 'steps'}`)),
        node('div', { class: 'segmented', 'aria-label': 'Timeline view' }, ...[['branch', 'Paths'], ['timeline', 'All Steps']].map(([value, label]) => btn(label, () => { layout = value; renderEditor(); }, { 'aria-pressed': String(layout === value) })))),
      stepTools(), node('div', { class: `timeline-scroll ${layout === 'branch' ? 'branch-view' : ''}` }, timelineCards()),
      node('div', { class: 'timeline-footer muted' }, selected.size > 1 ? `${selected.size} steps selected` : 'Ctrl-click or Shift-click to select multiple steps'));
  }

  function formulaGuide(formulaInput, step, spec) {
    const examples = node('div', { class: 'formula-examples' });
    const search = node('input', { type: 'search', placeholder: 'Find a function', 'aria-label': 'Find a function' });
    const modes = node('select', { 'aria-label': 'Formula builder mode' }, node('option', { value: 'guided' }, 'Function library'), node('option', { value: 'expression' }, 'Expression builder'));
    const insert = (expression, replace = false) => {
      const base = formulaInput.value;
      const position = formulaInput.selectionStart ?? base.length;
      const end = formulaInput.selectionEnd ?? position;
      const value = replace || !base ? expression : base.slice(0, position) + expression + base.slice(end);
      mutate(() => { step.params[spec.key] = value; }, { repaint: false });
      formulaInput.value = value;
      formulaInput.focus();
      const caret = replace || !base ? value.length : position + expression.length;
      formulaInput.setSelectionRange?.(caret, caret);
    };
    const tokens = [['+', '+'], ['Subtract', '-'], ['Multiply', '*'], ['Divide', '/'], ['Power', '^'], ['( )', '()'], ['Row number', '{row}'], ['Cell address', '{cell}'], ['Existing value', '{value}']];
    function filter() {
      if (modes.value === 'expression') {
        search.hidden = true;
        examples.replaceChildren(node('div', { class: 'expression-buttons' }, tokens.map(([label, token]) => btn(label, () => insert(token)))));
        return;
      }
      search.hidden = false;
      const query = search.value.trim().toLowerCase();
      const list = formulaCatalog.filter(fn => `${fn.name} ${fn.description} ${fn.example}`.toLowerCase().includes(query)).slice(0, 20);
      examples.replaceChildren(...list.map(fn => node('button', { type: 'button', class: 'formula-example', onclick: () => insert(fn.example, true) },
        node('strong', {}, fn.name), node('code', {}, fn.example), node('small', {}, fn.description),
        fn.mode && node('small', { class: 'muted' }, fn.mode === 'excel' ? 'Calculated in Excel' : 'Local calculation available'))),
      ...(!list.length ? [node('p', { class: 'muted' }, 'No functions found.')] : []));
    }
    search.addEventListener('input', filter);
    modes.addEventListener('change', filter);
    filter();
    return node('details', { class: 'formula-guide' }, node('summary', {}, 'Formula builder'), modes, search, examples, helpButton('Formula help', 'formulas'));
  }

  function savedSelectionControl(selection, candidates, setSelection) {
    const names = candidates.map(({ name, book, sheet }) => [name, [name, [book, sheet].filter(Boolean).join(' / ')].filter(Boolean).join(' – ')]);
    if (selection && !names.some(([name]) => name === selection)) names.push([selection, selection]);
    if (!names.length) return node('p', { class: 'muted' }, 'Add a Find Cell Range step earlier in the flow to save a selection.');
    return field('Saved selection', fieldControl({ type: 'select', options: [['', 'Choose a selection'], ...names] }, selection || '', setSelection));
  }

  function inlineRangePicker(step, action, spec, params, earlierSteps, prior, refresh) {
    const picker = params.rangePicker || {};
    const mode = picker.mode || 'address';
    const candidates = priorSelections(earlierSteps);
    const formula = step.action === 'formula.apply';
    const change = (patch, repaint = false) => {
      const set = () => {
        step.params.rangePicker = { ...step.params.rangePicker, ...patch };
        if (formula && patch.mode && patch.mode !== 'address') step.params.scope = 'range';
      };
      if (repaint) mutate(set);
      else set();
    };
    const options = [['address', 'Enter an address'], ['find', 'Find cells when the flow runs'], ['saved', 'Use a saved selection']];
    if (action.supportsHeaderTarget) options.splice(1, 0, ['header', 'Choose a column by heading']);
    const panel = node('fieldset', { class: 'inline-range-picker' }, node('legend', {}, formula ? 'Formula selection' : 'Range selection'),
      field('How to select cells', fieldControl({ type: 'select', options }, mode, next => {
        change({ mode: next, ...(next === 'saved' && !picker.selection && candidates.length === 1 ? { selection: candidates[0].name } : {}) });
      })),
      node('div', { class: 'button-row' },
        btn(mode === 'header' ? 'Pick a heading from a sample' : 'Pick from a sample workbook',
          () => mode === 'header' ? openFormatHeadingPicker(step, params) : openSamplePicker(step, action), { tone: 'subtle' }),
        helpButton(mode === 'header' ? 'Formatting help' : 'Range help', mode === 'header' ? 'visual-formatting' : 'ranges')));
    const sameContext = (!prior.book || !params.book || prior.book === params.book) && (!prior.sheet || !params.sheet || prior.sheet === params.sheet);
    if (mode === 'address') {
      panel.append(field(spec.label, fieldControl(spec, params[spec.key], value => { step.params[spec.key] = value; }, refresh), spec.help));
      if (sameContext && (prior.selection || prior.range) && (!formula || params.scope === 'range')) {
        const previous = prior.selection || prior.range;
        if (previous !== params[spec.key]) panel.append(btn(`Use previous selection ${previous}`, () => {
          if (prior.selection) change({ mode: 'saved', selection: prior.selection }, true);
          else mutate(() => { step.params[spec.key] = prior.range; });
        }, { tone: 'subtle' }));
      }
    } else if (mode === 'saved') {
      panel.append(savedSelectionControl(picker.selection, candidates, selection => change({ selection })));
    } else if (mode === 'header') {
      panel.append(
        field('Column heading', textControl(picker.header, header => change({ header }), { placeholder: 'Completion %' }),
          'Forge finds this heading each time the flow runs.'),
        field('Row with the headings', textControl(picker.headerRow ?? 1, headerRow => change({ headerRow }), { type: 'number', min: 1, max: 1048576, step: 1 })),
        field('Include the heading cell', fieldControl({ type: 'checkbox' }, picker.includeHeader, includeHeader => change({ includeHeader }))));
    } else {
      const finder = actionMap.get('find-cell-range');
      const settings = editorParams(finder, picker);
      const guide = node('details', { class: 'config-disclosure', dataset: { configDisclosure: 'inline-range-advanced' } },
        node('summary', {}, 'More range settings'));
      const criteria = node('details', { class: 'config-disclosure', dataset: { configDisclosure: 'inline-range-criteria' } },
        node('summary', {}, 'Include and exclude cells'));
      for (const nested of finder.fields) {
        if (['book', 'sheet', 'store'].includes(nested.key) || !allows(nested, settings)) continue;
        const group = nested.section === 'Select or skip individual cells' ? criteria : nested.advanced ? guide : panel;
        const drivesVisibility = finder.fields.some(field => field.showWhen?.key === nested.key);
        const control = fieldControl(nested, settings[nested.key], value => change({ [nested.key]: value }), drivesVisibility);
        group.append(nested.type === 'selectionRules' ? control : field(nested.label, control, nested.help));
      }
      panel.append(criteria, guide);
    }
    if (['find', 'saved'].includes(mode) && !action.acceptsRangeUnion) panel.append(node('small', { class: 'muted' }, 'This action needs one rectangle. If the selection has gaps, choose an included area during the run.'));
    return panel;
  }

  function showEditorDialog(title, className, fill) {
    const heading = node('h2', {}, title);
    heading.id = `editor-dialog-${id()}`;
    const content = node('div', { class: 'editor-dialog-content' });
    const dialog = node('dialog', { class: `revision-dialog editor-dialog ${className}`, 'aria-labelledby': heading.id },
      heading, content);
    fill(content, () => dialog.close());
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
  }

  function presetsFor(actionId) {
    return data.presets.filter(preset => !actionId || preset.action === actionId)
      .sort((first, second) => first.name.localeCompare(second.name));
  }

  function managePresets(step, { create = false } = {}) {
    const action = step && actionMap.get(step.action);
    showEditorDialog(action ? `${action.label} presets` : 'Action presets', 'preset-dialog', (content, close) => {
      const feedback = node('p', { class: 'notice danger', role: 'status', hidden: true });
      const message = text => { feedback.textContent = text; feedback.hidden = !text; };
      const list = node('div', { class: 'preset-list' });
      const write = (change, success) => {
        const before = clone(data.presets);
        try {
          change();
          if (!commit()) {
            data.presets = before;
            return message('The preset could not be saved.');
          }
          message('');
          notify(success, 'success');
          populate();
          if (page === 'editor') renderConfiguration();
        } catch (error) { message(error.message); }
      };
      function populate() {
        const presets = presetsFor(step?.action);
        list.replaceChildren(...presets.map(preset => {
          const input = node('input', { type: 'text', value: preset.name, maxLength: 100 });
          return node('section', { class: 'preset-list-item' }, field('Preset name', input),
            !step && node('small', { class: 'muted' }, actionMap.get(preset.action)?.label || preset.action),
            node('div', { class: 'button-row' },
              btn('Rename', () => write(() => saveActionPreset(data, preset.action, input.value, preset.params, preset.id), 'Preset renamed.')),
              step && btn('Update from step', () => write(() => saveActionPreset(data, preset.action, input.value, editorParams(action, step.params), preset.id), 'Preset updated.')),
              btn('Delete', () => {
                if (window.confirm(`Delete the “${preset.name}” preset?`)) write(() => {
                  data.presets = data.presets.filter(item => item.id !== preset.id);
                }, 'Preset deleted.');
              }, { tone: 'danger subtle' })));
        }));
        if (!presets.length) list.append(node('p', { class: 'muted' }, 'No presets have been saved' + (action ? ' for this action yet.' : '. Save one from a step’s configuration.')));
      }
      const name = node('input', { type: 'text', maxLength: 100, placeholder: 'Retail Weekly', autofocus: create });
      const form = step && node('form', { class: 'preset-create', onsubmit: event => {
        event.preventDefault();
        write(() => {
          saveActionPreset(data, step.action, name.value, editorParams(action, step.params));
          name.value = '';
        }, 'Preset saved.');
      } }, field('New preset name', name), node('button', { type: 'submit', class: 'btn primary' }, 'Save current settings'));
      if (form) content.append(form);
      content.append(feedback, list, btn('Done', close));
      populate();
    });
  }

  function presetControl(step, action) {
    const presets = presetsFor(step.action);
    const sheetStyle = step.action === 'sheet-style';
    const pickerLabel = sheetStyle ? 'Choose a sheet style' : 'Choose a preset';
    const control = node('select', { 'aria-label': pickerLabel },
      node('option', { value: '' }, pickerLabel), presets.map(item => node('option', { value: item.id }, item.name)));
    const keep = node('input', { type: 'checkbox', checked: true });
    const layoutOnly = node('input', { type: 'checkbox' });
    const hasLayout = step.action === 'export-report-package';
    const contextualKeys = ['book', 'sheet', 'sourceBook', 'sourceSheet'];
    if (sheetStyle) contextualKeys.push('range', 'rangePicker');
    const hasContext = contextualKeys.some(key => action.fields.some(spec => spec.key === key));
    return node('details', { class: 'config-disclosure preset-settings', dataset: { configDisclosure: 'presets' } },
      node('summary', {}, sheetStyle ? 'Saved sheet styles' : 'Action presets'),
      presets.length > 0 && node('div', { class: 'preset-choices' }, control,
        hasContext && node('label', { class: 'check-inline' }, keep,
          sheetStyle ? 'Keep this step’s Excel file, sheet, and range' : 'Keep this step’s workbook and worksheet'),
        hasLayout && node('label', { class: 'check-inline' }, layoutOnly, 'Apply layout only'),
        btn(sheetStyle ? 'Apply style' : 'Apply preset', () => {
          const preset = presets.find(item => item.id === control.value);
          if (!preset) return;
          mutate(() => {
            const current = editorParams(action, step.params);
            if (hasLayout && layoutOnly.checked) {
              const layoutKeys = ['layout', 'columns', 'formats', 'outputSheet', 'preserveStyles'];
              const layout = Object.fromEntries(layoutKeys.filter(key => Object.hasOwn(preset.params, key)).map(key => [key, preset.params[key]]));
              Object.assign(step.params, clone(layout));
              return;
            }
            const next = clone(preset.params);
            if (hasContext && keep.checked) for (const key of contextualKeys) {
              if (Object.hasOwn(current, key)) next[key] = current[key];
              else if (sheetStyle) delete next[key];
            }
            step.params = next;
          });
          notify(`Applied ${preset.name}.`, 'success');
        })),
      node('div', { class: 'button-row' }, btn(sheetStyle ? 'Save this sheet style' : 'Save as preset', () => managePresets(step, { create: true }), { tone: 'subtle' }),
        presets.length > 0 && btn('Manage presets', () => managePresets(step), { tone: 'subtle' }),
        helpButton('Preset help', 'presets')));
  }

  function openSamplePicker(step, action) {
    const flowId = draft.id;
    const findStep = step.action === 'find-cell-range';
    const params = editorParams(action, step.params);
    showEditorDialog('Pick a range from a sample', 'sample-dialog', (content, close) =>
      sampleRangeEditor({ node, btn, field }, {
        content, close, samples: snapshotSamples(results.get(flowId)?.inspector),
        previous: sampleBooks.get(flowId), remember: sample => {
          sampleBooks.delete(flowId);
          sampleBooks.set(flowId, sample);
          if (sampleBooks.size > 3) sampleBooks.delete(sampleBooks.keys().next().value);
        },
        bookDefault: params.book || 'Input', allowWording: findStep || Boolean(action.inlineRangeKey),
        apply: ({ mode, book, sheet, selection, wordingCell, wording }) => mutate(() => {
          Object.assign(step.params, { book, sheet });
          if (step.action === 'formula.apply') step.params.scope = 'range';
          if (findStep && mode === 'address') {
            Object.assign(step.params, {
              anchor: 'fixed-cell', cell: selection.address.split(':')[0], rowOffset: 0, columnOffset: 0,
              widthMode: 'fixed', width: selection.right - selection.left + 1,
              heightMode: 'fixed', height: selection.bottom - selection.top + 1,
            });
          } else if (mode === 'address') {
            step.params[action.inlineRangeKey] = selection.address;
            step.params.rangePicker = { ...step.params.rangePicker, mode: 'address' };
          } else {
            const found = sampleFindOptions(selection, wordingCell, wording, findStep ? null : params.rangePicker);
            if (findStep) Object.assign(step.params, found);
            else step.params.rangePicker = { ...found, mode: 'find' };
          }
        }),
      }));
  }

  function lookupSamples(flowId) {
    const files = lookupSampleBooks.get(flowId) || new Map();
    const cached = [...files].flatMap(([alias, sample]) => bookSamples(sample.book, alias, sample.name));
    return [...cached, ...snapshotSamples(results.get(flowId)?.inspector)];
  }

  function openLookupSample({ bookDefault, apply, allowWording = false }) {
    const flowId = draft.id;
    const alias = bookDefault || 'Input';
    const files = lookupSampleBooks.get(flowId) || new Map();
    let uploaded;
    showEditorDialog('Pick a Cell from a Sample', 'sample-dialog', (content, close) =>
      sampleRangeEditor({ node, btn, field }, {
        content, close, samples: lookupSamples(flowId),
        bookDefault: alias, singleCell: true, allowWording,
        remember: sample => { uploaded = sample; },
        apply: choice => {
          if (uploaded) {
            files.set(choice.book, uploaded);
            if (files.size > 5) files.delete(files.keys().next().value);
            lookupSampleBooks.set(flowId, files);
            if (lookupSampleBooks.size > 3) lookupSampleBooks.delete(lookupSampleBooks.keys().next().value);
          }
          apply(choice);
        },
      }));
  }

  function checkLookup(step) {
    const sampleFlow = clone(draft);
    Object.assign(sampleFlow.steps.find(item => item.id === step.id).params, { checkOnly: true });
    launch(sampleFlow, { mode: 'test', throughStepId: step.id });
  }

  function openFormatHeadingPicker(step, params) {
    openLookupSample({ bookDefault: params.book, allowWording: true, apply: choice => {
      if (!choice.wording) return notify('Select the cell containing the column heading.', 'danger');
      mutate(() => Object.assign(step.params, {
        book: choice.book, sheet: choice.sheet,
        rangePicker: { ...step.params.rangePicker, mode: 'header', header: choice.wording, headerRow: choice.wordingCell.row },
      }));
    } });
  }

  function labelForField(spec, action) {
    const labels = { book: 'Excel file', sheet: 'Sheet' };
    if (spec.key === 'variable' && questionSteps.has(action.id)) return 'Save the answer as';
    if (spec.key === 'alias' && action.id === 'request-file') return 'Name this file in the flow';
    return labels[spec.key] || spec.label;
  }

  function storageVariableControl(spec, value, change, earlierSteps, stepId) {
    const choices = new Set();
    for (const prior of earlierSteps) {
      if (prior.enabled === false) continue;
      const params = editorParams(actionMap.get(prior.action), prior.params);
      const name = params.variable;
      if (typeof name !== 'string' || !/^[A-Za-z_][\w.-]*$/.test(name)) continue;
      if (prior.action === 'storage.lookup') {
        if (['variable', 'both'].includes(params.outputMode)) {
          choices.add(`${name}.value`);
          choices.add(`${name}.keys`);
        }
      } else if (prior.action === 'enter-date-range') {
        choices.add(`${name}.start`);
        choices.add(`${name}.end`);
      } else {
        choices.add(name);
      }
    }
    const input = textControl(value, change, { placeholder: 'employeeName' });
    const listId = `storage-variable-${stepId}`;
    if (choices.size) input.setAttribute('list', listId);
    return [field(spec.label, input, spec.help), choices.size && node('datalist', { id: listId },
      [...choices].map(name => node('option', { value: name })))];
  }

  function configurationContent() {
    const step = draft.steps.find(item => item.id === anchorStep);
    if (!step) return empty('Select a step', 'Step settings appear here.');
    const action = actionMap.get(step.action);
    const topic = helpTopicFor(step.action);
    const settings = node('div', { class: 'config-fields' });
    const titleControl = textControl(step.title, value => {
      step.title = value;
      const title = shell.querySelector('[data-active-step="true"] [data-step-title]');
      if (title) title.textContent = value || action?.label || step.action;
    }, { placeholder: action?.label || step.action });
    const index = draft.steps.indexOf(step);
    const earlierSteps = stepsAvailableAt(draft.steps, index);
    const previous = priorInputContext(earlierSteps, key => actionMap.get(key));
    const dependencyOptions = earlierSteps.map((prior, index) => [prior.id, `${index + 1} · ${prior.title || actionMap.get(prior.action)?.label || prior.action}`]);
    const nameSetting = node('details', { class: 'config-disclosure', dataset: { configDisclosure: 'step-details' } }, node('summary', {}, 'Step details and controls'),
      field('Display name', titleControl), field('Step instructions', textControl(step.description, value => { step.description = value; }, { multiline: true })),
      field('Section', textControl(step.section, value => { step.section = value; }, { placeholder: 'e.g. Build the scorecard' })),
      field('Only run this step when', textControl(step.runWhen, value => { step.runWhen = value; }, { placeholder: "reportType = 'Retail'" }), 'Refer to an earlier answer or result. Leave blank to run in order.'),
      dependencyOptions.length && field('Required earlier steps', fieldControl({ type: 'multiselect', options: dependencyOptions }, step.dependsOn, value => { step.dependsOn = value; }), 'Ctrl-click to choose multiple dependencies.'),
      field('Pause after this step during testing', fieldControl({ type: 'checkbox' }, step.breakpoint, value => { step.breakpoint = value; })),
      !(layout === 'branch' && decisionMarker(step.action)) && field('Enabled', fieldControl({ type: 'checkbox' }, step.enabled !== false, value => { step.enabled = value; })));
    const params = editorParams(action, step.params);
    const branchEditor = renderBranchCondition({ steps: draft.steps, step, mutate });
    if (branchEditor) settings.append(branchEditor);
    if (['choose-option', 'confirm'].includes(step.action)) {
      settings.append(btn('Create a switch from the answers', () => {
        try {
          const question = { ...step, params: editorParams(action, step.params) };
          const answer = branchStepValues(question)[0];
          const values = switchCaseOptions(answer);
          if (!values.length) return notify('Add answer choices to the question before creating its switch.', 'danger');
          const cases = createSwitchSteps(id, answer, values);
          for (const path of cases) if (step.section) path.section = step.section;
          layout = 'branch';
          insertStepCopies(cases, index + 1, step.importGroups || []);
        } catch (error) { notify(error.message, 'danger'); }
      }, { tone: 'subtle', disabled: draft.steps[index + 1]?.action === 'if' }));
    }
    const sections = new Map();
    let advanced;
    if (step.action === 'find-cell-range') settings.append(btn('Pick from a sample workbook', () => openSamplePicker(step, action), { tone: 'subtle' }));
    function placement(spec) {
      if (spec.advanced) {
        if (!advanced) advanced = node('details', { class: 'config-disclosure config-advanced', dataset: { configDisclosure: 'advanced' } },
          node('summary', {}, step.action === 'find-cell-range' ? 'More range settings' : 'More settings'));
        return advanced;
      }
      if (!spec.section) return settings;
      if (!sections.has(spec.section)) {
        const section = node('section', { class: 'config-section' }, node('h4', {}, spec.section));
        if (spec.section === 'Destination') section.append(helpButton('Destination help', 'destinations'));
        sections.set(spec.section, section);
        settings.append(section);
      }
      return sections.get(spec.section);
    }
    for (const spec of action?.fields || []) {
      if ((branchEditor && spec.key === 'condition') || spec.type === 'range-picker' || !allows(spec, params)) continue;
      const affectsVisibility = action.fields.some(candidate => typeof candidate.showWhen === 'function' || candidate.showWhen?.key === spec.key || Object.hasOwn(candidate.showWhen || {}, spec.key));
      const change = value => {
        step.params[spec.key] = value;
        if (step.action === 'formula.apply' && spec.key === 'scope' && value !== 'range' && step.params.rangePicker?.mode) {
          step.params.rangePicker.mode = 'address';
        }
      };
      const isRangeName = step.action === 'find-cell-range' && spec.key === 'store';
      const group = placement(spec);
      if (step.action === 'storage.lookup') {
        const custom = savedDataFields.render(spec, params, (patch, { repaint = false, snapshot = repaint } = {}) => {
          const apply = () => Object.assign(step.params, patch);
          if (snapshot) mutate(apply, { repaint });
          else apply();
        }, () => {
          if (page === 'editor' && anchorStep === step.id && draft.steps.includes(step)) renderConfiguration();
        });
        if (custom) {
          group.append(custom);
          continue;
        }
        if (spec.key === 'keyVariable') {
          group.append(...storageVariableControl(spec, params[spec.key], change, earlierSteps, step.id).filter(Boolean));
          continue;
        }
      }
      if (action.inlineRangeKey === spec.key) {
        group.append(inlineRangePicker(step, action, spec, params, earlierSteps, previous, affectsVisibility));
        continue;
      }
      if (spec.type === 'destination-selection') {
        group.append(savedSelectionControl(params[spec.key], priorSelections(earlierSteps), value => mutate(() => change(value))));
        continue;
      }
      const control = fieldControl(spec, params[spec.key], change, affectsVisibility || isRangeName);
      if (spec.type === 'formulaFilters') {
        group.append(control);
        if (spec.help) group.append(node('small', { class: 'muted' }, spec.help));
      } else if (spec.type === 'selectionRules' || spec.type === 'workflowRows') {
        group.append(control);
      } else {
        const choices = rangeChoices(earlierSteps, action, spec, params);
        group.append(field(labelForField(spec, action), control, spec.help));
        if (choices.length) group.append(node('select', {
          class: 'range-reference-picker', 'aria-label': `Use a previous selection for ${spec.label}`, onchange: event => {
            const value = event.target.value;
            if (value) mutate(() => change(value));
          },
        }, node('option', { value: '' }, 'Use a previous selection…'),
        choices.map(([value, label]) => node('option', { value }, label))));
        if (['range', 'searchRange'].includes(spec.key) && previous.range && previous.range !== params[spec.key] &&
            (!previous.book || !params.book || previous.book === params.book) &&
            (!previous.sheet || !params.sheet || previous.sheet === params.sheet)) {
          group.append(btn(`Use previous range ${previous.range}`, () => mutate(() => change(previous.range)),
            { class: 'btn subtle context-suggestion' }));
        }
        const suggested = ['book', 'sheet', 'sourceData'].includes(spec.key) && previous[spec.key];
        if (suggested && suggested !== params[spec.key] && (spec.key === 'book' || !previous.book || !params.book || previous.book === params.book)) {
          const label = { sheet: 'worksheet', book: 'workbook', sourceData: 'dataset' }[spec.key];
          group.append(btn(`Use previous ${label} ${suggested}`, () =>
            mutate(() => change(suggested)), { tone: 'subtle', class: 'btn subtle context-suggestion' }));
        }
        if (isRangeName && params.store) group.append(node('small', { class: 'range-reference-hint muted' },
          'Choose ', node('code', {}, params.store), ' in a later step’s range field.'));
      }
      if (step.action === 'formula.apply' && spec.key === 'formula' && formulaCatalog.length) group.append(formulaGuide(control, step, spec));
    }
    if (step.action === 'match-bring-columns' && params.setupMode === 'guided') {
      settings.append(guidedLookupEditor(step, {
        node, btn, field, textControl, mutate, earlierSteps, samples: lookupSamples(draft.id),
        savedDataSource: savedDataProvider, pickSample: openLookupSample, checkMatches: () => checkLookup(step), refresh: renderConfiguration,
      }));
    }
    if (advanced) settings.append(advanced);
    const report = reports();
    const issues = [
      ...report.errors.filter(issue => issue.stepId === step.id).map(issue => ({ ...issue, tone: 'danger' })),
      ...report.warnings.filter(issue => issue.stepId === step.id).map(issue => ({ ...issue, tone: 'warning' }))
    ];
    return node('div', { class: 'config-scroll', dataset: { configStep: step.id } }, node('div', { class: 'config-summary' },
      node('div', { class: 'pane-title config-action-heading' }, compactLabel(action), node('h3', {}, step.title || action?.label || step.action),
        topic && helpButton('Help', topic, `Help for ${action?.label || step.action}`)),
      action?.description ? node('p', {}, action.description) : null,
      !action && node('p', { class: 'notice danger' }, 'This action is unavailable in this version. Disable or remove it before running the flow.')),
      ...issues.map(issue => node('p', { class: `notice ${issue.tone}` }, issue.message)),
      action?.fields?.length > 0 && branchEditor?.dataset.decisionType !== 'switch' && presetControl(step, action), nameSetting, settings);
  }

  function restoreConfigDetails(previous, current) {
    if (!previous || !current || previous.dataset.configStep !== current.dataset.configStep) return;
    const open = new Set([...previous.querySelectorAll('[data-config-disclosure][open]')].map(detail => detail.dataset.configDisclosure));
    for (const detail of current.querySelectorAll('[data-config-disclosure]')) {
      if (open.has(detail.dataset.configDisclosure)) detail.open = true;
    }
  }

  function renderConfiguration() {
    const config = shell.querySelector('[data-config-body]');
    if (!config) return;
    const previous = config.querySelector('.config-scroll');
    const scroll = previous?.scrollTop || 0;
    const content = configurationContent();
    restoreConfigDetails(previous, content);
    config.replaceChildren(content);
    content.scrollTop = scroll;
  }

  function workbookInspector(result) {
    const snapshots = result?.inspector?.snapshots || [];
    const flatten = state => (state?.books || []).flatMap(book => (book.sheets || []).map(sample => ({ ...sample, book: book.alias })));
    const frames = [result?.inspector, ...snapshots].map((state, index) => ({ label: index ? `After ${state.title}` : 'Final workbook state', samples: flatten(state) })).filter(frame => frame.samples.length);
    if (!frames.length) return empty('No workbook sample available', 'Run a test to inspect generated sheets and their data.');
    const frameSelect = node('select', { 'aria-label': 'Test snapshot' }, frames.map((frame, index) => node('option', { value: String(index) }, frame.label)));
    const select = node('select', { 'aria-label': 'Workbook sample' });
    const sampleResult = node('div');
    function populate() {
      const sample = frames[Number(frameSelect.value)].samples[Number(select.value)];
      const rows = (sample.rows || sample.preview).slice(0, 35);
      const rowValues = rows.map(row => Array.isArray(row) ? row : Object.values(row));
      const headers = sample.headers?.length ? sample.headers : Array.from({ length: Math.min(35, Math.max(0, ...rowValues.map(row => row.length))) }, (_, i) => `Column ${i + 1}`);
      sampleResult.replaceChildren(node('p', { class: 'muted' }, `Showing ${rowValues.length} sample ${rowValues.length === 1 ? 'row' : 'rows'}`), table(headers.slice(0, 35), rowValues.map(row => row.slice(0, 35)), value => truncate(valueText(value), 120)));
    }
    function selectFrame() {
      const frame = frames[Number(frameSelect.value)];
      select.replaceChildren(...frame.samples.map((sample, index) => node('option', { value: String(index) }, `${sample.book} / ${sample.sheet || sample.name || `Sample ${index + 1}`}`)));
      populate();
    }
    select.addEventListener('change', populate);
    frameSelect.addEventListener('change', selectFrame);
    selectFrame();
    return [node('div', { class: 'button-row' }, frames.length > 1 && frameSelect, select), sampleResult];
  }

  function selectionInspector(result) {
    const variables = result?.variables;
    if (!variables) return null;
    const names = new Set(draft.steps.filter(step => step.enabled !== false && step.action === 'find-cell-range')
      .map(step => String(step.params?.store ?? 'foundRange').trim()));
    const selections = [];
    for (const name of names) {
      const addresses = variables[name];
      const count = variables[`${name}Count`];
      const bounds = variables[`${name}Bounds`];
      const worksheet = variables[`${name}Sheet`];
      if (typeof addresses !== 'string' || !addresses || !Number.isInteger(count) || typeof bounds !== 'string') continue;
      const full = node('div', { class: 'selection-address-full', hidden: true });
      const copyAddresses = btn('Copy addresses', async () => {
        try {
          await navigator.clipboard.writeText(addresses);
          notify(`Copied ${name} addresses.`, 'success');
        } catch {
          let text = full.querySelector('textarea');
          if (!text) {
            text = node('textarea', { value: addresses, readOnly: true, rows: 3, 'aria-label': `${name} addresses` });
            full.append(text);
          }
          full.hidden = false;
          text.focus();
          text.select();
        }
      }, { tone: 'subtle' });
      const location = [worksheet, bounds !== addresses ? `Outer range ${bounds}` : null].filter(Boolean).join(' · ');
      selections.push(node('article', { class: 'selection-inspection-item' },
        node('div', { class: 'selection-inspection-heading' }, node('strong', {}, name),
          badge(`${count.toLocaleString()} ${count === 1 ? 'cell' : 'cells'}`, 'teal'), copyAddresses),
        location && node('small', { class: 'muted' }, location),
        node('code', {}, addresses.length <= 180 ? addresses : `${addresses.slice(0, 177)}…`), full));
    }
    return selections.length ? node('section', { class: 'selection-inspection' }, node('h3', {}, 'Saved selections'), selections) : null;
  }

  function showInspector() {
    const result = results.get(draft.id);
    const report = reports();
    const content = node('div', { class: 'inspector-content' });
    const stepName = stepId => {
      const index = draft.steps.findIndex(item => item.id === stepId);
      const step = draft.steps[index];
      return step ? `Step ${index + 1} · ${step.title || actionMap.get(step.action)?.label || step.action}` : 'Flow';
    };
    if (inspectorTab === 'validation') {
      const violations = [...report.errors.map(issue => ['Error', stepName(issue.stepId), issue.message]), ...report.warnings.map(issue => ['Review', stepName(issue.stepId), issue.message])];
      content.append(violations.length ? table(['Status', 'Step', 'Message'], violations) : empty('No validation issues found', 'Run a test with a sample workbook to check the data.'));
    } else if (inspectorTab === 'variables') {
      const variables = result?.variables && typeof result.variables === 'object' ? Object.entries(result.variables) : [];
      content.append(variables.length ? table(['Variable', 'Value'], variables, value => truncate(valueText(value), 160)) : empty('No variables to inspect', 'Run a test that creates or captures a variable.'));
    } else if (inspectorTab === 'log') {
      const steps = Array.isArray(result?.steps) ? result.steps : [];
      content.append(steps.length ? table(['Step', 'Status', 'Time', 'Details'], steps.map(step => [
        step.label || step.title || stepName(step.stepId || step.id), step.level || step.status,
        Number.isFinite(step.elapsed ?? step.elapsedMs) ? `${step.elapsed ?? step.elapsedMs} ms` : '—',
        step.message || step.details || step.error || '',
      ]), value => truncate(valueText(value), 200)) : empty('No step results yet', 'Run or test this flow to inspect action results.'));
    } else {
      const selectionSummary = selectionInspector(result);
      if (selectionSummary) content.append(selectionSummary);
      content.append(...[workbookInspector(result)].flat());
    }
    const issueCount = report.errors.length + report.warnings.length;
    const tabs = [['data', 'Workbook data'], ['variables', 'Variables'], ['log', 'Step results'], ['validation', `Validation${issueCount ? ` (${issueCount})` : ''}`]];
    return node('details', { class: 'forge-card data-inspector', open: Boolean(result) || inspectorTab === 'validation', dataset: { dataInspector: '' } },
      node('summary', {}, 'Data inspector'), node('div', { class: 'segmented inspector-tabs' }, tabs.map(([key, label]) => btn(label, () => {
        inspectorTab = key;
        shell.querySelector('[data-data-inspector]')?.replaceWith(showInspector());
        shell.querySelector('[data-data-inspector]').open = true;
      }, { 'aria-pressed': String(inspectorTab === key) }))), content);
  }

  function metadata() {
    return node('details', { class: 'forge-card flow-metadata' }, node('summary', {}, 'Flow details'), node('div', { class: 'form-grid' },
      field('Description', textControl(draft.description, value => { draft.description = value; }, { multiline: true, placeholder: 'Describe the report this flow produces.' })),
      field('Author', textControl(draft.author, value => { draft.author = value; })),
      field('Category', textControl(draft.category, value => { draft.category = value; })),
      field('Tags', textControl(draft.tags?.join(', '), value => { draft.tags = value.split(',').map(tag => tag.trim()).filter(Boolean); }, { placeholder: 'Weekly, KPI, Leadership' }))));
  }

  let shelfWidth = 252;
  let configWidth = 320;
  function grip(side, parent) {
    const isShelf = side === 'shelf';
    const title = isShelf ? 'Resize the action library' : 'Resize the configuration panel';
    const update = value => {
      const adjusted = Math.max(170, Math.min(Math.floor(parent.clientWidth * 0.34), value));
      if (isShelf) shelfWidth = adjusted;
      else configWidth = adjusted;
      parent.style.setProperty(`--${side}-width`, `${adjusted}px`);
    };
    const handle = node('div', { class: 'pane-grip', role: 'separator', tabIndex: 0, 'aria-label': title, 'aria-orientation': 'vertical',
      onpointerdown: event => {
        event.preventDefault();
        handle.setPointerCapture(event.pointerId);
        const start = event.clientX;
        const width = isShelf ? shelfWidth : configWidth;
        const move = e => update(width + (e.clientX - start) * (isShelf ? 1 : -1));
        const done = () => {
          handle.removeEventListener('pointermove', move);
          handle.removeEventListener('pointerup', done);
          handle.removeEventListener('pointercancel', done);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', done);
        handle.addEventListener('pointercancel', done);
      },
      onkeydown: event => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        update((isShelf ? shelfWidth : configWidth) + (event.key === 'ArrowRight' ? 16 : -16) * (isShelf ? 1 : -1));
      },
    });
    return handle;
  }

  function editorScreen() {
    const name = textControl(draft.name, value => { draft.name = value; }, { placeholder: 'Name your flow' });
    name.dataset.flowName = '';
    name.setAttribute('aria-label', 'Flow name');
    const test = node('details', { class: 'mini-menu' }, node('summary', { class: 'btn' }, 'Test options'), node('div', { class: 'menu-panel' },
      btn('Test entire flow', () => launch(draft, { mode: 'test' })),
      btn('Test through selected step', () => launch(draft, { mode: 'test', throughStepId: anchorStep }), { disabled: !anchorStep }),
      btn('Test selection with preceding steps', () => launch(draft, { mode: 'test', stepIds: [...selected] }), { disabled: !selected.size, title: 'Earlier steps run to prepare the selected steps’ inputs.' }),
      btn('Validate configuration', () => { inspectorTab = 'validation'; renderEditor(); shell.querySelector('[data-data-inspector]').scrollIntoView({ block: 'nearest' }); }),
      helpButton('Testing help', 'testing')));
    const workbench = node('div', { class: 'workbench' });
    workbench.style.setProperty('--shelf-width', `${shelfWidth}px`);
    workbench.style.setProperty('--config-width', `${configWidth}px`);
    workbench.append(actionShelf(), grip('shelf', workbench), timeline(), grip('config', workbench),
      node('aside', { class: 'work-pane config-pane', 'aria-label': 'Step configuration' },
        node('div', { class: 'pane-heading' }, node('h2', {}, 'Configuration')), node('div', { dataset: { configBody: '' }, class: 'config-body' }, configurationContent())));
    return node('div', { class: 'editor-screen' }, node('header', { class: 'page-heading editor-heading' },
      node('div', { class: 'flow-name' }, node('div', { class: 'pane-title' }, badge('Flow Editor', 'teal'), node('span', { class: 'muted', dataset: { dirty: '' } }, dirty() ? 'Unsaved changes' : `Saved · v${draft.version}`)), name),
      node('div', { class: 'button-row' }, btn('New', () => openEditor(newFlow())),
        btn('Undo', () => restore('undo'), { disabled: !undo.length, dataset: { undo: '' } }), btn('Redo', () => restore('redo'), { disabled: !redo.length, dataset: { redo: '' } }),
        test, btn('Export JSON', () => downloadJson(draft)), btn('Save flow', saveDraft, { tone: 'primary' }), btn('Run', () => launch(draft), { tone: 'green' }))),
    metadata(), workbench, showInspector());
  }

  function renderEditor() {
    if (page !== 'editor') return;
    const old = shell.querySelector('.editor-screen');
    const selectors = ['.timeline-scroll', '.action-scroll', '.config-scroll'];
    const scrolls = selectors.map(selector => old?.querySelector(selector)?.scrollTop || 0);
    const details = ['[data-data-inspector]', '.flow-metadata'];
    const expanded = details.map(selector => old?.querySelector(selector)?.open);
    const content = editorScreen();
    restoreConfigDetails(old?.querySelector('.config-scroll'), content.querySelector('.config-scroll'));
    if (old) old.replaceWith(content);
    else shell.querySelector('main').replaceChildren(content);
    selectors.forEach((selector, i) => {
      const element = content.querySelector(selector);
      if (element) element.scrollTop = scrolls[i];
    });
    details.forEach((selector, i) => {
      const element = content.querySelector(selector);
      if (element && expanded[i]) element.open = true;
    });
  }

  function projectCard(flow, kind) {
    const steps = flow.steps.filter(step => step.enabled !== false);
    const prompts = steps.filter(step => {
      const action = actionMap.get(step.action);
      return action?.interactive === true || /^(request|enter|choose|select|prompt|review|confirm)([.-]|$)/i.test(step.action) || ['inputs', 'interactive', 'interaction', 'interactions', 'prompts'].includes(String(action?.category || '').toLowerCase());
    });
    const primary = kind === 'run' ? btn('Start flow', () => launch(flow), { tone: 'primary' })
      : kind === 'template' ? btn('Use template', () => {
        const copied = normalizeFlow(flow, { importFlow: true });
        copied.version = 1;
        saveImport(copied);
      }, { tone: 'primary' }) : btn('Edit flow', () => openEditor(flow), { tone: 'primary' });
    const meta = `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}${kind === 'template' ? '' : ` · v${flow.version}`}`;
    const management = node('details', { class: 'mini-menu' }, node('summary', { class: 'btn' }, 'Manage'), node('div', { class: 'menu-panel' },
      btn('Run', () => launch(flow)), btn('Duplicate', () => saveImport(duplicateFlow(flow))), btn('Export JSON', () => downloadJson(flow)),
      btn('Version history', () => showRevisions(flow)), btn('Delete', () => {
        if (!window.confirm(`Delete “${flow.name}” and its saved versions?`)) return;
        data.flows = data.flows.filter(item => item.id !== flow.id);
        delete data.revisions[flow.id];
        editorDrafts.delete(flow.id);
        results.delete(flow.id);
        if (draft?.id === flow.id) draft = null;
        if (previousProject?.id === flow.id) previousProject = null;
        if (commit()) notify(`Deleted ${flow.name}.`, 'success');
        render();
      }, { tone: 'danger subtle' })));
    return node('article', { class: 'forge-card project-card' }, node('div', { class: 'project-card-top' },
      badge(flow.category || (kind === 'template' ? 'Template' : 'Flow'), 'teal'), kind === 'library' && btn(flow.favorite ? '★' : '☆', () => {
        flow.favorite = !flow.favorite;
        commit();
        renderList();
      }, { tone: 'bare favorite', 'aria-label': flow.favorite ? 'Remove favorite' : 'Add favorite', 'aria-pressed': String(Boolean(flow.favorite)) })),
    node('h2', {}, flow.name), flow.description && node('p', {}, flow.description), node('div', { class: 'project-meta' }, node('span', {}, meta),
      prompts.length > 0 && node('span', {}, `${prompts.length} input ${prompts.length === 1 ? 'step' : 'steps'}`)),
    kind === 'run' && prompts.length > 0 && node('ul', { class: 'prompt-list' }, prompts.slice(0, 4).map(step => node('li', {}, step.title || step.params?.title || actionMap.get(step.action)?.label || step.action))),
    flow.tags?.length ? node('div', { class: 'tag-row' }, flow.tags.map(tag => badge(tag))) : null,
    node('div', { class: 'project-actions button-row' }, primary, kind === 'library' && management));
  }

  function showRevisions(flow) {
    const revisions = data.revisions[flow.id] || [];
    const dialog = node('dialog', { class: 'revision-dialog' }, node('h2', {}, `${flow.name} versions`),
      node('p', { class: 'muted' }, `Current version ${flow.version} · ${dayTime(flow.updatedAt)}`),
      revisions.length ? node('ul', { class: 'revision-list' }, revisions.map(revision => node('li', {}, node('span', {}, `Version ${revision.version} · ${dayTime(revision.updatedAt)}`),
        btn('Restore', () => {
          const restored = saveFlow(data, { ...clone(revision), version: flow.version + 1 });
          editorDrafts.delete(flow.id);
          if (draft?.id === flow.id) draft = null;
          commit();
          dialog.close();
          openEditor(restored);
          notify(`Restored version ${revision.version} as v${restored.version}.`, 'success');
        })))) : empty('No earlier versions', 'A previous version is saved when you save changes to this flow.'), btn('Close', () => dialog.close()));
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
  }

  function listData() { return page === 'templates' ? templates : data.flows; }

  function renderList() {
    const list = shell.querySelector('[data-project-list]');
    if (!list) return;
    const query = listQuery.trim().toLowerCase();
    const source = listData();
    const visible = source.filter(flow => {
      if (onlyFavorites && !flow.favorite || listCategory && flow.category !== listCategory) return false;
      return `${flow.name} ${flow.description} ${flow.author} ${flow.category} ${(flow.tags || []).join(' ')}`.toLowerCase().includes(query);
    });
    if (page === 'library') visible.sort((left, right) => Number(Boolean(right.favorite)) - Number(Boolean(left.favorite)) || String(right.updatedAt).localeCompare(String(left.updatedAt)));
    list.replaceChildren(...(visible.length ? visible.map(flow => projectCard(flow, page === 'templates' ? 'template' : page)) : [
      empty(source.length ? 'No flows match these filters' : 'No saved flows yet', source.length ? 'Try changing your search or category.' : 'Build a new flow, import a JSON file, or choose a template.',
        !source.length && btn('Browse templates', () => navigate('templates'), { tone: 'primary' }))
    ]));
  }

  function projectsScreen() {
    const descriptors = {
      run: ['Run Flow', 'Choose a saved flow and follow its prompts to generate your report.'],
      library: ['Flow Library', 'Find, share, and manage the flows you’ve saved.'],
      templates: ['Flow Templates', 'Start with a working flow and change the inputs or steps for your report.']
    };
    const [title, hint] = descriptors[page];
    const actions = page === 'library' ? [btn('Import JSON', importFlow), btn('New flow', () => openEditor(newFlow()), { tone: 'primary' })] : null;
    const categories = [...new Set(listData().map(item => item.category).filter(Boolean))].sort();
    return node('section', { class: 'standard-screen' }, pageHeading(title, hint, actions), node('div', { class: 'list-controls' },
      node('input', { type: 'search', value: listQuery, placeholder: `Search ${page === 'templates' ? 'templates' : 'flows'}`, 'aria-label': 'Search flows', oninput: event => { listQuery = event.target.value; renderList(); } }),
      node('select', { 'aria-label': 'Filter by category', onchange: event => { listCategory = event.target.value; renderList(); } }, node('option', { value: '' }, 'All categories'),
        categories.map(category => node('option', { value: category, selected: listCategory === category }, category))),
      page === 'library' && node('label', { class: 'check-inline' }, node('input', { type: 'checkbox', checked: onlyFavorites, onchange: event => { onlyFavorites = event.target.checked; renderList(); } }), 'Favorites only')),
    node('div', { class: 'project-grid', dataset: { projectList: '' } }));
  }

  function homeScreen() {
    const cards = [
      ['editor', 'Flow Editor', 'Build and test a reusable workflow', 'ƒ', 'purple'], ['run', 'Run Flow', 'Choose a workflow and follow its prompts', '▶', 'teal'],
      ['library', 'Flow Library', 'Find, organize, and share saved flows', '▤', 'blue'], ['templates', 'Templates', 'Start with a configurable workflow', '◇', 'gold'],
      ['history', 'History', 'Review run results and processing time', '↗', 'pink'], ['settings', 'Settings', 'Set theme, retention, and loop limits', '⚙', 'slate'],
    ];
    const hero = node('section', { class: 'home-hero' }, node('div', { class: 'hero-content' }, node('h1', {}, 'Excel Forge'),
      node('p', {}, 'Build reusable Excel workflows that request the right files, calculate results, and produce finished reports.'),
      node('div', { class: 'button-row' }, btn('Open Flow Editor', () => navigate('editor'), { tone: 'primary' }), btn('Run a saved flow', () => navigate('run'), { tone: 'on-dark' }))));
    if (art.hero) {
      const illustration = node('div', { class: 'hero-illustration', 'aria-hidden': 'true' });
      illustration.style.backgroundImage = `url("${art.hero}")`;
      hero.prepend(illustration);
    }
    const recent = data.flows.slice(0, 4);
    return node('div', { class: 'standard-screen home-screen' }, hero,
      node('div', { class: 'home-grid' }, cards.map(([key, title, copy, glyph, tone]) =>
        node('button', { type: 'button', class: `home-tile ${tone}`, onclick: () => navigate(key) }, node('span', { class: 'tile-icon', 'aria-hidden': 'true' }, glyph), node('strong', {}, title), node('span', {}, copy)))),
    recent.length ? node('section', { class: 'forge-card recent-flows' }, node('header', { class: 'pane-heading' }, node('h2', {}, 'Recent flows'), btn('See all flows', () => navigate('library'), { tone: 'bare' })),
      recent.map(flow => node('button', { type: 'button', class: 'recent-flow', onclick: () => openEditor(flow) },
        node('strong', {}, flow.name), node('span', {}, `${flow.steps.length} steps · v${flow.version}`), node('span', {}, dayTime(flow.updatedAt))))) : null);
  }

  function clearResults() {
    if (!window.confirm('Clear run history and workbook samples from this session?')) return;
    data.history = [];
    results.clear();
    sampleBooks.clear();
    if (commit()) notify('Run history and inspection data cleared.', 'success');
    render();
  }

  function historyScreen() {
    const history = data.history;
    return node('section', { class: 'standard-screen' }, pageHeading('Execution History', 'Run summaries show what completed, how long it took, and whether anything needs review.', btn('Clear history', clearResults, { disabled: !history.length && !results.size })),
      node('div', { class: 'forge-card history-card' }, history.length ? table(['Flow', 'Type', 'Status', 'When', 'Elapsed', 'Records', 'Warnings', 'Errors', 'Outputs'],
        history.map(item => [item.flowName, item.mode === 'test' ? 'Test' : 'Run', item.status, dayTime(item.at), `${(item.elapsed / 1000).toFixed(2)} s`, item.processed.toLocaleString(), item.warningCount, item.errorCount, item.outputCount])) :
        empty('No saved runs', 'Run a saved flow to see its result here.', btn('Run Flow', () => navigate('run'), { tone: 'primary' }))));
  }

  function settingsScreen() {
    const set = (key, value) => {
      data.settings[key] = value;
      if (commit()) notify('Settings saved.', 'success');
      render();
    };
    const card = (title, content) => node('section', { class: 'forge-card side-card' }, node('h2', {}, title), content);
    return node('section', { class: 'standard-screen settings-screen' }, pageHeading('Settings', 'Preferences for this copy of Excel Forge.'), node('div', { class: 'settings-layout' },
      card('Appearance', field('Color theme', node('select', { onchange: event => set('theme', event.target.value) },
        ...[['light', 'Light'], ['dark', 'Dark'], ['system', 'Match system']].map(([value, label]) => node('option', { value, selected: data.settings.theme === value }, label))))),
      card('Action presets', node('div', { class: 'button-row' }, btn('Manage action presets', () => managePresets()),
        helpButton('Preset help', 'presets'))),
      card('Run history', node('div', { class: 'settings-fields' }, node('p', { class: 'muted' }, 'Only run summaries are stored in history. Sample rows and variable values stay in the current session.'),
        node('label', { class: 'check-inline' }, node('input', { type: 'checkbox', checked: data.settings.keepHistory, onchange: event => set('keepHistory', event.target.checked) }), 'Keep execution summaries'),
        field('Maximum saved runs', node('input', { type: 'number', min: 1, max: 250, value: data.settings.historyLimit, onchange: event => {
          const limit = Math.max(1, Math.min(250, Number(event.target.value) || 30));
          data.history = data.history.slice(0, limit);
          set('historyLimit', limit);
        } })), btn('Clear history and run inspection data', clearResults, { tone: 'danger subtle' }))),
      card('Execution', node('div', { class: 'settings-fields' },
        field('Maximum iterations per loop', node('input', { type: 'number', min: 1, max: 10000, value: data.settings.maxIterations, onchange: event =>
          set('maxIterations', Math.max(1, Math.min(10000, Number(event.target.value) || 1000))) }), 'A flow stops when a single loop exceeds this limit.'),
        field('Maximum output size (MB)', node('input', { type: 'number', min: 1, max: 1000, value: data.settings.maxOutputMB, onchange: event =>
          set('maxOutputMB', Math.max(1, Math.min(1000, Number(event.target.value) || 250))) }), 'Total size of the files one run can generate.'),
        field('Default for new formula steps', node('select', { onchange: event => set('formulaMode', event.target.value) },
          [['excel', 'Write Excel formulas'], ['values', 'Write calculated values'], ['cached', 'Write formulas with cached results']].map(([value, label]) => node('option', { value, selected: data.settings.formulaMode === value }, label)))),
        node('label', { class: 'check-inline' }, node('input', { type: 'checkbox', checked: data.settings.safeCSV, onchange: event => set('safeCSV', event.target.checked) }), 'Protect text in new CSV and TSV export steps')))));
  }

  function helpScreen() {
    const topic = helpTopics.find(item => item.id === helpTopic) || helpTopics[0];
    const back = pages.find(([key]) => key === helpReturn?.page)?.[1];
    const navigation = node('nav', { class: 'forge-card help-topics', 'aria-label': 'Help topics' },
      helpTopics.map(item => btn(item.title, () => openHelp(item.id), {
        'aria-current': item.id === topic.id ? 'page' : null,
        tone: 'subtle',
      })));
    return node('section', { class: 'standard-screen help-screen' },
      pageHeading('Help', undefined, back && btn(`Back to ${back}`, () => navigate(helpReturn.page))),
      node('div', { class: 'help-layout' }, navigation,
        node('article', { class: 'forge-card help-article' },
          node('h2', { tabIndex: -1, dataset: { helpHeading: '' } }, topic.title),
          topic.intro && node('p', { class: 'help-intro' }, topic.intro),
          topic.sections.map(section => node('section', { class: 'help-section' },
            node('h3', {}, section.title),
            (section.paragraphs || []).map(paragraph => node('p', {}, paragraph)),
            section.steps?.length > 0 && node('ol', {}, section.steps.map(step => node('li', {}, step))),
            (section.examples || []).map(example => node('div', { class: 'help-example' },
              node('strong', {}, example.caption), node('pre', {}, example.value))))))));
  }

  function render() {
    document.documentElement.dataset.theme = data.settings.theme;
    const nav = node('header', { class: 'app-nav' },
      node('button', { type: 'button', class: 'brand', onclick: () => navigate('home'), 'aria-label': 'Excel Forge overview' }, node('span', { class: 'brand-mark', 'aria-hidden': 'true' }, '▧'), node('strong', {}, 'Excel Forge')),
      node('nav', { 'aria-label': 'Main' }, pages.map(([key, label]) => node('button', { type: 'button', class: key === page ? 'active' : '', 'aria-current': key === page ? 'page' : null, onclick: () => navigate(key) }, label))));
    const main = node('main', { id: 'forge-main', tabIndex: -1 });
    shell.replaceChildren(nav, main);
    if (page === 'home') main.append(homeScreen());
    else if (page === 'editor') renderEditor();
    else if (page === 'history') main.append(historyScreen());
    else if (page === 'settings') main.append(settingsScreen());
    else if (page === 'help') main.append(helpScreen());
    else { main.append(projectsScreen()); renderList(); }
  }

  document.addEventListener('keydown', event => {
    if (page !== 'editor' || runnerOpen || !draft || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === 's') { event.preventDefault(); saveDraft(); return; }
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName) || event.target?.isContentEditable) return;
    if (key === 'z') { event.preventDefault(); restore(event.shiftKey ? 'redo' : 'undo'); }
    else if (key === 'y') { event.preventDefault(); restore('redo'); }
  });
  window.addEventListener('beforeunload', event => {
    if (runnerOpen || (draft?.steps.length && dirty()) || [...editorDrafts.values()].some(item => item.draft.steps.length && dirty(item.draft))) event.preventDefault();
  });
  render();
}
