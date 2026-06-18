import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { formatExpenseReport, parseExpenseCsv } from './csv.mjs'

function inputFormat(file, requested) {
  if (requested !== 'auto') return requested
  if (file === '-') return 'json'
  const extension = extname(file).slice(1).toLowerCase()
  if (extension === 'ndjson') return 'jsonl'
  if (['json', 'jsonl', 'csv'].includes(extension)) return extension
  throw new Error('Cannot detect input format from filename. Specify --input-format explicitly.')
}

async function readExpenses(file, format, lineNumbers) {
  if (!['json', 'jsonl', 'csv'].includes(format)) throw new Error('Input format must be json, jsonl or csv')
  let source
  if (file === '-') {
    process.stdin.setEncoding('utf8')
    source = ''
    for await (const chunk of process.stdin) source += chunk
  } else {
    source = await readFile(file, 'utf8')
  }
  source = source.replace(/^\uFEFF/, '')
  if (format === 'json') return JSON.parse(source)
  if (format === 'csv') return parseExpenseCsv(source, lineNumbers)
  const expenses = []
  for (const [index, line] of source.split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    try {
      expenses.push(JSON.parse(line))
      lineNumbers.push(index + 1)
    } catch {
      throw new Error(`Invalid JSON on line ${index + 1}`)
    }
  }
  return expenses
}

function decimal(cents) {
  const magnitude = cents < 0n ? -cents : cents
  const digits = magnitude.toString().padStart(3, '0')
  return (cents < 0n ? '-' : '') + digits.slice(0, -2) + '.' + digits.slice(-2)
}

function averageAmount(total, count) {
  if (count === 0) return null
  const divisor = BigInt(count)
  const magnitude = total < 0n ? -total : total
  const rounded = (magnitude + divisor / 2n) / divisor
  return decimal(total < 0n ? -rounded : rounded)
}

function medianAmount(amounts) {
  if (!amounts.length) return null
  amounts.sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
  const middle = Math.floor(amounts.length / 2)
  if (amounts.length % 2) return decimal(amounts[middle])
  return averageAmount(amounts[middle - 1] + amounts[middle], 2)
}

function isDate(value) {
  if (typeof value !== 'string' || value.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
}

function parseCategoryBudgets(rules) {
  const budgets = new Map()
  for (const rule of rules) {
    const separator = rule.lastIndexOf('=')
    const name = rule.slice(0, separator).trim()
    const limit = rule.slice(separator + 1)
    if (separator < 0 || !name || !/^\d+\.\d{2}$/.test(limit) || budgets.has(name)) {
      throw new Error(`Invalid or duplicate category budget ${JSON.stringify(rule)}`)
    }
    budgets.set(name, BigInt(limit.replace('.', '')))
  }
  return budgets
}

function mondayOf(value) {
  const date = new Date(value + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7)
  return date.toISOString().split('T')[0]
}

class ExpenseRecordError extends Error {
  constructor(index, message) {
    super(`Expense ${index + 1}: ${message}`)
    this.index = index
  }
}

export function summarize(rows, { since, until, category: requested = [], 'exclude-category': excluded = [], monthly = false, weekly = false, yearly = false, daily = false, quarterly = false, 'min-amount': minAmount, 'max-amount': maxAmount, budget, breakdown = false, counts = false, 'category-counts': categoryCounts = false, 'category-average': categoryAverage = false, 'category-breakdown': categoryBreakdown = false, 'category-range': categoryRange = false, 'category-median': categoryMedian = false, average = false, median = false, range = false, 'sort-categories': sort = 'name', top, 'category-budget': budgetRules = [] } = {}) {
  if (!['name', 'total', 'count', 'average', 'charges'].includes(sort)) throw new Error('Category sort must be name, total, count, average or charges')
  const limit = top === undefined ? Infinity : Number(top)
  if (top !== undefined && (!/^[1-9][0-9]*$/.test(String(top)) || !Number.isSafeInteger(limit))) {
    throw new Error('Top category count must be a positive integer')
  }
  const selected = new Set(requested.map(name => name.trim()))
  const excludedCategories = new Set(excluded.map(name => name.trim()))
  if (selected.has('') || excludedCategories.has('')) throw new Error('Category filters cannot be blank')
  if (!Array.isArray(rows)) throw new Error('Expected an array of expenses')
  if ((since !== undefined && !isDate(since)) || (until !== undefined && !isDate(until))) {
    throw new Error('Expected a valid YYYY-MM-DD date')
  }
  if (since && until && since > until) throw new Error('Start date must be on or before end date')
  if (budget !== undefined && (typeof budget !== 'string' || !/^\d+\.\d{2}$/.test(budget))) {
    throw new Error('Budget must be a nonnegative decimal amount with two places')
  }
  const amountBounds = [minAmount, maxAmount].map(bound => {
    if (bound === undefined) return undefined
    if (typeof bound !== 'string' || !/^-?\d+\.\d{2}$/.test(bound)) {
      throw new Error('Amount bounds must be decimal amounts with two places')
    }
    return BigInt(bound.replace('.', ''))
  })
  const [minimum, maximum] = amountBounds
  if (minimum !== undefined && maximum !== undefined && minimum > maximum) {
    throw new Error('Minimum amount must be on or below maximum amount')
  }
  const categoryBudgets = parseCategoryBudgets(budgetRules)
  const matchingAmounts = []
  let smallest
  let largest
  let total = 0n
  let transactions = 0
  let refundTransactions = 0
  let chargeTransactions = 0
  let charges = 0n
  let refunds = 0n
  let currency
  let detectedCurrency = false
  const categories = new Map()
  const countsByCategory = new Map()
  const refundsByCategory = new Map()
  const rangesByCategory = new Map()
  const amountsByCategory = new Map()
  const months = new Map()
  const weeks = new Map()
  const years = new Map()
  const quarters = new Map()
  const days = new Map()

  for (const [index, row] of rows.entries()) {
    const category = typeof row?.category === 'string' ? row.category.trim() : ''
    const amount = row?.amount
    if (!category || typeof amount !== 'string' || !/^-?\d+\.\d{2}$/.test(amount)) {
      throw new ExpenseRecordError(index, 'expected a category and a decimal amount with two places')
    }
    const label = row.currency
    if (label !== undefined && (typeof label !== 'string' || !/^[A-Z]{3}$/.test(label))) {
      throw new ExpenseRecordError(index, 'expected a three-letter uppercase currency code')
    }
    if (detectedCurrency && label !== currency) {
      throw new ExpenseRecordError(index, 'currencies must match across all records')
    }
    detectedCurrency = true
    currency = label
    if (since || until || monthly || weekly || yearly || daily || quarterly) {
      if (!isDate(row.date)) throw new ExpenseRecordError(index, 'expected a valid date for this report')
      if ((since && row.date < since) || (until && row.date > until)) continue
    }
    if (excludedCategories.has(category) || (selected.size && !selected.has(category))) continue
    const cents = BigInt(amount.replace('.', ''))
    if ((minimum !== undefined && cents < minimum) || (maximum !== undefined && cents > maximum)) continue
    if (median) matchingAmounts.push(cents)
    if (range) {
      if (smallest === undefined || cents < smallest) smallest = cents
      if (largest === undefined || cents > largest) largest = cents
    }
    total += cents
    transactions++
    if (cents < 0n) {
      refunds -= cents
      if (categoryBreakdown || sort === 'charges') refundsByCategory.set(category, (refundsByCategory.get(category) ?? 0n) - cents)
      refundTransactions++
    } else {
      charges += cents
      if (cents > 0n) chargeTransactions++
    }
    if (categoryMedian) {
      if (!amountsByCategory.has(category)) amountsByCategory.set(category, [])
      amountsByCategory.get(category).push(cents)
    }
    if (categoryRange) {
      const bounds = rangesByCategory.get(category)
      if (!bounds) rangesByCategory.set(category, { min: cents, max: cents })
      else {
        if (cents < bounds.min) bounds.min = cents
        if (cents > bounds.max) bounds.max = cents
      }
    }
    categories.set(category, (categories.get(category) ?? 0n) + cents)
    if (categoryCounts || categoryAverage || sort === 'count' || sort === 'average') countsByCategory.set(category, (countsByCategory.get(category) ?? 0) + 1)
    if (monthly) {
      const month = row.date.slice(0, 7)
      months.set(month, (months.get(month) ?? 0n) + cents)
    }
    if (weekly) {
      const week = mondayOf(row.date)
      weeks.set(week, (weeks.get(week) ?? 0n) + cents)
    }
    if (daily) {
      const day = row.date
      days.set(day, (days.get(day) ?? 0n) + cents)
    }
    if (quarterly) {
      const quarter = row.date.slice(0, 4) + '-Q' + Math.ceil(Number(row.date.slice(5, 7)) / 3)
      quarters.set(quarter, (quarters.get(quarter) ?? 0n) + cents)
    }
    if (yearly) {
      const year = row.date.slice(0, 4)
      years.set(year, (years.get(year) ?? 0n) + cents)
    }
  }

  const orderedCategories = [...categories.keys()].sort()
  if (sort === 'count') {
    orderedCategories.sort((left, right) => countsByCategory.get(right) - countsByCategory.get(left))
  } else if (sort === 'average') {
    orderedCategories.sort((left, right) => {
      const difference = categories.get(right) * BigInt(countsByCategory.get(left))
        - categories.get(left) * BigInt(countsByCategory.get(right))
      return difference > 0n ? 1 : difference < 0n ? -1 : 0
    })
  } else if (sort === 'total' || sort === 'charges' || top !== undefined) orderedCategories.sort((left, right) => {
    const gross = sort === 'charges'
    const rightTotal = categories.get(right) + (gross ? refundsByCategory.get(right) ?? 0n : 0n)
    const leftTotal = categories.get(left) + (gross ? refundsByCategory.get(left) ?? 0n : 0n)
    const difference = rightTotal - leftTotal
    return difference > 0n ? 1 : difference < 0n ? -1 : 0
  })
  const report = {
    total: decimal(total),
    ...(currency && { currency }),
    categories: orderedCategories.slice(0, limit).map(category => ({
      category,
      total: decimal(categories.get(category)),
      ...(categoryCounts && { count: countsByCategory.get(category) }),
      ...(categoryAverage && { average: averageAmount(categories.get(category), countsByCategory.get(category)) }),
      ...(categoryMedian && { median: medianAmount(amountsByCategory.get(category)) }),
      ...(categoryRange && {
        min: decimal(rangesByCategory.get(category).min),
        max: decimal(rangesByCategory.get(category).max)
      }),
      ...(categoryBreakdown && {
        charges: decimal(categories.get(category) + (refundsByCategory.get(category) ?? 0n)),
        refunds: decimal(refundsByCategory.get(category) ?? 0n)
      })
    }))
  }
  if (top !== undefined) {
    const omitted = orderedCategories.slice(limit)
    const omittedTotal = omitted.reduce((sum, name) => sum + categories.get(name), 0n)
    report.omittedCategories = { count: omitted.length, total: decimal(omittedTotal) }
    if (categoryCounts) {
      report.omittedCategories.transactions = omitted.reduce((sum, name) => sum + countsByCategory.get(name), 0)
    }
    if (categoryBreakdown) {
      const omittedRefunds = omitted.reduce((sum, name) => sum + (refundsByCategory.get(name) ?? 0n), 0n)
      report.omittedCategories.charges = decimal(omittedTotal + omittedRefunds)
      report.omittedCategories.refunds = decimal(omittedRefunds)
    }
  }
  if (range) {
    report.range = smallest === undefined ? null : { min: decimal(smallest), max: decimal(largest) }
  }
  if (average) report.average = averageAmount(total, transactions)
  if (median) report.median = medianAmount(matchingAmounts)
  if (counts) {
    report.counts = { total: transactions, charges: chargeTransactions, refunds: refundTransactions,
      zero: transactions - chargeTransactions - refundTransactions }
  }
  if (breakdown) {
    report.breakdown = { charges: decimal(charges), refunds: decimal(refunds) }
  }
  if (monthly) {
    report.months = [...months.keys()].sort().map(month => ({
      month,
      total: decimal(months.get(month))
    }))
  }
  if (weekly) {
    report.weeks = [...weeks.keys()].sort().map(week => ({ week, total: decimal(weeks.get(week)) }))
  }
  if (daily) {
    report.days = [...days.keys()].sort().map(day => ({ day, total: decimal(days.get(day)) }))
  }
  if (quarterly) {
    report.quarters = [...quarters.keys()].sort().map(quarter => ({ quarter, total: decimal(quarters.get(quarter)) }))
  }
  if (yearly) {
    report.years = [...years.keys()].sort().map(year => ({ year, total: decimal(years.get(year)) }))
  }
  if (budget !== undefined) {
    const limit = BigInt(budget.replace('.', ''))
    report.budget = {
      limit: decimal(limit),
      remaining: decimal(limit - total),
      exceeded: total > limit
    }
  }
  if (categoryBudgets.size) {
    report.categoryBudgets = [...categoryBudgets.keys()].sort().map(category => {
      const limit = categoryBudgets.get(category)
      const spent = categories.get(category) ?? 0n
      return { category, limit: decimal(limit), remaining: decimal(limit - spent), exceeded: spent > limit }
    })
  }
  return report
}

const usage = 'Usage: node summary.mjs [options] (FILE | -)...'
const help = `${usage}

Input and output
  --input-format json|jsonl|csv|auto  Select the input format (default: json)
  --stdin-format json|jsonl|csv      Override the input format for standard input
  --output-format json|jsonl|csv Select the report format (default: json)
  -h, --help                     Show this help

Filters
  --since DATE, --until DATE     Include dates within YYYY-MM-DD bounds
  --category NAME                Include a category (repeatable)
  --exclude-category NAME        Exclude a category (repeatable)
  --min-amount X, --max-amount X  Include signed amounts within exact decimal bounds

Reports
  --daily, --weekly, --monthly, --quarterly, --yearly
  --budget X, --category-budget NAME=X
  --breakdown, --counts, --average, --median, --range
  --category-counts, --category-average, --category-breakdown
  --category-range, --category-median
  --sort-categories name|total|count|average|charges, --top N

A filename of - reads standard input once.`

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values, positionals } = parseArgs({
      options: {
        help: { type: 'boolean', short: 'h' },
        since: { type: 'string' },
        until: { type: 'string' },
        category: { type: 'string', multiple: true },
        'exclude-category': { type: 'string', multiple: true },
        monthly: { type: 'boolean' },
        weekly: { type: 'boolean' },
        yearly: { type: 'boolean' },
        quarterly: { type: 'boolean' },
        daily: { type: 'boolean' },
        'min-amount': { type: 'string' },
        'max-amount': { type: 'string' },
        budget: { type: 'string' },
        'category-budget': { type: 'string', multiple: true },
        'input-format': { type: 'string' },
        'stdin-format': { type: 'string' },
        breakdown: { type: 'boolean' },
        counts: { type: 'boolean' },
        'category-counts': { type: 'boolean' },
        'category-average': { type: 'boolean' },
        'category-breakdown': { type: 'boolean' },
        'category-range': { type: 'boolean' },
        'category-median': { type: 'boolean' },
        average: { type: 'boolean' },
        median: { type: 'boolean' },
        range: { type: 'boolean' },
        'sort-categories': { type: 'string' },
        top: { type: 'string' },
        'output-format': { type: 'string' }
      },
      allowPositionals: true
    })
    if (values.help) {
      console.log(help)
    } else {
      await printReport(values, positionals)
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

async function printReport(values, positionals) {
  if (!positionals.length || positionals.filter(file => file === '-').length > 1) {
    throw new Error(usage + '\nRun with --help for available options.')
  }
  const stdinFormat = values['stdin-format']
  if (stdinFormat !== undefined && (!positionals.includes('-') || !['json', 'jsonl', 'csv'].includes(stdinFormat))) {
    throw new Error('--stdin-format requires standard input (-) and a format of json, jsonl or csv')
  }
  const output = values['output-format'] ?? 'json'
  if (!['json', 'jsonl', 'csv'].includes(output)) throw new Error('Output format must be json, jsonl or csv')
  const expenses = []
  const sources = []
  for (const file of positionals) {
    try {
      const lineNumbers = []
      const requested = file === '-' && stdinFormat !== undefined ? stdinFormat : values['input-format'] ?? 'json'
      const rows = await readExpenses(file, inputFormat(file, requested), lineNumbers)
      if (!Array.isArray(rows)) throw new Error('Expected an array of expenses')
      if (rows.length) sources.push({ file, start: expenses.length, end: expenses.length + rows.length, lineNumbers })
      for (const row of rows) expenses.push(row)
    } catch (error) {
      throw new Error(`${file === '-' ? 'Standard input' : file}: ${error.message}`, { cause: error })
    }
  }
  let report
  try {
    report = summarize(expenses, values)
  } catch (error) {
    if (!(error instanceof ExpenseRecordError)) throw error
    const source = sources.find(item => error.index < item.end)
    const label = source.file === '-' ? 'Standard input' : source.file
    const localIndex = error.index - source.start
    const lineNumber = source.lineNumbers[localIndex]
    const location = lineNumber === undefined ? `record ${localIndex + 1}` : `line ${lineNumber}`
    throw new Error(`${label}, ${location}: ${error.message}`, { cause: error })
  }
  if (output === 'csv') process.stdout.write(formatExpenseReport(report))
  else console.log(JSON.stringify(report, null, output === 'jsonl' ? 0 : 2))
}
