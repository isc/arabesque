// How well a piece is known by heart, read off its sessions: the days each bar
// was played from memory, and the days the whole of it was — what the
// history's memory map draws (pieceGoals.js) and the status above Répertoire is
// earned by (aggregates.js).
//
// Nothing here is ever written on a session. An attempt says what happened —
// masked or not, shown again or not, its wrong notes, its holes — and whether
// that makes a bar known is worked out from those, so the rule can change and
// every session already played be read again by the new one
// (AGGREGATES_VERSION). Pure: a memory and a session in, the memory out.
import { TWO_HANDS, attemptHands } from './hands.js'
import { byStartedAt, localDayKey, sessionDay } from './days.js'
import { playthroughOf } from './practiceTime.js'

// A bar is known once played from memory on this many different days: a bar
// looped until it comes out clean is in the fingers for ten minutes, and only
// another day says whether it stayed.
export const DAYS_TO_KNOW = 3
// The piece is known once run from memory on this many different days, one of
// those runs the first of its day: the one played cold, which says what the
// days before left.
export const RUN_DAYS = 3

// A bar played from memory: its notes masked, both hands, the whole of it,
// never shown again, and clean — no wrong note, no hole in it nor on the way
// in, where a stall is the bar's first notes not coming. To the click, `clean`
// is no wrong note and none missed, and a stall is a note missed: the click
// waits for nobody.
//
// A bar shown after two wrong keys, as the app did until 2026-12-13, was
// filed as peeked at and stays so: nothing in the attempt tells it from a
// blank.
export function fromMemory(attempt) {
  return Boolean(attempt.byHeart) &&
    !attempt.peeked &&
    !attempt.partial &&
    Boolean(attempt.clean) &&
    !attempt.hesitations &&
    !attempt.entryHole &&
    attemptHands(attempt) === TWO_HANDS
}

// The run a session holds, if it went through the whole piece: the day it
// started on, and whether it was played from memory — every bar of it masked,
// both hands, none shown again. To the click nothing can be shown, and a run
// counts with no note missed.
function runOf(session) {
  if (!session.completedAt || !session.playthroughStartedAt) return null
  const { hands, byHeart, strict } = playthroughOf(session)
  return {
    day: localDayKey(session.playthroughStartedAt),
    fromMemory: hands === TWO_HANDS && Boolean(byHeart) && byHeart.peeked.length === 0 && !strict?.missed,
  }
}

// What an aggregate row keeps of it (`memory`): per bar, the days it was
// played from memory, and the days the piece was run from memory — the latest
// of each, as many as the rule asks for — with the latest day whose first run
// was one of those. `lastRunDay` is the day of the last run of any kind, which
// is how the next one knows whether it is its day's first.
const emptyMemory = () => ({ bars: {}, runDays: [], firstRunDay: null, lastRunDay: null })

// `day` among `days`, the latest `keep` of them, oldest first.
const withDay = (days = [], day, keep) => (days.includes(day) ? days : [...days, day].sort().slice(-keep))

// Credits one ended session to a piece's memory — `memory` left out for a
// piece that has none yet — and returns it, or nothing still when the session
// says nothing of it. Sessions come oldest first, as the tracker folds them: a
// run filed out of turn, after a later day's, is never its day's first.
export function foldMemory(memory, session) {
  const known = (session.measures ?? []).filter((measure) => (measure.attempts ?? []).some(fromMemory))
  const run = runOf(session)
  if (!memory && known.length === 0 && !run) return memory
  memory ??= emptyMemory()

  const day = sessionDay(session)
  for (const { sourceMeasureIndex } of known) {
    memory.bars[sourceMeasureIndex] = withDay(memory.bars[sourceMeasureIndex], day, DAYS_TO_KNOW)
  }

  if (run) {
    const first = !(memory.lastRunDay >= run.day)
    if (first) memory.lastRunDay = run.day
    if (run.fromMemory) {
      memory.runDays = withDay(memory.runDays, run.day, RUN_DAYS)
      if (first) memory.firstRunDay = run.day
    }
  }
  return memory
}

// A piece's memory from its sessions, in any order.
export function memoryOf(sessions) {
  return [...sessions].sort(byStartedAt).reduce(foldMemory, undefined)
}

// The days a bar was played from memory, up to DAYS_TO_KNOW of them.
export const memoryDays = (memory, bar) => memory?.bars[bar] ?? []

// How far a piece is along what knowing it by heart asks, `have` against
// `need`, in the shape of aggregates' statusRules: every bar known — of
// `bars`, the bars the piece has, one at least — the runs from memory, and the
// one among them that opened its day.
export function memoryRules(memory, bars) {
  return {
    bars: {
      have: bars.filter((bar) => memoryDays(memory, bar).length >= DAYS_TO_KNOW).length,
      need: Math.max(1, bars.length),
      times: DAYS_TO_KNOW,
    },
    runs: { have: memory?.runDays.length ?? 0, need: RUN_DAYS },
    firstRun: { have: memory?.firstRunDay ? 1 : 0, need: 1 },
  }
}
