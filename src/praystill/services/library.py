"""The operations behind the prayer API, shared by its routes and the agent tools.

Each function is one API operation: the route parses the request and calls it,
and so does the tool for that operation (`services/tools`), so a person in the
app and an agent always go through the same rules.
"""

import json
from datetime import UTC, date, datetime, timedelta
from functools import cache
from pathlib import Path
from zoneinfo import ZoneInfo

from sqlalchemy import func, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.config import Settings
from praystill.dtos.prayer import (
    Book,
    ChooseVerses,
    Kept,
    Me,
    PassageOut,
    PassageSummary,
    PrayerIn,
    PrayerOut,
    PrayerStreak,
    Verse,
    VerseHit,
)
from praystill.models import (
    BibleBook,
    BibleVerse,
    Passage,
    PrayerSession,
    Recording,
    User,
)
from praystill.services import (
    memory,
    prayers,
    reading,
    recording,
    reminders,
    routines,
    scripture,
)
from praystill.services.openrouter import OpenRouter


async def _passage_out(
    session: AsyncSession, passage: Passage, voice: str
) -> PassageOut:
    return PassageOut(
        id=passage.id,
        reference=passage.reference,
        phrases=passage.phrases,
        recording=recording.as_out(await recording.find(session, passage.id, voice)),
    )


def _prayer_out(prayer: PrayerSession, reference: str | None) -> PrayerOut:
    return PrayerOut(
        id=prayer.id,
        practice=prayer.practice,
        reference=reference,
        word=prayer.word,
        kept_phrase=prayer.kept_phrase,
        minutes=prayer.minutes,
        started_at=prayer.started_at,
        ended_at=prayer.ended_at,
        completed=prayer.completed,
    )


def _verse_text(verse: BibleVerse) -> str:
    return " ".join(line["text"] for line in verse.lines)


async def me(
    session: AsyncSession, user: User, config: Settings, today: date | None = None
) -> Me:
    """Everything the opening screen shows, in one read. ``today`` is the
    person's own date, which decides how many passages are due to review."""
    kept_row = (
        await session.execute(
            select(PrayerSession, Passage.reference)
            .outerjoin(Passage, Passage.id == PrayerSession.passage_id)
            .where(
                PrayerSession.user_id == user.id,
                PrayerSession.kept_phrase.is_not(None),
            )
            .order_by(PrayerSession.ended_at.desc())
            .limit(1)
        )
    ).first()
    last = (
        await session.execute(
            select(Passage, Recording.status)
            .join(PrayerSession, PrayerSession.passage_id == Passage.id)
            .outerjoin(
                Recording,
                (Recording.passage_id == Passage.id) & (Recording.voice == user.voice),
            )
            .where(PrayerSession.user_id == user.id)
            .order_by(PrayerSession.ended_at.desc())
            .limit(1)
        )
    ).first()
    return Me(
        email=user.email,
        voice=user.voice,
        model_key_hint=user.model_key_hint,
        keys_enabled=bool(config.model_key_encryption_key.get_secret_value()),
        reminder_times=user.reminder_times,
        push_key=reminders.sender(config).public_key,
        kept=Kept(
            phrase=kept_row[0].kept_phrase or "",
            reference=kept_row[1],
            at=kept_row[0].ended_at,
        )
        if kept_row
        else None,
        last_passage=PassageSummary(
            id=last[0].id, reference=last[0].reference, ready=last[1] == "ready"
        )
        if last
        else None,
        reading=await reading.place(session, user),
        routines=await routines.routines(session, user),
        memory_due=await memory.due_count(
            session, user, memory.checked(today) if today else datetime.now(UTC).date()
        ),
    )


async def set_voice(session: AsyncSession, user: User, voice: str) -> dict:
    user.voice = voice
    await session.commit()
    return {"voice": user.voice}


async def books(session: AsyncSession) -> list[Book]:
    rows = await session.scalars(select(BibleBook).order_by(BibleBook.position))
    return [
        Book(code=b.code, name=b.name, common_name=b.common_name, chapters=b.chapters)
        for b in rows
    ]


async def chapter(session: AsyncSession, code: str, number: int) -> list[Verse]:
    """A chapter's verses as text. Empty when there is no such chapter."""
    rows = await session.scalars(
        select(BibleVerse)
        .where(BibleVerse.book_code == code.upper(), BibleVerse.chapter == number)
        .order_by(BibleVerse.verse)
    )
    return [
        Verse(
            verse=v.verse,
            text=_verse_text(v),
            lines=v.lines if any(line["indent"] for line in v.lines) else None,
        )
        for v in rows
    ]


async def search(session: AsyncSession, query: str, limit: int) -> list[VerseHit]:
    """Verses that contain the query's words, best match first.

    Words are matched by their stems ("rest" finds "resting"), and a phrase in
    quotes must appear as written. It finds words, not ideas: search for
    "worry" and "anxious" separately to find both.
    """
    ts_query = func.websearch_to_tsquery("english", query)
    # Divided by length, so a short verse about the words beats a long one that
    # repeats them in passing.
    rank = func.ts_rank(BibleVerse.search, ts_query, 2)
    rows = await session.execute(
        select(BibleVerse, BibleBook.name)
        .join(BibleBook, BibleBook.code == BibleVerse.book_code)
        .where(BibleVerse.search.op("@@")(ts_query))
        .order_by(rank.desc(), BibleBook.position, BibleVerse.chapter, BibleVerse.verse)
        .limit(limit)
    )
    return [
        VerseHit(
            reference=f"{name} {v.chapter}:{v.verse}",
            book=v.book_code,
            chapter=v.chapter,
            verse=v.verse,
            text=_verse_text(v),
        )
        for v, name in rows.all()
    ]


async def recorded_passages(
    session: AsyncSession, user: User, limit: int
) -> list[PassageSummary]:
    """Passages anyone has recorded, newest first. Those in the person's own
    voice are ``ready``; the rest cost a recording in their voice."""
    newest = func.max(Recording.finished_at)
    mine = func.bool_or(Recording.voice == user.voice)
    rows = await session.execute(
        select(Passage.id, Passage.reference, mine)
        .join(Recording, Recording.passage_id == Passage.id)
        .where(Recording.status == "ready")
        .group_by(Passage.id)
        .order_by(newest.desc())
        .limit(limit)
    )
    return [
        PassageSummary(id=pid, reference=ref, ready=bool(ready))
        for pid, ref, ready in rows.all()
    ]


async def passage(session: AsyncSession, user: User, passage_id: int) -> PassageOut:
    found = await session.get(Passage, passage_id)
    if found is None:
        raise LookupError("No such passage.")
    return await _passage_out(session, found, user.voice)


# Who reads to people who are not signed in: the voice every starter is recorded in.
GUEST_VOICE = "female"
STARTERS = (
    Path(__file__).parents[1] / "web" / "frontend" / "src" / "assets" / "starters.json"
)


@cache
def _starters() -> tuple[tuple[str, int, int, int], ...]:
    """The verses of the starter passages the app offers everyone."""
    return tuple(
        (p["book"], p["chapter"], p["first"], p["last"])
        for group in json.loads(STARTERS.read_text())
        for p in group["passages"]
    )


def _for_guests():
    """Starter passages already recorded. Any other passage is one a person
    chose to pray, so it is never shown to someone who is not signed in."""
    return (
        select(Passage, Recording)
        .join(Recording, Recording.passage_id == Passage.id)
        .where(
            Recording.status == "ready",
            Recording.voice == GUEST_VOICE,
            tuple_(
                Passage.book_code,
                Passage.chapter,
                Passage.first_verse,
                Passage.last_verse,
            ).in_(_starters()),
        )
    )


async def guest_passages(session: AsyncSession) -> list[PassageOut]:
    """What someone who is not signed in may pray with."""
    rows = await session.execute(_for_guests().order_by(Passage.id))
    out = []
    for passage, row in rows.all():
        recorded = recording.as_out(row)
        assert recorded is not None
        recorded.audio_url = f"/api/guest/recordings/{row.id}.mp3"
        out.append(
            PassageOut(
                id=passage.id,
                reference=passage.reference,
                phrases=passage.phrases,
                recording=recorded,
            )
        )
    return out


async def guest_recording(session: AsyncSession, recording_id: int) -> Recording | None:
    found = (
        await session.execute(_for_guests().where(Recording.id == recording_id))
    ).first()
    return found[1] if found else None


async def choose_passage(
    session: AsyncSession, user: User, verses: ChooseVerses
) -> PassageOut:
    """The passage for these verses. Choosing costs nothing; recording does."""
    found = await scripture.find_or_make_passage(
        session, verses.book.upper(), verses.chapter, verses.first, verses.last
    )
    return await _passage_out(session, found, user.voice)


async def record_passage(
    session: AsyncSession,
    user: User,
    passage_id: int,
    config: Settings,
    openrouter: OpenRouter,
) -> PassageOut:
    """Record the passage in the person's voice, paid with their key, unless it
    is already recorded. While someone else records it, ``recording.status``
    is ``recording``."""
    found = await session.get(Passage, passage_id)
    if found is None:
        raise LookupError("No such passage.")
    row = await recording.ensure(session, user, found, config, openrouter)
    return PassageOut(
        id=found.id,
        reference=found.reference,
        phrases=found.phrases,
        recording=recording.as_out(row),
    )


async def save_prayer(
    session: AsyncSession, user: User, prayer: PrayerIn, request_key: str | None
) -> PrayerOut:
    row, found = await prayers.save(session, user, prayer, request_key)
    return _prayer_out(row, found.reference if found else None)


async def recent_prayers(
    session: AsyncSession, user: User, limit: int
) -> list[PrayerOut]:
    return [
        _prayer_out(p, ref) for p, ref in await prayers.recent(session, user, limit)
    ]


async def prayer_streak(
    session: AsyncSession, user: User, zone: ZoneInfo
) -> PrayerStreak:
    prayed = await prayers.days(session, user, zone)
    today = prayers.today(zone)
    week = [today - timedelta(i) for i in range(6, -1, -1)]
    in_a_row, longest = prayers.days_in_a_row(prayed, today)
    return PrayerStreak(
        today=today,
        days=[day for day in week if day in prayed],
        in_a_row=in_a_row,
        longest=longest,
    )
