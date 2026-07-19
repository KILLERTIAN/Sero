from __future__ import annotations

import asyncio
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Response
from sqlmodel.ext.asyncio.session import AsyncSession
from sqlmodel import select

from app import conversations
from app.db import async_session, get_session
from app.models import Call, CallStatus, Job, Negotiation, NegotiationState, Quote, Vendor
from app.negotiation.runner import run_job
from app.schemas import CallCreate, CallRun

router = APIRouter(prefix="/calls", tags=["calls"])

# Sessions where a human plays the mover, opened from the practice harness at
# /live rather than a real outbound dial. They share the call table so the
# same state machine and persistence path cover both, but they are not a
# vendor negotiation and do not belong on a board built to show one.
_PRACTICE_VENDOR_IDS = {"vendor_practice_human", "vendor_live_practice"}


@router.post("", response_model=list[Call])
async def create_calls(
    payload: CallCreate, session: AsyncSession = Depends(get_session)
) -> list[Call]:
    """Queue one call per vendor. Empty vendor_ids fans out to every vendor."""
    job = await session.get(Job, payload.job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="job not found")

    vendor_ids = payload.vendor_ids
    if not vendor_ids:
        result = await session.exec(select(Vendor.id))
        vendor_ids = list(result.all())

    calls = [Call(job_id=job.id, vendor_id=vid) for vid in vendor_ids]
    session.add_all(calls)
    await session.commit()
    for call in calls:
        await session.refresh(call)
    return calls


@router.post("/run", status_code=202)
async def run_calls(
    payload: CallRun, session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    """Negotiate every queued call on a job against the simulated movers.

    Returns 202 and runs in the background: six negotiations is minutes of
    model calls, far past any sane HTTP timeout. Poll `GET /calls?job_id=` to
    watch the transcripts fill in -- progress is written per turn, so the board
    updates while the run is still going.
    """
    job = await session.get(Job, payload.job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="job not found")

    # A second run over the top of a live one would have two tasks writing the
    # same transcripts, and the later write wins turn by turn. The UI hides the
    # button during a run; this is the guard that actually holds.
    running = await session.exec(
        select(Call).where(
            Call.job_id == payload.job_id,
            Call.status == CallStatus.IN_PROGRESS,
        )
    )
    if running.first() is not None:
        raise HTTPException(status_code=409, detail="this job is already running")

    # Failed calls are picked up too. A call fails for reasons that have
    # nothing to do with the vendor -- a restart, a rate limit -- and without
    # this there is no way to retry one: it is not pending, so a re-run skips
    # it forever and the job is permanently short a quote. Retrying restarts
    # the conversation rather than resuming it, so the partial transcript is
    # cleared instead of being continued from a context that no longer exists.
    stmt = select(Call).where(
        Call.job_id == payload.job_id,
        Call.status.in_([CallStatus.PENDING, CallStatus.FAILED]),  # type: ignore[attr-defined]
        Call.vendor_id.not_in(_PRACTICE_VENDOR_IDS),  # type: ignore[attr-defined]
    )
    queued = list((await session.exec(stmt)).all())
    if not queued:
        return {"started": 0, "detail": "no queued calls on this job"}

    for call in queued:
        if call.status is CallStatus.FAILED:
            call.transcript = []
            call.state = NegotiationState.GREET
            call.status = CallStatus.PENDING
            call.ended_at = None
            session.add(call)
    await session.commit()

    pairs: list[tuple[Call, Vendor]] = []
    for call in queued:
        vendor = await session.get(Vendor, call.vendor_id)
        # A call whose vendor has been deleted has nobody to negotiate with.
        # Skipped rather than failed: the run should still cover the rest.
        if vendor is not None:
            pairs.append((call, vendor))

    if not pairs:
        raise HTTPException(status_code=409, detail="no vendors for these calls")

    # Its own session: the request's is closed the moment this returns, and the
    # run outlives the response by minutes.
    async def _run() -> None:
        async with async_session() as bg:
            job_bg = await bg.get(Job, payload.job_id)
            if job_bg is None:
                return
            reloaded = [
                (c, v)
                for c, v in [
                    (await bg.get(Call, call.id), await bg.get(Vendor, vendor.id))
                    for call, vendor in pairs
                ]
                if c is not None and v is not None
            ]
            await run_job(job_bg, reloaded, bg)

    asyncio.create_task(_run())

    return {"started": len(pairs), "job_id": payload.job_id}


@router.get("/{call_id}", response_model=Call)
async def get_call(call_id: str, session: AsyncSession = Depends(get_session)) -> Call:
    call = await session.get(Call, call_id)
    if call is None:
        raise HTTPException(status_code=404, detail="call not found")
    return call


@router.get("", response_model=list[Call])
async def list_calls(
    job_id: str | None = None, session: AsyncSession = Depends(get_session)
) -> list[Call]:
    stmt = select(Call)
    if job_id:
        stmt = stmt.where(Call.job_id == job_id)
    # Newest first: a call board is read from the top.
    stmt = stmt.order_by(Call.started_at.desc().nullslast())  # type: ignore[union-attr]
    result = await session.exec(stmt)
    return list(result.all())


@router.delete("/{call_id}", status_code=204)
async def delete_call(
    call_id: str, session: AsyncSession = Depends(get_session)
) -> Response:
    """Drop our record of a call.

    Only ours. The provider keeps its own copy of the conversation and the
    audio, so this clears the transcript from the archive rather than erasing
    the recording everywhere, and a later sync against the same conversation id
    would bring it back.
    """
    call = await session.get(Call, call_id)
    if call is None:
        # Deleting something already gone is the state the caller wanted.
        return Response(status_code=204)

    # Both FKs are NO ACTION, not CASCADE (no migration tool to set that at the
    # database level), so a Call with a Quote or Negotiation row still pointing
    # at it fails the delete with an IntegrityError -> 500 rather than the 204
    # the caller is expecting. Clear the dependents first, same transaction.
    quotes = (
        await session.exec(select(Quote).where(Quote.call_id == call_id))
    ).all()
    for quote in quotes:
        await session.delete(quote)

    negotiations = (
        await session.exec(select(Negotiation).where(Negotiation.call_id == call_id))
    ).all()
    for negotiation in negotiations:
        await session.delete(negotiation)

    await session.delete(call)
    await session.commit()
    return Response(status_code=204)


@router.post("/{call_id}/sync", response_model=Call)
async def sync_call(
    call_id: str, session: AsyncSession = Depends(get_session)
) -> Call:
    """Refresh a call from the provider's record of the conversation.

    Their transcript is authoritative for what was actually said: it is written
    from the audio, so it reflects corrections and interruptions that our own
    turn by turn record never sees.
    """
    call = await session.get(Call, call_id)
    if call is None:
        raise HTTPException(status_code=404, detail="call not found")
    if not call.provider_conversation_id:
        raise HTTPException(
            status_code=409, detail="call has no provider conversation to sync"
        )

    try:
        payload = await conversations.get_conversation(call.provider_conversation_id)
    except conversations.ConversationsUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"provider error: {exc}") from exc

    summary = conversations.summarise(payload)
    call.transcript = conversations.normalise_transcript(payload)
    call.has_audio = summary["has_audio"]
    call.duration_secs = summary["duration_secs"]

    session.add(call)
    await session.commit()
    await session.refresh(call)
    return call


@router.get("/{call_id}/audio")
async def call_audio(call_id: str, session: AsyncSession = Depends(get_session)):
    """Stream the recording.

    Proxied rather than redirected because reaching their API needs our key,
    which must not travel to the browser.
    """
    call = await session.get(Call, call_id)
    if call is None:
        raise HTTPException(status_code=404, detail="call not found")
    if not call.provider_conversation_id:
        raise HTTPException(status_code=404, detail="call has no recording")

    try:
        audio = await conversations.get_audio(call.provider_conversation_id)
    except conversations.ConversationsUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 404:
            raise HTTPException(
                status_code=404, detail="recording not available"
            ) from exc
        raise HTTPException(status_code=502, detail=f"provider error: {exc}") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"provider error: {exc}") from exc

    return Response(
        content=audio,
        media_type="audio/mpeg",
        headers={
            # Inline so the player can seek it rather than the browser
            # downloading it as a file.
            "Content-Disposition": f'inline; filename="call-{call_id}.mp3"',
            "Cache-Control": "private, max-age=3600",
            "Accept-Ranges": "bytes",
        },
    )
