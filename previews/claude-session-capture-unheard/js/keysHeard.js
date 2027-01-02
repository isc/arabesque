// Whether a microphone hears the piano whose keys the MIDI says were played.
// A hybrid played through headphones sends every key and sounds none: a
// recording of it has nothing of the piano in it, and a session's minute
// like that is not worth sending (sessionCapture.js).
//
// For a key played, the sound that follows either has a tone at that key's
// pitch or it does not: the strength at the pitch is set against the strength
// a quarter tone to either side of it and three to either side, where no key
// of a piano sounds. A tone stands far above those; the thump of a key, a voice,
// the room, stand no higher at one than at the others. Chords and a held
// pedal change nothing to it, and it costs a few milliseconds a minute, where
// mic mode's own listener would cost a third of one.
//
// The figures are from the takes (scripts/mic-captures.mjs replay prints the
// share for any take): with the piano sounding, by its strings, muted or
// not, or its speakers, 59 to 98 % of the keys of thirty seconds are heard,
// over the six takes there were; against another take's keys — a piano
// sounding other notes, which is harder than no piano — 2 to 38 %, and in
// noise none. No take was made through headphones when this was written.
//
// How long after a key its sound reaches the page is not a constant. The
// takes, made on the capture page, had it within a few hundredths of a
// second of one another; the first session recorded from the score page was
// judged unheard with the piano sounding. A tenth of a second more is all
// that takes: with its sound moved that far, every take reads as unheard.
// So the sound is looked for up to half a second late (keysHeardLate). A
// take's sound moved anywhere in that half second is heard as well as where
// it was (79 to 100 %); another take's keys reach 40 % at most, voices alone
// 6 %.

import { isNoteOn, keyHz } from './midi.js?v=e270c480a172'
import { soundStart } from './captureWav.js?v=e270c480a172'

// The keyboard's message is ahead of the sound, and the hammer's own noise
// comes first: listening starts this long after the message.
const DELAY_MS = 40
// How much later than that the sound may be, in ms, looked for in turn.
const BEHIND_MS = Array.from({ length: 11 }, (_, i) => 50 * i)
const WINDOW_MS = 200
// A tone is this many times stronger at its pitch than beside it.
const TONE = 10
// Below this the window is too short to tell a pitch from a quarter tone
// off: a lower key is listened for at its second or third partial, and
// under G2 not at all, a bass string's partials being sharp of where the
// arithmetic puts them.
const LOWEST_HZ = 250
const LOWEST_KEY = 43
// Enough keys to judge a minute by, spread over it, at a cost of a few
// milliseconds.
const KEYS = 48
// A piano sounding has at least this share of its keys heard. Set low: a
// minute wrongly let go costs a recording, one wrongly kept a few megabytes.
// With fewer keys than FEWEST to go by, nothing is said.
const HEARD_SHARE = 0.3
const FEWEST = 8

// The pitches a key is listened for at: its own, then a quarter tone and
// three to either side of it.
const BESIDE = [-3, -1, 1, 3].map((quarters) => 2 ** (quarters / 24))

// How far a key's tone stands above what is beside it in the stretch of
// sound from `from` on, as long as `window` and weighed by it: 1 or so when
// there is none. Goertzel, the five pitches side by side in one reading of
// the sound.
function toneOf(samples, sampleRate, window, key, from) {
  const pitch = keyHz(key)
  const hz = pitch * Math.ceil(LOWEST_HZ / pitch)
  const turns = Float64Array.from([1, ...BESIDE], (ratio) => 2 * Math.cos((2 * Math.PI * hz * ratio) / sampleRate))
  const s1 = new Float64Array(turns.length)
  const s2 = new Float64Array(turns.length)
  for (let i = 0; i < window.length; i++) {
    const x = samples[from + i] * window[i]
    for (let p = 0; p < turns.length; p++) {
      const s = x + turns[p] * s1[p] - s2[p]
      s2[p] = s1[p]
      s1[p] = s
    }
  }
  const [tone, ...beside] = Array.from(turns, (turn, p) => s1[p] * s1[p] + s2[p] * s2[p] - turn * s1[p] * s2[p])
  return tone / (beside.reduce((sum, each) => sum + each, 0) / beside.length || 1e-12)
}

// Of the keys played in a stretch of sound — what a take or a session's
// minute holds: the samples, the MIDI and the blocks' arrivals on the clock
// the MIDI is stamped on — how many were looked at, and how many of those
// the microphone heard, their sound `behindMs` later than a take's.
export function keysHeard({ samples, sampleRate, arrivals, midi }, behindMs = 0) {
  const start = soundStart(arrivals, sampleRate) - behindMs
  const length = Math.round((WINDOW_MS / 1000) * sampleRate)
  const window = Float32Array.from({ length }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (length - 1)))
  const played = midi
    .filter((event) => isNoteOn(event.data) && event.data[1] >= LOWEST_KEY)
    .map((event) => ({ key: event.data[1], from: Math.round(((event.t - start + DELAY_MS) / 1000) * sampleRate) }))
    .filter(({ from }) => from >= 0 && from + length <= samples.length)
  const step = Math.max(1, played.length / KEYS)
  const looked = Array.from({ length: Math.min(KEYS, played.length) }, (_, i) => played[Math.floor(i * step)])
  const heard = looked.filter(({ key, from }) => toneOf(samples, sampleRate, window, key, from) >= TONE).length
  return { keys: looked.length, heard }
}

// keysHeard however late the sound is: where most keys are heard, and how
// late that is. One delay at a time with `pause` awaited after each, for a
// page somebody is playing on: each takes a few milliseconds of it.
export async function keysHeardLate(stretch, pause = () => {}) {
  let best = null
  for (const behindMs of BEHIND_MS) {
    const { keys, heard } = keysHeard(stretch, behindMs)
    if (!best || heard > best.heard) best = { keys, heard, behindMs }
    await pause()
  }
  return best
}

// What keysHeard says of a piano: false only when enough keys were looked at
// and too few of them heard.
export const pianoHeard = ({ keys, heard }) => keys < FEWEST || heard >= HEARD_SHARE * keys
