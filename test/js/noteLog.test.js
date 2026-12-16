import { describe, it, expect, beforeEach } from 'vitest'
import { installLocalStorage } from './support/browserGlobals.js'
import { initNoteLog, keepScoreNoteLogs, sessionOfSegment, RETENTION_DAYS, SEGMENT_EVENTS, PENDING_NOTE_LOG_KEY } from '../../public/js/noteLog.js'
import { REINFORCEMENT_WINDOW_SESSIONS } from '../../public/js/reinforcement.js'
import { CLASSIFICATION } from '../../public/js/strictMatching.js'

// A storage that keeps what is written, and a session the page can switch.
function aPage(held = new Map()) {
  const page = { sessionId: 's1', held, saved: () => [...held.values()] }
  const storage = {
    saveNoteLog: async (segment) => held.set(segment.id, structuredClone(segment)),
    addNoteLog: async (segment) => {
      if (held.has(segment.id)) throw Object.assign(new Error('held'), { name: 'ConstraintError' })
      held.set(segment.id, segment)
    },
    deleteNoteLogsBefore: async () => {},
  }
  page.log = initNoteLog({ storage, sessionId: () => page.sessionId })
  return page
}

const note = (fingeringKey) => ({ fingeringKey })

describe('the note log', () => {
  let page
  beforeEach(() => {
    installLocalStorage()
    page = aPage()
  })

  it('writes what the score made of each key, in columns', async () => {
    const { log } = page
    log.keyDown(60, 70, { noteData: note('m1:0:0:0'), measureIndex: 0, wrong: false })
    log.keyDown(63, 40, { noteData: note('m1:0:0:1'), measureIndex: 0, wrong: true })
    log.keyUp(60)
    log.keyDown(64, 55)
    log.pedal(127)
    log.keyDown(62, 66, { noteData: note('m1:0:0:1'), measureIndex: 0, wrong: false })
    await log.flush()

    const [segment] = page.saved()
    expect(segment).toMatchObject({
      id: 's1:0',
      sessionId: 's1',
      keys: ['m1:0:0:0', 'm1:0:0:1'],
      // Opening on the hands ticked: both.
      e: 'hdwuxpd',
      p: [3, 60, 63, 60, 64, 127, 62],
      v: [0, 70, 40, 0, 55, 0, 66],
      n: [-1, 0, 1, -1, -1, -1, 1],
      b: [-1, 0, 0, -1, -1, -1, 0],
    })
    expect(segment.t).toHaveLength(7)
    expect(Date.parse(segment.startedAt)).not.toBeNaN()
    // Free play puts no time against the beat on a key.
    expect(segment.o).toBeUndefined()
  })

  // In codes of its own, which free play's readers pass over (noteLog.js).
  it('writes strict mode’s verdict on each key, and how far from its note’s beat it came', async () => {
    const { log } = page
    const judged = (key, measureIndex, verdict, offsetMs) => ({ noteData: note(key), measureIndex, verdict, offsetMs })
    log.keyUp(60)
    log.strictKeyDown(60, 70, judged('m1:0:0:0', 0, CLASSIFICATION.HIT, 12))
    log.strictKeyDown(62, 64, judged('m1:0:0:1', 0, CLASSIFICATION.OFFTEMPO_LATE, 230))
    log.strictKeyDown(65, 50, judged('m1:0:0:2', 0, 'wrong', -40))
    // A key in a rest: no note was due to put it against.
    log.strictKeyDown(66, 50, { noteData: null, measureIndex: 1, verdict: 'wrong' })
    log.missed({ noteData: { fingeringKey: 'm1:0:0:2', midiNumber: 64 }, measureIndex: 0, verdict: 'missed', offsetMs: 450 })
    log.strictKeyDown(59, 30, judged('m2:0:0:0', 1, CLASSIFICATION.OFFTEMPO_EARLY, -200))
    // Let through: a grace note, a key past the run's end.
    log.strictKeyDown(61, 30, null)
    await log.flush()

    const [segment] = page.saved()
    expect(segment).toMatchObject({
      keys: ['m1:0:0:0', 'm1:0:0:1', 'm1:0:0:2', 'm2:0:0:0'],
      e: 'huDLWWMEx',
      p: [3, 60, 60, 62, 65, 66, 64, 59, 61],
      n: [-1, -1, 0, 1, 2, -1, 2, 3, -1],
      b: [-1, -1, 0, 0, 0, 1, 0, 1, -1],
      // Opened with the first key that has one, the events before it at 0.
      o: [0, 0, 12, 230, -40, 0, 450, -200, 0],
    })
  })

  it('writes nothing while no session is under way', async () => {
    page.sessionId = null
    page.log.keyDown(60, 70)
    await page.log.flush()
    expect(page.saved()).toEqual([])
  })

  it('starts a segment of its own with each session, numbered within it', async () => {
    page.log.keyDown(60, 70)
    page.sessionId = 's2'
    page.log.keyDown(62, 70)
    await page.log.flush()
    page.log.keyDown(64, 70)
    await page.log.flush()
    expect(page.saved().map((s) => [s.id, s.e])).toEqual([['s1:0', 'hx'], ['s2:0', 'hx'], ['s2:1', 'hx']])
    expect(sessionOfSegment('1791987424375-psu0m1s:12')).toBe('1791987424375-psu0m1s')
  })

  it('writes a segment once it is full, and goes on in the next', async () => {
    for (let i = 0; i <= SEGMENT_EVENTS; i++) page.log.keyUp(60)
    await page.log.flush()
    expect(page.saved().map((s) => [s.id, s.e.length])).toEqual([['s1:0', SEGMENT_EVENTS], ['s1:1', 3]])
  })

  // What a traversal was played with: the log says what was ticked, not only
  // what was played (noteLogAnalysis.js).
  it('writes the hands ticked as they change, and at the head of every segment', async () => {
    page.log.keyDown(60, 70)
    page.log.hands({ right: true, left: false })
    page.log.hands({ right: true, left: false })
    page.log.keyDown(62, 70)
    await page.log.flush()
    page.log.keyDown(64, 70)
    await page.log.flush()
    expect(page.saved().map((s) => [s.e, s.p])).toEqual([
      ['hxhx', [3, 60, 1, 62]],
      ['hx', [1, 64]],
    ])
  })

  it('writes block chords as they change, and at the head of every segment while they are on', async () => {
    page.log.keyDown(60, 70)
    page.log.blockChords(true)
    page.log.keyDown(62, 70)
    await page.log.flush()
    page.log.keyDown(64, 70)
    page.log.blockChords(false)
    await page.log.flush()
    page.log.keyDown(65, 70)
    await page.log.flush()
    expect(page.saved().map((s) => [s.e, s.p])).toEqual([
      ['hxcx', [3, 60, 1, 62]],
      ['hcxc', [3, 1, 64, 0]],
      ['hx', [3, 65]],
    ])
  })

  // A continuous pedal sends dozens of values a press.
  it('keeps the pedal from one band to the next, and at both ends', async () => {
    for (const value of [0, 3, 9, 20, 25, 70, 126, 127, 127, 60, 1, 0]) page.log.pedal(value)
    await page.log.flush()
    expect(page.saved()[0].p).toEqual([3, 0, 20, 70, 126, 127, 127, 60, 1, 0])
  })

  it('leaves the segment under way for the next page, which writes it unless it was', async () => {
    page.log.keyDown(60, 70)
    // The way out: kept, and its write started.
    page.log.leave()
    expect(JSON.parse(localStorage.getItem(PENDING_NOTE_LOG_KEY)).e).toBe('hx')

    // The write got there: the next page's copy is the older one, and loses.
    const next = aPage(page.held)
    expect(localStorage.getItem(PENDING_NOTE_LOG_KEY)).toBeNull()
    await next.log.tidy()
    expect(next.saved().map((s) => s.id)).toEqual(['s1:0'])

    // It did not: the next page writes it.
    page.log.keyDown(62, 70)
    page.log.leave()
    page.held.clear()
    const after = aPage(page.held)
    await after.log.tidy()
    expect(after.saved().map((s) => [s.id, s.e])).toEqual([['s1:1', 'hx']])
  })
})

// What a score keeps of its note logs as it opens: its last sessions' — the
// window reinforcement reads — brought down when this device holds nothing of
// them, and no older ones.
describe('keepScoreNoteLogs', () => {
  const DAY = 24 * 60 * 60 * 1000
  // Ended sessions of one score, a day apart from `from` on.
  const sessions = (count, from = Date.now() - 20 * DAY) =>
    Array.from({ length: count }, (_, i) => {
      const startedAt = new Date(from + i * DAY).toISOString()
      return { id: `s${i}`, startedAt, endedAt: startedAt }
    })

  function aStorage(held) {
    const storage = {
      held: new Set(held),
      dropped: [],
      getHeldNoteLogIds: async () => [...storage.held].map((id) => `${id}:0`),
      deleteKeptNoteLogsOfSessions: async (ids) => storage.dropped.push(...ids),
    }
    return storage
  }

  it('brings down the window’s sessions held nowhere here, and drops the kept ones of older sessions', async () => {
    const all = sessions(REINFORCEMENT_WINDOW_SESSIONS + 2)
    const storage = aStorage(['s0', 's5', 's11'])
    const pulled = []

    await keepScoreNoteLogs({ storage, sessions: all, pull: async (ids) => pulled.push(...ids) })

    expect(storage.dropped).toEqual(['s0'])
    expect(pulled.sort()).toEqual(['s10', 's2', 's3', 's4', 's6', 's7', 's8', 's9'])
  })

  it('asks for nothing past the retention, nor for the session under way', async () => {
    const since = Date.now() - RETENTION_DAYS * DAY
    const all = [
      ...sessions(3, since - 2 * DAY + 60 * 1000),
      { id: 'live', startedAt: new Date().toISOString(), endedAt: null },
    ]
    const pulled = []

    await keepScoreNoteLogs({ storage: aStorage([]), sessions: all, pull: async (ids) => pulled.push(...ids) })

    // s2 started just inside the retention; s0 and s1 past it.
    expect(pulled).toEqual(['s2'])
  })
})
