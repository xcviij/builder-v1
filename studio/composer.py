"""The film's music: Claude writes it note by note, this computer plays it, and the crew checks it.

A score is plain data. Each section belongs to one or more scenes, and its tempo bends slightly so that it fits them
exactly, the way film composers work. When a scene gets longer, the music follows by itself.
"""
from __future__ import annotations

import io
import json
import re

import numpy as np
from PIL import Image, ImageDraw

from . import catalog, crew, film, sampler
from .engines import EngineError, lines
from .media import RATE, write_wav
from .render3d import SceneError
from .sampler import DRUMS, INSTRUMENTS
from .store import Project, Take

NOTES = {"c": 0, "d": 2, "e": 4, "f": 5, "g": 7, "a": 9, "b": 11}
CHORDS = {"": (0, 4, 7), "m": (0, 3, 7), "7": (0, 4, 7, 10), "m7": (0, 3, 7, 10), "maj7": (0, 4, 7, 11), "dim": (0, 3, 6), "aug": (0, 4, 8), "sus4": (0, 5, 7),
          "sus2": (0, 2, 7), "6": (0, 4, 7, 9), "m6": (0, 3, 7, 9), "add9": (0, 4, 7, 2), "m7b5": (0, 3, 6, 10), "dim7": (0, 3, 6, 9), "9": (0, 4, 7, 10, 2), "madd9": (0, 3, 7, 2), "5": (0, 7)}

SCHEMA = {"type": "object", "additionalProperties": False, "required": ["plan", "title", "sections"], "properties": {
    "plan": {"type": "string"}, "title": {"type": "string"},
    "sections": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["scene", "name", "tempo", "beats", "chords", "parts"], "properties": {
        "scene": {"type": "integer"}, "name": {"type": "string"}, "tempo": {"type": "number"}, "beats": {"type": "integer", "enum": [2, 3, 4, 6]},
        "chords": {"type": "string"},
        "parts": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["instrument", "level", "pan", "notes"], "properties": {
            "instrument": {"type": "string", "enum": [*INSTRUMENTS, "drums"]}, "level": {"type": "number"}, "pan": {"type": "number"}, "notes": {"type": "string"}}}}}}}}}

BRIEF = f"""You are the composer of an animated short film, at the level of a feature film score. You write real music, note by note. A player with recorded \
instruments performs it exactly as written.

THE FORM. A list of sections, in order. Each section begins with a scene (`scene`, counted from 1, the first one is 1) and lasts until the next section begins. A \
section can cover several scenes. Its tempo bends a little so that its bars fill its scenes exactly, so choose the number of bars to suit: \
bars = seconds x tempo / 60 / beats. The seconds are given.
- tempo in beats a minute (40 to 170). beats: quarter notes in a bar, 6 for a rolling six.
- chords: one per bar, separated by spaces, such as "Dm Bb F C/E". Two in one bar: "Gm,C7". Kinds: {', '.join(k for k in CHORDS if k)}. The number of chords is the number of bars.
- parts: each has an instrument, a level (0 to 1, normally .4 to .9), pan (-1 left to 1 right, normally within .5) and notes.

NOTES. Bars are separated by |, and every bar must add up to its beats. Write pitch:length, length in quarter notes: "D4:1 F4:.5 A4:.5 D5:2 | r:4". \
C4 is middle C, sharps are #, flats are b. r is a rest. Several at once: D3+A3+F4:4. Loudness from then on: pp p mp mf f ff, and < or > for growing or fading \
over the rest of that bar. A ~ after a length ties into the next note of the same pitch. A . after a pitch makes it short: D4.:.5. * repeats a \
whole bar unchanged: "D4:2 F4:2 | * | *".
Drums use names in place of pitches: kick:1 hat:.5 hat:.5 kick+hat:1. Names: {', '.join(DRUMS)}.
Instruments with their comfortable range: {', '.join(f"{n} {lo}-{hi}" for n, (_, lo, hi, *_) in INSTRUMENTS.items())} (60 is C4).

WHAT MAKES IT WORK
- One short theme of 4 to 8 notes that a child could hum, with a rhythm of its own. Introduce it early, bring it back changed: other instrument, slower, in minor, only its first notes, \
and complete and glowing at the end.
- The music tells what the pictures do not: what someone hopes or fears. Every section has a reason, and something changes in it.
- Three to six parts at once: a voice that leads, an inner line that moves, harmony, bass. Few instruments used well beat many. Let the sound of each film be its own: \
choose a small, unusual family of instruments that suits its place and hero.
- While people speak, leave room: long notes, few attacks, nothing high and busy. Let the melody speak in the gaps between lines and in scenes without words.
- Move the inner voices by step. Leaps go to chord notes. Notes outside the chord pass by quickly or resolve downwards. Use inversions, so that the bass sings too.
- Vary loudness: start quietly, grow to the turning point, then breathe. Silence is an instrument. Never repeat a bar pattern more than three times unchanged.
- End properly: a real cadence, then a last long note or a soft last word from the theme.

Reply with a short plan (theme, instruments, the arc) and the complete score."""


class Bad(ValueError):
    """The score cannot be played. The message says where and why."""


def pitch(text: str) -> int:
    m = re.fullmatch(r"([a-gA-G])([#b]?)(-?\d)", text)
    if not m:
        raise Bad(f'"{text}" is not a note')
    return NOTES[m[1].lower()] + {"#": 1, "b": -1, "": 0}[m[2]] + 12 * (int(m[3]) + 1)


def chord(text: str) -> tuple[set[int], int]:
    """The notes of a chord (0 is C), and its bass."""
    m = re.fullmatch(r"([A-G])([#b]?)([a-z0-9]*?)(?:/([A-G])([#b]?))?", text)
    if not m or m[3] not in CHORDS:
        raise Bad(f'"{text}" is not a chord I know')
    root = (NOTES[m[1].lower()] + {"#": 1, "b": -1, "": 0}[m[2]]) % 12
    bass = (NOTES[m[4].lower()] + {"#": 1, "b": -1, "": 0}[m[5] or ""]) % 12 if m[4] else root
    return {(root + x) % 12 for x in CHORDS[m[3]]} | {bass}, bass


LOUD = {"pp": .3, "p": .42, "mp": .54, "mf": .66, "f": .8, "ff": .94}


def read_part(notes: str, beats: int, bars: int, where: str, drums: bool = False) -> list[tuple[float, float, list[int], float, bool]]:
    """(start, length, keys, loudness, short) in beats."""
    out, level, bar_texts = [], .6, []
    for text in notes.strip().strip("|").split("|"):
        text = text.strip()
        bar_texts.append(bar_texts[-1] if text == "*" and bar_texts else text)
    if len(bar_texts) != bars:
        raise Bad(f"{where} has {len(bar_texts)} bars of notes, but there are {bars} chords, so {bars} bars")
    held: dict[int, int] = {}  # tied note -> where it is in out
    for b, text in enumerate(bar_texts):
        at, slope, row = 0.0, 0, []
        for word in text.split():
            if word in LOUD:
                level = LOUD[word]
            elif word in "<>":
                slope = 1 if word == "<" else -1
            else:
                m = re.fullmatch(r"([^:]+):(\d*\.?\d+)(~?)", word)
                if not m:
                    raise Bad(f'{where}, bar {b + 1}: "{word}" is not a note with a length')
                length, names = float(m[2]), m[1].split("+")
                if m[1] != "r":
                    short = names[-1].endswith(".")
                    try:
                        keys = [DRUMS[x.rstrip(".")] if drums else pitch(x.rstrip(".")) for x in names]
                    except KeyError as e:
                        raise Bad(f"{where}, bar {b + 1}: there is no drum called {e}") from e
                    except Bad as e:
                        raise Bad(f"{where}, bar {b + 1}: {e}") from e
                    fresh = []
                    for k in keys:
                        if k in held and abs(out[held[k]][0] + out[held[k]][1] - b * beats - at) < 1e-6:
                            s, d, *rest = out[held[k]]
                            out[held[k]] = (s, d + length, *rest)
                            if not m[3]:
                                held.pop(k)
                        else:
                            fresh.append(k)
                    if fresh:
                        for k in fresh:
                            row.append(len(out))
                            if m[3]:
                                held[k] = len(out)
                            out.append((b * beats + at, length, [k], level, short))
                at += length
        if abs(at - beats) > .02:
            raise Bad(f"{where}, bar {b + 1} adds up to {at:g} beats instead of {beats}")
        for i in row:
            if slope:
                s, d, k, v, short = out[i]
                out[i] = (s, d, k, float(np.clip(v + slope * .22 * (s - b * beats) / beats, .2, 1)), short)
        level = float(np.clip(level + slope * .16, .25, .95))
    return out


def check(data: dict, scenes: int) -> dict:
    """Read the whole score, so that every mistake is found at once."""
    wrong, last = [], 0
    if not data.get("sections"):
        raise Bad("there are no sections")
    for i, s in enumerate(data["sections"]):
        name = f'section {i + 1} ("{s["name"]}")'
        if i == 0:
            s["scene"] = 1
        if not (last < s["scene"] <= scenes):
            wrong.append(f"{name} begins with scene {s['scene']}, but sections go up in order and there are {scenes} scenes")
        last, s["tempo"] = s["scene"], float(np.clip(s["tempo"], 40, 170))
        bars = s["chords"].split()
        if not bars or not s["parts"]:
            wrong.append(f"{name} is empty")
        for c in bars:
            for x in c.split(","):
                try:
                    chord(x)
                except Bad as e:
                    wrong.append(f"{name}: {e}")
        for part in s["parts"]:
            try:
                read_part(part["notes"], s["beats"], len(bars), f"{name}, {part['instrument']}", part["instrument"] == "drums")
            except Bad as e:
                wrong.append(str(e))
    if wrong:
        raise Bad("; ".join(wrong[:12]))
    return data


# ---------------------------------------------------------------- the film's timing

def timing(p: Project) -> tuple[list[float], list[tuple[float, float]]]:
    """When each scene begins (and the film ends), and when somebody speaks."""
    starts, talk, at = [], [], 0.0
    for s in p.scenes:
        starts.append(at)
        v = s.take("voice")
        if v and v.file:
            talk += [(at + film.lead(p, s) + a, at + film.lead(p, s) + a + d) for a, d, _ in v.segments or [(0.0, v.duration, "")]]
        at += film.scene_seconds(p, s)
    return [*starts, at], talk


def placed(data: dict, starts: list[float]) -> list[dict]:
    """Sections with their real time: where they start, how long a beat lasts, and their notes in seconds."""
    out, n = [], len(starts) - 1
    sections = [s for s in data["sections"] if s["scene"] <= n]
    for i, s in enumerate(sections):
        a = starts[s["scene"] - 1]
        b = starts[sections[i + 1]["scene"] - 1] if i + 1 < len(sections) else starts[-1]
        chords = s["chords"].split()
        beat, bars = (b - a) / (len(chords) * s["beats"]), len(chords)
        want = 60 / s["tempo"]
        while beat > want * 1.45 and bars < 400:  # the film grew a lot: play it again rather than crawl
            bars += len(chords)
            beat = (b - a) / (bars * s["beats"])
        while beat < want * .62 and bars > 2:  # it shrank a lot: leave out bars from the end
            bars -= 1
            beat = (b - a) / (bars * s["beats"])
        parts = []
        for part in s["parts"]:
            once = read_part(part["notes"], s["beats"], len(chords), "", part["instrument"] == "drums")
            notes = [(t + r * len(chords) * s["beats"], d, k, v, short) for r in range(-(-bars // len(chords))) for t, d, k, v, short in once if t + r * len(chords) * s["beats"] < bars * s["beats"] - 1e-6]
            parts.append({**part, "notes": notes})
        out.append({**s, "start": a, "end": b, "beat": beat, "bars": bars, "chords": [chords[j % len(chords)] for j in range(bars)], "parts": parts})
    return out


def perform(data: dict, starts: list[float], book=None, only: str = "") -> np.ndarray:
    """Play the score. Stereo, for the whole film."""
    total = int(starts[-1] * RATE)
    dry = np.zeros((total + RATE * 5, 2), np.float32)
    rng = np.random.default_rng(3)
    for si, s in enumerate(placed(data, starts)):
        for pi, part in enumerate(s["parts"]):
            if only and part["instrument"] != only:
                continue
            name = part["instrument"]
            own, holds = np.zeros((int((s["end"] - s["start"] + 6) * RATE), 2), np.float32), name != "drums" and INSTRUMENTS[name][5]
            for i, (t, d, keys, loud, short) in enumerate(part["notes"]):
                strong = 1.06 if t % s["beats"] < .01 else 1.0 if t % 1 < .01 else .93
                when = t * s["beat"] + rng.normal(0, .006) + (.0 if name == "drums" else .004 * pi)
                held = d * s["beat"] * (.45 if short else 1.02 if holds else 1.0)
                for k in keys:
                    y = sampler.play(name, k, float(np.clip(loud * strong * rng.uniform(.94, 1.04), .05, 1)), held, book, i)
                    if holds and held > 1.2:  # long notes breathe
                        env = np.arange(len(y)) / RATE / held
                        y = y * (.82 + .26 * np.sin(np.pi * np.clip(env, 0, 1)) ** .8)[:, None]
                    j = max(0, int(when * RATE))
                    y = y[:max(0, len(own) - j)]
                    own[j:j + len(y)] += y
            loudest = np.sqrt(np.mean(np.sort(np.abs(own[:, 0] + own[:, 1]))[-max(1, len(own) // 5):] ** 2)) + 1e-9
            usual = float(np.mean([v for _, _, _, v, _ in part["notes"]] or [.6]))
            gain = np.clip(part["level"], 0, 1) * .16 / loudest * (usual / .6) ** 1.3
            pan = np.clip(part["pan"], -1, 1) * .7
            own = own * gain * np.array([min(1, 1 - pan), min(1, 1 + pan)], np.float32)
            j = int(s["start"] * RATE)
            own = own[:len(dry) - j]
            dry[j:j + len(own)] += own
    wet = sampler.hall(dry, 2.3, .3)[:total]
    fade = min(total, int(1.4 * RATE))
    if total:
        wet[-fade:] *= np.linspace(1, 0, fade)[:, None] ** 1.4
    return wet / max(1e-6, float(np.abs(wet).max())) * .9


# ---------------------------------------------------------------- what can be measured

def measure(data: dict, starts: list[float], talk: list[tuple[float, float]]) -> tuple[list[str], list[str]]:
    """Certain faults, and neutral facts."""
    faults, facts, lead, sounding = [], [], [], np.zeros(int(starts[-1] * 10) + 1)
    for i, s in enumerate(placed(data, starts)):
        where = f'section {i + 1} ("{s["name"]}")'
        real = 60 / s["beat"]
        facts.append(f'{where} runs {s["start"]:.1f} to {s["end"]:.1f} s at {real:.0f} beats a minute')
        if not .78 < real / s["tempo"] < 1.28:
            better = max(1, round((s["end"] - s["start"]) * s["tempo"] / 60 / s["beats"]))
            faults.append(f'{where} is played at {real:.0f} instead of {s["tempo"]:.0f} beats a minute to fit its {s["end"] - s["start"]:.1f} seconds. Write about {better} bars instead of {len(s["chords"])}')
        clash = strong = busy = 0
        for part in s["parts"]:
            if part["instrument"] == "drums":
                continue
            lo, hi = INSTRUMENTS[part["instrument"]][1:3]
            keys = [k for n in part["notes"] for k in n[2]]
            if keys and (min(keys) < lo - 3 or max(keys) > hi + 3):
                faults.append(f"{where}: the {part['instrument']} plays outside its range ({min(keys)} to {max(keys)}, comfortable is {lo} to {hi})")
            for t, d, ks, _, _ in part["notes"]:
                a, b = s["start"] + t * s["beat"], s["start"] + (t + d) * s["beat"]
                sounding[int(a * 10):int(b * 10) + 4] += 1
                within = chord((c := s["chords"][min(len(s["chords"]) - 1, int(t // s["beats"]))].split(","))[min(len(c) - 1, int((t % s["beats"]) / s["beats"] * len(c)))])[0]
                if d >= 1 and t % 1 < .01:
                    for k in ks:
                        strong += 1
                        clash += k % 12 not in within and any((k - x) % 12 in (1, 11) for x in within)
                if d * s["beat"] < .3 and any(x < a < y for x, y in talk):
                    busy += 1
        if strong and clash / strong > .12:
            faults.append(f"{where}: {clash} of {strong} long notes rub against their chord by a semitone")
        spoken = sum(max(0, min(y, s["end"]) - max(x, s["start"])) for x, y in talk)
        if spoken > 1.5 and busy / spoken > 4.5:
            faults.append(f"{where}: {busy / spoken:.1f} quick notes a second while people speak, which hides the words")
        first = next((x for x in s["parts"] if x["instrument"] != "drums"), None)
        if first:
            lead.append([n[2][-1] for n in first["notes"]])
    steps = [[b - a for a, b in zip(x, x[1:])] for x in lead]
    theme = next((x[:4] for x in steps if len(x) >= 4), None)
    if theme and len(steps) > 1:
        shape = [np.sign(x) for x in theme]
        back = sum(any([np.sign(z) for z in x[i:i + 4]] == shape for i in range(len(x) - 3)) for x in steps)
        facts.append(f"the shape of the opening melody appears in {back} of {len(steps)} sections")
        if back < 2:
            faults.append("the opening melody never comes back in the leading part of another section")
    quiet = longest = 0
    for x in sounding[:-15]:
        quiet = quiet + 1 if x == 0 else 0
        longest = max(longest, quiet)
    if longest > 60:
        faults.append(f"there is a gap of {longest / 10:.0f} seconds without any music")
    return faults, facts


def picture(data: dict, starts: list[float], talk: list[tuple[float, float]], wide: int = 1400, high: int = 520) -> bytes:
    """The notes as a drawing: time runs to the right, pitch upwards, one color for each instrument."""
    img = Image.new("RGB", (wide, high), "#15171c")
    d, X = ImageDraw.Draw(img), lambda t: 8 + t / starts[-1] * (wide - 16)
    names = list(dict.fromkeys(p["instrument"] for s in data["sections"] for p in s["parts"]))
    colors = ["#ffb454", "#7fd1b9", "#8ab4ff", "#f28b9b", "#c3a6ff", "#e6d96a", "#8fd17f", "#ff9ed1", "#9aa7b8", "#d9a07a"]
    for a, b in talk:
        d.rectangle([X(a), 26, X(b), high - 26], fill="#1f232b")
    keys = [k for s in data["sections"] for p in s["parts"] if p["instrument"] != "drums" for n in read_part(p["notes"], s["beats"], len(s["chords"].split()), "") for k in n[2]] or [60]
    lo, hi = min(keys) - 2, max(keys) + 2
    for i, t in enumerate(starts[:-1]):
        d.line([X(t), 26, X(t), high - 26], fill="#3a404c")
        d.text((X(t) + 4, high - 22), f"Scene {i + 1}", fill="#8d95a3")
    for s in placed(data, starts):
        for part in s["parts"]:
            c = colors[names.index(part["instrument"]) % len(colors)]
            for t, length, ks, loud, _ in part["notes"]:
                for k in ks:
                    a, b = X(s["start"] + t * s["beat"]), X(s["start"] + (t + length) * s["beat"])
                    y = high - 32 if part["instrument"] == "drums" else high - 40 - (k - lo) / (hi - lo) * (high - 80)
                    r, g, bl = (int(c[j:j + 2], 16) for j in (1, 3, 5))
                    f = .45 + .55 * loud
                    d.rounded_rectangle([a, y - 3, max(a + 2, b - 1.5), y + 3], 2, fill=(int(r * f), int(g * f), int(bl * f)))
    x = 10
    for i, n in enumerate(names):
        d.rectangle([x, 9, x + 10, 19], fill=colors[i % len(colors)])
        d.text((x + 15, 8), n, fill="#d8dce3")
        x += 26 + 7 * len(n)
    out = io.BytesIO()
    img.save(out, "JPEG", quality=90)
    return out.getvalue()


# ---------------------------------------------------------------- Claude

def _parse(scenes: int):
    def parse(d: dict) -> str:
        return json.dumps({k: d[k] for k in ("title", "sections")}, ensure_ascii=False, indent=1)
    return parse


def _load(code: str, scenes: int) -> dict:
    try:
        return check(json.loads(code), scenes)
    except (Bad, KeyError, TypeError, ValueError) as e:
        raise SceneError(str(e)) from e


def _save(p: Project, code: str, take: Take) -> None:
    data, (starts, talk) = _load(code, len(p.scenes)), timing(p)
    faults, facts = measure(data, starts, talk)
    write_wav(p.dir / take.file, perform(data, starts, sampler.font()))
    (p.dir / take.file).with_suffix(".jpg").write_bytes(picture(data, starts, talk))
    (p.dir / take.file).with_suffix(".json").write_text(json.dumps({"score": data, "faults": faults, "facts": facts, "starts": starts}, ensure_ascii=False), encoding="utf-8")
    take.duration = round(starts[-1], 2)


def compose(p: Project, take: Take, spend, cancelled, note: str = "") -> None:
    starts, talk = timing(p)
    rows = []
    for i, s in enumerate(p.scenes):
        mood = p.chapters[s.chapter].mood if s.chapter < len(p.chapters) else p.mood
        words = [f"{a - starts[i]:.1f}-{b - starts[i]:.1f}" for a, b in talk if starts[i] <= a < starts[i + 1]]
        rows.append(f"Scene {i + 1}, {starts[i]:.1f} to {starts[i + 1]:.1f} s ({starts[i + 1] - starts[i]:.1f} seconds), mood {mood}: {s.visual} "
                    + " ".join(f"{who.name if who else 'Narrator'}: \"{t}\"" for who, t in lines(p, s.narration)) + (f" Speech at {', '.join(words)} s of the scene." if words else ""))
    wish = " ".join(x for x in (p.score.wish.strip(), note.strip()) if x)
    brief = (f"The film: {p.title}. {catalog.TONES.get(p.tone, '')} tone, for {catalog.AUDIENCES.get(p.audience, 'everyone').lower()}. It lasts {starts[-1]:.1f} seconds.\n"
             + "\n".join(rows) + (f"\nThe person making the film wants: {wish}" if wish else ""))
    content, now = [{"type": "text", "text": brief}], p.score.model
    if note.strip() and now and (old := p.dir / now.file).with_suffix(".json").exists():
        content.append({"type": "text", "text": f"This is the current score:\n{json.dumps(json.loads(old.with_suffix('.json').read_text(encoding='utf-8'))['score'], ensure_ascii=False)}\n\n"
                                                f"Make it again with this change, and keep the rest: {note.strip()}"})

    def show(code: str) -> crew.Shown:
        data = _load(code, len(p.scenes))
        faults, facts = measure(data, starts, talk)
        return crew.Shown([("The notes over time. Darker columns are speech", picture(data, starts, talk))], faults, facts, "The score:\n" + code)
    log = crew.Log(p.dir, "score:score", "music")
    made = crew.Work("music", "the music", BRIEF, content, show, spend, cancelled, log, p.care, brief, parse=_parse(len(p.scenes)), schema=SCHEMA).run()
    if cancelled():
        raise EngineError("Stopped.")
    _save(p, made.code, take)
    take.issues, take.good = [f"{x.where}: {x.seen}" for x in made.left], made.good


def own_score(p: Project, code: str, take: Take) -> None:
    try:
        _save(p, code, take)
    except SceneError as e:
        raise EngineError(f"That score cannot be played: {e}") from e


def music(p: Project) -> np.ndarray | None:
    """The score, played for the film as it is timed now. None if there is no score."""
    take = p.score.model
    path = (p.dir / take.file).with_suffix(".json") if take else None
    if not path or not path.exists():
        return None
    data = json.loads(path.read_text(encoding="utf-8"))
    starts, talk = timing(p)
    return perform(data["score"], starts, sampler.font())
