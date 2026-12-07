(function installKpiMatchColumns(root) {
  'use strict';

  const departments = ['retail', 'referral'];
  const sourceLabels = { retail: 'Retail', referral: 'Referral', both: 'By roster' };
  const eligibilityLabels = {
    all: 'All matched reps',
    retail: 'Retail roster only',
    referral: 'Referral roster only',
    both: 'Reps on both rosters'
  };
  const ratioKey = 'ratio';
  const rawKey = 'raw';
  const aggregationLabels = { auto: 'Automatic', sum: 'Sum', average: 'Average', latest: 'Latest' };

  function departmentsFor(source) {
    return departments.includes(source) ? [source] : departments;
  }

  function init({ onChange = () => {} } = {}) {
    const el = id => root.document.getElementById(id);
    const create = (tag, text) => {
      const node = root.document.createElement(tag);
      if (text != null) node.textContent = text;
      return node;
    };
    const controls = {
      source: el('column-source'),
      metric: el('column-kpi'),
      field: el('column-field'),
      aggregation: el('column-aggregation'),
      numerator: el('column-numerator'),
      denominator: el('column-denominator'),
      eligibility: el('column-eligibility'),
      label: el('column-label')
    };
    const saved = [];
    const defaults = root.CoachToolsKpis?.KPI_DEFS || {};
    let views = {};
    let editKey = '';
    let counter = 0;
    let requestedSources = '';

    function createKey() {
      counter++;
      return 'column-' + counter;
    }

    for (const metric of defaults.retail || []) {
      saved.push({ key: createKey(), source: 'retail', eligibility: 'all', metricKey: metric.key, namedHeader: '' });
    }

    function catalog(source, property) {
      if (property === 'metrics') return views[source]?.metrics || defaults[source] || [];
      return views[source]?.[property] || [];
    }

    function sharedOptions(source, property) {
      const [first, second] = departmentsFor(source);
      const primary = catalog(first, property);
      if (!second) return primary;
      const otherKeys = new Set(catalog(second, property).map(item => item.key));
      return primary.filter(item => otherKeys.has(item.key));
    }

    function rawOptions(source) {
      const fields = new Map();
      for (const department of departmentsFor(source)) {
        for (const field of catalog(department, 'rawFields')) {
          const existing = fields.get(field.key);
          if (!existing) fields.set(field.key, field);
          else if (existing.type !== field.type) fields.set(field.key, { ...existing, type: 'text', mixed: true });
        }
      }
      return Array.from(fields.values()).sort((left, right) => left.label.localeCompare(right.label));
    }

    function rawFieldForDraft(source, field) {
      const current = rawOptions(source).find(item => item.key === field);
      if (current) return current;
      const original = saved.find(column => column.key === editKey && column.source === source &&
        column.metricKey === rawKey && column.field === field);
      return original && { key: field, label: original.fieldLabel, type: original.format };
    }

    function metricName(column) {
      if (column.metricKey === rawKey) return column.fieldLabel || column.field;
      if (column.metricKey !== ratioKey) {
        return sharedOptions(column.source, 'metrics').find(item => item.key === column.metricKey)?.label || column.metricKey;
      }
      const fields = new Map(sharedOptions(column.source, 'ratioFields').map(item => [item.key, item.label]));
      return (fields.get(column.numerator) || column.numeratorLabel) + ' ÷ ' +
        (fields.get(column.denominator) || column.denominatorLabel);
    }

    function displayLabel(column) {
      return column.namedHeader || metricName(column) + ' (' + sourceLabels[column.source] + ')';
    }

    function columns() {
      return saved.map(({ key, source, eligibility, metricKey, numerator, denominator, ...labels }) => ({
        key, label: displayLabel({ source, metricKey, numerator, denominator, ...labels }),
        source, eligibility, metricKey, numerator, denominator,
        ...(metricKey === rawKey ? { field: labels.field, format: labels.format, aggregation: labels.aggregation } : {})
      }));
    }

    function sources() {
      const needed = new Set();
      for (const { source, eligibility } of saved) {
        for (const department of departmentsFor(source)) needed.add(department);
        if (eligibility !== 'all') {
          for (const department of departmentsFor(eligibility)) needed.add(department);
        }
      }
      if (controls.metric.value === ratioKey || controls.metric.value === rawKey) {
        for (const department of departmentsFor(controls.source.value)) needed.add(department);
      }
      return departments.filter(department => needed.has(department));
    }

    function notify(columnsChanged = false) {
      const next = sources().join(',');
      const sourcesChanged = next !== requestedSources;
      requestedSources = next;
      if (columnsChanged || sourcesChanged) onChange();
    }

    function fill(select, choices, preferred) {
      const current = select.value;
      const options = choices.map(({ key, label }) => {
        const option = create('option', label);
        option.value = key;
        return option;
      });
      select.replaceChildren(...options);
      const next = preferred ?? current;
      if (choices.some(choice => choice.key === next)) select.value = next;
    }

    function currentDraft() {
      return {
        source: controls.source.value,
        eligibility: controls.eligibility.value,
        metricKey: controls.metric.value,
        field: controls.field.value,
        aggregation: controls.aggregation.value,
        numerator: controls.numerator.value,
        denominator: controls.denominator.value,
        namedHeader: controls.label.value.trim()
      };
    }

    function refreshAggregation(preferred) {
      const field = rawFieldForDraft(controls.source.value, controls.field.value);
      const choices = [{ key: 'auto', label: 'Automatic' }];
      if (field?.type === 'number' || field?.type === 'percent') {
        choices.push({ key: 'sum', label: 'Sum' }, { key: 'average', label: 'Average' });
      }
      choices.push({ key: 'latest', label: 'Latest' });
      fill(controls.aggregation, choices, preferred);
      const hint = el('column-aggregation-help');
      hint.textContent = field?.mixed ? 'Automatic uses the field type in each report.'
        : field?.type === 'number' ? 'Automatic totals this column.'
        : field?.type === 'percent' ? 'Automatic averages this column.'
        : field ? 'Automatic uses the most recent value.'
        : 'Automatic totals numbers, averages percentages, and uses the most recent text.';
    }

    function refreshForm(preferred = {}) {
      const source = controls.source.value;
      const metrics = sharedOptions(source, 'metrics').map(metric => metric.key === 'consumerRate'
        ? { ...metric, label: 'Cash Appointment Rate (Consumer)' } : metric);
      metrics.unshift({ key: rawKey, label: 'Source column' });
      metrics.push({ key: ratioKey, label: 'Custom ratio' });
      fill(controls.metric, metrics, preferred.metricKey);
      const help = el('column-source-help');
      help.textContent = source === 'separate' ? 'Adds a Retail column and a Referral column.'
        : source === 'both' ? 'Uses the KPI source from the most recent roster assignment for each rep.' : '';
      help.hidden = !help.textContent;

      const raw = controls.metric.value === rawKey;
      el('column-raw-fields').hidden = !raw;
      if (raw) {
        const options = [{ key: '', label: 'Choose a source column' }, ...rawOptions(source)];
        const selected = preferred.field ?? controls.field.value;
        if (selected && !options.some(item => item.key === selected)) {
          const fallback = rawFieldForDraft(source, selected);
          if (fallback) options.push(fallback);
        }
        fill(controls.field, options, selected);
        refreshAggregation(preferred.aggregation);
      }

      const fields = sharedOptions(source, 'ratioFields');
      const fieldOptions = [{ key: '', label: 'Choose a field' }, ...fields];
      const numeratorPrompt = preferred.numerator ??
        (!controls.numerator.value && fields.some(item => item.key === 'wipersaccepted') ? 'wipersaccepted' : undefined);
      const denominatorPrompt = preferred.denominator ??
        (!controls.denominator.value && fields.some(item => item.key === 'wiperopportunities') ? 'wiperopportunities' : undefined);
      fill(controls.numerator, fieldOptions, numeratorPrompt);
      fill(controls.denominator, fieldOptions, denominatorPrompt);
      el('column-ratio-fields').hidden = controls.metric.value !== ratioKey;
      checkDraft();
    }

    function checkDraft() {
      const { source, metricKey, field, numerator, denominator } = currentDraft();
      const ratio = metricKey === ratioKey;
      const raw = metricKey === rawKey;
      const valid = Boolean(metricKey) && (!raw || Boolean(field && rawFieldForDraft(source, field))) &&
        (!ratio || Boolean(numerator && denominator && numerator !== denominator));
      el('column-save').disabled = !valid;
      const status = el('column-status');
      if (raw && !field && !rawOptions(source).length) {
        status.textContent = departmentsFor(source).every(department => Boolean(views[department]))
          ? 'No source columns are available for this selection.'
          : 'Waiting for columns from the selected sources.';
      } else if (ratio && !sharedOptions(source, 'ratioFields').length) {
        status.textContent = departmentsFor(source).every(department => Boolean(views[department]))
          ? 'No count fields are available for this source selection.'
          : 'Waiting for count fields from the selected sources.';
      } else if (ratio && numerator && numerator === denominator) {
        status.textContent = 'Choose two different fields for the ratio.';
      } else {
        status.textContent = '';
      }
      return valid;
    }

    function columnButton(action, text, label, column, disabled = false) {
      const button = create('button', text);
      button.type = 'button';
      button.className = 'secondary compact';
      button.dataset.columnAction = action;
      button.disabled = disabled;
      button.setAttribute('aria-label', label + ' ' + displayLabel(column));
      return button;
    }

    function paintList() {
      const list = el('output-columns');
      const rows = saved.map((column, index) => {
        const row = create('li');
        row.dataset.columnKey = column.key;
        row.dataset.editing = String(column.key === editKey);
        const content = create('div');
        const description = [sourceLabels[column.source], eligibilityLabels[column.eligibility]];
        if (column.metricKey === rawKey) description.push(aggregationLabels[column.aggregation]);
        if (column.namedHeader) description.unshift(metricName(column));
        const details = create('span', description.join(' · '));
        details.className = 'detail';
        content.append(create('strong', displayLabel(column)), details);
        const actions = create('div');
        actions.className = 'column-actions';
        actions.append(
          columnButton('edit', 'Edit', 'Edit', column),
          columnButton('up', 'Up', 'Move up', column, index === 0),
          columnButton('down', 'Down', 'Move down', column, index === saved.length - 1),
          columnButton('remove', 'Remove', 'Remove', column)
        );
        row.append(content, actions);
        return row;
      });
      list.replaceChildren(...rows);
      el('columns-empty').hidden = Boolean(saved.length);
      el('column-clear').disabled = !saved.length;
    }

    function finishEdit() {
      editKey = '';
      controls.label.value = '';
      el('column-editor-title').textContent = 'Add a column';
      el('column-save').textContent = 'Add column';
      el('column-cancel').hidden = true;
      checkDraft();
    }

    function editColumn(column) {
      editKey = column.key;
      controls.source.value = column.source;
      controls.eligibility.value = column.eligibility;
      controls.label.value = column.namedHeader;
      el('column-editor-title').textContent = 'Edit column';
      el('column-save').textContent = 'Save column';
      el('column-cancel').hidden = false;
      refreshForm(column);
      paintList();
      notify();
      controls.source.focus();
    }

    function makeColumn(draft, source, columnKey) {
      const { metricKey, eligibility, field, aggregation, numerator, denominator, namedHeader } = draft;
      const header = draft.source === 'separate' && namedHeader ? namedHeader + ' (' + sourceLabels[source] + ')' : namedHeader;
      const column = { key: columnKey, source, eligibility, namedHeader: header, metricKey };
      if (metricKey === rawKey) {
        const selected = rawFieldForDraft(source, field) || rawFieldForDraft(draft.source, field);
        Object.assign(column, { field, fieldLabel: selected.label, format: selected.type, aggregation });
      } else if (metricKey === ratioKey) {
        const fields = new Map(sharedOptions(source, 'ratioFields').map(item => [item.key, item.label]));
        Object.assign(column, { numerator, denominator, numeratorLabel: fields.get(numerator), denominatorLabel: fields.get(denominator) });
      }
      return column;
    }

    function saveDraft(event) {
      event.preventDefault();
      if (!checkDraft()) return;
      const draft = currentDraft();
      const index = saved.findIndex(column => column.key === editKey);
      const targets = draft.source === 'separate' ? departments : [draft.source];
      const additions = targets.map((source, targetIndex) => makeColumn(draft, source,
        index >= 0 && targetIndex === 0 ? editKey : createKey()));
      if (index >= 0) saved.splice(index, 1, ...additions);
      else saved.push(...additions);
      finishEdit();
      paintList();
      notify(true);
      el('column-status').textContent = additions.length === 2 ? 'Added Retail and Referral columns.'
        : index >= 0 ? 'Saved column.' : 'Added column.';
    }

    function onListClick(event) {
      const button = event.target.closest('button[data-column-action]');
      const row = button?.closest('li[data-column-key]');
      const index = saved.findIndex(column => column.key === row?.dataset.columnKey);
      if (index < 0) return;
      const column = saved[index];
      const action = button.dataset.columnAction;
      if (action === 'edit') {
        editColumn(column);
        return;
      }
      if (action === 'remove') {
        saved.splice(index, 1);
        if (column.key === editKey) finishEdit();
      } else {
        const next = index + (action === 'up' ? -1 : 1);
        if (next < 0 || next >= saved.length) return;
        [saved[index], saved[next]] = [saved[next], saved[index]];
      }
      paintList();
      notify(true);
      const intended = el('output-columns').querySelector('[data-column-key="' + column.key + '"]');
      const sameAction = intended?.querySelector('[data-column-action="' + action + '"]:not(:disabled)');
      (sameAction || intended?.querySelector('button') || controls.source).focus();
    }

    function setViews(nextViews = {}) {
      if (departments.every(department => views[department] === nextViews[department])) return;
      views = nextViews;
      refreshForm();
      paintList();
    }

    controls.source.addEventListener('change', () => { refreshForm(); notify(); });
    controls.metric.addEventListener('change', () => { refreshForm(); notify(); });
    controls.field.addEventListener('change', () => { refreshAggregation(); checkDraft(); });
    controls.numerator.addEventListener('change', checkDraft);
    controls.denominator.addEventListener('change', checkDraft);
    el('column-editor').addEventListener('submit', saveDraft);
    el('output-columns').addEventListener('click', onListClick);
    el('column-cancel').addEventListener('click', () => { finishEdit(); paintList(); notify(); });
    el('column-clear').addEventListener('click', () => {
      saved.length = 0;
      finishEdit();
      paintList();
      notify(true);
      controls.source.focus();
    });

    refreshForm();
    paintList();
    requestedSources = sources().join(',');
    return { setViews, columns, sources };
  }

  root.KpiMatchColumns = { init };
})(globalThis);
