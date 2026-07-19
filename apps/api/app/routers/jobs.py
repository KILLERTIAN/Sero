from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel.ext.asyncio.session import AsyncSession
from sqlmodel import select

from app.db import get_session
from app.models import Call, Job
from app.negotiation import structure_job
from app.schemas import JobCreate, JobIntake, JobIntakeResult

router = APIRouter(prefix="/jobs", tags=["jobs"])

# Kept in sync with calls.py: a job whose only calls are practice sessions
# has no real vendor activity and should not outrank one that does.
_PRACTICE_VENDOR_IDS = {"vendor_practice_human", "vendor_live_practice"}


@router.get("/active", response_model=Job)
async def active_job(session: AsyncSession = Depends(get_session)) -> Job:
    """The job worth opening the dashboard on.

    Development leaves several jobs behind and most have nothing against them,
    so "the first one" is usually an empty board. Rank by whether a job has any
    spoken call at all, then by whether it has any call, then by recency.

    Deliberately a yes/no on each tier rather than a count. Two earlier versions
    got this wrong in the same direction, both times pinning the dashboard to
    the seeded demo:

    - scoring `has_audio` first meant a simulated run, which never has audio,
      could never win no matter how many calls it completed;
    - counting transcripts meant the six-call demo outranked a freshly run
      two-call job purely on volume.

    A user who just ran their own calls wants to see their own calls. Once a job
    has real activity, newer wins.
    """
    jobs = list((await session.exec(select(Job))).all())
    if not jobs:
        raise HTTPException(status_code=404, detail="no jobs")

    calls = list((await session.exec(select(Call))).all())

    spoken: set[str] = set()
    attempted: set[str] = set()
    for call in calls:
        if call.vendor_id in _PRACTICE_VENDOR_IDS:
            continue
        attempted.add(call.job_id)
        if call.transcript:
            spoken.add(call.job_id)

    def rank(job: Job) -> tuple[int, int, float]:
        created = job.created_at.timestamp() if job.created_at else 0.0
        return (int(job.id in spoken), int(job.id in attempted), created)

    return max(jobs, key=rank)


@router.post("", response_model=Job)
async def create_job(
    payload: JobCreate, session: AsyncSession = Depends(get_session)
) -> Job:
    job = Job(**payload.model_dump())
    session.add(job)
    await session.commit()
    await session.refresh(job)
    return job


@router.post("/intake", response_model=JobIntakeResult)
async def intake_job(
    payload: JobIntake, session: AsyncSession = Depends(get_session)
) -> JobIntakeResult:
    """Create a job from a freeform description of the move.

    The structured path (`POST /jobs`) demands origin, destination and date as
    separate fields. Nobody describes a move that way out loud, and the brief
    wants the same spec buildable from an interview, so the parse happens here
    rather than being pushed onto the caller.

    A description that yields no origin or destination is rejected rather than
    stored: those two are what the agent says out loud to open a call, and a
    job missing them produces a call that cannot be made. Anything else absent
    comes back in `missing` so the UI can ask, without blocking the job.
    """
    text = payload.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="text is required")

    try:
        parsed = await structure_job(text)
    except Exception as exc:  # noqa: BLE001 - surfaced rather than swallowed
        raise HTTPException(
            status_code=502, detail=f"could not read that description: {exc}"
        ) from exc

    if not parsed.origin.strip() or not parsed.destination.strip():
        raise HTTPException(
            status_code=422,
            detail="Could not tell where you are moving from and to. Name both.",
        )

    job = Job(
        origin=parsed.origin,
        destination=parsed.destination,
        move_date=parsed.move_date,
        home_size=parsed.home_size or "2br",
        inventory=parsed.inventory_dicts(),
        flags=parsed.flags_dict(),
        constraints=parsed.constraints,
        # An explicitly typed budget beats one inferred from the prose.
        budget_target=(
            payload.budget_target
            if payload.budget_target is not None
            else parsed.budget_target
        ),
        notes=parsed.notes,
    )
    session.add(job)
    await session.commit()
    await session.refresh(job)

    # The model reports gaps in the description, which is not the same as gaps
    # in the job: a budget typed into its own field arrives here already
    # filled, and listing it as missing would send the user back to re-enter
    # something they gave us.
    missing = [
        field
        for field in parsed.missing
        if getattr(job, field, None) in (None, "", [], {})
    ]

    return JobIntakeResult(job=job, missing=missing)


@router.get("", response_model=list[Job])
async def list_jobs(session: AsyncSession = Depends(get_session)) -> list[Job]:
    result = await session.exec(select(Job).order_by(Job.created_at.desc()))  # type: ignore[attr-defined]
    return list(result.all())


@router.get("/{job_id}", response_model=Job)
async def get_job(job_id: str, session: AsyncSession = Depends(get_session)) -> Job:
    job = await session.get(Job, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="job not found")
    return job
