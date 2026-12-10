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
    STARTSWITH: (left, right) => typeof left === 'string' && typeof right === 'string' && left.startsWith(right),
    ENDSWITH: (left, right) => typeof left === 'string' && typeof right === 'string' && left.endsWith(right),
    DOESNOTCONTAIN: (left, right) => typeof left === 'string' && left !== '' && typeof right === 'string' && !left.includes(right),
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
    const token = tokens[index];
    // New text operators are interpreted only between operands, so their names can still be variables.
    const key = token?.[0] === 'variable' ? token[1].toUpperCase() : token?.[0];
    const compareValues = Object.hasOwn(comparisons, key) ? comparisons[key] : null;
    if (!compareValues) return left;
    index++;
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

export const conditionOperators = {
  is: { label: 'is', syntax: '=' },
  isNot: { label: 'is not', syntax: '!=' },
  greater: { label: 'is greater than', syntax: '>' },
  atLeast: { label: 'is at least', syntax: '>=' },
  less: { label: 'is less than', syntax: '<' },
  atMost: { label: 'is at most', syntax: '<=' },
  after: { label: 'is after', syntax: '>' },
  before: { label: 'is before', syntax: '<' },
  contains: { label: 'contains', syntax: 'CONTAINS' },
  startsWith: { label: 'starts with', syntax: 'STARTSWITH' },
  endsWith: { label: 'ends with', syntax: 'ENDSWITH' },
  doesNotContain: { label: 'does not contain', syntax: 'DOESNOTCONTAIN' },
  between: { label: 'is between', input: 'range' },
  oneOf: { label: 'is one of', input: 'list' },
  notOneOf: { label: 'is outside this list', input: 'list' },
  blank: { label: 'is blank', unary: true },
  present: { label: 'has a value', unary: true },
};

const operatorsByType = {
  number: ['is', 'isNot', 'greater', 'atLeast', 'less', 'atMost', 'between', 'oneOf', 'notOneOf', 'blank', 'present'],
  date: ['is', 'isNot', 'after', 'before', 'between', 'blank', 'present'],
  boolean: ['is', 'isNot', 'blank', 'present'],
  choice: ['is', 'isNot', 'oneOf', 'notOneOf', 'blank', 'present'],
  list: ['contains'],
  record: ['blank', 'present'],
  text: ['is', 'isNot', 'contains', 'doesNotContain', 'startsWith', 'endsWith', 'oneOf', 'notOneOf', 'blank', 'present'],
};

export const operatorsForCondition = type => Object.hasOwn(operatorsByType, type) ? operatorsByType[type] : operatorsByType.text;

function conditionLiteral(value, type) {
  if (value == null || value === '') return '';
  if (type === 'number') {
    if (!String(value).trim() || !Number.isFinite(Number(value))) return '';
    return String(Number(value));
  }
  if (type === 'boolean') return typeof value === 'boolean' ? value ? 'TRUE' : 'FALSE' : '';
  return '"' + String(value).replace(/[\\"]/g, '\\$&') + '"';
}

function validDateLiteral(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

function validConditionOperand(value, type) {
  if (type === 'date') return validDateLiteral(value);
  if (type === 'number') return typeof value === 'number' || typeof value === 'string' && Boolean(value.trim());
  return typeof value === 'string' && Boolean(value.trim());
}

function rangeExpression(source, rule) {
  const { type, value, secondValue } = rule;
  if (![value, secondValue].every(bound => validConditionOperand(bound, type))) return '';
  const lower = conditionLiteral(value, type);
  const upper = conditionLiteral(secondValue, type);
  if (!lower || !upper || (type === 'number' ? Number(value) > Number(secondValue) : value > secondValue)) return '';
  return '(' + source + ' >= ' + lower + ' AND ' + source + ' <= ' + upper + ')';
}

function listExpression(source, rule) {
  if (!Array.isArray(rule.values) || !rule.values.length) return '';
  if (!rule.values.every(value => validConditionOperand(value, rule.type))) return '';
  const literals = rule.values.map(value => conditionLiteral(value, rule.type));
  if (literals.some(literal => !literal)) return '';
  const matches = [...new Set(literals)].map(literal => source + ' = ' + literal).join(' OR ');
  if (rule.operator === 'oneOf') return '(' + matches + ')';
  return '(' + source + ' != EMPTY AND ' + source + ' != "" AND NOT (' + matches + '))';
}

export function guidedConditionExpression(guidance) {
  if (!Array.isArray(guidance?.rules) || !guidance.rules.length) return '';
  const expressions = [];
  for (const rule of guidance.rules) {
    if (!rule?.source || !operatorsForCondition(rule.type).includes(rule.operator)) return '';
    let source;
    try { source = `{{${variableKey(rule.source)}}}`; }
    catch { return ''; }
    const operator = conditionOperators[rule.operator];
    if (operator.unary) {
      const check = ['text', 'date', 'choice'].includes(rule.type) ? `(${source} = EMPTY OR ${source} = "")` : `${source} = EMPTY`;
      expressions.push(rule.operator === 'blank' ? check : `NOT ${check}`);
      continue;
    }
    let expression;
    if (operator.input === 'range') expression = rangeExpression(source, rule);
    else if (operator.input === 'list') expression = listExpression(source, rule);
    else if (['startsWith', 'endsWith', 'doesNotContain'].includes(rule.operator) && !validConditionOperand(rule.value, rule.type)) return '';
    else {
      const literal = conditionLiteral(rule.value, rule.type);
      if (!literal) return '';
      expression = source + ' ' + operator.syntax + ' ' + literal;
    }
    if (!expression) return '';
    expressions.push(expression);
  }
  return expressions.join(guidance.mode === 'any' ? ' OR ' : ' AND ');
}

export function guidedConditionFor(params) {
  const guidance = params?.guidedCondition;
  if (!Array.isArray(guidance?.rules)) return null;
  return guidedConditionExpression(guidance) === (params.condition || '') ? guidance : null;
}

export function branchConditionSummary(params) {
  const guidance = guidedConditionFor(params);
  if (!guidance) return String(params?.condition || '').trim();
  if (!params.condition) return '';
  return guidance.rules.map(rule => {
    const operator = conditionOperators[rule.operator];
    const value = typeof rule.value === 'boolean' ? (rule.value ? 'Yes' : 'No') : String(rule.value ?? '');
    const values = operator.input === 'range' ? value + ' and ' + rule.secondValue
      : operator.input === 'list' ? rule.values.join(', ') : value;
    return (rule.label || rule.source) + ' ' + operator.label + (operator.unary ? '' : ' ' + values);
  }).join(guidance.mode === 'any' ? ' or ' : ' and ');
}

export function branchPathLabel(step, number) {
  return step.params?.pathLabel || step.title || (step.action === 'else' ? 'Otherwise' : `Path ${number}`);
}

export const controlActions = new Set(['if', 'else-if', 'else', 'end-if', 'repeat', 'end-repeat', 'for-each', 'end-for-each']);

function stepScopes(steps) {
  let scope = { opener: '', parent: null };
  const scopes = [];
  for (const step of steps) {
    const action = step?.enabled === false ? '' : step?.action;
    if (scope.opener === 'if' && ['else-if', 'else', 'end-if'].includes(action)) scope = scope.parent;
    else if (scope.opener && action === `end-${scope.opener}`) scope = scope.parent;
    scopes.push(scope);
    if (['if', 'else-if', 'else', 'repeat', 'for-each'].includes(action)) {
      scope = { opener: action === 'else-if' || action === 'else' ? 'if' : action, parent: scope };
    }
  }
  scopes.push(scope);
  return scopes;
}

export function stepsAvailableAt(steps, index, scopes = stepScopes(steps)) {
  const visibleScopes = new Set();
  for (let scope = scopes[index]; scope; scope = scope.parent) visibleScopes.add(scope);
  return steps.slice(0, index).filter((step, earlier) => step && step.enabled !== false && !step.runWhen && !controlActions.has(step.action) && visibleScopes.has(scopes[earlier]));
}

const answerTypes = {
  'choose-option': ['choice', 'Question'],
  'choose-options': ['list', 'Multiple-choice question'],
  confirm: ['boolean', 'Yes/No question'],
  'enter-text': ['text', 'Text question'],
  'enter-number': ['number', 'Number question'],
  'enter-date': ['date', 'Date question'],
  'enter-date-range': ['record', 'Date range question'],
  'select-columns': ['list', 'Selected columns'],
  'select-worksheet': ['text', 'Selected sheet'],
  'request-output-name': ['text', 'Output name'],
  'set-variable': ['text', 'Saved value'],
};

const matchResultLabels = {
  total: 'Names checked', matched: 'Names matched', unmatched: 'Names with no match',
  ambiguous: 'Names without a unique match', duplicates: 'Names with repeat matches', invalid: 'Names with unavailable calculations',
};

const countResultLabels = { 'count-cells': 'Cell count', 'count-if': 'Count matching one condition', 'count-ifs': 'Count matching conditions' };

export const branchQuestionOptions = step => [...new Set(String(step?.params?.options ?? '').split(/\r?\n/).map(value => value.trim()).filter(Boolean))];

export function branchStepValues(step) {
  const params = step?.params || {};
  if (Object.hasOwn(countResultLabels, step?.action) && typeof params.store === 'string' && params.store.trim()) {
    const source = params.store.trim();
    return [{ source, type: 'number', label: step.title || `${countResultLabels[step.action]} (${source})` }];
  }
  if (step?.action === 'match-bring-columns' && params.setupMode === 'guided') {
    const root = params.matchResult || 'matchResult';
    return Object.entries(matchResultLabels).map(([name, label]) => ({ source: `${root}.${name}`, type: 'number', label, context: step.title || root }));
  }
  if (!Object.hasOwn(answerTypes, step?.action)) return [];
  const [type, fallback] = answerTypes[step.action];
  const source = params.variable || 'answer';
  const label = params.title || step.title || fallback;
  if (step.action === 'enter-date-range' && !params.optional) {
    return ['start', 'end'].map(part => ({ source: `${source}.${part}`, type: 'date', label: `${label} (${part} date)` }));
  }
  const outputType = step.action === 'set-variable' && ['number', 'boolean', 'list'].includes(params.valueType) ? params.valueType : type;
  return [{ source, type: outputType, label, options: branchQuestionOptions(step) }];
}

export function branchValuesAt(steps, index, scopes) {
  const values = new Map();
  for (const step of stepsAvailableAt(steps, index, scopes)) {
    for (const value of branchStepValues(step)) values.set(value.source, value);
  }
  return [...values.values()];
}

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
    block.branches.forEach((branch, position) => links.set(branch, {
      head: block.head, next: block.branches[position + 1] ?? index, end: index,
      ordinal: position + 1, pathCount: block.branches.length,
    }));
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
  const scopes = stepScopes(flow.steps);
  const controls = flow.steps.every(step => step && typeof step === 'object') ? indexControls(flow.steps) : { links: new Map(), errors: [] };
  const switches = new Map();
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
      if (step.action === 'if' || step.action === 'else-if') {
        const setup = guidedConditionFor(step.params);
        const link = controls.links.get(index);
        if (flow.steps[link?.end]?.params?.decisionType === 'switch') {
          const rule = setup?.rules?.[0];
          if (setup?.rules?.length !== 1 || rule?.operator !== 'is' || !step.params.condition) {
            throw new Error('Choose the value to switch on and one exact match for this case.');
          }
          const seen = switches.get(link.head) || { source: rule.source, type: rule.type, conditions: new Set() };
          if (seen.source !== rule.source || seen.type !== rule.type) throw new Error('All cases in a switch must check the same answer or result.');
          if (seen.conditions.has(step.params.condition)) throw new Error('This value already has a case in the switch.');
          seen.conditions.add(step.params.condition);
          switches.set(link.head, seen);
        }
        if (setup && !step.params.condition) throw new Error('Choose what to check and complete each rule for this path.');
        compileCondition(step.params?.condition);
        if (setup) {
          const choices = new Map(branchValuesAt(flow.steps, index, scopes).map(value => [value.source, value]));
          for (const rule of setup.rules) {
            const choice = choices.get(rule.source);
            if (!choice || choice.type !== rule.type) throw new Error(`“${rule.label || rule.source}” is unavailable here. Choose an answer or result from an earlier step on this path.`);
            const operator = conditionOperators[rule.operator];
            if (choice.type === 'choice' && !operator.unary) {
              const values = operator.input === 'list' ? rule.values : [rule.value];
              const unavailable = values.find(value => !choice.options.includes(value));
              if (unavailable !== undefined) throw new Error('"' + unavailable + '" is unavailable as a choice for "' + choice.label + '". Select one of its current answers.');
            }
          }
        }
      }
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
  errors.push(...controls.errors);
  if (!flow.steps.some(step => step?.enabled !== false && typeof step?.action === 'string' && (step.action.includes('export') || step.action === 'group-workbooks' || step.action === 'package-outputs'))) {
    warnings.push({ stepId: null, message: 'This workflow has no configured file output.' });
  }
  return { errors, warnings };
}
