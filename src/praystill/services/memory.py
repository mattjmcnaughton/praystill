"""Memorizing scripture: queueing passages, the six-step schedule, and reviews.

A passage climbs six steps, drawn as the six panes of the window. After the
first time it is learned it comes back the next day; then each review that
needed no help lights a pane and waits longer (``INTERVALS``). A slip keeps the
step and repeats its wait; needing the text drops two panes, never below none,
and brings it back the next day. A passage overdue by more than its whole wait
drops one pane first.

"Today" is the person's own date, sent by the app, so a review at 9 pm in New
York counts for that day.
"""

from datetime import UTC, date, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.dtos.reading import (
    MemorizeIn,
    MemoryCard,
    MemoryItemOut,
    MemoryOut,
    Queued,
    ReviewIn,
)
from praystill.models import (
    BibleVerse,
    MemoryItem,
    MemoryReview,
    Passage,
    Recording,
    User,
)
from praystill.services import recording, scripture

# Days until the next review, by panes lit. Six lit is known.
INTERVALS = (1, 3, 7, 16, 35, 90, 180)
KNOWN = len(INTERVALS) - 1
# The next part of a long passage starts once the one before has this many.
UNLOCKS_AT = 2
# A part is at most this many verses and words; one long verse is a part alone.
PART_VERSES = 3
PART_WORDS = 75
# Passages reviewed in one day, about a minute each, most overdue first.
MAX_REVIEWS = 10


def schedule(
    step: int, reviews: int, due_on: date | None, today: date, result: str
) -> tuple[int, date]:
    """The panes lit and the next review's day, after a review on ``today``."""
    if reviews == 0:  # learning it: no pane yet, and again tomorrow
        return 0, today + timedelta(days=1)
    if step and due_on is not None and (today - due_on).days > INTERVALS[step]:
        step -= 1
    if result == "again":
        return max(0, step - 2), today + timedelta(days=1)
    if result == "good":
        step = min(KNOWN, step + 1)
    return step, today + timedelta(days=INTERVALS[step])


def split_parts(verses: list[tuple[int, int]]) -> list[tuple[int, int]]:
    """``(verse, words)`` pairs, in order, as ``(first, last)`` parts to learn."""
    parts: list[list[tuple[int, int]]] = []
    for verse in verses:
        part = parts[-1] if parts else None
        if (
            part is None
            or len(part) == PART_VERSES
            or sum(w for _, w in part) + verse[1] > PART_WORDS
        ):
            parts.append([verse])
        else:
            part.append(verse)
    return [(p[0][0], p[-1][0]) for p in parts]


def due_today(items: list[MemoryItem], today: date) -> list[MemoryItem]:
    """Today's review: one new passage unless one started today already, then
    the passages due, most overdue first, up to ``MAX_REVIEWS``."""
    started_today = any(i.started_on == today for i in items)
    waiting = sorted(
        (i for i in items if i.reviews == 0 and i.due_on and i.due_on <= today),
        key=lambda i: (i.due_on, i.id),
    )
    due = sorted(
        (i for i in items if i.reviews and i.due_on and i.due_on <= today),
        key=lambda i: (i.due_on, i.id),
    )
    return ([] if started_today else waiting[:1]) + due[:MAX_REVIEWS]


def checked(today: date) -> date:
    """The person's date, which is never more than a day from the server's."""
    if abs((today - datetime.now(UTC).date()).days) > 1:
        raise HTTPException(422, "Your device's date looks wrong.")
    return today


def _out(item: MemoryItem, passage: Passage) -> MemoryItemOut:
    return MemoryItemOut(
        id=item.id,
        reference=passage.reference,
        book=passage.book_code,
        chapter=passage.chapter,
        first=passage.first_verse,
        last=passage.last_verse,
        step=item.step,
        reviews=item.reviews,
        due_on=item.due_on,
    )


async def _cards(
    session: AsyncSession, user: User, rows: list[tuple[MemoryItem, Passage]]
) -> list[MemoryCard]:
    ids = [p.id for _, p in rows]
    recordings = {
        r.passage_id: r
        for r in await session.scalars(
            select(Recording).where(
                Recording.passage_id.in_(ids), Recording.voice == user.voice
            )
        )
    }
    return [
        MemoryCard(
            **_out(item, passage).model_dump(),
            phrases=passage.phrases,
            recording=recording.as_out(recordings.get(passage.id)),
        )
        for item, passage in rows
    ]


async def _rows(session: AsyncSession, user: User) -> list[tuple[MemoryItem, Passage]]:
    rows = await session.execute(
        select(MemoryItem, Passage)
        .join(Passage, Passage.id == MemoryItem.passage_id)
        .where(MemoryItem.user_id == user.id)
        .order_by(MemoryItem.due_on.asc().nulls_last(), MemoryItem.id)
    )
    return [(item, passage) for item, passage in rows.all()]


async def due_count(session: AsyncSession, user: User, today: date) -> int:
    items = (
        await session.scalars(select(MemoryItem).where(MemoryItem.user_id == user.id))
    ).all()
    return len(due_today(list(items), today))


async def memory(session: AsyncSession, user: User, today: date) -> MemoryOut:
    """Today's review and every passage the person is memorizing."""
    rows = await _rows(session, user)
    due = {i.id for i in due_today([item for item, _ in rows], checked(today))}
    ordered = [r for r in rows if r[0].id in due]
    ordered.sort(key=lambda r: (r[0].reviews > 0, r[0].due_on, r[0].id))
    return MemoryOut(
        due=await _cards(session, user, ordered),
        items=[_out(item, passage) for item, passage in rows],
    )


async def queue(session: AsyncSession, user: User, body: MemorizeIn) -> Queued:
    """Start memorizing these verses, split into parts learned in order.

    Parts already being memorized are kept as they are. The first new part is
    due today; each later one waits for the part before it.
    """
    today = checked(body.today)
    book = body.book.upper()
    first, last = sorted((body.first, body.last))
    if last - first + 1 > scripture.MAX_VERSES:
        raise HTTPException(422, f"Choose up to {scripture.MAX_VERSES} verses.")
    verses = (
        await session.scalars(
            select(BibleVerse)
            .where(
                BibleVerse.book_code == book,
                BibleVerse.chapter == body.chapter,
                BibleVerse.verse.between(first, last),
            )
            .order_by(BibleVerse.verse)
        )
    ).all()
    if not verses:
        raise HTTPException(404, "No such verses in the BSB.")
    counts = [
        (v.verse, sum(len(line["text"].split()) for line in v.lines)) for v in verses
    ]
    passages = [
        await scripture.find_or_make_passage(session, book, body.chapter, a, b)
        for a, b in split_parts(counts)
    ]
    for attempt in range(2):
        rows: list[tuple[MemoryItem, Passage]] = []
        before: MemoryItem | None = None
        for passage in passages:
            item = await session.scalar(
                select(MemoryItem).where(
                    MemoryItem.user_id == user.id, MemoryItem.passage_id == passage.id
                )
            )
            if item is None:
                ready = before is None or before.step >= UNLOCKS_AT
                item = MemoryItem(
                    user_id=user.id,
                    passage_id=passage.id,
                    follows_id=before.id if before else None,
                    step=0,
                    reviews=0,
                    due_on=today if ready else None,
                )
                session.add(item)
                await session.flush()
            rows.append((item, passage))
            before = item
        try:
            await session.commit()
            break
        except IntegrityError:  # the same verses queued twice at once
            await session.rollback()
            if attempt:
                raise
    return Queued(cards=await _cards(session, user, rows))


async def review(
    session: AsyncSession,
    user: User,
    item_id: int,
    body: ReviewIn,
    request_key: str | None,
) -> MemoryItemOut:
    """Record one review and set the next one. A retry with the same
    Idempotency-Key returns the passage as the first left it."""
    today = checked(body.today)
    key = f"{user.id}:{request_key}"[:64] if request_key else None
    found = await _item(session, user, item_id)
    if key and await session.scalar(
        select(MemoryReview.id).where(MemoryReview.request_key == key)
    ):
        return _out(*found)
    item, passage = found
    before = item.step
    item.step, item.due_on = schedule(
        item.step, item.reviews, item.due_on, today, body.result
    )
    item.reviews += 1
    item.started_on = item.started_on or today
    session.add(
        MemoryReview(
            item_id=item.id,
            result=body.result,
            step_before=before,
            step_after=item.step,
            reviewed_on=today,
            request_key=key,
        )
    )
    if item.step >= UNLOCKS_AT:
        await _start_next(session, item.id, today)
    try:
        await session.commit()
    except IntegrityError:  # the same retry arrived twice at once
        await session.rollback()
        return _out(*await _item(session, user, item_id))
    return _out(item, passage)


async def forget(session: AsyncSession, user: User, item_id: int) -> None:
    """Stop memorizing a passage. A part waiting for it starts today."""
    item, _ = await _item(session, user, item_id)
    await _start_next(session, item.id, datetime.now(UTC).date())
    await session.delete(item)
    await session.commit()


async def _start_next(session: AsyncSession, item_id: int, today: date) -> None:
    await session.execute(
        update(MemoryItem)
        .where(MemoryItem.follows_id == item_id, MemoryItem.due_on.is_(None))
        .values(due_on=today)
    )


async def _item(
    session: AsyncSession, user: User, item_id: int
) -> tuple[MemoryItem, Passage]:
    row = (
        await session.execute(
            select(MemoryItem, Passage)
            .join(Passage, Passage.id == MemoryItem.passage_id)
            .where(MemoryItem.id == item_id, MemoryItem.user_id == user.id)
        )
    ).first()
    if row is None:
        raise LookupError("No such passage being memorized.")
    return row[0], row[1]
