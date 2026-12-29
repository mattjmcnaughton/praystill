"""The tool catalog: every tool an agent may call, for the built-in agent and MCP.

As in Koach (ADRs 0003 and 0008), one catalog serves both, so they cannot
drift. Each tool names the API operation it stands for and calls the same
operation in `services/library` that the route calls. Every API operation has
a tool or a reason on `PERSON_ONLY`; `tests/unit/test_tool_catalog.py` checks
that against the app's OpenAPI document.

`call_tool` applies the person's choices before a tool runs:
- **Mode.** In Read only every write is refused. In Apply directly, the
  default, a write runs as if the person made it in the app. The built-in agent
  and outside agents each have their own mode.
- **Prayers stay private** until the person lets agents read them, again
  separately for the built-in agent and outside agents. A private tool is then
  refused, and `read_profile` leaves out the kept phrase and the last passage
  prayed. What an agent reads goes to its model provider, so this is the
  person's choice to make, in the app.
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Annotated, Any, Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from praystill import db
from praystill.config import Settings
from praystill.dtos.prayer import Bell, ChooseVerses, Practice, PrayerIn, Voice
from praystill.models import User
from praystill.services import library
from praystill.services.openrouter import OpenRouter

Audience = Literal["agent", "external"]

# API operations no agent may call, and why: they need the person in the app.
PERSON_ONLY = {
    "GET /api/auth/login": "sign-in",
    "GET /api/auth/callback": "sign-in",
    "GET /api/auth/session": "sign-in",
    "POST /api/auth/logout": "sign-in",
    "PUT /api/me/model-key": "the person's OpenRouter key",
    "DELETE /api/me/model-key": "the person's OpenRouter key",
    "PUT /api/me/reminders": "when the person is reminded to pray",
    "POST /api/push-devices": "the phones that receive reminders",
    "DELETE /api/push-devices/{device_id}": "the phones that receive reminders",
    "POST /api/routines": "the person's routines",
    "PUT /api/routines/{routine_id}": "the person's routines",
    "DELETE /api/routines/{routine_id}": "the person's routines",
    "GET /api/agent-settings": "what agents may do",
    "PUT /api/agent-settings": "what agents may do",
    "GET /api/api-keys": "API keys",
    "POST /api/api-keys": "API keys",
    "DELETE /api/api-keys/{key_id}": "API keys",
    "GET /api/oauth/requests/{request_id}": "connecting an app",
    "POST /api/oauth/requests/{request_id}/approve": "connecting an app",
    "POST /api/oauth/requests/{request_id}/deny": "connecting an app",
    "GET /api/conversations": "the conversation itself",
    "GET /api/conversations/{conversation_id}": "the conversation itself",
    "PATCH /api/conversations/{conversation_id}": "the conversation itself",
    "POST /api/conversations/{conversation_id}/turns": "the conversation itself",
    "GET /api/recordings/{recording_id}.mp3": "audio the app plays",
    "GET /api/guest/passages": "for people who are not signed in",
    "GET /api/guest/recordings/{recording_id}.mp3": "audio the app plays",
    "GET /api/prayers/streak": "a quiet count on the person's own screen",
    "PUT /api/reading": "the person's own reading and memorizing",
    "GET /api/books/{code}/chapters/{chapter}/highlights": (
        "the person's own reading and memorizing"
    ),
    "PUT /api/books/{code}/chapters/{chapter}/highlights": (
        "the person's own reading and memorizing"
    ),
    "GET /api/highlights": "the person's own reading and memorizing",
    "GET /api/memory": "the person's own reading and memorizing",
    "POST /api/memory": "the person's own reading and memorizing",
    "POST /api/memory/{item_id}/reviews": "the person's own reading and memorizing",
    "DELETE /api/memory/{item_id}": "the person's own reading and memorizing",
}

MODE_NAMES = {"read_only": "Read only", "apply_directly": "Apply directly"}


class ToolRefusedError(Exception):
    """A tool did not run, with a code and a message safe to show any agent."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code, self.message = code, message

    def reply(self) -> dict[str, str]:
        return {"error": self.code, "message": self.message}


@dataclass(frozen=True)
class ToolContext:
    user_id: int
    audience: Audience
    config: Settings
    openrouter: OpenRouter


class ToolInput(BaseModel):
    model_config = ConfigDict(extra="forbid")


Run = Callable[[AsyncSession, User, ToolContext, Any], Awaitable[Any]]


@dataclass(frozen=True)
class CatalogTool:
    name: str
    description: str
    operation: str  # "METHOD /path" in the app's OpenAPI document
    input: type[BaseModel]
    run: Run
    writes: bool = False
    # Reads the person's prayers, which stay private until they say otherwise.
    private: bool = False


def mode_of(user: User, audience: Audience) -> str:
    return user.agent_mode if audience == "agent" else user.external_agent_mode


def reads_prayers(user: User, audience: Audience) -> bool:
    return (
        user.agent_reads_prayers if audience == "agent" else user.external_reads_prayers
    )


def _where(audience: Audience) -> str:
    return "Praystill's companion" if audience == "agent" else "Outside agents"


# Inputs ------------------------------------------------------------------


class NoInput(ToolInput):
    pass


class VoiceIn(ToolInput):
    voice: Voice = Field(description="female or male: who reads to the person")


class ChapterIn(ToolInput):
    book: str = Field(
        min_length=3, max_length=3, description="A book code from list_books, as PSA"
    )
    chapter: int = Field(ge=1)


class SearchIn(ToolInput):
    q: str = Field(
        min_length=2,
        max_length=200,
        description=(
            'Words to find, matched by their stems; put a phrase in "quotes". It '
            "finds words, not ideas: search worry and anxious separately."
        ),
    )
    limit: int = Field(20, ge=1, le=50)


class LimitIn(ToolInput):
    limit: int = Field(20, ge=1, le=50)


class PassageIdIn(ToolInput):
    passage_id: int


class ChooseIn(ChooseVerses):
    model_config = ConfigDict(extra="forbid")


class PrayerToolIn(ToolInput):
    practice: Practice
    passage_id: int | None = None
    word: Annotated[str | None, Field(max_length=32)] = None
    kept_phrase: Annotated[str | None, Field(max_length=400)] = None
    minutes: int = Field(ge=1, le=120)
    bell: Bell = "Bowl"
    every: int = Field(0, ge=0, le=60)
    started_at: str = Field(description="ISO 8601 with a time zone")
    ended_at: str = Field(description="ISO 8601 with a time zone")
    completed: bool = True
    request_key: str | None = Field(
        None,
        max_length=36,
        description="A UUID you choose; send the same one to retry, never twice.",
    )


# Runs --------------------------------------------------------------------


async def _read_profile(session, user, ctx, data) -> dict:
    me = await library.me(session, user, ctx.config)
    private = reads_prayers(user, ctx.audience)
    return {
        "voice": me.voice,
        "has_openrouter_key": me.model_key_hint is not None,
        "your_mode": MODE_NAMES[mode_of(user, ctx.audience)],
        "you_may_read_prayers": private,
        "kept": me.kept.model_dump(mode="json") if private and me.kept else None,
        "last_passage": me.last_passage.model_dump(mode="json")
        if private and me.last_passage
        else None,
    }


async def _set_voice(session, user, ctx, data: VoiceIn):
    return await library.set_voice(session, user, data.voice)


async def _list_books(session, user, ctx, data):
    return await library.books(session)


async def _read_chapter(session, user, ctx, data: ChapterIn):
    verses = await library.chapter(session, data.book, data.chapter)
    if not verses:
        raise LookupError("No such chapter in the BSB.")
    return verses


async def _search(session, user, ctx, data: SearchIn):
    return await library.search(session, data.q, data.limit)


async def _list_passages(session, user, ctx, data: LimitIn):
    return await library.recorded_passages(session, user, data.limit)


async def _read_passage(session, user, ctx, data: PassageIdIn):
    return await library.passage(session, user, data.passage_id)


async def _choose_passage(session, user, ctx, data: ChooseIn):
    return await library.choose_passage(session, user, data)


async def _record_passage(session, user, ctx, data: PassageIdIn):
    return await library.record_passage(
        session, user, data.passage_id, ctx.config, ctx.openrouter
    )


async def _list_prayers(session, user, ctx, data: LimitIn):
    return await library.recent_prayers(session, user, data.limit)


async def _save_prayer(session, user, ctx, data: PrayerToolIn):
    fields = data.model_dump(exclude={"request_key"})
    try:
        prayer = PrayerIn.model_validate(fields)
    except ValidationError:
        raise ToolRefusedError(
            "validation_failed",
            "That prayer does not fit its practice: a lectio needs its passage, "
            "and it ends after it starts.",
        ) from None
    return await library.save_prayer(session, user, prayer, data.request_key)


_TOOLS = [
    CatalogTool(
        "read_profile",
        "The person's reader voice, whether they have an OpenRouter key for "
        "recording, your mode, and, when they allow it, the phrase they last kept "
        "and the passage they last prayed.",
        "GET /api/me",
        NoInput,
        _read_profile,
    ),
    CatalogTool(
        "set_voice",
        "Change who reads passages and guides prayers: female or male.",
        "PUT /api/me/voice",
        VoiceIn,
        _set_voice,
        writes=True,
    ),
    CatalogTool(
        "list_books",
        "The 66 books of the Berean Standard Bible: code, name and chapter count.",
        "GET /api/books",
        NoInput,
        _list_books,
    ),
    CatalogTool(
        "read_chapter",
        "Every verse of one chapter of the BSB, as text.",
        "GET /api/books/{code}/chapters/{chapter}",
        ChapterIn,
        _read_chapter,
    ),
    CatalogTool(
        "search_scripture",
        "Find verses of the BSB containing words, best match first, with their "
        "references and text.",
        "GET /api/scripture/search",
        SearchIn,
        _search,
    ),
    CatalogTool(
        "list_passages",
        "Passages already recorded, newest first. ready: recorded in the "
        "person's voice, so praying it costs nothing.",
        "GET /api/passages",
        LimitIn,
        _list_passages,
    ),
    CatalogTool(
        "read_passage",
        "One passage: its reference, its phrases, and its recording in the "
        "person's voice, if there is one.",
        "GET /api/passages/{passage_id}",
        PassageIdIn,
        _read_passage,
    ),
    CatalogTool(
        "choose_passage",
        "Make a passage of up to 12 verses ready to pray with lectio divina, or "
        "find it if it exists. Costs nothing.",
        "POST /api/passages",
        ChooseIn,
        _choose_passage,
        writes=True,
    ),
    CatalogTool(
        "record_passage",
        "Record a passage in the person's voice, paid once with their own "
        "OpenRouter key (a cent or two), unless it is recorded already. Ask the "
        "person first unless they asked for it.",
        "POST /api/passages/{passage_id}/recording",
        PassageIdIn,
        _record_passage,
        writes=True,
    ),
    CatalogTool(
        "list_prayers",
        "The person's latest prayers, newest first: practice, passage or word, "
        "the phrase they kept, length, and whether they finished.",
        "GET /api/prayers",
        LimitIn,
        _list_prayers,
        private=True,
    ),
    CatalogTool(
        "save_prayer",
        "Save a prayer the person prayed away from the app, such as an examen on "
        "a walk. A lectio needs passage_id; word is the one word of "
        "contemplative prayer.",
        "POST /api/prayers",
        PrayerToolIn,
        _save_prayer,
        writes=True,
    ),
]
CATALOG: dict[str, CatalogTool] = {tool.name: tool for tool in _TOOLS}


def _plain(value: Any) -> Any:
    if isinstance(value, BaseModel):
        return value.model_dump(mode="json")
    if isinstance(value, list):
        return [_plain(v) for v in value]
    return value


async def call_tool(ctx: ToolContext, name: str, arguments: dict[str, Any]) -> Any:
    """Run one tool for the person, as their mode and privacy choice allow.

    Raises `ToolRefusedError` with a code and a message for the agent.
    """
    tool = CATALOG.get(name)
    if tool is None:
        raise ToolRefusedError("unknown_tool", "There is no such tool.")
    try:
        data = tool.input.model_validate(arguments)
    except ValidationError:
        raise ToolRefusedError(
            "validation_failed", "The arguments do not fit the tool."
        ) from None
    async with db.async_session() as session:
        user = await session.get(User, ctx.user_id)
        if user is None:
            raise ToolRefusedError("not_found", "That person no longer exists.")
        if tool.writes and mode_of(user, ctx.audience) == "read_only":
            raise ToolRefusedError(
                "read_only",
                f"{_where(ctx.audience)} are in Read only, so you can read but not "
                "change anything. The person can change it in Praystill's Settings.",
            )
        if tool.private and not reads_prayers(user, ctx.audience):
            raise ToolRefusedError(
                "prayers_private",
                "The person keeps their prayers private from agents. They can "
                "allow it in Praystill's Settings.",
            )
        try:
            return _plain(await tool.run(session, user, ctx, data))
        except ToolRefusedError:
            raise
        except LookupError as error:
            raise ToolRefusedError("not_found", str(error) or "Not found.") from None
        except HTTPException as error:
            # Every detail the services raise is a fixed sentence of our own.
            code = {409: "conflict", 422: "validation_failed", 404: "not_found"}
            raise ToolRefusedError(
                code.get(error.status_code, "failed"), str(error.detail)
            ) from None
