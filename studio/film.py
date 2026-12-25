"""Cut the scenes together: transitions, captions, title, narration, sound and music."""
from __future__ import annotations

import json
import re
import shutil
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from . import catalog, config, engines, foley, media, music, sound
from .catalog import MAX_STRETCH, OVERLAP
from .store import Project, Scene, new_id

FADE = OVERLAP  # longest crossfade between scenes; clips always run this much over
LEAD_FIRST = 1.4  # room for the title before the first words
LEAD = 0.35
TAIL = 0.55
TAIL_LAST = 2.2


def lead(p: Project, s: Scene) -> float:
    return LEAD_FIRST if s is p.scenes[0] else LEAD


def scene_seconds(p: Project, s: Scene) -> float:
    """How long a scene is on screen, before the crossfade into the next one."""
    v = s.take("voice")
    # Not recorded yet: judge by the number of words, never less than a wordless scene gets.
    speech = v.duration if v else max(3.0, len(engines.spoken(p, s.narration)) / catalog.CHARS_PER_SECOND / p.voice_speed)
    return lead(p, s) + speech + (TAIL_LAST if s is p.scenes[-1] else TAIL)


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


def captions(p: Project) -> list[tuple[float, float, str]]:
    """Every caption with its start and end, timed to the line being spoken."""
    portrait, bold = p.aspect == "portrait", p.caption_style == "bold"
    limit = (15 if portrait else 24) if bold else (26 if portrait else 46)
    out, at = [], 0.0
    for s in p.scenes:
        v = s.take("voice")
        if v:
            # Films recorded before lines were timed have no segments: spread the words evenly.
            for start, length, words in v.segments or [(0.0, v.duration, s.narration)]:
                chunks = caption_chunks(_escape(words), limit)
                total = sum(len(c) + 3 for c in chunks)
                t = at + lead(p, s) + start
                for c in chunks:
                    d = length * (len(c) + 3) / total
                    out.append((t, t + d, c))
                    t += d
        at += scene_seconds(p, s)
    return out


def srt(p: Project) -> str:
    def stamp(t: float) -> str:
        ms = round(t * 1000)
        return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"
    return "\n".join(f"{i}\n{stamp(a)} --> {stamp(b)}\n{c}\n" for i, (a, b, c) in enumerate(captions(p), 1))


def subtitles(p: Project) -> str:
    portrait, bold = p.aspect == "portrait", p.caption_style == "bold"
    w, h = (720, 1280) if portrait else (1280, 720)  # libass scales this to the real frame
    size, title = (52, 92) if portrait else (42, 96)
    margin = 250 if portrait else 54
    if bold:
        size, margin = (84, 330) if portrait else (72, 80)
    outline = 5 if bold else 3
    lines = [f"""[Script Info]
ScriptType: v4.00+
PlayResX: {w}
PlayResY: {h}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Caption,Inter,{size},&H00FFFFFF,&H00FFFFFF,&H00141414,&H90000000,-1,0,0,0,100,100,0,0,1,{outline},1,2,60,60,{margin},1
Style: Title,Inter Display,{title},&H00FFFFFF,&H00FFFFFF,&H00141414,&H90000000,-1,0,0,0,100,100,-1,0,1,3,2,5,80,80,40,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"""]
    if p.title:
        lines.append(f"Dialogue: 1,{_stamp(.2)},{_stamp(LEAD_FIRST + 1.2)},Title,,0,0,0,,{{\\fad(450,450)}}{_escape(p.title)}")
    if p.captions:
        lines += [f"Dialogue: 0,{_stamp(a)},{_stamp(b)},Caption,,0,0,0,,{c}" for a, b, c in captions(p)]
    return "\n".join(lines) + "\n"


def places(p: Project, n: int, seed: int) -> np.ndarray:
    """Background sound for the whole film. Neighbouring scenes in one place share one unbroken sound."""
    out, at, runs = np.zeros(n, np.float32), 0.0, []
    for s in p.scenes:
        d = scene_seconds(p, s)
        if runs and runs[-1][0] == s.ambience:
            runs[-1][2] += d
        else:
            runs.append([s.ambience, at, d])
        at += d
    for i, (kind, start, d) in enumerate(runs):
        if kind == "none":
            continue
        x = sound.ambience(kind, d + 1, seed + i)
        edge = min(len(x) // 2, media.RATE)
        ramp = np.linspace(0, 1, edge, dtype=np.float32)
        x[:edge] *= ramp
        x[-edge:] *= ramp[::-1]
        j = int(start * media.RATE)
        x = x[: max(0, n - j)]
        out[j:j + len(x)] += x
    return out


def loudness(x: np.ndarray, spoken: np.ndarray | None = None) -> float:
    """Loudness in LUFS (ITU-R BS.1770), of a whole track or only where `spoken` is true."""
    x = x[:, None] if x.ndim == 1 else x
    if len(x) < media.RATE // 2:
        return -70.0
    size = 1 << int(np.ceil(np.log2(len(x))))
    f = np.maximum(np.fft.rfftfreq(size, 1 / media.RATE), 1e-3)
    s2 = (1j * f / 1681.97) ** 2
    shelf = (1.584865 * s2 + 1.2585 * (1j * f / 1681.97) / .7072 + 1) / (s2 + (1j * f / 1681.97) / .7072 + 1)  # what the head adds
    low = (1j * f / 38.135) ** 2 / ((1j * f / 38.135) ** 2 + (1j * f / 38.135) / .5003 + 1)  # what the ear misses
    hop, block = media.RATE // 10, media.RATE * 4 // 10
    power = np.zeros((len(x) - block) // hop + 1)
    for c in range(x.shape[1]):
        y = np.fft.irfft(np.fft.rfft(x[:, c], size) * shelf * low, size)[:len(x)] ** 2
        total = np.concatenate([[0], np.cumsum(y, dtype=np.float64)])
        i = np.arange(len(power)) * hop
        power += (total[i + block] - total[i]) / block
    if x.shape[1] == 1:
        power *= 2  # a mono sound plays from both sides
    if spoken is not None:
        power = power[[bool(spoken[i * hop:i * hop + block].mean() > .5) for i in range(len(power))]]
    db = -.691 + 10 * np.log10(np.maximum(power, 1e-12))
    loud = power[db > -70]
    if not len(loud):
        return -70.0
    gate = -.691 + 10 * np.log10(loud.mean()) - 10
    return float(-.691 + 10 * np.log10(loud[-.691 + 10 * np.log10(loud) > gate].mean()))


# Where each track sits, in LUFS while it plays: speech clearly in front, music under it, and up when nobody speaks.
VOICE, MUSIC, PLACES, DUCK = -17.0, -23.5, -35.0, 9.0
STEMS = {"voice": "Voices", "music": "Music", "effects": "Sound effects", "places": "Places"}


def stems(p: Project, total: float) -> dict[str, np.ndarray]:
    """The film's sound in separate tracks, already balanced. Together they are the mix."""
    from . import composer  # it needs this module's timing

    n = int(total * media.RATE)
    speech, effects, at = np.zeros(n, np.float32), np.zeros((n, 2), np.float32), 0.0
    seed = int(p.id, 16) % 2 ** 32
    for i, s in enumerate(p.scenes):
        v = s.take("voice")
        if v and v.file:
            x = media.read_wav(p.dir / v.file)
            j = int((at + lead(p, s)) * media.RATE)
            x = x[: max(0, n - j)] * 10 ** ((VOICE - loudness(x)) / 20)
            speech[j:j + len(x)] += x
        picture = s.take("image")
        plan = p.dir / Path(picture.file).with_suffix(".json") if picture and picture.file else None
        if p.sounds and plan and plan.exists() and (cues := json.loads(plan.read_text(encoding="utf-8")).get("noises")):
            x = foley.track(cues, scene_seconds(p, s), seed + i)
            j = int(at * media.RATE)
            x = x[: max(0, n - j)]
            effects[j:j + len(x)] += x * .32
        at += scene_seconds(p, s)
    # Everything else steps back under the voice, smoothly.
    hop = media.RATE // 50
    level = np.array([np.abs(speech[i:i + hop]).max() for i in range(0, n, hop)] or [0.0])
    kernel = np.hanning(35)
    talking = np.clip(np.convolve(level > .03, kernel / kernel.sum(), "same")[:len(level)] * 1.4, 0, 1)
    talking = np.interp(np.arange(n), np.arange(len(talking)) * hop, talking).astype(np.float32)[:, None]
    out = {"voice": np.repeat(speech[:, None], 2, axis=1), "effects": effects * 10 ** (-3 * talking / 20)}
    if p.sounds:
        x = np.repeat(places(p, n, seed)[:, None], 2, axis=1)
        out["places"] = x * 10 ** ((np.clip(PLACES - loudness(x), -20, 20) - 2.5 * talking) / 20)
    if p.music:
        tune = composer.music(p)
        if tune is None:
            sections: list[tuple[str, float]] = []
            for s in p.scenes:
                mood = p.chapters[s.chapter].mood if s.chapter < len(p.chapters) else p.mood
                sections.append((mood, scene_seconds(p, s)))
            tune = music.score(sections, seed)
        tune = tune[:n]
        x = np.zeros((n, 2), np.float32)
        x[:len(tune)] = tune * 10 ** ((MUSIC - loudness(tune)) / 20)
        out["music"] = x * 10 ** (-DUCK * talking / 20)
    return {k: (x * float(np.clip(p.levels.get(k, 1), 0, 2))).astype(np.float32) for k, x in out.items()}


def soundtrack(p: Project, total: float, keep: bool = False) -> np.ndarray:
    """The mix, brought to the loudness of online video (-16 LUFS) without letting any peak clip."""
    tracks = stems(p, total)
    mix = sum(tracks.values())
    gain = 10 ** (np.clip(-16 - loudness(mix), -12, 9) / 20)
    if keep:
        for f in p.dir.glob("stem-*.m4a"):
            f.unlink(missing_ok=True)
        for name, x in tracks.items():
            if np.abs(x).max() > 1e-4:
                media.write_wav(p.dir / "work" / f"{name}.wav", x * gain)
                media.run(["-i", str(p.dir / "work" / f"{name}.wav"), "-c:a", "aac", "-b:a", "160k", str(p.dir / f"stem-{name}.m4a")])
    return mix * gain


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


GROUP = 10  # scenes joined per ffmpeg run: long films would otherwise need every clip open at once


def _transition(p: Project, before: Scene, after: Scene) -> tuple[str, float]:
    """Film grammar: dip to black between chapters, a near-cut within one place, otherwise a crossfade."""
    if after.chapter != before.chapter:
        return "fadeblack", FADE
    if after.place and after.place == before.place:
        return "fade", 0.12
    return "fade", FADE


def _join(work: Path, files: list[str], seconds: list[float], how: list[tuple[str, float]], finish: str, out: list[str]) -> None:
    """Join clips. seconds[i] is how long clip i is on screen before the next begins; how[i] is the change after it."""
    inputs, graph, prev, at = [], [], "0:v", 0.0
    for i, f in enumerate(files):
        inputs += ["-i", f]
        if i:
            kind, length = how[i - 1]
            graph.append(f"[{prev}][{i}:v]xfade=transition={kind}:duration={length}:offset={at:.3f}[x{i}]")
            prev = f"x{i}"
        at += seconds[i]
    graph.append(f"[{prev}]{finish}[v]")
    media.run([*inputs, *out[:out.index("|")], "-filter_complex", ";".join(graph), "-map", "[v]", *out[out.index("|") + 1:]], cwd=work)


def assemble(p: Project, report=lambda done: None) -> tuple[str, float]:
    """Returns the new film's file name and length."""
    work = p.dir / "work"
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    shutil.copytree(config.PACKAGE / "fonts", work / "fonts")
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(lambda x: _normalise(p, x[1], work / f"{x[0]}.mp4"), enumerate(p.scenes)))
    report(.45)
    durations = [scene_seconds(p, s) for s in p.scenes]
    total = sum(durations)
    (work / "captions.ass").write_text(subtitles(p), encoding="utf-8")
    media.write_wav(work / "sound.wav", np.clip(soundtrack(p, total, keep=True) * .5, -1, 1))  # half as loud, so that no peak is lost before the limiter
    report(.6)

    files = [f"{i}.mp4" for i in range(len(p.scenes))]
    how = [_transition(p, a, b) for a, b in zip(p.scenes, p.scenes[1:])]
    if len(files) > GROUP:
        starts = range(0, len(files), GROUP)

        def group(g: int) -> None:
            part = slice(g, g + GROUP)
            _join(work, files[part], durations[part], how[g:g + GROUP - 1], "null",
                  ["|", "-c:v", "libx264", "-preset", "veryfast", "-crf", "14", f"g{g}.mp4"])
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(group, starts))
        files, how, durations = ([f"g{g}.mp4" for g in starts], [how[g + GROUP - 1] for g in starts if g + GROUP - 1 < len(how)],
                                 [sum(durations[g:g + GROUP]) for g in starts])
    report(.8)
    name = f"film-{new_id()}.mp4"
    # Relative names with cwd=work avoid escaping paths inside filters.
    _join(work, files, durations, how,
          f"ass=captions.ass:fontsdir=fonts,fade=t=in:d=0.5,fade=t=out:st={total - .9:.3f}:d=0.9",
          ["-i", "sound.wav", "|", "-map", f"{len(files)}:a", "-af", "volume=2,alimiter=limit=0.84:attack=2:release=60:level=false", "-ar", "48000",
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
           "-t", f"{total:.3f}", "-movflags", "+faststart", f"../{name}"])
    (p.dir / name).with_suffix(".srt").write_text(srt(p), encoding="utf-8")  # matches this cut, even after later edits
    shutil.rmtree(work, ignore_errors=True)
    return name, total
