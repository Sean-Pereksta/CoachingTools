(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KpiMatchRoster = api;
})(globalThis, function () {
  'use strict';

  const modes = ['retail', 'referral'];
  const indexes = new WeakMap();
  const isoDay = /^\d{4}-\d{2}-\d{2}$/u;

  function text(value) {
    return String(value ?? '').trim();
  }

  function normalize(value) {
    return text(value).normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ');
  }

  function fullName(value) {
    const clean = normalize(value).replace(/[.'’]/gu, '');
    const parts = clean.split(',').map(part => part.trim());
    const name = parts.length === 2 && parts.every(Boolean) ? parts[1] + ' ' + parts[0] : clean;
    const words = name.match(/[\p{L}\p{M}]+/gu) || [];
    return words.length >= 2 && words[0].length > 1 && words.at(-1).length > 1 ? name : '';
  }

  function addIndex(index, key, value) {
    if (!key || value == null) return;
    if (!index.has(key)) index.set(key, new Set());
    index.get(key).add(value);
  }

  function fallbackRows(people) {
    return people.flatMap(person => (person.weekly || []).map(row => ({
      day: row.day,
      team: row.team ?? person.team,
      name: row.name ?? person.name,
      id: row.id ?? person.id,
      person
    })));
  }

  function indexSource(view) {
    if (indexes.has(view)) return indexes.get(view);
    const people = view.people || [];
    const rows = Array.isArray(view.rosterRows) ? view.rosterRows : fallbackRows(people);
    const snapshots = new Map();
    const byId = new Map();
    const byName = new Map();

    for (const row of rows) {
      if (!isoDay.test(row.day)) continue;
      if (!snapshots.has(row.day)) snapshots.set(row.day, []);
      snapshots.get(row.day).push(row);
    }
    const records = new Set(people);
    for (const row of rows) {
      if (row.person) records.add(row.person);
      addIndex(byId, normalize(row.id), row.person);
      addIndex(byName, fullName(row.name), row.person);
    }
    for (const person of records) {
      addIndex(byId, normalize(person.id), person);
      for (const spelling of [person.name, ...(person.aliases || [])]) {
        addIndex(byName, fullName(spelling), person);
      }
    }
    const source = { people, snapshots, dates: [...snapshots.keys()].sort(), byId, byName };
    indexes.set(view, source);
    return source;
  }

  function snapshotDay(source, date, exactDate) {
    if (date && exactDate) return source.snapshots.has(date) ? date : '';
    return source.dates.findLast(day => !date || day <= date) || '';
  }

  function nameTeamKey(name, team) {
    return JSON.stringify([normalize(name), normalize(team)]);
  }

  function newCandidate(name, id) {
    return { name, id, aliases: new Set(), assignments: new Map(), lastSeen: '' };
  }

  function addObservation(candidate, mode, row) {
    const team = text(row.team);
    const day = text(row.day);
    const name = text(row.name);
    if (day > candidate.lastSeen) {
      candidate.lastSeen = day;
      candidate.name = name;
    }
    for (const spelling of [name, ...(row.person?.aliases || [])]) {
      if (spelling) candidate.aliases.add(spelling);
    }
    if (!candidate.assignments.has(mode)) {
      candidate.assignments.set(mode, { day, teams: new Set(), records: new Set() });
    }
    const assignment = candidate.assignments.get(mode);
    if (team) assignment.teams.add(team);
    if (row.person) assignment.records.add(row.person);
  }

  function combine(target, other) {
    if (!target.id) target.id = other.id;
    if (other.lastSeen > target.lastSeen) {
      target.name = other.name;
      target.lastSeen = other.lastSeen;
    }
    for (const alias of other.aliases) target.aliases.add(alias);
    for (const [mode, assignment] of other.assignments) target.assignments.set(mode, assignment);
  }

  function knownIds(people) {
    return new Set([...people].map(person => normalize(person.id)).filter(Boolean));
  }

  function uniqueIdentity(people) {
    if (people.size < 2) return true;
    const ids = knownIds(people);
    if (ids.size > 1) return false;
    if (ids.size === 1 && [...people].every(person => normalize(person.id))) return true;
    const days = new Map();
    for (const person of people) {
      if (!person.weekly?.length) return false;
      for (const { day } of person.weekly) {
        if (!isoDay.test(day)) return false;
        if (days.has(day) && days.get(day) !== person) return false;
        days.set(day, person);
      }
    }
    return true;
  }

  function teamsByDate(people) {
    const index = new Map();
    for (const person of people) {
      for (const row of person.weekly || []) {
        if (isoDay.test(row.day)) addIndex(index, row.day, normalize(row.team ?? person.team));
      }
    }
    return index;
  }

  function sameTeam(left, right) {
    const team = left.values().next().value;
    return Boolean(team) && left.size === 1 && right.size === 1 && right.has(team);
  }

  function conflictingTeams(leftPeople, rightPeople) {
    const left = teamsByDate(leftPeople);
    const right = teamsByDate(rightPeople);
    for (const [day, teams] of left) {
      if (right.has(day) && !sameTeam(teams, right.get(day))) return true;
    }
    return false;
  }

  function nameCanLink(sources, key, id) {
    if (!key) return false;
    const ids = new Set(id ? [id] : []);
    const sourceRecords = [];
    for (const source of Object.values(sources)) {
      const people = source.byName.get(key);
      if (!people) continue;
      if (!uniqueIdentity(people)) return false;
      sourceRecords.push(people);
      for (const value of knownIds(people)) ids.add(value);
    }
    if (ids.size > 1) return false;
    return sourceRecords.length < 2 || !conflictingTeams(sourceRecords[0], sourceRecords[1]);
  }

  function currentTeams(candidate) {
    const names = [...candidate.assignments.values()]
      .filter(assignment => assignment.day === candidate.lastSeen)
      .flatMap(assignment => [...assignment.teams]);
    return new Set(names.map(normalize).filter(Boolean));
  }

  function candidatesForSource(source, mode, day, includeQaOnly) {
    const groups = new Map();
    const observations = day ? source.snapshots.get(day) : [];
    const rows = includeQaOnly ? source.people.map(person => ({
      day: '', name: person.name, id: person.id, team: person.team, person
    })) : observations;
    for (const row of rows) {
      const name = text(row.name);
      if (!name) continue;
      const id = text(row.id) || text(row.person?.id);
      const key = id ? 'id:' + normalize(id) : row.person || nameTeamKey(name, row.team);
      if (!groups.has(key)) groups.set(key, newCandidate(name, id));
      addObservation(groups.get(key), mode, row);
    }
    return groups.values();
  }

  function joinSources(sourceGroups, sources) {
    const byId = new Map();
    const candidates = [];
    for (const group of sourceGroups) {
      const id = normalize(group.id);
      if (id && byId.has(id)) {
        combine(byId.get(id), group);
      } else {
        if (id) byId.set(id, group);
        candidates.push(group);
      }
    }

    const byName = new Map();
    for (const group of candidates) addIndex(byName, fullName(group.name), group);
    const joined = new Set();
    for (const [key, groups] of byName) {
      if (groups.size !== 2) continue;
      const [first, second] = groups;
      if ([...first.assignments.keys()].some(mode => second.assignments.has(mode))) continue;
      if (first.id && second.id) continue;
      if (first.lastSeen === second.lastSeen && !sameTeam(currentTeams(first), currentTeams(second))) continue;
      if (!nameCanLink(sources, key, normalize(first.id || second.id))) continue;
      combine(first, second);
      joined.add(second);
    }
    return candidates.filter(candidate => !joined.has(candidate));
  }

  function rosterPerson(candidate) {
    const departments = modes.filter(mode => !!candidate.assignments.get(mode)?.day);
    const latestDepartments = departments.filter(mode => candidate.assignments.get(mode).day === candidate.lastSeen);
    const latestAssignments = candidate.lastSeen ? latestDepartments : [...candidate.assignments.keys()];
    const teams = new Set(latestAssignments.flatMap(mode => [...candidate.assignments.get(mode).teams]));
    return {
      name: candidate.name,
      id: candidate.id,
      aliases: [...candidate.aliases].filter(alias => alias !== candidate.name),
      team: [...teams].sort((left, right) => left.localeCompare(right)).join(' / '),
      department: latestDepartments.length === 1 ? latestDepartments[0] : '',
      departments,
      latestDepartments,
      lastSeen: candidate.lastSeen
    };
  }

  function mergeStats(records, person) {
    if (!records.size) return null;
    if (records.size === 1) return records.values().next().value;
    const weekly = new Set();
    const quality = new Set();
    for (const record of records) {
      for (const row of record.weekly || []) weekly.add(row);
      for (const row of record.quality || []) quality.add(row);
    }
    return { ...person, weekly: [...weekly], quality: [...quality] };
  }

  function create(views, date, { exactDate = false } = {}) {
    const requested = text(date);
    const sources = {};
    const snapshotDates = {};
    const sourceGroups = [];
    for (const mode of modes) {
      const view = views?.[mode];
      if (!view) continue;
      const source = indexSource(view);
      sources[mode] = source;
      const day = snapshotDay(source, requested, exactDate);
      snapshotDates[mode] = day;
      const includeQaOnly = !requested && !source.dates.length;
      for (const group of candidatesForSource(source, mode, day, includeQaOnly)) sourceGroups.push(group);
    }

    const linksByPerson = new WeakMap();
    const nameClaims = new Map();
    const people = [];
    for (const group of joinSources(sourceGroups, sources)) {
      const person = rosterPerson(group);
      linksByPerson.set(person, { group, results: new Map() });
      people.push(person);
      for (const spelling of [person.name, ...person.aliases]) addIndex(nameClaims, fullName(spelling), person);
    }
    people.sort((left, right) => left.name.localeCompare(right.name) || left.team.localeCompare(right.team));

    function forSource(person, mode) {
      const match = linksByPerson.get(person);
      const source = sources[mode];
      if (!match || !source) return null;
      if (match.results.has(mode)) return match.results.get(mode);
      const id = normalize(person.id);
      const records = new Set(match.group.assignments.get(mode)?.records);
      for (const record of source.byId.get(id) || []) {
        if (normalize(record.id) === id) records.add(record);
      }

      const linked = new Set(records);
      for (const spelling of [person.name, ...person.aliases]) {
        const key = fullName(spelling);
        if (nameClaims.get(key)?.size !== 1 || !nameCanLink(sources, key, id)) continue;
        for (const record of source.byName.get(key) || []) linked.add(record);
      }
      const ids = knownIds(linked);
      if (uniqueIdentity(linked) && (!id || !ids.size || ids.has(id))) {
        for (const record of linked) records.add(record);
      }

      const result = mergeStats(records, person);
      match.results.set(mode, result);
      return result;
    }

    return { people, forSource, snapshotDates };
  }

  return { create };
});
