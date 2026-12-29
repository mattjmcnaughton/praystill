# Stack decisions

Agreed on 2026-12-28, except where marked as assumed. Praystill is built and deployed the way
[Koach](https://github.com/mattjmcnaughton/koach) is.

| Part | Choice |
| --- | --- |
| App | A web app added to the iPhone home screen: React, TypeScript, Vite, Tailwind, TanStack Router and Query |
| Server | FastAPI |
| Database | Postgres on Neon, direct endpoint, `ssl=verify-full`. `praystill_owner` migrates from an orb; `praystill_app` is the only credential on the Box |
| Sign-in | Auth0, with an email allowlist |
| Hosting | The Amp Box `mattjmcnaughton/apps`, at `praystill.mattjmcnaughton.com` |
| Scripture | The Berean Standard Bible (public domain), loaded into Postgres once |
| Telemetry | None for now; examen notes are private |

## Audio

- **Record once.** Only spoken words are recorded; silence and bells are added when a
  prayer is put together. A passage is recorded the first time someone chooses it.
- **Files on the Box, index in Neon.** Recordings go in the deployment's data directory,
  which survives redeploys. A row holds each one's voice, settings, exact text, word
  times and cost.
- **One reader per lectio.** The same recording is read four times with growing pauses.
- **One audio file per prayer.** An iPhone stops sound a page makes live when it locks,
  but keeps playing a file, so each prayer is stitched into one file and the screen
  follows its position.
- **Two readers, chosen by each person.** A woman's voice (ElevenLabs v4 `sarah`) and a
  man's (`george`), both on OpenRouter's zero data retention list. A passage is recorded
  once per voice. The guide's own lines ship with the app in both voices.
- **Phrases end at real silences.** The voice's word times only say where to look; each
  phrase ends at the nearest silence of 80 ms or more, as in the voice lab.
- **ffmpeg is installed on the Box** (Ubuntu's package, with `rubberband`), not shipped in
  the release. A replacement Box needs it installed again.

[The voice lab](../../explore/voice-lab/README.md) records what we learned about voices.

## OpenRouter keys

Each person has their own OpenRouter key, as in Koach
([ADR 0007](https://github.com/mattjmcnaughton/koach/blob/main/docs/adrs/0007-per-user-model-keys.md)).
Recordings are shared, so a passage is paid for once, by whoever chooses it first.

## Assumed, not tested

- **Sound keeps playing on a locked iPhone for a full-length prayer.** If it turns out
  not to, wrap the same app with Capacitor for Apple's background audio setting.

## Companion and MCP

Built the way Koach is (its ADRs 0003, 0004, 0008, 0017 and 0020), at Praystill's size:

- **One tool catalog** (`services/tools.py`) for the built-in companion and the MCP
  server at `/mcp`. Each tool calls the same operation as its API route
  (`services/library.py`); a test fails when an operation has neither a tool nor a
  place on `PERSON_ONLY`.
- **pydantic-ai behind one model seam** (`services/models.py`): the person's own
  OpenRouter key, zero data retention endpoints, and a deterministic stub for tests.
- **Replies stream over server-sent events** and outlive the request, saved Turn by
  Turn in conversations.
- **Two modes, Read only and Apply directly**, one for the companion and one for
  outside agents. No Ask first: nothing in Praystill needs a pending offer yet.
- **Prayers are private from agents by default.** What an agent reads reaches its
  model provider, so the person turns it on, separately for each kind of agent.
- **Apps connect to MCP through OAuth; scripts use API keys.** Praystill is its own
  authorization server for `/mcp` (`services/oauth.py`), as Koach is (its ADR 0011).
  Auth0 still only signs people in. A connection is an `api_key` row, so the outside
  agents' mode, the privacy choice, the allowlist and revoking apply to it as to a key.
- **Apps identify by Client ID Metadata Document.** Claude publishes one. There is no
  dynamic registration, so an app that needs it cannot connect yet. Praystill fetches a
  URL anyone can choose, so `services/oauth_metadata.py` reaches public addresses only.
- **Tokens are short and rotate.** Access tokens last an hour, refresh tokens 90 days
  from their last use, and replaying a used code or refresh token ends the connection.

## Reminders

Built the way Koach is (its ADR 0018), which ported Aleph's Web Push:

- **Web Push to the Home Screen app,** with a hand-written sender over
  `cryptography`, `joserfc` and `httpx` (`services/push.py`), tested against RFC 8291's
  own vector. iOS offers push only to a Home Screen app, and only after a tap.
- **Up to three times a day,** always sent, and a tap opens the app. The time zone is
  the phone's, sent again on every launch, so reminders follow a traveller.
- **A 5-minute tick inside the web process holds the schedule in memory** and queries
  Neon only when a reminder is due, so Neon's compute suspends between reminders.
  Aleph's hourly scan would wake it 24 times a day; checking the database every tick
  would keep it awake all day.
- **A claim row makes each reminder go once,** across ticks, restarts and machines. A
  reminder more than 2 hours late, after a deploy or a pause, is dropped.
- **Reminder settings are the person's only,** on `PERSON_ONLY`: no agent sets them.
