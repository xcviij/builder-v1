"""Projects on disk: one folder each, with project.json next to its media."""
from __future__ import annotations

import hashlib
import json
import random
import re
import shutil
import threading
import time
import uuid
from pathlib import Path
from typing import ClassVar, Literal

from pydantic import BaseModel, Field

from . import config

Kind = Literal["image", "clip", "voice", "portrait", "set", "score", "design"]


class Take(BaseModel):
    """One generated attempt. Old takes are kept so they can be compared."""
    id: str
    kind: Kind
    engine: str
    file: str
    cost: float = 0.0
    duration: float = 0.0
    note: str = ""
    source: str = ""  # for clips: the image take it was made from
    segments: list[tuple[float, float, str]] = Field(default_factory=list)  # for voices: start, length, words
    tweaks: dict[str, float | str] = Field(default_factory=dict)  # sliders and colors someone changed by hand
    brief: str = ""  # a fingerprint of the description it was made from
    made_from: str = ""  # a fingerprint of the parts it was rendered from
    issues: list[str] = Field(default_factory=list)  # what the crew knows is still not right
    good: list[str] = Field(default_factory=list)  # what the crew found works well
    by_hand: bool = False
    created: float = Field(default_factory=time.time)


class Holder(BaseModel):
    """Anything that collects versions: a scene, a character, a place or the music."""
    model_kind: ClassVar[str] = "image"  # the kind of version that a program and sliders belong to
    takes: list[Take] = Field(default_factory=list)
    chosen: dict[str, str] = Field(default_factory=dict)  # kind -> take id
    locked: bool = False  # nothing changes it until it is unlocked

    @property
    def model(self) -> Take | None:
        return self.take(self.model_kind)

    @property
    def tweaks(self) -> dict:
        return self.model.tweaks if self.model else {}

    def take(self, kind: str) -> Take | None:
        tid = self.chosen.get(kind)
        return next((t for t in self.takes if t.id == tid and t.kind == kind), None)

    def choose(self, take: Take) -> None:
        self.chosen[take.kind] = take.id
        if take.kind == "image":  # a clip belongs to the picture it was made from
            clip = next((t for t in reversed(self.takes) if t.kind == "clip" and t.source == take.id), None)
            if clip:
                self.chosen["clip"] = clip.id
            else:
                self.chosen.pop("clip", None)


class Scene(Holder):
    id: str
    narration: str
    visual: str
    motion: str = ""
    atmosphere: str = "none"
    characters: list[str] = Field(default_factory=list)
    place: str = ""
    shot: str = ""
    camera: str = ""
    ambience: str = "none"
    cast_fixed: bool = False  # the person chose who is in it, so names in the text no longer add anyone
    chapter: int = 0
    status: str = ""


class Character(Holder):
    model_kind: ClassVar[str] = "portrait"
    id: str = Field(default_factory=lambda: new_id())
    name: str
    look: str
    noun: str = ""      # what a picture model should call them: "fox", "old man"
    kind: str = ""      # man, woman or child: guides the choice of voice
    voice: str = ""     # empty means pick one automatically


class Place(Holder):
    model_kind: ClassVar[str] = "set"
    id: str = Field(default_factory=lambda: new_id())
    name: str
    look: str


class Score(Holder):
    model_kind: ClassVar[str] = "score"
    id: str = "score"
    wish: str = ""  # what the music should be like, in the person's words


class Look(Holder):
    """A design type of the film's own."""
    model_kind: ClassVar[str] = "design"
    id: str = "look"
    wish: str = ""  # what it should be like, in the person's words


class Chapter(BaseModel):
    title: str = ""
    mood: str = "calm"
    summary: str = ""
    scenes: int = 1


class Project(BaseModel):
    id: str
    idea: str
    verbatim: bool = False
    title: str = "Untitled"
    style: str = "storybook"
    design: str = "film"  # what characters and places are made of, for 3D films. "own" uses `look`
    care: str = "careful"  # how thorough Claude's crew is
    renderer: Literal["quick", "film"] = "quick"  # quick draws in a browser, film uses Blender
    quality: Literal["draft", "good", "best"] = "good"
    aspect: Literal["landscape", "portrait"] = "landscape"
    length: int = 30
    engines: dict[str, str]
    narrator: str = ""
    captions: bool = True
    music: bool = True
    review: bool = False
    pace: str = "normal"
    tone: str = "auto"
    audience: str = "everyone"
    view: str = "narrator"
    notes: str = ""
    look_notes: str = ""
    voice_speed: float = 1.0
    caption_style: str = "classic"
    sounds: bool = True
    resolution: Literal[720, 1080] = 720
    seed: int = Field(default_factory=lambda: random.randrange(2 ** 31))
    mood: str = "calm"  # used when there are no chapters
    characters: list[Character] = Field(default_factory=list)
    places: list[Place] = Field(default_factory=list)
    score: Score = Field(default_factory=lambda: Score())
    look: Look = Field(default_factory=lambda: Look())
    levels: dict[str, float] = Field(default_factory=dict)  # voice, music, effects, places: 1 is normal
    chapters: list[Chapter] = Field(default_factory=list)
    planned: bool = False  # cast, places and chapters exist
    written: bool = False  # every scene exists
    scenes: list[Scene] = Field(default_factory=list)
    status: str = "queued"  # queued running review ready error cancelled
    step: str = ""
    detail: str = ""  # how far a long part of the step is
    progress: float = 0.0
    error: str = ""
    warnings: list[str] = Field(default_factory=list)
    limit: float = 0.0
    spent: float = 0.0
    film: str = ""
    film_seconds: float = 0.0
    outdated: bool = False
    created: float = Field(default_factory=time.time)
    demo: bool = False  # the example that comes with the studio

    @property
    def size(self) -> tuple[int, int]:
        long, short = self.resolution * 16 // 9, self.resolution
        return (long, short) if self.aspect == "landscape" else (short, long)

    def cast(self, s: Scene) -> list[Character]:
        """Who is in a scene: those listed, plus anyone its picture mentions by name."""
        listed = {n.casefold() for n in s.characters}
        return [c for c in self.characters if c.name.casefold() in listed
                or (not s.cast_fixed and re.search(rf"\b{re.escape(c.name)}\b", s.visual))]  # "Will", not "will"

    @property
    def dir(self) -> Path:
        return config.DATA / "projects" / self.id


def new_id() -> str:
    return uuid.uuid4().hex[:12]


FIRST = {"2260759c48e9266b", "c364d9816934a77c"}  # the first two examples, which were added without a note of their version


def _version(f: Path) -> str:
    """What a project file says, as a short code. It changes with every edit, but not with the way the file is written."""
    try:
        return hashlib.sha256(json.dumps(json.loads(f.read_text(encoding="utf-8")), sort_keys=True).encode()).hexdigest()[:16]
    except ValueError:
        return ""


class Store:
    """In-memory projects, written through to disk. `lock` guards every mutation."""

    def __init__(self) -> None:
        self.lock = threading.RLock()
        self.projects: dict[str, Project] = {}

    def load(self) -> None:
        for f in (config.DATA / "projects").glob("*/project.json"):
            try:
                p = Project.model_validate_json(f.read_text(encoding="utf-8"))
            except ValueError as e:
                print(f"Skipping unreadable project {f}: {e}")
                continue
            if p.status in ("queued", "running"):
                p.status, p.step = "error", ""
                p.error = "The studio was closed while this was being made. Continue to pick up where it stopped."
            if p.scenes and not p.chapters:  # made before chapters existed
                p.planned = p.written = True
            for s in p.scenes:
                s.status = ""
            self.projects[p.id] = p

    def example(self) -> None:
        """Put the example film among the projects, once. If it is deleted, it stays away. If the studio comes with a newer
        one, that takes its place, but only while nothing in it was changed."""
        source, mark = config.PACKAGE / "example", config.DATA / "example.txt"
        if not (source / "project.json").exists():
            return
        new, pid = _version(source / "project.json"), json.loads((source / "project.json").read_text(encoding="utf-8"))["id"]
        mine = config.DATA / "projects" / pid
        now = _version(mine / "project.json") if (mine / "project.json").exists() else None
        if mark.exists():
            had = re.search(r"Version (\w+)", mark.read_text(encoding="utf-8"))
            known = {had[1]} if had else FIRST
            if now == new or now not in known:  # it is up to date, deleted or changed
                return
        if now is None or mark.exists():
            shutil.copytree(source, mine, dirs_exist_ok=True, ignore=lambda folder, names: {"project.json"} & set(names))
            shutil.copy(source / "project.json", mine)  # last, so that a copy that was cut short is made again
        mark.write_text(f"The example film was added. Delete this file to get it back at the next start.\nVersion {new}\n", encoding="utf-8")

    def save(self, p: Project) -> None:
        with self.lock:
            p.dir.mkdir(parents=True, exist_ok=True)
            config.put(p.dir / "project.json", json.dumps(p.model_dump(), ensure_ascii=False, indent=1))

    def add(self, p: Project) -> None:
        with self.lock:
            self.projects[p.id] = p
            self.save(p)

    def get(self, pid: str) -> Project | None:
        return self.projects.get(pid)

    def delete(self, pid: str) -> None:
        with self.lock:
            p = self.projects.pop(pid)
            if re.fullmatch(r"[0-9a-f]{12}", p.id):
                shutil.rmtree(p.dir, ignore_errors=True)
