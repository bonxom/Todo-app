# SkillDraftCard (Option S-B) & AttachmentComposer (Option P-A) UI Polish

## Goal

Upgrade two chat UI surfaces to match Orbit V2's Liquid Glass design system and fix alignment and hierarchy issues:
1. **Option S-B (`SkillDraftCard.tsx`):** Replace the unstyled wireframe `<details>` + underlined link with a compact 1-row horizontal glass banner card featuring a skill icon, clear title/description/expiry hierarchy, a collapsible instructions preview drawer, and an Orbit accent primary CTA button.
2. **Option P-A (`AttachmentComposer.tsx` + `ChatField.jsx`):** Move the pre-send attachment tray inside the top of the `.chat-composer` shell so it aligns cleanly with the centered `max-w-[760px]` Welcome composer (as well as active workspace and popup/docked composers), display live 60×60 thumbnails for selected images (revoking blob URLs cleanly), render semantic icon mini-cards with KB/MB formatting for documents, and align the attachment hint text and file error/progress banners to the same composer width.

## Scope & Expected Behavior

### 1. SkillDraftCard — Option S-B (`SkillDraftCard.tsx`)
- **Compact horizontal glass banner:** Bounded to `max-w-[640px]`, styled with Orbit semantic surface/glass tokens (`--v2-input-fill`, `--v2-border`, `--v2-ink`, `--v2-muted`, `--v2-accent`, `--v2-accent-ink` with V1 `--color-*` fallbacks).
- **Clear information hierarchy:**
  - Left: 36×36 accent-tinted `Sparkles` icon box (`aria-hidden="true"`).
  - Middle (`min-w-0 flex-1`): Bold `skill.name` + subtle inline `· Expires <date>` metadata, with `skill.description` truncated to a single line below when present.
  - Right: Secondary ghost toggle button (`aria-expanded`, `ChevronDown` rotating icon + localized `Preview` / `Hide`) and primary Orbit accent CTA button (`Open as new skill` / `Mở thành kỹ năng mới`, `Loader2` spinner while refetching).
- **Collapsible preview drawer:** Clicking `Preview` toggles a framed preview area below the banner row showing the full description and scrollable instructions (`max-h-60 overflow-auto whitespace-pre-wrap break-words`).
- **Preserve existing contracts:** Keep draft refetching via `readDraft`, `stageCopy` + navigation to `/v2/agents/skills/new`, `appliedSkillDraft` confirmation state, and `draftUnavailable` + retry fallback.

### 2. AttachmentComposer — Option P-A (`AttachmentComposer.tsx` + `ChatField.jsx`)
- **Integrated inside `.chat-composer`:**
  - Place `<AttachmentComposer>` (along with `fileError`, `uploadProgress`, and `selectedTool`) inside the `.chat-composer` container directly above `<form className="chat-input-form ...">` so it sits inside the top of `.agent-workspace-composer` on the centered Welcome screen (`max-w-[760px] mx-auto`), full-width active chat, and popup/docked assistant panels.
  - Render the subtle `attachmentMessageHint` text aligned to the exact same composer width (`max-w-[760px] mx-auto w-full` on Welcome screen) right beneath the composer shell (or inside `.chat-composer` in compact popup mode).
- **Image thumbnails & document mini-cards:**
  - Selected image files (`image/png`, `image/jpeg`, `image/gif`, `image/webp`) render as 60×60 rounded thumbnail tiles using `URL.createObjectURL(file)` (revoked on file change and unmount; graceful fallback icon if unavailable) with a crisp floating top-right circular remove button (`aria-label={t("removeFile", { name: file.name })}`).
  - Selected document files (PDF, CSV, MD, TXT, etc.) render as matching 60px-tall glass mini-cards with semantic Lucide icon tiles (`PDF`, `CSV`, `MD`/`TXT`, generic `FILE`), truncated filename with `title`, formatted `{TYPE} · {SIZE}` (`KB` / `MB`), and a floating circular remove button.
- **No horizontal overflow:** Tiles wrap cleanly with `flex-wrap` and stay strictly within composer bounds on mobile (`320–390px`) and desktop (`1440px`).

### 3. Localization
- Add `previewSkillDraft` (`"Preview"` / `"Xem"`) and `hideSkillDraft` (`"Hide"` / `"Ẩn"`) to `frontend/src/shared/i18n/locales/en/v2.json` and `vi/v2.json`.

## Non-Goals
- No backend or API contract changes.
- No changes to file validation limits (`4 files`, `10 MiB`) or upload request payloads.

## Acceptance Criteria
1. `SkillDraftCard` renders a compact horizontal glass banner with `skill.name` prominent, `Expires` secondary, a primary accent CTA button (`Open as new skill`, no raw `underline`), and a working `Preview` / `Hide` toggle (`aria-expanded`) that reveals `skill.instructions`.
2. On the Welcome screen (`startHeading` set), `<AttachmentComposer>` sits inside the centered `max-w-[760px]` composer container so its left edge aligns with `.agent-workspace-composer` instead of hugging the viewport left edge.
3. Selecting an image file in `AttachmentComposer` renders an `<img>` thumbnail preview and revokes its object URL on removal/unmount; selecting a PDF renders a document mini-card with `PDF · <size>` (`KB` or `MB`) and removes cleanly on clicking `Remove <name>`.
4. Verified via Vitest, Playwright (V2 Agents Welcome + active chat, desktop 1440px & mobile 375px, light & dark, EN & VI, screenshot inspection), ESLint, Prettier, frontend build, and backend baseline checks.
