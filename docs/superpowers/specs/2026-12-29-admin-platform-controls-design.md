# Admin platform controls (P4, Tasks 21–23)

Date: 2026-12-29
Status: Approved for implementation (P1–P5 approved by the user on 2026-12-29)
Read with: [Admin Console](2026-12-28-admin-console-design.md) and [implementation plan](../plans/2026-12-28-admin-console.md), Tasks 21–23.

## 1. Scope and boundaries

P4 adds two narrow admin-managed platform controls: plain-text announcements and allowlisted typed controls for suggested replies. Task 23 is governed verbatim by [spec §9](2026-12-28-admin-console-design.md#9-p4--admin-managed-system-skills); this document only adds its P4 cutover gate and links back to §9.

- Preserve the P1 identity, ownership, session, audit and no-store boundaries. `USER | ADMIN` remains single-valued. No impersonation, workspace switching, staff CRUD, account deletion, private-content reads or automatic privilege changes.
- All admin routes stay under `/api/admin`. New persistence belongs to a new `platform` module (`backend/src/modules/platform`) with a public barrel; `admin` composes it and no reverse import is allowed. System skills remain owned by `skills` as specified in §9.
- **Existing admin gates apply:** `ADMIN_WRITES_ENABLED=true` is required on the server for every P4 mutation; default off. `VITE_ADMIN_CONSOLE_ENABLED=true` is required to expose admin navigation/pages; default off. Never rely on the browser setting for authorization. Reads remain available to an active ADMIN when writes are off; personal `GET /api/announcements` and stored control revisions remain live.
- **P5 composition:** P5 scoped capabilities are restrictions/grants layered over an **active ADMIN**. P4 routes require the P1 active-ADMIN gate now; when P5 lands, each P4 route additionally requires the P5 capability for that page. Capability identifiers, defaults and any recovery grant are defined by the P5 contracts (`admin-delegation-design`, `account-entitlements-design`); they are applied only by explicit, audited migration. P4 never creates, backfills, infers or silently restores a permission or plan.
- **Privilege non-broadening:** neither announcements nor `/controls` can change roles, permissions, plans, ownership, authentication, token verification, privacy, audit retention, admin gates, deployment flags, tool availability or personal skills. `/controls` is a finite registry, not an environment editor. Announcements are inert plain text, not actions or links that grant capabilities. No chat/MCP admin tools are added.

## 2. Shared persistence, permissions and failure rules

### Storage

Use a new `platform` module with three collections (plus one singleton guard):

- `platform_announcements`: current revision snapshot and state (`status`, revision counters, timestamps, author IDs).
- `platform_announcement_revisions`: immutable per-revision snapshots `(announcementId, revision, title, body, audience, startsAt, endsAt, createdAt, createdBy)`.
- `platform_control_revisions`: immutable `(key, revision, value, rollout, createdAt, actorId)` snapshots; `platform_control_heads` stores each key's current pointer.
- `platform_events`: immutable metadata-only events: `entityType` (`ANNOUNCEMENT | CONTROL`), `entityId`, `operation`, `revision`, `previousRevision`, `actorId`, `requestId`, `occurredAt`. Never store announcement bodies, skill bodies or private content in events; this collection is separate from P1 `AuditEvent` and §9 skill history. Application code is insert-only; a 365-day metadata retention applies to events.
- `platform_guard` singleton `_id: "platform"` serializes platform mutations. An idempotent migration creates indexes and the guard, aborting if absent. Missing guard or storage failure fails writes closed; no mutation is retried without a fresh transaction.
- Import from other modules only through public barrels; no exported Mongoose models. Account deletion hooks do not remove platform records.

### Writes

Every mutation (`POST` on announcements/controls and §9 skill mutations when enabled) runs in one MongoDB transaction:

1. `$inc` the existing platform guard (abort if absent), then re-read the actor by `req.user._id` matching the authenticated `sessionVersion`, `role: ADMIN` and `status: ACTIVE`. Reject untrusted/revoked actor with 401/403.
2. Compare the client's nonnegative integer `expectedRevision` with the current entity revision; validate the resulting state and invariants. Reject stale, duplicate or invalid transitions with 409 (400 for malformed input).
3. Write the immutable revision/head (or skill state per §9) and one `platform_events` record (or §9 audit record). Return only after commit. Retry transient write conflicts with a fresh snapshot and repeat all checks. No external side effect inside the transaction.
4. Failed validation or audit insertion rolls back the entire change. Unknown fields are rejected with strict Zod schemas. Response keys are exact; no internal fields or populated documents.

All admin and personal responses use private `no-store` caching, ISO 8601 UTC dates, string IDs, and existing AppError conventions. Logs contain redacted IDs/codes only, never bodies, values, emails, tokens or raw request payloads. Stored revisions are never edited or deleted in place; rollback creates a new revision.

## 3. Task 21 — targeted announcements

### Model and audience

`Announcement` fields: `id`, `revision`, `status` (`DRAFT | PUBLISHED | WITHDRAWN`), `title`, `body`, `audience` (`ALL | FREE | PRO`), `startsAt`, `endsAt`, `createdAt`, `updatedAt`, `publishedAt | null`, `withdrawnAt | null`. `title` is 1–120 trimmed single-line characters; `body` is 1–2000 trimmed characters with newlines allowed. Reject control characters and `<`/`>` markup in both fields; render as text only, never HTML or Markdown. Require valid UTC dates with `startsAt < endsAt`.

State transitions: `DRAFT → PUBLISHED → WITHDRAWN`. A draft may be replaced by a new draft revision; a published revision is immutable. Publishing an expired draft (`endsAt <= server now`) is rejected (409). Withdrawal is terminal for that announcement; create a new announcement for a new message. Each committed write increments `revision` and appends one event.

Audience is resolved on the server:

```ts
type AccountPlan = "FREE" | "PRO";
type PlanResolver = (ownerId: string) => Promise<AccountPlan>;
```

The platform module declares `PlanResolver` and defaults to `async () => "FREE"` until P5 wires the real source through `bootstrap.ts`; the P5 contract is [account-entitlements-design](2026-12-29-account-entitlements-design.md). `visibleTo(announcement, account: { id: string; plan: AccountPlan }, now: Date)` is true only for `PUBLISHED` announcements where `startsAt <= now < endsAt` and `audience === "ALL"` or matches the resolved plan. The end is exclusive (`now === endsAt` is false). Plan-resolution failure skips only `FREE`/`PRO` items; `ALL` remains available and the failure is logged with a sanitized code. Admin responses and previews never return member lists, emails or plan assignments.

### HTTP (strict Zod bodies; exact keys)

- `GET /api/announcements` — authenticated personal endpoint; no console-navigation gate. Returns `{ items: PublicAnnouncement[], asOf }`, where `PublicAnnouncement` has only `id`, `revision`, `title`, `body`, `startsAt`, `endsAt`, `publishedAt`. Only currently visible items are returned, newest `publishedAt` first then descending ID, capped at 20. Never expose drafts, withdrawn items, audience or plan data.
- `GET /api/admin/announcements` — active ADMIN; returns `{ items: Announcement[], nextCursor: string | null }`, newest first, P1 cursor rules (`limit` default 25, max 100).
- `POST /api/admin/announcements` — active ADMIN, writes enabled:
  - `{ title, body, audience, startsAt, endsAt }` creates a `DRAFT` revision 1 (201).
  - `{ id, expectedRevision, title, body, audience, startsAt, endsAt }` replaces an existing `DRAFT` with the next revision (200); non-draft → 409, missing → 404, stale revision → 409.
  - Success: `{ announcement: Announcement, eventId: string }`.
- `POST /api/admin/announcements/:id/actions` — body `{ action: "PUBLISH" | "WITHDRAW", expectedRevision: number }`; success `{ announcement, eventId }`. Only `DRAFT → PUBLISHED` and `PUBLISHED → WITHDRAWN` are valid; everything else is 409. Publishing and withdrawal commit state plus event atomically.

Withdrawal takes effect immediately server-side. No push channel is required: personal clients refetch on window focus, on a 60-second visible interval, on reload and after a local admin mutation. Another open session sees disappearance at its next refetch/refresh.

### UI

Admin route `/admin/announcements` lists drafts/published/withdrawn announcements with status, audience, period and UTC timestamps; supports create, edit draft, preview (safe plain-text banner), save draft, publish confirmation and withdraw confirmation. Confirmation must state audience, period and consequences; default focus Cancel, trap/restore focus, disable duplicate submit, never optimistically mutate. A 409 reloads the latest item, preserves local draft edits and requires renewed confirmation.

The shared `PlatformAnnouncement` component mounts once in each personal layout shell (V1 and V2), not inside the admin console. It renders nothing while loading, when none are eligible, or on request failure (no empty placeholder, no blocking of personal work). Eligible announcements show title/body as plain text with a localized dismiss control; dismissal is in-memory for the session/actor and is not persisted. Refetch focus/60s; actor/session changes abort queries and clear state; query keys are actor-scoped. No announcement content in localStorage, analytics, logs or URLs.

Copy in EN/VI includes: `Announcements / Thông báo`, `Draft / Bản nháp`, `Published / Đã xuất bản`, `Withdrawn / Đã thu hồi`, audience `All accounts / Tất cả tài khoản`, `Free`, `Pro`, `Preview / Xem trước`, `Save draft / Lưu bản nháp`, `Publish / Xuất bản`, `Withdraw / Thu hồi`, `Dismiss announcement / Ẩn thông báo`, `No announcements yet / Chưa có thông báo`, conflict `This announcement changed. Review the latest version. / Thông báo đã thay đổi. Hãy xem phiên bản mới nhất.`, and read-only `Admin changes are disabled. / Thay đổi quản trị đang tắt.` Follow the P1/V2 UI guide: EN/VI, themes, keyboard, 44px targets, 320–390/768/1440px, visible errors and polite live announcements.

## 4. Task 22 — typed controls and suggested replies

### Registry

The only approved keys are:

| Key                         | Type    | Allowed                                             | Unconfigured default                                                                                      | Safe fallback |
| --------------------------- | ------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------- |
| `suggestedReplies.enabled`  | boolean | `true`, `false`                                     | Existing env behavior: `CHAT_SUGGESTED_REPLIES_ENABLED` exact `"true"`, with current unset default `true` | `false`       |
| `suggestedReplies.maxCount` | integer | `1..4` (current validation/tool/UI hard limit is 4) | `4`                                                                                                       | `4`           |

`parseControl(key, raw)` is driven by this finite typed registry and throws for unknown keys (for example `JWT_SECRET`), wrong types, out-of-range values or malformed rollouts. No arbitrary key registration or environment editor exists.

```ts
type ControlKey = "suggestedReplies.enabled" | "suggestedReplies.maxCount";
type Rollout =
  | { mode: "ALL" }
  | { mode: "GROUP"; groupCount: number; activeGroups: number[] };
```

`GROUP` requires integer `groupCount` 2–20 and unique integer `activeGroups` in `0..groupCount-1` (sorted by the server; an empty list means nobody). Cohort assignment is server-side and deterministic: take the first 32 bits of SHA-256 of `orbit-platform-v1:${key}:${ownerId}` modulo `groupCount`. It is stable across instances/restarts and independent per key. The client never supplies owner IDs or cohorts. Unconfigured values behave as `rollout: { mode: "ALL" }`.

### HTTP

Types:

```ts
type ControlRevision = {
  key: ControlKey;
  revision: number;
  value: boolean | number;
  rollout: Rollout;
  createdAt: string;
  actorId: string;
  previousRevision: number | null;
};
type ControlEntry = {
  key: ControlKey;
  valueType: "BOOLEAN" | "INTEGER";
  allowedValues: Array<boolean | number>;
  unconfiguredDefault: boolean | number;
  safeFallback: boolean | number;
  revision: number; // 0 means unconfigured
  value: boolean | number;
  rollout: Rollout;
  source: "DEFAULT" | "DB";
  updatedAt: string | null;
  updatedBy: string | null;
  revisions: ControlRevision[]; // newest-first, latest 20 summaries
};
type ControlWrite =
  | {
      action: "SET";
      key: ControlKey;
      expectedRevision: number;
      value: boolean | number;
      rollout: Rollout;
    }
  | {
      action: "ROLLBACK";
      key: ControlKey;
      expectedRevision: number;
      targetRevision: number;
    };
```

- `GET /api/admin/controls` — active ADMIN; returns `{ items: ControlEntry[] }` in registry order. When unconfigured, returns the env-compatible default (for `enabled`) or `4` (for `maxCount`), `revision: 0`, `source: "DEFAULT"`.
- `POST /api/admin/controls` — active ADMIN, writes enabled; exact body is `ControlWrite`. `SET` creates the next immutable revision; `ROLLBACK` copies the selected prior revision's value and rollout into a **new** revision (never mutates history). Success `{ control: ControlEntry, eventId }`. Unknown keys/invalid values/rollouts return 400; missing rollback target 404; stale `expectedRevision` 409. `expectedRevision: 0` is valid only when unconfigured.
- Once a DB revision exists, it is the authoritative source and env changes are ignored. There is no env-to-DB migration; existing env behavior is only the unconfigured default. Values/history are never deleted.
- Control-event records reference key/revision only; they never contain arbitrary values. Revisions are retained for rollback/history; events are metadata-only with 365-day retention.

### Resolution, caching and fallback

A central platform resolver returns `{ enabled: boolean; maxCount: number; revision: number }` for an authenticated owner. It reads the current head with a per-key in-memory TTL no longer than 5 seconds; a committed local write invalidates that key immediately. Other instances converge within the TTL (tested with two instances). Turn-pinned snapshots are persisted with the turn/run and reused on resume/recovery.

1. Unconfigured key: use env-compatible default (`CHAT_SUGGESTED_REPLIES_ENABLED` semantics) and `maxCount: 4`, rollout all.
2. Configured key in a reachable store: apply stored value; for `enabled` also require the owner's cohort to be in `activeGroups` (otherwise effective `enabled: false`). Group/membership details are never returned to personal clients.
3. Store/read failure or a corrupt stored revision: fail closed to `{ enabled: false, maxCount: 4 }`. Chat, tools, task writes and existing stored suggestions remain functional and readable; log only a sanitized code. No stale enabled value overrides failure.

### Server consumers

Replace runtime env reads at these seams with the platform resolver:

- `GET /api/ai/conversations/capabilities` and the conversation `capabilities` projection return effective `suggestedReplies: boolean` for the authenticated actor and add `suggestedRepliesMaxCount: number` (1–4). Absence of the new field on old clients means default 4; old clients continue to gate on `suggestedReplies`.
- Agent tool setup exposes `suggest_replies` only when the turn's pinned effective value is enabled, with `maxItems` equal to pinned `maxCount` (1–4) and matching description bounds. `parseSuggestRepliesInput` / `suggestedRepliesSchema` enforce the same maximum while retaining the hard limit of 4; no extra LLM calls, retries, tool rounds or budgets are added.
- `suggestedReplyPublication` uses the pinned effective value and maximum; a disabled turn publishes no suggestions, and stored history remains unchanged.
- Frontend `aiService`/conversation consumers read `suggestedReplies` and optional `suggestedRepliesMaxCount`; hide suggestion buttons when disabled or rollout-excluded; parse historical stored suggestions up to 4 regardless of a later lower `maxCount` so old conversations stay readable. New turns render only server-validated suggestions.
- No changes to A2UI flags, task proposals, personal settings or unrelated feature flags.

### Admin UI

`/admin/controls` shows the finite registry only: source (`Unconfigured — using deployment default / Chưa cấu hình — đang dùng mặc định triển khai` vs a saved revision), suggested-replies enabled, maximum count 1–4, and rollout (`All accounts / Tất cả tài khoản` or `Groups / Nhóm`, group count 2–20, active-group checkboxes). A confirmation summarizes key, proposed value, rollout share/groups and that impact begins for new turns within the cache window; no member lists are shown. Saves and rollbacks compare `expectedRevision`; 409 reloads the latest entry, preserves unsaved choices locally and requires renewed confirmation. Buttons are disabled while pending or when writes are off; default focus Cancel, restore focus, announce results and never mutate optimistically. Rollback copy: `Rollback to revision {n}? This creates a new revision. / Khôi phục về phiên bản {n}? Thao tác này tạo phiên bản mới.` Conflict copy mirrors announcements. Include loading, read-only, empty-history, error/retry and unavailable states in EN/VI per P1 conventions.

## 5. Task 23 — system skills by reference

The complete normative contract is [spec §9](2026-12-28-admin-console-design.md#9-p4--admin-managed-system-skills), verbatim. Do not duplicate, relax or rewrite its ownership, limits, editing, history, API, transaction, runtime or acceptance rules here; any conflict resolves in favor of §9. The Task 23a–23d slices and files are in the [plan](../plans/2026-12-28-admin-console.md).

Only the P4 delivery gate is added:

- Add a deploy-only setting `SYSTEM_SKILLS_CATALOG_ENABLED` (default `false`; not an admin-editable control and never accepted by `/controls`). It is not a second live source of truth after cutover.
- While false: keep the existing file-backed registry path; hide `/admin/system-skills` and reject its mutations; run the §9 dry-run import and `--apply` on an uninitialized replica set. Verify each imported snapshot, including canonical versions, against the original loader, confirm the initial published generation is valid, and make repeat import a no-op. A missing `conversation`, invalid manifest, unsupported document or partial import blocks cutover.
- Before enabling, ship generation-aware readers to all serving instances and confirm no admin skill changes were accepted. Enable `SYSTEM_SKILLS_CATALOG_ENABLED=true` on every instance only after the verified import and valid initial generation. After that, the database is the only live catalog: no file fallback for a missing/corrupt generation; fail closed and block readiness as §9 requires. Admin edits additionally require `ADMIN_WRITES_ENABLED=true` and the active-ADMIN/P5 capability checks.
- Recovery disables admin writes first and restores a verified generation with an audit record (§9); it never flips back to the file catalog as a live source. File assets remain bootstrap/recovery input only. No automatic privilege or capability grant accompanies recovery.

## 6. Rollout, rollback and verification

**Rollout order.** P1 console/audit/session/cache must be present. Deploy migrations/indexes/guard and the platform module with `ADMIN_WRITES_ENABLED=false` and `VITE_ADMIN_CONSOLE_ENABLED=false`. Ship announcements endpoint/component and controls resolver with unconfigured env-compatible defaults; verify suggested-reply capability parity and two-instance cache behavior before enabling navigation. Enable reads/navigation, then writes only after the announcement and control test evidence is green. Announcements and controls do not require §9 cutover; Task 23 follows §5/§9 independently.

**Rollback/incident.** Set `ADMIN_WRITES_ENABLED=false` to reject all P4 mutations (503 `ADMIN_WRITES_DISABLED`) while published announcements, stored control revisions, personal APIs and §9 runtime guidance continue; set `VITE_ADMIN_CONSOLE_ENABLED=false` to hide admin navigation/pages. For suggested replies, create a new settled-off revision through the controls API when writes are available; if the control store is unavailable, consumers fail closed to disabled/4. Do not delete revisions/events. Rolling back a binary to an env-only control reader requires a compatible deployment plan and stops DB revisions from taking effect; deploy compatible readers before re-enabling DB controls. Never roll back to handlers that omit P1 status/session/ownership checks or to file-backed live skill guidance after §9 cutover. No real deployment is performed by this design.

**Required tests.** Follow [workflow](../../workflow.md) and the plan's RED → GREEN commands:

- `B/test/adminAnnouncement.integration.test.ts`: draft invisibility, ALL/FREE/PRO with injected resolver (default FREE), UTC start inclusive/end-exclusive (`endsAt` hidden), plan-resolution failure, withdrawal disappearance, competing edits, markup/control rejection, exact keys, audit failure rollback, no bodies in events/logs, pagination ties, personal endpoint no-store, inactive/suspended access.
- `B/test/adminControls.integration.test.ts`: finite registry and `parseControl("JWT_SECRET", "x")` rejection, wrong types/maxCount bounds, unconfigured env compatibility, stale/concurrent revisions, rollback creates new revision, deterministic group cohorts and exclusions, invalid rollouts, audit failure rollback, cache expiry/two-instance convergence, unavailable config fallback disabled/4, exact keys and no credential leaks; verify `suggest_replies` absent when disabled, capped at `maxCount`, capability projection, turn pinning across a mid-turn change, and stored history preserved.
- `F/e2e/admin-announcements.spec.ts` and `F/e2e/admin-controls.spec.ts`: guest/USER/revoked-admin denial, EN/VI, themes, keyboard, 320–390/768/1440px, preview/confirmation/cancel focus, 409 reconciliation, writes-disabled read-only, personal banner eligibility/withdrawal in a second session, no admin leakage in personal layouts.
- Task 23 uses the §9 acceptance plus `adminSkillMigration.integration.test.ts`, `adminSystemSkills.integration.test.ts`, `adminSkillRuntime.integration.test.ts`, `systemSkills.test.tsx` and `admin-system-skills.spec.ts` from the plan: verified one-time import, default-off cutover, DB-only fail-closed generation, pinned turns, no file fallback after cutover, and audited recovery.

Run scoped suites before broader phase checks, record exact commands and browser observations, and keep fixture screenshots separate from live API evidence.
