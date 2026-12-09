const catalogFields = new Set(['sourceId', 'sourceSheet', 'matchColumn', 'columns', 'dateColumn']);
const normalize = value => String(value ?? '').trim().toLowerCase();
const variableReference = /^\{\{\s*[\w.-]+\s*\}\}$/;
const optionLimit = 100;
const columnRef = column => column.ref ?? column.id;
const columnLetter = column => column.letter || column.id;

function columnLabel(column) {
  const letter = columnLetter(column);
  return column.label && column.label !== letter ? `${letter} · ${column.label}` : letter;
}

function savedFileLabel(file) {
  const date = typeof file.importedAt === 'string' ? new Date(file.importedAt) : null;
  const imported = date && Number.isFinite(+date) ? date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const version = file.current === true ? 'Current' : file.current === false ? `Archive${file.version ? ` v${file.version}` : ''}` : '';
  const details = [file.label !== file.name && file.label, file.period, version, imported].filter(Boolean);
  return [file.name || file.id, ...details].join(' · ');
}

function returnColumns(value) {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value !== 'string') return [];
  if (variableReference.test(value.trim())) return [value.trim()];
  return value.split(/[\r\n]/.test(value) ? /\r?\n/ : ',').map(item => item.trim()).filter(Boolean);
}

function sourceChange(source) {
  return {
    sourceId: source?.id || '', sourceSheet: '', matchColumn: '', columns: [],
    dateColumn: '',
  };
}

export function createSavedDataFields(provider, { node, btn, field, textControl }) {
  const schemaCache = new Map();
  let sources = [];
  let catalogRead = false;
  let catalogTask;
  let catalogError = '';

  function loadCatalog() {
    if (catalogTask) return catalogTask;
    catalogTask = Promise.resolve().then(() => provider.catalog()).then(files => {
      sources = files;
      schemaCache.clear();
      catalogError = '';
    }, error => { catalogError = error.message || 'The saved-file list could not be read.'; }).finally(() => {
      catalogRead = true;
      catalogTask = undefined;
    });
    return catalogTask;
  }

  function option(value, label) {
    return node('option', { value }, label);
  }

  function sourceControl(spec, params, update, repaint) {
    const status = node('small', { class: 'muted', role: 'status' });
    const files = sources.map(file => {
      const label = savedFileLabel(file);
      return { id: file.id, label, search: normalize(`${label} ${file.id} ${file.importedAt || ''}`) };
    });
    const search = node('input', { type: 'search', placeholder: 'Search saved files', oninput: populate });
    const select = node('select', { onchange: event => {
      const file = sources.find(item => item.id === event.target.value);
      update(sourceChange(file), { repaint: true });
    } });
    const refresh = btn('Refresh saved files', async () => {
      refresh.disabled = true;
      status.textContent = 'Refreshing saved files…';
      await loadCatalog();
      repaint();
    }, { tone: 'subtle' });
    const manual = node('details', { class: 'config-disclosure', dataset: { configDisclosure: 'storage-source-id' } },
      node('summary', {}, 'Use a file ID or variable'), field('Saved file ID', textControl(params.sourceId, value => {
        update({ ...sourceChange(), sourceId: value });
      }, { placeholder: '{{savedFileId}}', onRefresh: repaint })));
    function populate() {
      const query = normalize(search.value);
      const terms = query.split(/\s+/).filter(Boolean);
      const selected = files.find(file => file.id === params.sourceId);
      const matching = files.filter(file => terms.every(term => file.search.includes(term)));
      const choices = matching.slice(0, optionLimit);
      if (selected && !choices.includes(selected)) choices.unshift(selected);
      select.replaceChildren(option('', sources.length ? 'Choose a saved file' : 'No saved files found'),
        ...choices.map(file => option(file.id, file.label)),
        ...(!selected && params.sourceId ? [option(params.sourceId, params.sourceId)] : []));
      select.value = params.sourceId || '';
      select.disabled = !choices.length && !params.sourceId;
      status.textContent = catalogError || (!selected && params.sourceId && !variableReference.test(params.sourceId)
        ? 'This file is missing from the catalog. Refresh or choose a different saved file.'
        : matching.length > optionLimit ? `Showing up to ${optionLimit} files. Search to narrow the list.`
          : query && !matching.length ? 'No saved files match your search.' : '');
    }
    populate();
    return [field('Search saved files', search), field(spec.label, select, 'Browse files and headers here. Data rows are read when the flow runs.'),
      status, refresh, manual];
  }

  function sheetControl(spec, params, source, sheets, update, repaint) {
    function choose(sourceSheet, redraw) {
      update({ sourceSheet, matchColumn: '', columns: [], dateColumn: '' }, { repaint: redraw });
    }
    if (sheets?.length) {
      const options = [option('', `First sheet (${sheets[0].name})`), ...sheets.map(sheet => option(sheet.id, sheet.name))];
      if (params.sourceSheet && !sheets.some(sheet => sheet.id === params.sourceSheet)) options.push(option(params.sourceSheet, params.sourceSheet));
      const select = node('select', { onchange: event => choose(event.target.value, true) }, options);
      select.value = params.sourceSheet || '';
      return field(spec.label, select, params.sourceSheet && !sheets.some(sheet => sheet.id === params.sourceSheet)
        && !variableReference.test(params.sourceSheet) ? 'The saved file no longer lists this sheet. Choose an available sheet.' : undefined);
    }
    const status = node('small', { class: 'muted', role: 'status' });
    const load = btn('Read column headers', async () => {
      load.disabled = true;
      status.textContent = 'Reading headers for this file…';
      try {
        schemaCache.set(source.id, await provider.headers(source.id));
        repaint();
      } catch (error) {
        if (load.isConnected) {
          status.textContent = error.message || 'Headers for this file could not be read.';
          load.disabled = false;
        }
      }
    }, { tone: 'subtle' });
    return [field(spec.label, textControl(params.sourceSheet, value => choose(value, false), { onRefresh: repaint }),
      'Enter the worksheet name or leave blank for the first sheet.'),
    source && sheets == null && typeof provider.headers === 'function' ? [load, status] : null];
  }

  function columnControl(spec, params, columns, update, repaint) {
    const value = params[spec.key] ?? '';
    const date = spec.key === 'dateColumn';
    const required = date && (params.dateMode === 'last-days' || (params.dateMode !== 'none' && (params.startDate || params.endDate)));
    const apply = (next, redraw) => update({ [spec.key]: next }, { repaint: redraw });
    if (!columns?.length) {
      const input = textControl(value, next => apply(next, false), { onRefresh: date ? repaint : undefined });
      input.required = Boolean(required);
      return field(spec.label, input, required ? 'Enter the exact header or letter of the saved column to compare with your date limit.'
        : 'Enter an exact header name or Excel column letter.');
    }
    const options = [option('', date ? 'Choose a date column' : 'Choose a match column'), ...columns.map(column => option(columnRef(column), columnLabel(column)))];
    const matching = columns.filter(column => column.label === value);
    const known = columns.find(column => columnRef(column) === value || columnLetter(column) === value) || (matching.length === 1 ? matching[0] : null);
    if (value && !known) options.push(option(value, value));
    const select = node('select', { required: Boolean(required), onchange: event => apply(event.target.value, true) }, options);
    select.value = known ? columnRef(known) : value;
    return field(spec.label, select, required && !value ? 'Choose the saved column to compare with your date limit.' : spec.help);
  }

  function returnControl(spec, params, columns, update) {
    if (!columns?.length || (typeof params.columns === 'string' && variableReference.test(params.columns.trim()))) {
      const value = returnColumns(params.columns).join('\n');
      return field(spec.label, textControl(value, next => {
        const trimmed = next.trim();
        update({ columns: variableReference.test(trimmed) ? trimmed : next.split(/\r?\n/).map(item => item.trim()).filter(Boolean) });
      }, { multiline: true }), 'Enter one exact header name or Excel column letter per line.');
    }
    const byRef = new Map(columns.map(column => [columnRef(column), column]));
    const byLetter = new Map(columns.map(column => [columnLetter(column), columnRef(column)]));
    const byLabel = new Map();
    for (const column of columns) byLabel.set(column.label, byLabel.has(column.label) ? null : columnRef(column));
    const selected = new Set(returnColumns(params.columns).map(key => byRef.has(key) ? key : byLetter.get(key) || byLabel.get(key) || key));
    const list = node('div', { class: 'saved-data-column-list' });
    const filter = node('input', { type: 'search', placeholder: 'Filter columns', oninput: populate });
    const status = node('small', { class: 'muted', role: 'status' });
    const order = node('small', { class: 'muted' });
    const returnedLabel = key => byRef.has(key) ? columnLabel(byRef.get(key)) : key;
    function describeSelection() {
      const names = [...selected].slice(0, 12).map(returnedLabel).join(', ');
      order.textContent = selected.size ? `Output order: ${names}${selected.size > 12 ? ` and ${selected.size - 12} more` : ''}` : 'Select columns in the order they should appear.';
    }
    function item(key, label) {
      const box = node('input', { type: 'checkbox', checked: selected.has(key), onchange: event => {
        if (event.target.checked) selected.add(key);
        else selected.delete(key);
        update({ columns: [...selected] }, { snapshot: true });
        describeSelection();
      } });
      return node('label', { class: 'check-inline' }, box, node('span', {}, label));
    }
    function populate() {
      const query = normalize(filter.value);
      const matching = columns.filter(column => !query || normalize(columnLabel(column)).includes(query));
      const known = matching.slice(0, optionLimit).map(column => item(columnRef(column), columnLabel(column)));
      const missing = [...selected].filter(key => !byRef.has(key)).map(key => item(key, `${key} (missing from saved headers)`));
      list.replaceChildren(...missing, ...known);
      status.textContent = matching.length > optionLimit ? `Showing the first ${optionLimit} columns. Search by header or letter.`
        : matching.length === 0 ? 'No columns match your search.' : '';
    }
    populate();
    describeSelection();
    return node('fieldset', { class: 'workflow-rows' }, node('legend', {}, spec.label),
      columns.length > 12 && field('Filter columns', filter), list, status, order);
  }

  return {
    render(spec, params, update, repaint) {
      if (!catalogFields.has(spec.key)) return null;
      if (!provider && spec.key === 'sourceId') return field(spec.label, textControl(params.sourceId, value => update({ sourceId: value })),
        'Open Excel Forge from CoachingTools Data Management to use its saved files.');
      const frame = node('div', { class: 'saved-data-field' });
      function paint() {
        const source = sources.find(file => file.id === params.sourceId);
        const sheets = schemaCache.get(params.sourceId) || source?.sheets;
        const sheet = params.sourceSheet ? sheets?.find(item => item.id === params.sourceSheet) : sheets?.[0];
        let content;
        if (spec.key === 'sourceId') content = sourceControl(spec, params, update, repaint);
        else if (spec.key === 'sourceSheet') content = sheetControl(spec, params, source, sheets, update, repaint);
        else if (spec.key === 'columns') content = returnControl(spec, params, sheet?.columns, update);
        else content = columnControl(spec, params, sheet?.columns, update, repaint);
        frame.replaceChildren(...[content].flat(Infinity).filter(Boolean));
      }
      if (provider && !catalogRead) {
        if (spec.key === 'sourceId') frame.append(node('small', { class: 'muted', role: 'status' }, 'Reading saved file names and headers…'));
        loadCatalog().then(() => { if (frame.isConnected) paint(); });
      } else paint();
      return frame;
    },
  };
}
