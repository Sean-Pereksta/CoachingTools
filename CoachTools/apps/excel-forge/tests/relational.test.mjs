import test from 'node:test'
import assert from 'node:assert/strict'
import { Workbook } from '../src/xlsx.mjs'
import { compileExpression, headerIndex, readTable, relationalActions } from '../src/relational.mjs'

function testContext() {
  const books = new Map()
  const warnings = []
  const files = []
  const ctx = {
    vars: Object.create(null),
    data: Object.create(null),
    newBook(alias) {
      if (books.has(alias)) throw new Error(`Duplicate alias ${alias}`)
      const book = new Workbook()
      books.set(alias, book)
      return book
    },
    book: alias => books.get(alias),
    sheet: (alias, sheet) => sheet ? books.get(alias).getWorksheet(sheet) : books.get(alias).worksheets[0],
    record() {},
    warn: message => warnings.push(message),
    emitWorkbook: (alias, name) => files.push({ alias, name }),
    prompt() { throw new Error('Unexpected review') }
  }
  const add = (alias, name, rows) => {
    const sheet = ctx.newBook(alias).addWorksheet(name)
    rows.forEach(row => sheet.addRow(row))
    return sheet
  }
  const run = (id, p) => {
    const action = relationalActions.find(entry => entry.id === id)
    const defaults = Object.fromEntries(action.fields.map(field => [field.key, field.default]))
    return action.run(ctx, { ...defaults, ...p })
  }
  return { ctx, add, run, warnings, files }
}

test('column detection, aliases, positions and ambiguity checks', () => {
  const { add } = testContext()
  const sheet = add('source', 'Quarterly', [
    ['Quarterly scorecard'],
    [],
    ['Rep Name', 'Team', 'Total'], ['Casey', 'North', 0], ['Dawn', 'West', null]
  ])
  const result = readTable(sheet, 0)
  assert.deepEqual(result.headers, ['Rep Name', 'Team', 'Total'])
  assert.equal(headerIndex(result.headers, 'Agent|rep name'), 0)
  assert.equal(headerIndex(result.headers, '#C'), 2)
  assert.deepEqual(result.rows, [['Casey', 'North', 0], ['Dawn', 'West', null]])
  assert.throws(() => headerIndex(['Name', 'Name'], 'Name'), /ambiguous/)
})

test('expression variables bind without reparsing and missing inputs remain missing', () => {
  const headers = ['Agent', 'Appointments', 'Opportunities', 'Department']
  const filter = compileExpression('[Opportunities] >= {{minimum}} AND NOT ISBLANK([Appointments])', headers, { minimum: 20 })
  const rate = compileExpression('IF([Department] = "Retail", [Appointments] / [Opportunities], NULL)', headers)
  const name = compileExpression('[Agent] = {{name}}', headers, { name: 'x OR TRUE' })
  assert.equal(filter(['Alex', 0, 25, 'Retail']), true)
  assert.equal(filter(['Alex', null, 25, 'Retail']), false)
  assert.equal(filter(['Alex', 0, null, 'Retail']), false)
  assert.equal(rate(['Alex', null, 25, 'Retail']), null)
  assert.equal(rate(['Alex', 0, 25, 'retail']), 0)
  assert.equal(rate(['Alex', 12, 0, 'Retail']), null)
  assert.equal(name(['x OR TRUE']), true)
  assert.equal(name(['x']), false)
  assert.throws(() => compileExpression('constructor("danger")', headers), /Unsupported/)
})

test('joins reordered columns with fallbacks, review, zero and unmatched records', async () => {
  const { ctx, add, run } = testContext()
  add('roster', 'Org 12-08', [
    ['Employee ID', 'Employee Name', 'Team'],
    ['A01', 'Ana Jackson', 'Retail'], ['A02', 'Sam Lee', 'Referral'], ['A03', 'Liam Neal', 'Retail'],
    ['A04', 'Jules Glenn', 'Retail']
  ])
  add('performance', 'Raw appointment counts', [
    ['Appts', 'Rep Name', 'Agent ID'],
    [6, 'Jules Glenn', 'A04'], [10, 'Sam Lee', 'wrong'], [0, 'Ana Jackson', 'A01'],
    [18, 'Glenn, Jules', 'A04']
  ])
  ctx.prompt = payload => {
    assert.equal(payload.kind, 'form')
    assert.match(payload.description, /A04/)
    return { choice: '3' }
  }
  const matched = await run('join', {
    book: 'roster', rightBook: 'performance', leftKeys: 'Employee ID', rightKeys: 'Employee ID|Agent ID',
    columns: 'Appointments|Appts=>Appointments', fallbacks: 'name: Employee Name => Rep Name',
    match: 'case', duplicates: 'review', outputData: 'joined', auditSheet: 'Match Audit'
  })
  assert.deepEqual(matched.headers, ['Employee ID', 'Employee Name', 'Team', 'Appointments'])
  assert.deepEqual(ctx.data.joined.rows.map(row => row[3]), [0, 10, null, 18])
  const audit = readTable(ctx.sheet('roster', 'Match Audit'))
  assert.deepEqual(audit.rows.map(row => row[2]), ['Unmatched', 'Ambiguous, resolved'])
  assert.equal(ctx.book('roster').worksheets.length, 2)
})

test('fuzzy and nearest joins select best comparison values up to tolerance', async () => {
  const { add, run } = testContext()
  add('source', 'Names', [['Name'], ['Michele Brown'], ['Rita McGeorge'], ['Debra Sharp']])
  add('comparison', 'Other', [['Name', 'Employee ID'], ['Michelle Brown', '001'], ['Rita McGeorges', '002']])
  const fuzzy = await run('join', {
    leftKeys: 'Name', rightKeys: 'Name', match: 'fuzzy', threshold: 85, outputData: 'fuzzy'
  })
  assert.deepEqual(fuzzy.rows.map(row => row[1]), ['001', '002', null])

  add('days1', 'Days', [['Date'], ['2026-12-06'], ['2026-12-09']])
  add('days2', 'Days', [['Date', 'Count'], ['2026-12-05', 2], ['2026-12-07', 0]])
  const dates = await run('join', {
    book: 'days1', rightBook: 'days2', leftKeys: 'Date', rightKeys: 'Date', match: 'date', tolerance: 1, duplicates: 'all',
    joinType: 'left', outputData: 'dates'
  })
  assert.deepEqual(dates.rows, [['2026-12-06', 2], ['2026-12-06', 0], ['2026-12-09', null]])
})

test('full joins represent right-only records and append aligns headers', async () => {
  const { add, run } = testContext()
  add('source', 'Left', [['Employee ID', 'Current'], ['A', 4], ['B', 6]])
  add('comparison', 'Right', [['Previous', 'Employee ID'], [2, 'A'], [7, 'C']])
  const full = await run('join', { joinType: 'full', outputData: 'joined' })
  assert.deepEqual(full.rows, [['A', 4, 2], ['B', 6, null], ['C', null, 7]])
  const appended = await run('append-tables', { outputData: 'appended' })
  assert.deepEqual(appended.headers, ['Employee ID', 'Current', 'Previous'])
  assert.deepEqual(appended.rows, [['A', 4, null], ['B', 6, null], ['A', null, 2], ['C', null, 7]])
})

test('group rankings respect ties and eligibility while weighted rates retain source counts', () => {
  const { add, run } = testContext()
  add('source', 'Report', [
    ['Employee', 'Team', 'Rate', 'Appointments', 'Opportunities'], ['A', 'North', 0.9, 90, 100],
    ['B', 'North', 0.9, 18, 20], ['C', 'North', 0.5, 20, 40],
    ['D', 'North', 1, 4, 4], ['E', 'South', 0, 0, 20], ['F', 'South', null, null, 10]
  ])
  const ranked = run('rank', { metrics: 'Rate desc', groups: 'Team', sampleColumn: 'Opportunities', minimum: 20, outputData: 'ranked' })
  assert.deepEqual(ranked.rows.map(row => row.at(-1)), [1, 1, 3, null, 1, null])
  const dense = run('rank', { metrics: 'Rate desc', groups: 'Team', ties: 'dense', sampleColumn: 'Opportunities', minimum: 20, outputData: 'dense' })
  assert.deepEqual(dense.rows.map(row => row.at(-1)), [1, 1, 2, null, 1, null])
  const summary = run('summarize', { groups: 'Team', measures: 'Appointments:ratio:Team Rate:Opportunities, *:count:Reps', outputData: 'summary' })
  assert.deepEqual(summary.rows, [['North', 132 / 164, 4], ['South', 0, 2]])
})

test('pivot and split outputs preserve group identity and do not overwrite source sheets', async () => {
  const { ctx, add, run, files } = testContext()
  add('source', 'Data', [['Supervisor', 'Channel', 'Volume'], ['C/a', 'Retail', 10], ['C:a', 'Referral', 20], ['C/a', 'Referral', 0]])
  const pivot = run('pivot', { groups: 'Supervisor', pivotColumn: 'Channel', measures: 'Volume:sum', outputData: 'pivot' })
  assert.deepEqual(pivot.rows, [['C/a', 10, 0], ['C:a', null, 20]])
  await run('group-workbooks', { groups: 'Supervisor', outputSheet: 'Scorecard', storeAs: 'grouped' })
  assert.deepEqual(ctx.vars.grouped, ['group-1', 'group-2'])
  assert.deepEqual(files.map(file => file.name), ['C_a.xlsx', 'C_a (2).xlsx'])
  assert.equal(ctx.book('source').worksheets.length, 1)
  assert.equal(ctx.sheet('group-1', 'Scorecard').rowCount, 3)
})
