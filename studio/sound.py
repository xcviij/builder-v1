"""Background sound for places: wind, rain, sea and so on, made from shaped noise."""
from __future__ import annotations

import numpy as np

from .media import RATE


def _noise(rng, n: int, low: float, high: float) -> np.ndarray:
    """Noise between two pitches, with soft edges, at a steady loudness."""
    size = 1 << int(np.ceil(np.log2(max(n, 2))))
    f = np.fft.rfftfreq(size, 1 / RATE)
    shape = 1 / (1 + (low / np.maximum(f, 1)) ** 4) / (1 + (f / high) ** 4)
    x = np.fft.irfft(np.fft.rfft(rng.normal(0, 1, size)) * shape, size)[:n]
    return (x / (x.std() + 1e-9)).astype(np.float32)


def _swell(rng, n: int, period: float, depth: float) -> np.ndarray:
    """A slow, uneven rise and fall between 1-depth and 1."""
    t = np.arange(n) / RATE
    a = np.sin(2 * np.pi * t / period + rng.uniform(0, 6.28)) + .5 * np.sin(2 * np.pi * t / (period * .37) + rng.uniform(0, 6.28))
    return (1 - depth * (.5 - a / 3)).astype(np.float32)


def _sprinkle(rng, n: int, per_second: float, make) -> np.ndarray:
    out = np.zeros(n, np.float32)
    for at in rng.uniform(0, n, rng.poisson(per_second * n / RATE)).astype(int):
        s = make()[: n - at]
        out[at:at + len(s)] += s
    return out


def ambience(kind: str, seconds: float, seed: int) -> np.ndarray:
    """Mono sound at a natural level for sitting under a voice."""
    rng = np.random.default_rng(seed)
    n = int(seconds * RATE)

    def crackle():
        t = np.arange(int(.03 * RATE)) / RATE
        return (rng.normal(0, 1, len(t)) * np.exp(-t * rng.uniform(150, 500)) * rng.uniform(.2, 1)).astype(np.float32)

    def chirp():
        t = np.arange(int(rng.uniform(.07, .16) * RATE)) / RATE
        f, bend = rng.uniform(2300, 4200), rng.uniform(-2500, 2500)
        note = np.sin(2 * np.pi * (f * t + bend * t * t)) * np.sin(np.pi * t / t[-1]) ** 2
        gap = np.zeros(int(.07 * RATE))
        return (np.concatenate([x for _ in range(rng.integers(1, 5)) for x in (note, gap)]) * rng.uniform(.2, 1)).astype(np.float32)

    if kind == "wind":
        return .035 * _noise(rng, n, 180, 700) * _swell(rng, n, 6, .7)
    if kind == "rain":
        return .02 * _noise(rng, n, 1200, 9000) * _swell(rng, n, 9, .2) + .012 * _noise(rng, n, 200, 900)
    if kind == "sea":
        return .045 * _noise(rng, n, 120, 1100) * _swell(rng, n, 7.5, .85) ** 2 + .008 * _noise(rng, n, 1500, 6000) * _swell(rng, n, 7.5, .9)
    if kind == "forest":
        return .012 * _noise(rng, n, 300, 1600) * _swell(rng, n, 8, .6) + .035 * _sprinkle(rng, n, .55, chirp)
    if kind == "night":
        t = np.arange(n) / RATE
        pulse = np.maximum(0, np.sin(2 * np.pi * 15 * t)) * (np.sin(2 * np.pi * .9 * t + 1) > -.3)
        smooth = np.convolve(pulse, np.ones(200) / 200, "same")
        return (.011 * np.sin(2 * np.pi * 4300 * t) * smooth).astype(np.float32) + .01 * _noise(rng, n, 150, 600) * _swell(rng, n, 9, .5)
    if kind == "fire":
        return .02 * _noise(rng, n, 80, 420) * _swell(rng, n, 3, .4) + .09 * _sprinkle(rng, n, 7, crackle)
    if kind == "city":
        return .03 * _noise(rng, n, 50, 260) * _swell(rng, n, 11, .4) + .005 * _noise(rng, n, 500, 2500)
    return np.zeros(n, np.float32)
