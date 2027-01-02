import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildMovement,
  createDocument,
  formation,
  loadPositions,
  placementAt,
  readRequest,
  removePlacement,
  samplePath,
  serialize,
  setMoving,
  setPlacement,
  viewerParams,
  yawToward,
} from '../src/editor/model.js'
import { resolveJugglerLayout } from '../src/scene/juggler-layout.js'

const request = query => readRequest(new URLSearchParams(query))

test('takes jugglers from the pattern, explicit names, or existing positions', () => {
  assert.deepEqual(request('mhn=[[A,B3],[B,A3]]').jugglers, ['A', 'B'])
  assert.deepEqual(request('jugglers=X, Y,Z').jugglers, ['X', 'Y', 'Z'])
  assert.deepEqual(request({ juggler_positions: '{"Q":{}}' }).jugglers, ['Q'])
  const broken = request('mhn=[[A,3,4],[B,3,3]]&jugglers=A,B')
  assert.match(broken.error, /^Pattern:/)
  assert.deepEqual(broken.jugglers, ['A', 'B'])
})

test('loaded positions name the jugglers only when no pattern does', () => {
  const text = '{"X":{"position":[1,0,0],"yawDegrees":0},"Y":{"position":[-1,0,0],"yawDegrees":0},"Z":{"position":[0,0,1],"yawDegrees":0}}'
  const loaded = loadPositions(request('jugglers=A,B'), text)
  assert.deepEqual(loaded.request.jugglers, ['X', 'Y', 'Z'])
  assert.deepEqual(loaded.document.jugglers, ['X', 'Y', 'Z'])
  assert.throws(() => loadPositions(request('mhn=[[A,B3],[B,A3]]'), text))
  assert.throws(() => loadPositions(request('jugglers=A,B'), ' '), /no positions/)
})

test('round-trips edits through the viewer format', () => {
  const pattern = request('jugglers=A,B')
  let document = setMoving(createDocument(pattern), true)
  document = { ...document, path: 'smooth' }
  document = setPlacement(document, 2, 'A', { position: [1.00049, 0, -2], yaw: Math.PI / 2, stop: true })

  const output = serialize(document)
  assert.deepEqual(JSON.parse(output).poses[1], {
    beat: 2,
    jugglers: { A: { position: [1, 0, -2], yawDegrees: 90, stop: true } },
  })
  assert.equal(resolveJugglerLayout(output, pattern.jugglers).movement.path, 'smooth')
  assert.equal(serialize(createDocument(pattern, output)), output)
  assert.equal(serialize(removePlacement(document, 2, 'A')), serialize({ ...document, poses: [document.poses[0]] }))
  assert.equal(removePlacement(document, 0, 'A').poses[0].jugglers.A, document.poses[0].jugglers.A)
  assert.ok(Object.hasOwn(JSON.parse(serialize(setMoving(document, false))), 'A'))
})

test('locks the period to the pattern when roles change and marks the transition', () => {
  const pattern = request('mhn=[[A,3,3],[B,3,3]]&role_permutations=B,A')
  const document = createDocument(pattern, JSON.stringify({
    period: 8,
    poses: [
      { beat: 0, jugglers: { A: { position: [0, 0, 0], yawDegrees: 0 }, B: { position: [9, 0, 0], yawDegrees: 0 } } },
      { beat: 1, jugglers: { A: { position: [1, 0, 0], yawDegrees: 0 } } },
      { beat: 5, jugglers: { A: { position: [5, 0, 0], yawDegrees: 0 } } },
    ],
  }))
  assert.equal(document.period, 2)
  assert.equal(document.poses.length, 2)

  const movement = buildMovement(document, pattern)
  assert.deepEqual(placementAt(document, movement, 'A', 2).position, [9, 0, 0])
  const path = samplePath(movement, 'A', 0.5, 2)
  assert.deepEqual(path.map(piece => piece.roleChange), [false, false, true, true])
  assert.deepEqual(path.map(piece => piece.fast), [false, false, true, true])
})

test('faces targets and builds formations the viewer accepts', () => {
  assert.equal(yawToward([0, 0, 0], [[1, 0, 1], [1, 0, -1]]), Math.PI / 2)
  assert.equal(yawToward([1, 0, 1], [[1, 0, 1]]), null)
  const feed = formation('feed', ['A', 'B', 'C'])
  assert.equal(feed.A.yaw, Math.PI)
  assert.ok(feed.B.yaw > 0 && feed.C.yaw < 0)
  for (const name of ['circle', 'line', 'facing-lines', 'feed']) {
    assert.deepEqual(Object.keys(formation(name, ['A', 'B', 'C'])).sort(), ['A', 'B', 'C'])
  }
})

test('keeps viewer parameters while dropping editor-only ones', () => {
  const result = viewerParams('mhn=x&prop=club&return_origin=http://a&beat_duration=1&jugglers=A', '{}')
  assert.equal(result.toString(), 'mhn=x&prop=club&juggler_positions=%7B%7D')
})
