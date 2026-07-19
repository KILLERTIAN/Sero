"""Quotes, negotiations and the final recommendation.

Quotes and negotiations are read only -- they are written by a call, never by
the client. The one exception is `POST /recommendations/{job_id}`, which
recomputes a ranking: the runner ranks automatically when it finishes, but a
job whose calls completed some other way (the live socket, an import) has
quotes and no ranking, and re-running six negotiations to get one is absurd.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.db import get_session
from app.models import Call, Job, Negotiation, Quote, Recommendation
from app.negotiation.ranker import rank_job

router = APIRouter(tags=["quotes"])


@router.get("/quotes", response_model=list[Quote])
async def list_quotes(
    job_id: str | None = None, session: AsyncSession = Depends(get_session)
) -> list[Quote]:
    statement = select(Quote)
    if job_id:
        statement = statement.where(Quote.job_id == job_id)
    return list((await session.exec(statement)).all())


@router.get("/negotiations", response_model=list[Negotiation])
async def list_negotiations(
    job_id: str | None = None, session: AsyncSession = Depends(get_session)
) -> list[Negotiation]:
    """Negotiations hang off a call, so filtering by job goes through one."""
    statement = select(Negotiation)
    if job_id:
        call_ids = list(
            (await session.exec(select(Call.id).where(Call.job_id == job_id))).all()
        )
        if not call_ids:
            return []
        statement = statement.where(Negotiation.call_id.in_(call_ids))
    return list((await session.exec(statement)).all())


@router.post("/recommendations/{job_id}", response_model=Recommendation)
async def build_recommendation(
    job_id: str, session: AsyncSession = Depends(get_session)
) -> Recommendation:
    """Rank this job's quotes now, and store the result.

    Appends a row rather than replacing one, so an earlier ranking stays on the
    record and the GET below still reads the newest.
    """
    job = await session.get(Job, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="job not found")

    recommendation = await rank_job(job, session)
    if recommendation is None:
        raise HTTPException(
            status_code=409, detail="no quotes on this job to rank yet"
        )
    return recommendation


@router.get("/recommendations/{job_id}", response_model=Recommendation)
async def get_recommendation(
    job_id: str, session: AsyncSession = Depends(get_session)
) -> Recommendation:
    """The newest ranking for a job. Re-running the analysis appends a row
    rather than overwriting, so the latest one wins."""
    statement = (
        select(Recommendation)
        .where(Recommendation.job_id == job_id)
        .order_by(Recommendation.created_at.desc())
    )
    recommendation = (await session.exec(statement)).first()
    if recommendation is None:
        raise HTTPException(status_code=404, detail="no recommendation for this job")
    return recommendation
