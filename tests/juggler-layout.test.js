import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createDefaultJugglerPositions,
  resolveJugglerPositions,
} from '../src/scene/juggler-layout.js'

test('places multiple jugglers on a regular inward-facing circle', () => {
  for (const jugglers of [['A', 'B'], ['A', 'B', 'C']]) {
    const positions = createDefaultJugglerPositions(jugglers)
    const placements = jugglers.map(juggler => positions[juggler])
    for (let index = 0; index < placements.length; index++) {
      const current = placements[index]
      const next = placements[(index + 1) % placements.length]
      const distance = Math.hypot(
        current.position[0] - next.position[0],
        current.position[2] - next.position[2],
      )
      assert.ok(Math.abs(distance - 3.5) < 1e-9)

      const forward = [Math.sin(current.yaw), Math.cos(current.yaw)]
      const towardCenter = [-current.position[0], -current.position[2]]
      const length = Math.hypot(...towardCenter)
      assert.ok(Math.abs(forward[0] - towardCenter[0] / length) < 1e-9)
      assert.ok(Math.abs(forward[1] - towardCenter[1] / length) < 1e-9)
    }
  }
})

test('keeps a single juggler centered', () => {
  assert.deepEqual(createDefaultJugglerPositions(['A']), {
    A: { position: [0, 0, 0], yaw: 0 },
  })
})

test('orders numbered jugglers by index instead of hand-sequence order', () => {
  const positions = createDefaultJugglerPositions(['A0', 'A2', 'A4', 'A1', 'A3'])
  const radius = 3.5 / (2 * Math.sin(Math.PI / 5))

  for (let index = 0; index < 5; index++) {
    const position = positions[`A${index}`].position
    const angle = 2 * Math.PI * index / 5
    assert.ok(Math.abs(position[0] - radius * Math.cos(angle)) < 1e-9)
    assert.ok(Math.abs(position[2] - radius * Math.sin(angle)) < 1e-9)
  }
})

test('uses complete custom positions keyed by juggler label', () => {
  const positions = resolveJugglerPositions(JSON.stringify({
    A: { position: [-1.75, 0, 0], facing: [1, 0, 0] },
    B: { position: [1.75, 0, 0], facing: [-1, 0, 0] },
  }), ['A', 'B'])

  assert.deepEqual(positions.A.position, [-1.75, 0, 0])
  assert.deepEqual(positions.B.position, [1.75, 0, 0])
  assert.ok(Math.abs(positions.A.yaw - Math.PI / 2) < 1e-9)
  assert.ok(Math.abs(positions.B.yaw + Math.PI / 2) < 1e-9)
})

test('supports yawDegrees as an alternative custom facing option', () => {
  const positions = resolveJugglerPositions(JSON.stringify({
    A: { position: [-1.75, 0, 0], yawDegrees: 90 },
  }), ['A'])

  assert.ok(Math.abs(positions.A.yaw - Math.PI / 2) < 1e-9)
})

test('rejects invalid, missing, and unknown custom juggler positions', () => {
  assert.throws(
    () => resolveJugglerPositions('{', ['A']),
    /Invalid juggler_positions JSON/,
  )
  assert.throws(
    () => resolveJugglerPositions('{"A":{"position":[0,0],"yawDegrees":0}}', ['A']),
    /position \[x, y, z\]/,
  )
  assert.throws(
    () => resolveJugglerPositions('{"A":{"position":[0,0,0],"facing":[0,0,0]}}', ['A']),
    /horizontal direction/,
  )
  assert.throws(
    () => resolveJugglerPositions(
      '{"A":{"position":[0,0,0],"facing":[1,0,0],"yawDegrees":0}}',
      ['A'],
    ),
    /exactly one/,
  )
  assert.throws(
    () => resolveJugglerPositions('{"A":{"position":[0,0,0],"yawDegrees":0}}', ['A', 'B']),
    /missing B/,
  )
  assert.throws(
    () => resolveJugglerPositions(
      '{"A":{"position":[0,0,0],"yawDegrees":0},"B":{"position":[0,0,0],"yawDegrees":0},"C":{"position":[0,0,0],"yawDegrees":0}}',
      ['A', 'B'],
    ),
    /unknown C/,
  )
})
