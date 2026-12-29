"""Request and reply bodies for scripture, recordings, prayers and settings."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

Voice = Literal["female", "male"]
Practice = Literal["lectio", "word", "examen"]
Bell = Literal["Bowl", "Chapel", "Handbell"]


class Book(BaseModel):
    code: str
    name: str
    common_name: str
    chapters: int


class Verse(BaseModel):
    verse: int
    text: str


class Phrase(BaseModel):
    text: str
    indent: bool


class PhraseTime(BaseModel):
    at: float
    dur: float


class RecordingOut(BaseModel):
    id: int
    voice: str
    status: str  # "recording", then "ready"
    audio_url: str | None
    duration: float | None
    phrase_times: list[PhraseTime] | None


class PassageOut(BaseModel):
    id: int
    reference: str
    phrases: list[Phrase]
    # The recording in the signed-in person's voice, if there is one yet.
    recording: RecordingOut | None


class PassageSummary(BaseModel):
    id: int
    reference: str
    # Already recorded in the signed-in person's voice, so it costs nothing.
    ready: bool


class ChooseVerses(BaseModel):
    book: str = Field(min_length=3, max_length=3)
    chapter: int = Field(ge=1)
    first: int = Field(ge=1)
    last: int = Field(ge=1)


class Kept(BaseModel):
    phrase: str
    reference: str | None
    at: datetime


class Me(BaseModel):
    email: str
    voice: str
    model_key_hint: str | None
    # Whether this server can store keys at all.
    keys_enabled: bool
    kept: Kept | None
    last_passage: PassageSummary | None


class ChooseVoice(BaseModel):
    voice: Voice


class ModelKey(BaseModel):
    key: str = Field(min_length=1, max_length=200)


class PrayerIn(BaseModel):
    practice: Practice
    passage_id: int | None = None
    word: str | None = Field(None, max_length=32)
    kept_phrase: str | None = Field(None, max_length=400)
    minutes: int = Field(ge=1, le=120)
    bell: Bell
    every: int = Field(ge=0, le=60)
    started_at: datetime
    ended_at: datetime
    completed: bool

    @model_validator(mode="after")
    def _fits_practice(self) -> "PrayerIn":
        if self.practice == "lectio" and self.passage_id is None:
            raise ValueError("A lectio needs its passage.")
        if self.practice != "lectio" and (self.passage_id or self.kept_phrase):
            raise ValueError("Only a lectio has a passage or a kept phrase.")
        if self.ended_at < self.started_at:
            raise ValueError("A prayer ends after it starts.")
        return self


class PrayerOut(BaseModel):
    id: int
    practice: str
    reference: str | None
    word: str | None
    kept_phrase: str | None
    minutes: int
    started_at: datetime
    ended_at: datetime
    completed: bool
