export function readView(search, pageSize) {
  const params = new URLSearchParams(search)
  const query = (params.get('q') ?? '').trim().slice(0, 120)
  const sort = params.get('sort')
  const sortOrder = sort === 'name' || sort === '-name' ? sort : ''
  const rawOffset = params.get('offset') ?? ''
  const offset = Number(rawOffset)
  return {
    query,
    sortOrder,
    offset: /^\d+$/.test(rawOffset) && Number.isSafeInteger(offset) && offset % pageSize === 0 ? offset : 0
  }
}

export function writeView({ query, sortOrder, offset }) {
  const params = new URLSearchParams()
  if (query) params.set('q', query)
  if (sortOrder) params.set('sort', sortOrder)
  if (offset) params.set('offset', offset)
  return params.toString()
}
