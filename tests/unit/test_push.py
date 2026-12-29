"""Web Push against independent expectations, as in Koach and Aleph.

RFC 8291 Appendix A's published ciphertext, a VAPID signature checked with a
separate primitive, the endpoint allowlist, and when a reminder is due.
"""

import asyncio
import json
import re
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

from praystill.config import Settings
from praystill.services.push import (
    NullPushSender,
    PushMessage,
    PushResult,
    Subscription,
    WebPushSender,
    decode_key,
    encode_key,
    encrypt_payload,
    is_allowed_endpoint,
    new_private_key,
)
from praystill.services.reminders import due

PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"
RECEIVER = (
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcx"
    "aOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
)
AUTH = "BTBZMqHH6r4Tts7J_aSIgg"  # gitleaks:allow (RFC 8291 Appendix A test vector)
ORIGIN = "https://praystill.example.test"
APPLE = "https://web.push.apple.com/subscription"
NOTE = PushMessage("Come and rest a while.", "pray-day-0700")


def to(endpoint: str = APPLE, p256dh: str = RECEIVER) -> Subscription:
    return Subscription(endpoint, p256dh, AUTH)


@pytest.mark.parametrize(
    "host",
    [
        "web.push.apple.com",
        "fcm.googleapis.com",
        "updates.push.services.mozilla.com",
        "wns2-par02p.notify.windows.com",
    ],
)
def test_push_services_are_allowed(host: str) -> None:
    assert is_allowed_endpoint(f"https://{host}/subscription")


@pytest.mark.parametrize(
    "url",
    [
        "http://web.push.apple.com/x",
        "https://evilpush.apple.com/x",
        "https://fcm.googleapis.com.evil.example/x",
        "https://web.push.apple.com:443/x",
        "https://user" + "@web.push.apple.com/x",
        "https://127.0.0.1/x",
        "https://web.push.apple.com./x",
        "https://web.push.apple.com/x#fragment",
        "https://web.push.apple.com\\@evil.example/x",
        " https://web.push.apple.com/x",
        "https://web.push.apple.com",
    ],
)
def test_anything_else_is_refused(url: str) -> None:
    assert not is_allowed_endpoint(url)


def test_rfc8291_appendix_a() -> None:
    # The RFC's own inputs and ciphertext, not a round trip through our code.
    sender = ec.derive_private_key(int.from_bytes(decode_key(PRIVATE)), ec.SECP256R1())
    encrypted = encrypt_payload(
        b"When I grow up, I want to be a watermelon",
        decode_key(RECEIVER),
        decode_key(AUTH),
        private_key=sender,
        salt=decode_key("DGv6ra1nlYgDCS1FRnbzlw"),
    )
    assert encrypted == decode_key(
        "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6"
        "e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3o"
        "ZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
    )


@pytest.mark.parametrize(
    ("status", "result"),
    [
        (201, PushResult.DELIVERED),
        (404, PushResult.GONE),
        (410, PushResult.GONE),
        (200, PushResult.ERROR),
        (307, PushResult.ERROR),
        (429, PushResult.ERROR),
        (500, PushResult.ERROR),
    ],
)
def test_one_signed_encrypted_post_and_its_answer(
    status: int, result: PushResult
) -> None:
    requests: list[httpx.Request] = []

    def respond(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(status, headers={"Location": "http://127.0.0.1/x"})

    async def send() -> PushResult:
        transport = httpx.MockTransport(respond)
        async with httpx.AsyncClient(transport=transport) as client:
            sender = WebPushSender(PRIVATE, ORIGIN, client=client, clock=lambda: 1000)
            return await sender.send(to(), NOTE)

    assert asyncio.run(send()) == result
    # No redirect followed and no retry, even for 429 or 500.
    assert len(requests) == 1
    request = requests[0]
    assert request.headers["TTL"] == "7200"
    assert request.headers["Content-Encoding"] == "aes128gcm"
    assert re.fullmatch(r"[A-Za-z0-9_-]{32}", request.headers["Topic"])
    token, key = request.headers["Authorization"].removeprefix("vapid t=").split(", k=")
    header, claims, signature = token.split(".")
    assert json.loads(decode_key(header))["alg"] == "ES256"
    assert json.loads(decode_key(claims)) == {
        "aud": "https://web.push.apple.com",
        "sub": ORIGIN,
        "exp": 1000 + 12 * 3600,
    }
    # Checked with cryptography's own ECDSA, not the JWT library that signed it.
    raw = decode_key(signature)
    ec.EllipticCurvePublicKey.from_encoded_point(
        ec.SECP256R1(), decode_key(key)
    ).verify(
        encode_dss_signature(int.from_bytes(raw[:32]), int.from_bytes(raw[32:])),
        f"{header}.{claims}".encode(),
        ec.ECDSA(hashes.SHA256()),
    )
    # One aes128gcm record, rs 4096, with a fresh ephemeral key, not VAPID's.
    assert request.content[16:21] == b"\0\0\x10\0\x41"
    assert request.content[21:86] != decode_key(key)


def test_a_bad_stored_device_or_no_key_never_reaches_the_network() -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        pytest.fail("network attempted")

    async def send() -> list[PushResult]:
        async with httpx.AsyncClient(transport=httpx.MockTransport(refuse)) as client:
            sender = WebPushSender(PRIVATE, ORIGIN, client=client)
            broken = encode_key(b"\x04" + b"\0" * 64)
            return [
                await sender.send(to("https://evilpush.apple.com/x"), NOTE),
                await sender.send(to("http://web.push.apple.com/x"), NOTE),
                await sender.send(to(p256dh=broken), NOTE),
                await NullPushSender().send(to(), NOTE),
            ]

    assert asyncio.run(send()) == [PushResult.ERROR] * 3 + [PushResult.DISABLED]


def test_the_vapid_key_is_checked_at_start() -> None:
    assert Settings(vapid_private_key=new_private_key())
    with pytest.raises(ValueError, match="VAPID_PRIVATE_KEY"):
        Settings(vapid_private_key="not-a-key")


NY = ZoneInfo("America/New_York")


@pytest.mark.parametrize(
    ("now", "expected"),
    [
        ((6, 59), False),
        ((7, 0), True),
        ((8, 59), True),
        # More than two hours late is dropped, not sent late.
        ((9, 0), False),
    ],
)
def test_a_reminder_is_due_for_two_hours_after_its_time(
    now: tuple[int, int], expected: bool
) -> None:
    local = datetime(2030, 3, 4, *now, tzinfo=NY)  # fixed-date: ok
    assert due(time(7, 0), local) is expected


def test_a_late_evening_reminder_ends_at_midnight() -> None:
    evening = datetime(2030, 3, 4, 23, 30, tzinfo=NY)  # fixed-date: ok
    assert due(time(23, 0), evening)
    # Just past midnight it is a new day, whose 23:00 hasn't come.
    assert not due(time(23, 0), evening + timedelta(hours=1))
