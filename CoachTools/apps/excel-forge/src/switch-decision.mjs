import { guidedConditionExpression } from './flow.mjs';

const switchTypes = new Set(['boolean', 'choice', 'date', 'number', 'text']);
const isCase = step => step?.action === 'if' || step?.action === 'else-if';
const trim = value => typeof value === 'string' ? value.trim() : '';

export function switchSources(sources) {
  return sources.filter(input => switchTypes.has(input.type));
}

export function normalizeSwitchCaseValue(input, value) {
  if (input?.type === 'boolean') {
    if (typeof value === 'boolean') return value;
    const word = trim(value).toLowerCase();
    if (word === 'true' || word === 'yes') return true;
    if (word === 'false' || word === 'no') return false;
    return undefined;
  }
  if (input?.type === 'number') {
    if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
    const literal = trim(value);
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(literal)) return undefined;
    const number = Number(literal);
    return Number.isFinite(number) ? number : undefined;
  }
  const literal = trim(value);
  if (!literal) return undefined;
  if (input?.type === 'date') {
    if (!/^\d{4}-\d\d-\d\d$/.test(literal)) return undefined;
    const date = new Date(literal + 'T00:00:00Z');
    return Number.isFinite(+date) && date.toISOString().slice(0, 10) === literal ? literal : undefined;
  }
  if (input?.type === 'choice') return input.options?.includes(literal) ? literal : undefined;
  return input?.type === 'text' ? literal : undefined;
}

export function switchCaseOptions(input) {
  if (input?.type === 'boolean') return [true, false];
  return input?.type === 'choice' ? [...(input.options || [])] : [];
}

export function switchCaseGuidance(input, value) {
  return { mode: 'all', rules: [{
    source: input?.source || '',
    label: input?.label || '',
    type: input?.type || 'text',
    operator: 'is',
    value: normalizeSwitchCaseValue(input, value) ?? '',
  }] };
}

export function switchCaseValue(step) {
  return step?.params?.guidedCondition?.rules?.[0]?.value ?? '';
}

const display = value => typeof value === 'boolean' ? value ? 'Yes' : 'No' : String(value ?? '');

export function setSwitchCaseValue(step, input, value) {
  const guidedCondition = switchCaseGuidance(input, value);
  return {
    ...step,
    title: display(guidedCondition.rules[0].value),
    params: { ...step.params, guidedCondition, condition: guidedConditionExpression(guidedCondition) },
  };
}

export function createSwitchCase(makeId, input, value, action = 'else-if', previous) {
  const step = { id: makeId(), action, enabled: true, params: {} };
  if (previous?.section) step.section = previous.section;
  if (previous?.importGroups?.length) step.importGroups = previous.importGroups.map(group => ({ ...group }));
  return setSwitchCaseValue(step, input, value);
}

export function createSwitchSteps(makeId, input, values = switchCaseOptions(input), otherwise = true) {
  const requested = typeof values === 'string' ? values.split(/\r?\n/) : Array.isArray(values) ? values : [];
  const unique = [...new Set(requested.map(value => normalizeSwitchCaseValue(input, value)).filter(value => value !== undefined))];
  const cases = (unique.length ? unique : ['']).map((value, index) => createSwitchCase(makeId, input, value, index === 0 ? 'if' : 'else-if'));
  if (otherwise) cases.push({ id: makeId(), action: 'else', enabled: true, title: 'Default', params: {} });
  return [...cases, { id: makeId(), action: 'end-if', enabled: true, params: { decisionType: 'switch' } }];
}

export function switchSourceFor(paths, sources = []) {
  const rule = paths.find(isCase)?.params?.guidedCondition?.rules?.[0];
  if (!rule?.source || !switchTypes.has(rule.type)) return undefined;
  return sources.find(input => input.source === rule.source && input.type === rule.type) ??
    { source: rule.source, type: rule.type, label: rule.label || rule.source };
}

export function setSwitchSource(paths, input) {
  const used = new Set();
  return paths.map(step => {
    if (!isCase(step)) return step;
    const previous = step.params?.guidedCondition?.rules?.[0];
    const value = previous?.type === input?.type ? normalizeSwitchCaseValue(input, previous?.value) : undefined;
    if (value === undefined || used.has(value)) return setSwitchCaseValue(step, input);
    used.add(value);
    return setSwitchCaseValue(step, input, value);
  });
}
