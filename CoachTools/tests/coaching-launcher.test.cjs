'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('Both launch modes expose one searchable coaching app after manifest regeneration', () => {
  const manifest = JSON.parse(read('apps.json'));
  const window = {};
  vm.runInNewContext(read('apps-manifest.js'), { window });
  assert.deepEqual(JSON.parse(JSON.stringify(window.COACHTOOLS_MANIFEST)), manifest);
  assert.equal(manifest.apps.some(app => app.id === 'kpi-impact'), false);
  assert.ok(manifest.apps.find(app => app.id === 'coaching-gaps').keywords.includes('KPI Impact'));
  for (const file of ['apps/kpi-impact.html', 'apps/kpi-impact-galactic.html']) {
    assert.match(read(file), /name="coachtools-hidden" content="true"/);
  }
});

test('Legacy wrapper links keep parameters and hash while the embedded view stays put', () => {
  const script = read('apps/kpi-impact-galactic.html').match(/<script>([\s\S]*?)<\/script>/)[1];
  const href = 'file:///suite/apps/kpi-impact-galactic.html?week=4#report';
  const redirects = [];
  for (const url of [href, href.replace('?week', '?embedded=1&week')]) {
    vm.runInNewContext(script, { URL, location: { href: url, replace: next => redirects.push(next) } });
  }
  assert.deepEqual(redirects, ['file:///suite/apps/coaching-gaps.html?week=4&view=impact#report']);
});

test('Favorite and active KPI shortcuts migrate without duplicate or minimized coaching windows', () => {
  const source = read('shared/coachtools-desktop.js');
  const migration = source.slice(source.indexOf('function currentAppId('), source.indexOf('async function runStartupSequence('));
  const ids = ['coaching-gaps', 'kpi-impact', 'qa-scores'];
  const saved = { version: 1, ids, minimized: ['coaching-gaps'], activeId: 'kpi-impact' };
  const records = { favorites: ids, windows: saved };
  const openWindows = new Map();
  const state = {};
  const byId = new Map(ids.filter(id => id !== 'kpi-impact').map(id => [id, { id, file: 'apps/' + id + '.html' }]));
  vm.runInNewContext(migration + "\nmigrateShortcuts('favorites'); restoreOpenWindows();", {
    OPEN_APPS_KEY: 'windows', byId, state, openWindows, elements: { workspace: {}, desktop: {} },
    readJson: key => records[key], writeJson: (key, value) => { records[key] = value; },
    createDeferredWindow: (app, options) => openWindows.set(app.id, { ...app, ...options }),
    renderTaskbar() {}
  });
  assert.deepEqual([...records.favorites], ['coaching-gaps', 'qa-scores']);
  assert.equal(openWindows.size, 2);
  assert.equal(state.pendingRestoreActiveId, 'coaching-gaps');
  assert.equal(openWindows.get('coaching-gaps').minimized, false);
  assert.equal(openWindows.get('coaching-gaps').file, 'apps/coaching-gaps.html?view=impact');
});
