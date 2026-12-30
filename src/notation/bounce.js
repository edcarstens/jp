export function parseBounceMatrix(text, rows, period) {
  if (!text.trim()) return null

  let matrix
  try {
    matrix = JSON.parse(text)
  } catch (error) {
    throw new Error(`Invalid bounce matrix JSON: ${error.message}`)
  }
  if (!Array.isArray(matrix) || matrix.length !== rows.length) {
    throw new Error('The bounce matrix must have one row for each MHN row')
  }
  return matrix.map((row, rowIndex) => {
    if (!Array.isArray(row) || row.length !== period) {
      throw new Error(`Bounce matrix row ${rowIndex + 1} must have ${period} entries`)
    }
    return row.map((entry, beat) => {
      if (entry === 0) return null
      const location = `Bounce matrix row ${rowIndex + 1}, beat ${beat + 1}`
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
          Object.keys(entry).some(key => !['bounces', 'direction', 'catchDirection', 'spin'].includes(key))) {
        throw new Error(`${location} must be 0 or a bounce object`)
      }
      if (![1, 2].includes(entry.bounces) || (entry.direction !== undefined &&
          entry.direction !== 'down' && entry.direction !== 'up')) {
        throw new Error(`${location} supports one or two bounces with direction "up" or "down"`)
      }
      if (entry.catchDirection !== undefined &&
          entry.catchDirection !== 'down' && entry.catchDirection !== 'up') {
        throw new Error(`${location} catchDirection must be "up" or "down"`)
      }
      if (!rows[rowIndex].throws[beat]) {
        throw new Error(`${location} cannot specify a bounce on an empty beat`)
      }
      const spin = entry.spin === undefined ? [0, 0, 0] : entry.spin
      if (!Array.isArray(spin) || spin.length !== 3 || !spin.every(Number.isFinite)) {
        throw new Error(`${location} spin must be three finite angular velocities`)
      }
      return {
        bounces: entry.bounces,
        direction: entry.direction ?? 'down',
        ...(entry.catchDirection === undefined ? {} : { catchDirection: entry.catchDirection }),
        spin: [...spin],
      }
    })
  })
}
