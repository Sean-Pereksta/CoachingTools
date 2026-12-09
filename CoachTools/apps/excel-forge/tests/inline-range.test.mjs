import assert from 'node:assert/strict';
import test from 'node:test';
import { executeFlow } from '../src/engine.mjs';
import { createWorkbook, readWorkbook, writeWorkbook } from '../src/workbooks.mjs';

const excludeMarked = [{ source: 'column', column: 'Exclude', operator: 'is-true' }];

async function run(sheets, steps, answer = () => { throw new Error('Unexpected prompt.'); }) {
  const workbook = createWorkbook();
  for (const [name, rows] of Object.entries(sheets)) workbook.addWorksheet(name).addRows(rows);
  const input = { name: 'original.xlsx', bytes: await writeWorkbook(workbook) };
  const flow = {
    id: 'inline-range-test', name: 'Inline range test', schemaVersion: 1,
    steps: [
      ['request-file', { alias: 'Input' }], ...steps, ['export-workbook', { book: 'Input', name: 'Report' }],
    ].map(([action, params], index) => ({ action, params, id: String(index) })),
  };
  const result = await executeFlow(flow, {}, { prompt: request => request.kind === 'files' ? [input] : answer(request) });
  if (result.status !== 'completed') return { result };
  const [output] = result.outputs;
  return { result, workbook: await readWorkbook(output.bytes, output.name) };
}

test('an inline wording search creates a native Excel table at an offset and stops at the first blank', async () => {
  const { result, workbook } = await run({ Report: [
    ['Weekly report'], [], ['Team Results', 'Representative', 'Score'],
    ['', 'Alice', 0], ['', 'Ben', 9], ['', null, 'Footer outside the table'], ['', 'Ignored', 17],
  ] }, [['native-table', {
    book: 'Input', name: 'TeamResults', range: '{{unusedAddress}}',
    rangePicker: { mode: 'find', text: 'Team Results', columnOffset: 1, width: 2, heightMode: 'first-column-blank' },
  }]]);

  assert.equal(result.status, 'completed', result.message);
  const sheet = workbook.getWorksheet('Report');
  assert.equal(sheet.getTable('TeamResults').ref, 'B3:C5');
  assert.equal(sheet.getCell('C4').value, 0);
  assert.equal(sheet.getCell('C6').value, 'Footer outside the table');
});

test('an inline formula preserves TRUE rows, writes numeric zeroes and keeps its original relative anchor', async () => {
  const { result, workbook } = await run({ Report: [
    ['Multiplier', 'Score', 'Exclude'], [10, 4, true], [11, 0, false], [12, 5], [13, 9, 'TRUE'],
  ] }, [['formula.apply', {
    book: 'Input', formula: '=A2*{value}', mode: 'cached', allowOverwrite: true, eligible: 'number',
    rangePicker: {
      mode: 'find', anchor: 'fixed-cell', cell: 'B2', text: '{{unusedWording}}', width: 1,
      heightMode: 'first-column-blank', excludeRules: excludeMarked,
    },
  }]]);

  assert.equal(result.status, 'completed', result.message);
  const sheet = workbook.getWorksheet('Report');
  assert.equal(sheet.getCell('B2').value, 4);
  assert.deepEqual(sheet.getCell('B3').value, { formula: 'A3*0', result: 0 });
  assert.deepEqual(sheet.getCell('B4').value, { formula: 'A4*5', result: 60 });
  assert.equal(sheet.getCell('B5').value, 9);
});

test('saved range selections can clean and format specific cells without editing excluded cells', async () => {
  const { result, workbook } = await run({ Report: [
    ['Value', 'Exclude'], ['  Alpha  ', false], ['  Keep  ', true], ['  Bravo  ', false],
  ] }, [
    ['find-cell-range', { book: 'Input', anchor: 'fixed-cell', cell: 'A2', width: 1, excludeRules: excludeMarked, store: 'selectedValues' }],
    ['trim-text', { book: 'Input', rangePicker: { mode: 'saved', selection: 'selectedValues' } }],
    ['format-fill', { book: 'Input', rangePicker: { mode: 'saved', selection: 'selectedValues' }, color: '#AEC8EF' }],
  ]);

  assert.equal(result.status, 'completed', result.message);
  assert.equal(result.variables.selectedValues, 'A2:A2,A4:A4');
  const sheet = workbook.getWorksheet('Report');
  assert.equal(sheet.getCell('A2').value, 'Alpha');
  assert.equal(sheet.getCell('A3').value, '  Keep  ');
  assert.equal(sheet.getCell('A4').value, 'Bravo');
  assert.equal(sheet.getCell('A2').fill.fgColor.argb, 'FFAEC8EF');
  assert.equal(sheet.getCell('A3').fill, undefined);
  assert.equal(sheet.getCell('A4').fill.fgColor.argb, 'FFAEC8EF');
});

test('Copy Range prompts for one included area when a saved selection has gaps', async () => {
  const steps = [
    ['find-cell-range', { book: 'Input', anchor: 'fixed-cell', cell: 'A2', width: 1, excludeRules: excludeMarked }],
    ['copy-range', { book: 'Input', rangePicker: { mode: 'saved', selection: 'foundRange' }, destination: 'C2' }],
  ];
  const sheets = { Report: [['Value', 'Exclude'], [0, false], [1, true], [2, false], [3, false]] };
  const { result, workbook } = await run(sheets, steps, prompt => {
    assert.match(prompt.title, /Resolve range/);
    assert.deepEqual(prompt.fields[0].options, ['A2:A2', 'A4:A5']);
    return { selection: 'A4:A5' };
  });

  assert.equal(result.status, 'completed', result.message);
  const sheet = workbook.getWorksheet('Report');
  assert.equal(sheet.getCell('C2').value, 2);
  assert.equal(sheet.getCell('C3').value, 3);
  assert.equal(sheet.getCell('C4').value, null);
  const rejected = await run(sheets, steps, () => ({ selection: 'A2:A5' }));
  assert.equal(rejected.result.status, 'failed');
  assert.match(rejected.result.message, /included rectangles/);
});

test('a table can use a manually resolved rectangle across included areas', async () => {
  const { result, workbook } = await run({ Report: [
    ['Representative', 'Score', 'Comments'], ['Alice', 4, 'Excluded'],
  ] }, [['native-table', {
    book: 'Input', name: 'TeamResults',
    rangePicker: { mode: 'find', anchor: 'fixed-cell', cell: 'A1', width: 3, height: 2, heightMode: 'fixed', excludeRanges: 'C2' },
  }]], prompt => {
    assert.match(prompt.title, /Resolve range/);
    return { address: 'A1:B2' };
  });

  assert.equal(result.status, 'completed', result.message);
  const sheet = workbook.getWorksheet('Report');
  assert.equal(sheet.getTable('TeamResults').ref, 'A1:B2');
  assert.equal(sheet.getCell('C2').value, 'Excluded');
});
