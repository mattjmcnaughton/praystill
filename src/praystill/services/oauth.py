"""Praystill as the OAuth authorization server for its own MCP server.

Hosted apps such as claude.ai connect this way instead of with an API key.
Follows Koach's `services/oauth.py`:

- **Requests.** `GET /oauth/authorize` stores a checked request as `pending` for
  10 minutes, bound by a cookie to the browser that started it.
- **Consent.** The person answers once, in the app: the first answer wins.
  Approving stores the digest of a one-time code, good for 60 seconds.
- **Codes.** Redeeming is one conditional update, so a code is spent from then
  on, whatever the checks find. When they pass, the same transaction makes the
  connection, an `api_key` row. A code presented again revokes the connection it
  made, since a replayed code means it leaked.
- **Refresh.** Rotates both tokens on the same row. Access tokens last an hour,
  refresh tokens 90 days from their last use. Presenting a replaced refresh
  token revokes the connection.
- **Races.** Within `RACE_WINDOW` a repeated code or refresh token is refused
  without revoking: it is the app's own second request running at once.
- **Limits.** Authorize needs no sign-in and makes an outbound fetch, so it is
  capped for everyone; approvals are capped per person.

A connection then acts as an API key does: the outside agents' mode, the
prayers choice, the allowlist and revoking all apply. Tokens and codes are
stored only as digests, and errors never quote what was sent.
"""

import base64
import hashlib
import hmac
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

from fastapi import HTTPException
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.config import Settings
from praystill.models import ApiKey, OAuthRequest, User
from praystill.services.api_keys import CONNECTION_PREFIX, digest
from praystill.services.oauth_metadata import ClientMetadata

SCOPE = "mcp"
REQUEST_LIFETIME = timedelta(minutes=10)
CODE_LIFETIME = timedelta(seconds=60)
ACCESS_TOKEN_LIFETIME = timedelta(hours=1)
REFRESH_TOKEN_LIFETIME = timedelta(days=90)
APPROVALS_PER_HOUR = 10
REQUESTS_PER_HOUR = 300
RACE_WINDOW = timedelta(seconds=10)
# Each new request deletes the ones this long past their expiry.
PRUNE_AFTER = timedelta(days=1)


def issuer(config: Settings) -> str:
    """The configured origin, never the request's `Host`."""
    return config.browser_origin.rstrip("/")


def resource(config: Settings) -> str:
    """The protected resource, the MCP server (RFC 8707)."""
    return issuer(config) + "/mcp"


def is_our_resource(value: str | None, config: Settings) -> bool:
    return value is None or value.rstrip("/") == resource(config)


def is_our_scope(value: str | None) -> bool:
    return value is None or not set(value.split()) - {SCOPE}


class OAuthError(Exception):
    """An RFC 6749 token error: its code, with a fixed description."""

    def __init__(self, error: str, description: str) -> None:
        super().__init__(description)
        self.error, self.description = error, description


def _invalid_grant() -> OAuthError:
    return OAuthError("invalid_grant", "The grant is invalid, expired or used.")


@dataclass(frozen=True)
class TokenSet:
    access_token: str
    refresh_token: str
    expires_in: int = int(ACCESS_TOKEN_LIFETIME.total_seconds())


def _new_tokens() -> TokenSet:
    return TokenSet(
        CONNECTION_PREFIX + secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    )


def pkce_matches(verifier: str, challenge: str) -> bool:
    """RFC 7636 S256: `BASE64URL(SHA256(verifier)) == challenge`."""
    if not 43 <= len(verifier) <= 128:
        return False
    hashed = hashlib.sha256(verifier.encode()).digest()
    expected = base64.urlsafe_b64encode(hashed).rstrip(b"=")
    return hmac.compare_digest(expected, challenge.encode())


async def too_many_requests(session: AsyncSession) -> bool:
    """Whether everyone's authorize requests this hour have reached the cap."""
    async with session.begin():
        recent = await session.scalar(
            select(func.count()).where(
                OAuthRequest.created_at > func.now() - timedelta(hours=1)
            )
        )
    return (recent or 0) >= REQUESTS_PER_HOUR


async def begin_request(
    session: AsyncSession,
    client: ClientMetadata,
    *,
    redirect_uri: str,
    code_challenge: str,
    state: str | None,
) -> tuple[uuid.UUID, str]:
    """Store a checked request; return its ID and the browser's binding."""
    binding, request_id = secrets.token_urlsafe(32), uuid.uuid4()
    async with session.begin():
        await session.execute(
            delete(OAuthRequest).where(
                OAuthRequest.expires_at < func.now() - PRUNE_AFTER
            )
        )
        session.add(
            OAuthRequest(
                id=request_id,
                client_id=client.client_id,
                client_name=client.client_name,
                client_host=client.host,
                redirect_uri=redirect_uri,
                loopback=client.loopback,
                code_challenge=code_challenge,
                state=state,
                binding_digest=digest(binding),
                expires_at=func.now() + REQUEST_LIFETIME,
            )
        )
    return request_id, binding


async def _bound(
    session: AsyncSession, user: User, request_id: uuid.UUID, binding: str | None
) -> OAuthRequest:
    """The request, if this browser started it and nobody else answered it."""
    row = await session.scalar(
        select(OAuthRequest)
        .where(OAuthRequest.id == request_id)
        .execution_options(populate_existing=True)
    )
    if row is None:
        raise HTTPException(404, "There is no such request. Start again in the app.")
    if (
        not binding
        or not hmac.compare_digest(digest(binding), row.binding_digest)
        or row.user_id not in (None, user.id)
    ):
        raise HTTPException(403, "Open this page in the browser that started it.")
    return row


def _check_open(row: OAuthRequest) -> None:
    if row.status != "pending":
        raise HTTPException(409, "This request was already answered.")
    if row.expires_at <= datetime.now(UTC):
        raise HTTPException(410, "This request has expired. Start again in the app.")


async def read_request(
    session: AsyncSession, user: User, request_id: uuid.UUID, binding: str | None
) -> OAuthRequest:
    """A request still waiting for the person's answer."""
    async with session.begin():
        row = await _bound(session, user, request_id, binding)
    _check_open(row)
    return row


def _back(row: OAuthRequest, config: Settings, **params: str) -> str:
    """The app's redirect URI with `params`, `state` as it came, and `iss`."""
    if row.state is not None:
        params["state"] = row.state
    query = urlencode({**params, "iss": issuer(config)})
    separator = "&" if "?" in row.redirect_uri else "?"
    return f"{row.redirect_uri}{separator}{query}"


async def _answer(
    session: AsyncSession, user: User, request_id: uuid.UUID, **values
) -> OAuthRequest:
    """Answer a pending request once: the first answer wins."""
    row = await session.scalar(
        update(OAuthRequest)
        .where(
            OAuthRequest.id == request_id,
            OAuthRequest.status == "pending",
            OAuthRequest.expires_at > func.now(),
        )
        .values(user_id=user.id, answered_at=func.now(), **values)
        .returning(OAuthRequest)
        .execution_options(populate_existing=True)
    )
    if row is None:
        # Another answer won since `_bound` read it, or it expired just now.
        raise HTTPException(409, "This request was already answered.")
    return row


async def approve(
    session: AsyncSession,
    user: User,
    request_id: uuid.UUID,
    binding: str | None,
    name: str,
    config: Settings,
) -> str:
    """Approve the connection as `name`; return where the browser goes."""
    code = secrets.token_urlsafe(32)
    async with session.begin():
        _check_open(await _bound(session, user, request_id, binding))
        # One approval at a time per person, so the count below holds.
        await session.execute(
            select(User.id).where(User.id == user.id).with_for_update()
        )
        approvals = await session.scalar(
            select(func.count()).where(
                OAuthRequest.user_id == user.id,
                OAuthRequest.status == "approved",
                OAuthRequest.answered_at > func.now() - timedelta(hours=1),
            )
        )
        if (approvals or 0) >= APPROVALS_PER_HOUR:
            raise HTTPException(
                429, f"At most {APPROVALS_PER_HOUR} apps an hour. Try again later."
            )
        row = await _answer(
            session,
            user,
            request_id,
            status="approved",
            name=name,
            code_digest=digest(code),
            code_expires_at=func.now() + CODE_LIFETIME,
        )
    return _back(row, config, code=code)


async def deny(
    session: AsyncSession,
    user: User,
    request_id: uuid.UUID,
    binding: str | None,
    config: Settings,
) -> str:
    """Deny; return the app's redirect with `error=access_denied`."""
    async with session.begin():
        _check_open(await _bound(session, user, request_id, binding))
        row = await _answer(session, user, request_id, status="denied")
    return _back(row, config, error="access_denied")


async def _revoke(session: AsyncSession, *where) -> None:
    await session.execute(
        update(ApiKey)
        .where(ApiKey.revoked_at.is_(None), *where)
        .values(revoked_at=func.now())
    )


async def redeem_code(
    session: AsyncSession,
    *,
    code: str,
    client_id: str,
    redirect_uri: str,
    code_verifier: str,
    config: Settings,
) -> TokenSet:
    """Redeem a code, once, for a new connection's tokens."""
    if not code:
        raise OAuthError("invalid_request", "A code is required.")
    tokens = _new_tokens()
    # Refusals commit too: the code stays spent, and a replay stays revoked.
    async with session.begin():
        grant = await session.scalar(
            update(OAuthRequest)
            .where(
                OAuthRequest.code_digest == digest(code),
                OAuthRequest.code_used_at.is_(None),
                OAuthRequest.code_expires_at > func.now(),
            )
            .values(code_used_at=func.now())
            .returning(OAuthRequest)
        )
        redeemed = False
        if grant is None:
            await _revoke(
                session,
                ApiKey.id.in_(
                    select(OAuthRequest.api_key_id).where(
                        OAuthRequest.code_digest == digest(code),
                        OAuthRequest.code_used_at < func.now() - RACE_WINDOW,
                        OAuthRequest.api_key_id.is_not(None),
                    )
                ),
            )
        elif (
            grant.client_id == client_id
            and grant.redirect_uri == redirect_uri
            and pkce_matches(code_verifier, grant.code_challenge)
        ):
            email = await session.scalar(
                select(User.email).where(User.id == grant.user_id)
            )
            if config.email_allowed(email):
                key = ApiKey(
                    user_id=grant.user_id,
                    name=grant.name,
                    key_digest=digest(tokens.access_token),
                    hint=tokens.access_token[-4:],
                    client_id=grant.client_id,
                    client_host=grant.client_host,
                    expires_at=func.now() + ACCESS_TOKEN_LIFETIME,
                    refresh_digest=digest(tokens.refresh_token),
                    refresh_expires_at=func.now() + REFRESH_TOKEN_LIFETIME,
                )
                session.add(key)
                await session.flush()
                grant.api_key_id = key.id
                redeemed = True
    if not redeemed:
        raise _invalid_grant()
    return tokens


async def refresh(
    session: AsyncSession, *, refresh_token: str, client_id: str, config: Settings
) -> TokenSet:
    """Rotate a connection's tokens; a replaced refresh token revokes it."""
    if not refresh_token:
        raise OAuthError("invalid_request", "A refresh token is required.")
    presented = digest(refresh_token)
    tokens = _new_tokens()
    rotated = None
    async with session.begin():
        email = await session.scalar(
            select(User.email)
            .join(ApiKey, ApiKey.user_id == User.id)
            .where(ApiKey.refresh_digest == presented)
        )
        if email is None:
            await _revoke(
                session,
                ApiKey.previous_refresh_digest == presented,
                # Rotated longer ago than RACE_WINDOW.
                ApiKey.expires_at < func.now() + ACCESS_TOKEN_LIFETIME - RACE_WINDOW,
            )
        elif config.email_allowed(email):
            # Conditional on the current token: of two at once, one rotates.
            rotated = await session.scalar(
                update(ApiKey)
                .where(
                    ApiKey.refresh_digest == presented,
                    ApiKey.client_id == client_id,
                    ApiKey.revoked_at.is_(None),
                    ApiKey.refresh_expires_at > func.now(),
                )
                .values(
                    key_digest=digest(tokens.access_token),
                    hint=tokens.access_token[-4:],
                    expires_at=func.now() + ACCESS_TOKEN_LIFETIME,
                    refresh_digest=digest(tokens.refresh_token),
                    previous_refresh_digest=presented,
                    refresh_expires_at=func.now() + REFRESH_TOKEN_LIFETIME,
                )
                .returning(ApiKey.id)
            )
    if rotated is None:
        raise _invalid_grant()
    return tokens
