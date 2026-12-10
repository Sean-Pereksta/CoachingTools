import { clone, flowGroupLineage, id, normalizeFlow } from './editor-storage.mjs';
import { editorParams } from './editor-assists.mjs';
import { conditionOperators, indexControls, variableKey } from './flow.mjs';

const clean = value => typeof value === 'string' ? value.trim() : '';
const bookOutputs = new Set(['request-file', 'create-workbook', 'duplicate-workbook', 'rename-workbook', 'combine-workbooks']);
const bookLists = new Set(['request-files', 'request-folder']);
const bookFields = new Set(['book', 'sourceBook', 'destinationBook', 'outputBook', 'lookupBook', 'statsBook', 'keyBook', 'rightBook', 'destBook', 'masterBook']);
const dataInputs = new Set(['sourceData', 'rightData']);
const dataOutputs = ['outputData', 'auditData', 'teamOutputData', 'reviewData'];
const rangeSuffixes = ['Bounds', 'Count', 'Anchor', 'Start', 'End', 'Sheet', 'Book'];
const resourceId = (kind, name) => JSON.stringify([kind, kind === 'book' ? name.toLowerCase() : name]);
const issueId = (type, kind, name) => `${type}:${resourceId(kind, name)}`;

function outputs(action, params) {
  const result = [];
  const add = (kind, field, suffixes = [], paths = [], prefix = false, fallback = '') => {
    const name = clean(params[field]) || fallback;
    if (name && !name.includes('{{')) result.push({ kind, field, name, suffixes, paths, prefix });
  };
  if (bookOutputs.has(action)) add('book', 'alias');
  if (bookLists.has(action)) {
    add('variable', 'alias');
    add('book', 'alias', [], [], true);
  }
  if (action === 'group-workbooks') add('book', 'aliasPrefix', [], [], true);
  if (action === 'storage.lookup') {
    if (['variable', 'both'].includes(params.outputMode)) add('variable', 'variable', [], ['value', 'first', 'count', 'keys', 'matchedKeys', 'rows']);
    if (params.outputMode === 'dataset') add('data', 'dataset');
  } else {
    const paths = action === 'enter-date-range' ? ['start', 'end'] : [];
    add('variable', 'variable', ['repeat', 'for-each'].includes(action) ? ['_index'] : [], paths);
  }
  if (action === 'find-cell-range') add('variable', 'store', rangeSuffixes);
  else if (action === 'find-position') add('variable', 'store', ['Row', 'Column', 'ColumnLetter']);
  else add('variable', 'store');
  add('variable', 'storeAs');
  if (action === 'match-bring-columns' && params.setupMode === 'guided') {
    add('variable', 'matchResult', [], ['total', 'matched', 'unmatched', 'ambiguous', 'duplicates', 'invalid'], false, 'matchResult');
  }
  const directLookup = action === 'match-bring-columns' && ['guided', 'columns'].includes(params.setupMode);
  if (!directLookup) {
    for (const field of dataOutputs) {
      if (field !== 'outputData' || !params.destinationMode || params.destinationMode === 'legacy') add('data', field);
    }
  }
  return result;
}

function exportedNames(output) {
  return ['', ...output.suffixes, ...output.paths.map(path => `.${path}`)].map(suffix => ({
    ...output, suffix, reference: output.name + suffix,
  }));
}

function declarations(steps, getAction) {
  const stepsById = new Map();
  const resources = new Map();
  for (const step of steps) {
    const params = editorParams(getAction(step.action), step.params);
    const provides = step.enabled === false ? [] : outputs(step.action, params).map(output => ({
      ...output,
      label: output.kind === 'variable' && clean(params.title) || output.name,
    }));
    stepsById.set(step.id, { params, provides });
    for (const output of provides) {
      for (const entry of exportedNames(output)) resources.set(resourceId(entry.kind, entry.reference), entry);
    }
  }
  return { stepsById, resources };
}

function referencesIn(steps, definitions, encounter) {
  let available = new Map();
  let previous = new Map();
  const stack = [];
  for (const step of steps) {
    if (step.enabled === false) {
      encounter?.(step, definitions.stepsById.get(step.id), { available, previous });
      continue;
    }
    if (['else', 'else-if'].includes(step.action) && stack.at(-1)?.action === 'if') {
      const frame = stack.at(-1);
      frame.paths.push({ available, previous });
      frame.otherwise = step.action === 'else';
      available = new Map(frame.available);
      previous = new Map(frame.previous);
    }
    const definition = definitions.stepsById.get(step.id);
    encounter?.(step, definition, { available, previous });
    if (['if', 'repeat', 'for-each'].includes(step.action)) {
      stack.push({ action: step.action, available: new Map(available), previous: new Map(previous), paths: [] });
    }
    if (step.action === 'end-if' && stack.at(-1)?.action === 'if') {
      const frame = stack.pop();
      frame.paths.push({ available, previous });
      if (!frame.otherwise) frame.paths.push(frame);
      const common = key => new Map([...frame.paths[0][key]].filter(([name]) => frame.paths.every(path => path[key].has(name))));
      available = common('available');
      previous = common('previous');
    }
    if (['end-repeat', 'end-for-each'].includes(step.action) && stack.at(-1)?.action === step.action.slice(4)) {
      const frame = stack.pop();
      available = frame.available;
      previous = frame.previous;
    }
    if (!step.runWhen) {
      if (step.action === 'rename-workbook' && clean(definition.params.book)) {
        available.delete(resourceId('book', clean(definition.params.book)));
      }
      for (const output of definition.provides) {
        for (const entry of exportedNames(output)) available.set(resourceId(entry.kind, entry.reference), entry);
      }
      previous.set(step.id, step);
    }
  }
  return { available, previous };
}

function resourceFor(resources, kind, name) {
  const exact = resources.get(resourceId(kind, name));
  if (exact) return exact;
  if (kind === 'variable') {
    for (let dot = name.lastIndexOf('.'); dot > 0; dot = name.lastIndexOf('.', dot - 1)) {
      const root = resources.get(resourceId(kind, name.slice(0, dot)));
      if (root) return { ...root, suffix: root.suffix + name.slice(dot) };
    }
  }
  if (kind === 'book') {
    const numbered = name.match(/^(.+?)([ -][1-9]\d*)$/);
    const entry = numbered && resources.get(resourceId(kind, numbered[1]));
    if (entry?.prefix) return { ...entry, suffix: numbered[2] };
  }
  return null;
}

const templateToken = /\{\{\s*([\w.-]+)\s*\}\}/g;
const expressionToken = /\{\{\s*([\w.-]+)\s*\}\}|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|([A-Za-z_][\w.-]*)|[()=<>!&|]+/gi;
const conditionLiterals = new Set(['TRUE', 'FALSE', 'EMPTY', 'NULL']);
const conditionWords = new Set(['AND', 'OR', 'NOT', 'CONTAINS']);
const textComparisons = new Set(Object.values(conditionOperators).map(item => item.syntax).filter(syntax => /^[A-Z]+$/.test(syntax || '')));
const legacyLookupFields = new Set(['sourceData', 'rightData', 'rightBook', 'outputBook']);

function condition(value, reference) {
  let afterOperand = false;
  return value.replace(expressionToken, (token, template, name) => {
    if (template) {
      afterOperand = true;
      return token.replace(template, () => reference('variable', template));
    }
    if (name) {
      const word = name.toUpperCase();
      if (conditionWords.has(word) || (afterOperand && textComparisons.has(word))) {
        afterOperand = false;
        return token;
      }
      afterOperand = true;
      return conditionLiterals.has(word) ? token : reference('variable', name);
    }
    afterOperand = token.endsWith(')') || /^["'\d.-]/.test(token);
    return token;
  });
}

function configuration(value, reference, step, path = []) {
  const key = path.at(-1);
  if (typeof value === 'string') {
    const literal = clean(value);
    const { setupMode, statsType } = step.params;
    const guidedLookup = step.action === 'match-bring-columns' && setupMode === 'guided';
    const columnLookup = step.action === 'match-bring-columns' && setupMode === 'columns';
    const directLookup = guidedLookup || columnLookup;
    if (path.length === 1 && step.action === 'match-bring-columns') {
      if (directLookup && legacyLookupFields.has(key)) return value;
      if ((!guidedLookup || statsType === 'saved') && key === 'statsBook' || !columnLookup && key === 'lookupBook') return value;
    }
    if (path[0] === 'guidedCondition' && key !== 'source') return value;
    if (key === 'condition' && path.length === 1 && ['if', 'else-if', 'stop-if'].includes(step.action)) return condition(value, reference);
    const listKind = key === 'matchReviewData' ? 'data' :
      (key === 'sources' && step.action === 'combine-workbooks' ||
      key === 'items' && step.action === 'for-each' && step.params.source === 'workbooks') ? 'book' : '';
    if (listKind && literal) {
      return value.split(',').map(item => {
        const entry = clean(item);
        if (!entry) return item;
        return entry.includes('{{') ? entry.replace(templateToken, (_token, name) => `{{${reference('variable', name)}}}`) :
          item.replace(entry, () => reference(listKind, entry));
      }).join(',');
    }
    if (literal.includes('{{')) {
      if (step.action === 'formula.apply' && key === 'formula') return value;
      return value.replace(templateToken, (_token, name) => `{{${reference('variable', name)}}}`);
    }
    if (!literal) return value;
    if (bookFields.has(key) && !(key === 'book' && path.length === 1 && (!directLookup && step.params.sourceData || (step.action === 'storage.lookup' && !['spill', 'both'].includes(step.params.outputMode))))) {
      if (key === 'rightBook' && path.length === 1 && step.params.rightData) return value;
      return reference('book', literal);
    }
    if (dataInputs.has(key)) return reference('data', literal);
    if ((key === 'keyVariable' && step.action === 'storage.lookup' && step.params.keyMode === 'variable') ||
      (key === 'selection' && path[0] === 'rangePicker' && step.params.rangePicker?.mode === 'saved') ||
      (key === 'destinationSelection' && step.params.destinationMode === 'saved') ||
      (key === 'source' && path[0] === 'guidedCondition')) {
      return reference('variable', literal);
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(item => configuration(item, reference, step, path));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([field, item]) => [field, configuration(item, reference, step, [...path, field])]));
  }
  return value;
}

function sameLineage(left, right) {
  return flowGroupLineage(left).filter((item, i, groups) => groups.slice(0, i + 1).every((group, j) => group.id === right?.[j]?.id));
}

export function inferFlowInsertionGroups(target, index) {
  return sameLineage(target.steps[index - 1]?.importGroups, target.steps[index]?.importGroups);
}

function safeName(entry, used, occupied) {
  let count = 2;
  let name;
  do {
    const suffix = entry.kind === 'variable' ? `_${count}` : ` (${count})`;
    name = entry.name.slice(0, 120 - suffix.length) + suffix;
    count++;
  } while (used.has(resourceId(entry.kind, name)) || occupied.has(resourceId(entry.kind, name)) ||
    entry.suffixes.some(suffix => used.has(resourceId(entry.kind, name + suffix)) || occupied.has(resourceId(entry.kind, name + suffix))));
  return name;
}

function isBookInput(step, params) {
  const directLookup = step.action === 'match-bring-columns' && ['guided', 'columns'].includes(params.setupMode);
  if (!Object.hasOwn(params, 'book') || !directLookup && params.sourceData ||
    step.action === 'storage.lookup' && !['spill', 'both'].includes(params.outputMode)) return false;
  return !['repeat', 'for-each'].includes(step.action) || ['worksheets', 'column'].includes(params.source);
}

function stepsOnCompatiblePaths(steps, insertion) {
  const { links } = indexControls(steps);
  const active = new Map();
  const paths = steps.map((step, index) => {
    const before = new Map(active);
    const link = links.get(index);
    if (!link) return before;
    if (['if', 'else-if', 'else'].includes(step.action)) active.set(link.head, index);
    if (step.action === 'end-if') active.delete(link.head);
    return before;
  });
  const target = paths[insertion] ?? active;
  return steps.filter((_, index) => ![...target].some(([decision, marker]) =>
    paths[index].has(decision) && paths[index].get(decision) !== marker));
}

export function reviewPathReferences(steps, getAction) {
  const defined = declarations(steps, getAction);
  const priorNames = new Map();
  const priorIds = new Set();
  const warnings = [];
  referencesIn(steps, defined, (step, { params, provides }, { available, previous }) => {
    if (step.enabled === false) return;
    const messages = new Set();
    const reference = (kind, name) => {
      if (resourceFor(priorNames, kind, name) && !resourceFor(available, kind, name)) {
        const kindLabel = { book: 'Excel file', variable: 'answer or result', data: 'set of rows' }[kind];
        messages.add(`The ${kindLabel} "${name}" may be unavailable on this path. Create it before the decision or on every path that reaches this step.`);
      }
      return name;
    };
    configuration(params, reference, { ...step, params });
    if (step.runWhen) condition(step.runWhen, reference);
    for (const dependency of step.dependsOn || []) {
      if (priorIds.has(dependency) && !previous.has(dependency)) {
        messages.add('A required earlier step may be skipped on this path. Move it before the decision or select a step on this path.');
      }
    }
    for (const message of messages) warnings.push({ stepId: step.id, message });
    for (const output of provides) {
      for (const entry of exportedNames(output)) priorNames.set(resourceId(entry.kind, entry.reference), entry);
    }
    priorIds.add(step.id);
  });
  return warnings;
}

export function prepareFlowInsertion(input, target, index, {
  bindings = {}, getAction = () => undefined, parentGroups = inferFlowInsertionGroups(target, index), settings = {},
} = {}) {
  const source = normalizeFlow(input);
  if (!source.steps.length) throw new Error('Choose a flow with at least one step.');
  if (!Number.isInteger(index) || index < 0 || index > target.steps.length) throw new Error('Choose a location in the report flow.');
  if (target.steps.length + source.steps.length > 5000) throw new Error('The larger flow can contain up to 5,000 steps.');
  const boundary = indexControls(source.steps).errors[0];
  if (boundary) throw new Error(`Finish the paths or repeat steps in “${source.name}” before adding it. ${boundary.message}`);
  const local = declarations(source.steps, getAction);
  const host = declarations(target.steps, getAction);
  const reachable = declarations(stepsOnCompatiblePaths(target.steps, index), getAction).resources;
  const prior = referencesIn(target.steps.slice(0, index), host);
  const generated = new Map();
  const issues = new Map();
  const errors = new Set();
  const defaults = { ...settings, ...source.settings };
  const hostDefaults = { ...settings, ...target.settings };

  for (const { provides } of local.stepsById.values()) {
    for (const output of provides) {
      const key = resourceId(output.kind, output.name);
      if (generated.has(key)) continue;
      const linkedBook = output.kind === 'variable' && output.field === 'alias' && provides.some(other => other.kind === 'book');
      const linkedVariable = output.kind === 'book' && output.field === 'alias' && provides.some(other => other.kind === 'variable');
      if (linkedVariable) {
        const alias = generated.get(resourceId('variable', output.name));
        if (alias) generated.set(key, { ...output, name: alias.name });
        continue;
      }
      const conflict = exportedNames(output).some(entry => resourceFor(reachable, entry.kind, entry.reference)) ||
        linkedBook && resourceFor(reachable, 'book', output.name);
      if (!conflict) continue;
      const keyForIssue = issueId('rename', output.kind, output.name);
      const occupied = new Map([...host.resources, ...[...generated.values()].flatMap(exportedNames)
        .map(entry => [resourceId(entry.kind, entry.reference), entry])]);
      if (linkedBook) {
        for (const entry of [...local.resources.values(), ...occupied.values()]) {
          if (entry.kind === 'book') occupied.set(resourceId('variable', entry.reference), entry);
        }
      }
      const suggested = safeName(output, local.resources, occupied);
      const rename = Object.hasOwn(bindings, keyForIssue) ? clean(bindings[keyForIssue]) : suggested;
      if (!rename) errors.add(`Enter a name to use in the copy for “${output.name}”.`);
      else if (output.kind === 'variable') {
        try { variableKey(rename); } catch (error) { errors.add(error.message); }
      }
      if (rename !== output.name && exportedNames({ ...output, name: rename }).some(entry =>
        resourceFor(occupied, entry.kind, entry.reference) || resourceFor(local.resources, entry.kind, entry.reference))) {
        errors.add(`“${rename}” is already used. Choose a different name for “${output.name}”.`);
      }
      generated.set(key, { ...output, name: rename || suggested });
      issues.set(keyForIssue, { id: keyForIssue, type: 'rename', kind: output.kind, name: output.name, suggested });
    }
  }
  const stepIds = new Map(source.steps.map(step => [step.id, id()]));
  const groupIds = new Map();
  const group = { id: id(), name: clean(source.name) || 'Imported flow' };
  const copies = new Map();
  referencesIn(source.steps, local, (step, { params, provides }, { available }) => {
    const reference = (kind, name) => {
      const internal = resourceFor(available, kind, name);
      if (internal) {
        const renamed = generated.get(resourceId(kind, internal.name));
        return renamed ? renamed.name + internal.suffix : name;
      }
      if (step.enabled === false) return name;
      const issue = issueId('connect', kind, name);
      if (!issues.has(issue)) {
        const choices = [...prior.available.values()].filter(entry => entry.kind === kind && !entry.prefix)
          .map(entry => ({ value: entry.reference, label: entry.label === entry.name ? entry.reference : entry.label + entry.suffix }));
        const hostEntry = resourceFor(prior.available, kind, name);
        const suggested = hostEntry ? name : '';
        if (suggested && !choices.some(choice => choice.value === suggested)) choices.unshift({ value: suggested, label: suggested });
        issues.set(issue, { id: issue, type: 'connect', kind, name, choices, suggested });
      }
      const connected = clean(bindings[issue]);
      if (kind === 'variable' && connected) {
        try { variableKey(connected); } catch (error) { errors.add(error.message); }
      }
      return connected || name;
    };
    const configured = configuration(params, reference, { ...step, params });
    if (isBookInput(step, params) && !clean(params.book)) {
      const localBooks = [...available.values()].filter(entry => entry.kind === 'book' && !entry.prefix);
      if (localBooks.length === 1) configured.book = reference('book', localBooks[0].reference);
      if (!localBooks.length && [...prior.available.values()].filter(entry => entry.kind === 'book').length > 1) {
        configured.book = reference('book', '');
      }
    }
    // Keep existing files portable by only storing values that changed or were already explicit.
    const next = Object.fromEntries(Object.entries(configured).filter(([key, value]) =>
      Object.hasOwn(step.params, key) || JSON.stringify(value) !== JSON.stringify(params[key])));
    for (const output of provides) {
      const renamed = generated.get(resourceId(output.kind, output.name));
      if (renamed) next[output.field] = renamed.name;
    }
    if (step.action === 'formula.apply' && !step.params.mode && defaults.formulaMode && defaults.formulaMode !== hostDefaults.formulaMode) next.mode = defaults.formulaMode;
    if (!Object.hasOwn(step.params, 'safeCSV') && defaults.safeCSV != null && defaults.safeCSV !== hostDefaults.safeCSV && Object.hasOwn(params, 'safeCSV')) next.safeCSV = defaults.safeCSV;
    const copy = { ...clone(step), id: stepIds.get(step.id), params: next };
    if (step.runWhen) copy.runWhen = condition(step.runWhen, reference);
    if (step.dependsOn) copy.dependsOn = step.dependsOn.map(dependency => {
      if (stepIds.has(dependency)) return stepIds.get(dependency);
      if (prior.previous.has(dependency)) return dependency;
      if (step.enabled === false) return dependency;
      const issue = issueId('connect', 'step', dependency);
      const choices = [...prior.previous.values()].map(earlier => ({
        value: earlier.id, label: clean(earlier.title) || getAction(earlier.action)?.label || earlier.action,
      }));
      issues.set(issue, { id: issue, type: 'connect', kind: 'step', name: dependency, choices });
      return clean(bindings[issue]) || dependency;
    });
    copies.set(step.id, copy);
  });

  const steps = source.steps.map(step => {
    const copy = copies.get(step.id);
    const nested = flowGroupLineage(step.importGroups).map(entry => {
      if (!groupIds.has(entry.id)) groupIds.set(entry.id, id());
      return { ...entry, id: groupIds.get(entry.id) };
    });
    copy.importGroups = [...flowGroupLineage(parentGroups), group, ...nested];
    return copy;
  });
  return { steps, issues: [...issues.values()], errors: [...errors] };
}
