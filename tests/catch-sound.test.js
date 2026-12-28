import test from 'node:test'
import assert from 'node:assert/strict'
import { createCatchSound, scheduleCatchSounds } from '../src/audio/catch-sound.js'

class FakeAudioContext {
  constructor() {
    this.state = 'suspended'
    this.currentTime = 4
    this.destination = {}
    this.sounds = []
    FakeAudioContext.instance = this
  }

  async resume() {
    this.state = 'running'
  }

  createOscillator() {
    const sound = {
      frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect() {},
      addEventListener() {},
      start: time => { sound.startTime = time },
      stop: time => { sound.stopTime = time; sound.stopCalls = (sound.stopCalls || 0) + 1 },
    }
    this.sounds.push(sound)
    return sound
  }

  createGain() {
    return {
      gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect() {},
    }
  }
}

test('catch sound is opt-in and follows live enable and disable', async () => {
  const sound = createCatchSound(FakeAudioContext)
  sound.play()
  await sound.setEnabled(true)
  const context = FakeAudioContext.instance
  sound.play()
  sound.play()
  assert.equal(context.sounds.length, 2)
  assert.equal(context.sounds[0].startTime, 4)
  assert.equal(context.sounds[0].stopTime, 4.5)
  await sound.setEnabled(false)
  sound.play()
  assert.equal(context.sounds.length, 2)
  assert.equal(context.sounds[0].stopCalls, 2)
})

test('disabling while audio resumes prevents subsequent sound', async () => {
  let finishResume
  class DelayedAudioContext extends FakeAudioContext {
    resume() {
      return new Promise(resolve => {
        finishResume = () => {
          this.state = 'running'
          resolve()
        }
      })
    }
  }
  const sound = createCatchSound(DelayedAudioContext)
  const enabling = sound.setEnabled(true)
  await sound.setEnabled(false)
  finishResume()
  await enabling
  sound.play()
  assert.equal(FakeAudioContext.instance.sounds.length, 0)
})

test('audio activation failures are reported', async () => {
  class FailingAudioContext extends FakeAudioContext {
    async resume() {
      throw new Error('activation failed')
    }
  }
  const sound = createCatchSound(FailingAudioContext)
  await assert.rejects(sound.setEnabled(true), /activation failed/)
})

test('sound lead schedules each catch once without passing the precalculated boundary', () => {
  const events = [
    { type: 'throw', time: 1.05 },
    { type: 'catch', time: 1.2, ballId: 0 },
    { type: 'catch', time: 1.2, ballId: 1 },
    { type: 'catch', time: 1.3, ballId: 2 },
  ]
  const scheduled = new Set()
  const sounds = []
  const options = {
    targetTime: 1.05,
    generatedThrough: 1.2,
    lead: 0.2,
    play: () => { sounds.push('sound'); return true },
  }
  scheduleCatchSounds(events, scheduled, { ...options, targetTime: 0.99 })
  assert.equal(sounds.length, 0)
  scheduleCatchSounds(events, scheduled, options)
  scheduleCatchSounds(events, scheduled, options)
  assert.equal(sounds.length, 2)
  assert.deepEqual([...scheduled], events.slice(1, 3))

  scheduleCatchSounds(events, scheduled, {
    ...options,
    targetTime: 1.15,
    generatedThrough: 1.3,
  })
  assert.equal(sounds.length, 3)
})

test('disabled sound leaves catches available for later scheduling', () => {
  const event = { type: 'catch', time: 1 }
  const scheduled = new Set()
  const options = { targetTime: 1, generatedThrough: 1, lead: 0 }
  scheduleCatchSounds([event], scheduled, { ...options, play: () => false })
  assert.equal(scheduled.size, 0)
  scheduleCatchSounds([event], scheduled, { ...options, play: () => true })
  assert.equal(scheduled.has(event), true)
})
