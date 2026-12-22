// The two loops that are nearly all of JIT-MPE's cost (jitMpe.js), twice:
// in plain JavaScript, and in WebAssembly with four floats to an instruction
// where the browser has it — which is what makes a row of sound affordable.
//
// A network keeps everything it works on in one array, and either of these
// gives it that array and the loops, which take places in it:
//   kernels(size) → { M, axpy, affine }
//   axpy(y, x, n, a)                 M[y + i] += a * M[x + i] for i < n
//   affine(y, w, b, x, rows, cols)   M[y + r] = M[b + r] + M[w + r * cols + i] · M[x + i]; cols a multiple of four

function dot(M, a, b, n) {
  // Four sums abreast: the engine does not vectorise, but it does run them side by side.
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0
  for (let i = 0; i < n; i += 4) {
    s0 += M[a + i] * M[b + i]
    s1 += M[a + i + 1] * M[b + i + 1]
    s2 += M[a + i + 2] * M[b + i + 2]
    s3 += M[a + i + 3] * M[b + i + 3]
  }
  return s0 + s1 + s2 + s3
}

export function scalarKernels(size) {
  // In doubles: the arithmetic is, and a float32 array converts on every read and write.
  const M = new Float64Array(size)
  return {
    M,
    axpy(y, x, n, a) {
      const end = y + n, unrolled = end - 3
      for (; y < unrolled; y += 4, x += 4) {
        M[y] += a * M[x]
        M[y + 1] += a * M[x + 1]
        M[y + 2] += a * M[x + 2]
        M[y + 3] += a * M[x + 3]
      }
      for (; y < end; y++, x++) M[y] += a * M[x]
    },
    affine(y, w, b, x, rows, cols) {
      for (let r = 0; r < rows; r++) M[y + r] = M[b + r] + dot(M, w + r * cols, x, cols)
    },
  }
}

// jitKernels.wat, assembled (its header has the command).
const WASM = 'AGFzbQEAAAABGANgBH9/f30AYAN/f38BfWAGf39/f39/AAMEAwABAgUDAQABBxoDBm1lbW9yeQIABGF4cHkAAAZhZmZpbmUAAgqAAwOKAQICfwF7IAP9EyEGIAAgAkECdGohBCAAIAJBfHFBAnRqIQUCQANAIAAgBU8NASAAIAD9AAQAIAYgAf0ABAD95gH95AH9CwQAIABBEGohACABQRBqIQEMAAsLAkADQCAAIARPDQEgACAAKgIAIAMgASoCAJSSOAIAIABBBGohACABQQRqIQEMAAsLC6QBAgJ/AnsgACACQQJ0aiEDIAAgAkF4cUECdGohBAJAA0AgACAETw0BIAUgAP0ABAAgAf0ABAD95gH95AEhBSAGIAD9AAQQIAH9AAQQ/eYB/eQBIQYgAEEgaiEAIAFBIGohAQwACwsgACADSQRAIAUgAP0ABAAgAf0ABAD95gH95AEhBQsgBSAG/eQBIQUgBf0fACAF/R8BkiAF/R8CIAX9HwOSkgtMAQJ/IAAgBEECdGohBiAFQQJ0IQcCQANAIAAgBk8NASAAIAIqAgAgASADIAUQAZI4AgAgAEEEaiEAIAJBBGohAiABIAdqIQEMAAsLCw=='
const PAGE = 65536

// The same from WebAssembly, each network in a memory of its own; null where
// the browser has no WebAssembly SIMD.
export const simdKernels = (() => {
  if (typeof WebAssembly !== 'object') return null
  const bytes = Uint8Array.from(atob(WASM), (c) => c.charCodeAt(0))
  if (!WebAssembly.validate(bytes)) return null
  const module = new WebAssembly.Module(bytes)
  return (size) => {
    const { memory, axpy, affine } = new WebAssembly.Instance(module).exports
    const missing = Math.ceil((size * 4 - memory.buffer.byteLength) / PAGE)
    if (missing > 0) memory.grow(missing)
    return {
      M: new Float32Array(memory.buffer, 0, size),
      // The module counts in bytes.
      axpy: (y, x, n, a) => axpy(y << 2, x << 2, n, a),
      affine: (y, w, b, x, rows, cols) => affine(y << 2, w << 2, b << 2, x << 2, rows, cols),
    }
  }
})()
