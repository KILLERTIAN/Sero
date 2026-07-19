"""Turns a freeform description of a move into a structured job spec.

The counterpart to extractor.py: that one reads a finished call, this one reads
what the user typed or said before any call happened. Both use structured
outputs so a malformed field cannot reach the database.

Deliberately the same output shape whichever way the description arrived. The
brief asks for a voice interview and at least one document type to produce the
same spec, so the parse target is JobCreate itself rather than a per-source
schema that later has to be reconciled.
"""

from __future__ import annotations

from datetime import date

from pydantic import BaseModel, Field

from app.llm import Tier, complete_structured

# Inventory and flags are the two fields the negotiator actually leans on
# mid-call: a third floor walkup or a piano is what a mover prices around, and
# it is also what they add a fee for later if nobody raised it up front.
_INSTRUCTIONS = """\
You turn a person's description of their move into a structured job spec.

Record only what they actually said or clearly implied. This spec is what an
agent reads out loud to moving companies, so an invented detail becomes a lie
told on a real call.

Rules for the fields you cannot leave empty:
- origin and destination: whatever they gave, even if only a city. If a
  location is genuinely absent, use an empty string rather than guessing.
- move_date: ISO format, YYYY-MM-DD. Resolve relative dates ("next month",
  "the 15th") against today's date, given below. Empty string if no date.
- home_size: one of studio, 1br, 2br, 3br, 4br+. Infer from the description
  when they described the place rather than naming a size. Default 2br only
  when there is nothing at all to go on.

Optional fields, left empty when unstated:
- inventory: notable items with counts. Boxes are one entry with a count.
- flags: name/value pairs drawn from stairs, elevator, piano, storage_needed,
  fragile, parking_permit. Include a flag only where the description gives you
  evidence either way. Omit the rest rather than guessing false.
- constraints: deadlines, delivery windows, anything the mover must work
  around, in the user's own words.
- budget_target: dollars, as a number. Null unless they named a figure.
- notes: anything that matters to a mover but did not fit above. Do not
  restate the fields you already filled in."""


class InventoryEntry(BaseModel):
    """One line of what is being moved.

    A typed model rather than a bare dict: structured outputs rejects an
    open-ended object, and this is also the shape Job.inventory already stores.
    """

    label: str
    count: int


class MoveFlag(BaseModel):
    """A named condition the mover prices around.

    Modelled as a list of name/value pairs rather than a free-form object for
    the same reason: the schema has to enumerate its keys, and the set of
    flags is open. Collapsed back into a dict before it reaches the database.
    """

    name: str = Field(
        description=(
            "One of: stairs, elevator, piano, storage_needed, fragile, "
            "parking_permit"
        )
    )
    value: bool


class StructuredJob(BaseModel):
    """The parse target. Mirrors JobCreate, which is what it becomes.

    Strings rather than nullable strings for the required trio: the model
    returning "" is a legible "they did not say", whereas a null would have to
    be special-cased at every call site that expects a str.
    """

    origin: str = Field(description="City or address they are moving from")
    destination: str = Field(description="City or address they are moving to")
    move_date: str = Field(description="YYYY-MM-DD, or empty if not stated")
    home_size: str = Field(description="studio, 1br, 2br, 3br, or 4br+")

    inventory: list[InventoryEntry]
    flags: list[MoveFlag]
    constraints: list[str] = Field(description="Hard requirements, verbatim")

    budget_target: float | None = Field(description="Dollars, null if unstated")
    notes: str = Field(description="Anything else a mover needs to know")

    missing: list[str] = Field(
        description=(
            "Field names you could not fill from the description. The caller "
            "shows these to the user, so name the field, not an apology."
        )
    )

    def flags_dict(self) -> dict[str, bool]:
        """The flags in the shape Job.flags stores."""
        return {flag.name: flag.value for flag in self.flags}

    def inventory_dicts(self) -> list[dict]:
        return [item.model_dump() for item in self.inventory]


async def structure_job(text: str, *, today: date | None = None) -> StructuredJob:
    """Parse a description of a move into the job spec.

    `today` is injected rather than read inside the prompt because relative
    dates are the most common way a move date arrives ("the 15th", "in three
    weeks"), and a model with no anchor resolves them against whenever it was
    trained.
    """
    anchor = (today or date.today()).isoformat()

    return await complete_structured(
        tier=Tier.EXTRACTION,
        schema=StructuredJob,
        max_tokens=1200,
        messages=[
            {"role": "system", "content": f"{_INSTRUCTIONS}\n\nToday is {anchor}."},
            {"role": "user", "content": text},
        ],
    )
