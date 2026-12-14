'use strict';
// Run with Playwright installed, optionally setting CHROMIUM_CHANNEL=chrome or CHROMIUM_PATH.
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { parseDelimited } = require('../shared/weekly-data-builder-core.js');
const app = pathToFileURL(path.resolve(__dirname, '../apps/weekly-data-builder.html')).href;
const file = (name, text) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });

async function exportedRows(page, selector) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  return parseDelimited(await readFile(await download.path(), 'utf8'), ',').rows;
}

async function weeklyReport(page) {
  // It is already Sunday in UTC. Only the local calendar should decide the default.
  await page.clock.setFixedTime(new Date('2026-12-12T23:30:00-05:00'));
  await page.goto(app);
  assert.equal(await page.inputValue('#publicationDate'), '2026-12-05');
  await page.clock.setFixedTime(new Date('2026-12-14T08:00:00-05:00'));
  await page.reload();
  assert.equal(await page.inputValue('#publicationDate'), '2026-12-12');
  await page.fill('#publicationDate', '2026-12-09');
  await page.click('#demoBtn');
  await page.waitForSelector('#exportBtn:enabled');
  const [, history, ...added] = await exportedRows(page, '#exportBtn');
  assert.equal(history[0], '1/4/2026');
  assert.ok(added.length > 0 && added.every(row => row[0] === '12/9/2026'));
  await page.click('#lastSaturday');
  assert.equal(await page.inputValue('#publicationDate'), '2026-12-12');
  assert.equal(await page.isDisabled('#exportBtn'), true);

  await page.selectOption('#updateMode', 'modify');
  await page.fill('#publicationDate', '2026-01-04');
  await page.check('#addNew');
  await page.click('#buildBtn');
  await page.waitForSelector('#finalizeModifyBtn:enabled');
  assert.equal(await page.isDisabled('#exportBtn'), true);
  await page.click('#finalizeModifyBtn');
  assert.equal(await page.isEnabled('#exportBtn'), true);
  await page.fill('#publicationDate', '2026-01-05');
  assert.equal(await page.isDisabled('#exportBtn'), true);

  await page.fill('#publicationDate', '');
  await page.selectOption('#updateMode', 'update-names');
  assert.ok(await page.isHidden('#publicationDate'));
  assert.ok(await page.isHidden('#lastSaturday'));
  await page.selectOption('#nameCapitalization', 'lower');
  await page.click('#updateNamesPreview');
  const [, renamed] = await exportedRows(page, '#updateNamesExport');
  assert.deepEqual(renamed, history.map((cell, i) => i === 1 || i === 2 ? cell.toLowerCase() : cell));
  await page.selectOption('#nameCapitalization', 'preserve');
  await page.selectOption('#updateMode', 'add');
  await page.click('#resetBtn');
  assert.equal(await page.inputValue('#publicationDate'), '2026-12-12');
}

async function combineFiles(page) {
  await page.fill('#publicationDate', '2026-12-10');
  await page.click('#openStitch');
  await page.fill('#stitchFirst', 'Coach');
  await page.setInputFiles('#stitchFiles', [
    file('first.csv', 'Report title\nCoach,Name,Wipers Accepted,Wipers Offered,Notes\nA,Rep One,0,3,"a, b"\n\nCoach,Name,Wipers Accepted,Wipers Offered,Notes\nB,Rep Two,2,5,'),
    file('second.tsv', 'Title\n\nWipers Offered\tCOACH\tTeam\tName\tWipers Accepted\n7\tC\tEast\tRep Three\t1'),
    file('wrong-order.csv', 'Name,Coach,Wipers Accepted,Wipers Offered\nIgnore,D,1,4')
  ]);
  assert.equal(await page.isDisabled('#stitchBuild'), true);
  await page.fill('#stitchSecond', ' name ');
  await page.click('#stitchPastePanel summary');
  await page.fill('#stitchPaste', 'Coach\tName\tWipers Offered\tWipers Accepted\nE\tRep Four\t12\t6');
  await page.click('#stitchAddPaste');
  await page.click('#stitchBuild');
  await page.waitForSelector('#stitchResult');
  const expected = [
    ['Coach', 'Name', 'Wipers Accepted', 'Wipers Offered', 'Notes', 'Team'],
    ['A', 'Rep One', '0', '3', 'a, b', ''],
    ['B', 'Rep Two', '2', '5', '', ''],
    ['C', 'Rep Three', '1', '7', '', 'East'],
    ['E', 'Rep Four', '6', '12', '', '']
  ];
  assert.deepEqual(await exportedRows(page, '#stitchExport'), expected);
  await page.click('#openWeekly');
  assert.equal(await page.inputValue('#publicationDate'), '2026-12-10');
  await page.selectOption('#updateMode', 'update-names');
  assert.ok(await page.isVisible('#updateNamesWorkspace'));
  await page.click('#openStitch');
  assert.ok(await page.isHidden('#updateNamesWorkspace'));
  assert.ok(await page.isVisible('#stitchResult'));
  await page.check('#stitchStamp');
  assert.equal(await page.inputValue('#stitchDate'), '2026-12-10');
  await page.fill('#stitchDate', '1800-01-01');
  assert.ok(await page.isDisabled('#stitchExport'));
  assert.ok(await page.isDisabled('#stitchUse'));
  await page.fill('#stitchDate', '2026-12-08');
  assert.ok(await page.isEnabled('#stitchUse'));
  const [header, ...stamped] = await exportedRows(page, '#stitchExport');
  assert.equal(header.length, expected[0].length + 1);
  assert.deepEqual(stamped, expected.slice(1).map(row => [...row, '12/8/2026']));
  await page.click('#stitchSaturday');
  assert.equal(await page.inputValue('#stitchDate'), '2026-12-12');
  await page.uncheck('#stitchStamp');

  await page.click('#stitchUse'); // Default appointment slot must reject a wiper-only table.
  await page.waitForSelector('#stitchStatus.error');
  assert.ok(await page.isVisible('#stitchWorkspace'));
  await page.selectOption('#stitchTarget', 'wipers');
  await page.click('#stitchUse');
  await page.waitForSelector('#weeklyWorkspace');
  assert.equal(await page.inputValue('#updateMode'), 'add');
  await page.click('#buildBtn');
  await page.waitForSelector('#exportBtn:enabled');
  const [fields, ...weekly] = await exportedRows(page, '#exportBtn');
  const values = key => weekly.map(row => row[fields.indexOf(key)]);
  assert.deepEqual(values('Name'), expected.slice(1).map(row => row[1]));
  assert.deepEqual(values('Wiper Count'), ['0', '2', '1', '6']);
  assert.deepEqual(values('Wiper Jobs'), ['3', '5', '7', '12']);

  // Loading a regular appointment source still goes through the original single-file path.
  await page.setInputFiles('#file-appointments', file('appointments.csv',
    'Coach,Name,Consumer Opportunities,Consumer Appointments\nA,Rep One,5,3'));
  await page.waitForSelector('#card-appointments.ready');
  await page.click('#buildBtn');
  const [updatedHeader, ...updatedRows] = await exportedRows(page, '#exportBtn:enabled');
  assert.equal(updatedRows[0][updatedHeader.indexOf('Consumer Appointments')], '3');
  assert.equal(updatedRows[0][updatedHeader.indexOf('Wiper Count')], '0');

  await page.click('#openStitch');
  await page.fill('#stitchThird', 'Notes');
  assert.ok(await page.isHidden('#stitchResult'));
  await page.click('#stitchBuild');
  await page.waitForSelector('#stitchResult');
  const firstFile = expected.slice(0, 3).map(row => row.slice(0, 5));
  assert.deepEqual(await exportedRows(page, '#stitchExport'), firstFile);
  await page.setInputFiles('#stitchFiles', file('more.csv', 'Coach,Name,Notes,Change\nF,Rep Five,=1+1,-3'));
  assert.ok(await page.isHidden('#stitchResult'));
  await page.click('#stitchBuild');
  const extended = firstFile.map((row, i) => [...row, i ? '' : 'Change']);
  assert.deepEqual(await exportedRows(page, '#stitchExport'), [...extended, ['F', 'Rep Five', '', '', "'=1+1", '-3']]);
}

(async () => {
  const browser = await chromium.launch({
    headless: true, channel: process.env.CHROMIUM_CHANNEL, executablePath: process.env.CHROMIUM_PATH
  });
  const errors = [];
  try {
    const page = await browser.newPage({ timezoneId: 'America/New_York' });
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    await weeklyReport(page);
    await combineFiles(page);
    assert.deepEqual(errors, []);
    console.log('Weekly Data Builder browser checks passed.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
