"""Scripture, shared recordings, saved prayers and each person's settings."""

from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.db import get_session
from praystill.dtos.prayer import (
    Book,
    ChooseVerses,
    ChooseVoice,
    Kept,
    Me,
    ModelKey,
    PassageOut,
    PassageSummary,
    PrayerIn,
    PrayerOut,
    RecordingOut,
    Verse,
)
from praystill.models import (
    BibleBook,
    BibleVerse,
    Passage,
    PrayerSession,
    Recording,
)
from praystill.routers.auth import CurrentUser
from praystill.services import model_keys, prayers, recording, scripture

router = APIRouter(prefix="/api", tags=["prayer"])

Session = Annotated[AsyncSession, Depends(get_session)]


def _recording_out(row: Recording | None) -> RecordingOut | None:
    if row is None:
        return None
    ready = row.status == "ready"
    return RecordingOut(
        id=row.id,
        voice=row.voice,
        status=row.status,
        audio_url=f"/api/recordings/{row.id}.mp3" if ready else None,
        duration=row.duration,
        phrase_times=row.phrase_times if ready else None,
    )


async def _passage_out(
    session: AsyncSession, passage: Passage, voice: str
) -> PassageOut:
    return PassageOut(
        id=passage.id,
        reference=passage.reference,
        phrases=passage.phrases,
        recording=_recording_out(await recording.find(session, passage.id, voice)),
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


@router.get("/me")
async def me(request: Request, session: Session, user: CurrentUser) -> Me:
    """Everything the opening screen shows, in one read."""
    config = request.app.state.settings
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
    )


@router.put("/me/voice")
async def choose_voice(body: ChooseVoice, session: Session, user: CurrentUser) -> dict:
    user.voice = body.voice
    await session.commit()
    return {"voice": user.voice}


@router.put("/me/model-key")
async def save_model_key(
    body: ModelKey, request: Request, session: Session, user: CurrentUser
) -> dict:
    await model_keys.save(
        session,
        user,
        body.key,
        request.app.state.settings,
        request.app.state.openrouter,
    )
    return {"model_key_hint": user.model_key_hint}


@router.delete("/me/model-key")
async def remove_model_key(session: Session, user: CurrentUser) -> dict:
    await model_keys.remove(session, user)
    return {"model_key_hint": None}


@router.get("/books")
async def books(session: Session, user: CurrentUser) -> list[Book]:
    rows = await session.scalars(select(BibleBook).order_by(BibleBook.position))
    return [
        Book(code=b.code, name=b.name, common_name=b.common_name, chapters=b.chapters)
        for b in rows
    ]


@router.get("/books/{code}/chapters/{chapter}")
async def chapter_verses(
    code: str, chapter: int, session: Session, user: CurrentUser
) -> list[Verse]:
    rows = await session.scalars(
        select(BibleVerse)
        .where(BibleVerse.book_code == code, BibleVerse.chapter == chapter)
        .order_by(BibleVerse.verse)
    )
    verses = [
        Verse(verse=v.verse, text=" ".join(line["text"] for line in v.lines))
        for v in rows
    ]
    if not verses:
        raise HTTPException(404, "No such chapter in the BSB.")
    return verses


@router.get("/passages")
async def recorded_passages(
    session: Session, user: CurrentUser, limit: Annotated[int, Query(le=50)] = 30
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


@router.post("/passages")
async def choose_passage(
    body: ChooseVerses, session: Session, user: CurrentUser
) -> PassageOut:
    """The passage for these verses. Choosing costs nothing; recording does."""
    passage = await scripture.find_or_make_passage(
        session, body.book.upper(), body.chapter, body.first, body.last
    )
    return await _passage_out(session, passage, user.voice)


@router.get("/passages/{passage_id}")
async def get_passage(
    passage_id: int, session: Session, user: CurrentUser
) -> PassageOut:
    passage = await session.get(Passage, passage_id)
    if passage is None:
        raise HTTPException(404, "No such passage.")
    return await _passage_out(session, passage, user.voice)


@router.post("/passages/{passage_id}/recording")
async def record_passage(
    passage_id: int, request: Request, session: Session, user: CurrentUser
) -> PassageOut:
    """Record the passage in the person's voice, paid with their key, unless it
    is already recorded. While someone else records it, the reply says
    ``recording``; read the passage again shortly."""
    passage = await session.get(Passage, passage_id)
    if passage is None:
        raise HTTPException(404, "No such passage.")
    row = await recording.ensure(
        session,
        user,
        passage,
        request.app.state.settings,
        request.app.state.openrouter,
    )
    return PassageOut(
        id=passage.id,
        reference=passage.reference,
        phrases=passage.phrases,
        recording=_recording_out(row),
    )


@router.get("/recordings/{recording_id}.mp3")
async def recording_audio(
    recording_id: int, request: Request, session: Session, user: CurrentUser
) -> FileResponse:
    row = await session.get(Recording, recording_id)
    if row is None or row.status != "ready" or not row.file_name:
        raise HTTPException(404, "No such recording.")
    path = Path(recording.recordings_dir(request.app.state.settings), row.file_name)
    if not path.is_file():
        raise HTTPException(404, "No such recording.")
    # A recording never changes once it is made.
    return FileResponse(
        path,
        media_type="audio/mpeg",
        headers={"Cache-Control": "private, max-age=31536000, immutable"},
    )


@router.post("/prayers")
async def save_prayer(
    body: PrayerIn,
    session: Session,
    user: CurrentUser,
    idempotency_key: Annotated[str | None, Header(max_length=64)] = None,
) -> PrayerOut:
    prayer, passage = await prayers.save(session, user, body, idempotency_key)
    return _prayer_out(prayer, passage.reference if passage else None)


@router.get("/prayers")
async def recent_prayers(
    session: Session, user: CurrentUser, limit: Annotated[int, Query(le=50)] = 20
) -> list[PrayerOut]:
    return [
        _prayer_out(p, ref) for p, ref in await prayers.recent(session, user, limit)
    ]
