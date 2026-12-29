"""The companion's conversations and the MCP server, against a real database.

The companion runs on the stub model: cues in a message make it call tools
(`[stub-calls]`) or fail (`[force-failure]`). Outside agents call /mcp with an
API key. Scripture is the invented book from test_prayer.
"""

import asyncio
import json
import uuid
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from praystill import db
from praystill.app import create_app
from praystill.config import Settings
from tests.integration.test_auth import ISSUER, FakeOIDC
from tests.integration.test_prayer import invented_book  # noqa: F401

# A development origin: production refuses the stub model.
ORIGIN = "http://localhost:8000"
MCP_HEADERS = {"accept": "application/json, text/event-stream"}


def sql(*statements: str) -> None:
    async def run() -> None:
        async with db.async_session() as session, session.begin():
            for statement in statements:
                await session.execute(text(statement))

    asyncio.run(run())


@pytest.fixture(autouse=True)
def fresh_agent_state(database: str) -> None:
    sql(
        "TRUNCATE conversation, turn, api_key RESTART IDENTITY CASCADE",
        "UPDATE app_user SET agent_mode = 'apply_directly',"
        " external_agent_mode = 'apply_directly', agent_reads_prayers = false,"
        " external_reads_prayers = false",
    )


@pytest.fixture
def app(database: str):
    config = Settings(
        browser_origin=ORIGIN,
        browser_csrf_secret="x" * 32,
        oidc_issuer=ISSUER,
        oidc_client_id="client",
        oidc_allowed_emails=["author@example.com", "second@example.com"],
        agent_model="stub",
    )
    return create_app(config, oidc_provider=FakeOIDC())


@pytest.fixture
def author(app):
    with TestClient(app, base_url=ORIGIN, follow_redirects=False) as client:
        login = client.get("/api/auth/login")
        state = parse_qs(urlsplit(login.headers["location"]).query)["state"][0]
        assert client.get(f"/api/auth/callback?state={state}&code=author").is_redirect
        csrf = client.get("/api/auth/session").json()["csrf_token"]
        client.headers.update({"origin": ORIGIN, "x-csrf-token": csrf})
        yield client


def events(body: str) -> list[dict]:
    return [
        json.loads(line[len("data: ") :])
        for line in body.splitlines()
        if line.startswith("data: ")
    ]


def say(client: TestClient, conversation: uuid.UUID, words: str, turn=None):
    turn = turn or uuid.uuid4()
    response = client.post(
        f"/api/conversations/{conversation}/turns",
        json={"id": str(turn), "text": words},
    )
    return response, turn


def calls(*made: tuple[str, dict]) -> str:
    return "[stub-calls] " + json.dumps([{"tool": t, "args": a} for t, a in made])


def test_a_reply_streams_its_tools_and_text_and_is_saved(author) -> None:
    conversation = uuid.uuid4()
    response, _ = say(
        author,
        conversation,
        "Where is the river? " + calls(("search_scripture", {"q": "river"})),
    )
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    streamed = events(response.text)
    kinds = [e["type"] for e in streamed]
    assert kinds[:2] == ["tool_start", "tool"]
    assert kinds.count("text") >= 2 and kinds[-1] == "done"
    assert "Song 1:1" in streamed[-1]["text"]  # the invented verse it found

    saved = author.get(f"/api/conversations/{conversation}").json()
    assert saved["title"].startswith("Where is the river?")
    assert [t["author"] for t in saved["turns"]] == ["person", "agent"]
    assert saved["turns"][1]["tool_calls"] == [
        {"tool": "search_scripture", "status": "done", "passage": None}
    ]
    assert [c["id"] for c in author.get("/api/conversations").json()] == [
        str(conversation)
    ]


def test_resending_a_message_returns_its_reply_without_running_again(author) -> None:
    conversation = uuid.uuid4()
    words = "Choose it " + calls(
        ("choose_passage", {"book": "TST", "chapter": 1, "first": 1, "last": 1})
    )
    first, turn = say(author, conversation, words)
    again, _ = say(author, conversation, words, turn)
    assert events(again.text)[-1] == events(first.text)[-1]
    turns = author.get(f"/api/conversations/{conversation}").json()["turns"]
    assert len(turns) == 2

    # The chosen passage comes with the reply, live and saved, to pray it from there.
    [live] = [e for e in events(first.text) if e["type"] == "tool"]
    chosen = live["passage"]
    assert chosen["reference"] == "Song 1:1"
    assert turns[1]["tool_calls"][0]["passage"] == chosen
    assert author.get(f"/api/passages/{chosen['id']}").status_code == 200


def test_the_mode_and_privacy_choice_bind_the_companion(author) -> None:
    conversation = uuid.uuid4()
    choose = ("choose_passage", {"book": "TST", "chapter": 1, "first": 2, "last": 2})
    author.put("/api/agent-settings", json={"agent_mode": "read_only"})
    response, _ = say(author, conversation, calls(choose, ("list_prayers", {})))
    done = events(response.text)[-1]["text"]
    assert '"error": "read_only"' in done
    assert '"error": "prayers_private"' in done
    assert author.get("/api/passages").json() == []
    assert (
        author.post(
            "/api/passages", json={"book": "TST", "chapter": 1, "first": 2, "last": 2}
        ).json()["reference"]
        == "Song 1:2"
    )  # nothing was made before this

    author.put(
        "/api/agent-settings",
        json={"agent_mode": "apply_directly", "agent_reads_prayers": True},
    )
    response, _ = say(author, conversation, calls(("list_prayers", {})))
    assert "list_prayers: []" in events(response.text)[-1]["text"]


def test_a_failed_reply_is_saved_as_failed(author) -> None:
    conversation = uuid.uuid4()
    response, _ = say(author, conversation, "[force-failure]")
    assert events(response.text)[-1]["type"] == "error"
    turns = author.get(f"/api/conversations/{conversation}").json()["turns"]
    assert turns[1]["status"] == "failed"
    # The next message still gets a reply.
    response, _ = say(author, conversation, "Hello again")
    assert events(response.text)[-1]["text"] == "Stub reply: Hello again"


def test_one_reply_runs_at_a_time(author) -> None:
    conversation = uuid.uuid4()
    say(author, conversation, "First")
    sql("UPDATE turn SET status = 'running' WHERE author = 'agent'")
    response, _ = say(author, conversation, "Second")
    assert response.status_code == 409


def test_conversations_and_settings_are_the_persons_own(app, author) -> None:
    conversation = uuid.uuid4()
    say(author, conversation, "Mine")
    with TestClient(app, base_url=ORIGIN) as anon:
        for path in ("/api/conversations", "/api/agent-settings", "/api/api-keys"):
            assert anon.get(path).status_code == 401
    archived = author.patch(
        f"/api/conversations/{conversation}", json={"archived": True}
    )
    assert archived.status_code == 200
    assert author.get("/api/conversations").json() == []


def mcp(client: TestClient, key: str, method: str, params: dict | None = None):
    return client.post(
        "/mcp",
        headers={**MCP_HEADERS, "authorization": f"Bearer {key}"},
        json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}},
    )


def call(client: TestClient, key: str, tool: str, arguments: dict) -> dict:
    reply = mcp(client, key, "tools/call", {"name": tool, "arguments": arguments})
    return reply.json()["result"]


@pytest.fixture
def outside(app, author):
    """A client with no browser headers, and the author's new API key."""
    made = author.post("/api/api-keys", json={"name": "Claude Code"}).json()
    assert made["hint"] == made["key"][-4:]
    with TestClient(app, base_url=ORIGIN) as client:
        yield client, made


def test_an_outside_agent_uses_the_same_tools_under_its_own_choices(
    author, outside
) -> None:
    client, made = outside
    key = made["key"]
    listed = mcp(client, key, "tools/list").json()["result"]["tools"]
    assert {t["name"] for t in listed} >= {"search_scripture", "choose_passage"}

    found = call(client, key, "search_scripture", {"q": "river"})
    assert found["structuredContent"]["items"][0]["reference"] == "Song 1:1"
    assert call(client, key, "list_prayers", {})["isError"] is True

    # The outside agents' mode is theirs alone: the companion keeps its own.
    author.put("/api/agent-settings", json={"external_agent_mode": "read_only"})
    refused = call(client, key, "set_voice", {"voice": "male"})
    assert refused["isError"] and "read_only" in refused["content"][0]["text"]
    assert author.get("/api/me").json()["voice"] == "female"


def test_mcp_refuses_revoked_keys_and_browsers(author, outside) -> None:
    client, made = outside
    browser = client.post(
        "/mcp",
        headers={**MCP_HEADERS, "authorization": f"Bearer {made['key']}"}
        | {"origin": ORIGIN},
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
    )
    assert browser.status_code == 403
    assert author.delete(f"/api/api-keys/{made['id']}").status_code == 200
    revoked = client.post(
        "/mcp",
        headers={**MCP_HEADERS, "authorization": f"Bearer {made['key']}"},
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
    )
    assert revoked.status_code == 401
    assert revoked.headers["cache-control"] == "no-store"
