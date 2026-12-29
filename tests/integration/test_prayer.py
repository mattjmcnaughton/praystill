"""Recording passages once, saving prayers and keys, against a real database.

OpenRouter is faked: it returns a synthetic take, one tone per phrase with
silence between, and word times that are deliberately half a second late, as
real voices sometimes are. A small invented book stands in for the Bible.
"""

import array
import asyncio
import base64
import json
import re
import subprocess
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy import text

from praystill import db
from praystill.app import create_app
from praystill.config import Settings
from praystill.services import library
from praystill.services.openrouter import OpenRouter
from tests.integration.test_auth import ISSUER, ORIGIN, FakeOIDC

GOOD_KEY = "sk-or-v1-good-0001"
TONE, GAP = 1.0, 0.5  # seconds in the fake take, before slowing to 90%
VERSES = {
    1: [
        {"text": "The river is wide and slow,", "indent": False},
        {"text": "the lamps are lit along it.", "indent": True},
    ],
    2: [
        {"text": "Rest here a while;", "indent": False},
        {"text": "the bread is warm.", "indent": True},
    ],
}


def synthetic_take(phrases: int) -> bytes:
    """An MP3 with one tone per phrase and silence between."""
    rate = 24000
    pcm = bytearray()
    for i in range(phrases):
        tone = subprocess.run(
            ["ffmpeg", "-v", "error", "-f", "lavfi", "-i"]
            + [f"sine=frequency=220:duration={TONE}:sample_rate={rate}"]
            + ["-f", "s16le", "-ac", "1", "-"],
            capture_output=True,
            check=True,
        ).stdout
        pcm += tone
        if i < phrases - 1:
            pcm += bytes(int(GAP * rate) * 2)
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "s16le", "-ac", "1", "-ar", str(rate)]
        + ["-i", "-", "-f", "mp3", "-"],
        input=bytes(pcm),
        capture_output=True,
        check=True,
    ).stdout


def decoded(path: Path) -> array.array:
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-f", "s16le", "-ac", "1"]
        + ["-ar", "24000", "-"],
        capture_output=True,
        check=True,
    ).stdout
    samples = array.array("h")
    samples.frombytes(raw)
    return samples


def loudness(samples: array.array, at: float, around: float = 0.03) -> float:
    """RMS of the samples within ``around`` seconds of ``at``."""
    chunk = samples[int((at - around) * 24000) : int((at + around) * 24000)]
    return (sum(s * s for s in chunk) / len(chunk)) ** 0.5


class FakeOpenRouter:
    """Counts speech requests and fails with ``status`` while it is set."""

    def __init__(self) -> None:
        self.spoken: list[dict] = []
        self.status = 200

    def handle(self, request: httpx.Request) -> httpx.Response:
        key = request.headers["authorization"].removeprefix("Bearer ")
        if request.url.path.endswith("/key"):
            return httpx.Response(200 if key == GOOD_KEY else 401, json={})
        if self.status != 200:
            return httpx.Response(self.status, json={})
        body = json.loads(request.content)
        self.spoken.append(body)
        # One tone per phrase: phrases end in " ..." (which says nothing) or
        # at the end of a sentence.
        phrases = re.split(r" \.\.\. |(?<=[.?!]) ", body["input"])
        timed = []
        for n, phrase in enumerate(phrases):
            words = phrase.split()
            step = TONE / len(words)
            for i, w in enumerate(words):
                start = n * (TONE + GAP) + i * step + 0.5  # half a second late
                timed.append({"text": w, "start": start, "end": start + step})
        audio = synthetic_take(len(phrases))
        return httpx.Response(
            200, json={"audio": base64.b64encode(audio).decode(), "words": timed}
        )


@pytest.fixture
def world(database: str, tmp_path: Path):
    """An app with a fake OpenRouter and the invented book, and a sign-in helper."""
    fake = FakeOpenRouter()
    config = Settings(
        browser_origin=ORIGIN,
        browser_csrf_secret="x" * 32,
        oidc_issuer=ISSUER,
        oidc_client_id="client",
        oidc_allowed_emails=["author@example.com", "second@example.com"],
        data_dir=str(tmp_path),
        model_key_encryption_key=Fernet.generate_key().decode(),
    )
    app = create_app(
        config,
        oidc_provider=FakeOIDC(),
        openrouter=OpenRouter(config, transport=httpx.MockTransport(fake.handle)),
    )

    def sign_in(code: str) -> TestClient:
        client = TestClient(app, base_url=ORIGIN, follow_redirects=False)
        login = client.get("/api/auth/login")
        state = parse_qs(urlsplit(login.headers["location"]).query)["state"][0]
        assert client.get(f"/api/auth/callback?state={state}&code={code}").is_redirect
        csrf = client.get("/api/auth/session").json()["csrf_token"]
        client.headers.update({"origin": ORIGIN, "x-csrf-token": csrf})
        return client

    return fake, sign_in, tmp_path


@pytest.fixture(autouse=True)
def invented_book(database: str):
    """A fresh copy of the invented book, and no passages or prayers from
    earlier tests."""

    async def seed() -> None:
        async with db.async_session() as session, session.begin():
            for statement in (
                "TRUNCATE prayer_session, recording, passage RESTART IDENTITY CASCADE",
                "DELETE FROM bible_verse WHERE book_code = 'TST'",
                "DELETE FROM bible_book WHERE code = 'TST'",
                "UPDATE app_user SET voice = 'female', model_key_ciphertext = NULL,"
                " model_key_hint = NULL",
            ):
                await session.execute(text(statement))
            await session.execute(
                text("INSERT INTO bible_book VALUES ('TST', 'Song', 'Songs', 900, 3)")
            )
            for verse, lines in VERSES.items():
                await session.execute(
                    text(
                        "INSERT INTO bible_verse (book_code, chapter, verse, lines) "
                        "VALUES ('TST', 1, :v, CAST(:l AS jsonb))"
                    ),
                    {"v": verse, "l": json.dumps(lines)},
                )

    asyncio.run(seed())


def choose(client: TestClient, first: int = 1, last: int = 2) -> dict:
    reply = client.post(
        "/api/passages",
        json={"book": "TST", "chapter": 1, "first": first, "last": last},
    )
    assert reply.status_code == 200, reply.text
    return reply.json()


def test_a_passage_is_recorded_once_and_shared_with_the_same_voice(world) -> None:
    fake, sign_in, data_dir = world
    author, second = sign_in("author"), sign_in("shouty")
    assert author.put("/api/me/model-key", json={"key": GOOD_KEY}).status_code == 200

    passage = choose(author)
    assert passage["reference"] == "Song 1"  # the whole chapter
    assert passage["recording"] is None
    recorded = author.post(f"/api/passages/{passage['id']}/recording").json()
    assert recorded["recording"]["status"] == "ready"

    # The second person, with no key, gets the same recording at no cost.
    again = second.post(f"/api/passages/{passage['id']}/recording")
    assert again.status_code == 200
    assert again.json()["recording"]["id"] == recorded["recording"]["id"]
    assert len(fake.spoken) == 1
    assert fake.spoken[0]["voice"] == "sarah"
    assert fake.spoken[0]["provider"]["zdr"] is True

    audio = second.get(recorded["recording"]["audio_url"])
    assert audio.status_code == 200
    assert audio.headers["content-type"] == "audio/mpeg"
    assert len(list((data_dir / "recordings").iterdir())) == 1

    # Each phrase ends in a real silence of the stored file, not where the
    # late word times said; the take is slowed to 90%.
    times = recorded["recording"]["phrase_times"]
    assert len(times) == 4
    samples = decoded(
        data_dir / "recordings" / next((data_dir / "recordings").iterdir()).name
    )
    for phrase in times[1:]:
        assert loudness(samples, phrase["at"]) < 50
    assert times[-1]["at"] + times[-1]["dur"] == pytest.approx(
        recorded["recording"]["duration"]
    )


def test_another_voice_is_another_recording_and_needs_a_key(world) -> None:
    fake, sign_in, _ = world
    author, second = sign_in("author"), sign_in("shouty")
    author.put("/api/me/model-key", json={"key": GOOD_KEY})
    passage = choose(author, 1, 1)
    author.post(f"/api/passages/{passage['id']}/recording")

    assert second.put("/api/me/voice", json={"voice": "male"}).status_code == 200
    assert choose(second, 1, 1)["recording"] is None
    refused = second.post(f"/api/passages/{passage['id']}/recording")
    assert refused.status_code == 409
    assert "OpenRouter key" in refused.json()["detail"]
    assert len(fake.spoken) == 1


def test_a_failed_recording_leaves_nothing_and_can_be_retried(world) -> None:
    fake, sign_in, data_dir = world
    author = sign_in("author")
    author.put("/api/me/model-key", json={"key": GOOD_KEY})
    passage = choose(author)

    fake.status = 402
    failed = author.post(f"/api/passages/{passage['id']}/recording")
    assert failed.status_code == 409
    assert "credit" in failed.json()["detail"]
    assert author.get(f"/api/passages/{passage['id']}").json()["recording"] is None

    fake.status = 200
    retried = author.post(f"/api/passages/{passage['id']}/recording")
    assert retried.json()["recording"]["status"] == "ready"


def test_keys_are_checked_stored_encrypted_and_never_returned(world) -> None:
    _, sign_in, _ = world
    author = sign_in("author")
    assert (
        author.put("/api/me/model-key", json={"key": "sk-or-v1-bad"}).status_code == 422
    )
    assert author.put("/api/me/model-key", json={"key": "not-a-key"}).status_code == 422
    assert author.put("/api/me/model-key", json={"key": GOOD_KEY}).status_code == 200

    me = author.get("/api/me").json()
    assert me["model_key_hint"] == GOOD_KEY[-4:]
    assert GOOD_KEY not in json.dumps(me)

    async def stored() -> str:
        async with db.async_session() as session:
            return await session.scalar(
                text("SELECT model_key_ciphertext FROM app_user WHERE email ILIKE :e"),
                {"e": "author@example.com"},
            )

    assert GOOD_KEY not in asyncio.run(stored())
    assert author.delete("/api/me/model-key").status_code == 200
    assert author.get("/api/me").json()["model_key_hint"] is None


def test_a_prayer_is_saved_once_and_its_kept_phrase_shown(world) -> None:
    _, sign_in, _ = world
    author, second = sign_in("author"), sign_in("shouty")
    passage = choose(author)
    prayer = {
        "practice": "lectio",
        "passage_id": passage["id"],
        "kept_phrase": "the bread is warm.",
        "minutes": 10,
        "bell": "Bowl",
        "every": 2,
        "started_at": "2026-12-01T07:00:00Z",
        "ended_at": "2026-12-01T07:10:00Z",
        "completed": True,
    }
    key = {"Idempotency-Key": "c0ffee00-0000-4000-8000-000000000001"}
    first = author.post("/api/prayers", json=prayer, headers=key)
    retry = author.post("/api/prayers", json=prayer, headers=key)
    assert first.status_code == retry.status_code == 200
    assert first.json()["id"] == retry.json()["id"]
    assert first.json()["reference"] == "Song 1"

    word = {**prayer, "practice": "word", "word": "peace", "kept_phrase": None}
    word.pop("passage_id")
    word["ended_at"] = "2026-12-01T08:00:00Z"
    assert author.post("/api/prayers", json=word).status_code == 200

    listed = author.get("/api/prayers").json()
    assert [p["practice"] for p in listed] == ["word", "lectio"]
    me = author.get("/api/me").json()
    assert me["kept"]["phrase"] == "the bread is warm."
    assert me["last_passage"]["reference"] == "Song 1"

    # Prayers are private to the person who prayed them.
    assert second.get("/api/prayers").json() == []
    assert second.get("/api/me").json()["kept"] is None


def test_the_streak_counts_days_where_the_person_is(world, frozen_clock) -> None:
    # The clock reads Tuesday 2030-01-15, 7 am in New York.
    _, sign_in, _ = world
    author, second = sign_in("author"), sign_in("shouty")

    def pray(ended: str) -> None:
        end = datetime.fromisoformat(ended)
        prayer = {
            "practice": "examen",
            "minutes": 10,
            "bell": "Bowl",
            "every": 0,
            "started_at": (end - timedelta(minutes=10)).isoformat(),
            "ended_at": end.isoformat(),
            "completed": True,
        }
        assert author.post("/api/prayers", json=prayer).status_code == 200

    for ended in [
        "2029-12-24T12:00Z",
        "2029-12-26T12:00Z",
        "2029-12-28T12:00Z",
        "2029-12-31T12:00Z",
        "2030-01-02T12:00Z",
        "2030-01-04T12:00Z",
        "2030-01-06T12:00Z",
        # Twice on the 8th, and the last at 11:30 pm Sunday in New York.
        "2030-01-07T12:00Z",
        "2030-01-08T12:00Z",
        "2030-01-08T20:00Z",
        "2030-01-10T12:00Z",
        "2030-01-14T04:30Z",
        # 1:30 am Tuesday in New York: the examen of Monday evening.
        "2030-01-15T06:30Z",
    ]:
        pray(ended)

    new_york = author.get("/api/prayers/streak?tz=America/New_York").json()
    assert new_york == {
        "today": "2030-01-15",
        "days": ["2030-01-10", "2030-01-13", "2030-01-14"],
        "in_a_row": 2,  # Sunday and Monday; today is still to come
        "longest": 3,  # Jan 6 to 8
    }
    # In UTC the Sunday prayer falls on Monday and the late examen on Tuesday.
    utc = author.get("/api/prayers/streak?tz=UTC").json()
    assert utc["days"] == ["2030-01-10", "2030-01-14", "2030-01-15"]

    # A missed day ends the run but not the longest.
    frozen_clock.move_to("2030-01-17T13:00Z")
    late = author.get("/api/prayers/streak?tz=America/New_York").json()
    assert (late["in_a_row"], late["longest"]) == (0, 3)
    pray("2030-01-17T13:00Z")
    late = author.get("/api/prayers/streak?tz=America/New_York").json()
    assert (late["in_a_row"], late["longest"]) == (1, 3)

    assert second.get("/api/prayers/streak?tz=America/New_York").json()["days"] == []
    assert author.get("/api/prayers/streak?tz=Mars/Olympus").status_code == 422


def test_prayers_that_do_not_fit_their_practice_are_refused(world) -> None:
    _, sign_in, _ = world
    author = sign_in("author")
    base = {
        "minutes": 10,
        "bell": "Bowl",
        "every": 2,
        "started_at": "2026-12-01T07:00:00Z",
        "ended_at": "2026-12-01T07:10:00Z",
        "completed": True,
    }
    assert (
        author.post("/api/prayers", json={**base, "practice": "lectio"}).status_code
        == 422
    )
    backwards = {**base, "practice": "examen", "ended_at": "2026-12-01T06:00:00Z"}
    assert author.post("/api/prayers", json=backwards).status_code == 422


def test_choosing_verses_is_bounded_and_finds_the_same_passage(world) -> None:
    _, sign_in, _ = world
    author = sign_in("author")
    one = choose(author, 2, 2)
    assert one["reference"] == "Song 1:2"
    assert [p["text"] for p in one["phrases"]] == [
        "Rest here a while;",
        "the bread is warm.",
    ]
    assert choose(author, 2, 2)["id"] == one["id"]
    too_many = author.post(
        "/api/passages", json={"book": "TST", "chapter": 1, "first": 1, "last": 13}
    )
    assert too_many.status_code == 422
    missing = author.post(
        "/api/passages", json={"book": "TST", "chapter": 2, "first": 1, "last": 1}
    )
    assert missing.status_code == 404
    assert (
        author.post(
            "/api/passages", json={"book": "TST", "chapter": 1, "first": 1, "last": 1}
        ).status_code
        == 200
    )


def test_everything_needs_a_signed_in_person(world) -> None:
    _, sign_in, _ = world
    anon = TestClient(sign_in("author").app, base_url=ORIGIN)
    for path in ("/api/me", "/api/books", "/api/passages", "/api/prayers"):
        assert anon.get(path).status_code == 401


def test_guests_hear_only_recorded_starters(world, monkeypatch) -> None:
    """Anyone may pray a starter passage in the guest voice. What a person chose
    for themselves, and every write, stays behind sign-in."""
    _, sign_in, _ = world
    monkeypatch.setattr(library, "_starters", lambda: (("TST", 1, 1, 1),))
    author = sign_in("author")
    author.put("/api/me/model-key", json={"key": GOOD_KEY})
    anon = TestClient(author.app, base_url=ORIGIN)
    starter, chosen = choose(author, 1, 1), choose(author, 2, 2)
    assert anon.get("/api/guest/passages").json() == []

    def record(passage: dict) -> int:
        reply = author.post(f"/api/passages/{passage['id']}/recording")
        return reply.json()["recording"]["id"]

    woman, private = record(starter), record(chosen)
    author.put("/api/me/voice", json={"voice": "male"})
    man = record(starter)
    assert len({woman, private, man}) == 3

    [offered] = anon.get("/api/guest/passages").json()
    assert (offered["id"], offered["recording"]["id"]) == (starter["id"], woman)
    audio = anon.get(offered["recording"]["audio_url"])
    assert (audio.status_code, audio.headers["content-type"]) == (200, "audio/mpeg")
    for other in (private, man):
        assert anon.get(f"/api/guest/recordings/{other}.mp3").status_code == 404
    assert anon.get(f"/api/recordings/{woman}.mp3").status_code == 401

    anon.headers["origin"] = ORIGIN
    for path in ("/api/passages", f"/api/passages/{starter['id']}/recording"):
        assert anon.post(path, json={}).status_code in (401, 403)
    assert anon.post("/api/prayers", json={}).status_code in (401, 403)
