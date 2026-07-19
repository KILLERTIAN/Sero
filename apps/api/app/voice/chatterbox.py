from __future__ import annotations

import asyncio
import io
from typing import Any

from app.config import settings
from app.voice.base import VoiceProvider


class ChatterboxProvider(VoiceProvider):
    """Local fallback. TTS only, so STT comes from faster-whisper and the
    turn loop is driven by our own orchestrator.

    Models are heavy, so both are lazy-loaded on first use and then cached.
    Call warmup() at startup to pay that cost before a live demo.
    """

    name = "chatterbox"

    def __init__(self) -> None:
        self._tts: Any = None
        self._stt: Any = None
        self._lock = asyncio.Lock()

    @property
    def supports_realtime(self) -> bool:
        return False

    async def _load_tts(self) -> Any:
        async with self._lock:
            if self._tts is None:
                from chatterbox.tts import ChatterboxTTS

                self._tts = await asyncio.to_thread(
                    ChatterboxTTS.from_pretrained, device=settings.chatterbox_device
                )
        return self._tts

    async def _load_stt(self) -> Any:
        async with self._lock:
            if self._stt is None:
                from faster_whisper import WhisperModel

                self._stt = await asyncio.to_thread(
                    WhisperModel, "base.en", device="cpu", compute_type="int8"
                )
        return self._stt

    async def warmup(self) -> None:
        await self._load_tts()
        await self._load_stt()

    async def synthesize(self, text: str, voice_id: str | None = None) -> bytes:
        model = await self._load_tts()

        def _run() -> bytes:
            import torchaudio  # type: ignore[import-untyped]

            wav = model.generate(text)
            buf = io.BytesIO()
            torchaudio.save(buf, wav, model.sr, format="wav")
            return buf.getvalue()

        return await asyncio.to_thread(_run)

    async def transcribe(self, audio: bytes, mime_type: str = "audio/webm") -> str:
        model = await self._load_stt()

        def _run() -> str:
            segments, _ = model.transcribe(io.BytesIO(audio))
            return " ".join(s.text for s in segments).strip()

        return await asyncio.to_thread(_run)
