"""Story Studio tests. Nothing here reaches the internet or spends money:
fal.ai is played by a small local server, and other providers are stubbed."""
from __future__ import annotations

import base64
import io
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from studio import catalog, config, engines, film, media, motion, server
from studio.pipeline import Spend, Studio, quote
from studio.store import Project, Scene, Store, Take, new_id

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


def test_characters_keep_a_reference_picture(fal):
    store = Store()
    p = make_project(limit=5, engines=PAID, characters=[{"name": "Ada", "look": "red coat"}],
                     scenes=[Scene(id=str(i), narration="", visual=f"v{i}", characters=["Ada"]) for i in range(3)])
    store.add(p)
    for s in p.scenes:
        Studio(store).make(p, s, "image", "nano-banana", lambda: False)
    assert [e for e, _ in fal.calls] == ["fal-ai/nano-banana", "fal-ai/nano-banana/edit", "fal-ai/nano-banana/edit"]
    assert "red coat" in fal.calls[0][1]["prompt"] and len(fal.calls[1][1]["image_urls"]) == 1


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
    monkeypatch.setitem(engines.IMAGE, "backdrop", lambda p, s, d, seed, sp, cancelled, r: engines.wait(30, cancelled))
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

SCRIPT = {"title": "T", "mood": "odd", "characters": [], "scenes": [
    {"narration": "changed", "visual": f"v{i}", "atmosphere": "confetti"} for i in range(3)]}


class Reply:
    def __init__(self, code, body): self.status_code, self.text, self.ok = code, json.dumps(body), code < 400
    def json(self): return json.loads(self.text)


def test_online_writer_keeps_exact_words(monkeypatch):
    content = "Sure!\n```json\n" + json.dumps(SCRIPT) + "\n```"
    monkeypatch.setattr(engines.requests, "post", lambda *a, **k: Reply(200, {"choices": [{"message": {"content": content}}]}))
    p = make_project(verbatim=True)
    script = engines.write_pollinations(p, None, lambda: False)
    assert " ".join(s.narration for s in script.scenes) == STORY
    assert script.mood == "calm" and script.scenes[0].atmosphere == "none"


def test_daily_limit_fails_fast_or_uses_own_words(client, monkeypatch):
    body = {"error": {"message": "Free limit reached: 100 replies a day per network. It resets at 00:00 UTC, in 5 hours."}}
    monkeypatch.setattr(engines.requests, "post", lambda *a, **k: Reply(402, body))
    e = {**OFFLINE, "writer": "pollinations-text"}
    p = finish(client, create(client, engines=e, verbatim=False)["id"], 5)
    assert p["status"] == "error" and "5 hours" in p["error"]
    p = finish(client, create(client, engines=e)["id"])
    assert p["status"] == "ready" and "your own words" in p["warnings"][0]


def fake_claude(monkeypatch, stop="end_turn", text=None):
    import anthropic
    seen = {}
    from types import SimpleNamespace as N

    class Stream:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def get_final_message(self):
            return N(stop_reason=stop, usage=N(input_tokens=1000, output_tokens=2000),
                     content=[N(type="text", text=text or json.dumps({**SCRIPT, "mood": "tense"}))])

    def stream(**kw):
        seen.update(kw)
        return Stream()
    monkeypatch.setattr(anthropic, "Anthropic", lambda **k: N(beta=N(messages=N(stream=stream))))
    config.save_key("anthropic", "k")
    return seen


def test_claude_writer(monkeypatch):
    seen = fake_claude(monkeypatch)
    store, p = Store(), make_project(limit=1)
    store.add(p)
    assert engines.write_claude(p, Spend(store, p), lambda: False).mood == "tense"
    assert seen["output_config"]["format"]["schema"] == engines.SCRIPT_SCHEMA
    assert p.spent == pytest.approx(0.044)  # 1k tokens in, 2k out


@pytest.mark.parametrize("stop,text", [("refusal", None), ("max_tokens", None), ("end_turn", "{}")])
def test_claude_writer_failures_are_readable(monkeypatch, stop, text):
    fake_claude(monkeypatch, stop, text)
    store, p = Store(), make_project(limit=1)
    store.add(p)
    with pytest.raises(engines.EngineError, match="Claude"):
        engines.write_claude(p, Spend(store, p), lambda: False)


# ------------------------------------------------------------ details

@pytest.mark.parametrize("n", [1, 2, 3, 5, 50])
def test_split_text_loses_nothing(n):
    text = "One. Two is longer than one! Three? Four goes on for quite a while, you see. Five."
    parts = engines.split_text(text, n)
    assert " ".join(parts) == text and 1 <= len(parts) <= n and all(parts)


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
    motion.render(tmp_path / "a.jpg", tmp_path / "o.mp4", 0.3, (320, 180), 0, kind, 1)
    assert media.duration(tmp_path / "o.mp4") == pytest.approx(0.3, abs=0.05)


def test_quote_covers_only_what_is_missing():
    p = make_project(engines=PAID, narrator="Rachel", scenes=[Scene(id="a", narration="x" * 60, visual="v")])
    full = quote(p)["likely"]
    p.scenes[0].takes = [Take(id="t", kind="image", engine="x", file="f")]
    p.scenes[0].chosen = {"image": "t"}
    assert quote(p)["likely"] == pytest.approx(full - 0.0398)


def test_every_mode_and_engine_is_wired():
    assert set(engines.WRITE) == set(catalog.WRITERS) and set(engines.IMAGE) == set(catalog.IMAGES)
    assert set(catalog.NARRATORS) == set(catalog.VOICES)
    for m in catalog.MODES.values():
        assert server.check_engines(m["engines"])
    assert catalog.estimate_new(catalog.MODES["free"]["engines"], 30) == {"likely": 0, "limit": 0}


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
