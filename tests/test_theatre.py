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

from studio import catalog, claude, config, render3d, server, theatre
from studio.engines import EngineError
from studio.media import ffmpeg
from studio.render3d import SceneError
from tests.test_studio import OFFLINE, cast_film, client, finish, home, pretend_depth, small_frames  # noqa: F401

pytestmark = pytest.mark.skipif(not render3d.ready(), reason="needs: python -m playwright install chromium")

HERO = """function build(k) { const B = (bone, at, size) => ({ shape: 'ball', bone, at, size, color: 'COLOR' })
  return k.character({ kind: 'biped', joints: { hips: [0,.5,0], chest: [0,.7,0], neck: [0,.9,0], head: [0,1,0],
    armL: [.2,.85,0], foreL: [.35,.7,0], handL: [.45,.55,0], legL: [.1,.45,0], shinL: [.1,.25,0], footL: [.1,.06,0] },
    pieces: [{ mat: 'plain', detail: .3, parts: [B('chest', [0,.7,0], [.2,.3,.15]), B('head', [0,1.15,0], [.25,.25,.25]),
      ...k.mirror({ shape: 'limb', bone: 'armL', from: [.2,.85,0], to: [.45,.55,0], r0: .06, r1: .05, color: 'COLOR' },
                  { shape: 'limb', bone: 'legL', from: [.1,.45,0], to: [.1,.05,0], r0: .07, r1: .06, color: 'COLOR' })] }],
    face: { eyes: { at: [.09,1.18,.21], size: [.05,.06,.04], iris: '#234', lid: 'COLOR' }, mouth: { at: [0,1.05,.23], dir: [0,0,1], width: .1 } } }) }"""
SET = "function build(k) { k.sky({ time: 'day' }); k.terrain({ size: 40, height: () => 0, color: '#6a5', kind: 'earth' }); k.add(k.box([1, 1, 1], k.mat('#a33', 'wood'), { at: [3, .5, -3] })) }"
ACT = """function direct(k, s) { let x = -.7
  for (const n in s.actors) { s.actors[n].place(x, 0, 0).feel(0, 'happy').do(.3, 'wave'); x += 1.4 }
  s.shot(0, { on: Object.keys(s.actors).length ? Object.keys(s.actors) : [[3, .5, -3]], size: 'full' }) }"""
NOBODY = lambda: False  # noqa: E731


def stills(size=(160, 90), check=False, **spec):
    import tempfile
    folder = tempfile.mkdtemp()
    try:
        out = render3d.render({"kind": "stills", "size": list(size), "spec": {"style": "animated", **spec}, "folder": folder, "check": check})
        return [cv2.imread(f) for f in out["files"]], out["notes"]
    finally:
        shutil.rmtree(folder)


@pytest.fixture
def crew(monkeypatch):
    """Plays Claude. `crew.replies` may hold special answers, used first, by kind of question."""
    class Crew:
        asked: list = []
        replies: dict = {}
        messages: list = []
    c = Crew()
    c.asked, c.replies, c.messages = [], {}, []

    def ask(system, content, schema, check, spend, held, what="the script", effort="medium"):
        c.asked.append(what)
        c.messages.append("\n".join(b.get("text", "") for b in content))
        spend.reserve(held)
        spend.adjust(.01 - held)
        kind = "review" if schema is theatre.REVIEW_SCHEMA else "model" if "model" in what else "set" if "set" in what else "scene"
        if c.replies.get(kind):
            return check(c.replies[kind].pop(0))
        if kind == "review":
            return check({"better": "A", "problems": [], "code": ""})
        return check({"plan": "", "code": {"model": HERO.replace("COLOR", "#c33" if "Ada" in what else "#36c"), "set": SET, "scene": ACT}[kind]})
    monkeypatch.setattr(claude, "ask", ask)
    monkeypatch.setattr(theatre, "prepare", lambda say=None: None)
    config.save_key("anthropic", "k")
    return c


THREE_D = {**OFFLINE, "image": "claude-3d", "video": "claude-motion"}


def test_a_film_in_3d_builds_each_character_and_place_once(client, crew):  # noqa: F811
    p = cast_film(engines=THREE_D)
    server.store.add(p)
    base = f"/api/projects/{p.id}"
    client.post(f"{base}/build", json={"approve": 9})
    q = finish(client, p.id, 240)
    assert (q["status"], q["error"], q["warnings"]) == ("ready", "", [])
    assert sorted(x for x in crew.asked if "check" not in x) == sorted(
        ["Ada's model", "Bo's model", "the set for Pier", "the set for this scene", "this scene", "this scene", "this scene"])
    assert q["spent"] == pytest.approx(.01 * len(crew.asked)) == pytest.approx(
        sum(t["cost"] for x in (*q["scenes"], *q["characters"]) for t in x["takes"]))
    plans = [json.loads((p.dir / next(t for t in s["takes"] if t["kind"] == "clip")["file"]).with_suffix(".json").read_text()) for s in q["scenes"]]
    assert plans[0]["cast"]["Ada"] == plans[1]["cast"]["Ada"] and plans[0]["place"] == plans[1]["place"] != plans[2]["place"]
    # Another camera, other weather and other words only render again, which is free.
    crew.asked.clear()
    client.patch(f"{base}/scenes/a", json={"narration": "Some more words than before.", "camera": "orbit", "atmosphere": "snow"})
    assert client.get(base).json()["quote"]["likely"] == 0
    client.post(f"{base}/build", json={})
    assert finish(client, p.id, 120)["status"] == "ready" and crew.asked == []


def test_a_broken_program_is_repaired_and_the_best_version_is_kept():
    asked, shown = [], []

    class Money:
        def reserve(self, x): pass
        def adjust(self, x): pass

    def run(first, reviews, broken=()):
        asked.clear(), shown.clear()
        answers = iter(first), iter(reviews)

        def ask(system, content, schema, check, spend, held, what, effort):
            asked.append(content[-1]["text"])
            return check(next(answers[schema is theatre.REVIEW_SCHEMA]))

        def show(code):
            shown.append(code)
            if code in broken:
                raise SceneError("x is not defined (line 3)")
            return b"picture", []
        old, claude.ask = claude.ask, ask
        try:
            return theatre.craft("scene", [{"type": "text", "text": "t"}], show, 2, Money(), 1, "it", NOBODY)
        finally:
            claude.ask = old
    P = lambda n: {"plan": "", "code": f"function {n}(){{}}"}  # noqa: E731
    R = lambda better, n="": {"better": better, "problems": [], "code": n and f"function {n}(){{}}"}  # noqa: E731
    one, two, three = (f"function {n}(){{}}" for n in ("one", "two", "three"))
    assert run([P("one"), P("two")], [R("A")], broken=[one]) == two and "x is not defined (line 3)" in asked[1]
    assert run([P("one")], [R("A", "two"), R("B", "three"), R("B")]) == three
    assert run([P("one")], [R("A", "two"), R("A")]) == one           # the change made it worse
    assert run([P("one"), P("two")], [R("A", "two")], broken=[two]) == one  # the change broke it
    with pytest.raises(EngineError, match="line 3"):
        run([P("one")] * 3, [], broken=[one])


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
        assert not re.search(r"\{(fox|person|place|scene|moods|acts|bones)\}", theatre.brief(kind)) and "function" in theatre.brief(kind)
