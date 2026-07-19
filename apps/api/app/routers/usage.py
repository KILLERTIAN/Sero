from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from app.config import settings
from app.llm import Tier, model_for, usage

router = APIRouter(prefix="/usage", tags=["usage"])


@router.get("")
async def get_usage() -> dict[str, Any]:
    """Token and call counts for this process. Resets on restart."""
    return {
        **usage.snapshot(),
        "budget": settings.max_llm_calls_per_run,
        "models": {t.value: model_for(t) for t in Tier},
    }
