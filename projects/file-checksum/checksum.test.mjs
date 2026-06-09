import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { checksum } from './checksum.mjs'

const cli = fileURLToPath(new URL('./checksum.mjs', import.meta.url))
const abcSHA256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'file-checksum-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'sample file.bin')
}

test('hashes empty and multi-chunk binary files', async t => {
  const file = fixture(t)
  writeFileSync(file, '')
  assert.equal(await checksum(file), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  const bytes = Buffer.alloc(150_000, 255)
  writeFileSync(file, bytes)
  assert.equal(await checksum(file), createHash('sha256').update(bytes).digest('hex'))
})

test('creates deterministic manifests and rejects unsafe paths', t => {
  const file = fixture(t)
  const dir = dirname(file)
  writeFileSync(file, 'abc')
  const result = run('manifest', dir, 'sample file.bin', 'sample file.bin')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), {
    version: 1, algorithm: 'sha256', files: [{ path: 'sample file.bin', sha256: abcSHA256 }]
  })
  for (const name of ['../outside', '/absolute', 'C:/absolute', 'bad\\path', '.', 'missing']) {
    const failure = run('manifest', dir, name)
    assert.equal(failure.status, 2, name)
    assert.equal(failure.stdout, '', name)
  }
})

test('checks every manifest entry and rejects malformed manifests before checking files', t => {
  const file = fixture(t)
  const dir = dirname(file)
  const manifestFile = join(dir, 'manifest.json')
  writeFileSync(file, 'abc')
  const entry = { path: 'sample file.bin', sha256: abcSHA256 }
  const verify = files => {
    writeFileSync(manifestFile, JSON.stringify({ version: 1, algorithm: 'sha256', files }))
    return run('verify-manifest', dir, manifestFile)
  }
  const initial = verify([entry])
  assert.equal(initial.status, 0, initial.stderr)
  assert.deepEqual(JSON.parse(initial.stdout), { ok: true, files: [{ path: entry.path, status: 'match' }] })
  writeFileSync(file, 'changed')
  const changed = verify([entry, { ...entry, path: 'missing' }])
  assert.equal(changed.status, 1)
  assert.deepEqual(JSON.parse(changed.stdout).files.map(file => file.status), ['mismatch', 'unreadable'])
  for (const files of [[entry, entry], [{ ...entry, path: '../outside' }], [{ ...entry, sha256: 'bad' }]]) {
    const invalid = verify(files)
    assert.equal(invalid.status, 2)
    assert.equal(invalid.stdout, '')
  }
})

test('snapshots nested files in sorted order and handles empty trees', t => {
  const file = fixture(t)
  const dir = dirname(file)
  const take = () => run('snapshot', dir)
  assert.deepEqual(JSON.parse(take().stdout).files, [])
  mkdirSync(join(dir, 'nested'))
  writeFileSync(file, 'abc')
  writeFileSync(join(dir, 'nested', 'data'), 'abc')
  const result = take()
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout).files, [
    { path: 'nested/data', sha256: abcSHA256 },
    { path: 'sample file.bin', sha256: abcSHA256 }
  ])
  assert.equal(run('snapshot', file).status, 2)
})

test('compares saved manifests without reading the underlying files', t => {
  const file = fixture(t)
  const dir = dirname(file)
  const after = join(dir, 'after.json')
  const entry = path => ({ path, sha256: abcSHA256 })
  const save = (path, files) => writeFileSync(path, JSON.stringify({ version: 1, algorithm: 'sha256', files }))
  save(file, [entry('old'), entry('changed'), entry('same')])
  save(after, [
    entry('new'), { ...entry('same'), sha256: abcSHA256.toUpperCase() },
    { ...entry('changed'), sha256: 'a'.repeat(64) }
  ])
  const comparison = run('compare', file, after)
  assert.equal(comparison.status, 1)
  assert.deepEqual(JSON.parse(comparison.stdout), {
    equal: false, added: ['new'], removed: ['old'], changed: ['changed']
  })
  assert.equal(run('compare', file, file).status, 0)
  writeFileSync(after, '{}')
  assert.equal(run('compare', file, after).status, 2)
})

test('CLI hashes and verifies data from stdin without treating it as text', () => {
  const stdin = (...args) => spawnSync(process.execPath, [cli, ...args], { input: Buffer.from('abc'), encoding: 'utf8' })
  assert.equal(stdin('hash', '-').stdout.trim(), abcSHA256)
  assert.equal(stdin('verify', '-', abcSHA256).status, 0)
  assert.equal(stdin('verify', '-', '0'.repeat(64)).status, 1)
})

test('exports a manifest as SHA-256 binary-mode records', t => {
  const file = fixture(t)
  writeFileSync(file, JSON.stringify({ version: 1, algorithm: 'sha256', files: [
    { path: 'sub dir/example', sha256: abcSHA256.toUpperCase() },
    { path: '-', sha256: abcSHA256 }
  ] }))
  const result = run('export-list', file)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, `${abcSHA256} *sub dir/example\n${abcSHA256} *./-\n`)
})

test('imports portable checksum lists and rejects traversal or malformed rows', t => {
  const file = fixture(t)
  writeFileSync(file, `\uFEFF${abcSHA256}  ./read me.txt\r\n${abcSHA256.toUpperCase()} *binary\r\n`)
  const result = run('import-list', file)
  assert.equal(result.status, 0)
  assert.deepEqual(JSON.parse(result.stdout).files, [
    { path: 'read me.txt', sha256: abcSHA256 }, { path: 'binary', sha256: abcSHA256 }
  ])
  for (const content of [`${abcSHA256} *../outside\n`, `bad data\n`, `${abcSHA256} *repeated\n${abcSHA256} *./repeated\n`]) {
    writeFileSync(file, content)
    const malformed = run('import-list', file)
    assert.equal(malformed.status, 2)
    assert.equal(malformed.stdout, '')
  }
})

test('finds duplicate content in a saved manifest without reopening files', t => {
  const file = fixture(t)
  writeFileSync(file, JSON.stringify({ version: 1, algorithm: 'sha256', files: [
    { path: 'z', sha256: abcSHA256.toUpperCase() },
    { path: 'only', sha256: '0'.repeat(64) },
    { path: 'a', sha256: abcSHA256 }
  ] }))
  const result = run('duplicates', file)
  assert.equal(result.status, 0)
  assert.deepEqual(JSON.parse(result.stdout), { groups: [{ sha256: abcSHA256, files: ['a', 'z'] }] })
})

test('snapshot exclusions are root-relative, prune subtrees, and preserve near matches', t => {
  const file = fixture(t)
  const dir = dirname(file)
  mkdirSync(join(dir, 'temp'))
  mkdirSync(join(dir, 'temporary'))
  writeFileSync(join(dir, 'temp', 'data'), 'abc')
  writeFileSync(join(dir, 'temporary', 'data'), 'abc')
  writeFileSync(file, 'abc')
  const result = run('snapshot', dir, '--exclude=temp', '--exclude=sample file.bin')
  assert.equal(result.status, 0, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.deepEqual(report.exclude, ['sample file.bin', 'temp'])
  assert.deepEqual(report.files.map(entry => entry.path), ['temporary/data'])
  assert.equal(run('snapshot', dir, '--exclude=../outside').status, 2)
  assert.equal(run('snapshot', dir, '--unknown').status, 2)
})

test('tree verification reports unexpected files and respects snapshot exclusions', t => {
  const file = fixture(t)
  const dir = dirname(file)
  const root = join(dir, 'tree')
  mkdirSync(root)
  mkdirSync(join(root, 'generated'))
  writeFileSync(join(root, 'original'), 'abc')
  const snapshot = run('snapshot', root, '--exclude=generated')
  assert.equal(snapshot.status, 0)
  writeFileSync(file, snapshot.stdout)
  assert.equal(run('verify-tree', root, file).status, 0)
  writeFileSync(join(root, 'added'), 'abc')
  writeFileSync(join(root, 'generated', 'skip'), 'abc')
  const exact = run('verify-tree', root, file)
  assert.equal(exact.status, 1)
  assert.deepEqual(JSON.parse(exact.stdout), {
    ok: false, files: [{ path: 'original', status: 'match' }], unexpected: ['added']
  })
  assert.equal(run('verify-manifest', root, file).status, 0)
  writeFileSync(file, JSON.stringify({ ...JSON.parse(snapshot.stdout), exclude: ['../outside'] }))
  assert.equal(run('verify-tree', root, file).status, 2)
})

test('verifies external checksum lists without writing a converted manifest', t => {
  const file = fixture(t)
  const dir = dirname(file)
  const list = join(dir, 'SHA256SUMS')
  writeFileSync(list, `${abcSHA256} *sample file.bin\n`)
  writeFileSync(file, 'abc')
  assert.equal(run('verify-list', dir, list).status, 0)
  writeFileSync(file, 'changed')
  const mismatch = run('verify-list', dir, list)
  assert.equal(mismatch.status, 1)
  assert.equal(JSON.parse(mismatch.stdout).files[0].status, 'mismatch')
  writeFileSync(list, 'malformed\n')
  assert.equal(run('verify-list', dir, list).status, 2)
})

test('detects uniquely paired path moves while leaving ambiguous copies unmatched', t => {
  const before = fixture(t)
  const after = join(dirname(before), 'after.json')
  const save = (file, entries) => writeFileSync(file, JSON.stringify({ version: 1, algorithm: 'sha256',
    files: entries.map(([path, sha256]) => ({ path, sha256 })) }))
  const repeated = '0'.repeat(64)
  save(before, [['old', abcSHA256], ['copy1', repeated], ['copy2', repeated]])
  save(after, [['new', abcSHA256], ['destination', repeated]])
  const result = run('compare', before, after, '--moves')
  assert.equal(result.status, 1)
  const report = JSON.parse(result.stdout)
  assert.deepEqual(report.added, ['destination', 'new'])
  assert.deepEqual(report.possibleMoves, [{ from: 'old', to: 'new', sha256: abcSHA256 }])
})

test('summarizes unique contents and groups extensions case-insensitively', t => {
  const file = fixture(t)
  writeFileSync(file, JSON.stringify({ version: 1, algorithm: 'sha256', files: [
    { path: 'one.TXT', sha256: abcSHA256 },
    { path: 'two.txt', sha256: abcSHA256 },
    { path: 'sub/.env', sha256: '0'.repeat(64) }
  ] }))
  const result = run('manifest-stats', file)
  assert.equal(result.status, 0)
  assert.deepEqual(JSON.parse(result.stdout), {
    files: 3, uniqueContents: 2, duplicateCopies: 1,
    extensions: [{ extension: '', count: 1 }, { extension: '.txt', count: 2 }]
  })
})

test('verification summary counts mismatches, missing files, and unexpected paths separately', t => {
  const manifest = fixture(t)
  const root = join(dirname(manifest), 'root')
  mkdirSync(root)
  writeFileSync(join(root, 'present'), 'changed')
  writeFileSync(join(root, 'unexpected'), 'added')
  writeFileSync(manifest, JSON.stringify({ version: 1, algorithm: 'sha256', files: [
    { path: 'present', sha256: abcSHA256 }, { path: 'missing', sha256: abcSHA256 }
  ] }))
  const result = run('verify-tree', root, manifest, '--summary')
  assert.equal(result.status, 1)
  assert.deepEqual(JSON.parse(result.stdout).summary,
    { matched: 0, mismatched: 1, missing: 1, unreadable: 0, unexpected: 1 })
})

test('changes-only reports suppress matches without changing outcomes or counts', t => {
  const file = fixture(t)
  const root = dirname(file)
  const sumFile = join(root, 'sum.json')
  writeFileSync(file, 'abc')
  const fileEntry = { path: 'sample file.bin', sha256: abcSHA256 }
  const save = files => writeFileSync(sumFile, JSON.stringify({ version: 1, algorithm: 'sha256', files }))
  save([fileEntry])
  const clean = run('verify-manifest', root, sumFile, '--changes-only', '--summary')
  assert.equal(clean.status, 0)
  assert.deepEqual(JSON.parse(clean.stdout).files, [])
  assert.equal(JSON.parse(clean.stdout).summary.matched, 1)
  save([fileEntry, { ...fileEntry, path: 'missing' }])
  const changed = run('verify-manifest', root, sumFile, '--changes-only')
  assert.equal(changed.status, 1)
  assert.deepEqual(JSON.parse(changed.stdout).files.map(entry => entry.path), ['missing'])
  assert.equal(run('verify-manifest', root, sumFile, '--changes-only', '--changes-only').status, 2)
})

test('fail-fast stops after the first failed file and counts unchecked entries', t => {
  const file = fixture(t)
  const root = dirname(file)
  const sumFile = join(root, 'sum.json')
  writeFileSync(file, 'abc')
  writeFileSync(sumFile, JSON.stringify({ version: 1, algorithm: 'sha256', files: [
    { path: 'sample file.bin', sha256: abcSHA256 },
    { path: 'first missing', sha256: abcSHA256 },
    { path: 'second missing', sha256: abcSHA256 }
  ] }))
  const failed = run('verify-manifest', root, sumFile, '--fail-fast', '--summary', '--changes-only')
  assert.equal(failed.status, 1)
  const report = JSON.parse(failed.stdout)
  assert.equal(report.unchecked, 1)
  assert.equal(report.summary.matched, 1)
  assert.equal(report.summary.missing, 1)
  assert.deepEqual(report.files.map(entry => entry.path), ['first missing'])
})

test('hashes and verifies SHA-512 alongside the SHA-256 default', t => {
  const file = fixture(t)
  writeFileSync(file, 'abc')
  const expected = 'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a' +
    '2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f'
  assert.equal(run('hash', file, '--algorithm=sha512').stdout.trim(), expected)
  assert.equal(run('verify', file, expected, '--algorithm=sha512').stdout.trim(), 'SHA-512 matches')
  assert.equal(run('verify', file, expected, '--algorithm=sha256').status, 2)
  assert.equal(run('hash', file, '--algorithm=md5').status, 2)
})

test('round-trips SHA-512 manifests and text lists without changing SHA-256 defaults', t => {
  const output = fixture(t)
  const dir = dirname(output)
  const root = join(dir, 'root')
  mkdirSync(root)
  writeFileSync(join(root, 'data'), 'abc')
  const created = run('snapshot', root, '--algorithm=sha512')
  assert.equal(created.status, 0, created.stderr)
  const manifest = JSON.parse(created.stdout)
  assert.equal(manifest.algorithm, 'sha512')
  assert.match(manifest.files[0].sha512, /^[a-f0-9]{128}$/)
  assert.equal(manifest.files[0].sha256, undefined)
  writeFileSync(output, created.stdout)
  assert.equal(run('verify-tree', root, output).status, 0)
  assert.equal(run('manifest-stats', output).status, 0)
  const list = join(dir, 'SHA512SUMS')
  writeFileSync(list, run('export-list', output).stdout)
  assert.deepEqual(JSON.parse(run('import-list', list, '--algorithm=sha512').stdout), manifest)
  assert.equal(run('verify-list', root, list, '--algorithm=sha512').status, 0)
  assert.equal(run('verify-list', root, list).status, 2)
  const other = join(dir, 'other.json')
  writeFileSync(other, run('manifest', root, 'data').stdout)
  assert.match(run('compare', output, other).stderr, /different algorithms/)
})

test('CLI verifies known hashes and distinguishes changes from input errors', t => {
  const file = fixture(t)
  writeFileSync(file, 'abc')
  const hash = run('hash', file)
  assert.equal(hash.status, 0)
  assert.equal(hash.stdout.trim(), abcSHA256)
  assert.equal(run('verify', file, abcSHA256.toUpperCase()).status, 0)
  writeFileSync(file, 'abcd')
  const mismatch = run('verify', file, abcSHA256)
  assert.equal(mismatch.status, 1)
  assert.match(mismatch.stderr, /mismatch/)
  assert.equal(run('verify', file, 'invalid').status, 2)
  assert.equal(run('hash', file + '.missing').status, 2)
})
