"""Turns a project into a film: script, voices, pictures, clips, final cut.

Every step only makes what is missing, so continuing after an error, a restart
or an edit never pays for the same thing twice.
"""
from __future__ import annotations

import math
import random
import threading
import traceback
from concurrent.futures import ThreadPoolExecutor
from typing import Callable

from . import catalog, engines, film, motion
from .engines import Cancelled, EngineError
from .store import Project, Scene, Store, Take, new_id

# How much of the progress bar each step takes.
STEPS = [("script", 0.0, .08), ("voice", .08, .2), ("image", .2, .6), ("clip", .6, .88), ("film", .88, 1.0)]


class Spend:
    """Money used by one project. Refuses anything beyond the agreed limit."""

    def __init__(self, store: Store, p: Project) -> None:
        self.store, self.p = store, p

    def reserve(self, amount: float) -> None:
        with self.store.lock:
            if self.p.spent + amount > self.p.limit + 1e-6:
                raise EngineError(f"Stopped before going over your ${self.p.limit:.2f} limit. "
                                  "Continue to approve more.", fatal=True)
            self.p.spent = round(self.p.spent + amount, 5)
            self.store.save(self.p)

    def adjust(self, amount: float) -> None:
        with self.store.lock:
            self.p.spent = round(max(0.0, self.p.spent + amount), 5)
            self.store.save(self.p)


def quote(p: Project) -> dict:
    """What finishing this project would still cost."""
    if not p.scenes:
        return catalog.estimate_new(p.engines, p.length)
    likely = 0.0
    for s in p.scenes:
        needed = film.clip_seconds(p, s) if s.take("voice") else len(s.narration) / catalog.CHARS_PER_SECOND + 1.9
        if not s.take("voice"):
            likely += catalog.voice_cost(p.engines["voice"], s.narration)
        if not s.take("image"):
            likely += catalog.image_cost(p.engines["image"])
        if not s.take("clip"):
            likely += catalog.video_cost(p.engines["video"], needed)
    return {"likely": round(likely, 4), "limit": math.ceil(likely * 1.3 * 100) / 100}


def quote_retake(p: Project, s: Scene, kind: str, engine: str) -> float:
    if kind == "image":
        return catalog.image_cost(engine)
    if kind == "voice":
        return catalog.voice_cost(engine, s.narration)
    return catalog.video_cost(engine, film.clip_seconds(p, s))


class Studio:
    def __init__(self, store: Store) -> None:
        self.store = store
        self.pool = ThreadPoolExecutor(3, thread_name_prefix="project")
        self.busy: dict[str, threading.Event] = {}

    # -- jobs

    def start(self, p: Project, job: Callable[[Project, Callable[[], bool]], str]) -> bool:
        """Run a job for a project. Returns False if it already has one."""
        with self.store.lock:
            if p.id in self.busy:
                return False
            stop = self.busy[p.id] = threading.Event()
            before = p.status
            p.status, p.error, p.progress, p.step = "queued", "", 0.0, "Waiting to start"
            self.store.save(p)
        self.pool.submit(self._run, p, job, stop, before)
        return True

    def _run(self, p: Project, job, stop: threading.Event, before: str) -> None:
        status, error = "error", ""
        try:
            with self.store.lock:
                p.status = "running"
            status = job(p, stop.is_set) or before
        except Cancelled:
            status = "ready" if p.film else "cancelled"
        except EngineError as e:
            status, error = "error", str(e)
        except Exception as e:  # keep the server alive, tell the person what broke
            traceback.print_exc()
            status, error = "error", f"Something went wrong: {e}"[:400]
        with self.store.lock:
            if status == "error" and p.film:
                status = "ready"  # the previous film is still watchable
            p.status, p.error, p.step = status, error, ""
            for s in p.scenes:
                s.status = ""
            self.busy.pop(p.id, None)
            if self.store.get(p.id):
                self.store.save(p)

    def cancel(self, p: Project) -> None:
        with self.store.lock:
            if p.id in self.busy:
                self.busy[p.id].set()

    def _step(self, p: Project, name: str, label: str, done: float) -> None:
        _, a, b = next(x for x in STEPS if x[0] == name)
        with self.store.lock:
            p.step, p.progress = label, round(a + (b - a) * done, 3)
            self.store.save(p)

    # -- making things

    def make(self, p: Project, s: Scene, kind: str, engine: str, cancelled) -> Take:
        """Generate one take and select it."""
        spend, tid = Spend(self.store, p), new_id()
        index = p.scenes.index(s)
        seed = random.randrange(2 ** 31)
        p.dir.mkdir(parents=True, exist_ok=True)
        dest = p.dir / f"{kind}-{tid}.{ {'image': 'jpg', 'clip': 'mp4', 'voice': 'wav'}[kind] }"
        take = Take(id=tid, kind=kind, engine=engine, file=dest.name)
        if kind == "voice":
            take.duration = engines.voice(engine, p, s, dest, spend, cancelled)
            take.cost = catalog.voice_cost(engine, s.narration)
            if not dest.exists():
                take.file = ""
        elif kind == "image":
            engines.IMAGE[engine](p, s, dest, seed, spend, cancelled, self._reference(p, s))
            take.cost = catalog.image_cost(engine)
        else:
            picture = s.take("image")
            if not picture:
                raise EngineError("This scene needs a picture first.")
            take.source = picture.id
            needed = film.clip_seconds(p, s)
            if engine == "motion":
                motion.render(p.dir / picture.file, dest, needed, p.size, index, s.atmosphere, seed, cancelled)
                if cancelled():
                    raise Cancelled
                take.duration = needed
            else:
                take.duration = engines.clip_fal(engine, p, s, p.dir / picture.file, dest, needed, spend, cancelled)
                take.cost = catalog.video_cost(engine, needed)
        with self.store.lock:
            s.takes.append(take)
            s.choose(take)
            p.outdated = True
            self.store.save(p)
        return take

    def _reference(self, p: Project, s: Scene):
        """The first finished picture that shares a character with this scene."""
        for other in p.scenes:
            t = other.take("image")
            if other is not s and t and t.engine != "backdrop" and set(other.characters) & set(s.characters):
                return p.dir / t.file
        return None

    def _warn(self, p: Project, text: str) -> None:
        with self.store.lock:
            if text not in p.warnings:
                p.warnings.append(text)

    def _each(self, p: Project, name: str, label: str, scenes: list[Scene], work, workers: int, cancelled) -> None:
        """Run `work` over scenes. Lets the others finish if one fails, then raises the first failure."""
        if not scenes:
            return
        total, done, failures, halt = len(scenes), 0, [], threading.Event()
        self._step(p, name, f"{label} (0 of {total})", 0)

        def one(s: Scene) -> None:
            nonlocal done
            if cancelled() or halt.is_set():
                return
            s.status = label
            try:
                work(s)
            except Cancelled:
                return
            except Exception as e:
                if not isinstance(e, EngineError):
                    traceback.print_exc()
                if getattr(e, "fatal", False):
                    halt.set()
                failures.append((p.scenes.index(s), e))
            finally:
                s.status = ""
            with self.store.lock:
                done += 1
                self._step(p, name, f"{label} ({done} of {total})", done / total)

        with ThreadPoolExecutor(workers) as pool:
            list(pool.map(one, scenes))
        if cancelled():
            raise Cancelled
        if failures:
            i, e = min(failures, key=lambda f: (not getattr(f[1], "fatal", False), f[0]))
            raise e if getattr(e, "fatal", False) else EngineError(f"Scene {i + 1}: {e}")

    # -- jobs that the server starts

    def build(self, p: Project, cancelled) -> str:
        p.warnings = []
        if not p.scenes:
            self._step(p, "script", "Writing the script", .2)
            try:
                script = engines.WRITE[p.engines["writer"]](p, Spend(self.store, p), cancelled)
            except EngineError as e:
                if p.engines["writer"] != "pollinations-text":
                    raise
                if not p.verbatim:
                    raise EngineError(f"{e}. You can wait, use another writer, or paste a whole story "
                                      "and turn on \"Narrate my exact words\".") from e
                # Their own words need no writer, only picture descriptions.
                script = engines.write_basic(p)
                self._warn(p, f"{e}. Pictures were described from your own words instead.")
            with self.store.lock:
                p.title, p.mood, p.characters = script.title.strip()[:80], script.mood, script.characters
                p.scenes = [Scene(id=new_id(), **s.model_dump()) for s in script.scenes]
                self.store.save(p)
            if p.review:
                return "review"
        if cancelled():
            raise Cancelled

        use = p.engines
        self._each(p, "voice", "Recording the narration", [s for s in p.scenes if not s.take("voice")],
                   lambda s: self.make(p, s, "voice", use["voice"], cancelled),
                   3 if use["voice"] == "elevenlabs" else 1, cancelled)

        def picture(s: Scene) -> None:
            try:
                self.make(p, s, "image", use["image"], cancelled)
            except EngineError as e:
                # Never animate a stand-in with a paid engine.
                if use["image"] != "pollinations" or use["video"] != "motion":
                    raise
                self.make(p, s, "image", "backdrop", cancelled).note = str(e)
                self._warn(p, f"Scene {p.scenes.index(s) + 1} uses a built-in backdrop. {e}.")

        todo = [s for s in p.scenes if not s.take("image")]
        if use["image"] == "nano-banana":  # draw the cast once before the scenes that must match it
            first = next((s for s in todo if s.characters and not self._reference(p, s)), None)
            if first:
                self._each(p, "image", "Drawing the characters", [first], picture, 1, cancelled)
                todo.remove(first)
        self._each(p, "image", "Painting the scenes", todo, picture, 1 if use["image"] == "pollinations" else 3, cancelled)

        def clip(s: Scene) -> None:
            engine = use["video"]
            old = s.take("clip")
            if old:  # only here because a free clip no longer fits its narration
                engine = "motion"
            try:
                self.make(p, s, "clip", engine, cancelled)
            except EngineError as e:
                if e.fatal or engine == "motion":
                    raise
                self.make(p, s, "clip", "motion", cancelled).note = str(e)
                self._warn(p, f"Scene {p.scenes.index(s) + 1} uses camera moves instead of AI video: {e}")

        def needs_clip(s: Scene) -> bool:
            c = s.take("clip")
            return not c or (c.engine == "motion" and abs(c.duration - film.clip_seconds(p, s)) > .1)

        self._each(p, "clip", "Bringing scenes to life", [s for s in p.scenes if needs_clip(s)], clip,
                   2 if use["video"] == "motion" else 4, cancelled)

        self._step(p, "film", "Cutting the film together", .2)
        name, seconds = film.assemble(p)
        with self.store.lock:
            old, p.film, p.film_seconds = p.film, name, round(seconds, 2)
            p.outdated, p.progress = False, 1.0
            self.store.save(p)
        if old:
            try:
                (p.dir / old).unlink(missing_ok=True)
            except OSError:
                pass  # Windows refuses while the old film is still open in a player
        return "ready"

    def retake(self, s: Scene, kind: str, engine: str):
        def job(p: Project, cancelled) -> str:
            label = {"image": "Painting a new picture", "clip": "Making a new clip", "voice": "Recording a new take"}[kind]
            s.status = label
            self._step(p, "image", label, .5)
            self.make(p, s, kind, engine, cancelled)
            return ""  # back to whatever the project was before
        return job
