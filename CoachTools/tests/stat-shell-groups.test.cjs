'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseRows, buildRoster, splitRoster } = require('../shared/stat-shell-core.js');

test('KPI teams move together and manager rates are pooled only within the view', () => {
  const kpi = parseRows([
    ['', '', '', '', 'Consumer Opportunities', 'Commercial Opportunities', 'Insurance Opportunities', 'Consumer Appointments'],
    ['East', 'Total', 'Total', '', 999, 999, 999, 999],
    ['', 'A', 'Total', '', 20, 30, 50, 10],
    ['', '', 'Alex', '', 1, 30, 50, 0],
    ['', '', 'Sam', '', 19, 0, 0, 10],
    ['', 'B', 'Jo', '', 19, 31, 50, 5],
    ['', 'C', 'Pat', '', 80, 10, 10, 60],
    ['West', 'D', 'Lee', '', 0, 0, 0, 0]
  ]);
  const wipers = parseRows([
    ['COACH_FULL_NAME', 'EMPLOYEE_FULL_NAME', 'Wipers Accepted VAPs', 'Wipers Offered VAPs'],
    ['A', 'Total', 1, 10], ['C', 'Total', 5, 10], ['Other', 'Alex', 5, 5]
  ]);
  const roster = buildRoster(kpi, wipers);
  const retail = splitRoster(roster, 'Retail');
  assert.deepEqual(retail.reps.map(r => r.name), ['Alex', 'Sam', 'Pat']);
  assert.deepEqual(retail.managers.map(m => m.name), ['East', 'West']);
  const [east, west] = retail.managers;
  assert.equal(east.stats['Consumer Appointment Rate'], 70);
  assert.equal(east.stats['Consumer Opportunities'], 100);
  assert.equal(east.stats['Wipers Acceptance Rate'], 30);
  assert.ok(Object.values(west.stats).every(v => v === null));
  assert.deepEqual(splitRoster(roster, 'Referral').reps.map(r => r.name), ['Jo', 'Lee']);
  assert.equal(splitRoster(roster, 'Retail', 20.01).coaches.length, 1);
  const moves = new Map([[retail.coaches[0].id, 'Referral']]);
  const moved = splitRoster(roster, 'Referral', 20, moves);
  assert.deepEqual(moved.reps.map(r => r.name), ['Alex', 'Sam', 'Jo', 'Lee']);
  assert.equal(moved.managers[0].stats['Consumer Opportunities'], 39);
  assert.equal(splitRoster(roster, 'Retail').coaches.length, 2);
});
