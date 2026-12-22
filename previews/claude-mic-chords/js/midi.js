import { isTestEnv, onForeground } from './utils.js?v=242794118d92'
import mockMIDI, { MOCK_DEVICE_NAME } from './midi_mock.js?v=242794118d92'
import { t } from './i18n.js?v=242794118d92'
import { recordError } from './errorLog.js?v=242794118d92'

export const NOTE_ON = 144
export const NOTE_OFF = 128
const CONTROL_CHANGE = 176
const SUSTAIN_PEDAL = 64
const NOTE_NAMES = 'C C# D D# E F F# G G# A A# B'.split(' ')

// Two console.log per MIDI event, unconditionally. Cheap with DevTools shut, not
// once it's open: every call retains its message, and the React DevTools hook
// that wraps console captures a stack trace on top. At ~20 events/s that is a
// steady cost for output nobody reads, so it's off by default.
// Opt back in with localStorage.setItem('arabesque:midiLog', '1') when the note stream
// is what you actually need.
const LOG_NOTES = (() => {
  try {
    return localStorage.getItem('arabesque:midiLog') === '1'
  } catch {
    return false
  }
})()

let state = {
  midiConnected: false,
  midiAccess: null,
  midiInput: null,
  midiOutput: null,
}

let callbacks = {
  // (note, velocity, lateBy) — lateBy: how many ms ago the key was struck, 0
  // from a keyboard.
  onNotePlayed: null,
  onNoteReleased: null,
  // The sustain pedal's value, 0 to 127: what the note log keeps of it.
  onPedal: null,
  // (event) Every message as the keyboard sent it, with the time it came at:
  // what a recording of the session keeps (sessionCapture.js). The keyboard's
  // only: what mic mode hears comes in through parseMidiMessage.
  onKeyboardMessage: null,
  // A port coming or going on its own, without connectMIDI() being called. The
  // page mirrors this state in its own UI, and nothing else tells it: on iOS
  // the keyboard is paired in the system sheet, so the connection always
  // happens outside the button that asked for it.
  onConnectionChange: null,
}

export function initMidi() {
  return {
    connectMIDI,
    connectAtLoad,
    // Mic mode's way in: the notes it hears arrive as the messages a keyboard
    // would have sent (micInput.js).
    parseMidiMessage,
    setCallbacks,
    state,
  }
}

// The connection a page makes as it opens: quietly, to the first keyboard
// there is, and offering the wrapper's sheet when there is none.
async function connectAtLoad() {
  const result = await connectMIDI({ silent: true, autoSelectFirst: true })
  offerPairingWhenMissing()
  return result
}

// iOS pairs Bluetooth MIDI devices per app rather than in Settings, so the
// wrapper carries a system sheet for it and its shim exposes it here. The
// shim's presence is also how a page knows it is running in the wrapper at
// all: the user agent cannot say, an iPad claiming to be a Macintosh.
export function nativePairingAvailable() {
  return typeof globalThis.__pianoTrainerMIDI?.pairBluetooth === 'function'
}

export function openNativePairing() {
  if (nativePairingAvailable()) globalThis.__pianoTrainerMIDI.pairBluetooth()
}

// Wrappers up to build 15 — the 1.1 on the App Store among them, which names
// no build — crash when asked for the sheet while theirs is still up
// (ViewController.swift says why), which is what offering it again as the app
// came back did. They are only offered it as the app opens.
function wrapperTakesASecondRequest() {
  return Number(globalThis.__arabesqueApp?.build) >= 16
}

// A keyboard has been connected on this device: the player has one.
const KEYBOARD_SEEN_KEY = 'arabesque:midi-keyboard-seen'
// The keyboard has been looked for since the app opened. sessionStorage lasts
// as long as the wrapper's webview, which is one launch.
const CHECKED_KEY = 'arabesque:keyboard-checked'
// Time for a keyboard that reconnects by itself to be back.
export const PAIRING_GRACE_MS = 2000

// In the wrapper, the sheet comes up by itself when the app opens, or comes
// back to the foreground, without its keyboard: a player who forgot to pair
// found out from the first notes going unheard (feedback 95951128). Only on a
// device that has had a keyboard, so that someone following the score with no
// piano is never asked. The sheet closes itself once the keyboard arrives
// (ViewController.swift), so turning the piano on is all it asks for.
// Looked at once the connection made at load is settled (connectAtLoad).
function offerPairingWhenMissing() {
  if (!nativePairingAvailable() || !keyboardSeen()) return
  if (!checkedThisLaunch()) offerPairingSoon()
  if (wrapperTakesASecondRequest()) onForeground(offerPairingSoon)
}

function keyboardSeen() {
  try {
    return localStorage.getItem(KEYBOARD_SEEN_KEY) === '1'
  } catch {
    return false
  }
}

function checkedThisLaunch() {
  try {
    return sessionStorage.getItem(CHECKED_KEY) === '1'
  } catch {
    return true
  }
}

// Once the grace is over rather than as it starts: a library left for a score
// within it has not looked yet, and the score page does.
function markCheckedThisLaunch() {
  try {
    sessionStorage.setItem(CHECKED_KEY, '1')
  } catch {
    /* no sessionStorage: checkedThisLaunch() never offers at load either */
  }
}

// Once per return, which onForeground can report twice: visibilitychange and
// the wrapper's own event.
let pairingOffer = null
function offerPairingSoon() {
  if (pairingOffer) return
  pairingOffer = setTimeout(() => {
    pairingOffer = null
    markCheckedThisLaunch()
    if (!state.midiConnected) openNativePairing()
  }, PAIRING_GRACE_MS)
}

function setCallbacks(cbs) {
  callbacks = { ...callbacks, ...cbs }
}

async function connectMIDI(options = {}) {
  const { silent = false, autoSelectFirst = false } = options

  // Safari and Firefox, left to the caller to tell the player about. The iOS
  // wrapper never gets here, its shim being in place before any page script
  // runs. Ahead of the mock so a test can take the API away and see what such
  // a browser sees.
  if (!navigator.requestMIDIAccess) return { status: 'unsupported' }

  if (isTestEnv()) {
    return connectMIDIMock()
  }

  try {
    state.midiAccess = await navigator.requestMIDIAccess()

    // Registered before anything can return early: a device that shows up
    // later is the normal case, not the exception. Bluetooth MIDI is paired
    // from inside the app, well after the page has loaded, so the port list
    // is empty at this point and only the listener will catch the piano.
    state.midiAccess.onstatechange = (event) => onPortStateChange(event.port)

    // Get available MIDI inputs
    const inputs = Array.from(state.midiAccess.inputs.values())

    if (inputs.length === 0) {
      console.log('Aucun périphérique MIDI trouvé')
      return { status: 'no_devices' }
    }

    // If only one input or autoSelectFirst, use the first one
    if (inputs.length === 1 || autoSelectFirst) {
      selectMIDIInput(inputs[0])
    } else {
      // Show selection dialog
      const devices = inputs.map((input, i) => `${i + 1}. ${input.name || t('score.midiKeyboard')}`).join('\n')
      const choice = prompt(t('errors.chooseMidiDevice', { devices, count: inputs.length }), '1')

      if (choice) {
        const index = parseInt(choice, 10) - 1
        if (index >= 0 && index < inputs.length) {
          selectMIDIInput(inputs[index])
        } else {
          if (!silent) alert(t('errors.invalidChoice'))
          return
        }
      } else {
        return // User cancelled
      }
    }

    // Auto-select first available MIDI output
    const outputs = Array.from(state.midiAccess.outputs.values())
    if (outputs.length > 0) {
      selectMIDIOutput(outputs[0])
    }

  } catch (e) {
    recordError(e, 'MIDI keyboard could not be connected')
    if (!silent) alert(t('errors.midiConnection', { message: e.message }))
  }
}

// A port appearing or vanishing after the page loaded. On desktop this is the
// rare case — the keyboard is usually plugged in before the page opens — but
// on iOS it is how the piano always arrives, since Bluetooth MIDI is paired
// from inside the app.
function onPortStateChange(port) {
  console.log('MIDI device state change:', port.name, port.state)

  if (port.state === 'disconnected') {
    if (port === state.midiInput) {
      setConnectedInput(null)
    } else if (port === state.midiOutput) {
      state.midiOutput = null
      console.log('MIDI output disconnected')
    }
  } else if (port.state === 'connected') {
    if (port.type === 'input' && !state.midiConnected) {
      console.log('New MIDI input detected, auto-connecting:', port.name)
      selectMIDIInput(port)
    } else if (port.type === 'output' && !state.midiOutput) {
      console.log('New MIDI output detected, auto-connecting:', port.name)
      selectMIDIOutput(port)
    }
  }
}

function selectMIDIOutput(output) {
  state.midiOutput = output
  console.log('MIDI output selected:', output.name)
}

function selectMIDIInput(input) {
  input.onmidimessage = receive
  setConnectedInput(input)
}

// The one place the connection state moves, so it can't move without the page
// hearing about it. `null` for "no keyboard any more".
function setConnectedInput(input) {
  state.midiInput = input
  state.midiConnected = !!input
  if (input && nativePairingAvailable()) {
    try {
      localStorage.setItem(KEYBOARD_SEEN_KEY, '1')
    } catch {
      /* storage refused: the sheet is just never offered by itself */
    }
  }
  console.log(input ? `MIDI connected: ${input.name}` : 'MIDI input disconnected')
  callbacks.onConnectionChange?.()
}

async function connectMIDIMock() {
  // Use mock for testing
  mockMIDI.connect((data) => receive({ data, timeStamp: performance.now() }))
  setConnectedInput({ name: MOCK_DEVICE_NAME })
}

// Note On: status 144-159 (0x90-0x9F), on any channel. One with velocity 0
// is a Note Off by another name.
export function isNoteOn([status, note, velocity]) {
  return (status & 0xf0) === NOTE_ON && velocity > 0 && note < 128
}

// A message from the keyboard: read, then handed whole to whoever keeps them all.
function receive(event) {
  parseMidiMessage(event.data)
  callbacks.onKeyboardMessage?.(event)
}

// The pitch of a key, by its MIDI number, on a piano tuned to A 440.
export const keyHz = (key) => 440 * 2 ** ((key - 69) / 12)

// A key let go: Note Off, status 128-143 (0x80-0x8F), or the Note On with
// velocity 0 that stands for it.
export function isNoteOff([status, , velocity]) {
  const statusType = status & 0xf0
  return statusType === NOTE_OFF || (statusType === NOTE_ON && velocity === 0)
}

// The sustain pedal's value in a message that carries it, null in any other.
export function pedalValue([status, controller, value]) {
  return (status & 0xf0) === CONTROL_CHANGE && controller === SUSTAIN_PEDAL ? value : null
}

// Parse standard MIDI messages (from Web MIDI API). Mic mode only knows of a
// key some time after it was struck, and says how long: `lateBy`, in ms.
function parseMidiMessage(data, lateBy = 0) {
  const note = data[1]

  if (isNoteOn(data)) {
    callbacks.onNotePlayed?.(note, data[2], lateBy)
    if (LOG_NOTES) console.log('Note ON detected:', noteName(note))
  }
  if (isNoteOff(data)) {
    callbacks.onNoteReleased?.(note)
    if (LOG_NOTES) console.log('Note OFF detected:', noteName(note))
  }
  const pedal = pedalValue(data)
  if (pedal !== null) callbacks.onPedal?.(pedal)
}

// A MIDI note number as the log names it: "C#4".
export function noteName(n) {
  const octave = Math.floor(n / 12) - 1
  return NOTE_NAMES[n % 12] + octave
}
