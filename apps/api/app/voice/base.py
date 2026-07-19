from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


@dataclass
class AudioChunk:
    data: bytes
    sample_rate: int = 16000
    is_final: bool = False


@dataclass
class VoiceSessionConfig:
    """Everything a provider needs to run one negotiation call."""

    call_id: str
    system_prompt: str
    first_message: str = ""
    variables: dict[str, Any] = field(default_factory=dict)
    voice_id: str | None = None


class VoiceProvider(ABC):
    """Transport-agnostic voice interface.

    ElevenLabs bundles STT + LLM + TTS behind one realtime agent, so it
    implements start_session and leaves the turn loop to the provider.
    Chatterbox is TTS only, so its pipeline composes synthesize + transcribe
    with our own orchestrator driving turns.
    """

    name: str = "base"

    @property
    @abstractmethod
    def supports_realtime(self) -> bool:
        """True if the provider runs its own duplex turn loop."""

    @abstractmethod
    async def synthesize(self, text: str, voice_id: str | None = None) -> bytes:
        """Text to audio bytes (wav/pcm)."""

    @abstractmethod
    async def transcribe(self, audio: bytes, mime_type: str = "audio/webm") -> str:
        """Audio bytes to text."""

    async def start_session(self, config: VoiceSessionConfig) -> dict[str, Any]:
        """Return connection details for a realtime session.

        Only meaningful when supports_realtime is True. Realtime providers
        return whatever the client needs to connect (signed URL, token, etc).
        """
        raise NotImplementedError(f"{self.name} does not support realtime sessions")

    async def close(self) -> None:
        """Release any held resources."""
        return None
