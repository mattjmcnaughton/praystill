# API Reference

## Health

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | `/healthz` | Liveness probe — returns 200 if the process is alive |
| GET | `/readyz` | Readiness probe — returns 200 if the service is ready to accept traffic |

## Sign-in

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | `/api/auth/login` | Starts OIDC sign-in (PKCE); 503 until sign-in is configured |
| GET | `/api/auth/callback` | Finishes sign-in; admits verified, allowlisted emails |
| GET | `/api/auth/session` | The signed-in email and the CSRF token |
| POST | `/api/auth/logout` | Ends the session |

Routes that take `CurrentUser` (`routers/auth.py`) need the session cookie. Their
writes also need `Origin` to match the app and `X-CSRF-Token` from `/api/auth/session`.

## Prayer

Every route below takes `CurrentUser`. "Your voice" is the signed-in person's
reader, `female` or `male`.

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | `/api/me` | Email, voice, the last four characters of their OpenRouter key, whether the server can store keys, the latest kept phrase and the last passage prayed |
| PUT | `/api/me/voice` | `{"voice": "female" \| "male"}` |
| PUT | `/api/me/model-key` | `{"key": "sk-or-…"}`; checked with OpenRouter, stored encrypted, never returned |
| DELETE | `/api/me/model-key` | Forgets the key |
| GET | `/api/books` | The 66 books of the BSB with their chapter counts |
| GET | `/api/books/{code}/chapters/{n}` | That chapter's verses as text, for choosing |
| GET | `/api/passages` | Recorded passages, newest first; `ready` means recorded in your voice |
| POST | `/api/passages` | `{"book", "chapter", "first", "last"}` (up to 12 verses): finds or makes the passage. Costs nothing |
| GET | `/api/passages/{id}` | The passage, its phrases, and its recording in your voice, if any |
| POST | `/api/passages/{id}/recording` | Records it in your voice with your key, unless it is recorded already. `409` when you have no key or OpenRouter refuses it. While someone else records it, `recording.status` is `recording`: read the passage again |
| GET | `/api/recordings/{id}.mp3` | The recording, cached for a year |
| POST | `/api/prayers` | Saves a prayer. A retry with the same `Idempotency-Key` returns the first save |
| GET | `/api/prayers` | Your latest prayers, newest first |
| GET | `/api/prayers/streak?tz=` | In your IANA time zone: `today`, the `days` of the last 7 you prayed, how many days `in_a_row` you have prayed (still standing today if it reached yesterday), and your `longest` run. A prayer ending before 3 am counts for the day before |
| GET | `/api/scripture/search?q=` | Verses containing these words (Postgres full-text, English stems), best match first |

## Companion and outside agents

These routes need the person in the app; no agent can call them (`PERSON_ONLY`
in `services/tools.py`).

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET, PUT | `/api/agent-settings` | Each mode (`read_only` or `apply_directly`) and whether agents may read prayers, separately for the companion and for outside agents. Prayers are private by default |
| GET, POST | `/api/api-keys` | Keys for outside agents; the key is shown once on creation |
| DELETE | `/api/api-keys/{id}` | Revokes a key at once |
| GET | `/api/conversations` | The person's conversations, newest first |
| GET, PATCH | `/api/conversations/{id}` | One conversation's Turns; rename or archive it |
| POST | `/api/conversations/{id}/turns` | `{"id": <uuid>, "text"}`: saves the message and streams the reply as server-sent events: `tool_start`, `tool`, `text`, then `done` or `error`. Resending the same ID returns the same reply |

## MCP

`POST /mcp` is a stateless Streamable HTTP MCP server for outside agents, with a
Praystill API key or an OAuth access token as the Bearer token. It offers the same
tools as the companion (`services/tools.py`), under the outside agents' own mode and
privacy choice. Browsers (any `Origin`) are refused.

## OAuth

How an app such as Claude connects to `/mcp`. Public clients with PKCE S256, one scope
(`mcp`), identified by a Client ID Metadata Document.

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | `/.well-known/oauth-protected-resource`, also with `/mcp` | The MCP server and its authorization server; `/mcp`'s 401 names it |
| GET | `/.well-known/oauth-authorization-server` | The endpoints below and what they support |
| GET | `/oauth/authorize` | Checks the app, then redirects to the consent page `/connect/{id}`, or to `/connect/error?code=` |
| POST | `/oauth/token` | Redeems a code or refresh token, form-encoded |
| GET | `/api/oauth/requests/{id}` | Who is asking, for the consent page. Only the signed-in browser that started it: 403 elsewhere, 409 once answered, 410 after 10 minutes |
| POST | `/api/oauth/requests/{id}/approve` | `{"name"}`: connects the app. At most 10 an hour |
| POST | `/api/oauth/requests/{id}/deny` | Refuses it |

Both answers return `redirect_to`, where the browser goes next. Connections list in
`/api/api-keys` with a `client_host`, and are disconnected by the same DELETE as a key.
