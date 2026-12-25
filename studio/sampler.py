"""Plays recorded instruments from a SoundFont, note by note. Falls back to simple built-in tones without one."""
from __future__ import annotations

import hashlib
import struct
import subprocess
import threading
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from . import tools
from .media import RATE, ffmpeg

# MuseScore General: recorded orchestra, folk and band instruments, MIT license (S. Christian Collins, Frank Wen, Michael Cowgill).
FONT = ("https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General.sf3",
        "5b85b6c2c61d10b2b91cddd41efcce7b25cd31c8271d511c73afafbef20b6fa3", "MuseScore_General.sf3")

# name -> program, lowest and highest comfortable note, level, kind of built-in tone, and whether notes are held
INSTRUMENTS = {
    "piano": (0, 28, 100, 1.0, "pluck", False), "celesta": (8, 60, 100, 1.0, "bell", False), "glockenspiel": (9, 72, 105, .8, "bell", False),
    "musicbox": (10, 60, 100, 1.0, "bell", False), "vibraphone": (11, 53, 89, 1.0, "bell", False), "marimba": (12, 45, 93, 1.1, "pluck", False),
    "xylophone": (13, 65, 100, .8, "pluck", False), "bells": (14, 60, 79, .9, "bell", False), "accordion": (21, 53, 89, .8, "reed", True),
    "harmonica": (22, 60, 90, .8, "reed", True), "guitar": (24, 40, 83, 1.1, "pluck", False), "steelguitar": (25, 40, 83, 1.0, "pluck", False),
    "bass": (32, 28, 60, 1.2, "pluck", False), "violin": (40, 55, 98, .8, "string", True), "viola": (41, 48, 86, .9, "string", True),
    "cello": (42, 36, 74, 1.0, "string", True), "contrabass": (43, 28, 55, 1.1, "string", True), "tremolo": (44, 40, 96, .8, "string", True),
    "pizzicato": (45, 36, 96, 1.1, "pluck", False), "harp": (46, 24, 100, 1.1, "pluck", False), "timpani": (47, 36, 57, 1.0, "drum", False),
    "strings": (48, 36, 96, .8, "string", True), "softstrings": (49, 36, 96, .85, "string", True), "choir": (52, 48, 84, .8, "voice", True),
    "trumpet": (56, 55, 84, .7, "reed", True), "trombone": (57, 40, 70, .7, "reed", True), "tuba": (58, 28, 55, .8, "reed", True),
    "horn": (60, 41, 77, .8, "reed", True), "brass": (61, 40, 84, .7, "reed", True), "saxophone": (65, 49, 80, .8, "reed", True),
    "oboe": (68, 58, 90, .7, "reed", True), "englishhorn": (69, 52, 81, .8, "reed", True), "bassoon": (70, 34, 72, .8, "reed", True),
    "clarinet": (71, 50, 91, .8, "wind", True), "piccolo": (72, 74, 105, .6, "wind", True), "flute": (73, 60, 96, .85, "wind", True),
    "recorder": (74, 60, 98, .8, "wind", True), "panflute": (75, 60, 94, .85, "wind", True), "whistle": (78, 72, 100, .6, "wind", True),
    "ocarina": (79, 60, 90, .8, "wind", True), "pad": (89, 36, 90, .7, "voice", True), "kalimba": (108, 55, 96, 1.1, "pluck", False),
    "fiddle": (110, 55, 95, .8, "string", True), "banjo": (105, 48, 86, .9, "pluck", False),
}
DRUMS = {"kick": 36, "snare": 38, "stick": 37, "clap": 39, "hat": 42, "openhat": 46, "tom": 45, "lowtom": 41, "hightom": 50, "crash": 49, "ride": 51, "swell": 49,
         "tambourine": 54, "shaker": 70, "triangle": 81, "bongo": 60, "conga": 63, "woodblock": 76, "cowbell": 56, "bigdrum": 35, "castanets": 85, "sleighbells": 83}


@dataclass
class Zone:
    keys: tuple[int, int]
    loud: tuple[int, int]
    sample: int
    gens: dict


def _f(x: float) -> float:
    return 2 ** (x / 1200)


class Font:
    """Just enough of the SoundFont 2 format: samples, loops, envelopes, tuning, pan and brightness."""

    def __init__(self, path: Path) -> None:
        self.raw = np.memmap(path, np.uint8, "r")
        self.chunks: dict[str, tuple[int, int]] = {}
        self._walk(12, len(self.raw))
        table = {n: self._table(n, size) for n, size in (("phdr", 38), ("pbag", 4), ("pgen", 4), ("inst", 22), ("ibag", 4), ("igen", 4), ("shdr", 46))}
        self.samples = [struct.unpack("<IIIIIBbHH", x[20:46]) for x in table["shdr"]]
        gens = {n: [struct.unpack("<Hh", x) for x in table[n]] for n in ("pgen", "igen")}
        bags = {n: [struct.unpack("<HH", x)[0] for x in table[n]] for n in ("pbag", "ibag")}
        first = [struct.unpack("<H", x[20:22])[0] for x in table["inst"]]

        def zones(bag: str, gen: str, a: int, b: int, last: int):
            base = {}
            for i in range(a, b):
                g = dict(gens[gen][bags[bag][i]:bags[bag][i + 1]])
                if last not in g:
                    if i == a:
                        base = g  # applies to every zone after it
                    continue
                yield {**base, **g}
        self.presets: dict[tuple[int, int], list[Zone]] = {}
        heads = [struct.unpack("<HHH", x[20:26]) for x in table["phdr"]]
        for (program, bank, start), (_, _, end) in zip(heads, heads[1:]):
            out = []
            for pz in zones("pbag", "pgen", start, end, 41):
                pk, pv = self._span(pz, 43), self._span(pz, 44)
                for iz in zones("ibag", "igen", first[pz[41]], first[pz[41] + 1], 53):
                    ik, iv = self._span(iz, 43), self._span(iz, 44)
                    keys, loud = (max(pk[0], ik[0]), min(pk[1], ik[1])), (max(pv[0], iv[0]), min(pv[1], iv[1]))
                    if keys[0] > keys[1] or loud[0] > loud[1]:
                        continue
                    g = dict(iz)
                    for k in (8, 17, 33, 34, 35, 36, 37, 38, 48, 51, 52):  # a preset adds to what its instrument says
                        if k in pz:
                            g[k] = g.get(k, {8: 13500, 33: -12000, 34: -12000, 35: -12000, 36: -12000, 38: -12000}.get(k, 0)) + pz[k]
                    out.append(Zone(keys, loud, iz[53], g))
            self.presets[(bank, program)] = out
        self.cache: dict[int, np.ndarray] = {}
        self.lock = threading.Lock()

    def _walk(self, at: int, end: int) -> None:
        while at + 8 <= end:
            name, size = bytes(self.raw[at:at + 4]).decode("latin1"), struct.unpack("<I", bytes(self.raw[at + 4:at + 8]))[0]
            if name == "LIST":
                self._walk(at + 12, at + 8 + size)
            else:
                self.chunks[name] = (at + 8, size)
            at += 8 + size + (size & 1)

    def _table(self, name: str, size: int) -> list[bytes]:
        at, n = self.chunks[name]
        data = bytes(self.raw[at:at + n])
        return [data[i:i + size] for i in range(0, n - size + 1, size)]

    @staticmethod
    def _span(g: dict, k: int) -> tuple[int, int]:
        v = g.get(k)
        return (0, 127) if v is None else (v & 255, (v >> 8) & 255)

    def wave(self, i: int) -> np.ndarray:
        with self.lock:
            if i not in self.cache:
                start, end, *_, kind = self.samples[i]
                at = self.chunks["smpl"][0]
                if kind & 16:  # packed as Ogg Vorbis
                    out = subprocess.run([ffmpeg(), "-loglevel", "error", "-f", "ogg", "-i", "-", "-f", "f32le", "-ac", "1", "-"],
                                         input=bytes(self.raw[at + start:at + end]), capture_output=True).stdout
                    self.cache[i] = np.frombuffer(out, np.float32)
                else:
                    self.cache[i] = np.frombuffer(bytes(self.raw[at + start * 2:at + end * 2]), "<i2").astype(np.float32) / 32768
            return self.cache[i]

    def note(self, program: int, key: int, loud: float, held: float, bank: int = 0) -> np.ndarray:
        """One note in stereo. loud runs from 0 to 1, held is in seconds."""
        vel, out = int(np.clip(loud * 127, 1, 127)), np.zeros((1, 2), np.float32)
        for z in self.presets.get((bank, program)) or self.presets.get((bank, 0), []):
            if not (z.keys[0] <= key <= z.keys[1] and z.loud[0] <= vel <= z.loud[1]):
                continue
            g, (start, _, a, b, rate, root, fix, _, kind) = z.gens, self.samples[z.sample]
            x = self.wave(z.sample)
            if len(x) < 8:
                continue
            if not kind & 16:
                a, b = a - start, b - start
            a, b = a + g.get(2, 0) + 32768 * g.get(45, 0), b + g.get(3, 0) + 32768 * g.get(50, 0)
            root = g[58] if g.get(58, -1) >= 0 else root
            step = _f((key - root) * g.get(56, 100) + g.get(51, 0) * 100 + g.get(52, 0) + fix) * rate / RATE

            def secs(k: int, low: float) -> float:
                return max(low, _f(g.get(k, -12000)))
            attack, hold, decay, release = secs(34, .003), secs(35, 0), secs(36, .01), min(4, secs(38, .04))
            sustain = 10 ** (-max(0, g.get(37, 0)) / 200)
            n = int((held + release * 1.2 + .02) * RATE)
            at = np.arange(n) * step
            loops = g.get(54, 0) in (1, 3) and b - a > 8 and b <= len(x)
            if loops:
                over = at >= b
                at[over] = a + (at[over] - a) % (b - a)
            else:
                at = at[:int(np.searchsorted(at, len(x) - 2))]
                n = len(at)
            i = at.astype(np.int64)
            u = (at - i).astype(np.float32)
            y0, y1 = x[np.maximum(i - 1, 0)], x[i]
            y2, y3 = x[np.minimum(i + 1, len(x) - 1)], x[np.minimum(i + 2, len(x) - 1)]
            y = y1 + .5 * u * (y2 - y0 + u * (2 * y0 - 5 * y1 + 4 * y2 - y3 + u * (3 * (y1 - y2) + y3 - y0)))
            t = np.arange(n) / RATE
            env = np.minimum(1, t / attack)
            fall = np.clip((t - attack - hold) / decay, 0, 1)
            env = env * 10 ** (fall * np.log10(max(1e-4, sustain)))
            env = env * np.where(t > held, np.exp(-(t - held) / release * 6.9), 1)
            gain = 10 ** (-.4 * g.get(48, 0) / 200) * (vel / 127) ** 1.6
            y = y * (env * gain).astype(np.float32)
            bright = 8.176 * _f(min(13500, g.get(8, 13500)) - 2400 * (1 - vel / 127) * .55)
            if bright < 14000:
                size = 1 << int(np.ceil(np.log2(n + 1)))
                f = np.fft.rfftfreq(size, 1 / RATE)
                y = np.fft.irfft(np.fft.rfft(y, size) / np.sqrt(1 + (f / bright) ** 4), size)[:n].astype(np.float32)
            pan = np.clip(g.get(17, 0) / 1000 + .5, 0, 1)
            if len(out) < n:
                out = np.concatenate([out, np.zeros((n - len(out), 2), np.float32)])
            out[:n, 0] += y * np.sqrt(1 - pan)
            out[:n, 1] += y * np.sqrt(pan)
        return out


def _tone(kind: str, key: int, loud: float, held: float, seed: int) -> np.ndarray:
    """A simple built-in tone, for when the recorded instruments are not there."""
    f = 440 * 2 ** ((key - 69) / 12)
    ring = {"pluck": 1.6, "bell": 2.4, "drum": .5}.get(kind)
    n = int((ring or held + .25) * RATE)
    t = np.arange(n) / RATE
    rng = np.random.default_rng(seed)
    if kind == "drum":
        body = np.sin(2 * np.pi * (f * t + 5 * (1 - np.exp(-t * 26)))) * np.exp(-t * 9)
        return np.repeat((loud * (body + .2 * rng.normal(0, 1, n) * np.exp(-t * 40)))[:, None], 2, 1).astype(np.float32)
    parts = {"pluck": (1, .5, .28, .14, .08), "bell": (1, 0, .35, 0, .2, .1), "string": (1, .6, .45, .3, .2, .14, .1), "wind": (1, .22, .1, .04),
             "reed": (1, .55, .6, .35, .3, .18), "voice": (1, .5, .16, .08)}[kind]
    wobble = 1 + (.004 * np.sin(2 * np.pi * 5.2 * t) * np.minimum(1, t / .5) if not ring else 0)
    phase = 2 * np.pi * f * np.cumsum(np.ones(n) * wobble) / RATE
    y = sum(a * np.sin(phase * (k + 1)) * (np.exp(-t * (2.2 + 1.4 * k)) if ring else 1) for k, a in enumerate(parts) if f * (k + 1) < 16000)
    if not ring:
        y = y * np.minimum(1, t / .07) * np.clip((held + .25 - t) / .25, 0, 1)
    return np.repeat((y * loud * .3 * np.minimum(1, t / .004))[:, None], 2, 1).astype(np.float32)


_font: list[Font] = []
_load = threading.Lock()


def font(report=lambda done: None, download: bool = True) -> Font | None:
    """The recorded instruments, downloaded once (40 MB)."""
    with _load:
        if not _font:
            path = tools.folder() / FONT[2]
            if not path.exists():
                if not download:
                    return None
                try:
                    tools.fetch(FONT[0], FONT[1], path, "The instruments", report)
                except tools.DownloadError:
                    return None
            _font.append(Font(path))
        return _font[0]


def play(name: str, key: int, loud: float, held: float, book: Font | None, seed: int = 0) -> np.ndarray:
    """One note of a named instrument, in stereo."""
    if name == "drums":
        return book.note(0, key, loud, .4, bank=128) if book else _tone("drum", key, loud, .4, seed)
    program, _, _, level, kind, _ = INSTRUMENTS[name]
    y = book.note(program, key, loud, held) if book else _tone(kind, key, loud, held, seed)
    return y * level


def hall(x: np.ndarray, seconds: float = 2.2, wet: float = .3, seed: int = 7) -> np.ndarray:
    """A room around the players."""
    rng, n = np.random.default_rng(seed), int(seconds * 1.3 * RATE)
    t = np.arange(n) / RATE
    size = 1 << int(np.ceil(np.log2(len(x) + n)))
    f = np.fft.rfftfreq(size, 1 / RATE)
    soft = 1 / np.sqrt(1 + (f / 5200) ** 2) / np.sqrt(1 + (160 / np.maximum(f, 1)) ** 4)  # rooms swallow the highest and the lowest sounds
    out = np.zeros((len(x) + n, 2), np.float32)
    out[:len(x)] = x
    for c in range(2):
        ir = rng.normal(0, 1, n) * np.exp(-t * 6.9 / seconds) * np.minimum(1, t / .012)
        for d, a in ((.011 + c * .004, .7), (.019 - c * .003, .55), (.031 + c * .005, .4)):
            ir[int(d * RATE)] += a * 12
        ir /= np.sqrt((ir ** 2).sum())
        out[:, c] += wet * np.fft.irfft(np.fft.rfft(x[:, c], size) * np.fft.rfft(ir, size) * soft, size)[:len(out)]
    return out


def fingerprint() -> str:
    return hashlib.sha256(Path(__file__).read_bytes()).hexdigest()[:8] + ("r" if (tools.folder() / FONT[2]).exists() else "b")
