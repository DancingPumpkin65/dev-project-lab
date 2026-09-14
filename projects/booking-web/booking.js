const form = document.querySelector('#booking-form')
const rows = document.querySelector('#bookings')
const template = document.querySelector('#booking-row')
const add = document.querySelector('#add-booking')
const mode = document.querySelector('#mode')
const availability = document.querySelector('#window')
const status = document.querySelector('#status')
const results = document.querySelector('#results')
const submit = document.querySelector('#run-report')

function addBooking(focus = true) {
  const row = template.content.firstElementChild.cloneNode(true)
  row.querySelector('.remove').addEventListener('click', () => {
    row.remove()
    add.disabled = false
    add.focus()
  })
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
  const windowFields = mode.value === 'open' ? Object.fromEntries(new FormData(form)) : {}
  submit.disabled = true
  status.textContent = 'Checking bookings…'
  results.replaceChildren()
  try {
    const response = await fetch('/api/v1/bookings/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookings, ...windowFields })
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

addBooking(false)
updateMode()
