import {
  createEventGenerator,
  getLookaheadBeatLimit,
  getPrecalculatedThrough,
} from './precalculation.js'

let generator
let period
let beatDuration
let dwellCatch
let dwellThrow
let preparationFraction
let requestedTime = 0
let initialLeadTime
let readySent = false
let pumping = false
let pendingEvents = []

self.onmessage = event => {
  const message = event.data
  if (message.type === 'init') {
    try {
      period = message.throws.length
      beatDuration = message.beatDuration
      dwellCatch = message.dwellCatch
      dwellThrow = message.dwellThrow
      preparationFraction = message.preparationFraction
      initialLeadTime = period * beatDuration * 10
      generator = createEventGenerator(message)
      requestedTime = 0
      pendingEvents = []
      readySent = false
      pump()
    } catch (error) {
      self.postMessage({ type: 'error', message: error.message })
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
  const targetBeat = getLookaheadBeatLimit(
    requestedTime,
    period,
    beatDuration,
    dwellCatch,
    dwellThrow,
    preparationFraction,
  )
  const generatedEvents = []
  let beatsGenerated = 0

  try {
    while (generator.nextBeat < targetBeat && beatsGenerated < 128) {
      generatedEvents.push(...generator.generateNextBeat())
      beatsGenerated++
    }
  } catch (error) {
    pumping = false
    self.postMessage({ type: 'error', message: error.message })
    return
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
      dwellThrow,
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
}

function eventPriority(type) {
  return type === 'catch' ? 0 : type === 'throw' ? 2 : 1
}
