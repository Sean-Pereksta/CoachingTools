(function (root) {
  'use strict';

  const mounted = new WeakMap();
  const sheetSizes = new WeakMap();
  const fieldCatalog = new WeakMap();
  const PAGE_ROWS = 16;
  const PAGE_COLUMNS = 8;
  const steps = [
    { key: 'teams', label: 'Teams' },
    { key: 'scoring', label: 'Scoring Rules' },
    { key: 'assign', label: 'Assign to Teams' }
  ];
  let listId = 0;

  function node(tag, properties, ...children) {
    const element = Object.assign(document.createElement(tag), properties);
    element.append(...children.filter(child => child != null));
    return element;
  }

  function button(label, action, className = 'rbo-secondary') {
    const control = node('button', { type: 'button', className, textContent: label });
    control.addEventListener('click', action);
    return control;
  }

  function muted(text) {
    return node('p', { className: 'rbo-muted', textContent: text });
  }

  function field(label, control, hint) {
    return node('label', { className: 'rbo-field' }, node('span', { textContent: label }), control,
      hint && node('small', { className: 'rbo-muted', textContent: hint }));
  }

  function pairedInput(label, control, action) {
    return node('div', { className: 'rbo-cell-field' }, field(label, control), action);
  }

  function input(value, update, properties = {}) {
    const control = node('input', { value: value ?? '', ...properties });
    control.addEventListener('input', () => update(control.value));
    return control;
  }

  function choices(values, value, update) {
    const control = node('select', {});
    for (const [key, label] of values) {
      control.append(node('option', { value: key, textContent: label }));
    }
    control.value = value ?? '';
    if (control.selectedIndex < 0) control.selectedIndex = 0;
    control.addEventListener('change', () => update(control.value));
    return control;
  }

  function checkbox(checked, update, name) {
    const control = node('input', { type: 'checkbox', checked: Boolean(checked) });
    if (name) control.setAttribute('aria-label', name);
    control.addEventListener('change', () => update(control.checked));
    return control;
  }

  function setSuggestions(list, values) {
    list.replaceChildren(...Array.from(new Set(values), value => node('option', { value })));
  }

  function withSuggestions(control, values) {
    const list = node('datalist', { id: 'rbo-suggestions-' + ++listId });
    setSuggestions(list, values);
    control.setAttribute('list', list.id);
    return node('span', { className: 'rbo-input-list' }, control, list);
  }

  function sourceDefaults(source) {
    return { kind: 'workbook', workbookContains: '', sheetName: '', sheetMode: 'exact', dataset: '', ...source,
      fields: { ...source?.fields } };
  }

  function fold(value) {
    return String(value ?? '').trim().replace(/\s+/g, ' ').normalize('NFKC').toLowerCase();
  }

  function matchesSheet(sheet, source) {
    const wanted = fold(source.sheetName);
    if (!wanted) return true;
    const actual = fold(sheet.name);
    return source.sheetMode === 'contains' ? actual.includes(wanted) : actual === wanted;
  }

  function filenameStem(filename) {
    return filename.replace(/\.[^.]+$/, '');
  }

  function matchesWorkbook(workbook, source) {
    return fold(workbook.name).includes(fold(source.workbookContains));
  }

  function columnName(index) {
    return root.RetailBackOfficeSources.columnName(index);
  }

  function decodeCell(address) {
    const match = /^\$?([a-z]{1,3})\$?([1-9]\d{0,6})$/i.exec(String(address ?? '').trim());
    if (!match) return null;
    let column = 0;
    for (const letter of match[1].toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64;
    const row = Number(match[2]);
    return column <= 16384 && row <= 1048576 ? { row: row - 1, column: column - 1 } : null;
  }

  function cellName({ row, column }) {
    return columnName(column) + (row + 1);
  }

  function sheetSize(sheet) {
    if (!sheetSizes.has(sheet)) {
      sheetSizes.set(sheet, {
        rows: Math.max(PAGE_ROWS, sheet.rows.length),
        columns: Math.max(PAGE_COLUMNS, sheet.columnCount ??
          sheet.rows.reduce((width, row) => Math.max(width, row?.length ?? 0), 0))
      });
    }
    return sheetSizes.get(sheet);
  }

  function openPicker(container, workbooks, source, current, range, trigger, apply) {
    const initialBook = workbooks.findIndex(book => matchesWorkbook(book, source) &&
      book.sheets.some(sheet => matchesSheet(sheet, source)));
    let bookIndex = initialBook < 0 ? 0 : initialBook;
    let sheetIndex = Math.max(0, workbooks[bookIndex].sheets.findIndex(sheet => matchesSheet(sheet, source)));
    let position = decodeCell(String(current ?? '').split(':')[0]) ?? { row: 0, column: 0 };
    let first = null;
    const headingId = 'rbo-picker-heading-' + ++listId;
    const dialog = node('dialog', { className: 'rbo-picker' });
    dialog.setAttribute('aria-labelledby', headingId);
    const content = node('div', { className: 'rbo-picker-body' });
    dialog.append(content);
    container.append(dialog);
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (trigger.isConnected) trigger.focus();
    });

    function resetPosition() {
      position = { row: 0, column: 0 };
      first = null;
    }

    function pick(row, column) {
      const second = { row, column };
      if (range && !first) {
        first = second;
        render();
        content.querySelector('[aria-pressed="true"]')?.focus();
        return;
      }
      const value = range ? cellName({ row: Math.min(first.row, row), column: Math.min(first.column, column) }) +
        ':' + cellName({ row: Math.max(first.row, row), column: Math.max(first.column, column) }) : cellName(second);
      const book = workbooks[bookIndex];
      dialog.close();
      apply(value, book, book.sheets[sheetIndex]);
    }

    function render() {
      const book = workbooks[bookIndex];
      const sheet = book.sheets[sheetIndex];
      const size = sheetSize(sheet);
      position.row = Math.min(size.rows - PAGE_ROWS, Math.max(0, position.row));
      position.column = Math.min(size.columns - PAGE_COLUMNS, Math.max(0, position.column));
      const endRow = position.row + PAGE_ROWS;
      const endColumn = position.column + PAGE_COLUMNS;

      const updatePosition = (attribute, amount) => {
        position[attribute] += amount;
        render();
        content.querySelector('.rbo-cell-button')?.focus();
      };
      const navigation = node('div', { className: 'rbo-actions rbo-picker-nav' });
      for (const [label, attribute, amount, disabled] of [
        ['Previous rows', 'row', -PAGE_ROWS, position.row === 0],
        ['Next rows', 'row', PAGE_ROWS, endRow >= size.rows],
        ['Previous columns', 'column', -PAGE_COLUMNS, position.column === 0],
        ['Next columns', 'column', PAGE_COLUMNS, endColumn >= size.columns]
      ]) {
        const control = button(label, () => updatePosition(attribute, amount));
        control.disabled = disabled;
        navigation.append(control);
      }

      const table = node('table', {});
      const labels = node('tr', {}, node('th', { scope: 'col', textContent: 'Row' }));
      for (let col = position.column; col < endColumn; col += 1) {
        labels.append(node('th', { scope: 'col', textContent: columnName(col) }));
      }
      const tbody = node('tbody', {});
      for (let row = position.row; row < endRow; row += 1) {
        const line = node('tr', {}, node('th', { scope: 'row', textContent: String(row + 1) }));
        for (let col = position.column; col < endColumn; col += 1) {
          const raw = sheet.rows[row]?.[col];
          const value = raw instanceof Date && Number.isFinite(raw.getTime()) ?
            raw.toISOString().slice(0, 10) : String(raw ?? '');
          const address = cellName({ row, column: col });
          const control = button(value, () => pick(row, col), 'rbo-cell-button');
          control.title = value;
          control.setAttribute('aria-label', address + (value ? ' ' + value : ' blank'));
          if (range) control.setAttribute('aria-pressed', String(first?.row === row && first?.column === col));
          line.append(node('td', {}, control));
        }
        tbody.append(line);
      }
      table.append(node('thead', {}, labels), tbody);

      const jump = node('input', { placeholder: 'A1', value: cellName(position) });
      const jumpError = node('p', { className: 'rbo-error', hidden: true });
      jumpError.setAttribute('role', 'alert');
      const go = () => {
        const next = decodeCell(jump.value);
        if (!next || next.row >= size.rows || next.column >= size.columns) {
          jumpError.textContent = 'Enter a cell within this sheet’s displayed rows and columns.';
          jumpError.hidden = false;
          return;
        }
        position = next;
        render();
        content.querySelector('.rbo-cell-button')?.focus();
      };
      jump.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
          event.preventDefault();
          go();
        }
      });

      const workbookControl = choices(workbooks.map((item, index) => [String(index), item.name]), String(bookIndex),
        next => {
          bookIndex = Number(next);
          sheetIndex = Math.max(0, workbooks[bookIndex].sheets.findIndex(item => matchesSheet(item, source)));
          resetPosition();
          render();
          content.querySelector('select')?.focus();
        });
      const sheetControl = choices(book.sheets.map((item, index) => [String(index), item.name]), String(sheetIndex),
        next => {
          sheetIndex = Number(next);
          resetPosition();
          render();
          content.querySelectorAll('select')[1]?.focus();
        });

      content.replaceChildren(
        node('div', { className: 'rbo-editor-head' },
          node('h3', { id: headingId, textContent: range ? 'Pick a header search range' : 'Pick a worksheet cell' }),
          button('Close', () => dialog.close())),
        node('div', { className: 'rbo-grid' }, field('Sample workbook', workbookControl), field('Sample worksheet', sheetControl),
          pairedInput('Jump to cell', jump, button('Go', go))),
        muted(range ? first ? 'First corner ' + cellName(first) + '. Choose the opposite corner.' :
          'Click the first corner of the area to search for your header.' :
          'Choose the cell where this column’s data begins.'),
        navigation, jumpError, node('div', { className: 'rbo-picker-grid', tabIndex: 0 }, table)
      );
    }

    render();
    dialog.showModal();
  }

  function mount(container, { config, workbooks = [], stored = {}, onChange, onLoadStored, onSave, sources = root.RetailBackOfficeSources } = {}) {
    const core = root.RetailBackOfficeCore;

    const usableBooks = workbooks.filter(book => book.sheets.length);
    const storedSamples = { ...stored };
    const storedStatus = new Map();
    let editorState = mounted.get(container);
    if (!editorState || editorState.configId !== config.id) {
      editorState = {
        configId: config.id,
        step: 0,
        teamId: '',
        matchingOpen: false,
        openCards: new Set([config.teams[0]?.id, config.stats[0]?.id].filter(Boolean)),
        advancedRules: new Set()
      };
      mounted.set(container, editorState);
    }
    const { openCards, advancedRules } = editorState;
    const sourceVariants = new WeakMap();
    const nameBindings = new Map();
    const focusTargets = new Map();
    const dateMappings = new Map();

    function notify() {
      onChange?.(config);
    }

    function focusKey(control, key) {
      focusTargets.set(key, control);
      return control;
    }

    function ownerName(owner, fallback) {
      return String(owner.name ?? '').trim() || fallback;
    }

    function nameView(owner, control, fallback) {
      const views = nameBindings.get(owner.id) ?? [];
      views.push(() => { control.textContent = ownerName(owner, fallback); });
      nameBindings.set(owner.id, views);
      control.textContent = ownerName(owner, fallback);
      return control;
    }

    function editName(owner) {
      return input(owner.name, value => {
        owner.name = value;
        for (const update of nameBindings.get(owner.id) ?? []) update();
        notify();
      });
    }

    function patch(entity, key, value, refreshKey) {
      entity[key] = value;
      notify();
      if (refreshKey) render(refreshKey);
    }

    function numberField(label, entity, key, properties = {}, hint) {
      return field(label, input(entity[key], value => patch(entity, key, value === '' ? '' : Number(value)),
        { type: 'number', ...properties }), hint);
    }

    function stepHeading(text) {
      return focusKey(node('h3', { textContent: text, tabIndex: -1 }), 'rbo-editor-heading');
    }

    function disclosure(label, open, onToggle, ...content) {
      const panel = node('details', { className: 'rbo-panel rbo-editor-options', open },
        node('summary', { textContent: label }), node('div', { className: 'rbo-rule-body' }, ...content));
      panel.addEventListener('toggle', () => {
        if (panel.isConnected) onToggle(panel.open);
      });
      return panel;
    }

    function detail(owner, key, fallback, source, buildBody, remove) {
      const card = node('details', { className: 'rbo-rule', open: openCards.has(key) });
      const body = node('div', { className: 'rbo-rule-body' });
      const showBody = () => body.replaceChildren(...buildBody(),
        node('div', { className: 'rbo-actions' }, button('Remove ' + fallback.toLowerCase(), remove)));
      if (card.open) showBody();
      card.addEventListener('toggle', () => {
        if (!card.isConnected) return;
        if (card.open) {
          openCards.add(key);
          if (!body.firstChild) showBody();
        } else {
          openCards.delete(key);
        }
      });
      const configured = source.kind === 'stored' ? sources.datasetChoices().find(item => item.id === source.dataset)?.label :
        [source.workbookContains, source.sheetName].filter(Boolean).join(' · ');
      card.append(node('summary', { className: 'rbo-rule-summary' },
        nameView(owner, node('strong', {}), fallback),
        configured && node('span', { className: 'rbo-muted', textContent: configured })), body);
      return card;
    }

    function mappedFields(stat, create) {
      const fields = [create('name', 'Representative names')];
      if (!stat) return fields;
      const numeric = stat.calculation === 'value' || stat.calculation === 'ratio';
      if (stat.calculation === 'value') fields.push(create('value', 'Numbers to score'));
      if (stat.calculation === 'ratio') fields.push(create('numerator', 'Number to divide'), create('denominator', 'Number to divide by'));
      if (stat.calculation === 'contains') fields.push(create('text', 'Text to check'));

      // Build a column picker only when needed. Reuse it across date mode changes,
      // but replace the binding when loaded columns or the source change.
      const slot = node('div', {});
      slot.style.minWidth = '0';
      const sync = () => {
        slot.hidden = stat.dateMode === 'none' && !(numeric && stat.aggregate === 'latest');
        if (!slot.hidden && !slot.firstChild) slot.append(create('date', 'Dates for each row'));
      };
      dateMappings.set(stat, sync);
      sync();
      fields.push(slot);
      return fields;
    }

    function workbookField(source, key, label, id) {
      const isName = key === 'name';
      const raw = source.fields[key];
      const columnOnly = !isName && typeof raw === 'string' && /^\$?[a-z]{0,3}$/i.test(raw);
      const locator = typeof raw === 'object' && raw ? raw : { mode: 'cell', cell: columnOnly ? '' : raw ?? '' };
      const header = locator.mode === 'header';
      const mode = columnOnly ? 'column' : header ? 'header' : 'cell';
      const stop = locator.stop ?? (isName || header ? 'blank' : 'sheet');
      const modeKey = id + '-' + key + '-mode';
      const stopKey = id + '-' + key + '-stop';
      const pickerKey = id + '-' + key + '-picker';
      const modes = [['cell', 'Start at a cell'], ['header', 'Find a column heading']];
      if (!isName) modes.push(['column', 'Use a column on the same rows as the names']);
      const modeControl = focusKey(choices(modes, mode, next => {
        const nextLocator = next === 'column' ? '' : {
          mode: next, cell: locator.cell ?? '', range: locator.range ?? '', header: locator.header ?? '',
          headerMatch: locator.headerMatch ?? 'exact', stop: isName || next === 'header' ? 'blank' : 'sheet',
          count: locator.count ?? 30
        };
        patch(source.fields, key, nextLocator);
        refreshField(modeKey);
      }), modeKey);

      function update(part, value, refreshKey) {
        locator.stop ??= stop;
        locator[part] = value;
        patch(source.fields, key, locator);
        if (refreshKey) refreshField(refreshKey);
      }

      function refreshField(focus) {
        fieldset.replaceWith(workbookField(source, key, label, id));
        focusTargets.get(focus)?.focus();
      }

      function picker(part) {
        const label = part === 'range' ? 'Pick range' : 'Pick cell';
        const control = focusKey(button(label, () => openPicker(container, usableBooks, source, locator[part],
          part === 'range', control, (value, book, sheet) => {
            const fillSource = !source.workbookContains.trim() || !source.sheetName.trim();
            if (!source.workbookContains.trim()) source.workbookContains = filenameStem(book.name);
            if (!source.sheetName.trim()) source.sheetName = sheet.name;
            update(part, value, fillSource ? null : pickerKey);
            if (fillSource) render(pickerKey);
          })), pickerKey);
        control.disabled = !usableBooks.length;
        if (control.disabled) control.title = 'Upload a sample workbook to use the cell picker.';
        control.setAttribute('aria-label', label + ' for ' + labelForPicker(key));
        return control;
      }

      function labelForPicker(fieldKey) {
        return fieldKey === 'name' ? 'representative names' : label.toLowerCase();
      }

      const controls = [field('How should we find this column?', modeControl)];
      if (columnOnly) {
        controls.push(field('Column letter', input(raw, value => patch(source.fields, key, value.toUpperCase()),
          { placeholder: 'B', maxLength: 4 }), 'Read this column on each representative’s row.'));
      } else {
        const example = isName ? 'A2' : 'B2';
        if (header) {
          controls.push(pairedInput('Search within',
            input(locator.range, value => update('range', value), { placeholder: 'A1:Z30' }), picker('range')));
          controls.push(field('Column heading', input(locator.header, value => update('header', value),
            { placeholder: isName ? 'Representative' : label })));
          controls.push(field('Match the heading', choices([['exact', 'Exactly'], ['contains', 'If it contains this text']],
            locator.headerMatch ?? 'exact', value => update('headerMatch', value))));
        } else {
          controls.push(pairedInput('First data cell',
            input(locator.cell, value => update('cell', value), { placeholder: example }), picker('cell')));
        }

        const stopOptions = [['blank', 'At the first blank'], ['count', 'After a fixed number of cells']];
        if (!isName) stopOptions.push(['sheet', 'At the end of the sheet, including blanks']);
        const stopControl = focusKey(choices(stopOptions, stop,
          value => update('stop', value, stopKey)), stopKey);
        controls.push(field('Stop reading', stopControl));
        if (stop === 'count') {
          controls.push(field('Number of cells', input(locator.count ?? 30, value => update('count',
            value === '' ? '' : Number(value)), { type: 'number', min: 1, max: 1048576, step: 1 })));
          if (locator.count == null) locator.count = 30;
        }
      }

      const fieldset = node('fieldset', { className: 'rbo-column-rule' },
        node('legend', { textContent: label }), node('div', { className: 'rbo-grid' }, ...controls));
      return fieldset;
    }

    function workbookControls(source, stat, id) {
      const basename = input(source.workbookContains, value => {
        patch(source, 'workbookContains', value);
        syncSamples();
      }, { placeholder: 'Retail Roster' });
      const sheetName = input(source.sheetName, value => {
        patch(source, 'sheetName', value);
        sheets.value = sheetsList().includes(value) ? value : '';
      }, { placeholder: 'Roster' });
      const books = choices([['', 'Choose a sample workbook'], ...usableBooks.map(book => [book.name, book.name])],
        '', value => {
          if (!value) return syncSamples();
          source.workbookContains = value;
          const book = usableBooks.find(item => item.name === value);
          if (!book.sheets.some(sheet => matchesSheet(sheet, source))) source.sheetName = '';
          notify();
          render(id + '-sample-sheet');
        });
      const sheets = focusKey(choices([], '', value => {
        if (!value) return syncSamples();
        source.sheetName = value;
        source.sheetMode = 'exact';
        notify();
        render(id + '-sample-sheet');
      }), id + '-sample-sheet');
      function sheetsList() {
        return usableBooks.find(book => book.name === books.value)?.sheets.map(sheet => sheet.name) || [];
      }
      function syncSamples() {
        const matches = usableBooks.filter(book => matchesWorkbook(book, source));
        const exact = matches.find(book => fold(book.name) === fold(source.workbookContains));
        books.value = exact?.name || (source.workbookContains && matches.length === 1 ? matches[0].name : '');
        const names = sheetsList();
        sheets.disabled = !names.length;
        sheets.replaceChildren(node('option', { value: '', textContent: names.length ? 'Choose a worksheet' : 'Select a workbook first' }),
          ...names.map(name => node('option', { value: name, textContent: name })));
        sheets.value = names.includes(source.sheetName) ? source.sheetName : '';
      }
      syncSamples();
      return [
        ...(usableBooks.length ? [node('div', { className: 'rbo-grid' },
          field('Sample workbook', books), field('Worksheet', sheets))] : []),
        node('div', { className: 'rbo-grid' },
          field('Workbook name contains', basename, 'Use a part of the file name that stays the same each period.'),
          field('Match the worksheet name', choices([['exact', 'Exactly'], ['contains', 'If it contains this text']],
            source.sheetMode, value => patch(source, 'sheetMode', value))),
          field('Worksheet name or part of it', sheetName)),
        ...(!usableBooks.length ? [muted('Upload a sample workbook above to browse worksheets and select cells.')] : []),
        ...mappedFields(stat, (key, label) => workbookField(source, key, label, id))
      ];
    }

    function storedFields(source, stat) {
      const sheets = (storedSamples[source.dataset] ?? []).filter(sheet => matchesSheet(sheet, source));
      const byValue = new Map();
      for (const sheet of sheets) {
        if (!fieldCatalog.has(sheet)) fieldCatalog.set(sheet, sources.describeFields(sheet));
        for (const item of fieldCatalog.get(sheet)) {
          const value = item.value ?? item.label;
          if (!byValue.has(value)) byValue.set(value, item.label ? item.label + ' (' + item.column + ')' : 'Column ' + item.column);
        }
      }
      return mappedFields(stat, (key, label) => {
        const value = typeof source.fields[key] === 'string' ? source.fields[key] : '';
        const update = next => patch(source.fields, key, next);
        if (!byValue.size) {
          return field(label, input(value, update, { placeholder: 'Stored column heading' }));
        }
        const options = [['', 'Choose a column'], ...byValue];
        if (value && !byValue.has(value)) options.push([value, value + ' (saved mapping)']);
        return field(label, choices(options, value, update));
      });
    }

    function storedControls(source, stat, id) {
      const dataKey = id + '-dataset';
      const sheetKey = id + '-stored-sheet';
      const selection = sources.datasetChoices().map(item => [item.id, item.label]);
      if (source.dataset && !selection.some(([key]) => key === source.dataset)) {
        selection.push([source.dataset, source.dataset + ' (saved source)']);
      }
      const dataset = focusKey(choices([['', 'Choose a saved data source'], ...selection], source.dataset,
        value => patch(source, 'dataset', value, dataKey)), dataKey);
      const columns = node('div', { className: 'rbo-grid' }, ...storedFields(source, stat));
      const status = node('p', { className: 'rbo-muted', role: 'status',
        textContent: storedStatus.get(source.dataset) ?? '' });
      const tableNames = () => (storedSamples[source.dataset] ?? []).map(sheet => sheet.name);
      const sheet = input(source.sheetName, value => patch(source, 'sheetName', value),
        { placeholder: 'All available tables' });
      const suggestedSheets = withSuggestions(sheet, tableNames());
      sheet.addEventListener('input', () => columns.replaceChildren(...storedFields(source, stat)));
      const loadLabel = () => tableNames().length ? 'Reload columns' : 'Load columns';
      const load = button(loadLabel(), async () => {
        const datasetId = source.dataset;
        load.disabled = true;
        load.textContent = 'Loading columns…';
        status.textContent = '';
        storedStatus.delete(datasetId);
        try {
          const samples = await onLoadStored(datasetId);
          storedSamples[datasetId] = samples ?? [];
          if (!storedSamples[datasetId].length) storedStatus.set(datasetId, 'No stored tables are available for this dataset.');
        } catch (error) {
          storedStatus.set(datasetId, error?.message || 'The stored dataset could not be opened.');
        }
        if (!load.isConnected) return;
        load.disabled = false;
        load.textContent = loadLabel();
        status.textContent = storedStatus.get(datasetId) ?? '';
        setSuggestions(suggestedSheets.lastElementChild, tableNames());
        columns.replaceChildren(...storedFields(source, stat));
      });
      load.disabled = !source.dataset || !onLoadStored;
      const mode = focusKey(choices([['exact', 'Equals'], ['contains', 'Contains']], source.sheetMode, value => {
        patch(source, 'sheetMode', value);
        columns.replaceChildren(...storedFields(source, stat));
      }), sheetKey);

      return [
        node('div', { className: 'rbo-grid' }, field('Saved data source', dataset),
          field('Match the table name', mode),
          field('Table name (optional)', suggestedSheets)),
        node('div', { className: 'rbo-actions' }, load, status), columns
      ];
    }

    function sourceControls(source, stat, id) {
      if (!stat) return workbookControls(source, stat, id);
      const kindKey = id + '-kind';
      const kind = focusKey(choices([['workbook', 'Excel workbook'], ['stored', 'Data saved in CoachTools']],
        source.kind, value => {
          const variants = sourceVariants.get(source) ?? {};
          variants[source.kind] = { fields: source.fields, sheetName: source.sheetName, sheetMode: source.sheetMode };
          sourceVariants.set(source, variants);
          Object.assign(source, { kind: value, fields: {}, sheetName: '', sheetMode: 'exact' }, variants[value]);
          notify();
          render(kindKey);
        }), kindKey);
      return [
        node('div', { className: 'rbo-grid' }, field('Where does the data come from?', kind)),
        ...(source.kind === 'stored' ? storedControls(source, stat, id) : workbookControls(source, stat, id))
      ];
    }

    function teamSection() {
      const section = node('section', { className: 'rbo-editor-section' });
      const add = button('Add team', () => {
        const team = core.createTeam(sourceDefaults());
        team.statIds = config.stats.map(stat => stat.id);
        config.teams.push(team);
        openCards.add(team.id);
        notify();
        render(team.id + '-name');
      });
      section.append(node('div', { className: 'rbo-editor-head' }, node('div', {}, stepHeading('Team rosters'),
        muted('Add each team or lane and choose where its list of names starts.')), add));
      const cards = node('div', { className: 'rbo-rule-list' });
      for (const team of config.teams) {
        const remove = () => {
          config.teams = config.teams.filter(item => item.id !== team.id);
          if (config.authoritativeTeamId === team.id) config.authoritativeTeamId = '';
          openCards.delete(team.id);
          notify();
          render('rbo-add-team');
        };
        cards.append(detail(team, team.id, 'Team', team.source, () => [
          field('Team or lane name', focusKey(editName(team), team.id + '-name')),
          ...sourceControls(team.source, null, team.id)
        ], remove));
      }
      section.append(cards, matchingSection());
      focusKey(add, 'rbo-add-team');
      return section;
    }

    function matchingSection() {
      const mode = config.authority ? 'sheet' :
        config.authoritativeTeamId ? 'team:' + config.authoritativeTeamId : '';
      const select = choices([['', 'Use the team rosters'], ['sheet', 'Choose a separate workbook sheet']],
        mode, value => {
          config.authority = value === 'sheet' ? sourceDefaults() : null;
          config.authoritativeTeamId = value.startsWith('team:') ? value.slice(5) : '';
          notify();
          render('rbo-authority');
        });
      for (const team of config.teams) select.append(nameView(team, node('option', { value: 'team:' + team.id }), 'Team'));
      select.value = mode;
      const normalize = checkbox(config.normalizeNames !== false, value => patch(config, 'normalizeNames', value, 'rbo-normalize'));
      const controls = [
        field('Preferred list of names', focusKey(select, 'rbo-authority'),
          'Use this list for the spelling and name format shown in the report.'),
        node('label', { className: 'rbo-check' }, focusKey(normalize, 'rbo-normalize'),
          node('span', { textContent: 'Match names across differences in order, punctuation, and capitalization' }))
      ];
      if (config.normalizeNames !== false) {
        controls.push(numberField('Maximum difference for suggested names (%)', config, 'maxDifference',
          { min: 0, max: 100, step: 1 }));
      }
      const matching = disclosure('Name matching options', editorState.matchingOpen,
        open => { editorState.matchingOpen = open; },
        node('div', { className: 'rbo-grid' }, ...controls),
        config.authority && node('div', { className: 'rbo-rule-body' },
          ...sourceControls(config.authority, null, 'authority')));
      matching.classList.add('rbo-matching');
      return matching;
    }


    function statRules(stat) {
      const key = stat.id;
      const calculations = [
        ['value', 'Use the numbers from one column'],
        ['ratio', 'Divide two columns row by row'],
        ['contains', 'Count rows that contain certain words'],
        ['count', 'Count every matching row']
      ];
      const aggregates = [
        ['average', 'Take the average'], ['sum', 'Add the values'], ['latest', 'Use the most recent value'],
        ['min', 'Use the lowest value'], ['max', 'Use the highest value']
      ];
      const dateModes = [['none', 'No date filter'], ['run', 'Choose dates when running'], ['fixed', 'Use saved dates']];
      const selector = (label, property, options) => {
        const selectKey = key + '-' + property;
        return field(label, focusKey(choices(options, stat[property],
          value => patch(stat, property, value, selectKey)), selectKey));
      };
      const calculation = [selector('How do you get the value?', 'calculation', calculations)];
      const dateMode = choices(dateModes, stat.dateMode, value => {
        patch(stat, 'dateMode', value);
        dateMappings.get(stat)();
        for (const control of fixedDates) control.hidden = value !== 'fixed';
        advanced.querySelector('summary').textContent = optionsLabel();
      });
      const options = [field('Which dates should count?', dateMode)];
      if (stat.calculation === 'value' || stat.calculation === 'ratio') {
        options.push(selector('If a representative has multiple rows', 'aggregate', aggregates),
          selector('Display values as', 'format', [['auto', 'Automatic'], ['number', 'Number'], ['percent', 'Percentage']]));
      }
      const fixedDates = [
        field('From date', input(stat.startDate, value => patch(stat, 'startDate', value), { type: 'date' })),
        field('Through date', input(stat.endDate, value => patch(stat, 'endDate', value), { type: 'date' }))
      ];
      for (const control of fixedDates) control.hidden = stat.dateMode !== 'fixed';
      options.push(...fixedDates);
      if (stat.calculation === 'contains') {
        const phrases = node('textarea', { value: stat.phrases ?? '', rows: 2,
          placeholder: '"Coaching complete" "Follow-up logged"' });
        phrases.addEventListener('input', () => patch(stat, 'phrases', phrases.value));
        calculation.push(field('Words or phrases to count', phrases,
          'Put each word or phrase in quotes. A row counts once if any phrase matches.'));
      }

      const scoring = [selector('How do you assign points?', 'scoring',
        [['rank', 'Use each person’s rank on the team'], ['award', 'Use a bonus or penalty when a value is reached']])];
      if (stat.scoring === 'award') {
        const rateHint = stat.format === 'percent' || stat.calculation === 'ratio' ?
          'Use a decimal for a rate, such as 0.85 for 85%.' : undefined;
        scoring.push(numberField('Apply points at or above this value', stat, 'awardThreshold', { step: 'any' }, rateHint),
          selector('Bonus or penalty', 'awardEffect', [['bonus', 'Bonus (subtract points)'],
            ['penalty', 'Penalty (add points)']]),
          numberField('Number of points', stat, 'awardPoints', { min: 0, step: 'any' }));
      } else {
        scoring.push(selector('Which value should rank first?', 'direction', [['high', 'Highest'], ['low', 'Lowest']]),
          numberField('Points per rank', stat, 'rankMultiplier', { min: 0, step: 'any' }));
      }
      options.push(selector('If a representative has no value', 'missing',
        [['ignore', 'Leave the score unchanged'], ['penalty', 'Add penalty points']]));
      if (stat.missing === 'penalty') {
        options.push(numberField('Points added for a missing value', stat, 'missingPoints', { min: 0, step: 'any' }));
      }

      function optionsLabel() {
        const customized = stat.dateMode !== 'none' || stat.missing === 'penalty' ||
          (stat.calculation === 'value' || stat.calculation === 'ratio') &&
          (stat.aggregate !== 'average' || stat.format !== 'auto');
        return 'Dates, display, and missing values' + (customized ? ' (customized)' : '');
      }
      const advanced = disclosure(optionsLabel(), advancedRules.has(key), open => {
        if (open) advancedRules.add(key);
        else advancedRules.delete(key);
      }, node('div', { className: 'rbo-grid' }, ...options));
      return [
        node('div', { className: 'rbo-rule-part' }, node('h4', { textContent: 'What are you scoring?' }),
          node('div', { className: 'rbo-grid' }, field('Rule name', focusKey(editName(stat), key + '-name')),
            ...calculation)),
        node('div', { className: 'rbo-rule-part' }, node('h4', { textContent: 'Find the source data' }),
          ...sourceControls(stat.source, stat, key)),
        node('div', { className: 'rbo-rule-part' }, node('h4', { textContent: 'Set the points' }),
          node('div', { className: 'rbo-grid' }, ...scoring),
          muted(stat.scoring === 'award' ? 'The bonus or penalty applies once per person. The lowest overall score wins.' :
            'With 1 point per rank, first place adds 1 point and second place adds 2 points.')),
        advanced
      ];
    }

    function statSection() {
      const section = node('section', { className: 'rbo-editor-section' });
      const add = focusKey(button('Add scoring rule', () => {
        const stat = core.createStat(sourceDefaults());
        config.stats.push(stat);
        for (const team of config.teams) team.statIds.push(stat.id);
        openCards.add(stat.id);
        notify();
        render(stat.id + '-name');
      }), 'rbo-add-stat');
      section.append(node('div', { className: 'rbo-editor-head' }, node('div', {}, stepHeading('Scoring rules'),
        muted('Choose one measure per rule, where to find it, and how it earns points.')), add));
      const cards = node('div', { className: 'rbo-rule-list' });
      for (const stat of config.stats) {
        const remove = () => {
          config.stats = config.stats.filter(item => item.id !== stat.id);
          for (const team of config.teams) team.statIds = team.statIds.filter(statId => statId !== stat.id);
          openCards.delete(stat.id);
          advancedRules.delete(stat.id);
          notify();
          render('rbo-add-stat');
        };
        cards.append(detail(stat, stat.id, 'Rule', stat.source, () => statRules(stat), remove));
      }
      section.append(cards);
      return section;
    }

    function assignmentSection() {
      const section = node('section', { className: 'rbo-editor-section' }, stepHeading('Assign rules to teams'));
      if (!config.teams.length || !config.stats.length) {
        section.append(muted('Add at least one team and one scoring rule to make assignments.'));
        return section;
      }

      const selectedTeam = config.teams.find(team => team.id === editorState.teamId) ?? config.teams[0];
      const teamName = ownerName(selectedTeam, 'team');
      const teamPicker = focusKey(choices(config.teams.map((team, index) => [team.id, ownerName(team, 'Team ' + (index + 1))]),
        selectedTeam.id, value => {
          editorState.teamId = value;
          render('rbo-assignment-team');
        }), 'rbo-assignment-team');
      const count = node('span', { className: 'rbo-muted' });
      count.setAttribute('aria-live', 'polite');
      const checks = [];
      const ruleIds = config.stats.map(stat => stat.id);
      const all = checkbox(false, value => {
        selectedTeam.statIds = value ? [...ruleIds] : [];
        for (const control of checks) control.checked = value;
        syncSelection();
        notify();
      }, 'Apply all rules to ' + teamName);

      function syncSelection() {
        const included = checks.filter(control => control.checked).length;
        all.checked = included === ruleIds.length;
        all.indeterminate = included > 0 && !all.checked;
        count.textContent = included + ' of ' + ruleIds.length + ' rules selected';
      }

      const list = node('div', { className: 'rbo-assignment-list' });
      for (const [index, stat] of config.stats.entries()) {
        const name = ownerName(stat, 'Rule ' + (index + 1));
        const control = checkbox(selectedTeam.statIds.includes(stat.id), value => {
          selectedTeam.statIds = value ? [...selectedTeam.statIds, stat.id] : selectedTeam.statIds.filter(id => id !== stat.id);
          syncSelection();
          notify();
        }, 'Apply ' + name + ' to ' + teamName);
        checks.push(control);
        list.append(node('label', { className: 'rbo-check rbo-assignment-option' }, control,
          node('span', { textContent: name })));
      }
      syncSelection();
      section.append(muted('Pick a team, then check each rule that counts toward its rankings.'),
        field('Team', teamPicker),
        node('fieldset', { className: 'rbo-panel rbo-assignment-panel' },
          node('legend', { textContent: 'Scoring rules for ' + teamName }),
          node('div', { className: 'rbo-assignment-toolbar' },
            node('label', { className: 'rbo-check' }, all, node('span', { textContent: 'Select all rules' })), count),
          list));
      return section;
    }

    for (const owner of [...config.teams, ...config.stats]) owner.source = sourceDefaults(owner.source);
    if (config.authority) config.authority = sourceDefaults(config.authority);

    function navigate(step) {
      if (step === editorState.step) return;
      editorState.step = step;
      render('rbo-editor-heading');
    }

    function render(key) {
      nameBindings.clear();
      focusTargets.clear();
      dateMappings.clear();
      const current = editorState.step;
      const nav = node('nav', { className: 'rbo-editor-steps' });
      nav.setAttribute('aria-label', 'Rule set steps');
      for (const [index, step] of steps.entries()) {
        const control = button(step.label, () => navigate(index), 'rbo-editor-step');
        control.id = 'rbo-editor-' + step.key;
        if (index === current) control.setAttribute('aria-current', 'step');
        nav.append(control);
      }

      const actions = node('div', { className: 'rbo-editor-step-actions' });
      if (current > 0) actions.append(button('Back to ' + steps[current - 1].label, () => navigate(current - 1)));
      if (current + 1 < steps.length) {
        actions.append(button('Continue to ' + steps[current + 1].label, () => navigate(current + 1), 'rbo-primary'));
      } else if (onSave) {
        const save = button('Save rule set', onSave, 'rbo-primary');
        save.id = 'rbo-editor-save';
        actions.append(save);
      }
      const sections = [teamSection, statSection, assignmentSection];
      container.replaceChildren(nav, sections[current](), actions);
      if (key) focusTargets.get(key)?.focus();
    }

    render();
  }

  root.RetailBackOfficeEditor = { mount };
})(globalThis);

