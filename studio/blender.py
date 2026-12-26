"""Runs Blender, the free film renderer, on scenes packed as plain numbers.

Blender only ever runs film3d.py, which is part of this app. The programs Claude writes stay in the closed-off browser,
and what reaches Blender is shapes, colors and positions.
"""
from __future__ import annotations

import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import zipfile
from pathlib import Path

from . import render3d, tools
from .media import FPS, run
from .render3d import RenderError

VERSION = "5.3.1"
SITE = "https://download.blender.org/release/Blender5.3/"
# From blender.org's own list for this version.
BUILDS = {
    ("linux", "x64"): ("blender-5.3.1-linux-x64.tar.xz", "32949925325bb85ee4273ea4c05841aa7abad81c5549c1543409f6824bc182fe"),
    ("win32", "x64"): ("blender-5.3.1-windows-x64.zip", "7545c1e6e505297e8ba63d2cd6939daeba6c90c91946a8f6b7ef741e334b8005"),
    ("win32", "arm64"): ("blender-5.3.1-windows-arm64.zip", "0519b2b280885396e6a509defa1262b43216243bc89a10c0b6c0c6959a61fbc2"),
    ("darwin", "arm64"): ("blender-5.3.1-macos-arm64.dmg", "06033f8b57a87dc29cd93ad0046cb9b8aabfdcc7f03414bf31d652670da7288f"),
}
# lines of picture (0 is the film's own), light samples, blur, and pictures per second
QUALITY = {
    "draft": {"label": "Draft", "blurb": "Small and a little rough, to check the light", "lines": 540, "samples": 6, "blur": False, "fps": 15},
    "good": {"label": "Good", "blurb": "720 lines, clean light", "lines": 720, "samples": 10, "blur": True, "fps": 30},
    "best": {"label": "Best", "blurb": "Full HD with the finest light", "lines": 0, "samples": 24, "blur": True, "fps": 30},
}
_card: list[str] = []
_one = threading.Lock()  # one Blender at a time: it already uses the whole computer


def _build() -> tuple[str, str] | None:
    cpu = {"x86_64": "x64", "amd64": "x64", "aarch64": "arm64", "arm64": "arm64"}.get(platform.machine().lower(), "")
    return BUILDS.get(("linux" if sys.platform.startswith("linux") else sys.platform, cpu))


def _own() -> Path:
    home = tools.folder() / f"blender-{VERSION}"
    return home / ("blender.exe" if os.name == "nt" else "Blender.app/Contents/MacOS/Blender" if sys.platform == "darwin" else "blender")


def find() -> str:
    """The Blender to use, or an empty string. One the person installed counts if it is new enough."""
    if chosen := os.environ.get("STUDIO_BLENDER"):
        return chosen if Path(chosen).exists() else ""
    if _own().exists():
        return str(_own())
    theirs = shutil.which("blender")
    if theirs:
        out = subprocess.run([theirs, "--version"], capture_output=True, text=True, errors="replace").stdout
        found = re.search(r"Blender (\d+)\.(\d+)", out)
        if found and (int(found[1]), int(found[2])) >= (5, 3) and int(found[1]) == 5:
            return theirs
    return ""


def available() -> bool:
    return bool(find() or _build())


def install(report=lambda done: None, cancelled=lambda: False) -> None:
    """Download Blender once (about 400 MB, 1.3 GB unpacked) into the studio's own folder."""
    if find():
        return
    build = _build()
    if not build:
        raise RenderError("There is no ready-made Blender 5.3 for this kind of computer. Install Blender 5.3 yourself, or use the quick renderer.")
    home, name, digest = _own(), *build
    root = tools.folder() / f"blender-{VERSION}"
    if shutil.disk_usage(tools.folder().parent if not tools.folder().exists() else tools.folder()).free < 2.2e9:
        raise RenderError("Blender needs about 2 GB of free disk space while it is being set up.")
    try:
        archive = tools.fetch(SITE + name, digest, tools.folder() / name, "Blender", report, cancelled)
    except tools.DownloadError as e:
        raise RenderError(str(e)) from e
    fresh = Path(tempfile.mkdtemp(dir=tools.folder()))
    try:
        if name.endswith(".tar.xz"):
            with tarfile.open(archive) as t:
                t.extractall(fresh, filter="tar")
        elif name.endswith(".zip"):
            with zipfile.ZipFile(archive) as z:
                z.extractall(fresh)
        else:
            point = fresh / "disk"
            subprocess.run(["hdiutil", "attach", "-nobrowse", "-readonly", "-mountpoint", str(point), str(archive)], check=True, capture_output=True)
            try:
                (fresh / "app").mkdir()
                subprocess.run(["ditto", str(point / "Blender.app"), str(fresh / "app" / "Blender.app")], check=True, capture_output=True)
            finally:
                subprocess.run(["hdiutil", "detach", str(point)], capture_output=True)
        inside = next(d for d in fresh.iterdir() if d.is_dir() and d.name != "disk")
        shutil.rmtree(root, ignore_errors=True)
        inside.replace(root)
        archive.unlink()
    except (OSError, StopIteration, subprocess.CalledProcessError, tarfile.TarError, zipfile.BadZipFile) as e:
        raise RenderError(f"Blender could not be unpacked: {e}") from e
    finally:
        shutil.rmtree(fresh, ignore_errors=True)
    if not home.exists():
        raise RenderError("Blender was unpacked, but its program is not where it should be.")


def _start(job: dict, hear, cancelled=lambda: False, patience: float = 1800) -> None:
    """Run film3d.py inside Blender and pass on everything it reports."""
    app = find()
    if not app:
        raise RenderError("Blender is not set up yet.")
    hidden = ("KEY", "TOKEN", "SECRET", "PASSWORD", "CREDENTIAL", "PYTHON")
    with tempfile.TemporaryDirectory() as tmp:
        env = {k: v for k, v in os.environ.items() if not any(h in k.upper() for h in hidden)}
        env["BLENDER_USER_RESOURCES"] = tmp
        path = Path(tmp) / "job.json"
        path.write_text(json.dumps(job), encoding="utf-8")
        extra = {"start_new_session": True} if os.name == "posix" else {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP}
        proc = subprocess.Popen([app, "-b", "--factory-startup", "--offline-mode", "--python-exit-code", "3", "--python", str(Path(__file__).with_name("film3d.py")),
                                 "--", str(path)], env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace", **extra)
        lines, heard = [], [time.monotonic()]

        def listen() -> None:
            for line in proc.stdout:
                heard[0] = time.monotonic()
                if line.startswith("@"):
                    hear(json.loads(line[1:]))
                else:
                    lines.append(line)
                    del lines[:-60]
        reader = threading.Thread(target=listen, daemon=True)
        reader.start()
        while proc.poll() is None:
            if cancelled() or time.monotonic() - heard[0] > patience:
                render3d._end(proc)
                break
            time.sleep(.2)
        proc.wait()
        reader.join(5)
    if proc.returncode and not cancelled():
        text = "".join(lines)
        if "shared librar" in text:
            raise RenderError("Blender needs a few system libraries. On Ubuntu, run: sudo apt install libxi6 libxxf86vm1 libxfixes3 libxrender1 libxkbcommon0 libsm6 libice6 libgl1 libegl1")
        if proc.returncode in (-9, 137) or "out of memory" in text.lower() or "MemoryError" in text:
            raise RenderError("This computer ran out of memory while drawing the scene. Close other programs, or choose a lower quality. Finished pictures are kept.")
        errors = [x.strip() for x in lines if "Error" in x and "HIP" not in x]
        raise RenderError("Blender stopped: " + (errors[-1] if errors else text[-300:].strip() or f"code {proc.returncode}"))


def card() -> str:
    """The graphics card Blender can render with, or an empty string. Found out once."""
    with _one:
        if not _card and find():
            got = {}
            _start({"probe": 1}, got.update, patience=120)
            _card.append(got.get("card", ""))
        return _card[0] if _card else ""


# ---------------------------------------------------------------- how long it takes

def _speeds() -> Path:
    return tools.folder() / "speed.json"


def _learned() -> dict:
    try:
        return json.loads(_speeds().read_text())
    except (OSError, ValueError):
        return {}


def _learn(quality: str, size: tuple[int, int], seconds: float) -> None:
    known = _learned()
    each = seconds / (size[0] * size[1] / 1e6)
    known[quality] = round(each if quality not in known else known[quality] * .6 + each * .4, 3)
    tools.folder().mkdir(parents=True, exist_ok=True)
    _speeds().write_text(json.dumps(known))


def frame_size(size: tuple[int, int], quality: str) -> tuple[int, int]:
    lines = QUALITY[quality]["lines"] or min(size)
    k = min(1.0, lines / min(size))
    return round(size[0] * k / 2) * 2, round(size[1] * k / 2) * 2


def minutes(seconds: float, size: tuple[int, int], quality: str) -> float:
    """How long rendering this much film takes here: measured once a scene has been rendered, a careful guess before."""
    known, how = _learned(), QUALITY[quality]
    w, h = frame_size(size, quality)
    per = known.get(quality)
    if per is None:  # seconds for a million pixels, on a plain processor or on a graphics card
        per = 2.2 * (how["samples"] + 6) / 26 if _card and _card[0] else (5 + 3.5 * how["samples"]) * (1.7 if how["blur"] else 1) * 4 / min(16, os.cpu_count() or 4)
    return seconds * how["fps"] * per * w * h / 1e6 / 60


# ---------------------------------------------------------------- rendering

def _pack(spec: dict, size, fps: int, folder: Path, cancelled) -> Path:
    path = folder / "scene.json"
    render3d.render({"kind": "pack", "size": list(size), "spec": {**spec, "film": True}, "fps": fps, "files": [str(path)]}, cancelled, patience=600)
    return path


def clip(spec: dict, dest: Path, size: tuple[int, int], quality: str, cancelled=lambda: False, progress=None) -> None:
    """Render a clip. Every finished picture stays on disk until the clip is done, so stopping never loses work."""
    how, draw = QUALITY[quality], frame_size(size, quality)
    program = Path(__file__).with_name("film3d.py").read_bytes() + b"".join(f.read_bytes() for f in sorted(render3d.STAGE.glob("*.js")) if not f.name.startswith("three"))
    mark = hashlib.sha256(json.dumps([spec, size, quality], sort_keys=True).encode() + program).hexdigest()[:16]
    work = dest.parent / "frames" / mark
    work.mkdir(parents=True, exist_ok=True)
    count = max(2, round(spec["duration"] * how["fps"]))

    def done(i: int) -> bool:
        f = work / f"f-{i:04}.jpg"
        return f.exists() and f.read_bytes()[-2:] == b"\xff\xd9"  # a picture that was cut off is made again
    todo, times = [i for i in range(count) if not done(i)], []
    with _one:
        if todo:
            pack = _pack(spec, draw, how["fps"], work, cancelled)
            if cancelled():
                return

            def hear(d: dict) -> None:
                if "card" in d and not _card:
                    _card.append(d["card"])
                if "frame" in d:
                    times.append(d["seconds"])
                    if progress:
                        progress(sum(1 for i in range(count) if done(i)) / count)
            try:
                _start({"pack": str(pack), "size": draw, "samples": how["samples"], "blur": how["blur"], "frames": todo, "out": str(work / "f")}, hear, cancelled)
            finally:
                pack.unlink(missing_ok=True)
                pack.with_suffix(".bin").unlink(missing_ok=True)
            if len(times) > 2:
                _learn(quality, draw, sorted(times)[len(times) // 2])
    if cancelled():
        return
    if missing := [i for i in range(count) if not done(i)]:
        raise RenderError(f"Blender left out {len(missing)} pictures. Try again: the finished ones are kept.")
    w, h = size
    run(["-framerate", str(how["fps"]), "-i", str(work / "f-%04d.jpg"), "-vf",
         f"scale={w}:{h}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p", "-r", str(FPS), "-colorspace", "bt709", "-color_primaries", "bt709",
         "-color_trc", "bt709", "-c:v", "libx264", "-preset", "medium", "-crf", "15", str(dest)])
    shutil.rmtree(work, ignore_errors=True)


def still(spec: dict, at: float, dest: Path, size: tuple[int, int], quality: str = "good", cancelled=lambda: False) -> None:
    """One moment as the film renderer shows it."""
    with tempfile.TemporaryDirectory() as tmp, _one:
        draw, pack = frame_size(size, quality), Path(tmp) / "scene.json"
        render3d.render({"kind": "pack", "size": list(draw), "spec": {**spec, "film": True}, "fps": 30, "times": [at, at + 1 / 30], "files": [str(pack)]}, cancelled, patience=600)
        if cancelled():
            return
        _start({"pack": str(pack), "size": draw, "samples": QUALITY[quality]["samples"], "blur": False, "frames": [0], "out": str(Path(tmp) / "f")}, lambda d: None, cancelled)
        if not cancelled():
            shutil.copyfile(Path(tmp) / "f-0000.jpg", dest)


def export(spec: dict, dest: Path, size: tuple[int, int], cancelled=lambda: False) -> None:
    """The whole scene as a .blend file, to go on working in Blender."""
    with tempfile.TemporaryDirectory() as tmp, _one:
        pack = _pack(spec, size, FPS, Path(tmp), cancelled)
        if not cancelled():
            _start({"pack": str(pack), "size": size, "samples": 64, "blur": True, "frames": [], "out": "", "blend": str(dest)}, lambda d: None, cancelled)
