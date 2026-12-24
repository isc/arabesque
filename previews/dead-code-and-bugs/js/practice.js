// Practice calendar: a year of days as coloured squares, GitHub-contributions
// style, so a glance answers "have I kept at it?" rather than "what did I play
// last Tuesday?" — the question the library's journal already answers.
//
// The whole history is read once (one pass over the sessions store) and sliced
// per year in memory: the year arrows then redraw without touching IndexedDB,
// and the streaks stay honest across a year boundary, which a per-year read
// could not do.
import { initStorage } from './storage.js?v=b27d2e12bb85'
import { initPracticeTracker } from './practiceTracker.js?v=b27d2e12bb85'
import { LEVELS, levelFor, practiceMonths, practiceStreaks, practiceYearStats } from './practiceJournal.js?v=b27d2e12bb85'
import { localDayKey, startOfLocalDay } from './days.js?v=b27d2e12bb85'
import { initAutoSync } from './autoSync.js?v=b27d2e12bb85'
import { onDayChange } from './dayRollover.js?v=b27d2e12bb85'
import { capitalized, formatDuration, formatVerboseDate } from './utils.js?v=b27d2e12bb85'
import { journalEntryHelpers } from './journalEntries.js?v=b27d2e12bb85'
import { headerMenu } from './headerMenu.js?v=b27d2e12bb85'
import { t, tn, locale } from './i18n.js?v=b27d2e12bb85'

const MONTH_FORMATTER = new Intl.DateTimeFormat(locale(), { month: 'short' })
const MONTH_YEAR_FORMATTER = new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' })

// Rows 0..6 are Monday..Sunday — the columns run Monday-first, as every
// European calendar prints them. Only every other row is labelled: seven
// labels on a 12px rhythm would collide.
const WEEKDAY_LABEL_ROWS = [0, 2, 4]

// The Monday on or before `date`.
function mondayOnOrBefore(date) {
  const monday = new Date(date)
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  return monday
}

export function practiceApp() {
  const storage = initStorage()
  const practiceTracker = initPracticeTracker(storage)

  // Map<'YYYY-MM-DD', { practiceTimeMs, timesPlayedInFull, scores }>, the
  // whole history, and what each score file in it is worked as (getPieces).
  let calendar = new Map()
  let pieces = new Map()
  // All-time and therefore independent of the displayed year: computed once
  // per read rather than on every year switch.
  let streaks = { current: 0, longest: 0 }
  // Day panels already opened, by day key: clicking around the grid is the
  // whole point of the panel, and each miss reads the day's sessions and the
  // aggregates of their scores. Dropped whenever the underlying data is re-read.
  let dayEntries = new Map()

  return {
    ...headerMenu(),
    ready: false,
    year: new Date().getFullYear(),
    // The bounds of the year arrows: this year, back to the first with data.
    // The upper bound is derived, not stored: a page left open across New
    // Year's Eve would otherwise cap the arrows at the year that just ended.
    firstYear: new Date().getFullYear(),
    get latestYear() {
      return new Date().getFullYear()
    },
    levels: LEVELS,
    weeks: [],
    monthLabels: [],
    weekdayLabels: [],
    stats: { days: 0, practiceTimeMs: 0, playthroughs: 0, current: 0, longest: 0 },
    // The displayed year month by month, under the calendar (practiceMonths).
    months: [],
    // The day whose detail panel is open, and the scores it holds.
    selected: null,
    selectedEntries: [],

    async init() {
      this.weekdayLabels = buildWeekdayLabels()
      await practiceTracker.init()
      await this.reload()
      this.ready = true

      // Same reasoning as the library: this page only ever shows synced data,
      // so it syncs on open and redraws whatever came down.
      initAutoSync({ storage, practiceTracker }, {
        syncOnOpen: true,
        onSynced: (summary) => {
          if (summary.sessionsChanged) this.reload()
        },
      })

      // One square is marked today and the streaks end there. Nothing was
      // stored in the meantime — practice happens on the score page, and what
      // syncs down arrives on the branch above — so the grid is redrawn from
      // the history already in memory rather than read again.
      onDayChange(() => this.redraw())

      // Reached again through history.back() — the top C key, or a day's
      // score and back — the page can come out of the back/forward cache as it
      // stood before the practice, init() never running again. Read the
      // history again, as the library does.
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) this.reload()
      })
    },

    async reload() {
      calendar = await practiceTracker.getPracticeCalendar()
      pieces = await practiceTracker.getPieces(calendar)
      dayEntries = new Map()
      this.redraw()
      // The panel's day is unchanged, but a sync may have added practice to it.
      if (this.selected) await this.openDay(this.selected)
    },

    // Everything derived from `calendar` and from today, with no read behind
    // it: what a day rollover needs, and the tail of every reload().
    redraw() {
      streaks = practiceStreaks(calendar.keys())
      this.firstYear = Math.min(this.latestYear, ...[...calendar.keys()].map((key) => Number(key.slice(0, 4))))
      if (this.year < this.firstYear) this.year = this.latestYear
      this.buildGrid()
    },

    // Rebuilds the grid, its month labels and the year's stats. Everything the
    // template reads is written here, so switching year is one call and the
    // template never recomputes a 371-cell array per binding.
    buildGrid() {
      const todayKey = localDayKey(new Date())
      const lastDay = new Date(this.year, 11, 31)
      const cursor = mondayOnOrBefore(new Date(this.year, 0, 1))

      const weeks = []
      while (cursor <= lastDay) {
        const week = []
        for (let row = 0; row < 7; row += 1) {
          const date = new Date(cursor)
          const key = localDayKey(date)
          const practiceTimeMs = calendar.get(key)?.practiceTimeMs ?? 0
          // A day is playable when it is one of this year's and has happened:
          // the neighbouring years' days keep the columns aligned, and so do
          // the rest of the current one, but neither is a day you could have
          // practised.
          const playable = date.getFullYear() === this.year && key <= todayKey
          week.push({
            key,
            date,
            playable,
            isToday: key === todayKey,
            level: levelFor(practiceTimeMs),
            // Precomputed rather than bound as a call: the template reads it
            // twice (title + aria-label), on every cell.
            label: playable ? dayLabel(date, practiceTimeMs) : null,
          })
          cursor.setDate(cursor.getDate() + 1)
        }
        weeks.push(week)
      }

      // Assigned whole, so Alpine proxies the grid and notifies its x-for once
      // rather than 53 times.
      this.weeks = weeks
      this.monthLabels = buildMonthLabels(weeks, this.year)
      this.stats = { ...practiceYearStats(calendar, this.year), ...streaks }
      this.months = practiceMonths(calendar, this.year, pieces)
      this.scrollToToday()
    },

    // On a screen too narrow for 53 columns, the interesting end of the
    // current year is today's, not January's. Past years open where they
    // start, since none of their columns is more current than another.
    scrollToToday() {
      this.$nextTick(() => {
        const box = this.$refs.calendar
        if (!box) return
        const marker = box.querySelector('.pt-calendar__day[data-today="true"]')
        if (!marker) {
          box.scrollLeft = 0
          return
        }
        const overshoot = marker.getBoundingClientRect().right - box.getBoundingClientRect().right
        if (overshoot > 0) box.scrollLeft += overshoot + 8
      })
    },

    setYear(year) {
      if (year < this.firstYear || year > this.latestYear || year === this.year) return
      this.year = year
      this.closeDay()
      this.buildGrid()
    },

    // Clicking the open day closes it, the way the library's filter pills
    // toggle off on a second click.
    async toggleDay(day) {
      if (!day.playable) return
      if (this.selected?.key === day.key) return this.closeDay()
      await this.openDay(day)
    },

    // The detail panel: which scores that day, and for how long. Read on
    // demand — a year of these up front would be a year of aggregate lookups
    // for the one day anybody clicks.
    async openDay(day) {
      this.selected = day
      const read = dayEntries
      if (!read.has(day.key)) read.set(day.key, await practiceTracker.getDailyLog(day.date))
      // Unless another day was opened while this one was read.
      if (this.selected?.key === day.key) this.selectedEntries = read.get(day.key)
    },

    closeDay() {
      this.selected = null
      this.selectedEntries = []
    },

    selectedLabel() {
      return this.selected ? formatVerboseDate(this.selected.date) : ''
    },

    // "Novembre 2026", opening its box.
    monthLabel({ month }) {
      return capitalized(MONTH_YEAR_FORMATTER.format(startOfLocalDay(`${month}-01`)))
    },

    // "3h 10m · 12 jours" for a month or a piece worked in it, and the
    // piece's full runs when there were any.
    tallyLine({ practiceTimeMs, days, timesPlayedInFull }) {
      const parts = [formatDuration(practiceTimeMs), tn('practice.dayCount', days)]
      if (timesPlayedInFull) parts.push(tn('practice.runCount', timesPlayedInFull))
      return parts.join(' · ')
    },

    // formatDuration among them, which the page's own markup calls too.
    ...journalEntryHelpers,
  }
}

// The square's tooltip: the day, and what was played on it.
function dayLabel(date, practiceTimeMs) {
  const day = formatVerboseDate(date)
  if (!practiceTimeMs) return t('practice.dayEmpty', { date: day })
  return t('practice.dayTooltip', { date: day, duration: formatDuration(practiceTimeMs) })
}

// Row labels, taken from a real week so they follow the active locale.
function buildWeekdayLabels() {
  const formatter = new Intl.DateTimeFormat(locale(), { weekday: 'short' })
  const monday = mondayOnOrBefore(new Date())
  return Array.from({ length: 7 }, (_, row) => {
    if (!WEEKDAY_LABEL_ROWS.includes(row)) return ''
    const date = new Date(monday)
    date.setDate(date.getDate() + row)
    return formatter.format(date)
  })
}

// A month gets its name above the first column that actually starts in it, so
// the label sits over the bulk of its own squares rather than over the tail of
// the previous month. Columns with no label render an empty slot, which is what
// keeps the row aligned with the grid.
function buildMonthLabels(weeks, year) {
  const labels = weeks.map(() => '')
  let previous = null
  weeks.forEach((week, index) => {
    const monday = week[0].date
    if (monday.getFullYear() !== year) return
    if (monday.getMonth() === previous) return
    previous = monday.getMonth()
    labels[index] = MONTH_FORMATTER.format(monday)
  })
  return labels
}
