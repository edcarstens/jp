import {
  createEventGenerator,
  getLookaheadBeatLimit,
  getPrecalculatedThrough,
} from './precalculation.js'
import { CLUB_PASS_PREPARATION_FRACTION } from '../props/club.js'

let generator
let period
let beatDuration
let dwellCatch
let dwellThrow
let minimumThrowDwell
let preparationFraction
let requestedTime = 0
let initialLeadTime
let readySent = false
let pumping = false
let pendingEvents = []

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

self.onmessage = event => {
  const message = event.data
  if (message.type === 'init') {
    generator = undefined
    try {
      period = message.period
      beatDuration = message.beatDuration
      dwellCatch = message.dwellCatch
      dwellThrow = message.dwellThrow
      const maxPreparationFraction = message.propType === 'club'
        ? Math.max(message.preparationFraction, CLUB_PASS_PREPARATION_FRACTION)
        : message.preparationFraction
      preparationFraction = maxPreparationFraction * Math.max(1, dwellThrow)
      initialLeadTime = period * beatDuration * 10
      generator = createEventGenerator(message)
      minimumThrowDwell = generator.minimumThrowDwell
      if (generator.dwellAdjustments.length) {
        self.postMessage({ type: 'dwellAdjusted', adjustments: generator.dwellAdjustments })
      }
      requestedTime = 0
      pendingEvents = []
      readySent = false
      pump()
    } catch (error) {
      self.postMessage({ type: 'error', message: errorMessage(error) })
    }
  } else if (message.type === 'advance' && generator) {
    requestedTime = Math.max(requestedTime, message.viewerTime)
    pump()
  }
}

function pump() {
  if (pumping || !generator) return
  pumping = true
  setTimeout(generateChunk, 0)
}

function generateChunk() {
  try {
    const targetBeat = getLookaheadBeatLimit(
      requestedTime,
      period,
      beatDuration,
      dwellCatch,
      minimumThrowDwell,
      preparationFraction,
    )
    const generatedEvents = []
    let beatsGenerated = 0
    while (generator.nextBeat < targetBeat && beatsGenerated < 128) {
      generatedEvents.push(...generator.generateNextBeat())
      beatsGenerated++
    }

    if (generatedEvents.length) {
      pendingEvents.push(...generatedEvents)
    }

    const generatedThrough = Math.min(
      requestedTime + initialLeadTime,
      getPrecalculatedThrough(
        generator.nextBeat,
        beatDuration,
        dwellCatch,
        minimumThrowDwell,
        preparationFraction,
      ),
    )

    pendingEvents.sort((a, b) => a.time - b.time || eventPriority(a.type) - eventPriority(b.type))
    let readyEventCount = 0
    while (readyEventCount < pendingEvents.length &&
      pendingEvents[readyEventCount].time <= generatedThrough) {
      readyEventCount++
    }
    if (readyEventCount > 0) {
      self.postMessage({
        type: 'events',
        events: pendingEvents.splice(0, readyEventCount),
      })
    }
    self.postMessage({ type: 'progress', generatedThrough })

    if (!readySent && generatedThrough >= initialLeadTime - 0.00001) {
      readySent = true
      self.postMessage({ type: 'ready' })
    }

    pumping = false
    if (generator.nextBeat < targetBeat) pump()
  } catch (error) {
    generator = undefined
    pumping = false
    self.postMessage({ type: 'error', message: errorMessage(error) })
  }
}

function eventPriority(type) {
  return type === 'catch' ? 0 : type === 'hold' ? 1 : type === 'throw' ? 3 : 2
}
