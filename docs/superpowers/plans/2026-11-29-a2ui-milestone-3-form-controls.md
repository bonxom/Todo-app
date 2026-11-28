# A2UI Milestone 3 Form Controls Implementation Plan

> **For agentic workers:** Use `superpowers:executing-plans` inline, task by task. Do not delegate without user authorization. This is a new plan pending design/spec review; do not resume implementation until the user agrees. Checkboxes below describe new work, not the historical plan's completion state.

**Goal:** Complete and verify Milestone 3 form editing and task preview against the new acceptance criteria, reusing the implementation at `d3e6e5b`.

**Architecture:** Keep server-owned v2 bindings and shared task commands/queries. Feature-owned sessions coordinate controls, drafts, validation, version conflict recovery and exact retries. Extend existing unit/integration/live-browser tests rather than introducing a second task or form engine.

**Tech Stack:** pnpm@11.21.0, TypeScript, Express/Mongoose/Zod, React/TanStack Query, A2UI v0.9 with packages 0.15.0, Vitest and Playwright.

**Spec:** [2026-11-29 Milestone 3 Form controls](../specs/2026-11-29-a2ui-milestone-3-form-controls.md). Historical documents remain unchanged.

## Global constraints

- Scope is the whole Milestone 3. Milestones 1–2 are accepted dependencies; Milestone 4 is outside implementation scope.
- Use existing business ownership, transactions, statistics and receipt logic. No arbitrary HTTP handlers, extra receipt store or task engine.
- Keep the pinned pnpm/A2UI versions; no upgrades and no real environment files or credentials in changes.
- Preserve v1 request/response contracts, stored data and proposal restrictions. Retain `TASK_VERSION_CONFLICT` and the current discriminated v2 response.
- Controls remain in shared code with injected callbacks; feature code owns API access/session state. Use existing query key factories.
- Surface budgets: 4 forms, 8 fields/form, 10 actions, 100 nodes, depth 10, 128 KiB, 16 messages. Draft budgets: 20 surfaces/account session and 64 KiB/conversation including baselines/frozen payloads.
- Implement only after spec/plan agreement. For each missing behavior, write the test, observe the intended failure, then implement and verify.
- Preserve all current uncommitted edits. Review the early patch against this plan before keeping it; do not infer completion from its existence.

## Preparation

- [x] Obtain agreement on the new spec, especially complete field maps, current v2 response compatibility and conflict/discard semantics.
- [x] Stay on user-requested branch `chore/a2ui-milestone-3-review`. Record `git status --short --branch` and starting SHA; do not overwrite unrelated work or switch another branch.
- [x] Create a separate execution ledger for this new plan; do not reuse the old plan's scratch ledger.
- [x] Inventory existing tests against F1–F9. For existing behavior, run regression tests rather than deleting/reimplementing working code. For gaps, use red-first cases below.
- [x] Use loopback MongoDB only, unique disposable database names and a replica set. Current local test instance is at `mongodb://127.0.0.1:27034/`; confirm availability before use. Leave the normal backend/frontend and other services alone.

## Task 1: Reconcile v2 contracts and authorization coverage

**Files:** `backend/types/A2UI/IUiForm.ts`, `backend/validations/A2UI/formUiValidation.ts`, `backend/services/A2UI/formUiService.ts`, `backend/services/A2UI/formActionService.ts`, `backend/services/A2UI/uiActionService.ts`, `frontend/src/shared/services/uiActionService.ts`, `frontend/src/shared/types/A2UI/uiForm.ts`; corresponding schema/preparation/dispatch/adapter tests and form fixtures.

**Interfaces:** `formUiService.prepare(spec, user)` returns a stored surface; `formUiService.compile(stored)` returns its envelope. `formActionService.execute(binding, formDef, rawInput, location, user)` returns the spec's existing `kind`-discriminated `UiFormResult`. `uiActionService.submitForm(location, input)` validates that response without changing v1 `submit`.

- [x] Add contract tests rejecting incomplete purpose maps, duplicate/mismatched controls, forged mappings, invalid options and prototype keys. Use the existing full edit fixture and remove one required field to create a negative case:

```ts
const invalid = structuredClone(validEditSpec);
delete invalid.forms.edit.fields.priority;
expect(formSurfaceSpecSchema.safeParse(invalid).success).toBe(false);
```

- [x] Run from backend: `pnpm exec vitest run validations/test/formUiValidation.test.ts services/test/formUi.test.ts`. Observe missing constraints failing before changing types/schema; then require complete maps, preserving stored-surface safety checks. Update affected fixtures intentionally, with full controls for each mapped field.
- [x] Extend real endpoint integration coverage: unauthenticated caller, foreign conversation/task, deleted target, unknown action ID, incomplete/extra values, wrong enum/type, missing/forbidden timestamp, unfinished turn and v1 rejecting v2 values. Assert rejected writes leave task/receipt/stat state unchanged.
- [x] Run backend: `ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm exec vitest run services/test/formAction.integration.test.ts controllers/test/formActionController.test.ts services/test/uiAction.integration.test.ts`. Fix only failures demonstrated by the new tests; preserve shared command behavior.
- [x] Add frontend adapter cases rejecting mismatched request/action identity and malformed task/preview responses; validate response kind/result destination at the binding consumer. Add a successful edit and preview case using the actual discriminated schemas. Run `pnpm exec vitest run src/shared/services/test/uiActionService.test.ts` from frontend, red then green.
- [x] Verify preview ownership/filter/page size and zero writes/receipts using real database state, not only a mocked update method. Confirm recent outcomes contain saved edits but exclude previews.
- [x] Review the scoped diff and commit after its tests pass: `feat(a2ui): enforce milestone 3 form contracts`.

## Task 2: Complete validation and conflict recovery

**Files:** `frontend/src/features/tasks/hooks/A2UI/useUiForm.ts`, a feature-local `uiFormValidation.ts` if extraction keeps the hook focused, `frontend/src/features/tasks/components/chat/A2UI/FormSurfaceMessage.tsx`, `frontend/src/shared/A2UI/formComponents.tsx`, both `agent.json` locales; hook/protocol tests.

**Interfaces:** Existing `onFieldChange(formKey, fieldKey, value)`, `submitForm(actionId, formKey)`, `keepEditing(formKey)` remain. `discardFormChanges(formKey): Promise<void>` may read the existing `taskService.getTaskById(taskId)` only after explicit discard. The hook continues returning per-form session state and A2UI data patches.

- [x] Review the existing unfinished patch and its six observed red cases; keep only behavior consistent with the new spec. Add remaining boundaries: title whitespace/201 chars, search 201 chars, invalid priority/status, noninteger/out-of-range Slider. Assert invalid Buttons are disabled and no request is sent. Example:

```ts
act(() => result.current.onFieldChange("edit", "taskTitle", "   "));
expect(result.current.actionStates.saveEdit.disabled).toBe(true);
await act(async () => result.current.submitForm(actionId, "edit"));
expect(submitSpy).not.toHaveBeenCalled();
```

- [x] Run focused hook tests red, then implement validation from fixed role policies and compiler metadata. Reject changes to undeclared field keys. Editing a field clears that field's server error while retaining unrelated field errors.
- [x] Cover 400 and 422 separately. Only exact `values.<declaredFieldKey>` errors reach that form's controls; unknown paths stay form-level. Assert values survive, another form remains usable and focus reaches the first invalid control after a rejected submission.
- [x] Test conflict recovery with a mocked authenticated task read (the network boundary): current task title/priority/version replace the draft only on explicit discard. Keep editing preserves values/version. Read failure, deleted target, account switch and edits made during the read cannot lose newer draft state.
- [x] Implement the guarded read and baseline replacement. A successful save uses returned normalized task values, not untrimmed submitted values. Keep new request identity for each later intent.
- [x] Run frontend: `pnpm exec vitest run src/features/tasks/hooks/A2UI/test/useUiForm.test.tsx src/shared/A2UI/test/formProtocol.test.tsx src/shared/services/test/httpClient.test.ts src/shared/services/test/apiError.test.ts`. Confirm all new cases green and no v1 regressions.
- [x] Review and commit: `fix(a2ui): validate drafts and load latest after conflicts`.

## Task 3: Prove bounded sessions and exact retry lifecycle

**Files:** `frontend/src/features/tasks/hooks/A2UI/uiFormSession.ts`, `useUiForm.ts`, `frontend/src/features/agent/agentSessionContext.ts`, `AgentSessionProvider.tsx`, `useAgentNavigation.ts`, `FormSurfaceMessage.tsx`; session/hook/navigation tests.

**Interfaces:** Session entries retain `values`, `baseline`, `baseUpdatedAt`, `dirty`, `errors`, `pending`, `conflict`, `generation`. `storeUiFormSession(map, conversationId, surfaceId, entry)` reports capacity refusal. Account revision, conversation, turn, surface and form identity bound reuse. Do not store drafts in browser persistence.

- [x] Add red tests for two submits in one event turn, pending handoff/unmount, response after account switch, old-generation replay, refusal at full dirty capacity, clean inactive eviction and per-conversation byte cap including frozen payloads.
- [x] Strengthen exact retry assertions to compare the complete payload, not only UUID:

```ts
const original = structuredClone(submitSpy.mock.calls[0][1]);
await act(async () => result.current.retryForm("edit"));
expect(submitSpy.mock.calls[1][1]).toEqual(original);
```

- [x] Run frontend: `pnpm exec vitest run src/features/tasks/hooks/A2UI/test/uiFormSession.test.ts src/features/tasks/hooks/A2UI/test/useUiForm.test.tsx src/features/agent/test/useAgentNavigation.test.tsx`. Confirm each new lifecycle test fails for its named missing behavior before changing session coordination.
- [x] Make the shared session authoritative before async dispatch; freeze only the submitting form. Persist completion across handoff, reject stale generations/accounts and avoid overwriting newer edits. Enforce capacity on every state path that grows stored data, including pending snapshots and results; prevent silent eviction of active/dirty/pending sessions.
- [x] Provide a reachable explicit discard action for a dirty form even without a version conflict, so capacity refusal can be resolved. Clearing/discarding a pending uncertain write must not create a fresh write intent accidentally.
- [x] Rerun the lifecycle suite green and run existing account/cache isolation regressions identified in preparation. Review and commit: `fix(a2ui): preserve bounded form sessions across retries and handoff`.

## Task 4: Expand real-API browser acceptance

**Files:** `frontend/e2e/ui-forms-live.spec.ts`, `frontend/playwright.forms.config.ts`, `backend/scripts/seed-interactive-action-test.ts` only when fresh independent fixtures are necessary. Use existing v1/block/proposal regression specs.

**Interfaces:** Seed server at `127.0.0.1:4011`, unique disposable database and metadata at `/tmp/orbit_ui_action_live_seed.json`; fresh frontend on 5011 via `ORBIT_LIVE_FRONTEND_PORT=5011`, because normal frontend 5000 may already be in use. No external model calls.

- [x] Start from backend: `ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ A2UI_FORMS_ENABLED=true CHAT_BLOCK_MESSAGES_ENABLED=true pnpm exec tsx scripts/seed-interactive-action-test.ts serve`. Check fixture metadata exists before running tests so skips cannot be mistaken for success.
- [x] Correct the old stale-conflict assertion: after an ordinary API update to `Modified externally`, explicit discard must load that title; a subsequent edit/save must succeed with the refreshed timestamp.
- [x] Add independent fixtures for lost-response retry and consecutive saves. Use Playwright to let a real action commit, drop only its response and retry. Assert identical request body, one logical receipt/effect and unchanged stats on replay. Do not mock a successful API mutation.
- [x] Observe no action/query request while typing, selecting or changing Slider with pointer/keyboard. Submit then verify limit/status/search and exclusion of a foreign-owned matching task. Cover query empty/error states independently.
- [x] Exercise invalid edit, 400/422 feedback, conflict keep/discard, dirty route guard, popup/full-page handoff while pending, account switch and two independent forms. Verify visible results and actual API state.
- [x] Exercise desktop and 390px mobile in light/dark, keyboard Input/Select/Slider/Button and Vietnamese IME behavior. Capture screenshots for changed interaction/error states; inspect for hidden controls or overflow.
- [x] Run frontend: `ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.forms.config.ts`. Require all intended scenarios to execute with zero skipped tests. Run relevant v1/proposal/block regressions below with independent fixtures where needed.
- [x] Stop the seed server gracefully so it drops only its disposable database and removes metadata. Do not stop the user's normal services. Commit verified browser tests: `test(a2ui): cover milestone 3 form acceptance with real APIs`.

## Task 5: Verification and documentation handoff

**Files:** These two new documents for execution evidence; `docs/agent-chat-architecture.md` and `docs/a2ui-task-proposals.md` only after implementation for accurate API/operator guidance. Leave historical 2026-11-28 spec/plan unchanged. Any roadmap status edit must state actual evidence and stays within Milestone 3.

- [x] Run shared-command compatibility from backend: `ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm exec vitest run services/test/taskCommand.test.ts services/test/taskCommand.integration.test.ts mcp/test/writes.integration.test.ts`.
- [x] Run backend `ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm test`. The pre-review broad run has two unconfirmed 5s integration timeouts; investigate through focused reruns before attributing them. Do not silently increase global timeouts, omit failures or expand into Milestone 4 feature work.
- [x] Run frontend `pnpm test`, then the live form suite and `pnpm exec playwright test e2e/ui-composition.spec.ts e2e/task-proposals.spec.ts`. Run the existing live v1/block configurations against fresh seed fixtures where affected.
- [x] Run `pnpm run lint` then `pnpm run format:check` in each affected package; fix only scoped issues. Run `pnpm run build` in both packages (backend type-check; frontend type-check and Vite build). Keep individual results and warnings.
- [x] Review all changes against F1–F9, access/ownership checks, replay identity, draft isolation, shared/feature import direction and both language strings. No merge or push is part of this plan.
- [x] Update guidance to the actual `values`/`baseUpdatedAt`, `TASK_VERSION_CONFLICT` and discriminated response contract; document default-off rollout and manual seed setup. Record exact commands, counts, browser scenarios and remaining gaps in these new documents.
- [x] Report full tests as passed only when required automated checks and personally observed browser flows pass. Otherwise state failed or incomplete, name the checks and leave affected acceptance criteria unchecked. Commit delivery documentation after checks are recorded.

## Acceptance mapping

| Criteria | Tasks      |
| -------- | ---------- |
| F1       | 1, 2, 4, 5 |
| F2       | 1, 2, 4    |
| F3       | 1, 2, 5    |
| F4       | 1, 2, 5    |
| F5       | 1, 3, 4    |
| F6       | 1, 3, 4    |
| F7       | 2, 3, 4    |
| F8       | 2, 4       |
| F9       | 1, 4, 5    |

## Current execution state

Completed on branch `chore/a2ui-milestone-3-review` (starting SHA `d3e6e5b`):
- `d96e829` (`feat(a2ui): enforce milestone 3 form contracts`)
- `e6b5e0c` (`fix(a2ui): validate drafts and load latest after conflicts`)
- `8c4f442` (`fix(a2ui): preserve bounded form sessions across retries and handoff`)
- `49774df` (`test(a2ui): cover milestone 3 form acceptance with real APIs`)

Verified after final code edits:
- Backend compatibility: `ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm exec vitest run services/test/taskCommand.test.ts services/test/taskCommand.integration.test.ts mcp/test/writes.integration.test.ts` — 3 files, 25/25 passed.
- Backend full suite: `ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm test` — 109 files, 852/852 passed.
- Frontend full suite: `pnpm test` — 126 files, 702/702 passed.
- Lint, format:check, build: passed in both `backend/` (0 errors, 22 pre-existing warnings) and `frontend/` (0 errors, 0 warnings).
- Playwright: `playwright.forms.config.ts` (`ORBIT_LIVE_FRONTEND_PORT=5011`) 9/9 passed (0 skipped); `playwright.blocks.config.ts` (`ORBIT_LIVE_FRONTEND_PORT=5011`) 4 passed, 1 skipped (test 5 requires `ORBIT_REPLY_PROVIDER_FIXTURE=true`); `e2e/ui-composition.spec.ts e2e/task-proposals.spec.ts e2e/interactive-task-actions.spec.ts` 13/13 passed.
