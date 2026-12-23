"""ffmpeg, pictures and audio helpers."""
from __future__ import annotations

import io
import re
import subprocess
import wave
from pathlib import Path

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageOps

RATE = 44100
FPS = 30


def ffmpeg() -> str:
    return imageio_ffmpeg.get_ffmpeg_exe()


def run(args: list[str], cwd: Path | None = None) -> None:
    r = subprocess.run([ffmpeg(), "-hide_banner", "-loglevel", "error", "-y", *args], cwd=cwd,
                       stdin=subprocess.DEVNULL, capture_output=True, text=True, errors="replace")
    if r.returncode:
        raise RuntimeError("ffmpeg failed: " + r.stderr.strip()[-600:])


def duration(path: Path) -> float:
    r = subprocess.run([ffmpeg(), "-hide_banner", "-i", str(path)], stdin=subprocess.DEVNULL,
                       capture_output=True, text=True, errors="replace")
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", r.stderr)
    if not m:
        raise RuntimeError(f"Not a playable file: {path.name}")
    return int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3])


def save_picture(data: bytes, dest: Path, size: tuple[int, int]) -> None:
    img = Image.open(io.BytesIO(data)).convert("RGB")
    ImageOps.fit(img, size, Image.Resampling.LANCZOS).save(dest, quality=94)


def read_audio(path: Path) -> np.ndarray:
    r = subprocess.run([ffmpeg(), "-loglevel", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(RATE), "-"],
                       stdin=subprocess.DEVNULL, capture_output=True)
    if r.returncode:
        raise RuntimeError("Could not read audio: " + r.stderr.decode(errors="replace")[-300:])
    return np.frombuffer(r.stdout, np.float32)


def resample(x: np.ndarray, rate: int) -> np.ndarray:
    r = subprocess.run([ffmpeg(), "-loglevel", "error", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "-",
                        "-f", "f32le", "-ar", str(RATE), "-"], input=np.asarray(x, np.float32).tobytes(), capture_output=True)
    if r.returncode:
        raise RuntimeError("Could not convert audio: " + r.stderr.decode(errors="replace")[-300:])
    return np.frombuffer(r.stdout, np.float32)


def write_wav(path: Path, x: np.ndarray) -> None:
    """x is (n,) mono or (n, 2) stereo, in -1..1."""
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1 if x.ndim == 1 else x.shape[1])
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())


def read_wav(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as w:
        return np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(np.float32) / 32767
