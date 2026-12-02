# Progressive A2UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans task-by-task. Subagents require separate user authorization. The original checklist below is historical; implementation completion, accepted contract adjustments and fresh acceptance evidence are tracked in the [completion plan](2026-12-02-a2ui-milestone-4-completion.md) and [verification report](../reviews/2026-12-02-a2ui-milestone-4-verification.md). Do not infer fresh test results from this historical checklist.

**Goal:** Deliver validated UI blocks before turn completion, then apply bounded display updates without losing drafts or replay correctness.

**Architecture:** Replace the in-memory live sequence allocator with a single durable event writer and coherent snapshot cursors. Frame complete validated blocks/revisions into bounded transfers, stage client-side until commit, and preserve one processor per surface. Retain completed-turn authorization for all business actions.

**Tech Stack:** Existing TypeScript/Express/Mongoose, React, A2UI v0.9, existing SSE transport, Vitest and Playwright; no new broker or runtime package.

**Spec:** [Progressive rendering](../specs/2026-11-28-a2ui-progressive-rendering.md). Requires milestone 2. Execute after milestone 3 for dirty-form acceptance coverage; without forms installed, do not claim P6's form scenarios verified.

## Global Constraints

- Preserve shared business commands, receipt authority and completed-source-turn action authorization.
- Keep pnpm@11.21.0, A2UI v0.9 and @a2ui/react and @a2ui/web_core 0.15.0; no dependency upgrades.
- Keep existing 300-second streaming deadline, run quotas and single-active-backend deployment; do not add Redis or another transport.
- Every SSE payload is at most 16 KiB; at most 20,000 events per turn and 4 MiB cumulative encoded reply-transfer data.
- Block reply limits remain 16 blocks, 8 surfaces, 512 KiB stored/public reply and 64 KiB aggregate text; per-surface limits remain unchanged.
- At most one active transfer per turn, 32 chunks per transfer, 6 KiB decoded bytes per chunk and 160 KiB decoded bytes per transfer; at most 16 revisions per surface.
- Client-owned form values, baselines, dirty flags, action state and uncertain requests are never overwritten by server display patches.

## Preparation and module boundaries

- [ ] Review the spec and existing streaming lifecycle/recovery tests, block builder/checkpoints, form sessions, source-turn action checks and A2uiHost. Use the worktree skill at execution time and preserve unrelated changes.
- [ ] Start a disposable loopback replica set via ORBIT_MCP_TEST_MONGO_URI. Read actual repository limits and use the existing `_setChatStreamLimitsForTest` for boundary tests, resetting it after every case.
- [ ] Keep stages P-A and P-B separately reviewable: finish tasks 1–4 and validate early block delivery before implementing surface updates in task 5. Rollout flags start false.

New units:

| Module                                                      | Responsibility                                                                                  |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `backend/services/durableChatEventWriter.ts`                | Single per-run event queue, text coalescing, backpressure and durable-before-publish sequencing |
| `backend/services/replyTransferService.ts`                  | Validated UTF-8 framing, digest, cumulative budgets and durable block revision commit           |
| `backend/validations/replyTransferValidation.ts`            | Strict bounded event/commit metadata                                                            |
| `backend/services/replySurfaceUpdateService.ts`             | Full candidate construction/validation and immutable interaction bindings                       |
| `frontend/src/features/tasks/hooks/replyTransferReducer.ts` | Bounded chunk staging, commit/digest validation, duplicate handling and resync                  |
| `frontend/src/shared/A2UI/surfaceUpdate.ts`                 | Validate complete server baseline and compute presentation-only A2UI diffs                      |

## Task 1: Centralize durable event publication

**Files:** Create writer above and `backend/services/test/durableChatEventWriter.test.ts`; modify `backend/services/chatRunService.ts`, `chatStreamBus.ts`, `chatRunRecoveryService.ts`, `backend/repositories/chatStreamRepository.ts`, `backend/models/ChatTurn.ts`, `backend/types/IChatTurn.ts`, `IChatStream.ts`, relevant controllers/finalization/cancellation callers; extend streaming lifecycle/recovery integration tests.

**Interfaces:**

```ts
type DurableChatEventWriter = {
  enqueueText(messageId: string, text: string): Promise<void>;
  emit(event: ChatEventInput): Promise<ChatStreamEvent[]>;
  flush(): Promise<void>;
};
createDurableChatEventWriter(turnId: string, executionToken: string): DurableChatEventWriter;
// repository serializes all writers through the existing execution-token lease.
appendBatch(turnId: string, executionToken: string, events: ChatEventInput[]): Promise<ChatStreamEvent[]>;
// bus no longer assigns sequence numbers
publishCommitted(events: ChatStreamEvent[], snapshot: TurnSnapshot): void;
```

- [ ] Write a failure test: reject the database batch and assert the bus published zero events; then accept a batch and compare exact persisted/published seq/payloads. Test concurrent emit callers, pending text at finalization, stopping, stale lease, rollback and queue overflow/backpressure.

```ts
const publish = vi.spyOn(chatStreamBus, "publishCommitted");
vi.spyOn(chatStreamRepository, "appendBatch").mockRejectedValueOnce(
  new Error("database unavailable"),
);
const writer = createDurableChatEventWriter(turnId, executionToken);
await expect(
  writer.emit({
    type: "tool.started",
    payload: { toolCallId: "call1", label: "Reading tasks" },
  }),
).rejects.toThrow();
expect(publish).not.toHaveBeenCalled();
```

Use fixed turnId/executionToken in the test and fake timers for the 100ms batch flush; add no real sleep loops.

- [ ] Run `pnpm exec vitest run services/test/durableChatEventWriter.test.ts services/test/chatStreamingLifecycle.integration.test.ts services/test/chatRunRecovery.integration.test.ts`; verify new red cases with actual DB suites running.
- [ ] Implement repository appendBatch with one transaction/sequence allocator and payload/count limits for all event types. Persist snapshot effects before publishing; add snapshotEventSeq defaulting to historical lastEventSeq. Refactor the bus into committed cache/broadcast only. Remove duplicate final insertMany/catch paths and direct live seq mutation from cancel/finalization/notification paths.
- [ ] Implement coalescing/queue backpressure, await structural commits, and flush text before tool/checkpoint/finish. enqueueText resolves when accepted into the queue and waits only for capacity, without a per-token transaction delay. Split oversized text/reasoning at code-point boundaries using the actual JSON payload size; test emoji, quotes, newlines and escaped control characters. Serialize flush/finalization so no late delta is published after terminal state. Keep push notification after commit, independently best-effort.
- [ ] Prove existing no-progressive chat/tool/cancel/restart behavior and quotas with flags false. Add compact resultRef handling for an oversized legacy plain-text result and test that the ordinary result hydrates without a reply parser. Run focused tests and `repositories/test/chatStreamRepository.integration.test.ts`; commit `refactor: persist chat events before live publication` after review.

## Task 2: Frame and commit bounded block revisions

**Files:** Create transfer service/validation modules, `backend/services/test/replyTransfer.test.ts`, `backend/services/test/replyTransfer.integration.test.ts`; extend IChatStream/reply types, stored turn metadata and repository snapshot handling.

**Interfaces:**

```ts
// ReplyPart and ReplyCommit: exact fields in spec.
encodeReplyTransfer(block: PublicReplyBlock, blockIndex: number, baseRevision: number, revision: number): { parts: ReplyPart[]; commit: ReplyCommit };
replyTransferService.commitBlock(turnId: string, executionToken: string, sourceId: string, block: StoredReplyBlock): Promise<{ blockId: string; revision: number }>;
```

Store per-block `revision` as an optional additive property in stored/public block validators, defaulting to 1 for pre-progressive data. Create `replyTransfers` server metadata containing transfer id/base/revision/sourceId and cumulative bytes. Source IDs allow replay acknowledgment without another transfer. Public snapshot includes canonical reply revisions; clients never reconstruct authority from raw stored metadata.

- [ ] Add a Unicode-heavy 100 KiB block test, serialize every emitted payload and assert the 16 KiB ceiling; verify chunk reconstruction/digest. Add counts/size/budget, duplicate/conflicting metadata, wrong revision, unknown catalog and missing root cases.

```ts
const transfer = encodeReplyTransfer(largeValidBlock, 0, 0, 1);
for (const part of transfer.parts) {
  expect(Buffer.byteLength(JSON.stringify(part), "utf8")).toBeLessThanOrEqual(
    16 * 1024,
  );
}
const decoded = Buffer.concat(
  transfer.parts.map((p) => Buffer.from(p.data, "base64")),
);
expect(decoded.length).toBe(transfer.commit.byteLength);
expect(createHash("sha256").update(decoded).digest("hex")).toBe(
  transfer.commit.sha256,
);
```

Use the block fixture from milestone 2 and expand only verified display/table text within its surface limits for `largeValidBlock`; imports come from node:crypto and the transfer service.

- [ ] Run `pnpm exec vitest run services/test/replyTransfer.test.ts services/test/replyTransfer.integration.test.ts`; observe red before implementing.
- [ ] Implement byte framing and strict validation. Persist chunk events through the sole writer; keep snapshotEventSeq at the preceding coherent snapshot during partial transfer. Atomically commit block revision, emission acknowledgment, snapshot cursor and transfer-commit event. Flush preceding text and hold following events until this transfer completes or aborts.
- [ ] Test GET snapshot mid-transfer returns the safe cursor; replay includes all parts, and restart cannot turn uncommitted parts into history. Preserve previous revisions on failed transfer and fail without broadcasting if DB commit fails. Rerun tests; commit `feat: transfer durable validated reply blocks over SSE`.

## Task 3: Stage and hydrate progressive replies on the client

**Files:** Create replyTransferReducer above and `frontend/src/features/tasks/hooks/test/replyTransferReducer.test.ts`; modify `chatStreamReducer.ts`, shared stream/reply types, snapshot hydration service and `ReplyBlocks.tsx`.

**Interfaces:**

```ts
type ReplyTransferState = {
  reply: PublicReply;
  staged: StagedReplyTransfer | null;
  lastEventSeq: number;
  needsResync: boolean;
};
// StagedReplyTransfer contains the spec metadata and at most 32 bounded byte chunks.
reduceReplyPart(state: ReplyTransferState, seq: number, part: ReplyPart): ReplyTransferState;
commitReplyTransfer(state: ReplyTransferState, seq: number, commit: ReplyCommit): Promise<ReplyTransferState>;
```

Digest verification uses Web Crypto SHA-256. Serialize async commit handling per turn; do not allow a later event to overtake digest verification. Unauthenticated/malformed stream envelopes never allocate unbounded buffers.

- [ ] Write tests with fixed encoded fixture events: a part alone exposes no UI; a full valid commit adds one block; duplicate seq/chunks do not duplicate content; bad digest/baseRevision causes needsResync and preserves the valid prefix. Reload from a snapshot cursor before the transfer must reconstruct the same block as uninterrupted delivery.
- [ ] Run `pnpm exec vitest run src/features/tasks/hooks/test/replyTransferReducer.test.ts src/features/tasks/hooks/test/chatStreamReducer.test.ts`; observe new red behavior.
- [ ] Implement bounded staging, full block validation and per-turn event queue. Wire resync to existing authenticated snapshot fetch with session guards. Use source messageId to remove/replace provisional assistant.delta text when its committed text block arrives. Final resultRef/snapshot is authoritative and must replace, not append, existing blocks.
- [ ] Render loading/ready/interrupted metadata separately from turn status. Keep submit disabled until completed source turn; do not misattribute query results or pending clicks as committed writes. Clear stage buffers on session switch/cancel/error. Test old plain chat, v1 action and proposal reducer cases; commit `feat: assemble progressive reply blocks with safe replay`.

## Task 4: Enable P-A complete-block emission and verify timing

**Files:** Modify `backend/services/replyBuilder.ts`, `agentService.ts`, `conversationTurnService.ts`, config/capability/skill guidance; extend `backend/services/test/agentUiRuntime.test.ts`, `backend/services/test/chatStreamingHttp.integration.test.ts`; extend the local provider fixture from block-message plan.

- [ ] Add a mocked-provider/SSE integration test that emits a readonly block then waits at a deterministic test barrier before final text. Assert its committed event arrives while source status is processing and action execution remains rejected. Release the barrier and verify final reply uses identical block/surface IDs.
- [ ] Run `pnpm exec vitest run services/test/agentUiRuntime.test.ts services/test/chatStreamingHttp.integration.test.ts services/test/replyPersistence.integration.test.ts`; confirm the timing test fails before integration.
- [ ] Add default-off A2UI_PROGRESSIVE_ENABLED requiring the block flag. Route the block builder's checkpoint through commitBlock rather than independently saving reply plus separately emitting it. The writer transaction is the authoritative emission checkpoint; tool acknowledgments/messages and source map must join that commit. Keep terminal-only delivery when flag off and never publish unvalidated candidates.
- [ ] Extend local fixture provider's barrier/status endpoints so browser tests can observe real early UI without arbitrary sleeps. Repeat integration tests and review P1–P5/P8 before enabling P-B work. Commit `feat: deliver complete UI blocks before reply completion`.

## Task 5: Add coherent surface updates and persistent processors

**Files:** Create replySurfaceUpdateService, `backend/services/test/replySurfaceUpdate.test.ts`, `frontend/src/shared/A2UI/surfaceUpdate.ts`, `frontend/src/shared/A2UI/test/surfaceUpdate.test.tsx`; modify A2uiHost, CatalogRegistry, reply validators/builder, agent UI tool/skill config and form-session adapter.

**Interfaces:**

```ts
type SurfaceUpdateInput = {
  surfaceId: string; baseRevision: number;
  components?: PresentationUiNode[];
  displayData?: Record<string, DisplayDataValue>;
};
replySurfaceUpdateService.prepare(current: StoredReplyBlock, input: SurfaceUpdateInput): StoredReplyBlock;
createSurfaceUpdate(previous: SurfacePayload, next: SurfacePayload): Record<string, unknown>[];
```

prepare only accepts UI blocks, keeps immutable interaction state and validates the whole candidate. createSurfaceUpdate returns changed presentation upserts and /display key operations only; candidate validation happens before touching the live processor.

- [ ] Write red tests for allowed Text/Stat/Table display updates and adding connected presentation nodes, plus rejected orphan graphs, form/action changes, root data replacement, stale revisions, repeated toolCallId and revision/budget overflow.
- [ ] Add a frontend test using a real installed MessageProcessor: type a dirty field, set its selection/focus, apply display update, assert processor and input node identity, form value, baseline and pending request remain unchanged. Test invalid updates retain previous baseline; application exceptions quarantine safely.

```tsx
await user.type(screen.getByLabelText("Task title"), " draft");
const input = screen.getByLabelText("Task title");
input.focus();
rerender(
  <ProgressiveSurfaceHarness revision={2} displayTitle="Updated statistics" />,
);
expect(screen.getByLabelText("Task title")).toBe(input);
expect(input).toHaveFocus();
expect(input).toHaveValue("Original draft");
```

Define the test-local ProgressiveSurfaceHarness with the compiled form fixture, form session and A2uiHost; revision 2 changes only a display Text. Its initial title is `Original`, so the appended value is deterministic.

- [ ] Run `pnpm exec vitest run services/test/replySurfaceUpdate.test.ts` in backend and `pnpm exec vitest run src/shared/A2UI/test/surfaceUpdate.test.tsx src/features/tasks/hooks/A2UI/test/useUiForm.test.tsx` in frontend; observe red cases.
- [ ] Implement server candidate upserts with full graph/binding validation and immutable IDs/interaction/form definitions. Expose update_reply_surface only under A2UI_SURFACE_UPDATES_ENABLED plus all existing gates. Commit via the same transfer service/source ID acknowledgment, with no side effects and existing tool budgets.
- [ ] Refactor A2uiHost/CatalogRegistry to retain processor by session/turn/surface/catalog identity; validate complete candidate in a disposable shadow processor, compute allowed diff, dispose shadow and apply one batch to live processor. Keep action/form patches local and independent. For rare apply exceptions quarantine instead of recreating from half-applied state; explicit resync may remount with dirty-session reapplication.
- [ ] Rerun unit tests, all catalog fixtures and form session tests; commit `feat: update A2UI presentation without resetting interaction state`.

## Task 6: Live failure, restart, latency and regression verification

**Files:** Extend `backend/scripts/reply-provider-fixture.ts` and disposable seed launcher; create `frontend/e2e/progressive-ui-live.spec.ts`, `frontend/playwright.progressive.config.ts`; extend backend SSE/recovery tests and engineering operations docs.

- [ ] Extend the seed launcher with guarded `resume` mode using its existing `/tmp/orbit_ui_action_live_seed.json` dbName and ORBIT_MCP_TEST_MONGO_URI. Require the original generated `orbit_ui_actions_test_` prefix and loopback URI; resume does not reseed or drop data before recovery. Call production `recoverInterruptedRuns` before accepting connections. Normal serve/resume termination cleans up that generated database; a test SIGKILL simulates abrupt loss and intentionally leaves it for resume. Keep fixture-provider process independent so it can report/hold scripted generation across backend restarts.
- [ ] Add deterministic fixture scenarios: one complete early block followed by a barrier; a large Unicode UI; a second valid display revision; a DB/lease failure injected only inside backend integration tests; partial transfer then abrupt backend stop. No production fault-injection route is added.
- [ ] Configure live Playwright testMatch `progressive-ui-live.spec.ts`, fresh frontend and VITE_SERVER_URL=http://127.0.0.1:4011. Capture actual SSE frames and timestamps; assert first visible ready UI precedes turn.finished, not merely a skeleton. Release barriers within 5 seconds to remain inside existing agent budgets.
- [ ] Exercise real streaming/actions: reconnect after a chunk; reload mid-transfer; restart backend and recover durable prefix; cancel after first UI; dirty Input/Select/Slider through display update; successful completed-turn submit; flags off and large terminal resultRef. Do not intercept chat/SSE/action/task endpoints to manufacture success. Offline browser tests are supplementary to real reconnect/restart runs.
- [ ] Verify every observed payload <=16 KiB, no duplicate IDs/seq, bounded transfer memory, coherent snapshot cursor and no task writes during generation/failed turns. Query real task/stat outcomes after authorized clicks. Test default flags preserve ordinary chat/tools/proposals and quotas.
- [ ] Run the commands below, record P1–P9 evidence including observed timing and skipped paths, update docs and commit after checks pass. Use measured local timing only; do not promise a latency target before benchmarking.

### Exact harness and delivery commands

Terminal 1 from backend: `pnpm exec tsx scripts/reply-provider-fixture.ts serve` (loopback provider fixture port 4012).

Terminal 2 from backend, guarded test URI exported:

```bash
ORBIT_REPLY_PROVIDER_FIXTURE=true CHAT_BLOCK_MESSAGES_ENABLED=true A2UI_FORMS_ENABLED=true A2UI_PROGRESSIVE_ENABLED=true A2UI_SURFACE_UPDATES_ENABLED=true pnpm exec tsx scripts/seed-interactive-action-test.ts serve
```

After the abrupt-loss scenario, replace `serve` with `resume` using the same exported URI/metadata. Never point resume at a real application database. Frontend: `pnpm exec playwright test --config playwright.progressive.config.ts`. Stop both fixtures after verification; confirm disposable database cleanup.

Full backend checks: `pnpm test`, `pnpm run lint`, `pnpm run format:check`, `pnpm run build`. Full frontend checks: `pnpm test`, the live command above, `pnpm exec playwright test e2e/chat-streaming.spec.ts e2e/ui-composition.spec.ts e2e/task-proposals.spec.ts`, `pnpm run lint`, `pnpm run format:check`, `pnpm run build`.

| Acceptance | Tasks/evidence                                  |
| ---------- | ----------------------------------------------- |
| P1         | 3, 4, 6 observed UI-before-finish barrier       |
| P2         | 2, 3, 6 serialized payload/digest tests         |
| P3         | 1, 2, 6 transaction/lease/restart               |
| P4         | 2, 3, 6 safe cursor and partial-transfer reload |
| P5         | 1, 3, 4, 6 cancellation/source permission       |
| P6         | 5, 6 actual processor/focus/form tests          |
| P7         | 2, 3, 5 validation/quarantine                   |
| P8         | 1, 2, 3, 6 snapshot/history/resultRef           |
| P9         | 1, 4, 5, 6 ordinary chat/limits/flags           |

Missing replica-set, provider-fixture or personally observed browser evidence leaves verification incomplete; passing reducer tests alone is insufficient.
