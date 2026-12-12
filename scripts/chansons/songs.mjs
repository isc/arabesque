// The twelve songs that close Sophie Allerme's "Méthode de piano pour les
// 4-7 ans" (pp. 58-61), then "Trompette et tambour", "Sur le chemin de
// l'école", "C'est la bagarre", "La leçon" and "Entraîne-toi" from earlier in
// the same book, all transcribed note for note: same keys, same registers, same
// hand positions, same fingerings. The twelve tunes are traditional and in the
// public domain, and their bass is the one-note kind there is only one way to
// write. The five after them look like the method's own teaching pieces, words
// included, rather than traditional tunes. "Do, ré, mi, la perdrix" is not from
// the book: a traditional tune, melody only, whose published scores and words
// vary. Here each line of words stays on the last note named: E E E on "la
// perdrix". "Au bord de l'eau" has one syllable too many for the bar's pattern,
// so that bar is four eighths. Its second verse goes another way, down from high
// C, so it is written out rather than left as words under the first.
// "À quoi tu penses ?" is from the book again, a teaching piece like the five:
// the left hand sings G A G and the right answers, the words naming the notes
// at the end. The book breaks its line inside bar 4, between "po" and "tu te
// ba-"; here that is one bar, as its rhythm reads.
//
// "Promenons-nous dans les bois" is the one tune that is not the book's: the book
// keeps it to C and D for a first lesson. It has the tune's real notes here, moved
// to the same hand position from published scores in F (singing-bell.com,
// ukulelepotato.com), the low G in the left hand and the rest in the right.
// Everywhere else the book has the tune as it is sung: a note that sounds wrong
// here is a misreading until the page says otherwise (scripts/omr/README.md).
//
// The last bars of "Savez-vous planter les choux ?" have both hands on the treble
// staff in the book, stems up for the right and down for the left. The left
// hand's D E F# is written on its own staff here, which is how the app knows
// whose notes they are.
//
// IMPORTANT: the order of this list is the file numbering — song 13 is
// written to Chansons_13_…, and practice aggregates and fingerings are keyed
// to that name. A new song goes at the END, whatever its page in the book.
// Inserting one renumbers every song after it and silently re-points the data
// of everyone who has played them.
//
// Most songs sit in the middle-C position (each thumb on C4), so the left
// hand often carries the tune while the right rests; a few move a hand, and
// the fingerings in the strings are the authority on where it goes. Songs the
// book writes without a time signature are cut into measures here — the app
// tracks practice by the measure — but the signature is not shown (showTime).
//
// One string per staff, measures separated by `|`, events by spaces:
//   E4q   a pitch (C4 = middle C, F#4 for a sharp, Fn4 for a printed
//         natural) and a value:
//         w whole, h half, q quarter, e eighth; a trailing `.` dots it.
//         Eighths filling a beat come out beamed, two by two or by threes in
//         6/8; grouping cannot be asked for per song.
//   !     staccato, after the value and before a fingering: G3q!-1
//   -3    a fingering, appended to the note
//   F#4+A4q   a chord; F3+F#3q-43 fingers each of its notes in turn
//   r     a hidden rest of any value (rq, rh, rw); R alone: the whole measure
//   S     a printed rest of any value (Sq, Sq. for a dotted quarter)
//   @5/4  at the start of a measure: this measure's time signature
//   *f    a dynamic (f, p, mf…) printed at the event that follows
//
// rhWords and lhWords sing that staff: same `|` measures, syllables separated
// by spaces, landing on the measure's notes in order (a rest is not sung, and
// a measure may be left blank). A syllable ending in `-` is hyphenated to the
// next, across a barline too ("et Mon- | sieur"); one ending in `->` goes on in
// the other hand's words ("pia->", then "no" on the treble), so it keeps its
// hyphen but is not tied to its own staff's next syllable. A `_` is a space within a
// syllable, and a syllable left once the measure's notes have theirs goes under
// its printed rest: (1_2_3). Only the first verse is written; the book prints the
// others as prose under the score.
//
// `fifths` is the key signature (1 for one sharp); it defaults to none. It
// changes nothing about the pitches: a sharp is still written F#4.
//
// A first measure shorter than the meter is a pickup and is numbered 0; the last
// may then hold only what the pickup left of the meter.
// Repeats, Fin and D.C. sit on measures by number.

const T = 'Traditionnel'

export const COLLECTION = {
  title: 'Chansons',
  composer: T,
  filePrefix: 'Chansons',
}

export const SONGS = [
  {
    slug: 'promenons-nous-dans-les-bois',
    title: 'Promenons-nous dans les bois',
    time: '2/4',
    showTime: true,
    rh: "C4e-1 C4e | C4q D4e-2 D4e | rq C4e C4e | C4e C4e D4e D4e | rq C4e C4e | C4q D4q | E4q-3 D4e C4e | D4q G4q-5 | E4q C4e C4e | C4q D4q | E4q D4e C4e | D4q G4q | C4q G4e-5 G4e | G4q rq | rq G4e G4e | G4q rq | rq G4e G4e | G4q rq | rq",
    lh: 'rq | R | G3q-4 rq | R | G3q rq | R | R | R | R | R | R | R | R | rq G3e G3e | G3q rq | rq G3e G3e | G3q rq | rq G3e G3e | G3q',
    rhWords: "Prom'- nons- | nous dans les | pen- dant | que le loup n'y_est | si le | loup y_é- | tait il nous | man- ge- | rait mais comme | il n'y_est | pas il nous | mang'- ra | pas Loup y_es- | tu_? | Que fais- | tu_? | En- tends- | tu_?",
    lhWords: '| | bois | | pas | | | | | | | | | (loup y_es- | tu) | (que fais- | tu) | (en- tends- | tu)',
  },
  {
    slug: 'sors-sors-escargot',
    title: 'Sors, sors, escargot',
    time: '2/4',
    showTime: false,
    rh: 'C4h-1 | R | C4q C4q | R | C4q C4q | R | C4q C4q | R | C4q C4q | D4q D4q | C4h | R | C4q C4q | D4q D4q | C4h | R | C4q C4q | D4q D4q | C4h | R | C4q C4q | D4q D4q | C4h',
    lh: 'R | A3h-3 | R | A3h | R | A3q A3q | R | A3h | R | R | R | A3h | R | R | R | A3h | R | R | R | A3h | R | R | R',
  },
  {
    slug: 'au-clair-de-la-lune',
    title: 'Au clair de la lune',
    time: '4/4',
    showTime: false,
    rh: 'C4q-1 C4q C4q D4q | E4h D4h | C4q E4q D4q D4q | C4w | C4q C4q C4q D4q | E4h D4h | C4q E4q D4q D4q | C4w | D4q-2 D4q D4q D4q | R | D4q rq rq rq | R | C4q C4q C4q D4q | E4h D4h | C4q E4q D4q D4q | C4w',
    lh: 'R | R | R | R | R | R | R | R | R | A3h-3 A3h | rq C4q B3q A3q | G3w | R | R | R | R',
  },
  {
    slug: 'dansons-la-capucine',
    title: 'Dansons la Capucine',
    time: '2/4',
    showTime: false,
    rh: 'R | R | D4q-2 D4q | R | R | R | D4q D4q | R | R | R | D4q D4q | R | R | R | D4q D4q | R',
    lh: 'G3h-4 | A3q A3q | R | B3q-2 B3q | G3h | A3q A3q | R | B3h | G3h | A3q A3q | R | B3q B3q | G3h | A3q A3q | R | G3h',
  },
  {
    slug: 'fais-dodo',
    title: 'Fais dodo',
    time: '3/4',
    showTime: true,
    rh: 'E4h-3 D4q | C4h C4q | D4q C4q D4q | E4h C4q | E4h D4q | C4h C4q | D4q E4q D4q | C4h E4q | E4q F4q G4q-5 | D4h-2 E4q | E4q F4q G4q | D4h E4q | E4q F4q G4q | D4q E4q E4q | E4q F4q G4q | D4h. | E4h-3 D4q | C4h C4q | D4q C4q D4q | E4h C4q | E4h D4q | C4h C4q | D4q E4q D4q | C4h.',
  },
  {
    slug: 'ah-vous-dirai-je-maman',
    title: 'Ah ! vous dirai-je, maman',
    time: '2/4',
    showTime: false,
    rh: 'R | D4q-2 D4q | E4q E4q | D4h | R | R | R | R | D4q-2 D4q | C4q C4q | R | R | D4q D4q | C4q C4q | R | R | R | D4q D4q | E4q E4q | D4h | R | R | R | R',
    lh: 'G3q-4 G3q | R | R | R | C4q-1 C4q | B3q B3q | A3q A3q | G3h | R | R | B3q-2 B3q | B3q A3q | R | R | B3q B3q | A3h | G3q-4 G3q | R | R | R | C4q C4q | B3q B3q | A3q A3q | G3h',
  },
  {
    slug: 'joyeux-anniversaire',
    title: 'Joyeux anniversaire',
    time: '4/4',
    showTime: false,
    rh: 'R | R | R | R | rh D4h-2 | R | rh G4h-5 | E4h-3 C4h | R | F4q-4 F4q E4h | C4h D4h | C4w',
    lh: 'G3q-4 G3q A3h | G3h C4h | B3w | G3q G3q A3h | G3h rh | C4w | G3q-4 G3q rh | R | B3h-2 A3h | R | R | R',
  },
  {
    slug: 'sur-le-pont-d-avignon',
    title: "Sur le pont d'Avignon",
    time: '4/4',
    showTime: true,
    rh: 'C4q rq C4h | D4q D4q D4h | E4q F4q G4q rq | rq rq D4q rq | C4q rq C4h | D4q D4q D4h | E4q F4q G4q C4q | D4q rq rh | C4q rq C4q rq | D4h C4h | C4q rq C4q rq | D4h C4h',
    lh: 'rq C4q rh | R | rq rq rq C4q | B3q C4q rq G3q | rq C4q rh | R | R | rq B3q C4h | rq C4q rq C4q | R | rq C4q rq C4q | R',
    fine: 8,
    repeatStart: 9,
    repeatEnd: 12,
    dc: 12,
  },
  {
    slug: 'maman-les-p-tits-bateaux',
    title: "Maman les p'tits bateaux",
    time: '4/4',
    showTime: false,
    rh: 'rh F4q-4 E4q | D4q C4q rh | R | rq D4h-2 C4q | rh F4q E4q | D4q C4q rh | R | @5/4 rq rw',
    lh: 'G3q-4 G3q rh | rh G3q A3q | C4q B3q G3q A3q | B3q rh rq | G3q G3q rh | rh G3q A3q | C4q B3q G3q A3q | B3q C4w',
  },
  {
    slug: 'savez-vous-planter-les-choux',
    title: 'Savez-vous planter les choux ?',
    time: '4/4',
    showTime: true,
    rh: 'rh | B4q-3 B4q A4q B4q | G4h-1 F#4q-2 G4q | A4q A4q G4q A4q | B4q G4q rh | B4q-3 B4q A4q B4q | G4h F#4q-2 G4q | A4q C5q-4 B4q A4q | G4w',
    lh: 'D4q-2 D4q | R | R | R | rh D4q D4q | R | R | rq D4q-4 E4q F#4q | R',
  },
  {
    slug: 'j-ai-du-bon-tabac',
    title: "J'ai du bon tabac",
    time: '4/4',
    showTime: true,
    rh: 'C4q D4q E4q C4q | D4h D4q E4q | F4h F4h | E4h E4h | C4q D4q E4q C4q | D4h D4q E4q | F4h G4h | C4w | G4h G4q F4q | E4h D4q E4q | F4h G4h | D4w | G4h G4q F4q | E4h D4q E4q | F4h G4h | D4w',
    lh: 'C3q D3q E3q C3q | D3h D3q E3q | F3h F3h | E3h E3h | C3q D3q E3q C3q | D3h D3q E3q | F3h G3h | C3w | G3h G3q F3q | E3h D3q E3q | F3h G3h | D3w | G3h G3q F3q | E3h D3q E3q | F3h G3h | D3w',
    fine: 8,
    repeatStart: 9,
    repeatEnd: 16,
    dc: 16,
  },
  {
    slug: 'le-roi-dagobert',
    title: 'Le roi Dagobert',
    time: '3/4',
    showTime: true,
    rh: 'E4q-3 | E4h D4q | D4h C4q | C4h. | D4h. | E4q F4q E4q | D4q C4q D4q | C4h. | rq C4q D4q | E4h-3 E4q | E4q F4q G4q | D4h D4q | D4q C4q D4q | E4h E4q | E4q F4q G4q | D4h. | rq rq E4q',
    lh: 'E3q | E3h D3q | D3h C3q | C3h. | D3h. | E3q F3q E3q | D3q C3q D3q | C3h. | R | C3+G3h. | C3+G3h. | C3+G3h. | C3+G3h. | C3+G3h. | C3+G3h. | C3+G3h. | rq rq E3q',
    repeatStart: 1,
    repeatEnd: 16,
    fine: 7,
  },
  {
    slug: 'trompette-et-tambour',
    title: 'Trompette et tambour',
    time: '4/4',
    showTime: true,
    rh: 'C4q C4e C4e C4q C4e E4e | G4q E4q C4q rq | G4q G4q G4q rq | R | C4q C4e C4e C4q C4e E4e | G4q E4q C4q rq | G4q G4q G4q rq | rq rq C5q-5 rq',
    lh: 'R | R | R | G3q-4 G3q G3q rq | R | R | rq rq rq G3q-4 | C4q-1 rq rh',
    rhWords: "Ma- dam' trom- pette et Mon- | sieur tam- bour | ta ta ta | | Ma- dam' trom- pette et Mon- | sieur tam- bour | ta ta ta | ho!",
    lhWords: '| | | boum boum boum | | | boum | boum',
  },
  {
    slug: 'sur-le-chemin-de-l-ecole',
    title: "Sur le chemin de l'école",
    time: '4/4',
    showTime: true,
    fifths: 1,
    rh: 'R | R | D4h-2 G4q G4q | G4q F#4q G4h | R | R | D4h-2 G4q G4q | G4q F#4q G4h | R | R | G4q F#4q G4h | G4q F#4q G4h | R | R | D4h G4q G4q | G4q F#4q G4h | rh rq D4q-2 | E4q F#4q G4h | G4q F#4q G4h | G4q F#4q G4h',
    lh: 'G3q-5 B3q D4q D4q | D4q C4q B3h | R | R | G3q-5 B3q D4q D4q | D4q C4q B3h | R | R | A3q-4 B3q C4q C4q | B3q A3q B3q B3q | R | R | G3q B3q D4q D4q | D4q C4q B3h | R | R | G3q-5 B3q D4q rq | R | R | R',
    rhWords: "| | je chan- te | Sol Fa Sol | | | en chan- tant | Sol Fa Sol | | | Sol Fa Sol | Sol Fa Sol | | | je chan- te | Sol Fa Sol | sou- | cis s'en- volent | Sol Fa Sol | Sol Fa Sol",
    lhWords: "sur le che- min | de l'é- cole, | | | et tous mes sou- | cis s'en- volent, | | | la mu- si- que | c'est ma- gi- que, | | | sur le che- min | de l'é- cole, | | | et tous mes | | |",
  },
  {
    slug: 'c-est-la-bagarre',
    title: "C'est la bagarre",
    time: '4/4',
    showTime: true,
    rh: '*f G4q-3 G4q F#4h-2 | R | *f G4q G4e G4e F#4h | R | *f G4q-3 A4q A4q G4q | Fn4w | rq *f E4q-1 Fn4q-2 F#4q-3 | G4w-4 | rq *f G4q-4 F#4q-3 Fn4q-2 | E4w-1',
    lh: 'R | *p G3q-2 G3q F#3h-3 | R | *p G3q G3e G3e F#3h | R | rq *p G3q-4 A3q-3 B3q-2 | C4w-1 | rq *p E3q-4 Fn3q-3 F#3q-2 | G3h-1 A3q-3 B3q | C4q F3+F#3q-43 F3+F#3h',
    rhWords: "Tiens un dièse | | en- cor' un dièse | | mais voi- là l'bé- | carre | c'est bien trop | tard | c'est la ba- | garre",
  },
  {
    slug: 'la-lecon',
    title: 'La leçon',
    time: '4/4',
    showTime: true,
    rh: '*mf D4e-2 D4e | E4h. D4e D4e | E4h. B3e-2 B3e | C4h. B3e B3e | C4h. A3e-1 B3e-2 | C4q-3 rq rq E4e-1 F4e-2 | G4h.-3',
    lh: 'Sq | Sq C3q! C4q! Sq | Sq C3q! C4q! Sq | Sq A2q! A3q! Sq | Sq A2q! A3q! rq | rq B3e-3 C4e-2 D4q-1 rq | Sq G3q!-1 G2q!-5',
    rhWords: "Quand j'ap- | prends la le- | çon je fais | bien at- ten- | tion",
    repeatEnd: 6,
  },
  {
    slug: 'entraine-toi',
    title: 'Entraîne-toi',
    time: '6/8',
    showTime: true,
    rh: 'C4e-1 D4e E4e D4e-1 E4e F4e | E4e-1 F4e G4e Sq. | R | R | A4e-3 G4e F4e A4e-3 G4e F4e | G4e-3 F4e E4e Sq. | R | R | R | R | C5e-3 B4e A4e C5e-3 B4e A4e | B4e-3 A4e G4e Sq. | R | R | F4e-3 E4e D4e F4e-3 E4e D4e | E4e-3 E4e-3 D4e-2 C4q.-1',
    lh: 'R | R | C4e-1 B3e-2 A3e-3 C4e-1 B3e-2 A3e-3 | B3e-1 A3e-2 G3e-3 Sq. | R | R | F3e-1 E3e-2 D3e-3 F3e-1 E3e-2 D3e-3 | E3e-1 D3e-2 C3e-3 Sq. | C3e-3 D3e E3e D3e-3 E3e F3e | E3e-3 F3e G3e Sq. | R | R | A3e-1 G3e F3e A3e-1 G3e F3e | G3e-1 F3e E3e Sq. | R | R',
    rhWords: "En- traî- ne- toi et compt' | jus- qu'à 3 (1_2_3) | | | la pro- chain' fois tu n'ou- | blie- ras pas | | | | | on con- ti- nue mais tout | à l'en- vers | | | c'est la main droite qui fi- | nit la der- nière",
  },
  {
    slug: 'do-re-mi-la-perdrix',
    title: 'Do, ré, mi, la perdrix',
    time: '2/4',
    showTime: true,
    rh: 'C4e-1 D4e E4q | E4e-3 E4e E4q | E4e-3 F4e G4q | G4e-5 G4e G4q | F4e-4 E4e D4q | D4e-2 D4e D4q | E4e-3 D4e C4q | C4e-1 C4e C4e C4e | C5e-5 B4e A4q | A4e-3 A4e A4q | B4e-4 A4e G4q | G4e-2 G4e G4q | A4e-3 G4e F4q | F4e-1 F4e F4q | E4e-3 D4e C4q | C4e-1 C4e C4e C4e',
    rhWords: "Do ré mi | la per- drix | mi fa sol | elle s'en- vole | fa mi ré | dans un pré | mi ré do | au bord de l'eau | Do si la | la voi- là | si la sol | dans son vol | la sol fa | près du bois | mi ré do | au bord de l'eau",
  },
  {
    slug: 'a-quoi-tu-penses',
    title: 'À quoi tu penses ?',
    time: '6/8',
    showTime: true,
    rh: 'rq. | R | R | F4q-4 G4e F4q G4e | E4q.-3 rq. | R | R | G4q-5 G4e F4e E4e D4e | C4q.',
    lh: '*p G3e-5 A3e G3e | C4q-2 C4e G3e A3e G3e | D4q-1 D4e G3e A3e G3e | R | rq. G3e-5 A3e G3e | C4q-2 C4e G3e A3e G3e | D4q-1 D4e G3e A3e G3e | R | rq.',
    rhWords: '| | | no dans le tem- | po | | | Sol Sol Fa Mi Ré | Do',
    lhWords: "À quoi tu | pen- ses quand tu a- | van- ces sur le pia-> | | tu te ba- | lan- ces et tu t'é- | lan- ces Sol La Sol",
    repeatEnd: 8,
  },
]
