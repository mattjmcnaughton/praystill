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
| GET | `/api/me?today=` | Email, voice, the last four characters of their OpenRouter key, whether the server can store keys, the latest kept phrase, the last passage prayed, where they stopped reading (`reading`) and how many passages are due to review on `today`, their own date (`memory_due`), the daily `reminder_times`, the `push_key` browsers subscribe with (`null` when the server sends no reminders), and every one of their `routines`, oldest first |
| PUT | `/api/me/voice` | `{"voice": "female" \| "male"}` |
| PUT | `/api/me/model-key` | `{"key": "sk-or-…"}`; checked with OpenRouter, stored encrypted, never returned |
| DELETE | `/api/me/model-key` | Forgets the key |
| PUT | `/api/me/reminders` | `{"times": ["07:00", "21:00"], "time_zone": "America/New_York"}`: up to three daily reminder times on that zone's wall clock |
| POST | `/api/push-devices` | `{"endpoint", "keys": {"p256dh", "auth"}, "time_zone"}`: keeps this browser's push subscription (Apple's, Google's, Mozilla's or Microsoft's push service only) and the phone's zone. The app sends it on every launch. `409` when the endpoint is another person's with other keys |
| DELETE | `/api/push-devices/{id}` | Stops reminders to that browser |
| GET | `/api/books` | The 66 books of the BSB with their chapter counts |
| GET | `/api/books/{code}/chapters/{n}` | That chapter's verses as text; verses of poetry also as their `lines` |
| GET | `/api/passages` | Recorded passages, newest first; `ready` means recorded in your voice |
| POST | `/api/passages` | `{"book", "chapter", "first", "last"}` (up to 12 verses): finds or makes the passage. Costs nothing |
| GET | `/api/passages/{id}` | The passage, its phrases, and its recording in your voice, if any |
| POST | `/api/passages/{id}/recording` | Records it in your voice with your key, unless it is recorded already. `409` when you have no key or OpenRouter refuses it. While someone else records it, `recording.status` is `recording`: read the passage again |
| GET | `/api/recordings/{id}.mp3` | The recording, cached for a year |
| POST | `/api/prayers` | Saves a prayer. A retry with the same `Idempotency-Key` returns the first save |
| GET | `/api/prayers` | Your latest prayers, newest first |
| GET | `/api/prayers/streak?tz=` | In your IANA time zone: `today`, the `days` of the last 7 you prayed, how many days `in_a_row` you have prayed (still standing today if it reached yesterday), and your `longest` run. A prayer ending before 3 am counts for the day before |
| GET | `/api/scripture/search?q=` | Verses containing these words (Postgres full-text, English stems), best match first |

## Reading and memorizing

The person's own place, highlights and reviews. No agent can call these
(`PERSON_ONLY`). `today` is the person's own date (`YYYY-MM-DD`), which decides
what is due; one more than a day from the server's is refused with `422`.

| Method | Path | Description |
| ------ | ---- | ----------- |
| PUT | `/api/reading` | `{"book", "chapter", "verse"}`: where the person read to |
| GET, PUT | `/api/books/{code}/chapters/{n}/highlights` | The chapter's highlighted verse numbers; `{"verses": [4, 5], "on": true}` highlights them or, with `false`, takes the highlight away. Replies with the chapter's highlights |
| GET | `/api/highlights` | Highlighted verses with their text, newest first |
| GET | `/api/memory?today=` | `due`: today's review, a new passage first (one a day) then the most overdue, up to ten, with phrases and the recording in your voice. `items`: every passage being memorized |
| POST | `/api/memory` | `{"book", "chapter", "first", "last", "today"}` (up to 12 verses): splits them into parts of up to three verses and 75 words. The first new part is due today; each later part waits until the one before has two panes lit |
| POST | `/api/memory/{id}/reviews` | `{"result": "good" \| "nearly" \| "again", "today"}`. The first review learns it (due tomorrow); then `good` lights a pane and waits 3, 7, 16, 35, 90 or 180 days, `nearly` repeats the wait, `again` drops two panes and returns tomorrow. A retry with the same `Idempotency-Key` counts once |
| DELETE | `/api/memory/{id}` | Stop memorizing it; a part waiting for it starts today |

## Routines

Practices prayed one after another, in the person's order. No agent can call
these (`PERSON_ONLY`). Everyone starts with Morning, Midday and Night, created at
first sign-in. They are read with `/api/me`.

A routine is `{"name", "part": "morning" | "midday" | "night" | "any", "off",
"skipped_on", "done_on", "steps"}`. Home offers the first routine that is not
`off` for the part of the day, else one for `any`. `skipped_on` and `done_on` are
the person's own dates. Each of up to eight steps is a practice with its
settings: `lectio` (`minutes` 10, 15 or 20; `passage` `next` or `choose`),
`word` (`minutes` 1, 5, 10, 15, 20 or 30; `word`), `examen` (`pace` `guided` or `own`,
`stretches`, `minutes` 5, 10 or 15), `memorize` (`new`) or `read`.

| Method | Path | Description |
| ------ | ---- | ----------- |
| POST | `/api/routines` | Make a routine; at most 12 |
| PUT | `/api/routines/{id}` | Replace a routine, including turning it off, skipping it for a day and marking it prayed |
| DELETE | `/api/routines/{id}` | Delete it |

## Without signing in

Anyone may pray with the starter passages in the woman's voice. The contemplative
prayer and the examen need no server. Nothing a guest does is saved or recorded.

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | `/api/guest/passages` | The starter passages (`starters.json`) that are recorded, with their phrases and audio. Other people's passages are never listed |
| GET | `/api/guest/recordings/{id}.mp3` | One of those recordings; any other is `404` |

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
