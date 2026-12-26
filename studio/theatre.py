"""Claude as a 3D film crew.

Claude writes short programs with the building kit in stage/: one per character, one per place, one per scene.
The crew (crew.py) renders, measures, inspects, repairs and compares them until they are right. Characters and places
are made once and shared by the whole film, so they are identical in every scene.
The programs only ever run inside the closed-off browser of render3d.py.
"""
from __future__ import annotations

import hashlib
import json
import shutil
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

from . import blender, catalog, claude, config, crew, film, foley, looks, media, puppet, render3d, tools
from .engines import EngineError, lines, style_of
from .render3d import RenderError, SceneError
from .store import Character, Look, Place, Project, Scene, Take

EXAMPLES = Path(__file__).parent / "stage" / "examples"
BODY, FACE, SET = 400, 800, 800  # how large the pictures are that inspectors see: one view of a body, a face, and the long side of a set or shot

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

YOUR JOB: write `function build(k){ ... return k.character(c) }` for one character: the lead of a finished film, appealing at first sight and impossible to confuse with anyone else.

START FROM AN ADJUSTABLE BODY. The kit has professionally built people and creatures, with faces, hair, hands, clothes and fur that move well. Every setting you give \
becomes a slider for the person making the film.

const c = k.person({ ... }), all optional:
{person_settings}

const c = k.animal({ species, ... }), all optional:
{animal_settings}

Both return a description you can add to before k.character(c):
- c.spots: useful points on the body as [x,y,z], in the same units as your parts. People: crown, forehead, face, neck, shoulderL, chest, back, belt, hipL, handL, footL. \
Animals: crown, forehead, neck, chest, back, handL, footL, tailTip. chest, back and belt lie on the surface of the clothes or coat.
- c.on(x, y) is the point on the surface at the front of the body or clothes, c.on(x, y, 'back') behind, c.on(x, z, 'top') from above, with a fourth number to lift it off. Place badges and small things with it, so that they touch.
- ...c.wrap([[x,y,z], ...], { r:.011, color, closed:false }) gives the parts of a strap, belt, cord or scarf that lies on the body all along its way, front, side and back: the points only \
show the way round, four to nine are enough. Never draw a strap with k.curve. c.patch({ y0, y1, w0, w1, x:0, back:false, lift:.012, thick:.006, color }) gives a flat piece of cloth on the front \
or back, from height y0 down to y1, reaching w0 to each side at the top and w1 at the bottom: bibs, scarf points, aprons, pockets.
- c.pieces.push({name, mat, noFace:true, blend, detail, parts:[...]}): your own details, built with sculpted parts, each part with bone:'<joint>'. Bones: hips, chest, neck, head, \
armL, foreL, handL, legL, shinL, footL (and R), earL, tail1, tail2, tail3. A piece is one skin with one material. noFace keeps the face free of it.
- c.loose.name = {parent:'chest', at:[x,y,z], sway:1, trail:1}: a bone for something that swings. Names ending in L are mirrored.
- c.height in metres. The body is always built about 1 unit tall and scaled afterwards, so sizes in your parts are shares of the height: a hand is about .06, a button .008.
- k.control('Name', value, min, max), k.tint('Name', '#color') and k.choose('Name', 'a', ['a','b']) return the value and give your own details a slider too. Use two to six for what \
someone might want to change.

SOMETHING ELSE ENTIRELY, such as a robot, a ghost, a cloud or a talking teapot: build all of it yourself and pass k.character the full description:
{kind: 'biped', 'quadruped', 'bird' or 'floater' (no legs), height, joints: {hips, chest, neck, head, and unless a floater armL, foreL, handL, legL, shinL, footL as [x,y,z]}, tail: [[x,y,z],...], \
loose, pieces, face: {eyes:{at:[x,y,z] of the left eye, size:[rx,ry,rz], iris, lid:'#skin color', turn: degrees outward, pupil:.6, irisSize:1.1, kind:'dot' for button eyes}, \
brows:{color} or false, mouth:{at:[x,y,z] on the skin, dir:[0,0,1], width, curve:.2, teeth:false|'band'|'buck'|'fangs', shape:'soft' or 'cat'}}}. It faces +z, stands on y=0, and its left is +x. \
Eyes sit about half sunk in the surface. Never sculpt eyes or a mouth yourself.

WHAT MAKES A STAR
- Cute and warm, never creepy. Large eyes low on the face, a small mouth, soft round shapes, a big head on a small body for children and small animals. Leave the face settings near 1 \
unless the description asks for something else: they are tuned already. A wide mouth, small eyes, visible lower teeth or heavy brows make children uneasy.
- One clear outline: exaggerate one thing, such as huge ears, a tiny body or an enormous scarf. People should know the character from its shadow.
- Two or three main colors and one accent, with light and dark areas that separate head, body and legs. Avoid pure colors: reds lean to brick, blues to slate.
- Tell who they are through things: what they wear, carry, mended or collected. Three to six details of your own, in different materials, large enough to be seen from three metres.
- Details follow the body: bands wrap, straps lie on the surface, bags hang, loose things swing. Build on c.spots so that they fit. Fur lies flat by itself under pieces with \
noFace:true, so straps and scarves rest on it; other things on fur need about .02 of lift.
- Asymmetry gives life: one patch, one folded ear, a bag on one side.
- Heights in metres: grown people 1.5 to 1.85, children 1 to 1.25, small animals .6 to 1 so that they share a frame with people.
{design}
Two finished examples show the level and the conventions. Do not copy their designs.

EXAMPLE 1, a young fox:
{fox}

EXAMPLE 2, an old fisherman:
{person}

Make visuals look better than the examples: be generous with craft. Reply with a short plan (who they are, outline, colors, own details) and the code."""

HAIR = "'short'|'crop'|'bob'|'long'|'curly'|'afro'|'ponytail'|'pigtails'|'braids'|'bun'|'spiky'|'mohawk'|'wild'|'balding'|'bald'"
PERSON_SETTINGS = """{age:'toddler'|'child'|'teen'|'adult'|'elder', height: metres, build:1 (.75 slim to 1.5 broad), shoulders:1, hips:1, belly:0 to 1, skin:'#color', blush:.5, freckles:0 to 1,
 head:{size:1, width:1, jaw:1, chin:1, cheeks:1, brow:1}, ears:{size:1, out:1}, nose:{size:1, width:1, length:1, up:.3},
 eyes:{color, size:1, apart:1, height:0, tilt:0, lashes:.35, open:1}, brows:{color, thick:1, arch:1}, mouth:{size:1, lips:1, color, curve:.16},
 hair:{style:{hair}, color, tip, streak, length, volume:1, curl:0 to 1.6, fringe:'none'|'side'|'straight', part:.25, ribbon} or null, beard:{style:'stubble'|'short'|'full'|'long'|'moustache', color},
 top:{kind:'sweater'|'shirt'|'tee'|'vest'|'coat'|'hoodie'|'dress'|'robe'|'armour'|'none', color, trim, collar:'crew'|'roll'|'shirt'|'v', pattern:'stripes'|'dots'|'star'|'heart'|'patch', accent, sleeves:'short'|'none', mat:'rubber' for oilskin and raincoats, under:'#color of a roll-neck under a coat', pockets:true},
 bottom:{kind:'trousers'|'shorts'|'skirt'|'longskirt'|'dungarees'|'none', color, trim}, shoes:{kind:'boots'|'shoes'|'trainers'|'sandals'|'bare', color, high:1},
 hat:{kind:'beanie'|'cap'|'flatcap'|'straw'|'wizard'|'crown'|'bow'|'hood', color, trim}, glasses:{color}, scarf:{color}, cape:{color}, bag:{color}}"""
ANIMAL_SETTINGS = """species: fox, cat, dog, bear, rabbit, mouse, wolf, lion, tiger, deer, pig, elephant, dragon, dinosaur, frog, owl, bird, penguin, monster. Start from the nearest one and change it: a badger is a \
bear with stripes, a red panda a cat with a bushy ringed tail.
{stands:2 or 4 legs, height: metres, coat:'fur'|'scale'|'feather'|'skin'|'wool', color, belly, accent, young:.85 (0 grown to 1 baby), build:1, tummy:1, legs:1, fluff:1,
 head:{size:1, width:1, cheeks:1, tufts:0 to 1}, muzzle:{length:.4, width:1, height:1, color, beak:'#color'}, nose:{size:1, color, snout:true},
 ears:{kind:'pointed'|'round'|'long'|'floppy'|'leaf'|'fins'|'tufts'|'huge'|'none', size:1, inside, tip}, eyes:{color, size:1, apart:1, lashes:0, slit:true}, brows:{thick:1, color},
 mouth:{size:1, teeth:false|'buck'|'fangs', shape:'cat'|'soft'}, tail:{kind:'bushy'|'thin'|'tuft'|'curl'|'stub'|'puff'|'bare'|'thick'|'spade'|'fan'|'none', length:1, tip},
 horns:{kind:'straight'|'curved'|'spiral'|'buds'|'antlers'|'tusks', color, size:1}, wings:{kind:'bat'|'bird'|'flipper', color, size:1}, crest:'#color', mane:'#color', mask:'#color of the face', socks:'#color', stripes:'#color', spots:'#color', claws:'#color'}"""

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
k.flower({height,color,center}), k.house({w,d,h,wall,roof,trim,lit,door,chimney,style:'plaster'|'timber'|'boards',shutters:'#color',doorColor,sign:'fish'|'bread'|'anchor'|'cup',balcony:true,plants,seed}) with its door to +z, \
k.boat({length,color,stripe,below,rig:'sail'|'furled'|'cabin'|'none',sail,seed}) with its waterline at y=0 and its bow to +z, k.lantern({size,color,power}). They return an \
object: set its position and add it.
- k.scatter([objectA, objectB], count, r=>[x,z] or null to skip, {scale:[.7,1.3], seed}) places many cheaply. r() gives chance. Use it for trees, rocks, \
flowers and bushes. Make two or three variants, not one per copy.
- Every shape takes {at:[x,y,z], rot:[degrees]} last: k.box([w,h,d], material, {at,rot,round}), k.ball(r, material, {at}), k.cylinder(bottom, top, height, material, {at}), \
k.lathe([[radius,y],...], material) for turned things, k.tube(points, radius, material), k.extrude([[x,y],...], depth, material), \
k.sculpt(parts, {mat, blend, detail, at, rot}), k.group_(...objects), k.leaves([[x,y,z,radius],...], {size,color,tip}).
- k.add(object) puts it in the world. k.lamp({at,color,power:6,reach:9,flicker:.15}) is a light: power 3 to 8 indoors, up to 15 outdoors. k.mesh(geometry, material, {at,rot}) takes any three.js geometry. k.animate(t=>{...}) moves things, t in seconds.

WHAT MAKES IT WORK
- One clear idea and landmark, then layers: large shapes, medium, small clutter. Things near the edges frame the shot. Give each house in a street another style, height, color and seed, and turn it a little. Boats lie 5 m or more from a quay, or its edge hides them. Far shapes close the horizon on \
every side, including behind the camera at +z.
- A limited palette with one accent. Vary each copy's color, size and turn a little. Real places are worn, leaning and overgrown.
- Something always moves: water, boats, birds, smoke, washing, leaves.
- Glow and lamps color everything near them, so keep them small. Real sizes: doors 2 m, tables .75 m, crates .5 m. Furniture stands on the floor. Nothing floats or cuts through something else.
{design}- Give the person making the film sliders for what they may want to change: k.control('Name', value, min, max), k.tint('Name', '#color'), k.choose('Name', 'a', ['a','b']) return the value. Three to eight.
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
- hold(t, object, {by:'R'|'L'|'mouth', until, upright, raise:0 to 1, offset}): carries a prop, which hangs from its own origin. Origin at the grip. \
When it is let go it falls onto what is below. To hand it over, let the next person hold the same object from that moment.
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

SOUND: s.sound(t, kind, {level:.6, for: seconds, size, at:[x,y,z]}) for things that make a noise. Footsteps, effects, claps and landings make their own. Two to six well placed ones: {sounds}.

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

MOODS = "neutral, happy, joy, sad, angry, afraid, worried, surprised, tired, determined, curious, love, proud"
ACTS = ("wave, point, reach, pickup, cheer, clap, shrug, think, hug, give, hips, blow (into something held at the mouth: whistle, horn, dandelion), cover (hides the face), nod, shake (the head), tilt (the head), bow, laugh, cry, "
        "startle (jumps back a little), tremble, jump, sit, crouch, kneel, sleep, lie, fall, dance, eat, sniff, stretch, swim, climb, look (searches around)")


def _example(name: str) -> str:
    return (EXAMPLES / f"{name}.js").read_text(encoding="utf-8").strip()


def brief(kind: str, design: str | tuple[str, str] = "film") -> str:
    """What the maker of this kind of work is told. It stays the same within a film, so that it can be cached."""
    note = design if isinstance(design, tuple) else catalog.DESIGNS.get(design, catalog.DESIGNS["film"])
    told = f"- This film's design type is {note[0]}: {note[1]} The kit already applies its proportions, eyes and materials to whatever you build, so choose shapes and colors that suit it.\n"
    if kind == "character":
        return (CHARACTER.replace("{person_settings}", PERSON_SETTINGS.replace("{hair}", HAIR)).replace("{animal_settings}", ANIMAL_SETTINGS)
                .replace("{design}", told).replace("{fox}", _example("character")).replace("{person}", _example("person")))
    if kind == "place":
        return PLACE.replace("{design}", told).replace("{place}", _example("place"))
    return SCENE.replace("{moods}", MOODS).replace("{acts}", ACTS).replace("{scene}", _example("scene")).replace("{sounds}", ", ".join(k for k in foley.LEVEL if not k.startswith("step_"))).replace(
        "{bones}", "hips, chest, neck, head, armL, foreL, handL, legL, shinL, footL, the same with R, and any tail or loose bones")


# ---------------------------------------------------------------- pictures for the crew

def _join(files: list[bytes], columns: int, wide: int = 1600) -> bytes:
    pictures = [cv2.imdecode(np.frombuffer(f, np.uint8), cv2.IMREAD_COLOR) for f in files]
    pictures += [np.zeros_like(pictures[0])] * (-len(pictures) % columns)
    whole = np.vstack([np.hstack(pictures[i:i + columns]) for i in range(0, len(pictures), columns)])
    if whole.shape[1] > wide:
        whole = cv2.resize(whole, (wide, round(whole.shape[0] * wide / whole.shape[1])), interpolation=cv2.INTER_AREA)
    return cv2.imencode(".jpg", whole, [cv2.IMWRITE_JPEG_QUALITY, 88])[1].tobytes()


def _text(text: str) -> dict:
    return {"type": "text", "text": text}


def prepare(say=lambda text: None) -> None:
    """Make sure the renderer is there. The first time, that means a download."""
    if not render3d.ready():
        say("Downloading the 3D renderer (once, about 200 MB)")
        try:
            render3d.install()
        except RenderError as e:
            raise EngineError(str(e), fatal=True) from e


def _run(p: Project, spec: dict, size, cancelled, **more) -> tuple[list[bytes], dict]:
    """Pictures of a character, place or scene, with what was measured."""
    folder = tempfile.mkdtemp()
    try:
        out = render3d.render({"kind": "stills", "size": list(size), "spec": {"style": p.style, "design": looks.spec(p), **spec}, "folder": folder, **more}, cancelled)
        if cancelled():
            raise EngineError("Stopped.")
        return [Path(f).read_bytes() for f in out["files"]], out
    except RenderError as e:
        raise EngineError(str(e), fatal=True) from e
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def _both(first, second):
    """Two renders at once: they are separate processes."""
    with ThreadPoolExecutor(2) as pool:
        a, b = pool.submit(first), pool.submit(second)
        return a.result(), b.result()


# ---------------------------------------------------------------- files

def saved(p: Project, take: Take | None) -> Path | None:
    """The program behind a take, if it is one of these."""
    path = p.dir / Path(take.file).with_suffix(".json") if take and take.file else None
    return path if path and path.exists() and "three" in _load(path) else None


def _load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _save(path: Path, data: dict) -> None:
    config.put(path, json.dumps({"three": 1, **data}, ensure_ascii=False))


def _price(p: Project, what: str) -> float:
    return catalog.crew_cost("claude-3d", what, p.care)


def _mark(*parts) -> str:
    return hashlib.sha256(repr(parts).encode()).hexdigest()[:16]


def asked(p: Project, holder) -> str:
    """A fingerprint of what the person asked for. When it changes, the version made from it is out of date."""
    if isinstance(holder, Scene):
        return _mark(holder.visual, holder.motion, holder.narration, holder.place, sorted(c.name for c in p.cast(holder)))
    return _mark(holder.wish if isinstance(holder, Look) else holder.look)


def _work(p: Project, kind: str, holder, what: str, system: str, content: list, show, spend, cancelled, brief_: str, start: str = "") -> crew.Result:
    log = crew.Log(p.dir, f"{kind}:{holder.id}", kind)
    return crew.Work(kind, what, system, content, show, spend, cancelled, log, p.care, brief_, start).run()


def _finish(p: Project, holder, take: Take, made: crew.Result) -> None:
    """What the crew knows about a version it made."""
    take.issues, take.good, take.brief = [f"{x.where}: {x.seen}" for x in made.left], made.good, asked(p, holder)


def film_of(p: Project) -> str:
    name, told = looks.told(p)
    return f"The film's look is {style_of(p)}, and its design type is {name}: {told} The kit applies both by itself."


# ---------------------------------------------------------------- a design type of the film's own

POSE = """function direct(k, s) { const A = Object.values(s.actors), n = A.map(a => a.name); A.forEach((a, i) => a.place((i - (A.length - 1) / 2) * .8, 0, i ? -10 : 10).feel(0, 'happy').do(.2, i ? 'hips' : 'wave', { for: 2 }).look(0, 'camera'))
  s.shot(0, { on: n, size: 'full', angle: 8, height: 'eye', amount: .4 }); n.forEach((who, i) => s.shot(2 + i * 2, { on: [who], size: 'close', angle: i ? -18 : 18 })) }"""


def _sample(p: Project) -> dict:
    """Two characters in a set, to show a design type on: the film's own if they exist."""
    mine, place = [c for c in p.characters if saved(p, c.take("portrait"))][:2], next((x for x in p.places if saved(p, x.take("set"))), None)
    cast = {c.name: _actor(p, c) for c in mine} or {"Person": {"code": _example("person")}, "Fox": {"code": _example("character")}}
    world = {"world": _load(saved(p, place.take("set")))["code"], "tweaks": place.tweaks} if place else {"world": _example("place")}
    return {**world, "cast": cast, "scene": POSE, "duration": 2 + 2 * len(cast), "seed": p.seed % 1000, "lines": [], "talk": {}}


def _show_look(p: Project, code: str, tweaks: dict, cancelled) -> crew.Shown:
    try:
        design = {**looks.check(json.loads(code)), "tweaks": tweaks}
    except (ValueError, KeyError, TypeError) as e:
        raise SceneError(str(e)) from e
    spec = {**_sample(p), "design": design}
    (views, _), (place, _) = _both(lambda: _run(p, {**spec, "times": [1.0, *(3.0 + 2 * i for i in range(len(spec["cast"])))]}, _wide(p), cancelled),
                                   lambda: _run(p, {"mode": "place", "world": spec["world"], "tweaks": spec.get("tweaks", {}), "design": design, "only": [0]}, _wide(p), cancelled))
    return crew.Shown([("Characters in a set, in this design type", views[0]), ("Their faces, close", _join(views[1:], 2)), ("The set alone", place[0])])


def imagine(p: Project, take: Take, spend, cancelled, note: str = "") -> None:
    """The art director turns someone's words into a design type."""
    brief_ = (f"The design type to create: {p.look.wish.strip() or p.look_notes.strip() or 'the one that suits this film best'}\nThe film: {p.title}. {p.idea[:700]}\n"
              f"Light, lines and color of the pictures follow the look '{style_of(p)}', unless your finish says otherwise.")
    content, now = [_text(brief_)], saved(p, p.look.model)
    if note.strip():
        if now:
            take.tweaks = dict(p.look.tweaks)
            content += [claude.picture_block(p.dir / p.look.model.file), _text(f"This is the current design type:\n{_load(now)['code']}\nThe person changed these values by hand, and they stay: {json.dumps(take.tweaks)}")]
        content.append(_text(f"Make it with this change, and keep the rest: {note.strip()}"))
        brief_ += f"\nThe person making the film also asked for: {note.strip()}"
    keep = [k for k in looks.SCHEMA["required"] if k != "plan"]
    made = crew.Work("look", "the design type", looks.BRIEF, content, lambda code: _show_look(p, code, take.tweaks, cancelled), spend, cancelled, crew.Log(p.dir, "look:look", "look"),
                     p.care, brief_, parse=lambda d: json.dumps({k: d[k] for k in keep}, ensure_ascii=False, indent=1), schema=looks.SCHEMA).run()
    save_look(p, made.code, take, cancelled)
    _finish(p, p.look, take, made)


def save_look(p: Project, code: str, take: Take, cancelled) -> None:
    dest = p.dir / take.file
    try:
        data = looks.check(json.loads(code))
    except (ValueError, KeyError, TypeError) as e:
        raise SceneError(str(e)) from e
    files, _ = _run(p, {**_sample(p), "design": {**data, "tweaks": take.tweaks}, "times": [1.0]}, _wide(p), cancelled)
    config.put(dest, files[0])
    _save(dest.with_suffix(".json"), {"code": json.dumps(data, ensure_ascii=False, indent=1), "faults": [], "controls": looks.controls(data)})


# ---------------------------------------------------------------- characters

def _actor(p: Project, c: Character) -> dict:
    model = saved(p, c.take("portrait"))
    return {"code": _load(model)["code"], "tweaks": c.tweaks} if model else {}


def _show_character(p: Project, c: Character, code: str, tweaks: dict, cancelled) -> crew.Shown:
    spec = {"mode": "character", "cast": {c.name: {"code": code, "tweaks": tweaks}}}
    (views, out), (faces, _) = _both(lambda: _run(p, spec, (BODY, BODY), cancelled, check=True),
                                     lambda: _run(p, {**spec, "only": [12, 13, 14, 15]}, (FACE, FACE), cancelled))
    tall, *faults = out["notes"]
    return crew.Shown([("The whole character from several sides, moving, and with different feelings", _join(views, 4)),
                       ("The face, large: calm, happy, from the side, and sad", _join(faces, 2))], faults, [f"height {tall} m"])


def portrait(p: Project, c: Character, take: Take, spend, cancelled, note: str = "") -> None:
    brief_ = f"Character: {c.name} ({c.noun or 'character'}). {c.look}\n{film_of(p)}"
    content, now = [_text(brief_)], c.take("portrait")
    mine = saved(p, now)
    if note.strip() and mine:
        take.tweaks = dict(now.tweaks)
        content += [claude.picture_block(p.dir / now.file), _text(
            f"This is the current version:\n{_load(mine)['code']}\n\nMake it again with this change, and keep everything else the same: {note.strip()}")]
        brief_ += f"\nThe person making the film also asked for this change: {note.strip()}"
    elif now and not mine:
        content += [claude.picture_block(p.dir / now.file), _text("Match the character in this portrait closely.")]
    if note.strip() and not mine:
        content.append(_text(f"Important: {note.strip()}"))
        brief_ += f"\nImportant: {note.strip()}"
    others = [x for x in p.characters if x is not c and saved(p, x.take("portrait"))]
    if others and not mine:
        content += [claude.picture_block(p.dir / others[0].take("portrait").file), _text(
            f"This is {others[0].name}, already finished for the same film. Match its proportions and level of detail, not its design.")]
    made = _work(p, "character", c, f"{c.name}'s model", brief("character", looks.told(p)), content,
                 lambda code: _show_character(p, c, code, take.tweaks, cancelled), spend, cancelled, brief_)
    save_portrait(p, c, made.code, take, cancelled)
    _finish(p, c, take, made)


def save_portrait(p: Project, c: Character, code: str, take: Take, cancelled) -> None:
    """The picture and the sliders of a character's program."""
    dest = p.dir / take.file
    files, out = _run(p, {"mode": "character", "cast": {c.name: {"code": code, "tweaks": take.tweaks}}, "only": 16}, (1024, 1024), cancelled, check=True, controls=True)
    config.put(dest, files[0])
    _save(dest.with_suffix(".json"), {"code": code, "tall": float(out["notes"][0]), "faults": out["notes"][1:], "controls": out["controls"]["cast"][c.name]})


# ---------------------------------------------------------------- places

def place_of(p: Project, s: Scene) -> Place:
    """The place where a scene is set. Scenes without a named place get one of their own."""
    found = next((x for x in p.places if s.place and x.name.casefold() == s.place.casefold()), None)
    if not found:
        found = Place(name=s.place or f"Scene {p.scenes.index(s) + 1}", look=f"The setting of this moment, without anyone in it: {s.visual}")
        s.place = found.name
        p.places.append(found)
    return found


def has_place(p: Project, s: Scene) -> bool:
    place = next((x for x in p.places if s.place and x.name.casefold() == s.place.casefold()), None)
    return bool(place and saved(p, place.take("set")))


def _wide(p: Project) -> tuple[int, int]:
    long, short = SET, SET * 9 // 32 * 2
    return (long, short) if p.aspect == "landscape" else (short, long)


def _show_place(p: Project, code: str, tweaks: dict, cancelled) -> crew.Shown:
    views, out = _run(p, {"mode": "place", "world": code, "tweaks": tweaks}, _wide(p), cancelled, check=True)
    return crew.Shown([("The set from the front, from the right, from the left and from above", _join(views, 2))], out["notes"])


def build_place(p: Project, place: Place, take: Take, spend, cancelled, note: str = "") -> None:
    here = [x for x in p.scenes if x.place.casefold() == place.name.casefold()]
    mood = p.chapters[here[0].chapter].mood if here and here[0].chapter < len(p.chapters) else p.mood
    brief_ = (f"Place: {place.name}. {place.look}\nMood: {mood}. {film_of(p)}\n"
              "What will happen here, so that the set has room and everything needed for it:\n" + "\n".join(f"- {x.visual}" for x in here[:8]))
    content, now = [_text(brief_)], saved(p, place.take("set"))
    if note.strip() and now:
        take.tweaks = dict(place.tweaks)
        content += [claude.picture_block(p.dir / place.take("set").file), _text(
            f"This is the current version:\n{_load(now)['code']}\n\nMake it again with this change, and keep everything else the same: {note.strip()}")]
    if note.strip():
        brief_ += f"\nThe person making the film also asked for: {note.strip()}"
        if not now:
            content.append(_text(f"Important: {note.strip()}"))
    made = _work(p, "place", place, f"the set for {place.name}", brief("place", looks.told(p)), content,
                 lambda code: _show_place(p, code, take.tweaks, cancelled), spend, cancelled, brief_)
    save_place(p, made.code, take, cancelled)
    _finish(p, place, take, made)


def save_place(p: Project, code: str, take: Take, cancelled) -> None:
    dest, (w, h) = p.dir / take.file, p.size
    files, out = _run(p, {"mode": "place", "world": code, "tweaks": take.tweaks, "only": 0}, (w * 2 // 3 // 2 * 2, h * 2 // 3 // 2 * 2), cancelled, check=True, controls=True)
    config.put(dest, files[0])
    _save(dest.with_suffix(".json"), {"code": code, "faults": out["notes"], "controls": out["controls"]["world"]})


# ---------------------------------------------------------------- scenes

def _said(p: Project, s: Scene) -> list[dict]:
    v, said, lead = s.take("voice"), lines(p, s.narration), film.lead(p, s)
    if not v or len(v.segments) != len(said):
        return []
    return [{"who": who.name if who else "", "text": words, "start": round(lead + a, 3), "end": round(lead + a + d, 3)}
            for (who, _), (a, d, words) in zip(said, v.segments)]


def _parts(p: Project, s: Scene, data: dict) -> tuple[dict, dict]:
    """The place and cast of a scene as they are now. A character rebuilt later appears in the scene by themselves."""
    place = next((x for x in p.places if x.name.casefold() == s.place.casefold()), None)
    world = saved(p, place.take("set")) if place else None
    where = {"world": _load(world or p.dir / data["place"])["code"], "tweaks": place.tweaks if world else {}}
    cast = {}
    for name, file in data["cast"].items():
        c = next((x for x in p.characters if x.name == name), None)
        cast[name] = (_actor(p, c) if c else {}) or {"code": _load(p.dir / file)["code"]}
    return where, cast


def scene_spec(p: Project, s: Scene, data: dict, seconds: float, tweaks: dict | None = None) -> dict:
    where, cast = _parts(p, s, data)
    said, voice, lead, talk = _said(p, s), s.take("voice"), film.lead(p, s), {}
    rows = [(x["who"], x["start"] - lead, x["end"] - x["start"]) for x in said if x["who"] in cast]
    if rows and voice.file:
        shapes = puppet.speech(p.dir / voice.file, rows, 30, lead, seconds)
        talk = {n: {"fps": 30, "data": [round(float(x), 3) for x in v], "mouth": [[round(float(x), 2) for x in row] for row in shapes[n]]}
                for n, v in puppet.talking(p.dir / voice.file, rows, 30, lead, seconds).items()}
    return {"style": p.style, "design": looks.spec(p), **where, "cast": cast, "scene": data["code"], "direct": s.tweaks if tweaks is None else tweaks, "duration": seconds,
            "lines": said, "talk": talk, "move": s.camera or "push_in", "air": s.atmosphere, "seed": p.seed % 1000}


def stamp(p: Project, s: Scene, moving: bool = True) -> str:
    """A fingerprint of everything a clip is made from, so that a change anywhere marks exactly the clips it touches."""
    picture, voice = s.take("image"), s.take("voice")
    plan = saved(p, picture)
    if not plan:
        return ""
    data = _load(plan)
    place = next((x for x in p.places if x.name.casefold() == s.place.casefold()), None)
    cast = [(n, c.take("portrait").id, sorted(c.tweaks.items())) if (c := next((x for x in p.characters if x.name == n), None)) and c.take("portrait") else n for n in data["cast"]]
    world = (place.take("set").id, sorted(place.tweaks.items())) if place and place.take("set") else data["place"]
    how = (p.renderer, p.quality) if moving else ()
    return _mark(picture.id, sorted(s.tweaks.items()), cast, world, voice.id if voice else "", round(film.clip_seconds(p, s), 2), p.style, looks.mark(p), p.size, s.camera, s.atmosphere, how)


def _show_scene(p: Project, s: Scene, data: dict, tweaks: dict, seconds: float, cancelled) -> crew.Shown:
    spec = scene_spec(p, s, data, seconds, tweaks)
    (views, out), (faces, _) = _both(lambda: _run(p, {**spec, "mode": "shots"}, _wide(p), cancelled, check=True, controls=True),
                                     lambda: _run(p, {**spec, "mode": "faces"}, (FACE * 4 // 5, FACE * 4 // 5), cancelled) if data["cast"] else ([], {}))
    shots = out["controls"]["shots"]
    each = max(1, round(len(views) / max(1, min(8, len(shots)))))
    pictures = [(f"Pictures of the shots in order, {each} of each shot, left to right and then down", _join(views, 2 if each == 2 else 3))]
    if faces:
        pictures.append(("A closer look at the faces", _join(faces, 2)))
    said = _said(p, s)
    return crew.Shown(pictures, out["notes"], [f"shot {i + 1} runs {x['t']:.1f} to {x['end']:.1f} s ({x['size']}, on {', '.join(x['on']) or 'the place'})" for i, x in enumerate(shots)]
                      + [f"{x['who'] or 'the narrator'} says \"{x['text']}\" from {x['start']:.1f} to {x['end']:.1f} s" for x in said])


def scene(p: Project, s: Scene, take: Take, spend, cancelled, note: str = "") -> None:
    cast = {}
    for c in p.cast(s):
        model = saved(p, c.take("portrait"))
        if not model:
            raise EngineError(f"Claude has not built {c.name} in 3D yet. Draw their portrait with Claude 3D under Cast first.")
        cast[c.name] = model.name
    set_ = place_of(p, s)
    where = saved(p, set_.take("set"))
    if not where:
        raise EngineError(f"Claude has not built {set_.name} yet. Build it under Places first.")
    seconds = film.clip_seconds(p, s)
    data = {"place": where.name, "cast": cast}
    size = _wide(p)
    files, _ = _run(p, {"mode": "place", "world": _load(where)["code"], "tweaks": set_.tweaks}, size, cancelled)
    content = [_text("The set, from the front (camera at +z), right (+x), left (-x) and above:")] + [claude.picture_block(x) for x in files]
    content.append(_text(f"The set's code, for exact positions:\n{_load(where)['code']}"))
    for name, file in cast.items():
        content += [_text(f"{name}, {_load(p.dir / file)['tall']:.2f} m tall:"), claude.picture_block((p.dir / file).with_suffix(".jpg"))]
    said = _said(p, s)
    story = "\n".join((
        f"Cast in this scene: {', '.join(cast) or 'nobody. Tell it with the place and props'}.",
        f"What we see: {s.visual}", f"What moves: {s.motion or 'whatever suits the moment'}", f"Suggested opening shot: {s.shot or 'your choice'}.",
        f"The scene lasts {seconds:.1f} seconds." + (" The lines, with their current times:" if said else f" Narration: {s.narration}"),
        *(f"- line {i}, {x['start']:.1f} to {x['end']:.1f}s, {x['who'] or 'narrator'}: {x['text']}" for i, x in enumerate(said))))
    content.append(_text(story))
    brief_ = f"{story}\n{film_of(p)}\nThe cast: " + " ".join(f"{c.name}: {c.look}" for c in p.cast(s))
    index = p.scenes.index(s)
    if index and p.scenes[index - 1].visual:
        content.append(_text(f"The scene before this one showed: {p.scenes[index - 1].visual}"))
    before = s.take("image")
    if note.strip() and saved(p, before):
        take.tweaks = dict(before.tweaks)
        content += [claude.picture_block(p.dir / before.file), _text(
            f"This is the current version:\n{_load(saved(p, before))['code']}\n\nDo it again with this change, and keep the rest: {note.strip()}")]
    elif note.strip():
        content.append(_text(f"Important: {note.strip()}"))
    if note.strip():
        brief_ += f"\nThe person making the film also asked for: {note.strip()}"
    made = _work(p, "scene", s, f"scene {index + 1}", brief("scene", looks.told(p)), content,
                 lambda code: _show_scene(p, s, {**data, "code": code}, take.tweaks, seconds, cancelled), spend, cancelled, brief_)
    data["code"] = made.code
    save_scene(p, s, data, take, cancelled)
    _finish(p, s, take, made)


def save_scene(p: Project, s: Scene, data: dict, take: Take, cancelled) -> None:
    """The picture, sliders and sounds of a scene's program."""
    dest, seconds = p.dir / take.file, film.clip_seconds(p, s)
    spec = scene_spec(p, s, data, seconds, take.tweaks)
    files, out = _run(p, {**spec, "times": [None]}, p.size, cancelled, check=True, controls=True, noises=True)
    config.put(dest, files[0])
    _save(dest.with_suffix(".json"), {**{k: v for k, v in data.items() if k != "three"}, "faults": out["notes"], "controls": out["controls"]["scene"],
                                      "shots": out["controls"]["shots"], "noises": out["noises"], "moment": out["controls"].get("moment", seconds / 2)})


def own_code(p: Project, holder, code: str, take: Take, cancelled) -> None:
    """A version someone wrote or changed by hand. It has to run, and that is all."""
    try:
        if isinstance(holder, Look):
            save_look(p, code, take, cancelled)
        elif isinstance(holder, Character):
            save_portrait(p, holder, code, take, cancelled)
        elif isinstance(holder, Scene):
            save_scene(p, holder, {**_load(saved(p, holder.take("image"))), "code": code}, take, cancelled)
        else:
            save_place(p, code, take, cancelled)
    except SceneError as e:
        raise EngineError(f"That code does not run: {e}") from e


def redraw(p: Project, holder, cancelled) -> None:
    """New pictures after someone moved a slider. Costs nothing."""
    take = holder.model
    code = _load(saved(p, take))["code"]
    if isinstance(holder, Scene):
        take.made_from = ""
        refresh(p, holder, cancelled)
    else:
        own_code(p, holder, code, take, cancelled)


def refresh(p: Project, s: Scene, cancelled) -> dict:
    """Bring a scene's still picture, sliders and sounds up to date with its cast, place and settings. Costs nothing."""
    take = s.take("image")
    plan, now = saved(p, take), stamp(p, s, moving=False)
    if take.made_from != now:
        try:
            save_scene(p, s, _load(plan), take, cancelled)
        except SceneError as e:
            raise EngineError(f"This scene no longer works with its cast or place ({e}). Ask Claude to make it again.") from e
        take.made_from = now
    return _load(plan)


def stage(p: Project, x) -> dict:
    """A part as the live view shows it."""
    look = {"style": p.style, "design": looks.spec(p)}
    if isinstance(x, Look):
        return {"kind": "look", "tweaks": x.tweaks, "spec": {**look, **_sample(p)}}
    if isinstance(x, Character):
        return {"kind": "character", "name": x.name, "tweaks": x.tweaks, "spec": {**look, "cast": {x.name: _actor(p, x)}}}
    if isinstance(x, Scene):
        data, seconds = _load(saved(p, x.model)), film.clip_seconds(p, x)
        voice = x.take("voice")
        return {"kind": "scene", "tweaks": x.tweaks, "spec": scene_spec(p, x, data, seconds), "voice": voice.file if voice else "", "lead": film.lead(p, x)}
    return {"kind": "place", "tweaks": x.tweaks, "spec": {**look, "world": _load(saved(p, x.model))["code"], "tweaks": x.tweaks, "cast": {}}}


def film_still(p: Project, s: Scene, dest: Path, cancelled) -> None:
    data, seconds = refresh(p, s, cancelled), film.clip_seconds(p, s)
    try:
        blender.still(scene_spec(p, s, data, seconds), min(data.get("moment", seconds / 2), seconds - .1), dest, p.size, "best" if p.quality == "best" else "good", cancelled)
    except (RenderError, SceneError) as e:
        raise EngineError(str(e)) from e


def export(p: Project, s: Scene, dest: Path, cancelled) -> None:
    data = refresh(p, s, cancelled)
    try:
        blender.export(scene_spec(p, s, data, film.clip_seconds(p, s)), dest, p.size, cancelled)
    except (RenderError, SceneError) as e:
        raise EngineError(str(e)) from e


def animate(p: Project, s: Scene, dest: Path, seconds: float, cancelled, progress=None) -> None:
    data = refresh(p, s, cancelled)
    try:
        spec = scene_spec(p, s, data, seconds)
        if p.renderer == "film":
            blender.clip(spec, dest, p.size, p.quality, cancelled, progress)
        else:
            began = time.monotonic()
            render3d.clip(spec, dest, p.size, cancelled)
            if not cancelled():
                tools.learn("quick", (time.monotonic() - began) / seconds / (p.size[0] * p.size[1] / 1e6))
    except SceneError as e:
        raise EngineError(f"This scene could not be drawn ({e}). Try it again.") from e
    except RenderError as e:
        raise EngineError(str(e), fatal=True) from e
    if not cancelled():
        shutil.copyfile(saved(p, s.take("image")), dest.with_suffix(".json"))


assert media.FPS == 30  # the mouths and the renderer count in thirtieths
