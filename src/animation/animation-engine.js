export class AnimationEngine {
  constructor(avatar) {
    this.avatar = avatar
    this.channels = new Map()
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
