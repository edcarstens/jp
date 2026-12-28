import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { normalizePattern } from '../src/notation/mhn.js'
import { setDefaultCameraView } from '../src/scene/camera.js'
import { createEventGenerator } from '../src/scheduler/precalculation.js'

test('default camera keeps a height-5 trajectory and the juggler in view', () => {
  const pattern = normalizePattern('[[A, A5, A3, A1]]')
  const launchPositions = { A: { right: [[0, 1.5, 0]], left: [[0, 1.5, 0]] } }
  const catchPositions = { A: { right: [[0, 1.8, 0]], left: [[0, 1.8, 0]] } }
  const generator = createEventGenerator({
    rows: pattern.rows, period: pattern.period, ballCount: pattern.ballCount,
    handSequence: pattern.handSequence, beatDuration: 0.5, dwellThrow: 1,
    launchPositions, catchPositions,
  })
  const throwEvent = generator.generateNextBeat().find(event => event.type === 'throw')
  const peakTime = Math.min(throwEvent.flightTime, Math.max(0, throwEvent.velocity.y / 9.81))
  const peak = new THREE.Vector3(...throwEvent.from).addScaledVector(
    new THREE.Vector3(throwEvent.velocity.x, throwEvent.velocity.y, throwEvent.velocity.z), peakTime,
  )
  peak.y -= 0.5 * 9.81 * peakTime ** 2
  peak.y += 0.75

  for (const aspect of [16 / 9, 9 / 16]) {
    const camera = new THREE.PerspectiveCamera(36, aspect, 0.1, 100)
    const target = new THREE.Vector3()
    setDefaultCameraView(camera, target, { x: 0, y: 0, z: 0 }, 0, true)
    camera.lookAt(target)
    camera.updateMatrixWorld()
    for (const point of [new THREE.Vector3(0, 0, 0), peak]) {
      const projected = point.clone().project(camera)
      assert.ok(Math.abs(projected.x) < 0.95 && Math.abs(projected.y) < 0.95)
    }
    assert.ok(new THREE.Vector3(0, 0, 0).project(camera).y < -0.7)
    assert.ok(camera.position.y > 3 && camera.position.y < 5)
    assert.ok(Math.hypot(camera.position.x, camera.position.z) < Math.hypot(-4.5, 18))
  }
})

test('default camera frames a wider formation without a high angle', () => {
  const camera = new THREE.PerspectiveCamera(36, 9 / 16, 0.1, 100)
  const target = new THREE.Vector3()
  setDefaultCameraView(camera, target, { x: 0, y: 0, z: 0 }, 4, false)
  camera.lookAt(target)
  camera.updateMatrixWorld()
  for (const x of [-5, 5]) {
    const projected = new THREE.Vector3(x, 1.8, 0).project(camera)
    assert.ok(Math.abs(projected.x) < 0.95 && Math.abs(projected.y) < 0.95)
  }
  assert.ok(camera.position.y > 3 && camera.position.y < 5)
})
