import { describe, it, expect } from 'vitest'
import { measuresToReinforce } from '../../public/js/reinforcement.js'

describe('measures to reinforce', () => {
  // Sessions as the ranking takes them: oldest first, one entry per measure.
  const session = (measures, mode = 'free') => ({
    mode,
    measures: Object.entries(measures).map(([index, attempts]) => ({
      sourceMeasureIndex: Number(index),
      attempts: attempts.map(([wrongNotes, durationMs = 100, hesitations]) => ({
        wrongNotes,
        durationMs,
        clean: wrongNotes === 0,
        ...(hesitations && { hesitations }),
      })),
    })),
  })

  it('returns nothing without sessions', () => {
    expect(measuresToReinforce([])).toEqual([])
  })

  it('excludes measures played without a fumble', () => {
    const result = measuresToReinforce([session({ 0: [[0]], 1: [[2]] })])
    expect(result.map((m) => m.sourceMeasureIndex)).toEqual([1])
  })

  it('drops a measure once it has been played cleanly three times in a row', () => {
    const fumbled = [session({ 0: [[2]] })]
    expect(measuresToReinforce([...fumbled, session({ 0: [[0], [0]] })])).toHaveLength(1)
    expect(measuresToReinforce([...fumbled, session({ 0: [[0], [0], [0]] })])).toEqual([])
  })

  // A bar played by heart tests the memory, not the hands: its wrong notes
  // offer nothing, and its clean passes settle nothing.
  it('weighs no bar by what was played by heart', () => {
    const byHeart = (s) => ({ ...s, measures: s.measures.map((m) => ({ ...m, attempts: m.attempts.map((a) => ({ ...a, byHeart: true })) })) })
    expect(measuresToReinforce([byHeart(session({ 0: [[2]] }))])).toEqual([])
    expect(measuresToReinforce([session({ 0: [[2]] }), byHeart(session({ 0: [[0], [0], [0]] }))])).toHaveLength(1)
  })

  // The drill keeps the dots already filled through a spoiled repetition, and
  // says the measure is done at the third clean one: the suggestions agree
  // with it rather than offer the measure again at once. Reinforcement is
  // filed as training.
  describe('after a drill', () => {
    const fumbled = session({ 0: [[2]] })
    const drill = session({ 0: [[0], [1], [0], [0]] }, 'training')

    it('drops a measure the drill filled, a spoiled repetition among its clean ones', () => {
      expect(measuresToReinforce([fumbled, drill])).toEqual([])
    })

    it('offers it again once fumbled since', () => {
      expect(measuresToReinforce([fumbled, drill, session({ 0: [[0], [2]] })])).toHaveLength(1)
    })

    it('still asks for them in a row outside a drill', () => {
      expect(measuresToReinforce([fumbled, session({ 0: [[0], [1], [0], [0]] })])).toHaveLength(1)
    })

    it('leaves a drill given up before its last clean repetition', () => {
      expect(measuresToReinforce([fumbled, session({ 0: [[0], [1], [0]] }, 'training')])).toHaveLength(1)
    })
  })

  // The right notes with a hole in them: the drill would not fill its dot.
  it('offers a measure played with the right notes and a hesitation', () => {
    const result = measuresToReinforce([session({ 0: [[0]], 1: [[0, 100, 1]] })])
    expect(result.map((m) => m.sourceMeasureIndex)).toEqual([1])
  })

  it('does not retire a measure on passes with a hesitation in them', () => {
    const fumbled = session({ 0: [[2]] })
    expect(measuresToReinforce([fumbled, session({ 0: [[0, 100, 1], [0, 100, 1], [0, 100, 1]] })])).toHaveLength(1)
    expect(measuresToReinforce([fumbled, session({ 0: [[0, 100, 1], [0], [0], [0]] }, 'training')])).toEqual([])
    expect(measuresToReinforce([fumbled, session({ 0: [[0, 100, 1], [0], [0, 100, 2], [0]] }, 'training')])).toHaveLength(1)
  })

  it('ranks a hesitation with a wrong note', () => {
    const result = measuresToReinforce([session({ 0: [[1, 100]], 1: [[1, 100, 2]], 2: [[0, 300, 1]] })])
    expect(result.map((m) => m.sourceMeasureIndex)).toEqual([1, 2, 0])
  })

  // The way into a bar, which drilling the bar alone never plays.
  describe('joins', () => {
    const run = (bars, mode = 'free') => ({
      mode,
      measures: Object.entries(bars).map(([index, attempts]) => ({ sourceMeasureIndex: Number(index), attempts })),
    })
    const through = { wrongNotes: 0, clean: true, durationMs: 100, joined: true, entryRatio: 1 }
    const stalled = { ...through, entryRatio: 3.8, entryHole: true }
    const fumbledIn = { wrongNotes: 1, clean: false, durationMs: 100, joined: true, entryWrongNotes: 1 }
    // A repetition of the bar alone: clean, and nothing said of its join.
    const alone = { wrongNotes: 0, clean: true, durationMs: 100 }

    it('offers a join stalled at, apart from its bar played clean', () => {
      expect(measuresToReinforce([run({ 0: [through], 1: [stalled] })])).toEqual([
        expect.objectContaining({ sourceMeasureIndex: 1, join: true, attempts: 1, faults: 1 }),
      ])
    })

    // The leap into bar 33 of the C minor prelude, played an octave off.
    it('gives a wrong note on the way into a bar to the join, the rest to the bar', () => {
      const offered = (attempt) => measuresToReinforce([run({ 1: [attempt] })]).map((c) => [c.sourceMeasureIndex, !!c.join])
      expect(offered(fumbledIn)).toEqual([[1, true]])
      expect(offered({ ...fumbledIn, wrongNotes: 3 })).toEqual([[1, false], [1, true]])
    })

    it('counts a join played through even where its pace could not be judged', () => {
      const unjudged = { wrongNotes: 0, clean: true, durationMs: 100, joined: true }
      expect(measuresToReinforce([run({ 1: [fumbledIn] }), run({ 1: [unjudged, unjudged, unjudged] })])).toEqual([])
    })

    it('is not retired by drilling the bar alone, only by playing through it', () => {
      const offered = (sessions) => measuresToReinforce(sessions).filter((c) => c.join)
      expect(offered([run({ 1: [stalled] }), run({ 1: [alone, alone, alone] }, 'training')])).toHaveLength(1)
      expect(offered([run({ 1: [stalled] }), run({ 1: [through, through, through] }, 'training')])).toEqual([])
      expect(offered([run({ 1: [stalled] }), run({ 1: [through] }), run({ 1: [through] }), run({ 1: [through] })])).toEqual([])
    })

    it('ranks a join by the times it was fumbled, with the bars', () => {
      const ranked = measuresToReinforce([
        run({ 0: [{ ...alone, wrongNotes: 1, clean: false }], 2: [stalled] }),
        run({ 2: [stalled] }),
      ])
      expect(ranked.map((c) => [c.sourceMeasureIndex, !!c.join])).toEqual([[2, true], [0, false]])
    })
  })

  it('sorts by wrong notes, then by duration', () => {
    const result = measuresToReinforce([
      session({ 0: [[2, 100]], 1: [[3, 100]], 2: [[2, 300]] }),
    ])
    expect(result.map((m) => m.sourceMeasureIndex)).toEqual([1, 2, 0])
  })

  it('sums wrong notes across sessions and keeps the last duration', () => {
    const result = measuresToReinforce([
      session({ 0: [[1, 100]] }),
      session({ 0: [[2, 300]] }),
    ])
    expect(result[0]).toMatchObject({ faults: 3, durationMs: 300 })
  })

  it('respects the limit', () => {
    const result = measuresToReinforce([session({ 0: [[3]], 1: [[2]], 2: [[1]] })], { limit: 2 })
    expect(result.map((m) => m.sourceMeasureIndex)).toEqual([0, 1])
  })

  describe('per hand selection', () => {
    // One measure's attempts, each [wrongNotes, hands].
    const played = (attempts) => ({
      measures: [{
        sourceMeasureIndex: 0,
        attempts: attempts.map(([wrongNotes, hands]) => ({ wrongNotes, clean: wrongNotes === 0, hands })),
      }],
    })

    it('offers a bar fumbled with one hand only for that hand', () => {
      const sessions = [played([[2, 'left']])]
      expect(measuresToReinforce(sessions, { hands: 'left' })).toHaveLength(1)
      expect(measuresToReinforce(sessions, { hands: 'right' })).toEqual([])
      expect(measuresToReinforce(sessions, { hands: 'both' })).toEqual([])
    })

    it('reads an attempt recorded before hands were tracked as two-handed', () => {
      const sessions = [played([[2, undefined]])]
      expect(measuresToReinforce(sessions, { hands: 'both' })).toHaveLength(1)
      expect(measuresToReinforce(sessions, { hands: 'right' })).toEqual([])
    })

    it('does not retire a two-hand fumble on clean one-hand passes', () => {
      const sessions = [played([[2, 'both'], [0, 'right'], [0, 'right'], [0, 'right']])]
      expect(measuresToReinforce(sessions, { hands: 'both' })).toHaveLength(1)
      expect(measuresToReinforce(sessions, { hands: 'right' })).toEqual([])
    })

    it('ignores bars played with neither hand ticked', () => {
      expect(measuresToReinforce([played([[2, 'none']])])).toEqual([])
    })

    it('answers for every selection when none is asked about', () => {
      const sessions = [played([[2, 'left'], [0, 'both'], [0, 'both'], [0, 'both']])]
      expect(measuresToReinforce(sessions, { hands: 'both' })).toEqual([])
      expect(measuresToReinforce(sessions).map((m) => m.hands)).toEqual(['left'])
    })
  })

  it('flags a measure whose error rate stops falling, and ranks it first', () => {
    const stagnating = { 0: [[1]] } // fumbled in every session
    const improving = { 1: [[4]] } // heavier, but on the mend below
    const result = measuresToReinforce([
      session({ ...stagnating, ...improving }),
      session({ ...stagnating, 1: [[1], [0]] }),
      session({ ...stagnating, 1: [[0]] }),
    ])
    expect(result.map((m) => m.sourceMeasureIndex)).toEqual([0, 1])
    expect(result.map((m) => m.stagnant)).toEqual([true, false])
  })

  it('needs three sessions before calling a measure stagnant', () => {
    const twoSessions = [session({ 0: [[1]] }), session({ 0: [[1]] })]
    expect(measuresToReinforce(twoSessions)[0].stagnant).toBe(false)
  })
})
