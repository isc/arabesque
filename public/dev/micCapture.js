// Mic-mode capture: records, on one clock, the microphone's raw signal, the
// notes a MIDI keyboard says were played, and what mic mode heard live, with
// what hearing it cost this device: nobody has to read figures off a screen.
//
// The keyboard is the ground truth. A piano that sends MIDI while it sounds
// — a hybrid through its strings or its speakers, a digital one through its
// speakers — gives, in one take, the sound mic mode has to work from and the
// answer it should have reached; scripts/mic-captures.mjs replays the sound
// through the detector and scores it against the MIDI. A developer's tool,
// reached from the previews section of the ⚙️ menu (headerMenu.js), which is
// also how it is reached inside the iOS app, where there is no address bar.

import { start as startListening, stop as stopListening, BLOCK } from '../js/micInput.js'
import { isNoteOn, noteName } from '../js/midi.js'
import { captureWav, captureFileName, pcm16 } from '../js/captureWav.js'
import { readLog, playerFolder, DAILY_SECONDS, STOPS } from '../js/sessionCapture.js'
import { SESSION_CAPTURE_KEY } from '../js/utils.js'
import { openMicrophone } from '../js/microphone.js'

const $ = (id) => document.getElementById(id)
const show = (id, text) => ($(id).textContent = text)

// The iOS app's web view: it cannot download (ViewController.swift says why),
// and it only has a microphone from the build that declares one.
const app = window.__arabesqueApp
const inApp = Boolean(app)

let take = null // the capture in progress
let unsent = null // the last take, while its upload has not gone through

function onMidi(event) {
  if (isNoteOn(event.data)) show('lastMidi', noteName(event.data[1]))
  take?.midi.push({ t: event.timeStamp - take.t0, data: [...event.data] })
}

// The keyboard is listened to from the start, so the page can say which one
// it found before anything else happens.
async function listenToKeyboards() {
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
function checkMicrophone() {
  if (navigator.mediaDevices?.getUserMedia) return
  show('device', inApp
    ? `indisponible dans Arabesque ${app.version} (${app.build}) : il faut la version 1.5 (19), par TestFlight`
    : 'indisponible dans ce navigateur')
  $('toggle').disabled = true
}

const rms = (samples) => Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length)

async function startTake() {
  const microphone = await openMicrophone({ block: BLOCK })
  const { context, recorder, track } = microphone
  show('device', `${track.label} — ${context.sampleRate} Hz`)
  // Mic mode itself, listening to the same microphone: what it concluded
  // live. Its network is loaded before the take starts, which then has it
  // hear every block; a take is worth making without it.
  await startListening({
    shared: microphone,
    // Nothing is asked for here, so it says what it is sure of.
    due: () => null,
    onMessage: (data) => {
      take?.heard.push({ t: performance.now() - take.t0, data })
      if (isNoteOn(data)) show('lastHeard', noteName(data[1]))
    },
    onEnded: stopTake,
    isPageSounding: () => false,
    onCost: ({ cost, rows }) => take?.arrivals[take.listened++]?.push(cost, rows, performance.now() - take.t0),
  })
  take = {
    t0: performance.now(),
    microphone,
    blocks: [],
    frames: 0,
    // [ms since t0, frames recorded once this block landed], then, once mic
    // mode has listened to it, [ms that took, rows of sound it completed, ms
    // since t0 when it said so]
    arrivals: [],
    listened: 0, // the blocks mic mode is done with
    midi: [],
    heard: [],
    source: $('source').value,
    note: $('note').value.trim(),
  }
  recorder.port.onmessage = ({ data }) => {
    if (!take) return
    take.blocks.push(data)
    take.frames += data.length
    take.arrivals.push([performance.now() - take.t0, take.frames])
    show('level', `${(20 * Math.log10(rms(data) || 1e-9)).toFixed(0)} dBFS`)
  }

  $('toggle').textContent = '■ Arrêter'
  take.clock = setInterval(() => {
    const notes = (events) => events.filter((e) => isNoteOn(e.data)).length
    show('elapsed', `${Math.round((performance.now() - take.t0) / 1000)} s`)
    show('counts', `${notes(take.midi)} notes MIDI, ${notes(take.heard)} entendues par le micro`)
  }, 250)
}

async function stopTake() {
  if (!take) return
  const { microphone, blocks } = take
  clearInterval(take.clock)
  stopListening()
  await microphone.close()

  const wav = captureWav(blocks.map(pcm16), microphone.about.sampleRate, {
    recordedAt: new Date().toISOString(),
    ...microphone.about,
    arrivals: take.arrivals,
    midi: take.midi,
    heard: take.heard,
    source: take.source,
    note: take.note,
  })
  take = null
  $('toggle').textContent = '● Enregistrer'
  await deliver(wav)
}

// Into the private bucket when signed in (supabase/mic-captures.sql), where
// the developer fetches it; to the Downloads folder otherwise, except in the
// iOS app, which keeps it for another try.
async function deliver(blob) {
  const name = captureFileName(new Date())
  let why = 'pas connecté (page Données)'
  try {
    const send = await playerFolder()
    if (send) {
      show('result', 'Envoi…')
      await send(name, blob)
      unsent = null
      $('retry').hidden = true
      return show('result', `Envoyé : ${name} (${(blob.size / 1e6).toFixed(1)} Mo)`)
    }
  } catch (error) {
    why = error.message
  }
  if (inApp) {
    unsent = blob
    $('retry').hidden = false
    return show('result', `Pas envoyé (${why})`)
  }
  show('result', `Pas envoyé (${why}) — fichier téléchargé à la place`)
  const href = URL.createObjectURL(blob)
  Object.assign(document.createElement('a'), { href, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(href), 0)
}

const client = () => import('../js/supabaseClient.js').then((module) => module.supabase)

// Said before anything is recorded: in the app, a take nobody can send is a
// take lost, so the page will not start one.
async function showDestination() {
  const session = await client()
    .then((supabase) => supabase.auth.getSession())
    .then(({ data }) => data.session, () => null)
  if (session) return show('destination', `espace privé de ${session.user.email}`)
  if (!inApp) return show('destination', 'pas connecté : la prise sera téléchargée')
  show('destination', 'pas connecté : connectez-vous d’abord (page Données), puis revenez ici')
  $('toggle').disabled = true
}

// The sessions this device records from the score page (js/sessionCapture.js):
// asked for here, by the flag that page reads (SESSION_CAPTURE_KEY), and
// what was sent today said here, that page showing none of it.
function showSessions() {
  const asked = Boolean(localStorage.getItem(SESSION_CAPTURE_KEY))
  $('sessions').checked = asked
  if (!asked) return show('sessionsState', '')
  const { seconds, unheardSeconds, sentAt, error } = readLog()
  const unheard = unheardSeconds ? ` (dont ${Math.round(unheardSeconds / 60)} où le micro n’entendait pas le piano)` : ''
  const sent = `Aujourd’hui : ${Math.round(seconds / 60)} min envoyées sur ${DAILY_SECONDS / 60}${unheard}`
  const last = sentAt ? `, la dernière à ${new Date(sentAt).toLocaleTimeString('fr', { hour: '2-digit', minute: '2-digit' })}` : ''
  const why = STOPPED[error] ? `arrêté : ${STOPPED[error]}` : `dernier envoi refusé : ${error}`
  show('sessionsState', sent + last + (error ? ` — ${why}` : ''))
}

// What stopped the recording, in the player's words; anything else in the
// log is the bucket's answer to a minute it refused.
const STOPPED = {
  [STOPS.signedOut]: 'il faut être connecté (page Données)',
  [STOPS.unheard]: 'le micro n’entendait pas le piano (casque ?)',
  [STOPS.silent]: 'le micro n’a rien donné',
}

$('sessions').addEventListener('change', () => {
  if ($('sessions').checked) localStorage.setItem(SESSION_CAPTURE_KEY, '1')
  else localStorage.removeItem(SESSION_CAPTURE_KEY)
  showSessions()
})
$('toggle').addEventListener('click', () => (take ? stopTake() : startTake()).catch((e) => show('result', e.message)))
$('retry').addEventListener('click', () => unsent && deliver(unsent))
listenToKeyboards()
checkMicrophone()
showDestination()
showSessions()
