"""Design types that someone describes in their own words: the rules an art director's answer has to follow, and its sliders.

A design is plain data: a ready-made type to start from, how bodies differ from it, what things are made of, and the
finish of the picture. stage/designs.js applies it, so changing one never needs new characters, sets or scenes."""
from __future__ import annotations

import json

from . import catalog
from .store import Project

# setting: (label, lowest, highest, what it does). 1 is as in the base type.
BODY = {
    "head": ("Head", .7, 1.6, "size of the head against the body"),
    "eyes": ("Eyes", .4, 1.4, "size of the eyes"),
    "pupils": ("Pupils", .6, 1.3, "size of the pupil inside the iris. Bigger is softer and more lovable"),
    "nose": ("Nose", .2, 1.6, "size of the nose"),
    "mouth": ("Mouth", .5, 1.4, "width of the mouth"),
    "lips": ("Lips", 0, 1.6, "fullness of the lips, 0 is a simple line"),
    "lashes": ("Lashes", 0, 2, "length of the lashes"),
    "ears": ("Ears", .5, 1.6, "size of the ears"),
    "cheeks": ("Cheeks", .7, 1.4, "roundness of the cheeks"),
    "blush": ("Blush", 0, 2, "redness of the cheeks"),
    "build": ("Build", .7, 1.4, "slim to broad"),
    "legs": ("Animals' legs", .6, 1.4, "length of animals' legs"),
    "muzzle": ("Animals' muzzle", .4, 1.6, "length of animals' muzzles"),
    "young": ("Animals' youth", .4, 1.15, "how baby-like animals are shaped"),
    "fur": ("Fur length", 0, 1.8, "length of real fur. Only counts where bodies are still made of fur"),
}
# what is made of something: (label, what the kit calls it)
THINGS = {
    "bodies": ("Bodies", "skin, fur, feathers and scales"), "hair": ("Hair", "hair and beards"), "clothes": ("Clothes", "cloth, wool, leather and raincoats"),
    "details": ("Small parts", "buttons, buckles and other small parts of characters"), "ground": ("Ground", "earth, sand and snow"), "plants": ("Plants", "leaves and grass"),
    "buildings": ("Buildings", "walls, stone and plaster"), "timber": ("Timber", "planks, furniture and boats"), "fabrics": ("Fabrics", "curtains, rugs and sails"),
    "objects": ("Objects", "everything else in the set"),
}
MATERIALS = {
    "as in the base": "whatever the base type uses", "plush": "soft short pile", "felt": "matted wool fibres", "knit": "yarn in rows of stitches", "velvet": "deep color with glowing edges",
    "cloth": "woven fabric", "leather": "worn leather", "clay": "plasticine with fingerprints", "vinyl": "smooth glossy plastic", "rubber": "satin rubber",
    "porcelain": "glazed china", "paint": "gouache in brush strokes", "paper": "matte paper with a fine grain", "wood": "carved, painted wood with grain", "stone": "rough stone",
    "metal": "brushed metal", "gold": "polished gold", "faceted": "crisp folded facets",
}
FINISH = {
    "outline": ("Ink outline", 0, 1.6, "thickness of drawn outlines"),
    "paint": ("Brush strokes", 0, 3, "how painted the whole picture looks"),
    "paper": ("Paper texture", 0, 1, "paper that shows through the picture"),
    "halftone": ("Print dots", 0, 1, "comic print dots in the shadows"),
    "grain": ("Film grain", 0, .08, "film grain"),
    "steps": ("Moves in steps", 1, 4, "1 moves smoothly, 2 is like stop motion, 3 and 4 are choppier"),
    "color": ("Color strength", .3, 1.4, "1 is natural"),
    "contrast": ("Contrast", .85, 1.3, "1 is natural"),
    "glow": ("Glow", 0, .8, "soft light around bright things, .3 is normal"),
    "blur": ("Background blur", 0, 2, "1 is normal, 1.8 looks like a miniature"),
    "vignette": ("Dark corners", 0, .5, "darkening toward the corners, .15 is normal"),
}
SHADING = {"soft": "Soft light and shadow", "flat": "Two or three flat tones, as in drawn animation"}
EYES = {"glossy": "Big glossy eyes", "button": "Small black button eyes"}


def _numbers(table: dict) -> dict:
    return {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["setting", "value"],
                                       "properties": {"setting": {"type": "string", "enum": list(table)}, "value": {"type": "number"}}}}


SCHEMA = {"type": "object", "additionalProperties": False, "required": ["plan", "name", "note", "base", "eyes", "shading", "body", "materials", "finish"], "properties": {
    "plan": {"type": "string"}, "name": {"type": "string"}, "note": {"type": "string"}, "base": {"type": "string", "enum": list(catalog.DESIGNS)},
    "eyes": {"type": "string", "enum": list(EYES)}, "shading": {"type": "string", "enum": list(SHADING)}, "body": _numbers(BODY), "finish": _numbers(FINISH),
    "materials": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["what", "made_of"], "properties": {
        "what": {"type": "string", "enum": list(THINGS)}, "made_of": {"type": "string", "enum": list(MATERIALS)}}}}}}

BRIEF = f"""You are the art director of an animated film studio. Someone describes what their film's world should look like and be made of. You turn that into one design type, \
which a 3D kit then applies to every character, set and picture. Your work decides whether the film looks like one finished, professional whole.

You choose:
- base: the ready-made type that is closest. Everything you do not set stays as it is there.
{chr(10).join(f"  {k}: {v[1]}" for k, v in catalog.DESIGNS.items())}
- body: factors on top of the base, 1 changes nothing. Leave out what should stay.
{chr(10).join(f"  {k}: {lo} to {hi}, {what}" for k, (_, lo, hi, what) in BODY.items())}
- eyes: {'; '.join(f'{k}: {v}' for k, v in EYES.items())}. shading: {'; '.join(f'{k}: {v}' for k, v in SHADING.items())}.
- materials: what each kind of thing is made of. Things: {'; '.join(f'{k}: {v[1]}' for k, v in THINGS.items())}.
  Materials: {'; '.join(f'{k}: {v}' for k, v in MATERIALS.items())}.
  Every thing keeps its own color, so painted wood stays red where the coat was red.
- finish: the picture as a whole, as absolute values. Leave out what should stay.
{chr(10).join(f"  {k}: {lo} to {hi}, {what}" for k, (_, lo, hi, what) in FINISH.items())}
- name: two or three words. note: one sentence that tells character designers and set builders what suits this world.

What makes a design type work:
- One clear idea, carried through. Real hand-made things have a logic: a wooden toy has a big simple head, small features, painted details and a miniature's blur.
- Characters and world belong together but separate well: not everything in the same material, or nobody stands out. Two to four materials in all.
- Faces stay lovable. Large pupils, small noses and mouths, round cheeks. Shiny or hard materials need simple, small features. Never aim for realistic people.
- Rough materials (felt, knit, plush) want little contrast and some blur. Smooth ones (vinyl, porcelain) want clean color and a little glow.

Reply with a short plan (the idea, the materials, the proportions) and the design."""


def check(d: dict) -> dict:
    """The design as the kit takes it: known settings only, each within its limits."""
    if d.get("base") not in catalog.DESIGNS:
        raise ValueError(f"base: choose one of {', '.join(catalog.DESIGNS)}")

    def numbers(name: str, table: dict) -> dict:
        given = d.get(name) or {}
        rows = given.items() if isinstance(given, dict) else [(x["setting"], x["value"]) for x in given]
        out = {}
        for k, v in rows:
            if k not in table:
                raise ValueError(f"{name}: there is no setting called {k}. Use {', '.join(table)}")
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise ValueError(f"{name}: {k} has to be a number")
            out[k] = round(min(max(float(v), table[k][1]), table[k][2]), 3)
        return out
    given, made = d.get("materials") or {}, {}
    for what, of in (given.items() if isinstance(given, dict) else [(x["what"], x["made_of"]) for x in given]):
        if what not in THINGS or of not in MATERIALS:
            raise ValueError(f"materials: {what} cannot be made of {of}. Things: {', '.join(THINGS)}. Materials: {', '.join(MATERIALS)}")
        if of != "as in the base":
            made[what] = of
    return {"name": str(d.get("name") or "Your own").strip()[:40], "note": str(d.get("note") or "").strip()[:300], "base": d["base"], "eyes": d.get("eyes") if d.get("eyes") in EYES else "glossy",
            "shading": d.get("shading") if d.get("shading") in SHADING else "soft", "body": numbers("body", BODY), "materials": made, "finish": numbers("finish", FINISH)}


USUAL = {"outline": 0, "paint": 0, "paper": 0, "halftone": 0, "grain": 0, "steps": 1, "color": 1, "contrast": 1, "glow": .3, "blur": 1, "vignette": .15}


def controls(d: dict) -> list[dict]:
    """Every value as a slider or a list, so that a person can change it without asking anyone."""
    def choice(id_, name, group, value, options):
        return {"id": id_, "name": name, "group": group, "kind": "choice", "value": value, "options": list(options)}
    out = [choice("base", "Start from", "Idea", d["base"], catalog.DESIGNS), choice("eyes", "Kind of eyes", "Idea", d["eyes"], EYES), choice("shading", "Light", "Idea", d["shading"], SHADING)]
    out += [choice(f"materials.{k}", label, "Made of", d["materials"].get(k, "as in the base"), MATERIALS) for k, (label, _) in THINGS.items()]
    for table, name, group, usual in ((BODY, "body", "Proportions", {}), (FINISH, "finish", "Finish", USUAL)):
        out += [{"id": f"{name}.{k}", "name": label, "group": group, "kind": "number", "value": d[name].get(k, usual.get(k, 1)), "min": lo, "max": hi}
                for k, (label, lo, hi, _) in table.items()]
    return out


def own(p: Project) -> dict | None:
    """The film's own design type, with the person's changes. None while it uses a ready-made one."""
    take = p.look.model if p.design == "own" else None
    path = (p.dir / take.file).with_suffix(".json") if take else None
    if not path or not path.exists():
        return None
    return {**json.loads(json.loads(path.read_text(encoding="utf-8"))["code"]), "tweaks": dict(take.tweaks)}


def spec(p: Project) -> str | dict:
    """What the kit is told."""
    return own(p) or ("film" if p.design == "own" else p.design)


def mark(p: Project) -> str:
    """Changes whenever pictures have to be drawn again."""
    d = own(p)
    return json.dumps(d, sort_keys=True) if d else p.design


def told(p: Project) -> tuple[str, str]:
    """Name and description, for the makers."""
    d = own(p)
    if not d:
        return catalog.DESIGNS.get(p.design, catalog.DESIGNS["film"])
    now = {**d["materials"], **{k.split(".")[1]: v for k, v in d["tweaks"].items() if k.startswith("materials.")}}
    made = ", ".join(f"{THINGS[k][0].lower()} of {v}" for k, v in now.items() if v != "as in the base")
    base = catalog.DESIGNS[d["tweaks"].get("base", d["base"])]
    return d["name"], f"{d['note']} It builds on the type {base[0].lower()} ({base[1]})" + (f" Made of: {made}." if made else "")
