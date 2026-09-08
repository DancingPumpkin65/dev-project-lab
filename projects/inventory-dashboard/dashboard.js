import { verifySnapshot } from './snapshot.mjs'
import { readView, writeView } from './view-state.mjs'

const rows = document.querySelector('#items')
const status = document.querySelector('#status')
const refresh = document.querySelector('#refresh')
const form = document.querySelector('#search-form')
const search = document.querySelector('#search')
const sort = document.querySelector('#sort')
const nameHeading = document.querySelector('#item-name')
const previous = document.querySelector('#previous')
const next = document.querySelector('#next')

const renameDialog = document.querySelector('#rename-dialog')
const renameForm = document.querySelector('#rename-form')
const renameName = document.querySelector('#rename-name')
const renameSave = document.querySelector('#rename-save')
const renameCancel = document.querySelector('#rename-cancel')
const renameError = document.querySelector('#rename-error')
const renameStatus = document.querySelector('#rename-status')
let renameItem

const pageSize = 25
let { query, sortOrder, offset } = readView(location.search, pageSize)
search.value = query
sort.value = sortOrder
let loading = false
let refreshPending = false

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
      if (page.total === 0) offset = 0
      if (page.total === 0 || offset < page.total) break
      offset = Math.floor((page.total - 1) / pageSize) * pageSize
    }
    const viewUrl = new URL(location.href)
    viewUrl.search = writeView({ query, sortOrder, offset })
    if (viewUrl.href !== location.href) history.replaceState(null, '', viewUrl)
    const { items, total } = page
    rows.replaceChildren(...items.map(item => {
      const row = document.createElement('tr')
      for (const value of [item.name, item.id]) {
        const cell = document.createElement('td')
        cell.textContent = value
        row.append(cell)
      }
      const actions = document.createElement('td')
      const rename = document.createElement('button')
      rename.type = 'button'
      rename.textContent = 'Rename'
      rename.setAttribute('aria-label', 'Rename ' + item.name)
      rename.addEventListener('click', () => {
        renameItem = item
        renameName.value = item.name
        renameError.textContent = ''
        renameDialog.showModal()
        renameName.select()
      })
      actions.append(rename)
      row.append(actions)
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
    if (refreshPending) {
      refreshPending = false
      loadInventory()
    }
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

const compareForm = document.querySelector('#compare-form')
const snapshotFile = document.querySelector('#snapshot-file')
const compareButton = document.querySelector('#compare-button')
const compareStatus = document.querySelector('#compare-status')
const changes = document.querySelector('#snapshot-changes')
const mergeSnapshot = document.querySelector('#merge-snapshot')
let comparedFile

function resetMerge() {
  comparedFile = undefined
  mergeSnapshot.hidden = mergeSnapshot.disabled = true
}

async function sendSnapshot(action, file) {
  const response = await fetch('/api/v1/inventory/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: file
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Unable to process this snapshot.')
  return result
}

compareForm.addEventListener('submit', async event => {
  event.preventDefault()
  const file = snapshotFile.files[0]
  if (!file || compareButton.disabled) return
  resetMerge()
  changes.replaceChildren()
  if (file.size > 100 * 1024) {
    compareStatus.textContent = 'Choose an inventory snapshot no larger than 100 KB.'
    return
  }
  snapshotFile.disabled = compareButton.disabled = true
  compareStatus.textContent = 'Comparing snapshot…'
  try {
    const result = await sendSnapshot('compare', file)
    if (result.added.length && !result.changed.length) {
      comparedFile = file
      mergeSnapshot.hidden = mergeSnapshot.disabled = false
    }
    compareStatus.textContent = result.equal ? 'This snapshot matches the live inventory.'
      : `${result.added.length} to add, ${result.removed.length} to remove, ${result.changed.length} to rename.`
    const groups = [
      ['Add', result.added, item => item.name],
      ['Remove', result.removed, item => item.name],
      ['Rename', result.changed, item => `${item.before} → ${item.after}`]
    ]
    for (const [label, items, describe] of groups) {
      if (!items.length) continue
      const heading = document.createElement('h3')
      heading.textContent = label
      const list = document.createElement('ul')
      for (const item of items) {
        const row = document.createElement('li')
        row.textContent = `#${item.id} · ${describe(item)}`
        list.append(row)
      }
      changes.append(heading, list)
    }
  } catch (error) {
    compareStatus.textContent = error.message || 'Unable to compare this snapshot.'
  } finally {
    snapshotFile.disabled = compareButton.disabled = false
  }
})

snapshotFile.addEventListener('change', () => {
  resetMerge()
  changes.replaceChildren()
  compareStatus.textContent = ''
})

mergeSnapshot.addEventListener('click', async () => {
  if (mergeSnapshot.disabled || !comparedFile || snapshotFile.files[0] !== comparedFile) return
  const file = comparedFile
  resetMerge()
  snapshotFile.disabled = compareButton.disabled = true
  changes.replaceChildren()
  compareStatus.textContent = 'Adding missing items…'
  try {
    const result = await sendSnapshot('merge', file)
    compareStatus.textContent = `Added ${result.added} items. ${result.unchanged} snapshot items were already present.`
    if (loading) refreshPending = true
    else loadInventory()
  } catch (error) {
    compareStatus.textContent = (error.message || 'Unable to add missing items.') + ' Compare the backup again to retry.'
  } finally {
    snapshotFile.disabled = compareButton.disabled = false
  }
})

const createForm = document.querySelector('#create-form')
const createStatus = document.querySelector('#create-status')
const createButton = document.querySelector('#create-button')

createForm.addEventListener('submit', async event => {
  event.preventDefault()
  if (createButton.disabled) return
  const name = document.querySelector('#new-name').value.trim()
  const raw = document.querySelector('#new-id').value.trim()
  const numeric = document.querySelector('#id-type').value === 'number'
  const id = numeric ? Number(raw) : raw
  const validId = numeric ? /^[0-9]+$/.test(raw) && Number.isSafeInteger(id) && id > 0
    : /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(raw)
  if (!name || !validId) {
    createStatus.textContent = !name ? 'Enter an item name.' : 'Enter a valid item ID for the selected type.'
    return
  }
  const controls = [...createForm.elements]
  for (const control of controls) control.disabled = true
  createStatus.textContent = 'Adding item…'
  try {
    const response = await fetch('/api/v1/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, name })
    })
    const item = await response.json()
    if (!response.ok) throw new Error(item.error || 'Unable to add the item.')
    createForm.reset()
    createStatus.textContent = `Added ${item.name}.`
    if (loading) refreshPending = true
    else loadInventory()
  } catch (error) {
    createStatus.textContent = error.message || 'Unable to add the item.'
  } finally {
    for (const control of controls) control.disabled = false
  }
})

renameCancel.addEventListener('click', () => renameDialog.close())
renameDialog.addEventListener('cancel', event => {
  if (renameSave.disabled) event.preventDefault()
})

renameForm.addEventListener('submit', async event => {
  event.preventDefault()
  if (renameSave.disabled || !renameItem) return
  const name = renameName.value.trim()
  if (!name) {
    renameError.textContent = 'Enter an item name.'
    return
  }
  const controls = [...renameForm.elements]
  for (const control of controls) control.disabled = true
  renameError.textContent = 'Saving name…'
  try {
    const response = await fetch('/api/v1/items/' + encodeURIComponent(renameItem.id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    })
    const item = await response.json()
    if (!response.ok) throw new Error(item.error || 'Unable to rename the item.')
    renameDialog.close()
    renameStatus.textContent = `Renamed item #${item.id} to ${item.name}.`
    if (loading) refreshPending = true
    else loadInventory()
  } catch (error) {
    renameError.textContent = error.message || 'Unable to rename the item.'
  } finally {
    for (const control of controls) control.disabled = false
  }
})

const bulkForm = document.querySelector('#bulk-form')
const bulkInput = document.querySelector('#bulk-items')
const bulkStatus = document.querySelector('#bulk-status')
const bulkSubmit = document.querySelector('#bulk-submit')

bulkForm.addEventListener('submit', async event => {
  event.preventDefault()
  if (bulkSubmit.disabled) return
  let items
  try {
    items = JSON.parse(bulkInput.value)
  } catch {
    bulkStatus.textContent = 'Enter valid JSON.'
    return
  }
  if (!Array.isArray(items) || items.length < 1 || items.length > 100) {
    bulkStatus.textContent = 'Enter an array of 1 to 100 items.'
    return
  }
  bulkSubmit.disabled = bulkInput.disabled = true
  bulkStatus.textContent = 'Adding items…'
  try {
    const response = await fetch('/api/v1/items/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(items)
    })
    const result = await response.json()
    if (!response.ok) {
      const where = result.item !== undefined ? ` (item ${result.item})`
        : result.id !== undefined ? ` (ID ${result.id})` : ''
      throw new Error((result.error || 'Unable to add items.') + where)
    }
    bulkForm.reset()
    bulkStatus.textContent = `Added ${result.items.length} items.`
    if (loading) refreshPending = true
    else loadInventory()
  } catch (error) {
    bulkStatus.textContent = error.message || 'Unable to add items.'
  } finally {
    bulkSubmit.disabled = bulkInput.disabled = false
  }
})
