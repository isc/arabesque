import { PLACEMENT } from './chordFingerings.js?v=77685b4527a8'

// A fingertip is far wider than a notehead: engraved on an iPad a head is about
// 12 px across, where a comfortable touch target is 44. Aiming one with a mouse
// is easy, with a finger it is a lottery — and a near miss used to fall through
// to the measure rectangle underneath, so the tap jumped playback instead of
// opening the fingering pad. On a coarse pointer a miss is therefore resolved to
// the nearest head within this margin (CSS px, added around the head's box).
// Big enough to bring the target to roughly a fingertip, small enough to leave
// the space between staves to the measure rectangle.
const TOUCH_SLOP_PX = 12

// Live, so it answers for the pointer the page has now; built once rather than
// per click. Asked of *any* pointer here, not of the one in hand: a click
// carries no usable trace of the finger that made it (Safari reports a tap as a
// mouse click), so a device with a touch screen is served as a touch screen.
const COARSE_POINTER = globalThis.matchMedia?.('(any-pointer: coarse)')

// The boxes `point` falls into once each is grown by `slop`, as indexes ordered
// from the nearest centre outwards. Nearest by centre distance, so a finger
// landing between two heads of a dense chord resolves to the one it is closer
// to rather than to whichever happens to be drawn on top; the rest of the order
// is the fallback for a head that carries no fingering of its own (an ornament
// OSMD drew, say), which would otherwise swallow the tap.
export function boxesByProximity(point, boxes, slop) {
  const inRange = (box) =>
    point.x >= box.left - slop && point.x <= box.right + slop && point.y >= box.top - slop && point.y <= box.bottom + slop
  const toCentre = (box) => Math.hypot(point.x - (box.left + box.right) / 2, point.y - (box.top + box.bottom) / 2)
  return boxes
    .flatMap((box, index) => (inRange(box) ? [index] : []))
    .sort((a, b) => toCentre(boxes[a]) - toCentre(boxes[b]))
}

export function initFingeringEditor({
  getOsmdInstance,
  getNoteDataByKey,
  svgNote,
  graphicalMeasureForNote,
}) {
  let onNoteClick = null
  let delegatedHandlerAttached = false

  // Map<svg group id, noteData[]> for the heads a click can land on. A chord is
  // one group holding several heads, hence the array.
  //
  // Built from the note model rather than from a walk over the sheet of its
  // own. It used to rebuild every fingering key by re-traversing
  // SourceMeasures, which meant carrying a fourth copy of the counting rule
  // fingeringKeys.js defines -- and the copy it carried disagreed with the
  // extraction's, so on a score with cue or hidden notes the click on a note
  // after one of them found no entry, or the entry next door. There is nothing
  // to keep in step now: the model already holds the key, and all this needs
  // from OSMD is which group each note was drawn into.
  function buildSvgIdToNoteDataMap() {
    const osmdInstance = getOsmdInstance()
    const svgIdToNoteDatas = new Map()

    for (const noteData of getNoteDataByKey().values()) {
      const svgGroup = osmdInstance.rules.GNote(noteData.note)?.getSVGGElement?.()
      if (!svgGroup?.id) continue
      if (!svgIdToNoteDatas.has(svgGroup.id)) svgIdToNoteDatas.set(svgGroup.id, [])
      svgIdToNoteDatas.get(svgGroup.id).push(noteData)
    }

    return svgIdToNoteDatas
  }

  // The heads a click may have meant, nearest first. A finger gets every head
  // within the slop of where it landed — the one it is actually on leads that
  // list — while a mouse gets only the head under the cursor: it aims precisely,
  // and widening its target would steal clicks from the measure rectangle.
  function noteheadsForClick(e) {
    if (!COARSE_POINTER?.matches) {
      const hit = e.target.closest('.vf-notehead')
      return hit ? [hit] : []
    }
    const svg = e.target.closest('svg')
    if (!svg) return []
    const heads = [...svg.querySelectorAll('.vf-notehead')]
    const boxes = heads.map((head) => head.getBoundingClientRect())
    return (
      boxesByProximity({ x: e.clientX, y: e.clientY }, boxes, TOUCH_SLOP_PX)
        .map((index) => heads[index])
        // Hit testing by hand rather than by the browser, we have to skip
        // ourselves the heads it would: one OSMD drew for a note the score hides,
        // which carries pointer-events="none" (see fixUpInvisibleNotes) and has no
        // fingering entry of its own, and one masked by heart (styles.css).
        // Asked of the handful the finger reached, not of every head in the score.
        .filter((head) => !head.closest('[pointer-events="none"]') && getComputedStyle(head).visibility !== 'hidden')
    )
  }

  // The note a head stands for, or null when it carries no fingering entry —
  // OSMD draws heads the extraction skips, an ornament's realization among them.
  function noteDataForNotehead(notehead, svgIdToNoteDatas) {
    const svgGroup = notehead.closest('g[id]')
    const noteDatas = svgGroup && svgIdToNoteDatas.get(svgGroup.id)
    if (!noteDatas) return null
    const noteheadIndex = [...svgGroup.querySelectorAll('.vf-notehead')].indexOf(notehead)
    return noteDatas.find((nd) => nd.noteheadIndex === noteheadIndex) ?? null
  }

  function setupFingeringClickHandlers(cbs) {
    onNoteClick = cbs.onNoteClick

    if (delegatedHandlerAttached) return
    delegatedHandlerAttached = true

    const scoreContainer = document.getElementById('score')
    if (!scoreContainer) return

    // Capture phase: a tap the slop above resolves to a head has landed on the
    // measure rectangle underneath it, whose own listener sits on this same
    // container and would jump playback there. Capture runs before every
    // bubbling listener whatever order they were bound in, so claiming the
    // event here — and stopping it — settles note against measure once.
    scoreContainer.addEventListener(
      'click',
      (e) => {
        if (!onNoteClick) return

        const candidates = noteheadsForClick(e)
        if (candidates.length === 0) return

        if (!getOsmdInstance()) return
        const svgIdToNoteDatas = buildSvgIdToNoteDataMap()

        for (const notehead of candidates) {
          const noteData = noteDataForNotehead(notehead, svgIdToNoteDatas)
          if (!noteData) continue
          e.stopPropagation()
          onNoteClick(noteData)
          return
        }
      },
      true,
    )
  }

  // Find the FingeringEntry for a note, in the measure the note is drawn in.
  // Asked of the note rather than read off its key: the key names the bar, and
  // a bar the file splits across two systems is two of OSMD's measures (see
  // barCounter in fingeringKeys.js).
  function findFingeringEntry(targetNoteData) {
    for (const staffEntry of graphicalMeasureForNote(targetNoteData.note).staffEntries || []) {
      const entry = staffEntry.FingeringEntries?.find((label) => label.sourceNote === targetNoteData.note)
      if (entry) return entry
    }

    return null
  }

  // OSMD positions each fingering label at its staff entry's x. When a measure has
  // invisible (print-object="no") notes -- e.g. a gruppetto's realized notes written
  // alongside the turn symbol -- OSMD's staff-entry coordinates and VexFlow's actual
  // notehead positions drift apart, so the label renders over the wrong note. Re-center
  // each fingering label on its note's rendered notehead. A no-op where they already
  // agree (the common case), since then the correction is ~0.
  function alignFingeringLabelsToNoteheads() {
    const osmdInstance = getOsmdInstance()
    if (!osmdInstance?.graphic?.MeasureList) return
    const svg = document.getElementById('score')?.querySelector('svg')
    const scaleX = svg?.getScreenCTM?.()?.a || 1

    // Read all positions first, then write -- interleaving getBoundingClientRect with
    // setAttribute would force a layout flush per label.
    const moves = []
    for (const measureRow of osmdInstance.graphic.MeasureList) {
      for (const graphicalMeasure of measureRow || []) {
        for (const staffEntry of graphicalMeasure?.staffEntries || []) {
          const entries = staffEntry.FingeringEntries
          if (!entries?.length) continue

          for (const entry of entries) {
            const textEl = entry.SVGNode?.querySelector('text')
            const note = entry.sourceNote
            const notehead = note && svgNote(note)?.querySelector('.vf-notehead')
            const x = textEl && parseFloat(textEl.getAttribute('x'))
            if (!notehead || !Number.isFinite(x)) continue

            const textRect = textEl.getBoundingClientRect()
            const headRect = notehead.getBoundingClientRect()
            const dx = headRect.x + headRect.width / 2 - (textRect.x + textRect.width / 2)
            moves.push({ textEl, x: x + dx / scaleX })
          }
        }
      }
    }
    for (const { textEl, x } of moves) textEl.setAttribute('x', x)
  }

  // Rewrite a fingering's label in place, sparing a redraw; false when the note
  // has none to rewrite. A grace note never has one: VexFlow draws its fingering
  // as part of the note, which only renderScore({ rebuild: true }) draws anew.
  function updateFingeringSVG(key, newFinger) {
    const targetNoteData = getNoteDataByKey().get(key)
    const fingeringEntry = targetNoteData && findFingeringEntry(targetNoteData)
    const textEl = fingeringEntry?.SVGNode?.querySelector('text')
    if (!textEl) return false

    textEl.textContent = newFinger.toString()
    // Keep OSMD's internal label in sync
    if (fingeringEntry.label) fingeringEntry.label.text = textEl.textContent
    return true
  }

  // A note's fingering in OSMD's data model, as its MusicXML reader leaves it:
  // one TechnicalInstruction among its voice entry's, pointing back at the note,
  // and the same object again as the note's own Fingering. The label above or
  // below a note is drawn from the first, a grace note's fingering from the
  // second.
  function ownFingering(noteData) {
    return noteData.voiceEntry?.TechnicalInstructions?.find(
      (ti) => ti.type === 0 && ti.sourceNote === noteData.note,
    )
  }

  // Set a note's fingering in OSMD's data model, without re-rendering.
  function setFingeringInDataModel(key, finger) {
    const noteData = getNoteDataByKey().get(key)
    if (!noteData?.voiceEntry?.TechnicalInstructions) return false

    let ti = ownFingering(noteData)
    if (!ti) {
      ti = { type: 0 /* TechnicalInstructionType.Fingering */, sourceNote: noteData.note }
      noteData.voiceEntry.TechnicalInstructions.push(ti)
    }
    ti.value = finger.toString()
    // A side the engraver gave the fingering goes with it, as the injector drops
    // it at load: the player's is placed like any other (chordFingerings.js).
    ti.placement = PLACEMENT.NOT_YET_DEFINED
    noteData.note.Fingering = ti
    return true
  }

  // Remove a fingering from OSMD's internal data model
  function removeFingeringFromDataModel(key) {
    const noteData = getNoteDataByKey().get(key)
    const ti = noteData && ownFingering(noteData)
    if (!ti) return false

    noteData.note.Fingering = undefined
    const tis = noteData.voiceEntry.TechnicalInstructions
    tis.splice(tis.indexOf(ti), 1)
    return true
  }

  return {
    setupFingeringClickHandlers,
    updateFingeringSVG,
    setFingeringInDataModel,
    removeFingeringFromDataModel,
    alignFingeringLabelsToNoteheads,
  }
}
