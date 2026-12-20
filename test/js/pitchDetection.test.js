import { describe, it, expect } from 'vitest'
import { detectPitch, readFrame, freqToMidi, computeRms, createNoteTracker } from '../../public/js/pitchDetection.js'

const SAMPLE_RATE = 44100
const BUFFER_SIZE = 4096

function sine(frequency, { amplitude = 0.5, length = BUFFER_SIZE } = {}) {
  const buffer = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    buffer[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / SAMPLE_RATE)
  }
  return buffer
}

// Harmonic-rich tone, closer to a real piano: strong upper partials are the
// classic trap for autocorrelation (octave errors).
function pianoLike(frequency, { length = BUFFER_SIZE } = {}) {
  const partials = [1, 0.6, 0.4, 0.25, 0.15, 0.08]
  const buffer = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    let sample = 0
    partials.forEach((amp, k) => {
      sample += amp * Math.sin((2 * Math.PI * frequency * (k + 1) * i) / SAMPLE_RATE)
    })
    buffer[i] = sample * 0.3
  }
  return buffer
}

// Deterministic pseudo-random noise (LCG) so the test can't flake.
function noise({ amplitude = 0.3, length = BUFFER_SIZE } = {}) {
  const buffer = new Float32Array(length)
  let seed = 42
  for (let i = 0; i < length; i++) {
    seed = (seed * 1103515245 + 12345) % 2147483648
    buffer[i] = amplitude * ((seed / 1073741824) - 1)
  }
  return buffer
}

describe('detectPitch', () => {
  it('detects a pure sine at A4', () => {
    const detected = detectPitch(sine(440), SAMPLE_RATE)
    expect(Math.abs(detected - 440)).toBeLessThan(2)
  })

  it('detects the fundamental of a harmonic-rich tone (no octave error)', () => {
    const detected = detectPitch(pianoLike(220), SAMPLE_RATE)
    expect(Math.abs(detected - 220)).toBeLessThan(2)
  })

  it('detects a low note (A1, 55 Hz)', () => {
    const detected = detectPitch(pianoLike(55), SAMPLE_RATE)
    expect(Math.abs(detected - 55)).toBeLessThan(1)
  })

  it('detects a high note (B6, ~1976 Hz)', () => {
    const detected = detectPitch(sine(1975.5), SAMPLE_RATE)
    expect(Math.abs(detected - 1975.5)).toBeLessThan(10)
  })

  it('resolves adjacent semitones in the low register (A1 vs A#1)', () => {
    const a1 = detectPitch(pianoLike(55), SAMPLE_RATE)
    const aSharp1 = detectPitch(pianoLike(58.27), SAMPLE_RATE)
    expect(freqToMidi(a1)).toBe(33)
    expect(freqToMidi(aSharp1)).toBe(34)
  })

  it('returns null on silence', () => {
    expect(detectPitch(new Float32Array(BUFFER_SIZE), SAMPLE_RATE)).toBeNull()
  })

  it('returns null on noise', () => {
    expect(detectPitch(noise(), SAMPLE_RATE)).toBeNull()
  })

  it('ignores pitches above the piano detection range', () => {
    // ~C8 (4186 Hz) is above maxFreq — must not be reported (and must never
    // trigger the app's C8 navigate-back key).
    expect(detectPitch(sine(4186), SAMPLE_RATE)).toBeNull()
  })
})

describe('freqToMidi', () => {
  it('maps reference frequencies to MIDI numbers', () => {
    expect(freqToMidi(440)).toBe(69) // A4
    expect(freqToMidi(261.63)).toBe(60) // C4
    expect(freqToMidi(27.5)).toBe(21) // A0
  })

  it('rounds to the nearest semitone', () => {
    expect(freqToMidi(445)).toBe(69) // slightly sharp A4
    expect(freqToMidi(430)).toBe(69) // slightly flat A4
  })
})

describe('computeRms', () => {
  it('is 0 for silence and ~amplitude/√2 for a sine', () => {
    expect(computeRms(new Float32Array(BUFFER_SIZE))).toBe(0)
    expect(computeRms(sine(440, { amplitude: 0.5 }))).toBeCloseTo(0.5 / Math.SQRT2, 2)
  })
})

describe('readFrame', () => {
  it('reads a new note while the one before is still in the window', () => {
    const samples = pianoLike(261.63) // C4
    samples.set(pianoLike(311.13, { length: BUFFER_SIZE / 2 }), BUFFER_SIZE / 2) // then D#4
    expect(readFrame(samples, SAMPLE_RATE).midi).toBe(63)
  })

  it('reads the bass, which needs the whole window', () => {
    expect(readFrame(pianoLike(32.7), SAMPLE_RATE).midi).toBe(24) // C1
  })

  it('reads both sides of the split between the two windows', () => {
    expect(readFrame(pianoLike(155.56), SAMPLE_RATE).midi).toBe(51) // D#3
    expect(readFrame(pianoLike(164.81), SAMPLE_RATE).midi).toBe(52) // E3
  })
})

describe('createNoteTracker', () => {
  const QUIET_ROOM = 0.001
  const LOUD = 0.1

  // The tracker judges loudness against the room, so it first hears one.
  function trackerWithLog(options = {}, room = QUIET_ROOM) {
    const events = []
    const tracker = createNoteTracker({
      onNoteOn: (midi) => events.push(['on', midi]),
      onNoteOff: (midi) => events.push(['off', midi]),
      ...options,
    })
    tracker.push({ midi: null, rms: room })
    return { tracker, events }
  }

  it('fires note-on only after minOnFrames consistent frames', () => {
    const { tracker, events } = trackerWithLog({ minOnFrames: 2 })
    tracker.push({ midi: 60, rms: LOUD })
    expect(events).toEqual([])
    tracker.push({ midi: 60, rms: LOUD })
    expect(events).toEqual([['on', 60]])
  })

  it('ignores a single-frame glitch', () => {
    const { tracker, events } = trackerWithLog({ minOnFrames: 2 })
    tracker.push({ midi: 60, rms: LOUD })
    tracker.push({ midi: null, rms: 0 })
    tracker.push({ midi: 72, rms: LOUD })
    tracker.push({ midi: null, rms: 0 })
    expect(events).toEqual([])
  })

  it('releases the note after offFrames of silence', () => {
    const { tracker, events } = trackerWithLog({ minOnFrames: 2, offFrames: 3 })
    tracker.push({ midi: 60, rms: LOUD })
    tracker.push({ midi: 60, rms: LOUD })
    tracker.push({ midi: null, rms: 0 })
    tracker.push({ midi: null, rms: 0 })
    expect(events).toEqual([['on', 60]])
    tracker.push({ midi: null, rms: 0 })
    expect(events).toEqual([['on', 60], ['off', 60]])
  })

  it('switching notes releases the previous one first', () => {
    const { tracker, events } = trackerWithLog({ minOnFrames: 2 })
    tracker.push({ midi: 60, rms: LOUD })
    tracker.push({ midi: 60, rms: LOUD })
    tracker.push({ midi: 62, rms: LOUD })
    tracker.push({ midi: 62, rms: LOUD })
    expect(events).toEqual([['on', 60], ['off', 60], ['on', 62]])
  })

  it('a key struck again while its note still sounds fires a new note', () => {
    const { tracker, events } = trackerWithLog({ minOnFrames: 2, reattackFrames: 3, reattackRatio: 2 })
    for (const rms of [0.2, 0.2, 0.15, 0.1, 0.08, 0.06]) tracker.push({ midi: 60, rms })
    expect(events).toEqual([['on', 60]])
    tracker.push({ midi: 60, rms: 0.2 })
    expect(events).toEqual([['on', 60], ['off', 60], ['on', 60]])
  })

  it('a held note swelling and fading as it decays does not fire again', () => {
    const { tracker, events } = trackerWithLog({ minOnFrames: 2, reattackFrames: 3, reattackRatio: 2 })
    for (const rms of [0.2, 0.2, 0.15, 0.12, 0.1, 0.13, 0.11, 0.08, 0.1, 0.07]) tracker.push({ midi: 60, rms })
    expect(events).toEqual([['on', 60]])
  })

  it('treats frames below minRms as silence even when a pitch is reported', () => {
    const { tracker, events } = trackerWithLog({ minOnFrames: 2, minRms: 0.01 }, 0)
    tracker.push({ midi: 60, rms: 0.001 })
    tracker.push({ midi: 60, rms: 0.001 })
    expect(events).toEqual([])
  })

  // What a fixed threshold got wrong: a far or insensitive microphone brings
  // the whole piano in quietly, and it is still the loudest thing in the room.
  it('hears a quiet note in a quieter room', () => {
    const { tracker, events } = trackerWithLog({ minOnFrames: 2 }, 0.0003)
    tracker.push({ midi: 60, rms: 0.004 })
    tracker.push({ midi: 60, rms: 0.004 })
    expect(events).toEqual([['on', 60]])
  })

  it('hears a note out of digital silence (an input that gates its own noise)', () => {
    const { tracker, events } = trackerWithLog({ minOnFrames: 2 }, 0)
    tracker.push({ midi: 60, rms: 0.004 })
    tracker.push({ midi: 60, rms: 0.004 })
    expect(events).toEqual([['on', 60]])
  })

  it('takes a steady pitched hum for the room, not for a note', () => {
    const { tracker, events } = trackerWithLog({ minOnFrames: 2 }, 0.01)
    for (const rms of [0.01, 0.012, 0.009, 0.011, 0.01, 0.012]) tracker.push({ midi: 43, rms })
    expect(events).toEqual([])
    tracker.push({ midi: 60, rms: 0.05 })
    tracker.push({ midi: 60, rms: 0.05 })
    expect(events).toEqual([['on', 60]])
  })

  // A minute of legato leaves no silence for the floor to come back down on:
  // it used to climb to the notes and swallow them.
  it('still hears the notes after a minute without a rest', () => {
    const { tracker, events } = trackerWithLog()
    const notes = 300
    for (let i = 0; i < notes; i++) {
      for (let frame = 0; frame < 10; frame++) tracker.push({ midi: 60 + (i % 2), rms: 0.01 })
    }
    expect(events.filter(([kind]) => kind === 'on')).toHaveLength(notes)
  })

  it('takes a hum that starts while listening for a note once, then for the room', () => {
    const { tracker, events } = trackerWithLog()
    for (let frame = 0; frame < 1000; frame++) tracker.push({ midi: 43, rms: 0.01 })
    expect(events).toEqual([['on', 43], ['off', 43]])
    for (let frame = 0; frame < 3; frame++) tracker.push({ midi: 60, rms: 0.05 })
    expect(events.at(-1)).toEqual(['on', 60])
  })

  it('holds a long note as it fades', () => {
    const { tracker, events } = trackerWithLog()
    for (let frame = 0; frame < 400; frame++) tracker.push({ midi: 36, rms: 0.1 * 0.995 ** frame })
    expect(events).toEqual([['on', 36]])
  })

  it('flush releases the active note', () => {
    const { tracker, events } = trackerWithLog({ minOnFrames: 2 })
    tracker.push({ midi: 60, rms: LOUD })
    tracker.push({ midi: 60, rms: LOUD })
    tracker.flush()
    expect(events).toEqual([['on', 60], ['off', 60]])
    tracker.flush()
    expect(events).toHaveLength(2)
  })
})
