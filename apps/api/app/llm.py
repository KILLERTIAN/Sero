"""Single entry point for OpenAI calls.

Everything goes through here so model selection, usage accounting and the
spend guard exist in one place rather than being duplicated per module.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, TypeVar

from openai import AsyncOpenAI
from pydantic import BaseModel

from app.config import settings

logger = logging.getLogger(__name__)

TModel = TypeVar("TModel", bound=BaseModel)


class Tier(str, Enum):
    """Which model tier a call should use.

    REASONING for negotiation decisions, FAST for high volume dialogue,
    EXTRACTION for pulling structured data out of text.
    """

    REASONING = "reasoning"
    FAST = "fast"
    EXTRACTION = "extraction"


_TIER_MODELS: dict[Tier, str] = {}


def model_for(tier: Tier) -> str:
    if not _TIER_MODELS:
        _TIER_MODELS.update(
            {
                Tier.REASONING: settings.reasoning_model,
                Tier.FAST: settings.fast_model,
                Tier.EXTRACTION: settings.extraction_model,
            }
        )
    return _TIER_MODELS[tier]


@dataclass
class Usage:
    """Per-process token accounting. Development visibility, not billing."""

    calls: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    by_model: dict[str, int] = field(default_factory=dict)

    def record(self, model: str, prompt: int, completion: int) -> None:
        self.calls += 1
        self.prompt_tokens += prompt
        self.completion_tokens += completion
        self.by_model[model] = self.by_model.get(model, 0) + 1

    def snapshot(self) -> dict[str, Any]:
        return {
            "calls": self.calls,
            "prompt_tokens": self.prompt_tokens,
            "completion_tokens": self.completion_tokens,
            "by_model": dict(self.by_model),
        }


usage = Usage()


class SpendGuardTripped(RuntimeError):
    """Raised when the per-process call budget is exhausted."""


_client: AsyncOpenAI | None = None


def get_client() -> AsyncOpenAI:
    global _client
    if _client is None:
        if not settings.openai_api_key:
            raise RuntimeError("OPENAI_API_KEY is not set")
        _client = AsyncOpenAI(api_key=settings.openai_api_key)
    return _client


# Reasoning models bill thinking against the same ceiling as visible output, so
# a caller asking for 200 tokens of speech can get an empty string when all 200
# go to reasoning. This floor buys room for both without letting replies sprawl.
_MIN_COMPLETION_TOKENS = 2000


def _budget_for(max_tokens: int) -> int:
    return max(max_tokens, _MIN_COMPLETION_TOKENS)


def _check_budget() -> None:
    limit = settings.max_llm_calls_per_run
    if limit and usage.calls >= limit:
        raise SpendGuardTripped(
            f"LLM call budget of {limit} exhausted this process. "
            "Raise MAX_LLM_CALLS_PER_RUN or restart."
        )


async def complete(
    *,
    tier: Tier,
    messages: list[dict[str, str]],
    max_tokens: int = 800,
    reasoning_effort: str = "minimal",
) -> str:
    """Plain text completion.

    max_completion_tokens covers reasoning tokens as well as visible output on
    the gpt-5 family, so a tight cap can be fully consumed by reasoning and
    return an empty string. _budget_for keeps enough headroom for both.
    """
    _check_budget()
    model = model_for(tier)
    resp = await get_client().chat.completions.create(
        model=model,
        messages=messages,  # type: ignore[arg-type]
        max_completion_tokens=_budget_for(max_tokens),
        reasoning_effort=reasoning_effort,  # type: ignore[arg-type]
    )
    if resp.usage:
        usage.record(model, resp.usage.prompt_tokens, resp.usage.completion_tokens)
    return resp.choices[0].message.content or ""


async def complete_stream(
    *,
    tier: Tier,
    messages: list[dict[str, str]],
    max_tokens: int = 800,
    reasoning_effort: str = "minimal",
) -> AsyncIterator[str]:
    """Text completion, yielded as it is generated.

    Same budget and accounting as complete(), just spread across the stream
    instead of paid in one lump at the end -- include_usage on the final chunk
    is what makes that possible, since a streamed response otherwise reports
    no usage at all.
    """
    _check_budget()
    model = model_for(tier)
    stream = await get_client().chat.completions.create(
        model=model,
        messages=messages,  # type: ignore[arg-type]
        max_completion_tokens=_budget_for(max_tokens),
        reasoning_effort=reasoning_effort,  # type: ignore[arg-type]
        stream=True,
        stream_options={"include_usage": True},
    )

    async for chunk in stream:
        if chunk.usage:
            usage.record(model, chunk.usage.prompt_tokens, chunk.usage.completion_tokens)
        if not chunk.choices:
            continue
        delta = chunk.choices[0].delta.content
        if delta:
            yield delta


async def complete_structured(
    *,
    tier: Tier,
    messages: list[dict[str, str]],
    schema: type[TModel],
    max_tokens: int = 1200,
    reasoning_effort: str = "minimal",
) -> TModel:
    """Completion parsed into a pydantic model via structured outputs.

    Preferred over hand-parsing JSON: the model is constrained to the schema,
    so quote extraction cannot silently return malformed data.
    """
    _check_budget()
    model = model_for(tier)
    resp = await get_client().chat.completions.parse(
        model=model,
        messages=messages,  # type: ignore[arg-type]
        response_format=schema,
        max_completion_tokens=_budget_for(max_tokens),
        reasoning_effort=reasoning_effort,  # type: ignore[arg-type]
    )
    if resp.usage:
        usage.record(model, resp.usage.prompt_tokens, resp.usage.completion_tokens)

    parsed = resp.choices[0].message.parsed
    if parsed is None:
        raise ValueError(f"{model} returned no parsable {schema.__name__}")
    return parsed


async def close_client() -> None:
    global _client
    if _client is not None:
        await _client.close()
    _client = None
