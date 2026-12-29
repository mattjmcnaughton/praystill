"""API keys for outside agents. A key is shown once; only its digest is kept."""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.config import Settings
from praystill.models import ApiKey, User

PREFIX = "psk_"
MAX_KEYS = 10
# last_used_at is written at most this often, so each MCP call is not a write.
TOUCH_EVERY = timedelta(minutes=5)


def digest(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


async def create(session: AsyncSession, user: User, name: str) -> tuple[ApiKey, str]:
    live = await session.scalars(
        select(ApiKey.id).where(ApiKey.user_id == user.id, ApiKey.revoked_at.is_(None))
    )
    if len(live.all()) >= MAX_KEYS:
        raise HTTPException(409, f"Revoke a key first: at most {MAX_KEYS} at a time.")
    key = PREFIX + secrets.token_urlsafe(32)
    row = ApiKey(
        user_id=user.id, name=name.strip(), key_digest=digest(key), hint=key[-4:]
    )
    session.add(row)
    await session.commit()
    return row, key


async def listed(session: AsyncSession, user: User) -> list[ApiKey]:
    return list(
        (
            await session.scalars(
                select(ApiKey)
                .where(ApiKey.user_id == user.id, ApiKey.revoked_at.is_(None))
                .order_by(ApiKey.created_at.desc())
            )
        ).all()
    )


async def revoke(session: AsyncSession, user: User, key_id: int) -> None:
    done = await session.execute(
        update(ApiKey)
        .where(
            ApiKey.id == key_id, ApiKey.user_id == user.id, ApiKey.revoked_at.is_(None)
        )
        .values(revoked_at=datetime.now(UTC))
    )
    if not getattr(done, "rowcount", 0):
        raise HTTPException(404, "No such key.")
    await session.commit()


async def authenticate(
    session: AsyncSession, key: str, config: Settings
) -> tuple[ApiKey, User] | None:
    """The key and its person, if the key is live and their email is still
    on the allowlist."""
    if not key.startswith(PREFIX) or len(key) > 100:
        return None
    found = (
        await session.execute(
            select(ApiKey, User)
            .join(User, User.id == ApiKey.user_id)
            .where(ApiKey.key_digest == digest(key), ApiKey.revoked_at.is_(None))
        )
    ).first()
    if found is None or not config.email_allowed(found[1].email):
        return None
    row, user = found
    now = datetime.now(UTC)
    if row.last_used_at is None or row.last_used_at < now - TOUCH_EVERY:
        row.last_used_at = now
        await session.commit()
    return row, user
