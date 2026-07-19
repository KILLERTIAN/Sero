"""On-disk cache for synthesised speech.

Speech synthesis is deterministic enough to cache and expensive enough to be
worth caching: the same line costs the same credits and the same round trip
every time it is spoken. On these calls the repeats are constant -- the opener
is near-identical on every call, the refusal line is one fixed string, and a
transcript being replayed re-renders every turn it already rendered once.

Keyed on the exact text plus the voice, so a line spoken in the agent voice and
the mover voice are separate entries and neither can be served for the other.

Disk rather than memory, deliberately. The process restarts constantly in
development (uvicorn --reload) and a memory cache is empty every time, which is
exactly when the opener latency is most annoying. mp3s are small and the whole
cache is disposable: deleting it costs one re-render.
"""

from __future__ import annotations

import hashlib
import logging
from pathlib import Path

logger = logging.getLogger(__name__)

# Beside the code rather than in /tmp, so it survives a reboot and can be
# inspected. Gitignored -- these are derived bytes, not source.
_CACHE_DIR = Path(__file__).resolve().parent.parent.parent / ".speech-cache"

# A cap so an unbounded run cannot fill a disk. Well past what a demo needs:
# a turn is roughly 30kb, so this is thousands of lines.
_MAX_ENTRIES = 2000


def _key(text: str, voice_id: str | None) -> str:
    digest = hashlib.sha256(f"{voice_id or 'default'}\x00{text}".encode()).hexdigest()
    return digest[:32]


def _path(text: str, voice_id: str | None) -> Path:
    return _CACHE_DIR / f"{_key(text, voice_id)}.mp3"


def get(text: str, voice_id: str | None) -> bytes | None:
    """Cached audio for this exact line and voice, or None."""
    path = _path(text, voice_id)
    try:
        if path.is_file():
            return path.read_bytes()
    except OSError:
        # A cache that cannot be read is a cache miss, never an error.
        logger.debug("speech cache read failed", exc_info=True)
    return None


def put(text: str, voice_id: str | None, audio: bytes) -> None:
    """Store audio for this line. Failures are swallowed by design."""
    if not audio:
        return

    try:
        _CACHE_DIR.mkdir(parents=True, exist_ok=True)

        # Cheap eviction: once over the cap, drop the oldest by mtime. Runs
        # only when the cap is crossed, so the common path is one write.
        entries = list(_CACHE_DIR.glob("*.mp3"))
        if len(entries) >= _MAX_ENTRIES:
            entries.sort(key=lambda item: item.stat().st_mtime)
            for stale in entries[: len(entries) - _MAX_ENTRIES + 1]:
                stale.unlink(missing_ok=True)

        # Written to a temporary name and moved into place, so a crash
        # mid-write cannot leave a truncated mp3 that later reads as a hit.
        path = _path(text, voice_id)
        temporary = path.with_suffix(".part")
        temporary.write_bytes(audio)
        temporary.replace(path)
    except OSError:
        logger.debug("speech cache write failed", exc_info=True)


async def warm(lines: list[tuple[str, str | None]]) -> int:
    """Render and store any of these lines that are not cached yet.

    Best effort throughout. A provider that is down at startup means the lines
    are rendered on first use instead, which is the behaviour before this
    existed -- never a failed boot.
    """
    from app.voice import get_provider

    provider = get_provider()
    warmed = 0

    for text, voice_id in lines:
        if get(text, voice_id) is not None:
            continue
        try:
            put(text, voice_id, await provider.synthesize(text, voice_id))
            warmed += 1
        except Exception:  # noqa: BLE001 - a cold cache is not a failure
            logger.debug("could not warm %r", text[:40], exc_info=True)

    return warmed


def stats() -> dict[str, int]:
    """Entry count and total bytes. For the status endpoint."""
    try:
        entries = list(_CACHE_DIR.glob("*.mp3"))
        return {
            "entries": len(entries),
            "bytes": sum(entry.stat().st_size for entry in entries),
        }
    except OSError:
        return {"entries": 0, "bytes": 0}
