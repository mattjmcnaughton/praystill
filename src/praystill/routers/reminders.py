"""Reminder times and the browsers that receive them: the signed-in person's own.

No agent tool calls these: only a person in their browser sets when they are
reminded or which phones are.
"""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.db import get_session
from praystill.dtos.prayer import PushDeviceIn, ReminderTimes
from praystill.routers.auth import CurrentUser
from praystill.services import reminders

router = APIRouter(prefix="/api", tags=["reminders"])

Session = Annotated[AsyncSession, Depends(get_session)]


@router.put("/me/reminders")
async def set_reminders(
    body: ReminderTimes, session: Session, user: CurrentUser
) -> dict:
    """Up to three times of day, on the wall clock of `time_zone`."""
    times = await reminders.set_times(session, user, body.times, body.time_zone)
    return {"reminder_times": times}


@router.post("/push-devices")
async def register_push_device(
    body: PushDeviceIn, session: Session, user: CurrentUser
) -> dict:
    """Keep this browser's push subscription; sent again on every launch."""
    device_id = await reminders.register_device(
        session,
        user,
        endpoint=body.endpoint,
        p256dh=body.keys.p256dh,
        auth=body.keys.auth,
        time_zone=body.time_zone,
    )
    return {"id": device_id}


@router.delete("/push-devices/{device_id}")
async def remove_push_device(
    device_id: int, session: Session, user: CurrentUser
) -> dict:
    await reminders.remove_device(session, user, device_id)
    return {}
