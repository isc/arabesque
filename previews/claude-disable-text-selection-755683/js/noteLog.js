// Every key the player presses and lets go, and what the score made of it: the
// raw material for reading a practice session after the fact — which note of
// bar 33 the run keeps stalling on, which hand comes in late at a join, what
// the wrong notes of bar 31 actually are. The session record only keeps a
// count per measure (practiceTracker.js), which says that something went
// wrong and not what.
//
// Kept per session, in segments of at most SEGMENT_EVENTS events, each its
// own record (storage.js): a segment is written whole once, never rewritten as
// it grows, and a page that goes away mid-session leaves the one under way
// for the next page to write (leave). A segment is columns rather than an
// object per event — ~17 bytes an event, a note being two, down and up:
//
//   t   ms since the segment started (startedAt)
//   e   one character per event:
//         d  a key down the score took: the note `n` of playback bar `b`
//         w  a wrong key: `n` is the note that was owed, in bar `b`
//         x  a key down nothing took or judged — between two bars, under a
//            trill — or that strict mode let through: a grace note, a key
//            past the run's end, more of an ornament already charged
//         D  a key down strict mode took in tempo: the note `n` of playback
//            bar `b`, `o` ms from the note's beat. Every key of an ornament,
//            with the verdict its first earned
//         E  the same, off tempo early; L  off tempo late
//         W  a wrong key in strict mode: `n` the note it was put against, `o`
//            ms from that note's beat — or with none due, a key in a rest,
//            `n` -1 and `b` the bar it fell in, if any
//         M  a note strict mode asked for and was not given, `p` its pitch:
//            written as its last chance to be played went by, `o` ms after
//            its beat
//         u  a key up
//         p  the sustain pedal, `p` holding its value
//         h  the hands ticked, `p` holding 1 for the right, 2 for the left, 3
//            for both: at the head of every segment, and whenever they change.
//            A log from before it was written was played with both
//         c  block chords, plaqué (musicxml.js), `p` 1 on and 0 off:
//            whenever they change, and after the `h` at the head of a segment
//            while they are on
//         y  by heart, the notes masked (musicxml.js), `p` 1 on and 0 off:
//            written as block chords are
//         k  a peek: by heart, the playback bar `b` shown again
//   p   the MIDI note (or the pedal's value, the hands ticked, block chords,
//       by heart)
//   v   the velocity, 0 for a key up and the pedal
//   n   an index into `keys`, the notes' fingering keys (fingeringKeys.js),
//       or -1
//   b   the playback index of the bar (noteExtraction.js), or -1
//   o   for a D, E, L, W or M, ms from the beat of the note `n` to the
//       event, negative ahead of it — so that the event's time less `o` is
//       when the click asked for the note; 0 for any other event, and for an
//       M written before it had one. Only in a segment that has one of those
//
// Strict mode has codes of its own, in capitals, because its keys answer to
// the click rather than to a cursor that waits: read as free play's `d` and
// `w`, a run to the click would look as steady as the click itself to
// whatever reads the log for hesitations (noteLogAnalysis.js), which
// reinforcement ranks what it offers by. It judges such a run by the click
// instead.
//
// The session itself says the score and the mode. A segment's id is its
// session's, then its number in it (`<session id>:<n>`), and a session's id
// opens on the epoch ms it started at (practiceTracker.js): what sync and
// pruning read a segment's session and age from, without reading the segment.
// Segments go up with sync (sync.js), which keeps them aside once the server
// has them, for the analysis of their score (noteLogAnalysis.js): a score
// keeps its last sessions' at hand (keepScoreNoteLogs), and nothing is kept
// past RETENTION_DAYS, sent or not — all a player who never signs in has.
import { recordError } from './errorLog.js?v=320fd484910c'
import { scopedKey } from './profiles.js?v=320fd484910c'
import { recentSessions } from './reinforcement.js?v=320fd484910c'
import { STRICT_CODES } from './noteLogAnalysis.js?v=320fd484910c'

export const SEGMENT_EVENTS = 500
export const RETENTION_DAYS = 60

// A continuous pedal sends dozens of values a press, where a switch sends
// two: kept from one band of PEDAL_BAND to the next, which still tells a half
// pedal, and always at rest and fully down.
const PEDAL_BAND = 16

// Where the segment under way waits when the page goes, for the next page to
// write: IndexedDB writes started on the way out are not to be counted on,
// which is how sessions came to be stranded (practiceTracker.js). The
// profile's own, like the database the segment belongs in.
export const PENDING_NOTE_LOG_KEY = scopedKey('arabesque:pending-note-log')

// The session a segment id belongs to.
export const sessionOfSegment = (id) => id.slice(0, id.lastIndexOf(':'))

// When the note log shipped (#479): a session started before has none, here
// or on the server, and is not asked for. Moot once it is RETENTION_DAYS old,
// in December 2026, and to go then.
export const NOTE_LOG_SINCE = Date.parse('2026-10-17T13:00:00Z')
const DAY_MS = 24 * 60 * 60 * 1000

// The sessions of a score whose note logs are kept at hand and read back
// (fragmentSuggestions.js): its last ones ended, the window reinforcement
// reads.
export const noteLogWindow = (sessions) => recentSessions(sessions.filter((s) => s.endedAt))

// A score's note logs, as it opens: those of its last sessions — the window
// reinforcement reads — at hand on this device, and no others of the score
// kept. `sessions` are the score's; `pull` takes the ids of the sessions in
// the window that this device holds nothing of, and brings down what the
// server has of them (fetchNoteLogs in autoSync.js). Segments not sent yet
// stay whatever their session: they are not on the server. Nothing is asked
// for that tidy() would drop again, past RETENTION_DAYS.
export async function keepScoreNoteLogs({ storage, sessions, pull }) {
  const window = new Set(noteLogWindow(sessions))
  const held = new Set((await storage.getHeldNoteLogIds()).map(sessionOfSegment))
  const left = sessions.filter((s) => s.endedAt && !window.has(s) && held.has(s.id)).map((s) => s.id)
  if (left.length > 0) await storage.deleteKeptNoteLogsOfSessions(left)
  const since = Math.max(NOTE_LOG_SINCE, Date.now() - RETENTION_DAYS * DAY_MS)
  const missing = [...window].filter((s) => !held.has(s.id) && Date.parse(s.startedAt) >= since).map((s) => s.id)
  if (missing.length > 0) await pull(missing)
}

// `sessionId` answers the session under way, or null when there is none (a
// score opened from a file, which has no session to file anything under).
export function initNoteLog({ storage, sessionId }) {
  // What the last page left, taken at once: this page's own replaces it.
  const leftBehind = takeStash()
  // The events not yet written: one segment, of the session under way.
  let segment = null
  // What times the segment's events.
  let origin = 0
  // The last segment opened, which numbers the next one of the same session.
  let last = { sessionId: null, seq: -1 }
  // The segments of that session this page has written: with the one under
  // way, the session as played so far, for reading it back as it goes.
  let written = []
  // The hands ticked, as an `h` event writes them: both until told otherwise.
  let handsBits = 3
  // The switches a segment says at its head while they are on: block chords
  // (`c`) and by heart (`y`).
  const switches = { c: false, y: false }
  let pedalBand = null

  function open(id) {
    if (last.sessionId !== id) written = []
    last = { sessionId: id, seq: last.sessionId === id ? last.seq + 1 : 0 }
    origin = performance.now()
    // Opening on the hands ticked, and the switches on: a segment read on its
    // own still says them.
    const opened = { id: `${id}:${last.seq}`, sessionId: id, startedAt: new Date().toISOString(), keys: [], t: [], e: '', p: [], v: [], n: [], b: [] }
    append(opened, 0, 'h', handsBits)
    for (const [code, on] of Object.entries(switches)) if (on) append(opened, 0, code, 1)
    return opened
  }

  function append(to, t, code, pitch, velocity = 0, index = -1, bar = -1, offset = null) {
    // Opened with the segment's first key strict mode put a time on.
    if (offset !== null) to.o ??= to.t.map(() => 0)
    to.t.push(t)
    to.e += code
    to.p.push(pitch)
    to.v.push(velocity)
    to.n.push(index)
    to.b.push(bar)
    to.o?.push(offset ?? 0)
  }

  function record(code, pitch, velocity = 0, taken = null) {
    const id = sessionId()
    if (!id) return
    if (segment && segment.sessionId !== id) flush()
    segment ??= open(id)

    let index = -1
    const key = taken?.noteData?.fingeringKey
    if (key) {
      index = segment.keys.indexOf(key)
      if (index < 0) index = segment.keys.push(key) - 1
    }
    append(segment, Math.round(performance.now() - origin), code, pitch, velocity, index, taken?.measureIndex ?? -1, taken?.offsetMs ?? null)
    if (segment.e.length >= SEGMENT_EVENTS) flush()
  }

  function toggle(code, on) {
    if (on === switches[code]) return
    switches[code] = on
    if (segment) record(code, on ? 1 : 0)
  }

  // Writes the segment under way, if anything is in it. Not awaited by
  // anyone who has a key to answer: the write is IndexedDB's business.
  async function flush() {
    if (!segment) return
    const full = segment
    segment = null
    written.push(full)
    try {
      await storage.saveNoteLog(full)
    } catch (error) {
      recordError(error, 'Note log could not be saved')
    }
  }

  return {
    // `taken` is what the score engine made of the key (activateNote in
    // musicxml.js): null when it took no part in it.
    keyDown: (pitch, velocity, taken = null) => record(!taken ? 'x' : taken.wrong ? 'w' : 'd', pitch, velocity, taken),
    // The same for strict mode's engine, `judged` its verdict on the key
    // (handleNoteOn in strictPlaythrough.js), null when it let it through.
    strictKeyDown: (pitch, velocity, judged) => record(judged ? STRICT_CODES[judged.verdict] : 'x', pitch, velocity, judged),
    keyUp: (pitch) => record('u', pitch),
    // A note strict mode asked for and was not given (onMissed in
    // strictPlaythrough.js).
    missed: (note) => record(STRICT_CODES.missed, note.noteData.midiNumber, 0, note),
    // The hands ticked changed (handsKey's { right, left }).
    hands({ right, left }) {
      const bits = (right ? 1 : 0) | (left ? 2 : 0)
      if (bits === handsBits) return
      handsBits = bits
      if (segment) record('h', bits)
    },
    blockChords: (on) => toggle('c', on),
    byHeart: (on) => toggle('y', on),
    // By heart, the playback bar `measureIndex` shown again.
    peek: (measureIndex) => record('k', 0, 0, { measureIndex }),
    pedal(value) {
      const band = Math.floor(value / PEDAL_BAND)
      if (band === pedalBand && value !== 0 && value !== 127) return
      pedalBand = band
      record('p', value)
    },
    flush,
    // The session under way as played so far on this page, segment by
    // segment (noteLogAnalysis.js reads them).
    liveSegments: () => (segment ? [...written, segment] : written),
    // The page going away, or to the background where it may never come back
    // from: the segment under way kept synchronously for the next page, then
    // written — if the write gets there, the next page finds it written.
    leave() {
      if (!segment) return
      try {
        localStorage.setItem(PENDING_NOTE_LOG_KEY, JSON.stringify(segment))
      } catch {
        /* quota or no storage: its fate is the write's */
      }
      flush()
    },
    // The page's housekeeping, nobody waiting on it: what the last page left
    // written, unless its own write got there first, and what this device no
    // longer keeps dropped, synced or not.
    async tidy() {
      try {
        if (leftBehind) await storage.addNoteLog(leftBehind)
      } catch (error) {
        if (error?.name !== 'ConstraintError') recordError(error, 'Stashed note log could not be saved')
      }
      try {
        await storage.deleteNoteLogsBefore(Date.now() - RETENTION_DAYS * DAY_MS)
      } catch (error) {
        recordError(error, 'Old note logs could not be dropped')
      }
    },
  }
}

function takeStash() {
  try {
    const stashed = JSON.parse(localStorage.getItem(PENDING_NOTE_LOG_KEY))
    localStorage.removeItem(PENDING_NOTE_LOG_KEY)
    return stashed?.id ? stashed : null
  } catch {
    return null
  }
}
