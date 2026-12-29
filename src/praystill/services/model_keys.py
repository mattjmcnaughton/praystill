"""Each person's own OpenRouter key, stored encrypted and never returned."""

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.config import Settings
from praystill.models import User
from praystill.services.openrouter import OpenRouter


def _fernet(config: Settings) -> Fernet:
    secret = config.model_key_encryption_key.get_secret_value()
    if not secret:
        raise HTTPException(503, "Saving OpenRouter keys is not configured.")
    return Fernet(secret.encode())


async def save(
    session: AsyncSession,
    user: User,
    key: str,
    config: Settings,
    openrouter: OpenRouter,
) -> None:
    key = key.strip()
    if not key.startswith("sk-or-") or len(key) > 200:
        raise HTTPException(422, "An OpenRouter key starts with sk-or-.")
    fernet = _fernet(config)
    if not await openrouter.key_works(key):
        raise HTTPException(422, "OpenRouter did not accept that key.")
    user.model_key_ciphertext = fernet.encrypt(key.encode()).decode()
    user.model_key_hint = key[-4:]
    await session.commit()


async def remove(session: AsyncSession, user: User) -> None:
    user.model_key_ciphertext = None
    user.model_key_hint = None
    await session.commit()


def read(user: User, config: Settings) -> SecretStr:
    """The person's key, to spend on a recording they asked for."""
    if not user.model_key_ciphertext:
        raise HTTPException(
            409, "Add your OpenRouter key in Settings to record a new passage."
        )
    try:
        key = _fernet(config).decrypt(user.model_key_ciphertext.encode())
    except InvalidToken:
        raise HTTPException(
            409, "Your saved OpenRouter key can no longer be read. Add it again."
        ) from None
    return SecretStr(key.decode())
