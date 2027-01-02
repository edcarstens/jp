import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import './styles.css'
import { createDefaultHumanoid, attachVrmToHumanoid, ballPalmPosition, setShoulderStandPose } from './avatar/avatar-definition.js'
import { loadVrm } from './avatar/vrm-loader.js'
import { AnimationEngine } from './animation/animation-engine.js'
import { createPhysicsWorld } from './physics/rapier-world.js'
import { parseBounceMatrix } from './notation/bounce.js'
import { parseClubRotations } from './notation/club-rotations.js'
import {
  normalizePattern,
  parseHandSequence,
  parseRolePermutations,
} from './notation/mhn.js'
import {
  applyRolePermutationToMovement,
  findRoleBoundarySpeedWarnings,
  jugglerPoseAtBeat,
  resolveJugglerLayout,
} from './scene/juggler-layout.js'
import { createColorPalette } from './visual/color-palette.js'
import { createPlaygroundSlide } from './scene/playground-slide.js'
import { setDefaultCameraView } from './scene/camera.js'
import { createCatchSound, scheduleCatchSounds } from './audio/catch-sound.js'
import { BALL_RADIUS } from './constants.js'
import { openEditor } from './editor/bridge.js'
import { viewerParams } from './editor/model.js'
import {
  clubAngularVelocity,
  clubCenterAtHand,
  clubOrientationAlong,
  clubPassPreparation,
  clubThrowPose,
  interpolateClubCatchOrientation,
  releaseClubOrientation,
} from './props/club.js'

const canvas = document.querySelector('#scene')
const form = document.querySelector('#pattern-form')
const patternSummary = document.querySelector('#pattern-summary')
const patternInput = document.querySelector('#pattern')
const handsInput = document.querySelector('#hands')
const throwHoldsInput = document.querySelector('#throw-holds')
const catchSoundInput = document.querySelector('#catch-sound')
const backgroundNoiseInput = document.querySelector('#background-noise')
const noiseVolumeInput = document.querySelector('#noise-volume')
const noiseVolumeValue = document.querySelector('#noise-volume-value')
const soundLeadInput = document.querySelector('#sound-lead')
const soundLeadValue = document.querySelector('#sound-lead-value')
const forearmYawInput = document.querySelector('#forearm-yaw')
const propTypeInput = document.querySelector('#prop-type')
const clubRotationsInput = document.querySelector('#club-rotations')
const beatInput = document.querySelector('#beat-duration')
const dwellCatchInput = document.querySelector('#dwell-catch')
const dwellThrowInput = document.querySelector('#dwell-throw')
const bounceMatrixInput = document.querySelector('#bounce-matrix')
const bounceRestitutionInput = document.querySelector('#bounce-restitution')
const bounceFrictionInput = document.querySelector('#bounce-friction')
const status = document.querySelector('#status')
const playButton = form.querySelector('button[type="submit"]')

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.shadowMap.enabled = true
renderer.outputColorSpace = THREE.SRGBColorSpace

const scene = new THREE.Scene()
scene.background = new THREE.Color(0x101522)
scene.fog = new THREE.Fog(0x101522, 10, 30)

const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.1, 100)
camera.position.set(0, 3.6, 10)

const controls = new OrbitControls(camera, canvas)
controls.target.set(0, 1.6, 0)
controls.enableDamping = true

scene.add(new THREE.HemisphereLight(0xffedd5, 0x303a50, 2.1))
const keyLight = new THREE.DirectionalLight(0xffe6c2, 3)
keyLight.position.set(-4, 7, 5)
keyLight.castShadow = true
scene.add(keyLight)

const queryParams = new URLSearchParams(location.search)
catchSoundInput.checked = queryParams.get('sound') === '1'
const catchSound = createCatchSound()
catchSound.setNoiseVolume(Number(noiseVolumeInput.value) / 100)
const mhnParam = queryParams.get('mhn')
if (mhnParam !== null) patternInput.value = mhnParam
for (const [name, input] of [
  ['hands', handsInput],
  ['bounce_matrix', bounceMatrixInput],
  ['bounce_restitution', bounceRestitutionInput],
  ['bounce_friction', bounceFrictionInput],
  ['club_rotations', clubRotationsInput],
]) {
  const value = queryParams.get(name)
  if (value !== null) input.value = value
}
const vrmUrl = queryParams.get('vrm')
let jugglerPositionsParam = queryParams.get('juggler_positions')
const rolePermutationsParam = queryParams.get('role_permutations')
const shoulderStandParam = queryParams.get('shoulder_stand')
const slideScene = queryParams.get('scene') === 'slide'
if (slideScene) scene.add(createPlaygroundSlide())
const overheadView = queryParams.get('view') === 'overhead'
const jugglerView = queryParams.get('view') === 'juggler'
if (jugglerView) {
  controls.enabled = false
  camera.fov = 60
  camera.near = 0.05
  camera.updateProjectionMatrix()
}
const propTypeParam = queryParams.get('prop')
if (propTypeParam === 'club' || propTypeParam === 'ball') {
  propTypeInput.value = propTypeParam
}

const physics = await createPhysicsWorld(scene)
const sideNames = { R: 'right', L: 'left' }
const gravity = 9.81
const preparationFraction = 0.35
const followThroughFraction = 0.2
const returnFraction = 0.25
const neutralPose = { flex: -Math.PI / 2, yaw: 0 }
let forearmYaw = [Math.PI / 9, -Math.PI / 9]
let avatarContexts = new Map()
let avatarRequestId = 0
let activeJugglerPositions = {}
let activeJugglerMovement = null
let ballColors = []
let propType = 'ball'
let cameraJuggler = null

function insideLowPose(hand, beat = 0, isPass = false, sameHand = false) {
  if (propType === 'club') return clubThrowPose(hand, isPass, sameHand)
  return { flex: -0.68, yaw: forearmYaw[beat % forearmYaw.length] }
}

function outsideCatchPose(hand, beat = 0) {
  if (propType === 'club') return { flex: neutralPose.flex, yaw: 0 }
  return { flex: neutralPose.flex, yaw: -forearmYaw[beat % forearmYaw.length] }
}

function parseForearmYaw(value) {
  let text = value.trim()
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1)
  const tokens = text.split(',')
  const degrees = tokens.map(token => Number(token.trim()))
  if (
    tokens.length === 0 ||
    tokens.some(token => !token.trim() || /[\[\]]/.test(token)) ||
    !degrees.every(Number.isFinite)
  ) {
    throw new Error('Enter one or more forearm yaw angles in degrees, such as [0, 35, 10]')
  }
  return degrees.map(angle => THREE.MathUtils.degToRad(angle))
}


function throwPose(hand, beat, isPass = false, sameHand = false) {
  return insideLowPose(hand, beat, isPass, sameHand)
}

function catchPose(hand, beat) {
  return outsideCatchPose(hand, beat)
}

function throwFinishPose(hand, beat, isPass = false, sameHand = false) {
  return { flex: -2.35, yaw: throwPose(hand, beat, isPass, sameHand).yaw }
}

function copyPose(pose) {
  return { flex: pose.flex, yaw: pose.yaw }
}

function interpolatePose(from, to, amount) {
  return {
    flex: THREE.MathUtils.lerp(from.flex, to.flex, amount),
    yaw: THREE.MathUtils.lerp(from.yaw, to.yaw, amount),
  }
}

function smoothstep(amount) {
  return amount * amount * (3 - 2 * amount)
}

function createJugglerLabel(name) {
  const labelCanvas = document.createElement('canvas')
  labelCanvas.width = 256
  labelCanvas.height = 96
  const context = labelCanvas.getContext('2d')
  context.fillStyle = '#101522'
  context.fillRect(0, 0, labelCanvas.width, labelCanvas.height)
  context.strokeStyle = '#e7bd75'
  context.lineWidth = 6
  context.strokeRect(3, 3, labelCanvas.width - 6, labelCanvas.height - 6)
  context.fillStyle = '#f3eadb'
  context.font = 'bold 56px system-ui'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(name, labelCanvas.width / 2, labelCanvas.height / 2)

  const texture = new THREE.CanvasTexture(labelCanvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture,
    depthTest: false,
    transparent: true,
  }))
  sprite.position.set(0, 3.15, 0)
  sprite.scale.set(Math.max(0.55, name.length * 0.22), 0.22, 1)
  return sprite
}

function disposeObjectTree(root) {
  const geometries = new Set()
  const materials = new Set()
  const textures = new Set()
  root.traverse(object => {
    if (object.geometry) geometries.add(object.geometry)
    const objectMaterials = Array.isArray(object.material)
      ? object.material
      : [object.material]
    for (const material of objectMaterials) {
      if (!material) continue
      materials.add(material)
      for (const value of Object.values(material)) {
        if (value?.isTexture) textures.add(value)
      }
    }
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) material.dispose()
  for (const texture of textures) texture.dispose()
}

function clearAvatarContexts() {
  cameraJuggler = null
  for (const context of avatarContexts.values()) {
    scene.remove(context.root)
    disposeObjectTree(context.root)
  }
  avatarContexts.clear()
}

function getHandPosition(juggler, hand) {
  const context = avatarContexts.get(juggler)
  if (!context) throw new Error(`No avatar is available for juggler ${juggler}`)
  const bone = context.avatar.bones[`${sideNames[hand]}Hand`]
  if (!bone) throw new Error(`Juggler ${juggler} is missing its ${hand} hand bone`)
  context.root.updateMatrixWorld(true)
  return bone.getWorldPosition(new THREE.Vector3())
}

function getPropHoldPosition(juggler, hand) {
  if (propType !== 'club') return getBallPalmPosition(juggler, hand)
  const position = getHandPosition(juggler, hand)
  return clubCenterAtHand(position, getClubHeldOrientation(juggler, hand, position))
}

function getBallPalmPosition(juggler, hand) {
  const context = avatarContexts.get(juggler)
  if (!context) throw new Error(`No avatar is available for juggler ${juggler}`)
  return ballPalmPosition(context.avatar, sideNames[hand], BALL_RADIUS)
}

function getClubHeldOrientation(juggler, hand, handPosition = getHandPosition(juggler, hand)) {
  const context = avatarContexts.get(juggler)
  const elbow = context.avatar.bones[`${sideNames[hand]}LowerArm`]
  if (!elbow) throw new Error(`Juggler ${juggler} is missing its ${hand} lower arm bone`)
  return clubOrientationAlong(handPosition.clone().sub(elbow.getWorldPosition(new THREE.Vector3())))
}

function getPropLaunchPosition(juggler, hand, isPass = false, sameHand = false) {
  if (propType !== 'club') return getBallPalmPosition(juggler, hand)
  const position = getHandPosition(juggler, hand)
  return clubCenterAtHand(
    position,
    releaseClubOrientation(hand, avatarContexts.get(juggler).root.rotation.y, isPass, sameHand),
  )
}

function sampleHandAnchors() {
  const launchPositions = {}
  const sameHandLaunchPositions = {}
  const passLaunchPositions = {}
  const catchPositions = {}
  for (const [juggler, context] of avatarContexts) {
    launchPositions[juggler] = { right: [], left: [] }
    sameHandLaunchPositions[juggler] = { right: [], left: [] }
    passLaunchPositions[juggler] = { right: [], left: [] }
    catchPositions[juggler] = { right: [], left: [] }
    for (let yawIndex = 0; yawIndex < forearmYaw.length; yawIndex++) {
      for (const hand of ['R', 'L']) {
        const side = sideNames[hand]
        context.animation.setArmPose(side, outsideCatchPose(hand, yawIndex))
        context.root.updateMatrixWorld(true)
        const catchPosition = propType === 'club'
          ? getHandPosition(juggler, hand)
          : getBallPalmPosition(juggler, hand)
        catchPositions[juggler][side][yawIndex] = catchPosition.toArray()

        context.animation.setArmPose(side, insideLowPose(hand, yawIndex))
        context.root.updateMatrixWorld(true)
        launchPositions[juggler][side][yawIndex] = getPropLaunchPosition(juggler, hand).toArray()

        if (propType === 'club') {
          context.animation.setArmPose(side, insideLowPose(hand, yawIndex, false, true))
          context.root.updateMatrixWorld(true)
          sameHandLaunchPositions[juggler][side][yawIndex] = getPropLaunchPosition(
            juggler, hand, false, true,
          ).toArray()

          context.animation.setArmPose(side, insideLowPose(hand, yawIndex, true))
          context.root.updateMatrixWorld(true)
          passLaunchPositions[juggler][side][yawIndex] = getPropLaunchPosition(juggler, hand, true).toArray()
        }
      }
    }
    for (const hand of ['R', 'L']) {
      context.animation.setArmPose(sideNames[hand], outsideCatchPose(hand))
      context.currentPoses[hand] = outsideCatchPose(hand)
    }
    context.root.updateMatrixWorld(true)
  }
  return { launchPositions, sameHandLaunchPositions, passLaunchPositions, catchPositions }
}

function fitCamera(jugglerPositions, movement) {
  if (jugglerView) {
    const context = avatarContexts.values().next().value
    if (!context?.avatar.bones.head) throw new Error('The juggler view requires a head bone')
    cameraJuggler = context
    updateJugglerCamera()
    return
  }
  const positions = movement
    ? movement.poses.flatMap(pose => Object.values(pose.jugglers))
    : Object.values(jugglerPositions)
  const center = positions.reduce((sum, placement) => ({
    x: sum.x + placement.position[0] / positions.length,
    y: sum.y + placement.position[1] / positions.length,
    z: sum.z + placement.position[2] / positions.length,
  }), { x: 0, y: 0, z: 0 })
  const spread = Math.max(...positions.map(placement => Math.hypot(
    placement.position[0] - center.x,
    placement.position[2] - center.z,
  )))
  controls.target.set(center.x, center.y + 1.6, center.z)
  if (overheadView) {
    const verticalHalfFov = THREE.MathUtils.degToRad(camera.fov) / 2
    const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * camera.aspect)
    const distance = Math.max(10, (spread + 1.5) / Math.tan(Math.min(verticalHalfFov, horizontalHalfFov)) * 1.12)
    camera.position.set(center.x, center.y + 1.6 + distance, center.z + 0.01)
    return
  }
  if (slideScene) {
    const verticalHalfFov = THREE.MathUtils.degToRad(36) / 2
    camera.fov = THREE.MathUtils.radToDeg(
      2 * Math.atan(Math.tan(verticalHalfFov) * Math.max(1, 0.65 / camera.aspect)),
    )
    camera.updateProjectionMatrix()
    controls.target.set(0, 3.4, 1.2)
    camera.position.set(9, 10, 16)
    return
  }
  setDefaultCameraView(camera, controls.target, center, spread, positions.length === 1)
}

function updateJugglerCamera() {
  if (!cameraJuggler) return
  const { root, avatar } = cameraJuggler
  root.updateMatrixWorld(true)
  const forward = new THREE.Vector3(Math.sin(root.rotation.y), 0, Math.cos(root.rotation.y))
  const right = new THREE.Vector3(-forward.z, 0, forward.x)
  const head = avatar.bones.head.getWorldPosition(new THREE.Vector3())
  camera.position.copy(head).addScaledVector(forward, -1.8).addScaledVector(right, 0.6)
  camera.position.y += 0.65
  camera.lookAt(head.addScaledVector(forward, 1.5).add(new THREE.Vector3(0, -0.35, 0)))
}

async function createAvatarContexts(jugglers, jugglerPositions, movement, requestId) {
  clearAvatarContexts()
  activeJugglerPositions = jugglerPositions
  activeJugglerMovement = movement
  const contexts = new Map()
  const shirtColors = createColorPalette(jugglers.length, 0.68, 0.44)
  jugglers.forEach((juggler, index) => {
    const avatar = createDefaultHumanoid(shirtColors[index])
    const root = new THREE.Group()
    const placement = jugglerPositions[juggler]
    root.position.fromArray(placement.position)
    root.rotation.y = placement.yaw
    root.add(avatar.root)
    if (!jugglerView || index !== 0) {
      const label = createJugglerLabel(juggler)
      if (shoulderStandParam !== null) label.position.set(1.05, 2.6, 0)
      root.add(label)
    }
    const context = {
      avatar,
      root,
      animation: new AnimationEngine(avatar),
      currentPoses: { R: copyPose(neutralPose), L: copyPose(neutralPose) },
      armMotions: { R: [], L: [] },
    }
    for (const hand of ['R', 'L']) {
      context.animation.setArmPose(sideNames[hand], context.currentPoses[hand])
    }
    scene.add(root)
    contexts.set(juggler, context)
  })
  avatarContexts = contexts

  if (vrmUrl) {
    try {
      const vrms = await Promise.all(jugglers.map(() => loadVrm(vrmUrl)))
      if (requestId !== avatarRequestId) return null
      jugglers.forEach((juggler, index) => {
        const context = avatarContexts.get(juggler)
        const previousRoot = context.avatar.root
        context.root.remove(previousRoot)
        disposeObjectTree(previousRoot)
        context.avatar.root = vrms[index].scene
        context.root.add(context.avatar.root)
        attachVrmToHumanoid(vrms[index], context.avatar)
      })
    } catch (error) {
      console.error(error)
      status.textContent = 'Could not load VRM; using the default humanoids.'
    }
  }

  if (requestId !== avatarRequestId) return null
  if (shoulderStandParam !== null) {
    const upperJuggler = avatarContexts.get(shoulderStandParam)
    if (!upperJuggler) throw new Error('shoulder_stand must name a juggler in the pattern')
    setShoulderStandPose(upperJuggler.avatar)
  }
  fitCamera(jugglerPositions, movement)
  return sampleHandAnchors()
}

function updateJugglerPositions(time) {
  if (!activeJugglerMovement) return
  const beat = time / settings.beatDuration
  for (const [juggler, context] of avatarContexts) {
    const pose = jugglerPoseAtBeat(activeJugglerMovement, juggler, beat)
    context.root.position.fromArray(pose.position)
    context.root.rotation.y = pose.yaw
  }
}

function updateArmMotion(juggler, hand, time) {
  const context = avatarContexts.get(juggler)
  if (!context) throw new Error(`No avatar is available for juggler ${juggler}`)
  const motions = context.armMotions[hand]
  while (motions.length > 0) {
    const motion = motions[0]
    if (time < motion.start) break
    const amount = THREE.MathUtils.clamp((time - motion.start) / motion.duration, 0, 1)
    context.currentPoses[hand] = interpolatePose(motion.from, motion.to, smoothstep(amount))
    if (amount < 1) break
    context.currentPoses[hand] = copyPose(motion.to)
    motions.shift()
  }
  context.animation.setArmPose(sideNames[hand], context.currentPoses[hand])
}

function schedulePreparation(event, beatDuration) {
  const { juggler, hand } = event
  const context = avatarContexts.get(juggler)
  updateArmMotion(juggler, hand, event.time)
  const duration = event.duration ?? beatDuration * preparationFraction
  if (propType === 'club' && event.isPass) {
    context.armMotions[hand] = clubPassPreparation(
      copyPose(context.currentPoses[hand]), hand, event.time, duration,
    )
    return
  }
  context.armMotions[hand] = [{
    from: copyPose(context.currentPoses[hand]),
    to: throwPose(hand, event.beat, event.isPass, event.sameHand),
    start: event.time,
    duration,
  }]
}

function scheduleCatchPreparation(event, beatDuration) {
  const { juggler, hand } = event
  const context = avatarContexts.get(juggler)
  updateArmMotion(juggler, hand, event.time)
  context.armMotions[hand] = [{
    from: copyPose(context.currentPoses[hand]),
    to: catchPose(hand, event.beat),
    start: event.time,
    duration: event.duration ?? beatDuration * preparationFraction,
  }]
}

function scheduleThrowMotion(event, beatDuration) {
  const { juggler, hand } = event
  const context = avatarContexts.get(juggler)
  updateArmMotion(juggler, hand, event.time)
  const high = throwFinishPose(hand, event.beat, event.isPass, event.sameHand)
  context.armMotions[hand] = [
    {
      from: copyPose(context.currentPoses[hand]),
      to: high,
      start: event.time,
      duration: beatDuration * followThroughFraction * (event.motionScale ?? 1),
    },
    {
      from: high,
      to: catchPose(hand, event.beat),
      start: event.time + beatDuration * followThroughFraction * (event.motionScale ?? 1),
      duration: beatDuration * returnFraction * (event.motionScale ?? 1),
    },
  ]
}

const balls = new Map()
const ballIdsByColliderHandle = new Map()
const heldByHand = new Map()
const clubCatchMotions = new Map()
const bounceFlights = new Map()
const scheduledCatchSounds = new Set()
let collisionError
let worker
let settings
let events = []
let generatedThrough = 0
let simulationTime = 0
let ready = false
let lastAdvanceSentAt = 0
let playStatus = ''
const fixedTimestep = 1 / 60
const clubCatchDuration = 0.25
const fingerMotionDuration = 0.12

function handKey(juggler, hand) {
  return `${juggler}:${hand}`
}

function clearPlayback() {
  catchSound.stop()
  scheduledCatchSounds.clear()
  if (worker) worker.terminate()
  worker = undefined
  for (const ball of balls.values()) {
    physics.world.removeRigidBody(ball.body)
    scene.remove(ball.mesh)
    disposeObjectTree(ball.mesh)
  }
  balls.clear()
  ballIdsByColliderHandle.clear()
  heldByHand.clear()
  clubCatchMotions.clear()
  bounceFlights.clear()
  events = []
  generatedThrough = 0
  simulationTime = 0
  ready = false
  collisionError = undefined
  playStatus = ''
  for (const context of avatarContexts.values()) {
    for (const hand of ['R', 'L']) {
      context.armMotions[hand] = []
      context.animation.resetFingerGrip(sideNames[hand])
    }
  }
}

function describePattern(pattern) {
  return pattern.rows
    .map(row => `${row.label}: ${row.throws.map(entry => entry ? `${entry.target}${entry.height}` : '0').join(', ')}`)
    .join(' / ')
}

async function startPattern(event) {
  event?.preventDefault()
  const requestId = ++avatarRequestId
  clearPlayback()

  try {
    let handSequence = handsInput.value.trim()
      ? parseHandSequence(handsInput.value)
      : undefined
    const throwHolds = throwHoldsInput.checked
    const rolePermutation = parseRolePermutations(rolePermutationsParam)
    const pattern = normalizePattern(patternInput.value, handSequence, {
      throwHolds,
      rolePermutation,
    })
    handSequence = pattern.handSequence
    const { positions: jugglerPositions, movement: poseMovement } = resolveJugglerLayout(
      jugglerPositionsParam,
      pattern.jugglers,
    )
    const movement = applyRolePermutationToMovement(poseMovement, pattern)
    forearmYaw = parseForearmYaw(forearmYawInput.value)
    propType = propTypeInput.value
    if (propType !== 'ball' && propType !== 'club') {
      throw new Error('Juggling object must be ball or club')
    }
    const clubRotations = parseClubRotations(clubRotationsInput.value)
    const bounceMatrix = parseBounceMatrix(bounceMatrixInput.value, pattern.rows, pattern.period)
    const hasBounce = bounceMatrix?.some(row => row.some(Boolean))
    if (hasBounce && propType !== 'ball') {
      throw new Error('Bounce throws are supported only for balls')
    }
    const bounceRestitution = Number(bounceRestitutionInput.value)
    const bounceFriction = Number(bounceFrictionInput.value)
    if (hasBounce && (!bounceRestitutionInput.value.trim() || !Number.isFinite(bounceRestitution) ||
        bounceRestitution <= 0 || bounceRestitution > 1)) {
      throw new Error('Bounce restitution must be greater than 0 and at most 1')
    }
    if (hasBounce && (!bounceFrictionInput.value.trim() || !Number.isFinite(bounceFriction) ||
        bounceFriction < 0)) {
      throw new Error('Bounce friction must be a non-negative number')
    }
    const beatDuration = Number(beatInput.value)
    const dwellCatch = Number(dwellCatchInput.value)
    const dwellThrow = Number(dwellThrowInput.value)
    if (!Number.isFinite(beatDuration) || beatDuration < 0.05 || beatDuration > 10) {
      throw new Error('Beat duration must be between 0.05 and 10 seconds')
    }
    if (!Number.isFinite(dwellCatch) || dwellCatch < 0) {
      throw new Error('Catch dwell must be a non-negative number of beats')
    }
    if (!Number.isFinite(dwellThrow) || dwellThrow < 0) {
      throw new Error('Throw dwell must be a non-negative number of beats')
    }

    settings = { pattern, handSequence, beatDuration, dwellCatch, dwellThrow }
    ballColors = createColorPalette(pattern.ballCount, 0.82, 0.58)
    const description = describePattern(pattern)
    playStatus = `Playing ${description} · ${pattern.ballCount} balls · ${beatDuration.toFixed(2)} s/beat · dwell [${dwellCatch}, ${dwellThrow}]`
    const movementWarnings = findRoleBoundarySpeedWarnings(movement, beatDuration)
    if (movementWarnings.length > 0) {
      const details = movementWarnings
        .map(warning => `${warning.juggler} at beat ${warning.beat} (${warning.speed.toFixed(2)} units/s)`)
        .join(', ')
      const movementWarning = `Movement speed warning: ${details} exceeds 2.50 units/s`
      console.warn(movementWarning)
      playStatus = `${playStatus} · ${movementWarning}`
    }
    patternSummary.textContent = `${pattern.jugglers.join(', ')} · ${pattern.ballCount} balls · dwell [${dwellCatch}, ${dwellThrow}]`
    status.textContent = `Preparing ${pattern.jugglers.length} juggler${pattern.jugglers.length === 1 ? '' : 's'}...`
    playButton.disabled = true
    const anchors = await createAvatarContexts(
      pattern.jugglers,
      jugglerPositions,
      movement,
      requestId,
    )
    if (requestId !== avatarRequestId) return

    worker = new Worker(new URL('./scheduler/precalculation.worker.js', import.meta.url), {
      type: 'module',
    })
    worker.onmessage = messageEvent => {
      const message = messageEvent.data
      if (message.type === 'dwellAdjusted') {
        const adjustments = message.adjustments.map(adjustment =>
          `height ${adjustment.height}: [${Number(adjustment.dwellCatch.toPrecision(8))}, ${Number(adjustment.dwellThrow.toPrecision(8))}]`)
        playStatus += ` · adjusted dwell ${adjustments.join('; ')}`
        patternSummary.textContent += ' · dwell adjusted'
      } else if (message.type === 'events') {
        events.push(...message.events)
      } else if (message.type === 'progress') {
        generatedThrough = message.generatedThrough
        if (!collisionError && ready && generatedThrough > simulationTime) {
          status.textContent = playStatus
        }
      } else if (message.type === 'ready') {
        ready = true
        if (!collisionError) status.textContent = playStatus
      } else if (message.type === 'error') {
        ready = false
        catchSound.stop()
        status.textContent = `Precalculation failed: ${message.message || 'Worker reported an unspecified error'}`
      }
    }
    worker.onerror = error => {
      ready = false
      catchSound.stop()
      const message = error.message || error.error?.message || 'Unreported worker exception'
      const location = error.filename ? ` (${error.filename}:${error.lineno || 0})` : ''
      console.error('Precalculation worker failed', error.error || error)
      status.textContent = `Precalculation worker failed: ${message}${location}`
    }
    worker.postMessage({
      type: 'init',
      rows: pattern.rows,
      period: pattern.period,
      ballCount: pattern.ballCount,
      handSequence,
      rolePermutation: pattern.rolePermutation,
      movement,
      beatDuration,
      dwellCatch,
      dwellThrow,
      propType,
      clubRotations,
      bounceMatrix,
      bounceRestitution,
      bounceFriction,
      jugglerPositions,
      ...anchors,
      gravity,
      preparationFraction,
    })
    status.textContent = `Precalculating ${pattern.period * 10} beats...`
  } catch (error) {
    status.textContent = error.message
  } finally {
    if (requestId === avatarRequestId) playButton.disabled = false
  }
}

function applyEvent(event) {
  if (event.type === 'prepare') {
    schedulePreparation(event, settings.beatDuration)
    return
  }

  if (event.type === 'prepareCatch') {
    scheduleCatchPreparation(event, settings.beatDuration)
    if (propType === 'ball') {
      const duration = event.duration ?? settings.beatDuration * preparationFraction
      const catchTime = event.time + duration
      const start = Math.max(event.time, catchTime - fingerMotionDuration)
      avatarContexts.get(event.juggler).animation.scheduleFingerGrip(
        sideNames[event.hand], 1, start, catchTime - start,
      )
    }
    return
  }

  if (event.type === 'catch') {
    const ball = balls.get(event.ballId)
    if (!ball) throw new Error(`Catch event refers to unknown ball ${event.ballId}`)
    scheduledCatchSounds.delete(event)
    bounceFlights.delete(event.ballId)
    ball.body.setTranslation({ x: event.position[0], y: event.position[1], z: event.position[2] }, true)
    ball.body.setGravityScale(0, true)
    ball.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    ball.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    if (propType === 'club') {
      clubCatchMotions.set(event.ballId, {
        rotation: new THREE.Quaternion().copy(ball.body.rotation()),
        start: event.time,
      })
    }
    const key = handKey(event.juggler, event.hand)
    const held = heldByHand.get(key) || new Set()
    held.add(event.ballId)
    heldByHand.set(key, held)
    if (propType === 'ball') {
      avatarContexts.get(event.juggler).animation.scheduleFingerGrip(
        sideNames[event.hand], 1, event.time, fingerMotionDuration,
      )
    }
    return
  }

  if (event.type === 'bounce') {
    const ball = balls.get(event.ballId)
    if (!ball || !bounceFlights.has(event.ballId)) {
      throw new Error(`Bounce event refers to a ball not in a bounce flight: ${event.ballId}`)
    }
    ball.body.setTranslation({ x: event.position[0], y: event.position[1], z: event.position[2] }, true)
    ball.body.setLinvel(event.velocity, true)
    ball.body.setAngvel(event.spin, true)
    ball.marker.visible = Math.hypot(event.spin.x, event.spin.y, event.spin.z) > 1e-9
    bounceFlights.set(event.ballId, { time: event.time, position: event.position, velocity: event.velocity })
    return
  }

  if (event.type === 'hold') {
    let ball = balls.get(event.ballId)
    if (event.spawn) {
      const color = ballColors[event.ballId]
      if (!color) throw new Error(`No color is available for ball ${event.ballId}`)
      ball = propType === 'club'
        ? physics.createClub(getPropHoldPosition(event.juggler, event.hand), color)
        : physics.createBall(getBallPalmPosition(event.juggler, event.hand), BALL_RADIUS, color)
      balls.set(event.ballId, ball)
      ballIdsByColliderHandle.set(ball.colliderHandle, event.ballId)
    }
    if (!ball) throw new Error(`Hold event refers to unknown ball ${event.ballId}`)
    const key = handKey(event.juggler, event.hand)
    const held = heldByHand.get(key) || new Set()
    held.add(event.ballId)
    heldByHand.set(key, held)
    if (propType === 'ball' && event.spawn) {
      avatarContexts.get(event.juggler).animation.scheduleFingerGrip(
        sideNames[event.hand], 1, event.time, fingerMotionDuration,
      )
    }
    if (propType !== 'club' || !clubCatchMotions.has(event.ballId)) {
      ball.body.setTranslation(getPropHoldPosition(event.juggler, event.hand), true)
    }
    ball.body.setGravityScale(0, true)
    ball.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    ball.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    if (propType === 'club' && !clubCatchMotions.has(event.ballId)) {
      ball.body.setRotation(getClubHeldOrientation(event.juggler, event.hand), true)
    }
    return
  }

  if (event.type === 'throw') {
    let ball = balls.get(event.ballId)
    if (event.spawn) {
      const color = ballColors[event.ballId]
      if (!color) throw new Error(`No color is available for ball ${event.ballId}`)
      ball = propType === 'club'
        ? physics.createClub(new THREE.Vector3(...event.from), color)
        : physics.createBall(new THREE.Vector3(...event.from), BALL_RADIUS, color)
      balls.set(event.ballId, ball)
      ballIdsByColliderHandle.set(ball.colliderHandle, event.ballId)
    }
    if (!ball) throw new Error(`Throw event refers to unknown ball ${event.ballId}`)
    const key = handKey(event.juggler, event.hand)
    const held = heldByHand.get(key)
    held?.delete(event.ballId)
    if (held?.size === 0) heldByHand.delete(key)
    if (propType === 'ball' && (!held || held.size === 0)) {
      avatarContexts.get(event.juggler).animation.scheduleFingerGrip(
        sideNames[event.hand], 0, event.time, fingerMotionDuration,
      )
    }
    clubCatchMotions.delete(event.ballId)

    ball.body.setTranslation({ x: event.from[0], y: event.from[1], z: event.from[2] }, true)
    ball.body.setGravityScale(1, true)
    ball.body.setLinvel(event.velocity, true)
    if (propType === 'club') {
      const rotations = event.spinRotations
      const flightTime = event.flightTime ?? 1
      const yaw = avatarContexts.get(event.juggler).root.rotation.y
      ball.body.setRotation(
        releaseClubOrientation(event.hand, yaw, event.isPass, event.sameHand), true,
      )
      ball.body.setAngvel(
        clubAngularVelocity(event.hand, rotations, flightTime, yaw, event.isPass, event.sameHand),
        true,
      )
    } else {
      const spin = event.bounceSpin ?? [0, 0, 0]
      ball.body.setLinearDamping(event.bounceSpin ? 0 : 0.02)
      ball.body.setAngularDamping(event.bounceSpin ? 0 : 0.02)
      ball.body.setAngvel({ x: spin[0], y: spin[1], z: spin[2] }, true)
      ball.marker.visible = Math.hypot(...spin) > 1e-9
      if (event.bounceSpin) {
        bounceFlights.set(event.ballId, { time: event.time, position: event.from, velocity: event.velocity })
      } else {
        bounceFlights.delete(event.ballId)
      }
    }
    scheduleThrowMotion(event, settings.beatDuration)
  }
}

function updateHeldBalls() {
  for (const [key, ballIds] of heldByHand) {
    const [juggler, hand] = key.split(':')
    const handPosition = propType === 'club'
      ? getHandPosition(juggler, hand)
      : getBallPalmPosition(juggler, hand)
    for (const ballId of ballIds) {
      const ball = balls.get(ballId)
      if (!ball) continue
      if (propType === 'club') {
        const target = getClubHeldOrientation(juggler, hand, handPosition)
        const motion = clubCatchMotions.get(ballId)
        const progress = motion ? (simulationTime - motion.start) / clubCatchDuration : 1
        const rotation = motion
          ? interpolateClubCatchOrientation(motion.rotation, target, progress)
          : target
        ball.body.setRotation(rotation, true)
        ball.body.setTranslation(clubCenterAtHand(handPosition, rotation), true)
        if (motion && progress >= 1) clubCatchMotions.delete(ballId)
      } else {
        ball.body.setTranslation(handPosition, true)
      }
    }
  }
}

function advanceSimulation(targetTime) {
  while (simulationTime < targetTime - 1e-9) {
    updateJugglerPositions(simulationTime)
    while (events.length > 0 && events[0].time <= simulationTime + 1e-9) {
      applyEvent(events.shift())
    }
    for (const juggler of avatarContexts.keys()) {
      for (const hand of ['R', 'L']) {
        updateArmMotion(juggler, hand, simulationTime)
        if (propType === 'ball') avatarContexts.get(juggler).animation.updateFingerGrip(sideNames[hand], simulationTime)
      }
    }
    updateHeldBalls()

    const nextEventTime = events.length > 0 ? events[0].time : Infinity
    const step = Math.min(
      fixedTimestep,
      targetTime - simulationTime,
      Math.max(0, nextEventTime - simulationTime),
    )
    if (step <= 1e-9) continue
    const collisionEvents = physics.update(step)
    // Keep scheduled bounce flights on their continuous ballistic segments despite variable physics steps.
    for (const [ballId, flight] of bounceFlights) {
      const elapsed = simulationTime + step - flight.time
      const { position, velocity } = flight
      const body = balls.get(ballId).body
      body.setTranslation({
        x: position[0] + velocity.x * elapsed,
        y: position[1] + velocity.y * elapsed - 0.5 * gravity * elapsed ** 2,
        z: position[2] + velocity.z * elapsed,
      }, true)
      body.setLinvel({ x: velocity.x, y: velocity.y - gravity * elapsed, z: velocity.z }, true)
    }
    if (!collisionError) {
      for (const collision of collisionEvents) {
        if (!collision.started) continue
        const firstBallId = ballIdsByColliderHandle.get(collision.collider1)
        const secondBallId = ballIdsByColliderHandle.get(collision.collider2)
        if (firstBallId === undefined || secondBallId === undefined) continue
        const ballIds = [firstBallId + 1, secondBallId + 1].sort((a, b) => a - b)
        const objectName = propType === 'club' ? 'clubs' : 'balls'
        collisionError = `Collision error: ${objectName} ${ballIds[0]} and ${ballIds[1]} overlapped at ${(simulationTime + step).toFixed(2)} s`
        console.error(collisionError)
        status.textContent = collisionError
        break
      }
    }
    simulationTime += step
  }

  updateJugglerPositions(simulationTime)
  while (events.length > 0 && events[0].time <= simulationTime + 1e-9) {
    applyEvent(events.shift())
  }
  for (const juggler of avatarContexts.keys()) {
    for (const hand of ['R', 'L']) {
      updateArmMotion(juggler, hand, simulationTime)
      if (propType === 'ball') avatarContexts.get(juggler).animation.updateFingerGrip(sideNames[hand], simulationTime)
    }
  }
  updateHeldBalls()
}

form.addEventListener('submit', startPattern)

function enableCatchSound() {
  catchSound.setEnabled(true).catch(error => {
    catchSoundInput.checked = false
    console.error('Could not enable catch sound', error)
    status.textContent = `Could not enable catch sound: ${error.message}`
  })
}

function enableBackgroundNoise() {
  catchSound.setNoiseEnabled(true).catch(error => {
    backgroundNoiseInput.checked = false
    catchSound.setNoiseEnabled(false)
    console.error('Could not enable background noise', error)
    status.textContent = `Could not enable background noise: ${error.message}`
  })
}

catchSoundInput.addEventListener('change', () => {
  if (catchSoundInput.checked) enableCatchSound()
  else {
    catchSound.setEnabled(false)
    scheduledCatchSounds.clear()
  }
})
backgroundNoiseInput.addEventListener('change', () => {
  if (backgroundNoiseInput.checked) enableBackgroundNoise()
  else catchSound.setNoiseEnabled(false)
})
noiseVolumeInput.addEventListener('input', () => {
  const volume = Number(noiseVolumeInput.value)
  noiseVolumeValue.textContent = String(volume)
  catchSound.setNoiseVolume(volume / 100)
})
soundLeadInput.addEventListener('input', () => {
  soundLeadValue.textContent = Number(soundLeadInput.value).toFixed(2)
})
for (const type of ['pointerdown', 'keydown']) {
  document.addEventListener(type, () => {
    if (catchSoundInput.checked) enableCatchSound()
    if (backgroundNoiseInput.checked) enableBackgroundNoise()
  })
}

const clock = new THREE.Clock()
function animate() {
  requestAnimationFrame(animate)
  const delta = Math.min(clock.getDelta(), 0.05)
  const now = performance.now()

  if (worker && now - lastAdvanceSentAt >= 100) {
    worker.postMessage({ type: 'advance', viewerTime: simulationTime })
    lastAdvanceSentAt = now
  }

  if (ready) {
    const targetTime = Math.min(simulationTime + delta, generatedThrough)
    if (targetTime > simulationTime) {
      try {
        scheduleCatchSounds(events, scheduledCatchSounds, {
          targetTime,
          generatedThrough,
          lead: Number(soundLeadInput.value),
          play: () => catchSound.play(settings.beatDuration),
        })
        advanceSimulation(targetTime)
      } catch (error) {
        console.error(error)
        ready = false
        catchSound.stop()
        status.textContent = `Playback stopped: ${error.message}`
      }
    } else if (!collisionError) {
      status.textContent = 'Viewer paused briefly while the next events are precalculated...'
    }
  }

  for (const ball of balls.values()) {
    const position = ball.body.translation()
    ball.mesh.position.set(position.x, position.y, position.z)
    const rotation = ball.body.rotation()
    ball.mesh.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w)
  }

  if (jugglerView) updateJugglerCamera()
  else controls.update()
  renderer.render(scene, camera)
}
animate()

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
  if (Object.keys(activeJugglerPositions).length) {
    fitCamera(activeJugglerPositions, activeJugglerMovement)
  }
})

document.querySelector('#edit-positions').addEventListener('click', () => {
  const params = new URLSearchParams(location.search)
  params.set('mhn', patternInput.value)
  params.set('beat_duration', beatInput.value)
  if (handsInput.value.trim()) params.set('hands', handsInput.value)
  else params.delete('hands')
  if (jugglerPositionsParam !== null) params.set('juggler_positions', jugglerPositionsParam)
  const opened = openEditor(params, positions => {
    jugglerPositionsParam = positions
    const url = new URL(location.href)
    url.search = viewerParams(params, positions)
    history.replaceState(null, '', url)
    startPattern()
  })
  if (!opened) status.textContent = 'Allow pop-ups to open the position editor.'
})

startPattern()
