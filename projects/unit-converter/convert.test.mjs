import assert from 'node:assert/strict'
import test from 'node:test'
import { convert } from './convert.mjs'

test('converts length, mass and time', () => {
  assert.equal(convert(2, 'km', 'm'), 2000)
  assert.equal(convert(2, 'lb', 'kg'), 0.90718474)
  assert.equal(convert(-2, 'min', 's'), -120)
  assert.equal(convert(Number.MAX_VALUE, 'km', 'km'), Number.MAX_VALUE)
})

test('rejects incompatible units, nonfinite inputs and overflow', () => {
  assert.throws(() => convert(1, 'km', 'lb'), /same kind/)
  assert.throws(() => convert(1, 'parsec', 'm'), /supported/)
  assert.throws(() => convert(Infinity, 'm', 'km'), /finite/)
  assert.throws(() => convert(Number.MAX_VALUE, 'km', 'm'), /numeric range/)
})
