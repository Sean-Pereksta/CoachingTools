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
const qaHeader = ['Agent Name', 'Employee ID', 'Interaction Start Time', 'Score %', 'Department'];
const qaRows = [
  ['Rivera, Jordan', '7', '12/1/2026', 0.8, 'Referral'],
  ['Jordan Rivera', '7', '12/2/2026', 1, 'Referral'],
  ['Jordan Rivera', '7', '12/2/2026', 0.1, 'Retail'],
  ...Array.from({ length: 600 }, () => ['Unlinked Agent', '', '12/1/2026', 1, ''])
];

function runtime({ scope = 'all' } = {}) {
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
      async *streamRows(type, { includeHeaders, signal }) {
        opened.push(type);
        assert.equal(includeHeaders, false);
        signal?.throwIfAborted();
        if (type === 'weeklyReferral') {
          const data = [
            ['12/1/2026', 'North', 'Jordan Rivera', '7', 3, 5, 10],
            ['12/2/2026', 'North', 'Jordan Rivera', '7', 1, 5, 30],
          ];
          const rows = scope === 'all' ? [['December export'], weeklyHeader, ...data] : data;
          yield { header: weeklyHeader, sheetName: 'weekly', rowStart: 0, headerRow: 1, index: 0,
            rows, metadata: { rowCount: data.length, chunkCount: 1 } };
        } else if (type === 'qa') {
          const rows = scope === 'all' ? [qaHeader, ...qaRows] : qaRows;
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
    load(signal, inspect = () => {}) {
      return context.CoachToolsKpiMatchData.load('referral', {
        signal, onProgress(event) { events.push(event); inspect(event); }
      });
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
