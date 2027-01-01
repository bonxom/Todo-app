# Adaptive 300k Agent Context Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep useful conversation history across hundreds of turns without changing the visible transcript or trusting generated facts.

**Architecture:** Read sanitized history in pages behind a contiguous summary cursor. A per-turn controller composes disposable provider payloads, budgets them independently from checkpoints and persists only validated, smaller summaries under a live execution fence.

**Tech Stack:** TypeScript, Node.js, Mongoose replica-set transactions, OpenAI SDK, Vitest, Playwright, pinned pnpm.

**Spec:** [Adaptive 300k context](../specs/2026-12-31-agent-context-window-300k-design.md). Read with [workflow](../../workflow.md) and [conversation memory](../../ai/conversation-memory.md).

## Global Constraints

- Main window 300,000 minus 16,000 output reserve = 284,000 estimated input tokens. UTF-8 bytes / 3.5 rounded up; count serialized messages and enabled tools. No tokenizer dependency or usage-based dispatch decisions.
- Defaults: 60% adaptive truncation, 75% summary, 50% target, 90% emergency. Protect four recent turns during normal compression and always protect proposal continuations. Never raw-slice user or tool messages.
- Page size 200, not a history cap. Two summary provider calls total per user turn, independent 128,000 window and 4,000 output cap. At most one smaller replay per provider round before any visible output.
- No private bodies in receipts, public summaries, new permissions, or mutation of stored transcripts. Keep usage metering and content-free metrics.
- Paths below relative to `backend/src/modules/chat/` unless prefixed by `backend/`, `frontend/` or `docs/`. Run focused Vitest commands from `backend/`, first red for the stated missing behavior, then green; commit each green task separately. Use a disposable replica only.

---

## File map

| Boundary                                           | Owner                                                                                                                          |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Config, byte sizing and stages                     | `backend/src/shared/config/aiContext.ts`, `utils/contextTokens.ts` (new)                                                       |
| Sanitized views and public projections             | `utils/agentMessages.ts`, `conversations/repositories/conversationRepository.ts`                                               |
| Summary schema, keyset history and execution fence | `conversations/models/conversation.model.ts`, `streaming/repositories/chatTurnRepository.ts`                                   |
| Rolling summary and per-turn controller            | `agent/services/contextSummaryService.ts`, `agent/services/contextController.ts` (new)                                         |
| Dispatch and stream                                | `conversations/services/conversationTurnService.ts`, `agent/services/agentService.ts`, `backend/src/shared/libs/aiProvider.ts` |
| Public failure and live proof                      | `utils/conversationView.ts`, frontend locales, existing history harness (Tasks 6–7)                                            |

### Task 1: Budget contracts

**Files:** Create the two sizing files above and `__tests__/contextTokens.test.ts`.

**Interfaces:** `readContextConfig()` returns validated main/summary windows, reserves, model and ratios per SPEC. Export `estimateTextTokens(text: string): number`, `estimateRequestTokens(messages: unknown[], tools: unknown[]): number`, `stage(tokens: number, input: number, ratio: number): 'full' | 'trim' | 'fold' | 'emergency'`.

- [ ] Assert exact boundaries and one token below each; reject non-finite numbers, invalid ratio order, impossible reserves and unserializable requests. Include Vietnamese, emoji and JSON escaping.

```ts
expect(
  [170399, 170400, 213000, 255600].map((n) => stage(n, 284000, 0.75)),
).toEqual(["full", "trim", "fold", "emergency"]);
expect(estimateTextTokens("🚀")).toBe(2);
```

- [ ] Run `pnpm exec vitest run contextTokens.test.ts` (red: no sizing policy).
- [ ] Parse the SPEC env keys, validate before dispatch, measure actual composed JSON including escaped content, and choose the highest crossed stage.

```ts
const input = windowTokens - outputReserve;
const bytes =
  Buffer.byteLength(JSON.stringify(messages)) +
  Buffer.byteLength(JSON.stringify(tools));
return Math.ceil(bytes / 3.5);
```

- [ ] Rerun the focused command; commit `feat(chat): budget model requests independently`.

### Task 2: Preserve sanitized history until pressure

**Files:** Modify `utils/agentMessages.ts`, `__tests__/historyBudget.test.ts`, `__tests__/conversationHistory.test.ts`; reuse `utils/historyToolReceipts.ts` and `utils/historySummary.ts`.

**Interfaces:** Export `trimAssistant(text: string): string` and `PreparedTurn` with `sequence`, `preserved`, sanitized `messages` and estimated size. Consume Task 1 sizes; expose chronological prepared turns without retaining raw source documents.

- [ ] Replace only obsolete 48k/60k expectations. Test the same 5,000-token answer with a middle sentinel below 60%, above 60% when old and when recent. Cover proposal source, attachment stubs, tool pairs, frozen input and boundary code points.

```ts
expect(trimAssistant("a".repeat(5250))).toHaveLength(5250);
const trimmed = trimAssistant(
  "a".repeat(699) + "🚀".repeat(300) + "z".repeat(3499),
);
expect(trimmed).toBe(
  "a".repeat(699) +
    "\n\n[... nội dung ở giữa đã được cắt bớt để tiết kiệm ngữ cảnh ...]\n\n" +
    "z".repeat(3499),
);
```

- [ ] Run `pnpm exec vitest run historyBudget.test.ts conversationHistory.test.ts historyToolReceipts.test.ts` (red: unconditional legacy cap).
- [ ] Sanitize before measuring; apply 700-byte head, omission marker and 3,500-byte tail only to eligible assistant text, walking complete code points. Preserve tool arguments and non-text parts. Keep `prepareHistory` compatible while moving production stage choice to Task 5.

```ts
if (preserved || recent || !underPressure || estimateTextTokens(text) <= 1500)
  return text;
return trimAssistant(text);
```

- [ ] Rerun focused tests; commit `feat(chat): retain full recent answers under adaptive history pressure`.

### Task 3: Contiguous pages and safe persistence

**Files:** Modify both repositories and the model in the map; add `__tests__/contextCursor.integration.test.ts` using the disposable setup in `__tests__/chatStreamRepository.integration.test.ts`.

**Interfaces:** Export `ConversationContextSummary` per SPEC. Add `historyPage(userId: string, conversationId: string, after: number, before: number)` returning ascending turns beside `chatTurnRepository.turns`, and `saveContextSummary(userId: string, conversationId: string, turnId: string, executionToken: string, expectedCursor: number, next: ConversationContextSummary): Promise<boolean>` (zero = absent).

- [ ] Seed 500 short turns and iterate pages, including a failure on page two. Verify zero cursor advance past unread data, retry/edit on both sides of the cursor, edit #5, expired lease, stale token, wrong owner, cancellation and competing saves. Verify public list/detail projections omit the summary.

```ts
expect(pages.map((page) => page.length)).toEqual([200, 200, 100]);
expect(pages.flat().map((t) => t.sequence)).toEqual(
  Array.from({ length: 500 }, (_, i) => i + 1),
);
```

- [ ] Run `CHAT_TEST_MONGO_URI=mongodb://127.0.0.1:47039/ pnpm exec vitest run contextCursor.integration.test.ts chatTurnEdit.test.ts` (red: missing page/fence).
- [ ] Use owner-scoped keyset reads; advance the read cursor separately from the persisted watermark. Reuse `guardExecution` transaction semantics, check live processing token and expiry, match owner, active turn, unexpired busy lease and exact old cursor in one transaction. Reject stale writes; invalidate covered summaries inside `claimEdit` and `claimRetry` transactions.

```ts
const range = { sequence: { $gt: after, $lt: before } };
const page = await ChatTurn.find({ userId, conversationId, ...range })
  .sort({ sequence: 1 })
  .limit(200)
  .lean();
```

- [ ] Rerun on the replica with no skips; commit `feat(chat): page complete history and fence summary checkpoints`.

### Task 4: Verified structured memory

**Files:** Create `agent/services/contextSummaryService.ts`, `__tests__/contextSummaryService.test.ts`; reuse `utils/agentBudget.ts` and `utils/historyToolReceipts.ts`.

**Interfaces:** `summarize` consumes a previous summary or null, contiguous `PreparedTurn[]`, summary config, usage group, signal and agent budget. Return `{ok:true, summary: ConversationContextSummary}` or `{ok:false, reason:string}`; propagate cancellation to the turn owner. Export `isGain(before:number, after:number): boolean` for the controller.

- [ ] Fake ten successive folds, including a forged successful write, conflicting IDs, malformed/truncated JSON, omitted bodies, oversized result, 32k summary window, empty response and abort during completion.

```ts
expect(isGain(200, 200)).toBe(false);
expect(isGain(200, 201)).toBe(false);
expect(next.uncertainActions).toContainEqual(interruptedReceipt);
expect(JSON.stringify(next.confirmedActions)).not.toContain("forged-id");
```

- [ ] Run `pnpm exec vitest run contextSummaryService.test.ts` (red: no validated summary service).
- [ ] Pack whole eligible turns with prior summary and instructions inside the independent budget. Meter a non-streaming, no-tools, zero-SDK-retry call. Parse only allowed narrative fields; merge bounded verified references and outcomes from trusted receipts, never from generated claims. Reject invalid output rather than clipping JSON.

```ts
const timeout = Math.min(20_000, budget.providerTimeoutMs(false));
if (timeout < 3000)
  return { ok: false, reason: "insufficient_budget" } as const;
// Module-level helper, independent of the timeout branch above:
export const isGain = (before: number, after: number) => after < before;
```

- [ ] Rerun focused tests; commit `feat(chat): summarize sanitized prefixes with verified action receipts`.

### Task 5: Integrate per-turn pressure control

**Files:** Create `agent/services/contextController.ts`, `__tests__/agentContextCompaction.test.ts`; modify both orchestration services in the map and `__tests__/historyMetrics.test.ts`.

**Interfaces:** One controller per user turn exposes `compose()` (provider messages only), `compact(trigger: 'proactive' | 'overflow'): Promise<boolean>` (strict reduction). Consume Tasks 1–4; share call count across pages, tools and retries.

- [ ] Capture fake provider inputs for all stages, 500 turns, no gain, denied save, timeout, mixed history/current tool overflow, summary-only attachments and proposal resolution. Check original checkpoints, no raw IDs/text in metrics and no repeated summarization each tool round.

```ts
expect(summaryCalls.length).toBeLessThanOrEqual(2);
expect(checkpointMessages).toEqual(originalCurrentTurn);
expect(JSON.stringify(providerMessages)).not.toContain("PRIVATE_SKILL_BODY");
```

- [ ] Run `pnpm exec vitest run agentContextCompaction.test.ts historyMetrics.test.ts agentService.test.ts` (red: static history prefix).
- [ ] Stream pages through bounded sanitized staging. Keep a separate current-turn array for checkpoint, pending calls, companion text and tool execution; remove fixed `historyLength` assumptions. Recompose with untrusted summary and active schemas each round. Preserve attachment discovery and source resolution independently of paging. Apply SPEC stage order, fall back without persisting omitted turns, and recalculate time before dispatch.

```ts
if (calls < 2 && !signal?.aborted && foldable.length) {
  calls++;
  const candidate = await summarize(params);
  // Compare the two complete provider payloads before accepting a candidate.
  if (candidate.ok && isGain(before, measureCandidate(candidate.summary)))
    await accept(candidate.summary);
}
```

- [ ] Implement `measureCandidate` as a dry-run composition replacing exactly the covered prefix; `accept` rechecks cancellation, uses Task 3 save and updates in-memory state only for a live execution. Emit `agent_history_metrics` and `agent_context_summary_metrics` per SPEC. Rerun focused tests; commit `feat(chat): adapt provider context without rewriting turn history`.

### Task 6: Safe overflow recovery and localized failure

**Files:** Modify `backend/src/shared/{libs/aiProvider,errors/definitions/aiErrors}.ts`, `agent/services/agentService.ts`, `utils/conversationView.ts`, `frontend/src/features/tasks/components/chat/toolProcessText.ts`, `frontend/src/shared/i18n/locales/{en,vi}/agent.json`; test `__tests__/{agentContextCompaction,conversationView}.test.ts` and new `__tests__/contextProvider.test.ts`.

**Interfaces:** `isContextLengthExceededError(error: unknown): boolean` maps only recognized provider failures to `AI_ERROR.CONTEXT_LENGTH_EXCEEDED`; expose only `context_length_exceeded` to the UI.

- [ ] Simulate 400/413/422 with and without context evidence, 401/402/403/429/5xx, unsupported stream, timeout, two successive overflows, reasoning-only output, text, and cancellation.

```ts
expect(
  isContextLengthExceededError({
    status: 429,
    code: "context_length_exceeded",
  }),
).toBe(false);
expect(replayedAfterReasoning).toBe(false);
```

- [ ] Run `pnpm exec vitest run contextProvider.test.ts agentContextCompaction.test.ts conversationView.test.ts` (red: missing classification and replay guard).
- [ ] Guard replay around provider dispatch only, never tool execution. Set `published` on the first client-visible delta including reasoning. Keep latest tool results intact; reduce earlier completed exchanges in a payload copy even with history present. Register safe reason and actionable EN/VI copy.

```ts
if (!isOverflow || retried || published || signal?.aborted) throw error;
if (!(await controller.compact("overflow")) || signal?.aborted) throw error;
retried = true;
```

- [ ] Rerun focused tests; commit `fix(chat): replay smaller requests only before publication`.

### Task 7: Prove behavior in the browser and document rollout

**Files:** Modify `frontend/e2e/agent-history-live.spec.ts`, `backend/test/helpers/agentTaskCreationBrowserHarness.ts`, `docs/ai/conversation-memory.md`, `docs/agent-chat-architecture.md`.

- [ ] Replace fixed 60k assertions with captured provider/persistence assertions. Keep a unique middle sentinel visible in the UI, verify its presence below pressure and absence only in eligible trimmed payloads. Verify summary reuse, edit #5 of 500, Stop during summary, no duplicate reasoning and localized terminal error. Never return summary bodies through application APIs.

```ts
await expect(
  page.getByText("middle-sentinel", { exact: false }).first(),
).toBeVisible();
expect(JSON.stringify(nextRequest.messages)).not.toContain(
  "deleted-turn-sentinel",
);
```

- [ ] Run the live commands below before adding fixtures; expect failure on missing pressure/summary cases. Extend the isolated fake provider to separate main and summary requests, delay responses, simulate overflow and capture sanitized test evidence. Document environment defaults, model limits, recovery and rollback (disable new writer by reverting; optional field remains private).
- [ ] Run final checks in order from repo root; use port 47039 only for a verified disposable replica. Start the harness in another terminal, stop it after browser verification.

```bash
(cd backend && pnpm test)
(cd backend && CHAT_TEST_MONGO_URI=mongodb://127.0.0.1:47039/ pnpm exec vitest run contextCursor.integration.test.ts && CHAT_TEST_MONGO_URI=mongodb://127.0.0.1:47039/ pnpm run test:chat:integration)
(cd frontend && pnpm test)
# Separate terminal:
(cd backend && CHAT_TEST_MONGO_URI=mongodb://127.0.0.1:47039/ pnpm exec tsx test/helpers/agentTaskCreationBrowserHarness.ts)
# Main terminal:
(cd frontend && ORBIT_REQUIRE_HISTORY_HARNESS=1 pnpm run test:e2e e2e/agent-history-live.spec.ts)
(cd backend && pnpm run lint && pnpm run format:check)
(cd frontend && pnpm run lint && pnpm run format:check)
(cd backend && pnpm run build)
(cd frontend && pnpm run build)
git diff --check
```

- [ ] Personally observe each browser outcome, inspect captured requests and replica state, verify zero unexpected console errors and no skipped required suites. Record exact commands, failures, warnings and gaps. Commit `test(chat): verify adaptive context across live conversations` only after all required checks pass.
