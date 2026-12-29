"""An OAuth authorize request, from an app's redirect to its code's redemption."""

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from praystill.models import Base


class OAuthRequest(Base):
    """One app's request to connect, bound to the browser that started it.

    The browser holds the binding in a cookie; only its digest is stored, as is
    the code's. ``user_id`` is the person who answered, and ``api_key_id`` the
    connection its code made.
    """

    __tablename__ = "oauth_request"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'approved', 'denied')"
            " AND (status = 'pending') = (user_id IS NULL)"
            " AND (status = 'approved') = (code_digest IS NOT NULL)",
            name="oauth_request_status",
        ),
        Index("ix_oauth_request_user_answered", "user_id", "answered_at"),
        Index("ix_oauth_request_created_at", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    client_id: Mapped[str] = mapped_column(Text)
    client_name: Mapped[str] = mapped_column(String(60))
    client_host: Mapped[str] = mapped_column(Text)
    redirect_uri: Mapped[str] = mapped_column(Text)
    # Every redirect URI the app lists is loopback: it runs on a computer.
    loopback: Mapped[bool] = mapped_column(Boolean)
    code_challenge: Mapped[str] = mapped_column(String(128))
    state: Mapped[str | None] = mapped_column(Text)
    binding_digest: Mapped[str] = mapped_column(String(64))
    # pending, approved or denied.
    status: Mapped[str] = mapped_column(String(16), server_default="pending")
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("app_user.id", ondelete="CASCADE")
    )
    name: Mapped[str | None] = mapped_column(String(64))
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    code_digest: Mapped[str | None] = mapped_column(String(64), unique=True)
    code_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    code_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    api_key_id: Mapped[int | None] = mapped_column(
        ForeignKey("api_key.id", ondelete="CASCADE")
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
