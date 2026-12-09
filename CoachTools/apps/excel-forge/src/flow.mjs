export const SCHEMA_VERSION = 1;

const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
const variablePattern = /^[A-Za-z_][\w.-]{0,119}$/;

export function variableKey(value) {
  const name = String(value ?? '').trim();
  if (!variablePattern.test(name) || name.split('.').some(part => forbidden.has(part))) {
    throw new Error(`“${name}” is not a valid variable name. Use letters, numbers, underscores, periods or hyphens.`);
  }
  return name;
}

function readVariable(variables, key) {
  variableKey(key);
  if (Object.hasOwn(variables, key)) return variables[key];
  let value = variables;
  for (const part of key.split('.')) {
    if (value === null || typeof value !== 'object' || !Object.hasOwn(value, part)) {
      throw new Error(`Variable “${key}” is unavailable. Set it in an earlier step.`);
    }
    value = value[part];
  }
  return value;
}

export function interpolate(value, variables) {
  if (typeof value === 'string') {
    const entire = value.match(/^\{\{\s*([\w.-]+)\s*\}\}$/);
    if (entire) return readVariable(variables, entire[1]);
    return value.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_match, name) => {
      const item = readVariable(variables, name);
      if (Array.isArray(item)) return item.join(',');
      if (item && typeof item === 'object') throw new Error(`Use a field of variable “${name}”, such as {{${name}.start}}.`);
      return String(item ?? '');
    });
  }
  if (Array.isArray(value)) return value.map(item => interpolate(item, variables));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, interpolate(item, variables)]));
  return value;
}

function tokensFor(expression) {
  const source = String(expression ?? '').trim();
  if (source.length > 2000) throw new Error('A workflow condition may contain up to 2,000 characters.');
  const pattern = /\s*(?:((?:\{\{\s*[\w.-]+\s*\}\})|(?:[A-Za-z_][\w.-]*))|(-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(>=|<=|<>|!=|==|&&|\|\||[()=<>!]))/igy;
  const tokens = [];
  let index = 0;
  while (index < source.length) {
    const match = pattern.exec(source);
    if (!match) throw new Error(`Invalid condition near “${source.slice(index, index + 30)}”.`);
    index = pattern.lastIndex;
    const [, word, number, quoted, operator] = match;
    if (word) {
      const keyword = word.toUpperCase();
      if (['AND', 'OR', 'NOT', 'CONTAINS'].includes(keyword)) tokens.push([keyword]);
      else if (keyword === 'TRUE' || keyword === 'FALSE') tokens.push(['literal', keyword === 'TRUE']);
      else if (keyword === 'EMPTY' || keyword === 'NULL') tokens.push(['literal', null]);
      else tokens.push(['variable', variableKey(word.replace(/^\{\{\s*|\s*\}\}$/g, ''))]);
    } else if (number) tokens.push(['literal', Number(number)]);
    else if (quoted) tokens.push(['literal', quoted.slice(1, -1).replace(/\\(.)/g, '$1')]);
    else tokens.push([({ '&&': 'AND', '||': 'OR', '!': 'NOT' })[operator] || operator]);
  }
  return tokens;
}

export function compileCondition(expression) {
  const tokens = tokensFor(expression);
  if (!tokens.length) throw new Error('Enter a workflow condition.');
  let index = 0;
  const accept = type => tokens[index]?.[0] === type ? tokens[index++] : undefined;
  const comparisons = {
    '=': (left, right) => left === right, '==': (left, right) => left === right,
    '!=': (left, right) => left !== right, '<>': (left, right) => left !== right,
    '>': (left, right) => left != null && right != null && left > right,
    '<': (left, right) => left != null && right != null && left < right,
    '>=': (left, right) => left != null && right != null && left >= right,
    '<=': (left, right) => left != null && right != null && left <= right,
    CONTAINS: (left, right) => Array.isArray(left) ? left.includes(right) : String(left ?? '').includes(String(right ?? '')),
  };
  function atom(depth) {
    if (depth > 45) throw new Error('The condition contains too many nested expressions.');
    if (accept('(')) {
      const inner = combine('OR', depth + 1);
      if (!accept(')')) throw new Error('Close the parentheses in your workflow condition.');
      return inner;
    }
    const token = accept('literal') || accept('variable');
    if (!token) throw new Error('Expected a variable, quoted text, number or Boolean in the workflow condition.');
    return token[0] === 'literal' ? () => token[1] : vars => readVariable(vars, token[1]);
  }
  function compare(depth) {
    if (depth > 45) throw new Error('The condition contains too many nested expressions.');
    if (accept('NOT')) {
      const inner = compare(depth + 1);
      return vars => !inner(vars);
    }
    const left = atom(depth);
    const compareValues = Object.hasOwn(comparisons, tokens[index]?.[0]) ? comparisons[tokens[index++][0]] : null;
    if (!compareValues) return left;
    const right = atom(depth);
    return vars => compareValues(left(vars), right(vars));
  }
  function combine(operator, depth) {
    const operand = operator === 'OR' ? () => combine('AND', depth) : () => compare(depth);
    const parts = [operand()];
    while (accept(operator)) parts.push(operand());
    return operator === 'OR' ? vars => parts.length === 1 ? parts[0](vars) : parts.some(part => part(vars)) : vars => parts.length === 1 ? parts[0](vars) : parts.every(part => part(vars));
  }
  const condition = combine('OR', 0);
  if (index < tokens.length) throw new Error('Unexpected expression at the end of the workflow condition.');
  return variables => Boolean(condition(variables));
}

export const controlActions = new Set(['if', 'else-if', 'else', 'end-if', 'repeat', 'end-repeat', 'for-each', 'end-for-each']);

export function indexControls(steps) {
  const links = new Map();
  const stack = [];
  const errors = [];
  const issue = (step, message) => errors.push({ stepId: step.id, message });
  steps.forEach((step, index) => {
    const id = step.action;
    if (step.enabled === false || !controlActions.has(id)) return;
    if (id === 'if' || id === 'repeat' || id === 'for-each') {
      stack.push({ id, head: index, branches: [index] });
      return;
    }
    const block = stack.at(-1);
    if (id === 'else-if' || id === 'else') {
      if (block?.id !== 'if' || block.hasElse) issue(step, 'Place this branch after an If or Else If in the same block.');
      else {
        block.branches.push(index);
        block.hasElse = id === 'else';
      }
      return;
    }
    if (!block || id !== `end-${block.id}`) {
      issue(step, 'This closing action does not match the current workflow block.');
      return;
    }
    stack.pop();
    block.branches.forEach((branch, position) => links.set(branch, { head: block.head, next: block.branches[position + 1] ?? index, end: index }));
    links.set(index, { head: block.head, end: index });
  });
  for (const block of stack) issue(steps[block.head], `Add the matching End ${block.id === 'for-each' ? 'For Each' : block.id} action.`);
  return { links, errors };
}

export function checkFlow(flow, registry, through = Infinity) {
  const errors = [];
  const warnings = [];
  const add = (stepId, message) => errors.push({ stepId, message });
  if (!flow || flow.schemaVersion !== SCHEMA_VERSION || !Array.isArray(flow.steps)) {
    add(null, 'Open a version 1 Excel Forge workflow.');
    return { errors, warnings };
  }
  if (!String(flow.name ?? '').trim()) add(null, 'Give the workflow a name.');
  if (flow.steps.length > 5000) add(null, 'A workflow may contain at most 5,000 steps.');
  if (!flow.steps.some(step => step?.enabled !== false && step?.action)) add(null, 'Add at least one enabled step.');
  const ids = new Set();
  for (const [index, step] of flow.steps.entries()) {
    if (typeof step?.id !== 'string' || !step.id || ids.has(step.id)) {
      add(step?.id ?? null, 'Every step needs a distinct ID.');
      continue;
    }
    ids.add(step.id);
    if (step.enabled === false || index > through) continue;
    const action = registry.get(step.action);
    if (!action) { add(step.id, `Action “${step.action}” is unavailable in this version.`); continue; }
    if (step.params != null && (typeof step.params !== 'object' || Array.isArray(step.params))) {
      add(step.id, 'Step configuration must be a set of named fields.');
      continue;
    }
    for (const field of action.fields || []) {
      const value = step.params?.[field.key] ?? field.default;
      if (field.required && (value == null || String(value).trim() === '')) add(step.id, `${field.label} is required.`);
    }
    try {
      if (step.runWhen) {
        if (controlActions.has(step.action)) throw new Error('Put the condition in the branch action itself.');
        compileCondition(step.runWhen);
      }
      if (step.action === 'if' || step.action === 'else-if') compileCondition(step.params?.condition);
      if (action.validate) for (const error of action.validate(step.params || {}) || []) add(step.id, error);
    } catch (error) { add(step.id, error.message); }
  }
  const indexes = new Map(flow.steps.map((step, index) => [step?.id, index]));
  for (const [index, step] of flow.steps.entries()) {
    if (index > through || step?.enabled === false || !Array.isArray(step?.dependsOn)) continue;
    for (const dependency of step.dependsOn) {
      const earlier = indexes.get(dependency);
      if (earlier == null || earlier >= index || flow.steps[earlier].enabled === false) {
        add(step.id, `Required step “${dependency}” must appear earlier in the timeline and be enabled.`);
      }
    }
  }
  if (flow.steps.every(step => step && typeof step === 'object')) errors.push(...indexControls(flow.steps).errors);
  if (!flow.steps.some(step => step?.enabled !== false && typeof step?.action === 'string' && (step.action.includes('export') || step.action === 'group-workbooks' || step.action === 'package-outputs'))) {
    warnings.push({ stepId: null, message: 'This workflow has no configured file output.' });
  }
  return { errors, warnings };
}
