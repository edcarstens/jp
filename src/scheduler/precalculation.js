import { jugglerPoseAtBeat } from '../scene/juggler-layout.js'
import { remapJuggler } from '../notation/mhn.js'
import { Vector3 } from 'three'
import { BALL_RADIUS } from '../constants.js'
import { solveBounce } from '../physics/bounce.js'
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

export function throwSpinRotations(sourceJuggler, destinationJuggler, height, overrides = null) {
  const override = overrides?.[height]
  if (override !== undefined) return override + (sourceJuggler !== destinationJuggler ? 0.25 : 0)
  if (sourceJuggler !== destinationJuggler) return Math.max(0, height - 2) + 0.25
  return height === 1 ? 0 : Math.max(1, height - 2)
}

export function createEventGenerator({
  rows,
  period,
  ballCount,
  handSequence,
  rolePermutation = null,
  movement = null,
  propType = 'ball',
  clubRotations = null,
  jugglerPositions,
  beatDuration,
  launchPositions,
  sameHandLaunchPositions,
  passLaunchPositions,
  catchPositions,
  gravity = 9.81,
  preparationFraction = 0.35,
  dwellCatch = 0,
  dwellThrow = 0,
  bounceMatrix = null,
  bounceRestitution = 1,
  bounceFriction = 0.2,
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
  const dwellByHeight = new Map()
  const dwellAdjustments = []
  let minimumThrowDwell = dwellThrow
  for (const [rowIndex, row] of rows.entries()) {
    for (const [index, entry] of row.throws.entries()) {
      const hasThrownPhase = entry && (
        bounceMatrix?.[rowIndex]?.[index] ||
        !entry.holdPhases?.length ||
        entry.holdPhases.some((isHold, beat) => beat % period === index && !isHold)
      )
      if (!hasThrownPhase || entry.height <= 0 || dwellByHeight.has(entry.height)) continue
      let catchDwell = dwellCatch
      let throwDwell = dwellThrow
      if (entry.height <= catchDwell + throwDwell) {
        const smaller = Math.min(catchDwell, throwDwell)
        if (smaller >= entry.height) {
          throw new Error(
            `Throw height ${entry.height} leaves no flight time even if the larger dwell is zero`,
          )
        }
        const adjusted = (entry.height - smaller) * 0.7
        if (throwDwell >= catchDwell) throwDwell = adjusted
        else catchDwell = adjusted
        if (entry.height - catchDwell - throwDwell <= 0) {
          throw new Error(`Throw height ${entry.height} leaves no representable flight time`)
        }
        dwellAdjustments.push({ height: entry.height, dwellCatch: catchDwell, dwellThrow: throwDwell })
      }
      minimumThrowDwell = Math.min(minimumThrowDwell, throwDwell)
      dwellByHeight.set(entry.height, { dwellCatch: catchDwell, dwellThrow: throwDwell })
    }
  }

  const heldByHand = new Map()
  const availableAt = new Map()
  const catchesByBeat = new Map()
  const preparationDuration = beatDuration * preparationFraction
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

  function sourceForBeat(row, beat) {
    const sourceSequenceRow = handSequenceForRow(handSequence, row)
    const sequenceSource = handSequenceEntry(sourceSequenceRow, beat)
    const repetition = Math.floor(beat / period)
    return {
      juggler: remapJuggler(
        sequenceSource.juggler ?? row.juggler,
        rolePermutation,
        groups,
        repetition,
      ),
      hand: sequenceSource.juggler ? sequenceSource.hand : row.hand ?? sequenceSource.hand,
    }
  }

  function hasImmediateBounceRelatedThrow(destination, beat, incomingBounce) {
    return rows.some((row, rowIndex) => {
      const entry = row.throws[beat % period]
      if (!entry || entry.height === 0) return false
      const outgoingBounce = bounceMatrix?.[rowIndex]?.[beat % period]
      if (!incomingBounce && !outgoingBounce) return false
      if (!outgoingBounce && (entry.holdPhases?.[beat % entry.holdPhases.length] ?? false)) return false
      if (dwellByHeight.get(entry.height)?.dwellThrow !== 0) return false
      const source = sourceForBeat(row, beat)
      return source.juggler === destination.juggler && source.hand === destination.hand
    })
  }

  function generateNextBeat() {
    const beat = nextBeat++
    const patternTime = beat * beatDuration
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

    for (const [rowIndex, row] of rows.entries()) {
      const entry = row.throws[beat % period]
      if (!entry) continue
      const bounce = bounceMatrix?.[rowIndex]?.[beat % period]

      const repetition = Math.floor(beat / period)
      const source = sourceForBeat(row, beat)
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
      const isHold = !bounce && (entry.holdPhases?.[beat % entry.holdPhases.length] ?? false)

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

      const { dwellCatch: catchDwell, dwellThrow: throwDwell } = dwellByHeight.get(entry.height)
      const throwTime = patternTime + throwDwell * beatDuration
      const motionScale = Math.max(1, throwDwell)
      const throwPreparationDuration = preparationDuration * motionScale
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
      const sameHand = !isPass && sourceHand === destination.hand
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
          sameHand,
        })
      }
      availableAt.delete(ballId)

      const from = positionForBeat(
        propType === 'club' && isPass
          ? passLaunchPositions
          : propType === 'club' && sameHand
            ? sameHandLaunchPositions ?? launchPositions
            : launchPositions,
        source.juggler,
        sourceHand,
        beat,
        movement,
        beat + throwDwell,
      )
      const immediateRethrow = propType === 'ball' && catchDwell === 0 &&
        hasImmediateBounceRelatedThrow(destination, landingBeat, bounce)
      const catchPosition = positionForBeat(
        immediateRethrow ? launchPositions : catchPositions,
        destination.juggler,
        landingHand,
        landingBeat,
        movement,
        landingBeat - catchDwell,
      )
      const spinRotations = throwSpinRotations(
        source.juggler, destination.juggler, entry.height, propType === 'club' ? clubRotations : null,
      )
      let to = catchPosition
      if (propType === 'club') {
        const yaw = movement
          ? jugglerPoseAtBeat(movement, source.juggler, beat + throwDwell).yaw
          : jugglerPositions?.[source.juggler]?.yaw
        if (!Number.isFinite(yaw)) {
          throw new Error(`No juggler orientation is available for ${source.juggler}`)
        }
        to = clubCenterAtHand(
          new Vector3(...catchPosition),
          clubOrientationAtCatch(sourceHand, yaw, spinRotations, isPass, sameHand),
        ).toArray()
      }
      const flightTime = (entry.height - catchDwell - throwDwell) * beatDuration
      const catchTime = (landingBeat - catchDwell) * beatDuration
      let velocity = {
        x: (to[0] - from[0]) / flightTime,
        y: (to[1] - from[1] + 0.5 * gravity * flightTime ** 2) / flightTime,
        z: (to[2] - from[2]) / flightTime,
      }

      let bounceSolution
      if (bounce) {
        try {
          bounceSolution = solveBounce({
            from, to, duration: flightTime, radius: BALL_RADIUS, gravity,
            restitution: bounceRestitution, friction: bounceFriction,
            spin: bounce.spin, direction: bounce.direction, catchDirection: bounce.catchDirection,
            bounces: bounce.bounces,
          })
        } catch (error) {
          throw new Error(`Bounce for ${row.label}, beat ${beat + 1}: ${error.message}`)
        }
        velocity = bounceSolution.velocity
      }

      events.push({
        type: 'throw',
        time: throwTime,
        beat,
        juggler: source.juggler,
        hand: sourceHand,
        landingJuggler: destination.juggler,
        landingHand,
        sameHand,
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
        bounceSpin: bounce?.spin,
      })

      if (bounceSolution) {
        for (const impact of bounceSolution.impacts ?? [bounceSolution]) {
          events.push({
            type: 'bounce',
            time: throwTime + impact.time,
            ballId,
            position: impact.position,
            velocity: impact.reboundVelocity,
            spin: impact.reboundSpin,
          })
        }
      }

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

    const priority = { catch: 0, hold: 1, prepare: 2, prepareCatch: 2, bounce: 2, throw: 3 }
    return events.sort((a, b) => a.time - b.time || priority[a.type] - priority[b.type])
  }

  return {
    dwellAdjustments,
    minimumThrowDwell,
    get nextBeat() {
      return nextBeat
    },
    get allocatedBalls() {
      return allocatedBalls
    },
    generateNextBeat,
  }
}
