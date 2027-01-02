import { describe, it, expect } from 'vitest'
import { createKeyboard } from '../../public/js/micInput.js'

// What the page makes of the listener's strikes, the score waiting for the
// keys `now`, and `soon` for others. The listener knows of a key 80 ms after
// it was struck.
function keyboard({ now = [], soon = [] } = {}) {
  const waiting = new Set(now)
  const messages = []
  const { strike, release, releaseAll } = createKeyboard({
    due: (midi) => (waiting.has(midi) ? 'now' : soon.includes(midi) ? 'soon' : null),
    onMessage: ([status, midi], lateBy) => messages.push([status === 144 ? 'down' : 'up', midi, lateBy]),
  })
  return {
    waiting,
    messages,
    release: (midi) => release({ midi }),
    releaseAll,
    likely: (midi, heardAtMs) => strike({ midi, sure: false, heardAtMs, knownAtMs: heardAtMs + 80 }),
    sure: (midi, heardAtMs) => strike({ midi, sure: true, heardAtMs, knownAtMs: heardAtMs + 80 }),
  }
}

describe('a strike heard through the microphone', () => {
  it('counts as soon as it is likely when the score is waiting for the key, saying how long ago it was', () => {
    const heard = keyboard({ now: [60] })
    heard.likely(60, 1000)
    expect(heard.messages).toEqual([['down', 60, 80]])
  })

  it('counts only once it is sure when nobody asked for the key', () => {
    const heard = keyboard({ now: [60] })
    heard.likely(61, 1000)
    expect(heard.messages).toEqual([])
    heard.sure(61, 1040)
    expect(heard.messages).toEqual([['down', 61, 80]])
  })

  it('is one strike, likely then sure', () => {
    const heard = keyboard({ now: [60] })
    heard.likely(60, 1000)
    heard.waiting.clear()
    heard.sure(60, 1060)
    expect(heard.messages).toEqual([['down', 60, 80]])
  })

  it('is no wrong note when it is the sound of a key still down, swelling again', () => {
    const heard = keyboard({ now: [60] })
    heard.likely(60, 1000)
    heard.waiting.clear()
    heard.sure(60, 1800)
    expect(heard.messages).toHaveLength(1)
    heard.release(60)
    heard.sure(60, 2600)
    expect(heard.messages.at(-1)).toEqual(['down', 60, 80])
  })

  it('is no wrong note when it is a harmonic of a key just struck', () => {
    const heard = keyboard({ now: [36] })
    heard.likely(36, 1000)
    heard.sure(55, 1040)
    expect(heard.messages).toHaveLength(1)
    heard.sure(55, 1800)
    expect(heard.messages.at(-1)).toEqual(['down', 55, 80])
  })

  it('counts whatever it sounds like when the key belongs to a chord further on', () => {
    const heard = keyboard({ now: [36], soon: [36, 55] })
    heard.likely(36, 1000)
    heard.waiting.clear()
    heard.likely(55, 1040)
    expect(heard.messages).toHaveLength(1)
    heard.sure(55, 1040)
    heard.sure(36, 1300) // the string swelling, the fifth above it struck
    heard.sure(36, 1500)
    expect(heard.messages.filter(([what]) => what === 'down').map(([, midi]) => midi)).toEqual([36, 55, 36])
  })

  it('lets a key come up before it goes down again', () => {
    const heard = keyboard({ now: [60] })
    heard.likely(60, 1000)
    heard.likely(60, 1200)
    expect(heard.messages).toEqual([['down', 60, 80], ['up', 60, 0], ['down', 60, 80]])
  })

  it('never takes the page back to the library', () => {
    const heard = keyboard({ now: [108] })
    heard.sure(108, 1000)
    expect(heard.messages).toEqual([])
  })
})

describe('a key let go', () => {
  it('comes up once, and only if it was down', () => {
    const heard = keyboard({ now: [60] })
    heard.release(60)
    heard.likely(60, 1000)
    heard.release(60)
    heard.release(60)
    expect(heard.messages).toEqual([['down', 60, 80], ['up', 60, 0]])
  })

  it('is every key still down when the microphone is switched off', () => {
    const heard = keyboard({ now: [60, 64] })
    heard.likely(60, 1000)
    heard.likely(64, 1000)
    heard.releaseAll()
    expect(heard.messages.slice(2)).toEqual([['up', 60, 0], ['up', 64, 0]])
  })
})
