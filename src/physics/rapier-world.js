import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { BALL_RADIUS } from '../constants.js'

export async function createPhysicsWorld(scene) {
  await RAPIER.init()

  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  const eventQueue = new RAPIER.EventQueue(true)
  const floorBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  world.createCollider(RAPIER.ColliderDesc.cuboid(8, 0.05, 8), floorBody)

  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(16, 0.1, 16),
    new THREE.MeshStandardMaterial({ color: 0x151b29, roughness: 0.94 }),
  )
  floor.position.y = -0.05
  scene.add(floor)

  return {
    world,
    RAPIER,
    createBall(position, radius = BALL_RADIUS, color = 0xa855f7) {
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(position.x, position.y, position.z)
          .setLinearDamping(0.02)
          .setAngularDamping(0.02),
      )
      const collider = world.createCollider(
        RAPIER.ColliderDesc.ball(radius)
          .setSensor(true)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
        body,
      )

      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 24, 16),
        new THREE.MeshStandardMaterial({ color, roughness: 0.3 }),
      )
      scene.add(mesh)
      return { body, colliderHandle: collider.handle, mesh, radius }
    },
    update(timestep) {
      world.timestep = timestep
      world.step(eventQueue)
      const collisionEvents = []
      eventQueue.drainCollisionEvents((collider1, collider2, started) => {
        collisionEvents.push({ collider1, collider2, started })
      })
      return collisionEvents
    },
    dispose() {
      eventQueue.free()
      world.free()
    },
  }
}
