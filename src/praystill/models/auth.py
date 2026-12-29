"""Sign-in records. Cookies hold random tokens; these tables hold only digests."""

from datetime import datetime, time

from sqlalchemy import (
    ARRAY,
    Boolean,
    DateTime,
    ForeignKey,
    String,
    Text,
    Time,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from praystill.models import Base


class User(Base):
    """One person, identified by their OIDC issuer and subject, never by email."""

    __tablename__ = "app_user"
    __table_args__ = (UniqueConstraint("issuer", "subject"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    issuer: Mapped[str] = mapped_column(String(512))
    subject: Mapped[str] = mapped_column(String(512))
    email: Mapped[str] = mapped_column(String(320))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # "female" or "male": who reads passages and guides this person's prayers.
    voice: Mapped[str] = mapped_column(String(16), server_default="female")
    # Their own OpenRouter key, as Fernet ciphertext, and its last four characters.
    model_key_ciphertext: Mapped[str | None] = mapped_column(Text)
    model_key_hint: Mapped[str | None] = mapped_column(String(4))
    # What agents may do: read_only or apply_directly. The built-in agent's,
    # and one for every outside agent (an API key over MCP).
    agent_mode: Mapped[str] = mapped_column(String(16), server_default="apply_directly")
    external_agent_mode: Mapped[str] = mapped_column(
        String(16), server_default="apply_directly"
    )
    # Whether agents may read this person's prayers and kept phrases, which
    # then reach the agent's model provider. Off until the person turns it on.
    agent_reads_prayers: Mapped[bool] = mapped_column(Boolean, server_default="false")
    external_reads_prayers: Mapped[bool] = mapped_column(
        Boolean, server_default="false"
    )
    # Daily reminder times on the wall clock of `time_zone`, the IANA zone the
    # person's phone last reported. Empty when they want none.
    reminder_times: Mapped[list[time]] = mapped_column(ARRAY(Time), server_default="{}")
    time_zone: Mapped[str | None] = mapped_column(String(64))


class BrowserSession(Base):
    """A signed-in browser. Only the SHA-256 digest of its cookie is stored."""

    __tablename__ = "browser_session"

    id: Mapped[int] = mapped_column(primary_key=True)
    token_digest: Mapped[str] = mapped_column(String(64), unique=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class LoginTransaction(Base):
    """One pending OIDC redirect: its state, cookie binding, nonce and verifier."""

    __tablename__ = "login_transaction"

    id: Mapped[int] = mapped_column(primary_key=True)
    state_digest: Mapped[str] = mapped_column(String(64), unique=True)
    binding_digest: Mapped[str] = mapped_column(String(64))
    nonce: Mapped[str] = mapped_column(String(128))
    verifier: Mapped[str] = mapped_column(String(128))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # The consent page to come back to, /connect/{uuid}; otherwise the app.
    return_to: Mapped[str | None] = mapped_column(String(64))
