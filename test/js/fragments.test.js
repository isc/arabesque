import { describe, it, expect } from 'vitest'
import { PACE_EASE, PACE_RUNS, fragmentOf, fragmentsToReinforce, paceToHold } from '../../public/js/fragments.js'

// Three bars of quavers for the right hand, a crotchet beat: two attacks a
// beat, eight a bar.
const POSITIONS = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875]
const model = {
  notes: new Map([0, 1, 2].flatMap((bar) => POSITIONS.map((position, i) => [`m${bar}:0:0:${i}`, { bar, position, hand: 'right' }]))),
  bars: [0, 1, 2].map(() => ({ duration: 1, beat: 0.25, positions: POSITIONS, struck: [] })),
}

// A traversal of bars `from` to `to`, holes on the notes listed as
// "bar:attack", wrong keys owed for those listed in `wrong`, each of those
// attacks holding the run up 500 ms unless `lost` says otherwise.
// Those listed in `missed` a run to the click missed, as noteLogAnalysis.js
// files them: among its wrong keys, on an attack nothing struck.
function traversal({ from = 0, to = 2, holes = [], wrong = [], missed = [], lost = {}, hands = 'right', training = false, blockChords = false, byHeart = false } = {}) {
  const attacks = []
  const owed = [...wrong, ...missed]
  for (let bar = from; bar <= to; bar++) {
    POSITIONS.forEach((position, i) => {
      const at = `${bar}:${i}`
      const [hole, faulted] = [holes.includes(at), owed.includes(at)]
      attacks.push({ sourceBar: bar, position, hole, faulted, missed: missed.includes(at), lost: hole || faulted ? (lost[at] ?? 500) : 0 })
    })
  }
  return { attacks, wrong: owed.map((at) => ({ key: `m${at.replace(':', ':0:0:')}` })), hands, training, blockChords, byHeart }
}

const offered = (traversals, options = {}) =>
  fragmentsToReinforce(traversals, model, { hands: 'right', ...options }).map(({ from, until }) => [from, until])

describe('fragmentOf', () => {
  it('works a spot on a downbeat with the last beat of the bar before', () => {
    expect(fragmentOf(model, { bar: 1, beat: 0 })).toEqual({ from: { bar: 0, position: 0.75 }, until: { bar: 1, position: 0.25 } })
  })

  it('works a spot inside a bar with the beat before it', () => {
    expect(fragmentOf(model, { bar: 1, beat: 2 })).toEqual({ from: { bar: 1, position: 0.25 }, until: { bar: 1, position: 0.75 } })
  })

  it('reaches back to the last note played when the beat before holds none', () => {
    const held = { ...model, bars: [{ duration: 1, beat: 0.25, positions: [0], struck: [] }, model.bars[1]] }
    expect(fragmentOf(held, { bar: 1, beat: 0 })).toEqual({ from: { bar: 0, position: 0 }, until: { bar: 1, position: 0.25 } })
  })

  it('has nothing before the first bar to reach back to', () => {
    expect(fragmentOf(model, { bar: 0, beat: 0 })).toEqual({ from: { bar: 0, position: 0 }, until: { bar: 0, position: 0.25 } })
  })

  // The C major prelude's figures (feedback b2ca2ed3): a half note in the bass
  // on beat 3, the tenor tied in from the quaver after it, both still sounding
  // on beat 4. A passage starting there would come in on half a chord.
  describe('under notes struck before it and still sounding', () => {
    const struck = [
      { position: 0.5, until: 1, hand: 'left' },
      { position: 0.5625, until: 1, hand: 'left' },
      { position: 0.75, until: 0.875, hand: 'right' },
    ]
    const held = { ...model, bars: [{ ...model.bars[0], struck }, model.bars[1], model.bars[2]] }

    it('starts at the beat they are struck in', () => {
      expect(fragmentOf(held, { bar: 1, beat: 0 }).from).toEqual({ bar: 0, position: 0.5 })
    })

    it('leaves out what the hands not drilled hold', () => {
      expect(fragmentOf(held, { bar: 1, beat: 0 }, 'right').from).toEqual({ bar: 0, position: 0.75 })
    })

    it('reaches back as far as a chain of them goes', () => {
      const chained = [...struck, { position: 0.125, until: 0.625, hand: 'right' }]
      const bars = [{ ...model.bars[0], struck: chained }, model.bars[1], model.bars[2]]
      expect(fragmentOf({ ...model, bars }, { bar: 1, beat: 0 }).from).toEqual({ bar: 0, position: 0 })
    })
  })
})

describe('fragmentsToReinforce', () => {
  // The stall of feedback 534a800b: the downbeat on time, the note after it late.
  it('offers a stall after a downbeat as the way in from the bar before', () => {
    expect(offered([traversal({ holes: ['1:1'] })])).toEqual([[{ bar: 0, position: 0.75 }, { bar: 1, position: 0.25 }]])
  })

  it('offers a wrong note at the beat it was owed on', () => {
    expect(offered([traversal({ wrong: ['2:5'] })])).toEqual([[{ bar: 2, position: 0.25 }, { bar: 2, position: 0.75 }]])
  })

  it('settles a spot once its whole fragment is played cleanly three times', () => {
    const fumbled = traversal({ holes: ['1:1'] })
    expect(offered([fumbled, traversal(), traversal()])).toHaveLength(1)
    expect(offered([fumbled, traversal(), traversal(), traversal()])).toEqual([])
  })

  // The note before the join, missed to the click three times: the join was
  // never played from where its fragment starts.
  it('counts no pass that missed the note a fragment starts on', () => {
    const missedTheWayIn = traversal({ missed: ['0:6'] })
    expect(offered([traversal({ holes: ['1:1'] }), missedTheWayIn, missedTheWayIn, missedTheWayIn])).toEqual([
      [{ bar: 0, position: 0.5 }, { bar: 1, position: 0.25 }],
    ])
  })

  // A bar drilled alone starts on its downbeat: the way in is never played.
  it('counts no pass that leaves out the beat before', () => {
    const fromTheDownbeat = () => traversal({ from: 1, to: 1 })
    expect(offered([traversal({ holes: ['1:1'] }), fromTheDownbeat(), fromTheDownbeat(), fromTheDownbeat()])).toHaveLength(1)
  })

  it('starts the count over after a fumble in a run, not in a drill', () => {
    const fumbled = traversal({ holes: ['1:1'] })
    const clean = traversal()
    expect(offered([fumbled, clean, clean, fumbled, clean])).toHaveLength(1)
    const spoiled = { ...fumbled, training: true }
    expect(offered([fumbled, clean, spoiled, clean, clean])).toEqual([])
  })

  // Block chords strike each beat as one chord: no traversal of the passage
  // as written, whatever it went through.
  it('neither offers nor settles anything by what was played in block chords', () => {
    const fumbled = traversal({ holes: ['1:1'] })
    const chords = traversal({ training: true, blockChords: true })
    expect(offered([fumbled, chords, chords, chords])).toHaveLength(1)
    expect(offered([traversal({ holes: ['1:1'], blockChords: true })])).toEqual([])
  })

  // By heart, a stall is the memory failing, not the hands.
  it('neither offers nor settles anything by what was played by heart', () => {
    const fumbled = traversal({ holes: ['1:1'] })
    const byHeart = traversal({ byHeart: true })
    expect(offered([fumbled, byHeart, byHeart, byHeart])).toHaveLength(1)
    expect(offered([traversal({ holes: ['1:1'], byHeart: true })])).toEqual([])
  })

  it('offers and ranks spots by the runs alone, what a drill fumbles adding nothing', () => {
    const drilled = traversal({ from: 2, to: 2, holes: ['2:5'], training: true })
    expect(offered([drilled, drilled, drilled])).toEqual([])
    const runs = [traversal({ holes: ['1:1', '2:5'] }), traversal({ holes: ['1:1'] })]
    expect(offered([...runs, drilled, drilled, drilled, drilled])).toEqual([
      [{ bar: 0, position: 0.75 }, { bar: 1, position: 0.25 }],
      [{ bar: 2, position: 0.25 }, { bar: 2, position: 0.75 }],
    ])
  })

  it('ranks spots by the time they lost the runs, however many keys were tried', () => {
    const searched = (ms) => traversal({ wrong: ['2:5', '2:5', '2:5', '2:5', '2:5'], lost: { '2:5': ms } })
    const stalled = traversal({ holes: ['1:1'] })
    const join = [{ bar: 0, position: 0.75 }, { bar: 1, position: 0.25 }]
    const owed = [{ bar: 2, position: 0.25 }, { bar: 2, position: 0.75 }]
    expect(offered([searched(600), stalled, stalled], { limit: 1 })).toEqual([join])
    expect(offered([searched(3000), stalled, stalled], { limit: 1 })).toEqual([owed])
  })

  it('answers for one hand selection at a time', () => {
    const both = traversal({ holes: ['1:1'], hands: 'both' })
    expect(offered([both])).toEqual([])
    expect(offered([both], { hands: 'both' })).toHaveLength(1)
  })

  it('drills fragments that overlap as one, in the order of the score', () => {
    const traversals = [traversal({ holes: ['1:1', '1:3', '2:5'] }), traversal({ holes: ['2:5'] }), traversal({ wrong: ['2:4'] })]
    expect(fragmentsToReinforce(traversals, model, { hands: 'right' })).toEqual([
      { from: { bar: 0, position: 0.75 }, until: { bar: 1, position: 0.5 }, hands: 'right', stalledAtBarLine: true },
      { from: { bar: 2, position: 0.25 }, until: { bar: 2, position: 0.75 }, hands: 'right', stalledAtBarLine: false },
    ])
  })

  // The hand stopped on the downbeat or just after it, looking for the next
  // position: what block chords work on. Not a wrong note, nor a hole further in.
  it('says which fragments lost their time mostly in stalls at the bar line', () => {
    const stalls = (traversals) => fragmentsToReinforce(traversals, model, { hands: 'right' }).map((f) => f.stalledAtBarLine)
    expect(stalls([traversal({ holes: ['1:0'] })])).toEqual([true])
    expect(stalls([traversal({ holes: ['1:1'] })])).toEqual([true])
    expect(stalls([traversal({ holes: ['1:2'] })])).toEqual([false])
    expect(stalls([traversal({ wrong: ['1:1'] })])).toEqual([false])
    expect(stalls([traversal({ holes: ['1:1'], wrong: ['1:0'], lost: { '1:0': 2000 } })])).toEqual([false])
  })

  it('keeps to the best `limit` spots', () => {
    const traversals = [traversal({ holes: ['0:3', '2:5'] }), traversal({ holes: ['2:5'] })]
    expect(offered(traversals, { limit: 1 })).toEqual([[{ bar: 2, position: 0.25 }, { bar: 2, position: 0.75 }]])
  })
})

describe('paceToHold', () => {
  // A run that held `pace` — or, bar by bar, those listed — every interval of
  // its three bars judged.
  const run = (pace, options = {}) => {
    const played = traversal(options)
    return { ...played, attacks: played.attacks.map((attack) => ({ ...attack, pace: pace[attack.sourceBar] ?? pace })) }
  }
  const join = { from: { bar: 0, position: 0.75 }, until: { bar: 1, position: 0.25 } }
  const last = { from: { bar: 2, position: 0 }, until: { bar: 2, position: 0.5 } }

  it('is the pace the last runs with these hands held, eased a little', () => {
    expect(paceToHold([run(5000), run(4000), run(4500)], 'right')(join)).toBe(4500 / PACE_EASE)
    const old = Array(PACE_RUNS).fill(run(9000))
    expect(paceToHold([...old, ...Array(PACE_RUNS).fill(run(4000))], 'right')(join)).toBe(4000 / PACE_EASE)
  })

  it('is read in the bars of the passage: a piece changes pace on its way', () => {
    const slowing = run([4000, 4000, 8000])
    expect(paceToHold([slowing], 'right')(join)).toBe(4000 / PACE_EASE)
    expect(paceToHold([slowing], 'right')(last)).toBe(8000 / PACE_EASE)
  })

  it('reads no pace off a drill, block chords, other hands, a few notes, or a run that stopped short of the passage', () => {
    const others = [run(4000, { training: true }), run(4000, { blockChords: true }), run(4000, { hands: 'both' })]
    expect(paceToHold(others, 'right')(join)).toBe(null)
    const short = run(4000)
    expect(paceToHold([{ ...short, attacks: short.attacks.slice(0, 12) }], 'right')(join)).toBe(null)
    expect(paceToHold([run(4000, { to: 1 })], 'right')(last)).toBe(null)
  })
})
