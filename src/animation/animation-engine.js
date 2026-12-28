import * as THREE from 'three'
import { palmFrame } from '../avatar/avatar-definition.js'

export class AnimationEngine {
  constructor(avatar) {
    this.avatar = avatar
    this.channels = new Map()
    this.fingerFrames = {}
    this.fingerGrips = {
      left: { value: 0, applied: 0, motion: null, pending: [] },
      right: { value: 0, applied: 0, motion: null, pending: [] },
    }
  }

  setBoneRotation(name, rotation, lerp = 1) {
    const bone = this.avatar.bones[name]
    if (!bone) return false

    if (lerp >= 1) bone.rotation.set(rotation.x, rotation.y, rotation.z)
    else {
      bone.rotation.x += (rotation.x - bone.rotation.x) * lerp
      bone.rotation.y += (rotation.y - bone.rotation.y) * lerp
      bone.rotation.z += (rotation.z - bone.rotation.z) * lerp
    }
    return true
  }

  setArmPose(side, { flex, yaw }) {
    const elbow = this.avatar.bones[`${side}LowerArm`]
    const hand = this.avatar.bones[`${side}Hand`]
    if (!elbow) return false

    elbow.rotation.order = 'YXZ'
    elbow.rotation.set(flex, yaw, 0)
    if (hand) hand.rotation.set(-flex, 0, 0)
    return true
  }

  setFingerGrip(side, amount) {
    const hand = this.avatar.bones[`${side}Hand`]
    if (!hand) throw new Error(`Avatar is missing its ${side} hand bone`)
    if (!Number.isFinite(amount) || amount < 0 || amount > 1) {
      throw new Error('Finger grip must be between 0 and 1')
    }
    let frame = this.fingerFrames[side]
    if (!frame || frame.hand !== hand) {
      const { contact, normal } = palmFrame(this.avatar, side)
      const joints = []
      const missing = []
      for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Little']) {
        const proximal = this.avatar.bones[`${side}${finger}Proximal`]
        const distal = this.avatar.bones[`${side}${finger}Distal`]
        if (!proximal || !distal || !proximal.parent || !distal.parent) {
          missing.push(finger)
          continue
        }
        const base = proximal.getWorldPosition(new THREE.Vector3())
        const forward = distal.getWorldPosition(new THREE.Vector3()).sub(base).normalize()
        const axis = forward.clone().cross(normal)
        if (axis.lengthSq() < 1e-12) {
          missing.push(finger)
          continue
        }
        axis.normalize()
        let thumbTwist = 0
        if (finger === 'Thumb') {
          const inward = contact.clone().sub(base)
          inward.addScaledVector(normal, -inward.dot(normal))
          thumbTwist = Math.sign(normal.dot(forward.clone().cross(inward))) * 0.6
        }
        for (const [bone, angle] of [[proximal, 0.5], [distal, 0.85]]) {
          const inverseParent = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert()
          joints.push({
            bone,
            rest: bone.quaternion.clone(),
            axis: axis.clone().applyQuaternion(inverseParent),
            angle,
            twist: bone === proximal ? thumbTwist : 0,
            normal: normal.clone().applyQuaternion(inverseParent),
          })
        }
      }
      if (missing.length) {
        console.warn(`Cannot animate ${side} fingers without usable bones: ${missing.join(', ')}`)
      }
      frame = { hand, joints }
      this.fingerFrames[side] = frame
    }
    for (const joint of frame.joints) {
      const bend = new THREE.Quaternion().setFromAxisAngle(joint.axis, joint.angle * amount)
      joint.bone.quaternion.copy(joint.rest).premultiply(bend)
      if (joint.twist) {
        const twist = new THREE.Quaternion().setFromAxisAngle(joint.normal, joint.twist * amount)
        joint.bone.quaternion.premultiply(twist)
      }
    }
  }

  scheduleFingerGrip(side, target, start, duration) {
    const state = this.fingerGrips[side]
    if (!state || !Number.isFinite(target) || target < 0 || target > 1 ||
        !Number.isFinite(start) || !Number.isFinite(duration) || duration <= 0) {
      throw new Error('Finger grip requires a valid hand, target, start, and positive duration')
    }
    state.pending.push({ target, start, duration })
    state.pending.sort((a, b) => a.start - b.start)
  }

  updateFingerGrip(side, time) {
    const state = this.fingerGrips[side]
    if (!state) throw new Error(`Invalid hand side: ${side}`)
    const advance = at => {
      if (!state.motion) return
      const motion = state.motion
      const progress = THREE.MathUtils.clamp((at - motion.start) / motion.duration, 0, 1)
      state.value = THREE.MathUtils.lerp(motion.from, motion.target, THREE.MathUtils.smoothstep(progress, 0, 1))
      if (progress === 1) state.motion = null
    }
    while (state.pending.length && state.pending[0].start <= time) {
      const next = state.pending.shift()
      advance(next.start)
      state.motion = { ...next, from: state.value }
    }
    advance(time)
    if (Math.abs(state.value - state.applied) > 1e-9) {
      this.setFingerGrip(side, state.value)
      state.applied = state.value
    }
  }

  resetFingerGrip(side) {
    const frame = this.fingerFrames[side]
    if (frame) {
      for (const joint of frame.joints) joint.bone.quaternion.copy(joint.rest)
    }
    this.fingerFrames[side] = undefined
    this.fingerGrips[side] = { value: 0, applied: 0, motion: null, pending: [] }
  }

  setChannels(deltaSeconds) {
    for (const [name, channel] of this.channels) {
      channel.time += deltaSeconds
      const phase = channel.time * channel.speed
      this.setBoneRotation(name, {
        x: channel.x * Math.sin(phase),
        y: channel.y * Math.sin(phase + channel.offset),
        z: channel.z * Math.cos(phase),
      }, 1)
    }
  }

  animateBone(name, amplitudes, speed = 1, offset = 0) {
    this.channels.set(name, { time: 0, speed, offset, ...amplitudes })
  }

  stop(name) {
    this.channels.delete(name)
  }

  update(deltaSeconds) {
    this.setChannels(deltaSeconds)
  }
}
