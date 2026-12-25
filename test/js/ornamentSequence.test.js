import { describe, it, expect } from 'vitest'
import { expandOrnamentNotes, requiredSequence } from '../../public/js/noteExtraction.js'
import { ACCIDENTAL, ORNAMENT, noteWithOrnament } from './support/ornamentedNote.js'

// A score writes an ornament as one note and sounds it as several, and the
// notation determines that realization: a mordent is principal, lower
// neighbour, principal, the neighbour fixed by the key and by any accidental on
// the sign. So the expansion is not a proposal — it is what the player is asked
// for, in that order. One note of it stands for the whole: the principal, the
// notated pitch on the beat, which carries the engraved notehead and the
// sequence the others spell out.

const PRINCIPAL = 72
const NOTEHEAD = 2

// Every ornament OSMD reads, the pitches it sounds on C5 — its neighbours a
// tone above and a semitone below, the accidentals on the sign saying so (see
// support/ornamentedNote.js) — and where the principal sits among them: the
// sequence closes on it, except a delayed turn, which opens on it and holds it.
const UPPER = PRINCIPAL + 2
const LOWER = PRINCIPAL - 1
const ORNAMENTS = [
  ['a mordent', ORNAMENT.MORDENT, 2, [PRINCIPAL, LOWER, PRINCIPAL]],
  ['an inverted mordent', ORNAMENT.INVERTED_MORDENT, 2, [PRINCIPAL, UPPER, PRINCIPAL]],
  ['a trill', ORNAMENT.TRILL, 2, [PRINCIPAL, UPPER, PRINCIPAL]],
  ['an on-beat turn', ORNAMENT.TURN, 3, [UPPER, PRINCIPAL, LOWER, PRINCIPAL]],
  ['an inverted turn', ORNAMENT.INVERTED_TURN, 3, [LOWER, PRINCIPAL, UPPER, PRINCIPAL]],
  ['a delayed turn', ORNAMENT.DELAYED_TURN, 0, [PRINCIPAL, UPPER, PRINCIPAL, LOWER, PRINCIPAL]],
  ['a delayed inverted turn', ORNAMENT.DELAYED_INVERTED_TURN, 0, [PRINCIPAL, LOWER, PRINCIPAL, UPPER, PRINCIPAL]],
]

it('covers every ornament OSMD reads', () => {
  expect(ORNAMENTS.map(([, type]) => type).sort()).toEqual(Object.values(ORNAMENT).sort())
})

const expand = (ornamentType, options) =>
  expandOrnamentNotes([noteWithOrnament(ornamentType, { midiNumber: PRINCIPAL, noteheadIndex: NOTEHEAD, ...options })])

const principalOf = (notes) => notes.find((n) => n.ornamentAsk)

describe('the principal of an expanded ornament', () => {
  it.each(ORNAMENTS)('is the notated pitch of %s, once, on the beat', (_label, ornamentType, expectedIndex) => {
    const notes = expand(ornamentType).filter((n) => !n.isTrillEnd)

    const principals = notes.filter((n) => n.ornamentAsk)
    expect(principals).toHaveLength(1)
    expect(notes.indexOf(principals[0])).toBe(expectedIndex)
    expect(principals[0].midiNumber).toBe(PRINCIPAL)
    // Within a rounding error of the beat: the expansion offsets are hundredths
    // of a millisecond, kept only to order the notes.
    expect(principals[0].timestamp).toBeCloseTo(1.5, 3)
  })

  it.each(ORNAMENTS)('carries the pitches %s sounds, in order, and the engraved notehead', (_label, ornamentType, _index, sequence) => {
    const notes = expand(ornamentType)
    const sounded = notes.filter((n) => !n.isTrillEnd).map((n) => n.midiNumber)

    expect(sounded).toEqual(sequence)
    expect(principalOf(notes).ornamentAsk.sequence).toEqual(sounded)
    for (const note of notes) {
      expect(note.noteheadIndex).toBe(note.ornamentAsk ? NOTEHEAD : -1)
    }
  })
})

describe('requiredSequence', () => {
  it('asks for a written note by its own pitch', () => {
    expect(requiredSequence({ midiNumber: 60 }))
      .toEqual({ sequence: [60], delayTs: 0, holdTs: 0, alternating: false })
  })

  it('asks for nothing from a grace note: it leans on the beat, it is not on it', () => {
    expect(requiredSequence({ midiNumber: 60, isGrace: true }).sequence).toEqual([])
  })

  it('asks for the whole realization on the principal, and for nothing on the rest', () => {
    // A mordent on C5: principal, lower neighbour, principal.
    const notes = expand(ORNAMENT.MORDENT)
    // Half note, closed sequence: the mordent has that value to be played in.
    expect(requiredSequence(principalOf(notes)))
      .toEqual({ sequence: [72, 71, 72], delayTs: 0, holdTs: 0.5, alternating: false })
    for (const note of notes.filter((n) => !n.ornamentAsk)) {
      expect(requiredSequence(note).sequence).toEqual([])
    }
  })

  it('asks for nothing from the trill sentinel, which stands for no pitch', () => {
    const sentinel = expand(ORNAMENT.TRILL).find((n) => n.isTrillEnd)
    expect(requiredSequence(sentinel).sequence).toEqual([])
  })

  // The one thing notation leaves free: a trill may go on alternating for the
  // written value of the note it is on.
  it('lets a trill alternate, and nothing else', () => {
    expect(requiredSequence(principalOf(expand(ORNAMENT.TRILL))).alternating).toBe(true)
    expect(requiredSequence(principalOf(expand(ORNAMENT.TURN))).alternating).toBe(false)
  })

  it('asks for nothing from a pitch a tie is already holding', () => {
    expect(requiredSequence({ midiNumber: 60, isTieContinuation: true }).sequence).toEqual([])
  })

  // A delayed turn tied into: the principal is already sounding and must not be
  // re-struck, but the turn proper is still to play -- and it falls due when
  // the held principal gives way to it, not on the beat.
  it('drops from a tied delayed turn only what the tie holds', () => {
    const principal = principalOf(expand(ORNAMENT.DELAYED_TURN, { tied: true }))
    // Half note, turn proper in the final sixteenth: 1/2 - 1/16.
    expect(requiredSequence(principal))
      .toEqual({ sequence: [74, 72, 71, 72], delayTs: 0.4375, holdTs: 0.5, alternating: false })
  })
})

// The accidental on a sign is the neighbour's own: it says which F, not how far
// from the principal. How far depends on the letters, a semitone from E to F and
// a tone from F to G.
describe('an accidental on the sign', () => {
  const [C5, E5, G5, A5, B5] = [72, 76, 79, 81, 83]
  const D_MAJOR = 2

  it.each([
    ['a natural over E: F, where the key has F sharp', E5, ORNAMENT.INVERTED_MORDENT, ACCIDENTAL.NATURAL, 77],
    ['a sharp over C: D sharp', C5, ORNAMENT.INVERTED_MORDENT, ACCIDENTAL.SHARP, 75],
    ['a sharp over B: C sharp, in the octave above', B5, ORNAMENT.INVERTED_MORDENT, ACCIDENTAL.SHARP, 85],
    ['a flat over A: B flat', A5, ORNAMENT.INVERTED_MORDENT, ACCIDENTAL.FLAT, 82],
    ['a natural under G: F', G5, ORNAMENT.MORDENT, ACCIDENTAL.NATURAL, 77],
    ['a flat under C: B flat, in the octave below', C5, ORNAMENT.MORDENT, ACCIDENTAL.FLAT, 70],
  ])('%s', (_, midiNumber, ornament, accidental, neighbour) => {
    const [, sounded] = expandOrnamentNotes([noteWithOrnament(ornament, { midiNumber, accidental })], D_MAJOR)
    expect(sounded.midiNumber).toBe(neighbour)
  })
})
