// Mic mode's ear, on a thread of its own (micInput.js starts it): a row of
// sound costs an iPad 5 to 7 ms of every 20, which the page has better uses
// for while a score is played on it.
//
// It is given the sound's sample rate once, then blocks of samples; it says
// when it is ready, then sends back the keys as the listener hears them
// (jitMpe.js) — and what each block cost, for the takes that measure it.

import { NETWORK, parseSafetensors, createListener } from './jitMpe.js'

const MODEL = new URL('../models/jit-mpe/', import.meta.url)
const fetched = async (name) => {
  const response = await fetch(new URL(name, MODEL))
  if (!response.ok) throw new Error(`${name}: ${response.status}`)
  return response
}

let listener = null

async function load(sampleRate) {
  const [weights, calibration] = await Promise.all([
    fetched(`${NETWORK}.safetensors`).then((response) => response.arrayBuffer()),
    fetched(`${NETWORK}.calibration.json`).then((response) => response.json()),
  ])
  listener = createListener({
    sampleRate,
    tensors: parseSafetensors(weights),
    calibration,
    onNote: (strike) => postMessage({ strike }),
    onRelease: (release) => postMessage({ release }),
  })
}

onmessage = ({ data }) => {
  if (!(data instanceof Float32Array)) {
    load(data.sampleRate).then(
      () => postMessage({ ready: true }),
      (error) => postMessage({ failed: error.message }),
    )
    return
  }
  const started = performance.now()
  const rows = listener.push(data)
  postMessage({ cost: performance.now() - started, rows })
}
