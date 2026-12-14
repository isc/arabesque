// What a status asks for, in words, from the numbers the app grades by: the
// library says it under a filtered list, a score's history against the piece
// (pieceGoals.js). A module of its own so that the library, the page the app
// opens on, does not load what the history needs.
import { BY_HEART, STATUS_THRESHOLDS } from './aggregates.js?v=39869458846a'
import { DAYS_TO_KNOW, RUN_DAYS } from './memory.js?v=39869458846a'
import { t, tn } from './i18n.js?v=39869458846a'
import { statusLabel } from './utils.js?v=39869458846a'

// A heading, then a line per rule, under the names statusRules() counts them
// by (aggregates.js) and in the order they are read out. By heart, the rules
// of its own: that it comes on top of Répertoire is the ladder's to say.
export function statusCriteria(status) {
  const heading = t('criteria.heading', { status: statusLabel(status) })
  if (status === BY_HEART) {
    return {
      heading,
      bars: t('criteria.memoryBars', { n: DAYS_TO_KNOW }),
      runs: t('criteria.memoryRuns', { n: RUN_DAYS }),
      firstRun: t('criteria.memoryFirstRun'),
    }
  }
  const { cleanAttempts, measureRatio, practiceDays, timesCompleted } = STATUS_THRESHOLDS[status]
  return {
    heading,
    bars: measureRatio === 1
      ? t('criteria.cleanMeasuresAll', { n: cleanAttempts })
      : t('criteria.cleanMeasures', { percent: Math.round(measureRatio * 100), n: cleanAttempts }),
    runs: tn('criteria.completed', timesCompleted),
    ...(practiceDays && { days: t('criteria.practiceDays', { n: practiceDays }) }),
  }
}
