"""The crew: separate Claude agents that make, inspect, repair and compare each part of a film, run by plain code.

Makers write programs. Inspectors only ever see pictures and measurements, never the program or who made it, and
answer a fixed list of named faults. Every fault goes into a ledger. The repair artist fixes a few at a time while a
list of what already works is protected. A judge then compares old and new in both orders without knowing which is
which, and only a clear win replaces the best version so far. When repairs stop helping, the crew tries a different
approach, and in the end starts afresh with what it learned. Every step is written to the project's crew log.
"""
from __future__ import annotations

import hashlib
import json
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

from . import claude, config
from .engines import EngineError
from .render3d import SceneError

ROLES = {
    "writer": "Story writer", "designer": "Character designer", "builder": "Set builder", "director": "Director and animator",
    "composer": "Composer", "sounds": "Sound designer", "face": "Face inspector", "design": "Design inspector", "set": "Set inspector",
    "shots": "Shot inspector", "music": "Music inspector", "artist": "Art director", "look": "Style inspector", "repair": "Repair artist", "judge": "Judge", "checks": "Automatic checks", "lead": "Crew lead",
}
MAKER = {"character": "designer", "place": "builder", "scene": "director", "music": "composer", "sounds": "sounds", "look": "artist"}

# How thorough the crew is. The catalog knows what each level costs.
CARE = {
    "quick": {"label": "Quick", "blurb": "One draft, one inspection, one repair, and a second one if the first made something else worse",
              "drafts": {}, "rounds": 1, "judges": 1, "fork": False, "rebuild": False},
    "careful": {"label": "Careful", "blurb": "Two character designs to choose from, repairs until the inspectors are happy, a new approach if stuck",
                "drafts": {"character": 2}, "rounds": 3, "judges": 2, "fork": True, "rebuild": False},
    "best": {"label": "Perfectionist", "blurb": "Two drafts of everything, more repairs, and a fresh start when that is what it takes",
             "drafts": {"character": 2, "place": 2, "scene": 2, "music": 2}, "rounds": 5, "judges": 2, "fork": True, "rebuild": True},
}

# What inspectors look for: fault -> the question they answer. Each has its own specialist and its own pictures.
FAULTS = {
    "face": {
        "eyes_wrong": "An eye bulges, sinks, points the wrong way, shows a white ring all round the iris, or has dark bags or rings under it",
        "eyes_dull": "An eye has no clear highlight, or looks blank, dead or staring",
        "eyes_small": "The eyes are too small, too high or too far apart to be appealing",
        "smile_menacing": "The smile is so wide, toothy, sharp-cornered or gaping that it looks menacing",
        "teeth_wrong": "Teeth show as a grid, in two rows, too long, or cut through the lips",
        "mouth_broken": "The mouth is torn, floating, off the skin, too low, or shows a dark hole where a tongue or teeth belong",
        "brows_wrong": "Brows look painted on, angry without reason, floating, or are missing where a person needs them",
        "nose_wrong": "The nose or muzzle is misshapen, blocks the mouth, or does not grow naturally out of the face",
        "hair_over_face": "Hair, a hat or an ear covers an eye or the mouth, or skin shows through hair",
        "expression_flat": "Two of the shown feelings cannot be told apart, or cheeks and lids stay still in the smile",
        "unsettling": "Something else in this face would unsettle a child",
    },
    "design": {
        "not_as_described": "A detail that the description names is missing or wrong",
        "weak_silhouette": "The outline alone would not tell this character from others",
        "proportions_off": "Head, body, legs or hands are out of proportion for the design type",
        "parts_loose": "Something floats, is missing, or cuts through something else",
        "joints_broken": "A limb tears, pinches or bends at the wrong place while moving or sitting",
        "surface_poor": "A surface is lumpy, stretched, flat or the wrong material",
        "clothes_wrong": "Clothes, shoes, hat or props do not wrap the body, or skin pokes through",
        "colors_weak": "The colors clash, are muddy, or too many compete",
        "too_plain": "The character looks basic: it lacks the secondary shapes and small details of a finished film",
        "wrong_family": "It does not fit the design type, or the cast member shown next to it",
    },
    "set": {
        "not_as_described": "Something the description names is missing or wrong",
        "stage_blocked": "The middle of the stage is not clear, or not level enough to act on",
        "floats_or_sinks": "An object floats, sinks into the ground or cuts through another",
        "edges_empty": "The set ends in an empty edge or a bare horizon",
        "foreground_dull": "There is no depth: near, middle and far layers are missing",
        "sizes_disagree": "Doors, furniture or plants have the wrong size next to each other",
        "light_poor": "The light is flat, muddy, burnt out or does not suit the mood",
        "too_plain": "The place looks basic: it lacks wear, clutter and small stories",
        "colors_weak": "The palette is random or characters would not stand out against it",
    },
    "shots": {
        "story_unclear": "Without sound, a viewer would not understand what happens",
        "speaker_hidden": "Whoever speaks or feels something is not clearly seen",
        "badly_framed": "Someone important is cut off, blocked, tiny or lost at the edge",
        "action_wrong": "A pose, walk or gesture does not match the words, or looks stiff or broken",
        "bodies_collide": "Characters or props pass through each other, the floor or furniture",
        "feeling_missing": "The feeling of the moment does not show in faces and bodies",
        "hands_wrong": "A held or touched thing is not in the hand",
        "shots_same": "The shots repeat the same size and angle, or cut without reason",
        "faces_unappealing": "A face looks unpleasant or lifeless from this camera",
        "empty_frame": "Large parts of a shot are empty or nothing leads the eye",
    },
    "music": {
        "mood_wrong": "Key, tempo or instruments do not suit the story or its turning points",
        "no_theme": "There is no short melody that a listener could hum, or it never returns",
        "too_busy": "Too many notes play while people speak",
        "monotone": "Bars repeat without change in dynamics, harmony or instruments",
        "notes_clash": "Notes clash with the harmony without resolving",
        "ending_weak": "The music stops instead of ending",
    },
    "look": {
        "not_as_described": "The pictures do not show the world that was described",
        "materials_unclear": "You cannot tell at a glance what things are made of",
        "face_unsettling": "With these eyes, sizes and materials a face looks creepy, blank or hard",
        "blends_together": "Characters do not stand out from the set, or everything is the same material",
        "worlds_apart": "Characters and set look as if they came from two different films",
        "proportions_off": "Heads, features, legs or ears are too big or too small for this kind of figure",
        "finish_wrong": "Outlines, texture, blur, contrast or color are too strong, too weak or fight each other",
        "looks_cheap": "It looks like an unfinished computer model and not like a finished film",
    },
}
INSPECTORS = {"character": ["face", "design"], "place": ["set"], "scene": ["shots"], "music": ["music"], "sounds": [], "look": ["look"]}
ANGLES = {
    "character": "Go for the most appealing and memorable design you can think of that is not the obvious one: another silhouette, other proportions, another signature detail. Keep every detail the description names.",
    "place": "Take a different route from the obvious one: another landmark, another layout, another time of day that suits the mood.",
    "scene": "Take a different route from the obvious one: other shots, another way to stage it, one surprising but fitting detail.",
    "music": "Take a different route from the obvious one: another rhythm, other lead instruments, another shape of melody.",
    "look": "Take a different route from the obvious one: another base type, other materials for characters and world, bolder proportions.",
}

CODE = {"type": "object", "additionalProperties": False, "required": ["plan", "code"], "properties": {"plan": {"type": "string"}, "code": {"type": "string"}}}


def _faults_schema(who: str) -> dict:
    return {"type": "object", "additionalProperties": False, "required": ["faults", "good"], "properties": {
        "faults": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["fault", "where", "seen", "severity", "change"], "properties": {
            "fault": {"type": "string", "enum": [*FAULTS[who], "other"]}, "where": {"type": "string"}, "seen": {"type": "string"},
            "severity": {"type": "integer", "enum": [1, 2, 3]}, "change": {"type": "string"}}}},
        "good": {"type": "array", "items": {"type": "string"}}}}


SCHEMAS = {who: _faults_schema(who) for who in FAULTS}
VERIFY = {"type": "object", "additionalProperties": False, "required": ["problems", "broken"], "properties": {
    "problems": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["number", "now", "gone"], "properties": {
        "number": {"type": "integer"}, "now": {"type": "string"}, "gone": {"type": "boolean"}}}},
    "broken": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["where", "seen", "change"], "properties": {
        "where": {"type": "string"}, "seen": {"type": "string"}, "change": {"type": "string"}}}}}}
PICK = {"type": "object", "additionalProperties": False, "required": ["reason", "better"], "properties": {
    "reason": {"type": "string"}, "better": {"type": "string", "enum": ["first", "second", "same"]}}}

INSPECT = """You are the {role} of an animated film studio. You are strict, precise and independent. You did not make this work and you do not know who did. \
You see pictures, measurements and what was asked for.

Go through every fault on the list below, one at a time, looking at the relevant pictures for each. Report a fault only if you can point to where it shows. Do not report \
taste, or things that are merely different from what you would have done. A clean result is a perfectly good answer.

{faults}

For each fault you find: where it shows (which picture, which part), what exactly you see, a severity, and the change that would fix it in terms of shapes, sizes, colors, timing or \
camera. Severity 3: a viewer would notice at once or be put off. 2: it clearly lowers the quality. 1: a small blemish.
good: two to six specific things that already work and must not be lost.

{standard}"""

STANDARD = {
    "face": """The standard: the face of a lovable lead in a finished animated feature. Large glossy eyes low on the face with big dark pupils and one clear highlight, a small friendly mouth close \
under the nose, soft round shapes. A smile lifts the cheeks and lower lids. When teeth show, it is one smooth upper row, or two rounded fangs or front teeth on a creature. With the design types plush, \
felt and picture book, small black button eyes are right, and are not a fault. Mouths that speak may be open. The feelings sad and angry are meant to show.""",
    "design": "The standard: a character ready for the lead in a finished animated feature of the named design type, recognisable by its outline and true to its description.",
    "set": "The standard: a set from a finished animated feature of the named design type. Soft focus in the distance is intended.",
    "shots": "The standard: a scene from a finished animated feature. The pictures of one shot follow each other in time. The measured facts are reliable: report each fault they name.",
    "look": "The standard: the look of a finished animated feature or a prize-winning animated short made in exactly this way. You judge the design type, not the characters' clothes or the layout of the set, which are only examples.",
    "music": "The standard: the score of a finished animated short. You read the notes, with measurements made from the played recording.",
}

FIX = """This is the best version so far:
{code}

The inspectors found these problems, worst first:
{issues}

Fix exactly these, each at its cause. Keep everything else as it is, and protect in particular what already works:
{good}

Reply with the plan (one line per problem: the cause and the change) and the complete corrected program."""


@dataclass
class Shown:
    """What a version looks like to people who may not see its program."""
    pictures: list[tuple[str, bytes]] = field(default_factory=list)  # what it shows, jpg
    faults: list[str] = field(default_factory=list)  # measured, certain
    facts: list[str] = field(default_factory=list)  # measured, neutral
    text: str = ""

    def blocks(self, only: str = "") -> list[dict]:
        out = []
        for name, data in self.pictures:
            if not only or only in name or len(self.pictures) == 1:
                out += [_text(name + ":"), claude.picture_block(data)]
        measured = [*self.faults, *self.facts]
        if self.text:
            out.append(_text(self.text))
        if measured:
            out.append(_text("Measured: " + "; ".join(measured) + "."))
        return out


@dataclass
class Version:
    code: str
    shown: Shown
    n: int = 1
    id: str = ""


@dataclass
class Issue:
    who: str
    fault: str
    where: str
    seen: str
    severity: int
    change: str
    state: str = "open"  # open, fixed, returned
    tries: int = 0

    def line(self) -> str:
        return f"{self.where}: {self.seen}" + (f" Suggested: {self.change}" if self.change else "") + (" (An earlier repair of this did not work, so use another way.)" if self.tries else "")


class Log:
    """What the crew did on one piece of work, for people to follow. One line of JSON per event."""
    _lock = threading.Lock()

    def __init__(self, folder: Path | None, work: str, kind: str) -> None:
        self.folder, self.work, self.kind, self.run = folder, work, kind, uuid.uuid4().hex[:8]

    def say(self, role: str, text: str, picture: bytes | None = None, code: str = "", **more) -> str:
        if not self.folder:
            return ""
        eid = uuid.uuid4().hex[:12]
        (self.folder / "crew").mkdir(parents=True, exist_ok=True)
        event = {"id": eid, "t": round(time.time(), 1), "run": self.run, "work": self.work, "kind": self.kind, "role": role, "who": ROLES.get(role, role), "text": text[:1200], **more}
        if picture:
            event["picture"] = f"crew/{eid}.jpg"
            config.put(self.folder / event["picture"], picture)
        if code:
            event["code"] = f"crew/{eid}.js"
            config.put(self.folder / event["code"], code)
        with self._lock, (self.folder / "crew" / "log.jsonl").open("a", encoding="utf-8") as f:
            f.write(json.dumps(event, ensure_ascii=False) + "\n")
        return eid


def read_log(folder: Path, work: str = "", last: int = 400) -> list[dict]:
    path = folder / "crew" / "log.jsonl"
    if not path.exists():
        return []
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if not work or e["work"] == work:
            out.append(e)
    return out[-last:]


# ---------------------------------------------------------------- what the crew learns

_lessons = threading.Lock()


def _lesson_file() -> Path:
    return config.DATA / "lessons.json"


def _read_lessons() -> dict:
    try:
        return json.loads(_lesson_file().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def learn(kind: str, issue: Issue) -> None:
    """A repair that worked. Seen twice on different work, it is told to every maker from then on."""
    with _lessons:
        book = _read_lessons()
        entry = book.setdefault(kind, {}).setdefault(issue.fault, {"count": 0, "how": ""})
        entry["count"] += 1
        entry["how"] = f"{issue.seen} What fixed it: {issue.change}"[:400]
        config.DATA.mkdir(parents=True, exist_ok=True)
        config.put(_lesson_file(), json.dumps(book, ensure_ascii=False, indent=1))


def lessons(kind: str, most: int = 6) -> list[str]:
    known = [x for x in _read_lessons().get(kind, {}).values() if x["count"] >= 2]
    return [x["how"] for x in sorted(known, key=lambda x: -x["count"])[:most]]


# ---------------------------------------------------------------- the work itself

def _text(text: str) -> dict:
    return {"type": "text", "text": text}


def program(d: dict) -> str:
    code = d["code"].strip()
    if code.startswith("```"):
        code = code.split("\n", 1)[1].rsplit("```", 1)[0]
    if "function" not in code:
        raise ValueError("no program")
    return code


def out_of_money(e: EngineError) -> bool:
    return "limit" in str(e)


@dataclass
class Result:
    code: str
    shown: Shown
    left: list[Issue]
    good: list[str]


class Work:
    """One piece of work: a character, a place, a scene or a score, from its brief to the best version of it."""

    def __init__(self, kind: str, what: str, system: str, content: list[dict], show, spend, cancelled, log: Log, care: str = "careful",
                 brief: str = "", start: str = "", parse=program, schema: dict | None = None) -> None:
        self.kind, self.what, self.content, self.show, self.spend, self.cancelled, self.log = kind, what, content, show, spend, cancelled, log
        self.care, self.brief, self.start, self.parse, self.schema = CARE.get(care, CARE["careful"]), brief, start, parse, schema or CODE
        self.system = [{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}]
        self.issues: list[Issue] = []
        self.good: list[str] = []
        self.seen: set[str] = set()
        self.count, self.guard = 0, threading.Lock()

    # -- the agents. Each call is a fresh conversation that only holds what that agent may know.

    def _ask(self, role: str, system, content, schema, check, held: float, effort: str):
        return claude.ask(system, content, schema, check, self.spend, held, f"{self.what} ({ROLES[role].lower()})", effort=effort)

    def write(self, extra: list[dict], role: str = "", held: float = .45) -> str:
        found = lessons(self.kind)
        told = [_text("What this studio has learned from earlier work:\n" + "\n".join(f"- {x}" for x in found))] if found else []
        return self._ask(role or MAKER[self.kind], self.system, [*self.content, *told, *extra], self.schema, self.parse, held, "high")

    def test(self, code: str, tries: int = 2, role: str = "") -> Version:
        """Run a program and measure it. What breaks or measures wrong goes back to its maker before anyone looks at it."""
        measured = False
        while True:
            if self.cancelled():
                raise EngineError("Stopped.")
            try:
                shown = self.show(code)
            except SceneError as e:
                if tries <= 0:
                    raise EngineError(f"Claude's program for {self.what} did not run ({e}). Try again.") from e
                tries -= 1
                self.log.say("checks", f"It does not run: {e}")
                code = self.write([_text(f"This program failed:\n{code}\n\nThe error: {e}\n\nReply with the complete corrected program.")], role, .3)
                continue
            if shown.faults and not measured and tries > 0:
                measured, tries = True, tries - 1
                self.log.say("checks", "Measured: " + "; ".join(shown.faults), _first(shown))
                again = self.write([_text(f"This program runs:\n{code}\n\nMeasuring its result found certain faults:\n" + "\n".join(f"- {x}" for x in shown.faults)
                                          + "\n\nCorrect their causes and change nothing else. Reply with the complete program.")], role, .3)
                try:
                    better = self.show(again)
                    if len(better.faults) <= len(shown.faults):
                        code, shown = again, better
                except SceneError:
                    pass  # the version that runs is still good
            with self.guard:
                self.count += 1
                n = self.count
            self.seen.add(_mark(code))
            v = Version(code, shown, n)
            v.id = self.log.say("lead", f"Version {n}", _first(shown), code, version=n)
            return v

    def inspect(self, v: Version) -> list[Issue]:
        """Independent specialists, each with their own list and pictures."""
        def one(who: str) -> tuple[str, dict]:
            names = "\n".join(f"- {k}: {q}" for k, q in FAULTS[who].items())
            system = INSPECT.format(role=ROLES[who].lower(), faults=names, standard=STANDARD[who])
            content = [_text("What was asked for:\n" + self.brief), *v.shown.blocks("face" if who == "face" else "")]
            return who, self._ask(who, system, content, SCHEMAS[who], _faults, .12, "high")
        out: list[Issue] = []
        with ThreadPoolExecutor(2) as pool:
            for who, found in pool.map(one, INSPECTORS[self.kind]):
                faults = [Issue(who, **f) for f in found["faults"]]
                self.log.say(who, "Nothing to report." if not faults else "\n".join(f"{('Small. ', '', 'Serious. ')[f.severity - 1]}{f.where}: {f.seen}" for f in faults), good=found["good"], faults=len(faults))
                out += faults
                self.good = [g for g in found["good"] if g not in self.good][:6] + self.good
        self.good = self.good[:10]
        return out

    def compare(self, old: Version, new: Version) -> str:
        """old, new or same. Asked in both orders, because a judge can favor whatever comes first."""
        system = ("You judge two versions of the same piece of work for an animated film. Decide which one an audience would find better made, more appealing and closer to what was asked for. "
                  "For characters, the more lovable one wins, and anything unsettling loses. Look at the pictures only for what they show; say same if there is no real difference.")

        def one(turned: bool) -> str:
            a, b = (new, old) if turned else (old, new)
            content = [_text("What was asked for:\n" + self.brief), _text("The first version:"), *a.shown.blocks(), _text("The second version:"), *b.shown.blocks(), _text("Which is better?")]
            got = self._ask("judge", system, content, PICK, lambda d: {"better": d["better"], "reason": str(d["reason"])}, .12, "medium")
            side = {"first": "new" if turned else "old", "second": "old" if turned else "new"}.get(got["better"], "same")
            self.log.say("judge", {"new": "The new version is better. ", "old": "The earlier version is better. ", "same": "No real difference. "}[side] + got["reason"])
            return side
        with ThreadPoolExecutor(2) as pool:
            votes = list(pool.map(one, [False, True][:self.care["judges"]]))
        return votes[0] if len(set(votes)) == 1 else "same"

    def verify(self, old: Version, new: Version, known: list[Issue]) -> tuple[list[tuple[bool, str]], list[Issue]]:
        """For each known problem: is it gone, and what is there now. Then what the repair itself made worse."""
        who = known[0].who if known else "judge"
        system = ("You check repairs for an animation studio. You see a piece of work before and after a repair. For each numbered problem first describe in one or two sentences what the after pictures "
                  "show at that place (now), then say whether the problem is gone: true only if you can see that it is. "
                  "broken: anything from the protected list that got clearly worse, and any new fault a viewer would notice, each with the change that would mend it. Empty if nothing.")
        listed = "\n".join(f"{i + 1}. {x.where}: {x.seen}" for i, x in enumerate(known))
        content = [_text("Before:"), *old.shown.blocks(), _text("After:"), *new.shown.blocks(),
                   _text(f"The problems:\n{listed}\n\nProtected:\n" + "\n".join(f"- {g}" for g in self.good))]

        def check(d: dict) -> tuple[list[tuple[bool, str]], list[Issue]]:
            told = {int(x["number"]): (bool(x["gone"]), str(x["now"]).strip()) for x in d["problems"]}
            return ([told.get(i + 1, (False, "")) for i in range(len(known))],
                    [Issue(who, "new", str(x["where"]).strip(), str(x["seen"]).strip(), 2, str(x["change"]).strip()) for x in d["broken"]][:5])
        found, broken = self._ask(who, system, content, VERIFY, check, .12, "medium")
        self.log.say("checks", f"{sum(gone for gone, _ in found)} of {len(known)} problems are gone." + "".join(f"\nNew: {x.where}: {x.seen}" for x in broken))
        return found, broken

    # -- the loop

    def drafts(self) -> Version:
        n = 1 if self.start else self.care["drafts"].get(self.kind, 1)

        def one(i: int) -> Version | EngineError:
            extra = [_text(ANGLES[self.kind])] if i else []
            try:
                return self.test(self.write(extra))
            except EngineError as e:
                return e
        if self.start:
            return self.test(self.start)
        with ThreadPoolExecutor(n) as pool:
            made = list(pool.map(one, range(n)))
        good = [x for x in made if isinstance(x, Version)]
        if not good:
            raise made[0]
        if len(good) == 1:
            return good[0]
        pick = good[1] if self.compare(good[0], good[1]) == "new" else good[0]
        self.log.say("lead", f"Going on with version {pick.n}.", version=pick.n)
        return pick

    def open(self, least: int = 2) -> list[Issue]:
        return sorted((x for x in self.issues if x.state != "fixed" and x.severity >= least), key=lambda x: (-x.severity, x.tries))

    def run(self) -> Result:
        best = self.drafts()
        try:
            best = self._improve(best)
        except EngineError as e:
            if self.cancelled() or (e.fatal and not out_of_money(e)):
                raise
            self.log.say("lead", f"Stopped improving: {e} The best version so far is kept.")
        left = self.open()
        self.log.say("lead", f"Finished with version {best.n}." + (f" {len(left)} known problem{'s' * (len(left) != 1)} left for you to decide on." if left else " No serious problems left."),
                     version=best.n, final=True, left=[x.line() for x in left])
        return Result(best.code, best.shown, left, self.good)

    def _improve(self, best: Version) -> Version:
        if not INSPECTORS[self.kind]:
            return best
        self.issues = self.inspect(best)
        lost, forked, fresh, rounds, extra = 0, False, False, self.care["rounds"], True
        while rounds > 0:
            rounds -= 1
            targets = self.open()[:4]
            if not targets or self.cancelled():
                break
            if lost >= 2:
                if self.care["fork"] and not forked:
                    forked, lost = True, 0
                    self.log.say("lead", "Repairs are not helping, so the crew tries a different approach to the same parts.")
                    ask = [_text(f"This is the best version so far:\n{best.code}\n\nSeveral repairs did not solve these problems:\n" + "\n".join(f"- {x.line()}" for x in targets)
                                 + "\n\nRebuild the parts concerned in a fundamentally different way: other shapes, another construction, another arrangement. Name the approach in the plan. "
                                   "Keep the rest. Reply with the complete program.")]
                elif self.care["rebuild"] and not fresh:
                    fresh, lost = True, 0
                    self.log.say("lead", "Starting afresh from the brief, with what was learned.")
                    ask = [_text("An earlier attempt had these problems, so avoid them from the start:\n" + "\n".join(f"- {x.seen}" for x in targets[:5]))]
                else:
                    break
            else:
                ask = [_text(FIX.format(code=best.code, issues="\n".join(f"{i + 1}. {x.line()}" for i, x in enumerate(targets)), good="\n".join(f"- {g}" for g in self.good) or "- the overall design"))]
                for name, data in best.shown.pictures[:2]:
                    ask = [_text(name + ", as it is now:"), claude.picture_block(data), *ask]
            try:
                new = self.test(self.write(ask, "repair"), 1, "repair")
            except EngineError as e:
                if e.fatal or out_of_money(e) or self.cancelled():
                    raise
                lost += 1
                for x in targets:
                    x.tries += 1
                continue
            known = targets + [x for x in self.open(1) if x not in targets]
            found, broken = self.verify(best, new, known)
            verdict = self.compare(best, new)
            # The judge weighs gains against losses. Only without a clear winner does a new weakness count as a veto.
            if verdict == "old" or not any(gone for gone, _ in found[:len(targets)]) or (verdict == "same" and (broken or len(new.shown.faults) > len(best.shown.faults))):
                lost += 1
                for x in targets:
                    x.tries += 1
                self.log.say("lead", f"Version {new.n} is not better, so version {best.n} stays.", version=best.n)
                continue
            for i, (x, (gone, now)) in enumerate(zip(known, found)):
                if gone:
                    x.state = "fixed"
                    if i < len(targets):
                        learn(self.kind, x)
                else:
                    x.seen, x.tries = now or x.seen, x.tries + (i < len(targets))
            self.issues += broken
            if broken and extra and not rounds:
                rounds, extra = 1, False
                self.log.say("lead", "One more repair, for what the last one made worse.")
            best, lost = new, 0
            self.log.say("lead", f"Version {new.n} is now the best.", version=new.n)
            if self.care["rounds"] > 1:
                known = {(x.who, x.fault): x for x in self.issues}
                for x in self.inspect(best):  # new faults, and old ones that came back
                    had = known.get((x.who, x.fault))
                    if had:
                        had.state, had.seen, had.where, had.change, had.severity = "returned" if had.state == "fixed" else "open", x.seen, x.where, x.change, x.severity
                    else:
                        self.issues.append(x)
        return best


def _first(shown: Shown) -> bytes | None:
    return shown.pictures[0][1] if shown.pictures else None


def _mark(code: str) -> str:
    return hashlib.sha256("".join(code.split()).encode()).hexdigest()


def _faults(d: dict) -> dict:
    out = [{k: (int(f[k]) if k == "severity" else str(f[k]).strip()) for k in ("fault", "where", "seen", "severity", "change")} for f in d["faults"]]
    return {"faults": sorted(out, key=lambda f: -f["severity"])[:8], "good": [str(x) for x in d["good"]][:6]}
