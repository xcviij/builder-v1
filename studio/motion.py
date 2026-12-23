"""Free clips: a slow camera move over a still, with drifting particles."""
from __future__ import annotations

import math
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from .media import FPS, ffmpeg

#         zoom from, to; focus x from, to; focus y from, to (0..1 of the spare room)
MOVES = [(1.02, 1.16, .5, .5, .5, .42), (1.15, 1.15, .05, .95, .5, .5), (1.18, 1.03, .5, .5, .4, .5),
         (1.15, 1.15, .95, .05, .45, .55), (1.13, 1.18, .5, .5, .95, .1), (1.03, 1.17, .4, .65, .5, .4)]

#            count, radius range, color, fall speed, sideways drift, sway, twinkle
PARTICLES = {
    "snow": (120, (2, 6), (255, 255, 255), 75, 14, 22, 0),
    "rain": (150, (1, 2), (205, 220, 240), 1050, -130, 0, 0),
    "dust": (45, (2, 5), (255, 236, 200), -7, 9, 14, .6),
    "embers": (55, (1.5, 4), (255, 150, 50), -70, 16, 20, .7),
    "fireflies": (28, (3, 6), (225, 255, 130), -5, 5, 34, 1),
}


def _sprites(kind: str, radii: np.ndarray, scale: float) -> list[Image.Image]:
    out = []
    for r in radii.tolist():
        if kind == "rain":
            h = int(46 * scale)
            m = Image.new("L", (int(8 * scale) + 2, h), 0)
            ImageDraw.Draw(m).line([(m.width - 2, 0), (1, h)], fill=95, width=max(1, round(r * scale)))
        else:
            r *= scale
            d = int(r * 5) + 2
            m = Image.new("L", (d, d), 0)
            ImageDraw.Draw(m).ellipse([d / 2 - r, d / 2 - r, d / 2 + r, d / 2 + r], fill=215)
            m = m.filter(ImageFilter.GaussianBlur(r * .6))
        out.append(m)
    return out


def render(picture: Path, dest: Path, seconds: float, size: tuple[int, int], move: int, atmosphere: str,
           seed: int, cancelled=lambda: False) -> None:
    w, h = size
    z0, z1, x0, x1, y0, y1 = MOVES[move % len(MOVES)]
    src = Image.open(picture).convert("RGB")
    if src.size != size:
        src = src.resize(size, Image.Resampling.LANCZOS)
    frames = max(2, round(seconds * FPS))
    rng = np.random.default_rng(seed)
    spec = PARTICLES.get(atmosphere)
    if spec:
        count, (r0, r1), color, fall, drift, sway, twinkle = spec
        scale = min(w, h) / 720
        radii = rng.uniform(r0, r1, count)
        depth = radii / r1
        sprites = _sprites(atmosphere, radii, scale)
        px, py, phase = rng.uniform(0, w + 80, count), rng.uniform(0, h + 80, count), rng.uniform(0, 6.28, count)
        fill = Image.new("RGB", (80, 80), color)
        fills = [fill.resize(s.size) for s in sprites]

    proc = subprocess.Popen(
        [ffmpeg(), "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}",
         "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", str(dest)],
        stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        for f in range(frames):
            if cancelled():
                break
            t = f / (frames - 1)
            e = t * .6 + .4 * (t * t * (3 - 2 * t))  # mostly steady, softened at both ends
            z = z0 * (z1 / z0) ** e
            vw, vh = w / z, h / z
            left, top = (w - vw) * (x0 + (x1 - x0) * e), (h - vh) * (y0 + (y1 - y0) * e)
            # Affine sampling keeps sub-pixel positions, which is what stops slow moves from shaking.
            img = src.transform(size, Image.Transform.AFFINE, (1 / z, 0, left, 0, 1 / z, top), Image.Resampling.BICUBIC)
            if spec:
                s = f / FPS
                xs = (px + drift * depth * scale * s + sway * scale * np.sin(s * 1.1 + phase)) % (w + 80) - 40
                ys = (py + fall * depth * scale * s) % (h + 80) - 40
                glow = 1 - twinkle * (.5 + .5 * np.sin(s * 2.2 + phase * 3))
                for i in range(count):
                    mask = sprites[i] if not twinkle else sprites[i].point(lambda v, g=glow[i]: int(v * g))
                    img.paste(fills[i], (int(xs[i]), int(ys[i])), mask)
            proc.stdin.write(img.tobytes())
    except BrokenPipeError:
        pass
    finally:
        try:
            proc.stdin.close()
        except BrokenPipeError:
            pass
        err = proc.stderr.read().decode(errors="replace")
        proc.wait()
    if proc.returncode:
        raise RuntimeError("ffmpeg failed: " + err[-400:])
