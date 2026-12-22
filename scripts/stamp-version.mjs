#!/usr/bin/env node
// scripts/stamp-version.mjs
//
// Writes one version stamp into every place that must agree at runtime, and
// generates the service worker's precache list while it is there:
//
//   - APP_VERSION in public/js/version.js and <meta name="app-version"> on each
//     page. They are cached independently by the browser, so this is what lets
//     a page tell whether its HTML and its scripts came from the same deploy —
//     see the note in public/js/version.js.
//   - VERSION and SHELL in public/sw.js: the cache name to keep, and what to
//     precache so the app opens with no network — see public/sw.js.
//   - ?v=<version> on the URL of the app's own modules and stylesheet, wherever
//     a page or a module names them, so a page gets its own deploy's — see
//     withVersionedUrls below.
//
// Run by the Pages deploy on the checked-out copy, never committed back:
//   node scripts/stamp-version.mjs <version>
//
// 'dev' puts a checkout back the way it was. Fails loudly when a file is
// missing its marker, so a new page cannot ship unstamped and silently opt out.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { replaceOnce } from './replace-once.mjs'

const PUBLIC_DIR = join(import.meta.dirname, '..', 'public')

// A page needs both halves: the stamp to compare against, and the module that
// compares it. Stamping one without the other would ship a page that cannot
// notice it is stale.
export const VERSION_MODULE = 'js/version.js'
export const VERSION_SCRIPT = `<script type="module" src="${VERSION_MODULE}"></script>`

// Generated rather than hand-listed: a file added to public/ and left out would
// be the one thing missing offline, and nothing would say so.
//
// Scores stay out — they are cached as they are opened (sw.js) — and so do the
// videos, megabytes nobody needs offline. img/ holds the two hero posters,
// 120KB of JPEG shown only by the landing page, which is the one page that does
// not register the worker — and they front a video that is not cached either.
// Which cache each asset lands in is a separate decision, and it lives in sw.js.
// icons/ holds the PWA install icons, which the browser process fetches for the
// home screen and the splash — never a page, so the worker is never asked for
// them. Cached, they would be 16KB of the shell re-downloaded on every deploy
// and served to nobody. Same argument as img/ above, one step further.
// dev/ holds developers' tools (the mic-mode capture page), linked from
// nowhere: no player's device has any use for them offline. models/ holds what
// mic mode hears with, 424KB that a player with a keyboard never needs: kept,
// like a score, once it has been used.
const SHELL_SKIP = new Set(['video', 'scores', 'img', 'icons', 'dev', 'models'])
const SHELL_EXTENSIONS = /\.(html|css|js|json|svg|jpg|png|webmanifest)$/

// The URL the iOS wrapper opens (ios/project.yml) and the one a bookmark keeps:
// the bare origin, which serves index.html but is not that file's name, so the
// walk below cannot produce it. Missing it meant every offline launch in the
// wrapper failed while every asset it needed sat in the cache.
const ENTRY_URLS = ['./']

// Paths relative to sw.js rather than root-absolute: the app is also served
// from a project subpath on GitHub Pages, where /js/... resolves off the base.
export function shellAssets() {
  const files = readdirSync(PUBLIC_DIR, { recursive: true })
    .map((path) => path.split(sep).join('/'))
    .filter((path) => SHELL_EXTENSIONS.test(path) && !SHELL_SKIP.has(path.split('/')[0]))
    // A worker that precached itself would be serving its own predecessor.
    .filter((path) => path !== 'sw.js')
    .sort()
  return [...ENTRY_URLS, ...files]
}

// Every page the app ships: the HTML at the top of public/. Each is stamped
// here, and the tests hold each to the markers a page carries (CLAUDE.md, "New
// HTML pages").
export function htmlPages() {
  return readdirSync(PUBLIC_DIR).filter((name) => name.endsWith('.html'))
}

// The line of public/sw.js listing the assets to precache, as a deploy writes
// it. The tests stamp a worker the same way.
export const SW_SHELL = /^const SHELL = \[[^\]]*\]$/m
export const shellLine = (shell) => `const SHELL = ${JSON.stringify(shell)}`

// The line of public/js/version.js holding the stamp, as a deploy writes it.
// swRegister.js reads it back from the worker's cache for a report
// (updateReport), and the tests stamp a copy the same way.
export const VERSION_STAMP = /^export const APP_VERSION = '[^']*'$/m
export const versionLine = (version) => `export const APP_VERSION = '${version}'`

// Each deploy's scripts under URLs of their own. WebKit's memory cache answers
// a URL it still holds without asking the worker or the network, so a page of
// the new deploy could link against modules of the one before: those the last
// page used came from memory, the others from the worker. Once the two disagree
// about an export, the whole graph refuses to link and the page stays blank —
// an iPad's library, on every visit, reload included (feedback 88e8152f, replayed
// in WebKit: it stayed blank on five runs out of six). A URL no cache has seen
// cannot be answered with an older deploy's copy. Neither Pages nor the worker
// reads the query, so an old document can still get today's: see version.js.
//
// A page and the modules it imports have to spell a URL alike, or the module
// runs twice under two names: test/js/stampVersion.test.js holds every reference
// to it. version.js alone keeps its bare name, being how a stale document finds
// out: under the document's own stamp, it would agree with it for as long as the
// memory cache held them both (see version.js).
// A worklet is a module too, named in `new URL(…, import.meta.url)`
// (microphone.js): it runs once, in a scope of its own, but an older deploy's
// copy would be just as wrong there.
const MODULE_REF = /(\b(?:from|import|new URL)\s*\(?\s*['"]\.{1,2}\/[^'"?]+\.js)(?:\?v=[^'"]*)?(?=['"])/g
const TAG_REF = /((?:src|href)="(?:js\/[^"?]+\.js|styles\.css))(?:\?v=[^"]*)?(?=")/g

export function withVersionedUrls(text, version) {
  const query = version === 'dev' ? '' : `?v=${version}`
  const versioned = (_, url) => (url.endsWith('/version.js') ? url : url + query)
  return text.replace(MODULE_REF, versioned).replace(TAG_REF, versioned)
}

// Every module the app ships, relative to public/ like htmlPages().
export const moduleFiles = () =>
  readdirSync(join(PUBLIC_DIR, 'js'), { recursive: true })
    .filter((path) => path.endsWith('.js'))
    .map((path) => `js/${path.split(sep).join('/')}`)

function stamp(version) {
  replaceOnce(join(PUBLIC_DIR, 'js', 'version.js'), VERSION_STAMP, versionLine(version))

  const pages = htmlPages()
  for (const page of pages) {
    const path = join(PUBLIC_DIR, page)
    replaceOnce(
      path,
      /<meta name="app-version" content="[^"]*" \/>/,
      `<meta name="app-version" content="${version}" />`,
    )
    if (!readFileSync(path, 'utf8').includes(VERSION_SCRIPT)) {
      console.error(`${path}: missing ${VERSION_SCRIPT}`)
      process.exit(1)
    }
  }
  for (const file of [...pages, ...moduleFiles()]) {
    const path = join(PUBLIC_DIR, file)
    writeFileSync(path, withVersionedUrls(readFileSync(path, 'utf8'), version))
  }

  // Left empty in the repo: a snapshot of public/ committed into sw.js would
  // only go stale, and swRegister.js declines to register an unstamped build.
  const shell = version === 'dev' ? [] : shellAssets()
  const sw = join(PUBLIC_DIR, 'sw.js')
  replaceOnce(sw, /^const VERSION = '[^']*'$/m, `const VERSION = '${version}'`)
  replaceOnce(sw, SW_SHELL, shellLine(shell))

  console.log(`Stamped ${version} into js/version.js, ${pages.length} pages and sw.js (${shell.length} assets).`)
}

if (process.argv[1] === import.meta.filename) {
  const version = process.argv[2]
  if (!version || !/^[\w.-]+$/.test(version)) {
    console.error('usage: node scripts/stamp-version.mjs <version>   (letters, digits, . _ -)')
    process.exit(1)
  }
  stamp(version)
}
