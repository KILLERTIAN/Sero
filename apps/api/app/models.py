from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any
from uuid import uuid4

from sqlalchemy import Column, DateTime, JSON
from sqlmodel import Field, SQLModel


def _uuid() -> str:
    return uuid4().hex


def _now() -> datetime:
    return datetime.now(timezone.utc)


class CallStatus(str, Enum):
    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    FAILED = "failed"


class NegotiationState(str, Enum):
    GREET = "greet"
    DISCOVER = "discover"
    COLLECT_QUOTE = "collect_quote"
    PROBE_FEES = "probe_fees"
    NEGOTIATE = "negotiate"
    CONFIRM = "confirm"
    CLOSE = "close"
    DONE = "done"


class Job(SQLModel, table=True):
    """A move the user wants quotes for."""

    id: str = Field(default_factory=_uuid, primary_key=True)
    created_at: datetime = Field(default_factory=_now, sa_column=Column(DateTime(timezone=True)))

    origin: str
    destination: str
    move_date: str
    home_size: str = "2br"

    inventory: list[dict[str, Any]] = Field(
        default_factory=list, sa_column=Column(JSON)
    )
    flags: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))
    constraints: list[str] = Field(default_factory=list, sa_column=Column(JSON))

    budget_target: float | None = None
    notes: str = ""

    # Market research, computed once before the first call and reused for every
    # vendor on this job. Published rates do not change between calls, and the
    # figure is leverage the agent says out loud, so researching per call would
    # cost latency and risk quoting a different number to each mover.
    market_rates: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))


class Vendor(SQLModel, table=True):
    """A moving company. persona_prompt drives the simulator counterparty."""

    id: str = Field(default_factory=_uuid, primary_key=True)
    name: str
    phone: str = ""
    persona_prompt: str = ""

    # Simulator-only knobs. Never exposed to the negotiator agent.
    floor_multiplier: float = 0.8
    opening_multiplier: float = 1.0
    hidden_fee_style: str = "none"


class Call(SQLModel, table=True):
    id: str = Field(default_factory=_uuid, primary_key=True)
    job_id: str = Field(foreign_key="job.id", index=True)
    vendor_id: str = Field(foreign_key="vendor.id", index=True)

    status: CallStatus = CallStatus.PENDING
    state: NegotiationState = NegotiationState.GREET

    transcript: list[dict[str, Any]] = Field(
        default_factory=list, sa_column=Column(JSON)
    )
    audio_url: str | None = None

    # The ElevenLabs conversation this call was carried on. They keep both the
    # recording and their own transcript against this id, so storing it means the
    # audio never has to be captured or hosted here: the detail page streams it
    # back through us on demand.
    provider_conversation_id: str | None = Field(default=None, index=True)
    has_audio: bool = False
    duration_secs: int | None = None

    # Whose turn it was to talk first is not recoverable from the transcript
    # alone once both sides are stored in one list, and the practice sessions
    # invert it: here the human is the mover.
    source: str = "simulated"

    # Rolling summary of the call, refreshed every few turns while it runs.
    # Stored rather than derived on read: it costs a model call to build, the
    # transcript it describes never changes once the call ends, and the
    # transcript pages would otherwise pay for it on every page load.
    #
    # Shape matches CallMemory in negotiation/memory.py: facts, commitments,
    # refusals, open_questions. Kept as JSON rather than four columns because
    # it is written and read as one object and never queried by field.
    summary: dict[str, Any] | None = Field(default=None, sa_column=Column(JSON))
    summary_through: int = 0

    # timezone=True on every timestamp: _now() is aware, and Postgres maps a
    # bare datetime to TIMESTAMP WITHOUT TIME ZONE, whose driver then refuses
    # the aware value. SQLite accepted it and dropped the offset instead, which
    # is the more expensive failure of the two.
    started_at: datetime | None = Field(default=None, sa_column=Column(DateTime(timezone=True)))
    ended_at: datetime | None = Field(default=None, sa_column=Column(DateTime(timezone=True)))
    error: str | None = None


class Quote(SQLModel, table=True):
    """Structured extraction from a call. The comparison unit."""

    id: str = Field(default_factory=_uuid, primary_key=True)
    call_id: str = Field(foreign_key="call.id", index=True)
    job_id: str = Field(foreign_key="job.id", index=True)
    vendor_id: str = Field(foreign_key="vendor.id", index=True)

    base_price: float | None = None
    final_price: float | None = None
    line_items: list[dict[str, Any]] = Field(
        default_factory=list, sa_column=Column(JSON)
    )
    hidden_fees: list[dict[str, Any]] = Field(
        default_factory=list, sa_column=Column(JSON)
    )

    insurance: str = ""
    cancellation_terms: str = ""
    binding: bool | None = None
    crew_size: int | None = None
    eta_window: str = ""

    red_flags: list[str] = Field(default_factory=list, sa_column=Column(JSON))
    confidence: float = 0.0


class Negotiation(SQLModel, table=True):
    id: str = Field(default_factory=_uuid, primary_key=True)
    call_id: str = Field(foreign_key="call.id", index=True)

    opening_ask: float | None = None
    final_price: float | None = None
    rounds: int = 0
    counters: list[dict[str, Any]] = Field(default_factory=list, sa_column=Column(JSON))
    concessions_won: list[str] = Field(default_factory=list, sa_column=Column(JSON))
    tactics_used: list[str] = Field(default_factory=list, sa_column=Column(JSON))
    walked_away: bool = False


class Recommendation(SQLModel, table=True):
    id: str = Field(default_factory=_uuid, primary_key=True)
    job_id: str = Field(foreign_key="job.id", index=True)
    created_at: datetime = Field(default_factory=_now, sa_column=Column(DateTime(timezone=True)))

    ranked: list[dict[str, Any]] = Field(default_factory=list, sa_column=Column(JSON))
    reasoning: str = ""
    total_savings: float = 0.0
