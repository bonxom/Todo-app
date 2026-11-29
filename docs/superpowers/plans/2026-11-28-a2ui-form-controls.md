# A2UI Form Controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans task-by-task. Subagents require separate user authorization. All implementation steps are pending.

**Goal:** Add task title/priority editing and bounded task search with Input, Select, Slider and explicit Button submission.

**Architecture:** Add interactive:v2 with code-owned form purposes and server bindings; reuse existing task update/query services. Extend the shared command with an optional version precondition. A feature session owns drafts and frozen requests, while shared controls bind their fields to that session and A2UI signals.

**Tech Stack:** Existing pinned TypeScript/Express/Mongoose/Zod, React/TanStack Query, A2UI v0.9, Vitest and Playwright.

**Spec:** [Form controls](../specs/2026-11-28-a2ui-form-controls.md). Requires milestone 1; when milestone 2 is installed, use its stored/public reply lookup and fixture infrastructure.

## Global Constraints

- A2UI forms call shared application commands/queries; no A2UI-specific task rules or write receipts.
- Keep pnpm@11.21.0, A2UI v0.9 and @a2ui/react and @a2ui/web_core 0.15.0; no dependency upgrades.
- Preserve interactive:v1 task.complete requests, old receipts and Task Proposal contracts exactly.
- Shared frontend controls receive form/action callbacks; they never import feature APIs or stores.
- Per surface: at most 4 forms, 8 fields per form, 10 actions, 100 nodes, depth 10, 128 KiB and 16 A2UI messages.
- Drafts remain in memory, scoped to account/conversation/turn/surface/form; no localStorage persistence.

## Preparation and unit ownership

- [ ] Review spec and existing interactive schema/compiler/dispatcher, task command input, current agent session drafts and UI/UX guide. Preserve changes; use the worktree skill at implementation time.
- [ ] Use a disposable loopback replica set via ORBIT_MCP_TEST_MONGO_URI. Keep existing live seed on port 4011 and independent frontend port 5000. No external model calls are needed for form/action browser tests.

New modules: `backend/types/A2UI/IUiForm.ts`, `backend/validations/A2UI/formUiValidation.ts`, `backend/services/A2UI/formUiService.ts` own v2 preparation/compilation; `backend/services/A2UI/formActionService.ts` owns thin translation into shared commands/queries. `frontend/src/shared/A2UI/formSchema.ts`, `formComponents.tsx`, `formCatalog.ts` own controls/catalog; `frontend/src/features/tasks/hooks/A2UI/useUiForm.ts` and `uiFormSession.ts` own drafts/submission. Keep existing v1 modules intact except dispatching by catalog/name.

Interfaces used by tasks:

```ts
// FormSpec, FormValues, FormActionSpec and FormSubmit are exactly as in spec.
type UiFormSession = {
  values: FormValues; baseline: FormValues; baseUpdatedAt?: string;
  dirty: boolean; errors: Record<string, string>;
  pending: FormSubmit | null; generation: number;
};
formUiService.prepare(spec: FormSurfaceSpec, user: IUserDocument): Promise<StoredFormSurface>;
formUiService.compile(stored: StoredFormSurface): UiSurfaceEnvelope;
formActionService.execute(binding: FormActionBinding, input: FormSubmit, location: UiActionLocation, user: IUserDocument): Promise<UiFormResult>;
type UiFormResult = UiActionResult | {
  requestId: string; actionId: string; outcome: "succeeded";
  page: { pageInfo: PageInfo; data: TaskDto[] };
};
```

Define `FormSurfaceSpec` as presentation/control/Button nodes plus forms/actions, and `StoredFormSurface` as v2 catalog/surfaceId/spec/actionBindings. `FormActionBinding` is the spec action plus server id/key and frozen form mapping. Define `PageInfo` in `backend/types/A2UI/IUiForm.ts` as `{ pageNo: number; pageSize: number; totalCount: number; totalPage: number }`, matching the existing task query response. Use the same shape in frontend action types; do not import MCP pagination schemas into application services.

## Task 1: Add the shared optimistic version precondition

**Files:** Modify `backend/validations/taskCommandValidation.ts`, `backend/services/taskCommandService.ts`, `backend/error/definitions/taskErrors.ts` and `backend/mcp/tools/shared/write.ts`; extend `backend/services/test/taskCommand.test.ts`, `taskCommand.integration.test.ts`, `backend/mcp/test/writes.integration.test.ts`.

- [ ] Add a failing shared-command test showing stale expectedUpdatedAt rejects before lifecycle mutation and no receipt is created; add a replay test where the original successful receipt still replays after the task timestamp advances.

```ts
const args = {
  taskId: ownedTaskId,
  changes: { title: "Revised title", priority: "High" },
  expectedUpdatedAt: originalUpdatedAt,
  idempotencyKey: randomUUID(),
};
const saved = await taskCommandService.update(args, ctx);
expect(await taskCommandService.update(args, ctx)).toEqual(saved);
await expect(
  taskCommandService.update({ ...args, idempotencyKey: randomUUID() }, ctx),
).rejects.toMatchObject({ code: "TASK_0012" });
```

Place this in the existing replica-set test setup and create `ownedTaskId`/`originalUpdatedAt` from a freshly created task, then advance its timestamp through a subsequent committed command before the last assertion. This removes timing assumptions about same-millisecond updates.

- [ ] Run `pnpm exec vitest run services/test/taskCommand.test.ts services/test/taskCommand.integration.test.ts mcp/test/writes.integration.test.ts`; observe new red cases.
- [ ] Add optional ISO expectedUpdatedAt to shared update input. After matched receipt replay, perform existing ownership read inside the transaction, compare timestamps and throw AppError(TASK_ERROR.VERSION_CONFLICT) before changing fields. Register this definition with code TASK_0012/status 409. Include the optional field in fingerprinting only when provided; leave old arguments/fingerprints unchanged. Preserve this conflict code in MCP write error output rather than mapping it to NOT_FOUND. Do not introduce an A2UI-only state check.
- [ ] Verify no-precondition REST/MCP behavior, all old receipt tests, changed-input conflict and transaction rollback. Commit `feat: support task command version preconditions` after review.

## Task 2: Validate and prepare code-owned v2 forms

**Files:** New backend form type/validation/service modules above; extend surface union/presenter and capability config; create `backend/validations/test/formUiValidation.test.ts`, `backend/services/test/formUi.test.ts`, `frontend/src/test/fixtures/a2ui-forms-v09.json`.

- [ ] Write contract tests for task.edit and tasks.preview with exact control purposes, unique field/result keys, field-to-control match, unknown validators/options, unsupported mappings and total limits. Create the canonical fixture with fixed IDs and verified task defaults.

```ts
expect(() =>
  parseFormSpec({
    ...validEditSpec,
    forms: {
      edit: {
        purpose: "task.edit",
        fields: {
          title: "taskTitle",
          priority: "taskPriority",
          status: "taskStatus",
        },
      },
    },
  }),
).toThrow();
```

Create `frontend/src/test/fixtures/ui-form-spec.json` and import it as `validEditSpec` in backend/frontend tests. It contains Card/Input(title)/Select(priority)/Button, one `task.update` action and fixed task ID `0123456789abcdef01234567`, replaced with a freshly seeded owned task ID only in preparation tests. The compiled fixture is generated from a prepared test task with deterministic values/UUIDs.

- [ ] Run `pnpm exec vitest run validations/test/formUiValidation.test.ts services/test/formUi.test.ts`; observe missing v2 support.
- [ ] Implement strict schemas, the fixed purpose policies from the spec, safe `/forms` and `/results` paths and compiler-injected defaults/mappings/action IDs. Reuse graph validators and task DTO mapper. Preparing forms performs only bounded ownership reads; forbid model-authored state paths/options/validators. Extend stored union with the new catalog without relaxing v1.
- [ ] Test all catalog validators on old fixtures and the new fixture; commit `feat: define bounded interactive form catalog`.

## Task 3: Dispatch writes and read previews with strict catalog-specific bodies

**Files:** New `formActionService.ts`; modify `backend/services/A2UI/uiActionService.ts`, `backend/controllers/A2UI/uiActionController.ts`, `backend/routes/aiRoutes.ts`, `backend/validations/A2UI/uiActionValidation.ts`, action errors/types and frontend `shared/services/uiActionService.ts`; add `backend/services/test/formAction.integration.test.ts`, `backend/controllers/test/formActionController.test.ts`.

- [ ] Write real endpoint tests for unauthorized/foreign targets, malformed values/options/baseUpdatedAt, v1 rejecting values, correct task.update command mapping and task preview filters/page size. Assert no receipt or task write is produced by preview.
- [ ] Run `pnpm exec vitest run services/test/formAction.integration.test.ts controllers/test/formActionController.test.ts` with the disposable URI; confirm red, not skipped.
- [ ] Load the owned stored surface/binding before selecting its strict request schema. Preserve existing authentication/body-size validation; reject unsupported fields rather than accepting a generic payload. The edit translation is:

```ts
await taskCommandService.update(
  {
    taskId: binding.taskId,
    changes: { title: mapped.title, priority: mapped.priority },
    expectedUpdatedAt: input.baseUpdatedAt,
    idempotencyKey: `ui_${input.requestId}`,
  },
  {
    user,
    requestId: input.requestId,
    origin: { channel: "a2ui", ...location, actionId: binding.id },
  },
);
```

`mapped` is produced by `mapFormValues(binding, input.values)` in formActionService.ts after exact field/type validation; it returns the purpose's fixed application shape. Preview uses existing taskService.getAll with pageNo=1 and mapped limit, then serializes existing DTOs. No preview receipt, origin projection or task cache invalidation is added.

- [ ] Add `uiActionService.submitForm(location: UiActionLocation, input: FormSubmit): Promise<UiFormResult>` with strict task/page response validation. Keep existing `submit(location, UiActionInput): Promise<UiActionResult>` and its exact v1 body unchanged. Integrate v2 write receipts into existing recentOutcomes while read results stay transient. Narrow task.complete bindings before passing them to existing useUiAction; query bindings must never be treated as having taskId. Verify origin/fingerprint conflict, stale precondition, rollback and deleted/foreign target cases; commit `feat: route form submits to shared task commands and queries`.

## Task 4: Bind accessible controls to bounded draft sessions

**Files:** New frontend form modules above; modify `frontend/src/features/agent/agentSessionContext.ts`, `AgentSessionProvider.tsx`, `useAgentNavigation.ts`, feature surface renderer, `frontend/src/shared/services/httpClient.ts`, `apiError.ts`, action types/service and locales; create `frontend/src/features/tasks/hooks/A2UI/test/uiFormSession.test.ts`, `useUiForm.test.tsx`, `frontend/src/shared/A2UI/test/formProtocol.test.tsx`; extend existing `frontend/src/shared/services/test/httpClient.test.ts` and `apiError.test.ts`.

- [ ] Write pure session tests for field edits, validation, dirty/baseline changes, exact frozen retries, conflict discard and memory limits. Test result application against submission generation so a delayed retry cannot replace newer edits. Add HTTP error tests preserving existing Axios code while exposing validated serverCode/details for 400/422 field errors and TASK_0012 conflicts.

```ts
const session = createUiFormSession(
  { title: "Old", priority: "Medium" },
  "2026-11-28T01:00:00.000Z",
);
const dirty = editUiFormField(session, "title", "New");
const pending = freezeUiFormSubmit(dirty, {
  requestId: requestIdFixture,
  actionId: actionIdFixture,
});
expect(pending.pending?.values).toEqual({ title: "New", priority: "Medium" });
expect(pending.pending?.baseUpdatedAt).toBe(session.baseUpdatedAt);
```

Implement/export these three pure functions in uiFormSession.ts and use fixed UUID fixtures. Session values are cloned before freezing. Add session map keys and generation checks from the spec; no serialized drafts.

- [ ] Run `pnpm exec vitest run src/features/tasks/hooks/A2UI/test/uiFormSession.test.ts src/features/tasks/hooks/A2UI/test/useUiForm.test.tsx src/shared/A2UI/test/formProtocol.test.tsx`; observe intended missing behavior.
- [ ] Implement code-owned binderless Input/Select/Slider using existing A2UI dataContext/signals plus an injected field-change callback. Use native labeled controls, visible numeric Slider output and theme tokens; changes never submit. Map exact field errors to controls, freeze editing only for pending/uncertain forms and show live result/error regions.
- [ ] Extend ApiError with optional serverCode/details after its existing constructor parameters and normalize only the central error's `{ fieldName, message }` list in httpClient; preserve all existing code/cause behavior. Implement `useUiForm` with submitForm, exact retry, explicit conflict choices and a reusable feature session map. Successful writes adopt returned baseline/generation and invalidate existing domain/conversation queries. Preview only updates its declared result table. Keep dirty sessions across remount/handoff and enforce 20 surface sessions per account session plus 64 KiB serialized session data per conversation, with explicit discard if no clean eviction is possible.
- [ ] Test account switch during submit, IME input composition, keyboard Select/Slider, result empty/error/loading, partial failures across two forms and v1 Button regressions. Rerun session/agent/navigation tests; commit `feat: edit and preview tasks through accessible A2UI forms`.

## Task 5: Tool guidance, rollout and live verification

**Files:** Modify agent UI tool/schema preparation and skill guidance, capability projection, seed script; create `frontend/e2e/ui-forms-live.spec.ts`, `frontend/playwright.forms.config.ts`; update A2UI/agent guides and roadmap.

- [ ] Add red tests for default-off A2UI_FORMS_ENABLED, catalog flags, form preparation with zero business writes and blocked proposal/continuation contexts. The interactive authoring tool's v2 branch receives FormSurfaceSpec only when enabled; old terminal and block emission paths use the same preparation service.
- [ ] Implement capability/catalog dispatch and instructions distinguishing edit writes from preview queries. Explicit UI choice alone requires no extra approval; submission is the user's action. Do not add automatic agent continuation.
- [ ] Extend the existing seed serve command with edit/conflict/preview/multi-form fixtures and metadata. Copy live interactive Playwright config to forms config, set testMatch to `ui-forms-live.spec.ts`, retain port 4011 and fresh frontend with VITE_SERVER_URL. Tests use normal authentication and actual action/task/stat endpoints.
- [ ] Write and run browser flows: type/select then save; verify shared command result and normal dashboard; stale edit through ordinary API with explicit discard/load; lost response after real commit with exact retry; drag Slider without requests then submit and verify count/status/search ownership; dirty handoff/navigation/account switch; keyboard/mobile and both themes; v1/proposal/block regressions.
- [ ] Check F1–F9 with the commands below, update docs and commit after required checks pass. No implementation of partial rendering is included here.

### Verification commands and coverage

Backend (disposable replica set): `pnpm test`, `pnpm run lint`, `pnpm run format:check`, `pnpm run build`.

Seed from backend: `A2UI_FORMS_ENABLED=true CHAT_BLOCK_MESSAGES_ENABLED=true pnpm exec tsx scripts/seed-interactive-action-test.ts serve`. Frontend: `pnpm test`, `pnpm exec playwright test --config playwright.forms.config.ts`, `pnpm exec playwright test e2e/ui-composition.spec.ts e2e/task-proposals.spec.ts`, `pnpm run lint`, `pnpm run format:check`, `pnpm run build`. Stop seed for cleanup. Mock-only or skipped live tests do not count as complete verification.

| Acceptance | Tasks      |
| ---------- | ---------- |
| F1, F2     | 2, 3, 4, 5 |
| F3         | 2, 3, 5    |
| F4         | 1, 3, 5    |
| F5         | 1, 3, 4, 5 |
| F6         | 3, 4, 5    |
| F7, F8     | 4, 5       |
| F9         | 2, 3, 4, 5 |
