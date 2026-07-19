"""Turns call transcripts into structured, comparable quotes.

Structured outputs rather than hand-parsed JSON: the model is constrained to
the schema, so a malformed price cannot silently reach the ranking stage.

Red flags are detected here rather than in the ranker because detection needs
the transcript. By the time we rank, all we have is the quote row, and "the
estimate is non binding" is only visible in what was actually said.
"""

from __future__ import annotations

from pydantic import BaseModel, Field

from app.llm import Tier, complete_structured

# Priced against the whole quote, not per line, so a single 300 dollar surprise
# on a 5000 dollar move does not read as catastrophic.
RED_FLAG_RULES = """\
Flag any of the following that are actually present in the call:
- non_binding_estimate: the price is an estimate they can revise upward
- hidden_fees: fees that only surfaced when the caller asked directly
- low_insurance: released value or 60 cents per pound rather than full value
- large_deposit: deposit above 25 percent of the total
- vague_crew: crew size unstated, or reduced without being volunteered
- wide_delivery_window: delivery spans more than 3 days
- no_license: dodged or refused to give a license or DOT number
- pressure_tactics: same day booking pressure, expiring discount, hard close
- travel_time_billed: travel time charged in addition to on site hours
- high_minimum: a minimum hour charge that inflates a short job"""


class LineItem(BaseModel):
    label: str
    amount: float | None = Field(description="Dollars, null if not stated")
    disclosed_upfront: bool = Field(
        description="False if it only came out when the caller asked"
    )


class ExtractedQuote(BaseModel):
    """Everything worth comparing between movers.

    Every field is nullable because a real call often does not cover
    everything, and inventing a number is far worse than admitting a gap.
    """

    base_price: float | None = Field(
        description=(
            "The mover's FIRST stated total for the whole move, before any "
            "negotiation happened. If the mover corrected themselves right "
            "after naming it (misheard, said the wrong number, restated it), "
            "use the corrected figure, not the misheard one -- but it is still "
            "the number from that opening exchange, not a later, negotiated "
            "number. Null if the mover only ever gave a rate (an hourly rate, "
            "a price per mile) or a range at that point. Never put a rate here."
        )
    )
    final_price: float | None = Field(
        description=(
            "Total after negotiation concluded. Must differ from base_price "
            "unless the mover held firm and never moved off their opening "
            "number. Null if no firm total was agreed."
        )
    )
    line_items: list[LineItem]

    binding: bool | None = Field(description="True only if explicitly binding")
    crew_size: int | None
    insurance: str = Field(description="Coverage described, empty if not stated")
    cancellation_terms: str = ""
    eta_window: str = Field(description="Delivery window, empty if not stated")

    red_flags: list[str] = Field(description="Slugs from the rule list")
    confidence: float = Field(
        description="0 to 1, how much of this was explicitly stated versus inferred"
    )


def _dialogue(transcript: list[dict[str, str]]) -> str:
    return "\n".join(
        f"{'Caller' if turn['role'] == 'agent' else 'Mover'}: {turn['text']}"
        for turn in transcript
    )


async def extract_quote(transcript: list[dict[str, str]]) -> ExtractedQuote:
    """Pull the structured quote out of a finished call."""
    if not transcript:
        return ExtractedQuote(
            base_price=None,
            final_price=None,
            line_items=[],
            binding=None,
            crew_size=None,
            insurance="",
            eta_window="",
            red_flags=[],
            confidence=0.0,
        )

    return await complete_structured(
        tier=Tier.EXTRACTION,
        schema=ExtractedQuote,
        max_tokens=1500,
        messages=[
            {
                "role": "system",
                "content": (
                    "You extract moving quotes from call transcripts. Record only "
                    "what was actually said. If a number was never stated, use "
                    "null rather than guessing or averaging. If the mover gave an "
                    "hourly rate and an estimated duration, you may multiply them "
                    "into a total, but lower your confidence when you do.\n\n"
                    "base_price and final_price are totals for the entire move. A "
                    "rate is not a total: an $85 hourly rate, $0.75 per mile, a "
                    "40 percent deposit all belong in line_items, never in a "
                    "price field. If the mover only ever gave a range, both price "
                    "fields are null -- a range is not a quote.\n\n"
                    "base_price is the number from the FIRST time the mover named "
                    "a total, before any back and forth on price. If they misspoke "
                    "and immediately corrected themselves (e.g. said $2,000 then "
                    "'sorry, $4,000'), base_price is the corrected number, but it "
                    "is still that opening figure -- do not let it drift to match "
                    "whatever number the call settled on. final_price is the "
                    "number after negotiation. If negotiation happened at all, "
                    "base_price and final_price should usually be different "
                    "numbers; only set them equal if the mover explicitly refused "
                    "to move off their first number.\n\n"
                    "A detail is only confirmed if the mover actually agreed to "
                    "it in words. If the caller restates a claimed deal in a "
                    "final check ('so that is $3,200 including the piano') and "
                    "the mover's reply does not address a part of that claim "
                    "(answers the crew size but never says yes to the piano), "
                    "that part was NOT confirmed. Put it in line_items with a "
                    "null amount rather than treating it as agreed, and reflect "
                    "the gap in confidence.\n\n"
                    f"{RED_FLAG_RULES}"
                ),
            },
            {"role": "user", "content": _dialogue(transcript)},
        ],
    )
