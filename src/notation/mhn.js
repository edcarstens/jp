function isInteger(value) {
  return Number.isSafeInteger(value)
}

function greatestCommonDivisor(left, right) {
  while (right !== 0) [left, right] = [right, left % right]
  return left
}

function parsePatternValue(input) {
  if (typeof input !== 'string') return input

  const text = input.trim()
  if (!text) throw new Error('Enter a non-empty MHN pattern')
  if (!text.startsWith('[')) {
    throw new Error('Enter MHN rows, such as [[A, A3]]')
  }

  try {
    const quotedLabels = text.replace(/\b[A-Za-z][A-Za-z0-9]*\b/g, label => JSON.stringify(label))
    return JSON.parse(quotedLabels)
  } catch (error) {
    throw new Error(`Invalid MHN rows: ${error.message}`)
  }
}

function parseLabel(label, description) {
  if (typeof label !== 'string' || !/^[A-Za-z][A-Za-z0-9]*$/.test(label)) {
    throw new Error(`${description} must start with a letter and contain only letters and digits`)
  }

  const suffix = label.at(-1).toUpperCase()
  const hasFixedHand = suffix === 'R' || suffix === 'L'
  const juggler = hasFixedHand ? label.slice(0, -1) : label
  if (!juggler) throw new Error(`${description} must identify a juggler`)

  return {
    juggler,
    hand: hasFixedHand ? suffix : null,
  }
}

function matchingGroup(juggler, groups) {
  return groups
    .filter(group => juggler === group || juggler.startsWith(group))
    .sort((left, right) => right.length - left.length)[0]
}

function permutationOrder(permutation, groups) {
  const mapping = roleMapping(permutation, groups)
  let order = 1
  for (const start of groups) {
    let role = start
    let cycleLength = 0
    do {
      role = mapping[role]
      cycleLength++
    } while (role !== start && cycleLength <= groups.length)
    order = leastCommonMultiple(order, cycleLength)
  }
  return order
}

function normalizeRolePermutation(permutation, groups) {
  if (permutation === undefined || permutation === null) return null
  if (!Array.isArray(permutation) || permutation.length === 0) {
    throw new Error('role_permutations must be a non-empty JSON array')
  }
  if (permutation.length !== groups.length) {
    throw new Error('role_permutations must contain every juggler exactly once')
  }
  if (permutation.some(label => typeof label !== 'string')) {
    throw new Error('role_permutations must contain juggler labels')
  }
  const unique = new Set(permutation)
  if (unique.size !== permutation.length || permutation.some(label => !groups.includes(label))) {
    throw new Error('role_permutations must contain every juggler exactly once')
  }
  return permutation
}

function roleMapping(permutation, groups) {
  if (!permutation) return Object.fromEntries(groups.map(group => [group, group]))
  return Object.fromEntries(groups.map((group, index) => [group, permutation[index]]))
}

export function remapJuggler(juggler, permutation, groups, repetition = 0) {
  if (!permutation || repetition === 0) return juggler
  const group = matchingGroup(juggler, groups)
  if (!group) return juggler
  let role = group
  const mapping = roleMapping(permutation, groups)
  for (let step = 0; step < repetition; step++) {
    role = mapping[role]
  }
  return juggler === group ? role : `${role}${juggler.slice(group.length)}`
}

function parseThrow(value, targetIdentities, groups, sourceLabel) {
  if (value === 0 || value === '0') return null
  const bareHeight = typeof value === 'number' && isInteger(value) && value > 0
    ? value
    : typeof value === 'string' && /^\d+$/.test(value)
      ? Number(value)
      : null
  if (bareHeight !== null && isInteger(bareHeight) && bareHeight > 0) {
    const destination = parseLabel(sourceLabel, 'A MHN row label')
    const group = matchingGroup(destination.juggler, groups)
    if (!group) {
      throw new Error(`Throw destination "${sourceLabel}" has no matching MHN row`)
    }
    return {
      target: sourceLabel,
      targetJuggler: group,
      targetActor: destination.juggler === group ? null : destination.juggler,
      targetHand: destination.hand,
      height: bareHeight,
    }
  }
  if (typeof value !== 'string') {
    throw new Error('Each throw must be a destination label followed by its height, or 0')
  }

  const candidates = []
  for (const identity of targetIdentities) {
    for (const label of [identity, `${identity}R`, `${identity}L`]) {
      if (!value.startsWith(label)) continue
      const heightText = value.slice(label.length)
      if (!/^\d+$/.test(heightText)) continue
      const height = Number(heightText)
      if (!isInteger(height) || height <= 0) continue

      const destination = parseLabel(label, 'A throw destination')
      const group = matchingGroup(destination.juggler, groups)
      if (!group) continue
      candidates.push({
        target: label,
        targetJuggler: group,
        targetActor: destination.juggler === group ? null : destination.juggler,
        targetHand: destination.hand,
        height,
      })
    }
  }

  const longestGroupLength = Math.max(
    0,
    ...candidates.map(candidate => candidate.targetJuggler.length),
  )
  const uniqueCandidates = [
    ...new Map(candidates.map(candidate => [
      `${candidate.targetJuggler}:${candidate.targetActor}:${candidate.targetHand}:${candidate.height}`,
      candidate,
    ])).values(),
  ].filter(candidate => candidate.targetJuggler.length === longestGroupLength)
  if (uniqueCandidates.length === 0) {
    for (const group of groups) {
      for (const label of [group, `${group}R`, `${group}L`]) {
        if (!value.startsWith(label)) continue
        const heightText = value.slice(label.length)
        if (/^0+$/.test(heightText)) {
          throw new Error('Invalid throw height 0; use 0 for an empty beat instead')
        }
      }
    }

    const unknownLabel = value.match(/^([A-Za-z][A-Za-z]*)(\d+)$/)
    if (unknownLabel && !matchingGroup(unknownLabel[1], groups)) {
      throw new Error(`Throw destination "${unknownLabel[1]}" has no matching MHN row`)
    }
    throw new Error(`Invalid throw "${value}"; use a destination label and height, such as A3`)
  }
  if (uniqueCandidates.length > 1) {
    throw new Error(`Throw "${value}" is ambiguous between destination labels; use distinct labels`)
  }
  return uniqueCandidates[0]
}

function normalizeHandSequence(input) {
  if (input && typeof input === 'object' && input.type === 'rows') return input
  return parseHandSequence(input)
}

function leastCommonMultiple(left, right) {
  return left * right / greatestCommonDivisor(left, right)
}

function handSequenceEntry(sequenceRow, beat) {
  return sequenceRow.entries[beat % sequenceRow.entries.length]
}

function positiveCycleDistance(phase, origin, cycleLength) {
  const distance = (phase - origin + cycleLength) % cycleLength
  return distance === 0 ? cycleLength : distance
}

function hasInterveningEvent(candidate, plannedThrows, cycleLength) {
  for (const other of plannedThrows) {
    if (other.sourceKey === candidate.sourceKey) {
      const throwDistance = positiveCycleDistance(
        other.beat,
        candidate.beat,
        cycleLength,
      )
      if (throwDistance < candidate.entry.height) return true
    }

    if (other.targetKey === candidate.sourceKey) {
      const catchPhase = (other.beat + other.entry.height) % cycleLength
      const catchDistance = positiveCycleDistance(
        catchPhase,
        candidate.beat,
        cycleLength,
      )
      if (catchDistance < candidate.entry.height) return true
    }
  }
  return false
}

export function parseRolePermutations(input) {
  if (input === undefined || input === null) return null
  const text = String(input).trim()
  if (!text) throw new Error('role_permutations must contain juggler labels')

  let labels
  if (text.startsWith('[') && text.endsWith(']')) {
    const inner = text.slice(1, -1).trim()
    if (!inner) return []
    labels = inner.split(',').map(token => {
      const label = token.trim()
      if (
        (label.startsWith('"') && label.endsWith('"')) ||
        (label.startsWith("'") && label.endsWith("'"))
      ) {
        return label.slice(1, -1)
      }
      return label
    })
  } else {
    labels = text.split(',').map(token => token.trim())
  }

  if (labels.some(label => !/^[A-Za-z][A-Za-z0-9]*$/.test(label))) {
    throw new Error('role_permutations must contain bare or quoted juggler labels')
  }
  return labels
}

export function normalizePattern(input, handSequence, options = {}) {
  const sourceRows = parsePatternValue(input)
  if (!Array.isArray(sourceRows) || sourceRows.length === 0) {
    throw new Error('An MHN pattern must contain at least one row')
  }
  if (typeof options !== 'object' || options === null || typeof options.throwHolds !== 'undefined' &&
      typeof options.throwHolds !== 'boolean') {
    throw new Error('throwHolds must be a boolean')
  }

  const throwHolds = options.throwHolds ?? false
  const labels = new Set()
  const parsedRows = sourceRows.map(sourceRow => {
    if (!Array.isArray(sourceRow) || sourceRow.length < 2) {
      throw new Error('Each MHN row must contain a row label and at least one beat')
    }
    const [label, ...sourceThrows] = sourceRow
    if (labels.has(label)) throw new Error(`Duplicate MHN row label "${label}"`)
    labels.add(label)
    const source = parseLabel(label, 'An MHN row label')
    return {
      label,
      juggler: source.juggler,
      hand: source.hand,
      sourceThrows,
    }
  })

  const groups = [...new Set(parsedRows.map(row => row.juggler))]
  const rolePermutation = normalizeRolePermutation(
    options.rolePermutation,
    groups,
  )
  if (handSequence === undefined) {
    handSequence = {
      type: 'rows',
      rows: parsedRows.map(row => ({
        label: row.label,
        juggler: row.juggler,
        hand: row.hand,
        entries: [
          { juggler: null, hand: 'R' },
          { juggler: null, hand: 'L' },
        ],
      })),
    }
  } else {
    handSequence = normalizeHandSequence(handSequence)
  }
  const targetIdentities = groups
  const rows = parsedRows.map(row => ({
    label: row.label,
    juggler: row.juggler,
    hand: row.hand,
    throws: row.sourceThrows.map(value =>
      parseThrow(value, targetIdentities, groups, row.label)),
  }))

  const period = rows[0].throws.length
  if (rows.some(row => row.throws.length !== period)) {
    throw new Error('All MHN rows must contain the same number of beats')
  }
  if (period === 0) throw new Error('An MHN pattern must contain at least one beat')
  if (handSequence.type !== 'rows') {
    throw new Error('The hand sequence must contain a bracketed list of rows')
  }

  function sequenceMatchesRow(sequenceRow, row) {
    if (sequenceRow.label === row.label) return true
    if (sequenceRow.hand && sequenceRow.hand !== row.hand) return false
    if (sequenceRow.juggler === row.juggler && row.hand === null) return true
    return false
  }

  for (const row of rows) {
    const matches = handSequence.rows.filter(sequenceRow =>
      sequenceMatchesRow(sequenceRow, row))
    if (matches.length === 0) {
      throw new Error(`MHN row "${row.label}" has no matching hand sequence row`)
    }
    if (matches.length > 1) {
      throw new Error(`Hand sequence row label "${row.label}" is ambiguous`)
    }
  }

  const sequenceRowsByMHNRow = new Map(
    rows.map(row => [
      row.label,
      handSequence.rows.find(sequenceRow => sequenceMatchesRow(sequenceRow, row)),
    ]),
  )
  for (const sequenceRow of handSequence.rows) {
    for (const entry of sequenceRow.entries) {
      if (entry.juggler) {
        if (!matchingGroup(entry.juggler, groups)) {
          throw new Error(`Hand sequence juggler "${entry.juggler}" has no matching MHN row`)
        }
      }
    }
  }
  let cycleLength = period
  for (const sequenceRow of sequenceRowsByMHNRow.values()) {
    if (!sequenceRow.entries.length) {
      throw new Error(`Hand sequence row "${sequenceRow.label}" must contain at least one hand`)
    }
    cycleLength = leastCommonMultiple(cycleLength, sequenceRow.entries.length)
  }
  if (rolePermutation) {
    cycleLength = leastCommonMultiple(
      cycleLength,
      period * permutationOrder(rolePermutation, groups),
    )
  }

  const jugglers = [...new Set(
    handSequence.rows.flatMap(sequenceRow => sequenceRow.entries.map(entry =>
      entry.juggler ?? sequenceRow.juggler)),
  )].filter(Boolean)
  const sourceSlots = new Set()
  const plannedThrows = []
  let totalHeight = 0

  for (const row of rows) {
    for (const entry of row.throws) {
      if (entry) entry.holdPhases = Array(cycleLength).fill(false)
    }

    for (let beat = 0; beat < cycleLength; beat++) {
      const entry = row.throws[beat % period]
      if (!entry) continue

      const sequenceRow = sequenceRowsByMHNRow.get(row.label)
      const sequenceSource = handSequenceEntry(sequenceRow, beat)
      const repetition = Math.floor(beat / period)
      let sourceJuggler
      let sourceHand
      if (sequenceSource.juggler) {
        const remappedSequenceSource = remapJuggler(
          sequenceSource.juggler,
          rolePermutation,
          groups,
          repetition,
        )
        const sourceGroup = matchingGroup(remappedSequenceSource, groups)
        if (sourceGroup !== remapJuggler(row.juggler, rolePermutation, groups, repetition)) {
          throw new Error(
            `MHN row "${row.label}" throws on beat ${beat + 1}, but the hand sequence selects ${sequenceSource.juggler}${sequenceSource.hand}`,
          )
        }
        if (row.hand && row.hand !== sequenceSource.hand) {
          throw new Error(
            `MHN row "${row.label}" conflicts with hand sequence hand ${sequenceSource.hand} on beat ${beat + 1}`,
          )
        }
        sourceJuggler = remappedSequenceSource
        sourceHand = sequenceSource.hand
      } else {
        sourceJuggler = remapJuggler(row.juggler, rolePermutation, groups, repetition)
        sourceHand = row.hand ?? sequenceSource.hand
      }

      const sourceKey = `${sourceJuggler}:${sourceHand}`
      const sourceSlotKey = `${sourceKey}:${beat}`
      if (sourceSlots.has(sourceSlotKey)) {
        throw new Error(`Multiple MHN rows throw from ${sourceJuggler}${sourceHand} on beat ${beat + 1}`)
      }
      sourceSlots.add(sourceSlotKey)
      if (beat < period) totalHeight += entry.height

      const landingBeat = beat + entry.height
      let targetJuggler
      let targetHand
      if (entry.targetActor) {
        targetJuggler = remapJuggler(
          entry.targetActor,
          rolePermutation,
          groups,
          repetition,
        )
        targetHand = entry.targetHand
        if (!targetHand) {
          throw new Error(`Throw to "${entry.target}" must identify a hand`)
        }
      } else if (entry.targetHand) {
        targetJuggler = remapJuggler(
          entry.targetJuggler,
          rolePermutation,
          groups,
          repetition,
        )
        targetHand = entry.targetHand
      } else {
        targetJuggler = remapJuggler(
          entry.targetJuggler,
          rolePermutation,
          groups,
          repetition,
        )
        const targetRows = rows.filter(targetRow =>
          targetRow.juggler === entry.targetJuggler)
        const targetRowMatches = targetRows.map(targetRow =>
          sequenceRowsByMHNRow.get(targetRow.label))
        const targetSequenceRow = targetRowMatches.find(Boolean)
        if (!targetSequenceRow) {
          throw new Error(`Throw destination "${entry.target}" has no matching hand sequence row`)
        }
        const sequenceTarget = handSequenceEntry(targetSequenceRow, landingBeat)
        if (sequenceTarget.juggler) {
          const remappedSequenceTarget = remapJuggler(
            sequenceTarget.juggler,
            rolePermutation,
            groups,
            repetition,
          )
          const targetGroup = matchingGroup(remappedSequenceTarget, groups)
          if (targetGroup !== targetJuggler) {
            throw new Error(
              `Throw to "${entry.target}" from beat ${beat + 1} does not match hand sequence destination ${sequenceTarget.juggler}${sequenceTarget.hand}`,
            )
          }
          targetJuggler = remappedSequenceTarget
        }
        targetHand = sequenceTarget.hand
      }

      plannedThrows.push({
        row,
        entry,
        beat,
        sourceJuggler,
        sourceHand,
        sourceKey,
        targetJuggler,
        targetHand,
        targetKey: `${targetJuggler}:${targetHand}`,
      })
    }
  }

  if (!throwHolds) {
    for (const plannedThrow of plannedThrows) {
      const isSelfReturn =
        plannedThrow.sourceKey === plannedThrow.targetKey
      if (
        isSelfReturn &&
        !hasInterveningEvent(plannedThrow, plannedThrows, cycleLength)
      ) {
        plannedThrow.entry.holdPhases[plannedThrow.beat] = true
      }
    }
  }

  const landingSlots = new Set()
  for (const plannedThrow of plannedThrows) {
    if (plannedThrow.entry.holdPhases[plannedThrow.beat]) continue
    const landingBeat = (plannedThrow.beat + plannedThrow.entry.height) % cycleLength
    const landingKey = `${plannedThrow.targetKey}:${landingBeat}`
    if (landingSlots.has(landingKey)) {
      throw new Error(
        `Invalid MHN pattern: multiple throws land on ${plannedThrow.targetJuggler}${plannedThrow.targetHand} on beat ${landingBeat + 1} of the repeating hand cycle`,
      )
    }
    landingSlots.add(landingKey)
  }

  if (totalHeight % period !== 0) {
    throw new Error('Invalid MHN pattern: the average throw height must be a whole number')
  }

  return {
    rows,
    jugglers,
    period,
    ballCount: totalHeight / period,
    rolePermutation,
    handSequence,
  }
}

export function parseHandSequence(input) {
  let sourceRows
  if (Array.isArray(input)) {
    sourceRows = input
  } else {
    const text = String(input).trim()
    if (!text) throw new Error('Enter a non-empty hand sequence')
    if (!text.startsWith('[')) {
      throw new Error('Enter hand sequence rows, such as [[A, R, L]]')
    }
    try {
      const quotedLabels = text.replace(/\b[A-Za-z][A-Za-z0-9]*\b/g, label =>
        JSON.stringify(label))
      sourceRows = JSON.parse(quotedLabels)
    } catch (error) {
      throw new Error(`Invalid hand sequence rows: ${error.message}`)
    }
  }

  if (!Array.isArray(sourceRows) || sourceRows.length === 0) {
    throw new Error('A hand sequence must contain at least one row')
  }

  const labels = new Set()
  const rows = sourceRows.map(sourceRow => {
    if (!Array.isArray(sourceRow) || sourceRow.length < 2) {
      throw new Error('Each hand sequence row must contain a row label and at least one hand')
    }
    const [label, ...tokens] = sourceRow
    if (labels.has(label)) {
      throw new Error(`Duplicate hand sequence row label "${label}"`)
    }
    labels.add(label)
    const source = parseLabel(label, 'A hand sequence row label')

    const entries = tokens.map(token => {
      if (typeof token !== 'string') {
        throw new Error('Hand sequence entries must identify R or L')
      }
      if (/^[RL]$/.test(token)) {
        return { juggler: null, hand: token }
      }
      const match = token.match(/^([A-Za-z][A-Za-z0-9]*)([RL])$/i)
      if (!match) {
        throw new Error(`Invalid hand sequence entry "${token}"; use R, L, or an actor hand such as A0R`)
      }
      return {
        juggler: match[1],
        hand: match[2].toUpperCase(),
      }
    })
    return {
      label,
      juggler: source.juggler,
      hand: source.hand,
      entries,
    }
  })

  return { type: 'rows', rows }
}
