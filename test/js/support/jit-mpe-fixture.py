"""Writes test/js/jit-mpe-logits.json: what the original JIT-MPE answers on the test's signal.

    git clone https://github.com/Frieve-A/jit-mpe && pip install -e jit-mpe
    python test/js/support/jit-mpe-fixture.py

test/js/jitMpe.test.js builds the same signal and holds the JavaScript port (public/dev/jitMpe.js) to these
logits and to the decisions the original draws from them, so the port is checked against the network it
claims to be, not against itself. Run it again only if the weights in public/dev/jit-mpe/ are replaced.
"""
import json
from pathlib import Path

import numpy as np
import torch
from jit_mpe.eval import deadline
from jit_mpe.frontend import CHUNK_ROWS, RATE, Frontend
from jit_mpe.weights import load

SECONDS = 1.5
NOTES = [(60, 0.2), (64, 0.2), (67, 0.2), (72, 0.8)]      # MIDI, start in seconds: a chord, then a key over it
ROWS = [8, 11, 14, 24, 38, 41, 44, 69]                    # rows kept: around both attacks, and while they ring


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


system = load('S', 1)
with torch.no_grad():
    x, _, silent = deadline.analyse(signal(), Frontend())
    presence = system.model(torch.as_tensor(x)[None], CHUNK_ROWS)[0][0]
    # Where each head finds each key sounding, as places in the row's [88 * 5] answers.
    active = (system.active(presence) & ~torch.as_tensor(silent)[:, None, None]).numpy()
    presence = presence.numpy()
fixture = {
    'source': 'github.com/Frieve-A/jit-mpe at 08bbd5a, system S, seed 1: presence logits before the calibration bias, and what is active with it',
    'sampleRate': RATE, 'seconds': SECONDS, 'notes': NOTES, 'rows': ROWS,
    'silent': [bool(silent[r]) for r in ROWS],
    'presence': [[round(float(v), 4) for v in presence[r].reshape(-1)] for r in ROWS],
    'active': [np.flatnonzero(active[r].reshape(-1)).tolist() for r in ROWS],
}
path = Path(__file__).resolve().parents[1] / 'jit-mpe-logits.json'
path.write_text(json.dumps(fixture, separators=(',', ':')) + '\n', encoding='utf-8')
print(path, path.stat().st_size, 'bytes; rows', len(x))
