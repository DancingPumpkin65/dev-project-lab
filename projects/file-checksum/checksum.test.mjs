import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
