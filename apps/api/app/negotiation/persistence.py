"""Closing a call and storing what it produced.

Extracted from routers/live.py so the simulated runner and the live socket
close a call the same way. The hidden-fee rekey below is the reason this is
shared rather than copied: it is a silent, easy-to-miss transformation, and a
second hand-written copy would drift from it.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models import Call, CallStatus, NegotiationState, Quote


def _now() -> datetime:
    return datetime.now(timezone.utc)


def quote_row(call: Call, quote: Any) -> Quote:
    """The extractor's output as the row the comparison pages read."""
    data = quote.model_dump()

    return Quote(
        call_id=call.id,
        job_id=call.job_id,
        vendor_id=call.vendor_id,
        base_price=data.get("base_price"),
        final_price=data.get("final_price"),
        line_items=data.get("line_items") or [],
        # Fees the vendor did not volunteer are the ones worth surfacing, so
        # they are split out of the line items. Rekeyed on the way out: the
        # extractor marks a fee with disclosed_upfront, the fee ledger reads
        # disclosed_on_probe, and passing the item through unchanged drops it
        # from that page.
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


async def recover_stranded_calls(session: AsyncSession) -> int:
    """Close calls left mid-run by a restart. Returns how many.

    Safe to run at startup because nothing is in flight yet: any row still
    marked in_progress at boot belongs to a process that no longer exists. A
    run cannot be resumed -- the transcript so far is in the database but the
    model context that produced it is gone -- so the row is failed rather than
    re-queued, keeping the turns it did get.
    """
    stmt = select(Call).where(Call.status == CallStatus.IN_PROGRESS)
    stranded = list((await session.exec(stmt)).all())

    for call in stranded:
        call.status = CallStatus.FAILED
        call.ended_at = _now()
        session.add(call)

    if stranded:
        await session.commit()

    return len(stranded)


async def close_call(
    *,
    call: Call,
    transcript: list[dict[str, str]],
    state: NegotiationState,
    quote: Any | None,
    session: AsyncSession,
) -> Call:
    """Mark a call finished and store its quote alongside it."""
    call.transcript = list(transcript)
    call.state = state
    call.status = CallStatus.COMPLETED
    call.ended_at = _now()
    session.add(call)

    if quote is not None:
        session.add(quote_row(call, quote))

    await session.commit()
    await session.refresh(call)
    return call
