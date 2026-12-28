import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { BALL_RADIUS, CLUB_BODY_HALF_LENGTH, CLUB_GRIP_OFFSET, CLUB_HANDLE_LENGTH } from '../constants.js'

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
      const marker = new THREE.Mesh(
        new THREE.SphereGeometry(radius * 0.18, 12, 8),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }),
      )
      marker.position.set(0, 0, radius * 0.96)
      marker.visible = false
      mesh.add(marker)
      scene.add(mesh)
      return { body, colliderHandle: collider.handle, mesh, marker, radius }
    },
    createClub(position, color = 0xe7bd75) {
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(position.x, position.y, position.z)
          .setLinearDamping(0.02)
          .setAngularDamping(0),
      )
      const collider = world.createCollider(
        RAPIER.ColliderDesc.capsule(CLUB_BODY_HALF_LENGTH, 0.105)
          .setSensor(true)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
        body,
      )

      const club = new THREE.Group()
      const bodyMaterial = new THREE.MeshStandardMaterial({ color, roughness: 0.38 })
      const knobMaterial = new THREE.MeshStandardMaterial({ color: 0x20283a, roughness: 0.5 })
      const bodyGeometry = new THREE.CylinderGeometry(0.045, 0.105, CLUB_BODY_HALF_LENGTH, 20)
      const top = new THREE.Mesh(bodyGeometry, bodyMaterial)
      top.position.y = CLUB_BODY_HALF_LENGTH / 2
      club.add(top)
      const bottom = new THREE.Mesh(bodyGeometry, bodyMaterial)
      bottom.position.y = -CLUB_BODY_HALF_LENGTH / 2
      bottom.rotation.z = Math.PI
      club.add(bottom)
      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.045, CLUB_HANDLE_LENGTH, 16),
        knobMaterial,
      )
      handle.position.y = -CLUB_GRIP_OFFSET
      club.add(handle)
      const knob = new THREE.Mesh(
        new THREE.SphereGeometry(0.07, 16, 10),
        knobMaterial,
      )
      knob.position.y = -CLUB_GRIP_OFFSET - 0.144
      club.add(knob)
      scene.add(club)
      return {
        body,
        colliderHandle: collider.handle,
        mesh: club,
        clubLength: CLUB_BODY_HALF_LENGTH + CLUB_GRIP_OFFSET + 0.144 + 0.07,
      }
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
