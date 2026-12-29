# Praystill

A quiet place to pray with scripture. Praystill guides three old ways of praying, reads the
Bible aloud slowly, and leaves room for silence. It runs in the browser on a phone or a
computer, at **[praystill.mattjmcnaughton.com](https://praystill.mattjmcnaughton.com)**.

![The landing page: "Be still, and pray." on a plastered wall lit by a window](docs/images/landing.jpg)

## Three ways to pray

<p>
  <img src="docs/images/lectio.jpg" width="32%" alt="Lectio divina: Psalm 130 appears phrase by phrase as it is read">
  <img src="docs/images/contemplative.jpg" width="32%" alt="Contemplative prayer: the word peace on the wall">
  <img src="docs/images/examen.jpg" width="32%" alt="The examen: moving the window light back through the day">
</p>

- **Lectio divina.** Hear a short passage four times, with a longer silence after each
  reading, and keep the phrase that stays with you.
- **Contemplative prayer,** also called centering prayer. Choose one word and rest in
  silence. Touch the wall to ring a bell when your mind wanders.
- **Examen.** Look back on the day with God in five steps, hands-free or at your own pace,
  with gentle stretches if you like.

You can pray all three without an account, including lectio with a set of well-known
parables, psalms and other passages. Nothing you do as a guest is saved.

## With an account

<p>
  <img src="docs/images/read.jpg" width="32%" alt="Reading John 15">
  <img src="docs/images/memorize.jpg" width="32%" alt="Three passages to review today">
  <img src="docs/images/companion.jpg" width="32%" alt="The companion, asking what you would like help with">
</p>

- **Read** the whole Bible, highlight verses and return to your place.
- **Memorize** passages with short reviews, spaced further apart as you learn them.
- **Choose any verses** for lectio and have them recorded.
- **Look back** on your prayers, the phrases you kept and the days you prayed.
- **Get reminders** to pray at the times you choose.
- **Ask the companion** to find a passage or explain a practice. Claude and other agents
  can connect over MCP. Your prayers stay private from both unless you share them.

Accounts are by invitation for now. The scripture is the
[Berean Standard Bible](https://berean.bible/), which is in the public domain.

## How the audio works

Only spoken words are recorded. The app adds the silences and bells when a prayer begins,
so one recording serves a prayer of any length.

A passage is recorded the first time someone chooses it, in a woman's or a man's voice,
through [OpenRouter](https://openrouter.ai/) with that person's own key. After that it is
shared, so it is paid for once. The guide's own lines ship with the app.

## Run it yourself

You need Python 3.12+, [uv](https://docs.astral.sh/uv/), [just](https://just.systems/),
[Docker](https://www.docker.com/), [Node.js](https://nodejs.org/) 20+ and
[pnpm](https://pnpm.io/).

```sh
uv sync --dev
cp .env.example .env
(cd src/praystill/web/frontend && pnpm install)

docker compose up -d                      # Postgres
just migrate
uv run python -m praystill.load_bible     # about 8 MB, once
just dev                                  # backend and frontend
```

Contemplative prayer and the examen work right away. Signing in needs an OIDC provider, and
recording passages needs `ffmpeg` and an OpenRouter key; see
[docs/development.md](docs/development.md). To see every screen with sample data and no
server, run `pnpm storybook` in `src/praystill/web/frontend`.

Run `just gate` before you push. `just gate-expensive` adds the integration and browser
tests that CI runs.

## Built with

FastAPI and Postgres behind a React app. More detail:

- [Architecture](docs/architecture.md)
- [Stack decisions](docs/technical/stack.md)
- [API](docs/api.md)
- [Development](docs/development.md)
- [Deployment](docs/box-operations.md)
- [Frontend](src/praystill/web/frontend/README.md)

## License

[MIT](LICENSE)
