import { Quaternion, Vector3 } from 'three'
import { CLUB_GRIP_OFFSET } from '../constants.js'

export const CLUB_SPIN_ANGLE_DEGREES = 45
export const CLUB_PASS_PREPARATION_FRACTION = 0.8
const CLUB_SAME_HAND_SPIN_ANGLE_DEGREES = -75

function spinAngle(isPass, sameHand) {
  return sameHand && !isPass ? CLUB_SAME_HAND_SPIN_ANGLE_DEGREES : CLUB_SPIN_ANGLE_DEGREES
}

export function clubSpinAxis(hand, angleDegrees = CLUB_SPIN_ANGLE_DEGREES, yaw = 0, isPass = false) {
  if (hand !== 'R' && hand !== 'L') {
    throw new Error('Club spin hand must be R or L')
  }
  if (!Number.isFinite(angleDegrees) || !Number.isFinite(yaw)) {
    throw new Error('Club spin angle and juggler yaw must be finite')
  }

  const angle = angleDegrees * Math.PI / 180
  const horizontalDirection = hand === 'R' ? -1 : 1
  const x = isPass ? -1 : horizontalDirection * Math.sin(angle)
  const z = isPass ? 0 : Math.cos(angle)
  return {
    x: Math.cos(yaw) * x + Math.sin(yaw) * z,
    y: 0,
    z: -Math.sin(yaw) * x + Math.cos(yaw) * z,
  }
}

export function clubAngularVelocity(hand, rotations, flightTime, yaw = 0, isPass = false, sameHand = false) {
  if (!Number.isFinite(rotations) || rotations < 0) {
    throw new Error('Club rotations must be non-negative')
  }
  if (!Number.isFinite(flightTime) || flightTime <= 0) {
    throw new Error('Club flight time must be positive')
  }

  const axis = clubSpinAxis(hand, spinAngle(isPass, sameHand), yaw, isPass)
  const handDirection = !isPass && hand === 'L' ? -1 : 1
  const sameHandDirection = sameHand && !isPass ? -1 : 1
  const angularSpeed = handDirection * sameHandDirection * rotations * 2 * Math.PI / flightTime
  if (!Number.isFinite(angularSpeed)) {
    throw new Error('Club angular velocity must be finite')
  }
  return {
    x: axis.x * angularSpeed,
    y: axis.y * angularSpeed,
    z: axis.z * angularSpeed,
  }
}

export function alignClubToSpinPlane(rotation, hand, yaw = 0, angleDegrees = CLUB_SPIN_ANGLE_DEGREES) {
  const axis = new Vector3().copy(clubSpinAxis(hand, angleDegrees, yaw))
  const orientation = new Quaternion().copy(rotation).normalize()
  const direction = new Vector3(0, 1, 0).applyQuaternion(orientation)
  const projected = direction.clone().addScaledVector(axis, -direction.dot(axis))
  if (projected.lengthSq() < 1e-12) projected.set(0, 1, 0)
  projected.normalize()

  return orientation.premultiply(new Quaternion().setFromUnitVectors(direction, projected))
}

export function heldClubOrientation(yaw) {
  return clubOrientationAlong(new Vector3(Math.sin(yaw), 0, Math.cos(yaw)))
}

export function clubOrientationAlong(direction) {
  const unitDirection = new Vector3().copy(direction)
  if (unitDirection.lengthSq() === 0) {
    throw new Error('Club direction must be non-zero')
  }
  return new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), unitDirection.normalize())
}

export function releaseClubOrientation(hand, yaw, isPass = false, sameHand = false) {
  if (isPass) {
    clubSpinAxis(hand, CLUB_SPIN_ANGLE_DEGREES, yaw, true)
    return heldClubOrientation(yaw)
  }
  return alignClubToSpinPlane(
    heldClubOrientation(yaw), hand, yaw, spinAngle(isPass, sameHand),
  )
}

export function clubOrientationAtCatch(hand, yaw, rotations, isPass = false, sameHand = false) {
  const angularVelocity = new Vector3().copy(
    clubAngularVelocity(hand, rotations, 1, yaw, isPass, sameHand),
  )
  const angle = Math.hypot(angularVelocity.x, angularVelocity.y, angularVelocity.z)
  if (!Number.isFinite(angle)) {
    throw new Error('Club rotation angle must be finite')
  }
  const orientation = releaseClubOrientation(hand, yaw, isPass, sameHand)
  if (angle === 0) return orientation
  const axis = angularVelocity.set(angularVelocity.x / angle, angularVelocity.y / angle, angularVelocity.z / angle)
  const spin = new Quaternion().setFromAxisAngle(axis, angle)
  return orientation.premultiply(spin)
}

export function interpolateClubCatchOrientation(caught, target, amount) {
  const progress = Math.max(0, Math.min(1, amount))
  const eased = progress * progress * (3 - 2 * progress)
  return new Quaternion().slerpQuaternions(caught, target, eased)
}

export function clubThrowPose(hand, isPass = false, sameHand = false) {
  const direction = new Vector3(0, 1, 0).applyQuaternion(
    releaseClubOrientation(hand, 0, isPass, sameHand),
  )
  return { flex: -Math.PI / 2, yaw: Math.atan2(direction.x, direction.z) }
}

export function clubPassPreparation(from, hand, start, duration) {
  const release = clubThrowPose(hand, true)
  const windup = { ...release, flex: -Math.PI / 4 }
  const halfDuration = duration / 2
  return [
    { from, to: windup, start, duration: halfDuration },
    { from: windup, to: release, start: start + halfDuration, duration: halfDuration },
  ]
}

export function clubCenterAtHand(handPosition, rotation) {
  return new Vector3(0, CLUB_GRIP_OFFSET, 0).applyQuaternion(rotation).add(handPosition)
}
