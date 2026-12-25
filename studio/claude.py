"""One way to ask Claude for structured data, used by the writer and the animator."""
from __future__ import annotations

import base64
import json
from pathlib import Path

from . import config
from .engines import EngineError

INPUT, OUTPUT = 4 / 1e6, 20 / 1e6  # dollars per token


def parse(raw: str) -> dict:
    start, end = raw.find("{"), raw.rfind("}")
    if start < 0 or end < start:
        raise ValueError("no JSON object")
    data = json.loads(raw[start:end + 1], strict=False)
    if not isinstance(data, dict):
        raise ValueError("not an object")
    return data


def picture_block(jpg: Path | bytes) -> dict:
    data = jpg if isinstance(jpg, bytes) else jpg.read_bytes()
    return {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": base64.b64encode(data).decode()}}


def ask(system: str | list, content, schema: dict, check, spend, held: float, what: str = "the script", effort: str = "medium"):
    """`content` is text, or a list of content blocks. `held` is reserved first, then corrected to the real price.
    `check` turns the reply into the result, and raises ValueError or KeyError if it is unusable."""
    import anthropic

    key = config.get_key("anthropic")
    spend.reserve(held)
    try:
        client = anthropic.Anthropic(api_key=key) if key else anthropic.Anthropic()
        with client.beta.messages.stream(
            model="claude-opus-5-6",
            max_tokens=64000 if effort == "high" else 32000,
            system=system,
            messages=[{"role": "user", "content": content}],
            output_config={"effort": effort, "format": {"type": "json_schema", "schema": schema}},
            # If a safety classifier declines, another Claude model gets one try.
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        ) as stream:
            reply = stream.get_final_message()
    except anthropic.AnthropicError as e:
        spend.adjust(-held)
        if isinstance(e, anthropic.AuthenticationError):
            raise EngineError("Anthropic did not accept the API key. Check it in Settings.", fatal=True) from e
        if isinstance(e, anthropic.RateLimitError):
            raise EngineError("Anthropic's rate limit was reached. Wait a minute and continue.") from e
        if isinstance(e, anthropic.APIStatusError):
            raise EngineError(f"Anthropic: {e.message}"[:300]) from e
        if isinstance(e, anthropic.APIConnectionError):
            raise EngineError("Could not reach Anthropic.") from e
        raise EngineError("Add an Anthropic key in Settings to use Claude.", fatal=True) from e
    except TypeError as e:  # older SDKs raise this when no credentials resolve
        spend.adjust(-held)
        raise EngineError("Add an Anthropic key in Settings to use Claude.", fatal=True) from e
    # Instructions that repeat are cached: storing them costs a quarter more, reusing them a tenth.
    stored, reused = (getattr(reply.usage, f"cache_{x}_input_tokens", 0) or 0 for x in ("creation", "read"))
    spend.adjust((reply.usage.input_tokens + stored * 1.25 + reused * .1) * INPUT + reply.usage.output_tokens * OUTPUT - held)
    if reply.stop_reason == "refusal":
        raise EngineError(f"Claude declined to make {what}. Try rewording it.")
    if reply.stop_reason != "end_turn":
        raise EngineError(f"Claude could not finish {what} ({reply.stop_reason}). Try again.")
    try:
        return check(parse(next((b.text for b in reversed(reply.content) if b.type == "text"), "")))
    except (ValueError, KeyError, TypeError, AttributeError, IndexError) as e:
        raise EngineError(f"Claude sent {what} back incomplete ({e}). Try again.") from e
