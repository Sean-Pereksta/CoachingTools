import { guidedLookupDefaults, guidedLookupSummary, pickedHeading } from './guided-lookup.mjs';
import { columnLetter } from './xlsx-address.mjs';

const savedCatalog = new WeakMap();
const clean = value => String(value ?? '').trim();
const headingKey = name => name.normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();

function catalogFor(provider) {
  let state = savedCatalog.get(provider);
  if (!state) {
    state = { files: null, headers: new Map(), task: null };
    savedCatalog.set(provider, state);
  }
  return state;
}

function loadCatalog(provider, state) {
  if (!state.task) state.task = Promise.resolve().then(() => provider.catalog()).then(files => {
    state.files = files;
    state.headers.clear();
    return files;
  }).finally(() => { state.task = null; });
  return state.task;
}

function namesFromSteps(steps) {
  return steps.filter(step => step.enabled !== false).flatMap(step => {
    const p = step.params || {};
    if (['request-file', 'create-workbook', 'combine-workbooks'].includes(step.action)) return [p.alias];
    if (step.action === 'rename-workbook') return [p.newAlias || p.name];
    return [p.book, p.destinationBook, p.outputBook];
  }).filter(Boolean);
}

function columnsFromSample(sample, rowNumber) {
  if (!sample) return [];
  const row = Math.max(1, Number(rowNumber) || 1);
  const headings = Array.from({ length: sample.cols }, (_, index) => clean(sample.value(row, index + 1)));
  const duplicates = new Map();
  for (const name of headings) {
    const key = headingKey(name);
    duplicates.set(key, (duplicates.get(key) || 0) + 1);
  }
  return headings.map((name, index) => {
    const letter = columnLetter(index + 1);
    const unique = name && duplicates.get(headingKey(name)) === 1;
    return { name, letter, value: unique ? pickedHeading(name) : '#' + letter };
  });
}

function registryColumns(columns) {
  return (columns || []).map(column => ({
    name: column.header || column.label,
    letter: column.letter || column.id,
    value: column.ref ?? column.id,
  }));
}

export function guidedLookupEditor(step, {
  node, btn, field, mutate, textControl, earlierSteps = [], samples = [], savedDataSource, pickSample, checkMatches,
  refresh,
}) {
  const p = { ...guidedLookupDefaults, ...step.params };
  const summary = node('p', { class: 'muted', role: 'status' }, guidedLookupSummary(p));
  const asList = (...values) => values.flat(Infinity).filter(Boolean);
  const result = () => { summary.textContent = guidedLookupSummary(step.params); };
  const apply = (patch, repaint = true) => {
    mutate(() => Object.assign(step.params, patch), { repaint });
    if (!repaint) result();
  };
  const input = (value, change, options = {}) => textControl
    ? textControl(value, change, options)
    : node(options.multiline ? 'textarea' : 'input', {
      type: options.multiline ? '' : options.type || 'text', value: value ?? '', placeholder: options.placeholder,
      min: options.min, max: options.max, list: options.list,
      onchange: event => change(event.currentTarget.value),
    });
  const sourceInputs = ['book', 'sheet', 'statsBook', 'statsSheet', 'reportHeaderRow', 'statsHeaderRow', 'sourceId', 'sourceSheet'];
  const edit = (key, options = {}) => input(p[key], value => {
    if (textControl) {
      step.params[key] = value;
      result();
    } else apply({ [key]: value }, false);
  }, sourceInputs.includes(key) ? { ...options, onRefresh: refresh } : options);
  const choice = (value, options, change) => {
    const select = node('select', { onchange: event => change(event.currentTarget.value) },
      options.map(([key, name]) => node('option', { value: key, selected: key === value }, name)));
    select.value = value ?? '';
    return select;
  };
  const checkbox = (key, label) => node('label', { class: 'check-inline' },
    node('input', { type: 'checkbox', class: 'forge-checkbox', checked: Boolean(p[key]),
      onchange: event => apply({ [key]: event.currentTarget.checked }) }),
    label);
  const disclosure = (label, id, ...children) => node('details', {
    class: 'config-disclosure', dataset: { configDisclosure: 'lookup-' + id },
  }, node('summary', {}, label), ...asList(children));
  const group = (title, ...children) => node('fieldset', { class: 'workflow-rows' },
    node('legend', {}, title), ...asList(children));

  const allBooks = [...new Set([...namesFromSteps(earlierSteps), ...samples.map(sample => sample.book), p.book, p.statsBook].filter(Boolean))];
  const currentSheet = (book, sheet) => samples.find(sample => (!book || sample.book === book) && (!sheet || sample.name === sheet));
  const reportColumns = columnsFromSample(currentSheet(p.book, p.sheet), p.reportHeaderRow);
  const statsColumns = columnsFromSample(currentSheet(p.statsBook || p.book, p.statsSheet), p.statsHeaderRow);

  function workbookPicker(key, label, fallback) {
    const selected = p[key] || '';
    const options = [['', fallback], ...allBooks.map(book => [book, book])];
    return [
      allBooks.length && field(label, choice(selected, options, book => apply({
        [key]: book, [key === 'book' ? 'sheet' : 'statsSheet']: '',
      }))),
      (!allBooks.length || selected && !allBooks.includes(selected))
        ? field(label, edit(key, { placeholder: fallback }))
        : disclosure('Type a workbook name', key + '-manual', field(label, edit(key))),
    ];
  }

  function worksheetPicker(key, label, book) {
    const names = [...new Set(samples.filter(sample => !book || sample.book === book).map(sample => sample.name))];
    const selected = p[key] || '';
    if (selected && !names.includes(selected)) names.push(selected);
    if (names.length > 1 || (names.length && !selected)) {
      return [
        field(label, choice(selected, [['', 'First sheet'], ...names.map(name => [name, name])], value => apply({ [key]: value }))),
        disclosure('Type a sheet name', key + '-manual', field(label, edit(key, { placeholder: 'First sheet' }))),
      ];
    }
    return field(label, edit(key, { placeholder: 'First sheet' }));
  }

  function sampleColumnButton(label, target, save, bookDefault) {
    if (!pickSample) return null;
    return btn(label, () => pickSample({
      bookDefault, allowWording: target !== 'output',
      apply: ({ mode, book, sheet, selection, wordingCell, wording }) => {
        if (mode === 'find' && wording && target !== 'output') {
          save(pickedHeading(wording), book, sheet, wordingCell.row);
          return;
        }
        const address = selection.address.split(':')[0];
        const keepRange = target === 'report' || target === 'stats';
        const first = target === 'output' ? columnLetter(selection.left) : keepRange ? selection.address : address;
        save(first, book, sheet, Math.max(1, selection.top - 1));
      },
    }), { tone: 'subtle' });
  }

  function columnEditor(label, value, set, { columns = [], fallback = 'Heading or column letter', sample, sampleName } = {}) {
    const known = columns.find(column => column.value === value
      || value && column.letter.toLowerCase() === String(value).toLowerCase());
    const controls = [];
    if (columns.length) {
      const selected = known?.value || value || '';
      const options = columns.map(column => [column.value,
        column.name && column.name !== column.letter ? column.name + ' (' + column.letter + ')' : column.letter]);
      if (value && !known) options.push([value, value]);
      const picker = choice(selected, [], set);
      const display = (query = '') => {
        const matches = options.filter(([, name]) => name.toLowerCase().includes(query.toLowerCase()));
        const visible = matches.slice(0, 100);
        if (selected && !visible.some(([key]) => key === selected)) {
          visible.unshift(options.find(([key]) => key === selected));
        }
        picker.replaceChildren(node('option', { value: '' }, 'Choose a column'), ...visible.map(([key, name]) =>
          node('option', { value: key }, name)));
        picker.value = selected;
      };
      display();
      if (options.length > 100) {
        controls.push(field('Search headings', node('input', { type: 'search', oninput: event => display(event.currentTarget.value.trim()) })));
      }
      controls.push(field(label, picker));
      controls.push(disclosure('Type a heading or cell address', 'address-' + (sampleName || label), field(label,
        input(known?.name || value, next => set(next, false), { placeholder: fallback }))));
    } else {
      controls.push(field(label, input(value, next => set(next, false), { placeholder: fallback })));
    }
    if (sample) controls.push(sample);
    return controls;
  }

  function setParam(key, value, repaint = true) {
    if (repaint) apply({ [key]: value });
    else if (!textControl) apply({ [key]: value }, false);
    else {
      step.params[key] = value;
      result();
    }
  }

  const report = group('Where are the names or IDs on your report?',
    workbookPicker('book', 'Your workbook', 'Use the workbook from this flow'),
    worksheetPicker('sheet', 'Your report sheet', p.book),
    columnEditor('Column with names or IDs', p.reportKey, (value, repaint) => setParam('reportKey', value, repaint), {
      columns: reportColumns, fallback: 'Agent Name or A2',
      sample: sampleColumnButton('Pick from a sample workbook', 'report', (reportKey, book, sheet, reportHeaderRow) => {
        apply({ reportKey, book, sheet, reportHeaderRow });
      }, p.book || allBooks[0] || 'Report'),
    }),
    disclosure('Report heading row', 'report-heading', field('Row with column headings', edit('reportHeaderRow', { type: 'number', min: 1, max: 1048575 }),
      'If the headings are on row 5, enter 5. An address like A6 starts at that cell.')),
  );

  const locations = [['worksheet', 'An Excel worksheet'], ['saved', 'Saved CoachingTools data']];
  const sourceType = field('Get stats from', choice(p.statsType, locations, statsType => apply({ statsType })));
  const savedGroup = node('div', { class: 'saved-data-field' });
  const advancedGroup = node('div', {});
  const outputsGroup = node('div', {});
  function placeColumns(columns, isSaved) {
    const statsColumn = (label, key, sample = false) => columnEditor(label, p[key], (value, repaint) => setParam(key, value, repaint), {
      columns,
      fallback: isSaved ? 'Header or column letter' : 'Rep Name or B2',
      sample: sample && !isSaved && sampleColumnButton('Pick from a sample workbook', 'stats', (value, statsBook, statsSheet, statsHeaderRow) => {
        apply({ [key]: value, statsBook, statsSheet, statsHeaderRow });
      }, p.statsBook || p.book || allBooks[0] || 'Stats'),
    });
    const settings = [
      field('If several stats rows match', choice(p.repeated, [
        ['review', 'Leave them blank and flag them'], ['latest', 'Use the newest by date'],
        ['first', 'Use the first row'], ['combine', 'Combine rows for the same person'],
      ], repeated => apply({ repeated }))),
      field('Which dates should count?', choice(p.dateMode, [
        ['none', 'All dates'], ['range', 'A date range'], ['last-days', 'The last N days'],
      ], dateMode => apply({ dateMode }))),
      (p.repeated === 'latest' || p.dateMode !== 'none') && statsColumn('Date column in the stats', 'dateColumn'),
      p.dateMode === 'range' && [
        field('From', edit('startDate', { placeholder: 'YYYY-MM-DD or {{dates.start}}' })),
        field('Through', edit('endDate', { placeholder: 'YYYY-MM-DD or {{dates.end}}' })),
      ],
      p.dateMode === 'last-days' && field('Days including today', edit('lastDays', { type: 'number', min: 1, max: 36600 })),
      field('Compare names', choice(p.nameFormat, [
        ['same', 'Ignore capital letters and extra spaces'], ['switch', 'Also match Last, First to First Last'],
      ], nameFormat => apply({ nameFormat }))),
      columnEditor('Second match column in your report (optional)', p.reportKey2,
        (value, repaint) => setParam('reportKey2', value, repaint), { columns: reportColumns }),
      statsColumn('Second match column in the stats (optional)', 'statsKey2'),
      node('small', { class: 'muted' }, 'Use a second match column, such as Agent ID, when different people share a name.'),
      field('Name for results used in later steps', edit('matchResult', { placeholder: guidedLookupDefaults.matchResult }),
        'A decision later in the flow can use the number of missing matches or other issues.'),
    ];
    advancedGroup.replaceChildren(disclosure('Dates, repeated names, and matching options', 'matching-options', settings));
    outputsGroup.replaceChildren(outputControls(columns, isSaved));
    return statsColumn('Column with the same names or IDs', 'statsKey', true);
  }

  function outputControls(columns, isSaved) {
    const outputs = Array.isArray(p.outputs) ? p.outputs : guidedLookupDefaults.outputs;
    const entries = outputs.map((output, index) => {
      if (!output || typeof output !== 'object') output = guidedLookupDefaults.outputs[0];
      const mode = output.mode || 'copy';
      const update = (key, value, repaint = true) => {
        const records = (Array.isArray(step.params.outputs) ? step.params.outputs : outputs).slice();
        records[index] = { ...records[index], [key]: value };
        if (repaint) apply({ outputs: records });
        else {
          step.params.outputs = records;
          result();
        }
      };
      const text = (key, options) => input(output[key], next => update(key, next, !textControl), options);
      const from = (key, label) => columnEditor(label, output[key],
        (value, repaint) => update(key, value, repaint), { columns, sampleName: index + '-' + key });
      const format = field('Show values as', choice(output.format || '', [
        ['', mode === 'copy' && !isSaved ? 'Same as the stats' : 'Automatic'], ['number', 'Number with two decimal places'],
        ['integer', 'Whole number'], ['percent', 'Percentage'],
      ], value => update('format', value)));
      const copyThen = mode === 'copy' && [
        from('column', 'Column to copy'),
        p.repeated === 'combine' && field('For repeated rows', choice(output.aggregate || '', [
          ['', 'Choose how to combine'], ['sum', 'Add the values'], ['average', 'Average the values'], ['first', 'Use the first value'],
        ], value => update('aggregate', value))),
      ];
      const mathThen = mode === 'math' && [
        from('left', 'First stats column'),
        field('Calculation', choice(output.operator || '', [
          ['', 'Choose how to calculate'], ['add', 'Add'], ['subtract', 'Subtract'], ['multiply', 'Multiply'], ['divide', 'Divide'],
        ], value => update('operator', value))),
        from('right', 'Second stats column'),
        p.repeated === 'combine' && node('small', { class: 'muted' }, 'Excel Forge totals each stats column across the matching rows, then does the calculation.'),
      ];
      const expressionThen = mode === 'expression' && [
        columns.length && field('Insert a stats column', choice('', [['', 'Choose a column'], ...columns.map(column => [
          column.value.startsWith('header:') && !String(column.name).includes(']') ? column.name : '#' + column.letter,
          column.name && column.name !== column.letter ? column.name + ' (' + column.letter + ')' : column.letter,
        ])], value => {
          if (value) update('expression', clean(output.expression) + '[' + value + ']');
        })),
        field('Your calculation', text('expression', { multiline: true, placeholder: '[Cash Appointments] / [Consumer Opportunities]' }),
          'Put stats headings in brackets. For a column letter, use [#D].'),
        p.repeated === 'combine' && field('For repeated rows', choice(output.aggregate || '', [
          ['', 'Leave the calculation blank'], ['sum', 'Total each stats column before calculating'],
        ], value => update('aggregate', value))),
      ];
      return group(output.name || 'New column ' + (index + 1),
        field('How to get the value', choice(mode, [
          ['copy', 'Copy a column'], ['math', 'Calculate from two columns'], ['expression', 'Write a calculation'],
        ], value => update('mode', value))),
        copyThen, mathThen, expressionThen,
        field(mode === 'copy' ? 'New heading (optional)' : 'New heading', text('name', { placeholder: mode === 'copy' ? 'Use the stats heading' : 'Cash Appointment Rate' })),
        format,
        outputs.length > 1 && btn('Remove column', () => apply({ outputs: outputs.filter((_, position) => position !== index) }), { tone: 'subtle' }),
      );
    });
    return group('What should we add to your report?', entries,
      btn('Add another column', () => apply({ outputs: [...outputs, { mode: 'copy', column: '', name: '' }] }), { tone: 'subtle' }));
  }

  function paintSaved() {
    if (!savedDataSource) {
      savedGroup.replaceChildren(node('p', { class: 'muted' }, 'Open Excel Forge from CoachingTools Data Manager to use saved stats.'),
        field('Saved file ID', edit('sourceId')), field('Saved sheet', edit('sourceSheet')), ...placeColumns([], true));
      return;
    }
    const state = catalogFor(savedDataSource);
    let displayed = savedGroup.querySelector('input[type="search"]')?.value || '';
    const status = node('small', { class: 'muted', role: 'status' });
    const selected = state.files?.find(file => file.id === p.sourceId);
    const available = state.headers.get(p.sourceId) || selected?.sheets;
    const chosen = (p.sourceSheet ? available?.find(sheet => sheet.id === p.sourceSheet) : available?.[0]);
    const search = node('input', { type: 'search', value: displayed, placeholder: 'Retail Weekly, Referral Weekly, and more',
      oninput: event => { displayed = event.currentTarget.value; fillFiles(); } });
    const select = node('select', { onchange: event => apply({ sourceId: event.currentTarget.value, sourceSheet: '' }) });
    const files = (state.files || []).map(file => ({
      id: file.id,
      label: [file.name || file.id, file.label !== file.name ? file.label : '', file.period, file.current === false ? 'Archived' : ''].filter(Boolean).join(' · '),
    }));
    function fillFiles() {
      const terms = displayed.toLowerCase().split(/\s+/).filter(Boolean);
      const matches = files.filter(file => terms.every(term => file.label.toLowerCase().includes(term)));
      const choices = matches.slice(0, 100);
      const current = files.find(file => file.id === p.sourceId);
      if (current && !choices.includes(current)) choices.unshift(current);
      if (!current && p.sourceId) choices.unshift({ id: p.sourceId, label: p.sourceId });
      select.replaceChildren(node('option', { value: '' }, state.files ? 'Choose a saved file' : 'Reading saved file names…'),
        ...choices.map(item => node('option', { value: item.id }, item.label)));
      select.value = p.sourceId || '';
      status.textContent = state.error || (matches.length > choices.length ? 'Search to narrow the results.' : displayed && !matches.length ? 'No matching saved files.' : '');
    }
    fillFiles();
    const refresh = btn('Refresh files', async () => {
      refresh.disabled = true;
      state.error = '';
      try { await loadCatalog(savedDataSource, state); }
      catch (error) { state.error = error.message; }
      if (savedGroup.isConnected) paintSaved();
    }, { tone: 'subtle' });
    const read = p.sourceId && !available?.length && savedDataSource.headers && btn('Read headings for this file', async () => {
      read.disabled = true;
      status.textContent = 'Reading headings.';
      try {
        state.headers.set(p.sourceId, await savedDataSource.headers(p.sourceId));
        if (savedGroup.isConnected) paintSaved();
      } catch (error) {
        status.textContent = error.message;
        read.disabled = false;
      }
    }, { tone: 'subtle' });
    const sheets = available?.length ? field('Which sheet has the stats?', choice(p.sourceSheet || '', [
      ['', 'First sheet (' + available[0].name + ')'], ...available.map(sheet => [sheet.id, sheet.name]),
      ...p.sourceSheet && !chosen ? [[p.sourceSheet, p.sourceSheet]] : [],
    ], sourceSheet => apply({ sourceSheet }))) : field('Which sheet has the stats?', edit('sourceSheet', { placeholder: 'First sheet' }));
    savedGroup.replaceChildren(...asList(field('Search saved files', search), field('Saved file', select), status, refresh, sheets, read,
      disclosure('Type a file ID', 'manual-file', field('Saved file ID', edit('sourceId'))),
      placeColumns(registryColumns(chosen?.columns), true)));
    if (!state.files && !state.error) loadCatalog(savedDataSource, state).catch(error => {
      state.error = error.message;
    }).then(() => { if (savedGroup.isConnected) paintSaved(); });
  }

  if (p.statsType === 'saved') paintSaved();
  const stats = group('Where are the stats?',
    sourceType,
    p.statsType === 'saved' ? savedGroup : [
      workbookPicker('statsBook', 'Stats workbook', 'Same workbook as your report'),
      worksheetPicker('statsSheet', 'Stats sheet', p.statsBook || p.book),
      placeColumns(statsColumns, false),
      disclosure('Stats heading row', 'stats-heading', field('Row with column headings', edit('statsHeaderRow', { type: 'number', min: 1, max: 1048575 }))),
    ]);
  const destination = group('Where should the new columns go?',
    field('First new column', edit('outputColumn', { placeholder: 'Next open column on the right' }),
      'Leave blank to add on the right, or enter a column letter. Values line up with your names.'),
    sampleColumnButton('Pick a column from a sample workbook', 'output', (outputColumn, book, sheet) => {
      apply({ outputColumn, book, sheet });
    }, p.book || allBooks[0] || 'Report'),
    checkbox('replaceFields', 'Allow replacing existing cells'),
    checkbox('reviewMatches', 'Review matches before writing each time'),
  );

  return node('div', { class: 'lookup-guided' }, report, stats, outputsGroup, destination, advancedGroup, summary,
    checkMatches && btn('Check matches', () => checkMatches(), { tone: 'primary' }));
}

