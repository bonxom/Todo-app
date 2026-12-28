# Admin delegation and scoped staff permissions (P5, Task 24)

Date: 2026-12-29
Status: Approved for implementation (P1–P5 approved by the user on 2026-12-29; T24)
Read with: [Admin Console](2026-12-28-admin-console-design.md), [implementation plan](../plans/2026-12-28-admin-console.md) Task 24, and [support consent](2026-12-29-admin-support-design.md) (T25).

## 1. Scope and decisions

Replace implicit "ADMIN can use every console feature" with deny-by-default scoped capabilities layered over the existing active `ADMIN` role. `USER | ADMIN` stays single-valued; personal workspace ownership, session, audit and no-store boundaries from P1 are unchanged. No impersonation, workspace switching, staff CRUD (create/delete/email/password), private-content reads or admin tools in chat/MCP.

- **No implicit grants.** The `ADMIN` role alone grants **zero** console capabilities. Plans/entitlements, subscription tier, support consent, UI state, token claims, migration presence and legacy behavior never grant capabilities. A capability exists only in a stored grant record written by an explicit audited operation.
- **Recovery admins only by explicit migration.** Only accounts named explicitly on the migration CLI become `recovery` admins; they hold every capability. Migration never upgrades all existing admins. The API/UI can never set or clear `recovery`. If a recovery admin is demoted, its staff record (including `recovery`) is cleared; regaining recovery requires a new explicit migration run. Suspension preserves `recovery` and capabilities because restoration preserves role (P1); only a recovery admin may suspend/restore a recovery admin.
- **Least privilege and non-escalation.** Every admin route declares one capability; unknown/unannotated routes deny. No peer/self escalation, no self-service permission edit, no editing/revoking a more-privileged peer, no loss of the last active recovery admin.
- **Common gates.** `ADMIN_WRITES_ENABLED=true` on the server is required for every admin console mutation (guards, announcements, controls, skills, quotas, plans, staff); default off. `VITE_ADMIN_CONSOLE_ENABLED=true` exposes admin navigation/pages; default off. Reads remain available to authorized active admins when writes are off. Never rely on the browser setting for authorization.
- **P5 composition.** P5 capabilities apply to every enabled admin route from P1–P4 and P5 (matrix below), not only to new pages. P4/P2/P3 specs that currently name `active ADMIN` are tightened by this contract once T24 lands; their DTOs and persistence are unchanged.
- **Support (T25).** Staff diagnostic access requires the `support.read` capability defined here **plus** the owner's live 15-minute consent defined in the support contract. Capability alone never reads diagnostics; consent never grants capabilities or a session.
- **Entitlements (T26).** Plan/entitlement eligibility is independent of `role` and of staff capabilities. A Pro `USER` still gets 403 on `/api/admin`; a Free `ADMIN` keeps its granted staff capabilities and gets identical personal limits to a Free `USER`.

## 2. Capability catalog and storage

Closed catalog (exact identifiers; adding one requires a contract update, migration validation and test matrix update):

| Capability             | Covers                                                                                                                                               |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `overview.read`        | `GET /overview` including its five metadata audit events                                                                                             |
| `accounts.read`        | `GET /users`, `GET /users/:id`                                                                                                                       |
| `accounts.manage`      | `POST /users/:id/actions` (suspend/restore/revoke/promote/demote)                                                                                    |
| `audit.read`           | `GET /audit`                                                                                                                                         |
| `usage.read`           | Task 17 usage report reads                                                                                                                           |
| `quotas.read`          | Task 18 quota rule reads                                                                                                                             |
| `quotas.manage`        | Task 18 quota rule writes                                                                                                                            |
| `health.read`          | `GET /health` (Task 20)                                                                                                                              |
| `announcements.read`   | Task 21 announcement reads                                                                                                                           |
| `announcements.manage` | Task 21 announcement create/publish/withdraw                                                                                                         |
| `controls.read`        | Task 22 controls reads                                                                                                                               |
| `controls.manage`      | Task 22 control set/rollback                                                                                                                         |
| `skills.read`          | Task 23 `GET /system-skills` metadata list only                                                                                                      |
| `skills.manage`        | Task 23 system-skill detail/draft/version contents and all mutations                                                                                 |
| `staff.read`           | Staff list, detail and grant history                                                                                                                 |
| `staff.manage`         | Staff grant changes                                                                                                                                  |
| `accounts.readPlans`   | Task 26 entitlement/plan reads (`GET /users/:id/entitlements`)                                                                                       |
| `accounts.managePlans` | Task 26 manual plan assignment (`PUT /users/:id/plan`); exact identifier from the [entitlements contract](2026-12-29-account-entitlements-design.md) |
| `support.read`         | Task 25 staff consent list and diagnostic reads (with live consent)                                                                                  |

Enumeration order above is stable (UI order, audit snapshots). Unknown stored identifiers make the whole grant record fail closed (effective capabilities = none) until corrected; `canAdmin` returns false for unknown capability arguments.

Storage, new collection `admin_staff_access` (owned by `admin` module via `staffGrants.ts`; no Mongoose model exported):

- `accountId` (ObjectId, unique index; references `User`), `recovery` boolean, `capabilities` sorted unique array of catalog identifiers, `revision` nonnegative integer (0 for a new record), `createdAt`, `updatedAt`.
- A missing record means an active `ADMIN` with zero capabilities. Records are not auto-created on role change. Records for suspended admins are retained but yield zero effective capabilities while suspended. Records for `USER` accounts are ignored and cleared on demotion (below).
- Singleton guard `_id: "account-access"` from P1 (`accountAccess.lockAccess`) serializes **all** access and staff mutations in one transaction namespace; staff writes abort if the guard is absent. Existing migrations/index creation stay idempotent and never drop unrelated indexes.
- Immutable metadata audit collection `staff_events` (separate from P1 `audit_events`, announcements/controls events and §9 skill history): `occurredAt`, `actorId`, `targetId`, `requestId`, `operation` (`RECOVERY_BOOTSTRAP | GRANTS_SET | GRANTS_CLEARED`), `reasonCode` (`SUPPORT_REQUEST | SECURITY | POLICY | STAFF_CHANGE | CORRECTION | null`; null only for `RECOVERY_BOOTSTRAP`), `beforeCapabilities`, `afterCapabilities`, `beforeRevision`, `afterRevision`. Capability names only; no names, emails, bodies or private content. Application code is insert-only; TTL on `occurredAt` is 365 days (`31536000s`); reads ignore records older than 365 days. Account deletion hooks do not remove staff events.

Effective capabilities of an actor are recomputed on every request (no caching in JWT or process): `recovery === true && role === ADMIN && status === ACTIVE` → all catalog capabilities; otherwise `role === ADMIN && status === ACTIVE` → stored `capabilities` (validated against catalog). Suspended users, `USER`s and invalid records → none.

## 3. Authorization, serialization and invariants

- **Pure checks.** `canAdmin(actor, capability): boolean` is pure: active ADMIN (role/status/current session verified by caller), closed catalog member, and either recovery or capability present. `expect(canAdmin(actor, "unknown")).toBe(false)`. Reads and writes first authenticate (`protect` reloads role/status/sessionVersion), then require `ADMIN`, then the route's declared capability; missing capability returns 403 before loading the target (no existence probing). A zero-capability active admin may still call `GET /api/admin/capabilities` to render the no-access shell.
- **Write transaction.** Every staff mutation and every existing P1 account action runs in one MongoDB transaction using the shared `account-access` guard: `$inc` guard (abort if absent) → reload actor by `req.user._id` matching authenticated `sessionVersion`, `ACTIVE`, `ADMIN`, and recompute current capabilities from DB → reject 401/403 if changed/revoked → reload target and staff record → validate capability rules and `expectedRevision` → write grant/account change → append exactly one event → commit; return only after commit. Retry transient write conflicts with a fresh snapshot and repeat **all** checks (including actor capabilities). No external side effect inside the transaction; audit failure rolls everything back.
- **Staff grant replacement rules (`POST /staff/:id/grants`).** Target must be an existing `ADMIN` (404 otherwise). Actor must hold `staff.manage`. Additionally:
  - no self-edit (actor id equals target id → 403);
  - target must not have `recovery: true` (recovery grants are immutable; any edit → 403);
  - target's current `capabilities` must be a subset of the actor's effective capabilities (cannot edit a more-privileged peer → 403);
  - every requested capability must be in the closed catalog and in the actor's effective capabilities; granting or removing `staff.manage` (including a full-set replacement that changes it) is allowed **only** for a recovery ADMIN; a delegated `staff.manage` holder can edit only targets that do not currently hold `staff.manage` and can set only capabilities they themselves hold (never `staff.manage`);
  - `recovery` is never accepted as input and cannot be changed;
  - duplicate capabilities = 400; capabilities sorted/deduplicated by server; strict Zod body rejects unknown fields;
  - `expectedRevision` must equal the current record revision (missing record = 0), else 409.
    On success replace `capabilities`, increment only the staff record `revision` (not `accessRevision`, `sessionVersion`, `role` or `status`, so P1 account-action revisions and sessions are unaffected), append `GRANTS_SET`. Effective authorization changes immediately because every request reloads grants; open tabs get 403 on the next call and must refetch capabilities.
- **Account actions extended (P1 Task 9 routes).** All five actions require `accounts.manage`; P1 preconditions, self-action ban, revision check, session revocation/counter rules and audit event remain. Add:
  - any action on a target with `recovery: true` requires actor `recovery: true`;
  - any action whose target is an `ADMIN` requires actor effective capabilities to be a superset of target's stored capabilities (recovery covers all); otherwise 403 (prevents lower-privileged staff suspending/revoking/demoting higher-privileged peers or restoring them without authority);
  - `SUSPEND` on a recovery ADMIN requires actor recovery and must leave at least one `ACTIVE` recovery ADMIN; otherwise 409 `LAST_RECOVERY_ADMIN`;
  - `DEMOTE` on a recovery ADMIN requires actor recovery, must leave at least one `ACTIVE` recovery ADMIN, and clears the target's staff record (`capabilities: []`, `recovery: false`, increment revision) with a `GRANTS_CLEARED` event in the same transaction; re-promotion later starts with zero capabilities and no recovery;
  - `DEMOTE` of any ADMIN clears its staff record the same way;
  - `PROMOTE` of a `USER` requires accounts.manage and creates **no** capabilities/recovery (missing record = zero); `RESTORE` keeps stored capabilities/recovery and follows the target coverage rule above;
  - P1 last-active-admin invariant still applies and is checked in the same guard transaction.
- **Unknown operation or missing route declaration** denies with 403/404 per HTTP conventions; a route-inventory test fails if any registered `/api/admin` route lacks an explicit capability claim (except `GET /api/admin/capabilities`).
- **Error codes** follow existing admin conventions with no private input echoed: 400 malformed/unknown capability/duplicates, 401 session, 403 authority/self/protected target, 404 unknown account/route target, 409 stale revision/last recovery admin/state conflict. A disabled write gate rejects with the existing `ADMIN_WRITES_DISABLED` error defined by that route's contract (P1/P2b/P3/P4/P5 own the status code); capability checks run after active-ADMIN authentication and before the write gate unless the route contract orders them otherwise. Rejections log redacted actor/target IDs, route template, request ID and code only.

## 4. HTTP contracts (staff management)

All under existing `/api/admin` prefix; private, `Cache-Control: private, no-store`; ISO 8601 UTC dates; strict Zod bodies; exact response keys (no populated refs, sessions or internal fields). Cursor/limit rules match P1 (default 25, max 100, opaque cursors bound to filters).

```ts
type StaffCapability = /* union of the 19 catalog identifiers above */ string;
type StaffSummary = {
  id: string;
  name: string;
  email: string;
  role: "ADMIN";
  status: "ACTIVE" | "SUSPENDED";
  recovery: boolean;
  capabilities: StaffCapability[]; // stored; effective set is empty while SUSPENDED
  revision: number;
};
type StaffReason =
  "SUPPORT_REQUEST" | "SECURITY" | "POLICY" | "STAFF_CHANGE" | "CORRECTION";
type StaffEvent = {
  id: string;
  occurredAt: string;
  actorId: string;
  targetId: string;
  requestId: string;
  operation: "RECOVERY_BOOTSTRAP" | "GRANTS_SET" | "GRANTS_CLEARED";
  reasonCode: StaffReason | null;
  beforeCapabilities: StaffCapability[];
  afterCapabilities: StaffCapability[];
  beforeRevision: number;
  afterRevision: number;
};
type StaffGrantsInput = {
  capabilities: StaffCapability[];
  expectedRevision: number;
  reasonCode: StaffReason;
};
type StaffPage = { items: StaffSummary[]; nextCursor: string | null };
```

| Method and path                    | Capability              | Input / success                                                                                                                          |
| ---------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/admin/capabilities`      | active `ADMIN` only     | `{ capabilities: StaffCapability[]; recovery: boolean }` effective grants of caller                                                      |
| `GET /api/admin/staff`             | `staff.read`            | `q` (normalized prefix), `status`, `cursor`, `limit` → `StaffPage` of ADMIN accounts including suspended, newest-first with ID tie-break |
| `GET /api/admin/staff/:id`         | `staff.read`            | `StaffSummary` + `recentEvents: StaffEvent[]` (latest 5) for an ADMIN account; 404 if missing or a `USER`                                |
| `GET /api/admin/staff/:id/events`  | `staff.read`            | `actorId` optional, `operation`, `from`, `before`, `cursor`, `limit` → `{ items: StaffEvent[]; nextCursor: string                        | null }` for that target, newest first, retains deleted/missing IDs |
| `POST /api/admin/staff/:id/grants` | `staff.manage` + writes | `StaffGrantsInput` → `{ staff: StaffSummary; eventId: string }`; full-set replacement; returns only after commit                         |

If a response is lost, clients reload staff detail and events before retrying; a retry with the same `expectedRevision` returns 409 (no double commit). No endpoint accepts actor ID, next `recovery`, `role`, `status`, session changes or free text. Staff records are never exposed through personal APIs or MCP.

## 5. Per-feature permission matrix

Every row is enforced server-side; UI hides disallowed navigation but never authorizes. "W" = requires `ADMIN_WRITES_ENABLED=true` (else 503). Recovery admins pass every capability row; W still applies.

| Task  | Method & route (under `/api/admin` unless noted)                            | Capability                               | W   | Notes                                                                                                                                 |
| ----- | --------------------------------------------------------------------------- | ---------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------- |
| T8    | `GET /overview`                                                             | `overview.read`                          | —   | Includes five recent account audit events                                                                                             |
| T8    | `GET /users`, `GET /users/:id`                                              | `accounts.read`                          | —   | Scalar counts; no private content                                                                                                     |
| T9    | `POST /users/:id/actions`                                                   | `accounts.manage`                        | W   | Target coverage/self/recovery/last-admin rules in §3                                                                                  |
| T8    | `GET /audit`                                                                | `audit.read`                             | —   | Metadata only, 365d retention                                                                                                         |
| T17   | `GET /usage`                                                                | `usage.read`                             | —   | Content-free usage data; exact DTO in P2b contract                                                                                    |
| T18   | `GET /quota`                                                                | `quotas.read`                            | —   | Enforcement unchanged                                                                                                                 |
| T18   | `PUT /quota`                                                                | `quotas.manage`                          | W   | Revision-checked, audited; this is the P5 quota-override capability P2b defers to                                                     |
| T20   | `GET /health`                                                               | `health.read`                            | —   | P3 probe gate still applies                                                                                                           |
| T21   | `GET /announcements`                                                        | `announcements.read`                     | —   | Metadata/body reads for console only                                                                                                  |
| T21   | `POST /announcements`, `POST /announcements/:id/actions`                    | `announcements.manage`                   | W   | P4 transaction/audit rules                                                                                                            |
| T22   | `GET /controls`                                                             | `controls.read`                          | —   | Finite registry                                                                                                                       |
| T22   | `POST /controls`                                                            | `controls.manage`                        | W   | P4 transaction/audit rules                                                                                                            |
| T23   | `GET /system-skills`                                                        | `skills.read`                            | —   | Metadata list only; no draft/version bodies                                                                                           |
| T23   | `GET /system-skills/:id`, `GET /:id/versions`, `GET /:id/versions/:version` | `skills.manage`                          | —   | Contents restricted to authorized editors (§9)                                                                                        |
| T23   | `POST /system-skills`, `PUT /:id/draft`, `POST /:id/actions`                | `skills.manage`                          | W   | §9 rules and skill history unchanged                                                                                                  |
| T24   | `GET /capabilities`                                                         | active ADMIN only                        | —   | Own effective grants; needed for zero-capability shell                                                                                |
| T24   | `GET /staff`, `GET /staff/:id`, `GET /staff/:id/events`                     | `staff.read`                             | —   | Account metadata + capability metadata only                                                                                           |
| T24   | `POST /staff/:id/grants`                                                    | `staff.manage`                           | W   | §3 non-escalation rules                                                                                                               |
| T25   | `GET /support/consents`, `GET /support/consents/:id/diagnostics`            | `support.read`                           | —   | Feature flag plus live owner consent required for diagnostics; list shows only caller's consents; see T25 spec                        |
| T26   | `GET /users/:id/entitlements`                                               | `accounts.readPlans`                     | —   | Plan/limit/usage metadata; no private content; exact DTO in entitlements contract                                                     |
| T26   | `PUT /users/:id/plan`                                                       | `accounts.managePlans`                   | W   | Self-assignment forbidden; recheck capability inside the account-access → entitlements guard transaction; plans grant no capabilities |
| owner | `GET /api/entitlements/me`                                                  | authenticated account (own record only)  | —   | Personal read, not admin; no role/plan escalation                                                                                     |
| owner | `GET/POST /api/support/consents`, `POST /api/support/consents/:id/revoke`   | authenticated account (own records only) | —   | Personal self-service, not admin; T25 spec                                                                                            |

No admin mutation changes `recovery`, grants capabilities implicitly, or grants plan entitlements. Announcements/controls/skills/plans cannot edit staff permissions; staff grants cannot change plans, roles (except via the audited account actions above) or session state. Quota/plan enforcement and role/plan parity remain as defined in their contracts (Tasks 18 and 26): identical limits for `USER` and `ADMIN` on the same plan, and a `USER` never reaches `/api/admin` regardless of plan. P2a AI-usage collection intentionally exposes no admin HTTP route, so it has no capability row.

## 6. Migration, rollout and rollback

- **Migration CLI:** new `backend/scripts/migrate-staff-access.ts` (dry-run default, `--apply` required; accepts repeatable explicit `--recovery-account <id>`, no env/list inference; no other automatic grant path). Validate every given ID exists, is `ADMIN` and `ACTIVE`; initialize guard/indexes idempotently; for each explicit account `$setOnInsert`/ensure `recovery: true` with the full catalog and `revision >= 0`; if a named account already has a recovery record, leave its audit state untouched (no duplicate events); write one `RECOVERY_BOOTSTRAP` event per newly created record with `actorId: "system:migration"` and `requestId: "migration:<runId>"`. Abort nonzero and change nothing when: no explicit accounts, any invalid/non-admin/suspended account, duplicate conflicting flags, storage/transaction unavailable, or result has zero active recovery admins. Never grant capabilities to admins not named. Re-running is a no-op; deleted/unknown accounts are reported and fail rather than being skipped silently. Operator instructions record emergency recovery: disable `ADMIN_WRITES_ENABLED`, run the CLI naming the verified recovery account ID, then re-enable writes; this is the only way to create a recovery admin.
- **Rollout:** ship storage/guard/migration, capability middleware and updated checks for every enabled route with both flags off; run migration naming the designated recovery admin(s); verify all other admins have zero capabilities and `GET /api/admin/*` returns 403 until granted; tests cover the full matrix before enabling navigation, then enable writes separately. Task 24 lands before relying on P2–P4/P5 restricted routes; every later admin route must add its capability annotation in the same change that adds it (route-inventory test). Until each P2–P4/P5 route carries its annotation, keep the T24 deployment behind the same default-off admin flags and do not claim P5 enforcement there; Task 24's completion gate is the full route inventory from P1–P4 plus T24 routes, and T25/T26 add their own annotations.
- **Rollback:** set `ADMIN_WRITES_ENABLED=false` to block all admin mutations including grant changes; set `VITE_ADMIN_CONSOLE_ENABLED=false` to remove navigation. **Never roll back the backend to pre-T24 capability-blind code while delegated grants exist**, because active `ADMIN` would implicitly regain every console action; this is prevented by making a binary rollback an explicit incident runbook step: first revoke all non-recovery grants/remove delegated admins via the audited flow (leaving only recovery admins), then roll back and accept that pre-T24 code grants all active admins full legacy console access, then reapply migration after restoring T24 code. Recovery for lost permissions: a recovery admin re-grants; lost recovery admin: explicit migration CLI naming the verified account. Existing audit/staff events are retained; no destructive collection drop.

## 7. UI

Add **Staff & permissions / Nhân sự & phân quyền** at `/admin/staff` and detail/history for ADMIN accounts; show in console navigation only when the actor holds `staff.read` and `VITE_ADMIN_CONSOLE_ENABLED=true`. Hide/omit console pages the actor lacks capability for; direct URL access shows a localized **You don't have access to this section / Bạn không có quyền truy cập mục này** state with Back to Orbit (no admin queries mounted before capability verification). A zero-capability active admin sees the shell with no available sections and Back to Orbit.

- Reuse P1 actor-scoped queries, session expiry, cancellation and no-store handling; add `capabilities` to the actor's console bootstrap via `GET /api/admin/capabilities`, refreshed on entry, window focus and after any 403. Staff mutations never optimistically change data; on success invalidate staff detail/list/events and the actor's capabilities if self was affected (self is not editable, but focus refresh still applies).
- List shows name, email, role, access status, recovery badge **Recovery admin / Quản trị khôi phục**, capability count and revision; filters `q`/status; empty state **No administrators found / Không tìm thấy quản trị viên**. Read-only mode when writes are off or actor lacks `staff.manage`: banner **Read-only — staff changes are disabled / Chỉ xem — thay đổi phân quyền đang bị tắt** and no edit controls. Recovery rows and the actor's own row show no edit control.
- Edit dialog: capability groups matching the catalog, explicit consequence text, required `reasonCode` dropdown, server `expectedRevision` hidden field, current capabilities vs proposed diff, Cancel default focus, pending double-submit disabled, dismissal restores focus, 409 reloads detail and requires confirmation, 403 refreshes capabilities and closes disallowed UI, loss of permission while open aborts/reconciles, results announced. History shows UTC timestamps, actor/target IDs, operation, bounded capability diffs and request ID.
- Responsive 320–390px, 768px, 1440px; existing five mobile tabs unchanged; EN/VI namespace keys; semantic V2 tokens, both themes; keyboard reachable with 44px targets; colour never the sole capability/status cue.

## 8. Required evidence

- Pure: `canAdmin` unknown/closed/active/suspended/USER/recovery; `canSupport` interaction unchanged; capability sort/validation; invalid stored record fails closed.
- Integration (`B/test/adminPermissions.integration.test.ts`, plus updated `adminActions.integration.test.ts`): full capability × route matrix for anonymous, USER, zero-capability ADMIN, each capability-granted ADMIN, recovery ADMIN, suspended admin, revoked session, staged writes flag; migration explicit only/idempotent/abort cases; forged body `recovery`/`capabilities`/`actorId`; unknown capability/duplicate/unknown field; self-grant; lower-privileged peer edit denied; grant/revoke immediate next-request 403; grants API cannot alter recovery; staff.manage grant only by recovery; concurrent grant edits via independent connections (one commits, one 409); demote clears grants and re-promotion starts zero; last-active-admin regression; suspend/demote race against last active recovery admin keeps at least one; audit insert failure rolls back; exact keys and sentinel private strings absent from responses, events and logs; every admin route has a declared capability.
- Playwright (`F/e2e/admin-staff.spec.ts`): nav visibility by capability, direct URL 403, read-only/writes-off, edit dialog keyboard/focus/409/pending, self/recovery protected, revocation in second browser context hides/disables pages, EN/VI, themes, 320–390/768/1440px. No real deploy.
