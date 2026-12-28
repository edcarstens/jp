import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createDefaultHumanoid, setShoulderStandPose } from '../src/avatar/avatar-definition.js'
import { AnimationEngine } from '../src/animation/animation-engine.js'
import { createPhysicsWorld } from '../src/physics/rapier-world.js'
import {
  alignClubToSpinPlane,
  clubAngularVelocity,
  clubCenterAtHand,
  clubOrientationAlong,
  clubOrientationAtCatch,
  clubPassPreparation,
  clubSpinAxis,
  clubThrowPose,
  heldClubOrientation,
  interpolateClubCatchOrientation,
  releaseClubOrientation,
} from '../src/props/club.js'
import { CLUB_GRIP_OFFSET } from '../src/constants.js'

test('places the upper juggler feet on the default avatar shoulders', () => {
  const base = createDefaultHumanoid()
  const upper = createDefaultHumanoid()
  upper.root.position.y = 2.04
  setShoulderStandPose(upper)
  base.root.updateMatrixWorld(true)
  upper.root.updateMatrixWorld(true)

  for (const side of ['left', 'right']) {
    const shoulder = base.bones[`${side}UpperArm`].getWorldPosition(new THREE.Vector3())
    const foot = upper.bones[`${side}Foot`].getWorldPosition(new THREE.Vector3())
    assert.ok(Math.abs(foot.x - shoulder.x) < 0.1)
    assert.ok(Math.abs(foot.y - 0.06 - (shoulder.y + 0.11)) < 0.01)
    assert.ok(Math.abs(foot.z + 0.12 - shoulder.z) < 0.01)
  }
  assert.throws(() => setShoulderStandPose({ bones: {} }), /both upper leg bones/)
})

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

test('angles right and left club spin axes oppositely at 45 degrees', () => {
  const right = clubSpinAxis('R')
  const left = clubSpinAxis('L')

  assert.ok(Math.abs(right.x + Math.SQRT1_2) < 1e-9)
  assert.equal(right.y, 0)
  assert.ok(Math.abs(right.z - Math.SQRT1_2) < 1e-9)
  assert.ok(Math.abs(left.x - Math.SQRT1_2) < 1e-9)
  assert.equal(left.y, 0)
  assert.ok(Math.abs(left.z - Math.SQRT1_2) < 1e-9)

  const selfRight = clubAngularVelocity('R', 1, 1)
  const selfLeft = clubAngularVelocity('L', 1, 1)
  assert.ok(selfRight.x < 0)
  assert.ok(selfLeft.x < 0)
  assert.ok(selfRight.z > 0)
  assert.ok(selfLeft.z < 0)
  assert.ok(Math.abs(Math.hypot(selfRight.x, selfRight.z) - 2 * Math.PI) < 1e-9)
  assert.ok(Math.abs(Math.hypot(selfLeft.x, selfLeft.z) - 2 * Math.PI) < 1e-9)
  for (const hand of ['R', 'L']) {
    const yaw = Math.PI / 2
    const velocity = new THREE.Vector3().copy(clubAngularVelocity(hand, 1, 1, yaw))
    const localVelocity = velocity.applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw)
    assert.ok(localVelocity.x < 0)
    assert.ok((hand === 'R' ? localVelocity.z : -localVelocity.z) > 0)
  }
})

test('aligns a club with each spin plane while preserving its closest direction', () => {
  const up = new THREE.Vector3(0, 1, 0)
  const original = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.8, 0.3, -0.5))
  const originalDirection = up.clone().applyQuaternion(original)
  for (const hand of ['R', 'L']) {
    const axis = new THREE.Vector3().copy(clubSpinAxis(hand))
    const expected = originalDirection.clone().addScaledVector(axis, -originalDirection.dot(axis)).normalize()
    const aligned = alignClubToSpinPlane(original, hand)
    const direction = up.clone().applyQuaternion(aligned)
    assert.ok(Math.abs(direction.dot(axis)) < 1e-12)
    assert.ok(direction.distanceTo(expected) < 1e-12)

    const parallel = new THREE.Quaternion().setFromUnitVectors(up, axis)
    const fallbackDirection = up.clone().applyQuaternion(alignClubToSpinPlane(parallel, hand))
    assert.ok(fallbackDirection.distanceTo(up) < 1e-12)
  }
})

test('points held clubs forward and keeps the grip at the hand as the juggler turns', () => {
  const hand = new THREE.Vector3(2, 1, -3)
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 4]) {
    const facing = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw))
    const rotation = heldClubOrientation(yaw)
    const direction = new THREE.Vector3(0, 1, 0).applyQuaternion(rotation)
    const center = clubCenterAtHand(hand, rotation)
    assert.ok(direction.distanceTo(facing) < 1e-12)
    assert.ok(center.clone().addScaledVector(direction, -CLUB_GRIP_OFFSET).distanceTo(hand) < 1e-12)
  }
})

test('aligns each release with the juggler-relative spin plane and grip', () => {
  const handPosition = new THREE.Vector3(1, 2, 3)
  for (const yaw of [0, Math.PI / 2, -Math.PI / 4]) {
    for (const hand of ['R', 'L']) {
      const rotation = releaseClubOrientation(hand, yaw)
      const direction = new THREE.Vector3(0, 1, 0).applyQuaternion(rotation)
      const velocity = new THREE.Vector3().copy(clubAngularVelocity(hand, 1, 1, yaw))
      const center = clubCenterAtHand(handPosition, rotation)
      assert.ok(Math.abs(direction.dot(velocity)) < 1e-12)
      assert.ok(center.addScaledVector(direction, -CLUB_GRIP_OFFSET).distanceTo(handPosition) < 1e-12)
    }
  }
})

test('points each release across the juggler and aligns the forearm with the club', () => {
  const avatar = createDefaultHumanoid()
  const animation = new AnimationEngine(avatar)
  for (const yaw of [0, Math.PI / 2]) {
    avatar.root.rotation.y = yaw
    for (const [hand, side] of [['R', 'right'], ['L', 'left']]) {
      animation.setArmPose(side, clubThrowPose(hand))
      avatar.root.updateMatrixWorld(true)
      const elbow = avatar.bones[`${side}LowerArm`].getWorldPosition(new THREE.Vector3())
      const wrist = avatar.bones[`${side}Hand`].getWorldPosition(new THREE.Vector3())
      const forearm = wrist.sub(elbow).normalize()
      const club = new THREE.Vector3(0, 1, 0).applyQuaternion(releaseClubOrientation(hand, yaw))
      assert.ok(forearm.distanceTo(club) < 1e-12)
      const localClub = club.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw)
      assert.ok((hand === 'L' ? -localClub.x : localClub.x) > 0)
      assert.ok(Math.abs(Math.atan2(Math.abs(localClub.x), localClub.z) - Math.PI / 4) < 1e-12)
    }
  }
})

test('aligns a held club with the moving forearm', () => {
  const forearm = new THREE.Vector3(-0.3, -0.5, 0.8).normalize()
  const club = new THREE.Vector3(0, 1, 0).applyQuaternion(clubOrientationAlong(forearm))
  assert.ok(club.distanceTo(forearm) < 1e-12)
})

test('dips a passing club and forearm 45 degrees before returning to release', () => {
  const avatar = createDefaultHumanoid()
  const animation = new AnimationEngine(avatar)
  for (const [hand, side] of [['R', 'right'], ['L', 'left']]) {
    const motions = clubPassPreparation({ flex: -Math.PI / 2, yaw: 0 }, hand, 1, 0.2)
    assert.equal(motions.length, 2)
    assert.equal(motions[1].start, motions[0].start + motions[0].duration)
    assert.ok(Math.abs(motions[1].start + motions[1].duration - 1.2) < 1e-12)
    for (const [index, motion] of motions.entries()) {
      animation.setArmPose(side, motion.to)
      avatar.root.updateMatrixWorld(true)
      const elbow = avatar.bones[`${side}LowerArm`].getWorldPosition(new THREE.Vector3())
      const wrist = avatar.bones[`${side}Hand`].getWorldPosition(new THREE.Vector3())
      const forearm = wrist.sub(elbow).normalize()
      const club = new THREE.Vector3(0, 1, 0).applyQuaternion(clubOrientationAlong(forearm))
      assert.ok(club.distanceTo(forearm) < 1e-12)
      if (index === 0) {
        assert.ok(Math.abs(forearm.y + Math.SQRT1_2) < 1e-12)
        assert.ok(Math.abs(Math.hypot(forearm.x, forearm.z) - Math.SQRT1_2) < 1e-12)
      } else {
        const release = new THREE.Vector3(0, 1, 0).applyQuaternion(releaseClubOrientation(hand, 0, true))
        assert.ok(forearm.distanceTo(release) < 1e-12)
      }
    }
  }
})

test('spins the club body upward after either hand releases it', async () => {
  const physics = await createPhysicsWorld(new THREE.Scene())
  try {
    const club = physics.createClub(new THREE.Vector3(0, 3, 0))
    club.body.setGravityScale(0, true)
    for (const yaw of [0, Math.PI / 2]) {
      for (const hand of ['R', 'L']) {
        club.body.setRotation(releaseClubOrientation(hand, yaw), true)
        club.body.setAngvel(clubAngularVelocity(hand, 1, 1, yaw), true)
        physics.update(0.01)
        const rotation = new THREE.Quaternion().copy(club.body.rotation())
        const direction = new THREE.Vector3(0, 1, 0).applyQuaternion(rotation)
        assert.ok(direction.y > 0)
      }
    }
  } finally {
    physics.dispose()
  }
})

test('throws passing clubs straight forward in a vertical spin plane', () => {
  assert.throws(() => releaseClubOrientation('invalid', 0, true), /hand must be R or L/)
  assert.throws(() => releaseClubOrientation('R', NaN, true), /yaw must be finite/)
  for (const yaw of [0, Math.PI / 2, -Math.PI / 4]) {
    const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw))
    for (const hand of ['R', 'L']) {
      const direction = new THREE.Vector3(0, 1, 0).applyQuaternion(releaseClubOrientation(hand, yaw, true))
      const velocity = new THREE.Vector3().copy(clubAngularVelocity(hand, 1.25, 1, yaw, true))
      assert.ok(direction.distanceTo(forward) < 1e-12)
      assert.ok(Math.abs(velocity.dot(forward)) < 1e-12)
      assert.equal(velocity.y, 0)
      assert.ok(velocity.cross(direction).y > 0)
    }
  }
})

test('predicts a club orientation after its scheduled flight', async () => {
  const physics = await createPhysicsWorld(new THREE.Scene())
  try {
    const club = physics.createClub(new THREE.Vector3(0, 3, 0))
    club.body.setGravityScale(0, true)
    for (const yaw of [0, Math.PI / 2]) {
      for (const hand of ['R', 'L']) {
        for (const [rotations, isPass] of [[0, false], [1, false], [4, false], [0.25, true], [1.25, true], [4.25, true]]) {
          club.body.setRotation(releaseClubOrientation(hand, yaw, isPass), true)
          club.body.setAngvel(clubAngularVelocity(hand, rotations, 1, yaw, isPass), true)
          for (let step = 0; step < 1000; step++) physics.update(0.001)
          const actual = new THREE.Quaternion().copy(club.body.rotation()).normalize()
          const expected = clubOrientationAtCatch(hand, yaw, rotations, isPass)
          assert.ok(actual.angleTo(expected) < 1e-3)
        }
      }
    }
  } finally {
    physics.dispose()
  }
})

test('smoothly turns a caught club toward the forearm while keeping its grip at the hand', () => {
  const caught = clubOrientationAtCatch('R', 0, 1.25)
  const target = heldClubOrientation(Math.PI / 2)
  const hand = new THREE.Vector3(1, 2, 3)
  const initialAngle = caught.angleTo(target)
  let previousAngle = initialAngle
  for (const progress of [0, 0.01, 0.25, 0.5, 0.75, 1]) {
    const rotation = interpolateClubCatchOrientation(caught, target, progress)
    const direction = new THREE.Vector3(0, 1, 0).applyQuaternion(rotation)
    const center = clubCenterAtHand(hand, rotation)
    const remaining = rotation.angleTo(target)
    assert.ok(remaining <= previousAngle + 1e-12)
    assert.ok(center.addScaledVector(direction, -CLUB_GRIP_OFFSET).distanceTo(hand) < 1e-12)
    if (progress === 0) assert.ok(rotation.angleTo(caught) < 1e-7)
    if (progress === 1) assert.ok(remaining < 1e-7)
    previousAngle = remaining
  }
})

test('keeps an aligned club in its spin plane during flight', async () => {
  const physics = await createPhysicsWorld(new THREE.Scene())
  try {
    const club = physics.createClub(new THREE.Vector3(0, 3, 0))
    const initial = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.8, 0.3, -0.5))
    for (const hand of ['R', 'L']) {
      const axis = new THREE.Vector3().copy(clubSpinAxis(hand))
      club.body.setRotation(alignClubToSpinPlane(initial, hand), true)
      const velocity = new THREE.Vector3().copy(clubAngularVelocity(hand, 1, 1))
      const initialDirection = new THREE.Vector3(0, 1, 0)
        .applyQuaternion(new THREE.Quaternion().copy(club.body.rotation()))
      const expectedMotion = velocity.clone().cross(initialDirection)
      club.body.setAngvel(velocity, true)
      for (let step = 0; step < 50; step++) {
        physics.update(0.01)
        const rotation = new THREE.Quaternion().copy(club.body.rotation())
        const direction = new THREE.Vector3(0, 1, 0).applyQuaternion(rotation)
        assert.ok(Math.abs(direction.dot(axis)) < 1e-5)
        if (step === 0) assert.ok(direction.dot(expectedMotion) > 0)
      }
    }
  } finally {
    physics.dispose()
  }
})

test('creates a mirrored club body with its handle below and a sensor covering the body', async () => {
  const physics = await createPhysicsWorld(new THREE.Scene())
  try {
    const club = physics.createClub(new THREE.Vector3(0, 1.5, 0), 0xe7bd75)
    club.body.setGravityScale(0, true)
    const [top, bottom, handle, knob] = club.mesh.children
    assert.equal(top.geometry, bottom.geometry)
    assert.equal(top.position.y, -bottom.position.y)
    assert.equal(bottom.rotation.z, Math.PI)
    assert.ok(handle.position.y < bottom.position.y)
    assert.ok(knob.position.y < handle.position.y)
    physics.update(0.01)
    const collider = physics.world.getCollider(club.colliderHandle)
    assert.ok(collider.containsPoint({ x: 0, y: 1.85, z: 0 }))
    assert.ok(collider.containsPoint({ x: 0, y: 1.15, z: 0 }))
  } finally {
    physics.dispose()
  }
})
