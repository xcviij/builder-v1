"""Tests of the parts a film is made of: how characters move, houses and boats, the music, the sounds, the mix, and the film renderer."""
from __future__ import annotations

import json
import os
import re
import shutil

import cv2
import numpy as np
import pytest

from studio import blender, catalog, composer, config, foley, looks, render3d, sampler, store, theatre
from studio.media import RATE, duration
from studio.render3d import SceneError
from tests.test_studio import OFFLINE, home  # noqa: F401
from tests.test_theatre import HERO, SET, TUNE, stills

browser = pytest.mark.skipif(not render3d.ready(), reason="needs: python -m playwright install chromium")
PIP = HERO.replace("COLOR", "#c33")


def ask_stage(program: str, at: float = 1.0, cast: str = PIP, **more) -> object:
    """Runs `program` inside a scene at one moment. What it returns comes back here, carried by an error message."""
    direct = "function direct(k, s) { const P = s.actors.Pip; P.place(0, 0, 0); const V = k.THREE.Vector3\n%s }" % program.replace(
        "TELL", f"s.update(t => {{ if (t < {at} - .01) return; P.apply(t); throw Error('[[' + JSON.stringify(tell(t)) + ']]') }})")
    with pytest.raises(SceneError) as e:
        stills(world=SET, cast={"Pip": {"code": cast, "height": 1.4}}, scene=direct, duration=4, times=[at - .03, at], **more)
    found = re.search(r"\[\[(.*)\]\]", str(e.value))
    assert found, e.value
    return json.loads(found[1])


@browser
@pytest.mark.parametrize("act", ["cheer", "wave", "think", "cover", "clap", "hug"])
def test_hands_never_go_through_a_big_head(act):
    big = PIP.replace("size: [.25,.25,.25]", "size: [.42,.34,.3]").replace("B('head', [0,1.15,0], [.25,.25,.25])", "B('head', [0,1.15,0], [.42,.34,.3])")
    assert "[.42,.34,.3]" in big
    inside = ask_stage(f"P.do(0, '{act}', {{ for: 3 }}); const tell = () => ['L', 'R'].map(q => {{ const c = P.bones.head.worldToLocal(P.tips[q].clone()).sub(new V(0, .15, 0)); return Math.hypot(c.x / .42, c.y / .34, c.z / .3) }}); TELL", 1.4, big)
    assert min(inside) > .97


@browser
def test_the_bright_spot_never_covers_the_pupil():
    """A highlight that stays put while the eye moves ends up in the middle of the pupil, and the eye looks blind."""
    looks = "[[0,1.2,4],[-1.6,2.6,3],[-1.2,1.8,3],[1.6,2.4,3],[-1.6,.4,3],[1.6,.2,3]]"
    near = ask_stage("""P.feel(0, 'joy'); const at = %s; at.forEach((q, i) => P.look(.1 + i * .6, q)); const tell = () => { const cam = new k.THREE.PerspectiveCamera(); cam.position.set(0, 1.2, 4); cam.lookAt(0, 1.1, 0); cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert()
      return at.flatMap((_, i) => { P.apply(.65 + i * .6); P.root.updateMatrixWorld(true); const out = []; for (const e of P.eyes) e.traverse(m => { if (!m.userData.glint) return; const [x, y, size] = m.userData.glint(cam), g = new V(0, 0, 1).transformDirection(m.parent.matrixWorld).transformDirection(cam.matrixWorldInverse); out.push(Math.hypot(x - g.x, y - g.y) / size) }); return out }) }; TELL""" % looks,
                     3.9, "function build(k) { return k.character(k.person({ age: 'child' })) }")
    assert len(near) == 12 and min(near) > 1.1, near  # its edge never reaches the middle


@browser
def test_a_stitch_beside_a_hanging_hand_stays_on_the_bag():
    """Thin things follow the surface under them. A thumb that happens to be close must not carry a stitch away."""
    bones = ask_stage("""const tell = () => { const m = P.root.children.find(m => m.userData.part === 'stitch'), { skinIndex: I, skinWeight: W } = m.geometry.attributes, on = new Set(); for (let i = 0; i < I.count * 4; i++) if (W.array[i] > .02) on.add(m.skeleton.bones[I.array[i]].name); return [...on] }; TELL""", 1,
                      """function build(k) { const c = k.animal({ species: 'fox', stands: 2, height: 1 }), h = c.spots.handL, at = [-h[0] + .012, h[1] - .02, h[2] + .05]
      c.pieces.push({ name: 'stitch', mat: 'cloth', noFace: true, blend: .001, parts: [{ shape: 'limb', bone: 'hips', from: at, to: [at[0], at[1] + .02, at[2]], r: .003, color: '#fff' }] }); return k.character(c) }""")
    assert not [b for b in bones if re.match("(arm|fore|hand|thumb|fingers|head)", b)], bones


BEAR = "function build(k) { return k.character(k.animal({ species: 'bear' })) }"


@browser
@pytest.mark.parametrize("who", [BEAR, "function build(k) { return k.character(k.person({ age: 'adult' })) }"])
def test_a_long_reach_keeps_the_arm_whole_and_the_toes_on_the_ground(who):
    """The arm gets longer to reach something far away: its skin has to come along, or the hand floats in front of it."""
    program = """P.do(0, 'reach', { hand: 'L', at: %s, for: 3 }); const tell = () => { const v = new V(), hand = new V(), out = []; let toes = 9
      for (const t of [0, 1.6]) { P.apply(t); P.root.updateMatrixWorld(true); P.bones.handL.getWorldPosition(hand); let near = 9
        for (const m of P.root.children) { if (!m.isSkinnedMesh) continue; const { skinIndex: I, skinWeight: W, position } = m.geometry.attributes, names = m.skeleton.bones.map(b => b.name)
          for (let i = 0; i < position.count; i++) { let arm = 0; for (let j = 0; j < 4; j++) if (/^fore/.test(names[I.array[i * 4 + j]])) arm += W.array[i * 4 + j]
            const foot = /^foot/.test(names[I.array[i * 4]]); if (arm > .9 || foot) m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld); if (arm > .9) near = Math.min(near, v.distanceTo(hand)); if (foot && t) toes = Math.min(toes, v.y) } }
        out.push(near, P.bones.handL.getWorldPosition(new V()).distanceTo(P.bones.armL.getWorldPosition(new V()))) }
      return [...out, toes] }; TELL"""
    calm, short, pulled, long, _ = ask_stage(program % "[2.4, .7, .5]", 1.6, who)
    assert long > short * 1.3 and pulled < calm + .03  # much longer, and still attached
    assert abs(ask_stage(program % "[.4, 3, .5]", 1.6, who)[4]) < .012  # high up: on the toes, not in the air


@browser
def test_a_reach_gets_to_the_shelf_and_a_thing_that_is_let_go_falls():
    gap = ask_stage("P.do(0, 'reach', { hand: 'R', at: [-.3, 1.36, .28], for: 3 }); const tell = () => [P.tips.R.distanceTo(new V(-.3, 1.36, .28)), P.root.position.y]; TELL", 1.2)
    assert gap[0] < .09 and gap[1] == 0
    y = ask_stage("const cup = k.ball(.05, k.mat('#fff', 'plain')); P.hold(0, cup, { by: 'R', raise: .6, until: 1 }); const tell = () => cup.position.y; TELL", 3)
    assert 0 < y < .08


@browser
def test_someone_looks_at_the_thing_in_their_hand_even_in_a_single_picture():
    looks = "const cup = k.ball(.05, k.mat('#fff', 'plain')); P.hold(0, cup, { by: 'R', raise: .8 }).look(0, cup); const tell = () => P.bones.head.quaternion.y; TELL"
    assert ask_stage(looks, 2) < -.05  # the right hand is on the negative side


@browser
def test_a_laugh_closes_the_eyes_smoothly_from_below():
    low, top, back = ask_stage("""P.feel(0, 'joy').do(.5, 'laugh', { for: 2 }); const tell = () => { const e = P.eyes[0].userData; let back = 0, was = -9
      for (let u = .4; u < 1.2; u += .02) { P.apply(u); const now = -e.low.rotation.x; back = Math.max(back, was - now); was = now } return [was, -e.top.rotation.x, back] }; TELL""", 1.2)
    assert low > .3 and back < .01  # the lower lid rises high, and never falls back on the way
    assert top <= low + .01  # both meet, with no slit left


@browser
def test_a_strap_stays_whole_when_the_arm_goes_up():
    fox = """function build(k) { const c = k.animal({ species: 'fox', stands: 2, height: .9 }), ny = c.spots.neck[1], cy = c.spots.chest[1]
      c.pieces.push({ name: 'strap', mat: 'leather', noFace: true, blend: .006, detail: 1, parts: c.wrap([[-.14, cy - .06, .1], [.03, cy + .015, .13], [.1, ny - .07, .07], [.115, ny - .055, 0], [.08, ny - .075, -.08], [-.1, cy - .05, -.09]], { r: .0105, lift: .008, color: '#642' }) }); return k.character(c) }"""
    longest = ask_stage("""P.do(0, 'cheer', { for: 9 }); const tell = () => { P.root.updateMatrixWorld(true)
      const m = P.root.children.find(m => m.userData.part === 'strap'), I = m.geometry.index.array, at = i => m.getVertexPosition(i, new V()).applyMatrix4(m.matrixWorld); let far = 0
      for (let i = 0; i < I.length; i += 3) far = Math.max(far, at(I[i]).distanceTo(at(I[i + 1])), at(I[i + 1]).distanceTo(at(I[i + 2]))); return far }; TELL""", 1, fox)
    assert longest < .06, longest  # a torn strap has long splinters


@browser
def test_a_beard_opens_with_the_mouth():
    old = "function build(k) { return k.character(k.person({ age: 'elder', height: 1.6, beard: { style: 'full', color: '#fff' } })) }"
    down = ask_stage("""P.do(1, 'laugh', { for: 2 }); const tell = () => { const m = P.faces.find(m => m.userData.part === 'beard'), I = m.geometry.index.array, all = t => { P.apply(t); P.root.updateMatrixWorld(true)
      const y = []; for (let i = 0; i < I.length; i += 90) y.push(P.bones.head.worldToLocal(m.localToWorld(m.getVertexPosition(I[i], new V()))).y); return y }, a = all(.5), b = all(2); return a.reduce((d, y, i) => Math.max(d, y - b[i]), 0) }; TELL""", 2, old)
    assert down > .006, down  # the beard under the lip goes down with the jaw


@browser
def test_eyes_of_people_show_sadness_and_joy():
    child = "function build(k) { return k.character(k.person({ age: 'child' })) }"
    calm, joy, sad = ask_stage("""P.feel(0, 'neutral').feel(.6, 'joy').feel(2.2, 'sad'); const tell = () => [.5, 2.1, 3.8].map(t => { P.apply(t); const e = P.eyes.find(e => e.userData.side > 0).userData; return [-e.low.rotation.x, e.top.rotation.z] }); TELL""", 3.9, child)
    assert joy[0] > calm[0] + .2, (calm, joy)  # a smile lifts the lower lids
    assert sad[1] < calm[1] - .2, (calm, sad)  # the outer corners of the lids fall, or a sad child would look cross


@browser
def test_who_sits_at_the_start_does_not_sit_down_first():
    first, later = ask_stage("P.do(0, 'sit', { for: 9 }); const y = t => { P.apply(t); return P.bones.hips.position.y }, tell = () => [y(0), y(1)]; TELL", 1)
    assert abs(first - later) < .02


@browser
def test_a_patch_stays_on_the_coat_when_the_body_turns():
    coat = """function build(k) { const c = k.person({ top: { kind: 'coat' }, height: 1.7 }), y = .42
      c.pieces.push({ name: 'patch', mat: 'cloth', noFace: true, blend: .002, detail: 1, parts: [c.patch({ x: .05, y0: y + .02, y1: y - .02, w0: .02, w1: .02, lift: .001, thick: .004, color: '#c73' })] }); return k.character(c) }"""
    gap = ask_stage("""P.pose(0, { chest: [24, 26, -10] }, { ease: .2, for: 9 }); const tell = () => {
      P.root.updateMatrixWorld(true); const of = n => P.root.children.find(m => m.userData.part === n), all = m => [...Array(m.geometry.attributes.position.count).keys()].map(i => m.getVertexPosition(i, new V()).applyMatrix4(m.matrixWorld)), top = all(of('top'))
      return all(of('patch')).filter((_, i) => i % 40 === 0).reduce((far, p) => Math.max(far, top.reduce((d, q) => Math.min(d, q.distanceTo(p)), 9)), 0) }; TELL""", 1, coat)
    assert gap < .03, gap


@browser
@pytest.mark.parametrize("species", ["dog", "bear", "fox", "cat"])
def test_a_happy_animal_keeps_its_eyes_free_and_its_mouth_clean(species):
    animal = "function build(k) { return k.character(k.animal({ species: '%s' })) }" % species
    seen = ask_stage("""P.feel(0, 'joy'); const tell = () => { P.root.updateMatrixWorld(true)
      const e = P.def.face.eyes, at = [].concat(e.at), r = Math.max(...[].concat(e.size)), v = new V(), coat = P.root.children.filter(m => m.isSkinnedMesh && m.geometry.attributes.aFluff && m.userData.part !== 'face' && m.geometry.morphAttributes.position), face = P.root.children.find(m => m.userData.part === 'face')
      let over = 0; for (const m of [face, coat[0]]) for (let i = 0; i < m.geometry.attributes.position.count; i++) { v.fromBufferAttribute(m.geometry.attributes.position, i); m.morphTargetInfluences.forEach((w, j) => v.addScaledVector(new V().fromBufferAttribute(m.geometry.morphAttributes.position[j], i), w)); if (Math.hypot(Math.abs(v.x) - Math.abs(at[0]), v.y - at[1]) < r * .55 && v.z > at[2] + r) over++ }
      return [coat.length, coat.every(m => m.morphTargetInfluences.some(w => w > .1)), over] }; TELL""", 2, animal)
    assert seen[0] == 5 and seen[1] and seen[2] == 0, seen


@browser
@pytest.mark.parametrize("design", ["film", "plush", "felt", "picture", "clay", "vinyl", "chibi", "lowpoly"])
def test_people_get_the_face_and_the_hair_that_fit_the_design(design):
    """A doll has round button eyes and no teeth. The hair of a toy is one closed shape, so it never looks torn."""
    gran = "function build(k) { return k.character(k.person({ age: 'elder', hair: { style: 'bun', color: '#ddd' } })) }"
    eyes, lids, teeth, torn = ask_stage("""P.feel(0, 'joy'); const tell = () => { let teeth = 0; P.root.traverse(m => { if (m.isMesh && m.userData.part === 'teeth' && m.morphTargetInfluences) teeth++ })
      const g = P.root.children.find(m => m.userData.part === 'hair').geometry, I = g.index.array, seen = new Map(); for (let i = 0; i < I.length; i += 3) for (let j = 0; j < 3; j++) { const a = I[i + j], b = I[i + (j + 1) % 3], k = Math.min(a, b) + '_' + Math.max(a, b); seen.set(k, (seen.get(k) ?? 0) + 1) }
      let open = 0; for (const n of seen.values()) if (n === 1) open++; const e = P.def.face.eyes; return [e.kind ?? 'eye', !!e.lids, teeth, open / seen.size] }; TELL""", 2, gran, design=design)
    doll = design in ("plush", "felt", "picture")
    assert (eyes == "dot", lids, teeth) == ((True, False, 0) if doll else (False, True, 1)), (eyes, lids, teeth)
    assert torn > .01 if design == "film" else torn < .001, torn  # strands are thin open tubes


@browser
def test_houses_and_boats_come_in_every_kind():
    world = """function build(k) { k.sky({ time: 'day' }); k.terrain({ size: 60, height: () => 0, color: '#6a5', kind: 'earth' }); let x = -12
      for (const o of [{ style: 'plaster', sign: 'fish' }, { style: 'timber', sign: 'bread', balcony: true }, { style: 'boards', sign: 'anchor', shutters: '#264' }, { sign: 'cup', plants: true }]) { const h = k.house({ ...o, seed: x }); h.position.set(x += 5, 0, -9); k.add(h) }
      x = -8; for (const rig of ['sail', 'furled', 'cabin', 'none']) { const b = k.boat({ length: 3, rig, seed: 2, lamp: true }), s = new k.THREE.Box3().setFromObject(b).getSize(new k.THREE.Vector3()); if (Math.max(s.x, s.z) < 2.8 || Math.max(s.x, s.z) > 4.6) throw Error(rig + ' is ' + s.x + ' by ' + s.z); b.position.set(x += 4, 0, 0); k.add(b) } }"""
    pictures, _ = stills(world=world, mode="place", only=[0])
    assert pictures[0].std() > 15


@browser
@pytest.mark.parametrize("design", list(catalog.DESIGNS))
def test_every_design_gives_its_own_picture(design):
    scene = "function direct(k, s) { s.actors.Pip.place(0, 0, 0).feel(0, 'happy'); s.shot(0, { on: ['Pip'], size: 'full' }) }"
    fox = "function build(k) { return k.character(k.animal({ species: 'fox', stands: 2, height: .9 })) }"
    a, b = (stills(world=SET, cast={"Pip": {"code": fox, "height": .9}}, scene=scene, duration=2, times=[1], design=d)[0][0] for d in (design, "chibi" if design == "film" else "film"))
    assert a.std() > 15 and np.abs(a.astype(float) - b).mean() > 1.2


WOOD = {"name": "Wooden toys", "note": "Carved and painted.", "base": "vinyl", "eyes": "button", "shading": "soft", "body": [{"setting": "head", "value": 1.1}],
        "materials": [{"what": "bodies", "made_of": "wood"}, {"what": "ground", "made_of": "felt"}], "finish": [{"setting": "blur", "value": 9}]}


def test_a_design_of_your_own_only_holds_what_the_kit_can_do():
    d = looks.check(WOOD)
    assert d["body"] == {"head": 1.1} and d["materials"] == {"bodies": "wood", "ground": "felt"} and d["finish"] == {"blur": 2}  # within its limits
    assert looks.check(d) == d  # also when it comes back from the code window
    for wrong, says in (({"base": "marzipan"}, "base"), ({"body": {"tentacles": 2}}, "tentacles"), ({"materials": {"bodies": "lava"}}, "lava"), ({"finish": {"glow": "lots"}}, "number")):
        with pytest.raises(ValueError, match=says):
            looks.check({**d, **wrong})
    ids = [c["id"] for c in looks.controls(d)]
    assert len(ids) == len(set(ids)) == 3 + len(looks.THINGS) + len(looks.BODY) + len(looks.FINISH)
    kit = (render3d.STAGE / "designs.js").read_text(encoding="utf-8") + (render3d.STAGE / "kit.js").read_text(encoding="utf-8")
    for word in (*looks.BODY, *looks.THINGS, *(m for m in looks.MATERIALS if " " not in m)):
        assert re.search(rf"\b{word}: ", kit), word


@browser
def test_every_material_of_your_own_design_can_be_drawn():
    scene = "function direct(k, s) { s.actors.Pip.place(0, 0, 0).feel(0, 'happy'); s.shot(0, { on: ['Pip'], size: 'medium' }) }"
    fox = "function build(k) { return k.character(k.animal({ species: 'fox', stands: 2, height: .9 })) }"
    seen = []
    for m in ("knit", "velvet", "porcelain", "paper", "wood"):
        d = {**looks.check(WOOD), "materials": {"bodies": m}, "tweaks": {"finish.color": 1.2, "eyes": "glossy"}}
        seen.append(stills(world=SET, cast={"Pip": {"code": fox, "height": .9}}, scene=scene, duration=2, times=[1], design=d)[0][0].astype(float))
    assert all(x.std() > 15 for x in seen) and all(np.abs(a - b).mean() > .8 for a, b in zip(seen, seen[1:]))


@browser
def test_a_packed_scene_carries_its_brightness_and_no_program(tmp_path):
    path = tmp_path / "scene.json"
    direct = "function direct(k, s) { s.actors.Pip.place(0, 0, 0); s.shot(0, { on: ['Pip'], size: 'full' }); /* SECRET WORDS */ }"
    render3d.render({"kind": "pack", "size": [160, 90], "spec": {"style": "animated", "world": SET, "cast": {"Pip": {"code": PIP, "height": 1.4}}, "scene": direct, "duration": 1, "film": True}, "fps": 10, "files": [str(path)]})
    text = path.read_text()
    d = json.loads(text)
    assert d["bright"] and all(0 < b < 1 for _, b in d["bright"])
    assert "function" not in text and "SECRET WORDS" not in text


@browser
def test_closed_lids_are_as_furry_as_the_face_and_have_its_color():
    fox = "function build(k) { return k.character(k.animal({ species: 'fox', stands: 2, height: .9 })) }"
    fur, lid, coat, bare = ask_stage("""const tell = () => { const L = P.eyes[0].userData.top.children[0], C = L.geometry.attributes.color, F = L.geometry.attributes.aFluff, i = 20 * 27 + 18, want = P.beside(P.def.face.eyes.at, P.def.face.eyes.size)
      return [L.userData.fluff[1], [C.getX(i), C.getY(i), C.getZ(i)], want.toArray(), F.getX(20 * 27)] }; TELL""", 1, fox)
    assert fur > .05 and bare == 0  # none on the edge, where the dark line shows that the eye is closed
    assert lid == pytest.approx(coat, abs=.02) and lid[0] > lid[2] * 3  # orange, not the white of the cheek


@browser
def test_lids_keep_their_shape_on_the_way_to_blender(tmp_path):
    """A lid turns inside an eye that is taller than deep. Blender loses that skew unless the lid hangs from the eye, and then the eyeball pokes through it."""
    path = tmp_path / "scene.json"
    fox = "function build(k) { return k.character(k.animal({ species: 'fox', stands: 2, height: .9 })) }"
    direct = "function direct(k, s) { s.actors.Pip.place(0, 0, 0).do(0, 'blow', { hand: 'R', for: 2 }); s.shot(0, { on: ['Pip'], size: 'full' }) }"
    render3d.render({"kind": "pack", "size": [160, 90], "spec": {"style": "animated", "world": SET, "cast": {"Pip": {"code": fox, "height": .9}}, "scene": direct, "duration": 1, "film": True}, "fps": 4, "files": [str(path)]})
    d, raw = json.loads(path.read_text()), path.with_suffix(".bin").read_bytes()
    get = lambda r: np.frombuffer(raw, "<f4", r[1], r[0]).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float)
    lids, skew = [m for m in d["meshes"] if m["part"] in ("lid", "fur") and m.get("L")], lambda M: max(abs(a[:, i] @ a[:, j]) / (np.linalg.norm(a[:, i]) * np.linalg.norm(a[:, j])) for a in M[:, :3, :3] for i, j in ((0, 1), (0, 2), (1, 2)))
    assert sum(m["part"] == "lid" for m in lids) == 4 and sum(m["part"] == "fur" for m in lids) == 4
    for m in lids:
        assert np.allclose(get(d["holders"][m["holder"]]) @ get(m["L"]), get(m["M"]), atol=1e-5)
        assert skew(get(m["L"])) < 1e-4
    assert max(skew(get(m["M"])) for m in lids) > .02  # what would have been lost


@browser
@pytest.mark.skipif(not (os.environ.get("STUDIO_BLENDER") and shutil.which(os.environ["STUDIO_BLENDER"])), reason="needs Blender: set STUDIO_BLENDER")
def test_the_film_renderer_makes_a_clip_goes_on_after_a_stop_and_saves_a_blender_file(tmp_path, monkeypatch):
    monkeypatch.setitem(blender.QUALITY, "draft", {**blender.QUALITY["draft"], "lines": 90, "samples": 2, "fps": 5})
    direct = "function direct(k, s) { s.actors.Pip.place(0, 0, 0).do(0, 'wave'); s.shot(0, { on: ['Pip'], size: 'full' }) }"
    spec, seen = {"style": "animated", "world": SET, "cast": {"Pip": {"code": PIP, "height": 1.4}}, "scene": direct, "duration": 1}, []
    blender.clip(spec, tmp_path / "a.mp4", (160, 90), "draft", lambda: len(seen) >= 2, seen.append)
    kept = sorted((tmp_path / "frames").rglob("f-*.jpg"))
    assert not (tmp_path / "a.mp4").exists() and len(kept) >= 2
    before = {f.name: f.stat().st_mtime_ns for f in kept}
    monkeypatch.setattr(shutil, "rmtree", lambda *a, **k: None)
    blender.clip(spec, tmp_path / "a.mp4", (160, 90), "draft")
    assert all((kept[0].parent / n).stat().st_mtime_ns == t for n, t in before.items())
    assert duration(tmp_path / "a.mp4") == pytest.approx(1, abs=.1)
    frame = cv2.imread(str(kept[0]))
    assert frame.std() > 12 and 40 < frame.mean() < 215
    blender.export(spec, tmp_path / "a.blend", (160, 90))
    assert (tmp_path / "a.blend").stat().st_size > 50_000


# ---------------------------------------------------------------- music and sound

def test_a_wrong_note_is_explained_with_its_place():
    for bad, says in (("H4:4", "H4"), ("C4:3", "bar"), ("E4:1 G4:1 C5:9", "bar")):
        tune = json.loads(json.dumps(TUNE))
        tune["sections"][0]["parts"][0]["notes"] = " | ".join([bad] + ["C4:4"] * 7)
        with pytest.raises(ValueError) as e:
            composer.check(tune, 1)
        assert says in str(e.value) and "flute" in str(e.value).lower()


def test_every_instrument_plays_without_the_download():
    for name in [*sampler.INSTRUMENTS, "drums"]:
        x = sampler.play(name, 60 if name != "drums" else 38, .8, .5, None)
        assert np.isfinite(x).all() and np.abs(x).max() > .005, name


def test_every_sound_a_scene_may_ask_for_exists_and_is_heard():
    script = (render3d.STAGE / "film.js").read_text(encoding="utf-8")
    kinds = re.findall(r"'(\w+)'", re.search(r"export const SOUNDS = \[(.*?)\]", script)[1])
    assert len(kinds) > 30
    for kind in kinds:
        assert kind in foley.LEVEL
        x = foley.make(kind)
        assert np.isfinite(x).all() and np.abs(x).max() > .02, kind
    x = foley.track([{"t": .5, "kind": "bell", "level": .8}], 3)
    assert np.abs(x[:int(.45 * RATE)]).max() < 1e-4


# ---------------------------------------------------------------- the example film

def test_the_example_is_added_once_and_stays_away_when_deleted(home, monkeypatch, tmp_path):  # noqa: F811
    source = tmp_path / "package" / "example"
    source.mkdir(parents=True)
    p = store.Project(id="feedfacecafe", title="Example", idea="x", engines=OFFLINE, demo=True)
    (source / "project.json").write_text(json.dumps(p.model_dump()))
    monkeypatch.setattr(config, "PACKAGE", source.parent)
    a = store.Store()
    a.example()
    a.load()
    assert a.get("feedfacecafe").demo
    shutil.rmtree(config.DATA / "projects" / "feedfacecafe")
    b = store.Store()
    b.example()
    b.load()
    assert b.get("feedfacecafe") is None


@pytest.mark.parametrize("noted", [True, False])
def test_a_newer_example_takes_the_place_of_an_untouched_one_only(home, monkeypatch, tmp_path, noted):  # noqa: F811
    source, mine = tmp_path / "package" / "example", config.DATA / "projects" / "feedfacecafe"
    source.mkdir(parents=True)
    monkeypatch.setattr(config, "PACKAGE", source.parent)
    p = store.Project(id="feedfacecafe", title="First", idea="x", engines=OFFLINE, demo=True)

    def ship(title):
        p.title = title
        (source / "project.json").write_text(json.dumps(p.model_dump()))
        (source / f"{title}.txt").write_text(title)

    def start():
        s = store.Store()
        s.example()
        s.load()
        return s

    ship("First")
    start()
    if not noted:  # as the first examples were added
        monkeypatch.setattr(store, "FIRST", {store._version(source / "project.json")})
        (config.DATA / "example.txt").write_text("The example film was added.")
    ship("Second")
    s = start()
    assert s.get("feedfacecafe").title == "Second" and (mine / "Second.txt").exists()
    s.get("feedfacecafe").title = "Mine"
    s.save(s.get("feedfacecafe"))
    ship("Third")
    assert start().get("feedfacecafe").title == "Mine"  # work of the user is never replaced
    shutil.rmtree(mine)
    ship("Fourth")
    assert start().get("feedfacecafe") is None


def test_the_shipped_example_is_complete():
    folder = config.PACKAGE / "example"
    if not folder.exists():
        pytest.skip("the example film is not in this copy")
    p = store.Project(**json.loads((folder / "project.json").read_text(encoding="utf-8")))
    assert p.demo and p.status == "ready" and (folder / p.film).exists()
    for x in (*p.characters, *p.places, p.score, *p.scenes):
        for t in x.takes:
            assert not t.file or (folder / t.file).exists(), t.file
    assert all(theatre.place_of(p, s) for s in p.scenes)
    assert sum(f.stat().st_size for f in folder.rglob("*") if f.is_file()) < 34e6
