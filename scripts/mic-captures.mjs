#!/usr/bin/env node
// scripts/mic-captures.mjs
//
// Fetches the takes recorded on public/dev/mic-capture.html and scores mic
// mode against them. A take holds a microphone recording of a piano that was
// also sending MIDI: the MIDI says what was played, and replaying the sound
// through the detector says what mic mode would have heard.
//
//   node scripts/mic-captures.mjs list               # the latest takes in the bucket
//   node scripts/mic-captures.mjs get [name]         # download one (default: the latest), then replay it
//   node scripts/mic-captures.mjs replay <file.wav>  # score a take already on disk
//
// Takes land in tmp/mic-captures/. The bucket is private (supabase/mic-captures.sql):
// downloading uses the project's service key, fetched through the Management
// API with the token in ~/.supabase/access-token and never written anywhere.
//
// The replay runs the very frame reading and note tracker the page runs
// (readFrame, createNoteTracker), so a change to either can be judged here,
// against real takes, before anyone plays a note. The notch micInput.js puts
// ahead of them, for the metronome's click, is not replayed: the capture page
// plays no click.
//
// It then replays the take through the network the chords trial runs
// (public/dev/mic-keys.html, jitMpe.js), scored the same way: several keys at
// once is what that one is for. The capture page runs that network while it
// records, so a take also says what it heard live, on the device that made
// the take, and what hearing it cost that device.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { readFrame, readPitch, createNoteTracker, FFT_SIZE, FRAME_MS } from '../public/js/pitchDetection.js'
import { isNoteOn, noteName } from '../public/js/midi.js'
import { SUPABASE_URL } from '../public/js/supabaseConfig.js'
import { decodeCaptureWav } from '../public/dev/captureWav.js'
import { createListener, parseSafetensors, ROW_MS } from '../public/dev/jitMpe.js'
import { scalarKernels, simdKernels } from '../public/dev/jitKernels.js'
import { api, die, query, quote } from './lib/supabase.mjs'

const BUCKET = 'mic-captures'
const OUT_DIR = join(import.meta.dirname, '..', 'tmp', 'mic-captures')
const NETWORK_DIR = join(import.meta.dirname, '..', 'public', 'dev', 'jit-mpe')
// A detection counts for a MIDI note if it starts within this window of it.
const MATCH_FROM_MS = -50
const MATCH_TO_MS = 500

const quantile = (values, q) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))]
const median = (values) => quantile(values, 0.5)
const db = (rms) => `${(20 * Math.log10(rms || 1e-9)).toFixed(0)} dB`

async function list() {
  const rows = await query(
    `select name, created_at, (metadata->>'size')::bigint as size from storage.objects
     where bucket_id = ${quote(BUCKET)} order by created_at desc limit 20`,
  )
  if (!rows.length) return console.log('No takes yet.')
  for (const row of rows) console.log(`${row.created_at.slice(0, 16)}  ${(row.size / 1e6).toFixed(1)} MB  ${row.name}`)
}

async function get(name) {
  if (!name) {
    const [latest] = await query(
      `select name from storage.objects where bucket_id = ${quote(BUCKET)} order by created_at desc limit 1`,
    )
    if (!latest) die('No takes yet.')
    name = latest.name
  }
  const keys = await api('/api-keys?reveal=true')
  const serviceKey = keys.find((key) => key.name === 'service_role')?.api_key
  if (!serviceKey) die('No service_role key returned by the Management API.')
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${name}`, {
    headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
  })
  if (!res.ok) die(`Storage ${res.status}: ${await res.text()}`)
  mkdirSync(OUT_DIR, { recursive: true })
  const path = join(OUT_DIR, basename(name))
  writeFileSync(path, Buffer.from(await res.arrayBuffer()))
  console.log(`Saved ${path}\n`)
  replay(path)
}

// A file's bytes as the ArrayBuffer the browser would have fetched.
function readBuffer(path) {
  const file = readFileSync(path)
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.length)
}

// What the chords network hears in the take, each key at the moment the page
// would know of it.
function hearChords(samples, sampleRate, offset) {
  const heard = []
  createListener({
    sampleRate,
    tensors: parseSafetensors(readBuffer(join(NETWORK_DIR, 'S-s1.safetensors'))),
    calibration: JSON.parse(readFileSync(join(NETWORK_DIR, 'S-s1.calibration.json'), 'utf8')),
    kernels: simdKernels ?? scalarKernels,
    onNote: ({ midi, knownAtMs }) => heard.push({ t: knownAtMs + offset, note: midi }),
  }).push(samples)
  return heard
}

function replay(path) {
  const { sampleRate, samples, capture } = decodeCaptureWav(readBuffer(path))
  if (!capture) die(`${path} carries no capture chunk: not a take from the capture page.`)
  const hop = Math.round((sampleRate * FRAME_MS) / 1000)
  const msOfFrame = (end) => (end / sampleRate) * 1000

  // Audio time to page time: a block arrives after its last sample was
  // captured, never before, so the earliest-looking block is the best clock.
  const offset = Math.min(...capture.arrivals.map(([ms, frames]) => ms - msOfFrame(frames)))

  // The replay, frame by frame, as the page reads it.
  const frames = []
  const heard = []
  const tracker = createNoteTracker({ onNoteOn: (note) => heard.push({ t: frames.at(-1).t, note }), onNoteOff: () => {} })
  for (let end = FFT_SIZE; end <= samples.length; end += hop) {
    const window = samples.subarray(end - FFT_SIZE, end)
    const { rms, midi } = readFrame(window, sampleRate)
    frames.push({ t: msOfFrame(end) + offset, rms, window })
    tracker.push({ midi, rms })
  }
  // MPM's raw reading, unthresholded, for the few frames a miss is explained by.
  const rawPitch = ({ window }) => readPitch(window, sampleRate)

  const played = capture.midi.filter((e) => isNoteOn(e.data)).map((e) => ({ t: e.t, note: e.data[1] }))
  const live = capture.heard.filter((e) => isNoteOn(e.data)).map((e) => ({ t: e.t, note: e.data[1] }))

  console.log(`${capture.recordedAt}  ${(samples.length / sampleRate).toFixed(0)} s at ${sampleRate} Hz`)
  const sounding = { strings: 'the strings', 'strings-muted': 'the strings, muted', speakers: 'the speakers' }[capture.source]
  if (sounding) console.log(`Piano sounding through ${sounding}${capture.note ? ` — ${capture.note}` : ''}`)
  console.log(`Microphone: ${capture.settings.label} ${JSON.stringify(capture.settings)}`)
  console.log(`${capture.userAgent}\n`)
  report('Replay', played, heard, frames, rawPitch)
  report('Live (what the page heard while recording)', played, live, null)
  report('Replay through the chords network (JIT-MPE)', played, hearChords(samples, sampleRate, offset), null)
  if (!capture.chords) return
  report('Live through the chords network (what it heard while recording)', played, capture.chords.heard, null)
  deviceCost(capture, msOfFrame)
}

// What the chords network cost the device that made the take: the time each
// row of sound took it, and how far behind the sound the page ran — the clock
// once a block was dealt with against the sound that block ends on, less the
// least that gap ever was (the two clocks' offset). A device that keeps up
// stays put; one that does not falls further behind as the take goes on.
function deviceCost({ chords, arrivals }, msOfFrame) {
  const blocks = arrivals.filter(([, , cost]) => cost !== undefined)
  const rows = blocks.reduce((sum, [, , , n]) => sum + n, 0)
  const spent = blocks.reduce((sum, [, , cost]) => sum + cost, 0)
  const perRow = blocks.flatMap(([, , cost, n]) => Array(n).fill(cost / n))
  const gaps = blocks.map(([ms, frames, cost]) => ms + cost - msOfFrame(frames))
  const least = Math.min(...gaps)
  const behind = gaps.map((gap) => gap - least)
  const tail = behind.filter((_, i) => blocks[i][0] > blocks.at(-1)[0] - 10_000)
  console.log(`== What the chords network cost the device (${chords.engine})`)
  console.log(`A ${ROW_MS} ms row of sound: ${chords.fullSpeedMs.toFixed(1)} ms at full speed`)
  console.log(
    `While recording: ${(spent / rows).toFixed(1)} ms on average (${Math.round((100 * spent) / (rows * ROW_MS))} % of real time), ` +
      `95 % under ${quantile(perRow, 0.95).toFixed(1)} ms, worst ${Math.max(...perRow).toFixed(1)} ms`,
  )
  console.log(
    `Behind the sound: median ${median(behind).toFixed(0)} ms, 95 % under ${quantile(behind, 0.95).toFixed(0)} ms, ` +
      `worst ${Math.max(...behind).toFixed(0)} ms; over the last ten seconds, median ${median(tail).toFixed(0)} ms\n`,
  )
}

// Each MIDI note against the detections: found (and how late), found as
// another note, or missed; and detections that match nothing played.
function report(title, played, detected, frames, rawPitch) {
  const used = new Set()
  const near = (t) => detected.filter((d) => d.t - t >= MATCH_FROM_MS && d.t - t <= MATCH_TO_MS && !used.has(d))
  // Every key its own note first: in a chord, the detection of one key is
  // not another key's wrong note.
  const hitOf = new Map()
  for (const key of played) {
    const hit = near(key.t).find((d) => d.note === key.note)
    if (hit) hitOf.set(key, hit) && used.add(hit)
  }
  const rows = played.map((key) => {
    const { t, note } = key
    if (hitOf.has(key)) return { t, note, verdict: 'hit', latency: hitOf.get(key).t - t }
    const other = near(t)[0]
    if (other) used.add(other)
    return { t, note, verdict: other ? `heard ${noteName(other.note)}` : 'missed' }
  })
  const extra = detected.filter((d) => !used.has(d))
  const hits = rows.filter((r) => r.verdict === 'hit')

  console.log(`== ${title}`)
  console.log(
    `${hits.length}/${played.length} found, ${rows.length - hits.length} not` +
      (hits.length ? `, median latency ${median(hits.map((h) => h.latency)).toFixed(0)} ms` : '') +
      `, ${extra.length} heard that nobody played`,
  )
  if (!frames) return console.log()
  for (const row of rows) {
    const line = `${(row.t / 1000).toFixed(2).padStart(7)} s  ${noteName(row.note).padEnd(4)} ${row.verdict === 'hit' ? `hit +${row.latency.toFixed(0)} ms` : row.verdict}`
    console.log(row.verdict === 'hit' ? line : `${line.padEnd(36)} ${why(row, frames, rawPitch)}`)
  }
  for (const d of extra) console.log(`${(d.t / 1000).toFixed(2).padStart(7)} s  ${noteName(d.note).padEnd(4)} heard, not played`)
  console.log()
}

// What the frames said where a note was missed: how loud it came in against
// the room just before, and the strongest pitch reading in its first 300 ms.
function why({ t }, frames, rawPitch) {
  const room = frames.filter((f) => f.t > t - 1000 && f.t < t - 50)
  const during = frames.filter((f) => f.t >= t && f.t <= t + 300)
  if (!during.length) return '(outside the recording)'
  const loudest = during.reduce((a, b) => (b.rms > a.rms ? b : a))
  const [frequency, clarity] = during.map(rawPitch).reduce((a, b) => (b[1] > a[1] ? b : a))
  const roomRms = room.length ? Math.min(...room.map((f) => f.rms)) : NaN
  return `peak ${db(loudest.rms)} over room ${db(roomRms)}; clearest ${frequency.toFixed(1)} Hz at ${clarity.toFixed(2)}`
}

const [command, argument] = process.argv.slice(2)
if (command === 'list') await list()
else if (command === 'get') await get(argument)
else if (command === 'replay' && argument) replay(argument)
else die('Usage: node scripts/mic-captures.mjs list | get [name] | replay <file.wav>')
