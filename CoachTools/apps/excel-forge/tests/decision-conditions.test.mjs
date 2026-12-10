import assert from 'node:assert/strict';
import test from 'node:test';
import { executeFlow, validateFlow } from '../src/engine.mjs';
import { branchConditionSummary, compileCondition, guidedConditionExpression } from '../src/flow.mjs';

const guide = (rules, mode = 'all') => ({ mode, rules });
const rule = (source, type, operator, value, extra) => ({ source, type, operator, value, ...extra });
const branch = guidedCondition => ({ guidedCondition, condition: guidedConditionExpression(guidedCondition) });
const step = (id, action, params) => ({ id, action, params });
const flow = steps => ({ name: 'Typed decisions', schemaVersion: 1, steps });

test('guided text checks preserve literal punctuation and advanced variable names', () => {
  const params = branch(guide([
    rule('answer', 'text', 'startsWith', 'Case "\\*', { label: 'Answer' }),
    rule('answer', 'text', 'endsWith', '{{tail}}', { label: 'Answer' }),
    rule('answer', 'text', 'doesNotContain', 'closed', { label: 'Answer' }),
  ]));
  const matches = compileCondition(params.condition);
  assert.equal(matches({ answer: 'Case "\\* -> {{tail}}' }), true);
  assert.equal(matches({ answer: 'Case "\\* closed {{tail}}' }), false);
  assert.equal(matches({ answer: 'Case "* -> {{tail}}' }), false);
  assert.equal(matches({ answer: null }), false);
  assert.match(branchConditionSummary(params), /Answer starts with.*Answer ends with.*Answer does not contain/);
  assert.equal(compileCondition('STARTSWITH = "legacy"')({ STARTSWITH: 'legacy' }), true);
  assert.equal(compileCondition('NOT ENDSWITH')({ ENDSWITH: false }), true);
  assert.equal(compileCondition('reportType = "one"')({ reportType: 'one' }), true);
});

test('number and date intervals are inclusive and invalid bounds leave a draft incomplete', () => {
  const score = rule('score', 'number', 'between', 0, { secondValue: '10' });
  const date = rule('day', 'date', 'between', '2024-02-01', { secondValue: '2024-02-29' });
  const matches = compileCondition(guidedConditionExpression(guide([score, date])));
  assert.equal(matches({ score: 0, day: '2024-02-01' }), true);
  assert.equal(matches({ score: 10, day: '2024-02-29' }), true);
  assert.equal(matches({ score: 10.1, day: '2024-02-01' }), false);
  assert.equal(matches({ score: 0, day: '2024-03-01' }), false);
  assert.equal(matches({ score: null, day: '2024-02-01' }), false);
  assert.equal(guidedConditionExpression(guide([{ ...score, secondValue: '' }])), '');
  assert.equal(guidedConditionExpression(guide([{ ...score, secondValue: -1 }])), '');
  assert.equal(guidedConditionExpression(guide([{ ...date, secondValue: '2026-02-29' }])), '');
  assert.match(branchConditionSummary(branch(guide([score]))), /score is between 0 and 10/);
});

test('list members use typed equality, keep All and Any grouping, and leave blank answers for fallback', () => {
  const selected = rule('n', 'number', 'oneOf', '', { values: ['0', 2] });
  const excluded = rule('category', 'text', 'notOneOf', '', { values: ['Review', 'No, Thanks'] });
  const all = compileCondition(guidedConditionExpression(guide([selected, excluded])));
  const any = compileCondition(guidedConditionExpression(guide([selected, excluded], 'any')));
  assert.equal(all({ n: 0, category: 'Complete' }), true);
  assert.equal(all({ n: '0', category: 'Complete' }), false);
  assert.equal(all({ n: 2, category: 'No, Thanks' }), false);
  assert.equal(all({ n: 2, category: '' }), false);
  assert.equal(all({ n: 0, category: null }), false);
  assert.equal(any({ n: 2, category: 'No, Thanks' }), true);
  assert.equal(any({ n: 3, category: 'Review' }), false);
  assert.equal(guidedConditionExpression(guide([{ ...selected, values: [] }])), '');
  assert.equal(guidedConditionExpression(guide([{ ...selected, values: [true] }])), '');
  assert.match(branchConditionSummary(branch(guide([excluded]))), /category is outside this list Review, No, Thanks/);
});

test('a guided choice list validates every answer and runs the matching path', async () => {
  const question = step('type', 'choose-option', { variable: 'report', options: 'Retail\nReferral\nCombined' });
  const guidance = values => guide([rule('report', 'choice', 'oneOf', '', { values })]);
  const withChoice = values => flow([
    question,
    step('branch', 'if', branch(guidance(values))),
    step('yes', 'set-variable', { variable: 'chosenPath', valueType: 'text', value: 'Report group' }),
    step('fallback', 'else', {}),
    step('no', 'set-variable', { variable: 'chosenPath', valueType: 'text', value: 'Default' }),
    step('end', 'end-if', {}),
  ]);
  const invalid = validateFlow(withChoice(['Retail', 'Archived']));
  assert.equal(invalid.errors.some(error => /Archived.*unavailable/.test(error.message)), true);
  const candidate = withChoice(['Retail', 'Referral']);
  assert.deepEqual(validateFlow(candidate).errors, []);
  const result = await executeFlow(candidate, {}, { prompt: () => ({ value: 'Referral' }) });
  assert.equal(result.status, 'completed', result.message);
  assert.equal(result.variables.chosenPath, 'Report group');
  assert.match(result.branchSelections[0].reason, /is one of Retail, Referral/);
});
