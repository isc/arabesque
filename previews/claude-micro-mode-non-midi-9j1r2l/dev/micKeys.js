// Chords through the microphone, tried where they have to work: runs JIT-MPE
// (jitMpe.js) on the microphone's samples as they arrive, says what a row of
// sound costs this device, and — the piano sending its MIDI as well — counts
// the keys it heard against the keys played. A developer's tool, reached like
// the capture page from the previews section of the ⚙️ menu.
//
// A live reading, to watch: the figures a decision rests on come from takes
// (mic-capture.html), which run this network too and carry what it heard and
// what it cost, for scripts/mic-captures.mjs to score on one clock.

import { isNoteOn, noteName } from '../js/midi.js'
import { median } from '../js/practiceTime.js'
import { LOWEST_MIDI, ROW_MS } from './jitMpe.js'
import { ENGINES, loadNetwork, fullSpeedCost, timedListener } from './chordsNetwork.js'
import { $, show, listenToKeyboards, checkMicrophone, openMicrophone } from './devPage.js'

const MATCH_MS = 600 // how long after a key the microphone may still announce it
const RECENT = 500 // rows the cost is read over: ten seconds

// One way of doing the arithmetic per page load, so choosing the other loads
// the page again: an engine tried after the other runs slower for the code
// they share having seen both.
const asked = new URLSearchParams(location.search).get('calcul')
const engine = ENGINES.find(({ id }) => id === asked) ?? ENGINES[0]
$('engine').value = engine.id
$('engine').addEventListener('change', () => location.assign(`?calcul=${$('engine').value}`))

let session = null // the microphone while it is listened to

// Keys the keyboard said were played and the microphone has not announced yet.
function onMidi(event) {
  if (!isNoteOn(event.data)) return
  show('lastMidi', noteName(event.data[1]))
  if (!session) return
  session.played++
  session.waiting.push({ midi: event.data[1], at: event.timeStamp })
}

function onNote({ midi }) {
  show('lastHeard', noteName(midi))
  const i = session.waiting.findIndex((key) => key.midi === midi)
  if (i < 0) return session.extra++
  session.delays.push(performance.now() - session.waiting[i].at)
  session.waiting.splice(i, 1)
  session.matched++
}

function report() {
  const { costs, delays, waiting } = session
  // A key nobody announced in time was missed.
  const now = performance.now()
  while (waiting.length && now - waiting[0].at > MATCH_MS) {
    waiting.shift()
    session.missed++
  }
  if (costs.length) {
    const sorted = [...costs].sort((a, b) => a - b)
    show('cost', `médiane ${median(costs).toFixed(1)} ms · 95 % sous ${sorted[Math.floor(sorted.length * 0.95)].toFixed(1)} ms · pire ${session.worst.toFixed(0)} ms · ${Math.round((100 * session.spent) / (session.rows * ROW_MS))} % du temps réel`)
    show('late', `${Math.round(session.behind)} ms (au pire ${Math.round(session.late)} ms)`)
  }
  show('sounding', session.sounding.length ? session.sounding.map(noteName).join(' ') : '—')
  if (session.played) {
    show('tally', `${session.played} touches · reconnues ${session.matched}${delays.length ? ` (délai médian ${Math.round(median(delays))} ms)` : ''} · manquées ${session.missed} · en trop ${session.extra}`)
  } else {
    show('tally', session.extra ? `pas de MIDI reçu · ${session.extra} notes entendues` : '—')
  }
}

async function start() {
  show('result', 'Chargement du réseau…')
  const network = await loadNetwork()
  const microphone = await openMicrophone({ block: 1024 })
  const { context, recorder, track } = microphone
  const options = { sampleRate: context.sampleRate, ...network, kernels: engine.kernels }
  show('speed', `${engine.name}, ${fullSpeedCost(options).toFixed(1)} ms la trame`)
  session = { microphone, costs: [], worst: 0, spent: 0, rows: 0, frames: 0, offset: Infinity, behind: 0, late: 0, sounding: [], waiting: [], delays: [], played: 0, matched: 0, missed: 0, extra: 0 }
  const hear = timedListener({
    ...options,
    onNote,
    onRow: ({ sounding }) => {
      session.sounding = [...sounding].flatMap((on, p) => (on ? [LOWEST_MIDI + p] : []))
    },
  })
  recorder.port.onmessage = ({ data }) => {
    if (!session) return
    const { cost, rows } = hear(data)
    const now = performance.now()
    if (rows) {
      session.rows += rows
      session.spent += cost
      session.worst = Math.max(session.worst, cost / rows)
      for (let i = 0; i < rows; i++) session.costs.push(cost / rows)
      if (session.costs.length > RECENT) session.costs.splice(0, session.costs.length - RECENT)
    }
    // How far the page runs behind the sound: the clock against the samples
    // dealt with, less the least that gap ever was (the two clocks' offset).
    // It stays put on a device that keeps up and grows on one that does not.
    session.frames += data.length
    const gap = now - (session.frames / context.sampleRate) * 1000
    session.offset = Math.min(session.offset, gap)
    session.behind = gap - session.offset
    session.late = Math.max(session.late, session.behind)
  }
  track.onended = stop
  session.clock = setInterval(report, 250)
  show('result', '')
  $('toggle').textContent = '■ Arrêter'
}

async function stop() {
  if (!session) return
  const { microphone, clock } = session
  clearInterval(clock)
  report()
  session = null
  await microphone.close()
  $('toggle').textContent = '● Écouter'
}

$('toggle').addEventListener('click', () => (session ? stop() : start()).catch((e) => show('result', e.message)))
listenToKeyboards(onMidi)
checkMicrophone()
