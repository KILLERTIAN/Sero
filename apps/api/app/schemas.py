from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

# models imports nothing from app, so this cannot cycle back.
from app.models import Job


class JobCreate(BaseModel):
    origin: str
    destination: str
    move_date: str
    home_size: str = "2br"
    inventory: list[dict[str, Any]] = Field(default_factory=list)
    flags: dict[str, Any] = Field(default_factory=dict)
    constraints: list[str] = Field(default_factory=list)
    budget_target: float | None = None
    notes: str = ""


class JobIntake(BaseModel):
    """Freeform description the intake structurer turns into a JobCreate."""

    text: str

    # Typed into its own field rather than left in the prose. The user gave an
    # exact number, so it should not depend on the parser reading it back out
    # of a sentence. Overrides whatever the description implied.
    budget_target: float | None = None


class JobIntakeResult(BaseModel):
    """The created job, plus what the description never said.

    `missing` travels with the job rather than being raised as an error: a
    description that omits the crew size or the stairs is still worth calling
    on, and the gaps are questions for the user, not a reason to refuse. Only
    an unusable spec (no origin, no destination) fails outright.
    """

    job: Job
    missing: list[str] = Field(default_factory=list)


class CallCreate(BaseModel):
    job_id: str
    vendor_ids: list[str] = Field(default_factory=list)


class CallRun(BaseModel):
    """Ask the queued calls on a job to negotiate themselves."""

    job_id: str


class TranscriptTurn(BaseModel):
    role: str
    text: str
    state: str | None = None


class SessionRequest(BaseModel):
    call_id: str


class SpeakRequest(BaseModel):
    """One line of speech to render.

    `role` picks the voice, so the client never has to know a provider voice
    id: "agent" is Sero, "vendor" is the mover. An explicit voice_id still
    wins, which is what the live harness uses.
    """

    text: str
    voice_id: str | None = None
    role: Literal["agent", "vendor"] = "agent"


class VoiceStatus(BaseModel):
    provider: str
    supports_realtime: bool
    configured: str
