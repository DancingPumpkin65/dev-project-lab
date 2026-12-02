const form = document.querySelector('#converter')
const controls = document.querySelector('#controls')
const family = document.querySelector('#family')
const value = document.querySelector('#value')
const from = document.querySelector('#from')
const to = document.querySelector('#to')
const result = document.querySelector('#result')
let catalog
let targetRequest = 0
const submit = form.querySelector('button[type=submit]')

function updateUnits() {
  const units = catalog[family.value]
  from.replaceChildren(...units.map(unit => new Option(unit, unit)))
  loadTargets()
}

async function loadTargets() {
  const request = ++targetRequest
  const source = from.value
  const previous = to.value
  to.disabled = submit.disabled = true
  to.replaceChildren()
  result.textContent = 'Loading compatible units…'
  try {
    const params = new URLSearchParams({ from: source })
    const response = await fetch('/api/v1/conversions/targets?' + params)
    if (!response.ok) throw new Error('Could not load compatible units.')
    const { targets } = await response.json()
    if (request !== targetRequest) return
    to.replaceChildren(...targets.map(unit => new Option(unit, unit)))
    to.value = targets.includes(previous) ? previous : targets.find(unit => unit !== source) ?? source
    to.disabled = submit.disabled = false
    result.textContent = ''
  } catch {
    if (request === targetRequest) result.textContent = 'Could not load compatible units. Change the source or refresh.'
  }
}

async function loadCatalog() {
  result.textContent = 'Loading units…'
  try {
    const response = await fetch('/api/v1/conversions/units')
    if (!response.ok) throw new Error('Could not load units.')
    catalog = await response.json()
    family.replaceChildren(...Object.keys(catalog).map(name => {
      const label = name.replace(/([a-z])([A-Z])/g, '$1 $2')
      return new Option(label.charAt(0).toUpperCase() + label.slice(1), name)
    }))
    if (Object.hasOwn(catalog, 'length')) family.value = 'length'
    updateUnits()
    controls.disabled = false
  } catch {
    result.textContent = 'Could not load units. Refresh the page to retry.'
  }
}

family.addEventListener('change', updateUnits)
from.addEventListener('change', loadTargets)
form.addEventListener('submit', async event => {
  event.preventDefault()
  if (controls.disabled || submit.disabled) return
  controls.disabled = true
  result.textContent = 'Converting…'
  try {
    const response = await fetch('/api/v1/conversions/convert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: value.valueAsNumber, from: from.value, to: to.value })
    })
    const data = await response.json()
    result.textContent = response.ok ? `${data.result} ${data.to}` : data.error
  } catch {
    result.textContent = 'Could not complete the conversion. Try again.'
  } finally {
    controls.disabled = false
  }
})

loadCatalog()
