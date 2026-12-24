// The chords network (jitMpe.js) as a developer's page runs it: its weights
// fetched once, the ways this browser has of doing its arithmetic, and what a
// row of sound costs the device, at full speed and as the microphone feeds it.

import { parseSafetensors, createListener } from './jitMpe.js'
import { scalarKernels, simdKernels } from './jitKernels.js'

// The fastest this browser has comes first.
export const ENGINES = [
  ...(simdKernels ? [{ id: 'simd', name: 'WebAssembly SIMD', kernels: simdKernels }] : []),
  { id: 'js', name: 'JavaScript', kernels: scalarKernels },
]

let network = null // the weights, fetched once

export async function loadNetwork() {
  if (network) return network
  const [weights, calibration] = await Promise.all([
    fetch('jit-mpe/S-s1.safetensors').then((r) => r.arrayBuffer()),
    fetch('jit-mpe/S-s1.calibration.json').then((r) => r.json()),
  ])
  return (network = { tensors: parseSafetensors(weights), calibration })
}

// What a row costs with the processor at full speed, on a network of its own.
// Fed by the microphone it rests between rows, and a processor that rests
// slows down: the live figure reads several times this one on a machine with
// room to spare, so this is the one that says how much room there is.
export function fullSpeedCost(options) {
  const listener = createListener(options)
  const hiss = Float32Array.from({ length: listener.hop }, (_, n) => 0.01 * Math.sin(n * 12.9898))
  const run = (rows) => { for (let i = 0; i < rows; i++) listener.push(hiss) }
  run(20) // the engine's own warming up
  // Timed as a whole: Safari's clock only counts whole milliseconds.
  const started = performance.now()
  run(60)
  return (performance.now() - started) / 60
}

// A listener that times itself: given a block of the microphone's samples, it
// answers what hearing it cost and how many rows of sound that completed.
export function timedListener(options) {
  let rows = 0
  const listener = createListener({
    ...options,
    onRow: (row) => {
      rows++
      options.onRow?.(row)
    },
  })
  return (block) => {
    const before = rows
    const started = performance.now()
    listener.push(block)
    return { cost: performance.now() - started, rows: rows - before }
  }
}
