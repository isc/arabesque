// Tempo Trainer: strict runs of a passage in a loop. Two ways of choosing the
// tempo of each, both weighed in the practice-efficacy
// literature (Allingham & Wöllner 2022, Donald 1997):
//
// - target: every run at the tempo the player asked for, the loop over once
//   STREAK of them came out clean in a row. It used to climb a step there,
//   which nobody asked of a player working the bar that stopped a run: those
//   clean runs are the end of the work, and the piece goes on from them. After
//   as many spoiled runs in a row a slower tempo is offered, one the player
//   takes or not (slowDown()); clean runs there lead back up, a step a streak.
// - random: a handful of tempi around the target — 70, 85, 100 and 110 % —
//   in random order, never twice the same. Contextual interference: worse
//   during the session, better retained, and the target tempo is met from
//   the first runs.
//
// Pure: no DOM, no engine. createTempoTrainer() drives the loop with whatever
// plays one run, so the score page only has to say how a run is played.
import { stepBpm } from './bpmStepper.js?v=4640262a5254'

export const TARGET = 'target'
export const RANDOM = 'random'

export const STREAK = 3
// A run is clean with nothing missed or wrong and this share of its notes in
// tempo: a note or two off-tempo is a wobble, not a failed run.
export const CLEAN_RATE = 0.9
export const RANDOM_RATIOS = [0.7, 0.85, 1, 1.1]

export function isCleanRun({ hit, total, missed, wrongNotes }) {
  return missed === 0 && wrongNotes === 0 && total > 0 && hit / total >= CLEAN_RATE
}

// Which tempo the next run is played at, given the runs so far. `bpm` is the
// tempo the player asked for: the one a passage is to come out clean at, or the
// one the random tempi are set around.
export function createTempoPlan({ mode, bpm, random = Math.random }) {
  const tempi = RANDOM_RATIOS.map((ratio) => Math.round(bpm * ratio))
  const runs = []
  let current = bpm
  let cleanStreak = 0
  let failStreak = 0
  let raised = false

  function nextBpm() {
    if (mode !== RANDOM) return current
    const last = runs.length ? runs[runs.length - 1].bpm : null
    const choices = tempi.filter((tempo) => tempo !== last)
    return choices[Math.floor(random() * choices.length)]
  }

  function moveTo(tempo) {
    current = tempo
    cleanStreak = 0
    failStreak = 0
  }

  // Files a run and says whether it was clean.
  function record(verdict) {
    const clean = isCleanRun(verdict)
    runs.push({ bpm: verdict.bpm, clean, verdict })
    raised = false
    if (mode === TARGET) {
      cleanStreak = clean ? cleanStreak + 1 : 0
      failStreak = clean ? 0 : failStreak + 1
      if (cleanStreak === STREAK && current < bpm) {
        moveTo(towardsBpm())
        raised = true
      }
    }
    return clean
  }

  // Slowed down, the step back up a streak of clean runs earns; null at the
  // tempo asked for.
  const towardsBpm = () => (current < bpm ? Math.min(bpm, stepBpm(current, 1)) : null)

  // The step down on offer once STREAK runs or more were spoiled in a row, or
  // null: the next clean run withdraws it.
  function slowerBpm() {
    const slower = stepBpm(current, -1)
    return failStreak >= STREAK && slower < current ? slower : null
  }

  return {
    nextBpm,
    record,
    // The offer taken.
    slowDown() {
      moveTo(stepBpm(current, -1))
    },
    get runs() {
      return runs
    },
    get bpm() {
      return current
    },
    // What the band shows of where the loop stands.
    get standing() {
      return { cleanStreak, slowerBpm: slowerBpm(), towardsBpm: towardsBpm() }
    },
    get failStreak() {
      return failStreak
    },
    // Whether the last run took the tempo a step back up.
    get raised() {
      return raised
    },
    // Whether the passage came out clean at the tempo asked for, STREAK times
    // in a row — anywhere slower, such a streak moves the tempo and starts over.
    get reached() {
      return cleanStreak >= STREAK
    },
  }
}

// What a session of runs amounts to, for the summary shown when it ends.
export function summarizeRuns(runs) {
  let bestStreak = 0
  let streak = 0
  for (const run of runs) {
    streak = run.clean ? streak + 1 : 0
    bestStreak = Math.max(bestStreak, streak)
  }
  return {
    count: runs.length,
    cleanCount: runs.filter((run) => run.clean).length,
    fromBpm: runs[0]?.bpm ?? null,
    toBpm: runs.length ? runs[runs.length - 1].bpm : null,
    bestStreak,
  }
}

// The tempo trainer itself: the loop below, each run at the tempo the plan
// hands out and filed with it as it is judged — `onRun(result, clean)` hears
// of it — until the plan's goal is reached or the player stops. `slowDown()`
// takes the slower tempo the plan offers, at once, and says where that leaves
// the loop; `summary()` is what the runs come to once it is over.
export function createTempoTrainer({ plan, runOnce, abortRun, onRun, gapMs }) {
  const loop = createRunLoop({
    runOnce: () => runOnce(plan.nextBpm()),
    abortRun,
    onRun: (result) => {
      const clean = plan.record(result.verdict)
      onRun?.(result, clean)
      if (plan.reached) loop.stop()
    },
    gapMs,
  })

  function slowDown() {
    plan.slowDown()
    loop.restartRun()
    return { bpm: plan.bpm, ...plan.standing }
  }

  return { ...loop, slowDown, summary: () => ({ ...summarizeRuns(plan.runs), reached: plan.reached }) }
}

// The loop strict runs are played in, the tempo trainer's and a drill's steps
// to the click (ladder.js): one run after another, a gap between them for the
// hands to come back to the start, until stop() — or until a run is aborted
// from elsewhere. `runOnce()` plays one run and resolves with the engine's
// result, which `abortRun()` cuts short; `onRun(result)` hears of each run
// judged, and may stop the loop there.
//
// pause() holds the loop where it is: the run under way is aborted and goes
// unjudged, and resume() starts the next one, with whatever the caller had
// made of the runs before — the tempo and streak they had reached. A pause
// is a breath between two goes, not the end of the work (feedback 7f523e16):
// stopping used to be the only way to take one, and it threw the streak away.
//
// restartRun() cuts the run under way short, unjudged, and starts the next at
// once; between two runs or paused, the next one is the one to come anyway.
export function createRunLoop({ runOnce, abortRun, onRun, gapMs = 1000 }) {
  let stopped = false
  let gap = null
  let held = null
  let restarting = false

  async function start() {
    while (!stopped) {
      if (held) await held.promise
      if (stopped) break
      const result = await runOnce()
      if (stopped) break
      if (result.aborted) {
        if (!held && !restarting) break
        restarting = false
        continue
      }
      onRun?.(result)
      if (stopped) break
      await new Promise((resolve) => {
        gap = { id: setTimeout(resolve, gapMs), resolve }
      })
      gap = null
    }
  }

  // Held before the run is cut short, so that its aborted result reads as a
  // pause rather than as the end.
  function pause() {
    held ??= Promise.withResolvers()
    abortRun?.()
  }

  function resume() {
    held?.resolve()
    held = null
  }

  function restartRun() {
    if (held || gap) return
    restarting = true
    abortRun?.()
  }

  function stop() {
    stopped = true
    if (gap) {
      clearTimeout(gap.id)
      gap.resolve()
    }
    resume()
    abortRun?.()
  }

  return { start, pause, resume, restartRun, stop }
}
