# Orbit Admin Console

Date: 2026-12-28
Status: Approved for P1 implementation (2026-12-29); P2–P5 remain phase-gated
Baseline: [11caa3d](https://github.com/bonxom/Todo-app/commit/11caa3d4730f4e8c5e11a85eb389c0b8617933fb) on `main`

## 1. Product decision

An administrator is a person who uses Orbit and has additional platform responsibilities. Keep the existing single-valued `USER | ADMIN` role. Both roles get the same personal workspace. An active administrator can enter the console in one click, with the same identity and session. Signing in still lands in the regular app. There is no workspace switcher, impersonation, or global mode flag.

The console answers three questions in P1. How many accounts does Orbit have? Which account needs help? Who changed its access and when? An operator can answer these without reading personal content.

| Capability                                                                                             | USER | ADMIN                                          |
| ------------------------------------------------------------------------------------------------------ | ---- | ---------------------------------------------- |
| Own workspace, AI, Skills and personal MCP tools                                                       | Yes  | Yes, under identical ownership and scope rules |
| Console navigation and platform aggregates                                                             | No   | Yes                                            |
| Account metadata and access controls                                                                   | No   | Yes, subject to section 5                      |
| Another person's task text, category names, files, chat, memory, skill bodies or connector credentials | No   | No                                             |

Subscription plan and entitlements are independent of role. An admin using AI personally is subject to the same plan rules as any other account on that plan. P1 introduces no billing fields, checkout, or quota enforcement.

All administrative phases share the existing `/api/admin` prefix and compose behind the active-ADMIN gate. Future contracts add independent resources and fields without expanding P1 account snapshots or conflating their audit histories. P5 scoped capabilities are additive permissions; grants and any emergency recovery capability are created only through an explicit, audited migration, never assigned implicitly to an administrator or bootstrap account.

## 2. Release boundary

P1 ships navigation, personal data isolation, overview, account lookup, account suspension and restoration, forced sign-out, role changes and a read-only audit history. Isolation and closure of legacy access paths are release prerequisites for the console.

Approved scope decisions: keep self-registration and self-service profile and password changes. Defer admin-created accounts, arbitrary profile edits, password resets by staff and permanent deletion. In particular, changing another person's login email would undermine the privacy boundary. ADMIN accounts cannot self-delete; USER self-delete remains available only when the delete transaction atomically rechecks that the account is an active USER with the current session version. There is no console delete action. Hide unimplemented navigation. Keep the current first-admin provisioning process outside the console. Before enabling the console, the operator must confirm that a usable active admin can complete a fresh login in the deployment; repository fixtures, migration counts or an existing row are not evidence of that precondition.

## 3. Navigation and interaction

- When navigation is enabled by the deployment build setting `VITE_ADMIN_CONSOLE_ENABLED=true` (default off), in the V2 desktop sidebar show exactly one additional entry, **Admin Console** / **Quản trị**, immediately above Settings for an active ADMIN. A default-off build exposes no console entry, route or admin queries. Preserve the collapsed icon, accessible name and tooltip patterns. Below 1024px place the same link in the account area of Settings → Profile. Keep all five mobile tabs unchanged. Provide the equivalent entry in the legacy account settings if V1 remains selectable. This setting controls navigation only and never authorizes a request.
- When navigation is enabled, mount a lazy `/admin` route alongside the existing protected layouts in `frontend/src/app/router.tsx`. Use the existing auth bootstrap, followed by an admin guard. Pending identity shows a neutral loading state. Anonymous visitors follow the existing login flow. An authenticated USER gets a 403 page with a return link. Never mount admin queries while identity is unknown or unauthorized.
- Use a dedicated layout in `frontend/src/features/admin` with **Back to Orbit**, Overview, Users and Audit logs. Within the console use a compact section menu on small screens. Back returns to the last safe internal personal path for this session, falling back to `/v2/dashboard`. Do not accept arbitrary redirect URLs. Opening or leaving the console does not sign out, change role, or clear personal work.
- Reuse V2 semantic tokens, typography, themes, English/Vietnamese translations, accessible dialogs and query conventions. No assistant dock or personal task shortcuts inside admin. Do not expose admin actions through chat or MCP.
- Scope cached admin data by authenticated actor. On logout, account change, suspension or lost privileges, abort outstanding requests, remove admin queries and close detail panels. Never persist admin records in local storage. A late response from a previous identity cannot repopulate the cache. Recheck current identity on console entry and window focus.

### Overview · /admin

Show total accounts, active (enabled) accounts, suspended accounts and registrations in the last seven days. Active describes access status, not engagement. Include admins in account totals. Use the server snapshot instant `asOf` as an inclusive millisecond bound. Show seven daily registration counts, with UTC dates ending on `asOf`'s UTC date, zero-filled only for a successful aggregate, with a visible UTC label. Count existing accounts created from 00:00 UTC six days before `asOf` through `asOf` inclusive; each daily bucket counts only the intersection of its UTC day with that inclusive window, so the buckets sum to the seven-day total. Show the latest five audit events with a link to the full history. Account totals link to the matching list filters; the registrations link sends `createdFrom` and exclusive `createdBefore = asOf + 1 ms`.

Never display placeholder telemetry as zero. Omit DAU, last activity, token costs and worker health until their data sources exist. If the overview audit lookup fails while totals succeed, `recentEvents` is `null` (distinct from a successful empty `[]`) and that panel retries independently; full history remains available at `/audit?limit=5`. If totals fail, return an error rather than zeros, and keep independent retry available.

### Users · /admin/users and /admin/users/:id

Show name, email, role, access status and registration date. Search by exact ID or normalized name/email prefix. Combine with role, status and creation window filters. Debounce search, reset pagination when filters change, and distinguish an empty system from no matches. Keep search text containing personal data out of browser URLs and analytics. Preserve list position when closing detail.

Open a route-backed drawer on desktop and a full page on mobile. Direct links work after reload. Show the same identity fields, counts of owned tasks, projects and categories, recent access changes and eligible actions. Count tasks once using the canonical ownership rule, even when both references belong to the same owner. An unavailable count displays “Unavailable” with retry. A missing account shows a return-to-list state.

### Audit logs · /admin/audit

Newest first, filterable by actor ID, target ID, action and UTC interval. Show timestamp, actor, target, action, bounded reason code, changed access fields and request ID. Link to the target when available. Preserve identifiers when a referenced account no longer exists. No edit, delete or export controls.

## 4. Personal ownership and legacy API migration

The current [task queries](../../../backend/src/modules/tasks/task.queries.ts) allow an unrestricted ADMIN filter. The project and category services also special-case admins. [MCP context](../../../backend/src/modules/mcp/context.ts) rejects ADMIN. [User repository](../../../backend/src/modules/users/user.repository.ts) populates category descriptions for account reads. A sidebar guard alone leaves these behaviors intact.

1. Remove role-based bypasses from personal list, count, search, detail, create, update, move, bulk and delete paths. Apply the existing USER policy to both roles. Preserve category-first task ownership with project fallback where appropriate. Validate every supplied parent reference on writes. Reject inconsistent cross-owner relationships and exclude ambiguous records from personal lists and aggregates until reconciled. Never expose foreign resource existence through error details.
2. Exercise stats, calendar, notification actions, agent tools, attachments and nested queries under the same actor. Do not pass a client-selected owner into personal operations. Default category setup must depend on account lifecycle, never the literal display name “Admin”. Do not automatically recreate intentionally deleted categories for existing accounts.
3. After ownership parity is established, allow both active roles through personal MCP context and downstream read/write guards. Preserve token expiry, tool scopes, confirmation, ownership and before-write checks. Replace tests that blanket-deny ADMIN with parity and foreign-owner denial cases. External connectors remain scoped to their owner.
4. Retire the admin-only CRUD surface mounted at `/api/users` in favor of the restricted contracts below. Actual repository consumers are `frontend/src/shared/services/userService.ts` (create, list, get, update and delete) re-exported by `frontend/src/shared/services/index.ts` with no page or component callers; the route factory, controller, service and repository under `backend/src/modules/users/` with its mount in `backend/src/app.ts`; the route listings in `README.md` and `docs/architecture/backend.md`; and the Users folder in `backend/Orbit_API.postman_collection.json` (POST/GET `/users`, GET/PUT/DELETE `/users/:id` and obsolete `/users/:id/change-password`, with collection paths currently omitting `/api`). No other repository source or automated test calls these routes. Remove the frontend service and barrel export, the obsolete backend CRUD handlers and exports, and replace docs and Postman examples with §6 mappings. Add a breaking-change note. External callers outside this repository cannot be enumerated from source: before rollout the platform operator must inventory known callers and record their migration or explicit acceptance of breakage; unlisted callers receive only the generic response below, with no fallback. Keep `/api/users` mounted behind `protect` and `authorize("ADMIN")`; every authenticated active ADMIN legacy request returns uniform 410 without validation details or account data, while missing/invalid sessions return 401 and non-admins 403. Do not retain direct create, update, delete, role-bearing creation or password-change handlers there. Preserve separate `/api/auth` self-service routes, verify strict field allowlists reject role, status, session fields and normalized keys, and retain the self-delete rules in §2.
5. Keep business logic in the modular monolith. Register `/api/admin` in `backend/src/app.ts` behind `protect` and `authorize("ADMIN")`. The admin module consumes public module exports for safe projections and counts. Never return populated Mongoose user documents. Use explicit response allowlists and private, no-store responses.

## 5. Account actions and consistency

Every action opens a confirmation naming the target email, current state, consequence and required reason. Use a controlled reason list, no free text. Disable repeat submissions while pending. Default focus to Cancel, restore focus on dismissal and announce results. Do not optimistically mutate access.

| Action              | Preconditions | Committed effect                             |
| ------------------- | ------------- | -------------------------------------------- |
| Suspend             | ACTIVE        | Set SUSPENDED and revoke all sessions        |
| Restore             | SUSPENDED     | Set ACTIVE and require fresh login           |
| Sign out everywhere | ACTIVE        | Revoke all sessions, account remains enabled |
| Promote             | ACTIVE USER   | Set ADMIN and require fresh login            |
| Demote              | ACTIVE ADMIN  | Set USER and require fresh login             |

Disallow all five operations on oneself in the console. Personal logout stays available. A suspended admin retains their role and regains it on restoration. State that explicitly in the restore dialog. Never leave the system without an active admin. An admin can act on a peer under these same rules.

Each account has `status`, `sessionVersion` and `accessRevision`. Default existing rows to ACTIVE, 0 and 0 respectively. Increment both counters on every successful action. Compare the submitted revision against the current target. Reject stale or invalid transitions with 409 and refresh the panel without resubmitting.

Use a MongoDB transaction for the target change and immutable audit insert. Serialize access mutations by updating a shared singleton guard document first inside the transaction, then reload the actor, check their current session version, role and status, read the target and enforce the active-admin invariant. Retry transient write conflicts with a fresh snapshot and repeat all checks. This prevents simultaneous peer suspensions or demotions from removing both admins. All other paths that can remove an active admin must participate in the same invariant or reject the operation. Roll back on audit failure. No email, push or other external side effect inside a retried transaction.

### Sessions, cutoff and ongoing work

Issue access and refresh tokens with the account's session version. Check current database status and version at login where applicable, refresh, authenticated HTTP requests, MCP and stream reconnection. Preserve refresh rotation and blacklisting.

Unversioned legacy tokens are denied by default. `LEGACY_SESSION_CUTOFF` may contain one explicit UTC ISO 8601 instant. Only while the server's UTC time is strictly before that instant and the stored `sessionVersion` is zero may a missing version claim be treated as zero; unset or invalid configuration denies unversioned tokens. Never coerce strings, null, negative or malformed values. Never accept a stale refresh token or upgrade it to the current stored version. A legacy refresh token may be used only inside the explicit window, and tokens minted from it must expire no later than the cutoff so the window cannot extend itself. Measure the actual maximum pre-release access and refresh token lifetime from the deployed issuer configuration and record the last old issuer time; repository examples and tests are not evidence. Set the cutoff at or after the last old issuer plus that measured maximum, or leave it unset to deny legacy tokens.

Every session check that fails because the account is missing, suspended, no longer has the required role, or does not match the captured session version returns terminal HTTP 401 error code `AUTH_SESSION_REVOKED`, distinct from access-token expiry, which remains refreshable. Blacklisted or replayed refresh tokens also terminate the session with that terminal invalidation outcome and never trigger another refresh. Suspended login returns the normal generic authentication failure. On terminal invalidation clear client state once and return to login without a refresh loop. After commit, old tokens fail on the next authorization check, including after restoration.

Recheck account state and captured version before subsequent agent tool writes and stream delivery. Stop stale runs at their next checkpoint across instances. Already committed operations remain committed. Do not promise cancellation of an external request already sent.

Suspension suppresses new background actions and reminder delivery for that account. `RESTORE` writes a private nullable `restoredAt` watermark in the same transaction; it is never returned by admin or personal APIs. For each unsent reminder, compute its eligibility instant as the later of the instant the current deadline was set (task creation or an actual deadline change) and `dueAt - 10h` for due-soon or `dueAt` for overdue. Suppress an eligibility instant strictly before `restoredAt`; allow one at or after it. Unrelated edits and generic `updatedAt` changes do not reset the deadline-set instant. Preserve existing per-recipient/task/type/deadline deduplication. Restoration resumes normal scheduling without replaying occurrences missed during suspension, while a genuinely new deadline after restoration remains eligible.

## 6. API contracts

Paths below are relative to `/api/admin`; later phases share this prefix and add composable resources without changing these P1 DTOs. Use existing Zod validation and AppError conventions. Reject unknown mutation fields. Return ISO 8601 UTC dates and string IDs, with private, no-store responses.

| Method and path         | Input                                                      | Success                                                                                                                |
| ----------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| GET /overview           | None                                                       | asOf, total, active, suspended, registrations7d, dailyRegistrations[{date,count}], recentEvents (AuditEvent[] or null) |
| GET /users              | q, role, status, createdFrom, createdBefore, cursor, limit | items of AccountSummary, nextCursor                                                                                    |
| GET /users/:id          | Account ID                                                 | AccountSummary, counts {tasks,projects,categories}, recentEvents                                                       |
| POST /users/:id/actions | action, reasonCode, expectedRevision                       | `{ account, eventId }`                                                                                                 |
| GET /audit              | actorId, targetId, action, from, before, cursor, limit     | items of AuditEvent, nextCursor                                                                                        |

- AccountSummary contains only id, name, email, role, status, createdAt and accessRevision. Counts are integers or null when unavailable. Use separate count queries only on detail. No per-row hydration on lists.
- `GET /overview` returns one server snapshot with inclusive millisecond `asOf`; `active + suspended = total`, including admins, and active means enabled. `registrations7d` counts existing accounts created from 00:00 UTC six days before `asOf` through `asOf` inclusive. `dailyRegistrations` has the seven UTC dates ending on `asOf`'s date; each bucket counts the intersection of its UTC day with that inclusive window, zero-fill absent dates only in a successful aggregate, and the buckets sum to `registrations7d`. Card links send matching filters; registrations sends `createdFrom` and exclusive `createdBefore = asOf + 1 ms`. If the audit lookup fails while totals succeed, return `recentEvents: null` (a successful query with no events returns `[]`) for independent panel retry; full history remains available at `/audit?limit=5`. If totals fail, return an error and never render zeros.
- Actions are `SUSPEND`, `RESTORE`, `REVOKE_SESSIONS`, `PROMOTE` and `DEMOTE`. Reasons are `SUPPORT_REQUEST`, `SECURITY`, `POLICY`, `STAFF_CHANGE` or `CORRECTION`. Require a nonnegative integer `expectedRevision`. Success returns `{ account, eventId }` with the updated AccountSummary and committed event ID. If a response is lost, reload detail and recent events before retrying. A repeated request with the original revision cannot commit twice and returns 409. When `ADMIN_WRITES_ENABLED` is not exactly `true`, return 403 after authentication and authorization without writing.
- AuditEvent contains id, occurredAt, actorId, targetId, action, reasonCode, requestId, before and after. Snapshots contain only role, status and accessRevision. Audit metadata never contains names, usernames, email addresses, raw searches, bodies, tokens, private content or credentials. Record successful changes in the audit collection; rejected attempts use operational logs limited to request ID, route template, HTTP status, error code and only redacted internal identifiers when correlation is essential—never usernames, names, emails, login identifiers, tokens, raw searches, bodies, private content or credentials. Keep audit records independent of user deletion hooks. The platform operator owns retention and removes audit records older than 365 days; configure retention before production rollout.
- Lists use descending creation/event time with descending ID tie-breaker, opaque validated cursors bound to the active filters, default 25 and maximum 100. Date intervals are inclusive at start and exclusive at end. Trim q, cap at 100 characters and treat it as literal text. Preserve raw IDs in events after account deletion. Use indexed normalized search fields, account creation and role/status indexes, and event time indexes by actor and target. Verify representative query plans before rollout.
- 400 for malformed inputs, 401 for invalid sessions (terminal `AUTH_SESSION_REVOKED` for an invalidated account session, distinct from refreshable access expiry), 403 for insufficient authority, self-action or disabled admin writes, 404 for unknown targets, 409 for state conflicts or last-admin protection. A failed write leaves the dialog open with a localized error. On an uncertain outcome reconcile with the server. On success invalidate affected detail, lists, overview and audit queries.

## 7. Rollout and verification

### Deploy preconditions

Verify these against the target deployment before enabling the console. Repository examples, fixtures, migration counts and green tests are not evidence for them.

- A named platform operator owns audit retention, cleanup removes records older than 365 days, and logging is configured so names, usernames, email addresses and login identifiers never reach application, access, proxy or error logs.
- Known external `/api/users` consumers are inventoried and migrated or explicitly accepted as broken; the legacy frontend service is removed and docs/Postman have §6 replacement mappings. Unknown callers are handled only by the generic 401/403/410 contract.
- The actual maximum pre-release access and refresh token lifetime is measured from deployment configuration, the last old issuer time is recorded, and `LEGACY_SESSION_CUTOFF` is documented as unset (deny unversioned) or at or after the sum. An assumed, example or default lifetime is insufficient.
- A usable active first admin can complete a fresh login in the deployment. Provisioning remains outside the console; an existing row, migration count or repository fixture is not proof of login.

### Rollout order

Backfill existing accounts idempotently, initialize the guard and indexes, and verify at least one active admin. Inspect inconsistent ownership references without exposing content in logs. Deploy compatible session readers and versioned token issuers to all serving processes before enabling mutations; drain old handlers. Cut over legacy clients and enforce personal ownership before enabling admin navigation or MCP parity. Do not run old authorization handlers alongside enabled actions.

Enable independently reversible rollout settings: build the frontend with `VITE_ADMIN_CONSOLE_ENABLED=true` for navigation, and set `ADMIN_WRITES_ENABLED=true` server-side for mutations. Both default off; they are deployment settings, not product flags, and require a rebuild or process restart. `VITE_ADMIN_CONSOLE_ENABLED` controls only navigation and must expose no entry, route or admin queries when off; it never authorizes a request. `ADMIN_WRITES_ENABLED` rejects mutations with 403 when off; reads remain protected by active-ADMIN and session checks. Never make identity, ownership, status, role or revocation checks configurable.

In an incident disable admin writes and navigation while retaining ownership, session, status and role enforcement. Leave `LEGACY_SESSION_CUTOFF` unset to deny unversioned tokens; if a window was enabled, redeploy the same explicit UTC cutoff to every reader and remove compatibility after it. Never roll back to handlers that ignore suspended accounts, bypass ownership or accept unversioned tokens after the cutoff.

### Acceptance scenarios

1. A USER sees no additional navigation. Anonymous, USER and ADMIN direct requests produce the expected login, forbidden and success states. A forged client role grants no server access. With rollout settings off, navigation and mutations are unavailable while direct server checks still protect reads and sessions.
2. An ADMIN sees one entry, opens each deep link, reloads and returns to their own dashboard. On mobile the five tabs remain unchanged. Verify both themes, English and Vietnamese, keyboard focus and 320–390px, 768px and 1440px layouts.
3. Seed two users and two admins with distinct workspaces. For each personal REST, Agent and MCP entry point assert own operations succeed with appropriate scopes and foreign operations fail. Check mixed-parent tasks, project-only tasks, nested population, search and aggregates. A user named Admin gets normal onboarding.
4. Confirm retired `/api/users` methods return 401/403/410 as specified, including direct update/delete, role-bearing creation and invalid payloads, and self-service allowlists reject role, status, session fields and normalized keys. Assert ADMIN self-delete is rejected and USER self-delete races promotion atomically. Assert exact response keys on every admin read and mutation, including errors. Seed private strings and account names/emails; verify usernames or personal content never appear in console responses, audit, logs or cache after logout.
5. Verify seven UTC buckets across midnight, `asOf` millisecond bounds and `createdBefore = asOf + 1 ms`, zero registrations, equal timestamps across pages, combined filters, empty results, deleted targets, failed counts, `recentEvents: null` versus successful `[]`, totals failure without zeros and independent retry. Verify detail navigation preserves search and position.
6. Exercise every allowed and rejected transition, stale revisions, duplicate submissions, self-actions, concurrent peer demotions/suspensions, self-delete versus promotion and audit insert failure against transactional MongoDB. Assert at least one active admin survives and one event exists per committed change.
7. Test unversioned tokens with cutoff unset and after cutoff rejected, and accepted only inside an explicitly configured UTC window with stored version zero; a legacy refresh cannot mint a token beyond cutoff. Invalidated sessions return terminal `AUTH_SESSION_REVOKED` without a refresh loop. Cover refresh races, suspend → restore, forced sign-out, demotion with an open console, a late query response, stream reconnect, a pending tool write and reminder watermark suppression versus a new deadline. Old sessions remain invalid; a fresh login reflects the new role.
8. Verify the migration can run twice. Check the console-disabled fallback still rejects stale credentials and foreign access. Record the deployment preconditions: first-admin fresh login, measured legacy token maximum, cutoff choice, audit retention and external client inventory. Follow [the repository workflow](../../workflow.md) for the implementation plan, failing tests, integration checks and Playwright evidence before release.

## 8. Subsequent phases

| Phase                     | Intended outcome                                                                               | Prerequisite                                                                                                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| P2 · AI operations        | Usage by user, model and feature, estimated cost, latency, failures and quota controls         | Durable usage events with deduplication, pricing versions and explicit unknown usage. Exclude prompts, reasoning, tool arguments and results. |
| P3 · Monitoring           | API, MongoDB, storage, notifications and connector health                                      | Worker heartbeats, last successful scans, delivery counters and redacted failure categories                                                   |
| P4 · Platform controls    | Announcements, limited settings, feature flags and an admin-authored system skill catalog (§9) | Audience rules, validation, audit and rollback per control                                                                                    |
| P5 · Delegation and plans | Granular staff permissions, optional consent-based support and Free/Pro entitlements           | Separate permission and entitlement policies with independent reviews                                                                         |

These phases require separate contracts. No placeholder routes, administrative Agent tools, access to private content or payment processing ship in P1.

## 9. P4 · Admin-managed system skills

**Product decision:** replace the developer-maintained runtime catalog, not just the release selector. Active admins can create, author and retire guidance in **System skills / Skill hệ thống** at `/admin/system-skills`. Publishing takes effect on the next turn without a commit, deploy or restart. This is a P4 feature, not an extension of the P1 account API. The interactive HTML draft simulates it in memory; the production contract below uses MongoDB.

### Ownership and limits

- System skills are shared Orbit guidance. Do not read, migrate or edit private `UserSkill` records, personal drafts, templates or conversations. The personal `/api/ai/skills` service stays owner-scoped. A personal skill with a matching display name cannot satisfy a system prerequisite.
- Admins control a unique lowercase slug (1–64 characters, `^[a-z0-9]+(-[a-z0-9]+)*$`), description (1–500 characters), nonblank Markdown `SKILL.md` and activation (`on_demand` by default or `always`). The slug is immutable after first save. Reserve installed, archived and code-bound identifiers, including absent tool prerequisites and legacy template identifiers. Creating a new slug cannot acquire a tool binding. Existing bindings remain server-owned.
- `conversation` must remain published, enabled and `always`; its text and description are editable. `orbit-workspace` and `ui-composition` are editable optional skills. Disabling or archiving a prerequisite makes the dependent capability unavailable, never unrestricted. Preserve ordinary chat and independent workspace tools. Require confirmation explaining the impact on A2UI.
- Only guidance is editable: no executable code, arbitrary paths, tool definitions, policy, permissions, credentials, system invariants or ownership overrides. Enforce 10,000 characters per document and 30,000 loaded characters per turn as in `skills/types.ts`. Reject a resulting active catalog whose always-loaded entrypoints exceed the budget. Check the same invariants on publish, enable and rollback. Never silently truncate.
- The first editor supports one `SKILL.md` per skill, matching all three existing manifests. Do not drop additional documents if discovered during migration: stop and report incompatible manifests before cutover.

### Editing and release

1. List skill IDs, descriptions, activation, current publication, enabled/disabled/archived state and pending drafts. Keep archived items discoverable via a filter. Show a **Create skill** action, not a single global switch.
2. Edit a separate draft. Show a character counter and safe Markdown preview with no raw HTML, remote media or script execution. A saved draft never changes the live catalog. Preserve local edits on conflict and confirm before discarding unsaved changes.
3. Show the proposed release, activation, audience (all Orbit accounts) and the next-turn boundary before confirmation. Publish creates an immutable version; first publication enables it, later publications preserve enabled/disabled state. Only the saved draft revision can be published. Reject stale or duplicate changes. Never edit an existing release in place.
4. Enable/disable the last published version independently of a draft. Archive removes optional skills from discovery without deleting history or freeing the slug. Restore an archived skill to disabled (draft-only if never published); enabling requires a separate confirmation. Rollback copies a selected published snapshot into a new release, preserving history and enabled state. Resolve any pending draft explicitly first.
5. Audit actor, skill ID, operation, previous/new revision and publication IDs, UTC timestamp and request ID. Keep bodies, descriptions and diffs out of audit events, logs and persistent browser storage. Only authorized editors can open version contents. Reuse the P1 session/cache boundary; no management commands via chat or MCP.

### Proposed API and consistency

All paths below are relative to `/api/admin/system-skills`. Require `protect`, active `ADMIN`, private no-store responses, strict Zod allowlists, and a fresh actor/session check for writes. Use a dedicated skill history, not account `AuditEvent` actions.

| Request                                           | Input and effect                                                                                                                                           |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /`, `GET /:id`                               | Lists return metadata only; detail includes saved draft and live version.                                                                                  |
| `POST /`                                          | `{ id, description, instructions, activation }` creates a draft only.                                                                                      |
| `PUT /:id/draft`                                  | `{ expectedRevision, description, instructions, activation }` saves a draft without changing the live pointer.                                             |
| `GET /:id/versions`, `GET /:id/versions/:version` | Newest-first immutable metadata and selected full snapshot respectively.                                                                                   |
| `POST /:id/actions`                               | `{ action, expectedRevision }` for `PUBLISH`, `ENABLE`, `DISABLE`, `ARCHIVE`, `RESTORE`, `DISCARD_DRAFT`; only `ROLLBACK` additionally requires `version`. |

Increment the per-skill revision on every committed mutation. Reject invalid input (400), unauthenticated or unprivileged callers (401/403), missing resources (404), stale revisions, duplicates and forbidden transitions (409). In one MongoDB transaction serialize changes to the catalog head, recheck the actor, validate the resulting catalog, change state and append one audit event. On failure leave all pointers and versions unchanged. Concurrent publications must not jointly overflow the always-loaded budget. Reconcile an unknown outcome by rereading the head, never blindly retry a publication.

### Migration and runtime

- Import `backend/src/modules/skills/content/{conversation,orbit-workspace,ui-composition}` through the existing validated loader exactly once. Preserve the original text, activation, document paths and content versions. A rerun cannot overwrite admin changes or re-enable archived entries. File assets become bootstrap/recovery input only, never a second live source of truth.
- Replace the process-lifetime registry promise with a database-backed catalog generation. Resolve one committed generation per new turn, including on other instances. Pin it through all provider rounds, tool calls and resumed work for that turn. Preserve `load_skill`, `read_skill_document`, trusted prerequisite checks and internal `ChatTurn.developerSkillsUsed`. Do not expose drafts, unpublished revisions, or new admin-authored resources via public MCP by default. Preserve only the explicitly approved existing resource surface.
- Validate the initial published generation before readiness. Block cutover on a missing or invalid baseline. During outages fail closed if the required generation cannot be resolved; do not silently substitute stale files. Recovery disables writes and restores a verified generation with an audit record.

**Acceptance:** exercise the complete lifecycle with two admins, a USER, two serving instances and a turn paused across publication. Verify unchanged personal skills, no grant of tool authority, disabled A2UI fallback, duplicate slug rejection, concurrent saves and catalog-budget races, immutable rollback history, no draft exposure, migration rerun and recovery. Test both languages/themes and responsive keyboard-driven editing in Playwright.
