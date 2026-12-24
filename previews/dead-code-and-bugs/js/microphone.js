// The microphone's raw signal, for whatever records it or reads it sample by
// sample: the developers' pages (dev/devPage.js) and the recording of a
// session (sessionCapture.js). Mic mode itself (micInput.js) reads it through
// an AnalyserNode, under the same constraints.

// Voice-call processing (echo cancellation & co) eats piano partials — ask
// for the raw signal.
export const MIC_CONSTRAINTS = {
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
}

// The microphone as mic mode hears it, its samples arriving on
// recorder.port in mono blocks of `block` samples (captureWorklet.js).
export async function openMicrophone({ block } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS)
  const context = new AudioContext()
  await context.audioWorklet.addModule(new URL('./captureWorklet.js?v=b27d2e12bb85', import.meta.url))
  const recorder = new AudioWorkletNode(context, 'capture', { processorOptions: { block } })
  // A node nothing pulls from is never run: route it to a silent output.
  const mute = context.createGain()
  mute.gain.value = 0
  context.createMediaStreamSource(stream).connect(recorder).connect(mute).connect(context.destination)
  context.resume()
  const track = stream.getAudioTracks()[0]
  return {
    stream, context, recorder, track,
    // What a recording says of the device it was made on (captureWav.js).
    about: {
      sampleRate: context.sampleRate,
      userAgent: navigator.userAgent,
      settings: { ...track.getSettings(), label: track.label, baseLatency: context.baseLatency },
    },
    close() {
      stream.getTracks().forEach((each) => each.stop())
      return context.close()
    },
  }
}
