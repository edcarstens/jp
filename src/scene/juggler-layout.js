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

export function resolveJugglerPositions(input, jugglers, spacing = DEFAULT_SPACING) {
  if (input === null) return createDefaultJugglerPositions(jugglers, spacing)

  let positions
  try {
    positions = JSON.parse(input)
  } catch (error) {
    throw new Error(`Invalid juggler_positions JSON: ${error.message}`)
  }
  if (!positions || typeof positions !== 'object' || Array.isArray(positions)) {
    throw new Error('juggler_positions must be a JSON object keyed by juggler label')
  }

  const expected = new Set(jugglers)
  const actual = Object.keys(positions)
  const missing = jugglers.filter(juggler => !Object.hasOwn(positions, juggler))
  const unexpected = actual.filter(juggler => !expected.has(juggler))
  if (missing.length || unexpected.length) {
    const details = [
      missing.length ? `missing ${missing.join(', ')}` : '',
      unexpected.length ? `unknown ${unexpected.join(', ')}` : '',
    ].filter(Boolean).join('; ')
    throw new Error(`juggler_positions must define exactly the pattern's jugglers (${details})`)
  }

  return Object.fromEntries(jugglers.map(juggler => {
    const entry = positions[juggler]
    const hasPosition = Array.isArray(entry?.position) &&
      entry.position.length === 3 &&
      entry.position.every(Number.isFinite)
    const hasFacing = Array.isArray(entry?.facing) &&
      entry.facing.length === 3 &&
      entry.facing.every(Number.isFinite)
    const hasYaw = Number.isFinite(entry?.yawDegrees)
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
    }]
  }))
}
