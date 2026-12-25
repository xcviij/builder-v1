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

## Quality modes

| | Script | Pictures | Movement | Voice | 30 seconds | 3 minutes |
|---|---|---|---|---|---|---|
| **Free** | Pollinations | Pollinations | 3D camera moves | Kokoro, on your computer | $0 | $0 |
| **Starter** | Pollinations | Muse Image 2, same characters | 3D camera moves | Kokoro | about $0.08 | about $0.35 |
| **Animated** | Claude Opus 5.6 | Claude drawings, identical characters | Claude animation | Kokoro | about $1.21 | about $4.10 |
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

## Claude as the animator

With a Claude key, **Animated** needs no picture or video service. Claude draws each character once as a jointed puppet,
and each place once in layers. It then directs every scene: who stands where, walks, turns, points or holds something.
Your computer renders the result, adds walking, blinking and breathing, and matches mouths to the recorded voices.
Every scene uses the same puppets, so characters are identical. The look is a cut-out cartoon, whichever style you pick.

**Claude animation** also works on any other picture. Under a scene's Clips, choose it and press **Try it**: Claude looks
at the picture and sets its water, cloth, clouds and lights moving.

Claude sends drawings and movements as data, never a program. The app removes anything in a drawing that could load a file
or reach the internet. Changing the camera, weather or narration only renders again, which is free.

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
- **Rights.** Music is synthesised by the app. For pictures, video and voices, check each provider's terms
  before commercial use.

## Development

```bash
pip install pytest httpx pytest-xdist
python -m pytest -n 4     # no network, no spending
```

`catalog.py` lists engines and prices, `writing.py` plans and writes the script, `engines.py` makes pictures, clips and voices, `drawing.py` briefs
Claude as the animator and `puppet.py` renders what it draws, `pipeline.py` runs the steps and enforces the limit,
`film.py` cuts the result together. A new fal video model is one entry in `catalog.VIDEO`.
