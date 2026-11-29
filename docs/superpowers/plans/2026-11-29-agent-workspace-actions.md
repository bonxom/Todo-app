# Agent workspace actions implementation plan

**Spec:** [Workspace actions](../specs/2026-11-29-agent-workspace-actions.md). Design was agreed through the user interview; the user authorized implementation. Create this plan before source changes. Preserve previous specs/plans.

**Execution:** Use `executing-plans`, TDD and `dispatching-parallel-agents` for the two disjoint implementation domains below; no overlapping file ownership. Root owns transport/agent integration and final verification. Work in the user-selected branch; preserve existing changes. No dependency upgrades or deployment.

## Shared interfaces fixed before implementation

- `backend/validations/workspaceValidation.ts`: export `workspaceCommandSchema`, `workspaceBatchSchema`, `WorkspaceCommand`, `WorkspaceBatch`. Strict actions/data/id/changes, safe unique key, max 20 operations, typed `$key` references.
- `backend/services/workspaceCommandService.ts`: `execute(input: WorkspaceBatch, context: TaskCommandContext): Promise<WorkspaceBatchResult>`, result `{ outcome: 'succeeded' | 'partial', results: Array<{ key, action, resource?: Record<string, unknown>, deleted?: boolean }>, failed?: { key, code, message } }`. Reuse task services/receipts, no whole-workflow atomicity claim.
- Workspace public data in A2UI root `updateDataModel.value.workspace`: `{ resource: 'tasks'|'projects'|'categories'|'changes', title: string, rows: Array<Record<string, unknown>>, projects: Array<{id,name}>, categories: Array<{id,name}>, commands?: WorkspaceCommand[], state: 'ready'|'applied'|'cancelled'|'partial', result?: WorkspaceBatchResult }`. Row IDs use `id` and task `updatedAt` for preconditions. Server prepares actual data. No model-authored snapshots.
- `POST .../workspace-actions`: body `{ requestId, action, ids?, changes?, commands? }`, strict per action; response `{ workspace: WorkspaceView, result?: WorkspaceBatchResult }`. `commands` edits preserve action/key/id/ref wiring. Identity/owner/bound-row checks remain server-side.
- Frontend `WorkspaceSurfaceMessage({ surface, conversationId, turnId, disabled? })` extracts and strictly validates the public root workspace data, renders native editable write previews only; non-change resources use Markdown fallback, calls the action route and invalidates existing query factories. Root wires it into `UiSurfaceMessage` by catalog `urn:orbit:a2ui:workspace:v1`.

## Task 1: Shared workspace commands and MCP tools

**Owner:** backend implementation worker; do not edit `agentService.ts`, A2UI surface types/validation/presentation, AI routes or frontend.

**Files:** new `backend/validations/workspaceValidation.ts`, `backend/services/workspaceCommandService.ts`, workspace tests, MCP project/category read/write modules and workflow module; modify `backend/mcp/tools.ts`, tool exports, `backend/skills/policy.ts`, and existing receipt repository only for additive resource receipt support.

- [x] Read the spec, backend architecture, engineering conventions, shared task commands, project/category services, MCP registration/scope/error patterns and receipt transactions.
- [x] Write red tests for project/category create/update/delete/read through actual MCP; assert owner/scope/default-category protection, name conflicts, lifecycle/delete hooks and same-key replay.
- [x] Write strict union tests and replica-set workflow cases: create project + five tasks with `$projectKey`; reject forward/wrong-kind/prototype references; stop on failure; same batch retry resumes without duplicates. Check real documents/receipts/stats.
- [x] Run focused schema/command tests and observe red. Implement the finite adapter: task steps invoke existing task commands; project/category steps transact through existing services and receipt collection. Run beforeWrite guards. Do not nest independent task transactions in an outer workflow transaction.
- [x] Register get/create/update/delete project/category plus `orbit_apply_workspace` with strict schemas, consistent outputs and existing scoped USER write exposure. Add core skill policy entries. No generic endpoint tool.
- [x] Run `ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm exec vitest run services/test/workspaceCommand.integration.test.ts mcp/test/workspaceTools.test.ts` from backend, plus schema tests and relevant MCP regressions. Report red/green evidence and changed files; do not commit another worker's edits.

## Task 2: Remove filter UI; retain write previews and contextual controls

**Owner:** frontend worker. Root owns UiSurfaceMessage routing. Latest user correction overrides the initial result-grid proposal: build no fixed results table and no replacement query UI.

**Files:** workspace types/schema/action service, `WorkspaceSurfaceMessage.tsx` and tests; historical `FormSurfaceMessage.tsx`, locale strings and existing query invalidation helper.

- [x] Write failing tests for absence of preview-only and mixed-surface search/status/Slider/Find/result controls, zero automatic/hidden query, and preservation of genuine edit controls.
- [x] Remove historical filter UI. Ordinary result surfaces fall back to existing MarkdownText; agent read/search responses use text/Markdown. No fixed read-result rows, grids, selection toolbar or row-menu replacement.
- [x] Write failing tests for the compact changes-only surface: editable command values, server-owned target names, Apply/Cancel and exact frozen retry after uncertainty/partial result, including reload and stale-account isolation.
- [x] Implement only write preview/action controls from bound commands. Keep English/Vietnamese strings, native controls, mobile/theme/focus behavior and existing query-factory invalidation.
- [x] Run focused frontend Vitest red→green, then full frontend tests/typecheck/scoped lint/format; report exact results. No browser claims before root verification.

## Task 3: Backend workspace surfaces, actions and Ask/Auto enforcement

**Owner:** root; consumes Task 1 adapter and Task 2 renderer. Additive integration files are root-owned.

**Files:** new workspace A2UI type/validation/service/controller modules; extend stored surface union, validators and presentation; AI action route; `agentService.ts`/UI tool guidance, history/block projection; integrate frontend `UiSurfaceMessage`.

- [x] Write red tests for preparing server-backed write previews and owned target/reference labels, singular/block/history persistence and unknown-client fallback; malicious snapshots/foreign resources must fail.
- [x] Add `present_workspace_actions` tool with strict typed-command inputs for write previews/contextual actions; read/search outputs use ordinary text/Markdown. Server preparation performs read/validation only. Intercept Ask mutations before actual MCP dispatch and return one frozen workspace preview. Include legacy task writes and new entity/workflow writes; prevent bypass through parallel calls or proposal continuations. Auto executes through the shared tools.
- [x] Test Ask attempts leave business data unchanged, Auto commits, direct UI actions bypass Ask preview and read/search has no approval prerequisite. Keep grill_user available in both modes and strengthen instructions to clarify missing essential details.
- [x] Implement owned completed-surface `workspace-actions` handler. Bind selected rows to stored IDs, reject forged fields/action/reference/count changes, use task preconditions and validated reference services. Preview Apply uses surface-derived stable keys, Cancel blocks Apply, response/reload reflect outcome. Return partial results honestly and preserve replay on lost responses.
- [x] Wire workspace catalog into singular/block presentation and feature renderer without weakening old catalog validators. Remove model exposure of `tasks.preview` filter authoring and replace guidance with direct workspace query. Historical preview-only rendering remains compatible.
- [x] Run focused backend/agent/persistence/action and frontend routing tests red then green. Review integration against W1–W8.

## Task 4: Real-API browser verification and delivery

**Files:** extend disposable seed or new workspace seed, new `frontend/e2e/workspace-actions-live.spec.ts`/Playwright config and agent fixture scenarios; update operational docs and these new artifacts with exact evidence.

- [x] Add deterministic provider/browser fixtures for Auto workflow, Ask preview with no pre-confirmation writes, inline edits/Apply, Cancel, ambiguity menu, project/category read/write, bounded bulk tool workflows, lost-response retry and cross-account isolation. Do not rely on an external model or mock successful business writes.
- [x] Use the existing disposable loopback replica set, API port 4011 and fresh frontend port 5011 (leave normal app services alone). Require seed metadata and zero skipped intended scenarios. Verify actual REST state, receipt replay and normal app views after actions; do not add a fixed result grid.
- [x] Personally run the affected browser flows at desktop/mobile in light/dark, including keyboard focus and absence of the removed form; inspect screenshots. Exercise v1/v2/proposal/block regressions.
- [x] Run backend `ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm test` and frontend `pnpm test`; record failures individually and investigate without silently broadening scope or hiding failures.
- [x] Run `pnpm run lint`, `pnpm run format:check`, then `pnpm run build` in both packages. Scoped formatting only; no real credentials or environment changes. Run `git diff --check` and review authorization, retries, partial results and supported UI states.
- [x] Record exact commands/counts/browser observations and remaining gaps. Stop disposable fixtures gracefully. Leave work on the requested branch; no push, merge or publish.

## Completion mapping

W1/W2 → Task 1 and 4; W3/W4 → Task 3 and 4; W5/W6 → Task 2–4; W7 → Task 2–4; W8 → all tasks. Existing implementation is not completion evidence. New behavior requires observed red→green plus the relevant real-API browser pass before reporting it tested.

## Execution and verification state

- Tasks 1–4 implemented, reviewed against `.superpowers/workspace-review-report.md` (P1 frozen intent crash recovery and atomic history projection, P2 strict editable field set binding in `bindEditedCommands`, P2 conflicting filter/legacy Ask guidance removal), polished with unified `.a2ui-glass-shell` liquid-glass surfaces and swipeable Slide Deck / Compact List navigation, and verified on `chore/a2ui-milestone-3-review`:
  - `cd backend && ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm test --maxWorkers=2`: **116 files, 893/893 passed**.
  - `cd frontend && pnpm test`: **129 files, 721/721 passed**.
  - `cd backend && pnpm run format:check && pnpm run lint && pnpm run build`: passed (22 pre-existing `no-explicit-any` warnings in `chatStreamController.ts`, `chatStreamController.test.ts`, `chatRunService.test.ts`, `chatStreamingHttp.integration.test.ts`, `taskProposalActions.test.ts`).
  - `cd frontend && pnpm run format:check && pnpm run lint && pnpm run build`: passed.
  - Playwright live/E2E (`27034` disposable DBs, ports `4011`/`4012`/`5011`, all cleaned up afterwards): `playwright.workspace.config.ts` (**7/7 passed** after Slide Deck UI update, with desktop/mobile dark visual inspection), `playwright.forms.config.ts` (**9/9 passed** after liquid-glass update), `playwright.blocks.config.ts` (**5/5 passed** with `ORBIT_REPLY_PROVIDER_FIXTURE=true`), `e2e/ui-composition.spec.ts e2e/task-proposals.spec.ts --workers=2` (**8/8 passed**).
  - `git diff --check`: passed.
