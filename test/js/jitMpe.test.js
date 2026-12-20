import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseSafetensors, createListener, biasTable, NOTES, DELAYS, HEAD, ROW_MS } from '../../public/dev/jitMpe.js'
import { scalarKernels, simdKernels } from '../../public/dev/jitKernels.js'
import expected from './jit-mpe-logits.json'

// The port is held to the original network's own answers (support/jit-mpe-fixture.py
// wrote them from PyTorch), on a signal both sides build alike: a chord, then a key over it.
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

const file = readFileSync('public/dev/jit-mpe/S-s1.safetensors')
const tensors = parseSafetensors(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))
const calibration = JSON.parse(readFileSync('public/dev/jit-mpe/S-s1.calibration.json', 'utf8'))

function listen(samples, kernels, blockSize = 1024) {
  const rows = [], notes = []
  const listener = createListener({
    sampleRate: expected.sampleRate, tensors, calibration, kernels,
    onNote: (note) => notes.push(note),
    onRow: ({ presence, silent }) => rows.push({ presence: Float32Array.from(presence), silent }),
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
      const { presence, silent } = heard.rows[row]
      expect(silent).toBe(expected.silent[i])
      let worst = 0
      expected.presence[i].forEach((logit, k) => { worst = Math.max(worst, Math.abs(presence[k] - logit)) })
      expect(worst, `row ${row}`).toBeLessThan(2e-3)
      // …and draws the original's conclusions from it, key by key and head by head.
      const active = [...presence.keys()].filter((k) => !silent && presence[k] + bias[k] >= 0)
      expect(active, `row ${row}`).toEqual(expected.active[i])
    })
  })

  it('announces each key once, when it is struck, whatever the size of the blocks it is fed', () => {
    const heard = listen(samples, kernels)
    for (const [midi, start] of expected.notes) {
      const found = heard.notes.filter((note) => note.midi === midi)
      expect(found, `key ${midi}`).toHaveLength(1)
      expect(Math.abs(found[0].heardAtMs - start * 1000), `key ${midi}`).toBeLessThanOrEqual(3 * ROW_MS)
      expect(found[0].knownAtMs - found[0].heardAtMs).toBe(DELAYS[HEAD] * ROW_MS)
    }
    expect(listen(samples, kernels, 333).notes).toEqual(heard.notes)
  })
})
