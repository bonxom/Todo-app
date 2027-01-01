# Conversation memory — internal Orbit chat

Orbit persists chat and reuses context within a conversation. It has no vector store or long-term preference memory.

## Storage and request flow

- `Conversation`: UUID, authenticated user ID, title, sequence and active turn deadline.
- `ChatTurn`: one user request plus assistant/tool messages, final response, status and request UUID. Keeping a turn together makes checkpointing and loading complete tool exchanges simpler than separate documents for each message.
- Conversations belong to the authenticated account. All read, create-ID reuse and send paths enforce ownership; callers cannot provide another user ID.
- Each app reload starts a fresh chat session without loading previous conversations. There is no New conversation button. A conversation is persisted only on the first message; creation retries reuse the same UUID to avoid duplicate empty records. Closing/reopening or resizing the chat retains the current session. Switching Chat/Tasks keeps each mode's history separate; the legacy task-generator mode remains local, not part of agent memory.
- HTTP chat requires `conversationId`, `requestId` and `userInput`. The client generates UUIDs; retries reuse the request UUID. Deploy both frontend and backend for this contract.

## API

- `POST /api/ai/conversations` with `{ conversationId }`: create, or retrieve an existing ID owned by the caller.
- `GET /api/ai/conversations/latest`: latest conversation or null (not used by the current chat UI).
- `GET /api/ai/conversations/:conversationId?before=N`: up to 50 turns, visible user/assistant messages only, older-page cursor and any pending turn. Tool arguments/results are not exposed by this UI endpoint.
- `POST /api/ai/chat-mcp`: process a turn and return the existing string `data` plus conversation/request IDs and completed/failed status.

## Retry and failure behavior

A MongoDB transaction atomically claims the conversation and inserts a deterministic per-user request receipt. There is only one active turn per conversation. Duplicate completed requests return the saved response; concurrent requests return 409. Reusing an ID with a different conversation/text returns 409.

Assistant tool-call messages are checkpointed before executing tools, and results afterward. On a model failure, already committed tool effects and saved results remain; the turn is marked failed and returns an interruption message. Retrying a failed or expired turn never re-executes it. The UI preserves the request ID after an uncertain HTTP error and provides **Check reply / Retry**. Validation failures allow reloading/correcting the message.

A turn has a five-minute execution deadline, checked at each checkpoint before model/tool work. Provider calls have a 45-second timeout without automatic provider retry. A dead worker cannot permanently block the conversation: a new request can claim it after the deadline. Expired processing turns display an interruption message. A tool already in progress at the deadline may still complete; missing tool results are represented as uncertain in subsequent model context, never assumed safe to repeat. This is not a resumable background job system.

## Adaptive context and rolling memory

Orbit measures the **complete provider request each round**—system data, active skills, historical summary, prior history, current-turn messages and active tool schemas—and adapts only what is sent to the model. Stored turns, visible transcripts and API history are never rewritten. The configured window is not proof of provider capability; configure it at or below the model's real limit.

The design supersedes the former 20-turn, 60,000/48,000 UTF-16 limits in [history compaction](../specs/2026-12-31-agent-context-window-300k-design.md). Privacy sanitation, tool-call/result pairing, receipt compaction, uncertainty retention and extractive fallback are retained.

- **Settings:** `AI_CONTEXT_WINDOW_TOKENS` (default `300000`), `AI_CONTEXT_OUTPUT_RESERVE_TOKENS` (default `16000`, strictly below the window), `AI_CONTEXT_SUMMARY_RATIO` (default `0.75`, strictly between `0.60` and `0.90`), `AI_CONTEXT_SUMMARY_TARGET_RATIO` (default `0.50`, strictly between `0` and `0.60`), `AI_SUMMARY_MODEL` (default active model), `AI_SUMMARY_CONTEXT_WINDOW_TOKENS` (default `128000`; clamped to the main window when using the same model) and `AI_SUMMARY_MAX_OUTPUT_TOKENS` (default `4000`, positive and strictly below the effective summary window). Invalid explicit values are rejected at config read. Windows are safe integers ≥ 8,000; allowances are positive safe integers. For smaller deployments configure the windows and reserves together. The main input budget is `window − outputReserve`; each cutoff is `floor(input × ratio)`. Estimates use UTF-8 JSON serialized bytes divided by 3.5 (rounded once), and final text tokens use the same heuristic.
- **Adaptive provider views:** Sanitized history stays full below 60% of the input budget, including long answers. From the summary ratio to below 90%, older assistant text strictly above 1,500 estimated tokens may be trimmed (≤700 head bytes, ≤3,500 tail bytes, with a localized omitted-middle marker) while keeping the newest four turns intact in normal mode. From 60% to below the summary ratio only eligible old assistant trimming applies. At 90% or more, emergency reduction prioritizes fitting the request and may reduce the recent tail, while never removing the current request, protected proposal source or newest tool exchange. Non-text parts, role, ordering and tool calls are preserved; trimming works on copies, is Unicode-safe and never re-expands within a round.
- **Rolling summary:** For high pressure, Orbit folds the oldest eligible complete turns into a structured `Conversation.contextSummary` (`goals`, `constraints`, `decisions`, `pendingQuestions`, `narrative`, confirmed/uncertain `ActionReceipt`s and allowlisted `EntityReference`s). Only the five prose fields come from the model; the backend alone merges validated tool outcomes, preserves uncertainty and enforces strict JSON/schema/output bounds. At most **two** non-streaming summary provider calls occur per user turn across pages, chunks, proactive rounds and recovery, within the remaining budget with no tools and no automatic retries. A fold is accepted only if it strictly reduces the complete estimated request for the covered prefix. Summary bodies never enter conversation list/detail responses, SSE, audit logs or client state.
- **Gap-free history:** History is read after `upToSequence` in ascending keyset pages of **200**, independent of the durable cursor. Only successful contiguous prefixes advance the watermark; skipped or unread rows are never covered, and a failed page/fold freezes advancement before the first uncovered turn. Cursor saves compare-and-set the exact previous watermark under the live turn/owner/conversation execution fence; cancellation or a lost fence stops execution, while a persistence outage allows an in-memory-only reduction without further writes. Editing or retrying at or before the watermark clears the summary atomically; otherwise it is retained. A stale cursor at or beyond the current turn is rejected and cleared before reloading from the start.
- **Tool receipts and privacy:** Individual tool results stay bounded; prior tool calls and results remain paired, and protected document contents, skill instructions, external connector payloads, reasoning and bulky raw payloads are stripped or reduced to allowlisted metadata stubs. Missing or interrupted results remain uncertain, never permission to retry. History and summaries grant no authority: read current data before changing a task.
- **Deterministic fallback:** On timeout, invalid output, insufficient budget or no gain, Orbit uses extractive `[Earlier request]` / `[Earlier answer]` views with explicit uncertainty and may temporarily omit whole unprotected older turns. These lossy views never advance the persisted cursor. Extracts contain no hidden reasoning or tool traces and never replace stored or visible history.
- **Proposal continuation:** The explicitly resolved continuation source is loaded by owner and conversation even outside loaded pages, included once and protected as `preserveNewest` before pressure is applied. It is never trimmed, summarized or dropped.
- **Overflow recovery:** Only provider 400/413/422 responses with explicit context-length evidence map to `AI_ERROR.CONTEXT_LENGTH_EXCEEDED` (`AI_0018`, 502). Auth, billing, permission, 429, 5xx, timeout, network, unsupported streaming and generic size errors are not reclassified. On overflow Orbit may reduce earlier history and older completed exchanges in the current turn on copies, preserving the newest exchange, current input and protected proposal. It retries provider dispatch once per round only if the payload shrank, fits, execution remains live, time permits and no client-visible content (including reasoning) was published; tool execution is never replayed. Otherwise the turn fails safely with `context_length_exceeded` and localized EN/VI guidance to shorten the message or start another conversation, or keeps cancellation semantics when aborted. Provider error details never reach the client.

Each history preparation, including edits and continuations, emits `agent_history_metrics` with numeric fields only (`inputTurns`, `includedTurns`, `summarizedTurns`, `droppedTurns`, `inputChars`, `outputChars`, `truncatedAssistantMessages`, `estimatedHistoryTokens`, `hasPersistedSummary`). Each summary attempt emits `agent_context_summary_metrics` with trigger, outcome, folded/kept counts, before/after token estimates, summary size and duration; no content, identifiers or raw errors are logged.

A new conversation starts with no old context. Session changes remount the chat and ignore late responses from the previous account. No historical chats from the earlier in-browser-only implementation can be recovered after they were lost.

## Deployment and validation

Uses the same replica-set/Atlas MongoDB transaction requirement as MCP writes. Keep `MCP_ENABLED=false` on Vercel; this chat uses in-memory MCP.

### Recovery and rollback

If adaptive persistence fails mid-turn, the live turn can continue using in-memory-only reductions and stops advancing the durable cursor. A lost or expired execution fence, cancellation or stale cursor stops that execution; the next turn reloads from the last safely persisted cursor or from the beginning.

The adaptive writer writes only the optional private `Conversation.contextSummary` field; no backfill or schema migration is required. Roll back by reverting the adaptive context/summary deployment; existing `contextSummary` values are ignored, remain excluded from list/detail/SSE responses and require no cleanup, and stored turns and visible history are unaffected. The feature's environment settings are simply unused by the reverted code.

Backend: 171 tests passed including real HTTP/auth/MCP and a disposable MongoDB replica set, with a mocked LLM. Scenarios cover remembered task IDs, restored history, cross-account denial, concurrent/repeated requests, provider failure after a committed tool, expired claims, pagination and new-conversation isolation.

Frontend: focused chat/API mutation tests passed, including reload, mode switching, request-ID reuse and ignoring old-account responses. TypeScript and targeted lint passed. The full frontend suite has an unrelated existing failure in `CalendarTaskDetailCard.test.jsx` (ordering of description/status); it also fails when run alone. No live LLM or Vercel smoke test was run.
