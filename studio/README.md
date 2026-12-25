# Story Studio

Type a story, press **Create film**, get a finished video: script, pictures, movement,
narration, captions and music. Everything runs from your own computer.

## Start

Needs Python 3.11 or newer. ffmpeg is included.

```bash
python3 -m venv .venv            # Ubuntu may first need: sudo apt install python3-venv
.venv/bin/pip install -r requirements-studio.txt
.venv/bin/python -m studio
```

On Windows, use `.venv\Scripts\python` in place of `.venv/bin/python`, and `.venv\Scripts\pip` for pip.

Your browser opens at http://127.0.0.1:8321. The first narrated film downloads a 120 MB voice model once.

## Quality modes

| | Script | Pictures | Movement | Voice | 30-second film |
|---|---|---|---|---|---|
| **Free** | Pollinations | Pollinations | Camera moves and particles | Kokoro, on your computer | $0, no account |
| **Budget** | Pollinations | FLUX schnell | Mischief 2 AI video | Kokoro | about $0.60 |
| **Premium** | Claude Opus 5.6 | Nano Banana, consistent characters | Kling 3 Pro AI video | ElevenLabs | about $4.40 |

**Choose each engine** mixes them freely, and also offers Gemini Omni Flash, Veo 3.1 Fast, Seedance 2.6 and FLUX.2.

To compare engines, open a finished film, pick a scene and press **Try it** with another engine. Every
attempt is kept side by side; choose the one you like and press **Update film**.

## Keys for paid engines

Add them in **Settings**, or set them before starting:

- `FAL_KEY` covers all paid pictures, video and ElevenLabs voices ([get one](https://fal.ai/dashboard/keys))
- Claude: `ant auth login   # or set ANTHROPIC_API_KEY`, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart

Each film has a spending limit that you see before you press the button. The app stops rather than go over it.
It works from list prices checked on 2026-12-23 (`studio/catalog.py`), so also set a budget with your provider.

## Use it from your phone

With [Tailscale](https://tailscale.com) on both devices, run this once: `sudo tailscale serve --bg 8321`.
Then start the app with `.venv/bin/python -m studio --tailscale` and open the `https://` address it prints.

Anyone who can reach this computer on your Tailscale network can then use the app, including any paid keys saved in it.
Never use `tailscale funnel`: that would put the app on the public internet.

## Good to know

- **Free limits.** Without an account, Pollinations allows one picture every 45 seconds and 100 scripts a day per
  network, and adds a small watermark. If it is unavailable, pictures fall back to built-in backdrops and the app says so.
- **Your own words.** Tick **Narrate my exact words** to have a pasted story read as written.
- **Fully offline.** Choose *Basic outline*, *Built-in backdrops*, *Camera moves* and *Kokoro* (after its download).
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

`catalog.py` lists engines and prices, `engines.py` calls them, `pipeline.py` runs the steps and enforces the limit,
`film.py` cuts the result together. A new fal video model is one entry in `catalog.VIDEO`.
