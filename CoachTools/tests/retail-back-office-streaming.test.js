'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const sources = require('../shared/retail-back-office-sources.js');
const core = require('../shared/retail-back-office-core.js');

const workbook = {
  name: 'Retail Roster.xlsx',
  sheets: [{ name: 'Roster', rows: [['Representative'], ['Morgan Lee'], ['Jordan Green']] }]
};
const roster = {
  kind: 'workbook', workbookContains: 'Roster', sheetName: 'Roster',
  fields: { name: 'A2' }
};
const qa = {
  kind: 'stored', dataset: 'qa', sheetName: 'Scores',
  fields: { name: 'Representative', value: 'Score', date: 'Interaction Start Time' }
};

function setupStats(specs) {
  const stats = specs.map(([id, options]) => ({ ...core.createStat(qa), id, name: id, ...options }));
  const team = { ...core.createTeam(roster), id: 'north', name: 'North', statIds: stats.map(stat => stat.id) };
  return core.normalizeConfig({ ...core.createConfig(), teams: [team], stats });
}

function chunkedQA() {
  const recentHeader = ['Representative', 'Score', 'Interaction Start Time', 'Interaction ID'];
  const oldHeader = ['Interaction ID', 'Representative', 'Interaction Start Time', 'Score'];
  const records = [
    { id: 'older', importedAt: '2026-12-01T00:00:00Z', rowCount: 8 },
    { id: 'current', importedAt: '2026-12-31T00:00:00Z', rowCount: 6 },
    { id: 'superseded', importedAt: '2026-12-15T00:00:00Z', rowCount: 10, supersededBy: 'current' }
  ];
  const data = {
    current: [
      // Scope filtering strips the raw preamble, so headerRow is not an index into rows.
      { rowStart: 0, header: recentHeader, headerRow: 1, rows: [
        recentHeader, ['Lee, Morgan', 90, '1/17/2027, 13:45:00', 'moved'],
        ['Morgan Lee', 88, '2026-12-01', 'dec-start'],
        ['Jordan Green', 20, '2027-01-01', 'jan']
      ] },
      { rowStart: 5, header: recentHeader, headerRow: 1, rows: [
        ['Jordan Green', 92, '2026-12-31', 'dec-end'],
        ['Morgan Lee', 86, '2026-12-31', 'dec-end'],
        ['Jordan Green', 55, 'not a date', 'missing-date']
      ] }
    ],
    older: [
      { rowStart: 0, header: oldHeader, headerRow: 0, rows: [
        oldHeader, ['moved', 'Morgan Lee', '2026-11-10', 20],
        ['nov-start', 'Morgan Lee', '2026-11-01', 81]
      ] },
      { rowStart: 3, header: oldHeader, headerRow: 0, rows: [
        ['nov-end', 'Jordan Green', '2026-11-30', 77],
        ['wrong-month', 'Jordan Green', '2026-10-31', 4],
        ['dec-start', 'Morgan Lee', '2026-12-01', 3]
      ] }
    ]
  };
  const calls = { history: [], stream: [], get: [] };
  const appData = {
    async getHistory(type, options) {
      calls.history.push({ type, options });
      return records;
    },
    getVersion: () => ({ datasetId: 'current' }),
    getScopeKey: () => 'coach:example',
    getScope: () => ({ label: 'Retail' }),
    async *streamRows(type, options = {}) {
      const datasetId = options.datasetId ?? appData.getVersion().datasetId;
      calls.stream.push({ type, datasetId });
      const chunks = data[datasetId];
      assert.ok(chunks, 'Superseded records should never stream');
      for (const chunk of chunks) {
        await Promise.resolve();
        yield {
          ...chunk, rows: structuredClone(chunk.rows), sheetName: 'Scores', datasetId,
          metadata: records.find(record => record.id === datasetId)
        };
      }
    },
    async get(type) {
      calls.get.push(type);
      throw new Error('The streaming path must not materialize the entire QA workbook');
    }
  };
  return { appData, calls };
}

test('streams a shared dataset once and projects separate date windows into each stat', async () => {
  const { appData, calls } = chunkedQA();
  const config = setupStats([
    ['November', { dateMode: 'fixed', startDate: '2026-11-01', endDate: '2026-11-30' }],
    ['December', { dateMode: 'run' }]
  ]);
  const dates = { start: '2026-12-01', end: '2026-12-31' };
  const progress = [];
  const projected = await sources.readConfigForRun(config, [workbook], {
    dates, appData, statIds: new Set(config.teams[0].statIds), onProgress: update => progress.push(update)
  });
  assert.equal(calls.history.length, 1);
  assert.equal(calls.history[0].options.metadataOnly, true);
  assert.equal(calls.history[0].options.activeOnly, true);
  assert.deepEqual(calls.stream.map(call => call.datasetId), ['current', 'older']);
  assert.deepEqual(calls.get, []);
  assert.ok(progress.length);
  assert.ok(progress.every(update => update.dataset === 'qa' && Number.isFinite(update.rowsRead)));
  assert.ok(progress.at(-1).rowsRead >= 11);
  assert.ok(progress.every((update, index) => !index || update.rowsRead >= progress[index - 1].rowsRead));
  assert.deepEqual(projected.rows.November.map(row => row.value).sort(), [0.77, 0.81]);
  assert.deepEqual(projected.rows.December.map(row => row.value).sort(), [0.86, 0.88, 0.92]);
  const result = core.buildReport(core.prepareRun(config, { ...projected, dates }));
  assert.deepEqual(result.teams[0].winners.map(row => row.name), ['Jordan Green', 'Morgan Lee']);
  const morgan = result.teams[0].rows.find(row => row.name === 'Morgan Lee');
  assert.equal(morgan.metrics.November.value, 0.81);
  assert.ok(Math.abs(morgan.metrics.December.value - 0.87) < 1e-10);
  assert.ok(result.diagnostics.some(note => typeof note === 'string' && note.includes('Retail')));
});

test('uses only the current saved record when a stat has no report-date window', async () => {
  const { appData, calls } = chunkedQA();
  // A manually selected current period can be older than the latest imported snapshot.
  appData.getVersion = () => ({ datasetId: 'older' });
  const config = setupStats([['Current', {}]]);
  const projected = await sources.readConfigForRun(config, [workbook], { appData, statIds: new Set(config.teams[0].statIds) });
  assert.deepEqual(calls.stream.map(call => call.datasetId), ['older']);
  assert.deepEqual(calls.get, []);
  assert.deepEqual(projected.rows.Current.map(row => row.value).sort(), [0.03, 0.04, 0.2, 0.77, 0.81]);
});


test('streams the current rows when the storage connection has no history metadata', async () => {
  const { appData, calls } = chunkedQA();
  appData.getHistory = async () => [];
  const config = setupStats([['December', { dateMode: 'run' }]]);
  const dates = { start: '2025-12-01', end: '2025-12-31' };
  const projected = await sources.readConfigForRun(config, [workbook], {
    appData, statIds: new Set(config.teams[0].statIds), dates
  });
  assert.deepEqual(calls.stream.map(call => call.datasetId), ['current']);
  assert.deepEqual(calls.get, []);
  assert.deepEqual(projected.rows.December, []);
  const report = core.buildReport(core.prepareRun(config, { ...projected, dates }));
  assert.deepEqual(report.teams[0].winners, []);
});
