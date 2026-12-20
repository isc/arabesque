import { t, tn, locale } from './i18n.js?v=c03894e335d1'
import { startOfLocalDay, daysBetween } from './days.js?v=c03894e335d1'
import { TWO_HANDS } from './hands.js?v=c03894e335d1'
import { partsOf } from './catalog.js?v=c03894e335d1'

// Built once: the active locale is fixed for the page lifetime (switching
// language reloads), so the verbose-date formatter needn't rebuild per call.
const VERBOSE_DATE_FORMATTER = new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long' })

export function isTestEnv() {
  return document.cookie.includes('test-env')
}

// How the piano sounds on a device set to record its sessions for mic mode
// (dev/mic-capture.html sets it, sessionCapture.js records), absent
// everywhere else. Here because the score page reads it to know whether to
// load the recorder at all.
export const SESSION_CAPTURE_KEY = 'arabesque:sessionCapture'

// Runs `fn` once the browser has nothing better to do. The one policy for
// "wanted, but not at the cost of what the page is doing right now", such as a
// warm-up import. Resolved per call rather than once at module load: this module is imported by the node
// test environment too, where there is no window to read it off.
export function onIdle(fn) {
  if (typeof requestIdleCallback === 'function') return requestIdleCallback(fn)
  return setTimeout(fn, 0)
}

// The page coming back to the foreground: a tab switched back to, or — the case
// that matters on an iPad — an app resumed, since the wrapper's webview is
// suspended and woken rather than reloaded. Everything that waits for this
// wants the same triggers, so they are written once here.
//
// visibilitychange carries the tab. It does not carry the app: a library page
// woken with the wrapper kept the evening before's practice under
// "aujourd'hui" until a navigation rebuilt it, so nothing on the page had
// heard. What the wrapper does hear is didBecomeActive, and it now forwards it
// as this event (ios/Arabesque/ViewController.swift). No visibility guard on
// that one — the app becoming active is the signal, and what WKWebView reports
// for document.visibilityState across a suspension is the very thing that
// could not be relied on.
//
// Both can fire for a single return. Every caller is idempotent — a day key
// that hasn't changed, a sync inside its throttle window, a wake lock already
// held — so the duplicate costs a comparison.
export const NATIVE_FOREGROUND_EVENT = 'arabesque:foreground'

export function onForeground(fn) {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') fn()
  })
  document.addEventListener(NATIVE_FOREGROUND_EVENT, fn)
}

// The page going away or to the background: a tab left, the page closed, or
// the app sent to the background, where iOS can end it without another word.
// What has to be kept before that happens wants these triggers. Both can fire
// for a single departure, so a caller has to be idempotent.
export function onBackground(fn) {
  window.addEventListener('pagehide', fn)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') fn()
  })
}

// Resolves once the browser has had a frame to itself. Two rAFs, not one: the
// first only gets us into the frame that is already being prepared, so work
// resumed there still lands before that frame is painted.
export const nextPaint = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))

// Headroom kept above the auto-scrolled measure. Has to cover the fingering
// numerals that hover above the top staff line (~20px) plus a few pixels
// breathing — otherwise the modebar clips them right where the eyes look.
const STICKY_BREATHING_PX = 28

// Pixel offset for the sticky block (topbar, modebar and whichever band is up),
// measured when it is asked for: a band coming up or a window narrowing changes
// it, and nothing has to be told.
function getStickyOffset() {
  return STICKY_BREATHING_PX + document.querySelector('.pt-stickybars').getBoundingClientRect().height
}

// True when something at viewport y `top` falls inside the headroom the sticky
// bars own — where scrollSystemIntoView refuses to leave anything it is asked
// to keep in view. One owner for that arithmetic: the callers ask the question
// rather than recomputing the offset.
export function isUnderStickyBars(top) {
  return top < getStickyOffset()
}

// True when what spans viewport y `top` to `bottom` is all on screen, clear of
// the sticky bars.
export function isInFullView(top, bottom) {
  return !isUnderStickyBars(top) && bottom <= window.innerHeight
}

// Vertical band scanned above the reference line to catch fingerings, dynamics
// and tempo markings — anything that hovers above the top staff line. Kept
// smaller than the tightest system spacing (~109px here) so we don't grab the
// previous system's content.
const SYSTEM_TOP_LOOKUP_PX = 80

// Topmost y (viewport space) of the score content sitting just above
// `referenceTop` — i.e. the visual top of the system the reference line belongs
// to, rather than the bare staff line. Falls back to referenceTop when nothing
// is found above.
function findSystemTopAnchor(referenceTop, svg) {
  let topmost = referenceTop
  for (const ann of svg.querySelectorAll('text')) {
    const r = ann.getBoundingClientRect()
    // +1 absorbs sub-pixel rounding so a text whose bottom == referenceTop isn't excluded.
    if (r.bottom > referenceTop + 1) continue
    if (r.top < referenceTop - SYSTEM_TOP_LOOKUP_PX) continue
    if (r.top < topmost) topmost = r.top
  }
  return topmost
}

// Scroll the document so the system whose top staff line is at `referenceTop`
// (viewport space — a measure rect or the playback cursor) sits just below the
// sticky bars, leaving getStickyOffset() of headroom for the above-staff
// markings. Shared by the measure cursor (musicxml.js) and the playback cursor
// (playback.js) so both autoscroll paths behave identically.
// `hangingTop` (viewport space, optional) is anything drawn higher than the
// scanned band and owed the same headroom — the training dots, which hang over
// the noteheads rather than over the staff, and so can go further up than the
// <text> this scan was written for ever does.
export function scrollSystemIntoView(referenceTop, svg, hangingTop = null) {
  if (!svg) return
  let anchorTop = findSystemTopAnchor(referenceTop, svg)
  if (hangingTop != null) anchorTop = Math.min(anchorTop, hangingTop)
  const targetY = window.scrollY + anchorTop - getStickyOffset()
  window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' })
}

// Canonical link to the score page for a library score URL ("scores/<file>").
export function scorePageUrl(url) {
  return `score.html?url=${encodeURIComponent(url)}`
}

export function formatDuration(ms) {
  const totalSeconds = Math.floor(ms / 1000)
  const totalMinutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (totalMinutes === 0) return `${seconds}s`
  if (totalMinutes < 60) return `${totalMinutes}m ${seconds}s`
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${hours}h ${minutes}m`
}

// Captions a run of the score with the hands that played it. Two hands is the
// plain case and captions nothing: an unlabelled run is the piece played whole.
// The hand is named short, "MD", unless `words` asks for 'handsFull' — what a
// control whose caption this is should be named when read aloud.
export function withHands(text, hands, words = 'hands') {
  return hands === TWO_HANDS ? text : `${text} · ${t(`${words}.${hands}`)}`
}

// Captions a group of runs (see hands' playthroughGroups): "… · mode strict ·
// par cœur · MD", each qualifier only when it isn't the default.
export function withRunKind(text, { hands, strict, byHeart }) {
  const kind = [text, strict && t('score.strictRuns'), byHeart && t('score.byHeart')].filter(Boolean).join(' · ')
  return withHands(kind, hands)
}

// A passage's line under `key`, from its first and last bar (indices in, bar
// numbers out): the strict loop's, the training band's, the training result's.
// A one-bar passage is a range only on paper: "boucle des mesures 6 à 6" is
// how a computer counts, not how a pianist says it (feedback 506f2060). The
// number of bars picks the wording, so each language says the single one its
// own way.
export function passageText(key, { start, end }, vars = {}) {
  return tn(key, end - start + 1, { ...vars, from: start + 1, to: end + 1 })
}

export function statusLabel(status) {
  return status ? t(`status.${status}`) : status
}

// Compact relative date for table cells. formatDate is the verbose
// counterpart ("vendredi 8 mai") used for headings.
export function formatRelativeDate(date) {
  if (!date) return ''
  const diffDays = daysBetween(date, new Date())
  if (diffDays === 0) return t('date.today')
  if (diffDays === 1) return t('date.yesterday')
  if (diffDays < 30) return t('date.daysAgo', { n: diffDays })
  if (diffDays < 365) return t('date.monthsAgo', { n: Math.floor(diffDays / 30) })
  const years = Math.floor(diffDays / 365)
  return t(years > 1 ? 'date.yearsAgo' : 'date.yearAgo', { n: years })
}

// Text opening a sentence or a heading, its first letter put up: French
// writes its months and its counts in lower case.
export const capitalized = (text) => text && text[0].toLocaleUpperCase(locale()) + text.slice(1)

// "vendredi 8 mai" — the long form, whatever the day. formatDate() below is
// the same thing with a relative shortcut for the two most recent days.
//
// Each takes a Date, a timestamp, an ISO string or a day key (a score's history
// hands its days over as keys): see days.js for why each needs care.
export function formatVerboseDate(date) {
  return VERBOSE_DATE_FORMATTER.format(startOfLocalDay(date))
}

export function formatDate(date) {
  const diffDays = daysBetween(date, new Date())
  if (diffDays === 0) return t('date.today')
  if (diffDays === 1) return t('date.yesterday')
  return formatVerboseDate(date)
}

// A passage picked on the score, the same in the strict and training bands:
// where it starts, where it ends (null: none picked yet), whether the next
// click at or after the start closes it (`armed`), and whether 🔁 is on, which
// is what arms it. What a new passage does to the engine is each mode's own.
export function passage(start) {
  return { start, end: null, armed: false, loop: false }
}

// Where a bar clicked lands when a passage is being picked by its two ends. The
// first click says where the passage starts and arms the second; a click at or
// after it then says where it ends. Anything else — a click before the start,
// or one made with nothing armed — starts the pick over.
//
// Strict mode's loop and training mode's passage are picked with exactly this
// gesture, so it is written once: `armed` is only ever raised while the mode
// offers an end to pick, which is what `loop` carries into the next click.
export function pickPassageMeasure(measureIndex, { start, armed, loop }) {
  if (armed && measureIndex >= start) return { start, end: measureIndex, armed: false }
  return { start: measureIndex, end: null, armed: loop }
}

// Hand-wrapped prose on one line: runs of spaces, tabs and line breaks made
// one space. Never \s, which would take the U+00A0 French typography needs
// (« 94 % », « ⏸ : ») along with them.
export const collapse = (text) => text.replace(/[ \t\r\n]+/g, ' ').trim()

// The words a text offers the search box: accents folded away, punctuation
// dropped, so "Burgmüller" is filed under "burgmuller" and found by someone
// whose keyboard has no umlaut (feedback 928aef27).
export function searchWords(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

// Does a text answer a search? Both sides are searchWords() output: a query
// word matches when it starts one of the text's, in any order. The text's
// words come in already folded because the caller has a whole catalog of them
// to weigh against one query, and folding is the expensive half.
export function matchesSearch(words, query) {
  return query.every((q) => words.some((w) => w.startsWith(q)))
}

// What a search finds of a catalog entry, as partsOf has it. A part goes by its
// entry's name and its own title, so a search for the entry finds them all,
// "chansons dodo" the one lullaby, and "dodo maman", two songs, nothing. Parts
// whose own title says it all come alone: "exercice 1" is after those, not
// every exercise of a "1re partie".
export function partsAnswering(score, query) {
  const parts = partsOf(score)
  const answering = (name) => (part) => matchesSearch(searchWords(`${name} ${part.title}`), query)
  const byOwnTitle = parts.filter(answering(''))
  return byOwnTitle.length > 0 ? byOwnTitle : parts.filter(answering(`${score.title} ${score.composer}`))
}
