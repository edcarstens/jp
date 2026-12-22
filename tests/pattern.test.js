import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizePattern, parseHandSequence } from '../src/notation/mhn.js'
import {
  createEventGenerator,
  getLookaheadBeatLimit,
  getPrecalculatedThrough,
} from '../src/scheduler/precalculation.js'

const mhn561 = [[[[0, 5]], [[0, 6]], [[0, 1]]]]

test('normalizes the supported shorthand forms to the same one-row pattern', () => {
  const expected = { throws: [5, 6, 1], period: 3, ballCount: 4 }
  assert.deepEqual(normalizePattern('561'), expected)
  assert.deepEqual(normalizePattern([5, 6, 1]), expected)
  assert.deepEqual(normalizePattern([[5, 6, 1]]), expected)
  assert.deepEqual(normalizePattern([[[0, 5], [0, 6], [0, 1]]]), expected)
  assert.deepEqual(normalizePattern(mhn561), expected)
})

test('accepts multi-digit throws and empty columns', () => {
  assert.deepEqual(normalizePattern([10, 0]), {
    throws: [10, 0],
    period: 2,
    ballCount: 5,
  })
  assert.deepEqual(normalizePattern([[[], [[0, 3]], [[0, 3]]]]), {
    throws: [0, 3, 3],
    period: 3,
    ballCount: 2,
  })
})

test('rejects multiplexing, multiple rows, and invalid siteswaps', () => {
  assert.throws(() => normalizePattern([[[[0, 3], [0, 3]]]]), /Multiplexing/)
  assert.throws(() => normalizePattern([[3], [3]]), /single MHN\+ row/)
  assert.throws(() => normalizePattern('54'), /Invalid siteswap/)
})

test('requires a two-hand alternating sequence', () => {
  assert.deepEqual(parseHandSequence('R,L'), ['R', 'L'])
  assert.deepEqual(parseHandSequence('[L,R]'), ['L', 'R'])
  assert.throws(() => parseHandSequence('R,R'), /alternating/)
})

test('precalculation spawns balls until count, then reuses catches', () => {
  const generator = createEventGenerator({
    throws: [3],
    ballCount: 3,
    handSequence: ['R', 'L'],
    beatDuration: 0.5,
    launchPositions: {
      right: [-0.5, 1.5, 0.3],
      left: [0.5, 1.5, 0.3],
    },
    catchPositions: {
      right: [-0.7, 1.8, 0.5],
      left: [0.7, 1.8, 0.5],
    },
  })

  const firstBeats = Array.from({ length: 4 }, () => generator.generateNextBeat()).flat()
  const firstThrows = firstBeats.filter(event => event.type === 'throw')
  assert.deepEqual(firstThrows.slice(0, 3).map(event => event.spawn), [true, true, true])
  assert.equal(firstThrows[3].spawn, false)
  assert.equal(firstThrows[3].ballId, firstThrows[0].ballId)
  const firstThrow = firstThrows[0]
  const flightTime = firstThrow.flightTime
  const landingX = firstThrow.from[0] + firstThrow.velocity.x * flightTime
  const landingY = firstThrow.from[1] + firstThrow.velocity.y * flightTime - 0.5 * 9.81 * flightTime ** 2
  const landingZ = firstThrow.from[2] + firstThrow.velocity.z * flightTime
  assert.ok(Math.abs(landingX - firstThrow.to[0]) < 1e-9)
  assert.ok(Math.abs(landingY - firstThrow.to[1]) < 1e-9)
  assert.ok(Math.abs(landingZ - firstThrow.to[2]) < 1e-9)

  const catchIndex = firstBeats.findIndex(event => event.type === 'catch' && event.ballId === 0)
  assert.deepEqual(firstBeats[catchIndex].position, firstThrow.to)
  const beatThreeThrowIndex = firstBeats.findIndex(event => event.type === 'throw' && event.beat === 3)
  assert.ok(catchIndex >= 0 && catchIndex < beatThreeThrowIndex)
})

test('valid patterns can warm up and recycle balls across ten periods', () => {
  for (const notation of ['3', '531', '40', '561']) {
    const pattern = normalizePattern(notation)
    const generator = createEventGenerator({
      throws: pattern.throws,
      ballCount: pattern.ballCount,
      handSequence: ['R', 'L'],
      beatDuration: 0.5,
      launchPositions: {
        right: [-0.5, 1.5, 0.3],
        left: [0.5, 1.5, 0.3],
      },
      catchPositions: {
        right: [-0.7, 1.8, 0.5],
        left: [0.7, 1.8, 0.5],
      },
    })

    for (let beat = 0; beat < pattern.period * 10; beat++) {
      generator.generateNextBeat()
    }
    assert.equal(generator.allocatedBalls, pattern.ballCount, notation)
  }
})

test('dwell times shift throws and catches while preserving flight duration', () => {
  const generator = createEventGenerator({
    throws: [3],
    ballCount: 3,
    handSequence: ['R', 'L'],
    beatDuration: 0.5,
    dwellCatch: 0,
    dwellThrow: 1,
    launchPositions: {
      right: [-0.5, 1.5, 0.3],
      left: [0.5, 1.5, 0.3],
    },
    catchPositions: {
      right: [-0.7, 1.8, 0.5],
      left: [0.7, 1.8, 0.5],
    },
  })

  const events = Array.from({ length: 4 }, () => generator.generateNextBeat()).flat()
  const firstThrow = events.find(event => event.type === 'throw' && event.beat === 0)
  const firstCatch = events.find(event => event.type === 'catch' && event.ballId === firstThrow.ballId)
  const simultaneousThrow = events.find(event => event.type === 'throw' && event.beat === 2)

  assert.equal(firstThrow.time, 0.5)
  assert.equal(firstCatch.time, 1.5)
  assert.equal(firstThrow.flightTime, 1)
  assert.equal(firstCatch.time - firstThrow.time, firstThrow.flightTime)
  assert.equal(simultaneousThrow.time, firstCatch.time)
  assert.notEqual(simultaneousThrow.hand, firstCatch.hand)
})

test('dwell values greater than one work across empty siteswap beats', () => {
  const pattern = normalizePattern('60')
  const generator = createEventGenerator({
    throws: pattern.throws,
    ballCount: pattern.ballCount,
    handSequence: ['R', 'L'],
    beatDuration: 0.5,
    dwellCatch: 1.25,
    dwellThrow: 2,
    launchPositions: {
      right: [-0.5, 1.5, 0.3],
      left: [0.5, 1.5, 0.3],
    },
    catchPositions: {
      right: [-0.7, 1.8, 0.5],
      left: [0.7, 1.8, 0.5],
    },
  })

  const events = Array.from({ length: 20 }, () => generator.generateNextBeat()).flat()
  const firstThrow = events.find(event => event.type === 'throw' && event.beat === 0)
  assert.equal(firstThrow.time, 1)
  assert.equal(firstThrow.flightTime, 1.375)
  assert.equal(firstThrow.time + firstThrow.flightTime, 2.375)
})

test('rejects dwell values that leave no positive flight time', () => {
  assert.throws(() => createEventGenerator({
    throws: [3],
    ballCount: 3,
    handSequence: ['R', 'L'],
    beatDuration: 0.5,
    dwellCatch: 1,
    dwellThrow: 2,
    launchPositions: { right: [0, 0, 0], left: [1, 0, 0] },
    catchPositions: { right: [0, 1, 0], left: [1, 1, 0] },
  }), /leaves no flight time/)
})

test('lookahead compensates for dwell and preparation without exceeding ten periods', () => {
  const beatLimit = getLookaheadBeatLimit(0, 3, 0.5, 1.25, 2, 0.35)
  const desiredEndTime = 15
  const generatedThrough = Math.min(
    desiredEndTime,
    getPrecalculatedThrough(beatLimit, 0.5, 1.25, 2, 0.35),
  )
  assert.ok(generatedThrough >= desiredEndTime - 1e-6)
  assert.ok(generatedThrough <= desiredEndTime)
})

test('all throw heights use sampled launch and catch hand positions', () => {
  const launchPositions = { right: [-0.3, 1.2, 0.42], left: [0.3, 1.2, 0.42] }
  const catchPositions = { right: [-0.5, 1.5, 0.56], left: [0.5, 1.5, 0.56] }
  const generator = createEventGenerator({
    throws: [5, 6, 7],
    ballCount: 6,
    handSequence: ['R', 'L'],
    beatDuration: 0.25,
    launchPositions,
    catchPositions,
  })
  const throws = Array.from({ length: 6 }, () => generator.generateNextBeat())
    .flat()
    .filter(event => event.type === 'throw')
  assert.ok(throws.length >= 6)
  for (const event of throws.slice(0, 6)) {
    const sourceHand = event.hand === 'R' ? 'right' : 'left'
    const landingHand = event.landingHand === 'R' ? 'right' : 'left'
    assert.deepEqual(event.from, launchPositions[sourceHand])
    assert.deepEqual(event.to, catchPositions[landingHand])
  }
})

test('yaw-indexed hand positions follow and repeat the yaw sequence', () => {
  const launchPositions = {
    right: [[0, 0, 0], [1, 0, 0], [2, 0, 0]],
    left: [[3, 0, 0], [4, 0, 0], [5, 0, 0]],
  }
  const catchPositions = {
    right: [[0, 1, 0], [1, 1, 0], [2, 1, 0]],
    left: [[3, 1, 0], [4, 1, 0], [5, 1, 0]],
  }
  const generator = createEventGenerator({
    throws: [5, 3],
    ballCount: 4,
    handSequence: ['R', 'L'],
    beatDuration: 0.4,
    launchPositions,
    catchPositions,
  })
  const throws = Array.from({ length: 3 }, () => generator.generateNextBeat())
    .flat()
    .filter(event => event.type === 'throw')

  assert.deepEqual(throws.map(event => event.from), [
    launchPositions.right[0],
    launchPositions.left[1],
    launchPositions.right[2],
  ])
  assert.deepEqual(throws.map(event => event.to), [
    catchPositions.left[2],
    catchPositions.right[1],
    catchPositions.left[1],
  ])
})

