import * as THREE from 'three'

const PALM_THICKNESS = 0.055
const warnedMissingFingers = new WeakSet()

export const HUMANOID_BONE_NAMES = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'leftUpperArm', 'leftLowerArm', 'leftHand',
  'rightUpperArm', 'rightLowerArm', 'rightHand',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot',
  'rightUpperLeg', 'rightLowerLeg', 'rightFoot',
  'leftThumbProximal', 'leftThumbDistal',
  'leftIndexProximal', 'leftIndexDistal',
  'leftMiddleProximal', 'leftMiddleDistal',
  'leftRingProximal', 'leftRingDistal',
  'leftLittleProximal', 'leftLittleDistal',
  'rightThumbProximal', 'rightThumbDistal',
  'rightIndexProximal', 'rightIndexDistal',
  'rightMiddleProximal', 'rightMiddleDistal',
  'rightRingProximal', 'rightRingDistal',
  'rightLittleProximal', 'rightLittleDistal',
]

function bone(name, position, parent = null) {
  const result = new THREE.Bone()
  result.name = name
  result.position.copy(position)
  if (parent) parent.add(result)
  return result
}

function addSegmentMesh(joint, length, width, material) {
  const mesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(width, length, 6, 12),
    material,
  )
  mesh.position.y = -length * 0.5
  joint.add(mesh)
}

function segment(parent, name, length, width, material, position = new THREE.Vector3()) {
  const joint = bone(name, position, parent)
  addSegmentMesh(joint, length, width, material)
  return joint
}

export function createDefaultHumanoid(shirtColor = 0x246775) {
  const root = new THREE.Group()
  root.name = 'defaultHumanoid'

  const skin = new THREE.MeshStandardMaterial({ color: 0xd9a17f, roughness: 0.82 })
  const clothes = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.72 })
  const pants = new THREE.MeshStandardMaterial({ color: 0x283449, roughness: 0.9 })

  const hips = bone('hips', new THREE.Vector3(0, 1.08, 0))
  root.add(hips)
  const spine = segment(hips, 'spine', 0.38, 0.22, clothes, new THREE.Vector3(0, 0.22, 0))
  const chest = segment(spine, 'chest', 0.32, 0.34, clothes, new THREE.Vector3(0, 0.38, 0))
  const neck = bone('neck', new THREE.Vector3(0, 0.36, 0), chest)
  const head = bone('head', new THREE.Vector3(0, 0.28, 0), neck)

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 16), skin)
  headMesh.scale.set(0.9, 1.08, 0.9)
  head.add(headMesh)

  for (const side of ['left', 'right']) {
    const sign = side === 'left' ? 1 : -1
    const shoulder = segment(chest, `${side}UpperArm`, 0.42, 0.11, clothes, new THREE.Vector3(sign * 0.38, 0.24, 0.2))
    const elbow = segment(shoulder, `${side}LowerArm`, 0.38, 0.09, skin, new THREE.Vector3(0, -0.42, 0))
    elbow.rotation.order = 'YXZ'
    elbow.rotation.x = -Math.PI / 2
    const hand = bone(`${side}Hand`, new THREE.Vector3(0, -0.38, 0), elbow)
    hand.rotation.x = Math.PI / 2

    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.17, PALM_THICKNESS, 0.2), skin)
    palm.position.z = 0.08
    hand.add(palm)

    for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Little']) {
      const fingerIndex = ['Index', 'Middle', 'Ring', 'Little'].indexOf(finger)
      const fingerX = finger === 'Thumb' ? sign * 0.1 : (fingerIndex - 1.5) * 0.045
      const proximal = bone(`${side}${finger}Proximal`, new THREE.Vector3(fingerX, 0, 0.16), hand)
      proximal.rotation.x = -Math.PI / 2
      addSegmentMesh(proximal, 0.09, 0.025, skin)
      segment(proximal, `${side}${finger}Distal`, 0.09, 0.025, skin, new THREE.Vector3(0, -0.09, 0))
    }
  }

  for (const side of ['left', 'right']) {
    const sign = side === 'left' ? 1 : -1
    const thigh = segment(hips, `${side}UpperLeg`, 0.48, 0.15, pants, new THREE.Vector3(sign * 0.2, -0.12, 0))
    const shin = segment(thigh, `${side}LowerLeg`, 0.46, 0.115, pants, new THREE.Vector3(0, -0.48, 0))
    const foot = bone(`${side}Foot`, new THREE.Vector3(0, -0.46, 0.08), shin)
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.38), pants)
    shoe.position.z = 0.12
    foot.add(shoe)
  }

  root.updateMatrixWorld(true)
  return {
    root,
    bones: Object.fromEntries(HUMANOID_BONE_NAMES.map(name => [name, root.getObjectByName(name)])),
  }
}

export function palmFrame(avatar, side) {
  const hand = avatar.bones[`${side}Hand`]
  if (!hand) throw new Error(`Avatar is missing its ${side} hand bone`)
  hand.updateWorldMatrix(true, true)
  const wrist = hand.getWorldPosition(new THREE.Vector3())
  const fingers = ['Index', 'Middle', 'Ring', 'Little']
    .map(name => avatar.bones[`${side}${name}Proximal`])
    .filter(Boolean)
    .map(bone => bone.getWorldPosition(new THREE.Vector3()))
  let alongPalm
  if (fingers.length) {
    const knuckles = fingers.reduce((sum, point) => sum.add(point), new THREE.Vector3())
      .multiplyScalar(1 / fingers.length)
    alongPalm = knuckles.sub(wrist)
  } else {
    const elbow = avatar.bones[`${side}LowerArm`]
    if (!elbow) throw new Error(`Avatar is missing its ${side} lower arm bone`)
    if (!warnedMissingFingers.has(hand)) {
      console.warn(`Avatar is missing ${side} finger bones; estimating the ball palm position from the forearm`)
      warnedMissingFingers.add(hand)
    }
    alongPalm = wrist.clone().sub(elbow.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.42)
  }
  const up = new THREE.Vector3(0, 1, 0).transformDirection(hand.matrixWorld)
  const normal = fingers.length > 1
    ? new THREE.Vector3().crossVectors(alongPalm, fingers[fingers.length - 1].clone().sub(fingers[0]))
    : new THREE.Vector3()
  if (normal.lengthSq() < 1e-12) normal.copy(up)
  else {
    normal.normalize()
    if (normal.dot(up) < 0) normal.negate()
  }
  const middle = avatar.bones[`${side}MiddleProximal`]
  const contact = middle
    ? middle.getWorldPosition(new THREE.Vector3())
    : wrist.add(alongPalm)
  return { contact, normal }
}

export function ballPalmPosition(avatar, side, radius) {
  const { contact, normal } = palmFrame(avatar, side)
  return contact.addScaledVector(normal, radius + PALM_THICKNESS / 2)
}

export function setShoulderStandPose(avatar) {
  const left = avatar.bones.leftUpperLeg
  const right = avatar.bones.rightUpperLeg
  if (!left || !right) throw new Error('Shoulder stand requires both upper leg bones')
  left.rotation.z += Math.PI / 12
  right.rotation.z -= Math.PI / 12
}

export function attachVrmToHumanoid(vrm, avatarDefinition) {
  if (!vrm?.humanoid) return false

  const sourceNames = {
    hips: 'hips',
    spine: 'spine',
    chest: 'chest',
    neck: 'neck',
    head: 'head',
    leftUpperArm: 'leftUpperArm',
    leftLowerArm: 'leftLowerArm',
    leftHand: 'leftHand',
    rightUpperArm: 'rightUpperArm',
    rightLowerArm: 'rightLowerArm',
    rightHand: 'rightHand',
    leftUpperLeg: 'leftUpperLeg',
    leftLowerLeg: 'leftLowerLeg',
    leftFoot: 'leftFoot',
    rightUpperLeg: 'rightUpperLeg',
    rightLowerLeg: 'rightLowerLeg',
    rightFoot: 'rightFoot',
  }

  for (const [name, vrmName] of Object.entries(sourceNames)) {
    avatarDefinition.bones[name] = vrm.humanoid.getNormalizedBoneNode(vrmName)
  }
  for (const side of ['left', 'right']) {
    for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Little']) {
      for (const joint of ['Proximal', 'Distal']) {
        const name = `${side}${finger}${joint}`
        avatarDefinition.bones[name] = vrm.humanoid.getNormalizedBoneNode(name)
      }
    }
  }
  return true
}
