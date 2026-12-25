"""Original background music, synthesised on this computer so it is free to use."""
from __future__ import annotations

import numpy as np

from .media import RATE

# mood -> (tempo, chords as semitones from A2, pluck level, pulse level, brightness)
MOODS = {
    "calm": (66, [(0, 7, 12, 16), (-4, 3, 8, 15), (3, 10, 15, 19), (-2, 5, 10, 14)], .5, 0, 3),
    "joyful": (104, [(3, 10, 15, 19), (-2, 5, 10, 14), (0, 7, 12, 15), (-4, 3, 8, 12)], .9, .35, 5),
    "adventurous": (96, [(0, 7, 12, 15), (-4, 3, 8, 12), (3, 10, 15, 19), (-2, 5, 10, 14)], .7, .6, 5),
    "mysterious": (60, [(0, 7, 12, 15), (1, 8, 13, 17), (0, 7, 10, 15), (-4, 3, 8, 15)], .55, 0, 2),
    "sad": (56, [(0, 7, 12, 15), (-4, 3, 8, 12), (-7, 0, 5, 8), (-5, 2, 7, 11)], .5, 0, 2),
    "tense": (84, [(0, 7, 12, 15), (0, 6, 12, 15), (-4, 3, 8, 12), (-5, 2, 7, 11)], .25, .7, 3),
}


def _hz(semitones: float) -> float:
    return 110.0 * 2 ** (semitones / 12)


def compose(mood: str, seconds: float, seed: int) -> np.ndarray:
    """Stereo (n, 2) float32, peaking at 1."""
    tempo, chords, pluck, pulse, bright = MOODS.get(mood, MOODS["calm"])
    rng = np.random.default_rng(seed)
    beat = 60 / tempo
    bar = beat * 4
    n = int(seconds * RATE)
    out = np.zeros((n + RATE * 4, 2), np.float32)

    def add(at: float, sound: np.ndarray, pan: float) -> None:
        i = int(at * RATE)
        if i >= len(out):
            return
        sound = sound[: len(out) - i]
        out[i:i + len(sound), 0] += sound * (1 - pan)
        out[i:i + len(sound), 1] += sound * pan

    for b in range(int(seconds / bar) + 1):
        chord = chords[b % len(chords)]
        t = np.arange(int((bar + 1.2) * RATE)) / RATE
        swell = np.minimum(1, t / 1.1) * np.minimum(1, np.maximum(0, (bar + 1.2 - t) / 1.2))
        for j, note in enumerate(chord):
            for detune, pan in ((.9975, .25), (1.0025, .75)):
                f = _hz(note) * detune
                ph = rng.uniform(0, 6.28)
                tone = sum(np.sin(2 * np.pi * f * k * t + ph * k) / k ** 2 for k in range(1, bright + 1))
                add(b * bar, (tone * swell * .1).astype(np.float32), pan)
        bt = np.arange(int(bar * RATE)) / RATE
        add(b * bar, (np.sin(2 * np.pi * _hz(chord[0] - 12) * bt) * np.minimum(1, bt / .05) * np.exp(-bt * .5) * .3).astype(np.float32), .5)
        steps = 8
        pattern = rng.permutation([0, 1, 2, 3, 2, 1, 3, 2]) if b % 4 == 3 else [0, 1, 2, 3, 2, 3, 1, 2]
        for s in range(steps):
            at = (b + s / steps) * bar
            if rng.random() < .85:
                pt = np.arange(int(1.6 * RATE)) / RATE
                f = _hz(chord[pattern[s]] + 12)
                p = (np.sin(2 * np.pi * f * pt) + .35 * np.sin(4 * np.pi * f * pt) * np.exp(-pt * 5)) * np.exp(-pt * 3.4)
                p *= np.minimum(1, pt / .006)
                add(at, (p * .13 * pluck * rng.uniform(.6, 1)).astype(np.float32), .3 + .4 * (s % 2))
            if pulse and s % 2 == 0:
                kt = np.arange(int(.32 * RATE)) / RATE
                k = np.sin(2 * np.pi * (48 * kt + 5 * (1 - np.exp(-kt * 26)))) * np.exp(-kt * 13)
                add(at, (k * .4 * pulse).astype(np.float32), .5)

    # A small hall: convolve with decaying noise
    rt = np.arange(int(2.2 * RATE)) / RATE
    size = 1 << int(np.ceil(np.log2(len(out) + len(rt))))
    wet = np.empty_like(out)
    for c in range(2):
        ir = rng.normal(0, 1, len(rt)) * np.exp(-rt * 3) * np.minimum(1, rt / .01)
        ir /= np.sqrt((ir ** 2).sum())
        wet[:, c] = np.fft.irfft(np.fft.rfft(out[:, c], size) * np.fft.rfft(ir, size), size)[: len(out)]
    out = (out + .35 * wet)[:n]
    fade_in, fade_out = min(n, int(1.2 * RATE)), min(n, int(2.5 * RATE))
    out[:fade_in] *= np.linspace(0, 1, fade_in)[:, None] ** 1.5
    out[n - fade_out:] *= np.linspace(1, 0, fade_out)[:, None] ** 1.5
    return out / max(1e-6, float(np.abs(out).max()))


JOIN = 2.0


def score(sections: list[tuple[str, float]], seed: int) -> np.ndarray:
    """Music for a whole film. The mood changes with each chapter, melting into the next."""
    merged: list[list] = []
    for mood, seconds in sections:
        if merged and merged[-1][0] == mood:
            merged[-1][1] += seconds
        else:
            merged.append([mood, seconds])
    total = int(sum(s for _, s in merged) * RATE)
    out = np.zeros((total, 2), np.float32)
    at = 0.0
    for i, (mood, seconds) in enumerate(merged):
        part = compose(mood, seconds + (JOIN if i < len(merged) - 1 else 0), seed + i)
        start = int(at * RATE)
        part = part[: total - start]
        out[start:start + len(part)] += part
        at += seconds
    return out / max(1e-6, float(np.abs(out).max()))
