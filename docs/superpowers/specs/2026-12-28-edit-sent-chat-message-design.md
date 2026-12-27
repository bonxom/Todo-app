# Edit Sent Chat Message (Truncate & Resend — Option E-B)

## Goal

Allow users to edit the text of any previously sent normal user message in Orbit chat, atomically truncating that turn and all subsequent turns from the conversation history while preserving the edited message's existing attachments, and immediately streaming a new assistant response.

## Scope & Expected Behavior

### 1. Backend API & Persistence (`backend/src/modules/chat/`)
- **Endpoint:** `POST /api/ai/conversations/:conversationId/turns/:turnId/edit`
  - Auth: `protect` middleware; ownership verified on `(userId, conversationId, turnId)`.
  - Params validation: `chatTurnParamsSchema` (`conversationId: uuid`, `turnId: string min(1)`).
  - Body validation (`editChatTurnBodySchema`):
    - `userInput`: `string`, `min(1)`, `max(2000)`, non-blank after `.trim()`.
    - `requestId`: `uuid` (idempotency key).
    - `mode`: optional `"auto" | "ask"` (defaults to `target.mode`).
    - `timeZone`: optional IANA time zone (validated via `normalizeTimeZone`).
  - Response: `{ data: TurnSnapshot }` with HTTP `202` while `processing` / `stopping`, or `200` if an idempotent replay has already reached a terminal state.
- **Transactional Turn Claim & Truncation (`chatTurnRepository.claimEdit`):**
  - Runs inside a MongoDB transaction (matching `claimRetry` and `claim`).
  - **Idempotency first:** If `ChatTurn.findById(newTurnId)` already exists, assert `conversationId` matches (else throw `AI_ERROR.CHAT_REQUEST_CONFLICT`) and return `{ turn: existing, claimed: false }`.
  - **Target lookup & eligibility:**
    - Find `target` by `{ _id: targetTurnId, userId, conversationId }`; if missing throw `AI_ERROR.TURN_NOT_FOUND`.
    - Reject non-editable turns (`target.taskOpening`, `target.skillOpening`, `target.proposalResolution`, `target.selection`) with `AI_ERROR.CHAT_REQUEST_CONFLICT`.
  - **Admission & Concurrency:**
    - Clean stale `ChatRunSlot` rows for the user and enforce the max 3 concurrent runs limit (`AI_ERROR.CHAT_CONCURRENCY_LIMIT`).
    - Atomically lock `Conversation` only if `activeTurn === null` or `busyUntil < now` (else `AI_ERROR.CONVERSATION_BUSY` or `AI_ERROR.CONVERSATION_NOT_FOUND`).
  - **Atomic Truncation:**
    - Query all turns with `{ userId, conversationId, sequence: { $gte: target.sequence } }` to collect `truncatedTurnIds`.
    - Delete `ChatTurnEvent` documents for `{ userId, conversationId, turnId: { $in: truncatedTurnIds } }`.
    - Delete `ChatTurn` documents for `{ userId, conversationId, _id: { $in: truncatedTurnIds } }`.
    - Preserve `target.attachments` metadata on the replacement turn (never delete storage objects from `attachments` module during edit).
    - Update `Conversation`: `$set: { activeTurn: id, busyUntil: expiresAt, sequence: target.sequence }`, `$inc: { executionRevision: 1 }`.
    - Create the new `ChatRunSlot`, initial `turn.started` `ChatTurnEvent`, and new `ChatTurn` at `sequence: target.sequence` with trimmed `userInput`, preserved `attachments`, `mode: input.mode ?? target.mode`, re-pinned `pageContext` (via `pinDraft`), and `timeContext`.
  - **Execution:** When `claimed === true`, call `chatRunService.start(turnObject, context)` and return `{ snapshot, isNew: claimed }`.
- **Conversation View Projection (`conversationView.ts`):**
  - Include `turnId: turn._id` on projected user messages (`sender: "user"`) so the frontend can identify editable user turns directly without parsing composite IDs.

### 2. Frontend State & UI — Option E-B (`frontend/src/features/tasks/`)
- **Service (`chatStreamService.ts`):**
  - Add `editTurn(conversationId, turnId, { userInput, requestId, mode?, timeZone? }): Promise<TurnSnapshot>` calling `POST /api/ai/conversations/:conversationId/turns/:turnId/edit`.
- **Hook (`useConversationChat.ts`):**
  - Stamp `turnId: snapshot.turnId` on the optimistic user message when `startTurn` or `retryTurn` succeeds so newly sent messages become editable immediately after completion.
  - Add `editTurn(targetTurnId: string, nextText: string): Promise<{ ok: boolean; error?: string }>`:
    - Guard against empty text, missing `conversationId`, active stream/sending/loading/pending state.
    - Snapshot previous messages before applying an optimistic local update that truncates all messages belonging to `targetTurnId` and any subsequent messages, replacing the target user message text with the trimmed `nextText` (preserving its `attachments`).
    - Call `chatStreamService.editTurn(...)` with a fresh `requestId` and current `mode`.
    - On success: update the user message's `id` and `turnId` to the new `snapshot.turnId`, attach `session.setActiveRun(snapshot)` for live streaming, and reset `replyBindingState` / `questionChanged`.
    - On error: restore the previous messages cleanly (on `409`, reload conversation history), return `{ ok: false, error }` so the inline editor keeps the user's unsent edit draft and displays the error inline without losing text.
- **Inline Edit UI — Option E-B (`ChatField.jsx`):**
  - Render a compact right-aligned icon action bar directly underneath each user message bubble:
    - **Copy** button (copies `message.text`, toggles `Check` icon briefly).
    - **Edit** button (`Pencil` icon, `aria-label={t("editMessage")}`), shown only when the user message is editable (`Boolean(message.turnId && !message.replyToInteractionId && onEditTurn)`), disabled/hidden when chat is busy/streaming or locked.
  - Clicking **Edit** enters inline edit mode for that message (only one active at a time; auto-closes if `conversationId` changes):
    - Existing attachments remain rendered read-only above the edit box.
    - Replaces the user bubble with a full-width Liquid Glass edit card (`w-full`, accent border + soft focus ring) containing an auto-focused textarea prefilled with `message.text`.
    - Keyboard shortcuts: `Escape` cancels and returns focus; `Ctrl+Enter` / `Cmd+Enter` submits.
    - Submit button is disabled if trimmed text is empty, identical to original text, or submitting.
    - When later turns exist after the edited message: dim all downstream message rows (`opacity-45`) and display a 1-line inline amber notice inside the edit footer stating how many later turns will be removed and that created tasks are not undone.
    - Right-aligned pill buttons: **Cancel** and **Resend** (with `Loader2` spinner while submitting).
    - If `onEditTurn` returns an error, keep the edit card open with the user's typed text and show `role="alert"` inside the card.
- **Localization (`en/agent.json`, `vi/agent.json`):**
  - Add keys for `copyMessage`, `messageCopied`, `editMessage`, `editMessageLabel`, `cancelEdit`, `saveAndResend`, `sending`, `editTruncateNotice_one`, `editTruncateNotice_other`, and `editMessageFailed`.

## Non-Goals
- No editing/adding/removing attachments inside the inline edit form (attachments on the edited turn are preserved read-only).
- No conversation branching (`< 1/2 >` sibling trees) in this milestone.
- No automatic rollback of previously committed task/project/category mutations.

## Acceptance Criteria
1. `POST /api/ai/conversations/:conversationId/turns/:turnId/edit` validates auth, ownership, non-blank `userInput` (`<= 2000`), and `requestId` UUID; rejects non-editable system/selection turns (`409`) and busy conversations (`409`); atomically deletes `ChatTurn` and `ChatTurnEvent` rows with `sequence >= target.sequence`, preserves `target.attachments`, increments `Conversation.executionRevision`, creates a new `ChatTurn` at `target.sequence`, starts `chatRunService`, and returns `202` with `TurnSnapshot` (or `200` on idempotent completed replay).
2. `conversationView` projects `turnId` on user messages.
3. Frontend Option E-B displays compact Copy + Edit icon buttons beneath editable user bubbles; clicking Edit opens the full-width Glass Edit Card with attachments preserved above, dims downstream messages when later turns exist, shows the inline truncation warning, supports `Escape` / `Ctrl+Enter`, streams the replacement reply on submit, and rolls back messages while keeping the edit draft + inline alert on API failure.
4. All backend & frontend unit/integration tests, Playwright E2E checks (V2 Desktop & Mobile, Light & Dark, EN & VI, screenshot inspection), ESLint, Prettier, and builds pass.
