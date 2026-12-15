'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../shared/stat-shell-export.js'), 'utf8');

const themes = [
  ['Summit', 'summit'], ['Rainshine', 'rain'], ['Violet hour', 'violet'],
  ['Golden city', 'city'], ['Field notes', 'notes'], ['Daybreak', 'day']
].map(([name, style]) => ({ name, style, ink: '#163841', accent: '#ffdd88', url: style + '.webp' }));

function report(theme, rows, stats, summary) {
  const columns = Array.from({ length: stats }, (_, j) => ({
    header: 'Metric ' + j, label: 'M' + j, goal: '85%'
  }));
  function row(i) {
    return {
      name: i ? 'Rep' + i : 'Total', coach: 'Coach' + i, manager: 'Lead',
      values: columns.map((_, j) => ({
        text: i + '.' + String(j).padStart(2, '0') + '%', rank: i || null, met: [true, false, null][j % 3]
      }))
    };
  }
  return {
    mode: 'Retail', title: 'Example', subtitle: 'Sample team', period: 'MTD', rankNote: 'Rank note',
    theme, columns, fields: ['name', 'coach', 'manager'].map(key => ({ key, label: key })),
    rows: Array.from({ length: rows }, (_, i) => row(i + 1)), summary: summary ? row(0) : null
  };
}

// Capture the actual pages passed to the encoders, before the exporter releases each canvas.
async function render(model, format, extension) {
  const pages = [], downloads = [];
  function canvas() {
    const labels = [], shapes = [];
    let scale = 1, artworkBottom = 0;
    const gradient = () => ({ addColorStop() {} });
    const ctx = {
      scale(x) { scale = x; },
      drawImage(...args) {
        const [, y, , h] = args.slice(-4);
        artworkBottom = Math.max(artworkBottom, y + h);
      },
      measureText(s) { return { width: s.length * 8 }; },
      createLinearGradient: gradient, createRadialGradient: gradient,
      fillText(text, x, y) { labels.push({ text, x, y }); },
      fillRect(...args) { shapes.push(args); },
      roundRect(...args) { shapes.push(args); }
    };
    const context = new Proxy(ctx, { get: (target, k) => target[k] ?? (() => {}) });
    const snapshot = () => ({ labels, shapes, artworkBottom, height: el.height / scale, width: el.width / scale });
    const el = { getContext: () => context, toDataURL: snapshot, toBlob: cb => cb(snapshot()) };
    return el;
  }
  class PDF {
    internal = { pageSize: { getWidth: () => 842, getHeight: () => 595 } };
    addPage() {}
    addImage(page) { pages.push(page); }
    output() { return {}; }
  }
  class Zip {
    file(name, page) { pages.push(page); }
    async generateAsync() { return {}; }
  }
  const window = { jspdf: { jsPDF: PDF }, JSZip: Zip };
  vm.runInNewContext(source, {
    window, location: { protocol: 'https:' }, setTimeout: cb => cb(),
    Image: class { naturalWidth = 1024; naturalHeight = 480; async decode() {} },
    URL: { createObjectURL(file) { if (file.labels) pages.push(file); return 'blob:report'; }, revokeObjectURL() {} },
    document: {
      body: { append() {} },
      createElement: tag => tag === 'canvas' ? canvas() : { click() { downloads.push(this.download); }, remove() {} }
    }
  });
  await window.exportStatShell(model, format);
  assert.deepEqual(downloads.map(name => name.split('.').pop()), [extension]);
  return pages;
}

function verify(model, pages) {
  const actual = [];
  for (const { labels, width, height, artworkBottom } of pages) {
    const named = pattern => labels.filter(t => pattern.test(t.text));
    const people = named(/^Rep\d+$/), columns = named(/^M\d+$/);
    assert.ok(people.length && columns.length, 'every page contains rows and column labels');
    assert.ok(artworkBottom > people.at(-1).y, 'the background image extends behind the final row');
    assert.equal(named(/^Total$/).length, Number(!!model.summary));
    const footer = labels.find(t => t.text === model.rankNote);
    assert.ok(footer && footer.y < height);
    const values = named(/^\d+\.\d\d%$/);
    for (const item of [...people, ...values]) {
      assert.ok(item.x > 0 && item.x < width && item.y > columns[0].y && item.y + 12 < footer.y,
        item.text + ' must fit within the printable table');
    }
    const reps = people.map(p => model.rows[Number(p.text.slice(3)) - 1]);
    assert.deepEqual(named(/^Coach\d+$/).map(p => p.text),
      (model.summary ? [model.summary, ...reps] : reps).map(r => r.coach));
    const expected = reps.flatMap(row => columns.map(c => row.values[Number(c.text.slice(1))].text));
    const cells = values.map(v => v.text).filter(v => !v.startsWith('0.'));
    assert.deepEqual(cells, expected, 'each page keeps values under the correct columns in roster order');
    actual.push(...cells);
  }
  assert.deepEqual(actual.sort(), model.rows.flatMap(r => r.values.map(v => v.text)).sort(),
    'every rep/metric pair is exported exactly once across all pages');
}

test('each background changes row geometry in the exported image', async () => {
  const layouts = new Set();
  for (const theme of themes) {
    const model = report(theme, 5, 4, false);
    const pages = await render(model, 'png', 'png');
    assert.equal(pages.length, 1);
    verify(model, pages);
    const { labels, shapes } = pages[0];
    const [first, second] = labels.filter(t => /^Rep\d+$/.test(t.text));
    const spacing = second.y - first.y;
    const rowShapes = shapes.filter(([, y]) => y >= first.y && y < second.y);
    layouts.add(JSON.stringify([spacing, first.x, rowShapes]));
  }
  assert.equal(layouts.size, themes.length, 'a header image change alone must not pass');
});

test('every theme paginates manager reports horizontally and vertically without losing rows', async () => {
  for (const theme of themes) {
    const pdf = report(theme, 53, 22, true);
    verify(pdf, await render(pdf, 'pdf', 'pdf'));
    const png = report(theme, 76, 7, true);
    verify(png, await render(png, 'png', 'zip'));
  }
});
