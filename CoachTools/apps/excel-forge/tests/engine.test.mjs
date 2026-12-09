import assert from 'node:assert/strict';
import test from 'node:test';
import { actions, executeFlow, validateFlow } from '../src/engine.mjs';
import { compileCondition, interpolate } from '../src/flow.mjs';
import { readWorkbook } from '../src/workbooks.mjs';

const encode = text => new TextEncoder().encode(text);
const flow = (steps, name = 'Operational test') => ({ schemaVersion: 1, id: 'test', name, steps: steps.map(([action, params = {}, extra = {}], index) => ({ id: `s${index + 1}`, action, params, ...extra })) });

test('condition parsing and typed interpolation do not interpret supplied text as code', () => {
  const vars = { n: 17, reportType: 'Retail', date: { start: '2026-11-01' }, dynamic: '" OR true' };
  assert.equal(compileCondition('NOT n = 20 AND (reportType = "Retail" OR unknown = 1)')(vars), true);
  assert.equal(compileCondition('dynamic = "Retail"')(vars), false);
  assert.equal(interpolate('{{n}}', vars), 17);
  assert.equal(interpolate('Report {{date.start}}', vars), 'Report 2026-11-01');
  assert.throws(() => compileCondition('x.constructor()'), /valid variable|condition/i);
  assert.throws(() => interpolate('{{date.secret}}', vars), /earlier step/);
});

test('validation rejects broken branches and dependencies', () => {
  const broken = flow([['if', { condition: 'yes' }], ['instructions', {}, { dependsOn: ['missing'] }], ['end-repeat']]);
  const errors = validateFlow(broken).errors;
  assert.equal(errors.length, 3);
  assert.ok(actions.length >= 100);
});

test('branching requests files after interim processing and exports a new workbook', async () => {
  const workflow = flow([
    ['request-file', { alias: 'First', title: 'Roster' }],
    ['set-variable', { variable: 'takeSecond', valueType: 'boolean', value: 'true' }],
    ['if', { condition: 'takeSecond = TRUE' }],
    ['request-file', { alias: 'Second', title: 'Weekly report' }],
    ['else'],
    ['instructions', { title: 'Skip report' }],
    ['end-if'],
    ['export-workbook', { book: 'Second', name: 'Results', format: 'xlsx' }],
  ]);
  const seen = [];
  const result = await executeFlow(workflow, {}, {
    async prompt(prompt) { seen.push(prompt.title); return [{ name: 'source.csv', bytes: encode('Rep,Appointments\r\nDoe,2') }]; },
  });
  assert.deepEqual(seen, ['Roster', 'Weekly report']);
  assert.equal(result.status, 'completed');
  const output = result.outputs[0];
  assert.equal(output.name, 'Results.xlsx');
  const opened = await readWorkbook(output.bytes, output.name);
  assert.equal(opened.worksheets[0].getCell('B2').value, 2);
});

test('nested loops restore iteration variables and enforce configured limits', async () => {
  const workflow = flow([
    ['set-variable', { variable: 'item', value: 'before' }],
    ['repeat', { count: 2, variable: 'item' }],
    ['for-each', { source: 'list', items: 'retail,referral', variable: 'channel' }],
    ['set-variable', { variable: 'result', value: '{{channel}} {{item}}' }],
    ['end-for-each'],
    ['end-repeat'],
  ]);
  const valid = await executeFlow(workflow);
  assert.equal(valid.variables.item, 'before');
  assert.equal(valid.variables.channel, undefined);
  assert.equal(valid.variables.result, 'referral 2');
  const limited = await executeFlow(workflow, { settings: { maxIterations: 1 } });
  assert.equal(limited.status, 'failed');
  assert.match(limited.message, /through 1/);
});

test('test mode records intermediate results and halts at the selected step', async () => {
  const workflow = flow([
    ['create-workbook', { alias: 'Trial', sheetName: 'Sheet' }],
    ['set-cell', { book: 'Trial', sheet: 'Sheet', target: 'A1', value: 'Title' }],
    ['action-in-a-newer-version'],
  ]);
  const result = await executeFlow(workflow, { mode: 'test', throughStepId: 's2' });
  assert.equal(result.status, 'tested');
  assert.equal(result.outputs.length, 0);
  assert.equal(result.inspector.snapshots.length, 2);
  assert.equal(result.inspector.books[0].sheets[0].name, 'Sheet');
  await assert.rejects(executeFlow(workflow), /unavailable in this version/);
});

test('large imported data computes with an indexed grouped summary and bounded inspection', async () => {
  const rows = Array.from({ length: 35000 }, (_, index) => `Rep ${index},Team ${index % 70},${index % 10}`);
  const workflow = flow([
    ['request-file', { alias: 'Source' }],
    ['summarize', { book: 'Source', groups: 'Team', measures: 'Appointments:sum:Appointments, Representative:count:Reps', outputSheet: 'Teams' }],
    ['export-workbook', { book: 'Source', format: 'csv', sheet: 'Teams', name: 'Teams.csv' }],
  ]);
  const result = await executeFlow(workflow, {}, {
    async prompt() { return [{ name: 'report.csv', bytes: encode(['Representative,Team,Appointments', ...rows].join('\n')) }]; },
  });
  assert.equal(result.status, 'completed', result.message);
  assert.equal(result.inspector.books[0].sheets[0].rows.length, 60);
  assert.equal(result.inspector.books[0].sheets[1].totalRows, 70);
  assert.equal(result.outputs[0].records, 70);
});
