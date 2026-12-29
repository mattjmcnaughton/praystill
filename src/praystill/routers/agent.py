"""The companion's conversations, what agents may do, and API keys.

Every route here is on `PERSON_ONLY` (services/tools): no agent reaches them.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.db import get_session
from praystill.dtos.prayer import (
    AgentSettings,
    AgentSettingsIn,
    ApiKeyIn,
    ApiKeyOut,
    ConversationChange,
    ConversationOut,
    ConversationSummary,
    NewApiKey,
    TurnIn,
    TurnOut,
)
from praystill.models import ApiKey, User
from praystill.routers.auth import CurrentUser
from praystill.services import api_keys, conversation

router = APIRouter(prefix="/api", tags=["agent"])

Session = Annotated[AsyncSession, Depends(get_session)]


def _settings(user: User, request: Request) -> AgentSettings:
    return AgentSettings(
        agent_mode=user.agent_mode,
        external_agent_mode=user.external_agent_mode,
        agent_reads_prayers=user.agent_reads_prayers,
        external_reads_prayers=user.external_reads_prayers,
        model=request.app.state.settings.agent_model,
    )


@router.get("/agent-settings")
async def agent_settings(request: Request, user: CurrentUser) -> AgentSettings:
    return _settings(user, request)


@router.put("/agent-settings")
async def change_agent_settings(
    body: AgentSettingsIn, request: Request, session: Session, user: CurrentUser
) -> AgentSettings:
    for name, value in body.model_dump(exclude_none=True).items():
        setattr(user, name, value)
    session.add(user)
    await session.commit()
    return _settings(user, request)


def _key_out(row: ApiKey) -> ApiKeyOut:
    return ApiKeyOut(
        id=row.id,
        name=row.name,
        hint=row.hint,
        client_host=row.client_host,
        created_at=row.created_at,
        last_used_at=row.last_used_at,
    )


@router.get("/api-keys")
async def list_api_keys(session: Session, user: CurrentUser) -> list[ApiKeyOut]:
    return [_key_out(row) for row in await api_keys.listed(session, user)]


@router.post("/api-keys")
async def create_api_key(
    body: ApiKeyIn, session: Session, user: CurrentUser
) -> NewApiKey:
    row, key = await api_keys.create(session, user, body.name)
    await session.refresh(row)
    return NewApiKey(**_key_out(row).model_dump(), key=key)


@router.delete("/api-keys/{key_id}")
async def revoke_api_key(key_id: int, session: Session, user: CurrentUser) -> dict:
    await api_keys.revoke(session, user, key_id)
    return {"revoked": True}


@router.get("/conversations")
async def list_conversations(
    user: CurrentUser, limit: Annotated[int, Query(ge=1, le=50)] = 30
) -> list[ConversationSummary]:
    return [
        ConversationSummary(id=c.id, title=c.title, last_turn_at=c.last_turn_at)
        for c in await conversation.conversations(user, limit)
    ]


def _conversation_out(c, turns) -> ConversationOut:
    return ConversationOut(
        id=c.id,
        title=c.title,
        last_turn_at=c.last_turn_at,
        turns=[
            TurnOut(
                id=t.id,
                author=t.author,
                text=t.text,
                status=t.status,
                tool_calls=t.tool_calls,
                started_at=t.started_at,
            )
            for t in turns
        ],
    )


@router.get("/conversations/{conversation_id}")
async def read_conversation(
    conversation_id: uuid.UUID, user: CurrentUser
) -> ConversationOut:
    return _conversation_out(*await conversation.read(user, conversation_id))


@router.patch("/conversations/{conversation_id}")
async def change_conversation(
    conversation_id: uuid.UUID, body: ConversationChange, user: CurrentUser
) -> ConversationSummary:
    c = await conversation.change(user, conversation_id, body.title, body.archived)
    return ConversationSummary(id=c.id, title=c.title, last_turn_at=c.last_turn_at)


@router.post(
    "/conversations/{conversation_id}/turns",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {}}}},
)
async def send_turn(
    conversation_id: uuid.UUID, body: TurnIn, request: Request, user: CurrentUser
) -> StreamingResponse:
    """Save the person's message and stream the companion's reply.

    Events: ``tool_start`` and ``tool`` as each tool runs, ``text`` with each
    piece of the reply, then one ``done`` (the saved reply's ID and text) or
    ``error``. Sending the same message ID again returns the same reply.
    """
    reply = await conversation.start_turn(
        user,
        conversation_id,
        body.id,
        body.text,
        request.app.state.settings,
        request.app.state.openrouter,
    )
    return StreamingResponse(
        conversation.follow(reply),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
