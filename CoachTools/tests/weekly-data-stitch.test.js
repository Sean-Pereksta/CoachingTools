'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { create, headerDelimiter } = require('../shared/weekly-data-stitch.js');
const core = require('../shared/weekly-data-builder-core.js');
const { parseDelimited, analyze } = require('../shared/weekly-data-builder-core.js');

// Output stays sparse when a later source contributes additional columns.
const values = batch => batch.rows.map(row => batch.header.map((_, i) => row[i] ?? ''));

test('finds ordered whole-cell names deep in a report, with gaps and no KPI fields', () => {
  const batch = create(['Ticket ID', 'Status', 'Last update']);
  const input = [
    ...Array.from({ length: 400 }, () => ['Report title']),
    ['Prior Ticket ID', 'Status', 'Last update'],
    ['  Ticket\u00a0 ID ', 'Team', 'STATUS', 'Last Update'],
    ['001', 'North', 'Open', 0],
    [' ', ''],
    ['001', 'North', 'Open', 0]
  ];
  const original = structuredClone(input);
  assert.deepEqual(batch.add(input), { headerRow: 402, added: 2, repeated: 0, blanks: 1, newColumns: 4, message: '' });
  assert.deepEqual(input, original);
  assert.deepEqual(batch.header, ['Ticket ID', 'Team', 'STATUS', 'Last Update']);
  assert.deepEqual(batch.rows, [input[402], input[404]]);
});

test('realigns each repeated header and adds extra columns without shifting earlier records', () => {
  const batch = create(['Team', 'ID']);
  const first = parseDelimited('Team,ID,Notes\nAlpha,001,"two, words"\nNotes,team,ID\n"two\nlines",Beta,002').rows;
  assert.equal(batch.add(first).repeated, 1);
  const second = parseDelimited('Title\nTEAM\tStatus\tID\nGamma\t0\t003').rows;
  assert.equal(batch.add(second).newColumns, 1);
  assert.deepEqual(batch.header, ['Team', 'ID', 'Notes', 'Status']);
  assert.deepEqual(values(batch), [
    ['Alpha', '001', 'two, words', ''],
    ['Beta', '002', 'two\nlines', ''],
    ['Gamma', '003', '', '0']
  ]);
});

test('resolves grouped appointment metrics without changing raw header matching or repeated data', () => {
  const batch = create(['Name', 'Opportunities', 'Appointments']);
  const header = ['Name', 'Opportunities', 'Appointments', 'Opportunities', 'Appointments', 'Insurance Appointments'];
  const report = batch.add([
    ['', 'Commercial', '', 'Consumer', '', 'Insurance'], [], ['Daily report'], header,
    ['A', 6, 3, 9, 7, 4], header, ['B', 8, 2, 10, 4, 3],
    ['', 'Consumer', '', 'Commercial', '', 'Insurance'], header, ['C', 8, 5, 4, 1, 3]
  ]);
  assert.equal(report.headerRow, 4);
  assert.equal(report.added, 3);
  assert.deepEqual(batch.header, ['Name', 'Commercial Opportunities', 'Commercial Appointments',
    'Consumer Opportunities', 'Consumer Appointments', 'Insurance Appointments']);
  assert.deepEqual(values(batch), [['A', 6, 3, 9, 7, 4], ['B', 8, 2, 10, 4, 3], ['C', 4, 1, 8, 5, 3]]);
  const analysis = analyze([batch.header, ...batch.rows], 'appointments');
  assert.equal(analysis.keys.get('consumer.opportunities').index, 3);
  assert.equal(analysis.keys.get('commercial.appointments').index, 2);
});

test('segment words in generic records are not group headings for the next table', () => {
  const batch = create(['ID', 'Appointments']);
  const header = ['ID', 'Appointments', 'Notes'];
  batch.add([header, ['one', 'Consumer', 'Insurance'], ['Commercial'], header, ['two', 4, '']]);
  assert.deepEqual(batch.header, header);
  assert.deepEqual(batch.rows, [['one', 'Consumer', 'Insurance'], ['Commercial'], ['two', 4, '']]);
});

test('keeps duplicate labels, populated unlabeled cells and overflow through shifted layouts', () => {
  const batch = create(['ID', 'Count']);
  batch.add([['', 'ID', 'Count', '', 'Count'], ['', 'A', 0, false, 1, 'extra']]);
  batch.add([['ID', 'count', '', 'COUNT'], ['B', 2, 'side', 3, 'tail']]);
  assert.deepEqual(batch.header, ['ID', 'Count', 'Column D', 'Count', 'Column F']);
  assert.deepEqual(values(batch), [['A', 0, false, 1, 'extra'], ['B', 2, 'side', 3, 'tail']]);
});

test('header cells disambiguate delimiter-heavy titles, names and amounts in a text report', () => {
  const sample = 'Title, detail\n'.repeat(40) + '"Name"\tAmount\n' + 'Rep, One\t1,654\n'.repeat(45);
  const keys = ['NAME','Amount'];
  assert.equal(headerDelimiter(core, sample, keys), '\t');
  assert.equal(headerDelimiter(core, 'sep=;\nName;Amount', keys), undefined);
  assert.equal(headerDelimiter(core, '"Last, First";Amount\nA;1', ['Last, First','Amount']), ';');
  assert.equal(headerDelimiter(core, 'Random values\nName|Missing\nA|1', keys), undefined);
  const batch = create(keys);
  assert.equal(batch.add(parseDelimited(sample, headerDelimiter(core, sample, keys)).rows).added, 45);
  assert.deepEqual(batch.rows[44], ['Rep, One','1,654']);
});

test('unlabeled three- and four-column Opportunity identities align before weekly handoff', () => {
  const batch = create(['Opportunities', 'Appointments']);
  batch.add([['', '', '', 'Consumer'], ['', '', '', 'Opportunities', 'Appointments'], ['A', 'One', 'Week 1', '4', '2']]);
  batch.add([['', '', '', '', 'Consumer'], ['', '', '', '', 'Opportunities', 'Appointments'], ['M', 'B', 'Two', 'Week 2', '5', '3']]);
  assert.deepEqual(batch.header, ['Coach','Name','Period','Consumer Opportunities','Consumer Appointments','Manager']);
  assert.deepEqual(values(batch), [['A','One','Week 1','4','2',''], ['B','Two','Week 2','5','3','M']]);
  const appointmentRows = [batch.header, ...values(batch)];
  assert.deepEqual(analyze(appointmentRows,'appointments').periods, ['Week 1', 'Week 2']);
  assert.throws(() => core.assemble({appointmentRows, date:'2026-12-12'}), /one source period/);
  const week = core.assemble({appointmentRows, date:'2026-12-12', options:{appointmentPeriod:'Week 2'}});
  assert.equal(week.newRows.length, 1);
  assert.equal(week.newRows[0][week.header.indexOf('Name')], 'Two');
  assert.equal(week.newRows[0][week.header.indexOf('Consumer Appointments')], '3');
});

test('skips a wrong-order block and resumes only at a valid header', () => {
  const batch = create(['A', 'B']);
  const report = batch.add([['A', 'B'], [1, 2], ['B', 'A'], [3, 4], ['A', 'B'], [5, 6]]);
  assert.equal(report.added, 2);
  assert.match(report.message, /Skipped 1/);
  assert.deepEqual(batch.rows, [[1, 2], [5, 6]]);
});

test('rejects invalid keys and leaves existing data untouched for empty, unmatched and failed sources', () => {
  for (const invalid of [[], ['A'], ['A', '  ']]) assert.throws(() => create(invalid), /two nonblank/);
  const batch = create(['A', 'B']);
  batch.add([['A', 'B'], ['ok', 7]]);
  assert.match(batch.add([['B', 'A', 'Extra'], [2, 3, 4]]).message, /different order/);
  assert.equal(batch.add([['AA', 'B']]).headerRow, null);
  assert.equal(batch.add([['A', 'Extra', 'B'], []]).added, 0);
  assert.throws(() => batch.add([['A', 'B', 'Extra'], [1, 2, 3], null]), /row 3/);
  assert.deepEqual(batch.header, ['A', 'B']);
  assert.deepEqual(batch.rows, [['ok', 7]]);
});

test('asynchronous imports yield, can be stopped before commit, and agree with synchronous results', async () => {
  const batch = create(['A', 'B']), sync = create(['A', 'B']);
  const input = [['A', 'B'], ...Array.from({ length: 20000 }, (_, i) => [i, i * 2])];
  const progress = [];
  await assert.rejects(batch.addAsync(input, (done, total) => {
    progress.push(done);
    if (done === total) throw new Error('Stopped');
  }), /Stopped/);
  assert.ok(progress.length > 1);
  assert.deepEqual(batch.header, []);
  assert.deepEqual(batch.rows, []);
  assert.deepEqual(await batch.addAsync(input), sync.add(input));
  assert.deepEqual(batch.header, sync.header);
  assert.deepEqual(batch.rows, sync.rows);
});
