// Mic mode (non-MIDI input).
//
// Listens to the microphone, hears the keys struck (jitMpe.js, on a thread of
// its own: micWorker.js) and emits synthetic MIDI Note On/Off messages
// through the provided callback — the path a keyboard's own messages take —
// so validation, training and strict mode all work unchanged.

import { KNOWN_LATE_BY_MS, ROW_MS, SAME_STRIKE_MS } from './jitMpe.js?v=242794118d92'
import { kernels } from './jitKernels.js?v=242794118d92'
import { NOTE_ON, NOTE_OFF } from './midi.js?v=242794118d92'
import { CLICK_FREQUENCIES } from './metronomeClick.js?v=242794118d92'
import { recordError } from './errorLog.js?v=242794118d92'
import { openMicrophone } from './microphone.js?v=242794118d92'
import { C8 } from './keyboardHint.js?v=242794118d92'
import { t } from './i18n.js?v=242794118d92'

// The microphone hears loudness, not how fast a key went down: every note
// gets the middle velocity, which is what the note log records for it.
const VELOCITY = 64

// Samples to a block: some 20 ms of sound, what a row of the network's is.
export const BLOCK = 1024
// Blocks the listener may be behind before more are dropped: half a second. A
// key heard later than that is no use to anybody, and a queue only grows.
const MOST_BEHIND = 25
// A row of sound that takes the device longer than this leaves it no margin
// to keep up.
const SLOWEST_ROW_MS = 0.75 * ROW_MS

export { KNOWN_LATE_BY_MS }

// A string sounds its harmonics too — the octave, the twelfth, two octaves…
// in semitones — and one of them can pass for its own key struck, just after
// the key it comes from.
const HARMONICS = [12, 19, 24, 28, 31, 34, 36]
const HARMONIC_MS = 400
// A string struck swells again as others are struck with it. The next chord
// holding the same key, this soon it is more likely that.
const SWELL_MS = 400

// What the page makes of the strikes the listener hears, which depends on
// what the score is waiting for (`due`): a key due `now` is taken as soon as
// it is likely; one due `soon`, in a chord further on, once it is sure and
// not just struck; and any other, which will be a wrong note, once it is sure
// and is neither a key still sounding nor another's harmonic. Told apart this
// way, the two mistakes stop trading against each other
// (public/models/jit-mpe/README.md has the figures).
export function createKeyboard({ due, onMessage }) {
  const struckAt = new Map() // when each key was last struck, on the listener's clock
  const down = new Set()

  function release({ midi }) {
    if (down.delete(midi)) onMessage([NOTE_OFF, midi, 0], 0)
  }

  const sinceStruck = (midi, now) => now - (struckAt.get(midi) ?? -Infinity)
  const isEcho = (midi, now) => down.has(midi) || HARMONICS.some((above) => sinceStruck(midi - above, now) <= HARMONIC_MS)

  return {
    strike({ midi, sure, heardAtMs, knownAtMs }) {
      // The app's own way back to the library: not on the strength of a sound.
      if (midi === C8) return
      // The strike already taken, now sure of itself.
      if (sinceStruck(midi, heardAtMs) <= SAME_STRIKE_MS) return
      const when = due(midi, knownAtMs - heardAtMs)
      if (when !== 'now' && !sure) return
      if (when === 'soon' && sinceStruck(midi, heardAtMs) <= SWELL_MS) return
      if (when === null && isEcho(midi, heardAtMs)) return
      struckAt.set(midi, heardAtMs)
      // A key goes down again only once it has come up.
      release({ midi })
      down.add(midi)
      onMessage([NOTE_ON, midi, VELOCITY], knownAtMs - heardAtMs)
    },
    release,
    // Called when the mic is switched off: no key is left down behind it.
    releaseAll: () => [...down].forEach((midi) => release({ midi })),
  }
}

let session = null // what is listening: { microphone, worker, keyboard }
let starting = null // a start under way, the network being fetched
// How many times stop() was called, for a start under way to see that it was
// called off.
let stops = 0

// Resolves to whether the microphone is now listening.
//
// onMessage: gets each message, and how long ago what it says happened, in ms.
// due: when the score is waiting for a key struck so many ms ago, 'now',
// 'soon' or, not at all, null.
// onEnded: the microphone went away on its own (unplugged, permission
// revoked, taken by a phone call), so the page can stop saying it listens.
// isPageSounding: the page's own sound is coming out of the speakers — the
// sampler playing the score — and whatever the microphone hears is that.
// shared: a microphone already open (openMicrophone), to listen to in place
// of opening it — the capture page's, since iOS may mute a page's first
// capture when it asks for a second. Whoever opened it closes it.
// onCost: what hearing each block took, in the order they came.
export async function start(options) {
  if (session) return true
  starting ??= open(options).finally(() => (starting = null))
  return starting
}

async function open({ onMessage, due, onEnded, isPageSounding, shared = null, onCost }) {
  if (!navigator.mediaDevices?.getUserMedia || !kernels) {
    alert(t('errors.micUnsupported'))
    return false
  }

  const asked = stops
  let microphone
  try {
    // The metronome comes back through the microphone near full scale, and to
    // the listener it is D7 or G7 struck on every beat.
    microphone = shared ? { ...shared, close() {} } : await openMicrophone({ block: BLOCK, without: CLICK_FREQUENCIES })
  } catch (e) {
    // A refusal is the player's answer; anything else (no microphone, one
    // held by another app) is worth hearing about.
    if (e.name === 'NotAllowedError') console.warn('Microphone access refused')
    else recordError(e, 'micInput.start')
    alert(t('errors.micDenied'))
    return false
  }

  // What it hears before the listener is ready goes nowhere, rather than wait
  // to be heard all at once.
  const { port } = microphone.recorder
  port.start()
  const worker = new Worker(new URL('./micWorker.js?v=242794118d92', import.meta.url), { type: 'module' })
  try {
    const rowMs = await new Promise((ready, failed) => {
      worker.onmessage = ({ data }) => (data.failed ? failed(new Error(data.failed)) : ready(data.rowMs))
      worker.onerror = (e) => failed(new Error(e.message))
      worker.postMessage({ sampleRate: microphone.context.sampleRate })
    })
    if (stops !== asked) return giveUp()
    if (rowMs > SLOWEST_ROW_MS) return giveUp('errors.micTooSlow')
  } catch (e) {
    recordError(e, 'micInput.load')
    return giveUp('errors.micNetwork')
  }
  function giveUp(why) {
    worker.terminate()
    microphone.close()
    if (why) alert(t(why))
    return false
  }

  const keyboard = createKeyboard({ due, onMessage })
  let behind = 0
  worker.onmessage = ({ data }) => {
    if (data.strike) return keyboard.strike(data.strike)
    if (data.release) return keyboard.release(data.release)
    behind--
    onCost?.(data)
  }
  port.addEventListener('message', ({ data }) => {
    // A take counts its blocks (onCost) and has to have them all.
    if (behind >= MOST_BEHIND && !onCost) return
    behind++
    // Silence, to the listener, rather than nothing: the keys it holds are let go.
    worker.postMessage(isPageSounding() ? new Float32Array(data.length) : data)
  })
  microphone.track.addEventListener('ended', () => {
    stop()
    onEnded()
  })
  session = { microphone, worker, keyboard }
  console.log('Microphone listening (mic mode)')
  return true
}

export function stop() {
  stops++
  if (!session) return
  const { microphone, worker, keyboard } = session
  session = null
  worker.onmessage = null // what it had already said and nobody has read yet
  worker.terminate()
  keyboard.releaseAll() // so validation doesn't hang on a held note
  microphone.close()
  console.log('Microphone stopped')
}
