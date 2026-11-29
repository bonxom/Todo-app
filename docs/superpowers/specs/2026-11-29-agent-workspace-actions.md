# Agent workspace tools, previews and inline actions

Status: implemented and verified (branch `chore/a2ui-milestone-3-review`); design agreed through the user interview and authorized by “làm đi”. Historical milestone documents remain unchanged.

## Agreed behavior

- Both Auto and Ask use `grill_user` when essential details are unclear. Neither guesses material choices or forces repeated questions once resolved.
- Auto executes a clear request, including multi-step workflows, then reports verified results.
- Ask resolves ambiguity, then presents one editable preview of proposed data changes. No write occurs until explicit Apply. Reads and searches return results immediately in both modes.
- Explicit clicks and inline edits on results are user authorization in either mode and execute immediately without another preview.
- Remove the search/status/result-limit form shown by the user. Do not replace it with another prerequisite form. The agent derives query filters from language and displays results directly.
- Latest user correction: **do not build a fixed result table/grid or replacement filter UI**. Ordinary results use the agent's natural text or Markdown tables. Useful contextual actions and Ask change previews remain separate; preview values can be edited inline. Tools support task title/priority/dates/lifecycle/assignment/delete and bulk changes, plus Project/Category management.
- Project/category tools cover read/create/update/delete and support workflows such as creating a project with tasks and reorganizing multiple tasks. Preserve existing application rules, including protected Uncategorized, completed-project assignment and legal task transitions.

## Architecture

Keep shared application services authoritative. Add a finite, typed workspace command adapter, used by MCP, preview Apply and inline actions. Task commands reuse `taskCommandService`; entity commands call `projectService`/`categoryService` within the existing per-user transaction and existing `McpWriteReceipt` collection. No new mutation receipt collection, arbitrary HTTP executor, model-authored handlers, runtime upgrade or dynamic catalog.

Add a code-owned `urn:orbit:a2ui:workspace:v1` presentation channel. A stored workspace surface contains a server-prepared snapshot and optional frozen typed commands. It flows through the existing singular surface/block persistence and fallback pipeline. A feature-owned renderer displays only write preview/action controls. It never renders a result grid or search/filter form; read results remain ordinary agent text/Markdown. Existing composition/v1/v2/proposal records remain readable. Historical v2 preview-only surfaces render their text fallback without controls or hidden queries; mixed surfaces preserve genuine edit controls.

### Typed workspace commands

```ts
type WorkspaceCommand = {
  key: string;
  action:
    | "task.create"
    | "task.update"
    | "task.delete"
    | "project.create"
    | "project.update"
    | "project.delete"
    | "category.create"
    | "category.update"
    | "category.delete";
  // Each action has its own strict payload, based on existing application schemas.
  // Create uses data; update uses id + changes; delete uses id.
};
type WorkspaceBatch = { idempotencyKey: string; commands: WorkspaceCommand[] };
```

Use a discriminated union, not a generic free-form payload. Maximum 20 commands, 50 visible rows and 50 selected IDs. Keys are unique safe identifiers. References `$<earlier-command-key>` are permitted only in typed ID positions and resolve to an earlier committed result of the required resource kind. Reject unknown/forward/duplicate/wrong-kind references. Never interpret arbitrary strings as code or data paths.

Execution is ordered and receipt-backed per step, not falsely advertised as one transaction across an entire workflow. Stop on the first error; return committed results plus the failed step and do not execute dependent later steps. Exact retry with the same batch key replays committed steps before continuing. Never repeat uncertain writes under new keys. Inline bulk actions use the same semantics and report partial results honestly.

MCP gains get/create/update/delete Project and Category tools plus `orbit_apply_workspace` for bounded workflows. Expose writes only to USER sessions with write scope, register the tools in core skill policy, and use the existing internal execution guard before mutations. Preserve external MCP scope policy: extend the existing `tasks:write` application-workspace capability explicitly, document it, and do not grant it to read-only sessions.

### Workspace presentation and HTTP

`present_workspace_actions` accepts typed commands for a compact action surface/preview. The server validates targets and prepares reference options. Ordinary MCP read tools supply data for text/Markdown; no tool creates a fixed read-results UI. Models cannot author successful results or attach executable UI to arbitrary data. Existing composition availability controls workspace exposure; core Ask previews do not depend on the legacy interactive-catalog flag.

The stored workspace surface has a stable UUID and `spec` containing a strictly validated view (`resource`, title, rows/options, commands for previews). Its public A2UI v0.9 envelope has standard framed messages, with server-owned workspace data in the root data model. Unsupported clients display fallback text.

Use a new owned-surface action route under the existing conversation/turn/surface hierarchy, separate from unchanged v1/v2 action bodies:

`POST /api/ai/conversations/:conversationId/turns/:turnId/surfaces/:surfaceId/workspace-actions`

Strict actions: `apply`, `cancel`, `update`, `delete`, `bulk-update`, `bulk-delete`, and `refresh`. Validate request UUID, allowed editable fields, selected IDs belonging to the stored view, resource-specific data and reference ownership on the server. Completed source turn and owned conversation/surface are required. A preview can only apply its bound commands; UI edits can change declared data/changes fields but cannot replace action kind, target ID, reference wiring or operation count. Apply keys derive from the surface identity, so a second UUID cannot duplicate a confirmed preview. Cancelled previews cannot apply.

Return a strictly validated view plus execution result. Reload reads current preview resolution. Retrying Apply returns committed results. Writes invalidate task/project/category/stat/conversation query factories as appropriate; stale-account responses never update new account state. Freeze exact request identity on timeout/uncertainty, preserve edits, provide Retry and show the failed command. The frozen edited intent and its partial history projection persist atomically before business effects, so interrupted Apply is recoverable after reload. Editing cannot add/remove payload fields or alter command identity/wiring.

### Agent mode enforcement

Server-side interception, before MCP mutation dispatch, turns an Ask write or workflow into a stored preview. The model cannot bypass this with another write tool, parallel calls or claims that the user already confirmed in plain text. Explicit UI Apply executes the bound command adapter directly. Auto invokes write tools normally after clarifying material ambiguities. Existing explicit task-proposal/continuation restrictions remain; new tools cannot bypass them.

Read operations never require preview. Agent guidance uses read tools and natural text/Markdown for results, `present_workspace_actions` for specifically useful contextual action controls, and `orbit_apply_workspace` for related multi-step changes. No repeated explanatory headings, large empty fields, redundant sliders or auto-generated prerequisite filters.

## UI direction

Use natural text/Markdown for read results. Remove historical preview-only forms without issuing hidden queries. For mixed old surfaces, remove query controls/buttons/results while preserving genuine task-edit controls. New agent authoring rejects the removed filter purpose in singular and block paths; skill guidance must not teach the deleted form.

Ask previews and contextual action controls use compact lists of actual proposed operations, with editable values and one Apply/Cancel pair. They are write previews, not fixed task/project/category result tables. Reuse Orbit typography/theme tokens, keyboard focus and 44px targets. Server-owned target names identify update/delete operations. Freeze partial/uncertain intent for exact retry, including reload. English/Vietnamese, mobile and light/dark remain required.

Task updates without an explicit precondition capture the authenticated current version at preparation for the first mutation of a known task. Later steps default to the latest earlier committed task result version, including typed references; explicit caller versions remain binding.

## Acceptance and tests

| ID  | Acceptance                                                                                                                                                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1  | Project/category MCP CRUD preserves owner checks, name conflicts, protected defaults, deletion hooks, scope restrictions and exact retries.                                                                |
| W2  | A project plus five tasks succeeds through one bounded workflow; typed references resolve; partial failure stops later steps and retry does not duplicate earlier writes.                                  |
| W3  | Ask never mutates before Apply, including legacy task/entity tools; Auto executes clear writes; both modes still expose clarification. Reads show results directly.                                        |
| W4  | Preview survives reload; inline edits change only allowed values; Apply/Cancel/retry and cross-account attempts are enforced server-side.                                                                  |
| W5  | Typed task actions support title/priority/dates/assignment, legal status transitions and deletion, including bounded bulk workflows; contextual action clicks execute immediately without another preview. |
| W6  | Project/category tools and contextual actions support management/status/delete with verified outcomes and normal app views/cache refresh.                                                                  |
| W7  | The removed filter form never appears in new or historical preview-only surfaces. Read/search results use text/Markdown immediately, with no fixed replacement grid or submit prerequisite.                |
| W8  | Pending/uncertain/error/partial states retain intent, isolate accounts, and remain keyboard/mobile/light/dark usable; v1/v2/proposal/block regressions pass.                                               |

Use red-first Vitest tests, disposable replica-set integration and personally observed real-API Playwright flows. Report exact commands/results and any skipped/failed checks. Keep pnpm@11.21.0, installed A2UI v0.9 packages, and credentials/environment files unchanged. No publish, push, merge or unrelated redesign is included.

## Verification evidence (2026-11-29)

Verified on the delivered working tree (`chore/a2ui-milestone-3-review` above `af7368a`), including the unified `.a2ui-glass-shell` liquid-glass card styling and multi-step swipeable Slide Deck + Compact List UI:

- Backend unit & integration (`cd backend && ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm test --maxWorkers=2`): **116 files, 893/893 passed**.
- Frontend unit & component tests (`cd frontend && pnpm test`): **129 files, 721/721 passed** (after the liquid-glass & Slide Deck UI update).
- Backend delivery checks (`cd backend`): `pnpm run format:check` passed; `pnpm run lint` passed (0 errors; 22 pre-existing `@typescript-eslint/no-explicit-any` warnings in `chatStreamController.ts`, `chatStreamController.test.ts`, `chatRunService.test.ts`, `chatStreamingHttp.integration.test.ts`, and `taskProposalActions.test.ts`); `pnpm run build` (`tsc --noEmit`) passed.
- Frontend delivery checks (`cd frontend`): `pnpm run format:check` passed; `pnpm run lint` passed; `pnpm run build` (`tsc -b && vite build`) passed.
- Real-API Playwright verification with deterministic local provider fixtures (ports `4011`/`4012`/`5011`, disposable `27034` replica-set databases):
  - `pnpm exec playwright test --config playwright.workspace.config.ts`: **7/7 passed** (covers Auto multi-step workflow + Markdown reads without filter UI, Ask non-mutating editable preview + Apply + reload, lost-response exact retry + foreign 404, Cancel + mobile dark keyboard, Auto clarification menu, task lifecycle + Project/Category management + no second approval, mobile dark applied preview without result grid).
  - `ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.forms.config.ts`: **9/9 passed** (confirms removed filter/preview UI and zero hidden queries alongside intact v2 edit forms).
  - `ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.blocks.config.ts`: **5/5 passed** (`ORBIT_REPLY_PROVIDER_FIXTURE=true`).
  - `pnpm exec playwright test e2e/ui-composition.spec.ts e2e/task-proposals.spec.ts --workers=2`: **8/8 passed**.
- Scope boundary: external live AI providers were not called in browser suites (local deterministic provider fixture supplied tool calls while real REST/MCP/MongoDB persistence ran end-to-end). No commit, push, merge, stash, or dependency/env change was performed.
