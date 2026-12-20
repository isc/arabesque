// Chords through the microphone, tried where they have to work: runs JIT-MPE
// (jitMpe.js) on the microphone's samples as they arrive, says what a row of
// sound costs this device, and — the piano sending its MIDI as well — counts
// the keys it heard against the keys played. A developer's tool, reached like
// the capture page from the previews section of the ⚙️ menu.
//
// The count is a live reading, on the page's clock: the figures a decision
// rests on come from takes (mic-capture.html), which scripts/mic-captures.mjs
// replays through the same network on one clock.

import { isNoteOn, noteName } from '../js/midi.js'
import { median } from '../js/practiceTime.js'
import { parseSafetensors, createListener, LOWEST_MIDI, ROW_MS } from './jitMpe.js'
import { scalarKernels, simdKernels } from './jitKernels.js'
import { $, show, listenToKeyboards, checkMicrophone, openMicrophone } from './devPage.js'

const MATCH_MS = 600 // how long after a key the microphone may still announce it
const RECENT = 500 // rows the cost is read over: ten seconds

// One way of doing the arithmetic per page load, so choosing the other loads
// the page again: an engine tried after the other runs slower for the code
// they share having seen both.
const engine = new URLSearchParams(location.search).get('calcul') !== 'js' && simdKernels
  ? { value: 'simd', name: 'WebAssembly SIMD', kernels: simdKernels }
  : { value: 'js', name: 'JavaScript', kernels: scalarKernels }
$('engine').value = engine.value
$('engine').addEventListener('change', () => location.assign(`?calcul=${$('engine').value}`))

let session = null // the microphone while it is listened to
let network = null // the weights, fetched once

async function loadNetwork() {
  const [weights, calibration] = await Promise.all([
    fetch('jit-mpe/S-s1.safetensors').then((r) => r.arrayBuffer()),
    fetch('jit-mpe/S-s1.calibration.json').then((r) => r.json()),
  ])
  return { tensors: parseSafetensors(weights), calibration, kernels: engine.kernels }
}

// What a row costs with the processor at full speed, on a network of its own.
// Fed by the microphone it rests between rows, and a processor that rests
// slows down: the live figure reads several times this one on a machine with
// room to spare, so this is the one that says how much room there is.
function fullSpeedCost(options) {
  const listener = createListener(options)
  const hiss = Float32Array.from({ length: listener.hop }, (_, n) => 0.01 * Math.sin(n * 12.9898))
  const run = (rows) => { for (let i = 0; i < rows; i++) listener.push(hiss) }
  run(20) // the engine's own warming up
  // Timed as a whole: Safari's clock only counts whole milliseconds.
  const started = performance.now()
  run(60)
  return (performance.now() - started) / 60
}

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
  network ??= await loadNetwork()
  const microphone = await openMicrophone({ block: 1024 })
  const { context, recorder, track } = microphone
  const options = { sampleRate: context.sampleRate, ...network }
  show('speed', `${engine.name}, ${fullSpeedCost(options).toFixed(1)} ms la trame`)
  session = { microphone, costs: [], worst: 0, spent: 0, rows: 0, frames: 0, offset: Infinity, behind: 0, late: 0, sounding: [], waiting: [], delays: [], played: 0, matched: 0, missed: 0, extra: 0 }
  const listener = createListener({
    ...options,
    onNote,
    onRow: ({ sounding }) => {
      session.rows++
      session.sounding = [...sounding].flatMap((on, p) => (on ? [LOWEST_MIDI + p] : []))
    },
  })
  recorder.port.onmessage = ({ data }) => {
    if (!session) return
    const before = session.rows, started = performance.now()
    listener.push(data)
    const rows = session.rows - before, now = performance.now()
    if (rows) {
      const cost = (now - started) / rows
      session.spent += now - started
      session.worst = Math.max(session.worst, cost)
      for (let i = 0; i < rows; i++) session.costs.push(cost)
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
