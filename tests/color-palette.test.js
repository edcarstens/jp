import test from 'node:test'
import assert from 'node:assert/strict'
import { createColorPalette } from '../src/visual/color-palette.js'

test('creates a distinct color for every ball and juggler index', () => {
  for (const count of [2, 5, 8]) {
    const colors = createColorPalette(count, 0.75, 0.55)
    assert.equal(colors.length, count)
    assert.equal(new Set(colors.map(color => color.getHex())).size, count)
  }
})

test('supports empty patterns and rejects invalid palette settings', () => {
  assert.deepEqual(createColorPalette(0, 0.75, 0.55), [])
  assert.throws(() => createColorPalette(-1, 0.75, 0.55), /non-negative integer/)
  assert.throws(() => createColorPalette(2, 1.1, 0.55), /between 0 and 1/)
})
