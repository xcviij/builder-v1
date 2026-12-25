"""Free clips: a camera moving through a still picture, with drifting particles.

A small depth model works out what is near and far. Near things then move more
than far ones, which is what makes a flat picture feel like a place.
"""
from __future__ import annotations

import subprocess
import threading
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from .engines import EngineError, fetch_model
from .media import FPS, ffmpeg

DEPTH_URL = ("https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/"
             "4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_quantized.onnx")
DEPTH_SHA = "fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d"
_depth = None
_depth_lock = threading.Lock()

#            zoom from, to; sideways from, to; vertical from, to (share of the frame; + is right/down)
MOVES = {
    "push_in": (1.07, 1.24, .004, -.004, 0, 0),
    "pull_out": (1.24, 1.07, -.004, .004, 0, 0),
    "pan_left": (1.18, 1.18, .04, -.04, 0, 0),
    "pan_right": (1.18, 1.18, -.04, .04, 0, 0),
    "rise": (1.18, 1.18, 0, 0, .04, -.04),
    "sink": (1.18, 1.18, 0, 0, -.04, .04),
    "orbit": (1.13, 1.16, -.03, .03, .004, -.004),
    "still": (1.06, 1.09, 0, 0, 0, 0),
}
ORDER = [m for m in MOVES if m != "still"]


def depth_of(img: np.ndarray) -> np.ndarray | None:
    """Nearness (0 far, 1 near) for every pixel, or None if the model can't be had."""
    global _depth
    try:
        with _depth_lock:
            if _depth is None:
                import onnxruntime

                options = onnxruntime.SessionOptions()
                options.intra_op_num_threads = 2
                _depth = onnxruntime.InferenceSession(str(fetch_model(DEPTH_URL, "depth-anything-v2-small-q.onnx", DEPTH_SHA)),
                                                      options, providers=["CPUExecutionProvider"])
    except EngineError:
        return None  # offline: the camera still moves, just without depth
    h, w = img.shape[:2]
    size = (686, 392) if w > h else (392, 686)
    x = cv2.resize(img, size, interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    x = (x - np.float32([.485, .456, .406])) / np.float32([.229, .224, .225])
    d = _depth.run(None, {"pixel_values": x.transpose(2, 0, 1)[None].astype(np.float32)})[0][0]
    d = (d - d.min()) / max(1e-6, float(d.max() - d.min()))
    d = cv2.resize(d.astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)
    # Growing the near parts slightly, then softening, keeps outlines whole when they shift.
    k = max(3, w // 140) | 1
    return cv2.GaussianBlur(cv2.dilate(d, np.ones((k, k), np.uint8)), (0, 0), w / 256)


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


def render(picture: Path, dest: Path, seconds: float, size: tuple[int, int], move: str, atmosphere: str,
           seed: int, cancelled=lambda: False) -> bool:
    """Returns whether depth was used."""
    w, h = size
    z0, z1, x0, x1, y0, y1 = MOVES[move]
    src = Image.open(picture).convert("RGB")
    if src.size != size:
        src = src.resize(size, Image.Resampling.LANCZOS)
    pixels = np.asarray(src)
    near = depth_of(pixels)
    flat = near is None
    d = np.full((h, w), .5, np.float32) if flat else near
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    # Zoom towards the subject: the middle of whatever is nearest, kept away from the edges.
    weight = d ** 3 + 1e-4
    fx = float(np.clip((gx * weight).sum() / weight.sum(), w * .35, w * .65))
    fy = float(np.clip((gy * weight).sum() / weight.sum(), h * .35, h * .6))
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
            grow = 1 + (z0 + (z1 - z0) * e - 1) * (.75 + .5 * d)
            slide = 1 + 1.3 * (d - .4)
            mx = (gx - fx) / grow + fx + (x0 + (x1 - x0) * e) * w * slide
            my = (gy - fy) / grow + fy + (y0 + (y1 - y0) * e) * h * slide
            frame = cv2.remap(pixels, mx, my, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
            if not spec:
                proc.stdin.write(frame.tobytes())
                continue
            img = Image.fromarray(frame)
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
    return not flat
