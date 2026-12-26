"""Story Studio tests. Nothing here reaches the internet or spends money:
fal.ai is played by a small local server, and other providers are stubbed."""
from __future__ import annotations

import base64
import io
import json
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from studio import catalog, claude, config, drawing, engines, film, media, motion, puppet, server, sound, writing
from studio.pipeline import Spend, Studio, quote
from studio.store import Chapter, Character, Place, Project, Scene, Store, Take, new_id

dumps = json.dumps
OFFLINE = {"writer": "basic", "image": "backdrop", "video": "motion", "voice": "silent"}
PAID = {"writer": "basic", "image": "nano-banana", "video": "mischief-2", "voice": "elevenlabs"}
STORY = "The storm hit the harbor at midnight. Ada lit the old lantern. A small boat turned toward home."


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATA", tmp_path)
    monkeypatch.setenv("ANTHROPIC_CONFIG_DIR", str(tmp_path / "none"))
    for k in ("FAL_KEY", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"):
        monkeypatch.delenv(k, raising=False)


@pytest.fixture(autouse=True)
def small_frames(request, monkeypatch):
    """Real films, but tiny ones, unless a test is marked full_size."""
    if "full_size" not in request.keywords:
        monkeypatch.setattr(Project, "size", property(lambda p: (320, 180) if p.aspect == "landscape" else (180, 320)))
        monkeypatch.setattr(media, "FPS", 10)
        monkeypatch.setattr(motion, "FPS", 10)


@pytest.fixture(autouse=True)
def pretend_depth(monkeypatch):
    """The depth model is a download, so tests use a simple slope: near at the bottom."""
    def slope(img):
        h, w = img.shape[:2]
        return np.repeat(np.linspace(0, 1, h, dtype=np.float32)[:, None], w, 1)
    monkeypatch.setattr(motion, "depth_of", slope)


@pytest.fixture
def client(monkeypatch):
    store = Store()
    monkeypatch.setattr(server, "store", store)
    monkeypatch.setattr(server, "studio", Studio(store))
    with TestClient(server.app, base_url="http://127.0.0.1:8321") as c:
        yield c


@pytest.fixture(scope="session")
def samples(tmp_path_factory):
    d = tmp_path_factory.mktemp("samples")
    Image.new("RGB", (1280, 720), (90, 120, 150)).save(d / "a.jpg")
    media.run(["-f", "lavfi", "-i", "testsrc=s=640x360:r=24:d=5", "-pix_fmt", "yuv420p", str(d / "a.mp4")])
    media.run(["-f", "lavfi", "-i", "sine=d=2", str(d / "a.mp3")])
    return {k: (d / f"a.{k}").read_bytes() for k in ("jpg", "mp4", "mp3")}


@pytest.fixture
def fal(monkeypatch, samples):
    """A stand-in for fal's queue. `fal.calls` records (endpoint, payload)."""
    class State:
        calls: list = []
        reject: dict = {}  # endpoint part -> HTTP status

    state = State()
    state.calls, state.reject = [], {}

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a): pass

        def send(self, code, body, kind="application/json"):
            data = body if isinstance(body, bytes) else json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            endpoint = self.path.strip("/")
            assert self.headers["Authorization"] == "Key test-key"
            for part, code in state.reject.items():
                if part in endpoint:
                    return self.send(code, {"detail": [{"msg": "nope"}]})
            state.calls.append((endpoint, payload))
            kind = "mp4" if "video" in endpoint else "mp3" if "tts" in endpoint else "jpg"
            self.send(200, {"request_id": "1", "status_url": f"{base}/s/{kind}", "response_url": f"{base}/r/{kind}",
                            "cancel_url": f"{base}/c"})

        def do_GET(self):
            _, what, kind = self.path.split("/")
            if what == "s":
                return self.send(200, {"status": "COMPLETED"})
            if what == "f":
                return self.send(200, samples[kind], "application/octet-stream")
            url = {"url": f"{base}/f/{kind}"}
            self.send(200, {"mp4": {"video": url}, "mp3": {"audio": url}, "jpg": {"images": [url]}}[kind])

    srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
    base = f"http://127.0.0.1:{srv.server_port}"
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    monkeypatch.setattr(engines, "FAL_QUEUE", base)
    monkeypatch.setattr(engines, "FAL_POLL", 0.01)
    config.save_key("fal", "test-key")
    yield state
    srv.shutdown()


def finish(client, pid, limit=60):
    end = time.time() + limit
    while time.time() < end:
        p = client.get(f"/api/projects/{pid}").json()
        if p["status"] not in ("queued", "running"):
            return p
        time.sleep(0.05)
    raise AssertionError("timed out: " + p["step"])


def create(client, **over):
    r = client.post("/api/projects", json={"idea": STORY, "verbatim": True, "engines": OFFLINE, **over})
    assert r.status_code == 201, r.text
    return r.json()


def make_project(**over) -> Project:
    return Project(**{"id": new_id(), "idea": STORY, "engines": OFFLINE, "narrator": "none", **over})


# ------------------------------------------------------------ whole films

@pytest.mark.full_size
def test_offline_film_end_to_end(client):
    p = finish(client, create(client)["id"])
    assert (p["status"], p["error"], p["spent"]) == ("ready", "", 0)
    path = config.DATA / "projects" / p["id"] / p["film"]
    assert media.duration(path) == pytest.approx(p["film_seconds"], abs=0.15)
    assert np.abs(media.read_audio(path)).max() > 0.05  # there is music
    part = client.get(f"/media/{p['id']}/{p['film']}", headers={"Range": "bytes=0-99"})
    assert part.status_code == 206 and len(part.content) == 100


def test_paid_film_sends_the_right_requests_and_adds_up(client, fal):
    p = finish(client, create(client, engines=PAID, approve=5, aspect="portrait")["id"])
    assert (p["status"], p["error"]) == ("ready", "")
    videos = [b for e, b in fal.calls if e == "tbc/mischief/mischief-2/image-to-video"]
    assert len(videos) == len(p["scenes"])
    for b in videos:
        assert b["duration"] in (5, 10, 15) and b["audio"] is False and b["aspect_ratio"] == "9:16"
        assert base64.b64decode(b["image_url"].split(",")[1])[:2] == b"\xff\xd8"
    costs = sum(t["cost"] for s in p["scenes"] for t in s["takes"])
    assert p["spent"] == pytest.approx(costs, abs=1e-4) and p["spent"] > 0


def test_never_spends_past_the_limit(client, fal):
    p = finish(client, create(client, engines=PAID, approve=0.11)["id"])
    assert p["status"] == "error" and "limit" in p["error"]
    assert p["spent"] <= 0.11
    made = {t["id"] for s in p["scenes"] for t in s["takes"]}
    before = len(fal.calls)
    client.post(f"/api/projects/{p['id']}/build", json={"approve": 5})
    q = finish(client, p["id"])
    assert q["status"] == "ready"
    assert made <= {t["id"] for s in q["scenes"] for t in s["takes"]}  # nothing was bought twice
    assert len(fal.calls) == 3 * len(q["scenes"]) and before < len(fal.calls)


def test_failed_paid_clip_falls_back_and_is_not_charged(client, fal):
    fal.reject["mischief"] = 422
    p = finish(client, create(client, engines=PAID, approve=5)["id"])
    assert p["status"] == "ready" and "camera moves" in p["warnings"][0]
    assert p["spent"] == pytest.approx(sum(t["cost"] for s in p["scenes"] for t in s["takes"]), abs=1e-4)
    assert all(t["engine"] == "motion" for s in p["scenes"] for t in s["takes"] if t["kind"] == "clip")


def test_bad_key_stops_with_a_clear_message(client, fal):
    fal.reject["tts"] = 401
    p = finish(client, create(client, engines=PAID, approve=5)["id"])
    assert p["status"] == "error" and "API key" in p["error"] and p["spent"] == 0


# ------------------------------------------------------------ characters

ADA = {"name": "Ada", "noun": "girl", "look": "a girl with a red coat"}
BO = {"name": "Bo", "noun": "dog", "look": "a spotted dog with one black ear"}


def cast_film(**over):
    """A film whose script is written but nothing is drawn."""
    return make_project(**{"limit": 5, "engines": {**OFFLINE, "image": "muse-2"}, "planned": True, "written": True,
                           "characters": [ADA, BO], "places": [Place(name="Pier", look="a wooden pier at dusk")],
                           "chapters": [Chapter(scenes=3)], "scenes": [
        Scene(id="a", narration="One.", visual="Ada waves", place="Pier"),
        Scene(id="b", narration="Two.", visual="Ada hugs Bo", place="Pier"),
        Scene(id="c", narration="Three.", visual="An empty sea")], **over})


def test_a_file_is_never_seen_half_written(tmp_path):
    path, words, stop, bad = tmp_path / "a.json", json.dumps(["x" * 1000] * 2000), threading.Event(), []
    config.put(path, words)

    def reader():
        while not stop.is_set():
            if path.read_text(encoding="utf-8") != words:
                bad.append(1)

    t = threading.Thread(target=reader)
    t.start()
    for _ in range(60):
        config.put(path, words)
    stop.set()
    t.join()
    assert not bad and [x.name for x in tmp_path.iterdir()] == ["a.json"]


def test_a_look_is_always_sent_even_if_the_writer_forgot_to_list_the_character():
    p = cast_film()
    assert all(not s.characters for s in p.scenes)
    prompt = engines.picture_prompt(p, p.scenes[1])
    assert "red coat" in prompt and "spotted dog" in prompt and "wooden pier" in prompt
    assert "a girl with a red coat hugs a spotted dog with one black ear" in prompt and "Ada" not in prompt
    p.scenes[1].visual = "Ada's hand rests on Bo. Ada smiles"
    assert "the girl's hand rests on a spotted dog with one black ear. a girl with a red coat smiles" in engines.picture_prompt(p, p.scenes[1])
    assert "the girl's hand rests on the dog" in engines.picture_prompt(p, p.scenes[1], ["Image 1 is the girl"])
    assert "The girl is a girl with a red coat. the girl waves" in engines.picture_prompt(p, p.scenes[0])
    assert "red coat" not in engines.picture_prompt(p, p.scenes[2])


def test_word_only_engines_never_get_a_wide_shot_of_a_character():
    p = cast_film()
    for s in p.scenes:
        s.shot = "wide shot"
    prompts = [engines.picture_prompt(p, s) for s in p.scenes]
    assert ["wide shot" in x.lower() for x in prompts] == [False, False, True]
    assert "Wide shot" in engines.picture_prompt(p, p.scenes[0], ["Image 1 is the girl"])


def test_characters_who_share_a_noun_keep_their_names():
    p = cast_film(characters=[ADA, {**BO, "noun": "girl"}])
    assert "Ada hugs Bo" in engines.picture_prompt(p, p.scenes[1], ["Image 1 is Ada"])


@pytest.mark.parametrize("engine", [k for k, e in catalog.IMAGES.items() if e.get("refs")])
def test_every_scene_is_drawn_from_the_portraits(client, fal, engine):
    p = cast_film(engines={**OFFLINE, "image": engine})
    server.store.add(p)
    client.post(f"/api/projects/{p.id}/build", json={"approve": 5})
    assert finish(client, p.id)["status"] == "ready"
    e, calls = catalog.IMAGES[engine], fal.calls
    assert len(calls) == 5  # two portraits, three scenes
    assert calls[0][0] == e["endpoint"] and "red coat" in calls[0][1]["prompt"]
    both = next(b for u, b in calls if "hugs" in b["prompt"])
    assert len(both["image_urls"]) == 3  # Ada, Bo, and the pier as drawn before
    assert "Image 1 is the girl" in both["prompt"] and "Image 2 is the dog" in both["prompt"] and "Image 3 is the same place" in both["prompt"]
    empty = next((u, b) for u, b in calls if "empty sea" in b["prompt"])
    assert empty[0] == e["endpoint"] and "image_urls" not in empty[1]
    assert p.spent == pytest.approx(5 * e["flat"])


def test_review_stops_with_portraits_drawn_and_scenes_not(client, fal):
    p = cast_film(review=True)
    server.store.add(p)
    base = f"/api/projects/{p.id}"
    client.post(f"{base}/build", json={"approve": 1})
    q = finish(client, p.id)
    assert q["status"] == "review" and len(fal.calls) == 2 and not q["scenes"][0]["takes"]
    client.post(f"{base}/build", json={"approve": 1})
    assert finish(client, p.id)["status"] == "ready" and len(fal.calls) == 5


def test_a_note_corrects_the_current_picture(client, fal):
    p = cast_film()
    server.store.add(p)
    client.post(f"/api/projects/{p.id}/build", json={"approve": 5})
    finish(client, p.id)
    client.post(f"/api/projects/{p.id}/scenes/a/retake", json={"kind": "image", "engine": "muse-2", "note": "Ada smiles", "approve": .01})
    finish(client, p.id)
    endpoint, body = fal.calls[-1]
    assert endpoint.endswith("/edit") and "the girl smiles" in body["prompt"] and len(body["image_urls"]) == 2


def test_editing_the_cast(client, fal):
    p = cast_film()
    p.scenes[0].narration = "ada: Hello, Bo!"
    server.store.add(p)
    client.post(f"/api/projects/{p.id}/build", json={"approve": 5})
    q = finish(client, p.id)
    base, ada = f"/api/projects/{p.id}", q["characters"][0]
    assert ada["scenes"] == [1, 2]
    assert client.patch(f"{base}/cast/{ada['id']}", json={**ADA, "name": "Bo"}).status_code == 409
    q = client.patch(f"{base}/cast/{ada['id']}", json={**ADA, "name": "Ida", "look": "a girl with a green hat", "redraw": True}).json()
    assert [s["visual"] for s in q["scenes"]] == ["Ida waves", "Ida hugs Bo", "An empty sea"]
    assert "portrait" not in q["characters"][0]["chosen"]
    assert ["image" in s["chosen"] for s in q["scenes"]] == [False, False, True]
    q = client.post(f"{base}/cast", json={"name": "Cy", "look": "a tall crow"}).json()
    assert q["characters"][2]["scenes"] == []
    q = client.patch(f"{base}/scenes/c", json={"characters": ["Cy", "Nobody"]}).json()
    assert q["scenes"][2]["characters"] == ["Cy"] and q["characters"][2]["scenes"] == [3]
    q = client.delete(f"{base}/cast/{q['characters'][2]['id']}").json()
    assert len(q["characters"]) == 2 and q["scenes"][2]["characters"] == []


def test_a_new_story_can_keep_the_cast(client, fal):
    p = cast_film()
    server.store.add(p)
    client.post(f"/api/projects/{p.id}/build", json={"approve": 5})
    old = finish(client, p.id)
    q = finish(client, create(client, cast_from=p.id)["id"])
    assert [c["name"] for c in q["characters"]] == ["Ada", "Bo"]
    name = q["characters"][0]["takes"][0]["file"]
    assert client.get(f"/media/{q['id']}/{name}").status_code == 200
    client.delete(f"/api/projects/{old['id']}")
    assert client.get(f"/media/{q['id']}/{name}").status_code == 200


def test_saving_a_scene_only_drops_what_changed(client, fal):
    p = cast_film(engines={**OFFLINE, "image": "muse-2", "video": "mischief-2"})
    p.scenes[1].characters = ["Bo", "Ada"]  # not the order the page sends
    server.store.add(p)
    client.post(f"/api/projects/{p.id}/build", json={"approve": 5})
    b = finish(client, p.id)["scenes"][1]
    url = f"/api/projects/{p.id}/scenes/b"
    q = client.patch(url, json={"characters": ["Ada", "Bo"], "ambience": "sea", "atmosphere": "snow"}).json()
    assert q["scenes"][1]["chosen"] == b["chosen"]  # a paid clip is not thrown away
    q = client.patch(url, json={"characters": ["Ada"]}).json()
    assert "image" not in q["scenes"][1]["chosen"] and q["characters"][1]["scenes"] == []  # though the text names Bo


def test_a_name_that_is_a_word_does_not_sneak_in():
    p = cast_film(characters=[{**ADA, "name": "Will"}])
    p.scenes[2].visual = "A storm that will soon break"
    assert not p.cast(p.scenes[2]) and "will soon" in engines.picture_prompt(p, p.scenes[2])


def test_cast_changes_rerecord_exactly_the_scenes_that_sound_different(client):
    p = cast_film(engines=OFFLINE)
    p.scenes[0].narration, p.scenes[1].narration = "Cy: Hello.", "ADA: Hi."
    server.store.add(p)
    base = f"/api/projects/{p.id}"
    client.post(f"{base}/build", json={})
    q = finish(client, p.id)
    voiced = lambda q: ["voice" in s["chosen"] for s in q["scenes"]]
    q = client.post(f"{base}/cast", json={"name": "Cy", "look": "a crow"}).json()
    assert voiced(q) == [False, True, True] and q["outdated"]
    q = client.patch(f"{base}/cast/{q['characters'][0]['id']}", json={**ADA, "name": "Ida"}).json()
    assert q["scenes"][1]["narration"] == "Ida: Hi."


def test_spoken_lines_use_the_characters_voices():
    p = cast_film(engines={**OFFLINE, "voice": "kokoro"}, narrator="bm_george", characters=[{**ADA, "kind": "woman"}, {**BO, "kind": "man"}])
    text = 'The door opened.\nADA: "Who is there?"\nNote: this is narration.\nBo: Me.'
    who = [(c and c.name, w) for c, w in engines.lines(p, text)]
    assert who == [(None, "The door opened."), ("Ada", "Who is there?"), (None, "Note: this is narration."), ("Bo", "Me.")]
    voices = [engines.cast_voice(p, "kokoro", c) for c in (None, *p.characters)]
    assert len(set(voices)) == 3 and catalog.NARRATORS["kokoro"][voices[1]][3] == "woman"
    p.characters[1].voice = voices[1]
    assert engines.cast_voice(p, "kokoro", p.characters[0]) != voices[1]


def test_a_paid_result_survives_network_hiccups(fal, monkeypatch, tmp_path):
    real, drops = engines.requests.get, {"/r/": 2, "/f/": 2}

    def flaky(url, **k):
        for part in drops:
            if part in url and drops[part]:
                drops[part] -= 1
                raise engines.requests.ConnectionError("reset")
        return real(url, **k)
    monkeypatch.setattr(engines.requests, "get", flaky)
    out = engines.fal_run("meta/muse-image-2", {"prompt": "x"}, lambda: False)
    engines.download(out["images"][0]["url"], tmp_path / "x.jpg")
    assert not any(drops.values()) and len(fal.calls) == 1 and (tmp_path / "x.jpg").stat().st_size > 100


def test_a_request_that_never_left_is_not_charged(fal, monkeypatch):
    monkeypatch.setattr(engines, "FAL_QUEUE", "http://127.0.0.1:9")
    store, p = Store(), make_project(limit=1)
    store.add(p)
    with pytest.raises(engines.EngineError) as e:
        engines.fal_paid(.5, Spend(store, p), "x", {}, lambda: False)
    assert e.value.fatal and p.spent == 0


def test_spoken_lines_already_bought_are_not_bought_again(fal):
    store = Store()
    p = make_project(limit=5, engines=PAID, narrator="George", characters=[ADA], scenes=[Scene(id="a", narration="One.\nAda: Two.", visual="v")])
    store.add(p)
    studio, real = Studio(store), engines.fal_run

    def second_fails(endpoint, payload, *a):
        if payload["text"] == "Two.":
            raise engines.EngineError("busy", unbilled=True)
        return real(endpoint, payload, *a)
    with pytest.MonkeyPatch.context() as m:
        m.setattr(engines, "fal_run", second_fails)
        with pytest.raises(engines.EngineError):
            studio.make(p, p.scenes[0], "voice", "elevenlabs", lambda: False)
    take = studio.make(p, p.scenes[0], "voice", "elevenlabs", lambda: False)
    assert [b["text"] for _, b in fal.calls] == ["One.", "Two."] and p.spent == pytest.approx(take.cost, abs=2e-4)
    assert not list(p.dir.glob("line-*"))


def test_approving_the_shown_price_is_always_enough():
    store, p = Store(), make_project(spent=.12344)
    server.approve(p, .08)
    Spend(store, p).reserve(.08)


# ------------------------------------------------------------ editing and takes

def test_review_edit_retake_choose_and_update(client):
    p = finish(client, create(client, review=True)["id"])
    assert p["status"] == "review" and not p["film"]
    base, sid = f"/api/projects/{p['id']}", p["scenes"][0]["id"]
    client.patch(f"{base}/scenes/{sid}", json={"narration": "New words here."})
    client.post(f"{base}/build", json={})
    p = finish(client, p["id"])
    first = p["scenes"][0]["chosen"]
    assert p["status"] == "ready" and p["scenes"][0]["narration"] == "New words here."

    client.post(f"{base}/scenes/{sid}/retake", json={"kind": "image", "engine": "backdrop"})
    p = finish(client, p["id"])
    s = p["scenes"][0]
    assert p["status"] == "ready" and p["outdated"]
    assert s["chosen"]["image"] != first["image"] and "clip" not in s["chosen"]  # the old clip shows the old picture

    p = client.post(f"{base}/scenes/{sid}/choose", json={"take": first["clip"]}).json()
    assert p["scenes"][0]["chosen"] == first
    old = p["film"]
    client.post(f"{base}/build", json={})
    p = finish(client, p["id"])
    assert p["film"] != old and not p["outdated"]


def test_free_clip_is_remade_when_narration_grows(client):
    p = finish(client, create(client)["id"])
    base, s = f"/api/projects/{p['id']}", p["scenes"][0]
    client.patch(f"{base}/scenes/{s['id']}", json={"narration": "Much longer words. " * 8})
    client.post(f"{base}/build", json={})
    q = finish(client, p["id"])
    assert q["scenes"][0]["chosen"]["clip"] != s["chosen"]["clip"]
    assert q["scenes"][1]["chosen"]["clip"] == p["scenes"][1]["chosen"]["clip"]


def test_cancel_then_delete(client, monkeypatch):
    monkeypatch.setattr(engines, "picture", lambda e, p, s, d, seed, sp, cancelled, note="": engines.wait(30, cancelled))
    pid = create(client)["id"]
    assert client.delete(f"/api/projects/{pid}").status_code == 409
    client.post(f"/api/projects/{pid}/cancel")
    assert finish(client, pid, 10)["status"] == "cancelled"
    assert client.delete(f"/api/projects/{pid}").status_code == 204
    assert not (config.DATA / "projects" / pid).exists()


def test_restart_marks_unfinished_work_as_resumable():
    p = make_project(status="running")
    Store().save(p)
    again = Store()
    again.load()
    assert again.get(p.id).status == "error" and "Continue" in again.get(p.id).error


# ------------------------------------------------------------ writers

def plan_reply(chapters=1):
    return {"title": "T", "characters": [{**ADA, "kind": "alien"}, {**ADA}, {"name": "No look", "look": ""}],
            "places": [{"name": "Pier", "look": "wood"}], "chapters": [{"title": "c", "mood": "odd", "summary": "s"}] * chapters}


def scenes_reply(n, words=11):
    return {"scenes": [{"narration": " ".join(["word"] * words), "visual": f"Ada {i}", "place": "pier", "atmosphere": "confetti",
                        "characters": ["ada", "ghost"], "shot": "close-up", "camera": "orbit"} for i in range(n)]}


def fake_writer(monkeypatch, reply=lambda system, user: None):
    """Plays the online writer, answering what was asked for. Returns the prompts it saw."""
    asked = []

    def post(url, json=None, **k):
        system, user = (m["content"] for m in json["messages"])
        asked.append(user)
        assert len(system) + len(user) < 16000  # the free service's limit
        d = reply(system, user)
        if d is None:
            count = re.search(r"exactly (\d+)", user, re.I)
            words = re.search(r"about (\d+) words", user)
            d = plan_reply(int(count[1])) if "in the chapters list" in user else scenes_reply(int(count[1]), int(words[1]) if words else 5)
        return Reply(200, {"choices": [{"message": {"content": "Sure!\n```json\n" + dumps(d) + "\n```"}}]})
    monkeypatch.setattr(writing.requests, "post", post)
    monkeypatch.setattr(writing, "wait", lambda *a: None)
    return asked


def write_all(p, spend=None):
    writing.plan(p, spend, lambda: False)
    while not p.written:
        writing.write_next(p, spend, lambda: False)


class Reply:
    def __init__(self, code, body): self.status_code, self.text, self.ok = code, json.dumps(body), code < 400
    def json(self): return json.loads(self.text)


@pytest.mark.parametrize("length,pace", [(15, "calm"), (60, "normal"), (300, "quick"), (600, "calm"), (600, "quick")])
def test_any_length_is_planned_and_written_in_full(monkeypatch, length, pace):
    asked = fake_writer(monkeypatch)
    p = make_project(length=length, pace=pace, idea="A long idea. " * 900, engines={**OFFLINE, "writer": "pollinations-text"})
    write_all(p)
    n = catalog.scene_count(length, pace)
    assert len(p.scenes) == n == sum(c.scenes for c in p.chapters) and len(asked) == 1 + len(p.chapters)
    assert max(c.scenes for c in p.chapters) <= writing.BATCH
    assert [s.chapter for s in p.scenes] == sorted(s.chapter for s in p.scenes)
    spoken = sum(len(s.narration.split()) for s in p.scenes) / catalog.WORDS_PER_SECOND + n * catalog.PAUSE
    assert spoken == pytest.approx(length, rel=.12)


def test_writer_replies_are_cleaned(monkeypatch):
    fake_writer(monkeypatch)
    p = make_project(engines={**OFFLINE, "writer": "pollinations-text"})
    write_all(p)
    s = p.scenes[0]
    assert [c.name for c in p.characters] == ["Ada"] and p.characters[0].kind == "" and p.mood == "calm"
    assert (s.characters, s.place, s.atmosphere, s.shot, s.camera) == (["Ada"], "Pier", "none", "close-up", "orbit")


def test_short_narration_gets_one_second_chance(monkeypatch):
    asked = fake_writer(monkeypatch, lambda s, u: scenes_reply(6, 2) if "Write scenes" in u and "last version" not in u else None)
    p = make_project(length=30, engines={**OFFLINE, "writer": "pollinations-text"})
    write_all(p)
    assert len(asked) == 3 and "last version averaged 2 words" in asked[-1]
    assert len(p.scenes[0].narration.split()) == writing.words_per_scene(p)


def test_online_writer_keeps_exact_words(monkeypatch):
    asked = fake_writer(monkeypatch)
    text = " ".join(f"Sentence number {i} walks along the shore." for i in range(60))
    p = make_project(verbatim=True, idea=text, engines={**OFFLINE, "writer": "pollinations-text"})
    write_all(p)
    assert " ".join(s.narration for s in p.scenes) == text and len(asked) == 1 + len(p.chapters) > 2


def test_continuing_does_not_rewrite_finished_scenes(client, monkeypatch):
    down = [True]

    def reply(system, user):
        if down[0] and "Write scenes 6" in user:
            raise writing.requests.ConnectionError
    asked = fake_writer(monkeypatch, reply)
    p = create(client, engines={**OFFLINE, "writer": "pollinations-text"}, verbatim=False, length=60, review=True)
    p = finish(client, p["id"])
    assert p["status"] == "error" and "not answering" in p["error"] and len(p["scenes"]) == 5
    down[0] = False
    asked.clear()
    client.post(f"/api/projects/{p['id']}/build", json={})
    q = finish(client, p["id"])
    assert q["status"] == "review" and len(q["scenes"]) == 11 and q["scenes"][:5] == p["scenes"] and len(asked) == 1


def test_daily_limit_fails_fast_or_uses_own_words(client, monkeypatch):
    body = {"error": {"message": "Free limit reached: 100 replies a day per network. It resets at 00:00 UTC, in 5 hours."}}
    monkeypatch.setattr(writing.requests, "post", lambda *a, **k: Reply(402, body))
    e = {**OFFLINE, "writer": "pollinations-text"}
    p = finish(client, create(client, engines=e, verbatim=False)["id"], 5)
    assert p["status"] == "error" and "5 hours" in p["error"]
    p = finish(client, create(client, engines=e)["id"])
    assert p["status"] == "ready" and "your own words" in p["warnings"][0]


def fake_claude(monkeypatch, stop="end_turn", text=None):
    import anthropic
    calls = []
    from types import SimpleNamespace as N

    class Stream:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def get_final_message(self):
            planning = "chapters list" in str(calls[-1]["messages"][0]["content"])
            return N(stop_reason=stop, usage=N(input_tokens=1000, output_tokens=2000),
                     content=[N(type="text", text=text or dumps(plan_reply() if planning else scenes_reply(6)))])

    def stream(**kw):
        calls.append(kw)
        return Stream()
    monkeypatch.setattr(anthropic, "Anthropic", lambda **k: N(beta=N(messages=N(stream=stream))))
    config.save_key("anthropic", "k")
    return calls


CLAUDE = {**OFFLINE, "writer": "claude"}


def test_claude_writer(monkeypatch):
    calls = fake_claude(monkeypatch)
    store, p = Store(), make_project(limit=1, engines=CLAUDE, length=30)
    store.add(p)
    write_all(p, Spend(store, p))
    assert [c["output_config"]["format"]["schema"] for c in calls] == [writing.PLAN_SCHEMA, writing.SCENES_SCHEMA]
    assert len(p.scenes) == 6 and p.spent == pytest.approx(0.088)  # twice 1k tokens in, 2k out


def test_a_paid_script_is_kept_when_the_rewrite_cannot_be_afforded(monkeypatch):
    fake_claude(monkeypatch, text=dumps({**plan_reply(), **scenes_reply(6, 40)}))
    store, p = Store(), make_project(limit=.15, engines=CLAUDE, length=30)
    store.add(p)
    write_all(p, Spend(store, p))
    assert len(p.scenes) == 6 and p.written


@pytest.mark.parametrize("stop,text", [("refusal", None), ("max_tokens", None), ("end_turn", "{}")])
def test_claude_writer_failures_are_readable(monkeypatch, stop, text):
    fake_claude(monkeypatch, stop, text)
    store, p = Store(), make_project(limit=1, engines=CLAUDE)
    store.add(p)
    with pytest.raises(engines.EngineError, match="Claude"):
        write_all(p, Spend(store, p))


# ------------------------------------------------------------ Claude's drawings

def part(i, parent="", x=300, y=400, color="#c33"):
    return {"id": i, "parent": parent, "pivot": [x, y], "tip": [x, y + 100],
            "svg": f"<rect x='{x - 40}' y='{y - 40}' width='80' height='140' fill='{color}'/>"}


RIG_REPLY = {"parts": [part("arm_l", "body", 250), part("leg_l", "body", 270, 660), part("leg_r", "body", 330, 660), part("body"),
                       part("head", "body", 300, 200, "#fc9"), part("eyes", "head", 300, 200, "#000"),
                       part("eyes_closed", "head", 300, 200, "#333"), part("mouth", "head", 300, 260, "#800"),
                       part("mouth_open", "head", 300, 260, "#f0f")]}
FULL = "<rect x='-200' y='-200' width='2200' height='2200' fill='{}'/>"
PLACE_REPLY = {"layers": [{"name": "sky", "depth": 0, "loop": "none", "period": 0, "svg": FULL.format("#8af")},
                          {"name": "ground", "depth": .45, "loop": "none", "period": 1,
                           "svg": "<rect x='-200' y='650' width='2200' height='1200' fill='#5a5'/>"}]}
LIVING_REPLY = {"areas": [{"name": "sea", "kind": "water", "points": [[0, 400], [1600, 400], [1600, 900], [0, 900]], "anchor": [0, 0],
                           "amount": 1, "period": 2}], "props": []}


def stage_reply(names, speaker=None):
    return {"actors": [{"name": n, "keys": [[0, 300 + 500 * i, 800, 500, 1, 0], [1, 700 + 500 * i, 800]], "glide": False,
                        "moves": [{"part": "head", "keys": [[0, 0, 0, 0], [1, 20]]}], "mouth": []} for i, n in enumerate(names)],
            "props": [{"name": "ball", "on": names[0] if names else "", "part": "arm_l", "upright": True, "front": True,
                       "keys": [[0, 0, 0, .3, 0, 1]], "loop": "spin", "period": 2, "svg": "<circle cx='200' cy='200' r='150' fill='red'/>"}]}


@pytest.fixture
def artist(monkeypatch):
    """Plays Claude the animator. Records what was asked for, and charges a cent each time."""
    asked = []

    def ask(system, content, schema, check, spend, held, what="the script", effort="medium"):
        asked.append(what)
        spend.reserve(held)
        spend.adjust(.01 - held)
        text = " ".join(b.get("text", "") for b in content) if isinstance(content, list) else content
        cast = re.search(r"Cast in this scene: ([^.]*)\.", text)
        d = {id(drawing.RIG_SCHEMA): RIG_REPLY, id(drawing.CHECK_SCHEMA): {"faults": [], "parts": []}, id(drawing.PLACE_SCHEMA): PLACE_REPLY,
             id(drawing.LIVING_SCHEMA): LIVING_REPLY}.get(id(schema)) or stage_reply(cast[1].split(", ") if "nobody" not in cast[1] else [])
        return check(json.loads(dumps(d)))
    monkeypatch.setattr(claude, "ask", ask)
    config.save_key("anthropic", "k")
    return asked


def test_claude_draws_each_character_and_place_once_and_reuses_them(client, artist):
    p = cast_film(engines={**OFFLINE, "image": "claude-art", "video": "claude-motion"})
    server.store.add(p)
    base = f"/api/projects/{p.id}"
    client.post(f"{base}/build", json={"approve": 5})
    q = finish(client, p.id)
    assert (q["status"], q["error"], q["warnings"]) == ("ready", "", [])
    assert sorted(artist) == sorted(["the drawing of Ada", "the drawing of Bo", "the check of Ada", "the check of Bo",
                                     "the background", "the background", "this scene", "this scene", "this scene"])
    stages = [json.loads((p.dir / s["takes"][0 if s["takes"][0]["kind"] == "image" else 1]["file"]).with_suffix(".json").read_text())
              for s in q["scenes"]]
    assert stages[0]["rigs"]["Ada"] == stages[1]["rigs"]["Ada"] and stages[0]["place"] == stages[1]["place"]
    assert q["spent"] == pytest.approx(.09) == pytest.approx(sum(t["cost"] for x in (*q["scenes"], *q["characters"]) for t in x["takes"]))
    # Longer words, another camera and other weather only need rendering again, which is free.
    artist.clear()
    client.patch(f"{base}/scenes/a", json={"narration": "Many more words than before. " * 6, "camera": "orbit", "atmosphere": "snow"})
    assert client.get(base).json()["quote"]["likely"] == 0
    client.post(f"{base}/build", json={})
    assert finish(client, p.id)["status"] == "ready" and artist == []
    q = client.patch(f"{base}/scenes/a", json={"motion": "Ada sits down"}).json()
    assert "image" not in q["scenes"][0]["chosen"]  # new acting needs a new scene


def test_claude_animates_a_picture_from_another_engine_and_reuses_the_plan(client, artist):
    p = finish(client, create(client, engines={**OFFLINE, "video": "claude-motion"}, approve=1)["id"])
    assert (p["status"], p["warnings"]) == ("ready", []) and set(artist) == {"this animation"}
    base, s = f"/api/projects/{p['id']}", p["scenes"][0]
    artist.clear()
    q = client.patch(f"{base}/scenes/{s['id']}", json={"camera": "still"}).json()
    assert q["quote"]["likely"] == 0
    client.post(f"{base}/build", json={})
    assert finish(client, p["id"])["status"] == "ready" and artist == []
    client.post(f"{base}/scenes/{s['id']}/retake", json={"kind": "clip", "engine": "claude-motion", "approve": .06})
    finish(client, p["id"])
    assert artist == ["this animation"]  # asking again gives something new


def test_puppets_walk_speak_and_look_the_same():
    rig = drawing._rig(RIG_REPLY)
    stage = drawing._stage(["Ada"], 900)(stage_reply(["Ada"]))
    talk = {"Ada": np.array([0, 1] * 15, np.float32)}
    show = puppet.Stage(stage, PLACE_REPLY["layers"], {"Ada": rig}, (640, 360), 1, motion.MOVES["push_in"], 30, talk)
    frames = [show.frame(i) for i in range(show.frames)]
    pink = [int(((f[:, :, 0] > 200) & (f[:, :, 1] < 60) & (f[:, :, 2] > 200)).sum()) for f in frames]
    assert pink[10] == 0 and pink[11] > 20  # the open mouth shows exactly while speaking
    again = puppet.Stage(stage, PLACE_REPLY["layers"], {"Ada": rig}, (640, 360), 1, motion.MOVES["push_in"], 30, talk)
    assert np.array_equal(frames[7], again.frame(7)) and not np.array_equal(frames[0], frames[29])
    assert float(show.walk["Ada"][0].max()) > .5


@pytest.mark.parametrize("move", motion.MOVES)
@pytest.mark.parametrize("size", [(320, 180), (180, 320)])
def test_backgrounds_cover_the_frame_in_every_camera_move(move, size):
    w, h = puppet.world("landscape" if size[0] > size[1] else "portrait")
    just = f"<rect x='{-w // 10}' y='{-h // 10}' width='{w * 1.2}' height='{h * 1.2}' fill='#fff'/>"
    for depth in (0, .5, 1):
        layer = [{"name": "a", "depth": depth, "loop": "none", "period": 1, "svg": just}]
        show = puppet.Stage({"actors": [], "props": []}, layer, {}, size, 1, motion.MOVES[move], 5)
        assert all(show.frame(i).min() > 250 for i in range(show.frames))


@pytest.mark.parametrize("bad", [
    "<image href='file:///etc/passwd' width='9' height='9'/>", "<script>alert(1)</script>",
    "<rect onclick='x()' width='9' height='9' fill='url(http://evil.example/a)'/>",
    "<foreignObject><p>x</p></foreignObject>", "<style>@import url(http://evil.example)</style>", "<use href='http://evil.example#a'/>",
    "<g style='fill:url( \"file:///etc/passwd\" )'/>", "<text>hello</text>"])
def test_drawings_cannot_reach_outside_themselves(bad):
    out = puppet.clean(bad + "<circle r='5' fill='url(#ok)'/>")
    assert "circle" in out and "url(#ok)" in out
    assert not re.search(r"evil|passwd|script|onclick|foreign|import|<text|<use|<image", out)


def test_broken_drawings_are_refused():
    for bad in ("<!DOCTYPE x [<!ENTITY a 'b'>]>", "<rect", "<g>" + "<rect/>" * 9000 + "</g>"):
        with pytest.raises(ValueError):
            puppet.clean(bad)
    with pytest.raises(ValueError, match="head"):
        drawing._rig({"parts": [part("body")]})
    with pytest.raises(ValueError, match="Bo"):
        drawing._stage(["Ada", "Bo"], 900)(stage_reply(["Ada"]))


def test_claude_sees_the_pictures_it_is_asked_about(monkeypatch, samples, tmp_path):
    calls = fake_claude(monkeypatch, text=dumps(LIVING_REPLY))
    store = Store()
    p = make_project(limit=1, engines={**OFFLINE, "video": "claude-motion"}, scenes=[Scene(id="a", narration="", visual="sea")])
    store.add(p)
    studio = Studio(store)
    studio.make(p, p.scenes[0], "image", "backdrop", lambda: False)
    take = studio.make(p, p.scenes[0], "clip", "claude-motion", lambda: False)
    image = calls[0]["messages"][0]["content"][0]["source"]
    assert image["media_type"] == "image/jpeg" and base64.b64decode(image["data"])[:2] == b"\xff\xd8"
    assert take.cost == p.spent == pytest.approx(.044)


# ------------------------------------------------------------ details

@pytest.mark.parametrize("n", [1, 2, 3, 5, 50])
def test_split_text_loses_nothing(n):
    text = "One. Two is longer than one! Three? Four goes on for quite a while, you see. Five."
    parts = writing.split_text(text, n)
    assert " ".join(parts) == text and 1 <= len(parts) <= n and all(parts)


def test_split_text_keeps_quotes_and_spoken_lines():
    text = '"Stop!" she said. "Why?" Nobody knew.\nMia: Hi there.\nTom: Hello.'
    assert writing.split_text(text, 1) == [text]
    assert writing.split_text('"Stop!" she said. He did.', 9) == ['"Stop!" she said.', "He did."]


def test_unfinished_scripts_cannot_be_shuffled(client):
    p = make_project(scenes=[Scene(id=x, narration="", visual="") for x in "ab"], chapters=[Chapter(scenes=5)], planned=True)
    server.store.add(p)
    base = f"/api/projects/{p.id}"
    codes = [client.delete(f"{base}/scenes/a"), client.post(f"{base}/scenes", json={"after": "a"}),
             client.post(f"{base}/scenes/a/move", json={"by": 1}), client.patch(base, json={"voice_speed": 1.15})]
    assert {r.status_code for r in codes} == {409}


def test_quote_expects_a_wordless_scene_to_last():
    p = make_project(engines=PAID, written=True, scenes=[Scene(id=x, narration="", visual="v") for x in "abc"])
    assert film.clip_seconds(p, p.scenes[1]) == pytest.approx(film.LEAD + 3 + film.TAIL + film.FADE)


def test_captions_lose_nothing_and_cannot_inject_styling():
    text = "At dusk, {\\b1}Ada climbed the tower; the light swung slowly over the black water and out to sea."
    clean = film._escape(text)
    assert "{" not in clean and "\\" not in clean
    assert " ".join(film.caption_chunks(clean, 40)) == clean


def test_clip_length_prefers_gentle_slowdown_over_unused_seconds():
    assert catalog.clip_length("mischief-2", 6.6) == 5
    assert catalog.clip_length("mischief-2", 7.5) == 10
    assert catalog.clip_length("kling-3-pro", 6.6) == 7
    assert catalog.clip_length("veo-3.1-fast", 30) == 8


@pytest.mark.parametrize("have,need", [(5.0, 9.0), (10.0, 4.0)])
def test_clips_are_fitted_to_their_scene(have, need, monkeypatch, tmp_path):
    p = make_project(scenes=[Scene(id="a", narration="", visual="")])
    p.dir.mkdir(parents=True)
    media.run(["-f", "lavfi", "-i", f"testsrc=s=640x480:r=24:d={have}", "-pix_fmt", "yuv420p", str(p.dir / "c.mp4")])
    p.scenes[0].takes = [Take(id="t", kind="clip", engine="x", file="c.mp4", duration=have)]
    p.scenes[0].chosen = {"clip": "t"}
    monkeypatch.setattr(film, "clip_seconds", lambda *a: need)
    film._normalise(p, p.scenes[0], tmp_path / "o.mp4")
    assert media.duration(tmp_path / "o.mp4") == pytest.approx(need, abs=0.06)


@pytest.mark.parametrize("kind", ["none", *motion.PARTICLES])
def test_every_atmosphere_renders(kind, samples, tmp_path):
    (tmp_path / "a.jpg").write_bytes(samples["jpg"])
    motion.render(tmp_path / "a.jpg", tmp_path / "o.mp4", 0.3, (320, 180), "orbit", kind, 1)
    assert media.duration(tmp_path / "o.mp4") == pytest.approx(0.3, abs=0.05)


@pytest.mark.parametrize("move", motion.MOVES)
def test_camera_moves_never_show_past_the_edge(move, tmp_path, monkeypatch):
    """Every pixel must come from inside the picture, or a mirrored edge would show."""
    seen = []
    real = motion.cv2.remap

    def spy(img, mx, my, *a, **k):
        seen.append((mx.min(), mx.max(), my.min(), my.max()))
        return real(img, mx, my, *a, **k)
    monkeypatch.setattr(motion.cv2, "remap", spy)
    Image.fromarray(np.random.default_rng(1).integers(0, 255, (180, 320, 3), np.uint8)).save(tmp_path / "a.png")
    motion.render(tmp_path / "a.png", tmp_path / "o.mp4", .5, (320, 180), move, "none", 1)
    x0, x1, y0, y1 = np.array(seen).T
    assert x0.min() >= -1 and x1.max() <= 320 and y0.min() >= -1 and y1.max() <= 180


@pytest.mark.parametrize("kind", catalog.AMBIENCES)
def test_background_sounds_are_quiet_and_clean(kind):
    x = sound.ambience(kind, 4, 1)
    assert len(x) == 4 * media.RATE and np.isfinite(x).all() and np.abs(x).max() < .6
    assert (np.sqrt((x ** 2).mean()) > .001) == (kind != "none")


def test_long_films_are_joined_in_groups(client):
    p = server.store.get(finish(client, create(client, review=True)["id"])["id"])
    p.scenes = [Scene(id=new_id(), narration=f"Number {i}.", visual="sea", chapter=i // 8) for i in range(23)]
    p.chapters = [Chapter(scenes=8, mood=m) for m in ("calm", "tense", "joyful")]
    client.post(f"/api/projects/{p.id}/build", json={})
    q = finish(client, p.id, 120)
    assert (q["status"], q["error"]) == ("ready", "")
    assert media.duration(config.DATA / "projects" / p.id / q["film"]) == pytest.approx(q["film_seconds"], abs=.2)
    captions = client.get(f"/api/projects/{p.id}/captions.srt").text
    assert captions.count("-->") == 23 and captions.rstrip().endswith("Number 22.")
    client.patch(f"/api/projects/{p.id}/scenes/{q['scenes'][0]['id']}", json={"narration": "Changed."})
    assert client.get(f"/api/projects/{p.id}/captions.srt").text == captions  # still the film that Download gives


def test_scenes_can_be_added_and_moved(client):
    p = finish(client, create(client)["id"])
    base, ids = f"/api/projects/{p['id']}", [s["id"] for s in p["scenes"]]
    q = client.post(f"{base}/scenes", json={"after": ids[0]}).json()
    assert [s["id"] for s in q["scenes"]] == [ids[0], q["added"], *ids[1:]]
    q = client.post(f"{base}/scenes/{q['added']}/move", json={"by": -1}).json()
    assert q["scenes"][1]["id"] == ids[0]
    assert client.post(f"{base}/scenes/{q['scenes'][0]['id']}/move", json={"by": -1}).status_code == 409
    client.post(f"{base}/build", json={})  # a scene without words is a quiet moment
    assert finish(client, p["id"])["status"] == "ready"


def test_films_from_the_first_version_still_open(client):
    old = {"id": "abcdefabcdef", "idea": STORY, "verbatim": False, "title": "Old", "style": "storybook", "aspect": "landscape",
           "length": 30, "engines": OFFLINE, "narrator": "none", "mood": "calm", "status": "ready", "film": "film-1.mp4",
           "characters": [{"name": "Ada", "look": "red coat"}],
           "scenes": [{"id": "s1", "narration": "Hi.", "visual": "Ada", "motion": "", "atmosphere": "none", "characters": [],
                       "takes": [{"id": "t", "kind": "image", "engine": "flux-2", "file": "image-t.jpg"}], "chosen": {"image": "t"}}]}
    folder = config.DATA / "projects" / old["id"]
    folder.mkdir(parents=True)
    (folder / "project.json").write_text(dumps(old))
    server.store.load()
    p = client.get(f"/api/projects/{old['id']}").json()
    assert p["written"] and p["quote"]["likely"] == 0 and p["characters"][0]["scenes"] == [1]
    ids = [client.get(f"/api/projects/{old['id']}").json()["characters"][0]["id"] for _ in range(2)]
    assert ids[0] == ids[1]


def test_quote_covers_only_what_is_missing():
    p = make_project(engines=PAID, narrator="Rachel", written=True, scenes=[Scene(id="a", narration="x" * 60, visual="v")])
    full = quote(p)["likely"]
    p.scenes[0].takes = [Take(id="t", kind="image", engine="x", file="f")]
    p.scenes[0].chosen = {"image": "t"}
    assert quote(p)["likely"] == pytest.approx(full - 0.0398)


def test_every_mode_and_engine_is_wired():
    assert set(writing.ASK) | {"basic"} == set(catalog.WRITERS)
    assert set(catalog.NARRATORS) == set(catalog.VOICES)
    for m in catalog.MODES.values():
        assert server.check_engines(m["engines"])
        assert set(catalog.CAMERAS) == set(motion.MOVES)
    free = catalog.estimate_new(catalog.MODES["free"]["engines"], 6, 5)
    assert free["likely"] == free["limit"] == 0


# ------------------------------------------------------------ safety

def test_other_websites_cannot_use_the_app(client):
    body = {"idea": STORY, "engines": OFFLINE}
    assert client.post("/api/projects", json=body, headers={"Origin": "https://evil.example"}).status_code == 403
    assert client.get("/api/projects", headers={"Host": "evil.example"}).status_code == 403


def test_keys_are_private(client):
    client.put("/api/keys", json={"name": "fal", "value": "secret-123"})
    assert "secret-123" not in client.get("/api/catalog").text
    assert client.get("/api/catalog").json()["keys"]["fal"]["ready"]
    assert (config.DATA / "keys.json").stat().st_mode & 0o077 == 0
    pid = finish(client, create(client, review=True)["id"])["id"]
    for name in ("project.json", "..%2f..%2fkeys.json", "../../keys.json"):
        assert client.get(f"/media/{pid}/{name}").status_code == 404


def test_paid_engine_without_key_is_refused_up_front(client):
    r = client.post("/api/projects", json={"idea": STORY, "engines": PAID, "approve": 5})
    assert r.status_code == 409 and "fal.ai" in r.json()["detail"]
    assert client.get("/api/projects").json() == []


def test_tailscale_opens_exactly_one_more_address(client, monkeypatch):
    from studio import __main__ as cli

    status = {"BackendState": "Running", "Self": {"DNSName": "Desk.tail1.ts.net."}}
    monkeypatch.setattr(cli.subprocess, "run", lambda *a, **k: type("R", (), {"stdout": json.dumps(status)}))
    name = cli.tailscale_name()
    assert name == "desk.tail1.ts.net"
    phone = {"Host": name, "Origin": f"https://{name}"}
    body = {"name": "fal", "value": ""}
    assert client.put("/api/keys", json=body, headers=phone).status_code == 403
    monkeypatch.setattr(server, "ALLOWED_HOSTS", {*server.ALLOWED_HOSTS, name})
    assert client.put("/api/keys", json=body, headers=phone).status_code == 200
    assert client.put("/api/keys", json=body, headers={**phone, "Origin": "https://evil.example"}).status_code == 403
    assert client.get("/api/projects", headers={"Host": "other.tail1.ts.net"}).status_code == 403
    status["BackendState"] = "Stopped"
    with pytest.raises(SystemExit, match="not connected"):
        cli.tailscale_name()
