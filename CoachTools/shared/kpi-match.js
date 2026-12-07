(function (root) {
  'use strict';

  const weeklySources = { retail: 'weeklyRetail', referral: 'weeklyReferral' };
  const sourceTypes = [...Object.values(weeklySources), 'qa'];
  const labels = { matched: 'Matched', review: 'Needs review', unmatched: 'Unmatched' };
  const percent = new Intl.NumberFormat(undefined, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const pageSize = 75;
  const el = id => document.getElementById(id);
  const sheetAdapter = root.KpiMatchSpreadsheet;
  const appData = root.CoachToolsAppData;
  const state = {
    view: null, inputMode: 'paste', book: null, upload: null, table: null,
    rows: [], metrics: new Map(), values: new Map(), page: 0, review: null,
    revision: 0, uploadRevision: 0, loading: false, matching: false
  };
  let pasteTimer;
  let activeLoad;
  let sourceSnapshot;
  let unsubscribe;
  let ratioPicker;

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

  function selectedMetrics() {
    const wanted = state.metrics.get(el('department').value);
    if (!state.view) return [];
    return [...state.view.metrics.filter(metric => wanted?.has(metric.key)), ...(ratioPicker?.metrics() || [])];
  }

  function dateRangeValid() {
    const start = el('start');
    const end = el('end');
    return start.validity.valid && end.validity.valid && (!start.value || !end.value || start.value <= end.value);
  }

  function setRunAvailability() {
    el('run').disabled = state.loading || state.matching || !state.table?.rows.length ||
      !state.view?.people.length || !selectedMetrics().length;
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

  function paintMode(resetDates) {
    const mode = el('department').value;
    const view = state.view;
    const definitions = view?.metrics || [];
    if (!state.metrics.has(mode) && definitions.length) state.metrics.set(mode, new Set(definitions.map(metric => metric.key)));
    const wanted = state.metrics.get(mode);
    const choices = definitions.map(metric => {
      const label = element('label');
      const checkbox = element('input');
      checkbox.type = 'checkbox';
      checkbox.value = metric.key;
      checkbox.checked = wanted.has(metric.key);
      label.append(checkbox, document.createTextNode(metric.label));
      return label;
    });
    el('kpis').replaceChildren(...choices);
    ratioPicker?.setFields(view?.ratioFields || []);
    if (resetDates || (!el('start').value && !el('end').value)) {
      el('start').value = view?.start || '';
      el('end').value = view?.end || '';
    }
    if (view?.people.length) {
      const count = view.people.length.toLocaleString();
      const coverage = view.start && view.end ? ` Available dates ${view.start} through ${view.end}.` : '';
      status('data-status', `${count} representative records available in the current scope.${coverage}`);
    } else if (view) {
      status('data-status', 'No representatives in the current scope. Load weekly or QA data through Data Manager.');
    }
    setRunAvailability();
  }

  function readSourceSnapshot(mode) {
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
    const sources = [weeklySources[mode], 'qa'];
    const versions = sources.map(source => {
      const version = appData?.getVersion?.(source);
      return version ? [version.datasetId, version.version, version.fingerprint] : null;
    });
    return { scope, sources, membership, key: JSON.stringify([mode, scope, membership, versions]) };
  }

  function setLoading(loading) {
    state.loading = loading;
    el('data-progress').hidden = !loading;
    el('cancel-load').hidden = !loading;
    el('reload').hidden = loading;
    setRunAvailability();
  }

  function invalidateView() {
    state.view = null;
    clearResults();
    el('kpis').replaceChildren();
    ratioPicker?.setFields([]);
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
  }

  async function loadData({ resetDates = false } = {}) {
    if (activeLoad) endLoad(true);
    const mode = el('department').value;
    const snapshot = readSourceSnapshot(mode);
    sourceSnapshot = snapshot;
    const load = { controller: new AbortController(), stallTimer: null };
    activeLoad = load;
    setLoading(true);
    invalidateView();
    if (resetDates) {
      el('start').value = '';
      el('end').value = '';
    }
    const department = mode === 'referral' ? 'Referral' : 'Retail';
    paintProgress(load, { label: `Loading ${department} weekly KPIs and call quality…` });
    try {
      const view = await root.CoachToolsKpiMatchData.load(mode, {
        signal: load.controller.signal,
        onProgress: detail => paintProgress(load, detail)
      });
      if (activeLoad !== load) return;
      const current = readSourceSnapshot(mode);
      if (current.scope !== snapshot.scope) {
        void loadData({ resetDates: true });
        return;
      }
      sourceSnapshot = current;
      state.view = view;
      paintMode(resetDates);
      if (root.parent !== root) {
        root.parent.postMessage({ type: 'coachtools:first-useful-render', appId: 'kpi-match' }, '*');
      }
    } catch (error) {
      if (activeLoad !== load) return;
      console.error('[KPI Match] Could not load weekly KPI and call quality data.', error);
      const reason = typeof error?.message === 'string' ? error.message.trim() : '';
      status('data-status', ['KPI data could not load.', reason, 'Select Reload data to retry.'].filter(Boolean).join(' '), true);
    } finally {
      if (activeLoad === load) endLoad();
    }
  }

  function onDataChanged(detail) {
    const mode = el('department').value;
    const current = readSourceSnapshot(mode);
    if (sourceSnapshot?.scope !== current.scope) {
      void loadData({ resetDates: true });
      return;
    }
    if (sourceSnapshot.key === current.key) return;
    if (detail?.reason === 'identity' && current.membership === sourceSnapshot.membership) return;
    if (detail?.changedTypes?.length && !detail.changedTypes.some(type => current.sources.includes(type))) return;
    void loadData();
  }

  function rowValues(row) {
    if (!row.match) return {};
    const person = row.match.person;
    if (!state.values.has(person)) {
      const start = el('start').value;
      const end = el('end').value;
      const values = { ...state.view.values(person, start, end) };
      for (const metric of ratioPicker?.metrics() || []) {
        values[metric.key] = state.view.ratio(person, start, end, metric.numerator, metric.denominator);
      }
      state.values.set(person, values);
    }
    return state.values.get(person);
  }

  function matchedLabel(row) {
    return row.manual && row.match ? 'Confirmed' : labels[row.status];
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
    const detail = [person?.team, person?.id ? `ID ${person.id}` : ''].filter(Boolean).join(' · ');
    if (detail) matched.append(element('span', detail, 'detail'));
    if (!person && row.candidates[0]) matched.append(element('span', `Suggested ${row.candidates[0].person.name}`, 'detail'));
    const stats = rowValues(row);
    const cells = metrics.map(metric => element('td', Number.isFinite(stats[metric.key]) ? percent.format(stats[metric.key]) : '—', 'number'));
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
    const metrics = selectedMetrics();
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
    el('export').disabled = !metrics.length || !validDates;
    el('summary').textContent = `${counts.matched.toLocaleString()} matched · ${counts.review.toLocaleString()} need review · ${counts.unmatched.toLocaleString()} unmatched`;
    status('run-status', validDates ? '' : 'Choose an end date on or after the start date.', !validDates);

    const headers = ['Source name', 'Match status', 'Matched representative', ...(validDates ? metrics : []).map(metric => metric.label), 'Review'];
    const head = element('tr');
    for (const [index, label] of headers.entries()) {
      const cell = element('th', label, index >= 3 && index < headers.length - 1 ? 'number' : '');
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

  async function run() {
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
    const view = state.view;
    if (!table?.headers[nameColumn] || !view?.people.length) return;
    clearResults();
    const revision = state.revision;
    state.matching = true;
    setRunAvailability();
    status('run-status', 'Matching names…');
    try {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (revision !== state.revision) return;
      const matcher = root.KpiNameMatcher.createMatcher(view.people);
      const cache = new Map();
      const results = [];
      for (let i = 0; i < table.rows.length; i++) {
        const display = table.displayRows[i];
        const name = String(display[nameColumn] ?? '').trim();
        const sourceId = String(display[idColumn] ?? '').trim();
        const key = JSON.stringify([name, sourceId]);
        if (!cache.has(key)) cache.set(key, matcher.match({ name, id: sourceId }));
        results.push({ ...cache.get(key), name, sourceId, sourceRow: table.sourceRows[i], index: i });
        if ((i + 1) % 150 === 0) {
          status('run-status', `Matched against the roster for ${(i + 1).toLocaleString()} of ${table.rows.length.toLocaleString()} rows…`);
          await new Promise(resolve => setTimeout(resolve, 0));
          if (revision !== state.revision) return;
        }
      }
      state.rows = results;
      el('filter').value = 'all';
      el('search').value = '';
      renderResults();
    } catch (error) {
      console.error('[KPI Match] Could not match source names.', error);
      status('run-status', 'Could not match these rows. Check your input and try again.', true);
    } finally {
      if (revision === state.revision) {
        state.matching = false;
        setRunAvailability();
      }
    }
  }

  function renderReview() {
    const row = state.review;
    if (!row) return;
    const query = searchKey(el('review-search').value.trim());
    const selections = [];
    if (query) {
      for (const [index, person] of state.view.people.entries()) {
        if (searchKey([person.name, person.team, person.id].join(' ')).includes(query)) selections.push({ person, index });
        if (selections.length >= 30) break;
      }
    } else selections.push(...row.candidates);
    el('review-options').replaceChildren(...selections.map(candidate => {
      const { person, index, reason } = candidate;
      const details = [person.team, person.id ? `ID ${person.id}` : '', reason].filter(Boolean);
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
    const person = state.view.people[index];
    row.match = person ? { person, index } : null;
    row.status = person ? 'matched' : 'unmatched';
    row.manual = true;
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
    const metrics = selectedMetrics();
    if (el('export').disabled || !state.rows.length) return;
    const table = state.table;
    const metadata = ['KPI Match Status', 'Matched Representative', 'Matched Employee ID', 'Matched Team', 'Suggested Representative', 'KPI Department', 'KPI Start Date', 'KPI End Date'];
    const headers = appendUniqueHeaders(table.headers, [...metadata, ...metrics.map(metric => metric.label)]);
    const mode = el('department').selectedOptions[0].textContent;
    const dates = [el('start').value, el('end').value];
    const rows = state.rows.map(row => {
      const original = table.headers.map((_, index) => table.rows[row.index][index] ?? null);
      const stats = rowValues(row);
      const person = row.match?.person;
      const data = metrics.map(metric => Number.isFinite(stats[metric.key]) ? stats[metric.key] : null);
      return [...original, matchedLabel(row), person?.name, person?.id, person?.team, !person ? row.candidates[0]?.person.name : null, mode, ...dates, ...data];
    });
    try {
      sheetAdapter.write(headers, rows, table.headers.length + metadata.length, 'kpi-match.xlsx', table.formats);
    } catch (error) {
      console.error('[KPI Match] Could not export workbook.', error);
      status('run-status', 'The Excel file could not be created. Try exporting again.', true);
    }
  }

  document.querySelectorAll('[name="input-mode"]').forEach(input => input.addEventListener('change', () => showInputMode(input.value)));
  el('paste').addEventListener('input', () => {
    clearTimeout(pasteTimer);
    clearResults();
    el('run').disabled = true;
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
  el('department').addEventListener('change', () => { void loadData({ resetDates: true }); });
  el('kpis').addEventListener('change', event => {
    const wanted = state.metrics.get(el('department').value);
    if (event.target.checked) wanted.add(event.target.value);
    else wanted.delete(event.target.value);
    setRunAvailability();
    renderResults();
  });
  for (const id of ['start', 'end']) el(id).addEventListener('input', () => {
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
  el('reload').addEventListener('click', () => { void loadData(); });
  el('cancel-load').addEventListener('click', cancelLoad);
  el('export').addEventListener('click', exportResults);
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
  ratioPicker = root.KpiMatchRatios?.init({
    onChange() {
      state.values.clear();
      setRunAvailability();
      renderResults();
    }
  });
  function subscribe() {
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
