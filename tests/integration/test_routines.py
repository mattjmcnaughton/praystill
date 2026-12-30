"""Routines, against a real database: the starters, editing, and whose they are."""

import asyncio
import os
import subprocess
import sys

import pytest
from sqlalchemy import text

from praystill import db
from tests.integration.read_cost import counted_get
from tests.integration.test_prayer import world  # noqa: F401  (a fixture)


def sql(statement: str) -> None:
    async def run() -> None:
        async with db.async_session() as session, session.begin():
            await session.execute(text(statement))

    asyncio.run(run())


@pytest.fixture(autouse=True)
def nobody_yet(database: str):
    """Each test signs its people in for the first time."""
    sql("DELETE FROM app_user WHERE subject IN ('auth0|author', 'auth0|shouty')")


def test_everyone_starts_with_three_routines_they_can_change(world):  # noqa: F811
    _, sign_in, _ = world
    author, second = sign_in("author"), sign_in("shouty")

    routines = author.get("/api/me").json()["routines"]
    assert [(r["name"], r["part"], r["off"]) for r in routines] == [
        ("Morning", "morning", False),
        ("Midday", "midday", False),
        ("Night", "night", False),
    ]
    assert [s["practice"] for s in routines[1]["steps"]] == ["read", "word"]
    assert routines[1]["steps"][1] == {
        "practice": "word",
        "minutes": 5,
        "word": "Jesus",
    }

    midday = routines[1]
    turned_off = author.put(
        f"/api/routines/{midday['id']}",
        json={**midday, "off": True, "skipped_on": "2030-03-04"},  # fixed-date: ok
    )
    assert turned_off.status_code == 200, turned_off.text
    assert turned_off.json()["off"] is True
    assert turned_off.json()["skipped_on"] == "2030-03-04"  # fixed-date: ok

    made = author.post(
        "/api/routines",
        json={
            "name": "  Afternoon ",
            "steps": [
                {"practice": "lectio", "passage": "choose", "minutes": 15},
                {"practice": "examen", "pace": "own"},
                {"practice": "word", "minutes": 1, "word": "yes"},
            ],
        },
    )
    assert made.status_code == 200, made.text
    assert made.json()["name"] == "Afternoon"
    assert made.json()["part"] == "any"
    assert made.json()["steps"][1] == {
        "practice": "examen",
        "pace": "own",
        "stretches": False,
        "minutes": 10,
    }
    assert made.json()["steps"][2]["minutes"] == 1

    assert author.delete(f"/api/routines/{routines[0]['id']}").status_code == 200
    names = [(r["name"], r["off"]) for r in author.get("/api/me").json()["routines"]]
    assert names == [("Midday", True), ("Night", False), ("Afternoon", False)]

    # Another person's routines are their own, and stay out of reach.
    theirs = second.get("/api/me").json()["routines"]
    assert [r["name"] for r in theirs] == ["Morning", "Midday", "Night"]
    assert second.put(f"/api/routines/{midday['id']}", json=midday).status_code == 404
    second.delete(f"/api/routines/{midday['id']}")
    assert len(author.get("/api/me").json()["routines"]) == 3


def test_a_step_must_be_a_practice_with_its_own_settings(world):  # noqa: F811
    _, sign_in, _ = world
    author = sign_in("author")
    for steps in (
        [{"practice": "word", "minutes": 7}],
        [{"practice": "sing"}],
        [{"practice": "lectio", "passage": "everything"}],
        [{"practice": "read"}] * 9,
    ):
        reply = author.post("/api/routines", json={"name": "Try", "steps": steps})
        assert reply.status_code == 422, steps
    assert author.post("/api/routines", json={"name": " "}).status_code == 422


def test_routines_cost_the_opening_screen_one_statement(world):  # noqa: F811
    _, sign_in, _ = world
    author = sign_in("author")
    _, few = counted_get(author, "/api/me")
    for n in range(6):
        author.post("/api/routines", json={"name": f"Extra {n}"})
    body, more = counted_get(author, "/api/me")
    assert len(body["routines"]) == 9
    assert more == few


def test_the_migration_gives_people_already_here_the_starters(world, database):  # noqa: F811
    _, sign_in, _ = world
    sign_in("author")

    def alembic(*args: str) -> None:
        subprocess.run(
            [sys.executable, "-m", "alembic", *args],
            check=True,
            env={**os.environ, "DATABASE_URL": database},
        )

    alembic("downgrade", "0006")
    alembic("upgrade", "head")

    async def names() -> list[str]:
        async with db.async_session() as session:
            rows = await session.execute(
                text(
                    "SELECT r.name FROM routine r JOIN app_user u ON u.id = r.user_id "
                    "WHERE u.subject = 'auth0|author' ORDER BY r.id"
                )
            )
            return [row[0] for row in rows]

    assert asyncio.run(names()) == ["Morning", "Midday", "Night"]
