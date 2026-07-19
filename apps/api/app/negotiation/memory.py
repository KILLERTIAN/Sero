"""Rolling summary of a call, so a long negotiation does not forget its start.

Every generation path windows the transcript to the last 12 turns to keep
prompt cost flat. That works for a short call and quietly fails on a long one:
turn 13 simply stops existing, so an agent 20 turns deep has no memory of the
fee it already got waived or the number it already refused, and will happily
re-litigate both.

This closes the gap without giving up the flat cost. Turns older than the
window are compressed into a few lines of fact, refreshed every _EVERY turns,
and passed alongside the window. Cost per turn stays bounded because the
summary is bounded; the summary call itself is amortised across _EVERY turns
and runs on the cheap tier.

What gets kept is deliberately narrow: numbers, commitments, refusals, and
open questions. Not atmosphere. A summary that says "the mover was friendly"
costs tokens and changes no decision, while one that drops "$3,000 was refused"
causes the agent to offer it again.
"""

from __future__ import annotations

import logging

from pydantic import BaseModel, Field

from app.llm import Tier, complete_structured

logger = logging.getLogger(__name__)

# Turns kept verbatim. Matches the window every caller already slices, so the
# summary covers exactly what the window drops and nothing is both summarised
# and quoted.
WINDOW = 12

# How often the summary is rebuilt. Every turn would double the call count on
# the hottest path in the system; never would let it go stale the moment the
# window moves. Six is half a window, so no turn is ever dropped from the
# window before the summary has picked it up.
_EVERY = 6


class CallMemory(BaseModel):
    """What must survive once a turn falls out of the window."""

    facts: list[str] = Field(
        description=(
            "Concrete things established: prices named, fees disclosed, "
            "inclusions confirmed, constraints stated. One clause each, with "
            "the number where there is one."
        )
    )
    commitments: list[str] = Field(
        description="What either side has actually agreed to. Empty if nothing."
    )
    refusals: list[str] = Field(
        description=(
            "What either side has explicitly declined, so it is not asked "
            "again. Include the number that was refused."
        )
    )
    open_questions: list[str] = Field(
        description="Asked but never answered. These are what to chase."
    )

    def as_prompt(self) -> str:
        """The summary as a block for the system prompt, or empty if nothing."""
        sections = [
            ("Established so far", self.facts),
            ("Agreed", self.commitments),
            ("Already refused, do not ask again", self.refusals),
            ("Still unanswered", self.open_questions),
        ]
        parts = [
            f"{title}:\n" + "\n".join(f"- {line}" for line in lines)
            for title, lines in sections
            if lines
        ]
        if not parts:
            return ""

        return (
            "Earlier in this call, before the recent turns below.\n\n"
            + "\n\n".join(parts)
        )


def should_refresh(transcript: list[dict[str, str]], summarised_through: int) -> bool:
    """Whether it is worth rebuilding the summary now.

    False until the call is long enough for the window to be dropping anything,
    then true every _EVERY turns. Checked before the model call so a short call
    never pays for this at all.
    """
    if len(transcript) <= WINDOW:
        return False
    return len(transcript) - summarised_through >= _EVERY


async def summarise_all(transcript: list[dict[str, str]]) -> CallMemory:
    """Summarise the entire call, including the most recent turns.

    summarise() deliberately skips the last WINDOW turns, because the model is
    about to read those verbatim and restating them wastes tokens. That is
    wrong for a finished call: nobody is reading the window, and a summary
    missing the ending is missing the part that matters most -- the final
    number, whether it was binding, how it closed.
    """
    return await _summarise(transcript)


async def summarise(transcript: list[dict[str, str]]) -> CallMemory:
    """Compress everything outside the window into durable facts.

    Summarises the turns the window will drop, not the whole call: the recent
    turns are quoted verbatim anyway, and including them here would spend
    tokens restating what the model is about to read in full.
    """
    return await _summarise(transcript[:-WINDOW])


async def _summarise(turns: list[dict[str, str]]) -> CallMemory:
    """Compress a run of turns into the four buckets. Shared by both callers."""
    if not turns:
        return CallMemory(facts=[], commitments=[], refusals=[], open_questions=[])

    dialogue = "\n".join(
        f"{'Sero' if turn['role'] == 'agent' else 'Mover'}: {turn['text']}"
        for turn in turns
    )

    return await complete_structured(
        tier=Tier.EXTRACTION,
        schema=CallMemory,
        max_tokens=700,
        messages=[
            {
                "role": "system",
                "content": (
                    "You are keeping notes during a live phone negotiation "
                    "about a house move, so the caller does not forget what "
                    "was already settled.\n\n"
                    "Record only what changes what happens next: numbers, "
                    "fees, inclusions, agreements, refusals, and questions "
                    "that never got an answer. Always keep the figure attached "
                    "to the fact. Ignore tone, pleasantries, and small talk.\n\n"
                    "Never infer or extrapolate. If it was not said, it does "
                    "not go in. An invented fact here becomes something the "
                    "caller states as true later in the call."
                ),
            },
            {"role": "user", "content": dialogue},
        ],
    )
