"""The film renderer: rebuilds a scene from plain numbers inside Blender and renders it with real light.

Blender runs this file. It reads a job that export.js packed: shapes, materials, bones and positions. Nothing in a
job is ever executed, so the programs Claude writes stay in the closed-off browser of render3d.py.
"""
import json
import math
import sys
import time
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

C = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1.0]])  # y up becomes z up
Ci = C.T
TYPES = {"f4": np.float32, "u2": np.uint16, "u4": np.uint32, "u1": np.uint8}


def say(**data):
    print("@" + json.dumps(data), flush=True)


class Pack:
    def __init__(self, path):
        self.d = json.loads(Path(path).read_text(encoding="utf-8"))
        self.raw = np.memmap(Path(path).with_suffix(".bin"), np.uint8, "r")

    def get(self, ref, width=None):
        at, n, kind = ref
        t = TYPES[kind]
        a = np.frombuffer(self.raw[at:at + n * t().itemsize].tobytes(), t)
        return a.reshape(-1, width) if width else a


def mats(a):
    """three.js stores matrices column by column."""
    return a.reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64)


def up(a):
    """Points from y up to z up."""
    return np.stack([a[:, 0], -a[:, 2], a[:, 1]], 1)


# ---------------------------------------------------------------- materials

class Nodes:
    """A small way of writing node materials."""
    def __init__(self, tree):
        self.t, self.x = tree, 0

    def add(self, kind, inputs=None, **props):
        n = self.t.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        for k, v in (inputs or {}).items():
            self.set(n.inputs[k], v)
        self.x += 40
        n.location = (self.x, 0)
        return n

    def set(self, socket, v):
        if v is None:
            return
        if hasattr(v, "is_output"):
            self.t.links.new(v, socket)
        else:
            if socket.type == "RGBA" and len(v) == 3:
                v = (*v, 1)
            socket.default_value = v

    def math(self, op, a, b=None, c=None, clamp=False):
        n = self.add("ShaderNodeMath", operation=op, use_clamp=clamp)
        for i, v in enumerate((a, b, c)):
            if v is not None:
                self.set(n.inputs[i], v)
        return n.outputs[0]

    def mix(self, f, a, b, kind="MIX"):
        n = self.add("ShaderNodeMix", data_type="RGBA", blend_type=kind)
        self.set(n.inputs[0], f), self.set(n.inputs[6], a), self.set(n.inputs[7], b)
        return n.outputs[2]

    def step(self, x, a, b, lo=0.0, hi=1.0):
        n = self.add("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP")
        for k, v in enumerate((x, a, b, lo, hi)):
            self.set(n.inputs[k], v)
        return n.outputs[0]

    def noise(self, p, scale, detail=3.0, rough=.55, stretch=None, distort=0.0):
        if stretch:
            m = self.add("ShaderNodeMapping", {"Vector": p})
            m.inputs["Scale"].default_value = stretch
            p = m.outputs[0]
        return self.add("ShaderNodeTexNoise", {"Vector": p, "Scale": scale, "Detail": detail, "Roughness": rough, "Distortion": distort}).outputs[0]

    def cells(self, p, scale, feature="F1", out="Distance", smooth=None):
        n = self.add("ShaderNodeTexVoronoi", {"Vector": p, "Scale": scale}, feature=feature)
        return n.outputs[out]

    def bump(self, h, distance, strength=1.0, normal=None):
        return self.add("ShaderNodeBump", {"Height": h, "Distance": distance, "Strength": strength, "Normal": normal}).outputs[0]


def material(d, i, look, size=1.0):
    kind, clay = d["kind"], look.get("clay")
    m = bpy.data.materials.new(f"{kind} {i}")
    # Distance haze is a glow, so without this every triangle of the set counts as a lamp: twice as slow, and more noise.
    m.cycles.emission_sampling = "AUTO" if d.get("glow", 0) >= .5 else "NONE"
    m.node_tree.nodes.clear()
    n = Nodes(m.node_tree)
    out = n.add("ShaderNodeOutputMaterial")
    P = n.add("ShaderNodeAttribute", attribute_name="rest").outputs["Vector"]
    color = tint = n.add("ShaderNodeAttribute", attribute_name="tint").outputs["Color"]
    if d.get("opacity", 1) < .5 and kind not in ("glass", "cornea"):  # smoke, steam and mist
        face = n.add("ShaderNodeLayerWeight", {"Blend": .5}).outputs["Facing"]
        a = n.math("MULTIPLY", n.math("POWER", n.math("SUBTRACT", 1.0, face), 2.0), d["opacity"] * 1.5, clamp=True)
        b = n.add("ShaderNodeBsdfPrincipled", {"Base Color": color, "Roughness": 1.0, "Alpha": a, "Specular IOR Level": 0.0})
        n.set(out.inputs[0], b.outputs[0])
        return m
    for x in d.get("paints") or []:  # colors that were painted onto a shape
        t = n.add("ShaderNodeMapping", {"Vector": P}, vector_type="TEXTURE")
        q = Matrix(np.array(C @ quat(x["t"]["r"]) @ Ci).tolist())
        c, s = x["t"]["c"], x["t"]["s"]
        t.inputs["Location"].default_value = (c[0], -c[2], c[1])
        t.inputs["Rotation"].default_value = q.to_euler("XYZ")
        t.inputs["Scale"].default_value = (s[0], s[2], s[1])
        l = n.add("ShaderNodeVectorMath", {0: t.outputs[0]}, operation="LENGTH").outputs["Value"]
        w = max(.02, x["c"][3])
        if kind in ("fur", "wool"):
            l = n.math("ADD", l, n.math("MULTIPLY", n.math("SUBTRACT", n.noise(P, 90), .5), .25))
        color = n.mix(n.step(l, 1 - w, 1 + w, 1.0, 0.0), color, x["c"][:3])
    vary, normal, rough, more = d.get("vary", 1), None, d.get("rough", .6), {}
    k = d.get("bump", 1)

    def tone(f, amount, base=.5):
        """Lighter and darker patches."""
        nonlocal color
        hsv = n.add("ShaderNodeHueSaturation", {"Color": color, "Value": n.math("ADD", 1.0, n.math("MULTIPLY", n.math("SUBTRACT", f, base), 2 * amount * vary))})
        color = hsv.outputs[0]
    if d.get("strand"):  # fur and fuzz
        rough, more = .62, {"Specular IOR Level": .3, "Sheen Weight": .15}
    elif clay and kind not in ("iris", "cornea", "eye"):
        normal = n.bump(n.math("ADD", n.noise(P, 22, 2), n.math("MULTIPLY", n.noise(P, 140, 2), .25)), .006 * k)
        rough, more = .58, {"Subsurface Weight": .12, "Subsurface Scale": .02, "Coat Weight": .12, "Coat Roughness": .35}
    elif kind == "skin":
        tone(n.noise(P, 14, 2), .05)
        color = n.mix(n.math("MULTIPLY", n.step(n.noise(P, 7, 1), .45, .75), .1), color, (.75, .22, .16))
        normal = n.bump(n.cells(P, 420), .0004 * k, .35)
        rough, more = .44, {"Subsurface Weight": .45, "Subsurface Scale": .011 * size, "Subsurface Radius": (.85, .45, .3), "Specular IOR Level": .42, "Coat Weight": .07, "Coat Roughness": .32, "Sheen Weight": .1}
    elif kind == "plush":  # short pile, pressed this way and that
        tone(n.noise(P, 16, 3, .6), .09), tone(n.noise(P, 150, 2), .1)
        normal = n.bump(n.noise(P, 330, 3, .7), .0022 * k, .8, n.bump(n.noise(P, 9, 2), .012 * k, .4))
        rough, more = .95, {"Sheen Weight": .8, "Sheen Roughness": .45, "Specular IOR Level": .1}
    elif kind == "felt":  # matted fibres
        f = n.noise(P, 120, 5, .72, distort=2.6)
        tone(f, .16), tone(n.noise(P, 11, 3), .07)
        normal = n.bump(f, .0034 * k, .9, n.bump(n.noise(P, 14, 2), .012 * k, .45))
        rough, more = .98, {"Sheen Weight": .7, "Sheen Roughness": .6, "Specular IOR Level": .08}
    elif kind == "putty":  # plasticine with fingerprints and tool marks
        prints = n.add("ShaderNodeTexWave", {"Vector": P, "Scale": 42.0, "Distortion": 7.0, "Detail": 1.0, "Detail Scale": .35}).outputs[1]
        where = n.step(n.noise(P, 6, 2), .52, .66)
        tone(n.noise(P, 5, 3), .04)
        normal = n.bump(n.math("MULTIPLY", prints, where), .0011 * k, .5, n.bump(n.math("ADD", n.noise(P, 17, 2), n.math("MULTIPLY", n.noise(P, 90, 2), .2)), .009 * k, .7))
        rough, more = .5, {"Subsurface Weight": .18, "Subsurface Scale": .02 * size, "Specular IOR Level": .45, "Coat Weight": .08, "Coat Roughness": .4}
    elif kind == "vinyl":
        rough, more = .24, {"Coat Weight": .5, "Coat Roughness": .09, "Subsurface Weight": .12, "Subsurface Scale": .015 * size}
    elif kind == "paint":  # gouache, laid on in strokes
        strokes = n.noise(P, 13, 4, .62, stretch=(1, 1, .34), distort=1.1)
        tone(strokes, .17), tone(n.noise(P, 80, 3), .06)
        normal = n.bump(strokes, .003 * k, .3)
        rough, more = .96, {"Specular IOR Level": .08}
    elif kind == "knit":  # rows of stitches, each a small V of yarn
        p, f = (n.add("ShaderNodeSeparateXYZ", {"Vector": x}).outputs for x in (P, n.add("ShaderNodeAttribute", attribute_name="facing").outputs["Vector"]))
        x, y, z = (n.math("ABSOLUTE", f[i]) for i in range(3))
        flat, side = n.math("GREATER_THAN", z, n.math("MAXIMUM", x, y)), n.math("GREATER_THAN", x, y)

        def pick(where, a, b):
            return n.math("ADD", n.math("MULTIPLY", where, a), n.math("MULTIPLY", n.math("SUBTRACT", 1.0, where), b))
        across, along = pick(flat, p[0], pick(side, p[1], p[0])), pick(flat, p[1], p[2])
        c = n.math("ABSOLUTE", n.math("SUBTRACT", n.math("FRACT", n.math("MULTIPLY", across, 72.0)), .5))
        r = n.math("SUBTRACT", n.math("FRACT", n.math("ADD", n.math("MULTIPLY", along, 90.0), n.math("MULTIPLY", c, 1.3))), .5)
        yarn = n.math("MULTIPLY", n.math("SUBTRACT", 1.0, n.math("MULTIPLY", n.math("MULTIPLY", r, r), 4.0)), n.math("MULTIPLY", n.step(c, .34, .5, 1.0, 0.0), n.step(c, 0.0, .09)))
        tone(yarn, .24, .7), tone(n.noise(P, 14, 3), .06)
        normal = n.bump(yarn, .006 * k, 1.0, n.bump(n.noise(P, 420, 2), .0012 * k, .5))
        rough, more = .96, {"Sheen Weight": .16, "Sheen Roughness": .5, "Specular IOR Level": .1}
    elif kind == "velvet":
        tone(n.noise(P, 12, 3), .08)
        color = n.mix(1.0, color, (.72, .72, .72), "MULTIPLY")
        normal = n.bump(n.noise(P, 520, 2), .0008 * k, .5)
        rough, more = .9, {"Sheen Weight": 1.0, "Sheen Roughness": .25, "Specular IOR Level": .1}
    elif kind == "porcelain":
        rough, more = .12, {"Coat Weight": 1.0, "Coat Roughness": .03, "Subsurface Weight": .15, "Subsurface Scale": .012 * size}
    elif kind == "paper":
        tone(n.noise(P, 7, 4), .04), tone(n.noise(P, 190, 3, .7), .05)
        normal = n.bump(n.noise(P, 210, 4, .7), .0009 * k, .6, n.bump(n.noise(P, 8, 2), .006 * k, .4))
        rough, more = .97, {"Specular IOR Level": .06}
    elif kind == "facet":
        rough, more = .7, {"Specular IOR Level": .3}
    elif kind in ("fur", "feather"):
        tone(n.noise(P, 26, 3), .1)
        normal = n.bump(n.noise(P, 260, 3, stretch=(1, 1, .18)), .002 * k)
        rough, more = .8, {"Sheen Weight": .35, "Sheen Roughness": .4, "Specular IOR Level": .2}
    elif kind == "scale":
        e = n.cells(P, 34, "DISTANCE_TO_EDGE")
        tone(n.cells(P, 34, out="Color"), .14)
        color = n.mix(n.step(e, .0, .07, .55, 0.0), color, n.mix(1.0, color, (.25, .3, .3), "MULTIPLY"))
        normal = n.bump(n.step(e, 0.0, .22), .0032 * k, .9)
        rough, more = .36, {"Coat Weight": .25, "Coat Roughness": .22, "Subsurface Weight": .1, "Subsurface Scale": .02}
    elif kind in ("cloth", "wool"):
        s = 620 if kind == "cloth" else 300
        w = [n.add("ShaderNodeTexWave", {"Vector": P, "Scale": s / 6.283, "Distortion": 1.2, "Detail": 1.0, "Detail Scale": .6}, bands_direction=b).outputs[1] for b in ("X", "Z")]
        weave = n.math("MULTIPLY", w[0], w[1])
        folds = n.noise(P, 11, 2, .4, distort=.6)
        tone(n.noise(P, 30, 3), .06), tone(weave, .1, .3)
        normal = n.bump(weave, (.0006 if kind == "cloth" else .0014) * k, .7, n.bump(folds, .008 * k, .5))
        rough, more = .88, {"Sheen Weight": .5, "Sheen Roughness": .35, "Specular IOR Level": .25}
    elif kind == "leather":
        normal = n.bump(n.cells(P, 210, "DISTANCE_TO_EDGE"), .0007 * k, .6, n.bump(n.noise(P, 16), .004 * k, .5))
        tone(n.noise(P, 18, 4), .16)
        rough, more = .42, {"Coat Weight": .15, "Coat Roughness": .3}
    elif kind == "rubber":
        rough, more = .32, {"Coat Weight": .2, "Coat Roughness": .15}
    elif kind == "hair":
        f = n.noise(P, 210, 3, .6, stretch=(1, 1, .1))
        tone(f, .3)
        normal = n.bump(f, .0035 * k)
        rough, more = .42, {"Anisotropic": .6, "Coat Weight": .1, "Coat Roughness": .3}
    elif kind == "wood":
        part, swap = n.add("ShaderNodeSeparateXYZ", {"Vector": P}).outputs, {"x": (2, 1, 0), "z": (0, 2, 1)}.get(d.get("along"), (0, 1, 2))
        chance = n.math("MULTIPLY", n.add("ShaderNodeObjectInfo").outputs["Random"], 37.0)  # no two planks alike
        P = n.add("ShaderNodeCombineXYZ", {"X": n.math("ADD", part[swap[0]], chance), "Y": part[swap[1]], "Z": n.math("ADD", part[swap[2]], chance)}).outputs[0]
        rings = n.noise(P, 6, 4, .6, stretch=(3.2, 3.2, .3), distort=1.4)
        fine = n.noise(P, 60, 4, .65, stretch=(3, 3, .12))
        tone(rings, .3), tone(fine, .16)
        normal = n.bump(fine, .003 * k, .8, n.bump(rings, .012 * k, .7))
        rough = n.math("ADD", .5, n.math("MULTIPLY", fine, .3))
    elif kind == "stone":
        big = n.noise(P, 3.2, 6, .62)
        cracks = n.cells(P, 3.6, "DISTANCE_TO_EDGE")
        tone(big, .34), tone(n.noise(P, 40, 4), .12)
        color = n.mix(n.step(n.noise(P, 2.1, 3), .56, .72, 0.0, .35), color, (.09, .13, .035))  # a little moss
        normal = n.bump(n.noise(P, 34, 6, .7), .008 * k, .7, n.bump(n.step(cracks, 0.0, .05), .02 * k, .4, n.bump(big, .07 * k, .7)))
        rough = .86
    elif kind == "plaster":
        tone(n.noise(P, 1.6, 5), .1), tone(n.noise(P, 24, 4), .05)
        normal = n.bump(n.noise(P, 30, 5, .65), .004 * k, .6)
        rough = .9
    elif kind in ("metal", "gold"):
        worn = n.noise(P, 9, 5, .65)
        tone(worn, .1)
        rough = n.math("ADD", .16 if kind == "gold" else .24, n.math("MULTIPLY", worn, .28))
        more = {"Metallic": 1.0 if kind == "gold" else .92}
        normal = n.bump(n.noise(P, 70, 3), .0008 * k, .5)
    elif kind == "leaf":
        rough, more = .5, {"Subsurface Weight": 0.0, "Specular IOR Level": .35}
    elif kind == "earth":
        big, fine = n.noise(P, .9, 5, .6), n.noise(P, 26, 6, .7)
        tone(big, .26), tone(fine, .2)
        normal = n.bump(fine, .02 * k, .8, n.bump(n.noise(P, 4, 4), .06 * k, .6))
        rough = .95
    elif kind == "snow":
        normal = n.bump(n.noise(P, 5, 4), .04 * k, .5, n.bump(n.noise(P, 240, 2), .002 * k, .5))
        rough, more = .6, {"Subsurface Weight": .6, "Subsurface Scale": .06, "Subsurface Radius": (.5, .75, 1)}
    elif kind == "sand":
        tone(n.noise(P, 3, 4), .1)
        normal = n.bump(n.noise(P, 420, 2), .003 * k, .7, n.bump(n.add("ShaderNodeTexWave", {"Vector": P, "Scale": 1.4, "Distortion": 6.0, "Detail": 2.0}).outputs[1], .008 * k, .4))
        rough = .95
    elif kind == "food":
        tone(n.noise(P, 20, 4), .16)
        normal = n.bump(n.noise(P, 60, 4), .003 * k, .6)
        rough, more = .4, {"Subsurface Weight": .3, "Subsurface Scale": .02, "Coat Weight": .2}
    elif kind == "glass":
        color = n.mix(.7, color, (1, 1, 1))  # light crosses it twice, and takes the color each time
        rough, more = .02, {"Transmission Weight": 1.0, "IOR": 1.22, "Alpha": 1.0}
    elif kind == "lip":
        normal = n.bump(n.noise(P, 300, 2, stretch=(1, .3, .15)), .0005)
        rough, more = .3, {"Subsurface Weight": .35, "Subsurface Scale": .012, "Coat Weight": .3, "Coat Roughness": .2}
    elif kind == "wet":  # gums, tongue, teeth
        rough, more = .22, {"Subsurface Weight": .4, "Subsurface Scale": .008, "Coat Weight": .5, "Coat Roughness": .08}
    elif kind == "eye":  # the white of the eye, or a whole button eye
        rough, more = .12, {"Coat Weight": 1.0, "Coat Roughness": .02, "Coat IOR": 1.4, "Subsurface Weight": .25, "Subsurface Scale": .006}
    elif kind == "iris":
        rough, more = .55, {"Specular IOR Level": .2, "Emission Color": color, "Emission Strength": .22}
    elif kind == "cornea":
        color, rough, more = (1, 1, 1), 0.0, {"Transmission Weight": 1.0, "IOR": 1.376, "Specular IOR Level": .7}
    elif kind == "strand":  # hair
        rough, more = .36, {"Specular IOR Level": .55, "Coat Weight": .18, "Coat Roughness": .28}
    if kind in ("cornea", "eye"):  # two soft highlights, always up and to one side as the camera sees it
        N = n.add("ShaderNodeVectorTransform", {0: n.add("ShaderNodeNewGeometry").outputs["Normal"]}, vector_type="NORMAL", convert_from="WORLD", convert_to="CAMERA").outputs[0]
        spots = 0.0
        high, small, low = (-.27, .36, 0), .175, (.27, -.3, 0)
        if kind == "cornea":  # the preview works out where they go: beside the pupil, below the lid
            x, y, small, u, v = (n.add("ShaderNodeAttribute", attribute_type="OBJECT", attribute_name=f"glint{j}").outputs["Fac"] for j in range(5))
            high, low = (n.add("ShaderNodeCombineXYZ", {0: a, 1: b}).outputs[0] for a, b in ((x, y), (u, v)))
        for where, size, power in ((high, small, 1.0), (low, .07, .45)):
            d2 = n.add("ShaderNodeVectorMath", {0: n.add("ShaderNodeVectorMath", {0: N, 1: (1, 1, 0)}, operation="MULTIPLY").outputs[0], 1: where}, operation="DISTANCE").outputs["Value"]
            spots = n.math("ADD", spots, n.math("MULTIPLY", n.step(n.math("DIVIDE", d2, n.math("MAXIMUM", size, .001)), .82, 1.1, 1.0, 0.0), power))
        glint = n.math("MULTIPLY", spots, n.add("ShaderNodeLightPath").outputs["Is Camera Ray"])
        more |= {"Emission Color": (1, .98, .95, 1), "Emission Strength": n.math("MULTIPLY", glint, 2.6 if kind == "cornea" or d.get("rough", 1) < .1 else 0.0)}
    b = n.add("ShaderNodeBsdfPrincipled", {"Base Color": color, "Roughness": rough, "Normal": normal, **more})
    b.subsurface_method = "BURLEY"  # a third faster than the exact way, and hard to tell apart
    shader = b.outputs[0]
    if (kind == "strand" or d.get("strand")) and not clay:  # some light passes through hair
        shader = n.add("ShaderNodeMixShader", {0: .22, 1: shader, 2: n.add("ShaderNodeBsdfTranslucent", {"Color": color}).outputs[0]}).outputs[0]
    if kind == "leaf" and not clay:  # light shines through
        t = n.add("ShaderNodeBsdfTranslucent", {"Color": n.mix(.25, color, (.6, .75, .1))})
        shader = n.add("ShaderNodeMixShader", {0: .3, 1: shader, 2: t.outputs[0]}).outputs[0]
    if d.get("glow"):
        n.set(b.inputs["Emission Color"], (*(d.get("emit") or d["color"]), 1))
        b.inputs["Emission Strength"].default_value = d["glow"]
    elif .5 <= d.get("opacity", 1) < 1 and kind not in ("glass", "cornea"):
        n.set(b.inputs["Alpha"], d["opacity"])
    elif not d.get("glow") and kind not in ("glass", "cornea", "eye", "iris", "wet"):  # light that bounces only needs the plain color, not every grain and stitch
        path = n.add("ShaderNodeLightPath").outputs
        seen = n.math("MAXIMUM", path["Is Camera Ray"], path["Is Transmission Ray"])
        shader = n.add("ShaderNodeMixShader", {0: seen, 1: n.add("ShaderNodeBsdfDiffuse", {"Color": tint}).outputs[0], 2: shader}).outputs[0]
    if kind == "glass":  # light goes through it, or everything in and behind a bottle would lie in black shadow
        path = n.add("ShaderNodeLightPath").outputs
        soft = n.math("MAXIMUM", path["Is Shadow Ray"], path["Is Diffuse Ray"])
        shader = n.add("ShaderNodeMixShader", {0: soft, 1: shader, 2: n.add("ShaderNodeBsdfTransparent", {"Color": color}).outputs[0]}).outputs[0]
    n.set(out.inputs[0], haze(n, shader))
    return m


FOG = None  # how thick, and which color


def haze(n, shader):
    """Distance fades towards the color of the horizon, for what the camera sees directly."""
    if not FOG:
        return shader
    far = n.math("MULTIPLY", n.add("ShaderNodeCameraData").outputs["View Distance"], FOG[0])
    thick = n.math("SUBTRACT", 1.0, n.math("EXPONENT", n.math("MULTIPLY", n.math("MULTIPLY", far, far), -1.0)))
    thick = n.math("MULTIPLY", thick, n.add("ShaderNodeLightPath").outputs["Is Camera Ray"])
    return n.add("ShaderNodeMixShader", {0: thick, 1: shader, 2: n.add("ShaderNodeEmission", {0: FOG[1], 1: 1.0}).outputs[0]}).outputs[0]


def quat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0], [0, 0, 0, 1.0]])


def water(i, d):
    m = bpy.data.materials.new(f"water {i}")
    m.cycles.emission_sampling = "NONE"
    m.node_tree.nodes.clear()
    n = Nodes(m.node_tree)
    P = n.add("ShaderNodeNewGeometry").outputs["Position"]
    t = n.add("ShaderNodeValue", label="time")
    a = n.add("ShaderNodeTexNoise", {"Vector": P, "W": t.outputs[0], "Scale": 1.3, "Detail": 3.0}, noise_dimensions="4D").outputs[0]
    b = n.add("ShaderNodeTexNoise", {"Vector": P, "W": n.math("MULTIPLY", t.outputs[0], 1.7), "Scale": 5.5, "Detail": 3.0}, noise_dimensions="4D").outputs[0]
    normal = n.bump(b, .02, .6, n.bump(a, .09, .7))
    face = n.add("ShaderNodeLayerWeight", {"Blend": .35, "Normal": normal}).outputs["Facing"]
    c = n.mix(n.math("MULTIPLY", n.step(a, .35, .7), .5), [x * .35 for x in d["color"]], d["color"])
    b = n.add("ShaderNodeBsdfPrincipled", {"Base Color": c, "Roughness": .05, "IOR": 1.33, "Normal": normal, "Specular IOR Level": .5,
                                           "Alpha": n.math("ADD", .62, n.math("MULTIPLY", face, .38), clamp=True)})
    n.set(n.add("ShaderNodeOutputMaterial").inputs[0], haze(n, b.outputs[0]))
    return m, t


# ---------------------------------------------------------------- shapes

def triangles(name, pos, idx, attrs, mat, weld=False):
    me = bpy.data.meshes.new(name)
    nf = len(idx) // 3
    me.vertices.add(len(pos)), me.loops.add(nf * 3), me.polygons.add(nf)
    me.vertices.foreach_set("co", pos.astype(np.float32).ravel())
    me.loops.foreach_set("vertex_index", idx.astype(np.int32))
    me.polygons.foreach_set("loop_start", np.arange(0, nf * 3, 3, dtype=np.int32))
    me.polygons.foreach_set("use_smooth", np.full(nf, not mat.name.startswith("facet")))
    for key, (kind, v) in attrs.items():
        a = me.attributes.new(key, kind, "POINT")
        a.data.foreach_set("color" if kind == "FLOAT_COLOR" else "vector" if kind == "FLOAT_VECTOR" else "value", v.astype(np.float32).ravel())
    me.update(calc_edges=True)
    me.validate()
    me.materials.append(mat)
    return me


def welded(pos, idx, col):
    """Join points that share a spot, so that rounded things shade smoothly."""
    q = np.round(pos / 1e-5).astype(np.int64)
    _, first, back = np.unique(q, axis=0, return_index=True, return_inverse=True)
    return pos[first], back.ravel()[idx], col[first]


def curve(owner, path, i, frames, values, still=False):
    """Writes one animated channel."""
    ad = owner.animation_data or owner.animation_data_create()
    if not ad.action:
        ad.action = bpy.data.actions.new(owner.name)
    fc = ad.action.fcurve_ensure_for_datablock(owner, path, index=i) if i is not None else ad.action.fcurve_ensure_for_datablock(owner, path)
    n = len(frames)
    fc.keyframe_points.add(n - len(fc.keyframe_points))
    co = np.empty((n, 2), np.float32)
    co[:, 0], co[:, 1] = frames, values
    fc.keyframe_points.foreach_set("co", co.ravel())
    fc.keyframe_points.foreach_set("interpolation", np.full(n, 0 if still else 1, np.int32))  # 0 holds, 1 is a straight line
    fc.update()
    return fc


def split(M):
    """Matrices to places, turns (without sudden flips) and sizes."""
    loc, s = M[:, :3, 3], np.linalg.norm(M[:, :3, :3], axis=1)
    R = M[:, :3, :3] / np.maximum(s, 1e-9)[:, None, :]
    flip = np.linalg.det(R) < 0
    s[flip, 0] *= -1
    R[flip, :, 0] *= -1
    q = np.array([Matrix(r.tolist()).to_quaternion() for r in R])
    for i in range(1, len(q)):
        if (q[i] * q[i - 1]).sum() < 0:
            q[i] = -q[i]
    return loc, q, s


def moving(o, M, frames, path=""):
    loc, q, s = split(M)
    target = o if not path else o.id_data
    for name, v in (("location", loc), ("rotation_quaternion", q), ("scale", s)):
        for i in range(v.shape[1]):
            if np.ptp(v[:, i]) > 1e-7:
                curve(target, path + name, i, frames, v[:, i])
            else:
                getattr(o, name)[i] = float(v[0, i])


class Build:
    def __init__(self, pack):
        self.p, self.d = pack, pack.d
        self.N = self.d["frames"]
        self.frames = np.arange(self.N) + 1
        self.look = self.d["look"]
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.scene = bpy.context.scene
        self.scene.frame_start, self.scene.frame_end = 1, self.N
        self.scene.render.fps = round(self.d["fps"])
        self.water = []
        self.mats, self.holders = {}, {}
        self.lively = bpy.data.collections.new("people and moving things")
        global FOG
        s = self.d["sky"]
        FOG = (s["fog"], [a * .8 + b * .35 for a, b in zip(s["horizon"], s["top"])]) if s["fog"] and not self.d["inside"] else None
        self.rigs = [self.rig(r) for r in self.d["rigs"]]
        for i, m in enumerate(self.d["meshes"]):
            self.mesh(i, m)
        self.sky()
        self.lamps()
        self.camera()
        self.clouds = [c for c in self.d["clouds"] if any(c["counts"])]
        if self.clouds:
            self.particles()

    def link(self, name, data):
        o = bpy.data.objects.new(name, data)
        o.rotation_mode = "QUATERNION"
        self.scene.collection.objects.link(o)
        return o

    def mat(self, i, wet=False):
        if i not in self.mats:
            d = self.d["mats"][i]
            if wet:
                self.mats[i], t = water(i, d)
                self.water.append((self.mats[i], t))
            else:
                self.mats[i] = material(d, i, self.look)
        return self.mats[i]

    def rig(self, r):
        """A real skeleton, so that the film can also be opened and changed in Blender."""
        n = len(r["bones"])
        rest = np.linalg.inv(mats(self.p.get(r["rest"])))
        head = np.array([(C @ m)[:3, 3] for m in rest])
        arm = bpy.data.armatures.new(r["name"])
        o = self.link(r["name"], arm)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.mode_set(mode="EDIT")
        for i, b in enumerate(r["bones"]):
            e = arm.edit_bones.new(b)
            e.head, e.tail = head[i], head[i] + (0, 0, .06)
            if r["parents"][i] >= 0:
                e.parent = arm.edit_bones[r["bones"][r["parents"][i]]]
        bpy.ops.object.mode_set(mode="OBJECT")
        M = mats(self.p.get(r["M"])).reshape(self.N, n, 4, 4)
        rel = C @ M @ np.linalg.inv(rest) @ Ci  # how far each bone moved from its rest
        R0 = np.array([np.array(arm.bones[b].matrix_local) for b in r["bones"]])
        pose = rel @ R0
        for i, b in enumerate(r["bones"]):
            p = r["parents"][i]
            basis = np.linalg.inv(R0[i]) @ pose[:, i] if p < 0 else np.linalg.inv(np.linalg.inv(R0[p]) @ R0[i]) @ np.linalg.inv(pose[:, p]) @ pose[:, i]
            pb = o.pose.bones[b]
            pb.rotation_mode = "QUATERNION"
            moving(pb, basis, self.frames, f'pose.bones["{b}"].')
        o.hide_render = True
        return o

    def holder(self, i):
        """Something stretched that parts turn inside of. Only a parent can skew a part; its own place, turn and size cannot."""
        if i not in self.holders:
            o = self.holders[i] = self.link(f"holder {i}", None)
            moving(o, C @ mats(self.p.get(self.d["holders"][i])) @ Ci, self.frames)
        return self.holders[i]

    def mesh(self, i, e):
        if e["vis"] == 0:
            return
        g, d = self.p.get, self.d["mats"][e["mat"]]
        pos = up(g(e["pos"], 3))
        idx = g(e["idx"]).astype(np.int64) if e.get("idx") else np.arange(len(pos))
        base = np.array(d["color"], np.float32)
        col = g(e["col"], 3) * base if e.get("col") and d.get("vertexColors") else np.tile(base, (len(pos), 1))
        rest = up(g(e["rest"], 3)) if e.get("rest") else pos
        M = C @ mats(g(e["M"])) @ Ci
        if e.get("inst"):
            I = C @ mats(g(e["inst"])) @ Ci
            tint = g(e["instCol"], 3) if e.get("instCol") else np.ones((len(I), 3), np.float32)
            n, k = len(pos), len(I)
            if n * k > 9e6:
                I, tint = I[: int(9e6 // n)], tint[: int(9e6 // n)]
                k = len(I)
            wide = (np.einsum("kij,nj->kni", I[:, :3, :3], pos) + I[:, None, :3, 3]).reshape(-1, 3)
            col = (np.tile(col, (k, 1, 1)) * tint[:, None]).reshape(-1, 3)
            idx = (idx[None] + (np.arange(k) * n)[:, None]).ravel()
            pos = rest = wide
        elif d["kind"] in ("cornea", "eye", "iris") or not e.get("idx") and d["kind"] == "stone":  # one smooth surface, also at the pole and the seam
            pos, idx, col = welded(pos, idx, col)
            rest = pos
        if e.get("rig") is None:  # patterns keep their size on enlarged objects
            rest = rest * np.linalg.norm(M[0, :3, :3], axis=0)
        attrs = {"rest": ("FLOAT_VECTOR", rest), "tint": ("FLOAT_COLOR", np.c_[col, np.ones(len(col))])}
        if d["kind"] == "knit":  # stitches run along each side of a shape
            a, b, c = (rest[idx[j::3]] for j in range(3))
            face, facing = np.cross(b - a, c - a), np.zeros_like(rest, dtype=np.float64)
            for j in range(3):
                np.add.at(facing, idx[j::3], face)
            attrs["facing"] = ("FLOAT_VECTOR", facing / (np.linalg.norm(facing, axis=1, keepdims=True) + 1e-12))
        name = e["name"] or f"{d['kind']} {i}"
        me = triangles(name, pos, idx, attrs, self.mat(e["mat"], e["water"]))
        o = self.link(name, me)
        o.visible_shadow = d["kind"] != "cornea"
        if d.get("actor") or e.get("rig") is not None or not e.get("still"):
            self.lively.objects.link(o)
        if e.get("rig") is not None:
            rig = self.rigs[e["rig"]]
            si, sw = g(e["si"], 4), g(e["sw"], 4)
            for b, bone in enumerate(self.d["rigs"][e["rig"]]["bones"]):
                w = (sw * (si == b)).sum(1)
                hit = np.nonzero(w > .002)[0]
                if len(hit):
                    vg = o.vertex_groups.new(name=bone)
                    for level in np.unique(np.round(w[hit], 2)):
                        vg.add(hit[np.round(w[hit], 2) == level].tolist(), float(max(level, .005)), "REPLACE")
            o.modifiers.new("skeleton", "ARMATURE").object = rig
        elif e.get("holder") is not None:
            o.parent = self.holder(e["holder"])
            moving(o, C @ mats(g(e["L"])) @ Ci, self.frames)
        elif e["still"]:
            moving(o, M[:1], self.frames[:1])
        else:
            moving(o, M, self.frames)
        if e.get("morphs"):
            o.shape_key_add(name="rest", from_mix=False)
            W = g(e["w"], len(e["morphs"]))
            for j, (key, ref) in enumerate(e["morphs"]):
                if np.abs(W[:, j]).max() < 1e-4:
                    continue
                sk = o.shape_key_add(name=key, from_mix=False)
                sk.data.foreach_set("co", (pos + up(g(ref, 3))).astype(np.float32).ravel())
                sk.slider_min, sk.slider_max = -2, 3
                curve(me.shape_keys, f'key_blocks["{key}"].value', None, self.frames, W[:, j])
        if e.get("glint"):
            for j, spot in enumerate(g(e["glint"], 5).T):
                o[f"glint{j}"] = float(spot[0])
                curve(o, f'["glint{j}"]', None, self.frames, spot)
        if isinstance(e["vis"], list):
            v = 1 - g(e["vis"]).astype(np.float32)
            curve(o, "hide_render", None, self.frames, v, still=True)
        return o

    def sky(self):
        s, look = self.d["sky"], self.look
        w = bpy.data.worlds.new("sky")
        self.scene.world = w
        w.node_tree.nodes.clear()
        n = Nodes(w.node_tree)
        ray = n.add("ShaderNodeTexCoord").outputs["Generated"]
        parts = n.add("ShaderNodeSeparateXYZ", {0: ray})
        x, y, z = parts.outputs
        c = n.mix(n.math("POWER", n.step(z, -.02, .7), .46), s["horizon"], s["top"])
        side, height = math.radians(s["side"]), math.radians(s["height"])
        sun = np.array([math.sin(side) * math.cos(height), -math.cos(side) * math.cos(height), math.sin(height)])
        dot = n.math("MAXIMUM", n.add("ShaderNodeVectorMath", {0: ray, 1: sun.tolist()}, operation="DOT_PRODUCT").outputs["Value"], 0.0)
        night = s["stars"] > .3
        halo = n.math("ADD", n.math("MULTIPLY", n.math("POWER", dot, 6.0), .16), n.math("MULTIPLY", n.math("POWER", dot, 60.0), .5))
        c = n.mix(n.math("MULTIPLY", halo, .4 if night else 1.0), c, s["sun"], "ADD")
        # clouds, on a flat ceiling far above
        flat = n.add("ShaderNodeCombineXYZ", {0: n.math("DIVIDE", x, n.math("ADD", z, .16)), 1: n.math("DIVIDE", y, n.math("ADD", z, .16))}).outputs[0]
        self.drift = n.add("ShaderNodeMapping", {"Vector": flat})
        f = n.noise(self.drift.outputs[0], 1.0, 7, .56, distort=.35)
        lit = n.noise(n.add("ShaderNodeVectorMath", {0: self.drift.outputs[0], 1: (sun * .12).tolist()}).outputs[0], 1.0, 4, .56, distort=.35)
        cl = s["clouds"]
        cover = n.math("MULTIPLY", n.step(f, .60 - cl * .16, .78 - cl * .1), n.step(z, .015, .22, 0.0, .9))
        bright = n.mix(n.step(lit, .35, .75, 1.0, 0.0), [v * (.5 if night else .82) for v in s["horizon"]], [min(1.6, a * .6 + b * .6) * (.35 if night else 1.15) for a, b in zip(s["sun"], s["horizon"])])
        c = n.mix(cover, c, bright)
        if s["stars"]:
            v = n.add("ShaderNodeTexVoronoi", {"Vector": ray, "Scale": 95.0})
            star = n.math("MULTIPLY", n.step(v.outputs["Distance"], .03, .11, 1.0, 0.0), n.step(n.add("ShaderNodeSeparateColor", {0: v.outputs["Color"]}).outputs[0], .72, 1.0))
            c = n.mix(n.math("MULTIPLY", n.math("MULTIPLY", star, n.step(z, .03, .3)), n.math("SUBTRACT", 1.0, cover)), c, [3 * s["stars"]] * 3, "ADD")
        c = n.mix(n.step(z, -.12, 0.0, 1.0, 0.0), c, s["ground"])
        inside = self.d["inside"]
        rich = n.add("ShaderNodeHueSaturation", {"Color": c, "Saturation": 1.0 if night else 1.4}).outputs[0]
        seen = n.add("ShaderNodeBackground", {0: rich, 1: 1.0 if night else .92}).outputs[0]
        lights = n.add("ShaderNodeBackground", {0: c, 1: s["fill"] * ((1.25 if night else 1.0) if not inside else 1.8)}).outputs[0]
        path = n.add("ShaderNodeLightPath").outputs["Is Camera Ray"]
        n.set(n.add("ShaderNodeOutputWorld").inputs[0], n.add("ShaderNodeMixShader", {0: path, 1: lights, 2: seen}).outputs[0])
        L = bpy.data.lights.new("sun", "SUN")
        L.color, L.energy, L.angle = [c * .87 + .11 for c in s["sun"]], s["power"] * (1.3 if night else 1.55), math.radians(1.2 if not night else 2.5)
        o = self.link("sun", L)
        o.rotation_quaternion = Vector(sun).to_track_quat("Z", "Y")
        self.sun = sun

    def lamps(self):
        for i, l in enumerate(self.d["lamps"]):
            pos, power = up(self.p.get(l["pos"], 3)), self.p.get(l["pow"])
            if power.max() <= 0:
                continue
            L = bpy.data.lights.new(f"lamp {i + 1}", "POINT")
            pale = .3 if self.d["inside"] else .16  # walls take the color of the lamps on, so indoors they start out paler
            L.color, L.shadow_soft_size = [c * (1 - pale) + max(l["color"]) * pale for c in l["color"]], .12
            o = self.link(L.name, L)
            for j in range(3):
                curve(o, "location", j, self.frames, pos[:, j])
            curve(L, "energy", None, self.frames, power * 4 * math.pi * (.7 if self.d["inside"] else 1.9))  # their light also has to bounce here
        if room := self.d["inside"]:  # walls keep the sky out: this is the soft light that comes in through doors and windows
            s = self.d["sky"]
            L = bpy.data.lights.new("room light", "AREA")
            L.shape, L.size, L.size_y = "RECTANGLE", room["w"] * .6, room["d"] * .6
            L.color = [.8 * s["fill"] * (a + b) / 2 + .15 * c for a, b, c in zip(s["top"], s["horizon"], (1, .81, .6))]
            L.energy = L.size * L.size_y * 30
            o = self.link(L.name, L)
            o.location, o.visible_camera, o.visible_glossy = (0, 0, room["h"] * .9), False, False

    def camera(self):
        cams = np.array([c[:16] for c in self.d["cams"]])
        M = C @ mats(cams)
        rest = np.array([c[16:] for c in self.d["cams"]])
        cam = bpy.data.cameras.new("camera")
        o = self.link("camera", cam)
        cam.sensor_fit, cam.sensor_height, cam.clip_start, cam.clip_end = "VERTICAL", 24, .03, 600
        loc, q, _ = split(M)
        cut = np.r_[np.diff(rest[:, 2]) != 0, False]
        for name, v in (("location", loc), ("rotation_quaternion", q)):
            for j in range(v.shape[1]):
                self.held(curve(o, name, j, self.frames, v[:, j]), cut)
        lens = 12 / np.tan(np.radians(rest[:, 0]) / 2)
        self.held(curve(cam, "lens", None, self.frames, lens), cut)
        blur = self.look.get("dof", 1)
        if blur:
            cam.dof.use_dof = True
            self.held(curve(cam, "dof.focus_distance", None, self.frames, rest[:, 1]), cut)
            # How large the lens opening is, compared with what is in the picture: shallow for faces, deep for landscapes.
            opening = rest[:, 3] * np.where(rest[:, 4] > 0, .006, .012) * blur
            self.held(curve(cam, "dof.aperture_fstop", None, self.frames, lens / 1000 / np.maximum(opening, 1e-4)), cut)
        self.scene.camera = o
        self.cam = o
        s, scene = self.d["sky"], self.scene
        # Two lights that travel with the camera: one behind people, to lift them off the background, and a soft one for faces.
        look_dir = -M[:, :3, 2]
        focus = M[:, :3, 3] + look_dir * rest[:, 1:2]
        H = rest[:, 3]
        right = M[:, :3, 0]
        inside = self.d["inside"]
        flat = look_dir * (1, 1, 0)
        flat /= np.maximum(np.linalg.norm(flat, axis=1, keepdims=True), 1e-6)
        side, height = math.radians(s["side"]), math.radians(s["height"])
        sun = np.array([math.sin(side) * math.cos(height), -math.cos(side) * math.cos(height), math.sin(height)])
        behind = np.clip((look_dir @ sun + .1) / .9, 0, 1)  # with the sun behind them, faces need more light from the front
        behind = (behind * behind * (3 - 2 * behind))
        for name, color, energy, where, size in (
                ("rim light", s["rim"], s["power"] * 14 * (.3 if inside else 1), focus + flat * H[:, None] * 1.1 - right * H[:, None] * .55 + np.c_[0 * H, 0 * H, H * 1.15], .5),
                ("face light", [.5 + .5 * c for c in s["horizon"]], (s["power"] * 1.1 + 2.2) * (1 + 2.6 * behind), M[:, :3, 3] + right * H[:, None] * .8 + np.c_[0 * H, 0 * H, H * .8], .9)):
            if inside and name != "rim light":
                where = np.clip(where, [-inside["w"] / 2 + .3, -inside["d"] / 2 - 9, .3], [inside["w"] / 2 - .3, inside["d"] / 2 - .3, inside["h"] - .25])
            L = bpy.data.lights.new(name, "AREA")
            L.color, L.shape, L.use_shadow = color, "DISK", True
            a = self.link(name, L)
            a.visible_camera, a.visible_glossy = False, False  # the glints in the eyes are part of the eyes
            if name == "rim light":  # it edges people and what they hold; on the ground behind them it would bleach everything
                a.light_linking.receiver_collection = a.light_linking.blocker_collection = self.lively  # and no wall stands in its way
            for j in range(3):
                self.held(curve(a, "location", j, self.frames, where[:, j]), cut)
            aim = focus - where
            q = np.array([Vector(v).to_track_quat("-Z", "Y") for v in aim])
            for j in range(4):
                self.held(curve(a, "rotation_quaternion", j, self.frames, q[:, j]), cut)
            far = np.linalg.norm(aim, axis=1)
            self.held(curve(L, "size", None, self.frames, H * size), cut)
            self.held(curve(L, "energy", None, self.frames, energy * far ** 2), cut)

    @staticmethod
    def held(fc, cut):
        """A cut is a cut: nothing slides from one shot into the next."""
        for i in np.nonzero(cut)[0]:
            fc.keyframe_points[int(i)].interpolation = "CONSTANT"

    def particles(self):
        """Fire, smoke, snow and sparks: small soft cards that face the camera, rebuilt for every frame."""
        self.cards = []
        for i, c in enumerate(self.clouds):
            me = bpy.data.meshes.new(f"effect {i}")
            o = self.link(me.name, me)
            o.visible_shadow = False
            m = bpy.data.materials.new(me.name)
            m.cycles.emission_sampling = "NONE"
            m.node_tree.nodes.clear()
            n = Nodes(m.node_tree)
            uv = n.add("ShaderNodeAttribute", attribute_name="corner").outputs["Vector"]
            r = n.add("ShaderNodeVectorMath", {0: uv}, operation="LENGTH").outputs["Value"]
            tint = n.add("ShaderNodeAttribute", attribute_name="tint")
            if c["shape"] in ("card", "rain"):
                a = 1.0
            elif c["shape"] in ("smoke", "steam", "dust", "fire"):
                P = n.add("ShaderNodeNewGeometry").outputs["Position"]
                a = n.math("MULTIPLY", n.step(r, .15, 1.0, 1.0, 0.0), n.step(n.noise(P, 14, 4, .65), .3, .62))
            elif c["shape"] == "heart":
                q = n.add("ShaderNodeSeparateXYZ", {0: uv})
                x, y = n.math("ABSOLUTE", n.math("MULTIPLY", q.outputs[0], 1.15)), n.math("ADD", n.math("MULTIPLY", q.outputs[1], 1.15), .1)
                e = n.math("ADD", n.math("POWER", x, 2.0), n.math("POWER", n.math("SUBTRACT", y, n.math("MULTIPLY", n.math("SQRT", x), .7)), 2.0))
                a = n.step(e, .58, .66, 1.0, 0.0)
            else:
                a = n.step(r, .2, 1.0, 1.0, 0.0)
            a = n.math("MULTIPLY", a, tint.outputs["Alpha"])
            if c["adds"] or c["shape"] in ("rain", "snow"):
                e = n.add("ShaderNodeEmission", {0: tint.outputs["Color"], 1: n.math("MULTIPLY", a, 1.0)})
                s = n.add("ShaderNodeAddShader", {0: n.add("ShaderNodeBsdfTransparent").outputs[0], 1: e.outputs[0]})
            else:
                b = n.add("ShaderNodeBsdfPrincipled", {"Base Color": tint.outputs["Color"], "Roughness": 1.0, "Subsurface Weight": .5, "Emission Color": tint.outputs["Color"], "Emission Strength": .12, "Specular IOR Level": 0.0})
                s = n.add("ShaderNodeMixShader", {0: a, 1: n.add("ShaderNodeBsdfTransparent").outputs[0], 2: b.outputs[0]})
            n.set(n.add("ShaderNodeOutputMaterial").inputs[0], s.outputs[0])
            me.materials.append(m)
            self.cards.append((o, m, self.p.get(c["data"], 8), np.r_[0, np.cumsum(c["counts"])].astype(int), c["shape"]))

    def step(self, f):
        """Set up frame f (from 0): everything that is not an ordinary animation curve."""
        for m, t in self.water:
            t.outputs[0].default_value = f / self.d["fps"] * .35
        self.drift.inputs["Location"].default_value = (f / self.d["fps"] * .008, 0, 0)
        if not self.clouds:
            return
        M = C @ mats(np.array(self.d["cams"][f][:16]))[0]
        r, u = M[:3, 0], M[:3, 1]
        for o, m, data, at, shape in self.cards:
            rows = data[at[f]:at[f + 1]]
            old = o.data
            n = len(rows)
            c = np.array([[-1, -1], [1, -1], [1, 1], [-1, 1]], np.float32)
            size = rows[:, 3:4]
            if shape == "rain":
                a, b = np.array([1.0, 0, 0]) * .004, np.array([0, 0, 1.0]) * .22
            else:
                a, b = r, u
            p = up(rows[:, :3])[:, None] + (c[None, :, :1] * a + c[None, :, 1:] * b) * (size[:, None] if shape != "rain" else 1)
            idx = (np.array([0, 1, 2, 0, 2, 3])[None] + np.arange(n)[:, None] * 4).ravel()
            tint = np.repeat(rows[:, 4:8], 4, 0)
            corner = np.tile(np.c_[c, np.zeros(4)], (n, 1))
            o.data = triangles(old.name, p.reshape(-1, 3), idx, {"tint": ("FLOAT_COLOR", tint), "corner": ("FLOAT_VECTOR", corner)}, m) if n else bpy.data.meshes.new(old.name)
            bpy.data.meshes.remove(old)


# ---------------------------------------------------------------- pictures

def device(scene):
    """The fastest graphics card Blender can use, or the processor."""
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"):
        try:
            prefs.compute_device_type = kind
            prefs.refresh_devices()
        except Exception:
            continue
        cards = [d for d in prefs.devices if d.type == kind]
        if cards:
            for d in prefs.devices:
                d.use = d.type == kind
            scene.cycles.device = "GPU"
            return cards[0].name
    scene.cycles.device = "CPU"
    return ""


def settings(b, size, samples, blur):
    s = b.scene
    s.render.engine = "CYCLES"
    card = device(s)
    y, r = s.cycles, s.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = *size, 100
    r.use_persistent_data = True
    r.use_motion_blur, r.motion_blur_shutter, r.motion_blur_position = blur, .5, "START"
    r.compositor_device = "GPU" if card else "CPU"
    y.samples, y.use_adaptive_sampling, y.adaptive_threshold, y.adaptive_min_samples = samples, True, .04, max(8, samples // 4)
    y.use_denoising, y.denoiser, y.denoising_input_passes, y.denoising_prefilter = True, "OPENIMAGEDENOISE", "RGB_ALBEDO_NORMAL", "ACCURATE"
    y.max_bounces, y.diffuse_bounces, y.glossy_bounces, y.transmission_bounces, y.transparent_max_bounces, y.volume_bounces = 6, 3, 2, 4, 12, 0
    y.sample_clamp_indirect, y.sample_clamp_direct, y.caustics_reflective, y.caustics_refractive = 4, 0, False, False
    y.use_light_tree, y.seed = True, 1
    y.use_animated_seed = False
    r.use_simplify = False
    return card


def grade(b):
    """Glow around bright things, a soft vignette and the contrast of each look."""
    s, look = b.scene, b.look
    v = s.view_settings
    try:  # the neutral curve keeps a yellow coat yellow in bright sun, where AgX turns it pink. Lamplight near walls needs AgX, or it burns out to orange
        v.view_transform, v.look = ("AgX", "AgX - High Contrast") if look.get("mono") else ("AgX", "AgX - Punchy") if b.d["inside"] else ("Khronos PBR Neutral", "None")
    except TypeError:
        v.view_transform, v.look = "AgX", "AgX - Medium High Contrast"
    v.exposure = math.log2(max(.1, b.d["sky"]["exposure"])) - (.1 if v.view_transform == "AgX" else .8)
    t = bpy.data.node_groups.new("grade", "CompositorNodeTree")
    t.interface.new_socket(name="Image", in_out="INPUT", socket_type="NodeSocketColor")
    t.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    n = Nodes(t)
    c = n.add("NodeGroupInput").outputs[0]
    g = n.add("CompositorNodeGlare", {"Image": c, "Type": "Bloom", "Threshold": 1.4, "Strength": min(1, look.get("bloom", .3) * 1.1), "Size": .55})
    c = g.outputs[0]
    if look.get("paint"):
        k = n.add("CompositorNodeKuwahara", {"Image": c, "Size": 3.0 * s.render.resolution_y / 720})
        c = k.outputs[0]
    h = n.add("CompositorNodeHueSat", {"Image": c, "Saturation": look.get("sat", 1) * (1.08 if b.d["inside"] else 1)})
    c = h.outputs[0]
    n.set(n.add("NodeGroupOutput").inputs[0], c)
    s.compositor_effects.new("grade").node_group = t


def match(b, folder):
    """Set the exposure so that these pictures are as bright as the preview: a tiny, quick rendering of a few shots shows by how much."""
    s, wanted = b.scene, b.d.get("bright") or []
    if not wanted:
        return
    y, r = s.cycles, s.render
    kept = r.resolution_percentage, y.samples, y.adaptive_min_samples, y.use_denoising, r.filepath, r.use_motion_blur
    r.resolution_percentage, y.samples, y.adaptive_min_samples, y.use_denoising, r.use_motion_blur = 12, 12, 0, False, False
    path, dim = str(folder) + "-light.jpg", .76 if b.d["inside"] else 1  # real lamplight has deep shadows: as bright as the preview it would burn out
    r.filepath = path
    for turn in range(3):
        logs = []
        for f, want in wanted[:3] if turn else wanted[:1]:
            s.frame_set(f + 1)
            b.step(f)
            bpy.ops.render.render(write_still=True)
            i = bpy.data.images.load(path, check_existing=False)
            v = np.empty(len(i.pixels), np.float32)
            i.pixels.foreach_get(v)
            bpy.data.images.remove(i)
            got = float((v.reshape(-1, 4)[:, :3] @ (.2126, .7152, .0722)).mean())
            logs.append(math.log2(max(.02, want * dim) / max(.02, got)))
        off = sum(logs) / len(logs)
        s.view_settings.exposure += max(-1.5, min(1.5, off * 1.5))  # the film curve softens every change
        if turn and abs(off) < .06:
            break
    Path(path).unlink(missing_ok=True)
    r.resolution_percentage, y.samples, y.adaptive_min_samples, y.use_denoising, r.filepath, r.use_motion_blur = kept


if __name__ == "__main__":
    job = json.loads(Path(sys.argv[sys.argv.index("--") + 1]).read_text())
    if job.get("probe"):
        say(card=device(bpy.context.scene))
        sys.exit()
    t0 = time.time()
    b = Build(Pack(job["pack"]))
    card = settings(b, job["size"], job["samples"], job.get("blur", False))
    grade(b)
    b.scene.render.image_settings.file_format = "JPEG"
    say(built=round(time.time() - t0, 1), card=card, verts=sum(len(m.vertices) for m in bpy.data.meshes))
    t1 = time.time()
    match(b, job["out"] or job.get("blend"))
    say(exposure=round(b.scene.view_settings.exposure, 2), seconds=round(time.time() - t1, 1))
    if job.get("blend"):
        b.scene.frame_set(1)
        b.step(0)
        bpy.ops.file.pack_all()
        bpy.ops.wm.save_as_mainfile(filepath=job["blend"], compress=True)
    for f in job["frames"]:
        t1 = time.time()
        b.scene.frame_set(f + 1)
        b.step(f)
        b.scene.render.filepath = f"{job['out']}-{f:04}.jpg"
        bpy.ops.render.render(write_still=True)
        say(frame=f, seconds=round(time.time() - t1, 1))
