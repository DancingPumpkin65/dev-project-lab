import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

function parseTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/.test(value)) {
    throw new Error('Use a UTC timestamp in YYYY-MM-DDTHH:mmZ format')
  }
  const time = Date.parse(value)
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 16) + 'Z' !== value) {
    throw new Error('Use a valid UTC timestamp')
  }
  return time
}

function sortedBookings(rows) {
  if (!Array.isArray(rows)) throw new Error('Expected a JSON array of bookings')
  const seen = new Set()
  return rows.map((row, index) => {
    try {
      if (typeof row?.id !== 'string' || !row.id.trim()) throw new Error('Expected a nonempty booking ID')
      if (seen.has(row.id)) throw new Error('Duplicate booking ID')
      const start = parseTime(row.start)
      const end = parseTime(row.end)
      if (end <= start) throw new Error('Booking end must follow its start')
      seen.add(row.id)
      return { id: row.id, start, end }
    } catch (error) {
      throw new Error(`Booking ${index + 1}: ${error.message}`, { cause: error })
    }
  }).sort((left, right) => left.start - right.start)
}

export function findConflicts(rows) {
  let active = []
  const conflicts = []
  for (const booking of sortedBookings(rows)) {
    active = active.filter(other => other.end > booking.start)
    for (const other of active) {
      conflicts.push([other.id, booking.id])
    }
    active.push(booking)
  }
  return conflicts
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [file, ...extra] = process.argv.slice(2)
    if (!file || extra.length) throw new Error('Usage: node check.mjs FILE')
    const rows = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
    console.log(JSON.stringify({ conflicts: findConflicts(rows) }, null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
