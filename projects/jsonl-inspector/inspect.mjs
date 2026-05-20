import { createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const jsonTypes = new Set(['null', 'array', 'object', 'string', 'boolean', 'number'])

function parseTypes(rules = []) {
  const types = new Map()
  for (const rule of rules) {
    const separator = rule.lastIndexOf('=')
    const name = rule.slice(0, separator)
    const type = rule.slice(separator + 1)
    if (separator < 0 || !jsonTypes.has(type) || (types.has(name) && types.get(name) !== type)) {
      throw new Error(`Invalid type rule ${JSON.stringify(rule)}. Use FIELD=TYPE`)
    }
    types.set(name, type)
  }
  return types
}

async function loadContract(file) {
  if (file === undefined) return {}
  const contract = JSON.parse(await readFile(file, 'utf8'))
  if (contract?.version !== 1 || (contract.required !== undefined &&
      (!Array.isArray(contract.required) || contract.required.some(name => typeof name !== 'string')))) {
    throw new Error('Invalid version 1 contract or required field list')
  }
  const types = contract.types ?? {}
  if (typeof types !== 'object' || Array.isArray(types) ||
      Object.values(types).some(type => !jsonTypes.has(type))) {
    throw new Error('Contract types must map field names to JSON types')
  }
  if (contract.closed !== undefined && typeof contract.closed !== 'boolean') {
    throw new Error('Contract closed must be a boolean')
  }
  if (contract.enums !== undefined &&
      (!contract.enums || typeof contract.enums !== 'object' || Array.isArray(contract.enums) ||
      Object.values(contract.enums).some(options => !Array.isArray(options) || !options.length ||
        options.some(value => value !== null && !['string', 'boolean', 'number'].includes(typeof value)) ||
        options.some(value => typeof value === 'number' && !Number.isFinite(value))))) {
    throw new Error('Contract enums must map fields to nonempty arrays of scalar values')
  }
  return contract
}

export async function inspect(lines, { required = [], selected, expectedTypes = new Map(), closed = false, enums = {} } = {}) {
  const requiredFields = new Set(required)
  const choices = new Map(Object.entries(enums).map(([field, values]) => [field, new Set(values)]))
  const allowedFields = closed ? new Set([...requiredFields, ...expectedTypes.keys(), ...choices.keys()]) : null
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
      if (allowedFields && !allowedFields.has(name)) {
        throw new Error(`Line ${lineNumber}: unexpected field ${JSON.stringify(name)}`)
      }
      let type = typeof value
      if (value === null) type = 'null'
      if (Array.isArray(value)) type = 'array'
      const expected = expectedTypes.get(name)
      if (expected && expected !== type) {
        throw new Error(`Line ${lineNumber}: field ${JSON.stringify(name)} expected ${expected}, got ${type}`)
      }
      if (choices.has(name) && !choices.get(name).has(value)) {
        throw new Error(`Line ${lineNumber}: field ${JSON.stringify(name)} has a disallowed value`)
      }
      if (!fields.has(name)) {
        if (selected) continue
        fields.set(name, { present: 0, types: {} })
      }
      const field = fields.get(name)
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
        field: { type: 'string', multiple: true },
        type: { type: 'string', multiple: true },
        contract: { type: 'string' }
      },
      allowPositionals: true
    })
    if (positionals.length !== 1) {
      throw new Error('Usage: node inspect.mjs [--require FIELD] [--field FIELD] [--type FIELD=TYPE] [--contract RULES.json] (FILE | -)')
    }
    const contract = await loadContract(values.contract)
    const expectedTypes = new Map(Object.entries(contract.types ?? {}))
    for (const [field, type] of parseTypes(values.type)) {
      if (expectedTypes.has(field) && expectedTypes.get(field) !== type) {
        throw new Error(`Conflicting type rules for ${JSON.stringify(field)}`)
      }
      expectedTypes.set(field, type)
    }
    const required = [...(contract.required ?? []), ...(values.require ?? [])]
    const [file] = positionals
    const input = file === '-' ? process.stdin : createReadStream(file)
    input.setEncoding('utf8')
    const lines = createInterface({ input, crlfDelay: Infinity })
    try {
      const report = await inspect(lines, { required, selected: values.field, expectedTypes, closed: contract.closed, enums: contract.enums })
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
