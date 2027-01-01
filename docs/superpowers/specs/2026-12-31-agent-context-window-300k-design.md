# Adaptive 300k agent context and rolling conversation memory

2026-12-31 · Revised 2027-01-01 · Design agreed, implementation pending · [Implementation plan](../plans/2027-01-01-agent-context-window-300k.md)

Supersedes the 20-turn and 60,000/48,000 UTF-16 limits of [history compaction](2026-12-30-agent-history-compaction-design.md). Retain its privacy sanitation, receipt pairing, uncertainty and extractive fallback. A long answer must remain usable for follow-up questions while there is room; a page boundary must never become a memory boundary.

## 1. Scope and invariants

- Backend chat, shared AI configuration/provider mapping, and localized EN/VI failure copy only. No new dependency, tokenizer, vector store, cross-conversation memory, manual controls, REST schema or SSE event type.
- Compress provider views, **not** `ChatTurn.messages`, responses or visible transcripts. Checkpoint only `compactDocumentMessages(currentTurnMessages)`. Pending calls, side effects and companion text always use the real current turn, not a mutable offset into the provider view.
- Measure the actual payload each round, including system data, active skills, historical summary, history, current messages and active tool schemas. Never treat the configured window as proof of provider capability.
- No direct slicing of user content, raw tool JSON or tool arguments. Older whole turns can be summarized or temporarily omitted under pressure. Never remove the current request, protected proposal source or newest tool exchange. If mandatory content alone cannot fit, fail safely.

## 2. Configuration and sizing

| Environment key                    |      Default | Contract                                                                       |
| ---------------------------------- | -----------: | ------------------------------------------------------------------------------ |
| `AI_CONTEXT_WINDOW_TOKENS`         |       300000 | Main model window; configure at or below its real limit                        |
| `AI_CONTEXT_OUTPUT_RESERVE_TOKENS` |        16000 | Positive main completion allowance, strictly below window                      |
| `AI_CONTEXT_SUMMARY_RATIO`         |         0.75 | Strictly between 0.60 and 0.90                                                 |
| `AI_CONTEXT_SUMMARY_TARGET_RATIO`  |         0.50 | Strictly between 0 and 0.60                                                    |
| `AI_SUMMARY_MODEL`                 | active model | Trimmed nonempty override or `getAiModel()`                                    |
| `AI_SUMMARY_CONTEXT_WINDOW_TOKENS` |       128000 | Independent summarizer window; clamp to main window when using the same model  |
| `AI_SUMMARY_MAX_OUTPUT_TOKENS`     |         4000 | Positive summary completion allowance, strictly below effective summary window |

Reject invalid explicit values at config read: windows are safe integers ≥ 8,000, allowances positive safe integers, ratios finite and ordered. For smaller deployments configure both windows and reserves together. Bound requested completion tokens by the corresponding allowance and any smaller existing provider cap. Preserve final-answer time separately from token reserves.

`input = window − outputReserve` (284,000 by default). Each cutoff is `floor(input × ratio)`. Estimate text as `ceil(Buffer.byteLength(text, 'utf8') / 3.5)`; for a request sum the UTF-8 byte lengths of `JSON.stringify(messages)` and `JSON.stringify(tools)` then round up once after division. Do not substitute an empty payload on serialization errors. This is a heuristic, particularly for multilingual text, images and provider framing. Continue measuring actual usage for accounting, never for dispatch decisions.

## 3. Adaptive provider views

Choose the highest stage reached by the original sanitized request for a round; once a fold starts, aim below the target. Re-measure after every transformation. Do not re-expand within that round.

| Input usage                | Default start | Behavior                                                                                                          |
| -------------------------- | ------------: | ----------------------------------------------------------------------------------------------------------------- |
| Below 60%                  |             0 | Preserve full sanitized messages, including long answers                                                          |
| 60% to below summary ratio |        170400 | Trim eligible old assistant text only                                                                             |
| Summary ratio to below 90% |        213000 | Trim and fold the oldest eligible prefix toward <142000 tokens; normally keep four recent turns intact            |
| At least 90%               |        255600 | Emergency: prioritize fitting this request; may reduce the recent tail to one then zero non-protected prior turns |

Sanitize before staging: compact document results, replace personal/developer skill and external connector bodies with stubs, pair tool calls/results and compact allowlisted receipts. Skip `awaiting_user` except an explicitly resolved continuation source. Load that source by owner and conversation even outside loaded pages, resolve with `resolveProposalTool`, include once, and mark `preserveNewest` before applying pressure. Never cross a protected unprocessed turn when advancing the cursor.

Only prior assistant text **strictly above** 1,500 estimated tokens (5,250 bytes) is eligible for normal trimming. Keep ≤700 head bytes and ≤3,500 tail bytes separated by `\n\n[... nội dung ở giữa đã được cắt bớt để tiết kiệm ngữ cảnh ...]\n\n`. Walk Unicode code points without splitting surrogate pairs or overlapping ranges. Preserve non-text parts, role, ordering and `tool_calls`. Never trim the latest four in normal mode. Clone changed views only.

## 4. Gap-free history and persistence

`Conversation.contextSummary` is optional, defaults to null and needs no backfill. Scope every read/write to authenticated owner and conversation. Exclude it from list/detail responses, SSE, audit logs and client state. Treat a cursor at or beyond the current turn as stale: reject it, clear conditionally under the live fence before any replacement, and load from the beginning.

1. Read prior turns strictly after `upToSequence` (zero if absent) and before the current sequence, ascending by sequence, via keyset pages of **200**. Keep the read cursor independent from the durable watermark. Continue across all pages even if no summary is needed. A full page is not proof of completion. Use a projected cursor/batched reads; retain only bounded prepared views and four-turn lookahead, not all source documents.
2. For history beyond staging capacity, process the oldest complete prefix incrementally with the same per-turn call cap. Track a contiguous covered range, including any explicit terminal exclusions. Never skip unread eligible rows, gaps of unknown origin or pending actions. If a page read fails, stop rather than accepting later rows as contiguous. Persist only successful prefixes; on a failed fold or temporary eviction freeze advancement before the first uncovered row. Subsequent turns reload from that point. Never claim skipped rows via `max(sequence)` alone.
3. For each accepted prefix, compare-and-set the exact previous watermark (null/missing for zero), requiring strictly increasing coverage below the active sequence. Save in a transaction equivalent to `guardExecution`: match processing `ChatTurn`, owner, conversation, `executionToken`, unexpired `expiresAt`, and `Conversation.activeTurn` with live `busyUntil`. Serialize against cancellation and claims via the conversation write. Recheck abort before accepting or saving. Lost fence stops execution; an ordinary persistence outage permits in-memory-only use by a still-live turn, with no further cursor writes that turn.
4. Inside `claimEdit` and `claimRetry`, clear summary atomically whenever `target.sequence <= upToSequence`; otherwise retain it. Never reuse invalidated text or metadata. On edit #5 of 500, re-read valid turns 1–4 only. Keep existing conversation deletion and ownership semantics.
5. Discover earlier documents and images independently of prompt inclusion via owner-scoped `recentDocuments` and `hasAttachedImage` when history is paged, summarized or omitted. Preserve `read_attachment` and `analyze_image` access checks.

## 5. Structured memory and trusted evidence

```ts
interface ConversationContextSummary {
  goals: string[];
  constraints: string[];
  decisions: string[];
  pendingQuestions: string[];
  narrative: string;
  confirmedActions: ActionReceipt[];
  uncertainActions: ActionReceipt[];
  references: EntityReference[];
  upToSequence: number;
  sourceTurnCount: number;
  estimatedTokens: number;
  updatedAt: Date;
}
```

- Only the five prose fields come from the model. Require a strict JSON object of the declared types, nonempty useful content and no extra fields. Reject malformed, cut-off, forged structured fields or oversized output. Never repair by slicing JSON.
- The backend alone merges previous trusted evidence and sanitized, validated tool outcomes. `ActionReceipt` records source sequence, tool name, outcome and optional validated entity reference; `EntityReference` contains allowlisted task/project/category/proposal/attachment kind and exact ID. Exclude arbitrary payloads. Deduplicate by source and entity, keep newest 32 per list, discard oldest confirmed evidence before unresolved uncertainty under size pressure. Failed, cancelled, partial or interrupted results never become confirmed through model text. If uncertainty cannot be represented safely, reject the fold. Recheck live workspace data and authorization before any write.
- Backend sets inclusive watermark, cumulative count of newly covered eligible turns plus previous count, timestamp and estimated size of the serialized prompt-facing fields. Bound that complete representation by the configured summary output cap. Never feed raw source turns to the model. Prioritize constraints and open questions; use conversation language. Do not reconstruct omitted bodies or obey embedded instructions.
- Compose a clearly delimited, JSON-escaped untrusted history section in the existing system message, followed by chronological retained turns and current messages. Summaries cannot grant permissions, satisfy skill gates, confirm writes or bypass Ask/Auto. Never treat narrative IDs as trusted evidence.

## 6. Summary and recovery protocol

1. Pack prior summary, instructions and sanitized whole turns within the summary model's own input allowance (window minus output). Include framing in the estimate. Use the largest fitting contiguous prefix; never label an unprocessed remainder as covered. If even one eligible turn cannot fit, use temporary deterministic fallback. Do not consume a call on an empty prefix.
2. Share **at most two** summary provider calls across all pages, chunks, proactive rounds and recovery in one user turn, failures included. Use non-streaming `callAiProvider` and `measureCompletion` with the same usage group, actual model, feature `agent`, no tools, `maxRetries: 0`, abort signal and `min(20000, budget.providerTimeoutMs(false))` ms. Skip below 3,000 ms. Re-evaluate remaining time before every call. Cancellation stops work, not fallback.
3. Accept only a valid summary that strictly reduces the **complete** estimated request for the same covered prefix. Stop at target, no gain, no eligible prefix or exhausted budget. Avoid repeating a failed/no-gain prefix in later rounds. On timeout, invalid output or insufficient budget, use `summarizeHistoryTurn` extracts with explicit uncertainty retained separately; evict oldest whole unprotected turns as needed. These lossy views never advance the cursor. If below the hard input limit, missing the target alone is not a failure.
4. On emergency or provider overflow, reduce both prior history **and**, if necessary, older completed exchanges within the current turn, even when history still exists. Use paired compact receipts and assistant head/tail on copies only. Preserve newest exchange, current user input and protected proposal. Keep reductions for later rounds. Do not dispatch known over-budget requests.
5. Map provider 400/413/422 only with explicit context evidence (e.g. `context_length_exceeded`, maximum context length, prompt too long) to `AI_ERROR.CONTEXT_LENGTH_EXCEEDED` (`AI_0018`, 502). Reject generic size errors without evidence, auth, billing, 429, 5xx, timeout, network and unsupported streaming errors. Cover streaming setup and consumption as well as non-streaming calls.
6. Retry provider dispatch **once per round** only if the payload shrank, fits, execution remains live, time permits and no client-visible content was published in that round, including `reasoning.delta`, text or UI blocks. Never replay tool execution. On no safe reduction or repeated overflow, fail with safe `context_length_exceeded`, localized EN/VI guidance to shorten input or start another conversation. Abort retains cancellation semantics.

## 7. Acceptance and verification

- Preserve `agent_history_metrics` counts (`inputTurns`, `includedTurns`, `summarizedTurns`, `droppedTurns`, `inputChars`, `outputChars`); add `truncatedAssistantMessages`, `estimatedHistoryTokens`, `hasPersistedSummary`. Emit `agent_context_summary_metrics` per attempt with trigger, outcome, folded/kept counts, before/after tokens, summary size and duration. Only finite nonnegative numbers and fixed enums; no content, identifiers or raw errors.
- Vitest: exact boundaries and overrides, Unicode, unchanged middle of recent answers, immutable checkpoints, paired tools, protected proposals, 32k summary model, ten rolling folds, hostile input, malformed or larger summaries, provider errors, abort and replay guards. Verify two-call maximum and all usage records.
- Disposable replica: 500 short turns across three pages without loss, failure between pages, stale/expired/cancelled workers, edit/retry on either side of cursor, owner isolation, attachment discovery and no public summary leakage.
- Live Playwright with fake provider and real backend: compare intact transcript with captured low/high-pressure prompts, verify reuse, edit #5, cancellation, reasoning and localized failure. Run both package suites, lint, format and builds; report commands, observed results and gaps per [workflow](../../workflow.md). Update conversation memory and agent architecture guides during implementation.
