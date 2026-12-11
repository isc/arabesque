// The bars a note's link names (about.js), drawn under the sentence that
// names them, so a remark about bar 28 comes with bar 28 to look at.
//
// An OSMD of its own, read as the page reads its score (loadSheet), apart from
// the page's: nothing the sheet carries — notes played, the cursor, click
// areas, the hands left out — belongs on an extract, and everything that walks
// the page's sheet looks in #score only.
import { loadSheet } from './musicxml.js?v=b8e92aec8bc6'
import { placeChordFingerings } from './chordFingerings.js?v=b8e92aec8bc6'

// Fit for a window at most 700px wide, two or three bars to a line.
const EXCERPT_ZOOM = 0.6

const excerpts = new WeakMap()

// Unfolds the link's bars under its sentence — inside its list item, after
// its paragraph — or folds them away again. `xml` is the score as the page
// draws it, asked for only once something is to be drawn.
export async function toggleBarExcerpt(link, xml) {
  const open = link.getAttribute('aria-expanded') === 'true'
  link.setAttribute('aria-expanded', String(!open))
  if (open) {
    excerpts.get(link)?.remove()
    excerpts.delete(link)
    return
  }
  const excerpt = document.createElement('div')
  excerpt.className = 'pt-bar-excerpt'
  excerpts.set(link, excerpt)
  const sentence = link.closest('li, p')
  if (sentence.tagName === 'LI') sentence.append(excerpt)
  else sentence.after(excerpt)
  const score = await xml()
  // Folded again while the score was being read.
  if (excerpts.get(link) !== excerpt) return
  await drawExcerpt(excerpt, score, { from: Number(link.dataset.from), to: Number(link.dataset.to) })
}

// Bars `from` to `to`, numbered as the file numbers them. By index rather
// than through OSMD's drawFromMeasureNumber, which guesses at a pickup bar
// from durations; a bar split in two (barCounter in fingeringKeys.js) carries
// its number on both halves, and both are drawn.
//
// A passage from the first full bar starts on the pickup before it, which
// is where its tune starts: "the theme, bars 1–4" is heard from its upbeat.
async function drawExcerpt(container, xml, { from, to }) {
  const osmd = await loadSheet(container, xml, { drawCredits: false })
  const bars = osmd.Sheet.SourceMeasures
  const first = bars.findIndex((bar) => bar.MeasureNumberXML === from)
  osmd.rules.MinMeasureToDrawIndex = first === 1 && bars[0].ImplicitMeasure ? 0 : first
  osmd.rules.MaxMeasureToDrawIndex = bars.findLastIndex((bar) => bar.MeasureNumberXML === to)
  osmd.zoom = EXCERPT_ZOOM
  placeChordFingerings(bars)
  osmd.render()
}
