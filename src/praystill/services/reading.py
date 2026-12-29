"""Reading the Bible: where someone stopped, and the verses they highlight."""

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.dtos.prayer import ReadingOut
from praystill.dtos.reading import HighlightChange, HighlightOut, Place
from praystill.models import BibleBook, BibleVerse, Highlight, ReadingPlace, User


async def place(session: AsyncSession, user: User) -> ReadingOut | None:
    row = (
        await session.execute(
            select(ReadingPlace, BibleBook.name)
            .join(BibleBook, BibleBook.code == ReadingPlace.book_code)
            .where(ReadingPlace.user_id == user.id)
        )
    ).first()
    if row is None:
        return None
    at, name = row
    return ReadingOut(
        book=at.book_code,
        chapter=at.chapter,
        verse=at.verse,
        reference=f"{name} {at.chapter}:{at.verse}",
    )


async def keep_place(session: AsyncSession, user: User, at: Place) -> ReadingOut:
    """Remember the verse someone read to. Only a verse of the BSB is kept."""
    book = at.book.upper()
    exists = await session.scalar(
        select(BibleVerse.id).where(
            BibleVerse.book_code == book,
            BibleVerse.chapter == at.chapter,
            BibleVerse.verse == at.verse,
        )
    )
    if exists is None:
        raise HTTPException(404, "No such verse in the BSB.")
    values = {"book_code": book, "chapter": at.chapter, "verse": at.verse}
    await session.execute(
        insert(ReadingPlace)
        .values(user_id=user.id, **values)
        .on_conflict_do_update(index_elements=["user_id"], set_=values)
    )
    await session.commit()
    found = await place(session, user)
    assert found is not None
    return found


async def chapter_highlights(
    session: AsyncSession, user: User, book: str, chapter: int
) -> list[int]:
    """The verses highlighted in one chapter, in order."""
    rows = await session.scalars(
        select(Highlight.verse)
        .where(
            Highlight.user_id == user.id,
            Highlight.book_code == book.upper(),
            Highlight.chapter == chapter,
        )
        .order_by(Highlight.verse)
    )
    return list(rows)


async def highlight(
    session: AsyncSession, user: User, book: str, chapter: int, change: HighlightChange
) -> list[int]:
    """Highlight these verses, or take their highlight away. Highlighting a
    verse twice keeps one highlight. Returns the chapter's highlights."""
    book = book.upper()
    real = list(
        await session.scalars(
            select(BibleVerse.verse).where(
                BibleVerse.book_code == book,
                BibleVerse.chapter == chapter,
                BibleVerse.verse.in_(change.verses),
            )
        )
    )
    if len(real) != len(set(change.verses)):
        raise HTTPException(404, "No such verses in the BSB.")
    if change.on:
        await session.execute(
            insert(Highlight)
            .values(
                [
                    {
                        "user_id": user.id,
                        "book_code": book,
                        "chapter": chapter,
                        "verse": v,
                    }
                    for v in real
                ]
            )
            .on_conflict_do_nothing()
        )
    else:
        await session.execute(
            delete(Highlight).where(
                Highlight.user_id == user.id,
                Highlight.book_code == book,
                Highlight.chapter == chapter,
                Highlight.verse.in_(real),
            )
        )
    await session.commit()
    return await chapter_highlights(session, user, book, chapter)


async def highlights(
    session: AsyncSession, user: User, limit: int
) -> list[HighlightOut]:
    """The person's highlighted verses, newest first."""
    rows = await session.execute(
        select(Highlight, BibleBook.name, BibleVerse.lines)
        .join(BibleBook, BibleBook.code == Highlight.book_code)
        .join(
            BibleVerse,
            (BibleVerse.book_code == Highlight.book_code)
            & (BibleVerse.chapter == Highlight.chapter)
            & (BibleVerse.verse == Highlight.verse),
        )
        .where(Highlight.user_id == user.id)
        .order_by(Highlight.created_at.desc(), Highlight.id.desc())
        .limit(limit)
    )
    return [
        HighlightOut(
            reference=f"{name} {h.chapter}:{h.verse}",
            book=h.book_code,
            chapter=h.chapter,
            verse=h.verse,
            text=" ".join(line["text"] for line in lines),
        )
        for h, name, lines in rows.all()
    ]
