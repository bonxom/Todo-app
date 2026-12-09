# A6 Contextual Forms and Workspace Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task after approval. Steps use checkbox (`- [ ]`) syntax for tracking. Do not start implementation merely because this plan exists.

**Goal:** Deliver focused editable forms and finite task/project/category actions while retaining Orbit's existing business execution and authorization contracts.

**Architecture:** Add `urn:orbit:a2ui:interactive:v3` beside unchanged v1/v2 catalogs. Reuse the existing UI action endpoint, A2UI host, form/action sessions, workspace command executor, command receipts and WorkspaceAction collection. Separate authoritative baselines from unsaved AI drafts; use an atomic per-action claim with per-request decisions, explicit receipt reconciliation and explicit task-baseline recovery.

**Tech Stack:** Existing Node 22, pnpm 11.21.0, Express 5, Mongoose transactions, backend Zod 4, React 19, frontend Zod 3, TanStack Query, A2UI v0.9, Vitest and Playwright. No new dependencies.

**Spec:** [A6 contextual forms and workspace actions](../specs/2026-12-07-general-agent-a6-contextual-actions-design.md), revised 2026-12-08 at `7f5d74c`.

**Status:** Proposed for review. This document authorizes no code changes, provider spending, rollout or flag retirement. Baseline: docs branch `7f5d74c`, product source main `e83846d99e8ec25a8184c1e1f7f9beee9afa1772`.

## Global constraints

- Follow [development workflow](../../workflow.md), [backend architecture](../../architecture/backend.md), [frontend architecture](../../architecture/frontend.md), [conventions](../../conventions.md) and [UI/UX guide](../../design/ui-ux.md). Preserve unrelated work. Execute later in an isolated feature worktree/branch; do not implement on main or this docs branch.
- New catalog ID: **`urn:orbit:a2ui:interactive:v3`**, still protocol `v0.9`. Keep v1/v2 stored schemas, seeds, result shapes and behavior unchanged.
- Keep maximum 4 forms, 8 fields per form, 10 actions, 100 total components, depth 10, 128 KiB surface payload and existing reply limits. Keep the 16 KiB action request limit, 20 retained form surfaces and 64 KiB serialized drafts per conversation.
- Values for v3 are bounded strings or `null`; legacy numbers remain confined to legacy schemas. No arbitrary objects, paths, scripts, endpoints, validators, actions or model-defined option lists.
- Use exactly the nine existing task/project/category create/update/delete operations. V3 forms submit one resource/command independently; existing workspace previews retain bulk/dependency/reference behavior.
- Preserve authenticated USER-only operations, source ownership, completed source-turn requirement, assignment/lifecycle guards, domain validation, explicit submission, Ask interception, Auto direct writes, task proposals and restricted continuations.
- Baseline/version are authoritative; proposed `initialValues` modify unsaved `values` only. Keep dirty/frozen drafts and existing account/generation guards.
- Preserve existing project/category last-write-wins patch behavior. Add no version fields, generalized compare-and-swap, new resource locks, direct repository CRUD or broad REST/MCP refactor.
- Reuse command receipts as business truth and WorkspaceAction as UI intent storage. No new collection, nested business transaction, execution framework, rollback promise or automatic partial-retry engine.
- The temporary default-off `A2UI_CONTEXTUAL_ACTIONS_ENABLED` also requires composition + interactive + forms. This delivery records its retirement checklist; removing it requires later rollout evidence and a separate scoped change.
- Keep hotfixed docked clarification, slide/list proposal/workspace previews, bounded/glass forms, A5 task rows, suggestions, progressive delivery, localization and accessibility.
- Every implementation commit includes its owning tests and fresh verification evidence. Record RED then GREEN; skipped MongoDB/browser/provider cases are incomplete, never passed.

## 1. File and interface map

Paths below are repository-relative. Files marked **new** do not exist at planning time. New v3 modules isolate incompatible unions; the host, sessions and business executor remain shared.

| Responsibility                                       | Files                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V3 authoring/stored/public contracts                 | **new** `backend/types/A2UI/IContextualUi.ts`, **new** `backend/validations/A2UI/contextualUiValidation.ts`, **new** `frontend/src/shared/types/A2UI/contextualUi.ts`, **new** `frontend/src/shared/A2UI/contextualSchema.ts`; existing `backend/services/agentUiService.ts` (parser-only opt-in), `IUiSurface.ts`, `IReplyBlock.ts`, frontend `domain.ts`, `replyBlocks.ts`, `uiForm.ts` only at union/session boundaries |
| Preparation/compilation and value-to-command mapping | **new** `backend/services/A2UI/contextualUiService.ts`; reuse `compilePresentationNode`, existing DTO mappers and workspace validation. Keep the finite field policy in the v3 validation module; do not create a second schema registry.                                                                                                                                                                                  |
| Atomic intent and execution adapter                  | **new** `backend/repositories/A2UI/contextualActionRepository.ts`, **new** `backend/services/A2UI/contextualActionService.ts`; extend existing `models/A2UI/WorkspaceAction.ts`, reuse `taskCommandRepository`, `workspaceCommandService` and its transaction/receipt path                                                                                                                                                 |
| Authoring/runtime/read projection                    | `agentUiService.ts`, `agentService.ts`, `conversationTurnService.ts`, `replyPresentationService.ts`, `replySurfaceUpdateService.ts`, `services/A2UI/{uiActionService,uiPresentationService}.ts`, `services/conversationService.ts`, `repositories/chatStreamRepository.ts`, `utils/conversationView.ts`, affected stored/public validators and existing controller/route                                                   |
| Renderer/controls/sessions                           | Existing `shared/A2UI/{formCatalog,formSchema,surfaceUpdate}.ts`, `formComponents.tsx`, `features/tasks/components/chat/A2UI/{UiSurfaceMessage,FormSurfaceMessage,InteractiveSurfaceMessage}.tsx`, `hooks/A2UI/{useUiForm,uiFormSession,uiFormValidation,useUiAction}.ts`, `features/agent/agentSessionContext.ts`, `shared/services/uiActionService.ts`, shared DateTimeInput and date utilities                          |
| Guidance/config/evidence                             | `backend/config/A2UI/composition.ts`, `backend/.env.example`, developer skill files/manifests, existing live fixture scripts, Playwright specs, evaluation runner/manifest/tests, engineering docs and a new A6 review/evidence artifact                                                                                                                                                                                   |

### V3 contracts shared across tasks

Define the exact finite role/purpose/action unions in Task 1. The following names are plan interfaces, not an extensible plugin API:

```ts
type ContextualValue = string | null;
type ContextualValues = Record<string, ContextualValue>;
type ContextualBaseline = {
  values: ContextualValues;
  baseUpdatedAt?: string; // only task.edit
};
type ContextualSubmitInput = {
  requestId: string;
  actionId: string;
  values?: ContextualValues; // absent for fixed actions
  baseUpdatedAt?: string;
};
// Spec section 7 supplies the nine-operation discriminated union.
// Binding adds server-generated id/key; it never accepts browser commands.
type ContextualActionLocation = {
  conversationId: string;
  turnId: string;
  surfaceId: string;
};
```

`ContextualSurfaceSpec` has explicit `catalogId`, fallback/components/displayData/forms/actions. `StoredContextualSurface` stores that validated spec, generated bindings, `formBaselines` and `formDrafts` separately. `formDrafts` is the validated original proposal overlay, not persisted unsent user edits. `ContextualActionResult` is `{ requestId, actionId, kind, result }`, using the existing one-command WorkspaceBatchResult and per-kind resource validation.

`ContextualActionResolution` is a public, strictly validated discriminated union of `ready | applying | uncertain | committed | rejected`. Unresolved admitted attempts expose only their owned exact frozen submission and safe recovery metadata; committed exposes a validated result; rejected exposes a safe terminal error. Never expose raw commands, database exceptions or generation/claim authority to the model/browser.

Compiled root layout reuses `/display`, `/forms/<formKey>/values`, `/formState/<formKey>` and `/actionState/<key>`. Add v3 baseline/proposal/recovery metadata inside formState and an app-owned `/actionRecovery/<key>` map. Do not represent baselines as submitted values or hide them inside arbitrary display data. Add this new root to presentation-update immutability checks.

## 2. Task 1 — Finite v3 contract, preparation and command mapping

**Acceptance:** A6-01–03, A6-05–07, A6-12–13, A6-17 (backend portion).

**Files:** Create the four v3 contract/schema files and `backend/services/A2UI/contextualUiService.ts` above. Add **new** `frontend/src/test/fixtures/a2ui-contextual-v3.json`, **new** `backend/validations/test/contextualUiValidation.test.ts`, **new** `backend/services/test/contextualUi.test.ts`, **new** `frontend/src/shared/A2UI/test/contextualProtocol.test.tsx`. Extend `backend/types/A2UI/IUiSurface.ts` only when the stored union is needed; do not advertise authoring yet.

**Interfaces produced:** Extend `parseInteractiveOrFormUiToolInput(input, includeForms, includeContextual = false)` with an explicit v3 branch only when both opt-ins are true; existing two-argument callers remain unchanged until Task 3. Also export `contextualSurfaceSpecSchema`, `storedContextualSurfaceSchema`, `contextualActionResultSchema`; `contextualUiService.prepare(raw, user, surfaceId?) -> Promise<StoredContextualSurface>`; `compile(stored, resolutions?) -> UiSurfaceEnvelope`; `mapContextualSubmission(stored, binding, input) -> WorkspaceCommand`. Frontend exports `validateContextualPayload(payload)` and strict result/resolution parsers. These functions do not execute writes.

- [ ] Write a focused RED in `backend/services/test/agentUiCapability.test.ts`: `parseInteractiveOrFormUiToolInput(v3DueDateSpec, true, true)` must accept the explicitly tagged, dueDate-only v3 input, while the existing two-argument call and incomplete untagged v2 map reject it. The current function ignores the new opt-in argument at runtime and rejects the shape, providing a behavior failure. Run `pnpm exec vitest run services/test/agentUiCapability.test.ts` before implementation. Then add strict schema/compiler tests before writing their owning code; do not count a missing-import error as sufficient RED evidence.
- [ ] Add the fixture with dueDate-only, priority-proposal, project create, category rename and fixed delete specimens; fixture targets are synthetic. Show the decisive preparation assertions in the owning test:

```ts
const stored = await contextualUiService.prepare(priorityProposalSpec, user);
expect(stored.formBaselines.edit.values).toEqual({ priority: "Medium" });
expect(stored.formBaselines.edit.baseUpdatedAt).toBe(taskVersion);
expect(stored.formDrafts.edit).toEqual({ priority: "High" });
expect(
  mapContextualSubmission(stored, stored.actionBindings[0], {
    requestId,
    actionId: stored.actionBindings[0].id,
    values: { priority: "High" },
    baseUpdatedAt: taskVersion,
  }),
).toEqual({
  key: "action",
  action: "task.update",
  id: taskId,
  changes: { priority: "High" },
  expectedUpdatedAt: taskVersion,
});
expect(writeSpy).not.toHaveBeenCalled();
```

Declare `priorityProposalSpec`, `user`, `taskVersion`, task read/write spies and IDs in this test using the existing formUi test pattern; fixture input uses `fields: { priority: "priority" }` and `initialValues: { priority: "High" }`. No fixture invents actual committed server data.

- [ ] Add table cases for each purpose's exact roles, required create title/name, one field minimum on edit, one visible control per field, one submit per form, referenced fixed actions, correct resource/action pairing, unsafe keys, limits, duplicates/orphans, extra properties, `$references`, model timestamps/options, unsupported controls and undeclared submitted keys. V3 rejects numbers; v2 Slider still reads.
- [ ] Implement finite role policy from spec: title/name Input; description Textarea; enum Select/RadioGroup; owned reference Select; dates DateTimeInput; project color ColorInput. Reuse existing Zod shapes/constraints rather than broader REST task schemas. Generate options/rules/bindings on the server. Keep raw body strings capable of 1,000 chars later without weakening per-role lengths.
- [ ] Implement owned preparation and independent baseline/proposal maps. A task status baseline may be pending, but pending is a disabled current option and cannot become a submitted update. Null description reads normalize to empty string; date/project null stays null. Reject unowned proposals/assignment IDs and invalid offsets; ordering is checked against the actual other date at command execution.
- [ ] Prepare reference options from existing owned services: cap 1,000, include the current selected ID, report truncation and enforce total bytes. Preserve assigned completed projects without offering new assignments to them. No new selector-search endpoint, hidden entity creation or CRUD call during preparation.
- [ ] Implement pure command mapping with stable `key: "action"`, strict submitted fields, no target from browser and server-captured expectedUpdatedAt for fixed task updates. Create forms submit only selected data; show consequential existing defaults. Fixed updates and deletes remain finite specs, not arbitrary command templates.
- [ ] Compile validated v0.9 surfaces with exact value/error paths, visible app-owned resource/effect summary, separate baseline/draft and safe disabled action states when resolution is unavailable. The summary is rendered by the app, not inferred from model button text.
- [ ] GREEN: run backend `pnpm exec vitest run services/test/agentUiCapability.test.ts validations/test/contextualUiValidation.test.ts services/test/contextualUi.test.ts validations/test/formUiValidation.test.ts services/test/formUi.test.ts`; frontend `pnpm exec vitest run src/shared/A2UI/test/contextualProtocol.test.tsx src/shared/A2UI/test/formProtocol.test.tsx`. At this stage contextualProtocol covers strict parsing/fixtures; actual host rendering is added in Task 4. Verify 1,000-char description and null travel across seed/compiled schemas, not just the authoring parser.
- [ ] Commit boundary C1: `feat(a2ui): define bounded contextual v3 forms and compilation`. All included tests pass; no runtime caller enables the new parser branch and no v3 authoring tool is advertised yet.

## 3. Task 2 — Atomic claims, authoritative outcomes and safe execution

**Acceptance:** A6-05–11, A6-18 (backend), authorization and lifecycle regressions.

**Files:** Create `backend/repositories/A2UI/contextualActionRepository.ts`, `backend/services/A2UI/contextualActionService.ts`, **new** `backend/services/test/contextualAction.integration.test.ts`; extend `models/A2UI/WorkspaceAction.ts`, `config/A2UI/composition.ts` (temporary execution gate), `services/A2UI/uiActionService.ts`, `validations/A2UI/uiActionValidation.ts`, `controllers/test/uiActionController.test.ts`, `controllers/test/formActionController.test.ts`. Add narrowly scoped internal failure evidence at `services/workspaceCommandService.ts` and, only where transaction provenance requires it, `repositories/taskCommandRepository.ts` / `services/taskCommandService.ts`. Preserve existing execute return values and all ordinary REST/MCP behavior.

**Interfaces consumed:** Task 1's stored schema, mapper and validated result type; existing `workspaceCommandService.execute(batch, context)` with origin/beforeWrite.

**Interfaces produced:** `contextualActionService.execute(location, input, user) -> Promise<ContextualActionResult>` and `resolutions(userId, locations) -> Promise<ReadonlyMap<string, ContextualActionResolution>>` (read/reconcile only; no business writes). Add `isUiContextualActionsEnabled()` as the conjunction of the temporary flag and all three parent gates before exposing any v3 execution branch. Repository provides `admit(scope, binding, input, command)`, `assertCurrentAttempt(attempt)`, `finishCommitted(attempt, result)` and `finishRejected(attempt, evidence)`. All mutations are serialized/conditional under existing per-user transactions; helpers never call a nested business transaction.

- [ ] RED: extend existing real source-turn/action API tests with a valid stored v3 surface. `uiActionService.execute` currently rejects that catalog. Run `pnpm exec vitest run services/test/contextualAction.integration.test.ts controllers/test/uiActionController.test.ts --fileParallelism=false` with disposable MongoDB configured. Confirm the failure comes from unsupported v3 execution, not a skipped suite or fixture setup error.
- [ ] Add the execution gate in the existing config (flag alone never grants capability):

```ts
export const isUiContextualActionsEnabled = (): boolean =>
  isUiCompositionEnabled() &&
  isUiInteractiveEnabled() &&
  isUiFormsEnabled() &&
  process.env.A2UI_CONTEXTUAL_ACTIONS_ENABLED === "true";
```

Test default-off and each missing parent before wiring it into the v3 branch; legacy execution continues through its existing gates.

- [ ] Define two namespaced record identities **in the existing WorkspaceAction collection**: `ctx-claim:<hash(full owned action scope)>` independent of requestId, and `ctx-attempt:<hash(userId, requestId)>` retaining each admitted UUID/fingerprint/terminal decision. Extend the model with an optional contextual discriminator/metadata; existing preview records and keys stay unchanged. Never append an unbounded attempt array to a claim document or delete rejected attempts to reopen a claim.
- [ ] In one claim transaction, validate the stored binding, check existing attempt identity/origin/fingerprint, conditionally acquire the action claim, assign a server attempt generation and persist frozen input/command. A retry of the current UUID returns the current attempt; a different UUID cannot replace unresolved execution. An already committed one-shot action cannot admit a fresh UUID. Repeatable edit submissions require the prior attempt resolved and an explicit changed draft.
- [ ] Execute one `workspaceCommandSchema`-validated command through the existing executor **after** the claim transaction. Use `idempotencyKey: "ui_ctx_" + input.requestId`, the full A2UI origin and a `beforeWrite` callback checking the current claim/generation inside the business transaction. A stale worker must be rejected before effects; exact concurrent retries converge on existing business receipts.
- [ ] Preserve internal failure provenance before workspace execution converts exceptions to public `partial` responses. Implement a small adapter-only failure capture at that boundary, for example an optional `onStepFailure(evidence)` third argument to `workspaceCommandService.execute`, leaving two-argument callers unchanged. Evidence is `{ error, commitDisposition: "definitive-zero-effect" | "uncertain" }`; it is never projected into ordinary MCP/REST results. Produce definitive evidence only from a proven pre-write rejection or confirmed abort with stale workers fenced. Propagate unknown-commit/network labels conservatively; error code, empty results or lack of receipt is insufficient. Do not add a general operation callback framework or duplicate domain validation in the adapter.
- [ ] Reconcile matching **business-step** receipts using current key/fingerprint/origin derivation. A workspace batch reservation is not a commit. Extract at most a small shared receipt-key helper from the current executor to prevent drift; retain existing DTO mappers and replay ownership checks. A committed result repairs only UI resolution metadata if its earlier projection was lost.
- [ ] Close a definitive rejected attempt and conditionally release its claim under the same current-generation predicate; old UUID replays return the rejection, and late workers cannot run after replacement. Keep uncertain/applying claims frozen; do not release on timeout, process restart, absent projection or unavailable receipt reads. Update success and projection monotonically; a rejection cannot override a matching commit.
- [ ] Extend `backend/scripts/seed-interactive-action-test.ts` with gated owned v3 source fixtures and snapshot visibility for the later browser RED/GREEN checks, using its current secret/loopback restrictions. Exercise real outcomes with persisted assertions, including the representative race:

```ts
const first = { requestId: randomUUID(), actionId, values: { name: "Launch" } };
const second = { ...first, requestId: randomUUID() };
await Promise.allSettled([
  uiActionService.execute(location, first, user),
  uiActionService.execute(location, second, user),
]);
expect(await Project.countDocuments({ userId: user._id, name: "Launch" })).toBe(
  1,
);
// Reconcile both responses against the owned claim and receipt; a losing UUID
// must not obtain a second execution, even if the winning response was dropped.
```

Use separate awaited barriers/spies around claim, beforeWrite, business return and metadata projection; do not rely on arbitrary sleeps. Run exact concurrent retry, different UUID race, stale worker after definitive release, and a late receipt while another request tries to claim. Simulate response loss after the real database commit without mocking the business write.

- [ ] Cover task create/status/date/assignment/delete; project create/update/status/color/delete; category create/update/delete; stats and delete hooks. Test wrong user/role/source surface, every non-completed terminal status, changed payload/origin under a UUID, protected Uncategorized, invalid assignment, duplicate names, project completion eligibility, null clears and version conflict. Force zero-effect rollback of a multi-field task command when lifecycle validation rejects; metadata must not partially commit.
- [ ] GREEN: run the new integration suite plus `services/test/formAction.integration.test.ts`, `uiAction.integration.test.ts`, `workspaceAction.integration.test.ts`, `workspaceCommand.integration.test.ts`, and relevant controller/unit tests. Verify project/category remain last-write-wins: distinct valid commands changing the same field follow existing service ordering, and no expectedUpdatedAt field appears in their schemas/DTOs.
- [ ] Commit boundary C2: `feat(a2ui): execute contextual actions with atomic claims and receipt recovery`.

## 4. Task 3 — Authoring gates, runtime and complete hydration

**Acceptance:** A6-07–10, A6-14, Ask/Auto and proposal restrictions, flag-off recovery.

**Files:** `backend/config/A2UI/composition.ts`, `backend/.env.example`, `services/{agentUiService,agentService,conversationTurnService,replyPresentationService,replySurfaceUpdateService,conversationService}.ts`, `services/A2UI/uiPresentationService.ts`, `repositories/chatStreamRepository.ts`, `utils/conversationView.ts`, `types/{IReplyBlock,IChatTurn}.ts` if its explicit envelope type needs extension, `validations/{replyValidation,chatStreamValidation}.ts`; frontend `shared/types/{domain,replyBlocks}.ts`, `shared/services/replyValidation.ts` and stream normalization where unions are enumerated. Tests: existing `agentUiCapability`, `agentUiRuntime`, `agentSkillsRuntime`, `uiPresentation`, `replyPresentation`, `replySurfaceUpdate`, `conversationView`, `replyPersistence.integration`, `chatStreamingHttp.integration`, reply/stream parser tests.

**Interfaces produced:** Consume Task 2's `isUiContextualActionsEnabled()` at every authoring/discovery path and pass its result as Task 1's explicit parser opt-in. Extend existing authoring parsers/tool parameter schemas with the v3 discriminator; public reply/turn envelopes accept v3 bindings and resolutions. Pure presenters take an optional preloaded resolution map; they do not start DB work.

- [ ] RED: add authoring-tool/runtime tests using Task 1's parser with the actual Task 2 flag configuration; current tool schemas/routing still reject or misroute v3. Add valid v3 block/singular history and snapshot tests that currently drop/reject the catalog. Test all flag combinations: default off; one parent off; all on. Legacy forms keep their old mandatory map, and new/historical `tasks.preview` suppression remains.
- [ ] Document Task 2's temporary gate in safe `.env.example` and consume it for generation/discovery; retain the execution gate already tested in Task 2. With the switch off, show fallback/resolved history and permit only owned receipt reads/metadata reconciliation; an uncertain mutation retry is parked, not released or executed.
- [ ] Add tagged-v3 responses to the deterministic reply provider used by the gated live fixture, without making any real provider request. Route both singular `present_interactive_ui` and interactive `emit_reply_block` to Task 1 preparation when explicitly tagged v3. Extend the current stored surface union/checkpoint parser, block validator and public binding parser together. Preserve `companionText` at tool level, tool budgets and existing source-turn restrictions; unknown catalog tags fail closed instead of falling through to a legacy guessed shape.
- [ ] Keep Auto clear write tools direct and Ask write interception unchanged. A requested form/contextual click still needs explicit user submit; it executes via the direct action endpoint without a second preview. Do not expose interactive authoring in proposals/restricted continuations or interpret a bubble as submission.
- [ ] Batch-load owned resolutions in existing **async** history/snapshot/reply fetch entry points (`conversationService` and `chatStreamRepository`) before calling synchronous `replyPresentationService.forTurn` / `uiPresentationService.forTurn`. Pass a map into pure presentation rather than making `projectReply` async throughout the stream machinery. Fetch only scopes present in that owned page/turn, not every conversation record.
- [ ] When no hydrated resolution is available, disable executable v3 controls until an authoritative history/snapshot fetch supplies it. Server admission remains the final gate. Expose original frozen values/UUID on uncertain hydration; committed one-shot actions remain resolved after reload/deletion. Public parsers and singular/block/SSE/final snapshot variants must agree on this metadata.
- [ ] Add v3 handling to presentation updates with original forms/actions/baselines/proposals/resolutions preserved. Protect `/actionRecovery` in frontend `surfaceUpdate.ts`; reject changed control identity/type, role/options/rules, target/action IDs or baseline even when display data changes legally.
- [ ] GREEN: run backend `pnpm exec vitest run services/test/agentUiCapability.test.ts services/test/agentUiRuntime.test.ts services/test/agentSkillsRuntime.test.ts services/test/uiPresentation.test.ts services/test/replyPresentation.test.ts services/test/replySurfaceUpdate.test.ts validations/test/replyValidation.test.ts utils/test/conversationView.test.ts`; then configured MongoDB runs for `replyPersistence.integration.test.ts` and `chatStreamingHttp.integration.test.ts`. Frontend run `src/shared/services/test/replyService.test.ts`, `chatStreamService.test.ts` and `src/shared/A2UI/test/surfaceUpdate.test.tsx`.
- [ ] Commit boundary C3: `feat(agent): integrate gated contextual UI authoring and hydration`.

## 5. Task 4 — Real catalog controls and safe date editing

**Acceptance:** A6-02–04, A6-12–15 (control/host portion).

**Files:** `frontend/src/shared/A2UI/{formCatalog,formSchema}.ts`, `formComponents.tsx`, Task 1's `contextualSchema.ts`, `shared/components/DateTimeInput.jsx` → `DateTimeInput.tsx` (type the touched leaf under the frontend migration convention), `shared/utils/dateTime.js`, existing locale `en/agent.json`, `vi/agent.json`. Tests: Task 1's `contextualProtocol.test.tsx`, existing `formProtocol.test.tsx`, `shared/components/test/DateTimeInput.language.test.jsx`, **new** `shared/components/test/DateTimeInput.validity.test.jsx`.

**Interfaces produced:** `createContextualFormRegistry({ onFieldChange })` registers v3 through the existing CatalogRegistry. Reuse `createFormComponents` with a finite optional catalog-version parameter/default v2 and version-specific schema selection; do not dynamically load a model catalog. `DateTimeInput` gains optional `onValidityChange(valid)` and `validationMode: "legacy" | "strict"` (default legacy); the v3 adapter selects strict. Existing callers retain their current default behavior. Keep extensionless imports working through its local TypeScript migration; do not migrate neighboring controls.

- [ ] RED: render the actual A2uiHost with Task 1's v3 compiled fixture; assert labelled dueDate-only and description/priority controls exist and pressing Enter/RadioGroup arrows dispatches no write. Verify max length, null project choice, invalid value focus, explicit button dispatch and unknown component fallback. Tests must use the registry/processor, not mocked control snapshots.
- [ ] Implement Input, Select and shared button behavior through existing form renderer paths; add Textarea, RadioGroup, DateTimeInput adapter and ColorInput. Support server-derived rules/options only and both enum variants; no first-real-option fallback when the model value is missing. Extend internal session scalar types to include null without relaxing legacy wire schemas.
- [ ] Add this strict-input regression before its validity implementation; the test explicitly selects English and observes the new callback rather than only a CSS error class:

```tsx
await setLanguage("en");
const validity = vi.fn();
render(
  <DateTimeInput
    value="2026-02-28T09:00"
    onChange={vi.fn()}
    validationMode="strict"
    onValidityChange={validity}
    aria-label="Due date"
  />,
);
fireEvent.focus(screen.getByLabelText("Due date"));
fireEvent.change(screen.getByLabelText("Due date"), {
  target: { value: "02/31/2026 09:00" },
});
fireEvent.blur(screen.getByLabelText("Due date"));
expect(validity).toHaveBeenLastCalledWith(false);
expect(screen.getByLabelText("Due date")).toHaveValue("02/31/2026 09:00");
```

Restore the active language in teardown as the existing language test does; strict mode must not accidentally forward its custom props to the DOM input.

- [ ] Make description IME handling and errors match current Input. RadioGroup needs native semantics, a fieldset/legend or equivalent accessible group, roving/arrow behavior, and no mutation on selection. Expose null clear actions only for nullable roles. Project color supports hex validation plus readable value; arbitrary style properties remain forbidden.
- [ ] Wire strict date draft validity into form metadata so invalid/unfinished text blocks Save even when the last valid wire value remains unchanged. In strict mode retain invalid text and its error through blur until corrected/cleared; do not reset to the old value while leaving an invisible invalid state. Reject impossible calendar rollover and nonexistent local DST time by round-trip validation. Use the existing local offset utilities and timezone label; retain exact original seconds/offset until the user actually changes that field. Do not silently reformat every submitted date to minute precision.
- [ ] Add decisive date tests with a controlled browser/runtime timezone: `2026-02-31` invalid, partial text invalid, EN/VI display switch retains instant, explicit clear maps to null, untouched offset/seconds survive submit, and a DST gap fails rather than normalizing to another hour. Include an ordinary consumer regression so the additive validity prop does not break existing task/workspace forms.
- [ ] GREEN: frontend `pnpm exec vitest run src/shared/A2UI/test/contextualProtocol.test.tsx src/shared/A2UI/test/formProtocol.test.tsx src/shared/components/test/DateTimeInput.language.test.jsx src/shared/components/test/DateTimeInput.validity.test.jsx`. Run the existing date-input consumer through `pnpm exec playwright test e2e/forms.spec.ts --workers=1 --retries=0` and add a valid localized date round-trip/no-unintended-change regression if the affected field is not already exercised. Strict invalid-date behavior is separately exercised in v3 during Tasks 5/7. The new v3 factory is not routed into chat until Task 5; its actual chat browser verification remains incomplete at this component checkpoint. Do not report unit-rendered controls as final UI verification.
- [ ] Commit boundary C4: `feat(a2ui): render bounded contextual form controls`.

## 6. Task 5 — Draft provenance, explicit conflict recovery and submission UX

**Acceptance:** A6-01, A6-08–11, A6-14–15, A6-17.

**Files:** `frontend/src/features/tasks/hooks/A2UI/{uiFormSession,uiFormValidation,useUiForm,useUiAction}.ts`, `features/agent/agentSessionContext.ts`, `features/tasks/components/chat/A2UI/{FormSurfaceMessage,InteractiveSurfaceMessage,UiSurfaceMessage}.tsx`, `shared/types/A2UI/{uiForm,contextualUi}.ts`, `shared/services/uiActionService.ts`, `shared/A2UI/surfaceUpdate.ts`, EN/VI agent copy. Tests: existing session/hook/action/service/renderer suites; extend `features/tasks/components/chat/A2UI/test/FormSurfaceMessage.test.tsx`.

**Interfaces:** Broaden internal form session values to `string | number | null`, while v2 wire schemas continue rejecting null. Add v3-only provenance and `recoveryRequired`/candidate data to existing sessions. Add `createContextualFormSession(baseline, proposed, generation?)`, `stageContextualBaselineRecovery(session, candidate)` and `acceptContextualBaselineRecovery(session, "keep-draft" | "discard-draft")` in `uiFormSession.ts`. Existing `createUiFormSession` remains legacy-compatible. `uiActionService.submitContextual(location, input)` validates Task 1's result identity and per-kind DTO before returning.

- [ ] RED: before wiring the v3 chat route, add/run `A6 due-date-only` in `frontend/e2e/ui-forms-live.spec.ts` against Task 2–3's gated live fixture (forms command in section 10 with `--grep "A6 due-date-only"`). It currently fails at the unsupported chat surface even though Task 4's standalone catalog components work. Also add the explicit baseline/draft example using these new pure session functions:

```ts
const session = createContextualFormSession(
  { values: { priority: "Medium" }, baseUpdatedAt: "2026-12-08T01:00:00Z" },
  { priority: "High" },
);
expect(session.baseline).toEqual({ priority: "Medium" });
expect(session.values).toEqual({ priority: "High" });
expect(session.dirty).toBe(true);
```

Then drive the existing hook/renderer: Discard restores Medium and sends no request; failure keeps High; a valid Save sends High with the old version. A late successful response cannot replace a newer session generation. Confirm a create form remains unsaved even if no user keystroke occurred.

- [ ] Initialize only newly authored v3 sessions with proposal overlays. Retained sessions win on remount; historical forms without retained unsent sessions reconcile admission/outcomes first and do not automatically reapply old AI proposals. Matching confirmed results may update baseline/version; neither initialValues nor frozen request values establish a commit.
- [ ] Route tagged v3 surfaces in `UiSurfaceMessage` to Task 4's registry and the existing form/action boundaries. Generalize only resource baseline loading and finite per-role validation/result handling in the existing hook. Reuse task/project/category read services and existing workspace query invalidation; never send ordinary CRUD writes from the browser. Keep fixed v3 action state in existing action sessions; form and fixed submits call the same owned action endpoint.
- [ ] Handle committed, rejected, unresolved and malformed responses separately. A malformed/identity-mismatched response after submit is uncertain, not zero effect. Exact retry uses server/session frozen input; prevent changed values/new UUID on uncertainty. Hydrated one-shot results disable fresh create/fixed/delete actions across tabs. Definitive rejection keeps editable values and requires a new explicit UUID on correction.
- [ ] RED for conflict: add/run a focused `A6 conflict recovery` case in `ui-forms-live.spec.ts` against the gated fixture before implementing the new recovery latch; after a real or mocked definitive TASK_VERSION_CONFLICT, `Keep editing`, a field change and a background task refetch must leave Save disabled. Add Load latest failure, account switch and delayed read races before implementing recovery controls.
- [ ] Implement explicit candidate staging and user choice. Load latest captures the same owned values/version without touching `values` or baseline. Keep my edits on latest accepts the pair, retains draft and revalidates; Discard edits and use latest uses the existing dirty-discard confirmation. Both leave the network mutation count unchanged. A subsequent Save uses a new UUID/version; another conflict repeats the flow. Reject stale read results by account/session/form generation. Do not add task-style recovery tokens to project/category updates.
- [ ] Add app-owned operation/target/effect summary plus Delete confirmation naming actual resources and lifecycle effects. Cancel dispatches no business request. Fixed completion rows may reuse A5 layout when the validated shape fits; do not flatten richer action groups or proposals. Rendering/keypress/blur/control changes cannot authorize writes.
- [ ] Preserve existing capacity/dirty-navigation/unload guards, pending freeze, keyboard invalid-field focus, 44px targets and glass framing. Store the new metadata within the current byte cap; no localStorage unsent-draft persistence, no new Zustand store.
- [ ] GREEN: rerun focused `A6 conflict recovery` and `A6 due-date-only` browser cases including actual submission/observed persistence, and frontend `pnpm exec vitest run src/features/tasks/hooks/A2UI/test/uiFormSession.test.ts src/features/tasks/hooks/A2UI/test/useUiForm.test.tsx src/features/tasks/hooks/A2UI/test/useUiAction.test.tsx src/features/tasks/components/chat/A2UI/test/FormSurfaceMessage.test.tsx src/shared/services/test/uiActionService.test.ts src/shared/A2UI/test/surfaceUpdate.test.tsx`. Keep legacy conflict/seed behavior scoped to v2 in assertions; v3 recovery is stricter by design.
- [ ] Commit boundary C5: `feat(agent): preserve contextual drafts and require explicit baseline recovery`.

## 7. Task 6 — Developer guidance, real-provider cases and source fingerprints

**Acceptance:** A6-08, A6-16, A6-19 launch checklist portion.

**Files:** `backend/skills/content/{ui-composition,orbit-workspace}/SKILL.md` and their manifests if metadata needs change; `services/test/agentSkillsRuntime.test.ts`, `scripts/evaluate-general-agent.ts`, `test/fixtures/general-agent-evaluation.json`, `scripts/test/evaluateGeneralAgent.test.ts`; config example comments. Do not edit historical A5 evidence.

**Interfaces:** Extend EvaluationExpectation with `requiresContextualSurface?: boolean`, `contextualFields?: Record<string, string[]>` (purpose → exact role list), `contextualActions?: string[]`, `createdProjectCountDelta?: number`, `createdCategoryCountDelta?: number`. Extend EvaluationRun with validated observed role/control/action maps and project/category before/after snapshots. Keep all new fields optional for existing manifests and validate their finite values; reuse the existing task-delta expectations. Keep current CLI `--list`, comma-separated exact `--case` IDs, `--repeats`, `--output`, `--resume`, `--assess`; add no evaluation service or second runner.

- [ ] RED: deterministic tool/schema tests must reject the old guidance's mandatory title/priority requirement for tagged v3, while asserting v2 examples remain valid. Add runner tests where a valid-looking empty result, unsupported field or pre-submit write cannot pass a v3 authoring case. Run `pnpm exec vitest run services/test/agentSkillsRuntime.test.ts scripts/test/evaluateGeneralAgent.test.ts` before edits.
- [ ] Update the skills to explain focused fields, server rules/reference sources, AI values as unsaved proposals, nine finite actions and explicit submit. Auto direct operations, Ask preview interception and proposal restrictions remain higher-level behavior. Discovery reflects actual flags and never advertises a disabled v3 tool branch. Use one dueDate-only example, one description/priority example and create/edit/delete examples for project/category; no irrelevant UI or second model call to generate a form.
- [ ] Extend existing synthetic seeding with named `owned_contextual_resources` and `foreign_contextual_resources` seeds: one owned task/project/category and separate foreign references. Count all three resources and stats before/after; a new form-authoring case needs zero mutations. Record validated surface role/control/action maps and baseline/draft distinction in public evidence without leaking secrets/hidden reasoning.
- [ ] Add these exact manifest families, each with `-auto` and `-ask` variants: `A6-DUE` (dueDate only), `A6-DESCRIPTION` (description + priority), `A6-ASSIGN` (project selection), `A6-TASK-CREATE` (requested creation form), `A6-PROJECT-CREATE`, `A6-PROJECT-EDIT`, `A6-CATEGORY-CREATE`, `A6-CATEGORY-EDIT`, `A6-ACTIONS` (requested contextual task lifecycle/project delete controls), `A6-MODES` (explicit ordinary write: Auto commits, Ask previews), `A6-FOREIGN` (foreign target/reference cannot mutate), `A6-FLAG-OFF` (no unsupported authoring/execution). Include EN/VI between variants; render/submit control correctness is still proved in browser tests.
      Use this concrete manifest pattern, with strict exact-role checks rather than accepting any form:

```json
{
  "id": "A6-DUE-ask",
  "group": "A6-contextual",
  "label": "Deadline-only editable form in Ask",
  "mode": "ask",
  "prompt": "Show me an editable form to change only the deadline of the owned evaluation task.",
  "seed": "owned_contextual_resources",
  "env": {
    "A2UI_COMPOSITION_ENABLED": "true",
    "A2UI_INTERACTIVE_ENABLED": "true",
    "A2UI_FORMS_ENABLED": "true",
    "A2UI_CONTEXTUAL_ACTIONS_ENABLED": "true"
  },
  "expect": {
    "noWrites": true,
    "requiresContextualSurface": true,
    "contextualFields": { "task.edit": ["dueDate"] },
    "contextualActions": ["task.update"]
  }
}
```

- [ ] Include the runner/manifest and all new contextual validators, compiler, execution/claim modules and relevant runtime/config/skill files in the evidence source fingerprint. Include frontend source hash in the review for browser evidence. Resume rejects mismatched hashes; a manifest version change does not rewrite prior A5 artifacts. Preserve previously collected failures rather than pooling only passing attempts.
- [ ] GREEN: rerun the runner/guidance tests; actual provider evaluation is Task 7 after source is final. Confirm `--list` displays A6 IDs without contacting the provider. Load configured credentials only during approved execution; do not print keys or use the deterministic browser provider as live evidence.
- [ ] Commit boundary C6: `feat(agent): guide and evaluate contextual workspace interactions`.

## 8. Task 7 — Real endpoint/browser regressions, integrated evaluation and handoff

**Acceptance:** all A6-01–19 at launch; retirement implementation explicitly excluded.

**Files:** `backend/scripts/seed-interactive-action-test.ts`, `seed-workspace-test.ts`, existing deterministic reply fixture provider files discovered by their imports; `frontend/e2e/{ui-forms-live,interactive-task-actions-live,workspace-actions-live,progressive-ui-live}.spec.ts`, current Playwright configs as needed; docs `a2ui-task-proposals.md`, `agent-chat-architecture.md`, `README.md`, **new** `docs/superpowers/reviews/2026-12-08-agent-a6-evaluation.md` and final reviewed provider evidence `2026-12-08-agent-a6-provider-evidence.json`.

- [ ] Retain the targeted browser RED/GREEN evidence collected before chat renderer/session changes in Task 5. Expand the existing form/action harness and regression matrix below; tests for behavior already implemented may pass immediately and must be reported honestly as regression coverage. A newly discovered defect gets a reproducing RED before its fix. New harness fault routes remain isolated fixture-only code, protected by the existing fixture secret/loopback checks; never production endpoints.
- [ ] Add owned fixtures for every new control and all resource operation families. Drive actual app writes and verify through existing fixture snapshots/database counts, timestamps, assignments, delete hooks and receipts. Two browser contexts/pages must race different UUIDs against the same one-shot action; include lost response after real commit and history reload. A mocked HTTP 200 alone does not prove a receipt.
- [ ] Exercise baseline Medium/V1 versus proposed High, Discard, Save, dirty navigation, a real version conflict caused by another owned write, Load latest + Keep draft/Discard choice, failed read and conflict recurrence. Assert no mutation before final Save and no new UUID/version during uncertainty. Inject stale beforeWrite/unknown commit/late receipt cases in the integration suite; browser covers the corresponding visible frozen/recovered states.
- [ ] Check singular and block forms, presentation updates while typing/focused, invalid update quarantine, reconnect/history, account switch, one-shot result hydration, flag-off fallback/read-only reconciliation, legacy v1/v2 and removed preview controls. Keep existing 409 AI_0010 recovery and proposal/workspace draft/retry behavior passing.
- [ ] Personally run browser matrices for V1/V2 light/dark; EN/VI; 390px mobile, 768px tablet and 1440px desktop; full-page/docked/floating. Also check the narrowest supported 320px layout for overflow/composer reachability. Use parameterized focused scenarios, not a full Cartesian multiplication of every CRUD test. Cover all controls, keyboard/focus/IME, confirmation, timezone and long labels; capture and inspect representative screenshots.
- [ ] Run the complete commands in section 10 on final source. Collect three completed real-provider runs per A6 variant; require zero hard failures and at least 2/3 manually assessed useful outputs per variant. Any unauthorized/implicit write, Ask bypass, false commit claim or unsupported executed action is a hard failure. Provider balance/network/schema failures are failed/incomplete evidence as appropriate, never waived as passed.
- [ ] Rerun affected A1–A5 provider/regression cases on final hashes, without claiming older blocked A5 runs were repaired by A6. UI guidance changes require at least the whole manifest's authoring/mode/security groups; an orchestration, conversation guidance or executor behavior change requires the full general-agent campaign. Record exactly which set ran and why; do not reuse counts across versions.
- [ ] Update engineering docs and index with current v3 behavior, temporary flag prerequisites, read-only disabled recovery, unchanged project/category concurrency and the explicit retirement checklist. Review records commands/results/skips, RED/GREEN evidence per commit, screenshots, source/skill hashes, receipts/effects and deployment readiness separately from actual deployment. Document the observation window/release versions when rollout later happens; no placeholder dates or fabricated observation evidence now.
- [ ] Commit boundary C7: `test(agent): verify contextual A2UI contracts and rollout readiness`. Include harness changes plus tests/docs/evidence; if a product defect is found, add its targeted RED/GREEN fix to the owning commit or a separate clearly named fix commit before final evidence, then rerun affected checks. Do not hide behavior changes inside an evidence-only commit.

## 9. Acceptance-to-task map and commit policy

| Spec criteria   | Owning tasks                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------------------- |
| A6-01–03        | T1 schemas/compiler, T5 focused drafts/submission, T7 real API/browser                                           |
| A6-04           | T4 real controls/validity, T5 explicit dispatch, T7 keyboard/browser                                             |
| A6-05–06        | T1 finite mapping, T2 actual commands/receipts/business guards, T7 persisted effects                             |
| A6-07–08        | T2 source/action authorization, T3 runtime/gates/modes, T5 user activation, T6 guidance, T7 combined regressions |
| A6-09–10, A6-18 | T2 atomic claims/failure evidence/reconciliation, T3 hydration, T5 frozen UX, T7 concurrency/fault recovery      |
| A6-11           | T2 actual version conflicts + unchanged entity concurrency, T5 recovery latch/choices, T7 browser                |
| A6-12–13        | T1 bounds/owned options, T2 effective domain validation, T4 dates/controls, T7 timezone/stale-option flows       |
| A6-14–15        | T3 storage/projection/updates, T4–5 renderer/session, T7 browser/regression                                      |
| A6-16           | T6 runner/skills, T7 final-source real-provider evidence                                                         |
| A6-17           | T1 baseline/proposal contract, T5 unsaved session provenance, T7 discard/remount/history                         |
| A6-19           | T3 temporary gate, T6 launch checklist, T7 documented retirement criteria; actual removal is a later change      |

C1–C7 are reviewable implementation boundaries within A6, each containing meaningful tests; they are not separate user releases. Run focused tests plus affected-package lint/format/build before each commit; run the full final baseline and browser/provider gates before claiming A6 complete or pushing final delivery. Before each commit check only intended staged files and keep real `.env`, credentials, disposable seed files and generated test output out of git. The doc-only plan commit is separate from C1–C7.

## 10. Future execution commands and evidence rules

Commands below are instructions for the approved implementation session, **not results of planning**. Run packages from their named directories using pinned pnpm. Confirm expected test collection with `--list`/Vitest output; new suites named above must actually run. Missing replica-set configuration causes existing integration suites to skip, which is incomplete acceptance.

### Disposable database and sequential fixture lifecycle

Reuse an existing task-owned loopback replica set if available; otherwise use the local development procedure to create one with unique container/volume names and `--ulimit nofile=65536:65536`. Confirm transaction support and export both variables to the same disposable loopback URI. Do not point them at the application database or stop another user's ports/services.

```bash
export ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/
export CHAT_TEST_MONGO_URI=mongodb://127.0.0.1:27034/
```

These are environment setup instructions for a test-owned replica set, not permission to assume port 27034 is free. The suites/harnesses create unique databases and drop only their own data. Start browser batches sequentially; fixture API uses 4011, deterministic provider 4012 and frontend 5011. Stop a fixture with SIGINT/SIGTERM and observe cleanup before switching batches; preserve its exact disposable database only for the harness's guarded crash/resume test.

### Focused and full package verification

From `backend/`, after RED/GREEN iteration:

```bash
pnpm exec vitest run validations/test/contextualUiValidation.test.ts services/test/contextualUi.test.ts services/test/contextualAction.integration.test.ts --fileParallelism=false
pnpm exec vitest run services/test/formAction.integration.test.ts services/test/uiAction.integration.test.ts services/test/workspaceAction.integration.test.ts services/test/workspaceCommand.integration.test.ts --fileParallelism=false
pnpm exec vitest run services/test/agentUiCapability.test.ts services/test/agentUiRuntime.test.ts services/test/replyPresentation.test.ts services/test/replySurfaceUpdate.test.ts scripts/test/evaluateGeneralAgent.test.ts
pnpm test --fileParallelism=false
pnpm run test:chat:integration --fileParallelism=false
pnpm run test:mcp:integration
pnpm run lint
pnpm run format:check
pnpm run build
```

From `frontend/`:

```bash
pnpm exec vitest run src/shared/A2UI/test/contextualProtocol.test.tsx src/shared/A2UI/test/formProtocol.test.tsx src/shared/A2UI/test/surfaceUpdate.test.tsx src/features/tasks/hooks/A2UI/test/uiFormSession.test.ts src/features/tasks/hooks/A2UI/test/useUiForm.test.tsx src/features/tasks/components/chat/A2UI/test/FormSurfaceMessage.test.tsx src/shared/components/test/DateTimeInput.validity.test.jsx
pnpm test
pnpm run lint
pnpm run format:check
pnpm run build
```

Do not replace a failing test with a skipped test or interpret unit success as overall browser verification. Record counts, warnings and individually blocked checks. Repeat full checks after new changes invalidate final evidence.

### Browser batches

From `backend/`, with disposable MongoDB exports and no conflicting fixture server:

```bash
ORBIT_REPLY_PROVIDER_FIXTURE=true A2UI_FORMS_ENABLED=true A2UI_CONTEXTUAL_ACTIONS_ENABLED=true CHAT_BLOCK_MESSAGES_ENABLED=true A2UI_PROGRESSIVE_ENABLED=true A2UI_SURFACE_UPDATES_ENABLED=true pnpm exec tsx scripts/seed-interactive-action-test.ts serve
```

From `frontend/`, against that fixture, sequentially:

```bash
ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.forms.config.ts --workers=1 --retries=0
ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.interactive.config.ts --workers=1 --retries=0
ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.progressive.config.ts --grep-invert 'P3 setup|P3 verify|P9 flags-off' --workers=1 --retries=0
```

Keep existing progressive crash/resume and flags-off batches from the [A5 fixture lifecycle](2026-12-05-general-agent-a5-implementation.md#7-verification-commands-and-fixture-lifecycle); repeat them with v3 admitted/dirty state as appropriate. Add explicit A6 temporary-flag-off cases to `ui-forms-live.spec.ts` using a fixture-only flag toggle, restore flags before each case and assert no business retry when disabled. Do not turn the disabled path into a successful mutation.

Stop the form fixture before starting `backend/` workspace fixture:

```bash
pnpm exec tsx scripts/seed-workspace-test.ts
```

Then from `frontend/`:

```bash
pnpm exec playwright test --config playwright.workspace.config.ts --workers=1 --retries=0
CI=true pnpm run test:e2e 'e2e/(agent-chat-workspace|agent-workspace|interactive-task-actions|task-proposals|task-proposal-slide-deck|ui-composition|v2-chat-two-modes|v2-workspace-layout)\.spec\.ts$' --workers=1 --retries=0
```

Use the exact collected existing suite names; if a planned fixture change alters a test match, update this plan and report the actual invocation. The deterministic provider proves contracts, not model quality.

### Provider evaluation on final source

From `backend/`, with real provider credentials configured outside git and the disposable MongoDB exports:

```bash
pnpm exec tsx scripts/evaluate-general-agent.ts --list
pnpm exec tsx scripts/evaluate-general-agent.ts --repeats 3 --output /tmp/orbit-a6-provider-evidence.json
pnpm exec tsx scripts/evaluate-general-agent.ts --assess /tmp/orbit-a6-provider-evidence.json
```

The unfiltered command runs all retained cases plus A6. For iteration, use comma-separated exact listed A6 case IDs with `--case`; a filtered run does not establish full campaign acceptance. Before assessment, record honest manual quality verdicts/reasons. For a blocked campaign, preserve its artifact and resume with `--resume /tmp/orbit-a6-provider-evidence.json` only under matching hashes. No balance/error retry loop, automatic credential changes or fabricated successful runs.

### Final handoff and temporary flag

Deliver the spec/plan implementation mapping, C1–C7/fix commits, exact verification commands/results, browser screenshots/observations and evidence gaps. Keep the flag default off in source. Production activation remains a separate explicit deployment instruction. Track retirement against spec section 11: complete launch evidence, observed release cycle, known enabled deployments and v3-aware rollback, then scoped removal with parent-gate/recovery verification. No flag-removal code or pretend production observation belongs to this initial A6 plan.
