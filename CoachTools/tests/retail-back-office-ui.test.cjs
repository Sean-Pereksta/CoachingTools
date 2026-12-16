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
const scripts = ['core', 'rule-library', 'sources', 'editor', 'allstar'].map(name =>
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

function browser(config = fixture(), savedReports = config ? [config] : []) {
  const { window, document } = parseHTML(html);
  const storage = new Map();
  if (savedReports.length) storage.set(libraryKey, JSON.stringify({ reports: savedReports, selectedId: config?.id }));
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
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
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
  return { document, get, event, upload, storage, downloads, exports, window, resumeChecklist, books };
}

async function waitFor(condition, reason) {
  const deadline = Date.now() + 2000;
  while (!condition() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(condition(), reason);
}

const sample = (name, index) => ({ name, arrayBuffer: async () => Uint8Array.of(index).buffer });

test('runs routed workbooks and dated shared stats after approving a suggested match', async () => {
  const original = fixture();
  const alternate = { ...fixture(), id: 'alternate', name: 'Back Office Service' };
  const app = browser(original, [original, alternate]);
  assert.equal(app.get('home').hidden, false);
  assert.equal(app.get('build-panel').hidden, true);
  assert.equal(app.get('run-picker').hidden, true);
  app.event('open-build', 'click');
  app.get('name').value = 'Unsaved name';
  app.event('name', 'input');
  app.upload('files', [sample('Rosters November.xlsx', 0)]);
  await waitFor(() => !app.get('add-files').disabled, 'sample upload finished');
  app.event('nav-run', 'click');
  assert.equal(app.get('build-panel').hidden, true);
  assert.equal(app.get('run-library').value, 'saved-report');
  app.get('run-library').value = alternate.id;
  app.event('run-library', 'change');
  assert.equal(JSON.parse(app.storage.get(libraryKey)).selectedId, alternate.id);
  assert.equal(app.get('run').disabled, true);
  assert.equal(app.get('file-list').children.length, 0);
  assert.match(app.get('workbook-needs').textContent, /Rosters.*Needs workbook/);
  app.upload('files', [sample('Rosters November.xlsx', 0)]);
  await waitFor(() => !app.get('add-files').disabled, 'roster upload finished');
  assert.equal(app.get('run').disabled, true);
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

  const find = () => app.get('rankings').querySelector('[aria-label*="Able, Ada · Correctives"]');
  find().click();
  const search = app.document.querySelector('dialog input');
  search.value = 'Cato';
  search.dispatchEvent(new app.window.Event('input'));
  assert.match(app.document.querySelector('dialog').textContent, /No matching names/);
  search.value = 'bender';
  search.dispatchEvent(new app.window.Event('input'));
  app.document.querySelector('dialog button').click();
  assert.match(find().textContent, /Bran Bender/);
  assert.doesNotMatch(app.get('winners').textContent, /Able, Ada/);
  app.event('export-results', 'click');
  assert.ok(app.downloads.pop().book['Stat Detail'].rows.some(row => row[1] === 'Able, Ada'
    && row[2] === 'Correctives' && row[3] === 1 && row[7] === 'Bran Bender'));
  find().click();
  [...app.document.querySelectorAll('dialog button')].find(button => button.textContent === 'Undo match').click();
  assert.match(find().textContent, /Missing/);
  app.event('export-results', 'click');
  assert.equal(app.downloads[0].filename, 'back-office-service.xlsx');
  assert.equal(app.downloads[0].book.Winners.rows.length, 3);
  assert.equal(app.downloads[0].book['Stat Detail'].rows.length, 7);
  app.event('nav-build', 'click');
  assert.equal(app.get('name').value, 'Unsaved name');
  assert.equal(app.get('results').hidden, true);
  app.event('nav-run', 'click');
  assert.equal(app.get('results').hidden, false);
});

test('workbook dropdown limits sheets to the chosen sample in both editors', async () => {
  const app = browser();
  app.books[1].SheetNames.push('Another sheet');
  app.books[1].Sheets['Another sheet'] = app.books[1].Sheets.Results;
  app.event('open-build', 'click');
  app.upload('files', [sample('Rosters.xlsx', 0), sample('Metrics.xlsx', 1)]);
  await waitFor(() => !app.get('add-files').disabled, 'samples ready');
  const field = name => [...app.get('editor').querySelectorAll('label')]
    .find(label => label.firstChild.textContent === name).querySelector('select');
  function choose(name, value) {
    const control = field(name);
    control.value = value;
    control.dispatchEvent(new app.window.Event('change'));
  }
  for (const step of ['teams', 'scoring']) {
    if (step === 'scoring') app.event('editor-scoring', 'click');
    choose('Sample workbook', 'Metrics.xlsx');
    assert.deepEqual([...field('Worksheet').children].map(opt => opt.value), ['', 'Results', 'Another sheet']);
    choose('Worksheet', 'Another sheet');
    assert.equal(field('Worksheet').value, 'Another sheet');
    choose('Sample workbook', 'Rosters.xlsx');
    assert.deepEqual([...field('Worksheet').children].map(opt => opt.value), ['', 'Service November']);
    assert.equal(field('Worksheet').value, '');
  }
});

test('picks an actual roster cell, persists its mapping, and round-trips report JSON', async () => {
  const config = fixture();
  config.teams[0].source.fields.name = { mode: 'cell', cell: 'A1', stop: 'blank' };
  const app = browser(config);
  app.event('open-build', 'click');
  app.upload('files', [sample('Rosters November.xlsx', 0)]);
  await waitFor(() => !app.get('add-files').disabled, 'roster upload finished');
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
  await waitFor(() => !app.get('add-files').disabled, 'report import finished');
  app.event('save', 'click');
  const reports = JSON.parse(app.storage.get(libraryKey)).reports;
  assert.equal(reports.length, 2);
  assert.notEqual(reports[0].id, reports[1].id);
  assert.deepEqual(reports[0].teams, reports[1].teams);
});

test('keeps drafts in the rule library and guides rule assignment before running', () => {
  const app = browser(null);
  app.event('open-run', 'click');
  assert.match(app.get('run-selection-status').textContent, /create your first rule set/);
  app.event('nav-build', 'click');
  app.get('name').value = 'Weekend Back Office';
  app.event('name', 'input');
  app.event('save', 'click');
  const draft = JSON.parse(app.storage.get(libraryKey)).reports[0];
  assert.equal(draft.name, 'Weekend Back Office');
  assert.match(app.get('build-issues').textContent, /Add at least one team roster/);
  app.event('nav-run', 'click');
  assert.match(app.get('run-selection-status').textContent, /Add at least one team roster/);
  assert.equal(app.get('run').disabled, true);
  app.event('edit-selected', 'click');
  assert.equal(app.get('build-panel').hidden, false);

  const saved = browser();
  saved.event('open-build', 'click');
  saved.event('editor-scoring', 'click');
  assert.equal(saved.get('editor-scoring').getAttribute('aria-current'), 'step');
  saved.event('editor-assign', 'click');
  const rule = saved.get('editor').querySelector('input[aria-label="Apply Correctives to Service"]');
  assert.equal(rule.checked, true);
  rule.checked = false;
  rule.dispatchEvent(new saved.window.Event('change', { bubbles: true }));
  saved.event('editor-save', 'click');
  const report = JSON.parse(saved.storage.get(libraryKey)).reports[0];
  assert.deepEqual(report.teams[0].statIds, ['cash']);
  assert.equal(report.stats.length, 3);
});

test('saved cards follow each picker and preserve draft safeguards', () => {
  const report = fixture();
  const draft = { ...report, name: 'Weekend', id: 'weekend', teams: [] };
  const app = browser(report, [report, draft]);
  const cards = id => app.get(id + '-items').querySelectorAll('button');
  app.event('open-build', 'click');
  assert.equal(app.get('library-count').textContent, '2 saved');
  assert.match(cards('library')[0].textContent, /1 team\s*2 assigned rules\s*Ready/);
  assert.equal(cards('library')[0].getAttribute('aria-pressed'), 'true');
  assert.match(cards('library')[1].textContent, /Draft/);
  cards('library')[1].click();
  assert.equal(app.get('library').value, draft.id);
  assert.equal(app.get('name').value, draft.name);
  assert.equal(cards('library')[1].getAttribute('aria-pressed'), 'true');
  app.event('nav-run', 'click');
  assert.equal(cards('run-library')[0].getAttribute('aria-pressed'), 'true');
  cards('run-library')[1].click();
  assert.equal(app.get('run-library').value, draft.id);
  assert.equal(app.get('run').disabled, true);
  app.get('run-library').value = report.id;
  app.event('run-library', 'change');
  assert.equal(cards('run-library')[0].getAttribute('aria-pressed'), 'true');
  assert.equal(cards('library')[1].getAttribute('aria-pressed'), 'true');
});

test('changes run dates and workbook column mappings without rebuilding the scoring step', () => {
  const app = browser();
  app.event('open-build', 'click');
  app.event('editor-scoring', 'click');
  const editor = app.get('editor');
  const otherRule = editor.querySelectorAll('.rbo-rule')[1];
  const mode = editor.querySelector('.rbo-editor-options select');
  const dateField = () => [...editor.querySelectorAll('fieldset')].find(
    item => item.querySelector('legend')?.textContent === 'Dates for each row');
  function change(control, value, type = 'change') {
    control.value = value;
    control.dispatchEvent(new app.window.Event(type, { bubbles: true }));
  }
  change(mode, 'run');
  assert.equal(editor.querySelector('.rbo-editor-options select'), mode);
  change(dateField().querySelector('select'), 'column');
  change(dateField().querySelector('input'), 'D', 'input');
  change(mode, 'fixed');
  const start = editor.querySelector('input[type="date"]');
  assert.equal(start.closest('label').hidden, false);
  change(start, '2026-11-01', 'input');
  change(mode, 'none');
  assert.ok(dateField().closest('[hidden]'));
  assert.equal(start.closest('label').hidden, true);
  change(mode, 'run');
  assert.equal(dateField().closest('[hidden]'), null);
  assert.equal(dateField().querySelector('input').value, 'D');
  assert.equal(editor.querySelectorAll('.rbo-rule')[1], otherRule);
  app.event('save', 'click');
  const saved = JSON.parse(app.storage.get(libraryKey)).reports[0];
  assert.equal(saved.stats[0].dateMode, 'run');
  assert.equal(saved.stats[0].source.fields.date, 'D');
  assert.equal(saved.stats[0].startDate, '2026-11-01');
  const reopened = browser(saved);
  reopened.event('open-build', 'click');
  reopened.event('editor-scoring', 'click');
  assert.equal(reopened.get('editor').querySelector('.rbo-editor-options select').value, 'run');
});

test('keeps dates for latest values and preserves stored headings while switching filters', () => {
  const config = fixture();
  config.stats[0].aggregate = 'latest';
  config.stats[0].source.fields.date = 'D';
  const app = browser(config);
  app.event('open-build', 'click');
  app.event('editor-scoring', 'click');
  const editor = app.get('editor');
  const mode = editor.querySelector('.rbo-editor-options select');
  for (const value of ['run', 'none']) {
    mode.value = value;
    mode.dispatchEvent(new app.window.Event('change'));
    const legend = [...editor.querySelectorAll('legend')].find(item => item.textContent === 'Dates for each row');
    assert.ok(legend && !legend.closest('[hidden]'));
  }

  config.stats = [config.stats[1]];
  const stored = browser(config);
  stored.event('open-build', 'click');
  stored.event('editor-scoring', 'click');
  const rule = stored.get('editor').querySelector('.rbo-rule');
  const filter = rule.querySelector('.rbo-editor-options select');
  const heading = [...rule.querySelectorAll('input')].find(item => item.value === 'Incident Date');
  for (const value of ['none', 'run']) {
    filter.value = value;
    filter.dispatchEvent(new stored.window.Event('change'));
    assert.equal(rule.contains(heading), true);
    assert.equal(!!heading.closest('[hidden]'), value === 'none');
  }
});

test('a source outside matching tolerance can fill one team cell without changing the other team', () => {
  const config = fixture();
  config.teams[0].statIds = ['cash'];
  config.teams.push({ ...config.teams[0], id: 'other', name: 'Other' });
  config.stats[0].aggregate = 'average';
  const prepared = core.prepareRun(config, {
    rosters: { service: ['Ada Able'], other: ['Ada Able'] },
    rows: { cash: [
      { name: 'Unrelated Person', numerator: 3, denominator: 4 },
      { name: 'Unrelated Person', numerator: 1, denominator: 4 },
      { name: 'Invalid Ratio', numerator: 1, denominator: 0 }
    ] }
  });
  const scores = prepared.scoreSources.get('cash');
  assert.equal(scores.size, 1);
  const key = core.scoreCellKey('service', prepared.people[0].id, 'cash');
  const report = core.buildReport(prepared, {}, new Map([[key, scores.keys().next().value]]));
  assert.equal(report.teams[0].rows[0].metrics.cash.value, 0.5);
  assert.equal(report.teams[1].rows[0].metrics.cash.missing, true);
  assert.equal(core.buildReport(prepared).teams[0].rows[0].metrics.cash.missing, true);
});
