(function (root) {
  'use strict';

  const weeklySources = { retail: 'weeklyRetail', referral: 'weeklyReferral' };
  const modes = Object.keys(weeklySources);
  const sourceTypes = [...Object.values(weeklySources), 'qa'];
  const departmentLabels = { retail: 'Retail', referral: 'Referral' };
  const labels = { matched: 'Matched', review: 'Needs review', unmatched: 'Unmatched' };
  const percent = new Intl.NumberFormat(undefined, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 8 });
  const rawFieldTypes = new WeakMap();
  const pageSize = 75;
  const el = id => document.getElementById(id);
  const sheetAdapter = root.KpiMatchSpreadsheet;
  const appData = root.CoachToolsAppData;
  const state = {
    views: {}, viewKeys: {}, roster: null, rosterKey: '', inputMode: 'paste', book: null, upload: null, table: null,
    rows: [], values: new Map(), page: 0, review: null, datesEdited: false,
    revision: 0, uploadRevision: 0, loading: false, matching: false
  };
  let pasteTimer;
  let activeLoad;
  let sourceSnapshot;
  let unsubscribe;
  let columnEditor;
  let updatingEditor = false;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function status(id, message, error = false) {
    el(id).textContent = message;
    el(id).classList.toggle('error', error);
  }

  function searchKey(value) {
    return String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  }

  function selectedColumns() {
    return columnEditor?.columns() || [];
  }

  function matchingModes() {
    const required = new Set();
    for (const { source, eligibility } of selectedColumns()) {
      if (source === 'both' || eligibility === 'both') modes.forEach(mode => required.add(mode));
      if (modes.includes(source)) required.add(source);
      if (modes.includes(eligibility)) required.add(eligibility);
    }
    return modes.filter(mode => required.has(mode));
  }

  function neededModes() {
    const required = new Set([...matchingModes(), ...(columnEditor?.sources() || [])]);
    return modes.filter(mode => required.has(mode));
  }

  function hasColumnData() {
    return matchingModes().every(mode => Boolean(state.views[mode]));
  }

  function dateRangeValid() {
    const start = el('start');
    const end = el('end');
    return start.validity.valid && end.validity.valid && (!start.value || !end.value || start.value <= end.value);
  }

  function setRunAvailability() {
    el('run').disabled = state.loading || state.matching || !state.table?.rows.length ||
      !state.roster?.people.length || !hasColumnData() || !selectedColumns().length;
  }

  function clearResults() {
    state.revision++;
    state.matching = false;
    state.rows = [];
    state.values.clear();
    state.page = 0;
    if (el('review').open) el('review').close();
    el('results').hidden = true;
    el('result-body').replaceChildren();
    el('review-options').replaceChildren();
    status('run-status', '');
    status('approve-status', '');
    setRunAvailability();
  }

  function columnLetter(index) {
    let name = '';
    for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
      name = String.fromCharCode(65 + (value - 1) % 26) + name;
    }
    return name;
  }

  function options(select, entries, selected) {
    select.replaceChildren(...entries.map(([value, label]) => {
      const item = element('option', label);
      item.value = value;
      return item;
    }));
    select.value = String(selected);
  }

  function setTable(keepColumns = false) {
    const name = keepColumns ? Number(el('name-column').value) : -1;
    const idValue = keepColumns ? Number(el('id-column').value) : null;
    state.table = null;
    clearResults();
    if (!state.book) return;
    try {
      if (!el('header-row').validity.valid || el('header-row').value === '') {
        throw new Error('Enter a whole header row number, or 0 for no header.');
      }
      const table = sheetAdapter.table(state.book, el('sheet').value, Number(el('header-row').value));
      const columns = table.headers.map((header, index) => [index, `${columnLetter(index)} · ${header}`]);
      options(el('name-column'), columns, name >= 0 && name < columns.length ? name : table.defaultNameColumn);
      const id = idValue !== null && idValue >= -1 && idValue < columns.length ? idValue : table.defaultIdColumn;
      options(el('id-column'), [[-1, 'None'], ...columns], id);
      state.table = table;
      status('input-status', table.rows.length ? `${table.rows.length.toLocaleString()} source rows ready.` : 'This selection contains no data rows.');
    } catch (error) {
      status('input-status', error.message || 'Could not read the selected sheet.', true);
    }
    setRunAvailability();
  }

  function setBook(book, keepMapping = false) {
    const sameSheet = keepMapping && book?.sheetNames.includes(el('sheet').value);
    const sheet = sameSheet ? el('sheet').value : book?.sheetNames[0];
    state.book = book;
    el('column-picker').hidden = !sheet;
    if (!sheet) {
      state.table = null;
      status('input-status', '');
      clearResults();
      return;
    }
    el('sheet-label').hidden = book.sheetNames.length < 2;
    options(el('sheet'), book.sheetNames.map(name => [name, name]), sheet);
    if (!sameSheet) el('header-row').value = book.headerRows?.[sheet] ?? book.defaultHeaderRow;
    setTable(sameSheet);
  }

  function updatePaste(keepMapping = false) {
    if (state.inputMode !== 'paste') return;
    const text = el('paste').value;
    try {
      setBook(text.trim() ? sheetAdapter.paste(text) : null, keepMapping);
    } catch (error) {
      setBook(null);
      status('input-status', error.message || 'Could not read the pasted names.', true);
    }
  }

  function showInputMode(mode) {
    state.inputMode = mode;
    el('paste-input').hidden = mode !== 'paste';
    el('file-input').hidden = mode !== 'file';
    if (mode === 'paste') updatePaste();
    else setBook(state.upload);
  }

  function readSourceSnapshot() {
    const scope = appData?.getScopeKey?.() || 'all';
    let membership = null;
    if (scope !== 'all') {
      try {
        const identity = root.parent?.CoachToolsIdentity || root.CoachToolsIdentity;
        membership = identity?.getMembershipVersion?.(appData?.getScope?.()) ?? null;
      } catch {
        // An embedded app can lack access to its parent's identity registry.
      }
    }
    const versions = Object.fromEntries(sourceTypes.map(source => {
      const version = appData?.getVersion?.(source);
      return [source, version ? [version.datasetId, version.version, version.fingerprint] : null];
    }));
    return { scope, membership, versions };
  }

  function viewKey(snapshot, mode) {
    const { scope, membership, versions } = snapshot;
    return JSON.stringify([scope, membership, versions[weeklySources[mode]], versions.qa]);
  }

  function changedDuringLoad(before, after, requested) {
    if (before.scope !== after.scope || (before.membership != null && before.membership !== after.membership)) return true;
    // The shared reader initializes dataset metadata before opening its streams.
    // Initial null versions can therefore become available during a valid load.
    return [...requested.map(mode => weeklySources[mode]), 'qa'].some(source => before.versions[source] &&
      JSON.stringify(before.versions[source]) !== JSON.stringify(after.versions[source]));
  }

  function updateColumnCatalog() {
    updatingEditor = true;
    try {
      columnEditor.setViews(state.views);
    } finally {
      updatingEditor = false;
    }
  }

  function paintRosterStatus() {
    const input = el('roster-date');
    const date = input.value;
    const exactDate = el('roster-date-mode').value === 'exact';
    const snapshots = state.roster?.snapshotDates || {};
    const coverage = matchingModes().filter(mode => snapshots[mode])
      .map(mode => `${departmentLabels[mode]} ${snapshots[mode]}`).join(' · ');
    if (!input.validity.valid) {
      status('roster-status', 'Enter a valid roster date.', true);
    } else if (!state.roster) {
      status('roster-status', '');
    } else if (!state.roster.people.length) {
      const when = date ? ` ${exactDate ? 'on' : 'on or before'} ${date}` : '';
      status('roster-status', `No representatives are available${when}. Choose another roster date or clear the date for the latest lists.`);
    } else {
      const count = state.roster.people.length.toLocaleString();
      status('roster-status', coverage ? `${count} representatives · ${coverage}` : `${count} representatives available.`);
    }
  }

  function applyKpiDates() {
    if (state.datesEdited) return;
    const views = matchingModes().map(mode => state.views[mode]).filter(Boolean);
    const starts = views.map(view => view.start).filter(Boolean).sort();
    const ends = views.map(view => view.end).filter(Boolean).sort();
    el('start').value = starts[0] || '';
    el('end').value = ends.at(-1) || '';
  }

  function syncRoster({ preserveReviews = true } = {}) {
    const dataModes = matchingModes();
    const input = el('roster-date');
    const date = input.value;
    const exactDate = Boolean(date && el('roster-date-mode').value === 'exact');
    const ready = input.validity.valid && dataModes.length && hasColumnData();
    const key = ready ? JSON.stringify([dataModes.map(mode => [mode, state.viewKeys[mode]]), date, exactDate]) : '';
    applyKpiDates();
    if (key !== state.rosterKey) {
      const previous = state.rows;
      const wasMatching = state.matching;
      state.rosterKey = key;
      state.roster = key
        ? root.KpiMatchRoster.create(Object.fromEntries(dataModes.map(mode => [mode, state.views[mode]])), date, { exactDate })
        : null;
      if (key && state.roster.people.length && dateRangeValid() && (previous.length || wasMatching)) {
        void run({ previousRows: preserveReviews ? previous : null, keepFilter: true });
      } else {
        clearResults();
      }
    }
    state.values.clear();
    paintRosterStatus();
    setRunAvailability();
    renderResults();
  }

  function setLoading(loading) {
    state.loading = loading;
    el('data-progress').hidden = !loading;
    el('cancel-load').hidden = !loading;
    el('reload').hidden = loading;
    setRunAvailability();
    if (loading) el('export').disabled = true;
  }

  function paintProgress(load, detail = {}) {
    if (activeLoad !== load) return;
    if (detail.label && detail.label !== el('data-status').textContent) status('data-status', detail.label);
    const progress = el('data-progress-bar');
    if (Number.isFinite(detail.fraction)) {
      progress.value = Math.max(0, Math.min(1, detail.fraction));
    } else {
      progress.removeAttribute('value');
    }
    let count = '';
    if (Number.isFinite(detail.processed) && detail.processed >= 0) {
      const processed = detail.processed.toLocaleString();
      count = detail.total > 0 ? `${processed} of ${detail.total.toLocaleString()} rows` : `${processed} rows processed`;
    }
    el('data-progress-count').textContent = count;
    if (count) progress.setAttribute('aria-valuetext', count);
    else progress.removeAttribute('aria-valuetext');
    status('data-progress-wait', '');
    clearTimeout(load.stallTimer);
    load.stallTimer = setTimeout(() => {
      if (activeLoad === load) status('data-progress-wait', 'Waiting for the next KPI batch. You can cancel and retry.');
    }, 12000);
  }

  function endLoad(abort = false) {
    const previous = activeLoad;
    activeLoad = null;
    clearTimeout(previous?.stallTimer);
    if (abort) previous?.controller.abort();
    setLoading(false);
  }

  function cancelLoad() {
    if (!activeLoad) return;
    endLoad(true);
    status('data-status', 'KPI load canceled. Select Reload data to try again.');
    renderResults();
  }

  function clearStaleViews(snapshot, force) {
    const invalid = modes.filter(mode => state.views[mode] && (force || state.viewKeys[mode] !== viewKey(snapshot, mode)));
    if (!invalid.length) return;
    const relevant = matchingModes().some(mode => invalid.includes(mode));
    for (const mode of invalid) {
      delete state.views[mode];
      delete state.viewKeys[mode];
    }
    if (relevant) {
      state.roster = null;
      state.rosterKey = '';
      clearResults();
      paintRosterStatus();
    }
    updateColumnCatalog();
  }

  function paintSourceStatus() {
    const loaded = neededModes().filter(mode => state.views[mode]);
    if (!loaded.length) {
      status('data-status', selectedColumns().length ? 'Select Reload data to load the KPI sources.' : 'Add an output column to load its KPI source.');
      return;
    }
    const departments = loaded.map(mode => departmentLabels[mode]).join(' and ');
    status('data-status', `${departments} KPI data loaded.`);
  }

  async function loadData({ force = false } = {}) {
    const snapshot = readSourceSnapshot();
    const scopeChanged = sourceSnapshot && snapshot.scope !== sourceSnapshot.scope;
    const required = neededModes();
    const requestKey = JSON.stringify(required.map(mode => viewKey(snapshot, mode)).concat(required));
    if (!force && activeLoad?.key === requestKey) return;
    if (activeLoad) endLoad(true);
    sourceSnapshot = snapshot;
    if (scopeChanged) {
      state.datesEdited = false;
      el('start').value = '';
      el('end').value = '';
      state.roster = null;
      state.rosterKey = '';
      clearResults();
    }
    clearStaleViews(snapshot, force);
    const missing = required.filter(mode => !state.views[mode]);
    if (!missing.length) {
      syncRoster();
      paintSourceStatus();
      return;
    }

    const load = { controller: new AbortController(), stallTimer: null, key: requestKey };
    activeLoad = load;
    setLoading(true);
    const departments = required.map(mode => departmentLabels[mode]).join(' and ');
    paintProgress(load, { label: `Loading ${departments} weekly KPIs and call quality…` });
    try {
      const loaded = await root.CoachToolsKpiMatchData.loadMany(required, {
        signal: load.controller.signal,
        onProgress: detail => paintProgress(load, detail)
      });
      if (activeLoad !== load) return;
      const current = readSourceSnapshot();
      if (changedDuringLoad(snapshot, current, required)) {
        endLoad();
        void loadData();
        return;
      }
      const absent = required.find(mode => !loaded[mode]);
      if (absent) throw new Error(departmentLabels[absent] + ' KPI data was not returned.');
      if (required.some(mode => state.views[mode])) state.rosterKey = '';
      for (const mode of required) {
        state.views[mode] = loaded[mode];
        state.viewKeys[mode] = viewKey(current, mode);
      }
      sourceSnapshot = current;
      updateColumnCatalog();
      syncRoster();
      paintSourceStatus();
      if (neededModes().some(mode => !state.views[mode])) {
        endLoad();
        void loadData();
        return;
      }
      if (root.parent !== root) {
        root.parent.postMessage({ type: 'coachtools:first-useful-render', appId: 'kpi-match' }, '*');
      }
    } catch (error) {
      if (activeLoad !== load) return;
      console.error('[KPI Match] Could not load weekly KPI and call quality data.', error);
      const reason = typeof error?.message === 'string' ? error.message.trim() : '';
      status('data-status', ['KPI data could not load.', reason, 'Select Reload data to retry.'].filter(Boolean).join(' '), true);
    } finally {
      if (activeLoad === load) {
        endLoad();
        renderResults();
      }
    }
  }

  function onDataChanged(detail) {
    const current = readSourceSnapshot();
    if (!sourceSnapshot || current.scope !== sourceSnapshot.scope || current.membership !== sourceSnapshot.membership) {
      void loadData();
      return;
    }
    const observed = modes.filter(mode => state.views[mode] || neededModes().includes(mode));
    if (detail?.changedTypes?.length && !detail.changedTypes.some(type => type === 'qa' || observed.some(mode => weeklySources[mode] === type))) return;
    if (observed.some(mode => viewKey(current, mode) !== viewKey(sourceSnapshot, mode))) void loadData();
  }

  function rosterDepartments(person) {
    return person?.latestDepartments || person?.departments || [];
  }

  function visibleDepartments(person) {
    return rosterDepartments(person).map(mode => departmentLabels[mode]).filter(Boolean).join(' / ');
  }

  function permitsColumn(person, eligibility) {
    if (!eligibility || eligibility === 'all') return true;
    const departments = rosterDepartments(person);
    return eligibility === 'both' ? modes.every(mode => departments.includes(mode)) : departments.includes(eligibility);
  }

  function rawFieldType(view, field) {
    if (!rawFieldTypes.has(view)) {
      rawFieldTypes.set(view, new Map((view.rawFields || []).map(({ key, type }) => [key, type])));
    }
    return rawFieldTypes.get(view).get(field);
  }

  function formattedValue(cell) {
    if (!cell) return '—';
    if (cell.format === 'text') return cell.value;
    return (cell.format === 'percent' ? percent : number).format(cell.value);
  }

  function rowValues(row, columns) {
    if (!row.match) return {};
    const person = row.match.person;
    if (state.values.has(person)) return state.values.get(person);
    const start = el('start').value;
    const end = el('end').value;
    const sourceValues = new Map();
    function valueAt(column, mode) {
      if (!sourceValues.has(mode)) {
        const view = state.views[mode];
        const linked = view && state.roster.forSource(person, mode);
        sourceValues.set(mode, linked ? { view, linked, values: null } : null);
      }
      const source = sourceValues.get(mode);
      if (!source) return null;
      const { view, linked } = source;
      if (column.metricKey === 'raw') {
        const value = view.raw(linked, start, end, column.field, column.aggregation);
        if (typeof value === 'string' && value !== '') return { value, format: 'text' };
        if (!Number.isFinite(value)) return null;
        const format = rawFieldType(view, column.field) || column.format;
        return { value, format: format === 'percent' ? 'percent' : 'number' };
      }
      let value;
      if (column.metricKey === 'ratio') {
        value = view.ratio(linked, start, end, column.numerator, column.denominator);
      } else {
        source.values ??= view.values(linked, start, end);
        value = source.values[column.metricKey];
      }
      return Number.isFinite(value) ? { value, format: 'percent' } : null;
    }
    function valueFor(column) {
      if (column.source !== 'both') return valueAt(column, column.source);
      const departments = rosterDepartments(person);
      if (departments.length === 1) return valueAt(column, departments[0]);
      const available = modes.map(mode => valueAt(column, mode)).filter(Boolean);
      return available.length === 1 ? available[0] : null;
    }
    const values = Object.fromEntries(columns.filter(column => permitsColumn(person, column.eligibility))
      .map(column => [column.key, valueFor(column)]));
    state.values.set(person, values);
    return values;
  }

  function matchedLabel(row) {
    if (row.match && row.autoRecent) return 'Approved by roster date';
    return row.manual && row.match ? 'Confirmed' : labels[row.status];
  }

  function employeeKey(value) {
    return String(value ?? '').trim().toLowerCase();
  }

  function identityKey(person) {
    if (!person) return '';
    return person.id ? `id:${employeeKey(person.id)}`
      : JSON.stringify([searchKey(person.name), searchKey(person.team)]);
  }

  function restoreReview(previous, result, peopleByIdentity) {
    if (!previous?.manual || previous.name !== result.name || previous.sourceId !== result.sourceId) return;
    if (!previous.match) {
      Object.assign(result, { status: 'unmatched', match: null, candidates: [], manual: true });
      return;
    }
    const selected = peopleByIdentity.get(identityKey(previous.match.person));
    if (selected?.length === 1) {
      Object.assign(result, { status: 'matched', match: selected[0], manual: true });
    }
  }

  function latestCandidate(row) {
    if (row.status !== 'review' || !row.candidates.length) return null;
    const sourceId = employeeKey(row.sourceId);
    // Recency cannot resolve contradictory or duplicate employee IDs.
    if (row.candidates.some(candidate => /employee ID/i.test(candidate.reason || ''))) return null;
    const strongest = row.candidates.reduce((max, candidate) => Math.max(max, candidate.score), 0);
    const minimum = Math.max(86, strongest - 4);
    const plausible = row.candidates.filter(candidate => candidate.score >= minimum);
    if (plausible.some(({ person }) => !person.lastSeen || (sourceId && employeeKey(person.id) !== sourceId))) return null;
    let latest;
    let tied = false;
    for (const candidate of plausible) {
      if (!latest || candidate.person.lastSeen > latest.person.lastSeen) {
        latest = candidate;
        tied = false;
      } else if (candidate.person.lastSeen === latest.person.lastSeen) {
        tied = true;
      }
    }
    return tied ? null : latest;
  }

  function approveRecent() {
    let approved = 0;
    let remaining = 0;
    for (const row of state.rows) {
      if (row.status !== 'review') continue;
      const candidate = latestCandidate(row);
      if (candidate) {
        Object.assign(row, { status: 'matched', match: candidate, autoRecent: true });
        approved++;
      } else {
        remaining++;
      }
    }
    renderResults();
    status('approve-status', `Approved ${approved.toLocaleString()} by most recent roster date. ${remaining.toLocaleString()} still ${remaining === 1 ? 'needs' : 'need'} review.`);
  }

  function appendResultRow(body, row, index, metrics) {
    const tr = element('tr');
    const source = element('td', row.name || 'Row ' + row.sourceRow);
    if (row.sourceId) source.append(element('span', `ID ${row.sourceId}`, 'detail'));
    const badge = element('span', matchedLabel(row), 'badge');
    badge.dataset.status = row.status;
    const matchStatus = element('td');
    matchStatus.append(badge);
    const person = row.match?.person;
    const matched = element('td', person?.name || '—');
    const detail = [person?.team, visibleDepartments(person), person?.lastSeen, person?.id ? `ID ${person.id}` : ''].filter(Boolean).join(' · ');
    if (detail) matched.append(element('span', detail, 'detail'));
    if (!person && row.candidates[0]) {
      const choice = (latestCandidate(row) || row.candidates[0]).person;
      matched.append(element('span', [`Suggested ${choice.name}`, choice.team, choice.lastSeen].filter(Boolean).join(' · '), 'detail'));
    }
    const stats = metrics.length ? rowValues(row, metrics) : {};
    const cells = metrics.map(metric => {
      const cell = stats[metric.key];
      const numeric = cell ? cell.format !== 'text' : metric.metricKey !== 'raw' || metric.format !== 'text';
      return element('td', formattedValue(cell), numeric ? 'number' : '');
    });
    const review = element('button', person ? 'Change' : 'Choose', 'secondary compact');
    review.type = 'button';
    review.dataset.reviewIndex = String(index);
    review.setAttribute('aria-label', `${person ? 'Change' : 'Choose'} match for ${row.name || `row ${row.sourceRow}`}`);
    const action = element('td');
    action.append(review);
    tr.append(source, matchStatus, matched, ...cells, action);
    body.append(tr);
  }

  function renderResults() {
    if (!state.rows.length) return;
    const metrics = selectedColumns();
    const validDates = dateRangeValid();
    const counts = { matched: 0, review: 0, unmatched: 0 };
    const query = searchKey(el('search').value.trim());
    const filter = el('filter').value;
    const filtered = [];
    state.rows.forEach((row, index) => {
      counts[row.status]++;
      if (filter !== 'all' && row.status !== filter) return;
      const text = [row.name, row.sourceId, row.match?.person.name, row.candidates[0]?.person.name].join(' ');
      if (!query || searchKey(text).includes(query)) filtered.push({ row, index });
    });
    el('results').hidden = false;
    el('export').disabled = !metrics.length || !validDates || state.loading || !hasColumnData();
    el('approve-recent').disabled = !counts.review || state.loading || state.matching;
    el('summary').textContent = `${counts.matched.toLocaleString()} matched · ${counts.review.toLocaleString()} need review · ${counts.unmatched.toLocaleString()} unmatched`;
    status('run-status', validDates ? '' : 'Choose an end date on or after the start date.', !validDates);

    const shownMetrics = validDates ? metrics : [];
    const headers = ['Source name', 'Match status', 'Matched representative', ...shownMetrics.map(metric => metric.label), 'Review'];
    const head = element('tr');
    for (const [index, label] of headers.entries()) {
      const metric = shownMetrics[index - 3];
      const numeric = metric && (metric.metricKey !== 'raw' || metric.format !== 'text');
      const cell = element('th', label, numeric ? 'number' : '');
      cell.scope = 'col';
      head.append(cell);
    }
    el('result-head').replaceChildren(head);
    const body = document.createDocumentFragment();
    const lastPage = Math.max(0, Math.ceil(filtered.length / pageSize) - 1);
    state.page = Math.min(state.page, lastPage);
    const begin = state.page * pageSize;
    for (const { row, index } of filtered.slice(begin, begin + pageSize)) {
      appendResultRow(body, row, index, validDates ? metrics : []);
    }
    if (!filtered.length) {
      const tr = element('tr');
      const cell = element('td', 'No rows match this filter.', 'empty');
      cell.colSpan = headers.length;
      tr.append(cell);
      body.append(tr);
    }
    el('result-body').replaceChildren(body);
    el('pagination').hidden = lastPage === 0;
    el('previous').disabled = state.page === 0;
    el('next').disabled = state.page === lastPage;
    el('page-status').textContent = `${(begin + 1).toLocaleString()}–${Math.min(filtered.length, begin + pageSize).toLocaleString()} of ${filtered.length.toLocaleString()}`;
  }

  async function run({ previousRows = null, keepFilter = false } = {}) {
    const nameColumn = Number(el('name-column').value);
    const idColumn = Number(el('id-column').value);
    if (!dateRangeValid()) {
      status('run-status', 'Choose an end date on or after the start date.', true);
      return;
    }
    if (nameColumn === idColumn) {
      status('run-status', 'Choose a different employee ID column, or select None.', true);
      return;
    }
    const table = state.table;
    const roster = state.roster;
    if (!table?.headers[nameColumn] || !roster?.people.length) return;
    clearResults();
    const revision = state.revision;
    state.matching = true;
    setRunAvailability();
    status('run-status', 'Matching names…');
    try {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (revision !== state.revision) return;
      const matcher = root.KpiNameMatcher.createMatcher(roster.people, { candidateLimit: Infinity });
      const peopleByIdentity = new Map();
      if (previousRows?.some(row => row.manual)) {
        roster.people.forEach((person, index) => {
          const key = identityKey(person);
          if (!peopleByIdentity.has(key)) peopleByIdentity.set(key, []);
          peopleByIdentity.get(key).push({ person, index });
        });
      }
      const cache = new Map();
      const results = [];
      for (let i = 0; i < table.rows.length; i++) {
        const display = table.displayRows[i];
        const name = String(display[nameColumn] ?? '').trim();
        const sourceId = String(display[idColumn] ?? '').trim();
        const key = JSON.stringify([name, sourceId]);
        if (!cache.has(key)) cache.set(key, matcher.match({ name, id: sourceId }));
        const row = { ...cache.get(key), name, sourceId, sourceRow: table.sourceRows[i], index: i };
        restoreReview(previousRows?.[i], row, peopleByIdentity);
        results.push(row);
        if ((i + 1) % 150 === 0) {
          status('run-status', `Matched against the roster for ${(i + 1).toLocaleString()} of ${table.rows.length.toLocaleString()} rows…`);
          await new Promise(resolve => setTimeout(resolve, 0));
          if (revision !== state.revision) return;
        }
      }
      state.rows = results;
      if (!keepFilter) {
        el('filter').value = 'all';
        el('search').value = '';
      }
    } catch (error) {
      if (revision !== state.revision) return;
      console.error('[KPI Match] Could not match source names.', error);
      status('run-status', 'Could not match these rows. Check your input and try again.', true);
    } finally {
      if (revision === state.revision) {
        state.matching = false;
        setRunAvailability();
        renderResults();
      }
    }
  }

  function renderReview() {
    const row = state.review;
    if (!row) return;
    const query = searchKey(el('review-search').value.trim());
    const selections = [];
    if (query) {
      for (const [index, person] of state.roster.people.entries()) {
        if (searchKey([person.name, person.team, person.id, visibleDepartments(person), person.lastSeen].join(' ')).includes(query)) selections.push({ person, index });
        if (selections.length >= 30) break;
      }
    } else {
      const recent = latestCandidate(row);
      if (recent) selections.push(recent);
      for (const candidate of row.candidates) {
        if (candidate !== recent) selections.push(candidate);
        if (selections.length === 30) break;
      }
    }
    el('review-options').replaceChildren(...selections.map(candidate => {
      const { person, index, reason } = candidate;
      const details = [person.team, visibleDepartments(person), person.lastSeen, person.id ? `ID ${person.id}` : '', reason].filter(Boolean);
      const button = element('button', person.name, 'secondary');
      button.type = 'button';
      button.dataset.personIndex = String(index);
      if (details.length) button.append(element('span', details.join(' · '), 'detail'));
      return button;
    }));
    if (!selections.length) {
      const message = query ? 'No representatives match this search.' : 'No suggestions. Search the roster to assign a match.';
      el('review-options').append(element('p', message, 'hint'));
    }
  }

  function openReview(index) {
    state.review = state.rows[index];
    el('review-name').textContent = [state.review.name || `Source row ${state.review.sourceRow}`, state.review.sourceId].filter(Boolean).join(' · ');
    el('review-search').value = '';
    renderReview();
    el('review').showModal();
    el('review-search').focus();
  }

  function resolveReview(index) {
    const row = state.review;
    if (!row) return;
    const person = state.roster.people[index];
    row.match = person ? { person, index } : null;
    row.status = person ? 'matched' : 'unmatched';
    row.manual = true;
    row.autoRecent = false;
    status('approve-status', '');
    if (!person) row.candidates = [];
    el('review').close();
    renderResults();
    (el('result-body').querySelector(`[data-review-index="${row.index}"]`) || el('filter')).focus();
  }

  function appendUniqueHeaders(original, additions) {
    const used = new Set(original.map(name => String(name).toLowerCase()));
    const appended = additions.map(label => {
      let name = label;
      let suffix = 2;
      while (used.has(name.toLowerCase())) name = `${label} (${suffix++})`;
      used.add(name.toLowerCase());
      return name;
    });
    return [...original, ...appended];
  }

  function exportResults() {
    const metrics = selectedColumns();
    if (el('export').disabled || !state.rows.length) return;
    const table = state.table;
    const metadata = ['KPI Match Status', 'Matched Representative', 'Matched Employee ID', 'Matched Team',
      'Matched Roster Department', 'Matched Roster Date', 'Suggested Representative', 'KPI Sources',
      'Roster Date Selection', 'KPI Start Date', 'KPI End Date'];
    const headers = appendUniqueHeaders(table.headers, [...metadata, ...metrics.map(metric => metric.label)]);
    const sources = modes.filter(mode => metrics.some(metric => metric.source === mode || metric.source === 'both'))
      .map(mode => departmentLabels[mode]).join(' / ');
    const dates = [el('roster-date').value, el('start').value, el('end').value];
    const outputStart = table.headers.length + metadata.length;
    const formats = [];
    const rows = state.rows.map(row => {
      const original = table.headers.map((_, index) => table.rows[row.index][index] ?? null);
      const stats = rowValues(row, metrics);
      const person = row.match?.person;
      const rowFormats = table.formats?.[row.index]?.slice() || [];
      const data = metrics.map((metric, index) => {
        const cell = stats[metric.key];
        if (cell?.format === 'percent') rowFormats[outputStart + index] = '0.0%';
        return cell?.value ?? null;
      });
      formats.push(rowFormats);
      return [...original, matchedLabel(row), person?.name, person?.id, person?.team, visibleDepartments(person),
        person?.lastSeen, !person ? row.candidates[0]?.person.name : null, sources, ...dates, ...data];
    });
    try {
      sheetAdapter.write(headers, rows, Infinity, 'kpi-match.xlsx', formats);
    } catch (error) {
      console.error('[KPI Match] Could not export workbook.', error);
      status('run-status', 'The Excel file could not be created. Try exporting again.', true);
    }
  }

  document.querySelectorAll('[name="input-mode"]').forEach(input => input.addEventListener('change', () => showInputMode(input.value)));
  el('paste').addEventListener('input', () => {
    clearTimeout(pasteTimer);
    state.table = null;
    clearResults();
    pasteTimer = setTimeout(() => updatePaste(true), 120);
  });
  el('file').addEventListener('change', async () => {
    const revision = ++state.uploadRevision;
    const file = el('file').files[0];
    state.upload = null;
    setBook(null);
    if (!file) return;
    status('input-status', 'Reading the workbook…');
    try {
      const book = await sheetAdapter.read(file);
      if (revision !== state.uploadRevision) return;
      state.upload = book;
      if (state.inputMode === 'file') setBook(book);
    } catch (error) {
      if (revision !== state.uploadRevision || state.inputMode !== 'file') return;
      status('input-status', error.message || 'Could not read this workbook.', true);
    }
  });
  el('sheet').addEventListener('change', () => {
    el('header-row').value = state.book.headerRows?.[el('sheet').value] ?? state.book.defaultHeaderRow;
    setTable();
  });
  el('header-row').addEventListener('input', () => setTable(true));
  el('name-column').addEventListener('change', clearResults);
  el('id-column').addEventListener('change', clearResults);
  for (const id of ['roster-date', 'roster-date-mode']) el(id).addEventListener('change', () => syncRoster({ preserveReviews: false }));
  for (const id of ['start', 'end']) el(id).addEventListener('input', () => {
    state.datesEdited = true;
    state.values.clear();
    renderResults();
  });
  for (const id of ['filter', 'search']) el(id).addEventListener('input', () => {
    state.page = 0;
    renderResults();
  });
  el('previous').addEventListener('click', () => { state.page--; renderResults(); });
  el('next').addEventListener('click', () => { state.page++; renderResults(); });
  el('run').addEventListener('click', run);
  el('reload').addEventListener('click', () => { void loadData({ force: true }); });
  el('cancel-load').addEventListener('click', cancelLoad);
  el('export').addEventListener('click', exportResults);
  el('approve-recent').addEventListener('click', approveRecent);
  el('result-body').addEventListener('click', event => {
    const button = event.target.closest('[data-review-index]');
    if (button) openReview(Number(button.dataset.reviewIndex));
  });
  el('review-search').addEventListener('input', renderReview);
  el('review-options').addEventListener('click', event => {
    const button = event.target.closest('[data-person-index]');
    if (button) resolveReview(Number(button.dataset.personIndex));
  });
  el('review').addEventListener('close', () => { state.review = null; });
  el('close-review').addEventListener('click', () => el('review').close());
  el('clear-match').addEventListener('click', () => resolveReview(-1));
  columnEditor = root.KpiMatchColumns.init({
    onChange() {
      if (!columnEditor || updatingEditor) return;
      state.values.clear();
      setRunAvailability();
      renderResults();
      void loadData();
    }
  });
  function subscribe() {
    unsubscribe?.();
    unsubscribe = appData?.subscribe?.(sourceTypes, onDataChanged);
  }
  subscribe();
  root.addEventListener('message', event => {
    if (root.parent !== root && event.source === root.parent && event.data?.type === 'coachtools:cancel-data-loads') cancelLoad();
  });
  root.addEventListener('pagehide', event => {
    if (event.persisted) return;
    unsubscribe?.();
    clearTimeout(pasteTimer);
    if (activeLoad) endLoad(true);
  });
  root.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    subscribe();
    void loadData();
  });
  void loadData();
})(window);
