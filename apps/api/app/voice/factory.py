from __future__ import annotations

import logging

from app.config import settings
from app.voice.base import VoiceProvider
from app.voice.mock import MockProvider

logger = logging.getLogger(__name__)

_provider: VoiceProvider | None = None


def _build(name: str) -> VoiceProvider:
    if name == "elevenlabs":
        from app.voice.elevenlabs import ElevenLabsProvider

        return ElevenLabsProvider()
    if name == "chatterbox":
        from app.voice.chatterbox import ChatterboxProvider

        return ChatterboxProvider()
    return MockProvider()


def get_provider() -> VoiceProvider:
    """Resolve the configured provider, falling back to mock if it fails.

    A missing key or an unimportable local model must not take down the API.
    The negotiation brain runs fine in text mode either way.
    """
    global _provider
    if _provider is not None:
        return _provider

    name = settings.voice_provider.lower()
    try:
        _provider = _build(name)
    except Exception as exc:
        logger.warning(
            "voice provider %r unavailable (%s), falling back to mock", name, exc
        )
        _provider = MockProvider()

    logger.info("voice provider: %s", _provider.name)
    return _provider


async def reset_provider() -> None:
    global _provider
    if _provider is not None:
        await _provider.close()
    _provider = None
