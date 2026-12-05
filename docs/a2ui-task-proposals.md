# A2UI Task Proposals - Operational Guide

This document covers rollout, configuration, transaction prerequisites, retry behavior, and protocol conformance for the A2UI Task Proposal feature in Orbit Todo.

## Feature Overview

The A2UI Task Proposal feature enables AI assistants to propose structured task batches to users via an interactive, standardized UI surface (`urn:orbit:a2ui:task-proposals:v1`, A2UI Protocol v0.9). Users can review, edit, select subsets of tasks, and confirm creation atomically, without granting write tools directly to the model during the proposal phase.

---

## Configuration & Rollout

### Backend Environment Variables

The feature is gated behind the environment variable:

```env
A2UI_TASK_PROPOSALS_ENABLED=true
```

- **Default value**: enabled when unset. Set `false` explicitly to disable.
- **When disabled (`false`)**:
  - The agent cannot call propose_tasks; legacy chat tools remain available.
  - Action mutations at `/api/ai/conversations/:conversationId/proposals/:proposalId/actions` are rejected with `409 Conflict` (`TASK_PROPOSAL_ERROR.DISABLED`).
  - Historical proposal messages are rendered in graceful textual fallback mode.
- **When enabled (`true`)**:
  - `GET /api/ai/conversations/capabilities` reports `{ "taskProposals": true }`.
  - In Ask mode (or explicit `intent: "task_proposal"` turns), AI chooses `propose_tasks` automatically for actionable plans/creation requests. Direct `orbit_create_task` calls are hidden and rejected (`WRITE_FORBIDDEN`). Creating tasks requires confirmation on the proposal.
  - In Auto mode, the agent can call `orbit_create_task` directly when creation requests and essential details are clear, and uses `propose_tasks` when the user asks to plan, suggest tasks, or preview changes. Clarification answers retain the active mode (Auto or Ask). Legacy confirmations retain Ask-mode requirements.
  - Task proposal turns generate valid v0.9 protocol envelopes.

---

## Database & Transaction Prerequisites

### MongoDB Replica Set Requirement

Task proposal confirmation is executed in a single atomic database transaction using Mongoose / MongoDB multi-document transactions:

- **Replica Set**: The target MongoDB instance must run as a replica set or mongos sharded cluster. Standalone instances do not support multi-document transactions.
- **Atomic Rollback**: If task creation fails for any selected item, or if category / project validation fails, the entire transaction is aborted. No partial tasks or inconsistent stats are committed.
- **Standalone Development / CI**: When running against standalone MongoDB without replica set support, transactions throw `TRANSACTION_UNAVAILABLE` (HTTP 503) unless run in a mocked environment or replica set test container.

---

## Concurrency, Replay & Retry Semantics

### Idempotency Receipts & Request Fingerprinting

Every action payload (`save`, `confirm`, `cancel`) requires a client-generated UUID `requestId` and current `revision`:

1. **Deterministic Fingerprint**:
   Backend computes a SHA-256 hash over canonical JSON of `(proposalId, conversationId, revision, action, items, sorted(selectedItemIds))`.
2. **Identical Replay (200 OK)**:
   If a request fails due to network drop or client timeout, retrying with the same `requestId` and identical payload returns the cached `responseView` from `TaskProposalReceipt`. No duplicate tasks are created.
3. **Mismatched Replay Conflict (409 Conflict)**:
   Reusing an existing `requestId` with a differing payload produces `TASK_PROPOSAL_ERROR.REQUEST_CONFLICT` (HTTP 409).
4. **Stale Revision Conflict (409 Conflict)**:
   Submitting an action with an outdated `revision` or on a non-draft proposal produces `TASK_PROPOSAL_ERROR.REVISION_CONFLICT` (HTTP 409). The frontend prompts the user to reload the conversation.

---

## A2UI Protocol Specification (v0.9)

### Catalog Identifier

- **Catalog URN**: `urn:orbit:a2ui:task-proposals:v1`
- **Supported Root Component**: `TaskProposalForm`
- **Allowlisted Actions**: `save`, `confirm`, `cancel`

### Envelope and runtime

The executable envelope is documented in [the shared v0.9 fixture](../frontend/src/test/fixtures/a2ui-task-proposal-v09.json), consumed by backend, renderer and browser tests. Each message contains `version: "v0.9"` and an operation object such as `createSurface`, `updateComponents` or `updateDataModel`. The root component binds to `/proposal`; actions resolve proposal and request ID from the data model.

The frontend uses `@a2ui/web_core/v0_9` MessageProcessor and `@a2ui/react/v0_9` A2uiSurface (packages pinned to 0.15.0).

### Extensibility rules

- `frontend/src/shared/A2UI/catalogRegistry.ts` registers catalogs, component implementations, action allowlists and domain data validators.
- `frontend/src/shared/A2UI/A2uiHost.tsx` owns processor/surface lifecycle and render-error fallback. It has no task-domain imports.
- `features/tasks/components/chat/A2UI/taskProposalCatalog.tsx` registers the task form with explicit data bindings. Task API execution and retry state belong to `hooks/A2UI/useTaskProposal.ts`.
- Future domains can reuse the host and registry with their own registered catalog and action adapter. Their domain validation, persistence and UI components still require implementation.
- Unsupported versions/catalogs/components or malformed data use the text fallback. Unknown actions cannot reach the domain handler.
- Catalogs are bundled application code. Model-generated scripts and dynamic catalog loading are forbidden.

### Draft and recovery behavior

Edits update the A2UI data model. Leaving a dirty or uncertain proposal prompts before changing conversations or closing chat; page unload also warns. After an uncertain network failure, the form freezes and retry preserves the exact request ID and payload. A 409 prompts authoritative reload; reloading a dirty draft asks before discarding edits. Created/cancelled proposals are read-only.

Disabling the flag rejects both explicit and inherited proposal generation intent, as well as mutations. Original submitted intent is stored separately from inherited effective intent so clarification retries remain idempotent.

### Verification

Browser tests use the shared protocol fixture and mocked HTTP responses; they cover Slide Deck navigation, list view switching, inline `Edit task` disclosures, validation/jump-to-error recovery, save/reload, subset confirmation, lost-response retry, cancellation and dirty navigation on mobile. MongoDB integration tests independently exercise concurrent confirms, receipt replay, payload conflicts, task/stat updates and rollback after partial execution. Browser tests do not call a live model.

The shared fixture lives inside the frontend package so its tests can be type-checked within the frontend-only Docker build context. Backend contract tests read the same fixture from the repository checkout.

---

- **Interactive Task Action Surfaces (`urn:orbit:a2ui:interactive:v1`)**
- Specification: [`2026-11-27-a2ui-task-actions.md`](superpowers/specs/2026-11-27-a2ui-task-actions.md)
- **Catalog & Fixture**: `urn:orbit:a2ui:interactive:v1` (`interactiveCatalog.ts` / `interactiveComponents.tsx`) adds a bounded `Button` component alongside presentation components and is verified against the canonical fixture [`a2ui-interactive-v09.json`](../frontend/src/test/fixtures/a2ui-interactive-v09.json).
- **Action Lifecycle (`useUiAction`)**: Button state (`loading | ready | pending | uncertain | succeeded | unavailable`) is bound via `/actionState/<key>` patches into `A2uiHost`. Surfaces initialize targets in `loading` (disabled) until live `taskService.getTaskById` reads confirm status and ownership, preventing stale pre-click activations.
- **Retry & Cache Consistency**: Lost/5xx responses freeze the button as `uncertain` and permit only exact `(requestId, actionId)` retries. Confirmed commits validate `TaskDto` without casting into frontend `Task` caches and invalidate dependent task/stats and conversation queries gated by the active session revision.
- **Live Verification Harness**: Backend script `backend/scripts/seed-interactive-action-test.ts serve` (plus guarded `resume` mode for crash recovery) spins up an isolated loopback server (`127.0.0.1:4011`) backed by a uniquely named disposable `orbit_ui_actions_test_*` database for `frontend/playwright.interactive.config.ts`, `playwright.blocks.config.ts`, `playwright.forms.config.ts`, and `playwright.progressive.config.ts`, cleaning up and dropping its database on `SIGINT`/`SIGTERM`.

---

## Multi-Block Replies, v2 Forms & Progressive Rendering (Milestones 2–4)

- **Environment Flags & Defaults**:
  - `CHAT_BLOCK_MESSAGES_ENABLED` (default `false`): enables versioned `blocks` assistant replies, `emit_reply_block`, and multi-surface persistence/hydration across snapshots and history (`playwright.blocks.config.ts`).
  - `A2UI_FORMS_ENABLED` (default `false`, requires `A2UI_COMPOSITION_ENABLED=true` and `A2UI_INTERACTIVE_ENABLED=true`): enables `urn:orbit:a2ui:interactive:v2` accessible controls (`Input`, `Select`, `Slider`) with complete purpose field maps (`task.edit`: `title`, `priority`; `tasks.preview`: `search`, `status`, `limit`), `{ requestId, actionId, values, baseUpdatedAt }` submission mapped server-side to `expectedUpdatedAt` (`409 TASK_VERSION_CONFLICT`), discriminated `kind: "task.update" | "tasks.preview"` responses, and read-only `tasks.preview` queries. Manual live verification uses `ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ A2UI_FORMS_ENABLED=true CHAT_BLOCK_MESSAGES_ENABLED=true pnpm exec tsx scripts/seed-interactive-action-test.ts serve` paired with `ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.forms.config.ts`.
  - `A2UI_PROGRESSIVE_ENABLED` (default `false`, requires `CHAT_BLOCK_MESSAGES_ENABLED=true`): enables Stage P-A single-sequence durable SSE commits, `<= 16 KiB` SHA-256 verified `reply.part` / `reply.block.committed` block transfers, and pre-completion block visibility (`reply-provider-fixture.ts`).
  - `A2UI_SURFACE_UPDATES_ENABLED` (default `false`, requires `A2UI_PROGRESSIVE_ENABLED=true`): enables Stage P-B `update_reply_surface` / `surface.updated` presentation updates over a persistent `A2uiHost` `MessageProcessor` with shadow validation, baseline retention on invalid patches, apply-error quarantine, and dirty form value/focus preservation (`playwright.progressive.config.ts`).

## Workspace previews and removed search form

Ordinary Ask changes now use the server-owned `urn:orbit:a2ui:workspace:v1` change preview, including task updates/deletions and Project/Category workflows. Explicit Task Proposal requests keep the Confirm/Cancel flow documented above. Auto executes clear requests; both modes clarify missing essential details. Direct contextual action clicks execute without another approval preview.

The task search/status/result-limit form has been removed. The agent uses read tools and text/Markdown tables for results. New singular/block authoring rejects `tasks.preview` forms, and historical preview-only/mixed surfaces no longer render those controls or issue hidden queries. Legacy v2 query contracts remain readable for compatibility; genuine task-edit forms continue working.

For a disposable local API/provider fixture, run from backend:

```bash
ORBIT_MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27034/ pnpm exec tsx scripts/seed-workspace-test.ts
```

Then from frontend run `pnpm exec playwright test --config playwright.workspace.config.ts`. It starts a fresh frontend on 5011 against the fixture API on 4011 and deterministic provider on 4012. It performs real application writes in its unique `orbit_workspace_browser_*` database, never an external model call. Stop the seed with SIGTERM/SIGINT to drop only its disposable database and remove `/tmp/orbit_workspace_seed.json`. Keep these ports free; do not stop normal app services.
