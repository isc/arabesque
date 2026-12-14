import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  TARGET,
  RANDOM,
  STREAK,
  createTempoPlan,
  createTempoTrainer,
  isCleanRun,
  summarizeRuns,
} from '../../public/js/tempoTrainer.js'
import { BPM_MIN, BPM_STEP } from '../../public/js/bpmStepper.js'

const CLEAN = { total: 10, hit: 10, offTempoEarly: 0, offTempoLate: 0, missed: 0, wrongNotes: 0 }
const WOBBLY = { ...CLEAN, hit: 9, offTempoLate: 1 }
const MISSED = { ...CLEAN, hit: 9, missed: 1 }
const WRONG = { ...CLEAN, wrongNotes: 1 }
const SLOPPY = { ...CLEAN, hit: 8, offTempoEarly: 2 }

describe('isCleanRun', () => {
  it('allows a wobble but not a miss, a wrong note or too much off-tempo', () => {
    expect(isCleanRun(CLEAN)).toBe(true)
    expect(isCleanRun(WOBBLY)).toBe(true)
    expect(isCleanRun(MISSED)).toBe(false)
    expect(isCleanRun(WRONG)).toBe(false)
    expect(isCleanRun(SLOPPY)).toBe(false)
    expect(isCleanRun({ ...CLEAN, total: 0, hit: 0 })).toBe(false)
  })
})

describe('target plan', () => {
  const plan = (bpm = 100) => createTempoPlan({ mode: TARGET, bpm })
  const play = (p, verdict, times = 1) => {
    for (let i = 0; i < times; i++) p.record({ ...verdict, bpm: p.nextBpm() })
  }

  it('is reached by a streak of clean runs, the tempo never going past the one asked for', () => {
    const p = plan()
    for (let i = 1; i < STREAK; i++) {
      play(p, CLEAN)
      expect(p.standing.cleanStreak).toBe(i)
      expect(p.reached).toBe(false)
    }
    play(p, CLEAN)
    expect(p.reached).toBe(true)
    expect(p.raised).toBe(false)
    expect(p.nextBpm()).toBe(100)
  })

  it('starts the streak over on a failed run', () => {
    const p = plan()
    play(p, CLEAN, STREAK - 1)
    play(p, MISSED)
    expect(p.standing.cleanStreak).toBe(0)
    play(p, CLEAN, STREAK - 1)
    expect(p.reached).toBe(false)
    play(p, CLEAN)
    expect(p.reached).toBe(true)
  })

  it('offers a slower tempo after a streak of failed runs, and keeps its own until it is taken', () => {
    const p = plan()
    play(p, WRONG, STREAK - 1)
    expect(p.standing.slowerBpm).toBe(null)
    play(p, WRONG)
    expect(p.standing.slowerBpm).toBe(100 - BPM_STEP)
    expect(p.nextBpm()).toBe(100)
    // Still there on the next failed run, withdrawn by a clean one.
    play(p, WRONG)
    expect(p.standing.slowerBpm).toBe(100 - BPM_STEP)
    play(p, CLEAN)
    expect(p.standing.slowerBpm).toBe(null)
  })

  it('climbs back to the tempo asked for a step a streak, and is reached only there', () => {
    const p = plan()
    for (let step = 1; step <= 2; step++) {
      play(p, WRONG, STREAK)
      p.slowDown()
      expect(p.nextBpm()).toBe(100 - step * BPM_STEP)
      expect(p.standing.slowerBpm).toBe(null)
    }
    play(p, CLEAN, STREAK)
    expect(p.raised).toBe(true)
    expect(p.standing.cleanStreak).toBe(0)
    expect(p.bpm).toBe(100 - BPM_STEP)
    expect(p.standing.towardsBpm).toBe(100)
    play(p, CLEAN)
    expect(p.raised).toBe(false)
    play(p, CLEAN, STREAK - 1)
    expect(p.bpm).toBe(100)
    expect(p.standing.towardsBpm).toBe(null)
    expect(p.reached).toBe(false)
    play(p, CLEAN, STREAK)
    expect(p.reached).toBe(true)
  })

  it('offers nothing below the slowest tempo there is', () => {
    const p = plan(BPM_MIN)
    play(p, WRONG, STREAK)
    expect(p.standing.slowerBpm).toBe(null)
  })
})

describe('random plan', () => {
  it('draws from the tempi around the target, never the same twice running', () => {
    // A generator that always asks for the first choice: with the last tempo
    // taken out of the choices, that is what forces a change.
    const p = createTempoPlan({ mode: RANDOM, bpm: 100, random: () => 0 })
    const drawn = []
    for (let i = 0; i < 6; i++) {
      const bpm = p.nextBpm()
      drawn.push(bpm)
      p.record({ ...CLEAN, bpm })
    }
    expect(drawn).toEqual([70, 85, 70, 85, 70, 85])
    expect(p.bpm).toBe(100)
    // Nothing to reach or to climb back to, however clean the runs.
    expect(p.raised).toBe(false)
    expect(p.reached).toBe(false)
  })

  it('covers the whole spread', () => {
    let i = 0
    const p = createTempoPlan({ mode: RANDOM, bpm: 100, random: () => [0, 0.3, 0.6, 0.99][i++ % 4] })
    const drawn = new Set()
    for (let k = 0; k < 8; k++) {
      const bpm = p.nextBpm()
      drawn.add(bpm)
      p.record({ ...CLEAN, bpm })
    }
    expect([...drawn].sort((a, b) => a - b)).toEqual([70, 85, 100, 110])
  })
})

describe('summarizeRuns', () => {
  it('counts the runs, the clean ones, the tempo range and the best streak', () => {
    const runs = [
      { bpm: 100, clean: true },
      { bpm: 100, clean: true },
      { bpm: 100, clean: false },
      { bpm: 100, clean: true },
      { bpm: 100, clean: true },
      { bpm: 100, clean: true },
      { bpm: 105, clean: false },
    ]
    expect(summarizeRuns(runs)).toEqual({ count: 7, cleanCount: 5, fromBpm: 100, toBpm: 105, bestStreak: 3 })
    expect(summarizeRuns([])).toEqual({ count: 0, cleanCount: 0, fromBpm: null, toBpm: null, bestStreak: 0 })
  })
})

describe('the loop', () => {
  afterEach(() => vi.useRealTimers())

  // A run the player pauses midway: the caller holds the loop, which stops the
  // engine, whose aborted result comes back.
  const PAUSED = { aborted: true, pausing: true }
  // A run that goes on until the loop cuts it short.
  const UNDER_WAY = { underWay: true }

  // The tempo trainer: each run at the tempo the plan hands out, resolving at
  // once with the verdict queued for it. The loop's own gaps are the only
  // time that passes.
  function trainerWith(results, onRun) {
    vi.useFakeTimers()
    const played = []
    let abort = null
    const plan = createTempoPlan({ mode: TARGET, bpm: 100 })
    const runOnce = vi.fn((bpm) => {
      played.push(bpm)
      const next = results.shift()
      if (next.pausing) loop.pause()
      if (next.underWay) return new Promise((resolve) => { abort = () => resolve({ aborted: true }) })
      return Promise.resolve(next.aborted ? next : { verdict: { ...next, bpm } })
    })
    const loop = createTempoTrainer({ plan, runOnce, abortRun: () => abort?.(), onRun, gapMs: 1000 })
    return { loop, played, summary: loop.summary }
  }

  it('plays run after run with a gap between them, until the passage came out clean', async () => {
    const onRun = vi.fn()
    const { loop, played, summary } = trainerWith([WRONG, CLEAN, CLEAN, CLEAN], onRun)
    const done = loop.start()
    await vi.advanceTimersByTimeAsync(999)
    expect(played).toEqual([100])
    await vi.advanceTimersByTimeAsync(1)
    expect(played).toEqual([100, 100])
    await vi.advanceTimersByTimeAsync(2000)
    expect(played).toEqual([100, 100, 100, 100])
    expect(onRun).toHaveBeenLastCalledWith({ verdict: { ...CLEAN, bpm: 100 } }, true)
    // No gap waited out, and no run after the third clean one.
    await done
    await vi.advanceTimersByTimeAsync(5000)
    expect(played).toHaveLength(4)
    expect(summary()).toMatchObject({ count: 4, cleanCount: 3, fromBpm: 100, toBpm: 100, bestStreak: 3, reached: true })
  })

  it('starts the run under way over at the slower tempo once it is taken', async () => {
    const { loop, played, summary } = trainerWith([WRONG, WRONG, WRONG, UNDER_WAY, CLEAN, { aborted: true }])
    const done = loop.start()
    await vi.advanceTimersByTimeAsync(3000)
    expect(played).toEqual([100, 100, 100, 100])
    loop.slowDown()
    await vi.advanceTimersByTimeAsync(0)
    expect(played).toEqual([100, 100, 100, 100, 95])
    // A run aborted from elsewhere still ends the loop.
    await vi.advanceTimersByTimeAsync(1000)
    await done
    expect(summary()).toMatchObject({ count: 4, toBpm: 95, reached: false })
  })

  it('takes the slower tempo between runs, and paused, for the next one', async () => {
    const { loop, played } = trainerWith([WRONG, WRONG, WRONG, WRONG, WRONG, WRONG, CLEAN])
    loop.start()
    await vi.advanceTimersByTimeAsync(2500)
    loop.slowDown()
    expect(played).toEqual([100, 100, 100])
    await vi.advanceTimersByTimeAsync(2500)
    expect(played).toEqual([100, 100, 100, 95, 95, 95])
    loop.pause()
    loop.slowDown()
    await vi.advanceTimersByTimeAsync(5000)
    expect(played).toHaveLength(6)
    loop.resume()
    await vi.advanceTimersByTimeAsync(0)
    expect(played.at(-1)).toBe(90)
  })

  it('ends between runs when stopped during the gap', async () => {
    const { loop, played, summary } = trainerWith([CLEAN, CLEAN])
    const done = loop.start()
    await vi.advanceTimersByTimeAsync(500)
    loop.stop()
    await done
    expect(summary()).toMatchObject({ count: 1 })
    await vi.advanceTimersByTimeAsync(5000)
    expect(played).toEqual([100])
  })

  // A drill's steps to the click end the loop from onRun, as the drill moves
  // off them.
  it('ends when a run judged stops it', async () => {
    const { loop, played } = trainerWith([CLEAN, CLEAN], () => loop.stop())
    await loop.start()
    expect(played).toEqual([100])
  })

  // A breath between two goes, not the end of the work (feedback 7f523e16).
  it('holds where it is when paused midway, and goes on at the tempo and streak it had', async () => {
    const onRun = vi.fn()
    const { loop, played, summary } = trainerWith([CLEAN, CLEAN, PAUSED, CLEAN, { aborted: true }], onRun)
    const done = loop.start()
    await vi.advanceTimersByTimeAsync(2000)
    // The third run paused midway: nothing judged of it, and nothing after it.
    expect(played).toEqual([100, 100, 100])
    expect(onRun).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(60000)
    expect(played).toEqual([100, 100, 100])

    loop.resume()
    await vi.advanceTimersByTimeAsync(0)
    expect(played).toEqual([100, 100, 100, 100])
    // The streak was kept: that run was its third clean one.
    await done
    expect(summary()).toMatchObject({ count: 3, cleanCount: 3, reached: true })
  })

  it('waits out a pause taken between runs', async () => {
    const { loop, played } = trainerWith([CLEAN, CLEAN, { aborted: true }])
    loop.start()
    await vi.advanceTimersByTimeAsync(500)
    loop.pause()
    await vi.advanceTimersByTimeAsync(5000)
    expect(played).toEqual([100])
    loop.resume()
    await vi.advanceTimersByTimeAsync(0)
    expect(played).toEqual([100, 100])
  })

  it('ends when stopped while paused', async () => {
    const { loop, played, summary } = trainerWith([CLEAN, PAUSED])
    const done = loop.start()
    await vi.advanceTimersByTimeAsync(1000)
    loop.stop()
    await done
    expect(summary()).toMatchObject({ count: 1 })
    expect(played).toEqual([100, 100])
  })

  it('does not count a run stopped midway', async () => {
    const { loop, summary } = trainerWith([CLEAN, { aborted: true }])
    const done = loop.start()
    await vi.advanceTimersByTimeAsync(1000)
    await done
    expect(summary()).toMatchObject({ count: 1 })
  })
})
