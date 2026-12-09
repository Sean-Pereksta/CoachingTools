(function attachExcelForgeSavedData(root) {
  'use strict';

  const active = new Map();
  let nextCursor = 0;

  function requireStorage() {
    if (!root.CoachToolsData?.getSavedWorkbookSources || !root.CoachToolsAppData?.streamRows) {
      throw new Error('Open Excel Forge from CoachTools Data Management to use saved data.');
    }
    return root.CoachToolsData;
  }

  function columnLetter(index) {
    let letter = '';
    for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
      letter = String.fromCharCode(65 + (value - 1) % 26) + letter;
    }
    return letter;
  }

  function displaySheets(descriptors) {
    return descriptors.map(sheet => {
      const counts = new Map();
      for (const label of sheet.header) {
        const key = canonicalValue(label);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      const columns = Array.from({ length: Math.min(sheet.columnCount, 16384) }, (_, index) => {
        const id = columnLetter(index);
        const header = (sheet.header[index] || '').toWellFormed();
        const encodedHeader = encodeURIComponent(header);
        const ref = header && counts.get(canonicalValue(header)) === 1
          ? `header:${encodedHeader}`
          : `column:${id}:${encodedHeader}`;
        return { id, label: header || `Column ${id}`, ref, header };
      });
      return { id: sheet.sheetName, name: sheet.sheetName, headerRow: sheet.headerRow + 1, columns };
    });
  }

  async function listSources(options) {
    const storage = requireStorage();
    const result = await storage.getSavedWorkbookSources(options);
    options?.signal?.throwIfAborted();
    return result;
  }

  function displaySource(source) {
    const label = root.CoachToolsData.LABELS[source.datasetType] || source.datasetType;
    return {
      id: source.id,
      name: source.originalFileName || label,
      label,
      period: source.detectedPeriod?.label || '',
      importedAt: source.importedAt || '',
      version: source.version || 0,
      current: source.current,
      sheets: Array.isArray(source.workbookSheets) ? displaySheets(source.workbookSheets) : null
    };
  }

  async function findSource(sourceId, options) {
    const source = (await listSources(options)).find(item => item.id === sourceId);
    if (!source) throw new Error('The selected saved file is unavailable. Refresh the saved data list and choose a file.');
    return source;
  }

  async function describeSource(source, options) {
    if (Array.isArray(source.workbookSheets)) return source.workbookSheets;
    const sheets = await root.CoachToolsData.getSavedWorkbookSheets(source.datasetType, source.datasetId || undefined, options);
    options?.signal?.throwIfAborted();
    if (!sheets) throw new Error('The selected saved file changed. Refresh the saved data list and choose a file.');
    return sheets;
  }

  function canonicalValue(value) {
    const text = value instanceof Date && Number.isFinite(value.valueOf()) ? value.toISOString() : String(value ?? '');
    return text.toWellFormed().normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  }

  function storedValue(value) {
    const isDate = candidate => Object.prototype.toString.call(candidate) === '[object Date]';
    const scalar = value && typeof value === 'object' && !isDate(value) ? value.v : value;
    if (typeof scalar === 'string' || typeof scalar === 'boolean' || Number.isFinite(scalar)) return scalar;
    if (isDate(scalar)) {
      const time = Date.prototype.getTime.call(scalar);
      if (Number.isFinite(time)) return new Date(time);
    }
    return null;
  }

  function resolveColumn(sheet, requested) {
    const request = String(requested ?? '').trim();
    const isHeader = request.startsWith('header:');
    const checkedLetter = /^column:([A-Z]+):(.*)$/.exec(request);
    if (checkedLetter) {
      const index = sheet.columns.findIndex(column => column.id === checkedLetter[1]);
      if (index >= 0 && canonicalValue(sheet.columns[index].header) === canonicalValue(decodeURIComponent(checkedLetter[2]))) return index;
      throw new Error(`Column ${checkedLetter[1]} changed in ${sheet.name}. Re-select it from the saved file.`);
    }
    const sought = canonicalValue(isHeader ? decodeURIComponent(request.slice(7)) : request);
    const columns = sheet.columns;
    if (!isHeader) {
      const letter = columns.findIndex(column => column.id.toLowerCase() === sought);
      if (letter >= 0) return letter;
    }
    const candidates = sought ? columns.flatMap((column, index) => canonicalValue(column.header) === sought ? [index] : []) : [];
    if (candidates.length === 1) return candidates[0];
    if (candidates.length > 1) throw new Error(`Column "${requested}" appears more than once in ${sheet.name}. Choose it by letter.`);
    throw new Error(`Column "${requested}" is unavailable in ${sheet.name}. Review the saved file's columns.`);
  }

  function calendarDay(year, month, day) {
    const date = new Date(0);
    date.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
    if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() + 1 !== Number(month) ||
        date.getUTCDate() !== Number(day)) return '';
    return date.toISOString().slice(0, 10);
  }

  function rowDate(value) {
    if (value instanceof Date) return Number.isFinite(value.valueOf()) ? value.toISOString().slice(0, 10) : '';
    if (typeof value === 'number' && value >= 1 && value <= 2958465) {
      const serial = Math.floor(value);
      if (serial === 60) return '';
      const days = serial < 60 ? serial : serial - 1;
      return new Date(Date.UTC(1899, 11, 31) + days * 86400000).toISOString().slice(0, 10);
    }
    const text = String(value ?? '').trim();
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(text);
    if (iso) return calendarDay(iso[1], iso[2], iso[3]);
    const usDate = /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4}|\d{2})(?:[T ].*)?$/.exec(text);
    if (!usDate) return '';
    const year = Number(usDate[3]);
    return calendarDay(usDate[3].length === 2 ? (year >= 70 ? 1900 : 2000) + year : year, usDate[1], usDate[2]);
  }

  function checkScope(scopeKey) {
    if (scopeKey !== root.CoachToolsAppData.getScopeKey?.()) {
      throw new Error('CoachTools changed the selected scope during this saved data read. Run the flow again.');
    }
  }

  async function open(query, options) {
    const scopeKey = root.CoachToolsAppData?.getScopeKey?.();
    const source = await findSource(query.sourceId, options);
    const sheets = await describeSource(source, options);
    const datasetId = source.datasetId || root.CoachToolsData.getDatasetVersion?.(source.datasetType)?.datasetId;
    const selected = query.sourceSheet ? sheets.find(sheet => sheet.sheetName === query.sourceSheet) : sheets[0];
    if (!selected) {
      if (!query.sourceSheet) throw new Error('The selected saved file has no worksheets.');
      throw new Error(`Worksheet "${query.sourceSheet}" is unavailable in the selected saved file.`);
    }
    const [sheet] = displaySheets([selected]);
    if (!Array.isArray(query.columns) || !query.columns.length) throw new Error('Choose columns to return from saved data.');
    const returned = query.columns.map(column => resolveColumn(sheet, column));
    const keys = query.keys == null ? null : new Set(query.keys);
    const match = keys === null ? -1 : resolveColumn(sheet, query.matchColumn);
    const filterDate = query.startDate || query.endDate;
    const date = filterDate ? resolveColumn(sheet, query.dateColumn) : -1;
    const sourceRow = query.sourceRow == null || query.sourceRow === '' ? null : Number(query.sourceRow);
    if (sourceRow !== null && (!Number.isInteger(sourceRow) || sourceRow <= sheet.headerRow || sourceRow > 1048576)) {
      throw new Error(`Choose a worksheet row after row ${sheet.headerRow} and within Excel's row limit.`);
    }
    options?.signal?.throwIfAborted();
    checkScope(scopeKey);
    const controller = new AbortController();
    const cursor = String(++nextCursor);
    const stream = root.CoachToolsAppData.streamRows(source.datasetType, {
      datasetId,
      sheetName: sheet.id,
      startRow: sourceRow === null ? sheet.headerRow : sourceRow - 1,
      endRow: sourceRow ?? undefined,
      includeHeaders: false,
      includeEmpty: true,
      requireDataset: true,
      signal: controller.signal
    });
    const onAbort = () => { void close(cursor); };
    options?.signal?.addEventListener('abort', onAbort, { once: true });
    active.set(cursor, {
      stream, controller, returned, keys, match, date,
      scopeKey,
      removeAbortListener: () => options?.signal?.removeEventListener('abort', onAbort),
      first: query.matchMode === 'first',
      startDate: query.startDate || '', endDate: query.endDate || '',
      scanned: 0
    });
    const rowCount = selected.rowCount ?? (sheets.length === 1 && source.rowCount > 0 ? source.rowCount : null);
    return {
      cursor,
      headers: returned.map(index => sheet.columns[index].label),
      total: sourceRow === null
        ? (rowCount == null ? null : Math.max(0, rowCount - sheet.headerRow))
        : Number(rowCount == null || sourceRow <= rowCount)
    };
  }

  async function close(cursor) {
    const state = active.get(cursor);
    if (!state) return;
    active.delete(cursor);
    state.removeAbortListener();
    state.controller.abort();
    await state.stream.return();
  }

  async function next(cursor) {
    const state = active.get(cursor);
    if (!state) throw new Error('The saved data read has ended. Run the flow again.');
    try {
      checkScope(state.scopeKey);
      if (state.keys?.size === 0) {
        await close(cursor);
        return { rows: [], done: true, scanned: state.scanned };
      }
      const batch = await state.stream.next();
      state.controller.signal.throwIfAborted();
      checkScope(state.scopeKey);
      if (batch.done) {
        await close(cursor);
        return { rows: [], done: true, scanned: state.scanned };
      }
      const chunk = batch.value;
      state.scanned += chunk.scannedRowCount ?? chunk.sourceRowCount ?? chunk.rows.length;
      const rows = [];
      for (const row of chunk.rows) {
        if (!Array.isArray(row) || !row.some(value => String(value ?? '').trim())) continue;
        const key = state.match < 0 ? undefined : canonicalValue(storedValue(row[state.match]));
        if (state.keys && !state.keys.has(key)) continue;
        if (state.date >= 0) {
          const date = rowDate(storedValue(row[state.date]));
          if (!date || (state.startDate && date < state.startDate) || (state.endDate && date > state.endDate)) continue;
        }
        rows.push({ key, values: state.returned.map(index => storedValue(row[index])) });
        if (state.first && state.keys) {
          state.keys.delete(key);
          if (!state.keys.size) {
            await close(cursor);
            return { rows, done: true, scanned: state.scanned };
          }
        }
      }
      return { rows, done: false, scanned: state.scanned };
    } catch (error) {
      await close(cursor);
      throw error;
    }
  }

  async function savedData(request, options) {
    switch (request?.type) {
      case 'open': return open(request, options);
      case 'next': return next(request.cursor);
      case 'close': return close(request.cursor);
      default: throw new Error('Unknown Excel Forge saved data request.');
    }
  }

  savedData.catalog = async options => (await listSources(options)).map(displaySource);
  savedData.headers = async (sourceId, options) => displaySheets(await describeSource(await findSource(sourceId, options), options));
  savedData.closeAll = () => Promise.all([...active.keys()].map(close));
  root.addEventListener('pagehide', () => { void savedData.closeAll(); });
  root.ExcelForgeSavedData = Object.freeze(savedData);
})(window);
