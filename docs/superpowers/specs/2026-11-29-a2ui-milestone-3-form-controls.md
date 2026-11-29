# A2UI Milestone 3 — Form controls

Status: accepted and implemented on branch `chore/a2ui-milestone-3-review` against [the 2026-11-29 implementation plan](../plans/2026-11-29-a2ui-milestone-3-form-controls.md).

## Scope and starting point

Implement and verify **Milestone 3 — Form controls** from the [evolution roadmap](2026-11-27-a2ui-evolution-roadmap.md). The user has accepted Milestones 1 and 2; preserve them and run their relevant regressions. Milestone 4 is outside this change.

This is a new specification. It does not edit or replace the historical [2026-11-28 specification](2026-11-28-a2ui-form-controls.md) or its plan. Where contracts differ, the decisions below describe the proposed behavior for this work and require review before implementation.

The starting commit is `d3e6e5b`, on branch `chore/a2ui-milestone-3-review`. It already contains v2 schemas, preparation/compiler services, action dispatch, controls, draft sessions, capability flags and live fixtures. Reuse that code; do not recreate completed features or introduce another task engine.

Uncommitted frontend edits were started before this proposal was written. They are unfinished implementation, not an approved design or completed milestone. They must be reviewed against this specification before reuse. Their existing tests do not prove acceptance of the whole feature.

## User-visible behavior

### Edit an existing task

An owned task opens with its verified title and priority. The form contains a labeled Input, priority Select and explicit Save Button. Changing controls only changes an in-memory draft. Save is disabled while unchanged, invalid, pending or uncertain.

Submitting changes invokes the existing shared task update command with only title and priority. Successful saves update normal task views, show a success message and establish a new baseline using the returned authoritative task. A later edit is a new intent with a new request UUID.

### Preview tasks

The preview form contains a search Input, status Select, result-count Slider and explicit Find Button. Defaults are empty search, all statuses and 10 results. Slider values are integers 1–50. Typing, choosing an option and moving the Slider make no HTTP request.

Submit runs the existing owned-task query at page 1. Only the associated results table changes. Show searching, matching results, no tasks, no matches for active filters and query errors. Search results remain transient session state; they are never mutation receipts or committed outcomes. Reload does not automatically rerun historical searches.

## Architecture and contracts

- Reuse A2UI v0.9 and the code-owned `urn:orbit:a2ui:interactive:v2` catalog. Keep pnpm@11.21.0 and `@a2ui/react`/`@a2ui/web_core` 0.15.0; no dependency upgrades.
- Backend preparation verifies ownership, freezes bindings and supplies initial values, options, constraints and task version. Models cannot supply endpoints, validators, option lists or arbitrary form paths.
- `formActionService` translates validated bindings into `taskCommandService.update` or `taskService.getAll`. Business authorization, transactions, statistics and idempotency remain in shared services.
- Shared controls receive callbacks and A2UI signals; they never import feature APIs or auth stores. Feature hooks own draft sessions, submission and query invalidation.
- Support legacy singular surfaces and Milestone 2 blocks. Each form and surface has independent state and feedback.
- Existing v1 `task.complete` continues with exactly `{ requestId, actionId }`. Completion surfaces may coexist as separate blocks; this work does not add form-less completion bindings to v2.

### Form definitions and limits

Use fixed purposes and safe field keys:

```ts
type FormSpec =
  | { purpose: "task.edit"; fields: { title: string; priority: string } }
  | {
      purpose: "tasks.preview";
      fields: { search: string; status: string; limit: string };
    };
```

Each purpose requires its complete mapped field set. Each field has exactly one matching control, every control belongs to a declared form and every form has a submit Button. Preserve safe-key/prototype protections, unique bindings and verified task targets. Preview result keys must identify Tables in the same surface.

Budgets remain at most 4 forms, 8 fields per form, 10 actions, 100 nodes, depth 10, 128 KiB and 16 A2UI messages per surface. Draft sessions are limited to 20 surfaces per account session and 64 KiB serialized draft/session data per conversation, including baselines and frozen requests.

### Request and response

Use `POST /api/ai/conversations/:conversationId/turns/:turnId/surfaces/:surfaceId/actions`. Authenticate USER, resolve the owned conversation, completed source turn, stored surface and action binding before interpreting purpose-specific values. Generic route validation must not weaken binding validation.

```ts
type FormSubmit = {
  requestId: string;
  actionId: string;
  values: Record<string, string | number>;
  baseUpdatedAt?: string;
};
```

For `task.update`, require a valid ISO `baseUpdatedAt` and exactly the mapped title/priority values. Map it to shared `expectedUpdatedAt`, `ui_<requestId>` and the stored A2UI origin. Preserve the existing shared conflict error **`TASK_VERSION_CONFLICT`, HTTP 409**; do not rename it to the historical proposal's `TASK_0012`.

For `tasks.preview`, forbid `baseUpdatedAt` and require exactly the mapped search/status/limit values. Call `taskService.getAll(user, { search, status, pageNo: 1, pageSize: limit })`, omitting the status filter when it is `all`.

Preserve the actual discriminated v2 response already consumed by the frontend:

```ts
type UiFormResult =
  | {
      requestId: string;
      actionId: string;
      outcome: "succeeded";
      kind: "task.update";
      task: TaskDto;
      updatedAt: string;
    }
  | {
      requestId: string;
      actionId: string;
      outcome: "succeeded";
      kind: "tasks.preview";
      resultKey: string;
      rows: Array<{
        id: string;
        title: string;
        status: string;
        priority: string;
      }>;
      pageInfo: {
        pageNo: number;
        pageSize: number;
        totalCount: number;
        totalPage: number;
      };
    };
```

`TaskDto` is the existing application DTO. Validate response data strictly, including request/action identity, action kind and bound result destination before applying it. Keep the exact v1 response unchanged. Do not migrate stored surfaces or receipts for this work.

## Validation and errors

Both browser and backend enforce title trimmed length 1–200; priority Low/Medium/High; search trimmed length 0–200; status all/pending/in-progress/completed/given-up; and integer limit 1–50. Invalid values disable submit and cannot reach a command/query. Labels, errors, focus states and pending feedback remain accessible in English and Vietnamese.

HTTP 400 and 422 may contain `{ code, message, details: [{ fieldName, message }] }`. Map only exact `values.<declaredFieldKey>` errors for the submitting form. Other errors remain form-level. Preserve all entered values, focus the first invalid control and keep other forms editable. Retain the existing Axios `code` behavior and additive sanitized `serverCode`/`details`; never show raw server causes.

Unknown fields, options, types, prototype keys, forged bindings and foreign/deleted targets fail safely before writes. Error handling must preserve the existing access policy; no task ID supplied by the model grants authority.

## Conflict, retry and draft lifecycle

- Pending or uncertain submissions freeze the exact request UUID, values and version. Network/timeout/5xx uncertainty permits only an exact retry. Receipt replay must not duplicate task effects or statistics.
- A conflict preserves edits and offers Keep editing or Discard edits and load latest. Keep editing does not advance the version. Explicit discard uses the existing authenticated task read; only a successful read replaces values, baseline and version. A failed read retains draft/conflict and shows a retryable error.
- A read or submission started for an old account, form generation or surface must not overwrite current state. Delayed completion after popup/full-page handoff must resolve the shared session without leaving a frozen form stranded.
- Successful writes adopt the returned task's normalized values and version, then invalidate existing task-dependent and conversation query keys. Read results update only the bound result table, without task invalidation or committed-outcome projection.
- Drafts survive remount/handoff and guarded navigation. Account switching clears them. Do not use localStorage. Evict only clean, inactive sessions; refuse additional editing when limits are exhausted and provide a reachable explicit discard action. Never silently discard dirty or pending sessions.
- Server presentation patches must not overwrite draft values, baselines or frozen requests. Preserve this existing compatibility without implementing new progressive rendering behavior.

## Rollout and non-goals

`A2UI_FORMS_ENABLED` defaults false and requires the existing composition/interactive flags. Advertise v2 catalog, controls and `task.update`/`tasks.preview` only when available. Disabled or unsupported v2 uses fallback while v1 and Task Proposals continue working.

Agent authoring requires the existing UI skill, grounds edit defaults in real task reads and performs no business mutation. Keep proposal/continuation restrictions. No automatic agent continuation, arbitrary workflows, project/category selectors, rich text, new numeric task properties, per-keystroke search, transport changes or package upgrades.

## Acceptance

| ID  | Required observed result                                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | Owned title/priority load correctly; only valid explicit submit writes through the shared command; normal task views reflect the result.    |
| F2  | Search/status/Slider issue no requests until submit; results respect ownership, status, search and the 1–50 limit.                          |
| F3  | Server rejects malformed/forged fields, options, targets and bindings; v1 remains strict.                                                   |
| F4  | Stale task versions fail safely; receipt replay and old REST/MCP callers remain compatible.                                                 |
| F5  | Lost response after a real commit retries the exact payload/key/version once logically; later drafts and statistics stay correct.           |
| F6  | Preview creates no task write/receipt or committed-outcome attribution and updates only its bound table.                                    |
| F7  | Failed submit/read retains edits; explicit discard loads latest; handoff, navigation, capacity limits and account reset preserve isolation. |
| F8  | Keyboard, IME, mobile, light/dark, labels, focus, invalid/pending/error and results feedback work for all controls.                         |
| F9  | v1, Task Proposals, singular surfaces and block replies pass relevant regressions with forms enabled and disabled.                          |

Every criterion needs automated evidence and its affected real-API browser flow. A present test file or roadmap status is not proof of completion. Record failed, skipped and blocked checks separately under the [development workflow](../../workflow.md).

## Evidence available before review

The original targeted backend unit tests passed 8/8; form/v1 replica-set integration passed 7/7; targeted frontend baseline passed 14/14; original live form browser tests passed 4/4. The original conflict browser assertion expected the old title after discard, so that passing result does not establish correct conflict recovery.

Six new failing hook cases reproduced stale discard, enabled invalid submissions and ignored 422 errors before the unfinished frontend patch. They passed after that patch, but the corrected browser flow, lint, format and builds have not been verified for it.

A subsequent broad frontend run (`cd frontend && pnpm test`) passed 687/687 with jsdom CORS/navigation warnings. The broad backend run (`cd backend && ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm test`) failed: 844 passed and two integration tests timed out at 5 seconds: concurrent conversation admission in `chatStreamRepository.integration.test.ts` and atomic reply transfer in `replyTransfer.integration.test.ts`. Their causes are unconfirmed. No overall passing claim is made.

## Verification evidence (post-implementation)

- **Acceptance status:** F1–F9 verified via backend unit/integration suites, frontend unit/hook/component suites, and live-API Playwright browser flows (zero skipped tests in `playwright.forms.config.ts`).
- **Backend shared command & full suite (`ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/`):**
  - `pnpm exec vitest run services/test/taskCommand.test.ts services/test/taskCommand.integration.test.ts mcp/test/writes.integration.test.ts`: 3 files, 25/25 passed.
  - `pnpm test`: 109 files, 852/852 passed (including `formUiValidation.test.ts`, `formUi.test.ts`, `replySurfaceUpdate.test.ts`, `formAction.integration.test.ts`, `formActionController.test.ts`, `uiAction.integration.test.ts`, `chatStreamRepository.integration.test.ts`, and `replyTransfer.integration.test.ts`).
  - `pnpm run format:check`: passed; `pnpm run lint`: 0 errors (22 pre-existing warnings in unrelated streaming/proposal files); `pnpm run build`: passed.
- **Frontend suite & builds:**
  - `pnpm test`: 126 files, 702/702 passed.
  - `pnpm run format:check`: passed; `pnpm run lint`: 0 errors, 0 warnings; `pnpm run build`: passed.
- **Playwright browser acceptance:**
  - `ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.forms.config.ts` against `seed-interactive-action-test.ts serve` (`A2UI_FORMS_ENABLED=true CHAT_BLOCK_MESSAGES_ENABLED=true`): 9/9 passed, 0 skipped (covers F1–F9: IME & normalization, 409 keep/discard & load latest, lost-response retry with single receipt & unchanged stats, consecutive saves, zero-request preview controls/limit/status/ownership/empty/error, dual forms & 422 focus, pending popup-to-full-page handoff, mixed v2+v1 block replies + dirty route guard + account switch, desktop/390px mobile dark/light keyboard navigation).
  - `ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.blocks.config.ts`: 4 passed, 1 skipped (test 5 requires `ORBIT_REPLY_PROVIDER_FIXTURE=true`).
  - `pnpm exec playwright test e2e/ui-composition.spec.ts e2e/task-proposals.spec.ts e2e/interactive-task-actions.spec.ts`: 13/13 passed, 0 skipped.
