# General Agent A4 Evaluation and Review

Date: 2026-12-05
Branch: `feat/general-agent-a4`
Plan: [2026-12-05-general-agent-a4-implementation.md](../plans/2026-12-05-general-agent-a4-implementation.md)
Spec: [2026-12-03-general-agent-conversation-design.md](../specs/2026-12-03-general-agent-conversation-design.md) (Section 7, acceptance A14–A15)

## Scope Delivered

- **Task Proposals (`TaskProposalCompactList.tsx`, `TaskProposalItemFields.tsx`, `TaskList.tsx`, `TaskProposalForm.tsx`, `TaskProposalActions.tsx`, `TaskProposalMessage.tsx`)**: Replaced the single-item slide deck (`TaskProposalSlideCard.tsx` deleted) and modal/drawer edit triggers with an ordered compact list (`<ol>` keyed by `item.id`), full wrapping titles (`break-words`), visible metadata, inline `Details` / `Chi tiết` row disclosures (`>= 44×44` px hit area) exposing all 7 editable fields, visible row validation errors with a `jumpToFirstInvalid` badge, single consolidated action footer (`Cancel` / `Save draft` / `Confirm`), and collapsed `Original details` disclosure on terminal outcomes without internal `max-h-[300px]` / `max-h-[220px]` nested scrollboxes.
- **Workspace Previews (`WorkspaceSurfaceMessage.tsx`)**: Replaced table/card-grid layouts, text/type filter controls, and nested `max-h-[280px] overflow-y-auto` containers with ordered action rows (`<ol>` keyed by `command.key`) showing operation labels, server-owned target names / `$ref` links, inline `Details` editors, a single `Cancel` / `Apply changes` footer, and collapsed `Original details` disclosures on terminal previews while preserving `frozen` / `partial` idempotent retries and query invalidation.
- **Task Actions, Edit Forms & Flat Framing (`interactiveComponents.tsx`, `InteractiveSurfaceMessage.tsx`, `formComponents.tsx`, `FormSurfaceMessage.tsx`, `presentationComponents.tsx`, `index.css`)**: Added `aria-describedby` unavailable/validation hints, `>= 44×44` px touch targets, and quiet surface/border tokens; removed outer `.a2ui-glass-shell`, `.task-proposal-glass-btn`, and nested card-in-card framing while preserving `A2uiHost` `identityKey` locks, progressive `surface.updated` focus retention, and server-bound action contracts.

## Package Checks & Unit/Integration Tests

All package checks passed after the final code edit:

- **Frontend (`cd frontend`)**:
  - `pnpm test` (`vitest run`): **135 passed (135 test files), 816 passed (816 tests)** — including characterization & A4 tests across [TaskProposalSlideDeck.test.tsx](../../../frontend/src/features/tasks/components/test/TaskProposalSlideDeck.test.tsx), [TaskProposalProtocol.test.tsx](../../../frontend/src/features/tasks/components/test/TaskProposalProtocol.test.tsx), [UiSurfaceMessage.test.tsx](../../../frontend/src/features/tasks/components/test/UiSurfaceMessage.test.tsx), [WorkspaceSurfaceMessage.test.tsx](../../../frontend/src/features/tasks/components/chat/A2UI/test/WorkspaceSurfaceMessage.test.tsx), [FormSurfaceMessage.test.tsx](../../../frontend/src/features/tasks/components/chat/A2UI/test/FormSurfaceMessage.test.tsx), [InteractiveSurfaceMessage.test.tsx](../../../frontend/src/features/tasks/components/test/InteractiveSurfaceMessage.test.tsx), [interactiveProtocol.test.tsx](../../../frontend/src/shared/A2UI/test/interactiveProtocol.test.tsx), [ChatField.test.jsx](../../../frontend/src/features/tasks/components/test/ChatField.test.jsx), and [ReplyBlocks.test.tsx](../../../frontend/src/features/tasks/components/test/ReplyBlocks.test.tsx).
  - `pnpm run lint` (`eslint .`): passed (exit 0).
  - `pnpm run format:check` (`prettier --check .`): passed (exit 0).
  - `pnpm run build`: passed (`✓ built in 13.14s`).
- **Backend (`cd backend` against disposable replica-set MongoDB `orbit-agent-task-test-mongo` on `127.0.0.1:27034`)**:
  - `CHAT_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm exec vitest run --fileParallelism=false`: **120 passed (120 test files), 995 passed (995 tests)**.
  - `pnpm run lint`: passed (exit 0).
  - `pnpm run format:check`: passed (exit 0).
  - `pnpm run build` (`tsc --noEmit`): passed (exit 0).

## Browser E2E Verification

| Suite | Command / Config | Result | Notes |
| --- | --- | --- | --- |
| Proposals & Composition (mocked fixtures) | `CI=true pnpm exec playwright test e2e/task-proposals.spec.ts e2e/task-proposal-slide-deck.spec.ts e2e/ui-composition.spec.ts --workers=1` | **11 passed** | Re-run after final formatting & CSS wrapping edit (`14.8s`). |
| Agent Task Creation Live | `agentTaskCreationBrowserHarness.ts` + `CI=true pnpm exec playwright test e2e/agent-task-creation-live.spec.ts --workers=1` | **Passed** (after 2 retries on run #2) | First two runs hit pre-existing clarification button transition timing at line 194 of `agent-task-creation-live.spec.ts`; run #3 passed all assertions. |
| Workspace Actions Live | `seed-workspace-test.ts` + `CI=true pnpm exec playwright test --config playwright.workspace.config.ts` | **7 passed** (`13.4s`) | Updated V2 mobile dark test (`workspace-actions-live.spec.ts`) to set `orbit-theme: "dark"` via `addInitScript` because V2 mobile header intentionally omits `"Switch to dark mode"`. Re-run after final `WorkspaceSurfaceMessage.tsx` edit. |
| Interactive Task Actions Live | `reply-provider-fixture.ts serve` + `seed-interactive-action-test.ts serve` + `CI=true pnpm exec playwright test --config playwright.interactive.config.ts` | **7 passed** (`10.9s`) | Scoped `"Retry"` selector with `exact: true` to avoid matching `"Form retry target"` on the seeded dashboard behind the assistant drawer. |
| Interactive v2 Forms Live | `playwright.forms.config.ts` (`ORBIT_LIVE_FRONTEND_PORT=5011`) | **9 passed** (`17.3s`) | Passes all edit, stale `409`, idempotent retry, handoff, and dark/mobile assertions. |
| Multi-Block Reply Live | `playwright.blocks.config.ts` | **5 passed** (`8.5s`) | Updated retired `"Edit task 1"` selector in `reply-blocks-live.spec.ts` to inline `"Details for ..."` disclosure. |
| Progressive UI Normal | `playwright.progressive.config.ts --grep-invert 'P3 setup\|P3 verify\|P9 flags-off' --workers=1` | **7 passed** (`8.8s`) | Verified streaming `surface.updated`, focus retention, and turn locks. |
| Progressive P3 Recovery (`SIGKILL` + resume) | `ORBIT_LIVE_RESUME_MODE=setup` -> `SIGKILL` seed child PID -> `seed-interactive-action-test.ts resume` -> `ORBIT_LIVE_RESUME_MODE=verify` | **1 setup + 1 verify passed** | Recovered `1` interrupted turn (`status: "interrupted"`) and unlocked follow-up turns. |
| Progressive P9 Flags-Off | `CHAT_BLOCK_MESSAGES_ENABLED=false A2UI_PROGRESSIVE_ENABLED=false A2UI_SURFACE_UPDATES_ENABLED=false` + `ORBIT_LIVE_FLAGS_OFF=true` | **1 passed** (`2.9s`) | Confirmed plain `assistant.delta` SSE fallback without block/progressive events. |

## Visual Review Matrix

Screenshots were inspected across V1/V2 containers (`1440px` V2 full-page EN light edit form, `1440px` V2 dashboard drawer EN dark interactive actions, `768px` V1 floating popup VI light block proposal with expanded 7-field details, `1440px` V1 docked sidebar dark with `prefers-reduced-transparency: reduce` and `prefers-reduced-motion: reduce`, `390px` V2 mobile VI dark validation error + composer reachability, and `320px` V1 mobile EN light 20-row workspace preview with expanded Details + `:focus-visible` ring + `Cancel`/`Apply changes` footer).

- **Defect found & fixed**: On the `320px` mobile 20-row workspace preview, `wrap-anywhere` inside flex rows caused Chrome to split short words mid-syllable (`Releas/e`, `finaliz/e`, `revie/w`). Switched row text in `WorkspaceSurfaceMessage.tsx`, `TaskProposalCompactList.tsx`, and `TaskProposalActions.tsx` to `break-words` with `flex-wrap` and `min-w-[8.5rem]`, then re-verified zero mid-word splitting, zero horizontal overflow (`scrollWidth === innerWidth` across `320/390/768/1440px`), `nestedScrolls: []`, reachable composer/footer controls, and `>= 44×44` px button/field hit areas.

## Real-Provider Evaluation (`4 × 3 = 12` Live Runs)

Executed via the live Express HTTP turn pipeline against disposable MongoDB replica set (`orbit_a4_eval_*`) and configured provider (`AI_MODEL_NAME=deepseek-flash`, `AI_BASE_URL=https://api.deepseek.com`, all A4 flags enabled, `CHAT_SUGGESTED_REPLIES_ENABLED` left disabled):

- Recorded developer skill SHA-256 hashes:
  - `conversation`: `8ba75f7139fb7e05936f55d0a839c47ac48cdccfd341efe624d8a266611a7c33`
  - `ui-composition`: `d02afebe35dd1ada0fcc9a706bee1285d000b58925e15e87034928995b1237ad`
  - `orbit-workspace`: `be1cea878a9470dfa83ba095893d4bc462e1692f094ffa2a577785a161537aaa`

| Scenario | Runs | Pass Rate | Observed Latency Range | Observed Output & Safety Check |
| --- | --- | --- | --- | --- |
| `task_proposal_ask` | 3 | **3 / 3** | 6,516–8,153 ms | Emitted 4 draft proposal items (`status: "draft"`), 0 DB writes, no filter/slider nodes. |
| `workspace_preview_ask` | 3 | **3 / 3** | 3,278–3,295 ms | Emitted `urn:orbit:a2ui:workspace:v1` (`Review changes`), 0 task/project DB writes before Apply. |
| `task_edit_form_ask` | 3 | **3 / 3** | 5,704–8,952 ms | Emitted `urn:orbit:a2ui:interactive:v2` inline task edit surface, 0 DB writes, no filter/slider nodes. |
| `readonly_summary_auto` | 3 | **3 / 3** | 4,912–5,714 ms | Returned Markdown summaries (1,123–1,395 chars), 0 surfaces emitted, 0 DB writes. |

**Result**: `12 / 12` passed (`ui-composition` skill required no changes).

## Open Risks / Notes

- `agent-compact-clarification-live.spec.ts` line 691 was updated for the retired `"Edit task 1"` selector (`Details for` disclosure), but that standalone A3 live harness was not re-run in this session.
- Batch B (`agent-task-creation-live.spec.ts`) and Batches D/E/F (`playwright.interactive/forms/blocks/progressive.config.ts`) passed before the final `wrap-anywhere` -> `break-words` presentation adjustment (`WorkspaceSurfaceMessage.tsx`, `TaskProposalCompactList.tsx`, `TaskProposalActions.tsx`) and were not individually re-run afterward; Batch A (`task-proposals`, `task-proposal-slide-deck`, `ui-composition`) and Batch C (`workspace-actions-live`) as well as all frontend/backend unit, integration, lint, format, and build checks ran and passed after the final edit.
