# A6 — Contextual editable forms and workspace actions

Date: 2026-12-07. Revised: 2026-12-08. Status: A6 direction approved; requested specification refinements recorded for review. This revision changes the specification only. Do not create the implementation plan or implement code yet.

## 1. Purpose and relationship to A1–A5

Allow Orbit to compose useful, context-specific editable forms and action controls for existing workspace operations. A request to change a deadline should need only a deadline field; a request to edit a project description should not require task title and priority controls.

A6 is a separate capability extension to [Spec A](2026-12-03-general-agent-conversation-design.md), not unfinished A5 styling. It intentionally replaces the mandatory title-plus-priority restriction **only for the new catalog described here**. A1–A5, their historical evidence, the presentation hotfix and the [A5 plan](../plans/2026-12-05-general-agent-a5-implementation.md) remain independently scoped. A5 provider-evaluation gaps are not silently considered resolved by A6.

Preserve docked clarification, explicit Send answer, Change request, task proposal slide/list views, workspace preview slide/list views, glass/card framing, suggested replies and progressive delivery. No implementation begins until this spec and a subsequent A6 implementation plan are approved.

## 2. Research baseline and current limitations

Inspected source: main commit `e83846d99e8ec25a8184c1e1f7f9beee9afa1772`, including the merged A5 implementation. Findings below are code inspection, not claims of newly executed application tests.

| Area                          | Current implementation and consequence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Interactive action catalog    | [`IUiAction.ts`](../../../backend/types/A2UI/IUiAction.ts), [`interactiveUiValidation.ts`](../../../backend/validations/A2UI/interactiveUiValidation.ts) and [`uiActionService.ts`](../../../backend/services/A2UI/uiActionService.ts) allow only `task.complete`, compiled into server-generated action IDs. This is a deliberate finite binding, not a renderer defect.                                                                                                                                                                                             |
| Editable form catalog         | [`IUiForm.ts`](../../../backend/types/A2UI/IUiForm.ts) and [`formUiValidation.ts`](../../../backend/validations/A2UI/formUiValidation.ts) define `interactive:v2`. `task.edit.fields` requires both `title` and `priority`; role-to-control checks require Input and Select. `tasks.preview` remains a legacy schema, but new authoring rejects it and historical controls are suppressed.                                                                                                                                                                            |
| Authoring and instructions    | [`agentUiService.ts`](../../../backend/services/agentUiService.ts) exports schemas/descriptions for singular and block tools. The [`ui-composition` skill](../../../backend/skills/content/ui-composition/SKILL.md) explicitly tells the model to include both fields. Prompt changes alone cannot expand the executable contract.                                                                                                                                                                                                                                    |
| Compilation and execution     | [`formUiService.ts`](../../../backend/services/A2UI/formUiService.ts) reads owned tasks and injects seeds, rules, enum options and version timestamps. [`formActionService.ts`](../../../backend/services/A2UI/formActionService.ts) validates and maps only title/priority to `taskCommandService.update`. Adding a control alone will not make a new field writable.                                                                                                                                                                                                |
| Client validation/rendering   | [`formCatalog.ts`](../../../frontend/src/shared/A2UI/formCatalog.ts), [`formSchema.ts`](../../../frontend/src/shared/A2UI/formSchema.ts) and [`formComponents.tsx`](../../../frontend/src/shared/A2UI/formComponents.tsx) register Input, Select and legacy Slider. Role enums, value types, response parsers and baseline mapping are similarly narrow. [`catalogRegistry.ts`](../../../frontend/src/shared/A2UI/catalogRegistry.ts) already rejects unsupported catalogs, components and dispatches.                                                                |
| Form sessions                 | [`useUiForm.ts`](../../../frontend/src/features/tasks/hooks/A2UI/useUiForm.ts), [`uiFormSession.ts`](../../../frontend/src/features/tasks/hooks/A2UI/uiFormSession.ts) and [`uiFormValidation.ts`](../../../frontend/src/features/tasks/hooks/A2UI/uiFormValidation.ts) already provide drafts, generation guards, explicit submit, frozen request retries, version conflicts, invalid-field focus and account isolation. Task-specific loading, baseline mapping and success handling need extension. Sessions are memory-backed, not durable browser draft storage. |
| Existing workspace capability | [`workspaceValidation.ts`](../../../backend/validations/workspaceValidation.ts) already defines nine task/project/category create/update/delete operations. [`workspaceCommandService.ts`](../../../backend/services/workspaceCommandService.ts) validates batches, binds idempotency fingerprints/origins, executes per-step transactions and reuses domain services. This is the execution layer A6 should use.                                                                                                                                                     |
| Existing richer preview       | [`workspaceUiService.ts`](../../../backend/services/A2UI/workspaceUiService.ts), [`workspaceActionService.ts`](../../../backend/services/A2UI/workspaceActionService.ts) and [`WorkspaceSurfaceMessage.tsx`](../../../frontend/src/features/tasks/components/chat/A2UI/WorkspaceSurfaceMessage.tsx) already support editable workspace commands, descriptions, dates, assignments, project colors and lifecycle actions. Preview edits preserve command identity/order and the original field-key set; they do not expose arbitrary composable form fields.           |
| Business rules                | [`taskCommandValidation.ts`](../../../backend/validations/taskCommandValidation.ts) is stricter than REST task input: dates require an offset, category is an ObjectId, and task update status excludes `pending`. Task commands check versions and invoke lifecycle services. [`projectService.ts`](../../../backend/services/projectService.ts) and [`categoryService.ts`](../../../backend/services/categoryService.ts) enforce ownership, completion/assignment constraints, unique names and protected Uncategorized behavior.                                   |
| Concurrency and receipts      | Task update supports `expectedUpdatedAt`; project/category commands currently do not, and their MCP DTOs omit timestamps. Workspace batches are **not globally atomic**. [`WorkspaceAction.ts`](../../../backend/models/A2UI/WorkspaceAction.ts) stores frozen UI intent/resolution; shared command receipts remain authoritative business outcomes. These distinctions must survive A6.                                                                                                                                                                              |
| Projection and live updates   | [`replyValidation.ts`](../../../backend/validations/replyValidation.ts), [`replyPresentationService.ts`](../../../backend/services/replyPresentationService.ts) and [`uiPresentationService.ts`](../../../backend/services/A2UI/uiPresentationService.ts) enumerate known stored catalogs and public bindings. [`replySurfaceUpdateService.ts`](../../../backend/services/replySurfaceUpdateService.ts) preserves forms/actions/seeds while updating presentation. All need coordinated v3 support.                                                                   |

Additional limits matter: form seeds currently cap strings at 200 characters; the raw action body caps strings at 500; values are `string | number`. Merely enabling description or nullable dates would fail at these intermediate boundaries. Form sessions currently cap retained surfaces at 20 and serialized drafts at 64 KiB per conversation. Keep those caps.

The actual gap is between an existing business command layer and a restricted composable interaction layer. Orbit does not need a second CRUD engine.

## 3. Approaches considered

| Approach                                                                                                                 | Tradeoff                                                                                                                                                      | Decision                 |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Extend `interactive:v2` in place                                                                                         | Smallest wire change, but changes its complete field-map assumption and scalar types. Mixed deployments and historical payloads become harder to distinguish. | Keep v2 behavior stable. |
| Add `interactive:v3` using the existing compiler, catalog host, form sessions, UI action endpoint and workspace commands | Adds one explicit catalog discriminator and finite schema branches. Preserves strict legacy interpretation while sharing implementation.                      | **Recommended.**         |
| Add a generic model-defined form/action executor                                                                         | Could express arbitrary inputs, workflows and endpoints, but duplicates business rules and expands the trust boundary.                                        | Rejected.                |

A catalog version is a protocol compatibility boundary, not a new framework. Use explicit discriminated unions and small operation-specific mappings in the current services. Do not add a configurable business-action registry, expression evaluator, workflow interpreter, plugin loader or new persistence subsystem.

## 4. Product behavior and mode contracts

### 4.1 Choosing an interaction

- Answer ordinary questions and read/search requests in text or Markdown. No prerequisite filtering form or hidden write.
- Use a form when the user requests editing/review or when editable controls materially help finish a supported operation. Select only relevant fields.
- Continue using `grill_user` for an ambiguous target or essential decision; a form must not conceal an unresolved target choice.
- Auto continues to execute clear explicit workspace requests through existing write tools. A6 must not turn every Auto write into a form or preview.
- Ask continues to intercept ordinary business write calls into its existing workspace preview. A6 must not become a route around that interception.
- A user-requested form or optional contextual action performs zero mutations during preparation. Its explicit Save/Create/Apply click authorizes the displayed bound operation in either mode, without inserting a second Ask preview.
- Clicking a suggested reply sends ordinary chat text. It never submits a form, approves a preview or authorizes a hidden action.
- Explicit task proposals retain their dedicated review/Confirm/Cancel flow. Keep the current prohibition on interactive authoring during proposal generation and restricted continuations.

### 4.2 Examples

| User context                                             | Desired interaction                                                                                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| “Let me change the deadline on this task.”               | One DateTimeInput for `dueDate`, current value, timezone context, Clear date and Save. No title/priority controls.                    |
| “Show a form to edit the task description and priority.” | Textarea plus Select or RadioGroup. Save changes only those roles.                                                                    |
| “Let me move this task to a project.”                    | Select of server-read eligible project IDs, including No project. No invented names/IDs or project creation inside the selector.      |
| “Give me a form to create a project.”                    | Required name plus only requested optional description/color controls. Create persists once.                                          |
| Informational task response with useful next actions     | Start/Complete/Give up buttons bound to finite task updates; each has an app-owned target/effect summary.                             |
| “Show controls for renaming this category.”              | Name-only form seeded from the owned category. Protected Uncategorized remains unavailable.                                           |
| Delete a project from a contextual control               | App-owned confirmation names the project and explains that tasks become unassigned from it; final Delete submits the bound operation. |

## 5. Flexible fields and value semantics

### 5.1 Supported purposes and role allowlists

New catalog ID: **`urn:orbit:a2ui:interactive:v3`**, still protocol `v0.9`.

| Purpose           | Allowed editable roles                                                                          | Required visible fields                                              |
| ----------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `task.edit`       | `title`, `description`, `priority`, `status`, `categoryId`, `projectId`, `startDate`, `dueDate` | At least one; title/priority are not mandatory.                      |
| `task.create`     | `title`, `description`, `priority`, `categoryId`, `projectId`, `startDate`, `dueDate`           | `title`. Initial task status remains the existing `pending` default. |
| `project.edit`    | `name`, `description`, `color`, `status`                                                        | At least one.                                                        |
| `project.create`  | `name`, `description`, `color`                                                                  | `name`; initial status follows the existing service.                 |
| `category.edit`   | `name`, `description`                                                                           | At least one.                                                        |
| `category.create` | `name`, `description`                                                                           | `name`.                                                              |

`fields` keeps the existing **role → fieldKey** shape, but the role set is operation-specific and partial. A selected required domain field remains required when displayed; omitting title/name from an edit never clears it. Each declared field has exactly one supported visible control, each form has exactly one matching submit action, and every action is referenced by a visible Button. Reject aliases that duplicate a role, duplicate field keys within a form, unbound controls, orphan forms/actions and purpose/action mismatches.

Keep maximum 4 forms, 8 fields per form, 10 actions, 100 total components, depth 10, 128 KiB surface payload and existing reply limits. A form targets one resource and one command. Multiple unrelated forms may share a surface but submit independently; dependent/bulk operations remain the existing workspace preview/batch flow.

### 5.2 Patch semantics

- Edit submission contains exactly the declared field keys. Mapping produces a patch containing only their roles; unrelated resource fields are never sent back.
- Unchanged declared values may be included, matching current form behavior. A completely unchanged edit is disabled client-side; this is UX, not authorization.
- For create, omitted optional roles retain existing domain defaults. Show a concise app-owned summary of consequential defaults, such as Medium priority, Uncategorized, no project and the existing start-date default; do not silently invent due dates.
- Description clears to `""`, never `null`. Task start/due dates and project assignment may clear to `null`. Empty required title/name is invalid. Priority and status cannot clear.
- Category selection uses an actual owned category ID. “Uncategorized” resolves to its real ID; it is not `null`, an empty-string sentinel or an invented `$reference`. Missing default category is an actionable error.
- The new value union needs only bounded strings and `null`; legacy numbers remain accepted solely by their legacy catalog. Do not introduce arbitrary objects, arrays, booleans, file values or nested property paths.
- Keep server-authoritative baselines separate from AI-proposed `initialValues`, as specified below. Validate proposals through the same role rules, render them as unsaved drafts and reject proposals for undeclared fields. Neither proposals nor display metadata can change a target, task version or committed outcome.

### 5.3 Authoritative baseline versus proposed draft

Keep three distinct concepts in the existing form session and compiled data model:

| Value           | Source and meaning                                                                                                                                               | Permitted changes                                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `baseline`      | For edits, declared field values from an authenticated, owned resource read; for creates, the server-defined empty/default form state, not a persisted resource. | An authoritative read accepted through the recovery flow, or a confirmed command result. Never an AI proposal or unconfirmed submission. |
| `baseUpdatedAt` | For task edits only, the task version from the **same read/result** as the baseline.                                                                             | With its corresponding authoritative baseline; never independently copied from a proposal, an error message or a newer background fetch. |
| `values`        | The current unsaved draft: a copy of baseline overlaid with validated proposed `initialValues`, then user edits.                                                 | Draft editing, explicit discard/recovery choices or a confirmed result; never a background overwrite of dirty values.                    |

For a fresh session, capture baseline/version first, then apply `initialValues` only to `values`. Differences are dirty immediately, even before the user touches a control; Save may be enabled for a valid changed edit and dirty-navigation guards apply. A proposal equal to baseline is unchanged. Missing proposals leave baseline values intact. Create forms remain unsaved regardless of whether their displayed defaults differ from the empty/default baseline; creation always needs an explicit Create submission.

Example: an owned task has priority Medium and version V1; AI proposes High. Baseline stays Medium/V1, draft displays High and is dirty. Discard restores Medium and sends no write. Save submits High against V1. Only a confirmed receipt/result establishes that High was saved; if the request fails or becomes uncertain, High remains an unsaved/frozen proposal.

Persist/compile the authoritative baseline and proposed draft separately, including their provenance. Hydration of a retained session preserves its dirty draft and frozen intent; remount, history reload and presentation patches must not relabel proposals as authoritative, reapply discarded proposals, or reset a resolved action to its original draft. When no unsent session survives a full reload, reconcile authoritative outcome/recovery metadata first. For an unresolved historical form with no admitted attempt, initialize from an owned baseline read without automatically reapplying stored AI proposals; only a newly authored form receives the initial proposal overlay automatically. This prevents a discarded proposal from returning without persisting unsent drafts. Do not imply that unsent user edits were persisted. Confirmed results may advance the matching session's baseline/version only under its existing account/request/generation guards, without overwriting a later edit.

Do not satisfy this requirement by changing the legacy v1/v2 seed interpretation. Add the minimal v3 baseline/draft distinction through the existing form infrastructure.

### 5.4 Domain validation remains authoritative

Use the existing workspace/task command schemas, not the broader REST shapes, as the mutation contract:

- Task title 1–200 after trim, description at most 1,000, priority Low/Medium/High. Mutable statuses are `in-progress`, `completed`, `given-up`; `pending` may be displayed as the current state but is not a selectable transition. When status is an editable role on a pending task, show that current state as a disabled option/context and require selection of an allowed transition before submission. Lifecycle services retain all transition rules.
- Project/category name 1–100 after trim, description at most 500. Project status active/completed and six-digit hex color follow existing validation/normalization.
- Dates require valid offset-bearing ISO timestamps or explicit `null`; validate start/due ordering against the effective merged task, including the field not shown in the form.
- Task ownership, assignment ownership, completed-project assignment restrictions, project completion eligibility, duplicate-name handling and protected Uncategorized behavior are checked again at execution.
- Preserve project/category deletion hooks and resulting task references/statistics. No direct repository writes from the A2UI adapter.

A6 does not add task reopening to pending, category null assignment, task recurrence, tags, budgets, progress percentages, project scheduling or category colors.

## 6. Controls supported by real domain fields

Author-authored controls retain the small shape `{ id, component, label, formKey, fieldKey }`. The model selects an allowed control; the server derives its bindings, limits, options and required/clearable state. No model-supplied validator, URL, HTML, script, regex, arbitrary data path or option ID list.

| Component                        | Supported roles                                                 | Behavior                                                                                                                                                                 |
| -------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Input (existing)                 | Task title; project/category name                               | Bounded single-line text, required when present.                                                                                                                         |
| Textarea (new)                   | Task/project/category description                               | Multiline plain text; correct per-domain length limit, IME support and visible errors.                                                                                   |
| Select (extended)                | Priority, task/project status, task category/project assignment | App-defined enums or server-owned reference options. Explicit nullable No project option; never default a missing value to the first real entity.                        |
| RadioGroup (new)                 | Priority and task/project status only                           | Alternative for small finite enums; standard keyboard radio behavior. Select and RadioGroup are interchangeable only for these roles.                                    |
| DateTimeInput (new A2UI adapter) | Task startDate/dueDate                                          | Reuse the existing shared date-time input and local-offset utilities where correct; expose Clear date and the browser-local timezone used by existing workspace editing. |
| ColorInput (new A2UI adapter)    | Project color                                                   | Reuse existing workspace color-control behavior, six-digit hex value and accessible text/validation. Project color is domain data, not permission to inject CSS.         |

Keep legacy Slider readable; do not restore `tasks.preview` or add a Slider to writes that have no numeric domain field. Checkbox/Switch, NumberInput, MultiSelect, uploads and arbitrary custom controls are deferred until there is a supported business field and validation contract.

### References and dates

Reference options are prepared on the server using owned project/category reads, capped at the existing 1,000 options per resource and the total payload limit. Show an incomplete-options notice when truncated; never imply the list is exhaustive. The current selected owned ID must be represented even outside the initial slice. Completed projects cannot become a new assignment, while an already assigned completed project can remain unchanged. No writes occur on option selection or control blur. If no valid option exists, disable submission and explain the cause.

Do not invent a remote-search endpoint for selectors. For larger sets, resolve the target through the existing conversation/read flow and generate a new bounded surface. Revalidate selected references at submit; a stale/deleted/foreign ID is never silently reassigned.

Use the existing browser-local editing convention, show the timezone, and convert explicitly to an offset-bearing timestamp. A locale switch changes display order, not the stored instant. Preserve an untouched value's seconds/offset rather than truncating it merely by rendering. Invalid/unfinished date text must block submission; it must not submit the last valid hidden value. Include impossible-calendar-date and DST round-trip cases. If the shared input cannot expose validity or rejects these incorrectly, make only the necessary additive validity support and verify existing consumers. Do not add a new date-picker library or reinterpret dates using the server timezone.

## 7. Finite action and authoring contract

Use the existing nine workspace operation names; do not create aliases for every status or assignment change.

| Action names                                       | V3 form binding                               | V3 fixed contextual binding                                                                      |
| -------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `task.create`, `project.create`, `category.create` | Required matching create form.                | Use the existing workspace preview for fully specified fixed creation; no second v3 create path. |
| `task.update`, `project.update`, `category.update` | Matching edit form plus verified target `id`. | Verified target `id` plus a nonempty, schema-valid `changes` subset.                             |
| `task.delete`, `project.delete`, `category.delete` | No editable delete form.                      | Verified target `id`, app-owned destructive confirmation and final explicit submit.              |

Start/complete/give-up use `task.update.changes.status`; move/unassign/reschedule use the existing assignment/date fields. Project completion/reactivation uses `project.update.changes.status`. Keep legacy v1 `task.complete` unchanged. Unknown operations, guessed target IDs and model-defined handlers are rejected.

### Authoring shape

Continue using `present_interactive_ui` and interactive `emit_reply_block` specs. Add an explicit `catalogId: "urn:orbit:a2ui:interactive:v3"` discriminator for new authoring; legacy untagged v1/v2 requests retain their current parser paths. Do not infer a catalog by guessing from control names.

V3 uses existing `fallbackText`, `components`, `displayData`, `forms` and `actions` maps. `companionText` remains the existing tool-level field, not a nested surface field. `forms` may be empty for fixed actions. A form definition is `{ purpose, fields, initialValues? }`. An action is exactly one of:

- Create form: `{ name: <allowed create name>, formKey }`.
- Update form: `{ name: <allowed update name>, id, formKey }`.
- Fixed update: `{ name: <allowed update name>, id, changes }`.
- Fixed delete: `{ name: <allowed delete name>, id }`.

Reject mixing `changes` with `formKey`, extra properties, `$references` and client/model-provided execution IDs or timestamps. New composable forms are single-resource controls; existing typed `$earlierKey` dependencies stay solely in workspace batches.

Example: a due-date-only form, before server compilation:

```json
{
  "catalogId": "urn:orbit:a2ui:interactive:v3",
  "fallbackText": "Edit the task deadline and save.",
  "components": [
    {
      "id": "root",
      "component": "Card",
      "title": "Task deadline",
      "children": ["deadline", "save"]
    },
    {
      "id": "deadline",
      "component": "DateTimeInput",
      "label": "Due date",
      "formKey": "schedule",
      "fieldKey": "deadline"
    },
    {
      "id": "save",
      "component": "Button",
      "label": "Save deadline",
      "actionKey": "saveDeadline"
    }
  ],
  "displayData": {},
  "forms": {
    "schedule": { "purpose": "task.edit", "fields": { "dueDate": "deadline" } }
  },
  "actions": {
    "saveDeadline": {
      "name": "task.update",
      "id": "0123456789abcdef01234567",
      "formKey": "schedule"
    }
  }
}
```

The example ID is illustrative. At runtime, the server verifies the actual ID and injects its authoritative target identity, current value, baseline and command mapping.

## 8. Preparation, bindings and submission

### 8.1 Preparation and display

1. Validate the authoring spec and finite purpose/action/role/control combinations.
2. Read and authorize existing targets and required reference lists. Never create a category/project simply to prepare a form.
3. Generate opaque action IDs, bind immutable operation/target/declared roles/fixed changes and capture task update versions on the server. Keep stored intent separate from public display metadata.
4. Compile through the existing A2UI host/catalog path. Inject authoritative baseline/version separately from proposed draft values, plus validation metadata, error paths and action states. Initialize sessions according to section 5.3. Public bindings expose only the data required to render, load and submit safely; they are not trusted as authority.
5. Render an app-owned operation/target summary and selected-field summary from the verified binding. Fixed changes and deletion consequences must be visible even if model-authored labels are misleading. Unsupported or mismatched surfaces fail closed to text.

### 8.2 Existing action endpoint

Extend `POST /api/ai/conversations/:conversationId/turns/:turnId/surfaces/:surfaceId/actions`; do not add direct browser calls to ordinary CRUD endpoints for A6 writes.

- Fixed action input: `{ requestId, actionId }`.
- Form input: `{ requestId, actionId, values, baseUpdatedAt? }` with exact declared keys and role-specific scalar types. Task edit requires `baseUpdatedAt`; create/project/category forms do not gain a fictitious version field.
- The outer parser must accommodate 1,000-character descriptions and nullable values; per-role schemas remain stricter. Keep the existing 16 KiB action request limit and reject oversize input before execution.
- Resolve action and form from the **stored owned source surface**, not submitted target IDs, role names, commands, catalog IDs, mode claims or public metadata.
- Preserve authenticated USER-only entry, conversation ownership, active/nondeleted source turn/surface and `turn.status === "completed"`. Streaming, cancelled, failed, timed-out or interrupted source turns never authorize execution.
- Compile accepted values into **one** existing `WorkspaceCommand`, validate it with the existing workspace schema and execute through `workspaceCommandService` with the authenticated user and full A2UI origin, including the actual action ID.

For task updates, map the submitted authoritative `baseUpdatedAt` to existing `expectedUpdatedAt` and let its transactional check decide conflicts. Fixed task updates use the version captured in the binding. A stale fixed action needs a refreshed/new surface, not an automatic overwrite. Recovery of editable task forms follows section 9.4.

Project/category writes retain current last-write-wins patch semantics and execution-time ownership/business checks. Their baseline values support display, draft comparison and discard; they are **not concurrency tokens**. Do not add `expectedUpdatedAt`, a version column, generalized compare-and-swap, cross-resource locks or changed REST/MCP behavior for these resources. The one-shot UI claim prevents duplicate submissions of one bound intent; it does not prevent independent clients from updating the same project/category. Changes to their concurrency model require separate scope, not a broad CRUD refactor inside A6.

### 8.3 Results and errors

Add a strictly validated v3 result branch carrying `{ requestId, actionId, kind, result }`, where `kind` is the stored operation and `result` is the existing `WorkspaceBatchResult` restricted to one matching command result. Resource output uses existing Task/Project/Category DTO validators and mappers. Reject mismatched identity, operation, resource kind or target; a create result supplies its committed new ID. Deletion includes its owned receipt output and `deleted: true` without requiring the removed resource to exist.

Do not translate a one-command `partial` response into success or infer zero effects from its empty results alone. The adapter distinguishes confirmed commit, definitive zero-effect rejection and uncertain execution using section 9. A batch reservation receipt only binds intent; it is not a successful business-step receipt. Existing multi-step workspace partial results keep their current meaning and UI.

Map role/value validation errors back to declared `values.<fieldKey>` paths, preserve drafts and focus the first invalid control. Non-field errors remain visible at form/action level. Never expose raw internal exceptions. Existing `409 AI_0010` and version conflicts retain authoritative reload/dirty-draft behavior; do not silently change the baseline and resubmit.

## 9. Idempotency, one-shot actions and recovery

Reuse command receipts, origin checks, the existing per-user transaction/lock and [`WorkspaceAction`](../../../backend/models/A2UI/WorkspaceAction.ts) for frozen UI intent. Extend that existing record only with the bounded A6 source/action/submission and attempt-resolution metadata needed below. Do not add a second business receipt collection, a generic workflow engine or nested command transactions. The states below describe required observable behavior; they do not require a new global state-machine subsystem.

### 9.1 Atomic admission and one-shot claims

**Create forms, fixed updates and deletes are one-shot per bound action**, not merely once per request ID. An editable update form can accept later explicitly changed submissions, but only one unresolved attempt may own its action at a time.

- Scope claim identity to authenticated user + conversation + source turn + surface + action ID. Keep this identity independent of the request ID so two tabs using different UUIDs contend for the same bound action. Existing workspace preview claim identities remain unchanged.
- Before any command execution, atomically validate admissibility, acquire the claim and freeze request ID, canonical payload fingerprint, exact draft values, baseline version, normalized command and full A2UI origin in the existing intent storage. Use a unique claim identity and conditional state/attempt update under the existing transaction pattern; a client-side disabled button or read-then-insert check is insufficient.
- Admission returns one decision: admit a new attempt; resume the exact current attempt; return its terminal outcome; or reject a competing/mismatched intent. A different request ID cannot replace an applying/uncertain attempt. A committed one-shot claim is permanent for that bound action, even after reload or resource deletion.
- Identify the admitted attempt with a server-owned generation/attempt identity. Any worker must still own that attempt at the command's transactional `beforeWrite` guard. A delayed worker from a definitively closed attempt cannot execute after its claim was released or replaced. Concurrent exact retries use the same command key/receipt path, rather than independently acquiring execution authority.
- Derive the command/batch idempotency key from the accepted request ID, for example `ui_ctx_<requestId>`. Preserve that key and the complete origin on every retry; existing per-user receipt fingerprint/origin checks detect reuse across actions/surfaces. Do not rebuild a frozen command from newer live values.
- Keep each admitted request's terminal decision/fingerprint recoverable in the existing intent/receipt storage. Releasing the current claim must not erase the old rejection or allow an old UUID to be admitted again. Changed payload/origin under a reused request ID conflicts.

Claim/freeze commit and business execution are separate phases; the existing command service owns the business transaction and its receipt. If execution never starts after a crash, the admitted frozen attempt remains the only retryable intent until reconciled. Do not put an existing command transaction inside the claim transaction.

### 9.2 Outcome classification and claim release

| Classification                   | Required server evidence                                                                                                                                                                                                          | Claim and permitted next action                                                                                                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Confirmed commit                 | A matching authoritative business-step receipt/result with the expected user, fingerprint, origin and operation.                                                                                                                  | Resolve the one-shot claim, return the committed output and disable fresh submissions. Editable update forms may later submit a new explicit edit against a confirmed baseline.              |
| Definitive zero-effect rejection | Validation rejected before execution admission, or the admitted command is known to have terminated before any business commit, with confirmed transaction abort/pre-write rejection and its worker fenced from future execution. | Record a terminal rejection for the request. Only then may a conditional server transition release the claim for corrected explicit input under a new UUID. No business rollback is implied. |
| Applying or uncertain            | Execution is pending, receipt reconciliation is unavailable, a response/commit acknowledgement is lost, or the server cannot establish whether the command committed or can still run.                                            | Retain the frozen claim and values; permit only exact-attempt reconciliation/retry. Do not admit a new intent or claim success/zero effects.                                                 |

An empty `results` array, a `partial` label, HTTP 4xx/5xx, a missing receipt at one instant, an elapsed timeout or an absent UI projection is **not sufficient** proof of zero effects. Only an allowlisted, proven pre-write/aborted failure is definitive. Unknown transaction-commit outcomes, network errors and projection failures remain uncertain. A batch intent-reservation receipt is not proof of a business commit; a missing business receipt while a worker can still commit is not proof of rejection.

If a matching business receipt exists, reconciliation resolves to committed, even when a client error or earlier stale UI suggested failure. An admitted terminal zero-effect attempt returns its recorded rejection on an exact replay and never reruns that rejected command. Corrected submission needs a new request ID and, for version conflicts, the recovery below. Claim release must atomically check the current attempt/generation and definitive evidence, so it cannot clear a newer or already committed claim.

### 9.3 Receipt reconciliation and safe retries

For an admitted attempt, resolve through the existing authenticated source/action and intent/receipt paths. Match user, full origin, request/command key, canonical fingerprint and expected operation/resource before projecting an outcome. Do not accept a public binding or submitted resource ID as execution evidence.

- A matching committed business receipt returns its original output and repairs a missing/stale UI resolution projection without executing again. Preserve committed deletion output without requiring the removed resource to exist; retain existing replay ownership policies for other resources.
- If execution remains unresolved and there is no confirmed receipt, only the original frozen submission may retry through the existing idempotent command service, under its current claim/attempt guard. Concurrent retries must converge on the same receipt. Never assign a new UUID, change values/baseline/origin or retry just the apparent failed portion.
- A known terminal rejection returns its recorded error. A reused UUID with different input is a conflict; a competing UUID receives an already-resolved or unresolved-action response and cannot steal execution authority.
- If the server cannot reconcile the receipt or admission state, keep the action uncertain and explain that recovery is unavailable. Waiting, reconnecting, changing tabs, flag changes and background refresh do not release the claim.
- Project the minimal owned resolution and exact frozen submission needed for recovery through existing conversation/turn hydration. A full reload can recover admitted execution even though unsent drafts remain memory-backed; no localStorage draft persistence is added.
- After confirmed commit, invalidate workspace and conversation queries under the active account/session guards. Do not cast receipt DTOs directly into unrelated cache shapes or let a late response overwrite a newer draft.

### 9.4 Explicit task-baseline recovery after conflicts

A definitive `TASK_VERSION_CONFLICT` closes the rejected request with zero business effects, but **does not recover the form baseline**. Keep the draft, original baseline/version and visible conflict context. Require baseline recovery before another submission, even if the user edits a field or chooses Keep editing; those actions cannot clear the recovery-required condition.

1. An explicit **Load latest** action reads the same owned task through existing read infrastructure. Hold the returned values/version as a recovery candidate; do not overwrite dirty values, copy only its timestamp or rerun AI proposals.
2. Present the relevant latest values alongside the user's draft. The user explicitly chooses **Keep my edits on latest** (accept the new authoritative baseline/version, preserve the current draft and recompute dirty/validation state) or **Discard edits and use latest** (accept the pair and replace the draft). Discarding a dirty draft requires its existing discard confirmation. Neither choice submits a mutation.
3. Only after a successful owned read and explicit acceptance of the baseline/value pair may Save become available. Saving is a new explicit submission with a new request ID and the recovered version. If the resource changes again, repeat conflict recovery; never automatically retry with the newer timestamp.

If the read fails, ownership is lost, the task is deleted, or the account/session/draft generation changes while it is in flight, keep submission blocked or mark the action unavailable as appropriate; retain unsaved values without projecting a successful recovery. Background query refetch, SSE/history updates and receipt reconciliation alone do not rebase dirty values. An uncertain request must first be reconciled before this conflict flow can treat it as a rejected attempt. A stale fixed action requires a refreshed/new surface, not editable-form rebasing.

Project/category forms retain their existing concurrency behavior; an explicit reload/discard may refresh displayed values, but A6 does not add a task-style version-conflict protocol to those resources.

The frozen-intent record coordinates UI submission and recovery; only existing command services execute business effects. A6 adds no automatic partial-retry engine, undo service or all-or-nothing guarantee across separate forms.

## 10. UI/session and progressive behavior

Reuse `useUiForm`, `uiFormSession`, `useUiAction` and the existing host boundaries. Generalize only the task-specific resource loading, field metadata, baseline projection, result handling and cache invalidation that A6 requires. Keep pure schema/mapping code out of already large rendering/hooks where a small adjacent module is clearer; avoid an extensible executor abstraction.

- Typing, selecting, clearing, focusing and blurring only update drafts. Save/Create/Apply or final Delete is the explicit business submission. Pressing Enter in a text field never silently submits; RadioGroup arrows and selector keys never dispatch a mutation.
- Delete requires an app-owned confirmation naming the actual resource and lifecycle consequences, then a final Delete click; Cancel makes no request. This UI confirmation does not insert a second Ask workspace preview.
- Keep bounded edit/create cards and existing glass framing. Fixed task actions may reuse the A5 compact task row only where its validated shape fits; complex/multiple actions remain clear card groups.
- Preserve dirty-navigation/unload guards, frozen uncertainty, exact retry, field errors, form capacity limits, focus, IME and session-generation/account guards. AI-proposed changes count as unsaved drafts under section 5.3. V3 conflict controls must implement section 9.4: Keep editing cannot dismiss the baseline-recovery requirement or enable Save. Leave legacy v1/v2 behavior unchanged. Warn rather than evict a dirty/pending session.
- Pending/uncertain actions cannot edit their frozen payload. Confirmed create/delete/fixed actions show a resolved state and cannot silently become a fresh intent on rerender.
- Presentation-only progressive updates must preserve operation, target, action IDs, forms, field roles, control identities/types, authoritative baseline/version, proposed initial values, rules/options and recovery/claim state. They cannot insert fields, change action meaning or reset dirty values. Changing executable intent requires a new surface.
- Cover V1/V2 light/dark, full-page/docked/floating chat, narrow mobile and long EN/VI copy. Use labels, inline described errors, 44px targets, visible focus and existing localized controls/tokens. Do not redesign proposals, clarification or the surrounding shell.

## 11. Compatibility and rollout

- Retain existing v1/v2 stored payloads, parsers and action result shapes. The legacy title/priority form remains valid and unchanged. Do not migrate or rewrite stored surfaces.
- Add v3 to singular surfaces, block unions, storage/checkpoint validation, history projection, SSE hydration, renderer routing, public bindings and presentation-update guards together. Unknown catalogs/components retain validated text fallback.
- Introduce one **temporary**, default-off rollout switch, `A2UI_CONTEXTUAL_ACTIONS_ENABLED`, requiring composition + interactive + forms flags. It gates v3 authoring/discovery **and execution**, including fixed v3 actions. Do not change existing flag defaults or task proposal/workspace behavior.
- While the temporary switch is disabled, preserve readable fallback/resolved history and read-only receipt reconciliation, hide new tool authoring options and reject v3 execution, including mutation retries. Park unresolved claims without releasing them; exact mutation retries resume only after capability is enabled again. Do not advertise disabled operations in skills/capability summaries.
- Deploy v3-aware readers before enabling new authoring; retain a v3-aware rollback build. A pre-v3 server may reject stored reply unions before fallback, so merely turning off the flag does not make arbitrary old-binary rollback safe. No database deletion/downmigration is part of rollback.
- Update developer skill examples and version hashes with the actual registered capabilities. Discovery must remain bounded and accurate. No new LLM request just to generate a form.

### Temporary flag retirement

This switch controls rollout risk, not a permanent product mode. Record its purpose and retirement checklist in the A6 release review. Retire it in a scoped follow-up once **all** of these conditions are evidenced:

1. All A6 launch acceptance criteria pass on the final enabled source/skill versions, including real-provider and browser evidence; no mandatory result remains blocked or unreviewed. The off-path fallback and rollback rehearsal have also passed. For A6-19, launch requires the recorded retirement checklist; removal-specific checks run with the subsequent retirement change, not as a circular prerequisite to enabling A6.
2. V3 has completed one normal production release cycle: initial enablement, an observation window with start/end dates and deployment versions recorded in the review, and a subsequent v3-aware release. Outcome monitoring shows no unresolved authorization, duplicate-write, uncertain-claim reconciliation or dirty-baseline recovery defects that require this switch.
3. All supported deployments have v3-aware readers and the intended enabled configuration, and a tested v3-aware rollback build is retained. Disabling the switch has not left unresolved admitted attempts without a reconciliation/recovery path.
4. The retirement change removes this flag's runtime branches, capability/discovery conditions and active configuration examples together. V3 becomes available wherever the **existing composition + interactive + forms gates** permit it; those gates and their defaults, authorization, explicit submission and legacy compatibility remain unchanged.
5. Retirement verification covers enabled behavior, the surviving parent gates, v1/v2 history, pending/committed/rejected claim recovery across the upgrade and rollback compatibility. Remove obsolete off-path tests for the retired switch, retain parent-gate/unsupported-catalog tests and mark historical rollout documentation as retired rather than rewriting evidence.

No automatic expiry or mere passage of time retires the flag. Until the evidence and scoped removal change exist, keep it temporary and tracked; do not add a parallel permanent v3-specific feature switch. This spec revision authorizes neither rollout nor flag-removal implementation.

## 12. Acceptance and required evidence

These are requirements for the later implementation plan, not results from this research.

| ID    | Acceptance criterion and decisive evidence                                                                                                                                                                                                                                                                                                                                                                             |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A6-01 | A task dueDate-only, priority-only and description-only v3 form validates, renders and updates only its declared roles. A payload with an undeclared title/priority change fails before business execution.                                                                                                                                                                                                            |
| A6-02 | Create forms require title/name, edit forms require at least one supported role, and invalid purpose/action/control/role combinations, orphan fields/actions, duplicate keys and extra properties fail closed. Legacy v1/v2 fixtures retain their existing behavior.                                                                                                                                                   |
| A6-03 | Task/project/category description limits pass at every authoring/seed/compiled/body/session/result boundary, including a valid 1,000-character task description and invalid overflow. Explicit date/project nulls work; missing keys are not null clears.                                                                                                                                                              |
| A6-04 | All new controls render through the real catalog/host, validate keyboard/IME/EN/VI behavior and keep explicit submission. Unsupported boolean/numeric/upload/custom-path controls never authorize a write.                                                                                                                                                                                                             |
| A6-05 | Task create/update/delete, lifecycle changes, schedule changes and assignment/unassignment use existing commands and receipts. Assert persisted state, timestamps and stats, not just handler calls. Task create remains pending; pending is not offered as an update transition.                                                                                                                                      |
| A6-06 | Project and category create/update/delete, project color/status and protected-category failures preserve existing business rules and deletion hooks. Completion eligibility and completed-project assignments cannot be bypassed by form values or forged fixed actions.                                                                                                                                               |
| A6-07 | Foreign target/reference IDs, another user's conversation/turn/surface/action, non-USER roles and non-completed source turns fail before writes. Tampering with action IDs, role paths, target IDs, mode or fixed changes never broadens authority.                                                                                                                                                                    |
| A6-08 | Auto explicit writes still execute directly; Ask ordinary writes still produce the existing preview with zero writes until Apply. A requested form submit/contextual click executes once without a second Ask preview. Suggested replies, control changes and generated UI perform zero implicit writes. Proposal/continuation restrictions remain.                                                                    |
| A6-09 | Atomic claim admission permits only one unresolved attempt for a bound action. Different UUIDs across tabs cannot duplicate one-shot create/fixed/delete actions; exact retries converge on the same receipt and mismatched payload/origin conflicts. Test crash/response loss between claim, commit and projection, plus delayed stale workers fenced at beforeWrite.                                                 |
| A6-10 | Only proven pre-write/aborted terminal rejection releases a claim for corrected input; zero results, absent receipts or timeouts alone do not. Old rejected UUIDs cannot run after replacement. Reconciliation repairs a missing projection from a committed receipt, while unknown execution remains frozen through reload/account-safe recovery.                                                                     |
| A6-11 | After a task conflict, edits/Keep editing/background refresh cannot enable Save. Explicit Load latest plus acceptance of baseline and matching version is required, preserving the draft unless discard is chosen; saving needs a new UUID. Failed/stale recovery reads keep submission blocked. Project/category tests retain existing last-write-wins/business rules without new version fields or CRUD refactoring. |
| A6-12 | Dates round-trip across offsets, seconds, EN/VI and DST; impossible/unfinished input blocks submission; clear is null; ordering uses the unedited opposite date. Server timezone cannot shift the submitted instant.                                                                                                                                                                                                   |
| A6-13 | Server-owned reference options handle empty/truncated lists, current selections outside the cap, deleted/foreign IDs and completed-project eligibility without a hidden create/query/write on control change.                                                                                                                                                                                                          |
| A6-14 | Presentation updates preserve dirty values/focus and cannot change executable fields, options, target or action identity. Singular, block, stream, reconnect and history paths agree; flag-off and old-client unsupported-catalog behavior is read-only fallback.                                                                                                                                                      |
| A6-15 | Personally observed Playwright flows cover V1/V2, light/dark, EN/VI, mobile/tablet/desktop, full-page/docked/floating, keyboard and error/retry/conflict states. Existing proposal/workspace/clarification interactions remain usable.                                                                                                                                                                                 |
| A6-16 | Real-provider cases generate schema-valid focused forms and useful actions for each resource, avoid mandatory irrelevant fields/unsupported controls and respect Auto/Ask. Record final source/skill hashes, observed outputs/effects, latency and blocked cases. Deterministic provider tests do not substitute for this evidence.                                                                                    |
| A6-17 | An AI priority proposal High over authoritative Medium/V1 produces baseline Medium/V1 and dirty draft High before user input. Discard restores Medium without a write; failures keep the draft; unconfirmed submissions never advance baseline/version. Explicit owned-read recovery follows section 9.4. Remount/progressive/history paths never promote or reapply discarded proposals.                              |
| A6-18 | Fault-injected admission/reconciliation tests distinguish definitive abort from unknown commit acknowledgement, empty partial results, missing/late business receipts and projection failure. Conditional claim release cannot clear a newer claim; old workers/UUIDs remain fenced, and committed deletion reconciles without a live target.                                                                          |
| A6-19 | The release review tracks the temporary switch and every retirement condition in section 11. Eventual retirement removes the v3-specific gate/config/discovery branches together while preserving parent gates, legacy readers, owned receipt recovery and tested rollback compatibility; elapsed time alone is insufficient.                                                                                          |

Before implementation, derive meaningful RED tests from missing A6 behavior, then GREEN through the actual API/renderer/business paths. Reuse existing validation, form protocol/session, action, workspace integration and live Playwright harnesses; add fixtures/cases instead of a separate evaluation framework. Extend the A5 evaluation runner with A6-specific cases and keep previous A5 evidence immutable.

## 13. Affected integration points and verification expectations

A later plan should name exact edits and commit boundaries after approval. Expected affected areas:

- **Contracts/validation:** `backend/types/A2UI/IUiForm.ts`, `IUiAction.ts`, `IUiSurface.ts`, `backend/types/IReplyBlock.ts`, `backend/validations/A2UI/{formUiValidation,interactiveUiValidation,uiActionValidation}.ts`, `backend/validations/replyValidation.ts`; frontend `shared/types/A2UI/{uiForm,uiAction}.ts`, `shared/types/{domain,replyBlocks}.ts`, `shared/A2UI/{formSchema,formCatalog,catalogRegistry}.ts` as needed. Isolate v3 branches so legacy schema behavior is explicit.
- **Compilation/gating/projection:** `backend/services/agentUiService.ts`, `replyPresentationService.ts`, `replySurfaceUpdateService.ts`, `services/A2UI/{formUiService,interactiveUiService,uiActionService,formActionService,uiPresentationService}.ts`, `config/A2UI/composition.ts`; trace singular history, stored checkpoints and streaming consumers, not just block rendering.
- **Execution/recovery:** existing `workspaceCommandService.ts`, `services/A2UI/workspaceActionService.ts` patterns and `models/A2UI/WorkspaceAction.ts`. Reuse the command executor; do not route v3 through the workspace endpoint by accepting browser-supplied command arrays. Only the minimal freeze/resolution adaptation belongs here.
- **Frontend:** `shared/A2UI/formComponents.tsx`, `shared/A2UI/surfaceUpdate.ts`, `features/tasks/components/chat/A2UI/{UiSurfaceMessage,FormSurfaceMessage,InteractiveSurfaceMessage}.tsx`, `features/tasks/hooks/A2UI/{useUiForm,uiFormSession,uiFormValidation,useUiAction}.ts`, `shared/services/uiActionService.ts`, shared date/select controls, existing workspace query invalidation and EN/VI copy.
- **Guidance/docs:** `backend/skills/content/{ui-composition,orbit-workspace}/SKILL.md` and manifests, existing runtime config examples (never real environment files), `docs/a2ui-task-proposals.md`, `docs/agent-chat-architecture.md`, this spec and the subsequent A6 plan/review.

Reuse tests in `backend/validations/test/formUiValidation.test.ts`, `backend/services/test/{formUi,uiAction,replyPresentation,replySurfaceUpdate}.test.ts`, `backend/services/test/{formAction,uiAction,workspaceAction,workspaceCommand}.integration.test.ts`, controller tests, `frontend/src/shared/A2UI/test/{formProtocol,surfaceUpdate}.test.tsx`, form hook/session tests and `FormSurfaceMessage` tests. Reuse `backend/scripts/seed-interactive-action-test.ts`, `seed-workspace-test.ts`, `frontend/e2e/{ui-forms-live,interactive-task-actions-live,workspace-actions-live,progressive-ui-live}.spec.ts` and their current Playwright configs. Use disposable databases; fixtures alone do not prove ownership, transaction or receipt behavior.

Implementation verification must follow [the repository workflow](../../workflow.md): focused RED/GREEN tests, affected integration suites, personally run browser flows, backend/frontend `pnpm test`, `pnpm run lint`, `pnpm run format:check` and `pnpm run build`, from each corresponding package using pinned pnpm. Record exact commands, source versions and observed results, including every skipped/blocked provider/browser case. Approval of this spec does not authorize deployment or imply verification has passed.

## 14. Non-goals and review decision

No arbitrary model-defined actions, dynamic catalogs, scripts, expressions, endpoints, business-operation plugins, second execution framework, new state library, broad CRUD refactor, dependency upgrade, generic form builder, bulk/dependent v3 command editor, document tools, new domain fields or unrelated design-system rewrite.

The v3 direction and finite capability scope are approved. This 2026-12-08 revision records the requested baseline/draft separation, atomic claims and outcome reconciliation, explicit conflict recovery, unchanged project/category concurrency and temporary flag retirement criteria. Review the refined specification next. Do not create an implementation plan or implement code as part of this revision; those steps require subsequent instruction.
