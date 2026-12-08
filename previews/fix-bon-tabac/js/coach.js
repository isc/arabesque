// The coach: a sitting at the piano that picks its own work, instead of the
// player running strict loops by hand on passages they chose themselves, which
// is what the strict and training modes had come to (lesson of 2026-11-23).
// Three steps, then what they came to:
//
// 1. cold — the piece played through: the day's measure, and what picks the
//    passages to work (fragmentSuggestions.js). Where a run was already played
//    today, that one was the cold one, and the sitting starts on the drills.
// 2. drills — those passages taking turns, each up its ladder (ladder.js): a
//    hand at a time, both, then to the click.
// 3. control — the piece played through again. The runs came out best right
//    after drilling: 52–81 s lost against 85–120 otherwise (October 2026).
//
// The page plays each step in the mode that plays it — free play, a
// reinforcement — and the coach only says which comes next. Any step can be
// passed: the coach proposes, the player decides.
//
// Pure: runs in, steps and words out.
import { TWO_HANDS } from './hands.js?v=43c5f75bdc10'
import { localDayKey } from './days.js?v=43c5f75bdc10'
import { formatDuration } from './utils.js?v=43c5f75bdc10'
import { wrongNotesText, holesText } from './playthroughHistory.js?v=43c5f75bdc10'
import { t } from './i18n.js?v=43c5f75bdc10'

export const STEPS = ['cold', 'drills', 'control']

// The step after `step`, null past the last.
export const nextStep = (step) => STEPS[STEPS.indexOf(step) + 1] ?? null

// Today's first run of the piece played through with both hands and no click,
// out of `runs` (getAllPlaythroughs, most recent first) — the cold one, or null.
export function coldRunToday(runs, now = new Date()) {
  const today = localDayKey(now)
  return runs.findLast((pt) => !pt.strict && pt.hands === TWO_HANDS && localDayKey(pt.startedAt) === today) ?? null
}

// What the control run is weighed against the cold one by, the lower the
// better, and how each is said.
const AXES = [
  { key: 'time', value: (pt) => pt.durationMs, format: formatDuration },
  { key: 'wrongNotes', value: (pt) => pt.wrongNotes, format: wrongNotesText },
  { key: 'holes', value: (pt) => pt.holes, format: holesText },
]

// The sitting as its end says it: the control run against the cold one, axis
// by axis — `better` true where it improved, false where it did not, null where
// it held — and how the drills went first time round (musicxml.js'
// firstTries), null where none were played.
export function coachSummary({ cold, control, firstTries }) {
  const rows = cold && control
    ? AXES.flatMap(({ key, value, format }) => {
      const [before, after] = [value(cold), value(control)]
      if (before == null || after == null) return []
      return [{ key, label: t(`coach.axis.${key}`), cold: format(before), control: format(after), better: after === before ? null : after < before }]
    })
    : []
  return { rows, firstTries: firstTries?.played ? firstTries : null }
}
