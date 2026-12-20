// The result modal: one dialog for every end — a piece played through, a
// training passage or a reinforcement done, a strict run, a tempo trainer's
// loop — its body switching on `resultMode`. A mixin the score page's
// component spreads (app.js), as it does headerMenu(). It reads nothing of the
// component's: each end hands over what the modal reports, through the show…
// method made for it.
import { t, tn } from './i18n.js?v=cd12f0995075'
import { TWO_HANDS } from './hands.js?v=cd12f0995075'
import { withHands, passageText } from './utils.js?v=cd12f0995075'
import { CLEAN_RATE, STREAK } from './tempoTrainer.js?v=cd12f0995075'
import { crotchetsPerMinute } from './noteLogAnalysis.js?v=cd12f0995075'
import {
  strictAccuracy,
  strictRunLabel,
  rankingOf,
  rankingHeading,
  otherTempi,
  runFigure,
  runFaults,
  runRecords,
  faultChips,
  resultCharts,
} from './playthroughHistory.js?v=cd12f0995075'

// `onOpen` runs as the modal opens.
export function resultModal({ onOpen }) {
  return {
    showResultModal: false,
    resultMode: null,
    // A piece played through, freely or to the click: what records it set,
    // where it went wrong, the ranking of its comparable runs and their chart,
    // made once as the modal opens — the chart used to be generated twice per
    // render, once to ask whether there was one — and the hands they were all
    // played with, named in the title when they aren't both. A strict run
    // started partway into the score has its verdict and where it went wrong
    // alone: it is no run of the piece.
    previousPlaythroughs: [],
    resultCharts: [],
    // A strict ranking's tempo, said over it, and how the runs at the other
    // tempi stand.
    resultRankingTitle: '',
    resultOtherTempi: [],
    resultRecords: [],
    // The run's headline figure when its verdict is not one (a free run's
    // time), and what it lost, with where (faultChips).
    resultFigure: null,
    // What that figure is, with the tempo a free run held where it kept one,
    // in the BPM strict mode counts in.
    resultFigureCaption: '',
    resultFaults: [],
    // Whether the run was played by heart, which its title says.
    resultByHeart: false,
    // What the run did for the piece's goals (goalNews in pieceGoals.js).
    resultGoalNews: null,
    resultHands: TWO_HANDS,
    // A strict run's verdict — the run's headline figure, in a run to the
    // click — a tempo trainer's summary, a training passage's line, a
    // reinforcement's first tries (musicxml.js).
    strictResult: null,
    trainerSummary: null,
    resultTrainingText: '',
    reinforcementFirstTries: null,

    // `allPlaythroughs` comes most recent first (getAllPlaythroughs). A run to
    // the click comes with its verdict and the faults its engine noted, which
    // say where it went wrong better than its wrong measures do.
    showScoreComplete(allPlaythroughs, goalNews = { earned: [], next: '' }, { verdict = null, faults = null } = {}) {
      const [latest] = allPlaythroughs
      this.previousPlaythroughs = rankingOf(allPlaythroughs)
      this.resultCharts = resultCharts(this.previousPlaythroughs)
      this.resultRankingTitle = rankingHeading(allPlaythroughs)
      this.resultOtherTempi = otherTempi(allPlaythroughs)
      this.resultRecords = runRecords(allPlaythroughs)
      this.resultFigure = !verdict && latest ? runFigure(latest) : null
      this.resultFigureCaption = latest?.pace
        ? t('score.runTimeAtBpm', { bpm: crotchetsPerMinute(latest.pace) })
        : t('score.runTime')
      // A free run's faults are where its wrong notes fell and, by heart,
      // the bars it had to be shown again.
      const where = (kind, bars = []) => bars.map((bar) => ({ kind, bar }))
      this.resultFaults = faultChips({
        run: latest,
        verdict,
        faults: faults ?? [...where('wrong', latest?.wrongMeasures), ...where('peek', latest?.byHeart?.peeked)],
      })
      this.resultByHeart = Boolean(latest?.byHeart)
      this.resultGoalNews = goalNews
      this.strictResult = verdict
      this.resultHands = latest?.hands ?? TWO_HANDS
      this.openResultModal('run')
    },

    // A strict run started partway into the score.
    showStrictResult(verdict, faults) {
      this.showScoreComplete([], undefined, { verdict, faults })
    },

    showTrainerSummary(summary) {
      this.trainerSummary = summary
      this.openResultModal('trainer')
    },

    // Which passage came out clean, `times` clean runs through, or that the
    // score itself is done (a single measure walking down it: no `end`).
    showTrainingDone({ start, end }, times) {
      this.resultTrainingText = end == null
        ? t('score.trainingDone')
        : passageText('score.trainingPassageDone', { start, end }, { times })
      this.openResultModal('training')
    },

    showReinforcementDone(firstTries) {
      this.reinforcementFirstTries = firstTries
      this.openResultModal('reinforcement')
    },

    openResultModal(mode) {
      this.resultMode = mode
      this.showResultModal = true
      onOpen()
      // The ranking is fastest-first and scrolls in its own column, so the run
      // that just ended can sit well below the fold. Bring it into view in
      // that column alone: scrolled into view, it took the modal down with it,
      // past the run's figure and records over the ranking.
      this.$nextTick(() => {
        const row = document.querySelector('.pt-playthrough-table tr.is-current')
        const column = row?.closest('.pt-playthrough-scroll')
        if (!column) return
        const offset = row.getBoundingClientRect().top - column.getBoundingClientRect().top
        column.scrollTop += offset - (column.clientHeight - row.offsetHeight) / 2
      })
    },

    closeResultModal() {
      this.showResultModal = false
      this.resultMode = null
    },

    resultTitle() {
      switch (this.resultMode) {
        case 'trainer':        return t('score.resultTitleTrainer')
        case 'training':       return t('score.resultTitleTraining')
        case 'reinforcement':  return t('score.resultTitleReinforcement')
        default:               return withHands(t(this.runTitleKey()), this.resultHands)
      }
    },

    // A run to the click by heart says both: it is ranked among its like.
    runTitleKey() {
      if (this.strictResult) return this.resultByHeart ? 'score.resultTitleStrictByHeart' : 'score.resultTitleStrict'
      return this.resultByHeart ? 'score.resultTitleByHeart' : 'score.resultTitleScore'
    },

    // A run in the ranking: its time or its hit rate, and what it got wrong.
    runFigure,
    runFaults,

    strictAccuracyPercent() {
      return this.strictResult ? strictAccuracy(this.strictResult) : 0
    },

    // How the accuracy is coloured: a good run reads as one — from the share
    // of notes in tempo that makes a run clean for the tempo trainer, on the
    // rate itself rather than the rounded figure. It used to be the mode's red
    // whatever the figure, which made 94 % look like a fail.
    strictAccuracyClass() {
      const { hit = 0, total = 0 } = this.strictResult ?? {}
      const rate = total ? hit / total : 0
      return rate >= CLEAN_RATE ? 'is-good' : rate >= 0.7 ? 'is-fair' : ''
    },

    trainerTempoLine() {
      const { fromBpm, toBpm } = this.trainerSummary
      return fromBpm === toBpm ? t('score.trainerTempoSame', { from: fromBpm }) : t('score.trainerTempo', { from: fromBpm, to: toBpm })
    },

    // The goal reached, or how far the loop got.
    trainerLeadLine() {
      const { reached, toBpm, cleanCount, bestStreak } = this.trainerSummary
      if (reached) return t('score.trainerReached', { n: STREAK, bpm: toBpm })
      return `${tn('score.trainerClean', cleanCount)} · ${tn('score.trainerBestStreak', bestStreak)}`
    },

    trainerRunLine(run) {
      return strictRunLabel(run.verdict)
    },
  }
}
