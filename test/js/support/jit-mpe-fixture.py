"""Writes test/js/jit-mpe-logits.json: what the original JIT-MPE answers on the test's signal.

    git clone https://github.com/Frieve-A/jit-mpe && pip install -e jit-mpe
    python test/js/support/jit-mpe-fixture.py

test/js/jitMpe.test.js builds the same signal and holds the JavaScript port (public/dev/jitMpe.js) to these
logits, to the decisions the original draws from them and to the keys a listener starts from them (starts()
below, written apart from the port's), so the port is checked against the network it claims to be, not
against itself. Run it again only if the weights in public/dev/jit-mpe/ are replaced.
"""
import json
from pathlib import Path

import numpy as np
import torch
from jit_mpe.eval import deadline
from jit_mpe.frontend import CHUNK_ROWS, RATE, Frontend
from jit_mpe.weights import load

SECONDS = 2.0
# MIDI, start in seconds: a chord, a key over it, then a key of the chord struck again while it rings
NOTES = [(60, 0.2), (64, 0.2), (67, 0.2), (72, 0.8), (64, 1.3)]
ROWS = [8, 11, 14, 24, 38, 41, 44, 64, 67, 70, 94]        # rows kept: around the attacks, and while they ring
HEAD, DELAY, GAP, ONSET_HEAD, ONSET_DELAY, APART = 3, 4, 2, 2, 4, 5


def signal():
    """Each note as six harmonics dying away: sum over h of 0.05 / h * sin(2 pi h f t) * exp(-3 t)."""
    t = np.arange(int(SECONDS * RATE)) / RATE
    out = np.zeros(len(t))
    for midi, start in NOTES:
        f, u = 440 * 2 ** ((midi - 69) / 12), t - start
        on = u >= 0
        for h in range(1, 7):
            out[on] += 0.05 / h * np.sin(2 * np.pi * h * f * u[on]) * np.exp(-3 * u[on])
    return out.astype(np.float32)


def starts(active, onset):
    """The keys a listener announces, row by row with nothing ahead, as [MIDI, row heard, row known] (rows counted
    from 1): where head HEAD finds a key sounding after GAP rows of not, and where the onset head peaks while the
    key sounds, a peak showing one row late; never twice within APART rows."""
    out = []
    for p in range(88):
        a, o, quiet, last = active[:, p, HEAD], onset[:, p, ONSET_HEAD], GAP, -10 ** 9
        for r in range(len(a)):
            rows, heard = r + 1, None
            if a[r] and quiet >= GAP:
                heard = rows - DELAY
            elif r >= 2 and o[r - 1] >= 0 and o[r - 1] >= o[r - 2] and o[r - 1] > o[r] and (a[r] or a[r - 1]):
                heard = rows - 1 - ONSET_DELAY
            if heard is not None and heard - last > APART:
                last = heard
                out.append([21 + p, heard, rows])
            quiet = 0 if a[r] else min(GAP, quiet + 1)
    return sorted(out, key=lambda e: (e[2], e[0]))


system = load('S', 1)
with torch.no_grad():
    x, _, silent = deadline.analyse(signal(), Frontend())
    presence, onset = system.model(torch.as_tensor(x)[None], CHUNK_ROWS)
    presence, onset = presence[0], onset[0].numpy()
    # Where each head finds each key sounding, as places in the row's [88 * 5] answers.
    active = (system.active(presence) & ~torch.as_tensor(silent)[:, None, None]).numpy()
    presence = presence.numpy()
fixture = {
    'source': 'github.com/Frieve-A/jit-mpe at 08bbd5a, system S, seed 1: presence logits before the calibration bias, what is active with it, '
              'the logits of the onset head that looks 4 rows back, and the keys a listener starts from both',
    'sampleRate': RATE, 'seconds': SECONDS, 'notes': NOTES, 'rows': ROWS,
    'silent': [bool(silent[r]) for r in ROWS],
    'presence': [[round(float(v), 4) for v in presence[r].reshape(-1)] for r in ROWS],
    'active': [np.flatnonzero(active[r].reshape(-1)).tolist() for r in ROWS],
    'onset': [[round(float(v), 4) for v in onset[r, :, ONSET_HEAD]] for r in ROWS],
    'starts': starts(active, onset),
}
path = Path(__file__).resolve().parents[1] / 'jit-mpe-logits.json'
path.write_text(json.dumps(fixture, separators=(',', ':')) + '\n', encoding='utf-8')
print(path, path.stat().st_size, 'bytes; rows', len(x), 'starts', fixture['starts'])
# How far from a decision the nearest answer is: a port that differs by less decides alike.
on = presence[:, :, HEAD] + np.asarray(system.bias)[:, HEAD]
print('nearest presence to its threshold', float(np.abs(on).min()), '; onset peaks at', sorted(round(float(v), 3) for v in onset[:, :, ONSET_HEAD].reshape(-1) if v > -1)[-6:])
