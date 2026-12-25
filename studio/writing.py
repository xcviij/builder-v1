"""Scriptwriting in two passes: first the cast, places and chapters, then the scenes.

Planning first is what keeps characters steady: every later scene is written
against one fixed description of each person and place. Long films are written a
few scenes at a time, with the story so far, and saved as they go.
"""
from __future__ import annotations

import json
import math
import re

import requests

from . import catalog, config
from .engines import Cancelled, EngineError, daily_limit, wait
from .store import Chapter, Character, Place, Project, Scene, new_id

BATCH = 8  # scenes per request
READABLE = 9000  # characters of the person's text that fit in a free request


def _obj(**props) -> dict:
    return {"type": "object", "additionalProperties": False, "required": list(props), "properties": props}


_text = {"type": "string"}


def _list(item: dict) -> dict:
    return {"type": "array", "items": item}


def _one_of(values) -> dict:
    return {"type": "string", "enum": list(values)}


PLAN_SCHEMA = _obj(
    title=_text,
    characters=_list(_obj(name=_text, noun=_text, look=_text, kind=_one_of(["man", "woman", "child"]))),
    places=_list(_obj(name=_text, look=_text)),
    chapters=_list(_obj(title=_text, mood=_one_of(catalog.MOODS), summary=_text)))

SCENES_SCHEMA = _obj(scenes=_list(_obj(
    narration=_text, visual=_text, characters=_list(_text), place=_text, shot=_one_of(catalog.SHOTS),
    camera=_one_of(catalog.CAMERAS), motion=_text, atmosphere=_one_of(catalog.ATMOSPHERES),
    ambience=_one_of(catalog.AMBIENCES))))


# ---------------------------------------------------------------- how long, how many

def split_text(text: str, n: int) -> list[str]:
    """Split someone's own words into at most n balanced chunks, at sentence ends."""
    # Break after a sentence, with any closing quote, but not before "... she said". Line breaks survive,
    # because a new line is what starts a character's spoken line.
    parts = re.split(r"((?:(?<=[.!?…。！？])|(?<=[.!?…。！？][\"'”’]))[ \t]+(?![a-z])|\s*\n\s*)", text.strip())
    sentences, gaps = parts[::2], ["", *("\n" if "\n" in g else " " for g in parts[1::2])]
    pieces = [(g, s) for g, s in zip(gaps, sentences) if s]
    n = max(1, min(n, len(pieces)))
    target = sum(len(s) for _, s in pieces) / n
    chunks, used = [""], 0
    for i, (gap, s) in enumerate(pieces):
        full = chunks[-1] and used + len(s) / 2 > target * len(chunks)
        must = chunks[-1] and len(pieces) - i <= n - len(chunks)
        if len(chunks) < n and (full or must):
            chunks.append("")
        chunks[-1] += (gap if chunks[-1] else "") + s
        used += len(s)
    return chunks


def own_words(p: Project) -> list[str]:
    """A pasted story, cut into scenes at the chosen pace."""
    per_scene = catalog.CHARS_PER_SECOND * p.voice_speed * (catalog.PACES[p.pace][1] - catalog.PAUSE)
    return split_text(p.idea, max(1, min(math.ceil(len(p.idea) / per_scene), catalog.MAX_SCENES)))


def shape(p: Project) -> tuple[int, float]:
    """How many scenes this film will have, and how long each is on average."""
    if p.verbatim:
        parts = own_words(p)
        speech = len(p.idea) / (catalog.CHARS_PER_SECOND * p.voice_speed)
        return len(parts), speech / len(parts) + catalog.PAUSE
    n = catalog.scene_count(p.length, p.pace)
    return n, p.length / n


def words_per_scene(p: Project) -> int:
    return max(5, round(catalog.speech_seconds(p.length, p.pace) * catalog.WORDS_PER_SECOND * p.voice_speed))


# ---------------------------------------------------------------- asking a model

def _parse(raw: str) -> dict:
    start, end = raw.find("{"), raw.rfind("}")
    if start < 0 or end < start:
        raise ValueError("no JSON object")
    data = json.loads(raw[start:end + 1], strict=False)
    if not isinstance(data, dict):
        raise ValueError("not an object")
    return data


def _ask_pollinations(system: str, user: str, schema: dict, check, spend, cancelled):
    last = "no reply"
    system += "\n\nReply with one JSON object only, matching this JSON schema:\n" + json.dumps(schema, separators=(",", ":"))
    for attempt in range(5):
        if cancelled():
            raise Cancelled
        pause = 3 + attempt * 5
        try:
            r = requests.post("https://text.pollinations.ai/openai", timeout=120, json={
                "model": "openai", "response_format": {"type": "json_object"},
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]})
            if r.ok:
                return check(_parse(r.json()["choices"][0]["message"]["content"] or ""))
            daily_limit(r)
            last = f"HTTP {r.status_code}"
            hint = re.search(r"Retry after (\d+)s", r.text)
            pause = max(pause, int(hint[1]) + 1 if hint else 0)
        except (requests.RequestException, ValueError, KeyError, IndexError, TypeError, AttributeError) as e:
            last = f"an unusable reply: {e}" if isinstance(e, ValueError) else type(e).__name__
        wait(pause, cancelled)
    raise EngineError(f"The free writer is not answering properly right now ({last[:120]}). Try again shortly")


def _ask_claude(system: str, user: str, schema: dict, check, spend, cancelled):
    import anthropic

    scenes = schema is SCENES_SCHEMA
    held = catalog.WRITERS["claude"]["per_scene"] * BATCH if scenes else catalog.WRITERS["claude"]["flat"]
    key = config.get_key("anthropic")
    spend.reserve(held)
    try:
        client = anthropic.Anthropic(api_key=key) if key else anthropic.Anthropic()
        with client.beta.messages.stream(
            model="claude-opus-5-6",
            max_tokens=32000,
            system=system,
            messages=[{"role": "user", "content": user}],
            output_config={"effort": "medium", "format": {"type": "json_schema", "schema": schema}},
            # If a safety classifier declines, another Claude model gets one try.
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        ) as stream:
            reply = stream.get_final_message()
    except anthropic.AnthropicError as e:
        spend.adjust(-held)
        if isinstance(e, anthropic.AuthenticationError):
            raise EngineError("Anthropic did not accept the API key. Check it in Settings.", fatal=True) from e
        if isinstance(e, anthropic.RateLimitError):
            raise EngineError("Anthropic's rate limit was reached. Wait a minute and continue.") from e
        if isinstance(e, anthropic.APIStatusError):
            raise EngineError(f"Anthropic: {e.message}"[:300]) from e
        if isinstance(e, anthropic.APIConnectionError):
            raise EngineError("Could not reach Anthropic.") from e
        raise EngineError("Add an Anthropic key in Settings to use this writer.", fatal=True) from e
    except TypeError as e:  # older SDKs raise this when no credentials resolve
        spend.adjust(-held)
        raise EngineError("Add an Anthropic key in Settings to use this writer.", fatal=True) from e
    spend.adjust((reply.usage.input_tokens * 4 + reply.usage.output_tokens * 20) / 1e6 - held)
    if reply.stop_reason == "refusal":
        raise EngineError("Claude declined to write this story. Try rewording the idea.")
    if reply.stop_reason != "end_turn":
        raise EngineError(f"Claude could not finish the script ({reply.stop_reason}). Try again.")
    try:
        return check(_parse(next((b.text for b in reversed(reply.content) if b.type == "text"), "")))
    except (ValueError, KeyError, TypeError, AttributeError) as e:
        raise EngineError(f"Claude's script came back incomplete ({e}). Try again.") from e


ASK = {"pollinations-text": _ask_pollinations, "claude": _ask_claude}


# ---------------------------------------------------------------- the briefs

def _wishes(p: Project) -> str:
    rows = []
    if p.tone != "auto":
        rows.append(f"Tone: {catalog.TONES[p.tone].lower()}.")
    if p.audience != "everyone":
        rows.append({"young": "Audience: children under seven. Short simple sentences, nothing frightening, a reassuring ending.",
                     "teens": "Audience: teenagers.", "adults": "Audience: adults."}[p.audience])
    if p.notes.strip():
        rows.append(f"The person making the film also asks: {p.notes.strip()}")
    return "\n".join(rows)


def _language(p: Project) -> str:
    return catalog.NARRATORS[p.engines["voice"]][p.narrator][1]


def _idea(p: Project) -> str:
    if len(p.idea) <= READABLE:
        return p.idea
    return f"{p.idea[:READABLE - 3000]}\n\n[... middle part not shown ...]\n\n{p.idea[-3000:]}"


PLAN = """You are the story editor for a short narrated film. Plan it before anyone writes a scene.

title: at most five words, specific to this story.

characters: everyone who appears in more than one picture, four at most. The artist has never read the story and draws every scene separately, so the description has to pin the character down completely.
- name: one short given name, in the story's language. Never a plain word such as "Red" or "Star".
- noun: one or two plain words for what they are, in English, such as "fox", "old man", "robot". Different for each character.
- look: one English sentence with the exact features that never change: species or age, build, face, hair or fur color, eye color, and one bold signature item of clothing or marking with its color. Only what can be seen. No mood, no action, no name.
- kind: which voice suits them.

places: each setting, six at most. look is one English sentence: architecture or landscape, materials, colors, light.

chapters: the backbone of the story. Each summary says in two or three sentences what happens, what the main character wants, what stands in the way and what changes. Cause leads to effect. The first chapter opens with a specific problem or desire, the middle makes it harder, and the last pays it off with something the character does."""

SCENES = """You write and direct scenes for a short narrated film. The cast, places and plot are fixed.

narration: the words the audience hears, in {language}.
- Every scene moves the plot: someone wants, decides, tries, finds or loses something. Never spend a scene on weather or atmosphere alone.
- Plain, vivid, spoken sentences with concrete nouns and active verbs. Say what happened, not that "something strange" happened. No stock phrases about whispers, shadows, echoes, tapestries or time standing still.
- Join scenes with cause and effect, so each one follows from the last. Introduce characters by name.
- The picture already shows what things look like, so do not describe it.
{view}
- When a character speaks, put it on its own line as Name: words, using the exact character name. Keep speech short. Use it where it matters, in about one scene out of three.

visual: one picture, in English: who is there, what each one is doing right now, their expression, and the light. Use character names exactly as given, never "he", "she" or "they". Show one moment, not a sequence. No written words in the picture.
characters: the exact names of everyone visible in the picture. Never leave out someone the visual mentions.
place: the exact name of one place from the list.
shot: vary it. Do not use the same shot twice in a row.
camera: a move that suits the moment.
motion: in English, what physically moves during the shot.
atmosphere: drifting particles that make sense in this place, otherwise "none".
ambience: the background sound of this place, otherwise "none"."""


def _match(value, options, default):
    value = str(value or "").strip().lower()
    return value if value in options else default


def plan(p: Project, spend, cancelled) -> None:
    """Fill in the title, cast, places and chapters."""
    n, _ = shape(p)
    count = max(1, math.ceil(n / BATCH))
    own = p.verbatim
    kept = list(p.characters)  # brought along from an earlier film
    old = "\n".join(f"- {c.name} ({c.noun or 'character'}): {c.look}" for c in kept)
    user = "\n\n".join(x for x in (
        f"The film has {n} scenes in {count} chapter{'s' if count > 1 else ''}. Give exactly {count} in the chapters list.",
        _wishes(p),
        f"These characters already exist from an earlier film. Build the story around them under the same names, and list only "
        f"new characters, if any are needed:\n{old}" if kept else "",
        ("The narration is already written and will be read word for word. Take the characters, places and events from it:"
         if own else "The idea:"), _idea(p)) if x)

    def check(d: dict):
        cast = [Character(name=str(c["name"]).strip()[:40], look=str(c["look"]).strip(), noun=str(c.get("noun") or "").strip()[:40],
                          kind=_match(c.get("kind"), ("man", "woman", "child"), ""))
                for c in d.get("characters") or [] if str(c.get("name") or "").strip() and str(c.get("look") or "").strip()][:6]
        places = [Place(name=str(x["name"]).strip()[:60], look=str(x["look"]).strip())
                  for x in d.get("places") or [] if x.get("name") and x.get("look")][:10]
        chapters = [Chapter(title=str(c.get("title") or ""), mood=_match(c.get("mood"), catalog.MOODS, "calm"),
                            summary=str(c.get("summary") or "")) for c in d["chapters"]][:count]
        if len(chapters) < count or not all(c.summary for c in chapters):
            raise ValueError(f"{len(chapters)} of {count} chapters")
        names = {c.name.casefold() for c in kept}
        fresh = []
        for c in cast:
            if ":" not in c.name and c.name.casefold() not in names:  # a name is also a key, and starts spoken lines
                names.add(c.name.casefold())
                fresh.append(c)
        cast = kept + fresh
        return str(d.get("title") or "Untitled").strip()[:80], cast, places, chapters

    p.title, p.characters, p.places, p.chapters = ASK[p.engines["writer"]](PLAN, user, PLAN_SCHEMA, check, spend, cancelled)
    for i, c in enumerate(p.chapters):
        c.scenes = n * (i + 1) // count - n * i // count
    p.mood = p.chapters[0].mood
    p.planned = True


def write_next(p: Project, spend, cancelled) -> None:
    """Write the next batch of scenes and add them to the project."""
    done = len(p.scenes)
    start = 0
    for index, chapter in enumerate(p.chapters):
        if done < start + chapter.scenes:
            break
        start += chapter.scenes
    k = start + chapter.scenes - done
    words = words_per_scene(p)
    total = sum(c.scenes for c in p.chapters)
    fixed = own_words(p)[done:done + k] if p.verbatim else []

    view = ('- Told by the main character in the first person, as "I".' if p.view == "hero" else
            "- Told by a storyteller in the third person.")
    system = SCENES.format(language=_language(p), view=view)
    if not catalog.IMAGES[p.engines["image"]].get("refs"):
        system += ("\n\nThis film's artist blends characters together when two are in one picture. Show exactly one character per "
                   "picture, or none, and cut between them. Only the most important meeting may show two.")
    cast = "\n".join(f"- {c.name} ({c.noun or 'character'}): {c.look}" for c in p.characters) or "- nobody recurring"
    places = "\n".join(f"- {x.name}: {x.look}" for x in p.places) or "- invent simple place names"
    plot = "\n".join(f"{i + 1}. {c.title}: {c.summary}" for i, c in enumerate(p.chapters))
    so_far = " / ".join(s.narration.replace("\n", " ") for s in p.scenes)[-2200:]
    if fixed:
        listing = "\n".join(f"{done + i + 1}. {t}" for i, t in enumerate(fixed))
        task = (f"The narration is already written and must not change. Direct exactly {k} scenes, one for each numbered part, "
                f"in order:\n{listing}")
    else:
        task = (f"Write scenes {done + 1} to {done + k} of {total}: exactly {k} scenes, covering chapter {index + 1}"
                f"{' and ending the film' if done + k == total else ''}. Each narration has about {words} words, "
                f"never more than {round(words * 1.3) + 1}. The spoken length depends on it.")
    user = "\n\n".join(x for x in (f"Film: {p.title}", _wishes(p), f"Cast:\n{cast}", f"Places:\n{places}", f"Plot:\n{plot}",
                                   f"The story so far: {so_far}" if so_far else "", task) if x)
    names = {c.name.casefold(): c.name for c in p.characters}
    known = {x.name.casefold(): x.name for x in p.places}

    def check(d: dict) -> list[Scene]:
        out = []
        for i, s in enumerate(d["scenes"][:k]):
            visual, narration = str(s["visual"]).strip(), fixed[i] if fixed else str(s["narration"]).strip()
            if not visual or not narration:
                raise ValueError("an empty scene")
            out.append(Scene(
                id=new_id(), narration=narration, visual=visual, motion=str(s.get("motion") or "").strip(), chapter=index,
                characters=[names[str(c).casefold()] for c in s.get("characters") or [] if str(c).casefold() in names],
                place=known.get(str(s.get("place") or "").casefold(), ""), shot=_match(s.get("shot"), catalog.SHOTS, ""),
                camera=_match(s.get("camera"), catalog.CAMERAS, ""),
                atmosphere=_match(s.get("atmosphere"), catalog.ATMOSPHERES, "none"),
                ambience=_match(s.get("ambience"), catalog.AMBIENCES, "none")))
        if len(out) < k:
            raise ValueError(f"{len(out)} of {k} scenes")
        return out

    ask = ASK[p.engines["writer"]]
    scenes = ask(system, user, SCENES_SCHEMA, check, spend, cancelled)
    if not fixed:  # hold the writer to the running time, with one second chance
        def average(group):
            return sum(len(s.narration.split()) for s in group) / k
        if not 0.72 <= average(scenes) / words <= 1.3:
            again = (f"{user}\n\nYour last version averaged {average(scenes):.0f} words of narration per scene. "
                     f"It must be about {words}. Write it again at the right length:\n"
                     + json.dumps([s.narration for s in scenes], ensure_ascii=False))
            try:
                second = ask(system, again, SCENES_SCHEMA, check, spend, cancelled)
                scenes = min(scenes, second, key=lambda g: abs(average(g) - words))
            except (EngineError, Cancelled):
                pass  # the first version is good enough to keep, and may have been paid for
    p.scenes.extend(scenes)
    p.written = len(p.scenes) >= total


# ---------------------------------------------------------------- without AI

HINTS = [("snow", "snow", "wind"), ("rain", "rain", "rain"), ("storm", "rain", "rain"), ("fire", "embers", "fire"),
         ("sea", "none", "sea"), ("ocean", "none", "sea"), ("harbor", "none", "sea"), ("beach", "none", "sea"),
         ("forest", "dust", "forest"), ("garden", "dust", "forest"), ("night", "fireflies", "night"), ("city", "none", "city")]


def write_basic(p: Project) -> None:
    """The text itself becomes the narration and the picture descriptions."""
    parts = own_words(p) if p.verbatim else split_text(p.idea, shape(p)[0])
    title = " ".join(re.findall(r"[^\W\d_][\w'’-]*", p.idea)[:5]) or "Untitled"
    p.title = title[0].upper() + title[1:]
    cameras = [c for c in catalog.CAMERAS if c != "still"]
    for i, t in enumerate(parts):
        hint = next((h for h in HINTS if re.search(rf"\b{h[0]}(?:s|y|ing)?\b", t.lower())), ("", "dust", "none"))
        p.scenes.append(Scene(id=new_id(), narration=t, visual=t, motion="Gentle natural movement", atmosphere=hint[1],
                              ambience=hint[2], shot=catalog.SHOTS[(0, 1, 2, 4, 5)[i % 5]], camera=cameras[i % len(cameras)]))
    p.chapters = [Chapter(scenes=len(parts))]
    p.planned = p.written = True


def finish_as_basic(p: Project) -> None:
    """Fall back for someone's own words when the online writer is unavailable partway through."""
    written, title, mood = p.scenes, p.title, p.mood
    p.scenes = []
    write_basic(p)
    if written:
        p.scenes[:len(written)] = written
        p.title, p.mood, p.chapters[0].mood = title, mood, mood
        for s in p.scenes:
            s.chapter = 0
