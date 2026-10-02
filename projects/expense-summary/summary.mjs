import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

function decimal(cents) {
  const magnitude = cents < 0n ? -cents : cents
  const digits = magnitude.toString().padStart(3, '0')
  return (cents < 0n ? '-' : '') + digits.slice(0, -2) + '.' + digits.slice(-2)
}

export function summarize(rows) {
  if (!Array.isArray(rows)) throw new Error('Expected an array of expenses')
  let total = 0n
  const categories = new Map()

  for (const [index, row] of rows.entries()) {
    const category = typeof row?.category === 'string' ? row.category.trim() : ''
    const amount = row?.amount
    if (!category || typeof amount !== 'string' || !/^-?\d+\.\d{2}$/.test(amount)) {
      throw new Error(`Expense ${index + 1}: expected a category and a decimal amount with two places`)
    }
    const cents = BigInt(amount.replace('.', ''))
    total += cents
    categories.set(category, (categories.get(category) ?? 0n) + cents)
  }

  return {
    total: decimal(total),
    categories: [...categories.keys()].sort().map(category => ({
      category,
      total: decimal(categories.get(category))
    }))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node summary.mjs EXPENSES.json')
    const source = await readFile(process.argv[2], 'utf8')
    console.log(JSON.stringify(summarize(JSON.parse(source)), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
