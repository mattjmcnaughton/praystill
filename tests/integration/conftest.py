"""Integration tests run against a real database, migrated to head.

Point TEST_DATABASE_URL at a scratch Postgres database; CI starts one. Locally,
`docker compose up -d` and create a `praystill_test` database in it.
Tests that use the ``database`` fixture skip when TEST_DATABASE_URL is unset.
"""

import os
import subprocess
import sys

import pytest
from sqlalchemy import NullPool
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from praystill import db


@pytest.fixture(scope="session")
def database(tmp_path_factory: pytest.TempPathFactory) -> str:
    """Migrate the test database and point the app's sessions at it."""
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("set TEST_DATABASE_URL to run database tests")
    subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        check=True,
        env={**os.environ, "DATABASE_URL": url},
    )
    # TestClient may run each request on its own event loop, so keep no
    # pooled connections between them.
    engine = create_async_engine(url, poolclass=NullPool, hide_parameters=True)
    db.engine = engine
    db.async_session = async_sessionmaker(
        engine, class_=AsyncSession, expire_on_commit=False
    )
    return url
