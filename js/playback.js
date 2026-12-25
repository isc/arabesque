import { isTestEnv, scrollSystemIntoView } from './utils.js?v=02a0dd8e8db9'
import {
  tsToSeconds,
  barTimeline,
  msAtTimestamp,
  buildCursorTimeline,
  cursorStepsBeforeMeasure,
  measureIndexAt,
  GRACE_NOTE_OFFSET_WN,
} from './playbackTiming.js?v=02a0dd8e8db9'
import { BPM_DEFAULT } from './bpmStepper.js?v=02a0dd8e8db9'
import { isNoteActiveForHands } from './noteExtraction.js?v=02a0dd8e8db9'
import { watchCursorPaint } from './cursorLag.js?v=02a0dd8e8db9'

// The three states the transport can be in. Paused is not stopped: the piece is
// still on the stand at the bar it was held at.
const STOPPED = 'stopped'
const PLAYING = 'playing'
const PAUSED = 'paused'

let piano = null
// The sampler's load while it is still in flight (see ensurePianoLoaded).
let pianoLoading = null
let midiState = null
let scheduledTimeouts = []
let activeNotes = new Set()
// One field rather than a playing flag beside a paused one: "playing and paused
// at once" is then not something a mutation can leave behind.
let transport = STOPPED
let onTransportChange = null
let activeOsmd = null
let activeAllNotes = null
// Where the running schedule started and where each of its measures falls from
// that instant — enough for ⏸, ▶ and a tempo change to say which bar is
// sounding, without a timer per bar to keep a counter up to date.
let scheduleStartedAt = 0
let scheduleFirstMeasure = 0
let scheduleMeasureOffsetsMs = []
// The bar the piece is held at, and where ▶ picks it up. Only meaningful while
// paused; stop() puts it back to the top.
let heldAtMeasure = 0
// Counts each play() and stop(), for a play() waiting on the samples to tell
// whether another has come since.
let asks = 0
// The cursor's run: its timeouts, and its steps being followed to the screen
// (cursorLag.js). One at a time, as there is one cursor.
let cursorTimeouts = []
let cursorPaint = null
// The tempo to play at, in BPM. Null until the page sets one, so a score
// listened to before anything is chosen goes at the tempo it is written at.
let playbackBpm = null
// The hands the piece is heard with — the MD / MG toggles, so the hand the
// player is working alone is the one they hear (feedback 42499ee5).
let playbackHands = { right: true, left: true }

const GRACE_NOTE_DURATION_S = 0.08

// How long a grace note sounds: GRACE_NOTE_DURATION_S, but those that follow their
// note are squeezed if need be so the last of them ends with the bar.
function graceDurationMs(noteData, mainMs, barEndMs) {
  const fullMs = GRACE_NOTE_DURATION_S * 1000
  if (!noteData.isAfterGrace) return fullMs
  return Math.min(fullMs, (barEndMs - mainMs) / (noteData._graceCount + 1))
}

// The gap between two notes of a rolled chord, bottom to top. A fixed time, not
// a share of the beat: a roll is a gesture of the hand, about as quick at any
// tempo — only squeezed when the chord is too short to hold it (rollOffsetMs).
const ARPEGGIO_STEP_MS = 40

// How hard playback presses each key. The engine has no dynamics of its own, so
// this one value *is* the playback level, and it has to sit well under the touch
// of someone practising: the piece is there to be heard *under* the player, who
// should never have to reach for the instrument's volume knob before ▶ Écouter
// and again before playing. It was 89, a forte (feedback 15ae51f5); then 64, an
// mp, which still had the player turning the piano down every time (feedback
// 70a4f378). 40 is a piano.
//
// Deliberately a velocity and not a volume (CC 7) or expression (CC 11)
// message: a CC turns the instrument itself down, and would have to be restored
// on every way playback can end — ⏹, a seek, the last note, a closed tab, a
// pulled cable — any one of them missed leaving the piano quiet under the
// player's own hands. A velocity only describes the note it is sent with, so
// there is nothing to put back.
const PLAYBACK_VELOCITY_BYTE = 40
const PLAYBACK_VELOCITY = PLAYBACK_VELOCITY_BYTE / 127

export function initPlayback(externalMidiState = null) {
  midiState = externalMidiState
  return {
    play,
    pause,
    seekToMeasure,
    setTempo,
    setHands,
    stop,
    setOnTransportChange: (fn) => { onTransportChange = fn },
    get transport() { return transport },
    get currentMeasureIndex() { return currentMeasure() },
  }
}

// Where the score's own sound goes: the player's instrument when one is
// connected, the app's sampler when there is nothing to send to.
//
// The app was briefly asked to make *all* of the sound instead (#308) — the
// keys and pedal under the player's fingers echoed through this same sampler,
// and playback taken off MIDI — so that the piece, the playing and the
// metronome would all reach headphones plugged into the piano. Withdrawn: the
// sampler is a one-velocity instrument and sounded like it under live playing,
// and notes intermittently stuck, which is silence under the hands and worse
// than the instrument it replaced. It looks like a small step from here, since
// this sampler already answers ▶ Écouter whenever no instrument is connected.
// It is not: sounding a scheduled score is not sounding a player.
function playbackGoesToInstrument() {
  return !!midiState?.midiOutput
}

function sendMidi(midiBytes, pianoFn) {
  if (playbackGoesToInstrument()) {
    midiState.midiOutput.send(midiBytes)
  } else if (piano) {
    pianoFn(piano)
  }
}

function noteOn(midiNumber) {
  activeNotes.add(midiNumber)
  sendMidi(
    [0x90, midiNumber, PLAYBACK_VELOCITY_BYTE],
    (p) => p.keyDown({ midi: midiNumber, velocity: PLAYBACK_VELOCITY }),
  )
}

function noteOff(midiNumber) {
  activeNotes.delete(midiNumber)
  sendMidi([0x80, midiNumber, 0], (p) => p.keyUp({ midi: midiNumber }))
}

function pedalDown() {
  sendMidi([0xB0, 64, 127], (p) => p.pedalDown())
}

function pedalUp() {
  sendMidi([0xB0, 64, 0], (p) => p.pedalUp())
}

function ensurePianoLoaded() {
  if (playbackGoesToInstrument()) return
  // Under test, play silently. The samples are a ~6s CDN download, and it sits
  // between the click on ▶ Écouter and the button becoming ⏹ Stop — so a test
  // asserting that transition was really asserting that a CDN answered within
  // Capybara's 10s, which it does until the machine is busy. Everything the
  // tests do check — scheduling, the cursor, the transport — runs without it, and
  // sendMidi() already no-ops when there is neither an output nor a piano.
  if (isTestEnv()) return
  // The load is remembered, not just its result: `piano` is only assigned once
  // the samples are in, so a second call while they are coming — ▶ Écouter
  // pressed twice during the download — would build a whole second sampler and
  // pull a whole second sample set.
  //
  // Imported here, not at the top of the module: @tonejs/piano pulls in Tone
  // (~400KB with its dependencies) and the score page's whole module graph hangs
  // off this file, so a static import made every score wait on a bundle that is
  // only needed once someone presses ▶ Écouter — and only when no MIDI output is
  // connected to play through instead.
  //
  // Forgotten once it has failed, so that the next ▶ fetches the samples again.
  // Tone is who says so: the sampler's own load() only ever answers when every
  // sample is in, and offline left ▶ Écouter dead for as long as the page lived.
  pianoLoading ??= (async () => {
    const [{ Piano }, { loaded: samplesFetched }] = await Promise.all([import('@tonejs/piano'), import('tone')])
    const loaded = new Piano({ velocities: 1 })
    loaded.toDestination()
    await Promise.all([loaded.load(), samplesFetched()])
    piano = loaded
  })().catch((error) => {
    pianoLoading = null
    throw error
  })
  return pianoLoading
}

export function getBPM(osmdInstance) {
  const sm = osmdInstance.Sheet?.SourceMeasures?.[0]
  const tempo = sm?.TempoExpressions?.[0]?.InstantaneousTempo
  if (!tempo) return sm?.TempoInBPM || BPM_DEFAULT
  const beatUnitToQuarter = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25 }
  const ratio = beatUnitToQuarter[tempo.beatUnit] ?? 1
  if (tempo.dotted) return tempo.tempoInBpm * ratio * 1.5
  return tempo.tempoInBpm * ratio
}

// Fixed ornament note duration (in whole-note fractions) for mordents.
// Mordents have a conventional speed independent of the parent note's value.
// Turns are different: they span the written note.
const ORNAMENT_NOTE_DURATION_WN = 1 / 16

// A trill's speed, the thirty-second notes an edition spells one out in. It
// goes on at that pace for as long as its note sounds.
const TRILL_NOTE_DURATION_WN = 1 / 32

// Recalculate timings for ornaments and grace notes for audio playback.
//
// Ornaments: the note extractor uses ORNAMENT_NOTE_OFFSET=0.00001 between notes (for keyboard
// matching order), which collapses them to the same instant for audio.
// - Mordents: fixed duration per note (tempo-relative, not parent-note-relative)
// - Turns: evenly spread over the written note. A delayed turn instead holds the
//   principal on the beat for _turnDelay (set by expandOrnamentNotes in
//   noteExtraction.js) and plays the turn proper over the note's final stretch, so
//   audio and the keyboard matcher realize the delayed turn the same way.
//   Mordents and turns ring their last note on for as long as the note sounds.
// - Trills: alternate their two pitches at TRILL_NOTE_DURATION_WN for as long as
//   the note sounds, ending on the one they began with.
// - isTrillEnd sentinels: skipped (only used by the keyboard matching engine)
//
// Arpeggiated chords: each note is marked with its place in the roll (markArpeggioRolls).
//
// Grace notes: the extractor places them GRACE_NOTE_OFFSET_WN apart on one side of
// their main note (≈0.2ms at 120 BPM — effectively with it). Here we schedule them so
// the last ends exactly as the main note starts, or, for those that follow it
// (isAfterGrace), so the first starts one grace note after it.
export function expandOrnamentTimings(notes) {
  const ornamentGroups = new Map()
  const arpeggioChords = new Map()
  const result = []
  let graceGroup = []

  function flushGraceGroup() {
    if (graceGroup.length === 0) return
    const n = graceGroup.length
    const after = graceGroup[0].isAfterGrace
    // mainTs is the timestamp of the note the grace notes precede, or follow
    const mainTs = after
      ? graceGroup[0].timestamp - GRACE_NOTE_OFFSET_WN
      : graceGroup[n - 1].timestamp + GRACE_NOTE_OFFSET_WN
    for (let i = 0; i < n; i++) {
      // _graceOffset: how many grace note durations before mainTs this note starts
      // Last note (i=n-1): starts 1 duration before mainTs, ends exactly at mainTs.
      // Negative for grace notes that follow it: the first starts 1 duration after.
      result.push({ ...graceGroup[i], _graceMainTs: mainTs, _graceOffset: after ? -(i + 1) : n - i, _graceCount: n })
    }
    graceGroup = []
  }

  for (const noteData of notes) {
    if (noteData.isTrillEnd) continue
    if (noteData.isTrillNote || noteData.isTurnNote || noteData.isMordentNote) {
      flushGraceGroup()
      const group = ornamentGroups.get(noteData.note) ?? []
      if (group.length === 0) ornamentGroups.set(noteData.note, group)
      group.push(noteData)
    } else if (noteData.isGrace) {
      if (graceGroup.length > 0 && graceGroup[0].isAfterGrace !== noteData.isAfterGrace) flushGraceGroup()
      graceGroup.push(noteData)
    } else if (noteData.note?.Arpeggio && !noteData.isTieContinuation) {
      // A copy, as the roll is marked on it: the extractor's own objects stay clean.
      flushGraceGroup()
      const rolled = { ...noteData }
      const chord = arpeggioChords.get(rolled.timestamp) ?? []
      if (chord.length === 0) arpeggioChords.set(rolled.timestamp, chord)
      chord.push(rolled)
      result.push(rolled)
    } else {
      flushGraceGroup()
      result.push(noteData)
    }
  }
  flushGraceGroup()

  for (const [parentNote, groupNotes] of ornamentGroups) {
    const baseTs = groupNotes[0].timestamp
    const isTurn = groupNotes[0].isTurnNote
    const turnDelay = groupNotes[0]._turnDelay ?? 0
    // How long the decorated note sounds: its value, or the whole tie it starts
    // -- where each tied note after the first strikes nothing, and a trilled one
    // is only a sentinel, skipped above.
    const { soundTs } = groupNotes[0]

    if (groupNotes[0].isTrillNote) {
      // The nearest odd count to the trill's speed, the written three at least.
      const count = Math.max(groupNotes.length, 2 * Math.round((soundTs / TRILL_NOTE_DURATION_WN - 1) / 2) + 1)
      const noteDuration = soundTs / count
      for (let i = 0; i < count; i++) {
        result.push({ ...groupNotes[i % 2], timestamp: baseTs + i * noteDuration, _ornamentDuration: noteDuration })
      }
      continue
    }

    if (isTurn && turnDelay > 0) {
      // Delayed turn: hold the principal (groupNotes[0]) on the beat for turnDelay,
      // then play the turn proper over the remainder of the note. Mirrors the
      // keyboard-matcher timing set in expandOrnamentNotes (noteExtraction.js).
      const turnNoteDuration = (parentNote.Length.RealValue - turnDelay) / (groupNotes.length - 1)
      result.push({ ...groupNotes[0], timestamp: baseTs, _ornamentDuration: turnDelay })
      for (let j = 1; j < groupNotes.length; j++) {
        result.push({ ...groupNotes[j], timestamp: baseTs + turnDelay + (j - 1) * turnNoteDuration, _ornamentDuration: turnNoteDuration })
      }
    } else {
      const noteDuration = isTurn ? parentNote.Length.RealValue / groupNotes.length : ORNAMENT_NOTE_DURATION_WN
      for (let i = 0; i < groupNotes.length; i++) {
        result.push({ ...groupNotes[i], timestamp: baseTs + i * noteDuration, _ornamentDuration: noteDuration })
      }
    }

    // The group's last note, just pushed, rings on to the end of the sound.
    const last = result.at(-1)
    last._ornamentDuration = Math.max(last._ornamentDuration, baseTs + soundTs - last.timestamp)
  }

  result.sort((a, b) => a.timestamp - b.timestamp)
  markArpeggioRolls(arpeggioChords)
  return result
}

// OSMD's ArpeggioType for <arpeggiate direction="down"/>. Every other kind —
// up, or no direction at all — rolls from the bottom.
const ROLL_DOWN = 3

// Chords written with an arpeggio sign (<arpeggiate/>) are rolled, not struck:
// each note gets `_roll`, its place in the roll, which startPlayback turns into
// a delay. OSMD sets `note.Arpeggio` only on notes carrying the sign, so a
// <non-arpeggiate/> bracket, which it does not parse into one, stays a block.
//
// Every arpeggiated note sounding at the same instant rolls as one, across both
// staves. MusicXML tells simultaneous arpeggios apart with a `number`, which
// OSMD does not keep — and no score in the library writes one, so a sign drawn
// over both staves and a sign on each come out of the file the same. One sweep
// from the bass to the top is the reading that is right for the first and still
// sounds like the second.
function markArpeggioRolls(chords) {
  for (const chord of chords.values()) {
    if (chord.length < 2) continue
    const down = chord.some((n) => n.note.Arpeggio.type === ROLL_DOWN)
    chord.sort((a, b) => (down ? b.midiNumber - a.midiNumber : a.midiNumber - b.midiNumber))
    const shortestWn = Math.min(...chord.map((n) => n.note.Length.RealValue))
    chord.forEach((n, index) => { n._roll = { index, steps: chord.length - 1, shortestWn } })
  }
}

// How late a rolled note sounds after the chord's beat. The whole roll takes at
// most half the chord's shortest note, so the top of a quick chord still sounds
// before the next one — and every note is held to the chord's end.
export function rollOffsetMs({ index, steps, shortestWn }, bpm) {
  const room = tsToSeconds(shortestWn, bpm) * 1000 / 2
  return index * Math.min(ARPEGGIO_STEP_MS, room / steps)
}

// Puts the cursor on its starting stop, `skipSteps` into the score.
function placeCursor(cursor, skipSteps) {
  // Hidden for the walk to the starting stop: OSMD's next() lays the cursor out
  // and writes it to the DOM at every step while it is visible, so skipping to
  // bar 131 of a Ballade cost 209ms of that instead of 39ms — and it is paid
  // again on each ⏸, ▶, seek and tempo change. The loop is synchronous, so
  // nothing is painted in between and the cursor never blinks.
  cursor.hide()
  cursor.reset()
  for (let i = 0; i < skipSteps; i++) cursor.next()
  cursor.show()
  syncCursorStyle(cursor)
}

// Schedule cursor.next() advances on the given timeline, whose first time is
// that of the stop the cursor starts on. The caller tearing its run down
// cancels them with cancelCursorAdvances().
//
// The page follows the cursor a system at a time (scrollSystemIntoView), and
// goes to the first one now rather than at that first time: a strict run's is
// the end of its count-in, and the sheet must not move on the downbeat the
// player is reading it for. A passage played again and again, a strict loop
// or a drill, leaves the page where it is while `staysPut` says so: while all
// of it is on screen (passageStaysPut in musicxml.js).
//
// Each step is followed to the screen, and a run that painted late is recorded
// for a feedback report (cursorLag.js).
export function scheduleCursorAdvances(cursor, cursorTimes, { skipSteps = 0, staysPut = () => false } = {}) {
  placeCursor(cursor, skipSteps)
  let lastCursorTop = null
  // Whether it scrolled the page.
  const followCursor = () => {
    const el = cursor.cursorElement
    const scoreSvg = document.querySelector('#score svg')
    if (!el || !scoreSvg) return false
    const rect = el.getBoundingClientRect()
    // How far down the score, not down the page: a band coming up over the
    // score moves everything under it, and that is no change of system.
    const top = rect.top - scoreSvg.getBoundingClientRect().top
    const moved = lastCursorTop === null || Math.abs(top - lastCursorTop) > 10
    const scrolls = moved && !staysPut()
    if (scrolls) scrollSystemIntoView(rect.top, scoreSvg)
    lastCursorTop = top
    return scrolls
  }
  followCursor()
  const paint = cursorPaint = watchCursorPaint(cursorTimes, performance.now())
  cursorTimeouts = cursorTimes.slice(1).map((t, i) => setTimeout(() => {
    const firedAt = performance.now()
    cursor.next()
    syncCursorStyle(cursor)
    const scrolled = followCursor()
    paint.fired(i + 1, firedAt, performance.now(), cursor.iterator.CurrentMeasureIndex + 1, scrolled)
  }, t))
}

// The run scheduleCursorAdvances started is over: what it had still to do is
// cancelled, frames included, and its lag recorded if it had any.
export function cancelCursorAdvances() {
  for (const id of cursorTimeouts) clearTimeout(id)
  cursorTimeouts = []
  cursorPaint?.end()
  cursorPaint = null
}

// Pins what would otherwise undo OSMD's cursor image, inline because CSS alone
// cannot: its height, which OSMD writes only as an attribute that any
// `img { height: auto }` rule collapses (the stylesheet once had one), and its
// z-index, which OSMD's adjustToBackgroundColor() resets to -1 inline.
function syncCursorStyle(cursor) {
  const el = cursor.cursorElement
  if (!el) return
  el.style.height = el.getAttribute('height') + 'px'
  el.style.zIndex = '10'
}

function hideCursor() {
  if (activeOsmd?.cursor) {
    activeOsmd.cursor.hide()
    activeOsmd.cursor.reset()
  }
}

// Cancel all pending events and silence the instrument, without touching the
// playing flag or cursor — shared by stop() (which then tears down) and
// seekToMeasure() (which immediately reschedules from the clicked measure).
function clearSchedule() {
  for (const id of scheduledTimeouts) clearTimeout(id)
  scheduledTimeouts = []
  cancelCursorAdvances()
  // Release every note still sounding — their scheduled noteOff timeouts were
  // just cancelled, so without this they would ring indefinitely.
  for (const midiNumber of [...activeNotes]) noteOff(midiNumber)
  pedalUp()
  if (playbackGoesToInstrument()) {
    midiState.midiOutput.send([0xB0, 123, 0]) // All Notes Off
  }
}

// Which bar is sounding, worked out from the clock rather than tracked: the
// schedule already knows where every bar line falls, so the answer is a walk
// over those offsets instead of a timer per bar kept alive to update a counter.
// Held or stopped, the answer is the bar ▶ would start from.
function currentMeasure() {
  if (transport !== PLAYING) return heldAtMeasure
  const elapsed = performance.now() - scheduleStartedAt
  return scheduleFirstMeasure + Math.max(0, measureIndexAt(scheduleMeasureOffsetsMs, elapsed))
}

// The transport and the bar it is held at are what the page mirrors, and they
// only ever move through here — so the page is told once, from the one place,
// instead of every caller remembering to ask.
function setTransport(next, measure = heldAtMeasure) {
  transport = next
  heldAtMeasure = measure
  onTransportChange?.()
}

function stop() {
  asks++
  if (transport === STOPPED) return
  clearSchedule()
  setTransport(STOPPED, 0)
  hideCursor()
}

// Holds the piece where it is: everything pending is cancelled, but the measure
// it had reached and the cursor stay, so play() resumes from that bar. Resuming
// from the bar line rather than from the exact instant is deliberate — it is
// where a pianist picks a piece back up, and it is the one point the schedule
// can be rebuilt from without re-deriving every note's remaining duration.
function pause() {
  if (transport !== PLAYING) return
  const heldAt = currentMeasure()
  clearSchedule()
  setTransport(PAUSED, heldAt)
  showCursorAtMeasure(heldAt)
}

// Starts the piece, or picks it up where ⏸ left it. Stopping is stop()'s job:
// this is only ever the ▶ side, so a second ▶ while it plays changes nothing.
async function play(allNotes, osmdInstance) {
  if (transport === PLAYING) return
  const ask = ++asks
  await ensurePianoLoaded()
  // The samples can take seconds to come: ▶ again meanwhile, another mode, or a
  // strict run.
  if (ask !== asks) return
  startPlayback(allNotes, osmdInstance, heldAtMeasure)
}

// Where the piece is played from: live, a clicked measure is jumped to at once
// (cancel the pending schedule, reschedule from there); paused, it becomes the
// bar ▶ will resume at, and the cursor moves there to say so. No-op when
// nothing is going on, so a measure click then falls through to its
// non-playback handler. The piano is already loaded, so this runs synchronously
// from the click handler.
function seekToMeasure(measureIndex) {
  if (!activeAllNotes || !activeOsmd) return
  if (transport === PAUSED) {
    setTransport(PAUSED, measureIndex)
    showCursorAtMeasure(measureIndex)
    return
  }
  if (transport !== PLAYING) return
  clearSchedule()
  startPlayback(activeAllNotes, activeOsmd, measureIndex)
}

// The tempo the piece is heard at, kept across pieces so it is chosen once.
// Changing it mid-piece takes effect from the bar being played, so the player
// hears the new tempo without being sent back to the top.
function setTempo(bpm) {
  if (!Number.isFinite(bpm) || bpm <= 0 || bpm === playbackBpm) return
  const resumeAt = currentMeasure()
  playbackBpm = bpm
  if (transport === PLAYING) seekToMeasure(resumeAt)
}

// The hands to hear. Like the tempo, a change mid-piece takes effect from the
// bar being played.
function setHands(hands) {
  playbackHands = { ...hands }
  if (transport === PLAYING) seekToMeasure(currentMeasure())
}

function bpmFor(osmdInstance) {
  return playbackBpm ?? getBPM(osmdInstance)
}

// Puts the cursor on a measure's first stop, and leaves the page where the
// player has it: nothing is being played for it to follow.
function showCursorAtMeasure(measureIndex) {
  const cursor = activeOsmd?.cursor
  if (cursor) placeCursor(cursor, cursorStepsBeforeMeasure(activeAllNotes, measureIndex))
}

function startPlayback(allNotes, osmdInstance, startMeasureIndex = 0) {
  activeOsmd = osmdInstance
  activeAllNotes = allNotes
  const bpm = bpmFor(osmdInstance)
  const cursorSkipSteps = cursorStepsBeforeMeasure(allNotes, startMeasureIndex)
  const playNotes = allNotes.slice(startMeasureIndex)
  // Each bar at its own tempo, the one the catalog gives it (barBpm): the
  // Adagio bar of the C minor prelude is heard as slow as it is played.
  const timeline = barTimeline(playNotes, bpm)
  // Where this schedule's bar lines fall, for currentMeasure() to read the
  // sounding bar off the clock.
  scheduleStartedAt = performance.now()
  scheduleFirstMeasure = startMeasureIndex
  scheduleMeasureOffsetsMs = timeline.map((bar) => bar.startMs)
  let maxEndMs = 0

  for (let i = 0; i < playNotes.length; i++) {
    const measureData = playNotes[i]
    const bar = timeline[i]
    const msAt = (timestamp) => msAtTimestamp(bar, measureData, timestamp)
    const barEndMs = bar.startMs + bar.durationMs
    const notes = expandOrnamentTimings(measureData.notes)

    for (const n of notes) {
      let startMs, durationMs

      if (n._graceMainTs !== undefined) {
        const mainMs = msAt(n._graceMainTs)
        durationMs = graceDurationMs(n, mainMs, barEndMs)
        startMs = Math.max(0, mainMs - n._graceOffset * durationMs)
      } else {
        startMs = msAt(n.timestamp)
        durationMs = tsToSeconds(n._ornamentDuration ?? n.soundTs, bar.bpm) * 1000
        if (n._roll) {
          const offset = rollOffsetMs(n._roll, bar.bpm)
          startMs += offset
          durationMs -= offset
        }
      }

      // The other hand's notes are still timed, so the listening ends with the
      // piece rather than with the last note the hand being heard plays.
      maxEndMs = Math.max(maxEndMs, startMs + durationMs)
      if (!isNoteActiveForHands(n, playbackHands)) continue

      if (!n.isTieContinuation) {
        scheduledTimeouts.push(setTimeout(() => noteOn(n.midiNumber), startMs))
      }
      scheduledTimeouts.push(setTimeout(() => noteOff(n.midiNumber), startMs + durationMs))
    }

    for (const pe of measureData.pedalEvents || []) {
      const eventMs = msAt(pe.timestamp)
      scheduledTimeouts.push(setTimeout(pe.type === 'pedalDown' ? pedalDown : pedalUp, eventMs))
    }
  }

  if (osmdInstance.cursor) {
    const cursorSteps = buildCursorTimeline(playNotes, timeline)
    scheduleCursorAdvances(osmdInstance.cursor, cursorSteps, { skipSteps: cursorSkipSteps })
  }

  setTransport(PLAYING)
  scheduledTimeouts.push(setTimeout(stop, maxEndMs + 500))
}
