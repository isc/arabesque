// How late the playback cursor reached the screen, for a feedback report to say
// so (feedback b65653b6: on an older iPad, the cursor of a strict run visibly
// lagged once, on the first run of the evening, while the click it is timed
// with stayed on time).
//
// scheduleCursorAdvances (playback.js) moves the cursor from one setTimeout per
// stop. A timer firing late would make the click late too, and it was not: the
// lag was in what got painted. So each step is followed to the screen, the way
// nextPaint (utils.js) does: the first animation frame after cursor.next() is
// the rendering update that draws the new position, and the frame after that
// one starts once it is done. How late that second frame came, against the
// step's due time, is the step's lag. A run with steps painted more than
// LATE_MS late leaves one entry in the error log (errorLog.js) when it ends,
// naming its worst step — so a feedback sent afterwards carries it.
//
// One frame serves every step that fired before it, so the steps are followed
// in batches rather than one by one: a step costs a few numbers in two batches
// allocated with the run, and no callback of its own. The first step of a batch
// was due earliest, so it is the batch's worst, and the only one whose details
// are kept.

import { recordError, recentErrors } from './errorLog.js?v=f3f4191a4f2c'
import { onBackground, onForeground } from './utils.js?v=f3f4191a4f2c'

export const LATE_MS = 150

const WHERE = 'Cursor painted late'
// A run that lags on every loop would otherwise fill the few entries a report
// keeps (MAX_ENTRIES), pushing out every other error. Counted in the log
// itself, so the bound holds across the pages of the tab, as the log does.
const MAX_KEPT = 3

const emptyBatch = () => ({ from: 0, count: 0, bar: 0, timerMs: 0, workMs: 0, scrolled: false, frameAt: 0 })

// The steps of one run, as they fire, reach a frame, and are painted. Pure:
// every time is passed in, every frame is the caller's to request.
//
// `dueTimes[i]` is when step i is due, in ms after `startedAt`, step 0 being
// the stop the cursor starts on — the timeline scheduleCursorAdvances gets.
export class CursorPaintWatch {
  constructor(dueTimes, startedAt) {
    this.dueTimes = dueTimes
    this.startedAt = startedAt
    // Fired, waiting for a frame to draw them; drawn, waiting for the frame
    // after to say it is done.
    this.unframed = emptyBatch()
    this.framed = emptyBatch()
    this.painted = 0
    this.lateSteps = 0
    this.worst = null
  }

  dueAt(step) {
    return this.startedAt + this.dueTimes[step]
  }

  // Step `step` moved the cursor: its timer fired at `firedAt`, the work that
  // followed (cursor, style, scroll) was over at `doneAt`, it left the cursor
  // on `bar`, and `scrolled` says whether it scrolled the page.
  fired(step, firedAt, doneAt, bar, scrolled) {
    const batch = this.unframed
    if (batch.count === 0) {
      batch.from = step
      batch.bar = bar
      batch.timerMs = firedAt - this.dueAt(step)
      batch.workMs = 0
      batch.scrolled = false
    }
    batch.count++
    batch.workMs += doneAt - firedAt
    batch.scrolled ||= scrolled
  }

  // An animation frame at `now`. Returns whether another frame is wanted.
  frame(now) {
    if (this.framed.count) this.paint(this.framed, now)
    if (!this.unframed.count) return false
    const drawn = this.unframed
    this.unframed = this.framed
    this.framed = drawn
    drawn.frameAt = now
    return true
  }

  // The run is over, or torn down at `now`: what is still on its way to the
  // screen is counted as painted now, which it was at best. A cursor stuck
  // until the player gave up is then still in the report.
  end(now) {
    this.frame(now)
    this.frame(now)
  }

  paint(batch, now) {
    for (let step = batch.from; step < batch.from + batch.count; step++) {
      if (now - this.dueAt(step) > LATE_MS) this.lateSteps++
    }
    this.painted += batch.count
    batch.count = 0
    const lateMs = now - this.dueAt(batch.from)
    if (lateMs > LATE_MS && lateMs > (this.worst?.lateMs ?? 0)) {
      this.worst = {
        lateMs,
        step: batch.from,
        bar: batch.bar,
        timerMs: batch.timerMs,
        workMs: batch.workMs,
        frameMs: batch.frameAt - this.dueAt(batch.from),
        scrolled: batch.scrolled,
      }
    }
  }

  // Whether every step of the run has been painted.
  get done() {
    return this.painted === this.dueTimes.length - 1
  }
}

// What a lagging run says in the error log, or null for one that kept up.
// `run` counts the cursor's runs since the page loaded, from 1.
export function lagMessage(watch, run) {
  const { worst } = watch
  if (!worst) return null
  const ms = (value) => `${Math.round(value)}ms`
  const details = [
    `timer ${ms(worst.timerMs)} late`,
    `work ${ms(worst.workMs)}`,
    `first frame ${ms(worst.frameMs)} late`,
    ...(worst.scrolled ? ['page scrolled'] : []),
  ]
  return (
    `Cursor painted ${ms(worst.lateMs)} late at bar ${worst.bar} ` +
    `(step ${worst.step} of ${watch.dueTimes.length - 1}: ${details.join(', ')}); ` +
    `${watch.lateSteps} step${watch.lateSteps === 1 ? '' : 's'} over ${LATE_MS}ms, ` +
    `run ${run} since the page loaded`
  )
}

let runs = 0
// A page sent away mid-run has its timers throttled and no frames at all, and
// an app suspended may not even say so before it is woken: the lag such a run
// shows says nothing of painting.
let awayAt = -Infinity
if (typeof window !== 'undefined') {
  const away = () => {
    awayAt = performance.now()
  }
  onBackground(away)
  onForeground(away)
}

// Follows one run of the cursor to the screen. The caller reports each step
// with fired(), as CursorPaintWatch takes it, and calls end() when the run is
// torn down; a run played to its last step ends by itself. Either way the
// pending frame is cancelled and a lagging run recorded, once.
export function watchCursorPaint(dueTimes, startedAt) {
  const watch = new CursorPaintWatch(dueTimes, startedAt)
  const run = ++runs
  let pendingFrame = 0
  let ended = false

  const end = () => {
    if (ended) return
    ended = true
    cancelAnimationFrame(pendingFrame)
    watch.end(performance.now())
    const message = lagMessage(watch, run)
    if (!message || awayAt > startedAt) return
    if (recentErrors().filter((entry) => entry.where === WHERE).length >= MAX_KEPT) return
    recordError(new Error(message), WHERE)
  }
  const onFrame = () => {
    pendingFrame = 0
    if (watch.frame(performance.now())) pendingFrame = requestAnimationFrame(onFrame)
    else if (watch.done) end()
  }

  return {
    fired(step, firedAt, doneAt, bar, scrolled) {
      if (ended) return
      watch.fired(step, firedAt, doneAt, bar, scrolled)
      if (!pendingFrame) pendingFrame = requestAnimationFrame(onFrame)
    },
    end,
  }
}
