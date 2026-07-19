from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlmodel.ext.asyncio.session import AsyncSession
from sqlmodel import select

from app.db import get_session
from app.models import Vendor

router = APIRouter(prefix="/vendors", tags=["vendors"])


@router.get("")
async def list_vendors(
    session: AsyncSession = Depends(get_session),
) -> list[dict[str, Any]]:
    """Public view. persona_prompt and simulator knobs stay server side so a
    client cannot read the counterparty's secret floor price."""
    result = await session.exec(select(Vendor))
    return [{"id": v.id, "name": v.name, "phone": v.phone} for v in result.all()]
