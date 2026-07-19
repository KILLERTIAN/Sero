"""Market rate research, used as negotiation leverage.

Run before the call, never during it. Two reasons: a search round trip is
seconds and the agent's turn timeout is capped at eight, so a mid-call lookup
is audible dead air; and published rates do not change while a call is in
progress, so nothing about the search depends on what the mover says.

The result is injected as a dynamic variable, which means the agent can cite a
real competing number on its first counter instead of bluffing about "other
quotes".

Optional by design. With no Tavily key the negotiator keeps working and falls
back to citing competition without a figure, which is what it did before.
"""

from __future__ import annotations

import logging
from typing import Any

import httpx
from pydantic import BaseModel, Field

from app.config import settings
from app.llm import Tier, complete_structured
from app.models import Job

logger = logging.getLogger(__name__)

TAVILY_URL = "https://api.tavily.com/search"
_TIMEOUT = 20.0


class MarketRate(BaseModel):
    """What a move like this typically costs, distilled from search results."""

    low: float | None = Field(description="Low end of the typical range, dollars")
    high: float | None = Field(description="High end of the typical range, dollars")
    typical: float | None = Field(description="Best single estimate to negotiate against")
    basis: str = Field(description="One clause on where the figures came from")
    confidence: float = Field(description="0 to 1, how well sourced the range is")

    def as_leverage(self) -> str:
        """One line the agent can say out loud. Empty when there is nothing solid.

        Deliberately phrased as a claim the agent can make on a call, since it
        goes straight into the prompt as a dynamic variable.
        """
        if self.typical is None or self.confidence < 0.35:
            return ""

        if self.low is not None and self.high is not None:
            return (
                f"Published rates for this move run about ${self.low:,.0f} to "
                f"${self.high:,.0f}, with ${self.typical:,.0f} typical."
            )
        return f"Published rates for this move run about ${self.typical:,.0f}."


EMPTY = MarketRate(
    low=None, high=None, typical=None, basis="no research available", confidence=0.0
)


async def _search(query: str) -> str:
    """Raw Tavily results as text. Empty string on any failure.

    Research is a bonus, not a dependency: a search outage must never stop a
    call from happening.
    """
    if not settings.tavily_api_key:
        return ""

    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.post(
                TAVILY_URL,
                json={
                    "api_key": settings.tavily_api_key,
                    "query": query,
                    "search_depth": "basic",
                    "max_results": 5,
                    "include_answer": True,
                },
            )
            resp.raise_for_status()
            data = resp.json()
    except Exception:
        logger.warning("market rate search failed, continuing without it", exc_info=True)
        return ""

    parts = [data.get("answer") or ""]
    parts.extend(
        f"{item.get('title', '')}: {item.get('content', '')}"
        for item in data.get("results", [])
    )
    return "\n\n".join(part for part in parts if part)


async def rates_for_job(job: Job, session: Any = None) -> MarketRate:
    """Market rates for a job, researched once and reused after that.

    Every vendor on a job hears the same figure, which is both cheaper and more
    honest than quoting a differently-researched number to each mover. Pass a
    session to persist the result; without one this is a plain lookup that
    still avoids re-searching within a single call.
    """
    if job.market_rates:
        return MarketRate(**job.market_rates)

    rates = await research_rates(job)

    if session is not None and rates.confidence > 0:
        job.market_rates = rates.model_dump()
        session.add(job)
        await session.commit()

    return rates


async def research_rates(job: Job) -> MarketRate:
    """Look up what this move should cost. Never raises."""
    query = (
        f"average cost to move a {job.home_size} home from {job.origin} to "
        f"{job.destination} long distance moving company price 2026"
    )

    raw = await _search(query)
    if not raw:
        return EMPTY

    try:
        return await complete_structured(
            tier=Tier.EXTRACTION,
            schema=MarketRate,
            max_tokens=600,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You distill moving cost research into one usable price "
                        "range. Use only figures present in the text. If the "
                        "sources disagree, prefer the ones that match the stated "
                        "route and home size. If nothing usable is there, return "
                        "nulls with confidence 0 rather than inventing a number. "
                        "A wrong figure is worse than no figure, because the "
                        "caller will say it out loud to a mover."
                    ),
                },
                {
                    "role": "user",
                    "content": (
                        f"Move: {job.home_size} from {job.origin} to "
                        f"{job.destination}.\n\nResearch:\n{raw}"
                    ),
                },
            ],
        )
    except Exception:
        logger.warning("market rate extraction failed", exc_info=True)
        return EMPTY
