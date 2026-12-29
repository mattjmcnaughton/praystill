"""Push devices and reminder sends, as in Koach and Aleph.

Both cascade with the User.

- `push_device`: one Web Push subscription a browser gave praystill. The
  endpoint and keys are capabilities, like a session token, so they never
  reach a log. Unregistering, or a push service's 404 or 410, deletes the row.
- `reminder_send`: one row per User, local date and reminder time, inserted
  before the reminder is sent, so it goes at most once across ticks, restarts
  and machines.
"""

from datetime import date, datetime, time

from sqlalchemy import Date, DateTime, ForeignKey, String, Text, Time, func
from sqlalchemy.orm import Mapped, mapped_column

from praystill.models import Base


class PushDevice(Base):
    __tablename__ = "push_device"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("app_user.id", ondelete="CASCADE"), index=True
    )
    endpoint: Mapped[str] = mapped_column(Text, unique=True)
    p256dh: Mapped[str] = mapped_column(Text)
    auth: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    last_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class ReminderSend(Base):
    __tablename__ = "reminder_send"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("app_user.id", ondelete="CASCADE"), primary_key=True
    )
    local_date: Mapped[date] = mapped_column(Date, primary_key=True)
    at: Mapped[time] = mapped_column(Time, primary_key=True)
    sent_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # delivered, gone, error or disabled; null while it is being sent.
    outcome: Mapped[str | None] = mapped_column(String(16))
