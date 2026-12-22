import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import './styles.css'
import { createDefaultHumanoid, attachVrmToHumanoid } from './avatar/avatar-definition.js'
import { loadVrm } from './avatar/vrm-loader.js'
import { AnimationEngine } from './animation/animation-engine.js'
import { createPhysicsWorld } from './physics/rapier-world.js'
import { normalizePattern, parseHandSequence } from './notation/mhn.js'
import { BALL_RADIUS } from './constants.js'

const canvas = document.querySelector('#scene')
const form = document.querySelector('#pattern-form')
const patternSummary = document.querySelector('#pattern-summary')
const patternInput = document.querySelector('#pattern')
const handsInput = document.querySelector('#hands')
const forearmYawInput = document.querySelector('#forearm-yaw')
const beatInput = document.querySelector('#beat-duration')
const dwellCatchInput = document.querySelector('#dwell-catch')
const dwellThrowInput = document.querySelector('#dwell-throw')
const status = document.querySelector('#status')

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

const avatar = createDefaultHumanoid()
scene.add(avatar.root)
const animation = new AnimationEngine(avatar)
const queryParams = new URLSearchParams(location.search)
const mhnParam = queryParams.get('mhn')
if (mhnParam !== null) patternInput.value = mhnParam
const vrmUrl = queryParams.get('vrm')
if (vrmUrl) {
  try {
    const vrm = await loadVrm(vrmUrl)
    scene.remove(avatar.root)
    scene.add(vrm.scene)
    avatar.root = vrm.scene
    attachVrmToHumanoid(vrm, avatar)
  } catch (error) {
    console.error(error)
    status.textContent = 'Could not load VRM; using the default humanoid.'
  }
}

const physics = await createPhysicsWorld(scene)
const sideNames = { R: 'right', L: 'left' }
const gravity = 9.81
const preparationFraction = 0.35
const followThroughFraction = 0.2
const returnFraction = 0.25
const neutralPose = { flex: -Math.PI / 2, yaw: 0 }
let forearmYaw = [Math.PI / 9, -Math.PI / 9]

function insideLowPose(hand, beat = 0) {
  return { flex: -0.68, yaw: forearmYaw[beat % forearmYaw.length] }
}

function outsideCatchPose(hand, beat = 0) {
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

function throwPose(hand, beat) {
  return insideLowPose(hand, beat)
}

function catchPose(hand, beat) {
  return outsideCatchPose(hand, beat)
}

function throwFinishPose(hand, beat) {
  return { flex: -2.35, yaw: throwPose(hand, beat).yaw }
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

const currentPoses = { R: copyPose(neutralPose), L: copyPose(neutralPose) }
const armMotions = { R: [], L: [] }
for (const hand of ['R', 'L']) {
  animation.setArmPose(sideNames[hand], currentPoses[hand])
}

function getHandPosition(hand) {
  const bone = avatar.bones[`${sideNames[hand]}Hand`]
  if (!bone) throw new Error(`The avatar is missing its ${hand} hand bone`)
  avatar.root.updateMatrixWorld(true)
  return bone.getWorldPosition(new THREE.Vector3())
}

function sampleHandAnchors() {
  const launch = { right: [], left: [] }
  const catchPositions = { right: [], left: [] }
  for (let yawIndex = 0; yawIndex < forearmYaw.length; yawIndex++) {
    for (const hand of ['R', 'L']) {
      animation.setArmPose(sideNames[hand], outsideCatchPose(hand, yawIndex))
      avatar.root.updateMatrixWorld(true)
      catchPositions[sideNames[hand]][yawIndex] = getHandPosition(hand).toArray()

      animation.setArmPose(sideNames[hand], insideLowPose(hand, yawIndex))
      avatar.root.updateMatrixWorld(true)
      launch[sideNames[hand]][yawIndex] = getHandPosition(hand).toArray()
    }
  }
  for (const hand of ['R', 'L']) {
    animation.setArmPose(sideNames[hand], outsideCatchPose(hand))
  }
  avatar.root.updateMatrixWorld(true)
  currentPoses.R = outsideCatchPose('R')
  currentPoses.L = outsideCatchPose('L')
  return { launchPositions: launch, catchPositions }
}

function updateArmMotion(hand, time) {
  const motions = armMotions[hand]
  while (motions.length > 0) {
    const motion = motions[0]
    if (time < motion.start) break
    const amount = THREE.MathUtils.clamp((time - motion.start) / motion.duration, 0, 1)
    currentPoses[hand] = interpolatePose(motion.from, motion.to, smoothstep(amount))
    if (amount < 1) break
    currentPoses[hand] = copyPose(motion.to)
    motions.shift()
  }
  animation.setArmPose(sideNames[hand], currentPoses[hand])
}

function schedulePreparation(event, beatDuration) {
  const hand = event.hand
  updateArmMotion(hand, event.time)
  armMotions[hand] = [{
    from: copyPose(currentPoses[hand]),
    to: throwPose(hand, event.beat),
    start: event.time,
    duration: beatDuration * preparationFraction,
  }]
}

function scheduleCatchPreparation(event, beatDuration) {
  const hand = event.hand
  updateArmMotion(hand, event.time)
  armMotions[hand] = [{
    from: copyPose(currentPoses[hand]),
    to: catchPose(hand, event.beat),
    start: event.time,
    duration: beatDuration * preparationFraction,
  }]
}

function scheduleThrowMotion(event, beatDuration) {
  const hand = event.hand
  updateArmMotion(hand, event.time)
  const high = throwFinishPose(hand, event.beat)
  armMotions[hand] = [
    {
      from: copyPose(currentPoses[hand]),
      to: high,
      start: event.time,
      duration: beatDuration * followThroughFraction,
    },
    {
      from: high,
      to: catchPose(hand, event.beat),
      start: event.time + beatDuration * followThroughFraction,
      duration: beatDuration * returnFraction,
    },
  ]
}

const balls = new Map()
const ballIdsByColliderHandle = new Map()
const heldByHand = new Map()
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

function clearPlayback() {
  if (worker) worker.terminate()
  worker = undefined
  for (const ball of balls.values()) {
    physics.world.removeRigidBody(ball.body)
    scene.remove(ball.mesh)
    ball.mesh.geometry.dispose()
    ball.mesh.material.dispose()
  }
  balls.clear()
  ballIdsByColliderHandle.clear()
  heldByHand.clear()
  events = []
  generatedThrough = 0
  simulationTime = 0
  ready = false
  collisionError = undefined
  playStatus = ''
  for (const hand of ['R', 'L']) armMotions[hand] = []
}

function startPattern(event) {
  event?.preventDefault()
  clearPlayback()

  try {
    const pattern = normalizePattern(patternInput.value)
    const handSequence = parseHandSequence(handsInput.value)
    forearmYaw = parseForearmYaw(forearmYawInput.value)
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
    playStatus = `Playing ${pattern.throws.join(', ')} · ${pattern.ballCount} balls · ${beatDuration.toFixed(2)} s/beat · dwell [${dwellCatch}, ${dwellThrow}]`
    patternSummary.textContent = `Pattern ${pattern.throws.join(', ')} · ${pattern.ballCount} balls · dwell [${dwellCatch}, ${dwellThrow}]`
    const anchors = sampleHandAnchors()
    worker = new Worker(new URL('./scheduler/precalculation.worker.js', import.meta.url), {
      type: 'module',
    })
    worker.onmessage = messageEvent => {
      const message = messageEvent.data
      if (message.type === 'events') {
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
        status.textContent = `Precalculation failed: ${message.message}`
      }
    }
    worker.onerror = error => {
      ready = false
      status.textContent = `Precalculation worker failed: ${error.message}`
    }
    worker.postMessage({
      type: 'init',
      throws: pattern.throws,
      ballCount: pattern.ballCount,
      handSequence,
      beatDuration,
      dwellCatch,
      dwellThrow,
      ...anchors,
      gravity,
      preparationFraction,
    })
    status.textContent = `Precalculating ${pattern.period * 10} beats...`
  } catch (error) {
    status.textContent = error.message
  }
}

function applyEvent(event) {
  if (event.type === 'prepare') {
    schedulePreparation(event, settings.beatDuration)
    return
  }

  if (event.type === 'prepareCatch') {
    scheduleCatchPreparation(event, settings.beatDuration)
    return
  }

  if (event.type === 'catch') {
    const ball = balls.get(event.ballId)
    if (!ball) throw new Error(`Catch event refers to unknown ball ${event.ballId}`)
    ball.body.setTranslation({ x: event.position[0], y: event.position[1], z: event.position[2] }, true)
    ball.body.setGravityScale(0, true)
    ball.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    const held = heldByHand.get(event.hand) || new Set()
    held.add(event.ballId)
    heldByHand.set(event.hand, held)
    return
  }

  if (event.type === 'throw') {
    let ball = balls.get(event.ballId)
    if (event.spawn) {
      ball = physics.createBall(new THREE.Vector3(...event.from), BALL_RADIUS)
      balls.set(event.ballId, ball)
      ballIdsByColliderHandle.set(ball.colliderHandle, event.ballId)
    }
    if (!ball) throw new Error(`Throw event refers to unknown ball ${event.ballId}`)
    const held = heldByHand.get(event.hand)
    held?.delete(event.ballId)
    if (held?.size === 0) heldByHand.delete(event.hand)

    ball.body.setTranslation({ x: event.from[0], y: event.from[1], z: event.from[2] }, true)
    ball.body.setGravityScale(1, true)
    ball.body.setLinvel(event.velocity, true)
    ball.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    scheduleThrowMotion(event, settings.beatDuration)
  }
}

function updateHeldBalls() {
  for (const [hand, ballIds] of heldByHand) {
    const position = getHandPosition(hand)
    for (const ballId of ballIds) {
      const ball = balls.get(ballId)
      if (!ball) continue
      ball.body.setTranslation(position, true)
    }
  }
}

function advanceSimulation(targetTime) {
  while (simulationTime < targetTime - 1e-9) {
    while (events.length > 0 && events[0].time <= simulationTime + 1e-9) {
      applyEvent(events.shift())
    }
    for (const hand of ['R', 'L']) updateArmMotion(hand, simulationTime)
    updateHeldBalls()

    const nextEventTime = events.length > 0 ? events[0].time : Infinity
    const step = Math.min(
      fixedTimestep,
      targetTime - simulationTime,
      Math.max(0, nextEventTime - simulationTime),
    )
    if (step <= 1e-9) continue
    const collisionEvents = physics.update(step)
    if (!collisionError) {
      for (const collision of collisionEvents) {
        if (!collision.started) continue
        const firstBallId = ballIdsByColliderHandle.get(collision.collider1)
        const secondBallId = ballIdsByColliderHandle.get(collision.collider2)
        if (firstBallId === undefined || secondBallId === undefined) continue
        const ballIds = [firstBallId + 1, secondBallId + 1].sort((a, b) => a - b)
        collisionError = `Collision error: balls ${ballIds[0]} and ${ballIds[1]} overlapped at ${(simulationTime + step).toFixed(2)} s`
        console.error(collisionError)
        status.textContent = collisionError
        break
      }
    }
    simulationTime += step
  }

  while (events.length > 0 && events[0].time <= simulationTime + 1e-9) {
    applyEvent(events.shift())
  }
  for (const hand of ['R', 'L']) updateArmMotion(hand, simulationTime)
  updateHeldBalls()
}

form.addEventListener('submit', startPattern)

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
        advanceSimulation(targetTime)
      } catch (error) {
        console.error(error)
        ready = false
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

  controls.update()
  renderer.render(scene, camera)
}
animate()

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
})

startPattern()
