# Edit Sent Chat Message (Truncate & Resend — Option E-B) Implementation Plan

Implements [2026-12-28-edit-sent-chat-message-design.md](../specs/2026-12-28-edit-sent-chat-message-design.md).

## Tasks

1. **Write failing backend tests** before backend implementation:
   - `backend/src/modules/chat/__tests__/chatStreamController.test.ts`: HTTP tests for `POST /api/ai/conversations/:conversationId/turns/:turnId/edit` (401 unauthenticated, 400 blank `userInput`, 202 new edit turn, 200 idempotent completed replay, 409 conflict/busy).
   - `backend/src/modules/chat/__tests__/conversationView.test.ts`: assert projected user messages include `turnId`.
   - `backend/src/modules/chat/__tests__/chatTurnEdit.test.ts`: unit tests for `chatTurnRepository.claimEdit` and `conversationService.editStreamTurn` verifying atomic truncation of `sequence >= target.sequence` (`ChatTurn` + `ChatTurnEvent`), preservation of `target.attachments`, rejection of `selection` / `taskOpening` / `skillOpening` / `proposalResolution` turns, `executionRevision` increment, and idempotent replay.
   Run Vitest on those backend tests and confirm failures before implementation.
2. **Implement backend edit-turn flow**:
   - `backend/src/modules/chat/validations/chatStreamValidation.ts`: add `editChatTurnBodySchema` & `EditChatTurnBody`.
   - `backend/src/modules/chat/streaming/repositories/chatTurnRepository.ts`: add `claimEdit(...)`.
   - `backend/src/modules/chat/conversations/services/conversationService.ts`: add `editStreamTurn(...)`.
   - `backend/src/modules/chat/controllers/chatStreamController.ts`: add `editChatTurn`.
   - `backend/src/modules/chat/chat.routes.ts`: mount `POST /conversations/:conversationId/turns/:turnId/edit`.
   - `backend/src/modules/chat/utils/conversationView.ts`: include `turnId: turn._id` on projected user messages.
   Re-run backend tests to verify green.
3. **Write failing frontend unit tests** before frontend implementation:
   - `frontend/src/features/tasks/components/test/ChatEditMessage.test.jsx`: verify Copy + Edit icons below editable user bubbles, non-editable clarification turns hide Edit, full-width Option E-B edit card opens with preserved attachments, dims downstream rows and shows inline truncation notice, supports `Escape` cancel and `Ctrl+Enter` / button submit, and preserves draft + displays error alert when `onEditTurn` fails.
   - `frontend/src/features/tasks/hooks/test/useConversationEditTurn.test.tsx`: verify `useConversationChat.editTurn` truncates local history optimistically, preserves attachments, calls `chatStreamService.editTurn`, updates `turnId` & attaches active run on success, and restores prior messages on API failure.
   Run Vitest and confirm failures before implementation.
4. **Implement frontend Option E-B & state**:
   - `frontend/src/shared/types/domain.ts`: ensure `ChatMessage` supports `turnId?: string` cleanly and `ChatHook` exposes `editTurn`.
   - `frontend/src/shared/services/chatStreamService.ts`: add `editTurn(...)`.
   - `frontend/src/features/tasks/hooks/useConversationChat.ts`: stamp `turnId` on sent/retried user messages and implement `editTurn(...)`.
   - `frontend/src/shared/i18n/locales/en/agent.json` & `vi/agent.json`: add EN/VI strings for copy/edit/resend/truncation warning/errors.
   - `frontend/src/features/tasks/components/chat/ChatField.jsx`: implement Option E-B action row below user bubbles, full-width Glass Edit Card, downstream dimming, keyboard shortcuts, and error preservation.
5. **Add Playwright E2E test** (`frontend/e2e/chat-edit-message.spec.ts`) verifying full edit-and-resend flow in `/v2/agents` (desktop 1440px & mobile 375px, Light & Dark, Vietnamese, attachments preserved, downstream dimming, truncation + streamed replacement reply, screenshot inspection).
6. **Run full verification**:
   - `(cd backend && pnpm run build && pnpm run lint && pnpm run format:check && pnpm test)`
   - `(cd frontend && pnpm test --maxWorkers=3 && pnpm run lint && pnpm run format:check && pnpm run build)`
   - `(cd frontend && pnpm exec playwright test chat-edit-message.spec.ts chat-attachments.spec.ts v2-agents-review.spec.ts)`
7. **Commit, push, open PR, wait for CI checks, and merge to `main`.**
