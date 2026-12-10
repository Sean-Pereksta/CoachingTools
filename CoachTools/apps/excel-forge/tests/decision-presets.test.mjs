import assert from 'node:assert/strict';
import test from 'node:test';
import { decisionRulePresets, loadDecisionRulePreset } from '../src/decision-presets.mjs';
import { executeFlow } from '../src/engine.mjs';
import { branchValuesAt, compileCondition, guidedConditionExpression } from '../src/flow.mjs';

const options = [
  { source: 'comment', type: 'text', label: 'Comment' },
  { source: 'remaining', type: 'number', label: 'Remaining items' },
  { source: 'approved', type: 'boolean', label: 'Approved?' },
  { source: 'appointment', type: 'date', label: 'Appointment date' },
  { source: 'channel', type: 'choice', label: 'Which channel?', options: ['Retail', 'Referral', 'Combined'] },
];

test('a decision preset connects the first compatible prior value and leaves unknown choices to the builder', () => {
  assert.equal(decisionRulePresets.length, 10);
  assert.equal(new Set(decisionRulePresets.map(preset => preset.id)).size, decisionRulePresets.length);
  for (const { id, label, description } of decisionRulePresets) assert.ok(id && label && description);
  assert.equal(loadDecisionRulePreset('unknown', options), null);

  assert.deepEqual(loadDecisionRulePreset('has-answer', options).rules[0], {
    source: 'comment', type: 'text', operator: 'present', value: '', label: 'Comment',
  });
  assert.equal(loadDecisionRulePreset('missing-answer', options).rules[0].operator, 'blank');
  assert.deepEqual(loadDecisionRulePreset('yes-answer', options).rules[0], {
    source: 'approved', type: 'boolean', operator: 'is', value: true, label: 'Approved?',
  });
  assert.deepEqual(loadDecisionRulePreset('number-threshold', options).rules[0], {
    source: 'remaining', type: 'number', operator: 'atLeast', value: '', label: 'Remaining items',
  });
  const dates = loadDecisionRulePreset('date-window', options);
  assert.deepEqual(dates.rules[0], {
    source: 'appointment', type: 'date', operator: 'between', value: '', secondValue: '', label: 'Appointment date',
  });
  const choices = loadDecisionRulePreset('one-of-choices', options);
  assert.ok(!guidedConditionExpression(dates));
  assert.ok(!guidedConditionExpression(choices));
  choices.rules[0].values.push('Retail');
  assert.deepEqual(loadDecisionRulePreset('one-of-choices', options).rules[0].values, []);
});

test('draft templates retain their comparison and multi-rule templates use distinct answers', () => {
  const draft = loadDecisionRulePreset('number-range');
  assert.deepEqual(draft.rules[0], {
    source: '', type: 'number', operator: 'between', value: '', secondValue: '', label: '',
  });
  assert.ok(!guidedConditionExpression(draft));
  const insufficient = loadDecisionRulePreset('all-conditions', [options[0]]);
  assert.deepEqual(insufficient.rules.map(rule => rule.source), ['comment', '']);

  const all = loadDecisionRulePreset('all-conditions', options);
  const any = loadDecisionRulePreset('any-condition', options);
  assert.deepEqual(all.rules.map(rule => rule.source), ['comment', 'remaining']);
  assert.deepEqual(any.rules.map(rule => rule.source), ['comment', 'remaining']);
  assert.equal(compileCondition(guidedConditionExpression(all))({ comment: '', remaining: 0 }), false);
  assert.equal(compileCondition(guidedConditionExpression(any))({ comment: '', remaining: 0 }), true);
  assert.equal(compileCondition(guidedConditionExpression(any))({ comment: '', remaining: null }), false);
});

test('a threshold preset can control a workflow using a result calculated by an earlier count', async () => {
  const step = (id, action, params) => ({ id, action, params });
  const steps = [
    step('report', 'create-workbook', { alias: 'Report', sheetName: 'Coaching' }),
    step('records', 'paste-delimited', { book: 'Report', sheet: 'Coaching', destination: 'A1', values: 'Type\nAppointment Rate\nCall Quality\nAppointment Rate' }),
    step('count', 'count-if', { book: 'Report', sheet: 'Coaching', column: 'Type', value: 'Appointment Rate', store: 'appointmentCount' }),
  ];
  const guidance = loadDecisionRulePreset('number-threshold', branchValuesAt(steps, steps.length));
  assert.equal(guidance.rules[0].source, 'appointmentCount');
  guidance.rules[0].value = '2';
  steps.push(
    step('threshold', 'if', { pathLabel: 'At least two', condition: guidedConditionExpression(guidance), guidedCondition: guidance }),
    step('set-result', 'set-variable', { variable: 'status', valueType: 'text', value: 'Ready' }),
    step('other', 'else', {}),
    step('set-other', 'set-variable', { variable: 'status', valueType: 'text', value: 'Review' }),
    step('end', 'end-if', {}),
  );
  const result = await executeFlow({ id: 'count-decision', name: 'Count decision', schemaVersion: 1, steps });
  assert.equal(result.status, 'completed', result.message);
  assert.equal(result.variables.status, 'Ready');
  assert.equal(result.branchSelections[0].pathId, 'threshold');
});
