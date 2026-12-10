import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeFlow } from '../src/editor-storage.mjs';
import { executeFlow, validateFlow } from '../src/engine.mjs';
import { branchStepValues } from '../src/flow.mjs';
import { renderSwitchCaseEditor } from '../src/switch-decision-editor.mjs';
import {
  createSwitchSteps, normalizeSwitchCaseValue, setSwitchSource, switchCaseValue, switchSourceFor,
} from '../src/switch-decision.mjs';

const step = (id, action, params) => ({ id, action, params });
const flow = steps => ({ schemaVersion: 1, name: 'Switch test', steps });
function ids() {
  let next = 0;
  return () => 'switch-' + ++next;
}

test('a Switch builds named cases from dropdown answers and routes to Default after JSON import', async () => {
  const question = step('question', 'choose-option', { title: 'Which report?', variable: 'report', options: 'Retail\nReferral\nRetail\nSpecialty' });
  const input = branchStepValues(question)[0];
  const [retail, referral, specialty, fallback, end] = createSwitchSteps(ids(), input);
  assert.deepEqual([retail, referral, specialty, fallback].map(item => item.title), ['Retail', 'Referral', 'Specialty', 'Default']);
  assert.deepEqual(end.params, { decisionType: 'switch' });
  const afterImport = normalizeFlow(JSON.parse(JSON.stringify(flow([
    question, retail, step('retail', 'instructions', { title: 'Retail body' }),
    referral, step('referral', 'instructions', { title: 'Referral body' }),
    fallback, step('default', 'instructions', { title: 'Default body' }),
    end, step('shared', 'instructions', { title: 'Shared continuation' }),
  ]))));
  assert.equal(afterImport.steps.find(item => item.action === 'end-if').params.decisionType, 'switch');
  assert.deepEqual(validateFlow(afterImport).errors, []);
  for (const [answer, expected] of [['Referral', 'Referral'], ['Specialty', 'Default']]) {
    const shown = [];
    const result = await executeFlow(afterImport, { mode: 'test' }, {
      prompt(payload) {
        if (payload.kind === 'form') return { value: answer };
        shown.push(payload.title);
      },
    });
    assert.equal(result.status, 'tested', result.message);
    assert.deepEqual(shown, [expected + ' body', 'Shared continuation']);
    assert.equal(result.branchSelections[0].label, expected);
  }
});

test('typed cases preserve zero and No, deduplicate exact values, and reject invalid case values', () => {
  const number = { source: 'count', type: 'number', label: 'Count' };
  const yesNo = { source: 'extra', type: 'boolean', label: 'Use the extra report?' };
  const date = { source: 'week', type: 'date', label: 'Week ending' };
  const cases = createSwitchSteps(ids(), number, '0\n6\n06\nnot a number', false);
  assert.deepEqual(cases.map(item => item.action), ['if', 'else-if', 'end-if']);
  assert.deepEqual(cases.slice(0, -1).map(switchCaseValue), [0, 6]);
  assert.match(cases[0].params.condition, / = 0$/);
  assert.deepEqual(createSwitchSteps(ids(), yesNo).slice(0, 2).map(switchCaseValue), [true, false]);
  assert.equal(normalizeSwitchCaseValue(date, '2024-02-29'), '2024-02-29');
  assert.equal(normalizeSwitchCaseValue(date, '2026-02-29'), undefined);
  assert.equal(normalizeSwitchCaseValue(number, '0x11'), undefined);
  const draft = createSwitchSteps(ids());
  assert.equal(draft[0].params.condition, '');
  assert.equal(draft[0].params.guidedCondition.rules[0].source, '');
});

test('changing the Switch source preserves compatible cases, step identities, and custom names', () => {
  const original = { source: 'old', type: 'choice', label: 'Old report', options: ['Export', 'Review'] };
  const next = { source: 'new', type: 'choice', label: 'New report', options: ['Export', 'Archive'] };
  const markers = createSwitchSteps(ids(), original);
  markers[0].params.pathLabel = 'My export';
  const updated = setSwitchSource(markers, next);
  assert.deepEqual(updated.map(item => item.id), markers.map(item => item.id));
  assert.deepEqual(switchSourceFor(updated, [original, next]), next);
  assert.equal(switchCaseValue(updated[0]), 'Export');
  assert.equal(updated[0].params.pathLabel, 'My export');
  assert.match(updated[0].params.condition, /\{\{new\}\}/);
  assert.equal(switchCaseValue(updated[1]), '');
  assert.equal(updated[1].params.condition, '');
  assert.equal(updated[2], markers[2]);
  assert.equal(updated[3], markers[3]);
  assert.equal(switchCaseValue(markers[1]), 'Review');
});

test('the case editor validates duplicates and changes the shared source for all cases at once', () => {
  const first = { source: 'name', type: 'text', label: 'Name' };
  const other = { source: 'team', type: 'text', label: 'Team' };
  const steps = createSwitchSteps(ids(), first, ['Retail', 'Referral']);
  const paths = steps.slice(0, -1).map((marker, index) => ({ step: marker, start: index, end: index + 1 }));
  let edits = 0;
  const panel = renderSwitchCaseEditor({
    steps, step: steps[1], paths, sources: [first, other], mutate(change) { edits++; return change(); }, updatePathCard() {},
    el(tag, className, ...children) {
      return { tag, className, children, attributes: {}, append(...items) { this.children.push(...items); },
        setAttribute(key, value) { this.attributes[key] = value; } };
    },
    field(label, control) { return { label, control }; },
    select(options, value, change) { return { options, value, change }; },
    input(value, change) { return { value, change, setAttribute(key, entry) { this[key] = entry; } }; },
  });
  const sourceControl = panel.children.find(item => item.label === 'Switch on').control;
  const caseControl = panel.children.find(item => item.label === 'Case value').control;
  caseControl.change('Retail');
  assert.equal(caseControl['aria-invalid'], 'true');
  assert.equal(steps[1].params.condition, '');
  assert.match(panel.children.at(-1).textContent, /already has a case/);
  caseControl.change('Support');
  assert.equal(caseControl['aria-invalid'], 'false');
  assert.equal(switchCaseValue(steps[1]), 'Support');
  sourceControl.change('team');
  assert.equal(edits, 3);
  assert.deepEqual(steps.slice(0, 2).map(marker => marker.params.guidedCondition.rules[0].source), ['team', 'team']);
  assert.deepEqual(steps.slice(0, 2).map(switchCaseValue), ['Retail', 'Support']);
});
