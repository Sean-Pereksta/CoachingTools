(function attachRetailBackOfficeReport(root) {
  'use strict';

  // Research mounts the same report in its workspace. The standalone tool
  // continues to own its document and use the normal CoachTools sources.
  root.RetailBackOfficeReport = { mount };
  if (document.getElementById('rbo-home')) mount(document);

  function mount(container, options = {}) {
  const core = root.RetailBackOfficeCore;
  const sources = options.sources || root.RetailBackOfficeSources;
  const editor = root.RetailBackOfficeEditor;
  const ruleLibrary = root.RetailBackOfficeRuleLibrary;
  const reviewPageSize = 25;
  const $ = id => container.getElementById('rbo-' + id);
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

  if (!core || !sources || !editor || !ruleLibrary) {
    status('home', 'Report components could not load.', ['Reopen this report from All Star Tools.']);
    $('open-build').disabled = true;
    $('open-run').disabled = true;
    return;
  }

  const library = ruleLibrary.createLibrary();
  const state = {
    view: 'home',
    config: newRuleSet(),
    library: [],
    runId: '',
    runConfig: null,
    samples: [],
    workbooks: [],
    stored: Object.create(null),
    busy: false,
    dirty: false,
    prepared: null,
    corrections: new Map(),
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

  function newRuleSet() {
    return { ...core.createConfig(), name: '' };
  }

  function initializeLibrary() {
    try {
      const { reports, selectedId } = library.read();
      state.library = reports;
      const selected = reports.find(report => report.id === selectedId) ?? reports[0];
      const runnable = selected && !core.validateConfig(selected).length
        ? selected : reports.find(report => !core.validateConfig(report).length);
      if (selected) state.config = structuredClone(selected);
      state.runId = (runnable ?? selected)?.id ?? '';
    } catch (error) {
      const message = 'The saved rule sets could not load.';
      status('home', message, errorDetails(error));
      status('library', message, errorDetails(error));
    }
  }

  function fillRuleSets(id, placeholder, selectedId, entries) {
    const select = $(id);
    const items = $(id + '-items');
    const restoreFocus = items.contains(container.activeElement);
    const option = element('option', placeholder);
    option.value = '';
    option.disabled = true;
    select.replaceChildren(option);
    items.replaceChildren();
    $(id + '-count').textContent = entries.length + ' saved';
    if (!entries.length) {
      items.append(element('span', 'Saved rule sets will appear here on this device.', 'rbo-muted'));
    }
    for (const { report, draft, teams, rules } of entries) {
      const suffix = id === 'run-library' && draft ? ' (needs setup)' : '';
      const entry = element('option', report.name + suffix);
      entry.value = report.id;
      select.append(entry);

      const card = $('library-item').content.firstElementChild.cloneNode(true);
      card.setAttribute('aria-pressed', String(report.id === selectedId));
      card.querySelector('strong').textContent = report.name;
      card.querySelector('.rbo-team-count').textContent = teams + (teams === 1 ? ' team' : ' teams');
      card.querySelector('.rbo-rule-count').textContent = rules + (rules === 1 ? ' assigned rule' : ' assigned rules');
      const badge = card.querySelector('.rbo-badge');
      badge.textContent = draft ? 'Draft' : 'Ready';
      badge.classList.add(draft ? 'rbo-needed' : 'rbo-ready');
      card.addEventListener('click', () => {
        if (select.disabled || select.value === report.id) return;
        select.value = report.id;
        select.dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
      });
      items.append(card);
    }
    select.value = selectedId;
    const current = items.querySelector('[aria-pressed="true"]');
    if (restoreFocus) (current || select).focus();
  }

  function showLibrary() {
    const saved = state.library.some(report => report.id === state.config.id);
    if (!state.library.some(report => report.id === state.runId)) state.runId = '';
    const entries = state.library.map(report => ({
      report, draft: !!core.validateConfig(report).length,
      teams: report.teams.length, rules: activeStats(report).length
    }));
    fillRuleSets('library', entries.length ? 'New rule set' : 'No saved rule sets', saved ? state.config.id : '', entries);
    fillRuleSets('run-library', entries.length ? 'Choose a saved rule set' : 'No saved rule sets', state.runId, entries);
    $('name').value = state.config.name;
    refreshView();
    revealSelectedCard();
  }

  function revealSelectedCard() {
    if (state.view === 'home') return;
    const items = $(state.view === 'build' ? 'library-items' : 'run-library-items');
    const card = items.querySelector('[aria-pressed="true"]');
    if (!card) return;
    // Keep dropdown selections visible without scrolling the editor or report.
    if (card.offsetTop < items.scrollTop || card.offsetTop + card.offsetHeight > items.scrollTop + items.clientHeight) {
      items.scrollTop = card.offsetTop - 5;
    }
  }

  function saveLibrary() {
    if (!state.config.name.trim()) {
      status('library', 'Enter a name before saving this rule set.');
      $('name').focus();
      return;
    }
    try {
      const { reports, selectedId } = library.save(state.config);
      const report = reports.find(saved => saved.id === selectedId);
      state.library = reports;
      state.config = structuredClone(report);
      state.dirty = false;
      state.runId = report.id;
      clearOutcome();
      showLibrary();
      const issues = core.validateConfig(report);
      status('library', 'Saved ' + report.name + (issues.length ? ' as a draft. Finish setup before running.' : '. Ready to run.'));
      showBuildIssues(issues);
      return true;
    } catch (error) {
      status('library', 'The rule set could not be saved on this device.', errorDetails(error));
    }
  }

  function mayReplaceDraft() {
    return !state.dirty || root.confirm('Discard the unsaved changes to this rule set?');
  }

  function showBuildIssues(issues = []) {
    $('build-issues').replaceChildren(...issues.map(issue => element('li', issue)));
    $('build-issues').hidden = !issues.length;
  }

  function markDirty() {
    if (state.dirty) return;
    state.dirty = true;
    showBuildIssues();
    status('library', 'Unsaved changes.');
  }

  function changeReport(config, message, dirty = false) {
    state.config = structuredClone(config);
    state.dirty = dirty;
    showLibrary();
    mountEditor();
    showBuildIssues();
    status('library', message);
  }

  function loadForEditing(id) {
    if (id === state.config.id) return true;
    if (!mayReplaceDraft()) {
      $('library').value = state.library.some(report => report.id === state.config.id) ? state.config.id : '';
      return false;
    }
    try {
      const saved = library.select(id);
      state.library = saved.reports;
      const report = saved.reports.find(item => item.id === id);
      changeReport(report, 'Opened ' + report.name + '.');
      return true;
    } catch (error) {
      showLibrary();
      status(state.view === 'run' ? 'run-selection' : 'library', 'The saved rule set could not be opened.', errorDetails(error));
      return false;
    }
  }

  function fileStem(name) {
    return String(name || 'retail-back-office-allstar')
      .toLowerCase().replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
      .trim().replace(/[\s.]+/g, '-').slice(0, 100) || 'retail-back-office-allstar';
  }

  function downloadConfig() {
    try {
      const report = ruleLibrary.normalizeReport(state.config);
      const data = new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' });
      const href = URL.createObjectURL(data);
      const link = element('a');
      link.href = href;
      link.download = fileStem(report.name) + '.json';
      document.body.append(link);
      link.click();
      link.remove();
      root.setTimeout(() => URL.revokeObjectURL(href), 1000);
      status('library', 'Rule set exported.');
    } catch (error) {
      status('library', 'The rule set could not be exported.', errorDetails(error));
    }
  }

  async function importConfig(file) {
    if (!file || state.busy || !mayReplaceDraft()) return;
    setBusy(true);
    try {
      const config = ruleLibrary.normalizeReport(JSON.parse(await file.text()));
      config.id = core.createConfig().id;
      changeReport(config, 'Imported ' + config.name + '. Save it to add it to the library.', true);
    } catch (error) {
      status('library', 'The rule set could not be imported.', errorDetails(error));
    } finally {
      setBusy(false);
    }
  }

  function clearOutcome() {
    status('run', '');
    state.prepared = null;
    state.corrections.clear();
    state.report = null;
    state.runConfig = null;
    $('review').hidden = true;
    $('results').hidden = true;
  }

  function activeStats(config) {
    const assigned = new Set(config.teams.flatMap(team => team.statIds));
    return config.stats.filter(stat => assigned.has(stat.id));
  }

  function selectedRuleSet() {
    return state.library.find(report => report.id === state.runId);
  }

  function workbookNeeds(config) {
    const routes = new Map();
    function add(source, name) {
      if (source.kind !== 'workbook') return;
      const key = JSON.stringify([source.workbookContains.toLowerCase(), source.sheetName.toLowerCase(), source.sheetMode]);
      if (!routes.has(key)) routes.set(key, { source, names: [] });
      routes.get(key).names.push(name);
    }
    for (const team of config.teams) add(team.source, team.name + ' roster');
    if (config.authority) add(config.authority, 'Preferred roster names');
    for (const stat of activeStats(config)) add(stat.source, stat.name);
    return Array.from(routes.values(), ({ source, names }) => {
      try {
        const { workbookName, name } = sources.resolveSheet(state.workbooks, source);
        return { names, detail: workbookName + ' / ' + name, ready: true };
      } catch (error) {
        const sheet = source.sheetMode === 'contains' ? 'Worksheet contains “' : 'Worksheet “';
        return { names, detail: sheet + source.sheetName + '”. ' + error.message, ready: false };
      }
    });
  }

  function refreshView() {
    const build = state.view === 'build';
    const run = state.view === 'run';
    const selected = selectedRuleSet();
    const issues = selected ? core.validateConfig(selected) : [];
    const ready = !!selected && !issues.length;
    $('home').hidden = build || run;
    $('workspace-nav').hidden = !build && !run;
    $('build-panel').hidden = $('setup').hidden = !build;
    $('run-picker').hidden = !run;
    $('run-panel').hidden = !run || !ready;
    $('files-panel').hidden = !build && (!run || !ready);
    $('review').hidden = !run || !state.prepared?.reviews.length || !!state.report;
    $('results').hidden = !run || !state.report;
    for (const view of ['build', 'run']) {
      const button = $('nav-' + view);
      if (state.view === view) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    $('edit-selected').hidden = !selected;
    $('run-library').disabled = state.busy || !state.library.length;
    const editingSaved = state.library.some(report => report.id === state.config.id);
    $('delete').disabled = state.busy || !editingSaved;
    $('duplicate').disabled = state.busy || !editingSaved;
    if (run) {
      if (!selected) {
        status('run-selection', state.library.length ? 'Choose a rule set to see what you need.' : 'Open Build Rules to create your first rule set.');
      } else if (issues.length) {
        status('run-selection', 'Edit this rule set to finish setup before running.', issues);
      } else {
        const teams = selected.teams.length;
        const rules = activeStats(selected).length;
        status('run-selection', teams + (teams === 1 ? ' team' : ' teams') + ' · ' + rules + (rules === 1 ? ' scoring rule' : ' scoring rules'));
      }
    }
    const needs = run && ready ? workbookNeeds(selected) : [];
    $('workbook-needs').hidden = !needs.length;
    $('workbook-needs').replaceChildren(...needs.map(({ names, detail, ready }) => {
      const row = element('li');
      const label = element('div');
      label.append(element('strong', names.join(', ')), element('small', detail));
      row.append(label, element('span', ready ? 'Ready' : 'Needs workbook', ready ? 'rbo-ready' : 'rbo-needed'));
      return row;
    }));
    $('files-heading').textContent = build ? 'Sample workbooks' : 'Workbooks for this run';
    $('files-description').textContent = build ? 'Optional. Add a sample to pick cells and worksheet names while building.'
      : needs.length ? 'Add this period’s roster and report files. Each matching worksheet shows as ready.'
        : 'This rule set uses saved CoachTools data.';
    $('run-dates').hidden = !ready || !activeStats(selected).some(stat => stat.dateMode === 'run');
    $('run').disabled = state.busy || !ready || needs.some(need => !need.ready);
  }

  function setView(view) {
    if (state.busy) return;
    if (state.view !== view) status('files', '');
    state.view = view;
    refreshView();
    revealSelectedCard();
    renderFiles();
    $(view === 'run' ? 'run-picker-heading' : view + '-heading').focus();
  }

  function mountEditor() {
    editor.mount($('editor'), {
      sources,
      config: structuredClone(state.config),
      workbooks: state.samples,
      stored: state.stored,
      onSave() {
        if (saveLibrary()) $('library-status').focus();
      },
      async onLoadStored(dataset) {
        const sheets = await sources.loadStored(dataset, { history: false });
        state.stored[dataset] = sheets;
        return sheets;
      },
      onChange(config) {
        state.config = { ...config, id: state.config.id, name: $('name').value };
        markDirty();
      }
    });
  }

  function renderFiles() {
    const list = $('file-list');
    const build = state.view === 'build';
    const collection = build ? 'samples' : 'workbooks';
    list.replaceChildren();
    if (!state[collection].length) {
      if (build) list.append(element('li', 'No sample workbooks added.', 'rbo-muted'));
      return;
    }
    for (const book of state[collection]) {
      const row = element('li', null, 'rbo-file');
      const summary = element('div');
      const count = book.sheets.length;
      summary.append(element('strong', book.name), element('small', count + (count === 1 ? ' worksheet' : ' worksheets'), 'rbo-muted'));
      const remove = element('button', 'Remove');
      remove.type = 'button';
      remove.disabled = state.busy;
      remove.setAttribute('aria-label', 'Remove ' + book.name);
      remove.addEventListener('click', () => {
        state[collection] = state[collection].filter(item => item !== book);
        if (build) mountEditor();
        else clearOutcome();
        status('files', '');
        renderFiles();
        refreshView();
        $('add-files').focus();
      });
      row.append(summary, remove);
      list.append(row);
    }
  }

  function setBusy(busy) {
    state.busy = busy;
    for (const id of ['new', 'library', 'name', 'import-button', 'export-config', 'save', 'add-files', 'start', 'end',
      'open-home', 'nav-build', 'nav-run', 'edit-selected']) {
      $(id).disabled = busy;
    }
    $('library-items').inert = $('run-library-items').inert = busy;
    $('editor').inert = busy;
    $('run').setAttribute('aria-busy', String(busy));
    refreshView();
    renderFiles();
  }

  function settle() {
    return new Promise(resolve => root.setTimeout(resolve, 0));
  }

  async function addWorkbooks(files) {
    if (!files.length || state.busy) return;
    const build = state.view === 'build';
    const collection = build ? 'samples' : 'workbooks';
    if (!build) clearOutcome();
    setBusy(true);
    const errors = [];
    let added = 0;
    try {
      for (const file of files) {
        status('files', 'Reading ' + file.name + '…');
        await settle();
        try {
          const workbook = await sources.parseWorkbook(file);
          const index = state[collection].findIndex(book => book.name.toLowerCase() === workbook.name.toLowerCase());
          if (index === -1) state[collection].push(workbook);
          else state[collection][index] = workbook;
          added += 1;
        } catch (error) {
          state[collection] = state[collection].filter(book => book.name.toLowerCase() !== file.name.toLowerCase());
          errors.push(file.name + ' — ' + (error?.message || String(error)));
        }
      }
      if (build) mountEditor();
      status('files', added + (added === 1 ? ' workbook added.' : ' workbooks added.'), errors);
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
    const config = selectedRuleSet();
    if (state.view !== 'run' || $('run').disabled || !config) return;
    clearOutcome();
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
      state.runConfig = config;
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

  function lookupScore(team, rep, stat, trigger) {
    const dialog = element('dialog', null, 'rbo-picker');
    dialog.setAttribute('aria-label', 'Find a score for ' + rep.name);
    dialog.style.cssText = 'width:min(540px,92vw);height:auto;max-height:85vh;padding:20px;overflow:auto';
    const key = core.scoreCellKey(team.id, rep.id, stat.id);
    const scores = state.prepared.scoreSources.get(stat.id);
    const source = stat.source;
    const dataset = source.kind === 'stored' ? choiceLabel(source.dataset) : source.workbookContains || 'Uploaded workbooks';
    const search = element('input');
    search.type = 'search';
    search.placeholder = 'Search by first or last name';
    search.setAttribute('aria-label', 'Search source names');
    const list = element('div');
    list.style.cssText = 'display:grid;gap:6px;max-height:42vh;overflow:auto';
    const note = element('p', '', 'rbo-muted');
    note.setAttribute('role', 'status');
    function action(label, handler) {
      const button = element('button', label, 'rbo-secondary');
      button.type = 'button';
      button.addEventListener('click', handler);
      return button;
    }
    function apply(selected) {
      const next = new Map(state.corrections);
      if (selected == null) next.delete(key);
      else next.set(key, selected);
      try {
        const report = core.buildReport(state.prepared, Object.fromEntries(state.decisions), next);
        state.corrections = next;
        state.report = report;
        dialog.close();
        renderResults(report);
        status('run', 'Rankings updated for ' + team.name + '.');
        const target = Array.from($('rankings').querySelectorAll('[data-score-cell]'))
          .find(button => button.dataset.scoreCell === key);
        target?.focus();
      } catch (error) {
        note.textContent = error.message;
      }
    }
    function filter() {
      const terms = search.value.toLowerCase().split(/[\s,]+/).filter(Boolean);
      const options = [];
      let count = 0;
      for (const [id, item] of scores) {
        const name = item.name.toLowerCase();
        if (!terms.every(term => name.includes(term))) continue;
        count++;
        if (options.length < 50) options.push(action(item.name + ' · ' + displayValue(item, stat)
          + ' · ' + item.count + (item.count === 1 ? ' row' : ' rows'), () => apply(id)));
      }
      note.textContent = !scores.size ? 'No usable scores for this rule and date range.'
        : !count ? 'No matching names.' : count > 50 ? 'Showing 50 of ' + count + '. Type more to narrow the list.'
        : 'Select a score to apply it to this cell for this run only.';
      list.replaceChildren(...options);
      list.scrollTop = 0;
    }
    const label = element('label', 'Source name', 'rbo-field');
    label.append(search);
    dialog.append(element('h3', rep.name + ' · ' + stat.name),
      element('p', [team.name, dataset, source.sheetName].filter(Boolean).join(' · '), 'rbo-muted'),
      label, note, list);
    if (state.corrections.has(key)) dialog.append(action('Undo match', () => apply(null)));
    dialog.append(action('Cancel', () => dialog.close()));
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (trigger.isConnected) trigger.focus();
    });
    search.addEventListener('input', filter);
    $('results').append(dialog);
    filter();
    dialog.showModal();
    search.focus();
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
          if (metric.missing || metric.sourceName) {
            const find = element('button', metric.missing ? 'Missing · Find score' : 'Matched · ' + metric.sourceName, 'rbo-secondary');
            find.type = 'button';
            find.dataset.scoreCell = core.scoreCellKey(team.id, rep.id, stat.id);
            find.setAttribute('aria-label', find.textContent + ' for ' + rep.name + ' · ' + stat.name);
            find.addEventListener('click', () => lookupScore(team, rep, stat, find));
            if (metric.missing) cell.textContent = '';
            else cell.append(element('br'));
            cell.append(find);
          }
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
    $('result-summary').textContent = state.runConfig.name + ' · ' + rosterCount + ' roster entries across ' + report.teams.length + (report.teams.length === 1 ? ' team' : ' teams');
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
      const detail = [['Team', 'Representative', 'Stat', 'Value', 'Stat rank', 'Points applied', 'Missing', 'Manual source name']];
      const percentRows = [];
      for (const team of report.teams) {
        for (const rep of team.winners) winners.push([team.name, rep.name, rep.total, team.winners.length > 1 ? 'Yes' : 'No']);
        for (const rep of team.rows) {
          rankings.push([team.name, rep.rank, rep.name, rep.total, rep.winner ? 'Yes' : 'No', rep.observed]);
          for (const stat of team.stats) {
            const metric = rep.metrics[stat.id];
            if (!metric) continue;
            if (!metric.missing && percentStat(stat)) percentRows.push(detail.length + 1);
            detail.push([team.name, rep.name, stat.name, metric.value, metric.rank, metric.points, metric.missing ? 'Yes' : 'No', metric.sourceName || '']);
          }
        }
      }
      const context = [['Report', state.runConfig.name]];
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
      xlsx.writeFile(book, fileStem(state.runConfig.name) + '.xlsx');
    } catch (error) {
      status('run', 'Rankings could not be exported.', errorDetails(error));
    }
  }

  $('open-build').addEventListener('click', () => setView('build'));
  $('open-run').addEventListener('click', () => setView('run'));
  $('open-home').addEventListener('click', () => setView('home'));
  $('nav-build').addEventListener('click', () => setView('build'));
  $('nav-run').addEventListener('click', () => setView('run'));
  $('edit-selected').addEventListener('click', () => {
    if (state.runId && loadForEditing(state.runId)) setView('build');
  });
  $('name').addEventListener('input', () => {
    state.config.name = $('name').value;
    markDirty();
  });
  $('save').addEventListener('click', saveLibrary);
  $('new').addEventListener('click', () => {
    if (!mayReplaceDraft()) return;
    changeReport(newRuleSet(), '');
    $('name').focus();
  });
  $('duplicate').addEventListener('click', () => {
    const saved = state.library.find(report => report.id === state.config.id);
    if (!saved) return;
    const config = structuredClone(state.config);
    config.id = newRuleSet().id;
    config.name = (config.name.trim() || saved.name).slice(0, 113) + ' (copy)';
    changeReport(config, 'Save this copy to add it as a separate rule set.', true);
    $('name').focus();
  });
  $('delete').addEventListener('click', () => {
    const saved = state.library.find(report => report.id === state.config.id);
    if (!saved || !root.confirm('Delete “' + saved.name + '” from this device’s rule-set library?')) return;
    try {
      state.library = library.remove(saved.id).reports;
      if (state.runId === saved.id) clearOutcome();
      changeReport(newRuleSet(), 'Deleted ' + saved.name + '.');
      $('name').focus();
    } catch (error) {
      status('library', 'The rule set could not be deleted.', errorDetails(error));
    }
  });
  $('library').addEventListener('change', () => {
    if ($('library').value) loadForEditing($('library').value);
  });
  $('run-library').addEventListener('change', () => {
    const id = $('run-library').value;
    if (!id || id === state.runId) return;
    try {
      state.library = library.select(id).reports;
      state.runId = id;
      clearOutcome();
      showLibrary();
    } catch (error) {
      $('run-library').value = state.runId;
      status('run-selection', 'The saved rule set could not be selected.', errorDetails(error));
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
  if (options.onChart) {
    const chart = element('button', 'Chart these results', 'rbo-primary');
    chart.type = 'button';
    chart.id = 'rbo-chart-results';
    chart.addEventListener('click', () => {
      if (state.report) options.onChart(state.report, state.runConfig, percentStat);
    });
    $('export-results').before(chart);
  }
  return {
    editReport(config, message) {
      if (state.busy || !mayReplaceDraft()) return false;
      changeReport(core.normalizeConfig(config), message, true);
      setView('build');
      return true;
    }
  };
  }
})(globalThis);
