"""The things that make pictures, clips and voices. (Scripts are in writing.py.)

Each paid call goes through `Spend.reserve` first, so a project can never go
over the limit its owner agreed to.
"""
from __future__ import annotations

import base64
import hashlib
import re
import threading
import time
from pathlib import Path
from urllib.parse import quote

import numpy as np
import requests

from . import catalog, config, media
from .store import Character, Project, Scene


class EngineError(Exception):
    """A readable failure.

    `fatal` means trying other scenes won't help. `unbilled` means the provider
    turned the request away, so nothing was charged.
    """

    def __init__(self, message: str, fatal: bool = False, unbilled: bool = False) -> None:
        super().__init__(message)
        self.fatal = fatal
        self.unbilled = unbilled


class Cancelled(Exception):
    pass


# ---------------------------------------------------------------- fal.ai

FAL_QUEUE = "https://queue.fal.run"
FAL_POLL = 2.0
TRIES = 5


def _fal_message(r: requests.Response) -> str:
    try:
        detail = r.json().get("detail", "")
    except (ValueError, AttributeError):
        detail = ""
    if isinstance(detail, list):
        detail = "; ".join(str(d.get("msg", d)) if isinstance(d, dict) else str(d) for d in detail)
    return str(detail or f"HTTP {r.status_code}")[:300]


def _fal_check(r: requests.Response) -> None:
    if r.ok:
        return
    msg = _fal_message(r)
    if r.status_code == 401:
        raise EngineError("fal.ai did not accept the API key. Check it in Settings.", fatal=True)
    if r.status_code in (402, 403):
        raise EngineError(f"fal.ai refused the request: {msg}", fatal=True)
    raise EngineError(f"fal.ai: {msg}")


def fal_run(endpoint: str, payload: dict, cancelled, timeout: float = 900) -> dict:
    """Submit to fal's queue and wait. A submit is never repeated: it could bill twice."""
    key = config.get_key("fal")
    if not key:
        raise EngineError("Add a fal.ai key in Settings to use this engine.", fatal=True, unbilled=True)
    headers = {"Authorization": f"Key {key}"}
    try:
        r = requests.post(f"{FAL_QUEUE}/{endpoint}", json=payload, headers=headers, timeout=60)
    except requests.RequestException as e:
        # Only a request that never got through is certainly unbilled.
        lost = isinstance(e, requests.ConnectTimeout) or any(x in str(e) for x in ("NewConnection", "NameResolution", "Proxy"))
        raise EngineError(f"Could not reach fal.ai ({type(e).__name__}).", fatal=lost, unbilled=lost) from e
    try:
        _fal_check(r)
    except EngineError as e:
        e.unbilled = True
        raise
    job = r.json()
    deadline, misses = time.time() + timeout, 0
    while True:
        if cancelled() or time.time() > deadline:
            try:
                requests.put(job["cancel_url"], headers=headers, timeout=15)
            except requests.RequestException:
                pass
            if cancelled():
                raise Cancelled
            raise EngineError("fal.ai took too long, so this was stopped.")
        try:
            r = requests.get(job["status_url"], headers=headers, timeout=30)
            if r.status_code >= 500 or r.status_code == 429:
                raise requests.ConnectionError(str(r.status_code))
        except requests.RequestException as e:
            misses += 1
            if misses > 10:
                raise EngineError("Lost contact with fal.ai while waiting.") from e
            time.sleep(FAL_POLL * 2)
            continue
        _fal_check(r)
        misses = 0
        status = r.json()
        if status.get("error"):
            raise EngineError(f"fal.ai: {str(status['error'])[:300]}")
        if status.get("status") == "COMPLETED":
            break
        time.sleep(FAL_POLL)
    for attempt in range(TRIES):  # it is paid for now, so don't give up on one network hiccup
        try:
            r = requests.get(job["response_url"], headers=headers, timeout=60)
            if r.status_code >= 500 or r.status_code == 429:
                raise requests.ConnectionError(str(r.status_code))
            _fal_check(r)
            return r.json()
        except requests.RequestException as e:
            if attempt == TRIES - 1:
                raise EngineError(f"fal.ai finished, but the result could not be fetched ({type(e).__name__}).") from e
            time.sleep(FAL_POLL * (attempt + 1))


def fal_paid(cost: float, spend, endpoint: str, payload: dict, cancelled, timeout: float = 900) -> dict:
    spend.reserve(cost)
    try:
        return fal_run(endpoint, payload, cancelled, timeout)
    except EngineError as e:
        if e.unbilled:
            spend.adjust(-cost)
        raise


def download(url: str, dest: Path) -> None:
    tmp = dest.with_name(dest.name + ".part")
    for attempt in range(TRIES):
        try:
            with requests.get(url, stream=True, timeout=120) as r:
                r.raise_for_status()
                with open(tmp, "wb") as f:
                    for chunk in r.iter_content(1 << 18):
                        f.write(chunk)
            tmp.replace(dest)
            return
        except requests.RequestException as e:
            if attempt == TRIES - 1:
                tmp.unlink(missing_ok=True)
                raise EngineError(f"A finished file could not be downloaded ({type(e).__name__}).") from e
            time.sleep(FAL_POLL * (attempt + 1))


def data_uri(path: Path) -> str:
    return "data:image/jpeg;base64," + base64.b64encode(path.read_bytes()).decode()


def wait(seconds: float, cancelled) -> None:
    end = time.time() + seconds
    while time.time() < end:
        if cancelled():
            raise Cancelled
        time.sleep(min(0.5, max(0.0, end - time.time())))


def daily_limit(r: requests.Response) -> None:
    """Pollinations' daily cap won't clear by waiting a few seconds, so stop at once."""
    if r.status_code == 402 and "a day" in r.text:
        hours = re.search(r"in (\d+ (?:hours?|minutes?))", r.text)
        raise EngineError("The free Pollinations limit for today is used up on your network"
                          + (f". It resets in {hours[1]}" if hours else ""))


# ---------------------------------------------------------------- pictures

def _labels(cast: list[Character]) -> dict[str, str]:
    """What to call each character in a prompt. Models know what "the fox" is, but not who "Red" is."""
    nouns = [(c.noun or "").strip().lower() for c in cast]
    return {c.name: f"the {n}" if n and nouns.count(n) == 1 else c.name for c, n in zip(cast, nouns)}


def _named(text: str, labels: dict[str, str]) -> str:
    for name in sorted(labels, key=len, reverse=True):
        text = re.sub(rf"\b{re.escape(name)}\b", lambda _: labels[name], text)
    return text


def _described(text: str, cast: list[Character], labels: dict[str, str]) -> str:
    """Words for a model that sees no portraits. Tried out on the free engine: one character comes out best when
    named and described first, but two blend together unless each look sits right where that character acts."""
    if len(cast) == 1:
        return f"{labels[cast[0].name].capitalize()} is {cast[0].look.strip().rstrip('.')}. {_named(text, labels)}"
    extra = []
    for c in cast:
        look = c.look.strip().rstrip(".")
        look = look[0].lower() + look[1:] if look[:2] in ("A ", "An") else look
        first = re.search(rf"\b{re.escape(c.name)}\b(?!['’]s)", text)
        if first:
            text = f"{text[:first.start()]}{look}{text[first.end():]}"
        else:
            extra.append(f"{labels[c.name].capitalize()} is {look}")
    return ". ".join([_named(text, labels).strip().rstrip("."), *extra])


def style_of(p: Project) -> str:
    return ", ".join(x for x in (catalog.STYLES[p.style][1], p.look_notes.strip()) if x)


def picture_prompt(p: Project, s: Scene, references: list[str] | None = None, note: str = "") -> str:
    """The full brief for one picture. Every character's look is always spelled out."""
    cast = p.cast(s)
    labels = _labels(cast)
    place = next((x for x in p.places if x.name.casefold() == s.place.casefold()), None) if s.place else None
    # Text-only models may ignore the end of a long prompt, so the art style goes first.
    parts = [*(references or []), f"Style: {style_of(p)}"]
    shot = f"{s.shot.capitalize()}: " if s.shot else ""
    if references:
        parts += [f"{labels[c.name].capitalize()} is {c.look}" for c in cast]
        parts.append(shot + _named(s.visual, labels))
    else:
        if cast and s.shot == "wide shot":
            shot = "Full body shot, large in the frame: "
        parts += [_described(s.visual, cast, labels), shot.rstrip(": ")]
    if place and cast and not references:
        # Given a long setting or a wide shot, word-only models draw the view and forget the character.
        parts.append(f"Soft background: {place.look.split(',')[0]}")
    elif place:
        parts.append(f"Setting: {place.look}")
    if note.strip():
        parts.append(f"Important: {_named(note, labels)}")
    parts.append("No text, letters, borders or split panels")
    return ". ".join(x.strip().rstrip(".") for x in parts if x.strip()) + "."


def portrait_prompt(p: Project, c: Character, note: str = "") -> str:
    return (f"Character design portrait: {c.look}. One single figure, full body, three-quarter view, relaxed neutral pose, "
            f"the whole figure in frame, plain pale background, even light. "
            f"{'Important: ' + note.strip().rstrip('.') + '. ' if note.strip() else ''}Style: {style_of(p)}. No text or letters.")


def references_for(p: Project, s: Scene, limit: int) -> tuple[list[Path], list[str]]:
    """Reference pictures for a scene, each with a sentence saying what it is for."""
    files, says = [], []
    labels = _labels(p.cast(s))
    for c in p.cast(s):
        t = c.take("portrait")
        if t and len(files) < limit:
            files.append(p.dir / t.file)
            says.append(f"Image {len(files)} is {labels[c.name]}: keep the same face, body shape, colors, markings and clothing")
    if s.place and len(files) < limit:
        for other in p.scenes:
            t = other.take("image")
            if other is s or not t or t.engine == "backdrop" or other.place.casefold() != s.place.casefold():
                continue
            files.append(p.dir / t.file)
            says.append(f"Image {len(files)} is the same place earlier in the story: match its setting, colors and art style, "
                        "but not its framing or poses")
            break
    if files:
        says.insert(0, "Draw one completely new picture")
    return files, says


_pollinations_lock = threading.Lock()  # the free limit is per network, so go one at a time


def _pollinations(prompt: str, size: tuple[int, int], dest: Path, seed: int, cancelled) -> None:
    w, h = size
    url = f"https://image.pollinations.ai/prompt/{quote(prompt, safe='')}?width={w}&height={h}&seed={seed}"
    while not _pollinations_lock.acquire(timeout=0.5):
        if cancelled():
            raise Cancelled
    try:
        last = ""
        for _ in range(12):
            if cancelled():
                raise Cancelled
            try:
                r = requests.get(url, timeout=120)
            except requests.RequestException as e:
                last = type(e).__name__
                wait(5, cancelled)
                continue
            if r.ok and r.headers.get("content-type", "").startswith("image/"):
                media.save_picture(r.content, dest, size)
                return
            daily_limit(r)
            last = f"HTTP {r.status_code}"
            hint = re.search(r"Retry after (\d+)s", r.text)
            wait(int(hint.group(1)) + 1 if hint else 10, cancelled)
        raise EngineError(f"Pollinations is not answering right now ({last})")
    finally:
        _pollinations_lock.release()


def _fal_picture(engine: str, prompt: str, shape: str, size: tuple[int, int], files: list[Path], dest: Path, seed: int,
                 spend, cancelled) -> None:
    """shape is landscape, portrait or square; files are reference pictures."""
    e = catalog.IMAGES[engine]
    payload = {"prompt": prompt, "output_format": "jpeg"}
    if e["size"] == "aspect":
        payload["aspect_ratio"] = {"landscape": "16:9", "portrait": "9:16", "square": "1:1"}[shape]
    elif e["size"] == "preset":
        payload["image_size"] = {"landscape": "landscape_16_9", "portrait": "portrait_16_9", "square": "square_hd"}[shape]
    else:
        payload["image_size"] = {"landscape": {"width": 1280, "height": 720}, "portrait": {"width": 720, "height": 1280},
                                 "square": {"width": 1024, "height": 1024}}[shape]
    if e["seed"]:
        payload["seed"] = seed
    if files:
        payload["image_urls"] = [data_uri(f) for f in files]
    out = fal_paid(e["flat"], spend, e["edit"] if files else e["endpoint"], payload, cancelled, 240)
    if not out.get("images"):
        raise EngineError("fal.ai returned no picture.")
    if any(out.get("has_nsfw_concepts") or []):
        raise EngineError("The safety filter blanked this picture. Try rewording the scene.")
    raw = dest.with_suffix(".raw")
    download(out["images"][0]["url"], raw)
    media.save_picture(raw.read_bytes(), dest, size)
    raw.unlink()


def picture(engine: str, p: Project, s: Scene, dest: Path, seed: int, spend, cancelled, note: str = "") -> None:
    """Draw a scene. With a note and a capable engine, the current picture is corrected instead of redrawn."""
    if engine == "backdrop":
        from .backdrop import paint

        paint(f"{s.visual} {s.narration}", p.size, seed).save(dest, quality=94)
        return
    refs = catalog.IMAGES[engine].get("refs", 0)
    if engine == "pollinations":
        _pollinations(picture_prompt(p, s, note=note)[:1800], p.size, dest, seed, cancelled)
        return
    files, says = references_for(p, s, refs) if refs else ([], [])
    prompt = picture_prompt(p, s, says, note)
    current = s.take("image")
    if note.strip() and refs and current and current.engine != "backdrop":
        cast = [(c, c.take("portrait")) for c in p.cast(s)]
        cast = [(c, t) for c, t in cast if t][:refs - 1]
        files = [p.dir / current.file, *(p.dir / t.file for _, t in cast)]
        labels = _labels(p.cast(s))
        who = " ".join(f"Image {i + 2} shows how {labels[c.name]} must look." for i, (c, _) in enumerate(cast))
        prompt = (f"Change image 1 as follows: {_named(note, labels).strip().rstrip('.')}. Keep everything else in image 1 the "
                  f"same: composition, setting, light and art style. {who} No text or letters.")
    _fal_picture(engine, prompt, p.aspect, p.size, files, dest, seed, spend, cancelled)


def portrait(engine: str, p: Project, c: Character, dest: Path, seed: int, spend, cancelled, note: str = "") -> None:
    if engine == "backdrop":
        raise EngineError("Built-in backdrops cannot draw characters. Pick another picture engine.")
    size = (768, 768)
    if engine == "pollinations":
        _pollinations(portrait_prompt(p, c, note), size, dest, seed, cancelled)
        return
    current = c.take("portrait")
    files, prompt = [], portrait_prompt(p, c, note)
    if note.strip() and current and catalog.IMAGES[engine].get("refs"):
        files = [p.dir / current.file]
        prompt = f"Change image 1 as follows: {note.strip().rstrip('.')}. Keep everything else the same. No text or letters."
    elif catalog.IMAGES[engine].get("refs"):  # draw the cast in one hand
        other = next((x.take("portrait") for x in p.characters if x is not c and x.take("portrait")), None)
        if other:
            files = [p.dir / other.file]
            prompt = "Use image 1 only to match the art style. Draw a different character. " + prompt
    _fal_picture(engine, prompt, "square", (1024, 1024), files, dest, seed, spend, cancelled)


# ---------------------------------------------------------------- clips

def clip_fal(engine: str, p: Project, s: Scene, picture: Path, dest: Path, needed: float, spend, cancelled) -> float:
    e = catalog.VIDEO[engine]
    seconds = catalog.clip_length(engine, needed)
    cast = p.cast(s)
    labels = _labels(cast)
    looks = " ".join(f"{labels[c.name].capitalize()} is {c.look.rstrip('.')}." for c in cast)
    camera = catalog.CAMERAS.get(s.camera, "Slow steady camera").lower()
    prompt = (f"{_named(s.motion or 'Gentle natural movement', labels).rstrip('.')}. Camera: {camera}. "
              f"{_named(s.visual, labels).rstrip('.')}. {looks} Keep every character's face, body, colors and clothing exactly as "
              f"in the first frame, and keep the art style. One continuous shot. Nobody speaks.")
    payload = {**e["args"], "prompt": prompt,
               e["image"]: data_uri(picture), "duration": e["duration"](seconds)}
    if e["aspect"]:
        payload["aspect_ratio"] = "16:9" if p.aspect == "landscape" else "9:16"
    out = fal_paid(e["per_second"] * seconds, spend, e["endpoint"], payload, cancelled)
    if not (out.get("video") or {}).get("url"):
        raise EngineError("fal.ai returned no video.")
    download(out["video"]["url"], dest)
    return media.duration(dest)


# ---------------------------------------------------------------- voices

KOKORO_BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
KOKORO_FILES = {
    "kokoro-v1.0.int8.onnx": "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}
_kokoro = None
_kokoro_lock = threading.Lock()


def fetch_model(url: str, name: str, digest: str) -> Path:
    """Download a model once, and only accept the exact file we expect."""
    folder = config.DATA / "models"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    if not path.exists():
        fresh = folder / (name + ".new")
        download(url, fresh)
        if hashlib.sha256(fresh.read_bytes()).hexdigest() != digest:
            fresh.unlink()
            raise EngineError("A model download was damaged. Try again.")
        fresh.replace(path)
    return path


def _load_kokoro():
    global _kokoro
    if _kokoro is None:
        files = [str(fetch_model(KOKORO_BASE + name, name, digest)) for name, digest in KOKORO_FILES.items()]
        from kokoro_onnx import Kokoro

        _kokoro = Kokoro(*files)
    return _kokoro


def lines(p: Project, text: str) -> list[tuple[Character | None, str]]:
    """Split narration into spoken lines. A line starting "Ada: ..." is spoken by Ada."""
    out = []
    for row in text.splitlines():
        row = row.strip()
        if not row:
            continue
        name, colon, words = row.partition(":")
        who = next((c for c in p.characters if c.name.casefold() == name.strip().casefold()), None) if colon else None
        spoken = words.strip().strip('"“”').strip() if who else row
        if spoken:
            out.append((who, spoken))
    return out


def recording(p: Project, s: Scene) -> list[tuple[str, str]]:
    """What a recording of this scene holds: each line and its voice. When this changes, the recording is out of date."""
    return [(cast_voice(p, p.engines["voice"], who), words) for who, words in lines(p, s.narration)]


def spoken(p: Project, text: str) -> str:
    return " ".join(w for _, w in lines(p, text))


def cast_voice(p: Project, engine: str, c: Character | None) -> str:
    """The voice for a character: their own choice, or a fitting one nobody else has."""
    voices = catalog.NARRATORS[engine]
    if c is None:
        return p.narrator
    if c.voice in voices:
        return c.voice
    language = voices[p.narrator][1]
    same = [v for v, t in voices.items() if t[1] == language and v != p.narrator]
    taken = {x.voice for x in p.characters if x.voice}
    for x in p.characters:
        fits = [v for v in same if voices[v][3] == (x.kind or "man")]
        pick = next((v for v in (*fits, *same) if v not in taken), (fits or same or [p.narrator])[0])
        if x is c:
            return pick
        if not x.voice:
            taken.add(pick)
    return p.narrator


def voice(engine: str, p: Project, s: Scene, dest: Path, spend, cancelled) -> tuple[float, list[tuple[float, float, str]]]:
    """Record a scene as a wav. Returns its length and when each line is spoken."""
    script = lines(p, s.narration)
    if engine == "silent" or not script:  # leave time to read
        at, segments = 0.0, []
        for _, words in script:
            d = max(1.2, len(words) / catalog.CHARS_PER_SECOND)
            segments.append((round(at, 3), round(d, 3), words))
            at += d
        return max(3.0, at + 0.5), segments
    parts, segments, at, bought = [], [], 0.0, []
    for i, (who, words) in enumerate(script):
        if cancelled():
            raise Cancelled
        name = cast_voice(p, engine, who)
        if engine == "kokoro":
            with _kokoro_lock:
                samples, rate = _load_kokoro().create(words, voice=name, speed=p.voice_speed,
                                                      lang=catalog.NARRATORS["kokoro"][name][2])
            sound = media.resample(samples, rate)
        else:
            request = {"text": words, "voice": name, "speed": min(1.2, max(0.7, p.voice_speed))}
            # Each paid line is kept until the whole scene is recorded, so a failure later on never buys it twice.
            raw = p.dir / f"line-{s.id}-{i}-{hashlib.sha256(repr(request).encode()).hexdigest()[:16]}.mp3"
            if not raw.exists():
                out = fal_paid(catalog.voice_cost(engine, words), spend, "fal-ai/elevenlabs/tts/multilingual-v2",
                               request, cancelled, 240)
                download(out["audio"]["url"], raw)
            bought.append(raw)
            sound = media.read_audio(raw)
        peak = float(np.abs(sound).max()) or 1.0
        if i:
            parts.append(np.zeros(int(0.28 * media.RATE), np.float32))
            at += 0.28
        parts.append(sound * (0.85 / peak))
        length = len(sound) / media.RATE
        segments.append((round(at, 3), round(length, 3), words))
        at += length
    media.write_wav(dest, np.concatenate(parts))
    for raw in bought:
        raw.unlink(missing_ok=True)
    return at, segments
