"""A routine: practices prayed one after another, in the person's order.

Each step is one practice with the settings its setup screen asks for, kept as
JSON (`dtos.routines.Step` checks its shape). `off` stops home offering the
routine; `skipped_on` is the person's own date it was skipped for, and
`done_on` the date it was last prayed to the end. Cascades with the User.
"""

from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, String, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from praystill.models import Base


class Routine(Base):
    __tablename__ = "routine"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("app_user.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(40))
    # morning, midday, night or any: when home offers it.
    part: Mapped[str] = mapped_column(String(8))
    off: Mapped[bool] = mapped_column(Boolean, server_default="false")
    skipped_on: Mapped[date | None] = mapped_column(Date)
    done_on: Mapped[date | None] = mapped_column(Date)
    steps: Mapped[list[dict]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
