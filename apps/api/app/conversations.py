"""Recorded calls, pulled back from ElevenLabs.

Every conversation their agent carries is recorded on their side: the audio, a
transcript with per turn timings, and metadata like cost and duration. That
makes recording redundant work for us. Instead a finished call stores the
conversation id, and this module fetches the rest on demand.

The transcript is copied into our own row because it is the product — it has to
survive their retention window and be queryable next to quotes. The audio is
not: it is large, rarely opened, and already durably stored, so it streams
through us from them rather than being duplicated onto our disk.
"""

from __future__ import annotations

import logging
from typing import Any

import httpx

from app.config import settings

logger = logging.getLogger(__name__)

_BASE = "https://api.elevenlabs.io/v1/convai"

# Their audio is one file per call, so the whole thing arrives at once. A long
# call is a few megabytes, which is slow over a cold connection but not large.
_AUDIO_TIMEOUT = 120.0
_JSON_TIMEOUT = 30.0


class ConversationsUnavailable(RuntimeError):
    """No ElevenLabs key configured, so no recordings can be reached."""


def _headers() -> dict[str, str]:
    if not settings.elevenlabs_api_key:
        raise ConversationsUnavailable(
            "ELEVENLABS_API_KEY is not set, so call recordings cannot be fetched"
        )
    return {"xi-api-key": settings.elevenlabs_api_key}


async def list_conversations(page_size: int = 30) -> list[dict[str, Any]]:
    """Recent conversations for our agent, newest first."""
    params: dict[str, Any] = {"page_size": page_size}
    if settings.elevenlabs_agent_id:
        params["agent_id"] = settings.elevenlabs_agent_id

    async with httpx.AsyncClient(timeout=_JSON_TIMEOUT) as client:
        response = await client.get(
            f"{_BASE}/conversations", headers=_headers(), params=params
        )
        response.raise_for_status()
        return response.json().get("conversations", [])


async def get_conversation(conversation_id: str) -> dict[str, Any]:
    """Full detail for one conversation, including its transcript."""
    async with httpx.AsyncClient(timeout=_JSON_TIMEOUT) as client:
        response = await client.get(
            f"{_BASE}/conversations/{conversation_id}", headers=_headers()
        )
        response.raise_for_status()
        return response.json()


async def get_audio(conversation_id: str) -> bytes:
    """The call recording as MP3."""
    async with httpx.AsyncClient(timeout=_AUDIO_TIMEOUT) as client:
        response = await client.get(
            f"{_BASE}/conversations/{conversation_id}/audio", headers=_headers()
        )
        response.raise_for_status()
        return response.content


def normalise_transcript(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """Their transcript in our shape.

    Ours is deliberately narrower than theirs. Their turn objects carry two
    dozen fields of provider internals; what a transcript view needs is who
    spoke, what was said, when, and whether the turn was cut off. `original` is
    kept only when it differs from the final text, because that gap is the ASR
    correcting itself and is worth being able to see when a call goes wrong.
    """
    turns: list[dict[str, Any]] = []

    for turn in payload.get("transcript") or []:
        message = (turn.get("message") or "").strip()
        if not message:
            # Tool calls and backchannel events arrive as turns with no speech.
            continue

        # Their "user" is the mover we called; "agent" is Sero.
        role = "agent" if turn.get("role") == "agent" else "vendor"
        record: dict[str, Any] = {
            "role": role,
            "text": message,
            "at": turn.get("time_in_call_secs"),
        }

        if turn.get("interrupted"):
            record["interrupted"] = True

        original = (turn.get("original_message") or "").strip()
        if original and original != message:
            record["original"] = original

        turns.append(record)

    return turns


def summarise(payload: dict[str, Any]) -> dict[str, Any]:
    """The parts of a conversation worth storing next to the transcript."""
    metadata = payload.get("metadata") or {}
    return {
        "duration_secs": metadata.get("call_duration_secs"),
        "started_at_unix": metadata.get("start_time_unix_secs"),
        "has_audio": bool(payload.get("has_audio")),
        "status": payload.get("status"),
    }
