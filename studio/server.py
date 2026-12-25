"""The web app's API."""
from __future__ import annotations

import re
import shutil
from contextlib import asynccontextmanager
from typing import Literal
from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import catalog, config, film, writing
from .catalog import MOODS
from .engines import cast_voice, recording
from .pipeline import Studio, made_by_claude, quote, quote_retake
from .store import Character, Kind, Project, Scene, Store, new_id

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


def scripted(p: Project) -> None:
    """The writer counts scenes to know where it is, so they can't be shuffled while it is halfway."""
    if not p.written:
        raise HTTPException(409, "The script is only partly written. Press Continue to finish it first.")


def scene(p: Project, sid: str) -> Scene:
    s = next((s for s in p.scenes if s.id == sid), None)
    if not s:
        raise HTTPException(404, "That scene no longer exists.")
    return s


def view(p: Project) -> dict:
    with store.lock:
        d = p.model_dump()
        for c, row in zip(p.characters, d["characters"]):  # who speaks for them, and where they appear
            row["speaks_as"] = cast_voice(p, p.engines["voice"], c)
            row["scenes"] = [i + 1 for i, s in enumerate(p.scenes) if c in p.cast(s)]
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


def known(options, value: str, what: str) -> None:
    if value not in options:
        raise HTTPException(422, f"Unknown {what}.")


class Shape(BaseModel):
    """What decides how long a film is and what it costs."""
    engines: dict[str, str]
    idea: str = Field("", max_length=12000)
    verbatim: bool = False
    length: int = Field(30, ge=catalog.MIN_LENGTH, le=catalog.MAX_LENGTH)
    pace: str = "normal"
    voice_speed: float = Field(1.0, ge=0.7, le=1.3)


def price(body: Shape) -> dict:
    check_engines(body.engines)
    known(catalog.PACES, body.pace, "pace")
    own = body.verbatim and bool(body.idea.strip())
    n, seconds = writing.shape(Project(id="", idea=body.idea.strip(), verbatim=own, length=body.length, pace=body.pace,
                                       voice_speed=body.voice_speed, engines=body.engines))
    return {**catalog.estimate_new(body.engines, n, seconds), "scenes": n, "seconds": round(n * seconds),
            "missing": catalog.missing_keys(body.engines)}


@app.post("/api/estimate")
def estimate(body: Shape):
    return price(body)


# ---------------------------------------------------------------- projects

class Create(Shape):
    idea: str = Field(min_length=3, max_length=12000)
    style: str = "storybook"
    look_notes: str = Field("", max_length=300)
    aspect: Literal["landscape", "portrait"] = "landscape"
    resolution: Literal[720, 1080] = 720
    tone: str = "auto"
    audience: str = "everyone"
    view: str = "narrator"
    notes: str = Field("", max_length=1000)
    narrator: str = ""
    captions: bool = True
    caption_style: str = "classic"
    music: bool = True
    sounds: bool = True
    review: bool = False
    cast_from: str = ""  # an earlier film whose characters return, portraits included
    approve: float = Field(0, ge=0, le=1000)  # the most this film may spend


@app.get("/api/projects")
def list_projects():
    with store.lock:
        out = []
        for p in sorted(store.projects.values(), key=lambda p: -p.created):
            cover = next((t.file for s in p.scenes if (t := s.take("image"))), "")
            out.append({"id": p.id, "title": p.title if p.planned else p.idea[:60], "status": p.status, "aspect": p.aspect,
                        "seconds": p.film_seconds, "spent": p.spent, "cover": cover, "progress": p.progress})
        return out


@app.post("/api/projects", status_code=201)
def create(body: Create):
    check_engines(body.engines)
    for options, value, what in ((catalog.STYLES, body.style, "style"), (catalog.PACES, body.pace, "pace"),
                                 (catalog.TONES, body.tone, "tone"), (catalog.AUDIENCES, body.audience, "audience"),
                                 (catalog.VIEWS, body.view, "point of view"), (catalog.CAPTIONS, body.caption_style, "caption style")):
        known(options, value, what)
    check_keys(body.engines)
    voice = body.engines["voice"]
    narrator = body.narrator if body.narrator in catalog.NARRATORS[voice] else catalog.default_narrator(voice)
    before = project(body.cast_from) if body.cast_from else None
    p = Project(id=new_id(), **{**body.model_dump(exclude={"approve", "cast_from"}), "narrator": narrator, "idea": body.idea.strip()},
                limit=body.approve)
    if before:
        p.dir.mkdir(parents=True, exist_ok=True)
        for c in before.characters:
            portrait = c.take("portrait")
            again = Character(name=c.name, look=c.look, noun=c.noun, kind=c.kind, voice=c.voice)
            if portrait:
                for f in filter(None, (before.dir / portrait.file, made_by_claude(before, portrait))):
                    shutil.copyfile(f, p.dir / f.name)
                again.takes = [portrait.model_copy(update={"cost": 0.0})]
                again.choose(again.takes[0])
            p.characters.append(again)
    store.add(p)
    studio.start(p, studio.build)
    return view(p)


@app.get("/api/projects/{pid}")
def get_project(pid: str):
    return view(project(pid))


class ProjectPatch(BaseModel):
    title: str | None = Field(None, max_length=80)
    captions: bool | None = None
    caption_style: Literal["classic", "bold"] | None = None
    music: bool | None = None
    sounds: bool | None = None
    mood: str | None = None  # one mood for the whole film
    voice_speed: float | None = Field(None, ge=0.7, le=1.3)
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
    if body.voice_speed not in (None, p.voice_speed):
        scripted(p)
    with store.lock:
        speed = p.voice_speed if body.voice_speed is None else body.voice_speed
        if (narrator, chosen["voice"], speed) != (p.narrator, p.engines["voice"], p.voice_speed):
            for s in p.scenes:
                s.chosen.pop("voice", None)
        p.voice_speed = speed
        p.engines, p.narrator = dict(chosen), narrator
        for k in ("title", "captions", "caption_style", "music", "sounds", "mood"):
            if getattr(body, k) is not None:
                setattr(p, k, getattr(body, k))
        if body.mood is not None:
            for c in p.chapters:
                c.mood = body.mood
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
        p.limit = round(p.spent + amount, 5)


@app.post("/api/projects/{pid}/build")
def build(pid: str, body: Approve):
    p = project(pid)
    idle(p)
    check_keys(p.engines)
    approve(p, body.approve)
    # Pressing the button on a reviewed script, or on anything already under way, means carry on to the film.
    approved = p.status == "review" or any(s.takes for s in p.scenes)
    if not studio.start(p, lambda p, stop: studio.build(p, stop, approved)):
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
    camera: str | None = None
    atmosphere: str | None = None
    ambience: str | None = None
    characters: list[str] | None = None


@app.patch("/api/projects/{pid}/scenes/{sid}")
def patch_scene(pid: str, sid: str, body: ScenePatch):
    p = project(pid)
    idle(p)
    s = scene(p, sid)
    if body.camera:
        known(catalog.CAMERAS, body.camera, "camera move")
    if body.atmosphere is not None:
        known(catalog.ATMOSPHERES, body.atmosphere, "atmosphere")
    if body.ambience is not None:
        known(catalog.AMBIENCES, body.ambience, "background sound")
    if body.characters is not None:
        names = {c.name for c in p.characters}
        body.characters = [c for c in body.characters if c in names]
        if set(body.characters) == {c.name for c in p.cast(s)}:
            body.characters = None  # the same people, perhaps in another order
    # What each change makes out of date.
    stale = {"narration": ["voice"], "visual": ["image", "clip"], "characters": ["image", "clip"], "motion": ["clip"],
             "camera": ["clip"], "atmosphere": ["clip"], "ambience": []}
    with store.lock:
        for field, kinds in stale.items():
            value = getattr(body, field)
            if value is None or value == getattr(s, field):
                continue
            clip = s.take("clip")
            if field == "motion" and made_by_claude(p, s.take("image")):
                kinds = ["image", "clip"]  # Claude's drawing includes the acting
            elif clip and field == "motion" and clip.engine == "motion":
                kinds = []  # camera moves don't read this text
            elif clip and field == "atmosphere" and clip.engine not in ("motion", "claude-motion"):
                kinds = []  # AI video doesn't use this
            setattr(s, field, value)
            if field == "characters":
                s.cast_fixed = True
            for k in kinds:
                s.chosen.pop(k, None)
            p.outdated = True
        store.save(p)
    return view(p)


class NewScene(BaseModel):
    after: str


@app.post("/api/projects/{pid}/scenes", status_code=201)
def add_scene(pid: str, body: NewScene):
    p = project(pid)
    idle(p)
    scripted(p)
    before = scene(p, body.after)
    if len(p.scenes) >= catalog.MAX_SCENES:
        raise HTTPException(409, "This film has as many scenes as it can hold.")
    fresh = Scene(id=new_id(), narration="", visual=before.visual, characters=list(before.characters), place=before.place,
                  chapter=before.chapter, ambience=before.ambience, atmosphere=before.atmosphere)
    with store.lock:
        p.scenes.insert(p.scenes.index(before) + 1, fresh)
        p.outdated = True
        store.save(p)
    return {**view(p), "added": fresh.id}


class Move(BaseModel):
    by: Literal[-1, 1]


@app.post("/api/projects/{pid}/scenes/{sid}/move")
def move_scene(pid: str, sid: str, body: Move):
    p = project(pid)
    idle(p)
    scripted(p)
    s = scene(p, sid)
    i = p.scenes.index(s)
    if not 0 <= i + body.by < len(p.scenes):
        raise HTTPException(409, "It is already at the end.")
    with store.lock:
        other = p.scenes[i + body.by]
        p.scenes[i], p.scenes[i + body.by] = other, s
        s.chapter, other.chapter = other.chapter, s.chapter  # chapters stay in order
        p.outdated = True
        store.save(p)
    return view(p)


@app.delete("/api/projects/{pid}/scenes/{sid}")
def delete_scene(pid: str, sid: str):
    p = project(pid)
    idle(p)
    scripted(p)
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
    note: str = Field("", max_length=500)  # what should change


def check_retake(p: Project, kind: str, engine: str) -> None:
    group = catalog.GROUPS[{"clip": "video"}.get(kind, kind)]
    known(group, engine, "engine")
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
    if body.kind == "portrait":
        raise HTTPException(422, "Portraits belong to characters.")
    check_retake(p, body.kind, body.engine)
    key = catalog.GROUPS["video" if body.kind == "clip" else body.kind][body.engine].get("key")
    if key and not config.has_key(key):
        raise HTTPException(409, f"Add your {config.KEYS[key]['label']} key in Settings first.")
    if body.kind == "clip" and not s.take("image"):
        raise HTTPException(409, "This scene needs a picture first.")
    approve(p, body.approve)
    if not studio.start(p, studio.retake(s, body.kind, body.engine, body.note)):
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


class PlaceIn(BaseModel):
    look: str = Field(min_length=3, max_length=600)


@app.patch("/api/projects/{pid}/places/{index}")
def patch_place(pid: str, index: int, body: PlaceIn):
    p = project(pid)
    idle(p)
    if not 0 <= index < len(p.places):
        raise HTTPException(404, "That place no longer exists.")
    with store.lock:
        p.places[index].look = body.look
        store.save(p)
    return view(p)


# ---------------------------------------------------------------- cast

def character(p: Project, cid: str) -> Character:
    c = next((c for c in p.characters if c.id == cid), None)
    if not c:
        raise HTTPException(404, "That character no longer exists.")
    return c


class CharacterIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    look: str = Field(min_length=3, max_length=600)
    noun: str = Field("", max_length=40)
    kind: Literal["", "man", "woman", "child"] = ""
    voice: str = ""
    redraw: bool = False  # also draw their scenes again


def clean(p: Project, body: CharacterIn, own: Character | None = None) -> CharacterIn:
    body.name = body.name.strip()
    if ":" in body.name or not body.name:
        raise HTTPException(422, "A name can't be empty or contain a colon.")
    if any(c is not own and c.name.casefold() == body.name.casefold() for c in p.characters):
        raise HTTPException(409, "Two characters can't share a name.")
    if body.voice:
        known(catalog.NARRATORS[p.engines["voice"]], body.voice, "voice")
    return body


def recordings(p: Project) -> list:
    return [recording(p, s) for s in p.scenes]


def rerecord(p: Project, before: list) -> None:
    """A change to the cast can change who speaks a line, in any scene. Drop the recordings that no longer fit."""
    for s, old in zip(p.scenes, before):
        if recording(p, s) != old:
            s.chosen.pop("voice", None)
            p.outdated = True


@app.post("/api/projects/{pid}/cast", status_code=201)
def add_character(pid: str, body: CharacterIn):
    p = project(pid)
    idle(p)
    clean(p, body)
    if len(p.characters) >= 10:
        raise HTTPException(409, "Ten characters is the most a film can have.")
    with store.lock:
        before = recordings(p)
        p.characters.append(Character(**body.model_dump(exclude={"redraw"})))
        rerecord(p, before)
        store.save(p)
    return view(p)


@app.patch("/api/projects/{pid}/cast/{cid}")
def patch_character(pid: str, cid: str, body: CharacterIn):
    p = project(pid)
    idle(p)
    c = character(p, cid)
    clean(p, body, c)
    with store.lock:
        mine = [s for s in p.scenes if c in p.cast(s)]
        before, old = recordings(p), c.name
        if body.look != c.look:
            c.chosen.pop("portrait", None)
        c.name, c.look, c.noun, c.kind, c.voice = body.name, body.look, body.noun, body.kind, body.voice
        if old != c.name:  # follow the new name everywhere the story uses it
            word = re.compile(rf"\b{re.escape(old)}\b")
            speaks = re.compile(rf"^(\s*){re.escape(old)}(?=\s*:)", re.MULTILINE | re.IGNORECASE)
            for s in p.scenes:
                s.characters = [c.name if x.casefold() == old.casefold() else x for x in s.characters]
                s.visual, s.motion = word.sub(lambda _: c.name, s.visual), word.sub(lambda _: c.name, s.motion)
                s.narration = word.sub(lambda _: c.name, speaks.sub(lambda m: m[1] + c.name, s.narration))
        rerecord(p, before)
        if body.redraw:
            for s in mine:
                s.chosen.pop("image", None)
                s.chosen.pop("clip", None)
                p.outdated = True
        store.save(p)
    return view(p)


@app.delete("/api/projects/{pid}/cast/{cid}")
def delete_character(pid: str, cid: str):
    p = project(pid)
    idle(p)
    c = character(p, cid)
    with store.lock:
        before = recordings(p)
        p.characters.remove(c)
        rerecord(p, before)
        for s in p.scenes:
            s.characters = [x for x in s.characters if x != c.name]
        store.save(p)
    return view(p)


class Portrait(Approve):
    engine: str
    note: str = Field("", max_length=500)


@app.post("/api/projects/{pid}/cast/{cid}/portrait")
def draw_portrait(pid: str, cid: str, body: Portrait):
    p = project(pid)
    idle(p)
    c = character(p, cid)
    known(catalog.IMAGES, body.engine, "engine")
    if body.engine == "backdrop":
        raise HTTPException(422, "Built-in backdrops cannot draw characters.")
    key = catalog.IMAGES[body.engine].get("key")
    if key and not config.has_key(key):
        raise HTTPException(409, f"Add your {config.KEYS[key]['label']} key in Settings first.")
    approve(p, body.approve)
    if not studio.start(p, studio.redraw(c, body.engine, body.note)):
        raise HTTPException(409, "This film is already being made.")
    return view(p)


@app.post("/api/projects/{pid}/cast/{cid}/choose")
def choose_portrait(pid: str, cid: str, body: Choose):
    p = project(pid)
    idle(p)
    c = character(p, cid)
    t = next((t for t in c.takes if t.id == body.take), None)
    if not t:
        raise HTTPException(404, "That portrait no longer exists.")
    with store.lock:
        c.choose(t)
        store.save(p)
    return view(p)


# ---------------------------------------------------------------- files

@app.get("/api/projects/{pid}/captions.srt")
def captions_file(pid: str):
    p = project(pid)
    title = re.sub(r"[^\w \-]", "", p.title, flags=re.ASCII).strip() or "film"
    saved = (p.dir / p.film).with_suffix(".srt") if p.film else None
    text = saved.read_text(encoding="utf-8") if saved and saved.exists() else film.srt(p)
    return PlainTextResponse(text, headers={"Content-Disposition": f'attachment; filename="{title}.srt"'})


@app.get("/media/{pid}/{name}")
def media_file(pid: str, name: str, download: bool = False):
    p = project(pid)
    path = p.dir / name
    if not re.fullmatch(r"(image|clip|voice|film|portrait)-[0-9a-f]{12}\.(jpg|mp4|wav)", name) or not path.is_file():
        raise HTTPException(404, "File not found.")
    if download:
        title = re.sub(r"[^\w \-]", "", p.title).strip() or "film"
        return FileResponse(path, filename=f"{title}{path.suffix}")
    return FileResponse(path, headers={"Cache-Control": "private, max-age=31536000, immutable"})


app.mount("/fonts", StaticFiles(directory=config.PACKAGE / "fonts"), name="fonts")
app.mount("/", StaticFiles(directory=config.PACKAGE / "static", html=True), name="static")
