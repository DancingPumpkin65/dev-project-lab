import { verifySnapshot } from './snapshot.mjs'

const rows = document.querySelector('#items')
const status = document.querySelector('#status')
const refresh = document.querySelector('#refresh')
const form = document.querySelector('#search-form')
const search = document.querySelector('#search')
const sort = document.querySelector('#sort')
const nameHeading = document.querySelector('#item-name')
const previous = document.querySelector('#previous')
const next = document.querySelector('#next')

const pageSize = 25
let query = ''
let offset = 0
let sortOrder = ''
let loading = false

async function loadInventory() {
  if (loading) return
  loading = true
  refresh.disabled = previous.disabled = next.disabled = true
  status.textContent = 'Loading inventory…'
  try {
    let page
    while (true) {
      const params = new URLSearchParams({ limit: pageSize, offset })
      if (query) params.set('q', query)
      if (sortOrder) params.set('sort', sortOrder)
      const response = await fetch('/api/v1/items?' + params)
      if (!response.ok) throw new Error('Inventory request failed')
      page = await response.json()
      if (page.total === 0 || offset < page.total) break
      offset = Math.floor((page.total - 1) / pageSize) * pageSize
    }
    const { items, total } = page
    rows.replaceChildren(...items.map(item => {
      const row = document.createElement('tr')
      for (const value of [item.name, item.id]) {
        const cell = document.createElement('td')
        cell.textContent = value
        row.append(cell)
      }
      return row
    }))
    status.textContent = total === 0
      ? (query ? 'No items match your search.' : 'No items yet.')
      : `Showing ${offset + 1}–${offset + items.length} of ${total} items.`
    if (sortOrder) nameHeading.setAttribute('aria-sort', sortOrder === 'name' ? 'ascending' : 'descending')
    else nameHeading.removeAttribute('aria-sort')
    previous.disabled = offset === 0 || total === 0
    next.disabled = offset + items.length >= total
  } catch {
    rows.replaceChildren()
    status.textContent = 'Unable to load inventory. Use Refresh to try again.'
  } finally {
    loading = false
    refresh.disabled = false
  }
}

form.addEventListener('submit', event => {
  event.preventDefault()
  if (loading) return
  query = search.value.trim()
  sortOrder = sort.value
  offset = 0
  loadInventory()
})

previous.addEventListener('click', () => {
  if (loading || previous.disabled) return
  offset = Math.max(0, offset - pageSize)
  loadInventory()
})

next.addEventListener('click', () => {
  if (loading || next.disabled) return
  offset += pageSize
  loadInventory()
})

refresh.addEventListener('click', loadInventory)
loadInventory()

const download = document.querySelector('#snapshot-download')
const snapshotStatus = document.querySelector('#snapshot-status')
download.addEventListener('click', async () => {
  if (!globalThis.crypto?.subtle) {
    snapshotStatus.textContent = 'Verified downloads require HTTPS or localhost.'
    return
  }
  download.disabled = true
  snapshotStatus.textContent = 'Preparing backup…'
  try {
    const response = await fetch('/api/v1/inventory/export', { cache: 'no-store' })
    if (!response.ok) throw new Error('Unable to download the backup. Try again.')
    const bytes = await response.arrayBuffer()
    await verifySnapshot(bytes, response.headers.get('Content-Digest'))
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'inventory.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
    snapshotStatus.textContent = 'Verified backup download started.'
  } catch (error) {
    snapshotStatus.textContent = error.message
  } finally {
    download.disabled = false
  }
})
