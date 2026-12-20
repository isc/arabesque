import { describe, it, expect, beforeEach, vi } from 'vitest'
import { installLocalStorage, installDocument } from './support/browserGlobals.js'
import { decodeCaptureWav } from '../../public/js/captureWav.js'

// The microphone the recorder opens, at 100 samples a second: its blocks are
// pushed by the test, and `opens` holds an opening back until the test lets
// it through.
const microphone = vi.hoisted(() => ({ opened: 0, closed: 0, port: null, opens: Promise.resolve() }))
vi.mock('../../public/js/microphone.js', () => ({
  openMicrophone: async () => {
    microphone.opened++
    await microphone.opens
    microphone.port = {}
    return {
      about: { sampleRate: 100, userAgent: 'a test', settings: { label: 'Fake microphone' } },
      recorder: { port: microphone.port },
      track: {},
      close: async () => void microphone.closed++,
    }
  },
}))

const { createChunker, createSessionCapture, chunkWav, readLog, DAILY_SECONDS, KEEP, LOG_KEY } = await import(
  '../../public/js/sessionCapture.js'
)

const noteOn = (note, timeStamp = performance.now()) => ({ data: Uint8Array.of(144, note, 80), timeStamp })
const noteOff = (note, timeStamp) => ({ data: Uint8Array.of(128, note, 0), timeStamp })
const pedal = (value, timeStamp = performance.now()) => ({ data: Uint8Array.of(176, 64, value), timeStamp })

describe('a session cut into chunks', () => {
  // A clock the test moves: one block of 50 samples at 100 Hz is half a second.
  function chunked({ keep = () => true } = {}) {
    let clock = 1000
    const chunks = []
    const chunker = createChunker({ sampleRate: 100, seconds: 2, now: () => clock, keep, onChunk: (chunk) => chunks.push(chunk) })
    const block = () => {
      clock += 500
      chunker.push(new Float32Array(50).fill(0.25))
    }
    return { chunker, chunks, block }
  }

  it('closes a chunk once it holds its seconds, each message stamped from the chunk’s own start', () => {
    const { chunker, chunks, block } = chunked()
    chunker.midi(noteOn(60, 1200))
    for (let i = 0; i < 4; i++) block()
    chunker.midi(noteOn(64, 3100))
    for (let i = 0; i < 4; i++) block()

    expect(chunks).toHaveLength(2)
    expect(chunks.map((chunk) => chunk.frames)).toEqual([200, 200])
    expect(chunks[0].midi).toEqual([{ t: 200, data: [144, 60, 80] }])
    expect(chunks[1].midi).toEqual([{ t: 100, data: [144, 64, 80] }])
    expect(chunks[0].arrivals).toEqual([[500, 50], [1000, 100], [1500, 150], [2000, 200]])
  })

  it('opens a chunk on the keys and the pedal still down from the one before', () => {
    const { chunker, chunks, block } = chunked()
    chunker.midi(noteOn(60, 1100))
    chunker.midi(noteOn(64, 1150))
    chunker.midi(pedal(127, 1200))
    chunker.midi(noteOff(64, 1300))
    for (let i = 0; i < 8; i++) block()

    expect(chunks[0]).toMatchObject({ held: [], pedal: 0 })
    expect(chunks[1]).toMatchObject({ held: [60], pedal: 127 })
  })

  it('holds none of the sound of a chunk that will not be kept, and still says what was played in it', () => {
    const kept = [false, true]
    const { chunker, chunks, block } = chunked({ keep: () => kept.shift() })
    chunker.midi(noteOn(60, 1200))
    for (let i = 0; i < 4; i++) block()

    expect(chunks[0]).toMatchObject({ kept: false, frames: 200, blocks: [], arrivals: [] })
    expect(chunks[0].midi).toHaveLength(1)
  })

  it('makes of a chunk a file a take’s readers read', async () => {
    const { chunker, chunks, block } = chunked()
    chunker.midi(noteOn(60, 1200))
    for (let i = 0; i < 4; i++) block()

    const wav = chunkWav(chunks[0], { sampleRate: 100, source: 'strings', score: 'scores/a.mxl' })
    const { sampleRate, samples, capture } = decodeCaptureWav(await wav.arrayBuffer())
    expect(sampleRate).toBe(100)
    expect(samples).toHaveLength(200)
    expect(samples[0]).toBeCloseTo(0.25, 4)
    expect(capture).toMatchObject({ kind: 'session', source: 'strings', score: 'scores/a.mxl', held: [], pedal: 0 })
    expect(capture.midi).toEqual([{ t: 200, data: [144, 60, 80] }])
    expect(capture.arrivals).toHaveLength(4)
  })
})

describe('the session recorded', () => {
  let sent
  let page

  beforeEach(() => {
    Object.assign(microphone, { opened: 0, closed: 0, port: null, opens: Promise.resolve() })
    installLocalStorage()
    page = installDocument()
    vi.stubGlobal('window', new EventTarget())
    sent = []
  })

  // `random` draws which minutes are kept; `send` is what the bucket answers.
  const recorder = ({ signedIn = true, random = () => 0, send = async (name, blob) => void sent.push({ name, blob }) } = {}) =>
    createSessionCapture({
      source: 'strings-muted',
      score: () => 'scores/BWV_847.mxl',
      random,
      destination: async () => (signedIn ? send : null),
    })
  const minute = () => microphone.port.onmessage({ data: new Float32Array(6000) })
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0))
  // A minute with a key played in it, once the microphone is open.
  const playedMinute = async (capture) => {
    capture.midi(noteOn(62))
    await settled()
    capture.midi(noteOn(64))
    minute()
    await settled()
  }

  it('opens the microphone on the first key, not before, and sends the minute keys were played in', async () => {
    const capture = recorder()
    capture.midi(pedal(127))
    await settled()
    expect(microphone.opened).toBe(0)

    capture.midi(noteOn(60))
    await settled()
    expect(microphone.opened).toBe(1)

    capture.midi(noteOn(62))
    minute()
    await settled()
    expect(sent).toHaveLength(1)
    expect(sent[0].name).toMatch(/^\d{4}-\d\d-\d\dT[\d-]+Z\.wav$/)
    const { capture: written } = decodeCaptureWav(await sent[0].blob.arrayBuffer())
    expect(written).toMatchObject({ kind: 'session', source: 'strings-muted', score: 'scores/BWV_847.mxl', sampleRate: 100, userAgent: 'a test' })
    expect(written.midi.map((event) => event.data)).toEqual([[144, 62, 80]])
    expect(readLog()).toMatchObject({ seconds: 60, error: null })
  })

  it('sends one minute in three: none the draw left out', async () => {
    const draws = [KEEP, KEEP - 0.01]
    const capture = recorder({ random: () => draws.shift() })
    await playedMinute(capture)
    expect(sent).toHaveLength(0)
    await playedMinute(capture)
    expect(sent).toHaveLength(1)
  })

  it('leaves the microphone alone once the day’s share is sent', async () => {
    localStorage.setItem(LOG_KEY, JSON.stringify({ ...readLog(), seconds: DAILY_SECONDS - 60 }))
    const capture = recorder()
    await playedMinute(capture)
    expect(sent).toHaveLength(1)
    expect(microphone.closed).toBe(1)

    capture.midi(noteOn(60))
    await settled()
    expect(microphone.opened).toBe(1)

    recorder().midi(noteOn(60))
    await settled()
    expect(microphone.opened).toBe(1)
  })

  it('closes the microphone after a minute nobody played in, and opens it again on the next key', async () => {
    const capture = recorder()
    capture.midi(noteOn(60))
    await settled()
    capture.midi(pedal(0))
    minute()
    await settled()
    expect(microphone.closed).toBe(1)
    expect(sent).toHaveLength(0)

    capture.midi(noteOn(60))
    await settled()
    expect(microphone.opened).toBe(2)
  })

  it('closes the microphone when the page is hidden, and does not open it there', async () => {
    const capture = recorder()
    capture.midi(noteOn(60))
    await settled()
    page.setVisibility('hidden')
    expect(microphone.closed).toBe(1)

    capture.midi(noteOn(60))
    await settled()
    expect(microphone.opened).toBe(1)
  })

  it('closes a microphone that was still opening when it was told to stop', async () => {
    let open
    microphone.opens = new Promise((resolve) => (open = resolve))
    const capture = recorder()
    capture.midi(noteOn(60))
    await settled()
    capture.stop()
    open()
    await settled()
    expect(microphone).toMatchObject({ opened: 1, closed: 1 })

    await playedMinute(capture)
    expect(sent).toHaveLength(1)
  })

  it('gives up on a microphone that opens and gives no sound, and says so to the capture page', async () => {
    vi.useFakeTimers()
    try {
      const capture = recorder()
      capture.midi(noteOn(60))
      await vi.advanceTimersByTimeAsync(4000)
      expect(microphone).toMatchObject({ opened: 1, closed: 0 })
      await vi.advanceTimersByTimeAsync(1000)
      expect(microphone).toMatchObject({ opened: 1, closed: 1 })
      expect(readLog().error).toBe('no sound from the microphone')

      capture.midi(noteOn(62))
      await vi.advanceTimersByTimeAsync(0)
      expect(microphone.opened).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves the microphone shut when nobody is signed in, and says so to the capture page', async () => {
    const capture = recorder({ signedIn: false })
    capture.midi(noteOn(60))
    capture.midi(noteOn(62))
    await settled()
    expect(microphone.opened).toBe(0)
    expect(readLog().error).toBe('not signed in')
  })

  it('gives up for the page after two minutes refused in a row, the reason kept for the capture page', async () => {
    const capture = recorder({
      send: async () => {
        throw new Error('new row violates row-level security policy')
      },
    })
    await playedMinute(capture)
    expect(microphone.closed).toBe(0)
    capture.midi(noteOn(64))
    minute()
    await settled()
    expect(microphone.closed).toBe(1)
    expect(readLog()).toMatchObject({ seconds: 0, error: 'new row violates row-level security policy' })

    capture.midi(noteOn(60))
    await settled()
    expect(microphone.opened).toBe(1)
  })
})
