export const MAX_ROW = 1048576;
export const MAX_COLUMN = 16384;

export function columnNumber(value) {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_COLUMN) return value;
  if (typeof value !== 'string' || !/^[A-Z]{1,3}$/i.test(value)) throw new Error(`Invalid Excel column ${value}.`);
  let number = 0;
  for (const letter of value.toUpperCase()) number = number * 26 + letter.charCodeAt(0) - 64;
  if (number > MAX_COLUMN) throw new Error(`Invalid Excel column ${value}.`);
  return number;
}

export function columnLetter(value) {
  let number = columnNumber(value);
  let letters = '';
  while (number > 0) {
    number -= 1;
    letters = String.fromCharCode(65 + number % 26) + letters;
    number = Math.floor(number / 26);
  }
  return letters;
}

export function rowNumber(value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > MAX_ROW) throw new Error(`Invalid Excel row ${value}.`);
  return number;
}

export function coord(address) {
  const match = /^\$?([a-z]{1,3})\$?([1-9]\d{0,6})$/i.exec(String(address || ''));
  if (!match) throw new Error(`Invalid Excel cell ${address}.`);
  return { row: rowNumber(match[2]), col: columnNumber(match[1]) };
}

export function bounds(range) {
  if (typeof range === 'object' && range) return { ...range };
  const [first, last = first] = String(range).split(':');
  const start = coord(first);
  const end = coord(last);
  return { top: Math.min(start.row, end.row), left: Math.min(start.col, end.col), bottom: Math.max(start.row, end.row), right: Math.max(start.col, end.col) };
}

export function addressOf(row, col) {
  return columnLetter(col) + rowNumber(row);
}

export function rangeOf({ top, left, bottom, right }) {
  return `${addressOf(top, left)}:${addressOf(bottom, right)}`;
}
