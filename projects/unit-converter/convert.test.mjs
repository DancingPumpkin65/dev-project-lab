import assert from 'node:assert/strict'
import test from 'node:test'
import { convert } from './convert.mjs'

test('converts length, mass and time', () => {
  assert.equal(convert(2, 'km', 'm'), 2000)
  assert.equal(convert(2, 'lb', 'kg'), 0.90718474)
  assert.equal(convert(-2, 'min', 's'), -120)
  assert.equal(convert(Number.MAX_VALUE, 'km', 'km'), Number.MAX_VALUE)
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

test('rejects incompatible units, nonfinite inputs and overflow', () => {
  assert.throws(() => convert(1, 'km', 'lb'), /same kind/)
  assert.throws(() => convert(1, 'parsec', 'm'), /supported/)
  assert.throws(() => convert(Infinity, 'm', 'km'), /finite/)
  assert.throws(() => convert(Number.MAX_VALUE, 'km', 'm'), /numeric range/)
})
