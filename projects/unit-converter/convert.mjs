import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const mileInKilometres = 1.609344
const usGallonsInLitres = 3.785411784
const imperialGallonsInLitres = 4.54609
const poundForce = 0.45359237 * 9.80665

const dataSizes = new Map([
  ['bit', 1 / 8], ['B', 1], ['kB', 1000], ['MB', 1000 ** 2], ['GB', 1000 ** 3],
  ['KiB', 1024], ['MiB', 1024 ** 2], ['GiB', 1024 ** 3], ['TB', 1000 ** 4], ['TiB', 1024 ** 4]
])

const dataRates = new Map([...dataSizes].map(([symbol, factor]) => [symbol + '/s', factor]))
dataRates.set('kbit/s', dataSizes.get('kB') / 8)
dataRates.set('Mbit/s', dataSizes.get('MB') / 8)
dataRates.set('Gbit/s', dataSizes.get('GB') / 8)

const groups = {
  current: new Map([['A', 1], ['mA', 0.001], ['uA', 0.000001], ['kA', 1000]]),
  voltage: new Map([['V', 1], ['mV', 0.001], ['uV', 0.000001], ['kV', 1000]]),
  resistance: new Map([['ohm', 1], ['kohm', 1000], ['Mohm', 1000000], ['mohm', 0.001]]),
  electricCharge: new Map([['coulomb', 1], ['Ah', 3600], ['mAh', 3.6], ['uAh', 0.0036]]),
  capacitance: new Map([['farad', 1], ['mF', 0.001], ['uF', 0.000001], ['nF', 1e-9], ['pF', 1e-12]]),
  inductance: new Map([['H', 1], ['mH', 0.001], ['uH', 0.000001], ['nH', 1e-9]]),
  conductance: new Map([['S', 1], ['mS', 1e-3], ['uS', 1e-6], ['nS', 1e-9]]),
  magneticFlux: new Map([['Wb', 1], ['mWb', 1e-3], ['uWb', 1e-6], ['Mx', 1e-8]]),
  magneticFluxDensity: new Map([['T', 1], ['mT', 1e-3], ['uT', 1e-6], ['gauss', 1e-4]]),
  length: new Map([['m', 1], ['km', 1000], ['cm', 0.01], ['mi', 1609.344], ['ft', 0.3048], ['mm', 0.001], ['in', 0.0254], ['yd', 0.9144], ['nmi', 1852]]),
  mass: new Map([['kg', 1], ['g', 0.001], ['mg', 1e-6], ['ug', 1e-9], ['t', 1000], ['lb', 0.45359237], ['oz', 0.028349523125]]),
  time: new Map([['s', 1], ['ms', 1e-3], ['us', 1e-6], ['ns', 1e-9], ['min', 60], ['h', 3600], ['d', 86400], ['wk', 604800]]),
  area: new Map([['m2', 1], ['cm2', 0.0001], ['km2', 1e6], ['ft2', 0.3048 ** 2], ['ha', 10000], ['acre', 43560 * 0.3048 ** 2], ['mm2', 1e-6], ['in2', 0.0254 ** 2], ['yd2', 0.9144 ** 2], ['mi2', 1609.344 ** 2]]),
  volume: new Map([['L', 1], ['mL', 0.001], ['uL', 1e-6], ['cL', 0.01], ['cm3', 0.001], ['in3', 1000 * 0.0254 ** 3], ['m3', 1000], ['ft3', 1000 * 0.3048 ** 3], ['gal_US', usGallonsInLitres], ['gal_imp', imperialGallonsInLitres]]),
  volumeFlow: new Map([['L/s', 1], ['L/min', 1 / 60], ['m3/h', 1000 / 3600], ['gal_US/min', usGallonsInLitres / 60]]),
  massFlow: new Map([['kg/s', 1], ['kg/h', 1 / 3600], ['g/s', 0.001], ['lb/h', 0.45359237 / 3600]]),
  density: new Map([['kg/m3', 1], ['g/cm3', 1000], ['kg/L', 1000], ['g/L', 1], ['lb/ft3', 0.45359237 / 0.3048 ** 3]]),
  speed: new Map([['m/s', 1], ['km/h', 1000 / 3600], ['mph', 1609.344 / 3600], ['ft/s', 0.3048], ['cm/s', 0.01], ['m/min', 1 / 60], ['ft/min', 0.3048 / 60], ['kn', 1852 / 3600]]),
  pace: new Map([['s/km', 1 / 1000], ['min/km', 60 / 1000], ['s/mi', 1 / 1609.344], ['min/mi', 60 / 1609.344]]),
  fuelEconomy: new Map([['km/L', 1], ['mpg_US', mileInKilometres / usGallonsInLitres], ['mpg_imp', mileInKilometres / imperialGallonsInLitres]]),
  fuelConsumption: new Map([['L/100km', 0.01], ['L/km', 1]]),
  acceleration: new Map([['m/s2', 1], ['cm/s2', 0.01], ['ft/s2', 0.3048], ['g0', 9.80665]]),
  force: new Map([['N', 1], ['kN', 1000], ['lbf', poundForce], ['kgf', 9.80665]]),
  torque: new Map([['N*m', 1], ['kN*m', 1000], ['lbf*ft', poundForce * 0.3048], ['lbf*in', poundForce * 0.0254]]),
  pressure: new Map([['Pa', 1], ['kPa', 1000], ['MPa', 1e6], ['bar', 100000], ['hPa', 100], ['mbar', 100], ['atm', 101325], ['Torr', 101325 / 760], ['psi', poundForce / 0.0254 ** 2]]),
  energy: new Map([['J', 1], ['kJ', 1000], ['MJ', 1e6], ['GJ', 1e9], ['Wh', 3600], ['kWh', 3.6e6], ['MWh', 3.6e9], ['cal', 4.184], ['kcal', 4184]]),
  power: new Map([['W', 1], ['mW', 1e-3], ['uW', 1e-6], ['kW', 1000], ['MW', 1e6], ['hp_electric', 746], ['hp_metric', 735.49875]]),
  angle: new Map([['rad', 1], ['deg', Math.PI / 180], ['turn', 2 * Math.PI], ['grad', Math.PI / 200], ['arcmin', Math.PI / 10800], ['arcsec', Math.PI / 648000], ['mrad', 0.001]]),
  temperatureDifference: new Map([['delta_C', 1], ['delta_F', 5 / 9], ['delta_K', 1]]),
  frequency: new Map([['Hz', 1], ['mHz', 1e-3], ['uHz', 1e-6], ['THz', 1e12], ['kHz', 1000], ['MHz', 1e6], ['GHz', 1e9], ['rpm', 1 / 60]]),
  data: dataSizes,
  dataRate: dataRates
}

const temperatures = new Map([
  ['C', { zero: -273.15, scale: 1 }],
  ['F', { zero: -459.67, scale: 5 / 9 }],
  ['K', { zero: 0, scale: 1 }]
])

function convertTemperature(value, from, to) {
  if (value < from.zero) throw new Error('Temperature is below absolute zero')
  if (from === to) return value
  return (value - from.zero) * (from.scale / to.scale) + to.zero
}

export function unitCatalog() {
  return Object.fromEntries(Object.entries({ ...groups, temperature: temperatures })
    .map(([name, units]) => [name, [...units.keys()]]))
}

export function convert(value, from, to) {
  if (!Number.isFinite(value)) throw new Error('Enter a finite number')
  const group = Object.values(groups).find(group => group.has(from) && group.has(to))
  const paceToSpeed = groups.pace.has(from) && groups.speed.has(to)
  const speedToPace = groups.speed.has(from) && groups.pace.has(to)
  const economyToConsumption = groups.fuelEconomy.has(from) && groups.fuelConsumption.has(to)
  const consumptionToEconomy = groups.fuelConsumption.has(from) && groups.fuelEconomy.has(to)
  const fuelConversion = group === groups.fuelEconomy || group === groups.fuelConsumption
    || economyToConsumption || consumptionToEconomy
  if (fuelConversion && value <= 0) throw new Error('Fuel economy must be positive')
  if (group === groups.pace && value <= 0) throw new Error('Pace must be positive')
  if ((paceToSpeed || speedToPace) && value <= 0) throw new Error('Pace and speed must be positive for reciprocal conversions')
  const temperature = temperatures.has(from) && temperatures.has(to)
  if (!group && !temperature && !paceToSpeed && !speedToPace && !fuelConversion) throw new Error('Use two supported units of the same kind')
  let result
  if (temperature) result = convertTemperature(value, temperatures.get(from), temperatures.get(to))
  else if (group) result = value * (group.get(from) / group.get(to))
  else if (fuelConversion) {
    const economy = groups.fuelEconomy.get(from) ?? groups.fuelEconomy.get(to)
    const consumption = groups.fuelConsumption.get(from) ?? groups.fuelConsumption.get(to)
    result = (1 / (economy * consumption)) / value
  } else {
    const factor = paceToSpeed ? groups.pace.get(from) * groups.speed.get(to)
      : groups.speed.get(from) * groups.pace.get(to)
    result = (1 / factor) / value
  }
  if (!Number.isFinite(result)) throw new Error('Result is outside the numeric range')
  return result
}

function batchValues(requests, perform, expected, lines) {
  if (!Array.isArray(requests)) throw new Error(expected)
  return requests.map((request, index) => {
    try {
      return perform(request)
    } catch (error) {
      const location = lines ? `Line ${lines[index]}` : `Value ${index + 1}`
      throw new Error(`${location}: ${error.message}`, { cause: error })
    }
  })
}

function readBatch(inputFile, jsonl) {
  const source = readFileSync(inputFile ?? 0, 'utf8').replace(/^\uFEFF/, '')
  if (!jsonl) return { rows: JSON.parse(source) }
  const rows = []
  const lines = []
  for (const [index, line] of source.split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    try {
      rows.push(JSON.parse(line))
      lines.push(index + 1)
    } catch (error) {
      throw new Error(`Invalid JSON on line ${index + 1}`, { cause: error })
    }
  }
  return { rows, lines }
}

export function compatibleTargets(from) {
  const units = [...Object.values(groups), temperatures].flatMap(group => [...group.keys()])
  if (!units.includes(from)) throw new Error(`Unknown unit: ${from}`)
  return units.filter(to => {
    try {
      convert(1, from, to)
      return true
    } catch {
      return false
    }
  })
}

const usage = 'Usage: node convert.mjs VALUE FROM TO [--places=N] [--details]'
const help = `${usage}

Discovery
  --list             List unit symbols by family
  --list-json        Print the unit catalog as JSON
  --list-family NAME Print the symbols for one measurement family
  --to-all VALUE UNIT  Convert to each compatible target as JSON
  --factor FROM TO   Print the multiplier for a same-family linear conversion
  --compatible UNIT  List valid targets for UNIT as a JSON array
  -h, --help         Show this help

Batch input (read JSON from standard input)
  --batch FROM TO    Convert an array of numbers
  --mixed            Convert an array of { value, from, to } records
  --file=PATH        Read batch input from a file
  --jsonl            Read and write one JSON record per line

Output (single and batch conversions)
  --places=N         Use 0 to 15 fixed decimal places
  --significant=N    Use 1 to 15 significant digits
  --details          Include the input and units in each result`

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2)
    let places
    let significant
    let details = false
    let inputFile
    let jsonl = false
    while (args.at(-1) === '--jsonl' || args.at(-1) === '--details' || args.at(-1)?.startsWith('--places=') || args.at(-1)?.startsWith('--significant=') || args.at(-1)?.startsWith('--file=')) {
      const option = args.pop()
      if (option === '--jsonl') {
        if (jsonl) throw new Error('Use --jsonl only once')
        jsonl = true
      } else if (option === '--details') {
        if (details) throw new Error('Use --details only once')
        details = true
      } else if (option.startsWith('--file=')) {
        const path = option.slice('--file='.length)
        if (inputFile !== undefined || !path) throw new Error('Specify one nonempty input filename')
        inputFile = path
      } else if (option.startsWith('--significant=')) {
        const digits = option.slice('--significant='.length)
        if (significant !== undefined || !/^(?:[1-9]|1[0-5])$/.test(digits)) {
          throw new Error('Specify significant digits once, as an integer from 1 to 15')
        }
        significant = Number(digits)
      } else {
        const digits = option.slice('--places='.length)
        if (places !== undefined || !/^(?:[0-9]|1[0-5])$/.test(digits)) {
          throw new Error('Specify decimal places once, as an integer from 0 to 15')
        }
        places = Number(digits)
      }
    }
    if (places !== undefined && significant !== undefined) throw new Error('Choose either --places or --significant')
    const [value, from, to] = args
    if (!['--batch', '--mixed'].includes(value)) {
      if (inputFile !== undefined) throw new Error('--file requires a batch command')
      if (jsonl) throw new Error('--jsonl requires a batch command')
    }
    const printBatch = results => {
      if (!jsonl) console.log(JSON.stringify(results))
      else if (results.length) console.log(results.map(result => JSON.stringify(result)).join('\n'))
    }
    const format = number => {
      if (significant !== undefined) return number.toPrecision(significant)
      if (places === undefined) return number
      if (Math.abs(number) >= 1e21) throw new Error('Value is too large for fixed decimal output')
      return number.toFixed(places)
    }
    const resultFor = (input, from, to) => {
      const result = format(convert(input, from, to))
      return details ? { value: input, from, to, result } : result
    }
    if (args.length === 1 && ['--help', '-h'].includes(value) && places === undefined && significant === undefined && !details) {
      console.log(help)
    } else if (args.length === 3 && value === '--factor' && !details) {
      const group = Object.values(groups).find(group => group.has(from) && group.has(to))
      if (!group) throw new Error('--factor requires two units from a linear measurement family')
      console.log(format(group.get(from) / group.get(to)))
    } else if (args.length === 2 && value === '--list-family' && places === undefined && significant === undefined && !details) {
      const catalog = { ...groups, temperature: temperatures }
      if (!Object.hasOwn(catalog, from)) throw new Error(`Unknown measurement family: ${from}`)
      console.log(JSON.stringify([...catalog[from].keys()]))
    } else if (args.length === 2 && value === '--compatible' && places === undefined && significant === undefined && !details) {
      console.log(JSON.stringify(compatibleTargets(from)))
    } else if (args.length === 3 && value === '--to-all' && !details) {
      if (!from.trim()) throw new Error('Enter a finite number')
      const targets = compatibleTargets(to)
      const entries = targets.map(target => [target, format(convert(Number(from), to, target))])
      console.log(JSON.stringify(Object.fromEntries(entries)))
    } else if (args.length === 1 && ['--list', '--list-json'].includes(value) && places === undefined && significant === undefined && !details) {
      const catalog = unitCatalog()
      if (value === '--list-json') console.log(JSON.stringify(catalog))
      else for (const [name, units] of Object.entries(catalog)) console.log(`${name}: ${units.join(' ')}`)
    } else if (args.length === 3 && value === '--batch') {
      const { rows: values, lines } = readBatch(inputFile, jsonl)
      // Validate the units even for an empty batch. Positive-only families accept one.
      convert(1, from, to)
      const results = batchValues(values, entry => resultFor(entry, from, to), 'Expected a JSON array of numbers', lines)
      printBatch(results)
    } else if (args.length === 1 && value === '--mixed') {
      const { rows: requests, lines } = readBatch(inputFile, jsonl)
      const results = batchValues(requests, request => {
        if (!request || typeof request !== 'object' || Array.isArray(request)) {
          throw new Error('Expected an object with value, from and to')
        }
        return resultFor(request.value, request.from, request.to)
      }, 'Expected a JSON array of conversion requests', lines)
      printBatch(results)
    } else {
      if (args.length !== 3 || !value.trim() || value === '--list') {
        throw new Error('Usage: node convert.mjs (VALUE FROM TO | --list | --list-json | --batch FROM TO | --mixed) [--places=N] [--details]')
      }
      const result = resultFor(Number(value), from, to)
      console.log(details ? JSON.stringify(result) : result)
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
