import { pathToFileURL } from 'node:url'

const groups = [
  new Map([['m', 1], ['km', 1000], ['cm', 0.01], ['mi', 1609.344], ['ft', 0.3048]]),
  new Map([['kg', 1], ['g', 0.001], ['lb', 0.45359237], ['oz', 0.028349523125]]),
  new Map([['s', 1], ['min', 60], ['h', 3600]])
]

export function convert(value, from, to) {
  if (!Number.isFinite(value)) throw new Error('Enter a finite number')
  const group = groups.find(group => group.has(from) && group.has(to))
  if (!group) throw new Error('Use two supported units of the same kind')
  const result = value * (group.get(from) / group.get(to))
  if (!Number.isFinite(result)) throw new Error('Result is outside the numeric range')
  return result
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [value, from, to] = process.argv.slice(2)
    if (process.argv.length !== 5 || !value.trim()) {
      throw new Error('Usage: node convert.mjs VALUE FROM TO')
    }
    console.log(convert(Number(value), from, to))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
