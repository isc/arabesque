import { describe, it, expect } from 'vitest'
import { keysHeard, keysHeardLate, pianoHeard } from '../../public/js/keysHeard.js'
import { keyHz } from '../../public/js/midi.js'

const RATE = 16000

// Ten seconds of a microphone: `sound(seconds)` is what it hears at each
// moment, and `keys` are played half a second apart from the first second on,
// the keyboard's message reaching the clock when the sound does.
function take(keys, sound) {
  const samples = Float32Array.from({ length: 10 * RATE }, (_, i) => sound(i / RATE))
  const midi = keys.map((key, i) => ({ t: 1000 + 500 * i, data: [144, key, 80] }))
  // Blocks of a tenth of a second, each arriving as it ends.
  const arrivals = Array.from({ length: 100 }, (_, i) => [(i + 1) * 100, ((i + 1) * RATE) / 10])
  return { samples, sampleRate: RATE, arrivals, midi }
}

// Which key sounds at a moment of the take above, each for its half second.
const keyAt = (keys, seconds) => keys[Math.floor((seconds - 1) * 2)]
// A string: its pitch and two partials over it. No key, no sound.
const string = (key, seconds) => (key ? [1, 2, 3].reduce((sum, partial) => sum + Math.sin(2 * Math.PI * keyHz(key) * partial * seconds) / partial, 0) * 0.2 : 0)
// Noise that is the same at every run.
function noise() {
  let seed = 12345
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31 - 0.5) * 0.2
}

const KEYS = [48, 52, 55, 60, 64, 67, 72, 76, 79, 84, 88, 91]

describe('the keys a microphone hears', () => {
  it('hears each key whose string sounds when it is played, the low ones by a partial', () => {
    const heard = keysHeard(take(KEYS, (seconds) => string(keyAt(KEYS, seconds), seconds)))
    expect(heard).toEqual({ keys: 12, heard: 12 })
    expect(pianoHeard(heard)).toBe(true)
  })

  it('hears a key under the ones still sounding and over the room', () => {
    const room = noise()
    const heard = keysHeard(
      take(KEYS, (seconds) => {
        return room() * 0.1 + string(keyAt(KEYS, seconds), seconds) + string(keyAt(KEYS, seconds - 0.5), seconds)
      }),
    )
    expect(heard).toEqual({ keys: 12, heard: 12 })
  })

  it('hears nothing of keys played into headphones: silence, the room, the thump of each key', () => {
    const room = noise()
    const thump = noise()
    for (const sound of [() => 0, room, (seconds) => (seconds >= 1 && (seconds * 2) % 1 < 0.06 ? thump() * 4 : room() * 0.05)]) {
      const heard = keysHeard(take(KEYS, sound))
      expect(heard.keys).toBe(12)
      expect(heard.heard).toBeLessThanOrEqual(1)
      expect(pianoHeard(heard)).toBe(false)
    }
  })

  it('does not take another piano for this one: the keys sounding are not the keys played', () => {
    const others = KEYS.map((key) => key + 6)
    const heard = keysHeard(take(KEYS, (seconds) => string(keyAt(others, seconds), seconds)))
    expect(heard.heard).toBeLessThanOrEqual(1)
  })

  it('hears a piano whose sound reaches the page late, which a take’s never did', async () => {
    const late = take(KEYS, (seconds) => string(keyAt(KEYS, seconds - 0.3), seconds - 0.3))
    expect(pianoHeard(keysHeard(late))).toBe(false)
    const heard = await keysHeardLate(late)
    expect(heard).toMatchObject({ keys: 12, heard: 12 })
    expect(heard.behindMs).toBeGreaterThanOrEqual(200)
    expect(heard.behindMs).toBeLessThanOrEqual(300)
  })

  it('hears nothing more of keys played into headphones for looking later', async () => {
    const room = noise()
    const heard = await keysHeardLate(take(KEYS, room))
    expect(heard.heard).toBeLessThanOrEqual(1)
    expect(pianoHeard(heard)).toBe(false)
  })

  it('says nothing of a piano from too few keys, nor from keys too low to tell', () => {
    const few = keysHeard(take(KEYS.slice(0, 7), () => 0))
    expect(few).toEqual({ keys: 7, heard: 0 })
    expect(pianoHeard(few)).toBe(true)

    const low = keysHeard(take(Array.from({ length: 12 }, (_, i) => 30 + i), () => 0))
    expect(low.keys).toBe(0)
    expect(pianoHeard(low)).toBe(true)
  })

  it('looks at no more than a spread of the keys of a long stretch', () => {
    const many = take(KEYS, () => 0)
    many.midi = Array.from({ length: 400 }, (_, i) => ({ t: 1000 + 20 * i, data: [144, 60 + (i % 12), 80] }))
    expect(keysHeard(many).keys).toBe(48)
  })
})
