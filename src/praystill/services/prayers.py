"""Saving the prayers people pray, and reading back their recent ones."""

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.dtos.prayer import PrayerIn
from praystill.models import Passage, PrayerSession, User


async def save(
    session: AsyncSession, user: User, prayer: PrayerIn, request_key: str | None
) -> tuple[PrayerSession, Passage | None]:
    """Save one prayer. A retry with the same Idempotency-Key returns the first."""
    key = f"{user.id}:{request_key}"[:64] if request_key else None
    if key:
        found = await session.scalar(
            select(PrayerSession).where(PrayerSession.request_key == key)
        )
        if found:
            return found, await _passage(session, found)
    passage = None
    if prayer.passage_id is not None:
        passage = await session.get(Passage, prayer.passage_id)
        if passage is None:
            raise HTTPException(422, "No such passage.")
    row = PrayerSession(
        user_id=user.id, request_key=key, **prayer.model_dump(exclude_none=False)
    )
    session.add(row)
    try:
        await session.commit()
    except IntegrityError:  # the same retry arrived twice at once
        await session.rollback()
        found = await session.scalar(
            select(PrayerSession).where(PrayerSession.request_key == key)
        )
        if found is None:
            raise
        return found, await _passage(session, found)
    return row, passage


async def _passage(session: AsyncSession, prayer: PrayerSession) -> Passage | None:
    return await session.get(Passage, prayer.passage_id) if prayer.passage_id else None


async def recent(
    session: AsyncSession, user: User, limit: int
) -> list[tuple[PrayerSession, str | None]]:
    """The person's latest prayers, newest first, with each passage's reference."""
    rows = await session.execute(
        select(PrayerSession, Passage.reference)
        .outerjoin(Passage, Passage.id == PrayerSession.passage_id)
        .where(PrayerSession.user_id == user.id)
        .order_by(PrayerSession.ended_at.desc())
        .limit(limit)
    )
    return [(prayer, reference) for prayer, reference in rows.all()]
