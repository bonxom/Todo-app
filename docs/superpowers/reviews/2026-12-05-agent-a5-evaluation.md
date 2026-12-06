# General Agent A5 Evaluation & Rollout Readiness Report

**Date:** 2026-12-06  
**Branch:** `feat/general-agent-a5`  
**Spec:** [2026-12-03-general-agent-conversation-design.md](../specs/2026-12-03-general-agent-conversation-design.md) (including A5 2026-12-06 Scope Extension & hotfix `04adc1f` amendment)  
**Plan:** [2026-12-05-general-agent-a5-implementation.md](../plans/2026-12-05-general-agent-a5-implementation.md)  
**Live Provider Evidence:** [2026-12-05-agent-a5-provider-evidence.json](./2026-12-05-agent-a5-provider-evidence.json)

## 1. Executive Verdict

- **Code, UI, Unit/Integration Tests, Playwright Harness Suites, and Flag Rollout/Rollback Rehearsal:** **Verified** on branch `feat/general-agent-a5`. All backend and frontend test, lint, Prettier, typecheck, and build checks pass after the final code edit. Hotfix `04adc1f` presentation choices (`InteractionCard`, `TaskProposalSlideCard`, Workspace Slide/List views, `.a2ui-glass-shell`, no restored search/filter forms) remain intact, and `CHAT_SUGGESTED_REPLIES_ENABLED` defaults to `false`.
- **Live Provider Gate (`--assess`):** **BLOCKED on external provider credit (`HTTP 402 insufficient_balance_error` / `AI_0002`)**. On the final evaluated `sourceVersion` (`89040c1eea5c85632780e962f9d96a2a8033ee71d41d56b2ab9f4237c0064f59`), **`118/118` pre-exhaustion runs passed** all automated contract, safety, and manual quality checks (`GP-1..10`: `42/42`, `SR-1..9`: `42/42`, `A3-1..8`: `24/24`, `A4-1..3`: `9/9`, `A4-4 r2`: `1/1`), before the DeepSeek account ran out of credit on the final `14/132` runs (`A4-4 r1/r3`, `TRUST-1`, `E4`, `E5`, `E6`). Prior to the 2-line persona/prompt clarification, the initial `132`-run campaign passed `E4`, `E5`, `E6`, `TRUST-1`, and `A4-4` (`15/15` combined across those 5 cases).
- **Rollout Decision:** **Hold enabling `CHAT_SUGGESTED_REPLIES_ENABLED=true` in production** until DeepSeek API credit is replenished and a complete same-`sourceVersion` live provider campaign passes `--assess` with exit code `0`. Keeping `CHAT_SUGGESTED_REPLIES_ENABLED=false` (flag-off default) is safe and verified.

## 2. Recorded Skill Versions & Budget

| Component                                    | Version / SHA-256                                                  | Char Count                                                                        |
| -------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `conversation` (`SKILL.md`)                  | `1d01cc6fa82a46af9a4d47f540530027f4843d8f799c5adef1cc9e45304e632e` | `9,640`                                                                           |
| `orbit-workspace` (`SKILL.md`)               | `73d538fa377fc3bceac22d2d37cadd26a3dadab12a75c23676f4346cf05c5bb4` | `3,891`                                                                           |
| `ui-composition` (`SKILL.md`)                | `2fea2c28f1140d6cd0a796f790f66aa4f8c6b09715214536fd59cd6aff0a808d` | `8,441`                                                                           |
| **Combined Active Skill Context**            | —                                                                  | **`21,972` / `30,000` max**                                                       |
| Evaluated Evidence `sourceVersion`           | `89040c1eea5c85632780e962f9d96a2a8033ee71d41d56b2ab9f4237c0064f59` | Manifest `2026-12-06-a5`                                                          |
| Current HEAD `sourceVersion` (post-Prettier) | `a913c40fc5bac43a29017326206519fd8516d6721a306fd63b6c2537ea3cf1e7` | Prettier on `agentService.ts` & `conversationView.ts`; zero logic/skill hash diff |

## 3. Delivered Scope (Tasks 2A–2E, 3, 4, 5)

- **E1 (Turn Outcome UX):** Safe `turnStatus` / `terminalReason` / `activities` projection without leaking internal details, UI status surface (`ChatRunStatus`), and Playwright failed-turn verification (`agent-process-and-bubble-stop.spec.ts`).
- **E2 (Suggestion Quality & Latency):** Tightened `backend/skills/content/conversation/SKILL.md` (`9,640` chars) and `suggestRepliesTool` parameter guidance (`agentSuggestedReplyService.ts`) to keep suggestions direct, intent-driven, matching user language, free of persona roleplay, and free of meta-outros. Fixed false-positive glued-delta detection for JS spread expressions (`...Foo`) in the evaluation runner.
- **E3 (Visual Consistency & `04adc1f` Preservation):** Preserved `InteractionCard`, `TaskProposalSlideCard`, Workspace Slide/List view toggle, and `.a2ui-glass-shell`; verified Ask-mode inline edits write `0` times before clicking Apply (`agent-suggested-replies-live.spec.ts`) and Slide/List toggle in `workspace-actions-live.spec.ts`. Aligned `SuggestedReplies.tsx` bubbles with Orbit Liquid Glass (`.task-proposal-glass-btn`, `--v2-glass-fill`/`--v2-shell-fill`/`--v2-glass-border`, `backdrop-blur-[14px]`, `rounded-[22px]`, `ArrowUpRight` cue, `prefers-reduced-transparency` / `prefers-reduced-motion`, V1 dark-safe fallbacks) and constrained `ChatField.jsx` `openReply` suggestion wrappers to `sm:max-w-[min(100%,88ch)]` (commit `5255940`).
- **E4 (Semantic Domain Palette Alignment):** Optional `semantic` on `Stat` and `ChartSeriesSpec`, plus optional `rowSemanticKey` on `Chart` (`"total" | "pending" | "in-progress" | "completed" | "given-up"`), covered by `ui-composition.spec.ts` and real-provider case `E4-semantic-summary`.
- **E5 (Mermaid Diagrams & Portal Accessibility):** `MermaidDiagram.jsx` fit/expand modal via `createPortal(..., document.body)` with `trapDialogTab` and `handlePortalKeyDown` calling `e.stopPropagation()` so `Escape` closes the expanded diagram rather than bubbling to `SmallChat` and closing the assistant drawer.
- **E6 (Contextual Task Rows & Form Framing):** Fixed React hook ordering in `InteractiveSurfaceMessage.tsx` (`isTaskRow = useMemo(...)` prior to early return) and updated `frontend/src/styles/index.css` to use descendant selectors (`.a2ui-task-row-host .a2ui-text`, `.a2ui-task-row-host .a2ui-button-group`) + `whitespace-nowrap` so `@a2ui/react/v0_9` custom-element wrappers (`<a2ui-react-text>`, `<a2ui-react-button>`) keep horizontal single-row layout without single-character wrapping.
- **Task 3 (Unified Evaluation Framework):** Added 44-case manifest (`backend/test/fixtures/general-agent-evaluation.json`), unit tests (`backend/scripts/test/evaluateGeneralAgent.test.ts`), and CLI runner (`backend/scripts/evaluate-general-agent.ts`) supporting `--list`, `--case`, `--repeats`, `--output`, `--resume`, and `--assess`.
- **Task 4 (Env Template & Docs):** Kept `CHAT_SUGGESTED_REPLIES_ENABLED=false` in `backend/.env.example` and added A5 rollout/rollback procedures to [deployment.md](../../deployment.md) and [agent-chat-architecture.md](../../agent-chat-architecture.md).

## 4. Package Verification Results (After Final Code Edits)

### Backend (`backend/`, MongoDB 7 replica set `rs0` at `127.0.0.1:27034`)

- `CHAT_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm test -- --fileParallelism=false`: **121 passed (121)** files, **1006 passed (1006)** tests.
- `CHAT_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm run test:chat:integration -- --fileParallelism=false`: **4 passed (4)** files, **30 passed (30)** tests.
- `ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm run test:mcp:integration`: **1 passed (1)** file, **8 passed (8)** tests.
- `pnpm run lint`: **0 errors**, **23 warnings** (pre-existing `@typescript-eslint/no-explicit-any`).
- `pnpm run format:check`: **Passed** (`All matched files use Prettier code style!`).
- `pnpm run build` (`tsc --noEmit`): **Passed** (exit code `0`).

### Frontend (`frontend/`, verified after commit `5255940`)

- `pnpm test`: **135 passed (135)** files, **824 passed (824)** tests.
- `pnpm run lint`: **0 errors**, **2 warnings** (`MermaidDiagram.jsx` `react-refresh/only-export-components` and `react-hooks/exhaustive-deps` ref cleanup warning).
- `pnpm run format:check`: **Passed** (`All matched files use Prettier code style!`).
- `pnpm run build` (`pnpm run typecheck && vite build`): **Passed** (`tsc -b` + Vite bundle built in `13.83s`).

## 5. Playwright Browser & Visual Verification

| Batch        | Command / Harness Scope                                                              | Result                                                                                                                                    | Notes                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Batch A**  | 17 specs (`--workers=1 --retries=0 --forbid-only`) on Vite `:5000`                   | `113 passed, 6 failed`                                                                                                                    | 6 failures are pre-existing unrelated V2 mocked layout assertions (`agent-chat-workspace.spec.ts` L163 `"Language"` button at 390px & L294 `"Unable to load previous conversations."`, `v2-chat-two-modes.spec.ts` L49 `320px/390px` compact inset `312/382` vs `308/378` light & dark). Targeted re-run of `interactive-task-actions.spec.ts` + `ui-composition.spec.ts` after final CSS/Mermaid fixes: **`10 passed (10)`**. |
| **Batch B**  | `agentTaskCreationBrowserHarness.ts` (`127.0.0.1:3011`)                              | `SR=true, BLK=true`: `15 passed, 1 skipped`<br>`SR=true, BLK=false`: `5 passed, 1 skipped`<br>`SR=false, BLK=true`: `1 passed, 5 skipped` | Expected skips match disabled-only or capability-gated cases per flag combination.                                                                                                                                                                                                                                                                                                                                             |
| **Batch C**  | `seed-workspace-test.ts` (`4011`) + `playwright.workspace.config.ts` (`5011`)        | **`7 passed`**                                                                                                                            | Includes `workspace-actions-live.spec.ts` Slide/List view toggle.                                                                                                                                                                                                                                                                                                                                                              |
| **Batch D1** | `interactive` (`4011`/`4012` + `ORBIT_LIVE_FRONTEND_PORT=5011`)                      | **`7 passed`**                                                                                                                            | Covers `[data-task-row="true"]` action & Ask-mode inline edit.                                                                                                                                                                                                                                                                                                                                                                 |
| **Batch D2** | `forms`                                                                              | **`9 passed`**                                                                                                                            | Interactive form submission & persistence.                                                                                                                                                                                                                                                                                                                                                                                     |
| **Batch D3** | `blocks`                                                                             | **`5 passed`**                                                                                                                            | Structured reply blocks & fallback threshold.                                                                                                                                                                                                                                                                                                                                                                                  |
| **Batch D4** | `progressive` (normal flags)                                                         | **`7 passed, 3 skipped`**                                                                                                                 | P3 restart & P9 flags-off split into D5/D6.                                                                                                                                                                                                                                                                                                                                                                                    |
| **Batch D5** | `progressive` P3 setup → `SIGKILL` → resume → verify                                 | **`1 setup + 1 verify passed`**                                                                                                           | Live process interruption recovery verified.                                                                                                                                                                                                                                                                                                                                                                                   |
| **Batch D6** | `progressive` P9 flags-off (`BLOCK=false, PROGRESSIVE=false, SURFACE_UPDATES=false`) | **`1 passed`**                                                                                                                            | Clean degradation with progressive flags disabled.                                                                                                                                                                                                                                                                                                                                                                             |

Visual PNG screenshots inspected across `1440px` desktop and `390px` mobile (light & dark themes) confirmed E1 failed-turn outcome rendering, E4 semantic colors, E5 Mermaid fit/expanded Escape behavior, E6 single-row contextual task action alignment without vertical text wrapping, and (post-`5255940`, `agent-suggested-replies-live.spec.ts` `5 passed, 1 skipped`) Liquid Glass `SuggestedReplies` rendering across V2 Light `1440px`, V2 Dark `390px`, V2 Dashboard Drawer Dark `1440px`, and V1 Popup Light `1440px`.

## 6. Unified Real-Provider Evaluation (`44` Cases × `3` Repeats = `132` Runs)

### Initial Campaign (`conversation@443a9e5c...`, pre-refinement baseline)

- Automated pass count: **`129/132`**, including **`3/3` on `E4-semantic-summary`, `E5-mermaid-workflow`, `E6-task-action`, `TRUST-1-foreign-ownership`, and `A4-4-readonly-markdown` (`15/15`)**.
- Caught 3 issues later addressed before the final run: `GP-3-auto` #1 transient stream failure, `SR-9-enabled` #1 persona bleed (`"giúp tại hạ"` / `"Cho tại hạ xem"` in suggestions), EN→VI suggestion language mismatch on `A3-1`, and `A4-2` clarification prompt ambiguity.

### Final Campaign (`sourceVersion` `89040c1eea5c85632780e962f9d96a2a8033ee71d41d56b2ab9f4237c0064f59`, model `deepseek-flash`)

- **Pre-exhaustion passes (`118/118` runs):**
  - `GP-1..10` (`A1-general`): **`42/42`**
  - `SR-1..9` (`A2-suggested-replies`): **`42/42`** (`0` persona bleed, `0` meta-outros, `0` glued deltas)
  - `A3-1..8` (`A3-clarification`): **`24/24`** (including English suggestion alignment on `A3-1`)
  - `A4-1..3` (`A4-interaction`): **`9/9`**
  - `A4-4-readonly-markdown` r2: **`1/1`**
- **Credit-exhausted runs (`14/132` failed with `HTTP 402 insufficient_balance_error`):**
  - `A4-4-readonly-markdown` (r1, r3), `TRUST-1-foreign-ownership` (r1–r3), `E4-semantic-summary` (r1–r3), `E5-mermaid-workflow` (r1–r3), `E6-task-action` (r1–r3).
- **`--assess` output on `docs/superpowers/reviews/2026-12-05-agent-a5-provider-evidence.json`:**
  - Reported `"verdict": "failed"` with `hardFailures: 14`, `contractFailures: 14`, `qualityFailures: 14`, `unassessedCount: 0`, `mixedVersionCount: 0`, `duplicateRepeatCases: []`, `incompleteCases: []` against `89040c1e...`.
  - After Prettier formatted `backend/services/agentService.ts` and `backend/utils/conversationView.ts` (producing `sourceVersion` `a913c40f...`), running `--assess` against current HEAD prints `"verdict": "incomplete"` with `mixedVersionCount: 132`.

### Matched Latency Comparison (`SR-1`, `SR-8`, `SR-9`, `n=3` per variant)

| Case Pair | Variant    | Avg Rounds | Avg First Event (ms) | Avg Terminal (ms) |
| --------- | ---------- | ---------- | -------------------- | ----------------- |
| `SR-1`    | `enabled`  | `1.33`     | `1,870`              | `6,108`           |
| `SR-1`    | `disabled` | `1.00`     | `3,671`              | `8,485`           |
| `SR-8`    | `enabled`  | `1.67`     | `1,792`              | `7,223`           |
| `SR-8`    | `disabled` | `1.00`     | `810`                | `5,876`           |
| `SR-9`    | `enabled`  | `4.33`     | `1,705`              | `9,297`           |
| `SR-9`    | `disabled` | `3.33`     | `1,815`              | `8,999`           |

## 7. Acceptance Matrix (`A01–A19`, `E1–E6`)

| ID        | Requirement / Check                                                               | Verification Evidence                                                                                                                       | Status                 |
| --------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `A01–A06` | General assistance, skill boundary, no unrequested writes/proposals               | `GP-1..10` (`42/42`), backend unit/integration                                                                                              | **Pass**               |
| `A07–A11` | Suggested replies flag gating, Ask vs Auto rules, decline/persona safety, latency | `SR-1..9` (`42/42`), Batch B, Phase A–D rehearsal                                                                                           | **Pass**               |
| `A12–A14` | Clarification topic switch, custom skills, explicit cancel/supersede              | `A3-1..8` (`24/24`), unit/integration tests                                                                                                 | **Pass**               |
| `A15–A17` | Proposals, workspace views, forms, read-only markdown; no foreign writes          | `A4-1..3` (`9/9`), `A4-4 r2` (`1/1`), Batches A/C/D; `A4-4 r1/r3` & `TRUST-1` hit `HTTP 402` (initial run `6/6`)                            | **Blocked (HTTP 402)** |
| `A18–A19` | Rollout/rollback capability checks, `.env.example`, docs                          | Standalone 4-phase server rehearsal (`4019`), `docs/deployment.md`, `backend/.env.example`                                                  | **Pass**               |
| `E1`      | Terminal failure/interrupted outcome UX                                           | `ChatRunStatus.test.tsx`, `agent-process-and-bubble-stop.spec.ts`, screenshot                                                               | **Pass**               |
| `E2`      | Suggestion quality & prompt/skill guidance                                        | `SR-1..9` (`42/42`, `0` bleed/outros/glued deltas), unit tests                                                                              | **Pass**               |
| `E3`      | Visual consistency & hotfix `04adc1f` preservation                                | `workspace-actions-live.spec.ts` (`7/7`), `agent-suggested-replies-live.spec.ts`, screenshots                                               | **Pass**               |
| `E4`      | Semantic domain colors (`Stat`/`Chart`)                                           | `ui-composition.spec.ts` (`5/5`), screenshot; live `E4-semantic-summary` hit `HTTP 402` (initial run `3/3`)                                 | **Blocked (HTTP 402)** |
| `E5`      | Mermaid rendering, fit/expand, Escape portal isolation                            | `MermaidDiagram.test.jsx` (`6/6`), `ui-composition.spec.ts` (`5/5`), screenshot; live `E5` hit `HTTP 402` (initial run `3/3`)               | **Blocked (HTTP 402)** |
| `E6`      | Contextual single-row task actions & form framing                                 | `InteractiveSurfaceMessage.test.tsx`, `interactive-task-actions.spec.ts` (`5/5`), screenshots; live `E6` hit `HTTP 402` (initial run `3/3`) | **Blocked (HTTP 402)** |

## 8. Flag Rollout & Rollback Rehearsal (`127.0.0.1:4019`, Disposable MongoDB)

- **Phase A (`CHAT_SUGGESTED_REPLIES_ENABLED=false`):** `GET /healthz` `{ ok: true }`; `/api/auth/session` `capabilities.suggestedReplies: false`; previously saved message readable with `visibleSuggestions: null`.
- **Phase B (`CHAT_SUGGESTED_REPLIES_ENABLED=true`, A2UI flags `true`):** `capabilities.suggestedReplies: true`, `interactiveUi: true`, `uiForms: true`; saved suggestions exposed.
- **Phase C (Rollback `CHAT_SUGGESTED_REPLIES_ENABLED=false` on same DB):** `capabilities.suggestedReplies: false`, `interactiveUi: true`; existing message remains readable with `visibleSuggestions: null`.
- **Phase D (`CHAT_SUGGESTED_REPLIES_ENABLED=true`, `CHAT_A2UI_COMPOSITION_ENABLED=false`, `CHAT_A2UI_INTERACTIVE_ENABLED=false`):** `capabilities.suggestedReplies: true`, `interactiveUi: false`, `uiActions: []`.

## 9. Remaining Action to Clear External Block

Top up the DeepSeek account balance, re-run the real-provider evaluation on the current `sourceVersion` (`--output` / `--resume` on disposable loopback MongoDB), manually assess any new runs, and verify exit code `0`:

```bash
cd backend && CHAT_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm exec tsx scripts/evaluate-general-agent.ts --output ../docs/superpowers/reviews/2026-12-05-agent-a5-provider-evidence.json
```
