'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const core = require('../shared/retail-back-office-core.js');

const app = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(app, 'apps/retail-back-office-allstar.html'), 'utf8');
const scripts = ['core', 'sources', 'editor', 'allstar'].map(name =>
  fs.readFileSync(path.join(app, 'shared/retail-back-office-' + name + '.js'), 'utf8')
);
const libraryKey = 'coachtools.retailBackOfficeAllstar.library.v1';

function workbook(sheetName, rows) {
  const cells = {};
  rows.forEach((row, rowIndex) => row.forEach((value, column) => {
    cells[String.fromCharCode(65 + column) + (rowIndex + 1)] = { t: typeof value === 'number' ? 'n' : 's', v: value };
  }));
  return { SheetNames: [sheetName], Sheets: { [sheetName]: cells } };
}

function fixture() {
  const names = { mode: 'header', range: 'A1:B5', header: 'Names', stop: 'blank' };
  const rosterSource = {
    kind: 'workbook', workbookContains: 'Rosters', sheetName: 'Service', sheetMode: 'contains',
    fields: { name: names }
  };
  const team = { id: 'service', name: 'Service', statIds: ['cash', 'corrective'], source: rosterSource };
  const cash = {
    id: 'cash', name: 'Cash Appointment Rate', calculation: 'ratio', format: 'percent',
    source: {
      kind: 'workbook', workbookContains: 'Monthly KPIs', sheetName: 'Results',
      fields: { name: 'A2', numerator: 'B', denominator: 'C' }
    }
  };
  const corrective = {
    id: 'corrective', name: 'Correctives', dateMode: 'run', calculation: 'contains',
    phrases: '"Written coaching"', scoring: 'award', awardEffect: 'penalty', awardThreshold: 1, awardPoints: 500,
    source: {
      kind: 'stored', dataset: 'checklist',
      fields: { name: 'Representative', text: 'Item', date: 'Incident Date' }
    }
  };
  return {
    version: 1, id: 'saved-report', name: 'Back Office November', authoritativeTeamId: 'service',
    teams: [team],
    stats: [cash, corrective, { id: 'unassigned', name: 'Unused KPI', source: {} }]
  };
}

function browser(config = fixture()) {
  const { window, document } = parseHTML(html);
  const storage = new Map([[libraryKey, JSON.stringify({ reports: [config], selectedId: config.id })]]);
  const downloads = [];
  const exports = [];
  const books = [
    workbook('Service November', [['November staffing'], ['Names'], ['Able, Ada'], ['Bender, Bran'], ['Cato, Casey'], [], ['Footer']]),
    workbook('Results', [['Rep', 'Appts', 'Opps'], ['Ada Able', 35, 100], ['Brna Bender', 40, 100], ['Casey Cato', 35, 100]])
  ];
  const checklistHeader = ['Representative', 'Item', 'Incident Date'];
  let resumeChecklist;
  const checklistPause = new Promise(resolve => { resumeChecklist = resolve; });

  // LinkeDOM has a read-only select value and no modal dialog methods.
  function improve(element) {
    if (element.localName === 'select') Object.defineProperty(element, 'value', {
      get() { return this.querySelector('option[selected]')?.value ?? this.firstChild?.value ?? ''; },
      set(value) {
        for (const option of this.querySelectorAll('option')) option.removeAttribute('selected');
        [...this.querySelectorAll('option')].find(option => option.value === String(value))?.setAttribute('selected', '');
      }
    });
    if (element.localName === 'dialog') {
      element.showModal = () => element.setAttribute('open', '');
      element.close = () => {
        element.removeAttribute('open');
        element.dispatchEvent(new window.Event('close'));
      };
    }
    return element;
  }
  const create = document.createElement.bind(document);
  document.createElement = (...args) => improve(create(...args));
  for (const select of document.querySelectorAll('select')) improve(select);

  const runtime = {
    document, setTimeout: (callback, delay) => setTimeout(callback, Math.min(delay, 1)),
    structuredClone, Blob, Intl, confirm: () => true,
    URL: { createObjectURL(blob) { exports.push(blob); return 'blob:report'; }, revokeObjectURL() {} },
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    CoachToolsAppData: {
      get: async () => { throw Error('Run should stream the saved dataset.'); },
      getVersion: () => ({ datasetId: 'saved-checklist' }),
      getHistory: async () => [{ id: 'saved-checklist', importedAt: '2026-12-02' }],
      async *streamRows() {
        yield {
          sheetName: 'Checklist', rowStart: 0, header: checklistHeader, headerRow: 0,
          rows: [checklistHeader, ['Bran Bender', 'Written coaching', '2026-11-30']]
        };
        await checklistPause;
        yield {
          sheetName: 'Checklist', rowStart: 2, header: checklistHeader, headerRow: 0,
          rows: [['Casey Cato', 'Written coaching', '2026-12-01']]
        };
      }
    },
    XLSX: {
      read: buffer => books[new Uint8Array(buffer)[0]],
      utils: {
        book_new: () => ({}),
        aoa_to_sheet: rows => ({ rows }),
        book_append_sheet: (book, sheet, name) => { book[name] = sheet; }
      },
      writeFile: (book, filename) => downloads.push({ book, filename })
    }
  };
  for (const script of scripts) vm.runInNewContext(script, runtime);
  const get = id => document.getElementById('rbo-' + id);
  function event(id, type) {
    get(id).dispatchEvent(new window.Event(type, { bubbles: true }));
  }
  function upload(id, files) {
    Object.defineProperty(get(id), 'files', { configurable: true, value: files });
    event(id, 'change');
  }
  return { document, get, event, upload, storage, downloads, exports, window, resumeChecklist };
}

async function waitFor(condition, reason) {
  const deadline = Date.now() + 2000;
  while (!condition() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(condition(), reason);
}

const sample = (name, index) => ({ name, arrayBuffer: async () => Uint8Array.of(index).buffer });

test('runs routed workbooks and dated shared stats after approving a suggested match', async () => {
  const app = browser();
  app.upload('files', [sample('Rosters November.xlsx', 0)]);
  await waitFor(() => !app.get('run').disabled, 'roster upload finished');
  app.upload('files', [sample('Monthly KPIs November.xlsx', 1)]);
  await waitFor(() => !app.get('run').disabled, 'KPI upload finished');
  assert.match(app.get('file-list').textContent, /Rosters November/);
  assert.match(app.get('file-list').textContent, /Monthly KPIs November/);

  app.get('start').value = '2026-11-01';
  app.get('end').value = '2026-11-30';
  app.event('run', 'click');
  await waitFor(() => /rows checked/.test(app.get('run-status').textContent), 'storage progress shows during the load');
  assert.equal(app.get('storage-progress').hidden, false);
  app.resumeChecklist();
  await waitFor(() => !app.get('run').disabled, 'report preparation finished');
  assert.equal(app.get('storage-progress').hidden, true);
  assert.equal(app.get('review').hidden, false, app.get('run-status').textContent);
  assert.match(app.get('review-rows').textContent, /Brna Bender/);
  assert.match(app.get('review-rows').textContent, /Bender, Bran/);
  assert.equal(app.get('finish').disabled, true);

  app.event('approve-all', 'click');
  assert.equal(app.get('finish').disabled, false);
  app.event('finish', 'click');
  assert.equal(app.get('review').hidden, true);
  assert.equal(app.get('results').hidden, false, app.get('run-status').textContent);
  assert.match(app.get('winners').textContent, /Able, Ada.*Cato, Casey/);
  assert.match(app.get('winners').textContent, /Tie/);
  assert.match(app.get('rankings').textContent, /\+500 pts/);
  assert.match(app.get('issues').textContent, /outside its date range/);

  app.event('export-results', 'click');
  assert.equal(app.downloads[0].filename, 'back-office-november.xlsx');
  assert.equal(app.downloads[0].book.Winners.rows.length, 3);
  assert.equal(app.downloads[0].book['Stat Detail'].rows.length, 7);
});

test('picks an actual roster cell, persists its mapping, and round-trips report JSON', async () => {
  const config = fixture();
  config.teams[0].source.fields.name = { mode: 'cell', cell: 'A1', stop: 'blank' };
  const app = browser(config);
  app.upload('files', [sample('Rosters November.xlsx', 0)]);
  await waitFor(() => !app.get('run').disabled, 'roster upload finished');
  const firstRule = app.get('editor').querySelector('.rbo-rule');
  const picker = [...firstRule.querySelectorAll('button')].find(button => button.textContent === 'Pick cell');
  picker.dispatchEvent(new app.window.Event('click'));
  const startCell = app.document.querySelector('dialog [aria-label="A3 Able, Ada"]');
  assert.ok(startCell);
  startCell.dispatchEvent(new app.window.Event('click'));
  app.event('save', 'click');
  const saved = JSON.parse(app.storage.get(libraryKey)).reports[0];
  assert.equal(saved.teams[0].source.fields.name.cell, 'A3');
  assert.equal(saved.teams[0].source.fields.name.stop, 'blank');

  app.event('export-config', 'click');
  const exported = await app.exports[0].text();
  assert.deepEqual(JSON.parse(exported), core.normalizeConfig(saved));
  app.upload('import', [{ text: async () => exported }]);
  await waitFor(() => !app.get('run').disabled, 'report import finished');
  app.event('save', 'click');
  const reports = JSON.parse(app.storage.get(libraryKey)).reports;
  assert.equal(reports.length, 2);
  assert.notEqual(reports[0].id, reports[1].id);
  assert.deepEqual(reports[0].teams, reports[1].teams);
});
