const SIDE_NAMES = { R: 'right', L: 'left' }

function positionForBeat(positions, hand, beat) {
  const handPositions = positions[hand]
  const position = Array.isArray(handPositions[0])
    ? handPositions[beat % handPositions.length]
    : handPositions
  return [...position]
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

export function createEventGenerator({
  throws,
  ballCount,
  handSequence,
  beatDuration,
  launchPositions,
  catchPositions,
  gravity = 9.81,
  preparationFraction = 0.35,
  dwellCatch = 0,
  dwellThrow = 0,
}) {
  if (!throws.length || !handSequence.length || beatDuration <= 0) {
    throw new Error('The event generator requires a pattern, hands, and positive beat duration')
  }
  if (
    !Number.isFinite(dwellCatch) ||
    !Number.isFinite(dwellThrow) ||
    dwellCatch < 0 ||
    dwellThrow < 0
  ) {
    throw new Error('Catch and throw dwell times must be non-negative finite numbers')
  }
  for (const height of throws) {
    if (height > 0 && height <= dwellCatch + dwellThrow) {
      throw new Error(
        `Throw height ${height} leaves no flight time with these dwell values`,
      )
    }
  }
  const heldByHand = Object.fromEntries(handSequence.map(hand => [hand, []]))
  const catchesByBeat = new Map()
  const preparationDuration = beatDuration * preparationFraction
  let nextBeat = 0
  let allocatedBalls = 0

  function generateNextBeat() {
    const beat = nextBeat++
    const patternTime = beat * beatDuration
    const throwTime = patternTime + dwellThrow * beatDuration
    const height = throws[beat % throws.length]
    const sourceHand = handSequence[beat % handSequence.length]
    const events = []

    if (height > 0 && throwTime >= preparationDuration) {
      events.push({
        type: 'prepare',
        time: throwTime - preparationDuration,
        beat,
        hand: sourceHand,
        height,
      })
    }

    const arrivals = catchesByBeat.get(beat) || []
    catchesByBeat.delete(beat)
    for (const arrival of arrivals) {
      heldByHand[arrival.hand].push(arrival.ballId)
      if (arrival.time >= preparationDuration) {
        events.push({
          type: 'prepareCatch',
          time: arrival.time - preparationDuration,
          beat,
          hand: arrival.hand,
          ballId: arrival.ballId,
          height: arrival.height,
        })
      }
      events.push({
        type: 'catch',
        time: arrival.time,
        beat,
        hand: arrival.hand,
        ballId: arrival.ballId,
        position: [...arrival.position],
      })
    }

    if (height > 0) {
      const source = SIDE_NAMES[sourceHand]
      let ballId = heldByHand[sourceHand].pop()
      let spawn = false
      if (ballId === undefined) {
        if (allocatedBalls >= ballCount) {
          throw new Error(`No ball is available for the throw at beat ${beat + 1}`)
        }
        ballId = allocatedBalls++
        spawn = true
      }

      const landingBeat = beat + height
      const landingHand = handSequence[landingBeat % handSequence.length]
      const destination = SIDE_NAMES[landingHand]
      const from = positionForBeat(launchPositions, source, beat)
      const to = positionForBeat(catchPositions, destination, landingBeat)
      const flightTime = (height - dwellCatch - dwellThrow) * beatDuration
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
        hand: sourceHand,
        landingHand,
        landingBeat,
        height,
        ballId,
        spawn,
        from,
        to,
        velocity,
        flightTime,
      })

      const arrivalsAtLanding = catchesByBeat.get(landingBeat) || []
      arrivalsAtLanding.push({ ballId, hand: landingHand, height, position: to, time: catchTime })
      catchesByBeat.set(landingBeat, arrivalsAtLanding)
    }

    const priority = { catch: 0, prepare: 1, prepareCatch: 1, throw: 2 }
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
