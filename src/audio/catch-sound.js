export function createCatchSound(AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext) {
  let context
  let enabled = false
  let generation = 0
  let noiseGeneration = 0
  let noiseSource
  let noiseGain
  let noiseBuffer
  let noiseVolume = 0.02
  const oscillators = new Set()

  async function activate(isCurrent) {
    if (!AudioContextClass) throw new Error('Web Audio is not supported by this browser')
    if (!context) context = new AudioContextClass()
    if (context.state !== 'running') {
      try {
        await context.resume()
      } catch (error) {
        if (!isCurrent()) return false
        throw error
      }
    }
    if (!isCurrent()) return false
    if (context.state !== 'running') throw new Error('Audio could not be started')
    return true
  }

  function stop() {
    for (const oscillator of oscillators) oscillator.stop()
    oscillators.clear()
  }

  async function setEnabled(value) {
    if (value && enabled && context.state === 'running') return
    const request = ++generation
    enabled = false
    if (!value) {
      stop()
      return
    }
    if (!await activate(() => request === generation) || request !== generation) return
    enabled = true
  }

  async function setNoiseEnabled(value) {
    if (value && noiseSource && context.state === 'running') return
    const request = ++noiseGeneration
    if (!value) {
      if (noiseSource) {
        noiseSource.stop()
        noiseSource.disconnect()
        noiseGain.disconnect()
        noiseSource = undefined
        noiseGain = undefined
      }
      return
    }
    if (!await activate(() => request === noiseGeneration) || request !== noiseGeneration) return
    if (noiseSource) return
    if (!noiseBuffer) {
      noiseBuffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
      const samples = noiseBuffer.getChannelData(0)
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    }
    const source = context.createBufferSource()
    const gain = context.createGain()
    source.buffer = noiseBuffer
    source.loop = true
    gain.gain.setValueAtTime(noiseVolume, context.currentTime)
    source.connect(gain)
    gain.connect(context.destination)
    source.start()
    noiseSource = source
    noiseGain = gain
  }

  function setNoiseVolume(value) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new Error('Noise volume must be between 0 and 1')
    }
    noiseVolume = value
    if (noiseGain) noiseGain.gain.setTargetAtTime(value, context.currentTime, 0.02)
  }

  function play(beatDuration) {
    if (!enabled || context.state !== 'running') return false
    if (!Number.isFinite(beatDuration) || beatDuration <= 0) {
      throw new Error('Beat duration must be a positive finite number')
    }
    const start = context.currentTime
    const duration = Math.min(0.15, beatDuration * 0.6)
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(520, start)
    oscillator.frequency.exponentialRampToValueAtTime(450, start + duration * 0.5)
    gain.gain.setValueAtTime(0.001, start)
    gain.gain.exponentialRampToValueAtTime(0.08, start + Math.min(0.01, duration * 0.2))
    gain.gain.setValueAtTime(0.08, start + duration * 0.6)
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillators.add(oscillator)
    oscillator.addEventListener('ended', () => oscillators.delete(oscillator), { once: true })
    oscillator.start(start)
    oscillator.stop(start + duration)
    return true
  }

  return { setEnabled, play, stop, setNoiseEnabled, setNoiseVolume }
}

export function scheduleCatchSounds(events, scheduled, { targetTime, generatedThrough, lead, play }) {
  const limit = Math.min(targetTime + lead, generatedThrough)
  for (const event of events) {
    if (event.time > limit) break
    if (event.type !== 'catch' || scheduled.has(event)) continue
    if (play()) scheduled.add(event)
  }
}
