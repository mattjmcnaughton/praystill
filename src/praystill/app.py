"""FastAPI application factory."""

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI

from praystill.config import Settings, settings
from praystill.logging import configure_logging
from praystill.mcp import LazyMCP, MountMCP
from praystill.oidc import OIDCProvider
from praystill.routers import (
    agent,
    auth,
    health,
    oauth,
    prayer,
    reading,
    reminders,
    routines,
)
from praystill.services import conversation
from praystill.services import reminders as reminder_service
from praystill.services.openrouter import OpenRouter
from praystill.web.serve import mount_frontend


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan handler."""
    configure_logging()
    # Reminders tick every 5 minutes, touching the database only when one is due.
    ticking = asyncio.create_task(reminder_service.run(app.state.settings))
    async with app.state.mcp.serving():
        try:
            yield
        finally:
            ticking.cancel()
            await conversation.shutdown()


def create_app(
    config: Settings = settings, oidc_provider=None, openrouter=None
) -> FastAPI:
    """Create and configure the FastAPI application."""
    # The API docs describe every route; a public deployment does not serve them.
    docs = not config.is_production
    app = FastAPI(
        title="praystill",
        description=(
            "A prayer app for lectio divina, contemplative prayer and the examen"
        ),
        version="0.1.0",
        lifespan=lifespan,
        docs_url="/docs" if docs else None,
        redoc_url=None,
        openapi_url="/openapi.json" if docs else None,
    )
    app.state.settings = config
    app.state.oidc_provider = oidc_provider or OIDCProvider(config)
    app.state.openrouter = openrouter or OpenRouter(config)

    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(prayer.router)
    app.include_router(reading.router)
    app.include_router(reminders.router)
    app.include_router(routines.router)
    app.include_router(agent.router)
    app.include_router(oauth.protocol)
    app.include_router(oauth.consent)
    app.state.mcp = LazyMCP(lambda: app.state.settings, lambda: app.state.openrouter)
    app.add_middleware(
        MountMCP, mcp=app.state.mcp, settings_factory=lambda: app.state.settings
    )

    # Mount frontend static files (only serves if dist/ exists)
    mount_frontend(app)

    return app


app = create_app()
