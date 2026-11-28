# Block-based Assistant Messages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement task-by-task. Subagents require separate user authorization. Checkboxes record pending plan verification; concurrent implementation changes were observed during documentation and must be reconciled, not overwritten or assumed complete.

**Goal:** Persist and render ordered text and multiple UI blocks in one assistant reply, with compatible action/proposal behavior.

**Architecture:** Introduce a canonical versioned reply and pure legacy/public projection adapters. Add emit-and-continue authoring with lease-guarded checkpoints; render through existing domain adapters. Use a compact terminal result reference followed by normal snapshot hydration, without early UI events.

**Tech Stack:** Existing TypeScript/Express/Mongoose/Zod, React/TanStack Query, A2UI v0.9, Vitest and Playwright.

**Spec:** [Block messages](../specs/2026-11-28-a2ui-block-messages.md). Prerequisite: milestone 1 implementation, already present at preparation time.

## Global Constraints

- A2UI remains an adapter to shared application services; presentation never grants business permission.
- Keep pnpm@11.21.0, A2UI v0.9 and @a2ui/react and @a2ui/web_core 0.15.0; no dependency upgrades.
- Preserve existing task actions, Task Proposal transactions, ownership checks, tool budgets and clarification policy.
- Shared frontend modules never import features or app modules.
- At most 16 blocks, 8 surfaces and one Task Proposal per reply; at most 512 KiB serialized stored reply and 64 KiB aggregate UTF-8 text.
- Per-surface limits remain 128 KiB, 100 nodes, depth 10 and 16 A2UI messages; interactive surfaces retain at most 10 actions.

## Preparation and interfaces

- [ ] Review the spec, workflow, architecture and UI/UX guides; preserve worktree changes. Use the worktree skill when beginning implementation.
- [ ] Confirm current milestone 1 tests with `pnpm exec vitest run services/test/uiAction.test.ts services/test/interactiveUi.test.ts` from backend and `pnpm exec vitest run src/shared/A2UI/test/interactiveProtocol.test.tsx` from frontend. These paths exist in the preparation baseline.
- [ ] Use disposable loopback MongoDB replica-set tests with `ORBIT_MCP_TEST_MONGO_URI`; missing DB tests must be reported as skipped/incomplete.

Contract units created by this plan:

```ts
// backend/types/IReplyBlock.ts and frontend/src/shared/types/replyBlocks.ts
// StoredReply, StoredReplyBlock, PublicReply, PublicReplyBlock: exact unions in spec.
parseStoredReply(input: unknown): StoredReply;
adaptLegacyReply(turn: ChatTurn): StoredReply;
projectReply(reply: StoredReply, proposals: ReadonlyMap<string, ProposalView>): PublicReply;
findReplySurface(turn: ChatTurn, surfaceId: string): StoredUiSurface | undefined;
// backend/services/replyBuilder.ts: explicit builder per turn
appendText(text: string, sourceId: string): StoredReply;
appendSurface(surface: StoredUiSurface, toolCallId: string, proposalId?: string): StoredReply;
appendProposal(proposalId: string, fallbackText: string, sourceId: string): StoredReply;
// frontend service hydration
hydrateReply(turnId: string, conversationId: string, sessionRevision: number): Promise<PublicReply>;
```

## Task 1: Define reply validation and legacy projection

**Files:** Create `backend/types/IReplyBlock.ts`, `backend/validations/replyValidation.ts`, `backend/services/replyPresentationService.ts`, `frontend/src/shared/types/replyBlocks.ts`, `frontend/src/shared/services/replyValidation.ts`, `frontend/src/test/fixtures/reply-blocks-v1.json`; modify `backend/types/IChatTurn.ts`, `backend/models/ChatTurn.ts`, `backend/types/IChatStream.ts`, `frontend/src/shared/types/domain.ts`; test `backend/validations/test/replyValidation.test.ts`, `backend/services/test/replyPresentation.test.ts`.

- [ ] Write red tests for canonical text/UI ordering, duplicate block/surface IDs, two proposals, limits including multibyte UTF-8, and invalid stored catalog. Use existing surface fixtures to construct a complete shared fixture; fixed IDs make reload comparisons exact.

```ts
import { parseStoredReply } from "../../validations/replyValidation.js";
it("rejects duplicate acknowledged block IDs", () => {
  const text = { id: "b1", kind: "text", text: "Overview" };
  expect(() =>
    parseStoredReply({ version: 1, blocks: [text, text] }),
  ).toThrow();
});
```

- [ ] Run `pnpm exec vitest run validations/test/replyValidation.test.ts services/test/replyPresentation.test.ts`; confirm missing-contract failure.
- [ ] Implement strict unions, optional stored/public reply fields and reusable presentation dispatch. UI blocks require fallbackText and at least surface or proposalId. Keep legacy UI validators strict; call existing domain presenters per UI block, including the surface-less legacy proposal path when composition is disabled. The backend legacy adapter generates deterministic block IDs and preserves surface/action identity. Reject malformed canonical replies without falling through to legacy actions.
- [ ] Implement fallback text concatenation and unsupported-version fallback. Missing proposal lookup affects only its own block. Add tests for plain text, composition, interactive and composed/legacy proposal records, plus old-client plain-text projections without an executable singular surface.
- [ ] Rerun focused tests and existing `services/test/uiPresentation.test.ts`; commit `feat: define versioned assistant reply blocks` after review.

## Task 2: Persist checkpoints, final replies and multi-surface action lookup

**Files:** Modify `backend/repositories/chatTurnRepository.ts`, `backend/services/conversationTurnService.ts`, `backend/services/conversationService.ts`, `backend/utils/conversationView.ts`, `backend/services/A2UI/uiActionService.ts`, `backend/repositories/chatStreamRepository.ts`; create `backend/services/test/replyPersistence.integration.test.ts`; extend `backend/services/test/uiAction.integration.test.ts`.

- [ ] Add replica-set tests persisting a text/two-surface reply, reading it through history and turn snapshot and clicking the second binding. Include wrong block/surface and foreign-user cases. Assert interrupted finalization retains the valid prefix but action execution remains blocked.
- [ ] Run `pnpm exec vitest run services/test/replyPersistence.integration.test.ts services/test/uiAction.integration.test.ts` with the disposable URI; require actual failures before implementation, not a skipped suite.
- [ ] Extend execution-token-guarded checkpoints/finalization to store reply and its emission source map alongside messages atomically. Add `replyEmissions: Record<string, string>` to server-owned turn state, mapping source/toolCall IDs to block IDs; never expose it as model authority.

```ts
// Inside an existing lease-guarded update, set these together:
const checkpointData = { messages, reply, replyEmissions };
// Repeated sourceId resolves the existing block ID; it cannot append again.
```

- [ ] Route all public result/history/snapshot projection through the canonical presenter. Rehydrate proposal data from the existing proposal store. Replace direct singular action lookup with `findReplySurface`, restricted to the owned turn, and retain singular lookup only for records without reply.
- [ ] Test receipt-backed outcome attribution across both surfaces, checkpoint replay, missing proposals and terminal source-state checks. Rerun focused tests and conversation persistence regressions; commit `feat: persist block replies and resolve their action surfaces`.

## Task 3: Add emit-and-continue authoring without weakening policy

**Files:** Create `backend/services/replyBuilder.ts`, `backend/services/test/replyBuilder.test.ts`; modify `backend/services/agentUiService.ts`, `backend/services/agentService.ts`, `backend/services/conversationTurnService.ts`, `backend/skills/content/ui-composition/SKILL.md`, manifest, `backend/config/A2UI/composition.ts`; extend `backend/services/test/agentUiRuntime.test.ts`, `agentUiCapability.test.ts`.

- [ ] Write a builder test retaining source identity and rejecting overflow without mutating prior reply. Add a mocked-provider test emitting text, readonly UI, text, interactive UI and final text across rounds; assert no task writes and correct call/skill accounting.

```ts
const builder = createReplyBuilder({ version: 1, blocks: [] }, {});
const first = builder.appendText("Overview", "round-1-content");
builder.appendText("Overview", "round-1-content");
expect(first.blocks).toHaveLength(1);
expect(builder.reply.blocks).toHaveLength(1);
```

Define `createReplyBuilder(reply: StoredReply, emissions: Record<string, string>)` in replyBuilder.ts returning appendText, appendSurface, appendProposal and readonly `reply`/`emissions` getters; it validates candidates before replacing its state. appendSurface derives fallbackText from the stored surface, and appendProposal stores only its verified proposal reference/fallback.

- [ ] Run `pnpm exec vitest run services/test/replyBuilder.test.ts services/test/agentUiRuntime.test.ts services/test/agentUiCapability.test.ts`; identify the new red cases.
- [ ] Implement `emit_reply_block` strict union and per-kind gates; only prepared interactive surfaces enter the builder. Extend the checkpoint callback to include reply/emissions while preserving previous checkpoint consumers. Save assistant/tool acknowledgment and reply together before continuing.
- [ ] Flush assistant content once before tools and once at final completion, keyed by model round/message identity. Adapt old terminal tools to final blocks once; keep grill_user and propose_tasks terminal. Explicit proposal turns/continuations cannot use generic emission to gain interactive actions. Exceeding block limits returns validation errors with unchanged prefix and respects existing final summary round.
- [ ] Add default-off `CHAT_BLOCK_MESSAGES_ENABLED`, `blockMessages` capability and code-owned authoring guidance. Rerun builder/runtime/policy tests; commit `feat: author multiple reply blocks in the agent loop`.

## Task 4: Hydrate terminal replies through bounded references

**Files:** Modify `backend/types/IChatStream.ts`, `backend/repositories/chatStreamRepository.ts`, `backend/services/chatRunService.ts`, `frontend/src/shared/types/chatStream.ts`, `frontend/src/shared/services/chatStreamService.ts`, `frontend/src/features/tasks/hooks/chatStreamReducer.ts`, `useConversationSession.ts`; create `frontend/src/shared/services/replyService.ts`; tests `backend/services/test/replyTerminal.test.ts`, `frontend/src/shared/services/test/replyService.test.ts`, existing reducer tests.

- [ ] Write a >16 KiB reply terminal test and assert no full reply appears in the event. Add client tests for one authenticated snapshot fetch per turn/session, retry on fetch failure and ignoring an old-account response.

```ts
const payload = terminalReplyNotification(turn, publicReply);
expect(Buffer.byteLength(JSON.stringify(payload), "utf8")).toBeLessThanOrEqual(
  16 * 1024,
);
expect(payload.resultRef).toEqual({ turnId: turn._id, replyVersion: 1 });
expect(payload.result).not.toHaveProperty("reply");
```

Create `terminalReplyNotification(turn: ChatTurn, reply: PublicReply)` in `backend/services/replyPresentationService.ts`; it produces the existing terminal status/result shape plus resultRef, with at most 2 KiB fallback summary.

- [ ] Run `pnpm exec vitest run services/test/replyTerminal.test.ts` in backend and `pnpm exec vitest run src/shared/services/test/replyService.test.ts src/features/tasks/hooks/test/chatStreamReducer.test.ts` in frontend; verify red cases.
- [ ] Implement reference notification, snapshot result compilation and frontend `hydrateReply` using existing authenticated stream/HTTP session handling. The reducer replaces terminal presentation by turn identity, keeps safe text on failure and exposes retry; it must not append a second bot message or enable stale controls.
- [ ] Rerun tests plus `backend/services/test/chatStreamingHttp.integration.test.ts`; commit `feat: hydrate large block replies from terminal snapshots`.

## Task 5: Render independent blocks and preserve draft sessions

**Files:** Create `frontend/src/features/tasks/components/chat/ReplyBlocks.tsx`, `frontend/src/features/tasks/components/test/ReplyBlocks.test.tsx`; modify `ChatField.jsx`, `A2UI/UiSurfaceMessage.tsx`, `frontend/src/features/agent/AgentSessionProvider.tsx`, `agentSessionContext.ts`, `useAgentNavigation.ts` and related tests; localize fallback/retry labels.

- [ ] Write tests rendering the shared fixture with text/UI/text/UI/text, preserving order after a React rerender. Break one catalog and ensure only that block falls back. Verify InteractionCard does not duplicate its question and a single proposal remains editable.

```tsx
render(
  <ReplyBlocks
    reply={fixture.reply}
    turnId={fixture.turnId}
    conversationId={fixture.conversationId}
    disabled={false}
  />,
);
expect(screen.getByText("Overview")).toBeVisible();
expect(
  screen.getByRole("button", { name: "Complete second task" }),
).toBeVisible();
expect(screen.getByText("Closing note")).toBeVisible();
```

Give ReplyBlocks these exact props plus optional `onDirtyChange(id, dirty)` and `uiActionOutcomes`; its UI delegation passes block-specific actionBindings/proposal to the existing adapters. Extend the fixture with these test labels.

- [ ] Run `pnpm exec vitest run src/features/tasks/components/test/ReplyBlocks.test.tsx src/features/agent/test/AgentSessionProvider.test.tsx`; observe missing behavior.
- [ ] Implement stable block keys and per-block boundaries; canonical reply suppresses legacy branches. Delegate surface-less proposal blocks to the existing TaskProposalMessage with their proposal/a2ui envelope, preserving operation when composition is disabled. Preserve proposal session IDs and action surface identity on popup/full-page handoff. Aggregate dirty checks across blocks without introducing shared-to-feature imports.
- [ ] Test account switch, two distinct actions, uncertain retries, legacy adaptation and lost snapshot fetch. Rerun focused tests plus ChatField and navigation tests; commit `feat: render ordered text and UI reply blocks`.

## Task 6: Live browser verification and documentation

**Files:** Extend `backend/scripts/seed-interactive-action-test.ts` with tagged block fixtures and metadata; create `backend/scripts/reply-provider-fixture.ts`, `frontend/e2e/reply-blocks-live.spec.ts`, `frontend/playwright.blocks.config.ts`; update engineering chat/A2UI guides and roadmap status after implementation.

- [ ] Extend the existing disposable seed's serve command to seed a two-surface reply, a legacy reply, a composed proposal and a >16 KiB reply under unique conversations. Reuse its cleanup and normal login; add no production test routes.
- [ ] Create `reply-provider-fixture.ts serve`, an isolated loopback HTTP server on port 4012 implementing `/v1/chat/completions` in normal JSON and streamed OpenAI-compatible SSE forms. Script three rounds: load_skill with `{ skillId: "ui-composition" }`, emit_reply_block with a valid readonly fixture, and final text. Give responses stable toolCall IDs and finish_reason values matching the requested stream mode. Test-only `/fixtures/reset`, `/fixtures/status` and `/fixtures/release` select a scenario, report the reached round and release a held final round; these endpoints exist only on the fixture process, never the application backend. Store no user task contents or real credentials in logs.
- [ ] With `ORBIT_REPLY_PROVIDER_FIXTURE=true`, have the seed launcher set AI_BASE_URL=http://127.0.0.1:4012/v1, AI_API_KEY=orbit-local-fixture-only and AI_MODEL_NAME=orbit-local-fixture before importing the application. This test-only branch must override any inherited real provider configuration. Run the real chat endpoint against this fixture to test tool emission and large terminal hydration without an external model. The progressive plan extends this existing harness, so block implementation has no forward dependency on milestone 4.
- [ ] Create Playwright config by copying the existing live interactive config, changing testMatch to `reply-blocks-live.spec.ts` and keeping a fresh frontend with `VITE_SERVER_URL=http://127.0.0.1:4011`. Test real reads/actions without intercepting business endpoints.
- [ ] Write failing browser tests, then exercise: ordered reload/pagination; click second-surface task; one malformed block fallback; proposal save/confirm; large terminal resultRef hydration/retry; keyboard/mobile and popup/full-page handoff. Inspect real task/stat state for mutations and inspect actual SSE terminal payload length.
- [ ] Run the complete delivery checks below, update docs with reply contract/flag and record B1–B9 coverage. Commit only after personally observed live browser outcomes and required checks pass.

### Verification commands and coverage

Backend, disposable replica-set URI exported: `pnpm test`, `pnpm run lint`, `pnpm run format:check`, `pnpm run build`.

Provider fixture from backend in its own terminal: `pnpm exec tsx scripts/reply-provider-fixture.ts serve`. Live seed from backend: `ORBIT_REPLY_PROVIDER_FIXTURE=true CHAT_BLOCK_MESSAGES_ENABLED=true pnpm exec tsx scripts/seed-interactive-action-test.ts serve`. Frontend: `pnpm test`, `pnpm exec playwright test --config playwright.blocks.config.ts`, `pnpm exec playwright test e2e/ui-composition.spec.ts e2e/task-proposals.spec.ts`, `pnpm run lint`, `pnpm run format:check`, `pnpm run build`. Stop both fixtures and confirm generated database cleanup; no real credentials or provider are required.

| Acceptance | Tasks         |
| ---------- | ------------- |
| B1, B2     | 1, 2, 4, 5, 6 |
| B3, B8     | 2, 3, 5, 6    |
| B4, B9     | 1, 3, 4       |
| B5, B6     | 1, 2, 5, 6    |
| B7         | 4, 6          |

Report missing DB/provider/browser infrastructure as incomplete verification. This plan does not execute forms or progressive rendering.
