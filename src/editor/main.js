import './editor.css'
import { POSITIONS_MESSAGE } from './bridge.js'
import {
  ANGLE_STEP,
  BEAT_STEP,
  POSITION_STEP,
  buildMovement,
  createDocument,
  formation,
  keyframeAt,
  loadPositions,
  lockedPeriod,
  parseJugglerLabels,
  placementAt,
  readRequest,
  removePlacement,
  samplePath,
  serialize,
  setMoving,
  setPeriod,
  setPlacement,
  snap,
  toDegrees,
  viewerParams,
  yawToward,
} from './model.js'

const element = id => document.getElementById(id)
const svg = element('floor')
const params = new URLSearchParams(location.search)
const beatDuration = Number(params.get('beat_duration')) > 0 ? Number(params.get('beat_duration')) : 0.5
const returnOrigin = params.get('return_origin')

let request = readRequest(params)
let model
let movement
let selected
let beat = 0
let playing = false
let lastFrame = 0
let drag = null
const undoStack = []
const redoStack = []
const messages = request.error ? [request.error] : []

try {
  model = createDocument(request, params.get('juggler_positions'))
  if (model.notice) messages.push(model.notice)
} catch (error) {
  messages.push(`${error.message}. Starting from the default formation.`)
  model = createDocument(request)
}
selected = model.jugglers[0]

function showMessage(text = '') {
  element('message').textContent = text
}

function node(name, attributes = {}, parent) {
  const result = document.createElementNS('http://www.w3.org/2000/svg', name)
  for (const [key, value] of Object.entries(attributes)) result.setAttribute(key, value)
  parent?.append(result)
  return result
}

function color(juggler) {
  const hue = (model.jugglers.indexOf(juggler) + 0.5) / model.jugglers.length * 360
  return `hsl(${hue} 68% 60%)`
}

function placement(juggler) {
  return placementAt(model, movement, juggler, beat)
}

// Beat inside the first period, where every juggler is in their own role.
function editBeat() {
  if (!model.moving) return 0
  return Number((((beat % model.period) + model.period) % model.period).toFixed(4))
}

function stopPlaying() {
  if (!playing) return
  playing = false
  const rounded = snap(editBeat(), BEAT_STEP)
  beat = rounded < model.period ? rounded : 0
}

function remember() {
  undoStack.push(model)
  redoStack.length = 0
}

function commit(next) {
  if (next === model) return
  remember()
  update(next)
}

function update(next) {
  model = next
  movement = buildMovement(model, request)
  if (!model.jugglers.includes(selected)) selected = model.jugglers[0]
  if (!model.moving) beat = 0
  else if (!playing && beat >= model.period) beat = 0
  render()
}

function travel(from, to) {
  if (!from.length) return
  stopPlaying()
  to.push(model)
  const next = from.pop()
  if (next.jugglers !== model.jugglers) request = { ...request, jugglers: next.jugglers }
  update(next)
  fit()
}

// Change some jugglers at the current beat, creating their poses if needed.
function edit(changes) {
  stopPlaying()
  beat = editBeat()
  let next = model
  for (const [juggler, change] of Object.entries(changes)) {
    const current = placement(juggler)
    const stop = keyframeAt(model, juggler, beat)?.stop
    next = setPlacement(next, beat, juggler, {
      position: current.position,
      yaw: current.yaw,
      ...(stop ? { stop } : {}),
      ...change,
    })
  }
  return next
}

function fit() {
  const points = model.poses.flatMap(pose => Object.values(pose.jugglers).map(entry => entry.position))
  const xs = points.map(point => point[0])
  const zs = points.map(point => point[2])
  const width = Math.max(7, Math.max(...xs) - Math.min(...xs) + 3.5)
  const height = Math.max(7, Math.max(...zs) - Math.min(...zs) + 3.5)
  const centerX = (Math.max(...xs) + Math.min(...xs)) / 2
  const centerZ = (Math.max(...zs) + Math.min(...zs)) / 2
  svg.setAttribute('viewBox', `${centerX - width / 2} ${centerZ - height / 2} ${width} ${height}`)
}

function drawGrid() {
  const grid = element('grid')
  for (let i = -30; i <= 30; i++) {
    const attributes = { class: i === 0 ? 'grid-axis' : 'grid-line' }
    node('line', { x1: i, y1: -30, x2: i, y2: 30, ...attributes }, grid)
    node('line', { x1: -30, y1: i, x2: 30, y2: i, ...attributes }, grid)
  }
}

function drawPaths() {
  const layer = element('paths')
  layer.replaceChildren()
  if (!movement) return
  let fast = false
  for (const juggler of model.jugglers) {
    // Consecutive pieces with the same style share one path so dashes are continuous.
    let run = null
    for (const piece of samplePath(movement, juggler, beatDuration)) {
      fast ||= piece.fast
      const style = `path${piece.roleChange ? ' role-change' : ''}${piece.fast ? ' fast' : ''}`
      if (run?.style !== style) {
        run = { style, d: `M${piece.from[0]} ${piece.from[2]}`, path: node('path', { class: style, stroke: color(juggler) }, layer) }
      }
      run.d += `L${piece.to[0]} ${piece.to[2]}`
      run.path.setAttribute('d', run.d)
    }
    for (const pose of model.poses) {
      const entry = pose.jugglers[juggler]
      if (!entry) continue
      const key = node('circle', {
        class: 'key',
        cx: entry.position[0],
        cy: entry.position[2],
        r: juggler === selected ? 0.14 : 0.09,
        fill: color(juggler),
        'data-juggler': juggler,
        'data-beat': pose.beat,
      }, layer)
      node('title', {}, key).textContent = `${juggler} at beat ${pose.beat}`
    }
  }
  if (fast) messages.push(`Red segments are faster than 2.5 units per second at ${beatDuration} s per beat.`)
}

// Drawn facing +z (down the screen), so the juggler's left hand is at +x.
function drawJugglers() {
  const layer = element('jugglers')
  layer.replaceChildren()
  for (const juggler of model.jugglers) {
    const { position: [x, , z], yaw } = placement(juggler)
    const group = node('g', {
      class: `juggler${juggler === selected ? ' selected' : ''}`,
      transform: `translate(${x} ${z})`,
      'data-juggler': juggler,
    }, layer)
    const body = node('g', { transform: `rotate(${-yaw * 180 / Math.PI})` }, group)
    node('circle', { class: 'hit', r: 0.7 }, body)
    for (const side of [1, -1]) {
      node('path', { class: 'arm', d: `M0 0L${side * 0.38} 0.05L${side * 0.34} 0.55`, stroke: color(juggler) }, body)
    }
    node('path', { class: 'nose', d: 'M-0.09 0.2L0 0.38L0.09 0.2Z' }, body)
    node('circle', { class: 'head', r: 0.24, fill: color(juggler) }, body)
    const radians = [Math.sin(yaw), Math.cos(yaw)]
    for (const [label, side] of [['L', 1], ['R', -1]]) {
      node('text', {
        class: 'hand',
        x: radians[1] * side * 0.34 + radians[0] * 0.75,
        y: -radians[0] * side * 0.34 + radians[1] * 0.75,
      }, group).textContent = label
    }
    node('text', {}, group).textContent = juggler
    if (juggler === selected) {
      node('line', { class: 'rotate-line', x1: radians[0] * 0.7, y1: radians[1] * 0.7, x2: radians[0] * 1.1, y2: radians[1] * 1.1 }, group)
      node('circle', { class: 'rotate-handle', cx: radians[0] * 1.15, cy: radians[1] * 1.15, r: 0.17, 'data-rotate': juggler }, group)
    }
  }
}

function setValue(id, value) {
  const input = element(id)
  if (input !== document.activeElement) input.value = value
}

function renderPanel() {
  const current = placement(selected)
  element('selected-name').textContent = `Juggler ${selected}`
  element('selected').style.borderColor = color(selected)
  setValue('x', Number(current.position[0].toFixed(3)))
  setValue('y', Number(current.position[1].toFixed(3)))
  setValue('z', Number(current.position[2].toFixed(3)))
  setValue('angle', toDegrees(current.yaw))

  const others = model.jugglers.filter(juggler => juggler !== selected)
  element('face').replaceChildren(
    new Option('Choose...', ''),
    ...(others.length > 1 ? [new Option('Center of the others', '*')] : []),
    ...others.map(juggler => new Option(juggler, juggler)),
  )
  const keyframe = keyframeAt(model, selected, editBeat())
  element('stop-field').hidden = !model.moving
  element('stop').checked = Boolean(keyframe?.stop)
  element('remove-pose').hidden = !model.moving
  element('remove-pose').disabled = playing || editBeat() === 0 || !keyframe

  element('moving').checked = model.moving
  element('movement-fields').hidden = !model.moving
  element('timeline').hidden = !model.moving
  element('path').value = model.path
  setValue('period', model.period)
  element('period').disabled = lockedPeriod(request) !== null

  element('undo').disabled = !undoStack.length
  element('redo').disabled = !redoStack.length
  setValue('juggler-names', model.jugglers.join(', '))
  element('juggler-names').readOnly = Boolean(request.pattern)

  const output = serialize(model)
  setValue('json', output)
  element('viewer-link').href = viewerURL(output)
}

function renderTimeline() {
  if (!model.moving) return
  const slider = element('beat-slider')
  slider.max = Math.max(0, model.period - BEAT_STEP)
  const wrapped = beat % model.period
  slider.value = wrapped
  setValue('beat', Number(wrapped.toFixed(2)))
  element('play').textContent = playing ? 'Pause' : 'Play'
  element('pose-list').replaceChildren(...model.poses.map(pose => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = `${pose.beat}: ${Object.keys(pose.jugglers).join(' ')}`
    button.className = Math.abs(pose.beat - wrapped) < 1e-6 ? 'current' : ''
    button.onclick = () => seek(pose.beat)
    return button
  }))
}

function render() {
  showMessage()
  const count = messages.length
  drawPaths()
  drawJugglers()
  renderPanel()
  renderTimeline()
  showMessage(messages.join(' '))
  messages.length = Math.min(messages.length, count)
}

function seek(next) {
  playing = false
  beat = next
  render()
}

function viewerURL(output) {
  const url = new URL('./', location.href)
  url.search = viewerParams(params, output)
  return url.href
}

function floorPoint(event) {
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse())
  return [point.x, point.y]
}

svg.addEventListener('pointerdown', event => {
  if (event.button !== 0) return
  const target = event.target.closest('[data-rotate], [data-juggler]')
  if (!target) return
  event.preventDefault()
  svg.focus()
  if (target.dataset.beat !== undefined) {
    selected = target.dataset.juggler
    seek(Number(target.dataset.beat))
    return
  }
  stopPlaying()
  beat = editBeat()
  const rotate = target.dataset.rotate !== undefined
  selected = target.dataset.rotate ?? target.dataset.juggler
  const [x, , z] = placement(selected).position
  const [pointerX, pointerZ] = floorPoint(event)
  drag = { rotate, start: model, offset: [x - pointerX, z - pointerZ], moved: false, client: [event.clientX, event.clientY] }
  svg.setPointerCapture(event.pointerId)
  render()
})

svg.addEventListener('pointermove', event => {
  if (!drag) return
  // Ignore jitter so that clicking to select does not create a pose.
  if (!drag.moved && Math.hypot(event.clientX - drag.client[0], event.clientY - drag.client[1]) < 3) return
  drag.moved = true
  const [pointerX, pointerZ] = floorPoint(event)
  const current = placement(selected)
  const [x, y, z] = current.position
  if (drag.rotate) {
    const yaw = Math.atan2(pointerX - x, pointerZ - z)
    update(edit({ [selected]: { yaw: event.shiftKey ? yaw : snap(yaw, ANGLE_STEP) } }))
    return
  }
  let next = [pointerX + drag.offset[0], pointerZ + drag.offset[1]]
  if (!event.shiftKey) next = next.map(value => snap(value, POSITION_STEP))
  update(edit({ [selected]: { position: [next[0], y, next[1]] } }))
})

function endDrag() {
  if (!drag) return
  const { start, moved } = drag
  drag = null
  if (moved) {
    undoStack.push(start)
    redoStack.length = 0
    render()
  }
}
svg.addEventListener('pointerup', endDrag)
svg.addEventListener('pointercancel', endDrag)

svg.addEventListener('wheel', event => {
  event.preventDefault()
  const [pointerX, pointerZ] = floorPoint(event)
  const [x, z, width, height] = svg.getAttribute('viewBox').split(' ').map(Number)
  const scale = Math.min(Math.max(Math.exp(event.deltaY * 0.001), 4 / width), 60 / width)
  svg.setAttribute('viewBox', [
    pointerX + (x - pointerX) * scale,
    pointerZ + (z - pointerZ) * scale,
    width * scale,
    height * scale,
  ].join(' '))
}, { passive: false })

document.addEventListener('keydown', event => {
  if (event.target.closest('input, select, textarea, button')) return
  const key = event.key.toLowerCase()
  if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
    event.preventDefault()
    if (key === 'y' || event.shiftKey) travel(redoStack, undoStack)
    else travel(undoStack, redoStack)
    return
  }
  const moves = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }
  const turns = { '[': 1, ']': -1 }
  if (!moves[key] && !turns[key]) return
  event.preventDefault()
  stopPlaying()
  beat = editBeat()
  const { position: [x, y, z], yaw } = placement(selected)
  commit(edit({
    [selected]: moves[key]
      ? { position: [x + moves[key][0] * POSITION_STEP, y, z + moves[key][1] * POSITION_STEP] }
      : { yaw: yaw + turns[key] * ANGLE_STEP },
  }))
})

// Wraps a control handler so that invalid input is reported instead of thrown.
function on(id, event, handler) {
  element(id).addEventListener(event, () => {
    try {
      handler(element(id))
    } catch (error) {
      render()
      showMessage(error.message)
    }
  })
}

function numberFrom(input) {
  const value = input.valueAsNumber
  if (!Number.isFinite(value)) throw new Error('Enter a number')
  return value
}

for (const [id, axis] of [['x', 0], ['y', 1], ['z', 2]]) {
  on(id, 'change', input => {
    const value = numberFrom(input)
    stopPlaying()
    beat = editBeat()
    const position = [...placement(selected).position]
    position[axis] = value
    commit(edit({ [selected]: { position } }))
  })
}
on('angle', 'change', input => commit(edit({ [selected]: { yaw: numberFrom(input) * Math.PI / 180 } })))
on('face', 'change', input => {
  const target = input.value
  input.blur()
  stopPlaying()
  beat = editBeat()
  const targets = model.jugglers
    .filter(juggler => juggler !== selected && (target === '*' || juggler === target))
    .map(juggler => placement(juggler).position)
  const yaw = yawToward(placement(selected).position, targets)
  if (yaw !== null) commit(edit({ [selected]: { yaw } }))
})
on('face-center', 'click', () => {
  stopPlaying()
  beat = editBeat()
  const positions = model.jugglers.map(juggler => placement(juggler).position)
  const changes = {}
  model.jugglers.forEach((juggler, index) => {
    const yaw = yawToward(positions[index], positions)
    if (yaw !== null) changes[juggler] = { yaw }
  })
  commit(edit(changes))
})
on('formation', 'change', input => {
  const name = input.value
  input.value = ''
  if (!name) return
  stopPlaying()
  beat = editBeat()
  const changes = Object.fromEntries(Object.entries(formation(name, model.jugglers))
    .map(([juggler, { position: [x, , z], yaw }]) =>
      [juggler, { position: [x, placement(juggler).position[1], z], yaw }]))
  commit(edit(changes))
  fit()
})
on('stop', 'change', input => commit(edit({ [selected]: { stop: input.checked } })))
on('remove-pose', 'click', () => commit(removePlacement(model, editBeat(), selected)))
on('moving', 'change', input => {
  playing = false
  beat = 0
  commit(setMoving(model, input.checked))
})
on('period', 'change', input => {
  const next = setPeriod(model, numberFrom(input))
  const dropped = model.poses.length - next.poses.length
  commit(next)
  if (dropped) showMessage(`Removed ${dropped} pose(s) beyond the new period. Undo restores them.`)
})
on('path', 'change', input => commit({ ...model, path: input.value }))
on('juggler-names', 'change', input => {
  if (request.pattern) return
  request = { ...request, jugglers: parseJugglerLabels(input.value) }
  const defaults = createDocument(request)
  const poses = model.poses.map((pose, index) => ({
    ...pose,
    jugglers: Object.fromEntries(request.jugglers.flatMap(juggler => {
      const entry = pose.jugglers[juggler] ?? (index ? null : defaults.poses[0].jugglers[juggler])
      return entry ? [[juggler, entry]] : []
    })),
  })).filter(pose => Object.keys(pose.jugglers).length)
  commit({ ...model, jugglers: request.jugglers, poses })
  fit()
})
on('undo', 'click', () => travel(undoStack, redoStack))
on('redo', 'click', () => travel(redoStack, undoStack))
on('fit', 'click', fit)
on('beat-slider', 'input', input => seek(Number(input.value)))
on('beat', 'change', input => {
  const value = numberFrom(input)
  input.blur()
  seek(((value % model.period) + model.period) % model.period)
})
on('play', 'click', () => {
  if (playing) {
    stopPlaying()
    render()
    return
  }
  playing = true
  lastFrame = performance.now()
  requestAnimationFrame(animate)
})

function animate(now) {
  if (!playing) return
  beat += Math.max(0, now - lastFrame) / 1000 / beatDuration
  lastFrame = now
  drawJugglers()
  renderPanel()
  renderTimeline()
  requestAnimationFrame(animate)
}

async function copy(text, what) {
  try {
    await navigator.clipboard.writeText(text)
    showMessage(`Copied the ${what}.`)
  } catch {
    element('json').select()
    showMessage('Copying was blocked; select the JSON and copy it.')
  }
}
on('copy-json', 'click', () => copy(serialize(model), 'JSON'))
on('copy-link', 'click', () => copy(viewerURL(serialize(model)), 'viewer link'))
function reveal(text) {
  showMessage(text)
  element('message').scrollIntoView({ block: 'nearest' })
}

function load(text, source) {
  stopPlaying()
  const loaded = loadPositions(request, text)
  request = loaded.request
  commit(loaded.document)
  setValue('json', serialize(model))
  fit()
  reveal([`Loaded positions from ${source}.`, loaded.document.notice].filter(Boolean).join(' '))
}

on('load', 'click', () => {
  try {
    load(element('json').value, 'the box')
  } catch (error) {
    reveal(`Could not load the box: ${error.message}`)
  }
})
on('open-file', 'click', () => element('file').click())
element('file').addEventListener('change', async () => {
  const input = element('file')
  const [file] = input.files
  if (!file) return
  try {
    load(await file.text(), file.name)
  } catch (error) {
    reveal(`Could not load ${file.name}: ${error.message}`)
  }
  input.value = '' // so that the same file can be opened again after editing it
})
if (returnOrigin && window.opener) {
  element('apply').hidden = false
  on('apply', 'click', () => {
    window.opener.postMessage(
      { type: POSITIONS_MESSAGE, juggler_positions: serialize(model) },
      returnOrigin,
    )
    showMessage('Sent. You can keep editing or close this tab.')
  })
}

drawGrid()
movement = buildMovement(model, request)
fit()
render()
