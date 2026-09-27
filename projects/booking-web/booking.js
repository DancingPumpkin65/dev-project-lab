const form = document.querySelector('#booking-form')
const rows = document.querySelector('#bookings')
const template = document.querySelector('#booking-row')
const add = document.querySelector('#add-booking')
const mode = document.querySelector('#mode')
const availability = document.querySelector('#window')
const resourceFilter = document.querySelector('#report-resource')
const status = document.querySelector('#status')
const results = document.querySelector('#results')
const fileInput = document.querySelector('#booking-file')
const fileStatus = document.querySelector('#file-status')
const submit = document.querySelector('#run-report')

function addBooking(focus = true, booking = {}) {
  const row = template.content.firstElementChild.cloneNode(true)
  row.querySelector('.remove').addEventListener('click', () => {
    row.remove()
    add.disabled = false
    add.focus()
  })
  for (const input of row.querySelectorAll('input')) input.value = booking[input.name] ?? ''
  rows.append(row)
  add.disabled = rows.children.length >= 200
  if (focus) row.querySelector('[name=id]').focus()
}

function updateMode() {
  availability.hidden = availability.disabled = mode.value !== 'open'
}

add.addEventListener('click', () => addBooking())
mode.addEventListener('change', updateMode)

form.addEventListener('submit', async event => {
  event.preventDefault()
  if (submit.disabled) return
  const bookings = [...rows.children].map(row => {
    const booking = {}
    for (const input of row.querySelectorAll('input')) {
      if (input.name !== 'resource' || input.value.trim()) booking[input.name] = input.value.trim()
    }
    return booking
  })
  const resource = resourceFilter.value.trim()
  const filters = resource ? { resource } : {}
  if (mode.value === 'open') {
    filters.from = availability.querySelector('[name=from]').value.trim()
    filters.until = availability.querySelector('[name=until]').value.trim()
    const minimum = availability.querySelector('[name=minimum]').value
    const buffer = availability.querySelector('[name=buffer]').value
    if (minimum !== '') filters.minMinutes = Number(minimum)
    if (buffer !== '') filters.bufferMinutes = Number(buffer)
  }
  submit.disabled = true
  status.textContent = 'Checking bookings…'
  results.replaceChildren()
  try {
    const response = await fetch('/api/v1/bookings/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookings, ...filters })
    })
    const report = await response.json()
    if (!response.ok) throw new Error(report.error || 'Unable to check bookings.')
    const entries = report.conflicts ?? report.open
    status.textContent = report.conflicts
      ? (entries.length ? `${entries.length} conflict(s).` : 'No overlaps found.')
      : (entries.length ? `${entries.length} open interval(s).` : 'No open time in this window.')
    for (const entry of entries) {
      const item = document.createElement('li')
      const bookingNames = entry.ids ? `${entry.ids.join(' and ')}${entry.resource ? ` (${entry.resource})` : ''} · ` : ''
      item.textContent = `${bookingNames}${entry.start} to ${entry.end}`
      results.append(item)
    }
  } catch (error) {
    status.textContent = error.message || 'Unable to check bookings.'
  } finally {
    submit.disabled = false
  }
})

fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0]
  if (!file) return
  try {
    if (file.size > 100 * 1024) throw new Error('Choose a JSON file no larger than 100 KB.')
    const bookings = JSON.parse((await file.text()).replace(/^\uFEFF/, ''))
    if (fileInput.files[0] !== file) return
    const fields = { id: 120, resource: 120, start: 22, end: 22 }
    if (!Array.isArray(bookings) || bookings.length > 200 || bookings.some(booking =>
      !booking || Object.entries(fields).some(([key, max]) =>
        (key !== 'resource' || booking[key] !== undefined) &&
        (typeof booking[key] !== 'string' || !booking[key].trim() || booking[key].length > max)))) {
      throw new Error('Choose a JSON array of up to 200 bookings with text IDs, start times, and end times.')
    }
    rows.replaceChildren()
    add.disabled = false
    for (const booking of bookings) addBooking(false, booking)
    results.replaceChildren()
    status.textContent = ''
    fileStatus.textContent = `Loaded ${bookings.length} booking(s).`
  } catch (error) {
    if (fileInput.files[0] === file) fileStatus.textContent = error.message
  }
})

addBooking(false)
updateMode()
