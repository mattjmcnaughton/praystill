"""Scripture, its shared recordings, and the prayers people pray."""

from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    Computed,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR
from sqlalchemy.orm import Mapped, mapped_column

from praystill.models import Base


class BibleBook(Base):
    """A book of the Berean Standard Bible, such as PSA, "Psalm", "Psalms"."""

    __tablename__ = "bible_book"

    code: Mapped[str] = mapped_column(String(3), primary_key=True)
    name: Mapped[str] = mapped_column(String(64))  # in references: "Psalm 23"
    common_name: Mapped[str] = mapped_column(String(64))  # in lists: "Psalms"
    position: Mapped[int] = mapped_column(Integer, unique=True)
    chapters: Mapped[int] = mapped_column(Integer)


class BibleVerse(Base):
    """One verse. ``lines`` is a list of ``{"text", "indent"}``: a line of poetry
    each, or the whole verse as one line of prose."""

    __tablename__ = "bible_verse"
    __table_args__ = (
        UniqueConstraint("book_code", "chapter", "verse"),
        Index("ix_bible_verse_search", "search", postgresql_using="gin"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    book_code: Mapped[str] = mapped_column(ForeignKey("bible_book.code"))
    chapter: Mapped[int] = mapped_column(Integer)
    verse: Mapped[int] = mapped_column(Integer)
    lines: Mapped[list[dict]] = mapped_column(JSONB)
    # The words of ``lines`` for full-text search, kept by Postgres.
    search: Mapped[str] = mapped_column(
        TSVECTOR,
        Computed("jsonb_to_tsvector('english', lines, '[\"string\"]')", persisted=True),
        deferred=True,
    )


class Passage(Base):
    """Verses someone chose, split into the phrases the screen shows."""

    __tablename__ = "passage"
    __table_args__ = (
        UniqueConstraint("book_code", "chapter", "first_verse", "last_verse"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    book_code: Mapped[str] = mapped_column(ForeignKey("bible_book.code"))
    chapter: Mapped[int] = mapped_column(Integer)
    first_verse: Mapped[int] = mapped_column(Integer)
    last_verse: Mapped[int] = mapped_column(Integer)
    reference: Mapped[str] = mapped_column(String(64))
    # [{"text", "indent"}]; the recording's phrase times follow the same order.
    phrases: Mapped[list[dict]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class Recording(Base):
    """One voice reading one passage, shared by everyone who prays it.

    The unique constraint makes "record everything once" hold: a second request
    for the same passage and voice finds this row instead of paying again. A row
    is ``recording`` while OpenRouter works, then ``ready`` with its file.
    """

    __tablename__ = "recording"
    __table_args__ = (UniqueConstraint("passage_id", "voice"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    passage_id: Mapped[int] = mapped_column(
        ForeignKey("passage.id", ondelete="CASCADE")
    )
    voice: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16), server_default="recording")
    model: Mapped[str] = mapped_column(String(64))
    speaker: Mapped[str] = mapped_column(String(64))
    tempo: Mapped[float] = mapped_column(Float)
    spoken_text: Mapped[str] = mapped_column(Text)
    file_name: Mapped[str | None] = mapped_column(String(64))
    duration: Mapped[float | None] = mapped_column(Float)
    # [{"at", "dur"}] in seconds into the file, one per passage phrase.
    phrase_times: Mapped[list[dict] | None] = mapped_column(JSONB)
    # [[start, end]] per word of spoken_text, after slowing.
    word_times: Mapped[list[list[float]] | None] = mapped_column(JSONB)
    cost_usd: Mapped[Decimal | None] = mapped_column(Numeric(10, 6))
    recorded_by: Mapped[int | None] = mapped_column(
        ForeignKey("app_user.id", ondelete="SET NULL")
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PrayerSession(Base):
    """One prayer someone prayed, finished or ended early."""

    __tablename__ = "prayer_session"
    __table_args__ = (Index("ix_prayer_session_user_ended", "user_id", "ended_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"))
    practice: Mapped[str] = mapped_column(String(16))  # lectio, word or examen
    passage_id: Mapped[int | None] = mapped_column(ForeignKey("passage.id"))
    word: Mapped[str | None] = mapped_column(String(32))
    kept_phrase: Mapped[str | None] = mapped_column(Text)
    minutes: Mapped[int] = mapped_column(Integer)
    bell: Mapped[str] = mapped_column(String(16))
    every: Mapped[int] = mapped_column(Integer)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    completed: Mapped[bool] = mapped_column(Boolean)
    # The client's Idempotency-Key, so a retried save is not a second prayer.
    request_key: Mapped[str | None] = mapped_column(String(64), unique=True)
