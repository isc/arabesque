// The two loops that are nearly all of JIT-MPE's cost (jitMpe.js), in
// WebAssembly, four floats to an instruction: some four times what plain
// JavaScript does, and what makes a row of sound affordable on a tablet.
//
// A network keeps everything it works on in one array, and this gives it that
// array and the loops, which take places in it:
//   kernels(size) → { M, axpy, affine }
//   axpy(y, x, n, a)                 M[y + i] += a * M[x + i] for i < n
//   affine(y, w, b, x, rows, cols)   M[y + r] = M[b + r] + M[w + r * cols + i] · M[x + i]; cols a multiple of four

// jitKernels.wat, assembled (its header has the command).
const WASM = 'AGFzbQEAAAABGANgBH9/f30AYAN/f38BfWAGf39/f39/AAMEAwABAgUDAQABBxoDBm1lbW9yeQIABGF4cHkAAAZhZmZpbmUAAgqAAwOKAQICfwF7IAP9EyEGIAAgAkECdGohBCAAIAJBfHFBAnRqIQUCQANAIAAgBU8NASAAIAD9AAQAIAYgAf0ABAD95gH95AH9CwQAIABBEGohACABQRBqIQEMAAsLAkADQCAAIARPDQEgACAAKgIAIAMgASoCAJSSOAIAIABBBGohACABQQRqIQEMAAsLC6QBAgJ/AnsgACACQQJ0aiEDIAAgAkF4cUECdGohBAJAA0AgACAETw0BIAUgAP0ABAAgAf0ABAD95gH95AEhBSAGIAD9AAQQIAH9AAQQ/eYB/eQBIQYgAEEgaiEAIAFBIGohAQwACwsgACADSQRAIAUgAP0ABAAgAf0ABAD95gH95AEhBQsgBSAG/eQBIQUgBf0fACAF/R8BkiAF/R8CIAX9HwOSkgtMAQJ/IAAgBEECdGohBiAFQQJ0IQcCQANAIAAgBk8NASAAIAIqAgAgASADIAUQAZI4AgAgAEEEaiEAIAJBBGohAiABIAdqIQEMAAsLCw=='
const PAGE = 65536

// Each network in a memory of its own; null where the browser has no
// WebAssembly SIMD, and mic mode is not offered (micInput.js).
export const kernels = (() => {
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
