import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

export async function inspect(lines) {
  let records = 0
  let lineNumber = 0
  const fields = new Map()

  for await (const line of lines) {
    lineNumber++
    if (!line.trim()) continue
    let row
    try {
      row = JSON.parse(line)
    } catch {
      throw new Error(`Line ${lineNumber}: invalid JSON`)
    }
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      throw new Error(`Line ${lineNumber}: expected a JSON object`)
    }

    records++
    for (const [name, value] of Object.entries(row)) {
      if (!fields.has(name)) fields.set(name, { present: 0, types: {} })
      const field = fields.get(name)
      let type = typeof value
      if (value === null) type = 'null'
      if (Array.isArray(value)) type = 'array'
      field.present++
      field.types[type] = (field.types[type] ?? 0) + 1
    }
  }

  return {
    records,
    fields: [...fields.keys()].sort().map(name => {
      const { present, types } = fields.get(name)
      return { name, present, missing: records - present, types }
    })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node inspect.mjs (FILE | -)')
    const file = process.argv[2]
    const input = file === '-' ? process.stdin : createReadStream(file)
    input.setEncoding('utf8')
    const lines = createInterface({ input, crlfDelay: Infinity })
    try {
      console.log(JSON.stringify(await inspect(lines), null, 2))
    } finally {
      lines.close()
      input.destroy()
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
