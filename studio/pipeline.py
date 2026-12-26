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

from . import blender, catalog, composer, drawing, engines, film, motion, theatre, tools, writing
from .engines import Cancelled, EngineError
from .render3d import RenderError
from .store import Character, Holder, Place, Project, Scene, Score, Store, Take, new_id

# How much of the progress bar each step takes.
STEPS = [("script", 0.0, .06), ("cast", .06, .2), ("place", .2, .3), ("voice", .3, .34), ("image", .34, .62), ("music", .62, .66), ("clip", .66, .9), ("film", .9, 1.0)]


class Spend:
    """Money used by one project. Refuses anything beyond the agreed limit."""

    def __init__(self, store: Store, p: Project) -> None:
        self.store, self.p, self.total = store, p, 0.0

    def reserve(self, amount: float) -> None:
        with self.store.lock:
            if self.p.spent + amount > self.p.limit + 1e-6:
                raise EngineError(f"Stopped before going over your ${self.p.limit:.2f} limit. "
                                  "Continue to approve more.", fatal=True)
            self.p.spent = round(self.p.spent + amount, 5)
            self.total += amount
            self.store.save(self.p)

    def adjust(self, amount: float) -> None:
        with self.store.lock:
            self.p.spent = round(max(0.0, self.p.spent + amount), 5)
            self.total += amount
            self.store.save(self.p)


# The engines where Claude makes everything itself, and the module that does it.
CREWS = {"claude-3d": theatre, "claude-art": drawing}


def made_by_claude(p: Project, take: Take | None):
    """The file behind a take that Claude built, whichever way."""
    return theatre.saved(p, take) or drawing.saved(p, take)


def missing_portraits(p: Project) -> list[Character]:
    """Characters who still need a portrait. Only engines that can use one get them automatically."""
    engine = p.engines["image"]
    if not catalog.keeps_characters(engine):
        return []
    crew = CREWS.get(engine)
    # Not for characters whose scenes are all drawn already (older films, or a finished one).
    waiting = [s for s in p.scenes if not s.take("image")]
    return [c for c in p.characters if not (crew.saved(p, c.take("portrait")) if crew else c.take("portrait")) and (not p.written or any(c in p.cast(s) for s in waiting))]


def missing_places(p: Project) -> list[Place]:
    """The sets that Claude still has to build, for scenes that are not made yet."""
    if p.engines["image"] != "claude-3d":
        return []
    needed = [theatre.place_of(p, s) for s in p.scenes if not s.take("image")]
    return [x for x in p.places if any(x is n for n in needed) and not theatre.saved(p, x.take("set"))]


def needs_score(p: Project) -> bool:
    return p.music and p.engines["image"] == "claude-3d" and p.engines["writer"] == "claude" and not p.score.take("score")


def needs_look(p: Project) -> bool:
    return p.engines["image"] == "claude-3d" and p.design == "own" and not p.look.model


def needs_clip(p: Project, s: Scene) -> bool:
    c = s.take("clip")
    if c and s.locked:
        return False
    if c and c.engine == "claude-motion" and c.made_from:  # anything it is made from may have changed
        return c.made_from != theatre.stamp(p, s)
    return not c or (c.engine in ("motion", "claude-motion") and abs(c.duration - film.clip_seconds(p, s)) > .1)


def quote(p: Project) -> dict:
    """What finishing this project would still cost, and roughly how long it takes."""
    e = p.engines
    if not p.written:
        n, seconds = writing.shape(p)
        return catalog.estimate_new(e, n, seconds, p.care, draw_minutes(p, n * (seconds + film.FADE)), needs_look(p))
    likely, pictures, seconds, drawing_time = 0.0, 0, 0.0, 0.0
    for s in p.scenes:
        needed = film.clip_seconds(p, s)
        seconds += needed
        if not s.take("voice"):
            likely += catalog.voice_cost(e["voice"], engines.spoken(p, s.narration))
        if not s.take("image"):
            likely += catalog.crew_cost(e["image"], "flat", p.care)
            pictures += 1
        if needs_clip(p, s):
            drawing_time += draw_minutes(p, needed) or catalog.clip_minutes(e, needed)
            if not s.take("clip"):
                likely += clip_cost(p, s, e["video"])
    portraits, places = len(missing_portraits(p)), 0
    likely += portraits * catalog.crew_cost(e["image"], "portrait", p.care)
    if "place" in catalog.IMAGES[e["image"]]:
        places = len({s.place or s.id for s in p.scenes if not s.take("image") and not CREWS[e["image"]].has_place(p, s)})
        likely += places * catalog.crew_cost(e["image"], "place", p.care)
    likely += (catalog.SCORE_COST * needs_score(p) + catalog.LOOK_COST * needs_look(p)) * catalog.CARE[p.care]
    crew = catalog.CARE[p.care] if e["image"] == "claude-3d" else 1
    minutes = ((pictures + portraits + places * (e["image"] == "claude-3d")) * catalog.IMAGES[e["image"]].get("minutes", .08) * crew
               + drawing_time + .3 + seconds / 60 * .7)
    return {"likely": round(likely, 4), "limit": math.ceil(likely * 1.3 * 100) / 100, "minutes": round(minutes, 1)}


def draw_minutes(p: Project, seconds: float) -> float | None:
    """How long drawing 3D clips takes on this computer. None for films made another way."""
    if p.engines["image"] != "claude-3d":
        return None
    if p.renderer == "film":
        return blender.minutes(seconds, p.size, p.quality)
    known = tools.speed("quick")  # seconds for each second of film and million pixels
    return seconds * known * p.size[0] * p.size[1] / 1e6 / 60 if known else catalog.clip_minutes(p.engines, seconds)


def clip_cost(p: Project, s: Scene, engine: str, fresh: bool = False) -> float:
    if engine == "claude-motion":
        picture = s.take("image")
        drawn = made_by_claude(p, picture) if picture else catalog.IMAGES[p.engines["image"]].get("puppets")
        if drawn or (not fresh and drawing.plan_for(p, s)):
            return 0.0  # its animation exists, and only needs rendering
    return catalog.video_cost(engine, film.clip_seconds(p, s))


def quote_retake(p: Project, s: Scene, kind: str, engine: str) -> float:
    if kind == "image":
        place = catalog.crew_cost(engine, "place", p.care) if "place" in catalog.IMAGES[engine] else 0.0
        return catalog.crew_cost(engine, "flat", p.care) + (0.0 if not place or CREWS[engine].has_place(p, s) else place)
    if kind == "voice":
        return catalog.voice_cost(engine, engines.spoken(p, s.narration))
    return clip_cost(p, s, engine, fresh=True)


class Studio:
    def __init__(self, store: Store) -> None:
        self.store = store
        self.pool = ThreadPoolExecutor(3, thread_name_prefix="project")
        self.busy: dict[str, threading.Event] = {}

    # -- jobs

    def start(self, p: Project, job: Callable[[Project, Callable[[], bool]], str], whole: bool = False) -> bool:
        """Run a job for a project. Returns False if it already has one. `whole`: the job makes the film, not one part of it."""
        with self.store.lock:
            if p.id in self.busy:
                return False
            stop = self.busy[p.id] = threading.Event()
            before = p.status
            p.status, p.error, p.progress, p.step = "queued", "", 0.0, "Waiting to start"
            self.store.save(p)
        self.pool.submit(self._run, p, job, stop, before, whole)
        return True

    def _run(self, p: Project, job, stop: threading.Event, before: str, whole: bool) -> None:
        status, error = "error", ""
        try:
            with self.store.lock:
                p.status = "running"
            status = job(p, stop.is_set) or before
        except Cancelled:
            status = "ready" if p.film else "cancelled" if whole else before
        except EngineError as e:
            status, error = "error", str(e)
        except Exception as e:  # keep the server alive, tell the person what broke
            traceback.print_exc()
            status, error = "error", f"Something went wrong: {e}"[:400]
        with self.store.lock:
            if status == "error" and (p.film or not whole):
                status = "ready" if p.film else before  # what was there before is still good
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
            p.detail = ""
            p.step, p.progress = label, round(a + (b - a) * done, 3)
            self.store.save(p)

    # -- making things

    def make(self, p: Project, s: Scene, kind: str, engine: str, cancelled, note: str = "", fresh: bool = False) -> Take:
        """Generate one take of a scene and select it. `fresh` means don't reuse an earlier animation plan."""
        spend, tid = Spend(self.store, p), new_id()
        index = p.scenes.index(s)
        retake = any(t.kind == kind for t in s.takes)
        seed = random.randrange(2 ** 31) if retake else (p.seed + index) % 2 ** 31  # retakes must differ
        p.dir.mkdir(parents=True, exist_ok=True)
        if s.locked:
            raise EngineError(f"Scene {index + 1} is locked. Unlock it to change it.")
        dest = p.dir / f"{kind}-{tid}.{ {'image': 'jpg', 'clip': 'mp4', 'voice': 'wav'}[kind] }"
        take = Take(id=tid, kind=kind, engine=engine, file=dest.name)
        if kind == "voice":
            take.duration, take.segments = engines.voice(engine, p, s, dest, spend, cancelled)
            take.cost = catalog.voice_cost(engine, engines.spoken(p, s.narration))
            if not dest.exists():
                take.file = ""
        elif kind == "image":
            if engine == "claude-3d":
                place = theatre.place_of(p, s)
                if not theatre.saved(p, place.take("set")):
                    self.construct(p, place, cancelled)
                theatre.scene(p, s, take, spend, cancelled, note)
                take.made_from = ""
                take.cost = round(spend.total, 5)
            elif engine in CREWS:
                CREWS[engine].scene(p, s, dest, spend, cancelled, note)
                if cancelled():
                    raise Cancelled
                take.cost = round(spend.total, 5)
            else:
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
            elif engine == "claude-motion":
                if theatre.saved(p, picture):
                    theatre.animate(p, s, dest, needed, cancelled, lambda done: self._inside(p, done))
                    take.made_from = theatre.stamp(p, s)
                    take.note = f"Film renderer, {blender.QUALITY[p.quality]['label'].lower()} quality" if p.renderer == "film" else "Quick renderer"
                else:
                    drawing.animate(p, s, p.dir / picture.file, dest, needed, seed, spend, cancelled, fresh)
                if cancelled():
                    raise Cancelled
                take.duration, take.cost = needed, round(spend.total, 5)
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
        self._unlocked(c, c.name)
        take = self._blank(p, "portrait", engine)
        dest, spend = p.dir / take.file, Spend(self.store, p)
        if engine == "claude-3d":
            theatre.portrait(p, c, take, spend, cancelled, note)
        elif engine in CREWS:
            CREWS[engine].portrait(p, c, dest, spend, cancelled, note)
        else:
            engines.portrait(engine, p, c, dest, random.randrange(2 ** 31), spend, cancelled, note)
        if cancelled():
            raise Cancelled
        take.cost = round(spend.total if engine in CREWS else catalog.portrait_cost(engine), 5)
        return self._keep(p, c, take)

    def construct(self, p: Project, place: Place, cancelled, note: str = "") -> Take:
        """Have Claude build a set."""
        self._unlocked(place, place.name)
        take, spend = self._blank(p, "set", "claude-3d"), Spend(self.store, p)
        theatre.build_place(p, place, take, spend, cancelled, note)
        take.cost = round(spend.total, 5)
        return self._keep(p, place, take)

    def imagine(self, p: Project, cancelled, note: str = "") -> Take:
        """Have Claude design what the film's world is made of."""
        self._unlocked(p.look, "The design type")
        take, spend = self._blank(p, "design", "claude-3d"), Spend(self.store, p)
        theatre.imagine(p, take, spend, cancelled, note)
        take.cost = round(spend.total, 5)
        return self._keep(p, p.look, take)

    def compose(self, p: Project, cancelled, note: str = "") -> Take:
        """Have Claude write the music."""
        self._unlocked(p.score, "The music")
        take, spend = self._blank(p, "score", "claude"), Spend(self.store, p)
        composer.compose(p, take, spend, cancelled, note)
        take.cost = round(spend.total, 5)
        return self._keep(p, p.score, take)

    def by_hand(self, p: Project, holder: Holder, code: str, cancelled) -> Take:
        """A version from code that a person wrote or edited."""
        self._unlocked(holder, getattr(holder, "name", "This part"))
        take = self._blank(p, holder.model_kind, "claude" if isinstance(holder, Score) else "claude-3d")
        take.by_hand, take.tweaks, take.brief = True, dict(holder.tweaks), holder.model.brief if holder.model else ""
        if isinstance(holder, Score):
            composer.own_score(p, code, take)
        else:
            theatre.own_code(p, holder, code, take, cancelled)
        if cancelled():
            raise Cancelled
        return self._keep(p, holder, take)

    def _unlocked(self, holder: Holder, name: str) -> None:
        if holder.locked:
            raise EngineError(f"{name} is locked. Unlock it to change it.")

    def _blank(self, p: Project, kind: str, engine: str) -> Take:
        p.dir.mkdir(parents=True, exist_ok=True)
        tid = new_id()
        return Take(id=tid, kind=kind, engine=engine, file=f"{kind}-{tid}.{'wav' if kind == 'score' else 'jpg'}")

    def _keep(self, p: Project, holder: Holder, take: Take) -> Take:
        with self.store.lock:
            holder.takes.append(take)
            holder.choose(take)
            p.outdated = p.outdated or bool(p.film)
            self.store.save(p)
        return take

    def _inside(self, p: Project, done: float) -> None:
        """How far one long render is, shown next to the step."""
        with self.store.lock:
            p.detail = f"{round(done * 100)}% of this scene"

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
        if use["image"] == "claude-3d":
            theatre.prepare(lambda text: self._step(p, "cast", text, 0))
            if p.renderer == "film":
                self.fetch_blender(p, cancelled)
        if needs_look(p):
            self._step(p, "cast", "Designing the look", .03)
            self.imagine(p, cancelled)
        # One at a time, so each portrait can follow the art style of the one before.
        self._each(p, "cast", "Drawing the cast", missing_portraits(p),
                   lambda c: self.draw(p, c, use["image"], cancelled), 1, cancelled)
        self._each(p, "place", "Building the places", missing_places(p), lambda x: self.construct(p, x, cancelled), 2, cancelled)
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
        workers = 1 if use["image"] == "pollinations" else 2 if use["image"] == "claude-3d" else 4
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
        self._each(p, "image", "Directing the scenes" if use["image"] == "claude-3d" else "Painting the scenes", todo, picture, workers, cancelled)

        if needs_score(p):
            self._step(p, "music", "Composing the music", .2)
            try:
                self.compose(p, cancelled)
            except EngineError as e:
                if e.fatal or cancelled():
                    raise
                self._warn(p, f"The studio's own background music is used, because Claude's score did not work out: {e}")

        def clip(s: Scene) -> None:
            engine = use["video"]
            old = s.take("clip")
            if old and theatre.saved(p, s.take("image")):
                engine = "claude-motion"  # drawn again on this computer, because something in it changed
            elif old:  # only here because a clip rendered on this computer no longer fits its narration
                engine = old.engine if made_by_claude(p, s.take("image")) or drawing.plan_for(p, s) else "motion"
            try:
                self.make(p, s, "clip", engine, cancelled)
            except EngineError as e:
                if e.fatal or engine == "motion":
                    raise
                self.make(p, s, "clip", "motion", cancelled).note = str(e)
                self._warn(p, f"Scene {p.scenes.index(s) + 1} uses camera moves instead of AI video: {e}")

        self._each(p, "clip", "Bringing scenes to life", [s for s in p.scenes if needs_clip(p, s)], clip,
                   1 if use["image"] == "claude-3d" else 2 if use["video"] in ("motion", "claude-motion") else 4, cancelled)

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

    def fetch_blender(self, p: Project, cancelled) -> None:
        """The film renderer is a free download of about 400 MB, once."""
        if blender.find():
            return
        def report(done: float) -> None:
            self._step(p, "cast", f"Downloading Blender, the free film renderer ({round(done * 100)}% of 400 MB, once)", done * .1)
        report(0)
        try:
            blender.install(report, cancelled)
        except RenderError as e:
            if cancelled():
                raise Cancelled from e
            raise EngineError(str(e), fatal=True) from e

    def change(self, label: str, work):
        """A job for one part of a project: a new version, a slider, or someone's own code."""
        def job(p: Project, cancelled) -> str:
            self._step(p, "image", label, .3)
            theatre.prepare(lambda text: self._step(p, "image", text, .1))
            work(p, cancelled)
            with self.store.lock:
                p.outdated = p.outdated or bool(p.film)
            return ""
        return job

    def retake(self, s: Scene, kind: str, engine: str, note: str = ""):
        def job(p: Project, cancelled) -> str:
            label = {"image": "Painting a new picture", "clip": "Making a new clip", "voice": "Recording a new take"}[kind]
            s.status = label
            self._step(p, "image", label, .5)
            if engine == "claude-3d" or theatre.saved(p, s.take("image")):
                theatre.prepare(lambda text: self._step(p, "image", text, .1))
            self.make(p, s, kind, engine, cancelled, note, fresh=True)
            return ""  # back to whatever the project was before
        return job

    def redraw(self, c: Character, engine: str, note: str = ""):
        def job(p: Project, cancelled) -> str:
            self._step(p, "image", f"Drawing {c.name}", .5)
            if engine == "claude-3d":
                theatre.prepare(lambda text: self._step(p, "image", text, .1))
            self.draw(p, c, engine, cancelled, note)
            return ""
        return job
