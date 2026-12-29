"""Reminder settings, push devices and the tick, against a real database.

The push service is faked; the sender itself is tested in tests/unit/test_push.py.
The tick's promise to Neon is pinned here: between reminders it runs no SQL.
"""

import asyncio
from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, text

from praystill import db
from praystill.app import create_app
from praystill.config import Settings
from praystill.services import reminders
from praystill.services.push import (
    PushMessage,
    PushResult,
    Subscription,
    new_private_key,
)
from tests.integration.test_auth import ISSUER, ORIGIN, FakeOIDC

NY = ZoneInfo("America/New_York")
# 06:58 in New York on an ordinary weekday.
MORNING = datetime(2030, 3, 4, 6, 58, tzinfo=NY).astimezone(UTC)  # fixed-date: ok
P256DH = (
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcx"
    "aOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
)
AUTH = "BTBZMqHH6r4Tts7J_aSIgg"  # gitleaks:allow (RFC 8291 Appendix A test vector)


def device(n: int = 1, auth: str = AUTH) -> dict:
    return {
        "endpoint": f"https://web.push.apple.com/subscription-{n}",
        "keys": {"p256dh": P256DH, "auth": auth},
        "time_zone": "America/New_York",
    }


class FakePush:
    """Answers `result` for every send and records who was sent what."""

    def __init__(self, public_key: str) -> None:
        self.public_key: str | None = public_key
        self.result = PushResult.DELIVERED
        self.sent: list[tuple[str, PushMessage]] = []

    async def send(self, to: Subscription, message: PushMessage) -> PushResult:
        self.sent.append((to.endpoint, message))
        return self.result


@pytest.fixture
def world(database: str, monkeypatch: pytest.MonkeyPatch):
    config = Settings(
        browser_origin=ORIGIN,
        browser_csrf_secret="x" * 32,
        oidc_issuer=ISSUER,
        oidc_client_id="client",
        oidc_allowed_emails=["author@example.com", "second@example.com"],
        vapid_private_key=new_private_key(),
    )
    app = create_app(config, oidc_provider=FakeOIDC())
    push = FakePush(reminders.sender(config).public_key or "")
    monkeypatch.setattr(reminders, "sender", lambda _config: push)

    async def reset() -> None:
        async with db.async_session() as session, session.begin():
            await session.execute(text("TRUNCATE push_device, reminder_send"))
            await session.execute(
                text("UPDATE app_user SET reminder_times = '{}', time_zone = NULL")
            )

    asyncio.run(reset())
    reminders.changed()
    reminders._handled.clear()

    def sign_in(code: str) -> TestClient:
        client = TestClient(app, base_url=ORIGIN, follow_redirects=False)
        login = client.get("/api/auth/login")
        state = parse_qs(urlsplit(login.headers["location"]).query)["state"][0]
        assert client.get(f"/api/auth/callback?state={state}&code={code}").is_redirect
        csrf = client.get("/api/auth/session").json()["csrf_token"]
        client.headers.update({"origin": ORIGIN, "x-csrf-token": csrf})
        return client

    return config, push, sign_in


@pytest.fixture
def statements() -> Iterator[Callable[[], int]]:
    """How many SQL statements the app has run since the fixture started."""
    count = 0

    def counted(*_: object) -> None:
        nonlocal count
        count += 1

    engine = db.engine.sync_engine
    event.listen(engine, "before_cursor_execute", counted)
    yield lambda: count
    event.remove(engine, "before_cursor_execute", counted)


def tick(config: Settings, at: datetime) -> dict:
    return dict(asyncio.run(reminders.tick(config, at)))


def test_times_are_kept_tidy_and_shown_with_the_push_key(world) -> None:
    config, push, sign_in = world
    client = sign_in("author")
    reply = client.put(
        "/api/me/reminders",
        json={
            "times": ["21:00", "07:00:30", "07:00"],
            "time_zone": "America/New_York",
        },
    )
    assert reply.status_code == 200
    assert reply.json() == {"reminder_times": ["07:00:00", "21:00:00"]}
    me = client.get("/api/me").json()
    assert me["reminder_times"] == ["07:00:00", "21:00:00"]
    assert me["push_key"] == push.public_key

    too_many = {"times": ["06:00", "07:00", "08:00", "09:00"], "time_zone": "UTC"}
    assert client.put("/api/me/reminders", json=too_many).status_code == 422
    nowhere = {"times": ["07:00"], "time_zone": "Mars/Olympus_Mons"}
    assert client.put("/api/me/reminders", json=nowhere).status_code == 422
    assert client.get("/api/me").json()["reminder_times"] == ["07:00:00", "21:00:00"]


def test_devices_belong_to_their_browser(world) -> None:
    _, _, sign_in = world
    author, second = sign_in("author"), sign_in("shouty")
    first = author.post("/api/push-devices", json=device()).json()["id"]
    # Every launch registers again: the same device, not another.
    assert author.post("/api/push-devices", json=device()).json()["id"] == first
    # Knowing an endpoint is not enough to take it over.
    stolen = second.post("/api/push-devices", json=device(auth="A" * 21 + "w"))
    assert stolen.status_code == 409
    # The same browser, signed in as someone else, moves to them.
    assert second.post("/api/push-devices", json=device()).json()["id"] == first

    elsewhere = {**device(2), "endpoint": "https://push.example.test/x"}
    assert author.post("/api/push-devices", json=elsewhere).status_code == 422
    # Removing another person's device changes nothing.
    assert author.delete(f"/api/push-devices/{first}").status_code == 200
    assert second.delete(f"/api/push-devices/{first}").status_code == 200
    assert second.post("/api/push-devices", json=device()).json()["id"] != first

    signed_out = TestClient(author.app, base_url=ORIGIN)
    assert signed_out.post("/api/push-devices", json=device()).status_code == 401


def test_a_reminder_goes_once_and_neon_sleeps_between(world, statements) -> None:
    config, push, sign_in = world
    client = sign_in("author")
    client.post("/api/push-devices", json=device())
    client.put(
        "/api/me/reminders",
        json={"times": ["07:00", "21:00"], "time_zone": "America/New_York"},
    )

    # The first tick reads the schedule; ticks before 07:00 then read nothing.
    assert tick(config, MORNING) == {}
    before = statements()
    assert tick(config, MORNING + timedelta(minutes=1)) == {}
    assert statements() == before

    assert tick(config, MORNING + timedelta(minutes=5)) == {"delivered": 1}
    assert [e for e, _ in push.sent] == ["https://web.push.apple.com/subscription-1"]
    assert push.sent[0][1].target == "/"

    # Later ticks within the window send nothing and read nothing.
    before = statements()
    for minutes in (10, 15, 60, 115):
        assert tick(config, MORNING + timedelta(minutes=minutes)) == {}
    assert statements() == before
    assert len(push.sent) == 1

    # A restarted process (no memory) claims it again and loses: still once.
    reminders.changed()
    reminders._handled.clear()
    assert tick(config, MORNING + timedelta(minutes=20)) == {"already_claimed": 1}
    assert len(push.sent) == 1

    # A deploy at 23:30 is too late for 21:00: dropped, not sent late.
    late = MORNING + timedelta(hours=16, minutes=32)
    assert tick(config, late) == {}
    assert len(push.sent) == 1


def test_a_device_its_push_service_calls_gone_is_forgotten(world) -> None:
    config, push, sign_in = world
    client = sign_in("author")
    client.post("/api/push-devices", json=device())
    client.put(
        "/api/me/reminders", json={"times": ["07:00"], "time_zone": "America/New_York"}
    )
    push.result = PushResult.GONE
    assert tick(config, MORNING + timedelta(minutes=5)) == {"gone": 1}

    async def devices() -> int:
        async with db.async_session() as session:
            return await session.scalar(text("SELECT count(*) FROM push_device")) or 0

    assert asyncio.run(devices()) == 0
    # With no device left, the schedule drops the person: nothing more is tried.
    assert tick(config, MORNING + timedelta(days=1, minutes=5)) == {}


def test_the_phone_s_zone_moves_the_reminder(world) -> None:
    config, push, sign_in = world
    client = sign_in("author")
    client.put(
        "/api/me/reminders", json={"times": ["07:00"], "time_zone": "America/New_York"}
    )
    # Registered from a phone now in Los Angeles, three hours behind.
    client.post(
        "/api/push-devices", json={**device(), "time_zone": "America/Los_Angeles"}
    )
    assert tick(config, MORNING + timedelta(minutes=5)) == {}
    assert tick(config, MORNING + timedelta(hours=3, minutes=5)) == {"delivered": 1}


def test_without_a_vapid_key_nothing_is_offered_or_read(database, statements) -> None:
    config = Settings(browser_origin=ORIGIN)
    before = statements()
    assert dict(asyncio.run(reminders.tick(config, MORNING))) == {}
    assert statements() == before
    assert reminders.sender(config).public_key is None
