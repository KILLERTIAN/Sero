"""Ranks the quotes on a job into the report the user actually reads.

The last stage of the loop. Everything before it produces evidence -- a
transcript, a structured quote, a list of fees that only surfaced when asked --
and this turns that into an ordered answer with a reason attached.

Ranking on the model rather than on a formula, because the interesting
comparisons are not arithmetic: a lower headline with travel billed both ways
beats nothing, a binding estimate is worth real money against a non-binding
one, and "declined to quote" is not a score of zero but an absence. A weighted
sum would have to encode all of that as coefficients nobody can defend.

The prices are still computed here rather than left to the model. Adding up
line items is exactly the thing a language model should not be trusted with,
and the totals are what the ranking is argued against.
"""

from __future__ import annotations

import logging
import re

from pydantic import BaseModel, Field
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.llm import Tier, complete_structured
from app.models import Job, Quote, Recommendation, Vendor

logger = logging.getLogger(__name__)


class RankedQuote(BaseModel):
    """One vendor's place in the ranking."""

    quote_id: str = Field(description="The quote id exactly as given to you")
    rank: int = Field(description="1 is the recommended pick")
    score: float = Field(description="0 to 1, how good this deal is overall")
    rationale: str = Field(
        description="One or two sentences. Name the specific figure or term "
        "that decided it, not a general impression."
    )


class Ranking(BaseModel):
    ranked: list[RankedQuote]
    reasoning: str = Field(
        description=(
            "A short paragraph explaining the pick against the runners up. "
            "Reference actual numbers and terms from the quotes."
        )
    )


# Below this, a figure is a rate rather than a price: an hourly rate, a per
# mile surcharge, a deposit fraction. The extractor stores all of them in the
# same `amount` field as a real total, so a naive sum produces things like
# "$85.75 to move a 3 bedroom across four states" -- an hourly rate plus a
# per mile fuel charge, added together and labelled a total. No interstate
# move costs three figures, so anything under this is not a move price.
_MIN_PLAUSIBLE_MOVE = 500.0


def _total(quote: Quote) -> float | None:
    """What this quote actually costs, or None when that cannot be known.

    The negotiated price when there is one, otherwise the headline. Undisclosed
    fees are added on top: a fee that only surfaced when the caller asked is
    still money, and leaving it out is how a cheap-looking quote wins a
    comparison it should lose.

    Returns None rather than a number it cannot stand behind. A wrong total is
    worse than a missing one here: the ranker argues against these figures out
    loud, so a bad number becomes a sentence the user reads and believes.
    """
    base = quote.final_price if quote.final_price is not None else quote.base_price
    if base is None or base < _MIN_PLAUSIBLE_MOVE:
        return None

    hidden = sum(
        amount
        for fee in quote.hidden_fees
        # Only add a fee that is not already inside the headline figure, and
        # only one that is a lump sum. A per mile or per hour charge cannot be
        # totalled without knowing the miles or the hours, and adding the rate
        # itself is how the same bug comes back.
        if isinstance((amount := fee.get("amount")), (int, float))
        and not _is_rate(str(fee.get("label", "")))
    )
    return base + hidden


# Two idioms, and both appear in real transcripts. The explicit ones say "per"
# outright; the incremental ones name a unit and leave the "per" implied --
# "long-carry additional foot" is $0.75 a foot, "stair carry additional flight"
# is $45 a flight. Missing the second kind was how "$0.75" got added to a move
# total as though it were a one-off charge.
_RATE_MARKERS = ("per ", "/hr", "/hour", "hourly", "each", "percent", "%")
_INCREMENTAL_MARKERS = ("additional", "extra ", "beyond", "thereafter", "over ")


def _is_rate(label: str) -> bool:
    """Whether a fee label describes a rate rather than a one off charge.

    A parenthetical is scope, not price. "long-carry (first 100 feet per stop)"
    is $75 flat covering the first 100 feet -- the "per" qualifies what the
    charge covers, not how it multiplies -- and reading it as a rate drops a
    real $75 out of the total. So the qualifier is stripped before matching,
    and only the head of the label decides.
    """
    head = re.sub(r"\([^)]*\)", " ", label).lower()
    return any(marker in head for marker in _RATE_MARKERS) or any(
        marker in head for marker in _INCREMENTAL_MARKERS
    )


def _describe(quote: Quote, vendor: Vendor | None) -> str:
    total = _total(quote)

    # A fee is often named without a number ("we bill travel time both ways"),
    # which is still worth ranking against even though it cannot be added up.
    # `.get(key, 0)` does not help here: the key exists and holds None.
    fees = ", ".join(
        f"{fee.get('label') or 'unnamed fee'} "
        + (
            f"${amount:,.0f}"
            if isinstance((amount := fee.get("amount")), (int, float))
            else "(amount never stated)"
        )
        for fee in quote.hidden_fees
    )

    return "\n".join(
        [
            f"Quote id: {quote.id}",
            f"Vendor: {vendor.name if vendor else quote.vendor_id}",
            f"Headline: {quote.base_price if quote.base_price is not None else 'never stated'}",
            f"After negotiation: {quote.final_price if quote.final_price is not None else 'no firm number'}",
            f"True total including undisclosed fees: {total if total is not None else 'cannot be computed, no price was given'}",
            f"Binding: {quote.binding if quote.binding is not None else 'not confirmed'}",
            f"Crew: {quote.crew_size or 'unstated'}",
            f"Insurance: {quote.insurance or 'unstated'}",
            f"Delivery window: {quote.eta_window or 'unstated'}",
            f"Fees disclosed only when asked: {fees or 'none'}",
            f"Red flags: {', '.join(quote.red_flags) or 'none'}",
            f"Extraction confidence: {quote.confidence:.2f}",
        ]
    )


async def rank_job(job: Job, session: AsyncSession) -> Recommendation | None:
    """Score every quote on a job and store the ranking.

    Appends rather than overwrites: `GET /recommendations/{job_id}` reads the
    newest row, so a re-run after more calls land supersedes the old ranking
    without destroying the record of what was recommended before.
    """
    quotes = list(
        (await session.exec(select(Quote).where(Quote.job_id == job.id))).all()
    )
    if not quotes:
        logger.info("no quotes to rank on job %s", job.id)
        return None

    vendors = {
        vendor.id: vendor
        for vendor in (await session.exec(select(Vendor))).all()
    }

    target = (
        f"The customer's target budget is ${job.budget_target:,.0f}."
        if job.budget_target
        else "The customer did not name a budget."
    )

    ranking = await complete_structured(
        tier=Tier.REASONING,
        schema=Ranking,
        max_tokens=2000,
        messages=[
            {
                "role": "system",
                "content": (
                    "You rank moving quotes for someone choosing between them. "
                    "Rank on what the price actually buys, not the headline: a "
                    "binding estimate beats a non-binding one at the same "
                    "number, fees that only surfaced when asked count against "
                    "the vendor twice (once as money, once as a signal), and a "
                    "vendor who would not commit to a figure cannot be ranked "
                    "above one who did. Use the totals given to you rather than "
                    "adding anything up yourself. Every quote must appear "
                    "exactly once, with ranks 1..n and no ties. Quote every id "
                    "back exactly as written."
                ),
            },
            {
                "role": "user",
                "content": (
                    f"Move: {job.origin} to {job.destination}, {job.home_size}, "
                    f"{job.move_date}. {target}\n\n"
                    + "\n\n".join(_describe(q, vendors.get(q.vendor_id)) for q in quotes)
                ),
            },
        ],
    )

    by_id = {quote.id: quote for quote in quotes}
    ranked: list[dict] = []
    for entry in sorted(ranking.ranked, key=lambda item: item.rank):
        quote = by_id.get(entry.quote_id)
        # A hallucinated id would otherwise reach the UI as a card with no
        # vendor behind it.
        if quote is None:
            logger.warning("ranker returned unknown quote id %s", entry.quote_id)
            continue
        ranked.append(
            {
                "vendor_id": quote.vendor_id,
                "quote_id": quote.id,
                "rank": len(ranked) + 1,
                "score": entry.score,
                "rationale": entry.rationale,
            }
        )

    if not ranked:
        return None

    recommendation = Recommendation(
        job_id=job.id,
        ranked=ranked,
        reasoning=ranking.reasoning,
        total_savings=_savings(quotes),
    )
    session.add(recommendation)
    await session.commit()
    await session.refresh(recommendation)
    return recommendation


def _savings(quotes: list[Quote]) -> float:
    """What the negotiation actually moved, summed across the calls.

    Only counts quotes where both a before and an after exist. A vendor who
    never named an opening figure did not concede anything measurable, and
    counting it as zero is more honest than inferring a discount.
    """
    return sum(
        quote.base_price - quote.final_price
        for quote in quotes
        if quote.base_price is not None
        and quote.final_price is not None
        and quote.base_price > quote.final_price
    )
