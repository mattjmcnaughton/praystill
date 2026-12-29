"""Request and reply bodies for reading the Bible and memorizing passages."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

from praystill.dtos.prayer import Phrase, RecordingOut

# How a review went: no help needed, a slip or a word shown, or the text needed.
Result = Literal["good", "nearly", "again"]


class Place(BaseModel):
    book: str = Field(min_length=3, max_length=3)
    chapter: int = Field(ge=1)
    verse: int = Field(ge=1)


class HighlightChange(BaseModel):
    verses: list[int] = Field(min_length=1, max_length=200)
    on: bool


class HighlightOut(BaseModel):
    reference: str
    book: str
    chapter: int
    verse: int
    text: str


class MemorizeIn(BaseModel):
    book: str = Field(min_length=3, max_length=3)
    chapter: int = Field(ge=1)
    first: int = Field(ge=1)
    last: int = Field(ge=1)
    # The person's own date, which decides what is due.
    today: date


class ReviewIn(BaseModel):
    result: Result
    today: date


class MemoryItemOut(BaseModel):
    id: int
    reference: str
    book: str
    chapter: int
    first: int
    last: int
    # Panes lit, 0 to 6. Six is known.
    step: int
    reviews: int
    # None while it waits for the part before it to be learned.
    due_on: date | None


class MemoryCard(MemoryItemOut):
    """A passage in today's review, with what the exercises need."""

    phrases: list[Phrase]
    # The passage in the person's voice, when it is already recorded.
    recording: RecordingOut | None


class MemoryOut(BaseModel):
    # Today's review: new passages first, then the most overdue.
    due: list[MemoryCard]
    # Every passage the person is memorizing, soonest first.
    items: list[MemoryItemOut]


class Queued(BaseModel):
    # The parts the selection became, in the order they are learned.
    cards: list[MemoryCard]
