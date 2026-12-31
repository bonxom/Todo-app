# Local development

Read this for setup, runtime configuration, or package commands. The [development workflow](workflow.md) lists delivery checks.

## Quick start

With Docker Compose and Node.js installed, run from the repository root:

```bash
make up
```

This creates `.env.local` with random JWT secrets on the first run, builds the app and starts MongoDB as a single-node replica set, the backend, frontend and notification worker. Open **http://localhost:3636** and register an account. The API is available at **http://localhost:4000**. The `orbit-local` Compose project has its own MongoDB volume; `backend/.env` and deployment stacks are not modified.

```bash
make status    # Service status
make logs      # Follow logs
make down      # Stop; database contents are retained
make up        # Start again or rebuild after code changes
```

For AI chat, fill `AI_API_KEY`, `AI_BASE_URL` and `AI_MODEL_NAME` in `.env.local`, then run `make up` again. Set `LOCAL_APP_PORT` or `LOCAL_API_PORT` in that file if the default ports are occupied. Configuration is preserved on repeated runs and excluded from Git. Host pnpm is not needed for this Docker path. `make help` lists package commands for native development and tests.

## Package setup

`backend/` and `frontend/` are separate projects with separate lockfiles and no root pnpm workspace. Use Node.js 22 and the pinned pnpm version in each `package.json` (currently `11.21.0`). Enable Corepack if needed and install from the committed lockfiles.

```bash
corepack enable
(cd backend && pnpm install --frozen-lockfile)
(cd frontend && pnpm install --frozen-lockfile)
```

## Run the app

Create `backend/.env` from [`backend/.env.example`](../backend/.env.example) if needed and provide MongoDB and local credentials. Start the packages in separate terminals from the repository root.

```bash
cd backend
pnpm run dev
```

```bash
cd frontend
VITE_SERVER_URL=http://localhost:3001 pnpm run dev
```

- Backend `dev` starts a `tsx` watcher on `127.0.0.1` and enables local MCP. `pnpm run start` runs `server.ts` without watching. Outside the dev script the default bind address is `0.0.0.0`. The default port is `3001`.
- Both standalone startup (`server.ts`) and Express initialization (`ensureAppReady()` in `app.ts`) validate server env and mandatory baseline developer skills (`getSkillRegistry()`, requiring `conversation` with `SKILL.md`) before connecting to MongoDB and serving `/healthz`. AI provider credentials are **not** required to pass `/healthz` readiness checks. Restart the backend process after editing `backend/skills/content/` so the immutable registry reloads.
- Vite listens on `0.0.0.0:5000` and has no local API proxy. Use `pnpm run preview` to serve the built frontend locally.
- `curl http://localhost:3001/healthz` checks API readiness after MongoDB connects.

## Suggested Replies browser verification

Use a disposable local MongoDB replica set. For Docker test containers, set `--ulimit nofile=65536:65536`; the low default can make WiredTiger abort with `Too many open files` during the package integration suite.

From `backend/`, start the existing isolated browser harness:

```bash
CHAT_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm exec tsx test/helpers/agentTaskCreationBrowserHarness.ts
```

From `frontend/`, run only A2 against that harness:

```bash
VITE_SERVER_URL=http://127.0.0.1:3011 ORBIT_REQUIRE_A2_HARNESS=1 pnpm exec playwright test e2e/agent-suggested-replies-live.spec.ts --workers=1
```

From `frontend/`, run A3 (compact clarification & explicit composer modes) and shared regressions against the same harness (`ORBIT_REQUIRE_A3_HARNESS=1` across `CHAT_BLOCK_MESSAGES_ENABLED=true` / `false`, plus `CHAT_SUGGESTED_REPLIES_ENABLED=true`):

```bash
VITE_SERVER_URL=http://127.0.0.1:3011 ORBIT_REQUIRE_A3_HARNESS=1 pnpm exec playwright test e2e/agent-compact-clarification-live.spec.ts e2e/agent-task-creation-live.spec.ts e2e/agent-developer-skills-live.spec.ts --workers=1
```

The browser harness also provisions an in-memory HTTP S3 fixture when `MINIO_ENDPOINT` is unset so custom clarification replies with attachments upload cleanly through the real endpoint without touching external object storage.

The enabled run skips its disabled-flag case intentionally. Stop/restart the backend harness with `CHAT_SUGGESTED_REPLIES_ENABLED=false`, then run the same command with `-g 'flag is disabled'` to verify that case. Screenshots use Playwright's per-test `test-results/` output directory (or the CLI `--output` directory).

With pinned pnpm 11, prefer `pnpm exec playwright test <file> ...` for filtering. `pnpm run test:e2e -- <file>` forwards a literal `--` and can collect unrelated suites instead of applying the intended file filter.

The whole E2E collection includes suites with separate live fixtures; an A2 harness alone cannot verify it. Run the existing [workspace and interactive UI harnesses](a2ui-task-proposals.md#verification) in their appropriate batches/configurations. Workspace and interactive fixtures both use port `4011`, so stop one before starting the other. Missing fixture metadata is a verification blocker, not a passing or skipped test result. Keep those results separate from A2 browser results.

## Environment variables

| Scope           | Variables and behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend startup | `MONGO_URI`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_EXPIRES_IN` (for example, `15m`), `JWT_REFRESH_EXPIRES_IN` (for example, `7d`), and `SALT_ROUNDS` (positive integer).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Backend options | `MONGO_NAME` selects the database. `ALLOWED_ORIGINS` accepts a comma-separated list that replaces the default REST CORS allowlist when supplied. `HOST` and `PORT` configure the standalone listener. `VERCEL` disables that listener when set. Chat UI capabilities are enabled when their feature flags are unset; explicit `false` disables a capability. Web search enables automatically when `BRAVE_SEARCH_API_KEY` is supplied, with an optional `WEB_SEARCH_ENABLED=false` opt-out. External MCP connectors (`GOOGLE_OAUTH_*`, `MICROSOFT_OAUTH_*`, `INTEGRATIONS_ENCRYPTION_KEY`, `INTEGRATIONS_PUBLIC_API_URL`, `INTEGRATIONS_FRONTEND_URL`) are optional; see [External MCP connectors](#external-mcp-connectors). |
| Admin rollout   | `/api/admin` endpoints require active-ADMIN sessions and live per-route capabilities; `ADMIN` alone grants none. Grant or revoke capabilities through the audited staff API; recovery uses the explicit staff-access migration. Reads require the matching read capability and mutations the manage capability. `LEGACY_SESSION_CUTOFF` is unset by default, which denies all unversioned tokens; an explicit single UTC ISO 8601 instant accepts a missing token version as zero only while server UTC time is strictly before it and only for stored `sessionVersion: 0`. Never make identity, ownership, status, role or revocation checks configurable.                                                                   |
| AI provider     | Set `AI_API_KEY`, `AI_BASE_URL`, and `AI_MODEL_NAME` for endpoints that invoke the AI provider.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Frontend        | `VITE_SERVER_URL` sets the base URL. Leave it unset in Docker to use same-origin `/api/` requests. `VITE_API_DEBUG=true` enables verbose Axios logging.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

For feature-specific environment variables, follow the linked operational guide in the [documentation index](README.md). Use test credentials for local verification and keep real `.env` files out of Git.

### External MCP connectors

Optional. When unset, Orbit boots normally and `/api/integrations` reports `configured: false` for each provider; no OAuth credentials are required for `/healthz` or any other feature.

| Env Var | Purpose | Validation |
| --- | --- | --- |
| `INTEGRATIONS_ENCRYPTION_KEY` | AES-256-GCM key for the per-user token vault. | Optional; when set must decode to exactly 32 bytes (64-char hex or base64), otherwise startup validation fails. |
| `INTEGRATIONS_PUBLIC_API_URL` | Public backend base URL used to build OAuth `redirect_uri` values. | Optional; when set must be `https://` or `http://` on `localhost`/`127.0.0.1`. |
| `INTEGRATIONS_FRONTEND_URL` | Frontend origin to redirect back to after OAuth callbacks. | Optional; when set must be a valid `http(s)` URL. |
| `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` | Google Cloud OAuth 2.0 Web Client credentials (Gmail read-only). | Google is `configured: true` only when both are set together with `INTEGRATIONS_ENCRYPTION_KEY`, `INTEGRATIONS_PUBLIC_API_URL`, and `INTEGRATIONS_FRONTEND_URL`. |
| `MICROSOFT_OAUTH_CLIENT_ID` / `MICROSOFT_OAUTH_CLIENT_SECRET` | Microsoft Entra ID App Registration credentials (Outlook Mail + Teams read-only). | Microsoft is `configured: true` only when both are set together with the three `INTEGRATIONS_*` vars above. |

Redirect URIs to register in provider consoles:

- Google: `${INTEGRATIONS_PUBLIC_API_URL}/api/integrations/google/callback`
- Microsoft: `${INTEGRATIONS_PUBLIC_API_URL}/api/integrations/microsoft/callback`

### Web search

Set `BRAVE_SEARCH_API_KEY` to make `orbit_web_search` available automatically. No `WEB_SEARCH_ENABLED=true` entry is needed. With no key and no override, the app starts with web search unavailable. `WEB_SEARCH_ENABLED=false` disables search even when a key is present; explicit `true` requires a nonempty key. The tool allows 20 network calls per turn and up to 5 results per query. Identical normalized queries use the per-turn cache without consuming another network call; the existing agent time budget still applies.

## Admin console and session migration

The frontend always registers `/admin`. Only `ADMIN` accounts see the link in the profile menu and sidebar. The `/api/admin` endpoints enforce session, role and capability checks. Local setup:

1. From `backend/`, run the idempotent access migration against the configured database:

   ```bash
   pnpm exec tsx scripts/migrate-admin-access.ts
   ```

   It backfills missing `status`, `sessionVersion` and `accessRevision` fields, initializes the `account-access` guard and indexes, and reports only counts. It exits nonzero without transactional MongoDB support or without at least one active admin. Running it again is a no-op on already-migrated rows.

2. Confirm at least one active `ADMIN` account can complete a fresh login. First-admin provisioning stays outside the console (for example, by updating a development account directly in MongoDB); repository fixtures are not a substitute for verifying login.

3. Admin capabilities are deny-by-default: an active `ADMIN` without an explicit grant can only call `GET /api/admin/capabilities`. Initialize staff access for local use with `pnpm exec tsx scripts/migrate-staff-access.ts --apply --recovery-account <ACCOUNT_OBJECT_ID>` to designate an explicit recovery admin, then grant only needed capabilities to other admins through the audited staff API. There is no global admin write switch.

4. Leave `LEGACY_SESSION_CUTOFF` unset to deny unversioned tokens. Only if a deployment explicitly needs a temporary window, set it to one UTC ISO 8601 instant covering the measured maximum pre-release access and refresh token lifetime, on every serving process, and remove the window after it expires. Unset or invalid configuration denies unversioned tokens.

Legacy `/api/users` CRUD methods are retired: authenticated active ADMIN receives `410`, non-admins `403`, and missing/invalid sessions `401`. Use `/api/admin` for account metadata, access actions and audit history, and `/api/auth` for self-service profile, password and USER self-deletion. The [Postman collection](../backend/Orbit_API.postman_collection.json) contains the retired-to-current mapping. Deployment preconditions and rollback steps are in the [deployment guide](deployment.md#admin-console-rollout-audit-retention-and-recovery).

## Docker Compose

From the repository root, with `backend/.env` configured:

```bash
docker compose up --build -d
docker compose down
```

The [Compose configuration](../docker-compose.yml) exposes Nginx at `http://localhost:3636` and the backend at `http://localhost:4000`. It also defines the notification worker using the backend image. [Nginx](../frontend/nginx.conf) proxies `/api/` to `backend:4000` and serves `index.html` for client-side routes. The backend and frontend use separate build contexts, lowercase `.dockerignore` files, and frozen pnpm lockfiles.
