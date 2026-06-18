import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { summarize } from './summary.mjs'

test('combines a CSV stdin stream with a JSON expense file', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const example = fileURLToPath(new URL('./example.json', import.meta.url))
  const result = spawnSync(process.execPath, [cli, '--input-format', 'auto', '--stdin-format', 'csv', example, '-'],
    { input: 'category,amount\nFood,1.00\n', encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).total, '6.25')
  const missing = spawnSync(process.execPath, [cli, '--stdin-format', 'csv', example], { encoding: 'utf8' })
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /requires standard input/)
})

test('detects mixed expense input formats by case-insensitive extension', t => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const dir = mkdtempSync(join(tmpdir(), 'expenses-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const csv = join(dir, 'bank.CSV')
  const jsonl = join(dir, 'cash.ndjson')
  const json = join(dir, 'card.json')
  writeFileSync(csv, 'category,amount\nFood,1.00\n')
  writeFileSync(jsonl, '{"category":"Food","amount":"2.00"}\n')
  writeFileSync(json, '[{"category":"Transit","amount":"3.00"}]')
  const result = spawnSync(process.execPath, [cli, '--input-format', 'auto', csv, jsonl, json], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).total, '6.00')
  const unknown = spawnSync(process.execPath, [cli, '--input-format', 'auto', join(dir, 'bank.txt')], { encoding: 'utf8' })
  assert.match(unknown.stderr, /Cannot detect input format/)
})

test('accepts blank optional CSV values while enforcing required dates and uniform currencies', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const run = (input, ...options) => spawnSync(process.execPath, [cli, '--input-format', 'csv', ...options, '-'],
    { input, encoding: 'utf8' })
  const data = 'category,amount,currency,date\nFood,1.00,,\nTransit,2.00,,\n'
  const result = run(data)
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), summarize([
    { category: 'Food', amount: '1.00' }, { category: 'Transit', amount: '2.00' }
  ]))
  assert.match(run(data, '--daily').stderr, /line 2: Expense 1: expected a valid date/)
  assert.match(run(data.replace('Transit,2.00,,', 'Transit,2.00,MAD,')).stderr, /currencies must match/)
})

test('reports CSV record start lines across quoted newlines and blank rows', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const data = 'category,amount\r\n"Food\r\nand drinks",1.00\r\n\r\nTransit,wrong\r\n'
  const result = spawnSync(process.execPath, [cli, '--input-format', 'csv', '-'], { input: data, encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Standard input, line 5: Expense 2/)
  const width = spawnSync(process.execPath, [cli, '--input-format', 'csv', '-'], {
    input: data.replace('Transit,wrong', 'Transit,1.00,extra'), encoding: 'utf8'
  })
  assert.equal(width.status, 1)
  assert.match(width.stderr, /CSV record 2 \(line 5\)/)
})

test('uses the physical line for invalid JSON Lines records after blank lines', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [cli, '--input-format', 'jsonl', '-'], {
    input: '\r\n{"category":"Food","amount":"1.00"}\r\n  \r\n{"category":"Transit","amount":4}\r\n',
    encoding: 'utf8'
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Standard input, line 4: Expense 2/)
})

test('locates an invalid record in the second input file', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const example = fileURLToPath(new URL('./example.json', import.meta.url))
  const result = spawnSync(process.execPath, [cli, example, '-'],
    { input: JSON.stringify([{ category: 'Food', amount: 'wrong' }]), encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Standard input, record 1: Expense [2-9]/)
  assert.equal(result.stdout, '')
})

test('emits one compact JSON record for a complete report in JSON Lines mode', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const rows = [{ category: 'Food', amount: '3.00' }, { category: 'Transit', amount: '-1.00' }]
  const result = spawnSync(process.execPath, [cli, '--output-format', 'jsonl', '-'],
    { input: JSON.stringify(rows), encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(result.stdout.trimEnd().split(/\r?\n/).map(line => JSON.parse(line)), [summarize(rows)])
})

test('prints help without opening input files', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  for (const flag of ['--help', '-h']) {
    const result = spawnSync(process.execPath, [cli, flag, 'missing.json'], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /Usage:/)
    assert.match(result.stdout, /--category-median/)
  }
})

test('exports quarters across calendar year boundaries', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const input = JSON.stringify([
    { category: 'Food', amount: '2.00', date: '2026-04-01' },
    { category: 'Food', amount: '-0.25', date: '2026-03-31' },
    { category: 'Food', amount: '1.00', date: '2025-12-31' }
  ])
  const result = spawnSync(process.execPath, [cli, '--quarterly', '--daily', '--output-format', 'csv', '-'], { input, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(result.stdout.split('\r\n').filter(line => line.startsWith('quarter,')), [
    'quarter,2025-Q4,1.00,,',
    'quarter,2026-Q1,-0.25,,',
    'quarter,2026-Q2,2.00,,'
  ])
  assert.match(result.stdout, /day,2026-03-31,-0\.25,,/)
})

test('reconciles omitted gross spending and refunds in JSON and CSV', () => {
  const rows = [
    { category: 'Food', amount: '8.00' },
    { category: 'Transit', amount: '2.00' },
    { category: 'Transit', amount: '-3.00' }
  ]
  const report = summarize(rows, { 'category-breakdown': true, top: '1' })
  assert.deepEqual(report.omittedCategories, { count: 1, total: '-1.00', charges: '2.00', refunds: '3.00' })
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [cli, '--category-breakdown', '--top', '1', '--output-format', 'csv', '-'],
    { input: JSON.stringify(rows), encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.ok(result.stdout.includes('omitted-charges,Charges,2.00,,'))
  assert.ok(result.stdout.includes('omitted-refunds,Refunds,3.00,,'))
})

test('accounts for omitted transactions when category counts are requested', () => {
  const rows = [
    { category: 'Food', amount: '8.00' },
    { category: 'Transit', amount: '2.00' },
    { category: 'Transit', amount: '-0.50' }
  ]
  const report = summarize(rows, { 'category-counts': true, top: '1' })
  assert.deepEqual(report.omittedCategories, { count: 1, total: '1.50', transactions: 2 })
  assert.equal(summarize(rows, { 'category-counts': true, top: '2' }).omittedCategories.transactions, 0)
})

test('ranks gross charges separately from net expense totals', () => {
  const rows = [
    { category: 'Food', amount: '12.00' },
    { category: 'Food', amount: '-11.00' },
    { category: 'Transit', amount: '2.00' }
  ]
  const report = summarize(rows, { 'sort-categories': 'charges', top: '1' })
  assert.deepEqual(report.categories, [{ category: 'Food', total: '1.00' }])
  assert.equal(report.omittedCategories.total, '2.00')
})

test('ranks by exact unrounded averages even when displayed amounts tie', () => {
  const rows = [
    { category: 'A', amount: '1.00' },
    { category: 'Z', amount: '1.00' },
    { category: 'Z', amount: '1.00' },
    { category: 'Z', amount: '1.01' }
  ]
  assert.deepEqual(summarize(rows, { 'sort-categories': 'average', 'category-average': true, top: '1' }).categories,
    [{ category: 'Z', total: '3.01', average: '1.00' }])
})

test('calculates category medians independently of the overall median', () => {
  const rows = [
    { category: 'Food', amount: '9.01' },
    { category: 'Food', amount: '0.00' },
    { category: 'Transit', amount: '2.00' }
  ]
  const report = summarize(rows, { median: true, 'category-median': true })
  assert.equal(report.median, '2.00')
  assert.deepEqual(report.categories.map(row => row.median), ['4.51', '2.00'])
})

test('reports filtered signed transaction ranges by category', () => {
  const rows = [
    { category: 'Food', amount: '2.00' },
    { category: 'Food', amount: '-1.00' },
    { category: 'Food', amount: '20.00' },
    { category: 'Transit', amount: '3.00' }
  ]
  assert.deepEqual(summarize(rows, { 'category-range': true, 'max-amount': '10.00' }).categories, [
    { category: 'Food', total: '1.00', min: '-1.00', max: '2.00' },
    { category: 'Transit', total: '3.00', min: '3.00', max: '3.00' }
  ])
})

test('shows gross charges and refund magnitudes for mixed and refund-only categories', () => {
  const rows = [
    { category: 'Food', amount: '4.00' },
    { category: 'Food', amount: '-1.00' },
    { category: 'Transit', amount: '-3.00' }
  ]
  assert.deepEqual(summarize(rows, { 'category-breakdown': true }).categories, [
    { category: 'Food', total: '3.00', charges: '4.00', refunds: '1.00' },
    { category: 'Transit', total: '-3.00', charges: '0.00', refunds: '3.00' }
  ])
})

test('reports a rounded average per displayed category', () => {
  const rows = [
    { category: 'Food', amount: '1.01' },
    { category: 'Food', amount: '0.00' },
    { category: 'Transit', amount: '99.00' }
  ]
  assert.deepEqual(summarize(rows, { 'category-average': true, category: ['Food'] }).categories,
    [{ category: 'Food', total: '1.01', average: '0.51' }])
})

test('ranks categories by count with names as the tiebreaker', () => {
  const rows = [
    { category: 'Transit', amount: '5.00' },
    { category: 'Bills', amount: '10.00' },
    { category: 'Food', amount: '1.00' },
    { category: 'Food', amount: '1.00' }
  ]
  const report = summarize(rows, { 'sort-categories': 'count', top: '2' })
  assert.deepEqual(report.categories, [{ category: 'Food', total: '2.00' }, { category: 'Bills', total: '10.00' }])
  assert.deepEqual(report.omittedCategories, { count: 1, total: '5.00' })
})

test('includes filtered transaction counts for categories shown in the report', () => {
  const rows = [
    { category: 'Food', amount: '4.00' },
    { category: 'Food', amount: '-1.00' },
    { category: 'Food', amount: '-9.00' },
    { category: 'Transit', amount: '2.00' }
  ]
  assert.deepEqual(summarize(rows, { 'category-counts': true, 'min-amount': '-1.00', top: '1' }).categories,
    [{ category: 'Food', total: '3.00', count: 2 }])
})

test('reports medians for odd, even and empty selections', () => {
  const rows = ['9007199254740992.02', '-1.01', '0.00', '-3.00'].map(amount => ({ category: 'Food', amount }))
  assert.equal(summarize(rows, { median: true }).median, '-0.51')
  assert.equal(summarize(rows, { median: true, 'max-amount': '0.00' }).median, '-1.01')
  assert.equal(summarize(rows, { median: true, category: ['Other'] }).median, null)
})

test('reports the signed amount range and handles empty results', () => {
  const rows = ['15.00', '2.00', '-0.01'].map(amount => ({ category: 'Food', amount }))
  assert.deepEqual(summarize(rows, { range: true }).range, { min: '-0.01', max: '15.00' })
  assert.deepEqual(summarize(rows, { range: true, 'min-amount': '10.00' }).range, { min: '15.00', max: '15.00' })
  assert.equal(summarize(rows, { range: true, category: ['Other'] }).range, null)
})

test('rounds average net spending to cents with ties away from zero', () => {
  const rows = ['-1.01', '0.00'].map(amount => ({ category: 'Food', amount }))
  assert.equal(summarize(rows, { average: true }).average, '-0.51')
  assert.equal(summarize(rows, { average: true, 'min-amount': '0.01' }).average, null)
  const large = ['9007199254740992.01', '9007199254740992.02'].map(amount => ({ category: 'Food', amount }))
  assert.equal(summarize(large, { average: true }).average, '9007199254740992.02')
})

test('counts charges, refunds and zero entries after applying filters', () => {
  const rows = ['4.00', '-2.00', '0.00', '-9.00'].map(amount => ({ category: 'Food', amount }))
  const report = summarize(rows, { counts: true, 'min-amount': '-2.00' })
  assert.deepEqual(report.counts, { total: 3, charges: 1, refunds: 1, zero: 1 })
  assert.equal(summarize(rows).counts, undefined)
})

test('filters signed amounts inclusively with exact cents', () => {
  const rows = ['-1.01', '-1.00', '0.00', '1.00', '1.01'].map(amount => ({ category: 'Food', amount }))
  assert.deepEqual(summarize(rows, {
    'min-amount': '-1.00', 'max-amount': '0.00', breakdown: true
  }).breakdown, { charges: '0.00', refunds: '1.00' })
  assert.throws(() => summarize(rows, { 'min-amount': '1' }), /two places/)
  assert.throws(() => summarize(rows, { 'min-amount': '1.00', 'max-amount': '0.00' }), /Minimum amount/)
})

test('applies category exclusions before computing totals and budgets', () => {
  const report = summarize([
    { category: 'Food', amount: '3.00' },
    { category: 'Transit', amount: '2.00' },
    { category: 'Bills', amount: '8.00' }
  ], { category: ['Food', 'Transit'], 'exclude-category': [' Transit '], budget: '4.00' })
  assert.deepEqual(report.categories, [{ category: 'Food', total: '3.00' }])
  assert.equal(report.budget.remaining, '1.00')
  assert.throws(() => summarize([], { 'exclude-category': [' '] }), /cannot be blank/)
})

test('groups daily totals after filtering and includes refunds', () => {
  const report = summarize([
    { category: 'Food', amount: '5.00', date: '2026-06-12' },
    { category: 'Food', amount: '-0.15', date: '2026-06-11' },
    { category: 'Food', amount: '0.30', date: '2026-06-11' },
    { category: 'Food', amount: '100.00', date: '2026-06-10' }
  ], { daily: true, since: '2026-06-11' })
  assert.deepEqual(report.days, [
    { day: '2026-06-11', total: '0.15' },
    { day: '2026-06-12', total: '5.00' }
  ])
})

test('adds exact cents, groups categories and includes refunds', () => {
  const rows = [
    { category: ' Food ', amount: '0.10' },
    { category: 'Food', amount: '0.20' },
    { category: '__proto__', amount: '-0.05' }
  ]
  assert.deepEqual(summarize(rows), {
    total: '0.25',
    categories: [{ category: 'Food', total: '0.30' }, { category: '__proto__', total: '-0.05' }]
  })
  assert.equal(summarize([{ category: 'Other', amount: '90071992547409931.04' }]).total,
    '90071992547409931.04')
  assert.deepEqual(summarize([]), { total: '0.00', categories: [] })
})

test('rejects invalid input and identifies the record', () => {
  assert.throws(() => summarize(null), /array/)
  for (const row of [null, { category: 'Food', amount: 0.1 }, { category: ' ', amount: '1.00' },
    { category: 'Food', amount: '1.001' }, { category: 'Food', amount: '1.00\n' }]) {
    assert.throws(() => summarize([{ category: 'Food', amount: '1.00' }, row]), /Expense 2/)
  }
})

test('filters by inclusive calendar dates and rejects ambiguous periods', () => {
  const rows = [
    { category: 'Food', amount: '1.00', date: '2024-02-28' },
    { category: 'Food', amount: '2.00', date: '2024-02-29' },
    { category: 'Food', amount: '3.00', date: '2024-03-01' }
  ]
  assert.equal(summarize(rows, { since: '2024-02-29', until: '2024-03-01' }).total, '5.00')
  assert.equal(summarize(rows, { until: '2024-02-29' }).total, '3.00')
  assert.throws(() => summarize(rows, { since: '2023-02-29' }), /valid YYYY-MM-DD/)
  assert.throws(() => summarize(rows, { since: '2024-03-02', until: '2024-03-01' }), /Start date/)
  assert.throws(() => summarize([{ category: 'Food', amount: '1.00' }], { since: '2024-01-01' }),
    /Expense 1.*valid date/)
})

test('filters multiple exact category names without double counting', () => {
  const rows = [
    { category: 'Food ', amount: '1.00' },
    { category: 'food', amount: '2.00' },
    { category: 'Transit', amount: '3.00' }
  ]
  assert.deepEqual(summarize(rows, { category: [' Food', 'Food', 'Transit'] }), {
    total: '4.00', categories: [{ category: 'Food', total: '1.00' }, { category: 'Transit', total: '3.00' }]
  })
  assert.equal(summarize(rows, { category: ['Missing'] }).total, '0.00')
  assert.throws(() => summarize(rows, { category: [' '] }), /cannot be blank/)
})

test('groups selected dated expenses and refunds by month in calendar order', () => {
  const result = summarize([
    { category: 'Food', amount: '3.00', date: '2025-03-01' },
    { category: 'Food', amount: '2.50', date: '2025-02-20' },
    { category: 'Food', amount: '-1.25', date: '2025-02-21' },
    { category: 'Transit', amount: '4.00', date: '2025-02-20' }
  ], { monthly: true, category: ['Food'] })
  assert.deepEqual(result.months, [
    { month: '2025-02', total: '1.25' }, { month: '2025-03', total: '3.00' }
  ])
  assert.equal(result.total, '4.25')
  assert.throws(() => summarize([{ category: 'Food', amount: '1.00' }], { monthly: true }),
    /Expense 1.*valid date/)
})

test('reports an exact budget balance after filters and refunds', () => {
  const rows = [
    { category: 'Food', amount: '1.20' },
    { category: 'Food', amount: '-0.10' },
    { category: 'Transit', amount: '5.00' }
  ]
  assert.deepEqual(summarize(rows, { budget: '1.10', category: ['Food'] }).budget,
    { limit: '1.10', remaining: '0.00', exceeded: false })
  assert.deepEqual(summarize(rows, { budget: '6.09' }).budget,
    { limit: '6.09', remaining: '-0.01', exceeded: true })
  assert.throws(() => summarize(rows, { budget: '-1.00' }), /Budget/)
  assert.throws(() => summarize(rows, { budget: '1.1' }), /Budget/)
})

test('CLI reads JSON Lines from standard input with exact amounts and line diagnostics', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const run = input => spawnSync(process.execPath, [cli, '-', '--input-format', 'jsonl'], { encoding: 'utf8', input })
  const valid = run('\uFEFF{"category":"Food","amount":"0.10"}\r\n\n{"category":"Food","amount":"0.20"}')
  assert.equal(valid.status, 0)
  assert.equal(JSON.parse(valid.stdout).total, '0.30')
  const invalid = run('{"category":"Food","amount":"0.10"}\n\n{')
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /line 3/)
  assert.equal(invalid.stdout, '')
})

test('CLI combines a file with standard input and reports the failing source', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const sample = fileURLToPath(new URL('./example.json', import.meta.url))
  const options = { encoding: 'utf8', input: '[{"category":"Food","amount":"0.75"}]' }
  const combined = spawnSync(process.execPath, [cli, sample, '-'], options)
  assert.equal(combined.status, 0)
  assert.equal(JSON.parse(combined.stdout).total, '6.00')
  assert.equal(spawnSync(process.execPath, [cli, '-', '-'], options).status, 1)
  const missing = spawnSync(process.execPath, [cli, sample, sample + '.missing'], options)
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /example\.json\.missing/)
  assert.equal(missing.stdout, '')
})

test('labels reports and rejects mixing currencies even outside the filters', () => {
  const a = { category: 'Food', amount: '1.00', currency: 'MAD' }
  const b = { category: 'Travel', amount: '2.00', currency: 'EUR' }
  assert.equal(summarize([a, a]).currency, 'MAD')
  assert.equal(summarize([{ ...a, currency: undefined }]).currency, undefined)
  assert.throws(() => summarize([a, b], { category: ['Food'] }), /Expense 2: currencies must match/)
  assert.throws(() => summarize([a, { ...a, currency: undefined }]), /currencies must match/)
  assert.throws(() => summarize([{ ...a, currency: 'mad' }]), /uppercase currency/)
})

test('separates exact charges and refunds after applying filters', () => {
  const report = summarize([
    { category: 'Food', amount: '0.10' },
    { category: 'Food', amount: '-0.20' },
    { category: 'Transit', amount: '20.00' }
  ], { category: ['Food'], breakdown: true })
  assert.equal(report.total, '-0.10')
  assert.deepEqual(report.breakdown, { charges: '0.10', refunds: '0.20' })
  assert.deepEqual(summarize([], { breakdown: true }).breakdown, { charges: '0.00', refunds: '0.00' })
})

test('imports CSV with reordered columns, escaped quotes, and quoted newlines', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const run = input => spawnSync(process.execPath, [cli, '-', '--input-format', 'csv'], { encoding: 'utf8', input })
  const result = run('\uFEFFamount,category,currency\r\n0.10,"Food, ""special""",MAD\r\n0.20,"Multi\nline",MAD\r\n')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), {
    total: '0.30', currency: 'MAD',
    categories: [{ category: 'Food, "special"', total: '0.10' }, { category: 'Multi\nline', total: '0.20' }]
  })
  for (const input of ['category,amount\nFood', 'category,amount\n"Food,0.10', 'category,amount\n"Food"x,0.10',
    'category,category,amount\nFood,Food,1.00', 'category,amount\nFood,1.001']) {
    const failure = run(input)
    assert.equal(failure.status, 1, input)
    assert.equal(failure.stdout, '')
  }
})

test('exports CSV report sections with exact text amounts and neutralized category formulas', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const input = JSON.stringify([
    { category: '=TEST(1)', amount: '1.00', date: '2026-01-01', currency: 'MAD' },
    { category: 'A, "quoted"', amount: '-0.25', date: '2026-01-02', currency: 'MAD' }
  ])
  const report = spawnSync(process.execPath, [cli, '-', '--output-format', 'csv', '--monthly',
    '--breakdown', '--budget', '0.74'], { encoding: 'utf8', input })
  assert.equal(report.status, 0, report.stderr)
  assert.deepEqual(report.stdout.trimEnd().split('\r\n'), [
    'section,label,amount,currency,exceeded',
    'total,Net,0.75,MAD,',
    "category,'=TEST(1),1.00,MAD,",
    'category,"A, ""quoted""",-0.25,MAD,',
    'month,2026-01,0.75,MAD,',
    'breakdown,Charges,1.00,MAD,',
    'breakdown,Refunds,0.25,MAD,',
    'budget,Limit,0.74,MAD,',
    'budget,Remaining,-0.01,MAD,true'
  ])
  assert.equal(spawnSync(process.execPath, [cli, '-', '--output-format', 'xml'], {
    encoding: 'utf8', input
  }).status, 1)
})

test('ranks categories by exact totals with stable name ties', () => {
  const rows = [
    { category: 'Z', amount: '9007199254740993.01' },
    { category: 'A', amount: '9007199254740993.00' },
    { category: 'B', amount: '9007199254740993.00' },
    { category: 'D', amount: '-0.01' }
  ]
  assert.deepEqual(summarize(rows, { 'sort-categories': 'total' }).categories.map(row => row.category),
    ['Z', 'A', 'B', 'D'])
  assert.throws(() => summarize(rows, { 'sort-categories': 'unknown' }), /sort must/)
})

test('limits ranked categories without losing omitted amounts from the report', () => {
  const report = summarize([
    { category: 'A', amount: '1.00' },
    { category: 'Z', amount: '2.00' },
    { category: 'B', amount: '-0.25' }
  ], { top: '1', budget: '2.70' })
  assert.equal(report.total, '2.75')
  assert.deepEqual(report.categories, [{ category: 'Z', total: '2.00' }])
  assert.deepEqual(report.omittedCategories, { count: 2, total: '0.75' })
  assert.equal(report.budget.exceeded, true)
  assert.throws(() => summarize([], { top: '0' }), /positive integer/)
})

test('checks independent category budgets even when categories are hidden by the display limit', () => {
  const rows = [{ category: 'Food', amount: '1.50' }, { category: 'Fuel=gas', amount: '3.00' }]
  const report = summarize(rows, { top: '1', 'category-budget': ['Food=1.49', 'Fuel=gas=3.00', 'Other=2.00'] })
  assert.deepEqual(report.categoryBudgets, [
    { category: 'Food', limit: '1.49', remaining: '-0.01', exceeded: true },
    { category: 'Fuel=gas', limit: '3.00', remaining: '0.00', exceeded: false },
    { category: 'Other', limit: '2.00', remaining: '2.00', exceeded: false }
  ])
  assert.throws(() => summarize(rows, { 'category-budget': ['Food=1.00', 'Food=2.00'] }), /duplicate/)
})

test('weekly totals start on Mondays and retain weeks crossing a year boundary', () => {
  const rows = [
    { category: 'Food', date: '2025-01-05', amount: '2.00' },
    { category: 'Food', date: '2024-12-30', amount: '-0.50' },
    { category: 'Food', date: '2025-01-06', amount: '1.00' }
  ]
  assert.deepEqual(summarize(rows, { weekly: true }).weeks,
    [{ week: '2024-12-30', total: '1.50' }, { week: '2025-01-06', total: '1.00' }])
  assert.deepEqual(summarize(rows, { weekly: true, since: '2025-01-01' }).weeks,
    [{ week: '2024-12-30', total: '2.00' }, { week: '2025-01-06', total: '1.00' }])
  assert.throws(() => summarize([{ ...rows[0], date: undefined }], { weekly: true }), /valid date/)
})

test('yearly totals use record dates rather than the Monday date of their weeks', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const input = JSON.stringify([
    { category: 'Food', date: '2024-12-30', amount: '1.00' },
    { category: 'Food', date: '2025-01-01', amount: '2.00' },
    { category: 'Travel', date: '2025-01-05', amount: '8.00' }
  ])
  const args = [cli, '-', '--yearly', '--weekly', '--category', 'Food']
  const result = spawnSync(process.execPath, args, { encoding: 'utf8', input })
  assert.equal(result.status, 0, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.deepEqual(report.years, [{ year: '2024', total: '1.00' }, { year: '2025', total: '2.00' }])
  assert.deepEqual(report.weeks, [{ week: '2024-12-30', total: '3.00' }])
  const csv = spawnSync(process.execPath, [...args, '--output-format', 'csv'], { encoding: 'utf8', input })
  assert.equal(csv.status, 0)
  assert.match(csv.stdout, /year,2025,2\.00,,/)
})

test('CLI reads the sample and reports a missing file', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const sample = fileURLToPath(new URL('./example.json', import.meta.url))
  const run = (file, ...args) => spawnSync(process.execPath, [cli, file, ...args], { encoding: 'utf8' })
  const report = run(sample)
  assert.equal(report.status, 0)
  assert.equal(JSON.parse(report.stdout).total, '5.25')
  assert.equal(JSON.parse(run(sample, '--category', 'Transit').stdout).total, '2.00')
  assert.equal(JSON.parse(run(sample, '--budget', '5.00').stdout).budget.exceeded, true)
  const failure = run(sample + '.missing')
  assert.equal(failure.status, 1)
  assert.equal(failure.stdout, '')
  assert.match(failure.stderr, /ENOENT/)
})
