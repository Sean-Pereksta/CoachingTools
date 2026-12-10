import { rawValue, readWorkbook } from './workbooks.mjs';
import { addressOf, columnLetter, columnNumber, MAX_COLUMN, MAX_ROW } from './xlsx-address.mjs';
import { sampleSelection } from './editor-assists.mjs';

const rowPage = 24;
const colPage = 12;

export function bookSamples(book, alias, label) {
  return book.worksheets.map(sheet => ({
    book: alias, name: sheet.name, label,
    rows: Math.max(1, sheet.rowCount), cols: Math.max(1, sheet.columnCount),
    value: (row, col) => rawValue(sheet.findRow(row)?.findCell(col)),
  }));
}

export function snapshotSamples(inspector) {
  return [inspector, ...inspector?.snapshots || []].flatMap((frame, index) => (frame?.books || []).flatMap(book =>
    (book.sheets || []).map(sheet => ({
      book: book.alias, name: sheet.name, label: index ? 'After ' + frame.title : 'Final test state',
      rows: 1 + (sheet.rows?.length || 0), cols: Math.max(1, sheet.headers?.length || 0),
      value: (row, col) => row === 1 ? sheet.firstRow?.[col - 1] : sheet.rows[row - 2]?.[col - 1],
    }))));
}

export function sampleRangeEditor(ui, settings) {
  const { node, btn, field } = ui;
  const { content, close, samples, previous, remember, bookDefault, allowWording, singleCell, apply } = settings;
  let sources = previous ? [...bookSamples(previous.book, bookDefault, previous.name), ...samples] : samples.slice();
  let source, first, last, wordingCell, cells = [], dragging = false;
  let bookName = bookDefault;
  const message = node('p', { class: 'notice danger', role: 'status', hidden: true });
  const showMessage = text => { message.textContent = text; message.hidden = !text; };
  const pick = node('input', { type: 'file', accept: '.xlsx,.xlsm,.csv,.tsv,.txt', hidden: true });
  const upload = btn('Open sample workbook', () => pick.click());
  const sourceSelect = node('select', { 'aria-label': 'Sample worksheet' });
  const alias = node('input', { type: 'text', value: bookName, oninput: event => { bookName = event.target.value; } });
  const rowInput = node('input', { type: 'number', min: 1, max: MAX_ROW, value: 1 });
  const colInput = node('input', { type: 'text', value: 'A' });
  const grid = node('div', { class: 'sample-grid table-wrap' });
  const gridPosition = node('div', { class: 'button-row sample-grid-position' },
    field('First row to show', rowInput), field('First column to show', colInput));
  const selectionText = node('p', { class: 'sample-selection-status', role: 'status' });
  const words = node('select', { 'aria-label': 'Wording anchor' });
  const wordsField = field('Wording to find', words);
  const extend = node('input', { type: 'checkbox' });
  const extendField = node('label', { class: 'check-inline' }, extend, 'Extend selection to the next cell');
  const pickingControls = node('div', { class: 'sample-controls' }, field('Sample worksheet', sourceSelect),
    field('Excel file name in this flow', alias), gridPosition, !singleCell && extendField);
  const useAddress = btn(singleCell ? 'Use this cell' : 'Use address', () => finish('address'), { tone: 'primary', disabled: true });
  const useWording = btn('Find by wording', () => finish('find'), { disabled: true });

  function finish(mode) {
    if (!first || !last || !source) return;
    const book = bookName.trim();
    if (!book) return showMessage('Enter the Excel file name used in the flow.');
    const selection = sampleSelection(first, last);
    apply({ mode, book, sheet: source.name, selection, wordingCell, wording: wordingCell && source.value(wordingCell.row, wordingCell.col).trim() });
    close();
  }

  function renderSelection() {
    const selected = first && last ? sampleSelection(first, last) : null;
    for (const { cell, row, col } of cells) {
      const isSelected = selected && row >= selected.top && row <= selected.bottom && col >= selected.left && col <= selected.right;
      cell.classList.toggle('sample-cell-selected', Boolean(isSelected));
      cell.querySelector('button').setAttribute('aria-pressed', String(Boolean(isSelected)));
    }
    selectionText.textContent = selected ? `Selected ${selected.address}` : source ? (singleCell ? 'Select a cell.' : 'Select a cell or a rectangle.') : '';
    useAddress.disabled = !selected;
    const options = [];
    if (selected && allowWording) {
      // The grid stays bounded even when a rectangle spans many pages.
      const locations = [{ row: selected.top, col: selected.left }, ...cells.filter(({ row, col }) =>
        row >= selected.top && row <= selected.bottom && col >= selected.left && col <= selected.right)];
      const seen = new Set();
      for (const location of locations) {
        const address = addressOf(location.row, location.col);
        const value = source.value(location.row, location.col);
        if (typeof value === 'string' && value.trim() && !seen.has(address)) {
          seen.add(address);
          options.push({ address, location, value: value.trim() });
        }
      }
    }
    const lastAnchor = wordingCell && addressOf(wordingCell.row, wordingCell.col);
    const selectedWord = options.find(item => item.address === lastAnchor) || options[0];
    wordingCell = selectedWord?.location;
    words.replaceChildren(...options.map(item => node('option', { value: item.address, selected: item.address === selectedWord.address },
      `${item.address} – ${item.value}`)));
    words.onchange = () => { wordingCell = options.find(item => item.address === words.value)?.location; };
    useWording.disabled = !selectedWord;
    wordsField.hidden = !selectedWord;
  }

  function choose(row, col, extending) {
    if (singleCell || !extending || !first) first = { row, col };
    last = { row, col };
    renderSelection();
  }

  function populateGrid() {
    cells = [];
    if (!source) {
      grid.replaceChildren(node('p', { class: 'muted' }, 'Open a sample workbook to select cells.'));
      renderSelection();
      return;
    }
    let left;
    try { left = columnNumber(colInput.value.trim()); }
    catch (error) { return showMessage(error.message); }
    const top = Math.max(1, Math.min(MAX_ROW, Math.floor(Number(rowInput.value) || 1)));
    rowInput.value = String(top);
    colInput.value = columnLetter(left);
    showMessage('');
    const columns = Array.from({ length: Math.min(colPage, Math.max(1, source.cols - left + 1), MAX_COLUMN - left + 1) }, (_, index) => left + index);
    const rows = Array.from({ length: Math.min(rowPage, Math.max(1, source.rows - top + 1), MAX_ROW - top + 1) }, (_, index) => top + index);
    grid.replaceChildren(node('table', { 'aria-label': 'Select sample cells' },
      node('thead', {}, node('tr', {}, node('th', { scope: 'col' }, 'Row'), columns.map(col => node('th', { scope: 'col' }, columnLetter(col))))),
      node('tbody', {}, rows.map(row => node('tr', {}, node('th', { scope: 'row' }, row), columns.map(col => {
        const value = source.value(row, col);
        const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? '');
        const address = addressOf(row, col);
        const control = node('button', { type: 'button', class: 'sample-cell', title: text ? `${address} – ${text}` : address,
          'aria-label': text ? `${address} ${text}` : `${address} blank`,
          onpointerdown: event => {
            if (event.button !== 0 || event.pointerType === 'touch') return;
            dragging = true;
            choose(row, col, event.shiftKey || extend.checked);
            extend.checked = false;
          },
          onpointerenter: event => {
            if (dragging && event.buttons === 1) choose(row, col, true);
          },
          onclick: event => {
            if (event.detail === 0 || event.pointerType === 'touch') {
              choose(row, col, event.shiftKey || extend.checked);
              extend.checked = false;
            }
          },
        }, text);
        const cell = node('td', {}, control);
        cells.push({ cell, row, col });
        return cell;
      }))))));
    renderSelection();
  }

  function selectSource() {
    source = sources[Number(sourceSelect.value)];
    first = last = wordingCell = null;
    dragging = false;
    if (source) {
      rowInput.value = '1';
      colInput.value = 'A';
      alias.value = bookName = source.book || bookDefault;
    }
    pickingControls.hidden = !source;
    populateGrid();
  }

  function listSources() {
    sourceSelect.replaceChildren(...sources.map((item, index) => node('option', { value: String(index) },
      `${item.book} / ${item.name} · ${item.label}`)));
    selectSource();
  }

  pick.onchange = async () => {
    const file = pick.files?.[0];
    if (!file) return;
    upload.disabled = true;
    upload.textContent = 'Reading workbook…';
    try {
      const book = await readWorkbook(new Uint8Array(await file.arrayBuffer()), file.name);
      if (!book.worksheets.length) throw new Error('The sample workbook does not contain any worksheets.');
      remember({ book, name: file.name });
      sources = [...bookSamples(book, bookName, file.name), ...samples];
      listSources();
    } catch (error) { showMessage(error.message); }
    finally { upload.disabled = false; upload.textContent = 'Open sample workbook'; pick.value = ''; }
  };
  rowInput.onchange = colInput.onchange = populateGrid;
  sourceSelect.onchange = selectSource;
  content.onpointerup = content.onpointercancel = () => { dragging = false; };
  content.append(node('p', { class: 'muted' }, singleCell ? 'Click the cell you want to use.' : 'Click a cell, drag across cells, or select a starting cell and Shift-click the other corner.'),
    node('div', { class: 'button-row' }, pick, upload), message, pickingControls, grid, selectionText);
  if (allowWording) content.append(wordsField);
  content.append(
    node('div', { class: 'button-row' }, useAddress, allowWording && useWording, btn('Cancel', close)));
  listSources();
}
