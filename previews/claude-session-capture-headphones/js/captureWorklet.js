// Hands the microphone's raw samples to the page (microphone.js), mixed down
// to mono as an AnalyserNode mixes them for mic mode, a block at a time. A
// page that answers what it hears asks for shorter blocks
// (processorOptions.block): a block is that much sound it has not heard yet.
const BLOCK = 4096

class CaptureProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions } = {}) {
    super()
    this.size = processorOptions?.block ?? BLOCK
    this.block = new Float32Array(this.size)
    this.filled = 0
  }

  process([channels]) {
    const frames = channels[0]?.length ?? 0
    for (let i = 0; i < frames; i++) {
      let sum = 0
      for (const channel of channels) sum += channel[i]
      this.block[this.filled++] = sum / channels.length
      if (this.filled === this.size) {
        this.port.postMessage(this.block, [this.block.buffer])
        this.block = new Float32Array(this.size)
        this.filled = 0
      }
    }
    return true
  }
}

registerProcessor('capture', CaptureProcessor)
