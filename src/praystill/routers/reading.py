"""Reading the Bible and memorizing passages: the person's own place,
highlights and reviews, which only they make in the app."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.db import get_session
from praystill.dtos.prayer import ReadingOut
from praystill.dtos.reading import (
    HighlightChange,
    HighlightOut,
    MemorizeIn,
    MemoryItemOut,
    MemoryOut,
    Place,
    Queued,
    ReviewIn,
)
from praystill.routers.auth import CurrentUser
from praystill.services import memory, reading

router = APIRouter(prefix="/api", tags=["reading"])

Session = Annotated[AsyncSession, Depends(get_session)]


@router.put("/reading")
async def keep_place(body: Place, session: Session, user: CurrentUser) -> ReadingOut:
    """Remember the verse the person read to."""
    return await reading.keep_place(session, user, body)


@router.get("/books/{code}/chapters/{chapter}/highlights")
async def chapter_highlights(
    code: str, chapter: int, session: Session, user: CurrentUser
) -> list[int]:
    return await reading.chapter_highlights(session, user, code, chapter)


@router.put("/books/{code}/chapters/{chapter}/highlights")
async def highlight(
    code: str,
    chapter: int,
    body: HighlightChange,
    session: Session,
    user: CurrentUser,
) -> list[int]:
    """Highlight verses, or take their highlight away; the chapter's highlights."""
    return await reading.highlight(session, user, code, chapter, body)


@router.get("/highlights")
async def highlights(
    session: Session, user: CurrentUser, limit: Annotated[int, Query(le=200)] = 50
) -> list[HighlightOut]:
    """The person's highlighted verses, newest first."""
    return await reading.highlights(session, user, limit)


@router.get("/memory")
async def memorizing(
    session: Session, user: CurrentUser, today: Annotated[date, Query()]
) -> MemoryOut:
    """Today's review, and every passage the person is memorizing."""
    return await memory.memory(session, user, today)


@router.post("/memory")
async def memorize(body: MemorizeIn, session: Session, user: CurrentUser) -> Queued:
    """Start memorizing verses, split into parts of two or three."""
    return await memory.queue(session, user, body)


@router.post("/memory/{item_id}/reviews")
async def review(
    item_id: int,
    body: ReviewIn,
    session: Session,
    user: CurrentUser,
    idempotency_key: Annotated[str | None, Header(max_length=64)] = None,
) -> MemoryItemOut:
    """Record how a review went; the reply has the next review's day."""
    try:
        return await memory.review(session, user, item_id, body, idempotency_key)
    except LookupError:
        raise HTTPException(404, "No such passage being memorized.") from None


@router.delete("/memory/{item_id}")
async def forget(item_id: int, session: Session, user: CurrentUser) -> dict:
    try:
        await memory.forget(session, user, item_id)
    except LookupError:
        raise HTTPException(404, "No such passage being memorized.") from None
    return {"forgotten": item_id}
