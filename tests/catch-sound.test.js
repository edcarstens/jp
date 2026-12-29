import test from 'node:test'
import assert from 'node:assert/strict'
import { createCatchSound, scheduleCatchSounds } from '../src/audio/catch-sound.js'

class FakeAudioContext {
  constructor() {
    this.state = 'suspended'
    this.currentTime = 4
    this.sampleRate = 100
    this.destination = {}
    this.sounds = []
    this.gains = []
    this.gainValues = []
    this.noiseSources = []
    this.buffers = []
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
    const times = []
    const values = []
    const gain = {
      gain: {
        setValueAtTime: (value, time) => { times.push(time); values.push(value) },
        exponentialRampToValueAtTime: (value, time) => { times.push(time); values.push(value) },
        setTargetAtTime: (value, time) => { times.push(time); values.push(value) },
      },
      connect() {},
      disconnect() {},
    }
    this.gains.push(times)
    this.gainValues.push(values)
    return gain
  }

  createBuffer(channels, length) {
    const samples = new Float32Array(length)
    const buffer = { getChannelData: () => samples }
    this.buffers.push(buffer)
    return buffer
  }

  createBufferSource() {
    const source = {
      connect() {},
      disconnect() { source.disconnected = true },
      start() { source.started = true },
      stop() { source.stopped = true },
    }
    this.noiseSources.push(source)
    return source
  }
}

test('catch sound is opt-in and follows live enable and disable', async () => {
  const sound = createCatchSound(FakeAudioContext)
  sound.play()
  await sound.setEnabled(true)
  const context = FakeAudioContext.instance
  sound.play(0.5)
  sound.play(0.5)
  assert.equal(context.sounds.length, 2)
  assert.equal(context.sounds[0].startTime, 4)
  assert.ok(context.sounds[0].stopTime - context.sounds[0].startTime <= 0.15 + 1e-9)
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

test('catch tones shorten for fast beats and finish before the next beat', async () => {
  const sound = createCatchSound(FakeAudioContext)
  await sound.setEnabled(true)
  const context = FakeAudioContext.instance
  for (const beatDuration of [0.5, 0.3, 0.05]) sound.play(beatDuration)

  const durations = context.sounds.map(oscillator => oscillator.stopTime - oscillator.startTime)
  for (const [index, duration] of durations.entries()) {
    assert.ok(duration > 0 && duration <= 0.15 + 1e-9)
    assert.ok(duration < [0.5, 0.3, 0.05][index])
    const times = context.gains[index]
    assert.ok(times.every((time, i) => i === 0 || time > times[i - 1]))
    assert.equal(times.at(-1), context.sounds[index].stopTime)
  }
  assert.ok(durations[2] < durations[1])
})

test('background noise is optional, adjustable, and independent of catch sounds', async () => {
  const sound = createCatchSound(FakeAudioContext)
  sound.setNoiseVolume(0.03)
  await sound.setNoiseEnabled(true)
  const context = FakeAudioContext.instance
  const source = context.noiseSources[0]
  assert.equal(source.started, true)
  assert.equal(source.loop, true)
  assert.ok(source.buffer.getChannelData(0).some(sample => sample !== 0))
  assert.equal(context.gainValues[0][0], 0.03)

  await sound.setNoiseEnabled(true)
  assert.equal(context.noiseSources.length, 1)
  sound.setNoiseVolume(0.05)
  assert.equal(context.gainValues[0].at(-1), 0.05)
  assert.throws(() => sound.setNoiseVolume(-0.1), /volume/)
  await sound.setEnabled(true)
  sound.play(0.5)
  sound.stop()
  await sound.setEnabled(false)
  assert.notEqual(source.stopped, true)
  await sound.setNoiseEnabled(false)
  assert.equal(source.stopped, true)
  assert.equal(source.disconnected, true)

  await sound.setNoiseEnabled(true)
  assert.equal(context.noiseSources.length, 2)
  assert.equal(context.buffers.length, 1)
})

test('disabling background noise while audio resumes prevents it from starting', async () => {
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
  const enabling = sound.setNoiseEnabled(true)
  await sound.setNoiseEnabled(false)
  finishResume()
  await enabling
  assert.equal(FakeAudioContext.instance.noiseSources.length, 0)
})

test('background noise activation failures are reported', async () => {
  class FailingAudioContext extends FakeAudioContext {
    async resume() {
      throw new Error('activation failed')
    }
  }
  const sound = createCatchSound(FailingAudioContext)
  await assert.rejects(sound.setNoiseEnabled(true), /activation failed/)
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
