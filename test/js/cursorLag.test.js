import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { installDocument, installSessionStorage, installAnimationFrames } from './support/browserGlobals.js'
import { CursorPaintWatch, lagMessage, LATE_MS } from '../../public/js/cursorLag.js'
import { recentErrors } from '../../public/js/errorLog.js'

// How late the playback cursor reached the screen (public/js/cursorLag.js),
// first as the pure tally of steps, frames and paints, then as a run that
// leaves its lag in the error log a feedback report carries.

// A stop every 500ms, the first being where the cursor starts.
const TIMES = [0, 500, 1000, 1500, 2000]

describe('CursorPaintWatch', () => {
  it('says nothing of a run whose every step was painted in time', () => {
    const watch = new CursorPaintWatch(TIMES, 1000)
    for (let step = 1; step < TIMES.length; step++) {
      const due = 1000 + TIMES[step]
      watch.fired(step, due + 2, due + 5, step, false)
      expect(watch.frame(due + 16)).toBe(true)
      expect(watch.frame(due + 32)).toBe(false)
    }

    expect(watch.done).toBe(true)
    expect(watch.lateSteps).toBe(0)
    expect(lagMessage(watch, 1)).toBeNull()
  })

  it('times a step by the frame after the one that draws it', () => {
    const watch = new CursorPaintWatch(TIMES, 0)
    watch.fired(1, 504, 510, 1, false)
    watch.frame(520) // drawn on time…
    watch.frame(800) // …and done 300ms after the step was due

    expect(watch.worst).toEqual({ lateMs: 300, step: 1, bar: 1, timerMs: 4, workMs: 6, frameMs: 20, scrolled: false })
    expect(watch.lateSteps).toBe(1)
  })

  it('keeps the worst step and counts every late one', () => {
    const watch = new CursorPaintWatch(TIMES, 0)
    watch.fired(1, 500, 501, 1, false)
    watch.frame(700)
    watch.frame(716) // 216ms late
    watch.fired(2, 1000, 1001, 1, true)
    watch.frame(1016)
    watch.frame(1032) // in time
    watch.fired(3, 1500, 1501, 2, false)
    watch.frame(1900)
    watch.frame(1916) // 416ms late, the worst

    expect(watch.worst).toMatchObject({ lateMs: 416, step: 3, bar: 2, frameMs: 400 })
    expect(watch.lateSteps).toBe(2)
    expect(watch.painted).toBe(3)
  })

  it('takes the steps that waited for the same frame together, the first as their worst', () => {
    const watch = new CursorPaintWatch(TIMES, 0)
    watch.fired(1, 500, 504, 3, false)
    watch.fired(2, 1000, 1005, 4, true) // no frame came in between
    watch.frame(1100)
    watch.frame(1116)

    // The first 616ms late, with the work and the scroll of both behind it;
    // the second 116ms, under the line.
    expect(watch.lateSteps).toBe(1)
    expect(watch.worst).toMatchObject({ lateMs: 616, step: 1, bar: 3, workMs: 9, scrolled: true })
    expect(watch.painted).toBe(2)
  })

  it('counts what is still on its way to the screen as painted when the run ends', () => {
    const watch = new CursorPaintWatch(TIMES, 0)
    watch.fired(1, 500, 501, 1, false)
    watch.frame(516)
    watch.fired(2, 1000, 1001, 1, false)
    // No frame for 2s: the player gives up.
    watch.end(3000)

    expect(watch.painted).toBe(2)
    expect(watch.lateSteps).toBe(2)
    expect(watch.worst).toMatchObject({ lateMs: 2500, step: 1 })
  })

  it('reads the worst step out in the error log', () => {
    const watch = new CursorPaintWatch(TIMES, 0)
    watch.fired(1, 512, 521, 7, true)
    watch.frame(830)
    watch.frame(912)
    watch.fired(2, 1000, 1001, 7, false)
    watch.frame(1200)
    watch.frame(1216)

    expect(lagMessage(watch, 1)).toBe(
      'Cursor painted 412ms late at bar 7 (step 1 of 4: timer 12ms late, work 9ms, first frame 330ms late, page scrolled); ' +
        `2 steps over ${LATE_MS}ms, run 1 since the page loaded`,
    )
  })
})

describe('watchCursorPaint', () => {
  let setVisibility, wake

  // A page load: the module afresh, its run count and report count at zero.
  async function load() {
    vi.resetModules()
    return import('../../public/js/cursorLag.js')
  }

  const loggedLag = () => recentErrors().filter((entry) => entry.where === 'Cursor painted late')

  // Fires each step of TIMES when due, the way scheduleCursorAdvances' timers do.
  function play(watch, bar = 1) {
    for (let step = 1; step < TIMES.length; step++) {
      setTimeout(() => watch.fired(step, performance.now(), performance.now(), bar, false), TIMES[step])
    }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    ;({ setVisibility, wake } = installDocument())
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('location', { origin: 'https://arabesque.app', pathname: '/score.html', search: '' })
    installSessionStorage()
    // recordError logs what it keeps; the test output has no use for it.
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('records a lagging run once, when its last step is painted', async () => {
    installAnimationFrames(200)
    const { watchCursorPaint } = await load()
    play(watchCursorPaint(TIMES, performance.now()))

    vi.advanceTimersByTime(2000)
    expect(loggedLag()).toEqual([])
    vi.advanceTimersByTime(400)

    const [entry, ...more] = loggedLag()
    expect(more).toEqual([])
    expect(entry.message).toMatch(/^Error: Cursor painted 400ms late at bar 1 \(step 1 of 4: .*\); 4 steps over 150ms, run 1 since the page loaded$/)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('records nothing of a run that kept up', async () => {
    installAnimationFrames()
    const { watchCursorPaint } = await load()
    const run = watchCursorPaint(TIMES, performance.now())
    play(run)

    vi.advanceTimersByTime(3000)
    run.end()

    expect(loggedLag()).toEqual([])
  })

  it('cancels the frames of a run torn down, and records what it lagged by then', async () => {
    installAnimationFrames(400)
    const { watchCursorPaint } = await load()
    const run = watchCursorPaint(TIMES, performance.now())
    play(run)
    vi.advanceTimersByTime(1100) // two steps fired, a frame on its way
    const frames = vi.spyOn(globalThis, 'requestAnimationFrame')

    run.end()
    run.end()
    vi.advanceTimersByTime(5000) // the steps left fire into a run that is over

    expect(frames).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    expect(loggedLag()).toHaveLength(1)
    expect(loggedLag()[0].message).toMatch(/run 1 since the page loaded$/)
  })

  it('says nothing of a run the page was hidden through', async () => {
    installAnimationFrames(200)
    const { watchCursorPaint } = await load()
    play(watchCursorPaint(TIMES, performance.now()))
    vi.advanceTimersByTime(700)
    setVisibility('hidden')
    setVisibility('visible')

    vi.advanceTimersByTime(3000)

    expect(loggedLag()).toEqual([])
  })

  it('says nothing of a run the app was suspended through, though the page never said it was hidden', async () => {
    installAnimationFrames(200)
    const { watchCursorPaint } = await load()
    play(watchCursorPaint(TIMES, performance.now()))
    vi.advanceTimersByTime(700)
    wake()

    vi.advanceTimersByTime(3000)

    expect(loggedLag()).toEqual([])
  })

  it('numbers the runs since the page loaded, and keeps three at most in the tab', async () => {
    installAnimationFrames(200)
    // On a bar of its own each page, or the log would take the second page's
    // runs for the first's again, word for word.
    const playRuns = async (count, bar) => {
      const { watchCursorPaint } = await load()
      for (let i = 0; i < count; i++) {
        play(watchCursorPaint(TIMES, performance.now()), bar)
        vi.advanceTimersByTime(3000)
      }
    }
    await playRuns(2, 1)
    await playRuns(3, 2) // another page of the same tab

    expect(loggedLag().map((entry) => entry.message.match(/bar (\d+).*run (\d+)/).slice(1).join(':'))).toEqual([
      '1:1',
      '1:2',
      '2:1',
    ])
  })
})
