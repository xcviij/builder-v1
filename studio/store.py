"""Projects on disk: one folder each, with project.json next to its media."""
from __future__ import annotations

import json
import os
import re
import shutil
import threading
import time
import uuid
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from . import config

Kind = Literal["image", "clip", "voice"]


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


class Scene(BaseModel):
    id: str
    narration: str
    visual: str
    motion: str = ""
    atmosphere: str = "none"
    characters: list[str] = Field(default_factory=list)
    takes: list[Take] = Field(default_factory=list)
    chosen: dict[str, str] = Field(default_factory=dict)  # kind -> take id
    status: str = ""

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


class Character(BaseModel):
    name: str
    look: str


class Project(BaseModel):
    id: str
    idea: str
    verbatim: bool = False
    title: str = "Untitled"
    style: str = "storybook"
    aspect: Literal["landscape", "portrait"] = "landscape"
    length: int = 30
    engines: dict[str, str]
    narrator: str = ""
    captions: bool = True
    music: bool = True
    review: bool = False
    mood: str = "calm"
    characters: list[Character] = Field(default_factory=list)
    scenes: list[Scene] = Field(default_factory=list)
    status: str = "queued"  # queued running review ready error cancelled
    step: str = ""
    progress: float = 0.0
    error: str = ""
    warnings: list[str] = Field(default_factory=list)
    limit: float = 0.0
    spent: float = 0.0
    film: str = ""
    film_seconds: float = 0.0
    outdated: bool = False
    created: float = Field(default_factory=time.time)

    @property
    def size(self) -> tuple[int, int]:
        return (1280, 720) if self.aspect == "landscape" else (720, 1280)

    @property
    def dir(self) -> Path:
        return config.DATA / "projects" / self.id


def new_id() -> str:
    return uuid.uuid4().hex[:12]


class Store:
    """In-memory projects, written through to disk. `lock` guards every mutation."""

    def __init__(self) -> None:
        self.lock = threading.RLock()
        self.projects: dict[str, Project] = {}

    def load(self) -> None:
        for f in (config.DATA / "projects").glob("*/project.json"):
            try:
                p = Project.model_validate_json(f.read_text())
            except ValueError as e:
                print(f"Skipping unreadable project {f}: {e}")
                continue
            if p.status in ("queued", "running"):
                p.status, p.step = "error", ""
                p.error = "The studio was closed while this was being made. Continue to pick up where it stopped."
            for s in p.scenes:
                s.status = ""
            self.projects[p.id] = p

    def save(self, p: Project) -> None:
        with self.lock:
            p.dir.mkdir(parents=True, exist_ok=True)
            tmp = p.dir / "project.tmp"
            tmp.write_text(json.dumps(p.model_dump(), ensure_ascii=False, indent=1), encoding="utf-8")
            os.replace(tmp, p.dir / "project.json")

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
