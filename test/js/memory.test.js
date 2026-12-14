import { describe, it, expect } from 'vitest'
import { DAYS_TO_KNOW, RUN_DAYS, foldMemory, fromMemory, memoryDays, memoryRules } from '../../public/js/memory.js'
import { byStartedAt } from '../../public/js/days.js'
import { BY_HEART, foldSession, nextStatus, statusRules } from '../../public/js/aggregates.js'
import { memoryProgress, statusProgress } from '../../public/js/pieceGoals.js'
import { statusCriteria } from '../../public/js/statusCriteria.js'

// A bar played by heart and well: masked, both hands, nothing against it.
const MASKED = { byHeart: true, clean: true, wrongNotes: 0, hands: 'both' }

// A session of `day` at `time`, around midday so that the day is the same
// wherever the tests run: `bars` maps a bar to its attempt, or to several, and
// `run` says the session went through the whole piece.
function session(day, bars, { time = '12:00', run = true, ...extra } = {}) {
  const startedAt = `${day}T${time}:00.000Z`
  const at = (seconds) => new Date(new Date(startedAt).getTime() + seconds * 1000).toISOString()
  const measures = Object.entries(bars).map(([bar, attempts], i) => ({
    sourceMeasureIndex: Number(bar),
    attempts: [attempts].flat().map((attempt, j) => ({ startedAt: at(i * 10 + j), durationMs: 1000, ...attempt })),
  }))
  return {
    id: `${day}-${time}`,
    scoreId: '/scores/prelude.mxl',
    startedAt,
    endedAt: at(60),
    ...(run && { playthroughStartedAt: startedAt, completedAt: at(60) }),
    measures,
    ...extra,
  }
}

// A piece's memory from its sessions, folded oldest first as the tracker does.
const memoryOf = (sessions) => [...sessions].sort(byStartedAt).reduce((memory, played) => foldMemory(memory, played), undefined)

// A run by heart of a two-bar piece, each bar as given: MASKED by default.
const run = (day, { first = MASKED, second = MASKED, ...options } = {}) => session(day, { 0: first, 1: second }, options)

describe('fromMemory', () => {
  it('takes a bar played masked, with both hands, clean and without a hole', () => {
    expect(fromMemory(MASKED)).toBe(true)
    // An attempt filed before the app tracked hands was played with both.
    expect(fromMemory({ byHeart: true, clean: true })).toBe(true)
  })

  it.each([
    ['played with the notes shown', { byHeart: false }],
    ['shown again', { peeked: true }],
    ['with a wrong note', { clean: false, wrongNotes: 1 }],
    ['with a note missed to the click', { clean: false }],
    ['with a hole in it', { hesitations: 1 }],
    ['with a hole on the way in', { entryHole: true }],
    ['played with one hand', { hands: 'right' }],
    ['drilled over a part of it', { partial: true }],
  ])('leaves out a bar %s', (_, flaw) => {
    expect(fromMemory({ ...MASKED, ...flaw })).toBe(false)
  })
})

describe('memoryOf', () => {
  it('holds nothing of a piece never run through nor played from memory', () => {
    expect(memoryOf([session('2026-12-01', { 0: { clean: true } }, { run: false })])).toEqual({ bars: {}, runDays: [], firstRunDay: null, lastRunDay: null })
  })

  it('counts a bar once a day, however many times it was played from memory', () => {
    const memory = memoryOf([
      session('2026-12-01', { 0: [MASKED, MASKED], 1: { ...MASKED, peeked: true } }, { run: false }),
      session('2026-12-01', { 0: MASKED }, { run: false, time: '13:00' }),
      session('2026-12-02', { 0: MASKED, 1: MASKED }, { run: false }),
    ])
    expect(memoryDays(memory, 0)).toEqual(['2026-12-01', '2026-12-02'])
    expect(memoryDays(memory, 1)).toEqual(['2026-12-02'])
    expect(memoryDays(memory, 2)).toEqual([])
  })

  it('takes one attempt from memory among those of the day, the others being the way there', () => {
    const memory = memoryOf([session('2026-12-01', { 0: [{ ...MASKED, peeked: true }, { ...MASKED, clean: false }, MASKED] }, { run: false })])
    expect(memoryDays(memory, 0)).toEqual(['2026-12-01'])
  })

  it('keeps the latest days of a bar, as many as it takes to know it', () => {
    const days = ['2026-12-05', '2026-12-01', '2026-12-03', '2026-12-02', '2026-12-04']
    const memory = memoryOf(days.map((day) => session(day, { 0: MASKED }, { run: false })))
    expect(memoryDays(memory, 0)).toEqual(['2026-12-03', '2026-12-04', '2026-12-05'])
    expect(memoryDays(memory, 0)).toHaveLength(DAYS_TO_KNOW)
  })

  it('counts the days of a run from memory, and not a run with a bar shown again', () => {
    const memory = memoryOf([
      run('2026-12-01'),
      run('2026-12-01', { time: '13:00' }),
      run('2026-12-02', { second: { ...MASKED, peeked: true } }),
      run('2026-12-03', { second: { ...MASKED, clean: false, wrongNotes: 2 } }),
    ])
    // Wrong notes do not take a run back: it went through without the score.
    expect(memory.runDays).toEqual(['2026-12-01', '2026-12-03'])
  })

  it('leaves out a run with a bar played unmasked, or with one hand', () => {
    const memory = memoryOf([
      run('2026-12-01', { second: { clean: true, hands: 'both' } }),
      run('2026-12-02', { first: { ...MASKED, hands: 'right' }, second: { ...MASKED, hands: 'right' } }),
      session('2026-12-03', { 0: MASKED, 1: MASKED }, { run: false }),
    ])
    expect(memory.runDays).toEqual([])
  })

  it('counts a run to the click only with no note missed: nothing can be shown there', () => {
    const strict = (missed) => ({ strict: { bpm: 60, hit: 10, total: 10, missed, wrongNotes: 0 } })
    const memory = memoryOf([run('2026-12-01', strict(2)), run('2026-12-02', strict(0))])
    expect(memory.runDays).toEqual(['2026-12-02'])
  })

  it('tells the first run of its day from one that follows another', () => {
    const warmedUp = memoryOf([
      run('2026-12-01', { time: '09:00', first: { clean: true, hands: 'both' } }),
      run('2026-12-01', { time: '10:00' }),
    ])
    expect(warmedUp.runDays).toEqual(['2026-12-01'])
    expect(warmedUp.firstRunDay).toBeNull()

    // Work on a passage beforehand is no run: the run after it opens the day.
    const cold = memoryOf([
      session('2026-12-02', { 1: [MASKED, MASKED] }, { time: '09:00', run: false }),
      run('2026-12-02', { time: '10:00' }),
      run('2026-12-02', { time: '11:00' }),
    ])
    expect(cold.firstRunDay).toBe('2026-12-02')
  })

  it('never takes a run filed out of turn for the first of its day', () => {
    let memory = foldMemory(undefined, run('2026-12-02'))
    memory = foldMemory(memory, run('2026-12-01'))
    expect(memory.runDays).toEqual(['2026-12-01', '2026-12-02'])
    expect(memory.firstRunDay).toBe('2026-12-02')
    expect(memory.lastRunDay).toBe('2026-12-02')
  })
})

describe('memoryRules', () => {
  it('asks for every bar known, the runs, and one of them first of its day', () => {
    const memory = memoryOf([run('2026-12-01'), run('2026-12-02'), run('2026-12-03', { second: { ...MASKED, hesitations: 1 } })])
    expect(memoryRules(memory, ['0', '1'])).toEqual({
      bars: { have: 1, need: 2, times: DAYS_TO_KNOW },
      runs: { have: 3, need: RUN_DAYS },
      firstRun: { have: 1, need: 1 },
    })
  })

  it('asks the same of a piece with no memory yet, and a bar at least', () => {
    expect(memoryRules(undefined, [])).toEqual({
      bars: { have: 0, need: 1, times: DAYS_TO_KNOW },
      runs: { have: 0, need: RUN_DAYS },
      firstRun: { have: 0, need: 1 },
    })
  })
})

// A two-bar piece already in Répertoire: ten clean runs over three days.
function inRepertoire() {
  const days = ['2026-11-01', '2026-11-02', '2026-11-03']
  const runs = Array.from({ length: 10 }, (_, i) => run(days[i % 3], { time: `1${i}:00`, first: { clean: true }, second: { clean: true } }))
  return runs.reduce((aggregate, played) => foldSession(aggregate, played, {}), undefined)
}

describe('the By heart status', () => {
  it('sits above Répertoire', () => {
    expect(nextStatus('repertoire')).toBe(BY_HEART)
    expect(nextStatus(BY_HEART)).toBeNull()
  })

  it('is earned from Répertoire by every bar known and three runs from memory, one opening its day', () => {
    let aggregate = inRepertoire()
    expect(aggregate.status).toBe('repertoire')
    expect(aggregate.memory.runDays).toEqual([])

    for (const day of ['2026-12-01', '2026-12-02']) aggregate = foldSession(aggregate, run(day), {})
    expect(aggregate.status).toBe('repertoire')
    aggregate = foldSession(aggregate, run('2026-12-03'), {})
    expect(aggregate.status).toBe(BY_HEART)
  })

  it('waits for the one bar not known yet', () => {
    let aggregate = inRepertoire()
    aggregate = foldSession(aggregate, run('2026-12-01', { second: { ...MASKED, entryHole: true } }), {})
    for (const day of ['2026-12-02', '2026-12-03']) aggregate = foldSession(aggregate, run(day), {})
    expect(statusRules(aggregate, BY_HEART)).toMatchObject({ bars: { have: 1, need: 2 }, runs: { have: 3 }, firstRun: { have: 1 } })
    expect(aggregate.status).toBe('repertoire')

    aggregate = foldSession(aggregate, session('2026-12-04', { 1: MASKED }, { run: false }), {})
    expect(aggregate.status).toBe(BY_HEART)
  })

  it('waits for a run from memory that opens its day', () => {
    let aggregate = inRepertoire()
    for (const day of ['2026-12-01', '2026-12-02', '2026-12-03']) {
      aggregate = foldSession(aggregate, run(day, { time: '09:00', first: { clean: true }, second: { clean: true } }), {})
      aggregate = foldSession(aggregate, run(day, { time: '10:00' }), {})
    }
    expect(statusRules(aggregate, BY_HEART)).toMatchObject({ bars: { have: 2 }, runs: { have: 3 }, firstRun: { have: 0 } })
    expect(aggregate.status).toBe('repertoire')
  })

  it('is not earned below Répertoire, however well the piece is known', () => {
    let aggregate
    for (const day of ['2026-12-01', '2026-12-02', '2026-12-03']) aggregate = foldSession(aggregate, run(day), {})
    const rules = statusRules(aggregate, BY_HEART)
    expect(Object.values(rules).every(({ have, need }) => have >= need)).toBe(true)
    expect(aggregate.status).toBe('perfectionnement')
  })

  it('says what it asks in words, a line a rule', () => {
    const { heading, ...rules } = statusCriteria(BY_HEART)
    expect(heading).toBe('To reach By heart')
    expect(rules).toEqual({
      bars: 'Every bar played by heart with no peek, wrong note or hole, on 3 different days',
      runs: '3 full runs by heart without a peek, on 3 different days',
      firstRun: 'One of them the first full run of its day',
    })
  })
})

describe('memoryProgress', () => {
  it('has nothing to show of a piece not played from memory below Répertoire', () => {
    expect(memoryProgress(null, [0, 1])).toBeNull()
    expect(memoryProgress({ status: 'perfectionnement', measures: {} }, [0, 1])).toBeNull()
    const played = foldSession(undefined, run('2026-12-01', { first: { clean: true }, second: { clean: true } }), {})
    expect(memoryProgress(played, [0, 1])).toBeNull()
  })

  it('is what Répertoire has above it, where the map by clean passes stops', () => {
    const aggregate = inRepertoire()
    expect(statusProgress(aggregate, [0, 1])).toBeNull()
    const progress = memoryProgress(aggregate, [0, 1])
    expect(progress.heading).toBe('To reach By heart')
    expect(progress.bars).toMatchObject({ done: false, progress: '0/2' })
    expect(progress.rules.map((rule) => [rule.done, rule.progress])).toEqual([
      [false, '0/3'],
      [false, '0/1'],
    ])
  })

  it('maps every bar with its days from memory, today marked', () => {
    let aggregate
    aggregate = foldSession(aggregate, run('2026-12-01', { second: { ...MASKED, peeked: true } }), {})
    aggregate = foldSession(aggregate, session('2026-12-02', { 0: MASKED, 1: MASKED }, { run: false }), {})
    aggregate = foldSession(aggregate, session('2026-12-03', { 0: MASKED }, { run: false }), {})

    const progress = memoryProgress(aggregate, [0, 1, 2], '2026-12-03')
    expect(progress.map.map(({ bar, done, fill, today }) => [bar, done, fill, today])).toEqual([
      [0, true, 1, true],
      [1, false, 1 / 3, false],
      [2, false, 0, false],
    ])
    expect(progress.map.map((cell) => cell.label)).toEqual([
      'Bar 1: 3/3 days by heart, today among them',
      'Bar 2: 1/3 days by heart',
      'Bar 3: 0/3 days by heart',
    ])
    expect(progress.bars).toMatchObject({ done: false, progress: '1/2' })
  })

  it('lists Répertoire among the rules of a piece below it', () => {
    const aggregate = foldSession(undefined, run('2026-12-01'), {})
    const { rules } = memoryProgress(aggregate, [0, 1])
    expect(rules.map((rule) => [rule.text, rule.done, rule.progress])).toEqual([
      ['3 full runs by heart without a peek, on 3 different days', false, '1/3'],
      ['One of them the first full run of its day', true, '1/1'],
      ['The Repertoire status', false, '0/1'],
    ])
  })

  it('has nothing left to show once the piece is known by heart', () => {
    let aggregate = inRepertoire()
    for (const day of ['2026-12-01', '2026-12-02']) aggregate = foldSession(aggregate, run(day), {})
    expect(memoryProgress(aggregate, [0, 1]).rules.map((rule) => rule.progress)).toEqual(['2/3', '1/1'])
    aggregate = foldSession(aggregate, run('2026-12-03'), {})
    expect(aggregate.status).toBe('parcoeur')
    expect(memoryProgress(aggregate, [0, 1])).toBeNull()
  })
})
