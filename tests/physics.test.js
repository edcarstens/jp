import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { ballPalmPosition, createDefaultHumanoid, setShoulderStandPose } from '../src/avatar/avatar-definition.js'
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
import { BALL_RADIUS, CLUB_GRIP_OFFSET } from '../src/constants.js'
import { solveBounce } from '../src/physics/bounce.js'

test('places balls at both middle-finger joints as the avatar and hands move', () => {
  const avatar = createDefaultHumanoid()
  const animation = new AnimationEngine(avatar)
  avatar.root.position.set(1, 0.3, -2)
  for (const yaw of [0, Math.PI / 2]) {
    avatar.root.rotation.y = yaw
    for (const side of ['left', 'right']) {
      for (const pose of [{ flex: -Math.PI / 2, yaw: 0.35 }, { flex: -0.68, yaw: -0.35 }]) {
        animation.setArmPose(side, pose)
        const hand = avatar.bones[`${side}Hand`]
        const palm = hand.children.find(child => child.isMesh)
        const localBall = hand.worldToLocal(ballPalmPosition(avatar, side, BALL_RADIUS))
        const joint = avatar.bones[`${side}MiddleProximal`].position
        assert.ok(Math.abs(localBall.x - joint.x) < 1e-9)
        assert.ok(Math.abs(localBall.z - joint.z) < 1e-9)
        assert.ok(Math.abs(localBall.y - BALL_RADIUS -
          (palm.position.y + palm.geometry.parameters.height / 2)) < 1e-9)
      }
    }
  }
})

test('locates palms when a model has a different hand bone axis', () => {
  const hand = new THREE.Bone()
  hand.rotation.y = Math.PI / 3
  const index = new THREE.Bone()
  const little = new THREE.Bone()
  index.position.set(0.16, 0, -0.06)
  little.position.set(0.16, 0, 0.06)
  hand.add(index, little)
  const avatar = { bones: { leftHand: hand, leftIndexProximal: index, leftLittleProximal: little } }
  const localBall = hand.worldToLocal(ballPalmPosition(avatar, 'left', BALL_RADIUS))
  assert.ok(Math.abs(localBall.x - 0.16) < 1e-9)
  assert.ok(Math.abs(localBall.y - BALL_RADIUS - 0.0275) < 1e-9)
  assert.ok(Math.abs(localBall.z) < 1e-9)
})

test('curls fingers and thumbs toward the ball without moving its anchor', () => {
  const avatar = createDefaultHumanoid()
  const animation = new AnimationEngine(avatar)
  for (const side of ['left', 'right']) {
    const anchor = ballPalmPosition(avatar, side, BALL_RADIUS)
    const fingers = ['Thumb', 'Index', 'Middle', 'Ring', 'Little']
    const joints = fingers.map(finger => avatar.bones[`${side}${finger}Proximal`])
    const rests = joints.map(joint => joint.quaternion.clone())
    const tips = () => fingers.map(finger => {
      const distal = avatar.bones[`${side}${finger}Distal`]
      return distal.localToWorld(new THREE.Vector3(0, -0.09, 0))
    })
    const open = tips()
    animation.setFingerGrip(side, 1)
    assert.ok(ballPalmPosition(avatar, side, BALL_RADIUS).distanceTo(anchor) < 1e-10)
    for (const [index, tip] of tips().entries()) {
      assert.ok(tip.distanceTo(anchor) < open[index].distanceTo(anchor), fingers[index])
    }
    animation.setFingerGrip(side, 0)
    for (const [index, joint] of joints.entries()) {
      assert.ok(joint.quaternion.angleTo(rests[index]) < 1e-7)
    }
    for (const [index, tip] of tips().entries()) {
      assert.ok(tip.distanceTo(open[index]) < 1e-10)
    }
  }
})

test('curls a hand whose fingers point along a different bone axis', () => {
  const hand = new THREE.Bone()
  hand.rotation.y = Math.PI / 3
  const bones = { leftHand: hand }
  for (const [index, finger] of ['Thumb', 'Index', 'Middle', 'Ring', 'Little'].entries()) {
    const proximal = new THREE.Bone()
    proximal.position.set(0.16, 0, (index - 2) * 0.045)
    const distal = new THREE.Bone()
    distal.position.x = 0.09
    proximal.add(distal)
    hand.add(proximal)
    bones[`left${finger}Proximal`] = proximal
    bones[`left${finger}Distal`] = distal
  }
  const avatar = { bones }
  const animation = new AnimationEngine(avatar)
  const distal = bones.leftIndexDistal
  const open = distal.localToWorld(new THREE.Vector3(0.09, 0, 0))
  animation.setFingerGrip('left', 1)
  const closed = distal.localToWorld(new THREE.Vector3(0.09, 0, 0))
  assert.ok(closed.y > open.y + 0.05)
  animation.setFingerGrip('left', 0)
  assert.ok(distal.localToWorld(new THREE.Vector3(0.09, 0, 0)).distanceTo(open) < 1e-10)
})

test('grip motions reach the catch and open after an immediate throw', () => {
  const avatar = createDefaultHumanoid()
  const animation = new AnimationEngine(avatar)
  const initial = avatar.bones.leftIndexProximal.quaternion.clone()
  animation.scheduleFingerGrip('left', 1, 0.88, 0.12)
  animation.updateFingerGrip('left', 0.94)
  assert.ok(Math.abs(animation.fingerGrips.left.value - 0.5) < 1e-10)
  animation.scheduleFingerGrip('left', 1, 1, 0.12)
  animation.scheduleFingerGrip('left', 0, 1, 0.12)
  animation.updateFingerGrip('left', 1)
  assert.equal(animation.fingerGrips.left.value, 1)
  animation.updateFingerGrip('left', 1.06)
  assert.ok(Math.abs(animation.fingerGrips.left.value - 0.5) < 1e-10)
  animation.updateFingerGrip('left', 1.12)
  assert.ok(animation.fingerGrips.left.value < 1e-10)
  assert.ok(avatar.bones.leftIndexProximal.quaternion.angleTo(initial) < 1e-7)
})

test('grip motions can reverse smoothly and reset to the original pose', () => {
  const avatar = createDefaultHumanoid()
  const animation = new AnimationEngine(avatar)
  const initial = avatar.bones.rightIndexProximal.quaternion.clone()
  animation.scheduleFingerGrip('right', 1, 0, 0.12)
  animation.updateFingerGrip('right', 0.12)
  animation.scheduleFingerGrip('right', 0, 0.12, 0.12)
  animation.scheduleFingerGrip('right', 1, 0.18, 0.12)
  animation.updateFingerGrip('right', 0.18)
  assert.ok(Math.abs(animation.fingerGrips.right.value - 0.5) < 1e-10)
  animation.updateFingerGrip('right', 0.3)
  assert.ok(Math.abs(animation.fingerGrips.right.value - 1) < 1e-10)
  animation.resetFingerGrip('right')
  assert.ok(avatar.bones.rightIndexProximal.quaternion.angleTo(initial) < 1e-7)
})

test('solves rising and falling single bounces with the requested endpoint', () => {
  const base = {
    from: [0, 1.5, 0], to: [1, 1.8, -0.5], radius: 0.09, gravity: 9.81,
    restitution: 1, friction: 0.2, spin: [1, 0, 5],
  }
  for (const duration of [0.7, 1]) {
    const solution = solveBounce({ ...base, duration })
    const remaining = duration - solution.time
    assert.ok(solution.velocity.y <= 0)
    assert.ok(solution.time > 0 && remaining > 0)
    assert.ok(Math.abs(solution.position[1] - base.radius) < 1e-12)
    const end = [
      solution.position[0] + solution.reboundVelocity.x * remaining,
      base.radius + solution.reboundVelocity.y * remaining - 0.5 * base.gravity * remaining ** 2,
      solution.position[2] + solution.reboundVelocity.z * remaining,
    ]
    for (let axis = 0; axis < 3; axis++) {
      assert.ok(Math.abs(end[axis] - base.to[axis]) < 1e-9)
    }
    const catchVelocity = solution.reboundVelocity.y - base.gravity * remaining
    assert.equal(catchVelocity > 0, duration === 0.7)
    const catchDirection = duration === 0.7 ? 'up' : 'down'
    assert.equal(solveBounce({ ...base, duration, catchDirection }).time, solution.time)
    assert.throws(() => solveBounce({
      ...base, duration, catchDirection: catchDirection === 'up' ? 'down' : 'up',
    }), /catch moving/)
  }
  assert.throws(() => solveBounce({ ...base, to: [1, 0.1, 0], duration: 0.7 }), /No downward/)
  assert.throws(() => solveBounce({ ...base, duration: 1, restitution: 0 }), /restitution/)
})

test('solves lift bounces that reach the catch while rising or falling', () => {
  const base = {
    from: [0, 1.5, 0], to: [1, 1.8, -0.5], radius: 0.09, gravity: 9.81,
    restitution: 1, friction: 0.2, spin: [1, 0, 5], direction: 'up',
  }
  for (const duration of [1.4, 1.5]) {
    const solution = solveBounce({ ...base, duration })
    const remaining = duration - solution.time
    const impactY = solution.velocity.y - base.gravity * solution.time
    assert.ok(solution.velocity.y > 0)
    assert.ok(impactY < 0 && solution.reboundVelocity.y > 0)
    assert.ok(solution.time > solution.velocity.y / base.gravity && remaining > 0)
    assert.ok(Math.abs(base.from[1] + solution.velocity.y * solution.time -
      0.5 * base.gravity * solution.time ** 2 - base.radius) < 1e-9)
    assert.ok(Math.abs(solution.position[0] + solution.reboundVelocity.x * remaining - base.to[0]) < 1e-9)
    assert.ok(Math.abs(solution.position[2] + solution.reboundVelocity.z * remaining - base.to[2]) < 1e-9)
    assert.ok(Math.abs(base.radius + solution.reboundVelocity.y * remaining -
      0.5 * base.gravity * remaining ** 2 - base.to[1]) < 1e-9)
    assert.ok(Math.abs(solution.position[0] + solution.reboundVelocity.x * remaining - base.to[0]) < 1e-9)
    assert.ok(Math.abs(solution.position[2] + solution.reboundVelocity.z * remaining - base.to[2]) < 1e-9)
    assert.equal(solution.reboundVelocity.y - base.gravity * remaining > 0, duration === 1.4)
  }
  assert.throws(() => solveBounce({ ...base, duration: 0.5 }), /No upward/)
  assert.throws(() => solveBounce({ ...base, duration: 1.2 }), /No upward/)
  assert.throws(() => solveBounce({ ...base, duration: 1.5, direction: 'sideways' }), /direction/)
  const withSpin = solveBounce({ ...base, duration: 1.5 })
  const withoutSpin = solveBounce({ ...base, duration: 1.5, spin: [0, 0, 0] })
  assert.notEqual(withSpin.reboundVelocity.x, withoutSpin.reboundVelocity.x)
})

test('selects the requested catch direction among lift paths with the same flight time', () => {
  const base = {
    from: [0, 1.5, 0], to: [1, 1.8, -0.5], duration: 1.45, radius: 0.09, gravity: 9.81,
    restitution: 1, friction: 0.2, spin: [1, 0, 5], direction: 'up',
  }
  const down = solveBounce({ ...base, catchDirection: 'down' })
  const up = solveBounce({ ...base, catchDirection: 'up' })
  for (const [solution, sign] of [[down, -1], [up, 1]]) {
    const remaining = base.duration - solution.time
    const catchVelocity = solution.reboundVelocity.y - base.gravity * remaining
    assert.ok(solution.velocity.y > 0)
    assert.ok(sign * catchVelocity > 0)
    assert.ok(Math.abs(base.radius + solution.reboundVelocity.y * remaining -
      0.5 * base.gravity * remaining ** 2 - base.to[1]) < 1e-9)
  }
  assert.ok(down.time < up.time)
  assert.equal(solveBounce(base).time, down.time)
  assert.throws(() => solveBounce({ ...base, duration: 1.4, catchDirection: 'down' }), /catch moving down/)
  assert.throws(() => solveBounce({ ...base, catchDirection: 'sideways' }), /catchDirection/)
})

test('accepts a catch at the apex for either requested direction', () => {
  const base = {
    from: [0, 1.5, 0], to: [0, 1.8, 0], radius: 0.09, gravity: 9.81,
    restitution: 1, friction: 0, spin: [0, 0, 0], direction: 'up',
  }
  const impactSpeed = Math.sqrt(2 * base.gravity * (base.to[1] - base.radius))
  const launchSpeed = Math.sqrt(impactSpeed ** 2 - 2 * base.gravity * (base.from[1] - base.radius))
  const duration = (launchSpeed + 2 * impactSpeed) / base.gravity
  for (const catchDirection of ['up', 'down']) {
    const solution = solveBounce({ ...base, duration, catchDirection })
    const catchVelocity = solution.reboundVelocity.y - base.gravity * (duration - solution.time)
    assert.ok(Math.abs(catchVelocity) < 1e-7)
  }
})

test('solves two-bounce paths with physical impacts, spin, and the requested catch', () => {
  const base = {
    from: [0, 1.5, 0], to: [1, 1.8, -0.5], radius: 0.09, gravity: 9.81,
    restitution: 0.8, friction: 0.04, spin: [1, 0, 5], bounces: 2,
  }
  for (const [direction, catchDirection, duration] of [['down', 'up', 2.25], ['up', 'down', 4]]) {
    const solution = solveBounce({ ...base, direction, catchDirection, duration })
    assert.equal(solution.impacts.length, 2)
    let position = base.from
    let velocity = solution.velocity
    let spin = { x: base.spin[0], y: base.spin[1], z: base.spin[2] }
    let previousTime = 0
    assert.equal(velocity.y > 0, direction === 'up')
    for (const impact of solution.impacts) {
      const dt = impact.time - previousTime
      assert.ok(dt > 0 && impact.time < duration)
      const arrival = [
        position[0] + velocity.x * dt,
        position[1] + velocity.y * dt - 0.5 * base.gravity * dt ** 2,
        position[2] + velocity.z * dt,
      ]
      arrival.forEach((value, axis) => assert.ok(Math.abs(value - impact.position[axis]) < 1e-7))
      const incomingY = velocity.y - base.gravity * dt
      assert.ok(incomingY < 0)
      assert.ok(Math.abs(impact.reboundVelocity.y + base.restitution * incomingY) < 1e-8)
      const dx = impact.reboundVelocity.x - velocity.x
      const dz = impact.reboundVelocity.z - velocity.z
      assert.ok(Math.hypot(dx, dz) <= base.friction * (1 + base.restitution) * -incomingY + 1e-8)
      assert.ok(Math.abs(impact.reboundSpin.x - (spin.x - 2.5 * dz / base.radius)) < 1e-8)
      assert.ok(Math.abs(impact.reboundSpin.z - (spin.z + 2.5 * dx / base.radius)) < 1e-8)
      position = impact.position
      velocity = impact.reboundVelocity
      spin = impact.reboundSpin
      previousTime = impact.time
    }
    const remaining = duration - previousTime
    const final = [
      position[0] + velocity.x * remaining,
      position[1] + velocity.y * remaining - 0.5 * base.gravity * remaining ** 2,
      position[2] + velocity.z * remaining,
    ]
    final.forEach((value, axis) => assert.ok(Math.abs(value - base.to[axis]) < 1e-7))
    assert.equal(velocity.y - base.gravity * remaining > 0, catchDirection === 'up')
  }
  assert.throws(() => solveBounce({ ...base, duration: 0.5, direction: 'down', catchDirection: 'up' }), /two-bounce.*catch moving up/)
  assert.throws(() => solveBounce({ ...base, duration: 2, bounces: 3 }), /count/)
  const frictionless = solveBounce({ ...base, duration: 2.25, friction: 0, catchDirection: 'up' })
  for (const impact of frictionless.impacts) {
    assert.equal(impact.reboundVelocity.x, frictionless.velocity.x)
    assert.equal(impact.reboundVelocity.z, frictionless.velocity.z)
    assert.deepEqual(impact.reboundSpin, { x: 1, y: 0, z: 5 })
  }
  const sticking = solveBounce({ ...base, duration: 2.25, friction: 100, catchDirection: 'up' })
  for (const impact of sticking.impacts) {
    assert.ok(Math.abs(impact.reboundVelocity.x + base.radius * impact.reboundSpin.z) < 1e-8)
    assert.ok(Math.abs(impact.reboundVelocity.z - base.radius * impact.reboundSpin.x) < 1e-8)
  }
})

test('allows an apex catch after two bounces for either catch direction', () => {
  const base = {
    from: [0, 1.5, 0], to: [1, 1.8, 0], radius: 0.09, gravity: 9.81,
    restitution: 1, friction: 0, spin: [0, 0, 0], bounces: 2, direction: 'down',
  }
  const impactSpeed = Math.sqrt(2 * base.gravity * (base.to[1] - base.radius))
  const firstTime = (impactSpeed - Math.sqrt(impactSpeed ** 2 -
    2 * base.gravity * (base.from[1] - base.radius))) / base.gravity
  const duration = firstTime + 3 * impactSpeed / base.gravity
  for (const catchDirection of ['up', 'down']) {
    const solution = solveBounce({ ...base, duration, catchDirection })
    const second = solution.impacts[1]
    assert.ok(Math.abs(second.reboundVelocity.y - base.gravity * (duration - second.time)) < 1e-7)
  }
})

test('bounce friction couples spin and horizontal rebound and obeys the impulse limit', () => {
  const base = {
    from: [0, 1.5, 0], to: [1, 1.8, -0.5], duration: 1,
    radius: 0.09, gravity: 9.81, restitution: 0.8, spin: [1, 0, 5],
  }
  const frictionless = solveBounce({ ...base, friction: 0 })
  assert.equal(frictionless.reboundVelocity.x, frictionless.velocity.x)
  assert.equal(frictionless.reboundVelocity.z, frictionless.velocity.z)
  assert.deepEqual(frictionless.reboundSpin, { x: 1, y: 0, z: 5 })
  const friction = 0.2
  const solution = solveBounce({ ...base, friction })
  const dx = solution.reboundVelocity.x - solution.velocity.x
  const dz = solution.reboundVelocity.z - solution.velocity.z
  assert.ok(Math.hypot(dx, dz) > 0)
  const normalImpulse = (1 + base.restitution) *
    (base.gravity * solution.time - solution.velocity.y)
  assert.ok(Math.hypot(dx, dz) <= friction * normalImpulse + 1e-10)
  assert.ok(Math.abs(solution.reboundVelocity.y -
    base.restitution * (base.gravity * solution.time - solution.velocity.y)) < 1e-10)
  assert.ok(Math.abs(solution.reboundSpin.x - (base.spin[0] - 2.5 * dz / base.radius)) < 1e-10)
  assert.ok(Math.abs(solution.reboundSpin.z - (base.spin[2] + 2.5 * dx / base.radius)) < 1e-10)
  const impactY = solution.velocity.y - base.gravity * solution.time
  const energyBefore = 0.5 * (solution.velocity.x ** 2 + impactY ** 2 + solution.velocity.z ** 2) +
    0.2 * base.radius ** 2 * (base.spin[0] ** 2 + base.spin[2] ** 2)
  const energyAfter = 0.5 * (solution.reboundVelocity.x ** 2 + solution.reboundVelocity.y ** 2 +
    solution.reboundVelocity.z ** 2) + 0.2 * base.radius ** 2 *
    (solution.reboundSpin.x ** 2 + solution.reboundSpin.z ** 2)
  assert.ok(energyAfter <= energyBefore + 1e-10)
  const noSpin = solveBounce({ ...base, spin: [0, 0, 0], friction })
  assert.notEqual(solution.reboundVelocity.x, noSpin.reboundVelocity.x)
  const sticking = solveBounce({ ...base, friction: 100 })
  assert.ok(Math.abs(sticking.reboundVelocity.x + base.radius * sticking.reboundSpin.z) < 1e-10)
  assert.ok(Math.abs(sticking.reboundVelocity.z - base.radius * sticking.reboundSpin.x) < 1e-10)
})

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

test('releases same-hand clubs slightly outward while preserving spin-plane alignment', () => {
  for (const [hand, expectedYaw] of [['R', -Math.PI / 12], ['L', Math.PI / 12]]) {
    const pose = clubThrowPose(hand, false, true)
    const direction = new THREE.Vector3(0, 1, 0).applyQuaternion(
      releaseClubOrientation(hand, 0, false, true),
    )
    const velocity = new THREE.Vector3().copy(
      clubAngularVelocity(hand, 1, 1, 0, false, true),
    )
    assert.ok(Math.abs(pose.yaw - expectedYaw) < 1e-12)
    assert.ok(velocity.x < 0)
    assert.ok(hand === 'R' ? velocity.z < 0 : velocity.z > 0)
    assert.ok(Math.abs(direction.dot(velocity)) < 1e-12)
  }
  assert.ok(clubThrowPose('R').yaw > 0)
  assert.ok(clubThrowPose('L').yaw < 0)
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
