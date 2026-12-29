"""Scripture, shared recordings, saved prayers and each person's settings.

Each route parses its request and calls one operation in `services/library`,
the same one the agent tool for that route calls.
"""

from datetime import date
from pathlib import Path
from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.db import get_session
from praystill.dtos.prayer import (
    Book,
    ChooseVerses,
    ChooseVoice,
    Me,
    ModelKey,
    PassageOut,
    PassageSummary,
    PrayerIn,
    PrayerOut,
    PrayerStreak,
    Verse,
    VerseHit,
)
from praystill.models import Recording
from praystill.routers.auth import CurrentUser
from praystill.services import library, model_keys, recording

router = APIRouter(prefix="/api", tags=["prayer"])

Session = Annotated[AsyncSession, Depends(get_session)]


@router.get("/me")
async def me(
    request: Request,
    session: Session,
    user: CurrentUser,
    today: Annotated[date | None, Query()] = None,
) -> Me:
    """Everything the opening screen shows, in one read. ``today`` is the
    person's own date, for how many passages are due to review."""
    return await library.me(session, user, request.app.state.settings, today)


@router.put("/me/voice")
async def choose_voice(body: ChooseVoice, session: Session, user: CurrentUser) -> dict:
    return await library.set_voice(session, user, body.voice)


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
    return await library.books(session)


@router.get("/books/{code}/chapters/{chapter}")
async def chapter_verses(
    code: str, chapter: int, session: Session, user: CurrentUser
) -> list[Verse]:
    verses = await library.chapter(session, code, chapter)
    if not verses:
        raise HTTPException(404, "No such chapter in the BSB.")
    return verses


@router.get("/scripture/search")
async def search_scripture(
    session: Session,
    user: CurrentUser,
    q: Annotated[str, Query(min_length=2, max_length=200)],
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> list[VerseHit]:
    """Verses containing these words, best match first."""
    return await library.search(session, q, limit)


@router.get("/passages")
async def recorded_passages(
    session: Session, user: CurrentUser, limit: Annotated[int, Query(le=50)] = 30
) -> list[PassageSummary]:
    """Passages anyone has recorded, newest first. Those in the person's own
    voice are ``ready``; the rest cost a recording in their voice."""
    return await library.recorded_passages(session, user, limit)


@router.post("/passages")
async def choose_passage(
    body: ChooseVerses, session: Session, user: CurrentUser
) -> PassageOut:
    """The passage for these verses. Choosing costs nothing; recording does."""
    return await library.choose_passage(session, user, body)


@router.get("/passages/{passage_id}")
async def get_passage(
    passage_id: int, session: Session, user: CurrentUser
) -> PassageOut:
    try:
        return await library.passage(session, user, passage_id)
    except LookupError:
        raise HTTPException(404, "No such passage.") from None


@router.post("/passages/{passage_id}/recording")
async def record_passage(
    passage_id: int, request: Request, session: Session, user: CurrentUser
) -> PassageOut:
    """Record the passage in the person's voice, paid with their key, unless it
    is already recorded. While someone else records it, the reply says
    ``recording``; read the passage again shortly."""
    try:
        return await library.record_passage(
            session,
            user,
            passage_id,
            request.app.state.settings,
            request.app.state.openrouter,
        )
    except LookupError:
        raise HTTPException(404, "No such passage.") from None


@router.get("/recordings/{recording_id}.mp3")
async def recording_audio(
    recording_id: int, request: Request, session: Session, user: CurrentUser
) -> FileResponse:
    return _audio(await session.get(Recording, recording_id), request, "private")


def _audio(row: Recording | None, request: Request, shared: str) -> FileResponse:
    if row is None or row.status != "ready" or not row.file_name:
        raise HTTPException(404, "No such recording.")
    path = Path(recording.recordings_dir(request.app.state.settings), row.file_name)
    if not path.is_file():
        raise HTTPException(404, "No such recording.")
    # A recording never changes once it is made.
    return FileResponse(
        path,
        media_type="audio/mpeg",
        headers={"Cache-Control": f"{shared}, max-age=31536000, immutable"},
    )


@router.get("/guest/passages")
async def guest_passages(session: Session, response: Response) -> list[PassageOut]:
    """The starter passages, for anyone: no sign-in, and nothing is saved."""
    response.headers["Cache-Control"] = "public, max-age=300"
    return await library.guest_passages(session)


@router.get("/guest/recordings/{recording_id}.mp3")
async def guest_recording(
    recording_id: int, request: Request, session: Session
) -> FileResponse:
    row = await library.guest_recording(session, recording_id)
    return _audio(row, request, "public")


@router.post("/prayers")
async def save_prayer(
    body: PrayerIn,
    session: Session,
    user: CurrentUser,
    idempotency_key: Annotated[str | None, Header(max_length=64)] = None,
) -> PrayerOut:
    return await library.save_prayer(session, user, body, idempotency_key)


@router.get("/prayers")
async def recent_prayers(
    session: Session, user: CurrentUser, limit: Annotated[int, Query(le=50)] = 20
) -> list[PrayerOut]:
    return await library.recent_prayers(session, user, limit)


@router.get("/prayers/streak")
async def prayer_streak(
    session: Session,
    user: CurrentUser,
    tz: Annotated[str, Query(max_length=64, description="IANA time zone")],
) -> PrayerStreak:
    """The days you prayed this past week and your days in a row, in your time zone."""
    try:
        zone = ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(422, "Unknown time zone.") from None
    return await library.prayer_streak(session, user, zone)
