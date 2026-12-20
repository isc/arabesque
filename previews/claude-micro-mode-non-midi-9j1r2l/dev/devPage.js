// What the developers' microphone pages share: the keyboard that tells the
// truth, the microphone's raw samples, and the page's few lines of status —
// written to the elements such a page has: #midi, #device and #toggle.

import { MIC_CONSTRAINTS } from '../js/micInput.js'

export const $ = (id) => document.getElementById(id)
export const show = (id, text) => ($(id).textContent = text)

// The iOS app's web view: it cannot download (ViewController.swift says why),
// and it only has a microphone from the build that declares one.
const app = window.__arabesqueApp
export const inApp = Boolean(app)

// The keyboard is listened to from the start, so the page can say which one
// it found before anything else happens.
export async function listenToKeyboards(onMidi) {
  if (!navigator.requestMIDIAccess) return show('midi', 'Web MIDI indisponible dans ce navigateur')
  try {
    const access = await navigator.requestMIDIAccess()
    const attach = () => {
      const inputs = [...access.inputs.values()]
      for (const input of inputs) input.onmidimessage = onMidi
      show('midi', inputs.length ? inputs.map((i) => i.name).join(', ') : 'aucun clavier MIDI connecté')
    }
    access.onstatechange = attach
    attach()
  } catch (error) {
    show('midi', error.message)
  }
}

// WebKit leaves navigator.mediaDevices out altogether in an app whose build
// does not declare the microphone, so the page names the version it runs in.
export function checkMicrophone() {
  if (navigator.mediaDevices?.getUserMedia) return
  show('device', inApp
    ? `indisponible dans Arabesque ${app.version} (${app.build}) : il faut la version 1.5 (19), par TestFlight`
    : 'indisponible dans ce navigateur')
  $('toggle').disabled = true
}

// The microphone as mic mode hears it, its samples arriving on
// recorder.port in mono blocks of `block` samples (captureWorklet.js).
export async function openMicrophone({ block } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS)
  const context = new AudioContext()
  await context.audioWorklet.addModule('captureWorklet.js')
  const recorder = new AudioWorkletNode(context, 'capture', { processorOptions: { block } })
  // A node nothing pulls from is never run: route it to a silent output.
  const mute = context.createGain()
  mute.gain.value = 0
  context.createMediaStreamSource(stream).connect(recorder).connect(mute).connect(context.destination)
  context.resume()
  const track = stream.getAudioTracks()[0]
  show('device', `${track.label} — ${context.sampleRate} Hz`)
  return {
    stream, context, recorder, track,
    close() {
      stream.getTracks().forEach((each) => each.stop())
      return context.close()
    },
  }
}
