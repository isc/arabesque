// What reinforcement drills, read off the note log: the spots where the flow
// stopped or a wrong key came — or, in a run to the click, a note came late or
// not at all — each worked as a fragment, the beat it happened in and the beat
// before. Drilling the whole bar for a stall on its second semiquaver plays
// fourteen notes already known for each go at the one that is not, and never
// plays the way in from the bar before, which is where a hand changes shape
// (feedback 534a800b). Drilling the beat before with it plays exactly that —
// from further back when a note held there was struck earlier, so that the
// passage does not come in on half a chord.
//
// Pure: judged traversals in (noteLogAnalysis.js), fragments out. Recomputed
// from the log whenever asked, by the rule as it stands, so nothing of it is
// filed with a session. The bar-and-join suggestions (reinforcement.js) are
// for sessions with no log.
import { REINFORCEMENT_CLEAN_PASSES } from './reinforcement.js?v=ecb0336e9796'
import { POSITION_EPSILON, attackNumber, beatIndex, beatStartOf, paceOf, roundPosition } from './noteLogAnalysis.js?v=ecb0336e9796'
import { TWO_HANDS } from './hands.js?v=ecb0336e9796'
import { median } from './practiceTime.js?v=ecb0336e9796'

// Fragments are compared and merged as (bar, position) pairs, source bars
// and whole notes.
const before = (a, b) => a.bar < b.bar || (a.bar === b.bar && a.position < b.position)

// A beat of a bar: its index, where it starts and where it ends.
const beatOf = (bar, position) => beatIndex(position, bar.beat)
const beatStart = (bar, beat) => beat * bar.beat
const beatEnd = (bar, beat) => Math.min((beat + 1) * bar.beat, bar.duration)

// The spot a moment of the score belongs to: its source bar and beat.
const spotAt = (model, sourceBar, position) => ({ bar: sourceBar, beat: beatOf(model.bars[sourceBar], position) })
const spotId = ({ bar, beat }) => `${bar}:${beat}`
const attackId = (bar, position) => `${bar}@${position}`

// The fragment a spot is worked as: from the latest beat start before the
// spot's beat where a note is struck and none struck earlier still sounds —
// the beat before, unless it holds no note, over a long one, or lies under a
// held one — to the end of the spot's beat. A spot on the first beat reaches
// back into the bar before. The hands are those drilled (handsKey).
export function fragmentOf(model, { bar, beat }, hands = TWO_HANDS) {
  const here = model.bars[bar]
  const start = beatStart(here, beat)
  const until = { bar, position: beatEnd(here, beat) }
  const earlier = here.positions.filter((p) => p < start - POSITION_EPSILON)
  const [fromBar, positions] = earlier.length > 0 ? [bar, earlier] : [bar - 1, model.bars[bar - 1]?.positions ?? []]
  if (positions.length === 0) return { from: { bar, position: start }, until }
  const previous = model.bars[fromBar]
  const from = beatStartOf(positions.at(-1), previous.beat)
  return { from: { bar: fromBar, position: clearOfHeldNotes(previous, from, hands) }, until }
}

// Where a passage starting at `position` starts once it is clear of what was
// struck before it and still sounds: a beat further back each time. Under such
// a note the passage would come in on a chord half played, the bass already
// down — in the C major prelude, a beat after the half note and the tied tenor
// of each figure (feedback b2ca2ed3). Within the bar: a tie into it from the
// bar before is not followed back.
function clearOfHeldNotes(bar, position, hands) {
  const sounding = (n) =>
    (hands === TWO_HANDS || n.hand === hands) && n.position < position - POSITION_EPSILON && n.until > position + POSITION_EPSILON
  while (bar.struck.some(sounding)) position = roundPosition(position - bar.beat)
  return position
}

// The first and the last attack of a fragment, which a traversal has to play
// both of to have played it all.
function endsOf(model, { from, until }) {
  const first = model.bars[from.bar].positions.find((p) => p >= from.position - POSITION_EPSILON)
  const last = model.bars[until.bar].positions.filter((p) => p < until.position - POSITION_EPSILON).at(-1)
  return first == null || last == null ? null : [attackId(from.bar, first), attackId(until.bar, last)]
}

// What a traversal played and stumbled on, worked out once per traversal: a
// page asks again at every bar, over the same past ones.
const readings = new WeakMap()
function readingOf(traversal, model) {
  let reading = readings.get(traversal)
  if (reading) return reading
  // The spots it stumbled on, with the time their faults held it up
  // (noteLogAnalysis.js): a hole on the note it came late on, a wrong key — or
  // in a run to the click, a note missed — on the note that was owed. An attack counts once however many keys went
  // astray on it: searching for a note costs the seconds the search took, not
  // the thirty keys tried on the way. Ranking by the time rather than by the
  // count is what tells a three-second stall at a leap from a slip of the
  // finger, which the count put level. Of that time, `atBarLine` is what
  // holes on a bar's first two attacks took: the hand stopped at the bar
  // line, or once the downbeat was down, looking for where to go next.
  const attacks = new Map(traversal.attacks.filter((a) => !a.grace).map((a) => [attackId(a.sourceBar, a.position), a]))
  const faults = new Map()
  const fumbled = new Set()
  const add = (bar, position, hole = false) => {
    const attack = attackId(bar, position)
    if (fumbled.has(attack)) return
    fumbled.add(attack)
    const lost = attacks.get(attack)?.lost ?? 0
    const spot = spotAt(model, bar, position)
    const id = spotId(spot)
    if (!faults.has(id)) faults.set(id, { spot, lost: 0, atBarLine: 0 })
    const counted = faults.get(id)
    counted.lost += lost
    if (hole && attackNumber(model, bar, position) <= 2) counted.atBarLine += lost
  }
  for (const attack of traversal.attacks) if (attack.hole) add(attack.sourceBar, attack.position, true)
  for (const { key } of traversal.wrong) {
    const note = model.notes.get(key)
    if (note) add(note.bar, note.position)
  }
  reading = { faults, played: new Set([...attacks].filter(([, a]) => !a.missed).map(([id]) => id)) }
  readings.set(traversal, reading)
  return reading
}

// The spots a traversal stumbled on, by spot id: { spot, lost, atBarLine }, as
// reinforcement ranks them — for scripts/practice-report.mjs to print.
export const faultsOf = (traversal, model) => readingOf(traversal, model).faults

// Block chords are no traversal of the passage as written, and one by heart
// stalls where memory does: neither ranks nor settles anything.
const asWritten = (traversal) => !traversal.blockChords && !traversal.byHeart

// What reinforcement offers, in the order of the score: the fragments of the
// spots fumbled in these traversals outside a drill and not played cleanly
// since, for one hand selection. `traversals` are the window's (REINFORCEMENT_WINDOW_SESSIONS), in
// the order they were played, each with `training` saying whether it was a
// drill and `hands` the selection it was played with (handsKey). A run to the
// click is a run like any other, judged by the click (noteLogAnalysis.js): it
// ranks spots and settles them, and a drill's goes to the click only settle.
//
// A drill plays its passages ten times over: what it fumbles would outweigh
// any run, and would put the passages of one drill back at the top of the
// next, ahead of spots fumbled in every run but never drilled. So a drill only
// settles. A spot is settled by REINFORCEMENT_CLEAN_PASSES clean traversals of
// its whole fragment since it was last fumbled — counted the drill's way in
// training, where a spoiled repetition leaves the dots already filled
// (musicxml.js) and does not start the count over. Spots are ranked by the
// time they lost the runs, then by how recently they came; the fragments of
// the `limit` best that overlap or touch are drilled as one. A fragment is
// `stalledAtBarLine` when most of what one of its spots lost went in stalls at
// the bar line — what block chords are for (musicxml.js).
export function fragmentsToReinforce(traversals, model, { hands, limit = 5 } = {}) {
  const spots = new Map()
  traversals.forEach((traversal, order) => {
    if (traversal.hands !== hands || !asWritten(traversal)) return
    const { faults, played } = readingOf(traversal, model)
    for (const [id, entry] of spots) {
      if (!faults.has(id) && entry.ends?.every((end) => played.has(end))) entry.clean++
    }
    if (traversal.training) return
    for (const [id, { spot, lost, atBarLine }] of faults) {
      if (!spots.has(id)) {
        const fragment = fragmentOf(model, spot, hands)
        spots.set(id, { fragment, ends: endsOf(model, fragment), lost: 0, atBarLine: 0 })
      }
      const entry = spots.get(id)
      entry.lost += lost
      entry.atBarLine += atBarLine
      entry.last = order
      entry.clean = 0
    }
  })

  const chosen = [...spots.values()]
    .filter((entry) => entry.clean < REINFORCEMENT_CLEAN_PASSES)
    .sort((a, b) => b.lost - a.lost || b.last - a.last)
    .slice(0, limit)
    .sort((a, b) => (before(a.fragment.from, b.fragment.from) ? -1 : 1))

  const merged = []
  for (const { fragment, lost, atBarLine } of chosen) {
    const stalled = atBarLine > 0 && atBarLine * 2 >= lost
    const open = merged.at(-1)
    if (open && !before(open.until, fragment.from)) {
      if (before(open.until, fragment.until)) open.until = fragment.until
      open.stalledAtBarLine ||= stalled
    } else {
      merged.push({ from: { ...fragment.from }, until: { ...fragment.until }, hands, stalledAtBarLine: stalled })
    }
  }
  return merged
}

// The pace a drill clicks a passage at once it is built (ladder.js), where the
// player has set no strict tempo for the piece, in ms per whole note: the one
// the last runs played with `hands` held around it — the
// pace their intervals were weighed against in the bars of the fragment, which
// is the pace of the bars before, a stall there left out — eased a little, so
// that a passage is asked for what the runs do on their way to it and not for
// their best. Read where it is drilled, since a piece changes pace: the Adagio
// of the C minor prelude is not held to its Presto. A run here is any stretch
// of free play long enough to have a pace, a whole piece or its first page.
// Null when the window holds none through these bars: there is then no click
// to play the passage to.
//
// Answers for one fragment after another: the runs are sorted out once for an
// offer, which the page asks for again at every bar.
export const PACE_RUNS = 5
export const PACE_EASE = 0.9
const PACE_MIN_INTERVALS = 16

export function paceToHold(traversals, hands) {
  const runs = traversals
    .filter((t) => !t.training && asWritten(t) && t.hands === hands)
    .map((t) => t.attacks.filter((a) => a.pace))
    .filter((judged) => judged.length >= PACE_MIN_INTERVALS)
  return ({ from, until }) => {
    const paces = []
    for (let i = runs.length - 1; i >= 0 && paces.length < PACE_RUNS; i--) {
      const attacks = runs[i].filter((a) => a.sourceBar >= from.bar && a.sourceBar <= until.bar)
      if (attacks.length > 0) paces.push(paceOf({ attacks }))
    }
    return paces.length > 0 ? median(paces) / PACE_EASE : null
  }
}
