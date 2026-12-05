// Pure timing math shared by the audio playback engine (playback.js) and the
// strict-mode playthrough (strictPlaythrough.js). Kept free of the browser-only
// audio/DOM dependencies those modules carry, so it can be unit-tested directly.

// How far off its main note the extraction puts a grace note, per place in its
// group, in whole notes: close enough to sound with it, far enough to keep the
// order. Playback reads the main note back off it.
export const GRACE_NOTE_OFFSET_WN = 0.0001

export function tsToSeconds(ts, bpm) {
  return ts * 4 * 60 / bpm
}

// The share of the tempo the player sets that bar `barIndex` (the note model's
// sourceMeasureIndex) is played at, in strict mode and when listening: the
// `ratio` of the last of a file's `tempi` in the catalog (catalog.js) to have
// begun by then — each one a `bar` counted from 1, as the journal numbers them
// — and 1 before the first.
//
// The file's own tempo marks are not read for this. MuseScore writes the
// tempo it played each section at beside the word, and the words say what the
// player is to do while the numbers contradict them across the library: the
// Toccata's Andante at 92 is quicker than its Prestissimo at 82, the C minor
// waltz's Più lento at 165 than its Allegretto at 120. So a slowing the player
// is held to is written in the catalog, by hand, for the scores that need one.
export function tempoRatioAt(tempi, barIndex) {
  let ratio = 1
  for (const change of tempi) if (change.bar - 1 <= barIndex) ratio = change.ratio
  return ratio
}

// The tempo a bar is played at when the player sets ♩ = bpm: theirs, at the
// share of it the catalog gives the bar (`tempoRatio`, tempoRatioAt) — the
// Adagio bar of the C minor prelude at a quarter of it.
export const barBpm = (bar, bpm) => bpm * (bar.tempoRatio ?? 1)

// Where each bar of `bars`, in playback order, starts on the clock at ♩ = bpm —
// in ms from the first one's start — how long it lasts, and the tempo it is
// played at. Each bar's
// actual duration comes from OSMD (see barsOf in noteExtraction.js), so time
// signatures other than 4/4 work correctly; each its own tempo, so a bar the
// catalog slows takes that much longer and the ones after it start that much
// later.
export function barTimeline(bars, bpm) {
  let elapsedMs = 0
  return bars.map((bar) => {
    const barTempo = barBpm(bar, bpm)
    const at = { startMs: elapsedMs, durationMs: tsToSeconds(bar.duration, barTempo) * 1000, bpm: barTempo }
    elapsedMs += at.durationMs
    return at
  })
}

// When `position` into a bar of the timeline falls, in whole notes from the bar
// line: at the bar's own tempo, past its end too — a note held over it.
export const msInBar = ({ startMs, bpm }, position) => startMs + tsToSeconds(position, bpm) * 1000

// When a `timestamp` of the note model falls, in `measureData`, the bar of the
// note model `at` is the timeline entry of: a timestamp is the bar's playback
// index plus a position in it (extractNotesFromScore in noteExtraction.js).
export const msAtTimestamp = (at, measureData, timestamp) => msInBar(at, timestamp - measureData.measureIndex)

// Build the list of cursor advance timestamps (in ms from start) from allNotes
// data. Avoids traversing the OSMD cursor (which corrupts its visual state
// after EndReached+reset).
//
// The OSMD cursor stops once per vertical staff-entry container, so we emit one
// step per container (each measure's `cursorStops` holds those timestamps). This
// includes rest-only containers — a position where one hand rests while the
// other sustains a longer note. Driving the timeline off note onsets instead
// skipped those stops, so the cursor fell one position behind after every such
// container and stayed behind for the rest of the piece. A chord or an ornament
// is a single container, hence a single stop — no extra handling needed.
// `timeline` is the bars' (barTimeline).
export function buildCursorTimeline(allNotes, timeline, offsetMs = 0) {
  const steps = []

  for (let i = 0; i < allNotes.length; i++) {
    for (const offset of allNotes[i].cursorStops ?? []) {
      steps.push(offsetMs + msInBar(timeline[i], offset))
    }
  }

  return steps.sort((a, b) => a - b)
}

// Which bar `ms` falls in, given the bars in playing order and where each of
// them starts: the index of the last one that has begun, or -1 while `ms` is
// still before the first (strict mode's count-in). Both engines ask this of
// their own schedule rather than keeping a timer per bar alive to count them —
// playback of a plain list of start times, strict mode of its measure runs,
// hence `startMs` to read the start off whatever a bar is there.
export function measureIndexAt(bars, ms, startMs = (bar) => bar) {
  let i = -1
  while (i + 1 < bars.length && startMs(bars[i + 1]) <= ms) i++
  return i
}

// Number of cursor advances covered by the measures before startMeasureIndex.
// Both playback engines start their slice at startMeasureIndex and need to
// pre-advance OSMD's cursor by this many steps so it lands on the slice's first
// note (cf. scheduleCursorAdvances' skipSteps). Counts cursor stops, not
// measures or notes — a rest-only container is still a stop. When each stop
// falls is beside the point here, so this counts them rather than timing them.
export function cursorStepsBeforeMeasure(allNotes, startMeasureIndex) {
  let steps = 0
  for (let i = 0; i < Math.min(startMeasureIndex, allNotes.length); i++) {
    steps += allNotes[i].cursorStops?.length ?? 0
  }
  return steps
}
