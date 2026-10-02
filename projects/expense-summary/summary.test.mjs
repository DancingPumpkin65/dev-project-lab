import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { summarize } from './summary.mjs'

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

test('CLI reads the sample and reports a missing file', () => {
  const cli = fileURLToPath(new URL('./summary.mjs', import.meta.url))
  const sample = fileURLToPath(new URL('./example.json', import.meta.url))
  const run = file => spawnSync(process.execPath, [cli, file], { encoding: 'utf8' })
  const report = run(sample)
  assert.equal(report.status, 0)
  assert.equal(JSON.parse(report.stdout).total, '5.25')
  const failure = run(sample + '.missing')
  assert.equal(failure.status, 1)
  assert.equal(failure.stdout, '')
  assert.match(failure.stderr, /ENOENT/)
})
