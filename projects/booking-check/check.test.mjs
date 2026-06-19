import assert from 'node:assert/strict'
import test from 'node:test'
import { findConflicts } from './check.mjs'

function booking(id, start, end) {
  return { id, start: `2026-06-19T${start}Z`, end: `2026-06-19T${end}Z` }
}

test('finds nested and simultaneous overlaps without flagging handoffs', () => {
  assert.deepEqual(findConflicts([
    booking('later', '11:00', '12:00'),
    booking('nested', '09:30', '10:00'),
    booking('long', '09:00', '11:00'),
    booking('parallel', '09:30', '10:30')
  ]), [['long', 'nested'], ['long', 'parallel'], ['nested', 'parallel']])
})

test('rejects duplicate IDs, impossible dates and zero-length bookings', () => {
  const row = booking('first', '09:00', '10:00')
  assert.throws(() => findConflicts([row, row]), /Booking 2: Duplicate/)
  assert.throws(() => findConflicts([{ ...row, start: '2026-02-30T09:00Z' }]), /valid UTC/)
  assert.throws(() => findConflicts([{ ...row, end: row.start }]), /end must follow/)
})
