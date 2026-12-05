// The practice journal, as the pages read it back: a line per score played on
// a day (the library's journal, the calendar's day panel), a score's own days
// (its history), and the calendar's squares, with what a year of them adds up
// to and the streaks they make. Pure: sessions in, rows out; the tracker reads
// the sessions and the names of their scores (practiceTracker.js).
import { localDayKey, shiftDayKey, sessionDay } from './days.js?v=b615efe225c8'
import { computeSessionDuration, getFullPlaythroughs, getLastMeasureEndTime, playedInFull } from './practiceTime.js?v=b615efe225c8'
import { REINFORCEMENT_CLEAN_PASSES } from './reinforcement.js?v=b615efe225c8'

// One day of the journal, its scores named by `names` (scoreId →
// { title, composer }).
export function buildDailyLog(sessions, names) {
  const scoreMap = new Map()
  for (const session of sessions) {
    if (!scoreMap.has(session.scoreId)) {
      const name = names.get(session.scoreId)
      scoreMap.set(session.scoreId, newEntry({
        scoreId: session.scoreId,
        scoreTitle: name?.title || null,
        composer: name?.composer || null,
      }))
    }
    addSession(scoreMap.get(session.scoreId), session)
  }

  return Array.from(scoreMap.values())
    .map(withPlaythroughs)
    .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
}

// A line of the journal — a score, on a day — or a day of a score's history:
// the sessions grouped under it, and what they add up to (addSession).
function newEntry(fields) {
  return {
    ...fields,
    sessions: [],
    measuresWorked: new Set(),
    measuresReinforced: new Set(),
    totalPracticeTimeMs: 0,
    lastPlayedAt: null,
  }
}

// What a session adds to the entry it is grouped under, the same for both
// groupings.
function addSession(entry, session) {
  entry.sessions.push(session)
  entry.totalPracticeTimeMs += computeSessionDuration(session)
  const lastPlayedAt = getLastMeasureEndTime(session)
  if (!entry.lastPlayedAt || lastPlayedAt > entry.lastPlayedAt) entry.lastPlayedAt = lastPlayedAt
  for (const measure of session.measures) {
    const measureIndex = Number(measure.sourceMeasureIndex)
    entry.measuresWorked.add(measureIndex)
    if (session.mode === 'training') entry.measuresReinforced.add(measureIndex)
  }
}

// A strict run of a passage — the tempo trainer's loop, or a run started
// partway — drills it as much as training does (feedback dc427f20): the bars
// these sessions' strict drills played clean REINFORCEMENT_CLEAN_PASSES times,
// in a row or not, as training fills its dots. A run of the whole score is a
// run, stopped short or not.
function drilledInStrict(sessions) {
  const passes = new Map()
  for (const session of sessions) {
    if (session.mode !== 'strict' || session.playthroughStartedAt) continue
    for (const { sourceMeasureIndex, attempts } of session.measures) {
      const bar = Number(sourceMeasureIndex)
      passes.set(bar, (passes.get(bar) ?? 0) + attempts.filter((a) => a.clean).length)
    }
  }
  return [...passes].filter(([, n]) => n >= REINFORCEMENT_CLEAN_PASSES).map(([bar]) => bar)
}

// The tail both groupings share: the sets they filled become sorted arrays,
// and their sessions become the runs through the whole score they hold.
// `timesPlayedInFull` counts by playedInFull, as the calendar and the statuses
// do — a run from before runs were timed included, which has no place in
// `fullPlaythroughs`.
// The sessions themselves stay behind: nothing on screen reads them, and the
// entries are held in the pages' reactive state.
function withPlaythroughs({ sessions, ...entry }) {
  const fullPlaythroughs = getFullPlaythroughs(sessions)
  return {
    ...entry,
    measuresWorked: Array.from(entry.measuresWorked).sort((a, b) => a - b),
    measuresReinforced: [...new Set([...entry.measuresReinforced, ...drilledInStrict(sessions)])].sort((a, b) => a - b),
    fullPlaythroughs,
    timesPlayedInFull: sessions.filter(playedInFull).length,
  }
}

// A score's days, newest first, keyed like the journal's.
export function buildScoreHistory(sessions) {
  const byDay = new Map()
  for (const session of sessions) {
    const date = sessionDay(session)
    if (!byDay.has(date)) byDay.set(date, newEntry({ date }))
    addSession(byDay.get(date), session)
  }
  return Array.from(byDay.values())
    .map(withPlaythroughs)
    .sort((a, b) => b.date.localeCompare(a.date))
}

// One row per practised day, keyed by local day ('YYYY-MM-DD'), for the
// year-at-a-glance calendar. Days with no practice are simply absent. Each day
// also keeps the same two figures per score file played on it: what the
// months below the calendar add up (practiceMonths), from this one pass.
export function buildPracticeCalendar(sessions) {
  const byDay = new Map()
  for (const session of sessions) {
    const key = sessionDay(session)
    if (!byDay.has(key)) byDay.set(key, { ...newTally(), scores: new Map() })
    const day = byDay.get(key)
    if (!day.scores.has(session.scoreId)) day.scores.set(session.scoreId, newTally())
    const practiceTimeMs = computeSessionDuration(session)
    const full = playedInFull(session) ? 1 : 0
    for (const tally of [day, day.scores.get(session.scoreId)]) {
      tally.practiceTimeMs += practiceTimeMs
      tally.timesPlayedInFull += full
    }
  }
  return byDay
}

function newTally() {
  return { practiceTimeMs: 0, timesPlayedInFull: 0 }
}

// A year of the calendar month by month, the latest first and the months
// with no practice left out: each month's time and days, and the pieces
// worked in it, the most played first, with their own time, days and full
// runs. `pieces` (scoreId → { key, scoreTitle, composer }) says what a score
// file is filed under: itself, or for a part the collection it belongs to,
// the way the library lists twenty Hanon exercises as one row. A piece links
// to the file of it played last that month — the part the library's row
// would resume.
export function practiceMonths(calendar, year, pieces) {
  const months = new Map()
  const prefix = `${year}-`
  for (const key of [...calendar.keys()].filter((k) => k.startsWith(prefix)).sort()) {
    const day = calendar.get(key)
    const monthKey = key.slice(0, 7)
    if (!months.has(monthKey)) {
      months.set(monthKey, { month: monthKey, practiceTimeMs: 0, days: 0, pieces: new Map() })
    }
    const month = months.get(monthKey)
    month.practiceTimeMs += day.practiceTimeMs
    month.days += 1
    // Two parts of a collection on one day are one day of it.
    const seen = new Set()
    for (const [scoreId, tally] of day.scores) {
      const piece = pieces.get(scoreId) ?? { key: scoreId, scoreTitle: null, composer: null }
      if (!month.pieces.has(piece.key)) month.pieces.set(piece.key, { ...piece, ...newTally(), days: 0 })
      const entry = month.pieces.get(piece.key)
      // Days run in order: the last file seen is the one played last.
      entry.scoreId = scoreId
      entry.practiceTimeMs += tally.practiceTimeMs
      entry.timesPlayedInFull += tally.timesPlayedInFull
      if (!seen.has(piece.key)) entry.days += 1
      seen.add(piece.key)
    }
  }
  return [...months.values()].reverse().map((month) => ({
    ...month,
    pieces: [...month.pieces.values()].sort((a, b) => b.practiceTimeMs - a.practiceTimeMs),
  }))
}

// What a year of the calendar adds up to. The streaks are deliberately not in
// here: a run that started in December is one run, and cutting it at 1 January
// would be an artefact of the view — practiceStreaks() reads the whole history.
export function practiceYearStats(calendar, year) {
  const prefix = `${year}-`
  let days = 0
  let practiceTimeMs = 0
  let playthroughs = 0
  for (const [key, day] of calendar) {
    if (!key.startsWith(prefix)) continue
    days += 1
    practiceTimeMs += day.practiceTimeMs
    playthroughs += day.timesPlayedInFull
  }
  return { days, practiceTimeMs, playthroughs }
}

// Runs of consecutive practised days, from a collection of day keys: the one
// ending now, and the longest anywhere in the history.
//
// The current run tolerates a silent today. Until midnight the day is still
// playable, so a streak that stands at yesterday is alive, not broken — the
// opposite reading would show "0" every morning to someone who practises
// every evening.
export function practiceStreaks(dayKeys, today = new Date()) {
  const days = new Set(dayKeys)

  let longest = 0
  let run = 0
  let previous = null
  for (const key of [...days].sort()) {
    run = previous && shiftDayKey(previous, 1) === key ? run + 1 : 1
    previous = key
    if (run > longest) longest = run
  }

  const todayKey = localDayKey(today)
  let cursor = days.has(todayKey) ? todayKey : shiftDayKey(todayKey, -1)
  let current = 0
  while (days.has(cursor)) {
    current += 1
    cursor = shiftDayKey(cursor, -1)
  }

  return { current, longest }
}

// Colour bands for a day's square, in minutes of practice. Fixed rather than
// relative to the year's own maximum: the grid is there to say whether a day
// was a real practice day, and a scale stretched to fit one marathon Sunday
// would repaint every ordinary half-hour as pale.
const LEVEL_THRESHOLDS_MS = [10, 30, 60].map((minutes) => minutes * 60 * 1000)

// Every level a day can be painted in, "nothing" included: what the legend
// draws, counted up to levelFor's darkest so that it ends on the colour of a
// long day. styles.css supplies a colour per level.
export const LEVELS = Array.from({ length: levelFor(Infinity) + 1 }, (_, level) => level)

export function levelFor(practiceTimeMs) {
  if (!practiceTimeMs) return 0
  let level = 1
  for (const limit of LEVEL_THRESHOLDS_MS) {
    if (practiceTimeMs >= limit) level += 1
  }
  return level
}
