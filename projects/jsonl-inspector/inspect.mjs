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

function sizeConstraint(values, label, measure, predicate) {
  if (values === undefined) return new Map()
  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    throw new Error(`Contract ${label} must map fields to bounds`)
  }
  const result = new Map()
  for (const [name, limits] of Object.entries(values)) {
    if (!limits || typeof limits !== 'object' || Array.isArray(limits) || !Object.keys(limits).length ||
        Object.entries(limits).some(([key, value]) =>
          !['min', 'max'].includes(key) || !Number.isSafeInteger(value) || value < 0) ||
        (limits.min !== undefined && limits.max !== undefined && limits.min > limits.max)) {
      throw new Error(`Invalid ${label} bounds for ${JSON.stringify(name)}`)
    }
    result.set(name, value => {
      if (!predicate(value)) return false
      const size = measure(value)
      return size >= (limits.min ?? 0) && size <= (limits.max ?? Infinity)
    })
  }
  return result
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
  if (contract.ranges !== undefined) {
    const ranges = contract.ranges
    if (!ranges || typeof ranges !== 'object' || Array.isArray(ranges)) {
      throw new Error('Contract ranges must map fields to bounds')
    }
    for (const [field, bounds] of Object.entries(ranges)) {
      if (!bounds || typeof bounds !== 'object' || Array.isArray(bounds) ||
          !Object.keys(bounds).length || Object.entries(bounds).some(([key, value]) =>
            !['min', 'max'].includes(key) || !Number.isFinite(value)) ||
          (bounds.min !== undefined && bounds.max !== undefined && bounds.min > bounds.max)) {
        throw new Error(`Invalid numeric bounds for ${JSON.stringify(field)}`)
      }
    }
  }
  return contract
}

const absent = Symbol('missing JSON Pointer')

function pointerTokens(pointer) {
  if (pointer === '') return []
  if (typeof pointer !== 'string' || !pointer.startsWith('/') || /~(?![01])/.test(pointer)) {
    throw new Error(`Invalid JSON Pointer ${JSON.stringify(pointer)}`)
  }
  return pointer.slice(1).split('/').map(token => token.replaceAll('~1', '/').replaceAll('~0', '~'))
}

function atPointer(value, tokens) {
  for (const token of tokens) {
    if (value === null || typeof value !== 'object' ||
        (Array.isArray(value) && !/^(0|[1-9][0-9]*)$/.test(token)) ||
        !Object.hasOwn(value, token)) return absent
    value = value[token]
  }
  return value
}

function jsonType(value) {
  if (value === null) return 'null'
  return Array.isArray(value) ? 'array' : typeof value
}

export async function inspect(lines, { required = [], selected, expectedTypes = new Map(), closed = false, enums = {}, ranges = {}, collectErrors = false, numericStats = false, lengths, arraySizes, integers = [], prefixes = {}, strictLines = false, maxErrors, requiredPaths = [], pathTypes = {} } = {}) {
  if (maxErrors !== undefined && (!collectErrors || !Number.isSafeInteger(maxErrors) || maxErrors < 1)) {
    throw new Error('Error limit requires collection and a positive integer')
  }
  if (!Array.isArray(integers) || integers.some(name => typeof name !== 'string')) {
    throw new Error('Contract integers must list field names')
  }
  if (!prefixes || typeof prefixes !== 'object' || Array.isArray(prefixes) ||
      Object.values(prefixes).some(prefix => typeof prefix !== 'string' || !prefix)) {
    throw new Error('Contract prefixes must map fields to nonempty strings')
  }
  if (!Array.isArray(requiredPaths)) throw new Error('Contract requiredPaths must list JSON Pointers')
  if (!pathTypes || typeof pathTypes !== 'object' || Array.isArray(pathTypes) ||
      Object.values(pathTypes).some(type => !jsonTypes.has(type))) {
    throw new Error('Contract pathTypes must map JSON Pointers to JSON types')
  }
  const pointers = new Map(requiredPaths.map(pointer => [pointer, pointerTokens(pointer)]))
  const typedPointers = Object.entries(pathTypes).map(([pointer, type]) => ({
    pointer, type, tokens: pointerTokens(pointer)
  }))
  const roots = [...pointers.values(), ...typedPointers.map(rule => rule.tokens)]
    .filter(tokens => tokens.length).map(tokens => tokens[0])
  const prefixRules = new Map(Object.entries(prefixes))
  const integerFields = new Set(integers)
  const requiredFields = new Set(required)
  const choices = new Map(Object.entries(enums).map(([field, values]) => [field, new Set(values)]))
  const boundsByField = new Map(Object.entries(ranges))
  const lengthRules = sizeConstraint(lengths, 'string length', value => [...value].length, value => typeof value === 'string')
  const arrayRules = sizeConstraint(arraySizes, 'array size', value => value.length, Array.isArray)
  const allowedFields = closed
    ? new Set([...requiredFields, ...expectedTypes.keys(), ...choices.keys(), ...boundsByField.keys(), ...lengthRules.keys(), ...arrayRules.keys(), ...integerFields, ...prefixRules.keys(), ...roots])
    : null
  let records = 0
  let rejected = 0
  let lineNumber = 0
  const errors = []
  function reject(message) {
    if (!collectErrors) throw new Error(`Line ${lineNumber}: ${message}`)
    rejected++
    if (errors.length < 100) errors.push({ line: lineNumber, message })
  }
  const fields = new Map()
  for (const name of selected ?? []) fields.set(name, { present: 0, types: {} })

  recordsLoop: for await (const line of lines) {
    lineNumber++
    if (!line.trim()) {
      if (strictLines) reject('blank line')
      if (rejected === maxErrors) break
      continue
    }
    let row
    try {
      row = JSON.parse(line)
    } catch {
      reject('invalid JSON')
      if (rejected === maxErrors) break
      continue
    }
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      reject('expected a JSON object')
      if (rejected === maxErrors) break
      continue
    }

    for (const name of requiredFields) {
      if (!Object.hasOwn(row, name)) {
        reject(`missing required field ${JSON.stringify(name)}`)
        if (rejected === maxErrors) break recordsLoop
        continue recordsLoop
      }
    }

    for (const [pointer, tokens] of pointers) {
      if (atPointer(row, tokens) === absent) {
        reject(`missing required path ${JSON.stringify(pointer)}`)
        if (rejected === maxErrors) break recordsLoop
        continue recordsLoop
      }
    }

    for (const { pointer, tokens, type } of typedPointers) {
      const value = atPointer(row, tokens)
      if (value !== absent && jsonType(value) !== type) {
        reject(`path ${JSON.stringify(pointer)} expected ${type}, got ${jsonType(value)}`)
        if (rejected === maxErrors) break recordsLoop
        continue recordsLoop
      }
    }

    const attributes = []
    for (const [name, value] of Object.entries(row)) {
      if (allowedFields && !allowedFields.has(name)) {
        reject(`unexpected field ${JSON.stringify(name)}`)
        if (rejected === maxErrors) break recordsLoop
        continue recordsLoop
      }
      const type = jsonType(value)
      const expected = expectedTypes.get(name)
      if (expected && expected !== type) {
        reject(`field ${JSON.stringify(name)} expected ${expected}, got ${type}`)
        if (rejected === maxErrors) break recordsLoop
        continue recordsLoop
      }
      if (choices.has(name) && !choices.get(name).has(value)) {
        reject(`field ${JSON.stringify(name)} has a disallowed value`)
        if (rejected === maxErrors) break recordsLoop
        continue recordsLoop
      }
      const bounds = boundsByField.get(name)
      if (bounds && (!Number.isFinite(value) ||
          (bounds.min !== undefined && value < bounds.min) ||
          (bounds.max !== undefined && value > bounds.max))) {
        reject(`field ${JSON.stringify(name)} is outside its numeric range`)
        if (rejected === maxErrors) break recordsLoop
        continue recordsLoop
      }
      if (lengthRules.has(name) && !lengthRules.get(name)(value)) {
        reject(`field ${JSON.stringify(name)} does not meet its string length rule`)
        if (rejected === maxErrors) break recordsLoop
        continue recordsLoop
      }
      if (arrayRules.has(name) && !arrayRules.get(name)(value)) {
        reject(`field ${JSON.stringify(name)} does not meet its array size rule`)
        if (rejected === maxErrors) break recordsLoop
        continue recordsLoop
      }
      if (integerFields.has(name) && !Number.isSafeInteger(value)) {
        reject(`field ${JSON.stringify(name)} must be a safe integer`)
        if (rejected === maxErrors) break recordsLoop
        continue recordsLoop
      }
      const prefix = prefixRules.get(name)
      if (prefix && (typeof value !== 'string' || !value.startsWith(prefix))) {
        reject(`field ${JSON.stringify(name)} is missing its required prefix`)
        if (rejected === maxErrors) break recordsLoop
        continue recordsLoop
      }
      attributes.push([name, type, value])
    }
    records++
    for (const [name, type, value] of attributes) {
      if (!fields.has(name)) {
        if (selected) continue
        fields.set(name, { present: 0, types: {} })
      }
      const field = fields.get(name)
      field.present++
      field.types[type] = (field.types[type] ?? 0) + 1
      if (numericStats && type === 'number') {
        const numeric = field.numeric ??= { count: 0, min: null, max: null, nonFinite: 0 }
        if (Number.isFinite(value)) {
          numeric.min = numeric.count ? Math.min(numeric.min, value) : value
          numeric.max = numeric.count ? Math.max(numeric.max, value) : value
          numeric.count++
        } else {
          numeric.nonFinite++
        }
      }
    }
  }

  return {
    records,
    ...(collectErrors && { rejected, errors, truncated: rejected > errors.length }),
    ...(maxErrors !== undefined && { limitReached: rejected === maxErrors }),
    fields: [...fields.keys()].sort().map(name => {
      const { present, types, numeric } = fields.get(name)
      return { name, present, missing: records - present, types, ...(numeric && { numeric }) }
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
        contract: { type: 'string' },
        'collect-errors': { type: 'boolean' },
        'strict-lines': { type: 'boolean' },
        'max-errors': { type: 'string' },
        'numeric-stats': { type: 'boolean' }
      },
      allowPositionals: true
    })
    if (positionals.length !== 1) {
      throw new Error('Usage: node inspect.mjs [--require FIELD] [--field FIELD] [--type FIELD=TYPE] [--contract RULES.json] [--collect-errors] [--strict-lines] [--max-errors N] [--numeric-stats] (FILE | -)')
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
    const limit = values['max-errors']
    if (limit !== undefined && !/^[1-9][0-9]*$/.test(limit)) {
      throw new Error('Error limit must be a positive integer')
    }
    const [file] = positionals
    const input = file === '-' ? process.stdin : createReadStream(file)
    input.setEncoding('utf8')
    const lines = createInterface({ input, crlfDelay: Infinity })
    try {
      const report = await inspect(lines, {
        required, selected: values.field, expectedTypes, closed: contract.closed, requiredPaths: contract.requiredPaths, pathTypes: contract.pathTypes,
        enums: contract.enums, ranges: contract.ranges, lengths: contract.lengths, arraySizes: contract.arraySizes, integers: contract.integers, prefixes: contract.prefixes, collectErrors: values['collect-errors'], numericStats: values['numeric-stats'], strictLines: values['strict-lines'],
        maxErrors: limit === undefined ? undefined : Number(limit)
      })
      console.log(JSON.stringify(report, null, 2))
      if (report.rejected) process.exitCode = 1
    } finally {
      lines.close()
      input.destroy()
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
