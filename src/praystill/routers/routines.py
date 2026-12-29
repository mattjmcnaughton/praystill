"""Routines: the signed-in person's own. They are read with `/api/me`.

No agent tool calls these: only a person in their browser shapes their day.
"""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.db import get_session
from praystill.dtos.routines import RoutineIn, RoutineOut
from praystill.routers.auth import CurrentUser
from praystill.services import routines

router = APIRouter(prefix="/api", tags=["routines"])

Session = Annotated[AsyncSession, Depends(get_session)]


@router.post("/routines")
async def create_routine(
    body: RoutineIn, session: Session, user: CurrentUser
) -> RoutineOut:
    return await routines.create(session, user, body)


@router.put("/routines/{routine_id}")
async def update_routine(
    routine_id: int, body: RoutineIn, session: Session, user: CurrentUser
) -> RoutineOut:
    """Replace a routine: its name, when it is for, off, skipped and its steps."""
    return await routines.update(session, user, routine_id, body)


@router.delete("/routines/{routine_id}")
async def delete_routine(routine_id: int, session: Session, user: CurrentUser) -> dict:
    await routines.remove(session, user, routine_id)
    return {}
