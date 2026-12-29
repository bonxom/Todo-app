# Admin monitoring P3 — bounded health signals

Date: 2026-12-29
Status: Approved for implementation (T19–T20)
Parent: [Orbit Admin Console](2026-12-28-admin-console-design.md) §8; [plan](../plans/2026-12-28-admin-console.md) P3

## Scope and decisions

Approved contract for Tasks 19–20. Add a read-only platform health panel over existing services. **No external account probes**, no HTTP calls to provider APIs, no object listing, no health-triggered writes, and no interruption to notification scans, push delivery or personal connector calls. Missing data is `unknown`, never zero and never healthy.

- **Cadence:** one sample per source per 60s cycle. **Stale after 180s** (three missed cycles). **TTL 7 days** for health samples. Audit metadata retention stays 365 days; this feature adds no audit events.
- **Gates:** `ADMIN_HEALTH_PROBES_ENABLED=true` enables collection/probes (default off). `VITE_ADMIN_CONSOLE_ENABLED=true` enables navigation (default off). `GET /api/admin/health` remains available to an active admin and returns HTTP 200 with every component `unknown` and `PROBES_DISABLED` while probes are off; it is a read and does not require `ADMIN_WRITES_ENABLED`.
- **Permissions:** `protect` + active `ADMIN`, rechecked on every request. No mutation route, no serialization guard or transaction is needed. Responses are private, `Cache-Control: no-store`, and never include other users' content, credentials or per-account rows. Probes and sample writes are server-owned and run independently of client requests.
- **No placeholder telemetry:** omit DAU, token costs and any signal without a real source. An unconfigured or idle source is `unknown`, not `ok` or `unavailable`.

## Signal collection

New `monitoring` module owns a write-only sample sink; domain modules call it through a narrow injected sink so health collection cannot fail their work. `bootstrap` and the notification worker flush buffered samples on their 60s cycle. All checks are bounded: one attempt per cycle, 2s per dependency check, 10s total cycle budget, no retries inside a cycle, sanitized warn on check or storage failure. Buffer sizes are fixed; overflow drops counters and records `samplesDropped` rather than growing memory.

Sources and allowlisted outcomes:

| Source              | Check                                                                                                                                         | Sample fields                                                                                 |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| API                 | Every API process writes a heartbeat each 60s while probes are enabled; a successful health HTTP response proves API service for that request | heartbeat time, process start                                                                 |
| MongoDB             | `ping` with `maxTimeMS` 2000, timeout 2000                                                                                                    | ok / unavailable, category, latency                                                           |
| Storage             | Configured `headBucket` only, timeout 2000; no object read/list/write                                                                         | ok / unavailable, category, latency; missing config is `unknown` with `NOT_CONFIGURED`        |
| Notification worker | Worker heartbeat at each loop tick, including failed scans; `lastSuccessAt` updates only after a completed scan                               | heartbeat, last successful scan, scan inserted count, failure category                        |
| Push delivery       | Delta counters from actual dispatch attempts, buffered by cycle                                                                               | attempts, delivered, failed, gone, suppressed                                                 |
| Connectors          | Passive outcomes captured when a real user request to Gmail, Outlook or Teams finishes or fails via the existing upstream classifier          | provider, outcome class, delta count; no account ID, email, token, URL, payload or error text |

Failure categories are a closed set: `TIMEOUT`, `UNAVAILABLE`, `AUTH`, `RATE_LIMITED`, `INVALID_RESPONSE`, `NOT_CONFIGURED`, `INTERNAL`, `UNKNOWN`. Connector outcomes use the same bounded classes plus `SUCCESS`. `AUTH` (expired or revoked personal OAuth grant) is user action, not a platform failure; it is counted separately as `reauthRequired` and never drives a connector to degraded or unavailable.

## Storage

MongoDB collection `health_samples`, one document per `(instanceId, component, cycle)`:

- `_id`: deterministic `${instanceId}:${component}:${cycle}`; `instanceId` is a random UUID minted at process start (not persisted in env), `component` is an allowlisted ID (`api`, `mongodb`, `storage`, `notificationWorker`, `push`, `connector:gmail`, `connector:outlook`, `connector:teams`), `cycle` is epoch-minute integer.
- `role`: `api` or `worker`; `kind`: matching component family; `observedAt`: UTC date when the cycle closed; `status`: `ok` | `degraded` | `unavailable`; `reason`: closed enum or null; `lastSuccessAt`: nullable UTC date; `latencyMs`: nullable bounded nonnegative integer; `failureCategory`: closed enum or null.
- `metrics`: fixed schema per component with nonnegative integer or null counters only (worker: `scanned`, `inserted`, `samplesDropped`; push: `attempts`, `delivered`, `failed`, `gone`, `suppressed`; connectors: `success`, `reauthRequired`, `timeout`, `rateLimited`, `unavailable`, `invalidResponse`, `unknown`). No `metadata`, free text, raw exception, provider payload or user identifiers.
- Write first close with `$setOnInsert`; a repeated flush for the same key updates monotonic counters with `$max`, never `$inc`. Duplicate samples and process replays therefore cannot double-count.
- Indexes: unique on `(instanceId, component, cycle)` for idempotence; TTL on `observedAt` at 604800s. Index creation is best effort without dropping other indexes; expired removal is asynchronous, so reads also ignore documents older than 7 days.

## Classification and aggregation

`classify(sample, now, maxAgeMs): 'unknown' | 'stale' | 'ok' | 'degraded' | 'unavailable'` is pure. Missing sample → `unknown`. Age `now - observedAt > maxAgeMs` (180000ms) → `stale`, **before** reading status. Timestamp more than 60s ahead of server time → `unknown`. Otherwise return the stored status. Thus an old `ok` sample is stale, never healthy.

`GET /api/admin/health` evaluates each component from samples read with a bounded query, at one server `asOf` snapshot. Freshness uses sample age, not the request time:

- **Per instance:** latest sample within 7 days. `fresh`: age ≤ 180s; `stale`: older than 180s.
- **No fresh instance:** if any retained sample exists, component is `stale` (newest `observedAt`, `lastSuccessAt`, metrics from the newest sample); otherwise `unknown` (`NO_SAMPLE`). A component is never `unavailable` merely because it never reported.
- **At least one fresh instance:** status is the worst fresh sample (`unavailable` > `degraded` > `ok`). Multiple fresh instances aggregate by worst status; counters are summed over the 15-minute window by bucket, counting each instance's cycle once.
- **Repeated-instance rules:** API and push instances are additive; a stale instance last seen within the recent window (≤ 15 minutes) marks the component `degraded` with `reason: INSTANCE_STALE` while fresh instances keep serving (after 15 minutes an absent instance is treated as scaled down, not a fault). Workers are expected to be singleton: two fresh worker instances are `degraded` with `reason: DUPLICATE_INSTANCES`; scans remain safe through existing insert deduplication. Repeated instances never overwrite each other's sample or double-count counters.
- **Connector passive state:** evaluate only samples in the last 15 minutes; retain `lastObservedAt` from the 7-day window. No samples → `unknown` (`NO_RECENT_TRAFFIC`). Only `reauthRequired` outcomes → `unknown` (`AUTH_ONLY`) with the reauth count shown. `unavailable` when there are ≥ 3 platform failures in the last 5 minutes and no success in those 5 minutes; `degraded` when any platform failure occurred in the last 5 minutes or the 15-minute platform failure ratio exceeds 20% with at least 3 failures; otherwise `ok`. Platform failures exclude `SUCCESS` and `reauthRequired`.
- **Push state:** same 15-minute / 5-minute rule over `failed` and `gone` outcomes, excluding `suppressed`; no dispatch attempts in the window → `unknown` (`NO_RECENT_TRAFFIC`), absent push configuration → `unknown` (`NOT_CONFIGURED`). Never classify an idle push service as unavailable.
- **Partial failures:** each component is isolated. A failed MongoDB/storage check produces its own `unavailable` component without failing the response if the authenticated request can still be served. If the request itself cannot be served, the API returns its normal error envelope with no-store; the UI shows a complete API outage and keeps the last successful snapshot labelled with its timestamp.

## HTTP contract

`GET /api/admin/health` (relative to `/api/admin`, active `ADMIN`, `Cache-Control: private, no-store`). No query input in P3; unknown query parameters are ignored or rejected by existing strict validation without reflecting values.

```ts
type HealthStatus = "ok" | "degraded" | "unavailable" | "stale" | "unknown";
type HealthReason =
  | "NO_SAMPLE"
  | "NO_RECENT_TRAFFIC"
  | "AUTH_ONLY"
  | "NOT_CONFIGURED"
  | "PROBES_DISABLED"
  | "INSTANCE_STALE"
  | "DUPLICATE_INSTANCES"
  | "TIMEOUT"
  | "UNAVAILABLE"
  | "AUTH"
  | "RATE_LIMITED"
  | "INVALID_RESPONSE"
  | "INTERNAL"
  | "UNKNOWN"
  | null;
type HealthComponent = {
  id:
    | "api"
    | "mongodb"
    | "storage"
    | "notificationWorker"
    | "push"
    | "connector:gmail"
    | "connector:outlook"
    | "connector:teams";
  kind: "api" | "mongodb" | "storage" | "worker" | "push" | "connector";
  status: HealthStatus;
  reason: HealthReason;
  observedAt: string | null; // newest retained sample
  lastSuccessAt: string | null; // newest successful check/scan
  ageSeconds: number | null;
  windowSeconds: 900 | null; // aggregation window for counters
  instances: { fresh: number; stale: number };
  metrics: Record<string, number | null>; // exact allowlisted keys per id
};
type Health = {
  asOf: string;
  probesEnabled: boolean;
  cadenceSeconds: 60;
  staleAfterSeconds: 180;
  retentionDays: 7;
  overall: "ok" | "degraded" | "unavailable" | "stale" | "unknown";
  components: HealthComponent[];
};
```

- `components` always contains all eight fixed IDs in the order above; unconfigured connectors report `unknown` with `NOT_CONFIGURED` and null/zero counters.
- `overall` is `ok` only when every component is `ok`; otherwise `unavailable` if any is `unavailable`, `degraded` if any is `degraded`, `stale` if any is `stale`, else `unknown`. While probes are disabled the endpoint still returns HTTP 200 with `probesEnabled: false`, `asOf` set, and all components `unknown` with `PROBES_DISABLED`.
- Timestamps are ISO 8601 UTC. Counters are nonnegative integers or null for unavailable/unknown, never fabricated zeros. Exact response keys are tested; errors follow existing admin 400/401/403/5xx conventions and never echo private input.

## UI

Add **Health / Tình trạng** under the admin console layout beside Overview. Show overall status, `asOf` and next-poll cadence; one card per source with timestamp, age, sample window, status and bounded counters. Worker card shows **Last successful scan / Lần quét thành công gần nhất** separately from heartbeat and last scan failure category; an old heartbeat cannot render the worker healthy. Connector cards show outcome window and reauth count with no account details. Storage shows configured/not configured and latency only.

Status labels: `ok` → **OK / Bình thường**, `degraded` → **Degraded / Suy giảm**, `unavailable` → **Unavailable / Không khả dụng**, `stale` → **Stale / Dữ liệu cũ**, `unknown` → **Unknown / Chưa rõ**. Shared labels: **Last sample / Lần lấy mẫu gần nhất**, **Last successful scan / Lần quét thành công gần nhất**, **Sample window / Cửa sổ mẫu**, **Last known / Giá trị gần nhất đã biết**, **Retry / Thử lại**, **Updated / Cập nhật lúc**. Use semantic V2 tokens and existing theme/typography; colour is never the only state cue. Stale and unknown cards retain the last-known values visibly aged, not green/healthy. Unavailable has its own destructive/error treatment distinct from unknown.

- Fetch errors for the whole endpoint show a complete **API unavailable / API không khả dụng** state with retry and the last successful timestamp, never stale data as current. Each card keeps the last successful values while its own retry is pending; per-card **Retry** refetches the endpoint and updates only that card on success, preserving other cards. Do not optimistically change status.
- Poll every 60s only while the document is visible and the viewer is an authorized active admin; stop on `visibilitychange`, route leave, logout, account change or privilege loss. Recheck actor on window focus. Abort in-flight requests on those transitions; no localStorage/sessionStorage persistence, no admin cache across identities. Cache keys are scoped to actor.
- Responsive at 320–390px, 768px and 1440px, keyboard reachable, 44px targets, no extra mobile tab. Both themes and EN/VI.

## Deploy, rollback and verification

No data backfill. Deploy indexes (`health_samples` unique + TTL) and code with probes off; verify worker scan/push behavior unchanged; set `ADMIN_HEALTH_PROBES_ENABLED=true` on API and notification worker. Enable navigation separately with a frontend rebuild using `VITE_ADMIN_CONSOLE_ENABLED=true`. Monitor sanitized collection failures and sample drop count before relying on the panel. `/healthz` semantics stay unchanged and are not used as the dashboard data source.

Rollback is independent: set probes off to stop all probes/collection while API, worker scans, push and connectors continue; set the frontend flag off to remove navigation. Never roll back to code that ignores suspension or session revocation. Existing samples simply expire after 7 days; no destructive migration or collection drop is required. `ADMIN_WRITES_ENABLED` is unaffected because P3 adds no writes.

Required evidence (T19–T20):

- Pure classification: null → `unknown`, old sample → `stale` even if stored `ok`, fresh degraded/unavailable propagated, future-skew guard.
- Integration against disposable MongoDB: stopped worker; fresh heartbeat with failed scan and old successful scan; duplicate same-instance cycle does not double count; two fresh workers mark `DUPLICATE_INSTANCES`; MongoDB/storage timeout within 2s/10s budgets; missing storage config; connector auth-only vs upstream failures with no external network calls; push idle vs failing; 7-day TTL and 7-day read cutoff; exact keys and no sentinel private strings; 401/403/no-store.
- Playwright: seeded fresh/stale/unknown/degraded/recovered states; old heartbeat cannot show healthy; complete API outage vs one failed card; per-card retry; polling stops when hidden or unauthorized; EN/VI, both themes, narrow and wide layouts.
- Drills: stop a disposable worker (> 180s detects stale); fail storage/Mongo check (panel unavailable without breaking other panels or scans); simulate connector throttling in fixtures; restore each and observe recovery. No real deploy or external account probe is performed.
