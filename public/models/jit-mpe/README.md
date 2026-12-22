# What mic mode hears with

`piano-1.safetensors` and `piano-1.calibration.json` are read by
`public/js/jitMpe.js`. The network is JIT-MPE, system S, by Yoshiyuki Kobayashi
([Frieve-A/jit-mpe](https://github.com/Frieve-A/jit-mpe) at 08bbd5a, MIT, see
`LICENSE`; arXiv 2610.33113). The weights started from the released ones
(`S-s1`) and were trained further, on 2026-12-22, for a piano heard by a tablet
across a room. The calibration is the released one.

New weights take new file names: the offline cache keeps these across deploys.

## What they were trained on

20 hours of synthetic piano, whose notes are known exactly. Two thirds are real
playing, as the app's note log keeps it, transposed; the rest chords, scales,
repeated keys and dense ragtime made up over the whole keyboard. Rooms, microphones,
noise and voices were put on while training, the voices as nobody playing.

| Played on | By | Licence |
| --- | --- | --- |
| Kawai upright (UprightPianoKW), old upright (PianoFB) | FreePats | CC0 |
| Yamaha C5 (Salamander Grand Piano) | Alexander Holm | CC BY 3.0 |
| Yamaha Disklavier Pro | Zenph Studios, FreePats | CC BY 3.0 |
| Kawai grand, Steinway B, Knight and Yamaha uprights | Versilian Studios (VCSL) | CC0 |
| Splendid Grand Piano (Steinway) | AKAI | public domain |
| Yamaha C3 (Headroom Piano) | Bengt Nilsson | CC BY 4.0 |

The voices are LibriSpeech's (dev-clean, CC BY 4.0).

**Never train on** the recordings of IDMT-PIANO-MM (CC BY-NC-ND, evaluation
only), nor on the takes kept to measure by. MAESTRO, MAPS and SMD are
non-commercial, which this repository's licence is not.

## What they score

On recordings no weights were trained on, and that no choice was made by: rooms
2, 4, 6 and 8 of [IDMT-PIANO-MM](https://zenodo.org/records/7544248), four
pianos and nine pieces heard by an iPad, 6885 keys; and three takes made at home
on an iPad, one of them with pedal and voices behind, 654 keys. *Before* is
the released network announcing whatever it heard; *now* is mic mode following a
score, which knows what it is waiting for.

| | Before | Now |
| --- | --- | --- |
| IDMT, iPad: keys found | 88.9 % | 93.9 % |
| announced, nobody played | 44 per 100 keys | 0.3 |
| Takes at home: keys found | 92.8 % | 97.4 % |
| announced, nobody played | 24 per 100 keys | 0.6 |

Phones and a pair of studio microphones over the same rooms give 93.0 to 93.7 %
and 0.3 to 0.4.

What that leaves, on the same iPad recordings:

- A chord with a key unheard would hold the score back. Following the player
  past it (`heardAhead` in `musicxml.js`), the score is left behind once in 270
  chords instead of once in 28. The exception is a dense rag at full speed, once
  in 18: one of its keys in seven goes unheard.
- Of real mistakes, a key a tone or a semitone off, about half are told. A wrong
  note is only said when the sound leaves no doubt.
- A key the score asks for is taken when its neighbour is struck instead 0.7 %
  of the time, and when its octave is, 4 %.
