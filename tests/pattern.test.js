import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizePattern, parseHandSequence } from '../src/notation/mhn.js'
import {
  createEventGenerator,
  getLookaheadBeatLimit,
  getPrecalculatedThrough,
} from '../src/scheduler/precalculation.js'

const singleJuggler = normalizePattern('[[A, A3]]')

function createPositions(jugglers = ['A']) {
  const launchPositions = {}
  const catchPositions = {}
  for (const [index, juggler] of jugglers.entries()) {
    const offset = index * 2
    launchPositions[juggler] = {
      right: [[offset - 0.5, 1.5, 0.3]],
      left: [[offset + 0.5, 1.5, 0.3]],
    }
    catchPositions[juggler] = {
      right: [[offset - 0.7, 1.8, 0.5]],
      left: [[offset + 0.7, 1.8, 0.5]],
    }
  }
  return { launchPositions, catchPositions }
}

function createGenerator(pattern, options = {}) {
  return createEventGenerator({
    rows: pattern.rows,
    period: pattern.period,
    ballCount: pattern.ballCount,
    handSequence: parseHandSequence('R,L'),
    beatDuration: 0.5,
    ...createPositions(pattern.jugglers),
    ...options,
  })
}

test('parses bare-label multi-row MHN and infers its ball count', () => {
  const pattern = normalizePattern('[[AL, AR2, AL3], [AR, AR3, AL2]]')
  assert.deepEqual(pattern.jugglers, ['A'])
  assert.equal(pattern.period, 2)
  assert.equal(pattern.ballCount, 5)
  assert.deepEqual(
    pattern.rows.map(row => [row.label, row.juggler, row.hand]),
    [['AL', 'A', 'L'], ['AR', 'A', 'R']],
  )
  assert.deepEqual(pattern.rows[0].throws[0], {
    target: 'AR',
    targetJuggler: 'A',
    targetActor: null,
    targetHand: 'R',
    height: 2,
    holdPhases: [false, false],
  })
})

test('infers a destination row for throw heights without labels', () => {
  const explicit = normalizePattern('[[AL, AR2, AL3], [AR, AR3, AL2]]')
  const shorthand = normalizePattern('[[AL, AR2, 3], [AR, 3, AL2]]')

  assert.deepEqual(
    shorthand.rows.map(row => row.throws.map(entry => entry && [
      entry.target,
      entry.targetJuggler,
      entry.targetActor,
      entry.targetHand,
      entry.height,
    ])),
    explicit.rows.map(row => row.throws.map(entry => entry && [
      entry.target,
      entry.targetJuggler,
      entry.targetActor,
      entry.targetHand,
      entry.height,
    ])),
  )
  assert.equal(shorthand.ballCount, explicit.ballCount)
})

test('supports alternating juggler labels, explicit hands, and empty beats', () => {
  const twoJugglers = normalizePattern('[[A, B3, A3], [B, A3, B3]]')
  assert.deepEqual(twoJugglers.jugglers, ['A', 'B'])
  assert.equal(twoJugglers.period, 2)
  assert.equal(twoJugglers.ballCount, 6)

  const withEmptyBeats = normalizePattern('[[A, 0, A3], [B, B3, 0]]')
  assert.equal(withEmptyBeats.ballCount, 3)
  assert.equal(withEmptyBeats.rows[0].throws[0], null)
})

test('uses the longest matching group label for throw destinations', () => {
  const pattern = normalizePattern('[[A, A1], [A0, A02]]')
  assert.deepEqual(
    [pattern.rows[1].throws[0].targetJuggler, pattern.rows[1].throws[0].height],
    ['A0', 2],
  )
})

test('rejects malformed rows, source conflicts, and invalid landing patterns', () => {
  assert.throws(() => normalizePattern('[[A, A3], [B, B3, B3]]'), /same number of beats/)
  assert.throws(() => normalizePattern('[[A, A3], [A, A3]]'), /Duplicate MHN row label/)
  assert.throws(() => normalizePattern('[[A, A3], [AR, AR3]]'), /Multiple MHN rows throw/)
  assert.throws(() => normalizePattern('[[A, B3]]'), /no matching MHN row/)
  assert.throws(() => normalizePattern('[[AL, AL2, AL1]]'), /average throw height/)
  assert.throws(
    () => normalizePattern('[[A, 0, B1, 0], [B, A2, 0, 0], [C, 0, 0, A3]]'),
    /multiple throws land/,
  )
  assert.throws(() => normalizePattern('[[A, A1, 0], [B, 0, B2]]'), /average throw height/)
  assert.throws(() => normalizePattern('[[A, [A3, A3]]]'), /destination label followed/)
  assert.throws(() => normalizePattern('[[A, A0]]'), /use 0 for an empty beat/)
  assert.throws(() => normalizePattern('[[A]]'), /at least one beat/)
})

test('parses alternating and labeled hand sequences', () => {
  assert.deepEqual(parseHandSequence('R,L'), { type: 'alternating', hands: ['R', 'L'] })
  assert.deepEqual(parseHandSequence('[L,R]'), { type: 'alternating', hands: ['L', 'R'] })
  assert.deepEqual(parseHandSequence('A0R,A1L,A2R'), {
    type: 'labeled',
    entries: [
      { juggler: 'A0', hand: 'R' },
      { juggler: 'A1', hand: 'L' },
      { juggler: 'A2', hand: 'R' },
    ],
  })
  assert.throws(() => parseHandSequence('R,R'), /alternating/)
})

test('uses the configured sequence for unsuffixed source and destination labels', () => {
  const handSequence = parseHandSequence('L,R')
  const pattern = normalizePattern('[[A, A3]]', handSequence)
  const generator = createGenerator(pattern, { handSequence })
  const firstThrow = generator.generateNextBeat().find(event => event.type === 'throw')

  assert.equal(firstThrow.hand, 'L')
  assert.equal(firstThrow.landingHand, 'R')
})

test('precalculation spawns balls to the inferred count, then recycles catches', () => {
  const generator = createGenerator(singleJuggler)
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

test('routes simultaneous throws between distinct juggler avatars', () => {
  const pattern = normalizePattern('[[A, B3], [B, A3]]')
  const generator = createGenerator(pattern)
  const events = generator.generateNextBeat()
  const throws = events.filter(event => event.type === 'throw')

  assert.deepEqual(throws.map(event => [event.juggler, event.landingJuggler]), [
    ['A', 'B'],
    ['B', 'A'],
  ])
  assert.deepEqual(throws.map(event => event.landingHand), ['L', 'L'])
  assert.equal(throws[0].to[0], 2.7)
  assert.equal(throws[1].to[0], 0.7)
})

test('respects explicit source and destination hand labels', () => {
  const pattern = normalizePattern('[[AL, AR2, AL3], [AR, AR3, AL2]]')
  const generator = createGenerator(pattern)
  const throws = generator.generateNextBeat().filter(event => event.type === 'throw')

  assert.deepEqual(throws.map(event => [event.hand, event.landingHand]), [
    ['L', 'R'],
    ['R', 'R'],
  ])
})

test('valid patterns warm up and recycle balls across ten periods', () => {
  for (const notation of ['[[A, A3]]', '[[A, A5, A3]]', '[[A, B3], [B, A3]]']) {
    const pattern = normalizePattern(notation)
    const generator = createGenerator(pattern)
    for (let beat = 0; beat < pattern.period * 10; beat++) {
      generator.generateNextBeat()
    }
    assert.equal(generator.allocatedBalls, pattern.ballCount, notation)
  }
})

test('automatically holds self-returns and can force them to be throws', () => {
  const pattern = normalizePattern('[[A, A4, A2, A3]]')
  assert.equal(pattern.rows[0].throws[1].holdPhases[1], true)

  const generator = createGenerator(pattern)
  const firstBeats = Array.from({ length: 3 }, () => generator.generateNextBeat()).flat()
  assert.equal(firstBeats.some(event => event.type === 'throw' && event.beat === 1), false)
  assert.equal(firstBeats.some(event => event.type === 'hold' && event.beat === 1), true)
  for (let beat = 3; beat < 30; beat++) generator.generateNextBeat()
  assert.equal(generator.allocatedBalls, pattern.ballCount)

  const forcedPattern = normalizePattern('[[A, A4, A2, A3]]', 'R,L', { throwHolds: true })
  assert.equal(forcedPattern.rows[0].throws[1].holdPhases[1], false)
  const forcedGenerator = createGenerator(forcedPattern)
  const forcedEvents = Array.from({ length: 3 }, () => forcedGenerator.generateNextBeat()).flat()
  assert.equal(forcedEvents.some(event => event.type === 'throw' && event.beat === 1), true)
})

test('holds a one-handed 1 and a full labeled hand-sequence return', () => {
  const oneHanded = normalizePattern('[[AR, AR1]]')
  assert.equal(oneHanded.rows[0].throws[0].holdPhases[0], true)
  const heldGenerator = createGenerator(oneHanded, { dwellThrow: 1 })
  assert.equal(heldGenerator.generateNextBeat().some(event => event.type === 'throw'), false)

  const handSequence = parseHandSequence('A0R,A1L,A2R,A3L,A4R,A0L,A1R,A2L,A3R,A4L')
  const tenHandCycle = normalizePattern('[[A, A10]]', handSequence)
  assert.equal(tenHandCycle.rows[0].throws[0].holdPhases.every(Boolean), true)

  const example = normalizePattern('[[A, A19, A15, A15, A15]]', handSequence)
  const generator = createGenerator(example, { handSequence })
  const firstBeat = generator.generateNextBeat().filter(event => event.type === 'throw')
  assert.equal(firstBeat[0].juggler, 'A0')
  assert.equal(firstBeat[0].hand, 'R')
  assert.equal(firstBeat[0].landingJuggler, 'A4')
  assert.equal(firstBeat[0].landingHand, 'L')
})

test('the two-juggler passing example keeps recycling its six balls', () => {
  const pattern = normalizePattern('[[A, B3, A3], [B, A3, B3]]')
  const generator = createGenerator(pattern)
  for (let beat = 0; beat < pattern.period * 100; beat++) {
    generator.generateNextBeat()
  }
  assert.equal(generator.allocatedBalls, 6)
})

test('dwell times shift throws and catches while preserving flight duration', () => {
  const generator = createGenerator(singleJuggler, { dwellCatch: 0, dwellThrow: 1 })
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

test('throw dwell slows throw-side arm motions without changing catch preparation', () => {
  const pattern = normalizePattern('[[A, A5]]')
  const generator = createGenerator(pattern, {
    beatDuration: 0.15,
    dwellThrow: 3,
  })
  const events = Array.from({ length: 6 }, () => generator.generateNextBeat()).flat()
  const preparation = events.find(event => event.type === 'prepare' && event.beat === 0)
  const throwEvent = events.find(event => event.type === 'throw' && event.beat === 0)
  const catchPreparation = events.find(event => event.type === 'prepareCatch' && event.beat === 5)

  assert.equal(preparation.duration, 0.15 * 0.35 * 3)
  assert.equal(preparation.time, 0.15 * 3 - preparation.duration)
  assert.equal(throwEvent.motionScale, 3)
  assert.equal(catchPreparation.duration, 0.15 * 0.35)
})

test('rejects dwell values that leave no positive flight time', () => {
  assert.throws(() => createGenerator(singleJuggler, {
    dwellCatch: 1,
    dwellThrow: 2,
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

test('yaw-indexed hand positions follow and repeat the yaw sequence', () => {
  const pattern = normalizePattern('[[A, A5, A3]]')
  const launchPositions = {
    A: {
      right: [[0, 0, 0], [1, 0, 0], [2, 0, 0]],
      left: [[3, 0, 0], [4, 0, 0], [5, 0, 0]],
    },
  }
  const catchPositions = {
    A: {
      right: [[0, 1, 0], [1, 1, 0], [2, 1, 0]],
      left: [[3, 1, 0], [4, 1, 0], [5, 1, 0]],
    },
  }
  const generator = createGenerator(pattern, { launchPositions, catchPositions })
  const throws = Array.from({ length: 3 }, () => generator.generateNextBeat())
    .flat()
    .filter(event => event.type === 'throw')

  assert.deepEqual(throws.map(event => event.from), [
    launchPositions.A.right[0],
    launchPositions.A.left[1],
    launchPositions.A.right[2],
  ])
  assert.deepEqual(throws.map(event => event.to), [
    catchPositions.A.left[2],
    catchPositions.A.right[1],
    catchPositions.A.left[1],
  ])
})
