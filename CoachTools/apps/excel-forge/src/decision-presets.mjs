import { operatorsForCondition } from './flow.mjs';

const hasAnswer = { operator: 'present' };

const recipes = [
  {
    id: 'has-answer',
    label: 'Has an answer',
    description: 'Run this path when an earlier answer or result has a value.',
    rules: [hasAnswer],
  },
  {
    id: 'missing-answer',
    label: 'Answer is missing',
    description: 'Run this path when an earlier answer or result is blank.',
    rules: [{ operator: 'blank' }],
  },
  {
    id: 'yes-answer',
    label: 'Answer is Yes',
    description: 'Run this path when someone answers Yes to a question.',
    rules: [{ type: 'boolean', operator: 'is', value: true }],
  },
  {
    id: 'number-threshold',
    label: 'Number meets a threshold',
    description: 'Run this path when a number reaches the minimum you enter.',
    rules: [{ type: 'number', operator: 'atLeast' }],
  },
  {
    id: 'number-range',
    label: 'Between two numbers',
    description: 'Run this path when a number is between the limits you enter. Both limits count.',
    rules: [{ type: 'number', operator: 'between' }],
  },
  {
    id: 'date-window',
    label: 'Inside a date window',
    description: 'Run this path on or between the start and end dates you enter.',
    rules: [{ type: 'date', operator: 'between' }],
  },
  {
    id: 'text-contains',
    label: 'Text contains a phrase',
    description: 'Run this path when a text answer contains the words you enter.',
    rules: [{ type: 'text', operator: 'contains' }],
  },
  {
    id: 'one-of-choices',
    label: 'One of several answers',
    description: 'Choose which answers to an earlier question should run this path.',
    rules: [{ type: 'choice', operator: 'oneOf' }],
  },
  {
    id: 'all-conditions',
    label: 'All conditions match',
    description: 'Start with two rules. Both must match for this path to run.',
    rules: [hasAnswer, hasAnswer],
  },
  {
    id: 'any-condition',
    label: 'Any condition matches',
    description: 'Start with two rules. Either can match for this path to run.',
    mode: 'any',
    rules: [hasAnswer, hasAnswer],
  },
];

export const decisionRulePresets = recipes.map(({ id, label, description }) => ({ id, label, description }));

export function loadDecisionRulePreset(presetId, sources = []) {
  const recipe = recipes.find(item => item.id === presetId);
  if (!recipe) return null;
  const used = new Set();
  const rules = recipe.rules.map(({ type, operator, value = '' }) => {
    const picked = sources.find(item => item.source && !used.has(item.source) &&
      (!type || type === item.type) && operatorsForCondition(item.type).includes(operator));
    if (picked) used.add(picked.source);
    return {
      source: picked?.source || '', type: picked?.type || type || 'text', label: picked?.label || '',
      operator, value,
      ...(operator === 'between' ? { secondValue: '' } : {}),
      ...(operator === 'oneOf' ? { values: [] } : {}),
    };
  });
  return { mode: recipe.mode || 'all', rules };
}
