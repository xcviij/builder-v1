"""Cut the scenes together: transitions, captions, title, narration and music."""
from __future__ import annotations

import re
import shutil
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from . import config, media, music
from .catalog import MAX_STRETCH, OVERLAP
from .store import Project, Scene, new_id

FADE = OVERLAP       # crossfade between scenes
LEAD_FIRST = 1.4  # room for the title before the first words
LEAD = 0.35
TAIL = 0.55
TAIL_LAST = 2.2


def lead(p: Project, s: Scene) -> float:
    return LEAD_FIRST if s is p.scenes[0] else LEAD


def scene_seconds(p: Project, s: Scene) -> float:
    """How long a scene is on screen, before the crossfade into the next one."""
    v = s.take("voice")
    return lead(p, s) + (v.duration if v else 3.0) + (TAIL_LAST if s is p.scenes[-1] else TAIL)


def clip_seconds(p: Project, s: Scene) -> float:
    return scene_seconds(p, s) + (0 if s is p.scenes[-1] else FADE)


def _stamp(t: float) -> str:
    cs = max(0, round(t * 100))
    return f"{cs // 360000}:{cs // 6000 % 60:02d}:{cs // 100 % 60:02d}.{cs % 100:02d}"


def _escape(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("\\", "/").replace("{", "(").replace("}", ")")).strip()


def caption_chunks(text: str, max_chars: int) -> list[str]:
    """Break narration into short lines, preferring punctuation."""
    out, line = [], ""
    for word in text.split():
        if line and len(line) + 1 + len(word) > max_chars:
            out.append(line)
            line = ""
        line = f"{line} {word}".strip()
        if line[-1] in ".!?;:,—" and len(line) > max_chars * (.35 if line[-1] in ".!?" else .55):
            out.append(line)
            line = ""
    if line:
        if out and len(line) < 9 and len(out[-1]) + len(line) < max_chars * 1.3:
            out[-1] += " " + line
        else:
            out.append(line)
    return out


def subtitles(p: Project) -> str:
    w, h = p.size
    portrait = h > w
    size, title = (52, 92) if portrait else (42, 96)
    margin = 250 if portrait else 54
    lines = [f"""[Script Info]
ScriptType: v4.00+
PlayResX: {w}
PlayResY: {h}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Caption,Inter,{size},&H00FFFFFF,&H00FFFFFF,&H00141414,&H90000000,-1,0,0,0,100,100,0,0,1,3,1,2,70,70,{margin},1
Style: Title,Inter Display,{title},&H00FFFFFF,&H00FFFFFF,&H00141414,&H90000000,-1,0,0,0,100,100,-1,0,1,3,2,5,80,80,40,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"""]
    if p.title:
        lines.append(f"Dialogue: 1,{_stamp(.2)},{_stamp(LEAD_FIRST + 1.2)},Title,,0,0,0,,{{\\fad(450,450)}}{_escape(p.title)}")
    if p.captions:
        at = 0.0
        for s in p.scenes:
            v, text = s.take("voice"), _escape(s.narration)
            if v and text:
                chunks = caption_chunks(text, 26 if portrait else 46)
                total = sum(len(c) + 3 for c in chunks)
                t = at + lead(p, s)
                for c in chunks:
                    d = v.duration * (len(c) + 3) / total
                    lines.append(f"Dialogue: 0,{_stamp(t)},{_stamp(t + d)},Caption,,0,0,0,,{c}")
                    t += d
            at += scene_seconds(p, s)
    return "\n".join(lines) + "\n"


def soundtrack(p: Project, total: float) -> np.ndarray:
    n = int(total * media.RATE)
    speech = np.zeros(n, np.float32)
    at = 0.0
    for s in p.scenes:
        v = s.take("voice")
        if v and v.file:
            x = media.read_wav(p.dir / v.file)
            peak = float(np.abs(x).max()) or 1.0
            i = int((at + lead(p, s)) * media.RATE)
            x = x[: max(0, n - i)]
            speech[i:i + len(x)] += x * (.85 / peak)
        at += scene_seconds(p, s)
    mix = np.repeat(speech[:, None], 2, axis=1)
    if p.music:
        # Duck the music under the voice: smooth the speech envelope over half a second.
        hop = media.RATE // 50
        level = np.array([np.abs(speech[i:i + hop]).max() for i in range(0, n, hop)])
        kernel = np.hanning(35)
        talking = np.clip(np.convolve(level > .03, kernel / kernel.sum(), "same") * 1.4, 0, 1)
        gain = np.interp(np.arange(n), np.arange(len(talking)) * hop, 1 - .68 * talking)
        mix += music.compose(p.mood, total, int(p.id, 16) % 2 ** 32)[:n] * gain[:, None].astype(np.float32) * .42
    peak = float(np.abs(mix).max())
    return mix / peak * .95 if peak > .95 else mix


def _normalise(p: Project, s: Scene, out: Path) -> None:
    """Fit a clip to its scene: crop to frame, slow it slightly if short, then hold the last frame."""
    clip = s.take("clip")
    need, have = clip_seconds(p, s), clip.duration
    w, h = p.size
    stretch = min(MAX_STRETCH, max(1.0, need / have)) if have else 1.0
    media.run(["-i", str(p.dir / clip.file), "-an", "-vf",
               f"setpts={stretch:.4f}*(PTS-STARTPTS),scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1,"
               f"fps={media.FPS},tpad=stop_mode=clone:stop_duration={max(0.0, need - have * stretch) + 1:.3f},format=yuv420p",
               "-t", f"{need:.3f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", str(out)])


def assemble(p: Project) -> tuple[str, float]:
    """Returns the new film's file name and length."""
    work = p.dir / "work"
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    shutil.copytree(config.PACKAGE / "fonts", work / "fonts")
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(lambda x: _normalise(p, x[1], work / f"{x[0]}.mp4"), enumerate(p.scenes)))
    total = sum(scene_seconds(p, s) for s in p.scenes)
    (work / "captions.ass").write_text(subtitles(p), encoding="utf-8")
    media.write_wav(work / "sound.wav", soundtrack(p, total))

    inputs, graph, prev, at = [], [], "0:v", 0.0
    for i, s in enumerate(p.scenes):
        inputs += ["-i", f"{i}.mp4"]
        if i:
            graph.append(f"[{prev}][{i}:v]xfade=transition=fade:duration={FADE}:offset={at:.3f}[x{i}]")
            prev = f"x{i}"
        at += scene_seconds(p, s)
    graph.append(f"[{prev}]ass=captions.ass:fontsdir=fonts,fade=t=in:d=0.5,fade=t=out:st={total - .9:.3f}:d=0.9[v]")
    name = f"film-{new_id()}.mp4"
    # Relative names with cwd=work avoid escaping paths inside filters.
    media.run([*inputs, "-i", "sound.wav", "-filter_complex", ";".join(graph), "-map", "[v]", "-map", f"{len(p.scenes)}:a",
               "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19",
               "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-t", f"{total:.3f}", "-movflags", "+faststart",
               f"../{name}"], cwd=work)
    shutil.rmtree(work, ignore_errors=True)
    return name, total
