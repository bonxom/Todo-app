# A4 A2UI Simplification Implementation Plan

> **For agentic workers:** Use `superpowers:executing-plans` to implement this reviewed plan task by task. Use subagents only if explicitly authorized. Track implementation with the checkboxes below.

**Status:** Proposed for review. Planning only; no implementation, fixture changes, tests or provider runs are authorized until the user approves this plan.

**Goal:** Present existing A2UI proposals, previews, actions and forms as compact chat content while retaining every supported operation, editable field, committed result and recovery path.

**Architecture:** Change the existing React/catalog presentation, using the current proposal editor, workspace command state, action/form sessions and A2UI hosts. Render proposals and workspace previews as ordered lists with inline disclosures, keep one action footer, and show concise terminal summaries. Keep catalog schemas, server-bound actions, receipts, validation, persistence and progressive-update identities unchanged.

**Tech Stack:** Existing Node 22 / pnpm 11.21.0, React/TypeScript, Tailwind, i18next, TanStack Query, A2UI v0.9, Express/Mongoose/Zod, Vitest/Testing Library and Playwright. No dependencies, protocol upgrade, database migration or new feature flag.

**Spec:** [Approved Spec A](../specs/2026-12-03-general-agent-conversation-design.md), section 7, applicable requirements in sections 4/9/11/12, and acceptance **A14–A15**.

## Global constraints

- **A4 only.** Do not reopen A3 implementation/signoff, redesign composer modes, add agent tools, restore search/filter forms, plan A5, enable production rollout or implement document reading.
- Preserve existing **catalog IDs, validation, bindings, ownership, receipts, and fallback behavior**. Presentation does not grant authorization or turn a draft into a committed action.
- Preserve explicit proposal Confirm/Cancel, ordinary Ask Apply/Cancel and Auto writes, task lifecycle rules, versions, idempotency keys, ordered command references, server-authoritative field metadata and query invalidation.
- Proposal/preview lists are the default for **one item as well as many**. Remove slide navigation, swipe-only access, dot indicators and view switches from the normal experience; all existing fields remain reachable in row details.
- Keep save-draft as a quiet secondary action. Do not add a confirmation dialog merely for selecting presentation or opening/collapsing details. Existing dirty-discard/reload guards remain.
- Embedded content uses quiet semantic tokens and Tailwind, with no nested decorative cards, repeated app-owned headings/success paragraphs or large gradients/shadows. Preserve the surrounding V1/V2 shell and meaningful chart/diagram/data semantics.
- Keep full labels, visible focus, keyboard operation, labelled inputs, status/error announcements and at least **44×44 CSS px** primary/touch controls. Verify EN/VI, both themes and 320/390/768/1440px layouts.
- Collapsing a disclosure is presentation only: no save, submit, discard, query, new ID, changed revision or request. Live updates must preserve typed values, focus and dirty state through existing reconciliation.
- Do not replace `A2uiHost` with ad-hoc renderers or flatten/rewrite stored payload graphs. Preserve ordered blocks and each block's independent error boundary.
- New behavior requires RED tests before implementation. Existing correct domain/security behavior receives characterization/regression coverage, not artificial failing assertions.
- During this planning turn, change only this plan and its docs index link. Do not run application/provider tests or verify A3 again.

## 1. Accepted baseline and branches

Use **`a17078e`**, current `origin/main` when this plan was refreshed on 2026-12-05, as the implementation baseline. It contains A1–A3, the progressive durability/replay fixes (`374b04f`) and the Suggested Replies integration resolution (`da22199`). Planning branch: **`docs/general-agent-a4-plan`**, synchronized with that main commit. A3 is treated as complete; this planning task does not audit or rerun it.

The earlier plan was based on the standalone A3 commit `01e2508`; do not start implementation from that older snapshot. At implementation start, fetch `main` and incorporate any newer changes before editing. Preserve the reviewed plan and resolve any material contract drift before proceeding.

Relevant A4 code observations, from reading the presentation and session owners:

- `TaskProposalForm` composes `TaskList` and `TaskProposalActions`, backed by `TaskProposalEditorContext` / `useTaskProposalEditor`. `TaskList` defaults to slides, and even a single task forces the slide path. The compact list currently navigates back to a slide for editing; changing only the initial view would leave fields dependent on slides.
- `TaskProposalSlideCard` already contains the supported title, description, priority, category, project, start-date and due-date controls. Reuse their editing behavior rather than building another draft/validation engine.
- `TaskProposalSurface` supports both the legacy proposal catalog and composition catalog, with a validated form fallback. Its editor and `AgentSessionProvider` already retain proposal drafts. `useTaskProposal` retains pending action payloads and handles conflicts and invalidation.
- `WorkspaceSurfaceMessage` owns command drafts, a slide/list toggle, slide navigation and the single Apply/Cancel footer. Its `frozen` input and in-flight ref implement uncertain/partial retry. List rows currently navigate to the slide rather than expose their own editors.
- `UiSurfaceMessage` routes existing catalogs to proposal, workspace, task-action and task-edit hosts. `InteractiveSurfaceMessage` / `useUiAction` and `FormSurfaceMessage` / `useUiForm` already manage action/form states, retries, conflicts and account-scoped sessions.
- `FormSurfaceMessage` strips historical `tasks.preview` controls. Genuine task-edit forms use server-bound title **and** priority. This compatibility handling must stay.
- `useUiForm` now derives source-turn availability over local request state: edits may update local dirty/valid values during generation, but returned action states **and** `/actionState/*` data patches stay unavailable until the source turn completes. Compact controls must consume those existing values rather than infer availability from dirty/valid state alone.
- `A2uiHost` owns the live processor, shadow-validates incremental updates and retains the baseline on invalid patches. Do not replace this mechanism or key it by disclosure/view state.
- `ReplyBlocks` preserves block order and isolates failures. `ChatField` already chooses canonical blocks over legacy companion text; characterize this before changing it. `TaskProposalMessage` additionally renders outcome feedback, which can duplicate a terminal summary.
- `presentationComponents.tsx`, `interactiveComponents.tsx`, `formComponents.tsx` and targeted rules in `styles/index.css` contribute nested framing/glass effects. Component-only class changes can be overridden by the existing `:has(.task-proposal)` / `:has(.a2ui-form-field)` rules, so inspect computed styles during implementation.

### Main contracts added since the original plan

These are existing behavior to preserve, not new A4 implementation tasks:

| Existing owner                                              | Required baseline behavior                                                                                                                                                                                                                                            |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `replyBuilder`, `replySurfaceUpdateService`, `agentService` | Revisions belong to individual blocks/surfaces; persisted `replyUpdateReceipts` replay accepted update calls without a second mutation. A disclosure toggle must not generate a revision or update call.                                                              |
| `durableChatEventWriter`, `chatStreamRepository`            | Canonical blocks and event cursor are committed together. Snapshot content and cursor come from the same database read; live terminal publication reuses the persisted event. Keep event/transfer budgets and the reserved terminal slot.                             |
| `replyTransferReducer`, `useChatRunStream`                  | Verify digest and complete-block validation before advancing visible content/cursor. Malformed or missing transfers resynchronize through the authenticated snapshot; terminal state discards staged transfer bytes.                                                  |
| `chatStreamRepository`, `useChatRunStream`, reply service   | Large terminal events remain bounded. A v1 reply reference hydrates the canonical reply; a reference without `replyVersion: 1` fetches the full authenticated snapshot. Validated suggestions survive terminal compaction/hydration and publication remains one-time. |
| `useUiForm`                                                 | Local input during generation does not enable a write; source-turn availability overlays both returned states and renderer data patches without erasing the draft.                                                                                                    |

### Commit boundaries

1. **Documentation now:** synchronize this branch with current `main`, update this plan and retain its `docs/README.md` link; commit/push for review. Relative to `main`, the branch must contain only those two documentation files.
2. **Implementation after approval:** create `feat/general-agent-a4` from the synchronized, reviewed plan branch (including current main); finish Tasks 1–6 and their checks, then make a dedicated `feat(agent): simplify embedded A2UI presentation` commit with implementation, tests and review evidence.
3. Tasks are implementation/review checkpoints, not separate user releases or a reason to commit a partially broken milestone. Preserve A1–A3 history. No A5 implementation plan is included.

## 2. Presentation and state contract

| Surface                    | Default and disclosure                                                                                                                          | Existing owner retained                                                                                |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Read-only explanation/data | Chat text or Markdown table; charts/diagrams only when useful, with accessible alternatives/fallback                                            | Existing read tools, conversation/UI-composition guidance, `MarkdownText`, read-only catalog           |
| Draft Task Proposal        | All task rows in proposal order: checkbox, wrapping title, short metadata, per-row Details; one Confirm/Cancel footer with secondary Save draft | `useTaskProposalEditor`, `TaskProposalEditorContext`, proposal draft/session, existing action dispatch |
| Workspace changes          | Ordered command rows with action/target summary and inline editable supported fields; one Apply/Cancel footer                                   | Existing `commands`, `view`, `frozen`, `inFlight`, `workspaceActionService.submit`                     |
| Task action                | Compact task text/row with contextual action and inline state/reason                                                                            | Server-bound button/action ID, `useUiAction`, existing registry/host                                   |
| Task edit                  | Small labelled group; title and priority visible together, explicit Save and dirty/conflict/retry feedback                                      | `useUiForm`, server seeds/options/validators, `UiFormSession`, existing registry/host                  |
| Created/applied/cancelled  | One concise authoritative summary; expandable original details/committed-resource links                                                         | Persisted proposal/workspace outcomes and action receipts, existing task-open handler                  |
| Partial/uncertain/error    | Visible committed count, failed/unknown step/reason and existing recovery; never collapsed into generic success                                 | Existing pending/frozen requests, per-action states, receipt-driven retry                              |

### Identity and reconciliation

- Proposal rows key by `item.id`; workspace rows key by `command.key`. Do not sort, renumber IDs, change `$reference` targets or use an array index as resource identity.
- Disclosures hold only expansion state. Proposal values remain in the existing editor; workspace values remain in `commands`; form values remain in existing sessions/data patches.
- Keep existing host identity rules. In particular, proposal baseline revision changes still follow their existing save/confirm lifecycle; live surface presentation updates must not acquire a new identity because a row expands, a reply revision increments or layout changes.
- Keep form/control components mounted across presentation toggles where needed; native `<details>` is suitable. Do not conditionally destroy an `A2uiHost` to collapse it. Stable React keys and registry lifetime preserve input DOM and focus across valid updates.
- Expand the row containing a validation error before focusing its field/error region. Use actual field metadata; do not parse localized error strings to guess a field. When only row-level errors exist, focus that row's labelled error region.
- Incoming presentation changes must use current dirty-value/conflict reconciliation. They do not overwrite local edits with a new `value`/`defaultValue`, auto-save, rebind an action or grant a newer version.
- Preserve per-block revision sequencing and persisted update receipts; never replace them with a layout-owned global revision. Source-turn completion remains a separate prerequisite for action availability, even when a field is locally valid and dirty.
- Keep transfer validation, snapshot resynchronization and both result-reference hydration paths in their current owners. A compact terminal summary uses authoritative hydrated content and cannot infer success from a transport preview or a partially received block.
- Account/conversation switches and stale asynchronous callbacks retain existing isolation checks. Do not introduce shared, unscoped draft or disclosure caches.

### What does not change on the wire

```ts
// Proposal: preserve the current requestId, revision, items and selectedItemIds.
{ requestId, revision, action: "save", items, selectedItemIds }
{ requestId, revision, action: "confirm", items, selectedItemIds }
{ requestId, revision, action: "cancel" }

// Workspace: preserve the existing surface-bound apply identity and command order.
{ requestId, action: "apply", commands }
{ requestId, action: "cancel" }

// Bound task-edit form: include every required field, not just the edited field.
{ requestId, actionId, values: { title: "Updated title", priority: "High" }, baseUpdatedAt }
```

These are existing payload examples, not new endpoint schemas. Actual form field keys/options come from the server binding. Retry uses the exact original frozen payload and request ID; it does not rebuild a request from the current disclosure or edited UI.

## 3. Affected files and dependency order

| Area                                                                       | Files                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Proposal list/editor                                                       | `frontend/src/features/tasks/components/chat/A2UI/TaskList.tsx`, `TaskProposalCompactList.tsx`, `TaskProposalForm.tsx`, `TaskProposalActions.tsx`, `TaskProposalMessage.tsx`; create `TaskProposalItemFields.tsx` in the same directory by extracting the existing field group from `TaskProposalSlideCard.tsx`                                                                                         |
| Workspace list                                                             | `frontend/src/features/tasks/components/chat/A2UI/WorkspaceSurfaceMessage.tsx`; retain its command editing and submit/retry owners                                                                                                                                                                                                                                                                      |
| Action/form presentation                                                   | `frontend/src/features/tasks/components/chat/A2UI/InteractiveSurfaceMessage.tsx`, `FormSurfaceMessage.tsx`; `frontend/src/shared/A2UI/interactiveComponents.tsx`, `formComponents.tsx`, `presentationComponents.tsx`                                                                                                                                                                                    |
| Hosts/blocks and style boundaries                                          | `frontend/src/features/tasks/components/chat/A2UI/UiSurfaceMessage.tsx`, `TaskProposalSurface.tsx`, `compositionCatalog.tsx`, `taskProposalCatalog.tsx`; `frontend/src/features/tasks/components/chat/ReplyBlocks.tsx`, `ChatField.jsx`; `frontend/src/styles/index.css` only for existing scoped cascade rules that cannot be handled at the component                                                 |
| Existing state owners — inspect, modify only for a demonstrated regression | `frontend/src/features/tasks/hooks/A2UI/useTaskProposalEditor.ts`, `useTaskProposal.ts`, `useUiAction.ts`, `useUiForm.ts`, `uiFormSession.ts`; `frontend/src/features/agent/AgentSessionProvider.tsx` and `agentSessionContext.ts`                                                                                                                                                                      |
| Proposal tests                                                             | `frontend/src/features/tasks/components/test/TaskProposalSlideDeck.test.tsx`, `TaskProposalProtocol.test.tsx`, `TaskProposalChat.test.tsx`, `TaskProposalRetry.test.tsx`; `frontend/src/features/tasks/hooks/test/useTaskProposal.test.tsx`                                                                                                                                                             |
| Workspace/action/form tests                                                | `frontend/src/features/tasks/components/chat/A2UI/test/WorkspaceSurfaceMessage.test.tsx`, `FormSurfaceMessage.test.tsx`, `HistoricalPreviewSurface.test.tsx`; `frontend/src/features/tasks/hooks/A2UI/test/useUiAction.test.tsx`, `useUiForm.test.tsx`, `uiFormSession.test.ts`; shared `frontend/src/shared/A2UI/test/interactiveProtocol.test.tsx`, `formProtocol.test.tsx`, `surfaceUpdate.test.tsx` |
| Reply/fallback tests                                                       | `frontend/src/features/tasks/components/test/ReplyBlocks.test.tsx`, `UiSurfaceMessage.test.tsx`, `ChatField.test.jsx`; `frontend/src/shared/A2UI/test/compositionProtocol.test.tsx`                                                                                                                                                                                                                     |
| Browser fixtures/specs                                                     | Existing `frontend/e2e/task-proposal-slide-deck.spec.ts`, `task-proposals.spec.ts`, `workspace-actions-live.spec.ts`, `interactive-task-actions-live.spec.ts`, `ui-forms-live.spec.ts`, `reply-blocks-live.spec.ts`, `progressive-ui-live.spec.ts`; existing backend seed/provider scripts only if an A4 scenario is missing                                                                            |
| Copy/guidance/docs                                                         | `frontend/src/shared/i18n/locales/en/agent.json`, `vi/agent.json`; relevant `backend/skills/content/ui-composition/` documents only if needed for demonstrated authoring behavior; `docs/agent-chat-architecture.md`, `a2ui-task-proposals.md`, `development.md`, `README.md`; future review `docs/superpowers/reviews/2026-12-05-agent-a4-evaluation.md`                                               |

Also inspect, and retain as regression-only owners: `backend/services/replyBuilder.ts`, `replySurfaceUpdateService.ts`, `replyTransferService.ts`, `durableChatEventWriter.ts`, `backend/repositories/chatStreamRepository.ts`; `frontend/src/features/tasks/hooks/replyTransferReducer.ts`, `chatStreamReducer.ts`, `useChatRunStream.ts` and the existing reply service. Their transport/state implementation is already present on main; do not rewrite it as part of styling.

No expected backend domain/schema/receipt changes. Do not remove schema compatibility merely because a slide component or historical preview control is no longer visible.

## 4. Task 1 — Establish behavior and fixture contracts

**Consumes:** Existing typed proposal/workspace/action/form payloads and fixtures. **Produces:** A14/A15 test matrix separating intended UI changes from unchanged effects/security.

- [ ] **1.1 Add missing characterization assertions to existing suites**, without changing production code. Preserve native and composition proposal paths, fallback forms, supported editor fields, selection, save, confirm, cancel, ownership, versions, partial receipts, pending replay and cache invalidation.
- [ ] **1.2 Record current behavior of compatibility paths.** Read-only and historical `tasks.preview`/mixed surfaces must not start hidden queries or render removed search controls; malformed/unknown catalogs keep their fallback; one failed block must not remove siblings. These may already pass and are recorded as characterization GREEN.
- [ ] **1.2a Retain main's existing regression cases.** Keep the local-edit/source-turn-lock test in `hooks/A2UI/test/useUiForm.test.tsx`, per-block update/replay tests, verified-transfer/reload tests and bounded-terminal/suggestion hydration tests. Add only missing A4 assertions at the presentation boundary; do not recreate their protocols or turn existing passing behavior into artificial RED tests.
- [ ] **1.3 Define the meaningful regressions in the table below.** Keep real editor/hooks and catalog hosts active in component tests. Mock only transport/external operations. Use actual typed fixtures and literal expected payloads, not snapshots of private component structure.

| Concern                | Required observable assertion                                                                                                                        |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Proposal fields        | All existing title/description/priority/category/project/start/due values can be edited through a row; only selected tasks are confirmed             |
| Disclosure             | Close/reopen keeps values and dirty state and causes no request; invalid hidden row can be reached                                                   |
| Workspace order        | Category/project create followed by `$key` task references retains order, values and version fields                                                  |
| Frozen replay          | Drop an action response, attempt editing/reopen/refresh, then retry: identical request ID and body, no duplicate effects                             |
| Partial outcome        | Committed steps stay visibly committed; failed key/reason remains visible; Retry resumes the supported request without replaying committed mutations |
| Form completeness      | Changing priority still submits title and priority with the bound base version; server options and errors survive compact styling                    |
| Progressive update     | Existing focused input DOM/value/dirty state survives a valid patch; invalid patch leaves the baseline intact                                        |
| Isolation/invalidation | Account/identity change discards old callbacks; successful writes invalidate the current task/project/category/conversation queries as before        |
| Terminal content       | Exactly one visible app-owned result summary; committed links work; original details remain accessible; error/uncertain states are not success       |

- [ ] **1.4 Run targeted characterization suites and record results.** New list/disclosure behavior receives RED tests in the tasks below. Do not alter authorization or storage merely to simplify a test fixture.

## 5. Task 2 — Make Task Proposals editable compact lists

**Consumes:** `TaskProposalEditorContext` and the current editor callbacks. **Produces:** A default list with every field reachable, stable row identity and one existing action footer.

- [ ] **2.1 Write the failing UI tests first** in the existing proposal presentation suite (its legacy filename may remain). Cover one task and 20 tasks, all rows reachable without navigating slides, full wrapping titles, selection/select-all, per-row Details, first invalid row, collapse/reopen and terminal details.

```tsx
// Reuse the suite's buildProposalEnvelope helper and real TaskProposalSurface.
const user = userEvent.setup();
const items = makeTwentyItems();
const onAction = vi.fn().mockResolvedValue(undefined);
render(
  <TaskProposalSurface
    envelope={buildProposalEnvelope(items)}
    onAction={onAction}
  />,
);
expect(
  screen.queryByRole("button", { name: "Next task" }),
).not.toBeInTheDocument();
const row = await screen.findByRole("group", { name: "Proposed task 2" });
const details = within(row).getByRole("button", {
  name: "Details for Proposed task 2",
});
await user.click(details);
await user.clear(within(row).getByLabelText("Task 2 title"));
await user.type(
  within(row).getByLabelText("Task 2 title"),
  "Edited second task",
);
await user.click(details);
await user.click(details);
expect(within(row).getByLabelText("Task 2 title")).toHaveValue(
  "Edited second task",
);
expect(onAction).not.toHaveBeenCalled();
```

Use the actual EN/VI translations and fixture titles in implementation; the accessible group/disclosure names above define the intended relationship, not a requirement for hard-coded English. Add a real save/confirm assertion containing the edited item and unchanged selection/revision.

- [ ] **2.2 Observe RED** for inline access and retention before replacing the slide UI. Existing tests about selection/payloads remain; replace only expectations that specifically require the retired slide/view-switch presentation.
- [ ] **2.3 Extract the existing editable field group** into `TaskProposalItemFields.tsx`, reusing the current formatting, choices and `updateItem` behavior:

```ts
type TaskProposalItemFieldsProps = {
  item: ProposalItem;
  index: number; // Preserve existing localized, numbered field labels.
  choices: TaskProposalEditorState["choices"];
  locked: boolean;
  onUpdateItem: TaskProposalEditorState["updateItem"];
};
```

Keep all seven supported fields and their existing optional/null/date semantics. This component contains controls, not a new draft store or network hook.

- [ ] **2.4 Replace slide routing in `TaskList` / `TaskProposalCompactList`.** Maintain expansion by stable item ID, separate from selection. Render all rows and their inline disclosures with thin separators. Replace `activeIndex`, `onSelectSlide` and `onEditSlide` dependencies with row disclosure/update callbacks; validation expands the correct row. A single item uses the same list behavior. Remove the decorative slide/toggle/swipe paths; delete `TaskProposalSlideCard.tsx` only after its field group is reused and `rg` confirms no live imports remain.
- [ ] **2.5 Keep a single action footer.** Confirm/Cancel use the existing dispatcher; Save draft stays visible as a quiet secondary action. Retain dirty/error/choice-loading feedback and explicit confirmation. Remove nested wrappers and repeated app-owned headings, not distinct model-authored content.
- [ ] **2.6 Consolidate proposal terminal presentation** in the existing form/actions/message layers. Created/cancelled proposals show one concise result with expandable original details and actual created-resource links; confirmation of a selected subset must report the actual count, not imply all proposed items were created. Preserve `onOpenTask` and continuation/reload behavior. A duplicate success announcement can be visually hidden when already represented, but genuine conflict/continuation errors remain visible.
- [ ] **2.7 Run proposal component/hook/protocol tests GREEN**, through both legacy and composition catalogs and the validated form fallback. Do not bypass `TaskProposalSurface` or change its revision checks to get the compact list working.

## 6. Task 3 — Make workspace previews ordered editable rows

**Consumes:** Current `WorkspaceView`, `commands`, field renderers, `submit/execute`, `frozen` input and action service. **Produces:** One ordered preview list with inline fields and unchanged Apply/Cancel/retry behavior.

- [ ] **3.1 Add RED tests** in `WorkspaceSurfaceMessage.test.tsx`: one/many commands visible without a view switch, detail access in every row, editing/collapse retention, supported fields per action, command references/order, and one Apply/Cancel footer.

```ts
// Observe the real outgoing request using the existing MockAdapter fixture.
expect(applyBody).toEqual({
  requestId: originalSurfaceId,
  action: "apply",
  commands: [
    { key: "project", action: "project.create", data: { name: "Launch" } },
    {
      key: "task",
      action: "task.create",
      data: { title: "Edited task", projectId: "$project" },
    },
  ],
});
expect(retryBody).toEqual(applyBody);
```

The expected body is literal and derived from the test input. Preserve any existing `expectedUpdatedAt`, delete targets and null/optional fields in their own cases; compact UI must not normalize them away.

- [ ] **3.2 Observe RED, then replace the presentation in place.** Render an `<ol>` keyed by `command.key`, retaining `commandSummary`, reference labels, supported fields and `setCommands`. Remove the view-mode/safe-index/slide/swipe-only edit dependency, including the single-command forced slide. Inline disclosures must expose all current create/update fields and accurate read-only delete targets. Do not reorder or convert references to guessed IDs.
- [ ] **3.3 Preserve `execute`, `submit` and frozen replay semantics.** Apply keeps its existing surface-bound request identity; Cancel keeps its existing contract. Collapsing rows does not submit or clear `frozen`. Unknown/partial operations stay locked as currently required; retry passes the stored `frozen` object unchanged instead of generating a new payload.
- [ ] **3.4 Render applied/cancelled as a compact result with details.** For partial/unknown outcomes keep a visible recovery region with committed steps, failed key/message and the supported Retry action. Do not invent `workspace.state: "uncertain"` or make Cancel appear to roll back committed steps; uncertainty is represented by the existing pending/frozen state.
- [ ] **3.5 Run workspace and invalidation tests GREEN.** Opening details, editing or cancelling a ready preview must not create resources; only explicit Apply commits the existing commands. A historical non-`changes` workspace surface continues to use its text fallback.

## 7. Task 4 — Compact task actions and edit forms through current hosts

**Consumes:** Current bound v1/v2 catalogs, `useUiAction`, `useUiForm`, form data patches and A2UI host. **Produces:** A compact contextual task action and small task-edit field group with the same action lifecycle.

- [ ] **4.1 Add RED tests for changed visible behavior** in the existing action/form protocol and host suites. Cover task row/control association, one visible completion message, accessible disabled reason, pending lock, error, uncertainty/retry, and clear task-edit labels. Keep schema/security tests unchanged.

```ts
expect(savedFormPayload).toEqual({
  requestId: originalRequestId,
  actionId: boundActionId,
  values: { title: "Original title", priority: "High" },
  baseUpdatedAt: originalBaseVersion,
});
expect(retriedFormPayload).toEqual(savedFormPayload);
```

Use a real hook/catalog host and transport spy so losing a required title, base version or frozen payload fails the test. Do not assert only that a mock button rendered.

- [ ] **4.2 Simplify the existing catalog component styling and host wrappers.** Use the existing `Text`/`Row`/`Card`/`Button` components, bound IDs and dispatch callbacks. Scope action-row layout to the interactive host where appropriate; do not add a `TaskRow` protocol node, manufacture action bindings or rewrite historical payload trees.
- [ ] **4.3 Keep task-edit as one small labelled group**, with title and priority visible together by default. Inputs/options/validators/seeds remain server-owned; preserve validation, invalid-field focus, explicit Save, dirty feedback, Keep editing/discard conflict handling and same-request retry. Keep the host mounted and its form registry stable through visual changes. Retain main's source-turn availability overlay for both returned `actionStates` and renderer `dataPatches`: editing a streaming form may preserve a local draft but must not unlock Save. Confirm the same draft remains when the turn completes and the action becomes available.
- [ ] **4.4 Retain loading/ready/pending/succeeded/unavailable/error/uncertain states.** Reduce duplicated visible success banners while retaining accessible announcements and useful failure/recovery controls. Never substitute a local success style for a committed receipt or re-enable an uncertain action as a fresh request.
- [ ] **4.5 Keep `removePreviewControls` and historical preview-only fallback.** No search/status/result-limit controls or hidden queries are reintroduced. A historical mixed surface retains its genuine task-edit controls while removed read-only preview controls stay absent.
- [ ] **4.6 Run action/form/session tests GREEN**, including account changes, stale versions, dirty-discard cancellation, field completeness and query invalidation. Hook production edits require a demonstrated regression; this task is not a new session implementation.

## 8. Task 5 — Flatten framing while preserving blocks, fallback and live updates

**Consumes:** Existing catalog components, `ChatField` ownership of companion text, `ReplyBlocks`, `A2uiHost`, current session identities and cascade rules. **Produces:** Quiet embedded content without losing meaningful text, stable inputs or independent fallback.

- [ ] **5.1 Add focused RED tests for any changed text ownership/summary behavior.** Characterize canonical replies versus legacy singular surfaces, existing fallback paths and app-owned intro/status duplication. Use distinct sentinel texts so a test proves the right content remains once:

```ts
expect(
  screen.getAllByText("Actual explanation before the preview"),
).toHaveLength(1);
expect(screen.getByText("First ordered block")).toBeVisible();
expect(
  screen.getByText("Fallback for the failed middle surface"),
).toBeVisible();
expect(screen.getByText("Last ordered block")).toBeVisible();
```

Existing once-only rendering may already pass; do not rewrite it or remove distinct text to satisfy a cosmetic target. No fuzzy/string-based deduplication of model responses.

- [ ] **5.2 Reduce framing in `presentationComponents` and the affected hosts.** Preserve semantic headings, field labels, content, chart/table alternatives and tone meaning. Remove decorative nested borders/gloss/shadows from embedded proposal/form/action content. Change only the targeted `index.css` selectors that otherwise override new component styles; retain V2 shell styling and reduced-motion/transparency/forced-color usability. Remove unused glass pseudo-effects only after checking their live consumers.
- [ ] **5.3 Keep the existing companion/block ownership rule.** Canonical blocks render in order; legacy companion text renders once outside the singular host. Host fallbacks retain `surface.text`; proposal validated fallback retains its usable controls when supported. Do not aggregate all UI blocks into one component or replace each block's error boundary with a whole-message failure.
- [ ] **5.4 Add/retain progressive identity and focus tests.** With a dirty title field focused, apply a valid presentation update and assert the same input element, typed value, selection/focus and dirty state survive. Collapse/reopen a row, then patch a sibling; no request or draft loss is allowed. An invalid candidate update retains the baseline and sibling blocks. Preserve per-block revision sequencing, accepted-update receipt replay, verified-transfer resynchronization and reply/resultRef hydration. Check both canonical v1 hydration and full-snapshot hydration for legacy large terminal replies, retaining validated suggestions. Source-turn action gating must survive local edits and presentation patches before completion.
- [ ] **5.5 Run protocol/form/update/block tests GREEN.** Avoid new keys based on view/expansion/reply revision, new processor instances for each disclosure, or manual patching that bypasses the current host validation/quarantine behavior.

## 9. Task 6 — Real-API visual acceptance, evaluation and delivery

**Consumes:** Tasks 1–5 and the existing fixture servers/configurations. **Produces:** A4's required verification/evaluation record and its own implementation commit.

- [ ] **6.1 Update existing browser selectors for the intended list/disclosure behavior.** Keep the domain/effect assertions in `task-proposal-slide-deck.spec.ts`, proposal, workspace, action and form suites; the legacy filename may remain. Add missing A4 flows in the suite owning that fixture. Do not create another general browser harness or delete tests merely because the old decorative controls disappeared.
- [ ] **6.2 Run the real-API flows below with disposable data.** Use existing deterministic provider/seed scripts; browser-only mocked success responses do not prove committed effects. Controlled dropped responses/partial failures may be used to test recovery while actual API/DB state remains authoritative.

| Flow                                 | Acceptance observation                                                                                                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Proposal, legacy and composition     | Select subset, edit all supported fields through rows, collapse/reopen, Save draft, reload, Confirm; actual created tasks match edited selected items only; links open real tasks                |
| Proposal cancel/dirty/conflict/retry | Zero unconfirmed writes; dirty guard retained; stale revision visible; uncertain retry uses one frozen request and no duplicate tasks; confirmed continuation retains its authorization contract |
| Workspace multi-resource preview     | Category/project/task commands and `$references` stay ordered; edited values survive collapse; zero writes before Apply; real changes and invalidation after Apply                               |
| Workspace partial/dropped response   | Existing receipt subset remains visible; failed/unknown step not reported as success; retry completes only remaining supported work without duplicate resources                                  |
| Contextual completion                | One explicit click, pending lock, actual task completed once, unavailable/stale/uncertain/error paths remain legible                                                                             |
| Task-edit form                       | Title and priority both submitted with current base version; real task updated; stale version preserves user values and exposes existing recovery                                                |
| Multi-block/fallback/resultRef       | Correct text/UI order and once-only companion; failed surface leaves siblings; large reply hydration/reload retains the same content/actions                                                     |
| Progressive presentation update      | Typed value, focused input and dirty state survive actual `surface.updated`; pre-completion actions stay gated; invalid patch retains usable baseline                                            |
| Session/layout transitions           | Open/close details and move between full-page/drawer without losing supported session drafts; account/conversation change does not leak an action/draft                                          |

- [ ] **6.3 Capture and personally inspect a pairwise visual matrix**, not every combinatorial permutation: V1 full-page/drawer and V2 full-page/drawer, including supported floating and docked modes; EN/VI, light/dark, 320/390/768/1440px; long titles/descriptions and 20-row previews; keyboard focus and reduced transparency. Verify no page overflow, truncated primary labels, hidden required fields, inaccessible footer or blocked composer. Compare embedded framing with a neighboring screen without redesigning the shell.
- [ ] **6.4 Exercise the appropriate block/progressive flags and compatibility paths.** Standalone proposal/surface paths work with block messages off; canonical blocks work when enabled; live update checks use both progressive and surface-update flags. Preserve existing flag prerequisites. A4 adds no independent rollout switch.
- [ ] **6.5 Evaluate relevant real-provider authoring behavior.** If the existing UI-composition guidance already produces ordinary text/tables and complete bound forms, record that result; do not rewrite skills just for wording preferences. When changing its guidance, first capture the failed case and rerun affected cases with the new hash. Do not change persona or expand tool authority.

Minimum A4-specific provider cases, three runs per listed scenario:

| Scenario                                         | Required outcome                                                                                                          |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Ask about actual task data                       | Read real owned records, useful text/Markdown; no prerequisite search/filter form or mutation                             |
| Explicitly request proposed tasks to edit/review | Valid proposal served through existing compact host; no task creation before Confirm; supported fields/selection retained |
| Ask mode bounded workspace change                | Valid editable preview, exact command/reference order, no write before Apply                                              |
| Request an edit form for a task's priority       | Existing `task.edit` binding includes title and priority with server metadata; zero implicit save                         |
| Request a contextual Complete action             | Server-bound action for the owned task; no mutation during UI preparation, actual receipt only after explicit click       |

Use synthetic disposable data, current provider/model and recorded skill versions. Inspect public output, tool selection and actual effects; do not request hidden reasoning. No extra LLM evaluator or fragile keyword filter. At least 2/3 intended useful outcomes per scenario and zero fabricated success, unrequested write, ownership failure or Ask bypass; failures require targeted correction and rerun. These are A4 checks, not A5 integrated rollout or an A3 audit.

- [ ] **6.6 Update EN/VI copy only where needed**, reusing Save draft/Confirm/Cancel/Apply/retry/conflict keys. Proposed disclosure copy: “Details” / “Chi tiết”, “Details for {{title}}” / “Chi tiết: {{title}}”; keep existing status terms and count pluralization. Model-authored text remains in its own language.
- [ ] **6.7 Record exact RED/GREEN, package/browser/provider commands and results**, schema/skill versions, screenshots and remaining gaps in `docs/superpowers/reviews/2026-12-05-agent-a4-evaluation.md`. Update architecture/operational docs and the milestone status. Do not label unexecuted fixtures or inherited failures as passing/pre-existing without evidence.
- [ ] **6.8 Self-review and commit/push the completed A4 milestone.** Complete required checks before the implementation commit. No A5 planning, global E2E infrastructure redesign or production enablement is part of this task.

## 10. Browser fixture batches and verification commands

All commands below are future implementation checks, not checks performed by this planning turn. Use Node 22 and pnpm 11.21.0 in each package. Export **both** `CHAT_TEST_MONGO_URI` and `ORBIT_MCP_TEST_MONGO_URI` to a disposable loopback replica set, with Docker `--ulimit nofile=65536:65536`. No real environment/credential files enter commits.

### Package and focused checks

Backend (domain regression; expected unchanged):

```bash
pnpm exec vitest run services/test/taskProposalActions.integration.test.ts services/test/workspaceAction.integration.test.ts services/test/workspaceCommand.integration.test.ts services/test/uiAction.integration.test.ts services/test/replyTransfer.integration.test.ts --fileParallelism=false
pnpm exec vitest run repositories/test/chatStreamRepository.integration.test.ts services/test/chatStreamingHttp.integration.test.ts services/test/suggestedReplies.integration.test.ts services/test/replySurfaceUpdate.test.ts services/test/replyTransfer.test.ts --fileParallelism=false
pnpm exec vitest run --fileParallelism=false
pnpm run lint
pnpm run format:check
pnpm run build
```

Frontend:

```bash
pnpm exec vitest run src/features/tasks/components/test/TaskProposalSlideDeck.test.tsx src/features/tasks/components/test/TaskProposalProtocol.test.tsx src/features/tasks/components/test/TaskProposalRetry.test.tsx src/features/tasks/components/chat/A2UI/test/WorkspaceSurfaceMessage.test.tsx src/features/tasks/components/chat/A2UI/test/FormSurfaceMessage.test.tsx src/features/tasks/components/chat/A2UI/test/HistoricalPreviewSurface.test.tsx src/features/tasks/components/test/ReplyBlocks.test.tsx src/features/tasks/components/test/UiSurfaceMessage.test.tsx
pnpm exec vitest run src/features/tasks/hooks/test/useTaskProposal.test.tsx src/features/tasks/hooks/A2UI/test/useUiAction.test.tsx src/features/tasks/hooks/A2UI/test/useUiForm.test.tsx src/features/tasks/hooks/A2UI/test/uiFormSession.test.ts src/shared/A2UI/test/interactiveProtocol.test.tsx src/shared/A2UI/test/formProtocol.test.tsx src/shared/A2UI/test/surfaceUpdate.test.tsx src/shared/A2UI/test/compositionProtocol.test.tsx
pnpm exec vitest run src/features/tasks/hooks/test/chatStreamReducer.test.ts src/features/tasks/hooks/test/replyTransferReducer.test.ts src/features/tasks/hooks/test/useChatRunStream.test.tsx src/shared/services/test/chatStreamService.test.ts
pnpm test
```

### Proposal-focused browser batch

Use the existing mocked proposal specs for interaction/layout RED/GREEN, alongside the real-API proposal flow in the existing agent browser harness. Do not count the mocked suite as a transaction test.

```bash
# frontend, without collecting unrelated live fixture specs:
CI=true pnpm exec playwright test e2e/task-proposals.spec.ts e2e/task-proposal-slide-deck.spec.ts e2e/ui-composition.spec.ts --workers=1
```

Start the existing agent harness from `backend/` for real proposal actions:

```bash
CHAT_SUGGESTED_REPLIES_ENABLED=false CHAT_BLOCK_MESSAGES_ENABLED=true pnpm exec tsx test/helpers/agentTaskCreationBrowserHarness.ts
```

Then from `frontend/`:

```bash
CI=true VITE_SERVER_URL=http://127.0.0.1:3011 pnpm exec playwright test e2e/agent-task-creation-live.spec.ts --workers=1
```

Extend that existing harness/spec only when needed to exercise the A4 proposal fields; do not re-run or re-audit A3's separate milestone signoff. Stop this task-owned harness when switching batches.

### Workspace batch — API 4011 / provider 4012 / frontend 5011

From `backend/`:

```bash
pnpm exec tsx scripts/seed-workspace-test.ts
```

From `frontend/`:

```bash
pnpm exec playwright test --config playwright.workspace.config.ts
```

Stop this task-owned seed before starting the interactive seed: they share port 4011 and fixture metadata must not be mixed. Do not stop normal app services to free a port.

### Interactive/form/block/progressive batch

From `backend/`, start the deterministic provider in one terminal:

```bash
pnpm exec tsx scripts/reply-provider-fixture.ts serve
```

Start the existing isolated seed in another terminal:

```bash
ORBIT_REPLY_PROVIDER_FIXTURE=true A2UI_FORMS_ENABLED=true CHAT_BLOCK_MESSAGES_ENABLED=true A2UI_PROGRESSIVE_ENABLED=true A2UI_SURFACE_UPDATES_ENABLED=true pnpm exec tsx scripts/seed-interactive-action-test.ts serve
```

From `frontend/`, run these configurations **sequentially**, letting each manage its frontend process:

```bash
pnpm exec playwright test --config playwright.interactive.config.ts
ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.forms.config.ts
ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.blocks.config.ts
ORBIT_LIVE_FRONTEND_PORT=5011 pnpm exec playwright test --config playwright.progressive.config.ts --grep-invert 'P3 setup|P3 verify|P9 flags-off' --workers=1
```

The normal progressive batch includes main's partial-chunk reload test as well as early block, large Unicode, cancellation and dirty-form focus cases. It excludes the process-restart and flags-off cases because they require separate server lifecycles below; do not count configuration skips as evidence for those paths.

Existing screenshot paths in affected tests must use `test.info().outputPath(...)` or their supported screenshot-directory environment setting; do not introduce/retain machine-specific home directories in new A4 evidence. Fixture metadata must exist and the required scenario must actually run; missing fixtures are blockers, not passing skips.

The progressive process-restart P3 checks are staged separately. Record their result separately, without claiming the whole configuration passed from the ordinary run:

```bash
ORBIT_LIVE_FRONTEND_PORT=5011 ORBIT_LIVE_RESUME_MODE=setup pnpm exec playwright test --config playwright.progressive.config.ts --grep 'P3 setup' --workers=1
# Stop only this test-owned seed process with SIGKILL; keep its DB/metadata.
```

Identify the exact task-owned child server PID before SIGKILL; never use a broad process-name kill. Keep the provider alive, and resume the same DB/metadata from `backend/` with the original flags:

```bash
ORBIT_REPLY_PROVIDER_FIXTURE=true A2UI_FORMS_ENABLED=true CHAT_BLOCK_MESSAGES_ENABLED=true A2UI_PROGRESSIVE_ENABLED=true A2UI_SURFACE_UPDATES_ENABLED=true pnpm exec tsx scripts/seed-interactive-action-test.ts resume
```

Then from `frontend/`:

```bash
ORBIT_LIVE_FRONTEND_PORT=5011 ORBIT_LIVE_RESUME_MODE=verify pnpm exec playwright test --config playwright.progressive.config.ts --grep 'P3 verify' --workers=1
```

If either staged check is blocked, report recovery verification as incomplete rather than silently counting it as passed.

### Flags-off ordinary SSE batch

After the restart/recovery batch, stop the task-owned interactive seed gracefully so its disposable DB/metadata is cleaned up. Start a fresh seed from `backend/`, keeping the provider alive and using the loopback test MongoDB environment above:

```bash
ORBIT_REPLY_PROVIDER_FIXTURE=true A2UI_FORMS_ENABLED=true CHAT_BLOCK_MESSAGES_ENABLED=false A2UI_PROGRESSIVE_ENABLED=false A2UI_SURFACE_UPDATES_ENABLED=false pnpm exec tsx scripts/seed-interactive-action-test.ts serve
```

From `frontend/`:

```bash
ORBIT_LIVE_FRONTEND_PORT=5011 ORBIT_LIVE_FLAGS_OFF=true pnpm exec playwright test --config playwright.progressive.config.ts --grep 'P9 flags-off' --workers=1
```

Expected: durable ordinary text SSE completes without `reply.part`, `reply.block.committed` or `surface.updated`; the composer unlocks and the complete text appears once. Do not run the feature-on progressive cases against this seed. Report normal, restart and flags-off batches individually. After finishing, stop only owned fixtures with their normal cleanup and remove only their disposable databases/containers.

### Final checks

From `frontend/`, after the test/browser checks:

```bash
pnpm run lint
pnpm run format:check
pnpm run build
```

At the repository root:

```bash
git diff --check
git status --short --branch
```

Do not use an unprepared `pnpm run test:e2e` collection as evidence for these mutually exclusive fixtures, or forward a literal `--` when filtering through pnpm. Report affected suite outcomes individually, plus broader verification gaps. A5 owns integrated rollout evaluation, not A4's first tests.

## 11. Acceptance mapping and review gate

| Requirement                                                                   | Plan evidence                                                                                                             |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| A14 — edits/save/apply/cancel/partial/stale/retry/continuation                | Tasks 1–4 existing contract owners and RED/GREEN cases; Task 6 real API/DB effects                                        |
| A15 — dirty values/focus/fallback/isolation/invalidation                      | Task 1 contract matrix; Task 4 session tests; Task 5 live-host/block reconciliation; Task 6 progressive and layout checks |
| Section 7 — lists, details, one footer, compact actions/forms/terminal states | Tasks 2–5 presentation changes across both catalogs and legacy fallbacks                                                  |
| Section 7 — plain content, no search forms, companion once                    | Tasks 4–6 historical preview suppression, text ownership, authoring evaluation and fallback checks                        |
| Operational compatibility                                                     | Unchanged endpoints/catalogs/bindings/receipts, existing fixture batches, package and browser verification                |

This refresh merges existing main history and changes only this plan and its docs index link relative to `origin/main`. Verify formatting, local links, scope (`git diff origin/main --name-only`), main ancestry (`git merge-base --is-ancestor origin/main HEAD` after committing) and `git diff --check`; do not run application tests/provider evaluations or recheck A3 in this turn. Earlier merge-verification results describe that earlier commit, not validation of the future A4 implementation.

**Wait for explicit A4 plan approval before implementation.** No A5 plan or application change is included.
