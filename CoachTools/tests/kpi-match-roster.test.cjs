'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { create } = require('../shared/kpi-match-roster.js');
const { createMatcher } = require('../shared/kpi-name-matcher.js');

test('bulk review can inspect candidates beyond the default suggestion limit', () => {
  const people = Array.from({ length: 7 }, (_, index) => ({
    name: 'Jordan Rivera', id: String(index), lastSeen: '2026-12-0' + (index + 1)
  }));
  assert.equal(createMatcher(people).match('Jordan Rivera').candidates.length, 5);
  const all = createMatcher(people, { candidateLimit: Infinity }).match('Jordan Rivera');
  assert.equal(all.status, 'review');
  assert.equal(all.candidates.length, 7);
  assert.equal(all.candidates.at(-1).person.lastSeen, '2026-12-07');
});

function record(name, team, days, id = '') {
  return {
    name, team, id, aliases: [],
    weekly: days.map(item => typeof item === 'string' ? { day: item, team, name, id } : item),
    quality: []
  };
}

function view(people) {
  return {
    people,
    rosterRows: people.flatMap(person => person.weekly.map(row => ({
      ...row,
      person
    })))
  };
}

test('date removes an old no-ID team while preserving the separate KPI range', () => {
  const former = record('Rivera, Jordan', 'Old Team', ['2026-11-02']);
  const current = record('Jordan Rivera', 'New Team', ['2026-11-09']);
  const late = record('Unseen Agent', 'Future Team', ['2026-11-16']);
  const model = create({ retail: view([former, current, late]) }, '2026-11-09', { exactDate: true });
  assert.equal(model.people.length, 1);
  const [person] = model.people;
  assert.equal(person.name, 'Jordan Rivera');
  assert.equal(person.team, 'New Team');
  assert.equal(person.lastSeen, '2026-11-09');
  assert.deepEqual(person.latestDepartments, ['retail']);
  assert.deepEqual(model.forSource(person, 'retail').weekly.map(row => row.day).sort(), ['2026-11-02', '2026-11-09']);
  const past = create({ retail: view([former, current]) }, '2026-11-02');
  assert.equal(past.people[0].team, 'Old Team');
  assert.deepEqual(past.forSource(past.people[0], 'retail').weekly.map(row => row.day).sort(), ['2026-11-02', '2026-11-09']);
});

test('same-name records with different IDs never share each other’s stats', () => {
  const alexA = record('Alex Smith', 'Team A', ['2026-11-02'], '11');
  const alexB = record('Alex Smith', 'Team B', ['2026-11-09'], '22');
  const otherAlex = record('Alex Smith', 'Team C', ['2026-11-09'], '33');
  const model = create({ retail: view([alexA, alexB]), referral: view([otherAlex]) }, '2026-11-09');
  assert.deepEqual(model.people.map(person => person.id).sort(), ['22', '33']);
  const retail = model.people.find(person => person.id === '22');
  assert.equal(model.forSource(retail, 'retail'), alexB);
  assert.equal(model.forSource(retail, 'referral'), null);
});

test('same-day idless duplicates remain independent and cannot claim the same cross-source history', () => {
  const alexA = record('Alex Smith', 'Team A', ['2026-11-09']);
  const alexB = record('Alex Smith', 'Team B', ['2026-11-09']);
  const otherAlex = record('Alex Smith', 'Team C', ['2026-11-02']);
  const model = create({ retail: view([alexA, alexB]), referral: view([otherAlex]) }, '2026-11-09');
  assert.equal(model.people.length, 3);
  const retail = model.people.filter(person => person.lastSeen === '2026-11-09');
  assert.equal(retail.length, 2);
  assert.ok(retail.every(person => model.forSource(person, 'referral') === null));
  assert.equal(model.forSource(retail.find(person => person.team === 'Team A'), 'retail'), alexA);
});

test('a stable ID links historical and current departments independently of roster membership', () => {
  const past = record('Jordan Rivera', 'Retail Team', ['2026-11-02'], '7');
  const active = record('Rivera, Jordan', 'Referral Team', ['2026-11-09'], '7');
  const other = record('Patty Morris', 'Referral Team', ['2026-11-09'], '8');
  const sources = { retail: view([past]), referral: view([active, other]) };
  const asOf = create(sources, '2026-11-10');
  const person = asOf.people.find(candidate => candidate.id === '7');
  assert.equal(asOf.people.length, 2);
  assert.equal(person.team, 'Referral Team');
  assert.equal(person.department, 'referral');
  assert.deepEqual(person.departments, ['retail', 'referral']);
  assert.deepEqual(person.latestDepartments, ['referral']);
  assert.deepEqual(asOf.snapshotDates, { retail: '2026-11-02', referral: '2026-11-09' });
  assert.equal(asOf.forSource(person, 'retail'), past);
  const exact = create(sources, '2026-11-09', { exactDate: true });
  const exactPerson = exact.people.find(candidate => candidate.id === '7');
  assert.deepEqual(exactPerson.departments, ['referral']);
  assert.equal(exact.forSource(exactPerson, 'retail'), past);
  assert.deepEqual(create(sources, '2026-11-10', { exactDate: true }).people, []);
});

test('one exact name can link across departments in the same team on the same date', () => {
  const retail = record('Evelyn Lane', 'North Team', ['2026-11-09']);
  const referral = record('Lane, Evelyn', 'North Team', ['2026-11-09']);
  const model = create({ retail: view([retail]), referral: view([referral]) }, '2026-11-09');
  assert.equal(model.people.length, 1);
  assert.deepEqual(model.people[0].latestDepartments, ['retail', 'referral']);
  assert.equal(model.forSource(model.people[0], 'retail'), retail);
  assert.equal(model.forSource(model.people[0], 'referral'), referral);
});

test('same-day cross-department assignments in different teams require review without IDs', () => {
  const retail = record('Evelyn Lane', 'Retail Team', ['2026-11-09']);
  const referral = record('Lane, Evelyn', 'Referral Team', ['2026-11-09']);
  const model = create({ retail: view([retail]), referral: view([referral]) }, '2026-11-09');
  assert.equal(model.people.length, 2);
  for (const candidate of model.people) {
    const other = candidate.department === 'retail' ? 'referral' : 'retail';
    assert.equal(candidate.lastSeen, '2026-11-09');
    assert.equal(model.forSource(candidate, other), null);
  }
});

test('historically overlapping different teams prevent an idless cross-source transfer', () => {
  const retail = record('Evelyn Lane', 'Retail Team', ['2026-11-02', '2026-11-09']);
  const referral = record('Lane, Evelyn', 'Referral Team', ['2026-11-02']);
  const sources = { retail: view([retail]), referral: view([referral]) };
  assert.equal(create(sources, '2026-11-09').people.length, 2);
  const exact = create(sources, '2026-11-09', { exactDate: true });
  assert.equal(exact.people.length, 1);
  assert.equal(exact.forSource(exact.people[0], 'referral'), null);
});

test('uses weekly assignment metadata rather than the historical team on a grouped ID', () => {
  const person = record('Jordan Rivera', 'Old Team', [
    { day: '2026-11-02', name: 'Jordan Rivera', id: '7', team: 'Old Team' },
    { day: '2026-11-09', name: 'Rivera, Jordan', id: '7', team: 'New Team' }
  ], '7');
  const model = create({ retail: view([person]) }, '2026-11-09');
  assert.equal(model.people[0].team, 'New Team');
  assert.equal(model.people[0].name, 'Rivera, Jordan');
  assert.equal(model.forSource(model.people[0], 'retail'), person);
});

test('unverified QA-only names are available solely without a requested weekly roster date', () => {
  const person = record('Jordan Rivera', 'Team A', []);
  person.quality.push({ day: '2026-11-09', score: 0.9 });
  const sources = { retail: view([person]) };
  const undated = create(sources);
  assert.equal(undated.people[0].lastSeen, '');
  assert.deepEqual(undated.people[0].departments, []);
  assert.equal(undated.forSource(undated.people[0], 'retail'), person);
  assert.equal(create(sources, '2026-11-09').people.length, 0);
});
