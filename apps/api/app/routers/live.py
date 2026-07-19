"""Live negotiation over a WebSocket.

This is the inverse of the production flow. Normally Sero calls a mover and
negotiates the price down. Here the human plays the mover, so they can feel the
negotiator work against them and hear where it is weak.

The socket carries text. Speech to text and text to speech stay in the browser
for this harness, which keeps the loop free of voice credits while the tactics
are being tuned. The same state machine drives the real voice path, so nothing
learned here has to be rebuilt later.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.db import async_session
from app.llm import SpendGuardTripped
from app.models import Call, CallStatus, Job, NegotiationState, Quote, Vendor, _now
from app.negotiation import (
    agent_turn,
    extract_quote,
    next_state,
    research_rates,
    should_advance,
)
from app.negotiation.memory import should_refresh, summarise, summarise_all
from app.negotiation.openers import pick_opener

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/live", tags=["live"])

# The counterparty in a live session is the human, not a real mover. A fixed id
# keeps every practice call attributable to one vendor row instead of seeding a
# new one per session.
_PRACTICE_VENDOR_ID = "vendor_practice_human"

# Stand-in job used when the client opens a session without one. Lets the test
# page work on a cold database with no intake step.
DEMO_JOB = Job(
    origin="Brooklyn, NY",
    destination="Austin, TX",
    move_date="2026-08-15",
    home_size="2br",
    budget_target=3200.0,
    constraints=["binding estimate required", "no delivery window over 3 days"],
    notes="Third floor walkup at origin, elevator at destination. One piano.",
)


async def _load_job(job_id: str | None) -> Job:
    if not job_id:
        return DEMO_JOB
    async with async_session() as session:
        job = await session.get(Job, job_id)
        return job or DEMO_JOB


async def _open_call(job: Job) -> str | None:
    """Open a Call row for this session and return its id.

    Both of Call's foreign keys have to resolve, and a live session starts with
    neither: DEMO_JOB only ever existed in memory, and the human plays the
    vendor rather than picking one. So the job is persisted on first use and the
    counterparty is recorded as the practice vendor, which keeps these rows
    distinguishable from real outbound calls in the same table.

    Persistence is best effort. A database that is down should cost the user
    their history, not their call, so failures here are logged and swallowed.
    """
    try:
        async with async_session() as session:
            if not await session.get(Job, job.id):
                session.add(job)

            vendor = await session.get(Vendor, _PRACTICE_VENDOR_ID)
            if not vendor:
                session.add(
                    Vendor(
                        id=_PRACTICE_VENDOR_ID,
                        name="Practice (human)",
                        phone="",
                        persona_prompt="",
                    )
                )

            # The job and vendor rows have to exist before the call that points
            # at them. Without this the unit of work is free to order the call
            # insert first, and both foreign keys fail.
            await session.flush()

            call = Call(
                job_id=job.id,
                vendor_id=_PRACTICE_VENDOR_ID,
                status=CallStatus.IN_PROGRESS,
                state=NegotiationState.GREET,
                transcript=[],
                started_at=_now(),
            )
            session.add(call)
            await session.commit()
            return call.id
    except Exception:  # noqa: BLE001 - history is not worth failing a call over
        logger.exception("could not open a call row; continuing unsaved")
        return None


async def _save_progress(
    call_id: str | None,
    transcript: list[dict[str, str]],
    state: NegotiationState,
) -> None:
    """Mirror the in-memory transcript onto the Call row.

    Written on every turn rather than at the end, because the common way a call
    ends is the tab closing, and a transcript that only lands on a clean
    shutdown is a transcript that is usually lost.
    """
    if not call_id:
        return

    try:
        async with async_session() as session:
            call = await session.get(Call, call_id)
            if not call:
                return
            # Reassigned rather than mutated: SQLAlchemy tracks JSON columns by
            # identity, so appending in place does not mark the row dirty and
            # the write is silently dropped.
            call.transcript = list(transcript)
            call.state = state
            session.add(call)
            await session.commit()
    except Exception:  # noqa: BLE001
        logger.exception("could not save transcript progress")


async def _abandon_call(
    call_id: str | None,
    transcript: list[dict[str, str]],
    state: NegotiationState,
) -> None:
    """Close out a call whose socket dropped without an "end".

    No quote extraction here: nobody asked the call to finish, so there is no
    confirmed deal to score. But the status still has to move off in_progress,
    or a closed tab leaves the call reading as live forever and the board
    accumulates zombie "LIVE" cards across every practice session that ever
    got walked away from instead of hung up.
    """
    if not call_id:
        return

    try:
        async with async_session() as session:
            call = await session.get(Call, call_id)
            if not call or call.status != CallStatus.IN_PROGRESS:
                return

            call.transcript = list(transcript)
            call.state = state
            call.status = CallStatus.FAILED
            call.ended_at = _now()
            session.add(call)
            await session.commit()
    except Exception:  # noqa: BLE001
        logger.exception("could not close out an abandoned call")


async def _close_call(
    call_id: str | None,
    transcript: list[dict[str, str]],
    state: NegotiationState,
    quote: Any | None = None,
) -> None:
    """Mark the call finished and store the extracted quote alongside it."""
    if not call_id:
        return

    try:
        async with async_session() as session:
            call = await session.get(Call, call_id)
            if not call:
                return

            call.transcript = list(transcript)
            call.state = state
            call.status = CallStatus.COMPLETED
            call.ended_at = _now()

            # Summarised at the end rather than during, unlike the simulated
            # runner. The live path has a caller waiting on every turn, and
            # this is a model call; here nobody is listening any more.
            if transcript:
                try:
                    digest = await summarise_all(transcript)
                    call.summary = digest.model_dump()
                    call.summary_through = len(transcript)
                except Exception:  # noqa: BLE001 - a missing digest is cosmetic
                    logger.warning("could not summarise call %s", call_id)

            session.add(call)

            if quote is not None:
                data = quote.model_dump()
                session.add(
                    Quote(
                        call_id=call.id,
                        job_id=call.job_id,
                        vendor_id=call.vendor_id,
                        base_price=data.get("base_price"),
                        final_price=data.get("final_price"),
                        line_items=data.get("line_items") or [],
                        # Fees the vendor did not volunteer are the ones worth
                        # surfacing, so they are split out of the line items.
                        # Rekeyed on the way out: the extractor marks a fee with
                        # disclosed_upfront, the fee ledger reads
                        # disclosed_on_probe, and passing the item through
                        # unchanged drops it from that page.
                        hidden_fees=[
                            {
                                "label": item.get("label", ""),
                                "amount": item.get("amount", 0.0),
                                "disclosed_on_probe": True,
                            }
                            for item in (data.get("line_items") or [])
                            if not item.get("disclosed_upfront", True)
                        ],
                        insurance=data.get("insurance") or "",
                        cancellation_terms=data.get("cancellation_terms") or "",
                        binding=data.get("binding"),
                        crew_size=data.get("crew_size"),
                        eta_window=data.get("eta_window") or "",
                        red_flags=data.get("red_flags") or [],
                        confidence=data.get("confidence") or 0.0,
                    )
                )

            await session.commit()
    except Exception:  # noqa: BLE001
        logger.exception("could not close out the call")


async def _stream_agent_turn(
    websocket: WebSocket,
    job: Job,
    state: NegotiationState,
    transcript: list[dict[str, str]],
    market_rates: str,
    memory: str = "",
) -> str:
    """Stream one agent turn to the client and return the assembled text.
    
    Streaming is disabled for now. This fetches the full turn and sends it
    immediately, which avoids socket congestion and hanging issues.
    """
    await websocket.send_json({"type": "agent_turn_start", "state": state.value})

    text = await agent_turn(job, state, transcript, market_rates, memory)
    
    await websocket.send_json(
        {"type": "agent_turn", "text": text, "state": state.value}
    )
    return text


@router.websocket("/negotiate")
async def negotiate(websocket: WebSocket) -> None:
    """Full duplex negotiation. Client sends user turns, server sends agent turns.

    Client to server:
        {"type": "start", "job_id": "..."}   optional, defaults to DEMO_JOB
        {"type": "user_turn", "text": "..."}
        {"type": "end"}

    Server to client:
        {"type": "ready", "job": {...}, "state": "greet"}
        {"type": "agent_turn_start", "state": "..."}
        {"type": "agent_turn_delta", "text": "..."}          zero or more, in order
        {"type": "agent_turn", "text": "...", "state": "..."} full text, sent last
        {"type": "state_change", "from": "...", "to": "...", "reason": "..."}
        {"type": "quote", ...}
        {"type": "error", "detail": "..."}
    """
    await websocket.accept()

    transcript: list[dict[str, str]] = []
    call_id: str | None = None
    state = NegotiationState.GREET
    # Transcript index where the current state began. Bounds what the advance
    # judge looks at, so a satisfied earlier stage cannot keep re-satisfying.
    entered_at = 0
    rounds_used = 0
    job = DEMO_JOB
    market_rates = ""
    summarised_through = 0
    memory = ""

    try:
        while True:
            message: dict[str, Any] = await websocket.receive_json()
            kind = message.get("type")

            if kind == "start":
                job = await _load_job(message.get("job_id"))
                transcript = []
                state = NegotiationState.GREET
                entered_at = 0
                rounds_used = 0
                summarised_through = 0
                memory = ""
                call_id = await _open_call(job)

                # Once per call, not per turn. Returns an empty string when no
                # Tavily key is set, in which case the agent cites competition
                # without naming a figure.
                market_rates = (await research_rates(job)).as_leverage()

                await websocket.send_json(
                    {
                        "type": "ready",
                        "state": state.value,
                        "job": {
                            "origin": job.origin,
                            "destination": job.destination,
                            "move_date": job.move_date,
                            "home_size": job.home_size,
                            "budget_target": job.budget_target,
                        },
                    }
                )

                # The negotiator opens the call, the same as it would on a real
                # outbound dial.
                #
                # Taken from a fixed set rather than generated. The opener says
                # the same thing on every call by design -- the GREET goal
                # forbids naming job details, so there is nothing to generate
                # against -- and generating it anyway cost 1.6 to 3.5 seconds
                # of dead air before the caller heard a word, plus a synthesis
                # round trip. These are warmed into the speech cache at
                # startup, so the audio is already on disk.
                opener = pick_opener()

                await websocket.send_json(
                    {"type": "agent_turn_start", "state": state.value}
                )
                await websocket.send_json(
                    {"type": "agent_turn", "text": opener, "state": state.value}
                )

                transcript.append({"role": "agent", "text": opener})
                await _save_progress(call_id, transcript, state)
                continue

            if kind == "user_turn":
                text = (message.get("text") or "").strip()
                if not text:
                    continue

                # The human is the mover here, so their turn is a vendor turn.
                transcript.append({"role": "vendor", "text": text})
                # Saved before the reply is generated, not after: an agent turn
                # takes seconds, and a tab closed during one would otherwise
                # lose what the user just said.
                await _save_progress(call_id, transcript, state)

                # Advance before replying, so the reply is written for the stage
                # the call has actually reached. Evaluating after would spend a
                # turn restating the stage the mover just finished.
                #
                # The classifier and the reply are started together rather than
                # one after the other. Awaiting the verdict first put its full
                # latency in front of the first spoken word: measured at ~2.5s
                # of a 5.1s time to first token, heard by the caller as dead
                # air before the agent says anything at all.
                #
                # This is safe because the two do not depend on each other for
                # this turn. The verdict decides which stage the NEXT turn is
                # written for; the reply being generated now belongs to the
                # stage the call is already in. The one case where that is
                # wrong -- the call has just reached DONE and should say
                # nothing more -- is handled by discarding the reply below
                # rather than by waiting for permission to start it.
                verdict_task = asyncio.create_task(
                    should_advance(state, transcript, entered_at)
                )

                if should_refresh(transcript, summarised_through):
                    try:
                        summary = await summarise(transcript)
                        memory = summary.as_prompt()
                        summarised_through = len(transcript)
                    except Exception:
                        logger.warning("summary failed, continuing on window only")

                # The abort check has to happen before the reply is started,
                # not alongside it. Starting both concurrently is the right
                # trade for an ordinary turn -- the reply belongs to the stage
                # the call is already in, so the verdict only governs the next
                # one -- but an abort is the one verdict that invalidates the
                # turn being generated right now. The mover said they will not
                # do business; pitching the move at them again is exactly the
                # wrong reply, and generating it first and discarding it later
                # still costs the latency and can still reach the caller.
                #
                # Observed: a mover answering "you're contacting the wrong
                # person" twice and getting the same full move pitch back both
                # times, because each reply was already in flight when the
                # abort landed.
                verdict = await verdict_task

                if verdict.aborted and state is not NegotiationState.DONE:
                    state = NegotiationState.DONE
                    entered_at = len(transcript)

                    await websocket.send_json(
                        {
                            "type": "state_change",
                            "from": message.get("state", "discover"),
                            "to": NegotiationState.DONE.value,
                            "reason": verdict.reason,
                        }
                    )

                    # One short sign off rather than silence: the caller is
                    # owed an acknowledgement that the call is ending, and the
                    # prompt for DONE already says to add nothing further.
                    signoff = await _stream_agent_turn(
                        websocket, job, state, transcript, market_rates, memory
                    )
                    transcript.append({"role": "agent", "text": signoff})

                    quote = await extract_quote(transcript)
                    await _close_call(call_id, transcript, state, quote)
                    await websocket.send_json({"type": "quote", **quote.model_dump()})
                    continue

                reply_task = asyncio.create_task(
                    _stream_agent_turn(
                        websocket, job, state, transcript, market_rates, memory
                    )
                )

                # Held until the reply has finished streaming. The two tasks
                # share one socket, and a state_change interleaved between two
                # agent_turn_delta frames would land in the middle of the
                # sentence the client is assembling.
                pending_state_change: dict[str, str] | None = None

                if (verdict.aborted or verdict.goal_met) and state is not NegotiationState.DONE:
                    if verdict.aborted:
                        advanced = NegotiationState.DONE
                    else:
                        if state is NegotiationState.NEGOTIATE:
                            rounds_used += 1
                        advanced = next_state(state, rounds_used)

                    if advanced is not state:
                        pending_state_change = {
                            "type": "state_change",
                            "from": state.value,
                            "to": advanced.value,
                            "reason": verdict.reason,
                        }
                        state = advanced
                    # Whether we moved on or looped on negotiate, this stage
                    # starts fresh from here.
                    entered_at = len(transcript)

                if state is NegotiationState.DONE:
                    # The call ended on this turn. The reply already streamed
                    # to the client, so it is kept in the transcript rather
                    # than pretended away -- the caller heard it.
                    reply = await reply_task
                    transcript.append({"role": "agent", "text": reply})

                    if pending_state_change:
                        await websocket.send_json(pending_state_change)

                    quote = await extract_quote(transcript)
                    await _close_call(call_id, transcript, state, quote)
                    await websocket.send_json(
                        {"type": "quote", **quote.model_dump()}
                    )
                    continue

                reply = await reply_task

                if pending_state_change:
                    await websocket.send_json(pending_state_change)

                transcript.append({"role": "agent", "text": reply})
                await _save_progress(call_id, transcript, state)
                continue

            if kind == "end":
                quote = await extract_quote(transcript)
                await _close_call(call_id, transcript, state, quote)
                await websocket.send_json({"type": "quote", **quote.model_dump()})
                continue

    except WebSocketDisconnect:
        # The usual way a call ends: the tab closed. Keep whatever was said,
        # without spending an extraction on a call nobody asked to finish —
        # but still take it off the board as live, or it sits there forever.
        logger.info("live session closed after %d turns", len(transcript))
        await _abandon_call(call_id, transcript, state)
    except SpendGuardTripped as exc:
        await websocket.send_json({"type": "error", "detail": str(exc)})
    except Exception as exc:  # noqa: BLE001 - surface the failure to the UI
        logger.exception("live negotiation failed")
        await websocket.send_json({"type": "error", "detail": str(exc)})
