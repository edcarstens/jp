import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyRolePermutationToMovement,
  createDefaultJugglerPositions,
  findRoleBoundarySpeedWarnings,
  jugglerPoseAtBeat,
  resolveJugglerLayout,
  resolveJugglerPositions,
} from '../src/scene/juggler-layout.js'
import { normalizePattern, parseHandSequence } from '../src/notation/mhn.js'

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

test('preserves static custom positions when resolving a layout', () => {
  const input = JSON.stringify({ A: { position: [1, 0, 0], yawDegrees: 90 } })
  const layout = resolveJugglerLayout(input, ['A'])
  assert.deepEqual(layout.positions, resolveJugglerPositions(input, ['A']))
  assert.equal(layout.movement, null)
})

test('interpolates movement poses and wraps at the movement period', () => {
  const { positions, movement } = resolveJugglerLayout(JSON.stringify({
    period: 8,
    poses: [
      { beat: 0, jugglers: { A: { position: [0, 0, 0], yawDegrees: 170 } } },
      { beat: 2, jugglers: { A: { position: [4, 2, 0], yawDegrees: -170 } } },
      { beat: 6, jugglers: { A: { position: [4, 0, 4], yawDegrees: -170 } } },
    ],
  }), ['A'])

  assert.deepEqual(positions.A.position, [0, 0, 0])
  const midpoint = jugglerPoseAtBeat(movement, 'A', 1)
  assert.deepEqual(midpoint.position, [2, 1, 0])
  assert.ok(Math.abs(midpoint.yaw - Math.PI) < 1e-9)
  assert.deepEqual(jugglerPoseAtBeat(movement, 'A', 7).position, [2, 0, 2])
  assert.deepEqual(jugglerPoseAtBeat(movement, 'A', 9).position, midpoint.position)
})

test('interpolates each juggler independently across omitted poses', () => {
  const pose = (x, yawDegrees = 0) => ({ position: [x, 0, 0], yawDegrees })
  const { movement } = resolveJugglerLayout(JSON.stringify({
    period: 8,
    poses: [
      { beat: 0, jugglers: { A: pose(0), B: pose(10, 90), C: pose(20) } },
      { beat: 2, jugglers: { A: pose(4) } },
      { beat: 4, jugglers: { C: pose(24) } },
      { beat: 6, jugglers: { A: pose(8) } },
    ],
  }), ['A', 'B', 'C'])

  assert.deepEqual(jugglerPoseAtBeat(movement, 'A', 4).position, [6, 0, 0])
  assert.deepEqual(jugglerPoseAtBeat(movement, 'A', 7).position, [4, 0, 0])
  assert.deepEqual(jugglerPoseAtBeat(movement, 'A', 12).position, [6, 0, 0])
  assert.deepEqual(jugglerPoseAtBeat(movement, 'C', 2).position, [22, 0, 0])
  assert.deepEqual(jugglerPoseAtBeat(movement, 'C', 6).position, [22, 0, 0])
  for (const beat of [0, 1, 4, 7, 9]) {
    const stationary = jugglerPoseAtBeat(movement, 'B', beat)
    assert.deepEqual(stationary.position, [10, 0, 0])
    assert.equal(stationary.yaw, Math.PI / 2)
  }
})

test('follows permuted roles continuously across repeated movement periods', () => {
  const pose = (x, yawDegrees = 0) => ({ position: [x, 0, 0], yawDegrees })
  const pattern = normalizePattern('[[A,3,3],[B,3,3],[C,3,3],[D,3,3]]', undefined, {
    rolePermutation: ['A', 'C', 'D', 'B'],
  })
  const { movement: poses } = resolveJugglerLayout(JSON.stringify({
    period: 2,
    poses: [
      { beat: 0, jugglers: { A: pose(0), B: pose(10), C: pose(20, 45), D: pose(30, 90) } },
      { beat: 1, jugglers: { B: pose(11) } },
    ],
  }), pattern.jugglers)
  const movement = applyRolePermutationToMovement(poses, pattern)

  assert.deepEqual(jugglerPoseAtBeat(movement, 'B', 1.5).position, [20.5, 0, 0])
  assert.deepEqual(jugglerPoseAtBeat(movement, 'B', 2).position, [30, 0, 0])
  assert.deepEqual(jugglerPoseAtBeat(movement, 'B', 4).position, [20, 0, 0])
  assert.deepEqual(jugglerPoseAtBeat(movement, 'B', 6).position, [10, 0, 0])
  assert.equal(jugglerPoseAtBeat(movement, 'B', 2).yaw, Math.PI / 2)
  assert.deepEqual(jugglerPoseAtBeat(movement, 'A', 3).position, [0, 0, 0])
  for (const boundary of [2, 4, 6]) {
    const before = jugglerPoseAtBeat(movement, 'B', boundary - 1e-8)
    const after = jugglerPoseAtBeat(movement, 'B', boundary)
    assert.ok(Math.abs(before.position[0] - after.position[0]) < 1e-6)
    assert.ok(Math.abs(Math.sin(before.yaw) - Math.sin(after.yaw)) < 1e-6)
    assert.ok(Math.abs(Math.cos(before.yaw) - Math.cos(after.yaw)) < 1e-6)
  }
})

test('curves smoothly through poses while pausing at held and stop poses', () => {
  const pose = (x, z, stop) => ({ position: [x, 0, z], yawDegrees: 0, stop })
  const resolve = path => resolveJugglerLayout(JSON.stringify({
    period: 4,
    path,
    poses: [
      { beat: 0, jugglers: { A: pose(1, 0), B: pose(0, 0), C: pose(0, 0) } },
      { beat: 1, jugglers: { A: pose(0, 1), B: pose(2, 0), C: pose(2, 0, true) } },
      { beat: 2, jugglers: { A: pose(-1, 0), B: pose(2, 0), C: pose(4, 0) } },
      { beat: 3, jugglers: { A: pose(0, -1) } },
    ],
  }), ['A', 'B', 'C']).movement
  const smooth = resolve('smooth')
  const at = (movement, juggler, beat) => jugglerPoseAtBeat(movement, juggler, beat).position

  assert.deepEqual(at(smooth, 'A', 1), [0, 0, 1])
  assert.ok(Math.hypot(...at(smooth, 'A', 0.5)) > Math.hypot(...at(resolve(), 'A', 0.5)) + 0.1)
  const velocity = beat => (at(smooth, 'A', beat + 1e-6)[0] - at(smooth, 'A', beat - 1e-6)[0]) / 2e-6
  assert.ok(Math.abs(velocity(1) + 1) < 1e-4)
  assert.ok(Math.abs(velocity(4) - velocity(0)) < 1e-4)

  for (const beat of [1.25, 1.5, 1.75]) assert.ok(Math.abs(at(smooth, 'B', beat)[0] - 2) < 1e-9)
  assert.ok(Math.abs(at(smooth, 'C', 1 + 1e-4)[0] - 2) < 1e-6)
  assert.throws(() => resolve('wiggly'), /path/)
})

test('keeps smooth paths continuous when jugglers change roles', () => {
  const pose = (x, z) => ({ position: [x, 0, z], yawDegrees: 0 })
  const pattern = normalizePattern('[[A,3,3],[B,3,3]]', undefined, { rolePermutation: ['B', 'A'] })
  const { movement: poses } = resolveJugglerLayout(JSON.stringify({
    period: 2,
    path: 'smooth',
    poses: [
      { beat: 0, jugglers: { A: pose(0, 0), B: pose(4, 0) } },
      { beat: 1, jugglers: { A: pose(2, 1), B: pose(2, -1) } },
    ],
  }), pattern.jugglers)
  const movement = applyRolePermutationToMovement(poses, pattern)
  const velocity = (from, to) => {
    const start = jugglerPoseAtBeat(movement, 'A', from).position
    return jugglerPoseAtBeat(movement, 'A', to).position.map((value, i) => (value - start[i]) / (to - from))
  }

  for (const boundary of [2, 4]) {
    const before = velocity(boundary - 1e-6, boundary)
    const after = velocity(boundary, boundary + 1e-6)
    before.forEach((value, i) => assert.ok(Math.abs(value - after[i]) < 1e-4))
  }
})

test('warns when role-permutation movement exceeds the speed limit', () => {
  const movement = {
    period: 2,
    poses: [
      { beat: 0, jugglers: {
        A: { position: [0, 0, 0], yaw: 0 },
        B: { position: [10, 0, 0], yaw: 0 },
      } },
    ],
    roleCycles: { A: ['A', 'B'] },
  }

  const warnings = findRoleBoundarySpeedWarnings(movement, 0.5)
  const firstBoundaryWarning = warnings.find(warning => warning.juggler === 'A' && warning.beat === 2)
  assert.ok(firstBoundaryWarning)
  assert.ok(firstBoundaryWarning.speed > 2.5)
})

test('rejects incompatible movement periods and role mappings', () => {
  const movement = { period: 4, poses: [] }
  const pattern = normalizePattern('[[A,3,3],[B,3,3]]', undefined, {
    rolePermutation: ['B', 'A'],
  })
  assert.throws(() => applyRolePermutationToMovement(movement, pattern), /periods must match/)
  assert.throws(() => applyRolePermutationToMovement({ ...movement, period: 2 }, {
    period: 2,
    rows: [{ juggler: 'A' }, { juggler: 'B' }],
    jugglers: ['A0', 'B1'],
    rolePermutation: ['B', 'A'],
  }), /map the moving pattern's jugglers/)
})

test('applies group permutations to matching individual actors', () => {
  const pattern = normalizePattern(
    '[[A,A2],[B,B2]]',
    parseHandSequence('[[A,A0R],[B,B0R]]'),
    { rolePermutation: ['B', 'A'] },
  )
  const { movement: poses } = resolveJugglerLayout(JSON.stringify({
    period: 1,
    poses: [{ beat: 0, jugglers: {
      A0: { position: [0, 0, 0], yawDegrees: 0 },
      B0: { position: [2, 0, 0], yawDegrees: 0 },
    } }],
  }), pattern.jugglers)
  const movement = applyRolePermutationToMovement(poses, pattern)
  assert.deepEqual(jugglerPoseAtBeat(movement, 'A0', 1).position, [2, 0, 0])
  assert.deepEqual(jugglerPoseAtBeat(movement, 'B0', 1).position, [0, 0, 0])
})

test('validates repeating movement frames and their juggler labels', () => {
  const entry = { A: { position: [0, 0, 0], yawDegrees: 0 } }
  const resolve = value => resolveJugglerLayout(JSON.stringify(value), ['A'])

  assert.throws(() => resolve({ period: 0, poses: [{ beat: 0, jugglers: entry }] }), /period/)
  assert.throws(() => resolve({ period: 4, poses: [] }), /at least one pose/)
  assert.throws(() => resolve({ period: 4, poses: 'invalid' }), /at least one pose/)
  assert.throws(() => resolve({ period: 4, poses: [{ beat: 1, jugglers: entry }] }), /start at 0/)
  assert.throws(() => resolve({
    period: 4,
    poses: [{ beat: 0, jugglers: entry }, { beat: 4, jugglers: entry }],
  }), /within the movement period/)
  assert.throws(() => resolve({
    period: 4,
    poses: [{ beat: 0, jugglers: entry }, { beat: 0, jugglers: entry }],
  }), /increase strictly/)
  assert.throws(() => resolve({ period: 4, poses: [{ beat: 0, jugglers: {} }] }), /missing A/)
  assert.throws(() => resolve({
    period: 4,
    poses: [{ beat: 0, jugglers: entry }, { beat: 2, jugglers: { B: entry.A } }],
  }), /unknown B/)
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
