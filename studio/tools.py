"""Free programs and files the studio downloads once, each checked against a known fingerprint before use."""
from __future__ import annotations

import hashlib
import json
import os
import threading
import urllib.request
from pathlib import Path

from . import config

_locks: dict[str, threading.Lock] = {}
_guard = threading.Lock()


class DownloadError(Exception):
    """A download did not work. The message is meant for people."""


def folder() -> Path:
    return config.DATA / "tools"


def fetch(url: str, sha256: str, dest: Path, what: str, report=lambda done: None, cancelled=lambda: False) -> Path:
    """Download a file once. An interrupted download picks up where it stopped."""
    with _guard:
        lock = _locks.setdefault(str(dest), threading.Lock())
    with lock:
        if dest.exists():
            return dest
        dest.parent.mkdir(parents=True, exist_ok=True)
        part = dest.with_name(dest.name + ".part")
        for attempt in range(2):
            have = part.stat().st_size if part.exists() else 0
            request = urllib.request.Request(url, headers={"User-Agent": "story-studio", **({"Range": f"bytes={have}-"} if have else {})})
            try:
                with urllib.request.urlopen(request, timeout=60) as r, part.open("ab" if r.status == 206 else "wb") as f:
                    if r.status != 206:
                        have = 0
                    total = have + int(r.headers.get("Content-Length") or 0)
                    while chunk := r.read(1 << 20):
                        if cancelled():
                            raise DownloadError("Stopped.")
                        f.write(chunk)
                        have += len(chunk)
                        report(have / total if total else 0)
            except OSError as e:
                raise DownloadError(f"{what} could not be downloaded. Check your connection and the free disk space, then try again. ({e})") from e
            digest = hashlib.sha256()
            with part.open("rb") as f:
                while chunk := f.read(1 << 20):
                    digest.update(chunk)
            if digest.hexdigest() == sha256:
                os.replace(part, dest)
                return dest
            part.unlink()  # damaged or changed: start again once
        raise DownloadError(f"{what} did not arrive intact, so it was not used. Try again later.")


def _speeds() -> dict:
    try:
        return json.loads((folder() / "speed.json").read_text())
    except (OSError, ValueError):
        return {}


def speed(what: str) -> float | None:
    """How fast this computer turned out to be at a job, once it has done it."""
    return _speeds().get(what)


def learn(what: str, seconds: float) -> None:
    """Remember how long a job took, leaning towards the latest times."""
    known = _speeds()
    known[what] = round(known[what] * .6 + seconds * .4 if what in known else seconds, 3)
    folder().mkdir(parents=True, exist_ok=True)
    (folder() / "speed.json").write_text(json.dumps(known))
