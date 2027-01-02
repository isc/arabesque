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
//   node scripts/mic-captures.mjs harvest [dir]      # bring the recorded sessions home, and empty the bucket of them
//
// Everything lands in HOME_DIR, outside any checkout: the recordings are of
// somebody's home, and nobody's to commit. The bucket is private
// (supabase/mic-captures.sql): downloading uses the project's service key,
// fetched through the Management API with the token in
// ~/.supabase/access-token and never written anywhere.
//
// A device set to it also records the sessions played on it, a minute at a
// time (public/js/sessionCapture.js), into a sessions/ folder of its player's.
// Those are what the chords network is to be trained on, and far more sound
// than the project's storage can keep: `harvest` fetches everything the
// bucket holds and, once a minute is on disk whole, deletes it from the
// bucket. Takes are fetched too and left where they are. A minute of a
// session is a take in every other way: `replay` scores it the same.
//
// The replay runs the very listener the page runs (jitMpe.js) and the page's
// own judgement of what it hears (createKeyboard in micInput.js), so a change
// to either, or to the network's weights, can be judged here, against real
// takes, before anyone plays a note. It asks two questions, for a score knows
// what it is waiting for: what mic mode is sure of with nothing to go by, and
// what it finds when asked for the keys that were played. A take also says
// what mic mode heard live, on the device that made it, and what hearing it
// cost that device.
//
// The notch micInput.js puts ahead of the listener, for the metronome's
// click, is not replayed: the capture page plays no click.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { isNoteOn, noteName } from '../public/js/midi.js'
import { SUPABASE_URL } from '../public/js/supabaseConfig.js'
import { decodeCaptureWav, soundStart, BUCKET, SESSIONS } from '../public/js/captureWav.js'
import { keysHeardLate, pianoHeard } from '../public/js/keysHeard.js'
import { createListener, parseSafetensors, NETWORK, ROW_MS } from '../public/js/jitMpe.js'
import { createKeyboard } from '../public/js/micInput.js'
import { api, die, query, quote } from './lib/supabase.mjs'

const HOME_DIR = join(homedir(), '.local', 'share', 'arabesque', 'mic-captures')
const NETWORK_DIR = join(import.meta.dirname, '..', 'public', 'models', 'jit-mpe')
// A detection counts for a MIDI note if it starts within this window of it.
const MATCH_FROM_MS = -50
const MATCH_TO_MS = 500

const quantile = (values, q) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))]
const median = (values) => quantile(values, 0.5)
const mb = (bytes, digits = 0) => `${(bytes / 1e6).toFixed(digits)} MB`

// Everything the bucket holds, oldest first: the takes, and the minutes of
// sessions, which are the files in a sessions/ folder of a player's.
const objects = () =>
  query(
    `select name, created_at, (metadata->>'size')::bigint as size,
            coalesce((storage.foldername(name))[2] = ${quote(SESSIONS)}, false) as session
     from storage.objects where bucket_id = ${quote(BUCKET)} order by created_at`,
  )

async function list() {
  const all = await objects()
  const takes = all.filter((row) => !row.session)
  const minutes = all.filter((row) => row.session)
  if (!takes.length) console.log('No takes yet.')
  for (const row of takes.slice(-20).reverse()) console.log(`${row.created_at.slice(0, 16)}  ${mb(row.size, 1)}  ${row.name}`)
  if (minutes.length) console.log(`\n${minutes.length} minute(s) of session waiting for harvest (${mb(sizeOf(minutes))})`)
}

async function get(name) {
  const all = await objects()
  const row = name ? all.find((each) => each.name === name) : all.findLast((each) => !each.session)
  if (!row) die(name ? `No ${name} in the bucket.` : 'No takes yet.')
  const path = await fetched(await storage(), row)
  console.log(`Saved ${path}\n`)
  await replay(path)
}

// The bucket, as the service key reaches it: any path under the Storage API.
async function storage() {
  const keys = await api('/api-keys?reveal=true')
  const serviceKey = keys.find((key) => key.name === 'service_role')?.api_key
  if (!serviceKey) die('No service_role key returned by the Management API.')
  return async (path, init = {}) => {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, ...init.headers },
    })
    if (!res.ok) die(`Storage ${res.status}: ${await res.text()}`)
    return res
  }
}

const sizeOf = (rows) => rows.reduce((bytes, row) => bytes + Number(row.size), 0)

// Where an object of the bucket is kept on disk, fetched first unless it is
// there already, whole. A recording of somebody's home: the directory is its
// reader's alone.
async function fetched(bucket, { name, size, session }, dir = HOME_DIR) {
  const path = join(dir, session ? SESSIONS : '', basename(name))
  const onDisk = () => statSync(path, { throwIfNoEntry: false })?.size
  if (onDisk() === Number(size)) return path
  const res = await bucket(`${BUCKET}/${name}`)
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  writeFileSync(path, Buffer.from(await res.arrayBuffer()))
  if (onDisk() !== Number(size)) die(`${name} came down as ${onDisk()} bytes of ${size}: nothing was deleted.`)
  return path
}

async function harvest(dir) {
  const all = await objects()
  const bucket = await storage()
  for (const row of all) await fetched(bucket, row, dir)
  // Everything is on disk whole, or the loop died: the sessions' minutes can
  // leave the bucket.
  const minutes = all.filter((row) => row.session)
  for (let at = 0; at < minutes.length; at += 100) {
    await bucket(BUCKET, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: minutes.slice(at, at + 100).map((row) => row.name) }),
    })
  }
  console.log(`${minutes.length} minute(s) of session taken out of the bucket (${mb(sizeOf(minutes))}); ${all.length - minutes.length} take(s) left in it`)
  const sessions = join(dir ?? HOME_DIR, SESSIONS)
  const kept = existsSync(sessions) ? readdirSync(sessions).filter((file) => file.endsWith('.wav')).length : 0
  console.log(`Sessions on disk: ${kept} minute(s), ${(kept / 60).toFixed(1)} h of sound, in ${sessions}`)
}

// A file's bytes as the ArrayBuffer the browser would have fetched.
function readBuffer(path) {
  const file = readFileSync(path)
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.length)
}

// What mic mode hears in the take, each key at the moment the page would know
// of it: `alone`, sure of it with no score to ask for anything, and `asked`,
// the score waiting for each key played from the moment it was.
function listenTo(samples, sampleRate, offset, played) {
  const alone = []
  const asked = []
  let now = 0
  const waiting = new Set(played)
  const owed = (note) => [...waiting].find((key) => key.note === note && inTime(now, key))
  const keep = (into) => (data) => isNoteOn(data) && into.push({ t: now, note: data[1] })
  const keyboards = [
    createKeyboard({ due: () => null, onMessage: keep(alone) }),
    createKeyboard({
      due: (note) => (owed(note) ? 'now' : null),
      onMessage(data) {
        if (isNoteOn(data)) waiting.delete(owed(data[1]))
        keep(asked)(data)
      },
    }),
  ]
  createListener({
    sampleRate,
    tensors: parseSafetensors(readBuffer(join(NETWORK_DIR, `${NETWORK}.safetensors`))),
    calibration: JSON.parse(readFileSync(join(NETWORK_DIR, `${NETWORK}.calibration.json`), 'utf8')),
    onNote(strike) {
      now = strike.knownAtMs + offset
      for (const keyboard of keyboards) keyboard.strike(strike)
    },
    onRelease: (release) => keyboards.forEach((keyboard) => keyboard.release(release)),
  }).push(samples)
  return { alone, asked }
}

async function replay(path) {
  const { sampleRate, samples, capture } = decodeCaptureWav(readBuffer(path))
  if (!capture) die(`${path} carries no capture chunk: not a take from the capture page.`)
  const played = capture.midi.filter((e) => isNoteOn(e.data)).map((e) => ({ t: e.t, note: e.data[1] }))

  console.log(`${capture.recordedAt}  ${(samples.length / sampleRate).toFixed(0)} s at ${sampleRate} Hz`)
  const sounding = { strings: 'the strings', 'strings-muted': 'the strings, muted', speakers: 'the speakers' }[capture.source]
  if (sounding) console.log(`Piano sounding through ${sounding}${capture.note ? ` — ${capture.note}` : ''}`)
  console.log(`Microphone: ${capture.settings.label} ${JSON.stringify(capture.settings)}`)
  console.log(capture.userAgent)
  // What decides whether a session's minute is sent at all (keysHeard.js).
  const keys = await keysHeardLate({ samples, sampleRate, arrivals: capture.arrivals, midi: capture.midi })
  const then = capture.keysHeard ? ` (the recorder counted ${capture.keysHeard.heard} of ${capture.keysHeard.keys})` : ''
  console.log(
    `The microphone ${pianoHeard(keys) ? 'hears' : 'DOES NOT HEAR'} the piano: ${keys.heard} of the ${keys.keys} keys looked at, ` +
      `the sound ${keys.behindMs} ms behind where a take has it${then}\n`,
  )
  const { alone, asked } = listenTo(samples, sampleRate, soundStart(capture.arrivals, sampleRate), played)
  report('Replay, the score waiting for what was played', played, asked, { detail: true })
  report('Replay, nothing asked for', played, alone)
  // A session's minute has none: mic mode does not listen while a keyboard plays.
  if (capture.heard) {
    const live = capture.heard.filter((e) => isNoteOn(e.data)).map((e) => ({ t: e.t, note: e.data[1] }))
    report('Live, nothing asked for (what the page heard while recording)', played, live)
  }
  deviceCost(capture.arrivals, sampleRate)
}

// What listening cost the device that made the take: the time each row of
// sound took it, and how far behind the sound it ran — the clock once a block
// was dealt with against the sound that block ends on, less the least that
// gap ever was (the two clocks' offset). A device that keeps up stays put; one
// that does not falls further behind as the take goes on. Takes from before
// 2026-12-22 listened on the page's own thread and did not say when they were
// done, which was the moment the block landed and its cost.
function deviceCost(arrivals, sampleRate) {
  const blocks = arrivals.filter(([, , cost]) => cost !== undefined)
  if (!blocks.length) return
  const rows = blocks.reduce((sum, [, , , n]) => sum + n, 0)
  const spent = blocks.reduce((sum, [, , cost]) => sum + cost, 0)
  const perRow = blocks.flatMap(([, , cost, n]) => Array(n).fill(cost / n))
  const gaps = blocks.map(([ms, frames, cost, , done = ms + cost]) => done - (frames / sampleRate) * 1000)
  const least = Math.min(...gaps)
  const behind = gaps.map((gap) => gap - least)
  const tail = behind.filter((_, i) => blocks[i][0] > blocks.at(-1)[0] - 10_000)
  console.log('== What listening cost the device')
  console.log(
    `A ${ROW_MS} ms row of sound: ${(spent / rows).toFixed(1)} ms on average (${Math.round((100 * spent) / (rows * ROW_MS))} % of real time), ` +
      `95 % under ${quantile(perRow, 0.95).toFixed(1)} ms, worst ${Math.max(...perRow).toFixed(1)} ms`,
  )
  console.log(
    `Behind the sound: median ${median(behind).toFixed(0)} ms, 95 % under ${quantile(behind, 0.95).toFixed(0)} ms, ` +
      `worst ${Math.max(...behind).toFixed(0)} ms; over the last ten seconds, median ${median(tail).toFixed(0)} ms\n`,
  )
}

// Whether a detection at `t` can be the key's.
const inTime = (t, key) => t - key.t >= MATCH_FROM_MS && t - key.t <= MATCH_TO_MS

// The keys played against those heard, two figures that go together: the
// keys found, and how late, and the detections nobody played. In `detail`,
// every key that was missed and every one that was not there.
function report(title, played, detected, { detail = false } = {}) {
  const used = new Set()
  const found = played.map((key) => {
    const hit = detected.find((d) => d.note === key.note && inTime(d.t, key) && !used.has(d))
    if (hit) used.add(hit)
    return hit && hit.t - key.t
  })
  const latencies = found.filter((latency) => latency !== undefined)
  const extra = detected.filter((d) => !used.has(d))

  console.log(`== ${title}`)
  console.log(
    `${latencies.length}/${played.length} found (${((100 * latencies.length) / (played.length || 1)).toFixed(1)} %)` +
      (latencies.length ? `, median latency ${median(latencies).toFixed(0)} ms` : '') +
      `, ${extra.length} heard that nobody played`,
  )
  const line = ({ t, note }, what) => console.log(`${(t / 1000).toFixed(2).padStart(7)} s  ${noteName(note).padEnd(4)} ${what}`)
  if (detail) {
    played.forEach((key, i) => found[i] === undefined && line(key, 'played, not heard'))
    extra.forEach((d) => line(d, 'heard, not played'))
  }
  console.log()
}

const [command, argument] = process.argv.slice(2)
if (command === 'list') await list()
else if (command === 'harvest') await harvest(argument)
else if (command === 'get') await get(argument)
else if (command === 'replay' && argument) await replay(argument)
else die('Usage: node scripts/mic-captures.mjs list | get [name] | replay <file.wav> | harvest [dir]')
