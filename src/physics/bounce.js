function polynomialValue(coefficients, x) {
  return ((coefficients[0] * x + coefficients[1]) * x + coefficients[2]) * x + coefficients[3]
}

function bounceTime(startHeight, endHeight, duration, gravity, restitution, direction, catchDirection) {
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
  let valid = roots.filter(root => root > 0 && root < duration &&
    (direction !== 'up' || root > zeroVelocityTime))
  if (catchDirection !== undefined) {
    valid = valid.filter(root => {
      const impactVelocity = -startHeight / root - 0.5 * gravity * root
      const reboundVelocity = -restitution * impactVelocity
      const catchVelocity = reboundVelocity - gravity * (duration - root)
      const velocityTolerance = 1e-9 * Math.max(1, reboundVelocity, gravity * duration)
      return catchDirection === 'up'
        ? catchVelocity >= -velocityTolerance
        : catchVelocity <= velocityTolerance
    })
  }
  if (!valid.length) {
    const catchRequirement = catchDirection === undefined ? '' : ` moving ${catchDirection}`
    throw new Error(`No ${direction === 'up' ? 'upward' : 'downward'} single-bounce trajectory reaches the catch${catchRequirement} at the requested time`)
  }
  return direction === 'up' ? Math.min(...valid) : Math.max(...valid)
}

function polynomialRoots(coefficients, minimum, maximum) {
  while (coefficients.length > 1 && coefficients[0] === 0) coefficients = coefficients.slice(1)
  if (coefficients.length === 1) return []
  if (coefficients.length === 2) {
    const root = -coefficients[1] / coefficients[0]
    return root > minimum && root < maximum ? [root] : []
  }
  const derivative = coefficients.slice(0, -1).map((coefficient, index) =>
    coefficient * (coefficients.length - index - 1))
  const boundaries = [minimum, ...polynomialRoots(derivative, minimum, maximum), maximum]
  const evaluate = x => coefficients.reduce((value, coefficient) => value * x + coefficient, 0)
  const tolerance = 1e-12 * Math.max(1, coefficients.reduce((sum, value) => sum + Math.abs(value), 0))
  const roots = []
  for (let index = 0; index < boundaries.length; index++) {
    const point = boundaries[index]
    const value = evaluate(point)
    if (Math.abs(value) <= tolerance) roots.push(point)
    if (index === 0) continue
    let left = boundaries[index - 1]
    let right = point
    let leftValue = evaluate(left)
    if ((leftValue >= 0) === (value >= 0)) continue
    for (let iteration = 0; iteration < 80; iteration++) {
      const middle = (left + right) / 2
      const middleValue = evaluate(middle)
      if ((leftValue >= 0) !== (middleValue >= 0)) right = middle
      else {
        left = middle
        leftValue = middleValue
      }
    }
    roots.push((left + right) / 2)
  }
  return roots.sort((a, b) => a - b).filter((root, index, sorted) =>
    index === 0 || root - sorted[index - 1] > 1e-12)
}

function solveDoubleBounce({ from, to, duration, radius, gravity, restitution, friction, spin, direction, catchDirection }) {
  const startHeight = from[1] - radius
  const endHeight = to[1] - radius
  const scale = gravity * duration ** 2
  const start = startHeight / scale
  const end = endHeight / scale
  // x = first impact time / duration; remaining*x and impact speed*x are quadratics.
  const remaining = [-2 * restitution * start, 1, -(1 + restitution)]
  const impact = [start, 0, 0.5]
  const coefficients = Array(5).fill(0)
  // The endpoint equation, multiplied by x^2, is e^2*impact*remaining - remaining^2/2 - end*x^2 = 0.
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      coefficients[i + j] += restitution ** 2 * impact[i] * remaining[j] -
        0.5 * remaining[i] * remaining[j]
    }
  }
  coefficients[2] -= end
  if (![scale, start, end, ...coefficients].every(Number.isFinite) || scale <= 0) {
    throw new Error('Bounce trajectory exceeds the supported numeric range')
  }
  const candidates = polynomialRoots(coefficients.reverse(), 0, 1).map(x => {
    const time = x * duration
    const initialY = -startHeight / time + 0.5 * gravity * time
    const firstImpactSpeed = startHeight / time + 0.5 * gravity * time
    const secondTime = time + 2 * restitution * firstImpactSpeed / gravity
    const finalTime = duration - secondTime
    const reboundY = restitution ** 2 * firstImpactSpeed
    const endY = radius + reboundY * finalTime - 0.5 * gravity * finalTime ** 2
    const catchVelocity = reboundY - gravity * finalTime
    const tolerance = 1e-9 * Math.max(1, reboundY, gravity * duration)
    return { time, initialY, firstImpactSpeed, secondTime, finalTime, reboundY, endY, catchVelocity, tolerance }
  }).filter(candidate =>
    candidate.time > 0 && candidate.secondTime > candidate.time && candidate.finalTime > 0 &&
    (direction === 'up' ? candidate.initialY > 0 : candidate.initialY <= 1e-8) &&
    Math.abs(candidate.endY - to[1]) <= 1e-7 * Math.max(1, Math.abs(to[1])) &&
    (catchDirection === undefined || (catchDirection === 'up'
      ? candidate.catchVelocity >= -candidate.tolerance
      : candidate.catchVelocity <= candidate.tolerance)))
  if (!candidates.length) {
    const catchRequirement = catchDirection === undefined ? '' : ` moving ${catchDirection}`
    throw new Error(`No ${direction === 'up' ? 'upward' : 'downward'} two-bounce trajectory reaches the catch${catchRequirement} at the requested time`)
  }
  const vertical = direction === 'up' ? candidates[0] : candidates[candidates.length - 1]
  const relative = [
    (to[0] - from[0]) / duration + radius * spin[2],
    (to[2] - from[2]) / duration - radius * spin[0],
  ]
  const speed = Math.hypot(...relative)
  if (!Number.isFinite(speed)) throw new Error('Bounce trajectory exceeds the supported numeric range')

  const remainingTimes = [duration - vertical.time, vertical.finalTime]
  const limits = [
    friction * (1 + restitution) * vertical.firstImpactSpeed,
    friction * (1 + restitution) * restitution * vertical.firstImpactSpeed,
  ]
  const impulses = contactSpeed => {
    const first = Math.min(contactSpeed / 3.5, limits[0])
    const second = Math.min(Math.max(0, contactSpeed - 3.5 * first) / 3.5, limits[1])
    return [first, second]
  }
  let low = speed
  let high = speed / (1 - remainingTimes[0] / (3.5 * duration))
  // Both impacts oppose the same contact-slip direction; solve for the launch slip.
  for (let iteration = 0; iteration < 80; iteration++) {
    const middle = (low + high) / 2
    const [first, second] = impulses(middle)
    if (middle < speed + (first * remainingTimes[0] + second * remainingTimes[1]) / duration) low = middle
    else high = middle
  }
  const changes = impulses((low + high) / 2).map(amount =>
    speed ? [-amount * relative[0] / speed, -amount * relative[1] / speed] : [0, 0])
  const vx = (to[0] - from[0] - changes[0][0] * remainingTimes[0] - changes[1][0] * remainingTimes[1]) / duration
  const vz = (to[2] - from[2] - changes[0][1] * remainingTimes[0] - changes[1][1] * remainingTimes[1]) / duration
  const firstSpin = { x: spin[0] - 2.5 * changes[0][1] / radius, y: spin[1], z: spin[2] + 2.5 * changes[0][0] / radius }
  const secondSpin = { x: firstSpin.x - 2.5 * changes[1][1] / radius, y: spin[1], z: firstSpin.z + 2.5 * changes[1][0] / radius }
  const firstPosition = [from[0] + vx * vertical.time, radius, from[2] + vz * vertical.time]
  const interval = vertical.secondTime - vertical.time
  const impacts = [
    {
      time: vertical.time,
      position: firstPosition,
      reboundVelocity: { x: vx + changes[0][0], y: restitution * vertical.firstImpactSpeed, z: vz + changes[0][1] },
      reboundSpin: firstSpin,
    },
    {
      time: vertical.secondTime,
      position: [firstPosition[0] + (vx + changes[0][0]) * interval, radius, firstPosition[2] + (vz + changes[0][1]) * interval],
      reboundVelocity: { x: vx + changes[0][0] + changes[1][0], y: vertical.reboundY, z: vz + changes[0][1] + changes[1][1] },
      reboundSpin: secondSpin,
    },
  ]
  if (![vx, vz, ...impacts.flatMap(item => [...item.position, ...Object.values(item.reboundVelocity), ...Object.values(item.reboundSpin)])].every(Number.isFinite)) {
    throw new Error('Bounce trajectory exceeds the supported numeric range')
  }
  return { velocity: { x: vx, y: vertical.initialY, z: vz }, impacts }
}

export function solveBounce({ from, to, duration, radius, gravity, restitution, friction, spin, direction = 'down', catchDirection, bounces = 1 }) {
  if (direction !== 'up' && direction !== 'down') {
    throw new Error('Bounce direction must be "up" or "down"')
  }
  if (catchDirection !== undefined && catchDirection !== 'up' && catchDirection !== 'down') {
    throw new Error('Bounce catchDirection must be "up" or "down"')
  }
  if (bounces !== 1 && bounces !== 2) {
    throw new Error('Bounce count must be 1 or 2')
  }
  if (![...from, ...to, ...spin, duration, radius, gravity, restitution, friction].every(Number.isFinite) ||
      duration <= 0 || radius <= 0 || gravity <= 0 ||
      restitution <= 0 || restitution > 1 || friction < 0 ||
      from[1] <= radius || to[1] <= radius) {
    throw new Error('Bounce needs positions above the floor, positive duration and gravity, restitution in (0, 1], and non-negative friction')
  }
  if (bounces === 2) {
    return solveDoubleBounce({ from, to, duration, radius, gravity, restitution, friction, spin, direction, catchDirection })
  }
  const time = bounceTime(from[1] - radius, to[1] - radius, duration, gravity, restitution, direction, catchDirection)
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
