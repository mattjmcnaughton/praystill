"""Conversations with the companion, streamed as server-sent events.

Follows Koach's ADRs 0004 and 0017 at Praystill's size:
- A conversation is made by its first message, under an ID the app chose, and
  titled from its words.
- The person's Turn has an ID the app chose. Sending it again returns its
  reply instead of running the agent twice.
- The reply runs in a task of its own, and the stream only follows it, so a
  phone that drops the connection loses nothing: the reply finishes, is saved,
  and shows when the conversation is read again.
- One reply per person runs at a time, enforced by a unique index, and a reply
  has a time limit after which it is saved as failed.
- The model sees the conversation's earlier Turns, tool calls included.

pydantic-ai is imported only when a reply starts, never at startup.
"""

import asyncio
import contextlib
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

import structlog
from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from praystill import db
from praystill.config import STUB_MODEL, Settings
from praystill.models import Conversation, Turn, User
from praystill.services import model_keys
from praystill.services.openrouter import OpenRouter
from praystill.services.tools import CATALOG, ToolContext, ToolRefusedError, call_tool

log = structlog.get_logger(__name__)

REPLY_TIMEOUT = timedelta(seconds=120)
MAX_MODEL_REQUESTS = 12
MAX_TOOL_CALLS = 16
HEARTBEAT_SECONDS = 15.0
TITLE_LENGTH = 60


@dataclass
class _Reply:
    """A reply in progress: the events so far, for every stream following it."""

    turn_id: uuid.UUID
    events: list[dict[str, Any]] = field(default_factory=list)
    changed: asyncio.Condition = field(default_factory=asyncio.Condition)
    finished: bool = False

    async def publish(self, event: dict[str, Any], *, last: bool = False) -> None:
        async with self.changed:
            self.events.append(event)
            self.finished = self.finished or last
            self.changed.notify_all()


# Replies running in this process, by their agent Turn's ID.
_running: dict[uuid.UUID, _Reply] = {}
_tasks: set[asyncio.Task] = set()


def _title(text: str) -> str:
    words = " ".join(text.split())
    return words if len(words) <= TITLE_LENGTH else words[: TITLE_LENGTH - 1] + "…"


async def start_turn(
    user: User,
    conversation_id: uuid.UUID,
    turn_id: uuid.UUID,
    text: str,
    config: Settings,
    openrouter: OpenRouter,
) -> _Reply:
    """Save the person's Turn and start the reply. Every refusal is raised here,
    before any stream starts."""
    key = None
    if config.agent_model != STUB_MODEL:
        # 409 with a sentence the app shows, before anything is saved.
        key = model_keys.read(user, config)
    now = datetime.now(UTC)
    async with db.async_session() as session:
        existing = await session.get(Turn, turn_id)
        if existing is not None:
            if existing.user_id != user.id or existing.author != "person":
                raise HTTPException(409, "That message ID is already used.")
            reply = await session.scalar(select(Turn).where(Turn.reply_to == turn_id))
            if reply is None:
                raise HTTPException(409, "That message has no reply.")
            if reply.id in _running:
                return _running[reply.id]
            if reply.status == "running":
                raise HTTPException(409, "A reply is already on its way.")
            return _finished(reply)

        # A reply left running by a crash reads as failed once past its time.
        await session.execute(
            update(Turn)
            .where(
                Turn.user_id == user.id,
                Turn.status == "running",
                Turn.started_at < now - REPLY_TIMEOUT - timedelta(seconds=30),
            )
            .values(status="failed", finished_at=now)
        )
        conversation = await session.get(Conversation, conversation_id)
        if conversation is None:
            conversation = Conversation(
                id=conversation_id,
                user_id=user.id,
                title=_title(text),
                last_turn_at=now,
            )
            session.add(conversation)
        elif conversation.user_id != user.id:
            raise HTTPException(404, "No such conversation.")
        conversation.last_turn_at = now
        conversation.archived_at = None
        session.add(
            Turn(
                id=turn_id,
                conversation_id=conversation_id,
                user_id=user.id,
                author="person",
                text=text,
                started_at=now,
            )
        )
        agent_turn = Turn(
            id=uuid.uuid4(),
            conversation_id=conversation_id,
            user_id=user.id,
            author="agent",
            reply_to=turn_id,
            status="running",
            started_at=now + timedelta(microseconds=1),
        )
        session.add(agent_turn)
        try:
            await session.commit()
        except IntegrityError:
            raise HTTPException(409, "A reply is already on its way.") from None

    reply = _Reply(agent_turn.id)
    _running[reply.turn_id] = reply
    task = asyncio.create_task(
        _run(reply, user.id, conversation_id, turn_id, text, key, config, openrouter)
    )
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
    return reply


def _finished(turn: Turn) -> _Reply:
    """A saved reply as a stream of its final events."""
    reply = _Reply(turn.id, finished=True)
    for call in turn.tool_calls:
        reply.events.append({"type": "tool", **call})
    if turn.status == "done":
        reply.events.append(
            {"type": "done", "turn_id": str(turn.id), "text": turn.text}
        )
    else:
        reply.events.append(
            {
                "type": "error",
                "message": "That reply did not finish.",
                "text": turn.text,
            }
        )
    return reply


async def follow(reply: _Reply) -> AsyncIterator[str]:
    """The reply's events as server-sent events, from the first, with a
    heartbeat comment while it is quiet. Ending this never ends the reply."""
    import json

    sent = 0
    while True:
        async with reply.changed:
            if sent >= len(reply.events) and not reply.finished:
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(reply.changed.wait(), HEARTBEAT_SECONDS)
            pending = reply.events[sent:]
            finished = reply.finished
        if not pending and not finished:
            yield ": heartbeat\n\n"
            continue
        for event in pending:
            yield f"event: {event['type']}\ndata: {json.dumps(event)}\n\n"
        sent += len(pending)
        if finished and sent >= len(reply.events):
            return


async def _history(conversation_id: uuid.UUID, before: uuid.UUID) -> list:
    """The conversation's earlier exchanges as model messages."""
    from pydantic_ai.messages import (
        ModelMessagesTypeAdapter,
        ModelRequest,
        ModelResponse,
        TextPart,
        UserPromptPart,
    )

    async with db.async_session() as session:
        turns = (
            await session.scalars(
                select(Turn)
                .where(Turn.conversation_id == conversation_id, Turn.id != before)
                .order_by(Turn.started_at)
            )
        ).all()
    replies = {t.reply_to: t for t in turns if t.author == "agent"}
    history: list = []
    for turn in turns:
        if turn.author != "person":
            continue
        reply = replies.get(turn.id)
        if reply is None or reply.status == "running":
            continue
        if reply.status == "done" and reply.messages:
            history += ModelMessagesTypeAdapter.validate_python(reply.messages)
        else:
            # A failed reply: the words so far, so the model knows it broke off.
            history += [
                ModelRequest(parts=[UserPromptPart(turn.text)]),
                ModelResponse(
                    parts=[TextPart(reply.text or "(This reply did not finish.)")]
                ),
            ]
    return history


async def _run(
    reply: _Reply,
    user_id: int,
    conversation_id: uuid.UUID,
    person_turn_id: uuid.UUID,
    text: str,
    key,
    config: Settings,
    openrouter: OpenRouter,
) -> None:
    from pydantic_ai.messages import (
        ModelMessagesTypeAdapter,
        PartDeltaEvent,
        PartStartEvent,
        TextPart,
        TextPartDelta,
    )
    from pydantic_ai.run import AgentRunResultEvent
    from pydantic_ai.tools import Tool
    from pydantic_ai.toolsets import FunctionToolset
    from pydantic_ai.usage import UsageLimits

    from praystill.agents import CompanionDeps, companion
    from praystill.services.models import resolve_model
    from praystill.services.tools import mode_of, reads_prayers

    ctx = ToolContext(user_id, "agent", config, openrouter)
    calls: list[dict[str, Any]] = []
    streamed = ""

    def wrap(name: str) -> Tool:
        spec = CATALOG[name]

        async def invoke(**arguments: Any) -> Any:
            if len(calls) >= MAX_TOOL_CALLS:
                return {
                    "error": "too_many_calls",
                    "message": "Reply with what you have.",
                }
            await reply.publish({"type": "tool_start", "tool": name})
            try:
                result = await call_tool(ctx, name, arguments)
                status = "done"
            except ToolRefusedError as refused:
                result, status = refused.reply(), "failed"
            call: dict[str, Any] = {"tool": name, "status": status}
            if status == "done" and name in ("choose_passage", "record_passage"):
                # The screen offers to pray it.
                call["passage"] = {k: result[k] for k in ("id", "reference")}
            calls.append(call)
            await reply.publish({"type": "tool", **call})
            return result

        return Tool.from_schema(
            invoke,
            name=name,
            description=spec.description,
            json_schema=spec.input.model_json_schema(),
            sequential=True,
        )

    status, messages, output = "failed", None, ""
    try:
        async with db.async_session() as session:
            user = await session.get(User, user_id)
            if user is None:
                raise RuntimeError("the person was deleted")
            deps = CompanionDeps(
                now=datetime.now(UTC),
                mode=mode_of(user, "agent"),
                reads_prayers=reads_prayers(user, "agent"),
                voice=user.voice,
            )
        history = await _history(conversation_id, person_turn_id)
        toolset = FunctionToolset([wrap(name) for name in CATALOG])
        async with asyncio.timeout(REPLY_TIMEOUT.total_seconds()):
            async with companion.run_stream_events(
                text,
                message_history=history,
                model=resolve_model(config, key),
                deps=deps,
                toolsets=[toolset],
                usage_limits=UsageLimits(request_limit=MAX_MODEL_REQUESTS),
            ) as events:
                async for event in events:
                    delta = None
                    if isinstance(event, PartStartEvent) and isinstance(
                        event.part, TextPart
                    ):
                        delta = event.part.content
                    elif isinstance(event, PartDeltaEvent) and isinstance(
                        event.delta, TextPartDelta
                    ):
                        delta = event.delta.content_delta
                    elif isinstance(event, AgentRunResultEvent):
                        output = str(event.result.output)
                        messages = ModelMessagesTypeAdapter.dump_python(
                            event.result.new_messages(), mode="json"
                        )
                    if delta:
                        streamed += delta
                        await reply.publish({"type": "text", "delta": delta})
        status = "done"
    except Exception as error:  # the model, a tool or the time limit
        # Never log the error's text: it can quote the conversation.
        log.warning("reply_failed", error=type(error).__name__)
    finally:
        await _save(reply, status, output or streamed, messages, calls)


async def _save(
    reply: _Reply, status: str, text: str, messages: Any, calls: list
) -> None:
    now = datetime.now(UTC)
    try:
        async with db.async_session() as session:
            await session.execute(
                update(Turn)
                .where(Turn.id == reply.turn_id)
                .values(
                    status=status,
                    text=text,
                    messages=messages,
                    tool_calls=calls,
                    finished_at=now,
                )
            )
            await session.commit()
    finally:
        _running.pop(reply.turn_id, None)
        if status == "done":
            await reply.publish(
                {"type": "done", "turn_id": str(reply.turn_id), "text": text}, last=True
            )
        else:
            await reply.publish(
                {
                    "type": "error",
                    "message": "The companion could not finish. Try again.",
                    "text": text,
                },
                last=True,
            )


async def shutdown() -> None:
    """Let running replies finish briefly, then save the rest as failed."""
    if not _tasks:
        return
    _, pending = await asyncio.wait(set(_tasks), timeout=20)
    for task in pending:
        task.cancel()
    await asyncio.gather(*pending, return_exceptions=True)


async def conversations(user: User, limit: int) -> list[Conversation]:
    async with db.async_session() as session:
        return list(
            (
                await session.scalars(
                    select(Conversation)
                    .where(
                        Conversation.user_id == user.id,
                        Conversation.archived_at.is_(None),
                    )
                    .order_by(Conversation.last_turn_at.desc())
                    .limit(limit)
                )
            ).all()
        )


async def read(
    user: User, conversation_id: uuid.UUID
) -> tuple[Conversation, list[Turn]]:
    async with db.async_session() as session:
        conversation = await session.get(Conversation, conversation_id)
        if conversation is None or conversation.user_id != user.id:
            raise HTTPException(404, "No such conversation.")
        turns = (
            await session.scalars(
                select(Turn)
                .where(Turn.conversation_id == conversation_id)
                .order_by(Turn.started_at)
            )
        ).all()
    return conversation, list(turns)


async def change(
    user: User, conversation_id: uuid.UUID, title: str | None, archived: bool | None
) -> Conversation:
    async with db.async_session() as session:
        conversation = await session.get(Conversation, conversation_id)
        if conversation is None or conversation.user_id != user.id:
            raise HTTPException(404, "No such conversation.")
        if title is not None:
            conversation.title = _title(title)
        if archived is not None:
            conversation.archived_at = datetime.now(UTC) if archived else None
        await session.commit()
        return conversation
