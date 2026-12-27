# Chat Attachment UI Polish Implementation Plan

Implements [2026-12-27-chat-attachment-ui-polish.md](../specs/2026-12-27-chat-attachment-ui-polish.md).

## Tasks

1. **Add i18n keys** in `frontend/src/shared/i18n/locales/en/agent.json` and `frontend/src/shared/i18n/locales/vi/agent.json` for image preview lightbox and download controls.
2. **Write failing unit tests** in `frontend/src/features/tasks/components/test/ChatAttachments.test.jsx` covering:
   - Detached attachment rendering outside/above the `.chat-message--user` bubble.
   - Document card metadata formatting (`PDF · 369 KB`, `2.4 MB`), no underline, full-card button, and preserving filename while download is pending (no layout-shifting text swap).
   - Multi-image grid layout and mixed image + PDF separation.
   - Image Lightbox open, Escape/close focus restoration, and download from tile & lightbox.
   - Error fallback and retry for failed image load and failed download.
   Run `pnpm exec vitest run src/features/tasks/components/test/ChatAttachments.test.jsx` and confirm new tests fail before implementation.
3. **Implement Option A + Option I-A UI**:
   - Refactor `frontend/src/features/tasks/components/chat/AttachmentList.tsx` into semantic document cards, image gallery/grid, loading skeleton, error retry fallbacks, and accessible portaled Lightbox modal.
   - Update `frontend/src/features/tasks/components/chat/ChatField.jsx` to render user attachments in a right-aligned stack above `.chat-message--user` and right-align user timestamps.
   - Adjust `.chat-message-time` size in `frontend/src/styles/index.css` if needed so timestamps remain legible (`11px`).
4. **Add/extend Playwright e2e coverage** in `frontend/e2e/chat-attachments.spec.ts` to verify detached PDF card + image gallery + Lightbox preview & Escape close + download + mobile/desktop + dark/light + Vietnamese screenshots with zero overflow.
5. **Run verification suite**:
   - `(cd frontend && pnpm exec vitest run src/features/tasks/components/test/ChatAttachments.test.jsx)`
   - `(cd frontend && pnpm test)`
   - `(cd frontend && pnpm exec playwright test chat-attachments.spec.ts v2-agents-review.spec.ts)`
   - `(cd frontend && pnpm run lint && pnpm run format:check && pnpm run build)`
   - `(cd backend && pnpm run build && pnpm test)` (baseline check)
6. **Commit, push branch, open PR, wait for CI checks, and merge to `main`.**
