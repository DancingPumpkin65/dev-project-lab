function csvCell(value) {
  const text = String(value)
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
}

function spreadsheetLabel(name) {
  return /^(?:[\s\uFEFF]*[=+@\-＝＋－＠]|[\t\r\n])/.test(name) ? "'" + name : name
}

export function formatExpenseReport(report) {
  const rows = [['section', 'label', 'amount', 'currency', 'exceeded']]
  const currency = report.currency ?? ''
  rows.push(['total', 'Net', report.total, currency, ''])
  for (const { category, total, count, average, charges, refunds, min, max, median } of report.categories) {
    const label = spreadsheetLabel(category)
    rows.push(['category', label, total, currency, ''])
    if (count !== undefined) rows.push(['category-count', label, count, '', ''])
    if (average !== undefined) rows.push(['category-average', label, average, currency, ''])
    if (charges !== undefined) rows.push(['category-charges', label, charges, currency, ''])
    if (refunds !== undefined) rows.push(['category-refunds', label, refunds, currency, ''])
    if (min !== undefined) rows.push(['category-min', label, min, currency, ''])
    if (max !== undefined) rows.push(['category-max', label, max, currency, ''])
    if (median !== undefined) rows.push(['category-median', label, median, currency, ''])
  }
  if (report.omittedCategories?.count) {
    if (report.omittedCategories.transactions !== undefined) {
      rows.push(['omitted-count', 'Transactions', report.omittedCategories.transactions, '', ''])
    }
    if (report.omittedCategories.charges !== undefined) {
      rows.push(['omitted-charges', 'Charges', report.omittedCategories.charges, currency, ''])
      rows.push(['omitted-refunds', 'Refunds', report.omittedCategories.refunds, currency, ''])
    }
    rows.push(['omitted', `${report.omittedCategories.count} categories`, report.omittedCategories.total, currency, ''])
  }
  for (const { month, total } of report.months ?? []) {
    rows.push(['month', month, total, currency, ''])
  }
  for (const { week, total } of report.weeks ?? []) {
    rows.push(['week', week, total, currency, ''])
  }
  for (const { year, total } of report.years ?? []) {
    rows.push(['year', year, total, currency, ''])
  }
  for (const { day, total } of report.days ?? []) {
    rows.push(['day', day, total, currency, ''])
  }
  for (const { quarter, total } of report.quarters ?? []) {
    rows.push(['quarter', quarter, total, currency, ''])
  }
  if (report.range !== undefined) {
    rows.push(['range', 'Minimum', report.range?.min ?? '', currency, ''])
    rows.push(['range', 'Maximum', report.range?.max ?? '', currency, ''])
  }
  if (report.average !== undefined) rows.push(['average', 'Net per transaction', report.average ?? '', currency, ''])
  if (report.median !== undefined) rows.push(['median', 'Transaction amount', report.median ?? '', currency, ''])
  for (const [label, count] of Object.entries(report.counts ?? {})) {
    rows.push(['count', label, count, '', ''])
  }
  if (report.breakdown) {
    rows.push(['breakdown', 'Charges', report.breakdown.charges, currency, ''])
    rows.push(['breakdown', 'Refunds', report.breakdown.refunds, currency, ''])
  }
  if (report.budget) {
    rows.push(['budget', 'Limit', report.budget.limit, currency, ''])
    rows.push(['budget', 'Remaining', report.budget.remaining, currency, report.budget.exceeded])
  }
  for (const budget of report.categoryBudgets ?? []) {
    const name = spreadsheetLabel(budget.category)
    rows.push(['category-budget-limit', name, budget.limit, currency, ''])
    rows.push(['category-budget-remaining', name, budget.remaining, currency, budget.exceeded])
  }
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function parseExpenseCsv(source, lineNumbers = []) {
  const rows = []
  let row = []
  let field = ''
  let state = 'start'
  let line = 1
  let rowLine = 1
  const rowLines = []

  function finishField() {
    row.push(field)
    field = ''
    state = 'start'
  }

  function finishRow() {
    finishField()
    if (row.length > 1 || row[0] !== '') {
      rows.push(row)
      rowLines.push(rowLine)
    }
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
        if (char === '\n' || (char === '\r' && source[index + 1] !== '\n')) line++
      }
      continue
    }
    if (char === ',') {
      finishField()
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && source[index + 1] === '\n') index++
      finishRow()
      line++
      rowLine = line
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
    const lineNumber = rowLines[index + 1]
    if (values.length !== header.length) throw new Error(`Wrong column count in CSV record ${index + 1} (line ${lineNumber})`)
    lineNumbers.push(lineNumber)
    const expense = Object.fromEntries(header.map((key, column) => [key, values[column]]))
    if (expense.currency === '') delete expense.currency
    if (expense.date === '') delete expense.date
    return expense
  })
}
