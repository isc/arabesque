// Mic-mode capture: records, on one clock, the microphone's raw signal, the
// notes a MIDI keyboard says were played, and what mic mode heard live.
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
import { encodeCaptureWav } from './captureWav.js'
import { $, show, inApp, listenToKeyboards, checkMicrophone, openMicrophone } from './devPage.js'

let take = null // the capture in progress
let unsent = null // the last take, while its upload has not gone through

function onMidi(event) {
  if (isNoteOn(event.data)) show('lastMidi', noteName(event.data[1]))
  take?.midi.push({ t: event.timeStamp - take.t0, data: [...event.data] })
}

async function startTake() {
  const microphone = await openMicrophone()
  const { stream, context, recorder, track } = microphone
  take = {
    t0: performance.now(),
    microphone,
    context,
    blocks: [],
    frames: 0,
    arrivals: [], // [ms since t0, frames recorded once this block landed]
    midi: [],
    heard: [],
    settings: { ...track.getSettings(), label: track.label, baseLatency: context.baseLatency },
    source: $('source').value,
    note: $('note').value.trim(),
  }
  recorder.port.onmessage = ({ data }) => {
    take.blocks.push(data)
    take.frames += data.length
    take.arrivals.push([performance.now() - take.t0, take.frames])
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
    show('counts', `${notes(take.midi)} notes MIDI, ${notes(take.heard)} entendues par le micro`)
  }, 250)
}

async function stopTake() {
  if (!take) return
  const { context, blocks, frames } = take
  clearInterval(take.clock)
  stopListening()
  await take.microphone.close()

  const samples = new Float32Array(frames)
  let at = 0
  for (const block of blocks) {
    samples.set(block, at)
    at += block.length
  }
  const wav = encodeCaptureWav(samples, context.sampleRate, {
    recordedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    sampleRate: context.sampleRate,
    settings: take.settings,
    arrivals: take.arrivals,
    midi: take.midi,
    heard: take.heard,
    source: take.source,
    note: take.note,
  })
  take = null
  $('toggle').textContent = '● Enregistrer'
  await deliver(new Blob([wav], { type: 'audio/wav' }))
}

// Into the private bucket when signed in (supabase/mic-captures.sql), where
// the developer fetches it; to the Downloads folder otherwise, except in the
// iOS app, which keeps it for another try.
async function deliver(blob) {
  const name = `${new Date().toISOString().replace(/[:.]/g, '-')}.wav`
  let why = 'pas connecté (page Données)'
  try {
    const supabase = await client()
    const { session } = (await supabase.auth.getSession()).data
    if (session) {
      show('result', 'Envoi…')
      const path = `${session.user.id}/${name}`
      const { error } = await supabase.storage.from('mic-captures').upload(path, blob, { contentType: 'audio/wav' })
      if (!error) {
        unsent = null
        $('retry').hidden = true
        return show('result', `Envoyé : ${name} (${(blob.size / 1e6).toFixed(1)} Mo)`)
      }
      why = error.message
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

$('toggle').addEventListener('click', () => (take ? stopTake() : startTake()).catch((e) => show('result', e.message)))
$('retry').addEventListener('click', () => unsent && deliver(unsent))
listenToKeyboards(onMidi)
checkMicrophone()
showDestination()
