// Mic mode (non-MIDI input) — prototype.
//
// Listens to the microphone, detects the played pitch (pitchDetection.js)
// and emits synthetic MIDI Note On/Off messages through the provided
// callback — the path a keyboard's own messages take — so validation,
// training and strict mode all work unchanged.

import { readFrame, createNoteTracker, FFT_SIZE, FRAME_MS } from './pitchDetection.js?v=cd12f0995075'
import { NOTE_ON, NOTE_OFF } from './midi.js?v=cd12f0995075'
import { CLICK_FREQUENCIES } from './metronomeClick.js?v=cd12f0995075'
import { recordError } from './errorLog.js?v=cd12f0995075'
import { t } from './i18n.js?v=cd12f0995075'

// The microphone hears loudness, not how fast a key went down: every note
// gets the middle velocity, which is what the note log records for it.
const VELOCITY = 64

// Voice-call processing (echo cancellation & co) eats piano partials — ask
// for the raw signal. Shared with the capture page (dev/micCapture.js), which
// must record what this hears.
export const MIC_CONSTRAINTS = {
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
}

let audioContext = null
let mediaStream = null
let frameTimer = null
let tracker = null

// Resolves to whether the microphone is now listening.
//
// onEnded: the microphone went away on its own (unplugged, permission
// revoked, taken by a phone call), so the page can stop saying it listens.
// isPageSounding: the page's own sound is coming out of the speakers — the
// sampler playing the score — and whatever the microphone hears is that.
// stream: a microphone already open, to listen to in place of opening it —
// the capture page's, since iOS may mute a page's first capture when it asks
// for a second. stop() closes it all the same.
export async function start({ onMessage, onEnded, isPageSounding, stream = null }) {
  if (mediaStream) return true

  if (!navigator.mediaDevices?.getUserMedia) {
    alert(t('errors.micUnsupported'))
    return false
  }

  try {
    mediaStream = stream ?? (await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS))
  } catch (e) {
    // A refusal is the player's answer; anything else (no microphone, one
    // held by another app) is worth hearing about.
    if (e.name === 'NotAllowedError') console.warn('Microphone access refused')
    else recordError(e, 'micInput.start')
    alert(t('errors.micDenied'))
    return false
  }

  audioContext = new AudioContext()
  // Created after an await, so possibly outside the gesture's reach: Safari
  // then starts it suspended, and a suspended graph analyses silence.
  audioContext.resume()
  const analyser = audioContext.createAnalyser()
  analyser.fftSize = FFT_SIZE
  // The metronome comes back through the microphone near full scale. Its
  // pitch is above the range mic mode reads, but its burst of loudness on a
  // decaying note reads as the key struck again, and doubled one note in
  // three in a replay of piano notes under a click. A notch per click pitch
  // takes it out before anything reads the signal — wide (Q 2), because a
  // narrow one (Q 10) let the click's 2 ms attack through and still doubled
  // notes; C7, the top of the range, is still heard through it.
  let signal = audioContext.createMediaStreamSource(mediaStream)
  for (const frequency of CLICK_FREQUENCIES) {
    const notch = audioContext.createBiquadFilter()
    notch.type = 'notch'
    notch.frequency.value = frequency
    notch.Q.value = 2
    signal = signal.connect(notch)
  }
  signal.connect(analyser)
  mediaStream.getAudioTracks()[0].onended = () => {
    stop()
    onEnded()
  }

  tracker = createNoteTracker({
    onNoteOn: (midiNote) => onMessage([NOTE_ON, midiNote, VELOCITY]),
    onNoteOff: (midiNote) => onMessage([NOTE_OFF, midiNote, 0]),
  })

  const samples = new Float32Array(FFT_SIZE)
  frameTimer = setInterval(() => {
    // Skipped rather than reported as silence, which would release a note
    // the player is holding.
    if (isPageSounding()) return
    analyser.getFloatTimeDomainData(samples)
    tracker.push(readFrame(samples, audioContext.sampleRate))
  }, FRAME_MS)

  console.log('Microphone listening (mic mode)')
  return true
}

export function stop() {
  if (!mediaStream) return
  clearInterval(frameTimer)
  frameTimer = null
  tracker.flush() // release any held note so validation doesn't hang
  tracker = null
  mediaStream.getTracks().forEach((track) => track.stop())
  mediaStream = null
  audioContext.close()
  audioContext = null
  console.log('Microphone stopped')
}
