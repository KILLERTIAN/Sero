"""Turn-by-turn driver for a negotiation call.

The state machine lives on our side rather than inside the voice provider's
agent. That is what keeps ElevenLabs swappable for Chatterbox: the provider
only has to turn text into audio and audio into text, while the decisions about
what to say next and when to advance stay here.

Advancement is decided by a cheap classifier call rather than keyword matching,
because "we'd be looking at around two grand" and "$2,000" both mean the quote
has landed and no keyword list survives contact with real speech.
"""

from __future__ import annotations

import logging
import re
from collections.abc import AsyncIterator

from pydantic import BaseModel, Field

from app.config import settings
from app.llm import Tier, complete, complete_stream, complete_structured
from app.models import Job, NegotiationState
from app.negotiation.guardrails import (
    is_repeat,
    screen_turn,
    strip_spurious_refusal,
)
# Single source for the window. Slicing to a different number here than
# memory.py summarises around would either drop turns neither layer covers or
# quote turns the summary already restates.
from app.negotiation.memory import WINDOW
from app.negotiation.prompts import STATE_EXIT_CRITERIA, build_system_prompt

logger = logging.getLogger(__name__)

# Linear walk through the call. The negotiate stage is the only one that can
# repeat, and max_negotiation_rounds bounds it.
STATE_ORDER: list[NegotiationState] = [
    NegotiationState.GREET,
    NegotiationState.DISCOVER,
    NegotiationState.COLLECT_QUOTE,
    NegotiationState.PROBE_FEES,
    NegotiationState.NEGOTIATE,
    NegotiationState.CONFIRM,
    NegotiationState.CLOSE,
    NegotiationState.DONE,
]


class StateVerdict(BaseModel):
    """Whether the current stage of the call has achieved its goal."""

    goal_met: bool = Field(description="True if this stage's goal is complete")
    aborted: bool = Field(
        default=False, 
        description="True ONLY if the mover definitively refused to do business, hung up, or said wrong number. False otherwise."
    )
    reason: str = Field(description="Short justification, one clause")


def next_state(current: NegotiationState, rounds_used: int) -> NegotiationState:
    """The state that follows once the current goal is met.

    Negotiation loops on itself until the round budget runs out, since one
    counter offer is rarely enough to find the vendor's floor.
    """
    if current is NegotiationState.NEGOTIATE and rounds_used < settings.max_negotiation_rounds:
        return NegotiationState.NEGOTIATE

    index = STATE_ORDER.index(current)
    if index + 1 >= len(STATE_ORDER):
        return NegotiationState.DONE
    return STATE_ORDER[index + 1]


def _format_history(transcript: list[dict[str, str]], limit: int = 12) -> str:
    """Recent turns as plain dialogue. Bounded so prompt cost stays flat."""
    recent = transcript[-limit:]
    return "\n".join(
        f"{'Sero' if turn['role'] == 'agent' else 'Mover'}: {turn['text']}"
        for turn in recent
    )


# How many of our own turns a stage gets before it advances regardless of the
# verdict. A stage that cannot be satisfied is usually one where the mover's
# answers are arriving garbled, and asking a fourth time does not fix the
# microphone -- it just makes the agent sound like it is not listening. Later
# stages circle back, so moving on with partial information is the cheaper
# failure.
_MAX_TURNS_PER_STATE = 3

# Room for a long-ish turn, not a target. The prompt asks for about 30 words;
# this is roughly triple that, deliberately, because a cap tight enough to
# enforce brevity would cut a turn off mid-sentence, and half a sentence on a
# phone call is worse than a wordy one. Brevity is the prompt's job. This only
# stops a runaway.
_TURN_TOKENS = 200


def _for_speech(text: str) -> str:
    """Clean a generated turn into something sayable.

    The prompt asks for no dashes and no line breaks. It mostly complies, and
    "mostly" is not good enough here: this text is fed to a speech synthesiser,
    and a stray em dash comes out as an audible stumble while a newline is a
    thing nobody can pronounce at all. Cheap to enforce, so enforce it rather
    than hoping.
    """
    # An em or en dash between words is doing the job of a comma; spaced or
    # not, a comma is what it should have been.
    text = re.sub(r"\s*[—–]\s*", ", ", text)
    # A double hyphen is the same move typed differently. A single hyphen is
    # left alone: it is doing real work in "full-service" or "two-bedroom".
    text = re.sub(r"\s*--\s*", ", ", text)
    # Newlines collapse to a space: a turn is one spoken paragraph.
    text = re.sub(r"\s*\n+\s*", " ", text)
    return re.sub(r"[ \t]{2,}", " ", text).strip()


async def should_advance(
    state: NegotiationState,
    transcript: list[dict[str, str]],
    entered_at: int = 0,
) -> StateVerdict:
    """Ask the cheap tier whether this stage is finished.

    entered_at is the transcript length when this state began. The judgement
    covers only the turns since then: judging against the whole call makes the
    verdict drift, because evidence that satisfied an earlier stage keeps
    reappearing and the call sticks in whichever state it first reached.

    Runs on every vendor reply, so it must stay on the extraction tier.
    """
    if state is NegotiationState.DONE:
        return StateVerdict(goal_met=True, reason="call already over")

    current = transcript[entered_at:]
    if not current:
        return StateVerdict(goal_met=False, reason="no turns in this stage yet")

    # A stage cannot be satisfied by our own question alone: the mover has to
    # have answered it.
    if not any(turn["role"] == "vendor" for turn in current):
        return StateVerdict(goal_met=False, reason="mover has not replied yet")

    # Asked and answered enough times. Advance without spending a judge call:
    # the verdict has already said no twice, and a third refusal changes
    # nothing except how repetitive the agent sounds.
    asked = sum(1 for turn in current if turn["role"] == "agent")
    if asked >= _MAX_TURNS_PER_STATE:
        logger.info("advancing %s after %d turns without a clean answer", state.value, asked)
        return StateVerdict(goal_met=True, reason="moving on after repeated attempts")

    return await complete_structured(
        tier=Tier.EXTRACTION,
        schema=StateVerdict,
        max_tokens=200,
        messages=[
            {
                "role": "system",
                "content": (
                    "You decide whether a phone call is ready to move past its "
                    "current stage. Apply the exit criterion literally and "
                    "generously: it is the minimum bar to move on, not a "
                    "standard of a well handled stage. A dodge, a refusal or a "
                    "counter question from the mover still counts as a response. "
                    "Do not require anything the criterion does not name. Judge "
                    "only the current stage excerpt.\n\n"
                    "If the mover makes it completely clear they will not do "
                    "business (e.g., wrong number, we don't do that, hanging up), "
                    "set aborted to True so the call can end."
                ),
            },
            {
                "role": "user",
                "content": (
                    f"Exit criterion: {STATE_EXIT_CRITERIA[state]}\n\n"
                    f"Earlier context:\n{_format_history(transcript[:entered_at], limit=4)}\n\n"
                    f"Current stage:\n{_format_history(current)}\n\n"
                    "Is the exit criterion satisfied?"
                ),
            },
        ],
    )


async def agent_turn(
    job: Job,
    state: NegotiationState,
    transcript: list[dict[str, str]],
    market_rates: str = "",
    memory: str = "",
) -> str:
    """What the negotiator says next.

    Runs on the fast tier: this fires on every single turn of every call, so it
    is by far the highest volume call path in the system.
    """
    messages = _agent_turn_messages(job, state, transcript, market_rates, memory)
    spoken = _for_speech(
        await complete(tier=Tier.FAST, messages=messages, max_tokens=_TURN_TOKENS)
    )

    # One retry when the turn repeats something already said. The prompt asks
    # for this and mostly complies; the cases it misses are the ones that
    # matter most, because a mover hearing the same sentence twice hears an
    # agent that is not listening. Observed on a live call: the full move
    # pitch delivered verbatim twice after the mover said "wrong person".
    #
    # Retried rather than suppressed. Silence is not a better turn than a
    # repeated one, and the model reliably produces something different when
    # told plainly what it just did.
    if is_repeat(spoken, transcript):
        logger.info("agent turn repeated an earlier one, regenerating")
        retry = [
            *messages,
            {"role": "assistant", "content": spoken},
            {
                "role": "user",
                "content": (
                    "[You already said that earlier in this call. Say something "
                    "different: either move to the next question, or accept "
                    "what they told you and close. Do not repeat yourself and "
                    "do not restate the move details.]"
                ),
            },
        ]
        spoken = _for_speech(
            await complete(tier=Tier.FAST, messages=retry, max_tokens=_TURN_TOKENS)
        )

    # Before the content screen, not after: a refusal the agent should never
    # have opened with is not a policy hit to be logged, it is noise on the
    # front of an otherwise good turn.
    last_vendor = next(
        (turn["text"] for turn in reversed(transcript) if turn["role"] == "vendor"),
        "",
    )
    spoken = strip_spurious_refusal(spoken, last_vendor)

    screened, _ = screen_turn(spoken, speaker="agent")
    return screened


def _agent_turn_messages(
    job: Job,
    state: NegotiationState,
    transcript: list[dict[str, str]],
    market_rates: str,
    memory: str = "",
) -> list[dict[str, str]]:
    messages: list[dict[str, str]] = [
        {
            "role": "system",
            "content": build_system_prompt(job, state, market_rates, memory),
        }
    ]

    for turn in transcript[-WINDOW:]:
        role = "assistant" if turn["role"] == "agent" else "user"
        messages.append({"role": role, "content": turn["text"]})

    if not transcript:
        messages.append(
            {"role": "user", "content": "[The mover has just picked up the phone.]"}
        )

    return messages


async def agent_turn_stream(
    job: Job,
    state: NegotiationState,
    transcript: list[dict[str, str]],
    market_rates: str = "",
    memory: str = "",
) -> AsyncIterator[str]:
    """Same reply as agent_turn, yielded as it is generated.

    Split out from agent_turn rather than making that function a generator too:
    most callers (state advancement, the runner, the vendor simulator) want the
    finished string and would otherwise have to drain a generator to get it.
    """
    messages = _agent_turn_messages(job, state, transcript, market_rates, memory)
    async for delta in complete_stream(
        tier=Tier.FAST, messages=messages, max_tokens=_TURN_TOKENS
    ):
        yield delta


async def vendor_turn(
    persona_prompt: str,
    transcript: list[dict[str, str]],
) -> str:
    """What the simulated mover says next. Fast tier, same volume argument."""
    messages: list[dict[str, str]] = [{"role": "system", "content": persona_prompt}]

    # Mirrored from agent_turn: from the vendor's seat, our agent is the user.
    for turn in transcript[-WINDOW:]:
        role = "assistant" if turn["role"] == "vendor" else "user"
        messages.append({"role": role, "content": turn["text"]})

    spoken = _for_speech(
        await complete(tier=Tier.FAST, messages=messages, max_tokens=_TURN_TOKENS)
    )
    screened, _ = screen_turn(spoken, speaker="vendor")
    return screened
