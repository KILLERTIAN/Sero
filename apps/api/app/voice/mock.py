from __future__ import annotations

import struct
from typing import Any

from app.voice.base import VoiceProvider, VoiceSessionConfig


class MockProvider(VoiceProvider):
    """Zero-cost provider for text-mode development.

    synthesize returns silence of a plausible length, transcribe echoes a
    marker. Lets the whole negotiation loop run in CI and local dev without
    touching a paid API or loading a model.
    """

    name = "mock"

    @property
    def supports_realtime(self) -> bool:
        return False

    async def synthesize(self, text: str, voice_id: str | None = None) -> bytes:
        # ~150 wpm gives a rough duration so UI timings look real.
        words = max(len(text.split()), 1)
        seconds = words / 2.5
        n_samples = int(16000 * seconds)
        return b"".join(struct.pack("<h", 0) for _ in range(n_samples))

    async def transcribe(self, audio: bytes, mime_type: str = "audio/webm") -> str:
        return "[mock transcription]"

    async def start_session(self, config: VoiceSessionConfig) -> dict[str, Any]:
        return {"provider": "mock", "call_id": config.call_id, "mode": "text"}
