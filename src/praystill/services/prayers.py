"""Saving the prayers people pray, reading back their recent ones, and the days
they prayed."""

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import ColumnElement, Date, cast, func, select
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


# A prayer that ends before 3 am belongs to the evening before, so a late examen
# lands on the day it looks back on.
DAY_STARTS = timedelta(hours=3)
# A week, Monday to Sunday, counts toward the streak with prayer on this many days.
DAYS_A_WEEK = 4


def today(zone: ZoneInfo) -> date:
    """The prayer day it is now where the person is."""
    return (datetime.now(zone) - DAY_STARTS).date()


async def days(session: AsyncSession, user: User, zone: ZoneInfo) -> set[date]:
    """Every day the person prayed, in their time zone."""
    local = func.timezone(zone.key, PrayerSession.ended_at)
    day: ColumnElement[date] = cast(local - DAY_STARTS, Date)
    rows = await session.scalars(
        select(day).where(PrayerSession.user_id == user.id).distinct()
    )
    return set(rows)


def weeks_in_a_row(prayed: set[date], today: date) -> int:
    """Weeks in a row with prayer on DAYS_A_WEEK days. This week counts once it
    gets there; until then the streak is the run of weeks before it."""

    def counts(monday: date) -> bool:
        return sum(monday + timedelta(i) in prayed for i in range(7)) >= DAYS_A_WEEK

    monday = today - timedelta(today.weekday())
    weeks = 1 if counts(monday) else 0
    while counts(monday := monday - timedelta(7)):
        weeks += 1
    return weeks
