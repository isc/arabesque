// What mic mode hears with: which of the 88 keys are sounding, 50 times a
// second, from the microphone's samples as they arrive, and from that the
// keys struck. JIT-MPE in plain JavaScript.
//
// The network is Yoshiyuki Kobayashi's (github.com/Frieve-A/jit-mpe at
// 08bbd5a, MIT; "JIT-MPE: Just-in-Time Multi-Pitch Estimation under Output
// Deadlines", arXiv 2610.33113): system S, 86k parameters, causal. This file
// is a port of its inference (frontend.py, models.py, weights.py) with no
// dependency, to run in the web view of an iPad; test/js/jitMpe.test.js holds
// it to the original's numbers. The weights started from the released ones and
// were trained further, for a piano heard by a tablet across a room
// (public/models/jit-mpe/README.md). Of its onset heads one is kept: it says
// when a key is struck, which a key sounding does not.
//
// A row is 20 ms of sound. For each row the network gives every key five
// answers, each about a row a little further back (0, 20, 40, 80, 160 ms): the
// later answers have heard what followed and are surer. A key is sounding
// when its answer, plus the bias the authors calibrated for its register, is
// not negative.

import { kernels } from './jitKernels.js?v=242794118d92'

// The files of public/models/jit-mpe/ it reads: `${NETWORK}.safetensors`, the
// weights, and `${NETWORK}.calibration.json`.
export const NETWORK = 'piano-1'

export const NOTES = 88
const LOWEST_MIDI = 21
export const ROW_MS = 20
export const DELAYS = [0, 1, 2, 4, 8] // rows back each presence head looks
const HEADS = DELAYS.length
// The onset heads look 1, 2 and 4 rows back; the one kept looks as far as HEAD.
const ONSET_HEADS = 3, ONSET_HEAD = 2, ONSET_DELAY = 4

const BANDS = 300 // three to a semitone, from MIDI 20⅔
const GAIN = 1e4
const SILENCE = 2.511886431509582e-10 // variance of the short window at -96 dBFS
// The two windows system S reads, in ms: a slow rise and a short fall, so the
// newest sound weighs in at once. [length, fall]
const WINDOWS = [[4096 / 48, 10], [16384 / 48, 20]]

const midiHz = (m) => 440 * 2 ** ((m - 69) / 12)

// --- weights -----------------------------------------------------------

// A .safetensors file: eight bytes of header length, a JSON header naming
// each tensor's shape and byte range, then the float32 data.
export function parseSafetensors(buffer) {
  const view = new DataView(buffer)
  const headerLength = Number(view.getBigUint64(0, true))
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, headerLength)))
  const tensors = {}
  for (const [name, { dtype, shape, data_offsets: [from, to] }] of Object.entries(header)) {
    if (name === '__metadata__') continue
    if (dtype !== 'F32') throw new Error(`${name}: ${dtype} tensors are not read`)
    // Copied out: the data is not aligned to four bytes in the file.
    tensors[name] = { shape, data: new Float32Array(buffer.slice(8 + headerLength + from, 8 + headerLength + to)) }
  }
  return tensors
}

// The decision bias of each key under each head: [88 * 5].
export function biasTable(calibration) {
  const bias = new Float32Array(NOTES * HEADS)
  for (let p = 0; p < NOTES; p++) bias.set(calibration.global, p * HEADS)
  for (const [range, values] of Object.entries(calibration.registers)) {
    const [from, to] = range.split('-').map(Number)
    for (let midi = from; midi <= to; midi++) bias.set(values, (midi - LOWEST_MIDI) * HEADS)
  }
  return bias
}

// --- front end ---------------------------------------------------------

function makeFft(size) {
  const bits = Math.log2(size)
  const reversed = new Uint32Array(size)
  for (let i = 0; i < size; i++) {
    let r = 0
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b)
    reversed[i] = r
  }
  const cos = new Float64Array(size / 2)
  const sin = new Float64Array(size / 2)
  for (let i = 0; i < size / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / size)
    sin[i] = Math.sin((2 * Math.PI * i) / size)
  }
  // In place, on re/im already in bit-reversed order.
  return { reversed, transform(re, im) {
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half)
      for (let start = 0; start < size; start += 2 * half) {
        for (let k = 0; k < half; k++) {
          const wr = cos[k * step], wi = -sin[k * step]
          const a = start + k, b = a + half
          const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr
          re[b] = re[a] - xr; im[b] = im[a] - xi
          re[a] += xr; im[a] += xi
        }
      }
    }
  } }
}

function makeWindow([ms, fallMs], rate) {
  const length = Math.round((ms * rate) / 1000)
  const fall = Math.round((fallMs * rate) / 1000)
  const rise = length - fall
  const shape = new Float64Array(length)
  let sum = 0
  for (let i = 0; i < length; i++) {
    shape[i] = i < rise
      ? 0.5 * (1 - Math.cos((Math.PI * (i + 0.5)) / rise))
      : 0.5 * (1 + Math.cos((Math.PI * (i - rise + 0.5)) / fall))
    sum += shape[i]
  }
  for (let i = 0; i < length; i++) shape[i] /= sum

  const size = 2 ** Math.ceil(Math.log2(length))
  const binHz = rate / size
  // Each band as the FFT bins it reads and their weights: a triangle a third
  // of a semitone either side where that is wider than a bin, the two
  // nearest bins otherwise.
  const bands = []
  for (let k = 0; k < BANDS; k++) {
    const centre = LOWEST_MIDI + (k - 1) / 3
    const low = midiHz(centre - 1 / 3), mid = midiHz(centre), high = midiHz(centre + 1 / 3)
    const first = Math.ceil(low / binHz), weights = []
    for (let bin = first; bin * binHz < high && bin <= size / 2; bin++) {
      const hz = bin * binHz
      weights.push(Math.max(0, Math.min((hz - low) / (mid - low), (high - hz) / (high - mid))))
    }
    const total = weights.reduce((a, b) => a + b, 0)
    if ((high - low) / 2 > binHz && total > 0) {
      bands.push({ first, weights: Float64Array.from(weights, (w) => w / total) })
    } else {
      const at = mid / binHz, bin = Math.floor(at)
      bands.push({ first: bin, weights: Float64Array.of(1 - (at - bin), at - bin) })
    }
  }
  const lastBin = Math.max(...bands.map((b) => b.first + b.weights.length - 1))
  // The samples are real, so a transform half the size does (features() says how).
  const half = size / 2, cos = new Float64Array(lastBin + 1), sin = new Float64Array(lastBin + 1)
  for (let bin = 0; bin <= lastBin; bin++) {
    cos[bin] = Math.cos((2 * Math.PI * bin) / size)
    sin[bin] = Math.sin((2 * Math.PI * bin) / size)
  }
  return { length, shape, bands, lastBin, half, cos, sin, fft: makeFft(half), re: new Float64Array(half), im: new Float64Array(half), magnitude: new Float64Array(lastBin + 1) }
}

// The features of one row: two windows ending on the newest sample of
// `history`, each as 300 log-frequency bands, compressed.
function createFrontend(sampleRate) {
  const windows = WINDOWS.map((w) => makeWindow(w, sampleRate))
  const historyLength = Math.max(...windows.map((w) => w.length))
  return {
    hop: Math.round((sampleRate * ROW_MS) / 1000),
    historyLength,
    features(history, out) {
      windows.forEach((w, i) => {
        const { re, im, shape, length, half, cos, sin, magnitude } = w
        const from = history.length - length
        const { reversed } = w.fft
        // Windowed and zero-padded, the even samples as the real part and the
        // odd ones as the imaginary part, written straight to bit-reversed places…
        for (let m = 0; m < half; m++) {
          const n = 2 * m, at = reversed[m]
          re[at] = n < length ? history[from + n] * shape[n] : 0
          im[at] = n + 1 < length ? history[from + n + 1] * shape[n + 1] : 0
        }
        w.fft.transform(re, im)
        // …and the two spectra taken apart again, for the bins the bands read.
        for (let bin = 0; bin <= w.lastBin; bin++) {
          const mirror = (half - bin) & (half - 1)
          const evenRe = (re[bin] + re[mirror]) / 2, evenIm = (im[bin] - im[mirror]) / 2
          const oddRe = (im[bin] + im[mirror]) / 2, oddIm = (re[mirror] - re[bin]) / 2
          const real = evenRe + cos[bin] * oddRe + sin[bin] * oddIm
          const imaginary = evenIm + cos[bin] * oddIm - sin[bin] * oddRe
          magnitude[bin] = Math.sqrt(real * real + imaginary * imaginary)
        }
        for (let k = 0; k < BANDS; k++) {
          const { first, weights } = w.bands[k]
          let sum = 0
          for (let j = 0; j < weights.length; j++) sum += weights[j] * magnitude[first + j]
          out[i * BANDS + k] = Math.log1p(GAIN * sum)
        }
      })
      return out
    },
    // No sound at all in the short window: the network's answer is not read.
    isSilent(history) {
      const length = windows[0].length, from = history.length - length
      let sum = 0, squares = 0
      for (let n = from; n < history.length; n++) { sum += history[n]; squares += history[n] * history[n] }
      return squares / length - (sum / length) ** 2 < SILENCE
    },
  }
}

// --- network -----------------------------------------------------------

const CHANNELS = 24
const WIDTH = 64 // features per key, and the GRU's state
const RANK = 16
const DILATIONS = [1, 2, 4, 8, 16, 32, 64] // of the seven convolutions after the first
const HARMONICS = [0.5, 1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]
// Key p reads band 3p + 1 + round(36 log2 h) for harmonic h.
const HARMONIC_BANDS = HARMONICS.map((h) => 1 + Math.floor(36 * Math.log2(h) + 0.5))
const READ = HARMONICS.length * CHANNELS // what a key gathers from the stem
const INTERVALS = [0, 1, -1, 2, -2, 5, -5, 7, -7, 12, -12, 19, -19, 24, -24]
const AROUND = INTERVALS.length * WIDTH // what a key reads of the keys around it
const ROW = CHANNELS * BANDS

const sigmoid = (x) => 1 / (1 + Math.exp(-x))

// weights[a][b][c] laid out as [c][a][b] (an array of `inner` values per c).
function innermostFirst(weights, inner) {
  const outer = weights.length / inner, turned = new Float32Array(weights.length)
  weights.forEach((w, i) => { turned[(i % inner) * outer + Math.floor(i / inner)] = w })
  return turned
}

// One row at a time: step(features) gives the presence logits [88 * 5] of the
// original's forward() over the same rows, and the logits [88] of one of its
// onset heads. Everything the two costly loops
// touch lives in one array the kernels hand out (jitKernels.js), named here
// by its place in it.
function createModel(tensors) {
  const t = (name) => tensors[name].data
  let size = 0
  const fills = []
  const place = (count, values) => {
    if (values) fills.push([size, values])
    size += count
    return size - count
  }

  const mean = t('encoder.affine.mean'), std = t('encoder.affine.std')
  // Each convolution reads its input over three rows: this one and the two before.
  const pastRows = (channels) => [0, 1, 2].map(() => place(channels * BANDS))
  const first = { weight: t('encoder.layers.0.weight'), bias: t('encoder.layers.0.bias'), rows: pastRows(WINDOWS.length) }
  const separable = DILATIONS.map((dilation, i) => {
    const layer = `encoder.layers.${i + 1}`
    return { dilation, depth: t(`${layer}.dw.weight`), depthBias: t(`${layer}.dw.bias`), point: t(`${layer}.pw.weight`), pointBias: t(`${layer}.pw.bias`), rows: pastRows(CHANNELS) }
  })
  const h = place(ROW), y = place(ROW), depth = place(ROW)

  // A key's features are one product with everything it gathers, [feature][harmonic][channel]…
  const gather = place(WIDTH * READ, innermostFirst(t('encoder.gather_weight'), WIDTH)), read = place(READ)
  const gatherBias = place(NOTES * WIDTH, Float32Array.from(t('encoder.note_bias'), (b, i) => b + t('encoder.gather_bias')[i % WIDTH]))
  const keys = place(NOTES * WIDTH)
  // …then one with the keys a fixed interval away, [rank][interval][feature].
  const interval = place(RANK * AROUND, innermostFirst(t('encoder.interval_weight'), RANK)), around = place(AROUND)
  const intervalBias = place(RANK, t('encoder.interval_bias')), rank = place(RANK)
  const out = place(WIDTH * RANK, t('encoder.interval_out.weight')), outBias = place(WIDTH, t('encoder.interval_out.bias'))
  const normWeight = t('encoder.norm.weight'), normBias = t('encoder.norm.bias')
  const mixed = place(NOTES * WIDTH)

  const inputWeight = place(3 * WIDTH * WIDTH, t('gru.weight_ih_l0')), inputBias = place(3 * WIDTH, t('gru.bias_ih_l0'))
  const stateWeight = place(3 * WIDTH * WIDTH, t('gru.weight_hh_l0')), stateBias = place(3 * WIDTH, t('gru.bias_hh_l0'))
  const state = place(NOTES * WIDTH), fromInput = place(3 * WIDTH), fromState = place(3 * WIDTH)
  const presenceWeight = place(HEADS * WIDTH, t('presence.weight'))
  const presenceBias = place(NOTES * HEADS, Float32Array.from(t('presence_bias'), (b, i) => b + t('presence.bias')[i % HEADS]))
  const presence = place(NOTES * HEADS)
  // One onset head of the three: a weight vector and a bias per key.
  const kept = (name) => t(name).filter((_, i) => i % ONSET_HEADS === ONSET_HEAD)
  const onsetWeight = place(NOTES * WIDTH, kept('onset_weight')), onsetBias = place(NOTES, kept('onset_bias'))
  const onset = place(NOTES)

  const { M, axpy, affine } = kernels(size)
  for (const [at, values] of fills) M.set(values, at)
  fills.length = 0
  const answers = { presence: M.subarray(presence, presence + NOTES * HEADS), onset: M.subarray(onset, onset + NOTES) }
  let row = 0

  // y[f] += a * x[f + shift] wherever both exist, over a row of bands.
  function addShifted(yAt, xAt, shift, a) {
    const from = shift < 0 ? -shift : 0, to = shift > 0 ? BANDS - shift : BANDS
    if (to > from) axpy(yAt + from, xAt + from + shift, to - from, a)
  }

  // rows[row % 3] is this row, the other two the rows before: oldest first.
  const taps = (rows) => [rows[(row + 1) % 3], rows[(row + 2) % 3], rows[row % 3]]

  // The two windows into 24 channels, 3 rows by 7 bands.
  function convolveFirst() {
    const from = taps(first.rows)
    for (let co = 0; co < CHANNELS; co++) {
      M.fill(first.bias[co], y + co * BANDS, y + (co + 1) * BANDS)
      for (let ci = 0; ci < WINDOWS.length; ci++) for (let kt = 0; kt < 3; kt++) for (let kf = 0; kf < 7; kf++)
        addShifted(y + co * BANDS, from[kt] + ci * BANDS, kf - 3, first.weight[((co * WINDOWS.length + ci) * 3 + kt) * 7 + kf])
    }
    for (let i = 0; i < ROW; i++) M[h + i] = M[y + i] > 0 ? M[y + i] : 0
  }

  // Each channel over its own 3 rows by 7 bands, `dilation` bands apart, then
  // the channels mixed, added to what came in.
  function convolveSeparable(layer) {
    const from = taps(layer.rows)
    M.copyWithin(from[2], h, h + ROW)
    for (let c = 0; c < CHANNELS; c++) {
      M.fill(layer.depthBias[c], depth + c * BANDS, depth + (c + 1) * BANDS)
      for (let kt = 0; kt < 3; kt++) for (let kf = 0; kf < 7; kf++)
        addShifted(depth + c * BANDS, from[kt] + c * BANDS, (kf - 3) * layer.dilation, layer.depth[(c * 3 + kt) * 7 + kf])
    }
    for (let co = 0; co < CHANNELS; co++) {
      M.fill(layer.pointBias[co], y + co * BANDS, y + (co + 1) * BANDS)
      for (let ci = 0; ci < CHANNELS; ci++) axpy(y + co * BANDS, depth + ci * BANDS, BANDS, layer.point[co * CHANNELS + ci])
    }
    for (let i = 0; i < ROW; i++) if (M[y + i] > 0) M[h + i] += M[y + i]
  }

  return { step(features) {
    // The stem: the two windows, standardised, through eight convolutions.
    const input = first.rows[row % 3]
    for (let i = 0; i < WINDOWS.length * BANDS; i++) M[input + i] = (features[i] - mean[i]) / std[i]
    convolveFirst()
    separable.forEach(convolveSeparable)

    // Each key gathers the bands of its harmonics…
    for (let p = 0; p < NOTES; p++) {
      for (let k = 0; k < HARMONICS.length; k++) {
        const band = 3 * p + HARMONIC_BANDS[k], inRange = band >= 0 && band < BANDS
        for (let c = 0; c < CHANNELS; c++) M[read + k * CHANNELS + c] = inRange ? M[h + c * BANDS + band] : 0
      }
      const at = keys + p * WIDTH
      affine(at, gather, gatherBias + p * WIDTH, read, WIDTH, READ)
      for (let d = 0; d < WIDTH; d++) if (M[at + d] < 0) M[at + d] = 0
    }
    // …then looks at the keys a fixed interval away (its octaves, fifths, neighbours).
    for (let p = 0; p < NOTES; p++) {
      INTERVALS.forEach((offset, o) => {
        const q = p + offset, to = around + o * WIDTH
        if (q >= 0 && q < NOTES) M.copyWithin(to, keys + q * WIDTH, keys + (q + 1) * WIDTH)
        else M.fill(0, to, to + WIDTH)
      })
      affine(rank, interval, intervalBias, around, RANK, AROUND)
      for (let r = 0; r < RANK; r++) if (M[rank + r] < 0) M[rank + r] = 0
      const at = mixed + p * WIDTH
      affine(at, out, outBias, rank, WIDTH, RANK)
      let total = 0
      for (let d = 0; d < WIDTH; d++) {
        M[at + d] += M[keys + p * WIDTH + d]
        total += M[at + d]
      }
      const centre = total / WIDTH
      let spread = 0
      for (let d = 0; d < WIDTH; d++) spread += (M[at + d] - centre) ** 2
      const scale = 1 / Math.sqrt(spread / WIDTH + 1e-5)
      for (let d = 0; d < WIDTH; d++) M[at + d] = (M[at + d] - centre) * scale * normWeight[d] + normBias[d]
    }

    // A GRU per key, the same weights for all, carries what came before.
    for (let p = 0; p < NOTES; p++) {
      const at = state + p * WIDTH
      affine(fromInput, inputWeight, inputBias, mixed + p * WIDTH, 3 * WIDTH, WIDTH)
      affine(fromState, stateWeight, stateBias, at, 3 * WIDTH, WIDTH)
      for (let d = 0; d < WIDTH; d++) {
        const reset = sigmoid(M[fromInput + d] + M[fromState + d])
        const keep = sigmoid(M[fromInput + WIDTH + d] + M[fromState + WIDTH + d])
        const fresh = Math.tanh(M[fromInput + 2 * WIDTH + d] + reset * M[fromState + 2 * WIDTH + d])
        M[at + d] = (1 - keep) * fresh + keep * M[at + d]
      }
      affine(presence + p * HEADS, presenceWeight, presenceBias + p * HEADS, at, HEADS, WIDTH)
      affine(onset + p, onsetWeight + p * WIDTH, onsetBias + p, at, 1, WIDTH)
    }
    row++
    return answers
  } }
}

// --- listening ---------------------------------------------------------

// The head the listener goes by. Head 3 answers about a row 80 ms back: the
// price of answers sure enough.
const HEAD = 3

// A key is announced where it starts to sound after `gap` rows of not, if
// the onset head reached `attack` in the ATTACK_ROWS rows up to there: a note
// dying away sinks under the threshold and comes back above it time and
// again, and nobody struck it. It is announced again where the onset head
// peaks at `again` or more, `rise` above the least it was since the key last
// started: struck again under the pedal, a key never stopped sounding. Such a
// peak shows one row late, the next being lower. `ease` is how much less, or
// more, than the network's own threshold counts as sounding.
//
// Twice over, for the two questions there are: `sure`, that a key was struck
// with nothing else to go by, and `likely`, that the key asked for was. What
// a score is waiting for needs little proof, and what it is not needs a lot
// before it is held against the player.
const RULES = {
  sure: { ease: -2, gap: 4, attack: 1, again: 2, rise: 3 },
  likely: { ease: 1, gap: 2, attack: -3.5, again: -1.5, rise: 1 },
}
const ATTACK_ROWS = 6
// One key is not struck twice within this many rows, whichever way it was heard.
const APART = 5
// Rows of not sounding after which a key is let go: a chord is held until its
// last note is heard, through the dips of the others.
const LET_GO = 10

// One key by one rule: given each row's answers, the row in which the key was
// struck when this row tells so, null otherwise.
function createKeyTracker({ ease, gap, attack, again, rise }) {
  let quiet = gap, wasOn = false, started = -Infinity
  let before = -Infinity, twoBefore = -Infinity // the onset head's answers of the two rows before
  let lowest = Infinity // the least it answered since the key last started
  return {
    get quiet() { return quiet },
    row(rows, presence, onset, recentOnset) {
      const on = presence + ease >= 0
      let struck = null
      // An answer is about a row further back: that row's end is when the key was heard.
      if (on && quiet >= gap && recentOnset >= attack) struck = rows - DELAYS[HEAD]
      else if ((on || wasOn) && before >= again && before >= twoBefore && before > onset && before - lowest >= rise) struck = rows - 1 - ONSET_DELAY
      if (struck !== null && struck - started > APART) {
        started = struck
        lowest = Infinity
      } else struck = null
      lowest = Math.min(lowest, onset)
      twoBefore = before
      before = onset
      quiet = on ? 0 : quiet + 1
      wasOn = on
      return struck
    },
  }
}

// Feed it the microphone's samples as they come, in blocks of any size: push
// answers how many rows of sound a block completed.
//
// onNote gets each key struck, { midi, sure, heardAtMs, knownAtMs }: once as
// likely, and once as sure if it comes to that, on the same row or a later
// one; the caller tells the two are one strike by their heardAtMs, no more
// than SAME_STRIKE_MS apart. onRelease gets each key that no longer sounds,
// and onRow every row's answers.
export const SAME_STRIKE_MS = APART * ROW_MS
// The longest between a key struck and its being known of: a key struck again.
export const KNOWN_LATE_BY_MS = (1 + ONSET_DELAY) * ROW_MS
// Rows of digital silence after which there is nothing left to hear, nor a key
// to let go: the page's own playing, a microphone muted.
const SETTLED = 50

export function createListener({ sampleRate, tensors, calibration, onNote, onRelease, onRow }) {
  const frontend = createFrontend(sampleRate), model = createModel(tensors), bias = biasTable(calibration)
  const history = new Float32Array(frontend.historyLength), features = new Float32Array(WINDOWS.length * BANDS)
  const keys = Array.from({ length: NOTES }, () => ({ likely: createKeyTracker(RULES.likely), sure: createKeyTracker(RULES.sure) }))
  const recent = Array.from({ length: ATTACK_ROWS }, () => new Float32Array(NOTES).fill(-Infinity)) // the onset head's last rows
  let pending = 0, rows = 0, silentRows = 0

  function row() {
    const silent = frontend.isSilent(history)
    silentRows = silent ? silentRows + 1 : 0
    if (silentRows > SETTLED) return rows++
    const { presence, onset } = model.step(frontend.features(history, features))
    recent[rows % ATTACK_ROWS].set(onset)
    rows++
    keys.forEach(({ likely, sure }, p) => {
      const midi = LOWEST_MIDI + p, at = p * HEADS + HEAD
      const sounding = silent ? -Infinity : presence[at] + bias[at]
      const attack = recent.reduce((most, each) => Math.max(most, each[p]), -Infinity)
      const announce = (struck, isSure) => struck !== null && onNote?.({ midi, sure: isSure, heardAtMs: struck * ROW_MS, knownAtMs: rows * ROW_MS })
      announce(sure.row(rows, sounding, onset[p], attack), true)
      announce(likely.row(rows, sounding, onset[p], attack), false)
      if (likely.quiet === LET_GO) onRelease?.({ midi })
    })
    onRow?.({ silent, presence, onset })
  }

  return {
    push(samples) {
      const before = rows
      let at = 0
      while (at < samples.length) {
        const take = Math.min(frontend.hop - pending, samples.length - at)
        history.copyWithin(0, take)
        history.set(samples.subarray(at, at + take), history.length - take)
        pending += take
        at += take
        if (pending === frontend.hop) { pending = 0; row() }
      }
      return rows - before
    },
  }
}

// What a row of sound costs this device, in ms, on a listener of its own and
// with the engine warmed up. Timed as a whole: Safari's clock only counts
// whole milliseconds.
export function rowCost(options) {
  const listener = createListener(options)
  const hiss = Float32Array.from({ length: Math.round((options.sampleRate * ROW_MS) / 1000) }, (_, n) => 0.01 * Math.sin(n * 12.9898))
  const run = (count) => { for (let i = 0; i < count; i++) listener.push(hiss) }
  run(20)
  const started = performance.now()
  run(20)
  return (performance.now() - started) / 20
}
