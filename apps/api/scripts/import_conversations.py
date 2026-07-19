"""Import past ElevenLabs conversations as Call rows.

Calls made before the shim persisted anything still exist on their side, so the
history is recoverable. Run once to backfill; safe to re-run, since a
conversation already imported is updated in place rather than duplicated.

    python -m scripts.import_conversations
"""

from __future__ import annotations

import asyncio
import sys
from datetime import datetime, timezone

from sqlmodel import select

from app import conversations
from app.db import async_session, init_db
from app.models import Call, CallStatus, Job, NegotiationState, Vendor

VENDOR_ID = "vendor_live_practice"


async def main() -> int:
    await init_db()

    try:
        listing = await conversations.list_conversations(page_size=50)
    except conversations.ConversationsUnavailable as exc:
        print(f"cannot import: {exc}")
        return 1

    if not listing:
        print("no conversations found for this agent")
        return 0

    async with async_session() as session:
        job = (await session.exec(select(Job))).first()
        if job is None:
            from app.routers.live import DEMO_JOB

            job = DEMO_JOB
            session.add(job)
            await session.commit()
            await session.refresh(job)

        if await session.get(Vendor, VENDOR_ID) is None:
            session.add(Vendor(id=VENDOR_ID, name="Live practice (you)"))
            await session.commit()

        imported = updated = skipped = 0

        for entry in listing:
            conversation_id = entry.get("conversation_id")
            if not conversation_id:
                continue

            payload = await conversations.get_conversation(conversation_id)
            turns = conversations.normalise_transcript(payload)

            # A call with nothing said is a dial that never connected. Keeping
            # them would fill the board with empty rows.
            if len(turns) < 2:
                skipped += 1
                continue

            summary = conversations.summarise(payload)
            existing = (
                await session.exec(
                    select(Call).where(
                        Call.provider_conversation_id == conversation_id
                    )
                )
            ).first()

            started = None
            if summary["started_at_unix"]:
                started = datetime.fromtimestamp(
                    summary["started_at_unix"], tz=timezone.utc
                )

            call = existing or Call(
                job_id=job.id,
                vendor_id=VENDOR_ID,
                provider_conversation_id=conversation_id,
                source="live",
            )
            call.transcript = turns
            call.has_audio = summary["has_audio"]
            call.duration_secs = summary["duration_secs"]
            call.started_at = started
            call.status = (
                CallStatus.COMPLETED
                if summary["status"] == "done"
                else CallStatus.FAILED
            )
            # The stage a finished call ended in is not in their payload, and
            # inferring it from the text would be a guess. Left at the default.
            call.state = call.state or NegotiationState.GREET

            session.add(call)
            if existing:
                updated += 1
            else:
                imported += 1

        await session.commit()

    print(f"imported {imported}, updated {updated}, skipped {skipped} (too short)")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
