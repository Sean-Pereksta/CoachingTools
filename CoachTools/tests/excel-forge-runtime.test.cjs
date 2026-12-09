const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');
const vm = require('node:vm');
const { Worker: ThreadWorker } = require('node:worker_threads');

const root = path.resolve(__dirname, '..');
const app = path.join(root, 'apps/excel-forge');

class Element {
  constructor(tag, text = '') {
    this.tagName = tag.toUpperCase();
    this.text = text;
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.listeners = {};
  }
  get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
  set textContent(text) { this.replaceChildren(); this.text = String(text); }
  get lastElementChild() { return this.children.at(-1); }
  append(...children) {
    for (const child of children) {
      this.children.push(child);
      child.parent = this;
    }
  }
  replaceChildren(...children) { this.children = []; this.text = ''; this.append(...children); }
  replaceWith(element) {
    this.parent.children[this.parent.children.indexOf(this)] = element;
    element.parent = this.parent;
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(name, listener) { this.listeners[name] = listener; }
  click() { this.listeners.click?.({ target: this }); }
  focus() {}
  getContext() { return null; }
  *descendants() {
    for (const child of this.children) { yield child; yield* child.descendants(); }
  }
  querySelector(selector) {
    const elements = [...this.descendants()];
    if (selector === '[data-project-list]') return elements.find(element => Object.hasOwn(element.dataset, 'projectList'));
    return elements.find(element => selector.split(',').some(part => element.tagName.toLowerCase() === part.trim()));
  }
}

function mountHostedApp(t, flow, appData) {
  const page = new Element('div');
  const blobs = new Map();
  const workers = new Set();
  const downloads = [];
  const week = {
    id: 'weeklyRetail', datasetId: 'retail-week-1', datasetType: 'weeklyRetail', originalFileName: 'Retail Week.xlsx', current: true,
    workbookSheets: [{ sheetName: 'Performance', header: ['Date', 'Representative', 'Appointments'], headerRow: 0, columnCount: 3, rowCount: 6 }],
  };
  let blobId = 0;
  class BrowserWorker {
    #terminated = false;
    #ready;
    constructor(url) {
      this.#ready = blobs.get(url).text().then(source => {
        if (this.#terminated) return;
        const worker = new ThreadWorker(`
          const { parentPort } = require('node:worker_threads');
          globalThis.self = globalThis;
          globalThis.postMessage = (...args) => parentPort.postMessage(...args);
          ${source}
          parentPort.on('message', data => self.onmessage({ data }));
        `, { eval: true });
        workers.add(worker);
        worker.on('message', data => this.onmessage({ data }));
        worker.on('error', error => this.onerror(error));
        return worker;
      });
    }
    postMessage(data, transfers) {
      void this.#ready.then(worker => { if (!this.#terminated) worker.postMessage(data, transfers); });
    }
    terminate() {
      this.#terminated = true;
      void this.#ready.then(worker => worker?.terminate());
    }
  }

  const browser = vm.createContext({
    document: {
      documentElement: new Element('html'),
      getElementById: id => id === 'app' ? page : null,
      createTextNode: text => new Element('#text', text),
      createElement(tag) {
        const element = new Element(tag);
        if (tag === 'a') element.click = () => downloads.push({ name: element.download, blob: blobs.get(element.href) });
        return element;
      },
      addEventListener() {},
    },
    addEventListener() {},
    localStorage: { getItem: () => JSON.stringify({ flows: [flow] }), setItem() {} },
    CoachToolsData: { LABELS: { weeklyRetail: 'Weekly Retail' }, async getSavedWorkbookSources() { return [week]; } },
    CoachToolsAppData: appData,
    Worker: BrowserWorker, Node: Element, Blob, AbortController, TextEncoder, TextDecoder, structuredClone, performance,
    URL: {
      createObjectURL(blob) { const url = `blob:forge/${++blobId}`; blobs.set(url, blob); return url; },
      revokeObjectURL(url) { blobs.delete(url); },
    },
    setTimeout: (...args) => setTimeout(...args).unref(),
  });
  browser.window = browser;
  t.after(async () => { await Promise.all([...workers].map(worker => worker.terminate())); });
  for (const file of [path.join(root, 'shared/coachtools-excel-forge-data.js'), path.join(app, 'runtime/worker-source.js'), path.join(app, 'runtime/app.js')]) {
    vm.runInContext(readFileSync(file, 'utf8'), browser, { filename: file });
  }
  return {
    browser, page, downloads,
    click(label) {
      const button = [...page.descendants()].find(element => element.tagName === 'BUTTON' && element.textContent === label);
      assert.ok(button, `Expected button "${label}": ${page.textContent}`);
      button.click();
    },
  };
}

function storedReport() {
  const steps = [
    ['create-workbook', { alias: 'Report', sheetName: 'Report' }],
    ['set-cell', { book: 'Report', range: 'A2', value: 'Ada Lovelace' }],
    ['set-cell', { book: 'Report', range: 'A3', value: 'Missing Rep' }],
    ['set-cell', { book: 'Report', range: 'A4', value: 'Grace Hopper' }],
    ['set-variable', { variable: 'periodStart', value: '2026-11-01' }],
    ['storage.lookup', {
      sourceId: 'weeklyRetail', sourceSheet: 'Performance', columns: ['header:Appointments'],
      matchColumn: 'header:Representative', dateColumn: 'header:Date',
      startDate: '{{periodStart}}', endDate: '2026-11-30', keyMode: 'range', keyBook: 'Report', keyAddress: 'A2:A4',
      matchMode: 'first', outputMode: 'both', book: 'Report', cell: 'B1', variable: 'savedData',
    }],
    ['set-cell', { book: 'Report', range: 'D2', value: '{{savedData.value}}', valueType: 'number' }],
    ['export-workbook', { book: 'Report', name: 'Weekly report', format: 'xlsx' }],
  ];
  return { schemaVersion: 1, version: 1, id: 'saved-report', name: 'Saved data report', steps: steps.map(([action, params], index) => ({ id: `step-${index}`, action, params })) };
}

function scopedWorkbookStream() {
  const resume = Promise.withResolvers();
  const closed = Promise.withResolvers();
  let reads = 0;
  let waiting = false;
  return {
    get waiting() { return waiting; },
    resume: resume.resolve, closed: closed.promise,
    get reads() { return reads; },
    async *streamRows(type, options) {
      reads++;
      const { datasetId, sheetName, startRow, includeHeaders, signal } = options;
      assert.equal(type, 'weeklyRetail');
      assert.equal(datasetId, 'retail-week-1');
      assert.equal(sheetName, 'Performance');
      assert.equal(startRow, 1);
      assert.equal(includeHeaders, false);
      try {
        yield { rows: [['2026-10-31', 'Ada Lovelace', 900], ['11/08/2026', '  ADA   Lovelace ', 4], ['11/07/2026', 'Alex Smith', 99]] };
        waiting = true;
        await new Promise((resolve, reject) => {
          if (signal.aborted) return reject(signal.reason);
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          resume.promise.then(resolve);
        });
        yield { rows: [['11/09/2026', 'Ada Lovelace', 17], [new Date('2026-11-10T12:00:00Z'), 'Grace Hopper', 12]] };
      } finally { closed.resolve(signal.aborted); }
    },
  };
}

async function until(check, message) {
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail(typeof message === 'function' ? message() : message);
}

test('shipped Excel Forge starts from a saved flow, reports read progress, and exports saved columns', { timeout: 12000 }, async t => {
  const storage = scopedWorkbookStream();
  const { browser, page, click, downloads } = mountHostedApp(t, storedReport(), storage);
  const [file] = await browser.ExcelForgeSavedData.catalog();
  assert.equal(file.name, 'Retail Week.xlsx');
  assert.equal(file.sheets[0].columns[2].ref, 'header:Appointments');
  assert.equal(storage.reads, 0);

  click('Run a saved flow');
  click('Start flow');
  await until(() => storage.waiting, () => `The saved data read did not start: ${page.textContent}`);
  await until(() => page.textContent.includes('Read 3 saved rows.'), 'The run did not display in-progress row counts.');
  storage.resume();
  await until(() => page.textContent.includes('Run complete'), () => `The run did not finish: ${page.textContent}`);
  click('Download');
  const { name, blob } = downloads[0];
  const { readWorkbook } = await import(pathToFileURL(path.join(app, 'src/workbooks.mjs')));
  const workbook = await readWorkbook(new Uint8Array(await blob.arrayBuffer()), name);
  const [sheet] = workbook.worksheets;
  assert.equal(name, 'Weekly report.xlsx');
  assert.equal(sheet.getCell('B1').value, 'Appointments');
  assert.equal(sheet.getCell('B2').value, 4);
  assert.equal(sheet.getCell('B3').value, null);
  assert.equal(sheet.getCell('B4').value, 12);
  assert.equal(sheet.getCell('D2').value, 4);
});

test('stopping the shipped Excel Forge run cancels a saved data read already in flight', { timeout: 12000 }, async t => {
  const storage = scopedWorkbookStream();
  const { page, click, downloads } = mountHostedApp(t, storedReport(), storage);
  click('Run a saved flow');
  click('Start flow');
  await until(() => storage.waiting, () => `The saved data read did not start: ${page.textContent}`);
  click('Stop run');
  assert.equal(await storage.closed, true);
  await until(() => page.textContent.includes('Run stopped'), 'The run did not show its stopped status.');
  assert.equal(downloads.length, 0);
});
