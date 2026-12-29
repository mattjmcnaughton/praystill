"""Request and reply bodies for scripture, recordings, prayers and settings."""

import uuid
from datetime import date, datetime, time
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, model_validator

from praystill.dtos.routines import RoutineOut

Voice = Literal["female", "male"]
Practice = Literal["lectio", "word", "examen"]
Bell = Literal["Bowl", "Chapel", "Handbell"]


class Book(BaseModel):
    code: str
    name: str
    common_name: str
    chapters: int


class Phrase(BaseModel):
    text: str
    indent: bool


class Verse(BaseModel):
    verse: int
    text: str
    # A verse of poetry as its lines, so a reader can set them; None for prose.
    lines: list[Phrase] | None = None


class VerseHit(BaseModel):
    reference: str
    book: str
    chapter: int
    verse: int
    text: str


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


class ReadingOut(BaseModel):
    """Where someone stopped reading: "John 15:4"."""

    book: str
    chapter: int
    verse: int
    reference: str


class Me(BaseModel):
    email: str
    voice: str
    model_key_hint: str | None
    # Whether this server can store keys at all.
    keys_enabled: bool
    kept: Kept | None
    last_passage: PassageSummary | None
    # Where the person stopped reading, and how many passages are due today.
    reading: ReadingOut | None = None
    memory_due: int = 0
    # Daily reminder times, and the key a browser subscribes to notifications
    # with; null when this server sends none.
    reminder_times: list[time]
    push_key: str | None
    # Every routine, oldest first; home offers the one for the time of day.
    routines: list[RoutineOut] = []


class ChooseVoice(BaseModel):
    voice: Voice


class ReminderTimes(BaseModel):
    times: list[time] = Field(max_length=3)
    time_zone: str = Field(min_length=1, max_length=64)


class PushKeys(BaseModel):
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=200)


class PushDeviceIn(BaseModel):
    endpoint: str = Field(max_length=2048)
    keys: PushKeys
    time_zone: str | None = Field(None, max_length=64)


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


class PrayerStreak(BaseModel):
    """The days prayed this past week, and the current and longest runs of days."""

    today: date
    days: list[date]  # of the 7 days ending today, those with a prayer
    in_a_row: int
    longest: int


AgentMode = Literal["read_only", "apply_directly"]


class AgentSettings(BaseModel):
    """What agents may do. ``agent_*`` is Praystill's companion; ``external_*``
    is every outside agent, over MCP with an API key or a connection."""

    agent_mode: str
    external_agent_mode: str
    agent_reads_prayers: bool
    external_reads_prayers: bool
    # The companion's model, which receives what it reads.
    model: str


class AgentSettingsIn(BaseModel):
    agent_mode: AgentMode | None = None
    external_agent_mode: AgentMode | None = None
    agent_reads_prayers: bool | None = None
    external_reads_prayers: bool | None = None


class ApiKeyIn(BaseModel):
    name: str = Field(min_length=1, max_length=64)


class ApiKeyOut(BaseModel):
    id: int
    name: str
    hint: str
    # Who published the app, when it connected through OAuth. None for a key.
    client_host: str | None
    created_at: datetime
    last_used_at: datetime | None


class NewApiKey(ApiKeyOut):
    # Shown only in this reply; Praystill keeps only its digest.
    key: str


class OAuthRequestOut(BaseModel):
    """An app asking to connect. Its name and hosts are its own claims, to show
    only as plain text."""

    client_name: str
    client_host: str
    # Where the browser goes once the person answers.
    redirect_host: str
    # The app runs on a computer, where any program could claim its name.
    loopback: bool
    # The account it would reach, and what that account lets outside agents do.
    email: str
    mode: str
    reads_prayers: bool


class OAuthApproveIn(BaseModel):
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)
    ]


class OAuthAnswered(BaseModel):
    redirect_to: str


class ConversationSummary(BaseModel):
    id: uuid.UUID
    title: str
    last_turn_at: datetime


class ChosenPassage(BaseModel):
    id: int
    reference: str


class ToolCallOut(BaseModel):
    tool: str
    status: str
    # The passage it chose or recorded, for the person to pray.
    passage: ChosenPassage | None = None


class TurnOut(BaseModel):
    id: uuid.UUID
    author: str
    text: str
    status: str
    tool_calls: list[ToolCallOut]
    started_at: datetime


class ConversationOut(ConversationSummary):
    turns: list[TurnOut]


class ConversationChange(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=120)
    archived: bool | None = None


class TurnIn(BaseModel):
    # Chosen by the app, so a resend after a dropped connection is not a second
    # message.
    id: uuid.UUID
    text: str = Field(min_length=1, max_length=4000)
