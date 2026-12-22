import {
  extractNotesFromScore as extractNotes,
  isNoteActiveForHands as isNoteActiveForHandsShared,
  sourceMeasuresToResetOnEntry,
  nextPlayableMeasure,
  firstPassMeasureIndexes,
  firstPassIndexOf,
  svgNoteheadFor,
  carryOverNoteStates,
  isOrnamentOrGrace,
  isStruck,
  handOfNote,
  handOfStaff,
  isInnerStaff,
} from './noteExtraction.js?v=242794118d92'
import { scrollSystemIntoView, isInFullView, isUnderStickyBars, nextPaint } from './utils.js?v=242794118d92'
import { placeChordFingerings } from './chordFingerings.js?v=242794118d92'
import { arrayBufferToXml, isMusicXml } from './mxlLoader.js?v=242794118d92'
import { stripPlaybackTempoMarks } from './tempoMarks.js?v=242794118d92'
import { recordError } from './errorLog.js?v=242794118d92'
import { tempoRatioAt } from './playbackTiming.js?v=242794118d92'
import { REINFORCEMENT_CLEAN_PASSES } from './reinforcement.js?v=242794118d92'
import { POSITION_EPSILON, beatIndex, beatStartOf, crotchetsPerMinute, excess } from './noteLogAnalysis.js?v=242794118d92'
import { createSteadiness } from './steadiness.js?v=242794118d92'
import { handsKey, handsOfKey } from './hands.js?v=242794118d92'
import { climbOn, isGuided, ladderOf, rungs, startOfTurn, stepOf } from './ladder.js?v=242794118d92'

// The score on the stand: the sheet OSMD holds, and the note model built from
// it. Replaced as a sheet comes in (renderMusicXML) and as it is drawn
// (extractNotesFromScore); what else touches it is the played/active flags the
// matcher keeps on its notes.
const score = {
  osmdInstance: null,
  // One entry per measure, in playing order (noteExtraction.js).
  allNotes: [],
  // Raised by a sheet coming in and lowered by the note-model rebuild that
  // follows it — the one rebuild that starts a session, where every later one
  // only redraws a score already up (see extractNotesFromScore).
  justLoaded: false,
  noteDataByKey: new Map(), // Map<fingeringKey, noteData> for O(1) lookups
  // Map<the key a note used to be filed under, the keys it is filed under now>,
  // built by the same walk that names the notes -- see migrateLegacyFingerings.
  legacyKeyMap: new Map(),
  // The bars whose tempo the catalog changes (tempoRatioAt in playbackTiming.js), set
  // when it answers (setTempi) and put on each bar of the note model as its
  // `tempoRatio`, for strict mode and listening to play it at.
  tempi: [],
}

function applyTempi() {
  for (const bar of score.allNotes) bar.tempoRatio = tempoRatioAt(score.tempi, bar.sourceMeasureIndex)
}

// The played/active marks free play and training leave on the noteheads, by
// the fingering key of the note each head draws. A redraw replaces the
// elements they are painted on, and the note model cannot say what showed: a
// head is shared by every pass over its bar, and each mode clears its own way
// on the way back through a repeat. Kept as they are painted (setMark), the
// marks go back on with repaintNoteMarks(), as strict mode keeps its verdict.
const noteMarks = new Map() // Map<fingeringKey, Set<class>>

// What the player wrote beside the staves — the circled notes and their
// reminders (noteCircles.js) — as boxes in SVG units with the system each is
// on, for the training dots to clear. Handed over at each paint of it, which
// follows every redraw (repaintScore in app.js).
let writtenBoxes = []

// The click rectangles of each bar, by sourceMeasureIndex: a repeated bar is
// drawn once, so the passes must share its rects instead of stacking identical
// ones. One rect per bar, but for a bar split across two systems (see
// barCounter in fingeringKeys.js), which gets one on each.
const measureClickRectangles = new Map()

// Below, down to the attempt: where the player stands in the piece. None of it
// belongs to the drawing, so a score redrawn keeps it (see
// extractNotesFromScore); a score loaded, a mode entered or a run back at the
// top starts it over (resetPlaybackState).

// The measure under the cursor, as a playback index into score.allNotes, and
// the system it is drawn on, which the autoscroll compares the next one's with.
const cursor = {
  measureIndex: 0,
  systemIndex: null,
}

// The source measures a run through the score has played, in free play: what
// tells a repeat being entered, and a run that is complete.
const playedSourceMeasures = new Set()

// MIDI note numbers currently held down by the player
const heldMidiNotes = new Set()

// Clean repetitions that fill a drill's dots: a passage's, in training and in
// reinforcement. A spoiled repetition leaves the dots already filled, and the
// suggestions count a drill the same way (reinforcement.js).
const targetRepeatCount = REINFORCEMENT_CLEAN_PASSES

// Training mode, the passage it works and the dots it fills. Reinforcement is
// training on a list of passages (below), so `on` holds for it too.
const training = {
  on: false,
  // The passage training mode works on, as playback indices. A null end is the
  // shape training has always had and is still the default: the passage is the
  // single measure under the cursor, and filling its dots moves the work one bar
  // down the score. A range picked on the sheet bounds it instead, and a
  // repetition is then one traversal of the whole thing — which is what puts the
  // joins between its measures, and the slurs across them, inside the work.
  start: 0,
  end: null,
  // Inside that passage, the notes owed, when it is a fragment rather than
  // whole bars (fragments.js): { from, until } as timestamps, from inclusive.
  // The notes outside it are no more owed than the other hand's are.
  fragment: null,
  // The clean repetitions banked: the dots filled.
  banked: 0,
  // Whether the traversal of the passage under way is still flawless — one
  // measure's worth of it by default, the whole passage when a range is picked.
  clean: true,
  // Block chords, plaqué: the notes of each beat owed as one (inBlockChords).
  blockChords: false,
}

// Reinforcement: the passages it drills, each worked as a picked training
// passage is — a fragment, or else a bar alone or the two bars of a join — as
// playback indices, with the dots it has banked, and the one whose turn it is.
// They take turns, a dot earned moving the drill on to the next (passTheTurn):
// three clean repetitions in a row only ever showed what the hand had just
// played, and the runs went on stalling where the drill had been clean. Each
// passage now comes back to it cold, the way a run does.
//
// A turn is climbed in steps, the passage's ladder (ladder.js): each hand
// alone before the two, then to the click. Each passage keeps its
// `ladder`, a turn's steps per dot, and its `climb`, where it stands on the
// turn under way; the hands a step is played with are the engine's to set
// (playWith), and `hands` holds those the drill was started with (handsKey),
// which it gives back as it ends.
const reinforcement = {
  on: false,
  passages: [],
  index: 0,
  hands: null,
  // The first repetition of each turn, the one played cold: how many there
  // were and how many came out clean, which the drill reports at its end. A
  // dot earned after three misses says the passage is not there yet.
  firstTries: { played: 0, clean: 0 },
  // Whether the repetition under way is the first of its turn.
  firstTry: false,
}

// Whether the journal's attempt at the measure under the cursor is open
// (onMeasureStarted, onMeasureCompleted). The tracker keeps the attempt itself —
// its clock, its wrong notes, its verdict — and the engine only says when it
// opens and closes. It opens with the first thing played in the measure, in
// every mode: a drill used to open it as the passage came up, and the minutes
// spent looking at a passage before playing a note of it went into the journal
// as practice — nine of them in a session of ten seconds' playing.
const attempt = {
  open: false,
}

// The pace of the traversal under way, its holes and joins (steadiness.js).
// It lives and dies with training.clean: what starts a repetition's verdict
// over starts this over too (startRepetition).
const steadiness = createSteadiness()

// What a drill's ladder weighs a repetition by, besides training.clean: its
// faults as they came — a wrong key, owed by one hand or the other, or a hole
// — which the page says too (attemptVerdict.js).
const repetition = {
  faults: [],
}

// By heart: the notes masked (#score.is-by-heart, styles.css) for the piece
// to be played from memory — a run, a passage, a drill. Where memory fails,
// the bar under the cursor is shown again, a peek: after a blank — BLANK_MS
// with no right note, past when the next one was due at the pace held — or when
// asked for (peek). Wrong keys alone show nothing: two used to, which one slip
// of both hands is, and in the C minor prelude most peeks came within a second
// of the last right note, on a player already finding it again. It stays up
// until the cursor leaves the bar or its repetition is over, spoils the
// repetition as a wrong note does, is told to the page (onPeek) and filed with
// the bar's attempt (onMeasureCompleted): masking the score is the only way the
// app has to witness what was played without it.
const BLANK_MS = 4000
const BY_HEART = 'is-by-heart'
const PEEKED = 'is-peeked'
const byHeart = {
  on: false,
  // The bar shown again, as a playback index, or null.
  peeked: null,
  // The timer of the blank under way, or null.
  blank: null,
}

// The notes each hand got wrong in a go, or missed — a strict run's notes the
// click went past — as the ladder weighs them.
function wrongByHand(faults) {
  const wrong = { right: 0, left: 0 }
  for (const { kind, hand } of faults) if ((kind === 'wrong' || kind === 'missed') && hand) wrong[hand]++
  return wrong
}

// The verdict a traversal leaves on the sheet: LATE on a note that came after
// a hole, as it comes, and FUMBLED, once its bar is over, on each note a wrong
// key was played for. Not as the wrong key comes: the note then turns green
// when the right key is played, which is how the player knows it was taken
// (the flash says the mistake at the time). Nor only once the traversal is
// over: a run is the whole score, and one broken off at bar 6 to go again —
// what a lesson does with a passage — showed none of its wrong notes, nor the
// hesitations that went with them, which steadiness.js leaves to the wrong
// note. Unlike the played marks the verdict outlives the traversal, the run's
// end and the beat before a repetition starts over included — what went wrong
// is what the player looks at before going again — and goes, all of it, with
// the first note of the next traversal: left up through it, the last
// repetition's marks ahead of the player read as faults of the one under way.
// A repeat is the same thing inside a traversal: the bars it plays again lose
// theirs with the played marks. Strict mode, whose own verdict has the same
// colours, puts it away (clearVerdictMarks).
const LATE = 'late-note'
const FUMBLED = 'fumbled-note'
const VERDICT_MARKS = [LATE, FUMBLED]

// The notes a wrong key was played for in the bar under way, for FUMBLED once
// it is over.
const fumbled = new Set()

// Padding around measure notes for clickable area
const MEASURE_CLICK_PADDING = 15

// Delay in ms before resetting measure progress in training mode
const TRAINING_RESET_DELAY_MS = 200

// The beat a finished measure — or a finished run — holds the sheet for before
// clearing it, so the last notes played can be seen lit. At most one is ever in
// flight, and the work waiting at the end of it belongs to the state that armed
// it: whatever the engine was working on then. Change what it is working on and
// the beat is dropped, because firing it would land its cursor, its dots or its
// whole-score clear on top of whatever came next. Reinforcement is one click
// away in the header the moment a piece is finished, which is how that used to
// happen: the clear of the finished run wiped the drill just armed over it,
// leaving plain training mode on measure 1 for good.
let pendingBeat = null

function afterTheBeat(fn) {
  clearTimeout(pendingBeat)
  pendingBeat = setTimeout(fn, TRAINING_RESET_DELAY_MS)
}

// The end of the score, the run finished or not: a beat later the cursor is
// back at the top, and the page is told.
function backToTheTopAfterTheBeat() {
  afterTheBeat(() => {
    resetProgress()
    callbacks.onBackToTop?.()
  })
}

function dropPendingBeat() {
  clearTimeout(pendingBeat)
  pendingBeat = null
}

// A mistake used to leave no trace at all: the repetition was silently spoiled
// and the player, seeing the dot refuse to fill, had no way to know a stray key
// had counted as an extra note. The notehead they owed lights up for a moment
// instead. The duration lives in the stylesheet, next to the colour, and the
// end of the animation takes the class back off; the reset paths clear it too,
// alongside the played/active classes, in case no animation ever ran.
function flashWrongNote(noteData) {
  const notehead = svgNotehead(noteData)
  if (!notehead || notehead.classList.contains('wrong-note')) return

  notehead.classList.add('wrong-note')
  notehead.addEventListener('animationend', () => notehead.classList.remove('wrong-note'), {
    once: true,
  })
}

let callbacks = {
  onScoreCompleted: null,
  onTrainingComplete: null,
  onMeasureStarted: null,
  onMeasureCompleted: null,
  onWrongNote: null,
  onPlaythroughRestart: null,
  onReinforcementComplete: null,
  onBackToTop: null,
  // Whether the passage under way suits block chords, whether its stalls call
  // for them, and whether they are on (sayBlockChords).
  onBlockChords: null,
  // A join between two bars, or a hole, judged (steadiness.js): `entry` and
  // `hole` say which, `ratio` how long the interval was against the pace;
  // `joined` says a bar was just entered from the one before.
  onIntervalJudged: null,
  // Return true from this callback to bypass the default jumpToMeasure
  // (strict mode uses it to set its start point instead).
  onMeasureClicked: null,
  // Where a drill stands on its ladder (sayLadder), or null once it is over.
  onLadder: null,
  // The engine changed the hands played, { right, left }: a step of the ladder
  // taken with one hand, or a drill giving back those it was started with.
  onHandsChanged: null,
  // A repetition of the training passage is over: { clean, faults }, what it
  // came to (attemptVerdict.js). And the first note of the next one, which
  // puts that verdict behind the player.
  onAttemptJudged: null,
  onAttemptStarted: null,
  // The passage under work and its dots, for the band: { from, to } as bars
  // (sourceMeasureIndex), { banked, clean, target } as repeatIndicatorClass
  // reads them. Null outside training.
  onPassage: null,
  // By heart, a bar shown again (peek): its playback index.
  onPeek: null,
  // Whether the page is asking for notes, which a blank by heart is only a
  // blank in: not while the piece is listened to, nor in the background.
  askingForNotes: null,
}

// The hands played: those ticked, or in a drill those its step asks for
// (playWith). Both by default.
let activeHands = { right: true, left: true }

export function initMusicXML() {
  return {
    loadMusicXML,
    renderScore,
    relayoutScore: () => renderScore({ reextract: false }),
    renderMusicXML,
    activateNote,
    hearNote,
    deactivateNote,
    due,
    setCallbacks,
    clearVerdictMarks,
    setByHeart,
    peek,
    setActiveHands: (hands) => {
      activeHands = { ...activeHands, ...hands }
      fadeHandsLeftOut()
      steadiness.discard()
      // The measure under way starts over with the new hands: a hand ticked
      // back would otherwise owe every note it missed since the downbeat, the
      // other hand's already green and unplayable again.
      resetNotesFromIndex(cursor.measureIndex, cursor.measureIndex)
      // Dropping a hand can leave the cursor on a measure only that hand plays:
      // it moves on to the next one the hands left play. When the rest of the
      // score has none — a single staff is all right hand — it stays put rather
      // than park on the last measure, where it stayed once the hand came back
      // (feedback 65538ec6).
      const landing = nextPlayable(cursor.measureIndex)
      if (landing !== cursor.measureIndex && landing < score.allNotes.length) {
        moveCursor(landing)
        updateMeasureCursor()
      }
      // What the hands left play may not suit block chords: off, and the
      // passage from its top, as switching them off by hand does — a
      // traversal begun in chords must not bank a dot as written.
      const wasOn = training.blockChords
      sayBlockChords()
      if (wasOn && !training.blockChords) restartPassage()
    },
    // Block chords on or off (inBlockChords). The repetition under way starts
    // over from the top of its passage, its notes owed another way; the dots
    // stay.
    setBlockChords: (on) => {
      training.blockChords = on
      if (training.on) restartPassage()
      sayBlockChords()
    },
    getOsmdInstance: () => score.osmdInstance,
    getAllNotes: () => score.allNotes,
    keepDotsClearOf: (boxes) => {
      writtenBoxes = boxes
    },
    repaintNoteMarks,
    getOwedGroup: owedGroup,
    // The name the catalog gives the score (app.js), put over what the file
    // says of itself for the sheet's next draw. A label the catalog leaves
    // empty goes, with whatever the file's credits had put in it.
    nameSheet: ({ title, subtitle, composer, arranger }) => {
      const sheet = score.osmdInstance?.Sheet
      if (!sheet) return
      sheet.TitleString = title
      sheet.ComposerString = composer
      if (subtitle) sheet.SubtitleString = subtitle
      else sheet.Subtitle = undefined
      // Drawn at the top left, where OSMD puts a lyricist: it has no place
      // for an arranger.
      if (arranger) sheet.LyricistString = `Arr. ${arranger}`
      else sheet.Lyricist = undefined
    },
    // The catalog's tempo changes (app.js), on the model as it stands and on
    // every rebuild of it.
    setTempi: (tempi) => {
      score.tempi = tempi
      applyTempi()
    },
    getScoreMetadata: () => ({
      title: score.osmdInstance?.Sheet?.Title?.text || null,
      composer: score.osmdInstance?.Sheet?.Composer?.text || null,
      totalMeasures: new Set(score.allNotes.map((m) => m.sourceMeasureIndex)).size,
    }),
    getTrainingState: () => ({
      trainingMode: training.on,
      currentMeasureIndex: cursor.measureIndex,
      repeatCount: training.banked,
      targetRepeatCount,
    }),
    scrollToMeasure,
    passageStaysPut,
    // The training cursor and repeat dots live in the SVG, so a redraw takes
    // them with it. No-op outside training mode.
    updateMeasureCursor,
    setTrainingMode: (enabled) => {
      training.on = enabled
      training.banked = 0
      startRepetition()
      resetProgress()

      if (enabled) {
        updateMeasureCursor()
      } else {
        clearMeasureClasses('selected', 'training-range')
        clearFragmentShade()
        document.getElementById('repeat-indicators')?.remove()
      }
      sayBlockChords()
    },
    // The passage to work: from `start` to `end` inclusive, or — with `end`
    // null — the single measure at `start`, the work then moving on down the
    // score bar by bar. Either way it starts from the top of the passage with
    // no dot banked, so picking one is always a fresh count of three.
    setTrainingRange: (start, end = null) => {
      dropPendingBeat()
      setPassage(start, end)
      // Closing a passage on its second click leaves the cursor where the first
      // one already put it. The dots still start over, but none of
      // jumpToMeasure's score-wide clearing is owed for shading a few bars.
      if (training.start === cursor.measureIndex) {
        resetMeasureProgress()
        updateMeasureCursor()
      } else {
        jumpToMeasure(training.start)
      }
      // The normalised pair, so the page can show the passage the engine is
      // actually working rather than the raw indices it clicked.
      return { start: training.start, end: training.end }
    },
    // Marks where a strict run starts — or, for a looped passage with an end,
    // shades the measures it covers up to `endIndex` (inclusive), which says
    // where it starts as well. Null clears both.
    markStrictRange: (startIndex, endIndex = null) => {
      clearMeasureClasses('strict-start', 'strict-range')
      if (startIndex == null) return
      if (endIndex == null) {
        markMeasure(startIndex, 'strict-start')
        return
      }
      paintMeasureRange('strict-range', startIndex, endIndex)
    },
    getNoteDataByKey: () => score.noteDataByKey,
    getLegacyFingeringKeyMap: () => score.legacyKeyMap,
    svgNote,
    graphicalMeasureForNote,
    // `items` as the page offers them: fragments, { from, until } as source
    // bars and positions (fragmentSuggestions.js). `bpm` is the tempo the
    // player works the piece at, if they have set one (strict mode's).
    setReinforcementMode: (items, { bpm = null } = {}) => {
      // In the order of the score, which each round of turns goes down once.
      // Each with its ladder: both hands are taken apart only where the
      // passage has notes for both, and the click is at `bpm`, or else at
      // the pace the runs held there (`pace`, fragments.js), where they said
      // one.
      const hands = handsKey(activeHands)
      const passages = (items ?? [])
        .flatMap((item) => {
          const passage = reinforcementPassage(item)
          if (!passage) return []
          const click = bpm ?? (item.pace && crotchetsPerMinute(item.pace))
          const ladder = ladderOf({ hands, twoHanded: handsPlaying(passage).size > 1, bpm: click, turns: targetRepeatCount })
          return [{ ...passage, stalledAtBarLine: item.stalledAtBarLine, banked: 0, ladder, climb: startOfTurn() }]
        })
        .sort((a, b) => a.fragment.from - b.fragment.from)
      if (passages.length === 0) return

      // From a clean sheet, as setTrainingMode starts from one — which also
      // puts away any passage the player had picked: reinforcement brings its
      // own, one at a time.
      resetProgress()
      reinforcement.on = true
      reinforcement.hands = hands
      reinforcement.passages = passages
      training.on = true
      startReinforcementPassage()
    },
    // The run a drill's step to the click asks for, for strict mode's engine
    // to play (app.js): the passage's bars, where in the first of them it
    // starts and the notes of them it owes, the tempo. Null on any other step:
    // the notes played there are this engine's.
    clickRun: () => {
      const click = reinforcement.on && stepUnderway()?.click
      if (!click) return null
      const from = Math.max(0, training.fragment.from - training.start)
      return { start: training.start, end: training.end, from, bpm: click, owes: inFragment }
    },
    judgeClickRun,
  }
}

// The drill is over, finished or left: nothing of it is kept, and the page
// hears of it — the hands it was started with are given back (onHandsChanged),
// and it stands on no ladder (onLadder).
function endReinforcement() {
  const { on, hands } = reinforcement
  reinforcement.on = false
  reinforcement.passages = []
  reinforcement.index = 0
  reinforcement.hands = null
  reinforcement.firstTries = { played: 0, clean: 0 }
  reinforcement.firstTry = false
  training.fragment = null
  if (!on) return
  // A drill left on a step for one hand gives the other back.
  playWith(hands)
  callbacks.onLadder?.(null)
}

// The hands a step of the ladder is played with (handsKey) — or those a drill
// gives back as it ends — put in place of the ones ticked, and the page told
// so that its boxes, the journal and the note log follow (onHandsChanged).
function playWith(hands) {
  if (hands === handsKey(activeHands)) return
  activeHands = handsOfKey(hands)
  fadeHandsLeftOut()
  callbacks.onHandsChanged?.({ ...activeHands })
}

// The hands with a note in a drill passage.
function handsPlaying({ start, end, fragment }) {
  const hands = new Set()
  for (const { notes } of score.allNotes.slice(start, end + 1)) {
    for (const noteData of notes) if (isWithin(noteData, fragment)) hands.add(handOfNote(noteData))
  }
  return hands
}

// Tells the page where the drill stands (onLadder): which passage of how many,
// the steps of its ladder with those behind it and the one under way
// (rungs), the step being played and the tempo it is clicked at, if any, and
// what the last goes call for. `down` says the step under way was stepped
// down to, and to what: one hand, 'right' or 'left', or a 'slower' click.
// `guided` is false for a ladder with nothing to show: a clean repetition a
// turn.
function sayLadder() {
  const { passages, index } = reinforcement
  const { ladder, banked, climb } = passages[index]
  const { kind, click } = stepUnderway()
  callbacks.onLadder?.({
    passage: index + 1,
    passages: passages.length,
    guided: isGuided(ladder),
    steps: rungs(ladder, banked, climb),
    kind,
    click,
    down: climb.detour?.kind ?? null,
    hint: climb.hint,
  })
}

// The bars a fragment is drilled in, and what of them: from the first pass of
// the bar it starts in to the first pass of the bar it ends in, however many
// bars fragments that touch were merged over (fragments.js). Those passes must
// follow one another for it to reach back — one that would reach back over a
// repeat starts on its last bar's downbeat instead.
function reinforcementPassage({ from, until }) {
  const end = firstPassIndexOf(score.allNotes, until.bar)
  if (end < 0) return null
  const start = firstPassIndexOf(score.allNotes, from.bar)
  if (end - start === until.bar - from.bar) return { start, end, fragment: { from: start + from.position, until: end + until.position } }
  return { start: end, end, fragment: { from: end, until: end + until.position } }
}

// The passage training works on, normalised against the active hands: a
// passage whose first bar the one ticked hand rests through starts where that
// hand actually plays, and never after its own end.
// The fragment first: where the passage can start is where it owes a note,
// and with the last fragment still in place, a drill moving on from one to the
// next found nothing owed in its new bars and started at the end of the score.
function setPassage(start, end, fragment = null) {
  training.fragment = fragment
  training.start = cursorMeasureFor(start)
  training.end = end == null ? null : Math.max(training.start, end)
}

// The passage whose turn it is comes up, on the first step of that turn
// (startStep). The one whose turn it takes, `leaving`, goes dark; the bars
// between, which the drill never lit, are left as they are. A turn of one
// step is the passage as the drill asks for it, played cold: its first try
// says whether it is learnt (reinforcement.firstTries), which one that starts
// with a hand alone does not.
function startReinforcementPassage(leaving = null) {
  const { ladder, banked } = reinforcement.passages[reinforcement.index]
  if (leaving) resetNotesFromIndex(leaving.start, leaving.end)
  reinforcement.firstTry = ladder[banked].length === 1
  startStep()
}

// The step of its ladder the drill is on, or null outside one — and for the
// beat a passage with its last dot stays up.
function stepUnderway() {
  const passage = reinforcement.passages[reinforcement.index]
  const steps = passage?.ladder[passage.banked]
  return steps ? stepOf(steps, passage.climb) : null
}

// The step the passage stands on, set up to be played: its hands, then the
// passage under them — where it starts depends on which hands play — from its
// first bar, with the dots of the turns behind it. The page is brought to that
// bar: the passage may be anywhere in the score, and the step before, played
// with other hands, may have ended a system further down.
function startStep() {
  const { start, end, fragment, banked } = reinforcement.passages[reinforcement.index]
  playWith(stepUnderway().hands)
  setPassage(start, end, fragment)
  // Dark from its first bar: the hands of the step before may have come in a
  // bar earlier than these do, which the jump would leave lit.
  resetNotesFromIndex(start, training.start - 1)
  jumpToMeasure(training.start, training.end)
  training.banked = banked
  updateRepeatIndicators()
  sayLadder()
  scrollToMeasure(training.start)
}

// A go at the drill passage is over, { clean, faults }: where that leaves it on
// its ladder (climbOn). Says whether the turn's last step was passed, which is
// what fills its dot.
function climbTheLadder({ clean, faults }) {
  const passage = reinforcement.passages[reinforcement.index]
  const { climb, earned } = climbOn(passage.ladder[passage.banked], passage.climb, { clean, wrong: wrongByHand(faults) })
  passage.climb = climb
  // A dot earned moves the drill on, which says where it stands then.
  if (!earned) sayLadder()
  return earned
}

// A run of a step to the click is over, { clean, faults }, played by strict
// mode's engine (clickRun): said to the page, then climbed on as a repetition
// is — the passage set up again only where the step it stands on next is
// played with other hands, or the turn passes. Answers whether the next go is
// another run to the click of this passage, which the page's loop goes on to.
function judgeClickRun(go) {
  callbacks.onAttemptJudged?.(go)
  const earned = climbTheLadder(go)
  spendFirstTry(earned)
  if (earned) {
    training.banked++
    updateRepeatIndicators()
    if (passTheTurn()) return false
  }
  if (stepUnderway().hands !== handsKey(activeHands)) startStep()
  return Boolean(stepUnderway().click)
}

// The turn's first go, played cold, counted (firstTries) — but for one in block
// chords, which spends it without saying anything of the passage as written.
function spendFirstTry(earned, asWritten = true) {
  if (!reinforcement.firstTry) return
  reinforcement.firstTry = false
  if (!asWritten) return
  reinforcement.firstTries.played++
  if (earned) reinforcement.firstTries.clean++
}

// Whose turn it is once the passage at `index` has earned a dot, `banked`
// listing the dots of each: the next one round the list with dots still to
// fill — `index` itself when it is alone or the last one left — or null once
// every one has `target`.
export function nextTurn(banked, index, target) {
  for (let k = 1; k <= banked.length; k++) {
    const turn = (index + k) % banked.length
    if (banked[turn] < target) return turn
  }
  return null
}

// A dot earned ends the passage's turn (nextTurn): on to the next one, a beat
// later, or the drill is over. False when the turn comes back to the passage
// under way, which starts over in place as a spoiled repetition does.
function passTheTurn() {
  const { passages, index } = reinforcement
  const leaving = passages[index]
  leaving.banked = training.banked
  const turn = nextTurn(passages.map((p) => p.banked), index, targetRepeatCount)
  if (turn === index) {
    sayLadder()
    return false
  }
  if (turn === null) {
    const { firstTries } = reinforcement
    endReinforcement()
    callbacks.onReinforcementComplete?.(firstTries)
  } else {
    reinforcement.index = turn
    afterTheBeat(() => startReinforcementPassage(leaving))
  }
  return true
}

// Back to the default passage: the single measure under the cursor, the work
// walking on down the score from there.
function resetTrainingRange() {
  training.start = 0
  training.end = null
  training.fragment = null
}

// The passage under work: playback indices, inclusive. `bounded` says the
// player picked it, so finishing it leaves it on the stand; unbounded, the
// passage is the measure under the cursor and finishing walks on down the score.
function trainingPassage() {
  if (training.end == null) return { first: cursor.measureIndex, last: cursor.measureIndex, bounded: false }
  return { first: training.start, last: training.end, bounded: true }
}

// What finishing the measure under the cursor does in training mode. A
// repetition is one traversal of the passage — `first` to `last`, which are the
// same measure until the player picks a range — and only a flawless traversal
// banks a dot. `next` is the measure the cursor would move to, already resolved
// against the active hands.
//
// Written apart from the engine because this is the whole of the rule: a single
// measure is the passage of length one, so the behaviour training has always
// had falls out of it rather than sitting beside it as a second case.
// A traversal of a passage runs on while the measure next is still in it.
export const staysInPassage = (next, last) => next <= last

export function trainingStep({ next, first, last, bounded, banked, target, clean, measureCount }) {
  // Still inside the passage: the traversal carries on into the next measure
  // with the dots — and the wrong note two bars back — untouched. `next` is
  // always past `index`, so a one-measure passage never takes this branch.
  if (staysInPassage(next, last)) return { action: 'step', to: next, banked }

  // The traversal is over. `banked` is what the dots should show for it —
  // emptying them is the move's business, a pause later, so that the dot just
  // earned fills where the player can see it.
  const filled = clean ? banked + 1 : banked
  // Short of the target, the passage starts again.
  if (filled < target) return { action: 'restart', to: first, banked: filled }
  // Every dot filled. A picked passage is done and stays on the stand for
  // another go; an unpicked one moves the work one measure down the score, and
  // ends with the score itself.
  if (bounded) return { action: 'passageDone', to: first, banked: filled }
  if (next >= measureCount) return { action: 'scoreDone', banked: filled }
  return { action: 'advance', to: next, banked: filled }
}

function setCallbacks(cbs) {
  callbacks = { ...callbacks, ...cbs }
}

// A note the player owes: one of the hands ticked, inside the fragment drilled
// when there is one (training.fragment) — and, in block chords, one a key
// strikes. A chord takes no ornament, so an ornamented note is left out of its
// beat's, which spares the trill handling below a time it would misread.
function isNoteOwed(noteData) {
  return owes(noteData, inBlockChords())
}

// Passed to filters as it is, isNoteOwed takes nothing but the note: what
// block chords would owe is asked here (passageBeats).
function owes(noteData, blockChords) {
  return (
    isNoteActiveForHandsShared(noteData, activeHands) &&
    inFragment(noteData) &&
    (!blockChords || isStruck(noteData))
  )
}

// Block chords — plaqué, which only training has: each beat struck as one
// chord, every note of it held down at once, where the beat starts. The hand
// takes the shape the beat needs in one go, and at the bar line it has to know
// the next one: where a run stalls once the downbeat is down, the hand looking
// for where to go (BWV 847, October 2026). A rehearsal of the passage, not the
// passage: it fills no dot, and the dots are earned playing it as written.
const inBlockChords = () => training.on && training.blockChords

// Whether notes can be struck as block chords, given as the pitches each hand
// plays in each beat — [[right…], [left…]] per beat: every beat held under
// each hand at once, an octave at most, and every beat a figure that comes
// back to a note it played, the broken chord plaquer is for. Not a line, which
// has no chord to find, nor a leap past the octave, which no hand holds and
// which block chords would only turn into a stretch, nor a single beat, which
// has no next position to go to.
const OCTAVE = 12
export function suitsBlockChords(beats) {
  return (
    beats.length > 1 &&
    beats.every((hands) => {
      const played = hands.filter((pitches) => pitches.length > 0)
      return (
        played.every((pitches) => Math.max(...pitches) - Math.min(...pitches) <= OCTAVE) &&
        played.some((pitches) => new Set(pitches).size < pitches.length)
      )
    })
  )
}

// The passage under way as suitsBlockChords takes it: the notes it would owe
// in block chords, by beat and hand.
function passageBeats() {
  const { first, last } = trainingPassage()
  const beats = new Map()
  for (const measure of score.allNotes.slice(first, last + 1)) {
    for (const noteData of measure.notes) {
      if (!owes(noteData, true)) continue
      const at = beatStampOf(noteData, measure)
      if (!beats.has(at)) beats.set(at, { right: [], left: [] })
      beats.get(at)[handOfNote(noteData)].push(noteData.midiNumber)
    }
  }
  return [...beats.values()].map(Object.values)
}

// Tells the page what it shows of block chords (onBlockChords): `fit`, the
// passage under way suits them — the 🎹 button is offered on it alone, and
// they go off on one that does not; `advised`, they are off on a drill
// passage whose runs stalled at the bar line, where they help the hand find
// its next position — on the steps that play it with the hands those runs
// did, not on one taken with a hand alone; and whether they are on. Called
// wherever the passage or the hands may have changed, before the attempt
// there is opened, so that it is filed as played (startAttempt).
function sayBlockChords() {
  const fit = training.on && cursor.measureIndex < score.allNotes.length && suitsBlockChords(passageBeats())
  if (!fit) training.blockChords = false
  const stalled = !!reinforcement.passages[reinforcement.index]?.stalledAtBarLine
  const asTheRuns = stepUnderway()?.hands === reinforcement.hands
  const advised = fit && !training.blockChords && stalled && asTheRuns
  callbacks.onBlockChords?.({ fit, advised, on: training.blockChords })
}

// The repetition under way starts over from the top of its passage, the dots
// as they are: what block chords switched on or off do.
function restartPassage() {
  dropPendingBeat()
  const { first } = trainingPassage()
  moveTrainingCursorTo(first, { keepRepeats: true, clearFrom: first })
}

// Where block chords strike a note of `measure`: the start of its beat.
const beatStampOf = (noteData, { measureIndex, beat }) => measureIndex + beatStartOf(noteData.timestamp - measureIndex, beat)

// Where a note of `measure` is owed: at its timestamp, or in block chords at
// the start of its beat, with the rest of the beat.
function stampOf(noteData, measure) {
  return inBlockChords() ? beatStampOf(noteData, measure) : noteData.timestamp
}

// Only training drills a fragment: free play or strict mode, left to from a
// drill, owe the whole score again.
function inFragment(noteData) {
  const { fragment } = training
  return !training.on || !fragment || isWithin(noteData, fragment)
}

// Whether a note falls in a fragment, { from, until } as timestamps.
const isWithin = ({ timestamp }, { from, until }) =>
  timestamp >= from - POSITION_EPSILON && timestamp < until - POSITION_EPSILON

function nextPlayable(from) {
  return nextPlayableMeasure(score.allNotes, from, activeHands, isNoteOwed)
}

// Where the cursor goes when it has to be somewhere: the last measure when the
// rest of the score has nothing for the active hands.
function cursorMeasureFor(from) {
  return Math.min(nextPlayable(from), Math.max(score.allNotes.length - 1, 0))
}

// True when the cursor sits where a run through the whole score begins. Not
// always its first measure: with one hand unticked, a score can open on a bar
// that hand rests through, and the run starts after it.
function atScoreStart() {
  return cursor.measureIndex === cursorMeasureFor(0)
}

// Callers must have `score.allNotes` for the current score in place: the
// cursor is placed on the first measure the active hands play, which reads them.
function resetPlaybackState() {
  training.banked = 0
  startRepetition()
  cursor.systemIndex = null
  heldMidiNotes.clear()
  playedSourceMeasures.clear()
  // Ahead of the cursor, which goes to the first bar the hands play: a drill
  // gives back the hands it was started with, and its fragment with them.
  endReinforcement()
  resetTrainingRange()
  moveCursor(cursorMeasureFor(0))
  attempt.open = false
}

// Throws when the file is no score OSMD can read, for the page to say so —
// flagged `notMusicXml` when it is not MusicXML at all. Handles both plain
// MusicXML (.xml/.musicxml) and zipped .mxl archives.
async function loadMusicXML(file) {
  const xmlContent = await arrayBufferToXml(await file.arrayBuffer())
  if (!isMusicXml(xmlContent)) throw Object.assign(new Error('Not a MusicXML file'), { notMusicXml: true })
  await renderMusicXML(xmlContent)
}

// OSMD engraves the title block into the SVG at a size fixed in its own units
// (1 unit = 10px), so it never answers to the viewport: 40px of title is a tenth
// of a 1280px window and a third of a 390px phone, above 148px of header before
// the first staff. Scale the block with the container instead — but per rule,
// with its own floor: at the factor that brings the title down to a sensible 20px,
// the composer and arranger land on 10px, which is not readable.
//
// The font is not ours to change: OSMD exposes a single DefaultFontFamily,
// which also draws dynamics, tempo marks and directions — all of which want the
// serif they have. Size is the only lever, and it is the one that was wrong.
const TITLE_RULES = {
  // rule:              [full size, floor]
  SheetTitleHeight:     [4.0, 2.0],
  SheetSubtitleHeight:  [2.0, 1.4],
  SheetComposerHeight:  [2.0, 1.4],
  SheetAuthorHeight:    [2.0, 1.4],
  TitleTopDistance:     [5.0, 2.0],
}
// The width at which the title is engraved at its full, OSMD-default size.
const FULL_TITLE_WIDTH = 900

// Called before every render, never only on the way down: the rules are a
// property of the OSMD instance and persist between renders, so a phone turned
// to landscape has to grow the title back as well as shrink it.
function scaleTitleBlock() {
  const width = document.getElementById('score')?.clientWidth || FULL_TITLE_WIDTH
  const scale = Math.min(1, width / FULL_TITLE_WIDTH)
  for (const [rule, [full, floor]] of Object.entries(TITLE_RULES)) {
    score.osmdInstance.rules[rule] = Math.max(floor, full * scale)
  }
}

// `reextract: false` re-draws at the container's current width without rebuilding
// the note model — nothing about the sheet changed, only the width it is laid out
// to. Either way the session is kept (see extractNotesFromScore) and the SVG
// elements are new, so the caller repaints the marks (app.js does it in
// repaintScore).
// `rebuild: true` is for a change to the sheet itself, a fingering entered or
// cleared: OSMD builds VexFlow's notes only with its graphic -- at load, or here
// -- and a grace note's fingering is part of its VexFlow note. About 15% on a
// render.
// `afterDraw` runs between the draw and the indexing, and is how the initial
// load gets the score on screen sooner: the fresh SVG is in the DOM once
// render() returns, but nothing is painted until the task ends, and indexing is
// a long task of its own — so the loader hands the frame back there. Re-renders
// pass nothing and stay synchronous throughout: they already have a score up,
// and an intermediate paint would only make it flicker. Keeping it a parameter
// rather than exporting the two halves means no caller can leave a score drawn
// but un-indexed (no score.allNotes, no measure click handlers).
async function renderScore({ reextract = true, rebuild = false, afterDraw = null } = {}) {
  if (!score.osmdInstance) return
  if (rebuild) score.osmdInstance.updateGraphic()
  placeChordFingerings(score.osmdInstance.Sheet.SourceMeasures)
  scaleTitleBlock()
  score.osmdInstance.render()
  fixUpInvisibleNotes()
  fadeHandsLeftOut()
  if (afterDraw) await afterDraw()
  // Must precede setupMeasureClickHandlers, which reads score.allNotes.
  if (reextract) extractNotesFromScore()
  setupMeasureClickHandlers()
}

// The staves of a hand left out, faded: the hand being worked stands out, and
// the other stays there to be read. A staff is faded whole -- its notes,
// fingerings, slurs, pedals -- since OSMD draws all of it into the staff's
// group, and that group is reached through a measure on it. A middle staff
// holds both hands (handOfStaff) and stays as it is.
function fadeHandsLeftOut() {
  const { Sheet, graphic } = score.osmdInstance ?? {}
  if (!graphic) return
  for (const system of graphic.musicPages.flatMap((page) => page.MusicSystems)) {
    for (const line of system.StaffLines) {
      const hand = handOfStaff(Sheet.Staves.indexOf(line.ParentStaff), isInnerStaff(line.ParentStaff))
      const leftOut = hand !== null && !activeHands[hand]
      line.Measures[0]?.getSVGGElement()?.closest('.osmd-staffline')?.classList.toggle('pt-hand-left-out', leftOut)
    }
  }
}

// An invisible notehead still captures clicks. OSMD renders a note the score hides with
// print-object="no" with a fully transparent fill rather than removing it, to preserve layout,
// and its VexFlow patch tags the note/notehead groups with pointer-events="bounding-box", so they
// intercept clicks over their whole box (fill ignored) and steal them from the real note drawn
// underneath — e.g. the realized gruppetto written alongside the turn symbol in the Pathétique 2nd
// movement. We skip these notes during extraction, so they have no fingering entry and a click on
// them silently does nothing. Clearing the attribute on the group and its tagged descendants lets
// the click fall through to the visible note below.
function fixUpInvisibleNotes() {
  for (const measure of score.osmdInstance.Sheet.SourceMeasures) {
    for (const container of measure.verticalSourceStaffEntryContainers || []) {
      for (const staffEntry of container.staffEntries || []) {
        for (const voiceEntry of staffEntry?.voiceEntries || []) {
          for (const note of voiceEntry.notes || []) {
            if (note.PrintObject !== false) continue
            const group = score.osmdInstance.rules.GNote(note)?.getSVGGElement?.()
            if (!group) continue
            group.setAttribute('pointer-events', 'none')
            group.querySelectorAll('[pointer-events]').forEach((el) => el.setAttribute('pointer-events', 'none'))
          }
        }
      }
    }
  }
}

// A sheet OSMD cannot read throws, for the caller to say so: swallowed here,
// the page carried on without a score, and only reached its error card
// through the TypeError that the missing sheet caused further down.
async function renderMusicXML(xmlContent) {
  const osmd = await loadSheet(document.getElementById('score'), xmlContent)
  score.osmdInstance = osmd
  window.osmdInstance = osmd
  score.justLoaded = true
}

// A sheet read into an OSMD of its own the way the page reads its score, into
// `container`, `options` added to the page's: the score itself, and the
// extracts of the About window (scoreExcerpt.js).
export async function loadSheet(container, xml, options = {}) {
  const osmd = new opensheetmusicdisplay.OpenSheetMusicDisplay(container, {
    drawPartNames: false,
    // OSMD's autoResize re-renders behind our back, and the fresh SVG carries
    // none of the played/active notehead classes — so any window resize
    // silently wiped the player's progress (and left measureClickRectangles
    // pointing at detached nodes). We drive the re-layout ourselves instead,
    // see handleViewportResize() in app.js.
    autoResize: false,
    ...options,
  })
  osmd.rules.MetronomeMarkYShift = -2.8
  await osmd.load(xml)
  stripPlaybackTempoMarks(osmd.Sheet.SourceMeasures)
  return osmd
}

// Rebuilds the note model from the sheet OSMD holds — for a score just loaded,
// and again whenever one already up is redrawn from a sheet that changed under
// it (a fingering added or removed). Only the first starts a session: where the
// player stands in the piece is not a property of the drawing, so the training
// cursor, the repetitions banked, the reinforcement queue and the measures
// already played survive a rebuild. Entering a fingering used to wipe all of
// it, purple overlay and all. The per-note played/active flags are the one
// thing that cannot simply stay put — they live on the noteData objects the
// rebuild throws away — so they are carried over from the outgoing model,
// which extractNotes() leaves untouched.
function extractNotesFromScore() {
  const outgoingNotes = score.justLoaded ? null : score.allNotes
  score.justLoaded = false

  const result = extractNotes(score.osmdInstance)
  score.allNotes = result.allNotes
  applyTempi()
  score.legacyKeyMap = result.legacyKeyMap
  if (outgoingNotes) {
    carryOverNoteStates(outgoingNotes, score.allNotes)
  } else {
    training.on = false
    noteMarks.clear()
    resetPlaybackState()
  }
  // Build fingeringKey -> noteData map for O(1) lookups.
  // Ornament expansions create multiple notes with the same fingeringKey but noteheadIndex=-1.
  // Prefer entries with a valid noteheadIndex so fingering click handlers can match SVG noteheads.
  score.noteDataByKey.clear()
  for (const { notes } of score.allNotes) {
    for (const noteData of notes) {
      if (!score.noteDataByKey.has(noteData.fingeringKey) || noteData.noteheadIndex >= 0) {
        score.noteDataByKey.set(noteData.fingeringKey, noteData)
      }
    }
  }
}

// Clears the measure under the cursor for another go at it. `keepRepeats` holds
// the dots already banked; `keepRepetition` says the traversal under way runs on
// into this measure — a step inside a passage rather than a fresh pass over it,
// so a wrong note two bars back still counts against it. `notesCleared` is for
// a caller that has just wiped a range reaching this measure: walking its
// noteheads again is a second DOM query per note for no change.
function resetMeasureProgress({ keepRepeats = false, keepRepetition = false, notesCleared = false } = {}) {
  if (cursor.measureIndex >= score.allNotes.length) return

  if (!notesCleared) resetNotesFromIndex(cursor.measureIndex, cursor.measureIndex)
  // A traversal running on into a bar finds a verdict there only if it has been
  // through it already, on the way round a repeat.
  if (keepRepetition) clearVerdictMarks(score.allNotes[cursor.measureIndex].notes)

  if (!keepRepeats) training.banked = 0
  if (!keepRepetition) startRepetition()

  sayBlockChords()
  attempt.open = false
}

// Opens the journal's attempt at a measure (onMeasureStarted): `partial` when
// a fragment leaves out notes of it the hands would otherwise owe, or when it
// is played in block chords, so that it says nothing of the bar as written.
function startAttempt(measureData) {
  attempt.open = true
  const partial = inBlockChords() || measureData.notes.some((n) => isNoteActiveForHandsShared(n, activeHands) && !inFragment(n))
  callbacks.onMeasureStarted?.(measureData.sourceMeasureIndex, atScoreStart(), { partial })
}

// Takes the marks off the noteheads of one source measure, for a measure played
// again on a repeat (voltas).
function resetSourceMeasureVisualState(sourceMeasureIndex) {
  for (const measureData of score.allNotes) {
    if (measureData.sourceMeasureIndex !== sourceMeasureIndex) continue
    for (const noteData of measureData.notes) clearMarks(noteData)
    clearVerdictMarks(measureData.notes)
  }
}

function updateMeasureCursor() {
  if (!score.osmdInstance) return

  document.getElementById('repeat-indicators')?.remove()

  if (!training.on || cursor.measureIndex >= score.allNotes.length) return

  clearMeasureClasses('selected', 'training-range')
  clearFragmentShade()

  // A picked passage is shaded whole, the measure under the cursor more
  // strongly — the same two-tone reading as strict mode's loop, so what is
  // being worked and where the player is in it are both visible at a glance.
  // Nothing to shade when the passage is just the cursor: `selected` says it.
  // A fragment is shaded over its own notes alone, the bars around it left
  // plain: what is owed is what is shaded.
  const { first, last, bounded } = trainingPassage()
  if (training.fragment) paintFragment(first, last)
  else if (bounded && last > first) paintMeasureRange('training-range', first, last)

  const currentRects = measureRects(cursor.measureIndex)
  if (currentRects.length === 0) return

  if (!training.fragment) for (const rect of currentRects) rect.classList.add('selected')

  const measured = measureNoteBounds(cursor.measureIndex)
  if (measured) createRepeatIndicators(measured)
  sayPassage()
}

// The dots are centred over the measure's noteheads, hanging
// REPEAT_INDICATOR_RISE above the topmost one — so how high they fly is the
// measure's business, not the staff's: over a bar that climbs above the staff
// they end up well above the top staff line the autoscroll anchors on, which is
// what left them under the sticky bars.
const REPEAT_INDICATOR_RISE = 40
const REPEAT_INDICATOR_RADIUS = 6
const REPEAT_INDICATOR_SPACING = 18

// A measure's noteheads as one box in SVG user space, with the SVG holding
// them. Null when the measure has no notes on the page. The dots are drawn from
// it and the autoscroll predicts them from it, so both read one geometry. Only
// the noteheads of the first system the bar is drawn on: the dots go where the
// bar starts, not across the gap to the next system.
//
// With it, the top of what the player wrote there (`writtenTop`, Infinity for
// nothing): the fingerings drawn over those notes, and the circled notes of
// the system under the dots (writtenBoxes), a reminder hanging beside its
// staff wherever its note is. The dots clear them rather than cover them:
// centred over a fragment, they hang over its first notes, where a hand
// changes shape and a fingering is most often written (feedback 65537b34).
function measureNoteBounds(measureIndex) {
  const notes = score.allNotes[measureIndex]?.notes.filter(inFragment)
  if (!notes?.length) return null

  const [drawn] = notesBySystem(notes).values()
  const noteElements = drawn.map((n) => svgNote(n.note))
  const svg = noteElements[0]?.ownerSVGElement
  if (!svg) return null

  const boxes = getBoundingBoxesForNotes(noteElements)
  if (boxes.length === 0) return null

  const bounds = calculateCombinedBounds(boxes)
  const fingeringTops = fingeringLabels(drawn).map((text) => text.getBBox().y)
  const system = graphicalMeasureForNote(drawn[0].note).parentMusicSystem
  const centerX = repeatIndicatorsCenterX(bounds)
  const underTheDots = (box) =>
    box.system === system && box.left < centerX + REPEAT_INDICATORS_HALF_WIDTH && box.right > centerX - REPEAT_INDICATORS_HALF_WIDTH
  const writtenTops = writtenBoxes.filter(underTheDots).map((box) => box.top)
  return { svg, bounds, writtenTop: Math.min(...fingeringTops, ...writtenTops) }
}

// The fingering labels OSMD drew for `notes` (FingeringEntries, which
// fingeringEditor.js rewrites in place).
function fingeringLabels(notes) {
  const labels = []
  for (const noteData of notes) {
    for (const staffEntry of graphicalMeasureForNote(noteData.note)?.staffEntries ?? []) {
      for (const entry of staffEntry.FingeringEntries ?? []) {
        const text = entry.sourceNote === noteData.note && entry.SVGNode?.querySelector('text')
        if (text) labels.push(text)
      }
    }
  }
  return labels
}

// Clear of a fingering or a circle by this much, between its top and a dot's
// bottom.
const REPEAT_INDICATOR_WRITTEN_GAP = 4

const repeatIndicatorsCenterX = (bounds) => (bounds.minX + bounds.maxX) / 2
// From the centre of the row of dots to the far side of its last.
const REPEAT_INDICATORS_HALF_WIDTH = ((targetRepeatCount - 1) / 2) * REPEAT_INDICATOR_SPACING + REPEAT_INDICATOR_RADIUS

const repeatIndicatorCenterY = ({ bounds, writtenTop }) =>
  Math.min(bounds.minY - REPEAT_INDICATOR_RISE, writtenTop - REPEAT_INDICATOR_RADIUS - REPEAT_INDICATOR_WRITTEN_GAP)

function createRepeatIndicators(measured) {
  const { svg, bounds } = measured
  const centerX = repeatIndicatorsCenterX(bounds)
  const circleY = repeatIndicatorCenterY(measured)

  const indicatorsGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  indicatorsGroup.id = 'repeat-indicators'

  for (let i = 0; i < targetRepeatCount; i++) {
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
    const offsetX = (i - (targetRepeatCount - 1) / 2) * REPEAT_INDICATOR_SPACING
    circle.setAttribute('cx', centerX + offsetX)
    circle.setAttribute('cy', circleY)
    circle.setAttribute('r', REPEAT_INDICATOR_RADIUS)
    circle.className.baseVal = repeatIndicatorClass(i, training.banked, training.clean)
    circle.dataset.index = i
    indicatorsGroup.appendChild(circle)
  }

  svg.appendChild(indicatorsGroup)
}

// Classes for the dot at `index`: filled once its repetition is banked, red
// while the repetition under way is spoiled — only a flawless run fills a dot,
// and nothing else on screen says so.
export function repeatIndicatorClass(index, banked, clean) {
  if (index < banked) return 'repeat-indicator filled'
  if (index === banked && !clean) return 'repeat-indicator spoiled'
  return 'repeat-indicator'
}

function updateRepeatIndicators() {
  if (!score.osmdInstance || !training.on) return

  const indicators = document.getElementById('repeat-indicators')?.children ?? []
  for (let i = 0; i < indicators.length; i++) {
    indicators[i].className.baseVal = repeatIndicatorClass(i, training.banked, training.clean)
  }
  sayPassage()
}

// The passage and its dots as the band shows them too: the score's scroll
// away with their bar.
function sayPassage() {
  if (!training.on) return callbacks.onPassage?.(null)
  const { first, last } = trainingPassage()
  callbacks.onPassage?.({
    from: score.allNotes[first]?.sourceMeasureIndex,
    to: score.allNotes[last]?.sourceMeasureIndex,
    banked: training.banked,
    clean: training.clean,
    target: targetRepeatCount,
  })
}

function getBoundingBoxesForNotes(noteElements) {
  return noteElements
    .filter((el) => el?.getBBox)
    .map((el) => {
      try {
        return el.getBBox()
      } catch {
        return null
      }
    })
    .filter(Boolean)
}

// The top and bottom staff line of every staff of one of OSMD's
// SourceMeasures, as zero-size boxes in SVG units. They stretch the measure
// highlight up to the top staff line / down to the bottom one, *without*
// picking up tempo markings, clefs, key signatures etc. that render above the
// staff — and cover every staff, not just those holding notes, so a bar the
// right hand sits out can still be clicked on its treble staff.
function staffLineBoxes(sourceMeasure) {
  const boxes = []
  for (const graphicalMeasure of graphicalMeasuresOf(sourceMeasure)) {
    const stave = graphicalMeasure?.stave
    if (!stave) continue
    for (const line of [0, stave.getNumLines() - 1]) {
      boxes.push({ x: stave.getX(), y: stave.getYForLine(line), width: 0, height: 0 })
    }
  }
  return boxes
}

// One of OSMD's SourceMeasures as drawn, a GraphicalMeasure per staff.
function graphicalMeasuresOf(sourceMeasure) {
  return score.osmdInstance.graphic.MeasureList[sourceMeasure.measureListIndex] ?? []
}

// The SourceMeasures these notes lie in: two for a bar split across a system
// break (barCounter in fingeringKeys.js).
function sourceMeasuresOf(notes) {
  return [...new Set(notes.map((n) => n.note?.SourceMeasure).filter(Boolean))]
}

function calculateCombinedBounds(boxes) {
  return {
    minX: Math.min(...boxes.map((b) => b.x)),
    minY: Math.min(...boxes.map((b) => b.y)),
    maxX: Math.max(...boxes.map((b) => b.x + b.width)),
    maxY: Math.max(...boxes.map((b) => b.y + b.height)),
  }
}

// Vertical breathing room above/below the staff so the repeat-count
// circles (drawn ~40px above the topmost note) sit clearly outside the
// rect, and so ledger-line notes don't sit flush against the rect edge.
const MEASURE_V_PADDING = 12

// Pure geometry for the measure click rect.
// Horizontal padding is intentionally asymmetric (PADDING left, PADDING/2
// right): bar lines sit immediately after the last note, so a wide right
// padding would visually cross into the next measure.
// width/height are clamped to >= 0: during a render/resize, getBBox() can
// briefly return inverted bounds (maxX < minX), which would otherwise produce
// a negative-size <rect> that the browser rejects with a console error (and
// intermittently leaves a measure without a click area).
export function measureClickRectDimensions(bounds) {
  return {
    x: bounds.minX - MEASURE_CLICK_PADDING,
    y: bounds.minY - MEASURE_V_PADDING,
    width: Math.max(0, bounds.maxX - bounds.minX + MEASURE_CLICK_PADDING * 1.5),
    height: Math.max(0, bounds.maxY - bounds.minY + MEASURE_V_PADDING * 2),
  }
}

// The rects drawn for a playback position, i.e. those of the bar it plays —
// the same rects for every pass through a repeated bar. Empty when the bar
// has none on the page.
function measureRects(measureIndex) {
  return measureClickRectangles.get(score.allNotes[measureIndex]?.sourceMeasureIndex) ?? []
}

function markMeasure(measureIndex, className) {
  for (const rect of measureRects(measureIndex)) rect.classList.add(className)
}

// Strips `classes` off every measure rect. The rects are keyed by bar, so a
// repeated bar is one set of rects however many times it is played.
function clearMeasureClasses(...classes) {
  for (const rects of measureClickRectangles.values()) {
    for (const rect of rects) rect.classList.remove(...classes)
  }
}

// The bar under the cursor, wherever it moves and after a redraw: the page says
// when it shows (currentBarShown in app.js).
function markCurrentMeasure() {
  clearMeasureClasses('current')
  markMeasure(cursor.measureIndex, 'current')
}

// The fragment drilled, shaded over the notes it owes in the bars `first` to
// `last`: a band per bar and system, as tall as the bar's rect there and as
// wide as those noteheads reach. Drawn beside the bar's rect, and let through
// to it: a click there still picks the bar.
const FRAGMENT_SHADE = 'fragment-range'

function paintFragment(first, last) {
  for (let i = first; i <= last; i++) {
    const owed = score.allNotes[i]?.notes.filter(isNoteOwed) ?? []
    if (owed.length === 0) continue
    for (const group of notesBySystem(owed).values()) {
      const boxes = getBoundingBoxesForNotes(group.map((n) => svgNote(n.note)))
      if (boxes.length === 0) continue
      const { minX, maxX } = calculateCombinedBounds(boxes)
      const barRect = measureRects(i).find((rect) => {
        const x = Number(rect.getAttribute('x'))
        return minX >= x && minX <= x + Number(rect.getAttribute('width'))
      })
      if (!barRect) continue
      // Across the notes, padded as a bar's rect is; up and down, the bar's.
      const across = measureClickRectDimensions({ minX, maxX, minY: 0, maxY: 0 })
      barRect.after(svgRect(FRAGMENT_SHADE, { ...across, y: barRect.getAttribute('y'), height: barRect.getAttribute('height') }))
    }
  }
}

function clearFragmentShade() {
  for (const shade of document.querySelectorAll(`rect.${FRAGMENT_SHADE}`)) shade.remove()
}

// Shades [from, to] inclusive. Strict mode's picked loop and training mode's
// passage are the same two-tone reading, so they are drawn by the same code.
function paintMeasureRange(className, from, to) {
  for (let i = from; i <= to; i++) markMeasure(i, className)
}

// A bar's notes by the system they are drawn on, in order: a single one, but
// for a bar the file splits across two systems (see barCounter in
// fingeringKeys.js).
function notesBySystem(notes) {
  return Map.groupBy(notes, (noteData) => graphicalMeasureForNote(noteData.note).parentMusicSystem)
}

// An SVG rect of class `className` over { x, y, width, height }.
function svgRect(className, { x, y, width, height }) {
  const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  rect.classList.add(className)
  for (const [name, value] of Object.entries({ x, y, width, height })) rect.setAttribute(name, value)
  return rect
}

function createMeasureRectangle(bounds, measureIndex) {
  const rect = svgRect('measure-click-area', measureClickRectDimensions(bounds))
  rect.dataset.measureIndex = measureIndex
  return rect
}

let measureDelegatedHandlerAttached = false

function setupMeasureClickHandlers() {
  if (!score.osmdInstance || score.allNotes.length === 0) return

  removeMeasureClickHandlers()

  if (!measureDelegatedHandlerAttached) {
    measureDelegatedHandlerAttached = true

    const scoreContainer = document.getElementById('score')
    if (scoreContainer) {
      scoreContainer.addEventListener('click', (e) => {
        const rect = e.target.closest('.measure-click-area')
        if (!rect) return

        const measureIndex = parseInt(rect.dataset.measureIndex, 10)
        if (isNaN(measureIndex)) return
        if (callbacks.onMeasureClicked?.(measureIndex)) return
        jumpToMeasure(measureIndex)
      })
    }
  }

  // A rect per bar and system it is drawn on, measured first: the bars of a
  // system are then given the same height, the tallest's — one reaching down
  // to its ledger lines stood lower than its neighbour, and a passage shaded
  // across them came out as boxes of uneven height (feedback bddda4e0).
  const parts = []
  for (const measureIndex of firstPassMeasureIndexes(score.allNotes)) {
    const measureData = score.allNotes[measureIndex]
    measureClickRectangles.set(measureData.sourceMeasureIndex, [])
    for (const [system, notes] of notesBySystem(measureData.notes)) {
      const noteElements = notes.map((n) => svgNote(n.note))
      const noteBoxes = getBoundingBoxesForNotes(noteElements)
      if (noteBoxes.length === 0) continue

      const svg = noteElements[0].ownerSVGElement
      if (!svg) continue

      // Horizontal bounds come from the noteheads (so the rect hugs the
      // notes). Vertical bounds are the union of the noteheads (catches
      // low ledger-line notes below the bass staff) and the outer staff
      // lines of every staff of the measure.
      const hBounds = calculateCombinedBounds(noteBoxes)
      const staffLines = sourceMeasuresOf(notes).flatMap(staffLineBoxes)
      const vBounds = calculateCombinedBounds([...noteBoxes, ...staffLines])
      const bounds = { minX: hBounds.minX, maxX: hBounds.maxX, minY: vBounds.minY, maxY: vBounds.maxY }
      parts.push({ measureData, measureIndex, system, svg, bounds })
    }
  }
  for (const onSystem of Map.groupBy(parts, (part) => part.system).values()) {
    const minY = Math.min(...onSystem.map((part) => part.bounds.minY))
    const maxY = Math.max(...onSystem.map((part) => part.bounds.maxY))
    for (const { bounds } of onSystem) Object.assign(bounds, { minY, maxY })
  }

  const rectsBySvg = new Map()
  for (const { measureData, measureIndex, svg, bounds } of parts) {
    const rect = createMeasureRectangle(bounds, measureIndex)
    if (!rectsBySvg.has(svg)) rectsBySvg.set(svg, [])
    rectsBySvg.get(svg).push(rect)
    measureClickRectangles.get(measureData.sourceMeasureIndex).push(rect)
  }

  for (const [svg, rects] of rectsBySvg) {
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    group.classList.add('measure-click-areas')
    rects.forEach((rect) => group.appendChild(rect))
    svg.insertBefore(group, svg.firstChild)
  }
  markCurrentMeasure()
}

function removeMeasureClickHandlers() {
  document.querySelectorAll('g.measure-click-areas').forEach((g) => g.remove())
  measureClickRectangles.clear()
}

// `clearTo` bounds what is cleared ahead of the measure, the rest of the score
// by default.
function jumpToMeasure(measureIndex, clearTo) {
  if (measureIndex < 0 || measureIndex >= score.allNotes.length) return
  dropPendingBeat()
  moveCursor(cursorMeasureFor(measureIndex))
  resetNotesFromIndex(measureIndex, clearTo)
  resetMeasureProgress()
  updateMeasureCursor()
  updateRepeatIndicators()
  // A jump inside a run keeps the measures already played to its credit: going
  // back over a passage shouldn't cost the rest of the score. Landing on the
  // measure the run starts from is a new run instead, and the tracker restarts
  // its clock there — so what has been played starts over with it, or a couple
  // of measures could finish a score timed from the restart and top the
  // ranking. Not always measure 1: with one hand unticked the run starts after
  // the bars that hand rests through.
  if (atScoreStart()) {
    playedSourceMeasures.clear()
    callbacks.onPlaythroughRestart?.()
  }
}

// Past the band a mode switch has just asked for, which x-show reveals on the
// next frame: the height it adds to the sticky bars makes the browser correct
// the scroll position (scroll anchoring), and in WebKit that stops a smooth
// scroll under way, well short of the measure.
async function scrollToMeasure(measureIndex) {
  await nextPaint()
  const [rect] = measureRects(measureIndex)
  if (!rect) return

  // Anchor on the system's top staff line (matching the playback cursor) rather
  // than the measure rect, whose top tracks the noteheads and can sit well below
  // the staff — that left the top staff clipped under the sticky bars when the
  // repeat jumped back to the top.
  const note = score.allNotes[measureIndex]?.notes?.[0]?.note
  const referenceTop = systemTopStaffLineY(note) ?? rect.getBoundingClientRect().top
  scrollSystemIntoView(referenceTop, rect.ownerSVGElement, repeatIndicatorsTopY(measureIndex))
}

// Viewport y of the top of the dots `measureIndex` carries — predicted from the
// noteheads rather than read off the SVG, because the scroll is decided before
// the cursor is drawn there. Null outside training mode, which has no dots.
function repeatIndicatorsTopY(measureIndex) {
  if (!training.on) return null

  const measured = measureNoteBounds(measureIndex)
  if (!measured) return null

  const top = repeatIndicatorCenterY(measured) - REPEAT_INDICATOR_RADIUS
  return svgYToViewport(top, measured.svg)
}

const isTrillPitch = (sentinel, midiNote) => midiNote === sentinel.trillMidi || midiNote === sentinel.trillUpperMidi

// Whether `midiNote` belongs to a trill still sounding at `timestamp` — which
// covers whatever the other hand plays meanwhile. See trillSentinel.
function isTrillStillSounding(notes, midiNote, timestamp) {
  return notes.some(
    (n) => n.isTrillEnd && isTrillPitch(n, midiNote) && n.trillFrom <= timestamp && timestamp < n.trillUntil,
  )
}

// What the player owes next: the notes of the active hands at the earliest
// timestamp not yet played in the measure under the cursor. Null between the
// last note of a measure and the beat that moves the cursor on. A note already
// held down stays in the group, flagged active, until the rest of the chord
// joins it.
function expectedGroup() {
  return firstGroupOf(pendingNotes())
}

// What the on-screen keyboard shows as owed: the same group, but for a trill's
// placeholder (isTrillEnd), which is no key to press — any trill note keeps
// the trill going, and it is the note after it that ends it and moves on
// (activateNote). Only a trill closing the measure, with nothing after it, is
// its own note to show.
function owedGroup() {
  const pending = pendingNotes()
  const pressable = pending.filter((n) => !n.isTrillEnd)
  return firstGroupOf(pressable.length ? pressable : pending)
}

function pendingNotes() {
  return score.allNotes[cursor.measureIndex]?.notes.filter((n) => isNoteOwed(n) && !n.played) ?? []
}

// The notes owed at the earliest of the times these are (stampOf), keyed by
// where they sit so a caller can tell one wait from the next.
function firstGroupOf(notes) {
  if (notes.length === 0) return null
  const measure = score.allNotes[cursor.measureIndex]
  const timestamp = Math.min(...notes.map((n) => stampOf(n, measure)))
  return {
    key: `${cursor.measureIndex}:${timestamp}`,
    timestamp,
    notes: notes.filter((n) => stampOf(n, measure) === timestamp),
  }
}

// Where the player is in the measure: the latest note validated, or the note
// due when none is yet.
function lastValidatedTimestamp(notes, expectedTimestamp) {
  const latest = notes.reduce((max, n) => (n.played ? Math.max(max, n.timestamp) : max), -Infinity)
  return latest === -Infinity ? expectedTimestamp : latest
}

// A held key can't be re-struck. A note is covered by a currently-held key when a tie
// holds that pitch across this timestamp - either the note is itself the tie continuation,
// or it's a unison with a tie continuation in another voice (e.g. a triplet note on the
// same pitch as a tied bass note). In both cases the held key validates it without a fresh press.
export function isHeldByTie(note, notesAtTimestamp, heldMidiNotes) {
  return (
    heldMidiNotes.has(note.midiNumber) &&
    notesAtTimestamp.some((o) => o.isTieContinuation && o.midiNumber === note.midiNumber)
  )
}

// The measure under the cursor, or null when there is nothing there to play:
// no score, a cursor past the end, a measure without notes.
function measureUnderCursor() {
  const measureData = score.allNotes[cursor.measureIndex]
  return score.osmdInstance && measureData?.notes?.length ? measureData : null
}

// A note no key has answered yet: neither validated nor held down.
const awaitsKey = (noteData) => !noteData.played && !noteData.active

// Note ON, in free play, training and reinforcement: what a key does to the
// measure under the cursor. It carries a trill on or ends it, holds down a note
// of the chord owed — which is played once all of it is down — or is a wrong
// note. Says which, for the note log (noteLog.js): the note it took, or for a
// wrong key the note owed, with the playback index of its bar — or null when
// it took no part in the score, nothing being owed or a trill taking it.
function activateNote(midiNote) {
  // Held whatever it turns out to be: a tie continuation further on is
  // validated by the key already down (isHeldByTie).
  heldMidiNotes.add(midiNote)

  const measureData = measureUnderCursor()
  if (!measureData) return null
  const activeNotes = measureData.notes.filter(isNoteOwed)
  let expectedNote = activeNotes.find(awaitsKey)
  if (!expectedNote) return null

  if (expectedNote.isTrillEnd) {
    expectedNote = throughTheTrill(measureData, activeNotes, expectedNote, midiNote)
    if (!expectedNote) return null
  }

  const owedAt = stampOf(expectedNote, measureData)
  const chord = activeNotes.filter((n) => stampOf(n, measureData) === owedAt)
  const pressed = chord.filter((n) => awaitsKey(n) && n.midiNumber === midiNote)
  const { measureIndex } = measureData
  if (pressed.length === 0) {
    // A trill going on is not a wrong note, and advances nothing. It is judged
    // where the player is, not at the note due next, which may already lie
    // past the trill's end.
    const at = lastValidatedTimestamp(activeNotes, expectedNote.timestamp)
    if (isTrillStillSounding(activeNotes, midiNote, at)) return null
    const missed = nearestTo(chord.filter(awaitsKey), midiNote)
    handleWrongNote(measureData, missed, midiNote)
    return { noteData: missed, measureIndex, wrong: true }
  }

  holdDown(pressed)
  // The chord is played once every note of it is down: pressed, or held by the
  // key of a tie from before rather than struck again.
  if (chord.every((n) => n.played || n.active || isHeldByTie(n, chord, heldMidiNotes))) {
    markTimestampGroupPlayed(chord)
    handleNoteValidated(measureData, chord)
    // A held tie can fully cover a *later* timestamp (the tied pitch plus its
    // same-pitch unisons in other voices). No fresh keypress can trigger that
    // group, so cascade those validations here instead of stalling.
    cascadeHeldTieValidations()
  }
  return { noteData: pressed[0], measureIndex, wrong: false }
}

// Note ON as a microphone gives it, which misses some. A chord waits for all
// its keys, so one that was played and not heard left the score behind the
// player, who had no reason to stop, and everything after it read as wrong
// notes: followed so, recordings made on an iPad were left behind once in 28
// chords, and once in 270 this way. A chord further on heard whole takes the
// score there, up to CHORDS_AHEAD of them on. What was passed over counts as
// played, or the bar would never end, and stays black: the sheet says it was
// not heard.
function hearNote(midiNote) {
  const now = performance.now()
  for (const [key, at] of ahead) if (now - at > ONE_CHORD_MS) ahead.delete(key)
  const itsTurn = isOwed(midiNote) || isTrillGoingOn(midiNote) || !heardAhead(midiNote)
  let outcome = itsTurn ? activateNote(midiNote) : null
  // The keys heard ahead, played as the score comes to them.
  for (let key; (key = [...ahead.keys()].find(isOwed)) !== undefined; ) {
    ahead.delete(key)
    outcome = activateNote(key)
  }
  return outcome
}

const CHORDS_AHEAD = 2
// Keys are one chord's when they come within this of each other: the hands
// are not quite together, nor the microphone as quick to hear every key.
const ONE_CHORD_MS = 400
// The keys heard that belong to a chord further on, and when they were: Map<midi, ms>.
const ahead = new Map()

// Whether a key not owed belongs to a chord further on; that chord now whole,
// the score is taken to it.
function heardAhead(midiNote) {
  const chords = chordsAhead().filter((chord) => strikes(chord, midiNote))
  if (chords.length === 0) return false
  ahead.set(midiNote, performance.now())
  const reached = chords.find((chord) => chord.every((n) => ahead.has(n.midiNumber) || isHeldByTie(n, chord, heldMidiNotes)))
  if (reached) {
    let group
    while ((group = expectedGroup()) && !group.notes.some((n) => reached.includes(n))) passOver(group.notes)
  }
  return true
}

const strikes = (chord, midiNote) => chord.some((n) => n.midiNumber === midiNote)

// A trill going on is played on whatever is owed beside it (activateNote).
function isTrillGoingOn(midiNote) {
  const notes = measureUnderCursor()?.notes.filter(isNoteOwed) ?? []
  const next = notes.find(awaitsKey)
  return Boolean(next) && isTrillStillSounding(notes, midiNote, lastValidatedTimestamp(notes, next.timestamp))
}

// The chords after the one owed, as lists of notes: CHORDS_AHEAD of them and
// the ornaments and grace notes on the way, in this measure and, where the
// traversal runs on into it, the next — whose notes may still be marked as
// played from the last time through, until the cursor enters it.
function chordsAhead() {
  if (!measureUnderCursor()) return []
  const next = nextPlayable(cursor.measureIndex + 1)
  const measures = [cursor.measureIndex, ...(runsOn(next) ? [next] : [])].map((i) => score.allNotes[i])
  const chords = measures.flatMap((measure) => [
    ...Map.groupBy(measure.notes.filter((n) => isNoteOwed(n) && !n.isTrillEnd), (n) => stampOf(n, measure)).values(),
  ])
  const owed = chords.findIndex((chord) => chord.some((n) => !n.played))
  const further = chords.slice(owed + 1)
  const written = further.flatMap((chord, i) => (chord.every(isOrnamentOrGrace) ? [] : [i]))
  return further.slice(0, (written[CHORDS_AHEAD - 1] ?? further.length - 1) + 1)
}

// The group owed (expectedGroup) left behind: the keys of it that were heard
// are played, the others go by unmarked.
function passOver(notes) {
  const measureData = score.allNotes[cursor.measureIndex]
  markTimestampGroupPlayed(notes.filter((n) => n.active))
  for (const noteData of notes) noteData.played = true
  handleNoteValidated(measureData, notes, { struck: false })
}

// When the score is waiting for this key, for mic mode to tell what it hears
// by (micInput.js): 'now', 'soon' in a chord further on, or null.
function due(midiNote) {
  if (isOwed(midiNote)) return 'now'
  return chordsAhead().some((chord) => strikes(chord, midiNote)) ? 'soon' : null
}

// Whether this key is one the measure under the cursor is waiting for: a note
// of the chord owed, or with a trill owed, either of its pitches and the notes
// that end it.
function isOwed(midiNote) {
  const next = pendingNotes().find(awaitsKey)
  if (next?.isTrillEnd && isTrillPitch(next, midiNote)) return true
  return Boolean(owedGroup()?.notes.some((n) => awaitsKey(n) && n.midiNumber === midiNote))
}

// The note a wrong key was meant for, among those still awaited where it
// fell: the nearest in pitch. With a note owed by each hand at once — every
// semiquaver of the C minor prelude — the first of them was the right hand's
// each time, and a slip of the left was held against the right: on the sheet,
// in the note log, and in what a drill makes of it (ladder.js).
const nearestTo = (notes, midiNote) =>
  notes.reduce((nearest, n) => (Math.abs(n.midiNumber - midiNote) < Math.abs(nearest.midiNumber - midiNote) ? n : nearest))

// A trill owed next — its sentinel, isTrillEnd — takes either of its two
// pitches, in any order and any number, until the note after it is played.
// Strict mode asks the same musical question through requiredSequence /
// advanceEvent (noteExtraction.js, strictMatching.js) and answers it more
// tightly — strict alternation rather than either pitch in any order. The two
// should become one rule; see the note over requiredSequence.
//
// Returns the note the key goes on to be matched against: the one after the
// trill when the key ends it, the sentinel itself when the key is no trill
// note — or null when the trill took the key.
function throughTheTrill(measureData, activeNotes, sentinel, midiNote) {
  const isTrillNote = isTrillPitch(sentinel, midiNote)
  const nextAfterTrill = activeNotes.find((n) => n !== sentinel && awaitsKey(n))

  // The trill is the last thing in the measure: any of its notes completes it.
  if (!nextAfterTrill) {
    if (!isTrillNote) return sentinel
    sentinel.played = true
    handleNoteValidated(measureData, [sentinel])
    return null
  }

  // The note after the trill ends it, and is the note owed from there.
  const endsTrill = activeNotes.some(
    (n) => awaitsKey(n) && !n.isTrillEnd && n.timestamp === nextAfterTrill.timestamp && n.midiNumber === midiNote,
  )
  if (endsTrill) {
    sentinel.played = true
    return nextAfterTrill
  }
  // Any other trill note carries the trill on, and advances nothing.
  return isTrillNote ? null : sentinel
}

// Whether free play's run has begun: a run starts with its first right note.
// What is tried before it — the first note looked for, keys played on while
// the last run's results are up — is no part of it, in time or in wrong notes,
// so only that note opens the first measure's attempt. Training opens its
// attempts itself, as it sets each repetition up.
function runUnderway() {
  return training.on || playedSourceMeasures.size > 0
}

// A key that is none of the notes owed. In training it spoils the repetition
// under way, whose dot reddens right away rather than leaving the player to
// discover at the bar line that it won't fill. The journal counts it, and the
// note that was owed flashes.
function handleWrongNote(measureData, expectedNote, midiNote) {
  // A repetition can open on a wrong key as well as on a right one.
  if (!steadiness.underway) callbacks.onAttemptStarted?.()
  spoilRepetition()
  steadiness.fault()
  fumbled.add(expectedNote)
  repetition.faults.push({ kind: 'wrong', bar: measureData.sourceMeasureIndex, hand: handOfNote(expectedNote) })
  // A wrong note can be the first thing played in a measure, but not the
  // first of a run: with no attempt open the journal has nothing to count it in.
  if (!attempt.open && runUnderway()) startAttempt(measureData)
  callbacks.onWrongNote?.(midiNote)
  flashWrongNote(expectedNote)
  // Looked for before any right note, the blank runs from the first key tried.
  if (byHeart.on && byHeart.blank === null) startBlank()
}

// By heart on or off: the notes masked or not, nothing peeked at.
function setByHeart(on) {
  byHeart.on = on
  document.getElementById('score')?.classList.toggle(BY_HEART, on)
  forgetBlank()
  forgetPeek()
}

// The bar under the cursor shown again (byHeart).
function peek() {
  const measureData = measureUnderCursor()
  if (!byHeart.on || !measureData || byHeart.peeked === cursor.measureIndex) return
  byHeart.peeked = cursor.measureIndex
  paintPeek()
  spoilRepetition()
  repetition.faults.push({ kind: 'peek', bar: measureData.sourceMeasureIndex })
  callbacks.onPeek?.(cursor.measureIndex)
}

// Shows the bar peeked at: its group on every staff, of both halves of a bar
// split across a system break. Again after a redraw, which makes new ones
// (repaintNoteMarks).
function paintPeek() {
  const measureData = score.allNotes[byHeart.peeked]
  if (!measureData) return
  for (const graphicalMeasure of sourceMeasuresOf(measureData.notes).flatMap(graphicalMeasuresOf)) {
    graphicalMeasure?.getSVGGElement?.()?.classList.add(PEEKED)
  }
}

// The blank that follows the attack just played at `position` in its bar, by
// heart: the bar the cursor is then on is peeked at once BLANK_MS have gone by
// past when the next note was due — the rest of this note's value at the pace
// held, which is not known before the second attack.
function watchForBlank(measureData, position) {
  if (!byHeart.on) return
  const next = firstGroupOf(pendingNotes())?.timestamp ?? measureData.measureIndex + measureData.duration
  const due = Math.max(0, next - measureData.measureIndex - position)
  startBlank(due * (steadiness.meanPace ?? 0))
}

function startBlank(dueMs = 0) {
  forgetBlank()
  byHeart.blank = setTimeout(() => {
    byHeart.blank = null
    if (callbacks.askingForNotes?.() ?? true) peek()
  }, BLANK_MS + dueMs)
}

function forgetBlank() {
  clearTimeout(byHeart.blank)
  byHeart.blank = null
}

// The peek at the bar under the cursor let go, the cursor leaving it or the
// repetition starting over. Not the blank under way, which runs from the last
// note played to the next one due, in this bar or the one after.
function forgetPeek() {
  if (byHeart.peeked === null) return
  byHeart.peeked = null
  for (const group of document.querySelectorAll(`#score .${PEEKED}`)) group.classList.remove(PEEKED)
}

// The cursor onto bar `to`, leaving behind the peek at the last.
function moveCursor(to) {
  if (to !== cursor.measureIndex) forgetPeek()
  cursor.measureIndex = to
  markCurrentMeasure()
}

// A repetition about to be played, or a run: its dot unspoiled.
function startRepetition() {
  training.clean = true
  steadiness.discard()
  fumbled.clear()
  repetition.faults = []
  forgetBlank()
  forgetPeek()
}

// In training, the repetition under way can no longer fill its dot. Only the
// first fault of a repetition changes anything on the dots.
function spoilRepetition() {
  if (!training.on || !training.clean) return
  training.clean = false
  updateRepeatIndicators()
}

// The notes a key answers are held: pressed, but not played until the rest of
// their chord is down. They light up as held only once they have waited a
// moment (styles.css), or the hands landing a few milliseconds apart would
// flash one at every beat they share.
function holdDown(notes) {
  for (const noteData of notes) {
    // Drop any flash still running: the note the player owed has just arrived,
    // and it should read as played rather than stay red until the animation ends.
    const notehead = svgNotehead(noteData)
    notehead?.classList.remove('wrong-note')
    setMark(noteData, 'active-note', true, notehead)
    noteData.active = true
  }
}

// Mark every note in a timestamp group as played (validated), updating noteheads.
function markTimestampGroupPlayed(group) {
  for (const noteData of group) {
    if (noteData.played) continue
    const notehead = svgNotehead(noteData)
    // Turn notes without visual noteheads (noteheadIndex = -1) have no element
    setMark(noteData, 'active-note', false, notehead)
    setMark(noteData, 'played-note', true, notehead)
    noteData.played = true
    noteData.active = false
  }
}

// After a timestamp validates, a following timestamp may consist entirely of
// notes already covered by currently-held ties - the tied pitch plus its
// same-pitch unisons in other voices (e.g. the final-measure triplet B in unison
// with a tied B). The key is already down for the tie, so no fresh keypress can
// trigger that group; the matcher would stall and force a re-strike. Auto-validate
// any such fully-covered groups, cascading across measure boundaries.
function cascadeHeldTieValidations() {
  for (;;) {
    const measureData = score.allNotes[cursor.measureIndex]
    const next = expectedGroup()
    if (!next) return

    const group = measureData.notes.filter((n) => isNoteOwed(n) && stampOf(n, measureData) === next.timestamp)
    // Only auto-advance when every note is already held by a tie - otherwise the
    // player still owes a fresh keypress for this group.
    if (!group.every((n) => n.played || isHeldByTie(n, group, heldMidiNotes))) return

    markTimestampGroupPlayed(group)
    handleNoteValidated(measureData, group, { struck: false })
  }
}

// Note OFF: a key let go before the rest of its chord came down takes its note
// back, and the chord waits for it again.
function deactivateNote(midiNote) {
  heldMidiNotes.delete(midiNote)
  ahead.delete(midiNote)

  const measureData = measureUnderCursor()
  if (!measureData) return

  for (const noteData of measureData.notes) {
    if (noteData.active && noteData.midiNumber === midiNote) {
      setMark(noteData, 'active-note', false)
      noteData.active = false
    }
  }
}

// Scroll to next measure if it's on a different system, positioning it near the top
function scrollToNextMeasureIfNeeded(nextIndex) {
  if (nextIndex >= score.allNotes.length) return
  // A repetition in place leaves the dots where they already stood: measuring
  // them again would spend a getBBox per notehead on a scroll that cannot be owed.
  if (nextIndex === cursor.measureIndex) return

  const nextMeasureData = score.allNotes[nextIndex]
  if (!nextMeasureData || !nextMeasureData.notes || nextMeasureData.notes.length === 0) return

  const nextMeasureFirstNote = nextMeasureData.notes[0].note
  const nextSystemIndex = getSystemIndexForNote(nextMeasureFirstNote)
  const systemChanged = cursor.systemIndex !== null && nextSystemIndex !== cursor.systemIndex

  // Staying on the system is not staying put: a bar that climbs above the staff
  // carries its dots under the sticky bars, with nothing else to bring them back.
  const dotsTop = repeatIndicatorsTopY(nextIndex)
  const dotsHidden = dotsTop !== null && isUnderStickyBars(dotsTop)
  if (dotsHidden || (systemChanged && !passageStaysPut(training.start, training.end))) scrollToMeasure(nextIndex)
  if (systemChanged || dotsHidden) cursor.systemIndex = nextSystemIndex
}

// Whether the page is left where it is as the passage from `first` to `last`
// moves on to another system: when it is played again and again — it has an
// end — and all of it is on screen. One across two systems that both fit went
// up and down with every repetition (feedback 029831ab). All of its bars, not
// the one being moved onto: a passage on three systems, two of them fitting,
// then held the page on the first while the second was played, the third cut
// off below with nothing to read ahead in (feedback 811f413a). One that does
// not fit is followed a system at a time, as free play is.
function passageStaysPut(first, last) {
  if (last == null) return false
  for (let index = first; index <= last; index++) {
    for (const rect of measureRects(index)) {
      const { top, bottom } = rect.getBoundingClientRect()
      if (!isInFullView(top, bottom)) return false
    }
  }
  return true
}

// Moves the training cursor onto `to` and opens the measure there. What the
// passage lit is wiped first, from `clearFrom` to wherever the cursor had got
// to — a step further into a passage passes no `clearFrom` and leaves the
// measures behind it lit, the way free mode does. The cursor lands before the
// reset, which works on the measure under it: the one about to be played
// rather than the one just finished.
function moveTrainingCursorTo(to, { keepRepeats = false, clearFrom = null } = {}) {
  // The range always reaches `to`, so the landing measure is cleared here.
  const cleared = clearFrom != null
  if (cleared) resetNotesFromIndex(clearFrom, Math.max(cursor.measureIndex, to))
  scrollToNextMeasureIfNeeded(to)
  const moved = to !== cursor.measureIndex
  moveCursor(to)
  // Wiping the passage and starting the traversal's verdict over are the same
  // decision: what clears the sheet clears the verdict with it.
  resetMeasureProgress({ keepRepeats, keepRepetition: !cleared, notesCleared: cleared })
  // A repetition in place — the common ending, twice in every three — leaves
  // the cursor and the shading exactly as they are, so only the dots need
  // saying. Rebuilding the cursor there costs a getBBox per notehead to draw
  // the same circles in the same spot.
  if (moved) updateMeasureCursor()
  else updateRepeatIndicators()
}

// A measure of the passage is over: bank it or move on, per trainingStep.
// `goesOn` says the traversal runs on into `next` (runsOn).
function advanceTraining(next, goesOn) {
  // Said before the ladder hears of it, which may say what it calls for next.
  if (!goesOn) callbacks.onAttemptJudged?.({ clean: training.clean, faults: repetition.faults })
  const passage = trainingPassage()
  // A repetition in block chords fills no dot and climbs nothing
  // (inBlockChords). A drill's fills one as it passes the last step of the
  // turn (climbTheLadder), any other as it comes out clean.
  const asWritten = !inBlockChords()
  const climbs = reinforcement.on && asWritten && !goesOn
  const { action, to, banked } = trainingStep({
    next,
    ...passage,
    banked: training.banked,
    target: targetRepeatCount,
    clean: climbs ? climbTheLadder({ clean: training.clean, faults: repetition.faults }) : training.clean && asWritten,
    measureCount: score.allNotes.length,
  })
  // Set before the pause below, so the dot that has just been earned fills
  // where the player can see it rather than after the score has moved on.
  const earned = banked > training.banked
  training.banked = banked
  updateRepeatIndicators()
  if (action !== 'step') spendFirstTry(earned, asWritten)

  if (action === 'scoreDone') {
    callbacks.onTrainingComplete?.()
    backToTheTopAfterTheBeat()
    return
  }
  if (reinforcement.on && earned && passTheTurn()) return
  if (action === 'passageDone') callbacks.onTrainingComplete?.()

  // A step further into the passage leaves the measures behind it lit and the
  // repetition's verdict standing, and goes on at once, as free play does: the
  // player is already on the way into the next bar, and a key played there
  // before the cursor arrived used to go nowhere — a gap at every join of a
  // passage played at speed. A finished traversal holds the sheet a beat, so
  // the dot can be seen, then starts the passage over from a dark sheet; only
  // a passage that is done rather than merely spoiled empties the dots.
  // A drill whose step now under way is played with other hands sets its
  // passage up again under them.
  if (action === 'step') moveTrainingCursorTo(to, { keepRepeats: true })
  else if (reinforcement.on && stepUnderway().hands !== handsKey(activeHands)) afterTheBeat(startStep)
  else afterTheBeat(() => moveTrainingCursorTo(to, { keepRepeats: action === 'restart', clearFrom: passage.first }))
}

// Free play walks on down the score, a measure at a time, and a run that
// reaches its end is over: `pace` is the one it held (playthroughOf).
function advanceFreePlay(measureData, next, goesOn, pace) {
  playedSourceMeasures.add(measureData.sourceMeasureIndex)

  if (goesOn) {
    // Entering a repeat takes the marks off the bars about to be played again.
    const toReset = sourceMeasuresToResetOnEntry(score.allNotes, cursor.measureIndex, next, playedSourceMeasures)
    for (const sourceMeasureIndex of toReset) resetSourceMeasureVisualState(sourceMeasureIndex)
    // Scroll to the next measure before moving onto it
    scrollToNextMeasureIfNeeded(next)
    moveCursor(next)
    // The next measure's attempt opens with the first thing played in it.
    attempt.open = false
    return
  }

  // Complete when every source measure the active hands play has been
  // played. Derived from the hands rather than counted as we go, so a run
  // still adds up after the hand toggles moved mid-way through it.
  const owed = score.allNotes.filter((m) => m.notes.some(isNoteOwed))
  if (owed.every((m) => playedSourceMeasures.has(m.sourceMeasureIndex))) {
    callbacks.onScoreCompleted?.({ pace })
  }
  backToTheTopAfterTheBeat()
}

// What a validated group — the notes of the active hands at one timestamp —
// does to its measure: the first to be played opens it, and once the active
// hands owe nothing more in it, it is over — reported to the journal, and the
// work moves on the way the mode does. A group a tie holds rather than a key
// strikes (cascadeHeldTieValidations) is no attack: it says nothing of the
// player's pace.
function handleNoteValidated(measureData, group, { struck = true } = {}) {
  const playedCount = measureData.notes.filter((n) => n.played).length
  if (playedCount === group.length) {
    // The autoscroll follows the system the measure is played on.
    cursor.systemIndex = getSystemIndexForNote(group[0].note)
    if (!attempt.open) startAttempt(measureData)
  }
  // After the attempt is open, which a join into the measure is reported on.
  if (struck) registerAttack(measureData, group)

  if (!measureData.notes.filter(isNoteOwed).every((n) => n.played)) return

  for (const noteData of fumbled) setMark(noteData, FUMBLED, true)
  fumbled.clear()
  const next = nextPlayable(cursor.measureIndex + 1)
  const goesOn = runsOn(next)
  // What a finished traversal left pending is judged before the journal files
  // the measure and the mode reads the verdict to bank its dot.
  // Its pace is read first: closing it starts the count over.
  const pace = steadiness.meanPace
  if (!goesOn) {
    applySteadiness(steadiness.close())
    forgetBlank()
  }
  // By heart, whether it had to be shown, which the cursor is still on.
  callbacks.onMeasureCompleted?.({ peeked: byHeart.peeked === cursor.measureIndex })

  if (!training.on) advanceFreePlay(measureData, next, goesOn, pace)
  else advanceTraining(next, goesOn)
}

// Whether the traversal under way runs on past the measure just finished,
// into `next`: a run, down the score to its end; a training passage — a
// reinforcement's included — to its last bar, the bar itself unless one was
// picked.
function runsOn(next) {
  if (!training.on) return next < score.allNotes.length
  return staysInPassage(next, trainingPassage().last)
}

// Hands the attack just completed to the steadiness count, and acts on what
// that judged.
function registerAttack(measureData, group) {
  if (!steadiness.underway) {
    clearVerdictMarks()
    callbacks.onAttemptStarted?.()
  }
  const [first] = group
  const position = stampOf(first, measureData) - measureData.measureIndex
  const verdicts = steadiness.attack({
    at: performance.now(),
    measure: measureData.measureIndex,
    position,
    measureDuration: measureData.duration,
    tempo: first.note?.SourceMeasure?.TempoInBPM,
    decorative: group.some(isOrnamentOrGrace),
    fermata: group.some((n) => n.fermata),
    ref: {
      notes: group,
      cursorAt: cursor.measureIndex,
      sourceMeasureIndex: measureData.sourceMeasureIndex,
      // The beat the attack falls in, counted from 1 as the player counts it.
      beat: beatIndex(measureData.barOffset + position, measureData.beat) + 1,
    },
  })
  applySteadiness(verdicts)
  watchForBlank(measureData, position)
}

// A hole marks the notes that came late — the ones struck, not a tie held
// through it — and, in training, spoils the repetition the way a wrong note
// does. Joins and holes go to the journal.
function applySteadiness(verdicts) {
  for (const { ref, ratio, hole, entry, joined, ms } of verdicts) {
    if (hole) {
      if (!repeatedSince(ref)) {
        for (const noteData of ref.notes) if (!noteData.isTieContinuation) setMark(noteData, LATE, true)
      }
      spoilRepetition()
      repetition.faults.push({ kind: 'hole', bar: ref.sourceMeasureIndex, beat: ref.beat, lostMs: excess({ ms, ratio }) })
    }
    if (hole || entry) callbacks.onIntervalJudged?.({ sourceMeasureIndex: ref.sourceMeasureIndex, ratio, hole, entry, joined })
  }
}

// Whether a repeat has cleared the bar of `ref` since it was played, by the rule
// that clears the sheet. The first intervals of a pace are judged together
// (steadiness.js), so a hole can be told after that: marked then, on the head
// the next pass shares, it would speak of a pass the player has left.
function repeatedSince({ cursorAt, sourceMeasureIndex }) {
  const played = new Set([sourceMeasureIndex])
  for (let i = cursorAt; i < cursor.measureIndex; i++) {
    if (sourceMeasuresToResetOnEntry(score.allNotes, i, i + 1, played).size > 0) return true
  }
  return false
}

function svgNote(note) {
  return score.osmdInstance.rules.GNote(note).getSVGGElement()
}

function svgNotehead(noteData) {
  return svgNoteheadFor(score.osmdInstance, noteData)
}

// Paints one mark on a note's head, or takes it off, and keeps what the head
// shows for the next redraw (see noteMarks). A note with no head of its own —
// an ornament's spelled-out notes — has nothing to keep.
function setMark(noteData, cls, on, notehead = svgNotehead(noteData)) {
  notehead?.classList.toggle(cls, on)
  if (noteData.noteheadIndex < 0) return
  const marks = noteMarks.get(noteData.fingeringKey) ?? new Set()
  if (on) marks.add(cls)
  else marks.delete(cls)
  if (marks.size > 0) noteMarks.set(noteData.fingeringKey, marks)
  else noteMarks.delete(noteData.fingeringKey)
}

// Every mark but the verdict's, which goes its own way.
const TRAVERSAL_MARKS = ['played-note', 'active-note', 'wrong-note']

function clearMarks(noteData) {
  const notehead = svgNotehead(noteData)
  for (const cls of TRAVERSAL_MARKS) setMark(noteData, cls, false, notehead)
}

// Off the whole score unless given the notes. Only a note that carries a mark
// costs a look at the sheet: a step into a bar passes here, mid-phrase.
function clearVerdictMarks(notes = score.noteDataByKey.values()) {
  for (const noteData of notes) {
    const marks = noteMarks.get(noteData.fingeringKey)
    for (const cls of VERDICT_MARKS) if (marks?.has(cls)) setMark(noteData, cls, false)
  }
}

// Puts the marks back on a score that has just been redrawn.
function repaintNoteMarks() {
  for (const [key, marks] of noteMarks) {
    const noteData = score.noteDataByKey.get(key)
    if (noteData) svgNotehead(noteData)?.classList.add(...marks)
  }
  paintPeek()
}

// Navigate up the OSMD hierarchy: note → parentVoiceEntry → parentStaffEntry → parentMeasure.
function graphicalMeasureForNote(note) {
  return score.osmdInstance.rules.GNote(note).parentVoiceEntry.parentStaffEntry.parentMeasure
}

// Viewport-space Y of the top staff line of the system that contains `note`.
// The playback cursor's top sits exactly on this line, so anchoring measure-mode
// autoscroll here makes free MIDI mode and free playback (écoute) scroll
// identically — the measure rect's own top tracks the noteheads and can sit well
// below the staff, which left the top staff clipped under the sticky bars when
// jumping back to the top on a repeat. Returns null if the OSMD lookup fails.
function systemTopStaffLineY(note) {
  try {
    const system = graphicalMeasureForNote(note).parentMusicSystem
    const svgY = system.graphicalMeasures[0][0].stave.getYForLine(0)
    return svgYToViewport(svgY, svgNote(note).ownerSVGElement)
  } catch {
    return null
  }
}

function svgYToViewport(svgY, svg) {
  const point = svg.createSVGPoint()
  point.y = svgY
  return point.matrixTransform(svg.getScreenCTM()).y
}

function getSystemIndexForNote(note) {
  try {
    const parentMeasure = graphicalMeasureForNote(note)

    // Find which MusicSystem contains this measure (MusicSystems are in the first music page)
    const musicSystems = score.osmdInstance.graphic.musicPages[0].MusicSystems

    // Search for the measure in all systems
    for (let i = 0; i < musicSystems.length; i++) {
      const system = musicSystems[i]
      if (!system.graphicalMeasures) continue

      // graphicalMeasures is a 2D array: [staffIndex][measureIndex]
      for (const measureList of system.graphicalMeasures) {
        if (measureList?.includes(parentMeasure)) {
          return i
        }
      }
    }

    return 0
  } catch (error) {
    recordError(error, 'System holding a note could not be found')
    return 0
  }
}

function resetNotesFromIndex(fromIndex = 0, toIndex = score.allNotes.length - 1) {
  for (let i = fromIndex; i <= toIndex; i++) {
    const measureData = score.allNotes[i]
    if (!measureData) continue
    for (const noteData of measureData.notes) {
      clearMarks(noteData)
      noteData.played = false
      noteData.active = false
    }
  }
}

function resetProgress() {
  if (!score.osmdInstance) return
  dropPendingBeat()
  resetNotesFromIndex()
  resetPlaybackState()
}
