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

test('checks required fields as own properties and accepts null', async () => {
  const result = await inspect(['{"city":null,"__proto__":1}'], {
    required: ['city', '__proto__', 'city']
  })
  assert.equal(result.records, 1)
  await assert.rejects(inspect(['{"city":"Rabat"}', '', '{}'], { required: ['city'] }),
    /Line 3: missing required field "city"/)
  await assert.rejects(inspect(['{}'], { required: ['__proto__'] }), /missing required field/)
})

test('reports selected fields, including requested fields absent from every record', async () => {
  const result = await inspect(['{"a":true,"b":1}', '{"b":2}'], { selected: ['missing', 'a', 'a'] })
  assert.deepEqual(result, {
    records: 2,
    fields: [
      { name: 'a', present: 1, missing: 1, types: { boolean: 1 } },
      { name: 'missing', present: 0, missing: 2, types: {} }
    ]
  })
})

test('CLI streams standard input and reports errors before emitting a report', () => {
  const cli = fileURLToPath(new URL('./inspect.mjs', import.meta.url))
  const run = (input, ...args) => spawnSync(process.execPath, [cli, ...args, '-'], { encoding: 'utf8', input })
  const good = run('{"name":"Rabat"}\n{"name":"Tangier"}')
  assert.equal(good.status, 0)
  assert.equal(JSON.parse(good.stdout).records, 2)
  const bad = run('{}\nnull')
  assert.equal(bad.status, 1)
  assert.equal(bad.stdout, '')
  assert.match(bad.stderr, /Line 2/)
  assert.equal(run('{"name":"Rabat"}', '--require', 'name').status, 0)
  const selected = run('{"ignore":1}', '--field', 'keep')
  assert.deepEqual(JSON.parse(selected.stdout).fields, [{ name: 'keep', present: 0, missing: 1, types: {} }])
  const missing = run('{}', '--require', 'name')
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /missing required field "name"/)
})

test('CLI type rules check present fields even outside the report projection', () => {
  const cli = fileURLToPath(new URL('./inspect.mjs', import.meta.url))
  const run = (input, ...args) => spawnSync(process.execPath, [cli, '-', ...args], { encoding: 'utf8', input })
  assert.equal(run('{}\n{"a=b":[]}', '--type', 'a=b=array').status, 0)
  assert.equal(run('{}', '--type', 'city=unknown').status, 1)
  assert.equal(run('{}', '--type', 'city=number', '--type', 'city=string').status, 1)
  const wrong = run('{"city":true}', '--type', 'city=string', '--field', 'other')
  assert.equal(wrong.status, 1)
  assert.equal(wrong.stdout, '')
  assert.match(wrong.stderr, /Line 1: field "city" expected string, got boolean/)
})

test('loads a reusable contract and rejects conflicting CLI type rules', t => {
  const dir = mkdtempSync(join(tmpdir(), 'jsonl-contract-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'contract.json')
  writeFileSync(file, JSON.stringify({ version: 1, required: ['city'], types: { city: 'string' } }))
  const cli = fileURLToPath(new URL('./inspect.mjs', import.meta.url))
  const run = (input, ...args) => spawnSync(process.execPath, [cli, '-', '--contract', file, ...args],
    { encoding: 'utf8', input })
  assert.equal(run('{"city":"Rabat"}').status, 0)
  assert.match(run('{}').stderr, /missing required field/)
  assert.match(run('{"city":4}').stderr, /expected string/)
  assert.match(run('{"city":4}', '--type', 'city=number').stderr, /Conflicting type rules/)
  writeFileSync(file, '{"version":1,"ranges":{"score":{"min":3,"max":1}}}')
  assert.match(run('{}').stderr, /Invalid numeric bounds/)
  writeFileSync(file, '{"version":1,"types":{"city":"invalid"}}')
  assert.match(run('{}').stderr, /Contract types/)
})

test('closed contracts allow only fields declared by validation rules', async () => {
  const rules = { closed: true, required: ['city'], expectedTypes: new Map([['temperature', 'number']]) }
  assert.equal((await inspect(['{"city":"Rabat","temperature":25}'], rules)).records, 1)
  await assert.rejects(inspect(['{"city":"Rabat","other":true}'], { ...rules, selected: ['city'] }),
    /Line 1: unexpected field "other"/)
})

test('checks permitted scalar values with exact type and supports null', async () => {
  const rules = { closed: true, enums: { state: [null, 'ready', 1] } }
  assert.equal((await inspect(['{"state":null}', '{"state":"ready"}', '{"state":1}'], rules)).records, 3)
  await assert.rejects(inspect(['{"state":"1"}'], rules), /Line 1: field "state" has a disallowed value/)
})

test('collects bounded diagnostics and excludes rejected records from statistics', async () => {
  const cli = fileURLToPath(new URL('./inspect.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [cli, '-', '--collect-errors', '--type', 'x=number'],
    { encoding: 'utf8', input: '{"before":true,"x":false}\n\n{\n{"x":1}' })
  assert.equal(result.status, 1)
  const report = JSON.parse(result.stdout)
  assert.equal(report.records, 1)
  assert.equal(report.rejected, 2)
  assert.deepEqual(report.errors.map(error => error.line), [1, 3])
  assert.deepEqual(report.fields.map(field => field.name), ['x'])
  const bounded = await inspect(new Array(110).fill('{'), { collectErrors: true })
  assert.equal(bounded.rejected, 110)
  assert.equal(bounded.errors.length, 100)
  assert.equal(bounded.truncated, true)
})

test('applies inclusive range bounds without numeric coercion', async () => {
  const options = { closed: true, ranges: { temperature: { min: -10, max: 35 }, elevation: { min: 0 } } }
  const report = await inspect(['{"temperature":-10}', '{"temperature":35,"elevation":1}', '{}'], options)
  assert.equal(report.records, 3)
  for (const row of ['{"temperature":"12"}', '{"temperature":null}', '{"temperature":36}',
    '{"temperature":1e309}', '{"elevation":-1}']) {
    await assert.rejects(inspect([row], options), /outside its numeric range/)
  }
})

test('reports finite numeric extrema without including invalid or rejected numbers', () => {
  const cli = fileURLToPath(new URL('./inspect.mjs', import.meta.url))
  const input = [
    '{"x":-1,"y":1}', '{"x":2,"y":1}', '{"x":"9","y":1}',
    '{"x":1e309,"y":1}', '{"x":999}', '{"x":null,"y":1}'
  ].join('\n')
  const result = spawnSync(process.execPath,
    [cli, '-', '--numeric-stats', '--collect-errors', '--require', 'y', '--field', 'x'],
    { encoding: 'utf8', input })
  assert.equal(result.status, 1)
  const report = JSON.parse(result.stdout)
  assert.equal(report.rejected, 1)
  assert.deepEqual(report.fields, [{ name: 'x', present: 5, missing: 0,
    types: { number: 3, string: 1, null: 1 },
    numeric: { count: 2, min: -1, max: 2, nonFinite: 1 }
  }])
})

test('string length rules count Unicode code points and apply to present values', async () => {
  const rules = { closed: true, lengths: { name: { min: 1, max: 2 } } }
  assert.equal((await inspect(['{"name":"😀a"}', '{}'], rules)).records, 2)
  await assert.rejects(inspect(['{"name":"😀ab"}'], rules), /string length rule/)
  await assert.rejects(inspect(['{"name":5}'], rules), /string length rule/)
  await assert.rejects(inspect([], { lengths: { name: { min: -1 } } }), /Invalid string length bounds/)
})

test('array size rules count items and reject strings of the same length', async () => {
  const rules = { closed: true, arraySizes: { tags: { max: 2 } } }
  assert.equal((await inspect(['{"tags":[]}', '{"tags":["a",null]}'], rules)).records, 2)
  await assert.rejects(inspect(['{"tags":"ab"}'], rules), /array size rule/)
  await assert.rejects(inspect(['{"tags":[1,2,3]}'], rules), /array size rule/)
})

test('safe integer rules reject numeric strings, fractions, and unsafe integers', async () => {
  const rules = { closed: true, integers: ['id'] }
  assert.equal((await inspect(['{"id":9007199254740991}', '{"id":-1}'], rules)).records, 2)
  for (const value of ['9007199254740992', '1.5', '"2"']) {
    await assert.rejects(inspect([`{"id":${value}}`], rules), /must be a safe integer/)
  }
  await assert.rejects(inspect([], { integers: [1] }), /must list field names/)
})

test('prefix rules match literal text and preserve case', async () => {
  const rules = { closed: true, prefixes: { code: 'INV.' } }
  assert.equal((await inspect(['{"code":"INV.42"}'], rules)).records, 1)
  for (const row of ['{"code":"INVX42"}', '{"code":"inv.42"}', '{"code":42}']) {
    await assert.rejects(inspect([row], rules), /missing its required prefix/)
  }
  await assert.rejects(inspect([], { prefixes: { code: '' } }), /nonempty strings/)
})

test('strict line mode rejects physical blank lines and permits one final newline', () => {
  const cli = fileURLToPath(new URL('./inspect.mjs', import.meta.url))
  const run = (input, ...opts) => spawnSync(process.execPath, [cli, '-', '--strict-lines', ...opts],
    { encoding: 'utf8', input })
  assert.equal(run('{}\r\n').status, 0)
  const failed = run('{}\r\n \r\n{}')
  assert.match(failed.stderr, /Line 2: blank line/)
  const collected = run('{}\n\n{}', '--collect-errors')
  assert.equal(collected.status, 1)
  assert.equal(JSON.parse(collected.stdout).rejected, 1)
})

test('stops consuming records immediately at a configured error limit', async () => {
  async function* input() {
    yield '{"valid":true}'
    yield '{}'
    yield '{'
    throw new Error('Read beyond error limit')
  }
  const report = await inspect(input(), { required: ['valid'], collectErrors: true, maxErrors: 2 })
  assert.equal(report.limitReached, true)
  assert.equal(report.records, 1)
  assert.deepEqual(report.errors.map(error => error.line), [2, 3])
  const cli = fileURLToPath(new URL('./inspect.mjs', import.meta.url))
  const run = (...args) => spawnSync(process.execPath, [cli, '-', ...args], { encoding: 'utf8', input: '{\n{}' })
  const limited = run('--collect-errors', '--max-errors', '1')
  assert.equal(limited.status, 1)
  assert.equal(JSON.parse(limited.stdout).records, 0)
  assert.match(run('--max-errors', '1').stderr, /requires collection/)
  assert.match(run('--collect-errors', '--max-errors', '0').stderr, /positive integer/)
})

test('requires nested paths with array indexes, escaped keys, and own properties', async () => {
  const options = { requiredPaths: ['/meta/items/0/a~1b~0c'], closed: true }
  assert.equal((await inspect(['{"meta":{"items":[{"a/b~c":null}]}}'], options)).records, 1)
  for (const [row, pointer] of [['{"meta":null}', '/meta/items'], ['{"list":[1]}', '/list/01'],
    ['{}', '/__proto__/constructor'], ['{"list":[1]}', '/list/length']]) {
    await assert.rejects(inspect([row], { requiredPaths: [pointer] }), /missing required path/)
  }
  await assert.rejects(inspect([], { requiredPaths: ['/bad~2key'] }), /Invalid JSON Pointer/)
})

test('nested type rules validate present paths and integrate with closed contracts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'jsonl-path-types-'))
  try {
    const file = join(dir, 'rules.json')
    const cli = fileURLToPath(new URL('./inspect.mjs', import.meta.url))
    const run = input => spawnSync(process.execPath, [cli, '-', '--contract', file], { encoding: 'utf8', input })
    writeFileSync(file, JSON.stringify({ version: 1, closed: true, requiredPaths: ['/meta'],
      pathTypes: { '/meta': 'object', '/meta/items/0': 'string' } }))
    assert.equal(run('{"meta":{}}').status, 0)
    assert.equal(run('{"meta":{"items":["ok"]}}').status, 0)
    assert.match(run('{"meta":{"items":[42]}}').stderr, /path "\/meta\/items\/0" expected string, got number/)
    assert.match(run('{"meta":null}').stderr, /expected object, got null/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  await assert.rejects(inspect([], { pathTypes: { '/x': 'unknown' } }), /must map JSON Pointers/)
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
