import { jugglerPoseAtBeat } from '../scene/juggler-layout.js'
import { remapJuggler } from '../notation/mhn.js'
import { Vector3 } from 'three'
import {
  CLUB_PASS_PREPARATION_FRACTION,
  clubCenterAtHand,
  clubOrientationAtCatch,
} from '../props/club.js'

const SIDE_NAMES = { R: 'right', L: 'left' }

function handForLabel(hand, sequence, beat) {
  return hand ?? sequence.hands[beat % sequence.hands.length]
}

function handSequenceEntry(sequenceRow, beat) {
  return sequenceRow.entries[beat % sequenceRow.entries.length]
}

function handSequenceForRow(handSequence, row) {
  return handSequence.rows.find(sequenceRow => {
    if (sequenceRow.label === row.label) return true
    if (sequenceRow.hand && sequenceRow.hand !== row.hand) return false
    return sequenceRow.juggler === row.juggler && row.hand === null
  })
}

function positionForBeat(positions, juggler, hand, beat, movement, poseBeat) {
  const handPositions = positions?.[juggler]?.[SIDE_NAMES[hand]]
  if (!handPositions) {
    throw new Error(`No hand positions are available for ${juggler}${hand}`)
  }
  const position = Array.isArray(handPositions[0])
    ? handPositions[beat % handPositions.length]
    : handPositions
  if (!movement) return [...position]

  const initial = movement.poses[0].jugglers[juggler]
  const current = jugglerPoseAtBeat(movement, juggler, poseBeat)
  const dx = position[0] - initial.position[0]
  const dz = position[2] - initial.position[2]
  const angle = current.yaw - initial.yaw
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return [
    current.position[0] + cos * dx + sin * dz,
    current.position[1] + position[1] - initial.position[1],
    current.position[2] - sin * dx + cos * dz,
  ]
}

function handKey(juggler, hand) {
  return `${juggler}:${hand}`
}

export function getLookaheadBeatLimit(
  viewerTime,
  period,
  beatDuration,
  dwellCatch,
  dwellThrow,
  preparationFraction,
) {
  const desiredEndTime = viewerTime + period * beatDuration * 10
  const compensation = Math.max(
    dwellCatch + preparationFraction,
    preparationFraction - dwellThrow,
    0,
  )
  return Math.ceil(desiredEndTime / beatDuration + compensation + 1e-9)
}

export function getPrecalculatedThrough(
  nextBeat,
  beatDuration,
  dwellCatch,
  dwellThrow,
  preparationFraction,
) {
  const nextCatchTime = (nextBeat - dwellCatch) * beatDuration
  const nextCatchPreparationTime = (
    nextBeat - dwellCatch - preparationFraction
  ) * beatDuration
  const nextPreparationTime = (nextBeat + dwellThrow - preparationFraction) * beatDuration
  return Math.max(
    0,
    Math.min(nextCatchTime, nextCatchPreparationTime, nextPreparationTime) - 0.000001,
  )
}

export function throwSpinRotations(sourceJuggler, destinationJuggler) {
  return sourceJuggler === destinationJuggler ? 1 : 1.25
}

export function createEventGenerator({
  rows,
  period,
  ballCount,
  handSequence,
  rolePermutation = null,
  movement = null,
  propType = 'ball',
  jugglerPositions,
  beatDuration,
  launchPositions,
  passLaunchPositions,
  catchPositions,
  gravity = 9.81,
  preparationFraction = 0.35,
  dwellCatch = 0,
  dwellThrow = 0,
}) {
  const groups = [...new Set(rows.map(row => row.juggler))]
  const handCount = handSequence.type === 'rows'
    ? handSequence.rows.reduce((count, row) => count + row.entries.length, 0)
    : 0
  if (!rows.length || !period || !handCount || beatDuration <= 0) {
    throw new Error('The event generator requires MHN rows, hands, and positive beat duration')
  }
  if (
    !Number.isFinite(dwellCatch) ||
    !Number.isFinite(dwellThrow) ||
    dwellCatch < 0 ||
    dwellThrow < 0
  ) {
    throw new Error('Catch and throw dwell times must be non-negative finite numbers')
  }
  for (const row of rows) {
    for (const [index, entry] of row.throws.entries()) {
      const hasThrownPhase = entry && (
        !entry.holdPhases?.length ||
        entry.holdPhases.some((isHold, beat) => beat % period === index && !isHold)
      )
      if (
        hasThrownPhase &&
        entry.height > 0 &&
        entry.height <= dwellCatch + dwellThrow
      ) {
        throw new Error(
          `Throw height ${entry.height} leaves no flight time with these dwell values`,
        )
      }
    }
  }

  const heldByHand = new Map()
  const availableAt = new Map()
  const catchesByBeat = new Map()
  const preparationDuration = beatDuration * preparationFraction
  const motionScale = Math.max(1, dwellThrow)
  const throwPreparationDuration = preparationDuration * motionScale
  let nextBeat = 0
  let allocatedBalls = 0

  function heldBallsFor(juggler, hand) {
    const key = handKey(juggler, hand)
    let heldBalls = heldByHand.get(key)
    if (!heldBalls) {
      heldBalls = []
      heldByHand.set(key, heldBalls)
    }
    return heldBalls
  }

  function generateNextBeat() {
    const beat = nextBeat++
    const patternTime = beat * beatDuration
    const throwTime = patternTime + dwellThrow * beatDuration
    const events = []

    const arrivals = catchesByBeat.get(beat) || []
    catchesByBeat.delete(beat)
    for (const arrival of arrivals) {
      heldBallsFor(arrival.juggler, arrival.hand).push(arrival.ballId)
      availableAt.set(arrival.ballId, arrival.time)
      if (arrival.time >= preparationDuration) {
        events.push({
          type: 'prepareCatch',
          time: arrival.time - preparationDuration,
          duration: preparationDuration,
          beat,
          juggler: arrival.juggler,
          hand: arrival.hand,
          ballId: arrival.ballId,
          height: arrival.height,
        })
      }
      events.push({
        type: 'catch',
        time: arrival.time,
        beat,
        juggler: arrival.juggler,
        hand: arrival.hand,
        ballId: arrival.ballId,
        position: [...arrival.position],
      })
    }

    for (const row of rows) {
      const entry = row.throws[beat % period]
      if (!entry) continue

      const sourceSequenceRow = handSequenceForRow(handSequence, row)
      const sequenceSource = handSequenceEntry(sourceSequenceRow, beat)
      const repetition = Math.floor(beat / period)
      const source = sequenceSource.juggler
        ? {
            juggler: remapJuggler(
              sequenceSource.juggler,
              rolePermutation,
              groups,
              repetition,
            ),
            hand: sequenceSource.hand,
          }
        : {
            juggler: remapJuggler(
              row.juggler,
              rolePermutation,
              groups,
              repetition,
            ),
            hand: row.hand ?? sequenceSource.hand,
          }
      const sourceHand = source.hand
      const landingBeat = beat + entry.height
      let destination
      if (entry.targetActor) {
        destination = {
          juggler: remapJuggler(
            entry.targetActor,
            rolePermutation,
            groups,
            repetition,
          ),
          hand: entry.targetHand,
        }
      } else if (entry.targetHand) {
        destination = {
          juggler: remapJuggler(
            entry.targetJuggler,
            rolePermutation,
            groups,
            repetition,
          ),
          hand: entry.targetHand,
        }
      } else {
        const targetRow = rows.find(candidate =>
          candidate.juggler === entry.targetJuggler)
        const targetSequenceRow = handSequenceForRow(handSequence, targetRow)
        const sequenceTarget = handSequenceEntry(targetSequenceRow, landingBeat)
        destination = {
          juggler: remapJuggler(
            sequenceTarget.juggler ?? entry.targetJuggler,
            rolePermutation,
            groups,
            repetition,
          ),
          hand: sequenceTarget.hand,
        }
      }
      const landingHand = destination.hand
      const isHold = entry.holdPhases?.[beat % entry.holdPhases.length] ?? false

      if (isHold) {
        const heldBalls = heldBallsFor(source.juggler, sourceHand)
        let ballId = heldBalls[heldBalls.length - 1]
        let spawn = false
        if (ballId === undefined) {
          if (allocatedBalls >= ballCount) {
            throw new Error(
              `No ball is available to hold in ${source.juggler}${sourceHand} at beat ${beat + 1}`,
            )
          }
          ballId = allocatedBalls++
          heldBalls.push(ballId)
          availableAt.set(ballId, patternTime)
          spawn = true
        }
        events.push({
          type: 'hold',
          time: patternTime,
          beat,
          juggler: source.juggler,
          hand: sourceHand,
          ballId,
          spawn,
        })
        continue
      }

      if (entry.height === 0) continue

      const sourceKey = handKey(source.juggler, sourceHand)
      const heldBalls = heldBallsFor(source.juggler, sourceHand)
      let ballId = heldBalls.pop()
      if (heldBalls.length === 0) heldByHand.delete(sourceKey)
      let spawn = false
      if (ballId === undefined) {
        if (allocatedBalls >= ballCount) {
          throw new Error(
            `No ball is available for the throw from ${source.juggler}${sourceHand} at beat ${beat + 1}`,
          )
        }
        ballId = allocatedBalls++
        spawn = true
      }

      const isPass = source.juggler !== destination.juggler
      let preparationStart = throwTime - throwPreparationDuration
      let preparationLength = throwPreparationDuration
      if (propType === 'club' && isPass) {
        const desiredDuration = beatDuration * Math.max(preparationFraction, CLUB_PASS_PREPARATION_FRACTION) * motionScale
        preparationStart = Math.max(0, throwTime - desiredDuration, availableAt.get(ballId) ?? 0)
        preparationLength = throwTime - preparationStart
      }
      if (preparationStart >= 0 && preparationStart < throwTime) {
        events.push({
          type: 'prepare',
          time: preparationStart,
          duration: preparationLength,
          beat,
          juggler: source.juggler,
          hand: sourceHand,
          height: entry.height,
          isPass,
        })
      }
      availableAt.delete(ballId)

      const from = positionForBeat(
        propType === 'club' && isPass ? passLaunchPositions : launchPositions,
        source.juggler,
        sourceHand,
        beat,
        movement,
        beat + dwellThrow,
      )
      const catchPosition = positionForBeat(
        catchPositions,
        destination.juggler,
        landingHand,
        landingBeat,
        movement,
        landingBeat - dwellCatch,
      )
      const spinRotations = throwSpinRotations(source.juggler, destination.juggler)
      let to = catchPosition
      if (propType === 'club') {
        const yaw = movement
          ? jugglerPoseAtBeat(movement, source.juggler, beat + dwellThrow).yaw
          : jugglerPositions?.[source.juggler]?.yaw
        if (!Number.isFinite(yaw)) {
          throw new Error(`No juggler orientation is available for ${source.juggler}`)
        }
        to = clubCenterAtHand(
          new Vector3(...catchPosition),
          clubOrientationAtCatch(sourceHand, yaw, spinRotations, isPass),
        ).toArray()
      }
      const flightTime = (entry.height - dwellCatch - dwellThrow) * beatDuration
      const catchTime = (landingBeat - dwellCatch) * beatDuration
      const velocity = {
        x: (to[0] - from[0]) / flightTime,
        y: (to[1] - from[1] + 0.5 * gravity * flightTime ** 2) / flightTime,
        z: (to[2] - from[2]) / flightTime,
      }

      events.push({
        type: 'throw',
        time: throwTime,
        beat,
        juggler: source.juggler,
        hand: sourceHand,
        landingJuggler: destination.juggler,
        landingHand,
        landingBeat,
        height: entry.height,
        isPass,
        motionScale,
        ballId,
        spawn,
        from,
        to,
        velocity,
        flightTime,
        spinRotations,
      })

      const arrivalsAtLanding = catchesByBeat.get(landingBeat) || []
      arrivalsAtLanding.push({
        ballId,
        juggler: destination.juggler,
        hand: landingHand,
        height: entry.height,
        position: to,
        time: catchTime,
      })
      catchesByBeat.set(landingBeat, arrivalsAtLanding)
    }

    const priority = { catch: 0, hold: 1, prepare: 2, prepareCatch: 2, throw: 3 }
    return events.sort((a, b) => a.time - b.time || priority[a.type] - priority[b.type])
  }

  return {
    get nextBeat() {
      return nextBeat
    },
    get allocatedBalls() {
      return allocatedBalls
    },
    generateNextBeat,
  }
}
