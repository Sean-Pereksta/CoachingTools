import { parseRange, rawValue, usedBounds } from './workbooks.mjs';
import { addressOf, columnLetter, columnNumber, coord, MAX_COLUMN } from './xlsx-address.mjs';

const chartTypes = [['line', 'Line'], ['column', 'Columns'], ['stacked', 'Win / loss']];
const field = (key, label, type, value, help) => ({ key, label, type, default: value, help });

function sparklineColumn(sheet, value, area, existing) {
  const target = String(value ?? '').trim();
  if (target) {
    if (/^\$?[A-Z]{1,3}$/i.test(target)) return columnNumber(target.replace('$', ''));
    const { row, col } = coord(target);
    if (row !== area.top) throw new Error('Enter a column or a cell on the first row of the trend values.');
    return col;
  }
  let right = Math.max(usedBounds(sheet).right, area.right);
  for (const address of existing) right = Math.max(right, coord(address).col);
  if (right === MAX_COLUMN) throw new Error('Choose an empty sparkline column. There is no room to the right.');
  return right + 1;
}

function canChart(sheet, row, area) {
  for (let col = area.left; col <= area.right; col++) {
    const cell = sheet.findCell(row, col);
    const value = rawValue(cell);
    if (typeof value === 'number' && Number.isFinite(value)) return true;
    if (value == null && typeof cell?.value?.formula === 'string') return true;
  }
  return false;
}

export const sparklineAction = {
  id: 'add-sparklines', label: 'Add mini trend charts (sparklines)', category: 'Formatting',
  description: 'Add a small, editable Excel chart beside each row of numbers to show its trend.',
  fields: [
    field('book', 'Excel file', 'text', 'workbook'),
    field('sheet', 'Sheet', 'text', '', 'Leave blank to use the first sheet.'),
    field('range', 'Cells with the trend values', 'text', 'B2:E', 'Choose two or more data columns, excluding headers. B2:E starts at row 2 and follows the data to the last row.'),
    field('destination', 'Column for the charts', 'text', '', 'Leave blank to add the charts to the right, or enter a column such as G.'),
    { ...field('sparklineType', 'Chart style', 'select', 'line'), options: chartTypes },
    field('color', 'Chart color', 'color', '#339A86'),
    field('sharedScale', 'Use the same scale for all the charts', 'checkbox', false),
  ],
  run(ctx, p) {
    const sheet = ctx.sheet(p.book, p.sheet);
    const area = parseRange(sheet, p.range);
    const height = area.bottom - area.top + 1;
    const width = area.right - area.left + 1;
    if (height < 1 || width < 2) throw new Error('Choose at least two data columns and one data row for the trend.');
    if (height * width > 2_000_000) throw new Error('Choose a trend range with no more than two million cells.');
    const type = p.sparklineType ?? 'line';
    const color = String(p.color ?? '#339A86').trim().replace(/^#/, '').toUpperCase();
    if (!chartTypes.some(([value]) => value === type)) throw new Error('Choose a chart style.');
    if (!/^[A-F0-9]{6}$/.test(color)) throw new Error('Enter a six-digit chart color, such as #339A86.');

    const existing = new Set();
    for (const group of sheet.sparklineGroups) for (const item of group.sparklines) existing.add(item.destination);
    const column = sparklineColumn(sheet, p.destination, area, existing);
    if (column >= area.left && column <= area.right) throw new Error('Place the charts outside the trend values.');
    const leftLabel = columnLetter(area.left);
    const rightLabel = columnLetter(area.right);
    const sparklines = [];
    for (let row = area.top; row <= area.bottom; row++) {
      if (!canChart(sheet, row, area)) continue;
      const destination = addressOf(row, column);
      const cell = sheet.findCell(row, column);
      if (cell?.isMerged || cell?.note != null || (cell?.value != null && cell.value !== '') || existing.has(destination)) {
        throw new Error('Chart cell ' + destination + ' is already in use. Choose an empty column for the charts.');
      }
      const range = '$' + leftLabel + '$' + row + ':$' + rightLabel + '$' + row;
      sparklines.push({ destination, range });
    }
    if (!sparklines.length) throw new Error('The selected rows have no numeric trend values.');
    sheet.sparklineGroups.push({
      options: {
        type, displayEmptyCellsAs: 'gap',
        ...(p.sharedScale && type !== 'stacked' && { minAxisType: 'group', maxAxisType: 'group' }),
      },
      colors: { colorSeries: { rgb: 'FF' + color } },
      sparklines,
    });
    ctx.record(sparklines.length);
    return 'Added ' + sparklines.length.toLocaleString() + (sparklines.length === 1 ? ' mini trend chart' : ' mini trend charts')
      + ' in column ' + columnLetter(column) + '.';
  },
};
