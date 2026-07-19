from __future__ import annotations

from typing import Any

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from sqlmodel.ext.asyncio.session import AsyncSession

from app.config import settings
from app.db import get_session
from app.models import Call, Job, Vendor
from app.negotiation import build_system_prompt, rates_for_job
from app.schemas import SessionRequest, SpeakRequest, VoiceStatus
from app.voice import VoiceSessionConfig, get_provider
from app.voice import cache as speech_cache

router = APIRouter(prefix="/voice", tags=["voice"])


@router.get("/status", response_model=VoiceStatus)
async def voice_status() -> VoiceStatus:
    """Which provider actually resolved. Differs from the configured value
    when the requested provider was unavailable and mock took over."""
    provider = get_provider()
    return VoiceStatus(
        provider=provider.name,
        supports_realtime=provider.supports_realtime,
        configured=settings.voice_provider,
    )


@router.post("/speak")
async def speak(payload: SpeakRequest) -> Response:
    """Render one line of speech as audio.

    Goes through the provider rather than calling ElevenLabs directly, so the
    Chatterbox swap reaches the browser without any frontend change. Returns
    mp3 bytes the client plays through an Audio element.

    The voice is chosen here rather than passed in, so the client asks for
    "the mover" and not for a provider voice id it would then have to keep in
    sync with the backend.
    """
    text = payload.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="text is required")

    voice_id = payload.voice_id
    if voice_id is None and payload.role == "vendor":
        voice_id = settings.elevenlabs_vendor_voice_id or None

    # Served from disk when this exact line has been spoken in this voice
    # before. The opener is near-identical on every call, the refusal line is
    # one fixed string, and replaying a transcript re-renders turns that were
    # already rendered once -- all of which were paying full synthesis latency
    # and full credits every time.
    cached = speech_cache.get(text, voice_id)
    if cached is not None:
        return Response(
            content=cached,
            media_type="audio/mpeg",
            headers={
                "Cache-Control": "public, max-age=3600",
                "X-Speech-Cache": "hit",
            },
        )

    provider = get_provider()
    try:
        audio = await provider.synthesize(text, voice_id)
    except Exception as exc:  # noqa: BLE001 - surfaced so the UI can fall back
        raise HTTPException(status_code=502, detail=f"synthesis failed: {exc}") from exc

    speech_cache.put(text, voice_id, audio)

    return Response(
        content=audio,
        media_type="audio/mpeg",
        # Same line is often replayed while scrubbing a transcript.
        headers={
            "Cache-Control": "public, max-age=3600",
            "X-Speech-Cache": "miss",
        },
    )


@router.get("/scribe-token")
async def scribe_token() -> dict[str, str]:
    """A single-use token so the browser can stream audio to Scribe directly.

    The browser needs to talk to ElevenLabs to stream microphone audio, and it
    must never hold the API key to do it. This mints a short lived token
    instead: 15 minutes, single use, and it grants realtime transcription and
    nothing else. The key stays on this side of the wire, which is the same
    reason the audio proxy exists.
    """
    if not settings.elevenlabs_api_key:
        raise HTTPException(
            status_code=503, detail="speech to text is not configured"
        )

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            # The token type is a path segment, not a body field. Verified
            # against the live API: the documented SDK call resolves to
            # POST v1/single-use-token/{token_type}.
            response = await client.post(
                "https://api.elevenlabs.io/v1/single-use-token/realtime_scribe",
                headers={"xi-api-key": settings.elevenlabs_api_key},
            )
            response.raise_for_status()
            payload = response.json()
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=502, detail=f"could not mint a scribe token: {exc}"
        ) from exc

    token = payload.get("token")
    if not token:
        raise HTTPException(status_code=502, detail="no token in response")

    return {"token": token}


@router.post("/transcribe")
async def transcribe(file: UploadFile = File(...)) -> dict[str, str]:
    """Speech to text for one recorded utterance.

    The browser's own SpeechRecognition is not local: it ships audio to a
    vendor service that can be blocked or unreachable, which surfaces as a bare
    "network" error with no recourse. Going through the provider keeps
    recognition on the same infrastructure as synthesis, and works in browsers
    that have no SpeechRecognition at all.
    """
    audio = await file.read()
    if not audio:
        raise HTTPException(status_code=400, detail="empty audio")

    provider = get_provider()
    try:
        text = await provider.transcribe(audio, file.content_type or "audio/webm")
    except Exception as exc:  # noqa: BLE001 - surfaced so the UI can fall back
        raise HTTPException(
            status_code=502, detail=f"transcription failed: {exc}"
        ) from exc

    return {"text": text}


@router.post("/session")
async def start_session(
    payload: SessionRequest, session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    call = await session.get(Call, payload.call_id)
    if call is None:
        raise HTTPException(status_code=404, detail="call not found")

    job = await session.get(Job, call.job_id)
    vendor = await session.get(Vendor, call.vendor_id)
    if job is None or vendor is None:
        raise HTTPException(status_code=404, detail="job or vendor missing")

    provider = get_provider()
    if not provider.supports_realtime:
        return {
            "provider": provider.name,
            "mode": "text",
            "call_id": call.id,
            "detail": "provider has no realtime session, drive turns via /calls",
        }

    # Researched before the call rather than during it: a search round trip is
    # seconds and the agent's turn timeout is capped at eight, so a mid-call
    # lookup would be dead air. Never raises, so a search outage cannot stop a
    # call from starting.
    rates = await rates_for_job(job, session)

    config = VoiceSessionConfig(
        call_id=call.id,
        system_prompt=build_system_prompt(job, call.state),
        variables={
            "vendor_name": vendor.name,
            "origin": job.origin,
            "destination": job.destination,
            "move_date": job.move_date,
            "home_size": job.home_size,
            "budget_target": (
                f"{job.budget_target:.0f}" if job.budget_target else "no fixed budget"
            ),
            "market_rates": rates.as_leverage(),
        },
    )
    return await provider.start_session(config)
