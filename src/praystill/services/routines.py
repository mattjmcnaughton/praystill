"""Routines: the person's own, which only they make and change in the app.

Everyone starts with three (`STARTERS`), added when they first sign in; people
who signed in before routines existed got them from migration 0007. They read
their routines with the opening screen (`library.me`), so home makes no
request of its own for them.
"""

from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.dtos.routines import (
    ExamenStep,
    LectioStep,
    MemorizeStep,
    ReadStep,
    RoutineIn,
    RoutineOut,
    WordStep,
)
from praystill.models import Routine, User

MAX_ROUTINES = 12

STARTERS = (
    RoutineIn(name="Morning", part="morning", steps=[LectioStep(), MemorizeStep()]),
    RoutineIn(
        name="Midday",
        part="midday",
        steps=[ReadStep(), WordStep(minutes=5, word="Jesus")],
    ),
    RoutineIn(
        name="Night",
        part="night",
        steps=[ExamenStep(stretches=True), WordStep(word="peace")],
    ),
)


def starters(user_id: int) -> list[Routine]:
    return [_row(Routine(user_id=user_id), r) for r in STARTERS]


def _row(row: Routine, body: RoutineIn) -> Routine:
    row.name = body.name
    row.part = body.part
    row.off = body.off
    row.skipped_on = body.skipped_on
    row.done_on = body.done_on
    row.steps = [s.model_dump() for s in body.steps]
    return row


def _out(row: Routine) -> RoutineOut:
    return RoutineOut.model_validate(
        {
            "id": row.id,
            "name": row.name,
            "part": row.part,
            "off": row.off,
            "skipped_on": row.skipped_on,
            "done_on": row.done_on,
            "steps": row.steps,
        }
    )


async def routines(session: AsyncSession, user: User) -> list[RoutineOut]:
    """The person's routines, oldest first."""
    rows = await session.scalars(
        select(Routine).where(Routine.user_id == user.id).order_by(Routine.id)
    )
    return [_out(r) for r in rows]


async def create(session: AsyncSession, user: User, body: RoutineIn) -> RoutineOut:
    count = await session.scalar(
        select(func.count()).select_from(Routine).where(Routine.user_id == user.id)
    )
    if (count or 0) >= MAX_ROUTINES:
        raise HTTPException(422, f"At most {MAX_ROUTINES} routines.")
    row = _row(Routine(user_id=user.id), body)
    session.add(row)
    await session.commit()
    return _out(row)


async def update(
    session: AsyncSession, user: User, routine_id: int, body: RoutineIn
) -> RoutineOut:
    row = await session.scalar(
        select(Routine).where(Routine.id == routine_id, Routine.user_id == user.id)
    )
    if row is None:
        raise HTTPException(404, "No such routine.")
    _row(row, body)
    await session.commit()
    return _out(row)


async def remove(session: AsyncSession, user: User, routine_id: int) -> None:
    """Delete a routine; one already gone, or another person's, changes nothing."""
    await session.execute(
        delete(Routine).where(Routine.id == routine_id, Routine.user_id == user.id)
    )
    await session.commit()
