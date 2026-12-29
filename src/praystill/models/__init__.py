"""SQLAlchemy models.

Define models against ``Base`` here and import them into this module so that
``alembic revision --autogenerate`` sees them in ``Base.metadata``.
"""

from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """Declarative base shared by every ORM model in this project."""


from praystill.models.agent import ApiKey, Conversation, Turn  # noqa: E402
from praystill.models.auth import BrowserSession, LoginTransaction, User  # noqa: E402
from praystill.models.oauth import OAuthRequest  # noqa: E402
from praystill.models.prayer import (  # noqa: E402
    BibleBook,
    BibleVerse,
    Passage,
    PrayerSession,
    Recording,
)
from praystill.models.reading import (  # noqa: E402
    Highlight,
    MemoryItem,
    MemoryReview,
    ReadingPlace,
)
from praystill.models.reminders import PushDevice, ReminderSend  # noqa: E402
from praystill.models.routines import Routine  # noqa: E402

__all__ = [
    "Highlight",
    "MemoryItem",
    "MemoryReview",
    "ReadingPlace",
    "ApiKey",
    "Base",
    "Conversation",
    "Turn",
    "BibleBook",
    "BibleVerse",
    "BrowserSession",
    "LoginTransaction",
    "OAuthRequest",
    "Passage",
    "PrayerSession",
    "PushDevice",
    "Recording",
    "ReminderSend",
    "Routine",
    "User",
]
