(function attachRetailBackOfficeSources(root) {
  'use strict';

  const MAX_ROWS = 1048576;
  const MAX_COLUMNS = 16384;
  const DATASETS = {
    weeklyRetail: 'Retail Weekly',
    weeklyReferral: 'Referral Weekly',
    monthlyRetail: 'Retail Monthly',
    monthlyReferral: 'Referral Monthly',
    qa: 'QA / 90-Day Evaluations',
    documentedCoaching: 'Documented Coaching',
    checklist: 'Checklist / All Items',
    compCoaching: 'Comp Coaching'
  };
  const NAME_HEADERS = new Set([
    'name', 'agent', 'agentname', 'associate', 'associatename', 'employee', 'employeename',
    'employeefullname', 'fullname', 'rep', 'repname', 'representative', 'representativename',
    'csr', 'csrname', 'ssrname', 'team member', 'teammember', 'teammembername'
  ]);
  const QA_SCORES = new Set(['score%', 'scorepct', 'score', 'qascore', 'qa%', 'evaluationscore', 'callquality']);
  const QA_IDS = ['genesysevaluationid', 'evaluationid', 'evalid', 'evaluationidentifier', 'interactionid', 'conversationid', 'contactid', 'id'];
  const CHECKLIST_IDS = ['itemid', 'checklistid', 'incidentid', 'recordid', 'id'];
  const tidy = value => String(value ?? '').trim().replace(/\s+/g, ' ');
  const lookup = value => tidy(value).normalize('NFKC').toLowerCase();
  const headerKey = value => lookup(value).replace(/[^a-z0-9%]/g, '');
  const isBlank = value => value == null || (typeof value === 'string' && value.trim() === '');

  function columnNumber(letters) {
    return Array.from(letters.toUpperCase()).reduce((column, letter) => column * 26 + letter.charCodeAt(0) - 64, 0) - 1;
  }

  function columnName(index) {
    let name = '';
    for (let column = index + 1; column > 0; column = Math.floor((column - 1) / 26)) {
      name = String.fromCharCode(65 + (column - 1) % 26) + name;
    }
    return name;
  }

  function parseCell(value) {
    const match = /^\$?([a-z]{1,3})\$?([1-9]\d{0,6})$/i.exec(tidy(value));
    if (!match) return null;
    const col = columnNumber(match[1]);
    const row = Number(match[2]) - 1;
    return row < MAX_ROWS && col < MAX_COLUMNS ? { row, col } : null;
  }

  function parseColumn(value) {
    const match = /^\$?([a-z]{1,3})$/i.exec(tidy(value));
    if (!match) return -1;
    const col = columnNumber(match[1]);
    return col < MAX_COLUMNS ? col : -1;
  }

  function width(sheet) {
    if (Number.isInteger(sheet.columnCount)) return sheet.columnCount;
    return (sheet.rows || []).reduce((maximum, row) => Math.max(maximum, row?.length || 0), 0);
  }

  async function parseWorkbook(file, xlsx = root.XLSX) {
    if (!file || typeof file.arrayBuffer !== 'function') throw new Error('Choose an Excel or CSV workbook.');
    if (!xlsx || typeof xlsx.read !== 'function') throw new Error('The Excel reader is unavailable.');
    const buffer = await file.arrayBuffer();
    const book = xlsx.read(buffer, { type: 'array', raw: true, cellDates: false });
    const date1904 = [true, 1, '1', 'true'].includes(book.Workbook?.WBProps?.date1904);
    const sheets = (book.SheetNames || []).map(name => {
      const rows = [];
      let columnCount = 0;
      const cells = book.Sheets[name] || {};
      for (const [address, cell] of Object.entries(cells)) {
        if (address.startsWith('!') || !cell || cell.t === 'e' || cell.t === 'z' || isBlank(cell.v)) continue;
        const location = parseCell(address);
        if (!location) continue;
        const { row, col } = location;
        (rows[row] ||= [])[col] = cell.v;
        columnCount = Math.max(columnCount, col + 1);
      }
      return { name, rows, columnCount, date1904 };
    });
    if (!sheets.length) throw new Error('The workbook has no worksheets.');
    return { name: file.name || 'Workbook', sheets };
  }

  function matchesLabel(label, query, mode) {
    const target = lookup(query);
    if (!target) return true;
    const actual = lookup(label);
    return mode === 'contains' ? actual.includes(target) : actual === target;
  }

  function resolveSheet(workbooks, source) {
    const candidates = (workbooks || []).filter(book => matchesLabel(book.name, source.workbookContains, 'contains'));
    if (!candidates.length) {
      const detail = tidy(source.workbookContains);
      throw new Error(detail ? 'Upload a workbook with "' + detail + '" in its filename.' : 'Upload the source workbook.');
    }
    const matches = [];
    for (const book of candidates) {
      for (const sheet of book.sheets || []) {
        if (matchesLabel(sheet.name, source.sheetName, source.sheetMode)) matches.push({ book, sheet });
      }
    }
    if (!matches.length) {
      const detail = tidy(source.sheetName);
      throw new Error('No worksheet matched ' + (detail ? '"' + detail + '"' : 'the saved selection') +
        ' in ' + candidates.map(book => book.name).join(', ') + '.');
    }
    if (matches.length > 1) {
      throw new Error('More than one worksheet matched (' +
        matches.slice(0, 6).map(({ book, sheet }) => book.name + ' / ' + sheet.name).join(', ') +
        (matches.length > 6 ? ', …' : '') + '). Refine the filename or worksheet match.');
    }
    return { ...matches[0].sheet, workbookName: matches[0].book.name };
  }

  function locateHeader(sheet, selection) {
    const ends = tidy(selection.range).split(':');
    const from = parseCell(ends[0]);
    const to = ends.length === 1 ? from : parseCell(ends[1]);
    if (ends.length > 2 || !from || !to) throw new Error('Enter a header search range such as A1:Z20.');
    if (!tidy(selection.header)) throw new Error('Enter the header text to find.');
    const firstRow = Math.min(from.row, to.row);
    const lastRow = Math.min(Math.max(from.row, to.row), sheet.rows.length - 1);
    const firstCol = Math.min(from.col, to.col);
    const lastCol = Math.max(from.col, to.col);
    let match;
    for (let row = firstRow; row <= lastRow; row += 1) {
      const cells = sheet.rows[row];
      if (!cells) continue;
      for (let col = firstCol; col <= Math.min(lastCol, cells.length - 1); col += 1) {
        if (!matchesLabel(cells[col], selection.header, selection.headerMatch)) continue;
        if (match) throw new Error('Header "' + tidy(selection.header) + '" matched more than one cell in ' + selection.range + '. Narrow the search range.');
        match = { row: row + 1, col };
      }
    }
    if (!match) throw new Error('Could not find header "' + tidy(selection.header) + '" in ' + selection.range + '.');
    return match;
  }

  function locateSelection(sheet, selection, field) {
    const rule = typeof selection === 'string' ? { cell: selection } : selection || {};
    const name = field === 'name';
    const column = !name && rule.mode !== 'header' ? parseColumn(rule.cell) : -1;
    const start = rule.mode === 'header' ? locateHeader(sheet, rule)
      : column >= 0 ? { row: 0, col: column } : parseCell(rule.cell);
    if (!start) throw new Error('Choose a starting cell such as A2.');
    if (rule.mode !== 'header' && start.col >= width(sheet)) {
      throw new Error('Column ' + columnName(start.col) + ' is outside the worksheet data.');
    }
    const stop = rule.stop || (name || rule.mode === 'header' ? 'blank' : 'sheet');
    const last = sheet.rows.length;
    let end = last;
    if (stop === 'count') {
      const count = Number(rule.count);
      if (!Number.isInteger(count) || count < 1 || count > MAX_ROWS) throw new Error('Enter a positive number of cells.');
      end = Math.min(last, start.row + count);
    } else if (stop === 'blank') {
      end = start.row;
      while (end < last && !isBlank(sheet.rows[end]?.[start.col])) end += 1;
    } else if (stop !== 'sheet') {
      throw new Error('Choose where the column should stop.');
    }
    return { ...start, end };
  }

  function extractDate(value, date1904) {
    if (!date1904 || isBlank(value)) return value;
    if (typeof value === 'number') return value + 1462;
    return typeof value === 'string' && /^\s*\d{1,5}(?:\.\d+)?\s*$/.test(value) ? Number(value) + 1462 : value;
  }

  function selectRows(sheet, selections) {
    const bounds = {};
    for (const [field, selection] of Object.entries(selections || {})) {
      try {
        bounds[field] = locateSelection(sheet, selection, field);
      } catch (error) {
        throw new Error(field + ' column in "' + sheet.name + '": ' + error.message);
      }
    }
    const names = bounds.name;
    if (!names) throw new Error('Choose the representative name column.');
    const fields = Object.entries(bounds).filter(([field]) => field !== 'name');
    const data = [];
    for (let index = names.row; index < names.end; index += 1) {
      const row = sheet.rows[index];
      const name = tidy(row?.[names.col]);
      if (!name) continue;
      const record = { name };
      for (const [field, range] of fields) {
        const value = index >= range.row && index < range.end ? row?.[range.col] : undefined;
        record[field] = field === 'date' ? extractDate(value, sheet.date1904) : value;
      }
      data.push(record);
    }
    return data;
  }

  function datasetChoices(data = root.CoachToolsData) {
    return (data?.DATASET_TYPES || Object.keys(DATASETS)).map(id => ({
      id,
      label: data?.LABELS?.[id] || DATASETS[id] || id
    }));
  }

  function inferredHeader(rows) {
    let first = -1;
    let table = -1;
    let best = -1;
    let bestScore = 0;
    for (let i = 0; i < Math.min(60, rows.length); i += 1) {
      const row = rows[i] || [];
      const cells = row.filter(value => !isBlank(value));
      if (!cells.length) continue;
      if (first < 0) first = i;
      if (table < 0 && cells.length > 1) table = i;
      const names = cells.filter(value => NAME_HEADERS.has(headerKey(value))).length;
      const score = names ? 10 + Math.min(cells.length, 8) : 0;
      if (score > bestScore) {
        best = i;
        bestScore = score;
      }
    }
    return best >= 0 ? best : table >= 0 ? table : first;
  }

  function storedHeaderIndex(sheet) {
    if (Number.isInteger(sheet.headerIndex)) return sheet.headerIndex;
    const header = sheet.header;
    if (Array.isArray(header) && header.length) {
      const expected = header.map(lookup).join('\u001f');
      const index = sheet.rows.slice(0, 60).findIndex(row => row && row.map(lookup).join('\u001f') === expected);
      if (index >= 0) return index;
    }
    return inferredHeader(sheet.rows);
  }

  function describeFields(sheet) {
    if (!sheet) return [];
    if (Array.isArray(sheet.fields)) return sheet.fields;
    const header = sheet.rows?.[storedHeaderIndex(sheet)] || [];
    const frequency = new Map();
    for (const value of header) {
      const folded = lookup(value);
      if (folded) frequency.set(folded, (frequency.get(folded) || 0) + 1);
    }
    return Array.from({ length: width(sheet) }, (_, index) => {
      const label = tidy(header[index]);
      const column = columnName(index);
      return { column, label: label || 'Column ' + column,
        value: label && frequency.get(lookup(label)) === 1 && !/^@column:/i.test(label) ? label : '@column:' + column };
    });
  }

  function storedSheet(name, rows, record, type, current, header) {
    const sheet = {
      name, rows, source: type, recordId: record.id || record.datasetId || '',
      current, importedAt: record.importedAt || '', header
    };
    sheet.headerIndex = storedHeaderIndex(sheet);
    sheet.columnCount = width(sheet);
    sheet.fields = describeFields(sheet);
    return sheet;
  }

  function ensureActive(signal) {
    if (!signal?.aborted) return;
    throw signal.reason || new DOMException('Source loading cancelled.', 'AbortError');
  }

  async function loadStored(type, options = {}) {
    const api = options.appData || root.CoachToolsAppData;
    if (!api || typeof api.get !== 'function') throw new Error('The CoachTools stored data connection is unavailable.');
    const signal = options.signal;
    ensureActive(signal);
    const record = await api.get(type, { includeRecord: true, signal });
    ensureActive(signal);
    const workbook = (record?.data || record)?.workbook;
    return (workbook?.sheets || Object.keys(workbook?.data || {})).map(name => {
      const pack = workbook.data?.[name];
      return storedSheet(name, pack?.aoa || [], record, type, true);
    });
  }

  function storedColumn(sheet, selection) {
    const requested = lookup(selection);
    if (!requested) return -1;
    const entries = describeFields(sheet);
    const index = entries.findIndex(entry => lookup(entry.value) === requested);
    if (index >= 0) return index;
    const sameLabel = entries.filter(entry => lookup(entry.label) === requested);
    if (sameLabel.length > 1) return -1;
    const fallback = parseColumn(selection);
    return fallback >= 0 && fallback < entries.length ? fallback : -1;
  }

  function qaScore(value) {
    if (isBlank(value)) return null;
    const text = tidy(value);
    let number = Number(text.replace(/,/g, '').replace(/%$/, ''));
    if (!Number.isFinite(number) || number < 0) return null;
    if (text.endsWith('%') || number > 1) number /= 100;
    return number <= 1 ? number : null;
  }

  function configuredFields(source, stat) {
    const required = ['name'];
    if (stat) {
      if (stat.calculation === 'ratio') required.push('numerator', 'denominator');
      else if (stat.calculation === 'contains') required.push('text');
      else if (stat.calculation !== 'count') required.push('value');
      if ((stat.dateMode && stat.dateMode !== 'none') || (stat.aggregate === 'latest' && ['value', 'ratio'].includes(stat.calculation))) required.push('date');
    }
    return Object.fromEntries(required.map(field => [field, source.fields?.[field]]));
  }

  function isQaScoreFieldLabel(label) {
    return QA_SCORES.has(headerKey(label));
  }

  function createReadRule(source, label, stat, dates, write) {
    const fields = configuredFields(source, stat);
    const window = stat?.dateMode === 'fixed' ? { start: stat.startDate, end: stat.endDate }
      : stat?.dateMode === 'run' ? dates : null;
    return {
      source, label, stat, fields, write, window,
      history: source.history ?? Object.prototype.hasOwnProperty.call(fields, 'date'),
      output: [], seen: new Set(), used: 0, matches: 0, issues: new Set(), outside: 0, invalid: 0
    };
  }

  function layoutForRule(rule, sheet) {
    const header = sheet.rows[sheet.headerIndex] || [];
    const columns = Object.fromEntries(Object.entries(rule.fields).map(([field, selection]) => [field, storedColumn(sheet, selection)]));
    const missing = Object.keys(columns).filter(field => columns[field] < 0);
    if (sheet.headerIndex < 0 || missing.length) {
      const invalid = missing.map(field => '"' + tidy(rule.fields[field]) + '"').join(', ');
      rule.issues.add('"' + sheet.name + '"' + (invalid ? ' has no unique column for ' + invalid : ' has no readable headers'));
      return null;
    }
    rule.used += 1;
    const headerNames = header.map(headerKey);
    const ids = sheet.source === 'qa' ? QA_IDS : sheet.source === 'checklist' ? CHECKLIST_IDS : [];
    return {
      header, columns, targets: Object.entries(columns).filter(([field]) => field !== 'name'),
      deduplicate: ids.length > 0,
      idColumn: ids.map(field => headerNames.indexOf(field)).find(index => index >= 0) ?? -1,
      convertsQa: sheet.source === 'qa' && isQaScoreFieldLabel(header[columns.value])
    };
  }

  function projectChunk(rule, layout, rows, start, core) {
    const { columns, header, targets, idColumn, deduplicate, convertsQa } = layout;
    for (let index = start; index < rows.length; index += 1) {
      const row = rows[index];
      const name = tidy(row?.[columns.name]);
      if (!name || lookup(name) === lookup(header[columns.name])
          || /^(?:(?:grand\s+)?totals?|subtotals?|all reps)$/i.test(name)) continue;
      const id = tidy(row[idColumn]);
      if (id && deduplicate) {
        const key = 'id:' + core.normalizeName(name) + ':' + id;
        if (rule.seen.has(key)) continue;
        rule.seen.add(key);
      }
      const date = columns.date >= 0 ? core.normalizeDate(row[columns.date]) : '';
      if (rule.window || columns.date >= 0) {
        if (!date) {
          rule.invalid += 1;
          continue;
        }
        if (rule.window && (date < rule.window.start || date > rule.window.end)) {
          rule.outside += 1;
          continue;
        }
      }
      if (deduplicate && !id) {
        const key = 'row:' + JSON.stringify(header.map((label, column) => [headerKey(label), row[column]]).sort((a, b) => a[0].localeCompare(b[0])));
        if (rule.seen.has(key)) continue;
        rule.seen.add(key);
      }
      const record = { name };
      for (const [field, column] of targets) {
        record[field] = field === 'date' ? date : field === 'value' && convertsQa ? qaScore(row[column]) : row[column];
      }
      rule.output.push(record);
    }
  }

  function frameDelay() {
    return new Promise(resolve => root.setTimeout(resolve, 0));
  }

  async function* runChunks(api, dataset, settings) {
    if (api.streamRows) {
      yield* api.streamRows(dataset, settings);
      return;
    }
    const record = await api.get(dataset, { includeRecord: true, signal: settings.signal });
    const workbook = (record?.data || record)?.workbook;
    for (const sheetName of workbook?.sheets || Object.keys(workbook?.data || {})) {
      const rows = workbook.data?.[sheetName]?.aoa || [];
      const headerRow = inferredHeader(rows);
      for (let rowStart = 0; rowStart < rows.length; rowStart += 500) {
        yield { sheetName, rows: rows.slice(rowStart, rowStart + 500), rowStart, headerRow, header: rows[headerRow] };
      }
    }
  }

  async function loadDatasetRules(dataset, rules, api, options) {
    const { signal, onProgress } = options;
    const core = root.RetailBackOfficeCore;
    const metadata = rules.some(rule => rule.history) && api.streamRows && api.getHistory
      ? await api.getHistory(dataset, { metadataOnly: true, activeOnly: true, signal }) : [];
    const history = (metadata || []).filter(record => !record.supersededBy && (record.id || record.datasetId))
      .sort((a, b) => tidy(b.importedAt).localeCompare(tidy(a.importedAt)));
    const currentId = api.getVersion?.(dataset)?.datasetId ?? (history[0]?.id || history[0]?.datasetId);
    const recordIds = history.map(record => record.id || record.datasetId);
    if (currentId && !recordIds.includes(currentId)) {
      if (history.length) recordIds.push(currentId);
      else recordIds.unshift(currentId);
    }
    if (!recordIds.length) recordIds.push(undefined);
    let rowsRead = 0;
    onProgress?.({ dataset, rowsRead });
    await frameDelay();

    for (const id of new Set(recordIds)) {
      const active = rules.filter(rule => rule.history || id === currentId);
      if (!active.length) continue;
      const layouts = new Map();
      const matchingSheets = new Map(active.map(rule => [rule, new Set()]));
      for await (const chunk of runChunks(api, dataset, { datasetId: id, signal })) {
        ensureActive(signal);
        const rows = Array.isArray(chunk.rows) ? chunk.rows : [];
        const workbookSheet = chunk.sheetName;
        const startRow = Number(chunk.rowStart) || 0;
        let sheet = layouts.get(workbookSheet);
        if (!sheet) {
          const header = Array.isArray(chunk.header) && chunk.header.length ? chunk.header : rows[inferredHeader(rows)];
          const headerStart = header ? rows.findIndex(row => JSON.stringify(row) === JSON.stringify(header)) + 1 : 0;
          const description = storedSheet(workbookSheet, header ? [header] : [],
            { id }, dataset, id === currentId, header);
          description.columnCount = Math.max(description.columnCount, width({ rows }));
          delete description.fields;
          sheet = { header, layouts: new Map() };
          for (const rule of active) {
            if (!matchesLabel(workbookSheet, rule.source.sheetName, rule.source.sheetMode)) continue;
            rule.matches += 1;
            const matches = matchingSheets.get(rule);
            matches.add(workbookSheet);
            if (rule.source.sheetName && matches.size > 1) {
              rule.issues.add('More than one worksheet matched in a saved workbook. Refine the worksheet match.');
              rule.ambiguous = true;
            }
            const layout = layoutForRule(rule, description);
            if (layout) sheet.layouts.set(rule, layout);
            if (layout && !rule.ambiguous) projectChunk(rule, layout, rows, headerStart, core);
          }
          layouts.set(workbookSheet, sheet);
        } else {
          const headerStart = Number(chunk.headerRow) >= startRow && sheet.header
            ? rows.findIndex(row => JSON.stringify(row) === JSON.stringify(sheet.header)) + 1 : 0;
          for (const [rule, layout] of sheet.layouts) {
            if (!rule.ambiguous) projectChunk(rule, layout, rows, headerStart, core);
          }
        }
        rowsRead += chunk.sourceRowCount ?? rows.length;
        onProgress?.({ dataset, rowsRead });
        await frameDelay();
      }
    }
  }

  async function readConfigForRun(config, workbooks, options = {}) {
    const api = options.appData || root.CoachToolsAppData;
    const scopeKey = api?.getScopeKey?.();
    const rosters = Object.create(null), rows = Object.create(null), diagnostics = [], issues = [];
    const byDataset = new Map();
    let authority;
    function setUp(source, label, stat, write) {
      if (source.kind === 'stored') {
        const rule = createReadRule(source, label, stat, options.dates, write);
        if (!byDataset.has(source.dataset)) byDataset.set(source.dataset, []);
        byDataset.get(source.dataset).push(rule);
        return;
      }
      try {
        const sheet = resolveSheet(workbooks, source);
        const data = selectRows(sheet, configuredFields(source, stat));
        if (!data.length && !stat) throw Error('No representative names were found in the selected range.');
        write(data);
        diagnostics.push(label + ' — ' + data.length + ' source rows — ' + sheet.workbookName + ' / ' + sheet.name);
      } catch (error) {
        issues.push(label + ' — ' + error.message);
      }
    }
    for (const team of config.teams) setUp(team.source, team.name, null, result => { rosters[team.id] = result; });
    if (config.authority) setUp(config.authority, 'Authoritative names', null, result => { authority = result; });
    for (const stat of config.stats) {
      if (!options.statIds || options.statIds.has(stat.id)) setUp(stat.source, stat.name, stat, result => { rows[stat.id] = result; });
    }
    if (!issues.length) {
      for (const [dataset, rules] of byDataset) {
        const caption = datasetChoices().find(item => item.id === dataset)?.label || dataset;
        if (!api?.streamRows && !api?.get) { issues.push(caption + ' — The CoachTools stored data connection is unavailable.'); break; }
        try {
          await loadDatasetRules(dataset, rules, api, options);
          if (api.getScopeKey?.() !== scopeKey) throw Error('The CoachTools data view changed while loading. Run the report again.');
        } catch (error) {
          issues.push(caption + ' — ' + error.message);
          break;
        }
        for (const rule of rules) {
          if (rule.ambiguous || !rule.used) {
            const problem = [...rule.issues].slice(0, 4).join('; ') || 'No matching saved worksheet is available.';
            issues.push(rule.label + ' — ' + problem);
          } else if (!rule.stat && !rule.output.length) {
            issues.push(rule.label + ' — No representative names were found in the saved dataset.');
          } else {
            rule.write(rule.output);
            diagnostics.push(rule.label + ' — ' + rule.output.length + ' source rows — ' + caption);
            for (const issue of [...rule.issues].slice(0, 4)) diagnostics.push(rule.label + ' skipped saved worksheet ' + issue + '.');
            if (rule.outside) diagnostics.push(rule.label + ' skipped ' + rule.outside + ' row(s) outside its date range.');
            if (rule.invalid) diagnostics.push(rule.label + ' skipped ' + rule.invalid + ' row(s) with a missing or invalid date.');
          }
        }
      }
    }
    if (issues.length) {
      const error = Error(issues.join('\n'));
      error.issues = issues;
      throw error;
    }
    if (byDataset.size && scopeKey && scopeKey !== 'all') {
      const label = tidy(api.getScope?.()?.label);
      diagnostics.push('Saved datasets use the active CoachTools scope' + (label ? ' — ' + label : '') + '.');
    }
    return { rosters, rows, diagnostics, authority };
  }


  const api = {
    parseWorkbook, resolveSheet, selectRows, datasetChoices,
    loadStored, describeFields, readConfigForRun, columnName, isQaScoreFieldLabel
  };
  root.RetailBackOfficeSources = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);