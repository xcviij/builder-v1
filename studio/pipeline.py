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

from . import catalog, engines, film, motion, writing
from .engines import Cancelled, EngineError
from .store import Character, Project, Scene, Store, Take, new_id

# How much of the progress bar each step takes.
STEPS = [("script", 0.0, .08), ("cast", .08, .14), ("voice", .14, .24), ("image", .24, .62), ("clip", .62, .86), ("film", .86, 1.0)]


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


def missing_portraits(p: Project) -> list[Character]:
    """Characters who still need a portrait. Only engines that can use one get them automatically."""
    if not catalog.IMAGES[p.engines["image"]].get("refs"):
        return []
    # Not for characters whose scenes are all drawn already (older films, or a finished one).
    waiting = [s for s in p.scenes if not s.take("image")]
    return [c for c in p.characters if not c.take("portrait") and (not p.written or any(c in p.cast(s) for s in waiting))]


def needs_clip(p: Project, s: Scene) -> bool:
    c = s.take("clip")
    return not c or (c.engine == "motion" and abs(c.duration - film.clip_seconds(p, s)) > .1)


def quote(p: Project) -> dict:
    """What finishing this project would still cost, and roughly how long it takes."""
    e = p.engines
    if not p.written:
        n, seconds = writing.shape(p)
        return catalog.estimate_new(e, n, seconds)
    likely, pictures, clips, seconds = 0.0, 0, 0, 0.0
    for s in p.scenes:
        needed = film.clip_seconds(p, s)
        seconds += needed
        if not s.take("voice"):
            likely += catalog.voice_cost(e["voice"], engines.spoken(p, s.narration))
        if not s.take("image"):
            likely += catalog.image_cost(e["image"])
            pictures += 1
        if needs_clip(p, s):
            clips += 1
            if not s.take("clip"):
                likely += catalog.video_cost(e["video"], needed)
    portraits = len(missing_portraits(p))
    likely += portraits * catalog.image_cost(e["image"])
    minutes = ((pictures + portraits) * catalog.IMAGES[e["image"]].get("minutes", .08)
               + clips * catalog.VIDEO[e["video"]].get("minutes", .5) + .3 + seconds / 60 * .7)
    return {"likely": round(likely, 4), "limit": math.ceil(likely * 1.3 * 100) / 100, "minutes": round(minutes, 1)}


def quote_retake(p: Project, s: Scene, kind: str, engine: str) -> float:
    if kind == "image":
        return catalog.image_cost(engine)
    if kind == "voice":
        return catalog.voice_cost(engine, engines.spoken(p, s.narration))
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

    def make(self, p: Project, s: Scene, kind: str, engine: str, cancelled, note: str = "") -> Take:
        """Generate one take of a scene and select it."""
        spend, tid = Spend(self.store, p), new_id()
        index = p.scenes.index(s)
        retake = any(t.kind == kind for t in s.takes)
        seed = random.randrange(2 ** 31) if retake else (p.seed + index) % 2 ** 31  # retakes must differ
        p.dir.mkdir(parents=True, exist_ok=True)
        dest = p.dir / f"{kind}-{tid}.{ {'image': 'jpg', 'clip': 'mp4', 'voice': 'wav'}[kind] }"
        take = Take(id=tid, kind=kind, engine=engine, file=dest.name)
        if kind == "voice":
            take.duration, take.segments = engines.voice(engine, p, s, dest, spend, cancelled)
            take.cost = catalog.voice_cost(engine, engines.spoken(p, s.narration))
            if not dest.exists():
                take.file = ""
        elif kind == "image":
            engines.picture(engine, p, s, dest, seed, spend, cancelled, note)
            take.cost = catalog.image_cost(engine)
        else:
            picture = s.take("image")
            if not picture:
                raise EngineError("This scene needs a picture first.")
            take.source = picture.id
            needed = film.clip_seconds(p, s)
            if engine == "motion":
                move = s.camera if s.camera in motion.MOVES else motion.ORDER[index % len(motion.ORDER)]
                deep = motion.render(p.dir / picture.file, dest, needed, p.size, move, s.atmosphere, seed, cancelled)
                if cancelled():
                    raise Cancelled
                take.duration = needed
                if not deep:
                    take.note = "Made without depth, because its model could not be downloaded."
            else:
                take.duration = engines.clip_fal(engine, p, s, p.dir / picture.file, dest, needed, spend, cancelled)
                take.cost = catalog.video_cost(engine, needed)
        with self.store.lock:
            s.takes.append(take)
            s.choose(take)
            p.outdated = True
            self.store.save(p)
        return take

    def draw(self, p: Project, c: Character, engine: str, cancelled, note: str = "") -> Take:
        """Generate a portrait: the reference that later pictures of this character follow."""
        tid = new_id()
        p.dir.mkdir(parents=True, exist_ok=True)
        dest = p.dir / f"portrait-{tid}.jpg"
        engines.portrait(engine, p, c, dest, random.randrange(2 ** 31), Spend(self.store, p), cancelled, note)
        take = Take(id=tid, kind="portrait", engine=engine, file=dest.name, cost=catalog.image_cost(engine))
        with self.store.lock:
            c.takes.append(take)
            c.choose(take)
            self.store.save(p)
        return take

    def _warn(self, p: Project, text: str) -> None:
        with self.store.lock:
            if text not in p.warnings:
                p.warnings.append(text)

    def _each(self, p: Project, name: str, label: str, scenes: list, work, workers: int, cancelled) -> None:
        """Run `work` over scenes. Lets the others finish if one fails, then raises the first failure."""
        if not scenes:
            return
        total, done, failures, halt = len(scenes), 0, [], threading.Event()
        self._step(p, name, f"{label} (0 of {total})", 0)

        def one(s) -> None:
            nonlocal done
            if cancelled() or halt.is_set():
                return
            if isinstance(s, Scene):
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
                failures.append((scenes.index(s), f"Scene {p.scenes.index(s) + 1}" if isinstance(s, Scene) else s.name, e))
            finally:
                if isinstance(s, Scene):
                    s.status = ""
            with self.store.lock:
                done += 1
                self._step(p, name, f"{label} ({done} of {total})", done / total)

        with ThreadPoolExecutor(workers) as pool:
            list(pool.map(one, scenes))
        if cancelled():
            raise Cancelled
        if failures:
            _, where, e = min(failures, key=lambda f: (not getattr(f[2], "fatal", False), f[0]))
            raise e if getattr(e, "fatal", False) else EngineError(f"{where}: {e}")

    # -- jobs that the server starts

    def _write(self, p: Project, cancelled) -> None:
        """Plan and write whatever is still missing. Each finished part is saved, so continuing never starts over."""
        spend, total = Spend(self.store, p), writing.shape(p)[0]
        if p.engines["writer"] == "basic":
            with self.store.lock:
                p.scenes = []
                writing.write_basic(p)
                self.store.save(p)
            return
        try:
            if not p.planned:
                self._step(p, "script", "Planning the story and its characters", .1)
                if len(p.idea) > writing.READABLE:
                    self._warn(p, "Your text is very long, so the characters and places were planned from its beginning and end. "
                                  "Check the cast.")
                writing.plan(p, spend, cancelled)
                self.store.save(p)
            while not p.written:
                if cancelled():
                    raise Cancelled
                self._step(p, "script", f"Writing the script ({len(p.scenes)} of {total} scenes)", .3 + .7 * len(p.scenes) / total)
                writing.write_next(p, spend, cancelled)
                self.store.save(p)
        except EngineError as e:
            if p.engines["writer"] != "pollinations-text":
                raise
            if not p.verbatim:
                raise EngineError(f"{e}. You can wait and continue, use another writer, or paste a whole story "
                                  "and turn on \"Narrate my exact words\".") from e
            # Their own words need no writer, only picture descriptions.
            with self.store.lock:
                writing.finish_as_basic(p)
                self._warn(p, f"{e}. Pictures were described from your own words instead, so check the scenes and "
                              "add your characters under Cast.")

    def build(self, p: Project, cancelled, approved: bool = False) -> str:
        p.warnings = []
        if not p.written:
            self._write(p, cancelled)
        if cancelled():
            raise Cancelled
        use = p.engines
        # One at a time, so each portrait can follow the art style of the one before.
        self._each(p, "cast", "Drawing the cast", missing_portraits(p),
                   lambda c: self.draw(p, c, use["image"], cancelled), 1, cancelled)
        if p.review and not approved:
            return "review"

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
        workers = 1 if use["image"] == "pollinations" else 4
        if catalog.IMAGES[use["image"]].get("refs"):
            # Draw each place once first, so its later scenes have something to match.
            drawn = {s.place for s in p.scenes if s.take("image")} | {""}
            first = []
            for s in todo:
                if s.place not in drawn:
                    drawn.add(s.place)
                    first.append(s)
            self._each(p, "image", "Painting each place", first, picture, workers, cancelled)
            todo = [s for s in todo if s not in first]
        self._each(p, "image", "Painting the scenes", todo, picture, workers, cancelled)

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

        self._each(p, "clip", "Bringing scenes to life", [s for s in p.scenes if needs_clip(p, s)], clip,
                   2 if use["video"] == "motion" else 4, cancelled)

        self._step(p, "film", "Cutting the film together", .05)
        name, seconds = film.assemble(p, lambda done: self._step(p, "film", "Cutting the film together", done))
        with self.store.lock:
            old, p.film, p.film_seconds = p.film, name, round(seconds, 2)
            p.outdated, p.progress = False, 1.0
            self.store.save(p)
        if old:
            try:
                (p.dir / old).unlink(missing_ok=True)
                (p.dir / old).with_suffix(".srt").unlink(missing_ok=True)
            except OSError:
                pass  # Windows refuses while the old film is still open in a player
        return "ready"

    def retake(self, s: Scene, kind: str, engine: str, note: str = ""):
        def job(p: Project, cancelled) -> str:
            label = {"image": "Painting a new picture", "clip": "Making a new clip", "voice": "Recording a new take"}[kind]
            s.status = label
            self._step(p, "image", label, .5)
            self.make(p, s, kind, engine, cancelled, note)
            return ""  # back to whatever the project was before
        return job

    def redraw(self, c: Character, engine: str, note: str = ""):
        def job(p: Project, cancelled) -> str:
            self._step(p, "image", f"Drawing {c.name}", .5)
            self.draw(p, c, engine, cancelled, note)
            return ""
        return job
