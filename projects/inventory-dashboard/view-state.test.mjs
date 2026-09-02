import assert from 'node:assert/strict'
import test from 'node:test'
import { readView, writeView } from './view-state.mjs'

test('round-trips shareable views and ignores invalid offsets or sorts', () => {
  const view = { query: 'Paper & pens', sortOrder: '-name', offset: 50 }
  assert.deepEqual(readView(writeView(view), 25), view)
  for (const offset of ['-25', '3', '25e0', '9007199254741000']) {
    assert.deepEqual(readView('?sort=stray&offset=' + offset, 25),
      { query: '', sortOrder: '', offset: 0 })
  }
  assert.equal(writeView(readView('', 25)), '')
})
