import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

export async function inspect(lines, { required = [], selected } = {}) {
  const requiredFields = new Set(required)
  let records = 0
  let lineNumber = 0
  const fields = new Map()
  for (const name of selected ?? []) fields.set(name, { present: 0, types: {} })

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

    for (const name of requiredFields) {
      if (!Object.hasOwn(row, name)) {
        throw new Error(`Line ${lineNumber}: missing required field ${JSON.stringify(name)}`)
      }
    }

    records++
    for (const [name, value] of Object.entries(row)) {
      if (!fields.has(name)) {
        if (selected) continue
        fields.set(name, { present: 0, types: {} })
      }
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
    const { values, positionals } = parseArgs({
      options: {
        require: { type: 'string', multiple: true },
        field: { type: 'string', multiple: true }
      },
      allowPositionals: true
    })
    if (positionals.length !== 1) {
      throw new Error('Usage: node inspect.mjs [--require FIELD] [--field FIELD] (FILE | -)')
    }
    const [file] = positionals
    const input = file === '-' ? process.stdin : createReadStream(file)
    input.setEncoding('utf8')
    const lines = createInterface({ input, crlfDelay: Infinity })
    try {
      const report = await inspect(lines, { required: values.require, selected: values.field })
      console.log(JSON.stringify(report, null, 2))
    } finally {
      lines.close()
      input.destroy()
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
