# Deploying praystill to an Amp Box

praystill deploys as one deployment on an [Amp Box](https://ampcode.com/docs/boxes).
`amp boxes deploy` builds a self-contained release in the orb it runs in and the Box
switches to it; the Box never builds and never sees the source tree.

## What runs where

| Piece | Where | Notes |
| --- | --- | --- |
| Build | The orb running `amp boxes deploy` | `scripts/box-build.sh` builds a relocatable CPython 3.12, the locked runtime dependencies and the praystill wheel with the built SPA into `box-release/`. |
| Web service | Box deployment, service `web` | Defined in `.amp/box.yaml`. Uvicorn access logs are off, because query strings can carry OAuth codes. |
| Deploy target | `.amp/box-deploy.json` | Written by the first deploy: Box, deployment name, branch and domain. Commit it. |
| Database | Neon Postgres | `praystill_owner` runs migrations from an orb and never reaches the Box. `praystill_app` is the restricted runtime login in the Box's `DATABASE_URL`. |

## First deploy

Pick or create a Box (one Box hosts many apps), then from this checkout:

```sh
amp boxes deploy --on <namespace>/<box> --name praystill
# optionally --domain praystill.<your domain> and --private
```

Commit and push the `.amp/box-deploy.json` it writes. Set configuration (below), then
deploy again.

## Configuration

Configuration lives on the deployment, never in Git. From an orb, set it with
`manage_amp` (topics `secrets` and `environment_variables`, scope `box`, with the Box
and deployment); changes take effect on the next deploy. Amp sets `PORT`,
`AMP_DEPLOYMENT_URL` and `AMP_DEPLOYMENT_DATA_DIRECTORY` itself.

Sign-in (OIDC, such as an Auth0 application with the callback
`<deployment URL>/api/auth/callback`):

- Secrets `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_ALLOWED_EMAILS` (a JSON list,
  such as `["me@example.com"]`; case does not matter) and `BROWSER_CSRF_SECRET`
  (32+ random characters).
- Environment variable `OIDC_ISSUER`, exactly as the discovery document reports it,
  with the trailing `/`.
- The browser origin defaults to `AMP_DEPLOYMENT_URL`. A public HTTPS origin turns
  off `/docs` and `/openapi.json` and uses `__Host-` cookies.

The Auth0 application is `praystill`. It accepts only the callback
`https://praystill.mattjmcnaughton.com/api/auth/callback`, so sign-in works only when
the deployment's origin is that domain.

The credentials are secrets on the Amp project `mattjmcnaughton/praystill`, so its orbs
have them: `PRAYSTILL_OWNER_DATABASE_URL`, `PRAYSTILL_APP_DATABASE_URL`,
`PRAYSTILL_OIDC_CLIENT_ID`, `PRAYSTILL_OIDC_CLIENT_SECRET`,
`PRAYSTILL_OIDC_ALLOWED_EMAILS`, `PRAYSTILL_BROWSER_CSRF_SECRET`,
`PRAYSTILL_MODEL_KEY_ENCRYPTION_KEY` and `PRAYSTILL_MATT_OPENROUTER_KEY`. The prefix
keeps a development server from using the production database by accident. Copy each one
to the deployment under its unprefixed name (`PRAYSTILL_APP_DATABASE_URL` becomes
`DATABASE_URL`), except two that never go there: the owner's URL and Matt's OpenRouter
key, which the app keeps encrypted in his account.

To let someone in, add their email to `OIDC_ALLOWED_EMAILS` and redeploy. A person
sent back to `/?refused=1` has an unverified email or one not on the list.

- Secret `MODEL_KEY_ENCRYPTION_KEY`: a Fernet key that encrypts each person's
  OpenRouter key (`uv run python -c "from cryptography.fernet import Fernet;
  print(Fernet.generate_key().decode())"`). Without it nobody can save a key, so no
  new passage is recorded. Changing it makes every saved key unreadable: people add
  theirs again.
- Secret `VAPID_PRIVATE_KEY`: the key reminders are signed with (Web Push, as in
  Koach), made with `uv run python -c "from praystill.services.push import
  new_private_key; print(new_private_key())"`. Without it the server sends no
  reminders and Settings doesn't offer them. Changing it orphans every phone's
  subscription until the app is next opened, which registers it again.
  Reminders tick every 5 minutes inside the web service and query Neon only
  when one is due, so Neon still suspends between them.
- Recordings are written under `AMP_DEPLOYMENT_DATA_DIRECTORY/recordings`, which
  survives redeploys. Losing them costs a re-recording, a cent or two a passage; their
  rows in `recording` then point at missing files, so delete those rows too.
- Secret `DATABASE_URL`: the `praystill_app` URL on Neon's direct (not pooled)
  endpoint, `postgresql+asyncpg://praystill_app:<password>@<endpoint>/<db>?ssl=verify-full`.
  `.amp/box.yaml` points `PGSSLROOTCERT` at the system CA bundle.

## Database: Neon with a restricted runtime role

The Neon project is `praystill` (`shiny-dew-91225619`): Postgres 16, the version CI
tests against, in `aws-us-east-1` with 7 days of history. Its default role is
`praystill_owner`: it owns the schema and runs migrations, and its credential stays
in orbs. The app connects as `praystill_app`, which can read
and write rows but cannot change the schema, so a compromised or buggy app cannot run
DDL. The roles were set up once, as the owner, with:

```sql
CREATE ROLE praystill_app LOGIN PASSWORD '<generated>';
GRANT USAGE ON SCHEMA public TO praystill_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO praystill_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO praystill_app;
-- Tables and sequences the owner creates later get the same grants.
ALTER DEFAULT PRIVILEGES FOR ROLE praystill_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO praystill_app;
ALTER DEFAULT PRIVILEGES FOR ROLE praystill_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO praystill_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
-- After the first migration: the app reads the schema revision but never sets it.
REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM praystill_app;
```

Check it: as `praystill_app`, `CREATE TABLE probe (id int)` must fail with
`permission denied for schema public`.

Migrate from an orb with the owner credential, never from the Box:

```sh
PGSSLROOTCERT=/etc/ssl/certs/ca-certificates.crt \
DATABASE_URL="$PRAYSTILL_OWNER_DATABASE_URL" \
just migrate
```

Load the Bible once, also with the owner credential. It does nothing if the verses
are already there:

```sh
PGSSLROOTCERT=/etc/ssl/certs/ca-certificates.crt \
DATABASE_URL="$PRAYSTILL_OWNER_DATABASE_URL" \
uv run python -m praystill.load_bible
```

## Deploying

Deploys ship pushed code only. Follow these steps in order for every deploy:

1. **Ship only tested code.** The commit you mean to deploy is on `main` and its CI
   passed.
2. **Bring the deploy branch up to date.** If `.amp/box-deploy.json` deploys a branch
   other than `main`, merge tested `main` into it and push it first:
   `git fetch origin && git switch <branch> && git merge origin/main && git push`.
   Otherwise `amp boxes deploy` ships whatever that branch last held.
3. **Order the migration against the switch,** so `/readyz` never fails:
   - *Expand-only* migrations (new tables, nullable or defaulted columns, indexes)
     go **before** the deploy. The running code ignores what it doesn't know, and
     `/readyz` accepts a database ahead of the code's `MIN_SCHEMA_REVISION`.
   - *Contract* migrations (dropping or renaming a column, `NOT NULL` on an existing
     column, narrowing a type) take two deploys. First deploy code that works on
     both the old and the new schema, then migrate, then remove the old path in a
     later change.
   - Never deploy code whose `MIN_SCHEMA_REVISION` is ahead of the database: it
     answers 503 `schema incompatible` until you migrate.
4. **Deploy:** `amp boxes deploy`.
5. **Confirm the deployed tree contains your commit,** then that it is ready:

   ```sh
   amp boxes deployments <namespace>/<box>   # status "ready", deployedCommitSHA
   git fetch origin && git merge-base --is-ancestor <your commit> <deployedCommitSHA> && echo contained
   curl -s https://<deployment URL>/readyz   # {"status":"ready"}
   ```

If the services do not come up, the deploy switches back to the previous release and
fails; that release keeps serving.

## Debugging

```sh
amp boxes deployments <namespace>/<box>            # status, ID, port, commit
amp boxes exec <namespace>/<box> --deployment praystill \
  'curl -s localhost:<port>/healthz; echo; curl -s localhost:<port>/readyz'
amp boxes exec <namespace>/<box> \
  'sudo journalctl -u amp-box-deploy-<deployment-id>-svc-web.service -n 200 --no-pager -o cat'
```

- `/readyz` `"database": "unreachable"`: check `DATABASE_URL`, the database's status
  and TLS.
- `/readyz` `"schema incompatible"`: the database is behind `MIN_SCHEMA_REVISION`;
  run the migration.

Settings validation errors can echo configuration values, such as connection URLs.
Redact logs before pasting them anywhere. If the deployment holds personal data, do
not start Amp threads on it or turn on the review widget: both can read live data.
