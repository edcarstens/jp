import {
  applyRolePermutationToMovement,
  createDefaultJugglerPositions,
  jugglerPoseAtBeat,
  resolveJugglerLayout,
} from '../scene/juggler-layout.js'
import { normalizePattern, parseHandSequence, parseRolePermutations } from '../notation/mhn.js'

export const POSITION_STEP = 0.25
export const ANGLE_STEP = Math.PI / 12
export const BEAT_STEP = 0.25
export const MAX_SPEED = 2.5

const DEFAULT_PERIOD = 4
const SAME_BEAT = 1e-9
const EDITOR_ONLY_PARAMS = ['return_origin', 'jugglers', 'beat_duration']

function splitLabels(text) {
  return [...new Set(String(text ?? '').split(/[\s,]+/).filter(Boolean))]
}

function labelsInPositions(input) {
  try {
    const value = JSON.parse(input)
    return Object.keys(value.poses ? value.poses[0].jugglers : value)
  } catch {
    return []
  }
}

// What the caller wants positioned, from the same URL parameters the viewer uses.
export function readRequest(params) {
  let error = null
  const mhn = params.get('mhn')
  if (mhn !== null) {
    try {
      const hands = params.get('hands')?.trim()
      const pattern = normalizePattern(mhn, hands ? parseHandSequence(hands) : undefined, {
        rolePermutation: parseRolePermutations(params.get('role_permutations')),
      })
      return { pattern, jugglers: pattern.jugglers, period: pattern.period, error }
    } catch (problem) {
      error = `Pattern: ${problem.message}`
    }
  }
  let jugglers = splitLabels(params.get('jugglers'))
  if (!jugglers.length) jugglers = labelsInPositions(params.get('juggler_positions'))
  if (!jugglers.length) jugglers = ['A', 'B']
  return { pattern: null, jugglers, period: DEFAULT_PERIOD, error }
}

export function parseJugglerLabels(text) {
  const labels = splitLabels(text)
  if (!labels.length || labels.some(label => !/^[A-Za-z][A-Za-z0-9]*$/.test(label))) {
    throw new Error('Enter juggler names such as A, B, C')
  }
  return labels
}

// The period is fixed by the pattern when jugglers change roles each period.
export function lockedPeriod(request) {
  return request.pattern?.rolePermutation ? request.pattern.period : null
}

// A short pattern leaves no room for a second pose, so start with whole repeats of it.
function defaultPeriod(request) {
  return lockedPeriod(request) ??
    request.period * Math.max(1, Math.ceil(DEFAULT_PERIOD / request.period))
}

export function createDocument(request, input = null) {
  const { jugglers } = request
  if (input === null || !input.trim()) {
    return {
      jugglers,
      moving: false,
      path: 'linear',
      period: defaultPeriod(request),
      poses: [{ beat: 0, jugglers: createDefaultJugglerPositions(jugglers) }],
    }
  }
  const { positions, movement } = resolveJugglerLayout(input, jugglers)
  const document = {
    jugglers,
    moving: Boolean(movement),
    path: movement?.path ?? 'linear',
    period: movement?.period ?? defaultPeriod(request),
    poses: movement?.poses ?? [{ beat: 0, jugglers: positions }],
  }
  const required = lockedPeriod(request)
  if (!movement || !required || required === document.period) return document
  return {
    ...setPeriod(document, required),
    notice: `The period was changed to the pattern's ${required} beats; later poses were removed.`,
  }
}

// Positions typed or read from a file. Without a pattern, they decide who the jugglers are.
export function loadPositions(request, text) {
  if (!text.trim()) throw new Error('There are no positions to load')
  const labels = request.pattern ? [] : labelsInPositions(text)
  const next = labels.length ? { ...request, jugglers: labels } : request
  return { request: next, document: createDocument(next, text) }
}

export function setPeriod(document, period) {
  if (!Number.isFinite(period) || period <= 0) {
    throw new Error('The period must be a positive number of beats')
  }
  return { ...document, period, poses: document.poses.filter(pose => pose.beat < period) }
}

export function setMoving(document, moving) {
  return {
    ...document,
    moving,
    poses: moving ? document.poses : [document.poses[0]],
  }
}

export function buildMovement(document, request) {
  if (!document.moving) return null
  const movement = { period: document.period, poses: document.poses }
  if (document.path === 'smooth') movement.path = 'smooth'
  return request.pattern ? applyRolePermutationToMovement(movement, request.pattern) : movement
}

export function placementAt(document, movement, juggler, beat) {
  return movement
    ? jugglerPoseAtBeat(movement, juggler, beat)
    : document.poses[0].jugglers[juggler]
}

export function keyframeAt(document, juggler, beat) {
  return document.poses.find(pose => Math.abs(pose.beat - beat) < SAME_BEAT)?.jugglers[juggler]
}

export function setPlacement(document, beat, juggler, placement) {
  const at = document.moving ? beat : 0
  const poses = [...document.poses]
  let index = poses.findIndex(pose => Math.abs(pose.beat - at) < SAME_BEAT)
  if (index < 0) {
    if (at < 0 || at >= document.period) throw new Error('Poses must be inside the movement period')
    index = poses.findIndex(pose => pose.beat > at)
    if (index < 0) index = poses.length
    poses.splice(index, 0, { beat: at, jugglers: {} })
  }
  poses[index] = { ...poses[index], jugglers: { ...poses[index].jugglers, [juggler]: placement } }
  return { ...document, poses }
}

export function removePlacement(document, beat, juggler) {
  const poses = document.poses.map(pose => {
    if (pose.beat === 0 || Math.abs(pose.beat - beat) >= SAME_BEAT) return pose
    const jugglers = { ...pose.jugglers }
    delete jugglers[juggler]
    return { ...pose, jugglers }
  }).filter(pose => Object.keys(pose.jugglers).length)
  return { ...document, poses }
}

function round(value, digits) {
  return Number(value.toFixed(digits)) || 0
}

export function toDegrees(yaw) {
  const degrees = round(Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 180 / Math.PI, 2)
  return degrees === -180 ? 180 : degrees
}

export function serialize(document) {
  const encode = placements => Object.fromEntries(document.jugglers
    .filter(juggler => Object.hasOwn(placements, juggler))
    .map(juggler => {
      const { position, yaw, stop } = placements[juggler]
      return [juggler, {
        position: position.map(value => round(value, 3)),
        yawDegrees: toDegrees(yaw),
        ...(document.moving && stop ? { stop: true } : {}),
      }]
    }))
  if (!document.moving) return JSON.stringify(encode(document.poses[0].jugglers))
  return JSON.stringify({
    period: document.period,
    ...(document.path === 'smooth' ? { path: 'smooth' } : {}),
    poses: document.poses.map(pose => ({ beat: pose.beat, jugglers: encode(pose.jugglers) })),
  })
}

export function snap(value, step) {
  return Math.round(value / step) * step
}

// Yaw that faces the middle of the target positions, or null if already there.
export function yawToward(from, targets) {
  if (!targets.length) return null
  const x = targets.reduce((sum, target) => sum + target[0], 0) / targets.length - from[0]
  const z = targets.reduce((sum, target) => sum + target[2], 0) / targets.length - from[2]
  return Math.hypot(x, z) < 1e-6 ? null : Math.atan2(x, z)
}

export function formation(name, jugglers, spacing = 3.5) {
  if (name === 'circle') return createDefaultJugglerPositions(jugglers, spacing)
  const row = (labels, z, yaw, gap) => labels.map((juggler, index) => [juggler, {
    position: [(index - (labels.length - 1) / 2) * gap, 0, z],
    yaw,
  }])
  if (name === 'line') return Object.fromEntries(row(jugglers, 0, 0, spacing / 2))
  if (name === 'facing-lines') {
    const half = Math.ceil(jugglers.length / 2)
    return Object.fromEntries([
      ...row(jugglers.slice(0, half), -spacing / 2, 0, spacing / 2),
      ...row(jugglers.slice(half), spacing / 2, Math.PI, spacing / 2),
    ])
  }
  if (name === 'feed') {
    const [feeder, ...feedees] = jugglers
    const feederPosition = [0, 0, spacing / 2]
    return Object.fromEntries([
      [feeder, { position: feederPosition, yaw: Math.PI }],
      ...row(feedees, -spacing / 2, 0, spacing / 2).map(([juggler, placement]) =>
        [juggler, { ...placement, yaw: yawToward(placement.position, [feederPosition]) }]),
    ])
  }
  throw new Error(`Unknown formation "${name}"`)
}

// One period of a juggler's route, split into short pieces for drawing.
export function samplePath(movement, juggler, beatDuration, stepsPerBeat = 16) {
  const steps = Math.max(1, Math.ceil(movement.period * stepsPerBeat))
  const step = movement.period / steps
  const cycle = movement.roleCycles?.[juggler]
  const lastKey = movement.poses.findLast(pose => Object.hasOwn(pose.jugglers, juggler)).beat
  let from = jugglerPoseAtBeat(movement, juggler, 0).position
  return Array.from({ length: steps }, (_, index) => {
    const to = jugglerPoseAtBeat(movement, juggler, (index + 1) * step).position
    const speed = Math.hypot(...to.map((value, i) => value - from[i])) / (step * beatDuration)
    const piece = {
      from,
      to,
      fast: speed > MAX_SPEED,
      roleChange: cycle?.length > 1 && index * step >= lastKey - SAME_BEAT,
    }
    from = to
    return piece
  })
}

export function viewerParams(params, positions) {
  const result = new URLSearchParams(params)
  for (const name of EDITOR_ONLY_PARAMS) result.delete(name)
  result.set('juggler_positions', positions)
  return result
}
