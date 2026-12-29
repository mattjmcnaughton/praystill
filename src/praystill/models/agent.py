"""The built-in agent's conversations, and the API keys outside agents use."""

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from praystill.models import Base


class Conversation(Base):
    """One conversation with the built-in agent, made by its first message."""

    __tablename__ = "conversation"
    __table_args__ = (Index("ix_conversation_user_last", "user_id", "last_turn_at"),)

    # Chosen by the app, so a resent first message finds the same conversation.
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    last_turn_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Turn(Base):
    """One message: the person's, or the agent's reply to it.

    An agent Turn is ``running`` while its reply streams, then ``done`` or
    ``failed``. Only one reply per person runs at a time, and a person's Turn
    has at most one reply. ``messages`` holds the reply's model messages, tool
    calls and their results included, so the next Turn's model sees them.
    """

    __tablename__ = "turn"
    __table_args__ = (
        Index("ix_turn_conversation", "conversation_id", "started_at"),
        Index(
            "ix_turn_one_running_reply",
            "user_id",
            unique=True,
            postgresql_where=text("status = 'running'"),
        ),
    )

    # A person's Turn has the ID the app chose, so a resend is not a second one.
    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("conversation.id", ondelete="CASCADE")
    )
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"))
    author: Mapped[str] = mapped_column(String(16))  # person or agent
    reply_to: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("turn.id", ondelete="CASCADE"), unique=True
    )
    text: Mapped[str] = mapped_column(Text, server_default="")
    status: Mapped[str] = mapped_column(String(16), server_default="done")
    messages: Mapped[list | None] = mapped_column(JSONB)
    # [{"tool", "status"}] in the order they ran, for the conversation's lines.
    tool_calls: Mapped[list] = mapped_column(JSONB, server_default="[]")
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ApiKey(Base):
    """A key an outside agent sends to /mcp. Only its SHA-256 digest is kept.

    A row with a ``client_id`` is a connection an app made through OAuth
    (services/oauth): ``key_digest`` is its current access token's, good until
    ``expires_at``, and refreshing rotates both of its tokens on the same row.
    """

    __tablename__ = "api_key"
    __table_args__ = (
        CheckConstraint(
            "num_nonnulls(client_id, client_host, expires_at, refresh_digest,"
            " refresh_expires_at) IN (0, 5)"
            " AND (client_id IS NOT NULL OR previous_refresh_digest IS NULL)",
            name="api_key_connection",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("app_user.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(64))
    key_digest: Mapped[str] = mapped_column(String(64), unique=True)
    hint: Mapped[str] = mapped_column(String(4))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The app that connected: its metadata document's URL, and that URL's host.
    client_id: Mapped[str | None] = mapped_column(Text)
    client_host: Mapped[str | None] = mapped_column(Text)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    refresh_digest: Mapped[str | None] = mapped_column(String(64), unique=True)
    # The refresh token the last refresh replaced: seeing it again means a leak.
    previous_refresh_digest: Mapped[str | None] = mapped_column(String(64), unique=True)
    refresh_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
