import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { text } from 'node:stream/consumers'
import { parseArgs } from 'node:util'

function parseTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw new Error('Use a timestamp in YYYY-MM-DDTHH:mm format with Z or an explicit UTC offset')
  }
  const wallTime = value.slice(0, 16) + 'Z'
  const wall = Date.parse(wallTime)
  const time = Date.parse(value)
  if (!Number.isFinite(wall) || formatTime(wall) !== wallTime || !Number.isFinite(time)
    || new Date(time).toISOString().length !== 24) {
    throw new Error('Use a valid timestamp with a UTC offset and a four-digit UTC year')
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
      const resource = row.resource
      if (resource !== undefined && (typeof resource !== 'string' || !resource.trim())) {
        throw new Error('Expected a nonempty resource name')
      }
      const start = parseTime(row.start)
      const end = parseTime(row.end)
      if (end <= start) throw new Error('Booking end must follow its start')
      seen.add(row.id)
      return { id: row.id, resource, start, end }
    } catch (error) {
      throw new Error(`Booking ${index + 1}: ${error.message}`, { cause: error })
    }
  }).sort((left, right) => left.start - right.start)
}

function formatTime(time) {
  return new Date(time).toISOString().slice(0, 16) + 'Z'
}

export function normalizeSchedule(rows, { resource } = {}) {
  return sortedBookings(rows)
    .filter(booking => resource === undefined || booking.resource === resource)
    .map(booking => ({
      id: booking.id,
      start: formatTime(booking.start),
      end: formatTime(booking.end),
      ...(booking.resource !== undefined && { resource: booking.resource })
    }))
}

export function findConflicts(rows, { details = false, resource, bookingId } = {}) {
  const activeByResource = new Map()
  const conflicts = []
  const bookings = sortedBookings(rows)
  const selected = bookingId === undefined ? undefined : bookings.find(booking => booking.id === bookingId)
  if (bookingId !== undefined && !selected) throw new Error(`Unknown booking ID: ${bookingId}`)
  for (const booking of bookings) {
    if (selected && (booking.resource !== selected.resource || booking.end <= selected.start || booking.start >= selected.end)) continue
    if (resource !== undefined && booking.resource !== resource) continue
    const active = (activeByResource.get(booking.resource) ?? []).filter(other => other.end > booking.start)
    const candidates = selected && booking !== selected ? active.filter(other => other === selected) : active
    for (const other of candidates) {
      const ids = [other.id, booking.id]
      if (details) {
        const end = Math.min(other.end, booking.end)
        conflicts.push({ ids, resource: booking.resource ?? null, start: formatTime(booking.start),
          end: formatTime(end), minutes: (end - booking.start) / 60000 })
      } else conflicts.push(ids)
    }
    active.push(booking)
    activeByResource.set(booking.resource, active)
  }
  return conflicts
}

export function findOpenTimes(rows, from, until, { resource, minMinutes = 1, bufferMinutes = 0, ignoreBookingId } = {}) {
  const start = parseTime(from)
  const end = parseTime(until)
  if (end <= start) throw new Error('Window end must follow its start')
  if (!Number.isSafeInteger(minMinutes) || minMinutes < 1) throw new Error('Minimum minutes must be a positive integer')
  if (!Number.isSafeInteger(bufferMinutes) || bufferMinutes < 0) throw new Error('Buffer minutes must be a nonnegative integer')
  let bookings = sortedBookings(rows)
  if (ignoreBookingId !== undefined) {
    const remaining = bookings.filter(booking => booking.id !== ignoreBookingId)
    if (remaining.length === bookings.length) throw new Error(`Unknown booking ID: ${ignoreBookingId}`)
    bookings = remaining
  }
  return openIntervals(bookings, start, end, { resource, minMinutes, bufferMinutes })
}

function openIntervals(bookings, start, end, { resource, minMinutes = 1, bufferMinutes = 0 } = {}) {
  const gaps = []
  let cursor = start
  for (const booking of bookings) {
    if (booking.start >= end) break
    if (resource !== undefined && booking.resource !== resource) continue
    const blockedUntil = Math.min(end, booking.end + bufferMinutes * 60000)
    if (blockedUntil <= cursor) continue
    if (booking.start > cursor) gaps.push([cursor, booking.start])
    cursor = blockedUntil
  }
  if (cursor < end) gaps.push([cursor, end])
  return gaps.filter(([start, end]) => (end - start) / 60000 >= minMinutes).map(([start, end]) => ({
    start: formatTime(start),
    end: formatTime(end)
  }))
}

export function findBusyTimes(rows, from, until, { resource, bufferMinutes } = {}) {
  const open = findOpenTimes(rows, from, until, { resource, bufferMinutes })
  const busy = []
  const end = formatTime(parseTime(until))
  let cursor = formatTime(parseTime(from))
  for (const gap of open) {
    if (cursor < gap.start) busy.push({ start: cursor, end: gap.start })
    cursor = gap.end
  }
  if (cursor < end) busy.push({ start: cursor, end })
  return busy
}

export function findFirstSlot(rows, from, until, minutes, options) {
  return findSlots(rows, from, until, minutes, { ...options, limit: 1 })[0] ?? null
}

export function compareResourceSlots(rows, from, until, minutes, { bufferMinutes, stepMinutes } = {}) {
  const groups = new Map()
  for (const booking of normalizeSchedule(rows)) {
    if (booking.resource === undefined) continue
    if (!groups.has(booking.resource)) groups.set(booking.resource, [])
    groups.get(booking.resource).push(booking)
  }
  const options = { bufferMinutes, stepMinutes }
  if (!groups.size) findFirstSlot([], from, until, minutes, options)
  return [...groups.keys()].sort().map(resource => ({
    resource,
    slot: findFirstSlot(groups.get(resource), from, until, minutes, options)
  }))
}

export function findSlots(rows, from, until, minutes, { resource, bufferMinutes, ignoreBookingId, stepMinutes = 1, limit = 1, nonOverlapping = false, latest = false } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
    throw new Error('Slot limit must be an integer from 1 to 1000')
  }
  if (!Number.isSafeInteger(stepMinutes) || stepMinutes < 1 || 1440 % stepMinutes !== 0) {
    throw new Error('Slot step must be a positive whole number of minutes that divides 1440')
  }
  const step = stepMinutes * 60000
  const gaps = findOpenTimes(rows, from, until, { resource, minMinutes: minutes, bufferMinutes, ignoreBookingId })
  const slots = []
  const duration = minutes * 60000
  const reserved = nonOverlapping ? duration + (bufferMinutes ?? 0) * 60000 : duration
  const increment = nonOverlapping ? Math.ceil(reserved / step) * step : step
  if (latest) gaps.reverse()
  for (const gap of gaps) {
    const first = Math.ceil(parseTime(gap.start) / step) * step
    const last = Math.floor((parseTime(gap.end) - reserved) / step) * step
    let start = latest ? last : first
    while (start >= first && start <= last) {
      slots.push({ start: formatTime(start), end: formatTime(start + duration) })
      if (slots.length === limit) return slots
      start += latest ? -increment : increment
    }
  }
  return slots
}

export function measureUtilization(rows, from, until, { resource, bufferMinutes } = {}) {
  const gaps = findOpenTimes(rows, from, until, { resource, bufferMinutes })
  return summarizeWindow(gaps, parseTime(from), parseTime(until))
}

function summarizeWindow(gaps, start, end) {
  const windowMinutes = (end - start) / 60000
  const openMinutes = gaps.reduce((sum, gap) => sum + (parseTime(gap.end) - parseTime(gap.start)) / 60000, 0)
  return { windowMinutes, openMinutes, occupiedMinutes: windowMinutes - openMinutes }
}

export function measureResourceUtilization(rows, from, until, { bufferMinutes = 0 } = {}) {
  const start = parseTime(from)
  const end = parseTime(until)
  if (end <= start) throw new Error('Window end must follow its start')
  if (!Number.isSafeInteger(bufferMinutes) || bufferMinutes < 0) throw new Error('Buffer minutes must be a nonnegative integer')
  const groups = new Map()
  for (const booking of sortedBookings(rows)) {
    if (!groups.has(booking.resource)) groups.set(booking.resource, [])
    groups.get(booking.resource).push(booking)
  }
  return [...groups].map(([resource, bookings]) => ({
    resource: resource ?? null,
    ...summarizeWindow(openIntervals(bookings, start, end, { bufferMinutes }), start, end)
  }))
}

function parseBookings(source, jsonl) {
  const content = source.replace(/^\uFEFF/, '')
  if (!jsonl) return JSON.parse(content)
  const bookings = []
  for (const [index, line] of content.split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    try {
      bookings.push(JSON.parse(line))
    } catch (error) {
      throw new Error(`Invalid JSON on line ${index + 1}`, { cause: error })
    }
  }
  return bookings
}

const usage = 'Usage: node check.mjs [options] (FILE | -)'
const help = `${usage}

Input
  --jsonl                 Read one booking per line
  -h, --help              Show this help
  FILE or -               Read a file or standard input

Conflict mode (default)
  --details               Include the overlap times and duration
  --fail-on-conflict      Return status 2 for conflicts
  --booking ID            Show conflicts involving just this booking
  --candidate FILE        Check a proposed booking from a JSON object file
  --reschedule            Replace the existing booking with the candidate ID in the preview

Window mode
  --from START --until END   Set bounds with Z or an explicit UTC offset
  --min-minutes N            Keep openings of at least N minutes
  --slot-minutes N           Suggest the first slot of exactly N minutes
  --ignore-booking ID        Remove an existing booking from the slot search
  --step-minutes N           Align slot starts to a UTC minute grid
  --limit-slots N            Return up to N alternative starts (1 to 1000)
  --non-overlapping          Return slots that can all be booked together
  --compare-resources        Return the earliest slot for each named resource
  --latest                   Search from the end of the window
  --buffer-minutes N         Block turnaround time after bookings
  --busy                     Show merged occupied intervals
  --utilization              Report open and occupied minutes
  --by-resource              Break utilization down by resource

Schedule export
  --normalize             Write a validated booking array sorted by UTC start

All modes
  --resource NAME         Select one named resource`

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values, positionals } = parseArgs({
      options: { help: { type: 'boolean', short: 'h' }, from: { type: 'string' }, until: { type: 'string' }, resource: { type: 'string' }, 'min-minutes': { type: 'string' }, 'slot-minutes': { type: 'string' }, 'buffer-minutes': { type: 'string' }, details: { type: 'boolean' }, busy: { type: 'boolean' }, utilization: { type: 'boolean' }, 'by-resource': { type: 'boolean' }, jsonl: { type: 'boolean' }, 'fail-on-conflict': { type: 'boolean' }, booking: { type: 'string' }, candidate: { type: 'string' }, reschedule: { type: 'boolean' }, normalize: { type: 'boolean' }, 'ignore-booking': { type: 'string' }, 'step-minutes': { type: 'string' }, 'limit-slots': { type: 'string' }, 'non-overlapping': { type: 'boolean' }, 'compare-resources': { type: 'boolean' }, latest: { type: 'boolean' } },
      allowPositionals: true
    })
    if (values.help) console.log(help)
    else await runReport(values, positionals)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

async function runReport(values, positionals) {
  if (positionals.length !== 1 || (values.from === undefined) !== (values.until === undefined)) {
    throw new Error(usage + '\nRun with --help for available options.')
  }
  if (values.from === undefined && (values['min-minutes'] !== undefined || values['slot-minutes'] !== undefined || values['buffer-minutes'] !== undefined || values.utilization || values.busy)) {
    throw new Error('Availability filters require --from and --until')
  }
  if (values.from !== undefined && values.details) throw new Error('--details requires conflict mode')
  if (values.from !== undefined && values['fail-on-conflict']) throw new Error('--fail-on-conflict requires conflict mode')
  if (values['by-resource'] && (!values.utilization || values.resource !== undefined)) {
    throw new Error('--by-resource requires --utilization without a resource filter')
  }
  if (values.from !== undefined && values.booking !== undefined) throw new Error('--booking requires conflict mode')
  if (values.candidate !== undefined && (values.from !== undefined || values.booking !== undefined || values.resource !== undefined)) {
    throw new Error('--candidate requires conflict mode without --booking or --resource')
  }
  if (values.reschedule && values.candidate === undefined) throw new Error('--reschedule requires --candidate')
  if (values.normalize && (values.from !== undefined || values.details || values['fail-on-conflict']
    || values.booking !== undefined || values.candidate !== undefined)) {
    throw new Error('--normalize is a standalone report mode')
  }
  const slot = values['slot-minutes']
  if (slot !== undefined && values['min-minutes'] !== undefined) throw new Error('Choose one duration option')
  const ignoreBookingId = values['ignore-booking']
  if (ignoreBookingId !== undefined && slot === undefined) throw new Error('--ignore-booking requires --slot-minutes')
  const step = values['step-minutes']
  if (step !== undefined && (slot === undefined || !/^[1-9]\d*$/.test(step))) {
    throw new Error('--step-minutes requires --slot-minutes and a positive integer')
  }
  const limit = values['limit-slots']
  if (limit !== undefined && (slot === undefined || !/^[1-9]\d*$/.test(limit))) {
    throw new Error('--limit-slots requires --slot-minutes and a positive integer')
  }
  if (values['non-overlapping'] && limit === undefined) throw new Error('--non-overlapping requires --limit-slots')
  const compareResources = values['compare-resources']
  if (compareResources && (slot === undefined || limit !== undefined || ignoreBookingId !== undefined || values.resource !== undefined)) {
    throw new Error('--compare-resources requires --slot-minutes without --limit-slots, --ignore-booking or --resource')
  }
  if (values.latest && (slot === undefined || compareResources)) throw new Error('--latest requires --slot-minutes without --compare-resources')
  const duration = slot ?? values['min-minutes']
  if (values.busy && (values.utilization || duration !== undefined)) {
    throw new Error('--busy cannot be combined with utilization or duration filters')
  }
  if (values.utilization && duration !== undefined) throw new Error('--utilization cannot be combined with duration filters')
  if (duration !== undefined && !/^[1-9]\d*$/.test(duration)) throw new Error('Minimum minutes must be a positive integer')
  const buffer = values['buffer-minutes']
  if (buffer !== undefined && !/^\d+$/.test(buffer)) throw new Error('Buffer minutes must be a nonnegative integer')
  const filters = { resource: values.resource, bufferMinutes: buffer === undefined ? 0 : Number(buffer) }
  const [file] = positionals
  const source = file === '-' ? await text(process.stdin) : await readFile(file, 'utf8')
  const rows = parseBookings(source, values.jsonl)
  if (values.normalize) {
    console.log(JSON.stringify(normalizeSchedule(rows, { resource: values.resource }), null, 2))
    return
  }
  let bookingId = values.booking
  if (values.candidate !== undefined) {
    if (!Array.isArray(rows)) throw new Error('Expected a JSON array of bookings')
    const candidate = parseBookings(await readFile(values.candidate, 'utf8'))
    if (typeof candidate?.id !== 'string' || !candidate.id.trim()) throw new Error('Expected a nonempty candidate booking ID')
    if (values.reschedule) {
      const index = rows.findIndex(row => row?.id === candidate.id)
      if (index === -1) throw new Error(`Unknown booking ID: ${candidate.id}`)
      rows[index] = candidate
    } else rows.push(candidate)
    bookingId = candidate.id
  }
  const slotOptions = { ...filters, ignoreBookingId, stepMinutes: step === undefined ? 1 : Number(step) }
  const report = values.from === undefined ? { conflicts: findConflicts(rows, { details: values.details, resource: values.resource, bookingId }) }
    : values.busy ? { busy: findBusyTimes(rows, values.from, values.until, filters) }
    : values.utilization ? (values['by-resource'] ? { resources: measureResourceUtilization(rows, values.from, values.until, filters) }
      : measureUtilization(rows, values.from, values.until, filters))
      : compareResources ? { resources: compareResourceSlots(rows, values.from, values.until, Number(slot), slotOptions) }
      : slot !== undefined ? (limit === undefined ? { slot: findSlots(rows, values.from, values.until, Number(slot), { ...slotOptions, latest: values.latest })[0] ?? null }
        : { slots: findSlots(rows, values.from, values.until, Number(slot), { ...slotOptions, limit: Number(limit), nonOverlapping: values['non-overlapping'], latest: values.latest }) })
      : { open: findOpenTimes(rows, values.from, values.until, { ...filters, minMinutes: duration === undefined ? 1 : Number(duration) }) }
  console.log(JSON.stringify(report, null, 2))
  if (values['fail-on-conflict'] && report.conflicts.length) process.exitCode = 2
}
