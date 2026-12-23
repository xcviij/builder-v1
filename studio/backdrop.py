"""Offline scenery, painted from words in the scene. Needs no AI and no network."""
from __future__ import annotations

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SKIES = {  # top, horizon, far land, near land
    "night": ((12, 18, 48), (62, 74, 122), (44, 54, 96), (10, 14, 32)),
    "dawn": ((74, 92, 150), (255, 190, 150), (150, 122, 150), (48, 42, 72)),
    "dusk": ((58, 42, 98), (255, 138, 92), (140, 78, 104), (36, 22, 46)),
    "day": ((86, 158, 214), (226, 240, 240), (134, 172, 180), (38, 82, 74)),
    "storm": ((44, 52, 62), (136, 148, 156), (84, 96, 106), (24, 30, 38)),
    "space": ((6, 6, 20), (46, 26, 74), (60, 44, 92), (16, 12, 30)),
}
SKY_WORDS = {
    "space": "space galaxy planet star-ship starship rocket astronaut cosmos moon-base",
    "night": "night midnight moon stars dark lantern dream asleep",
    "storm": "storm rain thunder grey gray lightning",
    "dusk": "sunset dusk evening fire ember autumn",
    "dawn": "dawn sunrise morning first-light spring",
}
PLACE_WORDS = {
    "sea": "sea ocean ship boat island wave beach whale sailor harbor harbour lake river lighthouse",
    "city": "city street tower town office robot car skyscraper rooftop building station market",
    "forest": "forest tree woods fox deer wolf bear jungle garden owl",
    "mountains": "mountain peak cliff valley dragon climb snow castle hill",
}


def _pick(words: dict[str, str], text: str, default: str) -> str:
    text = text.lower()
    best = max(words, key=lambda k: sum(w in text for w in words[k].split()))
    return best if any(w in text for w in words[best].split()) else default


def _mix(a, b, t):
    return tuple(int(x + (y - x) * t) for x, y in zip(a, b))


def paint(text: str, size: tuple[int, int], seed: int) -> Image.Image:
    rng = np.random.default_rng(seed)
    w, h = size
    sky = _pick(SKY_WORDS, text, ("day", "dawn", "dusk")[seed % 3])
    place = _pick(PLACE_WORDS, text, "mountains")
    top, horizon, far, near = SKIES[sky]
    hy = int(h * rng.uniform(.56, .68))

    t = np.clip(np.linspace(0, h / hy, h), 0, 1)[:, None, None] ** 1.3
    base = np.array(top) * (1 - t) + np.array(horizon) * t
    img = Image.fromarray(np.repeat(base, w, axis=1).astype(np.uint8))
    d = ImageDraw.Draw(img)
    if sky in ("night", "space"):
        for x, y, r in zip(rng.uniform(0, w, 260), rng.uniform(0, hy, 260), rng.exponential(.7, 260)):
            d.ellipse([x - r, y - r, x + r, y + r], fill=_mix(top, (255, 255, 255), rng.uniform(.4, 1)))

    # Sun or moon, with a soft glow
    cx, cy, r = w * rng.uniform(.25, .75), hy * rng.uniform(.3, .72), min(w, h) * rng.uniform(.05, .09)
    light = (244, 242, 224) if sky in ("night", "space", "storm") else (255, 236, 190)
    glow = Image.new("L", size, 0)
    ImageDraw.Draw(glow).ellipse([cx - r * 3, cy - r * 3, cx + r * 3, cy + r * 3], fill=120)
    img.paste(Image.new("RGB", size, light), (0, 0), glow.filter(ImageFilter.GaussianBlur(r * 1.6)))
    d = ImageDraw.Draw(img)
    if sky != "storm":
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=light)

    def ridge(y, height, rough):
        x = np.linspace(0, 1, w)
        line = sum(np.sin(x * f * 6.28 + rng.uniform(0, 6.28)) / f ** rough
                   for f in rng.uniform(.6, 1.6, 7) * np.array([1, 2, 3, 6, 11, 19, 33]))
        return y - (line / np.abs(line).max() * .5 + .5) * height

    layers = 5
    for i in range(layers):
        k = i / (layers - 1)
        color = _mix(far, near, k)
        y = hy + (h - hy) * k * .82 + h * .03
        if place == "sea":
            line = ridge(y, h * .02 * (1 + k), .5)
        else:
            line = ridge(y, h * (.3 * (1 - k) + .05) if place == "mountains" else h * .09, 1.1)
        d.polygon([(0, h), *zip(range(w), line.tolist()), (w, h)], fill=color)
        if place == "forest" and i:
            for x in np.sort(rng.uniform(0, w, 34 - i * 5)):
                th = h * rng.uniform(.08, .16) * (.6 + k * 1.7)
                g = line[int(x)] + 6
                for j in range(3):
                    half, y0 = th * (.12 + .07 * j), g - th * (1 - .27 * j)
                    d.polygon([(x, y0), (x - half, y0 + th * .45), (x + half, y0 + th * .45)], fill=color)
        if place == "city" and i < 4:
            x = 0.0
            while x < w:
                bw, bh = w * rng.uniform(.03, .08), h * rng.uniform(.08, .34) * (1 - k * .35)
                g = line[min(w - 1, int(x))] + 12
                d.rectangle([x, g - bh, x + bw, h], fill=color)
                if i:
                    for wx in np.arange(x + 7, x + bw - 9, 15):
                        for wy in np.arange(g - bh + 10, g - 6, 20):
                            if rng.random() < .3:
                                d.rectangle([wx, wy, wx + 5, wy + 8], fill=_mix(color, (255, 214, 130), .75))
                x += bw + rng.uniform(0, 10)
        if place == "sea" and i:
            for _ in range(46):  # light on the water under the sun
                gx, gy = rng.normal(cx, w * .05 * (1 + k)), rng.uniform(y, y + h * .1)
                d.line([gx - 14 * (1 + k), gy, gx + 14 * (1 + k), gy], fill=_mix(color, light, .45), width=2)
        if i < layers - 1:  # haze between layers gives depth
            haze = Image.new("L", size, 0)
            ImageDraw.Draw(haze).rectangle([0, int(y - h * .02), w, int(y + h * .12)], fill=int(95 * (1 - k)))
            img.paste(Image.new("RGB", size, horizon), (0, 0), haze.filter(ImageFilter.GaussianBlur(h * .04)))
            d = ImageDraw.Draw(img)

    grain = rng.normal(0, 5, (h, w, 1))
    return Image.fromarray(np.clip(np.asarray(img, np.float32) + grain, 0, 255).astype(np.uint8))
