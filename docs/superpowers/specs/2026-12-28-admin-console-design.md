# Orbit Admin Console

Date: 2026-12-28
Status: Draft for review
Baseline: [11caa3d](https://github.com/bonxom/Todo-app/commit/11caa3d4730f4e8c5e11a85eb389c0b8617933fb) on `main`

## 1. Product decision

An administrator is a person who uses Orbit and has additional platform responsibilities. Keep the existing single-valued `USER | ADMIN` role. Both roles get the same personal workspace. An active administrator can enter the console in one click, with the same identity and session. Signing in still lands in the regular app. There is no workspace switcher, impersonation, or global mode flag.

The console answers three questions in P1. How many accounts does Orbit have? Which account needs help? Who changed its access and when? An operator can answer these without reading personal content.

| Capability | USER | ADMIN |
| --- | --- | --- |
| Own workspace, AI, Skills and personal MCP tools | Yes | Yes, under identical ownership and scope rules |
| Console navigation and platform aggregates | No | Yes |
| Account metadata and access controls | No | Yes, subject to section 5 |
| Another person's task text, category names, files, chat, memory, skill bodies or connector credentials | No | No |

Subscription plan and entitlements are independent of role. An admin using AI personally is subject to the same plan rules as any other account on that plan. P1 introduces no billing fields, checkout, or quota enforcement.

## 2. Release boundary

P1 ships navigation, personal data isolation, overview, account lookup, account suspension and restoration, forced sign-out, role changes and a read-only audit history. Isolation and closure of legacy access paths are release prerequisites for the console.

Proposed scope decisions for review: keep self-registration and self-service profile changes. Defer admin-created accounts, arbitrary profile edits, password resets by staff and permanent deletion. In particular, changing another person's login email would undermine the privacy boundary. Hide unimplemented navigation. Keep the current first-admin provisioning process outside the console. Verify a usable admin exists before deploying.

## 3. Navigation and interaction

- In the V2 desktop sidebar, show exactly one additional entry, **Admin Console** / **Quản trị**, immediately above Settings for an active ADMIN. Preserve the collapsed icon, accessible name and tooltip patterns. Below 1024px place the same link in the account area of Settings → Profile. Keep all five mobile tabs unchanged. Provide the equivalent entry in the legacy account settings if V1 remains selectable.
- Mount a lazy `/admin` route alongside the existing protected layouts in `frontend/src/app/router.tsx`. Use the existing auth bootstrap, followed by an admin guard. Pending identity shows a neutral loading state. Anonymous visitors follow the existing login flow. An authenticated USER gets a 403 page with a return link. Never mount admin queries while identity is unknown or unauthorized.
- Use a dedicated layout in `frontend/src/features/admin` with **Back to Orbit**, Overview, Users and Audit logs. Within the console use a compact section menu on small screens. Back returns to the last safe internal personal path for this session, falling back to `/v2/dashboard`. Do not accept arbitrary redirect URLs. Opening or leaving the console does not sign out, change role, or clear personal work.
- Reuse V2 semantic tokens, typography, themes, English/Vietnamese translations, accessible dialogs and query conventions. No assistant dock or personal task shortcuts inside admin. Do not expose admin actions through chat or MCP.
- Scope cached admin data by authenticated actor. On logout, account change, suspension or lost privileges, abort outstanding requests, remove admin queries and close detail panels. Never persist admin records in local storage. A late response from a previous identity cannot repopulate the cache. Recheck current identity on console entry and window focus.

### Overview · /admin

Show total accounts, active (enabled) accounts, suspended accounts and registrations in the last seven days. Active describes access status, not engagement. Include admins in account totals. Show seven daily registration counts, including today, with zero-filled dates and a visible UTC label. Count existing accounts by creation time from midnight UTC six days ago through the server snapshot. Show the latest five audit events with a link to the full history. Account totals link to the matching list filters. Pass the exact snapshot date bounds for the registrations link.

Never display placeholder telemetry as zero. Omit DAU, last activity, token costs and worker health until their data sources exist. Failed panels show retry independently of successful panels.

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
4. Replace the admin-only CRUD surface mounted at `/api/users` with the restricted contracts below. Inventory consumers including `frontend/src/shared/services/userService.ts`, API docs and Postman examples. Migrate callers in the same release. Retire the old routes, including direct update/delete and role-bearing creation, with 410 for authorized legacy clients after authentication and authorization. Record this breaking change in release notes. Preserve separate self-service auth/profile routes and verify their field allowlists reject role, status and session changes. Confirm external dependencies before rollout.
5. Keep business logic in the modular monolith. Register `/api/admin` in `backend/src/app.ts` behind `protect` and `authorize("ADMIN")`. The admin module consumes public module exports for safe projections and counts. Never return populated Mongoose user documents. Use explicit response allowlists and private, no-store responses.

## 5. Account actions and consistency

Every action opens a confirmation naming the target email, current state, consequence and required reason. Use a controlled reason list, no free text. Disable repeat submissions while pending. Default focus to Cancel, restore focus on dismissal and announce results. Do not optimistically mutate access.

| Action | Preconditions | Committed effect |
| --- | --- | --- |
| Suspend | ACTIVE | Set SUSPENDED and revoke all sessions |
| Restore | SUSPENDED | Set ACTIVE and require fresh login |
| Sign out everywhere | ACTIVE | Revoke all sessions, account remains enabled |
| Promote | ACTIVE USER | Set ADMIN and require fresh login |
| Demote | ACTIVE ADMIN | Set USER and require fresh login |

Disallow all five operations on oneself in the console. Personal logout stays available. A suspended admin retains their role and regains it on restoration. State that explicitly in the restore dialog. Never leave the system without an active admin. An admin can act on a peer under these same rules.

Each account has `status`, `sessionVersion` and `accessRevision`. Default existing rows to ACTIVE, 0 and 0 respectively. Increment both counters on every successful action. Compare the submitted revision against the current target. Reject stale or invalid transitions with 409 and refresh the panel without resubmitting.

Use a MongoDB transaction for the target change and immutable audit insert. Serialize access mutations by updating a shared singleton guard document first inside the transaction, then reload the actor, check their current session version, role and status, read the target and enforce the active-admin invariant. Retry transient write conflicts with a fresh snapshot and repeat all checks. This prevents simultaneous peer suspensions or demotions from removing both admins. All other paths that can remove an active admin must participate in the same invariant or reject the operation. Roll back on audit failure. No email, push or other external side effect inside a retried transaction.

### Sessions and ongoing work

Issue access and refresh tokens with the account's session version. Check current database status and version at login where applicable, refresh, authenticated HTTP requests, MCP and stream reconnection. Preserve refresh rotation and blacklisting. Only accept a missing legacy version as zero while the stored value is zero, until the longest pre-release token lifetime has elapsed. Never upgrade a stale refresh token to the current version.

After commit, reject old tokens on the next authorization check, including after restoration. Reject suspended login with the normal generic authentication failure. On invalidated sessions clear client state and return to login without a refresh loop. Recheck account state and captured version before subsequent agent tool writes and stream delivery. Stop stale runs at their next checkpoint across instances. Already committed operations remain committed. Do not promise cancellation of an external request already sent. Suspension also suppresses new background actions and reminder delivery for that account. Restoration resumes normal scheduling without replaying suppressed deliveries.

## 6. Proposed API contracts

Paths below are relative to `/api/admin`. Use existing Zod validation and AppError conventions. Reject unknown mutation fields. Return ISO 8601 UTC dates and string IDs.

| Method and path | Input | Success |
| --- | --- | --- |
| GET /overview | None | asOf, total, active, suspended, registrations7d, dailyRegistrations[{date,count}], recentEvents |
| GET /users | q, role, status, createdFrom, createdBefore, cursor, limit | items of AccountSummary, nextCursor |
| GET /users/:id | Account ID | AccountSummary, counts {tasks,projects,categories}, recentEvents |
| POST /users/:id/actions | action, reasonCode, expectedRevision | Updated AccountSummary and eventId |
| GET /audit | actorId, targetId, action, from, before, cursor, limit | items of AuditEvent, nextCursor |

- AccountSummary contains only id, name, email, role, status, createdAt and accessRevision. Counts are integers or null when unavailable. Use separate count queries only on detail. No per-row hydration on lists.
- Actions are `SUSPEND`, `RESTORE`, `REVOKE_SESSIONS`, `PROMOTE`, `DEMOTE`. Reasons are `SUPPORT_REQUEST`, `SECURITY`, `POLICY`, `STAFF_CHANGE` or `CORRECTION`. Require a nonnegative integer revision. If a response is lost, reload detail and recent events before retrying. A repeated request with the original revision cannot commit twice.
- AuditEvent contains id, occurredAt, actorId, targetId, action, reasonCode, requestId, before and after. Snapshots contain only role, status and accessRevision. Record successful changes in the audit collection. Use existing operational logging for rejected attempts with redacted identifiers and error codes. Never log tokens, raw searches, bodies, private content or credentials. Keep audit records independent of user deletion hooks. Set retention policy before production rollout.
- Lists use descending creation/event time with descending ID tie-breaker, opaque validated cursors bound to the active filters, default 25 and maximum 100. Date intervals are inclusive at start and exclusive at end. Trim q, cap at 100 characters and treat it as literal text. Use indexed normalized search fields, account creation and role/status indexes, and event time indexes by actor and target. Verify representative query plans before rollout.
- 400 for malformed inputs, 401 for invalid sessions, 403 for insufficient authority or self-action, 404 for unknown targets, 409 for state conflicts or last-admin protection. A failed write leaves the dialog open with a localized error. On an uncertain outcome reconcile with the server. On success invalidate affected detail, lists, overview and audit queries.

## 7. Rollout and verification

Backfill existing accounts idempotently, initialize the guard and indexes, and verify at least one active admin. Inspect inconsistent ownership references without exposing content in logs. Deploy compatible session readers and token issuers to all serving processes before enabling mutations. Cut over legacy consumers and enforce personal ownership before enabling admin navigation or MCP parity. Do not run old authorization handlers alongside enabled actions. In an incident disable admin writes and navigation while retaining ownership, revocation and status enforcement. Never roll back to handlers that ignore suspended accounts.

### Acceptance scenarios

1. A USER sees no additional navigation. Anonymous, USER and ADMIN direct requests produce the expected login, forbidden and success states. A forged client role grants no server access.
2. An ADMIN sees one entry, opens each deep link, reloads and returns to their own dashboard. On mobile the five tabs remain unchanged. Verify both themes, English and Vietnamese, keyboard focus and 320–390px, 768px and 1440px layouts.
3. Seed two users and two admins with distinct workspaces. For each personal REST, Agent and MCP entry point assert own operations succeed with appropriate scopes and foreign operations fail. Check mixed-parent tasks, project-only tasks, nested population, search and aggregates. A user named Admin gets normal onboarding.
4. Confirm legacy endpoints and self-service payloads cannot bypass policy. Assert exact response keys on every admin read and mutation, including errors. Seed private strings and verify they never appear in console responses, logs or cache after logout.
5. Verify seven UTC buckets across midnight, zero registrations, equal timestamps across pages, combined filters, empty results, deleted targets, failed counts and independent retry. Verify detail navigation preserves search and position.
6. Exercise every allowed and rejected transition, stale revisions, duplicate submissions, self-actions, concurrent peer demotions/suspensions and audit insert failure against transactional MongoDB. Assert at least one active admin survives and one event exists per committed change.
7. Test legacy and current tokens, refresh races, suspend → restore, forced sign-out, demotion with an open console, a late query response, stream reconnect and a pending tool write. Old sessions remain invalid. A fresh login reflects the new role.
8. Verify the migration can run twice. Check the console-disabled fallback still rejects stale credentials and foreign access. Follow [the repository workflow](../../workflow.md) for the implementation plan, failing tests, integration checks and Playwright evidence before release.

## 8. Subsequent phases

| Phase | Intended outcome | Prerequisite |
| --- | --- | --- |
| P2 · AI operations | Usage by user, model and feature, estimated cost, latency, failures and quota controls | Durable usage events with deduplication, pricing versions and explicit unknown usage. Exclude prompts, reasoning, tool arguments and results. |
| P3 · Monitoring | API, MongoDB, storage, notifications and connector health | Worker heartbeats, last successful scans, delivery counters and redacted failure categories |
| P4 · Platform controls | Announcements, limited settings, feature flags and versioned system skills | Audience rules, validation, audit and rollback per control |
| P5 · Delegation and plans | Granular staff permissions, optional consent-based support and Free/Pro entitlements | Separate permission and entitlement policies with independent reviews |

These phases require separate contracts. No placeholder routes, administrative Agent tools, access to private content or payment processing ship in P1.
