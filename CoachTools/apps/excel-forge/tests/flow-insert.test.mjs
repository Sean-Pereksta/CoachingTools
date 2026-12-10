import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeFlow } from '../src/editor-storage.mjs';
import { actions, executeFlow, validateFlow } from '../src/engine.mjs';
import { inferFlowInsertionGroups, prepareFlowInsertion, reviewPathReferences } from '../src/flow-insert.mjs';
import { readWorkbook } from '../src/workbooks.mjs';
import { createDecisionSteps } from '../src/branch-editor.mjs';
import { pickedHeading } from '../src/guided-lookup.mjs';

const actionMap = new Map(actions.map(action => [action.id, action]));
const getAction = id => actionMap.get(id);
const step = (id, action, params = {}, more = {}) => ({ id, action, params, ...more });
const flow = (name, steps) => ({ schemaVersion: 1, name, steps });

test('copied conditions preserve a new comparison and reconnect a variable with the same name', async () => {
  const constant = (id, variable, value) => step(id, 'set-variable', { variable, valueType: 'text', value });
  const target = flow('Host', [constant('host', 'STARTSWITH', 'Other')]);
  const source = flow('Text decision', [
    constant('prefix', 'STARTSWITH', 'Est'),
    constant('site', 'site', 'Established'),
    step('decision', 'if', { condition: '{{site}} STARTSWITH STARTSWITH' }),
    constant('mark', 'matched', 'yes'),
    step('end', 'end-if', {}),
  ]);
  const { steps, errors, issues } = prepareFlowInsertion(source, target, 1, { getAction });
  assert.deepEqual(errors, []);
  assert.equal(issues.some(issue => issue.type === 'connect'), false);
  assert.equal(steps[2].params.condition, '{{site}} STARTSWITH STARTSWITH_2');
  const result = await executeFlow(flow('Combined', [...target.steps, ...steps]));
  assert.equal(result.status, 'completed', result.message);
  assert.equal(result.variables.matched, 'yes');
});

test('copies and reconnects imported steps inside one answer path, then exports the shared workbook', async () => {
  const parent = flow('Scorecard', [
    step('file', 'create-workbook', { alias: 'Report', sheetName: 'Names' }),
    step('prompt', 'choose-option', { title: 'Choose a channel', options: 'Retail\nReferral', variable: 'channel' }),
    step('retail', 'if', { condition: 'channel = "Retail"' }),
    step('referral', 'else'),
    step('fallback', 'paste-delimited', { book: 'Report', sheet: 'Names', destination: 'A1', values: 'Referral' }),
    step('end', 'end-if'),
    step('export', 'export-workbook', { book: 'Report', name: 'Main report' }),
  ]);
  const nested = { id: 'inner', name: 'Add header' };
  const source = flow('Retail import', [
    step('file', 'set-variable', { variable: 'channel', value: 'Retail' }, { importGroups: [nested] }),
    step('write', 'paste-delimited', { book: 'Destination', sheet: 'Names', destination: 'A1', values: '{{channel}}' }, {
      dependsOn: ['file'], importGroups: [nested],
    }),
  ]);
  const plan = prepareFlowInsertion({ flow: source }, parent, 3, { getAction });
  const connection = plan.issues.find(issue => issue.type === 'connect');
  assert.equal(connection.name, 'Destination');
  assert.deepEqual(connection.choices, [{ value: 'Report', label: 'Report' }]);
  const { steps, errors } = prepareFlowInsertion({ flow: source }, parent, 3, {
    getAction, bindings: { [connection.id]: 'Report' },
  });
  assert.deepEqual(errors, []);
  assert.notEqual(steps[0].id, 'file');
  assert.deepEqual(steps[1].dependsOn, [steps[0].id]);
  assert.equal(steps[0].params.variable, 'channel_2');
  assert.equal(steps[1].params.values, '{{channel_2}}');
  assert.deepEqual(steps[1].importGroups.map(group => group.name), ['Retail import', 'Add header']);
  assert.deepEqual(steps[0].importGroups, steps[1].importGroups);
  assert.notEqual(steps[0].importGroups[1].id, nested.id);
  assert.equal(source.steps[1].params.book, 'Destination');
  parent.steps.splice(3, 0, ...steps);
  const roundTrip = normalizeFlow(JSON.parse(JSON.stringify(parent)));
  assert.deepEqual(roundTrip.steps[4].importGroups, steps[1].importGroups);
  assert.deepEqual(validateFlow(roundTrip).errors, []);
  for (const answer of ['Retail', 'Referral']) {
    const result = await executeFlow(roundTrip, {}, { prompt: () => ({ value: answer }) });
    assert.equal(result.status, 'completed', result.message);
    const output = result.outputs[0];
    const workbook = await readWorkbook(output.bytes, output.name);
    assert.equal(workbook.getWorksheet('Names').getCell('A1').value, answer);
    assert.equal(result.variables.channel_2, answer === 'Retail' ? 'Retail' : undefined);
  }
});

test('disambiguates default alias, implicit Excel file, and derived variable references', () => {
  const parentGroup = { id: 'outer', name: 'Parent Group' };
  const target = flow('Parent', [
    step('target-file', 'create-workbook', {}, { importGroups: [parentGroup] }),
    step('target-date', 'enter-date-range', { variable: 'dates' }, { importGroups: [parentGroup] }),
    step('target-inside', 'instructions', {}, { importGroups: [parentGroup] }),
  ]);
  const copy = flow('Insert', [
    step('book', 'create-workbook'),
    step('range', 'enter-date-range', { variable: 'dates' }),
    step('when', 'if', {
      condition: 'dates.start = "dates.start"',
      guidedCondition: { mode: 'all', rules: [{ source: 'dates.start', operator: 'eq', value: 'dates.start', label: 'Start of date range' }] },
    }),
    step('output', 'export-workbook', { book: '', name: '{{dates.end}}' }, { runWhen: 'dates.start != NULL' }),
    step('closing', 'end-if'),
  ]);
  const result = prepareFlowInsertion(copy, target, 2, { getAction });
  assert.deepEqual(result.errors, []);
  assert.equal(result.steps[0].params.alias, 'output (2)');
  assert.equal(result.steps[1].params.variable, 'dates_2');
  assert.equal(result.steps[2].params.condition, 'dates_2.start = "dates.start"');
  assert.equal(result.steps[2].params.guidedCondition.rules[0].source, 'dates_2.start');
  assert.equal(result.steps[2].params.guidedCondition.rules[0].value, 'dates.start');
  assert.equal(result.steps[3].params.book, 'output (2)');
  assert.equal(result.steps[3].params.name, '{{dates_2.end}}');
  assert.equal(result.steps[3].runWhen, 'dates_2.start != NULL');
  assert.deepEqual(result.steps[3].importGroups.map(group => group.name), ['Parent Group', 'Insert']);
  assert.deepEqual(inferFlowInsertionGroups(target, 3), []);
});

test('renames a multi-file upload consistently as both a list and a workbook naming prefix', () => {
  const target = flow('Parent', [step('parent-inputs', 'request-files')]);
  const source = flow('List flow', [
    step('upload', 'request-files'),
    step('combine', 'combine-workbooks', { sources: '{{inputs}}, inputs 1', alias: 'Combined' }),
  ]);
  const result = prepareFlowInsertion(source, target, 1, { getAction });
  assert.deepEqual(result.errors, []);
  assert.equal(result.steps[0].params.alias, 'inputs_2');
  assert.equal(result.steps[1].params.sources, '{{inputs_2}}, inputs_2 1');
  assert.deepEqual(result.issues.map(issue => issue.type), ['rename']);
});

test('only offers results available on its current path and rejects unbalanced imported paths', () => {
  const target = flow('Parent', [
    step('first', 'if', { condition: 'TRUE' }),
    step('first-answer', 'enter-text', { variable: 'firstAnswer' }),
    step('other', 'else'),
    step('other-answer', 'enter-text', { variable: 'otherAnswer' }),
    step('end', 'end-if'),
  ]);
  const source = flow('Needs a name', [step('read', 'instructions', { title: '{{suggestion}}' }, { dependsOn: ['old-step'] })]);
  const result = prepareFlowInsertion(source, target, 4, { getAction });
  const variable = result.issues.find(issue => issue.kind === 'variable');
  assert.deepEqual(variable.choices, [{ value: 'otherAnswer', label: 'otherAnswer' }]);
  const required = result.issues.find(issue => issue.kind === 'step');
  assert.ok(required.choices.some(choice => choice.value === 'other-answer'));
  assert.ok(!required.choices.some(choice => choice.value === 'first-answer'));
  const unbalanced = flow('Unfinished', [step('broken', 'if', { condition: 'TRUE' })]);
  assert.throws(() => prepareFlowInsertion(unbalanced, target, 4, { getAction }), /Finish the paths/);
});

test('same output name can be shared across sibling paths and reaches a common export', async () => {
  const target = flow('Parent', [
    step('question', 'choose-option', { options: 'Retail\nReferral' }),
    step('retail', 'if', { condition: 'answer = "Retail"' }),
    step('referral', 'else'),
    step('referral-book', 'create-workbook', { alias: 'Report' }),
    step('end', 'end-if'),
    step('export', 'export-workbook', { book: 'Report' }),
  ]);
  assert.ok(reviewPathReferences(target.steps, getAction).some(warning =>
    warning.stepId === 'export' && warning.message.includes('"Report"')));
  const source = flow('Retail flow', [step('retail-book', 'create-workbook', { alias: 'Report' })]);
  const plan = prepareFlowInsertion(source, target, 2, { getAction });
  assert.deepEqual(plan.issues, []);
  assert.equal(plan.steps[0].params.alias, 'Report');
  target.steps.splice(2, 0, ...plan.steps);
  assert.deepEqual(reviewPathReferences(target.steps, getAction), []);
  for (const choice of ['Retail', 'Referral']) {
    const result = await executeFlow(target, {}, { prompt: () => ({ value: choice }) });
    assert.equal(result.status, 'completed', result.message);
    assert.equal(result.outputs.length, 1);
  }
});

test('preserves default guided lookup outputs and warns about references limited to another path', () => {
  const report = step('book', 'create-workbook', { alias: 'Roster' });
  const lookup = step('lookup', 'match-bring-columns', { setupMode: 'guided', book: 'Roster' });
  const source = flow('Lookup routine', [
    report,
    lookup,
    step('decision', 'if', { condition: 'matchResult.unmatched > 0' }),
    step('end', 'end-if'),
  ]);
  const target = flow('Parent', [
    step('outside-lookup', 'match-bring-columns', { setupMode: 'guided' }),
  ]);
  const plan = prepareFlowInsertion(source, target, 1, { getAction });
  assert.equal(plan.steps[1].params.matchResult, 'matchResult_2');
  assert.equal(plan.steps[2].params.condition, 'matchResult_2.unmatched > 0');
  assert.ok(!plan.issues.some(issue => issue.name === 'comparison'), 'guided mode ignores hidden comparison workbook defaults');
  const warnings = reviewPathReferences([
    report,
    step('first', 'if', { condition: 'TRUE' }),
    lookup,
    step('other', 'else'),
    step('message', 'instructions', { title: 'Missing {{matchResult.unmatched}}' }, { dependsOn: ['lookup'] }),
    step('end', 'end-if'),
  ], getAction);
  assert.equal(warnings.length, 2);
  assert.ok(warnings.every(warning => warning.stepId === 'message'));
  assert.ok(warnings.some(warning => warning.message.includes('matchResult.unmatched')));
  assert.ok(warnings.some(warning => warning.message.includes('required earlier step')));
});

test('a scorecard reuses saved and JSON lookup flows in Retail, Referral and Both paths', async () => {
  const question = step('question', 'choose-option', {
    title: 'Which report are you building?', options: 'Retail\nReferral\nBoth', variable: 'reportType',
  });
  let marker = 0;
  const [retail, referral, both, done] = createDecisionSteps(() => `path-${++marker}`, question);
  const target = flow('Combined Scorecard', [
    step('roster', 'create-workbook', { alias: 'Scorecard', sheetName: 'Agents' }),
    step('names', 'paste-delimited', { book: 'Scorecard', sheet: 'Agents', destination: 'A1', values: 'Agent Name\nAda Lovelace\nGrace Hopper' }),
    question, retail, referral, both, done,
    step('save', 'export-workbook', { book: 'Scorecard', name: 'Scorecard' }),
  ]);
  const routine = (name, counts) => flow(`${name} routine`, [
    step('create-stats', 'create-workbook', { alias: 'Stats', sheetName: 'Weekly' }),
    step('load-stats', 'paste-delimited', {
      book: 'Stats', sheet: 'Weekly', destination: 'A1', values: `Rep Name\tCash Appointments\tConsumer Opportunities\n${counts}`,
    }),
    step('add-rate', 'match-bring-columns', {
      setupMode: 'guided', book: 'Scorecard', sheet: 'Agents', reportKey: pickedHeading('Agent Name'),
      statsBook: 'Stats', statsSheet: 'Weekly', statsKey: pickedHeading('Rep Name'),
      outputs: [{ mode: 'math', name: `${name} Cash Appointment Rate`, left: pickedHeading('Cash Appointments'),
        right: pickedHeading('Consumer Opportunities'), operator: 'divide', format: 'percent' }],
    }),
  ]);
  const saved = routine('Retail', 'Grace Hopper\t10\t20\nAda Lovelace\t24\t40');
  const imported = normalizeFlow(JSON.parse(JSON.stringify(routine('Referral', 'Ada Lovelace\t5\t20\nGrace Hopper\t0\t8'))));
  const addBefore = (source, boundary) => {
    const index = target.steps.indexOf(boundary);
    const { steps, errors } = prepareFlowInsertion(source, target, index, { getAction });
    assert.deepEqual(errors, []);
    target.steps.splice(index, 0, ...steps);
  };
  addBefore(saved, referral);
  addBefore(imported, both);
  addBefore(saved, done);
  addBefore(imported, done);
  const restored = normalizeFlow(JSON.parse(JSON.stringify(target)));
  assert.deepEqual(validateFlow(restored).errors, []);
  for (const [answer, headings, rates] of [
    ['Retail', ['Retail Cash Appointment Rate', null], [0.6, null, 0.5, null]],
    ['Referral', ['Referral Cash Appointment Rate', null], [0.25, null, 0, null]],
    ['Both', ['Retail Cash Appointment Rate', 'Referral Cash Appointment Rate'], [0.6, 0.25, 0.5, 0]],
  ]) {
    const result = await executeFlow(restored, {}, { prompt: () => ({ value: answer }) });
    assert.equal(result.status, 'completed', result.message);
    assert.equal(result.branchSelections[0].label, answer);
    const output = result.outputs[0];
    const workbook = await readWorkbook(output.bytes, output.name);
    const sheet = workbook.getWorksheet('Agents');
    assert.deepEqual(['B1', 'C1'].map(cell => sheet.getCell(cell).value), headings);
    assert.deepEqual(['B2', 'C2', 'B3', 'C3'].map(cell => sheet.getCell(cell).value), rates);
  }
});
