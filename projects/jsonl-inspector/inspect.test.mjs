import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { inspect } from './inspect.mjs'

test('counts types, missing fields and literal property names', async () => {
  assert.deepEqual(await inspect([
    '{"value":null,"__proto__":[]}', ' ', '{"value":3}', '{"value":{}}', '{}'
  ]), {
    records: 4,
    fields: [
      { name: '__proto__', present: 1, missing: 3, types: { array: 1 } },
      { name: 'value', present: 3, missing: 1, types: { null: 1, number: 1, object: 1 } }
    ]
  })
  assert.deepEqual(await inspect(['']), { records: 0, fields: [] })
})

test('rejects non-objects and reports physical line numbers', async () => {
  await assert.rejects(inspect(['{}', '', '{']), /Line 3: invalid JSON/)
  await assert.rejects(inspect(['[]']), /Line 1: expected a JSON object/)
})

test('CLI streams standard input and reports errors before emitting a report', () => {
  const cli = fileURLToPath(new URL('./inspect.mjs', import.meta.url))
  const run = input => spawnSync(process.execPath, [cli, '-'], { encoding: 'utf8', input })
  const good = run('{"name":"Rabat"}\n{"name":"Tangier"}')
  assert.equal(good.status, 0)
  assert.equal(JSON.parse(good.stdout).records, 2)
  const bad = run('{}\nnull')
  assert.equal(bad.status, 1)
  assert.equal(bad.stdout, '')
  assert.match(bad.stderr, /Line 2/)
})

test('CLI reads CRLF files and fails without emitting partial results', t => {
  const dir = mkdtempSync(join(tmpdir(), 'jsonl-inspector-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cli = fileURLToPath(new URL('./inspect.mjs', import.meta.url))
  const file = join(dir, 'input.jsonl')
  const run = () => spawnSync(process.execPath, [cli, file], { encoding: 'utf8' })
  writeFileSync(file, '{"ok":true}\r\n\r\n{"ok":false}')
  assert.deepEqual(JSON.parse(run().stdout), {
    records: 2,
    fields: [{ name: 'ok', present: 2, missing: 0, types: { boolean: 2 } }]
  })
  writeFileSync(file, '{}\r\n{')
  const failed = run()
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, /Line 2/)
  const missing = spawnSync(process.execPath, [cli, join(dir, 'missing.jsonl')], { encoding: 'utf8' })
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /ENOENT/)
})
