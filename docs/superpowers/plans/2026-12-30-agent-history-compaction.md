# Agent History Compaction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep Orbit chat history within 60,000 serialized UTF-16 characters using safe tool receipts and deterministic extractive summaries, with per-turn metrics and browser proof.

**Architecture:** Existing sanitization runs first; compact allowlisted tool receipts; then select complete newest-first turns. When an eligible turn overflows or older turns follow 48,000 used characters, summarize that turn instead of dropping useful text. `prepareHistory` keeps its array API and optional metrics callback. MongoDB/API/UI contracts and turn data stay unchanged; the turn service logs one metrics event per processed turn.

**Tech Stack:** Node.js, TypeScript NodeNext, Vitest, MongoDB/Mongoose, Playwright Chromium.

**Spec:** [Agent history compaction design](../specs/2026-12-30-agent-history-compaction-design.md). Read it and [conversation memory](../../ai/conversation-memory.md) before editing.

## Global Constraints

- History query stays at max **20 turns**, newest first.
- Normal history satisfies `JSON.stringify(history).length <= 60000` UTF-16 units; exactly 60,000 is eligible.
- `preserveNewest` keeps the first sanitized full proposal turn unchanged, even if oversized.
- Ignore `awaiting_user`, return chronological order, keep whole assistant/tool pairs, never mutate stored turns, and retain interruption uncertainty.
- Preserve skill/document/external privacy compaction and successful task receipt IDs under `structuredContent.task.id`.
- Older oversized user-only turns with no answer remain excluded, matching `conversationHistory.test.ts:106`.
- No extra AI call, persisted summary, API/DB/UI change, or new dependency. Metrics use `console.info({ event: 'agent_history_metrics', ... })` with numeric fields only.
- Red tests precede production edits. The orchestrator verifies the integrated changes under [the development workflow](../../workflow.md) and commits only a green phase.

---

## File Map

| Path                                                                         | Responsibility                                                          |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `backend/src/modules/chat/utils/historyToolReceipts.ts` (new)                | Allowlisted history tool receipt compaction                             |
| `backend/src/modules/chat/utils/historySummary.ts` (new)                     | Deterministic bounded extractive role-preserving summary                |
| `backend/src/modules/chat/utils/agentMessages.ts`                            | Sanitization, tool compaction, budget selection, summaries and callback |
| `backend/src/modules/chat/conversations/services/conversationTurnService.ts` | One metrics log per processed turn                                      |
| `backend/src/modules/chat/__tests__/historyBudget.test.ts` (new)             | Budget, boundaries, preservation and callback tests                     |
| `backend/src/modules/chat/__tests__/historyToolReceipts.test.ts` (new)       | Receipt allowlist, dedupe and malformed/truncated tests                 |
| `backend/src/modules/chat/__tests__/historyMetrics.test.ts` (new)            | Exact metrics and log-shape tests                                       |
| `backend/test/helpers/agentTaskCreationBrowserHarness.ts`                    | Local replica harness, request capture and history seed endpoint        |
| `frontend/e2e/agent-history-live.spec.ts` (new)                              | Browser proof for prior prompt, edit truncation and summary             |
| `docs/ai/conversation-memory.md`                                             | Current context behavior                                                |

Task 2 exports. Task 1 exercises budget, receipt and metrics behavior through the existing `prepareHistory` export from `../utils/agentMessages.js`, without importing new modules or exports:

```ts
export type HistoryMetrics = {
  inputTurns: number;
  includedTurns: number;
  summarizedTurns: number;
  droppedTurns: number;
  inputChars: number;
  outputChars: number;
};
export function prepareHistory(
  turns: Array<{
    messages: ChatCompletionMessageParam[];
    status?: string;
    response?: string;
    userInput?: string;
  }>,
  preserveNewest?: boolean,
  onMetrics?: (metrics: HistoryMetrics) => void,
): ChatCompletionMessageParam[];
export function compactHistoryTools(
  messages: ChatCompletionMessageParam[],
): ChatCompletionMessageParam[];
export function summarizeHistoryTurn(turn: {
  messages: ChatCompletionMessageParam[];
  userInput?: string;
  response?: string;
}): ChatCompletionMessageParam[];
```

---

## Task 1: Parallel red tests (including browser)

**Files:** create the three backend tests and `frontend/e2e/agent-history-live.spec.ts`; update `backend/test/helpers/agentTaskCreationBrowserHarness.ts`; extend existing `backend/src/modules/chat/__tests__/{conversationHistory,chatTurnEdit}.test.ts` only where assertions are missing.

- [x] **Step 1a — budget tests (parallel).** In `historyBudget.test.ts` create a `turn(messages, extra?)` helper. Cover: exact 60,000 accepted; overflow summarizes meaningful text; 48,000 threshold considers older turns; unicode-safe truncation labels; stored `userInput`/`response` fallback; no input mutation; `awaiting_user` skipped; preserve-newest oversized proposal unchanged; interruption uncertainty and failed answers retained; older oversized user-only exclusion. Assert the API directly:

```ts
const history = prepareHistory([newest, older]);
expect(JSON.stringify(history).length).toBeLessThanOrEqual(60000);
expect(history[0]).toMatchObject({ role: "user" });
```

- [x] **Step 1b — receipt tests (parallel).** In `historyToolReceipts.test.ts` use assistant `tool_calls` plus tool content. Assert successful `orbit_create_task`, `orbit_update_task`, `orbit_delete_task`, `orbit_apply_workspace` keep IDs/status/title, partial/deleted outcomes and `structuredContent.task.id`; check workspace steps under `structuredContent.results` and receipt status `succeeded`, `partial`, `failed` or `unknown`. Keep tool pairs; handle malformed/truncated payloads without guessing success; never mutate inputs. Include a truncated `{"structuredContent":{"task":` fixture and identical bulky reads with distinct call IDs; assert the later receipt's `duplicateOf` names the earlier call ID.

- [x] **Step 1c — metrics tests (parallel).** In `historyMetrics.test.ts` assert callback runs once, fields are numeric only, `inputChars` sums serialized source message arrays, and `outputChars === JSON.stringify(history).length`. For the turn-service log below, use one full turn, one summarized turn and one ignored `awaiting_user` turn. The ignored turn counts toward input only, not drops:

```ts
expect(consoleInfo).toHaveBeenCalledWith({
  event: "agent_history_metrics",
  inputTurns: 3,
  includedTurns: 2,
  summarizedTurns: 1,
  droppedTurns: 0,
  inputChars: expect.any(Number),
  outputChars: expect.any(Number),
});
```

- [x] **Step 1d — regression coverage (parallel).** Confirm `conversationHistory.test.ts` retains sanitization/chunk order/no mutation and `chatTurnEdit.test.ts` retains atomic edit truncation. Add only missing assertions for successful task receipt ID retention and older user-only exclusion; do not weaken existing expectations.

- [x] **Step 1e — browser harness and spec (parallel).** In `agentTaskCreationBrowserHarness.ts`, keep `connectChatTestMongo`/`CHAT_TEST_MONGO_URI` on the disposable replica, capture full provider request `messages`, and add `/__test/seed-history` creating owned completed `ChatTurn` rows (including an oversized case) that returns `{ conversationId }`. Write `frontend/e2e/agent-history-live.spec.ts` using the existing harness token/state pattern and:

```ts
const requireHarness = process.env.ORBIT_REQUIRE_HISTORY_HARNESS === "1";
test.skip(
  !hasHarness && !requireHarness,
  "start agentTaskCreationBrowserHarness with CHAT_TEST_MONGO_URI",
);
```

- [x] **Step 1f — run red tests (parallel batches).** From `backend/` with a disposable replica:

```bash
CHAT_TEST_MONGO_URI="mongodb://127.0.0.1:47039/" pnpm exec vitest run src/modules/chat/__tests__/historyBudget.test.ts src/modules/chat/__tests__/historyToolReceipts.test.ts src/modules/chat/__tests__/historyMetrics.test.ts src/modules/chat/__tests__/conversationHistory.test.ts src/modules/chat/__tests__/chatTurnEdit.test.ts
```

Expected: assertions fail because `prepareHistory` omits oversized context, leaves bulky reads intact or does not invoke the callback. Missing modules, missing exports and setup errors are not valid red results. Then run the browser spec from `frontend/` against the harness:

```bash
ORBIT_REQUIRE_HISTORY_HARNESS=1 pnpm run test:e2e e2e/agent-history-live.spec.ts
```

Expected: fail on the unimplemented history behavior (real prior prompt/edit truncation/summary), not a setup skip.

## Task 2: Parallel implementation

**Files:** T2 edits `backend/src/modules/chat/utils/{historyToolReceipts,historySummary,agentMessages}.ts`, `backend/src/modules/chat/conversations/services/conversationTurnService.ts`, `backend/test/helpers/agentTaskCreationBrowserHarness.ts`, `frontend/e2e/agent-history-live.spec.ts`, and `docs/ai/conversation-memory.md`.

- [x] **Step 2a — `historyToolReceipts.ts` (parallel).** Compact allowlisted task-write/workspace receipts with IDs, title, partial/deleted indicators, `structuredContent.task.id` and workspace steps under `structuredContent.results`. Use receipt `status: "succeeded" | "partial" | "failed" | "unknown"`; never infer success from truncated/malformed output. Keep tool call/result pairs; dedupe identical bulky reads by setting `duplicateOf` to the earlier call ID. Return fresh arrays/objects without mutating input. Preserve existing document/skill/external privacy behavior in `agentMessages.ts`.

- [x] **Step 2b — `historySummary.ts` (parallel).** Deterministically extract visible user request and final answer, falling back to stored `userInput`/`response`; omit tool traces and reasoning. Label role-preserving messages `[Earlier request]` and `[Earlier answer]`, marking each truncated part `[shortened]`. Truncate on Unicode code points so `JSON.stringify(summary).length <= 4000` UTF-16 units including labels, markers and JSON escaping. Assert these labels and the serialized cap in Step 1a. No side effects or AI calls.

- [x] **Step 2c — `agentMessages.ts` orchestration (parallel).** Keep existing sanitation first and apply `compactHistoryTools`. Iterate newest-first turns, skipping `awaiting_user`; drop only old user-only turns with no answer per regression; preserve `preserveNewest` first sanitized proposal unchanged even if oversized. Include whole pairs; accept exactly 60,000 characters; when an eligible turn overflows or would follow `>= 48000` used characters, summarize meaningful text instead of dropping it, still considering older turns. Restore chronological output. Keep max 20-turn query behavior in `conversationTurnService.ts`. Compute exact serialized source chars, included/summarized/dropped turn counts, and call `onMetrics` once.

- [x] **Step 2d — metrics hook (parallel).** In `conversationTurnService.ts`, pass the callback to both `prepareHistory` calls (proposal resolution and normal), logging once per processed turn:

```ts
(metrics) => console.info({ event: "agent_history_metrics", ...metrics });
```

Metric values must be numeric only; `outputChars` is `JSON.stringify(history).length`.

- [x] **Step 2e — live browser behavior (parallel).** Finish harness seed/provider capture and `agent-history-live.spec.ts`: open the seeded conversation, send a prompt, inspect `/__test/requests` for the real prior prompt; edit a turn and verify truncated later content is absent from the next prompt; open an over-budget conversation and verify bounded labeled summary text appears. Keep the fake provider deterministic and the test serial against one replica.

- [x] **Step 2f — document current behavior (parallel).** In `docs/ai/conversation-memory.md`, update the context section with 20 turns/60,000 UTF-16 cap, exact boundary, receipt compaction, deterministic summaries, preserve-newest proposal exception, 48,000 threshold, no persisted summary/AI call, metrics event, interruption uncertainty and privacy rules. Use concise English; remove “No automatic summarization yet”.

- [x] **Step 2g — green focused tests (parallel).** Rerun the backend command from Step 1f and the Playwright command from Step 1f.

## Task 3: Final orchestrator verification

**Files:** none. Use a disposable MongoDB replica and stop the harness afterward.

- [x] **Step 3a — backend regressions.** From `backend/`:

```bash
CHAT_TEST_MONGO_URI="mongodb://127.0.0.1:47039/" pnpm exec vitest run src/modules/chat/__tests__/historyBudget.test.ts src/modules/chat/__tests__/historyToolReceipts.test.ts src/modules/chat/__tests__/historyMetrics.test.ts src/modules/chat/__tests__/conversationHistory.test.ts src/modules/chat/__tests__/chatTurnEdit.test.ts
```

Expected: all focused and regression tests pass. Run backend Vitest and both integration checks from `backend/`:

```bash
pnpm test
ORBIT_MCP_TEST_MONGO_URI="mongodb://127.0.0.1:47039/" pnpm exec vitest run --maxWorkers=2 src/modules/chat/__tests__/conversationService.integration.test.ts
CHAT_TEST_MONGO_URI="mongodb://127.0.0.1:47039/" pnpm run test:chat:integration
```

Run frontend Vitest from `frontend/`:

```bash
pnpm test
```

- [x] **Step 3b — live Playwright.** Start the harness from `backend/` against the disposable replica:

```bash
CHAT_TEST_MONGO_URI="mongodb://127.0.0.1:47039/" pnpm exec tsx test/helpers/agentTaskCreationBrowserHarness.ts
```

Then from `frontend/` run:

```bash
ORBIT_REQUIRE_HISTORY_HARNESS=1 pnpm run test:e2e e2e/agent-history-live.spec.ts
```

Expected: no harness skip; personally observe real prior prompt inclusion, edit truncation and bounded summary. Record exact commands and results for Vitest, integrations and browser flows separately.

- [x] **Step 3c — lint, formatting and builds.** From the repository root:

```bash
(cd backend && pnpm run lint && pnpm run format:check)
(cd frontend && pnpm run lint && pnpm run format:check)
(cd backend && pnpm run build)
(cd frontend && pnpm run build)
git diff --check
```

- [x] **Step 3d — commit the green phase only.** Fix failures and rerun affected checks. Commit only the phase's changes once all required checks pass, including observed Playwright flows.

## Self-review

- [x] Every spec requirement maps to Tasks 1–3 (20-turn cap, exact 60,000 boundary, 48,000 threshold, preserve-newest, receipts, summaries, privacy, metrics, browser).
- [x] No placeholders or unlisted symbols; fixtures/results are concrete and test imports match Task 2 exports.
- [x] `conversationHistory.test.ts` and `chatTurnEdit.test.ts` remain green without weakened assertions.
