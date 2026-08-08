import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { verifySnapshot } from './snapshot.mjs'

test('verifies the exact exported bytes and rejects missing or mismatched digests', async () => {
  const bytes = new TextEncoder().encode('[{"id":1,"name":"Café"}]')
  const digest = createHash('sha256').update(bytes).digest('base64')
  await verifySnapshot(bytes, `sha-256=:${digest}:`)
  await assert.rejects(verifySnapshot(bytes, null), /integrity check/)
  bytes[1] = 0
  await assert.rejects(verifySnapshot(bytes, `sha-256=:${digest}:`), /integrity check/)
})
