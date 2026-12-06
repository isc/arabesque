import { describe, it, expect } from 'vitest'
import { STEPS, nextStep, coldRunToday, coachSummary } from '../../public/js/coach.js'

const NOW = new Date('2026-12-06T18:00:00')
// A run as getAllPlaythroughs hands it over.
const run = (startedAt, extra = {}) => ({ startedAt, durationMs: 300_000, hands: 'both', strict: null, wrongNotes: 20, holes: 10, ...extra })

describe('the coach’s steps', () => {
  it('goes cold run, drills, control, then nothing', () => {
    expect(STEPS).toEqual(['cold', 'drills', 'control'])
    expect(nextStep('cold')).toBe('drills')
    expect(nextStep('drills')).toBe('control')
    expect(nextStep('control')).toBe(null)
  })
})

describe('coldRunToday', () => {
  // Most recent first: the cold one is today's first.
  it('finds today’s first run with both hands and no click', () => {
    const first = run('2026-12-06T09:00:00')
    const runs = [run('2026-12-06T17:00:00'), run('2026-12-06T12:00:00', { strict: { bpm: 30 } }), first, run('2026-12-05T20:00:00')]
    expect(coldRunToday(runs, NOW)).toBe(first)
  })

  it('finds none where today has no such run', () => {
    expect(coldRunToday([run('2026-12-06T09:00:00', { hands: 'right' }), run('2026-12-05T09:00:00')], NOW)).toBe(null)
  })
})

describe('coachSummary', () => {
  it('weighs the control run against the cold one, axis by axis', () => {
    const cold = run('2026-12-06T09:00:00')
    const control = run('2026-12-06T09:30:00', { durationMs: 280_000, wrongNotes: 20, holes: 14 })
    expect(coachSummary({ cold, control, firstTries: { played: 8, clean: 3 } })).toEqual({
      rows: [
        { key: 'time', label: 'Time', cold: '5m 0s', control: '4m 40s', better: true },
        { key: 'wrongNotes', label: 'Wrong notes', cold: '20 wrong notes', control: '20 wrong notes', better: null },
        { key: 'holes', label: 'Holes', cold: '10 holes', control: '14 holes', better: false },
      ],
      firstTries: { played: 8, clean: 3 },
    })
  })

  // A run from before holes were counted has nothing to say on them.
  it('leaves out what one of the runs has no figure for, and says no drills where none were seen through', () => {
    const summary = coachSummary({ cold: run('2026-12-06T09:00:00', { holes: null }), control: run('2026-12-06T09:30:00'), firstTries: { played: 0, clean: 0 } })
    expect(summary.rows.map((row) => row.key)).toEqual(['time', 'wrongNotes'])
    expect(summary.firstTries).toBe(null)
    expect(coachSummary({ cold: null, control: run('2026-12-06T09:30:00'), firstTries: null }).rows).toEqual([])
  })
})
