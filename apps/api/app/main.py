from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.db import async_session, init_db
from app.llm import close_client
from app.negotiation.persistence import recover_stranded_calls
from app.routers import calls, jobs, live, llm_shim, quotes, usage, vendors, voice
from app.seeds import seed_vendors
from app.voice import get_provider, reset_provider

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


async def warm_speech_cache() -> None:
    """Pre-render the lines every call says, so they play from disk."""
    from app.negotiation.openers import OPENERS
    from app.voice import cache as speech_cache

    try:
        warmed = await speech_cache.warm([(line, None) for line in OPENERS])
        if warmed:
            logger.info("warmed %d opening lines into the speech cache", warmed)
    except Exception:  # noqa: BLE001 - never fail a boot over a cache
        logger.debug("speech cache warm failed", exc_info=True)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    await init_db()
    async with async_session() as session:
        added = await seed_vendors(session)
        if added:
            logger.info("seeded %d vendors", added)

        # A simulated run lives in an asyncio task, so a restart kills it
        # mid-call and leaves the row reading in_progress forever -- the board
        # shows a call as live that nobody is on, and the double-run guard
        # refuses to start the job again. Nothing can resume the run, so the
        # honest state is failed, with whatever turns it managed kept.
        stranded = await recover_stranded_calls(session)
        if stranded:
            logger.info("closed %d calls stranded by a restart", stranded)

    get_provider()

    # Render the fixed lines into the speech cache before anyone calls, in the
    # background so startup is not blocked on the provider. Without it the
    # first call of a fresh process still pays a full synthesis round trip on
    # its opener, which is exactly the call where the delay is most visible.
    asyncio.create_task(warm_speech_cache())

    yield
    await reset_provider()
    await close_client()


app = FastAPI(title=settings.app_name, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(jobs.router)
app.include_router(vendors.router)
app.include_router(calls.router)
app.include_router(quotes.router)
app.include_router(voice.router)
app.include_router(usage.router)
app.include_router(live.router)
app.include_router(llm_shim.router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
