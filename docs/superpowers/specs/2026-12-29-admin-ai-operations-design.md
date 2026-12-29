# AI operations P2a — measure turns and provider attempts

## Decision and scope

Extract collection (Task 16 of the admin plan, [P2 scope](2026-12-28-admin-console-design.md)) ahead of P1. This is a backend-only exception to the phase dependency because it introduces **no reader, privilege or account change**. Reports still require P1. Collect two views of the same usage, not two independent counters:

- A **turn** is one authenticated Orbit operation that actually reaches AI: an Agent turn (all model rounds and nested vision), a direct chat request or one task-generation request. Generate a random group UUID server-side. A user-initiated resend or continuation that invokes AI is a new operation. A replay of stored output, retrieval, local tool, validation failure or pre-dispatch cancellation makes no new record.
- An **attempt** is one model dispatch, including failed requests, SDK retries and explicit fallbacks. Each has a fresh random UUID. One turn with two Agent calls and one image analysis is one distinct group and three attempts. Neither unit is a billing commitment. For daily counts use UTC group start for turns and UTC dispatch for attempts. Count distinct `(ownerId, groupId)` before breaking down turns by feature; feature subtotals can overlap.

Counting only turns hides provider work. Counting only attempts makes a multi-step user request indistinguishable from separate messages. Keeping a group key on each attempt avoids another collection and avoids double-writing counters.

## Boundary and privacy

Use a write-only port in `shared`, wired in `bootstrap` to a standalone `usage` module. No dependency from shared to a domain, no model exports. Bind groups to trusted authenticated owners, not request body fields, and isolate concurrent work. Include the owner for direct chat. Cover streaming and non-streaming Agent responses, the direct task and chat SDK paths (including implicit retries), and the separate vision client. Do not change retry budgets, provider timeouts, authorization, client results or SSE event shapes. Do not copy or reparse media or response bodies for metering.

Neither USER nor ADMIN gets read/write API access to the ledger. No public DTO, UI, billing, quota, pricing, currency conversion, checkout, plan assignment or backfill. The server alone writes. Never store or log prompts, messages, reasoning, arguments, tool output, attachments, conversation IDs, URLs, credentials, raw exceptions or provider payloads in this feature. Use allowlisted fields, not a spread of SDK data. Erase owned records on account deletion. Do not resurrect them on late settlement.

## Storage and lifecycle

`ai_usage_attempts` in MongoDB: unique attempt UUID as `_id`, `groupId`, `ownerId` (ObjectId), `groupStartedAt`, `startedAt`, nullable `finishedAt` (UTC dates), `feature` (`agent`, `vision`, `chat`, `generate_tasks`), `model` (bounded configured alias, never a user-supplied or provider-returned label; invalid aliases become `unknown`), `outcome` (`pending`, `success`, `error`, `cancelled`, `unknown`), nullable `latencyMs`, `inputTokens`, `outputTokens`. No arbitrary metadata. Index owner/time and stale pending lookup. TTL on `startedAt` at 90 days; physical removal follows MongoDB's asynchronous sweep.

1. At dispatch start an insert, with bounded write work, without holding the provider call behind a slow database. Serialize each attempt's terminal write after its insert; duplicate start must not reset a settled row. On retry, settle the preceding dispatch and allocate a new attempt within the same group. Never add retries just to obtain usage.
2. Settle atomically only from `pending`, no terminal upsert. Measure elapsed time with a monotonic clock. Success means the provider completed, not that later validation or a task write succeeded. Distinguish intentional cancellation from timeout/provider failure. Preserve existing errors. A duplicate callback, concurrent completion or late callback cannot double count.
3. Use only provider-reported nonnegative safe integer prompt and completion counts, independently nullable. Zero is valid. Send `stream_options.include_usage` only when `AI_STREAM_INCLUDE_USAGE=true` (off by default). Always read usage-only chunks even with empty `choices`, never sum cumulative chunks. Do not retry to collect usage. Missing/truncated counts are **unknown**, never estimated as zero. Report coverage separately when aggregating later.
4. Recover pending records older than one hour (well beyond a single provider attempt) as `unknown` on startup and periodically during activity; never replay the request. Unknown duration and counts stay null. On storage failure keep chat available, emit only a sanitized warning and accept that coverage can be incomplete. This data is not a source for enforcing limits. Bound writes and avoid unhandled rejections. No background service dependency.

## Acceptance and rollout

- Real disposable MongoDB: three attempts, one group; independent users and turns; exact totals including zero and unknown; concurrent duplicates; stale versus recent pending; unique keys, TTL and deletion cleanup. Validate the persisted allowlist against sensitive fixtures.
- Local provider fixtures: streaming usage-only chunk, no usage, aborted stream, timeout, normal response, SDK retry, vision and task generation. Verify failures of measurement cannot change caller results, existing permissions, tool behavior or delivery. Exercise actual browser chat against the changed backend and reconcile persisted rows.
- Deploy collection independently with indexes and write wiring. Observe sanitized failures and coverage against provider figures before considering reports or limits. Roll back by reverting collection wiring/code; retained records keep their TTL. No user migration or billing rollback required.

---

# AI operations P2b — usage reports, pricing and quotas (Tasks 17–18)

Date: 2026-12-29
Status: Approved for implementation (P2b)

Parent: [Orbit Admin Console](2026-12-28-admin-console-design.md) §8; [plan](../plans/2026-12-28-admin-console.md) P2.

This section extends approved P2a with Tasks 17–18. P2a's original collection, privacy and evidence remain in force; "no reader, quota or pricing" restricts P2a collection only and is superseded here for the endpoints below.

## Decisions and gates

- Admin-only endpoints under the existing `/api/admin` prefix: `GET /usage`, `GET /quota`, `PUT /quota`. Usage page route `/admin/usage`. No other reader or writer, pricing editor, plan editor, billing, invoice or payment flow. Pricing versions are server-owned code data; P2b adds no plan field or assignment (P5 does).
- **Gates:** `VITE_ADMIN_CONSOLE_ENABLED=true` enables Usage navigation (default off; never authorization). `ADMIN_WRITES_ENABLED=true` is required on the server for `PUT /quota` (default off; disabled returns `403` with the existing P1 admin-writes-disabled error, as in P1, while reads continue). Shared `ENTITLEMENTS_ENFORCEMENT=report_only|enforce` controls blocking enforcement (default `report_only`; only `enforce` blocks). This is the same deploy setting as [account entitlements](2026-12-29-account-entitlements-design.md), not an AI-specific flag. Reads need neither write flag nor enforcement flag.
- **Permissions:** `protect` + active `ADMIN` on every route. P5 scoped capabilities layer **over** that active-ADMIN/session gate: Usage reads, quota reads and quota overrides each require their approved P5 capability, with identifiers, defaults and any recovery grant defined only by the P5 contracts (`admin-delegation-design`, `account-entitlements-design`). Until P5 lands, active ADMIN suffices. Existing admins and emergency recovery receive capability grants only by explicit, audited migration, never by inference; missing/unknown capability denies. Plan or role never grants admin capability; an ADMIN cannot use quota permission to read personal content, and a USER on Pro is still 403.
- All endpoints use strict Zod input (unknown query/body keys rejected 400), private `Cache-Control: no-store`, existing error envelopes, and never echo private input. 400 malformed, 401 invalid session, 403 missing authority/capability or admin writes disabled, 404 missing account, 409 revision conflict, 503 enforce-mode quota/plan store failure. Providers are never called by admin reads/writes.
- **Privacy:** responses contain only server IDs, configured model alias, feature, counts, timings, outcomes and estimates. Never prompt, message, reasoning, tool arguments/results, attachment, URL, provider payload, credential or raw error. Usage pointers stay 90d; quota audit metadata is kept 365d. No console/network logs of query values, bodies or owner IDs.
- **Plan policy:** daily limits depend on plan, not role; USER and ADMIN on the same plan receive the same limit. Server configuration is validated at startup (invalid values fail readiness, matching the entitlements contract): `PLAN_FREE_AI_OPERATIONS_PER_DAY` (default `50`) and `PLAN_PRO_AI_OPERATIONS_PER_DAY` (default `500`), positive safe integers with `FREE <= PRO`; unknown/missing plan resolves to `FREE`. No admin or API changes defaults. Effective limit = per-account override ?? plan default. Plan comes from the server-owned entitlement resolver in [account entitlements](2026-12-29-account-entitlements-design.md) (`AccountPlan = "FREE" | "PRO"`, injected via `bootstrap`; default `FREE` until wired). P2b consumes only that resolver and config, never role or a request field; tests inject plans and limits to cover `PRO`, unknown-plan fallback and role parity. A resolver error is handled like quota store failure: `enforce` blocks dispatch with 503, `report_only` uses `FREE` with a sanitized warning, and quota reads return the standard 503 error.

## Storage

Keep `ai_usage_attempts` as the fail-open 90d ledger. Add server-only quota collections (no models exported, no cross-module imports):

| Collection              | Key and fields                                                                                                                                                                                                         | Retention                |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `ai_quota_guards`       | `_id: ownerId`; integer `serial` incremented by every reservation and override transaction for that owner. Serializes those transactions; upserted on first use.                                                       | Until user deletion      |
| `ai_quota_policies`     | `_id: ownerId`; `overrideLimit: number \| null`; nonnegative integer `revision`; `updatedAt`. Absent reads as `overrideLimit: null, revision: 0`; counter reservations may create the row with those defaults.         | Until user deletion      |
| `ai_quota_daily`        | `_id: "${ownerId}:${YYYY-MM-DD}"`; `ownerId`; UTC `day`; `used: nonnegative int`; `wouldDeny: nonnegative int` (report-only admissions seen at/above the effective limit; 0 in enforce mode); `updatedAt`; `expiresAt` | TTL 90d on `expiresAt`   |
| `ai_quota_reservations` | `_id: "${ownerId}:${groupId}"`; `ownerId`; `groupId`; UTC `day` from `groupStartedAt`; `status: reserved \| consumed \| released \| denied`; `createdAt`; `updatedAt`; `expiresAt`                                     | TTL 90d on `expiresAt`   |
| `ai_quota_audit_events` | `_id` UUID; `occurredAt`; `actorId`; `targetId`; `requestId`; `action: SET_OVERRIDE \| CLEAR_OVERRIDE`; `reasonCode`; `revision`; `before`/`after: { overrideLimit: number \| null }`                                  | TTL 365d on `occurredAt` |

Index `ai_quota_policies` by `updatedAt` descending for the override list; keep other indexes without dropping unrelated ones. `ai_quota_reservations` is unique on `_id`, and `ai_quota_daily` carries a TTL on `expiresAt`; all writes use bounded timeouts. Quota audit is separate from P1 account audit (`/audit` does not return it) and retains IDs only after account deletion. A user-deletion hook deletes that owner's guards, policies, daily counters and reservations; late settlement/release updates existing documents only (no upsert) and never resurrects deleted rows. No backfill.

## Versioned pricing and estimates

Server-owned immutable price table in `M/usage/pricing.ts`; no pricing API or mutable database table. Append a new version on deploy; never edit a version already in use. Unknown model/version means **unknown cost**, never zero.

```ts
type ModelRate = {
  inputMicroUsdPerMillionTokens: number;  // nonnegative safe integer
  outputMicroUsdPerMillionTokens: number; // nonnegative safe integer
};
type PriceVersion = {
  version: string;                           // immutable ID, e.g. "2026-12-29.1"
  effectiveFrom: string;                     // inclusive UTC ISO instant
  rates: Record<string, ModelRate>;          // configured model alias only
};
// returns whole micro-USD (1 USD = 1,000,000 micro-USD) or null
estimateCost(attempt, prices: PriceVersion[]): number | null
```

- Use attempt `startedAt` as event time; select the latest version with `effectiveFrom <= startedAt`. Missing version, absent model rate, or either token count `null` → `null`. `0` is a valid known count.
- Fixed precision: compute `inputTokens * inputRate + outputTokens * outputRate` with integer arithmetic, divide by `1_000_000`, round half up once per attempt to whole micro-USD. Sum rounded per-attempt integers for aggregates. Validate token/rate bounds as safe integers.
- Tests include historical repricing and `expect(estimateCost(event, [])).toBeNull()`. Adding a future version must not change estimates for older attempts; no backfill.

## Usage report — `GET /api/admin/usage`

Query: `from?`, `before?` (UTC ISO bounds, `[from, before)`, `from < before`, span ≤ 90 days; both omitted = 00:00 UTC six days before the UTC date of server `asOf` to `asOf` (exclusive); one without the other or invalid range = 400), `ownerId?` (exact 24-hex ID; malformed = 400, unknown = empty), `feature?` (`agent|vision|chat|generate_tasks`), `model?` (exact configured alias, 1–64 chars), `groupBy?` (`owner|model|feature`, default `owner`), `cursor?`, `limit?` (default 25, max 100). Cursor is opaque, validated and bound to filters/groupBy. Query strings are validated strictly; no raw text passes to logs or responses.

```ts
type UsageMetrics = {
  operations: number; // distinct (ownerId, groupId) among selected attempts whose groupStartedAt is in [from, before)
  attempts: number; // attempts with startedAt in [from, before)
  outcomes: {
    success: number;
    error: number;
    cancelled: number;
    pending: number;
    unknown: number;
  };
  latency: {
    known: number;
    totalMs: number;
    averageMs: number | null;
    maxMs: number | null;
  };
  inputTokens: { known: number; unknown: number };
  outputTokens: { known: number; unknown: number };
  estimatedCost: {
    currency: "USD";
    microUsd: number | null;
    unknownAttempts: number;
  };
};
type UsageReport = {
  asOf: string;
  from: string;
  before: string;
  currency: "USD";
  precision: 6;
  groupBy: "owner" | "model" | "feature";
  totals: UsageMetrics;
  days: (UsageMetrics & { date: string })[];
  rows: (UsageMetrics & { key: string })[];
  nextCursor: string | null;
};
```

- Attempts are matched/filtered by `startedAt` in `[from, before)`. `operations` are distinct `(ownerId, groupId)` among those selected attempts whose `groupStartedAt` is also in `[from, before)`, each counted once in totals and grouped by owner/model/feature of its selected attempts. One group with many SDK retries, fallbacks, Agent rounds or nested vision counts once; feature/model rows may overlap and their `operations` must not be summed as a total. Owner rows are disjoint; an owner's operations may still exceed that owner's attempts if filtered attempts omit the first dispatch. `rows` contains only keys with matching attempts, sorted `attempts DESC, key ASC`, paged by the cursor.
- `days` covers every UTC calendar date from the UTC date of `from` through the UTC date of `before - 1ms`, ascending; missing dates are zero-filled only on a successful aggregate. Attempts are bucketed by UTC date of `startedAt`; operations by UTC date of `groupStartedAt`. Thus `totals` equals the sum of `days`. Zero attempts = all counts 0, cost 0, unknown 0 (never use a zero-filled day for an error). Unknown token counts are separate counts, never folded into `known` totals; latency uses only non-null `latencyMs` (`known` count, rounded average or null, max or null). Outcomes always include all five keys and sum to `attempts`.
- Cost: sum every attempt and bucket with both token counts known and an effective rate (each rounded per attempt); `unknownAttempts` counts attempts excluded for missing tokens or no rate. `microUsd` is `null` when `attempts > 0` and no attempt is priceable; 0 attempts gives 0. Partial known sum stays accompanied by `unknownAttempts`. UI always marks this as **Estimated / Ước tính** in **USD**, never billed.
- Read access: active ADMIN (plus its P5 Usage capability when P5 lands); no `ADMIN_WRITES_ENABLED` requirement. `GET /quota` reads likewise need only active ADMIN (plus the P5 quota-read capability when P5 lands). Exact response keys are tested; errors use existing admin envelopes and never leak sentinels.

## Quota — `GET /api/admin/quota`, `PUT /api/admin/quota`

**Counting unit:** one operation per `(ownerId, groupId)` per UTC day derived from server-generated `groupStartedAt` (reuse the P2a group; never mint a second group or accept owner/group from request input). A new user-initiated resend/continuation is a new group and new operation. Multiple attempts, SDK retries, explicit model fallbacks and nested vision within the group consume once. A retrieval/local action/pre-dispatch cancel with no provider dispatch consumes nothing.

- **Atomic reservation, independent from the fail-open ledger:** the quota port is separate from `ai_usage_attempts` and never reads, writes or derives limits from it. Ledger failure never releases, denies or resets a claim; quota failure never rewrites usage rows. All provider dispatch entry points (Agent rounds, direct chat, task generation, vision, streaming, explicit fallbacks) await the guard before every dispatch; no path may call a provider directly. A group is charged once to the UTC day of its server `groupStartedAt`; a continuation across UTC midnight reuses its original claim and is not charged again. Order at dispatch: `reserveOperation` (may be earlier), then after local preflight and immediately before the first provider request `settleOperation` and `usageWriter.start`, then the provider call. Denial or enforcing-unavailable returns before `usageWriter.start`, so no usage attempt exists. Once settled, later retries, Agent rounds, nested vision or explicit fallbacks only verify the existing `consumed` claim, so no fallback path can charge again or bypass a denial.

- `reserveOperation({ ownerId, groupId, groupStartedAt })` runs a MongoDB transaction (bounded deadline, default 2s, max 5s; fresh-snapshot retry on transient write conflict). Its first operation is `$inc` on the owner's `ai_quota_guards` document (upsert), so concurrent reservations and `PUT /quota` for the same owner conflict and retry on a fresh snapshot; different owners do not contend. Inside that snapshot it reads/resolves the effective limit, reads/creates the daily counter `_id`, and reads/writes the claim. Existing claim:
  - `reserved`/`consumed` → allow without increment (idempotent duplicate/concurrent attempts and nested calls).
  - `denied` → deny while `ENTITLEMENTS_ENFORCEMENT=enforce`; under `report_only` never block and reopen as counted once (`denied → reserved`, +1 `used`, no additional `wouldDeny`).
  - `released` → treated as a new reservation for that group.
  - New/released claim: resolve `effectiveDailyLimit = override ?? planDefault` inside the transaction. Under `report_only`, increment `used` unconditionally (including beyond-limit operations), increment `wouldDeny` when the pre-increment `used >= limit`, and write `reserved`. Under `enforce`, increment `used` and write `reserved` only when `used < limit`; otherwise write `denied` without increment and return denied.
- `settleOperation(group)` transitions `reserved → consumed` exactly once immediately before the first provider dispatch starts, without changing `used`; already `consumed` is a no-op. Subsequent dispatches in the same group (retries, additional Agent rounds, nested vision, explicit fallbacks) reuse the `consumed` claim, so there is no second charge. `releaseOperation(group)` transitions only `reserved → released`, decrementing `used` by 1 exactly once; it is called only when no provider dispatch began in the group. `consumed` never releases; duplicate/late calls are no-ops. A crash leaves `reserved` counted; no stale auto-release exists. A resumed group reuses its `reserved` claim, settles and dispatches without a second charge. A group already admitted keeps its claim for the rest of the turn even if an override lowers the limit or `ENTITLEMENTS_ENFORCEMENT` changes before settlement; the next group is decided against the new limit/mode. A failed settle under `report_only` proceeds on the still-counted claim with a sanitized warning; under `enforce` it blocks with 503 and no provider call, leaving that claim counted.
- **Failure policy:** with `ENTITLEMENTS_ENFORCEMENT=enforce`, any quota read/transaction/write failure, reservation/settlement timeout or missing claim before provider dispatch fails closed: no provider call, no usage attempt, HTTP 503 `AI_QUOTA_UNAVAILABLE` (generic message; never raw error). Under `report_only`, quota failure allows dispatch with only a sanitized warning; report completeness may be lost, and no enforce-mode deny is cached. Denial returns HTTP 429 `AI_QUOTA_EXCEEDED` before provider dispatch with `Retry-After` set to whole seconds until the next UTC midnight (`max(0, ceil((nextUtcMidnight - now) / 1000))`); non-streaming routes return the header, and an already-committed SSE stream emits the terminal sanitized entitlement error event and closes without dispatching a provider. No ledger fallback, report-mode bypass, model/provider fallback or nested attempt can bypass a `denied` claim; failures use the existing pre-stream error path, adding no SSE shape. `ENTITLEMENTS_ENFORCEMENT`, `PLAN_FREE_AI_OPERATIONS_PER_DAY`, `PLAN_PRO_AI_OPERATIONS_PER_DAY` and `ADMIN_WRITES_ENABLED` come from validated process config (not cached in a long-lived module variable); changing a deploy variable requires restarting/redeploying every serving instance, and rollout/rollback below require all instances to carry the same mode. If quota is unavailable while enforcing, disable enforcement rather than retry provider work.
- **Report-only comparison:** `report_only` counts logical operations in `used` even above the limit, increments `wouldDeny` once for each newly admitted operation whose pre-increment `used >= effectiveDailyLimit`, and `today.overLimit` shows overage. Compare `used`/`wouldDeny` with `/usage` operations before turning enforcement on. Lowering an override below current `used` makes `today.overLimit` true; subsequent operations are denied under enforcement.

```ts
type QuotaPolicy = {
  ownerId: string;
  plan: "FREE" | "PRO";
  planDefaultLimit: number; // PLAN_FREE/PRO_AI_OPERATIONS_PER_DAY
  overrideLimit: number | null;
  effectiveDailyLimit: number;
  revision: number; // 0 when never overridden
  updatedAt: string | null;
  today: {
    date: string;
    used: number;
    wouldDeny: number; // report_only observations matching the day
    remaining: number;
    overLimit: boolean;
  };
};
type QuotaMeta = {
  asOf: string;
  mode: "report_only" | "enforce"; // from ENTITLEMENTS_ENFORCEMENT
  writesEnabled: boolean; // from ADMIN_WRITES_ENABLED
  planDefaults: { FREE: number; PRO: number };
};
type QuotaList = QuotaMeta & {
  items: QuotaPolicy[];
  nextCursor: string | null;
};
type QuotaDetail = QuotaMeta & { policy: QuotaPolicy };
```

- `GET /quota`: no `ownerId` returns `QuotaList` for accounts with an override (`overrideLimit !== null`), sorted `updatedAt DESC, ownerId DESC`, default 25/max 100. Clearing an override keeps the policy row and revision but removes it from this list. `ownerId=<exact ID>` returns `QuotaDetail` for that existing account (even with no override; 404 if missing); no `nextCursor`. `today.date` is the UTC date at `asOf`; absent day row = `used: 0, wouldDeny: 0`; `remaining = max(0, limit - used)`; `overLimit = used > limit`. `mode` is `report_only` or `enforce` from the shared setting; plan defaults reflect validated config, not hardcoded 50/500. All values, including limit and mode, are resolved server-side; clients supply no limit/plan/mode. Sort cursor is opaque and filter-bound.
- `PUT /quota` input, strict allowlist:

```ts
type QuotaInput = {
  ownerId: string;
  dailyLimit: number | null; // safe integer 0..1_000_000; null clears override
  expectedRevision: number; // nonnegative integer
  reasonCode: Reason; // SUPPORT_REQUEST | SECURITY | POLICY | STAFF_CHANGE | CORRECTION
};
type QuotaResult = { policy: QuotaPolicy; eventId: string };
```

- Requires active ADMIN, the P5 quota-override capability, and `ADMIN_WRITES_ENABLED=true` (403 for missing authority or when writes are disabled, matching P1). In one transaction acquire the shared P1 access lock (`lockAccess(session)`) and `$inc` the target's `ai_quota_guards` document (upsert), reread the actor from `req.user._id` matching current `sessionVersion`, ACTIVE, ADMIN and capability, verify the target account/plan exists (404), compare policy `revision` (absent = 0; mismatch 409), write the override and increment revision, and append one `ai_quota_audit_events` row (`SET_OVERRIDE` or `CLEAR_OVERRIDE`, before/after `overrideLimit`, reason, actor, target, requestId, revision). Retry transient conflicts with a fresh snapshot and repeat every check; audit failure rolls back; no external side effect inside. Return policy plus `eventId` only after commit. Old-revision repeats return 409 and cannot double-audit. Reason is required for both set and clear.

## UI states — EN/VI

- Add **Usage / Sử dụng AI** (`/admin/usage`) to the admin console navigation only when `VITE_ADMIN_CONSOLE_ENABLED=true` and authorized by existing P1 guards; no extra mobile tab or personal shortcut. Reuse actor-scoped queries, abort/invalidation on identity change and no persistent storage. `QuotaDialog` opens from Usage (owner rows) and loads `GET /quota?ownerId=`; no separate quota nav page.

| Surface      | English                                                                                                                                                                                              | Vietnamese                                                                                                                                                                                                           |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page/nav     | Usage                                                                                                                                                                                                | Sử dụng AI                                                                                                                                                                                                           |
| Metrics      | Logical operations; Provider attempts; Success; Failed; Cancelled; Pending; Unknown; Input tokens; Output tokens; Latency; Average; Max; Estimated cost (USD); Estimated, not billed; Known; Unknown | Lượt thao tác; Lượt gọi nhà cung cấp; Thành công; Lỗi; Đã hủy; Đang chạy; Chưa rõ; Token đầu vào; Token đầu ra; Độ trễ; Trung bình; Lớn nhất; Chi phí ước tính (USD); Ước tính, không phải hóa đơn; Đã biết; Chưa rõ |
| Quota dialog | Daily limit; Plan; Free; Pro; Plan default; Override; No override; Effective limit; Used today (UTC); Would deny today (UTC); Remaining; Mode; Report only; Enforced; Writes disabled                | Hạn mức mỗi ngày; Gói; Miễn phí; Pro; Mặc định của gói; Ghi đè; Không ghi đè; Hạn mức áp dụng; Đã dùng hôm nay (UTC); Sẽ bị từ chối hôm nay (UTC); Còn lại; Chế độ; Chỉ báo cáo; Đang áp dụng; Đang tắt chỉnh sửa    |
| Shared       | Retry; Cancel; Save; Clear override; Unavailable; No AI usage in this period                                                                                                                         | Thử lại; Hủy; Lưu; Xóa ghi đè; Không khả dụng; Không có dữ liệu sử dụng AI trong khoảng thời gian này                                                                                                                |

- **UsagePage:** UTC interval, owner/account ID, model, feature, group-by and cursor paging. Show known totals and explicit unknown counts; render cost as `Unknown / Chưa rõ` when `microUsd` is null and never as `$0.00`; known cost is USD with 6 decimals and the estimate-not-billed label, and carries the unknown-attempt note when `unknownAttempts > 0`. Distinguish loading, empty, zero-filled days, filtering no-match and failed-with-retry (preserve filters/selection). Note that feature/model operation subtotals may overlap. Open `QuotaDialog` from owner rows or a filtered owner. No provider/prompt/body text. Keep days/rows accessible as tables/charts with non-colour-only cues; responsive at 320–390, 768, 1440px, both themes, keyboard, 44px targets, EN/VI.
- **QuotaDialog:** show owner ID, plan, plan default, override/effective limit, mode (`Report only / Chỉ báo cáo`, `Enforced / Đang áp dụng`), today's UTC used/wouldDeny/remaining/overLimit and revision. If `writesEnabled=false` show `Admin changes are disabled / Thay đổi quản trị đang tắt` with disabled controls; if capability is absent show read-only state; never send PUT in either case. Editing needs a bounded reason and confirmation; submit disabled while pending, no optimistic update, default focus Cancel/focus restore. On 409 reload policy and require renewed confirmation without resubmitting; on uncertain failure reload `GET /quota?ownerId=` before enabling retry; on success invalidate actor-scoped quota/usage queries. Abort on logout/account change/suspension/loss of privilege. No localStorage/sessionStorage.
- **Personal AI error:** pre-dispatch 429 shows `Daily AI operation limit reached / Đã đạt giới hạn lượt sử dụng AI trong ngày` and the server's `Retry-After` reset; enforcing-only 503 shows `AI temporarily unavailable / AI tạm thời không khả dụng`. `report_only` never shows quota errors. Never expose limits of other accounts or provider details.

## Deploy, rollback and tests

- Deploy code/indexes/TTLs with `ENTITLEMENTS_ENFORCEMENT=report_only` (default), `ADMIN_WRITES_ENABLED=false`, `VITE_ADMIN_CONSOLE_ENABLED=false`; no backfill. Reads remain gated by active ADMIN/P5 capability. Enable navigation first; observe `GET /usage` totals reconciled with seeded/live attempts and report-only `today.used`, `today.wouldDeny`, `today.overLimit` against `/usage` logical operations before enabling `ENTITLEMENTS_ENFORCEMENT=enforce` on **all** serving instances (shared with account entitlements). Quota reservation requires transactional MongoDB/replica set. Allocate price versions before relying on estimates; unknown remains null, never zero.
- Rollback is independent: set `ENTITLEMENTS_ENFORCEMENT=report_only` and restart/redeploy all serving instances to return to report-only while counters, reservations, overrides and audit remain; set `ADMIN_WRITES_ENABLED=false` to reject PUT with 403 while reads continue; set `VITE_ADMIN_CONSOLE_ENABLED=false` and rebuild/redeploy the frontend to hide navigation. Never roll back to handlers that bypass active-ADMIN/session/capability checks. Leave collections in place; TTLs expire data, no destructive drop. P5 capability migration is explicit and out of band; no real deploy or provider call is part of this delivery.
- **Backend evidence:** pricing unit tests (version effective at `startedAt`, historical versions, absent rate/version → null, null vs zero counts, fixed-point rounding, no float drift); Mongo report reconciliation (zero/unknown/null tokens, outcomes, latency, UTC fill, group by owner/model/feature, overlapping feature/model operations, cursor, 90d bounds, exact keys, no sentinels, 401/403/no-store). Quota tests: one remaining unit with two concurrent distinct groups → exactly one allowed; same group with many attempts/nested vision consumes once; duplicate reserve/settle/release; settle prevents release, release prevents charge; stale/crash claim never over-releases; UTC day rollover uses `groupStartedAt`; `report_only` allows/counts over-limit and increments `wouldDeny` once per newly admitted over-limit group while `enforce` denies with no provider call/attempt and `Retry-After` until UTC midnight; quota store failure allows in `report_only` and blocks with 503 while enforcing; denied group cannot bypass via fallback; concurrent override against reservation resolves one consistent snapshot via the owner guard; validated config defaults 50/500 from `PLAN_FREE/PRO_AI_OPERATIONS_PER_DAY` with invalid config failing readiness, unknown-plan fallback, USER/ADMIN equal on same plan, override/revision/audit rollback/actor recheck/gates (403 when `ADMIN_WRITES_ENABLED` off); deletion cleanup and late settlement; `ai_quota_*` 90d TTL, audit TTL 365d metadata only and no quota rows in `/audit` or `/usage` personal fields.
- **Browser evidence:** Usage filters/grouping, empty vs zero vs unknown, estimate USD label/null handling, error retry, paging; QuotaDialog read-only under disabled writes, override/clear with reason, pending double-click, 409 refresh, lost-response reconciliation; mode labels and `wouldDeny`; EN/VI, both themes, keyboard, narrow/wide layouts, no private content in DOM/URL/storage. Drills: report-only comparison, shared `ENTITLEMENTS_ENFORCEMENT` toggle rollback, writes/navigation disabled fallback. Token-bounded and ID-only assertions run against real disposable MongoDB and controlled provider fixtures; no real deployment or provider account is used.
