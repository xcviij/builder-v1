"""Where data lives, and which API keys are available."""
from __future__ import annotations

import json
import os
import threading
import uuid
from pathlib import Path

PACKAGE = Path(__file__).parent
DATA = Path(os.environ.get("STUDIO_DATA", PACKAGE.parent / "studio_data")).resolve()

KEYS = {
    "fal": {
        "env": "FAL_KEY",
        "label": "fal.ai",
        "unlocks": "Paid images, AI video clips and ElevenLabs voices",
        "url": "https://fal.ai/dashboard/keys",
    },
    "anthropic": {
        "env": "ANTHROPIC_API_KEY",
        "label": "Anthropic",
        "unlocks": "Claude scripts, drawings and animation",
        "url": "https://platform.claude.com/settings/keys",
    },
}

_lock = threading.Lock()


def put(path: Path, data: str | bytes) -> None:
    """Write a file in one step, so that nobody who opens it at the same moment reads half of it."""
    tmp = path.with_name(f"{path.name}.{uuid.uuid4().hex[:8]}.tmp")
    try:
        tmp.write_bytes(data.encode("utf-8") if isinstance(data, str) else data)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def _keys_file() -> Path:
    return DATA / "keys.json"


def _saved() -> dict:
    try:
        return json.loads(_keys_file().read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def get_key(name: str) -> str | None:
    """A key saved in the app wins over the environment."""
    return _saved().get(name) or os.environ.get(KEYS[name]["env"]) or None


def has_key(name: str) -> bool:
    if get_key(name):
        return True
    if name == "anthropic":  # an `ant auth login` profile also works
        folder = Path(os.environ.get("ANTHROPIC_CONFIG_DIR", Path.home() / ".config" / "anthropic"))
        return bool(os.environ.get("ANTHROPIC_AUTH_TOKEN")) or (folder.is_dir() and any(folder.iterdir()))
    return False


def save_key(name: str, value: str) -> None:
    with _lock:
        saved = _saved()
        if value.strip():
            saved[name] = value.strip()
        else:
            saved.pop(name, None)
        DATA.mkdir(parents=True, exist_ok=True)
        tmp = _keys_file().with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump(saved, f)
        os.replace(tmp, _keys_file())
