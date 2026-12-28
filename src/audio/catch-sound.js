export function createCatchSound(AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext) {
  let context
  let enabled = false
  let generation = 0
  const oscillators = new Set()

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
    if (!AudioContextClass) throw new Error('Web Audio is not supported by this browser')
    if (!context) context = new AudioContextClass()
    if (context.state !== 'running') {
      try {
        await context.resume()
      } catch (error) {
        if (request !== generation) return
        throw error
      }
    }
    if (request !== generation) return
    if (context.state !== 'running') throw new Error('Audio could not be started')
    enabled = true
  }

  function play() {
    if (!enabled || context.state !== 'running') return false
    const start = context.currentTime
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(520, start)
    oscillator.frequency.exponentialRampToValueAtTime(450, start + 0.08)
    gain.gain.setValueAtTime(0.001, start)
    gain.gain.exponentialRampToValueAtTime(0.08, start + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.06, start + 0.3)
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.5)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillators.add(oscillator)
    oscillator.addEventListener('ended', () => oscillators.delete(oscillator), { once: true })
    oscillator.start(start)
    oscillator.stop(start + 0.5)
    return true
  }

  return { setEnabled, play, stop }
}

export function scheduleCatchSounds(events, scheduled, { targetTime, generatedThrough, lead, play }) {
  const limit = Math.min(targetTime + lead, generatedThrough)
  for (const event of events) {
    if (event.time > limit) break
    if (event.type !== 'catch' || scheduled.has(event)) continue
    if (play()) scheduled.add(event)
  }
}
