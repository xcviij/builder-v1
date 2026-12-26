"""Tests of the 3D film crew: the closed-off browser, the building kit, and the loop that improves Claude's work.
Claude is played by a stub that sends small programs."""
from __future__ import annotations

import json
import re
import shutil
import socket
import subprocess
import time

import cv2
import numpy as np
import pytest

from studio import blender, catalog, claude, config, render3d, sampler, server, theatre, tools
from studio.engines import EngineError
from studio.media import ffmpeg, run
from studio.pipeline import draw_minutes
from studio.render3d import SceneError
from tests.test_studio import OFFLINE, cast_film, client, finish, home, make_project, pretend_depth, small_frames  # noqa: F401

pytestmark = pytest.mark.skipif(not render3d.ready(), reason="needs: python -m playwright install chromium")

HERO = """function build(k) { const B = (bone, at, size) => ({ shape: 'ball', bone, at, size, color: 'COLOR' })
  return k.character({ kind: 'biped', joints: { hips: [0,.5,0], chest: [0,.7,0], neck: [0,.9,0], head: [0,1,0],
    armL: [.2,.85,0], foreL: [.35,.7,0], handL: [.45,.55,0], legL: [.1,.45,0], shinL: [.1,.25,0], footL: [.1,.06,0] },
    pieces: [{ mat: 'plain', detail: .3, parts: [B('chest', [0,.7,0], [.2,.3,.15]), B('head', [0,1.15,0], [.25,.25,.25]),
      ...k.mirror({ shape: 'limb', bone: 'armL', from: [.2,.85,0], to: [.45,.55,0], r0: .06, r1: .05, color: 'COLOR' },
                  { shape: 'limb', bone: 'legL', from: [.1,.45,0], to: [.1,.05,0], r0: .07, r1: .06, color: 'COLOR' })] },
      { mat: 'wool', detail: .3, noFace: true, parts: [{ shape: 'ring', bone: 'neck', at: [0,.95,0], size: [.14,.04], color: '#eec' }] }, { mat: 'gold', detail: .3, noFace: true, parts: [B('chest', [0,.8,.14], [.03,.03,.03])] }],
    face: { eyes: { at: [.09,1.18,.21], size: [.05,.06,.04], iris: '#234', lid: 'COLOR' }, mouth: { at: [0,1.05,.23], dir: [0,0,1], width: .1 } } }) }"""
SET = "function build(k) { k.sky({ time: 'day' }); k.terrain({ size: 40, height: () => 0, color: '#6a5', kind: 'earth' }); const b = k.box([1, 1, 1], k.mat('#a33', 'wood'), { at: [3, .5, -3] }); k.add(b); k.animate(t => { b.rotation.y = t }) }"
ACT = """function direct(k, s) { let x = -.7
  for (const n in s.actors) { s.actors[n].place(x, 0, 0).feel(0, 'happy').do(.3, 'wave'); x += 1.4 }
  s.shot(0, { on: Object.keys(s.actors).length ? Object.keys(s.actors) : [[3, 1.6, -3]], size: 'full' }) }"""
NOBODY = lambda: False  # noqa: E731


def stills(size=(160, 90), check=False, **spec):
    import tempfile
    folder = tempfile.mkdtemp()
    try:
        out = render3d.render({"kind": "stills", "size": list(size), "spec": {"style": "animated", **spec}, "folder": folder, "check": check})
        return [cv2.imread(f) for f in out["files"]], out["notes"]
    finally:
        shutil.rmtree(folder)


TUNE = {"plan": "", "title": "Pier", "sections": [
    {"scene": 1, "name": "all", "tempo": 90, "beats": 4, "chords": "C Am F G C Am F C", "parts": [
        {"instrument": "flute", "level": .8, "pan": .1, "notes": "mp E4:1 G4:1 C5:2 | A4:2 E4:2 | F4:1 A4:1 C5:2 | D5:2 B4:2 | * | A4:4 | F4:4 | E4:4"},
        {"instrument": "cello", "level": .6, "pan": -.2, "notes": "C3:4 | A2:4 | F2:4 | G2:4 | C3:4 | A2:4 | F2:4 | C3:4"}]}]}


TOYS = {"plan": "", "name": "Wooden toys", "note": "Carved and painted.", "base": "vinyl", "eyes": "button", "shading": "soft", "body": [{"setting": "head", "value": 1.1}],
        "materials": [{"what": "bodies", "made_of": "wood"}], "finish": []}


@pytest.fixture
def crew(monkeypatch):
    """Plays Claude. `crew.replies` may hold special answers, used first, by role."""
    class Crew:
        asked: list = []
        replies: dict = {}
        messages: list = []
    c = Crew()
    c.asked, c.replies, c.messages, drawn = [], {}, [], []

    def ask(system, content, schema, check, spend, held, what="the script", effort="medium"):
        what, _, role = what.rstrip(")").partition(" (")
        c.asked.append((role, what))
        c.messages.append("\n".join(b.get("text", "") for b in content))
        spend.reserve(held)
        spend.adjust(.01 - held)
        if c.replies.get(role):
            return check(c.replies[role].pop(0))
        if "inspector" in role:
            return check({"faults": [], "good": ["it works"]})
        if role == "judge":
            return check({"reason": "", "better": "same"})
        if role == "composer":
            return check(json.loads(json.dumps(TUNE)))
        if role == "art director":
            return check(json.loads(json.dumps(TOYS)))
        return check({"plan": "", "code": {"character designer": HERO.replace("COLOR", "#c33" if "Ada" in what else "#36c"), "set builder": SET, "director and animator": ACT}[role]})
    monkeypatch.setattr(claude, "ask", ask)
    monkeypatch.setattr(theatre, "prepare", lambda say=None: None)
    monkeypatch.setattr(sampler, "font", lambda *a, **k: None)  # the built-in tones: no download in tests
    # Drawing whole clips has its own test below. Here a plain one of the right length will do.
    monkeypatch.setattr(render3d, "clip", lambda spec, dest, size, cancelled=None: (drawn.append(spec), run(
        ["-f", "lavfi", "-i", f"color=c=red:s={size[0]}x{size[1]}:r=30:d={spec['duration']}", "-pix_fmt", "yuv420p", str(dest)])))
    c.drawn = drawn
    for name, size in (("BODY", 48), ("FACE", 100), ("SET", 160)):
        monkeypatch.setattr(theatre, name, size)
    config.save_key("anthropic", "k")
    return c


THREE_D = {**OFFLINE, "image": "claude-3d", "video": "claude-motion"}


def makers(crew):
    return sorted(what for role, what in crew.asked if role in ("character designer", "set builder", "director and animator", "composer"))


def test_a_film_in_3d_builds_each_part_once_and_changes_are_free(client, crew):  # noqa: F811
    p = cast_film(engines=THREE_D, care="quick")
    server.store.add(p)
    base = f"/api/projects/{p.id}"
    client.post(f"{base}/build", json={"approve": 19})
    q = finish(client, p.id, 500)
    assert (q["status"], q["error"], q["warnings"]) == ("ready", "", [])
    assert makers(crew) == ["Ada's model", "Bo's model", "scene 1", "scene 2", "scene 3", "the set for Pier", "the set for Scene 3"]
    holders = (*q["scenes"], *q["characters"], *q["places"], q["score"])
    assert q["spent"] == pytest.approx(.01 * len(crew.asked)) == pytest.approx(sum(t["cost"] for x in holders for t in x["takes"]))
    assert "music" in q["stems"] and client.get(f"/media/{p.id}/stem-music.m4a").status_code == 200
    # Another camera, other weather and other words only render again, which is free.
    crew.asked.clear()
    before = {s["id"]: s["chosen"]["clip"] for s in q["scenes"]}
    client.patch(f"{base}/scenes/a", json={"narration": "Some more words than before.", "camera": "orbit", "atmosphere": "snow"})
    assert client.get(base).json()["quote"]["likely"] == 0
    client.post(f"{base}/build", json={})
    q = finish(client, p.id, 300)
    after = {s["id"]: s["chosen"]["clip"] for s in q["scenes"]}
    assert q["status"] == "ready" and crew.asked == [] and [k for k in before if before[k] != after[k]] == ["a"]


def test_a_design_type_in_your_own_words(client, crew):  # noqa: F811
    p = cast_film(engines=THREE_D, care="quick", design="own")
    p.look.wish = "carved wooden toys"
    server.store.add(p)
    base = f"/api/projects/{p.id}"
    client.post(f"{base}/build", json={"approve": 19})
    q = finish(client, p.id, 500)
    assert (q["status"], q["error"], q["warnings"], q["design_name"]) == ("ready", "", [], "Wooden toys")
    assert crew.asked[0] == ("art director", "the design type") and "carved wooden toys" in crew.messages[0]
    assert all(s["design"]["name"] == "Wooden toys" for s in crew.drawn)
    asked, look = len(crew.asked), f"{base}/parts/look/look"
    d = client.get(look).json()
    assert {"base", "materials.bodies", "body.head", "finish.blur"} <= {c["id"] for c in d["controls"]} and '"wood"' in d["code"]
    client.patch(look, json={"tweaks": {"materials.bodies": "knit", "body.head": 99, "finish.nonsense": 1}})
    q = finish(client, p.id, 120)
    assert client.get(look).json()["tweaks"] == {"materials.bodies": "knit", "body.head": 1.6} and all(s["stale"] for s in q["scenes"])  # every clip can be drawn again, free
    client.post(f"{look}/code", json={"code": d["code"].replace("wood", "lava")})
    assert "lava" in finish(client, p.id, 120)["error"] and len(client.get(look).json()["versions"]) == 1
    assert len(crew.asked) == asked  # no word to Claude for any of this
    assert client.get(f"{look}/stage").json()["spec"]["design"]["tweaks"]["materials.bodies"] == "knit"


@pytest.mark.parametrize("style", sorted(catalog.STYLES))
def test_every_style_draws_a_picture(style):
    (img,), notes = stills(style=style, world=SET, cast={"Ada": {"code": HERO.replace("COLOR", "#c33")}}, scene=ACT, duration=2, lines=[],
                           talk={}, move="push_in", air="none", seed=1, times=[1], check=True)
    assert img.std() > 12 and 25 < img.mean() < 235


def test_the_kit_measures_faults_and_reports_errors_by_line():
    cast = {"Ada": {"code": HERO.replace("COLOR", "#c33")}, "Bo": {"code": HERO.replace("COLOR", "#36c")}}
    bad = "function direct(k, s) { s.actors.Ada.place(0,0,0); s.actors.Bo.place(.1,0,0); s.shot(0, {from:[0,1,4], to:[0,1,4], at:[0,1,9]}) }"
    line = [{"who": "Ada", "start": .5, "end": 1.5, "text": "Hi"}]
    _, notes = stills(world=SET, cast=cast, scene=bad, duration=2, lines=line, talk={}, seed=1, times=[1], check=True)
    said = " ".join(notes)
    assert "Ada's face is never seen" in said and said.count("inside each other") == 1
    with pytest.raises(SceneError, match="nope"):
        stills(mode="place", world="function build(k) {\n\n nope() }")


def test_effects_show_and_wrong_names_are_explained():
    scene = "function direct(k, s) { s.actors.Ada.place(0, 0, 90); FX s.shot(0, { from: [.5, 1, 4], to: [.5, 1, 4], at: [.5, .9, 0] }) }"
    spec = dict(world=SET, cast={"Ada": {"code": HERO.replace("COLOR", "#c33")}}, duration=2, lines=[], talk={}, air="none", seed=1, times=[.8])
    plain = stills(**spec, scene=scene.replace("FX", ""))[0][0].astype(int)
    fire = stills(**spec, scene=scene.replace("FX", "s.effect(.1, 'fire', { from: 'Ada', to: [1.4, 1, 0], for: 1.5 });"))[0][0].astype(int)
    changed = np.argwhere(np.abs(fire - plain).max(2) > 60)
    assert len(changed) > 40 and (fire - plain)[..., 2].max() > 60  # something bright and red appeared
    with pytest.raises(SceneError, match="there is no \"lava\".*fire"):
        stills(**spec, scene=scene.replace("FX", "s.effect(.1, 'lava', { from: 'Ada' });"))


def test_the_same_moment_always_looks_the_same():
    spec = dict(world=SET, cast={"Ada": {"code": HERO.replace("COLOR", "#c33")}}, scene=ACT, duration=2, lines=[], talk={}, air="snow", seed=1)
    a, b = stills(**spec, times=[1.2])[0][0], stills(**spec, times=[.2, 1.2])[0][1]
    assert np.abs(a.astype(int) - b).mean() < .5  # so clips drawn in parts join without a jump


def test_programs_cannot_reach_the_network_or_read_keys(monkeypatch):
    monkeypatch.setenv("FAL_KEY", "secret-value")
    with socket.socket() as tcp, socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as udp:
        tcp.bind(("127.0.0.1", 0)), udp.bind(("127.0.0.1", 0))
        tcp.listen()
        tcp.settimeout(.2), udp.settimeout(.2)
        a, b = tcp.getsockname()[1], udp.getsockname()[1]
        code = """function build(k) { const u = 'http://127.0.0.1:%d/', go = f => { try { f() } catch (e) {} }
          go(() => fetch(u).catch(() => {})); go(() => { new Image().src = u }); go(() => new WebSocket('ws://127.0.0.1:%d'))
          go(() => navigator.sendBeacon(u, 'x')); go(() => new Worker(URL.createObjectURL(new Blob(['fetch("' + u + '")']))))
          go(() => { const f = document.createElement('iframe'); document.body.append(f)
            for (const R of [window.RTCPeerConnection, f.contentWindow.RTCPeerConnection]) if (R) { const c = new R({ iceServers: [{ urls: 'stun:127.0.0.1:%d' }] })
              c.createDataChannel('a'); c.createOffer().then(o => c.setLocalDescription(o)) } })
          k.sky({ time: 'day' }); k.add(k.box([1, 1, 1], k.mat('#a33'), {})) }""" % (a, a, b)
        assert len(stills(mode="place", world=code)[0]) == 4
        for s, read in ((tcp, tcp.accept), (udp, lambda: udp.recvfrom(99))):
            with pytest.raises(TimeoutError):
                read()
    seen = {}
    real = subprocess.Popen
    monkeypatch.setattr(render3d.subprocess, "Popen", lambda *a, **k: (seen.update(k.get("env") or {}), real(*a, **k))[1])
    stills(mode="place", world=SET)
    assert seen and "secret-value" not in seen.values()


def test_an_endless_loop_is_stopped():
    began = time.time()
    with pytest.raises(SceneError, match="endless"):
        render3d.render({"kind": "stills", "size": [160, 90], "folder": ".", "spec": {"mode": "place", "style": "animated",
                                                                                     "world": "function build(k) { for (;;); }"}}, patience=8)
    assert time.time() - began < 25


def test_clips_have_the_asked_length_and_size(tmp_path):
    spec = dict(style="animated", world=SET, cast={}, scene=ACT, duration=3.1, lines=[], talk={}, air="none", seed=1)
    render3d.clip(spec, tmp_path / "x.mp4", (320, 180))
    out = subprocess.run([ffmpeg(), "-i", str(tmp_path / "x.mp4"), "-f", "null", "-"], capture_output=True, text=True).stderr
    assert "320x180" in out and re.findall(r"frame=\s*(\d+)", out)[-1] == "93" and [f.name for f in tmp_path.iterdir()] == ["x.mp4"]


def test_the_briefs_hold_the_examples_and_no_unfilled_gaps():
    for kind in ("character", "place", "scene"):
        for design in catalog.DESIGNS:
            text = theatre.brief(kind, design)
            assert not re.search(r"\{(\w+_settings|fox|person|place|scene|moods|acts|bones|design|hair|sounds)\}", text) and "function" in text


def test_the_time_estimate_follows_what_this_computer_did():
    p = make_project(engines={**OFFLINE, "image": "claude-3d", "video": "claude-motion"}, renderer="quick")
    assert draw_minutes(p, 60) == catalog.IMAGES["claude-3d"]["render"]
    million = p.size[0] * p.size[1] / 1e6
    tools.learn("quick", 30 / million)  # thirty seconds of work for each second of film
    assert draw_minutes(p, 60) == pytest.approx(30, abs=.1)
    tools.learn("quick", 10 / million)
    assert 10 < draw_minutes(p, 60) < 30  # one fast clip does not turn it around
    p.renderer = "film"
    assert draw_minutes(p, 60) == blender.minutes(60, p.size, p.quality)


@pytest.mark.full_size
def test_the_example_can_be_changed_and_cut_again_without_any_key(client):
    if not (config.PACKAGE / "example" / "project.json").exists():
        pytest.skip("the example film is not in this copy")
    server.store.example()
    server.store.load()
    p = next(p for p in server.store.projects.values() if p.demo)
    base, film = f"/api/projects/{p.id}", p.film
    assert client.patch(base, json={"levels": {"music": .5}}).json()["quote"]["likely"] == 0
    assert client.post(f"{base}/build", json={}).status_code == 200
    d = finish(client, p.id, 240)
    assert (d["status"], d["error"], d["spent"], d["outdated"]) == ("ready", "", 0, False) and d["film"] != film
    p.scenes[0].chosen.pop("image")  # now Claude has to direct a scene again, so the key is asked for
    p.scenes[0].takes = [t for t in p.scenes[0].takes if t.kind != "image"]
    assert "Anthropic key" in client.post(f"{base}/build", json={"approve": 5}).json()["detail"]
