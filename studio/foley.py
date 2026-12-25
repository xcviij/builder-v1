"""Sound effects made from scratch: struck, rubbed, blown and bubbling things, built from resonances and shaped noise."""
from __future__ import annotations

import functools

import numpy as np

from .media import RATE

TAU = 2 * np.pi


def _t(s: float) -> np.ndarray:
    return np.arange(max(8, int(s * RATE))) / RATE


def _air(rng, n: int, low, high) -> np.ndarray:
    """Noise between two pitches. Both may glide: give (from, to)."""
    x = rng.normal(0, 1, n)
    if np.isscalar(low) and np.isscalar(high):
        f = np.fft.rfftfreq(n, 1 / RATE)
        y = np.fft.irfft(np.fft.rfft(x) / np.sqrt(1 + (low / np.maximum(f, 1)) ** 6) / np.sqrt(1 + (f / high) ** 6), n)
        return y / (y.std() + 1e-9)
    size, hop, out = 1024, 256, np.zeros(n + 2048)
    f, w, lows, highs = np.fft.rfftfreq(size, 1 / RATE), np.hanning(size), np.broadcast_to(low, 2), np.broadcast_to(high, 2)
    x = np.concatenate([x, np.zeros(2048)])
    for i in range(0, n, hop):
        u = i / n
        a, b = lows[0] * (lows[1] / lows[0]) ** u, highs[0] * (highs[1] / highs[0]) ** u
        out[i:i + size] += np.fft.irfft(np.fft.rfft(x[i:i + size] * w) / np.sqrt(1 + (a / np.maximum(f, 1)) ** 6) / np.sqrt(1 + (f / b) ** 6), size) * w
    out = out[:n]
    return out / (out.std() + 1e-9)


def _ring(t, tones, rng=None, bend: float = 0) -> np.ndarray:
    """A struck object: [(pitch, how fast it fades, loudness), ...]"""
    y = np.zeros(len(t))
    for f, fade, a in tones:
        y += a * np.sin(TAU * f * (t + bend * (1 - np.exp(-t * 30)) / 30) + (rng.uniform(0, 6) if rng is not None else 0)) * np.exp(-t * fade)
    return y


def _put(out, at: float, x) -> None:
    i = int(at * RATE)
    if 0 <= i < len(out):
        x = x[:len(out) - i]
        out[i:i + len(x)] += x


def _swell(t, up: float, down: float) -> np.ndarray:
    return np.minimum(1, t / max(1e-3, up)) * np.clip((t[-1] - t) / max(1e-3, down), 0, 1)


def _grains(rng, s: float, per: float, make) -> np.ndarray:
    out = np.zeros(int(s * RATE))
    for at in np.sort(rng.uniform(0, s * .97, max(1, rng.poisson(per * s)))):
        _put(out, at, make(at / s))
    return out


def _click(rng, low, high, fade, s=.05):
    t = _t(s)
    return _air(rng, len(t), low, high) * np.exp(-t * fade) * np.minimum(1, t / .0008)


def _step(rng, size: float, body: float, tones, grit=(0, 1, 1, 1), n: int = 0) -> np.ndarray:
    """A footfall: heel, then toe, then whatever the ground gives off."""
    out, k = np.zeros(int(.42 * RATE)), 1 / max(.5, size) ** .5
    for at, a in ((0, 1), (.055 * size ** .5 + .02, .55)):
        t = _t(.16)
        _put(out, at, a * body * (np.sin(TAU * 78 * k * t - 2.2 * np.exp(-t * 60)) * np.exp(-t * 38) + _ring(t, [(f * k * rng.uniform(.96, 1.04), d, v) for f, d, v in tones], rng)))
        if grit[0]:
            _put(out, at, a * grit[0] * _click(rng, grit[1], grit[2], grit[3], .2))
    if n:
        _put(out, .01, _grains(rng, .26, n / .26, lambda u: .5 * rng.uniform(.2, 1) * (1 - u) * _click(rng, grit[1], grit[2] * 1.2, 260, .02)))
    return out


def _bubble(rng, f: float):
    t = _t(.09)
    return np.sin(TAU * (f * t + f * 4.5 * t * t)) * np.exp(-t * 42) * np.minimum(1, t / .003)


@functools.lru_cache(512)
def make(kind: str, size: float = 1.0, seconds: float = 0.0, seed: int = 0) -> np.ndarray:
    """One sound, mono, with its loudest moment near 1. size is how big the thing is, seconds how long it goes on (0: as long as it does by itself)."""
    r, z = np.random.default_rng(seed * 7919 + sum(map(ord, kind))), float(np.clip(size, .3, 4))
    k = z ** -.5
    s = seconds

    def bell(f, long, parts=((1, 1, 1), (2.0, 1.4, .5), (2.76, 2.1, .4), (5.4, 4, .22), (8.9, 7, .12))):
        t = _t(long)
        return _ring(t, [(f * m, d * 5 / long, a) for m, d, a in parts], r)

    def step_wood():
        return _step(r, z, .9, [(182, 40, .5), (331, 55, .3), (610, 80, .16)], (.1, 900, 5000, 120))

    def fire():
        t = _t(s or 1.6)
        crackle = np.resize(_grains(r, len(t) / RATE, 16, lambda u: 2 * r.uniform(.2, 1) * _click(r, 900, 7000, 300, .03)), len(t))
        return (.5 * _air(r, len(t), 90, 700) * (1 + .5 * np.sin(TAU * 7 * t + 2 * np.sin(t * 9))) + crackle) * _swell(t, .15, .5)

    def splash():
        t = _t(.9 * z ** .3)
        out = _air(r, len(t), (500, 900), (5200, 2600)) * np.exp(-t * 6) * np.minimum(1, t / .006) * .5
        for _ in range(int(16 * z)):
            _put(out, r.uniform(.03, .6), .35 * r.uniform(.2, 1) * _bubble(r, r.uniform(420, 1500) * k))
        return out

    def knock(n=3, gap=.2):
        out = np.zeros(int((n * gap + .3) * RATE))
        for i in range(n):
            t = _t(.2)
            _put(out, i * gap * r.uniform(.94, 1.06), r.uniform(.8, 1) * (_ring(t, [(150 * k, 34, 1), (287 * k, 44, .6), (523 * k, 60, .35), (890 * k, 90, .15)], r) + .25 * _click(r, 600, 4000, 200, .2)))
        return out

    def creak():
        t = _t(s or .9)
        f = 34 + 26 * np.sin(np.linspace(.2, 2.9, len(t))) + 6 * np.sin(t * 9)
        ph = np.cumsum(f) / RATE
        pulse = np.maximum(0, 1 - (ph % 1) * 9)
        body = np.zeros(len(t))
        for f0, a in ((620, 1), (1130, .7), (1820, .4), (2700, .2)):
            q = np.exp(-_t(.02) * 260) * np.sin(TAU * f0 * k * _t(.02))
            body += a * np.convolve(pulse, q, "same")
        return body * _swell(t, .1, .25)

    def whoosh(a=300, b=2400, long=.55):
        t = _t(s or long * z ** .3)
        up = _air(r, len(t) // 2, (a * k, b * k), (a * 3 * k, b * 1.6 * k))
        down = _air(r, len(t) - len(up), (b * k, a * k), (b * 1.6 * k, a * 3 * k))
        return np.concatenate([up, down]) * np.maximum(0, np.sin(np.pi * np.linspace(0, 1, len(t)))) ** 2.2

    def magic():
        t = _t(max(1.4, s + .8))
        out, scale = np.zeros(len(t)), [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24]
        n = int(9 * (s or 1) + 6)
        for i in range(n):
            f = 880 * 2 ** (scale[min(10, int(i / n * 9) + r.integers(0, 2))] / 12)
            _put(out, i / n * max(.5, s or .7) * r.uniform(.96, 1.04), .3 * r.uniform(.5, 1) * bell(f, .9))
        return out + .05 * _air(r, len(t), 4000, 11000) * _swell(t, .3, .9)

    def thunder():
        t = _t(4)
        out = _air(r, len(t), 25, 160) * np.exp(-t * .9) * (1 + .6 * np.interp(t, np.linspace(0, 4, 24), r.uniform(-1, 1, 24))) * np.minimum(1, t / .05)
        return out + .5 * _air(r, len(t), 200, 3500) * np.exp(-t * 7) * np.minimum(1, t / .01)

    def glass():
        t = _t(1.1)
        out = .6 * _click(r, 2500, 12000, 60, 1.1)[:len(t)]
        for _ in range(int(14 * z)):
            f = r.uniform(2100, 7800) * k
            _put(out, abs(r.normal(0, .14)), .3 * r.uniform(.2, 1) * _ring(_t(.35), [(f, 18, 1), (f * 1.52, 28, .5)], r))
        return out

    def engine():
        t = _t(s or 2)
        f = 32 * k * (1 + .04 * np.sin(t * 5))
        ph = np.cumsum(f) / RATE
        return (sum(np.sin(TAU * ph * h + h) / h ** .8 for h in range(1, 14)) + .5 * _air(r, len(t), 80, 700) * (.6 + .4 * np.sin(TAU * ph))) * _swell(t, .25, .4)

    def snore():
        t = _t(s or 1.9)
        half = np.maximum(0, np.sin(np.pi * np.clip(t / (t[-1] * .55), 0, 1))) ** 1.5
        out = np.clip((t - t[-1] * .6) / (t[-1] * .4), 0, 1)
        return _air(r, len(t), 110 * k, 900 * k) * (np.maximum(0, np.sin(TAU * 27 * k * t)) ** 3) * half + .25 * _air(r, len(t), 700, 3200) * np.sin(np.pi * out) ** 2

    def flaps(low, high, rate, n, width=.09):
        out = np.zeros(int((n / rate + .15) * RATE))
        for i in range(n):
            t = _t(width)
            _put(out, i / rate * r.uniform(.96, 1.04), r.uniform(.7, 1) * _air(r, len(t), low * k, high * k) * np.maximum(0, np.sin(np.pi * t / t[-1])) ** 1.5)
        return out

    def drum(f, fade, noise=.1):
        t = _t(1.0)
        return np.sin(TAU * (f * k * t + 2.2 * (1 - np.exp(-t * 24)))) * np.exp(-t * fade) + noise * _click(r, 300, 3000, 60, 1.0)[:len(t)]

    def sing(f0, f1, long, wob=0.0, parts=(1, .12, .03)):
        t = _t(s or long)
        f = np.geomspace(f0 * k, f1 * k, len(t)) * (1 + wob * np.sin(TAU * 5.5 * t))
        ph = np.cumsum(f) / RATE
        return sum(a * np.sin(TAU * ph * (i + 1)) for i, a in enumerate(parts)) * _swell(t, .02, .08)

    recipes = {
        "step_wood": step_wood,
        "step_stone": lambda: _step(r, z, .55, [(420, 90, .3), (980, 130, .2)], (.32, 1500, 8000, 150)),
        "step_grass": lambda: _step(r, z, .35, [], (.4, 900, 6500, 34), 26),
        "step_earth": lambda: _step(r, z, .7, [], (.25, 300, 2600, 60), 14),
        "step_sand": lambda: _step(r, z, .3, [], (.5, 1100, 5200, 24), 34),
        "step_snow": lambda: _step(r, z, .3, [], (.35, 700, 3600, 22), 60),
        "step_water": splash,
        "knock": knock, "door": lambda: np.concatenate([creak() * .5, knock(1) * 1.2]), "creak": creak,
        "thump": lambda: _step(r, z * 2, 1.4, [(64 * k, 14, 1)], (.3, 120, 1400, 40)),
        "crash": lambda: np.pad(glass() * .5, (0, 4000)) + np.pad(knock(5, .07), (0, 99999))[:len(glass()) + 4000],
        "pop": lambda: _ring(_t(.12), [(620 * k, 45, 1), (1300 * k, 70, .3)], bend=.9) + .2 * _click(r, 1500, 9000, 500, .12),
        "boing": lambda: sing(190, 380, .7, .09, (1, .5, .3, .15)) * np.exp(-_t(s or .7) * 3.4),
        "click": lambda: _click(r, 1500, 9000, 420, .06) + _ring(_t(.06), [(2300 * k, 140, .6)]),
        "rustle": lambda: np.resize(_grains(r, s or .7, 46, lambda u: r.uniform(.1, 1) * np.sin(np.pi * u) * _click(r, 1800, 9500, 90, .06)), int((s or .7) * RATE)),
        "whoosh": whoosh, "gust": lambda: whoosh(140, 700, 2.4), "splash": splash,
        "drip": lambda: _bubble(r, 900 * k) + .3 * np.pad(_bubble(r, 1500 * k), (1300, 0))[:len(_bubble(r, 900))],
        "pour": lambda: np.resize(_grains(r, s or 1.6, 70, lambda u: .3 * r.uniform(.2, 1) * _bubble(r, r.uniform(300, 1300) * k * (1 + .5 * u))), int((s or 1.6) * RATE)) + .06 * _air(r, int((s or 1.6) * RATE), 900, 6000),
        "bubbles": lambda: np.resize(_grains(r, s or 1.4, 15, lambda u: r.uniform(.3, 1) * _bubble(r, r.uniform(250, 900) * k)), int((s or 1.4) * RATE)),
        "bell": lambda: bell(523 * k, 3.0), "chime": lambda: sum(np.pad(bell(f, 1.8), (int(i * .11 * RATE), 40000))[:int(2.2 * RATE)] for i, f in enumerate((1047, 1319, 1568))) * .5,
        "magic": magic, "sparks": lambda: np.resize(_grains(r, s or .8, 60, lambda u: r.uniform(.1, 1) * _click(r, 3000, 14000, 420, .02)), int((s or .8) * RATE)),
        "fire": fire, "hiss": lambda: _air(r, len(_t(s or 1)), 2500, 11000) * _swell(_t(s or 1), .05, .5),
        "puff": lambda: _air(r, len(_t(.45)), (900, 160), (3200, 800)) * np.exp(-_t(.45) * 9) * np.minimum(1, _t(.45) / .012),
        "thunder": thunder, "glass": glass,
        "coin": lambda: _ring(_t(.9), [(2637, 5, 1), (4186, 7, .7), (6900, 14, .3)], r) + np.pad(_ring(_t(.8), [(3136, 5, .8), (5100, 9, .4)], r), (3500, 9999))[:len(_t(.9))],
        "clap": lambda: _click(r, 700, 5200, 55, .12) + .5 * np.pad(_click(r, 900, 6000, 90, .1), (420, 900))[:len(_t(.12))],
        "wings": lambda: flaps(180, 1500, 6 * k, max(2, int((s or .9) * 6 * k))), "paper": lambda: make("rustle", size, s or .5, seed + 3) * .8,
        "clock": lambda: np.concatenate([np.pad(_click(r, 1500 + 700 * (i % 2), 7000, 380, .05), (0, int(.45 * RATE))) for i in range(max(2, int((s or 2) * 2)))]),
        "heartbeat": lambda: np.concatenate([np.pad(drum(58, 17, 0)[:9000], (0, 2200)), np.pad(.7 * drum(50, 17, 0)[:9000], (0, 17000))] * max(1, round((s or 1.7) / .85))),
        "whistle": lambda: sing(1250, 1900, .55, .008), "horn": lambda: sing(233, 233, 1.1, .002, (1, .8, .7, .5, .35, .25, .15)),
        "drum": lambda: drum(74, 7), "engine": engine, "beep": lambda: sing(880, 880, .22, 0, (1, .2)),
        "crunch": lambda: np.resize(_grains(r, .3, 130, lambda u: r.uniform(.2, 1) * _click(r, 900, 6500, 200, .03)), int(.3 * RATE)) * np.exp(-_t(.3) * 6),
        "swallow": lambda: _bubble(r, 240 * k) + .7 * np.pad(_bubble(r, 330 * k), (2600, 0))[:len(_bubble(r, 240))], "snore": snore,
    }
    y = np.asarray(recipes[kind](), np.float32)
    edge = min(len(y) // 4, 260)
    y[-edge:] *= np.linspace(1, 0, edge)
    return y / (float(np.abs(y).max()) + 1e-9)


# How loud each sound is next to the others, as its natural peak.
LEVEL = {"step_wood": .34, "step_stone": .3, "step_grass": .2, "step_earth": .26, "step_sand": .18, "step_snow": .24, "step_water": .3, "knock": .6, "door": .5, "creak": .3,
         "thump": .6, "crash": .7, "pop": .45, "boing": .35, "click": .3, "rustle": .25, "whoosh": .35, "gust": .3, "splash": .5, "drip": .3, "pour": .3, "bubbles": .3,
         "bell": .4, "chime": .3, "magic": .3, "sparks": .25, "fire": .4, "hiss": .22, "puff": .3, "thunder": .8, "glass": .5, "coin": .35, "clap": .5, "wings": .4, "paper": .25,
         "clock": .3, "heartbeat": .6, "whistle": .3, "horn": .35, "drum": .6, "engine": .35, "beep": .25, "crunch": .4, "swallow": .3, "snore": .3}


def track(cues: list[dict], seconds: float, seed: int = 0) -> np.ndarray:
    """Every sound of one scene at its moment and place. Stereo."""
    out = np.zeros((int((seconds + 4) * RATE), 2), np.float32)
    for i, c in enumerate(cues):
        if c["kind"] not in LEVEL:
            continue
        rng = np.random.default_rng(seed + i)
        x = make(c["kind"], round(c.get("size", 1), 1), round(c.get("for", 0), 1), i % 5) * LEVEL[c["kind"]] * c.get("level", .6) * rng.uniform(.8, 1.05) * 1.5
        j, pan = int(max(0, c["t"]) * RATE), float(np.clip(c.get("pan", 0), -1, 1))
        x = x[:max(0, len(out) - j)]
        out[j:j + len(x), 0] += x * np.cos((pan + 1) * np.pi / 4) * 1.2
        out[j:j + len(x), 1] += x * np.sin((pan + 1) * np.pi / 4) * 1.2
    return out
