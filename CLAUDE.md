# CLAUDE.md

A prayer app for lectio divina, contemplative prayer and the examen

Python web application using FastAPI, uvicorn, uv, ruff, ty, and pytest. Frontend lives in `src/praystill/web/frontend/`.

## Quick Reference

| Command | Purpose |
| ------- | ------- |
| `just fmt` | Check formatting (backend + frontend) |
| `just fmt-fix` | Fix formatting (backend + frontend) |
| `just lint` | Check linting (backend + frontend) |
| `just lint-fix` | Fix linting (backend + frontend) |
| `just typecheck` | Run type checker (backend + frontend) |
| `just test-unit` | Run unit tests (backend + frontend) |
| `just test-integration` | Run integration tests |
| `just test-e2e` | Run e2e tests |
| `just test-all` | Run all tests |
| `just test-external` | Run tests hitting external services |
| `just gate` | Fast pre-push check (fmt + lint + typecheck + test-unit) |
| `just gate-expensive` | Full check (gate + integration + e2e) |
| `just gate-external` | Everything (gate-expensive + external) |
| `just dev` | Start backend and frontend dev servers |
| `just dev-be` | Start backend dev server only |
| `just dev-fe` | Start frontend dev server only |
| `pnpm --dir src/praystill/web/frontend storybook` | Every screen in isolation |

All formatting, linting, typecheck, test-unit, and gate targets have `-be` and `-fe` variants (e.g. `just fmt-be`, `just fmt-fe`).

## Project Structure

```
src/praystill/
  app.py                    # FastAPI app factory
  config.py                 # Pydantic-settings based config
  logging.py                # structlog setup
  routers/                  # HTTP endpoint definitions
    health.py               # /healthz, /readyz
  controllers/              # Request orchestration
  services/                 # Business logic
  dtos/                     # Pydantic request/response models
  web/                      # Frontend integration
    serve.py                # Static file serving for production
    frontend/               # Frontend application (its README covers the design)
  db.py                     # Async engine/session setup
  models/                   # SQLAlchemy models
  repositories/             # Data access layer
tests/
  unit/                     # Unit tests
  integration/              # Integration tests
  e2e/                      # End-to-end tests
explore/                    # Spikes outside the app (voice-lab); not built, checked or deployed
```

## Key Conventions

- Source code lives in `src/praystill/` (src layout).
- **Layering:** routers -> controllers -> services -> repositories -> models. `controllers/`, `services/` and `dtos/` ship empty — add the first module
  when you add the first feature. `routers/health.py` deliberately answers
  directly: a liveness probe has no business logic to orchestrate.
- **DTOs** are Pydantic models for API I/O, always separate from DB models.
- **Frontend** lives in `src/praystill/web/frontend/`, from the `frontend-react` template.
- Tests are organized by type in `tests/unit/`, `tests/integration/`, `tests/e2e/`.
- Use `@pytest.mark.external` for tests that hit external services.
- All config is in `pyproject.toml` — no separate config files.
- Backend: `just dev-be`. Frontend: `just dev-fe`. Both: `just dev`.

## Privacy and committing

**Only synthetic data and no credentials may be committed.** Assume the repository is
public. Everything in Git (source, tests, fixtures, mocks, docs, screenshots,
recordings, commit messages and PR text) must be invented for the purpose:

- Never commit data read from production, a live deployment, its database or a
  provider: exports, dumps, API responses, traces or logs, even "anonymized".
- Use `example.test` addresses and invented names, amounts and dates. Do not derive
  examples from anyone's real data.
- Record screenshots and demos only against synthetic data.
- Never commit credentials: tokens, API keys, client secrets, connection strings.
- Stage explicit paths and read the staged diff before committing. A later deletion
  commit does not remove a leak from history.

`tests/unit/test_synthetic_data_only.py` (in `just gate`) rejects tracked exports, dumps, recordings, key files, non-example emails and common credential formats, and CI runs gitleaks over the whole history. Neither can tell a real name or amount from an invented one, so the rule still applies.

## More Information

- `docs/architecture.md` — read before adding new modules or changing project structure
- `docs/development.md` — read for environment setup, debugging, or common tasks, and its "Measure first" section before changing a screen's reads, a list endpoint or a write
- `docs/api.md` — API endpoint reference
- `docs/technical/stack.md` — what was decided and why, including how audio is made; read before audio work
- `docs/box-operations.md` — read before deploying to or debugging the Amp Box deployment
