// A practice session recorded for mic mode to learn from: the microphone and
// the keyboard's own MIDI on one clock, as a take of the capture page holds
// them (dev/micCapture.js), but while the player works on a piece, a minute
// at a time. Only on a device set to it on that page (SESSION_CAPTURE_KEY,
// which the score page reads before loading any of this), and only signed
// in: the minutes go to the player's folder of the private bucket
// (supabase/mic-captures.sql), where `scripts/mic-captures.mjs harvest`
// fetches them and takes them out.
//
// A minute of sound is 5 MB, and the project's plan has 1 GB of storage and
// a few GB of traffic a month for everything it does. So a minute in three
// is sent, drawn at random for every part of a session to have its chance,
// never one in which no key was played, and no more than DAILY_SECONDS a
// day; past that the microphone is left alone.
//
// A minute in which the microphone does not hear the keys played — a hybrid
// in its player's headphones (keysHeard.js) — is worth nothing. A few of
// those a day are sent all the same, each saying what was made of it
// (`keysHeard` in the file): the first session recorded on an iPad was judged
// so with the piano sounding, its strings muted, and nothing was sent, which
// left nothing to find out why from. Past those, the microphone is left alone
// for the rest of the page.

import { isNoteOn, isNoteOff, pedalValue } from './midi.js?v=e224cfb9de94'
import { openMicrophone } from './microphone.js?v=e224cfb9de94'
import { captureWav, captureFileName, pcm16, BUCKET, SESSIONS } from './captureWav.js?v=e224cfb9de94'
import { keysHeardLate, pianoHeard } from './keysHeard.js?v=e224cfb9de94'
import { signedInOnThisDevice } from './supabaseConfig.js?v=e224cfb9de94'
import { localDayKey } from './days.js?v=e224cfb9de94'
import { onBackground, onIdle } from './utils.js?v=e224cfb9de94'

const CHUNK_SECONDS = 60
export const DAILY_SECONDS = 15 * 60
// Of which, at most, minutes in which the microphone did not hear the piano.
export const UNHEARD_DAILY_SECONDS = 5 * 60
export const KEEP = 1 / 3
export const LOG_KEY = 'arabesque:sessionCaptureLog'
// How long an open microphone may give nothing before it is given up on.
const SILENCE_MS = 5000
// What stops the recording for a page without anything having been refused,
// as the day's log says it for the capture page to put in its own words.
export const STOPS = {
  signedOut: 'not signed in',
  silent: 'no sound from the microphone',
  unheard: 'the microphone does not hear the piano',
}

const hidden = () => document.visibilityState === 'hidden'

// What this device sent today and how its last minute fared, for the capture
// page to say: nothing on the score page shows any of it.
export function readLog() {
  const day = localDayKey(new Date())
  try {
    const log = JSON.parse(localStorage.getItem(LOG_KEY))
    if (log?.day === day) return { unheardSeconds: 0, ...log }
  } catch {
    /* unreadable, or storage refused: a day that has sent nothing */
  }
  return { day, seconds: 0, unheardSeconds: 0 }
}

function writeLog(changes) {
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify({ ...readLog(), ...changes }))
  } catch {
    /* storage refused: the capture page has nothing to say, the minutes go all the same */
  }
}

// Cuts the session into chunks of `seconds`, each with the messages that came
// during it, stamped from its own start, and the blocks' arrivals that tie
// its sound to that clock (what a take holds). A key down or a pedal held
// when a chunk starts sent its message in the one before: `held` and `pedal`
// say so, or the chunk would open on sound nobody seems to have played.
//
// `keep` is asked as a chunk opens: the sound of one that will not be sent
// is counted and let go, not held for a minute to be dropped.
export function createChunker({ sampleRate, seconds = CHUNK_SECONDS, now, keep, onChunk }) {
  const held = new Set()
  let pedal = 0
  const open = () => ({ t0: now(), kept: keep(), blocks: [], frames: 0, arrivals: [], midi: [], held: [...held], pedal })
  let chunk = open()
  return {
    midi({ data, timeStamp }) {
      chunk.midi.push({ t: timeStamp - chunk.t0, data: [...data] })
      if (isNoteOn(data)) held.add(data[1])
      else if (isNoteOff(data)) held.delete(data[1])
      else pedal = pedalValue(data) ?? pedal
    },
    push(block) {
      chunk.frames += block.length
      if (chunk.kept) {
        chunk.blocks.push(pcm16(block))
        chunk.arrivals.push([now() - chunk.t0, chunk.frames])
      }
      if (chunk.frames < seconds * sampleRate) return
      const full = chunk
      chunk = open()
      onChunk(full)
    },
  }
}

// A chunk's sound in one piece, which is what listening to it takes.
function soundOf({ blocks, frames }) {
  const samples = new Int16Array(frames)
  let at = 0
  for (const block of blocks) {
    samples.set(block, at)
    at += block.length
  }
  return samples
}

// A chunk as the file a take is, for everything that reads a take to read
// it. How the piano sounded is not in it: a player goes from strings to
// speakers without saying so, and the sound is there to tell.
export function chunkWav({ blocks, arrivals, midi, held, pedal }, about) {
  return captureWav(blocks, about.sampleRate, { kind: 'session', ...about, arrivals, midi, held, pedal })
}

// What sends a file into the signed-in player's folder of the bucket, or
// into `folder` of it — the path the bucket's policy answers to — or null
// when nobody is signed in on this device, which storage says without
// supabase-js being loaded to ask.
export async function playerFolder(folder = '') {
  if (!signedInOnThisDevice()) return null
  const { supabase } = await import('./supabaseClient.js?v=e224cfb9de94')
  const session = supabase && (await supabase.auth.getSession()).data.session
  if (!session) return null
  return async (name, blob) => {
    const path = `${session.user.id}/${folder}${name}`
    const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'audio/wav' })
    if (error) throw error
  }
}

// score: the piece being worked on, written into each minute. The rest is
// for a test to put its own in place of.
export function createSessionCapture({
  score,
  destination = () => playerFolder(`${SESSIONS}/`),
  random = Math.random,
  // Between two stretches of work on a minute: the page is being played on.
  pause = () => new Promise(onIdle),
}) {
  let microphone = null
  let chunker = null
  let opening = false
  // Nothing more to record on this page: the day's share is sent, nobody is
  // signed in, the microphone or the bucket refused, or the piano is not in
  // the room's sound.
  let over = false
  // How many times stop() was called, for an opening under way to see that
  // it was called off.
  let stops = 0
  let refusals = 0
  let silence = null

  // The microphone opens on the first key of a stretch of playing, and that
  // key is lost: opening it with the page would leave it open on a score
  // somebody is only reading.
  async function start() {
    if (opening || over || hidden()) return
    opening = true
    const asked = stops
    try {
      if (readLog().seconds >= DAILY_SECONDS) return end()
      const send = await destination()
      if (!send) return end(STOPS.signedOut)
      microphone = await openMicrophone()
      if (stops !== asked) return stop()
      const { about, recorder, track } = microphone
      chunker = createChunker({
        sampleRate: about.sampleRate,
        now: () => performance.now(),
        keep: () => random() < KEEP,
        async onChunk(chunk) {
          // A whole chunk without a key: the player is elsewhere, and the
          // microphone has no reason to stay open.
          if (!chunk.midi.some((event) => isNoteOn(event.data))) return stop()
          if (!chunk.kept) return
          // Keys played and nothing of them in the sound: the piano is in
          // its player's headphones, and will be for the rest of the page —
          // or the rule is wrong, which the few such minutes sent are there
          // to show.
          const heard = await keysHeardLate({ ...chunk, samples: soundOf(chunk), sampleRate: about.sampleRate }, pause)
          const unheard = !pianoHeard(heard)
          if (unheard && readLog().unheardSeconds >= UNHEARD_DAILY_SECONDS) return end(STOPS.unheard)
          const recordedAt = new Date(performance.timeOrigin + chunk.t0)
          const wav = chunkWav(chunk, { ...about, recordedAt: recordedAt.toISOString(), score: score(), keysHeard: heard })
          deliver(send, captureFileName(recordedAt), wav, chunk.frames / about.sampleRate, unheard)
        },
      })
      recorder.port.onmessage = ({ data }) => {
        clearTimeout(silence)
        chunker?.push(data)
      }
      // A microphone that opens and gives nothing — an audio context WebKit
      // left suspended, opened as this one is outside a tap — would stay
      // open for nothing, no chunk ever closing to notice.
      silence = setTimeout(() => end(STOPS.silent), SILENCE_MS)
      track.onended = stop
    } catch (error) {
      end(error.message)
    } finally {
      opening = false
    }
  }

  function stop() {
    stops++
    clearTimeout(silence)
    chunker = null
    microphone?.close().catch(() => {})
    microphone = null
  }

  // why: what the capture page is to say stopped it, when something did.
  function end(why) {
    over = true
    stop()
    if (why) writeLog({ error: why })
  }

  async function deliver(send, name, wav, seconds, unheard) {
    try {
      await send(name, wav)
      refusals = 0
      const log = readLog()
      const sent = log.seconds + seconds
      writeLog({ seconds: sent, unheardSeconds: log.unheardSeconds + (unheard ? seconds : 0), sentAt: new Date().toISOString(), error: null })
      if (sent >= DAILY_SECONDS) end()
    } catch (error) {
      writeLog({ error: error.message })
      // Once may be the network. Twice is a bucket that is full or a sign-in
      // that lapsed, and every minute after would be sent to be refused.
      if (++refusals === 2) end()
    }
  }

  // Hidden, the page is not being played on; and iOS would close the
  // microphone under it anyway. The chunk under way is let go.
  onBackground(stop)

  return {
    // Every message of the keyboard, as it sent it (midi.js, onKeyboardMessage).
    midi(event) {
      if (chunker) chunker.midi(event)
      else if (isNoteOn(event.data)) start()
    },
    stop,
  }
}
