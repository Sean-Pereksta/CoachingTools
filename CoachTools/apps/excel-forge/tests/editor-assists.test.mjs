import test from 'node:test';
import assert from 'node:assert/strict';
import { actionSummary, applyInitialInputs, editorParams, priorInputContext, priorSelections, sampleFindOptions, sampleSelection } from '../src/editor-assists.mjs';
import { normalizeFlow, saveActionPreset, workspace } from '../src/editor-storage.mjs';
import { snapshotSamples } from '../src/sample-range-editor.mjs';

test('editor takes the prior output as an editable input, and finds earlier saved selections', () => {
  const steps = [
    { action: 'request-file', params: { alias: 'Retail Weekly' } },
    { action: 'find-cell-range', params: { book: 'Retail Weekly', sheet: 'Data', store: 'results', excludeRules: [{ operator: 'is-true' }] } },
    { action: 'find-cell-range', enabled: false, params: { store: 'ignored' } },
  ];
  assert.deepEqual(priorSelections(steps), [{ name: 'results', book: 'Retail Weekly', sheet: 'Data', filtered: true }]);
  assert.deepEqual(priorInputContext(steps, () => undefined), { book: 'Retail Weekly', sheet: 'Data', selection: 'results' });
  steps.push({ action: 'prepare-report', params: { book: 'Retail Weekly', sheet: 'Data', outputBook: 'Scorecard', outputSheet: 'Ready', outputData: 'weekly' } });
  const previous = priorInputContext(steps, () => undefined);
  const action = { fields: [{ key: 'book', default: 'Input' }, { key: 'sheet', default: '' }, { key: 'sourceData', default: '' }, { key: 'range', default: 'A1:B2' }] };
  assert.deepEqual(applyInitialInputs(editorParams(action), action, previous),
    { book: 'Scorecard', sheet: 'Ready', sourceData: 'weekly', range: 'A1:B2' });
});

test('sample selection keeps real coordinates and builds a movable wording-based rectangle', () => {
  const [sample] = snapshotSamples({ books: [{ alias: 'Input', sheets: [{ name: 'Report', headers: ['Column 1', 'Column 2'], firstRow: [0, false], rows: [['Title', 'Team Results']] }] }] });
  assert.equal(sample.value(1, 1), 0);
  assert.equal(sample.value(1, 2), false);
  const range = sampleSelection({ row: 8, col: 4 }, { row: 2, col: 1 });
  assert.equal(range.address, 'A2:D8');
  const options = sampleFindOptions(range, { row: 2, col: 2 }, sample.value(2, 2), { mode: 'address', excludeRules: [{ operator: 'is-true' }] });
  assert.deepEqual(options, {
    anchor: 'cell-text', text: 'Team Results', match: 'exact', occurrence: 'unique', searchRange: 'used',
    rowOffset: 0, columnOffset: -1, widthMode: 'fixed', width: 4, heightMode: 'fixed', height: 7,
    excludeRules: [{ operator: 'is-true' }],
  });
  assert.match(actionSummary({ action: 'formula.apply', params: { book: 'Input', sheet: 'Report', rangePicker: { mode: 'find', ...options } } }, undefined), /Team Results.*Input \/ Report/);
});

test('presets preserve reusable action options and ignore older workspaces without presets', () => {
  const storage = globalThis.localStorage;
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => '{"flows":[],"settings":{"theme":"dark"}}' } });
    const data = workspace();
    assert.deepEqual(data.presets, []);
    assert.equal(data.settings.theme, 'dark');
    const values = { headerRow: 0, columns: [{ source: 'Agent ID', name: 'Rep ID', type: 'text' }] };
    const preset = saveActionPreset(data, 'prepare-report', ' Retail Weekly ', values);
    values.columns[0].name = 'Changed';
    assert.equal(preset.params.columns[0].name, 'Rep ID');
    assert.throws(() => saveActionPreset(data, 'prepare-report', 'retail weekly', values), /already exists/);
    const updated = saveActionPreset(data, 'prepare-report', 'Retail', preset.params, preset.id);
    assert.equal(data.presets.length, 1);
    assert.equal(updated.name, 'Retail');
    const [step] = normalizeFlow({ schemaVersion: 1, steps: [{ action: 'prepare-report', params: preset.params }] }, { importFlow: true }).steps;
    assert.deepEqual(step.params, preset.params);
  } finally {
    if (storage === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  }
});
