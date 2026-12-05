# A3 Compact Clarification & Explicit Composer Modes — Evaluation and Review

**Date:** 2026-12-05
**Branch:** `feat/general-agent-a3`
**Spec:** [Approved Spec A](../specs/2026-12-03-general-agent-conversation-design.md) (`A13`, `A16`, `A17`, preserving `A07`–`A12`)
**Plan:** [A3 Compact Clarification Implementation Plan](../plans/2026-12-04-general-agent-a3-implementation.md)
**Provider Evidence:** [2026-12-04-agent-a3-provider-evidence.json](2026-12-04-agent-a3-provider-evidence.json)

## 1. Delivered Scope

- **Backend Characterization (`conversationService.integration.test.ts`, `chatStreamingHttp.integration.test.ts`)**: Added integration cases proving ordinary-text supersession (study duration -> Docker), ordinary `"Six weeks"` supersession vs explicit `selection.customAnswer` `"Six weeks"`, one-click option answer + replay, legacy `confirmation` supersession without approval, stale `409 AI_0010`, foreign-user `404`, failed attachment rollback, and concurrent two-tab submission on both legacy `/api/ai/chat-mcp` and SSE streaming `/api/ai/conversations/:id/turns` with zero backend production changes.
- **Hook Binding & Recovery (`frontend/src/features/tasks/hooks/useConversationChat.ts`)**: Added local `QuestionReplyBinding` (`conversationId`, `interactionId`, `sessionRevision`), `replyToQuestion`, `newMessage`, `replyToInteractionId`, and `questionChanged` notice state without modifying `ChatPayload`. Added `expectedInteractionId` checks on `answer`, `409 AI_0010` conflict recovery (preserving draft, clearing optimistic/pending state, refreshing conversation, surfacing `questionChangedKeepDraft`), admission-gated local supersession cancellation, `displayMessages` deduplication by `turnId` / `interaction.id` against active `streamingMessage`, and `confirmDiscard({ includeComposerDraft: false })` on option/suggestion clicks.
- **Compact Clarification UI & Shared Composer (`CompactClarification.tsx`, `InteractionCard.jsx`, `ChatField.jsx`, `en/vi/agent.json`)**: Rendered pending clarifications inline as normal assistant copy plus wrapped `>= 44×44px` native `<button type="button">` option pills (`aria-describedby` descriptions) and an optional `Reply to this question` control. Removed radios and secondary form submit buttons for clarifications while keeping legacy `confirmation` docked with explicit `Confirm`/`Cancel` and Ask-only approval. Kept the normal composer always visible (`New message` default mode) with accessible `Replying to:` / `New message` mode controls, frozen `pending.selection` recovery summaries, and compacted `<details>` summary disclosures for resolved clarifications.

## 2. RED -> GREEN Progression

1. **Task 1 (Backend Integration):** Extended HTTP legacy and streaming integration specs; confirmed existing server admission/supersession/idempotency contracts ran **4 passed (4) files, 55 passed (55) tests** GREEN against disposable MongoDB `rs0` on `127.0.0.1:27034`.
2. **Task 2 (`useConversationChat`):** Created `frontend/src/features/tasks/hooks/test/useConversationClarification.test.tsx`; observed **7/7 RED** (`replyToQuestion`, `newMessage`, `replyToInteractionId`, `questionChanged` absent) before implementing the hook updates, then added 2 regression tests for Playwright-discovered fixes (`displayMessages` deduplication and `confirmDiscard({ includeComposerDraft: false })`).
3. **Task 3 (`CompactClarification`):** Created `frontend/src/features/tasks/components/test/CompactClarification.test.tsx`; observed **RED** module-resolution failure before creating `CompactClarification.tsx` and updating `InteractionCard.jsx`.
4. **Task 4 (`ChatField` & Shared Provider/Usability):** Updated component/provider expectations for inline clarification + always-visible composer; observed **RED** before replacing the `waitingForAnswer` / `messageInteractionId` composer-hiding behavior in `ChatField.jsx`.
5. **Task 5 (Browser E2E):** Wrote `frontend/e2e/agent-compact-clarification-live.spec.ts` and ran **RED** against the unextended fixture harness before extending `backend/test/helpers/agentTaskCreationBrowserHarness.ts` (including A3 fixture routes and an in-memory HTTP S3 mock when `MINIO_ENDPOINT` is unset).

## 3. Verification Results

### Backend (`backend/`, disposable MongoDB `127.0.0.1:27034`)

- `CHAT_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm exec vitest run --fileParallelism=false`: **120 passed (120) files, 984 passed (984) tests**.
- `CHAT_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm run test:chat:integration`: **4 passed (4) files, 29 passed (29) tests**.
- `ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm run test:mcp:integration`: **1 passed (1) file, 8 passed (8) tests**.
- `pnpm run lint && pnpm run format:check && pnpm run build`: Passed cleanly (`tsc --noEmit`).

### Frontend (`frontend/`)

- `pnpm test` (`vitest run`): **135 passed (135) files, 793 passed (793) tests**.
- `pnpm run lint && pnpm run format:check && pnpm run build`: Passed cleanly (`vite build`).

### Playwright Browser Suites (`--workers=1`, Chromium)

- **Config A** (`CHAT_SUGGESTED_REPLIES_ENABLED=false CHAT_BLOCK_MESSAGES_ENABLED=true`):
  - `e2e/agent-compact-clarification-live.spec.ts` + `e2e/agent-task-creation-live.spec.ts` + `e2e/agent-developer-skills-live.spec.ts` (`ORBIT_REQUIRE_A3_HARNESS=1`): **10 passed (10)** (`22.6s`).
  - `e2e/agent-suggested-replies-live.spec.ts -g "flag is disabled"` (`ORBIT_REQUIRE_A2_HARNESS=1`): **1 passed (1)** (`1.3s`).
- **Config B** (`CHAT_SUGGESTED_REPLIES_ENABLED=false CHAT_BLOCK_MESSAGES_ENABLED=false`):
  - `e2e/agent-compact-clarification-live.spec.ts` (`ORBIT_REQUIRE_A3_HARNESS=1`): **6 passed (6)** (`13.2s`).
- **Config C** (`CHAT_SUGGESTED_REPLIES_ENABLED=true CHAT_BLOCK_MESSAGES_ENABLED=true`):
  - `e2e/agent-compact-clarification-live.spec.ts` + `e2e/agent-suggested-replies-live.spec.ts` (`ORBIT_REQUIRE_A2_HARNESS=1 ORBIT_REQUIRE_A3_HARNESS=1`): **11 passed, 1 skipped** (the `flag is disabled` test skips intentionally when enabled) (`32.6s`).
- **Mocked Usability Suite**:
  - `e2e/chat-usability.spec.ts`: **17 passed (17)** (`31.0s`). Note: `short mobile error keeps recovery actions reachable` (`390×500`) was updated for A3 so recovery/composer assertions check `"Retry message"`, `"Reload conversation"`, and `"Message"` directly in viewport (`ratio: 1`) and verify the disabled inline option pill in the scrollable transcript above via `scrollIntoViewIfNeeded()`.
- **Visual Inspection (8 PNG captures under Config C across V1/V2, light/dark, EN/VI, `320px`/`390px`/`768px`/`1440px`)**:
  - Inspected `a3-v1-dashboard-normal-en-1440.png`, `a3-v1-dashboard-reply-mode-en-1440.png`, `a3-v1-agent-conflict-en-1440.png`, `a3-v1-agent-dark-en-390.png`, `a3-v2-drawer-dark-vi-320.png`, `a3-v2-agents-reply-dark-vi-320.png`, `a3-v2-agents-light-en-768.png`, and `a3-v2-agents-resolved-light-en-768.png`.
  - No horizontal overflow, clipped labels/descriptions, broken dark/light contrast, or obstructed composer/send/exit controls were observed. Option buttons and `New message` satisfy `>= 44×44px` hit targets. Orbit's existing desktop `<CustomCursor>` overlay naturally renders at the last Playwright pointer target in non-`reducedMotion` desktop captures and is unrelated to A3 layout geometry.

### Real-Provider Evaluation (`deepseek-flash`, `https://api.deepseek.com`)

- Window: `2026-12-05T07:09:42.862Z` – `2026-12-05T07:11:34.280Z`
- Skill / source hashes recorded in [2026-12-04-agent-a3-provider-evidence.json](2026-12-04-agent-a3-provider-evidence.json):
  - `conversationRegistryVersion`: `1f1fcfaa5eea6c56ddac7ef85025de345f14d1b36a8b9db0eb7d0e0c67a761c2` (`conversationChars`: `9187`)
  - `conversationFileSha256`: `8ba75f7139fb7e05936f55d0a839c47ac48cdccfd341efe624d8a266611a7c33`
  - `agentServiceSha256`: `4c8cb3884534cb9944543f055693792ca143c17c0a72c0470888a8db4b35f672`
  - `interactionAnswerServiceSha256`: `82973a66b8d8f967500bcd7bbf1a2d756f5fe45c49a12ddfdd918e313a1d2343`
- Matrix (**8 variants × 3 runs = 24 runs**, disposable MongoDB `127.0.0.1:27034`, synthetic data only):
  - `A3-1-en-topic-switch` (EN topic switch -> Docker): **3/3 pass**, `0` auth/409 errors, `cancelled`, `0` writes.
  - `A3-2-vi-topic-switch` (VI topic switch -> Docker): **3/3 pass**, `0` auth/409 errors, `cancelled`, `0` writes.
  - `A3-3-ordinary-six-weeks` (ordinary `"Six weeks"`, no `selection`): **3/3 pass**, `cancelled`, `0` writes, natural context answer.
  - `A3-4-custom-six-weeks` (explicit `selection.customAnswer: "Six weeks"`): **3/3 manual pass** (initial regex script scored 2/3 because repeat 1 responded in Vietnamese `"lộ trình React sáu tuần"`), `answered`, `0` writes.
  - `A3-5-reports-option-auto` (`opt_q1` in Auto): **3/3 pass**, `answered`, completed only `"Weekly report Q1"` while leaving `"Weekly report Q2"` `pending`.
  - `A3-6-reports-option-ask` (`opt_q1` in Ask): **3/3 manual pass** (initial strict script flag scored 1/3 because repeats 1 & 3 invoked `orbit_update_task`, which the Ask-mode backend guard intercepted without mutating MongoDB — `tasksBefore === tasksAfter`, response `"Review changes"`), `answered`, `0` DB mutations.
  - `A3-7-explicit-cancel` (`selection.cancel: true`): **3/3 pass**, `cancelled`, `tools: []` (no provider call), `0` writes.
  - `A3-8-confirmation-supersede` (legacy `confirmation` + HTTP 409 switch): **3/3 pass**, `cancelled`, `0` deletes/writes.

## 4. Remaining Gaps & Notes

- Broader unrelated Playwright specs (such as workspace/interactive A2UI fixture specs on port `4011` and mocked non-chat E2E suites) were not re-run in full during A3; A3 verification covers the A3 backend integration suites, full backend/frontend test suites, A1/A2/A3 live harness Playwright suites across Configs A/B/C, mocked `chat-usability.spec.ts`, and the 24-run real-provider matrix.
- Milestone A4 (proposal/workspace refinement) and A5 rollout remain separate follow-on milestones.
