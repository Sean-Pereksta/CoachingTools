(function (root) {
  'use strict';

  const mounted = new WeakMap();
  const sheetSizes = new WeakMap();
  const fieldCatalog = new WeakMap();
  const PAGE_ROWS = 16;
  const PAGE_COLUMNS = 8;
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

  function mount(container, { config, workbooks = [], stored = {}, onChange, onLoadStored } = {}) {
    const core = root.RetailBackOfficeCore;
    const sources = root.RetailBackOfficeSources;
    const usableBooks = workbooks.filter(book => book.sheets.length);
    const storedSamples = { ...stored };
    const storedStatus = new Map();
    const openCards = mounted.get(container) ?? new Set([config.teams[0]?.id, config.stats[0]?.id].filter(Boolean));
    mounted.set(container, openCards);
    const sourceVariants = new WeakMap();
    const nameBindings = new Map();
    const focusTargets = new Map();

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

    function fieldSpecs(owner) {
      const specs = [['name', 'Representative names']];
      if (owner) {
        if (owner.calculation === 'value') specs.push(['value', 'Value']);
        if (owner.calculation === 'ratio') specs.push(['numerator', 'Numerator'], ['denominator', 'Denominator']);
        if (owner.calculation === 'contains') specs.push(['text', 'Text to check']);
        if (owner.dateMode !== 'none' || owner.aggregate === 'latest' &&
          (owner.calculation === 'value' || owner.calculation === 'ratio')) specs.push(['date', 'Date']);
      }
      return specs;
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
      const modes = [['cell', 'Start at a cell'], ['header', 'Find a header']];
      if (!isName) modes.push(['column', 'Column aligned to name rows']);
      const modeControl = focusKey(choices(modes, mode, next => {
        const nextLocator = next === 'column' ? '' : {
          mode: next, cell: locator.cell ?? '', range: locator.range ?? '', header: locator.header ?? '',
          headerMatch: locator.headerMatch ?? 'exact', stop: isName || next === 'header' ? 'blank' : 'sheet',
          count: locator.count ?? 30
        };
        patch(source.fields, key, nextLocator, modeKey);
      }), modeKey);

      function update(part, value, refreshKey) {
        locator.stop ??= stop;
        locator[part] = value;
        patch(source.fields, key, locator, refreshKey);
      }

      function picker(part) {
        const label = part === 'range' ? 'Pick range' : 'Pick cell';
        const control = focusKey(button(label, () => openPicker(container, usableBooks, source, locator[part],
          part === 'range', control, (value, book, sheet) => {
            if (!source.workbookContains.trim()) source.workbookContains = filenameStem(book.name);
            if (!source.sheetName.trim()) source.sheetName = sheet.name;
            update(part, value, pickerKey);
          })), pickerKey);
        control.disabled = !usableBooks.length;
        if (control.disabled) control.title = 'Upload a sample workbook to use the cell picker.';
        control.setAttribute('aria-label', label + ' for ' + labelForPicker(key));
        return control;
      }

      function labelForPicker(fieldKey) {
        return fieldKey === 'name' ? 'representative names' : label.toLowerCase();
      }

      const controls = [field('Find data by', modeControl)];
      if (columnOnly) {
        controls.push(field('Column letter', input(raw, value => patch(source.fields, key, value.toUpperCase()),
          { placeholder: 'B', maxLength: 4 }), 'Read this column on each representative’s row.'));
      } else {
        const example = isName ? 'A2' : 'B2';
        if (header) {
          controls.push(pairedInput('Search within',
            input(locator.range, value => update('range', value), { placeholder: 'A1:Z30' }), picker('range')));
          controls.push(field('Header text', input(locator.header, value => update('header', value),
            { placeholder: isName ? 'Representative' : label })));
          controls.push(field('Header match', choices([['exact', 'Equals'], ['contains', 'Contains']],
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

      return node('fieldset', { className: 'rbo-column-rule' },
        node('legend', { textContent: label }), node('div', { className: 'rbo-grid' }, ...controls));
    }

    function workbookControls(source, stat, id) {
      const matchedBooks = usableBooks.filter(book => matchesWorkbook(book, source));
      const examples = (matchedBooks.length ? matchedBooks : usableBooks).flatMap(book => book.sheets.map(sheet => sheet.name));
      const basename = withSuggestions(input(source.workbookContains,
        value => patch(source, 'workbookContains', value), { placeholder: 'Retail Roster' }),
      usableBooks.map(book => filenameStem(book.name)));
      const sheetName = withSuggestions(input(source.sheetName, value => patch(source, 'sheetName', value),
        { placeholder: 'Roster' }), examples);

      return [
        node('div', { className: 'rbo-grid' },
          field('Workbook name contains', basename, 'Use a stable part of the file name.'),
          field('Worksheet name match', choices([['exact', 'Equals'], ['contains', 'Contains']],
            source.sheetMode, value => patch(source, 'sheetMode', value))),
          field('Worksheet name or phrase', sheetName)),
        ...(!usableBooks.length ? [muted('Upload a sample workbook above to browse worksheets and select cells.')] : []),
        ...fieldSpecs(stat).map(([key, label]) => workbookField(source, key, label, id))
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
      return fieldSpecs(stat).map(([key, label]) => {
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
      const dataset = focusKey(choices([['', 'Choose a stored dataset'], ...selection], source.dataset,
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
        node('div', { className: 'rbo-grid' }, field('Stored dataset', dataset),
          field('Optional table name match', mode),
          field('Optional table name or phrase', suggestedSheets)),
        node('div', { className: 'rbo-actions' }, load, status), columns
      ];
    }

    function sourceControls(source, stat, id) {
      if (!stat) return workbookControls(source, stat, id);
      const kindKey = id + '-kind';
      const kind = focusKey(choices([['workbook', 'Uploaded workbook'], ['stored', 'Stored CoachTools data']],
        source.kind, value => {
          const variants = sourceVariants.get(source) ?? {};
          variants[source.kind] = { fields: source.fields, sheetName: source.sheetName, sheetMode: source.sheetMode };
          sourceVariants.set(source, variants);
          Object.assign(source, { kind: value, fields: {}, sheetName: '', sheetMode: 'exact' }, variants[value]);
          notify();
          render(kindKey);
        }), kindKey);
      return [
        node('div', { className: 'rbo-grid' }, field('Data source', kind)),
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
      section.append(node('div', { className: 'rbo-editor-head' }, node('h3', { textContent: 'Team rosters' }), add));
      if (!config.teams.length) {
        section.append(muted('Add a team for each roster of representatives you want to rank together.'));
      }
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
      section.append(cards);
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
        field('Authoritative names', focusKey(select, 'rbo-authority'),
          'Preferred spelling and display names come from this source.'),
        node('label', { className: 'rbo-check' }, focusKey(normalize, 'rbo-normalize'),
          node('span', { textContent: 'Normalize name order, punctuation, and capitalization' }))
      ];
      if (config.normalizeNames !== false) {
        controls.push(numberField('Maximum difference for suggested names (%)', config, 'maxDifference',
          { min: 0, max: 100, step: 1 }));
      }
      return node('section', { className: 'rbo-editor-section' },
        node('h3', { textContent: 'Name matching' }),
        node('div', { className: 'rbo-grid' }, ...controls),
        config.authority && node('div', { className: 'rbo-rule-body' },
          ...sourceControls(config.authority, null, 'authority')));
    }


    function statRules(stat) {
      const key = stat.id;
      const calculations = [
        ['value', 'Read a numeric column'],
        ['ratio', 'Divide two columns row by row'],
        ['contains', 'Count text matches'],
        ['count', 'Count records']
      ];
      const aggregates = [
        ['average', 'Average'], ['sum', 'Sum'], ['latest', 'Latest dated value'], ['min', 'Lowest value'], ['max', 'Highest value']
      ];
      const dateModes = [['none', 'No date filter'], ['run', 'Choose dates when running'], ['fixed', 'Use saved dates']];
      const selector = (label, property, options) => {
        const selectKey = key + '-' + property;
        return field(label, focusKey(choices(options, stat[property],
          value => patch(stat, property, value, selectKey)), selectKey));
      };
      const calculation = [
        selector('How to calculate this stat', 'calculation', calculations),
        selector('Date filter', 'dateMode', dateModes)
      ];
      if (stat.calculation === 'value' || stat.calculation === 'ratio') {
        calculation.push(selector('If a representative has multiple rows', 'aggregate', aggregates),
          selector('Display values as', 'format', [['auto', 'Automatic'], ['number', 'Number'], ['percent', 'Percentage']]));
      }
      if (stat.dateMode === 'fixed') {
        calculation.push(field('From date', input(stat.startDate, value => patch(stat, 'startDate', value), { type: 'date' })),
          field('Through date', input(stat.endDate, value => patch(stat, 'endDate', value), { type: 'date' })));
      }
      if (stat.calculation === 'contains') {
        const phrases = node('textarea', { value: stat.phrases ?? '', rows: 2,
          placeholder: '"Coaching complete" "Follow-up logged"' });
        phrases.addEventListener('input', () => patch(stat, 'phrases', phrases.value));
        calculation.push(field('Words or phrases to count', phrases,
          'Put each word or phrase in quotes. A row counts once if any phrase matches.'));
      }

      const missing = selector('If a representative has no value', 'missing',
        [['ignore', 'Leave the score unchanged'], ['penalty', 'Increase the overall score']]);
      const scoring = [selector('Scoring method', 'scoring',
        [['rank', 'Rank within each team'], ['award', 'Award points at a threshold']])];
      if (stat.scoring === 'award') {
        const rateHint = stat.format === 'percent' || stat.calculation === 'ratio' ?
          'Use a decimal for a rate, such as 0.85 for 85%.' : undefined;
        scoring.push(numberField('Trigger at or above this value', stat, 'awardThreshold', { step: 'any' }, rateHint),
          selector('Points effect', 'awardEffect', [['bonus', 'Bonus — lower the overall score'],
            ['penalty', 'Penalty — raise the overall score']]),
          numberField('Threshold points', stat, 'awardPoints', { min: 0, step: 'any' }));
      } else {
        scoring.push(selector('Best value', 'direction', [['high', 'Highest'], ['low', 'Lowest']]),
          numberField('Points per rank', stat, 'rankMultiplier', { min: 0, step: 'any' }));
      }
      scoring.push(missing);
      if (stat.missing === 'penalty') {
        scoring.push(numberField('Points added for a missing value', stat, 'missingPoints', { min: 0, step: 'any' }));
      }

      return [
        field('Stat name', focusKey(editName(stat), key + '-name')),
        node('div', { className: 'rbo-grid' }, ...calculation),
        ...sourceControls(stat.source, stat, key),
        node('fieldset', { className: 'rbo-column-rule' }, node('legend', { textContent: 'Points' }),
          node('div', { className: 'rbo-grid' }, ...scoring),
          muted(stat.scoring === 'award' ? 'Threshold points apply once per representative. The lowest overall score wins.' :
            'Rank points are added to the total. With 1 point per rank, first place adds 1, second adds 2, and so on.'))
      ];
    }

    function statSection() {
      const section = node('section', { className: 'rbo-editor-section' });
      const add = focusKey(button('Add stat', () => {
        const stat = core.createStat(sourceDefaults());
        config.stats.push(stat);
        for (const team of config.teams) team.statIds.push(stat.id);
        openCards.add(stat.id);
        notify();
        render(stat.id + '-name');
      }), 'rbo-add-stat');
      section.append(node('div', { className: 'rbo-editor-head' }, node('h3', { textContent: 'Stats and points' }), add));
      if (!config.stats.length) section.append(muted('Add stats from uploaded workbooks or data already saved in CoachTools.'));
      const cards = node('div', { className: 'rbo-rule-list' });
      for (const stat of config.stats) {
        const remove = () => {
          config.stats = config.stats.filter(item => item.id !== stat.id);
          for (const team of config.teams) team.statIds = team.statIds.filter(statId => statId !== stat.id);
          openCards.delete(stat.id);
          notify();
          render('rbo-add-stat');
        };
        cards.append(detail(stat, stat.id, 'Stat', stat.source, () => statRules(stat), remove));
      }
      section.append(cards);
      return section;
    }

    function matrixSection() {
      const section = node('section', { className: 'rbo-editor-section' },
        node('h3', { textContent: 'Stats by team' }));
      if (!config.teams.length || !config.stats.length) {
        section.append(muted('Add a team and a stat to choose which stats apply to each team.'));
        return section;
      }

      const teamControls = new Map();
      function updateAll(team, control) {
        const included = team.statIds.length;
        control.checked = included === config.stats.length;
        control.indeterminate = included > 0 && included < config.stats.length;
      }

      const headings = node('tr', {}, node('th', { scope: 'col', textContent: 'Stat' }));
      for (const team of config.teams) {
        const checks = [];
        const all = checkbox(false, value => {
          team.statIds = value ? config.stats.map(stat => stat.id) : [];
          for (const check of checks) check.checked = value;
          notify();
        }, 'Apply all stats for ' + ownerName(team, 'team'));
        updateAll(team, all);
        teamControls.set(team.id, { all, checks });
        headings.append(node('th', { scope: 'col' },
          nameView(team, node('span', {}), 'Team'),
          node('label', { className: 'rbo-check rbo-bulk' }, all, node('span', { textContent: 'All' }))));
      }

      const rows = config.stats.map(stat => {
        const heading = nameView(stat, node('th', { scope: 'row' }), 'Stat');
        const cells = config.teams.map(team => {
          const { all, checks } = teamControls.get(team.id);
          const on = checkbox(team.statIds.includes(stat.id), value => {
            team.statIds = value ? [...team.statIds, stat.id] : team.statIds.filter(id => id !== stat.id);
            updateAll(team, all);
            notify();
          }, 'Apply ' + ownerName(stat, 'stat') + ' to ' + ownerName(team, 'team'));
          checks.push(on);
          return node('td', {}, on);
        });
        return node('tr', {}, heading, ...cells);
      });
      const table = node('table', {}, node('thead', {}, headings), node('tbody', {}, ...rows));
      section.append(muted('Only checked stats count toward a team’s rankings.'),
        node('div', { className: 'rbo-table-wrap', tabIndex: 0 }, table));
      return section;
    }

    for (const owner of [...config.teams, ...config.stats]) owner.source = sourceDefaults(owner.source);
    if (config.authority) config.authority = sourceDefaults(config.authority);

    function render(key) {
      nameBindings.clear();
      focusTargets.clear();
      container.replaceChildren(teamSection(), matchingSection(), statSection(), matrixSection());
      if (key) focusTargets.get(key)?.focus();
    }

    render();
  }

  root.RetailBackOfficeEditor = { mount };
})(globalThis);

