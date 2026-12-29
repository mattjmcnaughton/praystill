"""Reading place, highlights and memorizing, against a real database.

An invented book stands in for the Bible: verses of known lengths, so a
selection splits into known parts. The clock is pinned, and moved to stand in
for the days between reviews.
"""

import asyncio
import json
from datetime import timedelta

import pytest
from sqlalchemy import text

from praystill import db
from tests.conftest import FIXED_NOW
from tests.integration.test_prayer import world  # noqa: F401  (a fixture)

# Verses 1–3 are short, 4 is long enough to be a part alone, 5–6 are short.
WORDS = {1: 8, 2: 8, 3: 8, 4: 70, 5: 8, 6: 8}


def lines(verse: int) -> list[dict]:
    words = [f"word{verse}x{i}" for i in range(WORDS[verse])]
    return [{"text": " ".join(words) + ".", "indent": False}]


@pytest.fixture(autouse=True)
def invented_book(database: str):
    async def seed() -> None:
        async with db.async_session() as session, session.begin():
            for statement in (
                "DELETE FROM memory_item WHERE user_id IN (SELECT id FROM app_user)",
                "DELETE FROM highlight WHERE book_code = 'MEM'",
                "DELETE FROM reading_place WHERE book_code = 'MEM'",
                "DELETE FROM passage WHERE book_code = 'MEM'",
                "DELETE FROM bible_verse WHERE book_code = 'MEM'",
                "DELETE FROM bible_book WHERE code = 'MEM'",
            ):
                await session.execute(text(statement))
            await session.execute(
                text("INSERT INTO bible_book VALUES ('MEM', 'Ode', 'Odes', 901, 1)")
            )
            for verse in WORDS:
                await session.execute(
                    text(
                        "INSERT INTO bible_verse (book_code, chapter, verse, lines) "
                        "VALUES ('MEM', 1, :v, CAST(:l AS jsonb))"
                    ),
                    {"v": verse, "l": json.dumps(lines(verse))},
                )

    asyncio.run(seed())


def day(n: int = 0) -> str:
    return (FIXED_NOW + timedelta(days=n)).date().isoformat()


def review(client, item: int, result: str, on: int, key: str | None = None) -> dict:
    headers = {"Idempotency-Key": key} if key else {}
    reply = client.post(
        f"/api/memory/{item}/reviews",
        json={"result": result, "today": day(on)},
        headers=headers,
    )
    assert reply.status_code == 200, reply.text
    return reply.json()


def test_a_long_passage_is_learned_in_parts_on_the_schedule(world, frozen_clock):  # noqa: F811
    _, sign_in, _ = world
    author, second = sign_in("author"), sign_in("shouty")

    queued = author.post(
        "/api/memory",
        json={"book": "MEM", "chapter": 1, "first": 1, "last": 6, "today": day()},
    )
    assert queued.status_code == 200, queued.text
    parts = queued.json()["cards"]
    assert [p["reference"] for p in parts] == ["Ode 1:1–3", "Ode 1:4", "Ode 1:5–6"]
    assert [p["due_on"] for p in parts] == [day(), None, None]
    assert parts[0]["phrases"][0]["text"].startswith("word1x0")

    # Queueing the same verses again changes nothing.
    again = author.post(
        "/api/memory",
        json={"book": "MEM", "chapter": 1, "first": 1, "last": 6, "today": day()},
    )
    assert [c["id"] for c in again.json()["cards"]] == [p["id"] for p in parts]

    first = parts[0]["id"]
    due = author.get(f"/api/memory?today={day()}").json()["due"]
    assert [c["id"] for c in due] == [first]
    assert author.get(f"/api/me?today={day()}").json()["memory_due"] == 1

    # Learned today: no pane, back tomorrow, and a retry is not a second review.
    learned = review(author, first, "good", 0, key="k-learn")
    assert (learned["step"], learned["due_on"]) == (0, day(1))
    assert review(author, first, "good", 0, key="k-learn")["reviews"] == 1
    assert author.get(f"/api/memory?today={day()}").json()["due"] == []

    frozen_clock.move_to(FIXED_NOW + timedelta(days=1))
    assert review(author, first, "good", 1)["due_on"] == day(4)  # one pane: 3 days
    # The second part still waits for the first to light two panes.
    listed = author.get(f"/api/memory?today={day(1)}").json()["items"]
    assert [i["due_on"] for i in listed][1:] == [None, None]

    frozen_clock.move_to(FIXED_NOW + timedelta(days=4))
    two = review(author, first, "good", 4)
    assert (two["step"], two["due_on"]) == (2, day(11))
    now = author.get(f"/api/memory?today={day(4)}").json()
    assert [c["reference"] for c in now["due"]] == ["Ode 1:4"]

    # A slip at two panes keeps the step for another week.
    frozen_clock.move_to(FIXED_NOW + timedelta(days=11))
    slip = review(author, first, "nearly", 11)
    assert (slip["step"], slip["due_on"]) == (2, day(18))

    # Another person neither sees nor reviews it.
    assert second.get(f"/api/memory?today={day(11)}").json()["items"] == []
    assert (
        second.post(
            f"/api/memory/{first}/reviews", json={"result": "good", "today": day(11)}
        ).status_code
        == 404
    )


def test_one_new_passage_starts_each_day(world, frozen_clock):  # noqa: F811
    _, sign_in, _ = world
    author = sign_in("author")
    for verse in (1, 5):
        assert (
            author.post(
                "/api/memory",
                json={
                    "book": "MEM",
                    "chapter": 1,
                    "first": verse,
                    "last": verse,
                    "today": day(),
                },
            ).status_code
            == 200
        )
    due = author.get(f"/api/memory?today={day()}").json()["due"]
    assert [c["reference"] for c in due] == ["Ode 1:1"]
    review(author, due[0]["id"], "good", 0)
    # One began today, so the other waits for tomorrow.
    assert author.get(f"/api/memory?today={day()}").json()["due"] == []
    frozen_clock.move_to(FIXED_NOW + timedelta(days=1))
    due = author.get(f"/api/memory?today={day(1)}").json()["due"]
    assert [c["reference"] for c in due] == ["Ode 1:5", "Ode 1:1"]

    # Stopping one removes it; a date far from the server's is refused.
    assert author.delete(f"/api/memory/{due[0]['id']}").status_code == 200
    assert len(author.get(f"/api/memory?today={day(1)}").json()["items"]) == 1
    assert author.get(f"/api/memory?today={day(5)}").status_code == 422


def test_reading_place_and_highlights_are_each_persons_own(world, frozen_clock):  # noqa: F811
    _, sign_in, _ = world
    author, second = sign_in("author"), sign_in("shouty")
    assert author.get("/api/me").json()["reading"] is None

    kept = author.put("/api/reading", json={"book": "mem", "chapter": 1, "verse": 4})
    assert kept.json()["reference"] == "Ode 1:4"
    place = {"book": "MEM", "chapter": 1, "verse": 5}
    assert author.put("/api/reading", json=place).status_code == 200
    assert author.get("/api/me").json()["reading"]["reference"] == "Ode 1:5"
    place["verse"] = 9
    assert author.put("/api/reading", json=place).status_code == 404

    path = "/api/books/MEM/chapters/1/highlights"
    assert author.put(path, json={"verses": [2, 3], "on": True}).json() == [2, 3]
    assert author.put(path, json={"verses": [3], "on": True}).json() == [2, 3]
    assert author.put(path, json={"verses": [2], "on": False}).json() == [3]
    assert author.put(path, json={"verses": [8], "on": True}).status_code == 404
    listed = author.get("/api/highlights").json()
    assert [(h["reference"], h["text"][:7]) for h in listed] == [("Ode 1:3", "word3x0")]

    assert second.get(path).json() == []
    assert second.get("/api/me").json()["reading"] is None
