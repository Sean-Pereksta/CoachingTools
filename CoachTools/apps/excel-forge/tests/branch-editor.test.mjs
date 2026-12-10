import assert from 'node:assert/strict';
import test from 'node:test';
import { createDecisionSteps, renderBranchCondition, renderBranchTimeline } from '../src/branch-editor.mjs';
import { executeFlow, validateFlow } from '../src/engine.mjs';
import { branchValuesAt, compileCondition, guidedConditionExpression, stepsAvailableAt } from '../src/flow.mjs';

const step = (id, action, params, extras = {}) => ({ id, action, params, ...extras });
const flow = steps => ({ schemaVersion: 1, name: 'Branch test', steps });

test('a new If starts with an Else path and an editable preset can pick an earlier result', t => {
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.events = new Map(); }
    append(...children) { this.children.push(...children); }
    addEventListener(event, run) { this.events.set(event, run); }
  }
  const previous = globalThis.document;
  globalThis.document = { createElement: tag => new Element(tag) };
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  let serial = 0;
  const steps = [step('question', 'enter-number', { variable: 'volume' }), ...createDecisionSteps(() => `case-${++serial}`)];
  assert.deepEqual(steps.slice(1).map(item => item.action), ['if', 'else', 'end-if']);
  const panel = renderBranchCondition({ steps, step: steps[1], mutate: change => change() });
  const starter = panel.children.find(child => child.className === 'decision-rule-starter');
  const picker = starter.children[0].children[1];
  const load = starter.children[2];
  assert.equal(load.disabled, true);
  picker.value = 'number-range';
  picker.events.get('change')();
  assert.equal(load.disabled, false);
  load.events.get('click')();
  assert.equal(steps[1].params.guidedCondition.rules[0].source, 'volume');
  assert.equal(steps[1].params.guidedCondition.rules[0].operator, 'between');
  assert.equal(steps[1].params.condition, '');
});

test('a question creates named paths with compatible workflow markers', async () => {
  let nextId = 0;
  const makeId = () => `path-${++nextId}`;
  const question = step('question', 'choose-option', { title: 'Which report?', variable: 'report', options: 'Retail\nReferral\nCombined\nReferral' }, {
    importGroups: [{ id: 'an-import', name: 'Report lookup' }],
  });
  const [retail, referral, combined, end] = createDecisionSteps(makeId, question);
  assert.deepEqual([retail.action, referral.action, combined.action, end.action], ['if', 'else-if', 'else-if', 'end-if']);
  assert.deepEqual([retail.title, referral.title, combined.title], ['Retail', 'Referral', 'Combined']);
  assert.deepEqual(end.importGroups, question.importGroups);
  assert.deepEqual(validateFlow(flow([question, retail, referral, combined, end])).errors, []);

  const chooseAgain = step('confirm', 'confirm', { title: 'Add the extra report?', variable: 'extra' });
  const [yes, no, confirmEnd] = createDecisionSteps(makeId, chooseAgain);
  const visited = [];
  const result = await executeFlow(flow([
    question, retail, step('retail-message', 'instructions', { title: 'Retail' }),
    referral, chooseAgain, yes, step('extra-message', 'instructions', { title: 'Extra' }),
    no, step('referral-message', 'instructions', { title: 'Referral only' }), confirmEnd,
    combined, step('combined-message', 'instructions', { title: 'Combined' }), end,
    step('shared', 'instructions', { title: 'Shared step' }),
  ]), { mode: 'test' }, {
    prompt(payload) {
      visited.push(payload.title);
      if (payload.kind === 'form') return { value: 'Referral' };
      if (payload.kind === 'confirm') return false;
    },
  });
  assert.equal(result.status, 'tested', result.message);
  assert.deepEqual(visited, ['Which report?', 'Add the extra report?', 'Referral only', 'Shared step']);
  assert.deepEqual(result.branchSelections.map(({ label, reason, skipped }) => [label, reason, skipped]), [
    ['Referral', 'Which report? is Referral', 2], ['No', 'Add the extra report? is No', 1],
  ]);
});

test('guided rule sources respect path boundaries and expose lookup results', () => {
  const lookup = step('lookup', 'match-bring-columns', { setupMode: 'guided', matchResult: 'retailResults' });
  const steps = [
    step('common', 'enter-number', { variable: 'minimum' }),
    step('start', 'if', { condition: 'TRUE' }), lookup,
    step('nested', 'if', { condition: 'TRUE' }), step('nested-end', 'end-if'),
    step('other', 'else-if', { condition: 'TRUE' }), step('finish', 'end-if'),
    step('after', 'instructions', {}),
  ];
  assert.deepEqual(stepsAvailableAt(steps, 3).map(item => item.id), ['common', 'lookup']);
  assert.equal(branchValuesAt(steps, 3).find(item => item.source === 'retailResults.unmatched').type, 'number');
  assert.deepEqual(stepsAvailableAt(steps, 5).map(item => item.id), ['common']);
  assert.deepEqual(stepsAvailableAt(steps, 7).map(item => item.id), ['common']);
});

test('rule expressions preserve text and Boolean types, and report otherwise or no match', async () => {
  const guidance = { mode: 'any', rules: [
    { source: 'TRUE', type: 'choice', operator: 'is', value: 'Team "A"\\B {{unused}}' },
    { source: 'score', type: 'number', operator: 'atLeast', value: '15' },
  ] };
  const compiled = compileCondition(guidedConditionExpression(guidance));
  assert.equal(compiled({ TRUE: 'Team "A"\\B {{unused}}', score: 0 }), true);
  assert.equal(compiled({ TRUE: 'Team "A"\\B', score: 15 }), true);
  assert.equal(compiled({ TRUE: 'Other', score: 10 }), false);

  const seen = [];
  const result = await executeFlow(flow([
    step('start', 'if', { condition: 'FALSE' }), step('end', 'end-if'),
    step('start2', 'if', { condition: 'FALSE' }), step('fallback', 'else', {}), step('end2', 'end-if'),
  ]), {}, { onEvent(event) { if (event.type === 'branch') seen.push(event); } });
  assert.equal(result.status, 'completed');
  assert.deepEqual(seen.map(({ pathId, label, skipped }) => [pathId, label, skipped]), [
    [null, 'No path matched', 1], ['fallback', 'Otherwise', 1],
  ]);
});

test('the timeline nests step slots and moves a complete path with its steps', t => {
  class Element {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.dataset = {};
      this.events = new Map();
    }
    append(...children) { this.children.push(...children); }
    addEventListener(event, run) { this.events.set(event, run); }
  }
  const existingDocument = globalThis.document;
  globalThis.document = { createElement: tag => new Element(tag) };
  t.after(() => { if (existingDocument) globalThis.document = existingDocument; else delete globalThis.document; });

  let sequence = 0;
  const makeId = () => `decision-${++sequence}`;
  const question = step('question', 'choose-option', { variable: 'report', options: 'Retail\nReferral' }, {
    importGroups: [{ id: 'group', name: 'Reports' }],
  });
  const [retail, referral, end] = createDecisionSteps(makeId, question);
  const retailTask = step('retail-data', 'instructions', {});
  const referralTask = step('referral-data', 'instructions', {});
  const steps = [question, retail, retailTask, referral, referralTask, end];
  const scopes = [];
  const draw = () => renderBranchTimeline({
    steps, drawStep: item => item, addStepSlot: index => `slot ${index}`, mutate: change => change(), makeId,
    activateStep() {}, renderSteps(entries, { start, importGroups }) {
      scopes.push({ start, importGroups });
      return [`slot ${start}`, ...entries.flatMap(entry => [entry.node, `slot ${entry.endIndex + 1}`])];
    },
  });
  const timeline = draw();
  const branchBox = timeline.find(item => item.className === 'forge-decision');
  const [retailPath] = branchBox.children.filter(item => item.className === 'decision-path');
  const retailBody = retailPath.children.find(item => item.className === 'decision-path-body');
  assert.equal(retailBody.children[1], 'slot 2');
  assert.equal(retailBody.children[2], retailTask);
  assert.equal(retailBody.children[3], 'slot 3');
  assert.deepEqual(scopes.find(item => item.start === 2).importGroups, question.importGroups);

  const moveDown = retailBody.children[0].children.find(item => item.children[0] === 'Move path down');
  moveDown.events.get('click')();
  assert.deepEqual(steps.map(item => item.id), [question.id, referral.id, referralTask.id, retail.id, retailTask.id, end.id]);
  assert.deepEqual(steps.map(item => item.action), ['choose-option', 'if', 'instructions', 'else-if', 'instructions', 'end-if']);
});
