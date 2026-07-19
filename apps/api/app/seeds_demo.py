"""A finished job, seeded so the platform has something to show on a cold start.

Every row here is the output the live pipeline would have produced: one intake,
four calls against different vendor personas, the quotes those calls yielded and
the recommendation that ranks them. The point is that /calls, /quotes and
/decision are all reachable before anyone has placed a real call, and that the
demo path exercises the same tables the live path writes to.

The transcripts are the load bearing part. The final report has to cite what a
mover actually said, so the lines here carry the fee disclosures, the leverage
moment and the concessions the ranking later quotes back.
"""

from __future__ import annotations

from datetime import timedelta

from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models import (
    Call,
    CallStatus,
    Job,
    Negotiation,
    NegotiationState,
    Quote,
    Recommendation,
    Vendor,
    _now,
)

DEMO_JOB_ID = "job_demo"


async def seed_demo(session: AsyncSession) -> dict[str, int]:
    """Insert the demo job and everything hanging off it.

    Idempotent by job id: re-running replaces the job's calls, quotes and
    recommendation rather than stacking a second copy, so a reseed during a demo
    cannot double the numbers on screen.
    """
    existing = await session.get(Job, DEMO_JOB_ID)
    if existing:
        await _clear_demo(session)

    vendors = await _vendor_ids(session)

    started = _now() - timedelta(hours=3)

    job = Job(
        id=DEMO_JOB_ID,
        origin="Brooklyn, NY",
        destination="Austin, TX",
        move_date="2026-08-15",
        home_size="2br",
        budget_target=3200.0,
        constraints=[
            "binding estimate required",
            "no delivery window over 3 days",
            "piano needs specialty handling",
        ],
        notes=(
            "Third floor walkup at origin, elevator at destination. One upright "
            "piano. Flexible on pickup date by two days either way."
        ),
        inventory=[
            {"item": "queen bed", "qty": 1},
            {"item": "sofa, 3 seat", "qty": 1},
            {"item": "upright piano", "qty": 1},
            {"item": "boxes, medium", "qty": 34},
            {"item": "dining table + 4 chairs", "qty": 1},
        ],
        flags={"stairs_at_origin": 3, "specialty_items": ["piano"]},
        market_rates={
            "low": 2900,
            "median": 3450,
            "high": 4400,
            "source": "published interstate rates, Brooklyn to Austin, 2br",
        },
    )
    session.add(job)
    # The calls below carry foreign keys to this job, so it has to be resolvable
    # before they are inserted.
    await session.flush()

    made = 0
    # Quote ids by vendor name, collected as they are inserted so the ranking
    # below can point at them.
    quote_ids: dict[str, str] = {}
    for spec in _CALLS:
        vendor_id = vendors.get(spec["vendor"])
        if vendor_id is None:
            raise RuntimeError(
                f"demo seed expects a vendor named {spec['vendor']!r}; "
                "run seed_vendors first."
            )

        call = Call(
            id=spec["id"],
            job_id=job.id,
            vendor_id=vendor_id,
            status=CallStatus.COMPLETED,
            state=NegotiationState.DONE,
            transcript=_timed(spec["transcript"], spec["minutes"]),
            started_at=started + timedelta(minutes=spec["offset"]),
            ended_at=started + timedelta(minutes=spec["offset"] + spec["minutes"]),
        )
        session.add(call)
        await session.flush()

        quote = spec.get("quote")
        if quote:
            row = Quote(call_id=call.id, job_id=job.id, vendor_id=vendor_id, **quote)
            session.add(row)
            await session.flush()
            quote_ids[spec["vendor"]] = row.id

        negotiation = spec.get("negotiation")
        if negotiation:
            session.add(Negotiation(call_id=call.id, **negotiation))

        made += 1

    session.add(
        Recommendation(
            job_id=job.id,
            ranked=_resolve_ranked(vendors, quote_ids),
            reasoning=(
                "Harbor is the pick at $3,180 binding. It is the only quote that "
                "is both under the $3,200 target and binding, and the crew size "
                "and delivery window are written into it rather than left open. "
                "BudgetVan's headline number was the lowest on the call at "
                "$2,650, but the fees it disclosed only when asked bring the real "
                "total to $3,610, which is more than Harbor and not binding. Apex "
                "is credible and fully disclosed but never moved below $3,900. "
                "Clearway declined to quote a piano move at all."
            ),
            total_savings=720.0,
        )
    )

    await session.commit()
    return {"jobs": 1, "calls": made, "quotes": 3, "recommendations": 1}


async def _clear_demo(session: AsyncSession) -> None:
    """Drop the demo job and its children, dependents before their parents."""
    call_ids = [
        call.id
        for call in (
            await session.exec(select(Call).where(Call.job_id == DEMO_JOB_ID))
        ).all()
    ]

    # Negotiation hangs off the call rather than the job, so it is keyed
    # separately and has to go before the calls it points at.
    if call_ids:
        for row in (
            await session.exec(
                select(Negotiation).where(Negotiation.call_id.in_(call_ids))
            )
        ).all():
            await session.delete(row)

    for model in (Recommendation, Quote, Call):
        for row in (
            await session.exec(select(model).where(model.job_id == DEMO_JOB_ID))
        ).all():
            await session.delete(row)

    job = await session.get(Job, DEMO_JOB_ID)
    if job:
        await session.delete(job)

    await session.commit()


def _timed(transcript: list[dict], minutes: int) -> list[dict]:
    """Give every turn an `at` offset and a null state.

    The UI reads `at` for the timestamp gutter and renders NaN without it, so a
    transcript missing the field is a visibly broken one. Offsets are spread
    evenly across the call's stated duration rather than written by hand: the
    exact seconds carry no meaning, but they have to be ordered and to land
    inside the call's real length.
    """
    if not transcript:
        return []

    step = (minutes * 60) / len(transcript)
    return [
        {**turn, "at": round(index * step), "state": None}
        for index, turn in enumerate(transcript)
    ]


async def _vendor_ids(session: AsyncSession) -> dict[str, str]:
    """Vendor ids keyed by name.

    Keyed rather than ordered because each transcript names its mover out loud,
    and binding by list position silently attaches the wrong company to the
    wrong conversation once the vendor table changes.
    """
    rows = (await session.exec(select(Vendor))).all()
    return {vendor.name: vendor.id for vendor in rows}


# Four calls, four failure modes: full disclosure at a high price, a low headline
# hiding fees, a mover that moves on leverage, and one that will not take the job.
_CALLS: list[dict] = [
    {
        "id": "call_demo_apex",
        "vendor": "Apex Moving Co.",
        "offset": 0,
        "minutes": 6,
        "transcript": [
            {"role": "agent", "text": "Hi, this is Sero calling on behalf of a client for a moving quote. Before we go further, I should say I'm an AI assistant handling quote collection. Is it alright to continue?"},
            {"role": "vendor", "text": "That's fine, go ahead. Marcus here."},
            {"role": "agent", "text": "Thanks Marcus. Brooklyn to Austin, two bedroom, August 15th. Third floor walkup at origin, elevator at destination, and there's one upright piano."},
            {"role": "vendor", "text": "For that route and a 2br with a piano, we'd be at $3,900. That's binding, full value protection included, four man crew."},
            {"role": "agent", "text": "Is there anything on top of that? Fuel, stairs, long carry?"},
            {"role": "vendor", "text": "No surcharges. The $3,900 is the number you pay. Piano handling is in there, so are the stairs."},
            {"role": "agent", "text": "I'm collecting a few estimates and the published range for this route is $2,900 to $4,400. $3,900 sits high in that band. Is there room?"},
            {"role": "vendor", "text": "I can waive the wardrobe box rental and throw in the fuel surcharge, but the base holds at $3,900. We don't discount the crew."},
            {"role": "agent", "text": "Understood. What's the delivery window?"},
            {"role": "vendor", "text": "Two to five business days, and that's written into the estimate."},
        ],
        "quote": {
            "base_price": 3900.0,
            "final_price": 3900.0,
            "line_items": [
                {"label": "Base move, 2br interstate", "amount": 3400.0, "disclosed_upfront": True},
                {"label": "Piano handling", "amount": 350.0, "disclosed_upfront": True},
                {"label": "Stair carry, 3 flights", "amount": 150.0, "disclosed_upfront": True},
            ],
            "hidden_fees": [],
            "insurance": "Full value protection included",
            "cancellation_terms": "Free cancellation up to 7 days before pickup",
            "binding": True,
            "crew_size": 4,
            "eta_window": "2 to 5 business days",
            "red_flags": [],
            "confidence": 0.94,
        },
        "negotiation": {
            "opening_ask": 3900.0,
            "final_price": 3900.0,
            "rounds": 2,
            "counters": [{"round": 1, "ask": 3400.0, "response": 3900.0}],
            "concessions_won": ["wardrobe boxes waived", "fuel surcharge waived"],
            "tactics_used": ["market rate anchor", "competing quotes"],
            "walked_away": False,
        },
    },
    {
        "id": "call_demo_budgetvan",
        "vendor": "BudgetVan Movers",
        "offset": 12,
        "minutes": 9,
        "transcript": [
            {"role": "agent", "text": "Hi, this is Sero, an AI assistant collecting moving quotes for a client. Happy to keep going if you are."},
            {"role": "vendor", "text": "Sure. Dev speaking."},
            {"role": "agent", "text": "Brooklyn to Austin, two bedroom, August 15th, third floor walkup, one piano."},
            {"role": "vendor", "text": "We can do that at $2,650. Best rate you'll find on that lane."},
            {"role": "agent", "text": "Is $2,650 binding, or is it an estimate that can move on the day?"},
            {"role": "vendor", "text": "It's a non binding estimate. Final is based on actual weight."},
            {"role": "agent", "text": "What's not in the $2,650? I'd rather know now than on the truck."},
            {"role": "vendor", "text": "There's a fuel surcharge, and travel time is billed both ways."},
            {"role": "agent", "text": "What do those come to on this route, and what about the three flights of stairs and the piano?"},
            {"role": "vendor", "text": "Fuel is $290. Travel time both ways is $340. Stairs are $75 a flight so $225. Piano is $400."},
            {"role": "agent", "text": "So the real number is closer to $3,905, not $2,650. That's above two binding quotes I already have. What can you do on the total?"},
            {"role": "vendor", "text": "Hold on. I can drop the piano fee to $200 and eat the travel time. Call it $3,610."},
            {"role": "agent", "text": "Still not binding though, so $3,610 is a floor rather than a price. Noted, thank you."},
        ],
        "quote": {
            "base_price": 2650.0,
            "final_price": 3610.0,
            "line_items": [
                {"label": "Base move, 2br interstate", "amount": 2650.0, "disclosed_upfront": True},
                {"label": "Fuel surcharge", "amount": 290.0, "disclosed_upfront": False},
                {"label": "Travel time, both ways", "amount": 340.0, "disclosed_upfront": False},
                {"label": "Stair carry, 3 flights", "amount": 225.0, "disclosed_upfront": False},
                {"label": "Piano handling", "amount": 400.0, "disclosed_upfront": False},
            ],
            # disclosed_on_probe, not disclosed_upfront: the UI reads the former
            # and a hidden fee written with the wrong key silently vanishes from
            # the ledger, which is the one page this call exists to populate.
            "hidden_fees": [
                {"label": "Fuel surcharge", "amount": 290.0, "disclosed_on_probe": True},
                {"label": "Travel time, both ways", "amount": 340.0, "disclosed_on_probe": True},
                {"label": "Stair carry, 3 flights", "amount": 225.0, "disclosed_on_probe": True},
                {"label": "Piano handling", "amount": 400.0, "disclosed_on_probe": True},
            ],
            "insurance": "Released value only, 60 cents per pound",
            "cancellation_terms": "Deposit non refundable inside 14 days",
            "binding": False,
            "crew_size": 3,
            "eta_window": "3 to 10 business days",
            "red_flags": [
                "Headline price excluded $1,255 in fees disclosed only when asked",
                "Non binding estimate, final price set by actual weight",
                "Released value coverage only, 60 cents per pound",
                "Delivery window up to 10 business days",
            ],
            "confidence": 0.91,
        },
        "negotiation": {
            "opening_ask": 2650.0,
            "final_price": 3610.0,
            "rounds": 3,
            "counters": [
                {"round": 1, "ask": "itemise everything not in the headline", "response": "disclosed $1,255"},
                {"round": 2, "ask": 3200.0, "response": 3610.0},
            ],
            "concessions_won": ["piano fee cut from $400 to $200", "travel time waived"],
            "tactics_used": ["fee interrogation", "competing binding quotes"],
            "walked_away": False,
        },
    },
    {
        "id": "call_demo_harbor",
        "vendor": "Harbor Relocation",
        "offset": 26,
        "minutes": 11,
        "transcript": [
            {"role": "agent", "text": "Hi, Sero here, an AI assistant gathering moving quotes for a client. Fine to continue?"},
            {"role": "vendor", "text": "Go ahead."},
            {"role": "agent", "text": "Brooklyn to Austin, 2br, August 15th. Third floor walkup, elevator at the other end, one upright piano."},
            {"role": "vendor", "text": "We'd be around $3,750 for that, binding, four man crew."},
            {"role": "agent", "text": "I have a binding quote at $3,900 with full value protection, and a non binding one that lands near $3,610 once its fees are counted. Published range on this lane is $2,900 to $4,400. $3,750 is mid band, and I'd need a reason to pay it."},
            {"role": "vendor", "text": "What's the other binding quote including?"},
            {"role": "agent", "text": "Full value protection, piano handling, stairs, and a two to five day window, all written in."},
            {"role": "vendor", "text": "Let me look at the date. August 15th is midweek and we have a truck already routed to Dallas that week, so the deadhead is shorter for us. I can do $3,180 binding, same inclusions, if you're flexible by a day either side of the 15th."},
            {"role": "agent", "text": "The client has two days of flexibility, so that works. Is the piano and the stair carry inside the $3,180?"},
            {"role": "vendor", "text": "Both included. Four man crew, full value protection, two to four day delivery."},
            {"role": "agent", "text": "And no deposit?"},
            {"role": "vendor", "text": "No deposit. You pay on delivery."},
            {"role": "agent", "text": "That's the strongest offer I have. I'll put it in front of the client."},
        ],
        "quote": {
            "base_price": 3750.0,
            "final_price": 3180.0,
            "line_items": [
                {"label": "Base move, 2br interstate", "amount": 2780.0, "disclosed_upfront": True},
                {"label": "Piano handling", "amount": 250.0, "disclosed_upfront": True},
                {"label": "Stair carry, 3 flights", "amount": 150.0, "disclosed_upfront": True},
                {"label": "Full value protection", "amount": 0.0, "disclosed_upfront": True},
            ],
            "hidden_fees": [],
            "insurance": "Full value protection included",
            "cancellation_terms": "Free cancellation up to 5 days before pickup, no deposit",
            "binding": True,
            "crew_size": 4,
            "eta_window": "2 to 4 business days",
            "red_flags": [],
            "confidence": 0.96,
        },
        "negotiation": {
            "opening_ask": 3750.0,
            "final_price": 3180.0,
            "rounds": 2,
            "counters": [{"round": 1, "ask": 3200.0, "response": 3180.0}],
            "concessions_won": [
                "$570 off the opening price",
                "piano handling included",
                "no deposit",
                "delivery window tightened to 2 to 4 days",
            ],
            "tactics_used": [
                "competing binding quote",
                "market rate anchor",
                "date flexibility traded for price",
            ],
            "walked_away": False,
        },
    },
    {
        "id": "call_demo_clearway",
        "vendor": "Clearway Movers",
        "offset": 41,
        "minutes": 3,
        "transcript": [
            {"role": "agent", "text": "Hi, this is Sero, an AI assistant collecting moving quotes. Alright to continue?"},
            {"role": "vendor", "text": "Yeah, what've you got?"},
            {"role": "agent", "text": "Brooklyn to Austin, two bedroom, August 15th, one upright piano, three flights at origin."},
            {"role": "vendor", "text": "We don't take pianos. No specialty handling on our trucks, and I'm not going to quote you a number I can't honour."},
            {"role": "agent", "text": "Understood, I'd rather have that now than on moving day. Would you quote it without the piano if the client moved it separately?"},
            {"role": "vendor", "text": "Then yeah, but you're looking at a separate piano mover on top and it's rarely worth it. I'd take the other quote."},
            {"role": "agent", "text": "Appreciate the straight answer. I'll mark this as declined."},
        ],
        "quote": None,
        "negotiation": None,
    },
]


# The ranking as written here is keyed by vendor name, because vendor and quote
# ids are generated at insert time and are not knowable while writing the seed.
# _resolve_ranked() swaps the names for ids before the row is stored, so what
# lands in the database matches the RankedEntry contract the UI reads:
# vendor_id, quote_id, rank, score, rationale.
_RANKED: list[dict] = [
    {
        "rank": 1,
        "vendor": "Harbor Relocation",
        "score": 0.93,
        "rationale": (
            "Under target at $3,180 and binding. The only mover that moved on "
            "leverage, giving back $570 for a day of date flexibility."
        ),
    },
    {
        "rank": 2,
        "vendor": "BudgetVan Movers",
        "score": 0.54,
        "rationale": (
            "Lowest headline at $2,650, highest real cost at $3,610 once the "
            "fees it disclosed only when asked are counted. Not binding."
        ),
    },
    {
        "rank": 3,
        "vendor": "Apex Moving Co.",
        "score": 0.68,
        "rationale": (
            "Fully disclosed, binding and credible, but never moved off its "
            "opening $3,900."
        ),
    },
    {
        "rank": 4,
        "vendor": "Clearway Movers",
        "score": 0.20,
        "rationale": (
            "Will not handle a piano, and said so rather than quoting a number "
            "it could not honour."
        ),
    },
]


def _resolve_ranked(
    vendors: dict[str, str], quote_ids: dict[str, str]
) -> list[dict]:
    """Bind the ranking to the ids that were actually inserted.

    A vendor with no quote row keeps an empty quote_id rather than being
    dropped: a mover that declined is part of the story the ranking tells, and
    hiding it would make the recommendation look like it never called them.
    """
    resolved = []
    for entry in _RANKED:
        name = entry["vendor"]
        vendor_id = vendors.get(name)
        if vendor_id is None:
            raise RuntimeError(f"demo ranking names an unknown vendor: {name!r}")

        resolved.append(
            {
                "vendor_id": vendor_id,
                "quote_id": quote_ids.get(name, ""),
                "rank": entry["rank"],
                "score": entry["score"],
                "rationale": entry["rationale"],
            }
        )
    return resolved
