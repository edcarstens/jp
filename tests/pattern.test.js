import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  normalizePattern,
  parseHandSequence,
  parseRolePermutations,
} from '../src/notation/mhn.js'
import {
  createEventGenerator,
  getLookaheadBeatLimit,
  getPrecalculatedThrough,
} from '../src/scheduler/precalculation.js'
import {
  applyRolePermutationToMovement,
  resolveJugglerLayout,
} from '../src/scene/juggler-layout.js'
import { CLUB_GRIP_OFFSET } from '../src/constants.js'
import { clubAngularVelocity, clubOrientationAtCatch } from '../src/props/club.js'
import { parseBounceMatrix } from '../src/notation/bounce.js'
import { parseClubRotations } from '../src/notation/club-rotations.js'

const singleJuggler = normalizePattern('[[A, A3]]')

function createPositions(jugglers = ['A']) {
  const launchPositions = {}
  const sameHandLaunchPositions = {}
  const catchPositions = {}
  for (const [index, juggler] of jugglers.entries()) {
    const offset = index * 2
    launchPositions[juggler] = {
      right: [[offset - 0.5, 1.5, 0.3]],
      left: [[offset + 0.5, 1.5, 0.3]],
    }
    sameHandLaunchPositions[juggler] = {
      right: [[offset - 0.5, 1.5, 0.3]],
      left: [[offset + 0.5, 1.5, 0.3]],
    }
    catchPositions[juggler] = {
      right: [[offset - 0.7, 1.8, 0.5]],
      left: [[offset + 0.7, 1.8, 0.5]],
    }
  }
  return { launchPositions, sameHandLaunchPositions, catchPositions }
}

function createGenerator(pattern, options = {}) {
  return createEventGenerator({
    rows: pattern.rows,
    period: pattern.period,
    ballCount: pattern.ballCount,
    handSequence: options.handSequence ?? parseHandSequence(
      pattern.rows.map(row => [row.label, 'R', 'L']),
    ),
    beatDuration: 0.5,
    ...createPositions(pattern.jugglers),
    ...options,
  })
}

test('validates bounce matrix entries against the MHN rows and beats', () => {
  const pattern = normalizePattern('[[A, 0, A3], [B, B3, 0]]')
  const parse = text => parseBounceMatrix(text, pattern.rows, pattern.period)
  assert.equal(parse(''), null)
  assert.deepEqual(parse('[[0,{"bounces":1,"spin":[0,0,5]}],[0,0]]'), [
    [null, { bounces: 1, direction: 'down', spin: [0, 0, 5] }],
    [null, null],
  ])
  assert.deepEqual(parse('[[0,{"bounces":1,"direction":"up","catchDirection":"down"}],[0,0]]')[0][1],
    { bounces: 1, direction: 'up', catchDirection: 'down', spin: [0, 0, 0] })
  assert.throws(() => parse('bad'), /JSON/)
  assert.throws(() => parse('[[0,0]]'), /one row/)
  assert.throws(() => parse('[[0],[0,0]]'), /2 entries/)
  assert.throws(() => parse('[[{"bounces":1},0],[0,0]]'), /empty beat/)
  assert.equal(parse('[[0,{"bounces":2}],[0,0]]')[0][1].bounces, 2)
  assert.throws(() => parse('[[0,{"bounces":3}],[0,0]]'), /one or two bounces/)
  assert.throws(() => parse('[[0,{"bounces":1,"direction":"sideways"}],[0,0]]'), /direction/)
  assert.throws(() => parse('[[0,{"bounces":1,"catchDirection":"sideways"}],[0,0]]'), /catchDirection/)
  assert.throws(() => parse('[[0,{"bounces":1,"catchDirection":null}],[0,0]]'), /catchDirection/)
  assert.throws(() => parse('[[0,{"bounces":1,"spin":[0,0]}],[0,0]]'), /three finite/)
  assert.throws(() => parse('[[0,{"bounces":1,"spn":[0,0,5]}],[0,0]]'), /bounce object/)
})

test('schedules lift bounces with an upward launch', () => {
  const pattern = normalizePattern('[[A, A4]]')
  const bounceMatrix = parseBounceMatrix('[[{"bounces":1,"direction":"up","spin":[0,0,5]}]]', pattern.rows, pattern.period)
  const generator = createGenerator(pattern, { bounceMatrix, dwellThrow: 1 })
  const events = generator.generateNextBeat()
  const launch = events.find(event => event.type === 'throw')
  const bounce = events.find(event => event.type === 'bounce')
  assert.ok(launch.velocity.y > 0)
  assert.ok(bounce.time > launch.time && bounce.time < launch.time + launch.flightTime)
  assert.deepEqual(launch.bounceSpin, [0, 0, 5])
  assert.ok(bounce.velocity.y > 0)
})

test('passes the requested catch direction from the bounce matrix to scheduled events', () => {
  const pattern = normalizePattern('[[A, A1]]')
  const results = ['down', 'up'].map(catchDirection => {
    const bounceMatrix = parseBounceMatrix(
      JSON.stringify([[{ bounces: 1, direction: 'up', catchDirection }]]),
      pattern.rows,
      pattern.period,
    )
    const generator = createGenerator(pattern, { bounceMatrix, beatDuration: 1.6, dwellCatch: 0.1 })
    const events = generator.generateNextBeat()
    const launch = events.find(event => event.type === 'throw')
    const bounce = events.find(event => event.type === 'bounce')
    const catchVelocity = bounce.velocity.y - 9.81 * (launch.time + launch.flightTime - bounce.time)
    assert.ok(launch.velocity.y > 0)
    assert.equal(catchVelocity > 0, catchDirection === 'up')
    return bounce.time
  })
  assert.notEqual(results[0], results[1])
})

test('joins simultaneous catches and throws involving bounce flights', () => {
  const pattern = normalizePattern('[[A, A1, A1]]')
  const bounceMatrix = parseBounceMatrix(
    '[[{"bounces":1,"direction":"up","spin":[0,0,5]},0]]',
    pattern.rows,
    pattern.period,
  )
  const generator = createGenerator(pattern, { bounceMatrix, beatDuration: 1.5, dwellThrow: 0 })
  const events = Array.from({ length: 5 }, () => generator.generateNextBeat()).flat()
  for (let beat = 0; beat < 4; beat++) {
    const release = events.find(event => event.type === 'throw' && event.beat === beat)
    const caught = events.find(event => event.type === 'catch' && event.beat === beat + 1)
    const next = events.find(event => event.type === 'throw' && event.beat === beat + 1)
    assert.equal(caught.ballId, release.ballId)
    assert.equal(caught.time, next.time)
    assert.deepEqual(release.to, caught.position)
    assert.deepEqual(caught.position, next.from)
  }
})

test('keeps the normal catch position when bounce throws have positive dwell', () => {
  const pattern = normalizePattern('[[A, A1]]')
  const bounceMatrix = parseBounceMatrix('[[{"bounces":1,"direction":"up"}]]', pattern.rows, pattern.period)
  const positions = createPositions()
  const generator = createGenerator(pattern, { ...positions, bounceMatrix, beatDuration: 2, dwellThrow: 0.2 })
  const release = generator.generateNextBeat().find(event => event.type === 'throw')
  assert.deepEqual(release.to, positions.catchPositions.A.left[0])
})

test('keeps the catch position when an incoming bounce is held rather than rethrown', () => {
  const pattern = normalizePattern('[[AR, AR1, AR1]]')
  const bounceMatrix = parseBounceMatrix('[[{"bounces":1,"direction":"up"},0]]', pattern.rows, pattern.period)
  const positions = createPositions()
  const generator = createGenerator(pattern, { ...positions, bounceMatrix, beatDuration: 1.5, dwellThrow: 0 })
  const first = generator.generateNextBeat()
  const second = generator.generateNextBeat()
  assert.deepEqual(first.find(event => event.type === 'throw').to, positions.catchPositions.A.right[0])
  assert.ok(second.some(event => event.type === 'hold'))
})

test('bounce throws override automatic holds and recycle the same balls', () => {
  const pattern = normalizePattern('[[A, A2]]')
  const bounceMatrix = parseBounceMatrix('[[{"bounces":1,"spin":[0,0,5]}]]', pattern.rows, pattern.period)
  const generator = createGenerator(pattern, { bounceMatrix, dwellThrow: 1 })
  const events = []
  for (let beat = 0; beat < 20; beat++) events.push(...generator.generateNextBeat())
  const throws = events.filter(event => event.type === 'throw')
  const bounces = events.filter(event => event.type === 'bounce')
  assert.equal(throws.length, 20)
  assert.equal(bounces.length, 20)
  assert.equal(events.some(event => event.type === 'hold'), false)
  assert.equal(generator.allocatedBalls, pattern.ballCount)
  for (const event of throws) {
    const bounce = bounces.find(candidate =>
      candidate.ballId === event.ballId &&
      candidate.time > event.time && candidate.time < event.time + event.flightTime)
    assert.ok(bounce)
    assert.deepEqual(event.bounceSpin, [0, 0, 5])
  }
  const one = normalizePattern('[[A, A1]]', parseHandSequence('[[A, R]]'))
  const forcedHold = createGenerator(one, {
    bounceMatrix: parseBounceMatrix('[[{"bounces":1}]]', one.rows, one.period),
    dwellThrow: 1,
  })
  assert.equal(forcedHold.dwellAdjustments[0].dwellThrow, 0.7)
  assert.ok(forcedHold.generateNextBeat().some(event => event.type === 'bounce'))
})

test('schedules two impacts per throw in a five-ball force-bounce pattern', () => {
  const pattern = normalizePattern('[[A, A5]]')
  const bounceMatrix = parseBounceMatrix(
    '[[{"bounces":2,"direction":"down","catchDirection":"up","spin":[1,0,5]}]]',
    pattern.rows, pattern.period,
  )
  const generator = createGenerator(pattern, { bounceMatrix, dwellThrow: 1 })
  const events = Array.from({ length: 20 }, () => generator.generateNextBeat()).flat()
  const throws = events.filter(event => event.type === 'throw')
  const impacts = events.filter(event => event.type === 'bounce')
  assert.equal(generator.allocatedBalls, 5)
  assert.equal(throws.length, 20)
  assert.equal(impacts.length, 40)
  for (const launch of throws) {
    const bounces = impacts.filter(event => event.ballId === launch.ballId &&
      event.time > launch.time && event.time < launch.time + launch.flightTime)
    assert.equal(bounces.length, 2)
    assert.ok(bounces[0].time < bounces[1].time)
    assert.ok(launch.velocity.y < 0)
    assert.ok(bounces[1].velocity.y - 9.81 * (launch.time + launch.flightTime - bounces[1].time) > 0)
  }
})

test('schedules height-dependent club rotations and catches', () => {
  const selfRotations = [0, 1, 1, 2, 3, 4, 5]
  const passRotations = [0.25, 0.25, 1.25, 2.25, 3.25, 4.25, 5.25]
  for (let height = 1; height <= selfRotations.length; height++) {
    for (const isPass of [false, true]) {
      const notation = isPass
        ? `[[A, B${height}], [B, A${height}]]`
        : `[[A, A${height}]]`
      const pattern = normalizePattern(notation, undefined, { throwHolds: true })
      const positions = createPositions(pattern.jugglers)
      const jugglerPositions = Object.fromEntries(pattern.jugglers.map(juggler => [juggler, { yaw: 0 }]))
      const generator = createGenerator(pattern, {
        propType: 'club', dwellThrow: 1, jugglerPositions,
        ...positions, passLaunchPositions: positions.launchPositions,
      })
      const throws = generator.generateNextBeat().filter(event => event.type === 'throw')
      assert.equal(throws.length, isPass ? 2 : 1)
      const expected = (isPass ? passRotations : selfRotations)[height - 1]
      for (const event of throws) {
        assert.equal(event.spinRotations, expected)
        const angularVelocity = clubAngularVelocity(event.hand, event.spinRotations, event.flightTime, 0, isPass)
        assert.ok(Math.abs(Math.hypot(angularVelocity.x, angularVelocity.y, angularVelocity.z) *
          event.flightTime / (2 * Math.PI) - expected) < 1e-12)
        const orientation = clubOrientationAtCatch(event.hand, 0, expected, isPass, event.sameHand)
        const grip = new THREE.Vector3(...event.to).addScaledVector(
          new THREE.Vector3(0, 1, 0).applyQuaternion(orientation), -CLUB_GRIP_OFFSET,
        )
        const side = event.landingHand === 'R' ? 'right' : 'left'
        assert.ok(grip.distanceTo(new THREE.Vector3(...positions.catchPositions[event.landingJuggler][side][0])) < 1e-12)
      }
    }
  }
  const heldTwo = createGenerator(normalizePattern('[[A, A2]]'))
  assert.equal(heldTwo.generateNextBeat().some(event => event.type === 'hold'), true)
})

test('parses and validates club rotation overrides', () => {
  assert.equal(parseClubRotations('  '), null)
  assert.deepEqual(parseClubRotations('{}'), {})
  assert.deepEqual(parseClubRotations('{"1":0,"3":1.5}'), { 1: 0, 3: 1.5 })
  for (const invalid of [
    '{', 'null', '[]', '1', '{"0":1}', '{"01":1}', '{"3.5":1}',
    '{"9007199254740992":1}', '{"3":-1}', '{"3":"1"}', '{"3":1e309}',
  ]) {
    assert.throws(() => parseClubRotations(invalid), /club rotation/i, invalid)
  }
})

test('club rotation overrides affect self throws, passes, and catch positions', () => {
  const overrides = parseClubRotations('{"1":0,"2":0,"3":1.5,"5":2}')
  for (const height of [1, 2, 3, 4, 5]) {
    for (const isPass of [false, true]) {
      const notation = isPass
        ? `[[A, B${height}], [B, A${height}]]`
        : `[[A, A${height}]]`
      const pattern = normalizePattern(notation, undefined, { throwHolds: true })
      const positions = createPositions(pattern.jugglers)
      const jugglerPositions = Object.fromEntries(pattern.jugglers.map(juggler => [juggler, { yaw: 0 }]))
      const generator = createGenerator(pattern, {
        propType: 'club', clubRotations: overrides, dwellThrow: 1, jugglerPositions,
        ...positions, passLaunchPositions: positions.launchPositions,
      })
      const expected = height === 4 ? (isPass ? 2.25 : 2) : overrides[height] + (isPass ? 0.25 : 0)
      const throws = generator.generateNextBeat().filter(event => event.type === 'throw')
      assert.equal(throws.length, isPass ? 2 : 1)
      for (const event of throws) {
        assert.equal(event.spinRotations, expected)
        const orientation = clubOrientationAtCatch(event.hand, 0, expected, isPass, event.sameHand)
        const grip = new THREE.Vector3(...event.to).addScaledVector(
          new THREE.Vector3(0, 1, 0).applyQuaternion(orientation), -CLUB_GRIP_OFFSET,
        )
        const side = event.landingHand === 'R' ? 'right' : 'left'
        assert.ok(grip.distanceTo(new THREE.Vector3(...positions.catchPositions[event.landingJuggler][side][0])) < 1e-12)
      }
    }
  }
  const passTwo = normalizePattern('[[A, B2], [B, A2]]')
  const positions = createPositions(passTwo.jugglers)
  const passGenerator = createGenerator(passTwo, {
    propType: 'club', clubRotations: { 3: 2 },
    jugglerPositions: { A: { yaw: 0 }, B: { yaw: 0 } },
    ...positions, passLaunchPositions: positions.launchPositions,
  })
  assert.equal(passGenerator.generateNextBeat().find(event => event.type === 'throw').spinRotations, 0.25)
  const holdGenerator = createGenerator(normalizePattern('[[A, A2]]'), {
    propType: 'club', clubRotations: overrides,
  })
  assert.equal(holdGenerator.generateNextBeat().some(event => event.type === 'hold'), true)
  const ballGenerator = createGenerator(normalizePattern('[[A, A3]]'), { clubRotations: overrides })
  assert.equal(ballGenerator.generateNextBeat().find(event => event.type === 'throw').spinRotations, 1)
  assert.throws(() => clubAngularVelocity('R', Number.MAX_VALUE, 0.1), /finite/)
  const extremeOrientation = clubOrientationAtCatch('R', 0, 1e200)
  assert.ok(extremeOrientation.toArray().every(Number.isFinite))
})

test('aims same-hand club throws outward for the 3,4,2 pattern', () => {
  const pattern = normalizePattern('[[A, 3, 4, 2]]', undefined, { throwHolds: true })
  const positions = createPositions(pattern.jugglers)
  positions.sameHandLaunchPositions.A = {
    right: [[-0.8, 1.5, 0.3]],
    left: [[0.8, 1.5, 0.3]],
  }
  const generator = createGenerator(pattern, {
    propType: 'club',
    jugglerPositions: { A: { yaw: 0 } },
    ...positions,
  })
  const throws = Array.from({ length: 3 }, () => generator.generateNextBeat())
    .flat()
    .filter(event => event.type === 'throw')

  assert.deepEqual(throws.map(event => event.sameHand), [false, true, true])
  assert.equal(throws[0].from[0], -0.5)
  assert.equal(throws[1].from[0], 0.8)
  assert.equal(throws[2].from[0], -0.8)
})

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
  assert.deepEqual(parseHandSequence('[[A, R, L], [B, L, R]]'), {
    type: 'rows',
    rows: [
      {
        label: 'A',
        juggler: 'A',
        hand: null,
        entries: [
          { juggler: null, hand: 'R' },
          { juggler: null, hand: 'L' },
        ],
      },
      {
        label: 'B',
        juggler: 'B',
        hand: null,
        entries: [
          { juggler: null, hand: 'L' },
          { juggler: null, hand: 'R' },
        ],
      },
    ],
  })
  assert.deepEqual(parseHandSequence('[[A, A0R, A1L, A2R]]').rows[0].entries, [
    { juggler: 'A0', hand: 'R' },
    { juggler: 'A1', hand: 'L' },
    { juggler: 'A2', hand: 'R' },
  ])
  assert.throws(() => parseHandSequence('R,L'), /hand sequence rows/)
})

test('parses bare and bracketed role permutations', () => {
  assert.deepEqual(parseRolePermutations('B,C,A'), ['B', 'C', 'A'])
  assert.deepEqual(parseRolePermutations('[B,C,A]'), ['B', 'C', 'A'])
  assert.deepEqual(parseRolePermutations('["B","C","A"]'), ['B', 'C', 'A'])
  assert.throws(() => parseRolePermutations('[B, C!]'), /juggler labels/)
})

test('uses the configured sequence for unsuffixed source and destination labels', () => {
  const handSequence = parseHandSequence('[[A, L, R]]')
  const pattern = normalizePattern('[[A, A3]]', handSequence)
  const generator = createGenerator(pattern, { handSequence })
  const firstThrow = generator.generateNextBeat().find(event => event.type === 'throw')

  assert.equal(firstThrow.hand, 'L')
  assert.equal(firstThrow.landingHand, 'R')
})

test('supports a different hand sequence for each MHN row', () => {
  const handSequence = parseHandSequence('[[A, R, L], [B, L, R]]')
  const pattern = normalizePattern('[[A, B3], [B, A3]]', handSequence)
  const generator = createGenerator(pattern, { handSequence })
  const firstThrows = generator.generateNextBeat()
    .filter(event => event.type === 'throw')

  assert.deepEqual(
    firstThrows.map(event => [event.juggler, event.hand, event.landingJuggler, event.landingHand]),
    [
      ['A', 'R', 'B', 'R'],
      ['B', 'L', 'A', 'L'],
    ],
  )
})

test('applies role permutations before each new MHN period', () => {
  const handSequence = parseHandSequence('[[A, R, L], [B, R, L], [C, R, L]]')
  const rolePermutation = ['B', 'C', 'A']
  const pattern = normalizePattern(
    '[[A, B3, 3, C3, 3],[B, A3, 3, 3, 3],[C, 3, 3, A3, 3]]',
    handSequence,
    { rolePermutation },
  )
  const generator = createGenerator(pattern, { handSequence, rolePermutation })
  const feederByPeriod = []
  for (let beat = 0; beat < 12; beat++) {
    const throws = generator.generateNextBeat().filter(event => event.type === 'throw')
    if (beat % pattern.period === 0) {
      feederByPeriod.push([...new Set(throws.map(event => event.juggler))])
    }
  }

  assert.deepEqual(feederByPeriod, [['A', 'B', 'C'], ['B', 'C', 'A'], ['C', 'A', 'B']])
})

test('keeps a source-period role for throws that land near a permutation boundary', () => {
  const handSequence = parseHandSequence('[[A, R, L], [B, R, L], [C, R, L]]')
  const rolePermutation = ['B', 'C', 'A']
  const pattern = normalizePattern(
    '[[A,B3,3,C3,3,3,3,3,3],[B,A3,3,3,3,3,3,3,3],[C,3,3,A3,3,3,3,3,3]]',
    handSequence,
    { rolePermutation },
  )
  const generator = createGenerator(pattern, { handSequence, rolePermutation })
  const firstPeriodThrows = []
  for (let beat = 0; beat < pattern.period; beat++) {
    firstPeriodThrows.push(
      ...generator.generateNextBeat()
        .filter(event => event.type === 'throw')
        .filter(event => event.juggler === 'A' && event.landingJuggler === 'A')
        .map(event => event.beat),
    )
  }

  assert.deepEqual(firstPeriodThrows, [1, 3, 4, 5, 6, 7])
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

  const forcedPattern = normalizePattern(
    '[[A, A4, A2, A3]]',
    '[[A, R, L]]',
    { throwHolds: true },
  )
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

  const handSequence = parseHandSequence(
    '[[A, A0R, A1L, A2R, A3L, A4R, A0L, A1R, A2L, A3R, A4L]]',
  )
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

test('allows one-beat holds within a longer pattern at the default throw dwell', () => {
  const pattern = normalizePattern(
    '[[AL,0,AL1,B3,AL1,B3,B4],[AR,C3,0,0,C3,0,0],[B,AL3,3,AL3,3,AL3,3],[C,AR3,3,3,AR3,3,3]]',
  )
  const generator = createGenerator(pattern, { dwellThrow: 1 })
  const events = Array.from({ length: 30 }, () => generator.generateNextBeat()).flat()

  assert.equal(events.some(event => event.type === 'hold' && event.juggler === 'A' && event.hand === 'L'), true)
  assert.equal(generator.allocatedBalls, 9)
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

test('moving launch and catch anchors use the actual fractional dwell times', () => {
  const { movement } = resolveJugglerLayout(JSON.stringify({
    period: 4,
    poses: [
      { beat: 0, jugglers: { A: { position: [0, 0, 0], yawDegrees: 0 } } },
      { beat: 2, jugglers: { A: { position: [4, 0, 0], yawDegrees: 90 } } },
    ],
  }), ['A'])
  const generator = createGenerator(singleJuggler, {
    movement,
    dwellThrow: 0.5,
    dwellCatch: 0.5,
    launchPositions: { A: { right: [[1, 0, 0]], left: [[1, 0, 0]] } },
    catchPositions: { A: { right: [[0, 0, 1]], left: [[0, 0, 1]] } },
  })

  const events = Array.from({ length: 4 }, () => generator.generateNextBeat()).flat()
  const firstThrow = events.find(event => event.type === 'throw' && event.beat === 0)
  const firstCatch = events.find(event => event.type === 'catch' && event.ballId === firstThrow.ballId)

  assert.ok(Math.abs(firstThrow.from[0] - (1 + Math.cos(Math.PI / 8))) < 1e-9)
  assert.ok(Math.abs(firstThrow.from[2] + Math.sin(Math.PI / 8)) < 1e-9)
  assert.ok(Math.abs(firstThrow.to[0] - (3 + Math.sin(3 * Math.PI / 8))) < 1e-9)
  assert.ok(Math.abs(firstThrow.to[2] - Math.cos(3 * Math.PI / 8)) < 1e-9)
  assert.deepEqual(firstCatch.position, firstThrow.to)
  assert.ok(Math.abs(
    firstThrow.from[0] + firstThrow.velocity.x * firstThrow.flightTime - firstThrow.to[0],
  ) < 1e-9)
})

test('aims a passing club grip at the receiving hand at its catch orientation', () => {
  const pattern = normalizePattern('[[A,B3,3,3],[B,A3,3,3]]')
  const { catchPositions } = createPositions(pattern.jugglers)
  const jugglerPositions = { A: { yaw: 0 }, B: { yaw: Math.PI } }
  const generator = createGenerator(pattern, {
    propType: 'club',
    jugglerPositions,
    passLaunchPositions: createPositions(pattern.jugglers).launchPositions,
    catchPositions,
    dwellThrow: 1,
  })
  const events = Array.from({ length: 7 }, () => generator.generateNextBeat()).flat()
  const passes = events.filter(event =>
    event.type === 'throw' && event.juggler !== event.landingJuggler && event.beat < 6)
  assert.equal(passes.length, 4)
  for (const event of passes) {
    const orientation = clubOrientationAtCatch(
      event.hand, jugglerPositions[event.juggler].yaw, event.spinRotations, true,
    )
    const direction = new THREE.Vector3(0, 1, 0).applyQuaternion(orientation)
    const grip = new THREE.Vector3(...event.to).addScaledVector(direction, -CLUB_GRIP_OFFSET)
    const side = event.landingHand === 'R' ? 'right' : 'left'
    assert.ok(grip.distanceTo(new THREE.Vector3(...catchPositions[event.landingJuggler][side][0])) < 1e-12)
    const caught = events.find(candidate =>
      candidate.type === 'catch' && candidate.ballId === event.ballId &&
      candidate.beat === event.landingBeat)
    assert.deepEqual(caught.position, event.to)
  }
})

test('schedules club passes between jugglers at shoulder-stand heights', () => {
  const pattern = normalizePattern('[[A,B3,3,3],[B,A3,3,3]]')
  const { launchPositions, catchPositions } = createPositions(pattern.jugglers)
  for (const positions of [launchPositions, catchPositions]) {
    for (const side of ['right', 'left']) {
      const [x, y, z] = positions.A[side][0]
      positions.B[side] = [[x, y + 2.04, z]]
    }
  }
  const generator = createGenerator(pattern, {
    propType: 'club',
    jugglerPositions: { A: { yaw: 0 }, B: { yaw: 0 } },
    launchPositions,
    passLaunchPositions: launchPositions,
    catchPositions,
    dwellThrow: 1,
  })
  const events = Array.from({ length: 30 }, () => generator.generateNextBeat()).flat()
  const passes = events.filter(event => event.type === 'throw' && event.isPass)
  assert.ok(passes.some(event => event.juggler === 'A'))
  assert.ok(passes.some(event => event.juggler === 'B'))
  for (const event of passes) {
    assert.equal(event.to[1] > event.from[1], event.juggler === 'A')
    const time = event.flightTime
    const arrivalY = event.from[1] + event.velocity.y * time - 0.5 * 9.81 * time ** 2
    assert.ok(Math.abs(arrivalY - event.to[1]) < 1e-12)
  }
  assert.equal(generator.allocatedBalls, 6)
})

test('uses the moving thrower orientation when aiming a club catch', () => {
  const { movement } = resolveJugglerLayout(JSON.stringify({
    period: 4,
    poses: [
      { beat: 0, jugglers: { A: { position: [0, 0, 0], yawDegrees: 0 } } },
      { beat: 2, jugglers: { A: { position: [4, 0, 0], yawDegrees: 90 } } },
    ],
  }), ['A'])
  const generator = createGenerator(singleJuggler, {
    propType: 'club',
    movement,
    dwellThrow: 0.5,
    dwellCatch: 0.5,
    launchPositions: { A: { right: [[1, 0, 0]], left: [[1, 0, 0]] } },
    catchPositions: { A: { right: [[0, 0, 1]], left: [[0, 0, 1]] } },
  })
  const event = generator.generateNextBeat().find(item => item.type === 'throw')
  const orientation = clubOrientationAtCatch(event.hand, Math.PI / 8, event.spinRotations)
  const direction = new THREE.Vector3(0, 1, 0).applyQuaternion(orientation)
  const grip = new THREE.Vector3(...event.to).addScaledVector(direction, -CLUB_GRIP_OFFSET)
  const hand = new THREE.Vector3(3 + Math.sin(3 * Math.PI / 8), 0, Math.cos(3 * Math.PI / 8))
  assert.ok(grip.distanceTo(hand) < 1e-12)
})

test('schedules throws for jugglers omitted from later movement poses', () => {
  const { movement } = resolveJugglerLayout(JSON.stringify({
    period: 4,
    poses: [
      { beat: 0, jugglers: {
        A: { position: [0, 0, 0], yawDegrees: 0 },
        B: { position: [10, 0, 0], yawDegrees: 0 },
      } },
      { beat: 2, jugglers: { A: { position: [4, 0, 0], yawDegrees: 0 } } },
    ],
  }), ['A', 'B'])
  const pattern = normalizePattern('[[A, A3], [B, B3]]')
  const generator = createGenerator(pattern, {
    movement,
    dwellThrow: 0.5,
    dwellCatch: 0.5,
    launchPositions: {
      A: { right: [[1, 0, 0]], left: [[1, 0, 0]] },
      B: { right: [[11, 0, 0]], left: [[11, 0, 0]] },
    },
    catchPositions: {
      A: { right: [[0, 0, 1]], left: [[0, 0, 1]] },
      B: { right: [[10, 0, 1]], left: [[10, 0, 1]] },
    },
  })
  const throws = generator.generateNextBeat().filter(event => event.type === 'throw')
  assert.deepEqual(throws.find(event => event.juggler === 'A').from, [2, 0, 0])
  assert.deepEqual(throws.find(event => event.juggler === 'B').from, [11, 0, 0])
  assert.deepEqual(throws.find(event => event.juggler === 'B').to, [10, 0, 1])
})

test('aims catches at physical jugglers after a movement role change', () => {
  const pattern = normalizePattern('[[A,B3,3],[B,C3,3],[C,A3,3]]', undefined, {
    rolePermutation: ['B', 'C', 'A'],
  })
  const pose = x => ({ position: [x, 0, 0], yawDegrees: 0 })
  const { movement: poses } = resolveJugglerLayout(JSON.stringify({
    period: 2,
    poses: [
      { beat: 0, jugglers: { A: pose(0), B: pose(10), C: pose(20) } },
      { beat: 1, jugglers: { A: pose(2), B: pose(12), C: pose(22) } },
    ],
  }), pattern.jugglers)
  const movement = applyRolePermutationToMovement(poses, pattern)
  const generator = createGenerator(pattern, {
    movement,
    rolePermutation: pattern.rolePermutation,
    dwellThrow: 0.5,
    dwellCatch: 0.5,
    launchPositions: {
      A: { right: [[1, 0, 0]], left: [[1, 0, 0]] },
      B: { right: [[11, 0, 0]], left: [[11, 0, 0]] },
      C: { right: [[21, 0, 0]], left: [[21, 0, 0]] },
    },
    catchPositions: {
      A: { right: [[0, 0, 1]], left: [[0, 0, 1]] },
      B: { right: [[10, 0, 1]], left: [[10, 0, 1]] },
      C: { right: [[20, 0, 1]], left: [[20, 0, 1]] },
    },
  })
  const events = Array.from({ length: 4 }, () => generator.generateNextBeat()).flat()
  const pass = events.find(event => event.type === 'throw' && event.beat === 0 && event.juggler === 'A')
  const catchEvent = events.find(event => event.type === 'catch' && event.ballId === pass.ballId)

  assert.equal(pass.landingJuggler, 'B')
  assert.deepEqual(pass.from, [2, 0, 0])
  assert.deepEqual(pass.to, [1, 0, 1])
  assert.deepEqual(catchEvent.position, pass.to)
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

test('marks pass preparations separately from self preparations for both hands', () => {
  const pattern = normalizePattern('[[A,B3,3,3],[B,A3,3,3]]')
  const generator = createGenerator(pattern, { dwellThrow: 1 })
  const events = Array.from({ length: 6 }, () => generator.generateNextBeat()).flat()
  for (const juggler of pattern.jugglers) {
    const preparations = events.filter(event => event.type === 'prepare' && event.juggler === juggler)
    assert.deepEqual(preparations.map(event => [event.hand, event.isPass]), [
      ['R', true], ['L', false], ['R', false],
      ['L', true], ['R', false], ['L', false],
    ])
    for (const preparation of preparations) {
      const release = events.find(event => event.type === 'throw' &&
        event.juggler === juggler && event.beat === preparation.beat)
      assert.equal(preparation.time + preparation.duration, release.time)
    }
  }
})

test('slows club pass preparation without starting before the club is caught', () => {
  const pattern = normalizePattern('[[A,B3,3,3],[B,A3,3,3]]')
  const positions = createPositions(pattern.jugglers)
  const passLaunchPositions = Object.fromEntries(pattern.jugglers.map((juggler, index) => [
    juggler, { right: [[index * 2 - 0.2, 1.5, 0.3]], left: [[index * 2 + 0.2, 1.5, 0.3]] },
  ]))
  const generator = createGenerator(pattern, {
    propType: 'club',
    jugglerPositions: { A: { yaw: 0 }, B: { yaw: Math.PI } },
    passLaunchPositions,
    dwellThrow: 1,
  })
  const events = Array.from({ length: 10 }, () => generator.generateNextBeat()).flat()
  for (const preparation of events.filter(event => event.type === 'prepare')) {
    const release = events.find(event => event.type === 'throw' &&
      event.juggler === preparation.juggler && event.beat === preparation.beat)
    if (preparation.isPass) {
      assert.ok(Math.abs(preparation.duration - 0.4) < 1e-12)
      const caught = events.filter(event => event.type === 'catch' &&
        event.ballId === release.ballId && event.time <= release.time)
        .sort((a, b) => b.time - a.time)[0]
      if (caught) assert.ok(preparation.time >= caught.time)
    } else {
      assert.ok(Math.abs(preparation.duration - 0.175) < 1e-12)
    }
    const side = release.hand === 'R' ? 'right' : 'left'
    const anchors = preparation.isPass ? passLaunchPositions : positions.launchPositions
    assert.deepEqual(release.from, anchors[release.juggler][side][0])
    assert.ok(Math.abs(preparation.time + preparation.duration - release.time) < 1e-12)
  }
})

test('limits pass windup to the time a caught club is available', () => {
  const pattern = normalizePattern('[[A,B3,3,3],[B,A3,3,3]]')
  for (const dwellThrow of [0, 0.1]) {
    const generator = createGenerator(pattern, {
      propType: 'club',
      jugglerPositions: { A: { yaw: 0 }, B: { yaw: Math.PI } },
      passLaunchPositions: createPositions(pattern.jugglers).launchPositions,
      dwellThrow,
    })
    const events = Array.from({ length: 5 }, () => generator.generateNextBeat()).flat()
    const releases = events.filter(event => event.type === 'throw' && event.isPass && event.beat === 3)
    assert.equal(releases.length, 2)
    for (const release of releases) {
      const caught = events.find(event => event.type === 'catch' &&
        event.ballId === release.ballId && event.time <= release.time)
      const preparation = events.find(event => event.type === 'prepare' &&
        event.juggler === release.juggler && event.beat === release.beat)
      assert.ok(caught)
      if (dwellThrow === 0) {
        assert.equal(preparation, undefined)
      } else {
        assert.ok(Math.abs(preparation.time - caught.time) < 1e-12)
        assert.ok(Math.abs(preparation.duration - 0.05) < 1e-12)
      }
    }
  }
})

test('adjusts only short throws and preserves the timing of longer throws', () => {
  const pattern = normalizePattern('[[A, A5, A3, A1]]')
  const generator = createGenerator(pattern, { dwellThrow: 1 })
  const events = Array.from({ length: 30 }, () => generator.generateNextBeat()).flat()
  const throws = events.filter(event => event.type === 'throw')
  assert.deepEqual(generator.dwellAdjustments, [{ height: 1, dwellCatch: 0, dwellThrow: 0.7 }])
  assert.equal(generator.minimumThrowDwell, 0.7)
  for (const event of throws) {
    const dwell = event.height === 1 ? 0.7 : 1
    assert.ok(Math.abs(event.time - (event.beat + dwell) * 0.5) < 1e-12)
    assert.ok(Math.abs(event.flightTime - (event.height - dwell) * 0.5) < 1e-12)
    const catchEvent = events.find(candidate => candidate.type === 'catch' &&
      candidate.ballId === event.ballId && candidate.beat === event.landingBeat)
    if (catchEvent) assert.ok(Math.abs(catchEvent.time - event.time - event.flightTime) < 1e-12)
  }
  assert.equal(generator.allocatedBalls, pattern.ballCount)
})

test('reduces the larger catch dwell without changing throw dwell', () => {
  const generator = createGenerator(normalizePattern('[[A, A1]]'), {
    dwellCatch: 0.8,
    dwellThrow: 0.6,
  })
  const events = Array.from({ length: 3 }, () => generator.generateNextBeat()).flat()
  const firstThrow = events.find(event => event.type === 'throw' && event.beat === 0)
  const firstCatch = events.find(event => event.type === 'catch' && event.ballId === firstThrow.ballId)
  assert.ok(Math.abs(generator.dwellAdjustments[0].dwellCatch - 0.28) < 1e-12)
  assert.equal(generator.dwellAdjustments[0].dwellThrow, 0.6)
  assert.equal(generator.minimumThrowDwell, 0.6)
  assert.ok(Math.abs(firstThrow.time - 0.3) < 1e-12)
  assert.ok(Math.abs(firstCatch.time - 0.36) < 1e-12)
  assert.ok(Math.abs(firstThrow.flightTime - 0.06) < 1e-12)
})

test('preserves a short throw dwell when it already leaves flight time', () => {
  const generator = createGenerator(normalizePattern('[[A, A1]]'), { dwellThrow: 0.8 })
  const release = generator.generateNextBeat().find(event => event.type === 'throw')
  assert.deepEqual(generator.dwellAdjustments, [])
  assert.equal(generator.minimumThrowDwell, 0.8)
  assert.equal(release.time, 0.4)
})

test('samples moving anchors at adjusted release and catch times', () => {
  const { movement } = resolveJugglerLayout(JSON.stringify({
    period: 4,
    poses: [
      { beat: 0, jugglers: { A: { position: [0, 0, 0], yawDegrees: 0 } } },
      { beat: 2, jugglers: { A: { position: [4, 0, 0], yawDegrees: 0 } } },
    ],
  }), ['A'])
  const positions = { A: { right: [[0, 0, 0]], left: [[0, 0, 0]] } }
  for (const [dwellCatch, dwellThrow, releaseBeat, catchBeat] of [
    [0, 1, 0.7, 1],
    [0.8, 0.6, 0.6, 0.72],
  ]) {
    const generator = createGenerator(normalizePattern('[[A, A1]]'), {
      movement, dwellCatch, dwellThrow, launchPositions: positions, catchPositions: positions,
    })
    const release = generator.generateNextBeat().find(event => event.type === 'throw')
    assert.ok(Math.abs(release.from[0] - 2 * releaseBeat) < 1e-12)
    assert.ok(Math.abs(release.to[0] - 2 * catchBeat) < 1e-12)
  }
})

test('rejects dwell values when reducing only the larger cannot leave flight time', () => {
  assert.throws(() => createGenerator(singleJuggler, {
    dwellCatch: 3,
    dwellThrow: 4,
  }), /even if the larger dwell is zero/)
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

test('lookahead accounts for an earlier adjusted throw preparation', () => {
  const generator = createGenerator(normalizePattern('[[A, A5, A3, A1]]'), { dwellThrow: 1 })
  generator.generateNextBeat()
  generator.generateNextBeat()
  const boundary = getPrecalculatedThrough(generator.nextBeat, 0.5, 0, generator.minimumThrowDwell, 0.35)
  const earliest = Math.min(...generator.generateNextBeat().map(event => event.time))
  assert.ok(boundary < earliest)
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
