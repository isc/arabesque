// The microphone's raw signal, for whatever records it or reads it sample by
// sample: the capture page (dev/micCapture.js) and the recording of a
// session (sessionCapture.js), and mic mode itself (micInput.js).

// Voice-call processing (echo cancellation & co) eats piano partials — ask
// for the raw signal.
const MIC_CONSTRAINTS = {
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
}

// The microphone, its samples arriving on recorder.port in mono blocks of
// `block` samples (captureWorklet.js). `without` are pitches taken out of
// them, the page's own sounds coming back: wide notches (Q 2), a narrow one
// (Q 10) letting the 2 ms attack of a click through.
export async function openMicrophone({ block, without = [] } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS)
  const context = new AudioContext()
  const close = () => {
    stream.getTracks().forEach((each) => each.stop())
    return context.close()
  }
  try {
    await context.audioWorklet.addModule(new URL('./captureWorklet.js?v=242794118d92', import.meta.url))
  } catch (error) {
    // Nobody would be left holding the microphone to close it.
    close()
    throw error
  }
  const recorder = new AudioWorkletNode(context, 'capture', { processorOptions: { block } })
  // A node nothing pulls from is never run: route it to a silent output.
  const mute = context.createGain()
  mute.gain.value = 0
  const notches = without.map((frequency) => new BiquadFilterNode(context, { type: 'notch', frequency, Q: 2 }))
  const chain = [context.createMediaStreamSource(stream), ...notches, recorder, mute, context.destination]
  chain.reduce((from, to) => from.connect(to))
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
    close,
  }
}
