// Mic-mode capture: records, on one clock, the microphone's raw signal, the
// notes a MIDI keyboard says were played, and what mic mode heard live — and
// what the chords network on trial (jitMpe.js) heard beside it, with what
// hearing it cost this device: nobody has to read figures off a screen.
//
// The keyboard is the ground truth. A piano that sends MIDI while it sounds
// — a hybrid through its strings or its speakers, a digital one through its
// speakers — gives, in one take, the sound mic mode has to work from and the
// answer it should have reached; scripts/mic-captures.mjs replays the sound
// through the detector and scores it against the MIDI. A developer's tool,
// reached from the previews section of the ⚙️ menu (headerMenu.js), which is
// also how it is reached inside the iOS app, where there is no address bar.

import { start as startListening, stop as stopListening } from '../js/micInput.js'
import { computeRms } from '../js/pitchDetection.js'
import { isNoteOn, noteName } from '../js/midi.js'
import { captureWav, captureFileName, pcm16 } from '../js/captureWav.js'
import { readLog, playerFolder, DAILY_SECONDS, STOPS } from '../js/sessionCapture.js'
import { SESSION_CAPTURE_KEY } from '../js/utils.js'
import { ENGINES, loadNetwork, fullSpeedCost, timedListener } from './chordsNetwork.js'
import { $, show, inApp, listenToKeyboards, checkMicrophone, openMicrophone } from './devPage.js'

let take = null // the capture in progress
let unsent = null // the last take, while its upload has not gone through

function onMidi(event) {
  if (isNoteOn(event.data)) show('lastMidi', noteName(event.data[1]))
  take?.midi.push({ t: event.timeStamp - take.t0, data: [...event.data] })
}

async function startTake() {
  // The chords network listens to the take as it is made. Its weights are
  // fetched before the microphone opens, and a take is worth making without
  // them. Blocks as short as the chords page asks for: the network answers
  // what it hears, and a block is that much sound it has not heard yet.
  const network = await loadNetwork().catch(() => null)
  const microphone = await openMicrophone({ block: 1024 })
  const { stream, context, recorder } = microphone
  const [engine] = ENGINES
  const options = network && { sampleRate: context.sampleRate, ...network, kernels: engine.kernels }
  take = {
    t0: performance.now(),
    microphone,
    context,
    blocks: [],
    frames: 0,
    // [ms since t0, frames recorded once this block landed], then, the chords
    // network listening, [ms it took over the block, rows of sound it completed]
    arrivals: [],
    midi: [],
    heard: [],
    // The keys the network announced, on the take's clock.
    chords: options && { engine: engine.name, heard: [] },
    options,
    source: $('source').value,
    note: $('note').value.trim(),
  }
  const hear = options && timedListener({
    ...options,
    onNote: ({ midi }) => take.chords.heard.push({ t: performance.now() - take.t0, note: midi }),
  })
  recorder.port.onmessage = ({ data }) => {
    if (!take) return
    take.blocks.push(data)
    take.frames += data.length
    const arrival = [performance.now() - take.t0, take.frames]
    if (hear) {
      const { cost, rows } = hear(data)
      arrival.push(cost, rows)
    }
    take.arrivals.push(arrival)
    show('level', `${(20 * Math.log10(computeRms(data) || 1e-9)).toFixed(0)} dBFS`)
  }

  // Mic mode itself, listening to the same stream: what it concluded live.
  await startListening({
    stream,
    onMessage: (data) => {
      take.heard.push({ t: performance.now() - take.t0, data: [...data] })
      if (isNoteOn(data)) show('lastHeard', noteName(data[1]))
    },
    onEnded: stopTake,
    isPageSounding: () => false,
  })

  $('toggle').textContent = '■ Arrêter'
  take.clock = setInterval(() => {
    const notes = (events) => events.filter((e) => isNoteOn(e.data)).length
    show('elapsed', `${Math.round((performance.now() - take.t0) / 1000)} s`)
    const byChords = take.chords ? `${take.chords.heard.length} par le réseau d’accords` : 'réseau d’accords indisponible'
    show('counts', `${notes(take.midi)} notes MIDI, ${notes(take.heard)} entendues par le micro, ${byChords}`)
  }, 250)
}

async function stopTake() {
  if (!take) return
  const { context, blocks } = take
  clearInterval(take.clock)
  stopListening()
  await take.microphone.close()
  // Measured once the microphone is closed, where it disturbs nothing.
  if (take.chords) take.chords.fullSpeedMs = fullSpeedCost(take.options)

  const wav = captureWav(blocks.map(pcm16), context.sampleRate, {
    recordedAt: new Date().toISOString(),
    ...take.microphone.about,
    arrivals: take.arrivals,
    midi: take.midi,
    heard: take.heard,
    chords: take.chords,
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
listenToKeyboards(onMidi)
checkMicrophone()
showDestination()
showSessions()
