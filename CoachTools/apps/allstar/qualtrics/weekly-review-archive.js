/* Immutable weekly reports and an indexed, de-duplicated view of their current evidence. */
(function (root) {
  'use strict';

  const format = 'coachingtools.qualtrics.weekly-archive';
  const stores = ['reports', 'revisions', 'observations', 'events', 'legacy', 'cache', 'state'];
  const earlierLabel = 'Earlier appearances · dates and behaviors unknown';
  let databasePromise;

  function request(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function openDatabase() {
    if (!databasePromise) databasePromise = new Promise((resolve, reject) => {
      if (!root.indexedDB) throw Error('Weekly archive requires local IndexedDB storage.');
      const req = root.indexedDB.open('qualtrics-weekly-review', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        const make = (name, indexes = []) => {
          const store = db.createObjectStore(name, { keyPath: 'id' });
          for (const index of indexes) store.createIndex(index, index);
          return store;
        };
        make('reports', ['week']);
        make('revisions', ['reportId']).createIndex('sequence', ['reportId', 'revision'], { unique: true });
        make('observations', ['week', 'repId', 'coach', 'team']).createIndex('repWeek', ['repId', 'week']);
        make('events', ['date', 'repId', 'week']);
        make('legacy', ['repId']);
        make('state');
        make('cache');
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); databasePromise = null; };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    }).catch(error => { databasePromise = null; throw error; });
    return databasePromise;
  }

  async function transaction(names, mode, work) {
    const db = await openDatabase();
    const tx = db.transaction(names, mode);
    const finished = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || Error('Archive transaction was interrupted.'));
    });
    try {
      const value = await work(tx);
      await finished;
      return value;
    } catch (error) {
      try { tx.abort(); } catch { /* Already rolled back. */ }
      await finished.catch(() => {});
      throw error;
    }
  }

  const read = (tx, store, key) => request(tx.objectStore(store).get(key));
  const all = (tx, store) => request(tx.objectStore(store).getAll());
  const by = (tx, store, index, key) => request(tx.objectStore(store).index(index).getAll(key));
  const write = (tx, store, record) => request(tx.objectStore(store).put(record));
  const remove = (tx, store, key) => request(tx.objectStore(store).delete(key));
  const copy = value => JSON.parse(JSON.stringify(value));
  const keyOf = (...parts) => JSON.stringify(parts);
  const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

  function stable(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
  }

  async function fingerprint(value) {
    const input = stable(value);
    if (root.crypto?.subtle) {
      const bytes = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
      return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
    }
    // Stable IDs must also work when the standalone generator is served over local HTTP.
    // Encoding the actual bytes has no collision risk in that environment.
    return 'json:' + input;
  }

  function scopeValue(scope) {
    return scope == null ? {} : copy(scope);
  }
  const reportKey = (week, scope) => keyOf(week, stable(scopeValue(scope)));
  const observationKey = row => keyOf(row.week, String(row.repId), String(row.behaviorId));

  function normalizeSnapshot(input) {
    if (!input || !validDate(input.week) || !Array.isArray(input.observations))
      throw Error('A weekly archive needs a valid reporting date and an observations array.');
    const snap = copy(input);
    snap.scope = scopeValue(snap.scope);
    const rows = new Map();
    for (const row of snap.observations) {
      if (!row || typeof row !== 'object' || !String(row.repId ?? '').trim() || !String(row.behaviorId ?? '').trim())
        throw Error('Every archived observation needs a representative and a behavior identifier.');
      row.week = row.week || snap.week;
      if (row.week !== snap.week) throw Error('An observation belongs to a different reporting week.');
      row.repId = String(row.repId);
      row.behaviorId = String(row.behaviorId);
      const id = observationKey(row);
      if (rows.has(id) && stable(rows.get(id)) !== stable(row))
        throw Error('Resolve the differing rule results for ' + (row.repName || row.repId) + ' and ' +
          (row.behavior || row.behaviorId) + ' before archiving.');
      rows.set(id, row);
    }
    snap.observations = [...rows.entries()].sort((a, b) => cmp(a[0], b[0])).map(([, row]) => row);
    if (snap.events != null && !Array.isArray(snap.events)) throw Error('Invalid weekly event list.');
    return snap;
  }

  async function eventRecord(input) {
    if (!input || !validDate(input.date) || !input.type) throw Error('A dated event requires its type and date.');
    const event = copy(input);
    if (event.repId != null) event.repId = String(event.repId);
    event.id = String(event.id || await fingerprint(event));
    return { id: event.id, date: event.date, week: event.week || event.reportingWeek || '', repId: event.repId || '', value: event };
  }

  async function prepareSnapshot(input) {
    const snapshot = normalizeSnapshot(input);
    if (snapshot.events) {
      const records = await Promise.all(snapshot.events.map(eventRecord));
      const unique = new Map();
      for (const record of records) {
        if (unique.has(record.id) && stable(unique.get(record.id)) !== stable(record.value))
          throw Error('A weekly report has differing evidence for the same dated event.');
        unique.set(record.id, record.value);
      }
      snapshot.events = [...unique.entries()].sort((a, b) => cmp(a[0], b[0])).map(([, event]) => event);
    }
    return snapshot;
  }

  async function invalidate(tx) {
    const epoch = (await read(tx, 'state', 'epoch'))?.value || 0;
    await write(tx, 'state', { id: 'epoch', value: epoch + 1 });
    await request(tx.objectStore('cache').clear());
  }

  // Retain every contributing report for an overlapping observation. Removing a corrected
  // row from one scope must leave the other scope's evidence and attribution intact.
  async function project(tx, store, reportId, previous, current, preferIncoming) {
    const isEvent = store === 'events';
    const rowKey = isEvent ? row => row.id : observationKey;
    const next = new Map((current || []).map(row => [rowKey(row), row]));
    const keys = new Set([...next.keys(), ...(previous || []).map(rowKey)]);
    await Promise.all(Array.from(keys, async id => {
      const prior = await read(tx, store, id);
      const sources = (prior?.sources || []).filter(item => item.reportId !== reportId);
      const row = next.get(id);
      if (row) sources.push({ reportId, value: row });
      if (!sources.length && !prior?.manual) return remove(tx, store, id);
      const selected = (preferIncoming && row && sources[sources.length - 1]) ||
        sources.find(item => item.reportId === prior?.selected) || sources[0];
      if (isEvent) {
        const value = prior?.manual || selected.value;
        await write(tx, store, { id, value, date: value.date, week: value.week || value.reportingWeek || '',
          repId: value.repId || '', selected: selected?.reportId || '', manual: prior?.manual || null, sources });
      } else {
        const { week, repId, behaviorId, coach, team } = selected.value;
        await write(tx, store, { id, week, repId, behaviorId, coach: coach || '', team: team || '',
          selected: selected.reportId, sources });
      }
    }));
  }

  function currentObservation(record) {
    return record.sources.find(item => item.reportId === record.selected).value;
  }

  // A small, rebuildable index for Classic. Snapshots remain the authority for
  // scores and revisions. Never turn a low score, an email or a missing row into a flag.
  function historyIndex(report, snapshot) {
    const rows = new Map();
    function add(person, rule) {
      const repKey = String(person.repId || person.repKey || ''), ruleId = String(rule.ruleId || '');
      if (!repKey || !ruleId) return;
      const id = keyOf(repKey, ruleId);
      rows.set(id, { repKey, ruleId, reportDate:report.week, runId:report.week,
        repName:person.repName, coach:person.coach, team:person.team, category:person.category,
        ruleTitle:rule.ruleName || rule.ruleTitle || person.behavior || ruleId,
        currentValue:rule.result, numerator:rule.numerator, denominator:rule.denominator,
        goal:rule.goal, ruleVersion:rule.ruleVersion, createdAt:report.savedAt,
        unit:rule.unit, direction:rule.direction, valueHeader:rule.valueHeader, minSample:rule.minSample,
        concernStatus:'Weekly Archive', archived:true });
    }
    for (const row of snapshot.observations || []) {
      for (const rule of row.ruleEvidence || []) if (rule.pulled === true) add(row,rule);
      if (!row.ruleEvidence?.length && (row.priorFlag || row.pulled === true || row.savedRuleMatched === true)) add(row,row);
    }
    // Older reports may only carry the rule breakdown in the saved assessment.
    for (const row of snapshot.ruleDetails || snapshot.assessment?.ruleDetails || [])
      if (row.pulled !== false && row.measured !== false && !rows.has(keyOf(String(row.repId),String(row.ruleId)))) add(row,row);
    return {id:'history:'+report.id, digest:report.digest, scoreSchema:1, rows:[...rows.values()]};
  }

  async function saveToHistory(week, scope, revision) {
    return transaction(['reports','revisions','state'], 'readwrite', async tx => {
      const report = await read(tx,'reports',reportKey(week,scope));
      if (!report || (revision != null && report.revision !== revision))
        throw Error('Open the current revision to save this week to History.');
      const version = await read(tx,'revisions',keyOf(report.id,report.digest));
      if (!version) throw Error('The saved report could not be read.');
      const entry = historyIndex(report,version.snapshot);
      await write(tx,'state',entry);
      return {week, flags:entry.rows.length};
    });
  }

  // Backfill pre-update weeks one at a time. Only current reports can contribute,
  // even after a full restore or an overlapping coach/team import.
  async function reportHistory() {
    const reports = await listWeeks();
    const entries = await transaction(['state'],'readonly',tx =>
      Promise.all(reports.map(r=>read(tx,'state','history:'+r.id))));
    for (const [i,report] of reports.entries()) {
      if (entries[i]?.digest === report.digest && entries[i].scoreSchema===1) continue;
      await saveToHistory(report.week,report.scope,report.revision);
      entries[i] = await transaction(['state'],'readonly',tx=>read(tx,'state','history:'+report.id));
      if (entries[i]?.digest !== report.digest) throw Error('History changed. Please run the report again.');
    }
    return {latest:reports[0]?.week || '', rows:entries.flatMap(entry=>entry.rows)};
  }

  async function applySnapshot(tx, item, activate, preferIncoming) {
    const { snapshot, digest, savedAt } = item;
    const { week, scope } = snapshot;
    const id = reportKey(week, scope);
    const report = await read(tx, 'reports', id);
    const versionId = keyOf(id, digest);
    let version = await read(tx, 'revisions', versionId);
    let count = report?.revisionCount || 0;
    if (!version) {
      version = { id: versionId, reportId: id, digest, revision: ++count, savedAt, snapshot };
      await write(tx, 'revisions', version);
    }
    if (!activate && report) {
      if (count !== report.revisionCount) await write(tx, 'reports', { ...report, revisionCount: count });
      return { ...report, status: 'duplicate' };
    }
    // Re-selecting an identical already active week does not rewrite its projection.
    if (report?.digest === digest) return { ...report, status: 'duplicate' };
    const previous = report && await read(tx, 'revisions', keyOf(id, report.digest));
    await Promise.all([
      project(tx, 'observations', id, previous?.snapshot.observations, snapshot.observations, preferIncoming),
      project(tx, 'events', id, previous?.snapshot.events, snapshot.events, preferIncoming)
    ]);
    const summary = { id, week, scope, digest, revision: version.revision, revisionCount: count,
      observationCount: snapshot.observations.length, savedAt: version.savedAt,
      coachCount:snapshot.coaches?.length, onTimeRate:snapshot.totals?.rate, overdue:snapshot.totals?.overdueReps,
      flagged:Array.isArray(snapshot.ruleDetails)?new Set(snapshot.ruleDetails.map(row=>row.repId)).size:undefined };
    await write(tx, 'state', historyIndex(summary,snapshot));
    await write(tx, 'reports', summary);
    return { ...summary, status: report ? 'revised' : 'added' };
  }

  async function saveWeek(input) {
    const snapshot = await prepareSnapshot(input);
    const digest = await fingerprint(snapshot);
    return transaction(stores, 'readwrite', async tx => {
      const summary = await applySnapshot(tx, { snapshot, digest, savedAt: new Date().toISOString() }, true, true);
      if (summary.status !== 'duplicate') await invalidate(tx);
      return summary;
    });
  }

  function listWeeks() {
    return transaction(['reports'], 'readonly', async tx =>
      (await all(tx, 'reports')).sort((a, b) => cmp(b.week, a.week) || cmp(a.id, b.id)));
  }

  async function listRevisions(week, scope) {
    const id = reportKey(week, scope);
    return transaction(['reports', 'revisions'], 'readonly', async tx => {
      const report = await read(tx, 'reports', id);
      return (await by(tx, 'revisions', 'reportId', id)).map(item => ({
        revision: item.revision, savedAt: item.savedAt, active: item.digest === report?.digest,
        observationCount: item.snapshot.observations.length, week, scope: scopeValue(scope)
      })).sort((a, b) => b.revision - a.revision);
    });
  }

  function getWeek(week, scope, revision) {
    const id = reportKey(week, scope);
    return transaction(['reports', 'revisions'], 'readonly', async tx => {
      const report = await read(tx, 'reports', id);
      if (!report) return null;
      const version = await request(tx.objectStore('revisions').index('sequence').get([id, Number(revision || report.revision)]));
      return version?.snapshot || null;
    });
  }

  function listObservations(filters = {}) {
    return transaction(['observations'], 'readonly', async tx => {
      const store = tx.objectStore('observations');
      let source = store, range;
      if (filters.repId && filters.through && root.IDBKeyRange) {
        source = store.index('repWeek');
        range = root.IDBKeyRange.bound([String(filters.repId), ''], [String(filters.repId), filters.through]);
      } else {
        const index = ['repId', 'week', 'coach', 'team'].find(name => filters[name]);
        if (index) { source = store.index(index); range = String(filters[index]); }
        else if (filters.through && root.IDBKeyRange) { source = store.index('week'); range = root.IDBKeyRange.upperBound(filters.through); }
      }
      return (await request(source.getAll(range))).filter(item =>
        (!filters.through || item.week <= filters.through) &&
        ['repId', 'week', 'coach', 'team'].every(name => !filters[name] || item[name] === String(filters[name])))
        .map(currentObservation);
    });
  }

  function listEvents(filters = {}) {
    return transaction(filters.beforeWeek ? ['events','reports'] : ['events'], 'readonly', async tx => {
      const index = ['repId', 'week'].find(name => filters[name]);
      const records = index ? await by(tx, 'events', index, String(filters[index])) : await all(tx, 'events');
      // A newer upload can contain older coaching dates. When reconstructing a
      // prior revision, accept only evidence already reported before that week.
      const prior = filters.beforeWeek && new Set((await all(tx,'reports'))
        .filter(report => report.week < filters.beforeWeek).map(report => report.id));
      function asReported(item) {
        if (!prior) return item.value;
        const manual = item.manual;
        if (manual && (manual.week || manual.reportingWeek || manual.date) < filters.beforeWeek) return manual;
        const sources = (item.sources || []).filter(source => prior.has(source.reportId));
        return (sources.find(source => source.reportId === item.selected) || sources[0])?.value;
      }
      return records.map(asReported).filter(event => event && (!filters.through || event.date <= filters.through) &&
        (!filters.week || (event.week || event.reportingWeek) === filters.week) &&
        (!filters.type || event.type === filters.type)).sort((a, b) => cmp(a.date, b.date) || cmp(a.id, b.id));
    });
  }

  async function recordEvent(event) {
    const record = await eventRecord(event);
    return transaction(['events', 'state', 'cache'], 'readwrite', async tx => {
      const existing = await read(tx, 'events', record.id);
      if (existing && stable(existing.value) !== stable(record.value)) throw Error('This event ID is already used by a different record.');
      if (existing?.manual) return existing.value;
      await write(tx, 'events', { ...existing, ...record, manual: record.value });
      await invalidate(tx);
      return record.value;
    });
  }

  async function history(repId) {
    const [observations, events, earlier] = await Promise.all([listObservations({ repId }), listEvents({ repId }),
      transaction(['legacy'], 'readonly', tx => by(tx, 'legacy', 'repId', String(repId)))]);
    return { observations: observations.sort((a, b) => cmp(a.week, b.week)), events, earlier };
  }

  function exportBackup() {
    return transaction(stores, 'readonly', async tx => {
      const [reports, versions, observations, events, legacy] = await Promise.all(
        ['reports', 'revisions', 'observations', 'events', 'legacy'].map(store => all(tx, store)));
      const grouped = new Map(reports.map(report => [report.id, {
        week: report.week, scope: report.scope, activeRevision: report.revision, revisions: []
      }]));
      for (const { reportId, revision, savedAt, snapshot } of versions)
        grouped.get(reportId).revisions.push({ revision, savedAt, snapshot });
      for (const report of grouped.values()) report.revisions.sort((a, b) => a.revision - b.revision);
      return { format, version: 1, exportedAt: new Date().toISOString(), reports: [...grouped.values()],
        // A choice is only needed when multiple reports contributed the same observation.
        selections: observations.filter(item => item.sources.length > 1).map(({ id, selected }) => ({ id, selected })),
        events: events.map(item => item.value),
        eventSelections: events.filter(item => !item.manual && item.selected).map(({ id, selected }) => ({ id, selected })),
        legacy };
    });
  }

  async function prepareBackup(backup) {
    if (typeof backup === 'string') backup = JSON.parse(backup);
    if (!backup || backup.format !== format || backup.version !== 1 ||
      !['reports', 'events', 'legacy', 'selections'].every(key => Array.isArray(backup[key])))
      throw Error('Choose a complete version 1 Qualtrics weekly archive backup.');
    const reports = new Map(), evidence = new Map();
    for (const incoming of backup.reports) {
      const id = reportKey(incoming.week, incoming.scope);
      if (reports.has(id) || !Array.isArray(incoming.revisions) || !incoming.revisions.length)
        throw Error('A report is repeated or has no revisions.');
      const numbers = new Set(), digests = new Set();
      const versions = [];
      for (const item of incoming.revisions) {
        const snapshot = await prepareSnapshot(item.snapshot);
        const digest = await fingerprint(snapshot);
        if (reportKey(snapshot.week, snapshot.scope) !== id || !Number.isInteger(item.revision) ||
          item.revision < 1 || numbers.has(item.revision) || digests.has(digest) ||
          !Number.isFinite(Date.parse(item.savedAt))) throw Error('Invalid archived revision or report scope.');
        numbers.add(item.revision);
        digests.add(digest);
        versions.push({ snapshot, digest, revision: item.revision, savedAt: item.savedAt });
      }
      versions.sort((a, b) => a.revision - b.revision);
      const active = versions.find(version => version.revision === incoming.activeRevision);
      if (!active) throw Error('An archived report is missing its active revision.');
      reports.set(id, { id, versions, active });
      for (const row of active.snapshot.observations) {
        const key = observationKey(row);
        if (!evidence.has(key)) evidence.set(key, { sources: new Map(), selected: id });
        evidence.get(key).sources.set(id, row);
      }
    }
    const selected = new Set();
    for (const choice of backup.selections) {
      const item = evidence.get(choice.id);
      if (!item?.sources.has(choice.selected) || selected.has(choice.id)) throw Error('Invalid overlapping evidence selection.');
      item.selected = choice.selected;
      selected.add(choice.id);
    }
    const events = await Promise.all(backup.events.map(eventRecord));
    const eventSelections = new Map(), legacy = copy(backup.legacy);
    const snapshotEvents = new Map(Array.from(reports.values(), group => [
      group.id, new Map((group.active.snapshot.events || []).map(event => [event.id, event]))
    ]));
    const availableEvents = new Map(events.map(event => [event.id, event.value]));
    for (const choice of backup.eventSelections || []) {
      const source = snapshotEvents.get(choice.selected)?.get(choice.id);
      if (!source || eventSelections.has(choice.id) || stable(source) !== stable(availableEvents.get(choice.id)))
        throw Error('Invalid link to an archived event.');
      eventSelections.set(choice.id, choice.selected);
    }
    if (legacy.some(item => !item || typeof item.id !== 'string' || !item.id) ||
      [events, legacy].some(items => new Set(items.map(item => item.id)).size !== items.length))
      throw Error('Archive contains an invalid or duplicate event or earlier appearance identifier.');
    return { reports, evidence, events, eventSelections, legacy };
  }

  function compareRecord(existing, incoming) {
    if (existing === undefined) return 'addition';
    return stable(existing) === stable(incoming) ? 'duplicate' : 'conflict';
  }

  async function compareBackup(tx, prepared) {
    const details = [], countsByKind = {};
    const summary = { additions: 0, duplicates: 0, conflicts: 0, countsByKind, details };
    function add(kind, key, label, change) {
      const plural = { addition: 'additions', duplicate: 'duplicates', conflict: 'conflicts' }[change];
      summary[plural]++;
      if (!countsByKind[kind]) countsByKind[kind] = { additions: 0, duplicates: 0, conflicts: 0 };
      countsByKind[kind][plural]++;
      details.push({ kind, key, label, change });
    }
    await Promise.all([
      ...Array.from(prepared.reports.values(), async item => {
        const existing = await read(tx, 'reports', item.id);
        const scope = item.active.snapshot.scope;
        const label = [item.active.snapshot.week, typeof scope === 'string' ? scope : (scope?.coach || scope?.team || 'All teams')].join(' · ');
        add('report', item.id, label, compareRecord(existing?.digest, item.active.digest));
        for (const version of item.versions.filter(version => version !== item.active)) {
          const found = await read(tx, 'revisions', keyOf(item.id, version.digest));
          add('revision', keyOf(item.id, version.revision), label + ' · revision ' + version.revision, found ? 'duplicate' : 'addition');
        }
      }),
      ...Array.from(prepared.evidence.entries(), async ([key, item]) => {
        const existing = await read(tx, 'observations', key);
        const incoming = item.sources.get(item.selected);
        add('observation', key, [incoming.week, incoming.repName || incoming.repId, incoming.behavior || incoming.behaviorId].join(' · '),
          compareRecord(existing && currentObservation(existing), incoming));
      }),
      ...prepared.events.map(async item => {
        const existing = await read(tx, 'events', item.id);
        add('event', item.id, [item.date, item.value.type, item.repId].filter(Boolean).join(' · '), compareRecord(existing?.value, item.value));
      }),
      ...prepared.legacy.map(async item => {
        add('earlier appearance', item.id, item.repName || earlierLabel, compareRecord(await read(tx, 'legacy', item.id), item));
      })
    ]);
    return summary;
  }

  async function previewMerge(backup) {
    const prepared = await prepareBackup(backup);
    return transaction(stores, 'readonly', tx => compareBackup(tx, prepared));
  }

  async function importBackup(backup, policy, replace) {
    const prepared = await prepareBackup(backup);
    if (!['keep-local', 'use-incoming'].includes(policy)) throw Error('Select how to handle conflicting evidence.');
    return transaction(stores, 'readwrite', async tx => {
      if (replace) {
        for (const report of await all(tx,'reports')) await remove(tx,'state','history:'+report.id);
        // Keep the epoch monotonic so a late cache write from another tab cannot resurrect old state.
        await Promise.all(stores.filter(name => name !== 'state').map(name => request(tx.objectStore(name).clear())));
      }
      const summary = await compareBackup(tx, prepared);
      if (!replace && !summary.additions && !summary.conflicts) return summary;
      const keepKeys = new Set(summary.details.filter(item =>
        item.kind === 'observation' && item.change !== 'addition' && policy === 'keep-local').map(item => item.key));
      for (const group of prepared.reports.values()) {
        const local = await read(tx, 'reports', group.id);
        const useReport = !local || local.digest === group.active.digest || policy === 'use-incoming';
        for (const version of group.versions)
          await applySnapshot(tx, version, useReport && version === group.active, false);
      }
      for (const [id, choice] of prepared.evidence) {
        if (keepKeys.has(id)) continue;
        const item = await read(tx, 'observations', id);
        if (!item || item.selected === choice.selected) continue;
        const source = item.sources.find(entry => entry.reportId === choice.selected);
        if (!source || stable(source.value) !== stable(choice.sources.get(choice.selected))) continue;
        await write(tx, 'observations', { ...item, selected: choice.selected, coach: source.value.coach || '', team: source.value.team || '' });
      }
      const localEventIds = new Set(summary.details.filter(item => item.kind === 'event' && item.change !== 'addition').map(item => item.key));
      for (const row of prepared.events) {
        const existing = await read(tx, 'events', row.id);
        const selected = prepared.eventSelections.get(row.id);
        if (selected) {
          const source = existing?.sources?.find(candidate => candidate.reportId === selected);
          if (!source || stable(source.value) !== stable(row.value)) continue;
          if (policy === 'keep-local' && localEventIds.has(row.id)) continue;
          await write(tx, 'events', { ...existing, ...row, selected, manual: null });
        } else if (policy === 'use-incoming' || !localEventIds.has(row.id)) {
          await write(tx, 'events', { ...existing, ...row, manual: row.value });
        }
      }
      for (const row of prepared.legacy)
        if (policy === 'use-incoming' || !(await read(tx, 'legacy', row.id))) await write(tx, 'legacy', row);
      await invalidate(tx);
      return summary;
    });
  }

  const mergeBackup = (backup, options = {}) => importBackup(backup, options.conflicts || 'keep-local', false);
  const restoreBackup = backup => importBackup(backup, 'use-incoming', true);

  async function importLegacy(records) {
    if (!Array.isArray(records)) throw Error('Earlier appearances must be a list.');
    const undated = new Map(), dated = new Map();
    for (const input of records) {
      const item = typeof input === 'string' ? { repName: input } : copy(input);
      const repName = String(item.repName || item.name || '').trim();
      const repId = String(item.repId || repName).trim();
      if (!repId) continue;
      if (validDate(item.week) && item.behaviorId) {
        const row = { ...item, repId, repName: repName || repId, behaviorId: String(item.behaviorId) };
        if (row.numerator == null || row.denominator == null) row.gap ||= 'Earlier dated record has no eligible sample.';
        if (!dated.has(row.week)) dated.set(row.week, new Map());
        dated.get(row.week).set(observationKey(row), row);
      } else {
        const id = keyOf(repId, item.source || '', item.id || '');
        undated.set(id, { ...item, id, repId, repName: repName || repId, label: earlierLabel });
      }
    }
    // Keep independently imported batches as separate contributing scopes, so two concurrent
    // imports cannot replace each other's observations or change a previously archived report.
    for (const [week, byKey] of dated) {
      const observations = [...byKey].sort((a, b) => cmp(a[0], b[0])).map(([, row]) => row);
      const batch = await fingerprint(observations);
      await saveWeek({ week, scope: { source: 'Earlier dated evidence', batch }, observations });
    }
    await transaction(['legacy', 'state', 'cache'], 'readwrite', async tx => {
      let changed = false;
      for (const item of undated.values()) {
        const old = await read(tx, 'legacy', item.id);
        if (!old || stable(old) !== stable(item)) { await write(tx, 'legacy', item); changed = true; }
      }
      if (changed) await invalidate(tx);
    });
    return { attributed: [...dated.values()].reduce((sum, rows) => sum + rows.size, 0), earlier: undated.size };
  }

  const getEpoch = () => transaction(['state'], 'readonly', async tx => (await read(tx, 'state', 'epoch'))?.value || 0);
  const getReviewCache = key => transaction(['cache'], 'readonly', async tx => (await read(tx, 'cache', String(key)))?.value);
  const setReviewCache = (key, value, epoch) => transaction(['cache', 'state'], 'readwrite', async tx => {
    if (epoch != null && epoch !== ((await read(tx, 'state', 'epoch'))?.value || 0)) return false;
    await write(tx, 'cache', { id: String(key), value });
    return true;
  });

  function cell(value) {
    if (value == null) return '';
    return typeof value === 'object' ? JSON.stringify(value) : value;
  }

  function workbookRows(snapshot) {
    const observations = snapshot.observations || [];
    return observations.map(row => ({
      'Reporting week': row.week, 'Representative': row.repName || row.repId, 'Representative ID': row.repId,
      'Historical coach': row.coach, 'Team': row.team, 'Behavior': row.behavior || row.behaviorId,
      'Behavior ID': row.behaviorId, 'Category': row.category, 'Rule version': cell(row.ruleVersion),
      'Source': cell(row.source), 'Goal': row.goal, 'Direction': row.direction,
      'Minimum sample': row.minSample, 'Successful': row.numerator, 'Eligible': row.denominator,
      'Result': row.result, 'Data gap': row.gap, 'First coaching due': row.dueDate, 'Linked coaching': cell(row.linkedCoaching),
      'Agreed practice': row.practice, 'Owner': row.owner, 'Next check': row.nextCheck
    }));
  }

  function buildWorkbook(snapshot, xlsx = root.XLSX) {
    if (!xlsx?.utils) throw Error('The Excel export library is unavailable.');
    const wb = xlsx.utils.book_new();
    function sheet(name, rows) {
      if (!rows?.length) return;
      const flat = rows.map(row => typeof row !== 'object' || row === null ? { Detail: cell(row) } :
        Object.fromEntries(Object.entries(row).map(([key, value]) => [key, cell(value)])));
      const tab = xlsx.utils.json_to_sheet(flat);
      tab['!autofilter'] = { ref: tab['!ref'] };
      tab['!cols'] = Object.keys(flat[0]).map(key => ({
        wch: Math.min(60, Math.max(key.length + 2, 12, ...flat.slice(0, 40).map(row => String(row[key] ?? '').length + 1)))
      }));
      xlsx.utils.book_append_sheet(wb, tab, name);
    }
    const model = snapshot.assessment || snapshot;
    const totals = model.totals || {}, scope = snapshot.scope;
    sheet('Week', [{ 'Reporting week': snapshot.week, Cutoff: snapshot.cutoff,
      Scope: typeof scope === 'string' ? scope : [scope?.team, scope?.coach].filter(Boolean).join(' / ') || 'All teams and coaches',
      Observations: snapshot.observations?.length || 0, 'Needs due': totals.due, 'Coached on time': totals.onTime,
      Late: totals.late, Open: totals.open, 'Overdue reps': totals.overdueReps, 'Overdue needs': totals.overdueNeeds,
      'Archived emails': snapshot.emails?.length || 0 }]);
    sheet('All tracked results', workbookRows(snapshot));
    if (root.WeeklyReviewEmails?.workbookRows && Array.isArray(model.coaches) && Array.isArray(model.needs)) {
      for (const [name, rows] of Object.entries(root.WeeklyReviewEmails.workbookRows(model))) sheet(name, rows);
    } else {
      sheet('Full queue', model.queue);
      sheet('First coaching needs', model.needs);
      sheet('Coach standings', model.coaches);
    }
    sheet('Dated events', (snapshot.events || []).map(event => ({
      Date: event.date, Type: event.type, 'Rep ID': event.repId, Behavior: event.behavior || event.behaviorId,
      'Topic verified': event.topicVerified, Source: event.source, Practice: event.practice, Owner: event.owner,
      'Next check': event.nextCheck, Outcome: event.outcome, Subject: event.report?.subject
    })));
    sheet('Exclusions', snapshot.exclusions);
    const wording = [];
    for (const email of snapshot.emails || []) {
      const text = String(email.text || email.plain || email.html || '');
      for (let start = 0; start < Math.max(text.length, 1); start += 30000)
        wording.push({ Subject: email.subject, Coach: email.coach || '', Part: Math.floor(start / 30000) + 1,
          'Exported wording': text.slice(start, start + 30000) });
    }
    sheet('Emails', wording);
    return wb;
  }

  const api = { saveWeek, saveToHistory, reportHistory, listWeeks, getWeekSummary: listWeeks, listRevisions, getWeek, listObservations,
    listEvents, recordEvent, history, exportBackup, previewMerge, mergeBackup, restoreBackup, importLegacy,
    getEpoch, getReviewCache, setReviewCache, workbookRows, buildWorkbook };
  root.WeeklyReviewArchive = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
