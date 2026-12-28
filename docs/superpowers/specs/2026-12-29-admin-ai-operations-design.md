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
3. Use only provider-reported nonnegative safe integer prompt and completion counts, independently nullable. Zero is valid. Request stream usage on compatible gateways, read the usage-only chunk even with empty `choices`, never sum cumulative chunks. If unsupported, preserve compatibility; do not retry an already started stream for usage. Missing/truncated counts are **unknown**, never estimated as zero. Report coverage separately when aggregating later.
4. Recover pending records older than one hour (well beyond a single provider attempt) as `unknown` on startup and periodically during activity; never replay the request. Unknown duration and counts stay null. On storage failure keep chat available, emit only a sanitized warning and accept that coverage can be incomplete. This data is not a source for enforcing limits. Bound writes and avoid unhandled rejections. No background service dependency.

## Acceptance and rollout

- Real disposable MongoDB: three attempts, one group; independent users and turns; exact totals including zero and unknown; concurrent duplicates; stale versus recent pending; unique keys, TTL and deletion cleanup. Validate the persisted allowlist against sensitive fixtures.
- Local provider fixtures: streaming usage-only chunk, no usage, aborted stream, timeout, normal response, SDK retry, vision and task generation. Verify failures of measurement cannot change caller results, existing permissions, tool behavior or delivery. Exercise actual browser chat against the changed backend and reconcile persisted rows.
- Deploy collection independently with indexes and write wiring. Observe sanitized failures and coverage against provider figures before considering reports or limits. Roll back by reverting collection wiring/code; retained records keep their TTL. No user migration or billing rollback required.
