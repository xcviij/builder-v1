"""The web app's API."""
from __future__ import annotations

import re
from contextlib import asynccontextmanager
from typing import Literal
from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import catalog, config
from .engines import MOODS, scenes_for
from .pipeline import Studio, quote, quote_retake
from .store import Kind, Project, Scene, Store, new_id

store = Store()
studio = Studio(store)


@asynccontextmanager
async def lifespan(_: FastAPI):
    store.load()
    yield
    for stop in list(studio.busy.values()):
        stop.set()


app = FastAPI(title="Story Studio", lifespan=lifespan, docs_url=None, redoc_url=None)
ALLOWED_HOSTS = {"127.0.0.1", "localhost"}


@app.middleware("http")
async def local_only(request: Request, call_next):
    """Other websites must not be able to reach this app through the browser: it can spend money."""
    origin = request.headers.get("origin")
    if request.url.hostname not in ALLOWED_HOSTS or (
            request.method not in ("GET", "HEAD") and origin and urlparse(origin).netloc != request.headers.get("host")):
        return JSONResponse({"detail": "Open Story Studio from the computer it runs on. For your own devices, start it with --tailscale."}, status_code=403)
    response = await call_next(request)
    if not request.url.path.startswith("/media/"):
        response.headers["Cache-Control"] = "no-cache"
    return response


# ---------------------------------------------------------------- helpers

def check_engines(e: dict[str, str]) -> dict[str, str]:
    if set(e) != set(catalog.GROUPS) or any(e[g] not in catalog.GROUPS[g] for g in e):
        raise HTTPException(422, "Unknown engine.")
    return e


def check_keys(e: dict[str, str]) -> None:
    missing = catalog.missing_keys(e)
    if missing:
        names = " and ".join(config.KEYS[k]["label"] for k in missing)
        raise HTTPException(409, f"Add your {names} key in Settings first.")


def project(pid: str) -> Project:
    p = store.get(pid)
    if not p:
        raise HTTPException(404, "That film no longer exists.")
    return p


def idle(p: Project) -> None:
    if p.id in studio.busy:
        raise HTTPException(409, "Wait for the current step to finish, or stop it first.")


def scene(p: Project, sid: str) -> Scene:
    s = next((s for s in p.scenes if s.id == sid), None)
    if not s:
        raise HTTPException(404, "That scene no longer exists.")
    return s


def view(p: Project) -> dict:
    with store.lock:
        d = p.model_dump()
    d["quote"] = quote(p)
    return d


# ---------------------------------------------------------------- catalog, keys, prices

@app.get("/api/catalog")
def get_catalog():
    return catalog.public()


class KeyIn(BaseModel):
    name: Literal["fal", "anthropic"]
    value: str = Field(max_length=400)


@app.put("/api/keys")
def put_key(body: KeyIn):
    config.save_key(body.name, body.value)
    return catalog.public()["keys"]


class NewProject(BaseModel):
    idea: str = Field(min_length=3, max_length=12000)
    verbatim: bool = False
    style: str = "storybook"
    aspect: Literal["landscape", "portrait"] = "landscape"
    length: int = 30
    engines: dict[str, str]
    narrator: str = ""
    captions: bool = True
    music: bool = True
    review: bool = False


class Estimate(BaseModel):
    engines: dict[str, str]
    length: int = 30
    idea: str = Field("", max_length=12000)
    verbatim: bool = False


def price_new(e: dict[str, str], length: int, idea: str, verbatim: bool) -> dict:
    if length not in catalog.LENGTHS:
        raise HTTPException(422, "Unknown length.")
    est = catalog.estimate_new(check_engines(e), length)
    n = catalog.LENGTHS[length]
    if verbatim and idea.strip():  # their own words decide how long it runs
        n = scenes_for(Project(id="", idea=idea, verbatim=True, length=length, engines=e))
        flat = catalog.WRITERS[e["writer"]].get("flat", 0.0)
        ratio = n / catalog.LENGTHS[length]
        est = {k: round(flat + (v - flat) * ratio, 2) if v else 0.0 for k, v in est.items()}
    return {**est, "scenes": n, "missing": catalog.missing_keys(e)}


@app.post("/api/estimate")
def estimate(body: Estimate):
    return price_new(body.engines, body.length, body.idea, body.verbatim)


# ---------------------------------------------------------------- projects

class Create(NewProject):
    approve: float = Field(0, ge=0, le=1000)  # the most this film may spend


@app.get("/api/projects")
def list_projects():
    with store.lock:
        out = []
        for p in sorted(store.projects.values(), key=lambda p: -p.created):
            cover = next((t.file for s in p.scenes if (t := s.take("image"))), "")
            out.append({"id": p.id, "title": p.title if p.scenes else p.idea[:60], "status": p.status, "aspect": p.aspect,
                        "seconds": p.film_seconds, "spent": p.spent, "cover": cover, "progress": p.progress})
        return out


@app.post("/api/projects", status_code=201)
def create(body: Create):
    check_engines(body.engines)
    if body.style not in catalog.STYLES or body.length not in catalog.LENGTHS:
        raise HTTPException(422, "Unknown style or length.")
    check_keys(body.engines)
    voice = body.engines["voice"]
    narrator = body.narrator if body.narrator in catalog.NARRATORS[voice] else catalog.default_narrator(voice)
    p = Project(id=new_id(), **{**body.model_dump(exclude={"approve"}), "narrator": narrator, "idea": body.idea.strip()},
                limit=body.approve)
    store.add(p)
    studio.start(p, studio.build)
    return view(p)


@app.get("/api/projects/{pid}")
def get_project(pid: str):
    return view(project(pid))


class ProjectPatch(BaseModel):
    title: str | None = Field(None, max_length=80)
    captions: bool | None = None
    music: bool | None = None
    mood: str | None = None
    narrator: str | None = None
    engines: dict[str, str] | None = None


@app.patch("/api/projects/{pid}")
def patch_project(pid: str, body: ProjectPatch):
    p = project(pid)
    idle(p)
    if body.mood is not None and body.mood not in MOODS:
        raise HTTPException(422, "Unknown mood.")
    chosen = check_engines(body.engines) if body.engines else p.engines
    narrator = body.narrator or p.narrator
    if narrator not in catalog.NARRATORS[chosen["voice"]]:
        narrator = catalog.default_narrator(chosen["voice"])
    with store.lock:
        if (narrator, chosen["voice"]) != (p.narrator, p.engines["voice"]):
            for s in p.scenes:
                s.chosen.pop("voice", None)
        p.engines, p.narrator = dict(chosen), narrator
        for k in ("title", "captions", "music", "mood"):
            if getattr(body, k) is not None:
                setattr(p, k, getattr(body, k))
        p.outdated = True
        store.save(p)
    return view(p)


@app.delete("/api/projects/{pid}", status_code=204)
def delete_project(pid: str):
    idle(project(pid))
    store.delete(pid)


class Approve(BaseModel):
    approve: float = Field(0, ge=0, le=1000)  # the most this step may add to what was spent


def approve(p: Project, amount: float) -> None:
    with store.lock:
        p.limit = round(p.spent + amount, 4)


@app.post("/api/projects/{pid}/build")
def build(pid: str, body: Approve):
    p = project(pid)
    idle(p)
    check_keys(p.engines)
    approve(p, body.approve)
    if not studio.start(p, studio.build):
        raise HTTPException(409, "This film is already being made.")
    return view(p)


@app.post("/api/projects/{pid}/cancel")
def cancel(pid: str):
    p = project(pid)
    studio.cancel(p)
    return view(p)


# ---------------------------------------------------------------- scenes

class ScenePatch(BaseModel):
    narration: str | None = Field(None, max_length=1500)
    visual: str | None = Field(None, max_length=1500)
    motion: str | None = Field(None, max_length=600)


@app.patch("/api/projects/{pid}/scenes/{sid}")
def patch_scene(pid: str, sid: str, body: ScenePatch):
    p = project(pid)
    idle(p)
    s = scene(p, sid)
    with store.lock:
        if body.narration is not None and body.narration != s.narration:
            s.narration = body.narration
            s.chosen.pop("voice", None)
            p.outdated = True
        if body.visual is not None and body.visual != s.visual:
            s.visual = body.visual
            s.chosen.pop("image", None)
            s.chosen.pop("clip", None)
            p.outdated = True
        if body.motion is not None and body.motion != s.motion:
            s.motion = body.motion
            s.chosen.pop("clip", None)
            p.outdated = True
        store.save(p)
    return view(p)


@app.delete("/api/projects/{pid}/scenes/{sid}")
def delete_scene(pid: str, sid: str):
    p = project(pid)
    idle(p)
    s = scene(p, sid)
    if len(p.scenes) == 1:
        raise HTTPException(409, "A film needs at least one scene.")
    with store.lock:
        p.scenes.remove(s)
        p.outdated = True
        store.save(p)
    return view(p)


class Retake(Approve):
    kind: Kind
    engine: str


def check_retake(p: Project, kind: str, engine: str) -> None:
    group = catalog.GROUPS[{"clip": "video"}.get(kind, kind)]
    if engine not in group:
        raise HTTPException(422, "Unknown engine.")
    if kind == "voice" and engine != p.engines["voice"]:
        raise HTTPException(422, "Change the narrator for the whole film instead.")


@app.get("/api/projects/{pid}/scenes/{sid}/prices")
def prices(pid: str, sid: str):
    p = project(pid)
    s = scene(p, sid)
    return {"image": {e: quote_retake(p, s, "image", e) for e in catalog.IMAGES},
            "clip": {e: quote_retake(p, s, "clip", e) for e in catalog.VIDEO}}


@app.post("/api/projects/{pid}/scenes/{sid}/retake")
def retake(pid: str, sid: str, body: Retake):
    p = project(pid)
    idle(p)
    s = scene(p, sid)
    check_retake(p, body.kind, body.engine)
    key = catalog.GROUPS["video" if body.kind == "clip" else body.kind][body.engine].get("key")
    if key and not config.has_key(key):
        raise HTTPException(409, f"Add your {config.KEYS[key]['label']} key in Settings first.")
    if body.kind == "clip" and not s.take("image"):
        raise HTTPException(409, "This scene needs a picture first.")
    approve(p, body.approve)
    if not studio.start(p, studio.retake(s, body.kind, body.engine)):
        raise HTTPException(409, "This film is already being made.")
    return view(p)


class Choose(BaseModel):
    take: str


@app.post("/api/projects/{pid}/scenes/{sid}/choose")
def choose(pid: str, sid: str, body: Choose):
    p = project(pid)
    idle(p)
    s = scene(p, sid)
    t = next((t for t in s.takes if t.id == body.take), None)
    if not t:
        raise HTTPException(404, "That take no longer exists.")
    with store.lock:
        if t.kind == "clip" and t.source:
            s.chosen["image"] = t.source
        s.choose(t)
        p.outdated = True
        store.save(p)
    return view(p)


# ---------------------------------------------------------------- files

@app.get("/media/{pid}/{name}")
def media_file(pid: str, name: str, download: bool = False):
    p = project(pid)
    path = p.dir / name
    if not re.fullmatch(r"(image|clip|voice|film)-[0-9a-f]{12}\.(jpg|mp4|wav)", name) or not path.is_file():
        raise HTTPException(404, "File not found.")
    if download:
        title = re.sub(r"[^\w \-]", "", p.title).strip() or "film"
        return FileResponse(path, filename=f"{title}{path.suffix}")
    return FileResponse(path, headers={"Cache-Control": "private, max-age=31536000, immutable"})


app.mount("/fonts", StaticFiles(directory=config.PACKAGE / "fonts"), name="fonts")
app.mount("/", StaticFiles(directory=config.PACKAGE / "static", html=True), name="static")
