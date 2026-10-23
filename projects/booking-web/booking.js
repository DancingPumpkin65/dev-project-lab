const form = document.querySelector('#booking-form')
const rows = document.querySelector('#bookings')
const template = document.querySelector('#booking-row')
const add = document.querySelector('#add-booking')
const mode = document.querySelector('#mode')
const availability = document.querySelector('#window')
const durationInput = availability.querySelector('[name=minimum]')
const durationLabel = document.querySelector('#duration-label')
const resourceFilter = document.querySelector('#report-resource')
const groupOption = document.querySelector('#group-option')
const groupResources = document.querySelector('#group-resources')
const status = document.querySelector('#status')
const results = document.querySelector('#results')
const fileInput = document.querySelector('#booking-file')
const fileStatus = document.querySelector('#file-status')
const save = document.querySelector('#save-bookings')
const saveStatus = document.querySelector('#save-status')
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
  availability.hidden = availability.disabled = mode.value === 'conflicts'
  durationInput.disabled = mode.value === 'utilization'
  durationInput.closest('label').hidden = durationInput.disabled
  groupResources.disabled = groupOption.hidden = mode.value !== 'utilization'
  resourceFilter.disabled = !groupResources.disabled && groupResources.checked
  durationInput.required = mode.value === 'slots'
  durationLabel.textContent = durationInput.required ? 'Slot duration (minutes)' : 'Minimum open minutes'
}

add.addEventListener('click', () => addBooking())
mode.addEventListener('change', updateMode)
groupResources.addEventListener('change', updateMode)

function readBookings() {
  return [...rows.children].map(row => {
    const booking = {}
    for (const input of row.querySelectorAll('input')) {
      if (input.name !== 'resource' || input.value.trim()) booking[input.name] = input.value.trim()
    }
    return booking
  })
}

form.addEventListener('submit', async event => {
  event.preventDefault()
  if (submit.disabled) return
  const bookings = readBookings()
  const resource = resourceFilter.disabled ? '' : resourceFilter.value.trim()
  const filters = resource ? { resource } : {}
  if (mode.value !== 'conflicts') {
    filters.from = availability.querySelector('[name=from]').value.trim()
    filters.until = availability.querySelector('[name=until]').value.trim()
    const minimum = durationInput.value
    const buffer = availability.querySelector('[name=buffer]').value
    if (mode.value === 'utilization') {
      filters.utilization = true
      if (groupResources.checked) filters.byResource = true
    }
    else if (minimum !== '') filters[mode.value === 'slots' ? 'slotMinutes' : 'minMinutes'] = Number(minimum)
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
    if (report.resources) {
      status.textContent = report.resources.length ? 'Utilization by resource.' : 'No resources found in the bookings.'
      for (const { resource, occupiedMinutes, openMinutes } of report.resources) {
        const item = document.createElement('li')
        item.textContent = `${resource ?? 'Unnamed resource'}: ${occupiedMinutes} occupied, ${openMinutes} open minutes.`
        results.append(item)
      }
      return
    }
    if (report.utilization) {
      const { windowMinutes, openMinutes, occupiedMinutes } = report.utilization
      status.textContent = `${occupiedMinutes} occupied and ${openMinutes} open minutes out of ${windowMinutes}.`
      return
    }
    const entries = report.conflicts ?? report.slots ?? report.open
    status.textContent = report.conflicts
      ? (entries.length ? `${entries.length} conflict(s).` : 'No overlaps found.')
      : report.slots ? (entries.length ? `${entries.length} suggested slot(s).` : 'No slots fit that duration.')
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

save.addEventListener('click', async () => {
  if (save.disabled) return
  save.disabled = true
  saveStatus.textContent = 'Preparing bookings…'
  try {
    const response = await fetch('/api/v1/bookings/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookings: readBookings() })
    })
    if (!response.ok) throw new Error((await response.json()).error || 'Unable to save bookings.')
    const url = URL.createObjectURL(await response.blob())
    const link = document.createElement('a')
    link.href = url
    link.download = 'bookings.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
    saveStatus.textContent = 'Booking download started.'
  } catch (error) {
    saveStatus.textContent = error.message
  } finally {
    save.disabled = false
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
