export function parseExpenseCsv(source) {
  const rows = []
  let row = []
  let field = ''
  let state = 'start'
  let line = 1

  function finishField() {
    row.push(field)
    field = ''
    state = 'start'
  }

  function finishRow() {
    finishField()
    if (row.length > 1 || row[0] !== '') rows.push(row)
    row = []
  }

  for (let index = 0; index < source.length; index++) {
    const char = source[index]
    if (state === 'quoted') {
      if (char === '"' && source[index + 1] === '"') {
        field += '"'
        index++
      } else if (char === '"') {
        state = 'closed'
      } else {
        field += char
        if (char === '\n') line++
      }
      continue
    }
    if (char === ',') {
      finishField()
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && source[index + 1] === '\n') index++
      finishRow()
      line++
    } else if (char === '"' && state === 'start') {
      state = 'quoted'
    } else if (state === 'closed' || char === '"') {
      throw new Error(`Unexpected character in CSV on line ${line}`)
    } else {
      field += char
      state = 'plain'
    }
  }
  if (state === 'quoted') throw new Error(`Unterminated CSV field on line ${line}`)
  if (row.length || state !== 'start') finishRow()

  const [header, ...data] = rows
  if (!header?.includes('category') || !header.includes('amount') || new Set(header).size !== header.length) {
    throw new Error('CSV requires unique column names including category and amount')
  }
  return data.map((values, index) => {
    if (values.length !== header.length) throw new Error(`Wrong column count in CSV record ${index + 1}`)
    return Object.fromEntries(header.map((key, column) => [key, values[column]]))
  })
}
