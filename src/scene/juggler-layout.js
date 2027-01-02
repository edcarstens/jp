import { remapJuggler } from '../notation/mhn.js'

const DEFAULT_SPACING = 3.5
const DEGREES_TO_RADIANS = Math.PI / 180

export function createDefaultJugglerPositions(jugglers, spacing = DEFAULT_SPACING) {
  if (!Array.isArray(jugglers) || jugglers.length === 0) {
    throw new Error('At least one juggler is required to create a formation')
  }
  if (!Number.isFinite(spacing) || spacing <= 0) {
    throw new Error('Juggler spacing must be a positive finite number')
  }

  if (jugglers.length === 1) {
    return {
      [jugglers[0]]: { position: [0, 0, 0], yaw: 0 },
    }
  }

  const orderedJugglers = [...jugglers].sort((left, right) =>
    left.localeCompare(right, undefined, { numeric: true }),
  )
  const radius = spacing / (2 * Math.sin(Math.PI / orderedJugglers.length))
  return Object.fromEntries(orderedJugglers.map((juggler, index) => {
    const angle = (2 * Math.PI * index) / jugglers.length
    const x = radius * Math.cos(angle)
    const z = radius * Math.sin(angle)
    return [juggler, {
      position: [x, 0, z],
      yaw: Math.atan2(-x, -z),
    }]
  }))
}

function parsePositionsInput(input) {
  try {
    return JSON.parse(input)
  } catch (error) {
    throw new Error(`Invalid juggler_positions JSON: ${error.message}`)
  }
}

function normalizePositions(positions, jugglers, allowMissing = false) {
  if (!positions || typeof positions !== 'object' || Array.isArray(positions)) {
    throw new Error('juggler_positions must be a JSON object keyed by juggler label')
  }

  const expected = new Set(jugglers)
  const actual = Object.keys(positions)
  const missing = allowMissing
    ? []
    : jugglers.filter(juggler => !Object.hasOwn(positions, juggler))
  const unexpected = actual.filter(juggler => !expected.has(juggler))
  if (missing.length || unexpected.length) {
    const details = [
      missing.length ? `missing ${missing.join(', ')}` : '',
      unexpected.length ? `unknown ${unexpected.join(', ')}` : '',
    ].filter(Boolean).join('; ')
    throw new Error(`juggler_positions must define exactly the pattern's jugglers (${details})`)
  }

  return Object.fromEntries(jugglers.filter(juggler => Object.hasOwn(positions, juggler)).map(juggler => {
    const entry = positions[juggler]
    const hasPosition = Array.isArray(entry?.position) &&
      entry.position.length === 3 &&
      entry.position.every(Number.isFinite)
    const hasFacing = Array.isArray(entry?.facing) &&
      entry.facing.length === 3 &&
      entry.facing.every(Number.isFinite)
    const hasYaw = Number.isFinite(entry?.yawDegrees)
    if (entry?.stop !== undefined && typeof entry.stop !== 'boolean') {
      throw new Error(`juggler_positions stop for ${juggler} must be true or false`)
    }
    if (
      !entry ||
      typeof entry !== 'object' ||
      Array.isArray(entry) ||
      !hasPosition ||
      (!hasFacing && !hasYaw) ||
      (hasFacing && hasYaw)
    ) {
      throw new Error(
        `juggler_positions for ${juggler} must include position [x, y, z] and exactly one of facing [x, y, z] or finite yawDegrees`,
      )
    }

    let yaw
    if (hasFacing) {
      const [x, , z] = entry.facing
      const horizontalLength = Math.hypot(x, z)
      if (horizontalLength === 0) {
        throw new Error(
          `juggler_positions facing for ${juggler} must include a horizontal direction`,
        )
      }
      yaw = Math.atan2(x, z)
    } else {
      yaw = (entry.yawDegrees % 360) * DEGREES_TO_RADIANS
    }

    return [juggler, {
      position: [...entry.position],
      yaw,
      ...(entry.stop ? { stop: true } : {}),
    }]
  }))
}

export function resolveJugglerPositions(input, jugglers, spacing = DEFAULT_SPACING) {
  if (input === null) return createDefaultJugglerPositions(jugglers, spacing)
  return normalizePositions(parsePositionsInput(input), jugglers)
}

export function resolveJugglerLayout(input, jugglers, spacing = DEFAULT_SPACING) {
  if (input === null) {
    return { positions: createDefaultJugglerPositions(jugglers, spacing), movement: null }
  }

  const value = parsePositionsInput(input)
  const isMovement = value && typeof value === 'object' && !Array.isArray(value) && (
    Array.isArray(value.poses) ||
    (Object.hasOwn(value, 'period') && typeof value.period !== 'object')
  )
  if (!isMovement) {
    return { positions: normalizePositions(value, jugglers), movement: null }
  }
  if (!Number.isFinite(value.period) || value.period <= 0) {
    throw new Error('juggler_positions movement period must be a positive finite number of beats')
  }
  if (!Array.isArray(value.poses) || value.poses.length === 0) {
    throw new Error('juggler_positions movement must contain at least one pose')
  }
  if (value.path !== undefined && value.path !== 'linear' && value.path !== 'smooth') {
    throw new Error('juggler_positions movement path must be "linear" or "smooth"')
  }

  let previousBeat = -1
  const poses = value.poses.map((pose, index) => {
    if (
      !pose ||
      typeof pose !== 'object' ||
      !Number.isFinite(pose.beat) ||
      pose.beat < 0 ||
      pose.beat >= value.period ||
      pose.beat <= previousBeat ||
      (index === 0 && pose.beat !== 0)
    ) {
      throw new Error('juggler_positions pose beats must start at 0 and increase strictly within the movement period')
    }
    previousBeat = pose.beat
    return { beat: pose.beat, jugglers: normalizePositions(pose.jugglers, jugglers, index > 0) }
  })

  const movement = { period: value.period, poses }
  if (value.path === 'smooth') movement.path = 'smooth'
  return { positions: poses[0].jugglers, movement }
}

export function applyRolePermutationToMovement(movement, pattern) {
  if (!movement || !pattern.rolePermutation) return movement
  if (movement.period !== pattern.period) {
    throw new Error('Movement and MHN periods must match when using role_permutations')
  }

  const groups = [...new Set(pattern.rows.map(row => row.juggler))]
  const jugglers = new Set(pattern.jugglers)
  const previousRole = new Map()
  for (const role of pattern.jugglers) {
    const occupant = remapJuggler(role, pattern.rolePermutation, groups, 1)
    if (!jugglers.has(occupant) || previousRole.has(occupant)) {
      throw new Error("role_permutations must map the moving pattern's jugglers to each other")
    }
    previousRole.set(occupant, role)
  }

  const roleCycles = Object.fromEntries(pattern.jugglers.map(juggler => {
    const cycle = []
    let role = juggler
    do {
      cycle.push(role)
      role = previousRole.get(role)
    } while (role !== juggler)
    return [juggler, cycle]
  }))
  return { ...movement, roleCycles }
}

function positiveModulo(value, divisor) {
  return ((value % divisor) + divisor) % divisor
}

function samePosition(left, right) {
  return left.position.every((coordinate, i) => coordinate === right.position[i])
}

// Velocity in units per beat at a smooth-path keyframe. It is zero beside a
// stationary segment so that pauses never overshoot.
function keyframeVelocity(previous, key, next) {
  if (key.stop || samePosition(previous, key) || samePosition(key, next)) return [0, 0, 0]
  return next.position.map((coordinate, i) =>
    (coordinate - previous.position[i]) / (next.beat - previous.beat))
}

export function jugglerPoseAtBeat(movement, juggler, beat) {
  const { period, poses } = movement
  const phase = positiveModulo(beat, period)
  const cycle = movement.roleCycles?.[juggler] ?? [juggler]
  const repetition = Math.floor(beat / period)
  const roleKeys = cycleIndex => {
    const role = cycle[positiveModulo(cycleIndex, cycle.length)]
    return poses
      .filter(pose => Object.hasOwn(pose.jugglers, role))
      .map(pose => ({ ...pose.jugglers[role], beat: pose.beat }))
  }
  // Keyframe by index relative to this repetition, continuing into the
  // previous and next roles when the index falls outside the current one.
  const keyAt = index => {
    let cycleIndex = repetition
    let offset = 0
    let keys = roleKeys(cycleIndex)
    while (index < 0) {
      keys = roleKeys(--cycleIndex)
      index += keys.length
      offset -= period
    }
    while (index >= keys.length) {
      index -= keys.length
      keys = roleKeys(++cycleIndex)
      offset += period
    }
    return { ...keys[index], beat: keys[index].beat + offset }
  }

  const index = roleKeys(repetition).findLastIndex(key => key.beat <= phase)
  const start = keyAt(index)
  const end = keyAt(index + 1)
  const duration = end.beat - start.beat
  const amount = (phase - start.beat) / duration
  const yawDelta = Math.atan2(Math.sin(end.yaw - start.yaw), Math.cos(end.yaw - start.yaw))

  let position
  if (movement.path === 'smooth') {
    const startVelocity = keyframeVelocity(keyAt(index - 1), start, end)
    const endVelocity = keyframeVelocity(start, end, keyAt(index + 2))
    const squared = amount * amount
    const cubed = squared * amount
    position = start.position.map((coordinate, i) =>
      (2 * cubed - 3 * squared + 1) * coordinate +
      (cubed - 2 * squared + amount) * duration * startVelocity[i] +
      (-2 * cubed + 3 * squared) * end.position[i] +
      (cubed - squared) * duration * endVelocity[i])
  } else {
    position = start.position.map((coordinate, i) =>
      coordinate + (end.position[i] - coordinate) * amount)
  }

  return { position, yaw: start.yaw + yawDelta * amount }
}

export function findRoleBoundarySpeedWarnings(movement, beatDuration, maxSpeed = 2.5) {
  if (
      !movement?.roleCycles ||
      !Number.isFinite(beatDuration) ||
      beatDuration <= 0 ||
      !Number.isFinite(maxSpeed) ||
      maxSpeed < 0
  ) {
      return []
  }

  const sampleDelta = 1e-3
  const warnings = []
  for (const juggler of Object.keys(movement.roleCycles)) {
      for (let boundary = movement.period; boundary <= movement.period * 2; boundary += movement.period) {
        const boundaryPose = jugglerPoseAtBeat(movement, juggler, boundary)
        const after = jugglerPoseAtBeat(movement, juggler, boundary + sampleDelta)
        const distance = Math.hypot(
          after.position[0] - boundaryPose.position[0],
          after.position[1] - boundaryPose.position[1],
          after.position[2] - boundaryPose.position[2],
        )
        const speed = distance / (sampleDelta * beatDuration)
        if (speed > maxSpeed) {
          warnings.push({
            juggler,
            beat: boundary,
            speed,
          })
        }
      }
  }
  return warnings
}
