# Optional consent-based support diagnostics (P5, Task 25)

Date: 2026-12-29
Status: Approved for implementation (P1–P5 approved by the user on 2026-12-29; T25)
Read with: [Admin Console](2026-12-28-admin-console-design.md), [delegation and staff permissions](2026-12-29-admin-delegation-design.md) (T24), and [implementation plan](../plans/2026-12-28-admin-console.md) Task 25.

## 1. Scope and decisions

Approved contract for T25. Add **owner-granted, time-boxed, diagnostic-only** access so one specifically authorized staff member can read one account's sync status, sync timestamps and bounded error codes. Default is deny-all: no route or stored grant exists until `SUPPORT_DIAGNOSTICS_ENABLED=true` and an account owner actively grants consent.

- **Explicit consent only.** Only the authenticated account owner can grant or revoke consent for their own account. Consent never comes from role, plan, admin role, support ticket, migration, environment flag, staff request or browser state. Staff cannot grant, extend, renew, substitute or self-approve consent. There is no admin-created consent endpoint.
- **Specific staff member.** A grant names exactly one staff `accountId`. The target must be an `ACTIVE` `ADMIN` with the live T24 capability `support.read` at grant time and at every use. A `USER`, suspended admin, or `ADMIN` without `support.read` cannot be selected or use the grant; recovery status/targeted recovery capabilities never bypass the live owner consent. The owner supplies the exact staff email shown to them by support; any failure (unknown, wrong role, missing capability, suspended, self) returns the same generic `400 SUPPORT_STAFF_UNAVAILABLE` and reveals no account state.
- **15-minute single scope.** The only scope is `SYNC_DIAGNOSTICS`. `expiresAt = createdAt + 900000 ms` exactly, set by the server clock; client-supplied `expiresAt`, `staffId`, `ownerId`, `scope` arrays or extra fields are rejected (400). One active consent per `(ownerId, staffId, scope)`: creating a new one revokes the previous active one in the same transaction/audit and starts a fresh 15 minutes. Expired or revoked consents are never reactivated.
- **Revocable with immediate denial on every use.** Revocation commits immediately; every diagnostic read, list refresh, polling call or retry performs a fresh DB check of the consent record, staff identity, staff `support.read` capability and both participants' `ACTIVE` status. Nothing is cached in JWT, process memory, TanStack Query persistence or browser storage. Once revocation commits, every later use is denied, including from an already-open panel. An already-returned response is not recalled (same rule as P1 committed work).
- **Diagnostic-only, no private content.** The response is a fixed allowlist: per-service connection status, bounded timestamps and closed-set error codes. Never read or return task text, categories, projects, files, attachments, chat/messages, memory, skill bodies, emails, subjects, calendar events, OAuth tokens, credentials, scopes, external account IDs/emails/names, tenant IDs, URLs, IPs, provider payloads or raw error text. No content endpoint, search, count or personal API is exposed through support.
- **No impersonation.** Support never mints a target session or token, never changes target state, never calls personal APIs "as" the target, never acts on target content, and has no chat/MCP/admin Agent tool. It only reads the fixed diagnostic projection through the support route. No admin/account actions are available from the support page.
- **Common gates.** `SUPPORT_DIAGNOSTICS_ENABLED=true` (default off) enables new owner grants and staff diagnostic reads/lists. `VITE_SUPPORT_DIAGNOSTICS_ENABLED=true` (default off) shows the owner consent creation UI; `VITE_ADMIN_CONSOLE_ENABLED=true` (default off) shows `/admin/support` when the staff member also holds `support.read`. Owner list and revocation are always available to an authenticated owner (including while the feature is disabled, so the owner can inspect and revoke); an owner grant with the feature off returns `403 SUPPORT_DISABLED`. `ADMIN_WRITES_ENABLED` does not gate this read-only feature. Never rely on browser settings for authorization. Support requires T24 capability enforcement; without T24 there is no support route.
- **Composition with T24/T26.** `support.read` grants staff the ability to list consents naming them and request diagnostics; it does not grant account metadata, account actions, plans or any other capability. Consent grants no capability and no plan entitlement. Plans never imply support access or consent.

## 2. Storage and consistency

New collections owned by `admin` (`supportGrants.ts`) and `users` (`supportConsent.ts` exports owner-facing operations; `admin` composes via public barrels; no reverse import or exported Mongoose models):

- `support_consents`: `_id` ObjectId, `ownerId` ObjectId, `staffId` ObjectId, `scope: "SYNC_DIAGNOSTICS"`, `createdAt` Date, `expiresAt` Date, `revokedAt` Date | null, `revision` nonnegative integer starting 0. Indexes: `(ownerId, createdAt desc)`, `(staffId, expiresAt)`, and TTL on `expiresAt` at `31536000s` (record removed ~365 days after expiry; async sweep, reads also ignore records expired/revoked beyond 365 days). Account deletion removes consents where the deleted account is `ownerId`; deletion hooks do not remove support audit events.
- `support_events`: immutable metadata-only audit collection, application insert-only, no update/delete hook. Fields: `occurredAt` UTC, `actorId` (owner for grant/revoke; staff for read/deny), `ownerId`, `staffId`, `consentId`, `requestId`, `operation` (`CONSENT_GRANTED | CONSENT_REVOKED | DIAGNOSTICS_READ | DIAGNOSTICS_DENIED`), `reason` (bounded closed code, e.g. `ACTIVE | EXPIRED | REVOKED | STAFF_INELIGIBLE | OWNER_INACTIVE | FEATURE_DISABLED | STAFF_MISMATCH | TARGET_MISMATCH`), `outcome` (`ALLOWED | DENIED`). No diagnostics payload, email, name, provider account, raw error or token. TTL on `occurredAt` at `31536000s`; reads ignore older than 365 days. Audit metadata retention is 365 days, matching P1; no payloads.
- `support_guard` singleton `_id: "support"` initialized idempotently by migration/index bootstrap. Grant, revoke and diagnostic-read checks run in one MongoDB transaction that first `$inc`s the guard (abort if absent), then reloads the actor's current `role`, `status`, `sessionVersion` and capabilities, the owner's current status, and the consent record, validates the pure rules, appends exactly one `support_events` row, and only reads diagnostics/returns after commit. Transient write conflicts retry with a fresh snapshot and repeat every check. If the guard or transaction support is missing, grant and diagnostics fail closed (503/500 sanitized); revocation still performs a direct atomic `$set { revokedAt, $inc revision }` so an owner can always deny access even during storage degradation. No external call inside a transaction.
- **Pure check.** `canSupport(grant, staffId, targetId, now): boolean` is pure and returns true only when `grant.scope === "SYNC_DIAGNOSTICS"`, `grant.staffId === staffId === actor id`, `grant.ownerId === targetId`, `grant.revokedAt === null`, and `grant.createdAt <= now < grant.expiresAt`. Boundary is exclusive: `expect(canSupport(grant, staffId, targetId, grant.expiresAt)).toBe(false)`. Runtime additionally requires `SUPPORT_DIAGNOSTICS_ENABLED=true`, `ACTIVE` staff `ADMIN`, live T24 `support.read`, and `ACTIVE` owner, checked inside the serialized transaction; mismatch/unknown consent returns the same 403 `SUPPORT_CONSENT_NOT_ACTIVE` to avoid probing.
- **Revocation race.** Each revoke and each diagnostic read increments `support_guard` inside its transaction. A read either commits before the revoke transaction and was authorized at that instant, or observes the committed `revokedAt` and denies. No long-lived transaction, stream or polling loop may hold an earlier authorization; every request/refresh repeats the full check.

## 3. HTTP contracts

All admin routes under `/api/admin`, owner routes under `/api/support`; private, `Cache-Control: private, no-store`; strict Zod allowlists; ISO 8601 UTC strings; string IDs; exact keys; existing AppError envelope; errors never echo private input.

```ts
type SupportScope = "SYNC_DIAGNOSTICS";
type ConsentState = "ACTIVE" | "EXPIRED" | "REVOKED";
type ConsentSummary = {
  id: string;
  ownerId: string;
  staffId: string;
  staffEmail: string; // normalized email the owner granted to; no other staff fields
  scope: SupportScope;
  createdAt: string;
  expiresAt: string; // createdAt + 15 minutes
  revokedAt: string | null;
  state: ConsentState; // computed at server asOf: revokedAt != null -> REVOKED; asOf >= expiresAt -> EXPIRED; else ACTIVE
};
type DiagnosticStatus =
  "CONNECTED" | "NEEDS_REAUTH" | "ERROR" | "NOT_CONNECTED" | "UNKNOWN";
type DiagnosticErrorCode =
  | "REAUTH_REQUIRED"
  | "PERMISSION_DENIED"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "UPSTREAM_ERROR"
  | "TOKEN_REVOKED_OR_EXPIRED"
  | "INVALID_RESPONSE"
  | "UNKNOWN";
type ConnectionDiagnostic = {
  service: "gmail" | "outlook" | "teams";
  status: DiagnosticStatus;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastErrorCode: DiagnosticErrorCode | null;
};
type SupportDiagnostics = {
  consentId: string;
  ownerId: string;
  staffId: string;
  scope: SupportScope;
  asOf: string;
  expiresAt: string;
  overall: DiagnosticStatus;
  connections: ConnectionDiagnostic[]; // always all three services in this order
};
```

| Method and path                                   | Authorization                                        | Input / success                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/support/consents`                       | authenticated owner, own records                     | latest 20 own consents newest-first → `{ items: ConsentSummary[] }`; always available (including while disabled) so the owner can revoke; no client-supplied owner ID                                                                                                                                                                                                                                                        |
| `POST /api/support/consents`                      | authenticated owner, active account, feature enabled | `{ staffEmail: string, scope: "SYNC_DIAGNOSTICS" }` → `201 { consent: ConsentSummary }`; email normalized like account keys; target must be a different `ACTIVE` `ADMIN` with `support.read`; replaces any active consent for same owner/staff/scope in the same transaction (revokes it, audited); 400 generic `SUPPORT_STAFF_UNAVAILABLE` on ineligible/unknown staff; 403 `SUPPORT_SELF_CONSENT` when target is the owner |
| `POST /api/support/consents/:id/revoke`           | authenticated owner of `:id`                         | no body; idempotent success `200 { consent: ConsentSummary }`; sets `revokedAt` once and increments revision/audits only on the first transition; accepted while feature disabled; foreign consent → 404 (no existence leak)                                                                                                                                                                                                 |
| `GET /api/admin/support/consents`                 | active `ADMIN` + `support.read` + feature enabled    | consents naming the caller as `staffId`, newest-first, pagination `cursor`/`limit` (default 25, max 100) → `{ items: ConsentSummary[]; nextCursor: string                                                                                                                                                                                                                                                                    | null }`; no other staff's consents; expired/revoked included for history as retained within 365 days |
| `GET /api/admin/support/consents/:id/diagnostics` | active `ADMIN` + live `support.read` + live consent  | `SupportDiagnostics`; requires consent id naming caller as staff, active owner, `createdAt <= now < expiresAt`, `revokedAt == null`; expired/revoked/revoked-staff/foreign/staff-without-capability all → `403 SUPPORT_CONSENT_NOT_ACTIVE`; feature disabled → `403 SUPPORT_DISABLED`; audit insert failure → sanitized 5xx with no diagnostics body                                                                         |

**Diagnostic projection rules.** Always include `gmail`, `outlook`, `teams`; never include connection document ids, owner email, external account id/email/display name/tenant, granted scopes, token expiry, encrypted tokens, raw `lastErrorCode` or upstream response text. Mapping from existing connection data only: `connected → CONNECTED`, `needs_reauth → NEEDS_REAUTH`, `error → ERROR`, absent/disabled service → `NOT_CONNECTED`, missing or unreadable connection state → `UNKNOWN` (never fabricated `CONNECTED`). `lastAttemptAt` is the newest stored attempt timestamp among allowlisted `lastUsedAt`/`lastTestedAt` (or a real sync-attempt timestamp if the connector already records one), else null; `lastSuccessAt` is a stored successful-sync timestamp only, else null (never infer success from `updatedAt`). `lastErrorCode` maps `TOKEN_REVOKED_OR_EXPIRED`, `CONNECTOR_REAUTH_REQUIRED`, `CONNECTOR_PERMISSION_DENIED`, `CONNECTOR_RATE_LIMITED`, `CONNECTOR_TIMEOUT`, `CONNECTOR_INVALID_RESPONSE`/`INVALID_RESPONSE`, `CONNECTOR_UPSTREAM_ERROR` to the closed enum; any other non-null stored value becomes `UNKNOWN`; null stored error → null. `overall` is `ERROR` if any service `ERROR`, else `NEEDS_REAUTH` if any needs reauth, else `CONNECTED` if any connected, else `NOT_CONNECTED` if all three explicitly not connected, else `UNKNOWN`; never derived from content.

## 4. Permission matrix (support)

| Route                                             | Caller        | Required authority                                                                                      | Gate                                                               |
| ------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `GET /api/support/consents`                       | account owner | authenticated, own records only                                                                         | feature flag for read; no admin role/capability                    |
| `POST /api/support/consents`                      | account owner | authenticated active owner; target active `ADMIN` with `support.read`; cannot target self               | `SUPPORT_DIAGNOSTICS_ENABLED=true`                                 |
| `POST /api/support/consents/:id/revoke`           | account owner | authenticated, owner of record                                                                          | always allowed (even if feature/admin gates off)                   |
| `GET /api/admin/support/consents`                 | staff         | active `ADMIN` + `support.read`                                                                         | `VITE_ADMIN_CONSOLE_ENABLED` for nav; server feature flag for list |
| `GET /api/admin/support/consents/:id/diagnostics` | staff         | active `ADMIN` + live `support.read` + active owner + active unconsumed unexpired consent naming caller | `SUPPORT_DIAGNOSTICS_ENABLED=true`                                 |

No support route accepts `ownerId`/`staffId`/`expiresAt`/`scope` overrides from clients. No support route is exported under personal task/chat/MCP APIs. Suspended owner or suspended staff denies diagnostics. Demotion or loss of `support.read` denies future uses immediately; T24 suspension retains grants but denial applies while suspended.

## 5. Audit and failure behavior

- Every successful grant, revoke and allowed diagnostic read appends `CONSENT_GRANTED`, `CONSENT_REVOKED`, `DIAGNOSTICS_READ` metadata. Every authenticated denied diagnostic/consent mutation while the feature is enabled (foreign consent, expired, revoked, ineligible staff, suspended participant, missing capability) appends `DIAGNOSTICS_DENIED`/relevant denial with a bounded `reason` when storage is available; denial responses never expose which participant caused it. Logs contain redacted route template, IDs, request ID and code only — no emails, names, raw requests or diagnostics.
- Failed audit insert rolls back a grant/revoke and denies a diagnostic read. If the feature/guard/storage is unavailable, reads fail closed (no cached or stale diagnostics shown as current). Owner revocation remains best-effort available without the guard; once committed, all subsequent reads deny. Errors use 400 malformed/generic ineligible staff, 401 invalid session, 403 missing capability/consent/feature disabled (revoke never 403 except missing session/ownership), 404 foreign/unknown consent on owner route, 409 no-op conflicts, 503 storage/guard unavailable; no private values echoed.
- Exact keys are tested on every response and error. Diagnostic response values come only from allowlisted stored fields; sentinel private content in tasks, chats, files, connection metadata, tokens and raw upstream errors must never appear in HTTP bodies, logs, audit events or browser caches.
- Owner consent records are removed with owner account deletion; support audit events remain metadata-only for 365 days. Support events are not exposed in P1 account audit lists unless a later contract adds a metadata-only reader; none is added here.

## 6. UI

- **Owner (Settings → Privacy/Support):** section **Support diagnostic access / Quyền truy cập chẩn đoán hỗ trợ** shown when `VITE_SUPPORT_DIAGNOSTICS_ENABLED=true`. When the flag is off, the section still appears if the owner has an active or retained consent, showing existing consents and **Revoke** only (no grant form). Plain-language summary: shares only sync status, sync timestamps and bounded error codes for 15 minutes with the named support staff member; no tasks, chats, files, emails or credentials; revocable anytime. Input **Staff email / Email nhân viên hỗ trợ**, button **Grant 15 minutes / Cho phép 15 phút**, confirmation explaining scope and 15-minute limit with Cancel as default focus. List own consents with staff email, scope label **Sync diagnostics / Chẩn đoán đồng bộ**, granted/expires time (visible UTC), state **Active / Đang hiệu lực**, **Expired / Đã hết hạn**, **Revoked / Đã thu hồi**, and **Revoke / Thu hồi** button on active rows with confirmation. Revoke updates immediately after server success and announces result; pending double-submit disabled; errors localized and preserve form input.
- **Staff (`/admin/support`, shown only with `VITE_ADMIN_CONSOLE_ENABLED` and `support.read`; direct URL denied without capability):** page **Support diagnostics / Chẩn đoán hỗ trợ** lists consents naming the caller with owner ID, scope, expiry/state and **Open diagnostics / Mở chẩn đoán** for active rows. Panel header shows **Read-only diagnostics — no account content or session access / Chẩn đoán chỉ đọc — không truy cập nội dung hay phiên tài khoản**, owner ID, consent expiry and `asOf`; shows three service cards with status, last attempt, last success and bounded error code label. No account actions, no "Open account", no "Sign in as", no personal workspace links, no chat/MCP controls.
- Every open/refresh uses a fresh server check; on 403 consent no longer active (revoked, expired, staff ineligible), the panel clears diagnostics data, stops further refresh, and shows **Access is no longer available / Quyền truy cập không còn hiệu lực**. At local expiry countdown reaching zero, stop polling and clear data; server remains authoritative. Never cache support diagnostics in localStorage/sessionStorage or actor-unsafe query keys; actor change/logout aborts requests and clears results. Reuse P1 session expiry/cancellation/no-store boundaries.
- Localized EN/VI labels and errors; semantic V2 tokens, both themes, keyboard reachable, 44px targets, focus restoration in dialogs, layouts at 320–390px, 768px and 1440px; existing five mobile tabs unchanged. No support toast/notification that reveals target content. Never show a target's personal data in admin nav or support page.

## 7. Rollout, rollback and verification

- **Migration/rollout:** T24 must be deployed and `support.read` granted only to explicitly authorized staff. Deploy indexes, `support_guard` initialization and route code with `SUPPORT_DIAGNOSTICS_ENABLED=false` and both UI flags off. Verify staff list/diagnostics and new grants return 403 before enabling while owner list/revoke remain reachable. Enable owner consent UI and support read-only page, then `SUPPORT_DIAGNOSTICS_ENABLED=true` only after privacy/audit tests pass. No backfill; no existing consent exists. No real deploy.
- **Rollback/incident:** set `SUPPORT_DIAGNOSTICS_ENABLED=false` to reject new consents and all diagnostic reads immediately while keeping owner revocation available; set frontend flags off to hide the owner section and `/admin/support`. Existing consents expire within 15 minutes and retained metadata expires via TTL/365-day cutoff; no destructive delete needed. Revoke all active consents first if a rollback to code without live consent checks is ever considered; never deploy/rollback to a binary that returns diagnostics without live `support.read` + consent + actor/status checks. P1 suspension/revocation and T24 capability checks remain active independent of this feature.
- **Required evidence:**
  - Pure: `expect(canSupport(grant, staffId, targetId, grant.expiresAt)).toBe(false)`; revoked, scope mismatch, wrong staff, wrong target; closed error-code normalization; `overall` mapping; no raw error leakage.
  - Gate matrix: feature off blocks new grants and staff reads but not owner list/revoke; owner revoke works with T24 disabled or guard unavailable; `support.read` alone without consent never returns diagnostics; consent alone without live `support.read` never returns diagnostics.
  - Integration (`B/test/adminSupport.integration.test.ts`, `adminOwnership.integration.test.ts`): deny-all default; owner-only grant by actual owner; unrelated actor/user/grant for another owner denied; ineligible staff generic response; self-consent denied; 15-minute exact server expiry; one active replacement; revoke idempotence and immediate next-use denial; concurrent read vs revoke serialized by guard; suspended/demoted staff and suspended owner; audit insert failure denies; exact keys and sentinel absence (task text, email subject/body, chat text, attachment name, token, external email, raw error, URL) from responses/logs/events; owner deletion cleanup and 365-day retention; feature-off blocks reads/grants but not revoke; no session/token minted; no personal API or chat/MCP access.
  - Playwright (`F/e2e/admin-support.spec.ts`): owner grants in one browser context, staff sees consent and diagnostics in a second; owner revokes during an open panel, staff's next refresh/action is denied and panel clears; expiry countdown clears; feature-disabled behavior (revoke still available, grant/staff reads denied); permission loss in a second context; EN/VI, themes, keyboard/focus and 320–390/768/1440px; support page exposes no impersonation, account actions or private content.
