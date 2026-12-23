'use strict';
// Run with Playwright installed. Set CHROMIUM_CHANNEL=chrome to test the installed desktop browser.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const XLSX = require('../vendor/xlsx.full.min.js');
const { metrics } = require('../shared/stat-shell-core.js');

function workbook(name, rows) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Sheet 1');
  return { name: name + '.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(XLSX.write(book, { type: 'array', bookType: 'xlsx' })) };
}
function sample() {
  const kpi = [['', '', '', '', '', ...metrics.slice(0,19).map(m => m.header)]];
  const wipers = [['', 'COACH_FULL_NAME', 'EMPLOYEE_FULL_NAME', ...metrics.slice(19).map(m => m.header)]];
  for (const [manager, coach, size, hits, offers] of [
    ['East', 'Lake', 40, 3, 10], ['', 'River', 1, 2, 25], ['West', 'Hill', 1, 4, 5]
  ]) {
    if (manager) kpi.push(['', manager, 'Total', 'Total', 'Total', 0.75]);
    kpi.push(['', '', coach, 'Total', 'Total', 0.75]);
    wipers.push(['', coach, 'Total', hits * size, offers * size, hits / offers]);
    for (let i = 0; i < size; i++) {
      const name = coach + ' Rep ' + String(i + 1).padStart(2, '0');
      const n = 30 + i;
      kpi.push(['', '', '', name, 'MTD', (n + 118)/220, 0.9, 18, 20, n/100, n, 100, 5, 6, 5/6,
        1, 100, 100, 92, 100, 0.92, 87, 100, 0.87]);
      wipers.push(['', '', name, hits, offers, hits / offers]);
    }
  }
  return [workbook('Wipers',wipers), workbook('KPI',kpi)];
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.CHROMIUM_CHANNEL });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../apps/stat-shell.html')).href);
    const $ = s => page.locator(s);
    await $('#files').setInputFiles(sample());
    await $('#role').selectOption({label:'Coach'});
    await $('#personList button').filter({ hasText:'Lake' }).click();
    await $('#showPairs').check();
    await $('[title="Sort by Consumer Appointment Rate"]').click();
    const rows = $('#grid tbody tr:not(.total)');
    assert.equal(await rows.count(), 40);
    assert.equal(await rows.first().locator('.pair').nth(2).textContent(), '69/100');
    assert.equal(await $('#grid th:not(.person)').count(), 7);
    // Capture the UI payload before encoding. Canvas layouts and page breaks are tested independently.
    await page.evaluate(() => {
      window.exportStatShell = (model, format) => { window.last = { model, format }; };
    });
    async function exportReport(format, limit = 40, sortBy = '', direction = '') {
      await $('#export').click();
      assert.equal(await $('#exportSort').inputValue(), '');
      assert.ok(await $('#exportOrder').isDisabled());
      if (sortBy) await $('#exportSort').selectOption(sortBy);
      if (direction) await $('#exportOrder').selectOption(direction);
      await $('#sheetLimit').fill(String(limit));
      await $('[data-format=' + format + ']').click();
      await $('#formats').waitFor({state:'hidden'});
      const result = await page.evaluate(() => window.last);
      assert.equal(result.format, format);
      return result.model;
    }
    const full = await exportReport('pdf');
    assert.equal(full.rows.length, 40);
    assert.equal(full.columns.length, 7);
    assert.ok(full.summary);
    await $('#grid thead input').uncheck();
    assert.ok(await $('#export').isDisabled());
    await rows.nth(1).locator('input').check();
    await rows.nth(3).locator('input').check();
    for (const format of ['pdf','png','print']) {
      const selected = await exportReport(format, 20);
      assert.deepEqual(selected.rows.map(r => r.name), ['Lake Rep 39','Lake Rep 37']);
      assert.deepEqual(selected.rows.map(r => r.values[2].rank), [2,4]);
      assert.equal(selected.rows[0].values[2].pair, '68/100');
      assert.equal(selected.rowsPerPage, 20);
      assert.equal(selected.summary, null);
      assert.deepEqual(selected.columns, full.columns);
      const reversed = await exportReport(format, 1, 'Consumer Appointment Rate', 'asc');
      assert.deepEqual(reversed.rows, selected.rows.slice().reverse());
      assert.equal(reversed.rowsPerPage, 1);
      const byName = await exportReport(format, 1, 'name');
      assert.deepEqual(byName.rows, reversed.rows);
      const descending = await exportReport(format, 1, 'Consumer Appointment Rate');
      assert.deepEqual(descending.rows, selected.rows);
      assert.equal(await rows.first().locator('.pair').nth(2).textContent(), '69/100');
    }
    await $('#find').fill('Rep 39');
    const filtered = await exportReport('pdf');
    assert.equal(filtered.rows.length, 1);
    assert.equal(filtered.rows[0].name, 'Lake Rep 39');
    await $('#find').fill('');
    await $('#counts').click();
    await $('#next').click();
    const countPage = await exportReport('pdf');
    assert.equal(countPage.rows.length, 2);
    assert.equal(countPage.columns.length, await $('#grid th:not(.person)').count());
    assert.ok(countPage.columns.every(c => !c.header.endsWith('Rate')));
    assert.ok(countPage.rows.every(r => r.values.every(v => !v.pair)));
    await $('#who').click();
    await $('#everyone').click();
    await $('#level').selectOption('managers');
    const managers = await exportReport('pdf');
    const east = managers.rows.find(row => row.name === 'East');
    assert.equal(east.values.at(-1).pair, '122/425');
    assert.equal(east.values.at(-1).text, '28.7%');
    assert.equal(east.values.at(-1).rank, 2);
    assert.match(east.coverage, /2\/2/);
    await $('[data-mode="Referral"]').click();
    const referral = await exportReport('pdf');
    assert.equal(referral.columns.length, 4);
    assert.equal(referral.rows.length, 2);
    assert.ok(referral.rows.every(r => r.values.every(v => v.text === '—')));
    await $('#configure').click();
    await $('#teamsTab').click();
    await $('#coachSearch').fill('riv');
    assert.equal(await $('#coachList button').count(), 1);
    await $('#coachList button').click();
    await $('#settings button[type=submit]').click();
    const moved = await exportReport('pdf');
    assert.equal(moved.rows.find(r => r.name === 'East').values.at(-1).pair, '2/25');
    await $('#level').selectOption('reps');
    assert.equal(await rows.count(), 1);
    assert.match(await rows.innerText(), /River Rep/);
    await $('#configure').click();
    await $('#teamsTab').click();
    await $('#resetTeams').click();
    await $('#cutoff').fill('50');
    await $('#settings button[type=submit]').click();
    assert.equal(await rows.count(), 42);
    await $('#configure').click();
    await $('#teamsTab').click();
    await $('#cutoff').fill('20');
    await $('#settings button[type=submit]').click();
    assert.match(await rows.innerText(), /No matches in this group/);
    await $('#showPairs').uncheck();
    assert.equal(await $('.pair').count(), 0);
    assert.deepEqual(errors, []);
    console.log('Stat Shell selection, counts and manager export checks passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });

