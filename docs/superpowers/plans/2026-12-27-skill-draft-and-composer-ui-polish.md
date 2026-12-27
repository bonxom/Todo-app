# SkillDraftCard (Option S-B) & AttachmentComposer (Option P-A) Plan

Implements [2026-12-27-skill-draft-and-composer-ui-polish.md](../specs/2026-12-27-skill-draft-and-composer-ui-polish.md).

## Tasks

1. **Write failing unit tests** before implementation:
   - Create `frontend/src/features/agent/skills/test/SkillDraftCard.test.tsx`: verify horizontal glass banner renders `Daily`, `Expires`, accent CTA button (`Open as new skill`, no `underline`), and `Preview` / `Hide` toggle (`aria-expanded`) revealing instructions without raw `<details>`.
   - Extend `frontend/src/features/tasks/components/test/ChatAttachments.test.jsx`: verify `AttachmentComposer` renders inside `.chat-composer` (aligned with the centered Welcome composer when `startHeading` is set), renders an `<img>` thumbnail for selected images and revokes its blob URL on removal/unmount, and formats PDF/document sizes in `KB`/`MB`.
   Run Vitest on both files and confirm the new tests fail.
2. **Add i18n keys** (`previewSkillDraft`, `hideSkillDraft`) to `frontend/src/shared/i18n/locales/en/v2.json` and `vi/v2.json`.
3. **Implement Option S-B** in `frontend/src/features/agent/skills/SkillDraftCard.tsx`.
4. **Implement Option P-A** in `frontend/src/features/tasks/components/chat/AttachmentComposer.tsx` and `frontend/src/features/tasks/components/chat/ChatField.jsx`.
5. **Add Playwright E2E coverage** (`frontend/e2e/skill-draft-and-composer.spec.ts`) exercising:
   - V2 Welcome screen (`What can I help you with?`) with both a PDF and a PNG selected — asserting pixel alignment of the attachment tray inside `.agent-workspace-composer`, visible image thumbnail, PDF icon card, aligned hint, and zero horizontal overflow on 1440px & 375px.
   - V2 active conversation showing `SkillDraftCard` banner — asserting accent CTA button contrast, `Preview` drawer expand/collapse, and Light/Dark visual inspection via screenshots.
6. **Run full verification**:
   - `(cd frontend && pnpm test --maxWorkers=3)`
   - `(cd frontend && pnpm exec playwright test skill-draft-and-composer.spec.ts chat-attachments.spec.ts v2-agents-review.spec.ts)`
   - `(cd frontend && pnpm run lint && pnpm run format:check && pnpm run build)`
   - `(cd backend && pnpm run build && pnpm test)`
7. **Commit, push, open PR, wait for CI, and merge to `main`.**
