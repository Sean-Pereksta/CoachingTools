'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const BASELINE_KEY = 'coachtools.desktop.cleanUploadBaseline.v1';
const baseline = { scope: { mode: 'all' }, datasetTypes: ['qa'], files: [{ name: 'QA.csv' }] };
const tick = () => new Promise(resolve => setImmediate(resolve));
function events(target = {}) {
  const listeners = new Map();
  target.addEventListener = (type, fn, options) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push({ fn, once: options?.once });
  };
  target.removeEventListener = (type, fn) => listeners.set(type, (listeners.get(type) || []).filter(item => item.fn !== fn));
  target.dispatchEvent = event => {
    for (const item of [...(listeners.get(event.type) || [])]) {
      if (item.once) target.removeEventListener(event.type, item.fn);
      item.fn(event);
    }
  };
  return target;
}
function folder(name, fileName = 'QA.csv') {
  const file = { name: fileName, size: 5, lastModified: 1 };
  const fileHandle = { kind: 'file', getFile: async () => file };
  return {
    kind: 'directory', name, file, fileHandle,
    queryPermission: async () => 'granted',
    resolve: async handle => handle === fileHandle ? [fileName] : null,
    async *entries() { yield [fileName, fileHandle]; },
    getDirectoryHandle() { throw Error('Do not substitute a storage subfolder for the selected folder'); }
  };
}
function harness(options = {}) {
  const selected = options.selected || folder('Selected exports');
  const disk = options.disk || { handle: null };
  const calls = { folders: 0, filePickers: [], imported: [], analyzed: [], saved: [], input: 0, scans: 0 };
  const savedBaseline = Object.hasOwn(options, 'baseline') ? options.baseline : baseline;
  const local = new Map();
  if (savedBaseline !== null) local.set(BASELINE_KEY, JSON.stringify(savedBaseline));
  const input = { removeAttribute() {}, click() { calls.input++; }, addEventListener() {} };
  const dialog = events({
    open: false,
    showModal() { this.open = true; },
    close() {
      if (!this.open) return;
      this.open = false;
      setImmediate(() => {
        const event = { type: 'close', target: this };
        this.onclose?.(event);
        this.dispatchEvent(event);
      });
    },
    setAttribute(name, value) { this[name] = value; }
  });
  const prompt = {
    cleanUploadStep: dialog,
    cleanUploadStepTitle: {},
    cleanUploadStepOkay: {},
    cleanUploadStepFolder: {},
    cleanUploadStepFiles: {},
    cleanUploadStepDirectory: {}
  };
  const progress = {
    importProgress: { hidden: true },
    importClose: { hidden: true },
    importProgressFill: { style: {}, parentElement: { setAttribute(name, value) { this[name] = value; } } },
    importCurrentSource: {},
    importSummary: {},
    importSteps: { replaceChildren(...steps) { this.steps = steps; } }
  };
  const document = events({ readyState: 'complete',
    getElementById: id => id === 'quickDataInput' ? input : prompt[id] || progress[id] || null,
    querySelector: () => ({}),
    createElement: () => ({ dataset: {}, click() { calls.scans++; }, remove() {} }),
    body: { appendChild() {} }
  });
  const context = events({ document, console, setTimeout, clearTimeout,
    location: { protocol: options.protocol || 'file:' },
    localStorage: { getItem: key => local.get(key) || null, setItem: (key, value) => local.set(key, value) },
    indexedDB: { open() {
      const request = {};
      const open = () => {
        request.result = { close() {}, transaction(store, mode) {
          const tx = { objectStore: () => ({
            get() { const read = {}; queueMicrotask(() => { read.result = disk.handle; read.onsuccess(); }); return read; },
            put(handle) { queueMicrotask(() => { disk.handle = handle; tx.oncomplete(); }); },
            delete() { queueMicrotask(() => { disk.handle = null; tx.oncomplete(); }); }
          }) };
          return tx;
        } };
        request.onsuccess();
      };
      if (options.delayLoad && !calls.releaseLoad) calls.releaseLoad = open;
      else queueMicrotask(open);
      return request;
    } },
    showDirectoryPicker: async () => { calls.folders++; if (options.abortFolder) throw { name: 'AbortError' }; return selected; },
    showOpenFilePicker: async pickerOptions => {
      calls.filePickers.push(pickerOptions);
      if (options.abortFiles) throw { name: 'AbortError' };
      return [options.outsideFile || selected.fileHandle];
    },
    CoachToolsImport: {
      analyzeFiles: async files => { calls.analyzed.push(...files); return { recognized: files.map(file => ({ file, classification: { id: 'qa' } })), errors: [], needsReview: [] }; },
      saveRecognizedEntry: async entry => { calls.saved.push(entry.file); return { status: 'saved' }; }
    },
    CoachToolsSmartImport: { async importFiles(files) {
      calls.imported.push(...files);
      if (!options.cancelImport) context.dispatchEvent({ type: 'coachtools:clean-upload-baseline' });
    } }
  });
  context.window = context;
  vm.createContext(context);
  for (const file of ['coachtools-remembered-scope.js', 'coachtools-remembered-data.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../shared', file), 'utf8'), context);
  }
  // Folder behavior is tested against the import service contract; scope replay
  // and authoritative import behavior have separate existing integration tests.
  context.CoachToolsImport = {
    analyzeFiles: async files => { calls.analyzed.push(...files); return { recognized: files.map(file => ({ file, classification: { id: 'qa' } })), errors: [], needsReview: [] }; },
    saveRecognizedEntry: async entry => { calls.saved.push(entry.file); return { status: 'saved' }; }
  };
  const api = context.CoachToolsRememberedData;
  const continueUpload = () => prompt.cleanUploadStepOkay.onclick();
  return { context, calls, selected, disk, api, dialog, prompt, progress, continueUpload,
    async completeCleanUpload() {
      const upload = api.cleanUploadFromDirectory();
      continueUpload();
      await tick();
      if (dialog.open) continueUpload();
      await upload;
    },
    click(action) { document.dispatchEvent({ type: 'click', target: { closest: () => ({ dataset: { action } }) }, preventDefault() {}, stopImmediatePropagation() {} }); }
  };
}

test('Clean Upload click remembers the exact folder; first Update reads it without a second picker', async () => {
  const h = harness();
  h.click('clean-upload-data');
  assert.equal(h.dialog.open, true);
  assert.match(h.prompt.cleanUploadStepTitle.textContent, /Step 1 of 2/);
  assert.equal(h.dialog['aria-describedby'], 'cleanUploadFolderDirections');
  assert.equal(h.prompt.cleanUploadStepFolder.hidden, false);
  assert.equal(h.prompt.cleanUploadStepFiles.hidden, true);
  assert.equal(h.calls.folders, 0);
  assert.equal(h.calls.filePickers.length, 0);

  h.continueUpload();
  await tick();
  assert.equal(h.calls.folders, 1);
  assert.equal(h.dialog.open, true);
  assert.match(h.prompt.cleanUploadStepTitle.textContent, /Step 2 of 2/);
  assert.equal(h.dialog['aria-describedby'], 'cleanUploadFileDirections');
  assert.equal(h.prompt.cleanUploadStepDirectory.textContent, 'Selected exports');
  assert.equal(h.prompt.cleanUploadStepFolder.hidden, true);
  assert.equal(h.prompt.cleanUploadStepFiles.hidden, false);
  assert.equal(h.calls.filePickers.length, 0);

  h.continueUpload();
  await tick();
  assert.equal(h.dialog.open, false);
  assert.equal(h.calls.input, 0);
  assert.equal(h.calls.filePickers[0].startIn, h.selected);
  assert.equal(h.calls.filePickers[0].multiple, true);
  assert.deepEqual(h.calls.imported, [h.selected.file]);
  assert.equal(h.disk.handle, h.selected);
  await h.api.runUpdate();
  assert.equal(h.calls.folders, 1);
  assert.deepEqual(h.calls.saved, [h.selected.file]);
});

test('successful later Clean Upload replaces the folder and survives reload', async () => {
  const old = folder('Old exports');
  const h = harness({ disk: { handle: old } });
  await tick();
  await h.completeCleanUpload();
  const reload = harness({ disk: h.disk });
  await reload.api.runUpdate();
  assert.equal(reload.calls.folders, 0);
  assert.deepEqual(reload.calls.saved, [h.selected.file]);
});

test('Update opens progress immediately and imports the saved folder once', async () => {
  const saved = folder('Saved exports');
  const h = harness({ disk: { handle: saved }, delayLoad: true });
  h.click('update-data');
  assert.equal(h.progress.importProgress.hidden, false);
  assert.equal(h.progress.importClose.hidden, true);
  assert.equal(h.progress.importCurrentSource.textContent, 'Preparing Update Data');
  assert.match(h.progress.importSummary.textContent, /Retrieving your Clean Upload sources/);
  assert.equal(h.api.isBusy(), true);

  h.click('update-data');
  assert.equal(h.calls.analyzed.length, 0);
  h.calls.releaseLoad();
  await tick();

  assert.equal(h.calls.folders, 0);
  assert.deepEqual(h.calls.analyzed, [saved.file]);
  assert.deepEqual(h.calls.saved, [saved.file]);
  assert.equal(h.progress.importProgressFill.style.width, '100%');
  assert.equal(h.progress.importClose.hidden, false);
  assert.equal(h.api.isBusy(), false);
});

for (const [label, savedBaseline] of [
  ['the saved Clean Upload baseline is absent', null],
  ['the selected source has no saved filenames', { scope: { mode: 'all' }, datasetTypes: ['qa'] }]
]) {
  test(`Update asks for Clean Upload before waiting for the folder when ${label}`, async () => {
    const saved = folder('Saved exports');
    let reads = 0;
    const entries = saved.entries;
    saved.entries = function () {
      reads++;
      return entries.call(this);
    };
    const h = harness({ baseline: savedBaseline, disk: { handle: saved }, delayLoad: true });
    h.click('update-data');
    await tick();

    assert.equal(h.progress.importProgress.hidden, false);
    assert.equal(h.progress.importClose.hidden, false);
    assert.match(h.progress.importSummary.textContent, /Clean Upload/i);
    assert.equal(h.api.isBusy(), false);

    h.calls.releaseLoad();
    await tick();
    assert.equal(h.calls.folders, 0);
    assert.equal(h.calls.input, 0);
    assert.equal(h.calls.scans, 0);
    assert.equal(reads, 0);
    assert.deepEqual(h.calls.analyzed, []);
    assert.deepEqual(h.calls.saved, []);
    assert.equal(h.disk.handle, saved);
  });
}

test('a saved folder read failure displays an error and allows a retry with that folder', async () => {
  const saved = folder('Saved exports');
  const entries = saved.entries;
  let scans = 0;
  saved.entries = function () {
    if (scans++ === 0) throw Error('Exports temporarily unavailable');
    return entries.call(this);
  };
  const h = harness({ disk: { handle: saved } });
  await h.api.runUpdate();

  assert.equal(h.progress.importProgress.hidden, false);
  assert.equal(h.progress.importClose.hidden, false);
  assert.match(h.progress.importSummary.textContent, /Exports temporarily unavailable/);
  assert.equal(h.api.isBusy(), false);
  assert.deepEqual(h.calls.saved, []);

  await h.api.runUpdate();
  assert.equal(h.calls.folders, 0);
  assert.deepEqual(h.calls.saved, [saved.file]);
  assert.match(h.progress.importSummary.textContent, /source refreshed/);
  assert.equal(h.api.isBusy(), false);
});

test('cancelling the Update folder picker leaves a visible result and releases the update', async () => {
  const options = { abortFolder: true };
  const h = harness(options);
  await h.api.runUpdate();

  assert.equal(h.progress.importProgress.hidden, false);
  assert.equal(h.progress.importClose.hidden, false);
  assert.match(h.progress.importSummary.textContent, /Update cancelled/);
  assert.equal(h.api.isBusy(), false);

  options.abortFolder = false;
  await h.api.runUpdate();
  assert.equal(h.calls.folders, 2);
  assert.deepEqual(h.calls.saved, [h.selected.file]);
  assert.equal(h.api.isBusy(), false);
});

for (const option of ['abortFolder', 'abortFiles', 'cancelImport']) {
  test(`${option} preserves the previous folder`, async () => {
    const old = folder('Old exports');
    const h = harness({ disk: { handle: old }, [option]: true });
    await tick();
    await h.completeCleanUpload();
    assert.equal(h.disk.handle, old);
    await h.api.runUpdate();
    assert.deepEqual(h.calls.saved, [old.file]);
  });
}

test('cancelling either instruction closes the prompt without changing the saved folder', async () => {
  const old = folder('Old exports');
  const h = harness({ disk: { handle: old } });
  await tick();

  const firstUpload = h.api.cleanUploadFromDirectory();
  h.dialog.oncancel({ preventDefault() {} });
  await firstUpload;
  assert.equal(h.dialog.open, false);
  assert.equal(h.calls.folders, 0);

  const secondUpload = h.api.cleanUploadFromDirectory();
  h.continueUpload();
  await tick();
  h.dialog.oncancel({ preventDefault() {} });
  await secondUpload;
  assert.equal(h.dialog.open, false);
  assert.equal(h.calls.folders, 1);
  assert.equal(h.calls.filePickers.length, 0);
  assert.equal(h.calls.imported.length, 0);
  assert.equal(h.disk.handle, old);
  assert.equal(h.api.isBusy(), false);
});

test('closing the Clean Upload dialog releases Update Data', { timeout: 1000 }, async () => {
  const saved = folder('Saved exports');
  const h = harness({ disk: { handle: saved } });
  const upload = h.api.cleanUploadFromDirectory();
  assert.equal(h.dialog.open, true);
  h.dialog.close();
  await upload;

  assert.equal(h.api.isBusy(), false);
  assert.equal(h.calls.folders, 0);
  await h.api.runUpdate();
  assert.deepEqual(h.calls.saved, [saved.file]);
});

test('files outside the chosen directory are rejected before import', async () => {
  const old = folder('Old exports');
  const h = harness({ disk: { handle: old }, outsideFile: folder('Other folder').fileHandle });
  await tick();
  await h.completeCleanUpload();
  assert.equal(h.calls.imported.length, 0);
  assert.equal(h.disk.handle, old);
});

test('late startup folder read cannot overwrite the newly connected folder', async () => {
  const h = harness({ delayLoad: true });
  await h.completeCleanUpload();
  h.disk.handle = folder('Stale startup handle');
  h.calls.releaseLoad();
  await tick();
  await h.api.runUpdate();
  assert.deepEqual(h.calls.saved, [h.selected.file]);
});

test('localhost Update uses the selected folder instead of launcher storage', async () => {
  const h = harness({ protocol: 'http:' });
  await h.completeCleanUpload();
  await h.api.runUpdate();
  assert.equal(h.calls.scans, 0);
  assert.deepEqual(h.calls.saved, [h.selected.file]);
});

test('localhost without a saved folder retains the launcher scanner', async () => {
  const h = harness({ protocol: 'http:' });
  await h.api.runUpdate();
  assert.equal(h.calls.scans, 1);
});

test('launcher fallback receives remembered names and only runs once while its scan is pending', async () => {
  const h = harness({ protocol: 'http:' });
  h.context.localStorage.setItem('coachtools.desktop.updateSourceNames.v1', JSON.stringify({ qa: ['Recent QA.csv'] }));
  let releaseScan;
  const pendingScan = new Promise(resolve => { releaseScan = resolve; });
  const requests = [];
  h.context.CoachToolsDesktop = {
    scanStorage(options) {
      requests.push(options);
      return pendingScan;
    }
  };

  const update = h.api.runUpdate();
  await tick();
  await h.api.runUpdate();
  assert.equal(h.progress.importProgress.hidden, false);
  assert.equal(h.api.isBusy(), true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].manual, true);
  assert.equal(requests[0].rememberedNames.qa[0], 'Recent QA.csv');
  assert.equal(h.calls.scans, 0);

  releaseScan();
  await update;
  assert.equal(h.api.isBusy(), false);
});

test('unsupported browsers and ordinary Upload retain manual selection', async () => {
  const h = harness();
  h.click('quick-upload-data');
  assert.equal(h.calls.input, 1);
  delete h.context.showOpenFilePicker;
  h.click('clean-upload-data');
  assert.equal(h.calls.input, 2);
  assert.equal(h.calls.folders, 0);
});

test('permission can be reauthorized without selecting the folder again', async () => {
  const selected = folder('Saved exports');
  selected.queryPermission = async () => 'prompt';
  let requests = 0;
  selected.requestPermission = async () => { requests++; return 'granted'; };
  const h = harness({ disk: { handle: selected } });
  await h.api.runUpdate();
  assert.equal(requests, 1);
  assert.equal(h.calls.folders, 0);
  assert.deepEqual(h.calls.saved, [selected.file]);
});

function records(names) {
  return names.map((name, index) => ({ path: `exports/${name}`, file: { name, size: 5, lastModified: index + 1 } }));
}

for (const [department, type] of [['Retail', 'weeklyRetail'], ['Referral', 'weeklyReferral']]) {
  for (const separator of [' ', '_', '-']) {
    test(`${department} weekly CSV matches ${JSON.stringify(separator)} separators and added filename text`, () => {
      const h = harness();
      const name = `October updated team statistics ${department}${separator}Weekly extra report details (12).CSV`;
      const files = records([name]);
      const result = h.api.selectBaselineCandidates(files, {
        files: [{ name: `${department} Weekly.csv` }], datasetTypes: [type]
      }, {});
      assert.deepEqual(Array.from(result), files);
    });
  }
}

test('newest matching weekly CSV replaces an exact older filename without crossing departments', () => {
  const h = harness();
  const files = records([
    'Retail Weekly.csv',
    'October Retail-Weekly export for all current teams.csv',
    'October Referral_Weekly export for all current teams.csv',
    'October Retail-Monthly export for all current teams.csv',
    'Retail Weekly.csv.bak'
  ]);
  const result = h.api.selectBaselineCandidates(files, {
    files: [{ name: 'Retail Weekly.csv' }], datasetTypes: ['weeklyRetail']
  }, { weeklyReferral: ['Referral Weekly.csv'] });
  assert.deepEqual(Array.from(result), [files[1]]);
});

test('both selected weekly sources are found even when baseline files used unrelated names', () => {
  const h = harness();
  const files = records(['Retail_Weekly new column layout.csv', 'Referral-Weekly new column layout.csv']);
  const result = h.api.selectBaselineCandidates(files, {
    files: [{ name: 'legacy.csv' }], datasetTypes: ['weeklyRetail', 'weeklyReferral']
  }, {});
  assert.deepEqual(Array.from(result), files);
});

test('weekly broad matching excludes ambiguous names and leaves other selected sources unchanged', () => {
  const h = harness();
  const files = records(['QA.csv', 'Retail Weekly Referral Weekly.csv', 'Unrelated Retail Weekly notes.txt']);
  const result = h.api.selectBaselineCandidates(files.slice(0, 2), {
    files: [{ name: 'QA.csv' }], datasetTypes: ['qa']
  }, {});
  assert.deepEqual(Array.from(result), [files[0]]);
  const weekly = h.api.selectBaselineCandidates(files.slice(0, 2), {
    files: [{ name: 'Retail Weekly.csv' }], datasetTypes: ['weeklyRetail']
  }, {});
  assert.equal(weekly.length, 0);
});
