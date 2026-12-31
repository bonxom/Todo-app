# GitHub Actions CI and deployment

The workflows are split by responsibility:

- `.github/workflows/ci.yml` runs automatically for pull requests targeting `main` and pushes to `main`. It validates the application; pull requests also build both Docker images without publishing them.
- `.github/workflows/cd.yml` runs on pushes to `main` and can also be started manually with **Actions → CD → Run workflow** for a selected branch or tag. It builds and publishes immutable commit-SHA tags plus `latest`, then deploys the SHA-tagged images over SSH.

The CD workflow begins with image publishing and does not repeat CI validation or run any data migration. Deploy only a ref whose CI checks have passed, and perform required migrations explicitly before enabling rollout flags. Production deployments are serialized, so a second run will not execute concurrently with one already in progress.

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

**Console access and write settings.**

- Frontend navigation: `/admin` is always registered behind authentication and role checks. Only `ADMIN` accounts see the profile menu and sidebar links. Navigation never authorizes API requests.
- Backend mutations: `/api/admin` routes require an active-ADMIN session and the route's live capability. `ADMIN` alone grants no capabilities; reads require the matching read capability and mutations require the matching manage capability (for example `accounts.manage`, `quotas.manage`, `announcements.manage`, `controls.manage`, `skills.manage`, `staff.manage` or `accounts.managePlans`). Grant capabilities only through the audited staff API; without the capability a mutation returns `403` after authentication and writes nothing. System skills also require `SYSTEM_SKILLS_CATALOG_ENABLED=true`. Reads remain available to authorized active `ADMIN` accounts protected by session checks and live capabilities.
- Keep `LEGACY_SESSION_CUTOFF` unset to deny all unversioned tokens. If a temporary window is explicitly configured, deploy the same single UTC ISO 8601 cutoff to every API, worker and stream handler and remove it after it expires. Never make identity, ownership, status, role or revocation checks configurable.

**Prerequisites and migration.** Run from `backend/` against the target database:

```bash
pnpm exec tsx scripts/migrate-admin-access.ts
```

The migration is idempotent: it batches missing `status`/`sessionVersion`/`accessRevision` values, preserves nonzero counters, initializes the `account-access` guard and indexes, and reports only counts. It exits nonzero without transaction support (MongoDB replica set) or without an active admin. Run it twice on a rehearsal copy and confirm the second run is a no-op before production. Do not repair ambiguous ownership automatically, and do not log personal content. Before rollout, record: the named operator who owns audit retention and cleanup; the measured maximum pre-release access and refresh token lifetime and last old issuer time (deciding cutoff or unset); the migration and index review; the external `/api/users` consumer inventory; and a fresh login by a usable active first admin (provisioning stays outside the console).

**Rollout order.** 1) Ship compatible session readers and versioned token issuers to all API instances, workers and stream handlers; drain old handlers. 2) Run the migration and verify an active admin can log in fresh. 3) Verify personal isolation on REST, Agent, MCP and A2UI for both roles, and that retired `/api/users` CRUD returns `401`/`403`/`410` with no data. 4) Sign in as an authorized admin and check console reads and navigation; verify direct links, reload, return to Orbit and that old tokens fail after any action. 5) Only with the above verified and 365-day audit retention confirmed, grant the required capabilities to explicitly authorized admins through the audited staff API while other admins remain ungranted.

**Immutable audit retention.** Successful access changes insert one immutable metadata-only record into `admin_audit_events` (actor ID, target ID, action, bounded reason, request ID, constrained before/after snapshots, UTC timestamp) in the same transaction as the account change; audit insert failure rolls back the change. Records are independent of account deletion hooks and retain IDs after deletion. Names, usernames, emails, login identifiers, searches, bodies, tokens, content and credentials must never enter audit records or operational, HTTP, access, proxy or error logs. The platform operator owns retention and configures cleanup of records older than 365 days before rollout; application code exposes no edit, delete or export controls.

**Recovery and backout.** In an incident, first remove delegated manage capabilities through the audited staff API (`POST /api/admin/staff/:id/grants`) so those mutations return `403` while retaining ownership, session, suspension, role and audit enforcement; reads still enforce active-ADMIN and session checks. If the UI also needs rollback, redeploy a previous frontend release compatible with the current API and session checks. For a binary rollback, deploy a compatible release that enforces live per-route capabilities and the current session checks; never roll back to handlers that ignore suspended accounts, bypass personal ownership, accept unversioned tokens after the cutoff or rely on a retired global write flag. Leave `LEGACY_SESSION_CUTOFF` unset (or redeploy the same explicit UTC cutoff everywhere), and remove optional-claim compatibility only after a configured window expires. Backout of the data migration is additive: keep the migrated `status`, `sessionVersion`, `accessRevision`, normalized keys, `account-access` guard, indexes and `admin_audit_events` in place; never drop audit records or reset fields to restore access, and redeploying older handlers that ignore these fields is unsafe while versioned sessions or admin writes are active. Lost admin access is recovered by a fresh login of a valid active admin, or by a controlled, audited database update performed by the operator (the last-active-admin invariant prevents removing the final active admin through the console). Then verify navigation before regranting capabilities. Audit for every prior action remains queryable.

## AI usage, pricing and daily quotas (P2b)

Deploy the `usage` collections and indexes (`ai_usage_attempts` 90-day TTL, quota guards/policies/daily/reservations, 365-day `ai_quota_audit_events`) with `ENTITLEMENTS_ENFORCEMENT=report_only` (the default). No backfill is required; quota overrides remain unavailable until `quotas.manage` is granted. Quota reservations require MongoDB transactions (a replica set); invalid `PLAN_FREE_AI_OPERATIONS_PER_DAY` / `PLAN_PRO_AI_OPERATIONS_PER_DAY` values (defaults `50` / `500`, positive safe integers, `FREE <= PRO`) fail startup readiness. Pricing versions are server-owned immutable code data in `backend/src/modules/usage/pricing.ts`; there is no pricing editor, API, or mutable table. Missing price version, model rate or either token count reports unknown cost (`null`), never zero. Unknown counts are reported separately.

1. **Verify reads:** confirm active ADMIN with `quotas.read` can call `GET /api/admin/quota`; `PUT /api/admin/quota` must return `403` for an admin without `quotas.manage`.
2. **Report-only comparison:** leave `ENTITLEMENTS_ENFORCEMENT=report_only` and compare `/usage` logical operations with each account's `today.used`, `today.wouldDeny`, `today.overLimit` in `GET /api/admin/quota?ownerId=`. `report_only` never blocks personal AI requests.
3. **Enable enforcement:** only after comparison, set `ENTITLEMENTS_ENFORCEMENT=enforce` on **all** serving instances and restart. Any quota transaction/read failure before provider dispatch fails closed with `503 AI_QUOTA_UNAVAILABLE`; denial returns `429 AI_QUOTA_EXCEEDED` with `Retry-After` until next UTC midnight. User-visible errors are shown only in enforce mode. Existing agent turn budgets are unchanged.
4. **Rollback:** set `ENTITLEMENTS_ENFORCEMENT=report_only` on every serving instance and restart to stop blocking while preserving counters, reservations, overrides and audit; remove `quotas.manage` grants through the audited staff API to reject quota PUT with `403` while reads continue. Leave collections/TTLs in place; never drop audit or quota history to roll back. Never roll back to handlers that bypass active-ADMIN/session checks.

## Platform health probes (P3)

Deploy `health_samples` indexes (unique `(instanceId, component, cycle)` and 7-day TTL on `observedAt`) and code with `ADMIN_HEALTH_PROBES_ENABLED` unset/false. While probes are off, `GET /api/admin/health` still returns HTTP 200 to active ADMIN with `health.read` and `probesEnabled:false`, with all eight components `unknown` / `PROBES_DISABLED`; this read never requires a manage capability. `/healthz` semantics are unchanged and are not the dashboard source.

1. **Start collection:** set `ADMIN_HEALTH_PROBES_ENABLED=true` on every API instance **and** the notification worker, then restart. Cadence is one sample per source per 60s; samples are stale after 180s (three missed cycles) and retained 7 days. Collection is bounded (one attempt/cycle, 2s dependency check, 10s cycle budget, no retries) and fails without breaking notifications, pushes or connector calls.
2. **Verify:** check the panel/API shows API heartbeat, MongoDB ping, configured storage `headBucket` probe (unconfigured storage is `unknown` / `NOT_CONFIGURED`), worker heartbeat with `lastSuccessAt` updated only after a completed scan, push dispatch counters, and passive Gmail/Outlook/Teams outcomes. `AUTH` on a personal connector is counted as `reauthRequired`, not a platform failure. No external account probes, object listing, or health-triggered writes occur.
3. **Rollback:** set `ADMIN_HEALTH_PROBES_ENABLED=false` on API and worker and restart to stop all probes/collection; notifications, pushes and connectors continue. Existing samples expire after 7 days; no migration drop is needed. Do not roll back to handlers that ignore suspension or session revocation.

## Announcements, typed controls and system skill cutover (P4)

Grant `announcements.manage` and `controls.manage` only after the announcement/control tests and platform migration are verified; reads (`announcements.read`, `controls.read`) remain available without those manage capabilities. Announcements are plain text (drafts/published/withdrawn; audience ALL/FREE/PRO resolved server-side; `startsAt` inclusive, `endsAt` exclusive). Typed controls are the finite registry `suggestedReplies.enabled` and `suggestedReplies.maxCount` (1–4); stored DB revisions override env defaults, rollouts are deterministic server-side group cohorts, cache is ≤5s, and store failure fails closed to disabled/maxCount 4. There is no environment editor. `SYSTEM_SKILLS_CATALOG_ENABLED` is deploy-only (default `false`), never an admin control, and is not accepted by `/controls`.

**Platform migration.** Run from `backend/` against the target database:

```bash
pnpm exec tsx scripts/migrate-platform.ts
```

This idempotent migration creates the platform collections/indexes and the `platform_guard` singleton and reports counts only (never announcement bodies or control values). It requires MongoDB transaction support; missing guard/storage makes writes fail closed. Run it before granting `announcements.manage` or `controls.manage` and repeat on a rehearsal copy to confirm no-op behavior.

**System skills API (strict).** All routes are under `/api/admin/system-skills`, require `protect` plus active `ADMIN`, and return `Cache-Control: private, no-store`. `GET /` returns metadata only: `{ items: SkillSummary[], generation: number }` (archived items included for local filtering). `SkillSummary` is `{ id, description, activation, enabled, archived, revision, hasDraft, publishedVersion, publicationId, updatedAt }`. `GET /:id` and every successful mutation return `{ skill: SkillDetail, generation }`, where `SkillDetail` adds `draft: { description, instructions, activation, revision } | null` and `published: SkillVersion | null`. `POST /` (`201`) and `PUT /:id/draft`, `POST /:id/actions` return `200` on success (all other successful routes return `200`). `GET /:id/versions` returns `{ items: [{ version, publicationId, description, activation, sequence, createdAt }] }` newest-first; `GET /:id/versions/:version` returns `{ version: SkillVersion }` including `instructions`; `version` is the content hash, `sequence` increases monotonically starting at 1, and every publication gets a unique `publicationId`. Mutations take `{ action, expectedRevision }` where `action` is `DISCARD_DRAFT | PUBLISH | ENABLE | DISABLE | ARCHIVE | RESTORE | ROLLBACK`; `ROLLBACK` also requires the selected `version` hash. Invalid input returns `400`, stale revisions/duplicates/forbidden transitions or catalog constraints return `409`, missing resources return `404`, and unauthenticated/non-admin callers return `401`/`403`. `conversation` cannot be disabled or archived. When `SYSTEM_SKILLS_CATALOG_ENABLED` is not exactly `true`, all system-skills routes return `404` to authenticated active admins so clients detect unavailability by `GET /api/admin/system-skills` (a USER still receives `403`); clients never fetch when the Vite flag is off or for a USER. When the catalog is on, list reads require active ADMIN with `skills.read`; skill detail, versions and every mutation require live `skills.manage`, and callers without it receive `403` without writing.

**Three-phase system skill rollout (DB catalog cutover).**

1. **Phase 1 — import and verify (catalog still off).** Keep `SYSTEM_SKILLS_CATALOG_ENABLED=false`. On an uninitialized replica set, run the dry run first:

```bash
pnpm exec tsx scripts/import-system-skills.ts
pnpm exec tsx scripts/import-system-skills.ts --apply
```

The dry run validates and reports counts, not skill text. `--apply` installs the three validated versions (`conversation`, `orbit-workspace`, `ui-composition`) and initial generation `1` atomically, recording counts only. It rejects a missing `conversation`, invalid activation, unsupported documents, duplicate IDs or partial imports. Repeat `--apply` on a disposable copy to confirm it is a no-op and compare each imported snapshot/version with the original file loader. The file-backed registry remains active and all system-skills routes return `404`.

2. **Phase 2 — ship generation-aware readers, then enable the catalog.** Deploy code with per-turn generation pinning (`ChatTurn` snapshots via `skills.readCatalogHead()` and `getPublishedRegistry(generation)`) to every API instance, worker and stream handler; drain old handlers. Confirm the initial published generation validates so readiness passes without a file fallback. Only then set `SYSTEM_SKILLS_CATALOG_ENABLED=true` on **every** serving instance and restart them together. After cutover the database is the only live catalog: drafts stay invisible to chat, new turns resolve the current committed generation, paused/resumed turns keep their pinned generation, and missing/corrupt generations fail closed and block readiness. Never substitute bundled files for a missing generation and never accept admin skill changes before all instances serve the DB catalog.

3. **Phase 3 — enable administration after evidence.** With the catalog verified on all instances, optionally grant `skills.manage` (and `skills.read` where not already held) through the audited staff API to explicitly authorized admins, then verify they can list, create a draft, publish, inspect history and roll back. Until then reads stay available to active ADMIN with `skills.read` while mutations return `403`. `SYSTEM_SKILLS_CATALOG_ENABLED` stays deploy-only (never accepted by `/api/admin/controls`).

**Private audit and operational logs.** Every system skill mutation appends one metadata-only event to `system_skill_audits` (actor ID, skill ID, operation, previous/new revision, previous/new publication ID, UTC timestamp, request ID) in the same transaction; audit failure rolls back the change. Skill text, descriptions, diffs, instructions and credentials never appear in audit records, HTTP/access/error logs or browser persistent storage; only authorized editors can fetch version contents. Admin list responses remain metadata-only and never include draft or published instructions.

**Recovery and rollback.** Remove delegated `skills.manage` grants first through the audited staff API so system skill mutations return `403` while reads and existing turns continue. Restore a known-good published generation through the audited publication/rollback path (or restore the verified catalog state atomically with an audit record) — never flip back to the old code-owned registry, file fallback or a previously archived release as live source. If a binary rollback is required, deploy a compatible previous release that keeps live capability and session checks; if only the frontend must be rolled back, redeploy a compatible previous frontend release. Do not delete `system_skills`, `system_skill_releases`, `system_skill_catalog` or `system_skill_audits` to roll back; keep generation-aware readers.

**Platform rollback.** Remove `announcements.manage` and `controls.manage` grants through the audited staff API to stop platform admin mutations while published announcements, stored control revisions, personal `/api/announcements` and existing behavior continue; P4 platform endpoints then return `403`, while system skill writes remain controlled independently by `skills.manage`. For suggested replies, save a new disabled revision through `POST /api/admin/controls` while `controls.manage` is available (otherwise consumers fail closed disabled/4). Never delete revisions/events; when rolling back a binary to env-only readers, plan a compatible deployment first and avoid handlers that omit active-ADMIN/session checks.

## Scoped staff permissions, support consent and plans (P5)

All P5 launch settings start off: `SUPPORT_DIAGNOSTICS_ENABLED=false`, `VITE_SUPPORT_DIAGNOSTICS_ENABLED=false`, and shared `ENTITLEMENTS_ENFORCEMENT=report_only`; admin capabilities remain deny-by-default. `CD` deploys images on `main` pushes and does not run migrations or gate on them; run every migration explicitly against the target database before opening the matching flags, and keep all flags default-off until the phase evidence is green. No P5 migration creates a capability, consent or non-Free plan implicitly.

**Safe migration order (manual, idempotent, repeatable on a rehearsal snapshot):**

1. Deploy P5-capable backend code and frontend build with every flag off and `ENTITLEMENTS_ENFORCEMENT=report_only`. Confirm readiness; invalid `PLAN_*` values or `ENTITLEMENTS_ENFORCEMENT` fail readiness rather than silently changing limits.
2. From `backend/`, run `pnpm exec tsx scripts/migrate-admin-access.ts`. Verify it exits 0 with an active admin, preserves counters, creates the `account-access` guard and reports counts only.
3. Run the T24 staff-permission migration as a dry run, then apply it naming the explicitly chosen recovery admin account ID(s) (repeat `--recovery-account` for each; IDs are never inferred from env or all admins):

```bash
pnpm exec tsx scripts/migrate-staff-access.ts --recovery-account <ACCOUNT_OBJECT_ID>
pnpm exec tsx scripts/migrate-staff-access.ts --apply --recovery-account <ACCOUNT_OBJECT_ID>
```

The applied run initializes `admin_staff_access`, its unique index, `staff_events` with 365-day retention and `RECOVERY_BOOTSTRAP` metadata events. Reject non-admin, suspended, duplicate or missing IDs. Every other active ADMIN starts with zero capabilities and receives only explicit granted capabilities later. Re-running with an existing recovery account is a no-op.

4. Initialize support-consent storage with the idempotent migration (collections/indexes, `support_guard` singleton, 365-day TTLs):

```bash
pnpm exec tsx scripts/migrate-support.ts
```

Keep `SUPPORT_DIAGNOSTICS_ENABLED=false`: staff reads and new owner grants must return `403 SUPPORT_DISABLED`, while owner list and revocation remain reachable. No consent is backfilled.

5. Run the idempotent account-plan migration:

```bash
pnpm exec tsx scripts/migrate-account-entitlements.ts
```

It sets only missing `plan` to `FREE` and missing `planRevision` to `0`, preserves existing valid values, reports unknown-plan counts without repairing, creates `account_entitlement_events` with its 365-day TTL and indexes, and never touches roles, status, session/access counters, P2b `ai_quota_*`, overrides, data or staff grants. A second run must be a no-op.

6. Verify capability negatives before granting manage capabilities: active ADMINs without grants receive `403` on P1–P5 console routes (except `GET /api/admin/capabilities`), recovery admin has the closed capability catalog, active `USER`s cannot reach `/api/admin` or `/api/entitlements/me` for other accounts, and `/api/support/consents` owner routes never accept a client `ownerId`. Then grant only phase-appropriate capabilities to explicitly authorized admins through the audited staff API.

**Support consent rollout and rollback.** Grant `support.read` only to explicitly authorized staff through the audited staff API. Deploy support route/index code with `SUPPORT_DIAGNOSTICS_ENABLED=false` and `VITE_SUPPORT_DIAGNOSTICS_ENABLED=false`; verify new grants and staff list/diagnostics are refused while owner list/revocation still work. Enable owner consent UI (`VITE_SUPPORT_DIAGNOSTICS_ENABLED=true`) and verify `/admin/support` navigation for authorized staff, then set server `SUPPORT_DIAGNOSTICS_ENABLED=true` only after privacy and audit evidence passes. Consent is owner-created, names one active ADMIN with live `support.read`, lasts exactly 15 minutes, is revocable immediately, and is checked live on every diagnostic read. In an incident set `SUPPORT_DIAGNOSTICS_ENABLED=false` on all API instances and rebuild the frontend with `VITE_SUPPORT_DIAGNOSTICS_ENABLED=false`: this rejects new owner grants and all diagnostic reads/list calls while keeping owner revocation available. Existing consents expire within 15 minutes; do not delete `support_consents` or `support_events`. If rolling back code, first revoke all active consents; never deploy a binary that can return diagnostics without live consent, `support.read`, actor session and active-status checks. Support reads are gated independently by `SUPPORT_DIAGNOSTICS_ENABLED`, live `support.read`, owner consent and active session checks; admin manage capabilities do not gate them.

**Plans and shared entitlement enforcement rollout and rollback.** Keep `ENTITLEMENTS_ENFORCEMENT=report_only` while owner/admin reads, storage sums and P2b logical operations are compared. Plan reads use the active-ADMIN capability `accounts.readPlans`; plan writes require live `accounts.managePlans` and forbid self-assignment. Only after read/write/audit and capability negatives pass, grant `accounts.managePlans` to explicitly authorized admins through the audited staff API; plan changes update `plan`/`planRevision` only and must preserve roles, sessions, P2b overrides and personal data. To stop blocking immediately, set shared `ENTITLEMENTS_ENFORCEMENT=report_only` on **every** instance that dispatches AI or accepts uploads and restart them consistently; this stops both AI `429`/`503` and storage `413`/`503` blocks while preserving plans, `ai_quota_*`, plan events, attachments and usage. Disable plan assignment independently by removing delegated `accounts.managePlans` grants through the audited staff API. Never delete attachments or rewrite data to resolve over-limit accounts; use audited plan/quota changes. Do not drop `account_entitlement_events`; TTL retains metadata for 365 days. `AI_QUOTA_ENFORCE` is not a deployment mode; configure only `ENTITLEMENTS_ENFORCEMENT`.

**Permission and capability rollback.** Remove delegated manage capabilities through the audited staff API (`POST /api/admin/staff/:id/grants`) to stop the corresponding admin mutations (including staff grants, account actions and plan assignment); reads still require active ADMIN, current session and the route's capability. Never roll back the backend to pre-T24 capability-blind code while any delegated grants exist: first remove all non-recovery delegated grants (via audited `POST /api/admin/staff/:id/grants`) so only explicitly migrated recovery admins remain, then, if a binary rollback is unavoidable, deploy only a compatible release that enforces live capabilities, and re-run the explicit recovery migration before re-enabling T24. Lost recovery permissions require a new explicit `scripts/migrate-staff-access.ts --apply --recovery-account <ID>` run; the API can never set or clear `recovery`. Never disable identity, session, suspension, role, ownership or live consent checks. Do not delete `admin_staff_access` or `staff_events`; audit metadata is retained 365 days.
