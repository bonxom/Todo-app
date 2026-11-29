# A2UI form controls using existing task capabilities

Status: proposed for review; documentation only. Milestone 3 of the [roadmap](2026-11-27-a2ui-evolution-roadmap.md). [Implementation plan](../plans/2026-11-28-a2ui-form-controls.md).

## Goal and scope

Add Input, Select and Slider alongside existing Button, with two concrete forms:

1. Edit an owned task's title and priority through shared `taskCommandService.update`.
2. Find tasks with a search Input, status Select and result-count Slider (1–50); submit through existing `taskService.getAll`.

Slider controls query pageSize, an existing numeric read parameter. It does not invent duration/progress fields or cause a database mutation while dragging. Search results are transient client query state and are not recorded as committed business outcomes.

This feature depends on milestone 1 and works with a singular surface or milestone 2 blocks. It does not require progressive rendering. When implemented after milestone 2, both legacy and block source lookup must work.

## Global constraints

- A2UI forms call shared application commands/queries; no A2UI-specific task rules or write receipts.
- Keep pnpm@11.21.0, A2UI v0.9 and @a2ui/react and @a2ui/web_core 0.15.0; no dependency upgrades.
- Preserve interactive:v1 task.complete requests, old receipts and Task Proposal contracts exactly.
- Shared frontend controls receive form/action callbacks; they never import feature APIs or stores.
- Per surface: at most 4 forms, 8 fields per form, 10 actions, 100 nodes, depth 10, 128 KiB and 16 A2UI messages.
- Drafts remain in memory, scoped to account/conversation/turn/surface/form; no localStorage persistence.

## Catalog and component contract

Use a new `urn:orbit:a2ui:interactive:v2` catalog. This is an Orbit catalog revision, not an A2UI protocol version change. v1 is unchanged, and clients without v2 use fallback. Add code-owned binderless React implementations following the installed package's existing Button pattern, not hypothetical built-in widgets.

Author-facing and catalog component names are `Input`, `Select`, `Slider`, `Button`. Component fields are:

```ts
type FormControlNode =
  | {
      id: string;
      component: "Input";
      label: string;
      formKey: string;
      fieldKey: string;
    }
  | {
      id: string;
      component: "Select";
      label: string;
      formKey: string;
      fieldKey: string;
    }
  | {
      id: string;
      component: "Slider";
      label: string;
      formKey: string;
      fieldKey: string;
    };
type FormValue = string | number;
type FormValues = Record<string, FormValue>;
type FormSpec =
  | { purpose: "task.edit"; fields: { title: string; priority: string } }
  | {
      purpose: "tasks.preview";
      fields: { search: string; status: string; limit: string };
    };
```

`fields` maps fixed application property names to safe form field keys, not initial values. Every mapped field has exactly one matching control, and every control belongs to one declared form. The server derives field types, defaults, constraints and Select options from purpose; the model cannot supply validators, regexes, endpoints or option lists. Task edit uses Input(title), Select(priority); task preview uses Input(search), Select(status), Slider(limit). At least one Button references each form's submit action.

Prepare uses existing task reads to initialize title/priority and baseUpdatedAt for edits. Preview defaults are search="", status="all", limit=10. Labels are descriptive plain text (1–120 characters). Field keys follow existing prototype-safe identifier rules. title trims to 1–200 chars, priority is Low/Medium/High, search trims to 0–200 chars, status is all/pending/in-progress/completed/given-up and limit is an integer 1–50 with step 1. Shared command/query validation remains authoritative.

Extend the interactive spec for v2 with `forms: Record<string, FormSpec>` and v2 action definitions:

```ts
type FormActionSpec =
  | { name: "task.update"; taskId: string; formKey: string }
  | { name: "tasks.preview"; formKey: string; resultKey: string };
```

task.update permits only title and priority; no status, dates, assignment, delete or create. tasks.preview has no target task ID. Server-owned binding IDs freeze action name, target, form mapping and resultKey; model or request fields cannot redefine them. v2 may include existing task.complete bindings without a form. Unique result keys own `/results/<key>` table rows with exactly title/status/priority strings; result targets are Tables in the same surface. Initial rows are empty. No generic data-path executor is introduced.

## Data model and local editing

Namespaces are `/display` (server presentation), `/forms/<formKey>/values` (client draft), `/formState/<formKey>` (validation/baseline/dirty state), `/actionState` (execution feedback) and `/results/<resultKey>` (query rows). The server compiler injects binding paths. The model cannot author arbitrary paths into form internals.

Controls update only their declared field through a form-session callback, which updates both React session state and the A2UI signal. The session map is authoritative across remounts; do not keep an independent unsynchronized form copy in the processor. Cap serialized session memory (including baselines and frozen payloads) at 64 KiB per conversation and 20 surface sessions per account session; evict only clean/inactive sessions. Refuse opening another editable session with a clear discard choice if all entries are dirty. Preserve drafts across popup/full-page handoff and dirty navigation; account change clears all sessions.

Input has an associated label, inline validation and aria-invalid/aria-describedby; Select is a native single-choice control with fixed options; Slider is a native range with an associated label and visible numeric value. Use Orbit theme tokens, visible focus and at least 44px interaction targets. No auto-submit on change; keyboard and pointer submission are equivalent.

## HTTP, shared command and query behavior

Use the existing surface action POST endpoint. Resolve and authorize the stored catalog/binding before choosing a strict body schema. The v1 task.complete body stays exactly `{ requestId, actionId }`; v2 accepts:

```ts
type FormSubmit = {
  requestId: string;
  actionId: string;
  values: FormValues;
  baseUpdatedAt?: string;
};
```

task.update requires baseUpdatedAt as a valid ISO timestamp and exactly the mapped title/priority fields in values. tasks.preview forbids baseUpdatedAt and requires exactly its mapped search/status/limit fields. task.complete forbids both new fields. Unknown keys/types, prototype keys and non-enum Select values are rejected. Authenticated USER, owned conversation/source turn/surface and completed source-turn requirements remain unchanged.

Add optional `expectedUpdatedAt` to the shared update command input, included in the fingerprint only when supplied, preserving historical fingerprints when absent. Within the existing per-user transaction, replay a matched receipt first; otherwise re-read the task, check ownership, compare its updatedAt and reject mismatch with shared `TASK_ERROR.VERSION_CONFLICT` (code TASK_0012, HTTP 409) before mutation. This is a reusable application precondition, not a separate A2UI concurrency engine. It detects changed timestamps; it does not promise stronger serialization for legacy REST writes or distinguish same-timestamp changes. Metadata/status updates still use existing taskService rules. MCP schema re-exports gain this optional input; old callers remain valid. Existing REST requests remain valid without a required precondition.

Map task.update to title/priority changes and expectedUpdatedAt with the existing `ui_<requestId>` command key and stored origin. On success retain the v1 `{ requestId, actionId, outcome: "succeeded", task }` response; receipt replay is unchanged. A fresh submit after success uses a new request UUID and returned task.updatedAt baseline.

Map tasks.preview to `taskService.getAll(user, { search, status: status === "all" ? undefined : status, pageNo: 1, pageSize: limit })`, then existing task DTO mapping. Return `{ requestId, actionId, outcome: "succeeded", page: { pageInfo, data: TaskDto[] } }`. This is read-only: no task command, receipt, stats rebuild mutation or committed-outcome attribution. It can be retried with the same request ID but may return newer data. Results are session state; reload reruns only on explicit submit and does not silently execute historical queries. Never put search strings or returned task contents in logs.

## Errors, concurrency and outcomes

Validate fields locally before submit and server-side before application calls. Freeze exact values, baseline and request UUID while pending/uncertain; disable editing those fields until outcome is known. A network/5xx uncertain write permits exact retry only. Use the existing central error response `{ code, message, details?: Array<{ fieldName, message }> }`: malformed/schema-invalid input remains HTTP 400, domain validation remains HTTP 422, and either can report field errors. Field names use `values.<declaredFieldKey>`; unmapped errors remain form-level. Preserve values and focus the first invalid control. Unknown/foreign references use existing safe 404/access errors.

The existing frontend HTTP adapter currently retains the Axios code and drops server validation details. Extend ApiError additively with sanitized serverCode/details, preserving its existing code behavior and constructor callers. The form adapter consumes only known field names and the shared conflict code; it must not expose raw error causes or server traces.

A version conflict does not auto-overwrite. Show current values through the existing authenticated task read and offer “Keep editing” or “Discard edits and load latest”; only explicit discard replaces values and baseline. A successful command updates the baseline only for that frozen submission generation; a delayed replay cannot replace newer edits. User can subsequently edit and submit another intent. Existing form reads, command preconditions and retries never bypass ownership.

Writes invalidate existing task-dependent/conversation query keys and use the existing receipt-backed outcome projection. Query responses update only the bound result table and distinguish loading, empty, filtered-empty and error. Invalid forms disable their Button; pending state affects only the associated form. Milestone 4 updates may change display data but never overwrite local values, baseline or frozen requests.

## Rollout, acceptance and non-goals

`A2UI_FORMS_ENABLED` defaults false and requires existing composition/interactive flags. Add `uiForms: true`, supported catalog/component names and task.update/tasks.preview to capabilities only when enabled. Disabled v2 uses fallback; v1 continues to work. The agent must load the UI skill and ground edit defaults in actual task reads; form construction performs no mutation. Existing explicit proposal/continuation restrictions remain.

| ID  | Acceptance criterion                                                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------- |
| F1  | Input/Select edit verified title/priority; only explicit submit invokes the shared update command.                    |
| F2  | Slider limit 1–50, search and status submit an owned task query; dragging/typing cause no HTTP mutation.              |
| F3  | Unknown fields/options/types/targets and forged mappings are rejected server-side; v1 requests remain strict.         |
| F4  | Shared expectedUpdatedAt rejects stale edits; historical command fingerprints and MCP callers remain compatible.      |
| F5  | Lost-response write retry keeps exact payload/key/baseline; replay does not overwrite newer edits or duplicate stats. |
| F6  | Query results remain transient and are never reported to the model as committed writes.                               |
| F7  | Drafts survive route handoff and failed submits; discard is explicit, memory bounded, account state isolated.         |
| F8  | Keyboard/mobile/light/dark controls have labels, visible focus, validation and announced pending/result states.       |
| F9  | v1, Task Proposal, legacy singular and block reply flows continue to work with flags on/off.                          |

Red-first tests, disposable replica-set tests and personally observed real-API browser flows are required by the plan. Non-goals: arbitrary form schemas or validators, project/category selectors, rich text, numeric task fields, live search per keystroke, generalized workflow execution, localStorage drafts or automatic agent continuation.
