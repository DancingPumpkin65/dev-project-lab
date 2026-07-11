import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { findConflicts, findOpenTimes, findBusyTimes, findFirstSlot, findSlots, compareResourceSlots, measureUtilization, measureResourceUtilization, normalizeSchedule } from './check.mjs'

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

test('details show the exact intersection of two bookings', () => {
  const rows = [booking('one', '09:00', '10:00'), booking('two', '09:45', '11:00')]
  assert.deepEqual(findConflicts(rows, { details: true }), [{
    ids: ['one', 'two'], resource: null, start: '2026-06-19T09:45Z', end: '2026-06-19T10:00Z', minutes: 15
  }])
})

test('checks same-resource overlaps without mixing named and unnamed resources', () => {
  const first = booking('first', '09:00', '12:00')
  const second = booking('second', '09:30', '10:00')
  const third = booking('third', '09:30', '11:00')
  const fourth = booking('fourth', '10:30', '11:00')
  assert.deepEqual(findConflicts([
    { ...first, resource: 'Studio' }, { ...second, resource: 'Desk' }, { ...third, resource: 'Studio' }, fourth
  ]), [['first', 'third']])
  const selected = [
    { ...first, resource: 'Studio' }, { ...second, resource: 'Desk' },
    { ...third, resource: 'Studio' }, { ...fourth, resource: 'Studio' }
  ]
  assert.deepEqual(findConflicts(selected, { resource: 'Studio' }),
    [['first', 'third'], ['first', 'fourth'], ['third', 'fourth']])
  assert.deepEqual(findConflicts(selected, { resource: 'Desk' }), [])
  assert.throws(() => findConflicts([{ ...first, resource: ' ' }]), /nonempty resource name/)
})

test('finds gaps after merging bookings and clipping to the requested window', () => {
  const rows = [
    booking('early', '07:30', '09:30'),
    booking('nested', '08:30', '09:00'),
    booking('handoff', '09:30', '10:00'),
    booking('late', '11:00', '12:30')
  ]
  const window = { start: '2026-06-19T08:00Z', end: '2026-06-19T12:00Z' }
  assert.deepEqual(findOpenTimes(rows, window.start, window.end), [
    { start: '2026-06-19T10:00Z', end: '2026-06-19T11:00Z' }
  ])
  assert.deepEqual(findOpenTimes([], window.start, window.end), [window])
  assert.throws(() => findOpenTimes([], window.end, window.start), /Window end/)
})

test('finds slots that fit a duration for the selected resource', () => {
  const rows = [
    { ...booking('one', '09:20', '10:00'), resource: 'Studio' },
    { ...booking('two', '10:00', '11:00'), resource: 'Desk' }
  ]
  const from = '2026-06-19T09:00Z'
  const until = '2026-06-19T11:00Z'
  assert.deepEqual(findOpenTimes(rows, from, until, { resource: 'Studio', minMinutes: 60 }), [
    { start: '2026-06-19T10:00Z', end: until }
  ])
  assert.deepEqual(findOpenTimes(rows, from, until, { minMinutes: 60 }), [])
  assert.throws(() => findOpenTimes(rows, from, until, { minMinutes: 0 }), /positive integer/)
})

test('applies turnaround time to bookings ending before or inside the window', () => {
  const rows = [booking('before', '08:00', '08:55'), booking('inside', '10:00', '10:40')]
  const from = '2026-06-19T09:00Z'
  const until = '2026-06-19T11:00Z'
  assert.deepEqual(findOpenTimes(rows, from, until, { bufferMinutes: 20 }), [
    { start: '2026-06-19T09:15Z', end: '2026-06-19T10:00Z' }
  ])
  assert.throws(() => findOpenTimes(rows, from, until, { bufferMinutes: -1 }), /nonnegative integer/)
})

test('suggests a slot of exactly the requested duration after a short gap', () => {
  const rows = [booking('one', '09:10', '10:00')]
  const from = '2026-06-19T09:00Z'
  const until = '2026-06-19T11:00Z'
  assert.deepEqual(findFirstSlot(rows, from, until, 30), { start: '2026-06-19T10:00Z', end: '2026-06-19T10:30Z' })
  assert.equal(findFirstSlot(rows, from, until, 61), null)
})

test('counts overlapping reservations once and clips them to the window', () => {
  const rows = [booking('one', '08:30', '09:30'), booking('two', '09:15', '10:00')]
  const from = '2026-06-19T09:00Z'
  const until = '2026-06-19T11:00Z'
  assert.deepEqual(measureUtilization(rows, from, until), { windowMinutes: 120, openMinutes: 60, occupiedMinutes: 60 })
  assert.deepEqual(measureUtilization(rows, from, until, { bufferMinutes: 5 }),
    { windowMinutes: 120, openMinutes: 55, occupiedMinutes: 65 })
})

test('imports JSON Lines and reports malformed records with physical line numbers', () => {
  const cli = fileURLToPath(new URL('./check.mjs', import.meta.url))
  const input = JSON.stringify(booking('one', '09:00', '10:00')) + '\r\n\r\n'
  const run = source => spawnSync(process.execPath, [cli, '--jsonl', '-'], { input: source, encoding: 'utf8' })
  const valid = run(input + JSON.stringify(booking('two', '09:45', '11:00')))
  assert.equal(valid.status, 0, valid.stderr)
  assert.deepEqual(JSON.parse(valid.stdout).conflicts, [['one', 'two']])
  const invalid = run(input + '{')
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /Invalid JSON on line 3/)
})

test('shows grouped help without reading the input file', () => {
  const cli = fileURLToPath(new URL('./check.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [cli, '-h', 'missing.json'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Conflict mode/)
  assert.match(result.stdout, /--slot-minutes/)
})

test('signals conflicts without hiding the report and keeps input errors distinct', () => {
  const cli = fileURLToPath(new URL('./check.mjs', import.meta.url))
  const rows = [booking('one', '09:00', '10:00'), booking('two', '09:30', '11:00')]
  const run = input => spawnSync(process.execPath, [cli, '--fail-on-conflict', '-'], { input, encoding: 'utf8' })
  const conflict = run(JSON.stringify(rows))
  assert.equal(conflict.status, 2)
  assert.deepEqual(JSON.parse(conflict.stdout).conflicts, [['one', 'two']])
  assert.equal(run('[]').status, 0)
  assert.equal(run('{').status, 1)
})

test('reads a booking array from standard input without a temporary file', () => {
  const cli = fileURLToPath(new URL('./check.mjs', import.meta.url))
  const rows = [booking('one', '09:00', '10:00'), booking('two', '09:45', '11:00')]
  const result = spawnSync(process.execPath, [cli, '-'], { input: JSON.stringify(rows), encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), { conflicts: [['one', 'two']] })
})

test('reports separate occupancy for named and unnamed resources', () => {
  const from = '2026-06-19T09:00Z'
  const until = '2026-06-19T11:00Z'
  const rows = [
    { ...booking('studio', '09:00', '10:00'), resource: 'Studio' },
    booking('default', '09:15', '09:45'),
    { ...booking('desk', '11:00', '12:00'), resource: 'Desk' }
  ]
  assert.deepEqual(measureResourceUtilization(rows, from, until).map(({ resource, occupiedMinutes }) => [resource, occupiedMinutes]),
    [['Studio', 60], [null, 30], ['Desk', 0]])
  assert.deepEqual(measureResourceUtilization([], from, until), [])
})

test('merges buffered bookings and clips occupied intervals to window boundaries', () => {
  const rows = [booking('one', '08:30', '09:20'), booking('two', '09:25', '10:00'), booking('three', '10:55', '11:30')]
  const from = '2026-06-19T09:00Z'
  const until = '2026-06-19T11:00Z'
  assert.deepEqual(findBusyTimes(rows, from, until, { bufferMinutes: 5 }), [
    { start: from, end: '2026-06-19T10:05Z' },
    { start: '2026-06-19T10:55Z', end: until }
  ])
  assert.deepEqual(findBusyTimes([], from, until), [])
})

test('normalizes offset bookings and window boundaries before comparing them', () => {
  const rows = [{ id: 'local', start: '2026-06-19T10:00+01:00', end: '2026-06-19T11:00+01:00' }]
  assert.deepEqual(findBusyTimes(rows, '2026-06-19T06:30-03:00', '2026-06-19T07:30-03:00'), [
    { start: '2026-06-19T09:30Z', end: '2026-06-19T10:00Z' }
  ])
  assert.throws(() => findConflicts([{ ...rows[0], start: '2026-02-30T10:00+01:00' }]), /valid timestamp/)
  assert.throws(() => findConflicts([{ ...rows[0], start: '2026-06-19T10:00+01:60' }]), /valid timestamp/)
})

test('limits conflict results to the selected booking and rejects unknown IDs', () => {
  const rows = [
    booking('earlier', '09:00', '10:15'),
    booking('target', '09:40', '10:00'),
    booking('later', '09:55', '11:00'),
    { ...booking('elsewhere', '09:00', '10:30'), resource: 'Desk' }
  ]
  assert.deepEqual(findConflicts(rows, { bookingId: 'target' }), [['earlier', 'target'], ['target', 'later']])
  assert.throws(() => findConflicts(rows, { bookingId: 'missing' }), /Unknown booking ID/)
})

test('checks a proposed booking against stdin and ignores unrelated conflicts', t => {
  const cli = fileURLToPath(new URL('./check.mjs', import.meta.url))
  const dir = mkdtempSync(join(tmpdir(), 'booking-candidate-'))
  const candidate = join(dir, 'candidate.json')
  t.after(() => {
    rmSync(candidate, { force: true })
    rmdirSync(dir)
  })
  const rows = [booking('first', '09:00', '10:00'), booking('second', '09:15', '09:40')]
  const run = (...flags) => spawnSync(process.execPath, [cli, '--candidate', candidate, ...flags, '-'],
    { input: JSON.stringify(rows), encoding: 'utf8' })
  writeFileSync(candidate, JSON.stringify(booking('proposed', '09:45', '10:30')))
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout).conflicts, [['first', 'proposed']])
  writeFileSync(candidate, JSON.stringify(rows[0]))
  assert.match(run().stderr, /Duplicate booking ID/)
  writeFileSync(candidate, JSON.stringify(booking('first', '10:00', '11:00')))
  const moved = run('--reschedule')
  assert.equal(moved.status, 0, moved.stderr)
  assert.deepEqual(JSON.parse(moved.stdout).conflicts, [])
  writeFileSync(candidate, JSON.stringify(booking('missing', '10:00', '11:00')))
  assert.match(run('--reschedule').stderr, /Unknown booking ID/)
})

test('normalizes UTC offsets and emits a schedule that the checker can read again', () => {
  const rows = [
    { ...booking('later', '11:00', '12:00'), resource: 'Desk' },
    { id: 'earlier', start: '2026-06-19T12:00+03:00', end: '2026-06-19T13:00+03:00', resource: 'Desk' },
    booking('other', '08:00', '09:00')
  ]
  const result = normalizeSchedule(rows, { resource: 'Desk' })
  assert.deepEqual(result, [
    { ...booking('earlier', '09:00', '10:00'), resource: 'Desk' }, rows[0]
  ])
  assert.deepEqual(findConflicts(result), [])
  assert.deepEqual(normalizeSchedule(rows, { resource: 'missing' }), [])
})

test('can suggest a new slot that overlaps the old time of the booking being moved', () => {
  const cli = fileURLToPath(new URL('./check.mjs', import.meta.url))
  const rows = [booking('fixed', '09:00', '09:45'), booking('moving', '10:00', '10:30')]
  const from = '2026-06-19T09:00Z'
  const until = '2026-06-19T11:00Z'
  const run = id => spawnSync(process.execPath, [cli, '--from', from, '--until', until, '--slot-minutes', '45', '--ignore-booking', id, '-'],
    { input: JSON.stringify(rows), encoding: 'utf8' })
  const result = run('moving')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout).slot, { start: '2026-06-19T09:45Z', end: '2026-06-19T10:30Z' })
  assert.match(run('missing').stderr, /Unknown booking ID/)
})

test('skips a gap when grid alignment leaves too little time', () => {
  const rows = [booking('one', '09:30', '10:05')]
  const from = '2026-06-19T09:02Z'
  const until = '2026-06-19T11:00Z'
  assert.deepEqual(findFirstSlot(rows, from, until, 20, { stepMinutes: 15 }),
    { start: '2026-06-19T10:15Z', end: '2026-06-19T10:35Z' })
  assert.throws(() => findFirstSlot(rows, from, until, 20, { stepMinutes: 7 }), /divides 1440/)
})

test('returns bounded aligned alternatives across successive open intervals', () => {
  const rows = [booking('middle', '09:45', '10:05')]
  const from = '2026-06-19T09:00Z'
  const until = '2026-06-19T11:00Z'
  assert.deepEqual(findSlots(rows, from, until, 30, { stepMinutes: 15, limit: 3 }), [
    { start: '2026-06-19T09:00Z', end: '2026-06-19T09:30Z' },
    { start: '2026-06-19T09:15Z', end: '2026-06-19T09:45Z' },
    { start: '2026-06-19T10:15Z', end: '2026-06-19T10:45Z' }
  ])
  assert.deepEqual(findSlots(rows, from, until, 60, { limit: 3 }), [])
  assert.throws(() => findSlots(rows, from, until, 30, { limit: 1001 }), /1 to 1000/)
})

test('suggests non-overlapping slots with turnaround time inside each gap', () => {
  const from = '2026-06-19T09:00Z'
  const until = '2026-06-19T10:20Z'
  assert.deepEqual(findSlots([], from, until, 25, {
    stepMinutes: 15, limit: 3, bufferMinutes: 10, nonOverlapping: true
  }), [
    { start: from, end: '2026-06-19T09:25Z' },
    { start: '2026-06-19T09:45Z', end: '2026-06-19T10:10Z' }
  ])
})

test('compares named resources and keeps a null slot for a fully booked resource', () => {
  const from = '2026-06-19T09:00Z'
  const until = '2026-06-19T11:00Z'
  const rows = [
    { ...booking('studio', '09:00', '11:00'), resource: 'Studio' },
    { ...booking('desk', '09:00', '09:50'), resource: 'Desk' },
    booking('unnamed', '09:00', '11:00')
  ]
  assert.deepEqual(compareResourceSlots(rows, from, until, 45, { stepMinutes: 15 }), [
    { resource: 'Desk', slot: { start: '2026-06-19T10:00Z', end: '2026-06-19T10:45Z' } },
    { resource: 'Studio', slot: null }
  ])
})

test('finds the latest aligned alternatives across separate gaps', () => {
  const rows = [booking('middle', '09:45', '10:35')]
  const from = '2026-06-19T09:00Z'
  const until = '2026-06-19T11:00Z'
  assert.deepEqual(findSlots(rows, from, until, 20, { stepMinutes: 15, limit: 2, latest: true }), [
    { start: '2026-06-19T09:15Z', end: '2026-06-19T09:35Z' },
    { start: from, end: '2026-06-19T09:20Z' }
  ])
})

test('rejects duplicate IDs, impossible dates and zero-length bookings', () => {
  const row = booking('first', '09:00', '10:00')
  assert.throws(() => findConflicts([row, row]), /Booking 2: Duplicate/)
  assert.throws(() => findConflicts([{ ...row, start: '2026-02-30T09:00Z' }]), /valid timestamp/)
  assert.throws(() => findConflicts([{ ...row, end: row.start }]), /end must follow/)
})
