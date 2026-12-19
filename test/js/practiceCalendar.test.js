import { describe, it, expect, beforeEach, vi } from 'vitest'
import 'fake-indexeddb/auto'
import { initPracticeTracker } from '../../public/js/practiceTracker.js'
import { LEVELS, levelFor, practiceMonths, practiceStreaks, practiceYearStats } from '../../public/js/practiceJournal.js'
import { shiftDayKey } from '../../public/js/days.js'
import { initStorage } from '../../public/js/storage.js'

// A session whose measures make `minutes` of continuous playing on `date`.
function sessionOn(date, minutes, { id = date, scoreId = '/scores/a.xml', completed = false } = {}) {
  const start = new Date(`${date}T19:00:00`)
  const durationMs = minutes * 60 * 1000
  return {
    id,
    scoreId,
    totalMeasures: 1,
    mode: 'free',
    startedAt: start.toISOString(),
    playthroughStartedAt: start.toISOString(),
    completedAt: completed ? new Date(start.getTime() + durationMs).toISOString() : null,
    endedAt: new Date(start.getTime() + durationMs).toISOString(),
    measures: [
      { sourceMeasureIndex: 0, attempts: [{ startedAt: start.toISOString(), durationMs, wrongNotes: 0, clean: true }] },
    ],
  }
}

describe('practice calendar', () => {
  let tracker
  let storage

  beforeEach(async () => {
    indexedDB = new IDBFactory()
    storage = initStorage()
    tracker = initPracticeTracker(storage)
    await tracker.init()
  })

  describe('getPracticeCalendar', () => {
    it('totals a day across its sessions and scores', async () => {
      await storage.saveSession(sessionOn('2026-03-04', 10, { id: 'a' }))
      await storage.saveSession(sessionOn('2026-03-04', 5, { id: 'b', scoreId: '/scores/b.xml', completed: true }))
      await storage.saveSession(sessionOn('2026-03-06', 20, { id: 'c' }))

      const calendar = await tracker.getPracticeCalendar()

      expect(calendar.get('2026-03-04')).toEqual({
        practiceTimeMs: 15 * 60 * 1000,
        timesPlayedInFull: 1,
        scores: new Map([
          ['/scores/a.xml', { practiceTimeMs: 10 * 60 * 1000, timesPlayedInFull: 0 }],
          ['/scores/b.xml', { practiceTimeMs: 5 * 60 * 1000, timesPlayedInFull: 1 }],
        ]),
      })
      expect(calendar.get('2026-03-06').practiceTimeMs).toBe(20 * 60 * 1000)
    })

    it('leaves days with no practice out entirely', async () => {
      await storage.saveSession(sessionOn('2026-03-04', 10))

      const calendar = await tracker.getPracticeCalendar()

      expect(calendar.size).toBe(1)
      expect(calendar.has('2026-03-05')).toBe(false)
    })

    it('keys a late-night session to the day it was played, not to the UTC day', async () => {
      // 00:30 local: a UTC-based key would file this under the previous day in
      // any timezone ahead of UTC.
      const start = new Date('2026-03-04T00:30:00')
      await storage.saveSession({
        ...sessionOn('2026-03-04', 10),
        startedAt: start.toISOString(),
      })

      const calendar = await tracker.getPracticeCalendar()

      expect([...calendar.keys()]).toEqual(['2026-03-04'])
    })

    it('reads the whole history in a single pass over the store', async () => {
      for (const day of ['2026-03-01', '2026-03-02', '2026-03-03']) {
        await storage.saveSession(sessionOn(day, 10))
      }

      let reads = 0
      const getSessions = storage.getSessions.bind(storage)
      storage.getSessions = (...args) => {
        reads++
        return getSessions(...args)
      }
      const calendar = await tracker.getPracticeCalendar()
      storage.getSessions = getSessions

      expect(calendar.size).toBe(3)
      expect(reads).toBe(1)
    })
  })

  describe('practiceYearStats', () => {
    it('totals only the days of the year asked for', async () => {
      await storage.saveSession(sessionOn('2025-12-31', 10, { id: 'a', completed: true }))
      await storage.saveSession(sessionOn('2026-01-01', 20, { id: 'b', completed: true }))
      await storage.saveSession(sessionOn('2026-06-15', 30, { id: 'c' }))

      const calendar = await tracker.getPracticeCalendar()

      expect(practiceYearStats(calendar, 2026)).toEqual({
        days: 2,
        practiceTimeMs: 50 * 60 * 1000,
        playthroughs: 1,
      })
      expect(practiceYearStats(calendar, 2024)).toEqual({ days: 0, practiceTimeMs: 0, playthroughs: 0 })
    })
  })

  describe('practiceMonths', () => {
    const minutes = (n) => n * 60 * 1000
    const pieces = new Map([
      ['scores/nocturne.mxl', { key: 'scores/nocturne.mxl', scoreTitle: 'Nocturne', composer: 'Chopin' }],
      ['scores/prelude.mxl', { key: 'scores/prelude.mxl', scoreTitle: 'Prélude', composer: 'Bach' }],
      ['scores/hanon-1.mxl', { key: 'scores/hanon-1.mxl', scoreTitle: 'Le Pianiste virtuose', composer: 'Hanon' }],
      ['scores/hanon-2.mxl', { key: 'scores/hanon-1.mxl', scoreTitle: 'Le Pianiste virtuose', composer: 'Hanon' }],
    ])

    async function monthsOf(sessions, year = 2026) {
      for (const [index, [date, mins, scoreId, completed = false]] of sessions.entries()) {
        await storage.saveSession(sessionOn(date, mins, { id: `s${index}`, scoreId, completed }))
      }
      return practiceMonths(await tracker.getPracticeCalendar(), year, pieces)
    }

    it("totals each month of the year asked for, the latest first, and leaves the empty ones out", async () => {
      const months = await monthsOf([
        ['2025-12-31', 50, 'scores/nocturne.mxl'],
        ['2026-01-05', 10, 'scores/nocturne.mxl'],
        ['2026-01-05', 15, 'scores/prelude.mxl'],
        ['2026-01-20', 5, 'scores/nocturne.mxl'],
        ['2026-03-02', 30, 'scores/prelude.mxl'],
      ])

      expect(months.map(({ month, practiceTimeMs, days }) => [month, practiceTimeMs, days])).toEqual([
        ['2026-03', minutes(30), 1],
        ['2026-01', minutes(30), 2],
      ])
    })

    it('lists the pieces of a month, the most played first, with their days and full runs', async () => {
      const [january] = await monthsOf([
        ['2026-01-05', 10, 'scores/nocturne.mxl', true],
        ['2026-01-06', 8, 'scores/nocturne.mxl', true],
        ['2026-01-06', 30, 'scores/prelude.mxl'],
        ['2026-01-20', 5, 'scores/nocturne.mxl'],
      ])

      expect(january.pieces).toEqual([
        { key: 'scores/prelude.mxl', scoreId: 'scores/prelude.mxl', scoreTitle: 'Prélude', composer: 'Bach',
          practiceTimeMs: minutes(30), days: 1, timesPlayedInFull: 0 },
        { key: 'scores/nocturne.mxl', scoreId: 'scores/nocturne.mxl', scoreTitle: 'Nocturne', composer: 'Chopin',
          practiceTimeMs: minutes(23), days: 3, timesPlayedInFull: 2 },
      ])
    })

    it('works the parts of a collection as one piece, opened on the part played last', async () => {
      const [january] = await monthsOf([
        ['2026-01-05', 10, 'scores/hanon-1.mxl', true],
        ['2026-01-05', 5, 'scores/hanon-2.mxl'],
        ['2026-01-09', 5, 'scores/hanon-2.mxl', true],
        ['2026-01-12', 4, 'scores/hanon-1.mxl'],
        ['2026-01-14', 6, 'scores/hanon-2.mxl'],
      ])

      expect(january.pieces).toEqual([
        // Two exercises on the 5th are one day of the collection.
        { key: 'scores/hanon-1.mxl', scoreId: 'scores/hanon-2.mxl', scoreTitle: 'Le Pianiste virtuose', composer: 'Hanon',
          practiceTimeMs: minutes(30), days: 4, timesPlayedInFull: 2 },
      ])
    })

    it('keeps a score it has no name for, untitled, as the journal does', async () => {
      const [january] = await monthsOf([['2026-01-05', 10, '/scores/uploaded.xml']])

      expect(january.pieces).toMatchObject([{ key: '/scores/uploaded.xml', scoreId: '/scores/uploaded.xml', scoreTitle: null, composer: null }])
    })
  })

  // The catalog is read once per module: a fresh one per test.
  describe('getPieces', () => {
    it('names a listed score as the catalog does, files a part under its collection, and names the rest by their row', async () => {
      vi.resetModules()
      vi.stubGlobal('fetch', async () => ({
        json: async () => ({
          baseUrl: 'scores/',
          scores: [
            { title: 'Swan Lake', composer: 'Tchaikovsky', file: 'swan.mxl' },
            { title: 'Le Pianiste virtuose', composer: 'Hanon', parts: [{ title: 'Exercice 1', file: 'hanon-1.mxl' }, { title: 'Exercice 2', file: 'hanon-2.mxl' }] },
          ],
        }),
      }))
      const { initPracticeTracker: freshTracker } = await import('../../public/js/practiceTracker.js')
      for (const [index, scoreId] of ['scores/swan.mxl', 'scores/hanon-2.mxl', '/scores/uploaded.xml', '/scores/gone.xml'].entries()) {
        await storage.saveSession(sessionOn('2026-03-04', 10, { id: `s${index}`, scoreId }))
      }
      await storage.saveAggregate({ scoreId: '/scores/uploaded.xml', scoreTitle: 'My piece', composer: 'Me' })
      const fresh = freshTracker(storage)

      const pieces = await fresh.getPieces(await fresh.getPracticeCalendar())

      // A file named nowhere is left to practiceMonths, which keeps it untitled.
      expect(pieces).toEqual(new Map([
        ['scores/swan.mxl', { key: 'scores/swan.mxl', scoreTitle: 'Swan Lake', composer: 'Tchaikovsky' }],
        ['scores/hanon-2.mxl', { key: 'scores/hanon-1.mxl', scoreTitle: 'Le Pianiste virtuose', composer: 'Hanon' }],
        ['/scores/uploaded.xml', { key: '/scores/uploaded.xml', scoreTitle: 'My piece', composer: 'Me' }],
      ]))
    })
  })

  describe('practiceStreaks', () => {
    const today = new Date('2026-03-10T21:00:00')

    it('counts the run ending today', () => {
      const days = ['2026-03-08', '2026-03-09', '2026-03-10']
      expect(practiceStreaks(days, today)).toEqual({ current: 3, longest: 3 })
    })

    it("keeps yesterday's run alive while today is still playable", () => {
      const days = ['2026-03-08', '2026-03-09']
      expect(practiceStreaks(days, today).current).toBe(2)
    })

    it('breaks the current run once a whole day has been missed', () => {
      const days = ['2026-03-07', '2026-03-08']
      expect(practiceStreaks(days, today).current).toBe(0)
    })

    it('finds the longest run anywhere in the history', () => {
      const days = ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-02-01', '2026-03-10']
      expect(practiceStreaks(days, today)).toEqual({ current: 1, longest: 4 })
    })

    it('reports nothing on an empty history', () => {
      expect(practiceStreaks([], today)).toEqual({ current: 0, longest: 0 })
    })

    it('runs across month and year boundaries', () => {
      const days = ['2025-12-30', '2025-12-31', '2026-01-01']
      expect(practiceStreaks(days, new Date('2026-01-01T21:00:00'))).toEqual({ current: 3, longest: 3 })
    })
  })

  describe('shiftDayKey', () => {
    it('crosses a month end and a leap day', () => {
      expect(shiftDayKey('2026-01-31', 1)).toBe('2026-02-01')
      expect(shiftDayKey('2024-03-01', -1)).toBe('2024-02-29')
    })
  })

  describe('levelFor', () => {
    const minutes = (n) => n * 60 * 1000

    it('leaves a day with no practice at level 0', () => {
      expect(levelFor(0)).toBe(0)
      expect(levelFor(undefined)).toBe(0)
    })

    it('deepens with the time played', () => {
      expect(levelFor(minutes(5))).toBe(1)
      expect(levelFor(minutes(10))).toBe(2)
      expect(levelFor(minutes(29))).toBe(2)
      expect(levelFor(minutes(30))).toBe(3)
      expect(levelFor(minutes(60))).toBe(4)
      expect(levelFor(minutes(300))).toBe(4)
    })

    it('has the legend show every level a day can be painted in', () => {
      const painted = [0, 5, 10, 29, 30, 60, 300].map((n) => levelFor(minutes(n)))
      expect(LEVELS).toEqual([...new Set(painted)])
    })
  })
})
