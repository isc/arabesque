import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseSafetensors, createListener, biasTable, NOTES, DELAYS, ROW_MS } from '../../public/js/jitMpe.js'
import { scalarKernels, simdKernels } from '../../public/js/jitKernels.js'
import expected from './jit-mpe-logits.json'

// The port is held to the original network's own answers (support/jit-mpe-fixture.py
// wrote them from PyTorch), on a signal both sides build alike: a chord, a key over it, then
// a key of the chord struck again while it rings.
function signal({ sampleRate, seconds, notes }) {
  const samples = new Float32Array(Math.floor(seconds * sampleRate))
  for (const [midi, start] of notes) {
    const hz = 440 * 2 ** ((midi - 69) / 12)
    for (let n = 0; n < samples.length; n++) {
      const t = n / sampleRate - start
      if (t < 0) continue
      let sum = 0
      for (let h = 1; h <= 6; h++) sum += (0.05 / h) * Math.sin(2 * Math.PI * h * hz * t)
      samples[n] += sum * Math.exp(-3 * t)
    }
  }
  return samples
}

const file = readFileSync('public/models/jit-mpe/piano-1.safetensors')
const tensors = parseSafetensors(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))
const calibration = JSON.parse(readFileSync('public/models/jit-mpe/piano-1.calibration.json', 'utf8'))

function listen(samples, kernels, blockSize = 1024) {
  const rows = [], notes = []
  const listener = createListener({
    sampleRate: expected.sampleRate, tensors, calibration, kernels,
    onNote: (note) => notes.push(note),
    onRow: ({ presence, onset, silent }) => rows.push({ presence: Float32Array.from(presence), onset: Float32Array.from(onset), silent }),
  })
  for (let at = 0; at < samples.length; at += blockSize) listener.push(samples.subarray(at, at + blockSize))
  return { rows, notes }
}

const samples = signal(expected)

it('reads the released weights', () => {
  expect(tensors['gru.weight_ih_l0'].data).toHaveLength(3 * 64 * 64)
  expect(tensors['encoder.layers.0.weight'].data).toHaveLength(24 * 2 * 3 * 7)
  expect(biasTable(calibration)).toHaveLength(NOTES * DELAYS.length)
})

describe.each([
  ['JavaScript', scalarKernels],
  ['WebAssembly SIMD', simdKernels],
])('JIT-MPE on %s kernels', (name, kernels) => {
  it('answers what the original network answers, row for row', () => {
    const heard = listen(samples, kernels), bias = biasTable(calibration)
    expected.rows.forEach((row, i) => {
      const { presence, onset, silent } = heard.rows[row]
      expect(silent).toBe(expected.silent[i])
      let worst = 0
      expected.presence[i].forEach((logit, k) => { worst = Math.max(worst, Math.abs(presence[k] - logit)) })
      expected.onset[i].forEach((logit, p) => { worst = Math.max(worst, Math.abs(onset[p] - logit)) })
      expect(worst, `row ${row}`).toBeLessThan(2e-3)
      // …and draws the original's conclusions from it, key by key and head by head.
      const active = [...presence.keys()].filter((k) => !silent && presence[k] + bias[k] >= 0)
      expect(active, `row ${row}`).toEqual(expected.active[i])
    })
  })

  it('announces each key when it is struck, the one struck again included, whatever the size of the blocks it is fed', () => {
    const heard = listen(samples, kernels)
    for (const rule of ['sure', 'likely']) {
      const strikes = heard.notes.filter(({ sure }) => sure === (rule === 'sure'))
      // The original's answers, read by a listener written apart from the port's.
      expect(strikes, rule).toEqual(expected.starts[rule].map(([midi, heardAt, knownAt]) => (
        { midi, sure: rule === 'sure', heardAtMs: heardAt * ROW_MS, knownAtMs: knownAt * ROW_MS })))
      // Every key played is in there, and nothing else.
      for (const [midi, start] of expected.notes) {
        const found = strikes.filter((note) => note.midi === midi && Math.abs(note.heardAtMs - start * 1000) <= 3 * ROW_MS)
        expect(found, `${rule}: key ${midi} at ${start} s`).toHaveLength(1)
      }
      expect(strikes, rule).toHaveLength(expected.notes.length)
    }
    expect(listen(samples, kernels, 333).notes).toEqual(heard.notes)
  })

  it('lets a key go once it no longer sounds', () => {
    const released = []
    const listener = createListener({ sampleRate: expected.sampleRate, tensors, calibration, kernels, onRelease: ({ midi }) => released.push(midi) })
    listener.push(samples)
    released.length = 0 // the keys of the silence it opens on
    listener.push(new Float32Array(expected.sampleRate / 2))
    expect(released.toSorted()).toEqual([60, 64, 67, 72])
  })
})
