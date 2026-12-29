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
