"""Claude as a 3D film crew.

Claude writes short programs with the building kit in stage/: one per character, one per place, one per scene.
Each is rendered, and Claude then looks at the pictures and improves its own work. The version that looks best is
kept. Characters and places are written once and shared by the whole film, so they are identical in every scene.
The programs only ever run inside the closed-off browser of render3d.py.
"""
from __future__ import annotations

import hashlib
import json
import shutil
import tempfile
import threading
from pathlib import Path

import cv2
import numpy as np

from . import catalog, claude, film, media, puppet, render3d
from .engines import EngineError, lines, style_of
from .render3d import RenderError, SceneError
from .store import Character, Project, Scene, Take

EXAMPLES = Path(__file__).parent / "stage" / "examples"
_locks: dict[str, threading.Lock] = {}
_guard = threading.Lock()

CODE_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["plan", "code"],
    "properties": {"plan": {"type": "string"}, "code": {"type": "string"}},
}
REVIEW_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["better", "problems", "code"],
    "properties": {"better": {"type": "string", "enum": ["A", "B"]},
                   "problems": {"type": "array", "items": {"type": "string"}}, "code": {"type": "string"}},
}

# ---------------------------------------------------------------- what Claude is told

KIT = """You work on an animated 3D film, at the level of a feature studio. You write plain JavaScript for a building kit called `k`, \
which runs on three.js. Nothing is loaded from outside: every shape is built in code. 1 unit is 1 metre, y is up, colors are '#rrggbb'.

SCULPTING. Soft shapes that melt into each other, for anything living, worn, cushioned or rounded. A part is one of:
- {shape:'ball', at:[x,y,z], size:[rx,ry,rz], rot:[degrees]}: an ellipsoid. The default shape. `r` works for a sphere.
- {shape:'limb', from:[x,y,z], to:[x,y,z], r0, r1}: a tapered capsule.
- {shape:'box', at, size:[half x, half y, half z], round, rot} and {shape:'ring', at, size:[radius, thickness], rot}: a ring lies flat.
Every part takes color, and blend (usually .02 to .06): how far it melts into the parts before it. rot turns around x, then y, then z. \
op:'cut' carves a shape out of the parts listed before it in the same piece. op:'paint' only colors what is inside a ball or limb, over the whole \
piece, with an edge `soft` wide: use it for bellies, muzzles, socks, spots, blush and stripes.
Helpers: k.mirror(...parts) repeats parts at -x and swaps bones ending in L for R. k.grow(parts, 0.01, {color}) makes a layer that hugs. \
k.curve([[x,y,z],...], r0, r1, {color, bone}) makes a tapered tube through points. \
These return lists of parts, and lists may be nested. Parts thinner than a hundredth of the piece's longest side vanish: give thin things their own piece.

MATERIALS: 'plain','skin','fur','feather','scale','cloth','wool','leather','rubber','hair','wood','stone','plaster','metal','gold','leaf',\
'earth','snow','sand','glass','food'. They carry their own fine texture. fur and wool grow real strands.
k.mat(color, kind, {glow, opacity, double, rough, wind}). glow above 1 blooms. Opacity below .5 gives soft puffs: use \
several balls for smoke, steam or mist.

ALSO: k.THREE, k.rng(seed)() for repeatable chance, k.noise(x,y), k.fbm(x,y), k.mix, k.clamp, k.smooth(a,b,x). Never use Math.random or Date."""

CHARACTER = KIT + """

YOUR JOB: write `function build(k){ ... return k.character({...}) }` for one character. The film needs a star people would recognise as a \
silhouette, so exaggerate: a big readable head, a clear overall shape, one or two signature details, and two or three main colors.

k.character({
  kind: 'biped' (people, and animals that walk upright), 'quadruped', 'bird' (biped whose arms are wings), or 'floater' (fish, ghosts, snakes: no legs)
  joints: where the bones start. hips, chest, neck and head always. armL, foreL, handL (shoulder, elbow, wrist), legL, shinL, footL (hip, knee, \
ankle). The right side is mirrored. Optional: earL, and jaw for beaks and long jaws, which then opens in speech. On a quadruped the arms are the front legs.
  tail: [[x,y,z],...] joints along a tail. They become the bones tail1, tail2 and so on, and wag by themselves.
  loose: {scarf1: {parent:'neck', at:[x,y,z], sway:1, trail:1}} bones for things that swing: \
scarves, capes, long hair, antennae, small wings on someone who also has arms. sway and trail multiply the normal amount. Names ending in L, or L1, L2, are \
mirrored, and one may be the parent of the next.
  pieces: [{mat:'fur', blend:.05, detail:1, parts:[...]}, ...] every part needs bone:'<joint name>'. Each piece is one skin \
with one material. Optional: rough:.5, fluff:0 to turn strands off.
  face: {eyes:{at:[x,y,z] of the left eye (positive x), size:[rx,ry,rz], iris, lid (the skin color around it), turn (degrees outward), white, \
pupil:.5, irisSize:.62, slit:true for cats, kind:'dot' for small black eyes}, brows:{color, and size:.2, width:1.15, gap:1.35 as multiples of the eye} or false, \
mouth:{at:[x,y,z] on the skin, dir:[x,y,z] outward, width, lip:'#dark', teeth:false for none, jawOnly:true for beaks}}
  palm: distance from wrist to palm centre
})
The character faces +z and stands at the origin with its feet at y=0. Its own left is +x. Eyes, blinking, brows, mouth shapes, speech, breathing, walking \
and gestures are all done by the kit. Never sculpt eyes, eyelids or a mouth.

WHAT MAKES IT WORK
- Heights: grown people 1.5 to 1.9, children 1 to 1.25, small animals .6 to 1.1 so they share a frame with people. Heads are large: about a quarter \
of a grown person, a third of a child or small animal.
- Eyes sit half sunk in the head surface: their centre is about .6 of their depth inside. Big eyes read best: ry about .2 of the head's half height. \
Brows sit gap times the eye's height above its centre and rise by about half an eye when surprised, so leave forehead above them.
- The mouth point must lie on the skin below the nose, with clear space around it. A beard or muzzle must not cover it: cut a hollow.
- Arms hang down slightly away from the body. Put arms, legs and body in separate pieces, or raising an arm will pull the body's side along. \
Quadruped legs may join the body in one piece.
- Bones bend at the joints, so split a limb at each joint and let both parts overlap there. A knee may bend a little forward in the rest pose. \
A quadruped's hind leg needs its real bend.
- People need hair or a hat that wraps the skull, ears, a nose, a neck, clothes with thickness, collars, cuffs, belts or buttons, hands with a thumb and \
three fingers, and shoes with soles. Build clothes as their own pieces around the body, not as paint.
- Badges, stars, pockets and buttons must stand clear of the surface they lie on, by .01 more on wool or fur. Work out the surface depth there from the \
shapes below them.
- Hair is a cap that covers the whole skull, plus several overlapping locks made with k.curve or limbs. A piece that must not affect where the mouth and brows sit, such as hair, \
glasses or a beard, needs noFace:true.
- detail 1 suits a body. Use up to 1.5 for heads, .4 to .6 for small things. 6 to 12 pieces, 30 to 90 parts.

Two finished examples show the level and the conventions. Do not copy their designs.

EXAMPLE 1, a young fox:
{fox}

EXAMPLE 2, an old fisherman:
{person}

Reply with a short plan (silhouette, colors, proportions in metres) and the code."""

PLACE = KIT + """

YOUR JOB: write `function build(k){ ... }` that builds one place. Every scene set here uses it, filmed from many sides at about 1 to 2 metres high, \
so it is a real set with a front, middle and far distance. Leave a clear, mostly flat stage about 5 metres across around the origin, where characters \
act. Indoors 3 metres is enough, and a table may stand at its edge. No people and no named characters.

- k.sky({time:'dawn'|'day'|'golden'|'sunset'|'dusk'|'night'|'overcast'|'storm', side, height, clouds}) sets the whole light. side is where the sun comes \
from in degrees: 0 is +z, 90 is +x. Pick what suits the mood. Any color can be overridden: top, horizon, ground, sun, power (day 3.4, golden 3.8, \
dusk 1.5, night 1.6), fill (.6 to 1.3, the light in the shadows), fog (.006 clear to .03 thick), exposure (1 to 1.4), stars (0 to 1). At dusk and night \
raise fill or exposure if the stage is too dark to read faces.
- k.terrain({size:80, height:(x,z)=>y, color:(x,z,y)=>'#..', kind}) is the ground. After it, k.ground(x,z) gives its height. \
Characters walk on it. For a bridge, porch or steps, also call k.deck({at:[x,z], size:[w,d], turn:degrees, y: height or (u,v)=>height}) last, so that \
they walk on top.
- k.room({w,d,h,wall,floor,window:'left'|'right'|'back'}) for interiors, instead of terrain. Open towards +z. It is centred on the origin, with the floor at y=0 and the ceiling at h. \
The window is 1.5 m wide, from 1 to 2.4 m high, in the middle of its wall. Sunlight comes in through it; k.sky still sets the time of day. \
Add lamps for warmth, and fill it with furniture.
- k.water({level,color,deep,waves,at:[x,z],size}). k.grass({n:9000,area:14,where:(x,z)=>true,height:.22,color,tip}).
- k.tree({kind:'round'|'pine'|'birch'|'blossom'|'palm'|'bare',height,color,seed}), k.bush({size,color,tip,seed}), k.rock({size,color,seed,flat}), \
k.flower({height,color,center}), k.house({w,d,h,wall,roof,trim,lit,door,chimney}) with its door to +z, k.lantern({size,color,power}). They return an \
object: set its position and add it.
- k.scatter([objectA, objectB], count, r=>[x,z] or null to skip, {scale:[.7,1.3], seed}) places many cheaply. r() gives chance. Use it for trees, rocks, \
flowers and bushes. Make two or three variants, not one per copy.
- Every shape takes {at:[x,y,z], rot:[degrees]} last: k.box([w,h,d], material, {at,rot,round}), k.ball(r, material, {at}), k.cylinder(bottom, top, height, material, {at}), \
k.lathe([[radius,y],...], material) for turned things, k.tube(points, radius, material), k.extrude([[x,y],...], depth, material), \
k.sculpt(parts, {mat, blend, detail, at, rot}), k.group_(...objects), k.leaves([[x,y,z,radius],...], {size,color,tip}).
- k.add(object) puts it in the world. k.lamp({at,color,power:6,reach:9,flicker:.15}) is a light: power 3 to 8 indoors, up to 15 outdoors. k.mesh(geometry, material, {at,rot}) takes any three.js geometry. k.animate(t=>{...}) moves things, t in seconds.

WHAT MAKES IT WORK
- One clear idea and landmark, then layers: large shapes, medium, small clutter. Things near the edges frame the shot. Far shapes close the horizon on \
every side, including behind the camera at +z.
- A limited palette with one accent. Vary each copy's color, size and turn a little. Real places are worn, leaning and overgrown.
- Something always moves: water, boats, birds, smoke, washing, leaves.
- Glow and lamps color everything near them, so keep them small. Real sizes: doors 2 m, tables .75 m, crates .5 m. Furniture stands on the floor. Nothing floats or cuts through something else.
- Keep it light: at most 6 lamps, about 250 separate objects (use scatter), and no loops over 2000.

EXAMPLE, a harbor. It shows the level and the conventions. Do not copy its design:
{place}

Reply with a short plan (landmark, layers, palette, light) and the code."""

SCENE = KIT + """

YOUR JOB: you are the director. Write `function direct(k, s){ ... }` that stages one scene with finished characters in a finished place.

TIME is in seconds. The recording can change later, so always take times from it: s.start(i) and s.end(i) for line i (counted from 0, narrator lines \
included), s.T for the length, s.at(.5) for halfway. Never write absolute times other than small offsets.

ACTORS: const A = s.actors.Name. Each call returns the actor.
- place(x, z, facing): where they start. facing in degrees: 0 looks to +z, 90 to +x, 180 to -z. Always call it. Someone who enters starts out of view.
- walk(t0, t1, [x,z] or [[x,z],...], {back, strafe}), run(...), fly(t0, t1, [x,y,z] or a list). A walk is about 1 to 1.4 metres a second, a run 3 to 5, less \
for small characters. Feet, terrain and turning are handled.
- turn(t, 'Name' or [x,y,z] or degrees). look(t, 'Name' or [x,y,z] or object or 'ahead' or 'camera'). They look at whoever speaks by themselves.
- feel(t, mood): {moods}.
- do(t, action, {for: seconds, hand:'L'|'R', at: target}): {acts}. sit, kneel, lie, sleep, fall and swim last until `for` ends. sit takes \
{on: seat height}. point and reach take at. jump takes high.
- hold(t, object, {by:'R'|'L'|'mouth', until, upright, raise:0 to 1, offset}): carries a prop, which hangs from its own origin. Origin at the grip.
- pose(t, {armL:[x,y,z], head:[x,y,z]}, {for}): extra bone angles in degrees, when no action fits. Bones: {bones}. \
x tips forward or lifts, y turns to their left, z leans.
Mouths follow the recorded voices. Breathing, blinking and small movements are automatic.

PROPS: build them with the kit (k.box, k.lathe, k.sculpt, k.lantern, k.ball, k.cylinder...). s.put(object, x, y, z, turn), s.move(object, [[t,x,y,z,turn,scale],...]), \
s.show(object, t0, t1), s.update(t=>{...}).
Characters stand on the ground, on decks and on k.ground, not on props.

EFFECTS: s.effect(t, kind, {from, to, for: seconds, size, amount, color}). kinds: fire, smoke, steam, sparks, magic, splash, dust, confetti, hearts. from is a \
name (their mouth), [x,y,z] or an object. With to, it streams there: a dragon's breath, water from a hose, a spell. size 1 suits a small creature or a candle, \
3 a bonfire. Never build these from balls. s.light([x,y,z] or object, [[t,power],...], {color,reach}) is a lamp that comes on, fades or dims: power 0 to 8. \
s.glow(object, [[t,strength],...]) makes an object of yours light up: .4 to .8 keeps its color, more turns white.

CAMERA: s.shot(t, {on:['Name'], size, angle, height, move, lens, offset}). A new shot is a cut.
- size: 'extreme' (eyes), 'close', 'medium', 'full' (whole body), 'wide', 'vast'. \
'medium' shows one person from the waist up, or two people whole. on takes names, objects or [x,y,z] points. The kit frames them, keeps \
faces visible, avoids walls and focuses the lens.
- angle: degrees round the subject. 0 is in front of their face, 90 at their left side, 180 behind. With two people it is measured from the side both can be seen \
from. height: 'low','eye','high','top'. move: 'push_in','pull_out','pan_left','pan_right','orbit','rise','sink','still'. amount: .3 to 2.
- Or place it yourself: s.shot(t, {from:[x,y,z], to:[x,y,z], at:'Name' or [x,y,z], lens:35}).

WHAT MAKES IT WORK
- Every scene has an intention, a change and a reaction. Show the feeling change on a face, just before or after the words.
- Start wide enough to know where we are, then move closer as it matters more. A shot lasts 2 to 5 seconds. Cut on an action or on a new line. Show whoever \
speaks, and now and then the listener.
- Actors keep moving with purpose: they arrive, notice, turn, reach, sit, step back. Vary actions; never repeat one twice running. Let an action settle \
before the next.
- Stay on one side of two people who talk. They stand .8 to 1.6 metres apart, angled to each other. Big jumps and running need 'full' or wider.
- Characters must not walk through furniture, walls or each other. Use the free space in the middle of the set, unless the place shows more.
- Match the words: what is said happens on screen while it is said.

EXAMPLE, for lines 0 narrator, 1 Oskar, 2 Finn:
{scene}

Reply with a short plan (beats and shots) and the code."""

REVIEW = """You are now the supervising animator. You see rendered pictures of the work above, made by the code shown with each. No plan is needed this time. Judge only what the \
pictures show, against the description and the standard of a finished animated feature.

{look}

- better: which version is better overall. "A" if there is only one.
- problems: up to 5 visible faults in the better version, the worst first. Be specific about where. Leave out what is merely different from what you would do. \
Empty if it is ready for the film.
- code: the complete corrected program, starting from the better version and changing only what fixes the problems. Empty if there are no real problems, or \
if you were asked only to choose. A rewrite that risks what already works is worse than a small fix."""

LOOK = {
    "character": """The pictures, left to right and top to bottom: front, three-quarter, side, back, walking, sitting or waving, then the face: calm, happy, sad, \
angry, surprised, speaking. Check: is it clearly the described character, down to each named detail? Is the head large enough and appealing? Do the eyes sit \
well in the face, not floating or buried? Is the mouth visible and on the skin? Do hair, hat and clothes wrap the body, without skin poking through? Do limbs \
join cleanly and bend at the right place? Is anything floating, missing or lumpy?""",
    "place": """The pictures show the set from the front, right, left, and from high up or close. Check: is it clearly the described place? Is the stage in the middle clear \
and flat? Is anything floating, sunk or cutting through something else? Are there empty edges, bare horizons or a dull foreground? Do sizes agree? Is the light \
beautiful, neither muddy nor burnt out?""",
    "scene": """The pictures show each shot near its start and end, in order (only its middle when there are more than five shots). Check: does it tell the described \
moment? Is each speaker's face seen? Are people well framed, not cut off, blocked, overlapping or facing away without reason? Are hands and props in the right \
place? Does the feeling show? Do the shots vary and connect? The measured facts below the pictures are reliable: fix each fault they name.""",
}
MOODS = "neutral, happy, joy, sad, angry, afraid, worried, surprised, tired, determined, curious, love, proud"
ACTS = ("wave, point, reach, pickup, cheer, clap, shrug, think, hug, give, hips, cover (hides the face), nod, shake (the head), tilt (the head), bow, laugh, cry, "
        "tremble, jump, sit, crouch, kneel, sleep, lie, fall, dance, eat, sniff, stretch, swim, climb, look (searches around)")


def _example(name: str) -> str:
    return (EXAMPLES / f"{name}.js").read_text(encoding="utf-8").strip()


def brief(kind: str) -> str:
    if kind == "character":
        return CHARACTER.replace("{fox}", _example("character")).replace("{person}", _example("person"))
    if kind == "place":
        return PLACE.replace("{place}", _example("place"))
    return SCENE.replace("{moods}", MOODS).replace("{acts}", ACTS).replace("{scene}", _example("scene")).replace(
        "{bones}", "hips, chest, neck, head, armL, foreL, handL, legL, shinL, footL, the same with R, and any tail or loose bones")


# ---------------------------------------------------------------- write, look, improve

def _code(d: dict) -> str:
    code = d["code"].strip()
    if code.startswith("```"):
        code = code.split("\n", 1)[1].rsplit("```", 1)[0]
    if "function" not in code:
        raise ValueError("no program")
    return code


def _review(d: dict) -> dict:
    return {"better": d["better"], "problems": [str(x) for x in d["problems"]][:6], "code": _code(d) if "function" in d["code"] else ""}


def _sheet(files: list[str], columns: int) -> bytes:
    pictures = [cv2.imdecode(np.frombuffer(Path(f).read_bytes(), np.uint8), cv2.IMREAD_COLOR) for f in files]
    pictures += [np.zeros_like(pictures[0])] * (-len(pictures) % columns)
    whole = np.vstack([np.hstack(pictures[i:i + columns]) for i in range(0, len(pictures), columns)])
    if whole.shape[1] > 1600:
        whole = cv2.resize(whole, (1600, round(whole.shape[0] * 1600 / whole.shape[1])), interpolation=cv2.INTER_AREA)
    return cv2.imencode(".jpg", whole, [cv2.IMWRITE_JPEG_QUALITY, 86])[1].tobytes()


def _text(text: str) -> dict:
    return {"type": "text", "text": text}


def craft(kind: str, content: list[dict], show, rounds: int, spend, held: float, what: str, cancelled) -> str:
    """Have Claude write a program, then look at it and improve it. show(code) returns (picture, facts) or raises SceneError.
    The best version so far is always kept: a repair that breaks something, or looks worse, is thrown away."""
    system = [{"type": "text", "text": brief(kind), "cache_control": {"type": "ephemeral"}}]

    def write(extra: list[dict]) -> str:
        return claude.ask(system, content + extra, CODE_SCHEMA, _code, spend, held * .5, what, effort="high")

    def working(code: str, tries: int):
        """Run a program, giving Claude the error message when it fails."""
        for left in range(tries, -1, -1):
            try:
                return code, *show(code)
            except SceneError as e:
                if not left or cancelled():
                    raise EngineError(f"Claude's program for {what} did not run ({e}). Try again.") from e
                code = write([_text(f"This program failed:\n{code}\n\nThe error: {e}\n\nReply with the complete corrected program.")])
    best = working(write([]), 2)
    other = None
    for n in range(rounds + 1):
        last = n == rounds
        if cancelled() or (last and not other):
            break
        ask = list(content)
        for name, version in (("A", best), ("B", other)):
            if version:
                ask += [_text(f"Version {name}:"), claude.picture_block(version[1]),
                        _text((f"Measured: {'; '.join(version[2])}.\n" if version[2] else "") + f"Its code:\n{version[0]}")]
        if last:
            ask.append(_text("Only choose the better version this time. Leave code empty."))
        try:
            verdict = claude.ask([*system, _text(REVIEW.replace("{look}", LOOK[kind]))], ask, REVIEW_SCHEMA, _review, spend,
                                 held * (.08 if last else .3), f"the check of {what}", effort="low" if last else "high")
        except EngineError as e:
            if e.fatal and not spend_ran_out(e):
                raise
            break  # what exists already works
        if other and verdict["better"] == "B":
            best = other
        if last or not verdict["code"]:
            break
        try:
            other = working(verdict["code"], 1)
        except EngineError:
            break
    return best[0]


def spend_ran_out(e: EngineError) -> bool:
    return "limit" in str(e)


def prepare(say=lambda text: None) -> None:
    """Make sure the renderer is there. The first time, that means a download."""
    if not render3d.ready():
        say("Downloading the 3D renderer (once, about 200 MB)")
        try:
            render3d.install()
        except RenderError as e:
            raise EngineError(str(e), fatal=True) from e


def _stills(p: Project, spec: dict, size, cancelled, check: bool = False) -> tuple[list[bytes], list[str]]:
    folder = tempfile.mkdtemp()
    try:
        out = render3d.render({"kind": "stills", "size": list(size), "spec": {"style": p.style, **spec}, "folder": folder, "check": check}, cancelled)
        return [Path(f).read_bytes() for f in out["files"]], out["notes"]
    except RenderError as e:
        raise EngineError(str(e), fatal=True) from e
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def _look(p: Project, spec: dict, size, columns: int, cancelled, check: bool = False) -> tuple[bytes, list[str]]:
    files, notes = _stills(p, spec, size, cancelled, check)
    if not files:
        raise EngineError("Stopped.")
    with tempfile.TemporaryDirectory() as tmp:
        names = []
        for i, data in enumerate(files):
            names.append(str(Path(tmp) / f"{i}.jpg"))
            Path(names[-1]).write_bytes(data)
        return _sheet(names, columns), notes


# ---------------------------------------------------------------- files

def saved(p: Project, take: Take | None) -> Path | None:
    """The program behind a take, if it is one of these."""
    path = p.dir / Path(take.file).with_suffix(".json") if take and take.file else None
    return path if path and path.exists() and "three" in _load(path) else None


def _load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _save(path: Path, data: dict) -> None:
    path.write_text(json.dumps({"three": 1, **data}, ensure_ascii=False), encoding="utf-8")


def _price(what: str) -> float:
    return catalog.IMAGES["claude-3d"][what]


# ---------------------------------------------------------------- characters

def portrait(p: Project, c: Character, dest: Path, spend, cancelled, note: str = "") -> None:
    content = [_text(f"Character: {c.name} ({c.noun or 'character'}). {c.look}\nThe film's look: {style_of(p)}. The kit applies that look by itself.")]
    now = c.take("portrait")
    mine = saved(p, now)
    if note.strip() and mine:
        content += [claude.picture_block(p.dir / now.file), _text(
            f"This is the current version:\n{_load(mine)['code']}\n\nMake it again with this change, and keep everything else the same: {note.strip()}")]
    elif now and not mine:
        content += [claude.picture_block(p.dir / now.file), _text("Match the character in this portrait closely.")]
    if note.strip() and not mine:
        content.append(_text(f"Important: {note.strip()}"))
    others = [x for x in p.characters if x is not c and saved(p, x.take("portrait"))]
    if others and not mine:
        content += [claude.picture_block(p.dir / others[0].take("portrait").file), _text(
            f"This is {others[0].name}, already finished for the same film. Match its proportions and level of detail, not its design.")]

    def show(code: str):
        return _look(p, {"mode": "character", "cast": {c.name: {"code": code}}}, (400, 400), 4, cancelled)
    code = craft("character", content, show, 2, spend, _price("portrait"), f"{c.name}'s model", cancelled)
    if cancelled():
        return
    files, tall = _stills(p, {"mode": "character", "cast": {c.name: {"code": code}}, "only": 1}, (1024, 1024), cancelled, check=True)
    if files:
        dest.write_bytes(files[0])
        _save(dest.with_suffix(".json"), {"code": code, "tall": float(tall[0])})


# ---------------------------------------------------------------- places

def _place_file(p: Project, s: Scene) -> tuple[Path, str]:
    place = next((x for x in p.places if s.place and x.name.casefold() == s.place.casefold()), None)
    look = place.look if place else f"The setting of this moment, without anyone in it: {s.visual}"
    key = hashlib.sha256(repr((look, "3d")).encode()).hexdigest()[:16]
    return p.dir / f"place-{key}.json", look


def has_place(p: Project, s: Scene) -> bool:
    return _place_file(p, s)[0].exists()


def place(p: Project, s: Scene, spend, cancelled) -> Path | None:
    path, look = _place_file(p, s)
    with _guard:
        lock = _locks.setdefault(str(path), threading.Lock())
    with lock:
        if not path.exists():
            mood = p.chapters[s.chapter].mood if s.chapter < len(p.chapters) else p.mood
            here = [x.visual for x in p.scenes if x.place.casefold() == s.place.casefold()][:8] if s.place else [s.visual]
            content = [_text(f"Place: {s.place}. {look}\nMood: {mood}. The film's look: {style_of(p)}. The kit applies that look by itself.\n"
                             "What will happen here, so that the set has room and everything needed for it:\n" + "\n".join(f"- {x}" for x in here))]
            size = (800, 450) if p.aspect == "landscape" else (450, 800)
            code = craft("place", content, lambda code: _look(p, {"mode": "place", "world": code}, size, 2, cancelled), 2, spend,
                         _price("place"), f"the set for {s.place or 'this scene'}", cancelled)
            if cancelled():
                return None
            _save(path, {"code": code})
    return path


# ---------------------------------------------------------------- scenes

def _said(p: Project, s: Scene) -> list[dict]:
    v, said, lead = s.take("voice"), lines(p, s.narration), film.lead(p, s)
    if not v or len(v.segments) != len(said):
        return []
    return [{"who": who.name if who else "", "text": words, "start": round(lead + a, 3), "end": round(lead + a + d, 3)}
            for (who, _), (a, d, words) in zip(said, v.segments)]


def _spec(p: Project, s: Scene, data: dict, seconds: float) -> dict:
    said, voice = _said(p, s), s.take("voice")
    cast = {n: {"code": _load(p.dir / f)["code"]} for n, f in data["cast"].items()}
    lead, talk = film.lead(p, s), {}
    rows = [(x["who"], x["start"] - lead, x["end"] - x["start"]) for x in said if x["who"] in cast]
    if rows and voice.file:
        talk = {n: {"fps": 30, "data": [round(float(x), 3) for x in v]}
                for n, v in puppet.talking(p.dir / voice.file, rows, 30, lead, seconds).items()}
    return {"style": p.style, "world": _load(p.dir / data["place"])["code"], "cast": cast, "scene": data["code"], "duration": seconds,
            "lines": said, "talk": talk, "move": s.camera or "push_in", "air": s.atmosphere, "seed": p.seed % 1000}


def scene(p: Project, s: Scene, dest: Path, spend, cancelled, note: str = "") -> None:
    cast = {}
    for c in p.cast(s):
        model = saved(p, c.take("portrait"))
        if not model:
            raise EngineError(f"Claude has not built {c.name} in 3D yet. Draw their portrait with Claude 3D under Cast first.")
        cast[c.name] = model.name
    where = place(p, s, spend, cancelled)
    if cancelled() or not where:
        return
    seconds = film.clip_seconds(p, s)
    data = {"place": where.name, "cast": cast}
    size = (800, 450) if p.aspect == "landscape" else (450, 800)
    files, _ = _stills(p, {"mode": "place", "world": _load(where)["code"]}, size, cancelled)
    if cancelled() or not files:
        return
    content = [_text("The set, from the front (camera at +z), right (+x), left (-x) and above:")] + [claude.picture_block(x) for x in files]
    content.append(_text(f"The set's code, for exact positions:\n{_load(where)['code']}"))
    for name, file in cast.items():
        content += [_text(f"{name}, {_load(p.dir / file)['tall']:.2f} m tall:"), claude.picture_block((p.dir / file).with_suffix(".jpg"))]
    said = _said(p, s)
    content.append(_text("\n".join((
        f"Cast in this scene: {', '.join(cast) or 'nobody. Tell it with the place and props'}.",
        f"What we see: {s.visual}", f"What moves: {s.motion or 'whatever suits the moment'}", f"Suggested opening shot: {s.shot or 'your choice'}.",
        f"The scene lasts {seconds:.1f} seconds." + (" The lines, with their current times:" if said else f" Narration: {s.narration}"),
        *(f"- line {i}, {x['start']:.1f} to {x['end']:.1f}s, {x['who'] or 'narrator'}: {x['text']}" for i, x in enumerate(said))))))
    index = p.scenes.index(s)
    if index and p.scenes[index - 1].visual:
        content.append(_text(f"The scene before this one showed: {p.scenes[index - 1].visual}"))
    before = s.take("image")
    if note.strip() and saved(p, before):
        content += [claude.picture_block(p.dir / before.file), _text(
            f"This is the current version:\n{_load(saved(p, before))['code']}\n\nDo it again with this change, and keep the rest: {note.strip()}")]
    elif note.strip():
        content.append(_text(f"Important: {note.strip()}"))

    def show(code: str):
        spec = _spec(p, s, {**data, "code": code}, seconds)
        return _look(p, {**spec, "mode": "shots"}, size, 2, cancelled, check=True)
    data["code"] = craft("scene", content, show, 1, spend, _price("flat"), "this scene", cancelled)
    if cancelled():
        return
    middle = max((x for x in said if x["who"] in cast), key=lambda x: x["end"] - x["start"], default=None)
    at = (middle["start"] + middle["end"]) / 2 if middle else seconds * .5
    files, _ = _stills(p, {**_spec(p, s, data, seconds), "times": [at]}, p.size, cancelled)
    if files:
        dest.write_bytes(files[0])
        _save(dest.with_suffix(".json"), data)


def animate(p: Project, s: Scene, plan: Path, dest: Path, seconds: float, cancelled) -> None:
    data = _load(plan)
    try:
        render3d.clip(_spec(p, s, data, seconds), dest, p.size, cancelled)
    except SceneError as e:
        raise EngineError(f"This scene could not be drawn ({e}). Try it again.") from e
    except RenderError as e:
        raise EngineError(str(e), fatal=True) from e
    if not cancelled():
        shutil.copyfile(plan, dest.with_suffix(".json"))


assert media.FPS == 30  # the mouths and the renderer count in thirtieths
