# Orbit AI Credits and provider cost accounting

2027-01-01 · Architecture agreed; written specification for review · Baseline: `346c9d4`

This changes the AI accounting and admission rules of [AI operations](2026-12-29-admin-ai-operations-design.md) and [account entitlements](2026-12-29-account-entitlements-design.md). Preserve plan assignment, ownership, staff permissions, storage admission and [adaptive context](2026-12-31-agent-context-window-300k-design.md). A 300k window limits one request, not cumulative input across an agent turn. Charging by turn hides repeated input, cache discounts, different model rates and automatic work.

## 1. Product contract

Orbit measures every physical provider attempt in USD. Users spend daily **AI Credits** for useful work, not for Orbit's internal recovery. Administrators can explain the difference down to individual attempts without reading chat content. Tokens alone cannot represent variable prices; displaying dollars would imply a cash balance. Credits are neither money nor a subscription invoice.

- Reference conversion: **1 Credit = USD 0.001 of eligible cost**. Preserve fractional credits. A published policy version fixes conversion and eligibility for the entire group. No minimum one-credit charge per call.
- Free and Pro have separate daily grants, independent of role. A credit override, including zero, takes precedence; clearing it restores the current plan. No rollover. Grant sizes are a release decision based on shadow data, not a conversion of today's 50/500 operation defaults.
- Keep one backend usage module, MongoDB and the existing per-owner transaction guard. No new service, payment processing, monthly wallet, tokenizer requirement for chat in observation mode, automatic price scraping or new native provider integration. Rate limits and tool safety limits remain independent of credits.

```mermaid
flowchart TD
    G[Usage group] --> L[Logical call]
    L --> P[Resolve route, price and bounds]
    P --> H{Reserve budget}
    H -->|Denied| D[Stop before dispatch]
    H -->|Granted| A[Physical attempt]
    A --> N[Normalize provider evidence]
    N --> C[Calculate USD once]
    C --> S[System cost ledger]
    C --> Q[Apply quota policy]
    Q --> B[Settle or reconcile hold]
    B --> U[Owner entitlement]
    S --> R[Admin reporting]
    B --> R
```

## 2. Evidence and identity

Keep `createUsageGroup`, `measureCompletion`, `measureStream` and the physical dispatch boundary in `usageFetch`. Today `gateQuota` consumes one operation **before** dispatch and usage writes are best effort. Neither is a financial settlement. In credit enforcement the reservation and attempt intent must be durable before network I/O. A stream chunk is never a new attempt.

Extend `ai_usage_attempts` with these independent dimensions:

- **Operation:** authenticated owner, server group ID, group start UTC, optional persisted turn ID. One agent execution shares the group across tool rounds, nested vision and summary. Standalone vision, legacy chat and task generation each start their own operation. Replaying an existing turn resumes its identity; an explicit regenerate creates a new group.
- **Logical call:** stable ID for one intended result, feature, purpose (main, tool follow-up, vision, task generation, automatic summary or internal recovery), round and retry lineage. A new useful model round is not a retry.
- **Attempt:** unique ID per outbound HTTP dispatch, attempt index, billing provider/account alias, endpoint profile, requested and returned model, provider request/response IDs when available, timestamps, latency and outcome. Preserve pending, success, error, cancelled and unknown independently of billing evidence. Disable opaque SDK retries unless every dispatch passes admission. Redelivery of the same result must not create a second charge.
- **Evidence:** independently nullable input, uncached input, cache read, cache write by billed class, output, reasoning, provider total, separately metered units, source, completeness and validation reason. Keep only allowlisted billing fields. Never store prompts, generated text, reasoning content, files, tool arguments, raw errors, credentials or headers in accounting records.
- **Accounting:** immutable rate and policy references, applied unit prices and tier, per-component amounts, calculated system USD, estimated USD separately, user debit, waiver reason, reservation reference and reconciliation status. Never infer billing from HTTP success alone.

## 3. Streaming and normalization

Remove `AI_STREAM_INCLUDE_USAGE` as a runtime switch. Observe all completions by default. Configure capabilities by endpoint profile, API family and model, not model name alone. [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/streaming-events) requests `stream_options.include_usage` and can finish with empty `choices`. [DeepSeek](https://api-docs.deepseek.com/api/create-chat-completion) can attach usage to the finish chunk without that option. Unknown gateways start with the compatible request shape and capture any returned usage; certify their behavior before enforcement.

- Consume through the terminal usage event even after visible text stops. For cumulative reports take the last authoritative non-null snapshot, not the sum. Only combine deltas when the provider contract defines them. Non-streaming reads response usage. Do not infer reasoning counts from text.
- Distinguish an unsupported option from unsupported streaming. Only an explicit pre-generation parameter rejection may trigger one separately tracked attempt without that option. Remember the capability per route with bounded expiry. Never replay for missing usage, ambiguous timeouts, authentication failures or after emitted output.
- Accept nonnegative safe integer counts, including explicit zero. Preserve missing vs invalid vs zero. Reject inconsistent decompositions for pricing, retain trustworthy components and report why. A missing detail is harmless only if it cannot affect the applicable rate or the contract defines the omitted value.
- For inclusive prompt counts subtract cache reads and any included writes once. DeepSeek cache hit and nested cached tokens are aliases, not additive; check hit + miss against prompt when available. For [native additive semantics](https://platform.claude.com/docs/en/api/messages/create), ordinary input, cache creation and reads are distinct. Normalize into mutually exclusive billing buckets before pricing.
- When reasoning is included in completion and has the same rate, charge completion once. A separate reasoning rate splits the included total; add reasoning only if the provider explicitly excludes it. Never add `total_tokens` to its components. Apply the same rule to image tokens versus separately billed images.

## 4. Price catalog and cost authority

The current empty `PRICE_VERSIONS` and report-side Mongo pricing expression must not become competing calculators. A single calculator resolves each dispatch and persists its result. Reports sum those results; they do not reprice history.

`ai_pricing_versions` holds reviewed seed prices and subsequent drafts. Key by billing provider/contract, billable model, tier and modality. Publish an immutable, audited UTC `effectiveFrom` with source, actor, currency USD, units, rates and any context thresholds. The interval ends exclusively at the next version. Reject ambiguous matches, duplicate starts, overlapping tiers, gaps inside a published rate card and retroactive changes to settled prices. Future publication is allowed. Preview sample usage before publish. No edit/delete of published prices; corrections are linked adjustments.

Resolve at **attempt dispatch time**, including retry after a price change. Revalidate on dispatch if a reservation crossed a boundary. Pin the applicable mapping for model aliases and snapshot the actual billed model's matching rate as of dispatch. Unrecognized routing, contract or price is unpriced, not free. For enforceable routes bound all allowed model alternatives before dispatch. A context threshold declares its input basis and whether the higher rate applies to all units or only the excess. Cache writes with different lifetimes and separate flat fees have explicit units.

Sum disjoint `units × USD rate / rate denominator` components using exact decimal or integer arithmetic. Round half-up once per attempt to nano-USD; round reservation bounds upward. Store additive integer amounts, not binary floating-point dollars. One reference Credit equals 1,000,000 nano-USD. Use decimal strings for exact API amounts beyond safe JSON integer range. Convert to legacy micro-USD only for compatibility display, after aggregation.

**Calculated** means reported billable units at contracted rates, not necessarily paid cash. **Estimated** uses incomplete evidence and is not a final user charge. **Unpriced** means missing applicable rates; **unknown** means insufficient evidence. **Reconciled** requires provider billing evidence. Match by billing account and provider identity where supported. For aggregate invoices record the period-level difference separately, never invent per-user attribution. A matched correction replaces the previous contribution via a unique signed delta, not an additional full cost. Repeated imports are idempotent. No automatic retrospective user debit from a supplier adjustment.

## 5. Who pays?

System accounting includes every billed attempt, including failed, cancelled and retried work. Unconfirmed costs remain visible as unresolved. User eligibility is decided separately, at most once per useful logical result.

| Event                                                                              | User debit                                                                                                 |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Main response, requested vision, task generation, useful model follow-up to a tool | Eligible measured cost, including repeated input at its actual cache rate                                  |
| Local tool execution                                                               | No separate LLM fee; a nested provider call is measured independently                                      |
| Automatic summary, internal recovery, failed attempt, hidden retry                 | Zero; only the accepted useful result of a retry chain is eligible                                         |
| User regenerate                                                                    | New operation under normal rules                                                                           |
| Cancel before dispatch                                                             | Release immediately; no provider cost                                                                      |
| User stops after dispatch                                                          | Only confirmed cost of delivered work, capped by the hold; no debit for an undelivered interrupted attempt |
| Orbit fails before delivering a result                                             | Waive failed work; reverse provisional debits for unusable results exactly once                            |

A persisted successful tool action with an accessible receipt counts as delivered even if the final response fails. Do not charge again for replaying its receipt. A partial stream without authoritative usage is not a license to bill estimated output. Cap system-funded work per group and provider period, including retries and summary; apply abuse controls to repeated cancellations and missing evidence.

### Acceptance example (illustrative rates only)

Main rates per million: USD 2 ordinary input, 0.50 cached, 8 output. Summary: USD 0.20 input and 0.80 output. Input includes reads; output includes reasoning.

| Attempt           |   Input |  Cached | Output | Reasoning | System USD | Credits |
| ----------------- | ------: | ------: | -----: | --------: | ---------: | ------: |
| Main              | 120,000 | 100,000 |  3,000 |     1,000 |     0.1140 |     114 |
| Tool follow-up    | 124,000 | 120,000 |  1,500 |         0 |     0.0800 |      80 |
| Automatic summary | 100,000 |       0 |  2,000 |         0 |     0.0216 |       0 |
| One group         | 344,000 | 220,000 |  6,500 |     1,000 |     0.2156 |     194 |

The first attempt costs `(20,000 × 2 + 100,000 × 0.5 + 3,000 × 8) / 1,000,000`. A separately billed failed retry increases system cost only.

## 6. Admission, settlement and recovery

Retain `ai_quota_guards`, `ai_quota_policies`, `ai_quota_daily` and `ai_quota_reservations`. Namespace operation and credit units separately. The credit period is the UTC day of group start, including late settlement. System spend belongs to the actual dispatch day. Plan and override updates serialize with admission, keep revisions and audits, never reset spend, and affect new holds only. A downgrade can leave an account above its new limit; honor existing holds, admit no new excess.

1. Before **each** dispatch compute an enforceable upper bound for the actual payload, tools, media, possible context tier, worst applicable cache pricing and enforced output cap including reasoning. The adaptive context byte heuristic is not a billing bound. Reduce the cap or safely compact if feasible; never truncate protected content or assume a cache hit. Unbounded or unpriced routes are unavailable for credit enforcement.
2. In a short transaction under `withQuotaGuard`, check `spent + held + requested <= effectiveLimit`, persist a unique hold and attempt intent, and increment held. Reserve user funds once for the logical result; a retry reuses or atomically tops up the hold rather than stacking user charges. Independently authorize each physical attempt against system safety budgets, including exempt work. Lock shared budget records in a consistent order. Never hold a database transaction across HTTP.
3. In enforcement, insufficient user funds return `429 AI_QUOTA_EXCEEDED` with reset information. Distinguish a request too large for the available balance from zero remaining. Unavailable accounting, unsafe route or exhausted system safety budget returns `503 AI_QUOTA_UNAVAILABLE`, not a user debit. A denied dispatch has no provider attempt. Preserve existing safe streaming terminal reasons after headers have been sent.
4. Settle by conditional state transition in a transaction: record evidence and cost, release the hold, increment spent by the eligible amount and free the remainder. Duplicate or out-of-order finishes cannot double-debit or reopen terminal holds. A bound breach is an incident: cap the user debit at the authorization, account for the full supplier cost and suspend the unsafe route pending review.
5. For missing evidence or ambiguous dispatch, retain a bounded hold in `pending_reconciliation`. Persist its deadline at admission, default one hour after the execution deadline. A recovery worker releases provably unsent requests, reconciles dispatched attempts by provider ID where possible and waives unresolved user charges by the deadline. Late evidence corrects system cost only after waiver. Never redispatch to repair accounting. A process crash, duplicate worker or lost completion write must not strand funds; TTL is not a refund mechanism.

Check budget between agent rounds, not for twenty speculative rounds up front. Before a mutating tool, protect enough budget for a bounded final response or decline the action. If continuation becomes impossible, expose existing receipts and stop safely without rerunning side effects. Apply the same admission boundary to vision, summary, streaming, non-streaming and legacy SDK paths.

## 7. API, reporting and privacy

- Extend authenticated `GET /api/entitlements/me` and admin entitlement detail with a unit-tagged AI budget: active authority, effective limit, spent, held, available, remaining percentage, reset timestamp and admission state. Derive owner from authentication, never a client-supplied ID on the owner route. Return no supplier costs. Preserve storage fields and legacy operation fields with their original meaning during migration.
- `available = max(0, limit - spent - held)`. Clamp percentage to 0–100; zero limit yields 0% and disabled admission. Distinguish exhaustion from over-limit and temporarily held funds. Never round positive availability into a false exhausted state. Present the active quota only, not shadow denials. Refresh PlanCard and chat after completion, cancellation, error, focus and reset. Localize EN/VI, display the reset in local time, warn at 30% and 10%, and distinguish AI allowance from context occupancy. Native clients consuming these fields use the same server authority.
- Extend `GET/PUT /api/admin/quota` with explicit units, separate credit overrides, expected revision and audited reason. Never interpret an old `dailyLimit` operation value as credits. Retain `quotas.read` and `quotas.manage`. Reject an untagged legacy mutation after credit cutover rather than silently modifying the inactive limit.
- Register catalog reads and previews under `pricing.read`, draft and publish under `pricing.manage` in the deny-by-default admin route matrix. Require active admin sessions and the existing write controls on mutations. No implicit access from plan or ordinary usage permission. Validate inputs strictly, reject stale publications with 409 and audit publication and adjustments. Preview never calls a provider.
- Extend `GET /api/admin/usage` under `usage.read`. Current `inputTokens.known` and `outputTokens.known` count records, not tokens. Preserve legacy count semantics and expose explicit token sums, known/unknown attempts per field and complete-usage coverage. Render sums as tokens. Zero attempts has no coverage percentage. Missing costs never turn into a complete zero subtotal.
- Aggregate system and eligible costs by attempt → group → owner → system. Count distinct owner/group pairs, not summed per-model group counts. Support date, provider, model, feature, purpose, owner, outcome and cost status; expose cache hit rate on known eligible input, latency, cost per turn, waivers, shadow denials, estimates and unallocated reconciliation differences separately. Drill-down shows redacted accounting metadata only. Cross-midnight group detail includes all its attempts; date-filtered spend includes only dispatches in range.
- Keep detailed records for the current 90-day window. Before expiry or owner deletion preserve idempotent anonymous daily financial totals in `ai_cost_daily` without user, turn, request or conversation identifiers. Never sum overlapping live and rolled-up periods twice. Retain existing owner deletion and audit rules, prevent late callbacks from recreating deleted owner data, and never expire an unresolved obligation before recovery.

## 8. Release boundaries and acceptance

Observe usage and calculated costs before using them for admission. In shadow mode existing operation enforcement remains authoritative; simulate credit holds, settlements and would-deny events separately without blocking or changing storage behavior. Choose grants and safety caps from representative Free/Pro daily and per-turn P50/P90/P95/P99 data, cache rates, overhead, missing evidence, denial rates and sustainable product margins. Example prices and grants are not production configuration.

Only enable credit enforcement for certified routes with published prices, enforceable bounds, verified recovery and approved budgets. Change authority at a UTC period boundary, pin it on each group and retain the old operation counters in observation for rollback. Explicitly migrate or review overrides, especially disabled accounts; never grant new access by silently dropping an override. Only one user quota can deny a group. Rollback restores operation authority without replaying requests or double-charging; outstanding credit holds still resolve. AI rollout must not toggle storage enforcement.

Existing attempts with absent breakdowns stay marked as legacy evidence. Do not infer a provider from the current environment, reprice them against today's catalog or backfill user debits. Before cutover, supported clients must understand the unit-tagged contract; an outdated client must not present operation counts as available credits.

Acceptance requires the example above plus these observable cases:

- A usage-only final chunk, a finish chunk with usage and repeated cumulative usage each yield one correct total. Unsupported-option fallback produces two physical records at most for that fallback, one logical result and no duplicate output. Aborted streams without a final report stay unresolved, not free supplier calls.
- Two measured inputs of 10,000 and 20,000 plus one missing input show 30,000 known tokens, two known attempts and one unknown. Cache aliases, inconsistent counts, reasoning subsets, mixed prices, exact price boundaries, tier crossings, tiny fractional costs and an unknown model never cause double counting or historical repricing.
- With 100 Credits available, simultaneous holds of 70 and 60 cannot both succeed. If 70 wins and settles at 40, 60 becomes available. Duplicate settlement, transaction retry, process death before/after dispatch, stale recovery and late evidence conserve balances. An over-limit downgrade, zero override, midnight and deleted owner cannot bypass admission or leak data.
- A cancelled request, summary-only call, successful nested vision, failed retry followed by success, manual regenerate and interrupted tool sequence follow the eligibility table. Unknown billing remains visible even after user waiver. Reimporting an invoice leaves totals unchanged.
- Owner and staff access tests deny cross-account reads and unauthorized price/override writes. EN/VI views agree with server balances, distinguish pending funds and context size, and recover after reset. Shadow, enforcement and rollback never change storage limits or charge the same group under both units.
