// What the score page's About window says of a piece and of its composer.
//
// Each is a note written by hand, one Markdown file under data/about/:
// works/<slug>.md, named by the catalog's `about` for a score file
// (catalog.js), and composers/<slug>.md, named after the entry's composer
// (composerSlug). A note holds a section per language, `# fr` and `# en`, and
// a `# sources` section the page never shows: where each fact was checked,
// kept beside the text so the next correction starts from there. A piece's
// note splits each language into `## piece` and `## practice`, the window's
// first and last tabs; a composer's is one text, the tab between them.
//
// The Markdown is the little a note needs: paragraphs, `- ` lists (an item
// carries on over indented lines), **bold**, *italic*, and bar links.
// A bar link — [m. 21–27](#m21-27) — names bars as the score's file numbers
// them, which is what the sheet prints. Tapped, it unfolds those bars drawn
// under its sentence (scoreExcerpt.js), from the pickup when they start at the
// first full bar.
//
// test/js/about.test.js holds every note to the files naming it: both
// languages, the same bars linked in each, only bars the score has.
import { getLang } from './i18n.js?v=e72773b490fe'
import { collapse, searchWords } from './utils.js?v=e72773b490fe'

// Where a section's text before any `##` heading is filed: all of a
// composer's note.
export const BODY = 'body'

// [label](#m<from>) or [label](#m<from>-<to>)
export const BAR_LINK = /\[([^\]]+)\]\(#m(\d+)(?:-(\d+))?\)/g

// "J.S. Bach" → "j-s-bach", "Burgmüller" → "burgmuller": folded as the
// library's search folds a name.
export const composerSlug = (composer) => searchWords(composer).join('-')

export const workPath = (slug) => `data/about/works/${slug}.md`
export const composerPath = (composer) => `data/about/composers/${composerSlug(composer)}.md`

// → { section: { part: Markdown } }, each `# section` cut into its `## part`s,
// in the order the file writes them.
export function parseNote(text) {
  const note = {}
  let section = null
  let part = null
  for (const line of text.split('\n')) {
    const [, level, name] = /^(#{1,2})\s+(\S+)\s*$/.exec(line) ?? []
    if (level === '#') [section, part] = [(note[name] = {}), BODY]
    else if (level) part = name
    // A part starts at its first line of text: a body is there only if a
    // section has words ahead of its first `##`.
    else if (section && (line.trim() || part in section)) section[part] = `${section[part] ?? ''}${line}\n`
  }
  for (const parts of Object.values(note)) for (const name in parts) parts[name] = parts[name].trim()
  return note
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }

function inline(text) {
  return collapse(text)
    .replace(/[&<>"]/g, (c) => ESCAPES[c])
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(
      BAR_LINK,
      (_, label, from, to = from) =>
        `<button type="button" class="pt-bar-link" data-from="${from}" data-to="${to}" aria-expanded="false">${label}</button>`
    )
}

// A note's Markdown as HTML: blocks apart on blank lines, a block of `- `
// lines a list.
export function renderMarkdown(md) {
  return md
    .split(/\n[ \t]*\n/)
    .filter((block) => block.trim())
    .map((block) =>
      block.startsWith('- ')
        ? `<ul>${block
            .split(/\n(?=- )/)
            .map((item) => `<li>${inline(item.slice(2))}</li>`)
            .join('')}</ul>`
        : `<p>${inline(block)}</p>`
    )
    .join('')
}

async function fetchNote(path) {
  const response = await fetch(path)
  if (!response.ok) throw new Error(`${path}: ${response.status}`)
  return parseNote(await response.text())
}

// The window's three tabs, in their order, as HTML in the page's language.
export async function loadAbout({ about, composer }) {
  const [work, person] = await Promise.all([fetchNote(workPath(about)), fetchNote(composerPath(composer))])
  const lang = getLang()
  const html = (note, part) => renderMarkdown(note[lang]?.[part] ?? '')
  return { piece: html(work, 'piece'), composer: html(person, BODY), practice: html(work, 'practice') }
}
