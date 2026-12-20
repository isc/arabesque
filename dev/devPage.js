// What the developers' microphone pages share: the keyboard that tells the
// truth, the microphone's raw samples, and the page's few lines of status —
// written to the elements such a page has: #midi, #device and #toggle.

import { openMicrophone as openRawMicrophone } from '../js/microphone.js'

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

// The microphone's raw samples (js/microphone.js), the page saying which
// microphone it got.
export async function openMicrophone(options) {
  const microphone = await openRawMicrophone(options)
  show('device', `${microphone.track.label} — ${microphone.context.sampleRate} Hz`)
  return microphone
}
