"""OpenAI-compatible chat endpoint that ElevenLabs drives the call through.

This is the seam that lets their audio pipeline run the conversation while our
state machine keeps deciding what to say. They own speech to text, turn taking,
barge in and text to speech; we own negotiation, stage transitions and quote
extraction. Neither side has to know how the other works.

Latency is the whole point of this arrangement, so the response streams. Their
TTS begins speaking the first sentence while the rest is still being generated,
which is what makes it feel like Preview instead of a walkie talkie.

The conversation state is keyed by their conversation id and held in memory:
a call is short lived and inherently single process, so a table would add
persistence we would have to invalidate without buying anything.
"""

from __future__ import annotations

import json
import logging
import re
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any
from hashlib import sha256
from uuid import uuid4

from fastapi import APIRouter, Header, HTTPException, Request
from fastapi.responses import StreamingResponse

from app.config import settings
from app.db import async_session
from app.llm import Tier, get_client, model_for
from app.models import Call, CallStatus, Job, NegotiationState, Quote, Vendor, _now
from app.negotiation import (
    build_system_prompt,
    extract_quote,
    next_state,
    rates_for_job,
    should_advance,
)
from app.negotiation.guardrails import screen_turn
from app.negotiation.memory import WINDOW, should_refresh, summarise

logger = logging.getLogger(__name__)

# End of a spoken clause. A decimal point inside a number is not one, so the
# lookahead requires whitespace after: "3,200. And" splits, "3.5" does not.
_SENTENCE_END = re.compile(r"[.!?]['\")\]]?(?=\s)")


def _last_sentence_end(text: str) -> int | None:
    """Index just past the final complete sentence, or None if there is none."""
    matches = list(_SENTENCE_END.finditer(text))
    return matches[-1].end() if matches else None

router = APIRouter(prefix="/v1", tags=["llm-shim"])


@dataclass
class CallState:
    """Negotiation progress for one live conversation."""

    job: Job
    market_rates: str = ""
    state: NegotiationState = NegotiationState.GREET
    entered_at: int = 0
    rounds_used: int = 0

    # Rolling summary of turns older than the verbatim window, and how far it
    # covers. Held on the call because this router is stateless per request:
    # each turn arrives as a fresh POST, so anything not stored here is gone.
    memory: str = ""
    summarised_through: int = 0
    transcript: list[dict[str, str]] = field(default_factory=list)
    updated_at: float = field(default_factory=time.time)

    # The Call row this conversation is being written to. In memory state is
    # what drives the call, but it dies with the process, so the row is the
    # thing that survives to be read back on a detail page.
    call_id: str | None = None


# Keyed by ElevenLabs conversation id. Bounded by _reap below so a long running
# process does not accumulate finished calls.
_calls: dict[str, CallState] = {}
_CALL_TTL_SECONDS = 3600

# The counterparty on a live call is whoever is playing the mover, not a real
# company. One fixed row keeps every practice call attributable instead of
# seeding a vendor per session.
_LIVE_VENDOR_ID = "vendor_live_practice"


def _reap() -> None:
    cutoff = time.time() - _CALL_TTL_SECONDS
    for key in [k for k, v in _calls.items() if v.updated_at < cutoff]:
        _calls.pop(key, None)


def get_call(conversation_id: str) -> CallState | None:
    return _calls.get(conversation_id)


async def _load_job(job_id: str | None) -> Job:
    """The job under negotiation, falling back to the demo move.

    Dynamic variables are configured per agent, so a Preview session arrives
    without a job id. Falling back keeps the agent testable from the dashboard.
    """
    if job_id:
        async with async_session() as session:
            job = await session.get(Job, job_id)
            if job is not None:
                return job

    from app.routers.live import DEMO_JOB

    return DEMO_JOB


async def _open_call_row(job: Job) -> str | None:
    """Create the Call this conversation writes into.

    Best effort on purpose: a database that is down should degrade the record
    of the call, not drop the call itself. The negotiation runs entirely from
    the in memory state either way.
    """
    try:
        async with async_session() as session:
            # The demo job is a module level object with no row behind it, so a
            # foreign key to it would not resolve. Persist it on first use.
            if await session.get(Job, job.id) is None:
                session.add(job)
                await session.commit()

            vendor = await session.get(Vendor, _LIVE_VENDOR_ID)
            if vendor is None:
                session.add(
                    Vendor(id=_LIVE_VENDOR_ID, name="Live practice (you)", phone="")
                )
                await session.commit()

            call = Call(
                job_id=job.id,
                vendor_id=_LIVE_VENDOR_ID,
                status=CallStatus.IN_PROGRESS,
                state=NegotiationState.GREET,
                started_at=_now(),
                source="live",
            )
            session.add(call)
            await session.commit()
            await session.refresh(call)
            return call.id
    except Exception:
        logger.exception("could not open call row; continuing without persistence")
        return None


async def _persist(call: CallState) -> None:
    """Mirror the live state onto the Call row.

    Written every turn rather than once at the end because a practice call is
    usually abandoned rather than hung up cleanly, and a transcript that only
    exists on a clean exit is a transcript that is usually missing.
    """
    if call.call_id is None:
        return

    try:
        async with async_session() as session:
            row = await session.get(Call, call.call_id)
            if row is None:
                return

            row.transcript = list(call.transcript)
            row.state = call.state
            session.add(row)
            await session.commit()
    except Exception:
        logger.exception("could not persist call %s", call.call_id)


def _transcript_from(messages: list[dict[str, Any]]) -> list[dict[str, str]]:
    """Our transcript shape, rebuilt from the history they send.

    Their system message carries the prompt we generated, so it is dropped:
    only the spoken turns matter to the stage judge.
    """
    turns: list[dict[str, str]] = []
    for message in messages:
        role = message.get("role")
        content = (message.get("content") or "").strip()
        if not content or role not in {"user", "assistant"}:
            continue
        turns.append(
            {"role": "agent" if role == "assistant" else "vendor", "text": content}
        )
    return turns


def _conversation_key(messages: list[dict[str, Any]]) -> str:
    """Stable id for a call, derived from how it opened.

    The opening exchange never changes once a conversation is under way, so
    hashing it identifies the call across requests without needing an id that
    ElevenLabs does not send. Two calls that happen to open identically share
    state, which is harmless: the history they send still drives every turn.
    """
    spoken = _transcript_from(messages)
    if not spoken:
        # Pre-greeting request. One conversation is ever in this position at a
        # time, so a fixed key is enough to start it.
        return "opening"

    seed = "|".join(f"{t['role']}:{t['text']}" for t in spoken[:2])
    return sha256(seed.encode()).hexdigest()[:24]


def _sse(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload)}\n\n"


def _chunk(chunk_id: str, model: str, delta: dict[str, Any], finish: str | None = None):
    return {
        "id": chunk_id,
        "object": "chat.completion.chunk",
        "created": int(time.time()),
        "model": model,
        "choices": [{"index": 0, "delta": delta, "finish_reason": finish}],
    }


@router.post("/chat/completions")
async def chat_completions(
    request: Request,
    authorization: str | None = Header(default=None),
) -> StreamingResponse:
    """Answer one turn of a live call as our negotiator.

    Shaped like OpenAI's streaming chat API because that is the contract
    ElevenLabs speaks. Only the fields their client actually sends are honoured.
    """
    # This endpoint is reachable from the public internet through the tunnel, so
    # it is only open when a secret is configured and matches.
    expected = settings.custom_llm_secret
    if not expected:
        raise HTTPException(
            status_code=503,
            detail="custom LLM endpoint is disabled: set CUSTOM_LLM_SECRET",
        )
    if authorization != f"Bearer {expected}":
        raise HTTPException(status_code=401, detail="unauthorized")

    body = await request.json()
    messages: list[dict[str, Any]] = body.get("messages") or []

    # ElevenLabs sends no conversation id, but it does send the full message
    # history on every request, so the dialogue itself identifies the call. The
    # first exchange is stable for the life of a conversation and distinct
    # between conversations, which is exactly what a key needs to be.
    conversation_id = _conversation_key(messages)

    _reap()
    call = _calls.get(conversation_id)

    # The key is "opening" until the first exchange exists, then becomes a hash
    # of it. Carry that first call forward rather than restarting it, or the
    # negotiator loses its stage the moment the mover speaks.
    if call is None and conversation_id != "opening":
        opening = _calls.pop("opening", None)
        if opening is not None:
            call = opening
            _calls[conversation_id] = call

    if call is None:
        job = await _load_job(None)
        async with async_session() as session:
            rates = await rates_for_job(job, session)
        call = CallState(job=job, market_rates=rates.as_leverage())
        call.call_id = await _open_call_row(job)
        _calls[conversation_id] = call
        logger.info(
            "live call %s started (row %s)", conversation_id[:12], call.call_id
        )

    # Their history is authoritative for what was said: it survives our restarts
    # and reflects what the caller actually heard, including turns cut short by
    # a barge in. Rebuilding from it each time keeps the two sides in step
    # rather than accumulating a parallel record that can drift.
    call.transcript = _transcript_from(messages)
    call.updated_at = time.time()

    # Advance before answering, so the reply is written for the stage the call
    # has actually reached.
    state_change: dict[str, str] | None = None
    if call.transcript:
        verdict = await should_advance(call.state, call.transcript, call.entered_at)
        if verdict.goal_met and call.state is not NegotiationState.DONE:
            if call.state is NegotiationState.NEGOTIATE:
                call.rounds_used += 1

            advanced = next_state(call.state, call.rounds_used)
            if advanced is not call.state:
                state_change = {"from": call.state.value, "to": advanced.value}
                call.state = advanced
            call.entered_at = len(call.transcript)

    if state_change:
        logger.info(
            "live call %s: %s -> %s",
            conversation_id[:12],
            state_change["from"],
            state_change["to"],
        )

    system_prompt = build_system_prompt(
        call.job, call.state, call.market_rates, call.memory
    )

    # Rebuilt from our own record rather than passed through, so the negotiator
    # sees the same history the state machine judged.
    turns: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
    for turn in call.transcript[-WINDOW:]:
        turns.append(
            {
                "role": "assistant" if turn["role"] == "agent" else "user",
                "content": turn["text"],
            }
        )
    if not call.transcript:
        turns.append(
            {"role": "user", "content": "[The mover has just picked up the phone.]"}
        )

    model = model_for(Tier.FAST)
    chunk_id = f"chatcmpl-{uuid4().hex[:24]}"

    async def stream() -> AsyncIterator[str]:
        spoken: list[str] = []

        yield _sse(_chunk(chunk_id, model, {"role": "assistant"}))

        try:
            completion = await get_client().chat.completions.create(
                model=model,
                messages=turns,  # type: ignore[arg-type]
                max_completion_tokens=2000,
                reasoning_effort="low",
                stream=True,
            )

            # Guardrails need a whole clause to judge, but a token already sent
            # is already spoken. So release on sentence boundaries: hold the
            # current clause, screen it, then forward it. Time to first audio
            # moves by one sentence rather than by the whole turn, which is
            # what a full buffer would have cost against the 8s timeout.
            pending = ""
            withheld = False

            async for part in completion:
                if not part.choices:
                    continue
                piece = part.choices[0].delta.content
                if not piece:
                    continue

                pending += piece
                boundary = _last_sentence_end(pending)
                if boundary is None:
                    continue

                clause, pending = pending[:boundary], pending[boundary:]
                screened, tripped = screen_turn(clause, speaker="agent")

                if tripped and screened != clause:
                    # A withheld clause ends the turn: the rest of the sentence
                    # was written to follow the part we refused to say, so
                    # letting it through produces a reply to nothing.
                    spoken.append(screened)
                    yield _sse(_chunk(chunk_id, model, {"content": screened}))
                    withheld = True
                    break

                spoken.append(clause)
                yield _sse(_chunk(chunk_id, model, {"content": clause}))

            # Whatever did not end in a full stop.
            if pending.strip() and not withheld:
                screened, _ = screen_turn(pending, speaker="agent")
                spoken.append(screened)
                yield _sse(_chunk(chunk_id, model, {"content": screened}))

        except Exception:
            logger.exception("live call %s turn failed", conversation_id[:12])
            # Say something rather than dropping the call into silence.
            fallback = "Sorry, could you say that again?"
            spoken.append(fallback)
            yield _sse(_chunk(chunk_id, model, {"content": fallback}))

        # Recorded for the state endpoint the UI reads. The next request rebuilds
        # the transcript from their history regardless, so this is a mirror
        # rather than the source of truth.
        reply = "".join(spoken).strip()
        if reply:
            call.transcript.append({"role": "agent", "text": reply})
        call.updated_at = time.time()

        # After the reply is on the wire, so persistence never delays speech.
        await _persist(call)

        # Same argument for the summary, and more so: this is a model call, and
        # the caller is listening. Refreshed here it costs the silence between
        # turns rather than the 8s budget for this one, and it is ready for the
        # next turn either way.
        if should_refresh(call.transcript, call.summarised_through):
            try:
                call.memory = (await summarise(call.transcript)).as_prompt()
                call.summarised_through = len(call.transcript)
            except Exception:
                logger.warning(
                    "live call %s: summary failed, continuing on window only",
                    conversation_id[:12],
                )

        yield _sse(_chunk(chunk_id, model, {}, finish="stop"))
        yield "data: [DONE]\n\n"

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/calls/{conversation_id}/state")
async def call_state(conversation_id: str) -> dict[str, Any]:
    """Live negotiation state, so the UI can mirror a call it is not driving."""
    call = _calls.get(conversation_id)
    if call is None:
        raise HTTPException(status_code=404, detail="unknown conversation")

    return {
        "conversation_id": conversation_id,
        "state": call.state.value,
        "rounds_used": call.rounds_used,
        "turns": len(call.transcript),
        "transcript": call.transcript,
        "market_rates": call.market_rates,
    }


@router.post("/calls/{conversation_id}/quote")
async def call_quote(conversation_id: str) -> dict[str, Any]:
    """Extract the structured quote from a finished live call."""
    call = _calls.get(conversation_id)
    if call is None:
        raise HTTPException(status_code=404, detail="unknown conversation")

    quote = await extract_quote(call.transcript)

    # Extraction is the end of the call in practice: it is what the UI asks for
    # once there is nothing left to negotiate.
    if call.call_id is not None:
        try:
            async with async_session() as session:
                row = await session.get(Call, call.call_id)
                if row is not None:
                    row.transcript = list(call.transcript)
                    row.state = call.state
                    row.status = CallStatus.COMPLETED
                    row.ended_at = _now()
                    session.add(row)

                    session.add(
                        Quote(
                            call_id=row.id,
                            job_id=row.job_id,
                            vendor_id=row.vendor_id,
                            base_price=quote.base_price,
                            final_price=quote.final_price,
                            line_items=[i.model_dump() for i in quote.line_items],
                            insurance=quote.insurance,
                            binding=quote.binding,
                            crew_size=quote.crew_size,
                            eta_window=quote.eta_window,
                            red_flags=list(quote.red_flags),
                            confidence=quote.confidence,
                        )
                    )
                    await session.commit()
        except Exception:
            logger.exception("could not save quote for call %s", call.call_id)

    return quote.model_dump()
