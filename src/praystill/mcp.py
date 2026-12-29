"""Praystill's MCP server at /mcp: the tool catalog for outside agents.

Follows Koach's `mcp.py`: FastMCP, stateless Streamable HTTP with JSON
responses, `Cache-Control: no-store`, and no CORS. It only adapts the catalog
(`services/tools`), so every tool the companion has is an MCP tool too, under
the same rules:

- **Keys and connections.** Each request's Bearer token, an API key or the
  access token of an app connected through OAuth (`services/oauth`), is checked
  again, with its person and the sign-in allowlist. A 401 names the metadata an
  app starts OAuth from. A browser sending `Origin` is refused, so no web page
  can drive it.
- **Outside agents' own mode and privacy choice** apply (`audience
  "external"`): Read only refuses every write, and prayers stay private until
  the person allows outside agents to read them.
- **Errors** carry fixed codes and messages, never input values or SQL.

fastmcp takes long to import and a deploy gives the Box seconds to open its
port, so `LazyMCP` builds the server on the first /mcp request.
"""

import asyncio
import contextvars
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

from starlette.types import ASGIApp, Receive, Scope, Send

PATH = "/mcp"

INSTRUCTIONS = """\
Praystill is the person's app for lectio divina, contemplative prayer with \
one word, and the daily examen. These tools read and change it for the person \
who connected you: the Berean Standard Bible, passages ready to pray, and \
their saved prayers.

- Quote scripture from these tools (BSB) with its reference.
- Make only the changes the person asked for, and say what you changed.
- read_profile says your mode. In Read only every change is refused with \
read_only; the person can change it in Praystill's Settings.
- Prayers are private until the person lets outside agents read them: \
list_prayers is refused with prayers_private, and read_profile leaves out what \
they kept. Do not press them to change it.
- record_passage spends a cent or two of the person's own OpenRouter credit. \
Use it only when they ask.
"""


def create_mcp_app(settings_factory, openrouter_factory) -> Any:
    """The Streamable HTTP app for /mcp. Imports fastmcp, so call it lazily."""
    from fastmcp import FastMCP
    from fastmcp.exceptions import ToolError, ValidationError
    from fastmcp.server.auth import AccessToken, TokenVerifier
    from fastmcp.server.dependencies import get_access_token
    from fastmcp.server.middleware import Middleware
    from fastmcp.tools import Tool, ToolResult
    from mcp.types import ToolAnnotations

    from praystill import db
    from praystill.services.api_keys import authenticate
    from praystill.services.tools import (
        CATALOG,
        ToolContext,
        ToolRefusedError,
        call_tool,
    )

    class KeyVerifier(TokenVerifier):
        async def verify_token(self, token: str) -> AccessToken | None:
            try:
                async with db.async_session() as session:
                    found = await authenticate(session, token, settings_factory())
            except Exception:
                return None  # never echo the cause
            if found is None:
                return None
            key, user = found
            return AccessToken(
                token=token,
                client_id=str(key.id),
                scopes=[],
                claims={"user_id": user.id},
            )

    class SanitizeArguments(Middleware):
        async def on_call_tool(self, context, call_next):
            if context.message.name not in CATALOG:
                raise ToolError("unknown_tool: There is no such tool. List the tools.")
            try:
                return await call_next(context)
            except ValidationError:
                raise ToolError(
                    "validation_failed: The arguments do not fit the tool."
                ) from None

    class CatalogMCPTool(Tool):
        async def run(self, arguments: dict[str, Any]) -> ToolResult:
            token = get_access_token()
            if token is None:
                raise ToolError("invalid_key: Connect to Praystill again.")
            ctx = ToolContext(
                int(token.claims["user_id"]),
                "external",
                settings_factory(),
                openrouter_factory(),
            )
            try:
                result = await call_tool(ctx, self.name, dict(arguments))
            except ToolRefusedError as refused:
                raise ToolError(f"{refused.code}: {refused.message}") from None
            except Exception:
                raise ToolError(
                    "failed: Praystill could not do that. Try again."
                ) from None
            # MCP's structured content is an object.
            return ToolResult(
                structured_content=result
                if isinstance(result, dict)
                else {"items": result}
            )

    server = FastMCP(
        "Praystill",
        auth=KeyVerifier(),
        mask_error_details=True,
        middleware=[SanitizeArguments()],
        instructions=INSTRUCTIONS,
    )
    for spec in CATALOG.values():
        schema = spec.input.model_json_schema()
        server.add_tool(
            CatalogMCPTool(
                name=spec.name,
                description=spec.description,
                parameters={**schema, "type": "object", "additionalProperties": False},
                annotations=ToolAnnotations(
                    read_only_hint=not spec.writes,
                    destructive_hint=False,
                    idempotent_hint=True,
                    open_world_hint=False,
                ),
            )
        )
    # MountMCP refuses any Origin, so no browser (and no DNS rebinding) gets
    # here; FastMCP's Host guard would refuse the Box's proxied Host instead.
    return server.http_app(
        path=PATH,
        stateless_http=True,
        json_response=True,
        host_origin_protection=False,
    )


class LazyMCP:
    """Builds the MCP app on the first /mcp request and runs it until shutdown."""

    def __init__(self, settings_factory, openrouter_factory) -> None:
        self.factories = (settings_factory, openrouter_factory)
        self._ready: asyncio.Future | None = None
        self._runner: asyncio.Task | None = None
        self._stop: asyncio.Event | None = None

    @asynccontextmanager
    async def serving(self) -> AsyncGenerator[None]:
        if self._stop is not None:  # already serving, as in a nested lifespan
            yield
            return
        self._stop = stop = asyncio.Event()
        try:
            yield
        finally:
            stop.set()
            if self._runner is not None:
                await asyncio.gather(self._runner, return_exceptions=True)
            self._ready = self._runner = self._stop = None

    async def app(self) -> ASGIApp:
        if self._stop is None:
            raise RuntimeError("The MCP app runs only within the app's lifespan.")
        if self._ready is not None and self._runner is not None and self._runner.done():
            self._ready = None  # a failed build, or a stopped server, is rebuilt
        if self._ready is None:
            self._ready = asyncio.get_running_loop().create_future()
            self._runner = asyncio.create_task(
                self._run(self._ready, self._stop), context=contextvars.Context()
            )
        # Shielded: a cancelled first request must not fail the ones after it.
        return await asyncio.shield(self._ready)

    async def _run(self, ready: asyncio.Future, stop: asyncio.Event) -> None:
        try:
            mcp = create_mcp_app(*self.factories)
            async with mcp.router.lifespan_context(mcp):
                ready.set_result(mcp)
                await stop.wait()
        except Exception as error:
            if ready.done():
                raise
            ready.set_exception(error)
        finally:
            if not ready.done():
                ready.cancel()


async def _respond(send: Send, status: int, body: bytes) -> None:
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [
                (b"content-type", b"application/json"),
                (b"cache-control", b"no-store"),
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})


class MountMCP:
    """ASGI middleware sending exactly /mcp to the MCP app, before any route:
    away from the SPA fallback, refusing browsers, every response no-store."""

    def __init__(self, app: ASGIApp, mcp: LazyMCP, settings_factory) -> None:
        self.app, self.mcp, self.settings_factory = app, mcp, settings_factory

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["path"] not in (PATH, PATH + "/"):
            await self.app(scope, receive, send)
            return
        headers = {k.lower(): v for k, v in scope["headers"]}
        if b"origin" in headers:
            await _respond(
                send, 403, b'{"detail":"Praystill\'s MCP server is for agents."}'
            )
            return

        async def no_store(message) -> None:
            if message["type"] == "http.response.start":
                message = dict(message)
                kept = [
                    (k, v)
                    for k, v in message.get("headers", [])
                    if k.lower() not in (b"cache-control", b"www-authenticate")
                ]
                kept.append((b"cache-control", b"no-store"))
                if message["status"] == 401:
                    origin = self.settings_factory().browser_origin.rstrip("/")
                    challenge = (
                        f'Bearer realm="praystill", resource_metadata="{origin}'
                        '/.well-known/oauth-protected-resource/mcp", scope="mcp"'
                    )
                    if b"authorization" in headers:
                        challenge += ', error="invalid_token"'
                    kept.append((b"www-authenticate", challenge.encode()))
                message["headers"] = kept
            await send(message)

        await (await self.mcp.app())({**scope, "path": PATH}, receive, no_store)
