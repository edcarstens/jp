function isInteger(value) {
  return Number.isSafeInteger(value)
}

function isPair(value) {
  return Array.isArray(value) &&
    value.length === 2 &&
    isInteger(value[0]) &&
    isInteger(value[1])
}

function parseColumn(column) {
  if (isInteger(column)) return column
  if (!Array.isArray(column)) {
    throw new Error('Each MHN+ column must be an integer or a list of throw pairs')
  }
  if (column.length === 0) return 0
  if (column.length !== 1) {
    throw new Error('Multiplexing is not supported; each column may contain at most one throw')
  }
  const pair = column[0]
  if (!isPair(pair)) throw new Error('MHN+ throw elements must be [row, delta] integer pairs')
  if (pair[0] !== 0) throw new Error('Only row 0 is supported in this viewer')
  return pair[1]
}

function parsePatternValue(input) {
  if (typeof input === 'string') {
    const text = input.trim()
    if (!text) throw new Error('Enter a non-empty MHN+ pattern')
    if (text.startsWith('[')) {
      try {
        return JSON.parse(text)
      } catch (error) {
        throw new Error(`Invalid MHN+ JSON: ${error.message}`)
      }
    }
    if (/^\d+$/.test(text)) return [...text].map(Number)
    if (/^\d+(?:\s*,\s*\d+)*$/.test(text)) {
      return text.split(',').map(token => Number(token.trim()))
    }
    throw new Error('Use siteswap digits, comma-separated throw values, or an MHN+ JSON array')
  }
  return input
}

function normalizeColumns(input) {
  if (!Array.isArray(input) || input.length === 0) {
    throw new Error('A pattern must contain at least one beat')
  }

  if (input.every(isInteger)) return [...input]

  if (input.length !== 1 || !Array.isArray(input[0])) {
    throw new Error('Only a single MHN+ row is supported')
  }

  const row = input[0]
  if (row.length === 0) throw new Error('A pattern must contain at least one beat')
  if (row.every(isInteger)) return [...row]

  if (row.every(isPair)) {
    return row.map(pair => {
      if (pair[0] !== 0) throw new Error('Only row 0 is supported in this viewer')
      return pair[1]
    })
  }

  return row.map(parseColumn)
}

export function normalizePattern(input) {
  const throws = normalizeColumns(parsePatternValue(input))
  for (const height of throws) {
    if (!isInteger(height) || height < 0) {
      throw new Error('Throw heights must be non-negative integers')
    }
  }

  const period = throws.length
  const landingSlots = new Set()
  for (let beat = 0; beat < period; beat++) {
    const landingBeat = (beat + throws[beat]) % period
    if (landingSlots.has(landingBeat)) {
      throw new Error(`Invalid siteswap: multiple throws land on beat ${landingBeat + 1} of the period`)
    }
    landingSlots.add(landingBeat)
  }

  const total = throws.reduce((sum, height) => sum + height, 0)
  if (total % period !== 0) {
    throw new Error('Invalid siteswap: the average throw height must be a whole number')
  }

  return { throws, period, ballCount: total / period }
}

export function parseHandSequence(input) {
  let hands
  if (Array.isArray(input)) hands = input
  else {
    const text = String(input).trim().replace(/^\[|\]$/g, '')
    hands = text.includes(',')
      ? text.split(',').map(hand => hand.trim())
      : [...text]
  }

  if (
    hands.length !== 2 ||
    !hands.every(hand => hand === 'R' || hand === 'L') ||
    hands[0] === hands[1]
  ) {
    throw new Error('Enter an alternating two-hand sequence, such as R,L or L,R')
  }
  return [...hands]
}
