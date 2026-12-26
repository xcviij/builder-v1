"""Every engine the studio can use, what it costs, and the ready-made modes.

Prices are fal.ai / Anthropic list prices checked on 2026-12-23. To add another
fal video model, add one entry to VIDEO: no other code changes are needed.
"""
from __future__ import annotations

import math

PRICES_CHECKED = "2026-12-25"

WRITERS = {
    "pollinations-text": {"label": "Pollinations writer", "tier": "free", "blurb": "Online, no account needed"},
    "basic": {"label": "Basic outline", "tier": "free", "blurb": "Offline. Splits up your own words; best for finished stories"},
    "claude": {"label": "Claude Opus 5.6", "tier": "paid", "key": "anthropic", "flat": 0.06, "per_scene": 0.012,
               "blurb": "Strongest storytelling and scene direction"},
}

# `refs` is how many reference pictures a model accepts. Models without it only read
# words, so they can describe a character but never truly keep one the same.
IMAGES = {
    "pollinations": {"label": "Pollinations", "tier": "free", "minutes": 0.8,
                     "blurb": "Real AI art. One picture every 45 seconds, small watermark. Characters vary, and two in one picture can blend"},
    "backdrop": {"label": "Built-in backdrops", "tier": "free",
                 "blurb": "Instant and offline. Painted scenery, no characters"},
    "claude-3d": {"label": "Claude 3D", "tier": "paid", "key": "anthropic", "flat": 0.85, "portrait": 1.3, "place": 0.9,
                  "puppets": True, "stretch": 1.8, "minutes": 4, "render": 20,  # minutes per minute of film, without a graphics card
                  "blurb": "A crew of Claude agents builds sculpted characters and real 3D sets in code, inspects them, repairs them and directs every scene"},
    "claude-art": {"label": "Claude cut-outs", "tier": "paid", "key": "anthropic", "flat": 0.08, "portrait": 0.2, "place": 0.1,
                   "puppets": True, "minutes": 0.3,
                   "blurb": "Claude draws each character once as a jointed puppet, so they are identical in every scene"},
    "muse-2": {"label": "Muse Image 2", "tier": "paid", "key": "fal", "flat": 0.01, "refs": 10,
               "endpoint": "meta/muse-image-2", "edit": "meta/muse-image-2/edit", "size": "preset", "seed": False,
               "blurb": "Keeps characters the same, for about a cent a picture"},
    "flux-3.1-fast": {"label": "FLUX 3.1 Fast", "tier": "paid", "key": "fal", "flat": 0.015, "refs": 10,
                      "endpoint": "blackforestlabs/flux-3.1/fast/text-to-image",
                      "edit": "blackforestlabs/flux-3.1/fast/edit-image", "size": "aspect", "seed": False,
                      "blurb": "Keeps characters the same, with finer detail"},
    "nano-banana": {"label": "Nano Banana", "tier": "paid", "key": "fal", "flat": 0.0398, "refs": 4,
                    "endpoint": "fal-ai/nano-banana", "edit": "fal-ai/nano-banana/edit", "size": "aspect", "seed": True,
                    "blurb": "Keeps characters the same and follows directions well"},
    "nano-banana-2": {"label": "Nano Banana 2", "tier": "paid", "key": "fal", "flat": 0.08, "refs": 8,
                      "endpoint": "fal-ai/nano-banana-2", "edit": "fal-ai/nano-banana-2/edit", "size": "aspect", "seed": True,
                      "blurb": "Best at several characters in one scene"},
    "flux-schnell": {"label": "FLUX schnell", "tier": "paid", "key": "fal", "flat": 0.003,
                     "endpoint": "fal-ai/flux/schnell", "size": "pixels", "seed": True,
                     "blurb": "Quick and very cheap. Characters are similar, not identical"},
    "flux-2": {"label": "FLUX.2", "tier": "paid", "key": "fal", "flat": 0.012,
               "endpoint": "fal-ai/flux-2", "size": "pixels", "seed": True,
               "blurb": "Sharp detail. Characters are similar, not identical"},
}

# `args` are sent as-is; `image`/`duration` say how this model names and types them.
VIDEO = {
    "motion": {"label": "3D camera moves", "tier": "free", "minutes": 0.12,
               "blurb": "Finds the depth in each picture and moves a camera through it, with snow, rain and sparks"},
    "claude-motion": {"label": "Claude animation", "tier": "paid", "key": "anthropic", "flat": 0.06, "minutes": 0.4,
                      "blurb": "Characters walk, act and speak in Claude's own scenes. In any other picture, water, cloth and light move"},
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

# voice id -> (label, language name, phonemizer code, kind)
NARRATORS = {
    "kokoro": {
        "bm_george": ("George · British, warm", "English", "en-gb", "man"),
        "bf_emma": ("Emma · British, clear", "English", "en-gb", "woman"),
        "bm_fable": ("Fable · British, storyteller", "English", "en-gb", "man"),
        "bf_isabella": ("Isabella · British, soft", "English", "en-gb", "woman"),
        "bm_lewis": ("Lewis · British, deep", "English", "en-gb", "man"),
        "af_heart": ("Heart · American, gentle", "English", "en-us", "woman"),
        "af_bella": ("Bella · American, bright", "English", "en-us", "woman"),
        "af_nicole": ("Nicole · American, hushed", "English", "en-us", "woman"),
        "af_sky": ("Sky · American, young", "English", "en-us", "child"),
        "am_michael": ("Michael · American, steady", "English", "en-us", "man"),
        "am_fenrir": ("Fenrir · American, deep", "English", "en-us", "man"),
        "am_puck": ("Puck · American, playful", "English", "en-us", "child"),
        "ef_dora": ("Dora · Español", "Spanish", "es", "woman"),
        "em_alex": ("Alex · Español", "Spanish", "es", "man"),
        "ff_siwis": ("Siwis · Français", "French", "fr-fr", "woman"),
        "if_sara": ("Sara · Italiano", "Italian", "it", "woman"),
        "im_nicola": ("Nicola · Italiano", "Italian", "it", "man"),
        "pf_dora": ("Dora · Português", "Portuguese", "pt-br", "woman"),
        "pm_alex": ("Alex · Português", "Portuguese", "pt-br", "man"),
    },
    "elevenlabs": {v: (v, "English", "en", k) for v, k in (
        ("George", "man"), ("Rachel", "woman"), ("Aria", "woman"), ("Charlotte", "woman"), ("Brian", "man"), ("Daniel", "man"))},
    "silent": {"none": ("Silent", "English", "en", "man")},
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

# What characters and sets are made of, and how they are shaped (stage/designs.js does the work).
DESIGNS = {
    "film": ("Feature film", "Big glossy eyes, soft skin, real fur and cloth. The all-round choice."),
    "natural": ("Natural", "Closer to real proportions, with smaller heads and eyes, longer legs and long fur."),
    "plush": ("Plush toys", "Cuddly stuffed toys with short pile, stitched noses and shiny button eyes, in a felt world."),
    "felt": ("Needle felt", "Hand-made wool felt with visible fibres, bead eyes and simple shapes."),
    "clay": ("Clay", "Stop-motion plasticine with fingerprints, moving in small steps."),
    "vinyl": ("Vinyl toys", "Smooth collectable figures with huge heads, tiny bodies and a glossy finish."),
    "picture": ("Picture book", "Hand-painted gouache, small dark eyes, rosy cheeks and gentle shapes."),
    "chibi": ("Chibi", "Two heads tall with enormous bright eyes and tiny features. Goes well with the Anime look."),
    "lowpoly": ("Low poly", "Crisp folded-paper facets and flat color. Clean and modern."),
}
OWN_DESIGN = ("Your own", "Describe any material, toy, craft or drawing style. Claude's art director turns it into a design type that you can adjust.")

MODES = {
    "free": {"label": "Free", "blurb": "AI pictures with 3D camera moves. Characters vary from scene to scene",
             "resolution": 720, "review": False,
             "engines": {"writer": "pollinations-text", "image": "pollinations", "video": "motion", "voice": "kokoro"}},
    "starter": {"label": "Starter", "blurb": "Same characters in every scene, for a cent or so a picture. 3D camera moves",
                "resolution": 720, "review": True,
                "engines": {"writer": "pollinations-text", "image": "muse-2", "video": "motion", "voice": "kokoro"}},
    "animated": {"label": "Animated", "blurb": "A 3D animated film. Claude builds the characters and sets, and they walk, act and speak. Only needs a Claude key",
                 "resolution": 1080, "review": True,
                 "engines": {"writer": "claude", "image": "claude-3d", "video": "claude-motion", "voice": "kokoro"}},
    "cutout": {"label": "Cut-out", "blurb": "A flat paper cartoon that Claude draws and animates. Quicker and cheaper than 3D. Only needs a Claude key",
               "resolution": 1080, "review": True,
               "engines": {"writer": "claude", "image": "claude-art", "video": "claude-motion", "voice": "kokoro"}},
    "budget": {"label": "Budget", "blurb": "Same characters, and every scene is real AI video at the lowest price",
               "resolution": 720, "review": True,
               "engines": {"writer": "pollinations-text", "image": "muse-2", "video": "mischief-2", "voice": "kokoro"}},
    "premium": {"label": "Premium", "blurb": "Best writing, characters, movement and voices, in Full HD",
                "resolution": 1080, "review": True,
                "engines": {"writer": "claude", "image": "nano-banana-2", "video": "kling-3-pro", "voice": "elevenlabs"}},
}

GROUPS = {"writer": WRITERS, "image": IMAGES, "video": VIDEO, "voice": VOICES}

# ---------------------------------------------------------------- story choices

MIN_LENGTH, MAX_LENGTH = 15, 600
PACES = {"calm": ("Calm", 8.5), "normal": ("Natural", 5.5), "quick": ("Quick", 4.0)}  # longest average scene, in seconds
TONES = {"auto": "Let the story decide", "heartwarming": "Heartwarming", "funny": "Funny", "adventurous": "Adventurous",
         "mysterious": "Mysterious", "scary": "Scary", "romantic": "Romantic", "sad": "Bittersweet", "epic": "Epic",
         "informative": "Informative"}
AUDIENCES = {"everyone": "Everyone", "young": "Young children", "teens": "Teens", "adults": "Adults"}
VIEWS = {"narrator": "A storyteller", "hero": "The main character, as \"I\""}
CAPTIONS = {"classic": "Classic", "bold": "Big and bold"}

MOODS = ["calm", "adventurous", "mysterious", "joyful", "sad", "tense"]
ATMOSPHERES = ["none", "snow", "rain", "dust", "embers", "fireflies"]
AMBIENCES = ["none", "wind", "rain", "sea", "forest", "night", "fire", "city"]
SHOTS = ["wide shot", "medium shot", "close-up", "extreme close-up", "low angle", "high angle", "over the shoulder", "silhouette"]
CAMERAS = {"push_in": "Push in", "pull_out": "Pull out", "pan_left": "Move left", "pan_right": "Move right",
           "rise": "Rise up", "sink": "Sink down", "orbit": "Drift around", "still": "Almost still"}

CHARS_PER_SECOND = 15
WORDS_PER_SECOND = 2.6
PAUSE = 0.9  # quiet around each scene's narration
OVERLAP = 0.6  # crossfade that a clip must also cover
MAX_SCENES = 150


def stretch(image: str) -> float:
    """How much longer than usual a scene is. A 3D scene has several shots, so it carries more of the story."""
    return IMAGES.get(image, {}).get("stretch", 1)


def scene_count(length: int, pace: str, image: str = "") -> int:
    return max(2, min(MAX_SCENES, math.ceil(length / PACES[pace][1] / stretch(image) - 1e-9)))


def speech_seconds(length: int, pace: str, image: str = "") -> float:
    """Narration time per scene for a film of this length."""
    return length / scene_count(length, pace, image) - PAUSE


def writer_cost(engine: str, scenes: int) -> float:
    w = WRITERS[engine]
    return w.get("flat", 0.0) + w.get("per_scene", 0.0) * scenes


def default_narrator(voice_engine: str) -> str:
    return next(iter(NARRATORS[voice_engine]))


SCORE_COST = .35  # Claude writing the music, note by note
LOOK_COST = .25  # a design type of your own, inspected and repaired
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


CARE = {"quick": .6, "careful": 1.0, "best": 2.0}  # what each level of care costs, compared with the prices above


def crew_cost(engine: str, what: str, care: str = "careful") -> float:
    """What Claude's crew costs for a character ("portrait"), a "place" or a scene ("flat")."""
    return round(IMAGES[engine].get(what, IMAGES[engine].get("flat", 0.0)) * (CARE[care] if engine == "claude-3d" else 1), 4)


def voice_cost(engine: str, text: str) -> float:
    return VOICES[engine].get("per_char", 0.0) * len(text)


def portrait_cost(engine: str) -> float:
    return IMAGES[engine].get("portrait", image_cost(engine))


def keeps_characters(engine: str) -> bool:
    """Whether pictures are made from portraits, so that characters stay the same."""
    return bool(IMAGES[engine].get("refs") or IMAGES[engine].get("puppets"))


def video_cost(engine: str, needed: float) -> float:
    if "flat" in VIDEO[engine]:
        return VIDEO[engine]["flat"]
    rate = VIDEO[engine].get("per_second")
    return rate * clip_length(engine, needed) if rate else 0.0


def minutes(engines: dict, scenes: int, seconds: float, crew: float = 1, draw: float | None = None) -> float:
    """A rough making time, so nobody is surprised by the free picture queue."""
    picture = IMAGES[engines["image"]].get("minutes", 0.08) * crew
    return 0.7 + scenes * picture + (scenes * clip_minutes(engines, seconds / max(1, scenes)) if draw is None else draw) + seconds / 60 * 0.7


def clip_minutes(engines: dict, seconds: float) -> float:
    if engines["video"] == "claude-motion" and "render" in IMAGES[engines["image"]]:
        return IMAGES[engines["image"]]["render"] * seconds / 60  # drawn on this computer, frame by frame
    return VIDEO[engines["video"]].get("minutes", 0.5)


def estimate_new(engines: dict, scenes: int, scene_seconds: float, care: str = "careful", draw: float | None = None, look: bool = False) -> dict:
    """Price a film before it is written, as a likely cost and a spending limit."""
    text = "x" * int(max(1.0, scene_seconds - PAUSE) * CHARS_PER_SECOND)
    art = IMAGES[engines["image"]]
    crew = CARE[care] if engines["image"] == "claude-3d" else 1
    extras = 2 * portrait_cost(engines["image"]) * crew if keeps_characters(engines["image"]) else 0.0
    extras += art.get("place", 0.0) * min(6, math.ceil(scenes / 3)) * crew
    # A scene Claude drew already holds its animation.
    clip = 0.0 if art.get("puppets") and engines["video"] == "claude-motion" else video_cost(engines["video"], scene_seconds + OVERLAP)
    likely = writer_cost(engines["writer"], scenes) + extras + scenes * (
        image_cost(engines["image"]) * crew + clip + voice_cost(engines["voice"], text))
    if engines["image"] == "claude-3d":
        likely += (SCORE_COST + LOOK_COST * look) * crew
    # Scenes can run long and step up to the next clip length, so leave headroom.
    return {"likely": round(likely, 4), "limit": math.ceil(likely * 1.6 * 10) / 10 if likely else 0.0,
            "minutes": round(minutes(engines, scenes, scenes * scene_seconds, crew, draw), 1)}


def missing_keys(engines: dict) -> list[str]:
    from .config import has_key

    need = {GROUPS[g][e].get("key") for g, e in engines.items()} - {None}
    return sorted(k for k in need if not has_key(k))


def public() -> dict:
    """The catalog as the web page needs it."""
    from . import blender, crew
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
                item["price"] = f"${e['flat']:.3g}" + ({"image": " / picture", "video": " / scene"}.get(group, " and up / story"))
            if group == "image":
                item["consistent"], item["cost"] = keeps_characters(eid), portrait_cost(eid)
            groups[group][eid] = item
    return {
        "engines": groups,
        "modes": MODES,
        "styles": {k: v[0] for k, v in STYLES.items()},
        "designs": {k: list(v) for k, v in {**DESIGNS, "own": OWN_DESIGN}.items()},
        "care": {k: {"label": v["label"], "blurb": v["blurb"], "cost": CARE[k]} for k, v in crew.CARE.items()},
        "quality": {k: {"label": v["label"], "blurb": v["blurb"]} for k, v in blender.QUALITY.items()},
        "narrators": {e: {v: t[0] for v, t in vs.items()} for e, vs in NARRATORS.items()},
        "length": [MIN_LENGTH, MAX_LENGTH],
        "paces": {k: v[0] for k, v in PACES.items()},
        "tones": TONES, "audiences": AUDIENCES, "views": VIEWS, "captions": CAPTIONS, "cameras": CAMERAS,
        "moods": MOODS, "atmospheres": ATMOSPHERES, "ambiences": AMBIENCES, "shots": SHOTS,
        "keys": {k: {**{f: v[f] for f in ("label", "unlocks", "url")}, "ready": has_key(k)} for k, v in KEYS.items()},
        "prices_checked": PRICES_CHECKED,
    }
