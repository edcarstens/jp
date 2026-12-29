export function parseClubRotations(text) {
  if (!text.trim()) return null

  let rotations
  try {
    rotations = JSON.parse(text)
  } catch (error) {
    throw new Error(`Invalid club rotations JSON: ${error.message}`)
  }
  if (!rotations || typeof rotations !== 'object' || Array.isArray(rotations)) {
    throw new Error('Club rotations must be a JSON object keyed by throw height')
  }
  for (const [height, count] of Object.entries(rotations)) {
    if (!/^[1-9]\d*$/.test(height) || !Number.isSafeInteger(Number(height))) {
      throw new Error(`Club rotation height "${height}" must be a positive integer`)
    }
    if (!Number.isFinite(count) || count < 0) {
      throw new Error(`Club rotations for height ${height} must be a non-negative finite number`)
    }
  }
  return rotations
}
