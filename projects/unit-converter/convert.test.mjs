import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { convert } from './convert.mjs'

test('convert electrical current across si scales', () => {
  assert.equal(convert(250, 'mA', 'A'), 0.25)
  assert.throws(() => convert(1, 'mA', 'm'), /same kind/)
})

test('convert electric potential across si scales', () => {
  assert.equal(convert(5, 'kV', 'V'), 5000)
  assert.throws(() => convert(1, 'V', 'A'), /same kind/)
})

test('convert electrical resistance across si scales', () => {
  assert.equal(convert(4.7, 'kohm', 'ohm'), 4700)
  assert.equal(convert(250, 'mohm', 'ohm'), 0.25)
})

test('convert charge and battery capacity units', () => {
  assert.equal(convert(2, 'Ah', 'coulomb'), 7200)
  assert.equal(convert(500, 'mAh', 'Ah'), 0.5)
  assert.throws(() => convert(1, 'Ah', 'A'), /same kind/)
})

test('add capacitance conversions for component values', () => {
  assert.ok(Math.abs(convert(0.1, 'uF', 'nF') - 100) < 1e-12)
  assert.throws(() => convert(1, 'farad', 'F'), /same kind/)
})

test('add inductance conversions for coils', () => {
  assert.ok(Math.abs(convert(2.2, 'mH', 'uH') - 2200) < 1e-12)
  assert.ok(Math.abs(convert(500, 'nH', 'uH') - 0.5) < 1e-12)
})

test('convert electrical conductance between si scales', () => {
  assert.ok(Math.abs(convert(2, 'mS', 'uS') - 2000) < 1e-12)
  assert.throws(() => convert(1, 'S', 'ohm'), /same kind/)
})

test('convert magnetic flux density between tesla and gauss', () => {
  assert.equal(convert(10, 'gauss', 'mT'), 1)
  assert.ok(Math.abs(convert(50, 'uT', 'gauss') - 0.5) < 1e-12)
})

test('convert flow rates for water and air', () => {
  assert.ok(Math.abs(convert(60, 'L/min', 'L/s') - 1) < 1e-12)
  assert.ok(Math.abs(convert(1, 'gal_US/min', 'L/min') - 3.785411784) < 1e-12)
})

test('convert mass flow rates for throughput measurements', () => {
  assert.equal(convert(3600, 'kg/h', 'kg/s'), 1)
  assert.ok(Math.abs(convert(1, 'lb/h', 'kg/h') - 0.45359237) < 1e-12)
  assert.throws(() => convert(1, 'kg/h', 'L/s'), /same kind/)
})

test('add landscape and workshop area units', () => {
  assert.ok(Math.abs(convert(1, 'ft2', 'in2') - 144) < 1e-12)
  assert.ok(Math.abs(convert(1, 'mi2', 'acre') - 640) < 1e-10)
})

test('add millimetre, inch, yard and nautical mile conversions', () => {
  assert.ok(Math.abs(convert(36, 'in', 'yd') - 1) < 1e-12)
  assert.equal(convert(1, 'nmi', 'm'), 1852)
  assert.equal(convert(50, 'mm', 'cm'), 5)
})

test('extend volume conversions for small and cubic measurements', () => {
  assert.equal(convert(1, 'cm3', 'mL'), 1)
  assert.ok(Math.abs(convert(1, 'in3', 'mL') - 16.387064) < 1e-12)
  assert.ok(Math.abs(convert(250, 'uL', 'mL') - 0.25) < 1e-12)
})

test('support laboratory milligrams and metric tonnes', () => {
  assert.equal(convert(2, 't', 'kg'), 2000)
  assert.ok(Math.abs(convert(500, 'ug', 'mg') - 0.5) < 1e-12)
  assert.equal(convert(750, 'mg', 'g'), 0.75)
})

test('add subsecond and fixed-day time conversions', () => {
  assert.equal(convert(2, 'wk', 'd'), 14)
  assert.ok(Math.abs(convert(1500, 'us', 'ms') - 1.5) < 1e-12)
  assert.equal(convert(1, 'd', 'h'), 24)
})

test('support terabyte and tebibyte quantities and transfer rates', () => {
  assert.equal(convert(1, 'TB', 'GB'), 1000)
  assert.equal(convert(1, 'TiB', 'GiB'), 1024)
  assert.equal(convert(1, 'TiB/s', 'GiB/s'), 1024)
})

test('support weather pressure and vacuum gauge scales', () => {
  assert.equal(convert(1013.25, 'hPa', 'mbar'), 1013.25)
  assert.ok(Math.abs(convert(760, 'Torr', 'atm') - 1) < 1e-12)
})

test('support fine angular measurements in milliradians and arcseconds', () => {
  assert.ok(Math.abs(convert(3600, 'arcsec', 'deg') - 1) < 1e-12)
  assert.equal(convert(1000, 'mrad', 'rad'), 1)
})

test('support centimetres per second and industrial line speeds', () => {
  assert.equal(convert(120, 'm/min', 'm/s'), 2)
  assert.ok(Math.abs(convert(60, 'ft/min', 'cm/s') - 30.48) < 1e-12)
})

test('support industrial energy reports in megawatt-hours and gigajoules', () => {
  assert.equal(convert(1, 'MWh', 'kWh'), 1000)
  assert.ok(Math.abs(convert(1, 'MWh', 'GJ') - 3.6) < 1e-12)
  assert.throws(() => convert(1, 'MWh', 'MW'), /same kind/)
})

test('support low-power readings in milliwatts and microwatts', () => {
  assert.equal(convert(250, 'mW', 'W'), 0.25)
  assert.ok(Math.abs(convert(500, 'uW', 'mW') - 0.5) < 1e-12)
})

test('support low-frequency and terahertz measurements', () => {
  assert.equal(convert(1, 'THz', 'GHz'), 1000)
  assert.equal(convert(500, 'mHz', 'Hz'), 0.5)
})

test('convert magnetic flux in webers and maxwells', () => {
  assert.equal(convert(1e8, 'Mx', 'Wb'), 1)
  assert.throws(() => convert(1, 'Wb', 'T'), /same kind/)
})

test('converts length, mass and time', () => {
  assert.equal(convert(2, 'km', 'm'), 2000)
  assert.equal(convert(2, 'lb', 'kg'), 0.90718474)
  assert.equal(convert(-2, 'min', 's'), -120)
  assert.equal(convert(Number.MAX_VALUE, 'km', 'km'), Number.MAX_VALUE)
})

test('lists one family without accepting inherited object names', () => {
  const cli = fileURLToPath(new URL('./convert.mjs', import.meta.url))
  const run = name => spawnSync(process.execPath, [cli, '--list-family', name], { encoding: 'utf8' })
  assert.deepEqual(JSON.parse(run('temperature').stdout), ['C', 'F', 'K'])
  const invalid = run('toString')
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /Unknown measurement family/)
})

test('reports all compatible results with requested formatting', () => {
  const cli = fileURLToPath(new URL('./convert.mjs', import.meta.url))
  const run = (...args) => spawnSync(process.execPath, [cli, '--to-all', ...args], { encoding: 'utf8' })
  const result = run('0', 'C', '--places=2')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), { C: '0.00', F: '32.00', K: '273.15' })
  const invalid = run('bad', 'C')
  assert.equal(invalid.status, 1)
  assert.equal(invalid.stdout, '')
})

test('prints linear scaling factors and rejects affine or reciprocal pairs', () => {
  const cli = fileURLToPath(new URL('./convert.mjs', import.meta.url))
  const run = (...args) => spawnSync(process.execPath, [cli, '--factor', ...args], { encoding: 'utf8' })
  assert.equal(run('km', 'm', '--places=2').stdout.trim(), '1000.00')
  assert.match(run('C', 'F').stderr, /linear measurement family/)
  assert.match(run('min/km', 'km/h').stderr, /linear measurement family/)
})

test('formats significant digits for both tiny and large conversions', () => {
  const cli = fileURLToPath(new URL('./convert.mjs', import.meta.url))
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })
  assert.equal(run('0.001234', 'cm', 'm', '--significant=3').stdout.trim(), '0.0000123')
  assert.equal(run('12345', 'km', 'm', '--significant=3').stdout.trim(), '1.23e+7')
  assert.match(run('1', 'km', 'm', '--places=2', '--significant=3').stderr, /Choose either/)
})

test('round-trips JSON Lines batches and reports malformed input by physical line', () => {
  const cli = fileURLToPath(new URL('./convert.mjs', import.meta.url))
  const run = input => spawnSync(process.execPath, [cli, '--batch', 'km', 'm', '--jsonl', '--details'],
    { input, encoding: 'utf8' })
  const valid = run('1\r\n\r\n2\r\n')
  assert.equal(valid.status, 0, valid.stderr)
  assert.deepEqual(valid.stdout.trimEnd().split(/\r?\n/).map(line => JSON.parse(line).result), [1000, 2000])
  const invalid = run('1\n\n{\n')
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /Invalid JSON on line 3/)
  assert.equal(invalid.stdout, '')
  const wrongType = run('1\n\n"bad"\n')
  assert.equal(wrongType.status, 1)
  assert.match(wrongType.stderr, /Line 3: Enter a finite number/)
  assert.equal(wrongType.stdout, '')
})

test('reads a named batch file and rejects files on single conversions', () => {
  const cli = fileURLToPath(new URL('./convert.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [cli, '--batch', 'km', 'm', '--file=' + fileURLToPath(new URL('../../package.json', import.meta.url))], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Expected a JSON array of numbers/)
  const single = spawnSync(process.execPath, [cli, '1', 'km', 'm', '--file=missing.json'], { encoding: 'utf8' })
  assert.match(single.stderr, /requires a batch command/)
})

test('lists compatible symbols including reciprocal targets', () => {
  const cli = fileURLToPath(new URL('./convert.mjs', import.meta.url))
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })
  const result = run('--compatible', 'min/km')
  assert.equal(result.status, 0, result.stderr)
  const targets = JSON.parse(result.stdout)
  assert.ok(targets.includes('min/mi'))
  assert.ok(targets.includes('km/h'))
  assert.ok(!targets.includes('kg'))
  assert.match(run('--compatible', 'missing').stderr, /Unknown unit/)
  assert.match(run('--help').stdout, /--compatible UNIT/)
})

test('batch conversion accepts positive-only units and still validates empty requests', () => {
  const cli = fileURLToPath(new URL('./convert.mjs', import.meta.url))
  const run = (from, to, input) => spawnSync(process.execPath, [cli, '--batch', from, to, '--places=2'],
    { input, encoding: 'utf8' })
  const pace = run('min/km', 'km/h', '[5,6]')
  assert.equal(pace.status, 0, pace.stderr)
  assert.deepEqual(JSON.parse(pace.stdout), ['12.00', '10.00'])
  const empty = run('mpg_US', 'L/100km', '[]')
  assert.equal(empty.status, 0, empty.stderr)
  assert.deepEqual(JSON.parse(empty.stdout), [])
  assert.match(run('missing', 'km/h', '[]').stderr, /same kind/)
  assert.match(run('min/km', 'km/h', '[5,0]').stderr, /Value 2/)
})

test('converts fuel consumption reciprocally in both directions', () => {
  assert.equal(convert(10, 'L/100km', 'km/L'), 10)
  assert.ok(Math.abs(convert(30, 'mpg_US', 'L/100km') - 7.8405) < 0.0001)
  assert.equal(convert(10, 'L/100km', 'L/km'), 0.1)
  assert.throws(() => convert(0, 'L/100km', 'mpg_imp'), /must be positive/)
  assert.throws(() => convert(1, 'L/100km', 'L'), /same kind/)
})

test('distinguishes U.S. and imperial mileage', () => {
  assert.ok(Math.abs(convert(30, 'mpg_US', 'km/L') - 12.7543) < 0.0001)
  assert.ok(Math.abs(convert(30, 'mpg_US', 'mpg_imp') - 36.0285) < 0.0001)
  assert.throws(() => convert(-1, 'mpg_US', 'km/L'), /Fuel economy must be positive/)
})

test('converts pace and speed reciprocally while rejecting nonpositive inputs', () => {
  assert.ok(Math.abs(convert(5, 'min/km', 'km/h') - 12) < 1e-12)
  assert.ok(Math.abs(convert(10, 'mph', 'min/mi') - 6) < 1e-12)
  assert.throws(() => convert(0, 'km/h', 'min/km'), /must be positive/)
  assert.throws(() => convert(Number.MIN_VALUE, 'min/km', 'km/h'), /outside the numeric range/)
})

test('converts running pace in seconds and minutes per distance', () => {
  assert.equal(convert(300, 's/km', 'min/km'), 5)
  assert.ok(Math.abs(convert(5, 'min/km', 'min/mi') - 8.04672) < 1e-12)
  assert.throws(() => convert(0, 'min/km', 's/km'), /Pace must be positive/)
})

test('converts torque and distinguishes torque from energy', () => {
  assert.ok(Math.abs(convert(12, 'lbf*in', 'lbf*ft') - 1) < 1e-12)
  assert.ok(Math.abs(convert(1, 'lbf*ft', 'N*m') - 1.3558179483314004) < 1e-12)
  assert.throws(() => convert(1, 'N*m', 'J'), /same kind/)
})

test('converts force and keeps pounds-force separate from pounds of mass', () => {
  assert.equal(convert(1, 'lbf', 'N'), 4.4482216152605)
  assert.equal(convert(2, 'kgf', 'N'), 19.6133)
  assert.throws(() => convert(1, 'lbf', 'lb'), /same kind/)
})

test('converts signed acceleration and keeps gravity distinct from grams', () => {
  assert.equal(convert(1, 'g0', 'm/s2'), 9.80665)
  assert.equal(convert(-10, 'ft/s2', 'm/s2'), -3.048)
  assert.equal(convert(150, 'cm/s2', 'm/s2'), 1.5)
  assert.throws(() => convert(1, 'g0', 'g'), /same kind/)
})

test('converts density without confusing mass and volume units', () => {
  assert.equal(convert(1, 'g/cm3', 'kg/m3'), 1000)
  assert.equal(convert(75, 'g/L', 'kg/m3'), 75)
  const density = convert(4, 'lb/ft3', 'kg/m3')
  assert.ok(Math.abs(convert(density, 'kg/m3', 'lb/ft3') - 4) < 1e-12)
  assert.throws(() => convert(1, 'g/L', 'g'), /same kind/)
})

test('converts link rates between decimal bits and binary bytes per second', () => {
  assert.equal(convert(80, 'Mbit/s', 'MB/s'), 10)
  assert.equal(convert(1, 'MiB/s', 'bit/s'), 8388608)
  assert.ok(Math.abs(convert(1, 'Gbit/s', 'MiB/s') - 119.20928955078125) < 1e-12)
  assert.throws(() => convert(80, 'Mbit/s', 'MB'), /same kind/)
})

test('converts signed temperature differences without absolute offsets', () => {
  assert.equal(convert(18, 'delta_F', 'delta_C'), 10)
  assert.equal(convert(-10, 'delta_C', 'delta_K'), -10)
  assert.ok(Math.abs(convert(10, 'delta_K', 'delta_F') - 18) < 1e-12)
  assert.throws(() => convert(18, 'delta_F', 'C'), /same kind/)
})

test('converts temperature offsets and enforces absolute zero', () => {
  assert.ok(Math.abs(convert(32, 'F', 'C')) < 1e-10)
  assert.ok(Math.abs(convert(100, 'C', 'F') - 212) < 1e-10)
  assert.equal(convert(0, 'K', 'C'), -273.15)
  assert.equal(convert(-459.67, 'F', 'K'), 0)
  assert.equal(convert(Number.MAX_VALUE, 'C', 'C'), Number.MAX_VALUE)
  assert.throws(() => convert(-0.01, 'K', 'C'), /absolute zero/)
  assert.throws(() => convert(0, 'K', 'm'), /same kind/)
})

test('distinguishes decimal bytes, binary bytes and bits', () => {
  assert.equal(convert(8, 'bit', 'B'), 1)
  assert.equal(convert(1, 'kB', 'B'), 1000)
  assert.equal(convert(1, 'KiB', 'B'), 1024)
  assert.equal(convert(2, 'GiB', 'MiB'), 2048)
  assert.throws(() => convert(1, 'kb', 'B'), /supported/)
})

test('CLI lists supported units and rejects extra list arguments', () => {
  const cli = fileURLToPath(new URL('./convert.mjs', import.meta.url))
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })
  const list = run('--list')
  assert.equal(list.status, 0)
  assert.match(list.stdout, /^length: m km cm mi ft mm in yd nmi$/m)
  assert.match(list.stdout, /^temperature: C F K$/m)
  assert.match(list.stdout, /^data: .*MiB/m)
  assert.equal(run('--list', 'extra').status, 1)
  const json = run('--list-json')
  assert.equal(json.status, 0)
  assert.deepEqual(JSON.parse(json.stdout).temperature, ['C', 'F', 'K'])
  assert.ok(JSON.parse(json.stdout).speed.includes('km/h'))
  assert.equal(run('--list-json', '--places=2').status, 1)
})

test('batch CLI converts in input order and reports invalid values without partial output', () => {
  const cli = fileURLToPath(new URL('./convert.mjs', import.meta.url))
  const run = (input, from = 'km', to = 'm') =>
    spawnSync(process.execPath, [cli, '--batch', from, to], { encoding: 'utf8', input })
  assert.deepEqual(JSON.parse(run('[1, -2, 0]').stdout), [1000, -2000, 0])
  assert.deepEqual(JSON.parse(run('[]').stdout), [])
  assert.equal(run('[]', 'kg', 'm').status, 1)
  assert.equal(run('{}').status, 1)
  const invalid = run('[1, "2"]')
  assert.equal(invalid.status, 1)
  assert.equal(invalid.stdout, '')
  assert.match(invalid.stderr, /Value 2/)
})

test('mixed batches preserve input order and fail without partial output', () => {
  const cli = fileURLToPath(new URL('./convert.mjs', import.meta.url))
  const run = entries => spawnSync(process.execPath, [cli, '--mixed'], {
    encoding: 'utf8', input: JSON.stringify(entries)
  })
  const good = { value: 2, from: 'km', to: 'm' }
  assert.deepEqual(JSON.parse(run([good, { value: 2, from: 'min', to: 's' }]).stdout), [2000, 120])
  const failed = run([good, null])
  assert.equal(failed.status, 1)
  assert.equal(failed.stdout, '')
  assert.match(failed.stderr, /Value 2/)
  assert.equal(run({}).status, 1)
})

test('formats fixed decimal places in single and batch output without losing trailing zeros', () => {
  const cli = fileURLToPath(new URL('./convert.mjs', import.meta.url))
  const run = (args, input) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', input })
  assert.equal(run(['-2', 'km', 'm', '--places=2']).stdout.trim(), '-2000.00')
  assert.equal(run(['1', 'm', 'ft', '--places=2']).stdout.trim(), '3.28')
  assert.deepEqual(JSON.parse(run(['--batch', 'km', 'm', '--places=1'], '[1,2]').stdout),
    ['1000.0', '2000.0'])
  assert.equal(run(['1', 'm', 'm', '--places=16']).status, 1)
  assert.equal(run(['1e21', 'm', 'm', '--places=2']).status, 1)
})

test('converts area measurements without mixing unit families', () => {
  assert.equal(convert(2, 'ha', 'm2'), 20000)
  assert.ok(Math.abs(convert(1, 'acre', 'ft2') - 43560) < 1e-8)
  assert.throws(() => convert(1, 'ft2', 'ft'), /same kind/)
})

test('converts volume measurements without mixing unit families', () => {
  assert.equal(convert(1, 'm3', 'L'), 1000)
  assert.equal(convert(1, 'gal_US', 'L'), 3.785411784)
  assert.equal(convert(1, 'gal_imp', 'L'), 4.54609)
  assert.throws(() => convert(1, 'gal', 'L'), /same kind/)
})

test('converts speed measurements without mixing unit families', () => {
  assert.ok(Math.abs(convert(36, 'km/h', 'm/s') - 10) < 1e-12)
  assert.ok(Math.abs(convert(1, 'kn', 'km/h') - 1.852) < 1e-12)
  assert.throws(() => convert(1, 'mph', 'mi'), /same kind/)
})

test('converts pressure measurements without mixing unit families', () => {
  assert.equal(convert(1, 'atm', 'Pa'), 101325)
  assert.equal(convert(2, 'bar', 'kPa'), 200)
  assert.ok(Math.abs(convert(1, 'psi', 'Pa') - 6894.757293168) < 1e-8)
  assert.throws(() => convert(1, 'Pa', 'kg'), /same kind/)
})

test('converts energy measurements', () => {
  assert.equal(convert(1, 'kWh', 'MJ'), 3.6)
  assert.equal(convert(5, 'kcal', 'kJ'), 20.92)
  assert.throws(() => convert(1, 'Wh', 'h'), /same kind/)
})

test('converts power measurements', () => {
  assert.equal(convert(1, 'hp_electric', 'W'), 746)
  assert.equal(convert(1, 'hp_metric', 'W'), 735.49875)
  assert.throws(() => convert(1, 'W', 'Wh'), /same kind/)
})

test('converts angle measurements', () => {
  assert.equal(convert(180, 'deg', 'rad'), Math.PI)
  assert.equal(convert(-0.25, 'turn', 'deg'), -90)
  assert.ok(Math.abs(convert(60, 'arcmin', 'deg') - 1) < 1e-12)
})

test('converts frequency measurements', () => {
  assert.equal(convert(7200, 'rpm', 'Hz'), 120)
  assert.equal(convert(2.4, 'GHz', 'MHz'), 2400)
  assert.throws(() => convert(1, 'Hz', 's'), /same kind/)
})

test('detailed output keeps units, input values and requested precision', () => {
  const cli = fileURLToPath(new URL('./convert.mjs', import.meta.url))
  const run = (args, input) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', input })
  assert.deepEqual(JSON.parse(run(['2', 'km', 'm', '--details', '--places=2']).stdout),
    { value: 2, from: 'km', to: 'm', result: '2000.00' })
  const mixed = run(['--mixed', '--places=0', '--details'], '[{"value":2,"from":"min","to":"s"}]')
  assert.deepEqual(JSON.parse(mixed.stdout), [{ value: 2, from: 'min', to: 's', result: '120' }])
  assert.equal(run(['--list-json', '--details']).status, 1)
  assert.equal(run(['1', 'm', 'm', '--details', '--details']).status, 1)
})

test('rejects incompatible units, nonfinite inputs and overflow', () => {
  assert.throws(() => convert(1, 'km', 'lb'), /same kind/)
  assert.throws(() => convert(1, 'parsec', 'm'), /supported/)
  assert.throws(() => convert(Infinity, 'm', 'km'), /finite/)
  assert.throws(() => convert(Number.MAX_VALUE, 'km', 'm'), /numeric range/)
})
