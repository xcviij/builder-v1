"""Renders the 3D scenes Claude writes, in a browser that is cut off from everything else.

This file runs twice. The app calls `render()`, which starts `python -m studio.render3d` as a separate process
without any API keys. That process opens a headless browser where every request except the files in stage/ is
refused, so the code Claude wrote can draw and nothing more. Stopping or timing out simply ends the process.
"""
from __future__ import annotations

import base64
import json
import os
import signal
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .media import FPS, ffmpeg, run

STAGE = Path(__file__).parent / "stage"
HOME = "http://stage.invalid/"
RULES = ("default-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src blob: data:; "
         "connect-src 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'")
FILES = {"": ("index.html", "text/html"), **{n: (n, "text/javascript") for n in (
    "kit.js", "designs.js", "face.js", "groom.js", "people.js", "animals.js", "actor.js", "effects.js", "export.js", "solids.js", "film.js", "three.module.js", "three.core.js")}}
# Nothing gets out: no names resolve, everything else goes to a closed door, and calls between browsers may only use that door.
CLOSED = ["--host-resolver-rules=MAP * ~NOTFOUND", "--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>",
          "--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--webrtc-ip-handling-policy=disable_non_proxied_udp",
          "--disable-background-networking"]
SOFTWARE = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
GPU = [["--use-angle=vulkan", "--enable-features=Vulkan", "--disable-vulkan-surface"], ["--use-angle=gl-egl"]] if sys.platform.startswith("linux") \
    else [["--use-angle=metal"]] if sys.platform == "darwin" else [["--use-angle=d3d11"]]
SLOW = ("swiftshader", "llvmpipe", "softpipe", "basic render", "software")
_install = threading.Lock()


class SceneError(Exception):
    """The code Claude wrote did not run. The message says why, in words Claude can act on."""


class RenderError(Exception):
    """The renderer itself could not work on this computer."""


# ---------------------------------------------------------------- the app's side

_card: list[bool] = []


def has_gpu() -> bool:
    """Whether this computer has a graphics card the browser can use. Found out once."""
    with _install:
        if not _card:
            _card.append(bool(render({"kind": "probe", "size": [64, 64], "spec": {}, "files": []}).get("gpu")))
        return _card[0]


def parts_for(frames: int) -> int:
    if has_gpu() or frames < 60:
        return 1
    return max(1, min(4, (os.cpu_count() or 2), frames // 45))


def clip(spec: dict, dest: Path, size: tuple[int, int], cancelled=lambda: False) -> None:
    """Render a clip. Without a graphics card, several processes share it, at 720 lines and then enlarged."""
    w, h = size
    frames = max(2, round(spec["duration"] * FPS))
    n = parts_for(frames)
    small = min(1.0, 720 / min(w, h)) if not has_gpu() else 1.0
    draw = [round(w * small / 2) * 2, round(h * small / 2) * 2]
    names = [dest.with_name(f"{dest.stem}-part{i}.mp4") for i in range(n)]
    stop, halt = threading.Event(), lambda: cancelled() or stop.is_set()

    def one(i: int) -> None:
        try:
            render({"kind": "clip", "size": draw, "out": [w, h], "spec": spec, "files": [str(names[i])],
                    "range": [frames * i // n, frames * (i + 1) // n]}, halt)
        except Exception:
            stop.set()
            raise
    try:
        with ThreadPoolExecutor(n) as pool:
            jobs = [pool.submit(one, i) for i in range(n)]
        for j in jobs:
            j.result()
        if cancelled():
            return
        if n == 1:
            names[0].replace(dest)
            return
        listing = dest.with_name(dest.stem + "-parts.txt")
        listing.write_text("".join(f"file '{x.name}'\n" for x in names))
        try:
            run(["-f", "concat", "-safe", "0", "-i", listing.name, "-c", "copy", dest.name], cwd=dest.parent)
        finally:
            listing.unlink(missing_ok=True)
    finally:
        for x in names:
            x.unlink(missing_ok=True)


def render(job: dict, cancelled=lambda: False, patience: float = 240, progress=None) -> dict:
    """Run one job. Returns {"files": [...], "notes": [...], "gpu": bool}. `patience` is the longest silence allowed, in seconds."""
    hidden = ("KEY", "TOKEN", "SECRET", "PASSWORD", "CREDENTIAL")
    env = {k: v for k, v in os.environ.items() if not any(h in k.upper() for h in hidden)}
    env["PYTHONPATH"] = os.pathsep.join(filter(None, [str(STAGE.parent.parent), env.get("PYTHONPATH")]))
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "job.json"
        path.write_text(json.dumps(job), encoding="utf-8")
        extra = {"start_new_session": True} if os.name == "posix" else {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP}
        proc = subprocess.Popen([sys.executable, "-m", "studio.render3d", str(path)], env=env, stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace", **extra)
        lines, heard, result = [], [time.monotonic()], {}

        def listen() -> None:
            for line in proc.stdout:
                heard[0] = time.monotonic()
                if line.startswith("@"):
                    data = json.loads(line[1:])
                    if "done" in data and progress:
                        progress(data["done"])
                    result.update(data)
                else:
                    lines.append(line)
        reader = threading.Thread(target=listen, daemon=True)
        reader.start()
        stuck = False
        while proc.poll() is None:
            if cancelled() or time.monotonic() - heard[0] > patience:
                stuck = not cancelled()
                _end(proc)
                break
            time.sleep(.1)
        proc.wait()
        reader.join(5)
    if stuck:
        raise SceneError("the scene never finished drawing. Look for an endless loop, or far too many objects")
    if cancelled():
        return {"files": [], "notes": []}
    if "scene_error" in result:
        raise SceneError(result["scene_error"])
    if "files" not in result:
        raise RenderError(result.get("error") or "The 3D renderer stopped: " + "".join(lines)[-400:].strip())
    return result


def _end(proc: subprocess.Popen) -> None:
    """The browser is a child of the process we started, so the whole group goes."""
    try:
        if os.name == "posix":
            os.killpg(proc.pid, signal.SIGKILL)
        else:
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)], capture_output=True)
    except ProcessLookupError:
        pass


def ready() -> bool:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return False
    if os.environ.get("STUDIO_CHROME"):
        return True
    with _install:
        out = subprocess.run([sys.executable, "-c", "from playwright.sync_api import sync_playwright as s\n"
                              "with s() as p: print(p.chromium.executable_path)"], capture_output=True, text=True)
    del sync_playwright
    return Path(out.stdout.strip() or "/nowhere").exists()


def install() -> None:
    """Download the browser used for drawing, once."""
    with _install:
        out = subprocess.run([sys.executable, "-m", "playwright", "install", "chromium", "--no-shell"], capture_output=True, text=True)
    if out.returncode:
        raise RenderError("The 3D renderer could not be downloaded. Check your connection, or run: "
                          "python -m playwright install chromium")


# ---------------------------------------------------------------- the separate process

def say(**data) -> None:
    print("@" + json.dumps(data), flush=True)


def _browser(p, args: list[str]):
    """Prefer the browser's own sandbox. Some Linux setups forbid it, and then the page rules alone apply."""
    chrome, last = os.environ.get("STUDIO_CHROME"), None
    base = {"executable_path": chrome} if chrome else {"channel": "chromium"}
    for sandbox in (True, False):
        try:
            return p.chromium.launch(args=[*args, *CLOSED, "--ignore-gpu-blocklist", "--mute-audio"],
                                     chromium_sandbox=sandbox, timeout=40000, **base)
        except Exception as e:  # try the next way of starting it
            last = e
    raise RenderError(_missing(str(last)))


def _missing(text: str) -> str:
    if "shared libraries" in text or "missing dependencies" in text:
        return ("The 3D renderer needs a few system libraries. Run this once in the app's folder: "
                "sudo .venv/bin/python -m playwright install-deps chromium")
    return "The 3D renderer could not start: " + text.strip().splitlines()[0][:300]


def _page(p, args: list[str], size):
    browser = _browser(p, args)
    try:
        context = browser.new_context(viewport={"width": 640, "height": 360}, service_workers="block", accept_downloads=False)
        context.add_init_script("for (const n of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport', 'WebSocket', 'EventSource', 'open']) delete window[n]")
        page = context.new_page()

        def serve(route) -> None:
            url = route.request.url
            name = url.removeprefix(HOME)
            if url.startswith(HOME) and name in FILES:
                file, kind = FILES[name]
                route.fulfill(body=(STAGE / file).read_bytes(), content_type=kind, headers={"Content-Security-Policy": RULES})
            else:
                route.abort()
        context.route("**/*", serve)
        if hasattr(context, "route_web_socket"):
            context.route_web_socket("**/*", lambda ws: ws.close())
        page.goto(HOME)
        page.wait_for_function("window.studio", timeout=30000)
        return browser, page, page.evaluate("s => studio.open(...s)", list(size))
    except Exception:
        browser.close()
        raise


def open_stage(p, size):
    """A page on the graphics card if there is a usable one, otherwise on the processor."""
    if os.environ.get("STUDIO_GPU", "auto") != "off":
        for args in GPU:
            try:
                browser, page, name = _page(p, args, size)
                if name and not any(s in name.lower() for s in SLOW):
                    return browser, page, True
                browser.close()
            except Exception:
                continue
    browser, page, _ = _page(p, SOFTWARE, size)
    return browser, page, False


def work(job: dict) -> None:
    from playwright.sync_api import Error, sync_playwright

    size, spec = job["size"], job["spec"]
    with sync_playwright() as p:
        browser, page, gpu = open_stage(p, size)

        def call(code: str, arg=None):
            try:
                return page.evaluate(code, arg)
            except Error as e:
                text = e.message.split("\n    at ")[0].removeprefix("Page.evaluate: ").removeprefix("Error: ")
                raise SceneError(text[:700]) from e
        try:
            files = []
            if job["kind"] == "probe":
                say(files=[], gpu=gpu)
                return
            if job["kind"] == "stills":
                pictures = call("s => studio.sheet(s)", spec)
                for i, data in enumerate(pictures):
                    files.append(str(Path(job["folder"]) / f"{i:02}.jpg"))
                    Path(files[-1]).write_bytes(base64.b64decode(data))
                say(files=files, notes=call("() => studio.check()") if job.get("check") else [], controls=call("() => studio.controls()") if job.get("controls") else None,
                    noises=call("() => studio.noises()") if job.get("noises") else None, gpu=gpu)
                return
            if job["kind"] == "noises":
                call("s => studio.load(s)", spec)
                say(files=[], notes=[], noises=call("() => studio.noises()"), controls=call("() => studio.controls()"), gpu=gpu)
                return
            if job["kind"] == "pack":
                made = call("a => studio.pack(...a)", [spec, job["fps"], job.get("times")])
                step, base = 3 << 20, Path(job["files"][0])
                with base.with_suffix(".bin").open("wb") as f:
                    for i in range(-(-made["bytes"] // step)):
                        f.write(base64.b64decode(call("a => studio.chunk(...a)", [i, step])))
                base.write_text(made["json"], encoding="utf-8")
                say(files=[str(base)], notes=[], gpu=gpu)
                return
            call("s => studio.load(s)", spec)
            (first, last), dest = job["range"], job["files"][0]
            w, h = job["out"]
            enc = subprocess.Popen([ffmpeg(), "-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-r", str(FPS),
                                    "-i", "-", "-vf", f"scale={w}:{h}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p", "-colorspace", "bt709",
                                    "-color_primaries", "bt709", "-color_trc", "bt709", "-c:v", "libx264", "-preset", "veryfast",
                                    "-crf", "16", dest], stdin=subprocess.PIPE)
            for i in range(first, last, 5):
                for data in call("a => studio.frames(...a)", [i, min(last, i + 5), FPS]):
                    enc.stdin.write(base64.b64decode(data))
                say(done=min(1.0, (i + 5 - first) / (last - first)))
            enc.stdin.close()
            if enc.wait():
                raise RenderError("The clip could not be saved.")
            say(files=[dest], notes=[], gpu=gpu)
        finally:
            browser.close()


if __name__ == "__main__":
    try:
        work(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8")))
    except SceneError as e:
        say(scene_error=str(e))
    except RenderError as e:
        say(error=str(e))
    except Exception as e:
        say(error=f"The 3D renderer stopped: {e}"[:500])
