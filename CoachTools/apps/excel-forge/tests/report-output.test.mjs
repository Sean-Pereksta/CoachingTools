import assert from 'node:assert/strict';
import test from 'node:test';
import { executeFlow } from '../src/engine.mjs';
import { reportOutputActions } from '../src/report-output.mjs';
import { createWorkbook, readWorkbook, writeWorkbook } from '../src/workbooks.mjs';
import { XlsxArchive } from '../src/xlsx-zip.mjs';

function setup() {
  const books = new Map();
  const files = [];
  const warnings = [];
  const ctx = {
    vars: Object.create(null), data: Object.create(null),
    book(alias) { assert.ok(books.has(alias), `Unknown workbook ${alias}`); return books.get(alias); },
    sheet(alias, name) { return name ? ctx.book(alias).getWorksheet(name) : ctx.book(alias).worksheets[0]; },
    record() {}, emit(file) { files.push(file); }, warn(message) { warnings.push(message); },
  };
  const run = (id, params) => {
    const action = reportOutputActions.find(action => action.id === id);
    return action.run(ctx, { ...Object.fromEntries(action.fields.map(field => [field.key, field.default])), ...params });
  };
  return { books, ctx, files, warnings, run };
}

function makeMaster() {
  const book = createWorkbook();
  book.addWorksheet('Cover').addRow(['Weekly report']);
  const sheet = book.addWorksheet('History');
  sheet.getCell('A3').value = 'Keep this column alone';
  sheet.getRow(3).getCell(2).value = 'Rep ID';
  sheet.getRow(3).getCell(3).value = 'Week Ending';
  sheet.getRow(3).getCell(4).value = 'Cash Appointment Rate';
  sheet.getRow(3).getCell(5).value = 'Comment';
  sheet.getCell('F4').value = 'Adjacent data';
  sheet.getCell('B4').value = '001';
  sheet.getCell('C4').value = new Date('2026-12-04T00:00:00Z');
  sheet.getCell('D4').value = 0.7;
  sheet.getCell('D4').numFmt = '0.0%';
  sheet.getCell('E4').value = 'Keep';
  sheet.getCell('B5').value = 'Total';
  sheet.getCell('D5').value = { formula: 'SUM(D4:D4)', result: 0.7 };
  sheet.getCell('D5').font = { bold: true };
  sheet.addTable({ name: 'WeeklyMaster', ref: 'B3:E5', totalsRow: true, columns: [{}, {}, { totalsRowFormula: 'SUM(D4:D4)' }] });
  return { book, sheet };
}

test('master upsert discovers the native table, keeps blanks and IDs, expands totals, and remains safe on a second run', async () => {
  const { books, ctx, run } = setup();
  const { book, sheet } = makeMaster();
  books.set('master', book);
  ctx.data.weekly = {
    headers: ['Employee ID', 'Week Ending', 'Rate', 'Comment'], rowNumbers: [8, 9, 12, 15, 22],
    rows: [['001', '12/04/2026', 0, null], ['002', '2026-12-04', null, 'New'],
      ['003', '2026-12-04', 0.3, null], ['003', '2026-12-04', 0.9, 'Duplicate'], [null, '2026-12-04', 0.4, null]],
  };
  const params = { sourceData: 'weekly', keys: [{ source: 'Employee ID', destination: 'Rep ID' }, 'Week Ending'],
    columns: ['Rate => Cash Appointment Rate', 'Comment'], reviewData: 'upsertReview' };
  assert.match(run('update-master-report', params), /1 inserted · 1 updated · 0 unchanged · 3 flagged/);
  assert.deepEqual(ctx.vars.masterUpdate, { inserted: 1, updated: 1, unchanged: 0, flagged: 3 });
  assert.deepEqual(ctx.data.upsertReview.rows.map(row => row.slice(1, 3)), [[12, 'Duplicate incoming key'], [15, 'Duplicate incoming key'], [22, 'Missing incoming key']]);
  assert.equal(sheet.getCell('B5').value, '002');
  assert.equal(sheet.getCell('D4').value, 0);
  assert.equal(sheet.getCell('D5').value, null);
  assert.equal(sheet.getCell('D5').numFmt, '0.0%');
  assert.equal(sheet.getCell('E4').value, 'Keep');
  assert.equal(sheet.getCell('F4').value, 'Adjacent data');
  assert.equal(sheet.getCell('A3').value, 'Keep this column alone');
  assert.deepEqual(sheet.getCell('D6').value, { formula: 'SUM(D4:D5)' });
  assert.equal(sheet.getTable('WeeklyMaster').ref, 'B3:E6');
  assert.equal(sheet.getTable('WeeklyMaster').autoFilter, 'B3:E5');
  assert.equal(sheet.getTable('WeeklyMaster').columns[2].totalsRowFormula, 'SUM(D4:D5)');
  const restored = await readWorkbook(await writeWorkbook(book), 'master.xlsx');
  books.set('master', restored);
  run('update-master-report', { ...params, destTable: 'WeeklyMaster' });
  assert.deepEqual(ctx.vars.masterUpdate, { inserted: 0, updated: 0, unchanged: 2, flagged: 3 });
  assert.equal(restored.getWorksheet('History').getTable('WeeklyMaster').ref, 'B3:E6');
  run('update-master-report', { ...params, blankPolicy: 'clear' });
  assert.deepEqual(ctx.vars.masterUpdate, { inserted: 0, updated: 1, unchanged: 1, flagged: 3 });
  assert.equal(restored.getWorksheet('History').getCell('E4').value, null);
});

test('master reports flag duplicate destination matches and protect surrounding cells when expansion is blocked', () => {
  const { books, ctx, run } = setup();
  const { book, sheet } = makeMaster();
  books.set('master', book);
  ctx.data.weekly = { headers: ['Rep ID', 'Week Ending', 'Cash Appointment Rate'], rows: [['001', '2026-12-04', 0], ['002', '2026-12-04', 0.4]] };
  sheet.getCell('B6').value = 'Existing note below the table';
  assert.throws(() => run('update-master-report', { sourceData: 'weekly' }), /no room.*B6/i);
  assert.equal(sheet.getCell('D4').value, 0.7);
  assert.equal(sheet.getCell('B6').value, 'Existing note below the table');
  assert.equal(sheet.getTable('WeeklyMaster').ref, 'B3:E5');

  const plain = book.addWorksheet('Plain');
  plain.addRow(['Plain worksheet title']);
  plain.addRow([]);
  plain.addRow(['Rep ID', 'Week Ending', 'Cash Appointment Rate']);
  plain.addRow(['001', '2026-12-04', 0.7]);
  plain.addRow(['001', '2026-12-04', 0.6]);
  run('update-master-report', { sourceData: 'weekly', destSheet: 'Plain', reviewData: 'review' });
  assert.equal(plain.getCell('A6').value, '002');
  assert.equal(plain.getCell('C4').value, 0.7);
  assert.equal(plain.getCell('C5').value, 0.6);
  assert.deepEqual(ctx.vars.masterUpdate, { inserted: 1, updated: 0, unchanged: 0, flagged: 3 });
  assert.deepEqual(ctx.data.review.rows.map(row => row[2]), ['Duplicate master key', 'Duplicate master key', 'Matches multiple master rows']);
});

test('report packages partition by supervisor, resolve names, and preserve workbook values and layout', async () => {
  const { ctx, files, run } = setup();
  ctx.data.scorecard = { headers: ['Rep ID', 'Supervisor', 'Week Ending', 'Cash Appointment Rate'], rows: [
    ['001', 'A/B', '2026-12-04', 0], ['002', 'a/b', '2026-12-04', null],
    ['003', 'A-B', '2026-12-04', 0.65], ['004', null, '2026-12-04', 0.75],
  ] };
  const options = {
    sourceData: 'scorecard', groups: ['Supervisor'], outputSheet: 'Scorecard', skipUnassigned: true,
    filename: 'Weekly Scorecard - {group} - {Week Ending}', zipName: 'Supervisor Package.zip',
    columns: ['Rep ID', { source: 'Cash Appointment Rate', name: 'Appointment Rate' }],
    formats: [{ column: 'Appointment Rate', format: '0.0%' }],
  };
  await run('export-report-package', options);
  assert.equal(files.length, 1);
  assert.equal(files[0].name, 'Supervisor Package.zip');
  assert.equal(files[0].records, 3);
  const zip = new XlsxArchive(files[0].bytes);
  const base = 'Weekly Scorecard - A-B - 2026-12-04';
  assert.deepEqual([...zip.entries.keys()], [`${base}.xlsx`, `${base} (2).xlsx`]);
  const workbook = await readWorkbook(await zip.read(`${base}.xlsx`), `${base}.xlsx`);
  const sheet = workbook.getWorksheet('Scorecard');
  assert.deepEqual(sheet.getRow(1).values.slice(1), ['Rep ID', 'Appointment Rate']);
  assert.equal(sheet.getCell('A2').value, '001');
  assert.equal(sheet.getCell('B2').value, 0);
  assert.equal(sheet.getCell('B2').numFmt, '0.0%');
  assert.equal(sheet.getCell('B3').value, null);
  assert.equal(sheet.getTable('ReportData').autoFilter, 'A1:B3');
  assert.equal(sheet.views[0].ySplit, 1);
  await run('export-report-package', { ...options, format: 'xlsx', layout: 'simple' });
  assert.deepEqual(files.slice(1).map(file => file.name), [...zip.entries.keys()]);
  const simple = await readWorkbook(files[1].bytes, files[1].name);
  assert.equal(simple.getWorksheet('Scorecard').tables.length, 0);
  assert.equal(simple.getWorksheet('Scorecard').getCell('B2').numFmt, '0.0%');
});

test('prepared percentage formatting follows a renamed output column and formats a measured zero', async () => {
  const report = { name: 'weekly.csv', bytes: new TextEncoder().encode('Weekly report\nRep ID,Supervisor,Rate\n001,Jules,0%\n002,Jules,\n') };
  const flow = { schemaVersion: 1, name: 'Prepared percentage package', steps: [
    { id: 'load', action: 'request-file', params: { alias: 'weekly' } },
    { id: 'prepare', action: 'prepare-report', params: { book: 'weekly', outputData: 'prepared', columns: [
      { source: 'Rep ID', type: 'text' }, { source: 'Supervisor' }, { source: 'Rate', type: 'percent' },
    ] } },
    { id: 'output', action: 'export-report-package', params: {
      sourceData: 'prepared', format: 'xlsx', outputSheet: 'Scorecard', columns: 'Rep ID, Rate => Cash Appointment Rate',
    } },
  ] };
  const result = await executeFlow(flow, {}, { prompt: () => [report] });
  assert.equal(result.status, 'completed', result.message);
  const [file] = result.outputs;
  const workbook = await readWorkbook(file.bytes, file.name);
  const sheet = workbook.getWorksheet('Scorecard');
  assert.equal(sheet.getCell('B2').value, 0);
  assert.equal(sheet.getCell('B2').numFmt, '0.0%');
  assert.equal(sheet.getCell('B3').value, null);
});
