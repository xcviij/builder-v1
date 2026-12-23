"""The things that make words, pictures, clips and voices.

Each paid call goes through `Spend.reserve` first, so a project can never go
over the limit its owner agreed to.
"""
from __future__ import annotations

import base64
import hashlib
import json
import re
import threading
import time
from pathlib import Path
from urllib.parse import quote

import requests
from pydantic import BaseModel, Field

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
        raise EngineError(f"Could not reach fal.ai ({type(e).__name__}).") from e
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
    r = requests.get(job["response_url"], headers=headers, timeout=60)
    _fal_check(r)
    return r.json()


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
    try:
        with requests.get(url, stream=True, timeout=120) as r:
            r.raise_for_status()
            with open(tmp, "wb") as f:
                for chunk in r.iter_content(1 << 18):
                    f.write(chunk)
    except requests.RequestException as e:
        tmp.unlink(missing_ok=True)
        raise EngineError(f"A finished file could not be downloaded ({type(e).__name__}).") from e
    tmp.replace(dest)


def data_uri(path: Path) -> str:
    return "data:image/jpeg;base64," + base64.b64encode(path.read_bytes()).decode()


# ---------------------------------------------------------------- writers

MOODS = ["calm", "adventurous", "mysterious", "joyful", "sad", "tense"]
ATMOSPHERES = ["none", "snow", "rain", "dust", "embers", "fireflies"]


class ScriptScene(BaseModel):
    narration: str
    visual: str
    motion: str = ""
    atmosphere: str = "none"
    characters: list[str] = Field(default_factory=list)


class Script(BaseModel):
    title: str
    mood: str = "calm"
    characters: list[Character] = Field(default_factory=list)
    scenes: list[ScriptScene]


SCRIPT_SCHEMA = {
    "type": "object", "additionalProperties": False,
    "required": ["title", "mood", "characters", "scenes"],
    "properties": {
        "title": {"type": "string"},
        "mood": {"type": "string", "enum": MOODS},
        "characters": {"type": "array", "items": {
            "type": "object", "additionalProperties": False, "required": ["name", "look"],
            "properties": {"name": {"type": "string"}, "look": {"type": "string"}}}},
        "scenes": {"type": "array", "items": {
            "type": "object", "additionalProperties": False,
            "required": ["narration", "visual", "motion", "atmosphere", "characters"],
            "properties": {
                "narration": {"type": "string"}, "visual": {"type": "string"}, "motion": {"type": "string"},
                "atmosphere": {"type": "string", "enum": ATMOSPHERES},
                "characters": {"type": "array", "items": {"type": "string"}}}}},
    },
}


def split_text(text: str, n: int) -> list[str]:
    """Split someone's own words into at most n balanced chunks, at sentence ends."""
    sentences = [s.strip() for s in re.split(r"(?<=[.!?…。！？])[\"'”’]?\s+|\n+", text) if s.strip()]
    n = max(1, min(n, len(sentences)))
    target = sum(map(len, sentences)) / n
    chunks: list[list[str]] = [[]]
    used = 0
    for i, s in enumerate(sentences):
        left = len(sentences) - i
        full = chunks[-1] and used + len(s) / 2 > target * len(chunks)
        must = chunks[-1] and left <= n - len(chunks)
        if len(chunks) < n and (full or must):
            chunks.append([])
        chunks[-1].append(s)
        used += len(s)
    return [" ".join(c) for c in chunks]


def scenes_for(p: Project) -> int:
    """Someone's own words decide the running time; an idea uses the chosen length."""
    if p.verbatim:
        by_length = round(len(p.idea) / (catalog.CHARS_PER_SECOND * catalog.speech_seconds(p.length)))
        return len(split_text(p.idea, max(1, min(by_length, 24))))
    return catalog.LENGTHS[p.length]


def _brief(p: Project) -> tuple[str, str, list[str]]:
    n = scenes_for(p)
    language = catalog.NARRATORS[p.engines["voice"]][p.narrator][1]
    chunks = split_text(p.idea, n) if p.verbatim else []
    words = round(catalog.speech_seconds(p.length) * 2.5)
    system = f"""You write and direct short narrated films. Reply with one JSON object only:
{{"title": str, "mood": one of {MOODS}, "characters": [{{"name": str, "look": str}}],
"scenes": [{{"narration": str, "visual": str, "motion": str, "atmosphere": one of {ATMOSPHERES}, "characters": [names]}}]}}

- title: at most five words.
- characters: only recurring ones. "look" is one precise sentence an illustrator could match every time: species or age, build, hair or fur, clothing, colors.
- narration: what the listener hears, in {language}. Concrete and specific, with a clear beginning, a turn and a satisfying ending. No scene numbers or stage directions.
- visual: one picture, in English. Name the subject, what they are doing, the place, the light and the framing. Never ask for text, captions or logos. Vary the framing between scenes.
- motion: in English, what moves during the shot and one camera move.
- atmosphere: particles that suit the place, otherwise "none"."""
    if chunks:
        listing = "\n".join(f"{i + 1}. {c}" for i, c in enumerate(chunks))
        user = (f"The narration is already written and must not change. Direct exactly {len(chunks)} scenes, "
                f"one for each numbered part, in order:\n\n{listing}")
    else:
        user = (f"Make a film of exactly {n} scenes, with about {words} words of narration in each scene "
                f"({words + 4} at most), from this idea:\n\n{p.idea}")
    return system, user, chunks


def _parse(raw: str) -> Script:
    start, end = raw.find("{"), raw.rfind("}")
    if start < 0 or end < start:
        raise ValueError("no JSON object")
    script = Script.model_validate(json.loads(raw[start:end + 1], strict=False))
    script.scenes = [s for s in script.scenes if s.visual.strip()][:24]
    if not script.scenes:
        raise ValueError("no scenes")
    return script


def _finish(p: Project, script: Script, chunks: list[str]) -> Script:
    if chunks:
        if len(script.scenes) < len(chunks):
            raise ValueError("a scene is missing")
        script.scenes = script.scenes[:len(chunks)]
        for scene, words in zip(script.scenes, chunks):
            scene.narration = words
    script.mood = script.mood if script.mood in MOODS else "calm"
    for s in script.scenes:
        s.atmosphere = s.atmosphere if s.atmosphere in ATMOSPHERES else "none"
    return script


def _daily_limit(r: requests.Response) -> None:
    """Pollinations' daily cap won't clear by waiting a few seconds, so stop at once."""
    if r.status_code == 402 and "a day" in r.text:
        hours = re.search(r"in (\d+ (?:hours?|minutes?))", r.text)
        raise EngineError("The free Pollinations limit for today is used up on your network"
                          + (f". It resets in {hours[1]}" if hours else ""))


def write_pollinations(p: Project, spend, cancelled) -> Script:
    system, user, chunks = _brief(p)
    last = "no reply"
    for attempt in range(4):
        if cancelled():
            raise Cancelled
        try:
            r = requests.post("https://text.pollinations.ai/openai", timeout=120, json={
                "model": "openai", "response_format": {"type": "json_object"},
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]})
            if r.ok:
                return _finish(p, _parse(r.json()["choices"][0]["message"]["content"] or ""), chunks)
            _daily_limit(r)
            last = f"HTTP {r.status_code}"
        except (requests.RequestException, ValueError, KeyError, IndexError, TypeError) as e:
            last = type(e).__name__  # ValidationError and JSONDecodeError are ValueErrors
        wait(3 + attempt * 6, cancelled)
    raise EngineError(f"The free writer is not answering right now ({last}). Try again shortly")


def write_claude(p: Project, spend, cancelled) -> Script:
    import anthropic

    system, user, chunks = _brief(p)
    flat = catalog.WRITERS["claude"]["flat"]
    spend.reserve(flat)
    key = config.get_key("anthropic")
    try:
        client = anthropic.Anthropic(api_key=key) if key else anthropic.Anthropic()
        with client.beta.messages.stream(
            model="claude-opus-5-6",
            max_tokens=32000,
            system=system,
            messages=[{"role": "user", "content": user}],
            output_config={"effort": "medium", "format": {"type": "json_schema", "schema": SCRIPT_SCHEMA}},
            # If a safety classifier declines, another Claude model gets one try.
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        ) as stream:
            reply = stream.get_final_message()
    except anthropic.AuthenticationError as e:
        spend.adjust(-flat)
        raise EngineError("Anthropic did not accept the API key. Check it in Settings.", fatal=True) from e
    except anthropic.RateLimitError as e:
        spend.adjust(-flat)
        raise EngineError("Anthropic's rate limit was reached. Wait a minute and continue.") from e
    except anthropic.APIStatusError as e:
        spend.adjust(-flat)
        raise EngineError(f"Anthropic: {e.message}"[:300]) from e
    except anthropic.APIConnectionError as e:
        raise EngineError("Could not reach Anthropic.") from e
    except (anthropic.AnthropicError, TypeError) as e:  # raised when no credentials resolve
        spend.adjust(-flat)
        raise EngineError("Add an Anthropic key in Settings to use this writer.", fatal=True) from e
    used = (reply.usage.input_tokens * 4 + reply.usage.output_tokens * 20) / 1e6
    spend.adjust(used - flat)
    if reply.stop_reason == "refusal":
        raise EngineError("Claude declined to write this story. Try rewording the idea.")
    if reply.stop_reason != "end_turn":
        raise EngineError(f"Claude could not finish the script ({reply.stop_reason}). Try again.")
    text = next((b.text for b in reversed(reply.content) if b.type == "text"), "")
    try:
        return _finish(p, _parse(text), chunks)
    except ValueError as e:
        raise EngineError("Claude's script came back incomplete. Try again.") from e


def write_basic(p: Project, spend=None, cancelled=None) -> Script:
    """No AI: the text itself becomes the narration and the picture descriptions."""
    n = scenes_for(p)
    parts = split_text(p.idea, n)
    words = re.findall(r"[^\W\d_][\w'’-]*", p.idea)
    title = " ".join(words[:5]) or "Untitled"
    title = title[0].upper() + title[1:]
    shots = ["wide establishing shot", "medium shot", "close-up", "low angle", "over the shoulder", "distant view"]
    return Script(title=title, scenes=[
        ScriptScene(narration=t, visual=f"{shots[i % len(shots)]}: {t}", motion="slow push in, gentle movement",
                    atmosphere=next((a for k, a in (("snow", "snow"), ("rain", "rain"), ("storm", "rain"),
                                                    ("fire", "embers"), ("night", "fireflies")) if k in t.lower()),
                                    "dust"))
        for i, t in enumerate(parts)])


WRITE = {"pollinations-text": write_pollinations, "claude": write_claude, "basic": write_basic}


# ---------------------------------------------------------------- pictures

def wait(seconds: float, cancelled) -> None:
    end = time.time() + seconds
    while time.time() < end:
        if cancelled():
            raise Cancelled
        time.sleep(min(0.5, max(0.0, end - time.time())))


def picture_prompt(p: Project, s: Scene) -> str:
    cast = [f"{c.name}: {c.look}" for c in p.characters if c.name in s.characters]
    parts = [catalog.STYLES[p.style][1], s.visual, *cast, "no text, no lettering"]
    return ". ".join(x.strip().rstrip(".") for x in parts if x.strip()) + "."


_pollinations_lock = threading.Lock()  # the free limit is per network, so go one at a time


def image_pollinations(p: Project, s: Scene, dest: Path, seed: int, spend, cancelled, reference) -> None:
    w, h = p.size
    url = (f"https://image.pollinations.ai/prompt/{quote(picture_prompt(p, s)[:1500], safe='')}"
           f"?width={w}&height={h}&seed={seed}")
    while not _pollinations_lock.acquire(timeout=0.5):
        if cancelled():
            raise Cancelled
    try:
        last = ""
        for _ in range(8):
            if cancelled():
                raise Cancelled
            try:
                r = requests.get(url, timeout=120)
            except requests.RequestException as e:
                last = type(e).__name__
                wait(5, cancelled)
                continue
            if r.ok and r.headers.get("content-type", "").startswith("image/"):
                media.save_picture(r.content, dest, p.size)
                return
            _daily_limit(r)
            last = f"HTTP {r.status_code}"
            hint = re.search(r"Retry after (\d+)s", r.text)
            wait(int(hint.group(1)) + 1 if hint else 10, cancelled)
        raise EngineError(f"Pollinations is not answering right now ({last})")
    finally:
        _pollinations_lock.release()


def image_backdrop(p, s, dest, seed, spend, cancelled, reference) -> None:
    from .backdrop import paint

    paint(f"{s.visual} {s.narration}", p.size, seed).save(dest, quality=94)


def image_fal(engine: str):
    def run(p: Project, s: Scene, dest: Path, seed: int, spend, cancelled, reference: Path | None) -> None:
        w, h = p.size
        prompt = picture_prompt(p, s)
        if engine == "nano-banana":
            endpoint = "fal-ai/nano-banana"
            payload = {"prompt": prompt, "aspect_ratio": "16:9" if w > h else "9:16", "output_format": "jpeg", "seed": seed}
            if reference:
                endpoint += "/edit"
                payload["image_urls"] = [data_uri(reference)]
                payload["prompt"] = ("Draw a completely new scene. Keep the characters' faces, clothing and the art style "
                                     f"exactly as in the reference picture, with new framing and setting. {prompt}")
        else:
            endpoint = {"flux-schnell": "fal-ai/flux/schnell", "flux-2": "fal-ai/flux-2"}[engine]
            payload = {"prompt": prompt, "image_size": {"width": w, "height": h}, "output_format": "jpeg", "seed": seed}
        out = fal_paid(catalog.image_cost(engine), spend, endpoint, payload, cancelled, 240)
        if not out.get("images"):
            raise EngineError("fal.ai returned no picture.")
        if any(out.get("has_nsfw_concepts") or []):
            raise EngineError("The safety filter blanked this picture. Try rewording the scene.")
        raw = dest.with_suffix(".raw")
        download(out["images"][0]["url"], raw)
        media.save_picture(raw.read_bytes(), dest, p.size)
        raw.unlink()
    return run


IMAGE = {"pollinations": image_pollinations, "backdrop": image_backdrop,
         **{e: image_fal(e) for e in ("flux-schnell", "flux-2", "nano-banana")}}


# ---------------------------------------------------------------- clips

def clip_fal(engine: str, p: Project, s: Scene, picture: Path, dest: Path, needed: float, spend, cancelled) -> float:
    e = catalog.VIDEO[engine]
    seconds = catalog.clip_length(engine, needed)
    payload = {**e["args"], "prompt": f"{s.motion or 'Gentle natural movement'}. {s.visual}",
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


def _load_kokoro():
    global _kokoro
    if _kokoro is None:
        folder = config.DATA / "models"
        folder.mkdir(parents=True, exist_ok=True)
        for name, digest in KOKORO_FILES.items():
            path = folder / name
            if not path.exists():
                fresh = folder / (name + ".new")
                download(KOKORO_BASE + name, fresh)
                if hashlib.sha256(fresh.read_bytes()).hexdigest() != digest:
                    fresh.unlink()
                    raise EngineError("The voice model download was damaged. Try again.")
                fresh.replace(path)
        from kokoro_onnx import Kokoro

        _kokoro = Kokoro(*(str(folder / n) for n in KOKORO_FILES))
    return _kokoro


def voice(engine: str, p: Project, s: Scene, dest: Path, spend, cancelled) -> float:
    """Write narration as a wav and return its length. Silent scenes get reading time."""
    text = s.narration.strip()
    if engine == "silent" or not text:
        return max(3.0, len(text) / catalog.CHARS_PER_SECOND + 0.5)
    if engine == "kokoro":
        with _kokoro_lock:
            samples, rate = _load_kokoro().create(text, voice=p.narrator, speed=1.0,
                                                  lang=catalog.NARRATORS["kokoro"][p.narrator][2])
        media.write_wav(dest, media.resample(samples, rate))
    else:
        out = fal_paid(catalog.voice_cost(engine, text), spend, "fal-ai/elevenlabs/tts/multilingual-v2",
                       {"text": text, "voice": p.narrator}, cancelled, 240)
        raw = dest.with_suffix(".mp3")
        download(out["audio"]["url"], raw)
        media.write_wav(dest, media.read_audio(raw))
    return len(media.read_wav(dest)) / media.RATE
