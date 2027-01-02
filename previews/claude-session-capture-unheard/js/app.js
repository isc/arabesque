import { initMidi, nativePairingAvailable, openNativePairing } from './midi.js?v=e270c480a172'
import { initMusicXML, repeatIndicatorClass } from './musicxml.js?v=e270c480a172'
import { initFingeringEditor } from './fingeringEditor.js?v=e270c480a172'
import { fingeringPad } from './fingeringPad.js?v=e270c480a172'
import { initNoteCircles } from './noteCircles.js?v=e270c480a172'
import { initPracticeTracker } from './practiceTracker.js?v=e270c480a172'
import { TWO_HANDS, handsKey } from './hands.js?v=e270c480a172'
import { formatDuration, formatDate, statusLabel, scorePageUrl, onForeground, onBackground, onIdle, nextPaint, withHands, passage, pickPassageMeasure, passageText, SESSION_CAPTURE_KEY } from './utils.js?v=e270c480a172'
import { initStorage } from './storage.js?v=e270c480a172'
import { initNoteLog, keepScoreNoteLogs } from './noteLog.js?v=e270c480a172'
import { initFragmentSuggestions } from './fragmentSuggestions.js?v=e270c480a172'
import { loadMxlAsXml } from './mxlLoader.js?v=e270c480a172'
import { injectFingerings } from './fingeringInjector.js?v=e270c480a172'
import { migrateFingeringRecord } from './fingeringKeys.js?v=e270c480a172'
import { initPlayback, getBPM } from './playback.js?v=e270c480a172'
import { initStrictPlaythrough } from './strictPlaythrough.js?v=e270c480a172'
import { initKeyboardHint, C8 } from './keyboardHint.js?v=e270c480a172'
import { createTempoPlan, createTempoTrainer, createRunLoop, isCleanRun, TARGET, STREAK, RANDOM_RATIOS } from './tempoTrainer.js?v=e270c480a172'
import { attemptVerdict } from './attemptVerdict.js?v=e270c480a172'
import { BPM_DEFAULT, BPM_MAX, BPM_MIN } from './bpmStepper.js?v=e270c480a172'
import { bpmField } from './bpmField.js?v=e270c480a172'
import { resultModal } from './resultModal.js?v=e270c480a172'
import { headerMenu } from './headerMenu.js?v=e270c480a172'
import { fetchNoteLogs, initAutoSync, triggerSync } from './autoSync.js?v=e270c480a172'
import { scopedKey } from './profiles.js?v=e270c480a172'
import { t, tn } from './i18n.js?v=e270c480a172'
import { recordError } from './errorLog.js?v=e270c480a172'
import { loadCatalog, fileUrl, isCollection } from './catalog.js?v=e270c480a172'
import { loadAbout } from './about.js?v=e270c480a172'
import { toggleBarExcerpt } from './scoreExcerpt.js?v=e270c480a172'
import { playthroughCharts, withRunLines, hotMeasures } from './playthroughHistory.js?v=e270c480a172'
import { goalLines, goalNews, goalsHint, memoryProgress, pieceFigures, pieceGoals, statusProgress } from './pieceGoals.js?v=e270c480a172'
import { firstPassIndexOf, runSize } from './noteExtraction.js?v=e270c480a172'
import { REINFORCEMENT_CLEAN_PASSES } from './reinforcement.js?v=e270c480a172'

// What the strict and training bands say once a passage's first bar is picked
// and its last is awaited: to click that bar, while a click would reach the
// band (see barClickOwner), and otherwise only where the passage starts. One
// copy for both: with one each, the training band missed the listening rule.
function armedRangeText(from, clickIsTheBands) {
  return t(clickIsTheBands ? 'score.loopHintEnd' : 'score.startAt', { n: from })
}

// What a strict loop makes of the tempo after a run, said under its verdict:
// back up a step on a streak played slower, or the slower one worth trying
// after a string of spoiled runs, which the band's button then offers.
function tempoCall({ raised, standing, bpm, failStreak }) {
  if (raised) return t('board.tempoUp', { bpm, streak: STREAK })
  return standing.slowerBpm ? t('board.trySlower', { n: failStreak }) : null
}

// A passage as the band names it, by its bars: "8", "8–9".
const barsLabel = (from, to) => (from === to ? String(from + 1) : `${from + 1}–${to + 1}`)

const percent = (ratio) => Math.round(ratio * 100)

// The dots of a goal, as the score's own (repeatIndicatorClass).
const goalDots = (banked, target, clean) => Array.from({ length: target }, (_, i) => repeatIndicatorClass(i, banked, clean))

// Redrawing a full score costs ~200ms, and dragging a window edge fires resize
// continuously — wait for the drag to settle before paying for it once.
const RESIZE_RELAYOUT_DEBOUNCE_MS = 250

// What the failure card says, per kind of failure.
const SCORE_LOAD_ERRORS = {
  offline: { title: 'score.offlineTitle', body: 'score.offlineBody', retry: false },
  failed: { title: 'score.failedTitle', body: 'score.failedBody', retry: true },
}

export function midiApp() {
  const midi = initMidi()
  const musicxml = initMusicXML()
  const fingeringEditor = initFingeringEditor({
    getOsmdInstance: musicxml.getOsmdInstance,
    getNoteDataByKey: musicxml.getNoteDataByKey,
    svgNote: musicxml.svgNote,
    graphicalMeasureForNote: musicxml.graphicalMeasureForNote,
  })
  const noteCircles = initNoteCircles({
    getOsmdInstance: musicxml.getOsmdInstance,
    getNoteDataByKey: musicxml.getNoteDataByKey,
    graphicalMeasureForNote: musicxml.graphicalMeasureForNote,
    keepClear: musicxml.keepDotsClearOf,
  })
  const storage = initStorage()
  const practiceTracker = initPracticeTracker(storage)
  const noteLog = initNoteLog({ storage, sessionId: () => practiceTracker.getCurrentSession()?.id })
  const fragmentSuggestions = initFragmentSuggestions({ storage, practiceTracker, noteLog, getAllNotes: musicxml.getAllNotes })
  const playback = initPlayback(midi.state)
  const strictPlaythrough = initStrictPlaythrough()
  // The on-screen keyboard; built in init(), where the page's state it reads is.
  let keyHint = null
  // The recording of the session, on a device that asked for it
  // (recordSessionIfAsked).
  let sessionCapture = null
  let micInput = null // mic mode's module, once it has been asked for
  // The browser drops this on its own whenever the page is hidden; kept so the
  // page can tell whether it still holds one (see requestWakeLock).
  let wakeLock = null
  // Settles when the MIDI handshake is done; awaited by markScoreReady().
  let midiReady = Promise.resolve()
  // The name the catalog gives the score under way (lookUpListing): null until
  // it has answered, and for a score it does not list.
  let listedName = null
  // The score as the page draws it, for the About window's extracts
  // (toggleAboutExcerpt): read on the first one the window unfolds, so a
  // fingering entered since it last opened shows on them, and let go as it
  // closes rather than kept for the session.
  let excerptXml = null
  // Orders the reinforcement refreshes fired at every measure boundary (see
  // refreshReinforcementSuggestions).
  let reinforcementRefreshSeq = 0
  // The loop strict runs are played in while one is on, running or paused: the
  // tempo trainer's, or a drill's steps to the click (createRunLoop).
  let runLoop = null
  // What a loop calls to cut the run under way short.
  const stopStrictRun = () => strictPlaythrough.stop()
  // The last strict run being filed. Awaited by anything that would otherwise
  // end the same session underneath it (see setMode): closing a session twice
  // credits its practice time twice.
  let strictRunRecorded = Promise.resolve()
  // What closes a session waits for the last that did, whoever asks: two
  // closing the same one at once — a tab tapped, or the page left, while a
  // finished piece is being filed — counted its practice twice. Caught, since a
  // chain left rejected skips every link after it.
  let sessionRolled = Promise.resolve()
  function afterLastRoll(step) {
    sessionRolled = sessionRolled.then(step).catch((error) => recordError(error, 'Session could not be filed'))
    return sessionRolled
  }
  // Files the session under way and opens the next one under `mode`: at the
  // end of a playthrough, whose session carries only that one, and at a change
  // of mode, whose practice is filed under the mode it was practised in.
  //
  // What was filed is worth pushing at once: runSync only takes sessions that
  // have ended, so a playthrough finished here would otherwise sit on this
  // device until the data page is opened. `sync: false` leaves it to a caller
  // that syncs later (the tempo trainer, at the end of its loop). The notes
  // played in the session go with it, written before it is closed.
  function rollSession(mode, { sync = true } = {}) {
    return afterLastRoll(async () => {
      await noteLog.flush()
      if ((await practiceTracker.toggleMode(mode)) && sync) triggerSync('session ended')
    })
  }

  // Opens the first session on a score just loaded, with its title and
  // measure count from the sheet; rollSession hands them on from there.
  function startFreshSession(scoreUrl, mode) {
    const metadata = musicxml.getScoreMetadata()
    practiceTracker.startSession(scoreUrl, metadata.title, metadata.composer, mode, metadata.totalMeasures)
  }

  // Both tempi — the one strict runs are played at and the one the piece is
  // listened to at — are the player's choice for that score, and are kept per
  // score so it survives a reload. An empty or half-typed field is not a
  // choice, so it is not remembered — nor is what the field does not accept,
  // the 11 and the 1 a 110 goes through as it is erased.
  //
  // Wrapped, like every other localStorage call here: a browser in private mode
  // throws on setItem, and a forgotten tempo is not worth losing the page over.
  // Per profile: one player's 60 BPM is not another's (profiles.js).
  const bpmKey = (name, scoreUrl) => scopedKey(`arabesque:${name}:${scoreUrl}`)

  function rememberBpm(name, scoreUrl, bpm) {
    if (!scoreUrl || !(bpm >= BPM_MIN && bpm <= BPM_MAX)) return
    try {
      localStorage.setItem(bpmKey(name, scoreUrl), String(bpm))
    } catch { /* storage unavailable */ }
  }

  function savedBpm(name, scoreUrl, fallback) {
    if (!scoreUrl) return fallback
    let stored = NaN
    try {
      stored = Number(localStorage.getItem(bpmKey(name, scoreUrl)))
    } catch { /* storage unavailable */ }
    return Number.isFinite(stored) && stored > 0 ? stored : fallback
  }

  // A browser without Web MIDI is told so once, then left alone: every score
  // opened is a page load, and stepping through a collection's parts met the
  // notice at each one. Per device rather than per profile — it is the
  // browser that lacks the API. The connect button still brings it back.
  const NO_MIDI_DISMISSED_KEY = 'arabesque:no-midi-dismissed'

  function noMidiDismissed() {
    try {
      return localStorage.getItem(NO_MIDI_DISMISSED_KEY) === '1'
    } catch {
      return false
    }
  }

  function rememberNoMidiDismissed() {
    try {
      localStorage.setItem(NO_MIDI_DISMISSED_KEY, '1')
    } catch { /* storage unavailable: told again at the next score */ }
  }

  return {
    ...headerMenu(),
    ...fingeringPad({ storage, fingeringEditor, noteCircles }),
    ...bpmField(),
    // The next run starts as the piece did (feedback b7682019).
    ...resultModal({ onOpen: () => keyHint.restart() }),
    bluetoothConnected: false,
    midiDeviceName: null,
    micActive: false,
    osmdInstance: null,
    // Which beat of the count-in bar is sounding (0 = not counting), and how
    // many the bar holds — the engine works that out from the time signature.
    countInBeat: 0,
    countInBeats: 0,
    // The engine's transport, mirrored: 'stopped' | 'playing' | 'paused'. ⏸
    // holds the piece without ending it, so the playback band has to outlive the
    // playing — "listening" below covers both, and is what the band and the ⏹ in
    // the modebar go by.
    playbackTransport: 'stopped',
    // Null until a score is loaded: the tempo it is heard at is the player's
    // for that score, and afterScoreLoad resolves it. Assigning it there is
    // also what pushes it to the engine (see the watch in init), so a default
    // here would be a second answer to a question the score has already been
    // asked.
    playbackBpm: null,
    playbackMeasure: 0,
    // Strict mode's transport: 'stopped' | 'playing' | 'paused', the last a
    // loop held by ⏸, its tempo and streak waiting for ▶ (tempoTrainer.js).
    strictTransport: 'stopped',
    // 'free', 'training', 'reinforcement' (training on a list the app picked)
    // or 'strict', moved by setMode alone. It was three booleans, written from
    // four places, which could disagree: the strict tab over a reinforcement,
    // or a training band gone for good after a reinforcement left by hand.
    // Free play's switches set it (metronomeOn, loopOn); strict mode's ▶/⏸,
    // in its band, runs the engine.
    mode: 'free',
    // The passage strict runs play: where a run starts — null while nobody
    // has picked a measure, which tells the marker on the score apart from a
    // run from the top, which needs none; a run reads it as `?? 0` — and where
    // it ends, null for the end of the score. See `passage` (utils.js).
    strictPassage: passage(null),
    strictBpm: BPM_DEFAULT,
    // The tempo trainer: strict runs of the passage in a loop, at the tempo
    // asked for or at varied ones (see tempoTrainer.js). Armed by the loop button
    // (strictPassage.loop) in place of a single run.
    trainerMode: TARGET,
    // What the band says about the loop under way.
    trainerStatus: null,
    // Training mode works a passage: one measure by default — the measure
    // clicked, the work moving on down the score once its three dots are
    // filled (`end` null) — or a range picked by its two ends, whose measures
    // are then drilled as one, joins and slurs between them included.
    trainingPassage: passage(0),
    // 🎹 in the training band: each beat played as one chord (setBlockChords
    // in musicxml.js). For the stint of training it is switched on in, and
    // offered only on a passage that suits it — advised on one whose runs
    // stalled at the bar line (sayBlockChords).
    blockChords: false,
    blockChordsFit: false,
    blockChordsAdvised: false,
    // Where a reinforcement stands on the ladder of the passage under way
    // (sayLadder in musicxml.js): null outside one.
    ladder: null,
    // By heart: the notes masked (toggleByHeart), and the bars the run under
    // way had to be shown again.
    byHeart: false,
    peeks: 0,
    // What the last go at the passage came to, in the band until the one after
    // it is under way, when it fades (attemptStarted): { seq, clean,
    // headline, detail, call, stale }, or null before the first. `call` is
    // what the strict loop does about it — the tempo up or down a step.
    attempt: null,
    // The training passage and its dots, as the engine says them (onPassage):
    // { from, to, banked, clean, target }, or null outside training.
    trainingBoard: null,

    // Read off the flag score.html's head script raised during parsing, so
    // Alpine agrees with the CSS about whether a score is on its way. Without
    // it x-show would put the onboarding card back on screen the moment Alpine
    // booted — osmdInstance is still null for the rest of the load — in front of
    // a score that was already coming.
    scoreLoading: document.documentElement.hasAttribute('data-loading-score'),
    // null | 'offline' (no copy here, and no network to get one) | 'failed'.
    scoreLoadError: null,
    get scoreLoadMessage() {
      const message = SCORE_LOAD_ERRORS[this.scoreLoadError]
      // Resolved here rather than in the template: the keys stay greppable, and
      // switching language reloads the page, so nothing can go stale.
      return {
        title: message ? t(message.title) : '',
        body: message ? t(message.body) : '',
        // Retrying an absent score with no network lands on this same card; the
        // library is the only move that can go anywhere.
        retry: Boolean(message?.retry),
      }
    },

    // scoreUrl is set only for scores loaded from the library, not for
    // local file uploads — the practice tracker keys on it.
    scoreUrl: null,
    scoreTitle: null,
    scoreComposer: null,

    // Set when the loaded score is one part of a collection (e.g. un
    // exercice de Hanon) — drives the part navigator in the topbar.
    collection: null,
    collectionIndex: 0,

    rightHandActive: true,
    leftHandActive: true,
    get activeHands() {
      return { right: this.rightHandActive, left: this.leftHandActive }
    },
    // The hands are not the player's to change: frozen by a strict run at its
    // start, or set step by step by a reinforcement.
    get handsAreSet() {
      return this.strictSessionOn || this.mode === 'reinforcement'
    },
    get isStrictPlaying() {
      return this.strictTransport === 'playing'
    },
    // A strict run under way, or a loop paused: what it was set up with — the
    // tempo, the loop, the hands — is fixed until it ends.
    get strictSessionOn() {
      return this.strictTransport !== 'stopped'
    },
    // What sets a strict run up — the tempo, the loop's progression — with the
    // metronome on, until a run starts.
    get strictSetup() {
      return this.mode === 'strict' && !this.strictSessionOn
    },
    // The keys go to strict mode's engine: with the metronome on, and on a
    // drill's step to the click (ladder.js).
    get keysToStrict() {
      return this.mode === 'strict' || Boolean(this.ladder?.click)
    },
    // Block chords are the drill's own engine's: not on a step to the click.
    get blockChordsOffered() {
      return this.blockChordsFit && !this.ladder?.click
    },
    // The words on ▶ / ⏸, as score.<key> and score.<key>Btn.
    get strictTransportWords() {
      return { playing: 'pause', paused: 'resume' }[this.strictTransport] ?? 'start'
    },

    // The About window (about.js): the catalog's note on the piece and its
    // composer, null for a score it has none for.
    aboutEntry: null,
    showAboutModal: false,
    aboutTab: 'piece',
    // The three tabs' HTML once read; whether reading them failed.
    aboutText: null,
    aboutFailed: false,

    showHistoryModal: false,
    // The history's tab in view: what to work on, the progress, the journal.
    historyTab: 'work',
    // Whether it has anything to work on: a status in reach, or bars missed.
    get historyHasWork() {
      return this.historyQuests.length > 0 || this.historyHotMeasures.length > 0
    },
    scoreHistory: [],
    // The session of the run whose delete is being confirmed.
    deletingRunId: null,
    historyHotMeasures: [],
    historyCharts: [],
    historyFigures: [],
    historyPieceStatus: null,
    statusLabel,
    historyQuests: [],
    historyGoals: [],
    goalsHint,
    measuresToReinforce: [],
    showMidiHelpModal: false,
    showNoMidiModal: false,

    // Container width the score is currently laid out for, so a height-only
    // resize doesn't pay for a redraw (see handleViewportResize).
    lastRelayoutWidth: null,

    // The on-screen keyboard (keyboardHint.js): whether it has come up, and the
    // notes it is showing, by name.
    keyHintVisible: false,
    keyHintCaption: [],
    // Where the player is asked for notes at their own pace — the only place
    // the keyboard has a use, or a blank by heart means anything. Not under a
    // run's results, where keys do not count: training opens them from inside
    // its last note, before the keyboard has had that key, which would
    // otherwise start the next wait.
    get askingForNotes() {
      return !!this.osmdInstance && this.mode !== 'strict' && !this.isListening && !this.showResultModal
    },
    // Not by heart, where the keyboard would name the notes the score is
    // hiding: the peek is the help there.
    get keyHintContext() {
      return this.askingForNotes && !this.byHeart
    },
    // By heart in free play, the bar under the cursor shaded: with no notes to
    // light up, nothing else says where the player is. The other modes shade
    // their passage, or move the green cursor.
    get currentBarShown() {
      return this.askingForNotes && this.byHeart && this.mode === 'free'
    },
    get keyHintShown() {
      return this.keyHintVisible && this.keyHintContext
    },

    async init() {
      // The engine says when the transport moves — ⏸, ▶, a seek, a tempo
      // change rebuilding the schedule, the last note — and the page mirrors it
      // from here, once, rather than from every control that can move it.
      playback.setOnTransportChange(() => this.syncPlaybackState())
      this.relayoutOnResize()
      keyHint = initKeyboardHint({
        owedGroup: musicxml.getOwedGroup,
        eligible: () => this.keyHintContext && document.visibilityState === 'visible',
        onVisibleChange: (visible) => { this.keyHintVisible = visible },
        onCaptionChange: (caption) => { this.keyHintCaption = caption },
      })
      this.$watch('strictBpm', () => { if (!this.bpmHold) this.commitBpm('strictBpm') })
      this.$watch('playbackBpm', () => { if (!this.bpmHold) this.commitBpm('playbackBpm') })

      // Startup errands, none of which has to finish before a score can be
      // drawn — they used to run one after another in front of the load.
      // practiceTracker.init() opens the database on its way, which is all the
      // render needs of it and it reads that itself (see
      // renderScoreWithFingerings); the rest — flushing a stashed session,
      // scanning for stranded ones, replaying the sessions once after a change
      // of rules — is housekeeping that grows with the user's history and is
      // only depended on when a new session starts (see loadScoreFromURL). The
      // MIDI handshake is nobody's prerequisite at all.
      const trackerReady = practiceTracker.init()
      midiReady = midi.connectAtLoad()
        .then((result) => {
          this.syncMidiState()
          if (result?.status === 'unsupported' && !noMidiDismissed()) this.showNoMidiModal = true
        })

      this.wireKeyboard()
      this.recordSessionIfAsked()
      this.wireScoreEngine()

      // Nothing is awaited in front of the load: the spinner the head script
      // raised is lowered only by the render or by reportScoreLoadFailure, so
      // whatever is waited on here can leave the page loading with nothing to
      // say. The database open sat here and did exactly that.
      const scoreUrl = new URLSearchParams(window.location.search).get('url')
      if (scoreUrl) await this.loadScoreFromURL(scoreUrl, trackerReady)

      this.followPageLifecycle()
    },

    // A narrower window lays the score out again, once it has stopped moving and
    // nothing holds the layout any more (holdsLayout).
    relayoutOnResize() {
      let relayoutTimer = null
      window.addEventListener('resize', () => {
        clearTimeout(relayoutTimer)
        relayoutTimer = setTimeout(() => this.handleViewportResize(), RESIZE_RELAYOUT_DEBOUNCE_MS)
      })
      this.$watch('holdsLayout', (held) => { if (!held) this.handleViewportResize() })
    },

    // The notes the keyboard sends, to whichever engine the mode gives them.
    wireKeyboard() {
      const NAVIGATE_BACK_KEY = C8 // the highest piano key: the least jarring sound

      midi.setCallbacks({
        onNotePlayed: (midiNote, velocity, lateBy) => {
          if (midiNote === NAVIGATE_BACK_KEY) {
            // Go back rather than to the library so its filters (stored in
            // the URL) that led here are preserved. Fall back to the library
            // if there's no in-app history to return to. Relative path: the
            // app is served statically (GitHub Pages) under a project subpath,
            // so an absolute "/library" would resolve off the base and 404.
            if (window.history.length > 1) {
              window.history.back()
            } else {
              window.location.href = 'library.html'
            }
            return
          }
          // The strict engine takes no key before ▶ — and neither does anything
          // else: the free engine used to, and a piece played through under the
          // strict tab opened the free results and filed a free session.
          if (this.keysToStrict) {
            noteLog.strictKeyDown(midiNote, velocity, strictPlaythrough.handleNoteOn(midiNote, lateBy))
            return
          }
          noteLog.keyDown(midiNote, velocity, this.micActive ? musicxml.hearNote(midiNote) : musicxml.activateNote(midiNote))
          keyHint.keyDown(midiNote)
        },
        onNoteReleased: (midiNote) => {
          noteLog.keyUp(midiNote)
          if (this.keysToStrict) {
            strictPlaythrough.handleNoteOff(midiNote)
            return
          }
          musicxml.deactivateNote(midiNote)
          keyHint.keyUp(midiNote)
        },
        onPedal: (value) => noteLog.pedal(value),
        // Without this the notes came through while the header still offered
        // to connect, and only pressing that button again refreshed it.
        onConnectionChange: () => this.syncMidiState(),
      })
    },

    // A device set to it on the capture page (dev/mic-capture.html) records
    // what its keyboard and its microphone make of the session, for mic mode
    // to learn from. Loaded there and nowhere else.
    async recordSessionIfAsked() {
      try {
        if (!localStorage.getItem(SESSION_CAPTURE_KEY)) return
        const { createSessionCapture } = await import('./sessionCapture.js?v=e270c480a172')
        sessionCapture = createSessionCapture({ score: () => this.scoreUrl })
        midi.setCallbacks({ onKeyboardMessage: sessionCapture.midi })
      } catch (error) {
        console.warn('Session capture unavailable', error)
      }
    },

    // What the score engine reports as the player goes: runs, measures, wrong
    // notes, the end of a drill, a bar clicked.
    wireScoreEngine() {
      musicxml.setCallbacks({
        onScoreCompleted: async ({ pace }) => {
          practiceTracker.markScoreCompleted({ pace })
          await rollSession(this.currentMode)

          window.scrollTo({ top: 0, behavior: 'smooth' })
          await this.showPieceComplete()

          await this.refreshReinforcementSuggestions()
        },
        onTrainingComplete: async () => {
          this.showTrainingDone(this.trainingPassage, REINFORCEMENT_CLEAN_PASSES)
          await rollSession(this.currentMode)
        },
        onMeasureStarted: (sourceMeasureIndex, startsPlaythrough, options) => {
          practiceTracker.startMeasureAttempt(sourceMeasureIndex, startsPlaythrough, this.activeHands, options)
        },
        onMeasureCompleted: (outcome) => {
          practiceTracker.endMeasureAttempt(outcome)
          // Not through a drill, which offers nothing while it lasts and says
          // when it is over (onLadder).
          if (this.mode !== 'reinforcement') this.refreshReinforcementSuggestions()
        },
        onIntervalJudged: (verdict) => practiceTracker.recordSteadiness(verdict),
        onWrongNote: (midiNote) => {
          practiceTracker.recordWrongNote()
          keyHint.wrongNote(midiNote)
        },
        onPlaythroughRestart: () => {
          practiceTracker.restartPlaythrough()
          this.peeks = 0
        },
        // By heart, a bar had to be shown again: in the note log, and counted
        // in the band (its attempt says it when it is filed).
        onPeek: (measureIndex) => {
          noteLog.peek(measureIndex)
          this.peeks++
        },
        askingForNotes: () => this.askingForNotes && document.visibilityState === 'visible',
        // A run that reached the end is over, results or not (one started from
        // a bar further on has none): the next starts as the piece did.
        onBackToTop: () => {
          keyHint.restart()
          this.peeks = 0
        },
        // Whether block chords are on is the engine's to say — it turns them
        // off itself on a passage they do not suit — and the note log hears
        // it from here, once per change.
        onBlockChords: ({ fit, advised, on }) => {
          this.blockChordsFit = fit
          this.blockChordsAdvised = advised
          this.blockChords = on
          noteLog.blockChords(on)
        },
        onReinforcementComplete: async (firstTries) => {
          await this.setMode('free')
          this.showReinforcementDone(firstTries)
        },
        // Null once the drill is over, finished or left: what is worth
        // drilling is read again then, for the hands it has given back.
        // A step to the click hands the keys to strict mode's engine, whose
        // marks go with it: what the next step lights is the drill's own.
        onLadder: (ladder) => {
          this.ladder = ladder
          if (!ladder?.click) strictPlaythrough.clearMarks()
          if (!ladder) this.refreshReinforcementSuggestions()
        },
        // A step of the ladder taken with one hand, or a drill giving back the
        // hands it was started with: the boxes show them, and everything that
        // goes by the hands ticked hears of it as it does of a box.
        onHandsChanged: ({ right, left }) => {
          this.rightHandActive = right
          this.leftHandActive = left
          this.followActiveHands()
        },
        onAttemptJudged: (attempt) => this.judgeAttempt(attempt),
        onAttemptStarted: () => this.attemptStarted(),
        onPassage: (board) => (this.trainingBoard = board),
        onMeasureClicked: (measureIndex) => {
          // A bar clicked while listening seeks playback there instead of
          // forcing a listen-from-the-top — live it jumps at once, paused it
          // picks where ▶ will start.
          if (this.barClickOwner === 'playback') {
            playback.seekToMeasure(measureIndex)
            return true
          }
          if (this.barClickOwner === 'strict') {
            this.pickStrictMeasure(measureIndex)
            return true
          }
          if (this.barClickOwner === 'training') {
            this.pickTrainingMeasure(measureIndex)
            return true
          }
          return false
        },
      })
    },

    // Once the score is up: the session's close as the page goes, the wake
    // lock as it comes back, and the sync.
    followPageLifecycle() {
      // This is the clean close, but its IndexedDB writes need the page to stay
      // alive long enough to commit — leaving mid-piece regularly stranded a
      // session. pagehide additionally drops a synchronous snapshot that the
      // next page load turns into a proper close. The next session is opened
      // with it: a page left can stay after all, the navigation called off, or
      // come back out of the back/forward cache, and what was played there with
      // no session to file it in was lost.
      window.addEventListener('beforeunload', () => afterLastRoll(() => practiceTracker.toggleMode(this.currentMode)))
      window.addEventListener('pagehide', () => practiceTracker.stashPendingSession())
      // The notes played since the last segment was written.
      onBackground(() => noteLog.leave())
      onIdle(() => noteLog.tidy())
      // Restored from the back/forward cache: the page was never destroyed and
      // the session is still live, so the snapshot must not be replayed.
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) practiceTracker.clearPendingSession()
      })
      // Coming back to the page: take the wake lock again, since being hidden
      // released it. Only with a score up — that's when the screen is watched
      // rather than touched.
      onForeground(() => {
        if (this.osmdInstance) this.requestWakeLock()
      })
      // This page syncs only when a session ends (rollSession), between runs:
      // not on open, not on tab-back. What it has to contribute goes up then,
      // and it displays no synced data to refresh. A pull rebuilds every
      // aggregate, which is no work for a moment with MIDI coming in.
      initAutoSync({ storage, practiceTracker }, { syncOnReturn: false })
    },

    syncMidiState() {
      this.bluetoothConnected = midi.state.midiConnected
      this.midiDeviceName = midi.state.midiInput?.name || null
      // The help modal is the "no keyboard found" screen. Once one is found it
      // has nothing left to say, and its retry button would be asking for a
      // connection that already happened.
      if (this.bluetoothConnected) this.showMidiHelpModal = false
      // A keyboard switched on while the mic listens would have every note
      // counted twice: once from its keys, once from its speakers.
      if (this.bluetoothConnected) this.stopMic()
      // And without a keyboard there is nothing to record the microphone
      // against, which mic mode, offered only then, has to find free: iOS may
      // mute one capture when a page asks for two.
      if (!this.bluetoothConnected) sessionCapture?.stop()
    },

    async connectMIDI() {
      const result = await midi.connectMIDI()
      this.syncMidiState()
      if (result?.status === 'unsupported') return (this.showNoMidiModal = true)
      // No keyboard found: say how to connect one. In the wrapper that is not
      // instructions but a system sheet (see midi.js).
      if (result?.status !== 'no_devices') return
      if (nativePairingAvailable()) openNativePairing()
      else this.showMidiHelpModal = true
    },

    // Mic mode (non-MIDI): detected notes are turned into synthetic MIDI
    // messages and fed through parseMidiMessage, as a keyboard's would be.
    // Loaded on demand — the listening is dead weight on every page that has
    // a keyboard.
    async toggleMic() {
      if (this.micActive) return this.stopMic()
      micInput ??= await import('./micInput.js?v=e270c480a172')
      this.micActive = await micInput.start({
        onMessage: midi.parseMidiMessage,
        due: (midiNote, lateBy) => (this.keysToStrict ? strictPlaythrough : musicxml).due(midiNote, lateBy),
        onEnded: () => (this.micActive = false),
        // No MIDI output is the only case mic mode is offered in, so ▶ Écouter
        // plays through the speakers, into the microphone.
        isPageSounding: () => this.isPlaying,
      })
    },

    // Even while it is still starting, the network on its way.
    stopMic() {
      micInput?.stop()
      this.micActive = false
    },

    closeNoMidiModal() {
      this.showNoMidiModal = false
      rememberNoMidiDismissed()
    },

    detectedOS() {
      // Asked first, because the user agent lies where it matters most: the
      // iPad wrapper sends a Macintosh one, and used to get macOS instructions
      // for a keyboard iOS pairs from a sheet of its own.
      if (nativePairingAvailable()) return 'ios'
      const ua = navigator.userAgent
      if (/Mac/.test(ua)) return 'mac'
      if (/Win/.test(ua)) return 'windows'
      return 'other'
    },

    async loadMusicXMLFromFile(file) {
      if (!file) return
      try {
        await musicxml.loadMusicXML(file)
        this.scoreUrl = null
        // None: the circles of the score it replaces are not this one's.
        noteCircles.load({})
        await this.afterScoreLoad()
        await this.markScoreReady()
      } catch (error) {
        // A file that is not a score is the player's mistake, not a fault.
        if (!error.notMusicXml) recordError(error, 'MusicXML file could not be loaded')
        alert(t(error.notMusicXml ? 'errors.invalidMusicXml' : 'errors.musicXmlLoad'))
      }
    },

    // `trackerReady` is the practice tracker's own init, which the render does
    // not wait on (see init) — only the session started below does.
    async loadScoreFromURL(url, trackerReady = Promise.resolve()) {
      this.scoreUrl = url
      this.lookUpListing(url) // fire-and-forget: the sheet never waits on it

      try {
        await this.renderScoreWithFingerings()
      } catch (error) {
        this.reportScoreLoadFailure(error)
        return
      }

      await trackerReady
      startFreshSession(url, 'free')

      // Suggestions from the score's recent history, before a note is played
      await this.refreshReinforcementSuggestions()
      await this.markScoreReady()
      // The notes of its last sessions at hand, those played elsewhere
      // included, for reading them back: once the page is quiet.
      onIdle(async () => {
        try {
          const sessions = await practiceTracker.getScoreSessions(url)
          await keepScoreNoteLogs({ storage, sessions, pull: (ids) => fetchNoteLogs(storage, ids) })
          // What came down can change what is worth drilling.
          fragmentSuggestions.forget()
          await this.refreshReinforcementSuggestions()
        } catch (error) {
          recordError(error, 'Note logs could not be kept')
        }
      })
    },

    // Marks the score page as ready to be driven: OSMD has painted, metadata
    // is captured, the practice session is started and the handlers are wired.
    // Set at the end of the load path rather than as soon as OSMD paints,
    // because "pixels are on screen" and "the page will answer input" are not
    // the same instant — tests that treated them as one had to bridge the gap
    // with a sleep.
    async markScoreReady() {
      // The keyboard is half of "will answer input", and it is connected in
      // parallel with the load rather than in front of it.
      await midiReady
      document.getElementById('score').dataset.renderComplete = Date.now()
    },

    // What the catalog says of the score at `url`: a part of a collection
    // brings its siblings, for the topbar's prev/next navigation, and a listed
    // score the name the page shows (captureScoreMetadata) and the bars it
    // slows or quickens (setTempi).
    async lookUpListing(url) {
      let catalog
      try {
        catalog = await loadCatalog()
      } catch (error) {
        recordError(error, 'The score catalog could not be read')
        return
      }
      const listed = catalog.byUrl.get(url)
      if (!listed) return
      if (isCollection(listed.score)) {
        this.collection = {
          title: listed.score.title,
          parts: listed.score.parts.map((part) => ({ ...part, url: fileUrl(catalog, part.file) })),
        }
        this.collectionIndex = listed.index
      }
      listedName = listed.name
      if (listed.about) this.aboutEntry = { about: listed.about, composer: listed.name.composer }
      musicxml.setTempi(listed.tempi)
      // The catalog usually answers before the sheet is parsed, and this does
      // nothing: afterScoreLoad names it then, ahead of its first draw.
      // Answering after, it names the bar at once and the sheet at its next
      // draw.
      this.captureScoreMetadata()
    },

    gotoPart(index) {
      const part = this.collection?.parts[index]
      if (!part) return
      window.location.href = scorePageUrl(part.url)
    },

    // The name the page shows, in its bar and at the head of the sheet: the
    // catalog's for a score it lists, as the library and the journal show it,
    // and the sheet's own for any other. The session opened on the score
    // takes it from the sheet too (startFreshSession).
    captureScoreMetadata() {
      if (!this.osmdInstance) return
      if (listedName) musicxml.nameSheet(listedName)
      const { title, composer } = musicxml.getScoreMetadata()
      this.scoreTitle = title || null
      this.scoreComposer = composer || null
      if (title) {
        document.title = `${title}${composer ? ' — ' + composer : ''} · ${t('score.pageTitle')}`
      }
    },

    async renderScoreWithFingerings() {
      const [{ xml, fingeringRecord }, circleRecord] = await Promise.all([this.fingeredXml(), storage.circles.get(this.scoreUrl)])
      noteCircles.load(circleRecord.circles)
      await musicxml.renderMusicXML(xml)
      await this.afterScoreLoad()
      noteCircles.repaint()
      this.setupFingeringHandlers()
      await this.migrateFingeringKeys(fingeringRecord)
    },

    // The score as the page draws it: its file, with the player's fingerings
    // written in. Both reads are independent: IndexedDB, and the score bytes
    // — on the first call already in flight since the head script.
    async fingeredXml() {
      const [fingeringRecord, xml] = await Promise.all([storage.fingerings.get(this.scoreUrl), loadMxlAsXml(this.scoreUrl)])
      return { xml: injectFingerings(xml, fingeringRecord.fingerings), fingeringRecord }
    },

    // A fingering used to be stored under the measure number the file printed,
    // which is a label and not an identity -- Satie's Gnossienne prints "0" on
    // all eleven of its measures, so one fingering was drawn on eleven notes.
    // Records written then are rewritten here, once, the first time the player
    // opens the score on this device: the key each note is filed under now, and
    // the key it was filed under then, both come out of the same walk over the
    // sheet, so the translation is exact rather than guessed at.
    //
    // After the load rather than before it, which costs a re-render, because
    // the old names cannot be read off the file. They were the *editor's*
    // spelling of the measure number -- OSMD's MeasureNumberXML, which is null
    // for the "X1" of a second ending -- where the injection reads the same
    // attribute with parseInt and gets NaN. Deriving them from the raw document
    // would mean reimplementing OSMD's parse of that attribute, which is the
    // second derivation this whole change exists to remove. So what the
    // injection could not place is added to OSMD's data model instead and drawn
    // by the light re-render a newly entered fingering takes -- no second parse
    // of the score.
    //
    // The record carries no "already migrated" mark: an old key is recognised
    // by its shape, so this heals whatever it is handed. The cost is that a
    // device still on the old build can push its legacy record back and have
    // the copies made again, including ones the player has since deleted. That
    // lasts as long as the old build does, and a stored flag would travel no
    // better than the keys themselves.
    //
    // The record keeps its updatedAt, and the version its last sync left is
    // translated along with it (migrateFingeringRecord). The rewrite is a
    // translation, not an edit: every device makes the same one from the same
    // record, so it has nothing to send the others -- and a device still on
    // the old build, which reads only the old names, would be sent a record
    // it shows nothing of. The cloud keeps the old names until the next real
    // edit, and each device translates them on its own first open. Written
    // only over the record as it was read at render time: a fingering entered
    // since stays, and the next open translates again.
    async migrateFingeringKeys(record) {
      const migrated = migrateFingeringRecord(record, musicxml.getLegacyFingeringKeyMap())
      if (!migrated) return
      await storage.fingerings.putIfUnchanged([{ record: migrated.record, read: record.updatedAt ?? 0 }])
      for (const key of migrated.added) {
        fingeringEditor.setFingeringInDataModel(key, migrated.record.fingerings[key])
      }
      if (migrated.added.length) this.rerenderScore()
    },

    // The score never arrived. A request that never reached a server (mxlLoader
    // tags it) means there is no copy here: sw.js caches a score as it is
    // opened, not the whole catalog, so one never opened on this device is
    // simply absent — an ordinary outcome offline rather than a fault, and the
    // only one a network fixes. Anything else is a real error.
    reportScoreLoadFailure(error) {
      recordError(error, 'Score could not be loaded')
      this.hideScoreSpinner()
      this.scoreLoadError = error?.unreachable ? 'offline' : 'failed'
    },

    async retryScoreLoad() {
      this.scoreLoadError = null
      this.scoreLoading = true
      document.documentElement.dataset.loadingScore = '1'
      await this.loadScoreFromURL(this.scoreUrl)
    },

    // The spinner is raised while the document is parsed, so only the page can
    // lower it — on the render that replaces it, or on a failure that never
    // will. Missing the second case left the page loading for good.
    hideScoreSpinner() {
      this.scoreLoading = false
      delete document.documentElement.dataset.loadingScore
    },

    async afterScoreLoad() {
      this.osmdInstance = musicxml.getOsmdInstance()
      // A verdict is a verdict on the piece it was played on. Another score
      // dropped in is another piece, and the notes the marks were keyed to are
      // not in it — so they go before the module can be asked to paint them
      // back onto it.
      strictPlaythrough.clearMarks()
      // As soon as OSMD has parsed the sheet — waiting for the render meant the
      // topbar sat on its "Partition" placeholder for the whole of it.
      this.captureScoreMetadata()
      // Wait for Alpine to update DOM (show #score container), then render
      await this.$nextTick()
      await nextPaint()
      await musicxml.renderScore({
        // Between OSMD's draw and its indexing pass: drop the spinner in the
        // same frame the score lands in (leave it up and its 70vh would push the
        // score below the fold), then hand the frame back so the score is
        // actually painted before indexing blocks the thread again.
        afterDraw: async () => {
          this.hideScoreSpinner()
          await nextPaint()
        },
      })
      fingeringEditor.alignFingeringLabelsToNoteheads()
      keyHint.mount(
        document.getElementById('key-hint-keys'),
        musicxml.getAllNotes().flatMap((m) => m.notes.map((n) => n.midiNumber)),
      )
      this.lastRelayoutWidth = document.getElementById('score').clientWidth
      this.strictBpm = this.keptBpm('strictBpm')
      this.playbackBpm = this.keptBpm('playbackBpm')
      await this.requestWakeLock()
    },

    // The tempo the piece is written at is where both fields start, until the
    // player has said otherwise for this score.
    keptBpm(field) {
      return savedBpm(field, this.scoreUrl, Math.round(getBPM(this.osmdInstance)))
    },

    // A screen wake lock is released as soon as the document is hidden — tab
    // switch, app backgrounded, screen off — and is never restored on the way
    // back, so it has to be taken again. Asking once when the score loaded left
    // the screen free to sleep for the rest of the session. Asking while one is
    // still held, on the other hand, only piles up sentinels: a score reloaded
    // in place (another file dropped, a retry) comes back through here.
    async requestWakeLock() {
      if (wakeLock && !wakeLock.released) return
      if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return
      try {
        wakeLock = await navigator.wakeLock.request('screen')
      } catch (err) {
        // Refused rather than absent: WebKit grants this in Safari proper
        // only. The iOS wrapper shims the API and keeps the screen awake
        // natively for as long as this page holds the lock.
        console.warn('Wake lock non disponible:', err)
      }
    },

    get isPlaying() {
      return this.playbackTransport === 'playing'
    },

    // Playing or held at a bar by ⏸ — either way the piece is on the stand and
    // the playback band is up. Only ⏹ (or the last note) puts it away.
    get isListening() {
      return this.playbackTransport !== 'stopped'
    },

    // The engine owns the transport; the page only mirrors what it says,
    // whenever it says it has moved (see the registration in init).
    syncPlaybackState() {
      this.playbackTransport = playback.transport
      this.playbackMeasure = playback.currentMeasureIndex
    },

    // A click on a bar belongs to one of the three things that can want it.
    // Listening wins: the piece being heard is steered bar by bar, and strict
    // mode's or training's passage can be picked once it is over. The bands
    // ask this, so only the one that would get the click offers it.
    get barClickOwner() {
      if (this.isListening) return 'playback'
      // Reinforcement drills a list the app chose; a bar clicked there is not
      // the player picking a passage, so it stays the plain jump it has been.
      if (this.mode === 'strict' || this.mode === 'training') return this.mode
      return null
    },

    // Puts the piece on the stand, from the top or from where ⏸ left it. Both
    // ▶ Écouter and the band's own ▶ come through here.
    async startListening() {
      try {
        await playback.play(musicxml.getAllNotes(), musicxml.getOsmdInstance())
      } catch (error) {
        recordError(error, 'The piano samples could not be loaded')
      }
    },

    // Puts the piece away. The one way the listening ends by hand, so ⏹, a mode
    // change and the start of a strict run all say it the same way — the last
    // two to a piece asked for whose samples are still coming, too.
    stopListening() {
      playback.stop()
    },

    async togglePlayback() {
      if (this.isListening) {
        this.stopListening()
        return
      }
      // A loop only pauses: listening to the passage is a breath like any
      // other, and ▶ takes the loop up after it.
      if (this.isStrictPlaying) this.toggleStrictPlaythrough()
      await this.startListening()
    },

    // ⏸ / ▶ in the playback band: holds the piece at the bar it has reached,
    // and picks it up from that same bar.
    async togglePlaybackPause() {
      if (this.isPlaying) playback.pause()
      else await this.startListening()
    },

    // Where a tempo is written down, whoever moved it. Skipped while a button
    // is held (see the watches in init): setTempo reschedules every remaining
    // note of the piece, which is not something to do eleven times a second on
    // a thumb's behalf, and the tempi passed through on the way are nobody's
    // choice. The release commits the one the press landed on.
    commitBpm(field) {
      rememberBpm(field, this.scoreUrl, this[field])
      if (field === 'playbackBpm') playback.setTempo(this[field])
    },

    // What the playback band says: where the piece is held, or how to move it.
    playbackBandText() {
      if (this.playbackTransport === 'paused') return t('score.playbackPausedAt', { n: this.playbackMeasure + 1 })
      return t('score.playbackHint')
    },

    // ▶ / ⏸ in the strict band. ⏸ stops a single run, and pauses a loop: the
    // run under way goes unjudged, and ▶ takes the loop up at the tempo and
    // streak it had reached (feedback 7f523e16).
    toggleStrictPlaythrough() {
      if (this.isStrictPlaying) {
        if (runLoop) this.pauseRunLoop()
        else strictPlaythrough.stop()
        return
      }

      this.stopListening()
      this.strictTransport = 'playing'
      this.paintStrictRange()
      if (runLoop) runLoop.resume()
      // A drill sets the hands of its steps itself (onHandsChanged).
      else if (this.mode === 'reinforcement') this.startClickRuns()
      else {
        // A field emptied, or at 0, names no tempo to click at.
        if (!(this.strictBpm > 0)) this.strictBpm = this.keptBpm('strictBpm')
        strictPlaythrough.setActiveHands(this.activeHands)
        if (this.strictPassage.loop) this.startTempoTrainer()
        else this.startStrictRun(this.strictBpm).then((result) => this.finishSingleRun(result))
      }
    },

    // One strict run at `bpm`, resolving with the engine's result once it is
    // over — and filed in the journal on the way. Of the selected passage, but
    // for a drill's, whose bars, where in the first it starts (`from`) and
    // the notes of them it owes (`owes`) are the drill's (clickRun in
    // musicxml.js). What follows a filing — the cloud sync and the
    // reinforcement suggestions, which read the score's whole history back —
    // is the caller's, once the run or the loop is over (settleStrictRuns).
    startStrictRun(bpm, { start = this.strictPassage.start, end = this.strictPassage.end, from, owes } = {}) {
      return new Promise((resolve) => {
        strictPlaythrough.start({
          bpm,
          allNotes: musicxml.getAllNotes(),
          osmdInstance: musicxml.getOsmdInstance(),
          // No pick means from the top — and index 0 is also what tells the
          // engine the run covers the whole score, so the journal sees it.
          knownLateBy: this.micActive ? micInput.KNOWN_LATE_BY_MS : 0,
          startMeasureIndex: start ?? 0,
          endMeasureIndex: end,
          staysPut: () => musicxml.passageStaysPut(start ?? 0, end),
          from,
          owes,
          onAttemptStarted: () => this.attemptStarted(),
          onMissed: (note) => noteLog.missed(note),
          onCountIn: ({ beat, beats }) => {
            this.countInBeat = beat
            this.countInBeats = beats
          },
          onComplete: (result) => {
            this.countInBeat = 0
            // Not awaited here: the run is already fully described by
            // `result`, and only a run of the whole piece waits to be filed
            // before its result (showSingleRunResult). Chained, so that one
            // await covers every run a loop has filed —
            // and caught, since a chain left rejected skips every link after
            // it: one run that failed to file would silently drop all the
            // others on the page, and throw from setMode's await.
            strictRunRecorded = strictRunRecorded
              .then(() => this.recordStrictRun(result))
              .catch((error) => recordError(error, 'Strict run could not be recorded'))
            resolve(result)
          },
        })
      })
    },

    // The run is over: its result shown, then what follows its filing — the
    // sync and the suggestions, which need not hold the result up.
    async finishSingleRun(result) {
      this.strictTransport = 'stopped'
      this.paintStrictRange()
      if (!result.aborted) await this.showSingleRunResult(result)
      await this.settleStrictRuns()
    },

    // A clean finish resets the start point so the next ▶ replays from the
    // top; aborted runs keep it for retry from the same spot. A run of the
    // whole piece ends as a free one does — its records, its ranking, its
    // chart — once it is filed with the others (feedback dad36859: the strict
    // end said a figure and nothing else).
    async showSingleRunResult({ verdict, faults, completed }) {
      this.resetStrictRange()
      if (!completed || !this.scoreUrl) {
        this.showStrictResult(verdict, faults)
        return
      }
      await strictRunRecorded
      await this.showPieceComplete({ verdict, faults })
    },

    // A piece played through, freely or to the click: its result, with the
    // runs filed before it and what it did for the piece's goals.
    async showPieceComplete(strictRun) {
      const runs = this.scoreUrl ? await practiceTracker.getAllPlaythroughs(this.scoreUrl) : []
      this.showScoreComplete(runs, goalNews(runs, runSize(musicxml.getAllNotes())), strictRun)
    },

    // Runs the passage in a loop until it has come out clean at its tempo or
    // the session ends (endStrictSession), then sums it up in the result modal.
    async startTempoTrainer() {
      const plan = createTempoPlan({ mode: this.trainerMode, bpm: this.strictBpm })
      const trainer = createTempoTrainer({
        plan,
        runOnce: (bpm) => {
          this.trainerStatus = { bpm, run: plan.runs.length + 1, ...plan.standing }
          return this.startStrictRun(bpm)
        },
        abortRun: stopStrictRun,
        // The streak moves as soon as the run is judged, not a pause later, and
        // the band says what the run came to and what it calls for.
        onRun: ({ faults }, clean) => {
          this.trainerStatus = { ...this.trainerStatus, ...plan.standing }
          this.judgeAttempt({ clean, faults }, tempoCall(plan))
        },
      })
      await this.playRunLoop(trainer)
      this.paintStrictRange()
      this.trainerStatus = null
      this.showTrainerSummary({ ...trainer.summary(), runs: plan.runs })
      await this.settleStrictRuns()
    },

    // The slower tempo the band offers, taken: the run under way starts over at
    // it, and a paused loop goes on at it.
    slowLoopDown() {
      this.trainerStatus = { ...this.trainerStatus, ...runLoop.slowDown() }
      this.attempt = null
    },

    // ▶ on a drill's step to the click (ladder.js): strict runs of its
    // passage at the step's tempo, the drill climbing on each as it comes in.
    // One after another while the drill keeps to the click on that passage —
    // a hand alone or a slower click included — and paused as a loop is.
    startClickRuns() {
      return this.playRunLoop(createRunLoop({
        runOnce: () => {
          const { bpm, ...bars } = musicxml.clickRun()
          return this.startStrictRun(bpm, bars)
        },
        abortRun: stopStrictRun,
        onRun: ({ verdict, faults }) => {
          if (!musicxml.judgeClickRun({ clean: isCleanRun(verdict), faults })) runLoop.stop()
        },
      }))
    },

    // Strict runs in a loop until it is stopped, the loop ending the session
    // they are played in.
    async playRunLoop(loop) {
      runLoop = loop
      await loop.start()
      runLoop = null
      this.strictTransport = 'stopped'
    },

    // A loop held, the run under way unjudged — and what was played until
    // then settled, as the end of a loop settles it: a pause may be the last
    // thing done before the page is left.
    async pauseRunLoop() {
      runLoop.pause()
      this.strictTransport = 'paused'
      this.paintStrictRange()
      await this.settleStrictRuns()
    },

    // The run or loop under way, paused or not, over: ⏹ beside a paused loop,
    // and whatever picks another passage, another way of running it or
    // another mode.
    endStrictSession() {
      if (runLoop) runLoop.stop()
      else strictPlaythrough.stop()
    },

    // A click sets where a run starts. With the loop on, the next click
    // further along sets where the passage ends; the one after starts over.
    pickStrictMeasure(measureIndex) {
      this.endStrictSession()
      const { start, end, armed } = pickPassageMeasure(measureIndex, this.strictPassage)
      this.selectStrictPassage(start, end, armed)
    },

    // A passage the player picks, as opposed to the plumbing below. The last
    // run's marks are a verdict on the passage that was selected when it was
    // played, so picking another one takes them off: a note marked wrong in a
    // bar the new loop leaves out stays lit over work nobody is doing
    // (feedback b9d60a2b). Not in setStrictRange — a run that finishes resets
    // the start point through it, and that one has just earned its marks.
    selectStrictPassage(start, end, armed) {
      strictPlaythrough.clearMarks()
      this.attempt = null
      this.setStrictRange(start, end, armed)
    },

    // `armed` belongs to the selection, so the setter writes it — a caller that
    // set it afterwards would be overwriting what this line had just said.
    setStrictRange(start, end, armed = false) {
      Object.assign(this.strictPassage, { start, end, armed })
      this.paintStrictRange()
    },

    // Back to a run from the top, with no marker on the score.
    resetStrictRange() {
      this.setStrictRange(null, null)
    },

    // The marker says where the *next* run starts. Once one is under way the
    // cursor says where the music is, and a square still sitting on a measure
    // the player passed bars ago only misleads (feedback 945d80b4) — so it
    // comes off for the length of the run and comes back, with the start point
    // a run stopped short keeps.
    //
    // Called at every move of the three values it reads. Clicking a measure
    // mid-run therefore paints twice: setStrictRange runs while the stop it
    // asked for is still on its way down, so the marker only lands on the
    // repaint that the end of the run triggers.
    paintStrictRange() {
      const show = this.mode === 'strict' && !this.isStrictPlaying
      musicxml.markStrictRange(show ? this.strictPassage.start : null, this.strictPassage.end)
    },

    toggleBlockChords() {
      this.setBlockChords(!this.blockChords)
    },

    // The engine answers through onBlockChords, which the note log hears:
    // what is played in block chords is no run of the passage as written,
    // and its analysis has to know (noteLogAnalysis.js).
    setBlockChords(on) {
      musicxml.setBlockChords(on)
      // The passage starts over another way: the last go was played as written.
      this.attempt = null
    },

    // Free play's third switch: the notes masked, for the piece to be played
    // from memory in whichever engine the other two say (byHeart in
    // musicxml.js). The count of the bars shown again starts over with it.
    toggleByHeart() {
      this.byHeart = !this.byHeart
      this.peeks = 0
      musicxml.setByHeart(this.byHeart)
      practiceTracker.setByHeart(this.byHeart)
      noteLog.byHeart(this.byHeart)
    },

    // The band's button: the bar under the cursor shown again.
    peekAtBar() {
      musicxml.peek()
    },

    // Free play's two switches, in the modebar: the click — strict mode's
    // engine — and a passage worked over and over, to the click (strict
    // mode's loop) or as the notes come (training, a bar at a time until a
    // passage is picked by its two ends). Which engine judges the notes is
    // what the two say.
    get metronomeOn() {
      return this.mode === 'strict'
    },
    get loopOn() {
      return this.metronomeOn ? this.strictPassage.loop : this.currentMode === 'training'
    },

    toggleMetronome() {
      return this.switchTo({ metronome: !this.metronomeOn, loop: this.loopOn })
    },

    // With the metronome on, the loop is strict mode's own, and its end the
    // loop's: a single run goes to the end.
    toggleBoucle() {
      if (!this.metronomeOn) return this.switchTo({ metronome: false, loop: !this.loopOn })
      this.strictPassage.loop = !this.strictPassage.loop
      this.selectStrictPassage(this.strictPassage.start, null)
    },

    // Into the engine the switches say. A passage picked is carried over where
    // the loop stays on: the same bars, to the click or not.
    async switchTo({ metronome, loop }) {
      const { start, end } = this.metronomeOn ? this.strictPassage : this.trainingPassage
      const kept = loop && this.loopOn && end != null
      await this.setMode(metronome ? 'strict' : loop ? 'training' : 'free')
      if (metronome) {
        this.strictPassage.loop = loop
        if (loop) this.selectStrictPassage(kept ? start : null, kept ? end : null)
      } else if (kept) {
        this.setTrainingRange(start, end)
      }
    },

    // A click says which measure to work. With 🔁 on, the next click at or
    // after it closes the passage; the one after that starts the pick over.
    pickTrainingMeasure(measureIndex) {
      const { start, end, armed } = pickPassageMeasure(measureIndex, { ...this.trainingPassage, loop: true })
      this.setTrainingRange(start, end, armed)
    },

    // The engine normalises what it is given — a passage whose first bar the
    // ticked hand rests through starts where that hand actually plays — so what
    // it hands back is the passage being worked, and that is what the page
    // shows. Storing the raw click indices instead would let the band name a
    // passage other than the one under the cursor.
    setTrainingRange(start, end, armed = false) {
      const range = musicxml.setTrainingRange(start, end)
      Object.assign(this.trainingPassage, { start: range.start, end: range.end, armed })
      // What the last repetition came to was of another passage.
      this.attempt = null
    },

    // The page's side of the passage only. The engine clears its own whenever
    // it is handed a mode — entering training, or being given a reinforcement
    // list — so pushing this one back at it would only jump the cursor around.
    //
    // Strict mode's loop is kept across modes (switchTo sets it), where
    // training's is training itself.
    resetTrainingRange() {
      Object.assign(this.trainingPassage, passage(0))
    },

    // What the training band says: what has to come out clean, and — while a
    // passage is being picked — which bar to click next. How many clean runs
    // that takes is the engine's number, not a literal in forty locale strings.
    trainingBandText() {
      const from = this.trainingPassage.start + 1
      const times = REINFORCEMENT_CLEAN_PASSES
      // Which bar to click is only said while the click is training's:
      // listening takes it over (see barClickOwner).
      const clickIsTraining = this.barClickOwner === 'training'
      if (this.trainingPassage.armed) return armedRangeText(from, clickIsTraining)
      if (this.blockChords) return t('score.blockChordsHint')
      // Training is the Boucle switch on: until a passage is picked, the band
      // says how, as the work goes a bar at a time meanwhile.
      if (this.mode === 'training' && this.trainingPassage.end == null && clickIsTraining) return t('score.loopHint')
      // What the last repetitions of a drill call for, ahead of what its
      // passage does: that is said for as long as it is up.
      const called = this.ladderCall()
      if (called) return called
      if (this.blockChordsAdvised) return t('score.blockChordsAdvice', { button: t('score.blockChordsBtn') })
      if (this.mode === 'reinforcement') return this.ladderAsk() ?? t('score.reinforcementHint', { times })
      // A passage of one bar is allowed, and "bars 5 to 5" is not a sentence.
      if (this.trainingPassage.end != null) return passageText('score.trainingPassage', this.trainingPassage, { times })
      return t('score.trainingHint', { times })
    },

    // What the last goes of a drill call for — steadier, a step down — or
    // null when they call for nothing, and outside a drill.
    ladderCall() {
      if (!this.ladder) return null
      const { down, hint, click } = this.ladder
      if (hint === 'steady') return t('score.ladderSteady')
      return down ? t(`score.ladderDown.${down}`, { click }) : null
    },

    // What a drill asks for on the step under way (score.ladderAsk in the
    // catalogs, by the step's kind) — which passage of how many it is, and
    // the tempo of its click, the board says beside it. A step stepped down
    // to is said by ladderCall instead. Null for a ladder with nothing to say:
    // a clean repetition a turn, which the band's own line already asks for.
    ladderAsk() {
      if (!this.ladderShown) return null
      return t(`score.ladderAsk.${this.ladder.kind}`)
    },

    // Whether the band shows the ladder under way: not one with nothing to
    // show.
    get ladderShown() {
      return Boolean(this.ladder?.guided)
    },

    // Its steps, named (score.ladderName), for the row the band shows of them.
    get ladderSteps() {
      if (!this.ladderShown) return []
      return this.ladder.steps.map((step) => ({ ...step, name: t(`score.ladderName.${step.kind}`) }))
    },

    // The step under way, as the board's tile says it: which of how many, and
    // what is played on it — the hand stepped down to, while there is one.
    get ladderStep() {
      const steps = this.ladderSteps
      const n = steps.findIndex((step) => step.now) + 1
      const name = t(`score.ladderName.${this.ladder?.kind}`)
      const click = this.ladder?.click
      return { label: t('board.step', { n, of: steps.length }), name: click ? t('score.ladderAtClick', { name, click }) : name }
    },

    // A go at the passage is over, and judged: the band says what it came to.
    judgeAttempt({ clean, faults }, call = null) {
      this.attempt = { ...attemptVerdict({ clean, faults }), call, seq: (this.attempt?.seq ?? 0) + 1, stale: false }
    },

    // The next go is under way: the verdict of the one before fades, but stays
    // to be read.
    attemptStarted() {
      if (this.attempt) this.attempt.stale = true
    },

    // The band's board, left to right: the passage being worked, its goal as
    // dots, then what the last go at it came to (attempt) with what comes
    // next under it — or, before a go, what to do. A part is null where there
    // is nothing to show.
    get board() {
      if (this.mode === 'free') return this.byHeartBoard()
      return this.mode === 'strict' ? this.strictBoard() : this.trainingBoardParts()
    },

    // Free play has a band by heart only: what the switch does, and how many
    // bars the run under way had to be shown.
    byHeartBoard() {
      return {
        passage: this.peeks > 0 && { label: t('board.peeks'), value: String(this.peeks) },
        goal: null,
        call: null,
        hint: t('board.byHeart'),
      }
    },

    // A board with nothing on it but its hint — a strict run with no loop —
    // which then takes no more height than it needs (styles.css).
    get boardBare() {
      const { passage, goal } = this.board
      return !passage && !goal && !this.ladderShown && !this.attempt
    },

    // A strict loop's: the passage looped, the run under way and its tempo,
    // the streak that ends it — or, slowed down, takes it back up a step — and
    // what the last run calls for.
    strictBoard() {
      const { start, end, loop } = this.strictPassage
      const status = this.trainerStatus
      const looped = loop && start != null && end != null
      const bars = musicxml.getAllNotes()
      return {
        passage: looped && {
          label: status ? t('board.run', { n: status.run, bpm: status.bpm }) : t('board.loop'),
          value: barsLabel(bars[start].sourceMeasureIndex, bars[end].sourceMeasureIndex),
        },
        goal: looped && this.trainerMode === TARGET && {
          label: status?.towardsBpm ? t('board.towards', { bpm: status.towardsBpm }) : t('board.clean'),
          dots: goalDots(status?.cleanStreak ?? 0, STREAK, true),
        },
        call: this.attempt?.call,
        hint: this.strictBandText(),
      }
    },

    // Training's: the bar or passage under work — which of a drill's passages
    // it is — and its dots; under the verdict, in a drill or in block chords,
    // what the band asks of the next go: the step under way and its tempo, or
    // what the last goes call for. Plain training asks the same thing every
    // time, and the dots say it.
    trainingBoardParts() {
      const board = this.trainingBoard
      const hint = this.trainingBandText()
      return {
        passage: board?.from != null && {
          label: this.ladder
            ? t('score.ladderPassage', { n: this.ladder.passage, of: this.ladder.passages })
            : tn('board.bars', board.to - board.from + 1),
          value: barsLabel(board.from, board.to),
        },
        goal: board && { label: t(this.ladder ? 'board.rounds' : 'board.clean'), dots: goalDots(board.banked, board.target, board.clean) },
        call: this.mode === 'reinforcement' || this.blockChords || this.blockChordsAdvised ? hint : null,
        hint,
      }
    },

    // What the strict band says before a run.
    strictBandText() {
      if (this.strictTransport === 'paused') return t('board.paused', { resume: t('score.resume'), end: t('score.endLoopBtn') })
      const from = (this.strictPassage.start ?? 0) + 1
      // What clicking a bar does is only worth saying while the click is
      // strict mode's: listening takes it over, and the playback band says so
      // for itself. Where the passage stands is still worth saying either way.
      const clickIsStrict = this.barClickOwner === 'strict'
      if (!this.strictPassage.loop) {
        if (from > 1) return t('score.startAt', { n: from })
        return clickIsStrict ? t('score.strictHint') : ''
      }
      if (this.strictPassage.armed) return armedRangeText(from, clickIsStrict)
      if (this.strictPassage.end != null) {
        return t(`board.ready.${this.trainerMode}`, { streak: STREAK, bpm: this.strictBpm, from: percent(RANDOM_RATIOS[0]), to: percent(RANDOM_RATIOS.at(-1)) })
      }
      if (from > 1) return t('score.loopRangeOpen', { from })
      return clickIsStrict ? t('score.loopHint') : ''
    },

    // A strict run is practice like any other, and until it was filed here it
    // left no trace at all: its notes go to the strict engine instead of the
    // score's cursor, so none of the measure callbacks that feed the tracker in
    // free mode ever fire. The engine hands back the run measure by measure,
    // already timed at the tempo it was played at, and says whether it counts
    // as the piece played in full. A run nobody played to (the metronome
    // ticking on an empty keyboard) is not practice and is not recorded.
    async recordStrictRun(result) {
      if (!this.scoreUrl || !result.measures.length) return
      const { hit, offTempoEarly, offTempoLate, wrongNotes } = result.verdict
      if (hit + offTempoEarly + offTempoLate + wrongNotes === 0) return
      // A drill's run to the click is a go at its passage, filed with the
      // drill's others in the session it goes on in.
      if (this.mode === 'reinforcement') {
        practiceTracker.recordDrillRun(result.measures)
        return
      }

      practiceTracker.recordStrictRun(result)
      // One session per run: a session carries at most one playthrough, and
      // ending it here is what credits the practice time to the journal.
      await rollSession('strict', { sync: false })
    },

    // What follows the filing of a run, or of a loop's worth of them, once
    // they are filed. Not the suggestions through a drill, which offers
    // nothing while it lasts and reads them again when it is over (onLadder).
    async settleStrictRuns() {
      await strictRunRecorded
      triggerSync('session ended')
      if (this.mode !== 'reinforcement') await this.refreshReinforcementSuggestions()
    },

    // Reinforcement is a flavor of training, so currentMode reports
    // 'training' for it — the Boucle switch stays on through it.
    get currentMode() {
      return this.mode === 'reinforcement' ? 'training' : this.mode
    },

    // The one way the page changes mode: free play's switches, the
    // reinforcement badge and the end of a reinforcement, finished or left,
    // all come through here. What the mode being left had running or lit is
    // put away, and the session follows. The mode already on changes nothing.
    async setMode(name, measuresToReinforce = []) {
      if (name === this.mode) return
      return this.enterMode(name, measuresToReinforce)
    },

    async enterMode(name, measuresToReinforce = []) {
      // A piece playing itself competes with the player's hands.
      this.stopListening()
      if (this.strictSessionOn) {
        this.endStrictSession()
        // The run stopped by the switch closes the session it was played in;
        // the mode being switched to opens the next one. Sequenced, or the two
        // ends race and the session is credited twice.
        await strictRunRecorded
      }
      if (this.mode === 'strict') this.resetStrictRange()
      if (this.blockChords) this.setBlockChords(false)
      // A mode is entered on the whole piece: a passage picked in a previous
      // stint of training is not what the player asked for by switching.
      this.resetTrainingRange()
      // A mode switch starts on a clean score: whatever is lit on it — a
      // strict run's verdict, the notes a free or training run played —
      // belongs to the run that lit it, and that run is over. The two halves
      // are cleared by their own module, the second as the engine takes up
      // the new mode. Where the last run went wrong or hesitated is the
      // exception: that is what training is about to work on, so those marks
      // stay until the first note played there — except under strict mode's
      // verdict, which comes in the same colours.
      strictPlaythrough.clearMarks()
      if (name === 'strict') musicxml.clearVerdictMarks()
      this.attempt = null
      this.trainingBoard = null
      this.mode = name
      // Before the engine moves: a reinforcement starts its first measure at
      // once, and a measure started on the session being closed goes with it.
      await rollSession(this.currentMode)
      // The click the drill's last turns are played to is the tempo the
      // player works the piece at in strict mode, if they have set one.
      if (name === 'reinforcement') musicxml.setReinforcementMode(measuresToReinforce, { bpm: savedBpm('strictBpm', this.scoreUrl, null) })
      else musicxml.setTrainingMode(name === 'training')
      // A new mode is a new start: a wait only counts again from the next key.
      keyHint.rest()
    },

    dismissKeyHint() {
      keyHint.dismiss()
    },

    // Close whichever modal is currently open when Escape is pressed, the
    // menu's layers first (closeMenuLayer). The fingering modal manages its own
    // keyboard handling (digits / backspace / enter / escape), so it is
    // intentionally not handled here.
    handleEscape() {
      if (this.closeMenuLayer()) return
      if (this.showResultModal) return this.closeResultModal()
      if (this.showHistoryModal) return (this.showHistoryModal = false)
      if (this.showAboutModal) return this.closeAbout()
      if (this.showMidiHelpModal) return (this.showMidiHelpModal = false)
      if (this.showNoMidiModal) this.closeNoMidiModal()
    },

    // Refreshed at every measure boundary, so the badge shows up as soon as a
    // passage has been fumbled rather than at the end of a playthrough. Reads
    // are ordered by sequence number: at that rate a slow one could otherwise
    // land on top of a fresher result.
    //
    // The list belongs to the hands ticked (feedback 0868d96f): what was
    // fumbled with the left hand alone is offered when the left hand alone is
    // on, and the label says so whenever it is not both.
    async refreshReinforcementSuggestions() {
      const seq = ++reinforcementRefreshSeq
      const measures = await fragmentSuggestions.suggestions(this.scoreUrl, handsKey(this.activeHands))
      if (seq === reinforcementRefreshSeq) this.measuresToReinforce = measures
    },

    // Shown only over a list, all of whose measures share the hands it was read
    // for. `words` as withHands takes it: the visible label says MD, the name
    // read aloud says the hand in full.
    reinforceLabel(words) {
      const items = this.measuresToReinforce
      return withHands(t('score.reinforce', { what: tn('score.passagesCount', items.length) }), items[0]?.hands ?? TWO_HANDS, words)
    },

    // From free play, metronome on or not, mid-piece or not: setMode puts
    // away what was under way, the strict run included.
    startReinforcementMode() {
      return this.setMode('reinforcement', this.measuresToReinforce)
    },

    // `changed` is the hand just ticked or unticked. No hand at all plays
    // nothing, so unticking the only hand ticked swaps to the other: from MD
    // alone, one click gives MG alone (feedback 65538ec6).
    updateActiveHands(changed) {
      if (!this.rightHandActive && !this.leftHandActive) {
        if (changed === 'right') this.leftHandActive = true
        else this.rightHandActive = true
      }
      musicxml.setActiveHands(this.activeHands)
      this.followActiveHands()
      this.refreshReinforcementSuggestions()
    },

    // The hands ticked changed, by a box or by the engine (onHandsChanged):
    // what else goes by them.
    followActiveHands() {
      strictPlaythrough.setActiveHands(this.activeHands)
      practiceTracker.setActiveHands(this.activeHands)
      noteLog.hands(this.activeHands)
      playback.setHands(this.activeHands)
    },

    async openAbout() {
      this.showAboutModal = true
      if (this.aboutText) return
      try {
        this.aboutText = await loadAbout(this.aboutEntry)
        this.aboutFailed = false
      } catch (error) {
        this.aboutFailed = true
        recordError(error, 'The About window could not be read')
      }
    },

    closeAbout() {
      this.showAboutModal = false
      excerptXml = null
    },

    // A bar link tapped in the About window unfolds its bars, or folds them.
    toggleAboutExcerpt(event) {
      const link = event.target.closest('.pt-bar-link')
      if (!link) return
      toggleBarExcerpt(link, async () => (await (excerptXml ??= this.fingeredXml())).xml).catch((error) =>
        recordError(error, 'An extract of the score could not be drawn')
      )
    },

    async openScoreHistory() {
      if (!this.scoreUrl) return
      await this.loadScoreHistory()
      this.deletingRunId = null
      // It opens on what to work on; on the progress once nothing is left.
      this.historyTab = this.historyHasWork ? 'work' : 'progress'
      this.showHistoryModal = true
    },

    // Everything the modal shows is made here, once, as it opens and again as
    // a run leaves it.
    async loadScoreHistory() {
      const [history, aggregate] = await Promise.all([
        practiceTracker.getScoreHistory(this.scoreUrl),
        storage.getAggregate(this.scoreUrl),
      ])
      this.scoreHistory = history.map(withRunLines)
      const runs = history.flatMap((d) => d.fullPlaythroughs)
      this.historyFigures = pieceFigures(aggregate, history.reduce((sum, d) => sum + (d.totalPracticeTimeMs || 0), 0))
      this.historyPieceStatus = aggregate?.status ?? null
      this.historyCharts = playthroughCharts(runs)
      this.historyHotMeasures = hotMeasures(aggregate)
      // A row is written as soon as a title is known: a piece not played yet
      // has no history to set anything against.
      const played = history.length > 0
      const size = runSize(musicxml.getAllNotes())
      this.historyQuests = played ? [statusProgress(aggregate, size.bars), memoryProgress(aggregate, size.bars)].filter(Boolean) : []
      this.historyGoals = played ? goalLines(pieceGoals(runs, size)) : []
    },

    // A bar short of the next status, from the history: drilled on its own, in
    // training, where a clean pass of it counts — out of a reinforcement too.
    // Unlike a bar clicked on the score, it can be anywhere in the piece, so
    // the page goes there. `byHeart`, as the memory map says of itself
    // (memoryProgress), for a bar drilled with its notes masked: that is what
    // counts there.
    async workOnBar(bar, { byHeart = false } = {}) {
      this.showHistoryModal = false
      if (this.mode !== 'training') await this.enterMode('training')
      if (byHeart && !this.byHeart) this.toggleByHeart()
      const index = firstPassIndexOf(musicxml.getAllNotes(), bar)
      this.setTrainingRange(index, index)
      musicxml.scrollToMeasure(this.trainingPassage.start)
    },

    async deleteRun(sessionId) {
      await practiceTracker.deleteSession(sessionId)
      triggerSync('session deleted')
      await Promise.all([this.loadScoreHistory(), this.refreshReinforcementSuggestions()])
    },

    // Attaches the current score to the shared feedback submission (see
    // headerMenu), so a report from the score page says what was open.
    feedbackContext() {
      return { score: this.scoreTitle || null }
    },

    formatDate,
    formatDuration,

    // Every redraw replaces the SVG, taking with it everything painted on it:
    // note colours, fingering handlers, the circled notes, the training cursor,
    // the strict marker, the marks a strict run left.
    // What the redraw cannot take is the session behind those marks — renderScore
    // keeps it across a rebuild of the note model — so this only paints it back.
    repaintScore() {
      fingeringEditor.alignFingeringLabelsToNoteheads()
      this.setupFingeringHandlers()
      musicxml.repaintNoteMarks()
      // After the free and training marks: a strict hit wears the same class,
      // and the two paint it from stores of their own.
      strictPlaythrough.repaintMarks()
      // Ahead of the training cursor, whose dots clear the reminders.
      noteCircles.repaint()
      musicxml.updateMeasureCursor()
      // The click rectangles are rebuilt by the redraw, so the marker went with them.
      this.paintStrictRange()
    },

    // A full redraw: OSMD's graphic and the note model are rebuilt from its
    // sheet, which is how a fingering just set in it reaches the page.
    rerenderScore() {
      const scrollY = window.scrollY
      musicxml.renderScore({ rebuild: true })
      this.repaintScore()
      window.scrollTo(0, scrollY)
    },

    // strictPlaythrough caches a notehead element per event, and playback caches
    // the score SVG plus the cursor's iterator position; a redraw would strand
    // both on detached nodes. Leave the layout as it is until the run is over
    // rather than break it mid-performance.
    get holdsLayout() {
      return this.isStrictPlaying || this.isListening
    },

    // OSMD's own autoResize is off (see renderMusicXML): it re-rendered behind our
    // back and every played note went black.
    handleViewportResize() {
      if (!this.osmdInstance || this.holdsLayout) return
      // OSMD lays out against the container width alone, so a height-only change
      // would redraw to a pixel-identical score. Worth skipping: on mobile the URL
      // bar collapsing fires resize, and free mode scrolls the score as you play.
      const width = document.getElementById('score')?.clientWidth
      if (width === this.lastRelayoutWidth) return
      this.lastRelayoutWidth = width

      const scrollY = window.scrollY
      // relayoutScore, not renderScore: the sheet has not changed, only the width
      // it is drawn to, so there is nothing to re-extract.
      musicxml.relayoutScore()
      this.repaintScore()
      window.scrollTo(0, scrollY)
    },
  }
}
