// A mic-mode capture as one file: a plain 16-bit mono WAV — any player opens
// it — carrying what was played alongside in a chunk of its own ('capt',
// JSON), which players skip. The capture page (dev/micCapture.js) and the
// recording of a session (sessionCapture.js) write it, and
// scripts/mic-captures.mjs reads it back.

const CAPTURE_CHUNK = 'capt'
const HEADER_BYTES = 44

// Where captures are kept (supabase/mic-captures.sql): the bucket, each
// player's own folder in it, and in that folder the one their sessions'
// minutes go to. Here because the pages that send and the script that
// fetches have nothing else in common.
export const BUCKET = 'mic-captures'
export const SESSIONS = 'sessions'

// A capture's file name: the moment it started, with nothing a path minds.
export const captureFileName = (date) => `${date.toISOString().replace(/[:.]/g, '-')}.wav`

// The time, on the clock a capture's MIDI is stamped on, of its first sample.
// `arrivals` gives each block's arrival on that clock with the frames arrived
// by then: a block arrives late, never early, so the earliest start any of
// them implies is the one.
export const soundStart = (arrivals, sampleRate) => Math.min(...arrivals.map(([ms, frames]) => ms - (frames / sampleRate) * 1000))

// The microphone's samples as the file holds them. Done block by block as the
// sound arrives: a minute of it in one go took WebKit a fifth of a second, in
// a page somebody is playing on. An Int16Array is in the machine's byte order
// and a WAV little-endian: so is every device this runs on.
export function pcm16(samples) {
  const pcm = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i++) pcm[i] = Math.round(Math.max(-1, Math.min(1, samples[i])) * 0x7fff)
  return pcm
}

// Bytes written one field after the other.
function fields(bytes) {
  const view = new DataView(new ArrayBuffer(bytes))
  let at = 0
  const write = {
    bytes: new Uint8Array(view.buffer),
    ascii(text) {
      for (const c of text) view.setUint8(at++, c.charCodeAt(0))
      return write
    },
    u16(n) {
      view.setUint16(at, n, true)
      at += 2
      return write
    },
    u32(n) {
      view.setUint32(at, n, true)
      at += 4
      return write
    },
  }
  return write
}

// The file, around blocks of sound already in 16 bits (pcm16).
export function captureWav(blocks, sampleRate, capture) {
  const json = new TextEncoder().encode(JSON.stringify(capture))
  const jsonPadded = json.length + (json.length % 2) // chunks are word-aligned
  const dataBytes = blocks.reduce((bytes, block) => bytes + block.byteLength, 0)
  const head = fields(HEADER_BYTES)
  head.ascii('RIFF').u32(HEADER_BYTES - 8 + dataBytes + 8 + jsonPadded).ascii('WAVE')
  head.ascii('fmt ').u32(16).u16(1).u16(1).u32(sampleRate).u32(sampleRate * 2).u16(2).u16(16)
  head.ascii('data').u32(dataBytes)
  const tail = fields(8 + jsonPadded)
  tail.ascii(CAPTURE_CHUNK).u32(json.length).bytes.set(json, 8)
  return new Blob([head.bytes, ...blocks, tail.bytes], { type: 'audio/wav' })
}

export function decodeCaptureWav(buffer) {
  const view = new DataView(buffer)
  const ascii = (at) => String.fromCharCode(...new Uint8Array(buffer, at, 4))
  let sampleRate = null
  let samples = null
  let capture = null
  for (let at = 12; at + 8 <= view.byteLength; ) {
    const id = ascii(at)
    const size = view.getUint32(at + 4, true)
    const body = at + 8
    if (id === 'fmt ') sampleRate = view.getUint32(body + 4, true)
    if (id === 'data') {
      samples = new Float32Array(size / 2)
      for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(body + i * 2, true) / 0x7fff
    }
    if (id === CAPTURE_CHUNK) capture = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, body, size)))
    at = body + size + (size % 2)
  }
  return { sampleRate, samples, capture }
}
