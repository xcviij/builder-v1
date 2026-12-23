"""Every engine the studio can use, what it costs, and the ready-made modes.

Prices are fal.ai / Anthropic list prices checked on 2026-12-23. To add another
fal video model, add one entry to VIDEO: no other code changes are needed.
"""
from __future__ import annotations

import math

PRICES_CHECKED = "2026-12-23"

WRITERS = {
    "pollinations-text": {"label": "Pollinations writer", "tier": "free", "blurb": "Online, no account needed"},
    "basic": {"label": "Basic outline", "tier": "free", "blurb": "Offline. Splits up your own words; best for finished stories"},
    "claude": {"label": "Claude Opus 5.6", "tier": "paid", "key": "anthropic", "flat": 0.08,
               "blurb": "Strongest storytelling and scene direction"},
}

IMAGES = {
    "pollinations": {"label": "Pollinations", "tier": "free",
                     "blurb": "Real AI art. One picture every 45 seconds, small watermark"},
    "backdrop": {"label": "Built-in backdrops", "tier": "free",
                 "blurb": "Instant and offline. Painted scenery, no characters"},
    "flux-schnell": {"label": "FLUX schnell", "tier": "paid", "key": "fal", "flat": 0.003, "blurb": "Quick and very cheap"},
    "flux-2": {"label": "FLUX.2", "tier": "paid", "key": "fal", "flat": 0.012, "blurb": "Sharper detail"},
    "nano-banana": {"label": "Nano Banana", "tier": "paid", "key": "fal", "flat": 0.0398,
                    "blurb": "Keeps characters looking the same in every scene"},
}

# `args` are sent as-is; `image`/`duration` say how this model names and types them.
VIDEO = {
    "motion": {"label": "Camera moves", "tier": "free",
               "blurb": "Pans, zooms, snow, rain and sparks over each picture. Made on this computer"},
    "mischief-2": {"label": "Mischief 2", "tier": "paid", "key": "fal", "per_second": 0.02,
                   "blurb": "Real AI motion at the lowest price",
                   "endpoint": "tbc/mischief/mischief-2/image-to-video", "lengths": [5, 10, 15],
                   "image": "image_url", "duration": int, "aspect": True, "args": {"audio": False}},
    "gemini-omni-flash": {"label": "Gemini Omni Flash 1.2", "tier": "paid", "key": "fal", "per_second": 0.0819,
                          "blurb": "Good all-rounder",
                          "endpoint": "google/gemini-omni-flash/v1.2/image-to-video", "lengths": list(range(3, 16)),
                          "image": "image_url", "duration": int, "aspect": True, "args": {"resolution": "720p"}},
    "veo-3.1-fast": {"label": "Veo 3.1 Fast", "tier": "paid", "key": "fal", "per_second": 0.10,
                     "blurb": "Realistic light and physics",
                     "endpoint": "fal-ai/veo3.1/fast/image-to-video", "lengths": [4, 6, 8],
                     "image": "image_url", "duration": lambda s: f"{s}s", "aspect": True,
                     "args": {"resolution": "1080p", "generate_audio": False}},
    "kling-3-pro": {"label": "Kling 3 Pro", "tier": "paid", "key": "fal", "per_second": 0.112,
                    "blurb": "Expressive characters and action",
                    "endpoint": "fal-ai/kling-video/v3/pro/image-to-video", "lengths": list(range(3, 16)),
                    "image": "start_image_url", "duration": str, "aspect": False,
                    "args": {"generate_audio": False}},
    "seedance-2.6": {"label": "Seedance 2.6", "tier": "paid", "key": "fal", "per_second": 0.506,
                     "blurb": "Most expensive here. For hero shots",
                     "endpoint": "bytedance/seedance-2.6/image-to-video", "lengths": list(range(4, 31)),
                     "image": "image_url", "duration": str, "aspect": False,
                     "args": {"resolution": "720p", "generate_audio": False}},
}

VOICES = {
    "kokoro": {"label": "Kokoro", "tier": "free",
               "blurb": "Natural voices on this computer. Downloads 120 MB the first time"},
    "elevenlabs": {"label": "ElevenLabs", "tier": "paid", "key": "fal", "per_char": 0.0001,
                   "blurb": "Most expressive narration"},
    "silent": {"label": "No narration", "tier": "free", "blurb": "Captions and music only"},
}

# voice id -> (label, language name, phonemizer code)
NARRATORS = {
    "kokoro": {
        "bm_george": ("George · British, warm", "English", "en-gb"),
        "bf_emma": ("Emma · British, clear", "English", "en-gb"),
        "bm_fable": ("Fable · British, storyteller", "English", "en-gb"),
        "af_heart": ("Heart · American, gentle", "English", "en-us"),
        "af_bella": ("Bella · American, bright", "English", "en-us"),
        "am_michael": ("Michael · American, steady", "English", "en-us"),
        "am_fenrir": ("Fenrir · American, deep", "English", "en-us"),
        "ef_dora": ("Dora · Español", "Spanish", "es"),
        "em_alex": ("Alex · Español", "Spanish", "es"),
        "ff_siwis": ("Siwis · Français", "French", "fr-fr"),
        "if_sara": ("Sara · Italiano", "Italian", "it"),
        "pf_dora": ("Dora · Português", "Portuguese", "pt-br"),
    },
    "elevenlabs": {v: (v, "English", "en") for v in ("Rachel", "Aria", "Charlotte", "George", "Brian", "Daniel")},
    "silent": {"none": ("Silent", "English", "en")},
}

STYLES = {
    "storybook": ("Storybook", "warm watercolor storybook illustration, soft paper texture, gentle light"),
    "cinematic": ("Cinematic", "cinematic film still, dramatic lighting, shallow depth of field, 35mm, rich color grade"),
    "animated": ("3D animated", "3D animated feature film still, expressive characters, soft global illumination"),
    "anime": ("Anime", "hand-painted anime film background, luminous sky, delicate linework"),
    "comic": ("Comic", "bold graphic novel panel, inked outlines, halftone shading, strong shadows"),
    "clay": ("Claymation", "stop-motion claymation scene, handmade clay models, miniature set, soft studio light"),
    "noir": ("Noir", "black and white film noir still, hard shadows, venetian blind light, rain"),
    "pixel": ("Pixel art", "detailed 16-bit pixel art scene, limited palette"),
}

MODES = {
    "free": {"label": "Free", "blurb": "AI pictures with camera moves. No account, no card",
             "engines": {"writer": "pollinations-text", "image": "pollinations", "video": "motion", "voice": "kokoro"}},
    "budget": {"label": "Budget", "blurb": "Every scene is real AI video, at the lowest price",
               "engines": {"writer": "pollinations-text", "image": "flux-schnell", "video": "mischief-2", "voice": "kokoro"}},
    "premium": {"label": "Premium", "blurb": "Consistent characters, best writing, best voices",
                "engines": {"writer": "claude", "image": "nano-banana", "video": "kling-3-pro", "voice": "elevenlabs"}},
}

GROUPS = {"writer": WRITERS, "image": IMAGES, "video": VIDEO, "voice": VOICES}
LENGTHS = {30: 6, 60: 11, 90: 16}  # seconds -> scenes
CHARS_PER_SECOND = 15
PAUSE = 0.9  # quiet around each scene's narration
OVERLAP = 0.6  # crossfade that a clip must also cover


def speech_seconds(length: int) -> float:
    """Narration time per scene for a film of this length."""
    return length / LENGTHS[length] - PAUSE


def default_narrator(voice_engine: str) -> str:
    return next(iter(NARRATORS[voice_engine]))


MAX_STRETCH = 1.35  # how far a clip may be slowed to fill its scene before it looks odd


def clip_length(engine: str, needed: float) -> int:
    """The clip length to buy for a scene.

    Normally the shortest that covers it. Where a model only sells coarse steps
    (5, 10, 15), gently slowing a shorter clip beats paying for seconds nobody sees.
    """
    lengths = VIDEO[engine]["lengths"]
    covers = next((s for s in lengths if s >= needed - 0.25), lengths[-1])
    if covers - needed > 1.5:
        return next(s for s in lengths if s * MAX_STRETCH >= needed)
    return covers


def image_cost(engine: str) -> float:
    return IMAGES[engine].get("flat", 0.0)


def voice_cost(engine: str, text: str) -> float:
    return VOICES[engine].get("per_char", 0.0) * len(text)


def video_cost(engine: str, needed: float) -> float:
    rate = VIDEO[engine].get("per_second")
    return rate * clip_length(engine, needed) if rate else 0.0


def estimate_new(engines: dict, length: int) -> dict:
    """Price a film before it is written, as a likely cost and a spending limit."""
    n = LENGTHS[length]
    per_scene = length / n + OVERLAP
    text = "x" * int(speech_seconds(length) * CHARS_PER_SECOND)
    likely = WRITERS[engines["writer"]].get("flat", 0.0) + n * (
        image_cost(engines["image"]) + video_cost(engines["video"], per_scene) + voice_cost(engines["voice"], text))
    # Scenes can run long and step up to the next clip length, so leave headroom.
    return {"likely": round(likely, 4), "limit": math.ceil(likely * 1.6 * 10) / 10 if likely else 0.0}


def missing_keys(engines: dict) -> list[str]:
    from .config import has_key

    need = {GROUPS[g][e].get("key") for g, e in engines.items()} - {None}
    return sorted(k for k in need if not has_key(k))


def public() -> dict:
    """The catalog as the web page needs it."""
    from .config import KEYS, has_key

    groups = {}
    for group, engines in GROUPS.items():
        groups[group] = {}
        for eid, e in engines.items():
            item = {k: e[k] for k in ("label", "tier", "blurb", "key") if k in e}
            if "per_second" in e:
                item["price"] = f"${e['per_second']:.3g} / sec"
            elif "per_char" in e:
                item["price"] = f"${e['per_char'] * 1000:.2f} / 1,000 letters"
            elif "flat" in e:
                item["price"] = f"${e['flat']:.3g}" + (" / picture" if group == "image" else " / story")
            groups[group][eid] = item
    return {
        "engines": groups,
        "modes": MODES,
        "styles": {k: v[0] for k, v in STYLES.items()},
        "narrators": {e: {v: t[0] for v, t in vs.items()} for e, vs in NARRATORS.items()},
        "lengths": list(LENGTHS),
        "keys": {k: {**{f: v[f] for f in ("label", "unlocks", "url")}, "ready": has_key(k)} for k, v in KEYS.items()},
        "prices_checked": PRICES_CHECKED,
    }
