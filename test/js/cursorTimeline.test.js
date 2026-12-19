import { describe, it, expect } from 'vitest'
import { barTimeline, buildCursorTimeline, msInBar } from '../../public/js/playbackTiming.js'

// The OSMD cursor stops once per vertical staff-entry container. buildCursorTimeline
// must emit one step per container (each measure's `cursorStops`), including
// containers that hold only rests -- otherwise the cursor falls a position behind
// after a rest-only stop and stays behind for the rest of the piece.
describe('buildCursorTimeline', () => {
  // At ♩ = 120 a whole note lasts 2 seconds.
  it('emits one step per container, including rest-only positions', () => {
    const allNotes = [
      { duration: 1, cursorStops: [0, 0.5] }, // measure 0: two stops
      { duration: 1, cursorStops: [0, 0.25, 0.5] }, // measure 1: middle stop is a rest-only container
    ]

    const steps = buildCursorTimeline(allNotes, barTimeline(allNotes, 120))

    expect(steps).toEqual([0, 1000, 2000, 2500, 3000])
  })

  it('applies the start offset to every step', () => {
    const allNotes = [{ duration: 1, cursorStops: [0, 0.5] }]
    expect(buildCursorTimeline(allNotes, barTimeline(allNotes, 120), 500)).toEqual([500, 1500])
  })

  it('treats a measure with no cursorStops as contributing no steps', () => {
    const allNotes = [{ duration: 1 }, { duration: 1, cursorStops: [0] }]
    expect(buildCursorTimeline(allNotes, barTimeline(allNotes, 120))).toEqual([2000])
  })

  it('walks a bar the catalog slows at its own tempo', () => {
    const allNotes = [
      { duration: 1, cursorStops: [0, 0.5] },
      { duration: 1, cursorStops: [0, 0.5], tempoRatio: 0.25 },
      { duration: 1, cursorStops: [0] },
    ]
    expect(buildCursorTimeline(allNotes, barTimeline(allNotes, 120))).toEqual([0, 1000, 2000, 6000, 10000])
  })
})

describe('barTimeline', () => {
  it('starts each bar where the one before it ends, each at its own tempo', () => {
    const bars = [{ duration: 1 }, { duration: 1, tempoRatio: 0.25 }, { duration: 3 / 4 }]
    expect(barTimeline(bars, 120)).toEqual([
      { startMs: 0, durationMs: 2000, bpm: 120 },
      { startMs: 2000, durationMs: 8000, bpm: 30 },
      { startMs: 10000, durationMs: 1500, bpm: 120 },
    ])
  })

  it('times a position in a bar at that bar’s tempo, past its end too', () => {
    const [, slow] = barTimeline([{ duration: 1 }, { duration: 1, tempoRatio: 0.25 }], 120)
    expect(msInBar(slow, 1 / 64)).toBe(2125)
    expect(msInBar(slow, 1.5)).toBe(14000)
  })
})
