"""Claude as the artist and animator: it draws characters and places in code, directs them
scene by scene, and brings still pictures to life. puppet.py does the actual moving.
"""
from __future__ import annotations

import hashlib
import json
import threading
from pathlib import Path

import cv2
import numpy as np

from . import catalog, claude, film, media, puppet
from .engines import EngineError, lines, style_of
from .store import Character, Project, Scene, Take

_locks: dict[str, threading.Lock] = {}
_guard = threading.Lock()


def _obj(**props) -> dict:
    return {"type": "object", "additionalProperties": False, "required": list(props), "properties": props}


_text, _number, _flag = {"type": "string"}, {"type": "number"}, {"type": "boolean"}
_numbers = {"type": "array", "items": _number}


def _list(item: dict) -> dict:
    return {"type": "array", "items": item}


def _one_of(values) -> dict:
    return {"type": "string", "enum": list(values)}


PART = _obj(id=_text, parent=_text, pivot=_numbers, tip=_numbers, svg=_text)
RIG_SCHEMA = _obj(parts=_list(PART))
CHECK_SCHEMA = _obj(faults=_list(_text), parts=_list(PART))
PLACE_SCHEMA = _obj(layers=_list(_obj(name=_text, depth=_number, loop=_one_of(puppet.LOOPS), period=_number, svg=_text)))
PROP_SCHEMA = _obj(name=_text, on=_text, part=_text, upright=_flag, front=_flag, keys=_list(_numbers), loop=_one_of(puppet.LOOPS),
                   period=_number, svg=_text)
STAGE_SCHEMA = _obj(
    actors=_list(_obj(name=_text, keys=_list(_numbers), glide=_flag, moves=_list(_obj(part=_text, keys=_list(_numbers))),
                      mouth=_list(_obj(t=_number, shape=_one_of(["neutral", "smile", "sad"]))))),
    props=_list(PROP_SCHEMA))
AREAS = ["water", "sway", "breathe", "drift", "flicker"]
LIVING_SCHEMA = _obj(
    areas=_list(_obj(name=_text, kind=_one_of(AREAS), points=_list(_numbers), anchor=_numbers, amount=_number, period=_number)),
    props=_list(PROP_SCHEMA))

# ---------------------------------------------------------------- the briefs

DRAWING = """Every svg value is a fragment: shapes only, without an <svg> tag. Use single quotes for attributes. Allowed: g, defs, \
path, rect, circle, ellipse, line, polyline, polygon, clipPath, mask, gradients, and blur filters. No text, images, scripts, \
stylesheets, use or CSS animation. Round coordinates to whole numbers. Draw like a professional illustrator: confident \
curved paths rather than stacks of circles, a limited harmonious palette, a light side and a shaded side on every form, and \
small details that give character. Fewer, better shapes beat many poor ones."""

RIG = f"""You design jointed puppets for a cut-out animated film. One puppet is drawn once and then reused, unchanged, in every \
scene, so it must be appealing, instantly recognisable, and move cleanly.

Canvas: 600 wide, 800 high, y pointing down. The character stands upright in a relaxed pose, in three-quarter view facing \
RIGHT, feet on y=780, centred on x=300, filling most of the height. (A wide animal may fill the width instead, still standing \
on y=780.)

parts: listed from back to front, which is the order they are painted. Each part is drawn in its resting place on the canvas.
- id: use these names where they apply, because the app animates them by itself: body, head, eyes, eyes_closed, mouth, \
mouth_smile, mouth_sad, mouth_open, arm_l, arm_r, leg_l, leg_r, shin_l, shin_r, tail, ear_l, ear_r, hair, cape, scarf, wing_l, \
wing_r, brow_l, brow_r. Four-legged animals use leg_fl, leg_fr, leg_bl, leg_br, listed in that order. Add others if needed.
- parent: the id this part is attached to; empty for body. Head, limbs and tail hang on body. Face parts and ears hang on \
head. A shin hangs on its leg.
- pivot: [x, y] of the joint it turns around: the shoulder, hip, knee, neck.
- tip: [x, y] of its far end: the hand, foot, or top of the head. Things can be held there.
- svg: the drawing.

Rules that keep joints clean: every limb must overlap well into its parent around the pivot, with a rounded end, so no gap \
opens when it turns 60 degrees. The far arm and leg come before body in the list, the near ones after. Head always covers the \
neck. body, head, eyes, eyes_closed, mouth and mouth_open are required. All eyes and mouth versions sit in exactly the same \
place. Eyes need a highlight and clear direction. mouth_open is a small open mouth that will be stretched as they speak.

{DRAWING}"""

CHECK = """You are checking a jointed puppet before a film is made with it. The picture shows it in four poses: resting; arms \
swung and smiling; walking with eyes closed and a sad mouth; head tilted and speaking. Compare it with the description. List \
real faults only: gaps at joints, parts in the wrong place or order, features that do not match the description, eyes or mouth \
off the face, missing limbs, ugly or unreadable shapes. Then give complete replacements for only the parts that need fixing, \
under the same ids. If it is good, return two empty lists."""

PLACE = f"""You paint backgrounds for a cut-out animated film, in layers that a camera moves through.

Canvas: {{w}} wide, {{h}} high, y pointing down. Every layer that reaches an edge must continue well past it: paint from \
x={{x0}} to x={{x1}} and from y={{y0}} to y={{y1}}, or gaps will show when the camera moves.

layers: 4 to 6, from far to near.
- depth: 0 is the far sky, 0.5 is where the characters stand, 1 is right in front of the lens. The first layer has depth 0 and \
fills the whole canvas. Layers above 0.5 are painted over the characters, so keep them low and near the edges: grass, a \
branch, a railing.
- Exactly one layer with depth 0.5 or a little less is the ground. It fills the full width from about y={{ground}} down to \
y={{y1}}, so characters have somewhere to stand.
- loop and period: gentle endless movement for that layer, or "none". drift for clouds and mist, bob for boats and floating \
things, flicker for light, sway for plants. period is in seconds. Never move the ground or buildings.
- Give it depth: far things paler, softer and bluer, near things darker and richer. One clear light source. Leave the middle \
calm, because the characters go there. Draw no people or animals.

{DRAWING}"""

STAGE = f"""You direct and animate one scene of a cut-out animated film. The characters are finished puppets and the background is \
painted. You decide where everyone is and how they move, and draw any extra things the scene needs.

World: {{w}} wide, {{h}} high, y pointing down. The first picture shows the empty background in exactly this frame, so read the \
ground from it. The camera move is added later; keep faces between x={{fx0}} and x={{fx1}} and at least {{margin}} from the top.

Time t runs from 0 to 1 over the scene. Keys are lists starting with t, in rising order, starting at 0. Movement between \
keys is eased. Two keys with the same values hold still.

actors: painted from back to front.
- name: exactly as in the cast.
- keys: [t, x, y, height, facing, angle]. x, y is the point on the ground between the feet. height is the character's full \
height in world units: about {{far}} in a wide shot, {{mid}} in a medium shot, {{near}} in a close-up, where the feet go far below \
the frame. Keep heights true to each other. facing is 1 for right, -1 for left: people who talk face each other. angle tips the \
whole body, for falling or lying down. Moving in x makes them walk by itself, with legs and arms in step, so never animate legs \
for walking.
- glide: true when they move without walking, such as in a boat or in flight.
- moves: acting. For each part, keys: [t, turn, dx, dy]. turn is in degrees, clockwise positive, added to the resting pose; \
dx, dy usually 0. Act out the story: a head that turns towards what matters, an arm that reaches or points, shoulders that drop. \
Anticipate, act, settle. Arms hang down at rest, so for a character facing right about -80 points the arm forward and -150 raises it. \
- mouth: the expression from time t on. Blinking, breathing and lip movement while speaking happen by themselves.

props: only what the scene needs and the background lacks, at most 5.
- on and part: a character's name and part, such as arm_r, to have the thing held at that part's tip. Both empty for a thing in the world.
- upright: true for held things that hang or stay level, such as a lantern, bucket or cup. false for things that point where the arm points, such as a stick or a sword.
- front: painted in front of the characters, or of the holder.
- keys: [t, x, y, scale, angle, opacity]. For a held thing x, y is an offset from the tip in the puppet's own 600x800 canvas. \
Otherwise a world position.
- loop and period: endless movement, or "none".
- svg: drawn on a 400 by 400 canvas, centred on 200,200, filling it. scale 1 keeps it 400 wide.

{DRAWING}"""

LIVING = f"""You bring a finished picture to life. You see the picture. Choose what would really be moving in it, and describe \
that movement as data. A slow camera move is added afterwards.

Coordinates: the picture is {{w}} wide and {{h}} high, y pointing down, whatever its size in pixels.

areas: up to 8 parts of the picture that move, traced closely with points [x, y].
- water: ripples. sway: hair, cloth, branches, grass, tails, turning a little around anchor, the point where it is attached. \
breathe: a chest or a sleeping body, rising from anchor at its base. drift: clouds, smoke, mist. flicker: lamps, fire, windows, \
with the glow around them included.
- amount: 0 to 1. Be gentle: faces and hands should not bend. period: seconds for one cycle.

props: up to 5 small drawn things that pass over the picture and fit its style: a bird, steam, drifting leaves, sparks, a light \
beam. None is better than one that looks pasted on.
- on and part: always empty. front: true. upright: false.
- keys: [t, x, y, scale, angle, opacity], with t from 0 to 1 over the shot. Use opacity to fade in and out.
- loop and period: endless movement, or "none".
- svg: drawn on a 400 by 400 canvas, centred on 200,200. scale 1 keeps it 400 wide.

{DRAWING}"""


# ---------------------------------------------------------------- checking what comes back

def _keys(rows, width: int, fill: list[float]) -> list[list[float]]:
    out = sorted([float(v) for v in (list(r) + [0, *fill][len(r):])[:width]] for r in rows if len(r) >= 3)
    if not out or not np.isfinite(out).all():
        raise ValueError("a movement without keys")
    return out


def _part(p: dict) -> dict:
    if len(p["pivot"]) != 2 or len(p["tip"]) != 2:
        raise ValueError(f"part {p['id']} without a joint")
    if puppet.Sprite(p["svg"], puppet.RIG_BOX, .2).empty:
        raise ValueError(f"part {p['id']} is invisible")
    return {**p, "id": p["id"].strip()}


def _rig(d: dict) -> dict:
    parts = [_part(p) for p in d["parts"]][:40]
    ids = [p["id"] for p in parts]
    missing = [i for i in ("body", "head", "eyes", "mouth") if i not in ids]
    if missing or len(set(ids)) != len(ids):
        raise ValueError(f"parts missing or repeated: {', '.join(missing or ids)}")
    return {"parts": parts}


def _place(d: dict) -> dict:
    layers = []
    for x in d["layers"][:8]:
        puppet.Sprite(x["svg"], (0, 0, 1600, 1600), .1)
        layers.append({**x, "depth": min(1.0, max(0.0, x["depth"])), "period": max(.5, x["period"])})
    if len(layers) < 2:
        raise ValueError("a background without layers")
    return {"layers": layers}


def _props(rows: list) -> list[dict]:
    out = []
    for x in rows[:6]:
        puppet.Sprite(x["svg"], (-100, -100, 600, 600), .1)
        keys = [[k[0], k[1], k[2], min(12.0, max(.01, k[3])), k[4], min(1.0, max(0.0, k[5]))]
                for k in _keys(x["keys"], 6, [0, 0, 1, 0, 1])]
        out.append({**x, "keys": keys, "period": max(.2, x["period"])})
    return out


def _stage(names: list[str], tall: int):
    def check(d: dict) -> dict:
        actors = []
        for a in d["actors"]:
            if a["name"] not in names or any(a["name"] == x["name"] for x in actors):
                continue
            keys = [[*k[:3], min(6.0 * tall, max(20.0, k[3])), -1.0 if k[4] < 0 else 1.0, k[5]]
                    for k in _keys(a["keys"], 6, [0, 0, tall / 2, 1, 0])]
            moves = [{"part": m["part"], "keys": _keys(m["keys"], 4, [0, 0, 0])} for m in a["moves"] if m["keys"]]
            actors.append({**a, "keys": keys, "moves": moves, "mouth": sorted(a["mouth"], key=lambda m: m["t"])})
        gone = [n for n in names if all(n != a["name"] for a in actors)]
        if gone:
            raise ValueError(f"{gone[0]} is not in the scene")
        return {"actors": actors, "props": _props(d["props"])}
    return check


def _living(d: dict) -> dict:
    areas = [{**a, "anchor": (list(a["anchor"]) + [0, 0])[:2]} for a in d["areas"][:10]
             if len(a["points"]) >= 3 and all(len(q) >= 2 for q in a["points"])]
    if not areas and not d["props"]:
        raise ValueError("nothing moves")
    return {"areas": areas, "props": [{**x, "on": "", "part": ""} for x in _props(d["props"])]}


# ---------------------------------------------------------------- files

def saved(p: Project, take: Take | None) -> Path | None:
    """The drawing behind a take, if Claude made it as a cut-out."""
    path = p.dir / Path(take.file).with_suffix(".json") if take and take.file else None
    return path if path and path.exists() and "three" not in _load(path) else None


def _load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _save(path: Path, data: dict) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def _jpg(frame: np.ndarray, width: int = 1024) -> bytes:
    h, w = frame.shape[:2]
    if w > width:
        frame = cv2.resize(frame, (width, round(h * width / w)), interpolation=cv2.INTER_AREA)
    return cv2.imencode(".jpg", cv2.cvtColor(frame, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 85])[1].tobytes()


def _write_jpg(frame: np.ndarray, dest: Path) -> None:
    dest.write_bytes(cv2.imencode(".jpg", cv2.cvtColor(frame, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 94])[1].tobytes())


# ---------------------------------------------------------------- characters and places

def portrait(p: Project, c: Character, dest: Path, spend, cancelled, note: str = "") -> None:
    """Draw a character as a puppet, look at the result, and repair what is wrong."""
    price = catalog.IMAGES["claude-art"]
    others = [saved(p, x.take("portrait")) for x in p.characters if x is not c]
    now = c.take("portrait")
    content = [{"type": "text", "text": f"Character: {c.name} ({c.noun or 'character'}). {c.look}\nArt style: {style_of(p)}."}]
    shown = saved(p, now)
    if note.strip() and shown:
        content += [claude.picture_block(p.dir / now.file), {"type": "text", "text": (
            f"This is the current puppet:\n{shown.read_text(encoding='utf-8')}\n\nDraw it again with this change, and keep "
            f"everything else the same: {note.strip()}")}]
    elif now and not shown:
        content += [claude.picture_block(p.dir / now.file), {"type": "text", "text": "Match the character in this portrait closely."}]
    elif any(others):
        first = next(x for x in others if x)
        content += [claude.picture_block(first.with_suffix(".jpg")), {"type": "text", "text": (
            "This is another character in the same film. Match its drawing style, line and level of detail, not its appearance.")}]
        if note.strip():
            content.append({"type": "text", "text": note.strip()})
    rig = claude.ask(RIG, content, RIG_SCHEMA, _rig, spend, price["portrait"] * .7, f"the drawing of {c.name}")

    def repaired(d: dict) -> dict:
        new = {x["id"]: _part(x) for x in d["parts"]}
        return _rig({"parts": [new.pop(x["id"], x) for x in rig["parts"]]})
    if not cancelled():
        try:
            look = [claude.picture_block(_jpg(puppet.model_sheet(rig), 1600)), {"type": "text", "text": (
                f"Description: {c.look}\nArt style: {style_of(p)}.\n\nThe puppet:\n{json.dumps(rig, ensure_ascii=False)}")}]
            rig = claude.ask(f"{CHECK}\n\nHow puppets are made:\n{RIG}", look, CHECK_SCHEMA, repaired, spend,
                             price["portrait"] * .3, f"the check of {c.name}")
        except EngineError:
            pass  # the first drawing is already usable
    _save(dest.with_suffix(".json"), rig)
    _write_jpg(puppet.portrait(rig), dest)


def _frame_words(p: Project) -> dict:
    w, h = puppet.world(p.aspect)
    return {"w": w, "h": h, "x0": -w // 10, "x1": w + w // 10, "y0": -h // 10, "y1": h + h // 10, "ground": round(h * .72),
            "fx0": round(w * .12), "fx1": round(w * .88), "margin": round(h * .08),
            "far": round(h * .4), "mid": round(h * .8), "near": round(h * 1.7)}


def _place_file(p: Project, s: Scene) -> tuple[Path, str]:
    """Scenes in the same place share one background, drawn once. Editing the place gives it a new one."""
    place = next((x for x in p.places if s.place and x.name.casefold() == s.place.casefold()), None)
    look = place.look if place else f"The setting of this moment, without anyone in it: {s.visual}"
    key = hashlib.sha256(repr((look, style_of(p), p.aspect)).encode()).hexdigest()[:16]
    return p.dir / f"place-{key}.json", look


def has_place(p: Project, s: Scene) -> bool:
    return _place_file(p, s)[0].exists()


def background(p: Project, s: Scene, spend) -> Path:
    path, look = _place_file(p, s)
    with _guard:
        lock = _locks.setdefault(str(path), threading.Lock())
    with lock:
        if not path.exists():
            system = PLACE.format(**_frame_words(p))
            mood = p.chapters[s.chapter].mood if s.chapter < len(p.chapters) else p.mood
            text = f"Place: {look}\nMood of the story here: {mood}.\nArt style: {style_of(p)}."
            _save(path, claude.ask(system, text, PLACE_SCHEMA, _place, spend, catalog.IMAGES["claude-art"]["place"], "the background"))
    return path


# ---------------------------------------------------------------- scenes

def _spoken(p: Project, s: Scene) -> list[tuple[str, float, float, str]]:
    """Who says what, and when within the recording."""
    v = s.take("voice")
    said = lines(p, s.narration)
    if not v or len(v.segments) != len(said):
        return []
    return [(who.name if who else "", a, d, words) for (who, _), (a, d, words) in zip(said, v.segments)]


def _timing(p: Project, s: Scene) -> str:
    seconds, lead = film.clip_seconds(p, s), film.lead(p, s)
    rows = [f"- t={(lead + a) / seconds:.2f} to {(lead + a + d) / seconds:.2f}, {who or 'narrator'}: {words}"
            for who, a, d, words in _spoken(p, s)]
    return f"The scene lasts {seconds:.1f} seconds.\n" + ("What is heard:\n" + "\n".join(rows) if rows else f"Narration: {s.narration}")


def _set(p: Project, data: dict) -> tuple[list, dict]:
    return _load(p.dir / data["place"])["layers"], {n: _load(p.dir / f) for n, f in data["rigs"].items()}


def _stage_for(p: Project, s: Scene, data: dict, size, seconds: float, fps: int, seed: int) -> puppet.Stage:
    from .motion import MOVES

    layers, rigs = _set(p, data)
    voice = s.take("voice")
    said = [(who, a, d) for who, a, d, _ in _spoken(p, s) if who in rigs]
    talk = puppet.talking(p.dir / voice.file, said, fps, film.lead(p, s), seconds) if said and voice.file else {}
    return puppet.Stage(data["stage"], layers, rigs, size, seconds, MOVES.get(s.camera, MOVES["push_in"]), fps, talk, seed)


def scene(p: Project, s: Scene, dest: Path, spend, cancelled, note: str = "") -> None:
    """Stage a scene with the film's puppets. Saves the animation, and a still of it as the picture."""
    cast = p.cast(s)
    rigs = {}
    for c in cast:
        rig = saved(p, c.take("portrait"))
        if not rig:
            raise EngineError(f"Claude has not drawn {c.name} yet. Draw their portrait with Claude under Cast first.")
        rigs[c.name] = rig
    place = background(p, s, spend)
    if cancelled():
        return
    words = _frame_words(p)
    layers = _load(place)["layers"]
    quick = (960, 540) if p.aspect == "landscape" else (540, 960)
    still = (1.0, 1.0, 0, 0, 0, 0)
    empty = puppet.Stage({"actors": [], "props": []}, layers, {}, quick, 1, still, 2).frame(0)
    content = [claude.picture_block(_jpg(empty))]
    for name, rig in rigs.items():
        parts = "; ".join(f"{x['id']} joint {x['pivot']} tip {x['tip']}" for x in _load(rig)["parts"]
                          if not x["id"].startswith(("eyes", "mouth")))
        content += [claude.picture_block(rig.with_suffix(".jpg")), {"type": "text", "text": f"{name}. Parts: {parts}"}]
    content.append({"type": "text", "text": "\n".join((
        f"Background layers: {', '.join(x['name'] for x in layers)}.",
        f"Cast in this scene: {', '.join(rigs) or 'nobody. Tell it with props alone'}.",
        f"Shot: {s.shot or 'medium shot'}.", f"What we see: {s.visual}", f"What moves: {s.motion or 'whatever suits the moment'}",
        _timing(p, s), f"Art style: {style_of(p)}."))})
    before = saved(p, s.take("image"))
    if note.strip() and before:
        old = _load(before)["stage"]
        content += [claude.picture_block(before.with_suffix(".jpg")), {"type": "text", "text": (
            f"This is the current version:\n{json.dumps(old, ensure_ascii=False)}\n\nDo it again with this change, and keep the "
            f"rest: {note.strip()}")}]
    elif note.strip():
        content.append({"type": "text", "text": f"Important: {note.strip()}"})
    data = {"place": place.name, "rigs": {n: r.name for n, r in rigs.items()}}
    data["stage"] = claude.ask(STAGE.format(**words), content, STAGE_SCHEMA, _stage(list(rigs), words["h"]), spend,
                               catalog.IMAGES["claude-art"]["flat"], "this scene")
    show = _stage_for(p, s, data, p.size, 4.0, 15, 0)
    _save(dest.with_suffix(".json"), data)
    _write_jpg(show.frame(round(show.frames * .45)), dest)


# ---------------------------------------------------------------- clips

def _brief(s: Scene) -> str:
    return hashlib.sha256(f"{s.motion}|{s.visual}".encode()).hexdigest()[:12]


def plan_for(p: Project, s: Scene) -> Path | None:
    """An animation already paid for that still fits this scene's picture and directions."""
    picture = s.take("image")
    if not picture:
        return None
    if path := saved(p, picture):
        return path
    for t in reversed(s.takes):
        path = saved(p, t) if t.kind == "clip" and t.source == picture.id else None
        if path and _load(path).get("brief") == _brief(s):
            return path
    return None


def animate(p: Project, s: Scene, picture: Path, dest: Path, seconds: float, seed: int, spend, cancelled, fresh: bool = False) -> None:
    """Render a scene Claude drew, or have Claude work out how a finished picture should move."""
    from . import motion

    drawn = saved(p, s.take("image"))
    if drawn:
        show = _stage_for(p, s, _load(drawn), p.size, seconds, media.FPS, seed)
        motion.encode(dest, p.size, show.frames, show.frame, s.atmosphere, seed, cancelled)
        return
    plan = None if fresh else plan_for(p, s)
    if plan:
        spec = _load(plan)
    else:
        w, h = puppet.world(p.aspect)
        frame = cv2.cvtColor(cv2.imdecode(np.frombuffer(picture.read_bytes(), np.uint8), cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB)
        content = [claude.picture_block(_jpg(frame, 1280)), {"type": "text", "text": (
            f"What it shows: {s.visual}\nWhat should move: {s.motion or 'whatever would move by itself'}\n{_timing(p, s)}\n"
            f"Art style: {style_of(p)}.")}]
        spec = claude.ask(LIVING.format(w=w, h=h), content, LIVING_SCHEMA, _living, spend,
                          catalog.VIDEO["claude-motion"]["flat"], "this animation")
        spec["brief"] = _brief(s)
    _save(dest.with_suffix(".json"), spec)
    move = s.camera if s.camera in motion.MOVES else "push_in"
    motion.render(picture, dest, seconds, p.size, move, s.atmosphere, seed, cancelled, spec)
