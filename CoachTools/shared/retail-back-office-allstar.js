(function attachRetailBackOfficeReport(root) {
  'use strict';

  const core = root.RetailBackOfficeCore;
  const sources = root.RetailBackOfficeSources;
  const editor = root.RetailBackOfficeEditor;
  const libraryKey = 'coachtools.retailBackOfficeAllstar.library.v1';
  const reviewPageSize = 25;
  const $ = id => document.getElementById('rbo-' + id);
  const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });
  const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  }

  function status(id, message, issues = []) {
    const node = $(id + '-status');
    node.textContent = message;
    node.classList.toggle('rbo-error', issues.length > 0);
    if (issues.length) {
      const list = element('ul');
      for (const issue of issues) list.append(element('li', issue));
      node.append(list);
    }
  }

  if (!core || !sources || !editor) {
    status('run', 'Report components could not load.', ['Reopen this report from All Star Tools.']);
    $('run').disabled = true;
    return;
  }

  const state = {
    config: core.createConfig(),
    library: [],
    workbooks: [],
    stored: Object.create(null),
    busy: false,
    dirty: false,
    prepared: null,
    report: null,
    reviewPage: 0,
    decisions: new Map(),
    edits: new Map()
  };

  function errorDetails(error) {
    return Array.isArray(error?.issues) && error.issues.length
      ? error.issues.map(String)
      : [error?.message || String(error)];
  }

  function persistedConfig(raw) {
    if (!raw || raw.version !== 1 || !Array.isArray(raw.teams) || !Array.isArray(raw.stats)) {
      throw Error('Choose a Retail Back Office report JSON exported from this tool.');
    }
    return core.normalizeConfig(raw);
  }

  function initializeLibrary() {
    try {
      const saved = root.localStorage.getItem(libraryKey);
      if (!saved) return;
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed.reports)) throw Error('Invalid report library.');
      state.library = parsed.reports.map(persistedConfig);
      const selected = state.library.find(report => report.id === parsed.selectedId);
      if (selected) state.config = structuredClone(selected);
    } catch (error) {
      status('library', 'The saved report library could not load.', errorDetails(error));
    }
  }

  function showLibrary() {
    const select = $('library');
    select.replaceChildren();
    const selected = state.library.some(report => report.id === state.config.id);
    const draft = element('option', 'Unsaved report');
    draft.value = '';
    draft.hidden = selected;
    select.append(draft);
    for (const report of state.library) {
      const option = element('option', report.name);
      option.value = report.id;
      select.append(option);
    }
    select.value = selected ? state.config.id : '';
    $('name').value = state.config.name;
  }

  function saveLibrary() {
    if (!state.config.name.trim()) {
      status('library', 'Enter a report name to save it.', ['Report name is required.']);
      $('name').focus();
      return;
    }
    try {
      const report = persistedConfig({ ...state.config, name: state.config.name.trim() });
      const nextLibrary = [...state.library];
      const index = nextLibrary.findIndex(saved => saved.id === report.id);
      if (index < 0) nextLibrary.push(report);
      else nextLibrary[index] = report;
      root.localStorage.setItem(libraryKey, JSON.stringify({ reports: nextLibrary, selectedId: report.id }));
      state.library = nextLibrary;
      state.config = structuredClone(report);
      state.dirty = false;
      showLibrary();
      status('library', 'Saved ' + report.name + '.');
    } catch (error) {
      status('library', 'The report could not be saved on this device.', errorDetails(error));
    }
  }

  function mayReplaceDraft() {
    return !state.dirty || root.confirm('Leave this report and discard its unsaved setup changes?');
  }

  function changeReport(config, message) {
    state.config = structuredClone(config);
    state.dirty = false;
    clearOutcome();
    showLibrary();
    mountEditor();
    updateRunSettings();
    $('setup').open = true;
    status('library', message);
  }

  function fileStem(name) {
    return String(name || 'retail-back-office-allstar')
      .toLowerCase().replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
      .trim().replace(/[\s.]+/g, '-').slice(0, 100) || 'retail-back-office-allstar';
  }

  function downloadConfig() {
    try {
      const report = persistedConfig(state.config);
      const data = new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' });
      const href = URL.createObjectURL(data);
      const link = element('a');
      link.href = href;
      link.download = fileStem(report.name) + '.json';
      document.body.append(link);
      link.click();
      link.remove();
      root.setTimeout(() => URL.revokeObjectURL(href), 1000);
      status('library', 'Report setup exported.');
    } catch (error) {
      status('library', 'Report setup could not be exported.', errorDetails(error));
    }
  }

  async function importConfig(file) {
    if (!file || state.busy || !mayReplaceDraft()) return;
    setBusy(true);
    try {
      const config = persistedConfig(JSON.parse(await file.text()));
      config.id = core.createConfig().id;
      changeReport(config, 'Imported ' + config.name + '. Save it to add it to the report library.');
      state.dirty = true;
    } catch (error) {
      status('library', 'Report setup could not be imported.', errorDetails(error));
    } finally {
      setBusy(false);
    }
  }

  function clearOutcome() {
    if (state.prepared || state.report) status('run', '');
    state.prepared = null;
    state.report = null;
    $('review').hidden = true;
    $('results').hidden = true;
  }

  function activeStats(config) {
    const assigned = new Set(config.teams.flatMap(team => team.statIds));
    return config.stats.filter(stat => assigned.has(stat.id));
  }

  function updateRunSettings() {
    const teams = state.config.teams.length;
    const stats = state.config.stats.length;
    $('setup-summary').textContent = teams + (teams === 1 ? ' team' : ' teams') + ' · ' + stats + (stats === 1 ? ' stat' : ' stats');
    $('run-dates').hidden = !activeStats(state.config).some(stat => stat.dateMode === 'run');
  }

  function mountEditor() {
    editor.mount($('editor'), {
      config: structuredClone(state.config),
      workbooks: state.workbooks,
      stored: state.stored,
      async onLoadStored(dataset) {
        const sheets = await sources.loadStored(dataset, { history: false });
        state.stored[dataset] = sheets;
        return sheets;
      },
      onChange(config) {
        state.config = { ...config, id: state.config.id, name: $('name').value };
        state.dirty = true;
        clearOutcome();
        updateRunSettings();
      }
    });
  }

  function renderFiles() {
    const list = $('file-list');
    list.replaceChildren();
    if (!state.workbooks.length) {
      list.append(element('li', 'Add sample workbooks to pick roster and stat cells during setup.', 'rbo-muted'));
      return;
    }
    for (const book of state.workbooks) {
      const row = element('li', null, 'rbo-file');
      const summary = element('div');
      const count = book.sheets.length;
      summary.append(element('strong', book.name), element('small', count + (count === 1 ? ' worksheet' : ' worksheets'), 'rbo-muted'));
      const remove = element('button', 'Remove');
      remove.type = 'button';
      remove.disabled = state.busy;
      remove.setAttribute('aria-label', 'Remove ' + book.name);
      remove.addEventListener('click', () => {
        state.workbooks = state.workbooks.filter(item => item !== book);
        clearOutcome();
        renderFiles();
        mountEditor();
        $('add-files').focus();
      });
      row.append(summary, remove);
      list.append(row);
    }
  }

  function setBusy(busy) {
    state.busy = busy;
    for (const id of ['new', 'library', 'name', 'import-button', 'export-config', 'save', 'add-files', 'run', 'start', 'end']) {
      $(id).disabled = busy;
    }
    $('editor').inert = busy;
    $('run').setAttribute('aria-busy', String(busy));
    renderFiles();
  }

  function settle() {
    return new Promise(resolve => root.setTimeout(resolve, 0));
  }

  async function addWorkbooks(files) {
    if (!files.length || state.busy) return;
    clearOutcome();
    setBusy(true);
    const errors = [];
    let added = 0;
    try {
      for (const file of files) {
        status('run', 'Reading ' + file.name + '…');
        await settle();
        try {
          const workbook = await sources.parseWorkbook(file);
          const index = state.workbooks.findIndex(book => book.name.toLowerCase() === workbook.name.toLowerCase());
          if (index === -1) state.workbooks.push(workbook);
          else state.workbooks[index] = workbook;
          added += 1;
        } catch (error) {
          state.workbooks = state.workbooks.filter(book => book.name.toLowerCase() !== file.name.toLowerCase());
          errors.push(file.name + ' — ' + (error?.message || String(error)));
        }
      }
      mountEditor();
      status('run', added + (added === 1 ? ' workbook ready.' : ' workbooks ready.'), errors);
    } finally {
      setBusy(false);
    }
  }

  function dateInputValue(date) {
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-');
  }

  function setDefaultDates() {
    const today = new Date();
    $('start').value = dateInputValue(new Date(today.getFullYear(), today.getMonth() - 1, 1));
    $('end').value = dateInputValue(new Date(today.getFullYear(), today.getMonth(), 0));
  }

  function choiceLabel(dataset) {
    const choice = sources.datasetChoices().find(item => (item.id ?? item.type ?? item.value) === dataset);
    return choice?.label || dataset;
  }

  async function runReport() {
    if (state.busy) return;
    clearOutcome();
    let config;
    try {
      config = core.normalizeConfig(state.config);
      const errors = core.validateConfig(config);
      if (errors.length) {
        $('setup').open = true;
        status('run', 'Complete the report setup before running.', errors);
        return;
      }
    } catch (error) {
      status('run', 'The report setup could not be read.', errorDetails(error));
      return;
    }
    const dates = { start: $('start').value, end: $('end').value };
    const stats = activeStats(config);
    if (stats.some(stat => stat.dateMode === 'run') && (!dates.start || !dates.end || dates.start > dates.end)) {
      status('run', 'Enter a valid start and end date.', ['The start date must be on or before the end date.']);
      $('start').focus();
      return;
    }
    setBusy(true);
    try {
      status('run', 'Reading roster and stat mappings…');
      await settle();
      const input = await sources.readConfigForRun(config, state.workbooks, {
        dates,
        statIds: new Set(stats.map(stat => stat.id)),
        onProgress({ dataset, rowsRead }) {
          $('storage-progress').hidden = false;
          const checked = Number.isFinite(rowsRead) && rowsRead > 0
            ? ' · ' + number.format(rowsRead) + ' rows checked' : '';
          status('run', 'Reading saved ' + choiceLabel(dataset) + checked + '…');
        }
      });
      $('storage-progress').hidden = true;
      status('run', 'Matching roster names and calculating stats…');
      await settle();
      const prepared = core.prepareRun(config, { ...input, dates });
      state.prepared = prepared;
      state.runDates = stats.some(stat => stat.dateMode === 'run') ? dates : null;
      state.decisions = new Map();
      state.edits = new Map();
      state.reviewPage = 0;
      if (prepared.reviews.length) {
        initializeReview();
        $('review').hidden = false;
        status('run', 'Review name matches to finish the report.');
        $('review-heading').focus();
      } else {
        completeReport();
      }
    } catch (error) {
      status('run', 'The report could not run.', errorDetails(error));
    } finally {
      $('storage-progress').hidden = true;
      setBusy(false);
    }
  }

  function initializeReview() {
    const counts = new Map();
    const labels = new Map();
    for (const person of state.prepared.people) counts.set(person.name, (counts.get(person.name) || 0) + 1);
    state.labelsById = new Map();
    state.idsByLabel = new Map();
    for (const person of state.prepared.people) {
      const occurrence = (labels.get(person.name) || 0) + 1;
      labels.set(person.name, occurrence);
      const label = counts.get(person.name) === 1 ? person.name : person.name + ' (' + occurrence + ')';
      state.labelsById.set(person.id, label);
      state.idsByLabel.set(label.toLowerCase(), person.id);
    }
    renderReview();
  }

  function showEligibleNames(review) {
    const fragment = document.createDocumentFragment();
    for (const id of review.allowedIds ?? state.labelsById.keys()) {
      const label = state.labelsById.get(id);
      if (!label) continue;
      const option = element('option');
      option.value = label;
      fragment.append(option);
    }
    $('roster-names').replaceChildren(fragment);
  }

  function allowed(review, id) {
    return id && (!review.allowedIds || review.allowedIds.includes(id));
  }

  function pendingChoice(review) {
    const draft = state.edits.get(review.id);
    if (draft != null) {
      const id = state.idsByLabel.get(draft.trim().toLowerCase());
      return allowed(review, id) ? id : null;
    }
    return allowed(review, review.suggestedId) ? review.suggestedId : null;
  }

  function reviewSummary() {
    const reviews = state.prepared.reviews;
    const pending = reviews.length - state.decisions.size;
    $('review-status').textContent = pending + ' unresolved of ' + reviews.length + ' name matches';
    $('finish').disabled = pending > 0;
    $('skip-remaining').disabled = pending === 0;
    $('approve-all').disabled = !reviews.some(review => !state.decisions.has(review.id) && pendingChoice(review));
  }

  function renderReview() {
    const reviews = state.prepared.reviews;
    const offset = state.reviewPage * reviewPageSize;
    const body = $('review-rows');
    body.replaceChildren();
    for (const review of reviews.slice(offset, offset + reviewPageSize)) {
      const row = element('tr');
      const source = element('td', review.sourceName);
      if (review.count > 1) source.append(element('small', review.count + ' rows', 'rbo-muted'));
      const suggestion = review.choices.find(choice => choice.id === review.suggestedId);
      const suggested = element('td', suggestion ? state.labelsById.get(suggestion.id) : '—');
      if (suggestion) suggested.append(element('small', number.format(suggestion.difference) + '% difference', 'rbo-muted'));
      else if (review.choices.length) suggested.append(element('small', review.choices.slice(0, 4).map(choice => choice.name).join(', '), 'rbo-muted'));
      const field = element('td');
      const input = element('input');
      input.type = 'text';
      input.setAttribute('list', 'rbo-roster-names');
      input.setAttribute('aria-label', 'Use roster name for ' + review.name + ' from ' + review.sourceName);
      input.placeholder = 'Type a roster name';
      const decision = state.decisions.get(review.id);
      const shownId = decision === undefined ? review.suggestedId : decision;
      input.value = state.edits.get(review.id) ?? state.labelsById.get(shownId) ?? '';
      field.append(input);
      const actions = element('td');
      const buttons = element('div', null, 'rbo-actions');
      const approve = element('button', decision ? 'Approved' : 'Approve');
      approve.type = 'button';
      approve.disabled = !!decision || !pendingChoice(review);
      const skip = element('button', decision === '' ? 'Skipped' : 'Skip');
      skip.type = 'button';
      skip.disabled = decision === '';
      input.addEventListener('focus', () => showEligibleNames(review));
      input.addEventListener('input', () => {
        state.edits.set(review.id, input.value);
        state.decisions.delete(review.id);
        approve.textContent = 'Approve';
        approve.disabled = !pendingChoice(review);
        input.setAttribute('aria-invalid', String(Boolean(input.value.trim()) && approve.disabled));
        skip.textContent = 'Skip';
        skip.disabled = false;
        reviewSummary();
      });
      approve.addEventListener('click', () => {
        const id = pendingChoice(review);
        if (!id) return;
        state.decisions.set(review.id, id);
        state.edits.set(review.id, state.labelsById.get(id));
        renderReview();
      });
      skip.addEventListener('click', () => {
        state.decisions.set(review.id, '');
        state.edits.set(review.id, '');
        renderReview();
      });
      buttons.append(approve, skip);
      actions.append(buttons);
      row.append(source, element('th', review.name), suggested, field, actions);
      row.querySelector('th').scope = 'row';
      body.append(row);
    }
    const pages = Math.ceil(reviews.length / reviewPageSize);
    $('review-nav').hidden = pages <= 1;
    $('review-page').textContent = (state.reviewPage + 1) + ' of ' + pages;
    $('review-prev').disabled = state.reviewPage === 0;
    $('review-next').disabled = state.reviewPage + 1 >= pages;
    reviewSummary();
  }

  function completeReport() {
    if (!state.prepared) return;
    try {
      const report = core.buildReport(state.prepared, Object.fromEntries(state.decisions));
      state.report = report;
      $('setup').open = false;
      $('review').hidden = true;
      renderResults(report);
      $('results').hidden = false;
      status('run', 'Rankings are ready.');
      $('results-heading').focus();
    } catch (error) {
      status('run', 'Rankings could not be calculated.', errorDetails(error));
    }
  }

  function percentStat(stat) {
    if (stat.format === 'percent') return true;
    if (stat.format === 'number') return false;
    return stat.calculation === 'ratio'
      || (stat.calculation === 'value' && stat.source?.dataset === 'qa'
        && sources.isQaScoreFieldLabel?.(stat.source.fields?.value));
  }

  function displayValue(metric, stat) {
    if (!metric || metric.missing) return '—';
    return percentStat(stat) ? percent.format(metric.value) : number.format(metric.value);
  }

  function displayPoints(value) {
    return (value > 0 ? '+' : '') + number.format(value);
  }

  function winnerCard(team) {
    const card = element('article', null, 'rbo-winner');
    card.append(element('h3', team.name));
    if (!team.winners.length) {
      card.append(element('p', 'No scored representatives', 'rbo-muted'));
      return card;
    }
    const names = team.winners.map(rep => rep.name);
    if (names.length === 1) card.append(element('strong', names[0]));
    else {
      const list = element('ul', null, 'rbo-winner-names');
      list.append(...names.map(name => element('li', name)));
      card.append(list);
    }
    card.append(element('p', (names.length > 1 ? 'Tie · ' : '') + number.format(team.winners[0].total) + ' points'));
    return card;
  }

  function teamRanking(team) {
    const section = element('section', null, 'rbo-ranking');
    section.append(element('h3', team.name + ' rankings'));
    const wrap = element('div', null, 'rbo-table-wrap');
    wrap.tabIndex = 0;
    const table = element('table', null, 'rbo-table');
    table.setAttribute('aria-label', team.name + ' rankings');
    const header = element('tr');
    for (const label of ['Place', 'Representative', 'Total points', ...team.stats.map(stat => stat.name)]) {
      const cell = element('th', label);
      cell.scope = 'col';
      header.append(cell);
    }
    const head = element('thead');
    head.append(header);
    table.append(head);
    const body = element('tbody');
    for (const rep of team.rows) {
      const row = element('tr', null, rep.winner ? 'rbo-winner-row' : '');
      const name = element('th', rep.name);
      name.scope = 'row';
      row.append(element('td', rep.rank == null ? 'Unranked' : rep.rank, 'rbo-number'),
        name, element('td', number.format(rep.total), 'rbo-number'));
      for (const stat of team.stats) {
        const metric = rep.metrics[stat.id];
        const cell = element('td', displayValue(metric, stat), 'rbo-number');
        if (metric) {
          const parts = [];
          if (metric.missing) parts.push('Missing');
          if (metric.rank != null) parts.push('Rank ' + metric.rank);
          parts.push(displayPoints(metric.points) + ' pts');
          cell.append(element('small', parts.join(' · '), 'rbo-muted'));
        }
        row.append(cell);
      }
      body.append(row);
    }
    table.append(body);
    wrap.append(table);
    section.append(wrap);
    return section;
  }

  function diagnosticText(value) {
    return typeof value === 'string' ? value : value.message || String(value);
  }

  function renderResults(report) {
    const rosterCount = report.teams.reduce((sum, team) => sum + team.rows.length, 0);
    $('result-summary').textContent = state.config.name + ' · ' + rosterCount + ' roster entries across ' + report.teams.length + (report.teams.length === 1 ? ' team' : ' teams');
    $('winners').replaceChildren(...report.teams.map(winnerCard));
    $('rankings').replaceChildren(...report.teams.map(teamRanking));
    $('diagnostics').hidden = !report.diagnostics?.length;
    $('diagnostics').open = false;
    $('issues').replaceChildren(...(report.diagnostics ?? []).map(issue => element('li', diagnosticText(issue))));
  }

  function exportResults() {
    const report = state.report;
    const xlsx = root.XLSX;
    if (!report) return;
    try {
      if (!xlsx) throw Error('The Excel reader could not load.');
      const winners = [['Team', 'Winner', 'Total points', 'Tie']];
      const rankings = [['Team', 'Place', 'Representative', 'Total points', 'Winner', 'Stats with a value']];
      const detail = [['Team', 'Representative', 'Stat', 'Value', 'Stat rank', 'Points applied', 'Missing']];
      const percentRows = [];
      for (const team of report.teams) {
        for (const rep of team.winners) winners.push([team.name, rep.name, rep.total, team.winners.length > 1 ? 'Yes' : 'No']);
        for (const rep of team.rows) {
          rankings.push([team.name, rep.rank, rep.name, rep.total, rep.winner ? 'Yes' : 'No', rep.observed]);
          for (const stat of team.stats) {
            const metric = rep.metrics[stat.id];
            if (!metric) continue;
            if (!metric.missing && percentStat(stat)) percentRows.push(detail.length + 1);
            detail.push([team.name, rep.name, stat.name, metric.value, metric.rank, metric.points, metric.missing ? 'Yes' : 'No']);
          }
        }
      }
      const context = [['Report', state.config.name]];
      if (state.runDates) context.push(['Run start date', state.runDates.start], ['Run end date', state.runDates.end]);
      for (const issue of report.diagnostics || []) context.push(['Run note', diagnosticText(issue)]);
      const book = xlsx.utils.book_new();
      for (const [title, rows] of Object.entries({ Winners: winners, Rankings: rankings, 'Stat Detail': detail, 'Run Details': context })) {
        const sheet = xlsx.utils.aoa_to_sheet(rows);
        sheet['!cols'] = rows[0].map(() => ({ wch: 23 }));
        if (title === 'Stat Detail') {
          for (const row of percentRows) {
            const cell = sheet['D' + row];
            if (cell) cell.z = '0.00%';
          }
        }
        xlsx.utils.book_append_sheet(book, sheet, title);
      }
      xlsx.writeFile(book, fileStem(state.config.name) + '.xlsx');
    } catch (error) {
      status('run', 'Rankings could not be exported.', errorDetails(error));
    }
  }

  $('name').addEventListener('input', () => {
    state.config.name = $('name').value;
    state.dirty = true;
    clearOutcome();
  });
  $('save').addEventListener('click', saveLibrary);
  $('new').addEventListener('click', () => {
    if (!mayReplaceDraft()) return;
    changeReport(core.createConfig(), 'New report setup.');
    $('name').focus();
  });
  $('library').addEventListener('change', () => {
    const config = state.library.find(report => report.id === $('library').value);
    if (config && mayReplaceDraft()) {
      changeReport(config, 'Loaded ' + config.name + '.');
      try {
        root.localStorage.setItem(libraryKey, JSON.stringify({ reports: state.library, selectedId: config.id }));
      } catch (error) {
        status('library', 'Loaded the report for this session.', errorDetails(error));
      }
    } else {
      showLibrary();
    }
  });
  $('import-button').addEventListener('click', () => $('import').click());
  $('import').addEventListener('change', () => {
    const file = $('import').files[0];
    $('import').value = '';
    void importConfig(file);
  });
  $('export-config').addEventListener('click', downloadConfig);
  $('add-files').addEventListener('click', () => $('files').click());
  $('files').addEventListener('change', () => {
    const files = [...$('files').files];
    $('files').value = '';
    void addWorkbooks(files);
  });
  $('start').addEventListener('change', clearOutcome);
  $('end').addEventListener('change', clearOutcome);
  $('run').addEventListener('click', () => void runReport());
  $('approve-all').addEventListener('click', () => {
    for (const review of state.prepared.reviews) {
      if (state.decisions.has(review.id)) continue;
      const id = pendingChoice(review);
      if (id) state.decisions.set(review.id, id);
    }
    renderReview();
  });
  $('skip-remaining').addEventListener('click', () => {
    for (const review of state.prepared.reviews) {
      if (state.decisions.has(review.id)) continue;
      state.edits.set(review.id, '');
      state.decisions.set(review.id, '');
    }
    renderReview();
  });
  $('review-prev').addEventListener('click', () => { state.reviewPage -= 1; renderReview(); });
  $('review-next').addEventListener('click', () => { state.reviewPage += 1; renderReview(); });
  $('finish').addEventListener('click', completeReport);
  $('export-results').addEventListener('click', exportResults);

  initializeLibrary();
  showLibrary();
  setDefaultDates();
  mountEditor();
  updateRunSettings();
  renderFiles();
})(globalThis);
