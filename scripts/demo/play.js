// Drives the score page for a screenshot, through the same mock MIDI input the
// test suite uses. Injected into a throwaway copy of public/ by capture.sh —
// never served to real users.
//
// Nothing here fakes the result: the notes sent are the ones the app itself is
// waiting for (extractNotesFromScore is the app's own reading of the sheet),
// and it is the app that decides what turns green. Only the source of the MIDI
// bytes differs from a keyboard on the desk.
//
// Query parameters, all optional:
//   demoplay=<n>     play the first n beats of the piece
//   demoscroll=<px>  scroll the score by that much once played, to frame the
//                    music rather than the title block
//   democlick=<text>[,<text>…] click the buttons whose labels contain those
//                    texts, one after the other: a panel, then a tab of it
import { extractNotesFromScore } from './js/noteExtraction.js'

const params = new URLSearchParams(location.search)
const BEATS = Number(params.get('demoplay') || 0)
const SCROLL = Number(params.get('demoscroll') || 0)
const CLICKS = (params.get('democlick') ?? '').split(',').filter(Boolean)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function dispatchMidi(bytes) {
  window.dispatchEvent(new CustomEvent('mock-midi-input', { detail: { data: bytes } }))
}

async function strike(midiNotes, holdMs = 90) {
  for (const note of midiNotes) dispatchMidi([144, note, 80])
  await sleep(holdMs)
  for (const note of midiNotes) dispatchMidi([128, note, 64])
}

async function waitFor(test, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = test()
    if (value) return value
    await sleep(100)
  }
  return null
}

// Beats, in order: simultaneous notes grouped so chords are struck together,
// which is what the engine expects.
function beatsOf(osmd) {
  const { allNotes } = extractNotesFromScore(osmd)
  // allNotes is one entry per measure, each carrying its own notes.
  const notes = allNotes.flatMap((measure) => measure.notes || []).filter((n) => !n.isGrace)
  const beats = []
  for (const note of notes) {
    const last = beats[beats.length - 1]
    if (last && last.timestamp === note.timestamp) last.notes.push(note)
    else beats.push({ timestamp: note.timestamp, notes: [note] })
  }
  return beats
}

async function playOpening() {
  const osmd = await waitFor(() => window.osmdInstance)
  await waitFor(() => document.querySelector('#score[data-render-complete]'))
  await sleep(600)

  const beats = beatsOf(osmd)
  if (!beats.length) return

  for (const beat of beats.slice(0, BEATS)) {
    const midi = [...new Set(beat.notes.map((n) => n.midiNumber).filter(Boolean))]
    if (!midi.length) continue
    await strike(midi)
    await sleep(210)
  }
}

// Scroll past the sheet's title block so the frame opens on the music, which is
// where a player's eyes are once a piece is under way.
async function scrollToMusic(px) {
  await waitFor(() => document.querySelector('#score[data-render-complete]'))
  await sleep(400)
  const scroller = [document.querySelector('#score'), document.scrollingElement, document.body].find(
    (el) => el && el.scrollHeight > el.clientHeight + px
  )
  if (scroller) scroller.scrollTop = px
}

// Open a panel, or a tab of it, the simulator has no way to tap.
async function clickByText(text) {
  const button = await waitFor(() =>
    [...document.querySelectorAll('button, [role="button"]')].find((b) => b.textContent.includes(text))
  )
  button?.click()
}

if (BEATS > 0 || SCROLL > 0 || CLICKS.length > 0) {
  // The mock backend only takes over when the app thinks it is under test, and
  // midi.js decides which one to connect at load — so the cookie has to be set
  // before that, which costs one reload.
  if (!document.cookie.includes('test-env')) {
    document.cookie = 'test-env=true; path=/'
    location.reload()
  } else {
    if (BEATS > 0) await playOpening()
    if (SCROLL > 0) await scrollToMusic(SCROLL)
    for (const text of CLICKS) {
      await sleep(500)
      await clickByText(text)
    }
  }
}
