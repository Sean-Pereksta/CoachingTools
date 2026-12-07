(function installKpiMatchSpreadsheet(root) {
  'use strict';

  const NAME_HEADERS = ['name', 'fullname', 'employeename', 'associatename', 'agentname',
    'repname', 'representativename', 'csrname', 'teammembername', 'employee', 'associate',
    'agent', 'rep', 'representative', 'csr', 'teammember'];
  const ID_HEADERS = ['employeeid', 'associateid', 'agentid', 'repid', 'representativeid',
    'personid', 'usernumber', 'employeenumber', 'agentnumber', 'workdayid', 'personnelnumber', 'id'];

  function xlsx() {
    if (!root.XLSX) throw new Error('The CoachTools spreadsheet reader could not load.');
    return root.XLSX;
  }

  function headerKey(value) {
    return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  }

  function findHeader(headers, choices) {
    const keys = headers.map(headerKey);
    for (const choice of choices) {
      const index = keys.indexOf(choice);
      if (index >= 0) return index;
    }
    return -1;
  }

  function readSheet(sheet) {
    const { decode_cell, format_cell } = xlsx().utils;
    const rows = new Map();
    let width = 0;
    for (const [address, cell] of Object.entries(sheet)) {
      if (!/^[A-Z]+[1-9]\d*$/.test(address) || cell.v == null || cell.t === 'z') continue;
      if (typeof cell.v === 'string' && cell.v.trim() === '') continue;
      const { r, c } = decode_cell(address);
      if (!rows.has(r)) rows.set(r, []);
      const value = cell.t === 'e' ? format_cell(cell) : cell.v;
      rows.get(r).push({ column: c, value, text: String(format_cell(cell) ?? value), format: cell.z });
      width = Math.max(width, c + 1);
    }
    const ordered = Array.from(rows.entries()).sort(([a], [b]) => a - b);
    return { rows: ordered, width };
  }

  function inferHeader(sheet, isPaste) {
    const identifiableHeader = sheet.rows.slice(0, 20).find(([, cells]) =>
      cells.some(cell => NAME_HEADERS.includes(headerKey(cell.text))));
    if (identifiableHeader) return identifiableHeader[0] + 1;
    return isPaste || !sheet.rows.length ? 0 : sheet.rows[0][0] + 1;
  }

  function bookModel(workbook, isPaste = false) {
    const sheets = new Map(workbook.SheetNames.map(name => [name, readSheet(workbook.Sheets[name])]));
    const sheetNames = [...sheets.keys()];
    const headerRows = Object.fromEntries([...sheets].map(([name, sheet]) => [name, inferHeader(sheet, isPaste)]));
    return { sheetNames, defaultHeaderRow: headerRows[sheetNames[0]] ?? 0, headerRows, sheets };
  }

  async function read(file) {
    const XLSX = xlsx();
    const isCsv = /\.csv$/i.test(file.name);
    const bytes = await file.arrayBuffer();
    return bookModel(XLSX.read(bytes, {
      type: 'array',
      raw: isCsv,
      cellDates: true,
      cellNF: true,
      cellFormula: false
    }));
  }

  function paste(text) {
    const XLSX = xlsx();
    const source = String(text ?? '').replace(/^\uFEFF/, '');
    if (source.includes('\t')) {
      return bookModel(XLSX.read(source, { type: 'string', FS: '\t', raw: true }), true);
    }
    const workbook = XLSX.utils.book_new();
    const rows = source.split(/\r\n|\n|\r/).map(line => [line]);
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Pasted names');
    return bookModel(workbook, true);
  }

  function table(book, sheetName, headerRow = book.headerRows[sheetName] ?? 0) {
    const sheet = book.sheets.get(sheetName);
    if (!sheet) throw new Error('Select a worksheet to continue.');
    if (!Number.isInteger(headerRow) || headerRow < 0 || headerRow > 1048576) {
      throw new Error('Enter a valid header row number, or use 0 for no header.');
    }
    const headerCells = sheet.rows.find(([row]) => row === headerRow - 1)?.[1] ?? [];
    const headers = Array.from({ length: sheet.width }, (_, index) =>
      `Column ${xlsx().utils.encode_col(index)}`);
    for (const { column, text } of headerCells) headers[column] = text.trim();
    const rows = [];
    const displayRows = [];
    const formats = [];
    const sourceRows = [];
    let firstDataColumn = sheet.width;
    for (const [index, cells] of sheet.rows) {
      if (index < headerRow) continue;
      const values = new Array(sheet.width);
      const display = new Array(sheet.width);
      const rowFormats = new Array(sheet.width);
      for (const { column, value, text, format } of cells) {
        values[column] = value;
        display[column] = text;
        rowFormats[column] = format;
        firstDataColumn = Math.min(firstDataColumn, column);
      }
      rows.push(values);
      displayRows.push(display);
      formats.push(rowFormats);
      sourceRows.push(index + 1);
    }
    const nameHeader = findHeader(headers, NAME_HEADERS);
    return {
      headers,
      rows,
      displayRows,
      formats,
      sourceRows,
      defaultNameColumn: nameHeader >= 0 ? nameHeader : firstDataColumn < sheet.width ? firstDataColumn : 0,
      defaultIdColumn: findHeader(headers, ID_HEADERS)
    };
  }

  function toWorkbook(headers, rows, percentStartIndex, sourceFormats = []) {
    const XLSX = xlsx();
    const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows], { cellDates: true });
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < headers.length; c++) {
        const cell = sheet[XLSX.utils.encode_cell({ r: r + 1, c })];
        if (!cell) continue;
        if (c >= percentStartIndex && cell.t === 'n') {
          cell.z = '0.0%';
        } else if (sourceFormats[r]?.[c] && sourceFormats[r][c] !== 'General') {
          cell.z = sourceFormats[r][c];
        }
      }
    }
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'KPI Match');
    return workbook;
  }

  function write(headers, rows, percentStartIndex, filename = 'kpi-match.xlsx', sourceFormats) {
    xlsx().writeFile(toWorkbook(headers, rows, percentStartIndex, sourceFormats), filename, {
      bookType: 'xlsx',
      compression: true
    });
  }

  const api = { read, paste, table, toWorkbook, write };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KpiMatchSpreadsheet = api;
})(globalThis);

