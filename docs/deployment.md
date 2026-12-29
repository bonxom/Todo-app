# GitHub Actions CI and deployment

The workflows are split by responsibility:

- `.github/workflows/ci.yml` runs automatically for pull requests targeting `main` and pushes to `main`. It validates the application; pull requests also build both Docker images without publishing them.
- `.github/workflows/cd.yml` never runs automatically. Start it from **Actions → CD → Run workflow** and select the branch or tag to deploy. It builds and publishes immutable commit-SHA tags plus `latest`, then deploys the SHA-tagged images over SSH.

The CD workflow begins with image publishing and does not repeat CI validation. Deploy only a ref whose CI checks have passed. Production deployments are serialized, so a second manual run will not execute concurrently with one already in progress.

## GitHub secrets

Configure `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` as repository secrets because the image-publishing jobs use them. Configure the `DEPLOY_*` values as secrets in a GitHub environment named `production` (repository secrets also work, but environment secrets provide tighter deployment scoping):

| Secret               | Purpose                                                                                  |
| -------------------- | ---------------------------------------------------------------------------------------- |
| `DOCKERHUB_USERNAME` | Docker Hub account or organization that owns `todoapp-backend` and `todoapp-frontend`    |
| `DOCKERHUB_TOKEN`    | Docker Hub access token with push access; the server also uses it to pull private images |
| `DEPLOY_HOST`        | Production server hostname or IP address                                                 |
| `DEPLOY_USER`        | SSH user with Docker access                                                              |
| `DEPLOY_PORT`        | SSH port; optional, defaults to `22`                                                     |
| `DEPLOY_PATH`        | Absolute deployment directory on the server, for example `/home/deployer/todoapp`        |
| `DEPLOY_SSH_KEY`     | Private key matching a public key in the server user's `authorized_keys`                 |
| `DEPLOY_KNOWN_HOSTS` | Trusted known-hosts entry for the server                                                 |

Generate the known-hosts value from a trusted network and verify its fingerprint before saving it:

```bash
ssh-keyscan -p 22 your-server.example.com
```

The optional repository variable `DOCKER_PLATFORM` selects the target architecture. It defaults to `linux/amd64`; use `linux/arm64` for an ARM server.

## Server prerequisites

Install Docker Engine and the Docker Compose plugin. Add `DEPLOY_USER` to the Docker group or otherwise grant it permission to run Docker commands.

The workflow uploads `docker-compose.prod.yml`, but deliberately does not upload application secrets. Create the backend environment file once on the server:

```text
<DEPLOY_PATH>/backend/.env
```

Populate it with the variables documented in `backend/.env.example`, including MongoDB, JWT, and optional AI settings. The deployment stops before replacing containers if this file is missing.

Create the two Docker Hub repositories before the first deployment if the account does not create repositories automatically:

- `todoapp-backend`
- `todoapp-frontend`

For safer production releases, configure a protected GitHub environment named `production` and require approval before deployment.

## General Agent Defaults, Verification, and Rollback

Chat UI capabilities (task proposals, composition, interactive actions, forms, contextual actions, block messages, progressive delivery, surface updates, and suggested replies) are enabled when their environment flags are unset. Deploy matching backend/frontend builds and skill assets. No `=true` entries are needed for normal operation. Existing explicit `false` entries still disable their features; remove those entries to adopt the defaults. See [capability overrides and dependencies](a2ui-task-proposals.md#backend-environment-variables).

1. **Verify:** Confirm `/healthz` returns `200 {"ok":true}`, `/api/ai/conversations/capabilities` advertises the expected capabilities, and a canary turn renders correctly. Monitor `agent_turn_metrics` and `suggested_reply_publication_metrics`.
2. **Disable a capability:** Set its flag to `false` through the deployment's configuration process and restart the backend. Suggested Replies remains independent of the A2UI parent gates. Preserve stored history, receipt recovery, and v3-aware readers when disabling contextual actions.
3. **Image/skill rollback:** Deploy a compatible previous immutable commit-SHA Docker image and check readiness/capabilities again. Keep v3-aware readers for stored contextual forms. Never edit production secrets or real environment files from automated scripts.

Web search automatically enables when `BRAVE_SEARCH_API_KEY` is configured; `WEB_SEARCH_ENABLED=false` opts out. An explicit `WEB_SEARCH_ENABLED=true` still requires a valid nonempty key. The web tool permits up to 20 network calls per turn (cached identical queries do not consume another call), with the existing time budget and up to 5 results per query.

## Admin console rollout, audit retention and recovery

No real deployment is performed by this delivery; the steps below are the operator procedure to follow against the target deployment.

**Launch settings (both default off, independently reversible).**

- Frontend navigation: build the frontend image with `--build-arg VITE_ADMIN_CONSOLE_ENABLED=true` (the `frontend/Dockerfile` argument defaults to `false`; Vite settings are baked in at build time, so changing it requires a rebuild and new image tag). Off exposes no `/admin` route, navigation entry or admin queries. It never authorizes a request.
- Backend mutations: set `ADMIN_WRITES_ENABLED=true` (exact match) in `backend/.env` and restart the backend. Unset or any other value rejects all five access actions with `403` after authentication and authorization and writes nothing. Reads remain available to active `ADMIN` accounts protected by session checks.
- Keep `LEGACY_SESSION_CUTOFF` unset to deny all unversioned tokens. If a temporary window is explicitly configured, deploy the same single UTC ISO 8601 cutoff to every API, worker and stream handler and remove it after it expires. Never make identity, ownership, status, role or revocation checks configurable.

**Prerequisites and migration.** Run from `backend/` against the target database:

```bash
pnpm exec tsx scripts/migrate-admin-access.ts
```

The migration is idempotent: it batches missing `status`/`sessionVersion`/`accessRevision` values, preserves nonzero counters, initializes the `account-access` guard and indexes, and reports only counts. It exits nonzero without transaction support (MongoDB replica set) or without an active admin. Run it twice on a rehearsal copy and confirm the second run is a no-op before production. Do not repair ambiguous ownership automatically, and do not log personal content. Before enabling either console setting, record: the named operator who owns audit retention and cleanup; the measured maximum pre-release access and refresh token lifetime and last old issuer time (deciding cutoff or unset); the migration and index review; the external `/api/users` consumer inventory; and a fresh login by a usable active first admin (provisioning stays outside the console).

**Rollout order.** 1) Ship compatible session readers and versioned token issuers to all API instances, workers and stream handlers; drain old handlers. 2) Run the migration and verify an active admin can log in fresh. 3) Verify personal isolation on REST, Agent, MCP and A2UI for both roles, and that retired `/api/users` CRUD returns `401`/`403`/`410` with no data. 4) Enable reads/navigation with the frontend build argument; verify direct links, reload, return to Orbit and that old tokens fail after any action. 5) Only with the above verified and 365-day audit retention confirmed, enable `ADMIN_WRITES_ENABLED=true` on every API instance.

**Immutable audit retention.** Successful access changes insert one immutable metadata-only record into `admin_audit_events` (actor ID, target ID, action, bounded reason, request ID, constrained before/after snapshots, UTC timestamp) in the same transaction as the account change; audit insert failure rolls back the change. Records are independent of account deletion hooks and retain IDs after deletion. Names, usernames, emails, login identifiers, searches, bodies, tokens, content and credentials must never enter audit records or operational, HTTP, access, proxy or error logs. The platform operator owns retention and configures cleanup of records older than 365 days before rollout; application code exposes no edit, delete or export controls.

**Recovery and backout.** In an incident, first set `ADMIN_WRITES_ENABLED=false` on all backends and rebuild/redeploy the frontend with the argument off (omit it or `false`). This removes navigation and blocks mutations while retaining ownership, session, suspension, role and audit enforcement; reads still enforce active-ADMIN and session checks. Never roll back to handlers that ignore suspended accounts, bypass personal ownership or accept unversioned tokens after the cutoff. Leave `LEGACY_SESSION_CUTOFF` unset (or redeploy the same explicit UTC cutoff everywhere), and remove optional-claim compatibility only after a configured window expires. Backout of the data migration is additive: keep the migrated `status`, `sessionVersion`, `accessRevision`, normalized keys, `account-access` guard, indexes and `admin_audit_events` in place; never drop audit records or reset fields to restore access, and redeploying older handlers that ignore these fields is unsafe while versioned sessions or admin writes are active. Lost admin access is recovered by a fresh login of a valid active admin, or by a controlled, audited database update performed by the operator (the last-active-admin invariant prevents removing the final active admin through the console). Then re-enable writes and navigation one at a time. Audit for every prior action remains queryable.
