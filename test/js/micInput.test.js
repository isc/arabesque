import { describe, it, expect } from 'vitest'
import { createKeyboard } from '../../public/js/micInput.js'

// What the page makes of the listener's strikes, `owed` being the keys the
// score waits for. The listener knows of a key 80 ms after it was struck.
function keyboard(owed = []) {
  const waiting = new Set(owed)
  const messages = []
  const { strike, release, releaseAll } = createKeyboard({
    isOwed: (midi) => waiting.has(midi),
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
    const heard = keyboard([60])
    heard.likely(60, 1000)
    expect(heard.messages).toEqual([['down', 60, 80]])
  })

  it('counts only once it is sure when nobody asked for the key', () => {
    const heard = keyboard([60])
    heard.likely(61, 1000)
    expect(heard.messages).toEqual([])
    heard.sure(61, 1040)
    expect(heard.messages).toEqual([['down', 61, 80]])
  })

  it('is one strike, likely then sure', () => {
    const heard = keyboard([60])
    heard.likely(60, 1000)
    heard.waiting.clear()
    heard.sure(60, 1060)
    expect(heard.messages).toEqual([['down', 60, 80]])
  })

  it('is no wrong note when it is a key’s own sound coming back', () => {
    const heard = keyboard([60])
    heard.likely(60, 1000)
    heard.waiting.clear()
    heard.sure(60, 1240)
    expect(heard.messages).toHaveLength(1)
  })

  it('lets a key come up before it goes down again', () => {
    const heard = keyboard([60])
    heard.likely(60, 1000)
    heard.likely(60, 1200)
    expect(heard.messages).toEqual([['down', 60, 80], ['up', 60, 0], ['down', 60, 80]])
  })

  it('never takes the page back to the library', () => {
    const heard = keyboard([108])
    heard.sure(108, 1000)
    expect(heard.messages).toEqual([])
  })
})

describe('a key let go', () => {
  it('comes up once, and only if it was down', () => {
    const heard = keyboard([60])
    heard.release(60)
    heard.likely(60, 1000)
    heard.release(60)
    heard.release(60)
    expect(heard.messages).toEqual([['down', 60, 80], ['up', 60, 0]])
  })

  it('is every key still down when the microphone is switched off', () => {
    const heard = keyboard([60, 64])
    heard.likely(60, 1000)
    heard.likely(64, 1000)
    heard.releaseAll()
    expect(heard.messages.slice(2)).toEqual([['up', 60, 0], ['up', 64, 0]])
  })
})
