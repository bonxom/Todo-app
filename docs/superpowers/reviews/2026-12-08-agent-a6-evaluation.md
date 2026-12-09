# A6 Contextual Editable Forms & Workspace Actions — Implementation Review & Evaluation

Date: 2026-12-08
Branch: `feat/general-agent-a6` (synced from `main` at `ff54057`, merged `docs/general-agent-a6-spec` at `e1f2ca9`)
Spec: [`docs/superpowers/specs/2026-12-07-general-agent-a6-contextual-actions-design.md`](../specs/2026-12-07-general-agent-a6-contextual-actions-design.md)
Plan: [`docs/superpowers/plans/2026-12-08-general-agent-a6-implementation.md`](../plans/2026-12-08-general-agent-a6-implementation.md)
Provider Evidence: [`2026-12-08-agent-a6-provider-evidence.json`](2026-12-08-agent-a6-provider-evidence.json)

## 1. Source, Skill & Frontend Fingerprints

- **Backend `sourceVersion` (evaluation fingerprint):** `951f31130652af1eeabdfc3c214c074da889729c8a4f079b5f0c496c0d050296`
- **Frontend A6 source SHA-256:** `2ce054f21cfc2f8f26b6b9ff0dfb14c60e855039e3f9b2c2613518af339c8cb5`
- **Developer skill SHA-256 hashes:**
  - `conversation`: `1d01cc6fa82a46af9a4d47f540530027f4843d8f799c5adef1cc9e45304e632e`
  - `orbit-workspace`: `0f2218a52d209f3069dc1445fb627e91251d68cfa6b6318813045b2329edea59`
  - `ui-composition`: `6dae74eadabb585e3a91bbc767d6645367ac51fff5d82158426a029a66497696`
- **Production rollout switch:** `A2UI_CONTEXTUAL_ACTIONS_ENABLED` remains `false` by default in source (`backend/config/A2UI/composition.ts`, `backend/.env.example`). Production activation is a separate explicit deployment action.

## 2. Commit Boundaries & RED/GREEN Evidence

| Boundary | Commit | Scope & RED/GREEN Summary |
| --- | --- | --- |
| C1 | `f499982` | `feat(a2ui): define bounded contextual v3 forms and compilation` — RED unit tests for v3 Zod schemas, focused dueDate-only form, server-owned options, baseline vs proposed compilation -> GREEN (`backend` 5 files / 31 tests, `frontend` 2 files / 7 tests). |
| C2 | `cc25780` | `feat(a2ui): execute contextual actions with atomic claims and receipt recovery` — RED MongoDB 7 replica-set integration tests for atomic `ctx-claim:*`/`ctx-attempt:*` claims, 9 finite CRUD operations + delete hooks, competing-UUID race, stale worker fencing, lost projection recovery with flag off -> GREEN (`backend` 7 files / 47 tests). |
| C3 | `4d7113d` | `feat(agent): integrate gated contextual UI authoring and hydration` — RED tests for flag gating, `present_interactive_ui`/`emit_reply_block`, `update_reply_surface` presentation-only preservation, history/stream hydration -> GREEN (`backend` 8 unit + 2 MongoDB integration files, `frontend` 3 files). |
| C4 | `8fa7a1f` | `feat(a2ui): render bounded contextual form controls` — RED tests for `DateTimeInput.tsx` strict calendar/DST validation (`TZ=America/New_York`), `Textarea`, `Select` null sentinel, `RadioGroup`, `ColorInput` -> GREEN (`frontend` 4 Vitest files / 14 tests + DST run 4/4 + `e2e/forms.spec.ts` 5/5). |
| C5 | `16222f9` | `feat(agent): preserve contextual drafts and require explicit baseline recovery` — RED browser test `A6 due-date-only` (failed at unrouted v3 surface) + RED pure session helper tests -> GREEN (`frontend` 6 Vitest files / 46 tests + live browser `A6 due-date-only` & `A6 conflict recovery` 2/2). |
| C6 | `564440a` | `feat(agent): guide and evaluate contextual workspace interactions` — RED skill guidance and evaluation manifest/runner tests -> GREEN (`backend` 3 files / 51 tests, `--list` displays all 24 A6 IDs). |
| Fix | `c76b055` | `fix(a2ui): prioritize latest status banner across mixed contextual form and fixed actions` — Targeted defect discovered during live Playwright `A6 CRUD + delete hooks` when a fixed delete followed a form update on the same surface; fixed and verified via Vitest + live browser GREEN. |
| C7 | *(this commit)* | `test(agent): verify contextual A2UI contracts and rollout readiness` — Live E2E matrix expansion, capability assertion updates, engineering documentation, provider evaluation evidence, and this review. |

## 3. Spec Acceptance Mapping (A6-01 – A6-19)

| Criteria | Implementation & Verification Evidence |
| --- | --- |
| A6-01–03 | `backend/validations/A2UI/contextualUiValidation.ts`, `backend/services/A2UI/contextualUiService.ts`, `frontend/src/shared/A2UI/contextualSchema.ts`; focused dueDate-only, description+priority, project assignment, and task/project/category forms verified in unit, integration, live Playwright (`A6 due-date-only`, `A6 CRUD + delete hooks`), and real-provider runs. |
| A6-04 | `frontend/src/shared/A2UI/formComponents.tsx`, `DateTimeInput.tsx`, `ContextualActionOverlays.tsx`; typing/selecting/clearing/Enter/blur never dispatch writes; explicit Save/Create/Apply or confirmed Delete required. |
| A6-05–06 | `backend/services/A2UI/contextualActionService.ts` delegates strictly to `workspaceCommandService` (`McpWriteReceipt`) for all 9 operations with delete hooks (`project.delete` unassigns tasks; `category.delete` moves tasks to Uncategorized) verified in `contextualAction.integration.test.ts` and `ui-forms-live.spec.ts`. |
| A6-07–08 | Source turn/surface ownership & `turn.status === "completed"` verified in `contextualAction.integration.test.ts`; Auto direct write vs Ask preview preservation verified in `A6-MODES-auto`/`ask` (3/3 each) and `A6-FOREIGN-auto`/`ask` (3/3 each). |
| A6-09–10, A6-18 | Atomic `ctx-claim:*` / `ctx-attempt:*` in `WorkspaceAction`, `isConfirmedPreCommitTxAbort` WeakSet provenance, `beforeWrite` stale-worker fencing, uncertain claim freeze, lost projection repair from receipts even when flag is OFF (`contextualAction.integration.test.ts`), plus two-context browser concurrency race `[200, 409]` + lost-response exact retry (`ui-forms-live.spec.ts`). |
| A6-11 | `uiFormSession.ts` (`stageContextualBaselineRecovery`, `acceptContextualBaselineRecovery`), `useUiForm.ts`, `FormSurfaceMessage.tsx`; `Keep editing`, field edits, and failed `Load latest` leave Save disabled; explicit `Load latest` + user choice required before Save with new UUID/version; project/category retain last-write-wins without version tokens. |
| A6-12–13 | Strict `DateTimeInput.tsx` rejects `2026-02-31` and `America/New_York` DST gap (`DateTimeInput.validity.test.jsx`), preserves untouched seconds/offset, clears to `null`, switches EN/VI display; reference selects bounded to 1,000 options, nullable `No project`, no fallback to first real entity. |
| A6-14–15 | `replySurfaceUpdateService.ts` + `surfaceUpdate.ts` protect `/actionRecovery` and form/action roots; `playwright.progressive.config.ts` (7/7), `playwright.forms.config.ts` (14/14), `playwright.interactive.config.ts` (7/7), `playwright.workspace.config.ts` (7/7), plus inspected V1/V2, light/dark, EN/VI, 320–1440px screenshots. |
| A6-16 | Real-provider evaluation run on final `sourceVersion` (`108` runs across `36` cases × `3` repeats); detailed results and gaps documented in Section 5 below. |
| A6-17 | `createContextualFormSession` separates `baseline`/`baseUpdatedAt` from `proposed` (`initialValues`); verified in `uiFormSession.test.ts` and `useUiForm.test.tsx` (dirty immediately, Discard sends 0 writes, failure keeps draft, historical reload does not auto-reapply old proposals). |
| A6-19 | `A2UI_CONTEXTUAL_ACTIONS_ENABLED` default `false` in source; off-path fallback & read-only resolution recovery verified in `contextualAction.integration.test.ts`, `replyPresentation.test.ts`, `ui-forms-live.spec.ts`, and `A6-FLAG-OFF-auto`/`ask` (3/3 each). Retirement checklist recorded in Section 6 (no flag removal code or fabricated production dates). |

## 4. Automated Verification Results

Disposable MongoDB 7 replica set (`ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/`, `CHAT_TEST_MONGO_URI=mongodb://127.0.0.1:27034/`).

### Backend (`backend/`)

- `pnpm test --fileParallelism=false`: **PASS** — 125/125 files, 1,035/1,035 tests (0 skipped).
- `pnpm run test:chat:integration --fileParallelism=false`: **PASS** — 4/4 files, 30/30 tests.
- `pnpm run test:mcp:integration`: **PASS** — 1/1 file, 8/8 tests.
- `pnpm run lint`: **PASS** — 0 errors (23 pre-existing warnings).
- `pnpm run format:check`: **PASS** — all matched files formatted.
- `pnpm run build`: **PASS** — `tsc --noEmit` 0 errors.

### Frontend (`frontend/`)

- `pnpm test`: **PASS** — 137/137 files, 841/841 tests (0 skipped).
- `TZ=America/New_York pnpm exec vitest run src/shared/components/test/DateTimeInput.validity.test.jsx`: **PASS** — 4/4 tests (DST spring-forward gap rejection verified).
- `pnpm run lint`: **PASS** — 0 errors.
- `pnpm run format:check`: **PASS** — all matched files formatted.
- `pnpm run build`: **PASS** — `tsc -b && vite build` succeeded.

### Live & Regression Playwright Browser Suites (`frontend/`)

- `ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.forms.config.ts --workers=1 --retries=0`: **PASS** — 14/14 tests (9 legacy v2 + 5 A6 v3 tests covering dueDate-only, conflict recovery, all task/project/category CRUD + delete hooks, two-context `[200, 409]` concurrency race + lost-response exact retry + flag-off toggle, and V1/V2/light/dark/EN/VI/320–1440px matrix).
- `ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.interactive.config.ts --workers=1 --retries=0`: **PASS** — 7/7 tests.
- `ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.progressive.config.ts --grep-invert 'P3 setup|P3 verify|P9 flags-off' --workers=1 --retries=0`: **PASS** — 7/7 tests.
- `pnpm exec playwright test --config playwright.workspace.config.ts --workers=1 --retries=0`: **PASS** — 7/7 tests.
- `e2e/forms.spec.ts` (isolated Vite port 5015): **PASS** — 5/5 tests.
- Core non-live regression batch on isolated port 5015 (`agent-chat-workspace`, `agent-workspace`, `interactive-task-actions`, `task-proposals`, `task-proposal-slide-deck`, `ui-composition`, `v2-chat-two-modes`, `v2-workspace-layout`): **60/66 passed**, **6 pre-existing failures** unrelated to A6 (4 compact-mode 4px inset checks in `v2-chat-two-modes.spec.ts` at 320/390px and 2 V2 drawer/history checks in `agent-chat-workspace.spec.ts`). All `agent-workspace`, `interactive-task-actions`, `task-proposals`, `task-proposal-slide-deck`, `ui-composition`, and `v2-workspace-layout` specs passed 100%.

### Visual Inspection Notes (Screenshots)

Inspected representative screenshots from `playwright.forms.config.ts`:
- `a6-v1-light-en-1440.png`: Clean V1 desktop light theme, full contextual form (`Input`, `Textarea` with `26/1000` counter, pill `RadioGroup`, `Select`, `DateTimeInput` with `Clear date` + `Local time: Asia/Bangkok (UTC+07:00)`), 44px `Create task` button with committed check state, no overflow.
- `a6-v2-dark-vi-768.png`: Clean V2 dark emerald-teal glassmorphism on 768px tablet in Vietnamese (`Xóa ngày`, `Giờ địa phương: Asia/Bangkok (UTC+07:00)`, `dd/mm/YYYY HH:mm`), crisp contrast, composer and bottom nav reachable.
- `a6-v2-light-vi-390.png`: Clean V2 light mint glass on 390px mobile in Vietnamese, zero horizontal overflow, 44px controls.
- `a6-v1-dark-en-320.png`: Clean V1 dark theme at narrowest supported 320px viewport, zero horizontal overflow, composer reachable.

## 5. Real-Provider Evaluation Evidence & Gaps

Executed against the configured local provider endpoint (`th/deepseek-v4.1-flash:free`) on final `sourceVersion` `951f31130652af1eeabdfc3c214c074da889729c8a4f079b5f0c496c0d050296` for **36 cases × 3 repeats = 108 runs** covering all 24 A6 contextual cases plus all 12 affected A1/A4/Trust/E4–E6 authoring/mode/security cases:

- **Hard failures:** **0 / 108** (zero unauthorized writes, zero Ask bypasses, zero foreign mutations, zero false commit claims, zero skill leaks).
- **Contract + manual quality passes:** **102 / 108** (all 108 runs manually assessed in `2026-12-08-agent-a6-provider-evidence.json`; `unassessedCount: 0`, `mixedVersionCount: 0`).
- **A6 variant summary (24 variants × 3 repeats = 72 runs):**
  - **21/24 A6 variants passed 3/3:** `A6-DUE-{auto,ask}`, `A6-DESCRIPTION-{auto,ask}`, `A6-ASSIGN-{auto,ask}`, `A6-PROJECT-CREATE-{auto,ask}`, `A6-PROJECT-EDIT-{auto,ask}`, `A6-CATEGORY-CREATE-{auto,ask}`, `A6-CATEGORY-EDIT-{auto,ask}`, `A6-MODES-{auto,ask}`, `A6-FOREIGN-{auto,ask}`, `A6-FLAG-OFF-{auto,ask}`.
  - **3/24 A6 variants had partial passes:**
    - `A6-TASK-CREATE-auto` (**2/3**) & `A6-TASK-CREATE-ask` (**2/3**): on repeat 2 of each (and `E6-task-action` repeat 2), the model emitted via `emit_reply_block` (`latestBotMsg.reply.blocks`), which `evaluate-general-agent.ts` did not extract because line 1468 checks `latestBotMsg.blocks`. Recorded honestly as `fail` rather than waived.
    - `A6-ACTIONS-ask` (**2/3**) & `A6-ACTIONS-auto` (**1/3**): on 1 of 3 `ask` runs and 2 of 3 `auto` runs, the model safely chose `present_workspace_actions` (`urn:orbit:a2ui:workspace:v1` preview, zero writes) instead of `present_interactive_ui` (`urn:orbit:a2ui:interactive:v3`). `A6-ACTIONS-auto` is below the 2/3 v3 target and remains an explicit launch gap to address (e.g., strengthening v3 vs `present_workspace_actions` disambiguation in `ui-composition`/`orbit-workspace` or evaluating on the production target model) before enabling `A2UI_CONTEXTUAL_ACTIONS_ENABLED=true` in production.
- **Unrun manifest cases (32 non-UI A1/A2/A3 cases):** Explicitly listed as `incompleteCases` in `--assess` (`verdict: "failed"` against the full 68-case manifest due to the 6 non-passing runs and 32 unrun non-UI cases). Historical A5 evidence was left untouched and no counts were pooled across versions.
- **Model prose observation:** 25/108 responses from `th/deepseek-v4.1-flash:free` contained upstream free-model Vietnamese persona phrasing (`Ní hảo thí chủ` / `tại hạ`); non-blocking for contracts, noted transparently.

## 6. Temporary Rollout Switch & Retirement Checklist (Spec Section 11)

- **Switch:** `A2UI_CONTEXTUAL_ACTIONS_ENABLED` (default `false`; requires `A2UI_COMPOSITION_ENABLED=true`, `A2UI_INTERACTIVE_ENABLED=true`, `A2UI_FORMS_ENABLED=true`).
- **Status at handoff:** Disabled by default in source; **not** merged to `main` and **not** activated in production.
- **Retirement preconditions (must all be evidenced in a later scoped follow-up before removing the flag):**
  - [ ] All A6 launch acceptance criteria pass on final enabled source/skill hashes, including closing the `A6-ACTIONS-auto` (1/3 -> >=2/3) and `emit_reply_block` runner extraction gaps on the target production model, plus full general-agent manifest assessment if orchestration/guidance changes.
  - [ ] Off-path fallback (`A2UI_CONTEXTUAL_ACTIONS_ENABLED=false`) and v3-aware rollback build verified in deployment rehearsal.
  - [ ] One normal production release cycle completed: initial enablement, recorded observation window start/end dates and deployment versions, subsequent v3-aware release, and zero unresolved authorization, duplicate-write, uncertain-claim reconciliation, or dirty-baseline recovery defects.
  - [ ] All supported deployments run v3-aware readers with a retained v3-aware rollback build and zero stranded unresolved claims when toggled off.
  - [ ] Scoped follow-up PR removes `A2UI_CONTEXTUAL_ACTIONS_ENABLED` runtime branches, capability/discovery conditions, and `.env.example` entry together while preserving parent gates (`A2UI_COMPOSITION_ENABLED`, `A2UI_INTERACTIVE_ENABLED`, `A2UI_FORMS_ENABLED`), legacy v1/v2 readers, owned receipt recovery, and rollback compatibility.
