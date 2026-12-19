# Reading a photographed score

For transcribing a page that only exists on paper, like the Allerme songs
(`scripts/chansons/`). A photo taken at an angle under a lamp is not something
to read pitches off by eye. These scripts straighten it and tell where every
notehead sits relative to the staff lines. Rhythms, rests, slurs and fingerings
are still read by eye; only the pitches are measured.

```bash
# 1. Crop one song (both systems) out of the photo, e.g. with ImageMagick:
convert page.jpg -crop 1500x700+500+980 +repage song.jpg

# 2. Threshold and straighten it (two passes: coarse by projection, then
#    exact from the staff lines). Writes song.pgm and song-straight.jpg.
scripts/omr/prepare.sh song.jpg song.pgm

# 3. List the noteheads: staff, x, pitch, filled or hollow, stem direction.
#    The clefs argument names each staff top to bottom ("" = treble/bass
#    alternating; "TTT" for three treble staves). The last argument, if
#    given, receives ImageMagick draw commands that overlay the fitted staff
#    lines, the middle-C ledger line and the name of each head on the
#    straightened photo:
scripts/omr/noteheads.py song.pgm "" song.grid
eval convert song-straight.jpg $(cat song.grid) song-overlay.jpg
```

A name followed by `?`, in the list or on the overlay, is a guess: a hollow
head, or one that falls between two steps. Those, the chords and the heads
touching a slur, often missed, are read by eye against the red lines.

## Checking a transcription

Twelve songs went in from two photos on 2026-09-06, and six had wrong notes
for up to three months. The overlay's red lines were drawn up to a third of a
space off the printed ones, and half a space is the next note. "J'ai du bon
tabac" and the chords of "Le roi Dagobert" had been read right the first time;
the check against that overlay "corrected" them into wrong notes. So:

- **Look at the red lines before the notes.** They must lie on the printed
  ones from one end of the staff to the other. The script refuses a fit that
  does not, but the eye is the judge.
- **Two readings that disagree are a question, not a correction.** Zoom until
  one of them is plainly wrong.
- **Sing a traditional tune.** A note that sounds wrong is a misreading until
  the page says otherwise. The wrong notes found later were taken for the
  book's own simplifications, several times over, without opening the photo.
- **Count to the final barline.** "Ah ! vous dirai-je, maman" stopped eight
  bars short.
- **Keep the photos** until the piece has been played.
