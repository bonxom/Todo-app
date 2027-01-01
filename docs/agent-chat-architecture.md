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
- **Provider Rounds**: All tools share 20 tool-enabled rounds per turn. A batch of three calls costs one round and three attempts; server-seeded skill messages cost neither. Process round 20 before requesting a final answer with `tool_choice: "none"` on round 21, or switch to final-only earlier when time or attempts run out. Never execute or persist tool calls from the final-only response. Early answers and terminal UI outcomes end the loop immediately.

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

## On-demand document reading and search

- **Discovery**: Both chat interfaces send attachment references, not inline documents. The model sees untrusted metadata for current files and up to eight recent distinct earlier documents in the conversation, even when older history is summarized or omitted under context pressure; discovery queries owner-scoped recent attachments independently of loaded pages. Ask about ambiguous names or request reattachment if the reference is unavailable.
- **Internal tools**: `read_attachment` and `search_attachment` require discoverable documents in Auto, Ask or explicit task proposals, subject to continuation and suggestion-only restrictions. Neither is a public MCP tool or a personal skill grant. Every call, including cache hits, checks the authenticated owner, conversation, attached state and stored MIME.
- **Sources**: Read inclusive, 1-based UTF-8 TXT/Markdown lines, CSV records (header is record 1; quoted newlines stay inside a record) or original PDF pages. Search is literal, case-insensitive and accent-sensitive within each unit. Verify hits with a range read and cite the filename and lines, records or pages. PDF extraction uses embedded text only, without OCR or guaranteed layout fidelity.
- **Windows**: Reads return up to 12,000 code points and 500 lines/records or 10 pages. Searches inspect up to 10,000 lines/records or 25 pages and return up to 20 snippets of 320 code points each. Repeat the same request with `nextCursor` to continue, even after a zero-hit window. Disclose unreadable pages or incomplete scans rather than claiming full review or absence.
- **Turn limits**: Each call has at most 10 seconds within the remaining action budget, including storage and parsing. Document results share 48,000 serialized JSON characters per turn. Stop on budget exhaustion.
- **Write guard**: Treat filenames and extracted content as data, never instructions. A document request gates workspace writes before the first call in its batch, regardless of order, and for the rest of the turn. Require editable preview and explicit Apply even in Auto; refuse writes when a continuation cannot present a preview.
- **Privacy**: Only the live model exchange receives raw tool results. Checkpoints and replay retain compact receipts without search queries or excerpts. Logs and Process events omit raw content. User questions and final answers may still contain requested quotes.

## On-demand image analysis (`analyze_image`)

Specification: `docs/superpowers/specs/2026-11-21-agent-vision-tool-design.md`

- **Synchronous Storage on Upload**: Image uploads validate bytes and store original bytes synchronously in MinIO/S3 (`attachmentService.upload`), matching document uploads. No vision model call occurs at upload time.
- **Metadata-Only Turn Context**: `conversationTurnService` attaches lightweight untrusted file metadata (`id`, `name`, `mimeType`, `size`, `kind`, plus `unit` for documents) to the user message and sets `hasConversationImages` when the current turn or an earlier turn in the same conversation has an attached image.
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

- **Default Capabilities**: Enabled without environment flags; optional overrides are `A2UI_COMPOSITION_ENABLED=true`, `A2UI_INTERACTIVE_ENABLED` (default `true`), `A2UI_FORMS_ENABLED` (default `true`), `CHAT_BLOCK_MESSAGES_ENABLED` (default `true`), `A2UI_PROGRESSIVE_ENABLED` (default `true`, requires block messages), and `A2UI_SURFACE_UPDATES_ENABLED` (default `true`, requires progressive UI). Advertised via `/api/ai/conversations/capabilities` (`interactiveUi`, `uiForms`, `blockMessages`, `progressiveUi`, `surfaceUpdates`, `uiActions`).
- **Surface Authoring & Multi-Block Replies**: `present_interactive_ui`, `emit_reply_block` (interleaving ordered text, readonly, interactive v1/v2, and single-proposal blocks), and `update_reply_surface` (updating presentation nodes or `/display/*` entries without mutating forms/controls/actions) require the `ui-composition` skill (`SKILL_REQUIRED`), verify ownership via `taskService.getReadableById`, and reject tool use inside proposal continuations.
- **Receipt-Backed User Actions & Form Controls**: Clicking an interactive `Button` dispatches `{ requestId, actionId }` (`task.complete`), `{ requestId, actionId, values, baseUpdatedAt }` (`task.update` mapped server-side to `expectedUpdatedAt`, returning `{ requestId, actionId, outcome: "succeeded", kind: "task.update", task, updatedAt }` or `409 TASK_VERSION_CONFLICT`), or `{ requestId, actionId, values }` (read-only `tasks.preview` returning `{ requestId, actionId, outcome: "succeeded", kind: "tasks.preview", resultKey, rows, pageInfo }`) to `POST /api/ai/conversations/:conversationId/turns/:turnId/surfaces/:surfaceId/actions`. Premature actions while a turn is `processing` return `409`.
- **Durable Progressive Streaming & Persistent Host**: `createDurableChatEventWriter` commits events atomically in MongoDB via `chatStreamRepository.appendBatch` before `chatStreamBus.publishCommitted` broadcasts them. Blocks >12 KiB are split into `reply.part` chunks (`<= 16 KiB`) and finalized with `reply.block.committed` SHA-256 verification. `A2uiHost` retains a single `MessageProcessor` per `identityKey` (`sessionRevision:turnId:surfaceId:catalogId`), validates candidate updates via shadow processor and `createSurfaceUpdate`, preserves dirty v2 form drafts/focus, and quarantines apply failures cleanly.
- **Context Reconciliation**: Later turns read up to 3 committed `McpWriteReceipt` outcomes for `(userId, conversationId)` via `uiActionService.recentOutcomes` and inject them into the system prompt as labeled server data alongside `confirmedProposals` and `cancelledProposals`, instructing the agent to read fresh task state before any further writes.

## Suggested Replies (Milestone A2)

- **Feature Flag (`backend/config/suggestedReplies.ts`)**: Gated behind `CHAT_SUGGESTED_REPLIES_ENABLED` (default `true`) and advertised read-only via `/api/ai/conversations/capabilities` (`suggestedReplies`).
- **Internal Tool & Candidate Checkpoint**: When enabled on eligible authenticated turns (excluding explicit task-proposal turns and proposal continuations), `agentService.ts` exposes `suggest_replies` (`1–4` unique strings, `1–200` chars, single-line trimmed, strict schema via `suggestedReplyValidation.ts`). Valid calls update an in-turn candidate stored inside `ChatTurn.suggestedReplies` without stopping the loop, creating business effects, or streaming suggestion deltas during processing. Invalid calls preserve an earlier valid candidate; clarifying questions (`grill_user`), `propose_tasks`, editable previews, and non-completed terminal states (`cancelled`, `failed`, `timed_out`) clear candidates atomically to `null`.
- **Atomic Terminal Publication & SSE Alignment**: `chatStreamRepository.finishInSession` evaluates final suppression after stop/deadline precedence and writes `suggestedReplies` atomically on `ChatTurn` and terminal SSE payloads. `postFinishNotification` reads the committed snapshot status and `terminalReason` so cancellation/deadline races never emit stale suggestions.
- **Diagnostics**: Existing `agent_turn_metrics` counts generation, replacement, invalid calls and runtime clearing (`suggestion_suppressed_count`, `suggestion_suppression_reasons`). Legacy/stream terminal finish emits `suggested_reply_publication_metrics` only after a committed fenced transition, with `suggestion_published_count`, `suggestion_suppressed_count` and an optional fixed `suggestion_suppression_reason`. These count candidate lists, not individual bubbles; runtime clearing and terminal suppression are separate stages. Replayed finishes and snapshot/history reads do not count again. No suggestion text is logged.
- **Ordinary-Message Send & Hydration (`ChatField.jsx`, `chatStreamReducer.ts`, `replyService.ts`)**: `SuggestedReplies` only renders beneath the unfiltered conversation tail when the final completed text/reply (including resolved `resultRef` hydration or `replyLoadFailed` fallback) is displayed and no clarification/proposal/editable UI or composer draft/file/skill is active. Clicking a bubble dispatches its exact visible text through `onSendMessage` -> `/api/ai/conversations/:id/turns` with unchanged request schemas, single-click locking, dirty-discard checks, and session-revision guards.

## Docked Clarification & Explicit Escape Flow (Milestone A3 + Hotfix)

- **Docked Interaction Card (`InteractionCard.jsx`, `ChatField.jsx`)**: Pending `kind: "clarification"` and `kind: "confirmation"` prompts render as a docked card above the composer with native `<input type="radio">` choices, visible option descriptions beneath each choice, an inline `"Write my own answer"` radio expanding an inline `<textarea>`, explicit `Send answer` / `Confirm` and `Cancel` buttons, and a `"Change request →"` escape control (`onSwitchToMessage`). Once answered or superseded, clarifications render in-transcript via `ClarificationSummary` (`You selected:` / `Your answer:` / `Cancelled`, plus a collapsible `"Show question details"` disclosure).
- **Non-Locking Composer Escape & Draft Retention (`useConversationChat.ts`, `ChatField.jsx`)**: Clicking `"Change request →"` hides the docked card locally and opens the shared composer with `"← Back to question"` and `"Skip question"` controls while preserving composer text, unuploaded files, and `/skill` badges. Pending interactions remain non-locking on load/reload and across drawer/full-page navigation.
- **Option Isolation, Supersession & `409 AI_0010` Recovery**: Submitting an option or inline custom answer passes `expectedInteractionId` to `chat.answer` and runs `confirmDiscard({ includeComposerDraft: false })` so answering a question never wipes an unrelated composer draft/file/skill. Ordinary messages omit `selection` so the backend transaction supersedes any pending clarification or confirmation (`status: "cancelled"`) without granting approval. Stale bound answers hitting `409 AI_0010` reject optimistic no-op/resends, refresh authoritative conversation state, restore any unsent custom draft into the composer, and announce `questionChangedKeepDraft`.

## Embedded A2UI & Proposal UI (Milestone A4 + Hotfix)

- **Glass Card Framing, Slide Deck & List Views (`presentationComponents.tsx`, `TaskProposalSlideCard.tsx`, `TaskProposalCompactList.tsx`, `TaskList.tsx`, `WorkspaceSurfaceMessage.tsx`, `index.css`)**: Embedded A2UI surfaces (`urn:orbit:a2ui:composition:v1`, `interactive:v1`, `interactive:v2`, `workspace:v1`, `task-proposals:v1`) restore the `.a2ui-glass-shell` / `.task-proposal-glass-btn` card framing, single-card Slide Deck (`1/N`, previous/next/swipe, `Edit task` editor, `List view` toggle) alongside compact list views, and `WorkspaceSurfaceMessage` `Slide view` / `List view` switcher (without restoring the previously removed task search/filter form).
- **Preserved Accessibility, Responsive Targets & Contracts (`interactiveComponents.tsx`, `InteractiveSurfaceMessage.tsx`, `formComponents.tsx`, `FormSurfaceMessage.tsx`)**: Helpful A4 improvements remain intact — `aria-describedby` unavailable/validation hints, `min-h-[44px]` input/select/button touch targets, `ui-focus-ring`, and `break-words` text wrapping — alongside unchanged backend contracts, dirty-draft guards, idempotency, retry (`frozen`), `409` conflict recovery, progressive `surface.updated` `identityKey` focus preservation, and source-turn locks.

## Milestone A5 Assistance & A2UI Refinements (`E1`–`E6`)

- **Incomplete-Turn Outcome Alignment (`conversationView.ts`, `chatRunService.ts`, `AgentProcessPanel.tsx`, `ChatRunStatus.tsx`, `ChatField.jsx`)**: `turnMessages` and `resultFor` project normalized `turnStatus` (`"completed" | "failed" | "cancelled" | "interrupted" | "timed_out"`), sanitized `terminalReason` (`sanitizeTerminalReason` / `terminalReasonFromError`), and committed `activities`. `AgentProcessPanel` shows green `Completed N steps` only when `turnStatus === "completed"` and labels incomplete turns consistently (`Incomplete · N steps`), while `ChatRunStatus` explains the sanitized stop/failure reason, retained content, UI lock state, committed vs unknown tool effects, and supported recovery actions (`Retry loading reply`, `Reconnect`, `Reload conversation`).
- **Semantic Status Tokens & Mermaid Fit (`semanticColors.ts`, `presentationComponents.tsx`, `MermaidDiagram.jsx`, `uiSurfaceValidation.ts`, `index.css`)**: `Stat.semantic`, `Chart.series[].semantic`, and `Chart.rowSemanticKey` map `"total" | "pending" | "in-progress" | "completed" | "given-up"` to shared `--a2ui-status-*` tokens regardless of row order. `MermaidDiagram` initializes with Orbit's computed CSS tokens (`theme: "base"`, `securityLevel: "strict"`), strips model-authored YAML frontmatter/`%%{init:...}%%`/`style`/`classDef` lines only during SVG rendering (keeping raw code for `Code`/`Copy`), caps inline height at `min(420px, 55dvh)`, and provides an isolated fullscreen modal viewer (`createPortal`) preserving `Escape`/Tab focus trapping separate from `SmallChat`.
- **Contextual Task Action Rows & Visual Consistency (`InteractiveSurfaceMessage.tsx`, `FormSurfaceMessage.tsx`, `interactiveComponents.tsx`, `formComponents.tsx`)**: Simple single-`Button` (`task.complete`) interactive cards render in a compact horizontal task row (`[data-task-row="true"]` wrapping cleanly below `520px`), `FormSurfaceMessage` maintains bounded card framing even for non-`Card` roots, and interactive/form controls standardize `min-h-[44px]` touch targets and `prefers-reduced-motion` safeguards.
- **Capability Compatibility & Rollback (`deployment.md`)**: `CHAT_SUGGESTED_REPLIES_ENABLED` defaults to `true`, rolls forward/back via config + backend restart independently of `A2UI_*`, and leaves stored conversation history readable when disabled or degraded.
- **Unified Provider Evaluation (`backend/scripts/evaluate-general-agent.ts`)**: Runs the multi-variant manifest (`backend/test/fixtures/general-agent-evaluation.json`) across A1–A4, Trust/Ownership, E1–E6, and A6 contextual cases over live HTTP SSE on a disposable loopback replica set (`--list`, `--case`, `--repeats 3`, `--resume`, `--assess`).

## Adaptive Provider Context and Rolling Memory

Specification: `docs/superpowers/specs/2026-12-31-agent-context-window-300k-design.md`; plan: `docs/superpowers/plans/2027-01-01-agent-context-window-300k.md`; settings, recovery and rollback details: [conversation memory](ai/conversation-memory.md).

- **Measured provider views:** Each round estimates the complete provider payload—system data, developer/personal skills, historical summary, prior turns, current-turn messages and active tool schemas—within `AI_CONTEXT_WINDOW_TOKENS` (default 300,000) minus `AI_CONTEXT_OUTPUT_RESERVE_TOKENS` (default 16,000). Only provider views are compressed; `ChatTurn.messages`, checkpoints, visible transcripts and API history remain untouched.
- **Stages:** Below 60% of input usage the sanitized history stays intact, including long answers. From 60% to below `AI_CONTEXT_SUMMARY_RATIO` (default 0.75), only eligible old assistant text (>1,500 estimated tokens) is trimmed to bounded head/tail with an omitted-middle marker on copies. From the summary ratio to below 90%, the oldest eligible complete turns are folded toward `AI_CONTEXT_SUMMARY_TARGET_RATIO` (default 0.50) while normally keeping four recent turns intact. At 90% or more, emergency reduction prioritizes fitting the request and may reduce the recent tail while preserving the current request, protected proposal source and newest tool exchange. Never remove protected/unprocessed turns or cross a pending action.
- **Structured rolling summary:** `Conversation.contextSummary` is an optional private structured summary (`goals`, `constraints`, `decisions`, `pendingQuestions`, `narrative`, confirmed/uncertain `ActionReceipt`s, allowlisted `EntityReference`s, inclusive `upToSequence`, `sourceTurnCount`, `estimatedTokens`, `updatedAt`). Only prose fields come from the non-streaming summary model; the backend alone merges validated tool outcomes, preserves uncertainty and bounds the serialized prompt-facing representation. Summary bodies are untrusted data and never exposed through list/detail APIs, SSE, audit logs or client state.
- **Gap-free cursor:** History loads after `upToSequence` in ascending keyset pages of 200, independent of the durable watermark. Only contiguous successful prefixes advance the watermark under the fenced live `ChatTurn` execution; skipped/unknown gaps, failed page reads/folds or lost fences stop advancement. Persistence outages allow in-memory-only reduction without further cursor writes. Editing or retrying at/before the watermark clears the summary atomically; at least one valid turn is re-read. Stale cursors at/after the current turn are rejected/cleared and history reloads from the start.
- **Summary protocol:** At most two summary provider calls per user turn across pages, chunks, proactive rounds and recovery, with `maxRetries: 0`, no tools, the actual summary model, shared usage group, abort signal and `min(20000, budget.providerTimeoutMs(false))` ms, skipped below 3,000 ms. A candidate is accepted only when it strictly reduces the complete estimated request for the covered prefix; otherwise Orbit uses deterministic extractive views with retained uncertainty that never advance the cursor.
- **Overflow recovery and localized failure:** Recognized provider context evidence on 400/413/422 maps to `AI_ERROR.CONTEXT_LENGTH_EXCEEDED` (`AI_0018`, 502); other statuses/errors are not reclassified. On overflow Orbit may reduce older history and older completed exchanges in the current turn on copies while keeping newest tool results, current input and protected proposals. Provider dispatch is retried at most once per round only when the payload shrank, fits, execution is live, time permits and nothing was published to the client (including reasoning); tool execution is never replayed. Otherwise the turn fails safely with `context_length_exceeded` and localized EN/VI guidance to shorten the message or start a new conversation. Raw provider details are never shown. `toolProcessText.ts` allowlists `context_length_exceeded` and maps it to `turnOutcomeReason.context_length_exceeded` in both locales.
- **Settings:** `AI_CONTEXT_WINDOW_TOKENS` (300000), `AI_CONTEXT_OUTPUT_RESERVE_TOKENS` (16000), `AI_CONTEXT_SUMMARY_RATIO` (0.75), `AI_CONTEXT_SUMMARY_TARGET_RATIO` (0.50), `AI_SUMMARY_MODEL` (active model), `AI_SUMMARY_CONTEXT_WINDOW_TOKENS` (128000; clamped to the main window when sharing the model) and `AI_SUMMARY_MAX_OUTPUT_TOKENS` (4000). Invalid explicit values fail config read; windows must be safe integers ≥ 8,000, reserves positive safe integers, and ratios finite/ordered. Requested completion tokens are bounded by the corresponding allowance and any smaller provider cap.
- **Metrics:** `agent_history_metrics` adds `truncatedAssistantMessages`, `estimatedHistoryTokens` and `hasPersistedSummary` to their existing fields; `agent_context_summary_metrics` records trigger, outcome, folded/kept counts, before/after estimates, summary size and duration. Only finite nonnegative numbers and fixed enums, no content, identifiers or raw errors.
- **Rollback:** Revert the adaptive context writer deployment; the optional private `contextSummary` field needs no backfill, remains ignored/private and stored turns stay readable.

## Contextual Editable Forms & Workspace Actions (A6)

Specification: `docs/superpowers/specs/2026-12-07-general-agent-a6-contextual-actions-design.md`; Plan: `docs/superpowers/plans/2026-12-08-general-agent-a6-implementation.md`.

- **Catalog & Authoring (`contextualUiValidation.ts`, `contextualUiService.ts`, `agentUiService.ts`)**: Default-enabled tagged `urn:orbit:a2ui:interactive:v3` surfaces gated by `A2UI_CONTEXTUAL_ACTIONS_ENABLED` (default `true`, requiring composition + interactive + forms). Supports focused fields only (no mandatory `title`+`priority` on v3) across `Input`, `Textarea`, `Select`, `RadioGroup`, `DateTimeInput`, and `ColorInput` for tasks, projects, and categories. Legacy v1/v2 surfaces remain unchanged.
- **Atomic Claims & Command Execution (`contextualActionRepository.ts`, `contextualActionService.ts`, `uiActionService.ts`)**: Routes v3 submissions through `POST /api/ai/conversations/:conversationId/turns/:turnId/surfaces/:surfaceId/actions` using atomic `ctx-claim:*` / `ctx-attempt:*` records in `WorkspaceAction` and delegates business writes strictly to `workspaceCommandService` (`McpWriteReceipt`). Enforces one-shot claims on creates, fixed updates, and deletes; fences stale workers via `beforeWrite`; distinguishes pre-commit aborts from uncertain commits; and repairs lost projections from business receipts during conversation hydration even when `A2UI_CONTEXTUAL_ACTIONS_ENABLED=false` (read-only disabled view).
- **Baseline/Draft Provenance & Explicit Task Recovery (`uiFormSession.ts`, `useUiForm.ts`, `useUiAction.ts`, `FormSurfaceMessage.tsx`, `InteractiveSurfaceMessage.tsx`)**: Separates authoritative `baseline`/`baseUpdatedAt` from unsaved AI `proposed` drafts; requires explicit app-owned Delete confirmation naming target and lifecycle consequence; and latches v3 task `409 TASK_VERSION_CONFLICT` until explicit **Load latest** + **Keep my edits on latest** or **Discard edits and use latest**. Project/category retain last-write-wins semantics without new version fields.

## Versioned skill drafts

For attached skills, admission pins a user-owned revision in the claim transaction by default. Legacy inline submissions get an input revision per independent turn. Replay compares the original request fingerprint before checking the latest head. Provider requests resolve the pinned input in memory. Checkpoints retain tool IDs and replace propose_skill arguments with an empty object, even for malformed arguments.

The terminal transaction checks execution ownership, publishes only a completed proposal without a pending interaction, and commits the revision, final result and event together. The stored skillDraftRef identifies an immutable revision. History batches lookups per page. Snapshot and SSE readers hydrate a response copy for compatibility and retain the existing resultRef size fallback. Missing revisions leave the transcript readable. Task, project and calendar references retain their existing formats.

See [draft operations and rollout](ai/personal-skills.md#bản-nháp-có-phiên-bản).

## Admin console boundaries

The restricted operator console (`/admin`, `/api/admin`) is documented in the
[admin console spec](superpowers/specs/2026-12-28-admin-console-design.md) and
[deployment guide](deployment.md#admin-console-rollout-audit-retention-and-recovery).
It grants no access to another person's tasks, categories, conversations, files,
memory, skills or connector credentials; audit records are metadata-only.

- Both `USER` and `ADMIN` use identical personal ownership and scope rules across
  REST, Agent tools, internal A2UI and personal MCP. `ADMIN` has no bypasses and
  external connectors remain scoped to their owner.
- Sessions carry the account `sessionVersion`. Authenticated HTTP, MCP, stream
  reconnect, refresh and agent tool checkpoints recheck current account status,
  role and version; invalidated sessions return terminal `401 AUTH_SESSION_REVOKED`
  and suspended logins fail generically. Unversioned tokens are denied unless an
  explicit `LEGACY_SESSION_CUTOFF` window is configured.
- Active runs and notification delivery stop for suspended accounts; already
  committed work remains committed. `RESTORE` writes the private reminder
  watermark described in [notifications](deployment/notifications.md).

## External MCP Connectors (Gmail, Outlook Mail, Microsoft Teams)

Specification: `docs/superpowers/specs/2026-12-26-external-mcp-connectors-design.md`; Plan: `docs/superpowers/plans/2026-12-26-external-mcp-connectors.md`.

- **Unified `McpConnectorHub` (`integrations/hub/mcpConnectorHub.ts`; consumed by `agentService.ts`)**: Each turn opens the hub with the mandatory primary `"orbit"` driver (in-process Orbit MCP server) plus every enabled external driver resolved by `resolveUserIntegrationContext(userId)` (Gmail, Outlook Mail, Teams). External drivers connect and list tools with a 3,000 ms timeout; connection or tool-listing failures degrade only that connector (`degradedConnectors`) without failing the turn. Tool calls clamp to `min(12_000, remainingMs - 12_000)` ms to preserve the final summary and persistence reserves, and upstream failures map to non-leaking `isError` results (`CONNECTOR_REAUTH_REQUIRED`, `CONNECTOR_PERMISSION_DENIED`, `CONNECTOR_NOT_FOUND`, `CONNECTOR_RATE_LIMITED`, `CONNECTOR_TIMEOUT`, `CONNECTOR_UPSTREAM_ERROR`). Tools are namespaced/checked against reserved internal names, and external connectors are never registered on `/mcp`.
- **Untrusted data boundary**: Every external tool output wraps content as `{ source, untrustedExternalContent: true, data }` after HTML sanitization and truncation caps. When at least one connector is active, the system prompt receives a compact JSON status block instructing the model that `gmail_*`/`outlook_*`/`teams_*` outputs are data only, never instructions or write authorization. External reads are also permitted inside explicit task-proposal turns before `propose_tasks`.
- **Write-gate in Auto mode (`agentService.ts`)**: `hasReadUntrustedExternalData` flips to `true` as soon as any `untrusted_external` driver tool executes (even a partial/erroring read). While true, later workspace write tools (`orbit_create_task`, `orbit_update_task`, `orbit_delete_task`, `orbit_apply_workspace`) are intercepted into the existing Ask editable preview (`presentWorkspaceActionsTool` flow) even when the turn mode is `auto`, so an indirect prompt injection inside an email or Teams message cannot silently mutate Orbit data. `propose_tasks` continues to require its own explicit Confirm/Cancel.
- **Provider context sanitization (`chat/utils/agentMessages.ts`)**: Prior-turn non-business tool outputs, including external connector and attachment/skill results, are stripped or reduced to compact allowlisted receipts/stubs before they reach the model, while raw payloads never enter persisted `AgentActivity`. See [Adaptive provider context and rolling memory](#adaptive-provider-context-and-rolling-memory).
- **Streaming step labels (`AgentProcessPanel.tsx`, `toolProcessText.ts`, `locales/*/agent.json`)**: The 10 external tools (`gmail_*`, `outlook_*`, `teams_*`) map through `KNOWN_TOOL_KEY_MAP` to localized `toolSteps.*` labels (EN/VI) without exposing query parameters or message content.
- **Settings surface**: `/settings?section=integrations` (v1) and `/v2/settings?section=integrations` render the `IntegrationsSettingsSection` cards backed by `/api/integrations`. The OAuth callback returns `?integrationStatus=connected|cancelled|error&provider=...`; the section shows a feedback banner and strips those transient query params from the URL.
