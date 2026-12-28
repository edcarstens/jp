function polynomialValue(coefficients, x) {
  return ((coefficients[0] * x + coefficients[1]) * x + coefficients[2]) * x + coefficients[3]
}

function bounceTime(startHeight, endHeight, duration, gravity, restitution, direction) {
  const zeroVelocityTime = Math.sqrt(2 * startHeight / gravity)
  const minimum = direction === 'up' ? zeroVelocityTime : 0
  const maximum = direction === 'up' ? duration : Math.min(duration, zeroVelocityTime)
  if (minimum >= maximum) {
    throw new Error(`No ${direction === 'up' ? 'upward' : 'downward'} single-bounce trajectory reaches the catch at the requested time`)
  }
  // Multiplying the vertical endpoint equation by impact time yields this cubic.
  const coefficients = [
    -0.5 * gravity * (1 + restitution),
    gravity * duration * (1 + restitution / 2),
    -(restitution * startHeight + 0.5 * gravity * duration ** 2 + endHeight),
    restitution * startHeight * duration,
  ]
  if (!coefficients.every(Number.isFinite)) {
    throw new Error('Bounce trajectory exceeds the supported numeric range')
  }
  const [a, b, c] = coefficients
  const discriminant = (2 * b) ** 2 - 12 * a * c
  const boundaries = [minimum, maximum]
  if (discriminant >= 0) {
    for (const root of [(-(2 * b) - Math.sqrt(discriminant)) / (6 * a),
      (-(2 * b) + Math.sqrt(discriminant)) / (6 * a)]) {
      if (root > minimum && root < maximum) boundaries.push(root)
    }
  }
  boundaries.sort((left, right) => left - right)
  const tolerance = 1e-10 * Math.max(1, ...coefficients.map(Math.abs))
  const roots = []
  for (let index = 0; index < boundaries.length; index++) {
    const point = boundaries[index]
    const value = polynomialValue(coefficients, point)
    if (point > 0 && Math.abs(value) <= tolerance) roots.push(point)
    if (index === 0) continue
    let left = boundaries[index - 1]
    let right = point
    let leftValue = polynomialValue(coefficients, left)
    if (leftValue * value >= 0) continue
    for (let iteration = 0; iteration < 80; iteration++) {
      const middle = (left + right) / 2
      const middleValue = polynomialValue(coefficients, middle)
      if (leftValue * middleValue <= 0) right = middle
      else {
        left = middle
        leftValue = middleValue
      }
    }
    roots.push((left + right) / 2)
  }
  const valid = roots.filter(root => root > 0 && root < duration &&
    (direction !== 'up' || root > zeroVelocityTime))
  if (!valid.length) {
    throw new Error(`No ${direction === 'up' ? 'upward' : 'downward'} single-bounce trajectory reaches the catch at the requested time`)
  }
  return direction === 'up' ? Math.min(...valid) : Math.max(...valid)
}

export function solveBounce({ from, to, duration, radius, gravity, restitution, friction, spin, direction = 'down' }) {
  if (direction !== 'up' && direction !== 'down') {
    throw new Error('Bounce direction must be "up" or "down"')
  }
  if (![...from, ...to, ...spin, duration, radius, gravity, restitution, friction].every(Number.isFinite) ||
      duration <= 0 || radius <= 0 || gravity <= 0 ||
      restitution <= 0 || restitution > 1 || friction < 0 ||
      from[1] <= radius || to[1] <= radius) {
    throw new Error('Bounce needs positions above the floor, positive duration and gravity, restitution in (0, 1], and non-negative friction')
  }
  const time = bounceTime(from[1] - radius, to[1] - radius, duration, gravity, restitution, direction)
  const remaining = duration - time
  const initialY = (radius - from[1] + 0.5 * gravity * time ** 2) / time
  const impactY = initialY - gravity * time
  const reboundY = -restitution * impactY
  const endY = radius + reboundY * remaining - 0.5 * gravity * remaining ** 2
  if (![time, initialY, reboundY, endY].every(Number.isFinite) ||
      (direction === 'up' ? initialY <= 0 : initialY > 1e-8) ||
      Math.abs(endY - to[1]) > 1e-7 * Math.max(1, Math.abs(to[1]))) {
    throw new Error(`No ${direction === 'up' ? 'upward' : 'downward'} single-bounce trajectory reaches the catch at the requested time`)
  }
  const velocityAtContact = [
    (to[0] - from[0]) / duration + radius * spin[2],
    (to[2] - from[2]) / duration - radius * spin[0],
  ]
  const contactSpeed = Math.hypot(...velocityAtContact)
  if (!Number.isFinite(contactSpeed)) {
    throw new Error('Bounce trajectory exceeds the supported numeric range')
  }
  // The launch velocity also changes with the impulse to preserve the catch position.
  const change = Math.min(contactSpeed / (3.5 - remaining / duration), friction * (1 + restitution) * -impactY)
  const deltaX = contactSpeed ? -change * velocityAtContact[0] / contactSpeed : 0
  const deltaZ = contactSpeed ? -change * velocityAtContact[1] / contactSpeed : 0
  const vx = (to[0] - from[0] - deltaX * remaining) / duration
  const vz = (to[2] - from[2] - deltaZ * remaining) / duration
  if (![vx, vz, deltaX, deltaZ].every(Number.isFinite)) {
    throw new Error('Bounce trajectory exceeds the supported numeric range')
  }
  const reboundSpin = { x: spin[0] - 2.5 * deltaZ / radius, y: spin[1], z: spin[2] + 2.5 * deltaX / radius }
  if (!Object.values(reboundSpin).every(Number.isFinite)) {
    throw new Error('Bounce trajectory exceeds the supported numeric range')
  }
  return {
    time,
    position: [from[0] + vx * time, radius, from[2] + vz * time],
    velocity: { x: vx, y: initialY, z: vz },
    reboundVelocity: { x: vx + deltaX, y: reboundY, z: vz + deltaZ },
    reboundSpin,
  }
}
