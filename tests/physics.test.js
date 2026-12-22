import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createPhysicsWorld } from '../src/physics/rapier-world.js'

test('sensor ball overlaps emit events without changing trajectories', async () => {
  const physics = await createPhysicsWorld(new THREE.Scene())
  try {
    const first = physics.createBall(new THREE.Vector3(-0.15, 1, 0))
    const second = physics.createBall(new THREE.Vector3(0.15, 1, 0))
    first.body.setGravityScale(0, true)
    second.body.setGravityScale(0, true)
    first.body.setLinvel({ x: 1, y: 0, z: 0 }, true)
    second.body.setLinvel({ x: -1, y: 0, z: 0 }, true)

    const events = []
    for (let step = 0; step < 10; step++) {
      events.push(...physics.update(0.01))
    }
    assert.ok(events.some(event =>
      event.started &&
      [event.collider1, event.collider2].includes(first.colliderHandle) &&
      [event.collider1, event.collider2].includes(second.colliderHandle),
    ))
    assert.ok(first.body.translation().x > -0.06)
    assert.ok(second.body.translation().x < 0.06)
    assert.ok(first.body.linvel().x > 0.99)
    assert.ok(second.body.linvel().x < -0.99)
  } finally {
    physics.dispose()
  }
})
