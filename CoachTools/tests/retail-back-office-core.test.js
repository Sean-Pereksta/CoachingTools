'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../shared/retail-back-office-core.js');
const { createLibrary } = require('../shared/retail-back-office-rule-library.js');

const workbook = {
  kind: 'workbook', workbookContains: 'Roster', sheetName: 'Lane', sheetMode: 'contains',
  fields: { name: { mode: 'cell', cell: 'A2' } }
};
const allFields = {
  ...workbook, workbookContains: 'Metrics',
  fields: {
    ...workbook.fields, value: { mode: 'cell', cell: 'B2' }, numerator: 'C', denominator: 'D',
    text: 'E', date: 'F'
  }
};
const stat = (id, options = {}) => ({ ...core.createStat(allFields), id, name: id, ...options });
const team = (id, stats) => ({ ...core.createTeam(workbook), id, name: id, statIds: stats });
const named = names => names.map(name => ({ name }));

test('reopens earlier saved reports as rule sets and stores settings without source rows', () => {
  const original = core.normalizeConfig({
    ...core.createConfig(), name: 'Monthly Back Office', teams: [team('East', ['Quality'])], stats: [stat('Quality')]
  });
  const key = 'coachtools.retailBackOfficeAllstar.library.v1';
  const data = new Map([[key, JSON.stringify({ reports: [original], selectedId: original.id })]]);
  const storage = { getItem: name => data.get(name) ?? null, setItem: (name, value) => data.set(name, value) };
  const library = createLibrary(() => storage);
  assert.deepEqual(library.read(), { reports: [original], selectedId: original.id });

  const draft = { ...core.createConfig(), name: 'Draft', uploadedRows: [{ name: 'Example person' }] };
  assert.equal(library.save(draft).selectedId, draft.id);
  const reopened = createLibrary(() => storage);
  assert.equal(reopened.read().reports.length, 2);
  assert.equal(data.get(key).includes('Example person'), false);

  reopened.save({ ...original, name: 'Updated Back Office', stats: [stat('Quality', { rankMultiplier: 2 })] });
  assert.equal(library.select(draft.id).reports.find(report => report.id === original.id).stats[0].rankMultiplier, 2);
  assert.equal(library.remove(draft.id).selectedId, '');
  assert.equal(reopened.read().reports[0].name, 'Updated Back Office');
});

test('a rule library write failure leaves the previously saved profiles available', () => {
  const original = core.createConfig();
  const saved = JSON.stringify({ reports: [original], selectedId: original.id });
  const storage = {
    getItem: () => saved,
    setItem() { throw new Error('Storage is full'); }
  };
  const library = createLibrary(() => storage);
  assert.throws(() => library.save({ ...original, name: 'Unsaved update' }), /Storage is full/);
  assert.deepEqual(library.read(), { reports: [original], selectedId: original.id });
});

test('saves the mapping and preserves incomplete drafts without retaining source data', () => {
  const source = {
    ...allFields, history: false, notASetting: 'discarded',
    fields: {
      ...allFields.fields,
      value: { mode: 'cell', cell: 'B2', stop: 'sheet' },
      date: { mode: 'header', range: 'A1:Z20', header: 'Date', headerMatch: 'contains', stop: 'count', count: 30 }
    }
  };
  const raw = {
    ...core.createConfig(), teams: [team('East', ['Quality'])],
    stats: [stat('Quality', { source, dateMode: 'run', format: 'percent' }), core.createStat()]
  };
  const config = core.normalizeConfig(JSON.parse(JSON.stringify(raw)));
  assert.equal(config.stats[0].source.fields.value.stop, 'sheet');
  assert.deepEqual(config.stats[0].source.fields.date, {
    mode: 'header', cell: '', range: 'A1:Z20', header: 'Date', headerMatch: 'contains', stop: 'count', count: 30
  });
  assert.equal(config.stats[0].source.history, false);
  assert.equal(config.stats[0].source.notASetting, undefined);
  assert.equal(config.stats[0].format, 'percent');
  assert.equal(config.teams[0].source.sheetMode, 'contains');
  assert.deepEqual(core.validateConfig(config), []);
  assert.throws(() => core.normalizeConfig({ ...raw, version: 42 }), /version/);
  assert.throws(() => core.normalizeConfig({ ...raw, teams: [null] }), /team/);
  assert.throws(() => core.prepareRun(config, {}), /start date and end date/);
});

test('ranks each team using only its checked stats, including zero, ties and missing data', () => {
  const config = {
    ...core.createConfig(),
    teams: [team('Ranked', ['Rate', 'Latency']), team('Timing', ['Latency'])],
    stats: [stat('Rate', { calculation: 'ratio', missing: 'penalty', missingPoints: 10 }),
      stat('Latency', { direction: 'low', rankMultiplier: 0.5 })]
  };
  const prepared = core.prepareRun(config, {
    rosters: {
      Ranked: named(['Foster, Ana', 'Bo Bee', 'Cal Chen', 'No Data', 'Dee Diaz']),
      Timing: named(['Bo Bee', 'Erik Ember'])
    },
    rows: {
      Rate: [
        { name: 'Ana Foster', numerator: 0, denominator: 10 },
        { name: 'Ana Foster', numerator: 3, denominator: 6 },
        { name: 'Bo Bee', numerator: 25, denominator: 100 },
        { name: 'Cal Chen', numerator: 1, denominator: 0 },
        { name: 'Dee Diaz', numerator: 0, denominator: 7 }
      ],
      Latency: [
        { name: 'Ana Foster', value: '2.00' },
        { name: 'Bo Bee', value: 2 },
        { name: 'Cal Chen', value: 0 },
        { name: 'Erik Ember', value: 3 }
      ]
    },
    diagnostics: ['Loaded Metrics / December']
  });
  assert.equal(prepared.reviews.length, 0);
  const { teams, diagnostics } = core.buildReport(prepared);
  assert.ok(diagnostics.includes('Loaded Metrics / December'));
  const [ranked, timing] = teams;
  assert.deepEqual(ranked.winners.map(row => row.name), ['Bo Bee', 'Foster, Ana']);
  assert.deepEqual(ranked.rows.map(row => [row.name, row.total, row.rank]), [
    ['Bo Bee', 2, 1], ['Foster, Ana', 2, 1], ['Dee Diaz', 3, 3], ['Cal Chen', 10.5, 4], ['No Data', 10, null]
  ]);
  assert.equal(ranked.winners[0].metrics.Rate.value, 0.25);
  assert.equal(ranked.rows[2].metrics.Rate.value, 0);
  assert.equal(ranked.rows[3].metrics.Rate.value, null);
  assert.equal(ranked.rows[4].winner, false);
  assert.deepEqual(timing.stats.map(item => item.id), ['Latency']);
  assert.deepEqual(timing.rows.map(row => [row.name, row.total]), [['Bo Bee', 0.5], ['Erik Ember', 1]]);
});

test('filters checklists and QA by date and applies thresholds as bonuses or penalties', () => {
  const checks = {
    calculation: 'contains', aggregate: 'latest', scoring: 'award', awardPoints: 500,
    dateMode: 'fixed', startDate: '2026-07-01', endDate: '2026-07-31'
  };
  const config = {
    ...core.createConfig(),
    teams: [team('Retail', ['Checklist', 'Correctives', 'QA'])],
    stats: [
      stat('Checklist', { ...checks, phrases: '\u201CCall Calibration\u201D "above and beyond"' }),
      stat('Correctives', { ...checks, phrases: '"written" "final"', awardEffect: 'penalty' }),
      stat('QA', { dateMode: 'run', format: 'percent' })
    ]
  };
  const prepared = core.prepareRun(config, {
    rosters: { Retail: named(['Zoe West', 'Bill East', 'Jen North']) },
    dates: { start: '2026-07-01', end: '2026-07-31' },
    rows: {
      Checklist: [
        { name: 'West, Zoe', date: '2026-07-31T22:00:00-04:00', text: 'Call calibration and above and beyond' },
        { name: 'Zoe West', date: '2026-08-01', text: 'Call Calibration' },
        { name: 'Zoe West', date: '07/30/2026 - 08/05/2026', text: 'Call Calibration' },
        { name: 'Bill East', date: '07/01/2026, 13:45:00', text: 'Something else' },
        { name: 'Bill East', date: NaN, text: 'Above and beyond' }
      ],
      Correctives: [
        { name: 'Bill East', date: '2026-07-15', text: 'Final Written' }
      ],
      QA: [
        { name: 'Bill East', date: '2026-07-10', value: 1 },
        { name: 'Zoe West', date: 46204, value: '90%' },
        { name: 'Jen North', date: '2026-07-31', value: '75%' },
        { name: 'Zoe West', date: '2026-07-32', value: '10%' }
      ]
    }
  });
  const report = core.buildReport(prepared);
  const [zoe, jen, bill] = report.teams[0].rows;
  assert.deepEqual([zoe.name, jen.name, bill.name], ['Zoe West', 'Jen North', 'Bill East']);
  assert.deepEqual(zoe.metrics.Checklist, { value: 1, rank: null, points: -500, missing: false });
  assert.equal(zoe.metrics.QA.value, 0.9);
  assert.equal(bill.metrics.Checklist.value, 0);
  assert.equal(bill.metrics.Correctives.points, 500);
  assert.equal(jen.metrics.Checklist.value, null);
  assert.ok(report.diagnostics.some(note => note.includes('missing or invalid date')));
  assert.ok(report.diagnostics.some(note => note.includes('outside its date range')));
});

test('uses the priority spelling, reviews fuzzy matches and limits ambiguous names to explicit decisions', () => {
  const config = {
    ...core.createConfig(), authority: workbook, maxDifference: 21,
    teams: [team('Office', ['QA']), team('Separate', ['Monthly'])],
    stats: [stat('QA', { aggregate: 'latest' }), stat('Monthly')]
  };
  const prepared = core.prepareRun(config, {
    authority: named(['Nguy\u1EC5n, Casey', 'John Lane', 'Joan Lane', 'Ian Unaffiliated']),
    rosters: {
      Office: named(['Casey Ngyuen', 'Casey Nguyen', 'John Lane', 'Joan Lane']),
      Separate: named(['Ian Unaffiliated'])
    },
    rows: {
      QA: [
        { name: 'Casey Ngyuen', value: 85, date: '2026-07-01' },
        { name: 'Casey Nguyen', value: 99, date: '2026-07-01' },
        { name: 'Casey Ngyuen', value: 95, date: '2026-07-01' },
        { name: 'Case Nguyen', value: 90, date: '2026-06-30' },
        { name: 'Jonn Lane', value: 97, date: '2026-07-05' },
        { name: 'Ian Unaffiliated', value: 100, date: '2026-07-05' }
      ],
      Monthly: [{ name: 'Ian Unaffiliated', value: 8 }]
    }
  });
  const [roster, casey, ambiguous] = prepared.reviews;
  const priority = prepared.people.find(person => person.name === 'Nguy\u1EC5n, Casey');
  const joan = prepared.people.find(person => person.name === 'Joan Lane');
  const ian = prepared.people.find(person => person.name === 'Ian Unaffiliated');
  assert.equal(roster.type, 'roster');
  assert.equal(roster.suggestedId, priority.id);
  assert.equal(casey.type, 'stat');
  assert.equal(casey.suggestedId, priority.id);
  assert.equal(casey.allowedIds.includes(ian.id), false);
  assert.equal(ambiguous.suggestedId, null);
  assert.deepEqual(ambiguous.choices.map(choice => choice.name), ['Joan Lane', 'John Lane']);
  assert.throws(() => core.buildReport(prepared), /Resolve the name match/);
  const report = core.buildReport(prepared, {
    [roster.id]: roster.suggestedId, [casey.id]: casey.suggestedId, [ambiguous.id]: joan.id
  });
  assert.deepEqual(report.teams[0].rows.map(row => [row.name, row.metrics.QA.value]), [
    ['Joan Lane', 97], ['Nguy\u1EC5n, Casey', 95], ['John Lane', null]
  ]);
  assert.deepEqual(report.teams[1].rows.map(row => [row.name, row.total]), [['Ian Unaffiliated', 1]]);
  assert.ok(report.diagnostics.some(note => note.includes('merged 1 roster alias')));
});

test('keeps roster names when a suggestion is skipped and can disable format conversion', () => {
  const config = {
    ...core.createConfig(), teams: [team('Primary', ['Calls']), team('Secondary', ['Calls'])],
    stats: [stat('Calls')], authoritativeTeamId: 'Primary'
  };
  const input = {
    rosters: { Primary: named(['Cooper, Bradley']), Secondary: named(['Bradly Cooper']) },
    rows: { Calls: [{ name: 'Bradley Cooper', value: 3 }, { name: 'Bradly Cooper', value: 5 }] }
  };
  const prepared = core.prepareRun(config, input);
  const [review] = prepared.reviews;
  const report = core.buildReport(prepared, { [review.id]: '' });
  assert.equal(report.teams[0].winners[0].name, 'Cooper, Bradley');
  assert.equal(report.teams[1].winners[0].name, 'Bradly Cooper');
  const exactOnly = core.prepareRun({ ...config, normalizeNames: false }, input);
  assert.equal(exactOnly.reviews.length, 0);
  assert.equal(core.buildReport(exactOnly).teams[0].winners.length, 0);
});
