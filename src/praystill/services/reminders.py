"""Daily reminders to pray, over Web Push (Koach's design, ADR 0018 there).

**Settings** are the person's alone, in Settings: up to three times of day,
and the phones and browsers that registered for notifications. Only a
signed-in browser reaches these routes, never an agent.

**The tick** runs every 5 minutes inside the web process. For each reminder
time that has passed today in the person's zone, at most 2 hours ago, it
claims the day's send in `reminder_send` (`on conflict do nothing`) and sends
only if it won, so each time goes at most once a day, even across restarts.
A reminder more than 2 hours late, after a deploy or a pause, is dropped.

**Neon stays asleep between reminders.** Neon suspends its compute after 5
idle minutes, so a tick that queried every 5 minutes would keep it awake all
day. The tick holds the schedule (each person's zone and times, for people
with a device) in memory, loaded at start and again after this process
changes a time, a device or a zone, and touches the database only when a
reminder falls due: the claim, the devices, the outcome.
"""

import asyncio
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import structlog
from fastapi import HTTPException
from sqlalchemy import delete, exists, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from praystill import db
from praystill.config import Settings
from praystill.models import PushDevice, ReminderSend, User
from praystill.services.push import (
    PushMessage,
    PushResult,
    PushSender,
    Subscription,
    configured_sender,
    is_allowed_endpoint,
    subscription_keys,
)

log = structlog.get_logger(__name__)

TICK = timedelta(minutes=5)
# A reminder more than this late, after a deploy or a pause, is dropped.
LATE = timedelta(hours=2)
MAX_TIMES = 3
# Devices kept per person; registering another forgets the least recently seen.
MAX_DEVICES = 10

# What a reminder says: an invitation, never a count or a nudge about a streak.
LINES = (
    "A few minutes of stillness are waiting for you.",
    "Be still, and know. Come and pray when you're ready.",
    "Set down what you're carrying for a moment.",
    "Come and rest a while.",
    "There's room for a few quiet minutes.",
    "Breathe, and turn toward God for a little while.",
    "A moment to listen, if you have it.",
)


def sender(config: Settings) -> PushSender:
    return configured_sender(
        config.vapid_private_key.get_secret_value(), config.browser_origin
    )


def zone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(422, "Unknown time zone.") from None


def due(at: time, local_now: datetime) -> bool:
    """`at` has passed today, at most `LATE` ago; never past local midnight.

    `local_now` is aware, in the person's zone, so a change to or from summer
    time moves the reminder with the clock on the wall.
    """
    start = datetime.combine(local_now.date(), at, tzinfo=local_now.tzinfo)
    return start <= local_now < start + LATE


def message(day: date, at: time) -> PushMessage:
    """The reminder for one time on one day: a line that changes day to day."""
    line = LINES[(day.toordinal() + at.hour) % len(LINES)]
    return PushMessage(line, f"pray-{day.isoformat()}-{at:%H%M}")


# --- settings ----------------------------------------------------------------


async def set_times(
    session: AsyncSession, user: User, times: list[time], time_zone: str
) -> list[time]:
    """Replace the person's reminder times, on their phone's wall clock."""
    zone(time_zone)
    if any(t.tzinfo is not None for t in times):
        raise HTTPException(422, "Give times of day without a zone.")
    kept = sorted({t.replace(second=0, microsecond=0) for t in times})
    if len(kept) > MAX_TIMES:
        raise HTTPException(422, f"At most {MAX_TIMES} reminders a day.")
    user.reminder_times = kept
    user.time_zone = time_zone
    await session.commit()
    changed()
    return kept


async def register_device(
    session: AsyncSession,
    user: User,
    *,
    endpoint: str,
    p256dh: str,
    auth: str,
    time_zone: str | None,
) -> int:
    """Keep this browser's subscription; repeating it refreshes its keys.

    The app repeats it on every launch, because iOS can drop a subscription
    without a word, and sends the phone's zone, so reminders follow a person
    who travels.
    """
    if not is_allowed_endpoint(endpoint):
        raise HTTPException(
            422,
            "This browser's push service isn't one praystill sends to. "
            "Try Safari on iPhone, or Chrome, Firefox or Edge.",
        )
    try:
        subscription_keys(p256dh, auth)
    except ValueError:
        raise HTTPException(
            422, "Those aren't a Web Push subscription's keys."
        ) from None
    if time_zone is not None:
        zone(time_zone)
    had_device = await session.scalar(
        select(exists().where(PushDevice.user_id == user.id))
    )
    values = {
        "user_id": user.id,
        "p256dh": p256dh,
        "auth": auth,
        "last_seen_at": func.clock_timestamp(),
    }
    statement = insert(PushDevice).values(endpoint=endpoint, **values)
    # Another person's endpoint moves to this one only with the same keys: the
    # same browser, now signed in as someone else. Knowing an endpoint alone
    # never takes it over.
    same_browser = (PushDevice.user_id == statement.excluded.user_id) | (
        (PushDevice.p256dh == statement.excluded.p256dh)
        & (PushDevice.auth == statement.excluded.auth)
    )
    device_id = await session.scalar(
        statement.on_conflict_do_update(
            index_elements=[PushDevice.endpoint], set_=values, where=same_browser
        ).returning(PushDevice.id)
    )
    if device_id is None:
        raise HTTPException(409, "This browser is registered with other keys.")
    newest = (
        select(PushDevice.id)
        .where(PushDevice.user_id == user.id)
        .order_by(PushDevice.last_seen_at.desc(), PushDevice.id.desc())
        .limit(MAX_DEVICES)
    )
    await session.execute(
        delete(PushDevice).where(
            PushDevice.user_id == user.id, PushDevice.id.not_in(newest)
        )
    )
    moved = time_zone is not None and time_zone != user.time_zone
    if moved:
        user.time_zone = time_zone
    await session.commit()
    # Only what the schedule holds: a person's first device, or a new zone.
    if moved or not had_device:
        changed()
    return device_id


async def remove_device(session: AsyncSession, user: User, device_id: int) -> None:
    """Forget a device; one already gone, or another person's, changes nothing."""
    await session.execute(
        delete(PushDevice).where(
            PushDevice.id == device_id, PushDevice.user_id == user.id
        )
    )
    await session.commit()
    changed()


# --- sending -----------------------------------------------------------------


async def _deliver(push: PushSender, user_id: int, note: PushMessage) -> str:
    async with db.async_session() as session:
        devices = (
            await session.scalars(
                select(PushDevice)
                .where(PushDevice.user_id == user_id)
                .order_by(PushDevice.id)
            )
        ).all()
    results: set[PushResult] = set()
    for device in devices:
        try:
            async with asyncio.timeout(15):
                result = await push.send(
                    Subscription(device.endpoint, device.p256dh, device.auth), note
                )
        except Exception:
            result = PushResult.ERROR
            # Never the device, endpoint or exception text: they hold capabilities.
            log.warning("reminder_send_failed")
        if result == PushResult.GONE:
            # Unless it was registered again since: a stale 410 never removes
            # a fresh subscription.
            async with db.async_session() as session:
                await session.execute(
                    delete(PushDevice).where(
                        PushDevice.id == device.id,
                        PushDevice.last_seen_at == device.last_seen_at,
                    )
                )
                await session.commit()
            changed()
        results.add(result)
    # One device's success doesn't hide another's failure. With no device
    # left, they were all gone.
    order = (PushResult.ERROR, PushResult.DELIVERED, PushResult.GONE)
    return next((str(r) for r in order if r in results), str(PushResult.GONE))


async def _remind(
    push: PushSender, user_id: int, day: date, at: time, now: datetime
) -> str:
    async with db.async_session() as session:
        won = await session.scalar(
            insert(ReminderSend)
            .values(user_id=user_id, local_date=day, at=at, sent_at=now)
            .on_conflict_do_nothing()
            .returning(ReminderSend.user_id)
        )
        await session.commit()
    if won is None:
        return "already_claimed"
    try:
        outcome = await _deliver(push, user_id, message(day, at))
    except Exception:
        outcome = "error"
        log.warning("reminder_failed")
    async with db.async_session() as session:
        await session.execute(
            update(ReminderSend)
            .where(
                ReminderSend.user_id == user_id,
                ReminderSend.local_date == day,
                ReminderSend.at == at,
            )
            .values(outcome=outcome)
        )
        await session.commit()
    log.info("reminder", outcome=outcome)
    return outcome


@dataclass(frozen=True)
class Scheduled:
    user_id: int
    time_zone: str
    times: tuple[time, ...]


async def load_schedule() -> list[Scheduled]:
    """Everyone with a reminder time, a zone and a device."""
    async with db.async_session() as session:
        rows = await session.execute(
            select(User.id, User.time_zone, User.reminder_times).where(
                func.cardinality(User.reminder_times) > 0,
                User.time_zone.is_not(None),
                exists().where(PushDevice.user_id == User.id),
            )
        )
        return [Scheduled(r[0], r[1] or "UTC", tuple(r[2])) for r in rows]


async def send_due(
    push: PushSender,
    now: datetime,
    schedule: Iterable[Scheduled],
    handled: set[tuple[int, date, time]],
) -> Counter[str]:
    """Send every reminder due at `now`; one tick. Returns how each went.

    `handled` holds what this process already claimed or lost, so a due
    reminder costs one claim. A claim that fails, such as on a dropped
    connection, isn't added: it is tried again next tick, and the people after
    it still get theirs.
    """
    counts: Counter[str] = Counter()
    for row in schedule:
        try:
            local = now.astimezone(ZoneInfo(row.time_zone))
        except (ZoneInfoNotFoundError, ValueError):
            continue
        for at in row.times:
            key = (row.user_id, local.date(), at)
            if key in handled or not due(at, local):
                continue
            try:
                outcome = await _remind(push, row.user_id, local.date(), at, now)
            except Exception:
                log.warning("reminder_claim_failed")
                counts["claim_failed"] += 1
                continue
            handled.add(key)
            counts[outcome] += 1
    return counts


# --- the job -----------------------------------------------------------------

_schedule: list[Scheduled] | None = None
# Counts changes, so a schedule read while one happened isn't kept.
_generation = 0
_handled: set[tuple[int, date, time]] = set()


def changed() -> None:
    """A time, device or zone changed: read the schedule again next tick."""
    global _schedule, _generation
    _schedule = None
    _generation += 1


async def tick(config: Settings, now: datetime) -> Counter[str]:
    """One tick of the job, with the schedule held between ticks."""
    global _schedule
    push = sender(config)
    if push.public_key is None:
        # No VAPID key, so no browser could have subscribed.
        return Counter()
    schedule = _schedule
    if schedule is None:
        generation = _generation
        schedule = await load_schedule()
        # A change committed while this read ran may be missing from it.
        if generation == _generation:
            _schedule = schedule
    # Two days back is past any reminder's window in any zone.
    oldest = now.date() - timedelta(days=2)
    _handled.difference_update({k for k in _handled if k[1] < oldest})
    return await send_due(push, now, schedule, _handled)


async def run(config: Settings) -> None:
    """Tick every 5 minutes until cancelled at shutdown."""
    while True:
        try:
            await tick(config, datetime.now(UTC))
        except Exception:
            log.warning("reminder_tick_failed")
        await asyncio.sleep(TICK.total_seconds())
