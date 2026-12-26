# Story Studio

Type a story, pick a length, press **Create film**, get a finished video: script, cast, pictures, movement,
voices, captions, background sound and music. Everything runs from your own computer.

## Start

Needs Python 3.11 or newer. ffmpeg is included.

```bash
python3 -m venv .venv            # Ubuntu may first need: sudo apt install python3-venv
.venv/bin/pip install -r requirements-studio.txt
.venv/bin/python -m studio
```

On Windows, use `.venv\Scripts\python` in place of `.venv/bin/python`, and `.venv\Scripts\pip` for pip.

Your browser opens at http://127.0.0.1:8321. The first film downloads a 120 MB voice model
and a 27 MB depth model once.

**Look at the example first.** *The Fox Who Kept Lost Things* is already in your list. It is a complete Animated film with
every part open: characters, sets, scenes, music, sounds and the crew's notes. Turn the characters round, move the sliders,
edit the code and redraw a scene. None of that needs a key or costs anything. If you delete it, it stays away.
Blender drew this film, in *Draft* quality. Every scene also keeps the clip the Browser drew, so you can compare the two. If you
animate a scene again, Blender does it, which means a 400 MB download the first time and a long wait. For a quick result, first
set *Drawn by* to *Browser* in the film's **Settings**.

How it was made: while this app was being built, Claude agents took every role in the crew. They wrote the characters, sets, scenes
and music as programs, inspected the pictures without seeing the code, and repaired what the inspectors found. The app's own checks,
drawing, voices and mixing did the rest. No AI picture or video generator was used. The agents were not called through the API, so
the example shows no cost. A film you make yourself does go through the API, and its crew may do better or worse than this one.
When an update brings a newer example, it replaces yours, but only if you changed nothing in it.

## Quality modes

| | Script | Pictures | Movement | Voice | 30 seconds | 3 minutes |
|---|---|---|---|---|---|---|
| **Free** | Pollinations | Pollinations | 3D camera moves | Kokoro, on your computer | $0 | $0 |
| **Starter** | Pollinations | Muse Image 2, same characters | 3D camera moves | Kokoro | about $0.08 | about $0.35 |
| **Animated** | Claude Opus 5.6 | Claude 3D, identical characters | Acted scenes in several shots | Kokoro | about $8 ($5 on Quick) | about $25 ($15 on Quick) |
| **Cut-out** | Claude Opus 5.6 | Claude cut-outs, identical characters | Claude animation | Kokoro | about $1.20 | about $4.10 |
| **Budget** | Pollinations | Muse Image 2, same characters | Mischief 2 AI video | Kokoro | about $0.68 | about $3.65 |
| **Premium** | Claude Opus 5.6 | Nano Banana 2, same characters | Kling 3 Pro AI video | ElevenLabs | about $4.84 | about $25.66 |

**Engines, voice and sound** mixes them freely, and also offers FLUX 3.1 Fast, Nano Banana, FLUX.2, Gemini Omni Flash,
Veo 3.1 Fast and Seedance 2.6.

To compare engines, open a finished film, pick a scene and press **Try it** with another engine. Every
attempt is kept side by side; choose the one you like and press **Update film**.

## Characters that stay the same

The writer first fixes a **cast** (name, exact look, voice) and the **places**, then writes every scene against them.

- Picture engines marked **same characters** draw a portrait of each character first. Every scene is then drawn from
  those portraits, plus an earlier picture of the same place. Starter, Budget and Premium all do this.
- The other engines, including the free one, only read words. Each full description goes into every picture, so
  characters vary from scene to scene. The free engine also tends to blend two characters in one picture, so in
  that mode the writer shows one at a time.

Under **Cast** on the film page you can rewrite a look, redraw or correct a portrait ("make the scarf green"), choose a
voice, or add someone. **New story, same cast** starts another film with the same characters and portraits.

## Claude as the film crew

With a Claude key, **Animated** and **Cut-out** need no picture or video service.

**Animated** makes a real 3D film. Claude writes programs for a building kit that comes with the app (`stage/`, on three.js):

1. **Characters.** One sculpted model each, with a skeleton, fur or cloth, eyes that look around, and a mouth.
2. **Places.** One full 3D set each, with its own light, that the camera can move through.
3. **Scenes.** Claude directs: who walks, looks, feels and holds what, several camera shots per scene, and when things make a sound.
4. **Music.** Claude writes a score for the film, in notes, that your computer plays with sampled instruments.

The kit adds what should never go wrong: feet that don't slide, blinking, breathing, lip movement from the recorded voices,
hands that stay outside heads, focus, soft shadows, and effects such as fire, smoke, splashes and sparkles. Characters and
places are made once and reused, so they are identical in every scene.

### The crew corrects itself

Every part goes through the same loop, each step in a fresh conversation that only sees what it should:

| Who | Does what | Sees |
|---|---|---|
| **Maker** (character designer, set builder, director, composer) | Writes the program | The brief |
| **Checks** (no AI) | Runs it and measures it: eyes too far apart, a hidden face, people inside each other, a blocked view, clashing notes | The result |
| **Inspectors** (face, design, set, shots, music) | Go through a fixed list of faults and name where each one shows | Pictures and measurements, never the program |
| **Repair artist** | Fixes the worst faults and protects what works | The program, the faults, the pictures |
| **The same inspectors again** | Say which faults are gone and what is there now | Before and after |
| **Judge** | Picks the better version, asked twice with the order swapped | Both versions, unnamed |

A repair is only kept if the judge prefers it. If it made something else worse, that goes back on the list. When repairs stop
helping, the crew tries a different approach. **Care** decides how far this goes: *Quick*, *Careful* or *Perfectionist*.
Repairs that worked become advice for later films. The **Crew** tab shows every note, picture and verdict.

### Design types

Under **Look**, choose what everything is made of: feature film, natural, plush toys, needle felt, clay, vinyl toys, picture
book, chibi or low poly. Each has its own proportions, eyes, materials and way of moving. Combine it with any of the eight styles,
or pick **Your own** and describe any other: "knitted animals in a felt world", "carved wooden toys", "painted porcelain". An
art director turns your words into a design type, an inspector checks it on a sample cast, and it then applies to every character,
place and scene. In **Settings** you can move its sliders, swap its materials (knit, velvet, porcelain, paper, wood and more) and
redraw all scenes for free.

### Change anything

Every character, place, scene and the music has its own page with a live 3D view, so you can look at it by itself:

- **Ask for a change** in your own words. The crew makes a new version and you keep the old one.
- **Adjust it yourself**, free: sizes, colors, light, weather, feelings, camera, timing, and the level of each sound track.
- **Edit the code**, free, with the error and line shown if something is wrong.
- **Compare** versions side by side and go back to any of them. **Lock** a part so nothing touches it.
- Scenes that a change affects are marked, with the time and price of updating them, and only those are drawn again.

### Drawing it

Drawing happens on your computer. The first time, the app downloads a browser for it (about 200 MB). There are two renderers:

- **Quick**: about 15 to 30 minutes per minute of film without a graphics card, depending on the set. The app measures your computer and corrects its estimate.
- **Film**: [Blender](https://www.blender.org) Cycles, for real light, shadows and fur. The app downloads it once (about 400 MB). It uses your
  graphics card if Blender supports it. Without one it is slow: on 4 processor cores, a minute of film took about 3 hours in *Draft*, and
  *Good* would need more than a day. Render one scene first. It also wants about 8 GB of free memory for a detailed set. The app shows its
  estimate before you start, and stopping never loses finished pictures. You can also save any scene as a `.blend` file.

**Cut-out** is the quick, cheap version: jointed paper puppets on painted layers, always with a flat cartoon look.

**Claude animation** also works on pictures from any other engine. Under a scene's Clips, choose it and press **Try it**:
Claude looks at the picture and sets its water, cloth, clouds and lights moving.

**What runs on your computer.** In Animated, the programs Claude writes do run on your computer, but only inside a separate
headless browser page that has no network, no files and none of your keys, and that is ended if it hangs. The live 3D view uses the
same kind of closed page. The browser's own sandbox is used where your system allows it. Blender never runs Claude's programs: it only gets the finished shapes and
movements as numbers. Cut-outs contain no programs: the app removes anything that could load a file.

If Linux says that system libraries are missing, run once: `sudo .venv/bin/python -m playwright install-deps chromium`.

## Shaping the story

- **Length**: 15 seconds to 10 minutes. **Pace** decides how often the picture changes.
- **Story options**: tone, audience, storyteller or first person, things it must include, your own style details.
- **Dialogue**: a narration line such as `Mia: Wait for me!` is spoken in Mia's own voice.
- **Each scene**: edit words, picture, camera, who is in it and background sound. Add, move or remove scenes. Say what
  should change in a picture and only that is redrawn (with a *same characters* engine).
- Paid modes pause after the script and portraits, so you can fix them for cents before paying for video.

## Keys for paid engines

Add them in **Settings**, or set them before starting:

- `FAL_KEY` covers all paid pictures, video and ElevenLabs voices ([get one](https://fal.ai/dashboard/keys))
- Claude: `ant auth login   # or set ANTHROPIC_API_KEY`, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart

Each film has a spending limit that you see before you press the button. The app stops rather than go over it.
It works from list prices checked on 2026-12-25 (`studio/catalog.py`), so also set a budget with your provider.

## Use it from your phone

With [Tailscale](https://tailscale.com) on both devices, run this once: `sudo tailscale serve --bg 8321`.
Then start the app with `.venv/bin/python -m studio --tailscale` and open the `https://` address it prints.

Anyone who can reach this computer on your Tailscale network can then use the app, including any paid keys saved in it.
Never use `tailscale funnel`: that would put the app on the public internet.

## Good to know

- **Free limits.** Without an account, Pollinations allows one picture every 45 seconds and 100 scripts a day per
  network, and adds a small watermark. If it is unavailable, pictures fall back to built-in backdrops and the app says so.
- **Your own words.** Tick **Narrate my exact words** to have a pasted story read as written.
- **Fully offline.** Choose *Basic outline*, *Built-in backdrops*, *3D camera moves* and *Kokoro* (after its download).
- **Privacy.** Online engines receive your story text and pictures. Claude Opus 5.6 requires 30-day data retention.
  Keys and films stay in `studio_data/` (change it with `STUDIO_DATA`).
- **This computer only.** The app has no login, so it only accepts connections from the machine it runs on, unless you start it with `--tailscale`.
- **Rights.** The sounds are made by the app. The music is played with the MuseScore General instruments (MIT license), or with
  built-in tones if that 40 MB download fails. For pictures, video and voices, check each provider's terms before commercial use.

## Development

```bash
pip install pytest httpx pytest-xdist
python -m playwright install chromium --no-shell   # for the 3D tests, skipped without it
python -m pytest -n 4     # no network, no spending
```

`catalog.py` lists engines and prices, `writing.py` plans and writes the script, `engines.py` makes pictures, clips and voices, `theatre.py` briefs Claude as
the 3D film crew, `crew.py` holds the loop of makers, inspectors, repairs and judges, and `render3d.py` draws the scenes with the kit in `stage/`. `blender.py` and `film3d.py` are the film renderer,
`composer.py`, `sampler.py` and `foley.py` make music and sounds. `drawing.py` and `puppet.py` make cut-outs, `pipeline.py` runs the steps and enforces the limit,
`film.py` cuts the result together. A new fal video model is one entry in `catalog.VIDEO`.
