"""Animation from drawings made of code.

A character is a set of SVG parts with joints; a place is a few SVG layers. Claude
supplies them, and a list of where everything moves, as plain data. This module
draws them. Nothing in a drawing can run, load a file or reach the network.
"""
from __future__ import annotations

import math
import re
from pathlib import Path
from xml.etree import ElementTree

import cv2
import numpy as np

SVG = "http://www.w3.org/2000/svg"
ALLOWED = set("""svg g defs path rect circle ellipse line polyline polygon clipPath mask linearGradient radialGradient stop
filter feGaussianBlur feOffset feMerge feMergeNode feFlood feComposite feBlend feColorMatrix feTurbulence feDisplacementMap
feMorphology""".split())
RIG = (600, 800)       # a character's own canvas, feet near (300, 780)
RIG_BOX = (-200, -200, 1000, 1200)
PROP = (400, 400)
LOOPS = ["none", "sway", "bob", "drift", "flicker", "spin"]


def world(aspect: str) -> tuple[int, int]:
    return (1600, 900) if aspect == "landscape" else (900, 1600)


# ---------------------------------------------------------------- drawings

def clean(markup: str) -> str:
    """Keep only shapes, gradients and filters that refer to nothing outside the drawing."""
    if "<!" in markup or "<?" in markup:
        raise ValueError("a drawing with declarations")
    if len(markup) > 60000:
        raise ValueError("a drawing that is too large")
    try:
        root = ElementTree.fromstring(f"<svg xmlns='{SVG}' xmlns:xlink='http://www.w3.org/1999/xlink'>{markup}</svg>")
    except ElementTree.ParseError as e:
        raise ValueError(f"a drawing that is not valid SVG: {e}") from e

    def walk(node):
        for child in list(node):
            if not isinstance(child.tag, str) or child.tag.removeprefix(f"{{{SVG}}}") not in ALLOWED:
                node.remove(child)
                continue
            walk(child)
        for name, value in list(node.attrib.items()):
            plain = name.rsplit("}", 1)[-1].lower()
            links = re.findall(r"url\(([^)]*)", value, re.IGNORECASE)
            outside = any(not x.strip(" '\"").startswith("#") for x in links) or "@import" in value or "\\" in value
            if plain.startswith("on") or outside or (plain == "href" and not value.startswith("#")):
                del node.attrib[name]
    walk(root)
    ElementTree.register_namespace("", SVG)
    return "".join(ElementTree.tostring(c, encoding="unicode") for c in root)


class Sprite:
    """A drawing turned into pixels once, then moved around cheaply. Colors are premultiplied RGBA."""

    def __init__(self, markup: str, box: tuple[float, float, float, float], scale: float) -> None:
        import resvg_py

        x, y, w, h = box
        pw, ph = max(1, round(w * scale)), max(1, round(h * scale))
        png = resvg_py.svg_to_bytes(width=pw, height=ph, skip_system_fonts=True, svg_string=(
            f"<svg xmlns='{SVG}' xmlns:xlink='http://www.w3.org/1999/xlink' viewBox='{x} {y} {w} {h}' "
            f"width='{w}' height='{h}' preserveAspectRatio='none'>{clean(markup)}</svg>"))
        img = cv2.cvtColor(cv2.imdecode(np.frombuffer(bytes(png), np.uint8), cv2.IMREAD_UNCHANGED), cv2.COLOR_BGRA2RGBA)
        ys, xs = np.nonzero(img[:, :, 3].max(1))[0], np.nonzero(img[:, :, 3].max(0))[0]
        self.empty = not len(ys)
        if self.empty:
            return
        x0, x1, y0, y1 = max(0, xs[0] - 2), min(pw, xs[-1] + 3), max(0, ys[0] - 2), min(ph, ys[-1] + 3)
        img = img[y0:y1, x0:x1].astype(np.uint16)
        img[:, :, :3] = (img[:, :, :3] * img[:, :, 3:] + 127) // 255
        self.img = img.astype(np.uint8)
        self.solid = bool(self.img[:, :, 3].min() == 255)
        sx, sy = pw / w, ph / h
        self.local = np.array([[1 / sx, 0, x + x0 / sx], [0, 1 / sy, y + y0 / sy], [0, 0, 1]])  # pixel -> drawing

    def draw(self, frame: np.ndarray, matrix: np.ndarray, opacity: float = 1.0) -> None:
        """matrix takes drawing coordinates to frame pixels."""
        if self.empty or opacity <= .004:
            return
        m = matrix @ self.local
        h, w = self.img.shape[:2]
        corners = m[:2] @ np.array([[0, w, 0, w], [0, 0, h, h], [1, 1, 1, 1]])
        x0, y0 = np.maximum(np.floor(corners.min(1)).astype(int) - 1, 0)
        x1, y1 = np.minimum(np.ceil(corners.max(1)).astype(int) + 1, [frame.shape[1], frame.shape[0]])
        if x1 <= x0 or y1 <= y0:
            return
        m = m[:2].copy()
        m[:, 2] -= (x0, y0)
        piece = cv2.warpAffine(self.img, m, (int(x1 - x0), int(y1 - y0)), flags=cv2.INTER_LINEAR)
        if opacity < 1:
            piece = cv2.convertScaleAbs(piece, alpha=opacity)
        under = frame[y0:y1, x0:x1]
        gap = cv2.cvtColor(255 - piece[:, :, 3], cv2.COLOR_GRAY2RGB)
        frame[y0:y1, x0:x1] = cv2.add(piece[:, :, :3], cv2.multiply(under, gap, scale=1 / 255))


def shift(x, y):
    return np.array([[1, 0, x], [0, 1, y], [0, 0, 1.]])


def turn(deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1.]])


def size(sx, sy=None):
    return np.diag([sx, sx if sy is None else sy, 1.])


def about(pivot, m):
    return shift(*pivot) @ m @ shift(-pivot[0], -pivot[1])


def at(keys: list, t: float, steps: tuple = ()) -> list[float]:
    """Values at time t from [[time, value, ...], ...], easing between keys. Columns in `steps` jump instead."""
    if t <= keys[0][0]:
        return keys[0][1:]
    for a, b in zip(keys, keys[1:]):
        if t < b[0]:
            e = (t - a[0]) / max(1e-6, b[0] - a[0])
            e = e * e * (3 - 2 * e)
            return [x if i in steps else x + (y - x) * e for i, (x, y) in enumerate(zip(a[1:], b[1:]))]
    return keys[-1][1:]


def loop(kind: str, period: float, s: float, phase: float = 0.0) -> tuple[float, float, float, float]:
    """An endless movement: rotation, x, y and opacity at s seconds."""
    a = 2 * math.pi * s / max(.2, period) + phase
    if kind == "sway":
        return 5 * math.sin(a), 0, 0, 1
    if kind == "bob":
        return 1.2 * math.sin(a * .7), 0, 10 * math.sin(a), 1
    if kind == "drift":
        return 0, 45 * math.sin(a), 0, 1
    if kind == "spin":
        return math.degrees(a) % 360, 0, 0, 1
    if kind == "flicker":
        return 0, 0, 0, .8 + .12 * math.sin(a * 5) + .08 * math.sin(a * 13.7 + 1)
    return 0, 0, 0, 1


# ---------------------------------------------------------------- characters

class Puppet:
    """A character, ready to be posed. The same parts are used in every scene of the film."""

    def __init__(self, rig: dict, scale: float) -> None:
        self.parts = rig["parts"]
        self.ids = [p["id"] for p in self.parts]
        self.sprites = [Sprite(p["svg"], RIG_BOX, scale) for p in self.parts]
        self.legs = [i for i in self.ids if i.startswith("leg")]
        self.arms = [i for i in self.ids if i.startswith("arm")]

    def pose(self, s: float, turns: dict, walk: float, stride: float, seed: float) -> dict[str, np.ndarray]:
        """Where every part is, in the character's own canvas. walk is 0..1, stride the walk cycle's angle."""
        beat = [0, math.pi, math.pi, 0]  # which legs move together
        own, out = {}, {}
        for n, p in enumerate(self.parts):
            i, m = p["id"], np.eye(3)
            angle, dx, dy = turns.get(i, (0, 0, 0))
            if i in self.legs:
                angle += walk * 24 * math.sin(stride + beat[self.legs.index(i) % 4])
            elif i in self.arms:
                angle += walk * 17 * math.sin(stride + beat[(self.arms.index(i) + 1) % 2])
            elif i.startswith("shin"):
                same = next((k for k, x in enumerate(self.legs) if x[3:] == i[4:]), 0)
                angle += walk * 32 * max(0.0, -math.cos(stride + beat[same % 4]))
            elif re.match(r"tail|hair|cape|scarf|ear|antenna|wing", i):  # loose things never hang quite still
                angle += (2.2 + 4 * walk) * math.sin(s * 2.1 + n + seed)
            elif i == "head":
                angle += 1.2 * math.sin(s * .9 + seed)
            elif i == "body":
                dy -= walk * 9 * abs(math.sin(stride))
                m = size(1, 1 + .008 * math.sin(s * 2 + seed))
            own[i] = shift(dx, dy) @ about(p["pivot"], turn(angle) @ m)
        for p in self.parts:
            m, up, seen = own[p["id"]], p["parent"], set()
            while up in own and up not in seen:
                seen.add(up)
                m, up = own[up] @ m, self.parts[self.ids.index(up)]["parent"]
            out[p["id"]] = m
        return out

    def draw(self, frame, matrix, pose, mouth="neutral", talk=0.0, blink=False, opacity=1.0) -> None:
        has = set(self.ids)
        want = "mouth_open" if talk > .14 and "mouth_open" in has else f"mouth_{mouth}" if f"mouth_{mouth}" in has else "mouth"
        for p, sprite in zip(self.parts, self.sprites):
            i, m = p["id"], pose[p["id"]]
            if i.startswith("mouth") and i != want:
                continue
            if i == "eyes_closed" and not blink or i == "eyes" and blink and "eyes_closed" in has:
                continue
            if i == "mouth_open" and talk:
                m = m @ about(p["pivot"], size(1, .35 + .65 * talk))
            sprite.draw(frame, matrix @ m, opacity)


def on_ground(x: float, y: float, height: float, facing: float = 1, angle: float = 0) -> np.ndarray:
    k = height / 780
    return shift(x, y) @ turn(angle) @ size(-k if facing < 0 else k, k) @ shift(-300, -780)


def model_sheet(rig: dict) -> np.ndarray:
    """Four poses side by side, so faults in the joints can be seen."""
    puppet = Puppet(rig, .8)
    frame = np.full((720, 2000, 3), 238, np.uint8)
    limbs = {i: (-70 if n % 2 else 55, 0, 0) for n, i in enumerate(puppet.arms)}
    for n, (turns, walk, mouth, talk, blink) in enumerate((({}, 0, "neutral", 0, False), (limbs, 0, "smile", 0, False),
                                                           ({}, 1, "sad", 0, True), ({"head": (12, 0, 0)}, 0, "neutral", .9, False))):
        puppet.draw(frame, on_ground(260 + n * 495, 690, 640), puppet.pose(0, turns, walk, 1.2, 0), mouth, talk, blink)
    return frame


def portrait(rig: dict, px: int = 768) -> np.ndarray:
    puppet = Puppet(rig, px / 800)
    frame = np.full((px, px, 3), 240, np.uint8)
    puppet.draw(frame, on_ground(px / 2, px * .95, px * .88), puppet.pose(0, {}, 0, 0, 0))
    return frame


# ---------------------------------------------------------------- scenes

class Stage:
    """One scene: a place, its characters and things, and how they all move.

    talk gives each character's mouth opening for every frame, taken from the recorded voices.
    """

    def __init__(self, stage: dict, layers: list[dict], rigs: dict[str, dict], out: tuple[int, int], seconds: float,
                 move: tuple, fps: int, talk: dict[str, np.ndarray] | None = None, seed: int = 0) -> None:
        self.w, self.h = out
        self.world = world("landscape" if out[0] > out[1] else "portrait")
        self.k = out[0] / self.world[0]
        self.stage, self.seconds, self.move, self.fps, self.talk, self.seed = stage, seconds, move, fps, talk or {}, seed
        zoom = max(move[:2]) * 1.05
        ww, wh = self.world
        bleed = (-.1 * ww, -.1 * wh, 1.2 * ww, 1.2 * wh)
        self.layers = sorted(((max(0.0, min(1.0, float(x["depth"]))), x, Sprite(x["svg"], bleed, self.k * zoom)) for x in layers),
                             key=lambda x: x[0])
        self.actors = [a for a in stage["actors"] if a["name"] in rigs]
        self.puppets = {a["name"]: Puppet(rigs[a["name"]], min(3.0, self.k * zoom * max(k[3] for k in a["keys"]) / 780))
                        for a in self.actors}
        self.props = []
        for x in stage["props"]:
            grow = max(k[3] for k in x["keys"])
            owner = next((a for a in self.actors if a["name"] == x["on"]), None)
            if owner:
                grow *= max(k[3] for k in owner["keys"]) / 780
            self.props.append((x, Sprite(x["svg"], (-100, -100, 600, 600), max(.05, min(4.0, self.k * zoom * grow)))))
        # A walk is worked out from the distance covered, so feet keep up with the ground.
        n = self.frames = max(2, round(seconds * fps))
        self.walk = {}
        for a in self.actors:
            if a.get("glide"):
                continue
            xs = np.array([at(a["keys"], i / (n - 1), (3,))[0] for i in range(n)])
            tall = max(1.0, a["keys"][0][3])
            step = np.abs(np.diff(xs, prepend=xs[0])) / tall
            self.walk[a["name"]] = (np.minimum(1, step * fps / .25), np.cumsum(step) * 2 * math.pi / .75)
        xs = [k[1] / ww for a in self.actors for k in a["keys"]] or [.5]
        ys = [(k[2] - k[3] * .6) / wh for a in self.actors for k in a["keys"]] or [.5]
        self.fx = float(np.clip(np.mean(xs), .35, .65)) * ww
        self.fy = float(np.clip(np.mean(ys), .35, .6)) * wh

    def camera(self, depth: float, t: float) -> np.ndarray:
        z0, z1, x0, x1, y0, y1 = self.move
        e = t * .6 + .4 * (t * t * (3 - 2 * t))
        grow = 1 + (z0 + (z1 - z0) * e - 1) * (.75 + .5 * depth)
        slide = 1 + 1.3 * (depth - .4)
        ww, wh = self.world
        return (size(self.k) @ shift(self.fx, self.fy) @ size(grow)
                @ shift(-self.fx - (x0 + (x1 - x0) * e) * ww * slide, -self.fy - (y0 + (y1 - y0) * e) * wh * slide))

    def _prop(self, frame, x, sprite, s, t, base) -> None:
        px, py, grow, angle, opacity = at(x["keys"], t)
        r, dx, dy, o = loop(x["loop"], x["period"], s)
        sprite.draw(frame, base @ shift(px + dx, py + dy) @ turn(angle + r) @ size(grow) @ shift(-200, -200), opacity * o)

    def frame(self, i: int) -> np.ndarray:
        t, s = i / (self.frames - 1), i / self.fps
        out = np.full((self.h, self.w, 3), 20, np.uint8)
        for depth, x, sprite in self.layers:
            if depth <= .5:
                self._layer(out, depth, x, sprite, s, t)
        cam = self.camera(.5, t)
        for x, sprite in self.props:
            if not x["front"] and not x["on"]:
                self._prop(out, x, sprite, s, t, cam)
        for n, a in enumerate(self.actors):
            name, puppet = a["name"], self.puppets[a["name"]]
            px, py, tall, facing, angle = at(a["keys"], t, (3,))
            turns = {m["part"]: at(m["keys"], t) for m in a["moves"]}
            walk, stride = (v[min(i, len(v) - 1)] for v in self.walk.get(name, ([0.0], [0.0])))
            pose = puppet.pose(s, turns, float(walk), float(stride), n * 1.7)
            base = cam @ on_ground(px, py, tall, facing, angle)
            mouth = next((m["shape"] for m in reversed(a["mouth"]) if t >= m["t"]), "neutral")
            level = self.talk.get(name)
            held = [(x, sp) for x, sp in self.props if x["on"] == name]
            blink = (s + n * 1.3) % 3.4 < .13
            for x, sprite in held:
                if not x["front"]:
                    self._held(out, x, sprite, s, t, base, puppet, pose)
            puppet.draw(out, base, pose, mouth, float(level[i]) if level is not None and i < len(level) else 0.0, blink)
            for x, sprite in held:
                if x["front"]:
                    self._held(out, x, sprite, s, t, base, puppet, pose)
        for x, sprite in self.props:
            if x["front"] and not x["on"]:
                self._prop(out, x, sprite, s, t, cam)
        for depth, x, sprite in self.layers:
            if depth > .5:
                self._layer(out, depth, x, sprite, s, t)
        return out

    def _layer(self, frame, depth, x, sprite, s, t) -> None:
        r, dx, dy, o = loop(x["loop"], x["period"], s, depth * 5)
        ww, wh = self.world
        sprite.draw(frame, self.camera(depth, t) @ about((ww / 2, wh), turn(r * .12)) @ shift(dx, dy * .6), o)

    def _held(self, frame, x, sprite, s, t, base, puppet, pose) -> None:
        part = next((p for p in puppet.parts if p["id"] == x["part"]), None)
        if part:
            hand = pose[part["id"]] @ shift(*part["tip"])
            if x["upright"]:  # a lantern hangs down however the arm is held
                hand = shift(hand[0, 2], hand[1, 2])
            self._prop(frame, x, sprite, s, t, base @ hand)


# ---------------------------------------------------------------- pictures that already exist

class LivingPicture:
    """Moves parts of a finished picture (water, cloth, light) and adds drawn things on top."""

    def __init__(self, picture: np.ndarray, spec: dict) -> None:
        self.src = picture
        h, w = picture.shape[:2]
        ww, wh = world("landscape" if w > h else "portrait")
        self.k = w / ww
        self.gx, self.gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
        self.areas = []
        for r in spec["areas"]:
            mask = np.zeros((h, w), np.uint8)
            cv2.fillPoly(mask, [np.round(np.array(r["points"], float)[:, :2] * self.k).astype(np.int32)], 255)
            light = r["kind"] == "flicker"
            soft = cv2.GaussianBlur(mask.astype(np.float32) / 255, (0, 0), w / (25 if light else 90))
            if light:  # only what already glows, so the outline of the area never shows
                soft = soft * (picture.max(2).astype(np.float32) / 255) ** 2.5
            self.areas.append((r, soft))
        self.props = [(x, Sprite(x["svg"], (-100, -100, 600, 600), max(.05, min(4.0, self.k * max(k[3] for k in x["keys"])))))
                      for x in spec["props"]]

    def frame(self, s: float, t: float) -> np.ndarray:
        dx, dy, light = np.zeros_like(self.gx), np.zeros_like(self.gx), None
        unit = self.k * 1600 / 1000
        for n, (r, soft) in enumerate(self.areas):
            amount, a = min(1.0, max(0.0, r["amount"])), 2 * math.pi * s / max(.3, r["period"]) + n
            ax, ay = r["anchor"][0] * self.k, r["anchor"][1] * self.k
            if r["kind"] == "water":
                dx += soft * amount * 5 * unit * np.sin(self.gy / (9 * unit) - a) * np.sin(self.gx / (70 * unit) + a * .3)
                dy += soft * amount * 2.5 * unit * np.sin(self.gx / (38 * unit) + a * .8)
            elif r["kind"] == "sway":
                angle = math.radians(4.5) * amount * math.sin(a)
                dx += soft * angle * (self.gy - ay)
                dy -= soft * angle * (self.gx - ax) * .6
            elif r["kind"] == "breathe":
                dy += soft * (self.gy - ay) * .018 * amount * math.sin(a)
            elif r["kind"] == "drift":
                dx += soft * amount * 14 * unit * math.sin(a)
            elif r["kind"] == "flicker":
                glow = 1 + soft * amount * (.22 * math.sin(a * 3) + .13 * math.sin(a * 7.3 + 1))
                light = glow if light is None else light * glow
        out = self.src
        if self.areas:
            out = cv2.remap(out, self.gx + dx, self.gy + dy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
        if light is not None:
            out = np.clip(out * light[:, :, None], 0, 255).astype(np.uint8)
        out = out.copy()
        for x, sprite in self.props:
            px, py, grow, angle, opacity = at(x["keys"], t)
            r, lx, ly, o = loop(x["loop"], x["period"], s)
            sprite.draw(out, size(self.k) @ shift(px + lx, py + ly) @ turn(angle + r) @ size(grow) @ shift(-200, -200), opacity * o)
        return out


def talking(path: Path, lines: list, fps: int, lead: float, seconds: float) -> dict[str, np.ndarray]:
    """How open each speaker's mouth is, frame by frame. lines is [(name, start, length), ...] within the recording."""
    from . import media

    x, out, hop = media.read_wav(path), {}, media.RATE // fps
    for name, start, length in lines:
        level = out.setdefault(name, np.zeros(max(2, round(seconds * fps)), np.float32))
        a = x[int(start * media.RATE):int((start + length) * media.RATE)]
        rms = np.array([np.sqrt((a[i:i + hop] ** 2).mean()) for i in range(0, max(1, len(a) - hop), hop)] or [0.0])
        rms = np.convolve(rms / max(1e-6, np.percentile(rms, 95)), [.25, .5, .25], "same")
        i = round((lead + start) * fps)
        part = np.clip(rms, 0, 1)[:max(0, len(level) - i)]
        level[i:i + len(part)] = part
    return out


def speech(path: Path, lines: list, fps: int, lead: float, seconds: float) -> dict[str, np.ndarray]:
    """The shape of each speaker's mouth, frame by frame: open, wide (ee), narrow (oo), closed (m, b, p) and teeth (s, f).

    Read from the sound itself, so it fits every voice and language. Vowels differ in where their energy lies: open ones have a
    high first resonance, ee a high second one, oo a low one. Hissing sounds sit far above, and closed lips are a short silence.
    """
    from . import media

    x, out, hop, size = media.read_wav(path), {}, media.RATE / fps, 2048
    f, window = np.fft.rfftfreq(size, 1 / media.RATE), np.hanning(size)

    def band(power, a, b):
        return power[:, (f >= a) & (f < b)].sum(1) + 1e-9
    for name, start, length in lines:
        rows = out.setdefault(name, np.zeros((max(2, round(seconds * fps)), 5), np.float32))
        n = max(1, int(length * fps))
        at = ((start + np.arange(n) / fps) * media.RATE).astype(int)
        pad = np.pad(x, (size, size * 2))
        power = np.abs(np.fft.rfft(np.stack([pad[a + size - size // 2 + int(hop / 2):][:size] for a in at]) * window)) ** 2
        total = np.sqrt(band(power, 100, 9000))
        loud = np.clip(total / max(1e-6, np.percentile(total, 92)), 0, 1.15) ** .8
        hiss = np.clip((band(power, 4200, 11000) / band(power, 200, 4000) - .5) / 1.5, 0, 1)
        jaw = np.log2(band(power, 550, 1100) / band(power, 200, 480))
        front = np.log2(band(power, 1700, 3000) / band(power, 550, 1300))
        voiced = loud > .25
        if voiced.sum() > 4:  # every voice has its own middle
            jaw = np.clip((jaw - np.median(jaw[voiced])) / (jaw[voiced].std() + .3), -1.5, 1.5)
            front = np.clip((front - np.median(front[voiced])) / (front[voiced].std() + .3), -1.5, 1.5)
        else:
            jaw, front = jaw * 0, front * 0
        vowel = loud * (1 - hiss)
        opened = vowel * (.6 + .27 * jaw)
        wide, narrow = vowel * np.clip(front, 0, 1) * .75, vowel * np.clip(-front - .1, 0, 1) * .8
        shut = np.zeros(n)
        for i in range(1, n - 1):  # a dip between two louder moments
            if loud[i] < .3 and max(loud[max(0, i - 4):i]) > .5 and max(loud[i + 1:i + 5]) > .5:
                shut[i] = 1 - loud[i] / .3
        row = np.clip(np.stack([opened, wide, narrow, shut, hiss * np.minimum(1, loud * 2) * .8], 1), 0, 1)
        k = np.array([.2, .6, .2])
        row[:, :3] = np.stack([np.convolve(row[:, j], k, "same") for j in range(3)], 1)
        i = max(0, round((lead + start) * fps) - 1)  # lips move a moment before the sound
        row = row[:max(0, len(rows) - i)]
        rows[i:i + len(row)] = row
    return out
