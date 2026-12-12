// A session's note log read back (noteLog.js): the attacks it played, the
// holes in their flow and the wrong keys between them — what the score page
// judged while the notes came, judged again after the fact, by whatever rule
// is current. The log is what is kept; this is computed from it whenever it is
// wanted, so that changing the rule changes what every session already played
// says. scripts/practice-report.mjs reads a player's sessions through it.
//
// The holes are steadiness.js's: the attacks are fed to createSteadiness() as
// registerAttack() (musicxml.js) fed it while they were played. An attack is a
// moment of the score — the notes of one position in one bar, both hands on a
// beat — completed by the last of its keys to come down; a wrong key spoils
// the interval it falls in, as handleWrongNote() does. A traversal, a run or a
// repetition, starts over where the attacks go back in the score or skip
// ahead. That is read off the attacks alone: a bar clicked, which makes the
// page start its count over, leaves nothing in the log. The hands ticked do
// (the `h` events), and a traversal is played with those ticked as it began —
// both, in a log from before they were written. So do block chords (the `c`
// events), which start a traversal of their own: its attacks are its beats,
// each struck as one chord, as the page judged them (stampOf in musicxml.js).
//
// Pure: segments and a note model in, verdicts out. The model is the score's,
// by source bar:
//
//   notes  Map of fingering key (fingeringKeys.js) to { bar, staff, position,
//          midi, grace, fermata }: `bar` the source index, `position` in whole
//          notes from the bar's start
//   bars   per source bar, { duration, tempo, positions, beat }: how long it
//          is in whole notes, the tempo it is judged at, the positions of its
//          attacks in order, which number them, and — for fragments.js — how
//          long a beat of it is
//
// Positions are compared exactly: whoever builds the model rounds them with
// roundPosition, so that both hands on a beat share one.
import { createSteadiness, isHole, outOfPace, writtenBetween } from './steadiness.js?v=d52dc1fe6e9c'
import { TWO_HANDS, handsKey } from './hands.js?v=d52dc1fe6e9c'
import { median } from './practiceTime.js?v=d52dc1fe6e9c'
import { CLASSIFICATION } from './strictMatching.js?v=d52dc1fe6e9c'

// How finely positions are told apart, in whole notes: far below any note,
// far above the error of summing durations.
export const POSITION_EPSILON = 1e-6
export const roundPosition = (wholeNotes) => Math.round(wholeNotes / POSITION_EPSILON) / (1 / POSITION_EPSILON)

// The beat a position in a bar falls in, `beat` long, counted from 0 — what a
// fragment is cut in (fragments.js) — and where that beat starts, which is
// where block chords strike it (musicxml.js).
export const beatIndex = (position, beat) => Math.floor(position / beat + POSITION_EPSILON)
export const beatStartOf = (position, beat) => roundPosition(beatIndex(position, beat) * beat)

// A session's note log as one list of events in time order: { at (epoch ms),
// code, pitch, velocity, key, bar, offset }, `bar` the playback index and
// `offset` strict mode's, ms from the note's beat — the columns of a segment
// as noteLog.js writes them put back together. `startedAt` is anything Date
// takes.
export function eventsOf(segments) {
  const events = []
  for (const { startedAt, keys, t, e, p, v, n, b, o } of segments) {
    const origin = new Date(startedAt).getTime()
    for (let i = 0; i < e.length; i++) {
      events.push({ at: origin + t[i], code: e[i], pitch: p[i], velocity: v?.[i], key: n[i] >= 0 ? keys[n[i]] : null, bar: b[i], offset: o?.[i] ?? 0 })
    }
  }
  return events.sort((a, b) => a.at - b.at)
}

// The codes noteLog.js writes strict mode's verdicts in (strictPlaythrough.js),
// by verdict: a CLASSIFICATION, 'wrong' or 'missed'.
export const STRICT_CODES = {
  [CLASSIFICATION.HIT]: 'D',
  [CLASSIFICATION.OFFTEMPO_EARLY]: 'E',
  [CLASSIFICATION.OFFTEMPO_LATE]: 'L',
  wrong: 'W',
  missed: 'M',
}
const VERDICTS = new Map(Object.entries(STRICT_CODES).map(([verdict, code]) => [code, verdict]))

// The events that are a key coming down, free play's and strict mode's.
export const isKeyDown = ({ code }) => 'dwx'.includes(code) || (VERDICTS.has(code) && code !== STRICT_CODES.missed)

// What a note owed was made instead: a wrong key, free play's or strict
// mode's, or nothing — a note strict mode saw missed.
export const isFault = ({ code }) => code === 'w' || code === STRICT_CODES.wrong || code === STRICT_CODES.missed

// What strict mode made of a run to the click: per note it asked for, its
// event with `verdict` — the CLASSIFICATION its first key earned, or 'missed',
// which an ornament begun and left unfinished also ends on — in the order the
// run judged them, and its wrong keys. A session of strict mode is one run
// (practiceTracker.js); a log from before strict mode had codes of its own
// has neither.
export function strictVerdicts(events) {
  const notes = new Map()
  const wrong = []
  for (const event of events) {
    const verdict = VERDICTS.get(event.code)
    if (verdict === 'wrong') wrong.push(event)
    if (!verdict || verdict === 'wrong' || !event.key) continue
    const id = `${event.bar}@${event.key}`
    if (verdict === 'missed' || !notes.has(id)) notes.set(id, { ...event, verdict })
  }
  return { notes: [...notes.values()], wrong }
}

// Back by more than this share of a bar, the player has started over; a hand
// a note late over a bar line goes back by much less.
const RESTART = 0.25

// The hands ticked, as an `h` event writes them (noteLog.js).
export const handsOfBits = (bits) => handsKey({ right: Boolean(bits & 1), left: Boolean(bits & 2) })

// The log cut into traversals, each judged: per traversal, its attacks in
// score order — { bar (playback), sourceBar, position, at, ms, ratio, pace,
// hole, entry, joined, faulted, written, lost } — the wrong keys played during
// it, { at, bar, key, pitch }, `key` the note that was owed, the hands ticked
// as it began (handsKey), `blockChords` when it was played in block chords,
// `byHeart` when with the notes masked, and `meanPace`, the pace it held over all of it (steadiness.js).
//
// A run to the click is cut the same way, read in the order the click asked
// for its notes — a note missed is written once its chance has gone by, after
// the keys that came on time behind it — and judged by the click (judgeStrict):
// `strict`, its attacks { bar, sourceBar, position, at, due, late, missed,
// faulted, hole, lost }, and among its wrong keys the notes it missed.
export function traversals(events, model) {
  const runs = []
  let run = null
  let last = -Infinity
  let lastBar = -Infinity
  let hands = TWO_HANDS
  let blockChords = false
  let byHeart = false
  for (const event of events.toSorted((a, b) => dueOf(a) - dueOf(b))) {
    if (event.code === 'h') hands = handsOfBits(event.pitch)
    if (event.code === 'c') blockChords = event.pitch === 1
    if (event.code === 'y') byHeart = event.pitch === 1
    const note = event.key && model.notes.get(event.key)
    if (!note || event.bar < 0) continue
    const verdict = VERDICTS.get(event.code)
    const strict = verdict !== undefined
    if (event.code === 'w') {
      run?.wrong.push(event)
      continue
    }
    if (event.code !== 'd' && !strict) continue
    const { duration, beat } = model.bars[note.bar]
    // In block chords, a note is struck with its beat.
    const position = blockChords ? beatStartOf(note.position, beat) : note.position
    const where = event.bar + position / (duration || 1)
    if (!run || where < last - RESTART || event.bar > lastBar + 1 || run.blockChords !== blockChords || run.byHeart !== byHeart || run.strict !== strict) {
      runs.push((run = { attacks: new Map(), wrong: [], hands, blockChords, byHeart, strict, struck: new Set() }))
    }
    last = where
    lastBar = event.bar
    const id = `${event.bar}@${position}${note.grace ? 'g' : ''}`
    let attack = run.attacks.get(id)
    if (!attack) {
      attack = {
        bar: event.bar,
        sourceBar: note.bar,
        position,
        grace: note.grace,
        fermata: note.fermata,
        hole: false,
        at: 0,
        ...(strict && { due: dueOf(event), late: 0, missed: true }),
      }
      run.attacks.set(id, attack)
    }
    if (isFault(event)) {
      run.wrong.push(event)
      attack.faulted = true
      continue
    }
    // Completed by the last of its keys to come down — the last time, when
    // the engine took one again after a wrong note: the run went on from there.
    attack.at = Math.max(attack.at, event.at)
    attack.fermata ||= note.fermata
    if (!strict) continue
    attack.missed = false
    // How late a note came is its first key's: an ornament's others, which
    // carry its verdict, come later still.
    const struck = `${event.bar}@${event.key}`
    if (verdict === CLASSIFICATION.OFFTEMPO_LATE && !run.struck.has(struck)) attack.late = Math.max(attack.late, event.offset)
    run.struck.add(struck)
  }
  return runs.map((r) => (r.strict ? judgeStrict(r) : judge(r, model)))
}

// When the click asked for the note an event names: the event's own time for
// free play's, whose offset is 0.
const dueOf = ({ at, offset }) => at - offset

const inScoreOrder = (attacks) =>
  [...attacks.values()].sort((a, b) => a.bar - b.bar || a.position - b.position || a.grace - b.grace)

// A run to the click, judged by the click rather than by a pace of the
// player's own: the click kept time whatever the hands did, so a stall shows
// as notes missed, and nothing is late against a pace the run set itself. A
// late attack — a key of it off tempo late — is a hole, the hand arriving
// after the beat. What each attack cost, as `lost`, comparable with free
// play's: a note of it missed or a wrong key put against one, the interval the
// click gave it — what stopping there would have cost, and what a stall
// through several notes adds up to; come in late, how late.
function judgeStrict({ attacks, wrong, hands, blockChords, byHeart }) {
  const ordered = inScoreOrder(attacks)
  // The interval ending on the attack — the one after it, for the first.
  const interval = (i) => {
    const j = Math.max(i, 1)
    return j < ordered.length ? ordered[j].due - ordered[j - 1].due : 0
  }
  ordered.forEach((attack, i) => {
    attack.hole = attack.late > 0
    attack.lost = Math.max(attack.faulted ? interval(i) : 0, attack.late)
  })
  return { attacks: ordered, wrong, hands, blockChords, byHeart, meanPace: null, strict: true }
}

function judge({ attacks, wrong, hands, blockChords, byHeart }, model) {
  const ordered = inScoreOrder(attacks)
  const steadiness = createSteadiness()
  const apply = (verdicts) => {
    for (const { ref, ratio, hole, entry, joined, pace } of verdicts) {
      ref.ratio = ratio
      ref.pace = pace
      ref.hole ||= hole
      ref.entry ||= entry
      ref.joined ||= joined
    }
  }
  let previous = null
  for (const attack of ordered) {
    const bar = model.bars[attack.sourceBar]
    const point = {
      at: attack.at,
      measure: attack.bar,
      position: attack.position,
      measureDuration: bar.duration,
      tempo: bar.tempo,
      decorative: attack.grace,
      fermata: attack.fermata,
      ref: attack,
    }
    if (previous) {
      attack.ms = attack.at - previous.at
      if (wrong.some((w) => w.at > previous.at && w.at <= attack.at)) {
        steadiness.fault()
        attack.faulted = true
        // What the score writes over the interval the mistake took, where the
        // pace would have judged it but for the mistake (weighLosses).
        if (previous.tempo === point.tempo && !outOfPace(previous, point)) {
          attack.written = writtenBetween(previous, point)
        }
      }
    }
    apply(steadiness.attack(point))
    previous = point
  }
  // The pace the traversal held, which the practice report prints: read
  // before the close, which starts it over.
  const { meanPace } = steadiness
  apply(steadiness.close())
  weighLosses(ordered)
  return { attacks: ordered, wrong, hands, blockChords, byHeart, meanPace }
}

// What each fault held the traversal up, in ms, as `lost`: a hole, its excess
// over the pace; an interval a wrong key fell in — which the pace never judges,
// the time being the mistake's — how much longer it took than the pace of the
// judged interval nearest before it, or after it, early in a traversal. What
// reinforcement ranks its spots by (fragments.js). Nothing for an attack that
// was no fault.
function weighLosses(attacks) {
  let pace = attacks.find((a) => a.pace)?.pace
  for (const attack of attacks) {
    pace = attack.pace ?? pace
    if (attack.hole) attack.lost = excess(attack)
    else if (attack.written != null && pace) attack.lost = Math.max(0, attack.ms - attack.written * pace)
    else attack.lost = 0
  }
}

// The attack at `position` in source bar `bar`, numbered from 1: the downbeat
// is #1, and the interval ending on it is the join from the bar before.
export const attackNumber = (model, bar, position) => model.bars[bar].positions.indexOf(position) + 1

// How much longer than the pace an interval took, in ms: what it would have
// lasted at the reference the verdict weighed it against, subtracted. Nothing
// for an interval never judged.
export const excess = ({ ms, ratio }) => (ratio > 1 ? ms - ms / ratio : 0)

// The pace a judged traversal held, in ms per whole note: the median of what
// its intervals were weighed against.
export const paceOf = ({ attacks }) => median(attacks.filter((a) => a.pace).map((a) => a.pace))

// A pace in ms per whole note as the tempo it is, in crotchets a minute.
export const crotchetsPerMinute = (pace) => Math.round(240_000 / pace)

// A judged traversal judged again as if it had held `pace`, every interval's
// reference scaled alike, which keeps the changes of tempo and the drift inside
// it. A hole is weighed against the player's own pace, so the slower a run the
// longer a stall has to be to count as one: runs at different paces compare
// once they are weighed at one.
export function atPace(traversal, pace) {
  const scale = pace / paceOf(traversal)
  const attacks = traversal.attacks.map((a) =>
    a.pace
      ? { ...a, pace: a.pace * scale, ratio: a.ratio / scale, hole: isHole(a.ms, (a.ms / a.ratio) * scale) }
      : { ...a },
  )
  weighLosses(attacks)
  return { ...traversal, attacks }
}

// What attacks cost: their holes, the time their faults held the traversal up,
// and those a wrong key fell on.
const costOf = (attacks) => ({
  holes: attacks.filter((a) => a.hole).length,
  lost: attacks.reduce((total, a) => total + a.lost, 0),
  wrongAttacks: attacks.filter((a) => a.faulted).length,
})

// A judged traversal of free play in figures — a run to the click files the
// notes it missed among its wrong keys — to set runs side by side: what its
// attacks cost, the wrong keys themselves — a key pressed too lightly with the figure
// played on through is one attack and a dozen keys — and the bars it went
// through with neither a hole nor a wrong key.
export function figuresOf({ attacks, wrong }) {
  const spoilt = new Set([...attacks.filter((a) => a.hole), ...wrong].map((x) => x.bar))
  return {
    ...costOf(attacks),
    wrongKeys: wrong.length,
    cleanBars: new Set(attacks.map((a) => a.bar).filter((bar) => !spoilt.has(bar))).size,
  }
}

// The medians of the faster half of some runs' figures and of the slower, each
// holding its `pace`, which say what going faster bought and what it cost. An
// odd run out in the middle counts for neither; null short of two runs.
export function splitByPace(figures) {
  const half = Math.floor(figures.length / 2)
  if (half === 0) return null
  const byPace = figures.toSorted((a, b) => a.pace - b.pace)
  const medians = (group) =>
    Object.fromEntries(Object.keys(group[0]).map((field) => [field, median(group.map((f) => f[field]))]))
  return { faster: medians(byPace.slice(0, half)), slower: medians(byPace.slice(-half)) }
}

// The bars a judged traversal went through, as played: { bar, sourceBar,
// attacks, ms }, `ms` from its downbeat to the next bar's, or to its own last
// attack where no next bar follows on.
export function barsPlayed({ attacks }) {
  const byBar = [...Map.groupBy(attacks, (a) => a.bar)]
  return byBar.map(([bar, ofBar], i) => {
    const [nextBar, next] = byBar[i + 1] ?? []
    const end = nextBar === bar + 1 ? next[0].at : ofBar.at(-1).at
    return { bar, sourceBar: ofBar[0].sourceBar, attacks: ofBar, ms: end - ofBar[0].at }
  })
}

// Judged traversals bar by bar, a Map by source bar of { ms, holes, lost,
// wrongAttacks }: the median time a bar took them, then what it cost them per
// traversal (costOf).
export function barsAcross(runs) {
  const visits = Map.groupBy(runs.flatMap(barsPlayed), (b) => b.sourceBar)
  return new Map(
    [...visits].map(([sourceBar, ofBar]) => {
      const { holes, lost, wrongAttacks } = costOf(ofBar.flatMap((b) => b.attacks))
      const perRun = (count) => count / runs.length
      return [
        sourceBar,
        { ms: median(ofBar.map((b) => b.ms)), holes: perRun(holes), lost: perRun(lost), wrongAttacks: perRun(wrongAttacks) },
      ]
    }),
  )
}

const inSecondHalf = (position, duration) => position >= duration / 2 - POSITION_EPSILON

// The source bars whose second half plays their first again, note for note, as
// a prelude in figures does bar after bar.
export function barsRepeatingTheirHalf({ notes, bars }) {
  const shape = (list, from) =>
    list.map((n) => `${n.staff}:${n.midi}:${n.grace}:${roundPosition(n.position - from)}`).sort().join()
  const repeating = new Set()
  for (const [bar, ofBar] of Map.groupBy(notes.values(), (n) => n.bar)) {
    const { duration } = bars[bar]
    const first = ofBar.filter((n) => !inSecondHalf(n.position, duration))
    const second = ofBar.filter((n) => inSecondHalf(n.position, duration))
    if (shape(first, 0) === shape(second, duration / 2)) repeating.add(bar)
  }
  return repeating
}

// What the same notes cost traversals the first time a bar plays them and the
// second, in the bars that play them twice (barsRepeatingTheirHalf): per attack
// of the half, numbered from its start, { number, first, second }, each what
// they cost (costOf). The fingers are the same both times, so what the first
// time costs on top is the hand finding where to go, not the figure. Only #1
// differs in what it asks: the first time it is the join, reached over the bar
// line.
export function halvesOf(runs, model) {
  const repeating = barsRepeatingTheirHalf(model)
  const byNumber = new Map()
  for (const a of runs.flatMap((run) => run.attacks)) {
    if (a.grace || !repeating.has(a.sourceBar)) continue
    const { duration } = model.bars[a.sourceBar]
    const second = inSecondHalf(a.position, duration)
    const number = attackNumber(model, a.sourceBar, second ? roundPosition(a.position - duration / 2) : a.position)
    if (!byNumber.has(number)) byNumber.set(number, [[], []])
    byNumber.get(number)[second ? 1 : 0].push(a)
  }
  return [...byNumber]
    .sort(([a], [b]) => a - b)
    .map(([number, [first, second]]) => ({ number, first: costOf(first), second: costOf(second) }))
}
