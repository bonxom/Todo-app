# Orbit AI Credits: daily soft quota and provider cost accounting

2027-01-01 · Revised design · Baseline: `346c9d4`

This supersedes AI admission and accounting in [AI operations](2026-12-29-admin-ai-operations-design.md) and [account entitlements](2026-12-29-account-entitlements-design.md). Preserve ownership, plan assignment, storage limits, staff access and [adaptive context](2026-12-31-agent-context-window-300k-design.md). A 300k window bounds one payload, not the cost of a turn that sends history repeatedly.

## 1. Product contract

A positive balance lets a user start another **model call**, subject to safety checks. It does not guarantee an entire agent turn. Finish an admitted stream even if another call exhausts the account. Debit eligible measured work in full after each attempt; a final call may exceed the daily grant. Stop before the next call or new agent action. No prepaid wallet, user fund reservation, refund cycle, cash conversion, rollover or debt collection.

System cost is what Orbit incurs in USD, including internal work. Credits measure useful work under a separate product tariff. Supplier discounts never implicitly change Credits. A provider success, a delivered result and a user debit are three different facts.

```mermaid
flowchart TD
    A[Next physical model call] --> B{Positive balance and safe exposure?}
    B -->|No| S[Stop before dispatch and report confirmed progress]
    B -->|Yes| C[Record attempt and run to completion]
    C --> D[Normalize evidence once]
    D --> E[Record system USD or unresolved cost]
    D --> F{Eligible delivery and confirmed usage?}
    F -->|Yes| G[Debit actual Credits once]
    F -->|No| H[Record exemption or waiver]
    F -->|Delivery unresolved| P[Resolve from persisted evidence before continuing]
    P -->|Confirmed and eligible| G
    P -->|Otherwise| H
    G --> I{More work?}
    H --> I
    I -->|No| J[Return result]
    I -->|Model| A
    I -->|Tool| K{Still allowed to start action?}
    K -->|No| S
    K -->|Yes| L[Execute once and checkpoint receipt]
    L --> I
```

## 2. Identity, evidence and replay

Reuse the usage module, MongoDB and shared ports. Today `gateQuota` consumes one operation before SDK dispatch; an existing group claim permits later calls. That remains legacy behavior only. `measureStream` and `measureCompletion` collect evidence; `usageFetch` identifies physical dispatches. The existing best-effort `usageWriter` and one-hour stale marker alone cannot enforce Credits.

Extend `ai_usage_attempts` and existing turn checkpoints. Use server-owned identifiers and conditional writes:

- **Group:** bind authenticated owner and durable turn or standalone operation key to one `groupId`, start time, UTC quota day and enforcement mode. Persist before execution; concurrent submissions of the same owner-scoped idempotency key join or return the existing operation. Reject key reuse for a different request. Standalone chat, task generation and vision use their own operation keys. A deliberate regenerate or new continuation gets a new key; replaying stored output makes no provider call.
- **Logical call:** persist a stable ID per intended result within the group, including feature, purpose, round and tool invocation where relevant. A follow-up, nested vision and automatic summary are separate calls. Technical retries and provider fallback for the same intended result retain its ID. Only one executor can advance a given step; a duplicate observes the existing state.
- **Physical attempt:** unique `attemptId` per outbound HTTP dispatch, unique ordinal within its logical call. Persist intent before I/O; a chunk is not an attempt. Disable opaque SDK retries unless each dispatch passes the same gate. Record route and billing account aliases, requested and resolved model, provider IDs if available, timing, outcome, price snapshots and purpose. Never use provider ID alone as a user debit key.
- **Evidence:** store nullable normalized counts, raw allowlisted numeric breakdowns, source, completeness, validation reason, USD status, delivery evidence reference, Credit decision and waiver reason. Never store prompts, generated text, raw receipts, reasoning content, files, arguments, secrets, headers or raw errors in accounting records.
- **Debit:** attribute to the winning eligible physical attempt, unique on `(ownerId, groupId, logicalCallId)`. Atomically mark the winner and increment daily spend once. All attempts still have independent provider accounting. A duplicate callback, competing success, replay or transaction retry cannot increment spend twice.

## 3. Streaming and normalization

Remove `AI_STREAM_INCLUDE_USAGE` as a runtime switch. Observe all completions by default. Configure capabilities by endpoint profile, API family and model, not model name alone. [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/streaming-events) requests `stream_options.include_usage` and can finish with empty `choices`. [DeepSeek](https://api-docs.deepseek.com/api/create-chat-completion) can attach usage to the finish chunk without that option. Unknown gateways start with the compatible request shape and capture any returned usage; certify their behavior before enforcement.

- Consume through the terminal usage event even after visible text stops. For cumulative reports take the last authoritative non-null snapshot, not the sum. Only combine deltas when the provider contract defines them. Non-streaming reads response usage. Do not infer reasoning counts from text.
- Distinguish an unsupported option from unsupported streaming. Only an explicit pre-generation parameter rejection may trigger one separately tracked attempt without that option. Remember the capability per route with bounded expiry. Never replay for missing usage, ambiguous timeouts, authentication failures or after emitted output.
- Accept nonnegative safe integer counts, including explicit zero. Preserve missing vs invalid vs zero. Reject inconsistent decompositions for pricing, retain trustworthy components and report why. A missing detail is harmless only if it cannot affect the applicable rate or the contract defines the omitted value.
- Normalize `inputTokens` as total input **including** `cachedTokens` (cache reads). DeepSeek hit and nested cached fields are aliases; validate duplicate values and hit + miss against the total. For [native additive semantics](https://platform.claude.com/docs/en/api/messages/create), sum ordinary input, cache creation and reads once. Cache creation is ordinary non-read input for Credits; only the supplier calculation can apply a separate write rate.
- Normalize `outputTokens` to include reasoning once. Add separately reported reasoning only if the provider explicitly excludes it from output. Never add a reasoning surcharge, `total_tokens`, duplicate image tokens or cache details to an inclusive total. A missing cache count is not zero unless the provider contract guarantees that; require `0 ≤ cachedTokens ≤ inputTokens`.

## 4. Two independent price schedules

`ai_pricing_versions` publishes independently versioned **Credit rates per model** and **USD rates per provider contract and model**. Match the canonical billed model via an audited route/alias mapping. Each schedule has a source, actor, unit and UTC `effectiveFrom`, inclusive until the next version starts exclusively. Reject ambiguous models, duplicate starts, gaps in a rate card, overlapping tiers and retroactive edits. Preview before publish; published entries are immutable. Schedule future updates without rewriting history.

Resolve USD for every physical dispatch and Credits for every potentially billable dispatch, including retries. For inherently exempt purposes such as automatic summary, persist `creditPricing = not_applicable` and the exemption reason; no Credit schedule is required. Persist applicable version IDs, effective mapping, selected rates and units on the attempt. If a provider returns a different allowed model, select its rate as of that dispatch, not response time. Bound all allowed routes before admission. Unexpected routing or missing required rates are unpriced, never free: flag the incident, do not guess a tariff, and disable unsafe dispatches until corrected.

For Credit rates quoted per **one million tokens**, the only user calculation is:

```text
uncached = inputTokens - cachedTokens
credits  = (uncached × inputRate + cachedTokens × cacheRate
            + outputTokens × outputRate) / 1,000,000
```

Use nonnegative, finite rates. Keep fractional Credits with exact decimal arithmetic, no per-call minimum or display rounding in the ledger. With rates at up to six decimal places per million, twelve fractional places in Credits preserve the exact result. Use exact decimal strings on the wire. Never infer a USD-to-Credit exchange rate.

Compute supplier USD independently using mutually exclusive contracted units. A separate supplier reasoning rate splits inclusive output; cache-write premiums, tier thresholds, image or external fees affect USD only. Specify threshold basis and whole-request vs marginal pricing on the supplier card. Use exact arithmetic and round half-up once per attempt to nano-USD; round safety bounds upward. Convert aggregated USD to legacy micro-USD only for display. Replace competing report-time pricing expressions with persisted results from one calculator.

**Calculated** USD uses provider evidence and contractual rates. Keep estimates, missing evidence and unpriced usage distinct from calculated zero. **Reconciled** means matched supplier billing evidence. Record unique signed corrections by billing account and source record, not a second full charge. Keep invoice-only differences at period level without inventing user attribution. Reconciliation never creates a new user debit.

### Worked example — fictional test fixtures, not production rates

Main model per million tokens: 800 / 100 / 3,000 Credits and independently USD 2 / 0.50 / 8 for ordinary input / cached input / output. Summary supplier rates: USD 0.20 ordinary input and 0.80 output. One local read tool between the main calls adds no LLM fee.

| Attempt           |   Input |  Cached | Output | Included reasoning | System USD | User Credits |
| ----------------- | ------: | ------: | -----: | -----------------: | ---------: | -----------: |
| Automatic summary | 100,000 |       0 |  2,000 |                  0 |     0.0216 |            0 |
| Main              | 120,000 | 100,000 |  3,000 |              1,000 |     0.1140 |           35 |
| Tool follow-up    | 124,000 | 120,000 |  1,500 |                  0 |     0.0800 |         19.7 |
| Group             | 344,000 | 220,000 |  6,500 |              1,000 |     0.2156 |         54.7 |

Main debit: `(20,000 × 800 + 100,000 × 100 + 3,000 × 3,000) / 1,000,000 = 35`. With a test grant of 100 and 50 spent before this group, the follow-up starts with 15 available. For this fixture only, assume `O = 100` (§5), no other calls in flight and sufficient USD capacity. With the input counts above certified and an output cap of 3,000, the no-cache bounds are 105 and 108.2 Credits respectively. Both fit: `50 + 105 ≤ 200` and `85 + 108.2 ≤ 200`. Actual usage finishes at **104.7 spent, 4.7 over, 0 available**. The next call is denied. Next UTC day starts with the full 100, not 95.3.

## 5. Soft admission and hard safety

Reuse `withQuotaGuard`, `ai_quota_guards`, `ai_quota_daily` and `ai_quota_policies`. Keep `ai_quota_reservations` only for legacy operation accounting while needed for rollback. No Credit holds, balance expiry worker or user refund workflow. Track running attempts and their safety bounds separately from spend.

- `limit = creditOverride ?? planGrant`; zero explicitly disables AI. Free and Pro are independent of role. `spent` is the sum of actual eligible debits, not capped at the grant. `available = max(0, limit - spent)` and `overspend = max(0, spent - limit)`. Plan or override changes serialize with admission, retain audit/revision, never reset spend and never cancel accepted calls. Separate policy-driven overages after a downgrade from usage-driven overspend.
- Check **every physical dispatch**, including nested vision, direct endpoints, each agent round, automatic summary, recovery, option fallback and retry. `spent >= limit` denies all new calls, even system-funded ones. Previously admitted calls may finish concurrently. An exhausted group does not silently restart after reset. Debit the UTC day of group start, including late completion; system spend uses dispatch day. A new group after reset uses a fresh grant.
- In one short atomic admission decision, check the owner's balance, concurrent count, combined exposure and applicable system budget, then register the unique attempt and its bounds. Serialize competing owners against shared provider/system counters as well as serializing calls for one owner. No network I/O inside transactions. A denied request produces a denial metric, not a provider charge. Keep exposure until replaced atomically by settled usage or a conservative unresolved allowance; never free a slot before the next decision can see the outcome.

### What may be exceeded?

The **daily grant** is soft. A configurable overage allowance `O` is the maximum extra Credit exposure authorized under an unchanged grant, not an extra balance the user can spend after exhaustion. A separate **hard system ceiling** protects supplier USD across users, retries and exempt work. No production values are assumed.

```text
spent < limit
activeCalls < ownerConcurrencyCap
spent + outstandingCreditRisk + nextCreditBound ≤ limit + O
outstandingOwnerUsdRisk + nextUsdBound ≤ ownerConcurrentUsdCap
nextUsdBound ≤ perCallUsdCap
systemSpentUsd + unresolvedUsdRisk + activeUsdRisk + nextUsdBound ≤ systemPeriodUsdCap
```

Apply the USD check to each configured provider and global period. Count each exposure in exactly one state per scope. The next Credit bound is zero only for exempt work; its USD bound still counts. These are admission checks, not deductions from available Credits. A small positive balance can admit a larger call; it cannot authorize unbounded loss. A desired typical overspend target from shadow data is not a guaranteed upper bound.

Budget the actual serialized payload including schemas, attachments, context tiers and fees. Assume **no cache savings** and use the more expensive applicable rate if cache can cost more. The adaptive `bytes / 3.5` estimate alone cannot certify a hard bound. Use a provider-validated count or conservative documented maximum, including possible route/model alternatives. Start with the configured output cap and reduce it to the largest supported value fitting context, remaining risk limits and all USD ceilings, including reasoning. Enforce that cap on the wire on every route, including vision. If input alone is too large or output would be unusable, safely compact locally and recalculate or decline before dispatch. Never bypass the checks by launching a summary. An unbounded route cannot enforce a hard ceiling.

The guarantee is over authorized exposure under the provider contract, not arbitrary invoice adjustments. If actual usage breaks a certified bound, record full measured cost and eligible Credits, alert and suspend the route. Never truncate recorded consumption to hide a breach.

## 6. Delivery, agent boundaries and recovery

### Decide independently for each physical attempt

Record supplier evidence even on error or cancellation. Close the attempt's provider accounting independently of whether the group succeeds. For user accounting, decide immediately after each attempt when evidence permits, before admitting dependent work. Do not wait for a final model summary.

| Outcome                                                                   | Credit decision                                                                                                                           |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Accepted main result, tool follow-up, requested vision or task generation | Debit measured usage once when delivered or durably accepted into the user's workflow                                                     |
| Valid model tool instruction or nested result                             | A validated checkpoint consumed by the agent counts as useful delivery, even if a later action cannot start; do not wait for the mutation |
| Local tool or receipt replay                                              | No separate model debit; nested AI is independently gated and measured                                                                    |
| Automatic summary, internal recovery, failed or superseded attempt        | Orbit pays; a successful replacement for a user request is eligible once, not once per retry                                              |
| Cancellation before dispatch                                              | No attempt cost or debit                                                                                                                  |
| Cancellation after dispatch                                               | Charge only confirmed usage for an accepted result or demonstrably delivered partial output with attributable usage; otherwise waive      |
| Invalid or undelivered result, missing or inconsistent required usage     | No estimated charge or later collection; record the reason and possible system cost                                                       |

Delivery means server-verifiable persisted output, an acknowledged stream segment with attributable evidence, or a validated result checkpoint, not merely HTTP 200. Never charge the entire failed stream for an unmeasured fragment. Record a pending delivery decision only while an already measured result is being committed. Resolve it from durable evidence before dependent actions; if delivery cannot be established, waive it. Prior useful results stand independently of later failure.

### Stop at safe boundaries

After each model result and before **each** agent tool, including siblings in one batch, check current authority. Recheck at the actual mutation admission point after asynchronous preparation. Serialize this decision with quota updates; a local write must share the protected commit boundary or be durably authorized as started. Do not start new actions after exhaustion. Let already started operations resolve safely. Do not interrupt an admitted stream merely because another attempt settled. These rules govern agent execution, not unrelated manual task editing.

Preserve existing authorization, Ask-mode confirmation and tool budgets. Persist each action's stable invocation key and confirmed receipt with the turn. Never roll back or repeat committed mutations. A crash between an external write and checkpoint is not proof of failure: recover via a trustworthy idempotency lookup where possible, otherwise report the outcome as unconfirmed, never retry automatically. A preview or proposed action is not a committed write.

When another call or action is blocked, produce a localized deterministic response without AI. Use safe receipt fields and known pending steps only. Distinguish confirmed, not started and unknown; never invent a remaining task list. Persist the result for reload, replay and streaming clients. No summary, recovery or retry after exhaustion.

- `completed`: all requested work is verifiably done, including when only prose summarization was blocked. A finished answer that exhausted the grant is not a failure.
- `partially_completed`: useful progress is confirmed but more work remains or full completion cannot be established.
- `stopped_due_to_quota`: blocked before any useful user-visible outcome was confirmed. Report uncertain side effects explicitly. A billable internal checkpoint is not itself proof of a completed user task.

Example when only task A is confirmed and B was never started:

- EN: “Created task A. Task B was not started because your AI allowance ran out. Resets at {localReset}.”
- VI: “Đã tạo công việc A. Chưa bắt đầu công việc B vì bạn đã hết hạn mức AI. Hạn mức được đặt lại lúc {localReset}.”

### Recovery without user holds

- A conditional terminal update replaces running exposure with actual or unresolved system cost. A failed attempt with ambiguous supplier billing remains visible. Unknown cost does not become zero or replenish a hard USD budget. Retain a conservative allowance for that budget period until reconciled. Bound repeated cancellations and missing evidence per owner and disable unreliable routes.
- If confirmed usage and eligibility were durably recorded but the daily increment failed, replay only the idempotent accounting transition against the original day. Block new dependent work while this known debit is unresolved. Missing evidence at terminal close is different: finalize a waiver; later billing data can adjust supplier cost only.
- A fenced executor owns each dispatch. After a crash, release a provably unsent intent; never redispatch an ambiguous one. Use the execution deadline and existing stale-attempt sweep to retire abandoned slots, retaining unresolved USD exposure. Expiration alone neither proves delivery nor authorizes a second writer. No user balance is locked during supplier reconciliation.

## 7. API, reporting and privacy

### Owner and chat

- Authenticated `GET /api/entitlements/me` and authorized admin entitlement detail expose `aiBudget` with `authority` (`operations` or `credits`), `unit`, `limit`, `spent`, `available`, `remainingPercent`, `exhausted`, `dayStart` and `resetsAt`. Credit quantities are exact decimal strings. No `held` or supplier prices. Derive owner from authentication. Expose only the active budget to owners and preserve legacy operation fields with their original units during migration.
- For Credits, `exhausted = spent >= limit`. Clamp `100 × available / limit` to 0–100; a zero grant yields 0% and disabled AI. Never display a positive fraction as exhausted. Show the reset instant in the user's time zone, warn at 30% and 10%, and distinguish AI allowance from context occupancy. Refresh PlanCard and chat after completion, cancellation, error, focus and reset. Supported native clients use the same authority and EN/VI states.
- Before streaming, exhaustion returns `429 AI_QUOTA_EXCEEDED` with `resetsAt` and `Retry-After` until reset. Distinguish temporary concurrency pressure (`429 AI_ADMISSION_BUSY`, bounded retry delay) from a request too expensive even without other active calls (`422 AI_REQUEST_BUDGET_EXCEEDED`, suggest a smaller request). Preserve existing model context overflow `AI_0018` / `context_length_exceeded`. Unavailable accounting, uncertified route or system ceiling returns `503 AI_QUOTA_UNAVAILABLE`. Add the two new safe denial codes to the terminal reason allowlist. Never report system or sizing failures as exhausted Credits or automatically resend a mutation.
- After headers or committed progress, stop safely on any denied next step. Preserve the turn, existing lifecycle status and receipts. Expose optional `workOutcome` from §6 independently of that status in the final response, stream terminal payload and conversation replay. Include `terminalReason` for blocked work and `resetsAt` for exhaustion. A completed task with a receipt-only answer is successful, not a failed turn. Return a reset hint separately if exhausted.
- For non-quota denial, including a persistent per-call budget rejection, use the specific safe error reason and localized advice rather than an exhaustion notice. Return `partially_completed` for confirmed partial progress or `completed` for verified completion. With no confirmed progress, omit `workOutcome` and use the existing failed lifecycle with the specific reason. Never label system pressure `stopped_due_to_quota`.

### Admin and retention

- Extend `GET/PUT /api/admin/quota` with explicit units, separate credit overrides, expected revision and audited reason. Never interpret an old `dailyLimit` operation value as credits. Retain `quotas.read` and `quotas.manage`. Reject an untagged legacy mutation after credit cutover rather than silently modifying the inactive limit.
- Register catalog reads and previews under `pricing.read`, draft and publish under `pricing.manage` in the deny-by-default admin route matrix. Require active admin sessions and the existing write controls on mutations. No implicit access from plan or ordinary usage permission. Validate inputs strictly, reject stale publications with 409 and audit publication and adjustments. Preview never calls a provider.
- Extend `GET /api/admin/usage` under `usage.read`. Current `inputTokens.known` and `outputTokens.known` count records, not tokens. Preserve legacy count semantics and expose explicit token sums, known/unknown attempts per field and complete-usage coverage. Render sums as tokens. Zero attempts has no coverage percentage. Missing costs never turn into a complete zero subtotal.
- Sum USD and Credits **separately** by attempt → group → owner → system. Report system-funded USD by purpose, never subtract Credits from dollars. Distinct owner/group counts are not additive across models. Filter by date, provider, model, feature, purpose, owner, outcome and evidence status. Drill-down exposes redacted accounting metadata only. Group detail includes all attempts; cost by date follows dispatch time and daily Credits follow the original group day.
- Preserve the 90-day detail window. Before expiry or owner deletion fold supplier totals idempotently into anonymous `ai_cost_daily` without owner, turn, request or conversation IDs. Never sum overlapping detail and rollups. Fence new work on deletion, remove personal usage and quota state under existing deletion rules and preserve only anonymous supplier exposure for ambiguous calls. Late callbacks cannot recreate owner records. Keep existing audits. Resolve pending debits or waive unrecoverable ones before TTL; reject stale replay outside the supported identity window instead of treating it as a new execution.

## 8. Shadow mode, release and rollback

The current bootstrap shares quota mode with storage. Keep storage on its existing setting and separate the AI authority selector. Exactly one AI policy controls user admission per group. In shadow mode legacy operation policy remains authoritative, including its existing report-only behavior. Simulate Credits and safety decisions independently without blocking, debiting a live balance or changing storage. Keep measured actual traffic separate from the simulation: a simulated denial does not consume simulated Credits. Tag downstream calls that would no longer have occurred; do not count them as fresh independent denials.

Use representative Free/Pro samples and candidate grants to compare:

- Measured supplier USD per turn and owner-day, reconciled vs calculated vs unresolved, internal overhead, daily Credits and overspend frequency/amount (P50/P95/P99), concurrent peak exposure and large-context outliers.
- Cache effectiveness: confirmed read tokens / total input with known cache split, plus USD saved against the same payload and tariff without reads. Exclude incomplete data and show coverage. Zero eligible denominator is unavailable, not zero performance.
- Would-deny decisions / simulated admission opportunities by reason, owners affected, mid-turn stops, receipt-only completions and abandoned actions. Report missing usage, cancellations and waived charges separately.

Choose grants, overage allowances, concurrency limits, output floors and system budgets from these measurements and sustainable margins. No example here defines production values. Require approved tariffs, verified provider bounds, adequate evidence coverage, tested recovery and compatible clients before enforcement. Never infer historical provider identity from current settings, apply today's prices to legacy data or backfill debits.

Switch authority at a UTC boundary and pin it per group. Migrate overrides explicitly, preserving disabled accounts. Keep legacy operation counters in observation during credit enforcement for rollback. Restore the previous authority for new groups without replaying work or double-charging; finalize admitted groups under their pinned authority. Do not change storage enforcement, plan roles or permissions.

## 9. Acceptance cases

All amounts below are fixtures. Exercise both streaming and non-streaming entry points where applicable.

1. **Rates and usage:** reproduce §4 exactly. An independent USD price change leaves Credits unchanged; a new Credit version starting exactly at retry dispatch applies only to that attempt. Test empty-choices usage, finish-chunk usage, cumulative repeats, one unsupported-option fallback, duplicate cache aliases, missing vs explicit zero, reasoning subsets, cache greater than input, tier changes and fractional Credits. Two inputs of 10,000 and 20,000 plus one missing report 30,000 tokens, two known attempts and one unknown.
2. **Last call:** with 10 available and a permitted debit of 35, finish the stream, record all 35, show 0 available and 25 over. Deny the next main, summary, recovery, retry and nested vision dispatch. Check exact exhaustion, zero override, downgrade while running and midnight completion without next-day debt.
3. **Concurrency:** with grant 100, spent 95 and `O = 15`, two simultaneous calls each bounded at 12 cannot both enter. If each is bounded at 10 and all other caps permit, both can enter. Once one settles at 8, no third call starts; the other stream finishes. Two owners racing for the last shared USD capacity cannot both consume it. No active call subtracts Credits from the displayed balance.
4. **Large input:** a near-300k payload with zero cache hits must fit the enforced dynamic output cap, including reasoning. Verify the cap reaches the provider. If protected input plus minimum usable output exceeds the per-call budget even alone, decline with `AI_REQUEST_BUDGET_EXCEEDED` without dispatch or mutation, even if earlier requests had a high hit rate. With no progress after stream start, verify failed lifecycle and absent `workOutcome`, not quota exhaustion. No route may use the byte heuristic alone to authorize risk.
5. **Multiple tool rounds:** commit task A, then exhaust Credits on a later model round requesting B and C. Start neither mutation, preserve A and show `partially_completed` with its receipt. Exhaust concurrently between two sibling actions and while preparing a write; no action starts after its authorization is denied. No confirmed progress gives `stopped_due_to_quota`.
6. **No summary budget:** commit the only requested mutation; another admitted call consumes the final balance before the summary. Emit `completed` from the receipt without another AI call. Reload and reconnect in EN/VI with local reset time; no duplicated task or debit. An uncertain external result must never be presented as successful or retried blindly.
7. **Accounting failure:** a failed retry and a successful replacement produce separate supplier records, one eligible debit. Duplicate submission, terminal callback, stale worker, crash before dispatch, crash after provider response, crash after checkpoint and lost settlement acknowledgement cannot double-spend or replay side effects. Interrupted streams without usage are waived, never charged from estimates or invoice import. Verify cancellation before dispatch and delivered partial output with confirmed attributable usage.
8. **Operations:** verify cross-owner denial, staff capabilities, stale pricing revisions, anonymous rollups, TTL, owner deletion during execution and idempotent invoice imports. Shadow measurements, cutover and rollback preserve storage behavior, separate simulated from active spend and honor explicit overrides.
