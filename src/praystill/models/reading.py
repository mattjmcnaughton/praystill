"""Reading the Bible: where each person stopped, their highlights, and the
passages they are memorizing with every review of them."""

from datetime import date, datetime

from sqlalchemy import (
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from praystill.models import Base


class ReadingPlace(Base):
    """The verse someone last read to, kept without their asking."""

    __tablename__ = "reading_place"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("app_user.id", ondelete="CASCADE"), primary_key=True
    )
    book_code: Mapped[str] = mapped_column(ForeignKey("bible_book.code"))
    chapter: Mapped[int] = mapped_column(Integer)
    verse: Mapped[int] = mapped_column(Integer)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class Highlight(Base):
    """One highlighted verse. There is one kind of highlight, so a row is all."""

    __tablename__ = "highlight"
    __table_args__ = (UniqueConstraint("user_id", "book_code", "chapter", "verse"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"))
    book_code: Mapped[str] = mapped_column(ForeignKey("bible_book.code"))
    chapter: Mapped[int] = mapped_column(Integer)
    verse: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class MemoryItem(Base):
    """A passage someone is memorizing: two or three verses at most.

    ``step`` is how many of the window's six panes are lit. ``due_on`` is the
    day of the next review, or None while it waits for the part before it
    (``follows_id``) to be learned.
    """

    __tablename__ = "memory_item"
    __table_args__ = (
        UniqueConstraint("user_id", "passage_id"),
        Index("ix_memory_item_user_due", "user_id", "due_on"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"))
    passage_id: Mapped[int] = mapped_column(ForeignKey("passage.id"))
    follows_id: Mapped[int | None] = mapped_column(
        ForeignKey("memory_item.id", ondelete="SET NULL")
    )
    step: Mapped[int] = mapped_column(Integer, server_default="0")
    reviews: Mapped[int] = mapped_column(Integer, server_default="0")
    due_on: Mapped[date | None] = mapped_column(Date)
    # The day of its first review, so only one new passage starts each day.
    started_on: Mapped[date | None] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class MemoryReview(Base):
    """One review of a memorized passage, kept so the schedule can later be
    fitted to how each person remembers (FSRS)."""

    __tablename__ = "memory_review"

    id: Mapped[int] = mapped_column(primary_key=True)
    item_id: Mapped[int] = mapped_column(
        ForeignKey("memory_item.id", ondelete="CASCADE"), index=True
    )
    result: Mapped[str] = mapped_column(String(8))  # good, nearly or again
    step_before: Mapped[int] = mapped_column(Integer)
    step_after: Mapped[int] = mapped_column(Integer)
    reviewed_on: Mapped[date] = mapped_column(Date)
    reviewed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # The client's Idempotency-Key, so a retried review is not a second one.
    request_key: Mapped[str | None] = mapped_column(String(64), unique=True)
