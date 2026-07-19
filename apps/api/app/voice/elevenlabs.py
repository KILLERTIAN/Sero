from __future__ import annotations

from typing import Any

import httpx

from app.config import settings
from app.voice.base import VoiceProvider, VoiceSessionConfig

API_BASE = "https://api.elevenlabs.io"


class ElevenLabsProvider(VoiceProvider):
    """Realtime path. Conversational AI bundles STT, LLM and TTS.

    start_session mints a signed WebSocket URL the browser connects to
    directly, so audio never round-trips through our backend.
    """

    name = "elevenlabs"

    def __init__(self) -> None:
        if not settings.elevenlabs_api_key:
            raise RuntimeError("ELEVENLABS_API_KEY is not set")
        self._client = httpx.AsyncClient(
            base_url=API_BASE,
            headers={"xi-api-key": settings.elevenlabs_api_key},
            timeout=60.0,
        )

    @property
    def supports_realtime(self) -> bool:
        return True

    async def synthesize(self, text: str, voice_id: str | None = None) -> bytes:
        vid = voice_id or settings.elevenlabs_voice_id
        resp = await self._client.post(
            f"/v1/text-to-speech/{vid}",
            json={
                "text": text,
                "model_id": settings.elevenlabs_tts_model,
                # Matches the realtime agent so the voice does not change
                # character between the text harness and a live call.
                "voice_settings": {
                    "stability": 0.4,
                    "similarity_boost": 0.75,
                    "speed": 1.0,
                },
            },
        )
        resp.raise_for_status()
        return resp.content

    async def transcribe(
        self, audio: bytes, mime_type: str = "audio/webm"
    ) -> str:
        # Browsers record webm/opus, so the container has to be declared
        # honestly or the service rejects it as malformed wav.
        suffix = "webm" if "webm" in mime_type else mime_type.split("/")[-1]
        resp = await self._client.post(
            "/v1/speech-to-text",
            data={"model_id": "scribe_v1"},
            files={"file": (f"audio.{suffix}", audio, mime_type)},
        )
        resp.raise_for_status()
        return str(resp.json().get("text", ""))

    async def start_session(self, config: VoiceSessionConfig) -> dict[str, Any]:
        agent_id = settings.elevenlabs_agent_id
        if not agent_id:
            raise RuntimeError("ELEVENLABS_AGENT_ID is not set")

        resp = await self._client.get(
            "/v1/convai/conversation/get-signed-url",
            params={"agent_id": agent_id},
        )
        resp.raise_for_status()

        return {
            "provider": "elevenlabs",
            "mode": "realtime",
            "call_id": config.call_id,
            "signed_url": resp.json()["signed_url"],
            "agent_id": agent_id,
            # Injected into the agent prompt at connect time by the client.
            "overrides": {
                "agent": {
                    "prompt": {"prompt": config.system_prompt},
                    "first_message": config.first_message,
                },
            },
            "dynamic_variables": config.variables,
        }

    async def close(self) -> None:
        await self._client.aclose()
