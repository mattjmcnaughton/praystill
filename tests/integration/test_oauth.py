"""OAuth for hosted apps: authorize, consent, codes, refresh, and /mcp with them.

A fetcher of fixed documents stands in for the apps' metadata; the PKCE pairs
are real. Each security rule is a refusal here.
"""

import asyncio
import base64
import hashlib
import secrets
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from praystill import db
from praystill.app import create_app
from praystill.config import Settings
from praystill.services import oauth
from praystill.services.oauth_metadata import ClientRefusedError, get_metadata_fetcher
from tests.integration.test_agent import mcp, sql
from tests.integration.test_auth import ISSUER, ORIGIN, FakeOIDC

CLAUDE = "https://claude.example.test/oauth/client.json"
CALLBACK = "https://claude.example.test/callback"
CODE = "https://code.example.test/client.json"
LIAR = "https://liar.example.test/client.json"
DOCUMENTS = {
    CLAUDE: {
        "client_id": CLAUDE,
        "client_name": "Claude",
        "redirect_uris": [CALLBACK],
    },
    CODE: {
        "client_id": CODE,
        "client_name": "Claude Code",
        "redirect_uris": ["http://localhost/callback"],
    },
    # Published at one URL, but naming another app.
    LIAR: {"client_id": CLAUDE, "client_name": "Claude", "redirect_uris": [CALLBACK]},
}
VERIFIER = secrets.token_urlsafe(48)
CHALLENGE = (
    base64.urlsafe_b64encode(hashlib.sha256(VERIFIER.encode()).digest())
    .rstrip(b"=")
    .decode()
)


class FakeFetcher:
    async def fetch(self, url: str) -> dict:
        if url not in DOCUMENTS:
            raise ClientRefusedError("client_not_found")
        return DOCUMENTS[url]


def scalar(statement: str):
    async def run():
        async with db.async_session() as session:
            return await session.scalar(text(statement))

    return asyncio.run(run())


@pytest.fixture
def config() -> Settings:
    return Settings(
        browser_origin=ORIGIN,
        browser_csrf_secret="x" * 32,
        oidc_issuer=ISSUER,
        oidc_client_id="client",
        oidc_allowed_emails=["author@example.com", "second@example.com"],
    )


@pytest.fixture
def app(database: str, config: Settings):
    sql("TRUNCATE oauth_request, api_key RESTART IDENTITY CASCADE")
    app = create_app(config, oidc_provider=FakeOIDC())
    app.dependency_overrides[get_metadata_fetcher] = FakeFetcher
    return app


def browser(app) -> TestClient:
    return TestClient(app, base_url=ORIGIN, follow_redirects=False)


def sign_in(client: TestClient, code: str = "author", return_to: str | None = None):
    """Sign in, and return where the browser landed."""
    login = client.get(
        "/api/auth/login", params={"return_to": return_to} if return_to else {}
    )
    state = parse_qs(urlsplit(login.headers["location"]).query)["state"][0]
    done = client.get(f"/api/auth/callback?state={state}&code={code}")
    session = client.get("/api/auth/session")
    if session.status_code == 200:
        client.headers.update(
            {"origin": ORIGIN, "x-csrf-token": session.json()["csrf_token"]}
        )
    return done.headers["location"]


@pytest.fixture
def author(app) -> TestClient:
    client = browser(app)
    sign_in(client)
    return client


@pytest.fixture
def server(app):
    """The app's own server: no browser, no cookies."""
    with TestClient(app, base_url=ORIGIN) as client:
        yield client


def authorize(client: TestClient, **changes) -> str:
    query = {
        "response_type": "code",
        "client_id": CLAUDE,
        "redirect_uri": CALLBACK,
        "code_challenge": CHALLENGE,
        "code_challenge_method": "S256",
        "state": "a state&more",
        "scope": "mcp",
        "resource": f"{ORIGIN}/mcp",
        **changes,
    }
    response = client.get(
        "/oauth/authorize", params={k: v for k, v in query.items() if v is not None}
    )
    assert response.status_code == 303
    return response.headers["location"]


def started(client: TestClient, **changes) -> str:
    """The consent request's API path."""
    return "/api/oauth/requests/" + authorize(client, **changes).removeprefix(
        "/connect/"
    )


def approve(client: TestClient, path: str, name: str = "Claude"):
    return client.post(f"{path}/approve", json={"name": name})


def params(url: str) -> dict[str, str]:
    return {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}


def new_code(client: TestClient) -> str:
    return params(approve(client, started(client)).json()["redirect_to"])["code"]


def redeem(server: TestClient, code: str, **changes):
    form = {
        "grant_type": "authorization_code",
        "code": code,
        "client_id": CLAUDE,
        "redirect_uri": CALLBACK,
        "code_verifier": VERIFIER,
        "resource": f"{ORIGIN}/mcp",
    }
    return server.post("/oauth/token", data={**form, **changes})


def refresh(server: TestClient, token: str, client_id: str = CLAUDE):
    return server.post(
        "/oauth/token",
        data={
            "grant_type": "refresh_token",
            "refresh_token": token,
            "client_id": client_id,
        },
    )


@pytest.fixture
def tokens(author, server) -> dict:
    response = redeem(server, new_code(author))
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    return response.json()


def works(server: TestClient, access_token: str) -> bool:
    status = mcp(server, access_token, "tools/list").status_code
    assert status in (200, 401)
    return status == 200


def test_an_app_can_discover_where_to_connect(server) -> None:
    refused = server.post("/mcp", json={})
    assert refused.status_code == 401
    challenge = refused.headers["www-authenticate"]
    metadata = challenge.split('resource_metadata="')[1].split('"')[0]
    assert metadata.startswith(ORIGIN)
    named = server.get(metadata, headers={"host": "evil.example.test"}).json()
    assert named["resource"] == f"{ORIGIN}/mcp"
    assert named["authorization_servers"] == [ORIGIN]
    found = server.get("/.well-known/oauth-authorization-server").json()
    assert found["issuer"] == ORIGIN
    assert found["authorization_endpoint"] == f"{ORIGIN}/oauth/authorize"
    assert found["token_endpoint"] == f"{ORIGIN}/oauth/token"
    assert found["code_challenge_methods_supported"] == ["S256"]
    assert found["client_id_metadata_document_supported"] is True


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"code_challenge_method": "plain"}, "unsupported_request"),
        ({"code_challenge": None}, "unsupported_request"),
        ({"response_type": "token"}, "unsupported_request"),
        ({"scope": "mcp admin"}, "unsupported_request"),
        ({"resource": f"{ORIGIN}/api"}, "unsupported_request"),
        ({"client_id": CLAUDE.replace("https", "http")}, "client_not_found"),
        ({"client_id": LIAR}, "client_not_found"),
        ({"client_id": "https://unknown.example.test/c.json"}, "client_not_found"),
        ({"redirect_uri": CALLBACK + "/more"}, "redirect_not_listed"),
        ({"redirect_uri": "https://evil.example.test/"}, "redirect_not_listed"),
    ],
)
def test_a_bad_request_never_goes_back_to_the_app(app, changes, code) -> None:
    assert authorize(browser(app), **changes) == f"/connect/error?code={code}"
    assert scalar("SELECT count(*) FROM oauth_request") == 0


def test_authorize_is_capped_for_everyone(app, monkeypatch) -> None:
    monkeypatch.setattr(oauth, "REQUESTS_PER_HOUR", 1)
    started(browser(app))
    assert authorize(browser(app)) == "/connect/error?code=busy"


def test_the_consent_page_says_who_asks_and_what_they_get(author) -> None:
    author.put("/api/agent-settings", json={"external_agent_mode": "read_only"})
    path = started(
        author, client_id=CODE, redirect_uri="http://localhost:53682/callback"
    )
    assert author.get(path).json() == {
        "client_name": "Claude Code",
        "client_host": "code.example.test",
        "redirect_host": "localhost:53682",
        "loopback": True,
        "email": "Author@Example.com",
        "mode": "read_only",
        "reads_prayers": False,
    }


def test_the_answer_returns_to_the_app_with_its_state(author) -> None:
    approved = approve(author, started(author)).json()["redirect_to"]
    assert approved.startswith(CALLBACK + "?")
    back = params(approved)
    assert back.keys() == {"code", "state", "iss"}
    assert (back["state"], back["iss"]) == ("a state&more", ORIGIN)

    path = started(author)
    denied = author.post(f"{path}/deny").json()["redirect_to"]
    assert params(denied) == {
        "error": "access_denied",
        "state": "a state&more",
        "iss": ORIGIN,
    }
    # The first answer stands.
    assert approve(author, path).status_code == 409


def test_only_the_browser_that_started_a_request_can_answer(app, author) -> None:
    path = started(author)
    for code in ("author", "shouty"):
        elsewhere = browser(app)
        sign_in(elsewhere, code)
        assert elsewhere.get(path).status_code == 403
        assert approve(elsewhere, path).status_code == 403
        assert elsewhere.post(f"{path}/deny").status_code == 403
    # Nor can a page elsewhere, or anyone signed out.
    crossed = author.post(
        f"{path}/approve",
        json={"name": "Claude"},
        headers={"origin": "https://evil.example.test"},
    )
    assert crossed.status_code == 403
    assert browser(app).get(path).status_code == 401
    assert approve(author, path).status_code == 200


def test_an_expired_request_cannot_be_answered(author) -> None:
    path = started(author)
    sql("UPDATE oauth_request SET expires_at = now() - interval '1 second'")
    assert author.get(path).status_code == 410
    assert approve(author, path).status_code == 410


def test_approvals_are_limited_each_hour(author, monkeypatch) -> None:
    monkeypatch.setattr(oauth, "APPROVALS_PER_HOUR", 1)
    assert approve(author, started(author)).status_code == 200
    path = started(author)
    assert approve(author, path).status_code == 429
    assert author.post(f"{path}/deny").status_code == 200


def test_a_connection_works_until_it_is_disconnected(author, server, tokens) -> None:
    assert (tokens["token_type"], tokens["expires_in"]) == ("Bearer", 3600)
    assert works(server, tokens["access_token"])
    # It is an outside agent: prayers stay private from it.
    refused = mcp(
        server,
        tokens["access_token"],
        "tools/call",
        {"name": "list_prayers", "arguments": {}},
    ).json()["result"]
    assert refused["isError"] and "prayers_private" in refused["content"][0]["text"]

    [listed] = author.get("/api/api-keys").json()
    assert (listed["name"], listed["client_host"]) == ("Claude", "claude.example.test")
    assert author.delete(f"/api/api-keys/{listed['id']}").status_code == 200
    assert not works(server, tokens["access_token"])
    assert refresh(server, tokens["refresh_token"]).status_code == 400


def test_an_access_token_expires_and_refreshing_replaces_it(server, tokens) -> None:
    sql("UPDATE api_key SET expires_at = now() - interval '1 second'")
    assert not works(server, tokens["access_token"])
    # The refresh token belongs to the app it was issued to.
    assert refresh(server, tokens["refresh_token"], CODE).status_code == 400
    fresh = refresh(server, tokens["refresh_token"]).json()
    assert works(server, fresh["access_token"])
    assert not works(server, tokens["access_token"])
    assert not works(server, fresh["refresh_token"])
    assert scalar("SELECT count(*) FROM api_key") == 1

    sql("UPDATE api_key SET refresh_expires_at = now() - interval '1 second'")
    assert refresh(server, fresh["refresh_token"]).status_code == 400


def test_a_replayed_refresh_token_ends_the_connection(server, tokens) -> None:
    fresh = refresh(server, tokens["refresh_token"]).json()
    # At once, it is the app's own second request, and nothing is revoked.
    assert refresh(server, tokens["refresh_token"]).status_code == 400
    assert works(server, fresh["access_token"])
    sql("UPDATE api_key SET expires_at = expires_at - interval '11 seconds'")
    assert refresh(server, tokens["refresh_token"]).status_code == 400
    assert not works(server, fresh["access_token"])


def test_a_replayed_code_ends_the_connection(author, server) -> None:
    code = new_code(author)
    tokens = redeem(server, code).json()
    assert redeem(server, code).status_code == 400
    assert works(server, tokens["access_token"])
    sql("UPDATE oauth_request SET code_used_at = code_used_at - interval '11 seconds'")
    assert redeem(server, code).status_code == 400
    assert not works(server, tokens["access_token"])


@pytest.mark.parametrize(
    "changes",
    [
        {"code_verifier": VERIFIER + "x"},
        {"redirect_uri": CALLBACK + "?x=1"},
        {"client_id": CODE},
    ],
)
def test_a_code_is_spent_by_a_wrong_redemption(author, server, changes) -> None:
    code = new_code(author)
    assert redeem(server, code, **changes).json()["error"] == "invalid_grant"
    assert redeem(server, code).json()["error"] == "invalid_grant"
    assert scalar("SELECT count(*) FROM api_key") == 0


def test_a_code_expires(author, server) -> None:
    code = new_code(author)
    sql("UPDATE oauth_request SET code_expires_at = now() - interval '1 second'")
    assert redeem(server, code).status_code == 400


def test_a_code_redeemed_twice_at_once_makes_one_connection(app, author) -> None:
    code = new_code(author)
    with ThreadPoolExecutor(4) as pool:
        answers = list(pool.map(lambda _: redeem(browser(app), code), range(4)))
    assert sorted(a.status_code for a in answers) == [200, 400, 400, 400]
    assert scalar("SELECT count(*) FROM api_key WHERE revoked_at IS NULL") == 1


def test_leaving_the_allowlist_ends_a_connection(config, server, tokens) -> None:
    config.oidc_allowed_emails = ["second@example.com"]
    assert not works(server, tokens["access_token"])
    assert refresh(server, tokens["refresh_token"]).status_code == 400


def test_signing_in_returns_to_the_consent_page_only(app) -> None:
    client = browser(app)
    page = authorize(client)
    assert sign_in(client, "stranger", page) == page + "?refused=1"
    assert sign_in(client, "author", page) == page
    assert client.get(f"/api/oauth/requests/{page[9:]}").status_code == 200
    for elsewhere in (
        "//evil.example.test",
        f"https://evil.example.test/connect/{UUID(int=1)}",
        f"/connect/{UUID(int=1)}/../../x",
        f"/connect/{UUID(int=1)}\n",
        "/connect/error",
    ):
        assert sign_in(client, "author", elsewhere) == "/"
