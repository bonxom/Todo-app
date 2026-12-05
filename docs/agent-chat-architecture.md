# Agent chat architecture

## Auto and Ask

Both modes share `agentService.ts` and use `grill_user` when essential choices are unclear. A valid clarification in the same provider batch takes precedence over writes. Read/search tools return actual data for natural text or Markdown tables; they never require a filtering form or approval.

- **Auto:** execute clear task/project/category requests directly, including bounded multi-step workflows.
- **Ask:** intercept all ordinary business write calls before MCP mutation and create one server-bound editable workspace preview. Only an explicit Apply click executes its commands. Tool descriptions or a model's claim of confirmation cannot bypass the gate.
- **Direct UI actions:** explicit action clicks/inline preview edits followed by Apply are user authorization in either mode; no second Ask preview is inserted.
- **Explicit task proposals:** `intent: "task_proposal"` retains its existing Task Proposal Confirm/Cancel pipeline and continuation restrictions. It does not authorize unrelated workspace writes.

Workspace commands use the shared task lifecycle/services and existing receipt collection. `orbit_apply_workspace` supports at most 20 ordered task/project/category commands, with typed references to earlier results. Each step commits separately; a failure returns the committed subset and stops later steps. Exact retry replays receipts before continuing. The preview's edited commands and discoverable history projection are frozen atomically before effects, so reload can recover interrupted intent. Task versions chain from previous committed step results and reject intervening changes.

Project/category get/create/update/delete tools are core tools. Their MCP write exposure requires USER plus the existing `tasks:write` workspace-write capability; read-only sessions receive no write tools. Resource services still enforce ownership, protected Uncategorized, project completion/assignment and delete hooks. External MCP and the internal runner preserve their existing auth/lease guards. See the [new spec](superpowers/specs/2026-11-29-agent-workspace-actions.md) and [plan](superpowers/plans/2026-11-29-agent-workspace-actions.md).

### Task proposal outcomes in chat and model context

The Confirm transaction is the source of truth for task creation via proposals. Before each model turn, up to 3 recently confirmed proposals (`status: "created"`, sorted by `updatedAt: -1, _id: -1`) owned by the user in the current conversation are read and injected into the system prompt under `Confirmed task proposals (server data):`.

- Contains `proposalId`, `confirmedAt`, and `createdTasks` (projected to `taskId` and `title`).
- Records what was actually created at confirmation time, even if the user edited titles or selected only a subset of items.
- The model treats titles as user data, uses exact IDs for subsequent reads/updates, and requires a new explicit user request before modifying those tasks.
- The next model turn also receives up to 3 recently cancelled proposal IDs and timestamps for the same user and conversation. Committed outcomes supersede the draft state in earlier messages, and a partial confirmation closes the proposal.
- Confirm and Cancel return the saved result and a continuation snapshot in the API envelope when the original proposal tool call is available. The proposal transaction also reserves the continuation. Replaying the same action returns the same turn.
- The continuation replaces the draft tool output with the committed outcome using the original tool call ID and streams the model's reply without inserting another user message. On confirmation, the model can carry out requested start or completion steps on the created task IDs. Cancellation does not expose task writes. Older proposals without a recorded tool call still show their saved outcome.

## Skills and Execution Policy Gate

Orbit enforces an on-demand Markdown skill architecture combined with core business tools:

- **Core Business Tools**: Tools managing the primary application domains (`orbit_get_me`, `orbit_list_*`, `orbit_get_task`, `orbit_create_task`, `orbit_update_task`, `orbit_delete_task`, Project/Category CRUD and `orbit_apply_workspace`) are core tools exposed and executable immediately in round 0 without requiring skill pre-loading, following baseline conversation rules.
- **Skill Registry (`backend/skills/registry.ts`)**: Loads maintainer-authored advisory skill directories from `backend/skills/content/<skillId>/manifest.json` and Markdown files (including developer skills `conversation`, `orbit-workspace`, `ui-composition`, plus specialist packs such as `gym` and `ielts`). Manifests validate `activation: "always" | "on_demand"` (default `"on_demand"`), block path traversal/symlinks via `realpath` checks, compute a deterministic SHA-256 hash over normalized manifest fields (including `activation`) and sorted document contents, and enforce mandatory baseline validation (`assertRequiredDeveloperSkills`, requiring `conversation` with `SKILL.md`). Both serverless (`app.ts`) and standalone (`server.ts`) readiness paths run `ensureAppReady()`, invoking `getSkillRegistry()` before DB connection and `/healthz` without requiring provider credentials. Restart the server to reload registry edits.
- **Baseline Seeding & Discovery (`backend/services/agentSkillService.ts`, `agentService.ts`)**: Before round 0 on every turn (including Ask, explicit proposals, and continuations), `seedAlwaysDeveloperSkills` injects registered `load_skill` tool calls (`call_dev_` prefix) for `activation: "always"` skills (currently `conversation`) without consuming a provider round. Enabled on-demand skills (`orbit-workspace`, `ui-composition` when UI capability or a gated MCP tool requires it, etc.) appear in server discovery metadata with SHA-256 versions. `orbit-workspace` is an advisory on-demand workflow guide and never acts as a prerequisite gate on core CRUD tools.
- **Internal Audit Checkpoint (`ChatTurn.developerSkillsUsed`)**: Before every provider dispatch, `agentService.ts` snapshots verified developer skill documents via `AgentSkillSession.snapshot(...)` and persists `{ id, document, version, activation }` inside the fenced turn checkpoint (`developerSkillsUsed`), retaining it across proposal creation, continuation, and failure paths. Developer skill records stay internal and are never added to `skillsRead`, `SkillReadBadge`, or public REST/SSE DTOs.
- **Internal Loaders & Request-Bound Gate**: `load_skill({ skillId })` and `read_skill_document({ skillId, document })` load registered developer skills on demand. Only verified full Markdown in subsequent confirmed snapshots unlocks specialist tools mapped in `backend/skills/policy.ts` (`ui-composition` gating UI tools; core workspace tools remain open from round 0). Unmapped tools, unverified requests, or same-batch calls are blocked (`SKILL_REQUIRED` / `TOOL_NOT_ALLOWED`). Skills remain advisory—system invariants and server authorization/ownership checks cannot be bypassed by developer or personal skills or prior history.
- **MCP Resources Adapter (`backend/mcp/resources/skills.ts`)**: Independent read-only adapter exposing `skill://{skillId}/{document}` for external MCP clients using the same Registry snapshot. External client resource reads do not mutate or grant agent session execution permissions.

### Operational Guidelines for Skills

- **Adding or editing a skill**: Create or edit `backend/skills/content/<skillId>/manifest.json` (`id`, `description`, `entrypoint`, `documents`, optional `activation`: `"always"` or `"on_demand"`) and matching `.md` files in that folder. Keep documents within 10,000 characters/document and the active developer skill budget within 30,000 characters/turn. Restart the server to reload the immutable registry.
- **Mapping tools to skills**: Add specialist tools to `backend/skills/policy.ts` only when gating is genuinely required; keep core workspace tools ungated unless changing authorization design.
- **Versioning**: Any edit to a skill manifest (including `activation`) or document content automatically updates its deterministic SHA-256 version hash upon registry initialization.
- **External MCP clients**: External clients may read documents via MCP Resources (`listResources`, `readResource`). However, Orbit internal skill gates protect the Orbit agent; external MCP tool execution continues using existing role/scope authorization.

## Turn Budget and Execution Limits

- **Monotonic Budget (`backend/utils/agentBudget.ts`)**: Each turn operates under a default 50,000ms budget, with 10,000ms reserved for the final summary round and 2,000ms for persistence. The budget clock begins at turn entry (`runConversationTurn` / `chatWithMcp`) and tracks total elapsed time. If remaining time drops below 12,000ms, new actions are blocked (`TURN_BUDGET_EXHAUSTED`).
- **Call Attempts Limit**: Each turn processes at most 40 call attempts (counting loaders, blocked calls, and business executions). Call 41+ is rejected with `TOOL_CALL_LIMIT_EXCEEDED` (`executed: false`).
- **Provider Rounds**: Up to 6 provider rounds per turn. If limits are reached or on round 6, the provider is invoked with `tool_choice: "none"` for a final summary.

## Ownership

- `agentService.ts`: MCP lifecycle, model/tool loop, skill session integration, checkpoints and final model response.
- `agentSkillService.ts`: Session lifecycle, snapshot validation, loader arguments parsing, and request-bound gate enforcement.
- `skills/registry.ts`: Immutable discovery, schema validation, containment checks, document reading, and deterministic version hashing.
- `skills/policy.ts`: Mapping business tools to required skill documents.
- `mcp/resources/skills.ts`: MCP Resources adapter for registry documents.
- `agentInteractionService.ts`: internal `grill_user` definition and validated menu creation.
- `agentVisionService.ts` / `attachmentVisionService.ts`: internal `analyze_image` tool definition, lightweight attachment metadata formatting, server-side ownership/state/MIME checks, bounded storage streaming, and isolated vision model invocation.
- `interactionAnswerService.ts`: menu selection validation and state transitions.
- `conversationService.ts` / `conversationTurnService.ts`: history, turn execution and persistence.
- `chatTurnRepository.ts`: claims, leases, checkpoints, menu persistence and finalization.
- MCP task tools: business input validation, permissions and transactional writes.
- `useConversationChat.ts` / `useConversationSession.ts`: sends, menu answers, recovery and pagination.

## Menu lifecycle

The agent explicitly calls `grill_user` with question, 2–4 options and optional custom answers. A displayed menu completes the current turn and closes outstanding tool calls. The UI submits the choice through `POST /api/ai/chat-mcp` with a new request ID and selection. The claim transaction consumes the menu and starts the new turn. Ordinary text can supersede a menu. Legacy confirmation records remain readable; their selected action is passed as model context rather than automatically executed.

## Final responses

Normal replies are always written by the model after it receives tool results. The final allowed tool round is followed by a model call with `tool_choice: "none"`, giving the model a chance to summarize instead of immediately throwing a step-limit error after a successful write.

On an actual error, confirmed tool results may supply a concise factual fallback. The previous verbose “Đã lưu thành công / Phần trả lời ... bị gián đoạn” wrapper has been removed. Unknown outcomes are not reported as successful. This does not eliminate real provider or hosting timeouts.

## Agent Workspace and Shared Session Architecture

Specification: `docs/superpowers/specs/2026-11-06-agent-workspace.md`

### 1. Single Shared Session (`AgentSessionProvider`)

- Each workspace version shares an `AgentSessionProvider` between its full-page Agent route and floating assistant. On the full-page route, the workspace owns the composer and message view.
- Opening `/agent` or `/v2/agents` from primary navigation starts a blank composer. A `conversation` query parameter opens an explicit conversation. The floating assistant's **Open in Agent** action carries the current conversation or draft into the full-page workspace. A blank chat is persisted on its first message.
- In-memory draft management (`AgentDraft`) stores composer draft text, unuploaded files, and A2UI proposal drafts in memory, keyed by `conversationId` (or `'new'`). No raw files or sensitive drafts are serialized into browser `localStorage`.
- Browser Back/Forward and chat selection check drafts before switching conversations or projects. An explicit assistant handoff uses client-side navigation and keeps the draft, proposal receipts, and any pending request ID.
- Account switching (`sessionRevision` change) immediately resets all in-memory drafts, conversation sessions, and cached responses to prevent cross-account data leakage.

### 2. Conversation Project Context

- `Conversation` models persist `contextProjectId: ObjectId | null`, default `null`.
- V2 groups conversations under Orbit projects using the optional project association returned by `GET /api/ai/conversations`. A new conversation may carry its project on `POST /api/ai/conversations`. The create route validates the project ID and checks ownership before persistence.
- Updated via `PATCH /api/ai/conversations/:conversationId/context` with strict Zod validation (`{ projectId: string | null }`).
- Enforces strict project and conversation ownership checks: users can only assign projects they own to conversations they own.
- Context mutations require an idle conversation lease. If a turn is currently processing (`busyUntil > now`), the context mutation is rejected with `409 CONVERSATION_BUSY`.
- When claiming a turn, `chatTurnRepository.claim` snapshots `contextProjectId` atomically into `ChatTurn`. Retry turns reuse the exact context of the original claim.
- Project context is JSON-encoded and labeled as data (`Active project context data: ...`). This guides the model but is not a prompt-injection security boundary; server-side tool authorization and ownership remain authoritative.
- Completed projects can be chosen as conversational context, but domain invariants reject task creation in completed projects.

### 3. Verified Activity Projections (`AgentActivity`)

- Confirmed tool operations (`task_created`, `task_updated`) are checkpointed with turn messages. Proposal creation and confirmed proposal tasks are projected from committed TaskProposal records, including the saved confirmation request ID, so no best-effort secondary write can lose or falsely report a business outcome.
- Filtered through a strict allowlist projection adapter: only supported action metadata and confirmed task ID/title are exposed; raw tool errors, traces, and connection details are excluded. Input task IDs alone never establish success.
- Persisted with deterministic deduplication keys `(requestId, toolCallId, kind, resourceId)`.
- If an LLM call fails or times out after tools have successfully executed, the confirmed activities remain recorded and available in `resultFor` and `GET /api/ai/conversations/:id`.

## Personal Skills & Advisory Guidance

Specification: `docs/superpowers/specs/2026-11-06-personal-skills.md`
Operational Reference: `docs/ai/personal-skills.md`

- **Advisory Only**: Personal skills provide customizable user Markdown instructions to the Orbit Agent. They are strictly advisory context and cannot satisfy security prerequisites or alter tool permissions.
- **Per-Turn Snapshot**: At the beginning of each turn in `chatWithMcp`, an immutable snapshot of enabled user skills is captured. Changes to skills apply starting on the next turn.
- **In-Turn Discovery**: Model messages are pre-seeded with a valid `list_skills` assistant and tool exchange providing catalog overview without full instruction text, preserving provider rounds.
- **On-Demand Reading & Deduplication**: Model calls `read_skill({ skillId, version })` to read full instructions within a 30,000-character turn budget. Repeated reads of the same version deduplicate content without inflating budget.
- **History Sanitization**: Prior turn `read_skill` tool responses are compacted to metadata-only summaries (`validForCurrentTurn: false`) to prevent stale instructions from re-executing.
- **Read Badges**: Persisted read records (`skillsRead: [{ id, name, version }]`) are projected on bot chat messages, linking directly to the editor with version change indicators.

## Verification

Backend Vitest suite: 26 test files passed (213 unit/integration tests). Integration tests cover:

- Skill Registry discovery, path containment, traversal/symlink blocking, and deterministic versioning.
- Internal loaders, request-bound snapshots, batching enforcement, and gate bypass prevention.
- MCP Resources read-only adapter and metadata hashes.
- Monotonic budget timer, timeout clamping, and oversized batch execution limits.
- Compacting old loader results in conversation history without mutating stored turns.
- Ask writes, menu lifecycle, and final-round summaries.

## Task deletion

`orbit_delete_task` deletes one explicitly requested, owned task using `taskId` and `idempotencyKey`. Deletion, stats rebuild and receipt persistence share the existing per-user write transaction. A matching deletion retry returns the owned receipt without looking up the deleted resource. Verified results include `deleted: true` and produce `task_deleted` activities without a detail link. Explicit proposal-generation turns continue to forbid direct writes.

## On-demand image analysis (`analyze_image`)

Specification: `docs/superpowers/specs/2026-11-21-agent-vision-tool-design.md`

- **Synchronous Storage on Upload**: Image uploads validate bytes and store original bytes synchronously in MinIO/S3 (`attachmentService.upload`), matching document uploads. No vision model call occurs at upload time.
- **Metadata-Only Turn Context**: `conversationTurnService` attaches lightweight untrusted file metadata (`id`, `name`, `mimeType`, `kind`) to the user message and sets `hasConversationImages` when the current turn or an earlier turn in the same conversation has an attached image.
- **Conditional Internal Tool**: `agentService` exposes `analyze_image({ attachmentId, prompt })` only when `conversationId` and `hasConversationImages` are present, including inside Auto, Ask, and task proposal flows (`PROPOSAL_ALLOWED_TOOLS`). It is not exposed on external MCP HTTP endpoints.
- **Isolated Vision Execution**: `attachmentVisionService.analyzeImage` enforces server-side `userId`, `conversationId`, `state === "attached"`, and `image/*` checks, streams bounded bytes (`MAX_ATTACHMENT_BYTES`), and invokes `visionClient.analyzeImage` with the agent's custom prompt and prompt-injection resistance. Multiple calls with different prompts (including parallel calls and follow-up turns) are supported within the turn budget, 20s per-call timeout ceiling, and streaming abort cancellation. Image bytes and base64 data URLs never enter chat messages, checkpoints, or history.

## Streaming Chat Turns & Real-time Progress (SSE)

- Lượt chat hỗ trợ streaming thời gian thực qua Server-Sent Events (SSE) theo đặc tả `docs/superpowers/specs/2026-11-18-chat-streaming.md`.
- `POST /api/ai/conversations/:id/turns`: Khởi tạo turn mới, trả HTTP 202 kèm initial snapshot và deadline 300s. Kiểm tra quota 3 runs/tài khoản và 1 run/hội thoại bằng transaction trên collection `ChatRunSlot`.
- `GET /api/ai/conversations/:id/turns/:turnId/events?after=:seq`: Đăng ký nhận stream sự kiện có sequence number tăng dần (`turn.started`, `assistant.delta`, `tool.started`, `tool.finished`, `turn.finished`). Hỗ trợ resume stream liền mạch khi mất kết nối hoặc reload.
- `POST /api/ai/conversations/:id/turns/:turnId/cancel`: Hủy turn đang chạy, chuyển trạng thái `stopping` -> `cancelled`, dừng provider call tức thì.
- Phục hồi sự cố: Server restart tự động chuyển các turn dở dang sang `interrupted`, đánh dấu unfinished tools là `unknown` và giải phóng quota slot.
- Nginx reverse proxy được cấu hình `proxy_buffering off`, `proxy_cache off` và `gzip off` cho endpoint events.
- Tài liệu vận hành chi tiết: `docs/ai/chat-streaming-operations.vi.md`.

## Interactive Task Action Surfaces (A2UI Milestones 1–4)

Specifications: `docs/superpowers/specs/2026-11-27-a2ui-task-actions.md`, `2026-11-28-a2ui-block-messages.md`, `2026-11-29-a2ui-milestone-3-form-controls.md`, `2026-11-28-a2ui-progressive-rendering.md`.

- **Feature Flags**: Gated independently by `A2UI_COMPOSITION_ENABLED=true`, `A2UI_INTERACTIVE_ENABLED` (default `false`), `A2UI_FORMS_ENABLED` (default `false`), `CHAT_BLOCK_MESSAGES_ENABLED` (default `false`), `A2UI_PROGRESSIVE_ENABLED` (default `false`, requires block messages), and `A2UI_SURFACE_UPDATES_ENABLED` (default `false`, requires progressive UI). Advertised via `/api/ai/conversations/capabilities` (`interactiveUi`, `uiForms`, `blockMessages`, `progressiveUi`, `surfaceUpdates`, `uiActions`).
- **Surface Authoring & Multi-Block Replies**: `present_interactive_ui`, `emit_reply_block` (interleaving ordered text, readonly, interactive v1/v2, and single-proposal blocks), and `update_reply_surface` (updating presentation nodes or `/display/*` entries without mutating forms/controls/actions) require the `ui-composition` skill (`SKILL_REQUIRED`), verify ownership via `taskService.getReadableById`, and reject tool use inside proposal continuations.
- **Receipt-Backed User Actions & Form Controls**: Clicking an interactive `Button` dispatches `{ requestId, actionId }` (`task.complete`), `{ requestId, actionId, values, baseUpdatedAt }` (`task.update` mapped server-side to `expectedUpdatedAt`, returning `{ requestId, actionId, outcome: "succeeded", kind: "task.update", task, updatedAt }` or `409 TASK_VERSION_CONFLICT`), or `{ requestId, actionId, values }` (read-only `tasks.preview` returning `{ requestId, actionId, outcome: "succeeded", kind: "tasks.preview", resultKey, rows, pageInfo }`) to `POST /api/ai/conversations/:conversationId/turns/:turnId/surfaces/:surfaceId/actions`. Premature actions while a turn is `processing` return `409`.
- **Durable Progressive Streaming & Persistent Host**: `createDurableChatEventWriter` commits events atomically in MongoDB via `chatStreamRepository.appendBatch` before `chatStreamBus.publishCommitted` broadcasts them. Blocks >12 KiB are split into `reply.part` chunks (`<= 16 KiB`) and finalized with `reply.block.committed` SHA-256 verification. `A2uiHost` retains a single `MessageProcessor` per `identityKey` (`sessionRevision:turnId:surfaceId:catalogId`), validates candidate updates via shadow processor and `createSurfaceUpdate`, preserves dirty v2 form drafts/focus, and quarantines apply failures cleanly.
- **Context Reconciliation**: Later turns read up to 3 committed `McpWriteReceipt` outcomes for `(userId, conversationId)` via `uiActionService.recentOutcomes` and inject them into the system prompt as labeled server data alongside `confirmedProposals` and `cancelledProposals`, instructing the agent to read fresh task state before any further writes.

## Suggested Replies (Milestone A2)

- **Feature Flag (`backend/config/suggestedReplies.ts`)**: Gated behind `CHAT_SUGGESTED_REPLIES_ENABLED` (default `false`) and advertised read-only via `/api/ai/conversations/capabilities` (`suggestedReplies`).
- **Internal Tool & Candidate Checkpoint**: When enabled on eligible authenticated turns (excluding explicit task-proposal turns and proposal continuations), `agentService.ts` exposes `suggest_replies` (`1–4` unique strings, `1–200` chars, single-line trimmed, strict schema via `suggestedReplyValidation.ts`). Valid calls update an in-turn candidate stored inside `ChatTurn.suggestedReplies` without stopping the loop, creating business effects, or streaming suggestion deltas during processing. Invalid calls preserve an earlier valid candidate; clarifying questions (`grill_user`), `propose_tasks`, editable previews, and non-completed terminal states (`cancelled`, `failed`, `timed_out`) clear candidates atomically to `null`.
- **Atomic Terminal Publication & SSE Alignment**: `chatStreamRepository.finishInSession` evaluates final suppression after stop/deadline precedence and writes `suggestedReplies` atomically on `ChatTurn` and terminal SSE payloads. `postFinishNotification` reads the committed snapshot status and `terminalReason` so cancellation/deadline races never emit stale suggestions.
- **Diagnostics**: Existing `agent_turn_metrics` counts generation, replacement, invalid calls and runtime clearing (`suggestion_suppressed_count`, `suggestion_suppression_reasons`). Legacy/stream terminal finish emits `suggested_reply_publication_metrics` only after a committed fenced transition, with `suggestion_published_count`, `suggestion_suppressed_count` and an optional fixed `suggestion_suppression_reason`. These count candidate lists, not individual bubbles; runtime clearing and terminal suppression are separate stages. Replayed finishes and snapshot/history reads do not count again. No suggestion text is logged.
- **Ordinary-Message Send & Hydration (`ChatField.jsx`, `chatStreamReducer.ts`, `replyService.ts`)**: `SuggestedReplies` only renders beneath the unfiltered conversation tail when the final completed text/reply (including resolved `resultRef` hydration or `replyLoadFailed` fallback) is displayed and no clarification/proposal/editable UI or composer draft/file/skill is active. Clicking a bubble dispatches its exact visible text through `onSendMessage` -> `/api/ai/conversations/:id/turns` with unchanged request schemas, single-click locking, dirty-discard checks, and session-revision guards.

## Compact Clarification & Explicit Composer Modes (Milestone A3)

- **Inline Compact Clarification (`CompactClarification.tsx`, `InteractionCard.jsx`)**: Pending `kind: "clarification"` prompts render inline in the transcript as ordinary assistant copy followed by wrapped, native `<button type="button">` option pills (`>= 44×44px`) showing complete labels and `aria-describedby` descriptions, plus an optional `Reply to this question` button (`allowCustomAnswer === true`). Radios and two-step form submission are removed for clarifications. Legacy `kind: "confirmation"` stays docked above the composer with explicit `Confirm` / `Cancel` controls and Ask-only approval.
- **Always-Visible Composer & Explicit Binding (`useConversationChat.ts`, `ChatField.jsx`)**: The shared composer (`New message` default mode) remains visible on load/reload and across navigation when a clarification or confirmation is pending. Entering `Reply to this question` binds `replyToInteractionId` locally inside `useConversationChat.ts` (scoped by `sessionRevision`, `conversationId`, and active pending `interaction.id`) without altering `ChatPayload` or adding backend state. Clicking `New message` returns cleanly to normal mode while keeping composer text, unuploaded files, and `/skill` badges intact.
- **Option-Click Isolation, Supersession & `409 AI_0010` Recovery**: Clicking an option pill passes `expectedInteractionId` to `answer(value, false, expectedInteractionId)` and runs `confirmDiscard({ includeComposerDraft: false })`, checking `proposalDirty` without wiping an unrelated composer draft/file/skill. Ordinary messages omit `selection` so the backend transaction supersedes any pending clarification or confirmation (`status: "cancelled"`) without granting approval. Stale bound answers hitting `409 AI_0010` clear `replyToInteractionId`, reject no-op/optimistic state without auto-resending as ordinary chat, refresh authoritative conversation state, preserve the draft, and announce `questionChangedKeepDraft`. Once accepted or superseded, clarification interactions collapse to a compact disclosure summary (`ClarificationSummary`).

## Embedded A2UI Simplification (Milestone A4)

- **Flat Single-Surface Framing (`presentationComponents.tsx`, `index.css`)**: Embedded A2UI surfaces (`urn:orbit:a2ui:composition:v1`, `interactive:v1`, `interactive:v2`, `workspace:v1`, `task-proposals:v1`) render as flat, single-surface chat groups without decorative outer glass shells, gradient glass button treatments, nested scrollbars (`overflow-y-auto`), or nested card-in-card wrappers.
- **Compact Task Proposals (`TaskProposalCompactList.tsx`, `TaskProposalItemFields.tsx`, `TaskList.tsx`)**: Proposals render as an ordered list keyed by `item.id` with full wrapping titles, compact metadata (priority, category, project, schedule), visible row alerts, validation count pill (`jumpToFirstInvalid` expanding and focusing the invalid field/alert), an inline `Details` / `Chi tiết` disclosure per item for all 7 editable fields (`>= 44×44px`), and a single consolidated outcome summary + `Original details` disclosure once created or cancelled. The previous slide deck carousel and `Edit task` modal/drawer triggers are retired (`TaskProposalSlideCard.tsx` removed).
- **Ordered Workspace Previews (`WorkspaceSurfaceMessage.tsx`)**: `urn:orbit:a2ui:workspace:v1` previews render ordered command groups keyed by `command.key` with visible operation labels, server-owned target names / `$ref` links, inline `Details` editors, a single footer (`Cancel` / `Apply changes`), and a collapsed `Original details` disclosure on terminal states while preserving `frozen`/`partial` request-ID retry and query invalidation.
- **Quiet Task Actions & Edit Forms (`interactiveComponents.tsx`, `InteractiveSurfaceMessage.tsx`, `formComponents.tsx`, `FormSurfaceMessage.tsx`)**: Action buttons, form inputs, recovery controls, and conflict prompts enforce `>= 44×44px` hit areas, `aria-describedby` unavailable/validation hints, and quiet border/surface tokens while keeping existing progressive `surface.updated` identity keys, focus preservation, and in-flight source-turn locks intact.
