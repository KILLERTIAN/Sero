"""Drives a queued call to completion against a simulated mover.

The third way a call can run. The other two both need a live counterparty --
`/live` needs a human at a keyboard, `llm_shim` needs ElevenLabs driving the
turns -- which meant a job created from intake fanned out to N pending rows and
then nothing happened to them. Every piece needed to close that loop already
existed and had no caller: `build_vendor_prompt` for the persona, `vendor_turn`
for its replies, `agent_turn` and `should_advance` for ours.

This is a simulation, not a phone call, and the row it writes says so
(`source="simulated"`). It exists so the pipeline can be exercised end to end
without six humans, not to pass itself off as a real negotiation.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlmodel.ext.asyncio.session import AsyncSession

from app.models import Call, CallStatus, Job, NegotiationState, Vendor
from app.negotiation.extractor import extract_quote
from app.negotiation.market import rates_for_job
from app.negotiation.persistence import close_call
from app.negotiation.prompts import build_vendor_prompt
from app.negotiation.ranker import rank_job
from app.negotiation.memory import should_refresh, summarise, summarise_all
from app.negotiation.state_machine import (
    agent_turn,
    next_state,
    should_advance,
    vendor_turn,
)

logger = logging.getLogger(__name__)

# A call that cannot reach DONE is a bug in the exit criteria, not something to
# discover by watching the token bill. Each stage is separately bounded inside
# should_advance; this is the backstop for the whole call.
_MAX_TURNS = 40


def _now() -> datetime:
    return datetime.now(timezone.utc)


async def run_call(
    call: Call,
    job: Job,
    vendor: Vendor,
    session: AsyncSession,
) -> Call:
    """Play a full negotiation and persist everything it produced.

    Progress is written on every turn rather than at the end. A run that dies
    halfway through -- a rate limit, a restart -- should leave the turns it did
    get, for the same reason the live path saves per turn: a transcript that
    only survives a clean finish is one that is usually missing.
    """
    market_rates = (await rates_for_job(job, session)).as_leverage()
    persona = build_vendor_prompt(vendor.persona_prompt, job)

    transcript: list[dict[str, str]] = list(call.transcript or [])
    state = call.state
    entered_at = len(transcript)
    rounds_used = 0

    # Compressed record of turns older than the verbatim window, rebuilt
    # periodically. Empty until the call outgrows the window.
    memory = ""
    summarised_through = 0

    call.status = CallStatus.IN_PROGRESS
    call.started_at = call.started_at or _now()
    session.add(call)
    await session.commit()

    try:
        while state is not NegotiationState.DONE and len(transcript) < _MAX_TURNS:
            # Refresh the rolling summary before speaking, so a long call keeps
            # the numbers and refusals that have fallen out of the verbatim
            # window. No-ops until the call is longer than the window, then
            # runs every few turns rather than every turn.
            if should_refresh(transcript, summarised_through):
                try:
                    digest = await summarise(transcript)
                    memory = digest.as_prompt()
                    summarised_through = len(transcript)

                    # Persisted as well as prompted with. The agent needs it to
                    # remember; the transcript pages need it to show a reader
                    # what happened without making them read 40 turns.
                    call.summary = digest.model_dump()
                    call.summary_through = summarised_through
                except Exception:
                    # A failed summary degrades to the plain window, which is
                    # the behaviour this call had before memory existed. Not
                    # worth losing a negotiation over.
                    logger.warning("summary failed, continuing on window only")

            ours = await agent_turn(job, state, transcript, market_rates, memory)
            transcript.append({"role": "agent", "text": ours, "state": state.value})

            theirs = await vendor_turn(persona, transcript)
            transcript.append({"role": "vendor", "text": theirs, "state": state.value})

            await _save(call, transcript, state, session)

            verdict = await should_advance(state, transcript, entered_at)
            if verdict.aborted or verdict.goal_met:
                if verdict.aborted:
                    advanced = NegotiationState.DONE
                else:
                    if state is NegotiationState.NEGOTIATE:
                        rounds_used += 1
                    advanced = next_state(state, rounds_used)
                    
                if advanced is not state:
                    entered_at = len(transcript)
                state = advanced

        quote = await extract_quote(transcript) if transcript else None

        # A final pass over the whole call. Without this a call shorter than
        # the rolling window never gets summarised at all -- should_refresh is
        # false until the transcript outgrows the window -- and most calls are
        # shorter than that, so the transcript pages would show a summary only
        # for the long ones.
        if transcript:
            try:
                digest = await summarise_all(transcript)
                call.summary = digest.model_dump()
                call.summary_through = len(transcript)
            except Exception:
                logger.warning("final summary failed for call %s", call.id)

    except Exception:
        # The turns already spoken are worth more than a clean failure. Mark it
        # failed so the board does not show it as live forever, keep what was
        # said, and let the caller see which calls did not finish.
        logger.exception("call %s failed mid-run", call.id)
        call.transcript = list(transcript)
        call.state = state
        call.status = CallStatus.FAILED
        call.ended_at = _now()
        session.add(call)
        await session.commit()
        raise

    return await close_call(
        call=call,
        transcript=transcript,
        state=NegotiationState.DONE,
        quote=quote,
        session=session,
    )


async def _save(
    call: Call,
    transcript: list[dict[str, str]],
    state: NegotiationState,
    session: AsyncSession,
) -> None:
    # Reassigned rather than mutated: SQLAlchemy tracks JSON columns by
    # identity, so appending in place leaves the row clean and the write is
    # silently dropped.
    call.transcript = list(transcript)
    call.state = state
    session.add(call)
    await session.commit()


async def run_job(
    job: Job,
    calls: list[tuple[Call, Vendor]],
    session: AsyncSession,
) -> dict[str, int]:
    """Run every queued call on a job, one after another.

    Sequential rather than concurrent, deliberately. These share one AsyncSession
    -- which is not safe to use from concurrent tasks -- and the calls also share
    a per-process LLM budget that parallel runs would race through. Six calls is
    a demo, not a workload.
    """
    completed = 0
    failed = 0

    for call, vendor in calls:
        try:
            await run_call(call, job, vendor, session)
            completed += 1
        except Exception:  # noqa: BLE001 - one bad call must not stop the rest
            logger.exception("call %s did not finish", call.id)
            failed += 1

    # Rank once at the end rather than after each call: a ranking built from
    # two of six quotes would be published, read, and then silently replaced.
    ranked = 0
    if completed:
        try:
            if await rank_job(job, session):
                ranked = 1
        except Exception:  # noqa: BLE001 - the calls still happened
            logger.exception("could not rank job %s", job.id)

    return {"completed": completed, "failed": failed, "ranked": ranked}
