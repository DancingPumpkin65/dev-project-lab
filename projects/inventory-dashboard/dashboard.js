const rows = document.querySelector('#items')
const status = document.querySelector('#status')
const refresh = document.querySelector('#refresh')

async function loadInventory() {
  refresh.disabled = true
  status.textContent = 'Loading inventory…'
  try {
    const response = await fetch('/api/v1/items')
    if (!response.ok) throw new Error('Inventory request failed')
    const { items, total } = await response.json()
    rows.replaceChildren(...items.map(item => {
      const row = document.createElement('tr')
      for (const value of [item.name, item.id]) {
        const cell = document.createElement('td')
        cell.textContent = value
        row.append(cell)
      }
      return row
    }))
    status.textContent = total === 0 ? 'No items yet.' : `Showing ${items.length} of ${total} items.`
  } catch {
    rows.replaceChildren()
    status.textContent = 'Unable to load inventory. Use Refresh to try again.'
  } finally {
    refresh.disabled = false
  }
}

refresh.addEventListener('click', loadInventory)
loadInventory()
