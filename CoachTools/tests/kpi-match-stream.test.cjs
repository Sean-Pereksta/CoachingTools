'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const kpis = require('../shared/coachtools-kpis.js');
const names = require('../shared/kpi-name-matcher.js');
const source = fs.readFileSync(path.join(__dirname, '../shared/kpi-match-data.js'), 'utf8');

const weeklyHeader = ['Date', 'Sheet', 'Name', 'Employee ID', 'Wipers Accepted', 'Wipers Asked', 'Wiper Opportunities'];
const rawHeader = [...weeklyHeader, 'Consumer Opportunities', 'Seconds Logged', 'Seconds Logged', 'Login Share',
  'Scorecard Segment', 'Site Code', 'Avg Hourly Rate', 'Always Blank', 'Zero Count'];
const rawRows = [
  ['12/1/2026', 'North', 'Jordan Rivera', '7', 3, 5, 10, 10, '100', 3, '-20%', 'Former', '0012', '$16', '', 0],
  ['12/2/2026', 'North', 'Jordan Rivera', '7', 1, 5, 30, 30, 260, 5, '140%', 'Current', '0042', '$18.50', null, 0],
  ['12/3/2026', 'North', 'Jordan Rivera', '7', null, null, null, null, null, null, null, '', '', null, undefined, null]
];
const qaHeader = ['Agent Name', 'Employee ID', 'Interaction Start Time', 'Score %', 'Department'];
const qaRows = [
  ['Rivera, Jordan', '7', '12/1/2026', 0.8, 'Referral'],
  ['Jordan Rivera', '7', '12/2/2026', 1, 'Referral'],
  ['Jordan Rivera', '7', '12/2/2026', 0.1, 'Retail'],
  ...Array.from({ length: 600 }, () => ['Unlinked Agent', '', '12/1/2026', 1, ''])
];

function runtime({ scope = 'all', mixed = false, raw = false, legacy = false } = {}) {
  const opened = [];
  const matches = [];
  const events = [];
  let turns = 0;

  const context = vm.createContext({
    DOMException,
    CoachToolsKpis: kpis,
    KpiNameMatcher: {
      createMatcher(people, options) {
        assert.equal(options.suggestSpelling, false);
        const matcher = names.createMatcher(people, options);
        return { match(item) { matches.push(item.name); return matcher.match(item); } };
      }
    },
    scheduler: { async yield() { turns++; } },
    CoachToolsAppData: {
      getScopeKey: () => scope,
      async get(type) {
        if (!legacy || type !== 'weeklyReferral') return null;
        return { sheets: { Weekly: { rows: rawRows.map(row => Object.fromEntries(rawHeader.map((title, i) => [title, row[i]]))) } } };
      },
      async *streamRows(type, { includeHeaders, signal }) {
        opened.push(type);
        assert.equal(includeHeaders, false);
        signal?.throwIfAborted();
        if (type === 'weeklyRetail' && mixed) {
          const rows = [
            weeklyHeader,
            ['12/1/2026', 'North', 'Jordan Rivera', '7', 2, 5, 10],
            ['12/2/2026', 'Central', 'Jordan Rivera', '7', 1, 5, 10],
            ['12/1/2026', 'East', 'Drew Adams', '', 1, 5, 10],
            ['12/2/2026', 'West', 'Drew Adams', '', 2, 5, 10],
            ['12/2/2026', 'North', 'Pat Rowan', '41', 1, 5, 10]
          ];
          yield { header: weeklyHeader, sheetName: 'weekly', rowStart: 0, headerRow: 0, index: 0,
            rows, metadata: { rowCount: rows.length - 1, chunkCount: 1 } };
        } else if (type === 'weeklyReferral') {
          if (legacy) return;
          if (raw) {
            yield { header: rawHeader, sheetName: 'weekly', rowStart: 0, headerRow: 0, index: 0,
              rows: scope === 'all' ? [rawHeader, ...rawRows] : rawRows, metadata: { rowCount: rawRows.length, chunkCount: 1 } };
            return;
          }
          const data = [
            ['12/1/2026', 'North', 'Jordan Rivera', '7', 3, 5, 10],
            ['12/2/2026', 'North', 'Jordan Rivera', '7', 1, 5, 30],
          ];
          if (mixed) data.push(['12/2/2026', 'West', 'Pat Rowan', '42', 1, 5, 10]);
          const rows = scope === 'all' ? [['December export'], weeklyHeader, ...data] : data;
          yield { header: weeklyHeader, sheetName: 'weekly', rowStart: 0, headerRow: 1, index: 0,
            rows, metadata: { rowCount: data.length, chunkCount: 1 } };
        } else if (type === 'qa') {
          const rows = scope === 'all' ? [qaHeader, ...qaRows] : qaRows;
          if (mixed) rows.push(['Pat Rowan', '', '12/2/2026', 0.73, '']);
          yield { header: qaHeader, sheetName: 'evaluations', rowStart: 0, headerRow: 0, index: 0,
            rows: rows.slice(0, 400), metadata: { rowCount: qaRows.length, chunkCount: 2 } };
          yield { header: qaHeader, sheetName: 'evaluations', rowStart: 400, headerRow: 0, index: 1,
            rows: rows.slice(400), metadata: { rowCount: qaRows.length, chunkCount: 2 } };
        } else assert.fail('Unexpected KPI dataset ' + type);
      }
    }
  });
  vm.runInContext(source, context);
  return {
    opened, matches, events, turns: () => turns,
    load(signal, inspect = () => {}, modes) {
      const options = {
        signal, onProgress(event) { events.push(event); inspect(event); }
      };
      return modes
        ? context.CoachToolsKpiMatchData.loadMany(modes, options)
        : context.CoachToolsKpiMatchData.load('referral', options);
    }
  };
}

test('streams the selected weekly source and QA, reports batches and keeps KPI formulas', async () => {
  const testApp = runtime();
  const view = await testApp.load();
  assert.deepEqual(testApp.opened, ['weeklyReferral', 'qa']);
  assert.equal(view.people.length, 1);
  const [rep] = view.people;
  const values = view.values(rep, '2026-12-01', '2026-12-02');
  assert.equal(values.wiperRate, 0.4);
  assert.equal(values.callQuality, 0.9);
  assert.equal(view.ratio(rep, '', '', 'wipersaccepted', 'wiperopportunities'), 0.1);
  assert.equal(testApp.matches.filter(name => name === 'Unlinked Agent').length, 1);
  assert.ok(testApp.events.filter(event => event.phase === 'qa' && event.processed > 0).length > 2);
  assert.ok(testApp.events.find(event => event.phase === 'qa' && event.total === qaRows.length));
  assert.equal(testApp.events.at(-1).fraction, 1);
  assert.ok(testApp.turns() > 5);
});

test('keeps the first row from a scoped chunk and omits an unknown scoped total', async () => {
  const testApp = runtime({ scope: 'team:north' });
  const view = await testApp.load();
  const [rep] = view.people;
  assert.equal(view.values(rep, '2026-12-01', '2026-12-01').wiperRate, 0.6);
  assert.equal(view.values(rep, '2026-12-01', '2026-12-01').callQuality, 0.8);
  assert.ok(testApp.events.filter(event => event.processed > 0).every(event => event.total === 0));
});

test('cancels before opening QA when the weekly read is superseded', async () => {
  const testApp = runtime();
  const controller = new AbortController();
  await assert.rejects(testApp.load(controller.signal, event => {
    if (event.phase === 'weekly' && event.processed) controller.abort();
  }), { name: 'AbortError' });
  assert.deepEqual(testApp.opened, ['weeklyReferral']);
});

test('streams QA once for both departments and retains each dated team observation', async () => {
  const testApp = runtime({ mixed: true });
  const views = await testApp.load(undefined, undefined, ['retail', 'referral']);
  assert.deepEqual(testApp.opened, ['weeklyRetail', 'weeklyReferral', 'qa']);
  const retail = views.retail;
  const referral = views.referral;
  const retailRivera = retail.people.find(person => person.id === '7');
  const referralRivera = referral.people.find(person => person.id === '7');
  assert.equal(retail.values(retailRivera, '', '').callQuality, 0.1);
  assert.equal(referral.values(referralRivera, '', '').callQuality, 0.9);
  assert.equal(retail.rosterRows.find(row => row.id === '7' && row.day === '2026-12-02').team, 'Central');
  assert.equal(retail.rosterRows.find(row => row.name === 'Drew Adams' && row.day === '2026-12-01').team, 'East');
  assert.equal(retail.rosterRows.find(row => row.name === 'Drew Adams' && row.day === '2026-12-02').team, 'West');
  assert.ok(Number.isNaN(retail.values(retail.people.find(person => person.id === '41'), '', '').callQuality));
  assert.ok(Number.isNaN(referral.values(referral.people.find(person => person.id === '42'), '', '').callQuality));
});

test('exposes report headings as standalone fields with typed date-range aggregations', async () => {
  const view = await runtime({ raw: true }).load();
  const [rep] = view.people;
  const fields = new Map(view.rawFields.map(field => [field.key, field]));
  assert.equal(fields.get('consumeropportunities').type, 'number');
  assert.equal(view.raw(rep, '', '', 'consumeropportunities'), 40);
  assert.equal(view.raw(rep, '2026-12-02', '2026-12-02', 'consumeropportunities'), 30);
  assert.equal(view.raw(rep, '', '', 'secondslogged'), 360);
  assert.equal(view.raw(rep, '', '', 'secondslogged', 'average'), 180);
  assert.equal(view.raw(rep, '', '', 'secondslogged', 'latest'), 260);
  assert.equal(fields.get('secondslogged#2').label, 'Seconds Logged (2)');
  assert.equal(view.raw(rep, '', '', 'secondslogged#2'), 8);
  assert.equal(fields.get('loginshare').type, 'percent');
  assert.equal(view.raw(rep, '', '', 'loginshare'), 0.6);
  assert.equal(view.raw(rep, '2026-12-01', '2026-12-01', 'loginshare'), -0.2);
  assert.equal(view.raw(rep, '', '', 'loginshare', 'latest'), 1.4);
  assert.equal(fields.get('scorecardsegment').type, 'text');
  assert.equal(view.raw(rep, '', '', 'scorecardsegment'), 'Current');
  assert.equal(fields.get('sitecode').type, 'text');
  assert.equal(view.raw(rep, '', '', 'sitecode'), '0042');
  assert.equal(fields.get('avghourlyrate').type, 'number');
  assert.equal(view.raw(rep, '', '', 'avghourlyrate'), 34.5);
  assert.equal(view.raw(rep, '', '', 'zerocount'), 0);
  assert.ok(fields.has('alwaysblank'));
  assert.equal(view.raw(rep, '', '', 'alwaysblank'), undefined);
  assert.equal(view.raw(rep, '', '', 'unknown'), undefined);
  assert.equal(view.values(rep, '', '').wiperRate, 0.4);
});

test('reads named raw report fields from a legacy workbook', async () => {
  const view = await runtime({ legacy: true }).load();
  const [rep] = view.people;
  assert.equal(view.raw(rep, '', '', 'consumeropportunities'), 40);
  assert.equal(view.raw(rep, '', '', 'scorecardsegment'), 'Current');
  assert.equal(view.rawFields.some(field => field.label === '_d'), false);
});
