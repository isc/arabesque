"""Writes test/js/jit-mpe-logits.json: what the original JIT-MPE answers on the test's signal, with the app's weights.

    git clone https://github.com/Frieve-A/jit-mpe && pip install -e jit-mpe
    python test/js/support/jit-mpe-fixture.py

test/js/jitMpe.test.js builds the same signal and holds the JavaScript port (public/js/jitMpe.js) to these
logits, to the decisions the original draws from them and to the keys a listener starts from them (starts()
below, written apart from the port's), so the port is checked against the network it claims to be, not
against itself. Run it again only if the weights in public/models/jit-mpe/ or the listener's rules are replaced.
"""
import json
from pathlib import Path

import numpy as np
import torch
from jit_mpe.eval import deadline
from jit_mpe.frontend import CHUNK_ROWS, RATE, Frontend
from jit_mpe.models import build
from jit_mpe.weights import bias_matrix
from safetensors.torch import load_file

MODEL = Path(__file__).resolve().parents[3] / 'public/models/jit-mpe'

SECONDS = 2.0
# MIDI, start in seconds: a chord, a key over it, then a key of the chord struck again while it rings
NOTES = [(60, 0.2), (64, 0.2), (67, 0.2), (72, 0.8), (64, 1.3)]
ROWS = [8, 11, 14, 24, 38, 41, 44, 64, 67, 70, 94]        # rows kept: around the attacks, and while they ring
HEAD, DELAY, ONSET_HEAD, ONSET_DELAY, APART = 3, 4, 2, 4, 5
# RULES of jitMpe.js
RULES = {'sure': dict(ease=-2, gap=4, attack=1, again=2, rise=3), 'likely': dict(ease=1, gap=2, attack=-3.5, again=-1.5, rise=1)}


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


def starts(sounding, onset, ease, gap, attack, again, rise):
    """The keys a listener announces by one rule, row by row with nothing ahead, as [MIDI, row heard, row known] (rows
    counted from 1): where a key sounds after `gap` rows of not, the onset head having reached `attack` in the last six
    rows; and where the onset head peaks at `again`, `rise` above its least since the key last started, while the key
    sounds, a peak showing one row late; never twice within APART rows."""
    out = []
    for p in range(88):
        on, o, last, since = sounding[:, p] + ease >= 0, onset[:, p], -10 ** 9, 0
        for r in range(len(on)):
            heard = None
            if on[r] and not on[max(0, r - gap):r].any() and o[max(0, r - 5):r + 1].max() >= attack:
                heard = r + 1 - DELAY
            elif r >= 2 and o[r - 1] >= again and o[r - 1] >= o[r - 2] and o[r - 1] > o[r] and on[r - 1:r + 1].any() and o[r - 1] - o[since:r].min() >= rise:
                heard = r - ONSET_DELAY
            if heard is not None and heard - last > APART:
                last, since = heard, r
                out.append([21 + p, heard, r + 1])
    return sorted(out, key=lambda e: (e[2], e[0]))


calibration = json.loads((MODEL / 'piano-1.calibration.json').read_text(encoding='utf-8'))
model = build('S', stage2=True)
model.load_state_dict(load_file(MODEL / 'piano-1.safetensors'))
model.eval()
bias = bias_matrix(calibration).numpy()
with torch.no_grad():
    x, _, silent = deadline.analyse(signal(), Frontend())
    presence, onset = model(torch.as_tensor(x)[None], CHUNK_ROWS)
    presence, onset = presence[0].numpy(), onset[0].numpy()
silent = np.asarray(silent, bool)
# Where each head finds each key sounding, as places in the row's [88 * 5] answers.
sounding = np.where(silent[:, None, None], -np.inf, presence.astype(np.float64) + bias)
active = sounding >= 0
fixture = {
    'source': 'github.com/Frieve-A/jit-mpe at 08bbd5a, system S, with public/models/jit-mpe/piano-1: presence logits before the calibration '
              'bias, what is active with it, the logits of the onset head that looks 4 rows back, and the keys a listener starts from both',
    'sampleRate': RATE, 'seconds': SECONDS, 'notes': NOTES, 'rows': ROWS,
    'silent': [bool(silent[r]) for r in ROWS],
    'presence': [[round(float(v), 4) for v in presence[r].reshape(-1)] for r in ROWS],
    'active': [np.flatnonzero(active[r].reshape(-1)).tolist() for r in ROWS],
    'onset': [[round(float(v), 4) for v in onset[r, :, ONSET_HEAD]] for r in ROWS],
    'starts': {rule: starts(sounding[:, :, HEAD], onset[:, :, ONSET_HEAD], **values) for rule, values in RULES.items()},
}
path = Path(__file__).resolve().parents[1] / 'jit-mpe-logits.json'
path.write_text(json.dumps(fixture, separators=(',', ':')) + '\n', encoding='utf-8')
print(path, path.stat().st_size, 'bytes; rows', len(x), 'starts', fixture['starts'])
# How far from a decision the nearest answer is: a port that differs by less decides alike.
print('nearest presence to its threshold', float(np.abs(sounding[:, :, HEAD]).min()))
