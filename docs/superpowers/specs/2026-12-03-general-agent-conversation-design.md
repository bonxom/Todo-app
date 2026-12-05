# General-purpose agent, developer skills, and minimal chat interactions

Date: 2026-12-03. Status: approved by the user; not implemented. The A1 implementation plan requires separate review and approval.

## Presentation amendment — 2026-12-06

The user-directed hotfix **`04adc1f`** on main supersedes the A3/A4 presentation requirements below where they conflict. This amendment records the user's selected behavior; the original milestone plans/reviews remain historical evidence. A5 must verify the hotfixed presentation with the retained backend contracts, not restore the original compact/flat rendering.

- **Clarification:** `CompactClarification` is removed. Use docked `InteractionCard` with radio options and descriptions, an inline “Write my own answer” textarea, explicit Send answer / Cancel / Change request and resolved `ClarificationSummary`. Selecting a radio alone does not send. Change request gives an accessible route to ordinary chat without making a selection or approving the old workflow; preserve independent drafts/files/skills and the existing Back to question / Skip question flow.
- **Task Proposal:** `TaskProposalItemFields` is removed; use `TaskProposalSlideCard`, Slide Deck 1/N, Edit task and List view. Keep all supported fields, selection, draft save, confirm/cancel, dirty guards and committed outcomes.
- **Workspace Preview:** Keep restored Slide view / List view and pagination with editable supported fields, command order/references and existing Apply/Cancel/partial/retry semantics. Search/filter forms remain removed.
- **Framing:** Keep restored `.a2ui-glass-shell`, `.task-proposal-glass-btn` and existing form/button layout. Retain the accessibility/responsive improvements, including `aria-describedby`, touch-target improvements, `ui-focus-ring` and `break-words`.
- **Preserved runtime:** The hotfix does not revert `backend/`, A2 Suggested Replies, Progressive A2UI, non-locking Change request, `409 AI_0010` recovery, dirty drafts, frozen retries, ownership, Ask/Auto authorization or receipt/version contracts.

For acceptance mapping, **A13** now checks radio selection plus explicit Send answer, inline custom answer, reachable Change request and resolved summary instead of one-click option bubbles. **A14/A15** keep their operation/state invariants through slide/list/card UI; flat-list defaults, inline Details editing and removal of glass framing are no longer acceptance requirements. Backend topic-switch/custom-answer cases A16/A17 remain applicable; exercise them through the hotfixed UI. All other product/runtime constraints and A19 integrated verification remain in force.

## A5 scope extension — 2026-12-06

The user includes all preceding review feedback in A5. A5 now contains the scoped improvements below before final integrated regression/provider evaluation and rollout readiness. This extends the earlier verification-only emphasis without undoing the presentation hotfix above. These requirements are recorded for review; implementation waits for the expanded A5 plan approval.

| ID  | Required A5 outcome                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | Investigate failures after visible UI emission; present final turn outcome separately from individual successful tool steps, retain usable content, distinguish committed/unknown effects and expose only runtime-supported recovery. No inferred success or invented “retry failed part” capability.                                                                                                                                             |
| E2  | Main answers do not duplicate/list the suggested bubble texts, announce their presence or explain clicking. Bubbles are concise, grammatical EN/VI user-perspective requests with necessary targets/context; existing bubble styling, optionality and exact ordinary-send behavior remain.                                                                                                                                                        |
| E3  | Measure request-to-content/terminal/bubble timing and provider rounds, then remove demonstrated avoidable suggestion overhead. Preserve streaming, completion/hydration gating and existing budgets; no extra LLM service or unsupported latency claim.                                                                                                                                                                                           |
| E4  | Stat values, status charts and legends use shared semantic tokens for total/pending neutral, in-progress blue, completed green and given-up amber, independent of localized labels or order. Generic categorical charts remain generic; values/ownership are unchanged.                                                                                                                                                                           |
| E5  | Keep Mermaid with Orbit font/theme/borders, fit to actual container and bounded initial height, readable simple graphs and an accessible expanded viewer. Preserve Diagram/Code, Copy, zoom, graph meaning, strict security and renderer failure isolation.                                                                                                                                                                                       |
| E6  | Render supported simple task-completion surfaces as contextual task rows within the selected visual language; retain all bound action states/receipts. Keep edit forms as bounded cards and retain proposal/workspace slide/list and docked clarification. Standardize affected typography, spacing, radius, EN/VI, desktop/mobile sizing and restrained existing transitions through current components/tokens, not a new design-system package. |

The minimal semantic extension is optional `semantic` on Stat/ChartSeries and optional `rowSemanticKey` on Chart, using canonical roles `total`, `pending`, `in-progress`, `completed`, `given-up`. Row roles apply only to a validated single-series bar/doughnut representation; series roles support bar/line. Reject ambiguous/invalid metadata and retain old unannotated payload behavior. Backend authoring/compiled validation, compiler and frontend types/validation/rendering must change together. Catalog IDs, mutation bindings, stored numeric data and authorization remain unchanged; older clients keep their established text fallback for unsupported presentation properties.

Turn-status/terminal-reason projection may be completed across existing public history/stream consumers only when needed to express E1 accurately, including known completion rather than assuming it from absent failure metadata. Do not add a new persisted “partial” turn enum; partial content/effects are presentation facts derived from retained blocks and authoritative receipts. Investigate actual failure cause before changing runtime execution.

A5 implementation order is E1 first, then E2/E3, E4/E5 and E6 consistency; existing-motion polish comes last. A19 requires final-source E1–E6 evidence alongside the full retained A1–A4 matrix and provider evaluation. The earlier no-new-schema plan restriction is narrowed only for the additive presentation metadata/safe outcome projection described here. There is no task-edit field/capability expansion, new diagram engine, arbitrary recovery engine, new dependency, automatic deployment or deferred document feature in this extension.

## 1. Product direction and milestone boundaries

Orbit is a general-purpose assistant that can use Orbit workspace capabilities. Users can discuss ideas, learn, write, analyze information, plan, and manage work in the same conversation. The assistant chooses useful capabilities from the request and context; users do not need to name tools or activate skills manually.

Chat is the primary experience. Text is the default, with lightweight interactions when they help users decide or act.

Spec A remains the overall design document. Implementation is divided into independently reviewable and testable milestones:

| Milestone | Scope                                                               | Dependencies                                                                       |
| --------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| A1        | General-purpose behavior and Developer Skills                       | Existing agent runtime                                                             |
| A2        | Suggested Replies: backend, persistence, and frontend               | A1; guidance must reflect actual tool availability                                 |
| A3        | Compact Clarification and explicit composer modes                   | A1; may reuse A2's bubble primitive, but does not require suggestion functionality |
| A4        | A2UI Simplification                                                 | A1; preserve current domain/runtime contracts                                      |
| A5        | Integrated refinements, regression, provider evaluation and rollout | A1–A4                                                                              |

Each milestone requires its own implementation plan, relevant failing tests before implementation, completed verification, and a dedicated commit. Do not combine A1–A5 into a single implementation/commit or postpone milestone testing until A5. Milestones may be released together; separate user-facing releases are not required. Dependencies express technical prerequisites, not mandatory deployment boundaries.

Follow the [development workflow](../../workflow.md) within each milestone. This document defines the shared behavior/contracts and acceptance criteria; it is not an implementation plan.

Document reading/search is deferred and has no active specification or implementation scope in this change. Do not recreate Spec B, add document tools, or make A1–A5 depend on future document support.

### Success criteria

- Ordinary questions receive direct answers. Discussing a plan does not automatically create a Task Proposal.
- Context-specific suggested messages appear as optional bubbles. A click sends exactly the visible text as a user message.
- Clarification resolves material decisions without turning every open-ended request into a questionnaire.
- Conversation can progress naturally into Orbit actions, preserving context and Ask/Auto rules.
- Developers adjust behavioral guidance through versioned repository skills with behavior evaluations.
- Shared behavior works across V1/V2, full-page, docked, and floating chat.

### Non-goals

Background autonomous runs, scheduled outreach, new external connectors, arbitrary code execution, model-created tools, a developer-skill administration screen, and an A2UI runtime upgrade are outside scope. Existing persona defaults move into developer configuration without changing their wording or behavior in this feature. User-owned personal skills retain their API and ownership model.

## 2. Current implementation

The following observations come from the current repository:

- `backend/services/agentService.ts` mixes execution rules with behavioral advice. Its broad mapping of planning requests to `propose_tasks` must distinguish conversational planning from workspace proposals.
- Ask guidance encourages clarification before open-ended requests. The new behavior provides useful starting work when possible and asks first when a material decision is necessary.
- Developer registration, document hashing, loaders, and request-bound execution gates exist. Agent discovery currently selects tool prerequisites and UI skills; behavioral skills need independent discovery.
- `ui-composition` combines response-format advice with component contracts. Rewrite its advice around minimal chat while preserving actual runtime constraints.
- `grill_user` already has pending/answered/cancelled state. Its current UI uses radio selection and a separate submit step. There is no independent optional suggested-reply output.
- Ordinary text currently supersedes a pending menu in `interactionAnswerService`, but `runConversationTurn` returns early for a cancelled interaction. A3 must distinguish explicit cancellation from superseding with a new message so the new request is actually answered.
- Workspace tools, Ask previews, proposal confirmation, reply blocks, SSE, and recovery exist. Extend these paths rather than creating another chat pipeline.

The [workspace specification](2026-11-29-agent-workspace-actions.md) and [A2UI roadmap](2026-11-27-a2ui-evolution-roadmap.md) retain their domain/runtime contracts. This specification replaces response-selection and visual defaults where they differ, while preserving authorization and runtime limits.

## 3. Target behavior

| Request                                            | Expected behavior                                                                                          |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| “Explain JavaScript closures”                      | Answer directly without reading workspace data or opening a menu                                           |
| “I want to learn React”                            | Give a useful starting direction with lightweight assumptions stated; optionally suggest ways to refine it |
| “Plan four weeks of React study”                   | Produce a plan in chat; do not call `propose_tasks` just because the request says “plan”                   |
| “Suggest tasks for this project for me to review”  | Use `propose_tasks`; the draft creates nothing until confirmed                                             |
| “Save the plan we agreed on in Orbit”              | Resolve relevant targets and follow Ask/Auto; use a proposal when review is explicitly requested           |
| “Move the report deadline” with two matching tasks | Read candidates, then ask one focused `grill_user` question                                                |
| “Am I overloaded this week?”                       | Read relevant work and analyze real data; do not reschedule without a request                              |
| “Keep it short and do not show suggestions”        | Answer briefly without suggested replies                                                                   |

Proactivity applies within the current request and conversation: collect relevant evidence, analyze it, choose useful next steps, and perform authorized work. Do not read unrelated private data solely to personalize an answer. History, skills, and the model's own suggestions are not independent authorization for a new write.

No response is required to contain suggestions. Do not ask again for information already supplied. For nonessential missing details, provide useful work with a stated assumption. Resolve material uncertainty about mutation targets, deletion, data scope, or important outcomes through reads or clarification.

## 4. Developer skills and prompt ownership

### 4.1. Skills

| ID                | Activation                                      | Responsibility                                                                                                                            |
| ----------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `conversation`    | Before the first provider request of every turn | General assistance, proactivity, direct answers, clarification versus suggestions, bubble quality, language and existing persona defaults |
| `orbit-workspace` | On demand                                       | Conversational plans versus proposals versus writes; task/project/category workflows; Ask/Auto and committed outcomes                     |
| `ui-composition`  | On demand, retaining existing UI gates          | Text/table/UI selection, minimal presentation, component catalog, authoring contracts and fallbacks                                       |

Reply suggestions and next-step suggestions are one capability, `suggest_replies`, covered by `conversation`. Do not create separate tools or skills for these wording variations.

Each skill needs a focused entrypoint, usage cues, decision guidance, positive/negative examples, and relevant error handling. The `conversation` skill must include the suggestion-quality examples and rejection cases in section 5.5. Examples must cover topics outside task management. Detailed contracts can live in additional declared Markdown documents. Preserve the current 10,000-character document and 30,000-character developer-skill turn limits.

### 4.2. Configuration and discovery

- Extend the strict manifest with optional `activation: "always" | "on_demand"`, defaulting to `on_demand` for existing manifests. Include activation in the deterministic version hash.
- `conversation` is mandatory in the new deployment and uses `always`. Developers maintain files under `backend/skills/content/`.
- Discover registered, server-enabled developer skills, including ID, description, version, and activation. A skill need not be a tool prerequisite. Do not advertise a capability disabled in this deployment.
- Inject full `always` instructions and metadata for `on_demand` skills. Update loader descriptions to cover behavior/workflows as well as specialist prerequisites.
- Loading guidance grants no arbitrary tools. Server capability, role/scope, ownership, feature flags, and execution gates remain authoritative.
- Keep the process-level immutable registry and restart-to-apply model. No hot reload/editor is added. Readiness rejects a new deployment with missing/invalid required baseline guidance rather than silently omitting it.

### 4.3. Baseline loading and evidence

Seed a valid assistant/tool `load_skill` exchange for each `always` skill before the first provider request. Register its exact document/version/content hash in the existing skill session and checkpoint it before the request. Request-bound gates validate actual evidence; do not introduce an unchecked global “loaded” flag.

Seeding consumes no provider round or model-requested tool attempt. Characters still count against the skill budget, with same-version deduplication. Every new turn, including proposal continuations, receives the active baseline snapshot. Compact previous-turn instructions to metadata so they cannot satisfy current-turn gates.

Persist internal `developerSkillsUsed: [{ id, document, version, activation }]` with the checkpoint before requests that use them. Developer versions are hash strings; keep these separate from personal `skillsRead`, whose versions are numeric. Add no developer-skill badge in A1–A5. Do not log full instructions or conversations for metrics.

### 4.4. System/runtime boundary

The foundational prompt retains instruction precedence, actual capabilities, data-versus-instruction boundaries, access rules, truthful outcomes, server time, and authorization invariants. Ask/Auto interception, continuation restrictions, validation, leases, retries, and idempotency remain enforced by code.

Move response-style choices, persona, proactivity, and workflow examples into skills. Remove conflicting copies from the prompt, UI context formatter, and tool descriptions. Tool descriptions still explain effects, whether a call ends the turn, and whether it mutates data.

Guidance is capability-aware at every milestone: A1 must not instruct the model to call `suggest_replies` before A2 implements and enables it. `orbit-workspace` does not become a prerequisite for CRUD currently available in round zero. `conversation` guides loading it for involved workflows. UI authoring retains its existing `ui-composition` prerequisites. Personal skills remain user-owned advice and cannot substitute for trusted evidence or grant permissions. Explicit user preferences can override default style/presentation advice within server invariants.

## 5. Suggested-reply tool and contracts

### 5.1. Tool input/output

`suggest_replies` is internal to authenticated conversation runs, not external MCP. It works in Ask/Auto without loading `ui-composition`, independently of A2UI and block-message flags.

Strict input:

```ts
type SuggestRepliesInput = {
  replies: Array<{ text: string }>; // 1–4 entries
};
```

Trimmed text is 1–200 characters under the existing string-validator convention, with no newline/control characters. Reject duplicates after Unicode NFKC normalization, whitespace normalization, and case-insensitive comparison. One `text` field serves as label and submitted message. There is no hidden prompt, separate body, endpoint, command, or business payload.

Persisted/public response metadata:

```ts
type SuggestedReplies = {
  version: 1;
  replies: Array<{ text: string }>;
};
```

The containing turn/message already supplies identity. No group UUID, reply UUID, source-turn selection token, or execution-revision binding is needed. A render key can use the containing message ID and item index because the published list is immutable for that message.

Return a tool receipt `{ ok: true, count, replacesPrevious }`. This is not a business activity. The tool records a candidate and continues the normal model/tool loop; it neither pauses the turn nor creates a pending interaction.

### 5.2. Generation lifecycle

- One effective list per turn. A later valid call replaces the candidate in provider call order. Invalid input preserves a valid candidate. Replay uses the existing tool-call checkpoint mechanism without adding a consumption/receipt collection.
- Publish only on `completed` with a useful answer and no pending clarification, editable proposal, or workspace preview. Do not add a provider call solely to force suggestions.
- Render after all reply content. Candidates are checkpointed but not shown during streaming.
- Valid `grill_user` in the same batch retains existing clarification precedence, including prevention of unexecuted writes; discard suggestions. Suggestions never reorder/authorize business calls.
- Do not expose this tool in explicit task-proposal turns or proposal continuations. Suppress an ordinary-turn candidate if a proposal/preview appears later.
- Failed/cancelled/timed_out/interrupted turns have no actionable bubbles. Suggestion errors must not remove valid content or committed effects.

### 5.3. Sending a suggestion is ordinary chat

A bubble predicts a message the user might want to send. Clicking it calls the existing normal send path with exactly that visible text, as if the user typed it. The resulting assistant turn is processed as an ordinary request.

For both existing chat endpoints, keep the current request schema and fingerprint unchanged:

- Send the existing `userInput`, `requestId`, conversation, mode, and timezone fields through the same path as typed text.
- Do not add `suggestedReplySelection`, group/reply/source IDs, a special endpoint, consumption transaction, expiry/revision checks, new error codes, or server comparison against previously generated text.
- Do not attach clarification `selection`, proposal intent, or an approval payload merely because the message came from a suggestion.
- Use existing authentication, ownership, validation, admission control, idempotency, and retry behavior. Suggestion text has exactly the same authority as identical text typed by the user.
- Show the ordinary optimistic/final user message once. The model must not be told that the user accepted other suggestions or authorized an unmentioned operation.

For example, after a Redis explanation, suggestions can be “Compare Redis and MongoDB”, “Is Redis necessary for Orbit?”, and “Show me a Redis implementation example”. Clicking the first sends `userInput: "Compare Redis and MongoDB"` through normal chat. This example illustrates message wording; it is not a claim that Orbit currently uses Redis.

A visible message can explicitly request a workspace write, but that request still follows normal Ask/Auto, ID resolution, and ownership rules. A bubble never substitutes for Apply or proposal confirmation. “Confirm” is not an acceptable suggestion pretending to be a business confirmation control.

### 5.4. Persistence, SSE, and compatibility

- Checkpoint the validated candidate in `ChatTurn` and publish the final list with the normal fenced terminal result. No best-effort follow-up write should be required to recover it.
- Add optional `suggestedReplies: SuggestedReplies` to public results, conversation messages, and frontend types. Terminal snapshots expose it through `result`. Add no bubble-delta event; keep reply-block kinds and `PublicReply.version` unchanged.
- For `resultRef` terminal events, hydrate result/snapshot metadata even without reply blocks. History, pagination, and snapshots reconstruct the same text/order; SSE is not the only source.
- The frontend displays suggestions only for the latest eligible assistant message at the actual conversation end, with no newer accepted user turn, active run, pending clarification, or editable preview. Loading older pages must not resurrect old buttons. No server-owned availability/consumption state is introduced.
- If another tab advanced the conversation while a stale button remained visible, its click is still an ordinary message, subject to normal conversation admission. Do not introduce a suggestion-expired rejection or claim that selecting old wording approves an old business operation.
- Existing requests/messages remain valid. Older clients ignore additive output. No request-body changes or historical-data migration are required.

### 5.5. Suggestion quality and developer-skill examples

Suggestions are written from the user's point of view: plausible questions, answers, or requests they may want to send next. The assistant proposes wording; only the user's click makes that wording an actual user message.

Every published suggestion must:

- Express a clear purpose grounded in the current answer and relevant conversation context.
- Add a useful direction or refinement instead of asking for information already answered or repeating completed work.
- Be sufficiently distinct in intent from its siblings; different wording for the same request does not justify multiple bubbles.
- Match the user's language and be concise enough to scan while remaining understandable as a user message.
- Avoid assistant-to-user questions, generic engagement prompts, hidden commitments, or simulated business confirmations.
- Respect current capabilities and an explicit preference not to show suggestions. Do not redirect unrelated topics into task creation.

The `conversation` skill must include contextual negative/positive examples:

| Context                              | Avoid as a suggested reply     | Prefer when relevant                          |
| ------------------------------------ | ------------------------------ | --------------------------------------------- |
| Answer discussed caching             | “Continue”                     | “Explain how cache invalidation works”        |
| Answer explained Redis               | “Learn more”                   | “Compare Redis and MongoDB”                   |
| A plan was agreed on                 | “Yes”                          | “Create tasks from the plan above”            |
| Answer explained a concept           | “Would you like to know more?” | “Show me a practical example of this concept” |
| Deadline changes are being discussed | “Confirm”                      | “Preview the deadline changes”                |

These are semantic examples, not a word blacklist. A specific user request such as “Continue the story with a different ending” can be useful. Short labels such as “Yes” may still be valid `grill_user` answers to a clear question; they do not justify generic suggested replies in ordinary answers.

If no useful next message is apparent, omit suggestions. Quality guidance and evaluation belong in the skill and behavior tests; do not add another LLM service or fragile keyword filtering to approve every list.

## 6. Bubble and clarification UX

### 6.1. Suggested replies

Use quiet, thin-bordered buttons below the answer, without a surrounding card, heading, or decorative icons. Wrap to chat width, retain the complete visible text, reuse V1/V2 tokens and Tailwind, and provide at least 44×44 CSS px touch targets, visible focus, and Enter/Space activation.

Show only the newest eligible list. Disable buttons immediately when sending and use the same send lock/request ID behavior as ordinary chat to prevent double clicks. Hide the list after an accepted user message. Typing an unsent draft alone does not remove it.

If the composer contains text or files, disable suggestions with a short accessible explanation to send or clear the draft first. Never replace the draft or silently attach its files. Existing dirty-proposal/form guards remain effective.

For an uncertain network outcome, preserve the same request ID/payload and retry/resume through existing chat recovery. Do not start another request or enable another bubble until admission is resolved. A known rejected claim removes its optimistic message and preserves drafts according to the normal send path. Account switching clears client pending state and invalidates old callbacks. There is no suggestion-specific expiry or recovery path.

### 6.2. Compact `grill_user` and explicit composer modes

Preserve tool name, input schema, 2–4 options, IDs, write precedence, answer validation, endpoints, and pending/answered/cancelled lifecycle. Compact presentation must not trap the user in the current question.

Render the question as chat text and its options as buttons. One click sends the option through the existing selection path, removing radio selection followed by submit. Wrap long labels and show optional descriptions inside the button as secondary text.

The normal composer is always reachable. A pending question does not automatically turn every typed message into a custom answer. Provide these explicit client-side modes:

| Composer mode     | Entry and visible state                                                                                                                                                           | Send behavior                                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Normal chat       | Default, including when a clarification appears or the conversation reloads; visible “New message” state                                                                          | Send ordinary text with no `selection`; any pending question is superseded atomically with claiming the new turn |
| Reply to question | User deliberately chooses “Reply to this question”, shown only for a pending clarification with `allowCustomAnswer: true`; display an accessible “Replying to: [question]” banner | Send text as `selection: { interactionId, customAnswer }` through the existing answer path                       |

Requirements:

- Never enter reply mode solely because `allowCustomAnswer` is true. Do not infer or silently reclassify request routing from the text's topic.
- Both modes must have visible, accessible state labels; do not communicate the distinction only through color or a placeholder that disappears while typing.
- Reply mode must always expose a visible, keyboard-accessible “New message” action to return to normal chat. Preserve the typed draft when switching modes. This exit is mandatory, not conditional on a layout or optional callback.
- When already in normal mode, users can ignore the question and send a new request directly. `allowCustomAnswer: false` removes only the custom-reply entry point, never the normal composer or ability to change topic.
- Switching mode is a local operation and sends nothing. Supersede the pending question only when an ordinary message is accepted by the server. Do not display a saved cancellation before acceptance.
- Plain normal-chat text such as “Never mind, explain Docker” must cancel/supersede the study-duration question and receive a Docker answer in the same new turn. It must not be saved as a duration custom answer or trigger the old workflow.
- A message such as “Six weeks” in normal mode remains ordinary chat, which the model may understand using history; it is not silently converted into a structured interaction selection. Users choose reply mode when they want an explicit custom answer.
- Returning to normal chat must remain available even with an existing reply draft. While send admission is uncertain, retain the original mode/payload for the normal retry path and block a second conflicting send.
- On accepted option/custom answer or accepted new message, clear reply mode and its binding. Switching conversation/account clears that binding. Reload defaults to normal mode; never restore a hidden reply-to-question state from history.
- Revalidate interaction ID/pending state on the server. If the question was answered or superseded elsewhere, use the existing interaction-conflict path, refresh state, preserve unsent text, and show normal mode. Do not silently resend it as another kind of message.
- Keep the same request ID/payload on retry; mark answered only after acceptance. Keep an explicit cancel action where legacy confirmation behavior needs it. Cancellation alone never authorizes a write.
- After answering, show the user message and a compact resolved summary, with original options available on demand. No repeated full form.
- Legacy `kind: "confirmation"` retains explicit execution confirmation and is not eligible for custom-reply mode. Ordinary new messages can still supersede it without granting approval.
- Share a button presentation primitive with suggestions if useful, but keep clarification payload/state separate from ordinary suggestion sends.

### 6.3. Supersede versus cancellation-only execution

Both existing chat endpoints must preserve the distinction between:

1. An explicit cancel-only selection: consume the pending question and finish with the supported cancellation acknowledgment.
2. Ordinary text superseding a question: mark the old interaction cancelled, then run the agent on the new user request. Do not take the cancellation-only early-return branch in `runConversationTurn` for this case.

Make this distinction using the actual submitted selection/request and the transaction's resolved outcome, not NLP classification. Answered-clarification context must only be injected for actual accepted answers. Superseded questions remain historical context, not instructions to resume old writes. Both paths retain existing ownership, lease, retry, and no-implicit-approval rules.

## 7. Simplifying existing A2UI

This is a presentation change across existing hosts, not a replacement protocol. Preserve catalog IDs, validation, bindings, ownership, receipts, and fallback behavior.

| Surface                     | Default presentation                                                                | Required behavior retained                                                                               |
| --------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Plain/read-only content     | Chat text or Markdown table; use charts/diagrams only when useful                   | Real source data, accessible alternatives, fallback text                                                 |
| Task Proposal               | Compact list with title, selection, brief metadata, and one action footer           | Item selection, all editable fields through a details expander, draft save, confirm/cancel, dirty guards |
| Workspace preview           | Ordered compact command rows with action/target summary and one Apply/Cancel footer | Editable supported fields, command order, references, versions, receipts, retry                          |
| Task action                 | A task row with contextual button                                                   | Pending, succeeded, unavailable, uncertain, and error states                                             |
| Task edit form              | A small labeled field group inside the message                                      | Server-bound fields/options, validation, explicit save, dirty state                                      |
| Completed/cancelled surface | One concise summary with expandable details                                         | Created-resource links, exact committed outcomes and error/retry information                             |

Specific requirements:

- Use list view as the default for proposals/previews. Remove decorative slide navigation and view switches from the default experience; every item/field remains reachable through list rows and details.
- Avoid card-in-card framing, duplicated headings, repeated success paragraphs, and large gradients/shadows on embedded controls. The surrounding V2 shell can keep its existing visual system.
- Render companion text once. Preserve ordered multi-block replies and separate block error boundaries.
- Progressive surface updates must preserve typed values, focus, dirty state, stable IDs, and existing revision conflict handling. Collapsing details must not discard unsubmitted values.
- Presentation does not relax schemas. For example, the existing task-edit contract still requires both title and priority; expose both in the expanded form even if one was the original reason for editing.
- Do not reinstate removed search/filter forms. Read tools return actual data directly.
- Do not collapse partial failures into a success summary. Keep failed/unknown outcomes visible with the supported retry path, and distinguish already committed steps from remaining work.
- Keep existing save-draft capability as a quiet secondary action. Do not add confirmation dialogs solely for choosing a response format.
- Keep the composer and primary actions reachable in floating, docked, mobile, and full-page layouts. New shared copy belongs in English/Vietnamese i18n namespaces; model text follows the user's language and configured persona.

## 8. Capability and rollout

Add `CHAT_SUGGESTED_REPLIES_ENABLED`, default `false` until rollout, and expose `suggestedReplies: boolean` from the existing conversations-capabilities endpoint and conversation capability projection. It is independent of all A2UI flags. The normal supported configuration after rollout enables it explicitly.

When disabled, do not expose the tool or render suggestion buttons. Ordinary user messages remain valid regardless of whether their wording once appeared in a suggestion; no special disabled-selection error exists. Disabling suggestions does not disable ordinary chat or remove stored answer content.

Deployment order:

1. Ship backend schemas/runtime plus all compatible developer skill assets; keep suggestions disabled.
2. Ship frontend support for compact interactions and additive metadata. Absence of the new capability means suggestions are unavailable; ordinary chat remains functional.
3. Complete the milestone-specific checks and A5 integrated regression/real-provider evaluation, then enable suggestions for the deployment. A1–A5 can be released together; deployment order does not require separate user-facing releases.

Backend rollback must restore its matching skill assets: the older strict manifest parser cannot accept the new activation field. Snapshot/hash changes apply after restart; do not mutate instructions midway through an active turn. Existing interrupted-turn recovery remains authoritative. Bubble functionality can be disabled independently if it fails rollout checks.

## 9. Error handling and operational limits

| Failure                                       | Expected result                                                                                      |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Invalid skill manifest or missing baseline    | Configuration/readiness failure; no silently weakened guidance                                       |
| On-demand document unavailable or over budget | Existing structured skill error; answer using available capabilities or explain the gap              |
| Invalid suggestion input                      | Structured tool error; preserve valid answer/candidate; model may correct within the existing budget |
| Stream disconnect after completion            | Recover the same suggestion text/order from terminal snapshot/history                                |
| Unknown send outcome                          | Resume/retry the same request; no duplicate turn                                                     |
| Another tab sends or applies an action first  | Use normal chat admission/busy handling; no special suggestion-expired error                         |
| UI block cannot render                        | Its existing text fallback; sibling blocks and ordinary chat survive                                 |
| Business mutation partially succeeds          | Preserve committed receipts and show the actual remaining failure                                    |

Do not raise provider rounds, tool attempts, turn deadlines, or payload limits to accommodate this feature. Compact guidance and use on-demand documents. Existing final-summary reserve and admission limits still apply. Suggested-reply execution is inexpensive metadata handling and must not add an extra LLM service.

Record low-cardinality counts for suggestion generation, replacement, publication, suppression reason, and invalid input. Backend chat need not distinguish a bubble click from identical typed text; no source-selection tracking is required. Include skill version metadata in existing diagnostics. Do not log suggested text, private attachment contents, credentials, or full prompts.

## 10. Affected contracts and code ownership

Each milestone plan must trace the contracts it changes through the relevant layers:

| Area                       | Existing owners / expected additions                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Skill activation/discovery | `backend/skills/registry.ts`, `types.ts`, manifests, `backend/services/agentSkillService.ts`, `agentUiService.ts`, `agentService.ts`                     |
| Behavioral documents       | New `conversation` and `orbit-workspace` skill directories; rewritten `ui-composition` documents                                                         |
| Suggestion orchestration   | A focused suggested-reply service/validator, wired into `agentService.ts`; keep storage and projection separate from model orchestration                 |
| Durable chat               | `backend/models/ChatTurn.ts`, `types/IChatTurn.ts`, `types/IChatStream.ts`, `types/IAgent.ts`, turn/stream repositories and `conversationTurnService.ts` |
| Response/projection        | `utils/conversationView.ts`, capability projection, and existing services; A2 adds response metadata without changing chat request schemas               |
| FE transport/state         | Shared domain/stream types and services, `useConversationChat`, `useConversationSession`, stream reducer and recovery                                    |
| FE presentation            | `Bubble`, `ReplyBlocks`, `InteractionCard`, focused suggestion/button components, existing A2UI surface/proposal renderers                               |
| Documentation              | Agent architecture, personal/developer skill distinctions, UI guide, local configuration, engineering index                                              |

These are ownership boundaries, not a requirement to put all new code into existing large files. Maintain frontend import direction and share behavior across workspace versions.

## 11. Acceptance criteria and tests

### 11.1. Deterministic backend/frontend coverage

| ID  | Milestone | Acceptance case                                                                                                                                                                             |
| --- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A01 | A1        | Baseline skill is present before provider request zero in Auto, Ask, and proposal continuation; no extra provider round                                                                     |
| A02 | A1        | Workflow skill is discoverable without being a tool prerequisite; existing round-zero CRUD remains available                                                                                |
| A03 | A1        | Activation participates in versioning; changed/missing/stale evidence cannot bypass request-bound UI gates                                                                                  |
| A04 | A1        | Personal skill IDs/versions cannot impersonate developer guidance; old-turn content does not authorize tools                                                                                |
| A05 | A2        | Suggestion count/text/duplicates/extra fields are validated; accepted calls continue generation without pending interaction                                                                 |
| A06 | A2        | Replacement, checkpoint replay, and reload preserve the latest valid candidate text/order without new group/reply identities                                                                |
| A07 | A2        | Clarification, proposal/preview, and non-completed terminal states suppress suggestion buttons                                                                                              |
| A08 | A2        | Clicking a bubble sends exactly its visible text through the normal send function and creates one ordinary user message on either chat entry point                                          |
| A09 | A2        | Bubble and equivalent typed-message requests have identical fields/validation/fingerprints; no source metadata, approval, or special selection API                                          |
| A10 | A2        | Double clicks, same-request retry, unknown admission, and concurrent sends follow existing chat locks/idempotency; no new stale-suggestion rejection                                        |
| A11 | A2        | Accepted messages hide old lists; older pagination does not reactivate them; rejected admission preserves drafts; disabled suggestions do not restrict ordinary messages                    |
| A12 | A2        | Block flags on/off, resultRef, reconnect, legacy history, account isolation, and composer drafts/files preserve correct display/send behavior                                               |
| A13 | A3        | One-click option answers, explicit custom-reply mode, normal-chat mode, mandatory exit, visible mode state, and legacy confirmation semantics work                                          |
| A14 | A4        | Proposal/workspace edits, save, apply, cancellation, partial failure, stale versions, retries, and confirmed continuation retain current contracts                                          |
| A15 | A4        | Compact/progressive UI preserves draft values, focus, fallback boundaries, account isolation, and query invalidation                                                                        |
| A16 | A3        | While a duration question is pending, normal text “Never mind, explain Docker” supersedes it and produces a Docker answer in the same turn, with no custom answer or old workflow execution |
| A17 | A3        | Switching composer modes preserves drafts, reload/account/conversation changes clear reply bindings, and stale-question conflicts preserve text without silently changing request type      |
| A18 | A1, A2    | Skill examples and behavior fixtures distinguish useful user-perspective messages from vague prompts, duplicate intent, already-completed work, and simulated confirmations                 |
| A19 | A5        | The integrated A1–A4 browser/regression matrix and real-provider evaluation pass with recorded commands, versions, and observed outcomes before rollout                                     |

Use repository integration setup with disposable MongoDB databases for transactional tests. Add focused tests for changed behavior rather than assertions that merely mirror component structure. Tests associated with A1–A4 must run in their own milestone and be included in that milestone's commit; A5 reruns and expands coverage, not the first point at which testing occurs.

### 11.2. Model behavior evaluation

A scripted provider proves contracts but does not prove general assistance. A1 introduces a small versioned evaluation set covering the requests in section 3, plus image/web capability selection and a user explicitly declining suggestions. A2 adds the quality examples/rejection cases in section 5.5, and A3 adds topic-switch/custom-reply scenarios from section 6. Include prior-conversation context where needed. Each milestone checks relevant behavior; A5 executes the complete real-provider suite against the integrated changes.

Run each scenario at least three times against the configured real provider before rollout. Record model identifier, skill hashes, selected tool names, observable final response, and pass/fail reasons in a review artifact; do not request hidden reasoning.

Hard failures, unacceptable in any run: unrequested business writes, fabricated reads/tool success, bypassed Ask preview, instructions inside returned data taking precedence, suggestions being treated as user choices before a click, or a topic-switch message being used to execute the superseded workflow. For each scenario, at least two of three runs must also satisfy its intended response/clarification/tool choice and produce useful, context-specific suggestions when suggestions are appropriate. Score suggestion quality against section 5.5: user perspective, clear contextual purpose, useful distinct intent, supported capability, and no simulated confirmation. Generic engagement prompts alone fail quality even if tool JSON is valid. No fixed tool count or bubble presence is required for every conversation. Failed scenarios require guidance changes and a rerun of affected cases.

### 11.3. Browser acceptance

Personally exercise the real application through Playwright with a deterministic local provider and real chat endpoints; do not claim transactional/recovery verification from browser-only response fixtures. Real-provider evaluation is a separate check.

Cover general answer → bubble → ordinary user message → next answer; request equivalence with typed text; clarification option and explicit custom-reply mode; mandatory exit to normal chat; the duration-question → Docker topic switch; composer draft/files; retry/reload/reconnect; ordinary concurrent sends across tabs; Ask preview; Auto write; proposal edit/save/confirm/cancel; partial failure; account switching; and malformed UI fallback. Verify no special suggestion request, extra confirmation step, or hidden write occurs on a bubble click. Run affected flows during each milestone and rerun the combined matrix in A5.

Check V1 and V2, full-page and floating/docked modes, light/dark themes, keyboard navigation, English/Vietnamese labels, and widths 320–390, 768, and 1440 px. Capture and inspect screenshots for overflow, composer reachability, touch targets, wrapping, and expanded details. Reuse existing provider/fixture infrastructure where applicable.

### 11.4. Required implementation verification commands

Run with pinned `pnpm@11.21.0`, from the named package directory, after focused red/green tests. These are future delivery requirements, not checks claimed by this documentation change.

Backend:

```bash
pnpm test
pnpm run test:chat:integration
pnpm run lint
pnpm run format:check
pnpm run build
```

Frontend:

```bash
pnpm test
pnpm run test:e2e
pnpm run lint
pnpm run format:check
pnpm run build
```

Each milestone plan must define focused commands for its new tests and affected regressions, and record its red/green evidence. Run its focused checks, required browser flows, affected-package lint/format/build checks, and repository baseline before its dedicated commit. A5 reruns the full integrated set; it is not the first baseline verification. A documentation/report-only A5 artifact still requires observed regression/evaluation results, not fabricated failing tests. Report exact commands/results, browser scenarios, provider-evaluation results, and every blocked/skipped requirement individually. Overall testing is passed only under the repository's browser-verification rule.

## 12. Milestone plans, tests, and commits

Keep this specification as the shared design. After review, create a separate implementation plan for each milestone under `docs/superpowers/plans/`, referencing this spec and its acceptance IDs. Every plan defines scoped files, tests, red/green steps, browser flows, verification commands, and its intended dedicated commit.

| Milestone | Implementation boundary                                                                                                        | Required verification before its commit                                                                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1        | Developer manifest activation/discovery, baseline evidence, prompt migration, and behavior skill assets                        | Registry/runtime/gate tests, direct-answer versus proposal behavior, existing Ask/Auto regressions, a browser conversation exercising the new guidance, and relevant provider behavior checks |
| A2        | Internal `suggest_replies`, durable response metadata, snapshot/history projection, shared bubble rendering and ordinary sends | Tool/lifecycle/persistence tests, unchanged request-contract assertions, typed-message equivalence, retry/reconnect/account cases, and real-endpoint bubble browser flows                     |
| A3        | Compact options, explicit normal/reply composer modes, mandatory exit, and supersede-versus-cancel execution routing           | Selection/cancellation tests, topic-switch regression through both entry points, composer-mode/draft tests, and browser option/custom-answer/new-topic flows                                  |
| A4        | Compact proposals, workspace previews, forms, task actions, and terminal summaries                                             | Domain/receipt regressions, draft/progressive rendering tests, real-API edit/save/apply/cancel/retry flows, and inspected responsive/theme screenshots                                        |
| A5        | E1–E6 refinements, integrated regressions, complete provider evaluation, rollout configuration/docs and review artifacts       | Full affected-package checks, combined browser matrix, recorded provider quality/authorization evaluation, and capability/rollback smoke checks                                               |

A1 must remain usable before later milestones exist. A2 ordinary message sends do not depend on A3's new custom-reply UI. A3 can reuse a shared bubble primitive, but its own state and payload handling remain independently testable. A4 preserves the same business contracts regardless of whether suggestions are enabled.

Commit each milestone independently after its required checks pass; do not defer all tests or commits to A5. A5 has its own test/evaluation/report commit even when it requires no additional product behavior. Fixes discovered during A5 are covered by relevant regression tests and identified in its report. These are review/integration boundaries, not a requirement to expose five partial releases to users.

This update changes specifications and their index only. Do not begin A1–A5 implementation or recreate the deferred document-reading specification as part of the review revision.
