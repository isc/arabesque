import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { openScore } from '../../scripts/mxl.mjs'
import { PART, MEASURE, measureOf } from '../../scripts/lib/musicxml.mjs'
import { partsOf } from '../../public/js/catalog.js'
import { barCounter } from '../../public/js/fingeringKeys.js'
import { SUPPORTED as LANGS } from '../../public/js/i18n.js'
import { BODY, BAR_LINK, composerSlug, workPath, composerPath, parseNote, renderMarkdown } from '../../public/js/about.js'

// The About window's notes (public/js/about.js) against the score files that
// name them: a note shows only in the window of such a file, and a bar link
// only makes sense against that file.

const PUBLIC_DIR = join(import.meta.dirname, '..', '..', 'public')
const read = (path) => readFileSync(join(PUBLIC_DIR, path), 'utf8')
const { scores } = JSON.parse(read('data/scores.json'))
// Every file with a note, with the composer its entry gives it.
const described = scores.flatMap((score) => partsOf(score).filter((part) => part.about).map((part) => ({ ...part, composer: score.composer })))

const WORK_PARTS = ['piece', 'practice']
// Read between two runs, on a phone as often as not: past this, a tab is an
// essay, and the point it was making is lost in it.
const MAX_PART_LENGTH = 1400
// An extract a window can show without scrolling it away.
const MAX_LINKED_BARS = 8

const notesIn = (dir) => readdirSync(join(PUBLIC_DIR, 'data', 'about', dir)).map((name) => `data/about/${dir}/${name}`)

// How many bars of a score's file go by each number, the one its sheet prints:
// the second half of a bar split in two is that same bar (barCounter), but
// Satie's Gnossienne numbers all eleven of its bars 0, and no link can name
// one of them.
function barsByNumber(file) {
  const [part] = openScore(readFileSync(join(PUBLIC_DIR, 'scores', file))).xml.match(PART)
  const count = new Map()
  const bar = barCounter()
  for (const [tag] of part.matchAll(MEASURE)) {
    const { number, implicit } = measureOf(tag)
    if (!bar(number, implicit).continues) count.set(number, (count.get(number) ?? 0) + 1)
  }
  return count
}

const barLinks = (md) => [...md.matchAll(BAR_LINK)].map(([, , from, to = from]) => [Number(from), Number(to)])

describe('the About notes', () => {
  it('cover the files that name one, and nothing else', () => {
    expect(described.length).toBeGreaterThan(0)
    expect(notesIn('works').sort()).toEqual([...new Set(described.map((file) => workPath(file.about)))].sort())
    expect(notesIn('composers').sort()).toEqual([...new Set(described.map((file) => composerPath(file.composer)))].sort())
  })

  const shapes = [...notesIn('works').map((path) => [path, WORK_PARTS]), ...notesIn('composers').map((path) => [path, [BODY]])]
  for (const [path, parts] of shapes) {
    it(`${path} says it in both languages, briefly, and says where it was checked`, () => {
      const note = parseNote(read(path))
      expect(Object.keys(note)).toEqual([...LANGS, 'sources'])
      for (const lang of LANGS) {
        expect(Object.keys(note[lang]), lang).toEqual(parts)
        for (const part of parts) expect(note[lang][part].length, `${lang}/${part}`).toBeLessThanOrEqual(MAX_PART_LENGTH)
      }
    })
  }

  for (const file of described) {
    it(`${file.title} links the same bars in each language, bars its score has once`, () => {
      const note = parseNote(read(workPath(file.about)))
      const bars = barsByNumber(file.file)
      for (const part of WORK_PARTS) {
        const [fr, en] = LANGS.map((lang) => barLinks(note[lang][part]))
        expect(en, part).toEqual(fr)
        for (const [from, to] of fr) {
          expect([bars.get(from), bars.get(to)], `bars ${from}–${to}`).toEqual([1, 1])
          expect(to - from + 1, `bars ${from}–${to}`).toBeGreaterThan(0)
          expect(to - from + 1, `bars ${from}–${to}`).toBeLessThanOrEqual(MAX_LINKED_BARS)
        }
      }
    })
  }
})

describe('composerSlug', () => {
  it('files a composer under a plain name', () => {
    expect(composerSlug('J.S. Bach')).toBe('j-s-bach')
    expect(composerSlug('Burgmüller')).toBe('burgmuller')
    expect(composerSlug('Erik Satie')).toBe('erik-satie')
  })
})

describe('parseNote', () => {
  it('cuts sections into parts, text before any part into the body', () => {
    const note = parseNote('# fr\nUn texte.\n\n# en\n## piece\nOne.\n\n## practice\n- Two.\n')
    expect(note).toEqual({ fr: { [BODY]: 'Un texte.' }, en: { piece: 'One.', practice: '- Two.' } })
  })
})

describe('renderMarkdown', () => {
  it('makes paragraphs and lists, an item running on over its indented lines', () => {
    expect(renderMarkdown('One\nline.\n\n- First\n  item.\n- Second.')).toBe('<p>One line.</p><ul><li>First item.</li><li>Second.</li></ul>')
  })

  it('writes bold and italic, and escapes the rest', () => {
    expect(renderMarkdown('**Tempo.** *Presto* <b>')).toBe('<p><strong>Tempo.</strong> <em>Presto</em> &lt;b&gt;</p>')
  })

  it('makes a bar link a button that names its bars', () => {
    const link = (from, to, label) =>
      `<button type="button" class="pt-bar-link" data-from="${from}" data-to="${to}" aria-expanded="false">${label}</button>`
    expect(renderMarkdown('[m. 28](#m28) et [m. 21–27](#m21-27)')).toBe(`<p>${link(28, 28, 'm. 28')} et ${link(21, 27, 'm. 21–27')}</p>`)
  })

  it('keeps the non-breaking spaces of French copy', () => {
    expect(renderMarkdown('À écouter :')).toBe('<p>À écouter :</p>')
  })
})
