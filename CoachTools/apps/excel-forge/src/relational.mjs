import { atDestination, writeCells } from './destination.mjs';
import { parseRange } from './workbooks.mjs';

// Table actions use snapshots so a join or transformation can safely replace its input.
const own = (object, key) => Object.hasOwn(object, key)
const list = value => (Array.isArray(value) ? value : String(value ?? '').split(/[,\n]/)).map(part => String(part ?? '').trim()).filter(Boolean)
const empty = value => value == null || value === ''
const normalize = value => String(value ?? '').trim().toLocaleLowerCase()
const MAX_ROWS = 1_048_576
const MAX_COLUMNS = 16_384
const MAX_JOIN_ROWS = 1_000_000

const field = (key, label, defaultValue = '', help = '') => ({ key, label, type: 'text', default: defaultValue, help })
const whole = (key, label, defaultValue = 0, help = '') => ({ ...field(key, label, defaultValue, help), type: 'number' })
const options = (key, label, values, defaultValue = Array.isArray(values[0]) ? values[0][0] : values[0], help = '') => ({
  ...field(key, label, defaultValue, help), type: 'select', options: values
})
const area = (key, label, defaultValue = '', help = '') => ({ ...field(key, label, defaultValue, help), type: 'textarea' })
const toggle = (key, label, defaultValue = false) => ({ ...field(key, label, defaultValue), type: 'checkbox' })
const source = [
  field('book', 'Source workbook', 'source'),
  field('sheet', 'Source sheet', '', 'Leave blank to use the first worksheet.'),
  whole('headerRow', 'Header row', 1, 'Use 0 to detect the header row from the first 25 rows.'),
  field('sourceData', 'Or use a named dataset', '', 'Uses an in-memory dataset instead of the workbook.')
]
const headersHelp = 'Separate fields with commas. Use Employee ID|Rep ID for aliases, #C for a column letter, or ~name for a unique partial match.'
const outputFields = defaultSheet => [
  field('outputBook', 'Output workbook', '', 'Defaults to the source workbook.'),
  field('outputSheet', 'Output sheet', defaultSheet),
  field('outputData', 'Or save as a named dataset', '', 'Keeps the result in memory for later steps.'),
  toggle('replace', 'Replace existing output sheet or dataset')
]

function dataValue(value) {
  if (value == null || typeof value !== 'object' || value instanceof Date) return value ?? null
  if (own(value, 'formula') || own(value, 'sharedFormula')) return dataValue(value.result)
  if (Array.isArray(value.richText)) return value.richText.map(part => part.text).join('')
  if (own(value, 'text')) return value.text
  if (own(value, 'error')) return value.error
  return null
}

function detectHeader(sheet) {
  let winner = 1
  let score = -Infinity
  for (let r = 1; r <= Math.min(25, sheet.rowCount); r++) {
    const entries = []
    sheet.getRow(r).eachCell(cell => {
      const value = dataValue(cell.value)
      if (!empty(value)) entries.push(value)
    })
    const words = entries.filter(entry => typeof entry === 'string' && entry.trim()).map(normalize)
    const unique = new Set(words)
    const rating = unique.size * 2 + words.length - (entries.length - words.length) * 2 - r / 100
    if (rating > score) {
      score = rating
      winner = r
    }
  }
  return winner
}

export function readTable(sheet, headerRow = 1) {
  let first = Number(headerRow ?? 1)
  if (first === 0) first = detectHeader(sheet)
  if (!Number.isInteger(first) || first < 1 || first > sheet.rowCount) {
    throw new Error(`Header row ${headerRow} does not exist in "${sheet.name}".`)
  }
  const titles = sheet.getRow(first)
  const width = Math.max(titles.cellCount, sheet.columnCount)
  const headers = Array.from({ length: width }, (_, index) => {
    const value = dataValue(titles.getCell(index + 1).value)
    return empty(value) ? `Column ${index + 1}` : String(value).trim()
  })
  if (headers.length === 0) throw new Error(`"${sheet.name}" has no data columns.`)
  const rows = []
  const rowNumbers = []
  sheet.eachRow((row, number) => {
    if (number <= first) return
    const values = Array(width).fill(null)
    row.eachCell((cell, column) => { values[column - 1] = dataValue(cell.value) })
    if (values.some(value => !empty(value))) {
      rows.push(values)
      rowNumbers.push(number)
    }
  })
  return { headers, rows, rowNumbers, first }
}

function inputTable(ctx, p) {
  if (!p.sourceData) return readTable(ctx.sheet(p.book, p.sheet), p.headerRow)
  if (!own(ctx.data, p.sourceData)) throw new Error(`Dataset "${p.sourceData}" does not exist.`)
  return ctx.data[p.sourceData]
}

export function headerIndex(headers, spec) {
  const query = String(spec ?? '').trim()
  if (!query) throw new Error('Choose a column header first.')
  for (const item of query.split('|').map(part => part.trim()).filter(Boolean)) {
    if (/^#[A-Z]{1,3}$/i.test(item) || /^#\d+$/.test(item)) {
      let col = 0
      if (/^#\d+$/.test(item)) col = Number(item.slice(1))
      else for (const character of item.slice(1).toUpperCase()) col = col * 26 + character.charCodeAt(0) - 64
      if (col >= 1 && col <= headers.length) return col - 1
      continue
    }
    let matches = headers.map((header, index) => header === item ? index : -1).filter(index => index >= 0)
    if (!matches.length) {
      const partial = item.startsWith('~')
      const pattern = item.match(/^\/(.+)\/(i)?$/)
      const regex = pattern ? new RegExp(pattern[1], pattern[2]) : null
      const key = normalize(partial ? item.slice(1) : item)
      matches = headers.flatMap((header, index) => {
        const matched = regex ? regex.test(header) : partial ? normalize(header).includes(key) : normalize(header) === key
        return matched ? [index] : []
      })
    }
    if (matches.length > 1) {
      const actual = matches.map(index => `${headers[index]} (column ${index + 1})`).join(', ')
      throw new Error(`Column selector "${item}" is ambiguous. Choose an exact header or column letter. Matches: ${actual}.`)
    }
    if (matches.length === 1) return matches[0]
  }
  throw new Error(`Column "${query}" was not found. Available headers: ${headers.slice(0, 30).join(', ')}.`)
}

const indices = (table, columns) => list(columns).map(column => headerIndex(table.headers, column))
const numeric = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || !value.trim()) return null
  const raw = value.trim()
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(raw)) return null
  const number = raw.endsWith('%') ? Number(raw.slice(0, -1)) / 100 : Number(raw)
  return Number.isFinite(number) ? number : null
}
const typedKey = value => value instanceof Date ? ['date', value.getTime()] : [typeof value, value]
const keyOf = values => JSON.stringify(values.map(typedKey))
const uniqueName = (seen, preferred) => {
  let name = preferred
  for (let number = 2; seen.has(normalize(name)); number++) name = `${preferred} (${number})`
  seen.add(normalize(name))
  return name
}

function sheetName(name) {
  return String(name ?? '').replace(/[\\/?*:\[\]\x00-\x1f]/g, '_').trim().replace(/^'+|'+$/g, '').slice(0, 31).replace(/'+$/g, '') || 'Report'
}

function writeSheet(book, name, headers, rows, replace = false) {
  if (rows.length >= MAX_ROWS || headers.length > MAX_COLUMNS) throw new Error('The output exceeds Excel worksheet limits.')
  if (name !== sheetName(name)) throw new Error(`Provide a valid Excel worksheet name with up to 31 characters: "${name}".`)
  const old = book.worksheets.find(sheet => normalize(sheet.name) === normalize(name))
  if (old && !replace) throw new Error(`Worksheet "${name}" already exists. Choose a different name or enable replacement.`)
  if (old) book.removeWorksheet(old.id)
  const sheet = book.addWorksheet(name)
  sheet.addRow(headers)
  for (let index = 0; index < rows.length; index++) sheet.getRow(index + 2).values = rows[index]
  return sheet
}

function emitTable(ctx, p, table, defaultSheet) {
  if (p.destinationMode && p.destinationMode !== 'legacy') {
    const header = p.destinationIncludeHeader !== false;
    const rows = header ? [table.headers, ...table.rows] : table.rows;
    const source = !p.sourceData && p.book && !p.outputBook ? ctx.sheet(p.book, p.sheet) : undefined;
    atDestination(ctx, { ...p, destinationBook: p.outputBook }, parseRange,
      { source, height: rows.length, width: table.headers.length },
      (sheet, start) => writeCells(sheet, start, rows, { overwrite: p.replace, formats: table.formats, styleHeader: table.styleHeader, header }));
  } else if (p.outputData) {
    if (own(ctx.data, p.outputData) && !p.replace) throw new Error(`Dataset "${p.outputData}" already exists. Enable replacement to reuse its name.`)
    Object.defineProperty(ctx.data, p.outputData, { value: table, writable: true, configurable: true, enumerable: true })
  } else {
    const sheet = writeSheet(ctx.book(p.outputBook || p.book), p.outputSheet || defaultSheet, table.headers, table.rows, p.replace)
    if (table.styleHeader) {
      sheet.getRow(1).eachCell(cell => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF205569' } };
      });
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
    }
    if (table.formats) for (const [column, format] of table.formats.entries()) {
      if (format) for (let row = 2; row <= table.rows.length + 1; row++) {
        const cell = sheet.findCell(row, column + 1);
        if (cell) cell.numFmt = format;
      }
    }
  }
  ctx.record(table.rows.length)
  return table
}

function compare(a, b) {
  if (a instanceof Date && b instanceof Date) return Math.sign(a.getTime() - b.getTime())
  const x = numeric(a)
  const y = numeric(b)
  if (x != null && y != null) return Math.sign(x - y)
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, { sensitivity: 'base', numeric: true })
}

const binary = new Map([
  ['OR', [1, (a, b) => Boolean(a() || b())]],
  ['AND', [2, (a, b) => Boolean(a() && b())]],
  ['=', [3, (a, b) => !empty(a()) && !empty(b()) && compare(a(), b()) === 0]],
  ['!=', [3, (a, b) => !empty(a()) && !empty(b()) && compare(a(), b()) !== 0]],
  ['>', [3, (a, b) => !empty(a()) && !empty(b()) && compare(a(), b()) > 0]],
  ['>=', [3, (a, b) => !empty(a()) && !empty(b()) && compare(a(), b()) >= 0]],
  ['<', [3, (a, b) => !empty(a()) && !empty(b()) && compare(a(), b()) < 0]],
  ['<=', [3, (a, b) => !empty(a()) && !empty(b()) && compare(a(), b()) <= 0]],
  ['&', [4, (a, b) => String(a() ?? '') + String(b() ?? '')]]
])
for (const [operator, priority, calculate] of [
  ['+', 5, (x, y) => x + y], ['-', 5, (x, y) => x - y], ['*', 6, (x, y) => x * y],
  ['/', 6, (x, y) => y ? x / y : null], ['%', 6, (x, y) => y ? x % y : null]
]) {
  binary.set(operator, [priority, (a, b) => {
    const x = numeric(a())
    const y = numeric(b())
    if (x == null || y == null) return null
    const result = calculate(x, y)
    return Number.isFinite(result) ? result : null
  }])
}

function comparableDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime()
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)) return null
  const time = Date.parse(value)
  return Number.isFinite(time) ? time : null
}

const expressionFunctions = new Map([
  ['IF', [3, (test, yes, no) => test() ? yes() : no()]],
  ['COALESCE', [0, (...args) => {
    for (const get of args) {
      const value = get()
      if (!empty(value)) return value
    }
    return null
  }]],
  ['BLANK', [1, arg => empty(arg())]],
  ['ISBLANK', [1, arg => empty(arg())]],
  ['NUMBER', [1, arg => numeric(arg())]],
  ['ISNUMBER', [1, arg => numeric(arg()) != null]],
  ['TEXT', [1, arg => String(arg() ?? '')]],
  ['TRIM', [1, arg => String(arg() ?? '').trim()]],
  ['LOWER', [1, arg => String(arg() ?? '').toLocaleLowerCase()]],
  ['UPPER', [1, arg => String(arg() ?? '').toLocaleUpperCase()]],
  ['ABS', [1, arg => numeric(arg()) == null ? null : Math.abs(numeric(arg()))]],
  ['ROUND', [2, (arg, decimals) => {
    const value = numeric(arg())
    const precision = numeric(decimals())
    if (value == null || !Number.isInteger(precision) || precision < 0 || precision > 15) return null
    return Number(value.toFixed(precision))
  }]],
  ['CONTAINS', [2, (arg, seek) => !empty(arg()) && normalize(arg()).includes(normalize(seek()))]],
  ['STARTSWITH', [2, (arg, seek) => !empty(arg()) && normalize(arg()).startsWith(normalize(seek()))]],
  ['ENDSWITH', [2, (arg, seek) => !empty(arg()) && normalize(arg()).endsWith(normalize(seek()))]],
  ['BETWEEN', [3, (arg, low, high) => !empty(arg()) && compare(arg(), low()) >= 0 && compare(arg(), high()) <= 0]],
  ['DATE', [1, arg => comparableDate(arg())]],
  ['DAYSAGO', [1, days => {
    const value = numeric(days())
    return value == null ? null : Date.now() - value * 86_400_000
  }]]
])

export function compileExpression(text, headers, vars = Object.create(null)) {
  const expression = String(text ?? '').trim()
  if (!expression) throw new Error('Enter an expression.')
  if (expression.length > 2_000) throw new Error('Expressions are limited to 2,000 characters.')
  const pattern = /\s*(\[[^\]]+\]|\{\{\s*[A-Za-z_][\w.-]*\s*\}\}|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?%?|<>|!=|==|<=|>=|[=<>+*%/\-&(),]|[A-Za-z_][A-Za-z_0-9]*)/gy
  const tokens = []
  for (let cursor = 0; cursor < expression.length;) {
    pattern.lastIndex = cursor
    const match = pattern.exec(expression)
    if (!match) throw new Error(`Unexpected expression text near "${expression.slice(cursor, cursor + 20)}".`)
    tokens.push(match[1])
    cursor = pattern.lastIndex
  }
  let cursor = 0
  const peek = () => tokens[cursor]?.toUpperCase()
  const expect = token => {
    if (tokens[cursor] !== token) throw new Error(`Expected "${token}" in the expression.`)
    cursor++
  }
  function atom(depth) {
    if (depth > 64) throw new Error('The expression exceeds the nesting limit.')
    const token = tokens[cursor++]
    if (token === '(') {
      const inner = parse(0, depth + 1)
      expect(')')
      return inner
    }
    if (token?.toUpperCase() === 'NOT') {
      const inner = parse(3, depth + 1)
      return row => !inner(row)
    }
    if (token === '-' || token === '+') {
      const inner = atom(depth + 1)
      return row => {
        const value = numeric(inner(row))
        return value == null ? null : token === '-' ? -value : value
      }
    }
    if (token?.startsWith('[')) {
      const index = headerIndex(headers, token.slice(1, -1))
      return row => row[index]
    }
    if (token?.startsWith('{{')) {
      const key = token.slice(2, -2).trim()
      const path = key.split('.')
      const value = own(vars, key) ? vars[key] : path.reduce((object, part) => object != null && own(object, part) ? object[part] : undefined, vars)
      if (value === undefined) throw new Error(`Workflow variable "${key}" is missing.`)
      return () => value
    }
    if (/^['"]/.test(token ?? '')) {
      const value = token.slice(1, -1).replace(/\\(['"\\nrt])/g, (_, escape) => ({ n: '\n', r: '\r', t: '\t' })[escape] ?? escape)
      return () => value
    }
    if (/^(?:\d|\.\d)/.test(token ?? '')) {
      const value = numeric(token)
      return () => value
    }
    const name = token?.toUpperCase()
    if (name === 'TRUE' || name === 'FALSE' || name === 'NULL') return () => name === 'NULL' ? null : name === 'TRUE'
    if (expressionFunctions.has(name)) {
      const [arity, action] = expressionFunctions.get(name)
      const args = []
      expect('(')
      if (peek() !== ')') {
        do {
          args.push(parse(0, depth + 1))
          if (peek() !== ',') break
          cursor++
        } while (true)
      }
      expect(')')
      if (arity ? args.length !== arity : !args.length) throw new Error(`Wrong argument count for ${name}.`)
      return row => action(...args.map(arg => () => arg(row)))
    }
    throw new Error(`Unsupported expression token "${token ?? 'end of expression'}".`)
  }
  function parse(min, depth) {
    let left = atom(depth)
    while (true) {
      const key = peek() === '<>' ? '!=' : peek() === '==' ? '=' : peek()
      const operation = binary.get(key)
      if (!operation || operation[0] < min) break
      cursor++
      const right = parse(operation[0] + 1, depth + 1)
      const previous = left
      left = row => operation[1](() => previous(row), () => right(row))
    }
    return left
  }
  const evaluate = parse(0, 0)
  if (cursor !== tokens.length) throw new Error(`Unexpected token "${tokens[cursor]}".`)
  return evaluate
}

const employeeName = value => {
  const text = normalize(value).normalize('NFKD').replace(/\p{M}/gu, '')
  const parts = text.split(',')
  const reordered = parts.length === 2 ? `${parts[1]} ${parts[0]}` : text
  return reordered.replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function appendTables(left, right) {
  const seen = new Set()
  const headers = left.headers.map(header => uniqueName(seen, header))
  const rightSeen = new Set()
  const positions = right.headers.map(header => {
    const unique = uniqueName(rightSeen, header)
    const matching = headers.findIndex(target => normalize(target) === normalize(unique))
    if (matching >= 0) return matching
    headers.push(uniqueName(seen, unique))
    return headers.length - 1
  })
  return {
    headers,
    rows: [
      ...left.rows.map(row => Array.from({ length: headers.length }, (_, index) => row[index] ?? null)),
      ...right.rows.map(row => {
        const output = Array(headers.length).fill(null)
        positions.forEach((position, index) => { output[position] = row[index] })
        return output
      })
    ]
  }
}

function projectedColumns(right, left, keys, selection) {
  const selectors = list(selection)
  const seen = new Set(left.headers.map(normalize))
  return (selectors.length ? selectors.map(selector => {
    const [spec, name] = selector.split(/\s*=>\s*/)
    const index = headerIndex(right.headers, spec)
    return [index, name || right.headers[index]]
  }) : right.headers.flatMap((name, index) => keys.includes(index) ? [] : [[index, name]]))
    .map(([index, title]) => [index, uniqueName(seen, seen.has(normalize(title)) ? `${title} [right]` : title)])
}

function indexOfKey(table, positions, mode) {
  const transform = mode === 'name' ? employeeName : mode === 'case' ? normalize : value => value
  const key = row => {
    const fields = positions.map(index => transform(row[index]))
    return fields.some(value => empty(value)) ? null : keyOf(fields)
  }
  const index = new Map()
  table.rows.forEach((row, id) => {
    const value = key(row)
    if (value == null) return
    let bucket = index.get(value)
    if (!bucket) index.set(value, bucket = [])
    bucket.push(id)
  })
  return index
}

function ngrams(name) {
  const letters = ` ${name} `
  return [...new Set(Array.from({ length: letters.length - 1 }, (_, index) => letters.slice(index, index + 2)))]
}

function editDistance(a, b) {
  if (a.length > b.length) [a, b] = [b, a]
  let previous = Array.from({ length: a.length + 1 }, (_, index) => index)
  let current = Array(a.length + 1)
  for (let j = 1; j <= b.length; j++) {
    current[0] = j
    for (let i = 1; i <= a.length; i++) {
      current[i] = Math.min(current[i - 1] + 1, previous[i] + 1, previous[i - 1] + Number(a[i - 1] !== b[j - 1]))
    }
    const buffer = previous
    previous = current
    current = buffer
  }
  return previous[a.length]
}

function buildFuzzy(right, leftIndex, rightIndex, threshold) {
  const buckets = new Map()
  const exact = new Map()
  const cache = new Map()
  const names = right.rows.map(row => employeeName(row[rightIndex]).slice(0, 160))
  names.forEach((name, index) => {
    if (!name) return
    let identical = exact.get(name)
    if (!identical) exact.set(name, identical = [])
    identical.push(index)
    for (const gram of ngrams(name)) {
      let list = buckets.get(gram)
      if (!list) buckets.set(gram, list = [])
      list.push(index)
    }
  })
  const limit = Math.min(Math.max(Number(threshold) || 88, 1), 100) / 100
  return row => {
    const input = employeeName(row[leftIndex]).slice(0, 160)
    if (!input) return []
    if (exact.has(input)) return exact.get(input)
    if (cache.has(input)) return cache.get(input)
    const overlap = new Map()
    for (const gram of ngrams(input)) {
      for (const index of buckets.get(gram) || []) overlap.set(index, (overlap.get(index) || 0) + 1)
    }
    const candidates = [...overlap].sort((a, b) => b[1] - a[1]).slice(0, 500)
    let best = limit
    let ids = []
    for (const [index] of candidates) {
      const size = Math.max(input.length, names[index].length)
      if (1 - Math.abs(input.length - names[index].length) / size < best) continue
      const score = 1 - editDistance(input, names[index]) / size
      if (score < best) continue
      if (score > best) ids = []
      best = score
      ids.push(index)
    }
    if (cache.size < 2_000) cache.set(input, ids)
    return ids
  }
}

function buildNearest(right, leftIndex, rightIndex, mode, tolerance) {
  const convert = mode === 'date' ? comparableDate : numeric
  const units = mode === 'date' ? 86_400_000 : 1
  const max = Math.max(0, Number(tolerance) || 0) * units
  const candidates = right.rows.flatMap((row, index) => {
    const value = convert(row[rightIndex])
    return value == null ? [] : [{ value, index }]
  }).sort((a, b) => a.value - b.value)
  return row => {
    const value = convert(row[leftIndex])
    if (value == null || !candidates.length) return []
    let low = 0
    let high = candidates.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (candidates[mid].value < value) low = mid + 1
      else high = mid
    }
    const before = candidates[low - 1]
    const after = candidates[low]
    const best = Math.min(before ? value - before.value : Infinity, after ? after.value - value : Infinity)
    if (best > max) return []
    let start = low
    while (start > 0 && value - candidates[start - 1].value === best) start--
    let end = low
    while (end < candidates.length && candidates[end].value - value === best) end++
    return candidates.slice(start, end).map(candidate => candidate.index).sort((a, b) => a - b)
  }
}

function buildPass(left, right, leftKeys, rightKeys, mode, p) {
  const leftIndexes = indices(left, leftKeys)
  const rightIndexes = indices(right, rightKeys)
  if (!leftIndexes.length || leftIndexes.length !== rightIndexes.length) throw new Error('Match keys must contain the same number of source and comparison columns.')
  if (['fuzzy', 'date', 'closest'].includes(mode) && leftIndexes.length !== 1) throw new Error(`${mode} matching requires exactly one key column per input.`)
  let match
  if (mode === 'fuzzy') match = buildFuzzy(right, leftIndexes[0], rightIndexes[0], p.threshold)
  else if (mode === 'date' || mode === 'closest') match = buildNearest(right, leftIndexes[0], rightIndexes[0], mode, p.tolerance)
  else {
    if (!['exact', 'case', 'name'].includes(mode)) throw new Error(`Unknown matching mode "${mode}".`)
    const rightIndex = indexOfKey(right, rightIndexes, mode)
    const transform = mode === 'name' ? employeeName : mode === 'case' ? normalize : value => value
    match = row => {
      const key = leftIndexes.map(index => transform(row[index]))
      return key.some(empty) ? [] : rightIndex.get(keyOf(key)) ?? []
    }
  }
  return { mode, leftIndexes, rightIndexes, match }
}

function formatLabel(values) {
  return values.map(value => value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? '')).join(' · ')
}

async function chooseMatches(ctx, p, leftLabel, right, matches, compareColumn) {
  const mode = p.duplicates || 'first'
  if (matches.length <= 1 || mode === 'all' || mode === 'sum' || mode === 'average') return matches
  if (mode === 'first') return matches.slice(0, 1)
  if (mode === 'last') return matches.slice(-1)
  if (mode === 'skip') return []
  if (mode === 'review') {
    const visible = matches.slice(0, 100)
    const options = [['skip', 'Leave unmatched'], ...visible.map(id => [
      String(id), `Row ${right.rowNumbers?.[id] ?? id + 2}: ${formatLabel(right.rows[id].slice(0, 6))}`
    ])]
    const answer = await ctx.prompt({
      kind: 'form',
      title: 'Resolve match',
      description: `"${leftLabel}" has ${matches.length} candidate records. Choose a record or leave it unmatched.`,
      fields: [{ key: 'choice', label: 'Comparison record', type: 'select', options, default: 'skip' }]
    })
    const chosen = Number(answer?.choice)
    return visible.includes(chosen) ? [chosen] : []
  }
  const get = id => right.rows[id][compareColumn]
  const usable = matches.filter(id => !empty(get(id)))
  if (!usable.length) return matches.slice(0, 1)
  const preferred = usable.reduce((winner, id) => {
    const order = compare(get(id), get(winner))
    return (mode === 'latest' || mode === 'highest' ? order > 0 : order < 0) ? id : winner
  })
  return [preferred]
}

function aggregateMatches(right, selected, projected, mode) {
  const values = right.rows[selected[0]]
  return projected.map(([index]) => {
    const cells = selected.map(id => numeric(right.rows[id][index])).filter(value => value != null)
    if (cells.length === 0) return values[index]
    const sum = cells.reduce((total, value) => total + value, 0)
    return mode === 'sum' ? sum : sum / cells.length
  })
}

async function runJoin(ctx, p, override) {
  const left = inputTable(ctx, p)
  const right = inputTable(ctx, { book: p.rightBook, sheet: p.rightSheet, headerRow: p.rightHeaderRow, sourceData: p.rightData })
  const type = override || p.joinType || 'left'
  if (!['left', 'right', 'inner', 'full', 'anti', 'cross', 'append'].includes(type)) throw new Error(`Unknown join type "${type}".`)
  if (type === 'append') return emitTable(ctx, p, appendTables(left, right), 'Joint report')
  const passes = type === 'cross' ? [] : [buildPass(left, right, p.leftKeys, p.rightKeys, p.match || 'exact', p)]
  for (const rule of String(type === 'cross' ? '' : p.fallbacks ?? '').split(/\r?\n/).filter(line => line.trim())) {
    const match = rule.match(/^\s*(\w+)\s*:\s*(.+?)\s*=>\s*(.+?)\s*$/)
    if (!match) throw new Error('Use one fallback per line with the syntax case: Employee Email => Email.')
    passes.push(buildPass(left, right, match[2], match[3], match[1].toLowerCase(), p))
  }
  const firstPass = passes[0]
  const projected = projectedColumns(right, left, firstPass?.rightIndexes || [], p.columns)
  const headers = type === 'anti' ? [...left.headers] : [...left.headers, ...projected.map(([, name]) => name)]
  const rows = []
  const audit = []
  const matchedRight = new Set()
  const duplicateMode = p.duplicates || 'first'
  const orderColumn = ['highest', 'lowest', 'latest', 'oldest'].includes(duplicateMode) ? headerIndex(right.headers, p.orderBy) : -1
  const append = row => {
    if (rows.length >= MAX_JOIN_ROWS) throw new Error('This join would exceed 1,000,000 rows. Filter the inputs or select a different duplicate behavior.')
    rows.push(row)
  }
  const fullCross = type === 'cross' ? right.rows.map((_, index) => index) : null
  if (fullCross && left.rows.length * right.rows.length > MAX_JOIN_ROWS) {
    throw new Error('This cross join would exceed 1,000,000 rows.')
  }
  for (let index = 0; index < left.rows.length; index++) {
    if (index % 5_000 === 0) ctx.progress?.(index, left.rows.length, 'Matching records')
    const row = left.rows[index]
    let candidates = fullCross ?? []
    let matchedBy = type === 'cross' ? type : ''
    for (const pass of passes) {
      candidates = pass.match(row)
      if (candidates.length) {
        matchedBy = pass.mode
        break
      }
    }
    const leftLabel = firstPass ? formatLabel(firstPass.leftIndexes.map(column => row[column])) : ''
    const selected = fullCross ? candidates : candidates.length <= 1 ? candidates : await chooseMatches(ctx, p, leftLabel, right, candidates, orderColumn)
    if (p.auditSheet && (candidates.length !== 1 || !selected.length)) {
      audit.push([left.rowNumbers?.[index] ?? index + 2, leftLabel, selected.length ? 'Ambiguous, resolved' : candidates.length ? 'Ambiguous, skipped' : 'Unmatched',
        matchedBy, candidates.length, candidates.slice(0, 20).map(id => right.rowNumbers?.[id] ?? id + 2).join(', '),
        selected.slice(0, 20).map(id => right.rowNumbers?.[id] ?? id + 2).join(', ')])
    }
    if (type === 'anti') {
      if (!selected.length) append([...row])
      continue
    }
    for (const id of selected) matchedRight.add(id)
    if (selected.length > 1 && ['sum', 'average'].includes(duplicateMode) && !fullCross) {
      append([...row, ...aggregateMatches(right, selected, projected, duplicateMode)])
    } else {
      for (const id of selected) append([...row, ...projected.map(([column]) => right.rows[id][column])])
    }
    if (!selected.length && ['left', 'full'].includes(type)) append([...row, ...Array(projected.length).fill(null)])
  }
  if (type === 'full' || type === 'right') {
    right.rows.forEach((row, id) => {
      if (matchedRight.has(id)) return
      const leftRow = Array(left.headers.length).fill(null)
      firstPass.leftIndexes.forEach((column, i) => { leftRow[column] = row[firstPass.rightIndexes[i]] })
      append([...leftRow, ...projected.map(([column]) => row[column])])
    })
  }
  if (p.auditSheet) {
    if (!p.outputData && normalize(p.auditSheet) === normalize(p.outputSheet || 'Joint report')) throw new Error('Choose different sheet names for the report and its match audit.')
    const book = ctx.book(p.outputBook || p.book)
    const existingAudit = book.worksheets.find(sheet => normalize(sheet.name) === normalize(p.auditSheet))
    if (existingAudit && !p.replace) throw new Error(`Match audit sheet "${p.auditSheet}" already exists.`)
    if (p.auditSheet !== sheetName(p.auditSheet)) throw new Error('Choose a valid sheet name for the match audit.')
  }
  const result = emitTable(ctx, p, { headers, rows }, 'Joint report')
  if (p.auditSheet) {
    writeSheet(ctx.book(p.outputBook || p.book), p.auditSheet,
      ['Source row', 'Source key', 'Status', 'Matched by', 'Candidate count', 'Candidate rows', 'Selected rows'], audit, p.replace)
    if (audit.length) ctx.warn(`Review ${audit.length} unmatched or ambiguous records on "${p.auditSheet}".`)
  }
  return result
}

const rightSource = [
  field('rightBook', 'Comparison workbook', 'comparison'),
  field('rightSheet', 'Comparison sheet'),
  whole('rightHeaderRow', 'Comparison header row', 1, 'Use 0 to detect the row automatically.'),
  field('rightData', 'Or use a named comparison dataset')
]
const keyFields = [
  field('leftKeys', 'Source match columns', 'Employee ID', headersHelp),
  field('rightKeys', 'Comparison match columns', 'Employee ID', headersHelp),
  field('columns', 'Columns to pull', '', 'Blank copies every right-side non-key column. Rename with Appointments|Appts=>Appointments.'),
  options('match', 'Matching method', ['exact', ['case', 'Case-insensitive'], ['name', 'Standardized full name'], 'fuzzy', ['date', 'Closest date'], ['closest', 'Closest numeric value']]),
  area('fallbacks', 'Fallback match rules', '', 'One per line. Use case: Email => Email or name: Rep Name => Employee Name.'),
  whole('threshold', 'Minimum fuzzy match percentage', 88),
  whole('tolerance', 'Maximum date gap in days or numeric distance', 0),
  options('duplicates', 'Multiple candidates', ['first', 'last', 'all', 'skip', 'sum', 'average', 'latest', 'oldest', 'highest', 'lowest', 'review']),
  field('orderBy', 'Comparison date or value for duplicate ordering'),
  field('auditSheet', 'Optional match audit sheet', '', 'Entries include unmatched keys, ambiguous records, and linked worksheet row numbers.')
]

function replaceField(table, name, values) {
  name = String(name ?? '').trim()
  if (!name) throw new Error('Choose a result column name.')
  const found = table.headers.map((header, index) => normalize(header) === normalize(name) ? index : -1).filter(index => index >= 0)
  if (found.length > 1) throw new Error(`More than one existing column is named "${name}". Use a unique result name.`)
  if (!found.length) return { headers: [...table.headers, name], rows: table.rows.map((row, index) => [...row, values[index] ?? null]) }
  const [column] = found
  const rows = table.rows.map((row, index) => {
    const result = [...row]
    result[column] = values[index] ?? null
    return result
  })
  return { headers: [...table.headers], rows }
}

function partitions(table, positions) {
  const groups = new Map()
  table.rows.forEach((row, index) => {
    const values = positions.map(position => row[position])
    const key = keyOf(values)
    let group = groups.get(key)
    if (!group) groups.set(key, group = { values, entries: [] })
    group.entries.push({ row, index })
  })
  return groups
}

function sortColumns(table, specification) {
  const columns = Array.isArray(specification) ? specification : list(specification)
  if (!columns.length) throw new Error('Enter at least one sorting or ranking column.')
  return columns.map(spec => {
    if (spec && typeof spec === 'object') return { column: headerIndex(table.headers, spec.column), direction: spec.direction === 'asc' ? 1 : -1 };
    const part = spec.match(/^(.*?)(?:\s+(asc|desc))?$/i)
    return { column: headerIndex(table.headers, part[1]), direction: part[2]?.toLowerCase() === 'asc' ? 1 : -1 }
  })
}

function byColumns(columns, type = 'mixed') {
  return (a, b) => {
    for (const { column, direction } of columns) {
      const x = type === 'numeric' ? numeric(a[column]) : a[column]
      const y = type === 'numeric' ? numeric(b[column]) : b[column]
      if (empty(x) || empty(y)) {
        if (empty(x) && empty(y)) continue
        return empty(x) ? 1 : -1
      }
      const order = (type === 'numeric' ? x - y : compare(x, y)) * direction
      if (order) return order
    }
    return 0
  }
}

function runRank(ctx, p, mode = 'rank') {
  const table = inputTable(ctx, p)
  const columns = sortColumns(table, p.metrics)
  const order = byColumns(columns, 'numeric')
  const minColumn = p.sampleColumn ? headerIndex(table.headers, p.sampleColumn) : -1
  const condition = p.condition ? compileExpression(p.condition, table.headers, ctx.vars) : () => true
  const filter = row => numeric(row[columns[0].column]) != null && condition(row) &&
    (minColumn < 0 || (numeric(row[minColumn]) ?? -Infinity) >= Number(p.minimum ?? 0))
  const groups = partitions(table, indices(table, p.groups))
  const values = Array(table.rows.length).fill(null)
  const ordered = []
  for (const group of groups.values()) {
    const eligible = group.entries.filter(entry => filter(entry.row)).sort((a, b) => order(a.row, b.row))
    let dense = 0
    let standard = 1
    for (let position = 0; position < eligible.length; position++) {
      const entry = eligible[position]
      if (position === 0 || order(entry.row, eligible[position - 1].row) !== 0) {
        dense++
        standard = position + 1
      }
      const rank = p.ties === 'dense' ? dense : p.ties === 'ordinal' ? position + 1 : standard
      if (mode === 'percentile') {
        values[entry.index] = eligible.length === 1 ? 1 : (eligible.length - standard) / (eligible.length - 1)
      } else {
        values[entry.index] = rank
      }
      if (mode === 'top' && (p.includeTies === false ? position + 1 : rank) <= Math.max(1, Number(p.limit) || 10)) ordered.push(entry.index)
    }
  }
  const output = replaceField(table, p.result || (mode === 'percentile' ? 'Percentile' : 'Rank'), values)
  if (mode === 'top') output.rows = ordered.map(index => output.rows[index])
  return emitTable(ctx, p, output, 'Ranked report')
}

function runWeighted(ctx, p) {
  const table = inputTable(ctx, p)
  const metrics = list(p.metrics).map(item => {
    const [column, weight, direction] = item.split(':').map(part => part.trim())
    const multiplier = weight === undefined || weight === '' ? 1 : numeric(weight)
    if (multiplier == null || multiplier < 0) throw new Error(`Invalid weight for "${column}".`)
    return { column: headerIndex(table.headers, column), multiplier, sign: /^(asc|low|lower)$/i.test(direction ?? '') ? -1 : 1 }
  })
  if (!metrics.length || !metrics.some(metric => metric.multiplier > 0)) throw new Error('Set at least one positive metric weight.')
  const filter = p.condition ? compileExpression(p.condition, table.headers, ctx.vars) : () => true
  const values = table.rows.map(row => {
    if (!filter(row)) return null
    let numerator = 0
    let denominator = 0
    for (const metric of metrics) {
      if (metric.multiplier === 0) continue
      const value = numeric(row[metric.column])
      if (value == null) {
        if (p.missing !== 'available') return null
        continue
      }
      numerator += value * metric.multiplier * metric.sign
      denominator += metric.multiplier
    }
    if (!denominator) return null
    return p.normalize === false ? numerator : numerator / denominator
  })
  return emitTable(ctx, p, replaceField(table, p.result || 'Weighted Score', values), 'Weighted scores')
}

const aggregateAliases = new Map([
  ['avg', 'average'], ['mean', 'average'], ['weighted average', 'weighted'], ['distinct count', 'distinct'],
  ['stddev', 'stdev'], ['volatility', 'stdev'], ['percent of total', 'share']
])
const aggregates = new Set(['sum', 'average', 'min', 'max', 'median', 'count', 'distinct', 'stdev', 'first', 'last', 'weighted', 'ratio', 'share'])

function parseMeasures(table, specification, available = aggregates) {
  const seen = new Set()
  const definitions = Array.isArray(specification) ? specification : list(specification || '*:count:Records')
  const measures = definitions.map(spec => {
    const [query, raw = 'sum', label, extra] = typeof spec === 'object' && spec ?
      [spec.column, spec.operation, spec.label, spec.secondary] : String(spec).split(':').map(text => text.trim())
    const op = aggregateAliases.get(normalize(raw)) || normalize(raw)
    if (!available.has(op)) throw new Error(`Unsupported summary operation "${raw}".`)
    if (query === '*' && op !== 'count') throw new Error('Only count supports * as a column.')
    const column = query === '*' ? -1 : headerIndex(table.headers, query)
    const secondary = op === 'weighted' || op === 'ratio' ? headerIndex(table.headers, extra) : -1
    const title = uniqueName(seen, label || (query === '*' ? 'Records' : `${table.headers[column]} ${op}`))
    return { op, column, secondary, title }
  })
  if (!measures.length) throw new Error('Enter at least one summary measure.')
  return measures
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0)
}

function aggregate(entries, measure, total = null) {
  const { column, op, secondary } = measure
  if (column < 0) return entries.length
  if (op === 'weighted' || op === 'ratio') {
    let numerator = 0
    let denominator = 0
    for (const { row } of entries) {
      const value = numeric(row[column])
      const weight = numeric(row[secondary])
      if (value == null || weight == null) continue
      numerator += op === 'weighted' ? value * weight : value
      denominator += weight
    }
    return denominator ? numerator / denominator : null
  }
  const cells = entries.map(({ row }) => row[column]).filter(value => !empty(value))
  if (op === 'count') return cells.length
  if (op === 'distinct') return new Set(cells.map(value => keyOf([value]))).size
  if (!cells.length) return null
  if (op === 'first') return cells[0]
  if (op === 'last') return cells.at(-1)
  const numbers = cells.map(numeric).filter(value => value != null)
  if (!numbers.length) return null
  if (op === 'sum') return sum(numbers)
  if (op === 'share') return total ? sum(numbers) / total : null
  if (op === 'average') return sum(numbers) / numbers.length
  if (op === 'min') return numbers.reduce((best, value) => Math.min(best, value))
  if (op === 'max') return numbers.reduce((best, value) => Math.max(best, value))
  if (op === 'median') {
    numbers.sort((a, b) => a - b)
    const middle = Math.floor(numbers.length / 2)
    return numbers.length % 2 ? numbers[middle] : (numbers[middle - 1] + numbers[middle]) / 2
  }
  if (op === 'stdev') {
    if (numbers.length < 2) return null
    const mean = sum(numbers) / numbers.length
    return Math.sqrt(numbers.reduce((total, value) => total + (value - mean) ** 2, 0) / (numbers.length - 1))
  }
  return null
}

function runSummary(ctx, p, mode = 'summary') {
  const input = inputTable(ctx, p)
  const table = p.condition ? { ...input, rows: input.rows.filter(compileExpression(p.condition, input.headers, ctx.vars)) } : input
  const groupColumns = indices(table, p.groups)
  const measures = parseMeasures(table, p.measures)
  const allEntries = table.rows.map(row => ({ row }))
  const totals = measures.map(measure => measure.op === 'share' ? aggregate(allEntries, { ...measure, op: 'sum' }) : null)
  const values = entries => measures.map((measure, index) => aggregate(entries, measure, totals[index]))
  const groupHeaders = groupColumns.map(column => table.headers[column])
  const headers = [...groupHeaders]
  const rows = []
  const groups = partitions(table, groupColumns)
  const used = new Set(groupHeaders.map(normalize))
  if (mode !== 'pivot') {
    headers.push(...measures.map(measure => uniqueName(used, measure.title)))
    if (groupColumns.length === 0) {
      rows.push(values(allEntries))
    } else {
      for (const { values: key, entries } of groups.values()) rows.push([...key, ...values(entries)])
      if (p.total) rows.push(['Grand total', ...Array(groupColumns.length - 1).fill(null), ...values(allEntries)])
    }
    const formats = [...groupHeaders.map(() => null), ...measures.map(measure => ['ratio', 'share'].includes(measure.op) ? '0.00%' : null)]
    return emitTable(ctx, p, { headers, rows, formats, styleHeader: Boolean(p.formatSummary) }, 'Summary')
  }
  const pivotColumn = headerIndex(table.headers, p.pivotColumn)
  const distinct = new Map()
  for (const row of table.rows) {
    const key = keyOf([row[pivotColumn]])
    if (!distinct.has(key)) distinct.set(key, empty(row[pivotColumn]) ? '(blank)' : formatLabel([row[pivotColumn]]))
  }
  if ((distinct.size + Number(Boolean(p.total))) * measures.length + headers.length > MAX_COLUMNS) {
    throw new Error('Too many distinct values to pivot into Excel columns.')
  }
  for (const name of distinct.values()) {
    for (const measure of measures) headers.push(uniqueName(used, measures.length === 1 ? name : `${name} · ${measure.title}`))
  }
  if (p.total) headers.push(...measures.map(measure => uniqueName(used, `Total · ${measure.title}`)))
  const breakdown = entries => {
    const subgroups = new Map()
    for (const entry of entries) {
      const key = keyOf([entry.row[pivotColumn]])
      let members = subgroups.get(key)
      if (!members) subgroups.set(key, members = [])
      members.push(entry)
    }
    const output = []
    for (const key of distinct.keys()) output.push(...values(subgroups.get(key) || []))
    if (p.total) output.push(...values(entries))
    return output
  }
  if (!groupColumns.length) rows.push(breakdown(allEntries))
  else {
    for (const { values: key, entries } of groups.values()) rows.push([...key, ...breakdown(entries)])
    if (p.total) rows.push(['Grand total', ...Array(groupColumns.length - 1).fill(null), ...breakdown(allEntries)])
  }
  if (headers.length === 0) throw new Error('The pivot input contains no values.')
  return emitTable(ctx, p, { headers, rows }, 'Pivot summary')
}

function runPeriodChange(ctx, p) {
  const table = inputTable(ctx, p)
  const current = headerIndex(table.headers, p.current)
  const previous = headerIndex(table.headers, p.previous)
  const values = table.rows.map(row => {
    const now = numeric(row[current])
    const then = numeric(row[previous])
    if (now == null || then == null) return null
    return p.mode === 'difference' ? now - then : then ? (now - then) / Math.abs(then) : null
  })
  const title = p.result || 'Change';
  const output = replaceField(table, title, values);
  const index = headerIndex(output.headers, title);
  output.formats = output.headers.map((_, column) => column === index ? (p.mode === 'difference' ? null : '0.00%') :
    table.formats?.[column] ?? null);
  return emitTable(ctx, p, output, 'Comparison')
}

function runRunning(ctx, p, mode) {
  const table = inputTable(ctx, p)
  const index = headerIndex(table.headers, p.column)
  const groups = partitions(table, indices(table, p.groups))
  const order = p.orderBy ? byColumns(sortColumns(table, p.orderBy)) : null
  const window = mode === 'moving' ? Math.max(1, Math.floor(Number(p.window) || 3)) : Infinity
  const results = Array(table.rows.length).fill(null)
  for (const { entries } of groups.values()) {
    if (order) entries.sort((a, b) => order(a.row, b.row))
    if (mode === 'outlier') {
      const values = entries.map(({ row }) => numeric(row[index])).filter(value => value != null)
      if (values.length < 2) continue
      const average = sum(values) / values.length
      const deviation = Math.sqrt(values.reduce((total, value) => total + (value - average) ** 2, 0) / (values.length - 1))
      const threshold = Number(p.threshold) > 0 ? Number(p.threshold) : 2
      for (const { row, index: target } of entries) {
        const value = numeric(row[index])
        if (value != null) results[target] = deviation > 0 && Math.abs(value - average) / deviation >= threshold
      }
      continue
    }
    let total = 0
    let count = 0
    for (let i = 0; i < entries.length; i++) {
      const value = numeric(entries[i].row[index])
      if (value != null) {
        total += value
        count++
      }
      if (i >= window) {
        const old = numeric(entries[i - window].row[index])
        if (old != null) {
          total -= old
          count--
        }
      }
      if (count) results[entries[i].index] = mode === 'moving' ? total / count : total
    }
  }
  const name = p.result || ({ cumulative: 'Cumulative total', moving: 'Moving average', outlier: 'Outlier' })[mode]
  return emitTable(ctx, p, replaceField(table, name, results), 'Analytics')
}

function projectTable(table, specification) {
  const names = new Set()
  const columns = (Array.isArray(specification) ? specification : list(specification)).map(spec => {
    const [query, title] = typeof spec === 'object' && spec ? [spec.source, spec.name] : String(spec).split(/\s*=>\s*/)
    const column = headerIndex(table.headers, query)
    return { column, title: uniqueName(names, title || table.headers[column]) }
  })
  if (!columns.length) throw new Error('Select one or more output columns.')
  return { headers: columns.map(item => item.title), rows: table.rows.map(row => columns.map(item => row[item.column])),
    ...(table.formats && { formats: columns.map(item => table.formats[item.column]) }) }
}

function runDedupe(ctx, p) {
  const table = inputTable(ctx, p)
  const by = p.keys ? indices(table, p.keys) : table.headers.map((_, index) => index)
  const getKey = row => {
    const values = by.map(column => row[column])
    if (p.ignoreBlank !== false && values.every(empty)) return null
    return keyOf(p.caseInsensitive ? values.map(value => typeof value === 'string' ? normalize(value) : value) : values)
  }
  const last = new Map()
  const frequency = new Map()
  table.rows.forEach((row, index) => {
    const key = getKey(row)
    if (key != null) {
      last.set(key, index)
      frequency.set(key, (frequency.get(key) || 0) + 1)
    }
  })
  const seen = new Set()
  const rows = table.rows.filter((row, index) => {
    const key = getKey(row)
    if (key == null) return p.keep !== 'duplicates'
    const first = !seen.has(key)
    seen.add(key)
    if (p.keep === 'last') return last.get(key) === index
    if (p.keep === 'discard') return frequency.get(key) === 1
    if (p.keep === 'duplicates') return frequency.get(key) > 1
    return first
  })
  return emitTable(ctx, p, { headers: table.headers, rows }, 'Unique records')
}

function runAudit(ctx, p) {
  const table = inputTable(ctx, p)
  const required = indices(table, p.required)
  const numberColumns = indices(table, p.numericColumns)
  const unique = indices(table, p.uniqueKeys)
  const dateColumns = indices(table, p.dateColumns)
  const seen = new Map()
  const headers = ['Source row', 'Finding', 'Field', 'Value or keys']
  const rows = []
  table.rows.forEach((row, index) => {
    const number = table.rowNumbers?.[index] ?? index + 2
    const flag = (label, column) => rows.push([number, label, table.headers[column], row[column]])
    for (const column of required) if (empty(row[column]) || (typeof row[column] === 'string' && !row[column].trim())) flag('Missing value', column)
    for (const column of numberColumns) if (!empty(row[column]) && numeric(row[column]) == null) flag('Invalid number', column)
    for (const column of dateColumns) if (!empty(row[column]) && comparableDate(row[column]) == null) flag('Invalid date', column)
    if (unique.length) {
      const values = unique.map(column => row[column])
      if (values.some(empty)) return
      const key = keyOf(values)
      if (seen.has(key)) rows.push([number, `Duplicates row ${seen.get(key)}`, unique.map(column => table.headers[column]).join(', '), formatLabel(values)])
      else seen.set(key, number)
    }
  })
  if (rows.length) ctx.warn(`Data audit found ${rows.length} issues.`)
  return emitTable(ctx, p, { headers, rows }, 'Quality audit')
}

function runUnpivot(ctx, p) {
  const table = inputTable(ctx, p)
  const keep = indices(table, p.keepColumns)
  const unpivot = p.columns ? indices(table, p.columns) : table.headers.flatMap((_, index) => keep.includes(index) ? [] : [index])
  if (!unpivot.length) throw new Error('Choose columns to unpivot.')
  const used = new Set(keep.map(column => normalize(table.headers[column])))
  const headers = [
    ...keep.map(column => table.headers[column]),
    uniqueName(used, p.attribute || 'Metric'),
    uniqueName(used, p.value || 'Value')
  ]
  const rows = []
  for (const row of table.rows) {
    const identity = keep.map(column => row[column])
    for (const column of unpivot) {
      if (p.includeBlank || !empty(row[column])) {
        if (rows.length >= MAX_JOIN_ROWS) throw new Error('The unpivot output would exceed 1,000,000 rows.')
        rows.push([...identity, table.headers[column], row[column]])
      }
    }
  }
  return emitTable(ctx, p, { headers, rows }, 'Unpivoted data')
}

function groupNames(table, positions, prefix, max, reserved = []) {
  if (!positions.length) throw new Error('Choose at least one grouping column.')
  const groups = partitions(table, positions)
  if (groups.size > max) throw new Error(`The data contains ${groups.size} groups and exceeds the current group limit of ${max}.`)
  const seen = new Set(reserved.map(normalize))
  return [...groups.values()].map(({ values, entries }) => {
    const base = String(prefix ?? '') + (formatLabel(values).trim() || 'Unassigned')
    let name = sheetName(base)
    for (let i = 2; seen.has(normalize(name)); i++) {
      const suffix = ` (${i})`
      name = sheetName(base).slice(0, 31 - suffix.length) + suffix
    }
    seen.add(normalize(name))
    return { name, base, entries }
  })
}

function copyGroupStyles(source, target, table, entries) {
  if (!source) return
  for (let column = 1; column <= table.headers.length; column++) {
    const sourceColumn = source.getColumn(column)
    if (sourceColumn.width != null) target.getColumn(column).width = sourceColumn.width
  }
  const copyRow = (original, destination) => {
    const sourceRow = source.getRow(original)
    const targetRow = target.getRow(destination)
    if (sourceRow.height != null) targetRow.height = sourceRow.height
    sourceRow.eachCell((cell, column) => {
      if (cell.style && Object.keys(cell.style).length) targetRow.getCell(column).style = structuredClone(cell.style)
    })
  }
  copyRow(table.first, 1)
  for (let i = 0; i < entries.length; i++) copyRow(table.rowNumbers[entries[i].index], i + 2)
}

async function runGroupReports(ctx, p, asWorkbooks = false) {
  const table = inputTable(ctx, p)
  const positions = indices(table, p.groups)
  const max = Math.min(Math.max(Number(p.maxGroups) || 100, 1), 250)
  const dest = asWorkbooks ? null : ctx.book(p.outputBook || p.book)
  const groups = groupNames(table, positions, p.prefix, max, p.replace ? [] : dest?.worksheets.map(sheet => sheet.name))
  const names = []
  const fileNames = new Set()
  const aliases = new Set((ctx.listBooks?.() ?? []).map(normalize))
  const styleSource = p.preserveStyles !== false && !p.sourceData ? ctx.sheet(p.book, p.sheet) : null
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i]
    const alias = uniqueName(aliases, `${String(p.aliasPrefix || 'group').trim()}-${i + 1}`)
    if (asWorkbooks) {
      const book = ctx.newBook(alias)
      const name = p.outputSheet || 'Report'
      const existing = book.worksheets.find(sheet => normalize(sheet.name) === normalize(name))
      const sheet = writeSheet(book, name, table.headers, group.entries.map(entry => entry.row), Boolean(existing && existing.rowCount === 0))
      copyGroupStyles(styleSource, sheet, table, group.entries)
      const display = group.base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 120) || group.name
      const filename = uniqueName(fileNames, display)
      if (p.autoExport !== false) await ctx.emitWorkbook(alias, `${filename}.xlsx`, { format: 'xlsx', sheet: name })
      names.push(alias)
    } else {
      const sheet = writeSheet(dest, group.name, table.headers, group.entries.map(entry => entry.row), p.replace)
      copyGroupStyles(styleSource, sheet, table, group.entries)
      names.push(group.name)
    }
    ctx.record(group.entries.length)
  }
  if (p.storeAs) Object.defineProperty(ctx.vars, p.storeAs, { value: names, writable: true, configurable: true, enumerable: true })
}

function runCalculate(ctx, p) {
  const table = inputTable(ctx, p)
  const compiled = compileExpression(p.expression, table.headers, ctx.vars)
  return emitTable(ctx, p, replaceField(table, p.name, table.rows.map(compiled)), 'Calculated report')
}

function runNormalize(ctx, p, mode) {
  const table = inputTable(ctx, p)
  const column = headerIndex(table.headers, p.column)
  const name = p.result || table.headers[column]
  let transform
  if (mode === 'name') {
    transform = value => employeeName(value).split(' ').map(part => part ? part[0].toLocaleUpperCase() + part.slice(1) : part).join(' ')
  } else if (mode === 'number') {
    transform = numeric
  } else if (mode === 'date') {
    transform = value => {
      const ms = comparableDate(value)
      return ms == null ? (p.keepInvalid ? value : null) : new Date(ms).toISOString().slice(0, 10)
    }
  } else {
    const converts = {
      trim: value => String(value).trim(),
      spaces: value => String(value).trim().replace(/\s+/g, ' '),
      lower: value => String(value).trim().toLocaleLowerCase(),
      upper: value => String(value).trim().toLocaleUpperCase(),
      punctuation: value => String(value).replace(/\p{P}/gu, ''),
      phone: value => String(value).replace(/\D/g, ''),
      text: value => String(value)
    }
    transform = own(converts, p.transform || 'trim') ? converts[p.transform || 'trim'] : null
    if (!transform) throw new Error('Select a text transformation.')
  }
  const values = table.rows.map(row => empty(row[column]) ? null : transform(row[column]))
  if (mode === 'number' || mode === 'date') {
    const missing = values.filter((value, index) => value == null && !empty(table.rows[index][column])).length
    if (missing) ctx.warn(`Could not convert ${missing} values in "${table.headers[column]}".`)
  }
  return emitTable(ctx, p, replaceField(table, name, values), 'Cleaned report')
}

function runSplitText(ctx, p) {
  const table = inputTable(ctx, p)
  const column = headerIndex(table.headers, p.column)
  const requested = list(p.names)
  const delimiter = p.delimiter ?? ','
  if (!delimiter) throw new Error('Enter a delimiter to split on.')
  const max = Math.min(Math.max(Number(p.limit) || 10, 1), 100)
  if (requested.length > max) throw new Error(`Enter up to ${max} output headers or increase the output column limit.`)
  const segments = table.rows.map(row => empty(row[column]) ? [] : String(row[column]).split(delimiter))
  const width = requested.length || Math.min(max, segments.reduce((largest, parts) => Math.max(largest, parts.length), 1))
  const used = new Set(table.headers.map(normalize))
  const headers = [...table.headers, ...Array.from({ length: width }, (_, index) => uniqueName(used, requested[index] || `${table.headers[column]} ${index + 1}`))]
  const rows = table.rows.map((row, index) => {
    const parts = segments[index]
    return [...row, ...Array.from({ length: width }, (_, at) => {
      if (at === width - 1 && parts.length > width) return parts.slice(at).join(delimiter).trim()
      return parts[at]?.trim() ?? null
    })]
  })
  return emitTable(ctx, p, { headers, rows }, 'Split text')
}

function runFillEmpty(ctx, p) {
  const table = inputTable(ctx, p)
  const column = headerIndex(table.headers, p.column)
  const positions = indices(table, p.groups)
  const values = table.rows.map(row => row[column])
  if (p.strategy === 'value') {
    const constant = p.value === '' ? null : p.value
    const value = p.valueType === 'number' ? numeric(constant) : constant
    if (p.valueType === 'number' && constant != null && value == null) throw new Error('Enter a valid numeric replacement.')
    return emitTable(ctx, p, replaceField(table, p.result || table.headers[column], values.map(item => empty(item) ? value : item)), 'Filled report')
  }
  for (const { entries } of partitions(table, positions).values()) {
    if (p.strategy === 'up') entries.reverse()
    let prior = null
    for (const entry of entries) {
      if (empty(values[entry.index])) values[entry.index] = prior
      else prior = values[entry.index]
    }
  }
  return emitTable(ctx, p, replaceField(table, p.result || table.headers[column], values), 'Filled report')
}

function runFieldVariable(ctx, p) {
  const table = inputTable(ctx, p)
  const column = headerIndex(table.headers, p.column)
  if (!p.storeAs) throw new Error('Enter a variable name.')
  let values = table.rows.map(row => row[column]).filter(value => !empty(value))
  if (p.mode === 'unique') {
    const seen = new Set()
    values = values.filter(value => {
      const key = keyOf([value])
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }
  const value = p.mode === 'first' ? values[0] ?? null : p.mode === 'last' ? values.at(-1) ?? null : values
  Object.defineProperty(ctx.vars, p.storeAs, { value, writable: true, configurable: true, enumerable: true })
  ctx.record(values.length)
}

const action = (id, label, category, description, fields, run) => ({ id, label, category, description, fields, run })
const full = (id, label, category, description, fields, output, run) => action(id, label, category, description,
  [...source, ...fields, ...outputFields(output)], run)
const groupsField = field('groups', 'Group by columns', '', headersHelp)
const columnField = field('column', 'Input column', '', headersHelp)
const resultField = (name = '') => field('result', 'Result column name', name)
const conditionField = (name = 'Row condition', defaultValue = '') => area('condition', name, defaultValue,
  'Use [Column], AND, OR, NOT, parentheses, {{workflowVariable}}, ISBLANK, and comparisons.')
const rankFields = [
  field('metrics', 'Metrics and directions', 'Score desc', 'For example: Appointment Rate desc, Opportunities desc.'),
  groupsField,
  options('ties', 'Tie handling', [['competition', 'Competition (1, 1, 3)'], ['dense', 'Dense (1, 1, 2)'], ['ordinal', 'Unique by original order']]),
  field('sampleColumn', 'Sample size column', '', 'Leave empty to include all sample sizes.'),
  whole('minimum', 'Minimum sample size', 0),
  conditionField('Optional eligibility condition'),
  resultField('Rank')
]
const aggregateFields = [
  groupsField,
  area('measures', 'Summary calculations', '*:count:Records', 'Enter Column:operation:Label. Available: sum, avg, min, max, median, count, distinct, stdev, first, last, share, weighted, ratio. For weighted or ratio, add :WeightColumn or :Denominator.'),
  toggle('total', 'Include grand totals')
]
const cleanField = [columnField, resultField()]
const groupReportFields = [
  field('groups', 'Split by columns', 'Supervisor', headersHelp),
  field('prefix', 'Report name prefix'),
  whole('maxGroups', 'Maximum number of groups', 100, 'Between 1 and 250. Review the limit before splitting a large list.'),
  toggle('preserveStyles', 'Copy source header and cell styles when splitting a worksheet', true),
  field('storeAs', 'Save generated names to a variable')
]
const rollingFields = [columnField, groupsField, field('orderBy', 'Sort within each group', '', 'For example: Week asc. Blank uses source row order.'), resultField()]

const rowsField = (key, label, itemLabel, rowFields, value = [], ordered = false) =>
  ({ ...field(key, label, value), type: 'workflowRows', itemLabel, rowFields, ordered });
const sortRules = (key, label, direction = 'asc') => rowsField(key, label, 'sort column', [
  field('column', 'Column', '', headersHelp), options('direction', 'Order', [['asc', 'Ascending'], ['desc', 'Descending']], direction),
], [{ column: key === 'metrics' ? 'Score' : '', direction }], true);
const summaryRules = rowsField('measures', 'Summary calculations', 'calculation', [
  field('column', 'Column', '*', 'Use * with Count to count records.'),
  options('operation', 'Calculation', [...aggregates], 'count'),
  field('label', 'Output header'),
  { ...field('secondary', 'Weight or denominator column'), when: { operation: ['weighted', 'ratio'] } },
], [{ column: '*', operation: 'count', label: 'Records' }], true);
const filterRules = rowsField('filters', 'Filter conditions', 'condition', [
  field('column', 'Column', '', headersHelp),
  options('operator', 'Comparison', [['=', 'Equals'], ['!=', 'Does not equal'], ['>', 'Greater than'], ['>=', 'At least'],
    ['<', 'Less than'], ['<=', 'At most'], ['contains', 'Contains text'], ['blank', 'Is blank'], ['present', 'Is populated']]),
  { ...field('value', 'Value'), when: { key: 'operator', values: ['=', '!=', '>', '>=', '<', '<=', 'contains'] } },
]);

function filterRecords(ctx, p) {
  const table = inputTable(ctx, p);
  const rules = (p.filters || []).map(rule => {
    const column = headerIndex(table.headers, rule.column);
    if (rule.operator === 'blank') return row => empty(row[column]) || (typeof row[column] === 'string' && !row[column].trim());
    if (rule.operator === 'present') return row => !empty(row[column]) && Boolean(String(row[column]).trim());
    if (rule.operator === 'contains') return row => !empty(row[column]) && normalize(row[column]).includes(normalize(rule.value));
    const operation = binary.get(rule.operator);
    if (!operation) throw new Error('Choose a supported filter comparison.');
    const [, test] = operation;
    return row => test(() => row[column], () => rule.value);
  });
  const evaluate = rules.length ? (p.filterMode === 'any' ? row => rules.some(rule => rule(row)) : row => rules.every(rule => rule(row))) :
    p.condition ? compileExpression(p.condition, table.headers, ctx.vars) : () => true;
  const rows = table.rows.filter(row => Boolean(evaluate(row)) !== Boolean(p.invert));
  return emitTable(ctx, p, { headers: table.headers, rows, formats: table.formats }, 'Filtered report');
}

function stackTables(ctx, p, byHeader) {
  const inputs = p.inputs || [];
  if (!Array.isArray(inputs)) throw new Error('Add each source using the workbook and worksheet fields.');
  const specs = inputs.filter(input => input.book || input.sheet || input.sourceData);
  const tables = [inputTable(ctx, p), ...specs.map(input => inputTable(ctx, { ...input, book: input.book || p.book }))];
  const headers = [];
  const seen = new Map();
  const rows = [];
  const formats = [];
  for (const table of tables) {
    const unique = new Set();
    const positions = table.headers.map((header, column) => {
      const name = byHeader ? uniqueName(unique, header) : header;
      const key = byHeader ? normalize(name) : column;
      if (!seen.has(key)) {
        seen.set(key, headers.length);
        headers.push(name);
        formats.push(table.formats?.[column] ?? null);
      }
      return seen.get(key);
    });
    for (const row of table.rows) {
      const next = [];
      positions.forEach((position, column) => { next[position] = row[column] ?? null; });
      rows.push(next);
    }
    if (rows.length > MAX_JOIN_ROWS || headers.length > MAX_COLUMNS) throw new Error('The combined data exceeds worksheet limits.');
  }
  for (const row of rows) for (let column = 0; column < headers.length; column++) row[column] ??= null;
  return emitTable(ctx, p, { headers, rows, formats }, byHeader ? 'Combined worksheets' : 'Stacked data');
}

function findRecords(ctx, p, includeMatches) {
  const left = inputTable(ctx, p);
  const right = inputTable(ctx, { book: p.rightBook || p.book, sheet: p.rightSheet, headerRow: p.rightHeaderRow, sourceData: p.rightData });
  const pass = buildPass(left, right, p.leftKeys, p.rightKeys || p.leftKeys, p.match, p);
  const rows = left.rows.filter(row => {
    const result = pass.match(row);
    return Boolean(result.length) === includeMatches;
  });
  return emitTable(ctx, p, { headers: left.headers, rows, formats: left.formats }, includeMatches ? 'Matching records' : 'Missing records');
}

function renameHeaders(ctx, p) {
  const table = inputTable(ctx, p);
  const next = [...table.headers];
  for (const mapping of p.renames || []) {
    if (!String(mapping.name ?? '').trim()) throw new Error('Enter a new name for each selected header.');
    next[headerIndex(table.headers, mapping.column)] = String(mapping.name).trim();
  }
  if (new Set(next.map(normalize)).size !== next.length) throw new Error('The renamed headers must be unique.');
  if (p.inPlace && !p.sourceData && (!p.destinationMode || p.destinationMode === 'legacy')) {
    const sheet = ctx.sheet(p.book, p.sheet);
    const changes = next.flatMap((name, index) => name === table.headers[index] ? [] : [[sheet.getCell(table.first, index + 1), name]]);
    if (changes.some(([cell]) => cell.isMerged)) throw new Error('Unmerge the selected headers before renaming.');
    if (sheet.tables.some(item => {
      const area = parseRange(sheet, item.ref);
      return area.top === table.first && changes.some(([cell]) => cell.col >= area.left && cell.col <= area.right);
    })) throw new Error('Turn off in-place renaming to write the renamed range outside the existing Excel table.');
    for (const [cell, name] of changes) cell.value = name;
    ctx.record(changes.length);
    return;
  }
  return emitTable(ctx, p, { ...table, headers: next }, 'Renamed headers');
}

const additionalTables = rowsField('inputs', 'Additional sources', 'source', [
  field('book', 'Workbook alias', '', 'Leave blank to use the same workbook.'),
  field('sheet', 'Worksheet'), whole('headerRow', 'Header row', 1), field('sourceData', 'Or use a named dataset'),
], [], true);
const comparisonFields = [...rightSource.map(field => field.key === 'rightBook' ? { ...field, default: '' } : field),
  keyFields[0], { ...keyFields[1], default: '' },
  options('match', 'Match using', [['case', 'Ignore case and outer spaces'], ['exact', 'Exact value and data type'], ['name', 'Normalized name']])];
const summaryFields = [groupsField, summaryRules, toggle('total', 'Include grand totals'), conditionField('Optional filter condition')];

export const relationalActions = [
  full('stack-data', 'Stack Data', 'Transform', 'Stack any number of reports vertically, aligning columns by position.',
    [additionalTables], 'Stacked data', (ctx, p) => stackTables(ctx, p, false)),
  full('combine-worksheets', 'Combine Worksheets', 'Transform', 'Stack any number of worksheets or datasets and align columns by matching headers.',
    [additionalTables], 'Combined worksheets', (ctx, p) => stackTables(ctx, p, true)),
  full('rename-headers', 'Rename Headers', 'Transform', 'Rename several headers together, in the source sheet or in a separate output.',
    [rowsField('renames', 'Headers to rename', 'header', [field('column', 'Existing header', '', headersHelp), field('name', 'New header')]),
      toggle('inPlace', 'Rename headers in the source worksheet', true)], 'Renamed headers', renameHeaders),
  full('find-missing-records', 'Find Missing Records', 'Matching', 'Return source records with no matching key in the comparison report.',
    comparisonFields, 'Missing records', (ctx, p) => findRecords(ctx, p, false)),
  full('find-matching-records', 'Find Matching Records', 'Matching', 'Return source records whose keys also appear in the comparison report.',
    comparisonFields, 'Matching records', (ctx, p) => findRecords(ctx, p, true)),
  full('calculate-group-totals', 'Calculate Group Totals', 'Analytics', 'Calculate sums, averages, counts, minimums, or maximums for each group.',
    summaryFields, 'Group totals', runSummary),
  full('calculate-weighted-rates', 'Calculate Weighted Rates', 'Analytics', 'Group records and divide the summed numerator by the summed denominator.',
    [groupsField, field('numerator', 'Numerator column', 'Appointments'), field('denominator', 'Denominator column', 'Opportunities'),
      resultField('Weighted Rate'), toggle('total', 'Include a grand total'), conditionField('Optional filter condition')],
    'Weighted rates', (ctx, p) => runSummary(ctx, { ...p, measures: [{ column: p.numerator, operation: 'ratio', secondary: p.denominator, label: p.result }] })),
  full('create-summary-report', 'Create Summary Report', 'Reports', 'Build a formatted summary of selected metrics, optionally grouped by a field.',
    summaryFields, 'Summary report', (ctx, p) => runSummary(ctx, { ...p, formatSummary: true })),
  full('join', 'Join and match tables', 'Matching', 'Match or combine records across sheets, workbooks, and intermediate datasets.',
    [...rightSource, options('joinType', 'Join type', [['left', 'Left join'], ['right', 'Right join'], ['inner', 'Inner join'],
      ['full', 'Full outer join'], ['anti', 'Left anti join'], ['cross', 'Cross join'], ['append', 'Append by matching headers']]), ...keyFields],
    'Joint report', runJoin),
  full('append-tables', 'Append tables by header', 'Matching', 'Stack the rows of two tables and align columns by name.',
    rightSource, 'Appended records', (ctx, p) => runJoin(ctx, p, 'append')),
  full('filter-rows', 'Filter & Extract Data', 'Transform', 'Copy records meeting selected conditions into a worksheet, range, or dataset.',
    [filterRules, options('filterMode', 'Rows must match', [['all', 'All filter conditions'], ['any', 'Any filter condition']]),
      conditionField('Advanced filter expression (optional)', 'NOT ISBLANK([Employee ID])'), toggle('invert', 'Keep rows that do not match')],
    'Filtered report', filterRecords),
  full('calculate-field', 'Calculate a table column', 'Formulas', 'Use field names in a safe spreadsheet expression and write static results without turning blanks into zero.',
    [field('name', 'Result column name', 'Result'), area('expression', 'Row expression', 'IF([Opportunities] > 0, [Appointments] / [Opportunities], NULL)',
      'Use column names in brackets or aliases such as [Employee|Agent]. Bind variables with {{name}}.')], 'Calculated report', runCalculate),
  full('select-table-columns', 'Rearrange Columns', 'Transform', 'Select, rearrange, and rename headers, with aliases for source schema changes.',
    [rowsField('columns', 'Output columns', 'column', [field('source', 'Source column', '', headersHelp), field('name', 'Optional output name')], [], true)],
    'Mapped columns', (ctx, p) => emitTable(ctx, p, projectTable(inputTable(ctx, p), p.columns), 'Mapped columns')),
  full('sort-table', 'Sort Data to a Destination', 'Transform', 'Apply a stable sort using one or multiple fields. Missing values sort last.',
    [sortRules('columns', 'Sort columns and directions')], 'Sorted records', (ctx, p) => {
      const table = inputTable(ctx, p)
      const rows = [...table.rows].sort(byColumns(sortColumns(table, p.columns)))
      return emitTable(ctx, p, { headers: table.headers, rows }, 'Sorted records')
    }),
  full('dedupe-table', 'Deduplicate table records', 'Transform', 'Choose which duplicate records to keep using a single field or a composite key.',
    [field('keys', 'Key columns', '', `Leave blank to compare the full record. ${headersHelp}`),
      options('keep', 'Record handling', [['first', 'Keep first'], ['last', 'Keep last'], ['discard', 'Keep only unique keys'], ['duplicates', 'Keep only duplicate keys']]),
      toggle('caseInsensitive', 'Match text ignoring letter case'), toggle('ignoreBlank', 'Treat all-blank keys as separate records', true)],
    'Unique records', runDedupe),
  full('normalize-names', 'Standardize employee names', 'Transform', 'Convert Last, First to First Last, normalize spacing and case, and strip punctuation for comparing names.',
    cleanField, 'Standardized names', (ctx, p) => runNormalize(ctx, p, 'name')),
  full('clean-table-text', 'Clean text in a table field', 'Transform', 'Trim whitespace, normalize letter case, or remove punctuation from one column.',
    [...cleanField, options('transform', 'Conversion', [['trim', 'Trim outer spaces'], ['spaces', 'Collapse repeated spaces'], ['lower', 'Lowercase / email'], ['upper', 'Uppercase'], ['punctuation', 'Remove punctuation'], ['phone', 'Phone digits only'], ['text', 'Convert to text']])],
    'Cleaned text', (ctx, p) => runNormalize(ctx, p, 'text')),
  full('convert-numeric-field', 'Convert a table field to numbers', 'Transform', 'Convert numeric text and percentages while retaining missing input as an empty value.',
    cleanField, 'Numeric values', (ctx, p) => runNormalize(ctx, p, 'number')),
  full('standardize-date-field', 'Standardize a date field', 'Transform', 'Convert Excel dates and ISO date text to consistent YYYY-MM-DD text.',
    [...cleanField, toggle('keepInvalid', 'Retain original unrecognized values', true)], 'Standardized dates', (ctx, p) => runNormalize(ctx, p, 'date')),
  full('split-text-field', 'Split Column', 'Transform', 'Break a text field into named columns and retain any extra text in the final output column.',
    [columnField, field('delimiter', 'Delimiter', ','), field('names', 'Output column names', '', 'Comma-separated names. Blank names are generated from the input column.'),
      whole('limit', 'Maximum generated columns', 10)], 'Split text', runSplitText),
  full('combine-table-fields', 'Combine Columns', 'Transform', 'Build a new text field by joining selected values with a delimiter.',
    [field('columns', 'Source fields', '', headersHelp), field('delimiter', 'Text separator', ' '), resultField('Combined'), toggle('skipBlank', 'Skip empty values', true)],
    'Combined fields', (ctx, p) => {
      const table = inputTable(ctx, p)
      const columns = indices(table, p.columns)
      if (!columns.length) throw new Error('Choose one or more source columns.')
      const values = table.rows.map(row => {
        const selected = columns.map(column => row[column])
        return (p.skipBlank === false ? selected : selected.filter(value => !empty(value))).join(p.delimiter ?? ' ')
      })
      return emitTable(ctx, p, replaceField(table, p.result || 'Combined', values), 'Combined fields')
    }),
  full('fill-missing-field', 'Fill missing table values', 'Transform', 'Fill blank entries from the previous or next populated record or a configured constant.',
    [...cleanField, options('strategy', 'Fill method', [['down', 'Previous value'], ['up', 'Next value'], ['value', 'Fixed value']]), groupsField,
      field('value', 'Fixed value'), options('valueType', 'Fixed value type', ['text', 'number'])], 'Filled report', runFillEmpty),
  full('rank', 'Rank Records', 'Analytics', 'Apply competition, dense, or ordinal rankings with multiple metrics and minimum sample rules.',
    [sortRules('metrics', 'Metrics and directions', 'desc'), ...rankFields.slice(1)], 'Ranked report', runRank),
  full('percentile-rank', 'Calculate percentile rank', 'Analytics', 'Calculate the percentile position of each qualifying row within its group.',
    rankFields.filter(item => item.key !== 'ties' && item.key !== 'result').concat(resultField('Percentile')), 'Percentiles',
    (ctx, p) => runRank(ctx, p, 'percentile')),
  full('extract-top', 'Top / Bottom Performers', 'Analytics', 'Choose descending order for top performers or ascending for bottom performers.',
    [sortRules('metrics', 'Metrics and directions', 'desc'), ...rankFields.slice(1), whole('limit', 'Records per group', 10),
      toggle('includeTies', 'Include ties at the cutoff', true)], 'Top records', (ctx, p) => runRank(ctx, p, 'top')),
  full('weighted-score', 'Calculate a weighted score', 'Analytics', 'Build a composite score using metric weights and scoring directions.',
    [area('metrics', 'Metric weights', 'Score:1:high', 'For example: Appointment Rate:0.6:high, Defects:0.4:low. Use metrics with compatible scales.'),
      resultField('Weighted Score'), options('missing', 'Missing metrics', [['exclude', 'Leave incomplete score blank'], ['available', 'Use only available metrics']]),
      toggle('normalize', 'Divide weighted sum by total weight', true), conditionField('Optional eligibility condition')],
    'Weighted scores', runWeighted),
  full('period-change', 'Calculate Percent Change', 'Analytics', 'Compare current and previous values while preserving missing and zero-denominator cases.',
    [field('current', 'Current result column'), field('previous', 'Previous result column'), resultField('Change'),
      options('mode', 'Change type', [['percent', 'Relative change'], ['difference', 'Absolute difference']])], 'Comparison', runPeriodChange),
  full('moving-average', 'Calculate a moving average', 'Analytics', 'Average recent numeric observations over a sliding row window within each group.',
    [...rollingFields, whole('window', 'Window size (rows)', 3)], 'Moving average', (ctx, p) => runRunning(ctx, p, 'moving')),
  full('cumulative-total', 'Calculate a cumulative total', 'Analytics', 'Track a running sum separately for each group.',
    rollingFields, 'Cumulative totals', (ctx, p) => runRunning(ctx, p, 'cumulative')),
  full('detect-outliers', 'Flag numeric outliers', 'Analytics', 'Flag values beyond a chosen number of sample standard deviations in each group.',
    [columnField, groupsField, resultField('Outlier'), whole('threshold', 'Standard deviations', 2)], 'Outliers', (ctx, p) => runRunning(ctx, p, 'outlier')),
  full('summarize', 'Group & Summarize', 'Analytics', 'Calculate totals, weighted ratios, and summary measures grouped by one or more fields.',
    summaryFields, 'Summary', runSummary),
  full('pivot', 'Create a pivot-style summary', 'Analytics', 'Create a regular Excel sheet with grouped rows, categories as columns, and one or more summaries.',
    [field('pivotColumn', 'Categories across columns'), ...aggregateFields], 'Pivot summary', (ctx, p) => runSummary(ctx, p, 'pivot')),
  full('unpivot-table', 'Unpivot Data', 'Transform', 'Turn selected field headings into records for a long table.',
    [field('keepColumns', 'Identity columns to keep', '', headersHelp), field('columns', 'Columns to unpivot', '', 'Leave blank to unpivot every other field.'),
      field('attribute', 'New attribute column', 'Metric'), field('value', 'New value column', 'Value'), toggle('includeBlank', 'Keep empty entries')],
    'Unpivoted data', runUnpivot),
  full('audit-table', 'Audit data quality', 'Validation', 'List missing required fields, nonnumeric entries, invalid dates, and duplicate keys.',
    [field('required', 'Required columns'), field('numericColumns', 'Columns requiring numbers'),
      field('dateColumns', 'Columns requiring dates'), field('uniqueKeys', 'Fields making up a unique key')], 'Quality audit', runAudit),
  action('group-sheets', 'Split records into group sheets', 'Output', 'Create a separate worksheet for each group within the output workbook.',
    [...source, ...groupReportFields, field('outputBook', 'Output workbook', '', 'Blank uses the source workbook.'), toggle('replace', 'Replace group sheets with matching names')],
    runGroupReports),
  action('group-workbooks', 'Create one workbook per group', 'Output', 'Split by employee, supervisor, team, or any other field and optionally download each copy.',
    [...source, ...groupReportFields, field('aliasPrefix', 'Workbook alias prefix', 'group'), field('outputSheet', 'Sheet in each workbook', 'Report'),
      toggle('autoExport', 'Generate downloadable XLSX files', true)], (ctx, p) => runGroupReports(ctx, p, true)),
  action('store-field-values', 'Read a table field into a variable', 'Workflow Logic', 'Store table values for an upcoming loop, comparison, or output name.',
    [...source, columnField, options('mode', 'Store values', [['unique', 'Distinct values'], ['all', 'All nonempty values'], ['first', 'First value'], ['last', 'Last value']]),
      field('storeAs', 'Variable name', 'fieldValues')], runFieldVariable)
]

export { inputTable, emitTable, writeSheet, sheetName, dataValue, numeric, comparableDate, employeeName,
  buildPass, indexOfKey, keyOf, field, whole, options, area, toggle, source, rightSource, outputFields }
