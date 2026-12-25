"""Tests of the crew's rules: what it fixes, what it refuses, when it changes course and when it stops.
Claude is played by functions, and a "program" is its own quality: function v7(){} looks like a 7."""
from __future__ import annotations

import re

import pytest

from studio import claude, config, crew
from studio.engines import EngineError
from studio.render3d import SceneError

BRIEF = [{"type": "text", "text": "a red fox"}]


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATA", tmp_path)


class Purse:
    def __init__(self, limit=99.0):
        self.left = limit

    def reserve(self, x):
        if x > self.left:
            raise EngineError("Stopped before going over your $1.00 limit. Continue to approve more.", fatal=True)

    def adjust(self, x):
        self.left -= .1


class Team:
    """Answers for every role. Makers hand in the next program of the list. Inspectors find a fault until a program is good enough."""

    def __init__(self, monkeypatch, makes, good=9, judge=None, broken=(), faults=None, purse=None, worse=()):
        self.makes, self.good, self.judge, self.broken, self.faults, self.calls = list(makes), good, judge, set(broken), faults or {}, []
        self.purse, self.worse = purse or Purse(), set(worse)
        monkeypatch.setattr(claude, "ask", self.ask)

    @staticmethod
    def number(content):
        return [int(x) for b in content for x in re.findall(r"looks like (\d+)", b.get("text", ""))]

    def ask(self, system, content, schema, check, spend, held, what, effort):
        role = re.search(r"\((.*?)\)$", what)[1]
        text = "\n".join(b.get("text", "") for b in content)
        self.calls.append((role, text))
        spend.reserve(held)
        spend.adjust(0)
        seen = self.number(content)
        if "inspector" in role and set(schema["required"]) == {"faults", "good"}:
            fault = {"fault": "eyes_dull", "where": "front view", "seen": "The eyes are dull.", "severity": 3, "change": "add a highlight"}
            return check({"faults": [] if seen[0] >= self.good or role != "face inspector" else [fault], "good": ["the big tail"]})
        if "inspector" in role:  # checking a repair: before, after
            worse = [{"where": "the paw", "seen": "The paw is gone.", "change": "bring it back"}] if seen[1] in self.worse else []
            return check({"problems": [{"number": 2, "now": f"The nose is a {seen[1]} now.", "gone": False}, {"number": 1, "now": f"The eyes look like a {seen[1]} now.", "gone": seen[1] >= self.good or seen[1] - seen[0] > 2}], "broken": worse})
        if role == "judge":
            a, b = seen
            return check({"reason": "", "better": self.judge(a, b) if self.judge else "first" if a > b else "second" if b > a else "same"})
        return check({"plan": "", "code": f"function v{self.makes.pop(0)}(){{}}"})

    def show(self, code):
        n = int(re.search(r"v(\d+)", code)[1])
        if n in self.broken:
            raise SceneError("x is not defined (line 3)")
        return crew.Shown([], self.faults.get(n, []), [f"looks like {n}"])

    def run(self, care="careful", kind="character", start="", stop=lambda: False, folder=None):
        work = crew.Work(kind, "Finn's model", "You make things.", BRIEF, self.show, self.purse, stop, crew.Log(folder, "character:1", kind), care, "a red fox", start)
        out = work.run()
        return int(re.search(r"v(\d+)", out.code)[1]), out

    def roles(self):
        return [r for r, _ in self.calls]


def test_two_designs_are_compared_and_the_better_one_is_repaired(monkeypatch):
    team = Team(monkeypatch, [3, 5, 9])
    best, out = team.run()
    assert best == 9 and out.left == [] and out.good == ["the big tail"]
    assert team.roles().count("character designer") == 2 and team.roles().count("repair artist") == 1
    repair = next(t for r, t in team.calls if r == "repair artist")
    assert "function v5" in repair and "The eyes are dull." in repair and "the big tail" in repair  # what to fix, and what to protect


def test_inspectors_and_judges_never_see_the_program(monkeypatch):
    team = Team(monkeypatch, [3, 5, 9])
    team.run()
    for role, text in team.calls:
        assert ("function" in text) == (role == "repair artist"), role


def test_a_worse_repair_is_thrown_away(monkeypatch):
    team = Team(monkeypatch, [5, 4, 2, 3, 1])
    best, out = team.run()
    assert best == 5 and [x.fault for x in out.left] == ["eyes_dull"]
    assert "another way" in [t for r, t in team.calls if r == "repair artist"][1]  # the second try knows that the first failed


def test_a_better_version_with_a_new_weakness_is_kept_and_repaired_once_more(monkeypatch):
    team = Team(monkeypatch, [3, 7, 9], worse={7})
    best, out = team.run("quick")  # normally one repair only
    assert best == 9 and out.left == []
    second = [t for r, t in team.calls if r == "repair artist"][1]
    assert "function v7" in second and "The paw is gone. Suggested: bring it back" in second
    team = Team(monkeypatch, [3, 7, 9], worse={7}, judge=lambda a, b: "same")  # no clear winner: then a new weakness is a veto
    best, out = team.run("quick")
    assert best == 3 and [x.seen for x in out.left] == ["The eyes are dull."]


def test_what_is_left_describes_the_version_that_was_kept(monkeypatch):
    team = Team(monkeypatch, [3, 6, 9], worse={6, 9})
    best, out = team.run("quick")
    assert best == 9 and [x.seen for x in out.left] == ["The paw is gone."]  # one extra round, never an endless chain
    work = crew.Work("character", "Finn's model", "", BRIEF, team.show, team.purse, lambda: False, crew.Log(None, "", ""), "quick")
    team.makes, team.worse, dull = [7], set(), crew.Issue("face", "eyes_dull", "front view", "The eyes are dull.", 3, "")
    work.inspect = lambda v: [dull, crew.Issue("face", "nose_wrong", "side view", "The nose is square.", 2, "")]
    work._improve(crew.Version("function v3(){}", team.show("v3")))
    assert [x.seen for x in work.open()] == ["The nose is a 7 now."]


def test_a_judge_who_likes_whatever_comes_first_decides_nothing(monkeypatch):
    team = Team(monkeypatch, [5, 5], judge=lambda a, b: "first")
    work = crew.Work("character", "x", "", BRIEF, team.show, team.purse, lambda: False, crew.Log(None, "", ""))
    assert work.compare(crew.Version("", team.show("v3")), crew.Version("", team.show("v7"))) == "same"


def test_when_repairs_do_not_help_the_crew_changes_its_approach_and_then_starts_afresh(monkeypatch):
    team = Team(monkeypatch, [5, 5, 4, 4, 3, 3, 9])
    best, _ = team.run("best")
    asked = [t for r, t in team.calls if r == "repair artist"]
    assert "fundamentally different" in asked[2] and "earlier attempt" in asked[4] and "function" not in asked[4]
    assert best == 9


def test_broken_programs_and_measured_faults_go_back_before_anyone_looks(monkeypatch):
    team = Team(monkeypatch, [3, 9], broken={3})
    assert team.run("quick")[0] == 9 and "x is not defined (line 3)" in team.calls[1][1]
    team = Team(monkeypatch, [4, 9], faults={4: ["the mouth is 70% of the head's width"]})
    assert team.run("quick")[0] == 9 and "70% of the head" in team.calls[1][1] and team.roles()[1] == "character designer"
    team = Team(monkeypatch, [3, 3, 3], broken={3})
    with pytest.raises(EngineError, match="line 3"):
        team.run("quick")


def test_the_best_version_survives_an_empty_purse_and_a_stop_ends_the_work(monkeypatch):
    team = Team(monkeypatch, [5, 6, 7, 8], purse=Purse(1.0))
    assert team.run()[0] in (5, 6, 7)
    team = Team(monkeypatch, [5, 6])
    with pytest.raises(EngineError, match="Stopped"):
        team.run(stop=lambda: True)


def test_everything_is_written_to_the_log_with_openable_versions(monkeypatch, tmp_path):
    team = Team(monkeypatch, [3, 5, 9])
    team.run(folder=tmp_path)
    log = crew.read_log(tmp_path, "character:1")
    assert {"Face inspector", "Design inspector", "Judge", "Crew lead"} <= {e["who"] for e in log}
    versions = [e for e in log if e.get("code")]
    assert [(tmp_path / e["code"]).read_text() for e in versions][-1] == "function v9(){}" and log[-1]["final"]
    assert crew.read_log(tmp_path, "place:2") == []


def test_a_repair_that_worked_twice_becomes_advice_for_makers(monkeypatch):
    for _ in range(2):
        assert crew.lessons("character") == []
        Team(monkeypatch, [5, 9]).run("quick")
    team = Team(monkeypatch, [9])
    team.run("quick")
    assert "add a highlight" in team.calls[0][1]


def test_every_kind_of_work_has_its_own_inspectors_and_every_fault_a_question():
    for kind, who in crew.INSPECTORS.items():
        assert kind in crew.MAKER
        for w in who:
            assert w in crew.ROLES and w in crew.STANDARD and len(crew.FAULTS[w]) >= 5
